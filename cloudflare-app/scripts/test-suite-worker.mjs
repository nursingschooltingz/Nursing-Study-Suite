#!/usr/bin/env node
// Automated Offline Security & E2E Integration Tests for the Encrypted Study Suite Cloudflare Worker
// Tests real handleWorkerFetch + real SQLite SuiteVaultCore + real SuiteVaultClient extracted from Nursing-Study-Suite v24.0.html.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import {
  AUTH_FAIL_GLOBAL_MAX,
  AUTH_FAIL_MAX_ATTEMPTS,
  MAX_SQLITE_CHUNK_CHARS,
  SuiteVaultCore,
  handleWorkerFetch,
  normalizeClientIp,
} from '../src/worker-core.js';
import { deriveSuiteKeysV2, encryptSuiteBlobV2, decryptSuiteBlobV2, validateWorkerUrl } from './set_passphrase.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..');

function createMockDoStorage() {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(query, ...params) {
      if (params.length === 0 && /;\s*\S/.test(query.trim())) {
        db.exec(query);
        return { toArray: () => [] };
      }
      const stmt = db.prepare(query);
      if (/^\s*SELECT\b/i.test(query)) return { toArray: () => stmt.all(...params) };
      stmt.run(...params);
      return { toArray: () => [] };
    },
  };
  return {
    db, sql,
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; }
      catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
    },
  };
}

function createMockIndexedDB() {
  const stores = new Map();
  const makeReq = (fn) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      try { req.result = fn(req); if (req.onsuccess) req.onsuccess({ target: req }); }
      catch (e) { req.error = e; if (req.onerror) req.onerror({ target: req }); }
    });
    return req;
  };
  return {
    stores,
    deleteDatabase(name) { stores.delete(name); return makeReq(() => undefined); },
    open(name) {
      return makeReq((req) => {
        let dbMap = stores.get(name);
        const needUpgrade = !dbMap;
        if (!dbMap) { dbMap = new Map(); stores.set(name, dbMap); }
        const db = {
          objectStoreNames: { contains: n => dbMap.has(n) },
          createObjectStore: n => { if (!dbMap.has(n)) dbMap.set(n, new Map()); },
          transaction(storeName) {
            const st = dbMap.get(storeName) || new Map();
            const tx = {
              oncomplete: null, onerror: null,
              objectStore: () => ({
                get: k => makeReq(() => st.get(k)),
                put: (v, k) => makeReq(() => { st.set(k, v); return k; }),
                clear: () => makeReq(() => { st.clear(); }),
              }),
            };
            queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (needUpgrade && req.onupgradeneeded) req.onupgradeneeded({ target: req });
        return db;
      });
    },
  };
}

function makeEnv({ authHash = '', nclexOrigin = 'https://nclex-pro.example.workers.dev' } = {}) {
  const storage = createMockDoStorage();
  const core = new SuiteVaultCore(storage);
  core.initSchema();
  const stub = {
    getVaultConfig: () => core.getVaultConfig(),
    setVaultConfig: o => core.setVaultConfig(o),
    checkAndRecordAuth: (ip, ok) => core.checkAndRecordAuth(ip, ok),
    getBlob: k => core.getBlob(k),
    listKbs: () => core.listKbs(),
    putBlob: (k, o) => core.putBlob(k, o),
    deleteBlob: k => core.deleteBlob(k),
  };
  let cancelledCount = 0;
  const env = {
    AUTH_TOKEN_HASH: authHash,
    NCLEX_PRO_ORIGIN: nclexOrigin,
    SUITE_VAULT: { getByName: () => stub },
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/' || u.pathname === '/index.html' || u.pathname.startsWith('/assets/')) {
          const stream = new ReadableStream({
            start(c) { c.enqueue(new TextEncoder().encode('asset-body')); c.close(); },
            cancel() { cancelledCount++; },
          });
          return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        return new Response('Not Found', { status: 404 });
      },
    },
  };
  return { env, core, getCancelledCount: () => cancelledCount };
}

