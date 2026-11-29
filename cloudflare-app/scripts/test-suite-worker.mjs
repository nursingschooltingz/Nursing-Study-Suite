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
import { deriveSuiteKeysV2, encryptSuiteBlobV2, decryptSuiteBlobV2, encryptRollbackSnapshot, decryptRollbackSnapshot, validateWorkerUrl } from './set_passphrase.mjs';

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
      get length() { return lsMap.size; },
      key: i => Array.from(lsMap.keys())[i] ?? null,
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

await test('2. Zero-leak CSP (never exposes NCLEX_PRO_ORIGIN), immutable /assets/* caching, /robots.txt, HEAD cancellation, and cross-origin API block', async () => {
  const { env, getCancelledCount } = makeEnv({ authHash: '', nclexOrigin: NCLEX_ORIGIN });
  const idx = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/`), env);
  assert.equal(idx.status, 200);
  assert.equal(idx.headers.get('Cache-Control'), 'no-cache');
  const csp = idx.headers.get('Content-Security-Policy') || '';
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!csp.includes('cdnjs.cloudflare.com') && !csp.includes('cdn.jsdelivr.net'));
  assert.ok(!csp.includes('*.workers.dev'));
  assert.ok(!csp.includes(NCLEX_ORIGIN), 'Unauthenticated CSP must never disclose private NCLEX_PRO_ORIGIN');
  assert.ok(csp.includes("connect-src 'self' https://generativelanguage.googleapis.com"));
  assert.equal(idx.headers.get('X-Frame-Options'), 'DENY');

  const asset = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/assets/app.12345678.js`), env);
  assert.equal(asset.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');

  const headRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/`, { method: 'HEAD' }), env);
  assert.equal(headRes.status, 200);
  assert.equal(headRes.body, null);
  assert.equal(getCancelledCount(), 1);

  const robots = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/robots.txt`), env);
  assert.equal(robots.status, 200);
  assert.ok(!(robots.headers.get('Content-Security-Policy') || '').includes(NCLEX_ORIGIN));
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

