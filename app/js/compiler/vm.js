/* CoreForge CPA — safe bytecode VM. Runs untrusted user code with hard limits:
 *  - step budget (no infinite loops can freeze the app)
 *  - call-stack depth limit (no recursion bombs)
 *  - array bounds checks, div-by-zero checks, alloc caps
 *  - delay() yields cooperatively so the UI/simulator keep animating
 * Every runtime error carries the source line that produced it. */

import { OP } from './c-compiler.js';

export const VM_LIMITS = {
  maxStepsPerRun: 40e6,
  maxCallDepth: 256,
  maxStack: 4096,
  maxAlloc: 1e6,
  maxOutput: 5000
};

export class VMError extends Error {
  constructor(message, line) { super(message); this.name = 'VMError'; this.line = line ?? 0; }
}

const truthy = (v) => !(v === 0 || v === false || v === null || v === undefined || Number.isNaN(v));

export class VM {
  /**
   * @param program  compiled program (see c-compiler.compileC / binfmt)
   * @param host     host bridge: { pinMode, digitalWrite, ..., print, now }
   * @param opts     { limits, clockOffset }
   */
  constructor(program, host = {}, opts = {}) {
    this.p = program;
    this.host = host;
    this.limits = { ...VM_LIMITS, ...(opts.limits || {}) };
    this.reset();
  }

  reset() {
    this.stack = [];
    this.frames = [];
    this.globals = new Array(this.p.globals.length).fill(0);
    // materialize global arrays from init markers ({__arr:size}) if present
    for (let i = 0; i < this.p.globals.length; i++) {
      const init = this.p.globals[i].init;
      if (init && typeof init === 'object' && init.__arr) {
        this.globals[i] = new Array(Math.min(init.__arr, this.limits.maxAlloc)).fill(0);
      } else {
        this.globals[i] = typeof init === 'number' ? init : 0;
      }
    }
    this.ip = 0;
    this.steps = 0;
    this.halted = true;
    this.output = [];
    this.waitUntil = 0;
    this.error = null;
    this.pendingInit = true;
    this.retValue = 0;
    this.builtins = new Map(); // python-level functions
    this.vars = this.globals;  // python compiler uses globals as module scope
    this.callDepth = 0;
    this.events = { onChange: null };
  }

  lineAt(ip) {
    return this.p.lines?.[ip] ?? 0;
  }

  push(v) {
    if (this.stack.length >= this.limits.maxStack) throw new VMError('Stack overflow (expression too complex)', this.lineAt(this.ip));
    this.stack.push(v);
  }

  pop() {
    if (!this.stack.length) throw new VMError('Stack underflow — corrupt bytecode', this.lineAt(this.ip));
    return this.stack.pop();
  }

  /** Run $init + a function by name with args; returns result value. Runs to completion. */
  callFunction(name, args = []) {
    const idx = this.p.funcs.findIndex(f => f.name === name);
    if (idx < 0) return undefined;
    if (this.pendingInit && this.p.initIdx !== undefined && this.p.initIdx >= 0) {
      this.pendingInit = false;
      this.#invoke(this.p.initIdx, []);
      const st = this.run(this.limits.maxStepsPerRun);
      // BUGFIX: init-phase errors were silently swallowed (returned undefined).
      // Failures here must surface like any other runtime error.
      if (st.status === 'error') throw new VMError(st.error, st.line);
    }
    this.#invoke(idx, args);
    const st = this.run(this.limits.maxStepsPerRun);
    if (st.status === 'error') throw new VMError(st.error, st.line);
    return this.retValue;
  }

