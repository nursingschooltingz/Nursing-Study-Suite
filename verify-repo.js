#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const acorn = require('acorn');
const esbuild = require('esbuild');
const { checkFrozenPrompts } = require('./tools/check-prompts');
const { checkPromptDoc } = require('./tools/render-prompts');
const { findNameClashFiles, parseCliArgs, resolveSuiteFile, suiteVersionFromFilename } = require('./tools/repo-checks');

const REPO_ROOT = __dirname;
const MAX_BABEL_SCRIPT_CHARS = 500000;

// v24.0 (owner-approved): replace scratch OS-temp @babel/standalone with local deterministic esbuild JSX transform.
function transformJsx(code, { allowReturnOutsideFunction = false } = {}) {
  if (allowReturnOutsideFunction) {
    const wrapped = 'function __nss_jsx_wrap__() {\n' + String(code || '') + '\n}';
    const out = esbuild.transformSync(wrapped, { loader: 'jsx', jsx: 'transform', target: 'es2022', sourcefile: 'inline.jsx' }).code;
    const openIdx = out.indexOf('{');
    const closeIdx = out.lastIndexOf('}');
    if (openIdx < 0 || closeIdx <= openIdx) throw new Error('transformJsx wrapper strip failed');
    return out.slice(openIdx + 1, closeIdx);
  }
  return esbuild.transformSync(String(code || ''), { loader: 'jsx', jsx: 'transform', target: 'es2022', sourcefile: 'inline.jsx' }).code;
}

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

function _collectPatternNames(node, out) {
  if (!node) return;
  switch (node.type) {
    case 'Identifier': out.add(node.name); break;
    case 'AssignmentPattern': _collectPatternNames(node.left, out); break;
    case 'RestElement': _collectPatternNames(node.argument, out); break;
    case 'ArrayPattern':
      for (const el of node.elements) if (el) _collectPatternNames(el, out);
      break;
    case 'ObjectPattern':
      for (const prop of node.properties) {
        if (prop.type === 'RestElement') _collectPatternNames(prop.argument, out);
        else _collectPatternNames(prop.value, out);
      }
      break;
  }
}

function _collectHoistedVars(node, out, isProgram) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const x of node) _collectHoistedVars(x, out, isProgram); return; }
  if (node.type === 'FunctionDeclaration') {
    if (node.id) out.add(node.id.name);
    return;
  }
  if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
    if (isProgram && node.type === 'ClassDeclaration' && node.id) out.add(node.id.name);
    return;
  }
  if (node.type === 'VariableDeclaration') {
    if (node.kind === 'var' || isProgram) {
      for (const d of node.declarations) _collectPatternNames(d.id, out);
    }
    return;
  }
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
    const child = node[key];
    if (child && typeof child === 'object') {
      // Only direct Program body statements hoist let/const/class to top-level script bindings.
      _collectHoistedVars(child, out, isProgram && node.type === 'Program');
    }
  }
}

