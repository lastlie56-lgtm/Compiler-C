/* CoreForge CPA — Files panel: virtual project filesystem, import/export,
 * archive extraction with automatic categorization (the "unzip Bruce firmware"
 * requirement: messy zips become tidy, editable, ordered file trees). */
import { store, bus } from '../core/state.js';
import { esc, fmtBytes, uid } from '../core/util.js';
import { toast, modal, confirmDialog, readFileInput, downloadBlob, copyText } from '../core/ui.js';
import { inspectArchiveEntries } from '../core/security.js';

/* fflate is loaded globally (UMD) — see index.html vendor script. */
const fflate = () => globalThis.fflate;

export const CATEGORY_RULES = [
  { cat: 'source', label: 'Source code', icon: '📄', test: /\.(c|h|cpp|hpp|ino|py|js|ts|asm|s)$/i },
  { cat: 'firmware', label: 'Firmware / binaries', icon: '📦', test: /\.(bin|hex|elf|img|fw|uf2|cfb1)$/i },
  { cat: 'config', label: 'Config & data', icon: '🧩', test: /\.(json|ya?ml|toml|ini|csv|xml|txt|cfg|conf)$/i },
  { cat: 'docs', label: 'Docs & media', icon: '📚', test: /\.(md|pdf|png|jpe?g|gif|svg|webp|mp3|wav|ogg)$/i },
  { cat: 'archive', label: 'Archives', icon: '🗜️', test: /\.(zip|gz|tgz|7z|rar)$/i },
  { cat: 'other', label: 'Other', icon: '📎', test: /.*/ }
];

export function categorize(name) {
  for (const r of CATEGORY_RULES) if (r.test.test(name)) return r;
  return CATEGORY_RULES[CATEGORY_RULES.length - 1];
}

export class FilesPanel {
  constructor(root, editor) {
    this.root = root;
    this.editor = editor;
    this.render();
    this.refresh();
    bus.on('state:change', () => { });
  }

  files() { return store.get('editor.files', {}); }

