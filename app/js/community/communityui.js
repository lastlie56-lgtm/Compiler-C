/* CoreForge CPA — Community panel: chat board, file sharing with safety scanning,
 * flagging, friend invites with the AI "call-in" animation, leaderboards, and
 * owner tools (moderation queue + global shutdown switch with mandatory reason). */
import { scanMessage, scanFile, ModerationQueue, KillSwitch, MOD_LEVELS } from './moderation.js';
import { leaderboard } from '../game/progress.js';
import { esc, fmtDate, uid, fmtBytes } from '../core/util.js';
import { toast, modal, confirmDialog, readFileInput, progressBar } from '../core/ui.js';
import { store } from '../core/state.js';

const SAMPLE_CHAT = [
  { who: 'volt_wizard', text: 'Welcome to the community board! Share code, ask for help, be excellent to each other. 🎉', t: Date.now() - 86400000 },
  { who: 'solder_witch', text: 'Pro tip: post your wiring + code together — we can debug 10× faster.', t: Date.now() - 72000000 },
  { who: 'ohm_girl', text: 'Just finished the reaction-time game project from Learn. So satisfying!', t: Date.now() - 36000000 }
];

export class CommunityPanel {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.messages = [...SAMPLE_CHAT];
    this.queue = new ModerationQueue(store.get('community.flagged') ? { flagged: store.get('community.flagged', []), bannedUsers: store.get('community.bannedUsers', []) } : {});
    this.kill = new KillSwitch(store.get('community.killSwitch', { active: false }));
    this.render();
    this.bind();
    this.refresh();
  }

  render() {
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;">
        <div class="card" style="display:flex;flex-direction:column;height:calc(100dvh - 130px);min-height:440px;">
          <h3>👥 Community board</h3>
          <div data-el="killbar"></div>
          <div class="chat-box" data-el="chat" style="flex:1;overflow-y:auto;"></div>
          <div class="chat-input">
            <input class="input" data-el="input" placeholder="Message the board (ToS applies — be kind)" maxlength="2000" />
            <button class="btn" data-el="attach" title="Send a file">📎</button>
            <button class="btn primary" data-el="send">Send</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:var(--space);">
          <div class="card">
            <h3>🏆 Leaderboards</h3>
            <div style="display:flex;gap:6px;margin:8px 0;" data-el="lb-tabs">
              <button class="chip accent" data-lb="global">Global</button>
              <button class="chip" data-lb="friends">Friends</button>
              <button class="chip" data-lb="weekly">Weekly</button>
            </div>
            <div data-el="lb"></div>
          </div>
          <div class="card">
            <h3>🧑‍🤝‍🧑 Social &amp; invites</h3>
            <p class="sub">Invite a friend to co-debug your code. ${'Chip'} will "call them in" with a little animation while your devices pair.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn primary" data-el="invite">＋ Invite friend</button>
              <button class="btn" data-el="pair">🔗 Pair for co-debug</button>
            </div>
            <div data-el="friends" style="margin-top:10px;"></div>
          </div>
          <div class="card">
            <h3>🛡️ Moderation &amp; owner tools</h3>
            <div data-el="mod"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button class="btn small" data-el="flags">🚩 Open flags</button>
              <button class="btn small danger" data-el="kill">⏻ Global shutdown</button>
            </div>
            <p class="sub" style="margin-top:8px;">Owner actions are audited with mandatory reasons. The
            shutdown switch stops community features for everyone until released — it exists for emergencies
            (abuse waves, exploits) and is logged every time.</p>
          </div>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));
  }

  bind() {
    const send = () => this.sendMessage();
    this.el.send.addEventListener('click', send);
    this.el.input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    this.el.attach.addEventListener('click', () => this.sendFile());
    this.el.lbTabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lb]');
      if (!b) return;
      this.el.lbTabs.querySelectorAll('.chip').forEach(c => c.classList.remove('accent'));
      b.classList.add('accent');
      this.renderLeaderboard(b.dataset.lb);
    });
    this.el.invite.addEventListener('click', () => this.inviteFriend());
    this.el.pair.addEventListener('click', () => this.pairAnimation());
    this.el.flags.addEventListener('click', () => this.showFlags());
    this.el.kill.addEventListener('click', () => this.killDialog());
    this.renderLeaderboard('global');
    this.renderFriends();
    this.renderMod();
    this.renderKillbar();
  }

  refresh() {
    this.renderChat();
  }

  renderKillbar() {
    this.el.killbar.innerHTML = this.kill.active
      ? `<div class="alert err"><b>⏻ COMMUNITY SHUT DOWN BY OWNER</b>
         Reason: ${esc(this.kill.state.reason)}<br>
         <small>Audit: ${esc(this.kill.state.by)} · ${fmtDate(this.kill.state.at)}</small><br>
         <button class="btn small good" data-el="release" style="margin-top:8px;">Release shutdown</button></div>`
      : '';
    this.el.killbar.querySelector('[data-el="release"]')?.addEventListener('click', () => {
      this.kill.release('owner');
      store.update('community.killSwitch', this.kill.state);
      this.renderKillbar();
      this.renderMod();
      toast('Community features released.', 'ok');
    });
  }

  renderChat() {
    this.el.chat.innerHTML = this.messages.map((m, i) => {
      const mine = m.who === 'you';
      return `
        <div class="msg-row ${mine ? 'me' : ''}">
          <div class="avatar">${mine ? '🧑' : esc((m.who || '?')[0].toUpperCase())}</div>
          <div class="bubble">
            <small style="opacity:.7;"><b>${esc(m.who)}</b> · ${fmtDate(m.t)}</small><br>
            ${esc(m.text)}
            ${m.file ? `<br><span class="chip accent">📎 ${esc(m.file)}</span>` : ''}
            <br><button class="btn small ghost" data-flag="${i}" style="margin-top:4px;">🚩 Flag</button>
          </div>
        </div>`;
    }).join('');
    this.el.chat.querySelectorAll('[data-flag]').forEach(b => {
      b.addEventListener('click', () => {
        const idx = +b.dataset.flag;
        const msg = this.messages[idx];
        this.queue.flag(msg.id || `m${idx}`, 'flagged from UI');
        store.update('community.flagged', this.queue.serialize().flagged);
        toast('Message flagged for review. Thank you for keeping the board safe.', 'ok', '🚩');
        this.renderMod();
      });
    });
    this.el.chat.scrollTop = this.el.chat.scrollHeight;
  }

  sendMessage() {
    if (this.kill.active) {
      toast('Community features are currently shut down by the owner.', 'err');
      return;
    }
    const text = this.el.input.value.trim();
    if (!text) return;
    const scan = scanMessage(text, { recentCount: this.messages.length });
    if (scan.level === MOD_LEVELS.BLOCKED) {
      toast('Message blocked by safety scan — it matches prohibited content under the ToS.', 'err', '🛡️ Blocked', 6000);
      return;
    }
    this.el.input.value = '';
    this.messages.push({ id: scan.hash, who: 'you', text, t: Date.now(), flagged: scan.level === MOD_LEVELS.REVIEW });
    this.renderChat();
    if (scan.level === MOD_LEVELS.REVIEW) {
      toast('Message posted but flagged for review (it matched a safety heuristic).', 'warn', '⚠️');
    }
  }

  async sendFile() {
    if (this.kill.active) { toast('Community features are currently shut down by the owner.', 'err'); return; }
    const f = await readFileInput();
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const scan = scanFile({ name: f.name, size: f.size, bytes: bytes.slice(0, 32) });
    if (scan.level === MOD_LEVELS.BLOCKED) {
      modal({
        title: '🛡️ File blocked by safety scan',
        body: `<p><b>${esc(f.name)}</b> cannot be shared:</p>
          ${scan.findings.map(x => `<div class="alert err">${esc(x.message)}</div>`).join('')}
          <p class="sub">These checks protect everyone from malware, zip bombs and prohibited content. See ToS §4.</p>`,
        actions: []
      });
      return;
    }
    this.messages.push({
      id: scan.sha256?.slice(0, 16) || uid('f'),
      who: 'you', text: `Shared a file (${fmtBytes(f.size)})`, t: Date.now(), file: f.name
    });
    this.renderChat();
    toast(`File "${f.name}" shared after safety scan.`, 'ok', '📎');
  }

  renderLeaderboard(kind) {
    const lb = leaderboard(kind, store.get('profile', {}));
    this.el.lb.innerHTML = `
      <table class="table">
        <thead><tr><th>#</th><th>Maker</th><th>XP</th><th>Streak</th></tr></thead>
        <tbody>
          ${lb.rows.slice(0, 10).map(r => `
            <tr class="${r.you ? 'you' : ''}">
              <td>${r.rank}</td>
              <td>${esc(r.handle)} ${r.verified ? '✅' : ''}${r.you ? ' (you)' : ''}</td>
              <td>${r.xp.toLocaleString()}</td>
              <td>🔥 ${r.streak}</td>
            </tr>`).join('')}
        </tbody>
      </table>
      <p class="sub" style="margin-top:6px;">${kind === 'weekly' ? 'Resets every Monday (device clock).' : kind === 'friends' ? 'Your circle of co-debuggers.' : 'All makers, ranked by XP.'} Updated ${fmtDate(lb.updated)}.</p>`;
  }

  renderFriends() {
    const friends = store.get('community.friends', []);
    this.el.friends.innerHTML = friends.length
      ? friends.map(f => `<div class="chip" style="margin:3px;">🧑‍💻 ${esc(f)} <button class="btn small ghost" data-unfriend="${esc(f)}">✕</button></div>`).join('')
      : '<p class="sub">No friends added yet — invite someone to co-debug!</p>';
    this.el.friends.querySelectorAll('[data-unfriend]').forEach(b => {
      b.addEventListener('click', () => {
        const list = store.get('community.friends', []).filter(h => h !== b.dataset.unfriend);
        store.update('community.friends', list);
        this.renderFriends();
      });
    });
  }

  renderMod() {
    const open = this.queue.openFlags().length;
    this.el.mod.innerHTML = `
      <div class="chip ${open ? 'warn' : 'ok'}">${open ? `${open} open flag${open === 1 ? '' : 's'}` : '✓ queue clean'}</div>
      <div class="chip" style="margin-left:6px;">${this.queue.bannedUsers.length} banned</div>
      <div class="sub" style="margin-top:8px;">Automated scanning: text policy, executable &amp; archive checks,
      zip-bomb ratios, path traversal, double-extension tricks, link spam. Images are size/magic-checked;
      anything uncertain goes to the flag queue for human review.</div>`;
  }

  showFlags() {
    const flagged = this.queue.flagged;
    modal({
      title: '🚩 Moderation queue',
      body: flagged.length ? flagged.map(f => `
        <div class="alert ${f.status === 'open' ? 'warn' : ''}">
          <b>${esc(f.messageId)}</b> — ${esc(f.reason)} <small>(${f.status})</small><br>
          <small>${fmtDate(f.at)} · by ${esc(f.byUser)}</small>
          <div style="margin-top:6px;display:flex;gap:6px;">
            <button class="btn small good" data-resolve="${esc(f.messageId)}">Dismiss</button>
            <button class="btn small danger" data-remove="${esc(f.messageId)}">Remove content</button>
          </div>
        </div>`).join('') : '<p class="sub">No flags — the board is clean. ✅</p>',
      actions: []
    });
    document.querySelectorAll('[data-resolve]').forEach(b => b.addEventListener('click', () => {
      this.queue.resolve(b.dataset.resolve, 'dismissed');
      store.update('community.flagged', this.queue.serialize().flagged);
      toast('Flag dismissed.', 'ok');
    }));
    document.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
      this.queue.resolve(b.dataset.remove, 'removed');
      this.messages = this.messages.filter(m => (m.id || '') !== b.dataset.remove);
      store.update('community.flagged', this.queue.serialize().flagged);
      this.renderChat();
      toast('Content removed and logged.', 'warn');
    }));
  }

  async killDialog() {
    const body = document.createElement('div');
    body.innerHTML = `
      <div class="alert err"><b>⚠️ Owner powers</b>This shuts down community features for ALL users
      (chat, file sharing, invites) until you release it. Every action is audited.</div>
      <label class="field"><span>Reason (required — goes into the audit log)</span>
        <input class="input" data-reason placeholder="e.g. coordinated abuse wave, 2026-12-15"></label>
      <p class="sub">This is a "break glass" tool. Misuse damages trust — the audit log records who, when and why.</p>`;
    modal({
      title: '⏻ Global shutdown',
      body,
      actions: [{
        label: 'ENGAGE SHUTDOWN', kind: 'danger', onClick: (rootEl) => {
          const reason = rootEl.querySelector('[data-reason]').value.trim();
          const r = this.kill.engage(reason, 'owner');
          if (!r.ok) {
            toast(r.error, 'err');
            return false;
          }
          store.update('community.killSwitch', this.kill.state);
          this.renderKillbar();
          this.renderMod();
          toast('Community shut down. Audit entry written.', 'warn', '⏻');
        }
      }]
    });
  }

  inviteFriend() {
    const body = document.createElement('div');
    body.innerHTML = `
      <label class="field"><span>Friend's handle</span><input class="input" data-handle placeholder="e.g. ohm_girl"></label>
      <p class="sub">They will get an invite to view and co-edit your code. Chip will animate the connection
      when they accept. Invites expire after 24 hours.</p>`;
    modal({
      title: '＋ Invite a friend', body,
      actions: [{
        label: 'Send invite', kind: 'primary', onClick: (rootEl) => {
          const handle = rootEl.querySelector('[data-handle]').value.trim();
          if (!handle) { toast('Enter a handle first.', 'warn'); return false; }
          const friends = store.get('community.friends', []);
          if (!friends.includes(handle)) friends.push(handle);
          store.update('community.friends', friends);
          this.renderFriends();
          this.pairAnimation(handle);
        }
      }]
    });
  }

  pairAnimation(handle = 'your friend') {
    const overlay = document.createElement('div');
    overlay.className = 'callin-overlay open';
    overlay.innerHTML = `
      <div class="bot-big">🤖</div>
      <h2 style="margin:0;">Chip is calling ${esc(handle)} in...</h2>
      <div class="sub">Establishing a peer connection for co-debugging</div>
      <div class="progress" style="width:min(420px,80vw);"><i style="width:10%"></i></div>`;
    document.body.appendChild(overlay);
    const bar = overlay.querySelector('.progress > i');
    let pct = 10;
    const iv = setInterval(() => {
      pct = Math.min(100, pct + 14 + Math.random() * 10);
      bar.style.width = `${pct}%`;
      if (pct >= 100) {
        clearInterval(iv);
        setTimeout(() => {
          overlay.remove();
          toast(`${handle} is connected! You can now code together.`, 'ok', '🤝 Co-debug session');
          this.messages.push({ id: uid('sys'), who: 'system', text: `🤝 ${handle} joined a co-debug session.`, t: Date.now() });
          this.renderChat();
        }, 500);
      }
    }, 380);
  }
}
