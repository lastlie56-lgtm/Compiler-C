# Security Policy

**CoreForge CPA takes security seriously** — the app is an offline-first,
zero-backend, defense-in-depth system. This policy covers the app, its update
system, and its community features.

## 🔒 Security model (summary)

| Layer | Protection |
|---|---|
| **Sandboxed code execution** | All user code runs on an in-app VM with step budgets (40M/run), call-depth caps (256), stack caps, allocation caps — infinite loops and memory bombs cannot freeze the app |
| **Input hardening** | Parse-depth limits, token caps, truncated-input rejection, line-accurate error attribution |
| **Archive defense** | Zip bombs (ratio/size/entry caps), path traversal, symlinks, executable & double-extension blocking, magic-byte scanning |
| **Content defense** | Leetspeak-aware moderation, HTML allowlist sanitizer, strict CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) |
| **Update authenticity** | ECDSA P-256 signed manifests + SHA-256 payload hashes + downgrade protection — fake updates are rejected loudly |
| **Data safety** | CRC-32 integrity on compiled .bin files, corrupt-save healing, quota-exceeded fallback |
| **Permissions** | Minimal by design: storage + notifications only; no location, camera, microphone, contacts |
| **Privacy** | No accounts, no backend, no telemetry. All data lives on your device. Community sync is local/offline-first |

All of the above is continuously exercised by the fault-injection suite
(`tests/run.mjs` — 101 adversarial experiments; `tests/smoke.mjs` — 31 pipeline tests).

## 🔐 Update signing

Wireless updates are signed with ECDSA P-256. The public key is embedded in the app;
the private key lives outside the repo (see `cert/README.md` for the release protocol).
**The demo keypair shipped in this repository is for testing only and must be rotated
before any public release.**

## 🚨 Reporting a vulnerability

Please open a **GitHub issue** with the `security` label (or email via the repo owner's
GitHub profile). Include:
1. A description of the issue and its impact
2. Steps to reproduce (or an exploit file — NO malware, please; describe instead)
3. Your suggested fix, if any

We aim to acknowledge within 72 hours and publish a fix with a versioned update
(manifest notes will credit you unless you prefer otherwise).

**Please do NOT**: use the community board to report security issues, or publish
exploits before a fix ships. Do not run automated scanners against third parties.

## 🛡️ Responsible disclosure hall of fame

*(Be the first!)*

---

*Security is not a feature — it is the floor everything else stands on.*
