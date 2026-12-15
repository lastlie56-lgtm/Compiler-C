/* CoreForge CPA — flasher core: file parsing + the CPA-LINK flashing protocol.
 * Protocol layer is pure (fully unit-testable); transport (Web Serial / WebUSB /
 * Web Bluetooth) lives in flashui.js. Inspired by esptool.py & avrdude (credited). */

export const FLASH_LIMITS = {
  maxFileSize: 16 * 1024 * 1024,
  blockSize: 1024,
  maxRetries: 5,
  syncTimeoutMs: 2000
};

/* ---------------- Firmware file parsing ---------------- */

/** Parse Intel HEX → raw bytes {bytes, minAddr, maxAddr}. */
export function parseIntelHex(text) {
  const lines = String(text).split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new Error('Empty HEX file');
  if (!lines.every(l => l.startsWith(':'))) throw new Error('Not a valid Intel HEX file (lines must start with ":")');

  const bytes = [];
  let baseAddr = 0, minAddr = Infinity, maxAddr = -Infinity, eof = false;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (eof) throw new Error(`Data after end-of-file record at line ${li + 1}`);
    const hex = line.slice(1);
    if (hex.length < 10 || hex.length % 2 !== 0) throw new Error(`Malformed HEX record at line ${li + 1}`);
    const raw = [];
    for (let i = 0; i < hex.length; i += 2) raw.push(parseInt(hex.slice(i, i + 2), 16));
    if (raw.some(Number.isNaN)) throw new Error(`Invalid hex digit at line ${li + 1}`);
    const count = raw[0], addr = (raw[1] << 8) | raw[2], type = raw[3];
    const data = raw.slice(4, 4 + count);
    const sum = raw.reduce((a, b) => a + b, 0) & 0xFF;
    if (sum !== 0) throw new Error(`Checksum error at line ${li + 1} (corrupted file)`);
    switch (type) {
      case 0x00: {
        const start = baseAddr + addr;
        for (let i = 0; i < data.length; i++) {
          const pos = start + i;
          if (pos > FLASH_LIMITS.maxFileSize) throw new Error('HEX file exceeds size limit');
          bytes[pos] = data[i];
          if (pos < minAddr) minAddr = pos;
          if (pos > maxAddr) maxAddr = pos;
        }
        break;
      }
      case 0x01: eof = true; break;
      case 0x02: baseAddr = (((raw[4] << 8) | raw[5]) << 4); break;
      case 0x04: baseAddr = (((raw[4] << 8) | raw[5]) << 16) >>> 0; break;
      case 0x03: case 0x05: break; // start address records — ignored
      default: throw new Error(`Unsupported HEX record type ${type} at line ${li + 1}`);
    }
  }
  if (!eof) throw new Error('HEX file missing end-of-file record');
  if (maxAddr < 0) return { bytes: new Uint8Array(0), minAddr: 0, maxAddr: 0 };
  const out = new Uint8Array(maxAddr - minAddr + 1);
  for (let i = minAddr; i <= maxAddr; i++) out[i - minAddr] = bytes[i] ?? 0xFF;
  return { bytes: out, minAddr, maxAddr };
}

/** Identify a firmware buffer: returns { kind: 'cfb1'|'ihex'|'raw'|'elf'|'zip', label, size }. */
export function identifyFirmware(u8) {
  const size = u8.length;
  if (size === 0) return { kind: 'empty', label: 'Empty file', size };
  if (size > FLASH_LIMITS.maxFileSize) return { kind: 'too-big', label: `Too large (${Math.round(size / 1048576)} MB)`, size };
  if (u8[0] === 0x43 && u8[1] === 0x46 && u8[2] === 0x42 && u8[3] === 0x31) {
    return { kind: 'cfb1', label: 'CoreForge program image', size };
  }
  if (u8[0] === 0x7F && u8[1] === 0x45 && u8[2] === 0x4C && u8[3] === 0x46) {
    return { kind: 'elf', label: 'ELF executable (flashing raw sections only)', size };
  }
  if (u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 0x03) {
    return { kind: 'zip', label: 'Zip archive — extract first', size };
  }
  const head = new TextDecoder().decode(u8.slice(0, 512)).trimStart();
  if (head.startsWith(':')) return { kind: 'ihex', label: 'Intel HEX record file', size };
  return { kind: 'raw', label: 'Raw binary firmware', size };
}

