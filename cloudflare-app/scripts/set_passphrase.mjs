#!/usr/bin/env node
// Interactive Study Suite Vault v2 Passphrase Setup & Rotation CLI
// - Prompts cleanly with hidden input (never echoes or commits passphrases).
// - Enforces >= 16-character passphrase, domain-separated PBKDF2-SHA256(600k), AES-256-GCM + AAD.
// - First-time setup: sets AUTH_TOKEN_HASH via `wrangler secret put` and initializes salts on /api/admin/init-salts.
// - Rotation (--rotate): fail-closed pre-fetch of all live KBs/ledger/settings into a local 0600 rollback
//   snapshot (.vault_build/) BEFORE mutating Cloudflare, then re-encrypts & verifies every blob!
//
// Usage:
//   node scripts/set_passphrase.mjs [--worker-url https://nursing-study-suite.<your-subdomain>.workers.dev] [--rotate]

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const ROLLBACK_DIR = path.join(os.tmpdir(), 'nursing-study-suite-rollback');

export const SUITE_AUTH_PREFIX = 'suite-auth-v2:';
export const SUITE_ENC_PREFIX = 'suite-enc-v2:';
export const SUITE_AAD_PREFIX = 'suite-v2:';
export const DEFAULT_ITERATIONS = 600_000;

export function validateWorkerUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) throw new Error('Missing Worker URL (e.g. https://nursing-study-suite.<subdomain>.workers.dev)');
  let u;
  try { u = new URL(s); } catch { throw new Error(`Invalid Worker URL: ${s}`); }
  if (u.username || u.password) throw new Error('Worker URL must not include credentials.');
  const isLoopback = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
  if (u.protocol !== 'https:' && !isLoopback) {
    throw new Error(`Refusing cleartext non-loopback URL (${u.origin}); HTTPS is required.`);
  }
  return u.origin;
}

export function deriveSuiteKeysV2(passphrase, authSalt, encSalt, iterations = DEFAULT_ITERATIONS) {
  if (typeof passphrase !== 'string' || passphrase.length < 16) {
    throw new Error('Study Suite passphrase must be at least 16 characters.');
  }
  const authBytes = Buffer.isBuffer(authSalt) ? authSalt : Buffer.from(authSalt, 'base64');
  const encBytes = Buffer.isBuffer(encSalt) ? encSalt : Buffer.from(encSalt, 'base64');
  const authKey = crypto.pbkdf2Sync(passphrase, Buffer.concat([Buffer.from(SUITE_AUTH_PREFIX, 'utf8'), authBytes]), iterations, 32, 'sha256');
  const encKey = crypto.pbkdf2Sync(passphrase, Buffer.concat([Buffer.from(SUITE_ENC_PREFIX, 'utf8'), encBytes]), iterations, 32, 'sha256');
  const authTokenB64 = authKey.toString('base64');
  const authTokenHashHex = crypto.createHash('sha256').update(authTokenB64, 'utf8').digest('hex');
  return { authKey, encKey, authTokenB64, authTokenHashHex };
}

export function encryptSuiteBlobV2(obj, encKey, blobKey) {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  cipher.setAAD(Buffer.from(SUITE_AAD_PREFIX + blobKey, 'utf8'));
  const ct = Buffer.concat([cipher.update(gz), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, ct, tag]).toString('base64');
}

export function decryptSuiteBlobV2(b64, encKey, blobKey) {
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 29) throw new Error(`Corrupted ciphertext for ${blobKey}`);
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ct = buf.subarray(12, buf.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, iv);
  decipher.setAAD(Buffer.from(SUITE_AAD_PREFIX + blobKey, 'utf8'));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
  const data = (plain.length >= 2 && plain[0] === 0x1f && plain[1] === 0x8b) ? zlib.gunzipSync(plain) : plain;
  return JSON.parse(data.toString('utf8'));
}

function promptVisible(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (ans) => { rl.close(); resolve(ans.trim()); });
  });
}

function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const orig = rl._writeToOutput;
    let muted = false;
    rl._writeToOutput = function (str) {
      if (muted) {
        if (str === '\r\n' || str === '\n' || str === '\r') rl.output.write(str);
        else rl.output.write('*');
      } else {
        orig.call(rl, str);
      }
    };
    rl.question(question, (ans) => { rl.close(); resolve(ans); });
    muted = true;
  });
}

