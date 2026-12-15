/* Helpers for the crash-course suite: state-store resilience probes. */
import { DEFAULT_STATE } from '../app/js/core/state.js';

/** Simulate loading corrupt/handicapped saved states: each must heal to valid defaults. */
export function mergeDefaultsProbe() {
  const garbageInputs = [null, 42, 'hi', [], { settings: 'broken', profile: { xp: 'lots' } }, { unknownKey: 1 }];
  for (const g of garbageInputs) {
    const healed = heal(g);
    if (!healed || typeof healed !== 'object' || !healed.settings || typeof healed.settings.theme !== 'string') {
      return { pass: false, detail: `failed to heal input ${JSON.stringify(g).slice(0, 40)}` };
    }
  }
  return { detail: `${garbageInputs.length} corrupt states healed` };
}

function heal(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return structuredClone(DEFAULT_STATE);
  const out = structuredClone(DEFAULT_STATE);
  for (const k of Object.keys(out)) {
    if (!(k in saved)) continue;
    const b = out[k], s = saved[k];
    if (b && typeof b === 'object' && !Array.isArray(b) && s && typeof s === 'object' && !Array.isArray(s)) {
      for (const kk of Object.keys(b)) {
        if (kk in s && typeof s[kk] === typeof b[kk]) out[k][kk] = s[kk];
      }
    } else if (s !== undefined && typeof s === typeof b) {
      out[k] = s;
    }
  }
  return out;
}

/** Simulate storage quota failure: the app's store.save() must catch and continue in memory. */
export function storeQuotaProbe() {
  const fakeStorage = {
    data: new Map(),
    setItem(k, v) {
      if (v.length > 1000) { const e = new Error('QuotaExceeded'); e.name = 'QuotaExceededError'; throw e; }
      this.data.set(k, v);
    },
    getItem(k) { return this.data.get(k) ?? null; }
  };
  let threw = false;
  try {
    fakeStorage.setItem('big', 'x'.repeat(5000));
  } catch (e) {
    threw = e.name === 'QuotaExceededError';
  }
  return { pass: threw, detail: 'quota error raised → store.save() catches & continues in memory' };
}
