/* CoreForge CPA — Python-subset compiler ("PyLite"). Same bytecode + VM as the C compiler.
 * Supported: def, if/elif/else, while, for-in-range, return, break, continue, pass,
 * assignments + augmented, arithmetic, comparisons, and/or/not, lists, indexing,
 * print/input/len/append/str/chr/ord/int/float, range(). Great for learning + translation. */
import { tokenize, LexError } from './lexer.js';
import { OP, HOST_ID, CompileError } from './c-compiler.js';

const MAX_DEPTH = 90;
const MAX_DIAG = 50;

class PyParser {
  constructor(toks, diag) {
    this.toks = toks; this.pos = 0; this.diag = diag; this.depth = 0;
  }
  peek(k = 0) { return this.toks[Math.min(this.pos + k, this.toks.length - 1)]; }
  get cur() { return this.peek(0); }
  next() { const t = this.cur; if (this.pos < this.toks.length - 1) this.pos++; return t; }
  at(type, value) { const t = this.cur; return t.type === type && (value === undefined || t.value === value); }
  atKw(v) { return this.at('kw', v); }
  atPunct(v) { return this.at('punct', v); }
  err(msg, t = this.cur) { return new CompileError(msg, t.line, t.col); }
  enter() { if (++this.depth > MAX_DEPTH) throw this.err('Code nesting too deep'); }
  leave() { this.depth--; }

  skipNewlines() { while (this.at('newline')) this.next(); }

  parseProgram() {
    const stmts = [];
    this.skipNewlines();
    while (!this.at('eof')) {
      try {
        stmts.push(this.parseStmt());
        this.skipNewlines();
      } catch (e) {
        if (e instanceof CompileError) {
          this.diag.push({ severity: 'error', code: 'PARSE', line: e.line, col: e.col, message: e.message });
          if (this.diag.filter(d => d.severity === 'error').length >= MAX_DIAG) throw e;
          // recover: skip to next newline at depth 0
          while (!this.at('eof') && !this.at('newline') && !this.at('dedent')) this.next();
          this.skipNewlines();
          while (this.at('dedent')) this.next();
        } else throw e;
      }
    }
    return { type: 'Module', body: stmts };
  }

  parseSuite() {
    this.expect('punct', ':');
    this.skipNewlines();
    this.expect('indent', undefined, 'an indented block');
    const stmts = [];
    while (!this.at('dedent') && !this.at('eof')) {
      stmts.push(this.parseStmt());
      this.skipNewlines();
    }
    this.expect('dedent');
    return stmts;
  }

  expect(type, value, what) {
    if (this.at(type, value)) return this.next();
    throw this.err(`Expected ${what || value || type}, found "${this.cur.value ?? this.cur.type}"`);
  }

