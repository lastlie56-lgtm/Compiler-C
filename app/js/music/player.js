/* CoreForge CPA — built-in music player for coding sessions.
 * LEGAL DESIGN: the app never hosts, streams, or supplies music. Users import their
 * own files; we never alter, re-encode, quiet, or fingerprint their audio. Playback
 * is exactly the file they provided. See LEGAL.md §7 (User Content) and CREDITS.md. */
import { esc, fmtBytes, uid, clamp } from '../core/util.js';
import { toast, modal, readFileInput } from '../core/ui.js';
import { store } from '../core/state.js';

export class MusicPanel {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.audio = new Audio();
    this.audio.volume = store.get('music.volume', 0.8);
    this.tracks = [];       // { id, name, size, url (object URL), file? }
    this.index = -1;
    this.render();
    this.bind();
  }

  render() {
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;">
        <div class="card">
          <h3>🎵 Music for coding</h3>
          <div class="alert ok"><b>Your music, your rules — zero copyright risk.</b>
          This player only plays <u>your own</u> imported files. CoreForge never provides,
          streams, stores, or claims any music. We also never quiet, duck, or modify your
          audio in any way — what you import is exactly what you hear.</div>
          <div class="music-now">
            <div style="font-size:30px;" data-el="art">🎧</div>
            <div style="flex:1;min-width:0;">
              <b data-el="title">Nothing playing</b>
              <div class="sub" data-el="sub">Import your own tracks to begin</div>
              <div class="progress" style="margin-top:8px;"><i data-el="seek" style="width:0%"></i></div>
              <div style="display:flex;gap:10px;font-size:11px;color:var(--text-3);margin-top:3px;">
                <span data-el="tCur">0:00</span><span style="margin-left:auto;" data-el="tDur">0:00</span>
              </div>
            </div>
          </div>
          <div style="display:flex;gap:8px;justify-content:center;margin:12px 0;flex-wrap:wrap;">
            <button class="btn" data-el="prev">⏮</button>
            <button class="btn primary" data-el="play" style="min-width:88px;">▶ Play</button>
            <button class="btn" data-el="next">⏭</button>
            <button class="btn" data-el="shuffle">🔀</button>
            <button class="btn" data-el="repeat">🔁</button>
          </div>
          <label class="field"><span>Volume</span>
            <input type="range" min="0" max="1" step="0.01" data-el="vol" style="width:100%;"></label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn primary" data-el="import">＋ Import your music</button>
            <button class="btn danger" data-el="clear">Clear playlist</button>
          </div>
          <p class="sub" style="margin-top:10px;">Supported: MP3, WAV, OGG, FLAC, M4A/AAC (device-dependent).
          Files stay on your device and play in the background while you code.</p>
        </div>
        <div class="card">
          <h3>🎶 Playlist <span class="chip" data-el="count"></span></h3>
          <div data-el="list"></div>
          <h3 style="margin-top:16px;">⚖️ Fair-play promise</h3>
          <div class="sub">
            • We never distribute or recommend copyrighted music.<br>
            • Your files never leave your device (no upload, no analysis).<br>
            • Playback is bit-faithful: no volume normalization, no muting, no ads.<br>
            • You are responsible for holding the rights to what you import (ToS §7).<br>
            • Audio metadata is ignored — we don't read or display embedded artwork/lyrics.
          </div>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));
    this.el.vol.value = this.audio.volume;
    this.refresh();
  }

  bind() {
    this.el.play.addEventListener('click', () => this.toggle());
    this.el.prev.addEventListener('click', () => this.step(-1));
    this.el.next.addEventListener('click', () => this.step(1));
    this.el.shuffle.addEventListener('click', () => {
      this.shuffle = !this.shuffle;
      this.el.shuffle.classList.toggle('primary', this.shuffle);
      toast(`Shuffle ${this.shuffle ? 'on' : 'off'}`, 'info');
    });
    this.el.repeat.addEventListener('click', () => {
      this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
      this.el.repeat.textContent = this.repeat === 'one' ? '🔂' : '🔁';
      this.el.repeat.classList.toggle('primary', this.repeat !== 'off');
      toast(`Repeat: ${this.repeat}`, 'info');
    });
    this.el.vol.addEventListener('input', () => {
      this.audio.volume = parseFloat(this.el.vol.value);
      store.update('music.volume', this.audio.volume);
    });
    this.el.import.addEventListener('click', () => this.importTracks());
    this.el.clear.addEventListener('click', () => {
      for (const t of this.tracks) if (t.url) URL.revokeObjectURL(t.url);
      this.tracks = [];
      this.index = -1;
      this.audio.pause();
      this.refresh();
      toast('Playlist cleared.', 'warn');
    });

    this.audio.addEventListener('timeupdate', () => {
      const d = this.audio.duration || 0;
      const p = d ? this.audio.currentTime / d : 0;
      this.el.seek.style.width = `${p * 100}%`;
      this.el.tCur.textContent = this.fmtTime(this.audio.currentTime);
      this.el.tDur.textContent = this.fmtTime(d);
    });
    this.audio.addEventListener('ended', () => {
      if (this.repeat === 'one') { this.audio.currentTime = 0; this.audio.play(); return; }
      this.step(1);
    });
    this.audio.addEventListener('error', () => {
      toast('This file could not be played — the format may not be supported by your browser.', 'err');
    });
    this.el.list.addEventListener('click', (e) => {
      const row = e.target.closest('[data-track]');
      if (e.target.closest('[data-rm]')) {
        const id = row.dataset.track;
        const t = this.tracks.find(x => x.id === id);
        if (t?.url) URL.revokeObjectURL(t.url);
        this.tracks = this.tracks.filter(x => x.id !== id);
        this.refresh();
        return;
      }
      if (row) this.playIndex(this.tracks.findIndex(t => t.id === row.dataset.track));
    });
    this.el.seek.addEventListener('click', (e) => {
      const d = this.audio.duration;
      if (!d) return;
      const rect = this.el.seek.parentElement.getBoundingClientRect();
      this.audio.currentTime = ((e.clientX - rect.left) / rect.width) * d;
    });
  }

  fmtTime(s) {
    if (!Number.isFinite(s)) return '0:00';
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  async importTracks() {
    const files = await readFileInput({ accept: 'audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac', multiple: true });
    if (!files?.length) return;
    for (const f of files) {
      if (f.size > 120 * 1024 * 1024) {
        toast(`"${f.name}" is over 120 MB — skipped to protect performance.`, 'warn');
        continue;
      }
      this.tracks.push({
        id: uid('trk'), name: f.name, size: f.size,
        url: URL.createObjectURL(f)
      });
    }
    this.refresh();
    toast(`Imported ${files.length} track${files.length === 1 ? '' : 's'} — enjoy!`, 'ok', '🎵');
  }

  playIndex(i) {
    if (i < 0 || i >= this.tracks.length) return;
    this.index = i;
    const t = this.tracks[i];
    this.audio.src = t.url;
    this.audio.play().catch(() => toast('Tap play to start audio (browser autoplay policy).', 'info'));
    this.el.title.textContent = t.name;
    this.el.sub.textContent = `${fmtBytes(t.size)} · playing from your device`;
    this.el.play.textContent = '⏸ Pause';
    this.el.art.innerHTML = '<div class="eq"><i></i><i></i><i></i></div>';
    this.refresh();
    this.opts.onNowPlaying?.(t.name);
  }

  toggle() {
    if (this.index < 0 && this.tracks.length) { this.playIndex(0); return; }
    if (this.audio.paused) {
      this.audio.play().catch(() => { });
      this.el.play.textContent = '⏸ Pause';
    } else {
      this.audio.pause();
      this.el.play.textContent = '▶ Play';
    }
  }

  step(dir) {
    if (!this.tracks.length) return;
    let next;
    if (this.shuffle) {
      next = Math.floor(Math.random() * this.tracks.length);
    } else {
      next = (this.index + dir + this.tracks.length) % this.tracks.length;
      if (this.repeat === 'off' && dir === 1 && this.index === this.tracks.length - 1) {
        this.audio.pause();
        return;
      }
    }
    this.playIndex(next);
  }

  refresh() {
    this.el.count.textContent = `${this.tracks.length} track${this.tracks.length === 1 ? '' : 's'}`;
    this.el.list.innerHTML = this.tracks.length
      ? this.tracks.map((t, i) => `
        <div class="track-row ${i === this.index ? 'playing' : ''}" data-track="${t.id}">
          <span>${i === this.index ? '🔊' : '🎵'}</span>
          <div style="flex:1;min-width:0;">
            <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(t.name)}</div>
            <div class="sub" style="font-size:11px;">${fmtBytes(t.size)}</div>
          </div>
          <button class="btn small ghost" data-rm>🗑</button>
        </div>`).join('')
      : '<p class="sub">Playlist empty. Import your own music — we never provide any.</p>';
  }
}
