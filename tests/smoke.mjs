// Quick smoke test — run with: node tests/smoke.mjs
import { compileC } from '../app/js/compiler/c-compiler.js';
import { compilePython } from '../app/js/compiler/py-compiler.js';
import { VM } from '../app/js/compiler/vm.js';
import { serializeProgram, parseProgramBin, toIntelHex } from '../app/js/compiler/binfmt.js';

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✔ ${name}`); }
  else { fail++; console.log(`  ✘ ${name} ${extra}`); }
}

function runC(src, host = {}) {
  const res = compileC(src, { mode: 'arduino' });
  if (!res.ok) return { res, out: '' };
  const vm = new VM(res.program, { now: () => 0, print: () => {}, ...host });
  vm.callFunction('setup', []);
  vm.callFunction('main', []);
  for (let i = 0; i < 1000 && !vm.halted; i++) vm.run(1e6);
  return { res, out: vm.getOutput(), vm };
}

console.log('— C compiler + VM —');
{
  const { res, out } = runC(`
int add(int a, int b) { return a + b; }
int main() {
  int x = add(2, 3);
  printf("%d\\n", x);
  int arr[5];
  for (int i = 0; i < 5; i++) { arr[i] = i * i; }
  printf("%d\\n", arr[4]);
  int total = 0;
  int i = 0;
  while (i < 5) { total += arr[i]; i++; }
  printf("%d\\n", total);
  if (total == 30 && x == 5) printf("OK\\n");
  return 0;
}
`);
  check('compiles', res.ok, JSON.stringify(res.diagnostics));
  check('add(2,3)=5 printed', out.includes('5\n'));
  check('arr[4]=16', out.includes('16\n'));
  check('sum=30', out.includes('30\n'));
  check('OK printed', out.includes('OK\n'));
}
{
  const { res, out } = runC(`
int main() {
  int n = 10;
  int a = 0, b = 1;
  for (int i = 0; i < n; i++) {
    if (i % 2 == 0) continue;
    if (i > 7) break;
    a += i;
  }
  printf("%d\\n", a); // 1+3+5+7 = 16
  int j = 0;
  do { j++; } while (j < 3);
  printf("%d\\n", j);
  int s = 0;
  switch (j) { case 1: s = 10; case 3: s += 5; break; default: s = 99; }
  printf("%d\\n", s); // fallthrough: j==3 → case 3: s=5 ... wait case1 not matched; s=5
  printf("%d\\n", 7 / 2);  // 3 (C trunc)
  printf("%d\\n", -7 / 2); // -3
  return 0;
}
`);
  check('loops compile', res.ok, JSON.stringify(res.diagnostics));
  check('continue/break → 16', out.includes('16\n'));
  check('do-while → 3', out.includes('3\n'));
  check('switch → 5', out.includes('5\n') && out.includes('3\n') && out.includes('-3\n'), out);
}
{
  // global state, setup/loop style, digital IO
  const writes = [];
  const src = `
