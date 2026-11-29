#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SUITE_FILE_RE = /^(?:LATTE-Study-Suite|Nursing-Study-Suite).*\.html$/i;
const NAME_CLASH_RE = /name\s+clash/i;

const FROZEN_PROMPTS = Object.freeze([
  'KB_EXTRACTION_PROMPT',
  'KB_VERIFY_PROMPT',
  'ANKI_MASTER_PROMPT',
  'NCLEX_INLINE_PROMPT',
  'NCLEX_SPLIT_PROMPT',
  'NCLEX_AI_PAIR_PROMPT',
  'NCLEX_GEN_PROMPT',
  'NCLEX_DISTRACTOR_RULES',
  'NCLEX_ANCHOR_RULES',
  'NCLEX_RATIONALE_RULES',
  'NCLEX_COMPLETENESS_RULES',
  'GIZMO_DEFAULT_IMPORT_PROMPT',
  'GIZMO_CONVERT_PROMPT',
]);

const DOCUMENTED_PROMPTS = Object.freeze([
  ...FROZEN_PROMPTS,
  'CARD_TRANSCRIBE_PROMPT',
  'I2A_TRANSCRIBE_PROMPT',
  'I2A_ANSWER_PROMPT',
  // v18.1: the shared priority order sent to the NCLEX Generator and the case prompt (not frozen).
  'PRIORITY_ORDER_RULES',
  // v19.0: the Point-ID source and anchor rules appended by kbBuildFocusBlock (not frozen).
  'KB_SOURCE_ANCHOR_RULES',
  // v20.0: the concept-curriculum LATTE + P rules appended by kbBuildFocusBlock (not frozen).
  'KB_CONCEPT_CURRICULUM_RULES',
  // v20.0: the HESI/ATI/NGN Exam Trap mapping rules appended by kbBuildFocusBlock (not frozen).
  'KB_EXAM_TRAP_RULES',
  // v21.0: the P-LATE RN vs. NP Mechanism Bridge tagging rules appended by kbBuildFocusBlock (not frozen).
  'KB_PLATE_BRIDGE_RULES',
  // v21.0: the P-LATE 4-Pillar distractor & Slope Red Flag runtime directives for NCLEX and Case Studies (not frozen).
  'NCLEX_PLATE_TRAP_RULES',
  'CASE_SLOPE_SYNC_RULES',
  // v21.7: the NGN item-format rules (Bowtie, Matrix, Cloze, Trend) injected by caseBuildPrompt when NGN types are enabled (not frozen).
  'CASE_NGN_TYPE_RULES',
  // v21.9: the conservative-retention Nursing Course Analyzer curriculum prompt for 01 · Course Analyzer (not frozen).
  'COURSE_ANALYZER_PROMPT',
]);

function listSuiteFiles(rootDir = process.cwd()) {
  return fs.readdirSync(rootDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && SUITE_FILE_RE.test(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function resolveSuiteFile({ rootDir = process.cwd(), explicit = '' } = {}) {
  const root = path.resolve(rootDir);
  if (explicit) {
    const full = path.resolve(root, explicit);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error('Suite HTML does not exist: ' + full);
    }
    if (!SUITE_FILE_RE.test(path.basename(full))) {
      throw new Error('Not a Nursing Study Suite HTML filename: ' + path.basename(full));
    }
    if (NAME_CLASH_RE.test(path.basename(full))) {
      throw new Error('Refusing Proton Drive Name clash file: ' + path.basename(full));
    }
    if (path.dirname(full) === root && fs.existsSync(root)) {
      const clashes = listSuiteFiles(root).filter(name => NAME_CLASH_RE.test(name));
      if (clashes.length) {
        throw new Error('Proton Drive Name clash file(s) require manual diffing: ' + clashes.join(', '));
      }
    }
    return full;
  }

  const candidates = listSuiteFiles(root);
  const clashes = candidates.filter(name => NAME_CLASH_RE.test(name));
  if (clashes.length) {
    throw new Error('Proton Drive Name clash file(s) require manual diffing: ' + clashes.join(', '));
  }
  if (candidates.length !== 1) {
    const detail = candidates.length ? candidates.join(', ') : 'none found';
    throw new Error('Expected exactly one suite HTML; found ' + candidates.length + ': ' + detail +
      '. Pass an explicit file only after resolving which copy is canonical.');
  }
  return path.join(root, candidates[0]);
}

// v24.0: detect Proton Drive Name clash files across source, build, tooling, and Worker directories (not just root HTML).
const NAME_CLASH_SCAN_DIRS = Object.freeze(['src', 'scripts', 'tools', 'cloudflare-app']);
function findNameClashFiles(rootDir = process.cwd(), dirs = NAME_CLASH_SCAN_DIRS) {
  const root = path.resolve(rootDir);
  const found = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.wrangler' || entry.name === '.vault_build') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && NAME_CLASH_RE.test(entry.name)) found.push(path.relative(root, full).replace(/\\/g, '/'));
    }
  };
  for (const rel of dirs) walk(path.join(root, rel));
  return found.sort((a, b) => a.localeCompare(b));
}

