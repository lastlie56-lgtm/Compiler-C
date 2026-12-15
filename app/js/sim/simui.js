/* CoreForge CPA — Sim panel: virtual breadboard playground.
 * Drag components, wire them to the board, upload code, run, interact live.
 * Circuit physics in circuit.js; this file is the interactive UI. */
import { COMPONENT_TYPES, createCircuit, addComponent, connect, disconnect, removeComponent, evaluate, BOARD_PINS, netReport } from './circuit.js';
import { VM } from '../compiler/vm.js';
import { esc, uid, throttle } from '../core/util.js';
import { toast, modal, confirmDialog } from '../core/ui.js';

const PIN_POS = {
  led: { anode: [-30, -8], cathode: [30, -8] },
  rgb_led: { r: [-34, -12], g: [-12, -12], b: [12, -12], common: [34, -12] },
  resistor: { a: [-34, 0], b: [34, 0] },
  button: { a: [-26, 0], b: [26, 0] },
  potentiometer: { a: [-30, 8], wiper: [0, -22], b: [30, 8] },
  photoresistor: { a: [-26, 0], b: [26, 0] },
  tempsensor: { out: [-22, 0], gnd: [22, 0] },
  buzzer: { a: [-24, 0], b: [24, 0] },
  servo: { signal: [-30, 0], vcc: [0, -22], gnd: [30, 0] },
  motor: { a: [-24, 0], b: [24, 0] },
  vcc: { vcc: [0, -22] },
  gnd: { gnd: [0, -22] }
};

export class SimPanel {
  constructor(root, editor, opts = {}) {
    this.root = root;
    this.editor = editor;
    this.opts = opts;
    this.circuit = createCircuit('My circuit');
    this.selected = null;
    this.wiringFrom = null; // { comp, pin }
    this.interaction = {};
    this.mcu = { pins: {} };
    this.running = false;
    this.vm = null;
    this.raf = null;
    this.lastRunOutput = '';
    this.render();
    this.bind();
  }

