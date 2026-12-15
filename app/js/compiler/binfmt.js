/* CoreForge CPA — .bin image format ("CFB1") for compiled programs.
 * Layout: magic | header | consts | globals | funcs | code | lines | crc32
 * Every read is bounds-checked; corrupted files fail cleanly (never crash). */
import { crc32 } from '../core/util.js';

const MAGIC = [0x43, 0x46, 0x42, 0x31]; // "CFB1"
export const BIN_VERSION = 1;

export function serializeProgram(program) {
  const chunks = [];
  const enc = new TextEncoder();
  const pushBytes = (arr) => chunks.push(Uint8Array.from(arr));
  const dvBuf = (fn) => {
    const b = new ArrayBuffer(64); const dv = new DataView(b);
    const len = fn(dv);
    chunks.push(new Uint8Array(b, 0, len));
  };

  pushBytes(MAGIC);
  dvBuf(dv => {
    dv.setUint16(0, BIN_VERSION);
    dv.setUint16(2, 0); // flags
    dv.setUint16(4, program.globals.length);
    dv.setUint16(6, program.funcs.length);
    dv.setUint32(8, program.code.length);
    dv.setUint32(12, program.consts.length);
    dv.setInt32(16, program.initIdx ?? -1);
    dv.setInt32(20, program.setupIdx ?? -1);
    dv.setInt32(24, program.loopIdx ?? -1);
    dv.setInt32(28, program.mainIdx ?? -1);
    return 32;
  });

  for (const c of program.consts) {
    if (typeof c === 'string') {
      const bytes = enc.encode(c);
      dvBuf(dv => { dv.setUint8(0, 1); dv.setUint32(1, bytes.length); return 5; });
      chunks.push(bytes);
    } else {
      dvBuf(dv => { dv.setUint8(0, 0); dv.setFloat64(1, Number(c) || 0); return 9; });
    }
  }

  for (const g of program.globals) {
    const nameBytes = enc.encode(g.name);
    dvBuf(dv => { dv.setUint32(0, nameBytes.length); return 4; });
    chunks.push(nameBytes);
    const init = g.init;
    if (init && typeof init === 'object' && init.__arr) {
      dvBuf(dv => { dv.setUint8(0, 2); dv.setUint32(1, init.__arr); return 5; });
    } else {
      dvBuf(dv => { dv.setUint8(0, 0); dv.setFloat64(1, Number(init) || 0); return 9; });
    }
  }

  for (const f of program.funcs) {
    const nameBytes = enc.encode(f.name);
    dvBuf(dv => { dv.setUint32(0, nameBytes.length); return 4; });
    chunks.push(nameBytes);
    dvBuf(dv => {
      dv.setUint32(0, f.entry);
      dv.setUint16(4, f.nlocals);
      dv.setUint16(6, f.nargs);
      return 8;
    });
  }

  { // full code + line streams
    const buf = new ArrayBuffer(program.code.length * 4);
    const dv = new DataView(buf);
    for (let i = 0; i < program.code.length; i++) dv.setUint32(i * 4, program.code[i] | 0);
    chunks.push(new Uint8Array(buf));
    const lbuf = new ArrayBuffer(program.lines.length * 4);
    const ldv = new DataView(lbuf);
    for (let i = 0; i < program.lines.length; i++) ldv.setUint32(i * 4, program.lines[i] | 0);
    chunks.push(new Uint8Array(lbuf));
  }

  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total + 4);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  const crc = crc32(out.subarray(0, total));
  new DataView(out.buffer).setUint32(total, crc);
  return out;
}

class Reader {
  constructor(u8) { this.u8 = u8; this.view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.pos = 0; }
  need(n, what) {
    if (this.pos + n > this.u8.length) throw new Error(`Truncated .bin while reading ${what} (offset ${this.pos})`);
  }
  u8_() { this.need(1, 'u8'); return this.u8[this.pos++]; }
  u16() { this.need(2, 'u16'); const v = this.view.getUint16(this.pos); this.pos += 2; return v; }
  u32() { this.need(4, 'u32'); const v = this.view.getUint32(this.pos); this.pos += 4; return v; }
  i32() { this.need(4, 'i32'); const v = this.view.getInt32(this.pos); this.pos += 4; return v; }
  f64() { this.need(8, 'f64'); const v = this.view.getFloat64(this.pos); this.pos += 8; return v; }
  bytes(n, what) { this.need(n, what); const b = this.u8.slice(this.pos, this.pos + n); this.pos += n; return b; }
}

