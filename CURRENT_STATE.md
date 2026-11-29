# Current maintainer state

## v24.0 Path 2 ESBuild Dual Output + Option C Encrypted Cloudflare PWA + Production Hardening (2026-11-28)

The canonical standalone offline HTML is `Nursing-Study-Suite v24.0.html` (built deterministically from `src/` via `node scripts/build.mjs`), paired with the strict-CSP minified Cloudflare Workers PWA in `cloudflare-app/`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Modular `src/` + Self-Hosted Runtime (`scripts/build.mjs`).** Eliminates runtime `@babel/standalone`, `'unsafe-eval'`, the 500 KB Babel ceiling, and all external runtime CDNs (`cdnjs.cloudflare.com`, `cdn.jsdelivr.net`). Bundles self-hosted `react@18.3.1`, `react-dom@18.3.1`, `marked@15.0.12`, `dompurify@3.5.0`, and `pdfjs-dist@4.10.38` (>= `4.2.67`, fixing CVE-2024-4367 at the library level while preserving `isEvalSupported: false`).
- **Option C Dedicated Encrypted Study Suite Cloudflare Worker (`cloudflare-app/`).** Independent Vault v2 passphrase (fail-closed HTTP `503` until initialized via `node scripts/set_passphrase.mjs`), DO SQLite chunked AES-256-GCM encrypted sync for per-KB blobs, Generation Ledger, and non-secret Settings, dynamic pinned CSP, and authenticated `/api/config` for `NCLEX_PRO_ORIGIN`. Gemini API keys remain strictly in `sessionStorage` and are never persisted or uploaded.
- **P0–P2 Production Hardening & Cross-Repo Wire Parity.** Adds Carbon `thinkingLevel` guards, O(N) SSE parsing, per-hop continuation retries, per-key `store:false` cache scoping, safety-critical Bridge Tier-1 floor, `kbFactView` WeakMap witness caching, O(S) `cdDelta`/`cdInherit` clinicalData compaction, canonical trap tag alignment, null-prototype tombstones, 32 MB gunzip bomb cap, exact `<1e-9` FSRS-7 dual-trace retrievability parity with NCLEX Pro, PUT 401 key-cache eviction, `sessionStorage` redaction, and block-ordered AST + non-empty clinical fixture `bootSmoke`.

## v23.4 NCLEX Pro Vault v2 E2E Sync Upgrade (2026-11-28)

The canonical application is `Nursing-Study-Suite v23.4.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **NCLEX Pro Vault v2 session & endpoint-bound sync (`nclexProVaultSession`, `nclexProSyncToCloud`, `nclexProSyncFlashcardsToCloud`, `nclexProPullWeakTagPrescription`).** Validates `/api/meta` (`kdfVersion === 2`, integer `iterations` in `[200000, 2000000]`, distinct `>= 16`-byte salts), applies domain-separated PBKDF2-SHA256 salts (`nclex-auth-v2:` / `nclex-enc-v2:`), binds endpoint-specific AES-GCM `additionalData` (`nclex-v2:progress:v2`, `nclex-v2:ai_bank:v1`, `nclex-v2:ai_flashcards:v1`), handles gzip-compressed (`0x1f 0x8b`) and uncompressed UTF-8 v2 sync blobs via `CompressionStream`/`DecompressionStream`, guards `expectedRev` to non-negative integers, and sends `encVer: 2` on PUT uploads.
- **Verification.** `node verify-repo.js` passes **4,251 assertions (`0 failed`)** (4 new live behavioral assertions across `tools/nclex-pro-sync-tests.js` and `tools/v22-6-fsrs-prescription-tests.js`, plus v2 vault fixture updates in `tools/v22-5-suite-and-sync-tests.js` and `CompressionStream` added to `verify-repo.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` well under `500 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

## v23.3 Ordering Answer Normalizer, Validator & NCLEX Pro Sync Fix (2026-11-24)

The application was `Nursing-Study-Suite v23.3.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Sequential `1..n` ordinal-prefixed arrow ordering answers & full-sentence periods (`ngCanonicalOrderingAnswers`, `ngOrderingAnswers`, `nclexProConvertWorksheet`).** Fixes false-positive `Ordering answer must use every presented step exactly once` failures when the model outputs a verbatim arrow-separated ordering key prefixed with sequential `1. `, `2. `, `3. `, `4. ` (or `1)`, `(1)`, `Step 1:`) or when full-sentence steps end in a trailing period, while preserving the v17.15 safety contract that rejects non-sequential/rank inline numbers (`2. Alpha -> 3. Beta -> 1. Gamma`) and inconsistent numbering. Also updates `nclexProConvertWorksheet` to resolve Ordering items via `ngOrderingAnswers` first so canonical arrow-separated and sequential-ordinal answers map to exact 0-based indices instead of matching index `0` on line-by-line scan.
- **Verification.** `node verify-repo.js` passes **4,247 assertions (`0 failed`)** (4 new behavioral assertions across `tools/worksheet-remediation-tests.js` and `tools/nclex-pro-sync-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` well under `500 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

## v23.2 Parallel KB Lanes Default, NGN Matrix Schema Fix, Topic Progress Bar & Rotation, Trailing Validation Banners, & NCLEX Pro Tag Parity (2026-11-24)

The canonical application is `Nursing-Study-Suite v23.2.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Two parallel lanes default (`KnowledgeBaseBuilder`).** Initializes `laneCount` to `2` so KB builds run two concurrent lanes by default (still uncheckable on rate-limited free-tier keys).
- **NGN Matrix `"no correct answer"` / `"got 0"` fix (`CASE_STUDY_JSON_SCHEMA`, `buildCaseStudyJsonSchema`, `caseNormalizeParsedNgnFields`).** Adds `'correctAnswers'` (`minItems: 1` + format descriptions) to `questions.items.required` and deterministically rescues Matrix/Cloze key-placement and separator drift without inventing missing keys.
- **Cross-session Topic Progress Bar & untouched-topics-first rotation (`genLedgerTopicKey`, `genLedgerExcludeTopicSet`, `genLedgerTopicScopeStats`, `caseCollectUnrecordedPacketTopics`, `GenLedgerControl`, `caseSliceBroadMixedEntries`, `caseBuildBatchTargets`, `caseEstimateWavePlan`, `caseRunBatchWithEnv`, `ngBatchStart`, `ngAllocateBatch`, `ngRunGeneratorWithEnv`, `NCLEXGenerator`, `CaseStudyGenerator`).** Tracks `topicIds[]` additively in `latte_gen_fact_ledger_v1`, renders a live cross-session topic progress bar on both NCLEX and Case Study workbenches (with 1-click **Mark packet topics used** for validation-failed Case Packet entries), and enforces untouched-topics-first selection across Case waves, Batch Queues, and NCLEX follow-up worksheets/appends before Pass 2.
- **Trailing red validation boxes & NCLEX Pro tag parity (`casePacketToMarkdown`, `caseComposeSingleExportMd`, `ngBuildWorksheetMd`, `n2aConvertText`, `nclexProKbMeta`, `nclexProComposeTags`, `nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertAnkiDeck`).** Moves packet/per-case/worksheet red validation boxes and TOC flags strictly into the trailing `Warnings, Errors & Review Appendix` when grouped-at-end is selected (updating `n2aConvertText` to scan trailing appendices for `NeedsReview`), fixes composite `"A + B"` `conditionNames` in mixed Case Studies, and stamps `clinicalLayer` + hierarchical Anki-style `tags[]` across synced questions, cases, and flashcards.
- **Verification.** `node verify-repo.js` passes **4,241 assertions (`0 failed`)** (8 new live behavioral suites in `tools/v23-2-updates-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` well under `500 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

## v23.1 RECITATION Auto-Split Fallback in Knowledge Base Extraction & Omission Audit (2026-11-24)

The canonical application is `Nursing-Study-Suite v23.1.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Pass 1 & Pass 2 `RECITATION` chunk splitting (`KnowledgeBaseBuilder` `processJob`, `kbSplitChunk`).** Extends the existing `MAX_TOKENS` chunk-halving fallback to Gemini `FinishReason.RECITATION` stops in both Pass 1 extraction (requeuing split halves in original `order` with `role` preserved up to `depth < 4`, and retaining `partialText` diagnostics if indivisible) and Pass 2 omission audit (`auditQueue` halving sub-chunks with per-sub-chunk quote grounding, per-page `sourcePointer.location`, and `'partial'` audit status when a surviving half recovers facts alongside an indivisible flagged slice).
- **Verification.** `node verify-repo.js` passes **4,233 assertions (`0 failed`)** (5 new live behavioral assertions in `tools/anki-integrity-source-regression.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` unchanged below `390 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

## v22.6 Closed-Loop NCLEX Pro FSRS-5 Weak-Tag Prescription Bridge & Leech Fact Re-Angling (2026-11-23)

The canonical application is `Nursing-Study-Suite v22.6.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **NCLEX Pro FSRS-5 Weak-Tag Prescription Analyzer & Cloud Pull (`nclexProStableAiNumericId`, `nclexProFsrsRetrievability`, `nclexProIsLeechSr`, `nclexProAnalyzeWeakTagPrescription`, `nclexProPullWeakTagPrescription`).** Pulls & decrypts `/api/progress`, `/api/ai-bank`, and `/api/ai-flashcards` read-only from the allowlisted NCLEX Pro vault via PBKDF2 (`SHA-256`) + `AES-256-GCM` (with passphrase scrubbing on error) or parses offline `NCLEX-Pro-Weak-Tag-Prescription*.json` / `nclex-pro-progress*.json` exports (both gitignored), computes FSRS-5 Retrievability $R(t,S) = (1 + \frac{19}{81}\frac{t}{S})^{-0.5}$ and Leech status, and resolves weak Conditions, Giddens Concepts, P-LATE buckets, 4-Pillar Exam Traps, and same-KB `fact-*` IDs against the active LATTE Knowledge Base.
- **Step 01 Prescription Bridge & Leech Fact Unlocking (`nclexProApplyPrescriptionToNclex`, `nclexProApplyPrescriptionToCases`, `NclexProWeakTagBridge`, `AnkiNoteDiagnostics`, `NCLEXGenerator`, `CaseStudyGenerator`).** Wires **🎯 Prescribe from NCLEX Pro FSRS** into Step 01 of both **05 · NCLEX Generator** (scoping weak conditions/concepts at Tiers 1–2 and populating `outcomes` + `focusContext` without clobbering persisted KB `numberedPoints`) and **06 · Clinical Case Study Generator** (scoping multi-condition mixed cases, auto-selecting `differential` framing on `TwinContrast` traps, and enabling prescribed NGN formats), plus opt-in Leech-only unlocking from `nclexExcludeSet` / `caseExcludeSet` for fresh clinical re-angling.
- **Verification.** `node verify-repo.js` passes **4,222 assertions (`0 failed`)** (9 new behavioral assertions in `tools/v22-6-fsrs-prescription-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` below `390 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

Verification: see the [release verification record](docs/reviews/v22.6-release.md).

## v22.5 Case Study MCQ/NGN Enforcement, Schema Alignment, Broad-KB Topic Rotation, Export Layout & NCLEX Pro Anki Sync (2026-11-23)

