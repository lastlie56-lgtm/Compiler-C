/* CoreForge CPA — starter templates. Every new file opens with a Hello World in the
 * user's chosen base language (requirement: friendly onboarding, skippable). */

export const LANGUAGES = [
  { id: 'arduino', label: 'Arduino (C++)', ext: 'ino', emoji: '💡' },
  { id: 'c', label: 'C', ext: 'c', emoji: '⚙️' },
  { id: 'py', label: 'Python', ext: 'py', emoji: '🐍' },
  { id: 'js', label: 'JavaScript', ext: 'js', emoji: '🌐' },
  { id: 'asm', label: 'Assembly', ext: 'asm', emoji: '🧬' },
  { id: 'html', label: 'HTML', ext: 'html', emoji: '🖼️' }
];

export const HELLO_WORLD = {
  arduino: `/*
 * ${''}Hello, world! — Arduino / C++ (CoreForge CPA)
 * This is your starting point. Press ▶ Compile to build it,
 * then open the Sim tab to watch the LED blink!
 */
int led = 13;

void setup() {
  pinMode(led, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello, world!");
}

void loop() {
  digitalWrite(led, HIGH);
  delay(500);
  digitalWrite(led, LOW);
  delay(500);
}
`,
  c: `/* Hello, world! — C (CoreForge CPA) */
#include <stdio.h>

int main(void) {
  printf("Hello, world!\\n");
  return 0;
}
`,
  py: `# Hello, world! — Python (CoreForge CPA)
print("Hello, world!")

name = "maker"
for i in range(3):
    print(f"Hi {name}, count {i}")
`,
  js: `// Hello, world! — JavaScript (CoreForge CPA)
console.log("Hello, world!");

const name = "maker";
for (let i = 0; i < 3; i++) {
  console.log(\`Hi \${name}, count \${i}\`);
}
`,
  asm: `; Hello, world! — Assembly (CoreForge CPA educational VM)
; Registers: R0..R7, memory via LD/ST
section .text
global start

start:
    mov r0, 72        ; 'H'
    mov r1, 105       ; 'i'
    halt
`,
  html: `<!DOCTYPE html>
<!-- Hello, world! — HTML (CoreForge CPA) -->
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Hello, world!</title>
  <style>
    body { font-family: sans-serif; display: grid; place-items: center; height: 100vh; margin: 0; }
  </style>
</head>
<body>
  <h1>Hello, world!</h1>
</body>
</html>
`
};

export function templateFor(lang) {
  return HELLO_WORLD[lang] ?? HELLO_WORLD.c;
}

export function suggestFilename(lang, existing = []) {
  const spec = LANGUAGES.find(l => l.id === lang) || LANGUAGES[1];
  const base = 'main';
  let name = `${base}.${spec.ext}`;
  let i = 2;
  while (existing.includes(name)) name = `${base}-${i++}.${spec.ext}`;
  return name;
}

/** Quick-append snippets used by the AI pal "insert recipe" action. */
export const SNIPPETS = {
  blink: 'int led = 13;\nvoid setup() { pinMode(led, OUTPUT); }\nvoid loop() {\n  digitalWrite(led, HIGH);\n  delay(500);\n  digitalWrite(led, LOW);\n  delay(500);\n}\n'
};
