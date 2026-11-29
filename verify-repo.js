#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkFrozenPrompts } = require('./tools/check-prompts');
const { checkPromptDoc } = require('./tools/render-prompts');
const { parseCliArgs, resolveSuiteFile, suiteVersionFromFilename } = require('./tools/repo-checks');

const REPO_ROOT = __dirname;
const BABEL_VERSION = '7.29.14';
// v21.11 (Option B / M7): pin SHA-256 of @babel/standalone@7.29.14/babel.js, install into a user-private cache directory (0700 on POSIX), and avoid cmd.exe shell invocation on Windows.
const BABEL_SHA256 = '8431a697b1111c992b7fd60126de2404c7d7fce3a34d3e3e57dd63d02efe13e8';
const PRIVATE_TOOL_ROOT = process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'nursing-study-suite-verify')
  : path.join(os.homedir(), '.cache', 'nursing-study-suite-verify');
const PRIVATE_BABEL = path.join(PRIVATE_TOOL_ROOT, 'node_modules', '@babel', 'standalone', 'babel.js');
const LEGACY_TEMP_BABEL = path.join(os.tmpdir(), 'nursing-study-suite-verify', 'node_modules', '@babel', 'standalone', 'babel.js');

function verifyBabelIntegrity(filePath) {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  if (hash !== BABEL_SHA256) {
    throw new Error(
      'Babel integrity check failed for ' + filePath + ' (expected SHA-256 ' + BABEL_SHA256 + ', got ' + hash +
      '). Remove the untrusted cache and re-run `node verify-repo.js --setup-babel`.'
    );
  }
  return hash;
}

function installBabel() {
  fs.mkdirSync(PRIVATE_TOOL_ROOT, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(PRIVATE_TOOL_ROOT, 0o700); } catch {}
  }
  const npmArgs = [
    'install', '--prefix', PRIVATE_TOOL_ROOT, '--no-save', '--package-lock=false', '--ignore-scripts',
    '@babel/standalone@' + BABEL_VERSION,
  ];
  console.log('SETUP Installing @babel/standalone@' + BABEL_VERSION + ' under ' + PRIVATE_TOOL_ROOT);
  let result;
  if (process.platform === 'win32') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (!fs.existsSync(npmCli)) {
      throw new Error('Could not locate npm-cli.js next to Node executable (' + npmCli + '); pass `--babel <path>` or install Node with npm.');
    }
    result = spawnSync(process.execPath, [npmCli, ...npmArgs], { cwd: PRIVATE_TOOL_ROOT, stdio: 'inherit', shell: false });
  } else {
    result = spawnSync('npm', npmArgs, { cwd: PRIVATE_TOOL_ROOT, stdio: 'inherit', shell: false });
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Babel scratch install exited with ' + result.status);
  if (!fs.existsSync(PRIVATE_BABEL)) throw new Error('Babel install completed but ' + PRIVATE_BABEL + ' is missing');
  verifyBabelIntegrity(PRIVATE_BABEL);
}

function loadBabel(argv) {
  const cli = Array.isArray(argv)
    ? parseCliArgs(argv, { flags: ['setup-babel'], options: ['html', 'babel'] })
    : (argv || { flags: new Set(), values: {} });
  const requested = cli.values.babel || process.env.NSS_BABEL_STANDALONE || '';
  let candidate;
  if (requested) {
    candidate = path.resolve(requested);
  } else if (cli.flags.has('setup-babel')) {
    installBabel();
    candidate = PRIVATE_BABEL;
  } else if (fs.existsSync(PRIVATE_BABEL)) {
    candidate = PRIVATE_BABEL;
  } else if (fs.existsSync(LEGACY_TEMP_BABEL)) {
    candidate = LEGACY_TEMP_BABEL;
  } else {
    candidate = PRIVATE_BABEL;
  }
  if (!fs.existsSync(candidate)) {
    throw new Error('Babel gate unavailable. Run `node verify-repo.js --setup-babel` once, or pass ' +
      '`--babel <path-to-@babel/standalone/babel.js>`. Scratch tooling stays outside the repo.');
  }
  verifyBabelIntegrity(candidate);
  return { Babel: require(candidate), file: candidate };
}

// v18.0 (review M1): the page asks @babel/standalone for the react preset only. These are the options its script-tag
// runner then uses (babel.js buildBabelOptions), so the gate compiles exactly what the browser runs.
const BROWSER_BABEL_OPTIONS = {
  presets: ['react'],
  plugins: ['transform-class-properties', 'transform-object-rest-spread', 'transform-flow-strip-types'],
};

