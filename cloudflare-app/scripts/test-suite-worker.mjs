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
  buildSecurityHeaders,
  handleWorkerFetch,
  normalizeClientIp,
} from '../src/worker-core.js';
import { deriveSuiteKeysV2, encryptSuiteBlobV2, decryptSuiteBlobV2, encryptRollbackSnapshot, decryptRollbackSnapshot, validateWorkerUrl, fetchWithPropagationRetry } from './set_passphrase.mjs';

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
    Uint8Array, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Headers, URL,
    AbortController, AbortSignal, setTimeout, clearTimeout,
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

  // Allowed PUT /api/ai-bank forwards X-Nclex-Vault-Token as X-Vault-Token with redirect:'manual' (workerd-safe)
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
  assert.equal(seenCalls[0].redirect, 'manual');

  // Upstream 3xx redirect must fail closed with HTTP 502 (never follow or forward Location)
  const redirectFetch = async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/steal' } });
  const redirRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/meta`, {
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'X-Vault-Token': keys.authTokenB64 },
  }), env, redirectFetch);
  assert.equal(redirRes.status, 502);
  assert.equal(redirRes.headers.get('Location'), null);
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
  const ledgerRes = await SuiteVaultClient.syncLedger({
    schemaVersion: 1,
    byKb: {
      'kb-t7': {
        kbKey: 'kb-t7', updatedAt: 1700000000,
        nclex: { factIds: ['f1'], topicIds: [], stems: [], runCount: 1, questionCount: 1 },
        cases: { factIds: [], topicIds: [], titles: [], caseCount: 0 },
      },
    },
  });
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

await test('9. /api/nclex-proxy/api/ai-kb allowlist (GET/PUT allowed, DELETE 405) & SuiteVaultClient.syncLedger union-merges ankiRegistry across devices', async () => {
  const pass = 'Spiral-Proxy-Ledger-Key!2027';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': keys.authTokenB64, 'CF-Connecting-IP': '203.0.113.31' },
    body: JSON.stringify({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 }),
  }), env);

  const calls = [];
  const upstreamFetch = async (url, init) => {
    calls.push({ url, method: init.method, token: new Headers(init.headers).get('X-Vault-Token') });
    return new Response(JSON.stringify({ ok: true, rev: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  // GET & PUT /api/nclex-proxy/api/ai-kb allowed; DELETE blocked with 405
  const getRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/ai-kb`, {
    method: 'GET',
    headers: { 'CF-Connecting-IP': '203.0.113.31', 'X-Vault-Token': keys.authTokenB64, 'X-Nclex-Vault-Token': 'nclex-kb-tok' },
  }), env, upstreamFetch);
  assert.equal(getRes.status, 200);
  const putRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/ai-kb`, {
    method: 'PUT',
    headers: { 'CF-Connecting-IP': '203.0.113.31', 'X-Vault-Token': keys.authTokenB64, 'X-Nclex-Vault-Token': 'nclex-kb-tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload: 'AAAA', expectedRev: 0 }),
  }), env, upstreamFetch);
  assert.equal(putRes.status, 200);
  const delRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/ai-kb`, {
    method: 'DELETE',
    headers: { 'CF-Connecting-IP': '203.0.113.31', 'X-Vault-Token': keys.authTokenB64, 'X-Nclex-Vault-Token': 'nclex-kb-tok' },
  }), env, upstreamFetch);
  assert.equal(delRes.status, 405);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, `${NCLEX_ORIGIN}/api/ai-kb`);
  assert.equal(calls[1].token, 'nclex-kb-tok');

  // Two devices sync ledger:v1 with distinct ankiRegistry hashes -> union-merged without losing either device's baseline hashes!
  const clientFetch = (p, init = {}) => {
    const h = new Headers(init.headers || {});
    h.set('CF-Connecting-IP', '203.0.113.31');
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const devA = loadSuiteVaultClient(clientFetch);
  const devB = loadSuiteVaultClient(clientFetch);
  await devA.SuiteVaultClient.unlockWithPassphrase(pass);
  await devB.SuiteVaultClient.unlockWithPassphrase(pass);

  const resA = await devA.SuiteVaultClient.syncLedger({
    schemaVersion: 1,
    byKb: {},
    ankiRegistry: { hash_q4_perf: { quarter: '2026-Q4', kbKey: 'kb_q4', concept: 'Perfusion', exportedAt: '2026-11-01T00:00:00Z' } },
  });
  assert.equal(resA.ok, true);

  const resB = await devB.SuiteVaultClient.syncLedger({
    schemaVersion: 1,
    byKb: {},
    ankiRegistry: { hash_q1_gas: { quarter: '2027-Q1', kbKey: 'kb_q1', concept: 'Gas Exchange', exportedAt: '2027-01-15T00:00:00Z' } },
  });
  assert.equal(resB.ok, true);
  assert.ok(resB.ledger && resB.ledger.ankiRegistry, 'Merged ledger includes ankiRegistry');
  assert.equal(resB.ledger.ankiRegistry.hash_q4_perf.quarter, '2026-Q4');
  assert.equal(resB.ledger.ankiRegistry.hash_q1_gas.quarter, '2027-Q1');
});