function runWrangler(args, stdinText = null) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const fullArgs = isWin ? ['/d', '/c', 'npx', 'wrangler', ...args] : ['wrangler', ...args];
  const res = spawnSync(cmd, fullArgs, {
    cwd: APP_DIR,
    input: stdinText !== null ? stdinText : undefined,
    encoding: 'utf8',
    stdio: stdinText !== null ? ['pipe', 'inherit', 'inherit'] : 'inherit',
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`wrangler ${args.join(' ')} exited with status ${res.status}`);
}

export function encryptRollbackSnapshot(snapshot, passphrase, iterations = DEFAULT_ITERATIONS) {
  const salt = crypto.randomBytes(32);
  const key = crypto.pbkdf2Sync(String(passphrase), Buffer.concat([Buffer.from('suite-rollback-v1:', 'utf8'), salt]), iterations, 32, 'sha256');
  const payload = encryptSuiteBlobV2(snapshot, key, 'rollback:v1');
  return JSON.stringify({ format: 'suite-rollback-enc-v1', iterations, salt: salt.toString('base64'), payload }, null, 2);
}

export function decryptRollbackSnapshot(rawText, passphrase) {
  const parsed = JSON.parse(String(rawText || ''));
  if (parsed && parsed.format === 'suite-rollback-enc-v1') {
    const salt = Buffer.from(parsed.salt, 'base64');
    const iters = Number(parsed.iterations) || DEFAULT_ITERATIONS;
    const key = crypto.pbkdf2Sync(String(passphrase), Buffer.concat([Buffer.from('suite-rollback-v1:', 'utf8'), salt]), iters, 32, 'sha256');
    return decryptSuiteBlobV2(parsed.payload, key, 'rollback:v1');
  }
  if (parsed && Array.isArray(parsed.kbs)) return parsed; // Backwards-compatible read of legacy plaintext rollback snapshot
  throw new Error('Unrecognized rollback snapshot format.');
}

async function postWithSecretPropagationRetry(url, init, maxAttempts = 6, initialDelayMs = 5000) {
  // Wait briefly before first probe so edge secret propagation does not burn the operator IP's DO auth_failures rate limit.
  if (initialDelayMs > 0) await new Promise(r => setTimeout(r, initialDelayMs));
  let lastRes = null;
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(url, init);
    lastRes = res;
    if (res.ok) return res;
    if (res.status !== 401 && res.status !== 503) return res;
    await new Promise(r => setTimeout(r, 3000));
  }
  return lastRes;
}

async function prefetchAllBlobs(workerUrl, oldPass, meta) {
  const oldKeys = deriveSuiteKeysV2(oldPass, meta.authSalt, meta.encSalt, Number(meta.iterations) || DEFAULT_ITERATIONS);
  const headers = { 'X-Vault-Token': oldKeys.authTokenB64 };
  const snapshot = { kbs: [], ledger: null, settings: null };

  const kbListRes = await fetch(`${workerUrl}/api/kbs`, { headers, cache: 'no-store' });
  if (kbListRes.status === 401) throw new Error('Current passphrase failed authentication (HTTP 401). Aborting.');
  if (!kbListRes.ok) throw new Error(`GET /api/kbs failed (HTTP ${kbListRes.status}). Aborting.`);
  const { kbs } = await kbListRes.json();

  for (const row of (kbs || [])) {
    const r = await fetch(`${workerUrl}/api/kb/${encodeURIComponent(row.id)}`, { headers, cache: 'no-store' });
    if (!r.ok) throw new Error(`GET /api/kb/${row.id} failed (HTTP ${r.status}). Aborting.`);
    const j = await r.json();
    const kb = decryptSuiteBlobV2(j.payload, oldKeys.encKey, `kb:${row.id}`);
    const label = j.labelEnc ? decryptSuiteBlobV2(j.labelEnc, oldKeys.encKey, `kb_label:${row.id}`) : null;
    snapshot.kbs.push({ id: row.id, kb, label });
  }

  for (const [slot, ep, keyName] of [['ledger', '/api/ledger', 'ledger:v1'], ['settings', '/api/settings', 'settings:v1']]) {
    const r = await fetch(`${workerUrl}${ep}`, { headers, cache: 'no-store' });
    if (!r.ok) throw new Error(`GET ${ep} failed (HTTP ${r.status}). Aborting.`);
    const j = await r.json();
    if (j && j.payload) snapshot[slot] = decryptSuiteBlobV2(j.payload, oldKeys.encKey, keyName);
  }
  return snapshot;
}