export function loadFirmwareBytes(u8) {
  const id = identifyFirmware(u8);
  switch (id.kind) {
    case 'ihex': {
      const { bytes } = parseIntelHex(new TextDecoder().decode(u8));
      return { ...id, bytes, parsed: true };
    }
    case 'cfb1': case 'raw': case 'elf':
      return { ...id, bytes: u8, parsed: true };
    case 'zip':
      throw new Error('This is a zip archive. Extract it in the Files tab first, then flash the .bin inside.');
    case 'too-big':
      throw new Error(`Firmware exceeds ${FLASH_LIMITS.maxFileSize / 1048576} MB safety limit`);
    default:
      throw new Error('Empty file — nothing to flash');
  }
}

/* ---------------- CPA-LINK protocol ----------------
 * Frame: 0x7E | cmd | lenLo | lenHi | payload[len] | crc16 (modbus) | 0x7F
 * Commands: SYNC=0x01, INFO=0x02, ERASE=0x03, WRITE=0x04, VERIFY=0x05, BOOT=0x06, RESET=0x07
 */
export const CMD = { SYNC: 0x01, INFO: 0x02, ERASE: 0x03, WRITE: 0x04, VERIFY: 0x05, BOOT: 0x06, RESET: 0x07 };
export const STATUS = { OK: 0x00, BUSY: 0x01, BAD_CRC: 0x02, BAD_CMD: 0x03, OVERFLOW: 0x04, VERIFY_FAIL: 0x05 };

export function crc16(data) {
  let crc = 0xFFFF;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) {
      crc = (crc & 1) ? ((crc >> 1) ^ 0xA001) : (crc >> 1);
    }
  }
  return crc & 0xFFFF;
}

export function buildFrame(cmd, payload = new Uint8Array(0)) {
  if (payload.length > 0xFFFF) throw new Error('Frame payload too large');
  const frame = new Uint8Array(payload.length + 7);
  frame[0] = 0x7E;
  frame[1] = cmd;
  frame[2] = payload.length & 0xFF;
  frame[3] = (payload.length >> 8) & 0xFF;
  frame.set(payload, 4);
  const crc = crc16(frame.slice(0, payload.length + 4));
  frame[payload.length + 4] = crc & 0xFF;
  frame[payload.length + 5] = (crc >> 8) & 0xFF;
  frame[payload.length + 6] = 0x7F;
  return frame;
}

export function parseFrame(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < 7) return { ok: false, error: 'Frame too short' };
  if (u8[0] !== 0x7E) return { ok: false, error: 'Bad frame start (noise on the line?)' };
  if (u8[u8.length - 1] !== 0x7F) return { ok: false, error: 'Bad frame end — connection may be unstable' };
  const cmd = u8[1];
  const len = u8[2] | (u8[3] << 8);
  if (u8.length !== len + 7) return { ok: false, error: `Length mismatch (header says ${len}, got ${u8.length - 7})` };
  const payload = u8.slice(4, 4 + len);
  const crc = u8[4 + len] | (u8[5 + len] << 8);
  const calc = crc16(u8.slice(0, 4 + len));
  if (crc !== calc) return { ok: false, error: 'CRC mismatch — corrupted packet (will retry)' };
  return { ok: true, cmd, payload, status: payload[0] ?? STATUS.OK };
}

