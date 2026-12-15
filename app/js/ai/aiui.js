/* CoreForge CPA — offline AI pal chat UI ("Chip"). Animated avatar, typing indicator,
 * quick-suggestion chips, code insertion. 100% local — the sticker says so. */
import { palRespond, palSuggestions, PAL_NAME } from './pal.js';
import { esc } from '../core/util.js';
import { toast, copyText, modal } from '../core/ui.js';
import { store } from '../core/state.js';

export class AIPanel {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.messages = [];
    this.render();
    this.bind();
    this.greet();
  }

  render() {
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;height:100%;">
        <div class="card" style="display:flex;flex-direction:column;height:calc(100dvh - 130px);min-height:420px;">
          <h3>🤖 ${PAL_NAME} — your offline AI pal</h3>
          <div class="chip ok" style="align-self:flex-start;">100% offline · nothing leaves your device</div>
          <div class="chat-box" data-el="chat" style="flex:1;overflow-y:auto;"></div>
          <div class="chat-input">
            <input class="input" data-el="input" placeholder='Ask anything — "analyze", "fix", "what is PWM?"...' />
            <button class="btn primary" data-el="send">Send</button>
          </div>
          <div data-el="chips" style="display:flex;gap:6px;flex-wrap:wrap;padding-bottom:6px;"></div>
        </div>
        <div class="card">
          <h3>✨ What ${PAL_NAME} can do</h3>
          <div class="sub">
            <b>Analyze</b> — full health report of the open code (compiler-grade diagnostics).<br>
            <b>Fix</b> — prioritized repairs with exact lines.<br>
            <b>Explain</b> — plain-language walkthrough of your code structure.<br>
            <b>Continue</b> — sensible next steps and code recipes.<br>
            <b>Translate</b> — "translate to python" ports the open file.<br>
            <b>Teach</b> — "what is I²C?" style embedded glossary (60+ terms).<br>
            <b>Math</b> — quick calculations while you work.
          </div>
          <h3 style="margin-top:14px;">🎭 Personality</h3>
          <select class="input" data-el="personality">
            <option value="buddy">Friendly buddy</option>
            <option value="concise">Concise engineer</option>
            <option value="teacher">Patient teacher</option>
          </select>
          <p class="sub" style="margin-top:12px;">${PAL_NAME} runs on-device heuristics + the app's own compiler and
          analysis engines — no cloud, no account, no tracking. Answers about your code are computed from your code.</p>
          <button class="btn small" data-el="clear" style="margin-top:10px;">Clear conversation</button>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));
    this.el.personality.value = store.get('ai.personality', 'buddy');
    this.renderChips();
    for (const m of this.messages) this.appendBubble(m);
  }

  bind() {
    const send = () => {
      const text = this.el.input.value.trim();
      if (!text) return;
      this.el.input.value = '';
      this.userSay(text);
    };
    this.el.send.addEventListener('click', send);
    this.el.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    this.el.personality.addEventListener('change', () => {
      store.update('ai.personality', this.el.personality.value);
    });
    this.el.clear.addEventListener('click', () => {
      this.messages = [];
      this.el.chat.innerHTML = '';
      this.greet();
    });
    this.renderChips();
  }

  renderChips() {
    const suggestions = palSuggestions({ code: this.opts.getCode?.() });
    this.el.chips.innerHTML = suggestions.map(s => `<button class="chip" data-q="${esc(s)}" style="cursor:pointer;">${esc(s)}</button>`).join('');
    this.el.chips.querySelectorAll('[data-q]').forEach(b => {
      b.addEventListener('click', () => this.userSay(b.dataset.q));
    });
  }

  greet() {
    this.botSay(`Hey, I'm ${PAL_NAME}! 👋 I live entirely inside this app — no internet needed.\n\nI can analyze your code, suggest fixes, explain embedded concepts, and even write starter recipes. Try the chips below!`, 'happy');
  }

  userSay(text) {
    this.appendBubble({ who: 'me', text });
    this.messages.push({ who: 'me', text });
    this.typing(() => {
      const ctx = {
        code: this.opts.getCode?.() || '',
        language: this.opts.getLanguage?.() || 'c'
      };
      const reply = palRespond(text, ctx);
      this.botSay(reply.text, reply.mood);
      if (reply.insertCode) {
        const b = this.el.chat.querySelector('.msg-row:last-child .bubble');
        const btn = document.createElement('button');
        btn.className = 'btn small';
        btn.textContent = '➕ Insert into editor';
        btn.addEventListener('click', () => {
          this.opts.insertCode?.(reply.insertCode);
          toast('Recipe inserted into the editor.', 'ok');
        });
        b.appendChild(document.createElement('br'));
        b.appendChild(btn);
      }
      this.opts.onStat?.('ai_help');
    });
  }

  botSay(text, mood = 'idle') {
    this.appendBubble({ who: 'bot', text, mood });
    this.messages.push({ who: 'bot', text, mood });
    this.renderChips();
  }

  typing(done) {
    const row = document.createElement('div');
    row.className = 'msg-row';
    row.innerHTML = `<div class="avatar bot">🤖</div><div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
    this.el.chat.appendChild(row);
    this.el.chat.scrollTop = this.el.chat.scrollHeight;
    setTimeout(() => { row.remove(); done(); }, 420 + Math.random() * 480);
  }

  appendBubble(m) {
    const row = document.createElement('div');
    row.className = `msg-row ${m.who === 'me' ? 'me' : ''}`;
    const moodEmoji = { happy: '😊', think: '🤔', teach: '📚', concerned: '🧐', idle: '🤖' }[m.mood] || '🤖';
    const safe = esc(m.text);
    row.innerHTML = `
      <div class="avatar ${m.who === 'bot' ? 'bot' : ''}">${m.who === 'me' ? '🧑' : moodEmoji}</div>
      <div class="bubble">${safe}${m.who === 'bot' ? '<br><button class="btn small ghost" data-copy style="margin-top:6px;">Copy</button>' : ''}</div>`;
    row.querySelector('[data-copy]')?.addEventListener('click', () => copyText(m.text, 'Reply'));
    this.el.chat.appendChild(row);
    this.el.chat.scrollTop = this.el.chat.scrollHeight;
  }
}