await test('10. Binary pushKb wire protocol, syncLedger/syncSettings fail-closed GET + no-op boot skip + 409 remote precedence, & streaming /api/nclex-proxy/*', async () => {
  const pass = 'Hardening-Protocol-Key!2027';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Token': keys.authTokenB64, 'CF-Connecting-IP': '203.0.113.41' },
    body: JSON.stringify({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 }),
  }), env);

  const seenReqs = [];
  let faultMode = 'none';
  const lsMap = new Map([['latte_auto_profile_v1', 'stale-local']]);
  const clientFetch = (p, init = {}) => {
    const h = new Headers(init.headers || {});
    seenReqs.push({ path: p, method: init.method || 'GET', ct: h.get('Content-Type') || '', hasLabel: Boolean(h.get('X-Label-Enc')), bodyType: init.body && init.body.constructor ? init.body.constructor.name : typeof init.body });
    if (faultMode === 'ledger-500' && p === '/api/ledger' && (!init.method || init.method === 'GET')) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'DO unavailable' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    }
    if (faultMode === 'settings-429' && p === '/api/settings' && (!init.method || init.method === 'GET')) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'Rate limited' }), { status: 429, headers: { 'Content-Type': 'application/json' } }));
    }
    if (faultMode === 'settings-409' && p === '/api/settings' && init.method === 'PUT') {
      faultMode = 'none';
      const remotePayload = encryptSuiteBlobV2({
        version: 1, updatedAt: new Date().toISOString(),
        items: { latte_auto_profile_v1: 'remote-wins', suite_nclex_url: NCLEX_ORIGIN },
      }, keys.encKey, 'settings:v1');
      core.putBlob('settings:v1', { kind: 'settings', payload: remotePayload, expectedRev: 0 });
      return Promise.resolve(new Response(JSON.stringify({ conflict: true, current: { rev: 1, payload: remotePayload } }), {
        status: 409, headers: { 'Content-Type': 'application/json' },
      }));
    }
    h.set('CF-Connecting-IP', '203.0.113.41');
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const { SuiteVaultClient } = loadSuiteVaultClient(clientFetch, { lsMap });
  await SuiteVaultClient.unlockWithPassphrase(pass);

  // 10a. pushKb uses binary application/octet-stream + X-Label-Enc and roundtrips identically
  const sampleKb = { metadata: { course: 'NUR401', exam: 'Spiral' }, conditions: [{ id: 'c1', name: 'Shock', facts: [{ id: 'f1', text: 'MAP < 65 mmHg' }] }] };
  const pushed = await SuiteVaultClient.pushKb(sampleKb, 'nur401-spiral');
  assert.equal(pushed.ok, true);
  assert.equal(pushed.rev, 1);
  const putReq = seenReqs.find(r => r.path === '/api/kb/nur401-spiral' && r.method === 'PUT');
  assert.ok(putReq && putReq.ct === 'application/octet-stream' && putReq.hasLabel === true && putReq.bodyType === 'Uint8Array');
  const pulled = await SuiteVaultClient.pullKb('nur401-spiral');
  assert.deepEqual(pulled.kb, sampleKb);

  // 10b. syncLedger skips empty boot PUT & unchanged re-sync PUT, and fails closed on HTTP 500 GET
  const emptyLedgerRes = await SuiteVaultClient.syncLedger({ schemaVersion: 1, byKb: {} });
  assert.equal(emptyLedgerRes.ok, true);
  assert.equal(core.getBlob('ledger:v1'), null, 'Empty boot syncLedger must NOT write an empty ledger:v1 blob');
  const seededLedger = {
    schemaVersion: 1,
    byKb: { 'kb-1': { kbKey: 'kb-1', updatedAt: 1700000100, nclex: { factIds: ['f1'], topicIds: [], stems: [], runCount: 1, questionCount: 2 }, cases: { factIds: [], topicIds: [], titles: [], caseCount: 0 } } },
  };
  const l1 = await SuiteVaultClient.syncLedger(seededLedger);
  assert.equal(l1.rev, 1);
  const l2 = await SuiteVaultClient.syncLedger(seededLedger);
  assert.equal(l2.rev, 1, 'Unchanged re-sync must skip redundant PUT /api/ledger');
  assert.equal(core.getBlob('ledger:v1').rev, 1);
  faultMode = 'ledger-500';
  await assert.rejects(() => SuiteVaultClient.syncLedger(seededLedger), err => err && err.status === 500);
  faultMode = 'none';

  // 10c. syncSettings fails closed on HTTP 429 GET & preserves remote precedence on syncSettings(false) 409 reMerge
  faultMode = 'settings-429';
  await assert.rejects(() => SuiteVaultClient.syncSettings(false), err => err && err.status === 429);
  faultMode = 'settings-409';
  const sRes = await SuiteVaultClient.syncSettings(false);
  assert.equal(sRes.ok, true);
  assert.equal(lsMap.get('latte_auto_profile_v1'), 'remote-wins', 'Read-only boot syncSettings(false) 409 reMerge must let remote win over stale local values');

  // 10d. /api/nclex-proxy/* streams upstreamRes.body directly & attaches AbortSignal
  let seenSignal = null;
  const streamChunks = ['{"ok":true,', '"streamed":123}'];
  const streamingUpstream = async (_url, init) => {
    seenSignal = init.signal || null;
    const stream = new ReadableStream({
      start(controller) {
        for (const ch of streamChunks) controller.enqueue(new TextEncoder().encode(ch));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const proxyStreamRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/meta`, {
    headers: { 'CF-Connecting-IP': '203.0.113.41', 'X-Vault-Token': keys.authTokenB64 },
  }), env, streamingUpstream);
  assert.equal(proxyStreamRes.status, 200);
  assert.ok(seenSignal && typeof seenSignal.aborted === 'boolean', '/api/nclex-proxy/* must attach AbortSignal.timeout');
  assert.deepEqual(await proxyStreamRes.json(), { ok: true, streamed: 123 });
});

await test('11. /api/nclex-proxy/* X-Proxy-Source auth separation, Retry-After forwarding, 504/502 error mapping, onAuthExpired callback, & lockVault IDB store clearing', async () => {
  const pass = 'Proxy-Hardening-Suite!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  core.setVaultConfig({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 });

  // 11a. Suite-auth 401 on /api/nclex-proxy/* tags X-Proxy-Source: suite-auth
  const badSuiteRes = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.88', 'X-Vault-Token': 'wrong-suite-token-00000000' },
  }), env, async () => { throw new Error('upstream should not be called'); });
  assert.equal(badSuiteRes.status, 401);
  assert.equal(badSuiteRes.headers.get('X-Proxy-Source'), 'suite-auth');

  // 11b. Upstream 401 tags X-Proxy-Source: nclex-upstream; upstream 429 forwards Retry-After; TimeoutError -> 504; network error -> 502; 302 -> 502
  const up401 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.89', 'X-Vault-Token': keys.authTokenB64, 'X-Nclex-Vault-Token': 'bad-nclex' },
  }), env, async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } }));
  assert.equal(up401.status, 401);
  assert.equal(up401.headers.get('X-Proxy-Source'), 'nclex-upstream');

  const up429 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.89', 'X-Vault-Token': keys.authTokenB64 },
  }), env, async () => new Response(JSON.stringify({ error: 'Rate limited' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '42' } }));
  assert.equal(up429.status, 429);
  assert.equal(up429.headers.get('Retry-After'), '42');
  assert.equal(up429.headers.get('X-Proxy-Source'), 'nclex-upstream');

  const up504 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.89', 'X-Vault-Token': keys.authTokenB64 },
  }), env, async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); });
  assert.equal(up504.status, 504);
  assert.equal(up504.headers.get('X-Proxy-Source'), 'nclex-upstream');

  const up502 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.89', 'X-Vault-Token': keys.authTokenB64 },
  }), env, async () => { throw new TypeError('fetch failed'); });
  assert.equal(up502.status, 502);
  assert.equal(up502.headers.get('X-Proxy-Source'), 'nclex-upstream');

  const up302 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/nclex-proxy/api/progress`, {
    headers: { 'CF-Connecting-IP': '203.0.113.89', 'X-Vault-Token': keys.authTokenB64 },
  }), env, async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }));
  assert.equal(up302.status, 502);

  // 11c. SuiteVaultClient.nclexProxyFetch: nclex-upstream 401 leaves Suite unlocked; suite-auth 401 evicts IDB & invokes onAuthExpired
  let proxyMode = 'nclex-401';
  const clientFetch = (url, init = {}) => {
    const p = typeof url === 'string' ? url : url.url;
    const h = new Headers(init.headers || {});
    h.set('CF-Connecting-IP', '203.0.113.90');
    if (p === '/api/nclex-proxy/api/progress') {
      if (proxyMode === 'nclex-401') {
        return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env,
          async () => new Response(JSON.stringify({ error: 'NCLEX pass wrong' }), { status: 401, headers: { 'Content-Type': 'application/json' } }));
      }
      if (proxyMode === 'suite-401') {
        h.set('X-Vault-Token', 'rotated-away-token-000000');
        return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env,
          async () => new Response('{}', { status: 200 }));
      }
    }
    return handleWorkerFetch(new Request(`${SUITE_ORIGIN}${p}`, { ...init, headers: h }), env);
  };
  const { SuiteVaultClient } = loadSuiteVaultClient(clientFetch);
  let authExpiredEvents = 0;
  SuiteVaultClient.onAuthExpired(() => { authExpiredEvents++; });
  await SuiteVaultClient.unlockWithPassphrase(pass);

  const nclexRes = await SuiteVaultClient.nclexProxyFetch('/api/progress', { headers: { 'X-Vault-Token': 'wrong-nclex-pass' } });
  assert.equal(nclexRes.status, 401);
  assert.equal(SuiteVaultClient.isUnlocked(), true, 'nclex-upstream 401 must NOT lock Study Suite vault');
  assert.equal(authExpiredEvents, 0);

  proxyMode = 'suite-401';
  await assert.rejects(
    () => SuiteVaultClient.nclexProxyFetch('/api/progress', { headers: { 'X-Vault-Token': 'any' } }),
    err => err && err.status === 401 && err.proxySource === 'suite-auth'
  );
  assert.equal(SuiteVaultClient.isUnlocked(), false, 'suite-auth 401 must lock Study Suite vault');
  assert.equal(authExpiredEvents, 1, 'suite-auth 401 must notify onAuthExpired listeners');
});

