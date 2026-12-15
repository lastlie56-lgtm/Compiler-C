# CoreForge CPA — Architecture

```
app/
├── index.html            App shell (CSP-hardened, no inline scripts)
├── sw.js                 Service worker → 100% offline after first load
├── manifest.webmanifest  Installable PWA (any platform)
├── css/base.css          Theme system (5 themes, density, accent, fonts)
├── vendor/fflate.js      MIT zip library (only third-party bundle)
├── legal/*.md            ToS, EULA, Privacy, AUP, Licenses, AI disclosure
├── updates/*.json        Signed update channel manifests
└── js/
    ├── core/             state (persistent store), util, security, ui helpers
    ├── compiler/         lexer → C/Py compilers → VM, .bin format, diagnostics,
    │                     analysis, translator (the heart of the app)
    ├── editor/           tabs, highlighting, search/replace, templates
    ├── sim/              circuit engine (net solver) + playground UI
    ├── flash/            CPA-LINK protocol + Web Serial/USB/BT flashing UI
    ├── ai/               offline assistant (pure heuristics, zero network)
    ├── learn/            curriculum data + learn UI
    ├── community/        moderation engine + board UI + owner tools
    ├── game/             XP/levels/streaks/achievements/leaderboards
    ├── music/            user-owned-audio player
    ├── files/            virtual FS, zip import/export + categorization
    └── updates/          signature-verified wireless updates
```

## The compile pipeline

```
source ──► preprocess (#define/#ifdef) ──► tokenize ──► parse (depth-limited AST)
        ──► codegen (stack bytecode) ──► VM execution (step/stack/alloc budgets)
        ──► serialize "CFB1" .bin (CRC-32) ──► export / flash / simulate
```

- **C / Arduino subset** and a **Python subset ("PyLite")** compile to the same
  bytecode; both run on the hardened VM.
- Every instruction carries its source line → runtime errors report exact lines.
- The simulator plugs in as a `host` bridge (pinMode/digitalWrite/analogRead...),
  so user code drives the virtual circuit with zero special-casing.

## Security model

| Threat | Defense |
|---|---|
| Infinite loops / recursion bombs in user code | VM step budget, call-depth cap |
| Malicious archives | ratio/size/entry caps, traversal & exec blocking |
| XSS via user content | allowlist HTML sanitizer, CSP, no inline JS |
| Fake app updates | ECDSA P-256 signatures + SHA-256 + downgrade lock |
| Community abuse | on-device scanning, flags, audited kill switch |
| Storage tampering/loss | CRC .bin checks, state healing, quota fallback |

## Testing

`node tests/run.mjs` — 101 fault-injection experiments (see tests/REPORT.md).
`node tests/smoke.mjs` — 31 semantic regression tests for the compiler pipeline.
Both are wired into the APK build workflow: **no APK ships with failing tests.**
