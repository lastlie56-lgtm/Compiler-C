/* CoreForge CPA — curriculum: language tutorials (skippable), feature guides,
 * courses, and project ideas. All offline. Written from scratch by the AI author. */

export const LANGUAGE_TUTORIALS = [
  {
    lang: 'arduino', label: 'Arduino / C++', emoji: '💡',
    blurb: 'The friendliest start: light up LEDs, read buttons, make things move.',
    lessons: [
      {
        id: 'ard-1', title: 'Your first sketch: Blink', minutes: 5,
        goal: 'Make the built-in LED blink — the "Hello, World!" of hardware.',
        content: 'Every Arduino program has two functions: setup() runs once at power-on, loop() runs forever after. pinMode() configures a pin, digitalWrite() writes HIGH (on) or LOW (off), delay() waits in milliseconds.',
        code: 'int led = 13;\n\nvoid setup() {\n  pinMode(led, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(led, HIGH);\n  delay(500);\n  digitalWrite(led, LOW);\n  delay(500);\n}',
        tip: 'Upload this to the Simulator and watch the LED toggle!'
      },
      {
        id: 'ard-2', title: 'Variables and types', minutes: 6,
        goal: 'Store values and understand int, float, char and bool.',
        content: 'Variables are named boxes for values. int holds whole numbers (-32768..32767 on classic boards), float holds decimals, char holds one character, bool holds true/false. Declare before use: "int count = 0;".',
        code: 'int count = 0;\nfloat voltage = 3.3;\nchar grade = \'A\';\nbool isOn = true;\n\nvoid setup() {\n  Serial.begin(9600);\n  Serial.println(count);\n  Serial.println(voltage);\n}\nvoid loop() {}',
        tip: 'Try changing values and re-compiling — the Diagnostics panel explains any mistakes.'
      },
      {
        id: 'ard-3', title: 'Buttons and if-else', minutes: 8,
        goal: 'Read a button and react to it.',
        content: 'digitalRead() returns HIGH or LOW. INPUT_PULLUP enables an internal resistor so a floating pin reads HIGH; wiring the button to GND makes it read LOW while pressed. if/else chooses between paths.',
        code: 'int btn = 2;\nint led = 13;\n\nvoid setup() {\n  pinMode(btn, INPUT_PULLUP);\n  pinMode(led, OUTPUT);\n}\n\nvoid loop() {\n  if (digitalRead(btn) == LOW) {\n    digitalWrite(led, HIGH);  // pressed\n  } else {\n    digitalWrite(led, LOW);\n  }\n}',
        tip: 'In the Simulator, place a Button component and wire it to pin 2.'
      },
      {
        id: 'ard-4', title: 'Loops: for and while', minutes: 7,
        goal: 'Repeat work without copy-paste.',
        content: 'for (init; condition; step) repeats a known number of times. while (condition) repeats until something changes. Both can contain break (exit now) and continue (skip to next round).',
        code: 'void setup() {\n  Serial.begin(9600);\n  for (int i = 0; i < 5; i++) {\n    Serial.println(i);\n  }\n  int n = 3;\n  while (n > 0) {\n    Serial.println(n);\n    n--;\n  }\n}\nvoid loop() {}',
        tip: 'Count carefully: i < 5 runs 5 times (0,1,2,3,4).'
      },
      {
        id: 'ard-5', title: 'Functions: build your own blocks', minutes: 8,
        goal: 'Package logic into reusable functions.',
        content: 'A function has a return type, a name, parameters and a body. Use them to name your ideas: blinkOnce(), readTemperature(). Functions make code readable and testable.',
        code: 'void blinkOnce(int pin, int ms) {\n  digitalWrite(pin, HIGH);\n  delay(ms);\n  digitalWrite(pin, LOW);\n  delay(ms);\n}\n\nvoid setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  blinkOnce(13, 200);\n}',
        tip: 'Rule of thumb: if a function is longer than a screen, split it.'
      },
      {
        id: 'ard-6', title: 'Analog signals and PWM', minutes: 8,
        goal: 'Read potentiometers, dim LEDs.',
        content: 'analogRead(A0) returns 0..1023 from the ADC. analogWrite(pin, 0..255) produces PWM — a fast square wave whose duty cycle fakes an analog voltage. This is how LED fading and motor speed control work.',
        code: 'void setup() {\n  pinMode(9, OUTPUT);\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  int value = analogRead(A0);\n  int brightness = value / 4;   // 0..255\n  analogWrite(9, brightness);\n  Serial.println(brightness);\n  delay(20);\n}',
        tip: 'In the Simulator, drag a Potentiometer onto A0 and turn it while running.'
      }
    ]
  },
  {
    lang: 'c', label: 'C', emoji: '⚙️',
    blurb: 'The language inside almost every chip. Learn it once, use it everywhere.',
    lessons: [
      {
        id: 'c-1', title: 'Hello, C: main() and printf', minutes: 5,
        goal: 'Write and run your first C program.',
        content: 'C programs start at main(). printf() prints text; \\n starts a new line. Statements end with semicolons. Comments use // or /* */.',
        code: '#include <stdio.h>\n\nint main(void) {\n  printf("Hello, world!\\n");\n  return 0;\n}',
        tip: 'Compile with the ▶ button — errors show exact line numbers.'
      },
      {
        id: 'c-2', title: 'Variables, types and math', minutes: 7,
        goal: 'Understand int, float, char and operators.',
        content: 'int for whole numbers, float/double for decimals, char for characters. Arithmetic: + - * / %. Integer division truncates: 7/2 is 3. Watch out: / by zero crashes — the app catches it and tells you the line.',
        code: 'int main() {\n  int a = 7;\n  int b = 2;\n  printf("%d\\n", a / b);   // 3\n  printf("%d\\n", a % b);   // 1\n  float f = 7.0 / 2.0;\n  printf("%f\\n", f);       // 3.50\n  return 0;\n}',
        tip: '%d prints integers, %f prints floats, %s prints text.'
      },
      {
        id: 'c-3', title: 'Conditions and comparisons', minutes: 6,
        goal: 'Make decisions with if / else and boolean logic.',
        content: 'Comparisons return 1 (true) or 0 (false): == != < > <= >=. Combine with && (and), || (or), ! (not). A classic bug: = assigns, == compares.',
        code: 'int main() {\n  int temp = 30;\n  if (temp > 25 && temp < 40) {\n    printf("warm\\n");\n  } else if (temp >= 40) {\n    printf("hot!\\n");\n  } else {\n    printf("fine\\n");\n  }\n  return 0;\n}',
        tip: 'The linter warns when "=" appears inside an if condition.'
      },
      {
        id: 'c-4', title: 'Loops and arrays', minutes: 9,
        goal: 'Store lists and repeat work.',
        content: 'An array holds many values: int vals[5]; indexes run 0..4. for loops pair perfectly with arrays. Accessing out of bounds is undefined behavior in C — this app catches it at runtime and shows the line.',
        code: 'int main() {\n  int vals[5] = {2, 4, 6, 8, 10};\n  int sum = 0;\n  for (int i = 0; i < 5; i++) {\n    sum += vals[i];\n  }\n  printf("%d\\n", sum); // 30\n  return 0;\n}',
        tip: 'vals[5] is OUT of bounds — the fifth element is vals[4].'
      },
      {
        id: 'c-5', title: 'Functions and scope', minutes: 8,
        goal: 'Split code into functions with parameters and return values.',
        content: 'Declare the return type, name and parameters. Variables inside a function are local (they disappear after return). Keep functions small — one job each.',
        code: 'int max_of_three(int a, int b, int c) {\n  int m = a;\n  if (b > m) m = b;\n  if (c > m) m = c;\n  return m;\n}\n\nint main() {\n  printf("%d\\n", max_of_three(3, 9, 5)); // 9\n  return 0;\n}',
        tip: 'Try writing min_of_three as practice.'
      },
      {
        id: 'c-6', title: 'Pointers: the power tool', minutes: 10,
        goal: 'Understand what pointers really are.',
        content: 'A pointer stores an address: int *p = &x; reads "p points to x". *p reads/writes the value at that address. Arrays are closely related: arr is a pointer to the first element. Pointers enable fast, memory-efficient code — and the most famous bugs.',
        code: 'void addOne(int *p) {\n  *p = *p + 1;\n}\n\nint main() {\n  int x = 41;\n  addOne(&x);\n  printf("%d\\n", x); // 42\n  return 0;\n}',
        tip: 'CoreForge\'s simulator runs a safe subset — bounds are checked for you while learning.'
      }
    ]
  },
  {
    lang: 'py', label: 'Python', emoji: '🐍',
    blurb: 'Readable, forgiving, everywhere. Great for scripts and MicroPython.',
    lessons: [
      {
        id: 'py-1', title: 'Hello, Python', minutes: 4,
        goal: 'Run your first Python program.',
        content: 'Indentation defines blocks (4 spaces). print() shows text. Comments start with #. No semicolons needed.',
        code: 'print("Hello, world!")\n\nname = "maker"\nprint("Hi,", name)',
        tip: 'If you mix tabs and spaces, the linter will tell you the exact line.'
      },
      {
        id: 'py-2', title: 'Variables and math', minutes: 5,
        goal: 'Numbers, strings and f-strings.',
        content: 'Python types are dynamic: x = 5 makes x an int. Strings can be formatted: f"score: {x}". Integer division is //, remainder is %, power is **.',
        code: 'x = 7\ny = 2\nprint(x // y)   # 3\nprint(x % y)    # 1\nprint(x ** y)   # 49\nprint(f"{x} divided by {y} is {x / y:.2f}")',
        tip: 'Try print(type(x)) to inspect types.'
      },
      {
        id: 'py-3', title: 'if / elif / else', minutes: 5,
        goal: 'Make decisions cleanly.',
        content: 'Python uses elif (not "else if"). Conditions can use and / or / not. Remember the colon at the end of the header.',
        code: 'temp = 30\nif temp > 25 and temp < 40:\n    print("warm")\nelif temp >= 40:\n    print("hot!")\nelse:\n    print("fine")',
        tip: 'Forgetting the ":" is the #1 beginner error — the linter highlights it.'
      },
      {
        id: 'py-4', title: 'Lists and loops', minutes: 7,
        goal: 'Work with collections.',
        content: 'Lists hold many values: nums = [1, 2, 3]. Index from 0. for x in list: iterates. range(n) generates 0..n-1. len() counts.',
        code: 'nums = [3, 1, 4, 1, 5]\ntotal = 0\nfor n in nums:\n    total += n\nprint(total, len(nums))\n\nfor i in range(3):\n    print(i)',
        tip: 'nums[-1] is the last element — a beloved Python trick.'
      },
      {
        id: 'py-5', title: 'Functions with def', minutes: 6,
        goal: 'Package logic with def and return.',
        content: 'def name(params): defines a function. return sends a value back. Without return, a function gives back None.',
        code: 'def add(a, b):\n    return a + b\n\ndef greet(name="world"):\n    print(f"Hello, {name}!")\n\ngreet("maker")\nprint(add(2, 40))',
        tip: 'Default parameter values make functions flexible.'
      },
      {
        id: 'py-6', title: 'MicroPython on hardware', minutes: 8,
        goal: 'Use Python to blink LEDs on real boards.',
        content: 'MicroPython runs Python on microcontrollers. The machine module controls pins: Pin(13, Pin.OUT), pin.value(1). This app\'s simulator understands the same style, so your code transfers to real boards.',
        code: 'from machine import Pin\nimport time\n\nled = Pin(13, Pin.OUT)\nwhile True:\n    led.value(1)\n    time.sleep(0.5)\n    led.value(0)\n    time.sleep(0.5)',
        tip: 'The offline translator can port this to Arduino C for you.'
      }
    ]
  },
  {
    lang: 'js', label: 'JavaScript', emoji: '🌐',
    blurb: 'The language of the web — and of many maker tools.',
    lessons: [
      {
        id: 'js-1', title: 'Hello, JavaScript', minutes: 4,
        goal: 'Run JS and print to the console.',
        content: 'console.log() prints. let declares a variable that can change, const one that cannot. Statements usually end with ;.',
        code: 'console.log("Hello, world!");\nconst name = "maker";\nlet score = 0;\nscore += 10;\nconsole.log(name, score);',
        tip: 'const is the default choice — reach for let only when reassigning.'
      },
      {
        id: 'js-2', title: 'Types and operators', minutes: 6,
        goal: 'Numbers, strings, booleans and type quirks.',
        content: 'JS has 7 basic types. "5" + 3 is "53" (string concat!) but "5" - 3 is 2. Use === (strict equality) instead of == to avoid surprises.',
        code: 'console.log("5" + 3);   // "53"\nconsole.log("5" - 3);   // 2\nconsole.log(5 === 5);   // true\nconsole.log("5" === 5); // false\nconsole.log(typeof 42); // "number"',
        tip: 'This app\'s linter flags == where === was probably meant.'
      },
      {
        id: 'js-3', title: 'Conditions and functions', minutes: 7,
        goal: 'Branch and package logic.',
        content: 'if/else if/else works like C. Functions can be declared or written as arrows: (a, b) => a + b.',
        code: 'function maxOfThree(a, b, c) {\n  let m = a;\n  if (b > m) m = b;\n  if (c > m) m = c;\n  return m;\n}\n\nconst double = (x) => x * 2;\n\nconsole.log(maxOfThree(3, 9, 5));\nconsole.log(double(21));',
        tip: 'Arrow functions are perfect for short one-liners.'
      },
      {
        id: 'js-4', title: 'Arrays and loops', minutes: 7,
        goal: 'Process lists of data.',
        content: 'const nums = [1,2,3]. for...of iterates values, forEach runs a function per item, map/filter transform lists.',
        code: 'const nums = [1, 2, 3, 4];\nlet sum = 0;\nfor (const n of nums) sum += n;\nconsole.log(sum);\n\nconst doubled = nums.map((n) => n * 2);\nconst big = nums.filter((n) => n > 2);\nconsole.log(doubled, big);',
        tip: 'map and filter avoid manual index bookkeeping.'
      },
      {
        id: 'js-5', title: 'Objects', minutes: 7,
        goal: 'Group data with key-value pairs.',
        content: 'Objects hold named properties: {name: "led", pin: 13}. Access with dot or bracket notation. Objects are the building blocks of bigger programs.',
        code: 'const led = { name: "led", pin: 13, on: false };\nconsole.log(led.name, led.pin);\nled.on = true;\nconsole.log(led["on"]);',
        tip: 'JSON is just objects/arrays as text — used by APIs everywhere.'
      },
      {
        id: 'js-6', title: 'JS for makers: Firmata & web tools', minutes: 6,
        goal: 'Know where JS fits in hardware projects.',
        content: 'JavaScript runs maker dashboards, tools like Johnny-Five (robots via Firmata), and build systems like PlatformIO\'s ecosystem. Translating your Arduino C into JS helps when building web control panels for your projects.',
        code: '// A tiny web-style controller sketch\nfunction handleCommand(cmd, state) {\n  if (cmd === "led_on") {\n    state.led = true;\n  } else if (cmd === "led_off") {\n    state.led = false;\n  }\n  return state;\n}\n\nconst state = handleCommand("led_on", { led: false });\nconsole.log(state);',
        tip: 'Use the Translator tab to port this back to C for a real board.'
      }
    ]
  }
];

