/* CoreForge CPA — tokenizer for the offline compiler suite.
 * Modes: 'c'  → C / C++ / Arduino subset (preprocessor-aware)
 *        'py' → Python subset (indentation → INDENT/DEDENT tokens)
 * Hardened: bounded token count, bounded string/number sizes, clean errors (never throws raw). */

export class LexError extends Error {
  constructor(message, line, col) { super(message); this.name = 'LexError'; this.line = line; this.col = col; }
}

const C_KEYWORDS = new Set([
  'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum',
  'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict', 'return',
  'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned', 'void',
  'volatile', 'while', 'bool', 'true', 'false', 'NULL', 'class', 'namespace', 'public', 'private',
  'protected', 'template', 'typename', 'new', 'delete', 'this', 'nullptr', 'using', 'override',
  'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t',
  'size_t', 'byte', 'word', 'boolean', 'String', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP'
]);

const PY_KEYWORDS = new Set([
  'def', 'if', 'elif', 'else', 'while', 'for', 'in', 'return', 'break', 'continue', 'pass',
  'import', 'from', 'as', 'and', 'or', 'not', 'True', 'False', 'None', 'class', 'try', 'except',
  'finally', 'with', 'global', 'lambda', 'raise', 'yield', 'assert', 'del', 'is'
]);

const MAX_TOKENS = 500000;
const MAX_STRING = 100000;

const PUNCTS_C = [
  '<<=', '>>=', '...', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '::',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.',
  '(', ')', '{', '}', '[', ']', '#'
];

export function tokenize(source, mode = 'c') {
  const src = String(source ?? '');
  if (mode === 'c') return tokenizeC(src);
  return tokenizePy(src);
}

function tokenizeC(src) {
  const toks = [];
  let i = 0, line = 1, col = 1;
  const n = src.length;

  const push = (type, value, l = line, c = col, raw = undefined) => {
    if (toks.length >= MAX_TOKENS) throw new LexError(`Source too complex (over ${MAX_TOKENS} tokens)`, l, c);
    toks.push({ type, value, line: l, col: c, raw });
  };
  const advance = (k = 1) => {
    for (let j = 0; j < k && i < n; j++) {
      if (src[i] === '\n') { line++; col = 1; } else col++;
      i++;
    }
  };
  const err = (msg) => { throw new LexError(msg, line, col); };
  const peek = (k = 0) => src[i + k];
  const here = () => ({ i, line, col });

  while (i < n) {
    const ch = src[i];
    // whitespace
    if (ch === '\n') { advance(); continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') { advance(); continue; }

    // comments
    if (ch === '/' && peek(1) === '/') {
      while (i < n && src[i] !== '\n') advance();
      continue;
    }
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      advance(2);
      let closed = false;
      while (i < n) {
        if (src[i] === '*' && peek(1) === '/') { advance(2); closed = true; break; }
        advance();
      }
      if (!closed) err(`Unterminated block comment (started line ${startLine})`);
      continue;
    }

    // preprocessor line (kept as one token; # at line start only, but accept anywhere)
    if (ch === '#') {
      const start = here();
      let raw = '#';
      advance();
      while (i < n && src[i] !== '\n') {
        // line continuations
        if (src[i] === '\\' && peek(1) === '\n') { advance(2); raw += '\n'; continue; }
        raw += src[i];
        advance();
      }
      push('preproc', raw.trim(), start.line, start.col);
      continue;
    }

    // identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = here();
      let v = '';
      while (i < n && /[A-Za-z0-9_]/.test(src[i])) { v += src[i]; advance(); }
      const isKw = C_KEYWORDS.has(v);
      push(isKw ? 'kw' : 'ident', v, start.line, start.col);
      continue;
    }

    // numbers (dec, hex, bin, oct, float, suffixes)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(peek(1) || ''))) {
      const start = here();
      let v = '';
      if (ch === '0' && (peek(1) === 'x' || peek(1) === 'X')) {
        v += src[i] + src[i + 1]; advance(2);
        while (i < n && /[0-9a-fA-F]/.test(src[i])) { v += src[i]; advance(); }
      } else if (ch === '0' && (peek(1) === 'b' || peek(1) === 'B')) {
        v += src[i] + src[i + 1]; advance(2);
        while (i < n && /[01]/.test(src[i])) { v += src[i]; advance(); }
      } else {
        while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(); }
        if (src[i] === '.') { v += '.'; advance(); while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(); } }
        if (src[i] === 'e' || src[i] === 'E') {
          v += src[i]; advance();
          if (src[i] === '+' || src[i] === '-') { v += src[i]; advance(); }
          while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(); }
        }
      }
      // suffixes u/U/l/L/f/F
      while (i < n && /[uUlLfF]/.test(src[i])) advance();
      let num;
      try {
        num = v.toLowerCase().startsWith('0x') ? parseInt(v, 16)
          : v.toLowerCase().startsWith('0b') ? parseInt(v.slice(2), 2)
            : v.startsWith('0') && v.length > 1 && !v.includes('.') ? parseInt(v, 8)
              : parseFloat(v);
      } catch { num = 0; }
      if (!Number.isFinite(num)) err(`Invalid number literal "${v}"`);
      push('num', num, start.line, start.col, v);
      continue;
    }

    // strings / chars
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = here();
      let v = ''; advance();
      let closed = false;
      while (i < n) {
        const c = src[i];
        if (c === '\n') err(`Unterminated ${quote === '"' ? 'string' : 'character'} literal`);
        if (c === '\\') {
          advance();
          const e = src[i];
          const map = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', "'": "'", '"': '"', 'a': '\x07', 'b': '\b', 'f': '\f', 'v': '\v', '?': '?' };
          if (e === 'x') {
            advance();
            let hex = '';
            while (i < n && /[0-9a-fA-F]/.test(src[i]) && hex.length < 2) { hex += src[i]; advance(); }
            v += String.fromCharCode(parseInt(hex || '0', 16));
          } else {
            v += map[e] !== undefined ? map[e] : e;
            advance();
          }
          if (v.length > MAX_STRING) err('String literal too long');
          continue;
        }
        if (c === quote) { advance(); closed = true; break; }
        v += c; advance();
        if (v.length > MAX_STRING) err('String literal too long');
      }
      if (!closed) err('Unterminated string literal');
      push(quote === '"' ? 'str' : 'char', quote === '"' ? v : (v.charCodeAt(0) || 0), start.line, start.col);
      continue;
    }

    // punctuation (longest match first)
    let matched = null;
    for (const p of PUNCTS_C) {
      if (src.startsWith(p, i)) { matched = p; break; }
    }
    if (matched) {
      const start = here();
      advance(matched.length);
      push('punct', matched, start.line, start.col);
      continue;
    }

    err(`Unexpected character '${ch}'`);
  }

  push('eof', null, line, col);
  return toks;
}