function _collectBlockLexical(stmts, out) {
  if (!Array.isArray(stmts)) return;
  for (const stmt of stmts) {
    if (!stmt) continue;
    if (stmt.type === 'VariableDeclaration' && stmt.kind !== 'var') {
      for (const d of stmt.declarations) _collectPatternNames(d.id, out);
    } else if ((stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') && stmt.id) {
      out.add(stmt.id.name);
    }
  }
}

// v21.10 + v24.0: statically walk every inline <script> block using local esbuild (for JSX) + acorn ESTree AST
// (zero scratch @babel/standalone install) to catch undeclared free identifiers across top-level, event handlers,
// useEffect hooks, and hoisted *WithEnv runners.
function astFreeVarCheck(source) {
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
    blocks.push({ isJsx: /text\/babel|id\s*=\s*["']suite-app["']/.test(attrs), startLine, code: m[2] });
  }

  const parsedBlocks = blocks.map(b => {
    const code = b.isJsx ? transformJsx(b.code) : b.code;
    const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
    const declared = new Set();
    _collectHoistedVars(ast, declared, true);
    return { ...b, code, ast, declared };
  });

  const allTopBindings = new Set(AST_KNOWN_GLOBALS);
  for (const b of parsedBlocks) for (const name of b.declared) allTopBindings.add(name);

  const undeclared = [];
  const declaredSoFar = new Set(AST_KNOWN_GLOBALS);

  for (const b of parsedBlocks) {
    const isBound = (name, scopes) => {
      for (let i = scopes.length - 1; i >= 0; i--) {
        if (scopes[i].has(name)) return true;
      }
      return false;
    };

    const checkRef = (idNode, scopes, inFunction, fnName) => {
      const name = idNode.name;
      if (isBound(name, scopes)) return;
      if (inFunction ? allTopBindings.has(name) : declaredSoFar.has(name)) return;
      const line = idNode.loc ? (b.startLine + idNode.loc.start.line - 1) : b.startLine;
      undeclared.push({ name, line, fn: fnName });
    };

    const visitPatternDefaults = (pat, scopes, inFunction, fnName) => {
      if (!pat) return;
      switch (pat.type) {
        case 'AssignmentPattern':
          visitPatternDefaults(pat.left, scopes, inFunction, fnName);
          visit(pat.right, scopes, inFunction, fnName);
          break;
        case 'RestElement':
          visitPatternDefaults(pat.argument, scopes, inFunction, fnName);
          break;
        case 'ArrayPattern':
          for (const el of pat.elements) if (el) visitPatternDefaults(el, scopes, inFunction, fnName);
          break;
        case 'ObjectPattern':
          for (const prop of pat.properties) {
            if (prop.type === 'RestElement') visitPatternDefaults(prop.argument, scopes, inFunction, fnName);
            else {
              if (prop.computed) visit(prop.key, scopes, inFunction, fnName);
              visitPatternDefaults(prop.value, scopes, inFunction, fnName);
            }
          }
          break;
      }
    };

    const visitAssignTarget = (lhs, scopes, inFunction, fnName) => {
      if (!lhs) return;
      switch (lhs.type) {
        case 'Identifier': checkRef(lhs, scopes, inFunction, fnName); break;
        case 'MemberExpression': visit(lhs, scopes, inFunction, fnName); break;
        case 'AssignmentPattern':
          visitAssignTarget(lhs.left, scopes, inFunction, fnName);
          visit(lhs.right, scopes, inFunction, fnName);
          break;
        case 'RestElement':
          visitAssignTarget(lhs.argument, scopes, inFunction, fnName);
          break;
        case 'ArrayPattern':
          for (const el of lhs.elements) if (el) visitAssignTarget(el, scopes, inFunction, fnName);
          break;
        case 'ObjectPattern':
          for (const prop of lhs.properties) {
            if (prop.type === 'RestElement') visitAssignTarget(prop.argument, scopes, inFunction, fnName);
            else {
              if (prop.computed) visit(prop.key, scopes, inFunction, fnName);
              visitAssignTarget(prop.value, scopes, inFunction, fnName);
            }
          }
          break;
        default: visit(lhs, scopes, inFunction, fnName);
      }
    };

    const visitFunction = (node, scopes, fnNameOverride) => {
      const fnScope = new Set();
      if (node.id && node.type === 'FunctionExpression') fnScope.add(node.id.name);
      for (const p of node.params) _collectPatternNames(p, fnScope);
      _collectHoistedVars(node.body, fnScope, false);
      if (node.body && node.body.type === 'BlockStatement') _collectBlockLexical(node.body.body, fnScope);
      const nextScopes = [...scopes, fnScope];
      const nextFn = fnNameOverride || (node.id ? node.id.name : '<fn>');
      for (const p of node.params) visitPatternDefaults(p, nextScopes, true, nextFn);
      if (node.body && node.body.type === 'BlockStatement') {
        for (const stmt of node.body.body) visit(stmt, nextScopes, true, nextFn);
      } else {
        visit(node.body, nextScopes, true, nextFn);
      }
    };

    const visit = (node, scopes, inFunction, fnName) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const x of node) visit(x, scopes, inFunction, fnName); return; }
      switch (node.type) {
        case 'Program': {
          const topScope = new Set(b.declared);
          for (const stmt of node.body) visit(stmt, [topScope], false, '<top>');
          return;
        }
        case 'Identifier':
          checkRef(node, scopes, inFunction, fnName);
          return;
        case 'Literal':
        case 'ThisExpression':
        case 'Super':
        case 'MetaProperty':
        case 'DebuggerStatement':
        case 'EmptyStatement':
        case 'PrivateIdentifier':
          return;
        case 'UnaryExpression':
          if (node.operator === 'typeof' && node.argument && node.argument.type === 'Identifier') return;
          visit(node.argument, scopes, inFunction, fnName);
          return;
        case 'MemberExpression':
          visit(node.object, scopes, inFunction, fnName);
          if (node.computed) visit(node.property, scopes, inFunction, fnName);
          return;
        case 'Property':
          if (node.computed) visit(node.key, scopes, inFunction, fnName);
          if (node.value && (node.value.type === 'FunctionExpression' || node.value.type === 'ArrowFunctionExpression')) {
            const kName = !node.computed && node.key && node.key.name ? node.key.name : '<fn>';
            visitFunction(node.value, scopes, kName);
          } else {
            visit(node.value, scopes, inFunction, fnName);
          }
          return;
        case 'MethodDefinition':
        case 'PropertyDefinition':
          if (node.computed) visit(node.key, scopes, inFunction, fnName);
          if (node.value) {
            if (node.value.type === 'FunctionExpression' || node.value.type === 'ArrowFunctionExpression') {
              const kName = !node.computed && node.key && node.key.name ? node.key.name : '<fn>';
              visitFunction(node.value, scopes, kName);
            } else {
              visit(node.value, scopes, inFunction, fnName);
            }
          }
          return;
        case 'StaticBlock': {
          const blkScope = new Set();
          _collectHoistedVars(node, blkScope, false);
          _collectBlockLexical(node.body, blkScope);
          for (const s of node.body) visit(s, [...scopes, blkScope], true, '<static>');
          return;
        }
        case 'VariableDeclaration':
          for (const d of node.declarations) {
            visitPatternDefaults(d.id, scopes, inFunction, fnName);
            if (d.init) {
              if ((d.init.type === 'FunctionExpression' || d.init.type === 'ArrowFunctionExpression') && d.id && d.id.type === 'Identifier') {
                visitFunction(d.init, scopes, d.id.name);
              } else {
                visit(d.init, scopes, inFunction, fnName);
              }
            }
          }
          return;
        case 'AssignmentExpression':
          visitAssignTarget(node.left, scopes, inFunction, fnName);
          visit(node.right, scopes, inFunction, fnName);
          return;
        case 'FunctionDeclaration':
        case 'FunctionExpression':
        case 'ArrowFunctionExpression':
          visitFunction(node, scopes, null);
          return;
        case 'ClassDeclaration':
        case 'ClassExpression': {
          if (node.superClass) visit(node.superClass, scopes, inFunction, fnName);
          const clsScope = new Set();
          if (node.id) clsScope.add(node.id.name);
          visit(node.body, [...scopes, clsScope], inFunction, fnName);
          return;
        }
        case 'BlockStatement': {
          const blkScope = new Set();
          _collectBlockLexical(node.body, blkScope);
          const next = [...scopes, blkScope];
          for (const stmt of node.body) visit(stmt, next, inFunction, fnName);
          return;
        }
        case 'SwitchStatement': {
          visit(node.discriminant, scopes, inFunction, fnName);
          const swScope = new Set();
          for (const c of node.cases) _collectBlockLexical(c.consequent, swScope);
          const next = [...scopes, swScope];
          for (const c of node.cases) {
            if (c.test) visit(c.test, next, inFunction, fnName);
            for (const s of c.consequent) visit(s, next, inFunction, fnName);
          }
          return;
        }
        case 'ForStatement': {
          const forScope = new Set();
          if (node.init && node.init.type === 'VariableDeclaration' && node.init.kind !== 'var') {
            for (const d of node.init.declarations) _collectPatternNames(d.id, forScope);
          }
          const next = [...scopes, forScope];
          visit(node.init, next, inFunction, fnName);
          visit(node.test, next, inFunction, fnName);
          visit(node.update, next, inFunction, fnName);
          visit(node.body, next, inFunction, fnName);
          return;
        }
        case 'ForInStatement':
        case 'ForOfStatement': {
          const forScope = new Set();
          if (node.left && node.left.type === 'VariableDeclaration' && node.left.kind !== 'var') {
            for (const d of node.left.declarations) _collectPatternNames(d.id, forScope);
          }
          const next = [...scopes, forScope];
          if (node.left && node.left.type === 'VariableDeclaration') {
            for (const d of node.left.declarations) visitPatternDefaults(d.id, next, inFunction, fnName);
          } else {
            visitAssignTarget(node.left, next, inFunction, fnName);
          }
          visit(node.right, next, inFunction, fnName);
          visit(node.body, next, inFunction, fnName);
          return;
        }
        case 'CatchClause': {
          const catchScope = new Set();
          if (node.param) _collectPatternNames(node.param, catchScope);
          if (node.body && node.body.type === 'BlockStatement') _collectBlockLexical(node.body.body, catchScope);
          const next = [...scopes, catchScope];
          if (node.param) visitPatternDefaults(node.param, next, inFunction, fnName);
          if (node.body && node.body.type === 'BlockStatement') {
            for (const s of node.body.body) visit(s, next, inFunction, fnName);
          } else {
            visit(node.body, next, inFunction, fnName);
          }
          return;
        }
        case 'LabeledStatement':
          visit(node.body, scopes, inFunction, fnName);
          return;
        case 'BreakStatement':
        case 'ContinueStatement':
          return;
        default:
          for (const key of Object.keys(node)) {
            if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
            const child = node[key];
            if (child && typeof child === 'object') visit(child, scopes, inFunction, fnName);
          }
      }
    };

    visit(b.ast, [], false, '<top>');
    for (const name of b.declared) declaredSoFar.add(name);
  }

  if (undeclared.length) {
    const summary = undeclared.slice(0, 12).map(u => `${u.name} (L${u.line} in ${u.fn})`).join(', ');
    throw new Error('AST free-identifier check found ' + undeclared.length + ' undeclared reference(s): ' + summary);
  }
  return { blocksChecked: blocks.length };
}

