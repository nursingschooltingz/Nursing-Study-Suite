'use strict';

// v25.2 Production-Readiness Regression Tests (P0/P1/P2/P3 fixes):
// - extractJSON bounded root-truncation-aware parser (prose recovery, truncated root, O(N^2) guard)
// - geminiGenerationConfig Argon/Carbon >= 65536 floor vs Hydrogen/Neon scoped maxOutputTokens
// - itemRunPool pool-scoped AbortController aborting sibling workers on fatal error
// - itemParseAuditVerdict structured JSON + Criterion 11 downgrade + Criterion 3 guard + plain-text fallback
// - Deterministic setId & 48-bit namespaced csId, ngExplicitReferences in ngBuildQuestionFactMap, Cloze validation
// - Null-prototype NCLEX_PRO_TRAP_TAG_MAP & consolidated nclexProCanonBucket
// - FSRS-7 w[32] sign fix (R(D=9) < R(D=2)) & version < 4 diffDecayDelta guard
// - davis-transcribe-test.js cachedContentTokenCount continuation summing

const path = require('path');
const { webcrypto } = require('crypto');

module.exports = async function runV252ProdReadinessTests(S, t) {
  const coreOpen = '<script id="suite-core">\n';
  const coreStart = S.indexOf(coreOpen);
  const coreEnd = coreStart >= 0 ? S.indexOf('\n</script>', coreStart + coreOpen.length) : -1;
  const coreSrc = coreStart >= 0 && coreEnd > coreStart ? S.slice(coreStart + coreOpen.length, coreEnd) : S;

  const lsMap = new Map();
  const mockStorage = {
    getItem: k => (lsMap.has(String(k)) ? lsMap.get(String(k)) : null),
    setItem: (k, v) => lsMap.set(String(k), String(v)),
    removeItem: k => lsMap.delete(String(k)),
  };
  const mockWin = {
    location: { protocol: 'file:', origin: 'null', href: 'file:///suite.html' },
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: mockStorage,
    sessionStorage: mockStorage,
    crypto: webcrypto,
  };
  const mockDoc = {
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const mockReact = {
    createElement: () => null,
    Fragment: Symbol('Fragment'),
    createContext: (def) => ({ _currentValue: def, Provider: () => null }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useRef: (init) => ({ current: init }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useContext: (ctx) => ctx && ctx._currentValue,
    memo: (fn) => fn,
    Component: class Component {},
  };

  const env = new Function(
    'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'crypto', 'React',
    'AbortController', 'TextEncoder', 'TextDecoder', 'URL', 'Uint8Array', 'Blob', 'Response', 'btoa', 'atob',
    coreSrc + '\nreturn { extractJSON, geminiGenerationConfig, geminiOutputCap, itemRunPool, itemParseAuditVerdict, ITEM_AUDIT_JSON_SCHEMA, nclexProConvertWorksheet, nclexProConvertCaseStudy, ngBuildQuestionFactMap, NCLEX_PRO_TRAP_TAG_MAP, nclexProCanonTrapTag, nclexProCanonBucket, nclexProFsrsRetrievability };'
  )(
    mockWin, mockDoc, mockStorage, mockStorage, { onLine: true, userAgent: 'node' }, webcrypto, mockReact,
    AbortController, TextEncoder, TextDecoder, URL, Uint8Array, Blob, Response,
    str => Buffer.from(str, 'binary').toString('base64'),
    b64 => Buffer.from(b64, 'base64').toString('binary')
  );

  // 1. extractJSON prose recovery
  const recovered = env.extractJSON('[1, First item\n{"a": 1}');
  t('v25.2 extractJSON recovers valid JSON object after bracketed prose prefix',
    Boolean(recovered && recovered.a === 1));

  // 2. extractJSON rejects truncated root
  let truncErr = null;
  try { env.extractJSON('{"items":[{"a":1},{"b":2'); } catch (e) { truncErr = e; }
  t('v25.2 extractJSON throws truncatedRoot error on truncated root JSON instead of extracting inner object',
    Boolean(truncErr && truncErr.truncatedRoot === true && /truncated/i.test(truncErr.message)));

  // 3. extractJSON rejects malformed root
  let malformedErr = null;
  try { env.extractJSON('{bad: {"inner": 1}}'); } catch (e) { malformedErr = e; }
  t('v25.2 extractJSON rejects malformed root object instead of extracting nested object',
    Boolean(malformedErr && /Malformed JSON/i.test(malformedErr.message)));

  // 4. extractJSON avoids O(N^2) stalls on pathological bracket strings
  const t0 = Date.now();
  let pathErr1 = false, pathErr2 = false;
  try { env.extractJSON('['.repeat(50000)); } catch { pathErr1 = true; }
  try { env.extractJSON('[x'.repeat(10000)); } catch { pathErr2 = true; }
  const elapsedMs = Date.now() - t0;
  t('v25.2 extractJSON rejects pathological 50k bracket strings quickly without O(N^2) stall',
    pathErr1 && pathErr2 && elapsedMs < 500);

  // 5. geminiGenerationConfig protects Argon/Carbon >= 65536 while honoring 16384/32768 on Hydrogen/Neon
  const cfgArgon = env.geminiGenerationConfig('gemini-3.5-argon', { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: 'high' } });
  const cfgCarbon = env.geminiGenerationConfig('gemini-3.5-carbon', { maxOutputTokens: 32768, thinkingConfig: { thinkingLevel: 'high' } });
  const cfgHydro = env.geminiGenerationConfig('gemini-4-hydrogen', { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: 'low' } });
  const cfgNeon = env.geminiGenerationConfig('gemini-4-neon', { maxOutputTokens: 32768, thinkingConfig: { thinkingLevel: 'medium' } });
  t('v25.2 geminiGenerationConfig enforces >=65536 floor on Argon/Carbon while honoring 16384/32768 on Hydrogen/Neon',
    cfgArgon.maxOutputTokens >= 65536 && cfgCarbon.maxOutputTokens >= 65536 &&
    cfgHydro.maxOutputTokens === 16384 && cfgNeon.maxOutputTokens === 32768);

  // 6. itemRunPool aborts sibling worker via pool-scoped AbortController on fatal error
  let siblingAborted = false;
  let poolThrew = false;
  try {
    await env.itemRunPool([0, 1], 2, async (item, _idx, poolSig) => {
      if (item === 0) {
        await new Promise(r => setTimeout(r, 15));
        throw Object.assign(new Error('API quota exhausted'), { name: 'QuotaStop' });
      }
      await new Promise((resolve) => {
        if (poolSig && poolSig.aborted) { siblingAborted = true; resolve(); return; }
        const timer = setTimeout(resolve, 400);
        if (poolSig && typeof poolSig.addEventListener === 'function') {
          poolSig.addEventListener('abort', () => { siblingAborted = true; clearTimeout(timer); resolve(); }, { once: true });
        }
      });
    });
  } catch (e) {
    poolThrew = e && e.name === 'QuotaStop';
  }
  t('v25.2 itemRunPool aborts sibling workers via pool-scoped AbortController on fatal worker error',
    poolThrew && siblingAborted);

  // 7. itemParseAuditVerdict structured JSON FAIL + warns
  const vJsonFail = env.itemParseAuditVerdict(JSON.stringify({
    verdict: 'FAIL',
    criterion: 'Distractor Length',
    warns: [{ criterion: 'Stem Clarity', detail: 'Tighten wording' }],
  }));
  t('v25.2 itemParseAuditVerdict parses structured JSON FAIL verdict and warns cleanly',
    vJsonFail.status === 'FAIL' && vJsonFail.criterion === 'Distractor Length' &&
    vJsonFail.autoRepairable === true && vJsonFail.warns.length === 1 && vJsonFail.warns[0].criterion === 'Stem Clarity');

  // 8. itemParseAuditVerdict structured JSON Criterion 11 downgrade & Criterion 3 answer-accuracy guard
  const vJsonC11 = env.itemParseAuditVerdict(JSON.stringify({ verdict: 'FAIL', criterion: '11. Test Plan Alignment' }));
  const vJsonC3 = env.itemParseAuditVerdict(JSON.stringify({ verdict: 'FAIL', criterion: 'Answer Accuracy' }));
  t('v25.2 itemParseAuditVerdict enforces Criterion 11 downgrade and Criterion 3 non-autoRepairable on JSON verdicts',
    vJsonC11.status === 'PASS' && vJsonC11.warns.some(w => w.criterion === 'Test Plan Alignment') &&
    vJsonC3.status === 'FAIL' && vJsonC3.autoRepairable === false);

  // 9. itemParseAuditVerdict keeps plain-text fallback
  const vText = env.itemParseAuditVerdict('FAIL — Distractor Plausibility\nWARN Bias: avoid stereotype');
  t('v25.2 itemParseAuditVerdict preserves plain-text verdict fallback alongside JSON schema',
    vText.status === 'FAIL' && vText.criterion === 'Distractor Plausibility' && vText.autoRepairable === true && vText.warns.length === 1);

  // 10. Deterministic setId & 48-bit namespaced csId
  const kbA = { metadata: { course: 'NUR310', exam: 'Exam 1', concepts: ['Perfusion'] }, conditions: [{ id: 'c1', name: 'Heart Failure', concept: 'Perfusion', facts: [{ id: 'fact-1', text: 'Daily weights' }] }] };
  const kbB = { metadata: { course: 'NUR410', exam: 'Exam 1', concepts: ['Perfusion'] }, conditions: [{ id: 'c1', name: 'Heart Failure', concept: 'Perfusion', facts: [{ id: 'fact-1', text: 'Daily weights' }] }] };
  const caseSample = {
    title: 'Shared Case Title', condition: 'Heart Failure',
    stages: [{ stageNumber: 1, title: 'Admission', questions: [{ type: 'MCQ', stem: 'Q1?', options: [{ label: 'A', text: 'Yes' }, { label: 'B', text: 'No' }], correctAnswers: ['A'] }] }],
  };
  const outA1 = env.nclexProConvertCaseStudy(caseSample, kbA);
  const outA2 = env.nclexProConvertCaseStudy(caseSample, kbA);
  const outB = env.nclexProConvertCaseStudy(caseSample, kbB);
  t('v25.2 nclexProConvertCaseStudy emits deterministic setId and 48-bit course-namespaced csId',
    outA1.set.setId === outA2.set.setId &&
    outA1.items[0].csId === outA2.items[0].csId &&
    /^AI-CS-[0-9A-F]{12}$/.test(outA1.items[0].csId) &&
    outA1.items[0].csId !== outB.items[0].csId);

  // 11. ngBuildQuestionFactMap uses ngExplicitReferences (no anatomical C5 false match)
  const factMap = env.ngBuildQuestionFactMap([{
    p1: 'C5 | Heart Failure | fact-55\nC1 | Spinal Cord Injury | fact-11',
    p2: 'Q1: cites [C1]\nQ2: cites [C1]',
    p3: '1. A client with a C5 spinal cord injury arrives.\nA. Monitor airway\nB. Ambulate\n\n2. A client with dyspnea arrives.\nA. Elevate HOB\nB. Supine',
    p4: '1. ANSWER: A\nWhy A is correct: C5 injury compromises phrenic nerve (Source: C1).\n\n2. ANSWER: A\nWhy A is correct: Orthopnea relief (Source: C5).',
  }]);
  const q1Facts = factMap.get(1) || [];
  const q2Facts = factMap.get(2) || [];
  t('v25.2 ngBuildQuestionFactMap resolves explicit citations only so anatomical C5 does not pull C5 concept facts',
    q1Facts.includes('fact-11') && !q1Facts.includes('fact-55') && q2Facts.includes('fact-55'));

  // 12. Cloze blank validation rejects duplicate placeholders, multi-answer blank, and extra unmapped answers
  const badClozeCase = {
    title: 'Bad Cloze Validation', condition: 'Heart Failure',
    stages: [{
      stageNumber: 1, title: 'S1',
      questions: [
        // Duplicate {{D1}} placeholder
        {
          type: 'Cloze', stem: 'Check {{D1}} and repeat {{D1}}.',
          options: [{ label: 'A', group: 'D1', text: 'K+' }, { label: 'B', group: 'D1', text: 'Na+' }],
          correctAnswers: ['A'],
        },
        // Two answers in same blank D1
        {
          type: 'Cloze', stem: 'Give {{D1}} for {{D2}}.',
          options: [{ label: 'A', group: 'D1', text: 'Lasix' }, { label: 'B', group: 'D1', text: 'Bumex' }, { label: 'C', group: 'D2', text: 'Edema' }, { label: 'D', group: 'D2', text: 'Fever' }],
          correctAnswers: ['A', 'B', 'C'],
        },
        // Valid 2-blank Cloze
        {
          type: 'Cloze', stem: 'Give {{D1}} for {{D2}}.',
          options: [{ label: 'A', group: 'D1', text: 'Lasix' }, { label: 'B', group: 'D1', text: 'NS' }, { label: 'C', group: 'D2', text: 'Edema' }, { label: 'D', group: 'D2', text: 'Fever' }],
          correctAnswers: ['A', 'C'],
        },
      ],
    }],
  };
  const clozeRes = env.nclexProConvertCaseStudy(badClozeCase, kbA);
  t('v25.2 Cloze converter rejects duplicate placeholders & multi-answer blanks while keeping valid Cloze',
    clozeRes.items.length === 1 && clozeRes.skipped === 2 && clozeRes.items[0].t === 'ngn_cloze');

  // 13. Null-prototype NCLEX_PRO_TRAP_TAG_MAP & consolidated nclexProCanonBucket
  t('v25.2 NCLEX_PRO_TRAP_TAG_MAP uses null prototype and nclexProCanonBucket normalizes legacy & new buckets',
    Object.getPrototypeOf(env.NCLEX_PRO_TRAP_TAG_MAP) === null &&
    env.NCLEX_PRO_TRAP_TAG_MAP['constructor'] === undefined &&
    env.nclexProCanonBucket('BriefPatho') === 'Patho' &&
    env.nclexProCanonBucket('Treatments') === 'Treat' &&
    env.nclexProCanonBucket('Tests') === 'Analyze' &&
    env.nclexProCanonBucket('unknown_b', { fallback: 'Other' }) === 'Other');

  // 14. FSRS-7 w[32] sign fix & version < 4 diffDecayDelta guard in NSS
  const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
  const revTs = new Date(nowMs - 10 * 86400000).toISOString();
  const rD9 = env.nclexProFsrsRetrievability({ sLong: 10, sShort: 8, difficulty: 9, lastReviewTs: revTs }, nowMs, 0, { version: 4, presets: {} });
  const rD2 = env.nclexProFsrsRetrievability({ sLong: 10, sShort: 8, difficulty: 2, lastReviewTs: revTs }, nowMs, 0, { version: 4, presets: {} });
  const rV3 = env.nclexProFsrsRetrievability({ sLong: 10, sShort: 8, difficulty: 9, lastReviewTs: revTs, presetId: 'general' }, nowMs, 0, { version: 3, presets: { general: { diffDecayDelta: 0.10 } } });
  const rV4 = env.nclexProFsrsRetrievability({ sLong: 10, sShort: 8, difficulty: 9, lastReviewTs: revTs, presetId: 'general' }, nowMs, 0, { version: 4, presets: { general: { diffDecayDelta: 0.10 } } });
  t('v25.2 NSS nclexProFsrsRetrievability satisfies R(D=9) < R(D=2), ignores v3 diffDecayDelta, and applies v4 diffDecayDelta',
    rD9 < rD2 && Math.abs(rV3 - rD9) < 1e-12 && rV4 < rD9);

  // 15. davis-transcribe-test.js sums cachedContentTokenCount across CONTINUATION hops
  const davisMod = require(path.join(__dirname, '..', 'davis-transcribe-test.js'));
  let hop = 0;
  const mockResponses = [
    {
      candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-1', content: { parts: [{ text: '{"face":"front","category":"Med",' }] } }],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 20, totalTokenCount: 120 },
    },
    {
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '"cardNumber":"7","sections":[],"numerics":[],"overallLegibility":"clean"}' }] } }],
      usageMetadata: { promptTokenCount: 50, cachedContentTokenCount: 35, candidatesTokenCount: 30, totalTokenCount: 80 },
    },
  ];
  const transcriber = davisMod.createTranscriber(
    { live: true, dryRun: false, model: 'gemini-4-hydrogen', level: 'low', rpm: 0, retryms: 1 },
    'DAVIS_PROMPT', 'cli-key',
    {
      statFile: () => ({ size: 128 }),
      readFile: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      sleep: async () => {},
      fetch: async () => ({ ok: true, status: 200, json: async () => mockResponses[hop++] }),
    }
  );
  const obs = { attempts: 0 };
  await transcriber('card.png', obs);
  t('v25.2 davis-transcribe-test sums cachedContentTokenCount across CONTINUATION hops',
    obs.usage && obs.usage.cachedContentTokenCount === 75 && obs.usage.promptTokenCount === 150 && obs.usage.totalTokenCount === 200);

  // 16. extractJSON rejects truncated numeric roots (1., 1.2e+, 1e, unfenced/fenced) & >64-space indented truncated roots
  const truncCases = [
    '{"a": {"nested": 1}, "b": 1.',
    '{"a": {"nested": 1}, "b": 1.2e+',
    '{"a": {"nested": 1}, "b": 1e',
    '{"a": {"nested": 1}, "b": -',
    '```json\n{"a": {"nested": 1}, "b": 1.',
    '```json\n{"a": {"nested": 1}, "b": 1.\n```',
    '{' + ' '.repeat(80) + '"a": {"nested": 1}, "b": 2',
  ];
  const allTruncCaught = truncCases.every((inp) => {
    try { env.extractJSON(inp); return false; }
    catch (e) { return Boolean(e && e.truncatedRoot === true); }
  });
  const proseRecovered2 = env.extractJSON('[1, First item\n{"a": 1}');
  t('v25.2 extractJSON throws truncatedRoot on truncated numeric/fenced/indented roots while keeping prose recovery',
    allTruncCaught && Boolean(proseRecovered2 && proseRecovered2.a === 1));

  // 17. itemParseAuditVerdict preserves detail on JSON FAIL verdicts and blocks Criterion 11 downgrade when detail names Criterion 1-10 / Answer Accuracy
  const vFailDetail = env.itemParseAuditVerdict(JSON.stringify({
    verdict: 'FAIL',
    criterion: 'Distractor Plausibility',
    detail: 'Option D is absurdly implausible',
  }));
  const vFailCompoundC11 = env.itemParseAuditVerdict(JSON.stringify({
    verdict: 'FAIL',
    criterion: '11. Test Plan Alignment',
    detail: 'Also fails Answer Accuracy because option B is unsupported',
  }));
  t('v25.2 itemParseAuditVerdict preserves JSON FAIL detail and blocks Criterion 11 downgrade & autoRepair when detail cites Answer Accuracy',
    vFailDetail.status === 'FAIL' && vFailDetail.detail === 'Option D is absurdly implausible' && vFailDetail.autoRepairable === true &&
    vFailCompoundC11.status === 'FAIL' && vFailCompoundC11.autoRepairable === false && vFailCompoundC11.detail.includes('Answer Accuracy'));
};