/** Split firmware into flash blocks with per-block sequence + CRC. */
export function planFlash(bytes, blockSize = FLASH_LIMITS.blockSize) {
  const blocks = [];
  for (let off = 0, seq = 0; off < bytes.length; off += blockSize, seq++) {
    const chunk = bytes.slice(off, off + blockSize);
    const payload = new Uint8Array(chunk.length + 6);
    payload[0] = seq & 0xFF;
    payload[1] = (seq >> 8) & 0xFF;
    payload[2] = off & 0xFF;
    payload[3] = (off >> 8) & 0xFF;
    payload[4] = (off >> 16) & 0xFF;
    payload[5] = (off >> 24) & 0xFF;
    payload.set(chunk, 6);
    blocks.push({ seq, offset: off, bytes: chunk, frame: buildFrame(CMD.WRITE, payload) });
  }
  return {
    blocks,
    totalBytes: bytes.length,
    eraseFrame: buildFrame(CMD.ERASE, new Uint8Array([(bytes.length >> 24) & 0xFF, (bytes.length >> 16) & 0xFF, (bytes.length >> 8) & 0xFF, bytes.length & 0xFF])),
    verifyFrame: buildFrame(CMD.VERIFY),
    bootFrame: buildFrame(CMD.BOOT),
    syncFrame: buildFrame(CMD.SYNC, new TextEncoder().encode('CPA-LINK/1'))
  };
}

/**
 * Flashing state machine (transport-agnostic).
 * pump(send, expect) is provided by the UI layer.
 */
export class FlashSession {
  constructor(bytes, opts = {}) {
    this.plan = planFlash(bytes, opts.blockSize);
    this.progress = 0;
    this.state = 'idle';
    this.log = [];
    this.retries = 0;
    this.bytes = bytes;
  }
  logLine(s) {
    this.log.push({ t: Date.now(), s });
    if (this.log.length > 500) this.log.shift();
  }
  percent() {
    return Math.round((this.progress / Math.max(1, this.plan.blocks.length)) * 100);
  }

  /**
   * run(): calls transport.write(frame) and transport.read() with timeout.
   * transport = { async write(u8), async read(timeoutMs) -> u8 }
   */
  async run(transport, onProgress) {
    this.state = 'syncing';
    this.logLine('Syncing with device (CPA-LINK)...');
    try {
      await this.#exchange(transport, this.plan.syncFrame, CMD.SYNC);
      this.logLine('Handshake OK. Erasing flash region...');
      this.state = 'erasing';
      await this.#exchange(transport, this.plan.eraseFrame, CMD.ERASE, 30000);
      this.state = 'writing';
      for (const block of this.plan.blocks) {
        let attempt = 0, done = false;
        while (!done) {
          try {
            await this.#exchange(transport, block.frame, CMD.WRITE, 5000);
            done = true;
          } catch (e) {
            if (++attempt > FLASH_LIMITS.maxRetries) throw new Error(`Block ${block.seq} failed after ${attempt} attempts: ${e.message}`);
            this.retries++;
            this.logLine(`Retrying block ${block.seq} (attempt ${attempt + 1})`);
          }
        }
        this.progress++;
        onProgress?.(this.percent(), block.seq, this.plan.blocks.length);
      }
      this.state = 'verifying';
      this.logLine('Verifying image...');
      await this.#exchange(transport, this.plan.verifyFrame, CMD.VERIFY, 30000);
      this.state = 'booting';
      await transport.write(this.plan.bootFrame);
      this.state = 'done';
      this.logLine(`Flash complete: ${this.bytes.length} bytes, ${this.retries} retries.`);
      return { ok: true, bytes: this.bytes.length, retries: this.retries };
    } catch (e) {
      this.state = 'error';
      this.logLine(`FAILED: ${e.message}`);
      return { ok: false, error: e.message, progress: this.percent() };
    }
  }

  async #exchange(transport, frame, expectCmd, timeout = FLASH_LIMITS.syncTimeoutMs) {
    await transport.write(frame);
    const resp = await transport.read(timeout);
    const parsed = parseFrame(resp);
    if (!parsed.ok) throw new Error(parsed.error);
    if (parsed.cmd !== expectCmd) throw new Error(`Unexpected reply 0x${parsed.cmd.toString(16)}`);
    if (parsed.status !== STATUS.OK) {
      const names = Object.entries(STATUS).find(([, v]) => v === parsed.status)?.[0] ?? parsed.status;
      throw new Error(`Device replied ${names}`);
    }
    return parsed;
  }
}