function countExact(haystack, needle) {
  if (!needle) throw new Error('countExact requires a non-empty needle');
  let count = 0;
  let from = 0;
  while (true) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count++;
    from = at + needle.length;
  }
}

function extractPromptLiteral(source, name) {
  const anchor = 'const ' + name + '=';
  const occurrences = countExact(source, anchor);
  if (occurrences !== 1) {
    throw new Error(anchor + ' expected exactly once; found ' + occurrences);
  }
  const declarationStart = source.indexOf(anchor);
  const literalStart = source.indexOf('`', declarationStart + anchor.length);
  if (literalStart < 0 || source.slice(declarationStart + anchor.length, literalStart).trim()) {
    throw new Error(name + ' is no longer a direct template-literal constant');
  }

  let i = literalStart + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === '`') {
      const semicolonEnd = source[i + 1] === ';' ? i + 2 : i + 1;
      const body = source.slice(literalStart + 1, i);
      if (DOCUMENTED_PROMPTS.includes(name) && !body.trim()) {
        throw new Error('Empty documented prompt body: ' + name);
      }
      return {
        name,
        body,
        declaration: source.slice(declarationStart, semicolonEnd),
      };
    }
    i++;
  }
  throw new Error('Unterminated template literal: ' + name);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function suiteVersionFromFilename(file) {
  const match = path.basename(file).match(/\bv(\d+\.\d+)\b/i);
  if (!match) throw new Error('Suite filename has no vNN.N version: ' + path.basename(file));
  return match[1];
}

// v21.10 (Phase 6 L2): canonical span extractor shared across tests and tools, failing loudly on missing or ambiguous anchors.
function extractSpan(source, startAnchor, endAnchor, { uniqueStart = true, inclusive = false, fromAnchor = '' } = {}) {
  let base = 0;
  if (fromAnchor) {
    base = source.indexOf(fromAnchor);
    if (base < 0) throw new Error('From-anchor missing: ' + fromAnchor);
  }
  const start = source.indexOf(startAnchor, base);
  if (start < 0) throw new Error('Start anchor missing: ' + startAnchor);
  if (uniqueStart && source.indexOf(startAnchor, start + 1) >= 0) {
    throw new Error('Ambiguous start anchor: ' + startAnchor);
  }
  const end = source.indexOf(endAnchor, start + startAnchor.length);
  if (end < 0) throw new Error('End anchor missing: ' + endAnchor + ' after ' + startAnchor);
  return source.slice(start, inclusive ? end + endAnchor.length : end);
}

// Explicit diagnostics for the harness's live contraindication regex extraction.
function extractAnchoredRegex(source, anchor, startMarker, endMarker, flags = '') {
  const at = source.indexOf(anchor);
  if (at < 0) throw new Error('Regex anchor missing: ' + anchor);
  const end = source.indexOf('\n', at);
  const line = source.slice(source.lastIndexOf('\n', at) + 1, end < 0 ? source.length : end);
  const start = line.indexOf(startMarker);
  if (start < 0) throw new Error('Regex start marker missing after anchor: ' + anchor);
  const stop = line.indexOf(endMarker, start + startMarker.length);
  if (stop < 0) throw new Error('Regex end marker missing after anchor: ' + anchor);
  const body = line.slice(start + startMarker.length, stop);
  if (!body) throw new Error('Empty regex body after anchor: ' + anchor);
  return new RegExp(body, flags);
}

