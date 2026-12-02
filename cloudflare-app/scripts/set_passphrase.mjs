#!/usr/bin/env node
// Interactive Study Suite Vault v2 Passphrase Setup & Rotation CLI
// - Prompts cleanly with hidden input (never echoes or commits passphrases).
// - Enforces >= 16-character passphrase, domain-separated PBKDF2-SHA256(600k), AES-256-GCM + AAD.
// - First-time setup: sets AUTH_TOKEN_HASH via `wrangler secret put` and initializes salts on /api/admin/init-salts.
// - Rotation (--rotate): fail-closed pre-fetch of all live KBs/ledger/settings into an encrypted 0600 rollback
//   snapshot in a private 0700 OS temp directory BEFORE mutating Cloudflare, then re-encrypts & verifies every blob!
//
// Usage:
//   node scripts/set_passphrase.mjs [--worker-url https://nursing-study-suite.<your-subdomain>.workers.dev] [--rotate] [--restore-from <path>] [--keep-backup]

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
const ROLLBACK_PREFIX = path.join(os.tmpdir(), 'nursing-study-suite-rollback-');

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
  const wranglerCli = path.join(APP_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!fs.existsSync(wranglerCli)) {
    throw new Error(`Pinned local Wrangler CLI not found at ${wranglerCli}. Run \`npm ci\` inside cloudflare-app/ first.`);
  }
  const res = spawnSync(process.execPath, [wranglerCli, ...args], {
    cwd: APP_DIR,
    input: stdinText !== null ? stdinText : undefined,
    encoding: 'utf8',
    stdio: stdinText !== null ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    shell: false,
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

function _parseRetryAfterMs(res, fallbackMs = 3000) {
  try {
    const raw = res && res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('Retry-After') || '').trim() : '';
    if (!raw) return fallbackMs;
    if (/^\d+$/.test(raw)) return Math.max(1000, Math.min(120_000, Number(raw) * 1000));
    const when = Date.parse(raw);
    if (Number.isFinite(when)) return Math.max(1000, Math.min(120_000, when - Date.now()));
  } catch {}
  return fallbackMs;
}

export async function fetchWithPropagationRetry(url, init, { maxAttempts = 8, initialDelayMs = 0, retryDelayMs = 3000, fetchImpl = fetch, sleepImpl = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  // Wait briefly before first probe when secret just rotated so edge propagation does not burn the operator IP's DO auth_failures rate limit.
  if (initialDelayMs > 0) await sleepImpl(initialDelayMs);
  let lastRes = null;
  let lastErr = null;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetchImpl(url, init);
      lastRes = res;
      lastErr = null;
      if (res.ok) return res;
      const retryable = res.status === 401 || res.status === 429 || (res.status >= 500 && res.status <= 599);
      if (!retryable || i === maxAttempts - 1) return res;
      const waitMs = res.status === 429 ? _parseRetryAfterMs(res, Math.max(retryDelayMs, 5000)) : retryDelayMs;
      await sleepImpl(waitMs);
    } catch (err) {
      lastErr = err;
      if (i === maxAttempts - 1) throw err;
      await sleepImpl(retryDelayMs);
    }
  }
  if (lastErr) throw lastErr;
  return lastRes;
}