const dec = new TextDecoder();

export function parseProgramBin(u8) {
  if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
  if (u8.length < 36) throw new Error('File too small to be a CoreForge .bin image');
  for (let i = 0; i < 4; i++) {
    if (u8[i] !== MAGIC[i]) throw new Error('Bad magic — not a CoreForge .bin image (did you mean to flash a vendor firmware? Use the Flasher tab)');
  }
  const storedCrc = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(u8.length - 4);
  const actualCrc = crc32(u8.slice(0, u8.length - 4));
  if (storedCrc !== actualCrc) throw new Error(`Checksum mismatch (stored ${storedCrc.toString(16)}, computed ${actualCrc.toString(16)}) — file is corrupted or tampered`);

  const r = new Reader(u8.slice(0, u8.length - 4));
  r.pos = 4;
  const version = r.u16(); r.u16();
  if (version !== BIN_VERSION) throw new Error(`Unsupported .bin version ${version} (this app supports v${BIN_VERSION})`);
  const nglobals = r.u16(), nfuncs = r.u16(), ncode = r.u32(), nconsts = r.u32();
  const initIdx = r.i32(), setupIdx = r.i32(), loopIdx = r.i32(), mainIdx = r.i32();

  if (nglobals > 100000 || nfuncs > 50000 || ncode > 20e6 || nconsts > 5e6) {
    throw new Error('Declared section sizes exceed safety limits — refusing to load');
  }

  const consts = [];
  for (let i = 0; i < nconsts; i++) {
    const tag = r.u8_();
    if (tag === 0) consts.push(r.f64());
    else if (tag === 1) {
      const len = r.u32();
      if (len > 5e6) throw new Error('String constant too large');
      consts.push(dec.decode(r.bytes(len, 'string const')));
    } else throw new Error(`Unknown const tag ${tag}`);
  }

  const globals = [];
  for (let i = 0; i < nglobals; i++) {
    const len = r.u32();
    if (len > 10000) throw new Error('Global name too long');
    const name = dec.decode(r.bytes(len, 'global name'));
    const tag = r.u8_();
    if (tag === 0) globals.push({ name, init: r.f64() });
    else if (tag === 2) globals.push({ name, init: { __arr: r.u32() } });
    else throw new Error(`Unknown global init tag ${tag}`);
  }

  const funcs = [];
  for (let i = 0; i < nfuncs; i++) {
    const len = r.u32();
    if (len > 10000) throw new Error('Function name too long');
    const name = dec.decode(r.bytes(len, 'func name'));
    const entry = r.u32(), nlocals = r.u16(), nargs = r.u16();
    if (entry >= ncode && ncode > 0) throw new Error(`Function "${name}" entry out of range`);
    funcs.push({ name, entry, nlocals, nargs });
  }

  const code = new Array(ncode);
  for (let i = 0; i < ncode; i++) code[i] = r.u32();
  const lines = new Array(ncode);
  for (let i = 0; i < ncode; i++) lines[i] = r.u32();

  return {
    consts, globals, funcs, code, lines,
    initIdx, setupIdx, loopIdx, mainIdx, language: 'c', version
  };
}

/* ---------------- Intel HEX export (for external programmers) ---------------- */
export function toIntelHex(binBytes, baseAddr = 0) {
  const lines = [];
  const rec = (addr, type, data) => {
    const bytes = [data.length, (addr >> 8) & 0xFF, addr & 0xFF, type, ...data];
    const sum = bytes.reduce((a, b) => a + b, 0) & 0xFF;
    const chk = ((~sum + 1) & 0xFF);
    return ':' + bytes.map(b => b.toString(16).padStart(2, '0').toUpperCase()).join('') + chk.toString(16).padStart(2, '0').toUpperCase();
  };
  let addr = baseAddr;
  for (let i = 0; i < binBytes.length; i += 16) {
    const chunk = [...binBytes.slice(i, i + 16)];
    lines.push(rec(addr & 0xFFFF, 0x00, chunk));
    addr += 16;
    if ((addr & 0xFFFF) === 0 && i + 16 < binBytes.length) {
      lines.push(rec(0, 0x04, [(addr >> 24) & 0xFF, (addr >> 16) & 0xFF]));
    }
  }
  lines.push(rec(0, 0x01, []));
  return lines.join('\n') + '\n';
}