function tokenizePy(src) {
  const toks = [];
  let i = 0, line = 1, col = 1;
  const n = src.length;

  const push = (type, value, l = line, c = col, raw = undefined) => {
    if (toks.length >= MAX_TOKENS) throw new LexError(`Source too complex (over ${MAX_TOKENS} tokens)`, l, c);
    toks.push({ type, value, line: l, col: c, raw });
  };
  const advance = (k = 1) => {
    for (let j = 0; j < k && i < n; j++) {
      if (src[i] === '\n') { line++; col = 1; } else col++;
      i++;
    }
  };
  const err = (msg) => { throw new LexError(msg, line, col); };
  const indentStack = [0];
  let atLineStart = true;
  let parenDepth = 0;

  const peek = (k = 0) => src[i + k];
  const here = () => ({ i, line, col });

  const handleIndent = (start) => {
    let width = 0;
    while (i < n && (src[i] === ' ' || src[i] === '\t')) {
      width += src[i] === '\t' ? 4 : 1;
      advance();
    }
    if (i >= n) return false;
    if (src[i] === '\n' || src[i] === '#') return true; // blank/comment line → no indent change
    const top = indentStack[indentStack.length - 1];
    if (width > top) {
      indentStack.push(width);
      push('indent', width, start.line, start.col);
    } else if (width < top) {
      while (indentStack.length > 1 && width < indentStack[indentStack.length - 1]) {
        indentStack.pop();
        push('dedent', width, start.line, start.col);
      }
      if (width !== indentStack[indentStack.length - 1]) {
        err('Inconsistent indentation (unindent does not match any outer level)');
      }
    }
    return true;
  };

  while (i < n) {
    if (atLineStart) {
      atLineStart = false;
      const start = here();
      if (!handleIndent(start)) break;
      if (i >= n) break;
      if (src[i] === '\n') { advance(); atLineStart = true; continue; }
      if (src[i] === '#') { while (i < n && src[i] !== '\n') advance(); atLineStart = true; continue; }
    }

    const ch = src[i];
    if (ch === '\n') {
      const start = here();
      advance();
      if (parenDepth === 0) push('newline', '\n', start.line, start.col);
      atLineStart = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') { advance(); continue; }
    if (ch === '#') { while (i < n && src[i] !== '\n') advance(); continue; }

    // triple-quoted strings
    if ((ch === '"' || ch === "'") && peek(1) === ch && peek(2) === ch) {
      const start = here();
      const q = ch;
      advance(3);
      let v = '';
      while (i < n && !(src[i] === q && peek(1) === q && peek(2) === q)) {
        v += src[i]; advance();
        if (v.length > MAX_STRING) err('String literal too long');
      }
      if (i >= n) err('Unterminated triple-quoted string');
      advance(3);
      push('str', v, start.line, start.col);
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = here();
      let v = ''; advance();
      let closed = false;
      while (i < n) {
        const c = src[i];
        if (c === '\n') err('Unterminated string literal');
        if (c === '\\') {
          advance();
          const e = src[i];
          const map = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', "'": "'", '"': '"' };
          v += map[e] !== undefined ? map[e] : e; advance();
          continue;
        }
        if (c === quote) { advance(); closed = true; break; }
        v += c; advance();
      }
      if (!closed) err('Unterminated string literal');
      push('str', v, start.line, start.col);
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = here();
      let v = '';
      while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(); }
      if (src[i] === '.' && /[0-9]/.test(peek(1) || '')) {
        v += '.'; advance();
        while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(); }
      }
      push('num', parseFloat(v), start.line, start.col, v);
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const start = here();
      let v = '';
      while (i < n && /[A-Za-z0-9_]/.test(src[i])) { v += src[i]; advance(); }
      push(PY_KEYWORDS.has(v) ? 'kw' : 'ident', v, start.line, start.col);
      continue;
    }

    const start = here();
    for (const p of ['**=', '//=', '>>=', '<<=', '+=', '-=', '*=', '/=', '%=', '...', '**', '//', '>>', '<<', '<=', '>=', '==', '!=', '->', ':=',
      '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '@', '(', ')', '[', ']', '{', '}', ',', ':', ';', '.']) {
      if (src.startsWith(p, i)) {
        if (p === '(' || p === '[' || p === '{') parenDepth++;
        if (p === ')' || p === ']' || p === '}') parenDepth = Math.max(0, parenDepth - 1);
        advance(p.length);
        push('punct', p, start.line, start.col);
        break;
      }
    }
  }

  // close open blocks
  while (indentStack.length > 1) {
    indentStack.pop();
    push('dedent', 0, line, col);
  }
  push('eof', null, line, col);
  return toks;
}
