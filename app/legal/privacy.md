# CoreForge CPA — Privacy Policy

**Version 2026-12-15 · Short version: we collect nothing.**

## 1. What we collect

**Nothing.** CoreForge CPA has no analytics, no trackers, no ads, no accounts, and no
telemetry. There is no app-operated server receiving your data. The optional
"telemetry" setting in older designs was never implemented and remains permanently off.

## 2. Where your data lives

All of the following stay on YOUR device only:

- your code files, projects and archives;
- app settings, theme customizations and layout preferences;
- learning progress, XP, streaks and achievements;
- imported music and its playlist;
- community messages (until/unless you use optional online sync features);
- compile and crash logs (local, for your own diagnostics).

Deleting the app or using Settings → "Wipe all data" removes all of it.

## 3. Permissions

The App requests only what its features need:

| Permission | Why | Required? |
|---|---|---|
| Storage / files access | Open & save your projects, imports, exports, music | Yes (core) |
| Notifications | Update availability, streak reminders (if enabled) | Optional |
| USB / serial (via browser) | Flash boards over OTG | On use |
| Bluetooth (via browser) | Wireless debugging / BLE flashing | On use |
| Network (optional) | Update checks, community features, online extras | Optional |

No contacts, no camera, no microphone, no location, no background network scanning —
ever. Denying optional permissions never breaks offline features.

## 4. Online features

If you use the optional online features (community board, cloud sync, update checks):

- only the data needed for that feature is transmitted;
- updates are cryptographically signed and checked; we cannot push code that fails
  signature verification;
- community messages are scanned locally before sending (prohibited content is
  blocked on-device first);
- you may use the App forever with these features entirely disabled.

## 5. Children

The App is suitable for learners including minors with supervision. We knowingly
collect no data from anyone, including children. Prohibited content involving minors
is blocked and reported per ToS §4.

## 6. Security measures

- User code executes in a sandboxed VM with step, stack and allocation limits.
- Archive imports are screened (zip bombs, path traversal, executables).
- Update packages require valid ECDSA signatures; tampered or fake updates are
  rejected with a visible warning.
- Sensitive values (if app lock is enabled) are hashed with PBKDF2-SHA256 (210k
  iterations) — never stored in plain text.

## 7. Changes

Any change to this policy will be shipped with an update, versioned above, and
re-presented for acceptance. A policy change that would weaken these promises will
be called out explicitly in the update notes.

## 8. Contact

Questions? Open a GitHub Issue at lastlie56-lgtm/Compiler-C. We answer publicly.

---
*Plain-English summary: your data never leaves your device unless YOU turn on an
online feature. We don't want your data. We can't sell what we never have.*