await test('4. Real SuiteVaultClient E2E: init salts, unlock, real settings keys, non-destructive 409 conflict, canonical {schemaVersion:1, byKb} ledger sync & lockVault recovery sweep', async () => {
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

  const lsMap = new Map([
    ['latte_model_settings_v1', JSON.stringify({ hydrogenModel: 'gemini-4-hydrogen', neonModel: 'gemini-4-neon' })],
    ['latte_auto_profile_v1', '0'],
    ['latte_recovery-1700000000000-abc', '{"stale":true}'],
  ]);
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

  // First-login syncSettings(false) seeds local items (never pushes empty {}) and NEVER leaks secrets!
  const setRes = await SuiteVaultClient.syncSettings(false);
  assert.equal(setRes.ok, true);
  const storedSetBlob = core.getBlob('settings:v1');
  assert.ok(storedSetBlob && !storedSetBlob.payload.includes('gemini-4-hydrogen'));
  const decryptedSettings = decryptSuiteBlobV2(storedSetBlob.payload, keys.encKey, 'settings:v1');
  assert.equal(decryptedSettings.items.suite_nclex_url, NCLEX_ORIGIN);
  assert.ok(decryptedSettings.items.latte_model_settings_v1.includes('gemini-4-hydrogen'));
  assert.equal(decryptedSettings.items.latte_auto_profile_v1, '0');
  assert.equal('suite_key' in decryptedSettings.items, false, 'Gemini API key must NEVER be synced to cloud settings');
  assert.equal('suite_nclex_pass' in decryptedSettings.items, false, 'NCLEX Pro passphrase must NEVER be synced to cloud settings');

  // Push KB -> simulate concurrent edit -> pushKb MUST surface structured 409 conflict instead of silently clobbering
  const sampleKb = {
    metadata: { course: 'NUR221', exam: 'Exam 2' },
    conditions: [{ id: 'c1', name: 'Heart Failure', facts: [{ id: 'f1', text: 'Hold furosemide if K+ < 3.5.' }] }],
  };
  const remoteKb = {
    metadata: { course: 'NUR221', exam: 'Exam 2' },
    conditions: [{ id: 'c1', name: 'Heart Failure (Remote)', facts: [{ id: 'f1', text: 'Remote edit' }] }],
  };
  const push1 = await SuiteVaultClient.pushKb(sampleKb, 'nur221-exam-2');
  assert.equal(push1.ok, true);
  assert.equal(push1.rev, 1);

  core.putBlob('kb:nur221-exam-2', {
    kind: 'kb', kbId: 'nur221-exam-2',
    payload: encryptSuiteBlobV2(remoteKb, keys.encKey, 'kb:nur221-exam-2'),
    labelEnc: encryptSuiteBlobV2({ title: 'Exam 2', conditionCount: 1, factCount: 1 }, keys.encKey, 'kb_label:nur221-exam-2'),
    expectedRev: 1,
  });
  let conflictErr = null;
  try {
    await SuiteVaultClient.pushKb(sampleKb, 'nur221-exam-2');
  } catch (err) {
    conflictErr = err;
  }
  assert.ok(conflictErr && conflictErr.conflict === true, 'pushKb must throw conflict error instead of silently clobbering remote KB');
  assert.equal(conflictErr.currentRev, 2);
  assert.equal(conflictErr.remoteKb.conditions[0].name, 'Heart Failure (Remote)');

  // Explicit user-confirmed overwrite succeeds at rev 3
  const push2 = await SuiteVaultClient.pushKb(sampleKb, 'nur221-exam-2', { forceOverwrite: true, expectedRev: 2 });
  assert.equal(push2.ok, true);
  assert.equal(push2.rev, 3);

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

  // Seed legacy broken { version: 1, kbs: {} } DO blob and confirm canonical { schemaVersion: 1, byKb } merge preserves local ledger
  core.putBlob('ledger:v1', {
    kind: 'ledger',
    payload: encryptSuiteBlobV2({ version: 1, kbs: {} }, keys.encKey, 'ledger:v1'),
    expectedRev: 0,
  });
  const localLedger = {
    schemaVersion: 1,
    byKb: {
      'kb-hf': {
        kbKey: 'kb-hf', updatedAt: 1700000100,
        nclex: { factIds: ['fact-1'], topicIds: ['heart failure'], stems: ['Stem A'], runCount: 1, questionCount: 5 },
        cases: { factIds: ['fact-2'], topicIds: ['heart failure'], titles: ['Case A'], caseCount: 1 },
      },
    },
  };
  const lRes = await SuiteVaultClient.syncLedger(localLedger);
  assert.equal(lRes.ok, true);
  assert.equal(lRes.ledger.schemaVersion, 1);
  assert.deepEqual([...lRes.ledger.byKb['kb-hf'].nclex.factIds], ['fact-1']);
  assert.deepEqual([...lRes.ledger.byKb['kb-hf'].cases.titles], ['Case A']);

  // Second merge with another device unions factIds/stems & maxes counts cleanly
  const lRes2 = await SuiteVaultClient.syncLedger({
    schemaVersion: 1,
    byKb: {
      'kb-hf': {
        kbKey: 'kb-hf', updatedAt: 1700000200,
        nclex: { factIds: ['fact-3'], topicIds: ['shock'], stems: ['Stem B'], runCount: 2, questionCount: 10 },
        cases: { factIds: [], topicIds: [], titles: [], caseCount: 0 },
      },
    },
  });
  assert.deepEqual([...lRes2.ledger.byKb['kb-hf'].nclex.factIds].sort(), ['fact-1', 'fact-3']);
  assert.equal(lRes2.ledger.byKb['kb-hf'].nclex.runCount, 2);

  // Lock Vault -> wipes sessionStorage secrets + syncable settings + latte_recovery-* archives + IDB session!
  await SuiteVaultClient.lockVault();
  assert.equal(SuiteVaultClient.isUnlocked(), false);
  assert.equal(ssMap.has('suite_key'), false, 'lockVault must clear Gemini API key from sessionStorage');
  assert.equal(ssMap.has('suite_nclex_pass'), false, 'lockVault must clear NCLEX Pro passphrase from sessionStorage');
  assert.equal(lsMap.has('suite_nclex_url'), false, 'lockVault must clear localStorage cached settings');
  assert.equal(lsMap.has('latte_model_settings_v1'), false, 'lockVault must clear latte_model_settings_v1');
  assert.equal(lsMap.has('latte_auto_profile_v1'), false, 'lockVault must clear latte_auto_profile_v1');
  assert.equal(lsMap.has('latte_recovery-1700000000000-abc'), false, 'lockVault must sweep latte_recovery-* archives');
});

