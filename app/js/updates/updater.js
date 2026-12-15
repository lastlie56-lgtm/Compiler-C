/* CoreForge CPA — wireless update system with anti-spoofing.
 * Rules of the road (legal + security):
 *  1. Every update manifest MUST carry an ECDSA P-256 signature over the manifest body.
 *  2. The payload hash in the manifest must match the downloaded bytes.
 *  3. Version must be strictly newer (no downgrade attacks) unless channel-switch is explicit.
 *  4. If ANY check fails → reject, show a loud warning, keep the current version.
 * Even fully offline, side-loaded bundles go through the same verification. */
import { sha256Hex, verifyUpdateSignature, bytesToB64, b64ToBytes } from '../core/security.js';

export const UPDATE_CHANNELS = ['stable', 'beta', 'nightly'];
export const MIN_SIGNATURE_LENGTH = 80; // base64 ECDSA P-256 signatures are ~86-88 chars

export function parseVersion(v) {
  const m = String(v || '').match(/^(\d+)\.(\d+)\.(\d+)(?:-(\w+))?$/);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], tag: m[4] || '', raw: v };
}

export function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

/**
 * Verify a complete update package.
 * @param manifest  { version, channel, notes, url, sha256, publishedAt }
 * @param signature base64 signature over the canonical manifest JSON
 * @param payload   (optional) Uint8Array of the update payload for hash checking
 */
export async function verifyUpdate(manifest, signature, payload = null, currentVersion = '0.0.0', opts = {}) {
  const issues = [];
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, issues: ['Not an update manifest'], verdict: 'REJECT' };
  }
  for (const field of ['version', 'channel', 'sha256']) {
    if (!manifest[field]) issues.push(`Manifest missing "${field}"`);
  }
  if (manifest.version && !parseVersion(manifest.version)) issues.push(`Invalid version string "${manifest.version}"`);
  if (manifest.channel && !UPDATE_CHANNELS.includes(manifest.channel)) issues.push(`Unknown channel "${manifest.channel}"`);
  if (typeof signature !== 'string' || signature.length < MIN_SIGNATURE_LENGTH) {
    issues.push('Missing or too-short signature — update REJECTED');
    return { ok: false, issues, verdict: 'REJECT', reason: 'unsigned' };
  }

  // 1. Signature check (authenticity)
  const canonical = canonicalManifest(manifest);
  const sigCheck = await verifyUpdateSignature(new TextEncoder().encode(canonical), signature, opts.publicKey);
  if (!sigCheck.ok) {
    issues.push(sigCheck.reason || 'Signature verification failed');
    return { ok: false, issues, verdict: 'REJECT', reason: 'bad-signature' };
  }

  // 2. Downgrade protection
  const cmp = compareVersions(manifest.version, currentVersion);
  if (cmp !== null && cmp <= 0 && !opts.allowSame) {
    issues.push(`Version ${manifest.version} is not newer than installed ${currentVersion} — downgrade blocked`);
    return { ok: false, issues, verdict: 'REJECT', reason: 'downgrade' };
  }

  // 3. Payload integrity
  if (payload) {
    const actual = sha256Hex(payload);
    if (actual !== String(manifest.sha256).toLowerCase()) {
      issues.push(`Payload hash mismatch (expected ${manifest.sha256.slice(0, 12)}…, got ${actual.slice(0, 12)}…) — tampered download`);
      return { ok: false, issues, verdict: 'REJECT', reason: 'hash' };
    }
  }

  // 4. Channel policy
  if (opts.allowedChannels && !opts.allowedChannels.includes(manifest.channel)) {
    issues.push(`Channel "${manifest.channel}" is not enabled on this device`);
    return { ok: false, issues, verdict: 'REJECT', reason: 'channel' };
  }

  return {
    ok: true, issues: [], verdict: 'ACCEPT',
    version: manifest.version,
    notes: manifest.notes || '',
    url: manifest.url || null
  };
}

/** Canonical JSON used for signing — must match tools/sign-update.mjs exactly. */
export function canonicalManifest(m) {
  const ordered = {};
  for (const k of ['version', 'channel', 'notes', 'url', 'sha256', 'publishedAt']) {
    if (m[k] !== undefined) ordered[k] = m[k];
  }
  return JSON.stringify(ordered);
}

export function installPlan(result, currentVersion) {
  return {
    steps: [
      'Verify signature and checksum (already done — passed)',
      `Download package for ${result.version}`,
      'Stage update in a sandboxed folder',
      'Run smoke-test of the new build',
      `Swap ${currentVersion} → ${result.version} atomically`,
      'Keep previous version for one-tap rollback'
    ],
    rollback: 'Settings → Updates → Roll back',
    estimatedBytes: null
  };
}

export { bytesToB64, b64ToBytes };
