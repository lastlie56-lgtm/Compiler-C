/* CoreForge CPA — gamification: XP, levels, achievements, streaks, leaderboards.
 * Pure logic (dates via injected "today" for testability). */
import { todayKey, daysBetweenKeys, weekKey } from '../core/util.js';

export const XP_ACTIONS = {
  compile_ok: { xp: 10, label: 'Successful compile' },
  compile_fail: { xp: 2, label: 'Attempted compile (keep going!)' },
  sim_run: { xp: 15, label: 'Ran a simulation' },
  flash: { xp: 25, label: 'Flashed a device' },
  translate: { xp: 8, label: 'Translated code' },
  lesson_done: { xp: 25, label: 'Finished a lesson' },
  tutorial_skip: { xp: 1, label: 'Skipped a tutorial' },
  ai_help: { xp: 3, label: 'Asked the offline AI pal' },
  streak_daily: { xp: 20, label: 'Daily streak bonus' },
  project_saved: { xp: 5, label: 'Saved a project' },
  first_of_day: { xp: 15, label: 'First action of the day' },
  bug_found: { xp: 12, label: 'Fixed a reported diagnostic' }
};

export const ACHIEVEMENTS = [
  { id: 'first_compile', name: 'Hello, Compiler!', desc: 'Compile your first program', icon: '⚡', check: s => s.stats.compiles >= 1 },
  { id: 'ten_compiles', name: 'Warming Up', desc: 'Reach 10 successful compiles', icon: '🔥', check: s => s.stats.compiles >= 10 },
  { id: 'hundred_compiles', name: 'Century Smith', desc: 'Reach 100 successful compiles', icon: '💯', check: s => s.stats.compiles >= 100 },
  { id: 'first_sim', name: 'Virtual Voltage', desc: 'Run your first simulation', icon: '🔌', check: s => s.stats.simRuns >= 1 },
  { id: 'sim_master', name: 'Bench Boss', desc: 'Run 50 simulations', icon: '🛠️', check: s => s.stats.simRuns >= 50 },
  { id: 'first_flash', name: 'Into the Metal', desc: 'Flash a device for the first time', icon: '📦', check: s => s.stats.flashes >= 1 },
  { id: 'polyglot', name: 'Polyglot', desc: 'Translate code 10 times', icon: '🌍', check: s => s.stats.translations >= 10 },
  { id: 'streak3', name: 'Consistent', desc: '3-day streak', icon: '📅', check: s => s.streak.current >= 3 },
  { id: 'streak7', name: 'Unstoppable Week', desc: '7-day streak', icon: '🌟', check: s => s.streak.current >= 7 },
  { id: 'streak30', name: 'Iron Habit', desc: '30-day streak', icon: '🏆', check: s => s.streak.current >= 30 },
  { id: 'level5', name: 'Apprentice', desc: 'Reach level 5', icon: '🎓', check: (s) => levelForXp(s.xp).level >= 5 },
  { id: 'level10', name: 'Journeyman', desc: 'Reach level 10', icon: '🎖️', check: (s) => levelForXp(s.xp).level >= 10 },
  { id: 'level25', name: 'Master Maker', desc: 'Reach level 25', icon: '👑', check: (s) => levelForXp(s.xp).level >= 25 },
  { id: 'lessons5', name: 'Bookworm', desc: 'Finish 5 lessons', icon: '📚', check: s => s.stats.lessonsDone >= 5 },
  { id: 'lines500', name: 'Wordsmith', desc: 'Write 500 lines of code', icon: '✍️', check: s => s.stats.linesWritten >= 500 },
  { id: 'night_owl', name: 'Night Owl', desc: 'Code after midnight (streak-safe)', icon: '🦉', check: s => s.flags?.nightOwl === true },
  { id: 'survivor', name: 'Crash Survivor', desc: 'App survived 50 launches', icon: '🛡️', check: (s, meta) => (meta?.launchCount || 0) >= 50 },
  { id: 'explorer', name: 'Explorer', desc: 'Visit every main tab', icon: '🧭', check: s => (s.flags?.tabsVisited?.length || 0) >= 8 }
];

