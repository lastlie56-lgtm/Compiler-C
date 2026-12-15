/* CoreForge CPA — service worker: full offline support (requirement: runs with no server).
 * Cache-first for the app shell; every core feature works with zero connectivity. */
const CACHE = 'coreforge-cpa-v1.0.0';
const ASSETS = [
  './', './index.html', './manifest.webmanifest',
  './css/base.css',
  './vendor/fflate.js', './vendor/fflate.LICENSE',
  './js/app.js', './js/core/util.js', './js/core/state.js', './js/core/security.js', './js/core/ui.js',
  './js/editor/editor.js', './js/editor/highlight.js', './js/editor/templates.js',
  './js/compiler/lexer.js', './js/compiler/c-compiler.js', './js/compiler/py-compiler.js',
  './js/compiler/vm.js', './js/compiler/binfmt.js', './js/compiler/diagnostics.js',
  './js/compiler/analyze.js', './js/compiler/translator.js',
  './js/sim/circuit.js', './js/sim/simui.js',
  './js/flash/flasher.js', './js/flash/flashui.js',
  './js/ai/pal.js', './js/ai/aiui.js',
  './js/learn/curriculum.js', './js/learn/learnui.js',
  './js/community/moderation.js', './js/community/communityui.js',
  './js/game/progress.js', './js/music/player.js',
  './js/files/fileui.js', './js/updates/updater.js',
  './legal/terms.md', './legal/eula.md', './legal/privacy.md', './legal/aup.md',
  './legal/licenses.md', './legal/ai-notice.md',
  './assets/icon.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // never intercept cross-origin (nothing to fetch anyway — offline first)
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request).then(hit => hit ||
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'))
    )
  );
});