// v18.0 + v21.6 + v21.10 + v24.0: V8 compiles vendor, boot, core, and pre-compiled #suite-app scripts,
// evaluates the app top level once against inert stubs, and executes a first-render component smoke pass across App,
// ConfigSidebar, FactInspectorDrawer, all 9 TOOL_COMPONENTS, and populated clinical fixtures.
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
  const g = { React: R, ReactDOM: { createRoot: () => ({ render: el => { rootElement = el; } }) },
    document: { getElementById: () => ({}), addEventListener: noop, removeEventListener: noop, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }), body: { appendChild: noop, style: {} } },
    addEventListener: noop, removeEventListener: noop, stop: noop, localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    fetch: () => { throw new Error('no network in verify'); }, pdfjsLib: { GlobalWorkerOptions: {}, OPS: {}, getDocument: () => ({ promise: new Promise(noop), destroy: noop }) }, marked: { parse: x => x, use: noop },
    DOMPurify: { sanitize: x => x, addHook: noop, isSupported: true }, console, setTimeout: () => 0, clearTimeout: noop, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, ReadableStream, Response, URL, Blob, AbortController, DOMException,
    crypto: globalThis.crypto, indexedDB: { open: () => ({}) } };
  g.window = g;
  const ctx = vm.createContext(g);
  inline.forEach((body, i) => vm.runInContext(body, ctx, { filename: 'head-script-' + (i + 1) + '.js', timeout: 10000 }));
  vm.runInContext(code, ctx, { filename: 'suite-app.js', timeout: 10000 });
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

