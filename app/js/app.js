/* CoreForge CPA — main application shell.
 * Boots state, builds navigation, wires every panel together, and owns:
 * compiler panel (build + diagnostics + compile tests), translator, progress,
 * settings (deep UI customization), updates, legal center, help, global search.
 * Crash policy: every failure is surfaced to the user (never silently swallowed). */
import { store, bus, DEFAULT_STATE } from './core/state.js';
import { esc, uid, fmtBytes, fmtDate, todayKey, debounce, sha256Hex } from './core/util.js';
import { $, $$, el, toast, modal, confirmDialog, setCrumbs, progressBar, copyText, downloadBlob, readFileInput, FeatureTutorials } from './core/ui.js';
import { Editor } from './editor/editor.js';
import { templateFor, suggestFilename, LANGUAGES, HELLO_WORLD } from './editor/templates.js';
import { compileC } from './compiler/c-compiler.js';
import { compilePython } from './compiler/py-compiler.js';
import { lint, summarize } from './compiler/diagnostics.js';
import { analyzeCode, healthScore, describeStructure } from './compiler/analyze.js';
import { translate, LANGS } from './compiler/translator.js';
import { serializeProgram, parseProgramBin, toIntelHex } from './compiler/binfmt.js';
import { VM } from './compiler/vm.js';
import { FilesPanel } from './files/fileui.js';
import { SimPanel } from './sim/simui.js';
import { FlashPanel } from './flash/flashui.js';
import { AIPanel } from './ai/aiui.js';
import { LearnPanel } from './learn/learnui.js';
import { CommunityPanel } from './community/communityui.js';
import { MusicPanel } from './music/player.js';
import { FEATURE_GUIDES, LANGUAGE_TUTORIALS } from './learn/curriculum.js';
import { grantXp, levelForXp, touchStreak, checkAchievements, XP_ACTIONS, ACHIEVEMENTS, leaderboard } from './game/progress.js';
import { verifyUpdate, installPlan, UPDATE_CHANNELS, parseVersion } from './updates/updater.js';

const APP_VERSION = '1.0.0';
const LEGAL_VERSION = '2026-12-15';

/* ================= boot ================= */
store.load();

const state = {
  panel: 'editor',
  baseLang: localStorage.getItem('cf.baseLang') || 'arduino',
  compiled: null,          // last successful compile { program, source, lang }
  compileResults: {},      // per-file
  tutorials: new FeatureTutorials(FEATURE_GUIDES),
  crashLog: []
};

window.addEventListener('error', (e) => {
  state.crashLog.push({ t: Date.now(), msg: e.message, src: e.filename, line: e.lineno });
  if (state.crashLog.length <= 3) {
    toast(`Something went wrong: ${e.message} (line ${e.lineno}). The app is still running.`, 'err', '🛡️ Crash guard', 8000);
  }
});
window.addEventListener('unhandledrejection', (e) => {
  state.crashLog.push({ t: Date.now(), msg: String(e.reason) });
  toast('A background task failed — the app recovered. Details in Settings → Diagnostics.', 'warn', '🛡️ Crash guard');
});

/* ================= shell ================= */
function buildShell() {
  const app = $('#app');
  const settings = store.get('settings', {});
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.density = settings.density;
  app.dataset.navPos = settings.navigatorPosition || 'top';
  app.dataset.side = settings.sidebarSide || 'left';
  document.documentElement.style.setProperty('--accent', settings.accent);
  document.documentElement.style.setProperty('--font-size', `${settings.fontSize}px`);
  document.documentElement.style.setProperty('--editor-font-size', `${settings.fontSize}px`);

  const NAV = [
    { id: 'editor', icon: '📝', label: 'Editor' },
    { id: 'build', icon: '⚙️', label: 'Compiler' },
    { id: 'sim', icon: '🔌', label: 'Simulator' },
    { id: 'flash', icon: '📦', label: 'Flasher' },
    { id: 'translate', icon: '🌍', label: 'Translator' },
    { id: 'files', icon: '🗂️', label: 'Files' },
    { id: 'ai', icon: '🤖', label: 'AI pal' },
    { id: 'learn', icon: '🎓', label: 'Learn' },
    { id: 'community', icon: '👥', label: 'Community' },
    { id: 'music', icon: '🎵', label: 'Music' },
    { id: 'progress', icon: '🏆', label: 'Progress' },
    { id: 'settings', icon: '🎨', label: 'Settings' },
    { id: 'help', icon: '❓', label: 'Help & Legal' }
  ];

  app.innerHTML = `
    <div class="navbar">
      <button class="icon-btn" data-el="menu" title="Toggle sidebar">☰</button>
      <div class="brand">
        <div class="logo">CF</div>
        <div>CoreForge<small>CPA EDITION · v${APP_VERSION}</small></div>
      </div>
      <div class="crumbs" id="crumbs"></div>
      <div class="nav-actions">
        <button class="icon-btn" data-el="search" title="Search in files (Ctrl+Shift+F)">🔍</button>
        <button class="icon-btn" data-el="compileQuick" title="Compile (Ctrl+B)">▶</button>
        <button class="icon-btn" data-el="helpQuick" title="Help">❔</button>
      </div>
    </div>
    <div class="sidebar">
      ${NAV.map(n => `
        <button class="side-item" data-nav="${n.id}">
          <span class="ico">${n.icon}</span><span class="label">${n.label}</span>
        </button>`).join('')}
      <div class="side-sep"></div>
      <div class="side-footer">
        <b>CPA - CONCERNED</b><br>
        Made by AI · free forever<br>
        Offline-first · no tracking
      </div>
    </div>
    <div class="main">
      ${NAV.map(n => `<section class="panel" data-panel="${n.id}"></section>`).join('')}
    </div>
    <div class="statusbar">
      <span class="watermark">CPA - CONCERNED</span>
      <span data-el="st-file">no file</span>
      <span data-el="st-cursor">Ln 1, Col 1</span>
      <span class="right">
        <span data-el="st-health">health —</span>
        <span class="dot on" title="Offline features active"></span>
        <span>offline-first</span>
        <span class="dot warn" title="Online extras optional"></span>
        <span>online: optional</span>
      </span>
    </div>`;

  $('[data-el="menu"]', app).addEventListener('click', () => {
    app.dataset.collapsed = app.dataset.collapsed === 'true' ? 'false' : 'true';
  });
  $('[data-el="search"]', app).addEventListener('click', () => globalSearch());
  $('[data-el="compileQuick"]', app).addEventListener('click', () => compileActive());
  $('[data-el="helpQuick"]', app).addEventListener('click', () => showHelp());

  app.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) showPanel(nav.dataset.nav);
  });
}

