#!/usr/bin/env node
// Deterministic esbuild dual-output builder for P-LATE Nursing Study Suite (Path 2 + Option C):
//   Output A: Nursing-Study-Suite v25.0.html — self-contained offline HTML (zero @babel/standalone, zero external CDNs)
//   Output B: cloudflare-app/public/         — strict-CSP minified PWA with content-hashed /assets/* & encrypted Vault sync

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { buildSecurityHeaders } from '../cloudflare-app/src/worker-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const PWA_PUBLIC = path.join(REPO_ROOT, 'cloudflare-app', 'public');
const PWA_ASSETS = path.join(PWA_PUBLIC, 'assets');
const PWA_ICONS = path.join(PWA_PUBLIC, 'icons');

export const SUITE_VERSION = '25.0';
export const STANDALONE_HTML_NAME = `Nursing-Study-Suite v${SUITE_VERSION}.html`;

export const CORE_MODULES = [
  '01-config-gemini.js',
  '02-pdf-pptx-intake.js',
  '03-kb-engine.js',
  '04-anki-engine.js',
  '05-nclex-engine.js',
  '06-case-engine.js',
  '07-gizmo-print-course.js',
  '08-hoisted-runners.js',
  '09-nclex-pro-sync.js',
  '10-suite-vault.js',
];

export const UI_MODULES = [
  '01-shared-components.jsx',
  '01b-nclex-pro-ui.jsx',
  '02-course-and-kb-tools.jsx',
  '03-priority-and-anki-tools.jsx',
  '04-nclex-and-case-tools.jsx',
  '05-app-shell.jsx',
];

function shortHash(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex').slice(0, 8);
}

function readLf(p) {
  const s = fs.readFileSync(p, 'utf8');
  if (s.includes('\r')) throw new Error(`CR byte found in LF-only source file: ${p}`);
  return s;
}

const SUITE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
  <rect width="192" height="192" rx="38" fill="#17384d"/>
  <rect x="16" y="16" width="160" height="160" rx="28" fill="none" stroke="#5cc8b4" stroke-opacity="0.35" stroke-width="4"/>
  <text x="96" y="122" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="96" font-weight="800" fill="#f7f4ec">P</text>
  <circle cx="144" cy="48" r="14" fill="#5cc8b4"/>
</svg>\n`;

// Pure-Node deterministic PNG generator (zero external deps, cross-OS identical RFC 1950 deflate) for iOS apple-touch-icon & PWA manifest.
function makeDeterministicSuiteIconPng(size) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const tBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([tBuf, data])), 0);
    return Buffer.concat([lenBuf, tBuf, data, crcBuf]);
  };
  const stride = 1 + size * 3;
  const raw = Buffer.alloc(stride * size);
  const bg = [0x17, 0x38, 0x4d];
  const teal = [0x5c, 0xc8, 0xb4];
  const frame = [0x30, 0x6b, 0x72];
  const fg = [0xf7, 0xf4, 0xec];
  for (let y = 0; y < size; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter None
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      let col = bg;
      const inFrame = nx >= 0.08 && nx <= 0.92 && ny >= 0.08 && ny <= 0.92;
      const onBorder = inFrame && (nx <= 0.105 || nx >= 0.895 || ny <= 0.105 || ny >= 0.895);
      if (onBorder) col = frame;
      // Crisp centered letter "P" glyph in normalized coordinates
      const pStem = nx >= 0.34 && nx <= 0.46 && ny >= 0.25 && ny <= 0.76;
      const pTop = nx >= 0.34 && nx <= 0.64 && ny >= 0.25 && ny <= 0.36;
      const pMid = nx >= 0.34 && nx <= 0.64 && ny >= 0.47 && ny <= 0.57;
      const pRight = nx >= 0.56 && nx <= 0.67 && ny >= 0.28 && ny <= 0.54;
      if (pStem || pTop || pMid || pRight) col = fg;
      // Top-right teal accent dot
      const dx = nx - 0.75, dy = ny - 0.25;
      if (dx * dx + dy * dy <= 0.072 * 0.072) col = teal;
      const off = rowOff + 1 + x * 3;
      raw[off] = col[0]; raw[off + 1] = col[1]; raw[off + 2] = col[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SUITE_ICON_180_PNG = makeDeterministicSuiteIconPng(180);
const SUITE_ICON_192_PNG = makeDeterministicSuiteIconPng(192);

const MANIFEST_JSON = JSON.stringify({
  name: 'P-LATE Nursing Study Suite',
  short_name: 'P-LATE Suite',
  description: 'Encrypted source-cited nursing study suite (LATTE KB, Anki, NCLEX, Case Studies)',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#f5f2eb',
  theme_color: '#17384d',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
  ],
}, null, 2) + '\n';

function buildPwaSw(buildHash, { stylesRel, vendorRel, appRel, workerRel }) {
  return `const CACHE = 'suite-pwa-${buildHash}';