function loadSuiteVaultClient(fetchImpl, { lsMap = new Map(), ssMap = new Map(), idb = createMockIndexedDB() } = {}) {
  const vaultCode = fs.readFileSync(path.join(REPO_ROOT, 'src', 'core', '10-suite-vault.js'), 'utf8');
  const ctx = {
    console, Math, Date, JSON, Array, Object, Set, Map, RegExp, Number, String, Boolean, Error, Promise,
    Uint8Array, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, URL,
    crypto: webcrypto,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    fetch: fetchImpl,
    indexedDB: idb,
    location: { protocol: 'https:', origin: 'https://nursing-study-suite.example.workers.dev', hostname: 'nursing-study-suite.example.workers.dev' },
    localStorage: {
      getItem: k => lsMap.get(String(k)) ?? null,
      setItem: (k, v) => lsMap.set(String(k), String(v)),
      removeItem: k => lsMap.delete(String(k)),
    },
    sessionStorage: {
      getItem: k => ssMap.get(String(k)) ?? null,
      setItem: (k, v) => ssMap.set(String(k), String(v)),
      removeItem: k => ssMap.delete(String(k)),
    },
    __SUITE_HOSTED_PWA__: true,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(vaultCode + '\n;globalThis.__OUT__ = { SuiteVaultClient, suiteVaultIsHostedMode, suiteVaultKbId };', ctx);
  return { ...ctx.__OUT__, lsMap, ssMap, idb };
}

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`PASS  ${name}`); }
  catch (err) { failed++; console.error(`FAIL  ${name}\n      ${err && err.stack ? err.stack : err}`); }
}

const SUITE_ORIGIN = 'https://nursing-study-suite.example.workers.dev';
const NCLEX_ORIGIN = 'https://nclex-pro.example.workers.dev';

console.log('\n── Encrypted Study Suite Cloudflare Worker & VaultClient Test Suite ──');

await test('1. Fail-closed 503 when AUTH_TOKEN_HASH unset; /api/meta reports initialized:false without leaking nclexProOrigin', async () => {
  const { env } = makeEnv({ authHash: '', nclexOrigin: NCLEX_ORIGIN });
  const metaRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/meta`), env);
  assert.equal(metaRes.status, 200);
  const meta = await metaRes.json();
  assert.equal(meta.initialized, false);
  assert.equal(meta.authSalt, null);
  assert.equal('nclexProOrigin' in meta, false);

  const cfgRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`), env);
  assert.equal(cfgRes.status, 503);
  const kbsRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kbs`), env);
  assert.equal(kbsRes.status, 503);
});

await test('2. Dynamic pinned CSP, immutable /assets/* caching, /robots.txt, HEAD cancellation, and cross-origin API block', async () => {
  const { env, getCancelledCount } = makeEnv({ authHash: '', nclexOrigin: NCLEX_ORIGIN });
  const idx = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/`), env);
  assert.equal(idx.status, 200);
  assert.equal(idx.headers.get('Cache-Control'), 'no-cache');
  const csp = idx.headers.get('Content-Security-Policy') || '';
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!csp.includes('cdnjs.cloudflare.com') && !csp.includes('cdn.jsdelivr.net'));
  assert.ok(!csp.includes('*.workers.dev'));
  assert.ok(csp.includes(`connect-src 'self' https://generativelanguage.googleapis.com ${NCLEX_ORIGIN}`));
  assert.equal(idx.headers.get('X-Frame-Options'), 'DENY');

  const asset = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/assets/app.12345678.js`), env);
  assert.equal(asset.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');

  const headRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/`, { method: 'HEAD' }), env);
  assert.equal(headRes.status, 200);
  assert.equal(headRes.body, null);
  assert.equal(getCancelledCount(), 1);

  const robots = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/robots.txt`), env);
  assert.equal(robots.status, 200);
  assert.ok((await robots.text()).includes('Disallow: /'));

  const crossOrigin = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/meta`, { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(crossOrigin.status, 403);
});