  render() {
    this.root.innerHTML = `
      <div class="sim-layout">
        <div class="card sim-palette">
          <h3>🧩 Components</h3>
          <div data-el="palette"></div>
          <div class="side-sep"></div>
          <button class="btn small danger" data-el="clear" style="width:100%">Clear board</button>
          <button class="btn small" data-el="nets" style="width:100%;margin-top:6px;">Net report</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;min-width:0;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button class="btn primary" data-el="run">▶ Run code</button>
            <button class="btn" data-el="stop">⏹ Stop</button>
            <button class="btn" data-el="step">⏭ Step loop()</button>
            <span class="chip" data-el="status">idle</span>
            <span class="chip accent" data-el="cycles">loop × 0</span>
          </div>
          <div class="sim-canvas" data-el="canvas">
            <svg class="sim-svg" data-el="svg"></svg>
          </div>
          <div class="card" style="padding:10px;">
            <h3 style="font-size:13px;">📟 Program output</h3>
            <div class="mono" data-el="out" style="font-size:11.5px;max-height:110px;overflow:auto;white-space:pre-wrap;"></div>
          </div>
        </div>
        <div class="card" style="overflow:auto;">
          <h3>🔧 Inspector</h3>
          <div data-el="inspect"><p class="sub">Select a component to inspect it. Click two pin dots to wire them. Click a Button while running to press it.</p></div>
        </div>
      </div>`;

    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));
    this.el.palette.innerHTML = Object.entries(COMPONENT_TYPES).map(([type, spec]) => `
      <button class="palette-item" data-type="${type}" title="${esc(spec.desc)}">
        <span>${spec.emoji}</span><span>${esc(spec.label)}</span>
      </button>`).join('');
    this.drawAll();
  }

  bind() {
    this.el.palette.addEventListener('click', (e) => {
      const item = e.target.closest('[data-type]');
      if (!item) return;
      const rect = this.el.canvas.getBoundingClientRect();
      const comp = addComponent(this.circuit, item.dataset.type,
        rect.width / 2 + (Math.random() * 120 - 60),
        rect.height / 2 + (Math.random() * 100 - 50));
      if (comp) {
        this.drawAll();
        this.select(comp.id);
        toast(`${COMPONENT_TYPES[comp.type].label} placed — drag to move, click pins to wire.`, 'ok');
      }
    });

    this.el.run.addEventListener('click', () => this.runCode());
    this.el.stop.addEventListener('click', () => this.stop());
    this.el.step.addEventListener('click', () => this.stepLoop());
    this.el.clear.addEventListener('click', async () => {
      if (await confirmDialog('Clear board?', 'Remove all components and wires from the simulator?', { danger: true, confirmLabel: 'Clear' })) {
        this.circuit = createCircuit('My circuit');
        this.selected = null;
        this.drawAll();
      }
    });
    this.el.nets.addEventListener('click', () => {
      const nets = netReport(this.circuit);
      modal({
        title: 'Net report',
        body: nets.length
          ? `<p class="sub">Connected groups (for debugging your wiring):</p>${nets.map(g => `<div class="mono" style="font-size:11px;margin:6px 0;">${g.map(esc).join(' ↔ ')}</div>`).join('')}`
          : '<p class="sub">No connections yet — wire some pins first.</p>',
        actions: []
      });
    });

    // component dragging + pin wiring on the canvas
    const canvas = this.el.canvas;
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      const pinEl = e.target.closest('.pin-dot');
      const nodeEl = e.target.closest('.comp-node');
      if (pinEl && nodeEl) {
        const compId = nodeEl.dataset.id;
        const pinName = pinEl.dataset.pin;
        if (this.wiringFrom) {
          if (connect(this.circuit, this.wiringFrom.comp, this.wiringFrom.pin, compId, pinName)) {
            toast('Wire connected ⚡', 'ok');
          }
          this.wiringFrom = null;
          this.drawAll();
        } else {
          this.wiringFrom = { comp: compId, pin: pinName };
          pinEl.classList.add('wiring');
          toast('Now tap the other pin to complete the wire.', 'info', 'Wiring');
        }
        return;
      }
      if (nodeEl) {
        const comp = this.circuit.components.find(c => c.id === nodeEl.dataset.id);
        if (!comp) return;
        this.select(comp.id);
        if (this.running && comp.type === 'button') {
          this.interaction[comp.id] = { pressed: true };
          this.drawAll();
        }
        drag = { comp, startX: e.clientX, startY: e.clientY, ox: comp.x, oy: comp.y };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      // click empty space or wire
      const wireEl = e.target.closest('[data-wire]');
      if (wireEl) {
        disconnect(this.circuit, wireEl.dataset.wire);
        this.drawAll();
        toast('Wire removed', 'warn');
        return;
      }
      this.wiringFrom = null;
      this.select(null);
      this.drawAll();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const rect = canvas.getBoundingClientRect();
      drag.comp.x = Math.max(30, Math.min(rect.width - 30, drag.ox + (e.clientX - drag.startX)));
      drag.comp.y = Math.max(30, Math.min(rect.height - 30, drag.oy + (e.clientY - drag.startY)));
      this.drawAll();
    });
    canvas.addEventListener('pointerup', () => {
      if (drag && this.running && drag.comp.type === 'button') {
        this.interaction[drag.comp.id] = { pressed: false };
      }
      drag = null;
      this.drawAll();
    });
  }

  select(id) {
    this.selected = id;
    const comp = this.circuit.components.find(c => c.id === id);
    const box = this.el.inspect;
    if (!comp) {
      box.innerHTML = '<p class="sub">Select a component to inspect it. Click two pin dots to wire them.</p>';
      return;
    }
    const spec = COMPONENT_TYPES[comp.type];
    const propsHtml = Object.entries(comp.props).map(([k, v]) => {
      if (k === 'value' || k === 'ohms' || k === 'angle' || k === 'freq') {
        return `<label class="field"><span>${esc(k)}</span>
          <input class="input" data-prop="${k}" type="number" value="${v}"></label>`;
      }
      return `<label class="field"><span>${esc(k)}</span>
        <input class="input" data-prop="${k}" value="${esc(v)}"></label>`;
    }).join('');
    box.innerHTML = `
      <div style="text-align:center;font-size:38px;">${spec.emoji}</div>
      <h3 style="text-align:center;">${esc(spec.label)}</h3>
      <p class="sub" style="text-align:center;">${esc(spec.desc)}</p>
      ${propsHtml}
      <p class="sub">Pins: <span class="mono">${esc((comp.extraPins || Object.keys(comp.pins)).join(', '))}</span></p>
      <button class="btn small danger" data-el="del" style="width:100%;margin-top:8px;">Remove component</button>
      <button class="btn small" data-el="rot" style="width:100%;margin-top:6px;">Rotate</button>`;
    box.querySelectorAll('[data-prop]').forEach(inp => {
      inp.addEventListener('change', () => {
        const k = inp.dataset.prop;
        comp.props[k] = inp.type === 'number' ? Number(inp.value) : inp.value;
        this.drawAll();
      });
    });
    box.querySelector('[data-el="del"]').addEventListener('click', () => {
      removeComponent(this.circuit, comp.id);
      this.select(null);
      this.drawAll();
    });
    box.querySelector('[data-el="rot"]').addEventListener('click', () => {
      comp.rotation = (comp.rotation + 90) % 360;
      this.drawAll();
    });
    void id;
  }

  drawAll() {
    const canvas = this.el.canvas;
    const svg = this.el.svg;
    const rect = canvas.getBoundingClientRect();

    // wires
    let wireSvg = '';
    for (const w of this.circuit.wires) {
      const a = this.pinXY(w.from.comp, w.from.pin);
      const b = this.pinXY(w.to.comp, w.to.pin);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 26;
      wireSvg += `<path class="wire" data-wire="${w.id}" d="M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}" />`;
    }
    svg.innerHTML = wireSvg;

    // components
    canvas.querySelectorAll('.comp-node').forEach(n => n.remove());
    for (const comp of this.circuit.components) {
      const spec = COMPONENT_TYPES[comp.type];
      const node = document.createElement('div');
      node.className = `comp-node ${comp.id === this.selected ? 'selected' : ''}`;
      node.dataset.id = comp.id;
      node.style.left = `${comp.x}px`;
      node.style.top = `${comp.y}px`;

      let litCls = '';
      const state = this.lastEval?.components?.[comp.id];
      if (comp.type === 'led' && state?.on) litCls = 'lit';
      if (comp.type === 'button' && state?.pressed) litCls = 'lit';

      node.innerHTML = `
        <div class="comp-emoji ${litCls}" style="${comp.rotation ? `transform: rotate(${comp.rotation}deg)` : ''}">
          ${spec.emoji}
        </div>
        <div class="comp-label">${esc(spec.label)}${comp.type === 'led' && state?.on ? ' · ON' : ''}</div>`;

      const pinNames = comp.extraPins
        ? (comp.type.startsWith('board_') ? ['D13', 'D12', 'D2', 'A0', 'GND', '5V'] : comp.extraPins.slice(0, 6))
        : Object.keys(comp.pins || {});
      for (const pin of pinNames) {
        const pos = this.pinOffset(comp, pin);
        const dot = document.createElement('div');
        dot.className = `pin-dot ${this.wiringFrom?.comp === comp.id && this.wiringFrom?.pin === pin ? 'wiring' : ''}`;
        dot.dataset.pin = pin;
        dot.title = `${spec.label}.${pin} — tap to wire`;
        dot.style.left = `calc(50% + ${pos.x}px - 6.5px)`;
        dot.style.top = `calc(50% + ${pos.y}px - 6.5px)`;
        node.appendChild(dot);
      }
      canvas.appendChild(node);
    }
  }

  pinOffset(comp, pin) {
    const table = PIN_POS[comp.type];
    if (table && table[pin]) {
      const [x, y] = table[pin];
      const r = (comp.rotation || 0) * Math.PI / 180;
      return {
        x: x * Math.cos(r) - y * Math.sin(r),
        y: x * Math.sin(r) + y * Math.cos(r)
      };
    }
    // board pins around the border of the board node
    const idx = (comp.extraPins || []).indexOf(pin);
    if (idx >= 0) {
      return { x: -70 + (idx % 6) * 28, y: idx < 6 ? -46 : 46 };
    }
    return { x: 0, y: -30 };
  }

  pinXY(compId, pin) {
    const comp = this.circuit.components.find(c => c.id === compId);
    if (!comp) return null;
    const off = this.pinOffset(comp, pin);
    return { x: comp.x + off.x, y: comp.y + off.y };
  }

  /* ---------------- simulation control ---------------- */
  hostBridge() {
    return {
      now: () => Date.now(),
      print: (s) => {
        this.lastRunOutput += s;
        this.el.out.textContent = this.lastRunOutput.slice(-6000);
      },
      pinMode: (pin, mode) => {
        const name = `D${pin}`;
        this.mcu.pins[name] = this.mcu.pins[name] || { mode: 'output', value: 0 };
        this.mcu.pins[name].mode = mode === 2 ? 'input' : mode === 1 ? 'output' : 'input';
      },
      digitalWrite: (pin, v) => {
        const name = `D${pin}`;
        (this.mcu.pins[name] = this.mcu.pins[name] || { mode: 'output', value: 0 }).value = v ? 1 : 0;
      },
      digitalRead: (pin) => this.lastEval?.readDigital?.(`D${pin}`) ?? 0,
      analogRead: (pin) => this.lastEval?.readAnalog?.(typeof pin === 'number' && pin >= 14 ? `A${pin - 14}` : `A${pin}`) ?? 0,
      analogWrite: (pin, v) => {
        const name = `D${pin}`;
        this.mcu.pins[name] = { mode: 'pwm', value: v };
      },
      tone: (pin, freq) => {
        const buzzer = this.circuit.components.find(c => c.type === 'buzzer');
        if (buzzer) buzzer.props.freq = freq;
      }
    };
  }

  compileProgram() {
    return this.opts.getCompiledProgram?.();
  }

  runCode() {
    const res = this.compileProgram();
    if (!res || !res.ok) {
      toast('Fix the compile errors first (Compiler tab).', 'err', 'Sim cannot start');
      this.opts.onShowDiagnostics?.();
      return;
    }
    this.stop();
    this.lastRunOutput = '';
    this.vm = new VM(res.program, this.hostBridge(), { limits: { maxStepsPerRun: 2e6 } });
    try {
      this.vm.callFunction('setup', []);
    } catch (e) {
      this.runtimeError(e.message, e.line);
      return;
    }
    this.running = true;
    this.cycles = 0;
    this.el.status.textContent = 'running ▶';
    this.el.status.className = 'chip ok';
    this.opts.onStat?.('sim_run');
    toast('Simulation running — click buttons/pots to interact.', 'ok', '🔌 Sim');

    const tick = () => {
      if (!this.running || !this.vm) return;
      try {
        this.lastEval = evaluate(this.circuit, this.mcu, this.interaction);
        this.vm.callFunction('loop', []);
        this.cycles++;
        this.el.cycles.textContent = `loop × ${this.cycles}`;
      } catch (e) {
        this.runtimeError(e.message || String(e), e.line);
        return;
      }
      this.lastEval = evaluate(this.circuit, this.mcu, this.interaction);
      this.drawAll();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stepLoop() {
    const res = this.compileProgram();
    if (!res || !res.ok) { toast('Nothing to step — compile first.', 'warn'); return; }
    if (!this.vm) {
      this.vm = new VM(res.program, this.hostBridge(), { limits: { maxStepsPerRun: 2e6 } });
      this.vm.callFunction('setup', []);
      this.lastRunOutput = '';
    }
    try {
      this.lastEval = evaluate(this.circuit, this.mcu, this.interaction);
      this.vm.callFunction('loop', []);
      this.cycles = (this.cycles || 0) + 1;
      this.el.cycles.textContent = `loop × ${this.cycles}`;
      this.el.status.textContent = 'stepping ⏭';
      this.lastEval = evaluate(this.circuit, this.mcu, this.interaction);
      this.drawAll();
    } catch (e) {
      this.runtimeError(e.message || String(e), e.line);
    }
  }

  runtimeError(message, line) {
    this.stop();
    toast(`Runtime error${line ? ` at line ${line}` : ''}: ${message}`, 'err', '💥 Sim stopped', 7000);
    this.el.status.textContent = `error${line ? ` · line ${line}` : ''}`;
    this.el.status.className = 'chip err';
    this.opts.onRuntimeError?.(message, line);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.el.status.textContent = 'stopped ⏹';
    this.el.status.className = 'chip';
    this.interaction = {};
  }
}
