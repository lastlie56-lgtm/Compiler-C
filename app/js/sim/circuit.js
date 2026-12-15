/* CoreForge CPA — circuit simulator engine (logic-level + analog-ish approximation,
 * inspired by Autodesk Tinkercad Circuits & Wokwi — credited in CREDITS.md).
 * Pure JS: the UI drives it; the VM talks to it through the host bridge. */

export const COMPONENT_TYPES = {
  led: {
    label: 'LED', emoji: '💡', category: 'output',
    pins: ['anode', 'cathode'], props: { color: '#ff3b30' },
    desc: 'Lights up when current flows anode → cathode.'
  },
  rgb_led: {
    label: 'RGB LED', emoji: '🌈', category: 'output',
    pins: ['r', 'g', 'b', 'common'], props: { color: '#af52de' },
    desc: 'Three colors in one package.'
  },
  resistor: {
    label: 'Resistor', emoji: '〰️', category: 'passive',
    pins: ['a', 'b'], props: { ohms: 220 },
    desc: 'Limits current (ohms).'
  },
  button: {
    label: 'Button', emoji: '🔘', category: 'input',
    pins: ['a', 'b'], props: { momentary: true },
    desc: 'Connects its pins while pressed.'
  },
  potentiometer: {
    label: 'Potentiometer', emoji: '🎛️', category: 'input',
    pins: ['a', 'wiper', 'b'], props: { value: 512 },
    desc: 'Adjustable voltage divider (turn it while running).'
  },
  photoresistor: {
    label: 'Light sensor', emoji: '☀️', category: 'input',
    pins: ['a', 'b'], props: { value: 600 },
    desc: 'Analog light level.'
  },
  tempsensor: {
    label: 'Temp sensor', emoji: '🌡️', category: 'input',
    pins: ['out', 'gnd'], props: { value: 25 },
    desc: 'Analog temperature (°C).'
  },
  buzzer: {
    label: 'Buzzer', emoji: '🔔', category: 'output',
    pins: ['a', 'b'], props: { freq: 0 },
    desc: 'Beeps when driven with tone().'
  },
  servo: {
    label: 'Servo motor', emoji: '🔄', category: 'output',
    pins: ['signal', 'vcc', 'gnd'], props: { angle: 90 },
    desc: 'Moves to an angle 0–180°.'
  },
  motor: {
    label: 'DC motor', emoji: '⚙️', category: 'output',
    pins: ['a', 'b'], props: { speed: 0 },
    desc: 'Spins when driven by PWM.'
  },
  vcc: {
    label: 'VCC (5V)', emoji: '➕', category: 'power',
    pins: ['vcc'], props: {},
    desc: 'Power source.'
  },
  gnd: {
    label: 'GND', emoji: '➖', category: 'power',
    pins: ['gnd'], props: {},
    desc: 'Common ground.'
  },
  board_uno: {
    label: 'Board: Uno-style', emoji: '🟦', category: 'board',
    pins: [], props: { digitalPins: 14, analogPins: 6 },
    desc: 'ATmega-style board: D0–D13, A0–A5.'
  },
  board_esp: {
    label: 'Board: ESP32-style', emoji: '🟥', category: 'board',
    pins: [], props: { digitalPins: 20, analogPins: 8 },
    desc: 'WiFi-class board (simulated offline).'
  }
};

export const BOARD_PINS = (type) => {
  const p = [];
  const np = type === 'board_esp' ? 20 : 14;
  const na = type === 'board_esp' ? 8 : 6;
  for (let i = 0; i < np; i++) p.push(`D${i}`);
  for (let i = 0; i < na; i++) p.push(`A${i}`);
  p.push('GND', '5V', '3V3');
  return p;
};

let _id = 1;
export function createCircuit(name = 'My circuit') {
  return {
    id: 'ckt-' + (_id++), name,
    components: [], wires: [], meta: { created: Date.now() }
  };
}

export function addComponent(circuit, type, x, y) {
  const spec = COMPONENT_TYPES[type];
  if (!spec) return null;
  const comp = {
    id: 'cmp-' + (_id++), type, x, y, rotation: 0,
    props: JSON.parse(JSON.stringify(spec.props)),
    pins: Object.fromEntries(spec.pins.map(p => [p, { x: 0, y: 0, net: null }])),
    extraPins: type.startsWith('board_') ? BOARD_PINS(type) : undefined
  };
  circuit.components.push(comp);
  return comp;
}

