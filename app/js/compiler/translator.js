/* CoreForge CPA — offline code translator. Rule-based transpilation between
 * C / Arduino, Python and JavaScript. Output is a DRAFT for learning and porting —
 * the app always says so (no false promises), and shows a line-by-line confidence map. */

const PAIRS = {
  'c>py': cToPy, 'py>c': pyToC,
  'c>js': cToJs, 'js>c': jsToC,
  'py>js': pyToJs, 'js>py': jsToPy,
  'arduino>c': arduinoToC, 'arduino>py': (s) => cToPy(arduinoToC(s).code), 'arduino>js': (s) => cToJs(arduinoToC(s).code)
};

export const LANGS = [
  { id: 'c', label: 'C' }, { id: 'arduino', label: 'Arduino (C++)' },
  { id: 'py', label: 'Python' }, { id: 'js', label: 'JavaScript' }
];

export function canTranslate(from, to) {
  return typeof PAIRS[`${from}>${to}`] === 'function' || from === to;
}

export function translate(source, from, to) {
  const src = String(source ?? '');
  if (from === to) return { ok: true, code: src, notes: ['Source and target are the same language.'], confidence: 1 };
  const fn = PAIRS[`${from}>${to}`];
  if (!fn) {
    return {
      ok: false, code: '', confidence: 0,
      notes: [`No offline translation path for ${from} → ${to} yet. Supported: C/Arduino ⇄ Python ⇄ JavaScript.`]
    };
  }
  try {
    const { code, notes } = fn(src);
    return {
      ok: true, code, notes: notes || [],
      confidence: estimateConfidence(src, code),
      disclaimer: 'Machine translation between languages is approximate. Review the output before running it.'
    };
  } catch (e) {
    return { ok: false, code: '', confidence: 0, notes: [`Translation failed safely: ${e.message}`] };
  }
}

function estimateConfidence(src, out) {
  const a = src.split('\n').filter(l => l.trim()).length;
  const b = out.split('\n').filter(l => l.trim()).length;
  if (!a) return 1;
  const ratio = b / a;
  let c = 1;
  if (ratio < 0.5 || ratio > 2.2) c -= 0.25;
  if (/struct\s|goto\s|typedef/.test(src)) c -= 0.2;
  if (/\bclass\s|async\s|yield\s|=>/.test(src)) c -= 0.15;
  return Math.max(0.3, Math.min(0.95, c));
}

/* Protect string/char literals and comments from being mangled. */
function protect(src) {
  const store = [];
  const out = String(src)
    .replace(/"(?:[^"\\]|\\.)*"/g, m => { store.push(m); return `__STR${store.length - 1}__`; })
    .replace(/'(?:[^'\\]|\\.)*'/g, m => { store.push(m); return `__CHR${store.length - 1}__`; });
  return {
    text: out,
    restore: (s) => s.replace(/__STR(\d+)__/g, (_, i) => store[+i]).replace(/__CHR(\d+)__/g, (_, i) => store[+i])
  };
}

const C_TYPE_RE = /\b(?:unsigned\s+|signed\s+|const\s+|static\s+|volatile\s+)*(?:void|char|short|int|long|float|double|bool|byte|word|uint8_t|uint16_t|uint32_t|uint64_t|int8_t|int16_t|int32_t|int64_t|size_t)\s+\*?\s*/g;

