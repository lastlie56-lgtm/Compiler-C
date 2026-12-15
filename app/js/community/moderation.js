/* CoreForge CPA — community safety: message + file scanning, flagging, enforcement.
 * Combines the security module's primitives into the community pipeline. Flags are
 * scored so the owner can review; critical findings block automatically (ToS §4). */
import { moderateText, moderateFileName, inspectArchiveEntries, sha256Hex } from '../core/security.js';

export const MOD_LEVELS = { CLEAN: 0, REVIEW: 1, BLOCKED: 2 };

const EXECUTABLE_MAGICS = [
  { bytes: [0x4d, 0x5a], label: 'Windows executable' },
  { bytes: [0x7f, 0x45, 0x4c, 0x46], label: 'Linux executable' },
  { bytes: [0xca, 0xfe, 0xba, 0xbe], label: 'Java class / Mach-O' },
  { bytes: [0x50, 0x4b, 0x03, 0x04], label: 'Zip archive' },
  { bytes: [0x52, 0x61, 0x72, 0x21], label: 'RAR archive' },
  { bytes: [0x37, 0x7a, 0xbc, 0xaf], label: '7z archive' },
  { bytes: [0x1f, 0x8b], label: 'Gzip archive' },
  { bytes: [0x7f, 0x45, 0x4c], label: 'ELF binary' }
];

const IMAGE_MAGICS = [
  { bytes: [0x89, 0x50, 0x4e, 0x47], ext: '.png' },
  { bytes: [0xff, 0xd8, 0xff], ext: '.jpg' },
  { bytes: [0x47, 0x49, 0x46, 0x38], ext: '.gif' },
  { bytes: [0x52, 0x49, 0x46, 0x46], ext: '.webp' }
];

export function scanMessage(text, meta = {}) {
  const t = moderateText(text);
  const findings = [...t.findings];
  // velocity check (spam bursts)
  if (meta.recentCount > 8) {
    findings.push({ severity: 'warning', code: 'MSG_VELOCITY', message: 'Slow down — too many messages in a short time' });
  }
  const level = findings.some(f => f.severity === 'critical') ? MOD_LEVELS.BLOCKED
    : findings.length ? MOD_LEVELS.REVIEW : MOD_LEVELS.CLEAN;
  return { level, findings, hash: sha256Hex(String(text)).slice(0, 16) };
}

export function scanFile({ name, size, bytes, entries }) {
  const findings = [];
  let level = MOD_LEVELS.CLEAN;

  const nameScan = moderateFileName(name);
  findings.push(...nameScan.findings);

  if (size > 50 * 1024 * 1024) {
    findings.push({ severity: 'critical', code: 'FILE_TOO_BIG', message: 'Files over 50 MB cannot be shared on the community board' });
  }
  if (size === 0) {
    findings.push({ severity: 'warning', code: 'FILE_EMPTY', message: 'Empty file' });
  }

  if (bytes && bytes.length >= 4) {
    for (const m of EXECUTABLE_MAGICS) {
      if (m.bytes.every((b, i) => bytes[i] === b)) {
        const isArchive = m.label.includes('archive');
        findings.push({
          severity: isArchive ? 'info' : 'critical',
          code: isArchive ? 'FILE_ARCHIVE' : 'FILE_EXEC_MAGIC',
          message: `Content signature: ${m.label}`
        });
        break;
      }
    }
    // image magic must match extension
    const img = IMAGE_MAGICS.find(im => im.bytes.every((b, i) => bytes[i] === b));
    const lower = String(name || '').toLowerCase();
    if (img && !lower.endsWith(img.ext) && !lower.endsWith('.jpeg') && !lower.endsWith('.webp')) {
      findings.push({ severity: 'warning', code: 'FILE_EXT_MISMATCH', message: `File content looks like ${img.ext} but the name says otherwise` });
    }
  }

  if (entries && entries.length) {
    const zipScan = inspectArchiveEntries(entries);
    findings.push(...zipScan.findings);
    if (zipScan.ratio > 100) {
      findings.push({ severity: 'critical', code: 'FILE_ZIP_BOMB', message: `Archive expands ${zipScan.ratio.toFixed(0)}× — possible zip bomb` });
    }
  }

  if (findings.some(f => f.severity === 'critical')) level = MOD_LEVELS.BLOCKED;
  else if (findings.length) level = MOD_LEVELS.REVIEW;

  return {
    level, findings,
    sha256: bytes ? sha256Hex(bytes) : null,
    summary: level === MOD_LEVELS.BLOCKED ? 'Blocked by safety scan'
      : level === MOD_LEVELS.REVIEW ? 'Allowed with flags for review'
        : 'Clean'
  };
}

/** Owner/moderation actions with audit entries. */
export class ModerationQueue {
  constructor(initial = { flagged: [], bannedUsers: [], actions: [] }) {
    this.flagged = initial.flagged || [];
    this.bannedUsers = initial.bannedUsers || [];
    this.actions = initial.actions || [];
  }
  flag(messageId, reason, byUser = 'user') {
    if (this.flagged.some(f => f.messageId === messageId)) return false;
    this.flagged.push({ messageId, reason, byUser, at: Date.now(), status: 'open' });
    this.actions.push({ type: 'flag', messageId, reason, byUser, at: Date.now() });
    return true;
  }
  resolve(messageId, verdict, byOwner = 'owner') {
    const f = this.flagged.find(x => x.messageId === messageId);
    if (f) f.status = verdict;
    this.actions.push({ type: 'resolve', messageId, verdict, byOwner, at: Date.now() });
  }
  ban(handle, reason, byOwner = 'owner') {
    if (!this.bannedUsers.includes(handle)) this.bannedUsers.push(handle);
    this.actions.push({ type: 'ban', handle, reason, byOwner, at: Date.now() });
  }
  unban(handle) {
    this.bannedUsers = this.bannedUsers.filter(h => h !== handle);
    this.actions.push({ type: 'unban', handle, at: Date.now() });
  }
  isBanned(handle) { return this.bannedUsers.includes(handle); }
  openFlags() { return this.flagged.filter(f => f.status === 'open'); }
  serialize() { return { flagged: this.flagged, bannedUsers: this.bannedUsers, actions: this.actions.slice(-500) }; }
}

/** Global kill switch model (owner-only). Reason is mandatory + audited. */
export class KillSwitch {
  constructor(initial = { active: false, reason: '', by: '', at: null }) {
    this.state = { ...initial };
  }
  engage(reason, by = 'owner') {
    if (!reason || String(reason).trim().length < 4) {
      return { ok: false, error: 'A shutdown reason (4+ chars) is required for the audit log' };
    }
    this.state = { active: true, reason: String(reason).trim().slice(0, 400), by, at: Date.now() };
    return { ok: true, state: this.state };
  }
  release(by = 'owner') {
    this.state = { active: false, reason: '', by, at: Date.now(), released: true };
    return { ok: true, state: this.state };
  }
  get active() { return !!this.state.active; }
}