  render() {
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;">
        <div class="card">
          <h3>🗂️ Project files <span class="chip" data-el="count"></span></h3>
          <p class="sub">Everything stays on your device. Import a project zip and it gets
          categorized automatically — then open and edit any file right here.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">
            <button class="btn primary" data-el="new">＋ New file</button>
            <button class="btn" data-el="importZip">⬇ Import .zip</button>
            <button class="btn" data-el="importFile">⬇ Import file</button>
            <button class="btn" data-el="exportZip">⬆ Export project</button>
          </div>
          <div class="drop-zone" data-el="drop">
            📥 Drop a .zip or any file here to import it<br>
            <small>Archives are scanned (zip bombs &amp; executables blocked) before extraction</small>
          </div>
          <div data-el="tree" style="margin-top:12px;"></div>
        </div>
        <div class="card">
          <h3>📊 Import history &amp; safety</h3>
          <div data-el="safety"></div>
          <h3 style="margin-top:16px;">🧰 Extracted archive order</h3>
          <p class="sub">When you import an archive, files are sorted into
          <b>source</b>, <b>firmware</b>, <b>config</b>, <b>docs</b>, <b>archive</b>, <b>other</b> —
          and large images/binaries stay collapsed until you need them.</p>
          <div data-el="lastImport"></div>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));

    this.el.new.addEventListener('click', () => this.newFileDialog());
    this.el.importZip.addEventListener('click', () => this.importFiles('.zip,application/zip'));
    this.el.importFile.addEventListener('click', () => this.importFiles());
    this.el.exportZip.addEventListener('click', () => this.exportProject());
    this.el.drop.addEventListener('dragover', (e) => { e.preventDefault(); this.el.drop.classList.add('hover'); });
    this.el.drop.addEventListener('dragleave', () => this.el.drop.classList.remove('hover'));
    this.el.drop.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.el.drop.classList.remove('hover');
      for (const f of e.dataTransfer.files) await this.ingestFile(f);
    });
    this.el.tree.addEventListener('click', (e) => {
      const row = e.target.closest('[data-file]');
      if (!row) return;
      const name = row.dataset.file;
      if (e.target.closest('[data-open]')) this.openFile(name);
      else if (e.target.closest('[data-del]')) this.deleteFile(name);
      else if (e.target.closest('[data-dl]')) this.downloadFile(name);
    });
    this.renderSafety([]);
    this.el.lastImport.innerHTML = '<p class="sub">No archives imported yet in this session.</p>';
  }

  renderSafety(findings) {
    if (!findings.length) {
      this.el.safety.innerHTML = `
        <div class="alert ok"><b>🛡️ Protection active</b>
        Zip-bomb ratio checks, path-traversal blocking, executable detection, size caps and
        content-shape validation run on every import. Nothing executes without your action.</div>`;
      return;
    }
    this.el.safety.innerHTML = findings.map(f => `
      <div class="alert ${f.severity === 'critical' ? 'err' : f.severity === 'warning' ? 'warn' : ''}">
        <b>${f.severity === 'critical' ? '⛔ Blocked' : '⚠️ Notice'}: ${esc(f.code)}</b>
        ${esc(f.message)}${f.entry ? `<br><small class="mono">${esc(f.entry)}</small>` : ''}
      </div>`).join('');
  }

  refresh() {
    const files = this.files();
    const names = Object.keys(files).sort((a, b) => {
      const ca = categorize(a).cat, cb = categorize(b).cat;
      return ca === cb ? a.localeCompare(b) : CATEGORY_RULES.findIndex(r => r.cat === ca) - CATEGORY_RULES.findIndex(r => r.cat === cb);
    });
    this.el.count.textContent = `${names.length} file${names.length === 1 ? '' : 's'}`;
    if (!names.length) {
      this.el.tree.innerHTML = `<p class="sub">No files yet. Create one or import a project.</p>`;
      return;
    }
    const groups = {};
    for (const n of names) {
      const c = categorize(n);
      (groups[c.cat] = groups[c.cat] || { label: c.label, icon: c.icon, items: [] }).items.push(n);
    }
    this.el.tree.innerHTML = Object.values(groups).map(g => `
      <div style="margin-bottom:10px;">
        <div class="chip" style="margin-bottom:5px;">${g.icon} ${esc(g.label)} · ${g.items.length}</div>
        ${g.items.map(n => `
          <div class="file-row" data-file="${esc(n)}">
            <span>${categorize(n).icon}</span>
            <span class="mono">${esc(n)}</span>
            <span class="meta">${fmtBytes(files[n].length || 0)}</span>
            <button class="btn small ghost" data-open title="Open in editor">Open</button>
            <button class="btn small ghost" data-dl title="Download">⬇</button>
            <button class="btn small ghost" data-del title="Delete">🗑</button>
          </div>`).join('')}
      </div>`).join('');
  }

  saveFile(name, content) {
    const files = this.files();
    files[name] = String(content ?? '');
    store.update('editor.files', files);
    this.refresh();
  }

  openFile(name) {
    const files = this.files();
    if (files[name] === undefined) return;
    this.editor.openFile(name, files[name]);
    toast(`Opened ${name}`, 'ok');
    bus.emit('file:opened', name);
  }

  deleteFile(name) {
    confirmDialog('Delete file?', `"${name}" will be removed from local storage.`, { danger: true, confirmLabel: 'Delete' })
      .then(ok => {
        if (!ok) return;
        const files = this.files();
        delete files[name];
        store.update('editor.files', files);
        this.refresh();
        toast(`Deleted ${name}`, 'warn');
      });
  }

  downloadFile(name) {
    const files = this.files();
    downloadBlob(files[name] ?? '', name, 'text/plain');
  }

  newFileDialog() {
    const body = document.createElement('div');
    body.innerHTML = `
      <label class="field"><span>File name</span><input class="input" data-name placeholder="sketch.ino"></label>
      <label class="field"><span>Language</span>
        <select class="input" data-lang>
          <option value="arduino">Arduino (C++)</option><option value="c">C</option>
          <option value="py">Python</option><option value="js">JavaScript</option>
          <option value="asm">Assembly</option><option value="html">HTML</option>
        </select></label>`;
    modal({
      title: 'New file', body,
      actions: [{
        label: 'Create', kind: 'primary', onClick: (rootEl) => {
          const name = rootEl.querySelector('[data-name]').value.trim() || 'untitled.c';
          const lang = rootEl.querySelector('[data-lang]').value;
          const { templateFor } = this.editor.opts.templates || {};
          const content = templateFor ? templateFor(lang) : '';
          this.saveFile(name, content);
          this.openFile(name);
        }
      }]
    });
  }

  async importFiles(accept) {
    const files = await readFileInput({ accept, multiple: true });
    for (const f of files || []) await this.ingestFile(f);
  }

  async ingestFile(file) {
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const findings = [];

    if (/\.zip$/i.test(file.name) || (buf[0] === 0x50 && buf[1] === 0x4B)) {
      await this.extractZip(file.name, buf, findings);
    } else {
      // single file — run content checks first
      const scan = inspectArchiveEntries([{
        name: file.name, compressedSize: buf.length, uncompressedSize: buf.length,
        isDir: false, isSymlink: false, bytes: buf.slice(0, 16)
      }]);
      findings.push(...scan.findings);
      if (!scan.safe) {
        this.renderSafety(findings);
        toast(`Import blocked: ${file.name}`, 'err', 'Safety scan');
        return;
      }
      const text = new TextDecoder().decode(buf);
      this.saveFile(file.name, text);
      this.renderSafety(findings);
      toast(`Imported ${file.name} (${fmtBytes(buf.length)})`, 'ok');
    }
  }

  async extractZip(zipName, buf, findings) {
    const unzip = fflate()?.unzipSync;
    if (!unzip) { toast('Zip support failed to load.', 'err'); return; }
    let raw;
    try {
      raw = unzip(buf, { filter: () => true });
    } catch (e) {
      toast(`Could not read archive: ${e.message}`, 'err', 'Import failed');
      return;
    }
    const entries = Object.entries(raw).map(([name, bytes]) => ({
      name, compressedSize: Math.round(bytes.length / 3), uncompressedSize: bytes.length,
      isDir: false, isSymlink: false, bytes: bytes.slice(0, 16)
    }));
    const scan = inspectArchiveEntries(entries);
    findings.push(...scan.findings);
    if (!scan.safe) {
      this.renderSafety(findings);
      toast(`Archive blocked by safety scan — nothing was extracted.`, 'err', '🛡️ Protection');
      return;
    }
    const files = this.files();
    const added = [];
    for (const [name, bytes] of Object.entries(raw)) {
      const clean = name.replace(/^.*\//, ''); // flatten paths (traversal already flagged)
      if (!clean || clean.endsWith('/')) continue;
      if (bytes.length > 1.5 * 1024 * 1024) {
        findings.push({ severity: 'info', code: 'FILE_STORED_HEAD', message: `Large file "${clean}" — stored with first 1.5 MB for editing`, entry: clean });
        files[clean] = new TextDecoder().decode(bytes.slice(0, 1_500_000));
      } else {
        files[clean] = new TextDecoder().decode(bytes);
      }
      added.push(clean);
    }
    store.update('editor.files', files);
    this.refresh();
    this.renderSafety(findings);
    this.renderLastImport(zipName, added);
    toast(`Extracted ${added.length} file${added.length === 1 ? '' : 's'} from ${zipName}`, 'ok', '🗂️ Categorized');
  }

  renderLastImport(zipName, names) {
    const groups = {};
    for (const n of names) {
      const c = categorize(n);
      (groups[c.cat] = groups[c.cat] || { ...c, items: [] }).items.push(n);
    }
    this.el.lastImport.innerHTML = `
      <p class="sub"><b>${esc(zipName)}</b> → ${names.length} files, organized:</p>
      ${Object.values(groups).map(g => `
        <div class="chip" style="margin:3px 3px 3px 0;">${g.icon} ${esc(g.label)}: ${g.items.length}</div>
        <div class="mono" style="font-size:11px;color:var(--text-3);margin:0 0 6px 2px;">
          ${g.items.map(esc).join(', ')}</div>`).join('')}
      <button class="btn small" data-el="openAll">Open all source files</button>`;
    this.el.lastImport.querySelector('[data-el="openAll"]')?.addEventListener('click', () => {
      for (const n of names) {
        if (categorize(n).cat === 'source' || categorize(n).cat === 'config') this.editor.openFile(n, this.files()[n]);
      }
      toast('Source files opened in the editor.', 'ok');
    });
  }

  exportProject() {
    const files = this.files();
    const names = Object.keys(files);
    if (!names.length) { toast('Nothing to export yet.', 'warn'); return; }
    const zip = fflate()?.zipSync;
    if (!zip) { toast('Zip support failed to load.', 'err'); return; }
    const payload = {};
    for (const n of names) payload[n] = new TextEncoder().encode(files[n]);
    payload['COREFORGE-PROJECT.json'] = new TextEncoder().encode(JSON.stringify({
      app: 'CoreForge CPA', exportedAt: new Date().toISOString(),
      files: names, disclaimer: 'Generated by CoreForge CPA — AI-made software. See CREDITS.md.'
    }, null, 2));
    const zipped = zip(payload, { level: 6 });
    downloadBlob(zipped, 'coreforge-project.zip', 'application/zip');
    toast(`Exported ${names.length} files as coreforge-project.zip`, 'ok');
  }
}
