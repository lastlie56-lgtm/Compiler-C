/* CoreForge CPA — Learn panel: language tutorials (skippable), feature guides,
 * courses, project ideas. Lessons can open their example code straight in the editor. */
import { LANGUAGE_TUTORIALS, FEATURE_GUIDES, COURSES, PROJECT_IDEAS } from './curriculum.js';
import { esc } from '../core/util.js';
import { toast, modal, progressBar } from '../core/ui.js';
import { store } from '../core/state.js';

export class LearnPanel {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.filter = 'all';
    this.render();
    this.bind();
  }

  render() {
    const done = store.get('profile.tutorialsDone', []);
    this.root.innerHTML = `
      <div class="grid cols-2" style="align-items:start;">
        <div class="card">
          <h3>🎓 Learn to code — every language, at your pace</h3>
          <p class="sub">Structured tracks with runnable examples. Skip anything you know —
          your progress is saved on this device. Each language also has its own tutorial
          the first time you open it.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;" data-el="langs"></div>
          <div data-el="lessons"></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:var(--space);">
          <div class="card">
            <h3>🧭 Feature guides</h3>
            <p class="sub">A guided tour for every feature — tap one any time you feel lost.</p>
            <div class="grid cols-2" data-el="guides"></div>
          </div>
          <div class="card">
            <h3>📚 Courses</h3>
            <div data-el="courses"></div>
          </div>
          <div class="card">
            <h3>💡 Project ideas</h3>
            <div data-el="projects"></div>
          </div>
        </div>
      </div>`;
    this.el = Object.fromEntries([...this.root.querySelectorAll('[data-el]')].map(e => [e.dataset.el, e]));

    this.el.langs.innerHTML = `<button class="chip accent" data-lang="all">All tracks</button>` +
      LANGUAGE_TUTORIALS.map(t => `<button class="chip" data-lang="${t.lang}">${t.emoji} ${esc(t.label)}</button>`).join('');

    this.renderLessons();
    this.renderGuides();
    this.renderCourses();
    this.renderProjects();
    void done;
  }

  bind() {
    this.el.langs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b) return;
      this.filter = b.dataset.lang;
      this.el.langs.querySelectorAll('.chip').forEach(c => c.classList.remove('accent'));
      b.classList.add('accent');
      this.renderLessons();
    });
    this.el.lessons.addEventListener('click', (e) => {
      const open = e.target.closest('[data-lesson-open]');
      const doneBtn = e.target.closest('[data-lesson-done]');
      const skip = e.target.closest('[data-lesson-skip]');
      if (open) {
        const { lang, idx } = JSON.parse(open.dataset.lessonOpen);
        this.openLessonCode(lang, +idx);
      } else if (doneBtn) {
        const id = doneBtn.dataset.lessonDone;
        const p = store.get('profile', {});
        if (!p.tutorialsDone.includes(id)) {
          p.tutorialsDone.push(id);
          store.update('profile', p);
          this.opts.onStat?.('lesson_done');
        }
        toast('Lesson marked complete — XP earned! 🎉', 'ok');
        this.renderLessons();
      } else if (skip) {
        const id = skip.dataset.lessonSkip;
        const p = store.get('profile', {});
        if (!p.tutorialsSkipped.includes(id)) {
          p.tutorialsSkipped.push(id);
          store.update('profile', p);
          this.opts.onStat?.('tutorial_skip');
        }
        this.renderLessons();
      }
    });
    this.el.guides.addEventListener('click', (e) => {
      const b = e.target.closest('[data-guide]');
      if (b) this.opts.showFeatureGuide?.(b.dataset.guide);
    });
    this.el.projects.addEventListener('click', (e) => {
      const b = e.target.closest('[data-proj]');
      if (!b) return;
      const proj = PROJECT_IDEAS[+b.dataset.proj];
      modal({
        title: `💡 ${esc(proj.title)}`,
        body: `<p>${esc(proj.desc)}</p>
          <p class="sub">Difficulty: <b>${esc(proj.difficulty)}</b><br>Needs: ${esc(proj.needs)}</p>
          <p class="sub">Tip: sketch the circuit in the Sim tab first, then write the code. Use the AI pal for recipes!</p>`,
        actions: [{ label: 'Start project file', kind: 'primary', onClick: () => this.opts.newProject?.(proj) }]
      });
    });
  }

  renderLessons() {
    const done = store.get('profile.tutorialsDone', []);
    const skipped = store.get('profile.tutorialsSkipped', []);
    const tracks = LANGUAGE_TUTORIALS.filter(t => this.filter === 'all' || t.lang === this.filter);
    this.el.lessons.innerHTML = tracks.map(track => {
      const total = track.lessons.length;
      const complete = track.lessons.filter(l => done.includes(l.id)).length;
      return `
        <div style="margin-bottom:18px;">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
            <span style="font-size:22px;">${track.emoji}</span>
            <div style="flex:1;">
              <b>${esc(track.label)}</b>
              <div class="sub">${esc(track.blurb)}</div>
            </div>
            <span class="chip ${complete === total ? 'ok' : ''}">${complete}/${total}</span>
          </div>
          ${progressBar(total ? complete / total : 0, 'Track progress')}
          ${track.lessons.map((l, i) => {
          const isDone = done.includes(l.id), isSkip = skipped.includes(l.id);
          return `
              <div class="card" style="margin-top:8px;${isSkip ? 'opacity:.55' : ''}">
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <span class="chip accent">Lesson ${i + 1}</span>
                  <b style="flex:1;">${esc(l.title)}</b>
                  <span class="chip">${l.minutes} min</span>
                  ${isDone ? '<span class="chip ok">✓ done</span>' : ''}
                  ${isSkip ? '<span class="chip">skipped</span>' : ''}
                </div>
                <p class="sub" style="margin:8px 0;"><b>Goal:</b> ${esc(l.goal)}</p>
                <p class="sub">${esc(l.content)}</p>
                ${l.tip ? `<p class="sub">💡 ${esc(l.tip)}</p>` : ''}
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                  <button class="btn small primary" data-lesson-open='${JSON.stringify({ lang: track.lang, idx: i })}'>Open example code</button>
                  ${!isDone ? `<button class="btn small good" data-lesson-done="${l.id}">Mark done</button>` : ''}
                  ${!isDone && !isSkip ? `<button class="btn small ghost" data-lesson-skip="${l.id}">Skip</button>` : ''}
                </div>
              </div>`;
        }).join('')}
        </div>`;
    }).join('');
  }

  openLessonCode(lang, idx) {
    const track = LANGUAGE_TUTORIALS.find(t => t.lang === lang);
    const lesson = track?.lessons[idx];
    if (!lesson) return;
    this.opts.openInEditor?.(`lesson-${lesson.id}.${lang === 'py' ? 'py' : lang === 'js' ? 'js' : lang === 'c' ? 'c' : 'ino'}`, lesson.code);
    toast(`Example for "${lesson.title}" opened in the Editor.`, 'ok', '📝');
  }

  renderGuides() {
    this.el.guides.innerHTML = FEATURE_GUIDES.map(g => `
      <button class="palette-item" data-guide="${g.id}" style="flex-direction:row;">
        <span>${g.icon}</span><span>${esc(g.feature)}</span>
      </button>`).join('');
  }

  renderCourses() {
    this.el.courses.innerHTML = COURSES.map(c => `
      <div class="card" style="margin-bottom:8px;padding:10px;">
        <b>${esc(c.title)}</b>
        <div class="sub">${esc(c.level)} · ${c.hours}h · ${c.modules.length} modules</div>
        <div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap;">
          ${c.modules.map(m => `<span class="chip">${esc(m)}</span>`).join('')}
        </div>
      </div>`).join('');
  }

  renderProjects() {
    this.el.projects.innerHTML = PROJECT_IDEAS.map((p, i) => `
      <div class="file-row" data-proj="${i}" style="border:1px solid var(--border);margin-bottom:6px;">
        <span>💡</span>
        <div style="flex:1;">
          <b>${esc(p.title)}</b>
          <div class="sub" style="font-size:11px;">${esc(p.difficulty)} · ${esc(p.needs)}</div>
        </div>
        <button class="btn small">Open</button>
      </div>`).join('');
  }
}