export function levelForXp(xp) {
  // Level curve: level n requires 100 * n^1.5 total XP.
  let level = 1;
  while (level < 999 && xp >= 100 * Math.pow(level + 1, 1.5)) level++;
  const curBase = 100 * Math.pow(level, 1.5);
  const nextBase = 100 * Math.pow(level + 1, 1.5);
  return {
    level,
    progress: Math.max(0, Math.min(1, (xp - curBase) / (nextBase - curBase))),
    nextLevelXp: Math.round(nextBase),
    title: level >= 25 ? 'Master Maker' : level >= 10 ? 'Journeyman' : level >= 5 ? 'Apprentice' : 'New Maker'
  };
}

export function grantXp(profile, actionKey, times = 1) {
  const action = XP_ACTIONS[actionKey];
  if (!action) return { gained: 0, levelUp: false, achievements: [] };
  const gained = action.xp * times;
  const before = levelForXp(profile.xp).level;
  profile.xp += gained;
  const after = levelForXp(profile.xp).level;
  return { gained, levelUp: after > before, newLevel: after, achievements: checkAchievements(profile) };
}

export function checkAchievements(profile, meta = {}) {
  const earned = [];
  for (const a of ACHIEVEMENTS) {
    if (profile.achievements.includes(a.id)) continue;
    try {
      if (a.check(profile, meta)) {
        profile.achievements.push(a.id);
        earned.push(a);
      }
    } catch { /* achievement checks must never break the app */ }
  }
  // Verified mark: level 10+ earns it (or owner-granted)
  if (levelForXp(profile.xp).level >= 10 && !profile.verified) profile.verified = true;
  return earned;
}

/** Update the daily streak. Returns { streaked, broken, frozen }. */
export function touchStreak(profile, today = todayKey()) {
  const s = profile.streak;
  if (!s.lastDay) {
    s.lastDay = today; s.current = 1; s.best = Math.max(s.best, 1);
    return { streaked: true, broken: false, frozen: false };
  }
  if (s.lastDay === today) return { streaked: false, broken: false, frozen: false };
  const gap = daysBetweenKeys(s.lastDay, today);
  if (gap === 1) {
    s.current += 1;
    s.best = Math.max(s.best, s.current);
    s.lastDay = today;
    return { streaked: true, broken: false, frozen: false };
  }
  if (gap === 2 && s.freezes > 0) {
    s.freezes -= 1;
    s.lastDay = today;
    return { streaked: true, broken: false, frozen: true };
  }
  const brokenFrom = s.current;
  s.current = 1;
  s.lastDay = today;
  return { streaked: true, broken: brokenFrom > 0, frozen: false, brokenFrom };
}

/* ---------------- Leaderboards ---------------- */
const SAMPLE_PEERS = [
  { handle: 'volt_wizard', xp: 8420, streak: 41 },
  { handle: 'solder_witch', xp: 6210, streak: 12 },
  { handle: 'bit_bender', xp: 5100, streak: 33 },
  { handle: 'ohm_girl', xp: 4300, streak: 7 },
  { handle: 'pwm_pirate', xp: 3900, streak: 21 },
  { handle: 'cap_captain', xp: 3100, streak: 4 },
  { handle: 'gpio_guru', xp: 2500, streak: 9 },
  { handle: 'null_pointer', xp: 1800, streak: 2 },
  { handle: 'byte_knight', xp: 1200, streak: 6 },
  { handle: 'stack_smasher', xp: 600, streak: 1 }
];

export function leaderboard(kind, profile, today = todayKey()) {
  const week = weekKey();
  const weekFactor = kind === 'weekly' ? 0.35 : 1;
  const rows = SAMPLE_PEERS.map(p => ({
    handle: p.handle,
    xp: Math.round(p.xp * weekFactor + (kind === 'friends' ? 100 : 0)),
    streak: p.streak,
    verified: p.xp > 4000,
    you: false
  }));
  if (kind !== 'global') {
    // friends board: only a subset
    return finalize(rows.filter((_, i) => i % 2 === 0), profile, kind, week);
  }
  return finalize(rows, profile, kind, week);
}

function finalize(rows, profile, kind, week) {
  rows.push({ handle: profile.handle || 'you', xp: profile.xp, streak: profile.streak.current, verified: !!profile.verified, you: true });
  rows.sort((a, b) => b.xp - a.xp);
  return {
    kind, week,
    rows: rows.map((r, i) => ({ ...r, rank: i + 1 })),
    updated: Date.now()
  };
}