async function main() {
  const argv = process.argv.slice(2);
  let rawUrl = '';
  let rotate = false;
  let restoreFrom = '';
  let keepBackup = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--worker-url' && argv[i + 1]) rawUrl = argv[++i];
    else if (argv[i] === '--rotate') rotate = true;
    else if (argv[i] === '--restore-from' && argv[i + 1]) restoreFrom = argv[++i];
    else if (argv[i] === '--keep-backup') keepBackup = true;
  }

  console.log('\n🔐 P-LATE Nursing Study Suite — Encrypted Vault v2 Passphrase Setup\n');
  if (!rawUrl) {
    rawUrl = await promptVisible('Enter your deployed Study Suite Worker URL (https://nursing-study-suite.<subdomain>.workers.dev): ');
  }
  const workerUrl = validateWorkerUrl(rawUrl);

  const metaRes = await fetch(`${workerUrl}/api/meta`, { cache: 'no-store' });
  if (!metaRes.ok) throw new Error(`Could not reach ${workerUrl}/api/meta (HTTP ${metaRes.status}). Deploy the Worker first.`);
  const meta = await metaRes.json();

  let snapshot = null;
  let backupFile = null;
  if (restoreFrom) {
    if (!fs.existsSync(restoreFrom)) throw new Error(`Rollback snapshot not found: ${restoreFrom}`);
    const snapPass = await promptHidden('Enter passphrase that encrypted the rollback snapshot: ');
    snapshot = decryptRollbackSnapshot(fs.readFileSync(restoreFrom, 'utf8'), snapPass);
    console.log(`✓ Decrypted rollback snapshot (${(snapshot.kbs || []).length} KB(s)).`);
  } else if (meta.initialized) {
    if (!rotate) {
      throw new Error('This Study Suite vault is ALREADY initialized. Re-run with `--rotate` to safely rotate your passphrase without losing synced KBs.');
    }
    const oldPass = await promptHidden('Enter CURRENT Study Suite passphrase: ');
    console.log('\nFetching & decrypting existing cloud KBs, Ledger, and Settings...');
    snapshot = await prefetchAllBlobs(workerUrl, oldPass, meta);
    fs.mkdirSync(ROLLBACK_DIR, { recursive: true, mode: 0o700 });
    backupFile = path.join(ROLLBACK_DIR, `suite-rollback-${Date.now()}.enc.json`);
    fs.writeFileSync(backupFile, encryptRollbackSnapshot(snapshot, oldPass), { encoding: 'utf8', mode: 0o600 });
    console.log(`✓ Encrypted rollback snapshot saved outside repo to ${backupFile} (${snapshot.kbs.length} KB(s)).`);
  }

  const pass1 = await promptHidden('Choose NEW Study Suite passphrase (>= 16 chars, separate from NCLEX Pro): ');
  if (pass1.length < 16) throw new Error('Passphrase must be at least 16 characters.');
  const pass2 = await promptHidden('Confirm NEW Study Suite passphrase: ');
  if (pass1 !== pass2) throw new Error('Passphrases did not match.');

  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  console.log('\nDeriving Vault v2 PBKDF2-SHA256(600,000) keys...');
  const newKeys = deriveSuiteKeysV2(pass1, authSalt, encSalt, DEFAULT_ITERATIONS);

  console.log('Uploading AUTH_TOKEN_HASH secret to Cloudflare Worker...');
  runWrangler(['secret', 'put', 'AUTH_TOKEN_HASH'], `${newKeys.authTokenHashHex}\n`);

  console.log('Saving Vault v2 salts to SuiteVaultDO (waiting for secret propagation)...');
  const saltRes = await postWithSecretPropagationRetry(`${workerUrl}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': newKeys.authTokenB64 },
    body: JSON.stringify({
      authSalt: authSalt.toString('base64'),
      encSalt: encSalt.toString('base64'),
      iterations: DEFAULT_ITERATIONS,
    }),
  });
  if (!saltRes || !saltRes.ok) {
    throw new Error(`POST /api/admin/init-salts failed (${saltRes ? saltRes.status : 'no response'}).${backupFile ? ` Encrypted rollback preserved at ${backupFile}.` : ''}`);
  }

  if (snapshot) {
    console.log('Re-encrypting and uploading KBs, Ledger, and Settings under new passphrase...');
    const headers = { 'Content-Type': 'application/json', 'X-Vault-Token': newKeys.authTokenB64 };
    for (const item of (snapshot.kbs || [])) {
      const payload = encryptSuiteBlobV2(item.kb, newKeys.encKey, `kb:${item.id}`);
      const labelEnc = item.label ? encryptSuiteBlobV2(item.label, newKeys.encKey, `kb_label:${item.id}`) : null;
      const r = await fetch(`${workerUrl}/api/kb/${encodeURIComponent(item.id)}`, {
        method: 'PUT', headers, body: JSON.stringify({ payload, labelEnc, forceReset: true, encVer: 2 }),
      });
      if (!r.ok) throw new Error(`Failed re-uploading KB ${item.id} (HTTP ${r.status})`);
      const vRes = await fetch(`${workerUrl}/api/kb/${encodeURIComponent(item.id)}`, { headers: { 'X-Vault-Token': newKeys.authTokenB64 }, cache: 'no-store' });
      if (!vRes.ok) throw new Error(`Failed verifying KB ${item.id} (HTTP ${vRes.status})`);
      const v = await vRes.json();
      decryptSuiteBlobV2(v.payload, newKeys.encKey, `kb:${item.id}`);
    }
    for (const [slot, ep, blobKey] of [['ledger', '/api/ledger', 'ledger:v1'], ['settings', '/api/settings', 'settings:v1']]) {
      if (!snapshot[slot]) continue;
      const r = await fetch(`${workerUrl}${ep}`, {
        method: 'PUT', headers, body: JSON.stringify({ payload: encryptSuiteBlobV2(snapshot[slot], newKeys.encKey, blobKey), forceReset: true, encVer: 2 }),
      });
      if (!r.ok) throw new Error(`Failed re-uploading ${slot} (HTTP ${r.status})`);
      const vRes = await fetch(`${workerUrl}${ep}`, { headers: { 'X-Vault-Token': newKeys.authTokenB64 }, cache: 'no-store' });
      if (!vRes.ok) throw new Error(`Failed verifying ${slot} (HTTP ${vRes.status})`);
      const v = await vRes.json();
      decryptSuiteBlobV2(v.payload, newKeys.encKey, blobKey);
    }
  }

  let verified = false;
  for (let i = 0; i < 6; i++) {
    const verifyMeta = await (await fetch(`${workerUrl}/api/meta`, { cache: 'no-store' })).json().catch(() => ({}));
    const verifyCfg = await fetch(`${workerUrl}/api/config`, { headers: { 'X-Vault-Token': newKeys.authTokenB64 }, cache: 'no-store' });
    if (verifyMeta.initialized && verifyCfg.ok) { verified = true; break; }
    await new Promise(r => setTimeout(r, 2000));
  }
  if (!verified) {
    throw new Error(`Post-setup verification failed after waiting for edge propagation.${backupFile ? ` Encrypted rollback preserved at ${backupFile}.` : ''}`);
  }
  if (backupFile && !keepBackup) {
    try { fs.unlinkSync(backupFile); console.log('✓ Cleaned up temporary encrypted rollback snapshot.'); } catch {}
  }

  console.log(`\n✅ Study Suite Encrypted Vault is READY at ${workerUrl}`);
  console.log('   Open that URL in your browser and unlock with your new Study Suite passphrase.');
  console.log('   Your Gemini API key stays strictly in sessionStorage and is never synced to Cloudflare.\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error('\nERROR:', err && err.message ? err.message : err);
    process.exit(1);
  });
}