await test('3. Auth lockout DoS immunity (SITE-01), IPv4-mapped ::ffff: & IPv6 /56 normalization, and set_passphrase URL guard', async () => {
  assert.equal(normalizeClientIp('::ffff:203.0.113.5'), '203.0.113.5');
  assert.equal(normalizeClientIp('2001:db8:abcd:1234::1'), '2001:0db8:abcd:1200/56');
  assert.throws(() => validateWorkerUrl('http://nursing-study-suite.example.workers.dev'), /HTTPS is required/);
  assert.equal(validateWorkerUrl('http://localhost:8787/'), 'http://localhost:8787');

  const pass = 'StudySuite-Separate-Passphrase!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });

  // Exhaust global 40-fail cap from 5 distinct attacker IPs (8 bad guesses each)
  for (let i = 0; i < AUTH_FAIL_GLOBAL_MAX; i++) {
    const ip = `198.51.100.${10 + Math.floor(i / 8)}`;
    const r = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`, {
      headers: { 'CF-Connecting-IP': ip, 'X-Vault-Token': 'bad-token-guess-000000000000' },
    }), env);
    assert.equal(r.status, 401);
  }
  // 41st bad guess from fresh IP hits global 429
  const attacker429 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`, {
    headers: { 'CF-Connecting-IP': '198.51.100.99', 'X-Vault-Token': 'bad-token-guess-000000000000' },
  }), env);
  assert.equal(attacker429.status, 429);

  // Legitimate owner with valid 256-bit X-Vault-Token from clean IP MUST NOT be DoS-locked out!
  const ownerOk = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`, {
    headers: { 'CF-Connecting-IP': '203.0.113.50', 'X-Vault-Token': keys.authTokenB64 },
  }), env);
  assert.equal(ownerOk.status, 200);
  assert.equal((await ownerOk.json()).nclexProOrigin, NCLEX_ORIGIN);

  // Per-IP 10-fail limit still blocks same IP (even via ::ffff: IPv4-mapped alias) on a fresh env
  const { env: env2 } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  for (let i = 0; i < AUTH_FAIL_MAX_ATTEMPTS; i++) {
    await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`, {
      headers: { 'CF-Connecting-IP': i % 2 === 0 ? '203.0.113.77' : '::ffff:203.0.113.77', 'X-Vault-Token': 'wrong-guess-00000000000000' },
    }), env2);
  }
  const sameIpBlocked = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/config`, {
    headers: { 'CF-Connecting-IP': '203.0.113.77', 'X-Vault-Token': keys.authTokenB64 },
  }), env2);
  assert.equal(sameIpBlocked.status, 429);
});

await test('4. Real SuiteVaultClient E2E: init salts, unlock, /api/config auto-fill, chunked KB sync + 409 conflict, Ledger/Settings sync (zero API key leak!), & lockVault wipe', async () => {
  const pass = 'My-Private-Nursing-Study-Suite!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });

  // Initialize salts via authenticated /api/admin/init-salts
  const initRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': keys.authTokenB64, 'CF-Connecting-IP': '203.0.113.5' },
    body: JSON.stringify({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 }),
  }), env);
  assert.equal(initRes.status, 200);

  const lsMap = new Map([['latte_model_settings_v2', JSON.stringify({ hydrogenModel: 'gemini-4-hydrogen' })]]);
  const ssMap = new Map([['suite_key', 'AIzaSySUPER_SECRET_GEMINI_KEY_NEVER_UPLOAD'], ['suite_nclex_pass', 'NCLEX-PRO-SECRET-PASS']]);
  const clientFetch = (p, init = {}) => {
    const h = new Headers(init.headers || {});
    h.set('CF-Connecting-IP', '203.0.113.5');
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const { SuiteVaultClient } = loadSuiteVaultClient(clientFetch, { lsMap, ssMap });

  // Unlock with passphrase -> auto-populates suite_nclex_url from authenticated /api/config
  const unlockRes = await SuiteVaultClient.unlockWithPassphrase(pass);
  assert.equal(unlockRes.unlocked, true);
  assert.equal(lsMap.get('suite_nclex_url'), NCLEX_ORIGIN);

  // Sync Settings -> verify encrypted in DO and verify Gemini API key & NCLEX pass are NEVER uploaded!
  const setRes = await SuiteVaultClient.syncSettings(true);
  assert.equal(setRes.ok, true);
  const storedSetBlob = core.getBlob('settings:v1');
  assert.ok(storedSetBlob && !storedSetBlob.payload.includes('gemini-4-hydrogen'));
  const decryptedSettings = decryptSuiteBlobV2(storedSetBlob.payload, keys.encKey, 'settings:v1');
  assert.equal(decryptedSettings.items.suite_nclex_url, NCLEX_ORIGIN);
  assert.equal('suite_key' in decryptedSettings.items, false, 'Gemini API key must NEVER be synced to cloud settings');
  assert.equal('suite_nclex_pass' in decryptedSettings.items, false, 'NCLEX Pro passphrase must NEVER be synced to cloud settings');

  // Push KB -> list -> pull -> verify 409 conflict auto-recovery
  const sampleKb = {
    metadata: { course: 'NUR221', exam: 'Exam 2' },
    conditions: [{ id: 'c1', name: 'Heart Failure', facts: [{ id: 'f1', text: 'Hold furosemide if K+ < 3.5.' }] }],
  };
  const push1 = await SuiteVaultClient.pushKb(sampleKb, 'nur221-exam-2');
  assert.equal(push1.ok, true);
  assert.equal(push1.rev, 1);

  // Simulate another device bumping KB rev to 2 directly in DO SQLite
  core.putBlob('kb:nur221-exam-2', {
    kind: 'kb', kbId: 'nur221-exam-2',
    payload: encryptSuiteBlobV2(sampleKb, keys.encKey, 'kb:nur221-exam-2'),
    labelEnc: encryptSuiteBlobV2({ title: 'Exam 2', conditionCount: 1, factCount: 1 }, keys.encKey, 'kb_label:nur221-exam-2'),
    expectedRev: 1,
  });
  const push2 = await SuiteVaultClient.pushKb(sampleKb, 'nur221-exam-2');
  assert.equal(push2.ok, true);
  assert.equal(push2.rev, 3, 'Client must auto-recover from HTTP 409 conflict and commit rev 3');

  // Multi-chunk SQLite storage (> MAX_SQLITE_CHUNK_CHARS) roundtrips identically
  const hugePayload = 'A'.repeat(MAX_SQLITE_CHUNK_CHARS * 2 + 100);
  const chunkPut = core.putBlob('kb:huge-test', { kind: 'kb', kbId: 'huge-test', payload: hugePayload, expectedRev: 0 });
  assert.equal(chunkPut.ok, true);
  assert.equal(chunkPut.chunks, 3);
  assert.equal(core.getBlob('kb:huge-test').payload.length, hugePayload.length);
  await SuiteVaultClient.deleteKb('huge-test');
  assert.equal(core.getBlob('kb:huge-test'), null);

  // List & pull KB
  const list = await SuiteVaultClient.listKbs();
  assert.equal(list.length, 1);
  assert.equal(list[0].label.conditionCount, 1);
  const pulled = await SuiteVaultClient.pullKb('nur221-exam-2');
  assert.equal(pulled.kb.conditions[0].name, 'Heart Failure');

  // Ledger merge sync
  const lRes = await SuiteVaultClient.syncLedger({ version: 1, kbs: { k1: { facts: ['f1'], topics: ['t1'], runs: [] } } });
  assert.equal(lRes.ok, true);
  assert.deepEqual([...lRes.ledger.kbs.k1.facts], ['f1']);

  // Lock Vault -> wipes sessionStorage Gemini API key + localStorage + IDB session!
  await SuiteVaultClient.lockVault();
  assert.equal(SuiteVaultClient.isUnlocked(), false);
  assert.equal(ssMap.has('suite_key'), false, 'lockVault must clear Gemini API key from sessionStorage');
  assert.equal(ssMap.has('suite_nclex_pass'), false, 'lockVault must clear NCLEX Pro passphrase from sessionStorage');
  assert.equal(lsMap.has('suite_nclex_url'), false, 'lockVault must clear localStorage cached settings');
});

console.log(`\n════════════════════════════\nStudy Suite Worker Tests: ${passed} passed · ${failed} failed`);
process.exit(failed ? 1 : 0);
