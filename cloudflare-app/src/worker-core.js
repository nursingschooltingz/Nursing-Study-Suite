// P-LATE Nursing Study Suite — Encrypted Cloud Vault Worker Core
// Pure ES module testable in Node.js (node:sqlite) and deployed on Cloudflare Workers.
// Zero KV namespaces needed: salts, chunked encrypted blobs, and auth rate limits live
// inside one strongly consistent SQLite-backed Durable Object (SuiteVaultDO).

export const MAX_SQLITE_CHUNK_CHARS = 1_500_000; // < 2 MB Cloudflare DO SQLite row safety limit
export const MAX_KB_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const MAX_LEDGER_PAYLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_SETTINGS_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_LABEL_ENC_CHARS = 16 * 1024;
export const MAX_KB_COUNT = 50;
export const KB_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export const AUTH_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_FAIL_MAX_ATTEMPTS = 10;
export const AUTH_FAIL_GLOBAL_MAX = 40;
export const MIN_KDF_ITERATIONS = 200_000;
export const MAX_KDF_ITERATIONS = 2_000_000;

export function parseAllowedOrigin(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const u = new URL(s);
    const isLoopback = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
    if (u.protocol !== 'https:' && !isLoopback) return '';
    if (u.username || u.password) return '';
    return u.origin;
  } catch {
    return '';
  }
}

// v24.0: never embed private NCLEX_PRO_ORIGIN in unauthenticated CSP connect-src; hosted PWA syncs to NCLEX Pro via authenticated same-origin /api/nclex-proxy/*.
export function buildSecurityHeaders() {
  return Object.freeze({
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Content-Security-Policy': [
      "default-src 'none'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "worker-src 'self' blob:",
      "frame-src 'self' blob:",
      "connect-src 'self' https://generativelanguage.googleapis.com",
    ].join('; '),
  });
}

export function jsonResponse(obj, status = 200, env = {}, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildSecurityHeaders(env),
      ...extraHeaders,
    },
  });
}

export function hexToBytes(hex) {
  const clean = String(hex || '').trim().toLowerCase();
  if (clean.length !== 64 || !/^[0-9a-f]{64}$/.test(clean)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function constantTimeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function normalizeClientIp(raw) {
  const ip = String(raw || 'unknown').trim().toLowerCase();
  if (!ip || ip === 'unknown') return 'unknown';
  // Normalize IPv4-mapped IPv6 addresses (::ffff:1.2.3.4) to IPv4 so attacker cannot split buckets
  const v4Mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4Mapped) return v4Mapped[1];
  if (ip.includes(':')) {
    // Expand :: shorthand and bucket IPv6 by /56 (first 3.5 hextets)
    const parts = ip.split('::');
    const left = parts[0] ? parts[0].split(':') : [];
    const right = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
    const fill = Math.max(0, 8 - left.length - right.length);
    const full = [...left, ...Array(fill).fill('0'), ...right].slice(0, 8).map(h => h.padStart(4, '0'));
    if (full.length === 8) return `${full[0]}:${full[1]}:${full[2]}:${full[3].slice(0, 2)}00/56`;
  }
  return ip;
}

export function isValidBase64(s) {
  return typeof s === 'string' && s.length >= 24 && s.length % 4 === 0 && BASE64_RE.test(s);
}

export async function readBoundedBytes(request, maxBytes) {
  const cl = request.headers.get('Content-Length');
  if (cl !== null && Number.isFinite(Number(cl)) && Number(cl) > maxBytes) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  if (!request.body) return { ok: true, bytes: new Uint8Array(0) };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        return { ok: false, status: 413, error: 'Payload too large' };
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const merged = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
  chunks.length = 0; // Release chunk references immediately to lower peak Worker isolate RAM
  return { ok: true, bytes: merged };
}

export async function readBoundedText(request, maxBytes) {
  const read = await readBoundedBytes(request, maxBytes);
  if (!read.ok) return read;
  return { ok: true, text: new TextDecoder().decode(read.bytes) };
}

function bytesToBase64(u8) {
  if (!u8 || !u8.length) return '';
  // Encode in 3-byte-aligned blocks so btoa() emits zero intermediate '=' padding and never allocates one giant UTF-16 binary string.
  const CHUNK = 3 * 8192;
  const parts = [];
  for (let i = 0; i < u8.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK))));
  }
  return parts.join('');
}