The application was `Nursing-Study-Suite v22.5.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Case Study Question-Type Enforcement & NGN Schema Fix (`buildCaseStudyJsonSchema`, `caseAttachRunTypeContract`, `caseNormalizeParsedNgnFields`, `caseDifficultyBlock`, `caseDifficultySignals`, `caseBuildPrompt`, `validateCaseStudy`, `CaseQuestionTypesGrid`).** Dynamically restricts `responseJsonSchema` `type` `enum` to checked question types, injects `STRICT MCQ PROHIBITION` when `mcq` is off, validates returned `q.type` against enabled types, adds **All types** / **NGN + SATA only** / **Classic only** presets, aligns `CASE_STUDY_JSON_SCHEMA` Matrix/Trend fields (`columns` `{id,label}`, `rows` `{id,text}`, `trendTable.rows` `{label,values,factIds}`) with `validateCaseStudy`, and replaces cryptic *"fix grounding first"* skip messages with plain-English diagnostics naming the first errors.
- **Broad "All Topics" 4-Cluster Spread & Fact-Reuse Transparency (`caseSpreadIndices`, `caseSliceBroadMixedEntries`, `GenLedgerControl`, `CaseValidationBanner`, `caseRunSingleWithEnv`).** Slices broad mixed selections (`> 5` entries) into 4-condition clinical/concept clusters ordered by unused-fact ratio and binary-subdivision KB spread (`0%, 50%, 25%, 75%, ...`) so 16 sequential waves span the entire Knowledge Base; adds pre-run & post-run fact-freshness badges (`100% unused facts` vs `background context anchors` vs `reused`) and an explicit toggle to disable `≤ 2` context anchors for strict zero reuse.
- **Case Answer Key Used-Fact Categories & Consolidated Trailing Diagnostics (`caseResolveUsedFactCategories`, `caseFormatUsedFactCategoriesMd`, `caseComposeSingleExportMd`, `casePacketToMarkdown`, `ngBuildWorksheetMd`, `CaseExportLayoutBar`, `CaseUsedCategoriesCard`, `NgWorksheetPanel`).** Summarizes cited `[fact-*]` IDs by KB Topic/Condition and P-LATE bucket at the start (`≤ 6` topics) or end (`> 6` topics) of the Case Answer Key (`Auto` default), replaces `(+293 more)` headers with cited conditions, and consolidates warnings, errors, provenance, and Review Appendices together at the end of Case, Packet, and NCLEX exports by default (with UI toggles).
- **NCLEX Pro Anki Cloze Flashcard E2E Sync (`nclexProKbMeta`, `nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertAnkiDeck`, `nclexProSyncFlashcardsToCloud`, `AnkiNclexProSyncButtons`).** Enriches synced questions/cases with `kbKey`, `course`, `exam`, `examKey`, `tier`, `factIds`, `plateBuckets`, and `trapRoles`, and adds 1-click AES-256-GCM E2E sync to `/api/ai-flashcards` + `.json` export in `04 · Anki Generator`.
- **Verification.** `node verify-repo.js` passes **4,213 assertions (`0 failed`)** (8 new behavioral test groups in `tools/v22-5-suite-and-sync-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` below `390 KB`, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

Verification: see the [release verification record](docs/reviews/v22.5-release.md).

## v22.4 Non-Overlapping Multi-Wave Case Studies, Per-KB Used-Fact Ledger, & NCLEX Continuation Beyond 200 (2026-11-20)

The application was `Nursing-Study-Suite v22.4.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Per-KB Persistent Used-Fact Ledger (`GEN_LEDGER_STORAGE_KEY`, `genLedgerKbKey`, `genLedgerLoad`, `genLedgerRecord`, `genLedgerReset`, `genLedgerExcludeSet`, `genLedgerScopeStats`, `useGenLedger`, `GenLedgerControl`).** Stores cited fact IDs per KB fingerprint (`kbDigest`, LRU-capped to 10 KBs in `localStorage`) with separate **NCLEX Generator** and **Case Study** ledgers by default, an opt-in cross-tab exclusion checkbox in both workbenches, and an explicit **Reset history** button (independent of **Clear packet** in Case Studies).
- **Multi-Wave Combined / Single Case Studies & Bounded Context Anchors (`selectCaseFacts`, `selectCaseFactsMulti`, `caseRenderFactPacket`, `caseBuildPrompt`, `caseBuildBatchTargets`, `caseEstimateWavePlan`, `caseRunBatchWithEnv`, `caseRunSingleWithEnv`, `CaseWaveControl`, `CaseStudyGenerator`).** Adds a **Combined cases (waves)** selector (`1`, `2`–`8`, or `Auto — max 8`) for mixed and large single-condition scopes; slices each wave dynamically *after* the preceding wave commits its cited fact IDs (reclaiming uncited facts and halting early when fresh facts run low); borrows up to 2 previously used facts tagged `[CONTEXT ANCHOR — ALREADY TESTED; BACKGROUND FRAMING ONLY]` strictly for empty critical clinical buckets (`Look`, `Analyze`, `Treat`) while keeping `caseSplitSystemPrompt` `systemInstruction` prefix caching byte-identical; and lets **Batch Queue: separate cases** roll over past `MAX_CASE_BATCH = 8` on subsequent clicks.
- **NCLEX Continuation Beyond 200 (`MAX_NCLEX_TARGET = 500`, `ngBatchStart`, `ngFocusPlan`, `kbForNCLEX`, `ngRunGeneratorWithEnv`, `NgScopePicker`, `NgCoveragePanel`, `NCLEXGenerator`).** Raises `#nclex-total` to `500` with a 1-click **Fill (N)** remaining-capacity button; makes **New Worksheet** (keeping exclusions) the primary follow-up action alongside a new **`+ Append N Qs`** secondary button that appends non-overlapping batches onto the active worksheet; commits cited facts incrementally per valid batch; and spaces continuation batches across remaining unused facts (`pool._excludeIds`).
- **Verification.** `node verify-repo.js` passes **4,205 assertions (`0 failed`)** (10 new live behavioral assertions in `tools/multi-wave-ledger-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` at `388,597` UTF-8 bytes (`< 390 KB`), all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

Verification: see the [release verification record](docs/reviews/v22.4-release.md).

## v22.3 One-Click E2E-Encrypted Sync to Private Cloudflare NCLEX Pro Vault (2026-11-20)

The canonical application is `Nursing-Study-Suite v22.3.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **NCLEX Pro Vault Sync (`nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertCasePacket`, `nclexProSyncToCloud`, `nclexProFetch`, `NclexProSettingsField`, `NclexProSyncBanner`, `NgWorksheetPanel`).** Adds session-only passphrase storage (`sessionStorage` `suite_nclex_pass`), narrow CSP `connect-src` allowlisting (`https://nclex-pro.rn-study-vault.workers.dev`), deterministic converters for `05 · NCLEX Generator` worksheets and `06 · Clinical Case Study Generator` single cases / multi-case packets (all 10 formats including Bow-tie, Matrix single/multiple, Cloze, and Trend), E2E AES-256-GCM sync to `/api/ai-bank`, and offline `NCLEX-Pro-Sync*.json` exports (gitignored).
- **Verification.** `node verify-repo.js` passes **4,195 assertions (`0 failed`)** (5 new regression assertions in `tools/nclex-pro-sync-tests.js`), `0` AST undeclared references across all 4 inline script blocks, `<script type="text/babel">` below 390 KB, and all 25 prompt constants in `Prompts.md`.

## v22.2 Deterministic Export-Time Master Deck Alignment Tags in `04 · Anki Generator` (2026-11-20)

The canonical application is `Nursing-Study-Suite v22.2.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Export-time `Source::Suite::<Course>_<Exam>` and always-on `Layer::RNCore` checkboxes (`ankiSanitizeSourceTag`, `ankiDefaultSuiteSourceTag`, `ankiComposeExportTags`, `ankiExportText`, `AnkiGenerator`).** Adds optional export-only checkboxes (`#anki-include-source-tag` with inline `#anki-source-tag-input`, auto-derived from KB `Course` + `Exam` metadata, and `#anki-always-rncore`) that deterministically append `Source::Suite::<Tag>` and `Layer::RNCore` (preserving `Layer::NPBridge` on bridge-only notes and deduplicating case-insensitively) during `.txt` export without mutating editable `c.tags`, `lintAnkiCard`, `ankiNumericAudit`, `Check against KB`, or `GizmoImporter`. Leaving both checkboxes unchecked preserves byte-identical legacy export output.
- **Verification.** `node verify-repo.js` passes **4,190 assertions (`0 failed`)** (8 new regression assertions in `tools/anki-tag-format-tests.js`), `0` AST undeclared references across all 4 inline script blocks, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

Verification: see the [release verification record](docs/reviews/v22.2-release.md).

## v22.1 Default Knowledge · extract Auto Profile to Hydrogen · high (2026-11-19)

The application was `Nursing-Study-Suite v22.1.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Knowledge Base extraction Auto profile default (`TOOL_PROFILE_DEFAULTS.knowledge`).** Upgrades `knowledge` from `{m:'hydrogen',lv:'medium'}` to `{m:'hydrogen',lv:'high'}` for completeness-critical P-LATE extraction. Existing saved browser profile overrides remain preserved until **Reset to recommended** is clicked.
- **Verification.** `node verify-repo.js` passes **4,182 assertions (`0 failed`)** (1 new regression assertion in `tools/settings-persistence-tests.js`), `0` AST undeclared references across all 4 inline script blocks, all 25 prompt constants + 5 dynamic builders in `Prompts.md`, and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.

Verification: see the [release verification record](docs/reviews/v22.1-release.md).

## v22.0 Production Code-Review Remediation (Phases 1–6) & Phase 7 Options A + B Supply-Chain Debloat (2026-11-19)

The application was `Nursing-Study-Suite v22.0.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Phases 1–6 production remediation (`C1`–`C6`, `H1`–`H24`, `M1`–`M20`, `L1`–`L8`).** Fixes the `NCLEXToAnki` `n2aConvertTextWithEnv` `ReferenceError` (`C1`), `itemParseAuditVerdict` `"alignment"` `FAIL` downgrade (`C2`), `kbConditionMatchKeys` clinical merge collisions (`C3`), NGN Bowtie pick wipe and Cloze false-green blanks (`C4`, `H21.4`), DOMPurify boot/mount latch (`C5`), IndexedDB/recovery deadlocks (`C6`), 2 ReDoS patterns (`H1`, `H2`), HEIC/PDF DoS limits (`H3`, `H4`), `.gitignore` export gaps (`H6`), secret redaction everywhere (`H7`), TSV/HTML/prototype hardening (`H8`, `H9`, `H20`, `M16`), scratch Babel SHA-256 verification (`H22`), live Argon `xhigh` clamping (`H10`), card legibility (`H11`), `selectCaseFacts` `NaN` rank (`H12`), IV rate calculations (`H13`), `ngSplitParts` `"Distribution:"` truncation (`H14`), NGN Trend/timing/grounding checks (`H15`, `H16`), Anki/Extractor/Converter data-loss fixes (`H17`–`H19`), `i2aFileKey` byte-capped LRU OOM defense (`H5`), React context splits & hot-loop optimizations (`M3`, `M4`, `M14`), UI regressions across all 6 workbenches (`H21`, `M15`), Gemini `systemInstruction` prefix caching / `stream: true` SSE / 10 `responseJsonSchema` contracts / `CONTINUATION` auto-resume (`M5`, `M6`), measurement CLI alignment (`M17`, `M18`), dead-code removal & helper consolidation (`L1`–`L8`), historical `audit-anki-*` quarantine to `docs/history/anki-audit-scripts/` (`M19`), and `Prompts.md` dynamic-builder verification + doc sync (`M20`).
- **Phase 7 Options A & B — Zero-external-font privacy cleanup, native PPTX ZIP reader replacing `JSZip`, & CDN patch pins (`M7`).** Removes external Google Fonts `<link>` tags (`style-src 'unsafe-inline'; font-src 'none'`, native system font CSS variables); replaces unmaintained `jszip@3.10.1` with a bounded native ZIP Central-Directory parser (`_pptxParseZip`) + streaming `DecompressionStream('deflate-raw')` reader (`pptxReadXml`), rejecting ZIP64 markers, encrypted archives, spoofed-EOCD central-directory floods, and forged-size DEFLATE bombs before decoding; bumps `@babel/standalone` to `7.29.14` (synced with `verify-repo.js` SHA-256) and `marked` to `18.2.1` (`lib/marked.umd.min.js`); and maintains >112 KB of JSX headroom (`385,876` chars / `387,772` UTF-8 bytes `< 500,000` ceiling).
- **Verification.** `node verify-repo.js` passes **4,181 assertions (`0 failed`)** including 73 new live behavioral assertions across `tools/v21-10-phase1-remediation-tests.js`–`tools/v21-10-phase6-remediation-tests.js` (covering all 10 `*WithEnv` orchestrators, `<head>` DOMPurify fallback/halt, fake-IndexedDB `kbOpenDB`/`kbRunTx`, live Babel-compiled `CaseRenderer` NGN controls, `CourseAnalyzer → KnowledgeBaseBuilder` handoff, and real binary ZIP `STORED`/`DEFLATE`/ZIP64/flood/bomb tests), `0` AST undeclared references across all 4 inline script blocks (with `JSZip` removed from `AST_KNOWN_GLOBALS`), all 25 prompt constants + 5 dynamic builders in `Prompts.md`, `14` offline browser fixture self-test assertions (`tools/remediation-browser-tests.js --self-test`), and live SHA-384 verification of all 7 pinned CDN scripts + both `PDF_WORKER_URLS` copies (`9/9`, `0` mismatches). No live Gemini API calls were made.
- **Deferred Phase 7 supply-chain / architectural tracks (awaiting separate approval):** Option C (`pdf.js@3.11.174` → `pdfjs-dist >= 4.2.67` ESM migration beyond current `isEvalSupported: false` mitigation) and Option D (`src/` ES modules + `esbuild` single-file `.html` build crossing `AGENTS.md` #2).

Verification: see the [release verification record](docs/reviews/v22.0-release.md).

## v21.10 Gemini 4 Neon Default Model (`gemini-4-neon`, `low/medium/high/xhigh`) + `01 · Course Analyzer` Quick-Select Exam Presets & Tailoring Lens (2026-11-18)

The application was `Nursing-Study-Suite v21.10.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Gemini 4 Neon default second slot (`MODEL_SETTINGS_SCHEMA_VERSION = 3`, `MODEL_SETTINGS_DEFAULTS`, `loadModelSettings`, `TOOL_PROFILE_DEFAULTS`, `geminiIsNeon`, `geminiGenerationConfig`, `ConfigSidebar`, `AnkiGenerator`, `App`, `tools/repo-checks.js`, `neia-retest.js`).** Upgrades the second model slot from `gemini-4-argon` to `gemini-4-neon` (65,536-token synchronous cap, native `high` default, supporting `low`, `medium`, `high`, and `xhigh`). Unlocks `xhigh` on Neon across per-tool profiles, manual mode, Anki source checker, and CLI runners (retaining explicit Argon `xhigh` refusal only when a user manually types an `argon` model ID), sets **Priority · synthesis**, **NCLEX · generate**, **Case studies**, and **Item quality · audit** to **`Neon · high`**, and auto-migrates `schemaVersion < 3` saves (upgrading untouched `gemini-4-argon` to `gemini-4-neon` and legacy `argon`/`pro` profile rows to `neon` while preserving custom model IDs).
- **`01 · Course Analyzer` exam preset chips & tailoring lens (`COURSE_ANALYZER_EXAM_PRESETS`, `caHasExamPreset`, `caToggleExamPreset`, `caBuildExamTailoringHint`, `CourseAnalyzer`).** Pairs freeform `#ca-exam` input with 1-click multi-toggle presets (`Exam 1`–`4`, `Final Exam`, `HESI Specialty`, `HESI Comprehensive`, `ATI / NCLEX Review`) supporting single or combined targets (`Exam 2 + HESI Comprehensive`) and injects a matching unit-exam, comprehensive/HESI, or combined tailoring directive into `caRunAnalysisWithEnv`.
- **Prompt documentation & verification.** All 25 named prompt constants (13 frozen + 12 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`; `4,108` regression assertions pass (`0 failed`), and `<script type="text/babel">` stays at `497,724 / 500,000` UTF-8 bytes with all 9 tools render-smoked by `bootSmoke`.

Verification: see the [release verification record](docs/reviews/v21.10-release.md).

## v21.9 `01 · Course Analyzer` Tab (Syllabus & Lecture PPTX → Knowledge Base 1-Click Sync) + Conservative KB Retention Safeguards (2026-11-18)

The application was `Nursing-Study-Suite v21.9.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **New `01 · Course Analyzer` tab & 1-click Knowledge Base sync (`COURSE_ANALYZER_PROMPT`, `COURSE_ANALYZER_JSON_SCHEMA`, `caInferFileRole`, `caNormalizeAnalysis`, `caMergeAnalysisParts`, `caSegmentMaterials`, `caRunAnalysisWithEnv`, `CourseAnalyzer`, `CourseBriefCtx`).** Added first under **Source** (`01 · Course Analyzer` → `02 · Knowledge Base`, keeping **Knowledge Base** as the default opening tab) with its own per-tool profile (`courseAnalyzer: Hydrogen · medium`). Enforces one target Course + Exam per run, reads uploaded syllabi, blueprints, and lecture PPTX/PDFs locally (segmenting oversized decks on slide/page boundaries with the syllabus anchored so no slides are skipped), enforces conservative retention (guaranteeing the safety catch-all bullet in `Points` and verbatim retention footer in `Additional Context`), renders editable 1-click-copyable blocks + `Source Coverage Report`, and syncs all 4 blocks, Course/Exam, conservative Focus settings (`Prioritize`, `Preserve Tier 1 safety floor`, `Auto-detect concepts`, `Map Exam Traps`), and checkbox-selected lecture files directly into Knowledge Base Step 01 via `CourseBriefCtx`.
- **Conservative KB retention safeguards (`kbBuildFocusBlock`, `#kb-keep-safety-t1`, `parseAndNumberPoints`).** Defaults `preserveSafetyTier = true` in `Prioritize` mode so narrow `Outcomes`/`Points` never demote unmentioned drugs, doses, hold thresholds, or safety warnings to Tier 3 (with an opt-out checkbox in Focus context), and hardens `parseAndNumberPoints` to skip parenthesized/punctuated colon headers, bracket/rule dividers, and plain unbulleted short concept headers directly above bulleted/reset-numbered blocks without dropping plain unbulleted point lists or clinical lines with doses/operators.
- **Sub-500 KB Babel headroom & verification.** Hoists pure export/worksheet/batch helpers plus `KBExamTrapCard`, `KBFactList`, and `caRenderBriefPanels` into the plain `<script>` block (`<script type="text/babel">` sits at `497,535 / 500,000` UTF-8 bytes with all 9 tools render-smoked by `bootSmoke`). All 25 named prompt constants (13 frozen + 12 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,103` regression assertions pass (`0 failed`), including 12 new assertions across `tools/course-analyzer-tests.js`, `tools/v19-0-point-anchor-tests.js`, and `tools/visual-regression-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.9-release.md).

## v21.8 Digital Library (`concept sort`) 15-Resource Integration: Role Precedence Fix, Zero-Click Step 01 Drop & Q-Bank Guardrail, 04 · NCLEX Extractor Split Q&A Bookmark Auto-Fill, TOC Callouts, & APRN Prescribing Firewall (2026-11-18)

The application was `Nursing-Study-Suite v21.8.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **15-resource `concept sort` catalog, textbook role precedence, & Lehne TOC callouts (`kbDetectConceptSortQBank`, `kbSuggestTextbookRole`, `kbClassifyTocFeature`, `KB_SOURCE_ROLE_GUIDE`, `tools/pdf-toc-slice.js`).** Recognizes all 15 Digital Library (`concept sort`) resources and authors—7 core reading sources (*Giddens*, *Porth / Norris*, *Jarvis & Eckhardt*, *McCuistion et al.*, *Lehne / Rosenthal & Burchum*, *Saunders / Silvestri*, *Mark Klimek*) and 8 Q-banks (*Davis Fundamentals / Nugent & Vitale*, *Davis Med-Surg / Colgrove*, *Davis Pharm / Colgrove & Doherty*, *Davis Psych / Curtis & Fegley*, *Davis Maternal / De Sevo*, *Davis Peds / Richardson*, *Saunders Q&A 9e*, *LaCharity PDA*)—evaluating explicit filename/author tokens before generic TOC section terms and checking `pharmacotherapeutics` / `prescribing considerations` ahead of sub-section `pathophysiology` hits so *Lehne's Pharmacotherapeutics* resolves deterministically to `['pharm-bridge']` instead of `['patho-bridge']`; expands `kbClassifyTocFeature` to recognize plural *Prototype Drugs*, *Black Box Warning*, *Drugs to Avoid*, *Summary of Key Prescribing Considerations*, *Patient-Centered Care Across the Life Span*, *Evaluating Treatment*, and *Key Points*.
- **Zero-click `concept sort` drop in Step 01 + 04 · NCLEX Extractor Split Q&A bookmark auto-fill (`kbInferUploadDropMeta`, `kbMergeConceptInput`, `KnowledgeBaseBuilder`, `nclexMatchSplitTocSpans`, `nclexInspectPdfSplitLayout`, `NCLEXExtractor`).** Auto-assigns per-file Bridge `sourceRoles` on Step 01 drop ONLY for unambiguous bridge textbook filenames (`Lehne` / `Rosenthal` / `Burchum` → `['pharm-bridge']`, `Porth` / `Norris` → `['patho-bridge']`, `Jarvis` / `Eckhardt` → `['exam-bridge']`; keeping `Giddens`, `Saunders`, `McCuistion`, `Klimek`, and course slides on default `RN Core` and preserving manual overrides), deduplicate-merges overarching Giddens concepts into `#kb-concepts`, badges `04 - Practice Questions` Q-bank drops in Step 01 with a 1-click removal button, and inspects embedded PDF bookmarks in **04 · NCLEX Extractor** so dropped *Davis*, *Saunders Q&A 9e*, and *LaCharity PDA* slices auto-switch to **Split Q&A Mode** with exact Question and Answer/Rationale page spans.
- **APRN-to-RN prescribing firewall refinement (`KB_PLATE_BRIDGE_RULES`, `KB_SOURCE_ROLE_GUIDE`).** Refines non-frozen `KB_PLATE_BRIDGE_RULES` so APRN-only prescribing mechanics (prescriptive authority rules, outpatient initial dose-selection/step-up algorithms, and 2nd/3rd-line specialist add-on rationale) route to `clinicalLayer: 'bridge'` (`plateSlot: 'gdmt-bridge'`), while boxed warnings, antidotes, hold parameters, required baseline/dynamic safety labs, and teratogenicity stay in **RN Core**; leaves RN-only focus prompts 100% byte-identical.
- **Prompt documentation & verification.** All 24 named prompt constants (13 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,091` regression assertions pass (`0 failed`), including 5 new assertions across `tools/pdf-toc-slicer-tests.js` and `tools/plate-bridge-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.8-release.md).

## v21.7 Next Generation NCLEX (NGN) Case Study Question Types: Bow-tie, Matrix / Grid, Cloze (Drop-Down), & Serial Trend (2026-11-17)

The application was `Nursing-Study-Suite v21.7.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **NGN authoring contract & legacy byte-identity (`CASE_NGN_TYPE_RULES`, `caseBuildPrompt`, `caseFactSufficiency`, `CaseStudyGenerator`).** Adds toggleable **Bow-tie (NGN)** (`bowtie`), **Matrix / grid (NGN)** (`matrix`), **Cloze drop-down (NGN)** (`cloze`), and **Trend (NGN)** (`trend`) question types to **06 · Clinical Case Study Generator** alongside `MCQ`, `SATA`, `Prioritization`, `Ordering`, `Calculation`, and `Education`. Injects non-frozen `CASE_NGN_TYPE_RULES` only when at least one NGN checkbox is enabled so legacy `caseBuildPrompt` callers stay 100% byte-identical and `caseSplitSystemPrompt` prefix caching remains lossless, preserves `CASE_QUESTION_RULES` (4-Pillar distractor traps, anchor grounding, per-option/per-row rationales, completeness), `PRIORITY_ORDER_RULES`, `CASE_SLOPE_SYNC_RULES`, and the RN/NP Bridge firewall, and adds optional warn-only NGN pool readiness checks in `caseFactSufficiency`.
- **Deterministic NGN validation, timing, provenance, shuffling, interactive widgets, & exports (`caseShapeIssues`, `caseValidateNgnQuestion`, `validateCaseStudy`, `validateStageTiming`, `caseAllFactIds`, `caseDifficultySignals`, `caseShuffleQuestion`, `caseFormatAnswerSummary`, `caseToMarkdown`, `CaseRenderer`).** Validates `Bowtie` (`4–5` actions [`2` keys] + `4` condition [`1` key] + `4–5` parameters [`2` keys]), `Matrix` (`2–4` columns × `3–6` rows in `single` or `multiple` mode + per-row cited rationales + warn-tier affirmative-row numeric check without false-flagging `Contraindicated` trap doses), `Cloze` (`2–4` contiguous `{{D1}}..{{D4}}` blanks with `3–5` options and `1` key per blank), and `Trend` (`3–5` timepoints × `2–5` grounded parameter rows audited into `presentedValues`, `validateStageTiming`, `caseDifficultySignals`, and Fact Inspector provenance, paired with MCQ or SATA choices). Fisher–Yates shuffles Bow-tie pools, Cloze blanks, Matrix rows (columns fixed), and Trend choices (timepoints fixed) once at publication, keeps NEIA `itemAudit` strictly MCQ-only (`N/A` on NGN formats), renders interactive Bow-tie chips, Matrix tables, Cloze `<select>` drop-downs, and Trend flowsheets in `CaseRenderer` while keeping `<script type="text/babel">` at `496,926 / 500,000` chars, and formats clean GFM student worksheets + Answer Keys across `.md`, PDF, Booklet, and Paired Case Packets.
- **Prompt documentation & verification.** All 24 named prompt constants (13 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,086` regression assertions pass (`0 failed`), including 7 new end-to-end assertions in `tools/case-ngn-types-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.7-release.md).

## v21.6 Production Code-Review Remediation Steps 1–9: PDF CLI DoS Hardening, Default `store: false`, HEIC Bomb Defense, Sub-500 KB JSX Split, JSON Schema & SSE Guardrails, CSP `script-src`, Storage/Cache Optimizations, & Component Render Smoke (2026-11-16)

The application was `Nursing-Study-Suite v21.6.html`. All 13 frozen prompt constants match `prompt-baseline.json` unchanged.
- **Security, privacy, & DoS hardening (`tools/pdf-toc-slice.js`, `geminiRequest`, `probeImageDimensions`, `cardValidateImageSafety`, `i2aFileKey`, `i2aImagePayload`, `redactApiSecrets`, `tools/repo-checks.js`, `neia-retest.js`, `davis-transcribe-test.js`).** Caps `tools/pdf-toc-slice.js` FlateDecode expansion at `32 MB`, validates PDF predictor `Columns`/`Colors`/`BitsPerComponent`, scans >512 MB PDFs in `8 MB` windows across seams without `ERR_STRING_TOO_LONG`, and deduplicates TOC helpers from canonical HTML (`loadSuiteTocHelpers`); defaults `store: false` on top-level `GenerateContentRequest` across app and CLI tools (with automatic 1-time HTTP 400 fallback for endpoints rejecting `"store"`); probes ISO-BMFF `ftyp`/`ispe` max-area dimensions for `HEIC`/`HEIF`/`AVIF` across a `512 KB` header slice, blocks `>25 MB` files before `arrayBuffer()` in `i2aFileKey`, and reuses `<=14 MB` buffers via `WeakMap` so screenshots read once; enforces explicit `script-src` in CSP and replaces cross-origin `document.write` DOMPurify fallback with `<template id="dompurify-fallback">` + DOM loader and mount gate; unifies `>=8`-char and URI-encoded secret scrubbing across app and CLI errors; and adds `AbortSignal.timeout(900000)`, `cliRetryDelayMs` (`RetryInfo`/`Retry-After`), and `0o600` report permissions to CLI tools.
- **Sub-500 KB JSX split, Gemini API modernization, & runtime performance (`Nursing-Study-Suite v21.6.html`, `verify-repo.js`).** Moves ~966 KB of pure ES2020 domain modules and async batch runners into the native plain `<script>` block so `<script type="text/babel">` drops from `1.46 MB` to `~490 KB` (`< 500,000` chars enforced by `verify-repo.js`, zero Babel generator deoptimization); adds `HARM_CATEGORY_CIVIC_INTEGRITY` (`BLOCK_NONE`), routes `application/json` cleanly under `stream: true`, separates `180s` inter-frame SSE idle timeout from `900s` pre-stream timeout, hoists static Gizmo/`i2a`/`CaseStudyGenerator` (`caseSplitSystemPrompt`) prefixes into `systemInstruction`, and adds standard lowercase `responseJsonSchema` (including modernized `buildKbFactItemSchema`); hardens `extractJSON` (`json`-fence priority, nested delimiter stack, inline recovery after `[P1]`) and validates Step 01 manual PDF slices against `getPdfDoc(f).numPages`; cuts `kbLoadPersisted` to 1 `JSON.stringify` and adds `KB_META_KEY` fast-path CAS to `kbSavePersisted`; memoizes trap/allocation/case blobs & word-boundary regexes via `WeakMap`; spawns full `kbRunLanes` width for 1-chunk splits; makes `NCLEXToAnki` `deck` & `tagText` live-reactive; caps `useCappedLog` in 1 allocation; removes dead `runPointAnchorHarness` from shipped HTML; and upgrades `verify-repo.js` `bootSmoke` to render-smoke `App`, `ConfigSidebar`, `FactInspectorDrawer`, and all 8 `TOOL_COMPONENTS`.
- **Prompt documentation & verification.** All 23 named prompt constants (13 frozen + 10 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,079` regression assertions pass (`0 failed`), including 9 new end-to-end assertions in `tools/v21-6-review-remediation-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.6-release.md).

## v21.5 Retention-First P-LATE Exemplar, Taxonomic-Set & Bedside-Scale Rescue + Anki Zero-Skip Packing & Partial-Scope Guardrails (2026-11-16)

The application was `Nursing-Study-Suite v21.5.html`. All 13 frozen prompt constants match `prompt-baseline.json` (`KB_EXTRACTION_PROMPT` + `ANKI_MASTER_PROMPT` carry the user-approved `Look vs. Analyze` bedside functional exam and clinical scale boundary recorded in `docs/history/PLATE-v21.5-look-analyze-scales.diff`; the remaining 11 frozen constants are byte-identical).
- **Retention-first P-LATE exemplar, classification, & bedside-scale rescue (`KB_EXTRACTION_PROMPT`, `ANKI_MASTER_PROMPT`, `KB_SOURCE_ANCHOR_RULES`, `KB_CONCEPT_CURRICULUM_RULES`, `KB_EXAM_TRAP_RULES`, `kbResolveLegacyAssessBucket`, `kbMigrateLegacyBucket`, `kbBucketFacts`, `kbCoerceEntityBucket`, `normalizeKbEntities`, `kbCoercePlateFields`, `AnkiGenerator`).** Routes bedside sensory/functional exams (`Snellen`, `Romberg`, `monofilament`, `6 Ps`) and clinical risk/severity scales (`Braden`, `Morse`, `GCS`, `NRS/Wong-Baker`) deterministically into `Look` (including standalone `scoringTools` derivation and 3-way `kbCoerceEntityBucket` fallback); narrows `KB_SOURCE_ANCHOR_RULES` Rule 5 strictly to non-clinical filler while keeping demographic/age risk cutoffs, screening ages, and specific hand-hygiene protocols; replaces lossy exemplar pruning in `KB_CONCEPT_CURRICULUM_RULES` Rule 3 with retention-first delta guidance (`MINIMUM EXEMPLAR ANCHOR` + Pass-2 single-chunk Part B visibility guard) and expands Rule 4 + `KB_EXAM_TRAP_RULES` Rule 1 to tag parallel taxonomic/classification sets (`Types I–IV hypersensitivity`, `IgG–IgD`, `COX-1/2`, `A-delta/C`); routes pre-/post-procedure diagnostic nursing safety checks into `Treat`; fixes `kbResolveLegacyAssessBucket` / `kbBucketFacts` so legacy medication `Assess` bedside toxicities stay in `Look` rather than `Analyze`; protects `differentiator` and active contrast/safety `trapRole` bridge facts at Tier 1 under `capBridgeTier`; replaces Anki `kbAdapter` card-layer filtering with `ZERO-SKIP` non-lossy `c1`–`c3` multi-cloze packing; and surfaces live condition/fact exclusion counts under `#anki-scope-mode` whenever a partial cram scope is selected.
- **Prompt documentation & verification.** All 23 named prompt constants (13 frozen + 10 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,070` regression assertions pass (`0 failed`), including 3 new retention-first P-LATE/Anki rescue assertions in `tools/plate-bridge-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.5-release.md).

## v21.4 Local Textbook PDF TOC Inspector & Section Slicer in Step 01, CLI Slicer (`tools/pdf-toc-slice.js`), and Gizmo Import Prompt Restoration & Back-Field Guardrails (2026-11-15)

The application was `Nursing-Study-Suite v21.4.html`. All 13 frozen prompt constants match `prompt-baseline.json` (`GIZMO_DEFAULT_IMPORT_PROMPT` + `GIZMO_CONVERT_PROMPT` promoted per `docs/history/GIZMO-v21.3-frozen-prompts.diff`; all 11 prior frozen constants remain byte-identical).
- **Step 01 Textbook TOC & Section Slicer (`kbMergePageRanges`, `kbParsePageRanges`, `kbSuggestTextbookRole`, `kbClassifyTocFeature`, `kbBuildTocTree`, `kbMatchTocNodes`, `kbResolveTocSelectionRanges`, `kbFormatTocSlicePlanMd`, `kbResolvePdfDestPage`, `kbScanPrintedTocFallback`, `kbInspectPdfToc`, `kbSourceUnits`, `kbGroupUnits`, `KnowledgeBaseBuilder`).** Adds a local, zero-API-call **Textbook TOC & section slicer** subsection inside `01 · Knowledge Base` that inspects PDF bookmark outlines via PDF.js (`getOutline()` + `getPageIndex()`) or falls back to scanning printed Table of Contents pages in the first 35 PDF pages with printed-to-PDF page offset estimation. Auto-suggests textbook source roles (`Saunders` / `Ignatavicius` → `rn`, `Porth` / `McCance` → `patho-bridge`, `Jarvis` / `Bates` → `exam-bridge`, `McCuistion` / `Lehne` → `pharm-bridge`), classifies special sections (`abnormal-findings`, `nursing-process`, `prototype-drug`, `summary-table`, `health-history`, `case-study`), filters chapters/sections by exam exemplar keywords with 1-click presets (**Select matches**, **+ Abnormal Findings**, **+ Nursing Process / Prototype boxes**), and slices non-contiguous PDF page ranges directly in-browser during **Build Knowledge Base** (`kbSourceUnits` + `kbGroupUnits`) without extracting unselected pages.
- **Standalone zero-dependency CLI slicer (`tools/pdf-toc-slice.js`).** Inspects local textbook PDFs from the command line across both classic PDF 1.4 `xref` tables and PDF 1.5–1.7 compressed `/Type /XRef` + `/Type /ObjStm` streams (with PNG row predictors `10..15` and TIFF predictor `2`), `/PageLabels`, `/Outlines`, `/Names /Dests`, and UTF-16BE bookmark strings, outputting a Markdown slice table and ready-to-paste page ranges.
- **Gizmo Import prompt restoration & Back-field guardrails (`GIZMO_DEFAULT_IMPORT_PROMPT`, `GIZMO_CONVERT_PROMPT`, `GIZMO_LEGACY_IMPORT_PROMPT_V1`, `gizmoSanitizeBackNoBrackets`, `gizmoVerifyUnchangedProse`, `GizmoImporter`).** Restores `GIZMO_DEFAULT_IMPORT_PROMPT` to the concise 4-line user prompt (auto-resetting cached legacy verbose `localStorage` entries), promotes `GIZMO_DEFAULT_IMPORT_PROMPT` and `GIZMO_CONVERT_PROMPT` into `prompt-baseline.json` (13 frozen constants total), strips accidental `[bracket]` blanks on Back/Explanation fields (`gizmoSanitizeBackNoBrackets`), and rejects parenthetical abbreviation blanks while enforcing 100% prose fidelity (`gizmoVerifyUnchangedProse`).
- **Prompt documentation & verification.** All 23 named prompt constants (13 frozen + 10 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,067` regression assertions pass (`0 failed`), including 7 assertions in `tools/pdf-toc-slicer-tests.js` and 2 assertions in `tools/gizmo-import-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.4-release.md).

## v21.3 Export-time 4-Pillar Exam Trap Audit in Anki Extra — Always-open default + Collapsible toggle (2026-11-14)

The application was `Nursing-Study-Suite v21.3.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Deterministic export-time 4-Pillar Trap Audit in Anki `Extra` (`_ankiTrapAuditCache`, `ankiTrapAuditIndex`, `ankiCardTrapAudit`, `ankiExportText`, `AnkiReviewCard`, `AnkiGenerator`).** Composes a concise, source-grounded 4-Pillar Trap Audit (`[1] Twin:`, `[2] 1st vs. Rx:`, `[3] Hold / Never:`, `[4] Slope:`) from `batch.snapshot` (plus linked standalone medication `hold-triangle` / `never-click` / `contraindication` facts on `batch.sourceKB`) into the exported `Extra` (`Back Extra`) field at `.txt` export time—and on `Preview` card backs only after `Show answer`—for single-exemplar notes whose condition carries trap metadata. Caps each pillar to 1 top RN-Core fact, keeps card-specific `c.extra` first at the top, omits unstated pillars cleanly, skips multi-condition `Topic::Contrast` / Concept Overview / standalone entity / non-trap notes, and never mutates `c.extra`, `lintAnkiCard`, `ankiNumericAudit`, `Check against KB`, or `GizmoImporter`.
- **Always-open default + Include & Display toggles (`includeTrapAudit`, `trapAuditMode`).** Enabled (`true`) and **`Always open`** (`<br>` multi-line block under `#html:true`, or pipe-safe single line when `Anki header` is unchecked) by default for zero-tap 2-second iOS AnkiMobile reinforcement, with an `#anki-include-trap-audit` checkbox and an **`Always open`** vs. **`Collapsible (<details>)`** toggle.
- **Prompt documentation & verification.** All 22 named prompt constants (11 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,058` regression assertions pass (`0 failed`), including 2 new assertions in `tools/exam-trap-block-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.3-release.md).

## v21.2 Multi-select Source Role checkboxes, inline role breakdown, Priority Analyzer full alignment, and NGN Q1 → Q6 Study View order (2026-11-13)

The application was `Nursing-Study-Suite v21.2.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Multi-select Source Role checkboxes & mixed-lens layer routing (`kbNormalizeSourceRoles`, `kbToggleSourceRole`, `kbBuildFocusBlock`, `kbCoercePlateFields`, `mergeLatteParts`, `KnowledgeBaseBuilder`).** Replaces the single-select Step 01 `<select>` dropdown with multi-select checkboxes on both the default **Source roles** card and every uploaded PDF, PPTX, and flashcard photo chip so combined packets or multi-lens chapters can activate one or more of `rn`, `patho-bridge`, `exam-bridge`, and `pharm-bridge` simultaneously while preserving single-role prompt byte identity. When `rn` is co-selected alongside Bridge lens(es), untagged bedside/safety facts remain in **RN Core** while explicitly tagged `clinicalLayer: 'bridge'` facts file under collapsible **NP Bridge** sections; when only Bridge roles are selected (`!roles.includes('rn')`), untagged non-safety facts default to `clinicalLayer: 'bridge'`.
- **Inline Source Role breakdown (`KB_SOURCE_ROLE_GUIDE`, `KnowledgeBaseBuilder`).** Renders plain-English reference descriptions right beside each Step 01 checkbox (and on per-file checkbox `title` tooltips) mapping **RN Core** (*Saunders, lecture slides, drug cards*), **Patho Bridge** (*Porth, McCance*), **Exam / Diff Bridge** (*Jarvis, Bates*), and **Pharm / GDMT Bridge** (*Lehne, guidelines*), with a 1-click **`Apply to all N files`** reset button when per-file overrides differ.
- **Full Priority Analyzer alignment & NGN `Q1 → Q6` Study View sub-section order (`PRIORITY_ORDER_RULES`, `paBuildExtractPrompt`, `paBuildSynthPrompt`, `NCLEX_PLATE_TRAP_RULES`, `CASE_SLOPE_SYNC_RULES`, `renderKBMarkdown`).** Carries `B1` Organ Hierarchy (`brain > lung > heart > liver > kidney > pancreas` on the finding/qualifier's organ) and `LOC vs. AIRWAY` special precedence into `PRIORITY_ORDER_RULES`, adds deceptive pseudo-improvement (e.g., *silent chest*, *abrupt perforation pain relief*) under `UNSTABLE` across Stage 1/2 Priority and `PRIORITY_ORDER_RULES`, explicitly subordinates `NCLEX_PLATE_TRAP_RULES` and `CASE_SLOPE_SYNC_RULES` to `PRIORITY_ORDER_RULES` (preserving `R1`/`R2` crisis rescue actions and `R8` gating assessments), and orders Study View `Treat` (`1. Priority Bedside` → `2. Pharmacology & Hold Rules`) and `Educate` (`1. Evaluate Trends` → `2. Discharge & Self-Management`) along the acute-to-discharge NGN sequence.
- **Prompt documentation & verification.** All 22 named prompt constants (11 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,056` regression assertions pass (`0 failed`), including 2 new assertions in `tools/plate-bridge-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.2-release.md).

## v21.1 Concept-Curriculum × P-LATE deep intertwining: Sibling Exemplar Matrix, standalone med/diagnostic auto-linking, Interrelated Concept Cascade, and 1-click Step 6 concept linking (2026-11-13)

The application was `Nursing-Study-Suite v21.1.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Sibling Exemplar P-LATE Matrix on Concept Overviews (`kbProjectConceptMatrix`, `kbFormatConceptMatrixText`, `renderKBMarkdown`, `KnowledgeBaseBuilder`).** Appends a deterministic, source-cited 5-column Markdown comparison matrix (`Exemplar | P — Concept Bridge | L — Hallmark Cue | A — Gold-Standard / Tie-Breaker | T — 1st Bedside / Key Rx | E — Slope / Red-Flag Trend`) to every Overarching Concept Overview (`entryRole === 'concept'`) with $\ge 2$ sibling exemplars in Study View (including single-entry browser view via `_kbGroups`), Markdown/PDF exports, and a **`📋 Copy Sibling P-LATE Matrix`** clipboard action, ranking RN-Core `differentiator`, `gold-standard`, `bedside-first`, and `trend-slope` / `evaluate` facts first while keeping single-exemplar Concept Overviews uncluttered.
- **Standalone Medication & Diagnostic auto-linking (`selectCaseFacts`, `caseRenderFactPacket`, `ngAllocateBatch`).** Pulls up to 4 high-priority `Analyze` and `Treat` facts (max 2 per entity) from standalone `medication` and `diagnostic` entries linked by direct clinical mention or shared Giddens concept (excluding entities naming only a competing sibling exemplar) into single-condition/exemplar Case Studies (`[LINKED ENTITY: <Name> (<kind>)]`) and `NCLEXGenerator` batch `SUPPORTING CONTEXT` (`neighborCap > 0`).
- **Interrelated Concept Cascade framing (`caseBuildPrompt`, `CaseStudyGenerator`).** Adds **`Interrelated Concept Cascade`** (`mixMode: 'cascade'`) alongside `'comorbid'` and `'differential'` for multi-entry unfolding cases (`Stage 1` primary concept disruption → `Stage 2` secondary interrelated-concept complication → `Stage 3+` `[Pharm / Lab Hold Trap]` & trajectory shift), auto-enabling `caseIncludeRelated` when chosen on a Giddens concept scope while keeping single-entry prompts byte-identical.
- **Step 6 1-click Condition-to-Concept assignment (`auditKbConcepts`, `kbAssignConditionConcept`, `KnowledgeBaseBuilder`).** Reports `unlinkedConditions` alongside `orphanExemplars` in Step 6's **Concept Curriculum Audit (P-LATE)** without inflating `issueCount`, and adds 1-click `<select>` controls to assign unlinked/orphan conditions under an overarching Concept Overview, promote a condition to `◆ Concept Overview`, or unlink back to standalone directly in persisted KB state (zero API calls).
- **Prompt documentation & verification.** All 22 named prompt constants (11 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,054` regression assertions pass (`0 failed`), including 6 new assertions in `tools/v21-1-concept-plate-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.1-release.md).

## v21.0 5-bucket P-LATE (Triple-E) cutover, RN/NP Bridge firewall, runtime NCLEX/Case trap & slope directives, and Case Studies TDZ fix (2026-11-13)

The application was `Nursing-Study-Suite v21.0.html`. Five frozen prompt constants (`KB_EXTRACTION_PROMPT`, `KB_VERIFY_PROMPT`, `ANKI_MASTER_PROMPT`, `NCLEX_GEN_PROMPT`, `NCLEX_DISTRACTOR_RULES`) carry user-approved P-LATE, 4-Pillar trap, and `T0 → T1 → T2` trend updates recorded in `docs/history/PLATE-v21.0-frozen-prompts.diff`; the remaining six frozen constants are byte-identical.
- **5-bucket P-LATE (Triple-E) taxonomy, Pharmacology upgrade, & lossless legacy migration (`KB_FACT_BUCKETS`, `KB_ENTITY_FIELD_MAP`, `kbMigrateLegacyBucket`, `mergeLatteParts`, `kbNormalizeImported`, `normalizeKbEntities`, `kbBucketFacts`, `renderKBMarkdown`, `AnkiGenerator`, `GizmoImporter`, `NCLEXGenerator`, `CaseStudyGenerator`).** Replaces the overlapping 6-bucket LATTE schema with `Patho`, `Look` (subjective history + physical exam), `Analyze` (labs, imaging, telemetry, diagnostics), `Treat` (`dependent` provider/pharm orders vs. `independent` priority bedside nursing actions), and `Educate` (`discharge` self-management & "further teaching needed" cues vs. `evaluate` NGN post-intervention trends/reassessment). Routes standalone `medications` across all 5 buckets with Pharm-native Study View headings (`### P — Pharmacodynamics & Drug Class`, etc.), migrates saved and imported v15–v20 LATTE Knowledge Bases automatically (`BriefPatho → Patho`, `Tests → Analyze`, `Treatments → Treat`, `Assess → Look / Analyze / Treat / Educate` by clinical target) at load, import, and bucket-read time, and emits `Nursing::PLATE::*` / `PLATE::*` tags while retaining legacy `Nursing::LATTE::*` compatibility.
- **RN Core vs. NP Mechanism Bridge firewall (`KB_SOURCE_ROLES`, `KB_PLATE_BRIDGE_RULES`, `capBridgeTier`, `kbCoercePlateFields`).** Step 01 adds per-source role pills (`rn`, `patho-bridge`, `exam-bridge`, `pharm-bridge`) across PDFs, PPTX decks, and card/transcript chips, appends `KB_PLATE_BRIDGE_RULES` when bridge sources are present, merges cross-book acronym/full-name conditions while letting RN Core win on duplicate facts, tags facts with optional `clinicalLayer` (`'rn'` | `'bridge'`) and `plateSlot` (`exam-nuance`, `gold-standard`, `diff-tiebreaker`, `gdmt-bridge`, `evaluate`), caps non-safety bridge facts at Tier 2 (`capBridgeTier`), renders collapsible NP Bridge `<details>` blocks in Study View, stamps `Layer::RNCore` / `Layer::NPBridge` in Anki, and excludes `clinicalLayer: 'bridge'` facts by default across Priority, NCLEX Generator, and Case Studies unless **Include NP Bridge facts** is enabled.
- **Runtime 4-Pillar trap & NGN slope synchronization + subtype-balanced case allocation (`NCLEX_PLATE_TRAP_RULES`, `CASE_SLOPE_SYNC_RULES`, `selectCaseFacts`, `selectCaseFactsMulti`).** Appends validator-safe `NCLEX_PLATE_TRAP_RULES` into `NCLEXGenerator` batch packets (preserving plain-text `PART 1–PART 4` worksheet parsing and `(Source: C#)` citations while enforcing the RN/NP firewall, 4-Pillar distractor traps, Action + Parameter multi-cue integration, and `T0 → T1 → T2` Slope Red Flag stems) and `CASE_SLOPE_SYNC_RULES` into `caseBuildPrompt` (enforcing synchronized `T0 → T1 → T2` physiological trajectories inside cited `stage.data` rows while keeping `stage.narrative` qualitative so `scanUncitedProse` never trips). Rebalances `selectCaseFacts` (`3/12/12/12/8 = 47`) and `selectCaseFactsMulti` (`4/12/12/12/8 = 48`) with subtype reservation across `Treat` (`dependent` / `independent`) and `Educate` (`discharge` / `evaluate`). Note: `TOOL_PROFILE_DEFAULTS` already routes `nclexgen`, `cases`, and `itemAudit` to `gemini-4-argon` at `high` thinking (`Argon` supports `low`/`medium`/`high` only, and Gemini 4 thinking requests keep default model temperature).
- **Suite branding, HESI®/ATI® legal notices, and `CaseStudyGenerator` TDZ fix (`App`, `CaseStudyGenerator`, `README.md`).** Updates the suite mark in-place to `[P] P-LATE Study Suite`, adds **HESI®** (Elsevier Inc.) and **ATI®** (Assessment Technologies Institute, LLC) non-affiliation notices in `.rail-foot` and `README.md`, and fixes the `CaseStudyGenerator` lazy-mount Temporal Dead Zone `ReferenceError` (`can't access lexical declaration 'caseStudy' before initialization`) by moving `caseStudyRef.current = caseStudy` after `const [caseStudy, setCaseStudy] = useState(null)`.
- **Prompt documentation & verification.** All 22 named prompt constants (11 frozen + 11 non-frozen) are documented verbatim in `Prompts.md` and enforced by `verify-repo.js`, and `4,048` regression assertions pass (`0 failed`), including 14 new assertions across `tools/v21-0-plate-remediation-tests.js` and `tools/plate-bridge-tests.js`.

Verification: see the [release verification record](docs/reviews/v21.0-release.md).

## v20.3 Complete Hydrogen cutover and Production-Readiness Remediation Phases 1–10 (2026-11-12)

The application was `Nursing-Study-Suite v20.3.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Hydrogen slot & profile cutover (`MODEL_SETTINGS_DEFAULTS`, `TOOL_PROFILE_DEFAULTS`, `loadModelSettings`, `App`).** Replaces the former fast-slot family with `hydrogenModel: 'gemini-4-hydrogen'`, `hydrogenLevel: 'low'`, and `m: 'hydrogen'` across all seven fast-slot Auto profile rows (`knowledge`, `knowledgeAudit`, `cardTranscribe`, `priorityHarvest`, `anki`, `nclex`, `gizmo`), Study settings (`#suite-hydrogen-model`), Anki Source Checker (`<option value="hydrogen">`), NCLEX → Anki (`cfg.hydrogenModel`), quota-fallback notices, and CLI measurement baselines (`davis-transcribe-test.js` / `tools/repo-checks.js`).
- **Storage resilience, standalone entity integrity, Case Packet lifecycle, and intake bounds (Phases 1–5 review remediation).** Stamps `schemaVersion: 2` (`saveModelSettings`) so legacy model-slot migration runs only on pre-v2 payloads while multi-tab `storage` events stay synchronized, and clamps `xhigh -> high` on non-Hydrogen custom models while preserving Argon's explicit HTTP 400 refusal; `kbOpenDB` adds `onblocked`, `db.onversionchange` auto-close, and a `4,000 ms` watchdog (closing late handles); `kbArchiveRecovery` prunes stale `latte_recovery-*` keys before writing, retries after full archive eviction on quota errors, and falls back to an automatic `.json` recovery download so `chooseRecovery` cannot deadlock; `normalizeKbEntities` validates explicit standalone-entity `facts[]` buckets against `KB_FACT_BUCKETS` (`kbCoerceEntityBucket`) and `mergeLatteParts` / `kbNormalizeImported` deduplicate same-slug `medications`, `diagnostics`, and `scoringTools` (`kbDedupEntities`) with contiguous `fact-N` IDs; `artifactSourceSnapshot` memoizes per-KB snapshots via `WeakMap`, `CaseStudyGenerator.run` commits completed packet snapshots deterministically before resolving (eliminating background-tab `useEffect` batch races), and `App.pruneArtifact` purges deleted or cleared Case Packet entries from `artifactRegistry.caseStudies`; and binary/archive intake enforces `MAX_PDF_BYTES` (`150 MB`), `25 MB` image / `15 MB` unresized inline / `64 MP` header-probed image dimension limits (`probeImageDimensions`, `cardValidateImageSafety`) with canvas buffer zeroing and PDF.js worker release (`destroyPdfDoc`), `50 MB` transcript JSON bounds, PPTX ZIP EOCD entry-count pre-checks + `<!DOCTYPE`/`<!ENTITY` XML rejection + `hasOwnProperty` `zip.files` guards, and `Object.create(null)` / `Object.hasOwn` map hardening.
- **Transport security/caching, sanitizer & print hardening, startup split, domain alignment, and $O(1)$ indexing (Phases 6–10 review remediation).** `redactApiSecrets` scrubs echoed API keys and `AIza…` tokens from HTTP/stream errors and `onMeta` while preserving strict-mode `AbortError` `DOMException` instances; `geminiRequest` adds uniform `0..999 ms` network/timeout retry jitter and `stream: true` SSE keep-alives (with JSON mock fallback) for KB Pass 1/Pass 2 and `nclexCallGemini`, while `neia-retest.js` and `davis-transcribe-test.js` add bounded retry jitter; `callGemini` and direct callers hoist static prompt blocks (`KB_EXTRACTION_PROMPT`, `KB_VERIFY_PROMPT`, `CARD_TRANSCRIBE_PROMPT`, `NCLEX_INLINE_PROMPT` / `NCLEX_SPLIT_PROMPT` / `NCLEX_AI_PAIR_PROMPT`, `I2A_TRANSCRIBE_PROMPT`, `NCLEX_GEN_PROMPT`) into `systemInstruction` or `parts[0]` for Gemini implicit prefix caching without touching any frozen prompt bytes; `#suite-api-key` adds password-manager ignore attributes and a **Clear** button; `ensureDomPurifyHooks` + `n2aSanitizeStyle` filter inline `style` attributes to safe typography properties, `N2A_CARD_POLICY` is frozen (`ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false`), `mdToSafeHtml` restricts `a[href]` to `https?://` or `#`, `pdfSafeDocParams` forces `isEvalSupported: false`, `exportAsPdf` clears child `about:blank` `sessionStorage` and binds opener `#lp-print` clicks, and `printViaIframe` holds fallback frames for `180,000 ms`; ~1,080 lines of core ES2020 utilities now execute in a native plain `<script>` block before `<script type="text/babel" data-presets="react">` and `App` lazily mounts unvisited tabs on first visit (`visitedTabs`); `NCLEXGenerator` and `ngFocusPlan` inherit persisted `numberedPoints` when local Points are blank and route overflow picks across `_batchCaps`, `auditKbConcepts` adds warn-only `bloatedExemplars` ($> \max(2\times\text{median}, 4)$), and `PriorityAnalyzer` clamps `#priority-chunk-size` to `60,000`; and `nclexAccumulate` ($O(1)$ `WeakMap` index), `kbReconcileStored` (single-pass stringify), `downloadBlob` (`60,000 ms` revoke delay), and `latte-tests.js` (`git check-ignore --stdin`) eliminate redundant quadratic/process work.
- **Prompt documentation & verification.** All 19 named prompt constants are documented in `Prompts.md` and enforced by `verify-repo.js`, and `4,034` regression assertions pass (`0 failed`), including 29 assertions in `tools/v20-2-review-remediation-tests.js` and zero-legacy-slot source assertions.

Verification: see the [release verification record](docs/reviews/v20.3-release.md).

## v20.2 Gemini 4 Hydrogen default model, `xhigh` thinking level, and Gemini 4 transport guards (2026-11-12)

The application was `Nursing-Study-Suite v20.2.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Default fast-slot upgrade & `localStorage` auto-migration (`MODEL_SETTINGS_DEFAULTS`, `LEGACY_FLASH_DEFAULTS`, `loadModelSettings`).** Switches `MODEL_SETTINGS_DEFAULTS.flashModel` from retiring `gemini-3.8-flash` (shutting down August 18, 2026) to `gemini-4-hydrogen`. Because `App` writes `latte_model_settings_v1` on every mount, `loadModelSettings` auto-upgrades saved retired default Flash IDs (`gemini-3.5-flash` through `gemini-3.8-flash`) to `gemini-4-hydrogen` on reload while keeping any custom user-typed model ID intact.
- **`xhigh` thinking level & Argon compatibility guards (`THINKING_LEVELS`, `geminiIsHydrogen`, `geminiGenerationConfig`, `geminiRequest`, `ConfigSidebar`, `AnkiGenerator`, `NCLEXToAnki`, `tools/repo-checks.js`).** Expands `THINKING_LEVELS` to `['low','medium','high','xhigh']`, surfaces `xhigh` across **Study settings** (Auto profile rows and Manual mode), **Anki Source Checker**, **NCLEX → Anki**, and CLI `--level`, disables/clamps `xhigh` on Argon rows (whose Gemini 4 model specification supports `low`/`medium`/`high` only), requires an explicit `thinkingLevel` on both Hydrogen and Argon so omitted levels never silently fall back to Hydrogen's `high` built-in default, raises default HTTP client watchdog timeout (`timeoutMs`) from `600,000 ms` (10 min) to `900,000 ms` (15 min) per Google's Gemini 4 migration checklist, updates UI labels from **Flash** to **Hydrogen**, and adds a one-click **Reset defaults** action beside **Model IDs**.
- **Prompt documentation & verification.** All 19 named prompt constants are documented in `Prompts.md` and enforced by `verify-repo.js`, and `4,003` regression assertions pass (`0 failed`), including 5 new transport, persistence, and UI assertions.

Verification: see the [release verification record](docs/reviews/v20.2-release.md).

## v20.1 Multi-case Session Packet (Exam Booklet & Paired exports) and Walk-Away Batch Queue (2026-11-12)

The application was `Nursing-Study-Suite v20.1.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Session Case Packet tray & 1-click Booklet / Paired printing (`caseSplitMarkdown`, `casePacketToMarkdown`, `casePacketJsonExport`, `CaseStudyGenerator`).** Generated cases in **06 · Clinical Case Study Generator** accumulate in an ordered session **Case Packet** tray instead of overwriting earlier runs, with pill switching (`CaseRenderer` keyed on `activePacketId` so revealed answers never bleed across cases), per-case removal, and **Clear packet**. Splits `caseToMarkdown` at its `<div class="pagebreak"></div>` boundary to support 1-click multi-case exports (`🖨 Packet PDF (N)`, `⬇ Packet .md`, `⬇ Packet .json`) in **Booklet (Worksheets → Keys)** order (default: all clean student worksheets `1..N` first with `[fact-*]` omitted on PDF, followed by all Answer Keys, Clinical Debriefs, and Review Appendices `1..N` at the back) or **Paired (Case → Key)** order. Unverified cases (`error` findings) are stamped at the packet header, table of contents, worksheet, and answer key, and earlier-KB entries retain their per-case source disclosures (`v15.17`).
- **Walk-Away Sequential Batch Queue (`caseBuildBatchTargets`, `caseRunBatchQueue`, `MAX_CASE_BATCH = 8`, `CaseStudyGenerator.runBatch`).** Step 01 adds a `Select ≥8 facts` quick-pick button inside **Mix specific conditions**, a **Multi-entry run mode** toggle (**`Combine into 1 mixed case`** vs. **`Batch Queue: separate cases`**), and a **Batch queue grouping** toggle (**`1 standalone case per entry`** vs. **`1 mixed case per concept`**). Enforces `MAX_CASE_BATCH = 8`, skips 0-fact entries cleanly without wasting a batch slot, shows upfront estimated API calls and `<RunStatus label="Case study batch" .../>`, executes each queued target sequentially through `CaseStudyGenerator.run` via `batchOverrideRef` (reusing deterministic grounding validation, Fisher–Yates option shuffling, NEIA MCQ audit pool, 1-round repair, and Fact Inspector registration), and halts remaining items on Cancel or API quota exhaustion while keeping completed cases `1..k` in `casePacket`.
- **Prompt documentation & verification.** All 19 named prompt constants are documented in `Prompts.md` and enforced by `verify-repo.js`, and `3,998` regression assertions pass (`0 failed`), including 14 new assertions in `tools/case-packet-batch-tests.js`.

Verification: see the [release verification record](docs/reviews/v20.1-release.md).

## v20.0 Concept-based curriculum (`LATTE + P`), Exam Trap Blocks (`LATTE + P + Traps` Phase 1), unified Concept + Condition scope mixing, and Import to Gizmo (2026-11-12)

The application was `Nursing-Study-Suite v20.0.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Step 01 Concept activation (`KnowledgeBaseBuilder`, `kbBuildFocusBlock`, `KB_CONCEPT_CURRICULUM_RULES`).** Step 01 (`Sources`) adds an optional **Overarching concept(s)** input (`#kb-concepts`) and an **Auto-detect overarching concepts from source** checkbox (`kbConceptAuto`). When either is set, `kbBuildFocusBlock` appends `KB_CONCEPT_CURRICULUM_RULES` in a dedicated `CONCEPT-BASED CURRICULUM STRUCTURE` section without activating Focus `SCOPE MODE` / `PRIORITIZE MODE` or setting `scoped: true` when `outcomes`/`points`/`extra` are empty. Pass-2 omission audit receives concept/exemplar role tags in `inventory` so shared concept care held on the parent Concept Overview is not double-recovered onto exemplars, and lifts recovered `entryRole`/`concept` fields off fact objects onto condition entries.
- **Exam Trap Blocks & Active-Recall Pipeline — Phase 1 (`KB_EXAM_TRAP_RULES`, `KB_TRAP_ROLES`, `kbProjectExamTraps`, `kbFormatExamTrapText`, `auditKbExamTraps`, `KBExamTrapCard`, `ankiStampTrapTags`).**
  - **Step 01 default-on toggle with zero extra keys when empty (Decision 2).** `#kb-exam-traps` (`kbExamTraps`) defaults ON (`useState(true)`), appending `KB_EXAM_TRAP_RULES` via `kbBuildFocusBlock` and passing `[trap:...]` badges to Pass-2 omission audit. Facts carry optional `trapRole` (10 roles: `twin-cue`, `twin-rx-opposite`, `trend-slope`, `pseudo-improvement`, `therapy-overshoot`, `bedside-first`, `ordered-escalation`, `hold-triangle`, `dynamic-monitor`, `never-click`) and `contrastWith` (canonicalized against peer conditions while preserving non-condition states/artifacts such as `"specimen hemolysis"` or `"chronic compensated COPD baseline"`). Conditions and standalone entities carry optional `contrastPartners`, and `metadata.examTraps: true` is emitted only when trap metadata exists—leaving untagged KBs with zero extra JSON keys.
  - **Study View, Facts browser & legacy KB toggle (Decision 3).** `kbProjectExamTraps` and `renderKBMarkdown` assemble `<Concept> Exemplar: <Name>` (or `Exemplar: <Name>`), an optional 2-column **Twin-Diagnosis Contrast Strip** table when a paired condition exists in the KB, and the 5 cited bullets (`Twin Tie-Breaker`, `Slope Red Flag`, `Action Split` separating bedside-first vs. ordered-escalation sequences, `Hold & Monitor` pulling linked med/lab entities + dynamic safety monitors, and 4-part `Never-Click Trap`). Trap blocks render only when trap-mapped facts exist by default; `#kb-trap-worksheet` (`Show empty trap worksheet ([not stated in source])`, default OFF) enables fill-in-the-blank scaffolding on legacy KBs. `KBFactList` adds a `⚡ Traps` filter pill, clickable `<FactTag>` chips on `KBExamTrapCard`, and `📋 Copy Exam Trap Block`; Step 6 adds warn-only `auditKbExamTraps`.
  - **Active-Recall Anki & Priority/NCLEX/Case trap connectors.** `kbForAnki` emits `CONTRAST PARTNERS:` and `| Trap:` / `| Contrast:` only when present; `kbAdapter` guides two-step slope/pseudo-improvement clozes (forbidding invented patient serial numbers so `ankiNumericAudit` stays clean), `[<Condition> — NEVER DO]` guardrails, hold triangles + dynamic monitors, and twin tie-breaker contrasts; `ankiConditionTagCheck` accepts explicit twin-condition `Topic::Contrast` notes (`twin-contrast`); `ankiStampTrapTags` stamps `Trap::<TwinContrast|TrendSlope|PseudoImprovement|TherapyOvershoot|BedsideFirst|OrderedEscalation|HoldTriangle|DynamicMonitor|NeverClick>` tags; `#anki-scope-mode` adds `Exam Traps only` (`mode === 'traps'`); Review filters add **EXAM TRAPS** pills; `kbFactWeight` adds `TRAP_ROLE_WEIGHT = 1`; and `kbForPriority`, `ngFactRow` / `ngBuildFactPool` / `NG_GROUNDING_ADAPTER`, and `selectCaseFacts` / `caseRenderFactPacket` surface `[TRAP: ...]` markers and rank trap facts ahead of untagged peers.
- **Additive schema, merge, entity linking, audit, and Study View (`mergeLatteParts`, `kbCanonConceptKey`, `kbNormalizeImported`, `kbInferEntityConcept`, `auditKbConcepts`, `kbOrderByConcept`, `renderKBMarkdown`, `KBFactList`, `FactInspectorDrawer`).** Condition entries optionally store `entryRole` (`'concept'` | `'exemplar'`), `concept`, and `relatedConcepts` (`string[]`); standalone medication, diagnostic, and scoring-tool entries optionally store `concept` (via `KB_ENTITY_META_FIELDS` or deterministic `kbInferEntityConcept` inference in `kbFactView` when field prose or chunk co-location maps to a single overarching concept); facts optionally store `conceptScope` (`'shared'` | `'delta'` | `'differentiator'`); `metadata` optionally stores `concepts` and `conceptAuto` (all omitted when absent so non-concept KBs gain zero extra keys). `mergeLatteParts` canonicalizes cross-chunk qualifier drift (`"Impaired Gas Exchange"` → `"Gas Exchange"` when `"Gas Exchange"` is declared), hoists exact normalized `(bucket, fact)` duplicates shared by $\ge 2$ sibling exemplars onto the parent Concept Overview as `conceptScope: 'shared'`, upgrades `conceptScope` across duplicate merges (`shared` → `delta` → `differentiator`), promotes student-named or exemplar-referenced parent concepts to `entryRole: 'concept'`, unions `relatedConcepts`, and orders Concept Overviews ahead of their exemplars. Step 6 adds a warn-only **Concept Curriculum Audit** (`auditKbConcepts`) checking unlinked exemplars, missing `BriefPatho` Concept Bridges, missing `Assess`/`Treatments` differentiators, cross-sibling overlap, and bloated exemplars ($> 2\times$ sibling median). `renderKBMarkdown` preserves the hidden **P** step (`BriefPatho`) as cited bullets (serving as the Concept Bridge on exemplars), renders Concept Overview / Exemplar / Interrelated Concepts callouts, sorts and prefixes `**⚑ Priority Differentiator:** ` under `Assess` and `Treatments`, and separates residual `shared` facts on exemplars.
- **Downstream connectors.**
  - **Anki (`kbForAnki`, `ankiChunkText`, `kbAdapter`, `ankiStampConceptTags`, `ankiConditionTagCheck`, `ankiFilterFactView`, `AnkiGenerator`).** `kbForAnki` emits `CONCEPT ROLE:` and `| Scope:` only when concept metadata is present (plain KBs stay byte-identical), and `ankiChunkText` keeps a Concept Overview and its exemplars in one chunk when they fit within `max`. `kbAdapter` guides Concept Bridge (`[<Concept> → <Exemplar>]`), priority-differentiator, and sibling-contrast clozes. Post-dedupe `ankiStampConceptTags` deterministically stamps `Concept::<Slug>` and `Scope::<Overview|Bridge|Differentiator|Contrast|Delta>` tags (no-op on plain KBs), and `ankiConditionTagCheck` accepts same-concept multi-exemplar contrast notes tagged `Topic::Contrast` or `Condition::<ParentConceptSlug>` (`sibling-contrast`). Step 01 adds a **Concept / condition filter** (`#anki-condition-filter` + concept pills) and **Concept / trap scope** selector (`#anki-scope-mode`), and Review filters add **CONCEPT SCOPE** pills (`warningFilter = 'scope:<Kind>'`).
  - **Priority & NCLEX (`kbFactWeight`, `kbForPriority`, `kbForNCLEX`, `ngBuildFactPool`, `ngFactRow`, `ngAllocateBatch`, `ngFocusIndex`, `ngFocusMatch`, `ngFocusPlan`, `ngConceptCoverage`, `NG_GROUNDING_ADAPTER`, `NCLEXGenerator`, `kbResolveScopeGroups`, `kbCollectScopeCatalog`).** `conditionQuery` filters match `c.concept` and `c.relatedConcepts` alongside `c.name` and `c.aliases`, and Step 01 in `NCLEXGenerator` adds multi-select **Giddens Concepts** pills, **`☑ Mix conditions / exemplars under selected concept(s)`** (`#nclex-mix-exemplars`, default `true`; when unchecked, selects only the Giddens Concept Overview unless specific conditions are also checked), **`☐ Include interrelated-concept links`** (`#nclex-include-related`), and a searchable grouped **Choose / mix specific conditions** checklist supporting any simultaneous union of Giddens Concepts and specific Conditions/meds/labs (`kbResolveScopeGroups`). `kbFactWeight` orders `differentiator` facts first within each group (`DIFFERENTIATOR_WEIGHT = 2`, `TRAP_ROLE_WEIGHT = 1`); `ngAllocateBatch` co-allocates up to 2 parent Concept Overview `shared` facts and (when $<2$ exemplars of that concept were hit in `targets`) up to 2 sibling-exemplar facts into `SUPPORTING CONTEXT`; `NG_GROUNDING_ADAPTER` guides cross-exemplar prioritization and grounded sibling distractors; `ngFocusMatch` fans concept-named Outcomes/Points across the Concept Overview and its exemplars and resolves `[P#]` `pointAnchors`; and `NCLEXGenerator` renders a deterministic **Concept Blueprint Coverage** breakdown (`ngConceptCoverage`).
  - **Case Studies (`selectCaseFacts`, `selectCaseFactsMulti`, `caseRenderFactPacket`, `caseBuildPrompt`, `validateCaseStudy`, `CaseStudyGenerator`).** Single-entry scopes keep `selectCaseFacts`, `caseRenderFactPacket`, and `caseBuildPrompt` byte-identical (ranking `differentiator` and `trapRole` facts first within each tier/bucket and topping up up to 6 parent Concept Overview baseline facts). Step 01 adds multi-select **Giddens Concepts** pills, **`☑ Mix conditions / exemplars under selected concept(s)`** (`#case-mix-exemplars`, default `true`), **`☐ Include interrelated-concept links`** (`#case-include-related`), a searchable grouped **Mix specific conditions** checklist, and (when $\ge 2$ entries resolve) a **Multi-Entry Case Framing** toggle (**`Comorbid / Evolving Trajectory`** vs. **`Differential / Twin Tie-Breaker`**). Multi-entry runs select facts round-robin per bucket via `selectCaseFactsMulti` (capped at ~54 primary facts + up to 6 Concept Overview facts + up to 4 numeric calculation facts), stamp per-fact `ENTRY:` attribution in `caseRenderFactPacket`, and pass `allowedConditionNames` to `validateCaseStudy` while preserving strict packet-scoped `allowedFactIds`.
  - **Import to Gizmo (`08 · Practice — Import to Gizmo`, `GIZMO_CONVERT_PROMPT`, `GizmoImporter`, `AnkiDeckCtx`).** Replaces the standalone Python `Gizmo Converter` script with an eighth practice tool (`Flash · low` in Auto profile). Reads either live kept cards from **03 · Anki** (with tier filtering and optional source pointers) or uploaded/pasted `.txt`/`.tsv`/`.csv` Anki exports (handling v19 `Concept::`/`Scope::`/`Trap::` tags, cloze `::hints`, RFC-4180 multi-line quoted HTML rows, UTF-16 BOM files, and 4-column `NCLEX to Anki` exports). Runs chunked AI conversion via `GIZMO_CONVERT_PROMPT` with card-by-card deterministic post-reconciliation (`gizmoReconcileChunk`, `gizmoDeterministicCard`) so empty `Extra` backs remain strictly `""`, only genuine Anki clozes stay inside `[square brackets]`, and zero cards or numbers drift. Includes an editable, `localStorage`-saveable Gizmo Import Instructions panel with `Copy` / `Save` / `Reset default`, plus virtual textbook PDF pagination (~18 cards / ~2,500 chars per page) with **Chunk slideshow** (default 5 PDF pages' worth per slide), **Copy all** (`*_gizmo.txt` download), and **Page number range** copy modes.
- **Auto profile (`TOOL_PROFILE_DEFAULTS.nclexgen`, `TOOL_PROFILE_DEFAULTS.gizmo`).** `NCLEX · generate` (`nclexgen`) defaults to `Argon · high` (`{m:'argon',lv:'high'}`), joining `Priority · synthesis` (`Argon · medium`), `Case studies` (`Argon · high`), and `Item quality · audit` (`Argon · high`), while `Import to Gizmo` (`gizmo`) defaults to `Flash · low` (`{m:'flash',lv:'low'}`); saved browser overrides remain intact until **Reset to recommended**.
- **Prompt documentation & verification.** All 19 named prompt constants (including `KB_CONCEPT_CURRICULUM_RULES`, `KB_EXAM_TRAP_RULES`, and `GIZMO_CONVERT_PROMPT`) are documented in `Prompts.md` and enforced by `verify-repo.js`, and `3,984` regression assertions pass (`0 failed`), including 34 assertions in `tools/concept-curriculum-tests.js`, 15 assertions in `tools/exam-trap-block-tests.js`, 14 assertions in `tools/scope-mixing-tests.js`, and 18 assertions in `tools/gizmo-import-tests.js`.
- **Queued Roadmap — Phase 2 (Decision 1, planned / not yet built).** Add standalone interactive **HESI Bowtie** (multi-tabbed EHR + 2 Actions / 1 Potential Condition / 2 Parameters token pool with twin-diagnosis anchor, out-of-scope action, and static-parameter trap validation) and **HESI Trend** (serial $\ge 3$-timepoint flowsheet + core 3-widget NGN response subset: *Matrix Multiple Response*, *SATA `+/–`*, and *Dyad/Triad Cloze*) modes inside `CaseStudyGenerator`, reusing the existing 8-tool rail and feeding directly from Phase 1's `trapRole` / `contrastPartners` KB metadata.
- **Not measured.** No live Gemini API run has been executed yet against textbook chapters to measure live model adherence on `entryRole` / `conceptScope` / `trapRole` tagging or live `GIZMO_CONVERT_PROMPT` chunk adherence.

Verification: see the [release verification record](docs/reviews/v20.0-release.md).

## v19.1 Production code review remediation (Phases 1–10) (2026-10-22)

The application was `Nursing-Study-Suite v19.1.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Clinical answer-keying (`C1`).** `n2aAnswerLabels`, `x2aResolveAnswer` (`x2aNorm`, `x2aTextHits`), and `i2aAnswerLabels` preserve decimal points between digits (`0.5 mg` $\neq$ `5 mg`), require word boundaries on option text matches (`Productive cough` $\neq$ `Nonproductive cough`), and require an explicit label separator or end-of-string on single-character label matching so `"2 mL"` and `"A client..."` are not misread as choice `2` or `A`.
- **Point-ID & entity normalization (`H1`–`H6`, `M2`, `M3`, `M12`).** `parseAndNumberPoints` filters bare prefixes and bulleted headings; `kbStripPointTags`, `ankiParseCards`, and `ankiSourceSnapshot` strip `[P#]` / `[NONE]` tags without corrupting leading-dot decimals (`Administer .5 mg`) and normalize embedded newlines in tagged facts; `kbExtractPointAnchors` normalizes bracketed/comma anchors and drops `NONE` when paired with real `P#` IDs; `mergeLatteParts` and `normalizeKbEntities` strip `[P#]` tags from medication/diagnostic/scoring-tool fields into `pointAnchors`, bind chunk `sourcePointer` for derived facts, and preserve non-ASCII condition slugs across IndexedDB restore; `KnowledgeBaseBuilder` blocks builds while card photos remain untranscribed, isolates `importJSON` from source-chip removal aborts, and preserves persisted `numberedPoints` in Step 6 audit and `AnkiGenerator`.
- **Audit, repair, transport, converter & CLI gates (`H7`–`H11`, `M1`–`M15`, `L1`, `L2`, Phases 3–10).** Fixed across `Nursing-Study-Suite v19.1.html`, `verify-repo.js`, `latte-tests.js`, `tools/repo-checks.js`, `tools/render-prompts.js`, `tools/check-prompts.js`, `tools/visual-browser-tests.js`, `tools/remediation-tooling-tests.js`, `tools/v18-0-low-*.js`, `neia-retest.js`, `davis-transcribe-test.js`, and `.gitignore`.
- **Prompt documentation & verification.** All 16 named prompt constants (including `KB_SOURCE_ANCHOR_RULES`) are documented in `Prompts.md` and enforced by `verify-repo.js`, and `3,901` regression assertions pass (`0 failed`).

Verification: see the [release verification record](docs/reviews/v19.1-release.md).

## v19.0 Point-ID anchoring, Step 6 atomic Point KB audit, and Step 7 4-category Anki workflow (2026-10-18)

The application was `Nursing-Study-Suite v19.0.html`. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).
- **Plain-JS (`text/babel`-safe) Point-ID helpers (`parseAndNumberPoints`, `formatPointsForPrompt`, `buildKbFactItemSchema`, `auditKbFacts`, `runPointAnchorHarness`).**
  - Strips Markdown headings, bold-only headers, and bare colon-terminated headers before numbering `P1…Pn`.
  - Requires trailing whitespace after dotted/numbered prefixes (`2.1 Hypokalemia` → `Hypokalemia`) so clinical numbers (`12-lead ECG`, `2 L/min O2`) are preserved.
  - Deduplicates repeated tags (`['P1', 'P1']` counts once), flags partial invalid arrays (`['P1', 'P99']` → `INVALID_ID:P99`) and explicit `['NONE']` (`UNMAPPED_NONE`), identifies `0`-fact uncovered points, and flags bleed suspects strictly above `2× median` (`Math.max(medianCount * 2, 1)`).
- **Dynamic `SOURCE & ANCHOR RULES` injection (`kbBuildFocusBlock`) & Step 6 KB Audit UI.**
  - When Points or focus inputs are provided, `kbBuildFocusBlock` formats atomic `P1…Pn` items and appends `KB_SOURCE_ANCHOR_RULES`.
  - `mergeLatteParts` and `kbNormalizeImported` extract any trailing `[P#]` / `[NONE]` tags from fact prose into `pointAnchors` and persist `numberedPoints` on the KB object across JSON export/import and IndexedDB restore.
  - `KnowledgeBaseBuilder` renders the Step 6 Point-to-Fact Audit summary and collapsible `P1…Pn` table; `KBFactList` renders `[P#]` badges and filters by Point ID.
- **Step 7 Anki 4-Category LATTE Scope & `[P#]` stripping.**
  - `kbForAnki` and `ankiParseCards` strip any residual `[P#]` or `[NONE]` tags from fact/card text and extra while leaving untagged text byte-identical.
  - `AnkiGenerator` `kbAdapter` enforces the 4 exam-testable categories (Clinical Discriminators, Exact Numeric Parameters, Direct Clinical Associations, Nursing Interventions & Patient Education — LATTE T & E), front-anchored clozes, closed sets vs. open symptom lists, and strict source grounding for priority sequences and numeric thresholds.

Verification: see the [release verification record](docs/reviews/v19.0-release.md).

## v18.6 NCLEX Generator Points and Outcomes choose facts (2026-10-15)

The application was `Nursing-Study-Suite v18.6.html`. The user asked whether the Outcomes, Points and Additional Context boxes are respected. They reached the model only as prompt text. The allocator never read them, and a batch can cite only the facts it is given, so a Point whose facts no batch received could not get a question. The user approved the matching rule after seeing its false-match risk.
- **Change.** `ngFocusPlan` gives each Point and Outcome line up to facts-per-question facts, placed first in batch (k mod batches)+1.
  - **Matching.** `ngFocusMatch` matches by group name or alias. Points also match by more than half of their words, one of them rare.
  - **Limits.** Picks take at most half of a run's target facts. `ngAllocateBatch` takes them through `first` and counts them toward the group limit.
  - **Log.** The run log says how many lines matched and names the Points that matched nothing.
  - **Unchanged.** Prompts, including the `buildFocusBlock` wording.
- **Exam 1 KB, dry run, 20 realistic Points** (hand-judged: a Point counts when an allocated target fact could ground a question on it):

| Run | v18.5 | With picks | Groups reached |
|---|---|---|---|
| 20 questions | 5/20 | 19/20 | 18 → 28 |
| 25 questions | 9/20 | 20/20 | 23 → 33 |
| 50 questions (default) | 12/20 | 20/20 | 48 → 56 |
| 100 questions | 17/20 | 20/20 | 96 → 96 |

  - **Picks.** 48 of 48 picked facts were on-topic (default run). Every pick is allocated somewhere in the run.
  - **Groups counted by index.** The table counts groups by index; v18.5's 45 counted names, and same-named entries such as the three Calcium Gluconate groups count once by name.
- **False-match probe, 17 generic or off-KB Points.**
  - **No match, as intended (10).** For example *Delegation to UAP*, *Therapeutic communication*, *Discharge teaching*.
  - **On-topic (4).** *Seizure precautions*, *Older adult considerations*, *Normal vital signs*, *Pain management*.
  - **Weak or wrong (3).** *Fall risk* picked an IV phosphorus fact ("falls below"); *Safety* picked brain-injury prevention; *Blood transfusion reactions* picked transfusion facts not about reactions.
  - **Cost of a false match.** One to three real KB facts take walk slots. They are still cited normally, but the log counts the Point as matched.
- **Not measured.** No live run. Whether the model writes a question on a Point's picked facts is unmeasured: a batch has about 30 target facts for 10 questions.
- **Open.**
  - **Two topics in one line can miss.** *Cushing's triad / increased ICP* matched nothing; the log names it.
  - **Optional, not approved.** Label picked targets with their Point in the batch's fact list (a prompt wording change).
  - **Pre-existing context lookup.** `ngAllocateBatch` finds context facts by condition name, so a target from the second of two same-named entries gets context from the first.

Verification: see the [release verification record](docs/reviews/v18.6-release.md).

## v18.5 NCLEX Generator batches spread through the KB (2026-10-15)

The application was `Nursing-Study-Suite v18.5.html`. The user asked for the allocation limit found in v18.4 to be fixed.
- **Change.** `ngAllocateBatch` takes a `start` group, walks forward and wraps. `ngBatchStart` spaces a run's batch starts evenly through the pool by fact count. The batch shape (4 targets per group, 2 context) and the prompts are unchanged.
- **Exam 1 KB, dry run.**
  - 50 questions: 20 → 45 groups, 0 → 12 entry groups, mannitol targeted.
  - 100 questions: 35 → 92 groups.
  - No duplicate allocation.
- **Not measured.** No live run. It is unknown whether batches drawn mostly from short entries write as well as condition batches.
- **Open.** A 50-question run still cannot reach all 145 groups. The condition filter remains the way to guarantee a topic.

Verification: see the [release verification record](docs/reviews/v18.5-release.md).

## v18.4 Knowledge Base coverage (2026-10-15)

The application was `Nursing-Study-Suite v18.4.html`. The user supplied a brief from an audit of a real Exam 1 KB (197-page PDF), with the KB and PDF. Prompt changes were approved by the brief.
- **Entries reach every tool.**
  - **`normalizeKbEntities`.** Writes facts for medication, diagnostic and scoring-tool entries that have only flat fields. It runs at build, import and restore. Derived facts are Tier 1 with no quote, and their IDs are `fact-N`.
  - **`kbFactView`.** Every consumer (fact index, KB tab, Anki, NCLEX Generator, Priority, Case Studies) reads it.
  - **`Exam1_KB.json`.** 57 → 0 entries without facts; 702 → 932 facts.
- **Schema 1.2 box/table provenance.**
  - **Fields.** `sourceKind`, `sourceLabel` and `printedPage`. The two KB prompts ask for them and for one fact per table row and box bullet; the audit checks every label.
  - **Use.** The Study view shows them. Anki and the NCLEX pool order box and table facts first (`BOX_TABLE_WEIGHT`).
  - **Diff.** `docs/history/KB-v18.4-box-table-provenance.diff`.
- **Defaults.** Chunk 15,000 characters (was 30,000); audit on, overlap 1, one lane. These settings are not saved between loads.
- **Step 0 findings.**
  - **Model attention, not text layer.** Aldosterone, mannitol, STOP-BANG, Epworth and zolpidem are in the PDF's extracted text, so their absence downstream was not a text-layer problem.
  - **Instructor's labels absent.** The labels the instructor cited (Box 7.1, Table 6-2 and others) are not in this PDF at all. Its 43 box and table labels are numbered 8.x–13.x and are all in the text layer.
  - **Private-use glyphs.** Saunders chapters 8–10 map c, o, fi and fl to private-use code points on 40 pages (885 characters, mostly in chapter 9's tables).
- **Open.**
  - The NCLEX Generator allocation starts each batch from the first group, so a default 50-question run reaches the first 20 of 145 groups. v18.3 had the same limit over conditions. The condition filter is the workaround.
  - `formulas` is not normalized (7 of 8 facts-less in the Exam 1 KB).
  - The private-use glyph mapping is unfixed.
  - Aldosterone needs a rebuild to enter the KB.
- **Not measured.**
  - No live build with the new prompts. Whether the model fills the provenance fields, and how many box rows the audit recovers, is unknown.
  - No live run of any tool on derived facts.

Verification: see the [release verification record](docs/reviews/v18.4-release.md).

## v18.3 NCLEX to Anki images print a PDF (2026-10-14)

The application was `Nursing-Study-Suite v18.3.html`. The user asked for the image option to make a PDF as well as Anki cards.
- **What it does.** `i2aWorksheetMd` builds a worksheet from the questions `i2aConvert` assembled (questions, then the answer key after a page break). The run result carries it as `worksheet`, and the **🖨 PDF** button passes it to `exportAsPdf`.
- **Same questions as the cards, plus unanswered ones.** Duplicates (by GUID) and empty stems are dropped as for cards. A question with no answer is printed and its key says so.
- **Not measured.** No real image run has printed a PDF yet.

Verification: see the [release verification record](docs/reviews/v18.3-release.md).

## v18.2 Argon output ceiling 65,536 (2026-10-14)

The application was `Nursing-Study-Suite v18.2.html`. v17.13 capped Argon at 32,768 output tokens (thinking included). That figure came from a guide and was never checked on a real key. Google's Gemini API model page lists 65,536 as Argon's synchronous limit. With the user's authorization, one non-streaming `generateContent` call to `gemini-4-argon` asked for 65,536 tokens and got HTTP 200 on 2026-10-14.
- **Ceiling.** `ARGON_OUTPUT_CAP` is 65,536, the same as Flash. `geminiOutputCap` keeps its per-model branch.
- **Priority.** Synthesis parts are 40,000 characters on Argon again (they were 20,000).
- **Measurement tools.** `measurementOutputCap` in `tools/repo-checks.js` follows the app.
- **Not measured.**
  - No Argon run has used more than 32,768 tokens yet.
  - Priority synthesis stays at medium. Whether high now fits is unmeasured.
  - Argon's quality against Flash on these tasks is still unmeasured; it costs about 2.7× Flash per token.

Verification: see the [release verification record](docs/reviews/v18.2-release.md).

## v18.1 One exam tier and one priority order (2026-10-13)

The canonical application is `Nursing-Study-Suite v18.1.html`. The user compared a test-taking handout with the suite and approved three changes. No frozen prompt changed.
- **`NG_GROUNDING_ADAPTER`.** A TIER line tells the generator to copy each KBFACT row's tier to PART 1 and the Tags line, never re-tiering. The generator focus block keeps that tier for outcome matches.
- **`PRIORITY_ORDER_RULES`.**
  - **What it is.** The Priority cascade's R1–R8 and B2, restated for choosing "what comes first" keys.
  - **Where it goes.** It is appended after `buildBatchBlock` in the NCLEX Generator and after `${CASE_QUESTION_RULES}` in `caseBuildPrompt`. It is not in the case repair prompt or `itemBuildAuditPrompt`.
  - **What it asks for.** The model names the deciding rule in words on the Strategy line (worksheets) or at the end of the correct option's rationale (cases).
- **Priority B2** adds emergent > urgent > nonurgent.
- **Case Studies Tier 3 button** reads "Tier 3 background".
- **Guards.**
  - `tools/v18-1-alignment-tests.js` parses both rule lists from the live prompts.
  - `PRIORITY_ORDER_RULES` is in `DOCUMENTED_PROMPTS`.
- **Not measured.** No live run yet. To check:
  - whether worksheet `Tags:` tiers now equal the cited facts' KB tiers;
  - whether priority items name a rule;
  - whether the case rationale's rule name trips any numeric or terminology warning. The prompt asks for words without values.
  - One small NCLEX batch and one exam-difficulty case would answer all three, with the user's authorization for the API calls.
- **Not done.**
  - A validator warning when a Tags tier differs from the cited fact's KB tier. A question can cite several facts, so the comparison needs a rule first.
  - Unifying the tier wording inside the frozen KB, Anki and NCLEX constants.

## v18.0 Production review steps 6–10 (2026-10-13)

The canonical application is `Nursing-Study-Suite v18.0.html`. It implements steps 6–10 of the [v17.14 production review](docs/reviews/production-review-2026-10-13.md) plan:
- M9, L31, M4, M5, M6, M21 and M22;
- M23–M28 and M33;
- M29, M30, M31, M32 and L45 (gates and tests);
- M1, M12, M18, L17, L27 and L40 (speed);
- the remaining Low findings (step 10). Each was correct output reported as an error (which also skips the item audit) or Priority text lost after a failure or in the part merge.
- **Worksheet.** `incorrect` is accepted wherever `correct|wrong` was. The answer separator grammar accepts ", and" and ", &" in `ngAnswerLabels`, `ngLetterNumberedOptions` and `ngShuffleWorksheetOptions`.
- **Cases.**
  - `scanUncitedProse` exempts a 24-hour clock time followed by hours/hrs.
  - `caseBuildPrompt` lists time, length and weight units.
  - `caseAuditTextValues` accepts a plain fraction stated in a cited fact, and an instantiated N/10 with a cited 0–10 scale.
  - `caseNumericTokens` reads qNh/qN min as "every N hours/minutes".
  - `caseCalculationEvidence` and the bare-answer check accept thousands separators.
- **Priority.** The synthesis loop keeps the last nonempty streamed text per part. `paMergeTopics` de-duplicates whole items, not lines.
- **Step 7.**
  - **`N2A_PDF_CHROME`.** A page counter must stand alone or be followed by a date.
  - **Answer labels.** In `n2aAnswerLabels`, `i2aAnswerLabels` and `X2A_LABEL_ONE`, a decimal point is not a label separator. `n2aConvertText` skips label matching for Calculation items and flags bare ordering digit lists.
  - **`n2aStripSources`.** Only C-number citations are stripped.
  - **`n2aPdfChoiceLines`.** Prefers a next-label mark after sentence punctuation.
  - **`n2aPdfToWorksheetText`.** On a count mismatch, numbers questions in order, maps answers by printed number, and writes the key in that order.
  - **`markdownToPlainText`.** Removes emphasis only around non-space text with no word character outside, and keeps fenced content.
- **Not measured.** Live output; how often models write "incorrect" or Oxford-comma keys; real non-Chrome PDFs.

- **Step 8 (gates and tests).**
  - **Verifier.** `verify-repo.js` `bootSmoke` V8-compiles the transformed block and the plain head scripts, then evaluates the block's top level against stubs.
  - **Harness.** `latte-tests.js` accepts only `cond===true` and fails on a module that throws (`.catch`).
  - **`.gitignore`.** It covers the current export names, and a harness assertion checks every download name with `git check-ignore`.
  - **New tests.** Golden GUIDs in `tools/nclex-to-anki-tests.js`; the truncation split through the build handler in `tools/anki-integrity-source-regression.js`.

- **Step 9 (speed).**
  - **Babel.** The app script is `<script type="text/babel" data-presets="react">`; `verify-repo.js` transforms with `BROWSER_BABEL_OPTIONS` (react preset plus the three plugins @babel/standalone adds) and refuses any other script tag.
  - **Regexes.** `ngSplitParts`' FINAL VERIFY prefix, `nclexSplitByQNum`'s line prefix (`[^\S\n]*`), and a sticky `CASE_CLINICAL_TOKEN_AT` match in `caseNumericTokens`.
  - **Caches.** `ANKI_LINT_CACHE` (`lintAnkiCard` over `lintAnkiCardUncached`) and `ANKI_REVIEW_ROW_CACHE` in `ankiReviewCandidates`, both WeakMaps re-checked against the fields they read. `useDeferredValue` was not adopted: mixing deferred and current card arrays in one render could show maps missing a note.
  - **PDF.** `pdfWalkPages` passes the text content to `onPage`; `n2aReadPdfPages` uses it. NCLEX to Anki's preview is a `previews` memo.
  - **Not measured.** Browser start-up time with the new preset (the 3.5–4 s figure is the review's transform measurement).

- **Step 10 (Low findings).** One test module per area: `tools/v18-0-low-{transport,kb,anki,extractor,converter,cases}-tests.js`.
  - **New helpers:**
    - `NumberInput` (clamp on blur);
    - `cardRunInstability` and `kbDistinctChunkCount`;
    - `n2aTrim` (Python-strip semantics for U+FEFF);
    - the shared lane `AbortController` in `kbRunLanes` (passed to workers as a second argument).
  - **Open:**
    - L30;
    - L38 (owner call);
    - `ankiChunkText`'s pinned page path;
    - the converter source helpers;
    - an inline "Distribution:" inside a PART 4 rationale still ends PART 4 early (a loud false error);
    - worksheet repairs still run after a quota stop.
  - **Not measured:**
    - live output;
    - real PPTX decks with absolute part paths;
    - mid-stream API errors.

Step 11 of the review's plan (after the semester) is open.

Verification: see the [release verification record](docs/reviews/v18.0-release.md).

## v17.15 Answer keys, letter references and lost questions (2026-10-13)

The canonical application is `Nursing-Study-Suite v17.15.html`. It implements steps 1–5 of the [v17.14 production review](docs/reviews/production-review-2026-10-13.md) plan:
- C1, H3, M8, M10, M11, H2, H1, H9, H4 and H5;
- H6, H7, H8, H10 and H11;
- M3, M7, M14, M15 and M17.

The semester freeze allows them as wrong-answer, lost-question and wrong-content fixes. H10 narrows pass-2 admission and was implemented on the owner's request for step 4; it is recorded in `DECISIONS.md`.

- **What was wrong.** `ngSplitParts` matched "PART 4" anywhere, in any case, so a mention before the real heading made PART 4 contain PART 3. The shuffle and the repair spliced PART 3 and then PART 4 with `ngSpliceSection`, which returns the document unchanged when it cannot find the old text. The choices moved and the answer key did not, with zero validation errors.
- **Change.** Headings count only at a line start (falling back to the old match when none do). `ngSpliceParts` replaces both sections by position and returns null on overlap or a missing section; the shuffle then keeps every item's order, relabelling leaves the batch as written, and a repair is refused.
- **Step 2: one letter-reference check.** `itemRefersByLetter` replaces the v17.1 case check and the v17.12 worksheet check.
  - **Default.** A capital letter that matches a choice label is a reference, unless it is a sentence-opening article A, follows a clinical noun, is a temperature unit, is hyphenated (D-dimer), is an abbreviated organism (C. difficile), or is A&O/I&O.
  - **Position words.** "All/None/Both of the above", "All of these" and position words also keep the order.
  - **Misnumbered batches.** A worksheet batch whose question or ANSWER numbers do not run 1..n is not shuffled.
  - **Case SATA keys.** These are listed in letter order.
- **Step 3.**
  - **Ordering rewrite (`ngCanonicalOrderingAnswers`).** Rank-numbered or presented-order step lines are no longer evidence.
  - **Question splitting (`n2aSplitBlocks`).** A number after a blank line starts a question, and `n2aConvertText` checks the export's stated question count.
  - **Image continuations (`i2aAssemble`).** A continuation joins the previous image's last item.
  - **Choice runs (`nclexDropOptionRuns`).** A run stops before the expected next question.
  - **Repeated numbers (`nclexSliceByQNum`).** Their text is kept and reported; `track.review` makes the run summary Incomplete.
  - **Not done.** Splitting chapters with restarted numbering automatically is an owner decision; the run now says to extract each chapter separately.
- **Step 4.**
  - **Study view headings (`renderKBMarkdown`).** New Other Findings and Other Treatments headings.
  - **Case validation (`validateCaseStudy`, `caseAuditDatumValues`).** Keyed-option values and unreadable-unit data become warnings.
  - **Quote location (`kbNormForMatch(s,true)` decimal marks, `kbQuoteNumericBoundedMatch`).** A quote at a decimal point no longer counts as located.
  - **Knowledge Base build (`mergeLatteParts`).** Unrestorable facts are dropped and listed (`KB_FACT_BUCKETS`, pinned to `KB_BUCKETS`), with a slug fallback.
  - **Not done.** The units themselves (°C/°F, ng, pg, counts) are not added to the case tokenizer; that needs paired regressions.
- **Step 5.**
  - **Anki deck (M17).** `AnkiGenerator.run` clears nothing at the start; the deck, review decisions and source check are replaced only when the new batch publishes.
  - **Halting (M3).** `transcribeCards` uses `geminiHaltsBatch`. The KB omission audit stops (`auditHalt`, status `skipped`) after a halting failure while extraction continues.
  - **NCLEX provenance (M14, M15).** `answer_unmatched` is set by `runSplit` and kept by `nclexAdmitRecord`; it is shown on the card and in exports, and sets `track.review`. `nclexAccumulate` fills missing fields from a later copy.
  - **Invalid-case export (M7).** It uses `downloadBlob` with the raw text.
- **Not measured.**
  - How often real model output mentions "part 4" before the heading.
  - How many real items the stricter worksheet check keeps in written order. Each one is named in the log.
  - No live generation was run.

Steps 6–11 of the review's plan are open; their findings are listed in the review.

Verification: see the [release verification record](docs/reviews/v17.15-release.md).

## v17.14 Argon Auto-profile defaults (2026-10-13)

The canonical application is `Nursing-Study-Suite v17.14.html`. The user, on a paid key, asked for Argon as the shipped default for the three rows recommended after v17.13:
- **Priority · synthesis:** Argon · medium. Medium leaves room inside 32,768 (65,536 since v18.2); the v17.7 run thought for 62,914 tokens.
- **Case studies:** Argon · high.
- **Item quality · audit:** Argon · high. The only measured audit configuration was 3.1 Pro/high; Flash had been a free-tier cost choice.

The other seven rows stay on Flash. Saved profile rows still win, so an existing browser needs **Reset to recommended** once.

**Not yet measured on Argon:**
- verdict stability of the item audit;
- Priority part counts and truncation;
- case quality;
- latency and cost per run. Every generated MCQ is now audited on Argon.

Verification: see the [release verification record](docs/reviews/v17.14-release.md).

## v17.13 Argon replaces the Pro slot (2026-10-13)

The canonical application is `Nursing-Study-Suite v17.13.html`. The user asked to turn the Pro mode into Argon mode and rename every Pro reference.
- **Defaults.** The second slot defaults to `gemini-4-argon` at high thinking, sent explicitly because Argon's own default is medium.
- **Output ceiling.** Argon allows 32,768 thinking-plus-output tokens on a non-streaming request, so `geminiRequest` now sets every ceiling: 32,768 for a model ID containing "argon", 65,536 otherwise. *(Superseded in v18.2: a live call accepted 65,536 on Argon.)*
- **Refused before sending.** A `thinkingBudget`, a level outside low/medium/high, or an Argon request with no level.
- **Truncated JSON.** JSON cut off at the ceiling is now a failure, not a parse attempt. Knowledge Base chunks still split, and a truncated case still shows its partial text.
- **Priority.** Synthesis parts are 20,000 characters on Argon and 40,000 on Flash.
- **Saved settings.** A saved Pro thinking level and any per-tool Pro row carry over to Argon; a saved Pro model ID does not.

Prompts and warning tiers are unchanged. The browser check and SRI recheck passed (details in the release record).

**Still open:**
- The Argon ID comes from Google's Cloud developer guide; one launch report said it was not yet in the public Gemini API catalog. No live Argon request has been made.
- Priority's 20,000-character Argon part size is scaled from the v17.7 Flash run, not measured.

Verification: see the [release verification record](docs/reviews/v17.13-release.md).

## v17.12 NCLEX Generator answer positions (2026-10-09)

The canonical application is `Nursing-Study-Suite v17.12.html`. The user reported that nearly every generated answer was A. Each lettered MCQ and SATA item's choices are now shuffled once per batch, before checking, audit and export, with the key and Why lines following their choice; items whose wording names a choice by letter or position keep their order and are logged. Over 400 seeded runs of a synthetic item the key landed on each letter 70–130 times. No live generation has been run; the share of real items kept as written is unmeasured. The CDN SRI recheck was not possible from the build environment and is still owed. Verification: see the [release verification record](docs/reviews/v17.12-release.md).

## v17.11 NCLEX to Anki: one export option, real-world PDFs (2026-10-09)

The canonical application is `Nursing-Study-Suite v17.11.html`. The user's two real Generator worksheet PDFs (Exam 1, Tier 1 and Tier 2) failed under v17.10: 66 cards and 196 warnings. They now give 153 of 154 and 62 of 62; Tier 1's Q21 has no answer in the worksheet. Tier 1 was a pre-v17.7 export with drifting printed numbers and three Generator numbering slips; after the fix, no question's rationale lines fit a neighbouring answer better than its own (mean fit 86%, chance about 25%). The user also asked to merge the worksheet and Extractor options; they are one option. The course PDFs were read only in session scratch space, then deleted; no course content is in the repository. Verification: see the [release verification record](docs/reviews/v17.11-release.md).

## v17.10 NCLEX to Anki PDF input (2026-10-09)

The canonical application is `Nursing-Study-Suite v17.10.html`. The user asked for the two text converters in the NCLEX to Anki tab to read PDFs. Synthetic Generator and Extractor exports (up to 12 and 10 questions, every question type, multi-page, page-split paragraphs) were printed by headless Chrome from the suite's own print document, with and without the browser header and footer. Each converted to the same cards as its .md source; the only loss is line breaks inside a question stem, which the PDF does not record. Only Chrome-printed PDFs were tested, and none of the user's own PDFs. Verification: see the [release verification record](docs/reviews/v17.10-release.md).

## v17.9 NCLEX to Anki tab (2026-10-09)

The canonical application is `Nursing-Study-Suite v17.9.html`. The user asked to bring three Python converters written the same day (nclex2anki.py, img2anki.py, extract2anki.py) into the suite so everything is in one file. They are a new seventh tab with three options; no other tool's code changed. The conversion logic is a line-for-line port, checked in Node against synthetic suite-shaped exports and fake Gemini transcripts, and in the browser for the two text converters. Python was not available on the machine, so outputs were not compared byte-for-byte with the scripts; SHA-1 GUIDs were checked against Node crypto. A live image run has not been made. Verification: see the [release verification record](docs/reviews/v17.9-release.md).

## v17.8 NCLEX ordering answers (2026-09-30)

The canonical application is `Nursing-Study-Suite v17.8.html`. A 70-question generator run failed validation with 16 errors. Fifteen came from the one ordering item per batch: the model's ordering answer formats, and one lost `N. ORDER:` entry per affected batch. The sixteenth was a legitimate grounding error. Because every batch had an error, the item audit ran on none of them. `ngCanonicalOrderingAnswers` restates an ordering answer as its step sequence only when the entry itself shows the order. A replay on the exported worksheet cleared all 14 ordering and count errors and kept the grounding error. Verification: see the [release verification record](docs/reviews/v17.8-release.md). The live rerun is pending.

## v17.7 Priority and NCLEX worksheet fixes (2026-09-30)

The canonical application is `Nursing-Study-Suite v17.7.html`. The semester freeze still holds. v17.7 is a fix for a problem hit in real use, which the freeze allows.

- **What happened.** A Priority run on a 62-condition, 650-fact Knowledge Base sent 39,345 input tokens to one synthesis request. It returned thinking 62,914 · output 2,618 · MAX_TOKENS, and the guide covered two topics. Ranking about 650 items needs an estimated 25–35k output tokens by itself, so no thinking level makes one request reliable at that size.
- **Change.** Harvest extractions over `PA_SYNTH_PART_CHARS` (40,000 characters, about 10k tokens) are synthesized in parts with the unchanged `paBuildSynthPrompt` and merged by `paMergeSynthesis`. The limit comes from that one run (~1.6 thinking tokens per input token). It has not been measured across thinking levels or models. At or under the limit, the request, metadata and failure path are the same as in v17.5.
- **Chunking and merging.** The user's first v17.7 run (5 parts) showed an "untitled" topic and repeated topics. Both came from the prose chunker's 1,500-character overlap: 18 of 19 chunks began mid-fact with no heading, and 109 facts sat in two chunks. `paChunkText` now builds chunks from whole facts under their condition heading and repeats facts only inside a condition that continues. `paChunkJoins` and `paSynthGroups` keep a continuing condition in one part. `paMergeTopics` combines same-heading topics across parts.
- **NCLEX Generator.** A 154-question worksheet printed Q102's six numbered choices as Q103–Q108, keyed "1, 2, 3", and every later question number drifted from its key. Separately, each batch's FINAL VERIFY self-check list was printed after its last answer. In v17.7:
  - `ngLetterNumberedOptions` relabels a numbered choice run to letters together with its key when the key agrees exactly.
  - `ngMdLiteralNumbers` keeps inner numbered lines from continuing the printed question list.
  - `ngSplitParts` ends PART 4 before the self-check list.
  - Batches the relabeller cannot fix stay as written and fail the worksheet check. The PDF carried no validation stamp, which suggests that run's raw output differed from the shapes reproduced here. The raw text was not available to confirm.
- **Known limit.** Topics are combined only when their headings match (ignoring case and spacing). Items are deduplicated only when they are word-for-word identical. Related conditions that the model names differently (for example "Fever / Thermoregulation" and "Thermoregulation") stay separate. Each part contributes its own Study Strategy bullets.
- **Open.** A live rerun on the user's Knowledge Base, which spends quota, will confirm the part count and that no part truncates. R08, the PDF.js ESM plan, inline styles and assertion bookkeeping remain deferred.

Verification: see the [release verification record](docs/reviews/v17.7-release.md).

## v17.5 license line (2026-09-24)

The canonical application is `Nursing-Study-Suite v17.5.html`. The only change from v17.4 is the "GPL-3.0 licensed" link beside the version in the rail footer. The user has frozen the suite here for the semester; open items (R08, PDF.js ESM plan, inline styles, assertion bookkeeping) are deferred by choice.

## v17.4 second production-review fixes (2026-09-24)

The canonical application is `Nursing-Study-Suite v17.4.html`. A second review (recorded in [production-review-2026-09-24.md](docs/reviews/production-review-2026-09-24.md)) reported eight Medium and four Low findings; all twelve were checked against the source before implementation. Ten held, R02 was overstated (the two reads it describes are synchronous and cannot interleave in a browser) and R11 is test-only. v17.4 implements R01–R07 and R09–R12 and hardens R02; R08 (PDF ingestion budgets) is deferred until limits are chosen from measurements.

- **Calculation disclosure (R01).** A Calculation answer with no supported equation in its rationale gets a warning that reaches every export; the bounded verifier is unchanged and nothing is promoted to an error.
- **Fallback hydration (R02).** `kbReadFallbackSnapshot` returns the parsed records and the exact bytes from one read; the hydration effect and the save queue baseline use the same bytes. The two existing hydration harnesses compile the effect with the new function.
- **NCLEX extraction (R03, R05, R06).** `nclexMergePairs` unions the regex and model pairings by question number; `nclexAdmitRecord` rebuilds each record from typed, bounded fields; a run tracker feeds `nclexRunSummary`, shown in the results view and written into the Markdown, text, PDF and copy exports.
- **Batch halting (R04).** `geminiHaltsBatch` is the one rule for the Knowledge Base build (both lanes), the Priority harvest, both NCLEX extraction modes and the NCLEX generator: cancellation, a deferred retry, a 429 after the transport's retries or a permanent HTTP failure stops the run and keeps what was extracted. A stopped Knowledge Base build commits nothing, like a cancelled one, and names the chunks attempted and never sent.
- **Anki factless guard (R07).** `kbUsableFactCount` runs before the deck is cleared or a packet is built.
- **Priority (R09, R10).** Streamed text survives any failure with an incomplete notice; `paParseOverlap` accepts zero.
- **Harness (R11).** The browser fixture releases its loopback server on every failure path.
- **Dependencies.** DOMPurify 3.4.16 on both CDNs; the app never uses the in-place mode the advisories require.

Verification: **3,427 assertions passed, zero failed** (67 added: 59 in `tools/review-r-findings-tests.js`, 3 build-halting scenarios, 3 Priority scenarios, 2 export-summary assertions); all eleven frozen prompt hashes, regenerated prompt documentation, LF/version checks and the full JSX transform; the six Playwright runners (visual 78 checks, remediation 17 scenarios, case remediation 12, Anki quality 25 checks, Anki source review, production recovery 4) all passing on the final bytes; eleven pinned CDN entries re-hashed with the two DOMPurify pins new and the rest matching; real-browser checks of the boot, the zero overlap and the factless Anki refusal with zero requests. See the [release verification record](docs/reviews/v17.4-release.md). Still open: R08 (PDF ingestion budgets, measured change), the inline-style migration, the harness assertion-total bookkeeping, and the PDF.js ESM migration plan.

## v17.3 production-review fixes (2026-09-23)

The canonical application is `Nursing-Study-Suite v17.3.html`. The [2026-09-23 production review](docs/reviews/production-review-2026-09-23.md) found one High, six Medium and twelve Low items; v17.3 implements plan steps 1–3 and 5–10 and withdraws step 4 and finding 16.

- **Settings focus (finding 1, verified v17.0 regression).** The drawer's entry-focus effect re-ran on every `App` render and stole focus into the API key field. It is mount-only with the close callback read through a ref, and `closeSettings` is memoized. `tools/settings-focus-tests.js` compiles the shipped drawer with the browser's Babel build and fails against the v17.2 bytes.
- **Render work (finding 3).** The KB study view and the Priority tiers memoize their sanitized HTML, `activeTool` left the config context, and the six tools are `React.memo` components. The browser runner counts real `marked.parse` calls while typing the API key and switching tools and requires zero.
- **Persistence witness (finding 2).** `meta.digest` (cyrb53, two seeds) replaces `meta.bytes`; legacy records verify by bytes and migrate on their next save; both stores hold the KB once. `tools/persistence-digest-tests.js` covers both witnesses, mismatches, fallback reads, save size and tombstones.
- **Links (finding 6).** Sanitized study links open in a new tab with `rel="noopener noreferrer"`.
- **Build lanes (finding 4).** Opt-in second lane for the Knowledge Base build with chunk-ordered assembly (`kbRunLanes`, `kbCompareOrder`). The source-regression harness proves a two-lane build publishes the same Knowledge Base as a sequential one with identical fact numbering. The live wall-clock gain is unmeasured (no Gemini calls were made); the synthetic runner shows the expected overlap. Priority, NCLEX and Anki remain sequential.
- **Finding 5 withdrawn.** A 1-second boot timer with a 2.9 s compile produced no false error: the Babel compile is synchronous inside DOMContentLoaded, so a pending timer cannot fire during it. No change.
- **Settings (findings 8, 9).** Model names, the manual switch and both manual levels persist under `latte_model_settings_v1` with per-field validation; saved profile rows are validated. Shipped defaults live in `MODEL_SETTINGS_DEFAULTS`, which `tools/repo-checks.js` and `tools/anki-pilot-spec.js` read. `tools/settings-persistence-tests.js`.
- **Remaining Lows (findings 7, 10, 13, 14, 15, 17).** Lazy Anki diagnostics JSON; recovery archives pruned to the newest five (archive first, prune after); hoisted Anki numeric regexes and per-fact token cache; file-identity keys for card conflicts; additive `extractJSON` fallbacks; `AnkiGenerator` refs synced in an effect. `tools/review-low-findings-tests.js`. Finding 16 withdrawn (the nested-run rejection is the v16.7 amplification guard).
- **Consolidation (findings 11, 12).** `useCappedLog`; one NCLEX adapter constant; 1,747 bytes of dead CSS removed. Not consolidated, deliberately: the decimal normalizers and unit vocabularies (separate harness extraction sections; identity guards added instead), the three HTML escapers (boot script isolation and Anki CSV/HTML export bytes), the abortable-promise helpers and the three focus-block builders (different prompt wording). The 483 inline styles were left for a presentation pass.
- **Dependencies (finding 19).** React 18.3.1 with fresh SRI; Babel 7.29.9 measured (no gain) and not adopted; PDF.js ESM migration planned in `docs/reviews/pdfjs-esm-migration-plan-2026-09-23.md`. cdnjs also lists JSZip 3.10.2, marked 18 and PDF.js 6.3; none is required by a finding.

Verification: **3,360 assertions passed, zero failed**; all eleven frozen prompt hashes, prompt documentation, LF/version checks and the full JSX transform; the Playwright visual runner at 360/768/1024/1440 px including the new checks, plus the optional Anki, recovery and remediation runners (one remediation expectation that predated the v17.1 shuffle advisory was corrected); ten pinned CDN resources re-hashed, the two React pins new for 18.3.1 and the other eight matching without edits. See the [release verification record](docs/reviews/v17.3-release.md). Still open from the review: the presentation-only inline-style migration (finding 12, second half), the harness's exact assertion total (18), and the PDF.js ESM migration (19, planned).

## v17.2 release (2026-09-23)

The canonical application is `Nursing-Study-Suite v17.2.html`. This release publishes the case-generator remediation and follow-up fixes developed as v17.1. The user confirmed the generator is working and requested publication as v17.2. Release preparation changes version labels, canonical filename, documentation and download links; it adds no generation behavior or model calls. The [release verification record](docs/reviews/v17.2-release.md) records the gates and asset identity. Source-grounding and clinical-review limitations from the implementation record remain applicable.

## v17.1 case remediation development (2026-09-23; shipped as v17.2)

The development application was `Nursing-Study-Suite v17.1.html`; its release filename is now `Nursing-Study-Suite v17.2.html`. The approved consolidated plan's software packages A–E are implemented: honest repair acceptance/publication, complete range and unit parsing, stem/title grounding, bounded exact calculations, stable option randomization, and consistent review/assumption exports. The generation and repair builders gain source-qualification guidance; all eleven frozen constants remain byte-identical.

The [implementation record](docs/reviews/case-remediation-v17.1.md) distinguishes deterministic and synthetic browser evidence from clinical source review. The user authorized the `Testing/v16.2 tests` folder; it contains KB JSON files and captured quotes, but no original PDFs or generated case exports. The TCA treatment concern is already present in its captured quote, while the Dermatitis quote contains a qualified childhood association. Original-page verification, correction of the absent case files, classification of their 44 timing warnings and any live regenerated-output measurement remain open. No private KB or generated course output belongs in Git.

The v17.1 development label was not published as a GitHub release; these changes ship in v17.2.

Follow-up: a newly supplied case reproduced two false validation errors: a supported pound value and numbered prose misread as liters. Pound aliases now normalize explicitly and bare g/L require a letter boundary. Private replay against the app-normalized authorized KB changes 2 errors / 21 warnings to 0 errors / the identical 21 warnings; this does not certify clinical content. The original export remains unchanged. The focused regression additions cover aliases, thresholds, ordinary prose, real units, unsupported tails and evidence mismatches. See the implementation record for verification and remaining content review.

Second follow-up: another export exposed missing length/time units and the first-range-only threshold parser. The shared validator now recognizes cm/mm and seconds/minutes/hours/days/weeks with explicit aliases, in data and prose alike, and inspects all explicit bounds without unit conversion. Latest private replay changes 2 errors / 14 warnings to 0 errors / the identical 14 warnings. The broader coverage supersedes the earlier export's zero-error result: it now flags one rationale whose time value is labeled directly sourced but is absent from its cited fact. That original output remains unchanged and requires source-based revision. There is no OB-specific validation path; these examples exercise gaps in shared measurement coverage. All 3,273 assertions and repository gates pass; frozen prompts and severity rules remain unchanged.

Third follow-up: the next supplied case parses all units but reproduces two rationale errors / 20 warnings. One explanation repeats a rejected option's unsupported number; another assigns that number to an alternative clinical context absent from its citation. The unfrozen generation and repair builders now explicitly require explanations based on the actual cited rule, without treating distractor values as evidence or relabeling them to bypass validation. The validator and audit gate are unchanged. A private corrected copy revises the two rationales (including one citation), then uses the app's once-only option shuffle: zero errors, the original 20 warnings and six option-order advisories. It is not linked to an open app session and has no live item audit. All 3,281 repository assertions pass; prompt adherence on future live generations has not been measured.

## v17.0 interface overhaul (2026-09-19)

The user asked for a complete interface overhaul rather than another palette pass, and explicitly
granted permission to restructure the presentation layer. The canonical application is
`Nursing-Study-Suite v17.0.html`. This is a presentation-only release: no study logic, prompt,
validation tier, storage key or export format changed.

The shell is now a workflow rail — Source / Plan / Practice, the same six tools numbered `01`–`06`
with extraction and generation still separate — beside a compact workspace header and a
setup-beside-results workbench. Settings moved out of its permanent 292px column into a dismissable
right-hand drawer, which is what freed the bench to split. Every tool gained numbered required
steps, collapsible secondary configuration that reports its value while closed, a results headline
carrying the export actions, and an empty state naming the next useful action. One stylesheet now
defines the tokens, type roles, surfaces and control states; blue carries navigation and structure,
orange is the accent and the one important action per stage and never paints a status surface.

Verification: **3,050 passing assertions / 0 failed**, all eleven unchanged frozen prompt hashes,
prompt documentation, LF/version checks, full JSX transformation, and all ten CDN pins rechecked
live without edits. Isolated browser acceptance passes at 360, 768, 1024 and 1440 px with no live
API calls, plus ten further browser runners.

Three findings were caught by those acceptance runs and fixed: the first drawer implementation's
scrim blocked the workspace, moving run logs behind a collapsed disclosure also hid their failure
lines, and a stage group in the narrow-width tool strip could shrink below its content and lay the
next group on top of the previous tool's label. All three are recorded, with everything that was
**not** tested, in the [interface verification record](docs/reviews/v17.0-interface.md).

## Anki source-check label drift, closed (2026-09-19, post-v17.0)

`tools/anki-source-review-browser-tests.js` had been failing since **v16.7**, not because of the
interface release. It waited for `Suggested correction:` — the label v16.1 shipped. v16.7 remediated
data-integrity finding **SUGGESTION**, "display proposed edits as not applied", by renaming it to
`Proposed edit to review — not applied:`, because the old wording implied the checker had already
rewritten the note. The runner was never updated.

The app's label is the intended one, so the test was corrected, not the application. **The shipped
HTML is byte-identical to the published v17.0 release**; only test files changed.

The real defect was coverage: that trust label lived only in an optional browser runner, so it
drifted through two releases with `node verify-repo.js` green. The mandatory gate now owns it —
`tools/anki-review-evidence-tests.js` asserts the unapplied-proposal wording is present and the
pre-remediation wording is gone, and that assertion fails against the v16.6 bytes. The runner's
hard-pinned `suiteVersion` literal, still `'16.9'` a release later, now reads the shipped version
instead. All twelve browser runners pass.

## v16.9 review follow-up release (2026-09-19)

Two independent reviews of the shipped v16.8 build found twelve defects; all twelve are fixed, and the
user then explicitly requested committing, publishing and updating the releases page. The canonical
application is `Nursing-Study-Suite v16.9.html`; the release asset is `Nursing-Study-Suite.v16.9.html`.
One defect is in code v16.8 itself changed (a cancelled comparison left an earlier card transcript
buildable); the other eleven are older.

Highest-impact: a legitimate per-minute bound followed by prose was refused as an unsupported
compound unit, so a correctly grounded case reported a grounding error and skipped its optional item
audit; and the A–F option marker collided with the Fahrenheit abbreviation, which either erased a
question's whole choice list or fabricated a sixth choice while deleting the unit from the export.

Verification: **3,045 passing assertions / 0 failed**, all eleven unchanged frozen prompt hashes,
prompt documentation, LF/version checks and full JSX transformation. The 71 added assertions extract
live functions and fail against the pre-fix bytes. Frozen prompts, model defaults, warning tiers and
dependency pins are unchanged. See the
[follow-up fix record](docs/reviews/review-followup-fixes-2026-09-19.md) for the per-defect table,
two withdrawn first attempts, the differential sweeps and remaining limits.

## v16.8 production-review release (2026-09-18)

The user authorized implementing the [production review](docs/reviews/production-review-2026-09-18.md), then explicitly requested committing, publishing and updating releases. All thirteen actionable findings are addressed, plus a file-picker lifetime defect discovered during native browser acceptance. The canonical application is `Nursing-Study-Suite v16.8.html`; the release asset is `Nursing-Study-Suite.v16.8.html`. See the [release verification record](docs/reviews/production-v16.8-release.md).

Case grounding now rejects unsupported compound-unit prefixes. NCLEX chunking preserves source coverage and all A–F choices. Saved-KB recovery preserves readable and damaged copies, archives them before saving resumes, and requires restored storage access plus reload when bytes cannot be read. Failed card reruns retain earlier transcripts for inspection while blocking their use as current evidence. Priority captures its source, cancels obsolete work, reports partial/truncated harvests in exports, and avoids synthesis without usable evidence.

Anki mounts up to 50 notes per page in all three views while checks and exports retain their full-deck scope. Style caching, count-only duplicate detection and lazy recall indexing remove edit-time work. PPTX extraction has byte/text/reference budgets and cancellation checks; print previews discard opener authority; long provider retry floors are surfaced without an early automatic retry. Privacy and source-limit documentation reflect actual behavior.

Verification: **2,974 passing assertions**, full JSX transformation, prompt documentation and all eleven unchanged frozen prompt hashes; 34 focused resource/transport assertions including actual JSZip; 47 reported synthetic browser checks across Priority, Anki, recovery, cards, persistence, operation ownership, source replacement and output policies. At 1,000 notes, the post-fix median Extra-edit measurement was **97 ms** across three runs, versus one pre-fix observation of 801 ms on this host. These are instrumented synthetic measurements, not clinical, live-provider or cross-device acceptance. See the [implementation record](docs/reviews/production-fixes-2026-09-18.md) for exact scope, reproducible commands, performance observations and remaining limits.

No live Gemini calls, private-material testing or native Anki import were performed during implementation. Frozen prompts, model defaults, warning tiers and runtime dependencies remain unchanged. Existing study export formats are preserved; Priority exports gain source/completeness notices and card failure receipts gain explicit latest-attempt metadata. The prior release sections below are historical checkpoints.

## v16.7 text-only Anki integrity release (2026-09-18)

The user approved implementing the [independent re-audit](docs/reviews/anki-integrity-reaudit-2026-09-18.md), including its bounded policy changes. The user subsequently authorized committing and publishing these changes as v16.7. The canonical application is `Nursing-Study-Suite v16.7.html`; the release asset is `Nursing-Study-Suite.v16.7.html`. This checkpoint supersedes earlier descriptions of parser filtering, import truncation/defaults, exact-dedupe ordering, numeric-hint scope and quote admission below; the named release sections remain historical evidence.

- **Preserved source and saved data.** Full source strings survive import; collection limits and invalid tier/category values produce explicit errors instead of truncation or guessed priorities. Recoverable invalid import rows retain dropped-row notices. App-created saved KBs restore without import caps or rekeying; malformed saved records remain inspectable/exportable with saving paused. Choosing a saved copy or the current workspace archives preserved copies before saving resumes.
- **Chunk recovery and source attribution.** Nested extraction/omission envelopes are checked inside per-chunk recovery. Failed neighbors cannot discard successful chunks; an entirely failed build preserves the current KB and retains raw failure diagnostics. Primary pointers are bound to the actual file/chunk with original model pointers retained. Optional quality/probe failures are disclosed.
- **Quote accounting and bounded admission.** Diagnostics distinguish attempted, matched, unverified and missing first-pass quotes. Both plain and de-hyphenated matching reject partial adjacent-digit matches such as `60` inside `600`; legitimate complete-token substrings and de-hyphenation remain supported. This explicitly approved change narrows omission admission. Primary quote failures and comparator/arrow disagreements remain warnings, and quote location does not prove fact entailment.
- **Anki preservation and comparisons.** Malformed fragments and physical ledger addresses survive parsing. Ambiguous neighboring line boundaries require a Text repair before export; clinical wording is not reconstructed. Numeric warnings preserve Unicode minus and complete exponent-bearing units, and include visible hints without changing warning severity.
- **Merge and edit review.** A second exact merge after proven alias normalization retains source unions, original addresses and normalization provenance. Manual repairs can use an explicit exact-merge action; differing Keep choices and nonidentical notes remain distinct. Text/Extra edits retain source associations while requesting fresh link review, acknowledged through Apply links. The association metric still does not claim semantic coverage.
- **Honest outcomes and evidence.** Empty, partial/truncated, structurally repairable and complete generation have distinct labels. Batch/source-check downloads share note provenance for merge and edit review. Suggestions and manual queue dispositions remain advisory; no automatic clinical correction, source-link erasure, model call or new semantic export gate is added.

The unified verifier passes **2,820 assertions**, all eleven unchanged frozen prompt hashes, prompt documentation and full JSX Babel transformation. The 256 added regression assertions exercise extracted live functions and handlers with synthetic data. The historical audit scripts and reports are retained unchanged; semantic-limit failures in the independent re-audit are not implementation targets that can be solved by structural validation. See the [implementation record](docs/reviews/anki-integrity-implementation-2026-09-18.md) for the final per-item disposition and checks. No live Gemini, private-material, browser, native IndexedDB, native PDF/PPTX or native Anki acceptance is claimed. CDN pins remain unchanged and all eight script resources plus both worker copies are rechecked for this release. See the [release verification record](docs/reviews/anki-v16.7-release.md).

## v16.6 Anki release (2026-09-13)

The user approved implementation as v16.6 after independent review of four v16.5 generated decks and Flash/Low checker reports, followed by adjudication of the supplied external review. The canonical file is `Nursing-Study-Suite v16.6.html`. The user subsequently authorized committing, pushing and publishing v16.6 as the latest release, with asset `Nursing-Study-Suite.v16.6.html`. No new live model measurement is claimed.

- Mixed Text/Extra contextual references are retained; visible Text takes precedence over Extra-only status. Same-note disjoint indices normalize without creating hidden coverage. Recovery history remains separate from citation recovery. Conflicting ranges, bad indices, invalid inventory roles and malformed JSON stay unresolved.
- Exact Condition tokens are computed from the existing safe canonical registry and supplied in each condition prefix. Conservative normalization and selection rules remain unchanged.
- Mixed source inventories and supported field receipts receive bounded advisory checks for suspicious context roles, noun-only citations with added predicates, and possible qualifier strengthening. These are review signals, not semantic verdicts or export gates. Literal hidden matches do not clear them.
- Focused runtime adapter and checker guidance preserves full propositions, substantive target destinations, useful Extra and faithful paraphrases. All eleven frozen constants and their baseline remain unchanged.
- Offline replay recovers 13 previously rejected records: OB improves 32/41→37/41 complete groups and med-surg 21/26→24/26. Both remain partial; eight unresolved records and one malformed JSON packet still require correction. These are parser results on saved responses, not evidence that card quality improved.

Verification and limits: [implementation note](docs/reviews/anki-v16.6-implementation.md). Private decks, KBs and raw reports remain ignored.

## v16.5 Anki release (2026-09-13)

The user approved the adjudicated implementation after four v16.4 subject exports and the follow-up external review, then explicitly authorized committing, pushing and publishing v16.5 as the latest release. The canonical application is `Nursing-Study-Suite v16.5.html`; its release asset is `Nursing-Study-Suite.v16.5.html`.

- **Scoped structural tags.** New structured-KB generation captures a hierarchical tag contract. Stray bare tokens are structurally ineligible; Topic/custom namespaces and existing unscoped records remain compatible. Repair preserves manual selection. Unknown names, disputed mappings and mixed conditions remain advisory; no majority-condition fallback is added.
- **Normalization evidence.** Every post-dedupe generation note retains its outcome and reason, before/after tags, mapped IDs and source location. Batch downloads preserve canonical/no-op and skipped outcomes as well as repairs. Source-check reports distinguish that capture from read-only checks of audit-snapshot notes; legacy history is unavailable rather than inferred from an empty edit list.
- **Approved generation instructions.** Only ANKI_MASTER_PROMPT changes among the eleven frozen constants, with an intentional baseline update and [exact diff](docs/history/ANKI-v16.5-target-allocation.diff). The [adapter diff](docs/history/ANKI-v16.5-adapter.diff) requires internal target allocation before composition, reconciliation after compression, preserved source relations/priority and equivalent-unit masking. The two-block fact-to-note map stays unchanged; no new target-output protocol, API call, model setting or semantic gate is introduced.
- **Evidence boundary.** The supplied exports demonstrate missing or untested targets and tag discrepancies, not a measured v16.5 improvement. Internal model planning is not an independently validated target inventory. Verification and remaining live measurements are recorded in [the implementation note](docs/reviews/anki-v16.5-implementation.md). Private course material remains outside Git.

## v16.4 Anki audit release (2026-09-13)

The user approved implementation of the recommendations adjudicated against four supplied v16.3 tests, then explicitly authorized committing, pushing and publishing v16.4 as the latest release. The canonical application is `Nursing-Study-Suite v16.4.html`; its release asset is `Nursing-Study-Suite.v16.4.html`. Flash / Medium, the generation adapter, all eleven frozen constants and their baseline remain unchanged.

- **Failure evidence.** All 72 supplied groups returned valid JSON; 64 passed validation and eight failed on five source-capital copying differences, two corrupted note IDs and one mixed hidden/context reference group. No truncation or transport failure was recorded. The 24,000-character packet ceiling remains; actual new wire payloads include the added source-address inventory and may require more groups. Private course material and per-card examples stay outside Git.
- **Exact addressing.** New requests use packet-local note handles and numbered source-token ranges. The app restores captured note IDs and exact source bytes. It does not infer an intended UUID, fold source units/capitalization or invent a cloze index. Hidden and contextual references remain distinct.
- **Accounted-for source.** The dynamic checker prompt starts with a complete source-token inventory, assigns each range to a target or explained context, separates meaningful list members, and compares full propositions including actor, modality, frequency and conditions. Accounting gaps fail that fact record. This is an explicit model inventory, not an independent semantic oracle: classifying an important detail as context can still be wrong. All-context facts enter advisory review; mixed inventories remain inspectable.
- **Partial evidence.** Independently valid fact/note records and findings survive malformed neighbors. Missing required records and invalid findings keep a group pending; explicit retries retain accepted work and exact captured requests. The private schema-4 report retains unresolved issues, original attempts and local note-handle maps. Transport and stale-source guards remain in force.
- **Whole-deck review.** The local queue searches captured notes across chunks and tiers for bounded literal candidates related to a flagged target. It reports candidate counts and eligibility, and warns about broad list-target receipts. No candidate automatically proves coverage or clears a finding. Warnings and review decisions never change notes, selection or export eligibility.

Validation and remaining measurements are recorded in [the implementation note](docs/reviews/anki-v16.4-implementation.md). No live Gemini calls or native Anki import were authorized or performed during implementation. New audit completion rates, target quality, latency and quota cost require a separate measured run.

## v16.3 Anki release (2026-09-13)

The user approved the follow-up audit and review changes and requested v16.3, including the previously stale visible version label, then explicitly authorized committing, pushing and publishing a new release. The canonical application is `Nursing-Study-Suite v16.3.html`; the release asset is `Nursing-Study-Suite.v16.3.html`. Flash / Medium remains the Anki default. All eleven frozen prompts and their baseline remain unchanged.

- **Audit recovery and retries.** Exact citations remain preferred. Unambiguous whitespace differences and a small explicit set of fact-initial prose capitals can recover to captured source bytes with a recorded diff; unknown words, units, numbers, symbols and inserted text remain strict. Malformed or truncated groups are quarantined while independent groups continue. Explicit Retry / resume reuses captured prompts/settings and skips accepted groups; transport failures stop the session. Reports retain attempts, failures, session history, canonical matches and pending groups.
- **Recall review stays advisory.** Local checks cover equivalent numeric ranges exposed on a front, numerical targets marked tested without the numeric target hidden, unexpected scripts absent from reliable linked sources, and suspect proposed fixes. Both visible-only and Extra-only targets enter review, with covered-elsewhere, intentional-context and manually fixed decisions. Decisions are bound to exact notes/source/tier and the applicable audit; edits invalidate them. They never change selection or block export.
- **Prompt scope.** Only the dynamic source-check builder gains suggestion constraints: preserve the three-cloze contract, avoid adding independent targets to existing bundles or answer-bearing hints, and preserve active higher-priority coverage when proposing duplicate removal. The generation adapter and frozen master are unchanged.
- **Evidence limits.** The supplied v16.2 tests comprised 1,188 notes across four subjects, two complete source checks and two failures. Offline replay recovered the isolated case-only citation failure and continued rejecting inserted text. These findings motivate software changes, not a clinical accuracy claim. No new live Gemini calls or native Anki import are authorized or performed. Verification is recorded in [the v16.3 implementation note](docs/reviews/anki-v16.3-implementation.md).

Earlier sections preserve their named release checkpoints.

## v16.2 Anki release (2026-09-13)

The user approved the follow-up improvements and Flash / Medium Anki default after eight v16.1 exports from four paired subjects, then explicitly authorized committing, pushing and publishing v16.2 as the latest release. The canonical application is `Nursing-Study-Suite v16.2.html`; its release asset is `Nursing-Study-Suite.v16.2.html`. Saved custom profiles remain intact; the Anki panel can apply the recommendation independently. Manual and other tool profiles are unchanged.

The implementation adds conservative alias-tag normalization, separate retrieval-label/cue and shared-gap diagnostics, manual source-link repair with history, independent checker settings, per-fact target and per-note field receipts, and status-aware private reports with timestamps and hashes. The dynamic KB adapter reinforces source-only Extra, supplied definitions, qualifiers and list recall; all eleven frozen constants and their baseline remain unchanged. Warnings remain advisory and no automatic semantic rewrite, new dedupe, or model call is added.

The paired evidence favors Medium for gradability, with no general source-fidelity winner. Only one supplied source check was complete; seven were unrun packets. The [release verification record](docs/reviews/anki-v16.2-implementation.md) distinguishes those findings from deterministic software acceptance: 1,775 assertions, full JSX parsing, unchanged frozen prompts, synthetic Chrome acceptance and all ten CDN checks pass. No new live Gemini calls are authorized or performed for this release. New generator/checker quality and native Anki import still require measurement.

Earlier sections below preserve their named release checkpoints and do not override this release scope.

## v16.1 Anki release (2026-09-11)

The user approved v16.1 to release the Anki source/retrieval and review tools committed at `6941e03`, together with a focused change to Extra. The canonical application is `Nursing-Study-Suite v16.1.html`; the intended release asset is `Nursing-Study-Suite.v16.1.html`. This supersedes the main-branch-only status of the checkpoint below. **Flash / Low remains the Anki Auto profile, and all advisory warning tiers remain unchanged.**

- **Focused prompt approval.** Phase 3.5 of `ANKI_MASTER_PROMPT` now makes Extra explicitly empty by default. It allows only a useful explanation or contrast explicitly supplied by the source and not already conveyed by Text, and rejects generic captions, restatements, and inferred nursing explanations. Six generic cue-caption examples are removed. Phase 3.75 and the rest of the prompt remain unchanged from the approved main-branch update. The [exact v16.1 diff](docs/history/ANKI-v16.1-extra-default.diff) records this focused change; the other ten frozen constants remain unchanged. The Anki baseline and generated documentation are updated deliberately.
- **What v16.1 releases.** The earlier [source/retrieval prompt revision](docs/history/ANKI-source-retrieval-update.diff), one-to-many source associations, actual review/source inspection, finding filters, local advisory checks, and explicit optional Prepare/Run source-check workflow are included. Findings and proposed corrections leave original notes intact; no new automatic API call, rewrite, dedupe, or export-blocking rule is added.
- **Latest supplied-export evidence.** Six exports from the updated main-branch HTML comprised two matched Low/Medium pairs plus an unpaired pharmacology Low run and an unpaired mental-health Medium run. Subject matching was checked against the supplied KBs rather than inferred from filename suffixes. Source fidelity and retrieval showed mixed gains and regressions; source-only Extra remained unreliable. These observations motivated the focused Extra change but do not measure that change's efficacy or establish a consistently superior thinking level. No private source excerpts or per-card findings are included in the repository documentation.
- **Release verification passed.** The unified verifier passes 1,579 assertions, full JSX Babel transformation, all eleven approved prompt hashes, live prompt documentation, and LF/version agreement. All eight script CDN resources and both PDF worker copies match their pinned SHA-384 values. Isolated Chrome source-review acceptance passes using synthetic notes and mocked Gemini. The [release verification record](docs/reviews/anki-v16.1-release.md) distinguishes these software checks from generation measurement. No new live Gemini calls were made for this release. New-prompt efficacy, source-check accuracy, and native Anki import/review remain unmeasured; a further live pilot requires separate run authorization.

The sections below preserve the state and evidence at their named checkpoints; they do not override the current v16.1 release scope.

## Anki source and retrieval main-branch checkpoint (2026-09-11)

The user approved this Anki implementation after four controlled Low/Medium export comparisons against their supplied knowledge bases, then explicitly authorized committing and pushing it. The application remains `Nursing-Study-Suite v16.0.html`; no version bump or tagged release was requested for this update. **Flash / Low remains the Anki Auto profile.** The paired reviews found wins and losses in both settings and did not establish a consistent source-fidelity benefit from Medium. These comparisons predate the new prompt and cannot measure its efficacy.

- **Approved prompt changes are applied.** Only `ANKI_MASTER_PROMPT` changes: Extra must stay source-supported and may be empty; a source-meaning re-audit preserves qualifiers and clinical relationships; list handling counts independently gradable targets even inside a single shared-index or comma/slash answer. The three-field output remains unchanged. The deliberately updated baseline and generated documentation match the [exact prompt diff](docs/history/ANKI-source-retrieval-update.diff); the other ten frozen constants are unchanged.
- **One fact can map to multiple notes.** The adapter now explicitly requests repeated one-edge mapping lines for legitimate splits, using the existing parser contract. Valid edges remain source associations, not proof of semantic coverage. The global all-tier linked-fact count does not prove that each substantive detail is recalled or that generated wording preserves its meaning.
- **Review is closer to the source.** The source inspector shows each actual masked front, hidden answers, and captured supporting fact text with condition and tier. Finding filters and note links help inspect and edit affected notes. Local advisory checks detect literal answers exposed on the front, conservative possible repeated targets, and inconsistent explicit F(C)/C(F) temperature pairs beyond displayed rounding. They preserve hints, siblings, units, comparators, and relevant context in their respective comparisons; they neither establish clinical correctness nor replace semantic review. Warnings, source conflicts, and candidate duplicates never change keep/export eligibility or exact dedupe.
- **An optional source check is explicit and bounded.** Prepare builds packets locally and displays the model, thinking level, and planned request count. A separate Run action consumes API quota; no call occurs automatically after generation or editing, and no repair/rewrite is applied. Packets use captured `fact.text` and actual review targets, include all note tiers to explain priority/selection, and use the chosen export tier for active scope. Primary groups are bounded to 24,000 serialized payload characters, with linked support retained; an oversized indivisible group fails preparation without truncation. The model reports advisory unsupported/changed-meaning/missing-target/duplicate-target/priority-loss/source-conflict findings. Each finding has a suggestion field for source-supported revised wording or a retrieval-target change; it stays empty when the source cannot establish a correction, including an unresolved source conflict. Originals remain intact. Unknown IDs, invalid verdict structures, truncated responses, cancellation, and stale notes/sources cannot silently become a complete current check. Completed groups and private evidence remain inspectable. Zero reported findings does not certify completeness.
- **Verification and measurement status.** The unified gate passes 1,563 assertions, including nine suggestion-field checks, the full JSX Babel transform, LF/version agreement, generated prompt documentation, and all eleven approved prompt hashes. Isolated synthetic browser acceptance passes warning/export isolation, source inspection and edit navigation, explicit mocked audits, suggestion display and evidence export with intact original notes, stale notes/KB, malformed evidence, cancellation/late replies, empty completed-batch audit controls, and the 360px layout; the optional harness is `tools/anki-source-review-browser-tests.js`. No live Gemini calls were made for this implementation. New-prompt efficacy and source-check accuracy remain unmeasured; a separately authorized paired pilot and native Anki import/review are still required before claiming those outcomes. Private comparison artifacts remain outside Git.

The sections below retain their release-specific history; statements about the restored v15.16 prompt or deferred one-to-many adapter describe those earlier checkpoints.

## v16.0 visual workspace (2026-09-11)

The canonical file is now `Nursing-Study-Suite v16.0.html`. The user's visual-update brief authorized the light blue/orange interface redesign and version bump, followed by explicit authorization to commit, push and publish the [v16.0 GitHub release](https://github.com/nursingschooltingz/Nursing-Study-Suite/tree/v16.0). This does not reopen the archived selective PDF-vision architecture or change the source-profile decision below.

The unified gate passes 1,372 assertions, including 27 new UI contracts. The existing eleven prompt hashes and baseline, card transcription/resize settings, dynamic prompts, generation/validation logic, storage/import/export contracts, model profiles and token ceilings are unchanged. Eight script CDN resources and both worker copies were rehashed successfully. Responsive synthetic Chrome checks and existing storage, worksheet, output-policy and PDF/photo checks are recorded in [the v16.0 visual report](docs/reviews/visual-update-v16.0.md). Live clinical generation, actual Anki import/review and native print acceptance remain outstanding; no course files or Gemini quota were used.

Navigation now names each workflow, settings are collapsible, narrow viewports start on the study content, and all six tools still remain mounted. Accessible labels, focus/state cues, readable evidence panels and responsive form/table layouts accompany the theme. Existing untracked production-review documents were left untouched.

## v15.18 remediation release (2026-09-11)

The published `Nursing-Study-Suite v15.18.html` contains the requested production-review remediation. The user explicitly authorized committing and publishing it as the next release on 2026-09-11. The prior v15.17 release remains intact. The eleven prompt constants and baseline, card prompt/resize constants, dynamic generation prompts, measured Anki mapping adapter, model profiles and token ceilings remain unchanged. Its final unified gate passes 1,345 assertions; isolated Chrome checks cover storage/replacement/source races, interrupted worksheet audits, rejected repairs, output resources, PDF worker integrity and photo decoding. The implementation and browser evidence, migration notes, and deferred acceptance are maintained in [the execution ledger](docs/reviews/remediation-execution-v15.17.md).

Persistence now orders writes/deletes and preserves ambiguous legacy copies for recovery. Export the active KB and recovery copies before downgrading; older versions cannot read the new fallback/tombstone metadata. Unicode dedupe fixes prevent new losses but cannot restore previously merged facts. Source replacement invalidates pending case/worksheet generation and current links; failed and incomplete artifacts remain inspectable with explicit export notices. Live source-based pipeline acceptance and actual Anki import remain unperformed; no private material or API quota was used for this implementation.

The v15.17 Anki example-only prompt candidate failed its live pilot and was rolled back with explicit user approval; the app still uses the exact pre-pilot prompt. Mapping correction and actual Anki import remain outstanding. Historical designs and prompt diffs are archived under `docs/history/`. Repository tooling requires exactly one suite HTML unless an explicit path is supplied; Proton Drive Name clash copies fail loudly. The README points to the [v15.18 release](https://github.com/nursingschooltingz/Nursing-Study-Suite/tree/v15.18).

This file carries release-specific evidence, unresolved measurements, and the current source profile. It is intentionally separate from the always-loaded `AGENTS.md`.

## Anki text-only reliability (v15.17)

- **Code-only stages A and B implemented.** Shared flat-cloze parsing blocks malformed notes at preview/export; manual selection is independent of structural eligibility. Edits cannot bypass pipe/newline checks.
- **Batch identity is conservative.** A replaced KB makes old notes stale. Sources and original mappings stay with their captured snapshot; active coverage, registry, numeric checks, and normal export stop. Aborted or superseded requests cannot publish late results.
- **Current counts and associations.** The UI distinguishes received notes, valid kept notes, and actual cloze review cards. Global linked facts and only the Anki registry entries follow edits, deletion, selection, and repairs. Style filters affect display only; tier filters affect export only.
- **Advisory numeric and collision checks.** Numbers compare complete value/unit tokens in revealed Text and Extra against validated linked fact text. Quote-only support, missing/partial mapping, unsupported notation, and stale batches have explicit statuses. This does not check comparator direction, value roles, or clinical entailment. Identical rendered fronts preserve case, punctuation, hints, and visible siblings; warnings never change selection.
- **Optional source pointers.** “Include source references” defaults off. Export-only footers deduplicate captured filename/location pairs, escape HTML safely, and show unavailable pointers. Pipe-delimited Text/Extra/Tags and current headers remain compatible.
- **Validation:** 904 deterministic assertions, all frozen prompt hashes and generated documentation, LF/version checks, and full JSX Babel transform pass after the approved rollback. The harness pins the restored prompt and rejected candidate hashes and retains the historical examples as formulation fixtures. All eight SRI pins matched their CDNs on 2026-09-11. The synthetic browser fixture exercised edit/repair/manual exclusion, deletion, tier/style filtering, cloze switching, inert markup, warnings, source export, empty regeneration, stale batches, and late response rejection. The registry remained stable between changes and preserved other artifact kinds.
- **Generation settings are preserved.** A0 SHA was `21fb5980f796649d3cb7f53f2f919e8b93e2136b` with 761 assertions. All eleven frozen prompts stayed unchanged through the code-only checkpoint `1da58a3`; the example edit and its approved rollback affected only `ANKI_MASTER_PROMPT`, now restored to its A0 bytes. Packet formatting, chunking, focus context, and the runtime mapping adapter retain their measured source hashes. Model/profile, transport, retry policy, and token ceilings were preserved.
- **The authorized paired pilot failed the revised example candidate.** The same scoped KB (40 conditions, 328 facts) completed eight chunks per run on 2026-09-11: 16 logical generation calls, no additional audit calls; actual HTTP retries were not independently counted. Baseline: 315 parsed/kept notes, 560 reviews, 328/328 linked facts, zero structural failures. Revised: 311 parsed notes, 147 four-field failures, 164 kept notes, 278 reviews, 170/328 linked facts. Another 26 revised notes placed explanation prose in Tags despite passing structural lint. No fictional-example contamination, numeric discrepancies or exact collisions were found; this does not establish clinical accuracy. Original revised responses are saved privately. Baseline rows, ledger and original diagnostics were captured from the UI and reproduced offline, but its original response bytes were not saved because the browser download failed. See `docs/history/ANKI-v15.17-validation.md`.
- **One-to-many mapping now has evidence, but the adapter is unchanged.** Three baseline notes legitimately split content from facts already mapped to other notes. Their missing edges support the conditional Stage D contract correction; they are not bad IDs, line numbers or parsing failures. A proposed adapter change needs a separate bounded live measurement and further call authorization.
- **The example rollback was explicitly approved and applied on 2026-09-11.** After reviewing the failed pilot, the user approved `docs/history/ANKI-v15.17-example-rollback.diff`. Its exact inverse restores Anki hash `353471cbee66c759341ad8f4d857fa75ea4051744a52771ce780fcf172efc548`. The baseline and prompt documentation now match the restored body; reliability code and the other ten frozen prompts are unchanged. No additional live calls were made for this rollback.
- **Import remains outstanding.** Native Anki control is unavailable in this session; no actual import/review was performed. Plain and source-reference exports retain three fields and the expected row counts. The actual revised export matches the replay byte for byte, but includes the 26 misplaced-tag rows and is not study-ready. Private evidence remains in gitignored `scratch/anki-pilot/`; no unrelated course files were inspected.

## Anki text-only retrieval (v15.16)

- **The Anki prompt revision was explicitly approved on 2026-09-09.** Only ANKI_MASTER_PROMPT changed; the other ten frozen constants retain their baseline. The exact change is in `docs/history/ANKI-v15.16-prompt.diff`.
- **Style checks are advisory.** Article clues, missing condition/topic + retrieval labels, repeated cloze indices, and fronts over the soft 15-word target never uncheck a note or block export. Exceptions need judgment; a missing anchor can be correct when the condition is the answer.
- **Preview models each cloze review.** Same-number gaps hide together, other cloze answers remain visible, and Extra appears after reveal. This previews the suite's flat text cloze syntax, not custom Anki templates or nested clozes.
- **The style filter changes review visibility only.** Export still includes all kept notes in the selected tier. Warnings update immediately when Text is edited.
- **Deterministic and browser checks pass.** All 761 assertions, the full JSX Babel transform, prompt documentation/hashes, and eight SRI pins pass. The browser fixture exercised masking, reveal, cloze switching, inert markup, filters, and editing with synthetic notes.
- **Live Anki generation remains unmeasured.** Deterministic checks cannot establish prompt adherence; a real-material generation and Anki import/review remain to be checked. No live Gemini calls were authorized or made for this change.

## NCLEX extractor

- **v15.15 fixes answer choices being mistaken for question numbers.** `nclexSplitByQNum` matched `1.` at a line start, which is both a stem marker and a first-choice marker. On a three-question Davis sample it returned the Q1 stem plus three Q1 choices as questions and lost Q2/Q3. `nclexDropOptionRuns` now detects printed choice runs by spacing and removes them from candidate starts.
- **All three drop guards are required.** A choice run must be preceded by something, must not exceed `NCLEX_OPTION_RUN_MAX`, and the question sequence must resume afterward. Each prevents a different false positive and has a harness case.
- **`NCLEX_OPTION_GAP`, `_RUN_MIN`, and `_RUN_MAX` are layout constants, not preferences.** Widening the gap or raising the maximum can make a genuine question list resemble a choice run and silently delete questions. Change only against a real PDF.
- **The fix is confirmed on live output.** A 2026-08-29 run on real source material confirmed that the filter holds on genuine `pdfLayoutText` output, including wrapped choices.
- **Mixed-marker selection remains untested.** The splitter chooses the pattern yielding the most distinct numbers. A book numbering stems `1.` and choices `1)` could let the choice pattern win while capturing choice lines. No known source does this. If a future extraction produces short fragments, measure this first; do not loosen the choice-run filter speculatively.

## v15.14 validation still outstanding

The deterministic gates pass, but these v15.14 paths still need real-material checks:

1. A chapter containing both `↑` and `↓` forms of the same lab; they must remain separate facts.
2. A hand-corrupted `sourceQuote` comparator; it must be reported.
3. A card transcribed and then its photo removed; it must not build.
4. One full-resolution phone photo through the downscale path, measured at two runs per card.
5. One split-mode run on a real Davis PDF to confirm windowed pairing recovers questions past the former 12,000-character cliff.

- **`kbQuoteOperatorsAgree` remains WARN tier.** It can false-positive on column/table spans as `reordered` misses do. A non-zero diagnostic deserves investigation, not automatic pass-2 discard, until a real corpus establishes the false-positive rate.
- **Card resize constants are prompt-class.** Changing `CARD_MAX_EDGE`, `CARD_JPEG_QUALITY`, or `CARD_RESIZE_ABOVE_BYTES` can change OCR accuracy and therefore requires two runs per card.
- **`responseSchema` remains deliberately unimplemented.** It changes model output shape even though it does not touch frozen prompt bytes. It needs a real batch before adoption.
- **Per-operation token budgets are rejected.** `maxOutputTokens` is a ceiling, not a reservation, and Gemini 3 thinking shares the budget. Since v17.13 the ceiling is per model rather than universal. Since v18.2 both Flash and Argon get 65,536; v17.13 had set Argon to 32,768 from an unchecked limit. `geminiRequest` chooses it from the model ID; no operation sets its own.
- **All eight SRI pins were verified again on 2026-10-14 for v18.2**, together with both PDF worker copies. Recheck every pin on an application version bump.
- **`.gitattributes` pins `* -text`.** If the harness fails wholesale after a Git operation, check line endings first; every extraction anchor assumes LF (`\n`).

## Live-generation evidence

- **The item-audit gate has been measured.** Ten fixture items across three runs plus a six-call top-up produced zero verdict flips, zero false fatals on sound items, and both seeded defects caught and correctly named every run.
- **Fact coverage is confirmed working.** Live runs reported 18/30 and 23/30 where the metric had previously been structurally limited to zero.
- **Real usage is required after generator-pipeline changes.** Every v15.8 and v15.9 defect came from live Knowledge Base generation rather than synthetic fixtures.
- **Proton Drive Name clash copies can contain newer work.** During v15.9, three of four edits landed in a fork while the canonical filename retained only the first. The resolver now stops on clash filenames, but a human must still diff both copies before deleting either.
- **Test Plan Alignment remains WARN-only.** The generator does not receive the Test Plan activity statements.
- **The 2026 category label remains unverified.** Keep *Safety and Infection Control* until a primary NCSBN source confirms whether it became *Safety and Infection Prevention and Control*.

## Flashcard ingestion and the v16 boundary

- **Flashcard ingestion is not v16 multimodal PDF ingestion.** Card photos have no text layer, so pass 1 transcribes a photo and pass 2 gives only that transcript to the existing frozen extractor. Pass 2 must never receive the image.
- **The transcript is the trust boundary.** A digit misread in pass 1 can verify perfectly against the wrong transcript downstream. Repeat runs measure self-agreement, not accuracy, so transcripts and every clinical number require human review.
- **Front/back pairing is correctness-critical.** Davis backs contain the running header and card number but no condition name. `cardMergeFaces` joins category plus card number, front first.
- **`CARD_TRANSCRIBE_PROMPT` is tunable but load-bearing.** It must never guess a number, expand an abbreviation, or normalize symbols, and it must route unrecognized headings to `other`. Remeasure at two runs per card after an edit.
- **v16 PDF vision remains unapproved and unbuilt.** The architecture in `docs/history/Nursing-Study-Suite-v16-spec.md` is retained for a future source-profile change. The §11 benchmark is not currently needed because the maintained PDF sources do not contain facts that exist only in raster visuals.

## Current source profile

There are two source classes and they deliberately take different paths:

1. **Specialized text-first nursing PDFs.** They have no image tables, ECG strips, or raster-only figures, so the central v16 premise does not hold. Two-column reading order can break provenance quotes without losing fact content.
2. **Photographs of printed Davis-style flashcards.** They have no text layer and use the v15.12 transcription path.

If PDFs become actual textbook chapters with clinically important raster content, reopen the v16 spec and run its §11 benchmark first. Card photos alone do not trigger that architecture.

- **Two-column card backs are handled by transcription.** Vision reads the columns into transcript order; do not loosen the PDF quote matcher for them.
- **Two-column text PDFs create provenance failures, not demonstrated content loss.** The model receives the complete chunk and can extract the fact, but a verbatim quote may fail after column-major text scrambling.
- **The composition probe stays.** It is off by default, costs nothing when off, and provides a cheap way to retest the source-profile assumption if materials change.

## Quote-verification evidence

- **De-hyphenation is confirmed on live output.** A cardiovascular chapter produced 190 failed quotes: 83 hyphenation/ligature, 107 reading order, and zero partial/absent/too-short. After the additive fallback, hyphenation fell to zero, `dehyphSaved` was 77, first-pass misses fell from 182 to 97, and audit discards from 8 to 3.
- **No fabricated quotes were observed across the two measured runs** (about 370 quotes). A future meaningful `absent` count is therefore a signal, not expected noise.
- **The de-hyphenation fallback remains additive to the plain path.** `kbQuoteInSource` tries plain normalized matching first and consults de-hyphenation only after failure. The approved 2026-09-18 change applies the same adjacent-digit boundary check to both paths, so the historical acceptance of partial numeric tokens is intentionally narrower. This does not authorize looser comparison, source reordering, or changes to the WARN-only operator policy.
- **A non-zero `hyphenation` diagnostic is now a regression signal.** The classifier is reached only after both plain and de-hyphenated matching fail; pointing it at the promoted matcher would erase this signal.
- **Reading-order failures are accepted.** No matcher loose enough to bridge multi-column distances is safe for clinical doses. The fact remains available while its verbatim proof is marked unverified.