const MAX_BABEL_SCRIPT_CHARS = 500000;

// v24.0 (Path 2): Pre-compiled <script id="suite-app"> replaces runtime @babel/standalone.
// Keeps the legacy MAX_BABEL_SCRIPT_CHARS check for synthetic tests calling extractBabelScript with type="text/babel".
function extractAppScript(source) {
  if (/type\s*=\s*["']text\/babel["']/i.test(source) || /babel-standalone/i.test(source)) {
    throw new Error('Shipped HTML must not include runtime @babel/standalone or type="text/babel" scripts (Path 2 uses esbuild precompilation)');
  }
  const startMarker = '<script id="suite-app">';
  const occurrences = source.split(startMarker).length - 1;
  if (occurrences !== 1) throw new Error('Expected exactly one ' + startMarker + '; found ' + occurrences);
  const start = source.indexOf(startMarker) + startMarker.length;
  const end = source.indexOf('</script>', start);
  if (end < 0) throw new Error('Missing </script> after #suite-app block');
  return source.slice(start, end);
}

function extractBabelScript(source) {
  if (source.includes('<script id="suite-app">')) return extractAppScript(source);
  if (source.split('type="text/babel"').length !== 2) throw new Error('Expected exactly one text/babel script');
  const startMarker = '<script type="text/babel" data-presets="react">';
  const occurrences = source.split(startMarker).length - 1;
  if (occurrences !== 1) throw new Error('Expected exactly one ' + startMarker + '; found ' + occurrences);
  const start = source.indexOf(startMarker) + startMarker.length;
  const end = source.indexOf('</script>', start);
  if (end < 0) throw new Error('Missing </script> after the Babel block');
  const script = source.slice(start, end);
  const utf8Bytes = Buffer.byteLength(script, 'utf8');
  if (script.length > MAX_BABEL_SCRIPT_CHARS || utf8Bytes > MAX_BABEL_SCRIPT_CHARS) {
    throw new Error('text/babel script is ' + script.length + ' chars / ' + utf8Bytes + ' UTF-8 bytes (ceiling ' + MAX_BABEL_SCRIPT_CHARS + ' to prevent Babel 500KB deoptimization)');
  }
  return script;
}

function preflightSuite(suiteFile) {
  const source = fs.readFileSync(suiteFile, 'utf8');
  if (source.includes('\r')) throw new Error('CR byte found; the repository is LF-only: ' + suiteFile);
  const version = suiteVersionFromFilename(suiteFile);
  if (!source.includes('<!-- v' + version + ' (')) {
    throw new Error('Filename version v' + version + ' has no matching release comment in the HTML');
  }
  // v21.10 (Phase 1): keep runtime suiteVersion() locked to the filename version so footer and exported evidence never drift stale.
  if (!source.includes("function suiteVersion(){return '" + version + "';}")) {
    throw new Error('Filename version v' + version + ' does not match suiteVersion() in the HTML');
  }
  const changelogFile = path.join(REPO_ROOT, 'CHANGELOG.md');
  if (path.dirname(path.resolve(suiteFile)) === REPO_ROOT && fs.existsSync(changelogFile)) {
    const changelog = fs.readFileSync(changelogFile, 'utf8');
    if (!changelog.includes('## [' + version + ']') && !changelog.includes('## [v' + version + ']')) {
      throw new Error('Filename version v' + version + ' has no matching heading in CHANGELOG.md');
    }
  }
  return source;
}

const AST_KNOWN_GLOBALS = new Set([
  'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'indexedDB',
  'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'fetch', 'Headers', 'Request', 'Response', 'AbortController', 'AbortSignal', 'DOMException', 'DOMParser',
  'URL', 'Blob', 'File', 'FileReader', 'FormData', 'TextEncoder', 'TextDecoder', 'CompressionStream', 'DecompressionStream', 'ReadableStream', 'Uint8Array', 'Uint16Array', 'Uint32Array',
  'Int8Array', 'Int16Array', 'Int32Array', 'ArrayBuffer', 'DataView', 'Float32Array', 'Float64Array',
  'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'BigInt', 'Proxy', 'Reflect',
  'Object', 'Array', 'String', 'Number', 'Boolean', 'RegExp', 'Date', 'Math', 'JSON', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError',
  'Function', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Infinity', 'NaN', 'undefined', 'globalThis', 'self',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'atob', 'btoa',
  'Worker', 'MessageChannel', 'createImageBitmap', 'Image', 'Audio', 'HTMLElement', 'Event', 'CustomEvent',
  'alert', 'confirm', 'prompt', 'crypto', 'performance', 'structuredClone', 'queueMicrotask',
  'React', 'ReactDOM', 'DOMPurify', 'marked', 'pdfjsLib', 'Babel', 'arguments',
]);

// v21.10 (Phase 1): statically walk every inline <script> block (plain + Babel-transformed JSX) to catch undeclared
// free identifiers inside event handlers, useEffect hooks, and hoisted *WithEnv runners that bootSmoke does not execute.
function astFreeVarCheck(source, Babel) {
  const blocks = [];
  const re = /^<script([^>]*)>([\s\S]*?)^<\/script>/gm;
  let m;
  while ((m = re.exec(source)) !== null) {
    const attrs = m[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    if (/\bid\s*=\s*["']suite-(?:vendor|pdf-worker)["']/.test(attrs)) continue;
    const before = source.slice(Math.max(0, m.index - 40), m.index);
    if (before.includes('<template')) continue;
    const startLine = source.slice(0, m.index).split('\n').length;
    blocks.push({ isBabel: /text\/babel|id\s*=\s*["']suite-app["']/.test(attrs), startLine, code: m[2] });
  }
  // v24.0: check each inline <script> block sequentially in browser execution order:
  // - Top-level synchronous reads (<top>) must resolve in the current or an EARLIER block (prevents cross-block TDZ).
  // - Deferred references inside function/arrow/method bodies may also resolve against top-level bindings declared in later blocks (shared global script env).
  const compiledBlocks = blocks.map(b => {
    const code = b.isBabel
      ? Babel.transform(b.code, { ...BROWSER_BABEL_OPTIONS, retainLines: true }).code
      : b.code;
    const declared = new Set();
    Babel.transform(code, {
      plugins: [() => ({ visitor: { Program(p) { for (const name of Object.keys(p.scope.bindings)) declared.add(name); } } })],
      code: false, ast: false,
    });
    return { ...b, code, declared };
  });
  const allTopBindings = new Set(AST_KNOWN_GLOBALS);
  for (const b of compiledBlocks) for (const name of b.declared) allTopBindings.add(name);

  const undeclared = [];
  const declaredSoFar = new Set(AST_KNOWN_GLOBALS);
  for (const b of compiledBlocks) {
    const plugin = () => ({
      visitor: {
        Program: {
          exit(p) {
            p.traverse({
              ReferencedIdentifier(idPath) {
                const name = idPath.node.name;
                if (idPath.scope.hasBinding(name)) return;
                if (idPath.parent.type === 'UnaryExpression' && idPath.parent.operator === 'typeof') return;
                let fnName = '<top>';
                let inFunction = false;
                let cur = idPath.parentPath;
                while (cur) {
                  if (cur.node.type === 'FunctionDeclaration' || cur.node.type === 'FunctionExpression' || cur.node.type === 'ArrowFunctionExpression' || cur.node.type === 'ClassMethod' || cur.node.type === 'ObjectMethod') {
                    inFunction = true;
                    if (fnName === '<top>') {
                      if (cur.node.type === 'FunctionDeclaration' && cur.node.id) fnName = cur.node.id.name;
                      else if ((cur.node.type === 'FunctionExpression' || cur.node.type === 'ArrowFunctionExpression') &&
                          cur.parent.type === 'VariableDeclarator' && cur.parent.id.type === 'Identifier') fnName = cur.parent.id.name;
                      else if ((cur.node.type === 'ClassMethod' || cur.node.type === 'ObjectMethod') && cur.node.key && cur.node.key.name) fnName = cur.node.key.name;
                      else fnName = '<fn>';
                    }
                  }
                  cur = cur.parentPath;
                }
                if (inFunction ? allTopBindings.has(name) : declaredSoFar.has(name)) return;
                const line = idPath.node.loc ? (b.startLine + idPath.node.loc.start.line - 1) : b.startLine;
                undeclared.push({ name, line, fn: fnName });
              },
            });
          },
        },
      },
    });
    Babel.transform(b.code, { plugins: [plugin], code: false, ast: false });
    for (const name of b.declared) declaredSoFar.add(name);
  }
  if (undeclared.length) {
    const summary = undeclared.slice(0, 12).map(u => `${u.name} (L${u.line} in ${u.fn})`).join(', ');
    throw new Error('AST free-identifier check found ' + undeclared.length + ' undeclared reference(s): ' + summary);
  }
  return { blocksChecked: blocks.length };
}

// v18.0 (review M29): the Babel parse alone could certify an app that cannot boot. Babel does not validate a regex
// body (`/[z-a]/` passed every gate and threw at load in the browser), and nothing evaluated the top level, so a
// constant read before its declaration also passed. V8 now compiles the transformed block and the plain head scripts,
// and the block's top level runs once against inert stubs: no network, no DOM, no rendering.
// v21.6 + v21.10: bootSmoke also executes a first-render component smoke pass across App, ConfigSidebar, FactInspectorDrawer,
// and every tool registered in TOOLS / TOOL_COMPONENTS so TDZ ReferenceErrors or missing bindings inside lazy-mounted tabs cannot ship.
function bootSmoke(code, source) {
  const vm = require('vm');
  new vm.Script(code, { filename: 'suite-app.js' });
  const vendorMatch = source.match(/^<script id="suite-vendor">\n([\s\S]*?)\n<\/script>/m);
  if (vendorMatch) new vm.Script(vendorMatch[1], { filename: 'suite-vendor.js' });
  const appStart = source.indexOf('<script id="suite-app">');
  const legacyBabelStart = source.indexOf('<script type="text/babel"');
  const splitAt = appStart >= 0 ? appStart : legacyBabelStart;
  const headSource = splitAt >= 0 ? source.slice(0, splitAt) : source;
  const inline = [...headSource.matchAll(/^<script(?:\s+id="suite-(?:boot|core)")?>([\s\S]*?)^<\/script>/gm)].map(m => m[1]);
  if (inline.length < 2) throw new Error('Expected the boot and core inline <script> blocks; found ' + inline.length);
  inline.forEach((body, i) => new vm.Script(body, { filename: 'head-script-' + (i + 1) + '.js' }));
  const noop = () => {};
  let rootElement = null;
  const R = {
    Fragment: Symbol.for('react.fragment'),
    Component: class { constructor(props) { this.props = props; } },
    createContext(defaultValue) {
      const ctxObj = { _currentValue: defaultValue };
      ctxObj.Provider = function Provider(props) {
        return { $$provider: ctxObj, value: props ? props.value : defaultValue, children: props ? props.children : null };
      };
      return ctxObj;
    },
    useContext(ctxObj) { return ctxObj ? ctxObj._currentValue : undefined; },
    useState(init) { return [typeof init === 'function' ? init() : init, noop]; },
    useRef(init) { return { current: init }; },
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
    useEffect(fn) { if (typeof fn !== 'function') throw new Error('useEffect expected function'); },
    memo(fn) { return { $$memo: true, type: fn }; },
    forwardRef(fn) { return fn; },
    createElement(type, props, ...children) {
      const flatChildren = children.length === 0 ? undefined : (children.length === 1 ? children[0] : children);
      return { type, props: Object.assign({}, props || {}, flatChildren !== undefined ? { children: flatChildren } : {}) };
    },
  };
  const g = { Babel: {}, React: R, ReactDOM: { createRoot: () => ({ render: el => { rootElement = el; } }) },
    document: { getElementById: () => ({}), addEventListener: noop, removeEventListener: noop, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }), body: { appendChild: noop, style: {} } },
    addEventListener: noop, removeEventListener: noop, stop: noop, localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    fetch: () => { throw new Error('no network in verify'); }, pdfjsLib: { GlobalWorkerOptions: {}, OPS: {}, getDocument: () => ({ promise: new Promise(noop), destroy: noop }) }, marked: { parse: x => x, use: noop },
    DOMPurify: { sanitize: x => x, addHook: noop, isSupported: true }, console, setTimeout: () => 0, clearTimeout: noop, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, ReadableStream, Response, URL, Blob, AbortController, DOMException,
    crypto: globalThis.crypto, indexedDB: { open: () => ({}) } };
  g.window = g;
  const ctx = vm.createContext(g);
  inline.forEach((body, i) => vm.runInContext(body, ctx, { filename: 'head-script-' + (i + 1) + '.js', timeout: 10000 }));
  vm.runInContext(code, ctx, { filename: 'suite-babel-block.js', timeout: 10000 });
  if (g.__latteMounted !== true || !rootElement) throw new Error('App failed to mount cleanly in bootSmoke');
  g.__rootElement = rootElement;
  vm.runInContext(`
    (function runComponentSmoke() {
      const rendered = new Set();
      const captured = [];
      function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (node.$$provider) {
          captured.push([node.$$provider, node.value]);
          const prev = node.$$provider._currentValue;
          node.$$provider._currentValue = node.value;
          try { walk(node.children); } finally { node.$$provider._currentValue = prev; }
          return;
        }
        let t = node.type;
        if (t && t.$$memo) t = t.type;
        if (typeof t === 'function') {
          rendered.add(t.name || 'anon');
          if (t.prototype && t.prototype instanceof React.Component) {
            const inst = new t(node.props || {});
            walk(inst.render());
          } else {
            walk(t(node.props || {}));
          }
          return;
        }
        if (node.props && node.props.children !== undefined) walk(node.props.children);
      }
      walk(window.__rootElement);
      const saved = captured.map(([c, v]) => { const prev = c._currentValue; c._currentValue = v; return [c, prev]; });
      try {
        const toolIds = Array.isArray(TOOLS) ? TOOLS.map(t => t.id) : [];
        const compIds = Object.keys(TOOL_COMPONENTS || {});
        if (!toolIds.length || toolIds.length !== compIds.length || toolIds.some(id => !Object.prototype.hasOwnProperty.call(TOOL_COMPONENTS, id))) {
          throw new Error('TOOLS and TOOL_COMPONENTS mismatch: ' + toolIds.join(',') + ' vs ' + compIds.join(','));
        }
        for (const id of toolIds) {
          const entry = TOOL_COMPONENTS[id];
          const fn = entry && entry.$$memo ? entry.type : entry;
          if (typeof fn !== 'function') throw new Error('Missing TOOL_COMPONENTS.' + id);
          walk(React.createElement(fn, {}));
        }
        walk(React.createElement(ConfigSidebar, { onClose: () => {}, activeTool: 'knowledge' }));
        // v24.0: also smoke-render non-empty clinical fixtures so populated render branches cannot ship broken.
        if (typeof CaseRenderer === 'function') {
          walk(React.createElement(CaseRenderer, {
            caseStudy: {
              title: 'Smoke Case', condition: 'Heart Failure', difficulty: 'exam',
              patient: { age: 65, sex: 'F', background: 'Admitted with dyspnea.' },
              stages: [{
                stageNumber: 1, title: 'Arrival', narrative: 'SpO2 89%.',
                data: [{ label: 'SpO2', value: '89%', supportType: 'direct', factIds: ['fact-1'] }],
                questions: [
                  { type: 'Bowtie', stem: 'Complete bowtie', options: [{ label: 'A1', group: 'actions', text: 'O2' }, { label: 'C1', group: 'condition', text: 'HF' }, { label: 'P1', group: 'parameters', text: 'SpO2' }], correctAnswers: ['A1', 'C1', 'P1'], rationales: [{ option: 'A1', text: 'O2 helps.', factIds: ['fact-1'] }] },
                  { type: 'Matrix', stem: 'Matrix', matrix: { mode: 'single', columns: [{ id: 'c1', label: 'Indicated' }], rows: [{ id: 'r1', text: 'Furosemide' }] }, correctAnswers: ['r1:c1'], rationales: [] },
                  { type: 'Cloze', stem: 'Expect {{D1}}.', options: [{ label: 'A', group: 'D1', text: 'crackles' }], correctAnswers: ['A'], rationales: [] },
                  { type: 'Trend', stem: 'Trend', trendTable: { timepoints: ['0800', '1000'], rows: [{ label: 'HR', values: ['90', '118'], factIds: ['fact-1'] }] }, options: [{ label: 'A', text: 'Notify' }], correctAnswers: ['A'], rationales: [] },
                ],
              }],
              debrief: { priorityProblem: 'Fluid overload', keyDecisions: ['Give O2'], notes: 'Monitor K+.' },
            },
          }));
        }
        if (typeof KbPointAuditBanner === 'function') {
          walk(React.createElement(KbPointAuditBanner, { pointAudit: { numberedPoints: [{ id: 'P1', text: 'Loop diuretic' }], uncoveredPoints: [], flaggedFacts: [], bleedSuspectPoints: [], countsByPoint: { P1: 2 }, maxCount: 2, medianCount: 2, bleedCutoff: 4 } }));
        }
        if (typeof KbTrapAuditBanner === 'function') {
          walk(React.createElement(KbTrapAuditBanner, { trapAudit: { gapCount: 0, coveredConditionCount: 1, conditionCount: 1, trapFactCount: 2, unpairedConditions: [], missingSlopeConditions: [], missingHoldMonitorConditions: [], missingNeverClickConditions: [] } }));
        }
      } finally {
        for (let i = saved.length - 1; i >= 0; i--) saved[i][0]._currentValue = saved[i][1];
      }
      const mustRender = ['App', 'ConfigSidebar', 'FactInspectorDrawer', ...Object.values(TOOL_COMPONENTS).map(e => (e && e.$$memo ? e.type : e).name)];
      for (const name of mustRender) {
        if (!rendered.has(name)) throw new Error('bootSmoke did not render component: ' + name);
      }
      window.__smokeRenderedCount = rendered.size;
    })();
  `, ctx, { filename: 'suite-render-smoke.js', timeout: 10000 });
  delete g.__rootElement;
}

function runHarness(suiteFile, babelFile) {
  const result = spawnSync(process.execPath, [path.join(REPO_ROOT, 'latte-tests.js'), suiteFile], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: { ...process.env, NSS_BABEL_STANDALONE: babelFile },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('latte-tests.js exited with ' + result.status);
}

function verifyDeterministicBuild() {
  const buildScript = path.join(REPO_ROOT, 'scripts', 'build.mjs');
  if (!fs.existsSync(buildScript)) return;
  const result = spawnSync(process.execPath, [buildScript, '--check'], { cwd: REPO_ROOT, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Deterministic build parity check failed (`node scripts/build.mjs --check`)');
}

function verifyZeroExternalCdns(source) {
  const externalTags = [...source.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)].map(m => m[1]);
  if (externalTags.length) {
    throw new Error('Unexpected external CDN script/stylesheet tag(s) in shipped HTML: ' + externalTags.join(', '));
  }
  const pwaIndexPath = path.join(REPO_ROOT, 'cloudflare-app', 'public', 'index.html');
  if (fs.existsSync(pwaIndexPath)) {
    const pwaHtml = fs.readFileSync(pwaIndexPath, 'utf8');
    const pwaExt = [...pwaHtml.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)].map(m => m[1]);
    if (pwaExt.length) throw new Error('Unexpected external CDN tag(s) in hosted PWA index.html: ' + pwaExt.join(', '));
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(pwaHtml) || /<style\b/i.test(pwaHtml)) {
      throw new Error('Hosted PWA index.html must contain zero inline <script> or <style> tags');
    }
  }
}

function main() {
  const argv = process.argv.slice(2);
  const cli = parseCliArgs(argv, { flags: ['setup-babel'], options: ['html', 'babel'] });
  const suiteFile = resolveSuiteFile({ rootDir: REPO_ROOT, explicit: cli.values.html || '' });
  const source = preflightSuite(suiteFile);
  const babel = loadBabel(cli);

  console.log('VERIFY ' + path.basename(suiteFile));
  console.log('PASS  one canonical suite HTML; LF-only; filename and release comment agree');
  verifyDeterministicBuild();
  verifyZeroExternalCdns(source);
  console.log('PASS  zero external runtime CDNs and zero @babel/standalone in shipped HTML and hosted PWA');
  const frozenCount = checkFrozenPrompts({ suiteFile });
  console.log('PASS  ' + frozenCount + ' frozen prompt constants match prompt-baseline.json');
  const documentedCount = checkPromptDoc({ suiteFile });
  console.log('PASS  Prompts.md contains live bytes for all ' + documentedCount + ' prompt constants');

  runHarness(suiteFile, babel.file);

  const appCode = extractAppScript(source);
  console.log('PASS  Pre-compiled #suite-app script extracted cleanly (zero runtime Babel)');
  const astCheck = astFreeVarCheck(source, babel.Babel);
  console.log('PASS  AST free-identifier check across ' + astCheck.blocksChecked + ' authored inline script blocks (0 undeclared references)');
  bootSmoke(appCode, source);
  console.log('PASS  V8 compiles vendor, boot, core, and pre-compiled app scripts, evaluates top level, and render-smokes App + all registered tool components');
  console.log('\nALL REPOSITORY GATES PASSED');
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error('\nVERIFY FAILED\n' + (error.stack || error.message || error));
    process.exit(1);
  }
}

module.exports = {
  BABEL_SHA256,
  PRIVATE_TOOL_ROOT,
  BROWSER_BABEL_OPTIONS,
  MAX_BABEL_SCRIPT_CHARS,
  verifyBabelIntegrity,
  loadBabel,
  extractAppScript,
  extractBabelScript,
  astFreeVarCheck,
  bootSmoke,
};