await test('5. Offline tryResumeSession (H3) preserves IDB on transient network/500 outages and evicts ONLY on HTTP 401', async () => {
  const pass = 'Offline-Resilience-Passphrase!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': keys.authTokenB64, 'CF-Connecting-IP': '203.0.113.5' },
    body: JSON.stringify({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 }),
  }), env);

  const idb = createMockIndexedDB();
  let mode = 'online';
  const fetchMock = (p, init = {}) => {
    if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (mode === '500' && p === '/api/config') return Promise.resolve(new Response(JSON.stringify({ error: 'Transient 500' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    if (mode === '401' && p === '/api/config') return Promise.resolve(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } }));
    const h = new Headers(init.headers || {});
    h.set('CF-Connecting-IP', '203.0.113.5');
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const { SuiteVaultClient } = loadSuiteVaultClient(fetchMock, { idb });
  await SuiteVaultClient.unlockWithPassphrase(pass);

  // Network drop -> stays unlocked offline, IDB preserved
  mode = 'offline';
  const rOff = await SuiteVaultClient.tryResumeSession();
  assert.equal(rOff.status, 'unlocked');
  assert.equal(rOff.offline, true);

  // Transient 500 -> stays unlocked offline, IDB preserved
  mode = '500';
  const r500 = await SuiteVaultClient.tryResumeSession();
  assert.equal(r500.status, 'unlocked');
  assert.equal(r500.offline, true);

  // HTTP 401 -> evicts IDB and locks
  mode = '401';
  const r401 = await SuiteVaultClient.tryResumeSession();
  assert.equal(r401.status, 'locked');
  mode = 'offline';
  const rAfter401 = await SuiteVaultClient.tryResumeSession();
  assert.equal(rAfter401.status, 'locked');
});

