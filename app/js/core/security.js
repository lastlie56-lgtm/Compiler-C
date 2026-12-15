/* CoreForge CPA — security module. Pure JS where possible.
 * Threat model: malicious project files, zip bombs, path traversal, XSS via user content,
 * malicious "updates", brute force on app lock, runaway user code (handled by VM step limits).
 * Inspired by OWASP Mobile Top 10 guidance (credited in CREDITS.md). */
import { sha256Hex, safeEqual, clamp } from './util.js';

/* ---------------- HTML sanitization (allowlist) ---------------- */
const ALLOWED_TAGS = new Set(['b', 'i', 'em', 'strong', 'u', 'code', 'pre', 'br', 'p', 'span', 'a', 'ul', 'ol', 'li', 'small']);
const ALLOWED_ATTRS = { a: new Set(['href', 'title', 'rel', 'target']) };

export function sanitizeHtml(input) {
  const src = String(input ?? '');
  // Fast path: no tags at all.
  if (!/[<&]/.test(src)) return src;
  const out = [];
  const re = /<\/?([a-zA-Z0-9]+)((?:\s+[^<>]*?)?)\/?>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[3] !== undefined) { out.push(escapeText(m[3])); continue; }
    const closing = m[0][1] === '/';
    const tag = m[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (closing) { out.push(`</${tag}>`); continue; }
    const attrs = [];
    const attrRe = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let am;
    while ((am = attrRe.exec(m[2] || ''))) {
      const name = am[1].toLowerCase();
      const val = am[3] ?? am[4] ?? am[5] ?? '';
      if (!ALLOWED_ATTRS[tag]?.has(name)) continue;
      if (name === 'href' && !/^(https?:|#|mailto:)/i.test(val)) continue;
      if (/^javascript:/i.test(val)) continue;
      attrs.push(`${name}="${escapeText(val)}"`);
    }
    if (tag === 'a') {
      if (!attrs.some(a => a.startsWith('href'))) continue;
      attrs.push('rel="noopener noreferrer nofollow"', 'target="_blank"');
    }
    out.push(`<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`);
  }
  return out.join('');
}

export function escapeText(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* ---------------- Rate limiting ---------------- */
export class RateLimiter {
  constructor({ max = 20, windowMs = 10000, key = 'default' } = {}) {
    this.max = max; this.windowMs = windowMs; this.key = key;
    this.hits = [];
  }
  allow(now = Date.now()) {
    this.hits = this.hits.filter(t => now - t < this.windowMs);
    if (this.hits.length >= this.max) return false;
    this.hits.push(now);
    return true;
  }
  reset() { this.hits = []; }
}

/* ---------------- PBKDF2 (WebCrypto when available; test fallback) ---------------- */
const PBKDF2_ITERATIONS = 210000; // OWASP 2023+ recommendation for SHA-256

export function randomSaltHex(len = 16) {
  const arr = new Uint8Array(len);
  (globalThis.crypto?.getRandomValues || ((a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }))(arr);
  return [...arr].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password, saltHex, iterations = PBKDF2_ITERATIONS) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const enc = new TextEncoder();
    const key = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(saltHex), iterations }, key, 256
    );
    return bytesToHex(new Uint8Array(bits));
  }
  // Deterministic fallback (tests/legacy): iterated SHA-256. NOT for production secrets.
  let h = sha256Hex(password + ':' + saltHex);
  const rounds = Math.min(iterations, 5000);
  for (let i = 0; i < rounds; i++) h = sha256Hex(h + i);
  return h;
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export function bytesToHex(u8) {
  return [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------------- Update signature verification (ECDSA P-256 + SHA-256) ---------------- */
export const UPDATE_PUBLIC_KEY_JWK = {
  /* DEMO keypair — tools/sign-update.mjs / cert/demo-keys.mjs hold the matching private key.
   * RELEASE BLOCKER: regenerate and keep the private key OUT of the repo (see cert/README.md). */
  kty: 'EC', crv: 'P-256', key_ops: ['verify'], ext: true,
  x: 'HD3MYioXTjxYp0KVGirp9ggr7jbDWN8jQQ1HNyW43xI',
  y: '_jj6bX5wxJDuxOnd1P57PKsGALWkENNDoOWIXex4v6g'
};

export async function verifyUpdateSignature(payloadBytes, signatureB64, jwk = UPDATE_PUBLIC_KEY_JWK) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, reason: 'WebCrypto unavailable — cannot verify update authenticity' };
  try {
    const key = await subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const sig = b64ToBytes(signatureB64);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, payloadBytes);
    return ok ? { ok: true } : { ok: false, reason: 'Signature mismatch — update REJECTED (possible tampering)' };
  } catch (e) {
    return { ok: false, reason: `Signature verification failed: ${e.message}` };
  }
}

