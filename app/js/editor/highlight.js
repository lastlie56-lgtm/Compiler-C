/* CoreForge CPA — lightweight syntax highlighter (regex + tokenizer, no dependencies).
 * Supports: C/C++/Arduino, Python, JavaScript, HTML/CSS, Assembly, JSON, Markdown. */

const LANG_KEYWORDS = {
  c: ['auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern',
    'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'register', 'restrict', 'return', 'short', 'signed',
    'sizeof', 'static', 'struct', 'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while',
    'bool', 'true', 'false', 'NULL', 'class', 'namespace', 'public', 'private', 'protected', 'template',
    'typename', 'new', 'delete', 'this', 'nullptr', 'using', 'override', 'byte', 'word', 'boolean', 'String',
    'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP'],
  py: ['def', 'if', 'elif', 'else', 'while', 'for', 'in', 'return', 'break', 'continue', 'pass', 'import', 'from',
    'as', 'and', 'or', 'not', 'True', 'False', 'None', 'class', 'try', 'except', 'finally', 'with', 'global',
    'lambda', 'raise', 'yield', 'assert', 'del', 'is'],
  js: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'break', 'continue',
    'switch', 'case', 'default', 'try', 'catch', 'finally', 'throw', 'new', 'delete', 'typeof', 'instanceof',
    'in', 'of', 'class', 'extends', 'super', 'this', 'null', 'undefined', 'true', 'false', 'async', 'await',
    'yield', 'import', 'export', 'from', 'static', 'get', 'set'],
  asm: ['mov', 'add', 'sub', 'mul', 'div', 'jmp', 'je', 'jne', 'jz', 'jnz', 'call', 'ret', 'push', 'pop',
    'cmp', 'test', 'and', 'or', 'xor', 'not', 'shl', 'shr', 'inc', 'dec', 'nop', 'halt', 'ld', 'st', 'ldr', 'str',
    'section', 'global', 'extern', 'db', 'dw', 'dd', 'equ', 'org']
};

const C_TYPES = new Set(['int', 'char', 'float', 'double', 'void', 'long', 'short', 'unsigned', 'signed',
  'bool', 'byte', 'word', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'size_t', 'String', 'boolean']);

const escHtml = (s) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function detectLanguage(filename = '', language = '') {
  if (language) return language;
  const f = String(filename).toLowerCase();
  if (/\.(c|h|ino|cpp|hpp|cc)$/.test(f)) return f.endsWith('.ino') ? 'arduino' : 'c';
  if (/\.(py|mpy)$/.test(f)) return 'py';
  if (/\.(js|mjs|ts|jsx|tsx)$/.test(f)) return 'js';
  if (/\.(html|htm|css)$/.test(f)) return 'html';
  if (/\.(s|asm|S)$/.test(f)) return 'asm';
  if (/\.json$/.test(f)) return 'json';
  if (/\.(md|markdown)$/.test(f)) return 'md';
  return 'c';
}

export function highlight(source, lang = 'c') {
  const src = String(source ?? '');
  switch (lang) {
    case 'c': case 'arduino': case 'cpp': return highlightCLike(src);
    case 'py': case 'python': case 'micropython': return highlightPy(src);
    case 'js': case 'javascript': case 'ts': return highlightJs(src);
    case 'html': return highlightHtml(src);
    case 'asm': return highlightAsm(src);
    case 'json': return highlightJson(src);
    case 'md': return highlightMd(src);
    default: return escapeWithComments(src);
  }
}

function highlightCLike(src) {
  const re = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(^[ \t]*#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(\d+\.?\d*(?:[eE][+-]?\d+)?|0[xX][0-9a-fA-F]+)\b|\b([A-Za-z_]\w*)\b|([{}()[\];,]|[+\-*/%<>=!&|^~?:.]+)/gm;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += escHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="tok-com">${escHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-pre">${escHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-str">${escHtml(m[3])}</span>`;
    else if (m[4]) out += `<span class="tok-num">${escHtml(m[4])}</span>`;
    else if (m[5]) {
      const w = m[5];
      const after = src.slice(re.lastIndex, re.lastIndex + 1);
      if (C_TYPES.has(w)) out += `<span class="tok-type">${escHtml(w)}</span>`;
      else if (LANG_KEYWORDS.c.includes(w)) out += `<span class="tok-kw">${escHtml(w)}</span>`;
      else if (after === '(') out += `<span class="tok-fn">${escHtml(w)}</span>`;
      else out += escHtml(w);
    }
    else if (m[6]) out += `<span class="tok-op">${escHtml(m[6])}</span>`;
    last = re.lastIndex;
  }
  out += escHtml(src.slice(last));
  return out;
}