// Eager shell precache excludes the ~1 MB PDF.js worker (cached lazily on first PDF upload via LAZY_ASSET_SET).
const SHELL_ASSETS = [
  '/',
  '/${stylesRel}',
  '/${vendorRel}',
  '/${appRel}',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
];
const LAZY_ASSETS = [
  '/${workerRel}',
];
const CACHEABLE_SET = new Set([...SHELL_ASSETS, ...LAZY_ASSETS]);
const NETWORK_FIRST_SET = new Set(['/', '/manifest.webmanifest']);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => {
        // Retain the single most recent prior hashed cache so already-open tabs lazily fetching pdf.worker do not 404 across deploys.
        const others = keys.filter((k) => k !== CACHE);
        const hashedOthers = others.filter((k) => /^suite-pwa-[0-9a-f]{8}$/.test(k));
        const keepPrev = hashedOthers.length ? hashedOthers[hashedOthers.length - 1] : null;
        return Promise.all(others.filter((k) => k !== keepPrev).map((k) => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

function offlineFallbackResponse() {
  return new Response('Offline — cached shell unavailable', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

function cleanRedirectedResponse(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: new Headers(res.headers),
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const cachePath = (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') ? '/' : url.pathname;
  if (!CACHEABLE_SET.has(cachePath)) {
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(caches.match(req).then((hit) => hit || fetch(req)).catch(() => offlineFallbackResponse()));
    }
    return;
  }
  const cacheKey = new Request(url.origin + cachePath, { method: 'GET' });
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (NETWORK_FIRST_SET.has(cachePath)) {
        try {
          const res = await fetch(req);
          if (res && res.ok && res.type === 'basic') {
            const cleanRes = cleanRedirectedResponse(res);
            await cache.put(cacheKey, cleanRes.clone());
            return cleanRes;
          }
          return res;
        } catch {
          const cached = await cache.match(cacheKey);
          return cached ? cleanRedirectedResponse(cached) : offlineFallbackResponse();
        }
      }
      const cached = await cache.match(cacheKey);
      if (cached) return cleanRedirectedResponse(cached);
      // v25.1: fall back to keepPrev cache for unchanged immutable LAZY_ASSETS (e.g. pdf.worker.*.mjs) when offline after an app-only deploy.
      if (cachePath.startsWith('/assets/')) {
        const prevHit = await caches.match(cacheKey);
        if (prevHit) {
          const cleanHit = cleanRedirectedResponse(prevHit);
          cache.put(cacheKey, cleanHit.clone()).catch(() => {});
          return cleanHit;
        }
      }
      try {
        const res = await fetch(req);
        if (res && res.ok && res.type === 'basic') {
          const cleanRes = cleanRedirectedResponse(res);
          await cache.put(cacheKey, cleanRes.clone());
          return cleanRes;
        }
        return res;
      } catch {
        return offlineFallbackResponse();
      }
    })
  );
});
`;
}

export async function buildSuite({ checkOnly = false } = {}) {
  // 1. Bundle self-hosted vendor libraries (React 18.3.1, ReactDOM 18.3.1, marked 18.3.0, DOMPurify 3.5.0, pdfjs-dist 4.10.38)
  const vendorRes = await esbuild.build({
    entryPoints: [path.join(SRC_DIR, 'vendor-entry.js')],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    target: ['chrome110', 'safari16', 'firefox110'],
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'none',
  });
  const vendorCode = vendorRes.outputFiles[0].text.replace(/\r\n/g, '\n');
  if (/<\/script/i.test(vendorCode)) throw new Error('Vendor bundle contains </script sequence');
  const vendorHash = shortHash(vendorCode);
  const vendorRel = `assets/vendor.${vendorHash}.js`;

  // 2. Self-hosted pdfjs-dist 4.10.38 modern ESM worker (matching chrome110/safari16/firefox110 build target)
  const pdfWorkerPath = path.join(REPO_ROOT, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
  if (!fs.existsSync(pdfWorkerPath)) throw new Error(`Missing pdf.worker.min.mjs at ${pdfWorkerPath}`);
  const pdfWorkerBytes = fs.readFileSync(pdfWorkerPath);
  const pdfWorkerHash = shortHash(pdfWorkerBytes);
  const workerRel = `assets/pdf.worker.${pdfWorkerHash}.mjs`;
  // Cross-OS deterministic gzip: normalize RFC 1952 OS header byte (offset 9) to 0x03 (Unix) so Windows and Linux/macOS emit identical base64.
  const pdfWorkerGz = zlib.gzipSync(pdfWorkerBytes, { level: 9 });
  if (pdfWorkerGz.length > 9) pdfWorkerGz[9] = 0x03;
  const pdfWorkerGzB64 = pdfWorkerGz.toString('base64');

  // 3. Read authored sources (LF-only)
  const releaseHistory = readLf(path.join(SRC_DIR, 'release-history.html')).trimEnd();
  const stylesRaw = readLf(path.join(SRC_DIR, 'styles.css')).trimEnd();
  const bootGuard = readLf(path.join(SRC_DIR, '00-boot-guard.js')).trimEnd();
  const coreCode = CORE_MODULES.map(f => readLf(path.join(SRC_DIR, 'core', f)).trimEnd()).join('\n');
  const uiJsx = UI_MODULES.map(f => readLf(path.join(SRC_DIR, 'ui', f)).trimEnd()).join('\n');

  // 4. Pre-compile JSX via esbuild (ZERO @babel/standalone at runtime!)
  const uiCompiledReadable = (await esbuild.transform(uiJsx, {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    target: 'es2022',
    minify: false,
  })).code.replace(/\r\n/g, '\n').trimEnd();
  if (/<\/script/i.test(uiCompiledReadable)) throw new Error('Compiled UI script contains </script sequence');

  // 5. Output A: Standalone Offline HTML (Nursing-Study-Suite v24.0.html)
  const offlineCsp = [
    "default-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "script-src 'unsafe-inline' blob:",
    "img-src 'none'",
    "media-src 'none'",
    "worker-src blob:",
    "frame-src 'self' blob:",
    "connect-src 'self' blob: data: https://generativelanguage.googleapis.com https://*.workers.dev http://localhost:* http://127.0.0.1:* http://[::1]:*",
    "style-src 'unsafe-inline'",
    "font-src 'none'",
  ].join('; ');

  const standaloneHtml = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '<!-- Referrer & CSP hardening (v24.0 Path 2): zero external script CDNs, zero unsafe-eval, zero @babel/standalone. -->',
    '<meta name="referrer" content="no-referrer" />',
    `<meta http-equiv="Content-Security-Policy" content="${offlineCsp}">`,
    '<title>P-LATE Study Suite</title>',
    releaseHistory,
    '<!-- v24.0 (Path 2): Self-hosted bundled React 18.3.1, ReactDOM 18.3.1, marked 15, DOMPurify 3.5, and pdfjs-dist 4.10.38 (>= 4.2.67). Zero external CDNs; zero @babel/standalone. -->',
    '<style>',
    stylesRaw,
    '</style>',
    '</head>',
    '<body>',
    '<div id="root"><div id="boot-status" role="status" style="max-width:720px;margin:60px auto;padding:24px;color:var(--text-dim);font-family:var(--font-ui);font-size:13px">Loading P-LATE Study Suite…</div></div>',
    '<script id="suite-vendor">',
    vendorCode.trimEnd(),
    '</script>',
    '<script id="suite-pdf-worker">',
    `window.__SUITE_PDF_WORKER_GZ_B64__=${JSON.stringify(pdfWorkerGzB64)};`,
    '</script>',
    '<script id="suite-boot">',
    bootGuard,
    '</script>',
    '<script id="suite-core">',
    coreCode,
    '</script>',
    '<script id="suite-app">',
    uiCompiledReadable,
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');

  // 6. Output B: Hosted Option C Strict-CSP PWA (cloudflare-app/public/)
  const cssMin = (await esbuild.transform(stylesRaw, {
    loader: 'css',
    minify: true,
    target: ['chrome110', 'safari16', 'firefox110'],
  })).code.replace(/\r\n/g, '\n');
  const cssHash = shortHash(cssMin);
  const stylesRel = `assets/styles.${cssHash}.css`;

  const pwaBootPrelude = [
    'window.__SUITE_HOSTED_PWA__=true;',
    `window.__SUITE_PDF_WORKER_URL__=${JSON.stringify('/' + workerRel)};`,
    `if(typeof navigator!=='undefined'&&'serviceWorker'in navigator&&typeof location!=='undefined'&&location.protocol==='https:'){window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});},{once:true});}`,
  ].join('\n');

  const pwaAppCombined = [pwaBootPrelude, bootGuard, coreCode, uiCompiledReadable].join('\n');
  const pwaAppMin = (await esbuild.transform(pwaAppCombined, {
    loader: 'js',
    minify: true,
    target: 'es2022',
    legalComments: 'none',
  })).code.replace(/\r\n/g, '\n');
  const appHash = shortHash(pwaAppMin);
  const appRel = `assets/app.${appHash}.js`;

  const pwaIndexHtml = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">',
    '<meta name="referrer" content="no-referrer">',
    '<meta name="theme-color" content="#17384d">',
    '<meta name="robots" content="noindex, nofollow, noarchive">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="P-LATE Suite">',
    '<link rel="manifest" href="/manifest.webmanifest">',
    '<link rel="icon" type="image/svg+xml" href="/icons/icon.svg">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/icons/icon-180.png">',
    `<link rel="stylesheet" href="/${stylesRel}">`,
    '<title>P-LATE Study Suite — Encrypted Cloud PWA</title>',
    '</head>',
    '<body>',
    '<div id="root"><div id="boot-status" role="status" class="suite-boot-status">Loading P-LATE Study Suite…</div></div>',
    `<script defer src="/${vendorRel}"></script>`,
    `<script defer src="/${appRel}"></script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');

  const pwaBuildHash = shortHash(`${vendorHash}:${pdfWorkerHash}:${cssHash}:${appHash}:${shortHash(pwaIndexHtml)}`);
  const pwaSwJs = buildPwaSw(pwaBuildHash, { stylesRel, vendorRel, appRel, workerRel });
  const secHdrLines = Object.entries(buildSecurityHeaders()).map(([k, v]) => `  ${k}: ${v}`);
  const pwaHeadersFile = [
    '/*',
    ...secHdrLines,
    '',
    '/',
    '  Cache-Control: no-cache',
    '',
    '/index.html',
    '  Cache-Control: no-cache',
    '',
    '/sw.js',
    '  Cache-Control: no-cache',
    '',
    '/manifest.webmanifest',
    '  Cache-Control: no-cache',
    '',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');

  const outputs = {
    standalonePath: path.join(REPO_ROOT, STANDALONE_HTML_NAME),
    standaloneHtml,
    pwaBuildHash,
    stylesRel,
    vendorRel,
    appRel,
    workerRel,
    pwaFiles: new Map([
      [stylesRel, cssMin],
      [vendorRel, vendorCode],
      [appRel, pwaAppMin],
      [workerRel, pdfWorkerBytes],
      ['index.html', pwaIndexHtml],
      ['sw.js', pwaSwJs],
      ['_headers', pwaHeadersFile],
      ['manifest.webmanifest', MANIFEST_JSON],
      ['icons/icon.svg', SUITE_ICON_SVG],
      ['icons/icon-180.png', SUITE_ICON_180_PNG],
      ['icons/icon-192.png', SUITE_ICON_192_PNG],
    ]),
  };

  if (checkOnly) {
    if (!fs.existsSync(outputs.standalonePath)) {
      throw new Error(`Missing built standalone HTML: ${STANDALONE_HTML_NAME}. Run \`node scripts/build.mjs\`.`);
    }
    const diskHtml = fs.readFileSync(outputs.standalonePath, 'utf8');
    if (diskHtml !== standaloneHtml) {
      throw new Error(`${STANDALONE_HTML_NAME} is out of date with src/. Run \`node scripts/build.mjs\`.`);
    }
    for (const [rel, expected] of outputs.pwaFiles) {
      const full = path.join(PWA_PUBLIC, rel);
      if (!fs.existsSync(full)) {
        throw new Error(`Missing built PWA file cloudflare-app/public/${rel}. Run \`node scripts/build.mjs\`.`);
      }
      const actual = Buffer.isBuffer(expected) ? fs.readFileSync(full) : fs.readFileSync(full, 'utf8');
      const ok = Buffer.isBuffer(expected) ? expected.equals(actual) : actual === expected;
      if (!ok) {
        throw new Error(`Built PWA file cloudflare-app/public/${rel} is out of date with src/. Run \`node scripts/build.mjs\`.`);
      }
    }
    const expectedAssets = new Set(
      [...outputs.pwaFiles.keys()]
        .filter(rel => rel.startsWith('assets/'))
        .map(rel => path.basename(rel))
    );
    if (fs.existsSync(PWA_ASSETS)) {
      const unexpected = fs.readdirSync(PWA_ASSETS).filter(name => !expectedAssets.has(name));
      if (unexpected.length) {
        throw new Error(`Stale file(s) in cloudflare-app/public/assets/: ${unexpected.join(', ')}. Run \`node scripts/build.mjs\`.`);
      }
    }
    return outputs;
  }

  // Write Output A (standalone offline HTML)
  fs.writeFileSync(outputs.standalonePath, standaloneHtml, 'utf8');

  // Write Output B (hosted PWA with clean assets dir)
  fs.mkdirSync(PWA_ASSETS, { recursive: true });
  fs.mkdirSync(PWA_ICONS, { recursive: true });
  for (const old of fs.readdirSync(PWA_ASSETS)) {
    fs.unlinkSync(path.join(PWA_ASSETS, old));
  }
  for (const [rel, content] of outputs.pwaFiles) {
    const full = path.join(PWA_PUBLIC, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (Buffer.isBuffer(content)) fs.writeFileSync(full, content);
    else fs.writeFileSync(full, content, 'utf8');
  }

  return outputs;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const checkOnly = process.argv.includes('--check');
  const out = await buildSuite({ checkOnly });
  if (checkOnly) {
    console.log(`PASS  Deterministic build check (${STANDALONE_HTML_NAME} + cloudflare-app/public hash ${out.pwaBuildHash})`);
  } else {
    console.log(`Built ${STANDALONE_HTML_NAME} (${(Buffer.byteLength(out.standaloneHtml, 'utf8') / 1024).toFixed(1)} KB)`);
    console.log(`Built cloudflare-app/public/ (PWA hash ${out.pwaBuildHash}):`);
    console.log(`  vendor: ${out.vendorRel}`);
    console.log(`  app:    ${out.appRel}`);
    console.log(`  styles: ${out.stylesRel}`);
    console.log(`  worker: ${out.workerRel}`);
  }
}
