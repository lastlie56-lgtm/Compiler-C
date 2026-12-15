/* CoreForge CPA — diagnostics engine (language-aware linting with actionable fixes).
 * Every finding: { severity, code, line, col, message, fix? } — designed for the
 * Diagnostics panel: click → jump to line, see what's wrong and how to fix it. */

const C_LIKE = new Set(['c', 'arduino', 'cpp', 'ino']);
const PY = new Set(['py', 'python', 'micropython']);

export function lint(source, language = 'c') {
  const out = [];
  const src = String(source ?? '');
  const lines = src.split('\n');
  const lang = String(language).toLowerCase();

  if (C_LIKE.has(lang)) lintCLike(src, lines, out);
  else if (PY.has(lang)) lintPython(src, lines, out);
  else lintGeneric(src, lines, out);

  return out.sort((a, b) => a.line - b.line || a.col - b.col);
}

/* ---------------- shared checks ---------------- */
function lintGeneric(src, lines, out) {
  checkLength(lines, out);
  checkTrailingWhitespace(lines, out);
  checkTabsVsSpaces(lines, out, false);
}

function checkLength(lines, out) {
  lines.forEach((ln, i) => {
    if (ln.length > 200) {
      out.push({ severity: 'info', code: 'LONG_LINE', line: i + 1, col: 201, message: `Line is ${ln.length} characters — hard to read on mobile`, fix: 'Split into shorter lines' });
    }
  });
  if (lines.length > 5000) {
    out.push({ severity: 'info', code: 'LONG_FILE', line: 1, col: 1, message: `File has ${lines.length} lines — consider splitting into functions/files` });
  }
}

function checkTrailingWhitespace(lines, out) {
  let count = 0, first = -1;
  lines.forEach((ln, i) => {
    if (/[ \t]+$/.test(ln)) { count++; if (first < 0) first = i + 1; }
  });
  if (count > 3) {
    out.push({ severity: 'info', code: 'TRAILING_WS', line: first, col: 1, message: `${count} lines have trailing whitespace`, fix: 'Format document (Ctrl+Shift+F) removes it' });
  }
}

function checkTabsVsSpaces(lines, out, mixedIsError) {
  let tabs = 0, spaces = 0, firstMixed = -1;
  lines.forEach((ln, i) => {
    if (/^\t+ /.test(ln) || /^ +\t/.test(ln)) {
      if (firstMixed < 0) firstMixed = i + 1;
    } else if (/^\t/.test(ln)) tabs++;
    else if (/^ /.test(ln)) spaces++;
  });
  if (firstMixed > 0) {
    out.push({ severity: mixedIsError ? 'error' : 'warning', code: 'MIXED_INDENT', line: firstMixed, col: 1, message: 'Mixed tabs and spaces on the same line', fix: 'Use 4 spaces per indent level' });
  } else if (tabs > 0 && spaces > 0) {
    out.push({ severity: mixedIsError ? 'error' : 'warning', code: 'MIXED_INDENT_FILE', line: 1, col: 1, message: `File mixes tab-indented (${tabs}) and space-indented (${spaces}) lines`, fix: 'Convert all indentation to spaces' });
  }
}