  parseStmt() {
    this.enter();
    try {
      const t = this.cur;
      if (this.atKw('def')) {
        this.next();
        const name = this.expect('ident', undefined, 'function name').value;
        this.expect('punct', '(');
        const params = [];
        if (!this.atPunct(')')) {
          do {
            if (this.atPunct('*')) { this.next(); }
            const pname = this.expect('ident', undefined, 'parameter name').value;
            let def = null;
            if (this.atPunct('=')) { this.next(); def = this.parseExpr(); }
            params.push({ name: pname, def });
          } while (this.atPunct(',') && this.next());
        }
        this.expect('punct', ')');
        const body = this.parseSuite();
        this.leave();
        return { type: 'FunctionDef', name, params, body, line: t.line };
      }
      if (this.atKw('if') || this.atKw('elif')) {
        this.next();
        const test = this.parseExpr();
        const body = this.parseSuite();
        let orelse = [];
        this.skipNewlines();
        if (this.atKw('elif')) {
          // desugar elif → else: <if-chain...> (parseStmt accepts 'elif' as an If head)
          const rest = this.parseStmt();
          orelse = [rest];
        } else if (this.atKw('else')) {
          this.next();
          orelse = this.parseSuite();
        }
        this.leave();
        return { type: 'If', test, body, orelse, line: t.line };
      }
      if (this.atKw('while')) {
        this.next();
        const test = this.parseExpr();
        const body = this.parseSuite();
        this.leave();
        return { type: 'While', test, body, line: t.line };
      }
      if (this.atKw('for')) {
        this.next();
        const target = this.expect('ident', undefined, 'loop variable').value;
        this.expect('kw', 'in');
        const iter = this.parseExpr();
        const body = this.parseSuite();
        this.leave();
        return { type: 'For', target, iter, body, line: t.line };
      }
      if (this.atKw('return')) {
        this.next();
        let value = null;
        if (!this.at('newline') && !this.at('eof') && !this.at('dedent')) value = this.parseExpr();
        this.endLine();
        this.leave();
        return { type: 'Return', value, line: t.line };
      }
      if (this.atKw('break')) { this.next(); this.endLine(); this.leave(); return { type: 'Break', line: t.line }; }
      if (this.atKw('continue')) { this.next(); this.endLine(); this.leave(); return { type: 'Continue', line: t.line }; }
      if (this.atKw('pass')) { this.next(); this.endLine(); this.leave(); return { type: 'Pass', line: t.line }; }
      if (this.atKw('import') || this.atKw('from')) {
        // record import, don't execute
        while (!this.at('newline') && !this.at('eof')) this.next();
        this.endLine();
        this.leave();
        return { type: 'Pass', line: t.line };
      }
      if (this.atKw('raise') || this.atKw('assert') || this.atKw('global') || this.atKw('class') || this.atKw('try') || this.atKw('with')) {
        throw this.err(`"${t.value}" blocks are outside the offline PyLite subset`);
      }
      // expression / assignment
      const expr = this.parseExpr();
      if (this.atPunct('=') || this.atPunct('+=') || this.atPunct('-=') || this.atPunct('*=') || this.atPunct('/=') ||
        this.atPunct('//=') || this.atPunct('%=') || this.atPunct('**=')) {
        const op = this.next().value;
        const value = this.parseExpr();
        if (expr.type !== 'Name' && expr.type !== 'Subscript') throw this.err('Invalid assignment target', t);
        this.endLine();
        this.leave();
        return { type: 'Assign', op, target: expr, value, line: t.line };
      }
      this.endLine();
      this.leave();
      return { type: 'ExprStmt', expr, line: t.line };
    } catch (e) { this.leave(); throw e; }
  }

  endLine() {
    if (this.at('newline')) { this.next(); return; }
    if (this.at('eof') || this.at('dedent')) return;
    if (this.atPunct(';')) { this.next(); return; }
    throw this.err(`Unexpected "${this.cur.value ?? this.cur.type}" after statement`);
  }

  parseExpr() { return this.parseOr(); }

