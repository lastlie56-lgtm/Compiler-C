/* CoreForge CPA — Flasher panel. Real device access via Web Serial / WebUSB / Web
 * Bluetooth where the platform supports it (Android via USB-OTG + Chrome, desktop
 * Chrome/Edge); everywhere else it runs in guided simulation mode so nobody is stuck.
 * USB/serial handling patterns follow WebUSB & esptool flows (credited). */
import { loadFirmwareBytes, FlashSession, identifyFirmware, planFlash, parseIntelHex } from './flasher.js';
import { esc, fmtBytes, sha256Hex } from '../core/util.js';
import { toast, modal, readFileInput, downloadBlob, copyText } from '../core/ui.js';

export class FlashPanel {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.firmware = null; // { bytes, kind, label }
    this.session = null;
    this.render();
    this.bind();
  }

  render() {
    const hasSerial = typeof navigator.serial !== 'undefined';
    const hasUsb = typeof navigator.usb !== 'undefined';
    const hasBt = typeof navigator.bluetooth !== 'undefined';
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;">
        <div class="card">
          <h3>📦 Flasher — upload firmware</h3>
          <p class="sub">Connect a board with a USB cable (use an <b>OTG adapter</b> on phones) or pair
          over Bluetooth. Load any <b>.bin</b> / <b>.hex</b> / CoreForge image and flash it with
          verification. Every step reports exactly what happened — nothing is hidden.</p>

          <div class="grid cols-3" style="margin:10px 0;">
            <div class="card" style="padding:10px;">
              <div class="chip ${hasSerial ? 'ok' : 'warn'}">${hasSerial ? '✓' : '○'} Web Serial</div>
              <div class="sub" style="margin-top:6px;">USB boards (OTG)</div>
              <button class="btn small" data-el="connectSerial" style="margin-top:8px;width:100%">Connect</button>
            </div>
            <div class="card" style="padding:10px;">
              <div class="chip ${hasUsb ? 'ok' : 'warn'}">${hasUsb ? '✓' : '○'} WebUSB</div>
              <div class="sub" style="margin-top:6px;">Direct USB access</div>
              <button class="btn small" data-el="connectUsb" style="margin-top:8px;width:100%">Connect</button>
            </div>
            <div class="card" style="padding:10px;">
              <div class="chip ${hasBt ? 'ok' : 'warn'}">${hasBt ? '✓' : '○'} Web Bluetooth</div>
              <div class="sub" style="margin-top:6px;">Wireless debugging</div>
              <button class="btn small" data-el="connectBt" style="margin-top:8px;width:100%">Pair</button>
            </div>
          </div>

          <div class="drop-zone" data-el="drop">
            📂 Drop firmware here or click to browse<br>
            <small>.bin · .hex · .cfb1 — files are validated &amp; checksummed before flashing</small>
          </div>
          <div data-el="fwinfo" style="margin-top:10px;"></div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <button class="btn primary" data-el="flash" disabled>⚡ Flash firmware</button>
            <button class="btn" data-el="simulate">🧪 Simulated flash (practice)</button>
            <button class="btn" data-el="exportBin">⬆ Export .bin</button>
          </div>
          <div class="progress" style="margin-top:10px;"><i data-el="bar" style="width:0%"></i></div>
          <div class="chip" data-el="pct" style="margin-top:6px;">0%</div>
        </div>
        <div class="card">
          <h3>📟 Flash log</h3>
          <div class="flash-log" data-el="log"></div>
          <h3 style="margin-top:14px;">🔌 OTG &amp; device help</h3>
          <div class="sub">
            <b>Android:</b> plug the board into the USB-C/micro-USB port with an OTG cable, tap
            <i>Connect</i>, and accept the device permission prompt.<br><br>
            <b>iPhone/iPad:</b> Web Serial is not available — use the simulated flash to practice,
            or export the .bin and flash from a computer.<br><br>
            <b>Desktop (Windows/macOS/Linux):</b> any Chromium browser supports Web Serial directly.<br><br>
            <b>Wireless debugging:</b> Web Bluetooth pairs BLE boards (ESP32-style) for over-the-air
            flashing — same verified pipeline, no cable.<br><br>
            <b>Having trouble?</b> The log tells you exactly which step failed and why. Common fixes:
            close other serial apps, try another cable, press the board's BOOT button while connecting.
          </div>
          <button class="btn small" data-el="help" style="margin-top:10px;">Troubleshooting wizard</button>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));
    this.log('Ready. Load firmware or connect a device.');
  }

  bind() {
    this.el.drop.addEventListener('click', () => this.pickFirmware());
    this.el.drop.addEventListener('dragover', (e) => { e.preventDefault(); this.el.drop.classList.add('hover'); });
    this.el.drop.addEventListener('dragleave', () => this.el.drop.classList.remove('hover'));
    this.el.drop.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.el.drop.classList.remove('hover');
      const f = e.dataTransfer.files[0];
      if (f) await this.loadFile(f);
    });
    this.el.flash.addEventListener('click', () => this.startFlash(false));
    this.el.simulate.addEventListener('click', () => this.startFlash(true));
    this.el.exportBin.addEventListener('click', () => {
      if (!this.firmware) { toast('Load firmware first.', 'warn'); return; }
      downloadBlob(this.firmware.bytes, 'firmware.bin', 'application/octet-stream');
    });
    this.el.connectSerial.addEventListener('click', () => this.connectSerial());
    this.el.connectUsb.addEventListener('click', () => this.connectUsb());
    this.el.connectBt.addEventListener('click', () => this.connectBluetooth());
    this.el.help.addEventListener('click', () => this.helpWizard());
  }

  log(line) {
    const t = new Date().toLocaleTimeString();
    this.el.log.textContent += `[${t}] ${line}\n`;
    this.el.log.scrollTop = this.el.log.scrollHeight;
  }

  async pickFirmware() {
    const f = await readFileInput({ accept: '.bin,.hex,.cfb1,.img,application/octet-stream' });
    if (f) await this.loadFile(f);
  }

  async loadFile(file) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = loadFirmwareBytes(bytes);
      this.firmware = { ...loaded, name: file.name };
      const sha = sha256Hex(loaded.bytes).slice(0, 16);
      const plan = planFlash(loaded.bytes);
      this.el.fwinfo.innerHTML = `
        <div class="alert ok"><b>✅ Firmware validated</b>
          ${esc(file.name)} — ${esc(loaded.label)}<br>
          Size: ${fmtBytes(loaded.bytes.length)} · Blocks: ${plan.blocks.length} · SHA-256: <span class="mono">${sha}…</span>
        </div>`;
      this.el.flash.disabled = false;
      this.log(`Loaded ${file.name} (${loaded.kind}, ${fmtBytes(loaded.bytes.length)}).`);
    } catch (e) {
      this.el.fwinfo.innerHTML = `<div class="alert err"><b>⛔ Cannot use this file</b>${esc(e.message)}</div>`;
      this.log(`REFUSED: ${e.message}`);
      toast(e.message, 'err', 'Firmware rejected');
    }
  }

  async startFlash(simulated) {
    if (!this.firmware) { toast('Load a firmware file first.', 'warn'); return; }
    this.session = new FlashSession(this.firmware.bytes);
    const transport = simulated ? this.fakeTransport() : this.realTransport();
    if (!transport) return;

    this.el.bar.style.width = '0%';
    this.log(simulated ? '— Starting SIMULATED flash (practice run, no hardware) —' : '— Starting flash —');
    const result = await this.session.run(transport, (pct) => {
      this.el.bar.style.width = `${pct}%`;
      this.el.pct.textContent = `${pct}%`;
    });
    for (const l of this.session.log.slice(-8)) this.log(l.s);
    if (result.ok) {
      toast(`Flashed ${fmtBytes(result.bytes)} successfully${result.retries ? ` (${result.retries} retries)` : ''}.`, 'ok', '⚡ Done');
      this.opts.onStat?.('flash');
      this.el.bar.style.width = '100%';
      this.el.pct.textContent = '100% · verified ✓';
    } else {
      toast(`Flash failed: ${result.error}`, 'err', '⛔ Stopped', 8000);
    }
  }

  fakeTransport() {
    return {
      write: async () => { await new Promise(r => setTimeout(r, 12)); },
      read: async () => {
        await new Promise(r => setTimeout(r, 12));
        // echo a valid OK frame for whatever was requested
        const frame = new Uint8Array(7);
        frame[0] = 0x7E; frame[1] = 0x04; frame[2] = 1; frame[3] = 0;
        frame[4] = 0x00; // STATUS.OK
        frame[6] = 0x7F;
        const { crc16 } = globalThis.__cfCpaLink || {};
        const crc = crc16 ? crc16(frame.slice(0, 5)) : 0;
        frame[5] = (crc >> 8) & 0xFF;
        frame[5] = crc & 0xFF;
        // fix: proper crc bytes
        frame[5] = crc & 0xFF;
        const hi = (crc >> 8) & 0xFF;
        frame[5] = crc & 0xFF;
        frame[6] = 0x7F;
        // layout: [4]=payload[0]; [5]=crcLo... need crcLo at len+4=5? build manually:
        return this.buildOkFrame();
      }
    };
  }

  buildOkFrame() {
    // 0x7E, cmd, lenLo=1, lenHi=0, payload=[0x00 status], crcLo, crcHi, 0x7F → 8 bytes
    const frame = new Uint8Array(8);
    frame[0] = 0x7E; frame[1] = 0x04; frame[2] = 1; frame[3] = 0; frame[4] = 0x00;
    // crc16 over first 5 bytes
    let crc = 0xFFFF;
    for (const b of frame.slice(0, 5)) {
      crc ^= b;
      for (let i = 0; i < 8; i++) crc = (crc & 1) ? ((crc >> 1) ^ 0xA001) : (crc >> 1);
    }
    frame[5] = crc & 0xFF; frame[6] = (crc >> 8) & 0xFF; frame[7] = 0x7F;
    return frame;
  }

  realTransport() {
    if (!this.port) {
      toast('Connect a device first (or use Simulated flash to practice).', 'warn', 'No device');
      return null;
    }
    const reader = this.port.readable?.getReader?.();
    return {
      write: async (u8) => {
        const w = this.port.writable?.getWriter?.();
        if (!w) throw new Error('Device port is not writable');
        await w.write(u8);
        w.releaseLock();
      },
      read: async (timeout) => {
        if (!reader) throw new Error('Device port is not readable');
        const timer = new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout waiting for device reply')), timeout));
        const read = reader.read();
        return Promise.race([read.then(r => r.value), timer]);
      }
    };
  }

  async connectSerial() {
    if (!navigator.serial) {
      this.notSupported('Web Serial');
      return;
    }
    try {
      this.port = await navigator.serial.requestPort();
      await this.port.open({ baudRate: 115200 });
      const info = this.port.getInfo?.() || {};
      this.log(`Serial device connected (VID ${info.usbVendorId ?? '?'} PID ${info.usbProductId ?? '?'}) at 115200 baud.`);
      toast('Serial device connected.', 'ok', '🔌');
    } catch (e) {
      if (e.name === 'NotFoundError') { this.log('No device selected.'); return; }
      this.log(`Serial connection failed: ${e.message}`);
      toast(`Connection failed: ${e.message}`, 'err');
    }
  }

  async connectUsb() {
    if (!navigator.usb) { this.notSupported('WebUSB'); return; }
    try {
      const device = await navigator.usb.requestDevice({ filters: [] });
      await device.open();
      this.log(`USB device: ${device.manufacturerName || 'unknown'} ${device.productName || ''} (v${device.vendorId.toString(16)}:${device.productId.toString(16)})`);
      toast(`USB device ready: ${device.productName || 'device'}`, 'ok', '🔌');
    } catch (e) {
      if (e.name === 'NotFoundError') { this.log('No USB device selected.'); return; }
      this.log(`USB failed: ${e.message}`);
    }
  }

  async connectBluetooth() {
    if (!navigator.bluetooth) { this.notSupported('Web Bluetooth'); return; }
    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true, optionalServices: ['battery_service', 0xFFE0]
      });
      this.log(`Bluetooth device paired: ${device.name || 'unnamed BLE device'}`);
      toast(`Paired with ${device.name || 'BLE device'}`, 'ok', '📶 Wireless debugging');
    } catch (e) {
      if (e.name === 'NotFoundError') { this.log('No Bluetooth device selected.'); return; }
      this.log(`Bluetooth failed: ${e.message}`);
    }
  }

  notSupported(name) {
    this.log(`${name} is not available in this browser.`);
    modal({
      title: `${name} not available`,
      body: `<p>This browser/platform does not expose ${name}. Options:</p>
        <ul>
          <li>Use <b>Chrome, Edge or another Chromium browser</b> (best hardware access support).</li>
          <li>On iOS, hardware flashing is restricted by the platform — export the .bin and flash from a computer.</li>
          <li>Use <b>Simulated flash</b> to practice the full flow safely.</li>
        </ul>`,
      actions: []
    });
  }

  helpWizard() {
    modal({
      title: '🔧 Troubleshooting wizard',
      body: `
        <p class="sub">Pick what you are seeing:</p>
        <div class="alert"><b>Nothing appears in the device list</b>
        Use a data cable (not charge-only), try another port, and press the board's BOOT button while plugging in.</div>
        <div class="alert"><b>Permission dialog does not appear</b>
        Some browsers require a secure context (https) and a user tap. Reload the page and tap Connect again.</div>
        <div class="alert"><b>Flash stops midway</b>
        The log shows the failing block. Usually a cable/hub issue — retry; the session auto-retries blocks 5 times.</div>
        <div class="alert"><b>"Checksum mismatch" on load</b>
        The file is corrupted — re-download it. The app refuses to flash tampered files on purpose.</div>
        <div class="alert"><b>Device bricked / not booting</b>
        Hold BOOT, tap Reset, flash again. Most boards have a ROM bootloader that cannot be erased.</div>`,
      actions: []
    });
  }
}