export const FEATURE_GUIDES = [
  { id: 'g-editor', feature: 'Code Editor', icon: '📝', steps: ['Create a file with the + button — every new file starts with a Hello World in your chosen base language.', 'Write code with live syntax highlighting and line numbers.', 'Press Ctrl+F to search, Ctrl+H to search & replace.', 'Diagnostics show problems with exact line numbers — tap one to jump there.'] },
  { id: 'g-compile', feature: 'Compiler & .bin output', icon: '⚙️', steps: ['Hit ▶ Compile — the app checks, analyzes and builds your code offline.', 'Errors are highlighted: line, reason, and a suggested fix.', 'A successful build produces a .bin image you can export or flash.', 'Compile Tests tab stress-tests your code and reports health.'] },
  { id: 'g-sim', feature: 'Circuit Simulator', icon: '🔌', steps: ['Open Sim, drag components (LED, resistor, button, sensor...) onto the board.', 'Wire pins by tapping a component pin, then the MCU pin.', 'Press Run to execute your code against the virtual circuit.', 'Click components while running to interact (press buttons, turn pots).'] },
  { id: 'g-flash', feature: 'Flasher (OTG / WebUSB)', icon: '📦', steps: ['Connect a board via USB (OTG adapter on phones) or Web Bluetooth.', 'The Flasher detects the port and shows device info.', 'Load your compiled .bin or any firmware file.', 'Flash with progress + verification. If something fails, the error tells you exactly what and where.'] },
  { id: 'g-translate', feature: 'Code Translator', icon: '🌍', steps: ['Paste code or use the open file, pick source and target language.', 'Get a draft translation with notes about what changed.', 'Copy the result or open it as a new file to keep editing.', 'Remember: translations are drafts — review before trusting.'] },
  { id: 'g-files', feature: 'File Manager & archives', icon: '🗂️', steps: ['Import projects as .zip — contents are extracted and categorized automatically.', 'Every file opens in the editor, ready to modify.', 'Export your work as a project archive any time.', 'Suspicious archives (zip bombs, executables) are blocked with a clear explanation.'] },
  { id: 'g-ai', feature: 'Offline AI pal (Chip)', icon: '🤖', steps: ['Ask Chip to "analyze" your code for a health report.', 'Ask "fix" for prioritized repair suggestions.', 'Ask "what is PWM?" for the embedded glossary.', 'Chip runs 100% offline — nothing leaves your device.'] },
  { id: 'g-learn', feature: 'Learn section', icon: '🎓', steps: ['Pick your base language and follow the tutorial track.', 'Every lesson has example code you can open in the editor instantly.', 'Skip anything you already know — progress is saved.', 'Try the project ideas when you want a challenge.'] },
  { id: 'g-music', feature: 'Music player', icon: '🎵', steps: ['Import your own audio files (you keep all the rights — we host nothing).', 'Build a playlist, shuffle or repeat while you code.', 'Playback continues while you work in other tabs.', 'The app never alters or re-encodes your audio.'] },
  { id: 'g-community', feature: 'Community board', icon: '👥', steps: ['Chat, share code and help each other.', 'Files are scanned before they appear (malware, zip bombs, prohibited content).', 'Flag anything suspicious — the moderation queue keeps the board clean.', 'Owner tools include a global shutdown switch with a mandatory reason.'] },
  { id: 'g-updates', feature: 'Wireless updates', icon: '🔄', steps: ['Updates arrive with cryptographic signatures — fakes are rejected automatically.', 'Read the changelog, tap Update, and the app swaps versions with rollback support.', 'You can also side-load verified bundles fully offline.', 'Every update restates the license and legal notices.'] },
  { id: 'g-settings', feature: 'Customization', icon: '🎨', steps: ['Settings → Display: themes, accent colors, density, font sizes.', 'Toggle feature tutorials on/off per feature.', 'Reposition the Navigator bar to top/bottom.', 'Everything persists locally, instantly.'] }
];