// v17.13: the measurement tools send plain generateContent requests, so they follow the same per-model rule as the
// app's geminiOutputCap.
// v18.2: Argon's cap is 65,536 like every other model's; the 32,768 limit v17.13 assumed was refuted by a live call.
// The per-model branch stays so a model with a lower limit is a one-number change, as in the app.
// v24.0 (owner-approved): match the app's 131,072 (128K) Gemini 4 long-decode ceiling.
const MEASUREMENT_OUTPUT_CAP = 131072, MEASUREMENT_NEON_CAP = 131072, MEASUREMENT_ARGON_CAP = 131072;
function measurementOutputCap(model) {
  const m = String(model || '');
  return /neon/i.test(m) ? MEASUREMENT_NEON_CAP : /argon/i.test(m) ? MEASUREMENT_ARGON_CAP : MEASUREMENT_OUTPUT_CAP;
}

// Manual measurement tools share strict parsing; importing this module does no I/O.
// Bounds keep typo-driven work lists and timer delays finite and reviewable.
function parseMeasurementArgs(argv, kind) {
  if (!['davis', 'neia'].includes(kind)) throw new Error('Unknown measurement tool: ' + kind);
  const davis = kind === 'davis';
  const config = { runs: davis ? 2 : 3, model: davis ? 'gemini-4-hydrogen' : 'gemini-4-neon',
    level: davis ? 'low' : 'high', width: davis ? 1 : 3, retryms: 20000, rpm: davis ? 15 : 0,
    out: davis ? 'davis-transcribe-report.json' : 'neia-retest-report.json',
    suite: '', only: [], images: [], dryRun: false, live: false, appProfile: false, help: false };
  const names = new Set(['runs', 'model', 'level', 'out', 'retryms', 'rpm', davis ? 'app' : 'html',
    ...(davis ? [] : ['width', 'only'])]);
  const flags = { '--dry-run': 'dryRun', '--live': 'live', '--app-profile': 'appProfile', '--help': 'help' };
  const seen = new Set();
  let positionalOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (!positionalOnly && value === '--') { positionalOnly = true; continue; }
    if (!positionalOnly && value.startsWith('-')) {
      if (seen.has(value)) throw new Error('Duplicate option: ' + value);
      seen.add(value);
      if (flags[value]) { config[flags[value]] = true; continue; }
      const name = value.slice(2);
      if (!value.startsWith('--') || !names.has(name)) throw new Error('Unknown option: ' + value);
      const next = argv[++i];
      if (next === undefined || !next.trim() || next.startsWith('--')) throw new Error('Missing value for ' + value);
      if (name === 'app' || name === 'html') config.suite = next;
      else if (name === 'only') config.only = next.split(',').map(s => s.trim()).filter(Boolean);
      else config[name] = next;
    } else {
      if (!davis || !/\.(jpe?g|png|webp|heic|heif)$/i.test(value)) throw new Error('Unexpected input: ' + value);
      config.images.push(value);
    }
  }
  const number = (name, min, max, integer) => {
    const n = Number(config[name]);
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
      throw new Error('--' + name + ' must be ' + (integer ? 'an integer' : 'finite') + ' from ' + min + ' to ' + max);
    }
    config[name] = n;
  };
  number('runs', 2, 100, true);
  number('width', 1, 100, true);
  number('retryms', 0, 600000, true);
  number('rpm', 0, 60000, false);
  if (!['low', 'medium', 'high', 'xhigh'].includes(config.level)) throw new Error('--level must be low, medium, high, or xhigh');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(config.model)) throw new Error('Invalid model ID');
  if (config.level === 'xhigh' && /argon/i.test(config.model)) throw new Error('Argon does not accept --level xhigh; use low, medium, or high');
  if (config.level === 'xhigh' && /carbon/i.test(config.model)) throw new Error('Carbon does not accept --level xhigh; use low, medium, or high');
  if (config.level === 'xhigh' && !/(?:hydrogen|neon)/i.test(config.model)) config.level = 'high';
  if (config.dryRun && config.live) throw new Error('Choose --dry-run or --live, not both');
  if (config.appProfile && (seen.has('--model') || seen.has('--level'))) throw new Error('--app-profile cannot be combined with --model or --level');
  if (davis && !config.images.length && !config.help) throw new Error('Pass at least one image path');
  if (seen.has('--only') && !config.only.length) throw new Error('--only requires at least one item ID');
  if (config.out) {
    // v21.10 (Phase 2): resolve nearest existing parent symlink, preserve POSIX case sensitivity, and block overwrites of tracked repo subdirectories, dotfiles, LICENSE, source files, and protected JSON fixtures/manifests.
    const resolveForCompare = target => {
      const abs = path.resolve(target);
      const parts = [];
      let cur = abs;
      while (!fs.existsSync(cur)) {
        const parent = path.dirname(cur);
        if (parent === cur) break;
        parts.unshift(path.basename(cur));
        cur = parent;
      }
      let base = cur;
      try { base = fs.realpathSync(cur); } catch {}
      const real = parts.length ? path.join(base, ...parts) : base;
      return (process.platform === 'win32' || process.platform === 'darwin') ? real.toLowerCase() : real;
    };
    const outResolved = resolveForCompare(config.out);
    const collidesWithInput = config.images.some(img => resolveForCompare(img) === outResolved) ||
      (config.suite && resolveForCompare(config.suite) === outResolved);
    const repoRoot = resolveForCompare(path.resolve(__dirname, '..'));
    const relFromRepo = outResolved === repoRoot
      ? ''
      : (outResolved.startsWith(repoRoot + path.sep) ? outResolved.slice(repoRoot.length + 1) : '');
    const topDir = relFromRepo ? relFromRepo.split(path.sep)[0].toLowerCase() : '';
    const baseName = path.basename(config.out);
    const isProtectedFile =
      ['tools', 'docs', '.git', 'src', 'scripts', 'cloudflare-app'].includes(topDir) ||
      /^\./.test(baseName) ||
      /^license(?:\.[^.]*)?$/i.test(baseName) ||
      /\.(?:html?|m?js|cjs|md)$/i.test(baseName) ||
      /^(?:neia-fixture|prompt-baseline|package|package-lock|tsconfig)\.json$/i.test(baseName);
    if (collidesWithInput || isProtectedFile) {
      throw new Error('--out cannot overwrite an input or repository source file');
    }
  }
  return config;
}