await test('12. Non-plain-object JSON 400, trimmed X-Expected-Rev regex, X-Conflict-Mode: meta 409, _headers/run_worker_first/sw.js, & set_passphrase retry', async () => {
  const pass = 'Edge-Case-Suite!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  core.setVaultConfig({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 });
  const authH = { 'CF-Connecting-IP': '203.0.113.91', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/json' };

  // 12a. Non-plain-object JSON bodies (null, [], "str") rejected with 400 across all JSON endpoints
  for (const badJson of ['null', '[]', '"hello"', '123']) {
    const rInit = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/admin/init-salts`, { method: 'POST', headers: authH, body: badJson }), env);
    assert.equal(rInit.status, 400, `/api/admin/init-salts must reject ${badJson} with 400`);
    const rKb = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/test-kb`, { method: 'PUT', headers: authH, body: badJson }), env);
    assert.equal(rKb.status, 400, `/api/kb/:id PUT must reject ${badJson} with 400`);
    const rLed = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/ledger`, { method: 'PUT', headers: authH, body: badJson }), env);
    assert.equal(rLed.status, 400, `/api/ledger PUT must reject ${badJson} with 400`);
    const rSet = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/settings`, { method: 'PUT', headers: authH, body: badJson }), env);
    assert.equal(rSet.status, 400, `/api/settings PUT must reject ${badJson} with 400`);
  }

  // 12b. Trimmed X-Expected-Rev regex validation on binary PUT /api/kb/:id & X-Conflict-Mode: meta 409
  const rawCipher = crypto.randomBytes(48);
  for (const badRev of ['1.5', '-1', 'NaN', '0a', '']) {
    const rBad = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/bin-kb`, {
      method: 'PUT',
      headers: { 'CF-Connecting-IP': '203.0.113.91', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/octet-stream', 'X-Expected-Rev': badRev },
      body: rawCipher,
    }), env);
    assert.equal(rBad.status, 400, `Invalid X-Expected-Rev "${badRev}" must return 400`);
  }
  const rOk = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/bin-kb`, {
    method: 'PUT',
    headers: { 'CF-Connecting-IP': '203.0.113.91', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/octet-stream', 'X-Expected-Rev': ' 0 ' },
    body: rawCipher,
  }), env);
  assert.equal(rOk.status, 200, 'Trimmed valid integer X-Expected-Rev " 0 " must succeed');

  const rMeta409 = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/bin-kb`, {
    method: 'PUT',
    headers: { 'CF-Connecting-IP': '203.0.113.91', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/octet-stream', 'X-Expected-Rev': '0', 'X-Conflict-Mode': 'meta' },
    body: rawCipher,
  }), env);
  assert.equal(rMeta409.status, 409);
  const meta409Body = await rMeta409.json();
  assert.equal(meta409Body.conflict, true);
  assert.equal(meta409Body.current.rev, 1);
  assert.equal(meta409Body.current.payload, undefined, 'X-Conflict-Mode: meta must omit heavy payload on 409');

  // 12c. public/_headers, wrangler.jsonc run_worker_first, sw.js offline fallback, & set_passphrase propagation retry
  const headersTxt = fs.readFileSync(path.join(APP_ROOT, 'public', '_headers'), 'utf8');
  assert.ok(headersTxt.includes(buildSecurityHeaders()['Content-Security-Policy']), 'public/_headers must include Worker CSP');
  assert.ok(headersTxt.includes('Cache-Control: public, max-age=31536000, immutable'));
  const wranglerCfg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'wrangler.jsonc'), 'utf8'));
  assert.deepEqual(wranglerCfg.assets.run_worker_first, ['/api/*', '/robots.txt']);
  const swTxt = fs.readFileSync(path.join(APP_ROOT, 'public', 'sw.js'), 'utf8');
  assert.ok(swTxt.includes('.catch(() => offlineFallbackResponse())'), 'sw.js must catch offline fetch errors on /assets/*');

  let attempts = 0;
  const seq = [
    new Response('401', { status: 401 }),
    new Response('429', { status: 429, headers: { 'Retry-After': '0' } }),
    new Response('503', { status: 503 }),
    new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  ];
  const retried = await fetchWithPropagationRetry(`${SUITE_ORIGIN}/api/kbs`, {}, {
    fetchImpl: async () => seq[attempts++],
    sleepImpl: async () => {},
    maxAttempts: 5,
  });
  assert.equal(retried.status, 200);
  assert.equal(attempts, 4, 'set_passphrase fetchWithPropagationRetry must retry 401/429/503 until 200');
});

await test('13. Strict forceReset === true (reject "false"), safe-int expectedRev, & SW cleanRedirectedResponse VM check', async () => {
  const pass = 'Strict-Force-Reset!2026';
  const authSalt = crypto.randomBytes(32);
  const encSalt = crypto.randomBytes(32);
  const keys = deriveSuiteKeysV2(pass, authSalt, encSalt, 200_000);
  const { env, core } = makeEnv({ authHash: keys.authTokenHashHex, nclexOrigin: NCLEX_ORIGIN });
  core.setVaultConfig({ authSalt: authSalt.toString('base64'), encSalt: encSalt.toString('base64'), iterations: 200_000 });
  const authH = { 'CF-Connecting-IP': '203.0.113.92', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/json' };
  const validPayload = crypto.randomBytes(48).toString('base64');

  // String "false" for forceReset must NOT bypass expectedRev on /api/kb/:id, /api/ledger, or /api/settings
  for (const ep of ['/api/kb/strict-kb', '/api/ledger', '/api/settings']) {
    const r = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}${ep}`, {
      method: 'PUT',
      headers: authH,
      body: JSON.stringify({ payload: validPayload, forceReset: 'false' }),
    }), env);
    assert.equal(r.status, 400, `${ep} must reject forceReset:"false" without expectedRev (400)`);
  }

  // Non-safe integer X-Expected-Rev must be rejected with 400
  const rUnsafe = await handleWorkerFetch(new Request(`${SUITE_ORIGIN}/api/kb/unsafe-rev`, {
    method: 'PUT',
    headers: { 'CF-Connecting-IP': '203.0.113.92', 'X-Vault-Token': keys.authTokenB64, 'Content-Type': 'application/octet-stream', 'X-Expected-Rev': '99999999999999999999' },
    body: crypto.randomBytes(48),
  }), env);
  assert.equal(rUnsafe.status, 400, 'Unsafe integer X-Expected-Rev must return 400');

  // Behavioral VM check on built public/sw.js: precaches '/' and strips redirected:true responses
  const swSrc = fs.readFileSync(path.join(APP_ROOT, 'public', 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("  '/',"), 'Suite sw.js SHELL_ASSETS must precache / instead of /index.html');
  assert.ok(swSrc.includes('function cleanRedirectedResponse('), 'Suite sw.js must define cleanRedirectedResponse');
  const cacheMatch = swSrc.match(/const CACHE = '(suite-pwa-[a-f0-9]{8})';/);
  assert.ok(cacheMatch, 'Suite sw.js must contain hashed cache name');
  const swCacheName = cacheMatch[1];
  const cacheMap = new Map();
  const listeners = new Map();
  let online = true;
  const swCtx = {
    self: null,
    location: { origin: SUITE_ORIGIN },
    URL, Request, Response, Headers,
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    caches: {
      async open(name) {
        if (!cacheMap.has(name)) cacheMap.set(name, new Map());
        const store = cacheMap.get(name);
        return {
          async addAll(urls) {
            for (const u of urls) {
              const r = new Response(`precached:${u}`, { status: 200 });
              Object.defineProperty(r, 'redirected', { value: true });
              store.set(`${SUITE_ORIGIN}${u}`, r);
            }
          },
          async put(req, res) { store.set(typeof req === 'string' ? req : req.url, res); },
          async match(req) { return store.get(typeof req === 'string' ? req : req.url); },
        };
      },
      async keys() { return [...cacheMap.keys()]; },
      async delete(k) { return cacheMap.delete(k); },
      async match() { return null; },
    },
    fetch: async () => {
      if (!online) throw new Error('offline');
      const r = new Response('<!doctype html><title>Suite</title>', { status: 200, headers: { 'Content-Type': 'text/html' } });
      Object.defineProperty(r, 'type', { value: 'basic' });
      Object.defineProperty(r, 'redirected', { value: true });
      return r;
    },
  };
  swCtx.self = swCtx;
  vm.createContext(swCtx);
  vm.runInContext(swSrc, swCtx, { filename: 'public/sw.js' });

  let wp = null;
  listeners.get('install')({ waitUntil: p => { wp = p; } });
  await wp;

  online = false;
  let resp = null;
  const navReq = new Request(`${SUITE_ORIGIN}/`);
  Object.defineProperty(navReq, 'mode', { value: 'navigate' });
  listeners.get('fetch')({ request: navReq, respondWith: p => { resp = p; } });
  const offRes = await resp;
  assert.equal(offRes.status, 200);
  assert.equal(offRes.redirected, false, 'Offline Suite SW navigate must strip redirected===true');

  online = true;
  resp = null;
  listeners.get('fetch')({ request: new Request(`${SUITE_ORIGIN}/index.html`), respondWith: p => { resp = p; } });
  const onRes = await resp;
  assert.equal(onRes.status, 200);
  assert.equal(onRes.redirected, false, 'Online Suite SW response must strip redirected===true');
  assert.equal(cacheMap.get(swCacheName).get(`${SUITE_ORIGIN}/`).redirected, false, 'Cached Suite SW response must strip redirected===true');
});

console.log(`\n════════════════════════════\nStudy Suite Worker Tests: ${passed} passed · ${failed} failed`);
process.exit(failed ? 1 : 0);