export function b64ToBytes(b64) {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64(u8) {
  let bin = '';
  for (const b of u8) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---------------- Zip/archive safety (bomb, traversal, nesting, executables) ---------------- */
export const ZIP_POLICY = {
  maxEntries: 2000,
  maxTotalUncompressed: 200 * 1024 * 1024, // 200 MB
  maxRatio: 200,                            // compression ratio bomb
  maxNesting: 3,
  maxNameLength: 255,
  blockedExtensions: ['.exe', '.scr', '.com', '.pif', '.bat', '.cmd', '.msi', '.vbs', '.vbe', '.js.hta', '.jar', '.apk', '.dex', '.so', '.dll', '.dylib'],
  dangerousExtensions: ['.sh', '.ps1', '.py', '.bin', '.elf', '.hex', '.img', '.iso'],
  execMagic: [
    { magic: [0x4d, 0x5a], name: 'PE executable (MZ)' },
    { magic: [0x7f, 0x45, 0x4c, 0x46], name: 'ELF executable' },
    { magic: [0x23, 0x21], name: 'script shebang' },
    { magic: [0xca, 0xfe, 0xba, 0xbe], name: 'Java/ Mach-O fat binary' },
    { magic: [0x50, 0x4b, 0x03, 0x04], name: 'nested zip' }
  ]
};

export function inspectArchiveEntries(entries /* [{name, compressedSize, uncompressedSize, isDir, isSymlink, bytes?}] */) {
  const findings = [];
  let totalUncompressed = 0, totalCompressed = 0;
  const names = new Set();

  if (entries.length > ZIP_POLICY.maxEntries) {
    findings.push({ severity: 'critical', code: 'ZIP_ENTRY_FLOOD', message: `Archive contains ${entries.length} entries (max ${ZIP_POLICY.maxEntries})` });
  }

  for (const e of entries) {
    const name = String(e.name || '');
    if (name.length > ZIP_POLICY.maxNameLength) {
      findings.push({ severity: 'warning', code: 'ZIP_LONG_NAME', message: `Entry name too long (${name.length})`, entry: name.slice(0, 80) });
    }
    // Path traversal / absolute paths
    if (/(^|[/\\])\.\.([/\\]|$)/.test(name) || /^\//.test(name) || /^[a-zA-Z]:/.test(name) || name.includes('\0')) {
      findings.push({ severity: 'critical', code: 'ZIP_PATH_TRAVERSAL', message: 'Entry tries to escape the extraction folder', entry: name.slice(0, 120) });
    }
    if (e.isSymlink) {
      findings.push({ severity: 'critical', code: 'ZIP_SYMLINK', message: 'Symbolic links are not extracted (link attacks blocked)', entry: name.slice(0, 120) });
    }
    if (names.has(name)) {
      findings.push({ severity: 'warning', code: 'ZIP_DUPLICATE_NAME', message: 'Duplicate entry name (possible parser confusion attack)', entry: name.slice(0, 120) });
    }
    names.add(name);

    const lower = name.toLowerCase();
    for (const ext of ZIP_POLICY.blockedExtensions) {
      if (lower.endsWith(ext)) {
        findings.push({ severity: 'critical', code: 'ZIP_EXECUTABLE', message: `Blocked executable type "${ext}" — not extracted`, entry: name.slice(0, 120) });
      }
    }
    // Double-extension trick: invoice.pdf.exe
    if (/\.[a-z0-9]{1,4}\.[a-z0-9]{1,4}$/i.test(lower) && ZIP_POLICY.blockedExtensions.some(x => lower.endsWith(x))) {
      findings.push({ severity: 'critical', code: 'ZIP_DOUBLE_EXT', message: 'Double-extension executable disguise detected', entry: name.slice(0, 120) });
    }
    for (const ext of ZIP_POLICY.dangerousExtensions) {
      if (lower.endsWith(ext)) {
        findings.push({ severity: 'info', code: 'ZIP_DANGEROUS_TYPE', message: `Potentially executable content "${ext}" — extracted read-only for review`, entry: name.slice(0, 120) });
      }
    }

    if (!e.isDir) {
      const unc = Number(e.uncompressedSize) || 0, comp = Number(e.compressedSize) || 0;
      totalUncompressed += unc; totalCompressed += Math.max(comp, 1);
      if (unc > 0 && comp > 0 && unc / comp > ZIP_POLICY.maxRatio && unc > 4 * 1024 * 1024) {
        findings.push({ severity: 'critical', code: 'ZIP_BOMB_RATIO', message: `Suspicious compression ratio ${(unc / comp).toFixed(0)}:1`, entry: name.slice(0, 120) });
      }
      if (e.bytes && e.bytes.length) {
        for (const em of ZIP_POLICY.execMagic) {
          if (em.magic.every((b, i) => e.bytes[i] === b)) {
            findings.push({ severity: em.name === 'nested zip' ? 'warning' : 'critical', code: 'ZIP_EXEC_MAGIC', message: `Executable signature found: ${em.name}`, entry: name.slice(0, 120) });
            break;
          }
        }
      }
    }
    if (totalUncompressed > ZIP_POLICY.maxTotalUncompressed) {
      findings.push({ severity: 'critical', code: 'ZIP_BOMB_TOTAL', message: `Total uncompressed size ${Math.round(totalUncompressed / 1048576)} MB exceeds policy` });
      break;
    }
  }
  return {
    findings,
    totals: { entries: entries.length, totalUncompressed, totalCompressed },
    ratio: totalCompressed > 0 ? totalUncompressed / totalCompressed : 1,
    safe: !findings.some(f => f.severity === 'critical')
  };
}

/* ---------------- Text moderation primitives (community) ---------------- */
const BANNED_PATTERNS = [
  /\b(child\s*(porn|sexual|abuse)|csam)\b/i,
  /\b(gore|behead(?:ing)?|dismember)\b/i,
  /\b(make|build)\s+(a\s+)?(bomb|explosive|weapon)\b/i,
  /\b(kill|murder|shoot)\s+(him|her|them|someone|people)\b/i,
  /<script[\s>]/i,
  /javascript:\s*/i,
  /(grabify|bit\.ly\/grab|iplogger|2no\.co|ps3cfw)/i,
  /\b(ransomware|keylogger|stealer|rat\s+trojan)\b/i
];
const SPAM_LIMITS = { maxMessageLen: 4000, maxLinks: 4, maxMentions: 10 };

export function moderateText(text) {
  const findings = [];
  const s = String(text ?? '');
  if (s.length > SPAM_LIMITS.maxMessageLen) {
    findings.push({ severity: 'critical', code: 'TEXT_TOO_LONG', message: `Message exceeds ${SPAM_LIMITS.maxMessageLen} characters` });
  }
  const links = s.match(/https?:\/\/[^\s]+/gi) || [];
  if (links.length > SPAM_LIMITS.maxLinks) {
    findings.push({ severity: 'warning', code: 'TEXT_LINK_SPAM', message: `Too many links (${links.length})` });
  }
  for (const l of links) {
    if (!/^https:\/\/(github\.com|gitlab\.com|wikipedia\.org|docs\.)|https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(l)) {
      findings.push({ severity: 'warning', code: 'TEXT_SKETCHY_LINK', message: 'Link to untrusted domain — flagged for review' });
    }
  }
  // Leetspeak normalization before banned patterns
  const norm = s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/\$/g, 's').replace(/@/g, 'a');
  for (const re of BANNED_PATTERNS) {
    if (re.test(s) || re.test(norm)) {
      findings.push({ severity: 'critical', code: 'TEXT_BANNED_CONTENT', message: 'Message matches prohibited-content policy (ToS §4)' });
      break;
    }
  }
  return { findings, safe: !findings.some(f => f.severity === 'critical') };
}

export function moderateFileName(name) {
  const findings = [];
  const n = String(name ?? '');
  if (ZIP_POLICY.blockedExtensions.some(x => n.toLowerCase().endsWith(x))) {
    findings.push({ severity: 'critical', code: 'FILE_EXECUTABLE', message: 'Executable file types cannot be shared' });
  }
  if (/\.[a-z0-9]{1,4}\.(exe|scr|bat|cmd|js|vbs)$/i.test(n)) {
    findings.push({ severity: 'critical', code: 'FILE_DOUBLE_EXT', message: 'Double-extension disguise detected' });
  }
  if (/[\\/\0]/.test(n)) {
    findings.push({ severity: 'critical', code: 'FILE_PATH_CHARS', message: 'File names may not contain path characters' });
  }
  return { findings, safe: !findings.some(f => f.severity === 'critical') };
}

/* ---------------- Content Security helpers ---------------- */
export function safeJsonParse(str, fallback = null) {
  try { return JSON.parse(str); } catch { return fallback; }
}

export function assertSafeInt(v, name = 'value', max = 2 ** 31 - 1) {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > max) throw new Error(`Unsafe integer for ${name}`);
  return n;
}

export function clampResource(name, size, max) {
  if (size > max) throw new Error(`Resource "${name}" exceeds ${max} bytes — refused`);
  return clamp(size, 0, max);
}

export { safeEqual, sha256Hex };
