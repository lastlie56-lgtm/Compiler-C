/* CoreForge CPA — offline AI pal ("Chip"). 100% on-device: no network, no API keys,
 * no data leaves the phone. Rule-based assistance: analyze, explain, suggest fixes,
 * continue code, embedded Q&A (glossary + recipes), safe math. Inspired by pair-
 * programming assistants (see CREDITS.md) but entirely local. */
import { lint } from '../compiler/diagnostics.js';
import { compileC } from '../compiler/c-compiler.js';
import { compilePython } from '../compiler/py-compiler.js';
import { analyzeCode, describeStructure, healthScore, glossaryLookup, glossaryTerms } from '../compiler/analyze.js';
import { translate, canTranslate } from '../compiler/translator.js';

export const PAL_NAME = 'Chip';

const RECIPES = {
  blink: 'Blink an LED:\n\nint led = 13;\nvoid setup() {\n  pinMode(led, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(led, HIGH);\n  delay(500);\n  digitalWrite(led, LOW);\n  delay(500);\n}',
  button: 'Read a button (with INPUT_PULLUP — wire button to GND):\n\nint btn = 2;\nvoid setup() {\n  pinMode(btn, INPUT_PULLUP);\n  Serial.begin(9600);\n}\nvoid loop() {\n  if (digitalRead(btn) == LOW) {\n    Serial.println("pressed");\n    delay(200); // debounce\n  }\n}',
  fade: 'Fade an LED with PWM:\n\nint led = 9;\nvoid setup() { pinMode(led, OUTPUT); }\nvoid loop() {\n  for (int v = 0; v <= 255; v += 5) {\n    analogWrite(led, v);\n    delay(20);\n  }\n  for (int v = 255; v >= 0; v -= 5) {\n    analogWrite(led, v);\n    delay(20);\n  }\n}',
  servo: 'Move a servo to 90 degrees (standard Arduino Servo API):\n\n#include <Servo.h>\nServo myServo;\nvoid setup() {\n  myServo.attach(9);\n  myServo.write(90);\n}\nvoid loop() {}',
  sensor: 'Read an analog sensor (e.g. potentiometer on A0):\n\nvoid setup() { Serial.begin(9600); }\nvoid loop() {\n  int value = analogRead(A0);   // 0..1023\n  Serial.println(value);\n  delay(100);\n}',
  debounce: 'Debounce a button with millis() (non-blocking):\n\nint btn = 2;\nint lastReading = HIGH;\nint stable = HIGH;\nunsigned long lastChange = 0;\n\nvoid setup() { pinMode(btn, INPUT_PULLUP); }\n\nvoid loop() {\n  int r = digitalRead(btn);\n  if (r != lastReading) { lastChange = millis(); lastReading = r; }\n  if (millis() - lastChange > 50 && r != stable) {\n    stable = r;\n    if (stable == LOW) { /* one clean press */ }\n  }\n}',
  blink_no_delay: 'Blink WITHOUT delay() — responsive code:\n\nint led = 13;\nunsigned long previous = 0;\nint state = LOW;\n\nvoid setup() { pinMode(led, OUTPUT); }\n\nvoid loop() {\n  unsigned long now = millis();\n  if (now - previous >= 500) {\n    previous = now;\n    state = state == LOW ? HIGH : LOW;\n    digitalWrite(led, state);\n  }\n}',
  serial: 'Talk to the Serial Monitor:\n\nvoid setup() {\n  Serial.begin(9600);\n  Serial.println("Hello from my board!");\n}\nvoid loop() {\n  if (Serial.available() > 0) {\n    int c = Serial.read();\n    Serial.print("I received: ");\n    Serial.println(c);\n  }\n}'
};

const KNOWLEDGE = [
  { q: /hello|hi\b|hey\b|good (morning|evening)/i, a: () => `Hey! I'm ${PAL_NAME}, your offline coding pal. Ask me to analyze your code, explain a concept (try "what is PWM?"), suggest a fix, or give me a recipe (try "blink" or "button"). Everything runs on your device.` },
  { q: /what can you do|help$|commands|features/i, a: () => [
    'Here is what I can do — fully offline:',
    '• "analyze" — review the current code',
    '• "explain" — describe what the code does',
    '• "fix" — suggest fixes for the top problems',
    '• "continue" — generate the next part of your code',
    '• "translate to python" — port the current code',
    '• "what is <term>" — embedded glossary (PWM, I2C, debounce...)',
    '• "blink" / "button" / "fade" / "servo" / "sensor" — code recipes',
    '• any arithmetic, e.g. "(5+3)*2 / 4"'
  ].join('\n') },
  { q: /recipe|example|show me/i, a: () => `Try one of these recipes by name: ${Object.keys(RECIPES).join(', ')}.` }
];

