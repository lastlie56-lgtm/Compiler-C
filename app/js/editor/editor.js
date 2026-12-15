/* CoreForge CPA — code editor: tabbed files, line gutter, live syntax highlighting,
 * search & replace, find-in-files hook, diagnostic gutter marks.
 * Overlay approach: transparent textarea over highlighted <pre> (robust + accessible).
 * Editor craft inspired by VS Code & CodeMirror (credited in CREDITS.md). */
import { highlight, detectLanguage } from './highlight.js';
import { esc, debounce, uid } from '../core/util.js';

const MAX_FILE_BYTES = 2 * 1024 * 1024; // keep highlighting fast on phones

export class Editor {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.tabs = [];          // { id, name, content, lang, dirty }
    this.activeId = null;
    this.diags = [];
    this.findState = { open: false, matches: [], index: -1 };
    this.render();
    this.bind();
  }

  render() {
    this.root.innerHTML = `
      <div class="editor-wrap">
        <div class="editor-tabs" data-el="tabs"></div>
        <div class="find-bar" data-el="findbar">
          <input class="input" data-el="find" placeholder="Find (Ctrl+F)" spellcheck="false">
          <input class="input" data-el="replace" placeholder="Replace with" spellcheck="false">
          <button class="btn small" data-el="findNext">Next</button>
          <button class="btn small" data-el="replaceOne">Replace</button>
          <button class="btn small" data-el="replaceAll">All</button>
          <button class="btn small ghost" data-el="findClose">✕</button>
          <span class="chip" data-el="findCount">0 results</span>
        </div>
        <div class="editor-box">
          <div class="gutter" data-el="gutter"></div>
          <div class="code-scroll" data-el="scroll">
            <pre class="code-layer" data-el="layer" aria-hidden="true"></pre>
            <textarea class="code-input" data-el="input" spellcheck="false" autocapitalize="off"
              autocomplete="off" autocorrect="off" wrap="off" aria-label="Code editor"></textarea>
          </div>
        </div>
      </div>`;
    this.el = Object.fromEntries(
      [...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e])
    );
  }

  bind() {
    const input = this.el.input;
    input.addEventListener('input', () => {
      const tab = this.active();
      if (!tab) return;
      if (input.value.length > MAX_FILE_BYTES) {
        this.toast('File is very large — syntax highlighting pauses at 2 MB to keep things fast.', 'warn');
      }
      tab.content = input.value;
      tab.dirty = true;
      this.paint();
      this.renderTabs();
      this.opts.onChange?.(tab);
    });
    input.addEventListener('scroll', () => this.syncScroll());
    this.el.scroll.addEventListener('scroll', () => this.syncScroll());
    input.addEventListener('keydown', (e) => this.onKey(e));
    input.addEventListener('click', () => this.opts.onCursor?.(this.cursorInfo()));
    input.addEventListener('keyup', debounce(() => this.opts.onCursor?.(this.cursorInfo()), 300));

    this.el.find.addEventListener('input', () => this.runFind());
    this.el.findNext.addEventListener('click', () => this.findNext());
    this.el.replaceOne.addEventListener('click', () => this.replaceOne());
    this.el.replaceAll.addEventListener('click', () => this.replaceAll());
    this.el.findClose.addEventListener('click', () => this.toggleFind(false));
    this.el.tabs.addEventListener('click', (e) => {
      const tabEl = e.target.closest('.etab');
      if (!tabEl) return;
      if (e.target.classList.contains('close')) {
        this.closeTab(tabEl.dataset.id);
      } else {
        this.activate(tabEl.dataset.id);
      }
    });
    this.el.gutter.addEventListener('click', (e) => {
      const gl = e.target.closest('.gl');
      if (gl) this.gotoLine(+gl.dataset.line);
    });
  }

  onKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'f') { e.preventDefault(); this.toggleFind(true, false); }
    if (mod && e.key === 'h') { e.preventDefault(); this.toggleFind(true, true); }
    if (mod && e.key === 's') { e.preventDefault(); this.opts.onSave?.(this.active()); }
    if (e.key === 'Tab') {
      e.preventDefault();
      const t = this.el.input;
      const s = t.selectionStart, en = t.selectionEnd;
      t.setRangeText('    ', s, en, 'end');
      t.dispatchEvent(new Event('input'));
    }
    if (e.key === 'Escape') this.toggleFind(false);
  }

  toast(msg, kind) { this.opts.onToast?.(msg, kind); }

  /* ---------------- tabs & files ---------------- */
  active() { return this.tabs.find(t => t.id === this.activeId) || null; }

  openFile(name, content, lang, { activate = true } = {}) {
    const existing = this.tabs.find(t => t.name === name);
    if (existing) {
      existing.content = content;
      if (activate) this.activate(existing.id);
      return existing;
    }
    const tab = {
      id: uid('tab'), name,
      content: String(content ?? ''),
      lang: lang || detectLanguage(name),
      dirty: false
    };
    this.tabs.push(tab);
    if (activate) this.activate(tab.id);
    this.renderTabs();
    return tab;
  }

  closeTab(id) {
    const idx = this.tabs.findIndex(t => t.id === id);
    if (idx < 0) return;
    this.tabs.splice(idx, 1);
    if (this.activeId === id) {
      const next = this.tabs[Math.min(idx, this.tabs.length - 1)];
      this.activeId = next ? next.id : null;
    }
    if (!this.tabs.length) this.opts.onEmpty?.();
    this.renderTabs();
    this.paint();
  }

  activate(id) {
    this.activeId = id;
    this.renderTabs();
    const tab = this.active();
    if (tab) {
      this.el.input.value = tab.content;
      this.el.input.readOnly = false;
    }
    this.paint();
    this.opts.onActivate?.(tab);
  }

  setValue(content) {
    const tab = this.active();
    if (!tab) return;
    tab.content = String(content ?? '');
    tab.dirty = true;
    this.el.input.value = tab.content;
    this.paint();
    this.renderTabs();
    this.opts.onChange?.(tab);
  }

  getValue() { return this.active()?.content ?? ''; }
  getLanguage() { return this.active()?.lang ?? 'c'; }
  getName() { return this.active()?.name ?? ''; }

  renderTabs() {
    this.el.tabs.innerHTML = this.tabs.map(t => `
      <div class="etab ${t.id === this.activeId ? 'active' : ''}" data-id="${t.id}">
        ${t.dirty ? '<i class="dirty" title="Unsaved"></i>' : ''}
        <span>${esc(t.name)}</span>
        <button class="close" title="Close">✕</button>
      </div>`).join('') + `
      <button class="icon-btn" data-el="newtab" title="New file" style="width:28px;height:28px;font-size:13px;margin:0 4px 4px;">＋</button>`;
    this.el.tabs.querySelector('[data-el="newtab"]')?.addEventListener('click', () => this.opts.onNewFile?.());
  }

  /* ---------------- painting ---------------- */
  paint() {
    const tab = this.active();
    const src = this.el.input.value;
    const layer = this.el.layer;
    if (!tab || src.length > MAX_FILE_BYTES) {
      layer.textContent = src; // plain text fallback for huge files
    } else {
      layer.innerHTML = highlight(src, tab.lang) + '\n';
    }
    this.renderGutter(src);
    this.syncScroll();
    if (this.findState.open) this.runFind();
  }

  syncScroll() {
    const s = this.el.scroll;
    this.el.layer.style.transform = `translate(${-s.scrollLeft}px, ${-s.scrollTop}px)`;
    this.el.input.style.transform = `translate(${-s.scrollLeft}px, ${-s.scrollTop}px)`;
    this.el.gutter.style.transform = `translateY(${-s.scrollTop}px)`;
  }

  renderGutter(src) {
    const lines = src.split('\n').length;
    const marks = new Map();
    for (const d of this.diags) {
      const cur = marks.get(d.line);
      if (!cur || d.severity === 'error') marks.set(d.line, d.severity);
    }
    let html = '';
    for (let i = 1; i <= lines; i++) {
      const sev = marks.get(i);
      html += `<div class="gl ${sev === 'error' ? 'err-line' : sev === 'warning' ? 'warn-line' : ''}" data-line="${i}">${i}</div>`;
    }
    this.el.gutter.innerHTML = html;
  }

  markDiagnostics(diags) {
    this.diags = diags || [];
    this.paint();
  }

  gotoLine(line) {
    const src = this.el.input.value;
    const lines = src.split('\n');
    let pos = 0;
    for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
    this.el.input.focus();
    this.el.input.setSelectionRange(pos, pos + (lines[line - 1]?.length ?? 0));
    const lineHeight = parseFloat(getComputedStyle(this.el.input).lineHeight) || 22;
    this.el.scroll.scrollTop = Math.max(0, (line - 3) * lineHeight);
    this.opts.onCursor?.(this.cursorInfo());
  }

  cursorInfo() {
    const src = this.el.input.value.slice(0, this.el.input.selectionStart);
    const lines = src.split('\n');
    return { line: lines.length, col: lines[lines.length - 1].length + 1 };
  }

  /* ---------------- find & replace ---------------- */
  toggleFind(open, withReplace) {
    this.findState.open = open;
    this.el.findbar.classList.toggle('open', open);
    if (open) {
      this.el.findbar.querySelector('[data-el="replace"]').style.display = withReplace ? '' : 'none';
      const sel = this.el.input.value.slice(this.el.input.selectionStart, this.el.input.selectionEnd);
      if (sel && !/\n/.test(sel)) this.el.find.value = sel;
      this.el.find.focus();
      this.el.find.select();
      this.runFind();
    }
  }

  runFind() {
    const q = this.el.find.value;
    const src = this.el.input.value;
    this.findState.matches = [];
    if (q) {
      const lower = src.toLowerCase(), ql = q.toLowerCase();
      let i = lower.indexOf(ql);
      while (i >= 0 && this.findState.matches.length < 5000) {
        this.findState.matches.push(i);
        i = lower.indexOf(ql, i + Math.max(1, q.length));
      }
    }
    this.findState.index = -1;
    this.el.findCount.textContent = `${this.findState.matches.length} result${this.findState.matches.length === 1 ? '' : 's'}`;
  }

  findNext() {
    const m = this.findState.matches;
    if (!m.length) return;
    this.findState.index = (this.findState.index + 1) % m.length;
    const pos = m[this.findState.index];
    this.el.input.focus();
    this.el.input.setSelectionRange(pos, pos + this.el.find.value.length);
    const before = this.el.input.value.slice(0, pos).split('\n').length;
    const lineHeight = parseFloat(getComputedStyle(this.el.input).lineHeight) || 22;
    this.el.scroll.scrollTop = Math.max(0, (before - 3) * lineHeight);
  }

  replaceOne() {
    const pos = this.findState.matches[this.findState.index];
    if (pos === undefined) { this.findNext(); return; }
    this.el.input.setSelectionRange(pos, pos + this.el.find.value.length);
    this.el.input.setRangeText(this.el.replace.value, pos, pos + this.el.find.value.length, 'end');
    this.el.input.dispatchEvent(new Event('input'));
    this.runFind();
  }

  replaceAll() {
    const q = this.el.find.value;
    if (!q) return;
    const count = this.findState.matches.length;
    this.el.input.value = this.el.input.value.split(q).join(this.el.replace.value);
    this.el.input.dispatchEvent(new Event('input'));
    this.runFind();
    this.toast(`Replaced ${count} occurrence${count === 1 ? '' : 's'}.`, 'ok');
  }

  /** Find-in-files: returns [{name, line, text}] for the global search. */
  static searchAll(tabs, query) {
    const q = String(query || '').toLowerCase();
    const out = [];
    if (!q) return out;
    for (const t of tabs) {
      t.content.split('\n').forEach((ln, i) => {
        if (ln.toLowerCase().includes(q)) {
          out.push({ name: t.name, line: i + 1, text: ln.trim().slice(0, 140) });
        }
      });
      if (out.length > 400) break;
    }
    return out;
  }
}
