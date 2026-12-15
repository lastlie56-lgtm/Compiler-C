/* CoreForge CPA — shared UI helpers: toasts, modals, confirm dialogs, the
 * per-feature tutorial system, and navigator breadcrumbs. */
import { esc, uid } from './util.js';
import { store } from './state.js';

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ---------------- toasts ---------------- */
export function toast(message, kind = 'info', title = '', ms = 4200) {
  const box = $('#toasts');
  if (!box) return;
  const t = el(`<div class="toast ${kind}">${title ? `<b>${esc(title)}</b>` : ''}${esc(message)}</div>`);
  box.appendChild(t);
  const remove = () => t.remove();
  t.addEventListener('click', remove);
  setTimeout(remove, ms);
  while (box.children.length > 6) box.firstElementChild.remove();
}

/* ---------------- modal ---------------- */
export function modal({ title, body, actions = [], wide = false }) {
  const back = el(`<div class="modal-backdrop open">
    <div class="modal" style="${wide ? 'width:min(880px,100%)' : ''}">
      <div class="head"><h3>${title}</h3><button class="icon-btn" data-close>✕</button></div>
      <div class="body"></div>
    </div>
  </div>`);
  const bodyEl = $('.body', back);
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else bodyEl.appendChild(body);
  const close = () => { back.remove(); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  $('[data-close]', back).addEventListener('click', close);
  for (const a of actions) {
    const btn = el(`<button class="btn ${a.kind || ''}">${esc(a.label)}</button>`);
    btn.addEventListener('click', async () => {
      if (a.onClick) {
        const keep = await a.onClick(bodyEl, close);
        if (keep === false) return;
      }
      close();
    });
    bodyEl.appendChild(el('<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"></div>'));
    bodyEl.lastElementChild.appendChild(btn);
  }
  document.body.appendChild(back);
  return { close, root: back };
}

export function confirmDialog(title, message, { danger = false, confirmLabel = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    modal({
      title,
      body: `<p>${esc(message)}</p>`,
      actions: [
        { label: 'Cancel', onClick: () => resolve(false) },
        { label: confirmLabel, kind: danger ? 'danger' : 'primary', onClick: () => resolve(true) }
      ]
    });
  });
}

/* ---------------- feature tutorials ---------------- */
/* Every feature has a guided walkthrough shown when the user starts using it
 * (per requirement) and fully switchable in Settings → tutorialsEnabled. */

export class FeatureTutorials {
  constructor(guides) {
    this.guides = new Map(guides.map(g => [g.id, g]));
    this.shownThisSession = new Set();
  }

  maybeShow(guideId, force = false) {
    const settings = store.get('settings', {});
    const profile = store.get('profile', {});
    const guide = this.guides.get(guideId);
    if (!guide) return;
    const done = profile.tutorialsDone || [];
    const skipped = profile.tutorialsSkipped || [];
    if (!force) {
      if (!settings.tutorialsEnabled) return;
      if (done.includes(guideId) || skipped.includes(guideId)) return;
      if (this.shownThisSession.has(guideId)) return;
    }
    this.shownThisSession.add(guideId);
    this.showGuide(guide);
  }

  showGuide(guide) {
    const stepsHtml = guide.steps.map((s, i) => `
      <div style="display:flex;gap:10px;margin:9px 0;">
        <span class="chip accent" style="flex:none;">${i + 1}</span>
        <span>${esc(s)}</span>
      </div>`).join('');
    modal({
      title: `${guide.icon || '📘'} ${esc(guide.feature)} — quick tour`,
      body: `<p class="sub">Follow along, or skip it — you can reopen this any time from Help.</p>${stepsHtml}
        <p class="sub" style="margin-top:12px;">Tip: these tours never interrupt you again once completed.</p>`,
      actions: [
        {
          label: 'Skip', onClick: () => {
            const p = store.get('profile', {});
            if (!p.tutorialsSkipped.includes(guide.id)) p.tutorialsSkipped.push(guide.id);
            store.update('profile', p);
          }
        },
        {
          label: 'Got it — mark done', kind: 'primary', onClick: () => {
            const p = store.get('profile', {});
            if (!p.tutorialsDone.includes(guide.id)) p.tutorialsDone.push(guide.id);
            store.update('profile', p);
          }
        }
      ]
    });
  }

  helpCatalog() {
    return [...this.guides.values()];
  }
}

/* ---------------- navigator / breadcrumbs ---------------- */
export function setCrumbs(parts) {
  const box = $('#crumbs');
  if (!box) return;
  box.innerHTML = parts.map((p, i) => `
    ${i ? '<span class="sep">›</span>' : ''}
    <span class="crumb ${i === parts.length - 1 ? 'active' : ''}">${esc(p)}</span>`).join('');
}

/* ---------------- misc widgets ---------------- */
export function progressBar(value01, label = '') {
  return `<div class="xpbar">${label ? `<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;"><span>${esc(label)}</span><span>${Math.round(value01 * 100)}%</span></div>` : ''}
    <div class="progress"><i style="width:${Math.max(2, Math.min(100, value01 * 100))}%"></i></div></div>`;
}

export function copyText(text, what = 'Text') {
  const done = () => toast(`${what} copied to clipboard.`, 'ok');
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallback());
  } else fallback();
  function fallback() {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch { toast('Copy failed — select and copy manually.', 'err'); }
    ta.remove();
  }
}

export function downloadBlob(data, filename, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function readFileInput({ accept = '*/*', multiple = false } = {}) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.multiple = multiple;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      resolve(multiple ? [...inp.files] : inp.files[0] || null);
      inp.remove();
    });
    inp.click();
  });
}
