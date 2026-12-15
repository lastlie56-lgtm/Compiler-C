#!/usr/bin/env node
/* CoreForge CPA — update manifest signer (owner-side tool).
 * Usage:
 *   node tools/sign-update.mjs --genkey cert/demo-keys.mjs
 *   node tools/sign-update.mjs --key cert/demo-keys.mjs --manifest app/updates/channel-stable.json
 * The manifest's "signature" field is an ECDSA P-256 signature over the canonical
 * manifest JSON (see app/js/updates/updater.js canonicalManifest). */
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const getArg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};

function canonicalManifest(m) {
  const ordered = {};
  for (const k of ['version', 'channel', 'notes', 'url', 'sha256', 'publishedAt']) {
    if (m[k] !== undefined) ordered[k] = m[k];
  }
  return JSON.stringify(ordered);
}

function b64url(u8) {
  return Buffer.from(u8).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

if (args.includes('--genkey')) {
  const path = getArg('--genkey') || 'cert/demo-keys.mjs';
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']
  );
  const pub = await crypto.subtle.exportKey('jwk', publicKey);
  const priv = await crypto.subtle.exportKey('jwk', privateKey);
  writeFileSync(path, `// DEMO / release keypair — KEEP THE PRIVATE KEY OUT OF GIT!\n` +
    `export const PUBLIC_JWK = ${JSON.stringify(pub, null, 2)};\n` +
    `export const PRIVATE_JWK = ${JSON.stringify(priv, null, 2)};\n`);
  console.log(`Keypair written to ${path}`);
  console.log('PUBLIC JWK (goes into app/js/core/security.js):');
  console.log(JSON.stringify(pub, null, 2));
  process.exit(0);
}

const keyPath = getArg('--key') || 'cert/demo-keys.mjs';
const manifestPath = getArg('--manifest') || 'app/updates/channel-stable.json';

if (!existsSync(keyPath)) {
  console.error(`Key file not found: ${keyPath}. Run with --genkey first.`);
  process.exit(1);
}
const keys = await import(`../${keyPath}`);
const privateKey = await crypto.subtle.importKey(
  'jwk', keys.PRIVATE_JWK, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
);

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const payload = canonicalManifest(manifest);
const sig = await crypto.subtle.sign(
  { name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(payload)
);
manifest.signature = b64url(new Uint8Array(sig));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Signed ${manifestPath} for version ${manifest.version}`);