export function palRespond(input, context = {}) {
  const text = String(input ?? '').trim();
  const code = String(context.code ?? '');
  const language = context.language || 'c';
  const lower = text.toLowerCase();

  if (!text) return { text: 'Say something like "analyze my code" or "what is I2C?"', mood: 'idle' };

  // math (safe arithmetic only — never eval)
  const mathMatch = text.replace(/[=?]/g, '').match(/^[\d\s+\-*/().%^]+$/);
  if (mathMatch && /\d/.test(text) && /[+\-*/^%]/.test(text)) {
    try {
      const value = safeMath(text);
      if (value !== null) return { text: `${text.replace(/[=?]/g, '').trim()} = ${value}`, mood: 'think' };
    } catch { /* fall through */ }
  }

  // glossary
  const termMatch = lower.match(/what(?:'s| is| are)?\s+(?:an?\s+|the\s+)?([a-z0-9_ ]{2,24})\??$/i) ||
    lower.match(/explain\s+([a-z0-9_ ]{2,24})\??$/i);
  if (termMatch) {
    const term = termMatch[1].trim().replace(/\s+/g, '_');
    const g = glossaryLookup(term) || glossaryLookup(term.replace(/s$/, ''));
    if (g) return { text: g, mood: 'teach' };
  }

  // recipes
  for (const [name, codeText] of Object.entries(RECIPES)) {
    if (lower.includes(name.replace('_', ' ')) || lower.includes(name)) {
      return { text: `Here is the "${name.replace(/_/g, ' ')}" recipe:\n\n${codeText}`, mood: 'happy', insertCode: codeText };
    }
  }

  // translate intent
  const trMatch = lower.match(/translate\s+(?:this\s+|my\s+)?(?:code\s+)?(?:to|into|2)\s+(\w+)/);
  if (trMatch) {
    const target = { python: 'py', py: 'py', javascript: 'js', js: 'js', c: 'c', arduino: 'arduino' }[trMatch[1]];
    if (target && code) {
      const r = translate(code, language, target);
      return {
        text: r.ok ? `Here is my translation to ${trMatch[1]} (review it — translations are drafts):\n\n${r.code.slice(0, 1500)}` : (r.notes[0] || 'I cannot translate that pair yet.'),
        mood: 'think'
      };
    }
  }

  // analyze intent
  if (/\b(analy[sz]e?s?|review|check|lint|look at)\b/.test(lower) && (code || lower.includes('this'))) {
    return { text: analyzeResponse(code, language), mood: 'think' };
  }

  // explain intent
  if (/\bexplain\b/.test(lower) && code) {
    return { text: `${describeStructure(code, language)}\n\nThe most-used calls are: ${topCalls(code)}`, mood: 'teach' };
  }

  // fix intent
  if (/\b(fix|problem|issue|error|broken|wrong|debug)\b/.test(lower) && code) {
    return { text: fixResponse(code, language), mood: 'concerned' };
  }

  // continue intent
  if (/\b(continue|next|finish|complete|more code|write)\b/.test(lower)) {
    return { text: continueResponse(code, language), mood: 'happy', suggested: true };
  }

  // knowledge base
  for (const k of KNOWLEDGE) {
    if (k.q.test(lower)) return { text: k.a(), mood: 'happy' };
  }

  // fallback
  return {
    text: `I'm not sure about "${text.slice(0, 60)}" — I run fully offline so my knowledge is focused on embedded coding. Try "help" for commands, "what is PWM", or ask me to "analyze" your code.`,
    mood: 'idle'
  };
}

function analyzeResponse(code, language) {
  if (!code.trim()) return 'There is no code open to analyze. Type some code in the Editor tab first!';
  const diags = fullDiagnostics(code, language);
  const score = healthScore(code, language, diags);
  const a = analyzeCode(code, language);
  const parts = [`${describeStructure(code, language)}`];
  parts.push(`Health score: ${score}/100.`);
  const errs = diags.filter(d => d.severity === 'error').length;
  const warns = diags.filter(d => d.severity === 'warning').length;
  if (errs) parts.push(`⚠ ${errs} error${errs === 1 ? '' : 's'} must be fixed before it will compile.`);
  if (warns) parts.push(`⚠ ${warns} warning${warns === 1 ? '' : 's'} — likely mistakes worth checking.`);
  if (!errs && !warns) parts.push('✅ No errors or warnings found. Nice work!');
  const top = diags.slice(0, 3);
  if (top.length) {
    parts.push('\nTop findings:');
    for (const d of top) parts.push(`• line ${d.line}: ${d.message}${d.fix ? ` — ${d.fix}` : ''}`);
  }
  return parts.join('\n');
}

function fixResponse(code, language) {
  const diags = fullDiagnostics(code, language).filter(d => d.severity !== 'info').slice(0, 4);
  if (!diags.length) return 'I scanned for problems and found nothing that needs fixing. If something still misbehaves, tell me the symptom (e.g. "LED never turns on") and I will suggest checks.';
  const parts = ['Here are the fixes I suggest, in priority order:'];
  diags.forEach((d, i) => {
    parts.push(`${i + 1}. Line ${d.line}: ${d.message}`);
    if (d.fix) parts.push(`   Fix: ${d.fix}`);
    else parts.push('   Fix: check the syntax around this line.');
  });
  return parts.join('\n');
}

function continueResponse(code, language) {
  if (!code.trim()) {
    return `Let's start with a classic — a blinking LED on pin 13:\n\n${RECIPES.blink}`;
  }
  const hasSetup = /\bsetup\s*\(/.test(code);
  const hasLoop = /\bloop\s*\(/.test(code);
  const hasDelay = /\bdelay\s*\(/.test(code);
  const suggestions = [];
  if (hasSetup && !/pinMode\s*\(/.test(code)) suggestions.push('Your setup() does not configure any pins yet — add pinMode(13, OUTPUT);');
  if (hasLoop && !hasDelay && !/millis\s*\(/.test(code)) suggestions.push('Your loop() has no timing — try delay(500) for beginners or millis() for responsive code.');
  if (!hasSetup && language !== 'py') suggestions.push('Most Arduino-style programs start with void setup() { ... }');
  if (/digitalWrite\s*\(/.test(code) && !/digitalRead\s*\(/.test(code)) suggestions.push('Next step idea: read a button with digitalRead() and react to it.');
  if (!suggestions.length) suggestions.push('Next idea: add Serial.println() to see values while the program runs — it is the fastest way to learn what your code does.');
  return `Here is where I would go next:\n${suggestions.map(s => '• ' + s).join('\n')}\n\nWant a full example? Ask me for the "button" or "blink no delay" recipe.`;
}

function topCalls(code) {
  const calls = [...String(code).matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map(m => m[1]);
  const counts = {};
  for (const c of calls) counts[c] = (counts[c] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `${n} (${c}×)`).join(', ') || 'none yet';
}

/** Compiler + linter diagnostics combined (the most complete offline analysis). */
export function fullDiagnostics(code, language) {
  const out = [...lint(code, language)];
  try {
    const lang = String(language).toLowerCase();
    let res = null;
    if (lang === 'py' || lang === 'python' || lang === 'micropython') res = compilePython(code);
    else if (['c', 'arduino', 'cpp', 'ino'].includes(lang)) res = compileC(code, { mode: lang === 'arduino' || lang === 'ino' ? 'arduino' : 'c' });
    if (res) {
      for (const d of res.diagnostics) {
        if (!out.some(x => x.line === d.line && x.message === d.message)) out.push(d);
      }
    }
  } catch { /* analysis must never crash */ }
  return out.sort((a, b) => a.line - b.line || (a.severity === 'error' ? -1 : 1));
}

/* Safe arithmetic parser — NO eval, NO Function. Strict charset gate (letters and
 * quotes are rejected outright), bounded token count, wrapped so it NEVER throws. */
export function safeMath(expr) {
  try {
    const src = String(expr ?? '');
    if (!/^[\d\s+\-*/%^().]+$/.test(src)) return null; // reject anything but arithmetic
    const tokens = src.match(/\d+\.?\d*|[+\-*/%^()]/g);
    if (!tokens || tokens.length > 200) return null;
    // strict coverage: every non-space char must belong to a token
    if (tokens.join('').replace(/\s/g, '') !== src.replace(/\s/g, '')) return null;
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseExpr() {
      let v = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = next();
        const r = parseTerm();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    function parseTerm() {
      let v = parseFactor();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = next();
        const r = parseFactor();
        v = op === '*' ? v * r : op === '/' ? v / r : v % r;
      }
      return v;
    }
    function parseFactor() {
      if (peek() === '(') {
        next();
        const v = parseExpr();
        if (next() !== ')') throw new Error('unbalanced');
        return v;
      }
      if (peek() === '-') { next(); return -parseFactor(); }
      const t = next();
      if (t === undefined || !/^\d/.test(t)) throw new Error('bad token');
      return parseFloat(t);
    }
    const result = parseExpr();
    if (pos !== tokens.length) return null;
    return Number.isFinite(result) ? Math.round(result * 1e10) / 1e10 : null;
  } catch {
    return null; // malformed input is NOT an error — it is just not math
  }
}

export function palSuggestions(context = {}) {
  const out = ['analyze my code', 'explain', 'fix', 'what is PWM?', 'blink recipe'];
  if (context.code) out.push('continue', 'translate to python');
  return out;
}

export function glossarySearch(prefix) {
  return glossaryTerms().filter(t => t.startsWith(String(prefix || '').toLowerCase())).slice(0, 8);
}