function resolveMeasurementProfile(config, source, tool) {
  if (!config.appProfile) return { model: config.model, level: config.level, profile: 'CLI baseline (explicit overrides allowed)' };
  if (!['cardTranscribe', 'itemAudit'].includes(tool)) throw new Error('Unknown app profile: ' + tool);
  const profiles = source.match(/const TOOL_PROFILE_DEFAULTS=\{([\s\S]*?)\n\};/);
  if (!profiles) throw new Error('App profile registry anchor missing');
  const row = profiles[1].match(new RegExp('\\b' + tool + ":\\{m:'(hydrogen|neon|argon)',lv:'([^']+)'\\}"));
  if (!row) throw new Error('App profile row missing: ' + tool);
  const family = row[1];
  // v17.3: the shipped defaults live in MODEL_SETTINGS_DEFAULTS; the App hydrates its state from saved settings.
  const model = source.match(new RegExp("const MODEL_SETTINGS_DEFAULTS=Object\\.freeze\\(\\{[^}]*\\b" + family + "Model:'([^']+)'"));
  if (!model) throw new Error('App model default anchor missing: ' + family);
  return { model: model[1], level: row[2], family, profile: 'shipped-default:' + tool,
    profileCaveat: 'Shipped defaults only; saved browser profile overrides are not read.' };
}

function measurementPlan(config, count, profile) {
  if (!Number.isInteger(count) || count < 1) throw new Error('No measurement inputs selected');
  return { ...profile, runs: config.runs, logicalOperations: count * config.runs,
    maximumAttempts: count * config.runs * 4, maxAttemptsPerOperation: 4,
    retryPolicy: 'At most 3 retries after HTTP 429 or 5xx; other failures stop that operation.',
    width: config.width, rpm: config.rpm, retryms: config.retryms, maxOutputTokens: measurementOutputCap(profile && profile.model),
    caveat: 'These are planned operations and an attempt ceiling, not exact HTTP calls or a price estimate.' };
}