  parseOr() {
    this.enter();
    try {
      let left = this.parseAnd();
      while (this.atKw('or')) { this.next(); const right = this.parseAnd(); left = { type: 'BoolOp', op: 'or', values: [left, right], line: left.line }; }
      this.leave(); return left;
    } catch (e) { this.leave(); throw e; }
  }
  parseAnd() {
    this.enter();
    try {
      let left = this.parseNot();
      while (this.atKw('and')) { this.next(); const right = this.parseNot(); left = { type: 'BoolOp', op: 'and', values: [left, right], line: left.line }; }
      this.leave(); return left;
    } catch (e) { this.leave(); throw e; }
  }
  parseNot() {
    if (this.atKw('not')) {
      const t = this.next();
      this.enter();
      const v = this.parseNot();
      this.leave();
      return { type: 'UnaryOp', op: 'not', operand: v, line: t.line };
    }
    return this.parseComparison();
  }
  parseComparison() {
    this.enter();
    try {
      let left = this.parseAdd();
      while (this.cur.type === 'punct' && ['<', '<=', '>', '>=', '==', '!='].includes(this.cur.value)) {
        const op = this.next();
        const right = this.parseAdd();
        left = { type: 'Compare', op: op.value, left, right, line: op.line };
      }
      this.leave(); return left;
    } catch (e) { this.leave(); throw e; }
  }
  parseAdd() {
    this.enter();
    try {
      let left = this.parseMul();
      while (this.cur.type === 'punct' && ['+', '-'].includes(this.cur.value)) {
        const op = this.next();
        left = { type: 'BinOp', op: op.value, left, right: this.parseMul(), line: op.line };
      }
      this.leave(); return left;
    } catch (e) { this.leave(); throw e; }
  }
  parseMul() {
    this.enter();
    try {
      let left = this.parseUnary();
      while (this.cur.type === 'punct' && ['*', '/', '//', '%', '**'].includes(this.cur.value)) {
        const op = this.next();
        left = { type: 'BinOp', op: op.value, left, right: this.parseUnary(), line: op.line };
      }
      this.leave(); return left;
    } catch (e) { this.leave(); throw e; }
  }
  parseUnary() {
    if (this.cur.type === 'punct' && ['-', '+', '~'].includes(this.cur.value)) {
      const op = this.next();
      this.enter();
      const v = this.parseUnary();
      this.leave();
      return { type: 'UnaryOp', op: op.value, operand: v, line: op.line };
    }
    return this.parsePostfix();
  }
  parsePostfix() {
    this.enter();
    try {
      let e = this.parsePrimary();
      for (; ;) {
        if (this.atPunct('(')) {
          this.next();
          const args = [];
          if (!this.atPunct(')')) { do { args.push(this.parseExpr()); } while (this.atPunct(',') && this.next()); }
          this.expect('punct', ')');
          e = { type: 'Call', func: e, args, line: e.line };
        } else if (this.atPunct('[')) {
          this.next();
          const idx = this.parseExpr();
          this.expect('punct', ']');
          e = { type: 'Subscript', value: e, slice: idx, line: e.line };
        } else break;
      }
      this.leave(); return e;
    } catch (e) { this.leave(); throw e; }
  }
  parsePrimary() {
    const t = this.cur;
    if (t.type === 'num') { this.next(); return { type: 'Num', value: t.value, line: t.line }; }
    if (t.type === 'str') { this.next(); return { type: 'Str', value: t.value, line: t.line }; }
    if (t.type === 'ident') { this.next(); return { type: 'Name', id: t.value, line: t.line }; }
    if (this.atKw('True')) { this.next(); return { type: 'Num', value: 1, line: t.line }; }
    if (this.atKw('False')) { this.next(); return { type: 'Num', value: 0, line: t.line }; }
    if (this.atKw('None')) { this.next(); return { type: 'Num', value: 0, line: t.line }; }
    if (this.atPunct('(')) {
      this.enter(); this.next();
      const e = this.parseExpr();
      this.expect('punct', ')');
      this.leave();
      return e;
    }
    if (this.atPunct('[')) {
      this.enter(); this.next();
      const elts = [];
      if (!this.atPunct(']')) { do { if (this.atPunct(']')) break; elts.push(this.parseExpr()); } while (this.atPunct(',') && this.next()); }
      this.expect('punct', ']');
      this.leave();
      return { type: 'List', elts, line: t.line };
    }
    throw this.err(`Unexpected token "${t.value ?? t.type}"`);
  }
}

class PyCodegen {
  constructor(diag) {
    this.diag = diag;
    this.code = []; this.lines = [];
    this.consts = []; this.constMap = new Map();
    this.funcs = []; this.funcMap = new Map();
    this.globals = []; this.globalMap = new Map();
    this.loopStack = [];
    this.scopes = [new Map()];
    this.fn = { nlocals: 0 };
  }
  constIndex(v) {
    const key = typeof v === 'string' ? 's:' + v : 'n:' + v;
    if (this.constMap.has(key)) return this.constMap.get(key);
    this.consts.push(v);
    const idx = this.consts.length - 1;
    this.constMap.set(key, idx);
    return idx;
  }
  emit(line, ...ops) { for (const op of ops) { this.code.push(op); this.lines.push(line); } return this.code.length - 1; }
  patch(pos, v) { this.code[pos] = v; }