export class SuiteVaultCore {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this._lastPruneAt = 0;
  }

  initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS vault_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        kdf_version INTEGER NOT NULL DEFAULT 2,
        aad_version INTEGER NOT NULL DEFAULT 2,
        iterations INTEGER NOT NULL DEFAULT 600000,
        auth_salt TEXT NOT NULL,
        enc_salt TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS vault_blobs (
        blob_key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        kb_id TEXT,
        rev INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        size_chars INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        label_enc TEXT,
        meta_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS vault_chunks (
        blob_key TEXT NOT NULL,
        chunk_idx INTEGER NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (blob_key, chunk_idx)
      );
      CREATE TABLE IF NOT EXISTS auth_failures (
        ip TEXT NOT NULL,
        ts INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auth_failures_ip_ts ON auth_failures(ip, ts);
      CREATE INDEX IF NOT EXISTS idx_auth_failures_ts ON auth_failures(ts);
      CREATE INDEX IF NOT EXISTS idx_vault_blobs_kind ON vault_blobs(kind, updated_at);
    `);
  }

  getVaultConfig() {
    const rows = this.sql.exec(
      'SELECT kdf_version, aad_version, iterations, auth_salt, enc_salt, updated_at FROM vault_config WHERE id = 1'
    ).toArray();
    if (!rows.length) return null;
    const r = rows[0];
    return {
      kdfVersion: Number(r.kdf_version) || 2,
      aadVersion: Number(r.aad_version) || 2,
      iterations: Number(r.iterations) || 600000,
      authSalt: r.auth_salt,
      encSalt: r.enc_salt,
      updatedAt: r.updated_at,
    };
  }

  setVaultConfig({ authSalt, encSalt, iterations = 600000 }) {
    const nowIso = new Date().toISOString();
    this.sql.exec(
      `INSERT INTO vault_config (id, kdf_version, aad_version, iterations, auth_salt, enc_salt, updated_at)
       VALUES (1, 2, 2, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kdf_version = 2,
         aad_version = 2,
         iterations = excluded.iterations,
         auth_salt = excluded.auth_salt,
         enc_salt = excluded.enc_salt,
         updated_at = excluded.updated_at`,
      iterations, authSalt, encSalt, nowIso
    );
    return this.getVaultConfig();
  }

  checkAndRecordAuth(rawIp, isValid, nowMs = Date.now()) {
    const ip = normalizeClientIp(rawIp);
    const cutoff = nowMs - AUTH_FAIL_WINDOW_MS;
    const prune = () => {
      if (nowMs - this._lastPruneAt >= 60_000) {
        this._lastPruneAt = nowMs;
        this.sql.exec('DELETE FROM auth_failures WHERE ts < ?', cutoff);
      }
    };

    // Valid 256-bit X-Vault-Token: check per-IP throttle read-only (immune to global DoS lockout!)
    if (isValid) {
      prune();
      const ipRow = this.sql.exec(
        'SELECT COUNT(*) AS cnt, MIN(ts) AS oldest FROM auth_failures WHERE ip = ? AND ts >= ?',
        ip, cutoff
      ).toArray()[0];
      const ipCnt = Number(ipRow && ipRow.cnt) || 0;
      if (ipCnt >= AUTH_FAIL_MAX_ATTEMPTS) {
        const retryAfterSec = Math.max(1, Math.ceil(((Number(ipRow.oldest) || nowMs) + AUTH_FAIL_WINDOW_MS - nowMs) / 1000));
        return { limited: true, retryAfterSec };
      }
      return { limited: false };
    }

    // Invalid guess: enforce per-IP AND global 40-fail cap inside transactionSync
    return this.storage.transactionSync(() => {
      prune();
      const ipRow = this.sql.exec(
        'SELECT COUNT(*) AS cnt, MIN(ts) AS oldest FROM auth_failures WHERE ip = ? AND ts >= ?',
        ip, cutoff
      ).toArray()[0];
      const ipCnt = Number(ipRow && ipRow.cnt) || 0;
      if (ipCnt >= AUTH_FAIL_MAX_ATTEMPTS) {
        const retryAfterSec = Math.max(1, Math.ceil(((Number(ipRow.oldest) || nowMs) + AUTH_FAIL_WINDOW_MS - nowMs) / 1000));
        return { limited: true, retryAfterSec };
      }
      const glRow = this.sql.exec(
        'SELECT COUNT(*) AS cnt, MIN(ts) AS oldest FROM auth_failures WHERE ts >= ?',
        cutoff
      ).toArray()[0];
      const glCnt = Number(glRow && glRow.cnt) || 0;
      if (glCnt >= AUTH_FAIL_GLOBAL_MAX) {
        const retryAfterSec = Math.max(1, Math.ceil(((Number(glRow.oldest) || nowMs) + AUTH_FAIL_WINDOW_MS - nowMs) / 1000));
        return { limited: true, retryAfterSec };
      }
      this.sql.exec('INSERT INTO auth_failures (ip, ts) VALUES (?, ?)', ip, nowMs);
      return { limited: false };
    });
  }

  getBlob(blobKey) {
    const metaRows = this.sql.exec(
      'SELECT blob_key, kind, kb_id, rev, updated_at, size_chars, chunk_count, label_enc, meta_json FROM vault_blobs WHERE blob_key = ?',
      blobKey
    ).toArray();
    if (!metaRows.length) return null;
    const m = metaRows[0];
    const chunks = this.sql.exec(
      'SELECT data FROM vault_chunks WHERE blob_key = ? ORDER BY chunk_idx ASC',
      blobKey
    ).toArray();
    const payload = chunks.map(c => c.data).join('');
    let meta = {};
    try { meta = JSON.parse(m.meta_json || '{}'); } catch {}
    return {
      blobKey: m.blob_key,
      kind: m.kind,
      kbId: m.kb_id || null,
      rev: Number(m.rev) || 0,
      updatedAt: m.updated_at,
      size: Number(m.size_chars) || payload.length,
      labelEnc: m.label_enc || null,
      payload,
      meta,
    };
  }

  listKbs() {
    const rows = this.sql.exec(
      "SELECT kb_id, rev, updated_at, size_chars, label_enc FROM vault_blobs WHERE kind = 'kb' ORDER BY updated_at DESC"
    ).toArray();
    return rows.map(r => ({
      id: r.kb_id,
      rev: Number(r.rev) || 0,
      updatedAt: r.updated_at,
      size: Number(r.size_chars) || 0,
      labelEnc: r.label_enc || null,
    }));
  }

  putBlob(blobKey, { kind, kbId = null, payload, labelEnc = null, expectedRev = null, forceReset = false, meta = {}, conflictMode = 'full' }) {
    return this.storage.transactionSync(() => {
      const existing = this.sql.exec(
        'SELECT rev, updated_at, label_enc FROM vault_blobs WHERE blob_key = ?',
        blobKey
      ).toArray();
      const curRev = existing.length ? Number(existing[0].rev) || 0 : 0;

      if (!forceReset) {
        if (expectedRev === null || expectedRev === undefined || !Number.isSafeInteger(expectedRev) || expectedRev < 0) {
          return { error: 'expectedRev (non-negative integer) or forceReset:true is required', status: 400 };
        }
        if (expectedRev !== curRev) {
          if (conflictMode === 'meta') {
            return {
              conflict: true,
              status: 409,
              current: existing.length
                ? { rev: curRev, updatedAt: existing[0].updated_at || null, labelEnc: existing[0].label_enc || null }
                : { rev: 0, updatedAt: null, labelEnc: null },
            };
          }
          const current = this.getBlob(blobKey);
          return {
            conflict: true,
            status: 409,
            current: current
              ? { rev: current.rev, updatedAt: current.updatedAt, payload: current.payload, labelEnc: current.labelEnc }
              : { rev: 0, updatedAt: null, payload: null, labelEnc: null },
          };
        }
      }

      if (kind === 'kb' && !existing.length) {
        const cntRow = this.sql.exec("SELECT COUNT(*) AS cnt FROM vault_blobs WHERE kind = 'kb'").toArray()[0];
        if ((Number(cntRow && cntRow.cnt) || 0) >= MAX_KB_COUNT) {
          return { error: `Maximum stored KB limit (${MAX_KB_COUNT}) reached; delete an unused KB first.`, status: 400 };
        }
      }

      const nextRev = curRev + 1;
      const nowIso = new Date().toISOString();
      this.sql.exec('DELETE FROM vault_chunks WHERE blob_key = ?', blobKey);
      let chunkCount = 0;
      for (let i = 0; i < payload.length; i += MAX_SQLITE_CHUNK_CHARS) {
        this.sql.exec(
          'INSERT INTO vault_chunks (blob_key, chunk_idx, data) VALUES (?, ?, ?)',
          blobKey, chunkCount++, payload.slice(i, i + MAX_SQLITE_CHUNK_CHARS)
        );
      }
      this.sql.exec(
        `INSERT INTO vault_blobs (blob_key, kind, kb_id, rev, updated_at, size_chars, chunk_count, label_enc, meta_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(blob_key) DO UPDATE SET
           rev = excluded.rev,
           updated_at = excluded.updated_at,
           size_chars = excluded.size_chars,
           chunk_count = excluded.chunk_count,
           label_enc = excluded.label_enc,
           meta_json = excluded.meta_json`,
        blobKey, kind, kbId, nextRev, nowIso, payload.length, chunkCount, labelEnc || null, JSON.stringify(meta || {})
      );
      return { ok: true, rev: nextRev, updatedAt: nowIso, size: payload.length, chunks: chunkCount };
    });
  }

  deleteBlob(blobKey) {
    return this.storage.transactionSync(() => {
      const existing = this.sql.exec('SELECT blob_key FROM vault_blobs WHERE blob_key = ?', blobKey).toArray();
      if (!existing.length) return { deleted: false };
      this.sql.exec('DELETE FROM vault_chunks WHERE blob_key = ?', blobKey);
      this.sql.exec('DELETE FROM vault_blobs WHERE blob_key = ?', blobKey);
      return { deleted: true };
    });
  }
}

async function verifyRequestAuth(request, env, stub) {
  const expectedBytes = hexToBytes(env && env.AUTH_TOKEN_HASH);
  if (!expectedBytes) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Study Suite vault passphrase is not configured yet. Run scripts/set_passphrase.mjs first.' },
        503,
        env
      ),
    };
  }
  const provided = request.headers.get('X-Vault-Token') || '';
  let valid = false;
  if (provided.length >= 16 && provided.length <= 256) {
    const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(provided));
    valid = constantTimeEqual(new Uint8Array(hashBuf), expectedBytes);
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = await stub.checkAndRecordAuth(ip, valid);
  if (rl && rl.limited) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Too many failed authentication attempts. Please wait and try again.' },
        429,
        env,
        { 'Retry-After': String(rl.retryAfterSec || 60) }
      ),
    };
  }
  if (!valid) {
    return { ok: false, response: jsonResponse({ error: 'Unauthorized' }, 401, env) };
  }
  return { ok: true };
}

function getVaultStub(env) {
  if (!env || !env.SUITE_VAULT) return null;
  if (typeof env.SUITE_VAULT.getByName === 'function') return env.SUITE_VAULT.getByName('suite-vault-singleton');
  const id = env.SUITE_VAULT.idFromName('suite-vault-singleton');
  return env.SUITE_VAULT.get(id);
}

const NCLEX_PROXY_ROUTES = Object.freeze({
  '/api/meta': new Set(['GET']),
  '/api/ai-bank': new Set(['GET', 'PUT']),
  '/api/ai-flashcards': new Set(['GET', 'PUT']),
  '/api/ai-kb': new Set(['GET', 'PUT']),
  '/api/progress': new Set(['GET']),
});
const MAX_NCLEX_PROXY_PUT_BYTES = Math.round(6.5 * 1024 * 1024);

export async function handleWorkerFetch(request, env, fetchImpl = globalThis.fetch) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const secHeaders = buildSecurityHeaders();

  try {
    // 1. Disallow crawler indexing
    if (pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(request.method === 'HEAD' ? null : 'User-agent: *\nDisallow: /\n', {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400', ...secHeaders },
      });
    }

    // 2. API routes (same-origin only — reject cross-origin browser requests)
    if (pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) {
        return jsonResponse({ error: 'Cross-origin access is not permitted on Study Suite Vault API.' }, 403, env);
      }

      const stub = getVaultStub(env);
      if (!stub) {
        return jsonResponse({ error: 'SUITE_VAULT Durable Object binding is unavailable.' }, 503, env);
      }

      // Unauthenticated /api/meta (returns salts if initialized; NEVER leaks NCLEX_PRO_ORIGIN!)
      if (pathname === '/api/meta' && request.method === 'GET') {
        const hasAuthSecret = Boolean(hexToBytes(env && env.AUTH_TOKEN_HASH));
        const cfg = await stub.getVaultConfig();
        const initialized = Boolean(hasAuthSecret && cfg && cfg.authSalt && cfg.encSalt);
        return jsonResponse({
          initialized,
          vaultVersion: 2,
          kdfVersion: cfg ? cfg.kdfVersion : 2,
          aadVersion: cfg ? cfg.aadVersion : 2,
          iterations: cfg ? cfg.iterations : 600000,
          authSalt: initialized ? cfg.authSalt : null,
          encSalt: initialized ? cfg.encSalt : null,
        }, 200, env);
      }

      // All remaining /api/* endpoints require verified X-Vault-Token (fail-closed 503 if AUTH_TOKEN_HASH unset)
      const auth = await verifyRequestAuth(request, env, stub);
      if (!auth.ok) {
        if (pathname.startsWith('/api/nclex-proxy/')) {
          const h = new Headers(auth.response.headers);
          h.set('X-Proxy-Source', 'suite-auth');
          return new Response(auth.response.body, {
            status: auth.response.status,
            statusText: auth.response.statusText,
            headers: h,
          });
        }
        return auth.response;
      }

      // Admin salt initialization / rotation (authenticated with active AUTH_TOKEN_HASH!)
      if (pathname === '/api/admin/init-salts' && request.method === 'POST') {
        const read = await readBoundedText(request, 16 * 1024);
        if (!read.ok) return jsonResponse({ error: read.error }, read.status, env);
        let body;
        try { body = JSON.parse(read.text); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, env); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return jsonResponse({ error: 'JSON object body required.' }, 400, env);
        }
        const authSalt = String(body.authSalt || '').trim();
        const encSalt = String(body.encSalt || '').trim();
        const iterations = Number(body.iterations);
        if (!isValidBase64(authSalt) || !isValidBase64(encSalt) || authSalt === encSalt) {
          return jsonResponse({ error: 'authSalt and encSalt must be distinct valid base64 values (>=16 bytes).' }, 400, env);
        }
        if (!Number.isInteger(iterations) || iterations < MIN_KDF_ITERATIONS || iterations > MAX_KDF_ITERATIONS) {
          return jsonResponse({ error: `iterations must be an integer between ${MIN_KDF_ITERATIONS} and ${MAX_KDF_ITERATIONS}.` }, 400, env);
        }
        const saved = await stub.setVaultConfig({ authSalt, encSalt, iterations });
        return jsonResponse({ ok: true, config: saved }, 200, env);
      }

      // Authenticated runtime config (delivers pinned NCLEX_PRO_ORIGIN without putting personal URL in public Git!)
      if (pathname === '/api/config' && request.method === 'GET') {
        return jsonResponse({
          ok: true,
          nclexProOrigin: parseAllowedOrigin(env && env.NCLEX_PRO_ORIGIN),
        }, 200, env);
      }

      // v24.0: Authenticated same-origin proxy to pinned NCLEX_PRO_ORIGIN so unauthenticated CSP connect-src stays zero-leak.
      if (pathname.startsWith('/api/nclex-proxy/')) {
        const subPath = pathname.slice('/api/nclex-proxy'.length);
        const allowedMethods = Object.prototype.hasOwnProperty.call(NCLEX_PROXY_ROUTES, subPath)
          ? NCLEX_PROXY_ROUTES[subPath]
          : null;
        if (!allowedMethods) return jsonResponse({ error: 'Not Found' }, 404, env);
        if (!allowedMethods.has(request.method)) return jsonResponse({ error: 'Method not allowed' }, 405, env);
        const nclexOrigin = parseAllowedOrigin(env && env.NCLEX_PRO_ORIGIN);
        if (!nclexOrigin) return jsonResponse({ error: 'NCLEX Pro origin is not configured on this Worker.' }, 503, env);

        const upstreamHeaders = new Headers({ Accept: 'application/json' });
        const nclexToken = request.headers.get('X-Nclex-Vault-Token');
        if (nclexToken) upstreamHeaders.set('X-Vault-Token', nclexToken);
        let bodyBytes;
        if (request.method === 'PUT') {
          const read = await readBoundedBytes(request, MAX_NCLEX_PROXY_PUT_BYTES);
          if (!read.ok) return jsonResponse({ error: read.error }, read.status, env);
          bodyBytes = read.bytes;
          upstreamHeaders.set('Content-Type', 'application/json');
        }
        // v25.0 + v25.1: Cloudflare workerd rejects redirect:'error' unless fetch_redirect_error is enabled; use redirect:'manual', fail closed on 3xx, enforce a 25s timeout, forward raw bytes, tag X-Proxy-Source, and map upstream timeouts/network failures to 504/502.
        const upstreamInit = {
          method: request.method,
          headers: upstreamHeaders,
          body: bodyBytes,
          redirect: 'manual',
        };
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
          upstreamInit.signal = AbortSignal.timeout(25000);
        }
        let upstreamRes;
        try {
          upstreamRes = await fetchImpl(`${nclexOrigin}${subPath}`, upstreamInit);
        } catch (upErr) {
          const isTimeout = Boolean(upErr && (upErr.name === 'TimeoutError' || upErr.name === 'AbortError'));
          return jsonResponse(
            { error: isTimeout ? 'Upstream NCLEX Pro request timed out.' : 'Could not reach upstream NCLEX Pro Worker.' },
            isTimeout ? 504 : 502,
            env,
            { 'X-Proxy-Source': 'nclex-upstream' }
          );
        }
        if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
          try { await upstreamRes.body?.cancel?.(); } catch {}
          return jsonResponse({ error: 'Upstream NCLEX Pro redirect rejected.' }, 502, env, { 'X-Proxy-Source': 'nclex-upstream' });
        }
        const outHeaders = {
          'Content-Type': upstreamRes.headers.get('Content-Type') || 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Proxy-Source': 'nclex-upstream',
          ...secHeaders,
        };
        const retryAfter = upstreamRes.headers.get('Retry-After');
        if (retryAfter) outHeaders['Retry-After'] = retryAfter;
        return new Response(upstreamRes.body, {
          status: upstreamRes.status,
          headers: outHeaders,
        });
      }

      // List encrypted KBs
      if (pathname === '/api/kbs' && request.method === 'GET') {
        const kbs = await stub.listKbs();
        return jsonResponse({ ok: true, kbs }, 200, env);
      }

      // Single KB CRUD: /api/kb/:kbId
      if (pathname.startsWith('/api/kb/')) {
        let kbId;
        try {
          kbId = decodeURIComponent(pathname.slice('/api/kb/'.length));
        } catch {
          return jsonResponse({ error: 'Invalid kbId encoding.' }, 400, env);
        }
        if (!KB_ID_RE.test(kbId)) {
          return jsonResponse({ error: 'Invalid kbId format.' }, 400, env);
        }
        const blobKey = `kb:${kbId}`;
        if (request.method === 'GET') {
          const item = await stub.getBlob(blobKey);
          if (!item) return jsonResponse({ error: 'KB not found' }, 404, env);
          return jsonResponse({ ok: true, kbId, rev: item.rev, updatedAt: item.updatedAt, labelEnc: item.labelEnc, payload: item.payload }, 200, env);
        }
        if (request.method === 'PUT') {
          const ct = String(request.headers.get('Content-Type') || '').toLowerCase();
          const conflictMode = String(request.headers.get('X-Conflict-Mode') || '').trim().toLowerCase() === 'meta' ? 'meta' : 'full';
          let payload, labelEnc, expectedRev, forceReset, encVer;
          if (ct.startsWith('application/octet-stream')) {
            // Dual wire-protocol support: raw binary ciphertext cuts upload size ~33% and avoids JSON.parse RAM spikes.
            const maxRaw = Math.floor((MAX_KB_PAYLOAD_BYTES * 3) / 4);
            const read = await readBoundedBytes(request, maxRaw);
            if (!read.ok) return jsonResponse({ error: read.error }, read.status, env);
            if (read.bytes.byteLength < 29) return jsonResponse({ error: 'Invalid encrypted KB payload.' }, 400, env);
            payload = bytesToBase64(read.bytes);
            read.bytes = null;
            const rawLabel = request.headers.get('X-Label-Enc');
            labelEnc = typeof rawLabel === 'string' && rawLabel ? rawLabel : null;
            const rawRevHeader = request.headers.get('X-Expected-Rev');
            const trimmedRev = rawRevHeader === null ? '' : rawRevHeader.trim();
            const parsedRev = /^\d+$/.test(trimmedRev) ? Number(trimmedRev) : null;
            expectedRev = Number.isSafeInteger(parsedRev) ? parsedRev : null;
            forceReset = request.headers.get('X-Force-Reset') === 'true';
            encVer = Number(request.headers.get('X-Enc-Ver')) || 2;
          } else {
            const read = await readBoundedText(request, MAX_KB_PAYLOAD_BYTES + 64 * 1024);
            if (!read.ok) return jsonResponse({ error: read.error }, read.status, env);
            let body;
            try { body = JSON.parse(read.text); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, env); }
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
              return jsonResponse({ error: 'JSON object body required.' }, 400, env);
            }
            payload = body.payload;
            labelEnc = typeof body.labelEnc === 'string' ? body.labelEnc : null;
            expectedRev = body.expectedRev;
            forceReset = body.forceReset === true;
            encVer = Number(body.encVer) || 2;
          }
          if (!isValidBase64(payload) || payload.length > MAX_KB_PAYLOAD_BYTES) {
            return jsonResponse({ error: 'Invalid or oversized encrypted KB payload.' }, 400, env);
          }
          if (labelEnc !== null && (!isValidBase64(labelEnc) || labelEnc.length > MAX_LABEL_ENC_CHARS)) {
            return jsonResponse({ error: 'Invalid encrypted KB label.' }, 400, env);
          }
          const res = await stub.putBlob(blobKey, {
            kind: 'kb',
            kbId,
            payload,
            labelEnc,
            expectedRev,
            forceReset,
            meta: { encVer },
            conflictMode,
          });
          if (res.conflict) return jsonResponse({ error: 'Conflict', conflict: true, current: res.current }, 409, env);
          if (res.error) return jsonResponse({ error: res.error }, res.status || 400, env);
          return jsonResponse({ ok: true, kbId, rev: res.rev, updatedAt: res.updatedAt, size: res.size }, 200, env);
        }
        if (request.method === 'DELETE') {
          const res = await stub.deleteBlob(blobKey);
          return jsonResponse({ ok: true, kbId, deleted: Boolean(res && res.deleted) }, 200, env);
        }
        return jsonResponse({ error: 'Method not allowed' }, 405, env);
      }

      // Singleton encrypted blobs: /api/ledger & /api/settings
      const singletons = {
        '/api/ledger': { blobKey: 'ledger:v1', kind: 'ledger', maxBytes: MAX_LEDGER_PAYLOAD_BYTES },
        '/api/settings': { blobKey: 'settings:v1', kind: 'settings', maxBytes: MAX_SETTINGS_PAYLOAD_BYTES },
      };
      if (Object.prototype.hasOwnProperty.call(singletons, pathname)) {
        const spec = singletons[pathname];
        if (request.method === 'GET') {
          const item = await stub.getBlob(spec.blobKey);
          if (!item) return jsonResponse({ ok: true, rev: 0, updatedAt: null, payload: null }, 200, env);
          return jsonResponse({ ok: true, rev: item.rev, updatedAt: item.updatedAt, payload: item.payload }, 200, env);
        }
        if (request.method === 'PUT') {
          const conflictMode = String(request.headers.get('X-Conflict-Mode') || '').trim().toLowerCase() === 'meta' ? 'meta' : 'full';
          const read = await readBoundedText(request, spec.maxBytes + 16 * 1024);
          if (!read.ok) return jsonResponse({ error: read.error }, read.status, env);
          let body;
          try { body = JSON.parse(read.text); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400, env); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return jsonResponse({ error: 'JSON object body required.' }, 400, env);
          }
          const payload = body.payload;
          if (!isValidBase64(payload) || payload.length > spec.maxBytes) {
            return jsonResponse({ error: `Invalid or oversized ${spec.kind} payload.` }, 400, env);
          }
          const res = await stub.putBlob(spec.blobKey, {
            kind: spec.kind,
            payload,
            expectedRev: body.expectedRev,
            forceReset: body.forceReset === true,
            meta: { encVer: Number(body.encVer) || 2 },
            conflictMode,
          });
          if (res.conflict) return jsonResponse({ error: 'Conflict', conflict: true, current: res.current }, 409, env);
          if (res.error) return jsonResponse({ error: res.error }, res.status || 400, env);
          return jsonResponse({ ok: true, rev: res.rev, updatedAt: res.updatedAt, size: res.size }, 200, env);
        }
        return jsonResponse({ error: 'Method not allowed' }, 405, env);
      }

      return jsonResponse({ error: 'Not Found' }, 404, env);
    }

    // 3. Static PWA Shell Assets (Cloudflare Workers Assets binding)
    if (env && env.ASSETS && (request.method === 'GET' || request.method === 'HEAD')) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes && assetRes.status !== 404) {
        const headers = new Headers(assetRes.headers);
        for (const [k, v] of Object.entries(secHeaders)) headers.set(k, v);
        if (pathname.startsWith('/assets/')) {
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (pathname === '/' || pathname === '/index.html' || pathname === '/sw.js' || pathname === '/manifest.webmanifest') {
          headers.set('Cache-Control', 'no-cache');
        }
        if (request.method === 'HEAD') {
          try { await assetRes.body?.cancel?.(); } catch {}
          return new Response(null, { status: assetRes.status, statusText: assetRes.statusText, headers });
        }
        return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
      }
    }

    return new Response('Not Found', { status: 404, headers: secHeaders });
  } catch (err) {
    console.error(JSON.stringify({ message: 'suite_worker_error', path: pathname, error: err instanceof Error ? err.message : String(err) }));
    return jsonResponse({ error: 'Internal server error' }, 500, env);
  }
}
