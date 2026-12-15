# cert/ — Update signing keys

⚠️ **RELEASE BLOCKER — READ THIS BEFORE PUBLISHING A REAL RELEASE** ⚠️

This folder contains a **DEMO** ECDSA P-256 keypair used to demonstrate the update
signature pipeline (`tools/sign-update.mjs` → `app/updates/channel-stable.json` →
`verifyUpdate()` in the app). The tests use it to prove that tampered/fake updates are
rejected.

**Before any public release:**
1. Generate a fresh keypair (`node tools/sign-update.mjs --genkey cert/release-keys.mjs`).
2. Move the file with the **private** key to secure storage OUTSIDE the repository
   (password manager / HSM / offline USB). NEVER commit it.
3. Put the new **public** JWK into `app/js/core/security.js` (UPDATE_PUBLIC_KEY_JWK).
4. Re-sign the channel manifest.

Anyone with the private key can sign updates for the app — that key IS the trust root.
Compromise = full update-control. Treat it like a root certificate.