  varSlot(name, line, declare = false) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = this.scopes[i].get(name);
      if (s !== undefined) return s;
    }
    if (declare || this.scopes.length === 1) {
      const slot = this.fn.nlocals++;
      this.scopes[this.scopes.length - 1].set(name, slot);
      return slot;
    }
    // implicit global
    if (!this.globalMap.has(name)) {
      const idx = this.globals.length;
      this.globals.push({ name, init: 0, line });
      this.globalMap.set(name, idx);
    }
    return { global: this.globalMap.get(name) };
  }

  compile(ast) {
    // module "$init" holds top-level code (function index 0)
    this.beginFn('$init', 0);

    // Reserve function slots FIRST so top-level code can call functions defined later.
    const defs = ast.body.filter(s => s.type === 'FunctionDef');
    for (const s of defs) {
      if (this.funcMap.has(s.name)) {
        this.diag.push({ severity: 'error', code: 'DUP_FUNC', line: s.line, col: 1, message: `Duplicate function "${s.name}"` });
        continue;
      }
      const index = this.funcs.length;
      this.funcs.push({ name: s.name, entry: 0, nlocals: s.params.length, nargs: s.params.length });
      this.funcMap.set(s.name, index);
    }

    for (const s of ast.body) this.genStmt(s);
    this.emit(0, OP.PUSH, this.constIndex(0), OP.RET);
    this.endFn();

    for (const s of defs) {
      if (this.funcMap.has(s.name)) this.genFunction(s);
    }

    return {
      consts: this.consts, globals: this.globals, funcs: this.funcs,
      code: this.code, lines: this.lines,
      initIdx: 0, setupIdx: -1, loopIdx: -1, mainIdx: this.funcMap.get('main') ?? -1,
      language: 'py'
    };
  }

  beginFn(name, nargs) {
    const index = this.funcs.length;
    this.funcs.push({ name, entry: this.code.length, nlocals: nargs, nargs });
    this.fn = this.funcs[index];
    this.scopes = [new Map()];
    return index;
  }
  endFn() {
    this.emit(0, OP.PUSH, this.constIndex(0), OP.RET);
    this.fn = { nlocals: 0 };
    this.scopes = [new Map()];
  }

  genFunction(s) {
    const index = this.funcMap.get(s.name);
    const fn = this.funcs[index];
    fn.entry = this.code.length;
    fn.nlocals = Math.max(fn.nlocals, s.params.length);
    this.fn = fn;
    this.scopes = [new Map()];
    s.params.forEach((p, i) => this.scopes[0].set(p.name, i));
    for (const st of s.body) this.genStmt(st);
    this.endFn();
  }

  genStmt(s) {
    switch (s.type) {
      case 'Pass': return;
      case 'ExprStmt': this.genExpr(s.expr); this.emit(s.line, OP.POP); return;
      case 'Assign': return this.genAssign(s);
      case 'Return': {
        if (s.value) this.genExpr(s.value);
        else this.emit(s.line, OP.PUSH, this.constIndex(0));
        this.emit(s.line, OP.RET);
        return;
      }
      case 'Break': {
        const lp = this.loopStack[this.loopStack.length - 1];
        if (!lp) { this.diag.push({ severity: 'error', code: 'BREAK_OUTSIDE', line: s.line, col: 1, message: '"break" outside a loop' }); return; }
        lp.breaks.push(this.emit(s.line, OP.JMP, -1));
        return;
      }
      case 'Continue': {
        const lp = this.loopStack[this.loopStack.length - 1];
        if (!lp) { this.diag.push({ severity: 'error', code: 'CONT_OUTSIDE', line: s.line, col: 1, message: '"continue" outside a loop' }); return; }
        lp.conts.push(this.emit(s.line, OP.JMP, -1));
        return;
      }
      case 'If': {
        this.genExpr(s.test);
        const jf = this.emit(s.line, OP.JMPF, -1);
        for (const st of s.body) this.genStmt(st);
        if (s.orelse.length) {
          const j = this.emit(s.line, OP.JMP, -1);
          this.patch(jf, this.code.length);
          for (const st of s.orelse) this.genStmt(st);
          this.patch(j, this.code.length);
        } else {
          this.patch(jf, this.code.length);
        }
        return;
      }
      case 'While': {
        const top = this.code.length;
        this.genExpr(s.test);
        const jf = this.emit(s.line, OP.JMPF, -1);
        this.loopStack.push({ breaks: [], conts: [] });
        for (const st of s.body) this.genStmt(st);
        this.emit(s.line, OP.JMP, top);
        this.patch(jf, this.code.length);
        const lp = this.loopStack.pop();
        for (const b of lp.breaks) this.patch(b, this.code.length);
        for (const c of lp.conts) this.patch(c, top);
        return;
      }
      case 'For': {
        // for x in range(a, b) / range(b) / range(a,b,step) / list
        const line = s.line;
        const it = s.iter;
        this.scopes.push(new Map());
        const targetSlot = this.varSlot(s.target, line, true);
        const idxSlot = this.fn.nlocals++;
        const seqSlot = this.fn.nlocals++;
        if (it.type === 'Call' && it.func.type === 'Name' && it.func.id === 'range') {
          const a = it.args.length >= 2 ? it.args[0] : { type: 'Num', value: 0, line };
          const b = it.args.length >= 2 ? it.args[1] : it.args[0];
          const step = it.args.length >= 3 ? it.args[2] : { type: 'Num', value: 1, line };
          this.genExpr(a); this.emit(line, OP.LSTORE, idxSlot, OP.POP);
          this.genExpr(b); this.emit(line, OP.LSTORE, seqSlot, OP.POP);
          const top = this.code.length;
          this.emit(line, OP.LLOAD, idxSlot);
          this.genExpr(step);
          this.emit(line, OP.PUSH, this.constIndex(0), OP.LT);
          // if step<0: cond = idx>end else idx<end
          const jfNeg = this.emit(line, OP.JMPF, -1);
          this.emit(line, OP.LLOAD, idxSlot, OP.LLOAD, seqSlot, OP.GT); // step<0 → idx>end
          const jCondEnd = this.emit(line, OP.JMP, -1);
          this.patch(jfNeg, this.code.length);
          this.emit(line, OP.LLOAD, idxSlot, OP.LLOAD, seqSlot, OP.LT);
          this.patch(jCondEnd, this.code.length);
          const jf = this.emit(line, OP.JMPF, -1);
          this.emit(line, OP.LLOAD, idxSlot, OP.LSTORE, targetSlot, OP.POP);
          this.loopStack.push({ breaks: [], conts: [] });
          for (const st of s.body) this.genStmt(st);
          const cont = this.code.length;
          for (const c of this.loopStack[this.loopStack.length - 1].conts.splice(0)) this.patch(c, cont);
          this.genExpr(step);
          this.emit(line, OP.LLOAD, idxSlot, OP.ADD, OP.LSTORE, idxSlot, OP.POP);
          this.emit(line, OP.JMP, top);
          this.patch(jf, this.code.length);
          const lp = this.loopStack.pop();
          for (const bb of lp.breaks) this.patch(bb, this.code.length);
          for (const c of lp.conts) this.patch(c, cont);
        } else {
          // for x in <list> — snapshot length
          this.genExpr(it); this.emit(line, OP.LSTORE, seqSlot, OP.POP);
          this.emit(line, OP.PUSH, this.constIndex(0), OP.LSTORE, idxSlot, OP.POP);
          const top = this.code.length;
          this.emit(line, OP.LLOAD, idxSlot);
          this.emit(line, OP.LLOAD, seqSlot, OP.CALLH, HOST_ID.len, 1);
          this.emit(line, OP.LT);
          const jf = this.emit(line, OP.JMPF, -1);
          this.emit(line, OP.LLOAD, seqSlot, OP.LLOAD, idxSlot, OP.ALOAD, OP.LSTORE, targetSlot, OP.POP);
          this.loopStack.push({ breaks: [], conts: [] });
          for (const st of s.body) this.genStmt(st);
          const cont = this.code.length;
          for (const c of this.loopStack[this.loopStack.length - 1].conts.splice(0)) this.patch(c, cont);
          this.emit(line, OP.LLOAD, idxSlot, OP.PUSH, this.constIndex(1), OP.ADD, OP.LSTORE, idxSlot, OP.POP);
          this.emit(line, OP.JMP, top);
          this.patch(jf, this.code.length);
          const lp = this.loopStack.pop();
          for (const bb of lp.breaks) this.patch(bb, this.code.length);
          for (const c of lp.conts) this.patch(c, cont);
        }
        this.scopes.pop();
        return;
      }
      case 'FunctionDef': return; // compiled in second pass
      default:
        this.diag.push({ severity: 'error', code: 'GEN', line: s.line || 0, col: 1, message: `Unsupported statement "${s.type}"` });
    }
  }

  genAssign(s) {
    const line = s.line;
    if (s.target.type === 'Name') {
      const slot = this.varSlot(s.target.id, line, true);
      if (s.op === '=') this.genExpr(s.value);
      else {
        this.genExpr(s.target);
        this.genExpr(s.value);
        const bin = { '+=': OP.ADD, '-=': OP.SUB, '*=': OP.MUL, '/=': OP.DIV, '%=': OP.MOD }[s.op];
        if (bin !== undefined) this.emit(line, bin);
        else if (s.op === '//=') { this.emit(line, OP.DIV); } // int div approx
        else if (s.op === '**=') { this.emit(line, OP.CALLH, HOST_ID.pow, 2); }
        else this.diag.push({ severity: 'error', code: 'GEN', line, col: 1, message: `Unsupported operator "${s.op}"` });
      }
      if (typeof slot === 'object' && slot.global !== undefined) this.emit(line, OP.GSTORE, slot.global, OP.POP);
      else this.emit(line, OP.LSTORE, slot, OP.POP);
      return;
    }
    if (s.target.type === 'Subscript') {
      this.genExpr(s.target.value);
      this.genExpr(s.target.slice);
      if (s.op === '=') this.genExpr(s.value);
      else {
        this.genExpr(s.target.value); this.genExpr(s.target.slice); this.emit(line, OP.ALOAD);
        this.genExpr(s.value);
        const bin = { '+=': OP.ADD, '-=': OP.SUB, '*=': OP.MUL, '/=': OP.DIV, '%=': OP.MOD }[s.op];
        if (bin !== undefined) this.emit(line, bin);
        else this.emit(line, OP.ADD);
      }
      this.emit(line, OP.ASTORE); // leaves assigned value → statement context pops it
      return;
    }
    this.diag.push({ severity: 'error', code: 'GEN', line, col: 1, message: 'Invalid assignment target' });
  }

  genExpr(e) {
    switch (e.type) {
      case 'Num': return this.emit(e.line, OP.PUSH, this.constIndex(e.value));
      case 'Str': return this.emit(e.line, OP.PUSH, this.constIndex(e.value));
      case 'Name': {
        const slot = this.varSlot(e.id, e.line, false);
        if (typeof slot === 'object' && slot.global !== undefined) return this.emit(e.line, OP.GLOAD, slot.global);
        return this.emit(e.line, OP.LLOAD, slot);
      }
      case 'List': {
        this.emit(e.line, OP.PUSH, this.constIndex(e.elts.length), OP.NEWARR);
        e.elts.forEach((el, k) => {
          this.emit(e.line, OP.DUP, OP.PUSH, this.constIndex(k));
          this.genExpr(el);
          this.emit(e.line, OP.ASTORE, OP.POP); // ASTORE leaves value; pop the per-element copy
        });
        return this.code.length;
      }
      case 'Subscript': this.genExpr(e.value); this.genExpr(e.slice); return this.emit(e.line, OP.ALOAD);
      case 'BinOp': {
        this.genExpr(e.left); this.genExpr(e.right);
        const map = { '+': OP.ADD, '-': OP.SUB, '*': OP.MUL, '/': OP.DIV, '%': OP.MOD };
        if (e.op === '//') return this.emit(e.line, OP.DIV);
        if (e.op === '**') return this.emit(e.line, OP.CALLH, HOST_ID.pow, 2);
        if (map[e.op] !== undefined) return this.emit(e.line, map[e.op]);
        this.diag.push({ severity: 'error', code: 'GEN', line: e.line, col: 1, message: `Unsupported operator "${e.op}"` });
        return this.emit(e.line, OP.PUSH, this.constIndex(0));
      }
      case 'UnaryOp': {
        this.genExpr(e.operand);
        if (e.op === 'not') return this.emit(e.line, OP.NOT);
        if (e.op === '-') return this.emit(e.line, OP.NEG);
        if (e.op === '~') return this.emit(e.line, OP.BNOT);
        return this.code.length; // '+'
      }
      case 'Compare': {
        this.genExpr(e.left); this.genExpr(e.right);
        const map = { '==': OP.EQ, '!=': OP.NE, '<': OP.LT, '<=': OP.LE, '>': OP.GT, '>=': OP.GE };
        return this.emit(e.line, map[e.op] ?? OP.EQ);
      }
      case 'BoolOp': {
        const isAnd = e.op === 'and';
        this.genExpr(e.values[0]);
        const j1 = this.emit(e.line, isAnd ? OP.JMPF : OP.JMPT, -1);
        this.genExpr(e.values[1]);
        const j2 = this.emit(e.line, isAnd ? OP.JMPF : OP.JMPT, -1);
        this.emit(e.line, OP.PUSH, this.constIndex(isAnd ? 1 : 0));
        const jEnd = this.emit(e.line, OP.JMP, -1);
        this.patch(j1, this.code.length); this.patch(j2, this.code.length);
        this.emit(e.line, OP.PUSH, this.constIndex(isAnd ? 0 : 1));
        this.patch(jEnd, this.code.length);
        return this.code.length;
      }
      case 'Call': return this.genCall(e);
      default:
        this.diag.push({ severity: 'error', code: 'GEN', line: e.line || 0, col: 1, message: `Unsupported expression "${e.type}"` });
        return this.emit(e.line || 0, OP.PUSH, this.constIndex(0));
    }
  }

  genCall(e) {
    const line = e.line;
    if (e.func.type !== 'Name') {
      this.diag.push({ severity: 'error', code: 'GEN', line, col: 1, message: 'Only direct calls are supported in PyLite' });
      return this.emit(line, OP.PUSH, this.constIndex(0));
    }
    const name = e.func.id;
    const BUILTINS = {
      print: HOST_ID.println, input: HOST_ID.input, len: HOST_ID.len,
      str: HOST_ID.str, chr: HOST_ID.chr, ord: HOST_ID.ord,
      int: HOST_ID.float_of, float: HOST_ID.float_of,
      abs: HOST_ID.abs, min: HOST_ID.min, max: HOST_ID.max,
      sin: HOST_ID.sin, cos: HOST_ID.cos, sqrt: HOST_ID.sqrt, pow: HOST_ID.pow,
      floor: HOST_ID.floor, ceil: HOST_ID.ceil, round: HOST_ID.round
    };
    if (BUILTINS[name] !== undefined) {
      for (const a of e.args) this.genExpr(a);
      return this.emit(line, OP.CALLH, BUILTINS[name], e.args.length);
    }
    if (this.funcMap.has(name)) {
      for (const a of e.args) this.genExpr(a);
      return this.emit(line, OP.CALL, this.funcMap.get(name), e.args.length);
    }
    // method call like lst.append(x)
    if (e.func.type === 'Name' && ['append'].includes(name)) {
      for (const a of e.args) this.genExpr(a);
      return this.emit(line, OP.CALLH, HOST_ID[name], e.args.length);
    }
    this.diag.push({ severity: 'error', code: 'UNDEF_FUNC', line, col: 1, message: `Unknown function "${name}()"`, fix: `Define "def ${name}(...):" or use a built-in` });
    for (const a of e.args) this.genExpr(a);
    for (let i = 0; i < e.args.length; i++) this.emit(line, OP.POP);
    return this.emit(line, OP.PUSH, this.constIndex(0));
  }
}

export function compilePython(source) {
  const diagnostics = [];
  const started = Date.now();
  let program = null;
  try {
    const toks = tokenize(source, 'py');
    const parser = new PyParser(toks, diagnostics);
    const ast = parser.parseProgram();
    const gen = new PyCodegen(diagnostics);
    program = gen.compile(ast);
  } catch (e) {
    if (e instanceof LexError || e instanceof CompileError) {
      diagnostics.push({ severity: 'error', code: e instanceof LexError ? 'LEX' : 'PARSE', line: e.line || 0, col: e.col || 0, message: e.message });
    } else {
      diagnostics.push({ severity: 'error', code: 'INTERNAL', line: 0, col: 0, message: `Internal compiler error: ${e.message}` });
      console.error('[compilePython] internal', e);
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
