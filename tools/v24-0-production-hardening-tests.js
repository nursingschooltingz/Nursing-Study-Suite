'use strict';

// v24.0 production hardening regression suite (P0–P2 fixes across transport, extraction,
// runners, NCLEX Pro vault sync, FSRS-7 dual-trace parity, UI resilience, and offline CLI tooling).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { webcrypto } = require('crypto');
const { extractSpan, parseMeasurementArgs } = require('./repo-checks');
const { inspectPdfTocBuffer } = require('./pdf-toc-slice');

module.exports = async function runV240ProductionHardeningTests(S, t) {
  const span = (a, b) => extractSpan(S, a, b);

  // Extract live transport, KB, audit, Gizmo, CourseAnalyzer, NCLEX, and NCLEX Pro sync helpers
  const transportCode =
    span('const MODEL_SETTINGS_KEY=', 'const ConfigCtx=createContext();') + '\n' +
    span('const SAFETY_SETTINGS=[', '// PDF text extraction (shared)');
  const kbCode =
    span('function kbSlug(', '// ── Durable Knowledge Base persistence') + '\n' +
    span('const KB_ENTITY_KINDS=', '// ── KB source chunking');
  const auditCode = span('function itemAuditIsAnswerAccuracy(', 'function isQuotaError(');
  const gizmoCode = span('const GIZMO_DEFAULT_PAGES_PER_CHUNK=', '/* ── END GIZMO');
  const caCode =
    span('function parseAndNumberPoints(', '// 2. Formatted string to inject') + '\n' +
    span('/* ── COURSE ANALYZER PURE HELPERS (v21.9) ── */', '/* ── END COURSE ANALYZER PURE HELPERS ── */');
  const syncCode =
    span('function genLedgerKbKey(', '/* ── END NCLEX PRO & LEDGER CORE ── */') + '\n' +
    span('function ngSplitNumbered(', '// v15.17: immutable arrays retain') + '\n' +
    span('function ngAnswerLabels(', '\nfunction ngWorksheetQuestionIssues(') + '\n' +
    span('const NCLEX_PRO_DEFAULT_URL=', '</script>\n<script id="suite-app">');

  const buildTransport = (fetchFn, sessionStore = null) => new Function(
    'fetch', 'sessionStorage', 'AbortController', 'DOMException', 'TextDecoder', 'setTimeout', 'clearTimeout',
    transportCode + '\nreturn {geminiIsCarbon,geminiGenerationConfig,geminiSSEParser,geminiRequest,redactApiSecrets};'
  )(fetchFn, sessionStore, AbortController, DOMException, TextDecoder, (fn) => setTimeout(fn, 0), clearTimeout);

  const KB = new Function(kbCode + '\nreturn {mergeLatteParts,kbFactView,kbCollectScopeCatalog};')();
  const AUD = new Function(auditCode + '\nreturn {itemParseAuditVerdict};')();
  const GIZ = new Function(gizmoCode + '\nreturn {gizmoParseAnkiInput};')();
  const CA = new Function(
    'getExt', 'cardFileId', 'kbSourceUnits', 'destroyPdfDoc', 'callGemini', 'geminiHaltsBatch', 'extractJSON', 'redactApiSecrets',
    caCode + '\nreturn {caSegmentMaterials};'
  )(n => String(n || '').split('.').pop().toLowerCase(), f => f.name, async () => [], () => {}, async () => '{}', () => false, JSON.parse, s => s);

  const buildSync = (fetchFn) => new Function(
    'crypto', 'fetch', 'Blob', 'Response', 'DecompressionStream', 'CompressionStream', 'TextEncoder', 'TextDecoder', 'btoa', 'atob', 'kbFactView', 'kbDigest', 'kbCollectScopeCatalog', 'URL', 'localStorage', 'nclexSplitStemOptions',
    syncCode + '\nreturn {nclexProCompactCaseClinicalData,nclexProConvertAnkiDeck,nclexProAnalyzeWeakTagPrescription,nclexProNormalizeTombstoneMap,nclexProBoundedGunzipText,nclexProFsrsRetrievability,nclexProVaultSession,nclexProClearVaultKeyCache,nclexProSyncToCloud,ngOrderingAnswers,ngWorksheetExportJson,nclexProConvertExtractedQuestions};'
  )(
    webcrypto, fetchFn || (async () => ({ ok: false, status: 404, json: async () => ({}) })),
    Blob, Response, DecompressionStream, CompressionStream, TextEncoder, TextDecoder,
    str => Buffer.from(str, 'binary').toString('base64'),
    b64 => Buffer.from(b64, 'base64').toString('binary'),
    KB.kbFactView,
    s => 'dig-' + String(s || '').length,
    KB.kbCollectScopeCatalog,
    URL,
    { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    (qStr) => {
      const lines = String(qStr || '').split(/\r?\n/);
      const opts = [];
      const stemLines = [];
      for (const ln of lines) {
        const m = ln.match(/^\s*([A-H]|[1-8])[.)]\s+(.+)$/i);
        if (m) opts.push({ label: m[1].toUpperCase(), text: m[2].trim() });
        else if (!opts.length) stemLines.push(ln);
      }
      return { stem: stemLines.join('\n').trim(), options: opts };
    }
  );

  const SYNC = buildSync();

  // 1. Carbon thinking guards + O(N) SSE parser
  {
    const T = buildTransport(async () => ({ ok: true, status: 200 }));
    let carbonXhighBlocked = false, carbonMissingBlocked = false;
    try { T.geminiGenerationConfig('gemini-4-carbon', { thinkingConfig: { thinkingLevel: 'xhigh' } }); } catch { carbonXhighBlocked = true; }
    try { T.geminiGenerationConfig('gemini-4-carbon', {}); } catch { carbonMissingBlocked = true; }
    const carbonOk = T.geminiGenerationConfig('gemini-4-carbon', { thinkingConfig: { thinkingLevel: 'high' } });
    const frames = [];
    const sse = T.geminiSSEParser(raw => frames.push(JSON.parse(raw)));
    sse.feed('data: {"a":1}\n\ndata: {"b":2}\r\n\r\ndata: {"c":');
    sse.feed('3}\n\n', true);
    t('v24.0 (Transport — Carbon guards & O(N) SSE parser): blocks Carbon xhigh/missing thinkingLevel, allows Carbon high, and parses split CRLF/LF SSE frames cleanly',
      T.geminiIsCarbon('gemini-4-carbon') === true &&
      T.geminiIsCarbon('gemini-4-hydrogen') === false &&
      carbonXhighBlocked && carbonMissingBlocked &&
      carbonOk.thinkingConfig.thinkingLevel === 'high' &&
      frames.length === 3 && frames[0].a === 1 && frames[1].b === 2 && frames[2].c === 3);
  }

  // 2. Continuation per-hop retry preserving committedText/committedUsage + per-(key,model) store:false cache
  {
    let calls = 0;
    const seenStoreFlags = [];
    const T = buildTransport(async (_url, init) => {
      calls++;
      const body = JSON.parse(init.body);
      seenStoreFlags.push({ key: init.headers['x-goog-api-key'], store: body.store });
      if (calls === 1) {
        // Free key rejects store:false with 400
        return { ok: false, status: 400, headers: { get: () => 'application/json' }, async json() { return { error: { message: 'Unknown name "store"' } }; } };
      }
      if (calls === 2) {
        // Retry without store returns CONTINUATION hop
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, async json() { return { candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-1', content: { parts: [{ text: 'Part1-' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } }; } };
      }
      if (calls === 3) {
        // Transient 503 on continuation hop 1
        return { ok: false, status: 503, headers: { get: () => 'application/json' }, async json() { return { error: { message: 'Overloaded' } }; } };
      }
      if (calls === 4) {
        // Continuation hop 1 retry succeeds — must NOT duplicate Part1-
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, async json() { return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Part2' }] } }], usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 4, totalTokenCount: 6 } }; } };
      }
      // Call 5 with a DIFFERENT paid API key must still attempt store:false!
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, async json() { return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'PaidOK' }] } }] }; } };
    });
    let metaOut = null;
    const text1 = await T.geminiRequest('AIzaFreeKey1111111111111', 'gemini-4-hydrogen', { contents: [{ parts: [{ text: 'go' }] }], generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }, { retries: 2, onMeta: m => { metaOut = m; } });
    const text2 = await T.geminiRequest('AIzaPaidKey2222222222222', 'gemini-4-hydrogen', { contents: [{ parts: [{ text: 'go' }] }], generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }, { retries: 1 });
    t('v24.0 (Transport — continuation per-hop retry & per-key store:false): preserves committedText/usage across transient 503 on continuation hop and re-enables store:false when API key changes',
      text1 === 'Part1-Part2' &&
      metaOut && metaOut.usage && metaOut.usage.candidatesTokenCount === 9 &&
      text2 === 'PaidOK' &&
      seenStoreFlags[0].store === false &&
      seenStoreFlags[1].store === undefined &&
      seenStoreFlags[4].key === 'AIzaPaidKey2222222222222' &&
      seenStoreFlags[4].store === false);
  }

  // 3. mergeLatteParts safetyCritical Bridge Tier-1 floor + kbFactView WeakMap witness invalidation
  {
    const kb = KB.mergeLatteParts([{
      source: { filename: 'lehne.pdf', roles: ['pharm-bridge'] },
      conditions: [{
        name: 'Heart Failure', aliases: [],
        facts: [
          { text: 'Hold digoxin if K+ < 3.5 mEq/L.', latteBucket: 'Treat', tier: 1, safetyCritical: true, clinicalLayer: 'bridge' },
          { text: 'RAAS neurohormonal remodeling pathway.', latteBucket: 'Patho', tier: 1, safetyCritical: false, clinicalLayer: 'bridge' },
        ],
      }],
    }], 'NUR', 'Exam', null, { capBridgeTier: true });
    const fSafe = kb.conditions[0].facts.find(f => /digoxin/i.test(f.text));
    const fMech = kb.conditions[0].facts.find(f => /RAAS/i.test(f.text));
    const v1 = KB.kbFactView(kb);
    const v2 = KB.kbFactView(kb);
    kb.conditions[0].facts.push({ id: 'fact-99', text: 'New fact.', latteBucket: 'Look', tier: 1 });
    const v3 = KB.kbFactView(kb);
    t('v24.0 (KB — safetyCritical Bridge floor & kbFactView WeakMap witness): preserves Tier 1 on safetyCritical Bridge facts while capping non-safety Bridge to Tier 2, and caches/invalidates kbFactView accurately',
      fSafe && fSafe.tier === 1 &&
      fMech && fMech.tier === 2 &&
      v1 === v2 &&
      v3 !== v1 && v3.conditions[0].facts.length === 3);
  }

  // 4. itemParseAuditVerdict partial Markdown wrappers + gizmoParseAnkiInput headerless CSV + ngOrderingAnswers + caSegmentMaterials oversized .txt
  {
    const vBoldFail = AUD.itemParseAuditVerdict('**FAIL** — Plausibility — distractor C is implausible.');
    const vCodePass = AUD.itemParseAuditVerdict('`PASS`');
    const csvParsed = GIZ.gizmoParseAnkiInput('What is normal K+?,3.5 to 5.0 mEq/L,Tier::1\nWhat is normal Na+?,135 to 145 mEq/L,Tier::1\nWhat is normal Ca2+?,8.5 to 10.5 mg/dL,Tier::1');
    const ordSteps = [
      { label: '1', text: 'Perform hand hygiene.' },
      { label: '2', text: 'Prepare IV tubing -> prime line.' },
      { label: '3', text: 'Verify two patient identifiers.' },
    ];
    const ordMatch = SYNC.ngOrderingAnswers({ steps: ordSteps }, { answer: 'perform hand hygiene → verify two patient identifiers → prepare IV tubing -> prime line' });
    const bigTxt = 'Clinical unit paragraph about fluid balance and electrolyte monitoring. '.repeat(2500);
    const segs = CA.caSegmentMaterials([
      { name: 'Syllabus.txt', role: 'syllabus', unitLabel: 'text', unitCount: 1, text: 'Exam 1 covers Fluid Balance.' },
      { name: 'LectureNotes.txt', role: 'lecture', unitLabel: 'text', unitCount: 1, text: bigTxt },
    ], 50000);
    t('v24.0 (Parsers — audit verdict, Gizmo CSV, ordering arrows, oversized .txt): handles **FAIL**/backtick verdicts, headerless CSV, case/period/arrow ordering, and slices oversized .txt lecture units',
      vBoldFail.status === 'FAIL' && /Plausibility/.test(vBoldFail.criterion) &&
      vCodePass.status === 'PASS' &&
      csvParsed.cards.length === 3 && csvParsed.cards[0].rawBack.includes('3.5 to 5.0') &&
      Array.isArray(ordMatch) && ordMatch.join(',') === '1,3,2' &&
      segs.length >= 3 && segs.every(s => s.text.includes('SYLLABUS FILE: Syllabus.txt')));
  }

  // 5. NCLEX Pro O(S) clinicalData compaction (cdInherit / cdDelta) + canonical trap tag deduplication
  {
    const caseItems = [
      { id: 'c1', setId: 's1', csId: 'case-1', stageNum: 1, cd: { history: '68F dyspnea', vitals: '0800: BP 110/70, HR 90', labs: 'K+ 3.2', orders: '', notes: '' } },
      { id: 'c2', setId: 's1', csId: 'case-1', stageNum: 1, cd: { history: '68F dyspnea', vitals: '0800: BP 110/70, HR 90', labs: 'K+ 3.2', orders: '', notes: '' } },
      { id: 'c3', setId: 's1', csId: 'case-1', stageNum: 2, cd: { history: '68F dyspnea', vitals: '0800: BP 110/70, HR 90\n1000: BP 88/54, HR 118', labs: 'K+ 3.2', orders: '', notes: '' } },
    ];
    const compacted = SYNC.nclexProCompactCaseClinicalData(caseItems);
    const ankiConv = SYNC.nclexProConvertAnkiDeck([{
      id: 'n1', keep: true,
      text: '[DKA] Differentiator: {{c1::ketonuria}}',
      extra: 'Compare with HHS',
      tags: 'Condition::DKA Nursing::PLATE::Look Tier::1 Trap::TwinContrast Trap::twin-cue Trap::NeverClick Trap::never-click',
      factIds: ['fact-1'],
    }], { conditions: [{ id: 'c-dka', name: 'DKA', facts: [{ id: 'fact-1', text: 'Ketonuria present', latteBucket: 'Look', tier: 1, trapRole: 'twin-cue' }] }] });
    t('v24.0 (NCLEX Pro — O(S) clinicalData compaction & canonical trap tags): encodes identical stages via cdInherit, growing stages via cdDelta, and canonicalizes/deduplicates trapTags',
      Boolean(compacted[0].cdDelta) && !compacted[0].cd &&
      compacted[1].cdInherit === true && !compacted[1].cd &&
      compacted[2].cdDelta && typeof compacted[2].cdDelta.vitals === 'string' && !('labs' in compacted[2].cdDelta) && !compacted[2].cd &&
      ankiConv.cards.length === 1 &&
      ankiConv.cards[0].trapTags.join(',') === 'TwinContrast,NeverClick');
  }

  // 6. Prototype-pollution guards + 32 MB gunzip cap
  {
    const isoTs = '2026-11-28T00:00:00.000Z';
    const normTombs = SYNC.nclexProNormalizeTombstoneMap({ '__proto__': isoTs, constructor: isoTs, prototype: isoTs, 'set-ok': isoTs }, ['__proto__', 'constructor', 'set-leg']);
    let bombRejected = false;
    const hugeZeros = Buffer.alloc(33 * 1024 * 1024, 65);
    const gzBomb = new Uint8Array(zlib.gzipSync(hugeZeros));
    try {
      await SYNC.nclexProBoundedGunzipText(gzBomb, 32 * 1024 * 1024);
    } catch (e) {
      bombRejected = /safety ceiling/i.test(e.message);
    }
    t('v24.0 (Security — tombstone prototype guard & 32 MB gunzip bomb defense): strips prototype keys into null-prototype maps and aborts compressed blobs expanding past 32 MB',
      Object.getPrototypeOf(normTombs) === null &&
      normTombs['set-ok'] === isoTs &&
      typeof normTombs['set-leg'] === 'string' &&
      !('constructor' in normTombs) && !('prototype' in normTombs) &&
      bombRejected);
  }

  // 7. FSRS-7 dual-trace retrievability parity & upcoming exam date selection (ignoring past exams)
  {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0);
    const fiveDaysAgo = new Date(nowMs - 5 * 86400000).toISOString();
    const r7Fast = SYNC.nclexProFsrsRetrievability({ fsrsVer: 7, sLong: 18, sShort: 2, difficulty: 7, lastReviewTs: fiveDaysAgo }, nowMs);
    const r7Strong = SYNC.nclexProFsrsRetrievability({ fsrsVer: 7, sLong: 18, sShort: 16, difficulty: 3, lastReviewTs: fiveDaysAgo }, nowMs);
    const f5Val = SYNC.nclexProFsrsRetrievability({ stability: 10, lastReviewTs: fiveDaysAgo }, nowMs);
    const kb = { conditions: [{ id: 'c1', name: 'Heart Failure', facts: [{ id: 'f1', text: 'Crackles', latteBucket: 'Look', tier: 1 }] }] };
    const rx = SYNC.nclexProAnalyzeWeakTagPrescription(
      {
        customDecks: [
          { name: 'Past Exam', examDate: '2026-10-01' },
          { name: 'Later Exam', examDate: '2026-12-20' },
          { name: 'Next Exam', examDate: '2026-12-05' },
        ],
        questionHistory: { '200001': { seen: 2, correct: 0 } },
      },
      {
        aiBank: { items: [{ id: 200001, conditionNames: ['Heart Failure'], plateBuckets: ['Look'], trapRoles: ['__proto__', 'twin-cue'], factIds: ['f1'] }] },
        aiFlashcards: { cards: [] },
        kb,
        nowMs,
      }
    );
    t('v24.0 (FSRS-7 parity & upcoming exam date): computes FSRS-7 dual-trace retrievability (monotonic in short stability/difficulty) with FSRS-5 fallback, picks nearest upcoming exam ignoring past dates, and guards trap aggregators',
      r7Fast > 0 && r7Fast < r7Strong && r7Strong < 1 &&
      Math.abs(f5Val - Math.pow(1 + (19 / 81) * (5 / 10), -0.5)) < 1e-6 &&
      rx.scopeName === 'Next Exam' && rx.examDate === '2026-12-05' && rx.daysToExam >= 0 &&
      rx.weakTraps.includes('TwinContrast') &&
      !rx.weakTraps.includes('__proto__'));
  }

  // 8. PUT 401 evicts _nclexProVaultKeyCache + sessionStorage redaction in redactApiSecrets
  {
    let metaCalls = 0;
    const authSaltB64 = Buffer.from('0123456789abcdef').toString('base64');
    const encSaltB64 = Buffer.from('fedcba9876543210').toString('base64');
    const sync401 = buildSync(async (url, opts = {}) => {
      if (url.endsWith('/api/meta')) {
        metaCalls++;
        return { ok: true, status: 200, json: async () => ({ configured: true, kdfVersion: 2, iterations: 200000, authSalt: authSaltB64, encSalt: encSaltB64 }) };
      }
      if (opts.method === 'PUT') return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) };
      return { ok: true, status: 200, json: async () => ({ rev: 0, payload: null }) };
    });
    sync401.nclexProClearVaultKeyCache();
    let err401 = '';
    try {
      await sync401.nclexProSyncToCloud({ set: { setId: 's1', title: 'T' }, items: [{ id: 'q1', setId: 's1', t: 'single', q: 'Q?', opts: ['A', 'B'], cor: 0 }] }, { url: 'https://vault.example.test', passphrase: 'MyVaultPassword123!' });
    } catch (e) { err401 = e.message; }
    try {
      await sync401.nclexProSyncToCloud({ set: { setId: 's1', title: 'T' }, items: [{ id: 'q1', setId: 's1', t: 'single', q: 'Q?', opts: ['A', 'B'], cor: 0 }] }, { url: 'https://vault.example.test', passphrase: 'MyVaultPassword123!' });
    } catch {}
    const T = buildTransport(async () => ({ ok: true }), {
      getItem: k => k === 'suite_key' ? 'CustomSessKey9999' : (k === 'suite_nclex_pass' ? 'VaultPass#42' : null),
    });
    const scrubbed = T.redactApiSecrets('Crash with CustomSessKey9999 and VaultPass#42!');
    t('v24.0 (Security — PUT 401 cache eviction & sessionStorage redaction): evicts cached vault key on PUT 401 and scrubs sessionStorage API key + vault passphrase inside redactApiSecrets',
      /401|passphrase/i.test(err401) && metaCalls === 2 &&
      S.includes('if(putRes.status===401){nclexProClearVaultKeyCache();') &&
      !scrubbed.includes('CustomSessKey9999') && !scrubbed.includes('VaultPass#42') &&
      scrubbed.includes('[REDACTED]'));
  }

  // 9. INT-04 CaseStudyGenerator eligibleSelectedCount + App storage clear (ev.key === null) + _mountApp bootFailed guard
  t('v24.0 (UI & Lifecycle — INT-04, storage.clear, bootFailed guard, & runner hardening): wires eligibleSelectedCount, ev.key===null reset, _mountApp latch, cancel-merge guard, wave failure cursor, V4 truncation quarantine, and NCLEX repair breaker',
    S.includes('const eligibleSelectedCount=useMemo(()=>selectedFacts.filter(f=>!f.contextAnchor).length,[selectedFacts]);') &&
    S.includes('const canRun=cfg.apiKey&&(isBatchMode?batchPlan.targets.length>0:(!!activeCondition&&eligibleSelectedCount>0&&!caseExhausted))&&enabledTypeCount>0&&!isBusy;') &&
    S.includes('if(ev.key===null){') &&
    S.includes('const _mountApp=()=>{if(window.__latteBootFailed)return;') &&
    S.includes("const bs=document.getElementById('boot-status');if(bs)bs.style.display='none';") &&
    S.includes('if(analysisSlot.current.owns(run)&&sourceCurrent())') &&
    S.includes('if(e&&e.truncated){') &&
    S.includes('if(geminiHaltsBatch(e)){repairQuotaFails=2;'));

  // 10. Offline CLI hardening: pdf-toc-slice leading preamble within 1024 bytes & Carbon xhigh rejection
  {
    const minimalPdf = Buffer.from(
      '   \n%PDF-1.4\n' +
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n' +
      '3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n' +
      'trailer << /Root 1 0 R >>\n%%EOF\n',
      'latin1'
    );
    const tocRes = inspectPdfTocBuffer(minimalPdf, 'preamble.pdf');
    let carbonCliRejected = false;
    try { parseMeasurementArgs(['--dry-run', '--model', 'gemini-4-carbon', '--level', 'xhigh'], 'neia'); } catch { carbonCliRejected = true; }
    t('v24.0 (CLI tooling — PDF preamble scan & Carbon xhigh guard): inspectPdfTocBuffer accepts %PDF- within first 1024 bytes and parseMeasurementArgs rejects Carbon --level xhigh',
      tocRes && tocRes.numPages === 1 && carbonCliRejected);
  }

  // 11. Complete Raw + NCLEX Pro .json Exports (#5) & Antigravity Clinical Audit Prompt doc (#1)
  {
    const syncHelpers = buildSync();
    const ankiJsonFn = new Function(
      'ankiSelection', 'parseAnkiClozes', 'ankiSourcePointers',
      span('function ankiExportJson(', '\n// v16.0: actual review fronts') + '\nreturn ankiExportJson;'
    )(
      (cards) => ({ kept: cards.filter(c => c.keep) }),
      (txt) => ({ indices: [...new Set([...String(txt || '').matchAll(/\{\{c(\d+)::/g)].map(m => Number(m[1])))] }),
      () => ['Ch. 12 p. 201']
    );
    const ankiOut = JSON.parse(ankiJsonFn([
      { id: 'n1', keep: true, text: 'Digoxin toxicity causes {{c1::yellow-green halos}}', extra: 'Check K+', tags: 'Tier::1 Condition::Heart_Failure', factIds: ['fact-1'] },
      { id: 'n2', keep: false, text: 'Excluded {{c1::card}}', extra: '', tags: 'Tier::2', factIds: ['fact-2'] },
    ], null, true, 'all', true, false, null));
    t('v24.0 (JSON Exports — Anki raw .json): ankiExportJson emits kept notes with id, tier, tags array, clozeCount, factIds & sourcePointers',
      ankiOut.format === 'latte-anki-notes-v1' && ankiOut.count === 1 && ankiOut.notes[0].id === 'n1' &&
      ankiOut.notes[0].clozeCount === 1 && ankiOut.notes[0].factIds[0] === 'fact-1' &&
      ankiOut.notes[0].sourcePointers[0] === 'Ch. 12 p. 201');

    const extJsonFn = new Function(
      'nclexSplitStemOptions',
      span('function nclexFormatExportJson(', '\nasync function n2aRunImagesWithEnv(') + '\nreturn nclexFormatExportJson;'
    )((qStr) => {
      const lines = String(qStr || '').split(/\r?\n/);
      const opts = [], stemLines = [];
      for (const ln of lines) {
        const m = ln.match(/^\s*([A-H]|[1-8])[.)]\s+(.+)$/i);
        if (m) opts.push({ label: m[1].toUpperCase(), text: m[2].trim() });
        else if (!opts.length) stemLines.push(ln);
      }
      return { stem: stemLines.join('\n').trim(), options: opts };
    });
    const sampleExtracted = [
      { id: 'ext-101', question: 'Which client should the nurse assess first?\nA. Stable COPD\nB. Stridor post-thyroidectomy\nC. Pain 4/10\nD. Discharge teaching', correct_answer: 'B', rationale: 'Airway obstruction from laryngeal edema is life-threatening.', priority_nursing_tip: 'ABCs first', test_taking_strategy: 'Maslow/ABC', clinical_judgment_skill: 'Prioritize Hypotheses', diseases_conditions: ['Hyperthyroidism'] },
      { id: 'ext-102', question: 'Select all that apply for hyperkalemia:\nA. Peaked T waves\nB. Calcium gluconate\nC. Kayexalate\nD. Oral potassium', correct_answer: 'A, B, C', rationale: 'Calcium stabilizes myocardium; D worsens hyperkalemia.', diseases_conditions: ['Hyperkalemia'] },
    ];
    const extRaw = JSON.parse(extJsonFn(sampleExtracted, { status: 'complete' }));
    const extPro = syncHelpers.nclexProConvertExtractedQuestions(sampleExtracted, { setName: 'Saunders Ch. 10' });
    t('v24.0 (JSON Exports — NCLEX Extractor raw & NCLEX Pro .json): emits clean review JSON and converts MCQ + SATA into NCLEX Pro ai-bank schema',
      extRaw.format === 'latte-nclex-extracted-v1' && extRaw.count === 2 && extRaw.questions[0].id === 'ext-101' && extRaw.questions[0].options.length === 4 &&
      extPro.items.length === 2 && extPro.items[0].t === 'mcq' && extPro.items[0].cor === 1 && extPro.items[0].pri === true &&
      extPro.items[1].t === 'sata' && JSON.stringify(extPro.items[1].cor) === '[0,1,2]');

    const wsSample = {
      questions: ['1. A client with heart failure receives furosemide. Which lab value requires immediate intervention?\nA. Sodium 138 mEq/L\nB. Potassium 2.8 mEq/L\nC. Glucose 95 mg/dL\nD. Calcium 9.1 mg/dL'],
      answers: ['1. Answer: B (Tier 1) [CJMM: Recognize Cues]\n✓ B. Hypokalemia (<3.5 mEq/L) risks lethal arrhythmias (fact-1).\n✗ A. Normal sodium.\nStrategy: Safety / electrolytes.'],
    };
    const kbSample = { metadata: { course: 'NUR 221', exam: 'Exam 2' }, conditions: [{ id: 'hf', name: 'Heart Failure', concept: 'Perfusion', facts: [{ id: 'fact-1', tier: 1, latteBucket: 'Analyze', text: 'Furosemide causes hypokalemia' }] }] };
    const wsRaw = JSON.parse(syncHelpers.ngWorksheetExportJson(wsSample, [], kbSample));
    t('v24.0 (JSON Exports — NCLEX Generator raw .json & Case Study single/packet .json buttons): exports structured worksheet JSON with factIds and wires all missing .json UI buttons',
      wsRaw.format === 'latte-nclex-worksheet-v1' && wsRaw.count === 1 && wsRaw.questions[0].id === 'ng-q-1' &&
      wsRaw.questions[0].factIds.includes('fact-1') &&
      S.includes("'LATTE-Case-Study.json'") && S.includes("'NCLEX-Pro-Sync-Case-Packet.json'") &&
      S.includes("'nclex_questions.json'") && S.includes("'NCLEX-Pro-Sync-Extracted.json'") &&
      S.includes("'NCLEX-Practice-Questions.json'") && S.includes("'latte_anki_notes'"));

    const promptDocPath = path.join(__dirname, '..', 'docs', 'ANTIGRAVITY-NCLEX-REVIEW-PROMPT.md');
    const promptDoc = fs.existsSync(promptDocPath) ? fs.readFileSync(promptDocPath, 'utf8') : '';
    t('v24.0 (Clinical Review Prompt doc #1): docs/ANTIGRAVITY-NCLEX-REVIEW-PROMPT.md exists with all 4 required GitHub issue fields and live search_web verification rule',
      promptDoc.includes('the question `id`') &&
      promptDoc.includes('what the current answer or rationale says') &&
      promptDoc.includes('what it should say') &&
      promptDoc.includes('the guideline, the issuing body, and the year') &&
      promptDoc.includes('search_web'));

    // 11. Critical/High review regressions: H6 prose-answer MCQ + Ordering steps JSON export, H5 bootFail DOM escaping, H7 Name clash + CSS parity, C2 hosted lifecycle guards
    const proseExtracted = [
      { id: 'ext-p1', question: 'Priority med action?\nA. Hold IV\nB. Give morphine\nC. Check temp\nD. Reassess later', correct_answer: 'B. Administer a 2 mg dose slowly', rationale: 'Relieves pain safely.' },
      { id: 'ext-p2', question: 'Next nursing step?\nA. Wait\nB. Call lab\nC. Elevate HOB\nD. Discharge', correct_answer: '(C) Give a 4 mL flush and elevate HOB', rationale: 'Improves oxygenation.' },
      { id: 'ext-p3', question: 'Correct choice?\nA. First\nB. Second\nC. Third\nD. Fourth', correct_answer: 'Option B is correct because a 2 mg dose is safe', rationale: 'Therapeutic range.' },
    ];
    const prosePro = syncHelpers.nclexProConvertExtractedQuestions(proseExtracted, { setName: 'Prose Test' });
    const ordWs = {
      questions: ['1. Order the steps for IV insertion:\n____ Apply tourniquet\n____ Cleanse site\n____ Insert catheter'],
      answers: ['1. Answer: 1 -> 2 -> 3 (Tier 1) [CJMM: Take Action]\nCorrect sequence prevents infection (fact-1).'],
    };
    const ordRaw = JSON.parse(syncHelpers.ngWorksheetExportJson(ordWs, [], kbSample));
    t('v24.0 (H6 — Extractor prose answers & Ordering JSON export): leading-label parsing keeps prose MCQs single-answer and Ordering exports parsed.steps',
      prosePro.items.length === 3 &&
      prosePro.items[0].t === 'mcq' && prosePro.items[0].cor === 1 &&
      prosePro.items[1].t === 'mcq' && prosePro.items[1].cor === 2 &&
      prosePro.items[2].t === 'mcq' && prosePro.items[2].cor === 1 &&
      ordRaw.questions.length === 1 && ordRaw.questions[0].type === 'Ordering' && ordRaw.questions[0].options.length === 3);

    const bootSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '00-boot-guard.js'), 'utf8');
    let capturedTexts = [];
    const mkNode = () => ({ attrs: {}, children: [], textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); }, removeChild(c) { this.children = this.children.filter(x => x !== c); }, get firstChild() { return this.children[0] || null; } });
    const mockRoot = mkNode();
    const bootWin = { DOMPurify: { sanitize: s => s, isSupported: true }, React: {}, ReactDOM: {}, marked: {}, pdfjsLib: {}, addEventListener() {} };
    const bootDoc = { getElementById: id => (id === 'root' ? mockRoot : null), createElement: () => mkNode() };
    new Function('window', 'document', 'setTimeout', bootSrc)(bootWin, bootDoc, () => 0);
    bootWin.__latteBootFail('<img src=x onerror=alert(1)>');
    const collectText = (n) => { if (n.textContent) capturedTexts.push(n.textContent); for (const ch of (n.children || [])) collectText(ch); };
    collectText(mockRoot);
    t('v24.0 (H5 — DOM-safe bootFail): bootFail uses textContent without root.innerHTML injection',
      !bootSrc.includes('root.innerHTML') &&
      capturedTexts.includes('<img src=x onerror=alert(1)>') &&
      mockRoot.children.length === 1);

    const { findNameClashFiles } = require('./repo-checks');
    const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
    t('v24.0 (H7 — CSS parity & Name clash guard): src/styles.css defines .suite-boot-status and source/tooling dirs have zero Proton Drive Name clashes',
      cssSrc.includes('.suite-boot-status{') && findNameClashFiles(path.join(__dirname, '..')).length === 0);

    t('v24.0 (C2 — Hosted PWA lifecycle): App shell decouples nclexProUrl from hydrateFromCloud, gates boot on hydrated, rehydrates settings, and resets saveQueue cleanly on lock',
      S.includes('nclexProUrlRef.current') &&
      S.includes('if(isHostedVault&&hydrated&&!bootCheckedRef.current)') &&
      S.includes('rehydrateSettingsFromStorage()') &&
      S.includes('saveQueue.current=freshQueue;'));

    // 12. Medium & Low code-review hardening (NSS-M1..M8, NSS-L1..L4)
    const pairMod = new Function(
      span('function nclexStripStemPrefix(', 'function nclexRepairOptions(') + '\n' +
      span('function nclexMergePairs(', 'function nclexBatchPairs(') +
      '\nreturn { nclexMergePairs };'
    )();
    const mergedUnnum = pairMod.nclexMergePairs([], [
      { number: 0, question: 'First unnumbered respiratory question?', answer: 'A', matched: true },
      { number: 0, question: 'Second unnumbered cardiac question?', answer: 'B', matched: true },
    ]);
    t('v24.0 (NSS-M1 — Unnumbered split pairing): nclexMergePairs keeps multiple number:0 AI pairs distinct and split runner hoists unnumSeq outside window loop',
      mergedUnnum.pairs.length === 2 && mergedUnnum.added === 2 &&
      mergedUnnum.pairs[0].question.includes('respiratory') && mergedUnnum.pairs[1].question.includes('cardiac') &&
      S.includes("let unnumSeq=0;\n        for(const part of winParts){"));

    const modelMod = new Function(
      span('const MODEL_SETTINGS_KEY=', '\nconst ConfigCtx=') +
      '\nreturn { loadModelSettings, MODEL_SETTINGS_KEY };'
    )();
    const mkStore = (obj) => ({ getItem: () => JSON.stringify(obj) });
    const clampedCarbonNeon = modelMod.loadModelSettings(mkStore({ schemaVersion: 3, neonModel: 'gemini-4-carbon', neonLevel: 'xhigh', hydrogenModel: 'gemini-4-hydrogen', hydrogenLevel: 'xhigh' }));
    const clampedCarbonHydro = modelMod.loadModelSettings(mkStore({ schemaVersion: 3, neonModel: 'gemini-4-neon', neonLevel: 'xhigh', hydrogenModel: 'gemini-4-carbon', hydrogenLevel: 'xhigh' }));
    const clampedArgonHydro = modelMod.loadModelSettings(mkStore({ schemaVersion: 3, neonModel: 'gemini-4-neon', neonLevel: 'xhigh', hydrogenModel: 'gemini-4-argon', hydrogenLevel: 'xhigh' }));
    t('v24.0 (NSS-M7 — Carbon & Hydrogen xhigh clamping): loadModelSettings clamps xhigh -> high for Carbon and Argon on both slots while preserving xhigh on Neon and Hydrogen',
      clampedCarbonNeon.neonLevel === 'high' && clampedCarbonNeon.hydrogenLevel === 'xhigh' &&
      clampedCarbonHydro.neonLevel === 'xhigh' && clampedCarbonHydro.hydrogenLevel === 'high' &&
      clampedArgonHydro.hydrogenLevel === 'high');

    const rootDir = path.join(__dirname, '..');
    const vendorEntrySrc = fs.readFileSync(path.join(rootDir, 'src', 'vendor-entry.js'), 'utf8');
    const buildScriptSrc = fs.readFileSync(path.join(rootDir, 'scripts', 'build.mjs'), 'utf8');
    const pwaIndexSrc = fs.readFileSync(path.join(rootDir, 'cloudflare-app', 'public', 'index.html'), 'utf8');
    const pwaSwSrc = fs.readFileSync(path.join(rootDir, 'cloudflare-app', 'public', 'sw.js'), 'utf8');
    const icon180 = fs.readFileSync(path.join(rootDir, 'cloudflare-app', 'public', 'icons', 'icon-180.png'));
    const icon192 = fs.readFileSync(path.join(rootDir, 'cloudflare-app', 'public', 'icons', 'icon-192.png'));
    const isPng = (b) => b.length > 64 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
    t('v24.0 (NSS-M2/M5/L4 — Modern PDF.js, deterministic build, root-relative PWA assets, lazy worker SW & PNG icons): zero legacy pdfjs, OS-normalized gzip, lazy pdf.worker SW & valid icons',
      !vendorEntrySrc.includes('legacy/build') && vendorEntrySrc.includes('pdfjs-dist/build/pdf.mjs') &&
      !buildScriptSrc.includes('legacy/build') && buildScriptSrc.includes('pdfWorkerGz[9] = 0x03') &&
      pwaIndexSrc.includes('href="/assets/') && pwaIndexSrc.includes('src="/assets/') &&
      pwaIndexSrc.includes('href="/icons/icon-180.png"') &&
      pwaSwSrc.includes('LAZY_ASSETS') && pwaSwSrc.includes('/^suite-pwa-[0-9a-f]{8}$/') &&
      isPng(icon180) && isPng(icon192));

    const { parseMeasurementArgs } = require('./repo-checks');
    const rejectsOut = (rel) => {
      try { parseMeasurementArgs(['--dry-run', '--out', path.join(rootDir, rel)], 'neia'); return false; }
      catch (err) { return /cannot overwrite/i.test(String(err && err.message)); }
    };
    const sharedUiSrc = fs.readFileSync(path.join(rootDir, 'src', 'ui', '01-shared-components.jsx'), 'utf8');
    t('v24.0 (NSS-M8/L3 — Delete confirm, shared ngBuildQuestionFactMap & --out src/ guard): SuiteCloudKbModal confirms delete, fact map deduplicated, and --out blocks src/scripts/cloudflare-app',
      sharedUiSrc.includes('window.confirm') &&
      S.includes('function ngBuildQuestionFactMap(') &&
      (S.match(/ngBuildQuestionFactMap\(/g) || []).length >= 3 &&
      rejectsOut('src/leak.json') && rejectsOut('scripts/leak.json') && rejectsOut('cloudflare-app/leak.json'));

    const inlineRunnerMod = new Function(
      span('async function itemRunPool(', '\n// Flattened list of every question') + '\n' +
      span('function nclexKey(', 'const NCLEX_OPTION_GAP=') + '\n' +
      span('async function nclexRunInlineWithEnv(', '\nfunction nclexFormatExportTxt(') + '\n' +
      'const NCLEX_INLINE_PROMPT="";const extractPdfTextSpaced=async()=>"src";const nclexChunkText=()=>["c1","c2"];const geminiHaltsBatch=()=>false;const uid=()=>"u1";\n' +
      'return { nclexRunInlineWithEnv, nclexAccumulate, nclexNewTrack };'
    )();
    let inFlight = 0, maxInFlight = 0;
    const inlineOut = await inlineRunnerMod.nclexRunInlineWithEnv({
      addLog: () => {}, iRangeOn: false, iRanges: [], chunkSize: 100, overlap: 0, setProgress: () => {},
      admit: (seen, allQ, recs, tr) => inlineRunnerMod.nclexAccumulate(seen, allQ, recs, tr),
      nclexCallGemini: async (prompt) => {
        inFlight++; if (inFlight > maxInFlight) maxInFlight = inFlight;
        // Chunk 1 finishes slower than Chunk 2 to prove deterministic order preservation
        await new Promise(r => setTimeout(r, prompt.endsWith('c1') ? 25 : 5));
        inFlight--;
        return [{ question: prompt.endsWith('c1') ? 'Q-First' : 'Q-Second' }];
      },
    }, { name: 'doc.pdf' }, [], new AbortController().signal, inlineRunnerMod.nclexNewTrack());
    const splitSrc = span('function nclexRunSplitWithEnv(', '\nfunction n2aConvertTextWithEnv(');
    const gizmoSrc = span('function gizmoRunAiConvertWithEnv(', '\n  return runAiConvert();\n}');
    t('v24.0 (NSS-L2 — Bounded 2-lane runner concurrency): inline/split/gizmo use itemRunPool(2) with zero 500ms sleeps and preserve deterministic chunk ordering',
      maxInFlight === 2 &&
      inlineOut.length === 2 && inlineOut[0].question === 'Q-First' && inlineOut[1].question === 'Q-Second' &&
      !splitSrc.includes('_sleep(500') && splitSrc.includes('itemRunPool(batches,2,') &&
      gizmoSrc.includes('itemRunPool(slices,2,'));

    const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const allDeps = { ...(pkgJson.dependencies || {}), ...(pkgJson.devDependencies || {}) };
    t('v24.0 (NSS-L4 — Exact dependency pins): package.json pins all dependency versions without caret or tilde ranges',
      Object.keys(allDeps).length >= 7 && Object.values(allDeps).every(v => /^\d+\.\d+\.\d+$/.test(String(v))));

    // NSS-L4: dedicated clinical Markdown verification against marked@18.3.0
    const { marked } = require('marked');
    const clinicalMd = [
      '## Heart Failure Clinical Table',
      '',
      '| Lab | Normal | Critical Action |',
      '| --- | --- | --- |',
      '| **Potassium** | 3.5–5.0 mEq/L | Hold `furosemide` if `<3.0` |',
      '| **BNP** | <100 pg/mL | Assess lung sounds |',
      '',
      '> **Slope Red Flag:** Sudden weight gain >2 lb in 24 h.',
      '',
      '- Primary assessments',
      '  - Auscultate bibasilar crackles',
      '  - Check peripheral edema',
      '',
      '<div class="pagebreak"></div>',
      '',
      '<details><summary>NP Bridge</summary><p>RAAS activation worsens afterload.</p></details>',
      '',
      'See [AHA Guideline](https://example.org/aha-hf).',
    ].join('\n');
    const renderedMd = marked.parse(clinicalMd);
    t('v24.0 (NSS-L4 — marked@18.3.0 clinical Markdown rendering): parses GFM lab tables, nested lists, blockquotes, pagebreak divs, details, and links cleanly',
      allDeps.marked === '18.3.0' &&
      typeof allDeps.acorn === 'string' &&
      renderedMd.includes('<table>') && renderedMd.includes('<thead>') &&
      renderedMd.includes('<th>Critical Action</th>') && renderedMd.includes('<td><strong>Potassium</strong></td>') &&
      renderedMd.includes('<code>furosemide</code>') &&
      renderedMd.includes('<blockquote>') &&
      (renderedMd.match(/<ul>/g) || []).length >= 2 &&
      renderedMd.includes('<div class="pagebreak"></div>') &&
      renderedMd.includes('<details><summary>NP Bridge</summary>') &&
      renderedMd.includes('<a href="https://example.org/aha-hf">AHA Guideline</a>'));

    // NSS-L3 & NSS-M7: core/UI separation, zero-Babel local verifier, and 131,072 Gemini 4 long-decode ceiling
    const syncCoreSrc = fs.readFileSync(path.join(rootDir, 'src', 'core', '09-nclex-pro-sync.js'), 'utf8');
    const extractedUiSrc = fs.readFileSync(path.join(rootDir, 'src', 'ui', '01b-nclex-pro-ui.jsx'), 'utf8');
    const verifyRepoSrc = fs.readFileSync(path.join(rootDir, 'verify-repo.js'), 'utf8');
    const { astFreeVarCheck } = require('../verify-repo');
    const freeOk = astFreeVarCheck('<script>\nfunction ok(x){ const y = x + 1; return y; }\n</script>');
    let caughtFree = false;
    try { astFreeVarCheck('<script>\nfunction bad(){ return totallyUndeclaredVar123; }\n</script>'); }
    catch (err) { caughtFree = /totallyUndeclaredVar123/.test(String(err && err.message)); }
    const capMatch = S.match(/GEMINI_OUTPUT_CAP=(\d+),NEON_OUTPUT_CAP=(\d+),ARGON_OUTPUT_CAP=(\d+);/);
    t('v24.0 (NSS-L3 & NSS-M7 — Core/UI extraction, zero-Babel esbuild+acorn verifier & 131,072 cap): 09-nclex-pro-sync has zero React.createElement, 01b-nclex-pro-ui holds extracted UI, verify-repo has zero scratch Babel setup and catches undeclared free vars, and Gemini 4 caps are 131072',
      !syncCoreSrc.includes('React.createElement') &&
      extractedUiSrc.includes('function GenLedgerControl(') &&
      extractedUiSrc.includes('function NclexProWeakTagBridge(') &&
      extractedUiSrc.includes('function AnkiNclexProSyncButtons(') &&
      extractedUiSrc.includes('function KbPointAuditBanner(') &&
      extractedUiSrc.includes('function KbTrapAuditBanner(') &&
      !verifyRepoSrc.includes('BABEL_SHA256') &&
      !verifyRepoSrc.includes('NSS_BABEL_STANDALONE') &&
      !verifyRepoSrc.includes('--setup-babel') &&
      freeOk && freeOk.blocksChecked === 1 && caughtFree &&
      Boolean(capMatch) && capMatch[1] === '131072' && capMatch[2] === '131072' && capMatch[3] === '131072');
  }
};
