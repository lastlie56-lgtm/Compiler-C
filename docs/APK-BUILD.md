# Building CoreForge CPA for every platform

CoreForge CPA is a **zero-build static web app** (`app/`) — the exact same code powers
every platform. Pick your target:

## 🤖 Android (APK)

**Option A — one click on GitHub (recommended):**
1. Push a tag (`git tag v1.0.0 && git push origin v1.0.0`) or run the
   *Build Android APK* workflow manually (Actions tab → Run workflow).
2. The workflow runs the crash-course tests, wraps `app/` with Capacitor, and builds
   the APK with Gradle.
3. Download `CoreForge-CPA-*.apk` from the workflow artifact (or the Release page
   for tags). Install it (allow "unknown sources" for the debug build).

**Option B — locally:**
```bash
npm ci
npx cap add android        # first time only
npx cap sync android
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```
Requires: Node 20+, JDK 17, Android SDK 34.

**Signing a release APK** (for distribution): generate a keystore, then
`./gradlew assembleRelease` with your signing config. Never commit the keystore.

## 🖥️ Windows / macOS / Linux (desktop)

**Option A — install as an app (easiest):** open the app in Chrome/Edge
(`File → Open` or serve `app/`), then click **Install** in the address bar
(PWA install). It runs in its own window, offline, with hardware access
(Web Serial/WebUSB work best on desktop Chromium).

**Option B — as a desktop binary (Tauri/Electron wrap):** the static app can be
wrapped with Tauri (recommended, tiny) or Electron. Because the app is already a
PWA with a service worker, wrapping is a one-line config for either tool.

## 📱 iOS / iPadOS

Open in Safari → Share → **Add to Home Screen**. Everything works offline except
hardware flashing (Apple restricts Web Serial) — use the simulated flasher or
export the `.bin` to a computer.

## 🌐 Any device with a browser

Serve the `app/` folder from anything (GitHub Pages, a USB stick + local server,
`node tools/serve.mjs`). There is **no backend** — the server only hands out files.

## Offline guarantees

After the first load, the service worker caches the complete app. Pull the network
cable: compiler, simulator, flasher UI, translator, learn, files, music, settings —
all still work. Only the optional online extras (update check, community sync,
cloud features) pause, with clear in-app messaging.
