/* CoreForge CPA — Embedded-C compiler (offline).
 * Compiles a practical C / Arduino subset to CoreForge bytecode (see vm.js), which can be
 * serialized to a .bin image (binfmt.js) for the simulator, virtual MCU and flasher.
 * Hardened: bounded parse depth, bounded diagnostics, error recovery, no raw throws. */

import { tokenize, LexError } from './lexer.js';

export class CompileError extends Error {
  constructor(message, line, col) { super(message); this.name = 'CompileError'; this.line = line ?? 0; this.col = col ?? 0; }
}

/* ---------------- Opcodes (shared with vm.js / binfmt.js) ---------------- */
export const OP = {
  NOP: 0, PUSH: 1, LLOAD: 2, LSTORE: 3, GLOAD: 4, GSTORE: 5,
  ADD: 6, SUB: 7, MUL: 8, DIV: 9, MOD: 10, NEG: 11, NOT: 12, BNOT: 13,
  EQ: 14, NE: 15, LT: 16, LE: 17, GT: 18, GE: 19,
  JMP: 20, JMPF: 21, JMPT: 22, CALL: 23, RET: 24, POP: 25, DUP: 26,
  ALOAD: 27, ASTORE: 28, NEWARR: 29, CALLH: 30,
  BAND: 31, BOR: 32, BXOR: 33, SHL: 34, SHR: 35
};

/* Host builtins: id → name (must match vm.js HOST_TABLE order) */
export const HOST_TABLE = [
  'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite',
  'delay', 'millis', 'micros', 'random', 'map', 'constrain',
  'abs', 'min', 'max', 'sin', 'cos', 'tan', 'sqrt', 'pow', 'floor', 'ceil', 'round',
  'tone', 'noTone', 'pulseIn', 'randomSeed', 'println', 'print',
  'delayMicroseconds', 'eepromRead', 'eepromWrite', 'attachInterrupt', 'detachInterrupt',
  'len', 'append', 'input', 'chr', 'ord', 'str', 'float_of'
];
export const HOST_ID = Object.fromEntries(HOST_TABLE.map((n, i) => [n, i]));

/* Arduino environment auto-defined when mode='arduino' */
const ARDUINO_DEFINES = {
  HIGH: '1', LOW: '0', INPUT: '0', OUTPUT: '1', INPUT_PULLUP: '2',
  LED_BUILTIN: '13', A0: '14', A1: '15', A2: '16', A3: '17', A4: '18', A5: '19',
  true: '1', false: '0'
};

