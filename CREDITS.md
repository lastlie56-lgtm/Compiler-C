# Credits & Attributions

**CoreForge CPA was created by an AI assistant.** No human claims authorship of the
code or design; the repository owner publishes and maintains it. If you use or share
this project, please keep this disclosure.

Every feature of CoreForge CPA stands on the shoulders of tools and projects we admire.
Full credit where it is due:

## 💡 Feature inspirations (with thanks)

| CoreForge feature | Inspired by / modeled on | Their credit |
|---|---|---|
| Multi-tab code editor, search/replace, snippets, file tree | **Visual Studio Code** | © Microsoft — editor UX paradigms |
| Virtual breadboard circuit simulation | **Autodesk Tinkercad Circuits** | © Autodesk — visual circuit-sim concept |
| In-browser microcontroller workflow | **Wokwi** | © Wokwi Holdings — sim-in-the-browser idea |
| Compile toolchains, sketch layout (setup/loop) | **Arduino IDE** + **PlatformIO** | Arduino SA / PlatformIO OSS — toolchain UX |
| Serial flashing pipelines & device protocols | **esptool.py**, **avrdude** | Espressif / AVRDUDE developers |
| Python-on-microcontroller ("PyLite") | **MicroPython** | © Damien P. George & contributors |
| JavaScript hardware control | **Johnny-Five** | © Bocoup & Johnny-Five contributors |
| Gamified learning & streaks | **Duolingo** | © Duolingo Inc. — gamification pattern |
| Structured offline courses | **Khan Academy** | © Khan Academy — curriculum structure |
| Pair-programming / collaborative fixing | **VS Code Live Share** | © Microsoft — collaboration concept |
| Music player layout | **Winamp** (spiritual) | © Nullsoft — the player that raised us |
| Security hardening checklist | **OWASP Mobile Top 10** | © OWASP Foundation |
| Web platform docs & APIs | **MDN Web Docs** (Mozilla), **Chromium** | © Mozilla / Google — platform docs |

## 📦 Bundled third-party code

| Component | Version | License | Use |
|---|---|---|---|
| **fflate** (10KB zip engine) | 0.8.2 | MIT | Zip import/export in Files tab |
| Web Crypto API | platform | — | SHA-256, PBKDF2, ECDSA P-256 update signing |
| Web Serial / WebUSB / Web Bluetooth APIs | platform | — | Hardware flashing bridges |

(fflate © Arjun Barrett; full license text lives at `app/vendor/fflate.LICENSE` and
is summarized in `app/legal/licenses.md`.)

## 🙏 Concepts & standards we relied on

- **Intel HEX** format (Intel Corporation) — firmware container parsing/export
- **CRC-16/MODBUS** & **CRC-32** (public standards) — integrity checks
- **ECDSA P-256 / FIPS 186-4** — update signature verification
- **FIPS 180-4 SHA-256** test vectors — used in our test suite
- **Web App Manifest / Service Worker** (W3C) — installable, offline-first app shell
- **AppCord / Capacitor packaging pattern** (Apache-2.0 tooling) — APK wrapping

## 🧪 Independent verification

The crash-course suite (`tests/run.mjs`, 101 experiments) and the compiler smoke
suite (`tests/smoke.mjs`, 31 tests) verify every hardening claim in this README.
Reports are published with each build.

---

*If you believe your project deserves explicit credit here and we missed it, open a
GitHub issue — we will add it promptly. Credit is not a legal footnote to us; it is
the whole culture this project is built on.*