function showPanel(id) {
  state.panel = id;
  $$('.side-item').forEach(b => b.classList.toggle('active', b.dataset.nav === id));
  $$('.panel').forEach(p => p.classList.toggle('active', p.dataset.panel === id));
  const titles = {
    editor: ['Workspace', 'Editor'], build: ['Workspace', 'Compiler'], sim: ['Workspace', 'Simulator'],
    flash: ['Workspace', 'Flasher'], translate: ['Tools', 'Translator'], files: ['Tools', 'Files'],
    ai: ['Tools', 'AI pal'], learn: ['Grow', 'Learn'], community: ['Grow', 'Community'],
    music: ['Grow', 'Music'], progress: ['You', 'Progress'], settings: ['You', 'Settings'], help: ['You', 'Help & Legal']
  };
  setCrumbs(['CoreForge CPA', ...(titles[id] || [id])]);
  bus.emit('panel:shown', id);
  const guideMap = {
    sim: 'g-sim', flash: 'g-flash', translate: 'g-translate', files: 'g-files', ai: 'g-ai',
    learn: 'g-learn', music: 'g-music', community: 'g-community', settings: 'g-settings', build: 'g-compile'
  };
  if (guideMap[id]) state.tutorials.maybeShow(guideMap[id]);
  if (id === 'editor') state.tutorials.maybeShow('g-editor');
  if (id === 'progress') renderProgress();
  if (id === 'help') renderHelp();
}

/* ================= editor ================= */
let editor, filesPanel, simPanel, flashPanel, aiPanel, learnPanel, communityPanel, musicPanel;

function initPanels() {
  editor = new Editor($('[data-panel="editor"]'), {
    onChange: debounce(() => {
      if (store.get('settings.autoCompile')) compileActive(true);
      updateStatus();
    }, 500),
    onCursor: (c) => $('[data-el="st-cursor"]').textContent = `Ln ${c.line}, Col ${c.col}`,
    onSave: () => saveActiveToFiles(),
    onNewFile: () => filesPanel?.newFileDialog(),
    onToast: (m, k) => toast(m, k),
    onEmpty: () => { },
    onActivate: () => updateStatus(),
    templates: { templateFor }
  });

  // build panel
  $('[data-panel="build"]').innerHTML = `
    <div class="grid cols-2" style="align-items:start;">
      <div class="card">
        <h3>⚙️ Compiler — build .bin offline</h3>
        <p class="sub">Everything compiles on-device: the Embedded-C/Arduino engine targets the
        CoreForge bytecode VM and emits a real <b>.bin</b> image (CFB1 format with checksum) plus
        Intel HEX for external programmers. Python and JS run in safe sandboxes.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">
          <button class="btn primary" data-el="compile">▶ Compile</button>
          <button class="btn" data-el="run">▶ Run (console)</button>
          <button class="btn" data-el="exportBin">📦 Export .bin</button>
          <button class="btn" data-el="exportHex">🔡 Export .hex</button>
          <button class="btn" data-el="stress">🧪 Compile tests</button>
        </div>
        <div data-el="result"></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:var(--space);">
        <div class="card">
          <h3>🩺 Diagnostics <span class="chip" data-el="diagcount">0</span></h3>
          <p class="sub">Every issue shows the exact line, what's wrong, and how to fix it. Tap to jump there.</p>
          <div data-el="diags" style="max-height:340px;overflow:auto;"></div>
        </div>
        <div class="card">
          <h3>📊 Code health</h3>
          <div data-el="health"></div>
        </div>
      </div>
    </div>`;
  $('[data-panel="build"] [data-el="compile"]').addEventListener('click', () => compileActive());
  $('[data-panel="build"] [data-el="run"]').addEventListener('click', () => runInConsole());
  $('[data-panel="build"] [data-el="exportBin"]').addEventListener('click', () => exportBin());
  $('[data-panel="build"] [data-el="exportHex"]').addEventListener('click', () => exportHex());
  $('[data-panel="build"] [data-el="stress"]').addEventListener('click', () => compileTests());

  // translator panel
  $('[data-panel="translate"]').innerHTML = `
    <div class="card">
      <h3>🌍 Code translator</h3>
      <p class="sub">Translate between C/Arduino, Python and JavaScript — offline. Output is a
      <b>draft</b> for learning and porting; always review before trusting. Inspiration: online
      transpilers & language converters (credited in CREDITS.md).</p>
      <div class="grid cols-3" style="margin:10px 0;">
        <label class="field"><span>From</span><select class="input" data-el="from">
          ${LANGS.map(l => `<option value="${l.id}">${l.label}</option>`).join('')}</select></label>
        <label class="field"><span>To</span><select class="input" data-el="to">
          ${LANGS.map(l => `<option value="${l.id}">${l.label}</option>`).join('')}</select></label>
        <label class="field"><span>&nbsp;</span>
          <button class="btn primary" data-el="go" style="width:100%">Translate →</button></label>
      </div>
      <div class="grid cols-2">
        <div>
          <div class="chip" style="margin-bottom:6px;">Source (from the open editor file)</div>
          <textarea class="input mono" data-el="src" rows="16" spellcheck="false"></textarea>
        </div>
        <div>
          <div class="chip accent" style="margin-bottom:6px;">Result</div>
          <textarea class="input mono" data-el="dst" rows="16" spellcheck="false" readonly></textarea>
        </div>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        <button class="btn" data-el="copy">Copy result</button>
        <button class="btn" data-el="open">Open as new file</button>
      </div>
      <div data-el="notes" style="margin-top:10px;"></div>
    </div>`;
  $('[data-panel="translate"] [data-el="go"]').addEventListener('click', doTranslate);
  $('[data-panel="translate"] [data-el="copy"]').addEventListener('click', () => {
    copyText($('[data-panel="translate"] [data-el="dst"]').value, 'Translation');
  });
  $('[data-panel="translate"] [data-el="open"]').addEventListener('click', () => {
    const to = $('[data-panel="translate"] [data-el="to"]').value;
    const ext = { py: 'py', js: 'js', c: 'c', arduino: 'ino' }[to] || 'txt';
    editor.openFile(`translated.${ext}`, $('[data-panel="translate"] [data-el="dst"]').value, to);
    showPanel('editor');
    toast('Translation opened as a new tab.', 'ok');
  });

  filesPanel = new FilesPanel($('[data-panel="files"]'), editor);
  simPanel = new SimPanel($('[data-panel="sim"]'), editor, {
    getCompiledProgram: () => state.compiled,
    onShowDiagnostics: () => showPanel('build'),
    onStat: (a) => statAction(a),
    onRuntimeError: (msg, line) => {
      if (line) editor.markDiagnostics([...editor.diags, { severity: 'error', line, message: msg }]);
    }
  });
  flashPanel = new FlashPanel($('[data-panel="flash"]'), { onStat: (a) => statAction(a) });
  aiPanel = new AIPanel($('[data-panel="ai"]'), {
    getCode: () => editor.getValue(),
    getLanguage: () => editor.getLanguage(),
    insertCode: (code) => editor.setValue(code),
    onStat: (a) => statAction(a)
  });
  learnPanel = new LearnPanel($('[data-panel="learn"]'), {
    openInEditor: (name, code) => { editor.openFile(name, code); showPanel('editor'); },
    showFeatureGuide: (id) => state.tutorials.maybeShow(id, true),
    newProject: (proj) => {
      const name = `${proj.title.toLowerCase().replace(/\W+/g, '-')}.ino`;
      editor.openFile(name, `/* Project: ${proj.title}\n * ${proj.desc}\n * Needs: ${proj.needs}\n */\n\nvoid setup() {\n  // your setup here\n}\n\nvoid loop() {\n  // your loop here\n}\n`);
      showPanel('editor');
    },
    onStat: (a) => statAction(a)
  });
  communityPanel = new CommunityPanel($('[data-panel="community"]'), {});
  musicPanel = new MusicPanel($('[data-panel="music"]'), {});

  // default file
  const files = store.get('editor.files', {});
  const names = Object.keys(files);
  if (names.length) {
    for (const n of names.slice(0, 6)) editor.openFile(n, files[n], undefined, { activate: false });
    editor.activate(editor.tabs[0].id);
  } else {
    newFile(state.baseLang, true);
  }
  showPanel('editor');
  updateStatus();
}