async function postWithSecretPropagationRetry(url, init, maxAttempts = 8, initialDelayMs = 5000) {
  return fetchWithPropagationRetry(url, init, { maxAttempts, initialDelayMs, retryDelayMs: 3000 });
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

  if (!restoreFrom && meta.initialized && !rotate) {
    throw new Error('This Study Suite vault is ALREADY initialized. Re-run with `--rotate` to safely rotate your passphrase without losing synced KBs.');
  }

  // Prompt & confirm NEW passphrase first so any rollback snapshot is encrypted under the fresh passphrase (never a compromised old passphrase).
  const pass1 = await promptHidden('Choose NEW Study Suite passphrase (>= 16 chars, separate from NCLEX Pro): ');
  if (pass1.length < 16) throw new Error('Passphrase must be at least 16 characters.');
  const pass2 = await promptHidden('Confirm NEW Study Suite passphrase: ');
  if (pass1 !== pass2) throw new Error('Passphrases did not match.');

  let snapshot = null;
  let rollbackDir = null;
  let backupFile = null;
  if (restoreFrom) {
    if (!fs.existsSync(restoreFrom)) throw new Error(`Rollback snapshot not found: ${restoreFrom}`);
    const snapPass = await promptHidden('Enter passphrase that encrypted the rollback snapshot: ');
    snapshot = decryptRollbackSnapshot(fs.readFileSync(restoreFrom, 'utf8'), snapPass);
    console.log(`✓ Decrypted rollback snapshot (${(snapshot.kbs || []).length} KB(s)).`);
  } else if (meta.initialized) {
    const oldPass = await promptHidden('Enter CURRENT Study Suite passphrase: ');
    console.log('\nFetching & decrypting existing cloud KBs, Ledger, and Settings...');
    snapshot = await prefetchAllBlobs(workerUrl, oldPass, meta);
    rollbackDir = fs.mkdtempSync(ROLLBACK_PREFIX);
    try { fs.chmodSync(rollbackDir, 0o700); } catch {}
    backupFile = path.join(rollbackDir, `suite-rollback-${Date.now()}.enc.json`);
    fs.writeFileSync(backupFile, encryptRollbackSnapshot(snapshot, pass1), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    console.log(`✓ Encrypted rollback snapshot saved outside repo to ${backupFile} (${snapshot.kbs.length} KB(s), encrypted under NEW passphrase).`);
  }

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
    const getHeaders = { 'X-Vault-Token': newKeys.authTokenB64 };
    for (const item of (snapshot.kbs || [])) {
      const payload = encryptSuiteBlobV2(item.kb, newKeys.encKey, `kb:${item.id}`);
      const labelEnc = item.label !== null && item.label !== undefined ? encryptSuiteBlobV2(item.label, newKeys.encKey, `kb_label:${item.id}`) : null;
      const r = await fetchWithPropagationRetry(`${workerUrl}/api/kb/${encodeURIComponent(item.id)}`, {
        method: 'PUT', headers, body: JSON.stringify({ payload, labelEnc, forceReset: true, encVer: 2 }),
      });
      if (!r || !r.ok) throw new Error(`Failed re-uploading KB ${item.id} (HTTP ${r ? r.status : 'no response'})${backupFile ? ` — encrypted rollback preserved at ${backupFile}` : ''}`);
      const vRes = await fetchWithPropagationRetry(`${workerUrl}/api/kb/${encodeURIComponent(item.id)}`, { headers: getHeaders, cache: 'no-store' });
      if (!vRes || !vRes.ok) throw new Error(`Failed verifying KB ${item.id} (HTTP ${vRes ? vRes.status : 'no response'})`);
      const v = await vRes.json();
      decryptSuiteBlobV2(v.payload, newKeys.encKey, `kb:${item.id}`);
      if (labelEnc) {
        if (!v.labelEnc) throw new Error(`Verified KB ${item.id} is missing labelEnc`);
        decryptSuiteBlobV2(v.labelEnc, newKeys.encKey, `kb_label:${item.id}`);
      }
    }
    for (const [slot, ep, blobKey] of [['ledger', '/api/ledger', 'ledger:v1'], ['settings', '/api/settings', 'settings:v1']]) {
      if (!snapshot[slot]) continue;
      const r = await fetchWithPropagationRetry(`${workerUrl}${ep}`, {
        method: 'PUT', headers, body: JSON.stringify({ payload: encryptSuiteBlobV2(snapshot[slot], newKeys.encKey, blobKey), forceReset: true, encVer: 2 }),
      });
      if (!r || !r.ok) throw new Error(`Failed re-uploading ${slot} (HTTP ${r ? r.status : 'no response'})${backupFile ? ` — encrypted rollback preserved at ${backupFile}` : ''}`);
      const vRes = await fetchWithPropagationRetry(`${workerUrl}${ep}`, { headers: getHeaders, cache: 'no-store' });
      if (!vRes || !vRes.ok) throw new Error(`Failed verifying ${slot} (HTTP ${vRes ? vRes.status : 'no response'})`);
      const v = await vRes.json();
      decryptSuiteBlobV2(v.payload, newKeys.encKey, blobKey);
    }
  }

  let verified = false;
  const verifyMetaRes = await fetchWithPropagationRetry(`${workerUrl}/api/meta`, { cache: 'no-store' }, { maxAttempts: 6, retryDelayMs: 2000 });
  const verifyMeta = verifyMetaRes && verifyMetaRes.ok ? await verifyMetaRes.json().catch(() => ({})) : {};
  const verifyCfg = await fetchWithPropagationRetry(`${workerUrl}/api/config`, { headers: { 'X-Vault-Token': newKeys.authTokenB64 }, cache: 'no-store' }, { maxAttempts: 6, retryDelayMs: 2000 });
  if (verifyMeta.initialized && verifyCfg && verifyCfg.ok) verified = true;
  if (!verified) {
    throw new Error(`Post-setup verification failed after waiting for edge propagation.${backupFile ? ` Encrypted rollback preserved at ${backupFile}.` : ''}`);
  }
  if (backupFile && !keepBackup) {
    try { fs.unlinkSync(backupFile); console.log('✓ Cleaned up temporary encrypted rollback snapshot.'); } catch {}
    if (rollbackDir) { try { fs.rmdirSync(rollbackDir); } catch {} }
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