export function connect(circuit, fromComp, fromPin, toComp, toPin) {
  if (fromComp === toComp && fromPin === toPin) return false;
  const dup = circuit.wires.some(w =>
    (w.from.comp === fromComp && w.from.pin === fromPin && w.to.comp === toComp && w.to.pin === toPin) ||
    (w.from.comp === toComp && w.from.pin === toPin && w.to.comp === fromComp && w.to.pin === fromPin));
  if (dup) return false;
  circuit.wires.push({
    id: 'w-' + (_id++),
    from: { comp: fromComp, pin: fromPin },
    to: { comp: toComp, pin: toPin }
  });
  return true;
}

export function disconnect(circuit, wireId) {
  circuit.wires = circuit.wires.filter(w => w.id !== wireId);
}

export function removeComponent(circuit, compId) {
  circuit.components = circuit.components.filter(c => c.id !== compId);
  circuit.wires = circuit.wires.filter(w => w.from.comp !== compId && w.to.comp !== compId);
}

/* ---------------- Union–Find net solver ---------------- */
class UnionFind {
  constructor() { this.parent = new Map(); }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    if (this.parent.get(x) !== x) this.parent.set(x, this.find(this.parent.get(x)));
    return this.parent.get(x);
  }
  union(a, b) { this.parent.set(this.find(a), this.find(b)); }
}

/**
 * Build electrical nets: wires join pins; resistors join nets (treated as ideal
 * for logic-level simulation); buttons join while pressed; pots join a–wiper/b–wiper
 * proportionally (analog value written to wiper net).
 */
export function solveNets(circuit, interaction = {}) {
  const uf = new UnionFind();
  const key = (comp, pin) => `${comp}:${pin}`;

  for (const w of circuit.wires) uf.union(key(w.from.comp, w.from.pin), key(w.to.comp, w.to.pin));

  for (const c of circuit.components) {
    if (c.type === 'resistor') uf.union(key(c.id, 'a'), key(c.id, 'b'));
    if (c.type === 'button' && interaction[c.id]?.pressed) uf.union(key(c.id, 'a'), key(c.id, 'b'));
    if (c.type === 'vcc') { /* singleton */ }
    if (c.type === 'potentiometer') {
      // wiper joins "a" side proportionally — analog source handled separately
    }
    if (c.type === 'photoresistor' || c.type === 'tempsensor') {
      uf.union(key(c.id, 'a'), key(c.id, 'b'));
    }
    if (c.type === 'motor' || c.type === 'buzzer') uf.union(key(c.id, 'a'), key(c.id, 'b'));
    if (c.type === 'servo') uf.union(key(c.id, 'vcc'), key(c.id, 'gnd'));
    if (c.type === 'led' || c.type === 'rgb_led') {
      // diode: don't union — direction matters; handled in evaluation
    }
    if (c.type.startsWith('board_')) {
      // board pins don't self-union
    }
  }

  const nets = new Map(); // netRoot → { driven: 0|1|null, pwm: n|null, analog: n|null, gnd: bool, vcc: bool }
  const getNet = (root) => {
    if (!nets.has(root)) nets.set(root, { driven: null, pwm: null, analog: null, gnd: false, vcc: false });
    return nets.get(root);
  };

  // Power sources
  for (const c of circuit.components) {
    if (c.type === 'gnd') getNet(uf.find(key(c.id, 'gnd'))).gnd = true;
    if (c.type === 'vcc') { const n = getNet(uf.find(key(c.id, 'vcc'))); n.vcc = true; n.driven = 1; }
  }

  return { uf, key, nets, getNet };
}

/**
 * Evaluate circuit state from MCU pin modes/values.
 * mcu = { pins: { D13: {mode:'output'|'input'|'pwm'|'analog', value: n} } }
 * interaction = { cmpId: { pressed?: bool, value?: number } }
 */
