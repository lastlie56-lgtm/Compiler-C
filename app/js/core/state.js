/* CoreForge CPA — persistent app state (localStorage-backed with in-memory fallback).
 * Keeps ALL offline features working even when storage is blocked/full. */
import { createBus, deepClone, sanitizeNumber } from './util.js';

const STORAGE_KEY = 'coreforge.state.v1';

export const bus = createBus();

/** Defaults for every feature area. Merged defensively on load (old/partial states heal). */
export const DEFAULT_STATE = {
  meta: { version: 1, installedAt: Date.now(), lastOpenedAt: Date.now(), launchCount: 0 },
  legal: { acceptedVersion: null, acceptedAt: null },
  settings: {
    theme: 'forge-dark', accent: '#22d3ee', density: 'comfortable', fontSize: 14,
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    animations: true, sounds: false, reduceMotion: false, showWatermark: true,
    uiLanguage: 'en', sidebarSide: 'left', navigatorPosition: 'top',
    editorWrap: true, autoSave: true, autoCompile: true, autoFormat: false,
    tutorialsEnabled: true, tutorialFrequency: 'smart', telemetry: false,
    communityEnabled: true, aiEnabled: true, musicEnabled: true,
    highContrast: false, haptics: true, confirmDestructive: true
  },
  profile: {
    displayName: 'Maker', handle: 'maker', xp: 0, level: 1, verified: false,
    owner: false, avatarSeed: 1, createdAt: Date.now(), bio: '',
    tutorialsDone: [], tutorialsSkipped: [], achievements: [],
    streak: { current: 0, best: 0, lastDay: null, freezes: 2 },
    stats: { compiles: 0, compileFails: 0, simRuns: 0, flashes: 0, translations: 0, linesWritten: 0, lessonsDone: 0, logins: 0 }
  },
  editor: {
    openTabs: [], activeTab: null, files: {}, folders: [], recentFiles: [],
    searchHistory: [], replaceHistory: []
  },
  sim: { circuits: {}, activeCircuit: null },
  community: {
    messages: [], flagged: [], bannedUsers: [], boardEnabled: true,
    friends: [], invites: [], lastModeration: null
  },
  music: { playlist: [], volume: 0.8, shuffle: false, repeat: 'off', lastTrack: null },
  ai: { conversations: [], personality: 'buddy' },
  updates: { lastCheck: null, channel: 'stable', installed: [], dismissed: [] },
  security: { appLockEnabled: false, failedAttempts: 0, lockedUntil: 0, lastIntegrityCheck: null },
  online: { syncedOnce: false, cloudTargets: [], lastSync: null }
};

function mergeDefaults(base, saved) {
  if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) return deepClone(base);
  const out = Array.isArray(base) ? deepClone(saved) : deepClone(base);
  if (!Array.isArray(base)) {
    for (const k of Object.keys(base)) {
      if (!(k in saved)) continue;
      const b = base[k], s = saved[k];
      if (b && typeof b === 'object' && !Array.isArray(b) && s && typeof s === 'object' && !Array.isArray(s)) {
        out[k] = mergeDefaults(b, s);
      } else if (s !== undefined && (typeof s === typeof b || b === null)) {
        out[k] = (typeof s === 'number') ? sanitizeNumber(s, b) : s;
      }
    }
    for (const k of Object.keys(saved)) if (!(k in out)) out[k] = saved[k];
  }
  return out;
}

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    const probe = '__cf_probe__';
    s.setItem(probe, '1'); s.removeItem(probe);
    return s;
  } catch { return null; }
}

const mem = new Map();
const storage = safeStorage();

export const store = {
  state: deepClone(DEFAULT_STATE),

  load() {
    try {
      const raw = storage ? storage.getItem(STORAGE_KEY) : (mem.get(STORAGE_KEY) ?? null);
      if (!raw) return this.state;
      const saved = JSON.parse(raw);
      this.state = mergeDefaults(DEFAULT_STATE, saved);
      this.state.meta.lastOpenedAt = Date.now();
      this.state.meta.launchCount = sanitizeNumber(this.state.meta.launchCount, 0) + 1;
    } catch (e) {
      console.error('[state] load failed, using defaults:', e);
      this.state = deepClone(DEFAULT_STATE);
      this.state.meta.launchCount = 1;
    }
    return this.state;
  },

  save() {
    try {
      const raw = JSON.stringify(this.state);
      if (storage) storage.setItem(STORAGE_KEY, raw);
      else mem.set(STORAGE_KEY, raw);
      return true;
    } catch (e) {
      // Quota errors must NEVER crash the app: keep going in-memory.
      console.warn('[state] save failed (quota?) — continuing in memory:', e?.name || e);
      try { mem.set(STORAGE_KEY, JSON.stringify(this.state)); } catch { /* ignore */ }
      bus.emit('state:quota-exceeded');
      return false;
    }
  },

  update(path, value) {
    const parts = path.split('.');
    let node = this.state;
    for (let i = 0; i < parts.length - 1; i++) {
      if (node[parts[i]] === undefined || typeof node[parts[i]] !== 'object') node[parts[i]] = {};
      node = node[parts[i]];
    }
    node[parts[parts.length - 1]] = value;
    bus.emit('state:change', { path, value });
    this.save();
    return value;
  },

  get(path, fallback = undefined) {
    const parts = path.split('.');
    let node = this.state;
    for (const p of parts) {
      if (node === null || typeof node !== 'object' || !(p in node)) return fallback;
      node = node[p];
    }
    return node === undefined ? fallback : node;
  },

  reset() {
    this.state = deepClone(DEFAULT_STATE);
    this.state.meta.launchCount = 1;
    this.save();
    bus.emit('state:reset');
    return this.state;
  },

  export() { return JSON.stringify(this.state, null, 2); },

  import(json) {
    const saved = JSON.parse(json); // throws → caller handles
    this.state = mergeDefaults(DEFAULT_STATE, saved);
    this.save();
    bus.emit('state:imported');
    return this.state;
  }
};