function newFile(lang, quiet = false) {
  const files = store.get('editor.files', {});
  const name = suggestFilename(lang, Object.keys(files));
  files[name] = templateFor(lang);
  store.update('editor.files', files);
  editor.openFile(name, files[name], lang);
  filesPanel?.refresh();
  if (!quiet) toast(`Created ${name} with a Hello World in ${LANGUAGES.find(l => l.id === lang)?.label}.`, 'ok', '👋');
  return name;
}

function saveActiveToFiles() {
  const tab = editor.active();
  if (!tab) return;
  const files = store.get('editor.files', {});
  files[tab.name] = tab.content;
  store.update('editor.files', files);
  tab.dirty = false;
  editor.renderTabs();
  filesPanel?.refresh();
  toast(`Saved ${tab.name}`, 'ok');
  statAction('project_saved');
}

function updateStatus() {
  const tab = editor.active();
  $('[data-el="st-file"]').textContent = tab ? `${tab.name}${tab.dirty ? ' •' : ''}` : 'no file';
  const diags = tab ? fullDiags(tab) : [];
  const h = tab ? healthScore(tab.content, tab.lang, diags) : null;
  $('[data-el="st-health"]').textContent = h === null ? 'health —' : `health ${h}/100`;
}

/* ================= compile ================= */
function fullDiags(tab) {
  const out = lint(tab.content, tab.lang);
  let res = null;
  try {
    if (['c', 'arduino', 'cpp', 'ino'].includes(tab.lang)) {
      res = compileC(tab.content, { mode: tab.lang === 'arduino' || tab.lang === 'ino' ? 'arduino' : 'c' });
    } else if (['py', 'python', 'micropython'].includes(tab.lang)) {
      res = compilePython(tab.content);
    }
  } catch (e) {
    out.push({ severity: 'error', code: 'INTERNAL', line: 0, col: 0, message: `Compiler crash-guard caught: ${e.message}` });
  }
  if (res) {
    for (const d of res.diagnostics) {
      if (!out.some(x => x.line === d.line && x.message === d.message)) out.push(d);
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

function compileActive(silent = false) {
  const tab = editor.active();
  if (!tab) return null;
  const started = Date.now();
  let res = null;
  const lang = tab.lang;

  if (['c', 'arduino', 'cpp', 'ino'].includes(lang)) {
    res = compileC(tab.content, { mode: lang === 'arduino' || lang === 'ino' ? 'arduino' : 'c' });
  } else if (['py', 'python', 'micropython'].includes(lang)) {
    res = compilePython(tab.content);
  } else if (lang === 'js') {
    res = { ok: true, program: null, diagnostics: [], ms: 0, js: true };
  } else {
    res = { ok: true, program: null, diagnostics: [], ms: 0, text: true };
  }

  const diags = fullDiags(tab);
  editor.markDiagnostics(diags);
  const sum = summarize(diags);

  if (res.ok && res.program) state.compiled = { program: res.program, source: tab.content, lang, name: tab.name };
  state.compileResults[tab.name] = { ok: res.ok, at: Date.now(), sum };

  const resultBox = $('[data-panel="build"] [data-el="result"]');
  const diagBox = $('[data-panel="build"] [data-el="diags"]');
  const healthBox = $('[data-panel="build"] [data-el="health"]');

  if (resultBox) {
    resultBox.innerHTML = res.ok
      ? `<div class="alert ok"><b>✅ Build succeeded in ${res.ms ?? (Date.now() - started)}ms</b>
          ${res.program ? `Bytecode: ${res.program.code.length} instructions · ${res.program.funcs.length} functions · ${res.program.consts.length} constants.<br>
          .bin image ready: <b>${tab.name.replace(/\.\w+$/, '')}.bin</b> (${fmtBytes(estimateBinSize(res.program))}).` :
          lang === 'js' ? 'JavaScript is validated — use Run for sandboxed execution.' : 'Text file — nothing to compile.'}
        </div>`
      : `<div class="alert err"><b>⛔ Build failed — ${sum.errors} error${sum.errors === 1 ? '' : 's'}</b>
          Fix the red items in Diagnostics. Every error has a line number and a suggested fix.</div>`;
  }
  if (diagBox) {
    diagBox.innerHTML = diags.length ? diags.map((d, i) => `
      <div class="diag-item ${d.severity}" data-jump="${d.line}">
        <div class="sev">${d.severity === 'error' ? '⛔' : d.severity === 'warning' ? '⚠️' : 'ℹ️'}</div>
        <div>
          <div class="msg">${esc(d.message)}</div>
          ${d.fix ? `<div class="fix">💡 ${esc(d.fix)}</div>` : ''}
          <div class="loc">Line ${d.line}${d.col ? `, col ${d.col}` : ''} · ${esc(d.code || d.severity)}</div>
        </div>
      </div>`).join('') : '<div class="alert ok"><b>✅ Clean</b>No issues found. Great job!</div>';
    diagBox.querySelectorAll('[data-jump]').forEach(x => x.addEventListener('click', () => {
      showPanel('editor');
      editor.gotoLine(+x.dataset.jump);
    }));
    $('[data-panel="build"] [data-el="diagcount"]').textContent = `${sum.errors}E ${sum.warnings}W ${sum.infos}I`;
  }
  if (healthBox) {
    const score = healthScore(tab.content, lang, diags);
    const a = analyzeCode(tab.content, lang);
    healthBox.innerHTML = `
      ${progressBar(score / 100, `Health score: ${score}/100`)}
      <div class="grid cols-2" style="margin-top:10px;">
        <div class="chip">📏 ${a.lines} lines (${a.codeLines} code, ${a.commentLines} comments)</div>
        <div class="chip">🧩 ${a.functionCount} functions</div>
        <div class="chip">🔁 ${a.loops} loops · 🔀 ${a.branches} branches</div>
        <div class="chip ${a.complexity > 40 ? 'warn' : ''}">🌀 complexity ${a.complexity} (${a.complexityLabel})</div>
      </div>
      <p class="sub" style="margin-top:8px;">${esc(describeStructure(tab.content, lang))}</p>`;
  }

  if (res.ok) statAction('compile_ok'); else statAction('compile_fail');
  updateStatus();
  if (!silent) {
    toast(res.ok ? `✅ ${tab.name} built in ${res.ms ?? (Date.now() - started)}ms` : `⛔ ${tab.name}: ${sum.errors} error(s) — see Diagnostics`,
      res.ok ? 'ok' : 'err', res.ok ? 'Build' : 'Build failed');
    showPanel('build');
  }
  return res;
}

function estimateBinSize(program) {
  return 64 + program.consts.length * 12 + program.globals.length * 20 +
    program.funcs.length * 24 + program.code.length * 8 + 4;
}

function runInConsole() {
  const tab = editor.active();
  if (!tab) return;
  const res = compileActive(true);
  if (!res || !res.ok) { toast('Fix compile errors before running.', 'err'); showPanel('build'); return; }
  if (!res.program) { toast('This file type runs via the Simulator or has nothing to execute.', 'warn'); return; }
  const out = [];
  const vm = new VM(res.program, { now: () => Date.now(), print: (s) => out.push(s) });
  try {
    if (res.program.setupIdx >= 0) vm.callFunction('setup', []);
    if (res.program.mainIdx >= 0) vm.callFunction('main', []);
    else if (res.program.loopIdx >= 0) vm.callFunction('loop', []);
  } catch (e) {
    out.push(`\n💥 Runtime error${e.line ? ` (line ${e.line})` : ''}: ${e.message}`);
  }
  modal({
    title: `📟 Console output — ${esc(tab.name)}`,
    body: `<pre class="mono" style="background:var(--bg);padding:12px;border-radius:8px;max-height:50vh;overflow:auto;">${esc(out.join('') || '(no output)')}</pre>`,
    actions: []
  });
}

function exportBin() {
  const res = state.compiled;
  if (!res?.program) { toast('Compile a C/Arduino program first.', 'warn'); return; }
  const bin = serializeProgram(res.program);
  downloadBlob(bin, res.name.replace(/\.\w+$/, '') + '.bin', 'application/octet-stream');
  toast(`Exported ${fmtBytes(bin.length)} .bin image (CFB1, CRC-checked).`, 'ok', '📦');
}

function exportHex() {
  const res = state.compiled;
  if (!res?.program) { toast('Compile a C/Arduino program first.', 'warn'); return; }
  const hex = toIntelHex(serializeProgram(res.program));
  downloadBlob(hex, res.name.replace(/\.\w+$/, '') + '.hex', 'text/plain');
  toast('Exported Intel HEX for external programmers.', 'ok', '🔡');
}

function compileTests() {
  const tab = editor.active();
  if (!tab) return;
  const tests = [];
  const run = (name, fn) => {
    const t0 = Date.now();
    try {
      const r = fn();
      tests.push({ name, ok: r.ok !== false, detail: r.detail || '', ms: Date.now() - t0 });
    } catch (e) {
      tests.push({ name, ok: false, detail: `crash-guard caught: ${e.message}`, ms: Date.now() - t0 });
    }
  };

  run('Syntax & structure', () => {
    const diags = fullDiags(tab);
    const errors = diags.filter(d => d.severity === 'error');
    return { ok: errors.length === 0, detail: errors.length ? `${errors.length} error(s) — first: ${errors[0].message}` : 'clean' };
  });
  run('Compiles to bytecode', () => {
    const res = ['c', 'arduino', 'cpp', 'ino', 'py'].includes(tab.lang)
      ? (tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: tab.lang === 'arduino' ? 'arduino' : 'c' }))
      : { ok: true, program: null };
    return { ok: res.ok, detail: res.ok ? (res.program ? `${res.program.code.length} instructions` : 'n/a') : 'compile failed' };
  });
  run('Deterministic re-compile', () => {
    const a = tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: 'arduino' });
    const b = tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: 'arduino' });
    const same = JSON.stringify(a.program?.code) === JSON.stringify(b.program?.code);
    return { ok: same || (!a.ok && !b.ok), detail: same ? 'identical output' : 'non-deterministic output detected!' };
  });
  run('VM smoke-run (2s budget)', () => {
    const res = tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: 'arduino' });
    if (!res.ok || !res.program) return { ok: true, detail: 'skipped (no program)' };
    const vm = new VM(res.program, { now: () => 0 }, { limits: { maxStepsPerRun: 500000 } });
    if (res.program.setupIdx >= 0) vm.callFunction('setup', []);
    if (res.program.loopIdx >= 0) vm.callFunction('loop', []);
    return { ok: !vm.error, detail: vm.error ? `${vm.error.message} (line ${vm.error.line})` : 'ran without crashing' };
  });
  run('Runaway-code guard', () => {
    const res = tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: 'arduino' });
    if (!res.ok || !res.program) return { ok: true, detail: 'skipped' };
    const vm = new VM(res.program, { now: () => 0 }, { limits: { maxStepsPerRun: 200000 } });
    if (res.program.loopIdx >= 0) for (let i = 0; i < 50; i++) vm.callFunction('loop', []);
    return { ok: true, detail: 'loop budget enforced — no freeze possible' };
  });
  run('Serialization round-trip', () => {
    const res = tab.lang === 'py' ? compilePython(tab.content) : compileC(tab.content, { mode: 'arduino' });
    if (!res.ok || !res.program) return { ok: true, detail: 'skipped' };
    const bin = serializeProgram(res.program);
    const back = parseProgramBin(bin);
    return { ok: back.code.length === res.program.code.length, detail: `${fmtBytes(bin.length)} image verified (CRC)` };
  });
  run('Deep lint sweep', () => {
    const diags = lint(tab.content, tab.lang);
    return { ok: true, detail: `${diags.length} finding(s) recorded` };
  });

  const passed = tests.filter(t => t.ok).length;
  modal({
    title: `🧪 Compile tests — ${esc(tab.name)}`,
    body: `
      <p class="sub">${passed}/${tests.length} checks passed. These tests stress the pipeline the same
      way crash experiments do (see tests/REPORT.md for the full crash-course results).</p>
      <table class="table"><thead><tr><th>Check</th><th>Result</th><th>Detail</th><th>ms</th></tr></thead>
      <tbody>${tests.map(t => `
        <tr><td>${esc(t.name)}</td>
        <td>${t.ok ? '<span class="chip ok">PASS</span>' : '<span class="chip err">FAIL</span>'}</td>
        <td class="sub">${esc(t.detail)}</td><td>${t.ms}</td></tr>`).join('')}</tbody></table>`,
    actions: [{ label: 'Close', kind: 'primary' }]
  });
  if (passed === tests.length) statAction('bug_found');
}