function highlightPy(src) {
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(\d+\.?\d*)\b|\b([A-Za-z_]\w*)\b|([{}()[\];,]|[+\-*/%<>=!&|^~:@.]+)/gm;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += escHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="tok-com">${escHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-str">${escHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-num">${escHtml(m[3])}</span>`;
    else if (m[4]) {
      const w = m[4];
      const after = src.slice(re.lastIndex, re.lastIndex + 1);
      if (LANG_KEYWORDS.py.includes(w)) out += `<span class="tok-kw">${escHtml(w)}</span>`;
      else if (after === '(') out += `<span class="tok-fn">${escHtml(w)}</span>`;
      else if (/^[A-Z]/.test(w)) out += `<span class="tok-cls">${escHtml(w)}</span>`;
      else out += escHtml(w);
    }
    else if (m[5]) out += `<span class="tok-op">${escHtml(m[5])}</span>`;
    last = re.lastIndex;
  }
  out += escHtml(src.slice(last));
  return out;
}

function highlightJs(src) {
  const re = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+\.?\d*|0[xX][0-9a-fA-F]+)\b|\b([A-Za-z_]\w*)\b|([{}()[\];,]|[+\-*/%<>=!&|^~?:.]+)/gm;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += escHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="tok-com">${escHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-str">${escHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-num">${escHtml(m[3])}</span>`;
    else if (m[4]) {
      const w = m[4];
      const after = src.slice(re.lastIndex, re.lastIndex + 1);
      if (LANG_KEYWORDS.js.includes(w)) out += `<span class="tok-kw">${escHtml(w)}</span>`;
      else if (after === '(') out += `<span class="tok-fn">${escHtml(w)}</span>`;
      else if (/^[A-Z]/.test(w)) out += `<span class="tok-cls">${escHtml(w)}</span>`;
      else out += escHtml(w);
    }
    else if (m[5]) out += `<span class="tok-op">${escHtml(m[5])}</span>`;
    last = re.lastIndex;
  }
  out += escHtml(src.slice(last));
  return out;
}

function highlightHtml(src) {
  return src.replace(/(&lt;!--[\s\S]*?--&gt;|<!--[\s\S]*?-->)|(<\/?[A-Za-z][\w-]*)|("(?:[^"]*)"|'(?:[^']*)')|([A-Za-z-]+)(?==)|(=)/g,
    (m, com, tag, str, attr, eq) => {
      const safe = escHtml(m);
      if (com) return `<span class="tok-com">${safe}</span>`;
      if (tag) return `<span class="tok-kw">${safe}</span>`;
      if (str) return `<span class="tok-str">${safe}</span>`;
      if (attr) return `<span class="tok-type">${safe}</span>`;
      if (eq) return `<span class="tok-op">${safe}</span>`;
      return safe;
    });
}

function highlightAsm(src) {
  const re = /(;[^\n]*)|(\b[A-Za-z_]\w*:)|\b(mov|add|sub|mul|div|jmp|je|jne|jz|jnz|call|ret|push|pop|cmp|test|and|or|xor|not|shl|shr|inc|dec|nop|halt|ld|st|ldr|str|section|global|extern|db|dw|dd|equ|org)\b|\b(0[xX][0-9a-fA-F]+|\d+)\b/gi;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += escHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="tok-com">${escHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-fn">${escHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-kw">${escHtml(m[3])}</span>`;
    else if (m[4]) out += `<span class="tok-num">${escHtml(m[4])}</span>`;
    last = re.lastIndex;
  }
  out += escHtml(src.slice(last));
  return out;
}

function highlightJson(src) {
  return escHtml(src).replace(
    /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+\.?\d*(?:[eE][+-]?\d+)?)/g,
    (m, str, colon, kw, num) => {
      if (str) return colon ? `<span class="tok-type">${str}</span>${colon}` : `<span class="tok-str">${str}</span>`;
      if (kw) return `<span class="tok-kw">${kw}</span>`;
      if (num) return `<span class="tok-num">${num}</span>`;
      return m;
    });
}

function highlightMd(src) {
  return escHtml(src)
    .replace(/^(#{1,6} .*)$/gm, '<span class="tok-kw">$1</span>')
    .replace(/(\*\*[^*]+\*\*)/g, '<span class="tok-type">$1</span>')
    .replace(/(`[^`]+`)/g, '<span class="tok-str">$1</span>')
    .replace(/^(\s*[-*+] .*)$/gm, '<span class="tok-op">$1</span>');
}

function escapeWithComments(src) {
  return escHtml(src).replace(/(\/\/[^\n]*|#[^\n]*)/g, '<span class="tok-com">$1</span>');
}