const MAX_DEPTH = 110;
const MAX_DIAG = 60;
const INT_TYPES = new Set(['int', 'char', 'short', 'long', 'byte', 'word', 'bool', 'boolean',
  'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'size_t']);
const TYPE_START = new Set([...INT_TYPES, 'float', 'double', 'void', 'unsigned', 'signed', 'const', 'static', 'volatile', 'struct', 'enum', 'String']);

/* ================= Preprocessor (object-like #define, #ifdef, #include) ================= */
function preprocess(source, mode, diagnostics) {
  const defines = { ...(mode === 'arduino' ? ARDUINO_DEFINES : {}) };
  const lines = String(source ?? '').split('\n');
  const out = [];
  const condStack = []; // {active, taken}
  let includes = [];

  const active = () => condStack.every(c => c.active);

  for (let li = 0; li < lines.length; li++) {
    let ln = lines[li];
    const trimmed = ln.trim();
    let m;
    if ((m = trimmed.match(/^#\s*(\w+)\s*(.*)$/))) {
      const dir = m[1], rest = m[2];
      switch (dir) {
        case 'define': {
          const dm = rest.match(/^([A-Za-z_]\w*)\s*(.*)$/);
          if (dm) {
            if (active()) {
              if (dm[2].startsWith('(')) {
                diagnostics.push({ severity: 'warning', code: 'PP_FUNC_MACRO', line: li + 1, col: 1, message: `Function-like macro "${dm[1]}" is not supported offline — use a real function`, fix: `Replace the macro with a normal C function` });
              } else if (dm[2].trim() !== '') {
                defines[dm[1]] = dm[2].trim();
              } else {
                defines[dm[1]] = '1';
              }
            }
          }
          out.push('');
          continue;
        }
        case 'undef':
          if (active()) delete defines[rest.trim()];
          out.push(''); continue;
        case 'include': {
          const im = rest.match(/[<"]([^>"]+)[>"]/);
          if (im && active()) includes.push(im[1]);
          out.push(''); continue;
        }
        case 'ifdef': case 'ifndef': {
          const name = rest.trim();
          const defined = Object.prototype.hasOwnProperty.call(defines, name);
          const want = dir === 'ifdef' ? defined : !defined;
          condStack.push({ active: active() && want, taken: want, parentActive: active() });
          out.push(''); continue;
        }
        case 'else': {
          const top = condStack.pop();
          if (!top) { diagnostics.push({ severity: 'error', code: 'PP_COND', line: li + 1, col: 1, message: '#else without matching #ifdef' }); }
          else condStack.push({ active: top.parentActive && !top.taken, taken: true, parentActive: top.parentActive });
          out.push(''); continue;
        }
        case 'endif': {
          if (!condStack.pop()) diagnostics.push({ severity: 'error', code: 'PP_COND', line: li + 1, col: 1, message: '#endif without matching #ifdef' });
          out.push(''); continue;
        }
        case 'error':
          if (active()) diagnostics.push({ severity: 'error', code: 'PP_ERROR', line: li + 1, col: 1, message: `#error: ${rest.replace(/"/g, '')}` });
          out.push(''); continue;
        case 'pragma': case 'warning': case 'line': case 'version': case 'once':
          out.push(''); continue;
        default:
          out.push(''); continue;
      }
    }
    if (!active()) { out.push(''); continue; }

    // Object-like macro expansion (word boundaries, bounded depth).
    let expanded = ln;
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (const [name, value] of Object.entries(defines)) {
        const re = new RegExp(`\\b${name}\\b`, 'g');
        if (re.test(expanded)) {
          expanded = expanded.replace(re, value);
          changed = true;
        }
      }
      if (!changed) break;
    }
    out.push(expanded);
  }
  if (condStack.length) diagnostics.push({ severity: 'error', code: 'PP_COND', line: lines.length, col: 1, message: 'Unterminated #ifdef block' });
  return { text: out.join('\n'), defines, includes: [...new Set(includes)] };
}

/* ================= Parser ================= */
class Parser {
  constructor(toks, diagnostics) {
    this.toks = toks; this.pos = 0; this.diag = diagnostics; this.depth = 0;
    this.funcs = new Map(); this.globals = new Map(); this.protos = new Map();
  }
  peek(k = 0) { return this.toks[Math.min(this.pos + k, this.toks.length - 1)]; }
  get cur() { return this.peek(0); }
  next() { const t = this.cur; if (this.pos < this.toks.length - 1) this.pos++; return t; }
  at(type, value) { const t = this.cur; return t.type === type && (value === undefined || t.value === value); }
  atPunct(v) { return this.at('punct', v); }
  atKw(v) { return this.at('kw', v); }
  err(msg, t = this.cur) { return new CompileError(msg, t.line, t.col); }
  expect(type, value, what) {
    if (this.at(type, value)) return this.next();
    throw this.err(`Expected ${what || value || type}, found "${this.cur.raw ?? this.cur.value ?? this.cur.type}"`);
  }
  enter() { if (++this.depth > MAX_DEPTH) throw this.err('Expression/statement nesting too deep (possible malicious or generated input)'); }
  leave() { this.depth--; }

  parseProgram() {
    const program = { decls: [], funcs: [] };
    while (!this.at('eof')) {
      try {
        if (this.atPunct(';')) { this.next(); continue; }
        const item = this.parseTopLevel();
        if (item.kind === 'func' || item.kind === 'proto') program.funcs.push(item);
        else program.decls.push(item);
      } catch (e) {
        if (e instanceof CompileError) {
          this.diag.push({ severity: 'error', code: 'PARSE', line: e.line, col: e.col, message: e.message });
          if (this.diag.filter(d => d.severity === 'error').length >= MAX_DIAG) {
            throw this.err('Too many errors — compilation stopped');
          }
          this.recover();
        } else throw e;
      }
    }
    return program;
  }

  recover() {
    let depth = 0;
    while (!this.at('eof')) {
      if (this.atPunct('{')) depth++;
      if (this.atPunct('}')) { this.next(); if (depth <= 1) return; depth--; continue; }
      if (this.atPunct(';') && depth === 0) { this.next(); return; }
      this.next();
    }
  }

  parseType() {
    let t = '';
    while (this.at('kw') && TYPE_START.has(this.cur.value)) {
      const w = this.next().value;
      if (w !== 'const' && w !== 'static' && w !== 'volatile') t += (t ? ' ' : '') + w;
    }
    // user types like MyType / _t names
    if (!t && this.at('ident') && (/_t$/.test(this.cur.value) || /^[A-Z]/.test(this.cur.value))) {
      t = this.next().value;
    }
    if (!t) throw this.err(`Expected a type, found "${this.cur.value ?? this.cur.type}"`);
    while (this.atPunct('*')) { this.next(); t += '*'; }
    return t;
  }

  atTypeStart() {
    const t = this.cur;
    if (t.type === 'kw' && TYPE_START.has(t.value)) return true;
    if (t.type === 'ident' && (/_t$/.test(t.value) || /^[A-Z]/.test(t.value)) &&
      (this.peek(1).type === 'ident' || this.peek(1).type === 'punct' && this.peek(1).value === '*')) return true;
    return false;
  }

  parseTopLevel() {
    const line = this.cur.line;
    const vtype = this.parseType();
    const nameTok = this.expect('ident', undefined, 'a name');
    const name = nameTok.value;

    // function?
    if (this.atPunct('(')) {
      this.next();
      const params = [];
      if (!this.atPunct(')')) {
        do {
          if (this.atKw('void') && this.peek(1).type === 'punct' && this.peek(1).value === ')') { this.next(); break; }
          const ptype = this.parseType();
          let pname = `arg${params.length}`;
          if (this.at('ident')) pname = this.next().value;
          if (this.atPunct('[')) { // array param → pointer
            this.next(); this.expect('punct', ']');
          }
          params.push({ type: ptype, name: pname });
        } while (this.atPunct(',') && this.next());
      }
      this.expect('punct', ')');
      if (this.atPunct(';')) {
        this.next();
        this.protos.set(name, { name, retType: vtype, params, line });
        return { kind: 'proto', name, retType: vtype, params, line };
      }
      const body = this.parseBlock();
      const fn = { kind: 'func', name, retType: vtype, params, body, line };
      this.funcs.set(name, fn);
      return fn;
    }

    // variable(s)
    const decls = [];
    let arrSize = 0, arrInit = null;
    if (this.atPunct('[')) {
      this.next();
      if (!this.atPunct(']')) arrSize = this.parseConstInt();
      this.expect('punct', ']');
    }
    let init = null;
    if (this.atPunct('=')) {
      this.next();
      if (this.atPunct('{')) { arrInit = this.parseArrayLiteral(); arrSize = arrSize || arrInit.elements.length; }
      else init = this.parseExpr();
    }
    decls.push({ name, init, arrSize, arrInit, line });
    while (this.atPunct(',') && this.next()) {
      const n2 = this.expect('ident', undefined, 'a variable name').value;
      let s2 = 0, i2 = null, ai2 = null;
      if (this.atPunct('[')) { this.next(); if (!this.atPunct(']')) s2 = this.parseConstInt(); this.expect('punct', ']'); }
      if (this.atPunct('=')) {
        this.next();
        if (this.atPunct('{')) { ai2 = this.parseArrayLiteral(); s2 = s2 || ai2.elements.length; }
        else i2 = this.parseExpr();
      }
      decls.push({ name: n2, init: i2, arrSize: s2, arrInit: ai2, line });
    }
    this.expect('punct', ';', '";" after declaration');
    return { kind: 'decl', vtype, decls, line };
  }

  parseConstInt() {
    const t = this.expect('num', undefined, 'an array size');
    if (!Number.isInteger(t.value) || t.value < 0 || t.value > 100000) {
      throw this.err(`Invalid array size ${t.value}`, t);
    }
    return t.value;
  }

  parseArrayLiteral() {
    this.expect('punct', '{');
    const elements = [];
    if (!this.atPunct('}')) {
      do {
        if (this.atPunct('}')) break;
        elements.push(this.parseAssign());
      } while (this.atPunct(',') && this.next());
    }
    this.expect('punct', '}');
    return { type: 'ArrayLit', elements, line: this.cur.line };
  }

  parseBlock() {
    this.enter();
    this.expect('punct', '{');
    const stmts = [];
    while (!this.atPunct('}') && !this.at('eof')) {
      stmts.push(this.parseStmt());
    }
    this.expect('punct', '}');
    this.leave();
    return { type: 'Block', stmts, line: this.cur.line };
  }

  parseStmt() {
    this.enter();
    try {
      const t = this.cur;
      if (this.atPunct('{')) { const b = this.parseBlock(); this.leave(); return b; }
      if (this.atKw('if')) { this.next(); this.expect('punct', '('); const cond = this.parseExpr(); this.expect('punct', ')'); const then = this.parseStmt(); let els = null; if (this.atKw('else')) { this.next(); els = this.parseStmt(); } this.leave(); return { type: 'If', cond, then, else: els, line: t.line }; }
      if (this.atKw('while')) { this.next(); this.expect('punct', '('); const cond = this.parseExpr(); this.expect('punct', ')'); const body = this.parseStmt(); this.leave(); return { type: 'While', cond, body, line: t.line }; }
      if (this.atKw('do')) { this.next(); const body = this.parseStmt(); this.expect('kw', 'while'); this.expect('punct', '('); const cond = this.parseExpr(); this.expect('punct', ')'); this.expect('punct', ';'); this.leave(); return { type: 'DoWhile', body, cond, line: t.line }; }
      if (this.atKw('for')) {
        this.next(); this.expect('punct', '(');
        let init = null, cond = null, step = null;
        if (!this.atPunct(';')) {
          init = this.atTypeStart()
            ? this.parseLocalDecl(false)
            : { type: 'ExprStmt', expr: this.parseExpr(), line: t.line };
        }
        this.expect('punct', ';');
        if (!this.atPunct(';')) cond = this.parseExpr();
        this.expect('punct', ';');
        if (!this.atPunct(')')) step = this.parseExpr();
        this.expect('punct', ')');
        const body = this.parseStmt();
        this.leave();
        return { type: 'For', init, cond, step, body, line: t.line };
      }
      if (this.atKw('return')) { this.next(); let value = null; if (!this.atPunct(';')) value = this.parseExpr(); this.expect('punct', ';'); this.leave(); return { type: 'Return', value, line: t.line }; }
      if (this.atKw('break')) { this.next(); this.expect('punct', ';'); this.leave(); return { type: 'Break', line: t.line }; }
      if (this.atKw('continue')) { this.next(); this.expect('punct', ';'); this.leave(); return { type: 'Continue', line: t.line }; }
      if (this.atKw('switch')) { this.next(); this.expect('punct', '('); const expr = this.parseExpr(); this.expect('punct', ')'); this.expect('punct', '{'); const cases = []; let def = null; while (!this.atPunct('}') && !this.at('eof')) { if (this.atKw('case')) { this.next(); const val = this.parseExpr(); this.expect('punct', ':'); const stmts = []; while (!this.atKw('case') && !this.atKw('default') && !this.atPunct('}') && !this.at('eof')) stmts.push(this.parseStmt()); cases.push({ val, stmts }); } else if (this.atKw('default')) { this.next(); this.expect('punct', ':'); const stmts = []; while (!this.atKw('case') && !this.atKw('default') && !this.atPunct('}') && !this.at('eof')) stmts.push(this.parseStmt()); def = { stmts }; } else throw this.err('Expected case/default in switch'); } this.expect('punct', '}'); this.leave(); return { type: 'Switch', expr, cases, default: def, line: t.line }; }
      if (this.atKw('typedef') || this.atKw('struct') || this.atKw('enum') || this.atKw('union')) {
        // Skip type definitions gracefully (recorded as info), matching common Arduino headers.
        let depth = 0;
        while (!this.at('eof')) {
          if (this.atPunct('{')) depth++;
          if (this.atPunct('}')) depth--;
          if (this.atPunct(';') && depth <= 0) { this.next(); break; }
          this.next();
        }
        this.leave();
        return { type: 'Nop', line: t.line };
      }
      if (this.atTypeStart()) {
        const decl = this.parseLocalDecl(true);
        this.leave();
        return decl;
      }
      const expr = this.parseExpr();
      this.expect('punct', ';');
      this.leave();
      return { type: 'ExprStmt', expr, line: t.line };
    } catch (e) { this.leave(); throw e; }
  }

  parseLocalDecl(consumeSemi) {
    const line = this.cur.line;
    const vtype = this.parseType();
    const decls = [];
    do {
      const name = this.expect('ident', undefined, 'a variable name').value;
      let arrSize = 0, arrInit = null, init = null;
      if (this.atPunct('[')) { this.next(); if (!this.atPunct(']')) arrSize = this.parseConstInt(); this.expect('punct', ']'); }
      if (this.atPunct('=')) {
        this.next();
        if (this.atPunct('{')) { arrInit = this.parseArrayLiteral(); arrSize = arrSize || arrInit.elements.length; }
        else init = this.parseExpr();
      }
      decls.push({ name, init, arrSize, arrInit, line });
    } while (this.atPunct(',') && this.next());
    if (consumeSemi) this.expect('punct', ';', '";" after declaration');
    return { type: 'VarDecl', vtype, decls, line };
  }

  /* ---- expressions (precedence climbing) ---- */
  parseExpr() { return this.parseAssign(); }

  parseAssign() {
    this.enter();
    try {
      const left = this.parseTernary();
      const t = this.cur;
      if (t.type === 'punct' && ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(t.value)) {
        this.next();
        const value = this.parseAssign();
        if (left.type !== 'Ident' && left.type !== 'Index') throw this.err('Invalid assignment target', t);
        this.leave();
        return { type: 'Assign', op: t.value, target: left, value, line: t.line };
      }
      this.leave();
      return left;
    } catch (e) { this.leave(); throw e; }
  }

  parseTernary() {
    this.enter();
    try {
      const cond = this.parseBinary(0);
      if (this.atPunct('?')) {
        this.next();
        const a = this.parseAssign();
        this.expect('punct', ':');
        const b = this.parseAssign();
        this.leave();
        return { type: 'Ternary', cond, a, b, line: cond.line };
      }
      this.leave();
      return cond;
    } catch (e) { this.leave(); throw e; }
  }

  static BIN_LEVELS = [
    ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']
  ];

  parseBinary(level) {
    if (level >= Parser.BIN_LEVELS.length) return this.parseUnary();
    this.enter();
    try {
      let left = this.parseBinary(level + 1);
      const ops = Parser.BIN_LEVELS[level];
      while (this.cur.type === 'punct' && ops.includes(this.cur.value)) {
        const op = this.next();
        const right = this.parseBinary(level + 1);
        left = { type: 'Binary', op: op.value, left, right, line: op.line };
      }
      this.leave();
      return left;
    } catch (e) { this.leave(); throw e; }
  }

  parseUnary() {
    this.enter();
    try {
      const t = this.cur;
      if (t.type === 'punct' && ['-', '+', '!', '~', '++', '--'].includes(t.value)) {
        this.next();
        const operand = this.parseUnary();
        this.leave();
        return { type: 'Unary', op: t.value, operand, prefix: true, line: t.line };
      }
      if (this.atKw('sizeof')) {
        this.next();
        let size = 4;
        if (this.atPunct('(')) {
          this.next();
          if (this.atTypeStart()) { const ty = this.parseType(); size = ty.includes('*') ? 4 : (ty === 'char' ? 1 : ty === 'double' ? 8 : 4); }
          else { this.parseExpr(); size = 4; }
          this.expect('punct', ')');
        } else { this.parseUnary(); }
        this.leave();
        return { type: 'Num', value: size, line: t.line };
      }
      let expr = this.parsePostfix();
      while (this.cur.type === 'punct' && ['++', '--'].includes(this.cur.value)) {
        const op = this.next();
        expr = { type: 'Unary', op: op.value, operand: expr, prefix: false, line: op.line };
      }
      this.leave();
      return expr;
    } catch (e) { this.leave(); throw e; }
  }

  parsePostfix() {
    this.enter();
    try {
      let expr = this.parsePrimary();
      for (; ;) {
        if (this.atPunct('(')) {
          // call on identifier only (no function pointers in subset)
          if (expr.type !== 'Ident') throw this.err('Only direct function calls are supported offline');
          this.next();
          const args = [];
          if (!this.atPunct(')')) {
            do { args.push(this.parseAssign()); } while (this.atPunct(',') && this.next());
          }
          this.expect('punct', ')');
          expr = { type: 'Call', name: expr.name, args, line: expr.line };
        } else if (this.atPunct('[')) {
          this.next();
          const idx = this.parseExpr();
          this.expect('punct', ']');
          expr = { type: 'Index', arr: expr, idx, line: expr.line };
        } else if (this.atPunct('.')) {
          this.next();
          const name = this.expect('ident', undefined, 'a member name').value;
          // Serial.println style: compile as host call when member of Serial-like object
          if (expr.type === 'Ident' && expr.name === 'Serial') {
            if (this.atPunct('(')) {
              this.next();
              const args = [];
              if (!this.atPunct(')')) { do { args.push(this.parseAssign()); } while (this.atPunct(',') && this.next()); }
              this.expect('punct', ')');
              expr = { type: 'Call', name: name === 'println' ? 'println' : name === 'print' ? 'print' : name === 'begin' ? '__serial_begin' : name === 'available' ? '__serial_available' : name === 'read' ? '__serial_read' : name, args, line: expr.line };
            } else expr = { type: 'Ident', name: `Serial.${name}`, line: expr.line };
          } else {
            expr = { type: 'Member', obj: expr, name, line: expr.line };
          }
        } else if (this.atPunct('->')) {
          this.next(); this.expect('ident');
          expr = { type: 'Member', obj: expr, name: this.toks[this.pos - 1].value, line: expr.line };
        } else break;
      }
      this.leave();
      return expr;
    } catch (e) { this.leave(); throw e; }
  }

  parsePrimary() {
    const t = this.cur;
    if (t.type === 'num') { this.next(); return { type: 'Num', value: t.value, line: t.line }; }
    if (t.type === 'str') { this.next(); return { type: 'Str', value: t.value, line: t.line }; }
    if (t.type === 'char') { this.next(); return { type: 'Num', value: t.value, line: t.line }; }
    if (t.type === 'ident') { this.next(); return { type: 'Ident', name: t.value, line: t.line }; }
    if (t.type === 'kw' && (t.value === 'true' || t.value === 'false')) { this.next(); return { type: 'Num', value: t.value === 'true' ? 1 : 0, line: t.line }; }
    if (t.type === 'kw' && t.value === 'NULL') { this.next(); return { type: 'Num', value: 0, line: t.line }; }
    if (this.atPunct('(')) {
      this.enter();
      this.next();
      const e = this.parseExpr();
      this.expect('punct', ')');
      this.leave();
      return e;
    }
    if (this.atPunct('{')) return this.parseArrayLiteral();
    throw this.err(`Unexpected token "${t.raw ?? t.value ?? t.type}"`);
  }
}

/* ================= Code generator ================= */
class Codegen {
  constructor(program, diagnostics, mode) {
    this.ast = program; this.diag = diagnostics; this.mode = mode;
    this.code = []; this.lines = [];
    this.consts = []; this.constMap = new Map();
    this.funcs = []; this.funcMap = new Map();
    this.globals = []; this.globalMap = new Map();
    this.loopStack = []; this.currentFunc = null;
  }

  constIndex(v) {
    const key = typeof v === 'string' ? 's:' + v : 'n:' + v;
    if (this.constMap.has(key)) return this.constMap.get(key);
    this.consts.push(v);
    const idx = this.consts.length - 1;
    this.constMap.set(key, idx);
    return idx;
  }

  emit(line, ...ops) {
    for (const op of ops) { this.code.push(op); this.lines.push(line); }
    return this.code.length - 1;
  }

  patch(pos, value) { this.code[pos] = value; }

  globalIndex(name, decl) {
    if (this.globalMap.has(name)) return this.globalMap.get(name);
    const idx = this.globals.length;
    this.globals.push({ name, init: 0, line: decl?.line ?? 0 });
    this.globalMap.set(name, idx);
    return idx;
  }

  compile() {
    // $init at index 0
    this.beginFunc('$init', [], 0);

    for (const d of this.ast.decls) {
      if (d.kind !== 'decl') continue;
      for (const v of d.decls) {
        const idx = this.globalIndex(v.name, d);
        if (v.arrSize > 0) {
          const line = v.line;
          this.emit(line, OP.PUSH, this.constIndex(v.arrSize), OP.NEWARR);
          if (v.arrInit) this.fillArrayLiteral(v.arrInit, line);
          this.emit(line, OP.GSTORE, idx, OP.POP);
        } else if (v.init) {
          this.genExpr(v.init);
          this.emit(v.line, OP.GSTORE, idx, OP.POP);
        }
      }
    }
    this.emit(0, OP.PUSH, this.constIndex(0), OP.RET);
    this.endFunc();

    // Register prototypes & functions
    for (const f of this.ast.funcs) {
      if (f.kind === 'proto') { this.funcMap.set(f.name, { proto: f }); continue; }
    }
    for (const f of this.ast.funcs) {
      if (f.kind !== 'func') continue;
      if (this.funcMap.has(f.name) && this.funcMap.get(f.name).index !== undefined) {
        this.diag.push({ severity: 'error', code: 'DUP_FUNC', line: f.line, col: 1, message: `Duplicate function definition "${f.name}"` });
        continue;
      }
      this.genFunction(f);
    }

    // Undefined function calls check happens during genExpr.
    const setupIdx = this.funcMap.get('setup')?.index ?? -1;
    const loopIdx = this.funcMap.get('loop')?.index ?? -1;
    const mainIdx = this.funcMap.get('main')?.index ?? -1;

    if (setupIdx < 0 && mainIdx < 0 && loopIdx < 0) {
      this.diag.push({ severity: 'warning', code: 'NO_ENTRY', line: 1, col: 1, message: 'No setup()/loop() or main() found — nothing will run', fix: 'Add "void setup(){} void loop(){}" or "int main(){}"' });
    }

    return {
      consts: this.consts, globals: this.globals, funcs: this.funcs,
      code: this.code, lines: this.lines,
      setupIdx, loopIdx, mainIdx, initIdx: 0, language: 'c'
    };
  }

  beginFunc(name, params, line) {
    const index = this.funcs.length;
    const fn = { name, entry: this.code.length, nlocals: params.length, nargs: params.length, line };
    this.funcs.push(fn);
    this.currentFunc = { index, name, fn, scopes: [new Map()], params, line };
    params.forEach((p, i) => {
      this.currentFunc.scopes[0].set(p.name, { slot: i, isParam: true });
    });
    return index;
  }

  endFunc() {
    // ensure return
    this.emit(this.currentFunc?.line || 0, OP.PUSH, this.constIndex(0), OP.RET);
    this.currentFunc = null;
  }

  genFunction(f) {
    const index = this.beginFunc(f.name, f.params, f.line);
    const prev = this.funcMap.get(f.name) || {};
    this.funcMap.set(f.name, { ...prev, index, def: f });
    this.genBlock(f.body);
    this.endFunc();
  }

  scopePush() { this.currentFunc.scopes.push(new Map()); }
  scopePop() { this.currentFunc.scopes.pop(); }

  declareLocal(name, decl) {
    const scope = this.currentFunc.scopes[this.currentFunc.scopes.length - 1];
    const existing = this.lookupLocal(name);
    if (existing && this.currentFunc.scopes.length === 1 && existing.slot < this.currentFunc.params.length) {
      this.diag.push({ severity: 'warning', code: 'SHADOW_PARAM', line: decl.line, col: 1, message: `"${name}" shadows a function parameter` });
    }
    let slot = this.currentFunc.fn.nlocals;
    // reuse: simplest is append
    slot = this.currentFunc.fn.nlocals++;
    scope.set(name, { slot, isParam: false });
    return slot;
  }

  lookupLocal(name) {
    for (let i = this.currentFunc.scopes.length - 1; i >= 0; i--) {
      const e = this.currentFunc.scopes[i].get(name);
      if (e) return e;
    }
    return null;
  }

  genBlock(block) {
    this.scopePush();
    for (const s of block.stmts) this.genStmt(s);
    this.scopePop();
  }

  genStmt(s) {
    switch (s.type) {
      case 'Nop': return;
      case 'Block': return this.genBlock(s);
      case 'VarDecl': {
        for (const v of s.decls) {
          const slot = this.declareLocal(v.name, v);
          if (v.arrSize > 0) {
            this.emit(v.line, OP.PUSH, this.constIndex(v.arrSize), OP.NEWARR);
            if (v.arrInit) this.fillArrayLiteral(v.arrInit, v.line);
            this.emit(v.line, OP.LSTORE, slot, OP.POP);
          } else if (v.init) {
            this.genExpr(v.init);
            this.emit(v.line, OP.LSTORE, slot, OP.POP);
          } else {
            this.emit(v.line, OP.PUSH, this.constIndex(0), OP.LSTORE, slot, OP.POP);
          }
        }
        return;
      }
      case 'ExprStmt': {
        this.genExpr(s.expr);
        this.emit(s.line, OP.POP);
        return;
      }
      case 'If': {
        this.genExpr(s.cond);
        const jmpf = this.emit(s.line, OP.JMPF, -1);
        this.genStmt(s.then);
        if (s.else) {
          const jmp = this.emit(s.line, OP.JMP, -1);
          this.patch(jmpf, this.code.length);
          this.genStmt(s.else);
          this.patch(jmp, this.code.length);
        } else {
          this.patch(jmpf, this.code.length);
        }
        return;
      }
      case 'While': {
        const top = this.code.length;
        this.genExpr(s.cond);
        const jmpf = this.emit(s.line, OP.JMPF, -1);
        this.loopStack.push({ breaks: [], contJumps: [] });
        this.genStmt(s.body);
        this.emit(s.line, OP.JMP, top);
        this.patch(jmpf, this.code.length);
        const lp = this.loopStack.pop();
        for (const b of lp.breaks) this.patch(b, this.code.length);
        for (const j of lp.contJumps) this.patch(j, top); // continue re-tests the condition
        return;
      }
      case 'DoWhile': {
        const top = this.code.length;
        this.loopStack.push({ breaks: [], contJumps: [] });
        this.genStmt(s.body);
        const cont = this.code.length;
        for (const j of this.loopStack[this.loopStack.length - 1].contJumps.splice(0)) this.patch(j, cont);
        this.genExpr(s.cond);
        this.emit(s.line, OP.JMPT, top);
        const lp = this.loopStack.pop();
        for (const b of lp.breaks) this.patch(b, this.code.length);
        for (const j of lp.contJumps) this.patch(j, cont);
        return;
      }
      case 'For': {
        this.scopePush();
        if (s.init) this.genStmt(s.init);
        const top = this.code.length;
        let jmpf = -1;
        if (s.cond) { this.genExpr(s.cond); jmpf = this.emit(s.line, OP.JMPF, -1); }
        this.loopStack.push({ breaks: [], contJumps: [] });
        this.genStmt(s.body);
        const cont = this.code.length;
        for (const j of this.loopStack[this.loopStack.length - 1].contJumps.splice(0)) this.patch(j, cont);
        if (s.step) { this.genExpr(s.step); this.emit(s.line, OP.POP); }
        this.emit(s.line, OP.JMP, top);
        if (jmpf >= 0) this.patch(jmpf, this.code.length);
        const lp = this.loopStack.pop();
        for (const b of lp.breaks) this.patch(b, this.code.length);
        for (const j of lp.contJumps) this.patch(j, cont);
        this.scopePop();
        return;
      }
      case 'Return': {
        if (s.value) this.genExpr(s.value);
        else this.emit(s.line, OP.PUSH, this.constIndex(0));
        this.emit(s.line, OP.RET);
        return;
      }
      case 'Break': {
        if (!this.loopStack.length) { this.diag.push({ severity: 'error', code: 'BREAK_OUTSIDE', line: s.line, col: 1, message: '"break" outside of a loop or switch' }); return; }
        this.loopStack[this.loopStack.length - 1].breaks.push(this.emit(s.line, OP.JMP, -1));
        return;
      }
      case 'Continue': {
        // find nearest enclosing LOOP (switches don't own `continue`)
        let lp = null;
        for (let i = this.loopStack.length - 1; i >= 0; i--) {
          if (!this.loopStack[i].isSwitch) { lp = this.loopStack[i]; break; }
        }
        if (!lp) { this.diag.push({ severity: 'error', code: 'CONT_OUTSIDE', line: s.line, col: 1, message: '"continue" outside of a loop' }); return; }
        lp.contJumps.push(this.emit(s.line, OP.JMP, -1));
        return;
      }
      case 'Switch': {
        // Lower with real C fallthrough: jump to the matched case body, run to the end.
        this.genExpr(s.expr);
        const tmpSlot = this.currentFunc.fn.nlocals++;
        this.emit(s.line, OP.LSTORE, tmpSlot);
        this.loopStack.push({ breaks: [], contJumps: [], isSwitch: true });
        const bodyJumps = [];
        for (const c of s.cases) {
          this.emit(s.line, OP.LLOAD, tmpSlot);
          this.genExpr(c.val);
          this.emit(s.line, OP.EQ);
          const j = this.emit(s.line, OP.JMPT, -1);
          bodyJumps.push(j);
        }
        const jmpDefault = s.default ? this.emit(s.line, OP.JMP, -1) : this.emit(s.line, OP.JMP, -1);
        // case bodies in order (fallthrough)
        bodyJumps.forEach((j, k) => {
          this.patch(j, this.code.length);
          for (const st of s.cases[k].stmts) this.genStmt(st);
        });
        this.patch(jmpDefault, s.default ? this.code.length : this.code.length + 0);
        if (s.default) for (const st of s.default.stmts) this.genStmt(st);
        const lp = this.loopStack.pop();
        for (const b of lp.breaks) this.patch(b, this.code.length);
        return;
      }
      default:
        this.diag.push({ severity: 'error', code: 'GEN', line: s.line || 0, col: 1, message: `Unsupported statement "${s.type}"` });
    }
  }

  /* Stack discipline: ASTORE expects [arr, idx, value] (value on top), stores, and leaves
   * the assigned value on the stack (assignment semantics). fillArrayLiteral therefore
   * pops the per-element value copy and leaves the filled array. */
  fillArrayLiteral(lit, line) {
    lit.elements.forEach((el, k) => {
      this.emit(line, OP.DUP);                    // [arr, arr]
      this.emit(line, OP.PUSH, this.constIndex(k)); // [arr, arr, k]
      this.genExpr(el);                            // [arr, arr, k, v]
      this.emit(line, OP.ASTORE, OP.POP);          // [arr, arr] → [arr]
    });
  }

  genExpr(e) {
    switch (e.type) {
      case 'Num': return this.emit(e.line, OP.PUSH, this.constIndex(e.value));
      case 'Str': return this.emit(e.line, OP.PUSH, this.constIndex(e.value));
      case 'Ident': {
        const local = this.lookupLocal(e.name);
        if (local) return this.emit(e.line, OP.LLOAD, local.slot);
        if (this.globalMap.has(e.name)) return this.emit(e.line, OP.GLOAD, this.globalMap.get(e.name));
        if (ARDUINO_DEFINES[e.name] !== undefined) return this.emit(e.line, OP.PUSH, this.constIndex(Number(ARDUINO_DEFINES[e.name]) || 0));
        if (this.funcMap.has(e.name)) {
          this.diag.push({ severity: 'error', code: 'FUNC_AS_VALUE', line: e.line, col: 1, message: `Function "${e.name}" used as a value (function pointers are not supported offline)` });
          return this.emit(e.line, OP.PUSH, this.constIndex(0));
        }
        this.diag.push({ severity: 'error', code: 'UNDECLARED', line: e.line, col: 1, message: `Undeclared identifier "${e.name}"`, fix: `Declare "${e.name}" before use` });
        return this.emit(e.line, OP.PUSH, this.constIndex(0));
      }
      case 'Index': {
        this.genExpr(e.arr); this.genExpr(e.idx);
        return this.emit(e.line, OP.ALOAD);
      }
      case 'Member': {
        this.diag.push({ severity: 'error', code: 'MEMBER', line: e.line, col: 1, message: `Member access ".${e.name}" is not supported in the offline subset (structs are not available)` });
        return this.emit(e.line, OP.PUSH, this.constIndex(0));
      }
      case 'ArrayLit': {
        this.emit(e.line, OP.PUSH, this.constIndex(e.elements.length), OP.NEWARR);
        this.fillArrayLiteral(e, e.line);
        return this.code.length;
      }
      case 'Assign': return this.genAssign(e);
      case 'Unary': return this.genUnary(e);
      case 'Binary': return this.genBinary(e);
      case 'Ternary': {
        this.genExpr(e.cond);
        const jf = this.emit(e.line, OP.JMPF, -1);
        this.genExpr(e.a);
        const j = this.emit(e.line, OP.JMP, -1);
        this.patch(jf, this.code.length);
        this.genExpr(e.b);
        this.patch(j, this.code.length);
        return this.code.length;
      }
      case 'Call': return this.genCall(e);
      default:
        this.diag.push({ severity: 'error', code: 'GEN', line: e.line || 0, col: 1, message: `Unsupported expression "${e.type}"` });
        return this.emit(e.line || 0, OP.PUSH, this.constIndex(0));
    }
  }

  genAssign(e) {
    const line = e.line;
    const compound = e.op !== '=' ? e.op.slice(0, -1) : null;
    if (e.target.type === 'Ident') {
      const local = this.lookupLocal(e.target.name);
      const gidx = this.globalMap.has(e.target.name) ? this.globalMap.get(e.target.name) : -1;
      if (!local && gidx < 0 && ARDUINO_DEFINES[e.target.name] === undefined) {
        this.diag.push({ severity: 'error', code: 'UNDECLARED', line, col: 1, message: `Assignment to undeclared variable "${e.target.name}"`, fix: `Declare it first, e.g. "int ${e.target.name} = 0;"` });
      }
      const store = local ? [OP.LSTORE, local.slot] : [OP.GSTORE, Math.max(0, gidx)];
      if (compound) {
        if (local) this.emit(line, OP.LLOAD, local.slot); else this.emit(line, OP.GLOAD, Math.max(0, gidx));
        this.genExpr(e.value);
        this.genBinOp(compound, line);
      } else {
        this.genExpr(e.value);
      }
      this.emit(line, ...store); // peek-store leaves value for expression context
      return this.code.length;
    }
    if (e.target.type === 'Index') {
      this.genExpr(e.target.arr);
      this.genExpr(e.target.idx);
      if (compound) {
        // recompute old value: [arr, idx] then read arr[idx]
        this.genExpr(e.target.arr); this.genExpr(e.target.idx); this.emit(line, OP.ALOAD);
        this.genExpr(e.value); this.genBinOp(compound, line);
        // stack: [arr, idx, newval]
      } else {
        this.genExpr(e.value);
      }
      this.emit(line, OP.ASTORE); // stores and leaves the assigned value
      return this.code.length;
    }
    this.diag.push({ severity: 'error', code: 'ASSIGN', line, col: 1, message: 'Invalid assignment target' });
    return this.emit(line, OP.PUSH, this.constIndex(0));
  }

  genUnary(e) {
    const line = e.line;
    if (e.op === '++' || e.op === '--') {
      const delta = e.op === '++' ? 1 : -1;
      if (e.operand.type !== 'Ident') {
        this.diag.push({ severity: 'error', code: 'INC_TARGET', line, col: 1, message: '++/-- only supported on variables' });
        return this.emit(line, OP.PUSH, this.constIndex(0));
      }
      const local = this.lookupLocal(e.operand.name);
      const gidx = this.globalMap.has(e.operand.name) ? this.globalMap.get(e.operand.name) : -1;
      const load = local ? [OP.LLOAD, local.slot] : [OP.GLOAD, Math.max(0, gidx)];
      const store = local ? [OP.LSTORE, local.slot] : [OP.GSTORE, Math.max(0, gidx)];
      if (e.prefix) {
        this.emit(line, ...load, OP.PUSH, this.constIndex(delta), delta > 0 ? OP.ADD : OP.SUB, ...store);
      } else {
        this.emit(line, ...load, OP.DUP, OP.PUSH, this.constIndex(delta), delta > 0 ? OP.ADD : OP.SUB, ...store, OP.POP);
      }
      return this.code.length;
    }
    this.genExpr(e.operand);
    switch (e.op) {
      case '-': return this.emit(line, OP.NEG);
      case '+': return this.code.length;
      case '!': return this.emit(line, OP.NOT);
      case '~': return this.emit(line, OP.BNOT);
      default:
        this.diag.push({ severity: 'error', code: 'GEN', line, col: 1, message: `Unsupported unary operator "${e.op}"` });
    }
    return this.code.length;
  }

  genBinOp(op, line) {
    const map = { '+': OP.ADD, '-': OP.SUB, '*': OP.MUL, '/': OP.DIV, '%': OP.MOD, '&': OP.BAND, '|': OP.BOR, '^': OP.BXOR, '<<': OP.SHL, '>>': OP.SHR };
    if (map[op] !== undefined) return this.emit(line, map[op]);
    this.diag.push({ severity: 'error', code: 'GEN', line, col: 1, message: `Unsupported operator "${op}"` });
    return this.emit(line, OP.PUSH, this.constIndex(0));
  }

  genBinary(e) {
    const line = e.line;
    if (e.op === '&&' || e.op === '||') {
      const isAnd = e.op === '&&';
      this.genExpr(e.left);
      const j1 = this.emit(line, isAnd ? OP.JMPF : OP.JMPT, -1);
      this.genExpr(e.right);
      const j2 = this.emit(line, isAnd ? OP.JMPF : OP.JMPT, -1);
      this.emit(line, OP.PUSH, this.constIndex(isAnd ? 1 : 0));
      const jEnd = this.emit(line, OP.JMP, -1);
      this.patch(j1, this.code.length);
      this.patch(j2, this.code.length);
      this.emit(line, OP.PUSH, this.constIndex(isAnd ? 0 : 1));
      this.patch(jEnd, this.code.length);
      return this.code.length;
    }
    const cmp = { '==': OP.EQ, '!=': OP.NE, '<': OP.LT, '<=': OP.LE, '>': OP.GT, '>=': OP.GE };
    this.genExpr(e.left);
    this.genExpr(e.right);
    if (cmp[e.op] !== undefined) return this.emit(line, cmp[e.op]);
    return this.genBinOp(e.op, line);
  }

  genCall(e) {
    const line = e.line;
    const ALIASES = { printf: 'println', puts: 'println', printf_P: 'println', Serial_println: 'println' };
    const name = ALIASES[e.name] || e.name;
    for (const a of e.args) this.genExpr(a);

    if (HOST_ID[name] !== undefined || name === '__serial_begin' || name === '__serial_available' || name === '__serial_read') {
      const hostName = name === '__serial_begin' ? 'nop' : name === '__serial_available' ? 'zero' : name === '__serial_read' ? 'zero' : name;
      const id = hostName === 'nop' ? 99 : hostName === 'zero' ? 98 : HOST_ID[name];
      return this.emit(line, OP.CALLH, id, e.args.length);
    }
    if (name === '__builtin_expect') return this.code.length;

    const f = this.funcMap.get(e.name);
    if (!f || f.index === undefined) {
      this.diag.push({
        severity: 'error', code: 'UNDEF_FUNC', line, col: 1,
        message: f ? `Function "${e.name}()" is declared but never defined` : `Undefined function "${e.name}()"`,
        fix: `Define "${e.name}" or check the spelling`
      });
      for (let i = 0; i < e.args.length; i++) this.emit(line, OP.POP);
      return this.emit(line, OP.PUSH, this.constIndex(0));
    }
    const def = f.def || f.proto;
    if (def.params && e.args.length !== def.params.length) {
      this.diag.push({
        severity: 'error', code: 'ARG_COUNT', line, col: 1,
        message: `"${name}()" expects ${def.params.length} argument(s), got ${e.args.length}`
      });
    }
    return this.emit(line, OP.CALL, f.index, e.args.length);
  }
}

/* ================= Public API ================= */
export function compileC(source, opts = {}) {
  const mode = opts.mode || 'c'; // 'c' | 'arduino'
  const diagnostics = [];
  const started = Date.now();
  let program = null;

  try {
    const { text, defines, includes } = preprocess(source, mode, diagnostics);
    const toks = tokenize(text, 'c');
    const parser = new Parser(toks, diagnostics);
    const ast = parser.parseProgram();
    const gen = new Codegen(ast, diagnostics, mode);
    program = gen.compile();
    program.defines = defines;
    program.includes = includes;
  } catch (e) {
    if (e instanceof LexError || e instanceof CompileError) {
      diagnostics.push({ severity: 'error', code: e instanceof LexError ? 'LEX' : 'PARSE', line: e.line || 0, col: e.col || 0, message: e.message });
    } else {
      diagnostics.push({ severity: 'error', code: 'INTERNAL', line: 0, col: 0, message: `Internal compiler error: ${e.message}` });
      console.error('[compileC] internal', e);
    }
    program = null;
  }

  const errors = diagnostics.filter(d => d.severity === 'error');
  return {
    ok: errors.length === 0 && !!program,
    program: errors.length === 0 ? program : null,
    diagnostics,
    errors: errors.length,
    warnings: diagnostics.filter(d => d.severity === 'warning').length,
    ms: Date.now() - started
  };
}