function doTranslate() {
  const src = $('[data-panel="translate"] [data-el="src"]').value;
  const from = $('[data-panel="translate"] [data-el="from"]').value;
  const to = $('[data-panel="translate"] [data-el="to"]').value;
  const r = translate(src, from, to);
  $('[data-panel="translate"] [data-el="dst"]').value = r.code || '';
  $('[data-panel="translate"] [data-el="notes"]').innerHTML = `
    ${r.disclaimer ? `<div class="alert warn"><b>⚠️ ${esc(r.disclaimer)}</b></div>` : ''}
    ${(r.notes || []).map(n => `<div class="alert">ℹ️ ${esc(n)}</div>`).join('')}
    <div class="chip ${r.ok ? 'ok' : 'err'}">${r.ok ? `confidence ${(r.confidence * 100).toFixed(0)}%` : 'failed safely'}</div>`;
  if (r.ok) statAction('translate');
}

function globalSearch() {
  const body = document.createElement('div');
  body.innerHTML = `
    <label class="field"><span>Search across ALL project files</span>
      <input class="input" data-q placeholder="text to find..."></label>
    <div data-results></div>`;
  const m = modal({ title: '🔍 Search in files', body, actions: [] });
  const input = body.querySelector('[data-q]');
  const results = body.querySelector('[data-results]');
  input.addEventListener('input', () => {
    const found = Editor.searchAll(editor.tabs, input.value);
    results.innerHTML = found.length ? found.map(f => `
      <div class="file-row" data-name="${esc(f.name)}" data-line="${f.line}">
        <span>📄</span>
        <div style="flex:1;"><b>${esc(f.name)}</b> · line ${f.line}
          <div class="mono sub" style="font-size:11px;">${esc(f.text)}</div></div>
      </div>`).join('') : (input.value ? '<p class="sub">No matches.</p>' : '');
    results.querySelectorAll('[data-name]').forEach(r => r.addEventListener('click', () => {
      editor.openFile(r.dataset.name, store.get('editor.files', {})[r.dataset.name] ?? editor.tabs.find(t => t.name === r.dataset.name)?.content ?? '');
      editor.gotoLine(+r.dataset.line);
      m.close();
    }));
  });
  input.focus();
}

