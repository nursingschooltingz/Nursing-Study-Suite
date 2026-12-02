'use strict';

// v25.1 Tighter Integration (Spiral Metadata, Concept Bridges, Baseline Reuse,
// Anki Registry Dedup, RN-Exam Firewall KB Compiler, /api/ai-kb 409 Merge, & Prescription v2).
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');

module.exports = async function runV251SpiralIntegrationTests(S, t) {
  const repoRoot = path.resolve(__dirname, '..');
  const kbSrc = fs.readFileSync(path.join(repoRoot, 'src', 'core', '03-kb-engine.js'), 'utf8');
  const ankiSrc = fs.readFileSync(path.join(repoRoot, 'src', 'core', '04-anki-engine.js'), 'utf8');
  const syncSrc = fs.readFileSync(path.join(repoRoot, 'src', 'core', '09-nclex-pro-sync.js'), 'utf8');

  // Confirm built HTML bundle S contains all new v25.1 symbols
  t('Built HTML contains kbDeriveConceptBridges & kbImportConceptBaselines', S.includes('kbDeriveConceptBridges') && S.includes('kbImportConceptBaselines'));
  t('Built HTML contains ankiBuildQuarterExportTag & ankiCheckBaselineRegistry', S.includes('ankiBuildQuarterExportTag') && S.includes('ankiCheckBaselineRegistry'));
  t('Built HTML contains KB compiler, /api/ai-kb sync, & Anki prescription bridge', S.includes('nclexProCompileKbBrief') && S.includes('nclexProSyncKbToCloud') && S.includes('nclexProApplyPrescriptionToAnki'));

  const KB = new Function(
    'indexedDB', 'localStorage', 'crypto',
    kbSrc + '\nreturn {KB_ACUITY_TIERS,kbNormalizeQuarter,kbNormalizeAcuityTier,kbNormalizeExamBlock,mergeLatteParts,kbNormalizeImported,kbFactView,kbCollectScopeCatalog,kbDeriveConceptBridges,kbImportConceptBaselines,kbProjectExamTraps,kbSlug,kbSourceText,kbDigest};'
  )(undefined, { getItem: () => null, setItem: () => {}, removeItem: () => {} }, webcrypto);

  const makeLs = () => {
    const m = new Map();
    return {
      m,
      getItem: k => (m.has(String(k)) ? m.get(String(k)) : null),
      setItem: (k, v) => m.set(String(k), String(v)),
      removeItem: k => m.delete(String(k)),
    };
  };

  const buildSync = (fetchFn, lsObj = makeLs()) => new Function(
    'crypto', 'fetch', 'Blob', 'Response', 'DecompressionStream', 'CompressionStream', 'TextEncoder', 'TextDecoder', 'btoa', 'atob',
    'kbFactView', 'kbDigest', 'kbCollectScopeCatalog', 'kbDeriveConceptBridges', 'kbProjectExamTraps', 'kbSlug', 'kbSourceText',
    'kbNormalizeQuarter', 'kbNormalizeAcuityTier', 'kbNormalizeExamBlock',
    'URL', 'localStorage', 'nclexSplitStemOptions',
    syncSrc + '\nreturn {nclexProKbMeta,nclexProCompileKbBrief,nclexProBuildKbBriefExportJson,nclexProSyncKbToCloud,nclexProPullWeakTagPrescription,nclexProConvertAnkiDeck,nclexProConvertCaseStudy,nclexProAnalyzeWeakTagPrescription,nclexProApplyPrescriptionToCases,nclexProApplyPrescriptionToAnki,genLedgerLoadAnkiRegistry,genLedgerRecordAnkiRegistry,_genLedgerWriteStore,nclexProClearVaultKeyCache};'
  )(
    webcrypto,
    fetchFn || (async () => ({ ok: false, status: 404, json: async () => ({}) })),
    Blob, Response, DecompressionStream, CompressionStream, TextEncoder, TextDecoder,
    str => Buffer.from(str, 'binary').toString('base64'),
    b64 => Buffer.from(b64, 'base64').toString('binary'),
    KB.kbFactView, KB.kbDigest, KB.kbCollectScopeCatalog, KB.kbDeriveConceptBridges, KB.kbProjectExamTraps, KB.kbSlug, KB.kbSourceText,
    KB.kbNormalizeQuarter, KB.kbNormalizeAcuityTier, KB.kbNormalizeExamBlock,
    URL, lsObj,
    (qStr) => ({ stem: String(qStr || ''), options: [] })
  );

  const SYNC_REG = buildSync();
  const ANKI = new Function(
    'kbSourceText', 'kbFactView', 'kbProjectExamTraps', 'kbSlug', 'kbCollectScopeCatalog', 'kbNormalizeQuarter',
    'genLedgerLoadAnkiRegistry', 'genLedgerRecordAnkiRegistry',
    ankiSrc + '\nreturn {ankiFilterFactView,ankiSanitizeQuarterTag,ankiBuildQuarterExportTag,ankiComposeExportTags,ankiIsBaselineNote,ankiNoteContentHash,ankiCheckBaselineRegistry,ankiRecordBaselineRegistry,ankiExportText,ankiExportJson};'
  )(
    KB.kbSourceText, KB.kbFactView, KB.kbProjectExamTraps, KB.kbSlug, KB.kbCollectScopeCatalog, KB.kbNormalizeQuarter,
    SYNC_REG.genLedgerLoadAnkiRegistry, SYNC_REG.genLedgerRecordAnkiRegistry
  );

  // 1. Additive Spiral Metadata & Zero-Extra-Keys Legacy Parity
  const plainKb = KB.mergeLatteParts(
    [{ conditions: [{ id: 'c1', name: 'Asthma', facts: [{ id: 'fact-1', latteBucket: 'Look', text: 'Expiratory wheezing', tier: 1 }] }] }],
    'NUR101', 'Exam 1'
  );
  t('Plain KB emits zero extra spiral metadata keys', !('quarter' in plainKb.metadata) && !('acuityTier' in plainKb.metadata) && !('examBlock' in plainKb.metadata));

  const spiralKb = KB.mergeLatteParts([{
    conditions: [
      {
        id: 'cond-perfusion',
        name: 'Perfusion',
        entryRole: 'concept',
        concept: 'Perfusion',
        facts: [
          { id: 'fact-1', latteBucket: 'Patho', text: 'Cardiac output equals heart rate times stroke volume.', tier: 1, conceptScope: 'shared' },
          { id: 'fact-2', latteBucket: 'Treat', text: 'Reassess perfusion cues before titrating vasoactive infusions.', tier: 1, conceptScope: 'shared' },
          { id: 'fact-3', latteBucket: 'Patho', text: 'AGACNP Bridge: Frank-Starling preload curve shifts down with reduced contractility.', tier: 2, clinicalLayer: 'bridge', conceptScope: 'shared' },
        ],
      },
      {
        id: 'cond-adhf',
        name: 'Acute Decompensated Heart Failure',
        entryRole: 'exemplar',
        concept: 'Perfusion',
        relatedConcepts: ['Gas Exchange', 'Fluid and Electrolytes'],
        contrastPartners: ['COPD Exacerbation'],
        facts: [
          { id: 'fact-4', latteBucket: 'Patho', text: 'Left ventricular backup increases pulmonary capillary wedge pressure, impairing Gas Exchange.', tier: 1 },
          { id: 'fact-5', latteBucket: 'Look', text: 'Pink frothy sputum, crackles, orthopnea, and S3 gallop indicate acute pulmonary edema.', tier: 1, trapRole: 'twin-cue', contrastWith: 'COPD Exacerbation' },
          { id: 'fact-6', latteBucket: 'Analyze', text: 'BNP > 400 pg/mL and falling SpO2 confirm fluid overload compromising Gas Exchange.', tier: 1, trapRole: 'trend-slope' },
          { id: 'fact-7', latteBucket: 'Treat', text: 'Place in high-Fowler position and apply O2 first before IV furosemide.', tier: 1, trapRole: 'bedside-first' },
          { id: 'fact-8', latteBucket: 'Treat', text: 'Hold digoxin if apical pulse < 60 bpm or potassium < 3.5 mEq/L.', tier: 1, trapRole: 'hold-triangle' },
          { id: 'fact-9', latteBucket: 'Treat', text: 'AGACNP Bridge: Consider inotropic milrinone titration for low-output cardiogenic shock.', tier: 2, clinicalLayer: 'bridge' },
        ],
      },
      {
        id: 'cond-copd',
        name: 'COPD Exacerbation',
        entryRole: 'exemplar',
        concept: 'Gas Exchange',
        relatedConcepts: ['Perfusion'],
        facts: [
          { id: 'fact-10', latteBucket: 'Patho', text: 'Chronic hypoxic pulmonary vasoconstriction causes cor pulmonale, impairing Perfusion.', tier: 1 },
          { id: 'fact-11', latteBucket: 'Look', text: 'Barrel chest, pursed-lip breathing, and target SpO2 88-92%.', tier: 1, trapRole: 'twin-cue', contrastWith: 'Acute Decompensated Heart Failure' },
        ],
      },
    ],
  }], 'NUR-210', 'Exam 1', null, { quarter: '2027q1', acuityTier: 'med surg', examBlock: 'Exam-1' });

  t('kbNormalizeQuarter normalizes 2027q1 -> 2027-Q1', spiralKb.metadata.quarter === '2027-Q1');
  t('kbNormalizeAcuityTier normalizes med surg -> Med-Surg', spiralKb.metadata.acuityTier === 'Med-Surg');
  t('mergeLatteParts preserves examBlock', spiralKb.metadata.examBlock === 'Exam-1');
  const reimportedWrap = KB.kbNormalizeImported(JSON.parse(JSON.stringify(spiralKb)));
  const reimported = reimportedWrap && reimportedWrap.kb ? reimportedWrap.kb : reimportedWrap;
  t('kbNormalizeImported round-trips spiral metadata cleanly', reimported.metadata.quarter === '2027-Q1' && reimported.metadata.acuityTier === 'Med-Surg' && reimported.metadata.examBlock === 'Exam-1');

  // 2. Deterministic Concept Bridge Derivation (Zero-LLM + Bidirectional + RN Firewall)
  const bridges = KB.kbDeriveConceptBridges(spiralKb);
  const perfToGas = bridges.find(b => b.sourceConcept === 'Perfusion' && b.targetConcept === 'Gas Exchange');
  t('kbDeriveConceptBridges derives Perfusion -> Gas Exchange bridge from ADHF', Boolean(perfToGas));
  t('Reciprocal relatedConcepts marks Perfusion <-> Gas Exchange as bidirectional', Boolean(perfToGas && perfToGas.directionality === 'bidirectional'));
  t('Bridge collects mechanismFactIds mentioning targetConcept', Boolean(perfToGas && perfToGas.mechanismFactIds.length >= 1));
  t('Bridge collects slopeRedFlagFactIds', Boolean(perfToGas && perfToGas.slopeRedFlagFactIds.length >= 1));
  t('Bridge strictly enforces RN-Exam Firewall (zero clinicalLayer:bridge facts)', Boolean(perfToGas && !perfToGas.cascadeFacts.some(cf => /AGACNP|milrinone/i.test(cf.text))));

  // 3. Cross-Quarter Concept Baseline Importer & Exact Deduplication
  const nextQuarterKb = KB.mergeLatteParts([{
    conditions: [{
      id: 'cond-shock',
      name: 'Cardiogenic Shock',
      entryRole: 'exemplar',
      concept: 'Perfusion',
      facts: [
        { id: 'fact-1', latteBucket: 'Patho', text: 'Cardiac output equals heart rate times stroke volume.', tier: 1 },
        { id: 'fact-2', latteBucket: 'Look', text: 'MAP < 65 mmHg with cool mottled extremities and lactate > 4 mmol/L.', tier: 1 },
      ],
    }],
  }], 'NUR-410', 'Critical Care', null, { quarter: '2027-Q3', acuityTier: 'Complex-Critical' });

  const importedRes = KB.kbImportConceptBaselines(nextQuarterKb, spiralKb, { sourceKbKey: 'kb_q1_src' });
  const inheritedConcept = importedRes.kb.conditions.find(c => c.entryRole === 'concept' && c.name === 'Perfusion');
  const shockAfter = importedRes.kb.conditions.find(c => c.name === 'Cardiogenic Shock');
  t('kbImportConceptBaselines imports parent Concept Overview baseline', importedRes.importedConcepts.length === 1 && Boolean(inheritedConcept));
  t('Inherited concept stamps inheritedFromKbKey & inheritedQuarter', Boolean(inheritedConcept && inheritedConcept.inheritedFromKbKey === 'kb_q1_src' && inheritedConcept.inheritedQuarter === '2027-Q1'));
  t('Exact duplicate baseline fact deduplicated out of sibling exemplar', importedRes.dedupedExemplarFacts === 1 && shockAfter.facts.length === 1);
  const allIds = importedRes.kb.conditions.flatMap(c => (c.facts || []).map(f => f.id));
  t('Fresh fact-N IDs assigned with zero ID collisions after baseline import', new Set(allIds).size === allIds.length);

  // 4. Anki Opt-In Quarter Tagging & Cross-Quarter Baseline Cloze Hash Registry
  const sampleCards = [
    { id: 'c1', keep: true, pipeCount: 2, tags: 'Tier::1 Nursing::PLATE::Patho Concept::Perfusion Scope::Overview', text: 'Cardiac output equals {{c1::HR x SV}}.', extra: 'Baseline concept rule.' },
    { id: 'c2', keep: true, pipeCount: 2, tags: 'Tier::1 Nursing::PLATE::Look Concept::Perfusion Condition::Acute_Decompensated_Heart_Failure', text: 'ADHF pink frothy sputum indicates {{c1::pulmonary edema}}.', extra: 'Exemplar delta cue.' },
  ];
  const legacyTxt = ANKI.ankiExportText(sampleCards, null, true, 'all', true, false, false, {});
  const quarterTxt = ANKI.ankiExportText(sampleCards, null, true, 'all', true, false, false, { quarterTag: '2027-Q1' });
  t('Unchecked quarterTag emits legacy Anki .txt with zero Quarter:: tags', legacyTxt.includes('pulmonary edema') && !legacyTxt.includes('Quarter::'));
  t('Opt-in quarterTag appends hierarchical Quarter::Concept::Ex:: tag', quarterTxt.includes('Quarter::2027Q1::Concept::Perfusion::Ex::Acute_Decompensated_Heart_Failure'));

  const h1 = ANKI.ankiNoteContentHash(sampleCards[0]);
  const h1Drift = ANKI.ankiNoteContentHash({ ...sampleCards[0], text: '  Cardiac   output equals {{c1::HR x SV}}.  ' });
  t('ankiNoteContentHash is deterministic across whitespace drift', Boolean(h1) && h1 === h1Drift);
  t('ankiIsBaselineNote distinguishes concept-overview baseline vs exemplar delta', ANKI.ankiIsBaselineNote(sampleCards[0]) && !ANKI.ankiIsBaselineNote(sampleCards[1]));
  const regStorage = makeLs();
  ANKI.ankiRecordBaselineRegistry(sampleCards, null, true, { quarter: '2026-Q4', kbKey: 'kb_old', storage: regStorage });
  const check = ANKI.ankiCheckBaselineRegistry(sampleCards, null, true, { kbKey: 'kb_new_q1', storage: regStorage });
  t('ankiCheckBaselineRegistry flags previously exported baseline card with prior quarter', check.duplicateCount === 1 && check.matchesByCardId.get('c1').quarter === '2026-Q4');
  const dedupedTxt = ANKI.ankiExportText(sampleCards, null, true, 'all', true, false, false, { skipCardIds: new Set(['c1']) });
  t('ankiExportText skips card IDs in exportTags.skipCardIds', !dedupedTxt.includes('HR x SV') && dedupedTxt.includes('pulmonary edema'));

  // 5. Relational KB Compiler (nclexProCompileKbBrief) & RN-Exam Firewall
  const SYNC = buildSync();
  const compiled = SYNC.nclexProCompileKbBrief(spiralKb);
  t('nclexProCompileKbBrief emits ai_kb_graph with spiral metadata', compiled.kind === 'ai_kb_graph' && compiled.meta.quarter === '2027-Q1' && compiled.meta.acuityTier === 'Med-Surg');
  t('Compiled concept baselinePlate includes RN facts only', Boolean(compiled.concepts.perfusion && compiled.concepts.perfusion.baselinePlate.Patho.length === 1));
  t('Concept bridge-layer note isolated in concepts.perfusion.npBridge', Boolean(compiled.concepts.perfusion.npBridge.length === 1 && /Frank-Starling/i.test(compiled.concepts.perfusion.npBridge[0].text)));
  const adhfEx = compiled.exemplars['acute-decompensated-heart-failure'];
  t('Exemplar links cleanly to parentConceptKey', Boolean(adhfEx && adhfEx.parentConceptKey === 'perfusion'));
  t('Exemplar clinicalLayer:bridge isolated in npBridge[]', Boolean(adhfEx && adhfEx.npBridge.length === 1 && /milrinone/i.test(adhfEx.npBridge[0].text)));
  t('RN-Exam Firewall keeps clinicalLayer:bridge out of deltaPlate and examTraps', Boolean(adhfEx && !JSON.stringify(adhfEx.deltaPlate).includes('milrinone') && !JSON.stringify(adhfEx.examTraps).includes('milrinone')));
  t('Compiled examTraps populates all 4 trap pillars', Boolean(adhfEx && adhfEx.examTraps.twinContrast.length >= 1 && adhfEx.examTraps.actionSplit.length >= 1 && adhfEx.examTraps.holdAndNever.length >= 1 && adhfEx.examTraps.slopeRedFlags.length >= 1));
  const stripped = SYNC.nclexProCompileKbBrief(spiralKb, { stripNpBridge: true });
  t('stripNpBridge:true strips all AGACNP bridge notes cleanly', stripped.meta.stripNpBridge === true && stripped.concepts.perfusion.npBridge.length === 0 && stripped.exemplars['acute-decompensated-heart-failure'].npBridge.length === 0);

  // 6. Real-Crypto /api/ai-kb Optimistic 409 Conflict Merge & LWW Tombstone Preservation
  {
    let serverBlob = { rev: 0, payload: null, updatedAt: null };
    let injectedConflict = false;
    const authSaltB64 = Buffer.alloc(32, 0x22).toString('base64');
    const encSaltB64 = Buffer.alloc(32, 0x33).toString('base64');
    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith('/api/meta')) {
        return { ok: true, status: 200, json: async () => ({ configured: true, kdfVersion: 2, authSalt: authSaltB64, encSalt: encSaltB64, iterations: 200000 }) };
      }
      if (u.endsWith('/api/ai-kb') && (!init.method || init.method === 'GET')) {
        return { ok: true, status: 200, json: async () => ({ ...serverBlob }) };
      }
      if (u.endsWith('/api/ai-kb') && init.method === 'PUT') {
        const body = JSON.parse(init.body);
        if (!injectedConflict) {
          injectedConflict = true;
          serverBlob = { rev: 1, payload: body.payload, updatedAt: new Date().toISOString() };
          return { ok: false, status: 409, json: async () => ({ conflict: true, current: { ...serverBlob } }) };
        }
        if (body.expectedRev !== serverBlob.rev) {
          return { ok: false, status: 409, json: async () => ({ conflict: true, current: { ...serverBlob } }) };
        }
        serverBlob = { rev: serverBlob.rev + 1, payload: body.payload, updatedAt: new Date().toISOString() };
        return { ok: true, status: 200, json: async () => ({ ok: true, rev: serverBlob.rev }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const S2 = buildSync(mockFetch);
    S2.nclexProClearVaultKeyCache();
    const res = await S2.nclexProSyncKbToCloud(spiralKb, { url: 'https://nclex-pro.example.workers.dev', passphrase: 'Test-Spiral-Sync-Passphrase!2027' });
    t('nclexProSyncKbToCloud survives HTTP 409 conflict and merges cleanly to rev 2', res.ok === true && res.rev === 2 && injectedConflict === true);
    t('Encrypted /api/ai-kb ciphertext leaks zero plaintext clinical data', Boolean(serverBlob.payload) && !String(serverBlob.payload).includes('furosemide') && !String(serverBlob.payload).includes('ADHF'));
  }

  // 7. Prescription v2 Analysis + Single-Exemplar Cascade Mode + Anki Prescription Bridge
  const rxV2 = {
    version: '2.0',
    kind: 'nclex_pro_weak_tag_prescription',
    quarter: '2027-Q1',
    examBlock: 'Exam-1',
    weakConditions: [{ name: 'Acute Decompensated Heart Failure', retrievabilityPct: 58, lapses: 3, leeches: 1, weakBuckets: ['Treat'], weakTraps: ['BedsideFirst'] }],
    weakConcepts: [{ name: 'Perfusion', accuracyPct: 62 }],
    weakBuckets: ['Treat', 'Look'],
    weakTraps: ['BedsideFirst', 'HoldTriangle'],
    weakFactIds: [{ kbKey: compiled.kbKey, factId: 'fact-7', isLeech: true, lapses: 3, retrievabilityPct: 52 }],
    conceptCri: [{ conceptKey: 'perfusion', name: 'Perfusion', criPct: 61, baselineHighAcuteDrop: true }],
    weakCjmms: [{ step: 'Take Actions', pct: 45, total: 6 }, { step: 'Prioritize Hypotheses', pct: 55, total: 4 }],
    weakBridges: [{ bridgeId: perfToGas.bridgeId, sourceConcept: 'Perfusion', targetConcept: 'Gas Exchange', triggerExemplarName: 'Acute Decompensated Heart Failure', pct: 40, total: 5 }],
    weakTrapsByPillar: { ActionSplit: 4, HoldNever: 2 },
  };
  const analyzed = SYNC.nclexProAnalyzeWeakTagPrescription(rxV2, { kb: spiralKb });
  t('nclexProAnalyzeWeakTagPrescription parses Prescription v2 weakCjmms', analyzed.version === '2.0' && analyzed.weakCjmms.length === 2);
  t('Matching weakBridges sets suggestedCaseMixMode = cascade', analyzed.matchedBridges.length >= 1 && analyzed.suggestedCaseMixMode === 'cascade');
  t('focusContextText injects weakest NCJMM step and Concept Bridge cascade', analyzed.focusContextText.includes('Take Actions') && analyzed.focusContextText.includes('Perfusion'));

  const caseState = {};
  SYNC.nclexProApplyPrescriptionToCases(analyzed, { unlockLeeches: true }, {
    setConditionId: v => { caseState.condId = v; },
    setCaseExtraConditionIds: v => { caseState.extraIds = v; },
    setCaseSelectedConcepts: v => { caseState.concepts = v; },
    setCaseRunMode: v => { caseState.runMode = v; },
    setCaseMixMode: v => { caseState.mixMode = v; },
    setCaseFocusContext: v => { caseState.focusContext = v; },
  });
  t('nclexProApplyPrescriptionToCases switches to cascade mode even on single matched exemplar when weakBridges exist', caseState.mixMode === 'cascade');

  const ankiState = {};
  const ankiApplied = SYNC.nclexProApplyPrescriptionToAnki(analyzed, { unlockLeeches: true }, {
    setConditionFilter: v => { ankiState.condFilter = v; },
    setAnkiTiers: v => { ankiState.tiers = v; },
    setIncludeTrapAudit: v => { ankiState.includeTrapAudit = v; },
    setRxTargetFactIds: v => { ankiState.targetFactIds = v; },
  });
  t('nclexProApplyPrescriptionToAnki scopes Anki generator and enables Trap Audit mode', ankiApplied.appliedConditions >= 1 && ankiState.includeTrapAudit === true && ankiState.condFilter.includes('Acute Decompensated Heart Failure'));

  const rawProgress = {
    questionHistory: {},
    flashcardSr: {},
    attemptLog: [
      { eid: 'a1', ts: '2027-01-10T10:00:00Z', qid: 1, c: ['perfusion'], k: ['acute decompensated heart failure'], bid: perfToGas.bridgeId, aq: 'Med-Surg', cj: 'Evaluate Outcomes', sc: 0, ok: false, tr: 'SlopeRedFlag', sec: 40 },
    ],
  };
  const analyzedRaw = SYNC.nclexProAnalyzeWeakTagPrescription(rawProgress, { kb: spiralKb });
  const analyzedSpiralOnly = SYNC.nclexProAnalyzeWeakTagPrescription({
    questionHistory: {},
    spiralTotals: { ncjmm: { 'Evaluate Outcomes': { c: 1, t: 5 } }, trapPillars: { SlopeRedFlag: { misses: 3, total: 4 } } },
  }, { kb: spiralKb });
  t('Raw /api/progress fallback extracts weakCjmms, matchedBridges, and weakTrapsByPillar',
    analyzedRaw.weakCjmms.some(x => x.step === 'Evaluate Outcomes') &&
    analyzedRaw.matchedBridges.length === 1 &&
    analyzedRaw.weakTrapsByPillar.SlopeRedFlag === 1 &&
    analyzedSpiralOnly.weakTrapsByPillar.SlopeRedFlag === 3
  );

  // 8. Ledger ankiRegistry Persistence & Empty-Omission Parity
  const ls = makeLs();
  const S3 = buildSync(null, ls);
  t('Empty ledger starts with empty ankiRegistry', Object.keys(S3.genLedgerLoadAnkiRegistry(ls)).length === 0);
  S3.genLedgerRecordAnkiRegistry([{ hash: h1, quarter: '2026-Q4', kbKey: 'kb_q4', concept: 'Perfusion', exportedAt: '2026-11-15T00:00:00Z' }], ls);
  const loadedReg = S3.genLedgerLoadAnkiRegistry(ls);
  t('genLedgerRecordAnkiRegistry persists and reloads ankiRegistry cleanly', Boolean(loadedReg[h1] && loadedReg[h1].quarter === '2026-Q4'));

  // 9. Hardening Regressions (Multi-Condition Anki Filter, Earliest Registry Provenance, Override Firewall & Bridge-Only Stripping)
  S3.genLedgerRecordAnkiRegistry([{ hash: h1, quarter: '2027-Q1', kbKey: 'kb_q1', concept: 'Perfusion', exportedAt: '2027-01-20T00:00:00Z' }], ls);
  const afterReexport = S3.genLedgerLoadAnkiRegistry(ls);
  t('genLedgerRecordAnkiRegistry preserves earliest quarter/kbKey provenance on re-export', Boolean(afterReexport[h1] && afterReexport[h1].quarter === '2026-Q4' && afterReexport[h1].kbKey === 'kb_q4'));

  const multiAnkiView = ANKI.ankiFilterFactView(KB.kbFactView(spiralKb), 'Acute Decompensated Heart Failure, COPD Exacerbation', 'all');
  t('ankiFilterFactView matches all conditions in comma-separated Prescription v2 query', multiAnkiView.conditions.length === 2 && multiAnkiView.conditions.some(c => c.name === 'Acute Decompensated Heart Failure') && multiAnkiView.conditions.some(c => c.name === 'COPD Exacerbation'));

  const deiKb = KB.mergeLatteParts([{
    conditions: [
      { id: 'c-dei', name: 'Diversity, Equity, and Inclusion', facts: [{ id: 'fact-1', latteBucket: 'Educate', text: 'Use certified medical interpreters.', tier: 1 }] },
      { id: 'c-eq', name: 'Health Equity Policy', facts: [{ id: 'fact-2', latteBucket: 'Educate', text: 'Community screening reduces disparities.', tier: 1 }] },
    ],
  }], 'NUR101', 'Exam 1');
  const deiFiltered = ANKI.ankiFilterFactView(KB.kbFactView(deiKb), 'Diversity, Equity, and Inclusion', 'all');
  t('ankiFilterFactView preserves exact single-query matching for condition names containing commas', deiFiltered.conditions.length === 1 && deiFiltered.conditions[0].name === 'Diversity, Equity, and Inclusion');

  const ankiFocusState = {};
  SYNC.nclexProApplyPrescriptionToAnki(analyzed, { unlockLeeches: true }, {
    setConditionFilter: v => { ankiFocusState.condFilter = v; },
    setOutcomes: v => { ankiFocusState.outcomes = v; },
    setFocusContext: v => { ankiFocusState.focusContext = v; },
    setIncludeTrapAudit: v => { ankiFocusState.includeTrapAudit = v; },
    setRxTargetFactIds: v => { ankiFocusState.targetFactIds = v; },
  });
  t('nclexProApplyPrescriptionToAnki forwards outcomes, NCJMM focusContext, and leech fact IDs', Boolean(ankiFocusState.outcomes && ankiFocusState.focusContext && ankiFocusState.focusContext.includes('Take Actions (45%)') && ankiFocusState.focusContext.includes('fact-7')));

  const overrideBridgeKb = {
    ...spiralKb,
    conceptBridges: [{
      sourceConcept: 'Perfusion',
      targetConcept: 'Gas Exchange',
      triggerExemplarName: 'Manual Override',
      cascadeFacts: [
        { factId: 'fact-rn', bucket: 'Patho', text: 'RN pulmonary congestion cue.', tier: 1 },
        { factId: 'fact-np', bucket: 'Treat', text: 'AGACNP milrinone titration override.', tier: 2, clinicalLayer: 'bridge' },
      ],
    }],
  };
  const overrideBridges = KB.kbDeriveConceptBridges(overrideBridgeKb);
  const manualBr = overrideBridges.find(b => b.triggerExemplarName === 'Manual Override');
  t('kbDeriveConceptBridges strips clinicalLayer:bridge facts from explicit conceptBridges overrides', Boolean(manualBr && manualBr.cascadeFacts.length === 1 && !JSON.stringify(manualBr.cascadeFacts).includes('milrinone')));

  const bridgeOnlyKb = KB.mergeLatteParts([{
    conditions: [
      { id: 'c-np', name: 'Bridge Only Disorder', entryRole: 'exemplar', concept: 'Perfusion', facts: [{ id: 'fact-1', latteBucket: 'Patho', text: 'AGACNP exclusive mechanism.', tier: 2, clinicalLayer: 'bridge' }] },
      { id: 'c-rn', name: 'RN Disorder', entryRole: 'exemplar', concept: 'Perfusion', facts: [{ id: 'fact-2', latteBucket: 'Look', text: 'RN clinical cue.', tier: 1 }] },
    ],
  }], 'NUR-410', 'Bridge Test');
  const strippedBridgeOnly = SYNC.nclexProCompileKbBrief(bridgeOnlyKb, { stripNpBridge: true });
  t('nclexProCompileKbBrief omits empty bridge-only ghost exemplar when stripNpBridge is true', !('bridge-only-disorder' in strippedBridgeOnly.exemplars) && 'rn-disorder' in strippedBridgeOnly.exemplars && !strippedBridgeOnly.concepts.perfusion.exemplarKeys.includes('bridge-only-disorder'));

  // 10. Production Hardening Regressions (rxTargetFactIds, CLI CONTINUATION/blockReason, Token Scrubbing, Ledger Sync & SW Asset Fallback)
  const leechKb = KB.mergeLatteParts([{
    conditions: [{
      id: 'c-leech', name: 'Sepsis', entryRole: 'exemplar', concept: 'Perfusion',
      facts: [
        { id: 'fact-leech-rn', latteBucket: 'Look', text: 'Lactate > 2 mmol/L signals tissue hypoperfusion.', tier: 1 },
        { id: 'fact-normal-rn', latteBucket: 'Look', text: 'Document routine intake and output.', tier: 1 },
        { id: 'fact-trap-rn', latteBucket: 'Treat', trapRole: 'bedside-first', text: 'Do not delay broad-spectrum antibiotics waiting for culture growth.', tier: 1, safetyCritical: true },
        { id: 'fact-leech-np', latteBucket: 'Treat', text: 'AGACNP central venous ScvO2 catheter titration.', tier: 2, clinicalLayer: 'bridge' },
      ],
    }],
  }], 'NUR-320', 'Exam 3');
  const [fLeechRn, fNormalRn, fTrapRn, fLeechNp] = leechKb.conditions[0].facts;
  const leechFiltered = ANKI.ankiFilterFactView(KB.kbFactView(leechKb), '', 'traps', [fLeechRn.id, fLeechNp.id]);
  const leechIds = (leechFiltered.conditions[0]?.facts || []).map(f => f.id);
  t('ankiFilterFactView with targetFactIds retains targeted RN leech facts under partial scope while enforcing RN-Exam Firewall',
    leechIds.includes(fLeechRn.id) && leechIds.includes(fTrapRn.id) &&
    !leechIds.includes(fNormalRn.id) && !leechIds.includes(fLeechNp.id));

  // CLI CONTINUATION auto-resume & non-STOP/blockReason guards (neia-retest.js & davis-transcribe-test.js)
  const neiaCli = require('../neia-retest');
  const davisCli = require('../davis-transcribe-test');
  {
    const neiaBodies = [];
    let neiaCalls = 0;
    const neiaCont = neiaCli.createAuditCaller(
      { live: true, dryRun: false, model: 'gemini-4-neon', level: 'high', rpm: 0, retryms: 10 },
      'cli-key',
      {
        sleep: async () => {},
        fetch: async (_u, init) => {
          neiaCalls++;
          neiaBodies.push(JSON.parse(init.body));
          if (neiaCalls === 1) {
            return {
              ok: true, status: 200,
              json: async () => ({
                candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-neia-2', content: { parts: [{ text: 'PASS' }] } }],
                usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, thoughtsTokenCount: 5 },
              }),
            };
          }
          return {
            ok: true, status: 200,
            json: async () => ({
              candidates: [{ finishReason: 'STOP', content: { parts: [{ text: ' — complete' }] } }],
              usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 8, thoughtsTokenCount: 3 },
            }),
          };
        },
      }
    );
    const neiaObs = { attempts: 0 };
    const neiaOut = await neiaCont('RUBRIC\n\n═══ THE CASE, AS THE STUDENT SEES IT ═══\nSTEM: Q', neiaObs);
    t('neia-retest createAuditCaller follows CONTINUATION hops via continuationToken and sums usage',
      neiaCalls === 2 && neiaBodies[1].continuationToken === 'tok-neia-2' &&
      neiaOut.text === 'PASS — complete' && neiaOut.tokensIn === 200 && neiaOut.tokensOut === 18 && neiaOut.tokensThought === 8);

    const expectNeiaReject = async payload => {
      const c = neiaCli.createAuditCaller(
        { live: true, dryRun: false, model: 'gemini-4-neon', level: 'high', rpm: 0, retryms: 10 },
        'cli-key',
        { sleep: async () => {}, fetch: async () => ({ ok: true, status: 200, json: async () => payload }) }
      );
      try { await c('RUBRIC\n\n═══ THE CASE, AS THE STUDENT SEES IT ═══\nSTEM: Q', { attempts: 0 }); return false; }
      catch { return true; }
    };
    const neiaBlockedRej = await expectNeiaReject({ promptFeedback: { blockReason: 'SAFETY' }, candidates: [] });
    const neiaSafetyRej = await expectNeiaReject({ candidates: [{ finishReason: 'SAFETY', content: { parts: [{ text: 'PASS' }] } }] });
    const neiaContNoTokRej = await expectNeiaReject({ candidates: [{ finishReason: 'CONTINUATION', content: { parts: [{ text: 'PASS' }] } }] });
    t('neia-retest createAuditCaller rejects promptFeedback.blockReason and non-STOP/tokenless CONTINUATION',
      neiaBlockedRej && neiaSafetyRej && neiaContNoTokRej);
  }
  {
    const davisBodies = [];
    let davisCalls = 0;
    const davisCont = davisCli.createTranscriber(
      { live: true, dryRun: false, model: 'gemini-4-hydrogen', level: 'low', rpm: 0, retryms: 10 },
      'DAVIS_PROMPT', 'cli-key',
      {
        statFile: () => ({ size: 128 }),
        readFile: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        sleep: async () => {},
        fetch: async (_u, init) => {
          davisCalls++;
          davisBodies.push(JSON.parse(init.body));
          if (davisCalls === 1) {
            return {
              ok: true, status: 200,
              json: async () => ({
                candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-davis-2', content: { parts: [{ text: '{"face":"front","category":"Med",' }] } }],
                usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 20 },
              }),
            };
          }
          return {
            ok: true, status: 200,
            json: async () => ({
              candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '"cardNumber":"7","sections":[],"numerics":[],"overallLegibility":"clean"}' }] } }],
              usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 15 },
            }),
          };
        },
      }
    );
    const davisObs = { attempts: 0 };
    const davisOut = await davisCont('card.png', davisObs);
    t('davis-transcribe-test createTranscriber follows CONTINUATION hops via continuationToken into valid JSON',
      davisCalls === 2 && davisBodies[1].continuationToken === 'tok-davis-2' &&
      davisOut.cardNumber === '7' && davisObs.usage && davisObs.usage.promptTokenCount === 160 && davisObs.usage.candidatesTokenCount === 35);

    const expectDavisReject = async payload => {
      const c = davisCli.createTranscriber(
        { live: true, dryRun: false, model: 'gemini-4-hydrogen', level: 'low', rpm: 0, retryms: 10 },
        'DAVIS_PROMPT', 'cli-key',
        {
          statFile: () => ({ size: 128 }),
          readFile: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
          sleep: async () => {},
          fetch: async () => ({ ok: true, status: 200, json: async () => payload }),
        }
      );
      try { await c('card.png', { attempts: 0 }); return false; }
      catch { return true; }
    };
    const davisBlockedRej = await expectDavisReject({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' }, candidates: [] });
    const davisRecitRej = await expectDavisReject({ candidates: [{ finishReason: 'RECITATION', content: { parts: [{ text: '{}' }] } }] });
    const davisContNoTokRej = await expectDavisReject({ candidates: [{ finishReason: 'CONTINUATION', content: { parts: [{ text: '{' }] } }] });
    t('davis-transcribe-test createTranscriber rejects promptFeedback.blockReason and non-STOP/tokenless CONTINUATION',
      davisBlockedRej && davisRecitRej && davisContNoTokRej);
  }

  // nclexProPullWeakTagPrescription scrubs derived session.token from thrown error messages
  {
    let leakedTok = '';
    const pullSync = buildSync(async (url, init = {}) => {
      if (String(url).endsWith('/api/meta')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            configured: true, kdfVersion: 2, iterations: 200000,
            authSalt: Buffer.alloc(32, 11).toString('base64'),
            encSalt: Buffer.alloc(32, 22).toString('base64'),
          }),
        };
      }
      leakedTok = new Headers(init.headers || {}).get('X-Vault-Token') || '';
      throw new Error('Upstream rejected token ' + leakedTok);
    });
    let scrubbedErr = null;
    try {
      await pullSync.nclexProPullWeakTagPrescription({ url: 'https://nclex.example', passphrase: 'My-Vault-Passphrase!2027' });
    } catch (e) { scrubbedErr = e; }
    t('nclexProPullWeakTagPrescription scrubs derived session.token from thrown errors',
      Boolean(scrubbedErr && leakedTok.length >= 16 && !scrubbedErr.message.includes(leakedTok) && scrubbedErr.message.includes('[redacted]')));
  }

  // App-shell syncCanonicalLedger preserves ankiRegistry when byKb is empty & AnkiGenerator wires reactive registry + export recording
  {
    const appShellSrc = fs.readFileSync(path.join(repoRoot, 'src', 'ui', '05-app-shell.jsx'), 'utf8');
    const ankiUiSrc = fs.readFileSync(path.join(repoRoot, 'src', 'ui', '03-priority-and-anki-tools.jsx'), 'utf8');
    const lsReg = makeLs();
    const S4 = buildSync(null, lsReg);
    S4._genLedgerWriteStore({ schemaVersion: 1, byKb: {}, ankiRegistry: { hash_only: { quarter: '2027-Q1', kbKey: 'kb_q1', concept: 'Perfusion', exportedAt: '2027-01-01T00:00:00Z' } } }, '', undefined, null);
    const hydratedOnlyReg = S4.genLedgerLoadAnkiRegistry(lsReg);
    t('syncCanonicalLedger delegates to _genLedgerWriteStore (preserving ankiRegistry when byKb is empty) and AnkiGenerator subscribes/records exports reactively',
      Boolean(hydratedOnlyReg.hash_only && hydratedOnlyReg.hash_only.quarter === '2027-Q1') &&
      appShellSrc.includes('_genLedgerWriteStore(lRes.ledger') &&
      ankiUiSrc.includes('genLedgerSubscribe') &&
      ankiUiSrc.includes('recordExportedBaselines') &&
      ankiUiSrc.includes('onExported={recordExportedBaselines}'));
  }

  // build.mjs SW falls back to caches.match(cacheKey) for hashed /assets/* & checkOnly detects stale assets
  {
    const buildSrc = fs.readFileSync(path.join(repoRoot, 'scripts', 'build.mjs'), 'utf8');
    t('scripts/build.mjs SW retains offline fallback for hashed /assets/* and checkOnly enforces zero stale assets',
      buildSrc.includes("if (cachePath.startsWith('/assets/'))") &&
      buildSrc.includes('const prevHit = await caches.match(cacheKey);') &&
      buildSrc.includes('Stale file(s) in cloudflare-app/public/assets/'));
  }
};
