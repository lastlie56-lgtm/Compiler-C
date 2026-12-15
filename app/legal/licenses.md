# CoreForge CPA — Open-Source Licenses & Credits

**Version 2026-12-15**

CoreForge CPA stands on the shoulders of the open-source and maker community. Every
third-party component and every inspiration is credited here — per the owner's
explicit instruction that all borrowed ideas carry attribution.

## 1. Bundled third-party components

### fflate (zip/unzip) — MIT License
- Used for: project import/export (.zip), archive extraction with safety scanning.
- Source: https://github.com/101arrowz/fflate
- Copyright (c) 2020 Arjun Barrett
- Permission is hereby granted, free of charge, to any person obtaining a copy of this
  software and associated documentation files (the "Software"), to deal in the Software
  without restriction, including without limitation the rights to use, copy, modify,
  merge, publish, distribute, sublicense, and/or sell copies of the Software... THE
  SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
- Full text: `vendor/fflate.LICENSE` in the app package.

That is the only bundled dependency. Everything else is original code written for
this project.

## 2. Inspiration & feature credits (no code copied)

The owner asked that every borrowed *idea* be credited too. With admiration:

| Inspired by | What we borrowed (ideas only) |
|---|---|
| **Visual Studio Code** (Microsoft) | Editor UX conventions: tabs, Ctrl+F/Ctrl+H search & replace, problems panel, command-style navigation. Not affiliated with Microsoft. |
| **Arduino IDE** (Arduino) | The sketch workflow (setup/loop), beginner-first examples, board-oriented thinking. Not affiliated with Arduino SA. |
| **Autodesk Tinkercad Circuits** | Drag-and-drop circuit simulation concept with interactive components. Not affiliated with Autodesk. |
| **Wokwi** (wokwi.com) | Fast in-browser microcontroller simulation philosophy. |
| **esptool.py** (Espressif) | Serial flashing protocol design, block-based writing with CRC and verify. Not affiliated with Espressif. |
| **avrdude** (Brian Dean et al.) | Programmer-oriented flashing flow and status reporting. |
| **PlatformIO** (PlatformIO Labs) | Project-centric tooling, library-first thinking, cross-board workflows. |
| **MicroPython** (Damien George et al.) | Python-on-microcontrollers as a teaching language. |
| **Johnny-Five / Firmata** | JavaScript-for-hardware concepts in the Learn section. |
| **MDN Web Docs / Chromium** | Web Serial, WebUSB, Web Bluetooth APIs for hardware access. |
| **OWASP** | Mobile security checklist approach (input validation, storage, update integrity). |
| **Duolingo / habit trackers** | Streaks, XP and achievement loops to encourage daily practice. |
| **Khan Academy / freeCodeCamp** | Free, structured, skippable learning tracks. |
| **VS Code Live Share / classic pair-programming tools** | The co-debugging / social invite concept. |
| **Classic media players (Winamp, foobar2000 spirit)** | Import-your-own-files music player with zero content hosting. |

All trademarks belong to their respective owners. References are nominative
(identification/explanation only) and imply no endorsement or affiliation.

## 3. Legal architecture (why these walls are tall)

- Original source code under **CoreForge Community License v1.0** (see /LICENSE).
- No third-party source code was copied into this project beyond the MIT component above.
- No copyrighted media, fonts, icons or firmware images are bundled. Icons are emoji
  and original SVG.
- The "CPA - CONCERNED" watermark, CoreForge name and logo are original.
- The Software is **AI-generated** (see ai-notice.md) — authorship is disclosed
  everywhere by design.
- User content (code, music, files) is never redistributed by us — which structurally
  eliminates most copyright exposure.

## 4. Standards & formats used (informational)

- **Intel HEX** (public record format) for .hex export.
- **CRC-32 / CRC-16 (Modbus polynomial)** — public algorithms.
- **ECDSA P-256 + SHA-256** (FIPS 186-4 / FIPS 180-4) for update signatures.
- **PBKDF2-SHA256** (RFC 8018) for app-lock hashing.
- **Web App Manifest / Service Worker** (W3C) for installable offline support.