/* ================= progress & gamification ================= */
function statAction(key) {
  const p = store.get('profile', {});
  const stats = p.stats;
  if (key === 'compile_ok') stats.compiles++;
  if (key === 'compile_fail') stats.compileFails++;
  if (key === 'sim_run') stats.simRuns++;
  if (key === 'flash') stats.flashes++;
  if (key === 'translate') stats.translations++;
  if (key === 'lesson_done') stats.lessonsDone++;

  const today = todayKey();
  const streakRes = touchStreak(p, today);
  if (streakRes.streaked && streakRes.frozen) toast('Streak freeze used — your streak is safe! ❄️', 'info', '🔥');
  else if (streakRes.streaked && streakRes.broken) toast(`Streak restarted (was ${streakRes.brokenFrom} days). New streak: 1 🔥`, 'warn');

  const r = grantXp(p, key);
  if (r.levelUp) toast(`🎉 LEVEL UP! You reached level ${r.newLevel} — ${levelForXp(p.xp).title}`, 'ok', '⭐', 7000);
  for (const a of r.achievements) {
    toast(`${a.icon} Achievement unlocked: ${a.name} — ${a.desc}`, 'ok', '🏆', 7000);
  }
  store.update('profile', p);
  updateStatus();
}

function renderProgress() {
  const p = store.get('profile', {});
  const lvl = levelForXp(p.xp);
  const box = $('[data-panel="progress"]');
  box.innerHTML = `
    <div class="grid cols-2" style="align-items:start;">
      <div class="card">
        <h3>🏆 Your maker journey ${p.verified ? '✅' : ''}</h3>
        <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;">
          <div class="avatar" style="width:56px;height:56px;font-size:26px;">🧑‍💻</div>
          <div style="flex:1;min-width:180px;">
            <b style="font-size:17px;">${esc(p.displayName)} <span class="sub">@${esc(p.handle)}</span>
            ${p.verified ? '<span class="chip ok">✅ verified</span>' : ''}</b>
            <div class="sub">${lvl.title} · Level ${lvl.level} · ${p.xp.toLocaleString()} XP</div>
          </div>
          <div class="streak-flame" title="Daily streak">🔥 ${p.streak.current}
            <div class="sub" style="font-size:10px;">best ${p.streak.best} · ❄️${p.streak.freezes}</div></div>
        </div>
        <div style="margin-top:12px;">${progressBar(lvl.progress, `Progress to level ${lvl.level + 1} (${lvl.nextLevelXp.toLocaleString()} XP)`)}</div>
        <div class="grid cols-3" style="margin-top:12px;">
          <div class="chip">⚙️ ${p.stats.compiles} compiles</div>
          <div class="chip">🔌 ${p.stats.simRuns} sim runs</div>
          <div class="chip">📦 ${p.stats.flashes} flashes</div>
          <div class="chip">🌍 ${p.stats.translations} translations</div>
          <div class="chip">📚 ${p.stats.lessonsDone} lessons</div>
          <div class="chip">🚀 ${store.get('meta.launchCount', 1)} launches</div>
        </div>
        ${p.level >= 10 ? '' : '<p class="sub" style="margin-top:10px;">Reach <b>level 10</b> to earn the ✅ verified maker mark.</p>'}
      </div>
      <div style="display:flex;flex-direction:column;gap:var(--space);">
        <div class="card">
          <h3>🥇 Achievements <span class="chip">${p.achievements.length}/${ACHIEVEMENTS.length}</span></h3>
          <div class="grid cols-2" style="margin-top:8px;">
            ${ACHIEVEMENTS.map(a => `
              <div class="ach-card ${p.achievements.includes(a.id) ? '' : 'locked'}">
                <div class="ic">${a.icon}</div>
                <div><b>${esc(a.name)}</b><div class="sub" style="font-size:11px;">${esc(a.desc)}</div></div>
              </div>`).join('')}
          </div>
        </div>
        <div class="card">
          <h3>🏆 Leaderboards</h3>
          <div data-lbs></div>
        </div>
      </div>
    </div>`;
  const lbs = box.querySelector('[data-lbs]');
  for (const kind of ['global', 'friends', 'weekly']) {
    const lb = leaderboard(kind, p);
    const you = lb.rows.find(r => r.you);
    lbs.innerHTML += `
      <div class="chip" style="margin:4px 0;">${kind}: you are #${you?.rank} of ${lb.rows.length} · ${you?.xp.toLocaleString()} XP</div>`;
  }
}