  #invoke(fnIdx, args) {
    const fn = this.p.funcs[fnIdx];
    if (!fn) throw new VMError(`No function at index ${fnIdx}`, 0);
    if (this.callDepth >= this.limits.maxCallDepth) {
      throw new VMError(`Call stack overflow — recursion deeper than ${this.limits.maxCallDepth} frames`, this.lineAt(this.ip));
    }
    const locals = new Array(fn.nlocals).fill(0);
    for (let i = 0; i < fn.nargs; i++) locals[i] = i < args.length ? args[i] : 0;
    this.frames.push({ fnIdx, base: this.stack.length, retIp: this.ip, locals, fn });
    this.ip = fn.entry;
    this.callDepth = this.frames.length;
    this.halted = false;
  }

  /** Execute up to `budget` instructions (or until halt/yield/error). */
  run(budget = 1e6) {
    const code = this.p.code;
    const consts = this.p.consts;
    let steps = 0;
    try {
      while (steps < budget) {
        if (this.halted) return { status: 'halt', steps };
        if (this.waitUntil && this.#now() < this.waitUntil) {
          return { status: 'yield', waitUntil: this.waitUntil, steps };
        }
        this.waitUntil = 0;
        if (this.ip < 0 || this.ip >= code.length) {
          throw new VMError('Instruction pointer out of range — corrupt bytecode', 0);
        }
        const op = code[this.ip];
        const line = this.lineAt(this.ip);
        this.ip++;
        steps++;
        this.steps++;

        switch (op) {
          case OP.NOP: break;
          case OP.PUSH: this.push(consts[code[this.ip++]]); break;
          case OP.LLOAD: {
            const fr = this.frames[this.frames.length - 1];
            if (!fr) throw new VMError('No active frame', line);
            const slot = code[this.ip++];
            if (slot < 0 || slot >= fr.locals.length) throw new VMError('Local slot out of range — corrupt bytecode', line);
            this.push(fr.locals[slot]);
            break;
          }
          case OP.LSTORE: {
            const fr = this.frames[this.frames.length - 1];
            const slot = code[this.ip++];
            if (!fr || slot < 0 || slot >= fr.locals.length) throw new VMError('Local slot out of range', line);
            fr.locals[slot] = this.stack[this.stack.length - 1]; // peek-store (leaves value)
            break;
          }
          case OP.GLOAD: {
            const g = code[this.ip++];
            if (g < 0 || g >= this.globals.length) throw new VMError('Global slot out of range', line);
            this.push(this.globals[g]);
            break;
          }
          case OP.GSTORE: {
            const g = code[this.ip++];
            if (g < 0 || g >= this.globals.length) throw new VMError('Global slot out of range', line);
            this.globals[g] = this.stack[this.stack.length - 1];
            break;
          }
          case OP.ADD: { const b = this.pop(), a = this.pop(); this.push(a + b); break; }
          case OP.SUB: { const b = this.pop(), a = this.pop(); this.push(a - b); break; }
          case OP.MUL: { const b = this.pop(), a = this.pop(); this.push(a * b); break; }
          case OP.DIV: {
            const b = this.pop(), a = this.pop();
            if (b === 0) throw new VMError('Division by zero', line);
            // C semantics: integer division truncates toward zero when both are ints
            this.push((Number.isInteger(a) && Number.isInteger(b)) ? Math.trunc(a / b) : a / b);
            break;
          }
          case OP.MOD: {
            const b = this.pop(), a = this.pop();
            if (b === 0) throw new VMError('Modulo by zero', line);
            this.push(a % b);
            break;
          }
          case OP.NEG: this.push(-this.pop()); break;
          case OP.NOT: this.push(truthy(this.pop()) ? 0 : 1); break;
          case OP.BNOT: this.push(~this.pop()); break;
          case OP.EQ: { const b = this.pop(), a = this.pop(); this.push(a === b ? 1 : 0); break; }
          case OP.NE: { const b = this.pop(), a = this.pop(); this.push(a !== b ? 1 : 0); break; }
          case OP.LT: { const b = this.pop(), a = this.pop(); this.push(a < b ? 1 : 0); break; }
          case OP.LE: { const b = this.pop(), a = this.pop(); this.push(a <= b ? 1 : 0); break; }
          case OP.GT: { const b = this.pop(), a = this.pop(); this.push(a > b ? 1 : 0); break; }
          case OP.GE: { const b = this.pop(), a = this.pop(); this.push(a >= b ? 1 : 0); break; }
          case OP.JMP: this.ip = code[this.ip]; break;
          case OP.JMPF: { const target = code[this.ip++]; if (!truthy(this.pop())) this.ip = target; break; }
          case OP.JMPT: { const target = code[this.ip++]; if (truthy(this.pop())) this.ip = target; break; }
          case OP.CALL: {
            const fnIdx = code[this.ip++], argc = code[this.ip++];
            const args = [];
            for (let i = 0; i < argc; i++) args.unshift(this.pop());
            if (this.frames.length >= this.limits.maxCallDepth) {
              throw new VMError(`Stack overflow: recursion deeper than ${this.limits.maxCallDepth}`, line);
            }
            const fn = this.p.funcs[fnIdx];
            if (!fn) throw new VMError(`Call to unknown function #${fnIdx}`, line);
            const locals = new Array(fn.nlocals).fill(0);
            for (let i = 0; i < fn.nargs; i++) locals[i] = i < args.length ? args[i] : 0;
            this.frames.push({ fnIdx, retIp: this.ip, locals, fn });
            this.ip = fn.entry;
            break;
          }
          case OP.RET: {
            const v = this.pop();
            const fr = this.frames.pop();
            if (!fr) { this.halted = true; this.retValue = v; return { status: 'halt', steps }; }
            this.ip = fr.retIp;
            this.push(v);
            if (!this.frames.length) {
              this.halted = true;
              this.retValue = v;
              return { status: 'halt', steps };
            }
            break;
          }
          case OP.POP: this.pop(); break;
          case OP.DUP: this.push(this.stack[this.stack.length - 1]); break;
          case OP.ALOAD: {
            const idx = this.pop(), arr = this.pop();
            if (!Array.isArray(arr) && typeof arr !== 'string') throw new VMError('Indexing a non-array value', line);
            if (idx < 0 || idx >= arr.length) throw new VMError(`Index ${idx} out of bounds (length ${arr.length})`, line);
            this.push(arr[idx]);
            break;
          }
          case OP.ASTORE: {
            const v = this.pop(), idx = this.pop(), arr = this.pop();
            if (!Array.isArray(arr)) throw new VMError('Store into a non-array value', line);
            if (idx < 0 || idx >= arr.length) throw new VMError(`Index ${idx} out of bounds (length ${arr.length})`, line);
            arr[idx] = v;
            this.push(v); // assignment yields the assigned value (needed for expression contexts)
            break;
          }
          case OP.NEWARR: {
            const size = this.pop();
            if (!Number.isInteger(size) || size < 0 || size > this.limits.maxAlloc) {
              throw new VMError(`Invalid array size ${size} (max ${this.limits.maxAlloc})`, line);
            }
            this.push(new Array(size).fill(0));
            break;
          }
          case OP.BAND: { const b = this.pop(), a = this.pop(); this.push(a & b); break; }
          case OP.BOR: { const b = this.pop(), a = this.pop(); this.push(a | b); break; }
          case OP.BXOR: { const b = this.pop(), a = this.pop(); this.push(a ^ b); break; }
          case OP.SHL: { const b = this.pop(), a = this.pop(); this.push(a << b); break; }
          case OP.SHR: { const b = this.pop(), a = this.pop(); this.push(a >> b); break; }
          case OP.CALLH: {
            const hid = code[this.ip++], argc = code[this.ip++];
            const args = [];
            for (let i = 0; i < argc; i++) args.unshift(this.pop());
            const r = this.#hostCall(hid, args, line);
            if (r === VM.YIELD) return { status: 'yield', waitUntil: this.waitUntil, steps };
            this.push(r === undefined ? 0 : r);
            break;
          }
          default:
            throw new VMError(`Unknown opcode ${op} — corrupt bytecode`, line);
        }
      }
      return { status: 'limit', steps };
    } catch (e) {
      if (e instanceof VMError) {
        this.error = e;
        this.halted = true;
        return { status: 'error', error: e.message, line: e.line, steps };
      }
      this.halted = true;
      return { status: 'error', error: `Internal VM fault: ${e.message}`, line: this.lineAt(this.ip), steps };
    }
  }

  static YIELD = Symbol('yield');

  #now() { return typeof this.host.now === 'function' ? this.host.now() : Date.now(); }

  #hostCall(id, args, line) {
    const h = this.host;
    const num = (i, d = 0) => (typeof args[i] === 'number' ? args[i] : d);
    const fmt = (a) => a.map(v => (typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(2) : String(v))).join('');

    switch (id) {
      case 0: h.pinMode?.(num(0), num(1)); return 0;
      case 1: h.digitalWrite?.(num(0), num(1)); return 0;
      case 2: return h.digitalRead?.(num(0)) ?? 0;
      case 3: return h.analogRead?.(num(0)) ?? 0;
      case 4: h.analogWrite?.(num(0), num(1)); return 0;
      case 5: { // delay(ms) — cooperative yield
        const ms = Math.max(0, Math.min(num(0), 600000));
        this.waitUntil = this.#now() + ms;
        return VM.YIELD;
      }
      case 6: return this.#now() | 0;
      case 7: return Math.floor((this.#now() % 2147483647) * 1000);
      case 8: { // random(a?, b?)
        if (args.length >= 2) return Math.floor(Math.random() * (num(1) - num(0))) + num(0);
        if (args.length === 1) return Math.floor(Math.random() * num(0));
        return Math.random();
      }
      case 9: { const [v, a, b, c, d] = args.map(Number); return b === a ? c : (v - a) * (d - c) / (b - a) + c; }
      case 10: return Math.max(num(1), Math.min(num(2), num(0)));
      case 11: return Math.abs(num(0));
      case 12: return Math.min(...args.map(Number));
      case 13: return Math.max(...args.map(Number));
      case 14: return Math.sin(num(0));
      case 15: return Math.cos(num(0));
      case 16: return Math.tan(num(0));
      case 17: return Math.sqrt(num(0));
      case 18: return Math.pow(num(0), num(1));
      case 19: return Math.floor(num(0));
      case 20: return Math.ceil(num(0));
      case 21: return Math.round(num(0));
      case 22: h.tone?.(num(0), num(1), args.length > 2 ? num(2) : 0); return 0;
      case 23: h.noTone?.(num(0)); return 0;
      case 24: return h.pulseIn?.(num(0), num(1)) ?? 0;
      case 25: if (args.length) { /* deterministic seed accepted */ } return 0;
      case 26: { const s = fmt(args); this.#out(s + '\n'); h.print?.(s + '\n'); return 0; }
      case 27: { const s = fmt(args); this.#out(s); h.print?.(s); return 0; }
      case 28: return 0; // delayMicroseconds → treated as no-op-ish
      case 29: return h.eepromRead?.(num(0)) ?? 0;
      case 30: h.eepromWrite?.(num(0), num(1)); return 0;
      case 31: h.attachInterrupt?.(num(0), num(1)); return 0;
      case 32: h.detachInterrupt?.(num(0)); return 0;
      case 33: { // len(x)
        const x = args[0];
        return typeof x === 'string' || Array.isArray(x) ? x.length : 0;
      }
      case 34: { // append(arr, v)
        const arr = args[0];
        if (!Array.isArray(arr)) throw new VMError('append() expects a list', line);
        if (arr.length >= this.limits.maxAlloc) throw new VMError('List grew beyond allocation cap', line);
        arr.push(args[1]);
        return arr;
      }
      case 35: { // input(prompt) — offline stub
        const s = fmt(args); this.#out(s); return '';
      }
      case 36: return String.fromCharCode(num(0));
      case 37: return String(args[0] ?? '').charCodeAt(0) || 0;
      case 38: return String(args[0] ?? '');
      case 39: return Number(args[0]) || 0;
      case 98: return 0; // __serial_available / read stub
      case 99: return 0; // __serial_begin / nop
      default:
        throw new VMError(`Unknown host function #${id}`, line);
    }
  }

  #out(s) {
    this.output.push(s);
    if (this.output.length > this.limits.maxOutput) this.output.splice(0, this.output.length - this.limits.maxOutput);
    if (this.output.join('').length > 400000) this.output = [this.output.join('').slice(-200000)];
  }

  getOutput() { return this.output.join(''); }
  clearOutput() { this.output = []; }
}