function runHarness(suiteFile) {
  const result = spawnSync(process.execPath, [path.join(REPO_ROOT, 'latte-tests.js'), suiteFile], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('latte-tests.js exited with ' + result.status);
}

function runWorkerTests() {
  const workerTestScript = path.join(REPO_ROOT, 'cloudflare-app', 'scripts', 'test-suite-worker.mjs');
  if (!fs.existsSync(workerTestScript)) return;
  const result = spawnSync(process.execPath, [workerTestScript], {
    cwd: path.join(REPO_ROOT, 'cloudflare-app'),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('test-suite-worker.mjs exited with ' + result.status);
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
  const cli = parseCliArgs(argv, { flags: [], options: ['html'] });
  const suiteFile = resolveSuiteFile({ rootDir: REPO_ROOT, explicit: cli.values.html || '' });
  const sourceClashes = findNameClashFiles(REPO_ROOT);
  if (sourceClashes.length) {
    throw new Error('Proton Drive Name clash file(s) found under source/tooling dirs (diff before removing): ' + sourceClashes.join(', '));
  }
  const source = preflightSuite(suiteFile);

  console.log('VERIFY ' + path.basename(suiteFile));
  console.log('PASS  one canonical suite HTML; LF-only; filename and release comment agree');
  verifyDeterministicBuild();
  verifyZeroExternalCdns(source);
  console.log('PASS  zero external runtime CDNs and zero @babel/standalone in shipped HTML and hosted PWA');
  const frozenCount = checkFrozenPrompts({ suiteFile });
  console.log('PASS  ' + frozenCount + ' frozen prompt constants match prompt-baseline.json');
  const documentedCount = checkPromptDoc({ suiteFile });
  console.log('PASS  Prompts.md contains live bytes for all ' + documentedCount + ' prompt constants');

  runHarness(suiteFile);
  runWorkerTests();

  const appCode = extractAppScript(source);
  console.log('PASS  Pre-compiled #suite-app script extracted cleanly (zero runtime Babel)');
  const astCheck = astFreeVarCheck(source);
  console.log('PASS  AST free-identifier check (acorn + esbuild) across ' + astCheck.blocksChecked + ' authored inline script blocks (0 undeclared references)');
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
  MAX_BABEL_SCRIPT_CHARS,
  transformJsx,
  extractAppScript,
  extractBabelScript,
  astFreeVarCheck,
  bootSmoke,
};