await test('6. Authenticated /api/nclex-proxy/* (H2) pins upstream to NCLEX_PRO_ORIGIN, enforces method/path allowlist, and forwards X-Nclex-Vault-Token', async () => {
  const pass = 'Proxy-Security-Passphrase!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });

  // Unauthenticated proxy call is rejected with 401
  const unauth = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/meta`, { headers: { 'CF-Connecting-IP': '203.0.113.9' } }), env);
  assert.equal(unauth.status, 401);

  const seenCalls = [];
  const upstreamFetch = async (url, init) => {
    seenCalls.push({ url, method: init.method, token: new Headers(init.headers).get('X-Vault-Token'), redirect: init.redirect, body: init.body });
    return new Response(JSON.stringify({ ok: true, proxied: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  // Disallowed path & method rejected
  const badPath = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/admin/reset`, {
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'X-Vault-Token': keys.authTokenB64 },
  }), env, upstreamFetch);
  assert.equal(badPath.status, 404);

  const badMethod = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    method: 'PUT',
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'X-Vault-Token': keys.authTokenB64 },
    body: '{}',
  }), env, upstreamFetch);
  assert.equal(badMethod.status, 405);

  // Allowed PUT /api/ai-bank forwards X-Nclex-Vault-Token as X-Vault-Token with redirect:'error'
  const okPut = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/ai-bank`, {
    method: 'PUT',
    headers: {
      'CF-Connecting-IP': '203.0.113.10',
      'X-Vault-Token': keys.authTokenB64,
      'X-Nclex-Vault-Token': 'nclex-separate-token-abc',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ payload: 'AAAA', expectedRev: 0 }),
  }), env, upstreamFetch);
  assert.equal(okPut.status, 200);
  assert.equal(seenCalls.length, 1);
  assert.equal(seenCalls[0].url, `${NCLEX_ORIGIN}/api/ai-bank`);
  assert.equal(seenCalls[0].token, 'nclex-separate-token-abc');
  assert.equal(seenCalls[0].redirect, 'error');
});

await test('7. Malformed /api/kb/%E0%A4%A returns 400 (NSS-L1), binary application/octet-stream PUT /api/kb/:id roundtrips (NSS-M4), and _putEncryptedSingleton evicts IDB on 401 & guards null 409 payload (NSS-M3)', async () => {
  const pass = 'Binary-And-Singleton-Passphrase!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': keys.authTokenB64, 'CF-Connecting-IP': '203.0.113.21' },
    body: JSON.stringify({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 }),
  }), env);

  // Malformed percent-encoding in /api/kb/:kbId returns HTTP 400 (never 500)
  const badPct = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/%E0%A4%A`, {
    headers: { 'CF-Connecting-IP': '203.0.113.21', 'X-Vault-Token': keys.authTokenB64 },
  }), env);
  assert.equal(badPct.status, 400);

  // Binary application/octet-stream PUT /api/kb/:kbId stores base64 and decrypts identically
  const sampleKb = { metadata: { course: 'NUR301', exam: 'Final' }, conditions: [{ id: 'c1', name: 'Sepsis', facts: [] }] };
  const payloadB64 = encryptSuiteBlobV2(sampleKb, keys.encKey, 'kb:bin-sepsis');
  const labelB64 = encryptSuiteBlobV2({ title: 'Sepsis', conditionCount: 1, factCount: 0 }, keys.encKey, 'kb_label:bin-sepsis');
  const binPut = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/bin-sepsis`, {
    method: 'PUT',
    headers: {
      'CF-Connecting-IP': '203.0.113.21',
      'X-Vault-Token': keys.authTokenB64,
      'Content-Type': 'application/octet-stream',
      'X-Expected-Rev': '0',
      'X-Label-Enc': labelB64,
      'X-Enc-Ver': '2',
    },
    body: Buffer.from(payloadB64, 'base64'),
  }), env);
  assert.equal(binPut.status, 200);
  const binPutJson = await binPut.json();
  assert.equal(binPutJson.rev, 1);
  const binGet = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/bin-sepsis`, {
    headers: { 'CF-Connecting-IP': '203.0.113.21', 'X-Vault-Token': keys.authTokenB64 },
  }), env);
  assert.equal(binGet.status, 200);
  const binGetJson = await binGet.json();
  assert.deepEqual(decryptSuiteBlobV2(binGetJson.payload, keys.encKey, 'kb:bin-sepsis'), sampleKb);

  // _putEncryptedSingleton: 409 with payload:null does not crash, and PUT 401 evicts IDB & locks vault
  const idb = createMockIndexedDB();
  let injectMode = 'none';
  const fetchMock = (p, init = {}) => {
    if (injectMode === '409-null' && p === '/api/ledger' && init.method === 'PUT') {
      injectMode = 'none';
      return Promise.resolve(new Response(JSON.stringify({ conflict: true, current: { rev: 0, payload: null } }), {
        status: 409, headers: { 'Content-Type': 'application/json' },
      }));
    }
    if (injectMode === '401-put' && p === '/api/settings' && init.method === 'PUT') {
      return Promise.resolve(new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { 'Content-Type': 'application/json' },
      }));
    }
    const h = new Headers(init.headers || {});
    h.set('CF-Connecting-IP', '203.0.113.21');
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const { SuiteVaultClient } = loadSuiteVaultClient(fetchMock, { idb });
  await SuiteVaultClient.unlockWithPassphrase(pass);

  injectMode = '409-null';
  const ledgerRes = await SuiteVaultClient.syncLedger({ schemaVersion: 1, byKb: {} });
  assert.equal(ledgerRes.ok, true);
  assert.equal(core.getBlob('ledger:v1').rev, 1);

  injectMode = '401-put';
  await assert.rejects(() => SuiteVaultClient.syncSettings({}), /401|expired|locked/i);
  assert.equal(SuiteVaultClient.isUnlocked(), false, 'PUT 401 must lock SuiteVaultClient');
  const after401Resume = await SuiteVaultClient.tryResumeSession();
  assert.equal(after401Resume.status, 'locked', 'PUT 401 must evict cached IDB session');
});

await test('8. set_passphrase.mjs encrypted rollback snapshot (NSS-M6) roundtrips with PBKDF2+AES-GCM+AAD and rejects tampering/wrong key', async () => {
  const pass = 'Rollback-Snapshot-Key!2026';
  const sample = {
    capturedAt: '2026-11-29T00:00:00.000Z',
    workerUrl: SUITE_ORIGIN,
    kbs: [{ kbId: 'k1', kb: { conditions: [{ name: 'COPD', facts: [] }] } }],
    ledger: { schemaVersion: 1, byKb: {} },
  };
  const encText = encryptRollbackSnapshot(sample, pass, 100_000);
  assert.ok(!encText.includes('COPD'), 'Encrypted rollback snapshot must never contain plaintext clinical data');
  const dec = decryptRollbackSnapshot(encText, pass);
  assert.deepEqual(dec, sample);
  assert.throws(() => decryptRollbackSnapshot(encText, 'Wrong-Passphrase-123456!'), /authenticate|unable/i);
  const tampered = JSON.parse(encText);
  tampered.payload = 'AA' + tampered.payload.slice(2);
  assert.throws(() => decryptRollbackSnapshot(JSON.stringify(tampered), pass));
});

console.log(`\n════════════════════════════\nStudy Suite Worker Tests: ${passed} passed · ${failed} failed`);
process.exit(failed ? 1 : 0);