/* ================= C / Arduino → Python ================= */
function cToPy(src) {
  const p = protect(src);
  const notes = ['Types were removed (Python is dynamically typed).', 'for(;;) loops were rewritten where possible; verify ranges.'];
  let s = p.text;

  s = s.replace(/^\s*#include\s*[<"].*?[>"].*$/gm, '# (include removed)');
  s = s.replace(/^\s*#define\s+(\w+)\s+([\w.\-+]+)\s*$/gm, '$1 = $2');
  s = s.replace(/\belse\s+if\b/g, 'elif');
  s = s.replace(/\bprintf\s*\(/g, 'print(');
  s = s.replace(/\bSerial\.println\s*\(/g, 'print(');
  s = s.replace(/\bSerial\.print\s*\(/g, 'print(');
  s = s.replace(/\bNULL\b/g, 'None');
  s = s.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False');
  s = s.replace(/&&/g, ' and ').replace(/\|\|/g, ' or ');
  s = s.replace(/!\s*(?!=)/g, ' not ');
  s = s.replace(/\bstrlen\s*\(/g, 'len(');

  // for (int i = 0; i < N; i++) → for i in range(N):
  s = s.replace(
    /for\s*\(\s*(?:int\s+)?(\w+)\s*=\s*([^;]+);\s*\1\s*<\s*([^;]+);\s*(?:\1\+\+|\+\+\1|\1\s*\+=\s*1)\s*\)/g,
    'for $1 in range($2, $3)'
  );
  s = s.replace(
    /for\s*\(\s*(?:int\s+)?(\w+)\s*=\s*([^;]+);\s*\1\s*<\s*([^;]+);\s*\1\s*\+=\s*(\w+)\s*\)/g,
    'for $1 in range($2, $3, $4)'
  );

  // declarations
  s = s.replace(new RegExp(C_TYPE_RE.source + `(\\w+)\\s*;`, 'g'), '$1 = 0');
  s = s.replace(new RegExp(C_TYPE_RE.source + `(\\w+)\\s*=`, 'g'), '$1 =');
  s = s.replace(new RegExp(C_TYPE_RE.source + `(\\w+)\\s*\\[([^\\]]*)\\]`, 'g'), '$1 = [0] * ($2)');

  // expand single-line brace bodies: "{ stmt; }" → multi-line (so indentation works)
  s = s.replace(/\{([^{}]*?)\}/g, '{\n$1\n}');

  // functions: "int add(int a, int b) {" → "def add(a, b):"
  s = s.replace(
    /(?:^|\n)\s*(?:[\w*]+\s+)+(\w+)\s*\(([^)]*)\)\s*\{/g,
    (m, name, params) => {
      const ps = params.split(',').map(x => x.trim().replace(C_TYPE_RE, '').replace(/\*+/g, '').trim())
        .filter(x => x && x !== 'void').join(', ');
      return `\ndef ${name}(${ps}):`;
    }
  );

  // braces → indentation
  const lines = s.split('\n');
  const out = [];
  let depth = 0;
  for (let ln of lines) {
    const t = ln.trim();
    if (t === '}') { depth = Math.max(0, depth - 1); continue; }
    if (t === '{') { depth++; continue; }
    if (t.endsWith('{') || (t.endsWith(':') && !t.endsWith('::') && /:\s*$/.test(t))) {
      ln = ln.replace(/\s*\{\s*$/, ':');
      out.push('    '.repeat(depth) + ln.replace(/^\s*/, ''));
      depth++;
      continue;
    }
    ln = ln.replace(/;\s*$/, '');
    out.push(ln.trim() === '' ? '' : '    '.repeat(depth) + ln.replace(/^\s*/, ''));
  }
  s = out.join('\n');
  s = s.replace(/^\s*pass\s*$/gm, 'pass');
  // ensure blocks aren't empty
  s = s.replace(/:\n(\n|$)/g, ':\n    pass\n');

  return { code: p.restore(s), notes };
}

/* ================= Python → C ================= */
function pyToC(src) {
  const p = protect(src);
  const notes = ['Variables become int/float by guess — check types.', 'Python lists become C arrays with fixed size.', 'Add #includes and setup()/loop() for Arduino.'];
  let s = p.text;

  s = s.replace(/^\s*#(.*)$/gm, '//$1');
  s = s.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'NULL');
  s = s.replace(/\bprint\s*\(/g, 'printf(');
  s = s.replace(/\bdef\s+(\w+)\s*\(([^)]*)\)\s*:/g, (m, name, params) => {
    const ps = params.split(',').map(x => x.trim()).filter(Boolean)
      .map(x => `int ${x}`).join(', ') || 'void';
    return `int ${name}(${ps}) {`;
  });
  s = s.replace(/\belif\b/g, 'else if');
  s = s.replace(/\bfor\s+(\w+)\s+in\s+range\(([^,)]+)\)\s*:/g, 'for (int $1 = 0; $1 < $2; $1++) {');
  s = s.replace(/\bfor\s+(\w+)\s+in\s+range\(([^,)]+),\s*([^,)]+)\)\s*:/g, 'for (int $1 = $2; $1 < $3; $1++) {');
  s = s.replace(/\bwhile\s+(.+?)\s*:/g, 'while ($1) {');
  s = s.replace(/\bif\s+(.+?)\s*:/g, 'if ($1) {');
  s = s.replace(/\belse\s*:/g, 'else {');
  s = s.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!');
  s = s.replace(/\blen\s*\(/g, 'sizeof_size(');
  s = s.replace(/^\s*import\s+.*$/gm, '// (import removed)');
  s = s.replace(/^\s*from\s+.*$/gm, '// (import removed)');

  // indentation → braces
  const lines = s.split('\n');
  const out = [];
  const indents = [0];
  for (const ln of lines) {
    if (!ln.trim()) { out.push(''); continue; }
    const indent = ln.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    while (indents[indents.length - 1] > indent) {
      indents.pop();
      out.push('    '.repeat(indents.length - 1) + '}');
    }
    if (indent > indents[indents.length - 1]) indents.push(indent);
    let body = ln.trim();
    if (body.endsWith('{') || body.endsWith('}') || body.endsWith(';')) {
      out.push('    '.repeat(indents.length - 1) + body);
    } else {
      out.push('    '.repeat(indents.length - 1) + body + ';');
    }
  }
  while (indents.length > 1) { indents.pop(); out.push('    '.repeat(indents.length - 1) + '}'); }
  s = out.join('\n');

  return { code: p.restore(s), notes };
}

/* ================= C → JavaScript ================= */
function cToJs(src) {
  const p = protect(src);
  const notes = ['Types removed — JS is dynamically typed.', 'Bitwise ops keep C semantics in JS.'];
  let s = p.text;
  s = s.replace(/^\s*#include\s*[<"].*?[>"].*$/gm, '// (include removed)');
  s = s.replace(/^\s*#define\s+(\w+)\s+([\w.\-+]+)\s*$/gm, 'const $1 = $2;');
  s = s.replace(/\bprintf\s*\(/g, 'console.log(');
  s = s.replace(/\bSerial\.println\s*\(/g, 'console.log(');
  s = s.replace(new RegExp(C_TYPE_RE.source + `(\\w+)\\s*=`, 'g'), 'let $1 =');
  s = s.replace(new RegExp(C_TYPE_RE.source + `(\\w+)\\s*;`, 'g'), 'let $1 = 0;');
  s = s.replace(
    /(?:^|\n)\s*(?:[\w*]+\s+)+(\w+)\s*\(([^)]*)\)\s*\{/g,
    (m, name, params) => {
      const ps = params.split(',').map(x => x.trim().replace(C_TYPE_RE, '').replace(/\*+/g, '').trim())
        .filter(x => x && x !== 'void').join(', ');
      return `\nfunction ${name}(${ps}) {`;
    }
  );
  s = s.replace(/\bNULL\b/g, 'null');
  s = s.replace(/\bfor\s*\(\s*(?:int\s+)?(\w+)\s*=/g, 'for (let $1 =');
  s = s.replace(/\bconst\s+const\b/g, 'const');
  return { code: p.restore(s), notes };
}

/* ================= JavaScript → C ================= */
function jsToC(src) {
  const p = protect(src);
  const notes = ['let/const become int by guess — refine types.', 'C needs a main() or setup()/loop() entry point.'];
  let s = p.text;
  s = s.replace(/^\s*\/\/(.*)$/gm, '//$1');
  s = s.replace(/\bconsole\.log\s*\(/g, 'printf(');
  s = s.replace(/\bfunction\s+(\w+)\s*\(([^)]*)\)\s*\{/g, 'int $1($2) {');
  s = s.replace(/\b(?:let|const|var)\s+(\w+)\s*=/g, 'int $1 =');
  s = s.replace(/\b(?:let|const|var)\s+(\w+)\s*;/g, 'int $1 = 0;');
  s = s.replace(/\bnull\b/g, 'NULL');
  s = s.replace(/\b===\b/g, '==').replace(/\b!==\b/g, '!=');
  s = s.replace(/=>\s*\{/g, ') {');
  s = s.replace(/\bMath\.(floor|ceil|abs|sin|cos|sqrt|pow|max|min|round)\b/g, '$1');
  return { code: p.restore(s), notes };
}

/* ================= Python → JavaScript ================= */
function pyToJs(src) {
  const p = protect(src);
  const notes = ['Indentation became braces.', 'Python idioms (comprehensions etc.) are not translated.'];
  let s = p.text;
  s = s.replace(/^\s*#(.*)$/gm, '//$1');
  s = s.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null');
  s = s.replace(/\bprint\s*\(/g, 'console.log(');
  s = s.replace(/\bdef\s+(\w+)\s*\(([^)]*)\)\s*:/g, 'function $1($2) {');
  s = s.replace(/\belif\b/g, 'else if');
  s = s.replace(/\bfor\s+(\w+)\s+in\s+range\(([^,)]+)\)\s*:/g, 'for (let $1 = 0; $1 < $2; $1++) {');
  s = s.replace(/\bfor\s+(\w+)\s+in\s+range\(([^,)]+),\s*([^,)]+)\)\s*:/g, 'for (let $1 = $2; $1 < $3; $1++) {');
  s = s.replace(/\bwhile\s+(.+?)\s*:/g, 'while ($1) {');
  s = s.replace(/\bif\s+(.+?)\s*:/g, 'if ($1) {');
  s = s.replace(/\belse\s*:/g, 'else {');
  s = s.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!');
  s = s.replace(/^\s*import\s+.*$/gm, '// (import removed)');
  s = s.replace(/^\s*from\s+.*$/gm, '// (import removed)');

  const lines = s.split('\n');
  const out = [];
  const indents = [0];
  for (const ln of lines) {
    if (!ln.trim()) { out.push(''); continue; }
    const indent = ln.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    while (indents[indents.length - 1] > indent) {
      indents.pop();
      out.push('    '.repeat(indents.length - 1) + '}');
    }
    if (indent > indents[indents.length - 1]) indents.push(indent);
    let body = ln.trim();
    if (body.endsWith('{') || body.endsWith('}') || body.endsWith(';')) out.push('    '.repeat(indents.length - 1) + body);
    else out.push('    '.repeat(indents.length - 1) + body + ';');
  }
  while (indents.length > 1) { indents.pop(); out.push('    '.repeat(indents.length - 1) + '}'); }
  return { code: p.restore(out.join('\n')), notes };
}

/* ================= JavaScript → Python ================= */
function jsToPy(src) {
  const p = protect(src);
  const notes = ['Braces became indentation.', 'JS async/promises are not translated.'];
  let s = p.text;
  s = s.replace(/^\s*\/\/(.*)$/gm, '#$1');
  s = s.replace(/\bconsole\.log\s*\(/g, 'print(');
  s = s.replace(/\bfunction\s+(\w+)\s*\(([^)]*)\)\s*\{/g, 'def $1($2):');
  s = s.replace(/\b(?:let|const|var)\s+(\w+)\s*=/g, '$1 =');
  s = s.replace(/\belse\s+if\b/g, 'elif');
  s = s.replace(/\bfor\s*\(\s*let\s+(\w+)\s*=\s*([^;]+);\s*\1\s*<\s*([^;]+);\s*\1\+\+\s*\)\s*\{/g, 'for $1 in range($2, $3):');
  s = s.replace(/\bwhile\s*\((.+?)\)\s*\{/g, 'while $1:');
  s = s.replace(/\bif\s*\((.+?)\)\s*\{/g, 'if $1:');
  s = s.replace(/\belse\s*\{/g, 'else:');
  s = s.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None');
  s = s.replace(/&&/g, ' and ').replace(/\|\|/g, ' or ').replace(/!(?!=)/g, ' not ');
  s = s.replace(/===?/g, '==').replace(/!==?/g, '!=');
  s = s.replace(/Math\.(floor|ceil|abs|sin|cos|sqrt|pow|max|min|round)\b/g, '$1');

  const lines = s.split('\n');
  const out = [];
  let depth = 0;
  for (let ln of lines) {
    const t = ln.trim();
    if (t === '}') { depth = Math.max(0, depth - 1); continue; }
    if (t === '{') { depth++; continue; }
    if (t.endsWith('{')) {
      out.push('    '.repeat(depth) + t.replace(/\s*\{$/, ':'));
      depth++;
      continue;
    }
    out.push(t === '' ? '' : '    '.repeat(depth) + t.replace(/;$/, ''));
  }
  s = out.join('\n').replace(/:\n(\n|$)/g, ':\n    pass\n');
  return { code: p.restore(s), notes };
}

/* ================= Arduino sketch → plain C ================= */
function arduinoToC(src) {
  const p = protect(src);
  const notes = ['setup()/loop() were wrapped into a main() skeleton for plain C.'];
  let s = p.text;
  s = s.replace(/\bbyte\b/g, 'uint8_t').replace(/\bboolean\b/g, 'bool');
  s = s.replace(/\bString\b/g, 'const char*');
  s += `\n\n/* Generated main() skeleton (Arduino → C) */\nint main(void) {\n  setup();\n  for (;;) { loop(); }\n  return 0;\n}\n`;
  return { code: p.restore(s), notes };
}