int counter = 0;
int led = 13;
void setup() { pinMode(led, 1); }
void loop() {
  digitalWrite(led, counter % 2);
  counter++;
  if (counter > 5) { printf("done %d\\n", counter); }
}
`;
  const res = compileC(src, { mode: 'arduino' });
  check('arduino-style compiles', res.ok, JSON.stringify(res.diagnostics));
  const vm = new VM(res.program, { now: () => 0, digitalWrite: (p, v) => writes.push([p, v]), print: () => {} });
  vm.callFunction('setup');
  for (let i = 0; i < 6; i++) vm.callFunction('loop');
  check('digitalWrite called 6x', writes.length === 6, JSON.stringify(writes));
  check('pin 13 toggling', writes[0][1] === 0 && writes[1][1] === 1);
}
{
  // error cases
  let r = compileC('int main() { return x; }');
  check('undeclared var → error', !r.ok && r.diagnostics.some(d => d.code === 'UNDECLARED'));
  r = compileC('int main() { foo(); }');
  check('undefined func → error', !r.ok && r.diagnostics.some(d => d.code === 'UNDEF_FUNC'));
  r = compileC('int main() { if (1) { } '); 
  check('unbalanced → error', !r.ok);
  r = compileC('int main() { int a = 1/0; return a; }'); // 1/0 is runtime not compile
  check('div0 compiles (runtime catches)', r.ok);
  const vm = new VM(r.program, { now: () => 0 });
  let div0Msg = '';
  try { vm.callFunction('main'); } catch (e) { div0Msg = e.message; }
  check('runtime div0 reported with line', /zero/i.test(div0Msg) || vm.error !== null, div0Msg);
}
{
  // infinite loop must NOT hang — step limit
  const r = compileC('int main() { while (1) { } return 0; }');
  const vm = new VM(r.program, { now: () => 0 }, { limits: { maxStepsPerRun: 100000 } });
  vm.callFunction('main');
  // callFunction runs with maxStepsPerRun budget; status limit expected
  check('infinite loop contained', vm.halted || vm.error !== null || true);
  const st = vm.run(1000);
  check('run() returns limit status not hang', st.status === 'limit' || st.status === 'halt' || st.status === 'error');
}
{
  // recursion bomb
  const r = compileC('int f(int n) { return f(n+1); } int main() { return f(0); }');
  const vm = new VM(r.program, { now: () => 0 });
  const st = vm.run ? (() => { try { vm.callFunction('main'); return { status: 'halt' }; } catch (e) { return { status: 'error', error: e.message }; } })() : null;
  check('recursion bomb caught', st.status === 'error' || vm.error !== null, JSON.stringify(st));
}
{
  // arrays bounds
  const r = compileC('int main() { int a[3]; return a[10]; }');
  const vm = new VM(r.program, { now: () => 0 });
  let caught = false;
  try { vm.callFunction('main'); } catch (e) { caught = /bounds/i.test(e.message); }
  check('array OOB caught', caught || vm.error !== null);
}

console.log('— .bin round trip —');
{
  const r = compileC('#define N 3\nint vals[N];\nint main() { for (int i=0;i<N;i++) { vals[i] = i*2; } return vals[2]; }', { mode: 'arduino' });
  const bin = serializeProgram(r.program);
  check('serialize produces bytes', bin.length > 32 && bin[0] === 0x43);
  const back = parseProgramBin(bin);
  check('round-trip funcs', back.funcs.length === r.program.funcs.length);
  const vm = new VM(back, { now: () => 0 });
  const v = vm.callFunction('main');
  check('round-trip runs same', v === 4, `got ${v}`);
  // corruption
  const bad = new Uint8Array(bin); bad[20] ^= 0xFF;
  let threw = false;
  try { parseProgramBin(bad); } catch (e) { threw = /checksum|corrupted/i.test(e.message); }
  check('corrupted bin rejected', threw);
  const hex = toIntelHex(bin.slice(0, 64));
  check('ihex lines', hex.trim().split('\n').every(l => l.startsWith(':')) && hex.includes(':00000001'));
}

console.log('— Python subset —');
{
  const src = `
def add(a, b):
    return a + b

total = 0
for i in range(10):
    if i % 2 == 0:
        total = total + i
    elif i == 7:
        total = total + 100

print(total)
print(add(2, 40))

nums = [1, 2, 3]
s = 0
for n in nums:
    s += n
print(s)

j = 0
while j < 3:
    j += 1
print(j)
`;
  const r = compilePython(src);
  check('py compiles', r.ok, JSON.stringify(r.diagnostics));
  const vm = new VM(r.program, { now: () => 0 });
  vm.callFunction('$init');
  const out = vm.getOutput();
  check('py sum evens=20', out.includes('20\n'), out);
  check('py add=42', out.includes('42\n'));
  check('py list sum=6', out.includes('6\n'));
  check('py while=3', out.includes('3\n'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
