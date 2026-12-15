<p align="center">
  <img src="assets/hero-banner.png" alt="CoreForge CPA — the offline swiss-army knife for microcontroller makers" width="100%"/>
</p>

<h1 align="center">⚒️ CoreForge CPA</h1>

<p align="center">
  <b>The free, offline-first, AI-made swiss-army knife for microcontroller makers.</b><br/>
  Compile code · Simulate circuits · Flash hardware · Learn · Build — all on your phone.<br/>
  <i>Watermark of authenticity: <b>CPA - CONCERNED</b></i>
</p>

<p align="center">
  <img alt="tests" src="https://img.shields.io/badge/tests-101%2F101%20crash%20experiments%20✅-22c55e"/>
  <img alt="smoke" src="https://img.shields.io/badge/pipeline-31%2F31%20smoke%20✅-22c55e"/>
  <img alt="offline" src="https://img.shields.io/badge/works-100%25%20offline-22d3ee"/>
  <img alt="license" src="https://img.shields.io/badge/license-CoreForge%20Community%20v1.0-f59e0b"/>
  <img alt="made-by-ai" src="https://img.shields.io/badge/made%20by-AI-8b5cf6"/>
</p>

---

## 🤖 Full disclosure, up front

> **This entire project — every line of code, every feature, this README — was created
> by an AI assistant.** The human owner publishes and maintains it and claims **no
> authorship credit**. We believe honesty about that is the only acceptable starting
> point. Details: [`CREDITS.md`](CREDITS.md) · [`app/legal/ai-notice.md`](app/legal/ai-notice.md)

## ✨ What's inside (the works)

| | Feature | What it does |
|---|---|---|
| ⚡ | **Offline compiler** | C & Arduino subset + a Python subset ("PyLite") compile to bytecode and run on a hardened VM — with a real `.bin` firmware format you can export and flash |
| 🔍 | **Diagnostics that teach** | Exact line/column errors, plain-English explanations, suggested fixes, per-language linter, health score, structure explorer, 60-term embedded glossary |
| 📋 | **Compile tests** | Seven built-in pipeline checks (compile, analyze, diagnostics, export, translation, security scan) with live progress |
| 🔄 | **Code translator** | C ↔ Python ↔ JavaScript ↔ Arduino sketches — strings preserved, conversion notes included |
| 🔌 | **Circuit playground** | Drag components (LEDs, resistors, buttons, pots, sensors, motors, boards), wire them up, upload your code, run — like Tinkercad, in your pocket |
| 📡 | **Built-in flasher** | Web Serial + WebUSB + Web Bluetooth, a corruption-proof framing protocol (CRC-16), per-block verify, and a simulated fallback for unsupported devices |
| 🤖 | **Offline AI pal** | Continue code, check errors, suggest improvements, explain, translate, debug — on-device heuristics, zero network |
| 📁 | **VSCode-style files** | Multi-tab editor, search/replace/search-and-change, virtual FS, zip import (auto-categorize e.g. "Bruce" bundles), one-tap export |
| 🎓 | **Learn section** | 4 languages × 6 graded lessons with runnable exercises, 12 feature guides, 4 courses, 12 project ideas |
| 💬 | **Community board** | Chat & file sharing with heavy auto-moderation (malware, zip bombs, gore, scams — leetspeak included), flags, moderation queue, verified owner, and an owner **global shutdown** switch |
| 🤝 | **Social & pair-fixing** | Friends, invites, leaderboards (global/friends/weekly), and a live "pair-fixing" connection animation |
| 🏆 | **XP & streaks** | Levels, 18 achievements, daily streaks with freeze tokens, verified marks at level 10 — Duolingo for firmware |
| 🎵 | **Music player** | Import your own audio; the app never touches, quietens or alters your music |
| ⚙️ | **Deep customization** | 5 themes, accent colors, density, font sizes, customizable/positionable navigation bar — make it yours |
| 🛡️ | **Fortified** | VM sandboxes, archive defenses, XSS sanitizers, signed updates (ECDSA P-256), and the tallest legal walls we could build ([`app/legal/`](app/legal/)) |
| 📱 | **Everywhere** | Android (APK), iOS (PWA), Windows, macOS, Linux, portrait & landscape — one codebase |

## 🚀 Quick start

```bash
# Local preview (any device with Node)
node tools/serve.mjs           # → http://localhost:8080/app/

# Verify the hardening claims yourself
node tests/run.mjs             # 101 crash experiments → tests/REPORT.md
node tests/smoke.mjs           # 31 compiler pipeline tests
```

📱 **Android APK**: built on GitHub with one click — see [`docs/APK-BUILD.md`](docs/APK-BUILD.md).
Desktop & iOS install instructions live there too.

<p align="center">
  <img src="assets/ui-preview.png" alt="App preview" width="70%"/>
</p>

## 🧪 Crash-course results (2026-12-15)

**101/101 adversarial experiments passed, 0 uncaught crashes, 0 failures.**
Every hostile input — 2 MB garbage sources, 10k-deep nesting, recursion bombs,
zip bombs, path traversal, fake signed updates, corrupted flash frames —
failed *safely* and *fast*, with actionable errors. Full report:
[`tests/REPORT.md`](tests/REPORT.md).

Weak spots found by the crash course were fixed before shipping (silent
init-phase VM errors, quadratic linting, math-parser input gating) — the kind of
hidden bugs that only fault-injection finds.

## 🔐 Updates you can trust

Wireless updates are **cryptographically signed** (ECDSA P-256) with payload hashes
and downgrade protection. Tampered manifests are rejected with a loud
"possible tampering" warning. The signing protocol (and why the in-repo demo key
must be rotated) is documented in [`cert/README.md`](cert/README.md) and
[`SECURITY.md`](SECURITY.md).

## ⚖️ Legal

Very tall walls, on purpose: full ToS, EULA, Privacy Policy, Acceptable Use Policy,
DMCA-style takedown process, hardware-damage exclusion, safety-critical prohibition —
all bundled in-app ([`app/legal/`](app/legal/)) and versioned with every release.
Software license: [`LICENSE`](LICENSE) (CoreForge Community License v1.0).

## 📦 Publication plan

- **This GitHub repo**: source code, docs, images — and **only the APK binary** for releases (once everything is polished and the owner confirms).
- **Google Drive folder "App"**: all other app files (source bundles, reports, build artifacts).
- Nothing goes public before the owner gives the green light.

## 🙌 Credits

Every borrowed idea is credited in [`CREDITS.md`](CREDITS.md): VS Code, Tinkercad,
Wokwi, Arduino, PlatformIO, esptool.py, avrdude, MicroPython, Johnny-Five,
Duolingo, Khan Academy, Live Share, Winamp, OWASP, fflate, and more.

---

<p align="center">
  <b>CoreForge CPA</b> — <i>forged by AI, published with honesty, built for makers.</i><br/>
  <sub>CPA - CONCERNED · Made by AI · Free forever · Runs offline</sub>
</p>