function createMeasurementPacer(rpm, { now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let lastStart = null;
  return async function pace() {
    if (!rpm) return;
    const current = now();
    const wait = lastStart === null ? 0 : Math.max(0, lastStart + 60000 / rpm - current);
    lastStart = current + wait;
    if (wait > 0) await sleep(wait);
  };
}

function parseCliArgs(argv, { flags = [], options = [] } = {}) {
  const flagSet = new Set(flags);
  const optSet = new Set(options);
  const values = {};
  const seenFlags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      throw new Error('Unexpected positional argument: ' + arg);
    }
    const name = arg.slice(2);
    if (flagSet.has(name)) {
      if (seenFlags.has(name)) throw new Error('Duplicate option: --' + name);
      seenFlags.add(name);
      continue;
    }
    if (optSet.has(name)) {
      if (Object.prototype.hasOwnProperty.call(values, name)) throw new Error('Duplicate option: --' + name);
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) throw new Error('Missing value for --' + name);
      values[name] = val;
      i++;
      continue;
    }
    throw new Error('Unknown option: ' + arg);
  }
  return { flags: seenFlags, values };
}

const MEASUREMENT_SAFETY_SETTINGS = Object.freeze([
  'HARM_CATEGORY_HARASSMENT',
  'HARM_CATEGORY_HATE_SPEECH',
  'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT',
].map(category => Object.freeze({ category, threshold: 'BLOCK_NONE' })));

function redactSecrets(text, apiKey) {
  let out = String(text == null ? '' : text);
  const k = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (k.length >= 8) {
    out = out.split(k).join('[REDACTED]');
    const enc = encodeURIComponent(k);
    if (enc !== k) out = out.split(enc).join('[REDACTED]');
  }
  // v21.10 (Phase 2): replace \b with explicit ASCII boundaries so '_' prefixes (api_key_AIza...) and trailing '-' keys never escape redaction.
  return out.replace(/(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{20,60}(?![A-Za-z0-9_-])/g, '[REDACTED_GEMINI_KEY]');
}

function cliRetryDelayMs(errBody, headers, baseMs, attempt, rand = Math.random) {
  const jitter = baseMs > 0 ? Math.floor(rand() * Math.min(1000, baseMs)) : 0;
  const exp = baseMs * Math.pow(2, attempt) + jitter;
  let serverMs = 0;
  const details = errBody && errBody.error && Array.isArray(errBody.error.details) ? errBody.error.details : [];
  for (const d of details) {
    if (d && typeof d.retryDelay === 'string' && /^\d+(?:\.\d{1,9})?s$/.test(d.retryDelay)) {
      serverMs = Math.max(serverMs, Math.ceil(Number(d.retryDelay.slice(0, -1)) * 1000));
    }
  }
  try {
    const raw = headers && typeof headers.get === 'function'
      ? headers.get('retry-after')
      : (headers && (headers['retry-after'] ?? headers['Retry-After']));
    const val = String(raw ?? '').trim();
    if (/^\d+(?:\.\d+)?$/.test(val)) serverMs = Math.max(serverMs, Math.ceil(Number(val) * 1000));
    else if (val) {
      const when = Date.parse(val);
      if (Number.isFinite(when)) serverMs = Math.max(serverMs, Math.max(0, when - Date.now()));
    }
  } catch {}
  return Math.min(600000, Math.max(exp, Number.isFinite(serverMs) ? serverMs : 0));
}

// v21.10 (Phase 5 M17): atomic report write with explicit POSIX 0o600 permission tightening (temp file + chmod + rename) so existing files cannot retain looser permissions or corrupt on crash.
function writePrivateReport(outPath, content, writeFileFn) {
  if (typeof writeFileFn === 'function' && writeFileFn !== fs.writeFileSync) {
    writeFileFn(outPath, content, { encoding: 'utf8', mode: 0o600 });
    return;
  }
  const dir = path.dirname(path.resolve(outPath));
  const tmp = path.join(dir, '.' + path.basename(outPath) + '.tmp.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8));
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    if (process.platform !== 'win32') {
      try { fs.chmodSync(tmp, 0o600); } catch {}
    }
    fs.renameSync(tmp, outPath);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

module.exports = {
  MEASUREMENT_SAFETY_SETTINGS,
  measurementOutputCap,
  redactSecrets,
  cliRetryDelayMs,
  writePrivateReport,
  DOCUMENTED_PROMPTS,
  FROZEN_PROMPTS,
  NAME_CLASH_RE,
  SUITE_FILE_RE,
  countExact,
  createMeasurementPacer,
  extractAnchoredRegex,
  extractPromptLiteral,
  extractSpan,
  findNameClashFiles,
  listSuiteFiles,
  resolveSuiteFile,
  measurementPlan,
  parseCliArgs,
  parseMeasurementArgs,
  resolveMeasurementProfile,
  sha256,
  suiteVersionFromFilename,
};