export const COURSES = [
  {
    id: 'course-embedded-101', title: 'Embedded Systems 101', level: 'Beginner', hours: 8,
    modules: ['Electricity basics for coders', 'Digital I/O', 'Analog signals & PWM', 'Serial communication', 'Timers and interrupts', 'Final project: reaction-time game']
  },
  {
    id: 'course-c-structures', title: 'C Beyond the Basics', level: 'Intermediate', hours: 10,
    modules: ['Pointers deep-dive', 'Memory layout', 'Structs and unions', 'Bit manipulation', 'Fixed-size arrays & buffers', 'Final project: data logger']
  },
  {
    id: 'course-iot', title: 'From Sensor to Cloud (optional)', level: 'Intermediate', hours: 12,
    modules: ['Sensor interfacing', 'WiFi & MQTT concepts', 'Designing for offline-first', 'Security basics: signing & hashing', 'Power management', 'Final project: plant monitor']
  },
  {
    id: 'course-python-hardware', title: 'Python for Hardware', level: 'Beginner', hours: 7,
    modules: ['Python refresher', 'MicroPython pins', 'Timers and sleeps', 'Talking I²C/SPI', 'Data formatting', 'Final project: weather station']
  }
];

export const PROJECT_IDEAS = [
  { title: 'LED Cube visualizer', difficulty: 'Medium', needs: 'LEDs, resistors, patience', desc: 'Drive a 4×4×4 LED cube with animations.' },
  { title: 'Reaction-time tester', difficulty: 'Easy', needs: 'Button, LED, buzzer', desc: 'Measure how fast you can press a button after a random delay.' },
  { title: 'Digital thermometer', difficulty: 'Easy', needs: 'Temperature sensor', desc: 'Read a sensor, print to serial, warn on thresholds.' },
  { title: 'Simon memory game', difficulty: 'Medium', needs: '4 buttons, 4 LEDs, buzzer', desc: 'The classic memory game on your desk.' },
  { title: 'Line-following robot', difficulty: 'Hard', needs: 'IR sensors, motors, chassis', desc: 'PID-lite control to follow a black line.' },
  { title: 'Plant watering monitor', difficulty: 'Medium', needs: 'Soil moisture sensor, pump', desc: 'Automate watering and log moisture over time.' },
  { title: 'Ultrasonic rangefinder', difficulty: 'Easy', needs: 'HC-SR04 sensor', desc: 'Measure distance and show it as a bar graph on LEDs.' },
  { title: 'Mini oscilloscope', difficulty: 'Hard', needs: 'Analog input, display', desc: 'Sample a signal and draw its waveform.' },
  { title: 'Keypad door lock', difficulty: 'Medium', needs: 'Keypad, servo', desc: 'Code-actuated lock with wrong-code alarm.' },
  { title: 'Weather station', difficulty: 'Medium', needs: 'BME280 sensor', desc: 'Temperature, humidity, pressure with history.' },
  { title: 'Digital dice', difficulty: 'Easy', needs: 'Button, 7-segment or LEDs', desc: 'Fair random rolls with a physical shake.' },
  { title: 'Noise-activated LED', difficulty: 'Easy', needs: 'Microphone module', desc: 'Sound-reactive lighting for your room.' }
];