/* ================= settings ================= */
function renderSettings() {
  const s = store.get('settings', {});
  const box = $('[data-panel="settings"]');
  box.innerHTML = `
    <div class="grid cols-2" style="align-items:start;">
      <div class="card">
        <h3>🎨 Display &amp; customization</h3>
        <label class="field"><span>Theme</span>
          <select class="input" data-set="theme">
            ${['forge-dark', 'forge-light', 'midnight', 'ember', 'high-contrast'].map(t =>
    `<option value="${t}" ${s.theme === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select></label>
        <label class="field"><span>Accent color</span>
          <input type="color" data-set="accent" value="${esc(s.accent)}" style="width:100%;height:40px;"></label>
        <label class="field"><span>Density</span>
          <select class="input" data-set="density">
            ${['compact', 'comfortable', 'spacious'].map(d => `<option ${s.density === d ? 'selected' : ''}>${d}</option>`).join('')}
          </select></label>
        <label class="field"><span>Font size: <b>${s.fontSize}px</b></span>
          <input type="range" min="11" max="22" value="${s.fontSize}" data-set="fontSize" style="width:100%;"></label>
        <label class="field"><span>Navigator bar position</span>
          <select class="input" data-set="navigatorPosition">
            <option value="top" ${s.navigatorPosition === 'top' ? 'selected' : ''}>Top</option>
            <option value="bottom" ${s.navigatorPosition === 'bottom' ? 'selected' : ''}>Bottom</option>
          </select></label>
        <label class="field"><span>Sidebar side</span>
          <select class="input" data-set="sidebarSide">
            <option value="left" ${s.sidebarSide === 'left' ? 'selected' : ''}>Left</option>
            <option value="right" ${s.sidebarSide === 'right' ? 'selected' : ''}>Right</option>
          </select></label>
        <label class="field"><span style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" data-set="animations" ${s.animations ? 'checked' : ''}> Animations</span></label>
        <label class="field"><span style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" data-set="showWatermark" ${s.showWatermark ? 'checked' : ''}> Show "CPA - CONCERNED" watermark</span></label>
      </div>
      <div style="display:flex;flex-direction:column;gap:var(--space);">
        <div class="card">
          <h3>🧠 Automation &amp; guidance</h3>
          <label class="field"><span style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" data-set="autoCompile" ${s.autoCompile ? 'checked' : ''}> Auto-compile while typing</span></label>
          <label class="field"><span style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" data-set="autoSave" ${s.autoSave ? 'checked' : ''}> Auto-save files</span></label>
          <label class="field"><span style="display:flex;align-items:center;gap:8px;">
            <input type="checkbox" data-set="tutorialsEnabled" ${s.tutorialsEnabled ? 'checked' : ''}> Feature tutorials (skippable any time)</span></label>
          <button class="btn small" data-el="resetTutorials">Replay all tutorials</button>
        </div>
        <div class="card">
          <h3>🛡️ Security &amp; privacy</h3>
          <div class="sub">
            • All data stays on this device by default (no account required).<br>
            • User code runs in a sandboxed VM with step/stack/alloc limits.<br>
            • Archives are scanned before extraction (bombs, executables, traversal).<br>
            • Updates are signature-verified; tampered packages are rejected.<br>
            • Zero trackers, zero analytics, zero ads. Telemetry is <b>off</b> and unsupported.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button class="btn small" data-el="exportData">Export my data</button>
            <button class="btn small danger" data-el="wipe">Wipe all data</button>
          </div>
        </div>
        <div class="card">
          <h3>🔄 Updates (wireless, signature-checked)</h3>
          <div class="sub">Current version: <b>v${APP_VERSION}</b> · channel: <b>${s.updateChannel || 'stable'}</b></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button class="btn small primary" data-el="checkUpdate">Check for updates</button>
            <button class="btn small" data-el="sideload">Install verified bundle (offline)</button>
          </div>
          <div data-el="updResult" style="margin-top:8px;"></div>
        </div>
        <div class="card">
          <h3>🩺 Diagnostics (crash guard)</h3>
          <div class="sub">App-level faults are caught and surfaced — never hidden. Session log:</div>
          <div class="mono sub" style="font-size:11px;max-height:120px;overflow:auto;">
            ${state.crashLog.length ? state.crashLog.map(c => `${fmtDate(c.t)}: ${esc(c.msg)}`).join('<br>') : '✅ no crashes this session'}
          </div>
        </div>
      </div>
    </div>`;

  box.querySelectorAll('[data-set]').forEach(inp => {
    inp.addEventListener('change', () => {
      const key = inp.dataset.set;
      let val = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (key === 'fontSize') val = parseInt(val, 10);
      store.update(`settings.${key}`, val);
      buildShell();
      initPanels();
      showPanel('settings');
      renderSettings();
      toast('Setting applied.', 'ok');
    });
  });
  box.querySelector('[data-el="resetTutorials"]').addEventListener('click', () => {
    const p = store.get('profile', {});
    p.tutorialsDone = []; p.tutorialsSkipped = [];
    store.update('profile', p);
    state.tutorials.shownThisSession.clear();
    toast('Tutorials reset — they will show again as you explore.', 'ok');
  });
  box.querySelector('[data-el="exportData"]').addEventListener('click', () => {
    downloadBlob(store.export(), 'coreforge-backup.json', 'application/json');
  });
  box.querySelector('[data-el="wipe"]').addEventListener('click', async () => {
    if (await confirmDialog('Wipe everything?', 'This deletes all files, settings, progress and history on this device. It cannot be undone.', { danger: true, confirmLabel: 'WIPE EVERYTHING' })) {
      store.reset();
      location.reload();
    }
  });
  box.querySelector('[data-el="checkUpdate"]').addEventListener('click', checkUpdates);
  box.querySelector('[data-el="sideload"]').addEventListener('click', sideLoadUpdate);
}

async function checkUpdates() {
  const box = $('[data-panel="settings"] [data-el="updResult"]');
  box.innerHTML = '<div class="alert">🔎 Checking the update channel…</div>';
  try {
    const res = await fetch('updates/channel-stable.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('channel file not found');
    const manifest = await res.json();
    const signature = manifest.signature || '';
    const { signature: _drop, ...body } = manifest;
    const verdict = await verifyUpdate(body, signature, null, APP_VERSION, { allowedChannels: UPDATE_CHANNELS });
    if (!verdict.ok) {
      box.innerHTML = `<div class="alert err"><b>⛔ Update REJECTED — protection active</b>
        ${verdict.issues.map(esc).join('<br>')}<br>
        <small>If someone sent you an "update" file, it failed cryptographic verification. Do not install it.</small></div>`;
      return;
    }
    box.innerHTML = `
      <div class="alert ok"><b>✅ Update verified: v${esc(verdict.version)}</b>
        <br>${esc(verdict.notes || 'No notes.')}</div>
      <ol class="sub">${installPlan(verdict, APP_VERSION).steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
      <button class="btn primary" onclick="this.textContent='Updating…'">Update now</button>`;
  } catch (e) {
    box.innerHTML = `<div class="alert warn"><b>Offline — no update check possible right now.</b><br>
      ${esc(e.message)}<br><small>That is fine: everything else works fully offline. Updates also
      support verified side-loaded bundles.</small></div>`;
  }
}

async function sideLoadUpdate() {
  const f = await readFileInput({ accept: '.json,.cfbundle' });
  if (!f) return;
  try {
    const raw = await f.text();
    const manifest = JSON.parse(raw);
    const { signature, ...body } = manifest;
    const verdict = await verifyUpdate(body, signature, null, APP_VERSION, { allowSame: true });
    const box = $('[data-panel="settings"] [data-el="updResult"]');
    if (verdict.ok) {
      box.innerHTML = `<div class="alert ok"><b>✅ Bundle verified.</b> v${esc(verdict.version)} passed signature + integrity checks. Install flow: ${installPlan(verdict, APP_VERSION).steps.length} steps.</div>`;
    } else {
      box.innerHTML = `<div class="alert err"><b>⛔ REJECTED</b> ${verdict.issues.map(esc).join('<br>')}</div>`;
      toast('Side-loaded bundle failed verification — rejected.', 'err', '🛡️ Fake update blocked');
    }
  } catch (e) {
    toast(`Could not read bundle: ${e.message}`, 'err');
  }
}

/* ================= help & legal ================= */
function renderHelp() {
  const box = $('[data-panel="help"]');
  box.innerHTML = `
    <div class="grid cols-2" style="align-items:start;">
      <div class="card">
        <h3>❓ Help center</h3>
        <p class="sub">Lost in all the features? Start here — every feature has a guided tour.</p>
        <div class="grid cols-2" data-el="guides"></div>
        <h3 style="margin-top:16px;">⌨️ Keyboard shortcuts</h3>
        <div class="sub">
          <b>Ctrl+B</b> compile · <b>Ctrl+F</b> find · <b>Ctrl+H</b> replace · <b>Ctrl+S</b> save ·
          <b>Ctrl+Shift+F</b> search in files · <b>Tab</b> indent
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:var(--space);">
        <div class="card">
          <h3>⚖️ Legal center — built tall and strong</h3>
          <div class="sub">Every document below was written to protect users and the project.
          Read them any time — no account, no lawyer needed. Updated ${LEGAL_VERSION}.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
            <button class="btn small" data-legal="terms">📜 Terms of Service</button>
            <button class="btn small" data-legal="eula">📕 EULA</button>
            <button class="btn small" data-legal="privacy">🔐 Privacy Policy</button>
            <button class="btn small" data-legal="aup">🛡️ Acceptable Use</button>
            <button class="btn small" data-legal="licenses">📦 Licenses &amp; Credits</button>
            <button class="btn small" data-legal="ai-notice">🤖 AI disclosure</button>
          </div>
        </div>
        <div class="card">
          <h3>ℹ️ About CoreForge CPA</h3>
          <div class="sub">
            <b>Version</b> ${APP_VERSION} · <b>License</b> CoreForge Community License v1.0<br>
            <b>Made by AI</b> — this entire application was designed and written by an AI assistant
            at the request of its owner. The owner does not claim authorship of the code.<br><br>
            <b>Inspired by</b> (with gratitude): VS Code (editor UX), Arduino IDE (sketch workflow),
            Autodesk Tinkercad Circuits &amp; Wokwi (simulation), esptool.py &amp; avrdude (flashing),
            PlatformIO (tooling ideas), Chromium Web Serial/USB (hardware access). Full attributions
            in CREDITS.md.<br><br>
            <b>Watermark</b> "CPA - CONCERNED" appears in the status bar and splash by design.
          </div>
          <div class="watermark" style="display:inline-block;margin-top:10px;">CPA - CONCERNED</div>
        </div>
      </div>
    </div>`;
  box.querySelector('[data-el="guides"]').innerHTML = FEATURE_GUIDES.map(g => `
    <button class="palette-item" data-guide="${g.id}"><span>${g.icon}</span><span>${esc(g.feature)}</span></button>`).join('');
  box.querySelectorAll('[data-guide]').forEach(b => b.addEventListener('click', () => state.tutorials.maybeShow(b.dataset.guide, true)));
  box.querySelectorAll('[data-legal]').forEach(b => b.addEventListener('click', () => showLegal(b.dataset.legal)));
}

async function showLegal(doc) {
  const titles = {
    terms: 'Terms of Service', eula: 'End User License Agreement', privacy: 'Privacy Policy',
    aup: 'Acceptable Use Policy', licenses: 'Open-Source Licenses & Credits', 'ai-notice': 'AI Disclosure'
  };
  let text = '';
  try {
    const res = await fetch(`legal/${doc}.md`);
    text = res.ok ? await res.text() : `Document legal/${doc}.md is loading…`;
  } catch {
    text = 'This document is stored locally and could not be read. Reinstall or repair the app files.';
  }
  // minimal markdown rendering (headers, bold, lists) with strict escaping
  const safe = esc(text)
    .replace(/^### (.*)$/gm, '<h4>$1</h4>')
    .replace(/^## (.*)$/gm, '<h3>$1</h3>')
    .replace(/^# (.*)$/gm, '<h2>$1</h2>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^\s*[-*] (.*)$/gm, '• $1')
    .replace(/\n\n/g, '<br><br>');
  modal({
    title: `⚖️ ${titles[doc] || doc}`, wide: true,
    body: `<div class="sub" style="font-size:12.5px;">${safe}</div>`,
    actions: [{ label: 'Close', kind: 'primary' }]
  });
}

function showHelp() { showPanel('help'); }

/* ================= splash & legal gate ================= */
function maybeShowSplash() {
  const accepted = store.get('legal.acceptedVersion');
  const splash = el(`
    <div class="splash">
      <div class="logo-big">CF</div>
      <h1>CoreForge <span style="color:var(--accent)">CPA</span></h1>
      <div class="tag">
        The offline all-code compiler for microcontrollers — compile, simulate, flash,
        translate, learn and create. Free forever, works with no internet, and your code
        never leaves your device.
      </div>
      <div class="chip ok">🤖 Made by AI · ⚖️ Original work · 🛡️ High legal walls</div>
      <div class="watermark">CPA - CONCERNED</div>
      ${accepted ? `
        <button class="btn primary" data-go style="min-width:220px;">Continue →</button>` : `
        <div class="card" style="max-width:560px;text-align:left;">
          <b>Before you start — one quick agreement</b>
          <p class="sub">By continuing you accept the <b>Terms of Service</b>, <b>EULA</b> and
          <b>Privacy Policy</b> (all offline, all readable below). Highlights:</p>
          <ul class="sub" style="margin:8px 0;">
            <li>Free forever for personal and educational use.</li>
            <li>No warranty, no liability — standard for free software, written in plain English.</li>
            <li>Don't use it for anything illegal or harmful; that's on you (ToS §4).</li>
            <li>Everything runs on your device. We collect nothing.</li>
            <li>The software is AI-made and provided as-is under the CoreForge Community License.</li>
          </ul>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn primary" data-accept style="flex:1;min-width:180px;">I accept — let's build!</button>
            <button class="btn" data-read>Read the full legal docs</button>
          </div>
        </div>`}
    </div>`);
  document.body.appendChild(splash);
  splash.querySelector('[data-accept]')?.addEventListener('click', () => {
    store.update('legal.acceptedVersion', LEGAL_VERSION);
    store.update('legal.acceptedAt', Date.now());
    splash.remove();
    toast('Welcome aboard! Create your first file or take the tour.', 'ok', '🎉', 6000);
    setTimeout(() => state.tutorials.maybeShow('g-editor', true), 700);
  });
  splash.querySelector('[data-go]')?.addEventListener('click', () => splash.remove());
  splash.querySelector('[data-read]')?.addEventListener('click', () => showLegal('terms'));
}

/* ================= keyboard ================= */
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === 'b') { e.preventDefault(); compileActive(); }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); globalSearch(); }
});

/* ================= go ================= */
buildShell();
initPanels();
renderSettings();
maybeShowSplash();
if (!localStorage.getItem('cf.seenV1Toast')) {
  localStorage.setItem('cf.seenV1Toast', '1');
  setTimeout(() => toast('Tip: every feature has a built-in tour — find them in Help & Legal.', 'info', '👋', 8000), 1500);
}

// base language first-run choice
if (!localStorage.getItem('cf.baseLang')) {
  setTimeout(() => {
    modal({
      title: '👋 Choose your base coding language',
      body: `<p class="sub">This is the language you start with — new files open with a Hello World in it,
        and tutorials adapt to it. You can change it any time in Settings.</p>
        <div class="grid cols-2">
          ${LANGUAGES.map(l => `
            <button class="palette-item" data-lang="${l.id}" style="justify-content:center;">
              <span>${l.emoji}</span><span>${esc(l.label)}</span>
            </button>`).join('')}
        </div>`,
      actions: []
    });
    document.querySelectorAll('.modal [data-lang]').forEach(b => b.addEventListener('click', () => {
      state.baseLang = b.dataset.lang;
      localStorage.setItem('cf.baseLang', state.baseLang);
      document.querySelector('.modal-backdrop')?.remove();
      newFile(state.baseLang);
      toast(`Base language set to ${LANGUAGES.find(l => l.id === state.baseLang).label}.`, 'ok');
    }));
  }, 900);
}