/* ---------------- C / Arduino linting ---------------- */
function lintCLike(src, lines, out) {
  // 1. Bracket balance with line tracking (string/comment aware)
  const stack = [];
  let inS = false, inC = false, inL = false, sQuote = false;
  for (let li = 0; li < lines.length; li++) {
    const ln = lines[li];
    for (let ci = 0; ci < ln.length; ci++) {
      const ch = ln[ci], nx = ln[ci + 1];
      if (inL) continue;
      if (inC) { if (ch === '*' && nx === '/') { inC = false; ci++; } continue; }
      if (inS || sQuote) {
        if (ch === '\\') { ci++; continue; }
        if (inS && ch === '"') inS = false;
        if (sQuote && ch === "'") sQuote = false;
        continue;
      }
      if (ch === '/' && nx === '/') { inL = true; break; }
      if (ch === '/' && nx === '*') { inC = true; ci++; continue; }
      if (ch === '"') { inS = true; continue; }
      if (ch === "'") { sQuote = true; continue; }
      if ('({['.includes(ch)) stack.push({ ch, line: li + 1, col: ci + 1 });
      else if (')}]'.includes(ch)) {
        const open = stack.pop();
        const pairs = { ')': '(', '}': '{', ']': '[' };
        if (!open) {
          out.push({ severity: 'error', code: 'UNMATCHED_CLOSE', line: li + 1, col: ci + 1, message: `Unmatched "${ch}"`, fix: `Remove it or add the matching "${pairs[ch]}"` });
        } else if (open.ch !== pairs[ch]) {
          out.push({ severity: 'error', code: 'MISMATCH', line: li + 1, col: ci + 1, message: `"${ch}" closes "${open.ch}" from line ${open.line} — wrong bracket type`, fix: `Use "${{ '(': ')', '{': '}', '[': ']' }[open.ch]}"` });
        }
      }
    }
    inL = false;
  }
  for (const open of stack.slice(-5)) {
    out.push({ severity: 'error', code: 'UNMATCHED_OPEN', line: open.line, col: open.col, message: `"${open.ch}" is never closed`, fix: `Add the matching "${{ '(': ')', '{': '}', '[': ']' }[open.ch]}"` });
  }

  // 2. Statement-level heuristics (string-stripped per line)
  lines.forEach((raw, i) => {
    const ln = stripLine(raw);
    const n = i + 1;
    if (!ln.trim() || inCommentOnly(raw)) return;

    // missing semicolon heuristic: code line ending in identifier/number/')' inside function body
    if (/[A-Za-z0-9_)\]]\s*$/.test(ln) && !/^\s*(#|\/\/|\*|\/\*)/.test(raw) &&
      !/[{}:;,]$/.test(ln) && !/^\s*(if|for|while|else|do|switch|case|default|typedef|struct|enum|union)\b/.test(ln) &&
      !/\b(if|for|while|switch)\s*\(.*\)\s*$/.test(ln) && ln.trim().length > 2 &&
      !/^[A-Za-z_]\w*\s*\([^;]*$/.test(ln.trim())) {
      // only flag when next non-empty line doesn't continue the expression
      const next = (lines[i + 1] || '').trim();
      if (!next.startsWith('.') && !next.startsWith('&&') && !next.startsWith('||') && !next.startsWith('?') &&
        !next.startsWith(':') && !next.startsWith(')') && !next.startsWith(',') && !next.startsWith('+') && !next.startsWith('-')) {
        out.push({ severity: 'warning', code: 'MISSING_SEMI', line: n, col: ln.length, message: 'Statement may be missing a ";" at the end', fix: 'Add ";"' });
      }
    }

    // assignment inside condition
    const condM = ln.match(/\b(if|while|for)\s*\(([^=]*)\b([A-Za-z_]\w*)\s*=[^=]/);
    if (condM && !/==/.test(condM[0])) {
      out.push({ severity: 'warning', code: 'ASSIGN_IN_COND', line: n, col: 1, message: `Assignment "=" inside ${condM[1]} condition — did you mean "=="?`, fix: `Use ${condM[3]} == ...` });
    }

    // = vs == suspicion in comparisons
    if (/[=!<>]\s*=[^=]/.test(ln) && /\bif\s*\(/.test(ln)) {
      // covered above mostly
    }

    // dangerous gets()
    if (/\bgets\s*\(/.test(ln)) {
      out.push({ severity: 'warning', code: 'UNSAFE_GETS', line: n, col: 1, message: 'gets() is unsafe (buffer overflow risk)', fix: 'Use fgets() or a bounded input' });
    }

    // delay() in loop warning (for arduino style)
    if (/\bdelay\s*\(/.test(ln) && /^\s*delay/.test(ln)) {
      // soft info only once per file handled below
    }
  });

  if (/\bdelay\s*\(/.test(src) && /\bloop\s*\(/.test(src)) {
    out.push({ severity: 'info', code: 'BLOCKING_DELAY', line: firstMatchLine(lines, /\bdelay\s*\(/), col: 1, message: 'delay() blocks the whole program — fine for beginners, but millis()-based timing keeps code responsive', fix: 'Look up the "Blink without delay" pattern in Learn' });
  }

  // 3. Unused variables (simple: declared but name never appears again)
  const declRe = /\b(?:int|char|float|double|long|short|byte|bool|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t)\s+\*?([A-Za-z_]\w*)\s*(?:=|;|,|\[)/g;
  const seen = new Map();
  let m;
  const strippedAll = lines.map(stripLine).join('\n');
  const freq = wordFrequency(strippedAll);
  while ((m = declRe.exec(strippedAll))) {
    const name = m[1];
    if (['main', 'setup', 'loop'].includes(name)) continue;
    if (!seen.has(name)) seen.set(name, { count: 0, line: strippedAll.slice(0, m.index).split('\n').length });
    seen.get(name).count++;
  }
  for (const [name, info] of seen) {
    const uses = freq.get(name) || 0;
    if (uses <= 1 && info.count === 1) {
      out.push({ severity: 'info', code: 'UNUSED_VAR', line: info.line, col: 1, message: `Variable "${name}" is declared but never used`, fix: `Remove "${name}" or use it` });
    }
  }

  // 4. Long functions
  findFunctions(lines).forEach(f => {
    if (f.endLine - f.startLine > 80) {
      out.push({ severity: 'info', code: 'LONG_FUNC', line: f.startLine, col: 1, message: `Function "${f.name}" is ${f.endLine - f.startLine} lines long`, fix: 'Split it into smaller helper functions' });
    }
  });

  // 5. Deep nesting
  let depth = 0, maxDepth = 0, maxLine = 1;
  lines.forEach((raw, i) => {
    const ln = stripLine(raw);
    for (const ch of ln) {
      if (ch === '{') { depth++; if (depth > maxDepth) { maxDepth = depth; maxLine = i + 1; } }
      if (ch === '}') depth = Math.max(0, depth - 1);
    }
  });
  if (maxDepth > 6) {
    out.push({ severity: 'info', code: 'DEEP_NESTING', line: maxLine, col: 1, message: `Nesting reaches ${maxDepth} levels deep`, fix: 'Early returns or helper functions reduce nesting' });
  }

  // 6. Comparison with floating point ==
  if (/float|double/.test(src) && /==/.test(src)) {
    const l = firstMatchLine(lines, /==/);
    if (l > 0 && /\b(float|double)\b/.test(src)) {
      out.push({ severity: 'info', code: 'FLOAT_EQ', line: l, col: 1, message: 'Comparing floats with "==" can fail due to rounding', fix: 'Compare with a tolerance: fabs(a-b) < 0.0001' });
    }
  }

  checkTabsVsSpaces(lines, out, false);
  checkLength(lines, out);
}

/* ---------------- Python linting ---------------- */
function lintPython(src, lines, out) {
  checkTabsVsSpaces(lines, out, true);
  checkLength(lines, out);

  lines.forEach((raw, i) => {
    const ln = stripLine(raw);
    const n = i + 1;
    if (!ln.trim()) return;

    // missing colon after block heads
    if (/^\s*(def|if|elif|else|for|while|class|try|except|finally|with)\b/.test(ln) && !/:\s*(#.*)?$/.test(ln) && !ln.trim().endsWith('\\')) {
      out.push({ severity: 'error', code: 'PY_MISSING_COLON', line: n, col: ln.length, message: `Block statement is missing ":" at the end`, fix: 'Add ":"' });
    }
    // semicolons (C habit)
    if (/;\s*$/.test(ln) && !/;/.test(ln.slice(0, -1))) {
      out.push({ severity: 'info', code: 'PY_SEMI', line: n, col: ln.length, message: 'Python statements do not need ";"', fix: 'Remove the trailing ";"' });
    }
    // C-style comparison
    if (/[=!<>]=?=/.test(ln) && /\b(if|while)\b/.test(ln) && /[^=!<>]=[^=]/.test(ln.replace(/==/g, ''))) {
      out.push({ severity: 'warning', code: 'PY_ASSIGN_IN_COND', line: n, col: 1, message: 'Single "=" in a condition — Python uses "==" to compare', fix: 'Use "=="' });
    }
    // = vs == in condition (python)
    const cm = ln.match(/^\s*(if|elif|while)\s+.*[^=!<>]=[^=]/);
    if (cm) {
      out.push({ severity: 'warning', code: 'PY_ASSIGN_IN_COND', line: n, col: 1, message: `Assignment inside ${cm[1]} — did you mean "=="?`, fix: 'Use "==" for comparison' });
    }
    // print without parens (py2 habit)
    if (/^\s*print\s+["'\d]/.test(ln)) {
      out.push({ severity: 'warning', code: 'PY_PRINT', line: n, col: 1, message: 'print needs parentheses in Python 3', fix: 'print(...)' });
    }
    // bare except
    if (/^\s*except\s*:/.test(ln)) {
      out.push({ severity: 'info', code: 'PY_BARE_EXCEPT', line: n, col: 1, message: 'Bare "except:" catches everything, including typos', fix: 'except ValueError:' });
    }
  });

  // unused variables
  const strippedAll = lines.map(stripLine).join('\n');
  const freq = wordFrequency(strippedAll);
  const declRe = /^\s*([A-Za-z_]\w*)\s*=(?!=)/gm;
  let m2;
  while ((m2 = declRe.exec(strippedAll))) {
    const name = m2[1];
    if (['print', 'self', 'i', 'j', 'k', 'x', 'y', '_'].includes(name)) continue;
    if ((freq.get(name) || 0) <= 1) {
      out.push({ severity: 'info', code: 'UNUSED_VAR', line: strippedAll.slice(0, m2.index).split('\n').length, col: 1, message: `Variable "${name}" is assigned but never used`, fix: `Remove "${name}" or use it` });
    }
  }
}

/* ---------------- helpers ---------------- */
function stripLine(ln) {
  // remove strings and comments for heuristic scanning
  return ln.replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/\/\/.*$/, '')
    .replace(/#(?!\[).*$/, '');
}
function inCommentOnly(raw) { return /^\s*(\/\/|\*|\/\*)/.test(raw); }

/** Single-pass word-frequency map (fixes O(n²) scans on large files). */
function wordFrequency(strippedSrc) {
  const freq = new Map();
  const words = strippedSrc.match(/[A-Za-z_]\w*/g) || [];
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  return freq;
}

function firstMatchLine(lines, re) {
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return 1;
}
function findFunctions(lines) {
  const funcs = [];
  const re = /^\s*(?:[\w*]+\s+)+([A-Za-z_]\w*)\s*\([^;]*\)\s*\{/;
  let depth = 0, current = null;
  lines.forEach((raw, i) => {
    const ln = stripLine(raw);
    const m = ln.match(re);
    if (m && depth === 0 && !/^\s*(if|for|while|switch|else)\b/.test(ln)) {
      current = { name: m[1], startLine: i + 1, endLine: i + 1 };
      funcs.push(current);
    }
    for (const ch of ln) {
      if (ch === '{') depth++;
      if (ch === '}') { depth--; if (depth <= 0 && current) { current.endLine = i + 1; current = null; } }
    }
  });
  return funcs;
}

/** Summarize diagnostics for banners/notifications. */
export function summarize(diagnostics) {
  const errors = diagnostics.filter(d => d.severity === 'error').length;
  const warnings = diagnostics.filter(d => d.severity === 'warning').length;
  const infos = diagnostics.filter(d => d.severity === 'info').length;
  return { errors, warnings, infos, total: diagnostics.length };
}
