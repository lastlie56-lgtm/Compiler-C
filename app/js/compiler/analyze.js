/* CoreForge CPA — code analysis: metrics, structure map, explanation helpers.
 * Powers the AI pal, the "Code Health" panel and compile-test scoring. */

export function analyzeCode(source, language = 'c') {
  const src = String(source ?? '');
  const lines = src.split('\n');
  const codeLines = lines.filter(l => l.trim() && !/^\s*(\/\/|#|\*|\/\*)/.test(l)).length;
  const commentLines = lines.filter(l => /^\s*(\/\/|#(?!\[)|\*|\/\*)/.test(l)).length;

  const functions = [];
  const fnRe = language.startsWith('py')
    ? /^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm
    : /\b(?:void|int|float|double|char|bool|long|short|byte|uint8_t|int32_t|size_t|auto)\s+\*?([A-Za-z_]\w*)\s*\(([^;{)]*)\)\s*\{/gm;
  let m;
  while ((m = fnRe.exec(src))) {
    functions.push({
      name: m[1],
      params: m[2].split(',').map(s => s.trim()).filter(Boolean),
      line: src.slice(0, m.index).split('\n').length
    });
  }

  const loops = (src.match(/\b(for|while|do)\b/g) || []).length;
  const branches = (src.match(/\b(if|else|switch|case|elif)\b/g) || []).length;
  const calls = [...src.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)]
    .map(x => x[1])
    .filter(n => !['if', 'for', 'while', 'switch', 'return', 'sizeof', 'int', 'void', 'char', 'float', 'double'].includes(n));
  const callCounts = {};
  for (const c of calls) callCounts[c] = (callCounts[c] || 0) + 1;

  const complexity = 1 + loops + branches + (src.match(/&&|\|\|/g) || []).length;

  const chars = src.length;
  let longestLine = 0;
  lines.forEach(l => { if (l.length > longestLine) longestLine = l.length; });

  return {
    lines: lines.length, codeLines, commentLines,
    chars, longestLine,
    functions, functionCount: functions.length,
    loops, branches, complexity,
    complexityLabel: complexity < 10 ? 'simple' : complexity < 25 ? 'moderate' : complexity < 60 ? 'complex' : 'very complex',
    callCounts,
    uniqueCalls: Object.keys(callCounts).length,
    language
  };
}

/** Health score 0-100 for the Code Health meter. */
export function healthScore(source, language, diagnostics) {
  const a = analyzeCode(source, language);
  let score = 100;
  score -= diagnostics.filter(d => d.severity === 'error').length * 12;
  score -= diagnostics.filter(d => d.severity === 'warning').length * 5;
  score -= diagnostics.filter(d => d.severity === 'info').length * 1.5;
  if (a.codeLines > 0 && a.commentLines / a.codeLines < 0.05 && a.codeLines > 30) score -= 6;
  if (a.complexity > 40) score -= 8;
  if (a.lines > 800) score -= 5;
  if (a.functionCount === 0 && a.codeLines > 25) score -= 8;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/** Structural summary used by the AI pal ("explain my code"). */
export function describeStructure(source, language) {
  const a = analyzeCode(source, language);
  const parts = [];
  if (a.functionCount === 0) {
    parts.push('The code has no functions yet — it runs top-to-bottom.');
  } else {
    const names = a.functions.map(f => `${f.name}(${f.params.length} param${f.params.length === 1 ? '' : 's'})`);
    parts.push(`It defines ${a.functionCount} function${a.functionCount === 1 ? '' : 's'}: ${names.join(', ')}.`);
  }
  if (a.loops) parts.push(`There ${a.loops === 1 ? 'is 1 loop' : `are ${a.loops} loops`} and ${a.branches} branch${a.branches === 1 ? '' : 'es'}.`);
  parts.push(`Overall complexity looks ${a.complexityLabel} (score ${a.complexity}).`);
  if (a.commentLines === 0 && a.codeLines > 15) parts.push('Adding a few comments would make it easier for others to learn from.');
  return parts.join(' ');
}

const GLOSSARY = {
  gpio: 'GPIO = General Purpose Input/Output. Those pins on your board can read buttons (input) or drive LEDs (output).',
  pwm: 'PWM = Pulse Width Modulation. Flickering a pin so fast that it looks like an "average" voltage — used for dimming LEDs and driving motors.',
  uart: 'UART = Universal Asynchronous Receiver/Transmitter — the classic serial port (TX/RX). Serial.println() uses it.',
  i2c: 'I²C = Inter-Integrated Circuit. A 2-wire bus (SDA + SCL) for connecting many sensors with just two pins.',
  spi: 'SPI = Serial Peripheral Interface. A fast 4-wire bus (MOSI, MISO, SCK, CS) for displays, SD cards and more.',
  adc: 'ADC = Analog-to-Digital Converter. Turns a voltage (like from a potentiometer) into a number, e.g. 0–1023.',
  pwm_vs_dac: 'PWM "fakes" analog output; a true DAC produces a real voltage. Most small boards only have PWM.',
  interrupt: 'Interrupts pause your code the moment something happens (like a button press) — great for responsiveness.',
  debounce: 'Mechanical buttons bounce electricically for ~5ms. Debouncing waits for the signal to settle so one press = one event.',
  pullup: 'A pull-up resistor keeps a pin at HIGH when nothing is connected. INPUT_PULLUP enables a built-in one — wire buttons to GND.',
  led: 'LED = Light Emitting Diode. Current only flows one way (long leg = anode = +). Always use a resistor (~220Ω) in series.',
  resistor: 'Resistors limit current. Color bands encode their value. In circuits they protect LEDs and set signal levels.',
  ohm: "Ohm's law: V = I × R. Voltage = current × resistance. Example: 5V across 220Ω gives ~23mA.",
  capacitor: 'Capacitors store charge briefly — used for smoothing power supplies and filtering noisy signals.',
  transistor: 'A transistor is an electronic switch: a small signal on the base controls a bigger current on the collector.',
  servo: 'A servo is a motor with position feedback — write angle values (0–180°) to move it.',
  stepper: 'Stepper motors move in precise steps — great for 3D printers and CNC.',
  sensor: 'Sensors convert the physical world (temperature, light, distance) into electrical signals your board can read.',
  serial: 'Serial is your debug window: Serial.println() sends text to the Serial Monitor at a chosen baud rate.',
  baud: 'Baud = symbols per second on a serial line. 9600 and 115200 are the most common speeds — both ends must match.',
  bit: 'A bit is one 0 or 1. A byte is 8 bits (256 values).',
  binary: 'Binary is base-2. 0b1010 = 10 in decimal. Each bit doubles: 1,2,4,8,16...',
  hex: 'Hex is base-16 (0–9, A–F). 0xFF = 255. One hex digit = 4 bits.',
  stack: 'The stack stores function calls and local variables. Too much recursion overflows it — that is why the app limits call depth.',
  heap: 'The heap is dynamically allocated memory (new/malloc). Fragmentation on tiny boards is why embedded code avoids it.',
  buffer: 'A buffer is a block of memory holding data in transit. Undersized buffers are the #1 source of overflow bugs.',
  firmware: 'Firmware is the software stored inside a microcontroller (your compiled .bin).',
  bootloader: 'A bootloader is a tiny program that accepts new firmware over USB/serial — that is what the Flasher talks to.',
  flash: 'Flash memory stores your program even without power. It can be written thousands of times, not infinitely.',
  compile: 'Compiling turns human-readable code into machine code (.bin). Linking merges code+libraries into the final image.',
  linker: 'The linker combines compiled objects and resolves symbol addresses into the final binary.',
  opcode: 'An opcode is one instruction for a processor (or for the CoreForge VM).',
  vm: 'A virtual machine executes portable bytecode. CoreForge compiles to bytecode that runs safely in the simulator.',
  volatile: 'volatile tells the compiler "this value can change outside normal flow" (e.g. in interrupts) — never optimize it away.',
  static: 'static has two meanings: "keep this variable alive between calls" (locals) or "internal linkage" (globals).',
  pointer: 'A pointer holds a memory address. Powerful but dangerous — CoreForge\'s offline subset uses arrays instead.',
  struct: 'A struct groups related variables. Not in the offline subset yet — use parallel arrays.',
  array: 'An array stores many values of one type under one name, indexed from 0.',
  loop: 'Loops repeat code: for (known count), while (condition), do-while (at least once).',
  function: 'Functions package reusable logic. They take parameters and can return a value.',
  recursion: 'Recursion is a function calling itself. Always design a base case or it never stops.',
  variable: 'A variable is a named piece of memory. Declare its type, then read or write it.',
  constant: 'A constant never changes (#define PI 3.14). Compilers can optimize them heavily.',
  bug: 'Bugs are mistakes. The Diagnostics panel finds many automatically — read the line number and fix hint.',
  debugger: 'A debugger runs code step-by-step, showing variables — the Sim tab does this visually.',
  compiler_warning: 'Warnings are not fatal, but they point at likely mistakes. Good code compiles with zero warnings.',
  ram: 'RAM is working memory — fast but lost on power-off. Stack + heap live here.',
  rom: 'ROM stores data permanently. Flash is reprogrammable ROM.',
  schematic: 'A schematic is the map of a circuit: symbols instead of pictures of parts.',
  breadboard: 'A breadboard lets you build circuits without soldering — the Sim tab is a virtual one.',
  multimeter: 'A multimeter measures voltage, current and resistance. The most useful tool on your bench.',
  esd: 'ESD = electrostatic discharge. Static electricity can kill chips — ground yourself before handling them.',
  decoupling: 'Decoupling capacitors (100nF) close to power pins absorb noise. Always include them.',
  watchdog: 'A watchdog timer resets the board if your code hangs — a classic reliability trick.',
  bootloader_lock: 'Some chips lock their bootloader region to prevent erasure — features, not bugs.',
  fuse: 'Fuses configure AVR chips (clock speed, brown-out). Wrong fuses can "brick" a board until high-voltage reset.',
  ota: 'OTA = over-the-air updates. Firmware delivered wirelessly — always verify signatures (CoreForge does).',
  latency: 'Latency is delay between cause and effect. Interrupts and millis()-based code reduce it.',
  throughput: 'Throughput is data per second. Baud rate sets serial throughput.',
  pull_down: 'A pull-down resistor keeps a pin LOW when unconnected — the counterpart of INPUT_PULLUP.'
};

export function glossaryLookup(term) {
  const t = String(term || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (GLOSSARY[t]) return GLOSSARY[t];
  for (const [k, v] of Object.entries(GLOSSARY)) {
    if (k.includes(t) || t.includes(k)) return v;
  }
  return null;
}

export function glossaryTerms() { return Object.keys(GLOSSARY); }