export function evaluate(circuit, mcu, interaction = {}) {
  const { uf, key, getNet } = solveNets(circuit, interaction);
  const result = { pins: {}, components: {}, warnings: [] };

  // MCU drives nets
  const board = circuit.components.find(c => c.type.startsWith('board_'));
  if (board && mcu?.pins) {
    for (const [pinName, state] of Object.entries(mcu.pins)) {
      const root = uf.find(key(board.id, pinName));
      const net = getNet(root);
      if (state.mode === 'output') { net.driven = state.value ? 1 : 0; net.pwm = null; }
      if (state.mode === 'pwm') { net.driven = state.value > 127 ? 1 : 0; net.pwm = state.value; }
    }
  }

  // Analog sensors publish values on their nets
  for (const c of circuit.components) {
    const iv = interaction[c.id] || {};
    if (c.type === 'potentiometer') {
      const v = iv.value !== undefined ? iv.value : c.props.value;
      const root = uf.find(key(c.id, 'wiper'));
      getNet(root).analog = Math.max(0, Math.min(1023, Math.round(v)));
    }
    if (c.type === 'photoresistor') {
      const v = iv.value !== undefined ? iv.value : c.props.value;
      getNet(uf.find(key(c.id, 'a'))).analog = Math.max(0, Math.min(1023, Math.round(v)));
    }
    if (c.type === 'tempsensor') {
      const v = iv.value !== undefined ? iv.value : c.props.value;
      // map -10..60°C to 0..1023
      getNet(uf.find(key(c.id, 'out'))).analog = Math.max(0, Math.min(1023, Math.round((v + 10) * 1023 / 70)));
    }
  }

  // read helpers for the VM host bridge
  const readDigital = (pinName) => {
    if (!board) return 0;
    const net = getNet(uf.find(key(board.id, pinName)));
    if (net.driven !== null) return net.driven;
    if (net.vcc) return 1;
    if (net.gnd) return 0;
    // button pulls to GND when pressed and other side is GND
    return 0;
  };
  const readAnalog = (pinName) => {
    if (!board) return 0;
    const net = getNet(uf.find(key(board.id, pinName)));
    if (net.analog !== null) return net.analog;
    if (net.driven !== null) return net.driven ? 1023 : 0;
    return 0;
  };
  result.readDigital = readDigital;
  result.readAnalog = readAnalog;

  // LED states
  for (const c of circuit.components) {
    if (c.type === 'led') {
      const an = getNet(uf.find(key(c.id, 'anode')));
      const ca = getNet(uf.find(key(c.id, 'cathode')));
      let on = false;
      if (an.driven === 1 && (ca.gnd || ca.driven === 0)) on = true;
      if (an.pwm !== null && an.pwm > 32 && (ca.gnd || ca.driven === 0)) on = true;
      if (an.vcc && (ca.gnd || ca.driven === 0)) on = true;
      result.components[c.id] = { on, brightness: an.pwm !== null ? an.pwm / 255 : (on ? 1 : 0) };
    }
    if (c.type === 'rgb_led') {
      const common = getNet(uf.find(key(c.id, 'common')));
      const ch = ['r', 'g', 'b'];
      const state = {};
      for (const k of ch) {
        const n = getNet(uf.find(key(c.id, k)));
        const high = n.driven === 1 || n.vcc;
        const low = common.gnd || common.driven === 0;
        state[k] = (high && low) ? (n.pwm !== null ? n.pwm / 255 : 1) : 0;
      }
      result.components[c.id] = state;
    }
    if (c.type === 'buzzer') {
      const a = getNet(uf.find(key(c.id, 'a')));
      result.components[c.id] = { on: a.driven === 1 || (a.pwm !== null && a.pwm > 0), freq: c.props.freq || 0 };
    }
    if (c.type === 'servo') {
      const s = getNet(uf.find(key(c.id, 'signal')));
      result.components[c.id] = { angle: c.props.angle, driven: s.driven };
    }
    if (c.type === 'motor') {
      const a = getNet(uf.find(key(c.id, 'a')));
      result.components[c.id] = { speed: a.pwm !== null ? a.pwm / 255 : (a.driven === 1 ? 1 : 0) };
    }
    if (c.type === 'button') {
      result.components[c.id] = { pressed: !!interaction[c.id]?.pressed };
    }
  }

  // Floating input warning
  if (board && mcu?.pins) {
    for (const [pinName, state] of Object.entries(mcu.pins)) {
      if (state.mode === 'input') {
        const net = getNet(uf.find(key(board.id, pinName)));
        if (net.driven === null && !net.gnd && !net.vcc && net.analog === null) {
          result.pins[pinName] = 'floating';
        }
      }
    }
    if (Object.values(result.pins).includes('floating')) {
      result.warnings.push('Some input pins are floating (unconnected). Use INPUT_PULLUP or wire them.');
    }
  }

  return result;
}

/** Human-readable net list for debugging circuits. */
export function netReport(circuit) {
  const { uf, key } = solveNets(circuit, {});
  const groups = new Map();
  for (const c of circuit.components) {
    for (const pin of (c.extraPins || Object.keys(c.pins || {}))) {
      const root = uf.find(key(c.id, pin));
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(`${c.type}#${c.id.slice(-4)}.${pin}`);
    }
  }
  return [...groups.values()].filter(g => g.length > 1);
}
