# Changelog

All notable changes to the Nursing Study Suite.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

This file records release history. Deliberate engineering decisions live in `DECISIONS.md`; current evidence and open work live in `CURRENT_STATE.md`.

Releases use the unified verifier for Babel parsing, regression assertions, prompt documentation, and all 11 frozen prompt hashes. Through v15.15, the constants retained their v14.x bytes. The published v16.0 release retains the approved v15.16 Anki prompt after the v15.17 example experiment and its explicitly approved rollback. The approved source/retrieval and Extra updates are recorded under v16.1 below.

---

## [25.0] — 2026-11-28

**Production Hardening, Full Raw + NCLEX Pro JSON Exports, Gemini 4 128K Long-Decode, Core/UI Split & Zero-Babel Local Verifier.** Completes the full production-readiness remediation pass across the standalone offline suite and Option C encrypted Cloudflare Workers PWA (`Nursing-Study-Suite v25.0.html` + `cloudflare-app/`). All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added & Upgraded

- **Gemini 4 128K long-decode ceiling (`131,072` tokens).** Raised `GEMINI_OUTPUT_CAP`, `NEON_OUTPUT_CAP`, and `ARGON_OUTPUT_CAP` from `65,536` to `131,072` so long-decode requests can use multi-hop `FinishReason.CONTINUATION` + `continuationToken` while retaining `generateContent` and `store: false`. Added `xhigh -> high` clamping for Carbon and Argon across both model slots.
- **Full `.json` export parity & clinical review prompt.** Added structured raw `.json` and NCLEX Pro `.json` exports across Anki, NCLEX Extractor (including prose MCQ leading-label parsing and Ordering `parsed.steps`), NCLEX Generator, and Case Studies (single + packet), plus the reusable clinical review prompt in `docs/ANTIGRAVITY-NCLEX-REVIEW-PROMPT.md`.
- **Upgraded `marked` to exact `18.3.0` & pinned all devDependencies.** Verified clinical GFM lab tables, nested lists, blockquotes, `<div class="pagebreak"></div>`, `<details>`, and external links against `marked@18.3.0` + `DOMPurify@3.5.0`.

### Security, Performance & Architecture

- **Hosted PWA & Worker hardening (`cloudflare-app/`).** Added authenticated `/api/nclex-proxy/*` server-side upstream pinning, offline-resilient `tryResumeSession` (evicting IDB only on HTTP `401`), encrypted PBKDF2+AES-GCM+AAD rollback snapshots in `set_passphrase.mjs`, malformed `/api/kb/:id` HTTP `400` handling, binary `application/octet-stream` KB `PUT` roundtrips, destructive cloud KB delete confirmation, decoupled hydration/lock sequencing, lazy-cached `pdf.worker` Service Worker with prior hashed cache retention, and deterministic PNG PWA/Apple touch icons (`icon-180.png`, `icon-192.png`).
- **Bounded 2-lane runner concurrency & split-pairing fix.** Replaced hardcoded 500 ms sequential sleeps in NCLEX inline/split and Gizmo AI runners with bounded 2-lane `itemRunPool(2)` preserving deterministic chunk ordering, and fixed unnumbered (`number: 0`) split-mode AI pairing collisions.
- **Core/UI extraction & zero-Babel local verifier.** Extracted all 21 `React.createElement` UI components/hooks from `src/core/09-nclex-pro-sync.js` into `src/ui/01b-nclex-pro-ui.jsx` (`09-nclex-pro-sync.js` now has zero `React.createElement` calls), replaced scratch `@babel/standalone` verification in `verify-repo.js` with local pinned `esbuild` + `acorn@8.19.0` lexical AST free-identifier checks, hardened `bootFail` to DOM `textContent` only, and added `--out` path guards against overwriting `src/`/`scripts/`/`cloudflare-app/`.

### Verification

- **4,277 passed · 0 failed** in `node verify-repo.js` (13 frozen prompts unchanged, deterministic `scripts/build.mjs --check` dual-output parity, `acorn` + `esbuild` AST check with 0 undeclared references, V8 compile + `bootSmoke` across `App` and all 9 tools) + **8/8** Suite Worker tests + **4/4** Cross-Repo Wire E2E tests.

---

## [24.0] — 2026-11-28

**Path 2 Modular ESBuild Dual Output + Option C Dedicated Encrypted Cloudflare PWA + P0–P2 Production Hardening.** Splits the application source into clean domain and UI modules under `src/` built deterministically via `esbuild` (`scripts/build.mjs`) into BOTH (a) a strict-CSP minified Cloudflare Workers PWA (`cloudflare-app/`) with separate Vault v2 PBKDF2-600k/AES-256-GCM cloud sync across devices and (b) a self-contained standalone offline HTML backup (`Nursing-Study-Suite v24.0.html`) with zero `@babel/standalone`, zero external runtime CDNs, and self-hosted `react@18.3.1`, `react-dom@18.3.1`, `marked@15.0.12`, `dompurify@3.5.0`, and `pdfjs-dist@4.10.38` (>= `4.2.67`, closing CVE-2024-4367 at the library level). All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Architecture & Security

- **Self-hosted runtime & zero `@babel/standalone` (Path 2).** Eliminates runtime JSX compilation, `'unsafe-eval'`, the 500 KB Babel deoptimization ceiling, and all external runtime CDNs (`cdnjs.cloudflare.com` and `cdn.jsdelivr.net`). Both `Nursing-Study-Suite v24.0.html` and `cloudflare-app/public/` run pre-compiled ES2022 JS and self-hosted `pdfjs-dist@4.10.38` ESM workers (while retaining `isEvalSupported: false` defense-in-depth).
- **Dedicated Encrypted Study Suite Cloudflare Worker (Option C).** Adds `cloudflare-app/` with a separate Vault v2 passphrase (fail-closed HTTP `503` until initialized via `node scripts/set_passphrase.mjs`), Durable Object SQLite chunked encrypted storage for per-KB blobs, Generation Ledger, and non-secret Settings, dynamic exact-origin CSP, and authenticated `/api/config` for auto-filling `NCLEX_PRO_ORIGIN`. Your Gemini API key (`suite_key`) stays strictly in `sessionStorage` and is never uploaded to Cloudflare or persisted to `localStorage`.
- **Production Hardening (P0–P2).** Adds Carbon `thinkingLevel` guards (`xhigh` rejected, `low`/`medium`/`high` explicit), O(N) cursor SSE parsing, per-hop continuation retries, per-key `store:false` cache scoping, safety-critical Bridge Tier-1 floor, `kbFactView` WeakMap witness caching, O(S) `cdDelta`/`cdInherit` clinicalData compaction, canonical trap tag alignment, null-prototype tombstones, 32 MB gunzip bomb cap, FSRS-7 dual-trace retrievability parity with NCLEX Pro (`< 1e-9` drift), PUT 401 key-cache eviction, `sessionStorage` redaction in `redactApiSecrets`, and block-ordered AST + non-empty fixture `bootSmoke` verification.

---

## [23.4] — 2026-11-28

Upgrades **NCLEX Pro** E2E cloud sync and FSRS weak-tag pull to **NCLEX Pro Vault v2** (`kdfVersion = 2`, domain-separated PBKDF2-SHA256 salts, endpoint-bound AES-256-GCM AAD, gzip-compressed sync blobs, `encVer: 2`, and non-negative integer `expectedRev` guards). All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Changed & Hardened

- **NCLEX Pro Vault v2 session (`nclexProVaultSession`).** Strictly validates `/api/meta` (`configured`, `kdfVersion === 2`, integer `iterations` in `[200000, 2000000]`, distinct `>= 16`-byte `authSalt` and `encSalt`), includes `kdfVersion` in the in-memory derived-key cache key, derives PBKDF2-SHA256 auth tokens and AES-256-GCM keys in parallel with domain-separated salt prefixes (`nclex-auth-v2:` and `nclex-enc-v2:`), binds endpoint-specific AES-GCM `additionalData` (`nclex-v2:<blobKey>`), rejects truncated ciphertexts (`< 28` bytes), auto-decompresses gzipped sync blobs (`0x1f 0x8b`) via `DecompressionStream('gzip')` while retaining uncompressed UTF-8 JSON compatibility, and gzip-compresses uploads via `CompressionStream('gzip')` when available.
- **Endpoint-bound AAD, `encVer: 2`, and `expectedRev` guards (`nclexProSyncToCloud`, `nclexProSyncFlashcardsToCloud`, `nclexProPullWeakTagPrescription`).** Binds `/api/progress` (`progress:v2`), `/api/ai-bank` (`ai_bank:v1`), and `/api/ai-flashcards` (`ai_flashcards:v1`) across every encrypt/decrypt call, attaches `encVer: 2` to `/api/ai-bank` and `/api/ai-flashcards` `PUT` bodies, and clamps invalid/negative remote `rev` values to `expectedRev = 0`.

### Verification

- **4,251 passed · 0 failed** in `node verify-repo.js` (4 new live behavioral assertions across `tools/nclex-pro-sync-tests.js` and `tools/v22-6-fsrs-prescription-tests.js`, plus v2 vault fixture updates in `tools/v22-5-suite-and-sync-tests.js` and `CompressionStream` global declaration in `verify-repo.js`).
- **Prompt bytes & CDN SRI pins.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` synced for `v23.4` across all 25 prompt constants and all 5 dynamic builders; all 7 pinned CDN `<script>` resources plus both `PDF_WORKER_URLS` copies verified via SHA-384 (`9/9`, `0` mismatches).

---

## [23.3] — 2026-11-24

Fixes false-positive **`Ordering answer must use every presented step exactly once`** validation failures in **05 · NCLEX Generator** when ordering keys use sequential `1..n` ordinal prefixes (`1. Step A -> 2. Step B -> ...`) or full-sentence trailing periods, and aligns **NCLEX Pro** worksheet sync ordering resolution with `ngOrderingAnswers`. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Fixed

- **Ordering answer normalizer & validator (`ngCanonicalOrderingAnswers`, `ngOrderingAnswers`).** Recognizes sequential `1..n` ordinal prefixes (`1. `, `1) `, `(1) `, `Step 1: `) on inline arrow-separated ordering answers and handles optional trailing periods on full-sentence steps so valid verbatim sequences restate cleanly to `Step 1 → Step 2 → ...` and pass deterministic validation without skipping the batch's AI rubric review or used-fact ledger commit. Preserves the v17.15 safety contract rejecting ambiguous non-sequential/rank inline numbers (`2. Alpha -> 3. Beta -> 1. Gamma`) and partial numbering.
- **NCLEX Pro worksheet ordering sync (`nclexProConvertWorksheet`).** Resolves Ordering items through `ngOrderingAnswers` first before line-by-line fallback so canonical arrow-separated and sequential-ordinal ordering keys map to their exact 0-based indices while keeping fail-closed `skipped` behavior for unmapped keys.

### Verification

- **4,247 passed · 0 failed** in `node verify-repo.js` (4 new live behavioral assertions across `tools/worksheet-remediation-tests.js` and `tools/nclex-pro-sync-tests.js`).
- **Prompt bytes & CDN SRI pins.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` synced for `v23.3` across all 25 prompt constants and all 5 dynamic builders; all 7 pinned CDN `<script>` resources plus both `PDF_WORKER_URLS` copies verified via SHA-384 (`9/9`, `0` mismatches).

---

## [23.2] — 2026-11-24

Defaults **Knowledge Base** extraction to **two parallel lanes**, fixes NGN **Matrix `no correct answer` / `got 0`** validation failures by requiring `correctAnswers` in `CASE_STUDY_JSON_SCHEMA` and hardening `caseNormalizeParsedNgnFields`, adds a **cross-session Topic Progress Bar & untouched-topics-first rotation** across both **05 · NCLEX Generator** and **06 · Clinical Case Study Generator**, moves **packet-level and per-case red validation banners** strictly to the trailing **Warnings, Errors & Review Appendix** by default, and aligns **NCLEX Pro sync tags** (`clinicalLayer`, hierarchical `tags[]`, and clean mixed-case `conditionNames`). All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Fixed & Improved

- **Two parallel lanes enabled by default (`KnowledgeBaseBuilder`).** Changes default `laneCount` from `1` to `2` so Knowledge Base builds process two chunks concurrently in original page order out of the box (still toggleable off for rate-limited free-tier keys).
- **NGN Matrix `"no correct answer"` / `"got 0"` & empty-stages schema fix (`CASE_STUDY_JSON_SCHEMA`, `buildCaseStudyJsonSchema`, `caseNormalizeParsedNgnFields`).** Adds `'correctAnswers'` to `questions.items.required` with `minItems: 1` (plus `minItems: 1` on `stages` and `questions` to prevent empty `stages: []` responses) and explicit Matrix/Bowtie/Cloze format descriptions so Gemini constrained JSON decoding no longer omits `correctAnswers` on Matrix items. Hardens `caseNormalizeParsedNgnFields` to deterministically rescue harmless model placement/separator drift (`matrix.correctAnswers`, `matrix.answers`, per-row `correctColumn`/`correctAnswer`, `"R1 -> Indicated"` pairs, and legacy `cloze.blanks`) without ever inventing genuinely missing keys.
- **Clinical threshold comparator phrasing (`CASE_TH_COMP_RES`, `CASE_TH_POST_RES`, `caseParseThresholds`).** Recognizes `"more than"`, `"fewer than"`, `"exceeds"`/`"exceeding"`, `"up to"`, and postfix `"N unit or more/greater/higher/less/lower/fewer"` (while preserving negated `"no/not more than"` and `"does not exceed"` as `<=`) so instantiated values like `"16 mm Hg"` against *"a difference of more than 15 mm Hg"* validate cleanly instead of failing with `no parseable threshold`.
- **Cross-session Topic Progress Bar & untouched-topics-first rotation (`genLedgerTopicKey`, `genLedgerRecord`, `genLedgerExcludeTopicSet`, `genLedgerTopicScopeStats`, `caseCollectUnrecordedPacketTopics`, `GenLedgerControl`, `caseSliceBroadMixedEntries`, `selectCaseFactsMulti`, `caseBuildBatchTargets`, `caseEstimateWavePlan`, `caseRunBatchWithEnv`, `caseRunSingleWithEnv`, `ngBatchStart`, `ngAllocateBatch`, `ngRunGeneratorWithEnv`, `NCLEXGenerator`, `CaseStudyGenerator`).** Extends `latte_gen_fact_ledger_v1` additively with per-KB `topicIds[]` (auto-derived alongside explicit topic keys and backward-compatible with prior `factIds`-only saves), displays a live cross-session **Topic progress** bar inside `GenLedgerControl` on both workbenches (plus a 1-click **Mark packet topics used** notice when unverified failed cases sit in the current Case Packet), and prioritizes untouched topics first on follow-up Case Study waves, separate-case Batch Queues, and NCLEX `New Worksheet` / `+ Append` runs before transitioning to Pass 2.
- **All red validation boxes grouped at the end after Answer Keys by default (`casePacketToMarkdown`, `caseComposeSingleExportMd`, `ngBuildWorksheetMd`, `n2aConvertText`).** When `Warnings, errors & review appendix` is set to **Grouped together at end (default)**, moves the packet-level red `PACKET CONTAINS UNVERIFIED CASE(S)` box, per-case worksheet red banners, page-1 TOC `⚠ FAILED VALIDATION` flags, and single-case / NCLEX top `Unverified` boxes strictly into the trailing `# Warnings, Errors & Review Appendix` after the Answer Keys (preserving classic `'inline'` and `'top-of-key'` modes unchanged). Updates `n2aConvertText` to detect trailing `FAILED VALIDATION` stamps for `NeedsReview` tagging and stop key parsing before the trailing appendix.
- **NCLEX Pro sync tag parity & mixed-case `conditionNames` fix (`nclexProKbMeta`, `nclexProComposeTags`, `nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertAnkiDeck`).** Fixes mixed 2–3 topic Case Studies pushing concatenated `"A + B + C"` strings into `conditionNames` as fake single conditions, derives `clinicalLayer` (`'rn'` | `'bridge'`) from cited KB facts, and attaches deterministic Anki-compatible hierarchical `tags[]` (`Tier::*`, `Layer::*`, `Concept::*`, `Condition::*`, `Nursing::PLATE::*`, `Trap::*`, `CJMM::*`, `Source::Suite::*`) across synced NCLEX questions, Case Study items, and Flashcards.

### Verification

- **4,243 passed · 0 failed** in `node verify-repo.js` (10 live behavioral assertion suites in `tools/v23-2-updates-tests.js`).
- **Prompt bytes & CDN SRI pins.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` updated for `v23.2` across all 25 prompt constants and all 5 dynamic builders; all 7 pinned CDN `<script>` resources plus both `PDF_WORKER_URLS` copies verified via SHA-384 (`9/9`, `0` mismatches).

---

## [23.1] — 2026-11-24

Adds automatic **`RECITATION` chunk-splitting fallback** in **02 · Knowledge Base** across both Pass 1 extraction and Pass 2 omission audit so a Gemini `FinishReason.RECITATION` stop no longer discards an entire multi-page chunk. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Fixed & Improved

- **Pass 1 `RECITATION` auto-split & retry (`KnowledgeBaseBuilder` `processJob`).** When Gemini stops primary KB extraction with `finishReason === 'RECITATION'`, the builder now preserves `e.partialText` diagnostics and halves/requeues the chunk via `kbSplitChunk` (by page/slide boundary first, then by paragraph/line break down to `depth < 4`, matching the `MAX_TOKENS` fallback) instead of failing the entire multi-page chunk with `0` facts. Surviving pages and halves merge in original source order while any still-indivisible flagged slice fails cleanly with `Response stopped by the provider: RECITATION (cannot be split further)`.
- **Pass 2 omission-audit `RECITATION` auto-split (`KnowledgeBaseBuilder` `processJob`).** When the optional omission audit stops with `RECITATION`, `auditQueue` halves and retries sub-chunks against the Pass 1 inventory, grounding each recovered fact strictly against its sub-chunk's normalized text and per-page pointer (`sourcePointer.location`). If all split audit sub-chunks succeed, `auditStatus` is `'complete'`; if one indivisible slice still hits `RECITATION`, surviving recovered facts are kept and `auditStatus` is recorded as `'partial'` alongside the sub-chunk warning.

### Verification

- **4,233 passed · 0 failed** in `node verify-repo.js` (5 new live behavioral assertions in `tools/anki-integrity-source-regression.js` covering Pass 1 `RECITATION` page splitting, 4-page single-page failure isolation, indivisible Pass 1 failure diagnostics, Pass 2 audit `RECITATION` splitting with per-page pointers, and partial Pass 2 audit recovery).
- **Prompt bytes & CDN SRI pins.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` regenerated for `v23.1` across all 25 prompt constants and all 5 dynamic builders; all 7 pinned CDN `<script>` resources plus both `PDF_WORKER_URLS` copies verified via SHA-384 (`9/9`, `0` mismatches).

---

## [23.0] — 2026-11-23

Production hardening release across **Gemini transport & implicit prefix caching**, **PDF export**, **NCLEX Pro E2E cloud sync & optimistic concurrency**, **fail-closed NGN converters**, **cross-KB FSRS leech isolation**, **Case Study FSRS focus injection**, and **CLI PDF parser DoS bounds**. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Security & Privacy

- **User-configurable NCLEX Pro Vault URL (`NCLEX_PRO_DEFAULT_URL = ''`, `NCLEX_PRO_URL_KEY`, `nclexProNormalizeUrl`, `nclexProLoadUrl`, `nclexProSaveUrl`, `NclexProSettingsField`).** Removed the hardcoded personal `workers.dev` URL from the public GPL-3.0 HTML and CSP `connect-src` (`https://*.workers.dev` + localhost). Users configure their own Vault URL once in **Study settings** (persisted in `localStorage` with cross-tab sync).
- **Hardened sync transport (`nclexProFetch`, `nclexProVaultSession`, `nclexProScrubSecret`).** Enforces HTTPS (or localhost), exact origin matching against the configured Vault URL, `redirect: 'error'`, a 30-second `AbortController` timeout, in-memory PBKDF2 key caching (cleared on passphrase/URL change or `401`), and redaction of both raw and URI-encoded passphrases from error messages.
- **Zero `document.write()` PDF export (`exportAsPdf`).** Replaced `win.document.write(html)` with `DOMParser` + `importNode`/`replaceChild` (falling back to `printViaIframe`), preserving `win.opener = null`, `sessionStorage.clear()`, and single `#lp-print` click binding.
- **DoS & import size bounds (`NCLEX_PRO_MAX_IMPORT_BYTES`, `tools/pdf-toc-slice.js`).** Enforced a 25 MB file-size cap on `NclexProWeakTagBridge` JSON imports, enforced `MAX_XREF_ENTRIES` in `fallbackScanObjects()`, and added `MAX_OUTLINE_NODES = 25000` with shared cycle detection in `readOutlineItems()`.

### Fixed & Improved

- **Optimistic concurrency & LWW tombstones (`nclexProSyncToCloud`, `nclexProSyncFlashcardsToCloud`).** Cloud sync now sends `expectedRev`, automatically re-fetches, merges, and retries up to 3× on HTTP `409 Conflict`, and uses timestamped LWW tombstones (`deletedSetAt`, `deletedCaseAt`, `deletedDeckAt`) so newer re-syncs cleanly supersede older deletions.
- **Fail-closed NGN & Ordering converters (`nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertCasePacket`, `nclexProConvertAnkiDeck`).** Malformed or unmapped Bow-Tie, Matrix, Cloze, and Ordering items are now skipped and reported in the sync banner rather than silently emitting index-0 or identity answers; Calculation uses the unified range regex; Anki decks emit both `cardCount` and `count`, `updatedAt`, and active scope suffixes so filtered subsets do not overwrite full decks.
- **Cross-KB leech isolation & Case Study FSRS focus (`nclexProAnalyzeWeakTagPrescription`, `nclexProApplyPrescriptionToCases`, `caseBuildPrompt`, `CaseStudyGenerator`, `NclexProWeakTagBridge`).** Blocks foreign-KB bare and scoped leech IDs from unlocking colliding `fact-*` IDs in the active KB; forwards FSRS `focusOutcomes`/`focusContext` and primary `conditionId` into `CaseStudyGenerator` → `caseBuildPrompt` without perturbing `caseSplitSystemPrompt().systemInstruction`; retains raw cloud snapshots for accurate KB-switch re-analysis.
- **Gemini transport, prefix caching & safety cleanup (`SAFETY_SETTINGS`, `geminiRequest`, `ngRunGeneratorWithEnv`, `n2aRunImagesWithEnv`, `cardTranscribe`).** Dropped deprecated `HARM_CATEGORY_CIVIC_INTEGRITY`; fixed the sticky `retriedStore` stream-drop bug so dropped streams after a `store: false` fallback throw `Incomplete response` instead of returning `undefined`; accumulated `cachedContentTokenCount` across continuation hops; hoisted static NCLEX Generator rules into `systemInstruction` (`staticSysPrompt`) and enabled `stream: true` on NCLEX item repair and `n2aRunImagesWithEnv`; removed the inline duplicate `CARD_TRANSCRIBE_JSON_SCHEMA` fallback.

### Verification

- **4,228 passed · 0 failed** in `node verify-repo.js` (including all 13 frozen prompt hashes in `prompt-baseline.json`, `Prompts.md`, Babel `< 390 KB` budget with `GizmoChunkAndAllPanels`/`GizmoPreviewDisclose` hoisted to plain script, and V8 compile + render smoke).

---

## [22.6] — 2026-11-23

Adds the **closed-loop NCLEX Pro FSRS-5 Weak-Tag Prescription Bridge & Leech Fact Re-Angling** across **05 · NCLEX Generator** and **06 · Clinical Case Study Generator**, enabling 1-click E2E-decrypted cloud pull (`/api/progress` + `/api/ai-bank` + `/api/ai-flashcards`) or offline JSON import so FSRS forgetting curves, weak `(Condition × P-LATE × Trap)` clusters, and lapsed Leech `fact-*` IDs from NCLEX Pro automatically scope fresh targeted questions and unfolding clinical cases. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added

- **Closed-Loop FSRS-5 Weak-Tag Prescription Analyzer & Cloud Pull (`nclexProStableAiNumericId`, `nclexProFsrsRetrievability`, `nclexProIsLeechSr`, `nclexProAnalyzeWeakTagPrescription`, `nclexProPullWeakTagPrescription`).**
  - Computes exact FSRS-5 power-law Retrievability $R(t, S) = (1 + \frac{19}{81}\frac{t}{S})^{-0.5}$ and Leech status (`lapses >= 3` or `lapses >= 2` with `difficulty >= 6.8`) across both compact `nclex_pro_weak_tag_prescription` exports and raw decrypted `progress:v2` payloads (joining `flashcardSr` to `/api/ai-flashcards`, `questionHistory` to `/api/ai-bank` via `nclexProStableAiNumericId`, and cumulative `conditionTotals`/`conceptTotals` from published Q-Banks).
  - Resolves weak Condition names/aliases, Giddens Concepts, P-LATE buckets (`Patho`, `Look`, `Analyze`, `Treat`, `Educate`), 4-Pillar Exam Traps, and same-KB `fact-*` IDs against `kbFactView(kb)` under strict origin allowlisting (`NCLEX_PRO_ALLOWED_ORIGINS`) and passphrase redaction on error.
- **Step 01 Prescription Bridge & Leech Fact Re-Angling (`nclexProApplyPrescriptionToNclex`, `nclexProApplyPrescriptionToCases`, `NclexProWeakTagBridge`, `AnkiNoteDiagnostics`, `NCLEXGenerator`, `CaseStudyGenerator`).**
  - Adds a collapsible **🎯 Prescribe from NCLEX Pro FSRS** panel inside Step 01 of **05 · NCLEX Generator** and **06 · Clinical Case Study Generator** with **☁ Pull FSRS Weaknesses**, **📂 Load Rx / Progress .json**, and **📋 Paste JSON**.
  - In **05 · NCLEX Generator**, scopes weak KB conditions/concepts at Tiers 1–2 and populates `outcomes` + `focusContext` so `ngFocusPlan` prioritizes weak `(Condition, P-LATE, Trap)` clusters while leaving `points` untouched so persisted KB `numberedPoints` (`[P#]`) still inherit cleanly.
  - In **06 · Clinical Case Study Generator**, scopes multi-condition mixed cases (auto-selecting **Differential / Twin Tie-Breaker** framing when `TwinContrast` traps are weak across $\ge 2$ conditions) and enables high-transfer NGN formats (`bowtie`, `matrix`, `trend`, `sata`, `cloze`).
  - Adds an opt-in **"Unlock lapsed Leech fact(s) from prior used-fact exclusion for fresh clinical re-angling"** checkbox (on by default) that selectively removes only lapsed Leech `fact-*` IDs from `nclexExcludeSet` / `caseExcludeSet` while keeping mastered previously-used facts excluded.

### Verification

- **4,222 passed · 0 failed** in `node verify-repo.js` (9 new behavioral assertions in `tools/v22-6-fsrs-prescription-tests.js` covering FSRS-5 $R(S,S)=0.90$ math, Leech detection, compact prescription + raw `progress:v2` KB mapping, E2E PBKDF2 + AES-256-GCM `/api/progress` cloud pull, origin allowlist + passphrase redaction, Leech-only ledger unlocking, and component render smoke).
- **Prompt bytes & Babel budget.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants and all 5 dynamic builders; `AnkiNoteDiagnostics` hoisted to plain script so `<script type="text/babel">` stays below the `390 KB` Phase 5 budget and `500 KB` ceiling with `0` AST undeclared references across all 4 inline script blocks.
- **CDN SRI pins.** All 7 pinned CDN `<script>` endpoints plus both `PDF_WORKER_URLS` copies verified via SHA-384 digest match (`9/9`, `0` mismatches).

---

## [22.5] — 2026-11-23

Adds **strict MCQ/type enforcement and NGN + SATA presets** in Case Studies, fixes **NGN Matrix/Trend `responseJsonSchema` field mismatches** and replaces cryptic grounding-skip messages with plain-English diagnostics, introduces **full-KB 4-topic cluster rotation** across multi-wave "All topics" runs, surfaces **explicit fact-freshness indicators + strict zero-reuse mode**, adds **cited fact category summaries** in Case Answer Keys, consolidates **warnings, errors, and Review Appendices at the end** by default (with opt-in layout toggles), and ships **1-click E2E-encrypted Anki Cloze Flashcard sync + bidirectional remediation metadata** for NCLEX Pro. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added & Fixed

- **Strict Case Study Question-Type Enforcement & Quick Presets (`CASE_TYPE_KEY_MAP`, `caseResolveEnabledTypeNames`, `buildCaseStudyJsonSchema`, `caseAttachRunTypeContract`, `caseDifficultyBlock`, `caseDifficultySignals`, `caseBuildPrompt`, `validateCaseStudy`, `CaseQuestionTypesGrid`).**
  - Dynamically restricts the `responseJsonSchema` question `type` `enum` to checked types only, injects an explicit `STRICT MCQ PROHIBITION` directive (steering `Trend` items to `SATA`) when *Multiple choice* is unchecked, suppresses MCQ-specific difficulty demands/warnings when `mcq` is off, and rejects disallowed `q.type` values in `validateCaseStudy`.
  - Clarifies single-best-answer labels (`Prioritization (1 best)`, `Patient education (1 best)`) and adds **All types**, **NGN + SATA only**, and **Classic only** preset buttons.
- **NGN JSON Schema Field Alignment & Plain-English Grounding Diagnostics (`CASE_STUDY_JSON_SCHEMA`, `caseNormalizeParsedNgnFields`, `ngRunGeneratorWithEnv`, `caseRunSingleWithEnv`).**
  - Aligns `CASE_STUDY_JSON_SCHEMA` (`matrix.columns` `{id,label}`, `matrix.rows` `{id,text}`, `trendTable.rows` `{label,values,factIds}`) with `validateCaseStudy` and `CaseRenderer` so NGN Matrix and Trend items no longer fail validation from schema drift, backed by defensive field-alias normalization (`caseNormalizeParsedNgnFields`).
  - Replaces the cryptic *"fix grounding first — a rubric review of an ungrounded item..."* message in both **05 · NCLEX Generator** and **06 · Clinical Case Study Generator** with a clear plain-English explanation naming the first structural/fact-citation errors.
- **Broad "All Topics" Multi-Wave Topic Spread (`CASE_BROAD_MIX_THRESHOLD = 5`, `CASE_BROAD_CLUSTER_SIZE = 4`, `caseSpreadIndices`, `caseSliceBroadMixedEntries`, `selectCaseFactsMulti`, `caseBuildBatchTargets`, `GEN_LEDGER_MAX_TITLES = 40`).**
  - Slices broad mixed scopes (`> 5` entries) into coherent 4-condition clinical/concept clusters ordered by unused-fact ratio and binary-subdivision KB spread (`0%, 50%, 25%, 75%, ...`) and narrows each wave's prompt header to that wave's cluster so 16 sequential waves (2 batches of 8) span diverse topics across the entire Knowledge Base instead of repeating opening conditions.
- **Fact-Reuse Clarity & Strict Zero-Reuse Toggle (`allowContextAnchors`, `GenLedgerControl`, `CaseValidationBanner`, `caseRunSingleWithEnv`, `CaseStudyGenerator`).**
  - Adds a live pre-run freshness pill (`✓ 100% unused facts` vs `+N background context anchor(s)` vs `↺ N reused`), an **"Allow ≤2 background context anchors if Look/Analyze/Treat empties"** checkbox (uncheck for strict `0` reused facts), and post-run freshness badges on `CaseValidationBanner`, Case Packet pills, and generation logs.
- **Case Answer Key Used-Fact Categories & Consolidated End-of-Document Diagnostics (`caseResolveUsedFactCategories`, `caseFormatUsedFactCategoriesMd`, `caseComposeSingleExportMd`, `casePacketToMarkdown`, `ngBuildWorksheetMd`, `CaseExportLayoutBar`, `CaseUsedCategoriesCard`, `NgWorksheetPanel`).**
  - Lists cited `[fact-*]` IDs grouped by KB Topic/Condition and P-LATE bucket (`Patho`, `Look`, `Analyze`, `Treat`, `Educate`) at the **beginning** of the Answer Key when compact (`≤ 6` topics and `≤ 28` facts) or at the **end** when longer (`Auto` default, with `Beginning` / `End` / `Off` selector), and replaces noisy `Condition: ... (+293 more)` headers with actual cited conditions.
  - Consolidates warnings, validation errors, provenance, and Review Appendices together at the **end** of single Case exports, Case Packets, and NCLEX Worksheets by default, with explicit UI toggles to restore classic inline placement.
- **NCLEX Pro Anki Cloze Flashcard E2E Sync & Enriched Remediation Metadata (`nclexProKbMeta`, `nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertAnkiDeck`, `nclexProBuildFlashcardsExportJson`, `nclexProSyncFlashcardsToCloud`, `AnkiNclexProSyncButtons`, `AnkiGenerator`).**
  - Enriches synced NCLEX questions and unfolding Case items with `kbKey`, `course`, `exam`, `examKey`, `tier`, `factIds`, `plateBuckets`, and `trapRoles`, and preserves both `deletedSetIds` and `deletedCaseIds` tombstones when pushing new items to `/api/ai-bank`.
  - Adds **☁ Sync to NCLEX Pro** (`/api/ai-flashcards`, AES-256-GCM E2E-encrypted, expanding `{{c1}}..{{c3}}` clozes into independent review cards with 4-Pillar Trap Audits and source pointers) and **⬇ NCLEX Pro .json** export inside **04 · Anki Generator** for bidirectional Question ↔ Flashcard remediation on NCLEX Pro.

### Verification

- **4,213 passed · 0 failed** in `node verify-repo.js` (8 new live behavioral assertion suites in `tools/v22-5-suite-and-sync-tests.js` covering `#1` MCQ schema/prompt/validator blocking, `#2` Matrix/Trend schema + alias normalization + plain-English audit diagnostics, `#4` strict 0-reuse toggle, `#5` Auto beginning/end fact-category placement + `(+293 more)` cleanup, `#6` consolidated trailing diagnostics across Case/Packet/NCLEX, `#7` 16-wave 48-condition full-KB topic spread, and `#8` enriched remediation metadata + E2E AES-256-GCM `/api/ai-flashcards` sync).
- **Prompt bytes & Babel budget.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants and all 5 dynamic builders (`caseBuildPrompt` synced); `<script type="text/babel">` stays below the `390 KB` Phase 5 budget and `500 KB` ceiling with `0` AST undeclared references across all 4 inline script blocks.
- **CDN SRI pins.** All 7 pinned CDN `<script>` endpoints plus both `PDF_WORKER_URLS` copies verified via SHA-384 digest match (`9/9`, `0` mismatches).

---

## [22.4] — 2026-11-20

Adds **persistent per-KB non-overlapping used-fact tracking**, **dynamic multi-wave combined/single Case Studies** (with bounded background-only context anchors when critical clinical buckets empty out), and **NCLEX Generator continuation beyond 200 questions** (primary **New Worksheet** keeping exclusions, secondary **+ Append** button, and raised ceiling up to `500` per run). All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added

- **Persistent Per-KB Used-Fact Ledger (`GEN_LEDGER_STORAGE_KEY`, `genLedgerKbKey`, `genLedgerLoad`, `genLedgerRecord`, `genLedgerReset`, `genLedgerExcludeSet`, `genLedgerScopeStats`, `genLedgerSubscribe`, `useGenLedger`, `GenLedgerControl`).**
  - Tracks cited fact IDs per Knowledge Base fingerprint (`kbDigest`, LRU-capped to 10 KBs in `localStorage`) so follow-up runs and page reloads draw remaining unused facts instead of repeating earlier outputs.
  - Keeps **05 · NCLEX Generator** and **06 · Clinical Case Study Generator** ledgers separate by default, with an opt-in **"Also exclude facts used in [Case Studies / NCLEX Generator]"** checkbox and an explicit **Reset history** button (separate from **Clear packet** in Case Studies so clearing the packet tray preserves exclusion history).
- **Dynamic Multi-Wave Combined & Single-Condition Case Studies (`selectCaseFacts`, `selectCaseFactsMulti`, `caseRenderFactPacket`, `caseBuildPrompt`, `caseBuildBatchTargets`, `caseEstimateWavePlan`, `caseRunBatchWithEnv`, `caseRunSingleWithEnv`, `CaseWaveControl`, `CaseStudyGenerator`).**
  - Adds a **Combined cases (waves)** selector (`1` default, `2`–`8`, or `Auto — slice all unused (max 8)`) under **Combine into mixed case(s)** and on large single conditions (`> 47` facts).
  - Runs multi-wave cases sequentially in `caseRunBatchWithEnv`, dynamically slicing Wave `k+1` *after* Wave `k` commits its cited fact IDs (reclaiming any uncited facts from Wave `k`), passing prior case titles for scenario variety strictly after `caseSplitSystemPrompt`'s cut so Gemini `systemInstruction` prefix caching stays lossless, and stopping early once fresh facts drop below the minimum threshold.
  - When exclusions empty a critical unfolding clinical bucket (`Look`, `Analyze`, or `Treat`) while fresh facts remain in other buckets, borrows up to **2** previously used facts tagged `[CONTEXT ANCHOR — ALREADY TESTED; BACKGROUND FRAMING ONLY]` so the unfolding EHR stays clinically coherent without re-testing prior questions; returns `[]` when zero fresh facts remain.
  - In **Batch Queue: separate cases**, skips entries already exhausted by prior cases so clicking Generate again automatically rolls over to omitted entries (`9..16`, etc.).
- **NCLEX Generator Continuation Beyond 200 (`MAX_NCLEX_TARGET = 500`, `ngBatchStart`, `ngFocusPlan`, `kbForNCLEX`, `ngRunGeneratorWithEnv`, `NgScopePicker`, `NgCoveragePanel`, `NCLEXGenerator`).**
  - Raises `#nclex-total` from `200` to `500` with a 1-click **Fill (N)** button sized to remaining unused pool capacity (`unused ÷ factsPerQ`).
  - Once a worksheet exists, the primary action starts a **New Worksheet** while preserving used-fact exclusions, and a new secondary **`+ Append N Qs`** button appends non-overlapping batches onto the active worksheet with contiguous batch numbering, cumulative renumbering, and Fact Inspector / NCLEX Pro sync parity.
  - Commits each valid batch's cited facts and recent stems incrementally so cancelled or quota-stopped runs protect completed questions from future overlap, spaces continuation batches evenly over remaining unused facts (`pool._excludeIds` in `ngBatchStart` and `ngFocusPlan`), and filters excluded IDs in legacy non-allocation mode (`kbForNCLEX`).

### Verification

- **4,205 passed · 0 failed** in `node verify-repo.js` (10 new live behavioral assertions in `tools/multi-wave-ledger-tests.js` covering per-KB ledger isolation/cross-tab/reset/LRU, single & multi-entry case exclusions + bounded `<= 2` context anchors + exhaustion, prompt prefix-cache invariance, wave estimator & Batch Queue rollover, live dynamic sequential multi-wave execution, NCLEX remaining-fact spacing + New Worksheet vs. `+ Append` continuation + 0-call exhaustion guard, and UI defaults).
- **Prompt bytes & Babel budget.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants and all 5 dynamic builders (`caseBuildPrompt` synced); `<script type="text/babel">` sits at `388,597` UTF-8 bytes (`< 390 KB` Phase 5 budget and `< 500 KB` ceiling) with `0` AST undeclared references across all 4 inline script blocks.
- **CDN SRI pins.** All 7 pinned CDN `<script>` endpoints plus both `PDF_WORKER_URLS` copies verified live via SHA-384 digest match (`9/9`, `0` mismatches).

See the [release verification record](docs/reviews/v22.4-release.md).

---

## [22.3] — 2026-11-20

Adds one-click **end-to-end encrypted (AES-256-GCM) sync** and offline `.json` export from **05 · NCLEX Generator** and **06 · Clinical Case Study Generator** to the private Cloudflare **NCLEX Pro** simulator. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added

- **NCLEX Pro Vault Sync (`nclexProConvertWorksheet`, `nclexProConvertCaseStudy`, `nclexProConvertCasePacket`, `nclexProSyncToCloud`, `nclexProFetch`, `NclexProSettingsField`, `NclexProSyncBanner`, `NgWorksheetPanel`, `NCLEXGenerator`, `CaseStudyGenerator`, `ConfigSidebar`).**
  - Adds a session-only **NCLEX Pro Vault Sync** passphrase field (`#suite-nclex-pass`, stored strictly in `sessionStorage` with password-manager ignore attributes and a **Clear** button, never written to `localStorage` or exports) in **Study settings**.
  - Adds **☁ Sync to NCLEX Pro** and **⬇ NCLEX Pro .json** actions in **05 · NCLEX Generator** (converting MCQ, SATA, Ordering, and Calculation items with per-option rationales, Strategy tips, CJMM skills, and KB Concept/Condition tags) and **06 · Clinical Case Study Generator** (converting single unfolding Case Studies and multi-case **Case Packets** across all 10 formats including Bow-tie, Matrix single/multiple, Cloze, and Trend flowsheets).
  - Encrypts all synced payloads client-side with PBKDF2-SHA256 + AES-256-GCM before `PUT /api/ai-bank`, restricts outbound sync strictly to the allowlisted origin (`https://nclex-pro.rn-study-vault.workers.dev`) in both CSP `connect-src` and `nclexProFetch`, scrubs the passphrase from any error text, and ignores `NCLEX-Pro-Sync*.json` in `.gitignore`.

### Verification

- **4,195 passed · 0 failed** in `node verify-repo.js` (5 new regression assertions in `tools/nclex-pro-sync-tests.js` covering worksheet conversion, 10-format unfolding case conversion, untrusted-origin refusal, E2E AES-256-GCM sync roundtrip, and passphrase scrubbing / `sessionStorage`-only persistence).
- **Prompt bytes & Babel budget.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants; `<script type="text/babel">` stays below the 390 KB budget with `0` AST undeclared references.

---

## [22.2] — 2026-11-20

Adds optional deterministic export-time **Master Deck alignment tags** (`Source::Suite::<Course>_<Exam>` and `Always stamp Layer::RNCore`) to **04 · Anki Generator**. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added

- **Deterministic export-time Master Deck alignment tags (`ankiSanitizeSourceTag`, `ankiDefaultSuiteSourceTag`, `ankiComposeExportTags`, `ankiExportText`, `AnkiGenerator`).** Adds two opt-in export checkboxes beside **4-Pillar Trap Audit in Extra** in **04 · Anki Generator**:
  - **`Source::Suite::<Tag>` (`#anki-include-source-tag` + inline `#anki-source-tag-input`):** Auto-derives `<Course>_<Exam>` from the loaded Knowledge Base metadata (e.g., `NUR 221` + `Exam 1` → `NUR221_Exam1`, customizable inline) and appends `Source::Suite::<Tag>` deterministically to every exported note.
  - **`Always stamp Layer::RNCore` (`#anki-always-rncore`):** Deterministically appends `Layer::RNCore` to exported RN Core notes even on pure RN-Core Knowledge Bases (where generation-time `ankiStampLayerTags` intentionally no-ops), while preserving `Layer::NPBridge` on bridge-only notes and deduplicating existing tags case-insensitively.
  - Neither checkbox mutates editable `c.tags`, `lintAnkiCard`, `ankiNumericAudit`, `Check against KB`, or `GizmoImporter`, and leaving both unchecked keeps raw exports 100% byte-identical.

### Verification

- **4,190 passed · 0 failed** in `node verify-repo.js` (8 new regression assertions in `tools/anki-tag-format-tests.js` covering tag sanitization, metadata defaults, plain-RN / bridge-only / mixed-layer export stamping, case-insensitive deduplication, non-mutation, disabled byte-identity, and `AnkiGenerator` UI wiring).
- **Prompt bytes & docs.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants and 5 dynamic builders.
- **CDN SRI pins.** All 7 pinned CDN script endpoints plus both `PDF_WORKER_URLS` copies re-verified live via SHA-384 digest match (`9/9`, `0` mismatches).

See the [release verification record](docs/reviews/v22.2-release.md).

---

## [22.1] — 2026-11-19

Upgrades the default Auto profile for **Knowledge · extract** (`TOOL_PROFILE_DEFAULTS.knowledge`) from `Hydrogen · medium` to **`Hydrogen · high`**. All 13 byte-frozen prompt constants in `prompt-baseline.json` are unchanged.

### Changed

- **Knowledge Base extraction Auto profile default (`TOOL_PROFILE_DEFAULTS.knowledge`).** Sets **Knowledge · extract** to `Hydrogen · high` (`{m:'hydrogen',lv:'high'}`) for completeness-critical P-LATE extraction. Saved browser profile overrides remain preserved until **Reset to recommended** is clicked.

### Verification

- **4,182 passed · 0 failed** in `node verify-repo.js` (1 new regression assertion in `tools/settings-persistence-tests.js` verifying `Hydrogen · high` default and saved override preservation).
- **Prompt bytes & docs.** All 13 frozen hashes in `prompt-baseline.json` pass unchanged; `Prompts.md` verified across all 25 prompt constants and 5 dynamic builders.
- **CDN SRI pins.** All 7 pinned CDN script endpoints plus both `PDF_WORKER_URLS` copies re-verified live via SHA-384 digest match (`9/9`, `0` mismatches).

See the [release verification record](docs/reviews/v22.1-release.md).

---

## [22.0] — 2026-11-19

Completes the full 6-phase **Production Code-Review Remediation (`C1`–`C6`, `H1`–`H24`, `M1`–`M20`, `L1`–`L8`)** plus **Phase 7 Options A & B** (removing external Google Fonts links/CSP origins, replacing unmaintained `jszip@3.10.1` with a bounded native `DecompressionStream('deflate-raw')` ZIP reader, and updating `@babel/standalone` to `7.29.14` and `marked` to `18.2.1`). Reclaims **~110 KB** of `<script type="text/babel">` headroom (`387,772 / 500,000` UTF-8 bytes), adds an AST free-identifier verifier gate across all inline script blocks, expands deterministic regression coverage by **73 live assertions** (`4,181 passed · 0 failed`), and leaves all 13 byte-frozen prompt constants in `prompt-baseline.json` untouched.

### Fixed & Hardened

- **Phase 1 — Emergency Production Blockers & Verifier Guardrails (`C1`–`C6`, `H21.4`, `H23`, `M1`, `M2`).** Fixed the `NCLEXToAnki` `n2aConvertTextWithEnv` `ReferenceError` crash (`C1`), `itemParseAuditVerdict` `"alignment"` downgrade of fatal `FAIL` verdicts (`C2`), `kbConditionMatchKeys` clinical condition/drug merge collisions (`C3`), NGN `Bowtie` pick wipe on Condition selection + Cloze missing-key false-green grading (`C4`, `H21.4`), DOMPurify async mount gate/callable check/single `bootFail` latch (`C5`), and IndexedDB `kbRunTx`/hydration/`chooseRecovery`/`localStorage` persistence deadlocks (`C6`). Added AST free-variable verification, UTF-8 Babel ceiling checks, and `suiteVersion()` filename parity enforcement to `verify-repo.js` (`M1`, `M2`, `H23`).
- **Phase 2 — Security & DoS Remediation (`H1`–`H4`, `H6`–`H9`, `H20`, `H22`, `M7`, `M16`–`M18`).** Patched exponential ReDoS patterns in NCLEX option/answer helpers and `CASE_CLINICAL_TOKEN_RE` (`H1`, `H2`); bounded HEIC/AVIF box recursion and 64-bit box headers (`H3`); closed 6 crafted-PDF DoS vectors and CWD/filter/stride defects in `tools/pdf-toc-slice.js` (`H4`, `M18`); added missing study export globs to `.gitignore` (`H6`); fixed CLI `redactSecrets` boundaries and routed UI/ErrorBoundary/Case/Anki/CLI errors through secret redaction (`H7`); sanitized Anki TSV headers/quoting (`H8`), Markdown/HTML angle-bracket breakouts (`H9`), recursive `_kbSafeKeys`/intake caps (`H20`), null-prototype maps (`M16`), scratch Babel SHA-256 verification without Windows `cmd.exe` (`H22`), and `--out` protected-file checks (`M17`); added `default-src 'none'`, `<meta name="referrer" content="no-referrer">`, deep-frozen sanitizer policies, and (Option A) removed external Google Fonts stylesheets (`style-src 'unsafe-inline'; font-src 'none'`).
- **Phase 3 — Clinical Correctness & Data-Loss Remediation (`H10`–`H19`, `M8`–`M13`).** Clamped live-session Argon `xhigh` selections (`H10`); enforced per-numeric/section/`unreadable[]` legibility in `cardMergeFaces`/`cardChunkBlockers` (`H11`); fixed `selectCaseFacts` `NaN` comparator (`H12`), IV infusion time-unit calculations (`H13`), `ngSplitParts` `"Distribution:"` truncation (`H14`), NGN `trendTable`/timing/unit/whitespace validation (`H15`), empty-`factIds` numeric audit bypass (`H16`), Anki truncation/CRLF/audit-group defects (`H17`, `H18`), Extractor/Converter/`img2anki` data-loss bugs (`H19`), and numeric/threshold/KB/Priority/Card/NCLEX/Case secondary bugs (`M8`–`M13`).
- **Phase 4 — Memory, Performance, Context Split & UI Resilience (`H5`, `H21`, `M3`, `M4`, `M14`, `M15`).** Byte-capped `i2aFileKey` buffer LRU (`<= 28 MB`) with magic-byte sniffing to prevent tab OOM (`H5`); split `KnowledgeCtx`/`KnowledgeDataCtx` and `FactInspectorCtx`/`FactInspectorActionsCtx`, debounced `publishAnkiDeck`, deferred Markdown export serialization to click handlers, memoized hot projections, and hoisted compiled `RegExp`s / pre-indexed quadratic hot loops (`M3`, `M4`, `M14`); resolved UI regressions across all 6 workbenches (`H21`, `M15`).
- **Phase 5 — Gemini API Modernization, Babel Headroom & Measurement Tooling (`M1`, `M5`, `M6`, `M17`, `M18`).** Hoisted ~110 KB of non-JSX business runners out of `<script type="text/babel">` (and browser-fixture shims out of Babel) to recover >112 KB of JSX headroom (`M1`, `M18`); hoisted static prompts into `systemInstruction`, enabled `stream: true` SSE keep-alives across remaining callers, tightened 10 `responseJsonSchema` contracts, trimmed `apiKey`, and added transparent `FinishReason.CONTINUATION` auto-resume (`M5`, `M6`); aligned `davis-transcribe-test.js`, `neia-retest.js`, and `neia-fixture.json` (`M17`, `M18`).
- **Phase 6 — Behavioral Coverage, Dead-Code Cleanup, Edge-Case Fixes & Doc Sync (`H24`, `M19`, `M20`, `L1`–`L8`).** Added live behavioral tests for all 10 `*WithEnv` orchestrators, `<head>` DOMPurify fallback/halt latch, fake-IndexedDB `kbOpenDB`/`kbRunTx`, Babel-compiled interactive `CaseRenderer` NGN controls, and `CourseAnalyzer → KnowledgeBaseBuilder` `CourseBriefCtx` handoff (`H24`); removed dead code, consolidated shared helpers across HTML and `tools/repo-checks.js`, fixed edge-case bugs (`L1`–`L8`, including neonate `age: 0` in `caseToMarkdown` and cross-realm error wrapping in `itemRunPool`), fixed 5 vacuous test assertions, quarantined 8 historical v16.x `audit-anki-*`/`reaudit-anki-*` scripts to `docs/history/anki-audit-scripts/` (`M19`), and extended `tools/render-prompts.js` to validate all 5 dynamic prompt builders and heading character counts while syncing `Prompts.md`, `README.md`, `DECISIONS.md`, `DEVELOPMENT.md`, and `docs/PLATE-Tagging-and-Exam-Study-Guide.md` (`M20`).
- **Phase 7 Options A & B — Zero-External-Font Privacy Cleanup, Native Bounded PPTX ZIP Reader, & CDN Patch Bumps (`M7`).** Removed external Google Fonts `<link>` tags (`style-src 'unsafe-inline'; font-src 'none'`, native system font CSS variables); replaced unmaintained `jszip@3.10.1` with a bounded native ZIP Central-Directory parser (`_pptxParseZip`) + streaming `DecompressionStream('deflate-raw')` reader (`pptxReadXml`) rejecting ZIP64 markers, encrypted archives, spoofed-EOCD central-directory floods, and forged-size DEFLATE bombs; and bumped `@babel/standalone` to `7.29.14` (synced with `verify-repo.js` SHA-256) and `marked` to `18.2.1` (`lib/marked.umd.min.js`).

### Verification

- **73 new live assertions (`4,181 passed · 0 failed`)** across `tools/v21-10-phase1-remediation-tests.js` through `tools/v21-10-phase6-remediation-tests.js` plus upgraded real-ZIP PPTX tests in `tools/production-resource-transport-tests.js` and updated CSP assertions in `tools/v18-0-low-transport-tests.js`.
- **Prompt bytes & docs.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged; `Prompts.md` verified across all 25 prompt constants and all 5 dynamic builders.
- **Babel, AST, & V8 boot smoke.** `<script type="text/babel">` measures `385,876` chars / `387,772` UTF-8 bytes (`< 500,000` ceiling) parsed by `@babel/standalone@7.29.14`; `0` undeclared references across all 4 inline script blocks (`JSZip` removed from `AST_KNOWN_GLOBALS`); `App`, `ConfigSidebar`, `FactInspectorDrawer`, and all 9 `TOOL_COMPONENTS` render-smoked cleanly.
- **CDN SRI pins.** All 7 pinned CDN script endpoints plus both `PDF_WORKER_URLS` copies verified live via SHA-384 digest match (`9/9`, `0` mismatches).

See the [release verification record](docs/reviews/v22.0-release.md).

---

## [21.10] — 2026-11-18

Upgrades the Suite's default second model slot from **Argon (`gemini-4-argon`)** to **Gemini 4 Neon (`gemini-4-neon`)** with full `low / medium / high / xhigh` thinking-level support (`high` default across Priority synthesis, NCLEX Generate, Case Studies, and Item Quality Audit), and adds **1-click multi-toggle exam presets** (`Exam 1`–`4`, `Final Exam`, `HESI Specialty`, `HESI Comprehensive`, `ATI / NCLEX Review`) + automatic **exam-type tailoring** to **01 · Course Analyzer**. All 13 frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added & Changed

- **Gemini 4 Neon Default Model & Thinking-Level Support (`MODEL_SETTINGS_SCHEMA_VERSION = 3`, `MODEL_SETTINGS_DEFAULTS`, `loadModelSettings`, `TOOL_PROFILE_DEFAULTS`, `geminiIsNeon`, `geminiGenerationConfig`, `ConfigSidebar`, `AnkiGenerator`, `App`, `tools/repo-checks.js`, `neia-retest.js`).** Migrates the second model slot from `gemini-4-argon` to `gemini-4-neon` (65,536-token synchronous output cap, native `high` default, supporting `low`, `medium`, `high`, and `xhigh`), unlocks the `xhigh` pill on Neon per-tool profile rows, manual Neon mode, and Anki Source Checker (still disabling/refusing `xhigh` only when a user explicitly types an `argon` model ID), upgrades **Priority · synthesis** from `Argon · medium` to **`Neon · high`** alongside **NCLEX · generate**, **Case studies**, and **Item quality · audit** (all **`Neon · high`**), and auto-migrates `schemaVersion < 3` browser saves (upgrading untouched `gemini-4-argon` to `gemini-4-neon` and legacy `argon`/`pro` profile rows to `neon` while preserving explicit custom model IDs and thinking levels).
- **`01 · Course Analyzer` Quick-Select Exam Presets & Tailoring Lens (`COURSE_ANALYZER_EXAM_PRESETS`, `caSplitExamTargets`, `caHasExamPreset`, `caToggleExamPreset`, `caBuildExamTailoringHint`, `caRunAnalysisWithEnv`, `CourseAnalyzer`).** Pairs the freeform `#ca-exam` textbox with 1-click multi-toggle preset pills (`Exam 1`, `Exam 2`, `Exam 3`, `Exam 4`, `Final Exam`, `HESI Specialty`, `HESI Comprehensive`, `ATI / NCLEX Review`) so you can select a single unit exam, `HESI Comprehensive`, or a combined target (e.g., `Exam 2 + HESI Comprehensive`), automatically injecting a matching unit-vs-comprehensive tailoring lens into the Course Analyzer prompt.

### Verification

- **5 new end-to-end assertions (4,108 total) & full Neon suite updates** across `tools/course-analyzer-tests.js`, `tools/settings-persistence-tests.js`, `tools/v20-2-review-remediation-tests.js`, `tools/v18-0-low-transport-tests.js`, `tools/transport-regression-tests.js`, and CLI/browser fixtures covering Neon `xhigh` support, Neon missing-level refusal, `schemaVersion` 2 → 3 migration, Argon manual-ID `xhigh` refusal, and Course Analyzer exam presets + unit/comprehensive/combined tailoring lenses.
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged. `Prompts.md` verified across all 25 documented prompt constants.

See the [release verification record](docs/reviews/v21.10-release.md).

---

## [21.9] — 2026-11-18

Adds the new **01 · Course Analyzer** tab (`CourseAnalyzer`, placed under **Source** ahead of **02 · Knowledge Base**, while keeping **Knowledge Base** as the default opening tab) so you can upload your syllabus, optional exam blueprint, and lecture PowerPoints/PDFs once, generate conservative-retention KB Focus blocks (`Overarching Concepts`, `Outcomes`, atomic concept-grouped `Points` with the safety catch-all bullet, additive `Additional Context` with contrasting pairs & exam traps, plus a `Source Coverage Report`), and sync everything—including checked lecture decks—into **02 · Knowledge Base** in one click. Also hardens Knowledge Base extraction with two conservative retention safeguards: a default-ON **Tier-1 safety floor** in `Prioritize` mode (`kbBuildFocusBlock`, `#kb-keep-safety-t1`) and expanded heading/divider detection in `parseAndNumberPoints`. All 13 frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added & Changed

- **New `01 · Course Analyzer` Tab & 1-Click Sync (`COURSE_ANALYZER_PROMPT`, `COURSE_ANALYZER_JSON_SCHEMA`, `caInferFileRole`, `caNormalizeAnalysis`, `caMergeAnalysisParts`, `caSegmentMaterials`, `caRunAnalysisWithEnv`, `CourseAnalyzer`, `CourseBriefCtx`).** Enforces one target Course + Exam per run, reads PDFs, PPTX slides (with speaker notes), and `.txt`/`.md` locally (automatically segmenting oversized lecture decks on slide/page boundaries with the syllabus anchored in every segment so zero slides are skipped), uses its own per-tool model profile (`courseAnalyzer: Hydrogen · medium`), guarantees the safety catch-all bullet in `Points` and the verbatim conservative retention footer in `Additional Context`, renders editable blocks with individual 1-click Copy buttons + Copy All / `.md` / PDF export, and syncs all 4 blocks, Course/Exam, conservative Focus defaults (`Prioritize`, `Preserve Tier 1 safety floor`, `Auto-detect concepts`, `Map Exam Traps`), and checkbox-selected lecture decks into **02 · Knowledge Base** via `CourseBriefCtx` without re-rendering unrelated tabs.
- **Conservative Tier-1 Safety Floor in `Prioritize` Mode (`kbBuildFocusBlock`, `KnowledgeBaseBuilder #kb-keep-safety-t1`).** Defaults `preserveSafetyTier = true` so narrow `Outcomes`/`Points` never silently demote unmentioned drugs, doses, routes, hold parameters, antidotes, critical lab thresholds, or safety warnings down to Tier 3; retains an explicit opt-out checkbox under Focus context.
- **Hardened Points Heading & Divider Detection (`parseAndNumberPoints`).** Skips parenthesized/punctuated colon headers (`Perfusion (Ch. 14):`, `Fluid & Electrolytes — Potassium:`), bracket/rule dividers (`[Acid-Base Balance]`, `=== Gas Exchange ===`, `---`), and plain unbulleted short concept headers placed directly above bulleted or reset-numbered blocks so analyzer concept headings never become orphan `P#` IDs, while keeping plain unbulleted point lists, consecutive unbulleted items, and clinical lines containing operators or doses intact.
- **Sub-500 KB Babel Headroom.** Hoists pure export, worksheet-assembly, batch-queue, and plain-script `React.createElement` panels (`KBExamTrapCard`, `KBFactList`, `caRenderBriefPanels`) into the native plain `<script>` block so `<script type="text/babel">` stays at `497,535 / 500,000` UTF-8 bytes (`495,258` chars) with all 9 tools mounted.

### Verification

- **12 new end-to-end assertions (4,103 total)** across `tools/course-analyzer-tests.js` (8 assertions), `tools/v19-0-point-anchor-tests.js` (3 assertions), and `tools/visual-regression-tests.js` (1 assertion) covering `CourseAnalyzer` registration/sync, labelled inputs, conservative prompt & JSON schema contract, file role inference, normalization/deduplication, segmented multi-deck merging, secret redaction, hardened `parseAndNumberPoints` divider rules, and `kbBuildFocusBlock` Tier-1 safety floor default + opt-out.
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged. `Prompts.md` regenerated and verified across all 25 documented prompt constants.

See the [release verification record](docs/reviews/v21.9-release.md).

---

## [21.8] — 2026-11-18

Integrates the full **15-resource Digital Library (`concept sort`)** workflow across **01 · Knowledge Base** and **04 · NCLEX Extractor**: maps all 7 core reading resources (*Giddens*, *Porth / Norris*, *Jarvis & Eckhardt*, *McCuistion et al.*, *Lehne / Rosenthal & Burchum*, *Saunders / Silvestri*, *Mark Klimek*) and all 8 practice Q-banks (*Davis Fundamentals / Nugent & Vitale*, *Davis Med-Surg / Colgrove*, *Davis Pharm / Colgrove & Doherty*, *Davis Psych / Curtis & Fegley*, *Davis Maternal / De Sevo*, *Davis Peds / Richardson*, *Saunders Q&A 9e / Silvestri et al.*, *LaCharity PDA / LaCharity, Hosler & Kumagai*), fixes textbook source-role precedence so pharmacology texts containing *Pathophysiology* sub-headings resolve to `pharm-bridge` instead of `patho-bridge`, auto-assigns Bridge source roles and overarching Giddens concepts on Step 01 folder drop while badging `04 - Practice Questions` Q-bank drops, auto-populates Split Q&A Question + Answer/Rationale page spans from embedded PDF bookmarks in **04 · NCLEX Extractor**, classifies Lehne's callout boxes in the TOC Slicer, and refines `KB_PLATE_BRIDGE_RULES` with an explicit APRN prescribing vs. RN bedside safety boundary. All 13 frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added & Changed

- **15-Resource `concept sort` Catalog & Textbook Role Precedence (`kbDetectConceptSortQBank`, `kbSuggestTextbookRole`, `KB_SOURCE_ROLE_GUIDE`, `tools/pdf-toc-slice.js`).** Checks explicit filename/author tokens across all 15 `concept sort` resources ahead of generic TOC subject words and evaluates `pharmacotherapeutics` / `prescribing considerations` before sub-section `pathophysiology` hits so *Lehne's Pharmacotherapeutics* (master PDF and unprefixed chapters such as *Ch 81 — Antiviral Agents II [HIV]*) resolves deterministically to `['pharm-bridge']` while keeping unbranded pathophysiology sources on `['patho-bridge']`, *Giddens* / *Saunders* / *McCuistion* / *Klimek* (plus non-Q&A Appendices/Guidelines) on `['rn']`, and flagging Q&A practice banks for **04 · NCLEX Extract**.
- **Zero-Click `concept sort` Drop & Q-Bank Guardrail (`kbInferUploadDropMeta`, `kbMergeConceptInput`, `KnowledgeBaseBuilder`, `nclexMatchSplitTocSpans`, `nclexInspectPdfSplitLayout`, `NCLEXExtractor`).** Automatically pre-populates per-file Bridge `sourceRoles` on Step 01 drop ONLY for unambiguous bridge textbook filenames (`Lehne` / `Rosenthal` / `Burchum` → `['pharm-bridge']`, `Porth` / `Norris` → `['patho-bridge']`, `Jarvis` / `Eckhardt` → `['exam-bridge']`, preserving manual overrides and leaving `Giddens`, `Saunders`, `McCuistion`, `Klimek`, and course slides on default `RN Core`), deduplicate-merges overarching Giddens concepts into `#kb-concepts`, badges `04 - Practice Questions` Q-bank PDFs in Step 01 with a 1-click **Remove Q-bank files** action, and inspects embedded PDF bookmarks in **04 · NCLEX Extractor** so dropped *Davis*, *Saunders Q&A 9e*, and *LaCharity PDA* slices auto-switch to **Split Q&A Mode** with exact Question and Answer/Rationale page spans pre-filled.
- **Lehne Callout Classification in Step 01 TOC Slicer (`kbClassifyTocFeature`).** Expands `prototype-drug` to match plural `Prototype Drugs`, `Black Box Warning`, and `Drugs to Avoid`, `nursing-process` to match `Summary of Key Prescribing Considerations`, `Patient-Centered Care Across the Life Span`, `Nursing Implications`, and `Evaluating Treatment`, and `key-concepts` to match `Key Points`.
- **APRN-to-RN Prescribing Firewall Refinement (`KB_PLATE_BRIDGE_RULES`, `KB_SOURCE_ROLE_GUIDE`).** Clarifies non-frozen `KB_PLATE_BRIDGE_RULES` Rule 2 & Rule 3 so APRN-only prescribing mechanics (prescriptive authority rules, outpatient initial dose-selection/step-up algorithms, and 2nd/3rd-line specialist add-on rationale) file under `clinicalLayer: "bridge"` (`plateSlot: "gdmt-bridge"`), whereas boxed warnings, antidotes, hold parameters, required baseline/dynamic safety labs, and teratogenicity remain in **RN Core**; leaves RN-only focus prompts 100% byte-identical.

### Verification

- **5 new end-to-end assertions (4,091 total)** across `tools/pdf-toc-slicer-tests.js` and `tools/plate-bridge-tests.js` covering all 15 `concept sort` resources/authors, Lehne role precedence, callout feature classification, extracted `KnowledgeBaseBuilder.addFiles` multi-book concept-sort drop behavior, 04 · NCLEX Extractor Split Q&A bookmark auto-detection, and APRN prescribing firewall rules.
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged. `Prompts.md` regenerated and verified across all 24 documented prompt constants.

See the [release verification record](docs/reviews/v21.8-release.md).

---

## [21.7] — 2026-11-17

Adds four **Next Generation NCLEX (NGN)** clinical judgment item formats—**Bow-tie** (`Bowtie`), **Matrix / grid** (`Matrix`), **Cloze drop-down** (`Cloze`), and **Serial Trend** (`Trend`)—to **06 · Clinical Case Study Generator**, with full deterministic grounding/shape validation, per-pool/per-row/per-blank Fisher–Yates shuffling, Contraindicated-row numeric trap exemptions, interactive `CaseRenderer` practice widgets, and GFM worksheet/Answer-Key exports across single cases and Booklet/Paired Case Packets while staying strictly under the 500 KB `<script type="text/babel">` ceiling. All 13 frozen prompt constants in `prompt-baseline.json` are unchanged.

### Added

- **NGN Question Types in `CaseStudyGenerator` (`CASE_NGN_TYPE_RULES`, `caseBuildPrompt`, `caseFactSufficiency`, `CaseStudyGenerator`, `CaseRenderer`).** Adds toggleable **Bow-tie (NGN)**, **Matrix / grid (NGN)**, **Cloze drop-down (NGN)**, and **Trend (NGN)** checkboxes in Step 02 (`Question types to include`). Injects non-frozen `CASE_NGN_TYPE_RULES` only when at least one NGN checkbox is enabled (keeping legacy `caseBuildPrompt` calls 100% byte-identical and preserving `caseSplitSystemPrompt` prefix caching), enforces `PRIORITY_ORDER_RULES`, `CASE_QUESTION_RULES` (4-Pillar distractor traps, anchor grounding, completeness), `CASE_SLOPE_SYNC_RULES`, and RN/NP Bridge firewall rules, advises on thin NGN pools in `caseFactSufficiency`, and renders interactive 3-column Bow-tie chips, accessible Matrix radio/checkbox tables, inline Cloze `<select>` menus, and serial Trend EHR flowsheets inside `CaseRenderer`.
- **Deterministic NGN Validation, Stage Timing, Provenance, & Shuffling (`caseShapeIssues`, `caseValidateNgnQuestion`, `validateCaseStudy`, `validateStageTiming`, `caseAllFactIds`, `caseDifficultySignals`, `caseShuffleQuestion`, `caseFormatAnswerSummary`, `caseToMarkdown`).** Validates `Bowtie` (`4–5` actions [`2` keys] + `4` condition [`1` key] + `4–5` parameters [`2` keys] + per-token cited rationales), `Matrix` (`2–4` columns × `3–6` rows in `single` or `multiple` mode + per-row cited rationales + warn-tier affirmative row numeric audit while keeping `Contraindicated`/`Nonessential` trap doses exempt), `Cloze` (`2–4` contiguous `{{D1}}..{{D4}}` blanks, `3–5` options/blank, `1` key/blank), and `Trend` (`3–5` timepoints × `2–5` parameters audited via `direct`/`combined`/`inference`/`instantiated` bounds into `presentedValues`, `validateStageTiming`, and Fact Inspector provenance, paired with MCQ or SATA choices). Fisher–Yates shuffles Bow-tie pools, Cloze blanks, Matrix rows (keeping clinical column order), and Trend options (keeping chronological timepoints) once at publication, keeps NEIA `itemAudit` scoped strictly to single-best-answer `MCQ` (`N/A` on NGN formats), and formats clean GFM tables/keys in `caseToMarkdown`, PDF prints, and Booklet/Paired Case Packets.

### Verification

- **7 new end-to-end assertions (4,086 total)** in `tools/case-ngn-types-tests.js` covering NGN prompt byte-identity, `Bowtie` / `Matrix` / `Cloze` / `Trend` validation and negative contracts, Contraindicated trap numeric safety, per-pool/per-row shuffling, `Trend` threshold instantiation + stage-timing + Fact Inspector provenance, NEIA `N/A` gating + blind audit hygiene, Booklet/PDF Markdown exports, `< 500,000` Babel char ceiling, and `CaseRenderer` VDOM widget smoke.
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged. `Prompts.md` regenerated and verified across all 24 documented prompt constants.

See the [release verification record](docs/reviews/v21.7-release.md).

---

## [21.6] — 2026-11-16

Production **code-review remediation across Steps 1–9** (`ISSUE-01` through `ISSUE-17`): hardens `tools/pdf-toc-slice.js` against FlateDecode zip bombs and >512 MB V8 string crashes, defaults Gemini requests to `store: false` (with automatic HTTP 400 fallback), probes ISO-BMFF (`HEIC`/`HEIF`/`AVIF`) image dimensions across a 512 KB header slice, moves ~966 KB of pure ES2020 logic out of `<script type="text/babel">` below Babel's 500 KB deoptimization ceiling, adds `HARM_CATEGORY_CIVIC_INTEGRITY`, `responseJsonSchema`, `systemInstruction` splits, and a 180s SSE inter-frame idle timeout, enforces CSP `script-src` and DOM-based DOMPurify fallback without `document.write`, optimizes IndexedDB CAS saves and `WeakMap` allocation caches, and upgrades `verify-repo.js` `bootSmoke` to render-smoke `App` and all 8 tool components. All 13 frozen prompt constants in `prompt-baseline.json` are unchanged.

### Security & Privacy

- **PDF CLI Decompression-Bomb & Predictor Bounds Hardening (`tools/pdf-toc-slice.js`).** Caps `zlib.inflateSync` / `zlib.inflateRawSync` metadata stream output at `MAX_PDF_META_STREAM_BYTES` (`32 MB`), validates `/DecodeParms` `Columns` (`<= 65,536`), `Colors` (`<= 16`), `BitsPerComponent` (`<= 16`), and row width before allocating predictor buffers, and scans >512 MB PDFs in `8 MB` windows with `64 B` seam overlap (`fallbackScanObjects`) so large textbooks cannot trigger `ERR_STRING_TOO_LONG`.
- **Default `store: false` Server-Side Prompt Logging Opt-Out (`geminiRequest`, `neia-retest.js`, `davis-transcribe-test.js`, `ConfigSidebar`).** Sends `store: false` by default on top-level `GenerateContentRequest` bodies to opt out of 55-day server-side prompt retention on paid Gemini API projects without mutating caller inputs; if an endpoint returns HTTP `400` rejecting `"store"`, retries once without `store` (consuming zero caller retries) and remembers for the session. Updates `#suite-api-help` with exact paid vs. free-tier retention notice.
- **ISO-BMFF (`HEIC`/`HEIF`/`AVIF`) Dimension Probing & `NCLEXToAnki` Oversize Pre-Read Guard (`probeImageDimensions`, `cardValidateImageSafety`, `i2aFileKey`, `i2aImagePayload`).** Parses ISO-BMFF `ftyp` + `ispe` `FullBox` headers (taking the maximum frame area across all `ispe` boxes so thumbnail boxes never mask a >64 MP primary image bomb), widens `cardValidateImageSafety`'s header slice from `64 KB` to `512 KB`, skips `file.arrayBuffer()` on >25 MB files in `i2aFileKey`, and caches `<=14 MB` buffers in a `WeakMap` so `i2aImagePayload` reads screenshots once instead of three times.
- **CSP `script-src`, DOM Sanitizer Fallback Without `document.write`, Secret Scrubbing Parity, & CLI Hardening (`Nursing-Study-Suite v21.6.html`, `tools/repo-checks.js`, `neia-retest.js`, `davis-transcribe-test.js`).** Adds explicit `script-src 'unsafe-inline' 'unsafe-eval' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net blob:;` to the main `<meta http-equiv="Content-Security-Policy">`, replaces the cross-origin `document.write` DOMPurify fallback with `<template id="dompurify-fallback">` + DOM script loading and a mount gate, unifies `redactApiSecrets` / `redactSecrets` across `>=8`-character and URI-encoded keys (wiring `redactApiSecrets` into `NCLEXGenerator` and `CaseStudyGenerator` audit errors), and adds `AbortSignal.timeout(900000)`, `cliRetryDelayMs` (`RetryInfo` + `Retry-After`), and `0o600` private report file permissions to both CLI measurement tools.

### Changed & Optimized

- **Sub-500 KB `<script type="text/babel">` Split (`Nursing-Study-Suite v21.6.html`, `verify-repo.js`).** Moves ~966 KB of pure non-JSX ES2020 domain modules, validators, and async batch runners into the native plain `<script>` block ahead of `<script type="text/babel" data-presets="react">`, shrinking the Babel script from `1.46 MB` to `~490 KB` (`< 500,000` chars enforced by `verify-repo.js`) and eliminating Babel's 500 KB code-generator deoptimization and ~1 MB of client-side startup transpilation.
- **Gemini Transport, Safety, Prefix Caching, & Standard JSON Schema (`geminiRequest`, `SAFETY_SETTINGS`, `caseSplitSystemPrompt`, `buildKbFactItemSchema`, `GizmoImporter`, `NCLEXToAnki`, `NCLEXGenerator`, `CaseStudyGenerator`, `cardTranscribe`).** Adds `HARM_CATEGORY_CIVIC_INTEGRITY` (`BLOCK_NONE`), routes `Content-Type: application/json` responses through `resp.json()` even when `stream: true` and `resp.body.getReader` exist, tightens inter-frame SSE idle timeout to `180s` (`Math.min(timeoutMs, 180000)`) after streaming starts while keeping the `900s` initial response budget, hoists static `GIZMO_CONVERT_PROMPT` (`+ stream: true`), `I2A_TRANSCRIBE_PROMPT` / `I2A_ANSWER_PROMPT`, and static `CaseStudyGenerator` rules (`caseSplitSystemPrompt`) into `systemInstruction`, constrains structured JSON calls via standard lowercase `responseJsonSchema`, and modernizes `buildKbFactItemSchema` from legacy uppercase OpenAPI types to standard JSON Schema.
- **Parser, Manual PDF Slice Validation, Storage CAS, `WeakMap` Caches, & Live Reactivity (`extractJSON`, `KnowledgeBaseBuilder.build`, `kbLoadPersisted`, `kbSavePersisted`, `kbRunLanes`, `kbProjectExamTraps`, `ngAllocateBatch`, `selectCaseFacts`, `kbMatchTocNodes`, `NCLEXToAnki`, `useCappedLog`, `tools/pdf-toc-slice.js`).** Prioritizes ```` ```json ```` fences before untagged prose fences, tracks nested `{`/`[` delimiters on an explicit stack, and recovers inline JSON after `[P1]` brackets in `extractJSON`; validates manual Step 01 PDF page slices against `getPdfDoc(f).numPages`; reduces `kbLoadPersisted` to a single `JSON.stringify` and adds a `KB_META_KEY` digest fast-path CAS check in `kbSavePersisted`; memoizes per-entry text blobs and word-boundary `RegExp` arrays via `WeakMap`; spawns full `kbRunLanes` width even when `queue.length === 1` initially so `MAX_TOKENS` split halves run concurrently; makes `NCLEXToAnki` `deck` and `tagText` live-reactive via `useMemo`; caps `useCappedLog` in one array allocation per push; deduplicates `tools/pdf-toc-slice.js` TOC helpers against canonical HTML; removes dead `runPointAnchorHarness` from shipped HTML; and trims pre-`v21.0` historical release prose from `<head>` (retained verbatim in `CHANGELOG.md`).

### Verification

- **9 new end-to-end assertions (4,079 total)** in `tools/v21-6-review-remediation-tests.js` plus upgraded component-body render smoke in `verify-repo.js` (`bootSmoke` renders `App`, `ConfigSidebar`, `FactInspectorDrawer`, and all 8 `TOOL_COMPONENTS`, catching lazy-tab TDZ `ReferenceError`s at verification time).
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js` unchanged. `Prompts.md` regenerated and verified across all 23 documented prompt constants.

See the [release verification record](docs/reviews/v21.6-release.md).

---

## [21.5] — 2026-11-16

Retention-first **P-LATE exemplar, taxonomic-set, and bedside-scale rescue** across Knowledge Base extraction, legacy `Assess` / standalone entity migration, and `capBridgeTier`, plus **Anki `ZERO-SKIP` `c1`–`c3` multi-cloze packing** and live partial-scope exclusion warnings under `#anki-scope-mode`. All 13 frozen prompt constants are enforced in `prompt-baseline.json` (`KB_EXTRACTION_PROMPT` + `ANKI_MASTER_PROMPT` carry the user-approved `Look vs. Analyze` bedside functional exam and clinical scale boundary per [`docs/history/PLATE-v21.5-look-analyze-scales.diff`](docs/history/PLATE-v21.5-look-analyze-scales.diff); the remaining 11 frozen prompt hashes are unchanged).

### Added

- **Live Anki Partial-Scope Exclusion Warning Banner & Clear Scope Labels (`AnkiGenerator`, `#anki-scope-mode`).** Relabels `#anki-scope-mode` options clearly into **`Full Coverage — ...`** vs. **`Partial Cram — ...`** modes and renders a live `role="status"` warning banner showing exact excluded/kept entry and fact counts whenever a partial cram filter (`traps`, `differentiator`, `overview-diff`, `exemplar-delta`) or text filter is active so non-procedural chapters are never silently excluded.

### Changed

- **Bedside Functional Exams & Clinical Scales in `Look` (`KB_EXTRACTION_PROMPT`, `ANKI_MASTER_PROMPT`, `kbCoerceEntityBucket`, `normalizeKbEntities`).** Clarifies `Look vs. Analyze` so bedside sensory/cranial-nerve/neurovascular exams (`Snellen`, `Romberg`, `monofilament`, `capillary refill`, `6 Ps`) and clinical risk/severity scales (`Braden`, `Morse`, `GCS`, `NRS/Wong-Baker`) route deterministically into `Look` (including standalone `scoringTools` flat-field derivation and 3-way `kbCoerceEntityBucket` fallback preserving `Treat` for `medications` and `Analyze` for `diagnostics`).
- **Retention-First Concept Exemplar Anchors, Taxonomic Sets, & Pre-Procedure Safety Rescue (`KB_SOURCE_ANCHOR_RULES`, `KB_CONCEPT_CURRICULUM_RULES`, `KB_EXAM_TRAP_RULES`).** Narrows `KB_SOURCE_ANCHOR_RULES` Rule 5 strictly to non-clinical filler while keeping demographic/age risk cutoffs, screening thresholds, and specific infection-control/hand-hygiene protocols; replaces lossy exemplar pruning in `KB_CONCEPT_CURRICULUM_RULES` Rule 3 with retention-first delta guidance (`MINIMUM EXEMPLAR ANCHOR` + single-chunk Part B Pass-2 visibility guard); tags parallel taxonomic/classification sets (`Types I–IV hypersensitivity`, `IgG–IgD`, `innate vs. active/passive immunity`, `COX-1 vs. COX-2`, `A-delta vs. C pain fibers`, `Stage 1–4/unstageable/DTPI`) under `KB_CONCEPT_CURRICULUM_RULES` Rule 4 (`conceptScope: "differentiator"`) and `KB_EXAM_TRAP_RULES` Rule 1 (`trapRole: "twin-cue"` / `"twin-rx-opposite"`); and rescues mandatory pre-/post-procedure diagnostic nursing safety checks into `Treat` under `KB_EXAM_TRAP_RULES` Rule 3.
- **Legacy Medication `Assess` Toxicity Routing, Bridge Differentiator Protection, & Anki `ZERO-SKIP` Packing (`kbResolveLegacyAssessBucket`, `kbMigrateLegacyBucket`, `kbBucketFacts`, `kbCoercePlateFields`, `AnkiGenerator` `kbAdapter`).** Keeps observable bedside medication toxicities (`tinnitus`, `visual halos`, `angioedema`, `respiratory depression`, `sedation`, `orthostatic hypotension`, `bleeding`) in `Look` instead of forcing 100% of legacy medication `Assess` facts into `Analyze`, gives pre-procedure hold/safety rules precedence into `Treat`, protects `conceptScope === 'differentiator'` and active contrast/safety `trapRole` bridge facts at Tier 1 when `capBridgeTier` is enabled, and replaces `kbAdapter` card-layer filtering with `ZERO-SKIP` conversion and non-lossy `c1`–`c3` multi-cloze packing.

### Verification

- **3 new assertions (4,070 total)** in `tools/plate-bridge-tests.js` (exercising retention-first P-LATE prompt contracts, legacy medication `Assess` toxicity vs. lab routing, pre-procedure diagnostic safety `Treat` routing, 3-way entity bucket coercion + `scoringTools` `Look` derivation, `capBridgeTier` differentiator/trap protection, Anki `ZERO-SKIP` `c1`–`c3` packing, and live `#anki-scope-mode` exclusion warnings).
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js`. `Prompts.md` regenerated and verified across all 23 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.5-release.md).

---

## [21.4] — 2026-11-15

Local Textbook PDF Table of Contents (TOC) Inspector & Section Slicer in Step 01 (`01 · Knowledge Base`), standalone zero-dependency CLI slicer (`tools/pdf-toc-slice.js`), and Gizmo Import prompt restoration & Back-field guardrails. All 13 frozen prompt constants are enforced in `prompt-baseline.json` (the 11 existing frozen prompt hashes remain unchanged, and `GIZMO_DEFAULT_IMPORT_PROMPT` + `GIZMO_CONVERT_PROMPT` are promoted into the frozen baseline per [`docs/history/GIZMO-v21.3-frozen-prompts.diff`](docs/history/GIZMO-v21.3-frozen-prompts.diff)).

### Added

- **Step 01 Textbook TOC & Section Slicer (`kbMergePageRanges`, `kbParsePageRanges`, `kbSuggestTextbookRole`, `kbClassifyTocFeature`, `kbBuildTocTree`, `kbMatchTocNodes`, `kbResolveTocSelectionRanges`, `kbFormatTocSlicePlanMd`, `kbResolvePdfDestPage`, `kbScanPrintedTocFallback`, `kbInspectPdfToc`, `kbSourceUnits`, `kbGroupUnits`, `KnowledgeBaseBuilder`).** Adds a local, zero-API-call **Textbook TOC & section slicer** panel inside Step 01 (`01 · Knowledge Base`) that inspects PDF bookmark outlines via PDF.js (`getOutline()` + `getPageIndex()`) or falls back to scanning printed Table of Contents pages in the first 35 PDF pages with automatic printed-to-PDF page offset estimation. Auto-suggests textbook source role lenses from filenames/titles (`Saunders` / `Ignatavicius` → `RN Core`, `Porth` / `McCance` → `Patho Bridge`, `Jarvis` / `Bates` → `Exam / Diff Bridge`, `McCuistion` / `Lehne` → `Pharm / GDMT Bridge`), tags special sub-sections (`abnormal-findings`, `nursing-process`, `prototype-drug`, `summary-table`, `health-history`, `case-study`), filters chapters and sections by exam exemplar keywords (`Heart Failure, Loop Diuretics, Digoxin`), provides 1-click presets (**Select matches**, **+ Abnormal Findings**, **+ Nursing Process / Prototype boxes**, **Apply suggested role**, **Copy slice plan (.md)**), and slices non-contiguous PDF page ranges directly in-browser during **Build Knowledge Base** without extracting unselected pages.
- **Standalone Zero-Dependency Local CLI Slicer (`tools/pdf-toc-slice.js`).** Provides a zero-dependency Node.js CLI (`node tools/pdf-toc-slice.js <file.pdf> [--query "..."] [--include-abnormal] [--include-boxes] [--json]`) that parses both classic PDF 1.4 `xref` tables and PDF 1.5–1.7 compressed `/Type /XRef` + `/Type /ObjStm` streams (including PNG row predictors `10..15` and TIFF predictor `2`), `/PageLabels`, `/Outlines`, `/Names /Dests`, and UTF-16BE bookmark strings to print a Markdown slice plan and ready-to-paste page ranges.
- **Gizmo Back-Field Sanitizer & Prose Fidelity Guard (`gizmoSanitizeBackNoBrackets`, `gizmoVerifyUnchangedProse`, `GIZMO_LEGACY_IMPORT_PROMPT_V1`).** Deterministically strips accidental `[bracket]` blanks from the Back/Explanation field while preserving clinical text, rejects parenthetical abbreviation blanks (e.g., `([CRP])`) while verifying 100% character-identical prose once brackets are stripped, and auto-resets cached legacy verbose `gizmo_import_prompt_v1` `localStorage` entries back to the concise 4-line default.

### Changed

- **Gizmo Import Prompt Restoration & Baseline Promotion (`GIZMO_DEFAULT_IMPORT_PROMPT`, `GIZMO_CONVERT_PROMPT`, `prompt-baseline.json`).** Restores `GIZMO_DEFAULT_IMPORT_PROMPT` to the concise 4-line user prompt, tightens `GIZMO_CONVERT_PROMPT` against parenthetical abbreviation blanks and Back-field blanks, and promotes both constants into `prompt-baseline.json` (13 frozen constants total; 23 documented prompt constants in `Prompts.md`).

### Verification

- **9 new assertions (4,067 total)** across `tools/pdf-toc-slicer-tests.js` (7 assertions exercising `kbParsePageRanges`, `kbMergePageRanges`, `kbSuggestTextbookRole`, `kbClassifyTocFeature`, `kbBuildTocTree`, `kbMatchTocNodes`, `kbResolveTocSelectionRanges`, `kbFormatTocSlicePlanMd`, `kbInspectPdfToc` outline and printed-TOC fallback modes, `kbSourceUnits` non-contiguous PDF page slicing, and `tools/pdf-toc-slice.js` across classic PDF 1.4 `xref` and PDF 1.5+ `/XRef` + `/ObjStm` fixtures) and `tools/gizmo-import-tests.js` (2 assertions exercising `GIZMO_DEFAULT_IMPORT_PROMPT`, `GIZMO_CONVERT_PROMPT`, `gizmoSanitizeBackNoBrackets`, and `gizmoVerifyUnchangedProse`).
- **Prompt bytes.** All 13 frozen hashes in `prompt-baseline.json` pass `tools/check-prompts.js`. `Prompts.md` regenerated and verified across all 23 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.4-release.md).

---

## [21.3] — 2026-11-14

Export-time 4-Pillar Exam Trap Audit injection in Anki `Extra` (`Back Extra`) — enabled and **Always open (`<br>`)** by default for zero-tap 2-second peripheral reinforcement on iOS AnkiMobile, with both an Include/Exclude checkbox and an **Always open** vs. **Collapsible (`<details>`)** display toggle. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).

### Added

- **Deterministic Export-Time 4-Pillar Trap Audit in Anki `Extra` (`_ankiTrapAuditCache`, `ankiTrapAuditIndex`, `ankiCardTrapAudit`, `ankiExportText`, `AnkiReviewCard`, `AnkiGenerator`).** Appends a concise, 100% source-grounded **4-Pillar Trap Audit** (`[1] Twin:`, `[2] 1st vs. Rx:`, `[3] Hold / Never:`, `[4] Slope:`) to the exported `Extra` (`Back Extra`) field at `.txt` export time—and after clicking `Show answer` in the Anki `Preview` tab—for every single-exemplar note whose condition has trap-mapped facts. Caps each pillar to its single highest-priority RN-Core fact (including linked standalone medication `hold-triangle` / `never-click` facts), keeps genuine card-specific `Extra` text first at the top, omits unstated pillars cleanly without `[not stated in source]`, and skips multi-condition `Topic::Contrast`, Concept Overview, standalone entity, and plain non-trap notes. Because it composes at export time (matching `Include source references`), `card.extra`, `lintAnkiCard`, `ankiNumericAudit`, `Check against KB`, and `08 · Import to Gizmo` remain untouched.
- **Always-Open Default + Include & Display Mode Toggles (`includeTrapAudit`, `trapAuditMode`).** Defaults to **enabled (`includeTrapAudit = true`)** and **`Always open`** (`<br>` multi-line HTML under `#html:true`, or pipe-safe single-line plain text when `Anki header` is unchecked), alongside an **`Include / Exclude`** checkbox (`#anki-include-trap-audit` with live eligible-note count) and an **`Always open`** vs. **`Collapsible (<details>)`** toggle (auto-enabling `#html:true` when `Collapsible (<details>)` is selected).

### Verification

- **2 new assertions (4,058 total)** in `tools/exam-trap-block-tests.js` (exercising `ankiTrapAuditIndex`, `ankiCardTrapAudit`, `ankiExportText` across `Always open`, `Collapsible (<details>)`, plain pipe-safe export, disabled toggle, `Include source references` composition, linked standalone medication hold/never-click pickup, unstated-pillar omission, plain/Concept/Contrast/entity/stale exclusions, non-mutation of `card.extra` and `ankiNumericAudit`, and `AnkiGenerator` / `AnkiReviewCard` state & UI controls).
- **Prompt bytes.** All 11 frozen hashes in `prompt-baseline.json` are unchanged. `Prompts.md` regenerated and verified across all 22 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.3-release.md).

---

## [21.2] — 2026-11-13

Multi-select Source Role checkboxes + inline role breakdown in Step 01 Knowledge Base intake, full Priority Analyzer (`R1–R8` + `B1–B2` + `LOC vs. AIRWAY` + deceptive pseudo-improvement) alignment across NCLEX/Case generators, and NGN `Q1 → Q6` sub-section ordering in Study View. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).

### Added

- **Inline Step 01 Source Role Reference Breakdown (`KB_SOURCE_ROLE_GUIDE`, `KnowledgeBaseBuilder`).** Adds a plain-English breakdown directly beside each source-role checkbox in Step 01 (and as hover tooltips on per-file role pills) explaining which textbooks/sources belong in **`RN Core`** (*Saunders, Ignatavicius, lecture slides, drug cards — testable by default*), **`Patho Bridge`** (*Porth, McCance — cellular, neurohormonal & hemodynamic cascades*), **`Exam / Diff Bridge`** (*Jarvis, Bates — S3/S4 bedside exam nuances & look-alike tie-breakers*), and **`Pharm / GDMT Bridge`** (*Lehne, guidelines — receptor targets & GDMT sequencing*), plus an **`Apply to all N files`** reset button when per-file role overrides differ from the default selection.

### Changed

- **Multi-select Source Role checkboxes & mixed-lens layer routing (`kbNormalizeSourceRoles`, `kbToggleSourceRole`, `kbBuildFocusBlock`, `kbCoercePlateFields`, `mergeLatteParts`, `KnowledgeBaseBuilder`).** Replaces the single-select Step 01 `<select>` dropdown with multi-select checkboxes on both the default **Source roles** card and every uploaded PDF, PPTX, and flashcard photo chip so combined study packets or multi-lens chapters can activate any combination of roles in one build while keeping single-role prompt headers 100% byte-identical. When **`RN Core`** is checked alongside one or more Bridge lenses (`['rn', 'patho-bridge', ...]`), standard bedside/safety facts remain in **RN Core** while model-tagged mechanism/exam/GDMT bridge facts file under collapsible **NP Bridge** sections; when only Bridge roles are checked (`['patho-bridge', 'exam-bridge']`), untagged non-safety facts default to **NP Bridge**.
- **Full Priority Analyzer alignment across Stage 1/2 Priority, NCLEX Generate, and Case Studies (`PRIORITY_ORDER_RULES`, `paBuildExtractPrompt`, `paBuildSynthPrompt`, `NCLEX_PLATE_TRAP_RULES`, `CASE_SLOPE_SYNC_RULES`).** Carries `B1` **Organ Hierarchy** (`brain > lung > heart > liver > kidney > pancreas` on the finding/qualifier's organ, not the diagnosis label) and **LOC vs. AIRWAY** special precedence from `PriorityAnalyzer` into `PRIORITY_ORDER_RULES`, adds deceptive "pseudo-improvement" (e.g., *silent chest*, *abrupt perforation pain relief*) under `UNSTABLE` across Stage 1 Harvest, Stage 2 `R5`, and `PRIORITY_ORDER_RULES`, and explicitly subordinates `NCLEX_PLATE_TRAP_RULES` and `CASE_SLOPE_SYNC_RULES` to `PRIORITY_ORDER_RULES` so crisis rescue prescriptions (`R1`/`R2`) and gating safety assessments (`R8`) are never overridden by "hands-first" shortcuts.
- **NGN `Q1 → Q6` inpatient-to-discharge sub-section order in Study View (`renderKBMarkdown`).** Orders **`T — Treat`** as **`1. Priority Bedside & Safe-Administration Actions`** followed by **`2. Pharmacology, Hold Rules & Provider Orders`**, and **`E — Educate, Evaluate & Exam Traps`** as **`1. Evaluate — Expected vs. Worsening Trends`** followed by **`2. Educate — Discharge & Self-Management`**, matching the chronological bedside-to-discharge NGN sequence.

### Verification

- **2 new assertions (4,056 total)** in `tools/plate-bridge-tests.js` (exercising `KB_SOURCE_ROLE_GUIDE`, `kbNormalizeSourceRoles`, `kbToggleSourceRole`, Step 01 default and per-file multi-select checkbox rendering, `kbBuildFocusBlock` single-role byte identity vs. multi-role layer rules, `mergeLatteParts` mixed `RN Core + Bridge` vs. pure-Bridge condition and standalone medication routing, `PRIORITY_ORDER_RULES` + `paBuildExtractPrompt` + `paBuildSynthPrompt` + `NCLEX_PLATE_TRAP_RULES` + `CASE_SLOPE_SYNC_RULES` Priority Analyzer alignment, and `renderKBMarkdown` `Q1 → Q6` sub-section ordering).
- **Prompt bytes.** All 11 frozen hashes in `prompt-baseline.json` are unchanged. `Prompts.md` regenerated and verified across all 22 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.2-release.md).

## [21.1] — 2026-11-13

Deep deterministic intertwining of Giddens Concept-Based Curriculum and 5-bucket **P-LATE (Triple-E)** across Study View, Case Studies, NCLEX Generator, and Step 6 Concept Curriculum Audit. All 11 frozen prompt constants remain byte-identical (`prompt-baseline.json` unchanged).

### Added

- **Concept-wide Sibling Exemplar P-LATE Matrix (`kbProjectConceptMatrix`, `kbFormatConceptMatrixText`, `renderKBMarkdown`, `KnowledgeBaseBuilder`).** Automatically assembles a cited 5-column side-by-side comparison table (`Exemplar | P — Concept Bridge | L — Hallmark Cue | A — Gold-Standard / Tie-Breaker | T — 1st Bedside / Key Rx | E — Slope / Red-Flag Trend`) at the bottom of every Overarching Concept Overview (`entryRole === 'concept'`) with $\ge 2$ sibling exemplars in Study View (including single-entry browser selection via `_kbGroups`), Markdown/PDF exports, and a 1-click **`📋 Copy Sibling P-LATE Matrix`** clipboard button, prioritizing RN-Core `differentiator`, `gold-standard`, `bedside-first`, and `trend-slope` / `evaluate` facts while respecting the RN/NP Bridge firewall.
- **Standalone Medication & Diagnostic auto-linking in single-condition Cases & NCLEX batches (`selectCaseFacts`, `caseRenderFactPacket`, `ngAllocateBatch`).** Automatically pulls up to 4 high-priority `Analyze` and `Treat` facts (max 2 per entity: hold rules, antidotes, contraindications, therapeutic/critical lab thresholds) from standalone `medication` and `diagnostic` entries linked by direct clinical mention or shared Giddens concept (excluding medications/diagnostics that name only a competing sibling exemplar) into single-condition/exemplar Case Studies (`[LINKED ENTITY: <Name> (<kind>)]` on `PLATE:` lines without adding multi-entry `ENTRY:` headers) and `NCLEXGenerator` batch `SUPPORTING CONTEXT`.
- **Interrelated Concept Cascade framing (`'cascade'`) in Case Studies (`caseBuildPrompt`, `CaseStudyGenerator`).** Adds **`Interrelated Concept Cascade`** alongside **`Comorbid / Evolving Trajectory`** and **`Differential / Twin Tie-Breaker`** for multi-entry unfolding cases (`Stage 1` primary concept disruption → `Stage 2` secondary interrelated-concept complication → `Stage 3+` `[Pharm / Lab Hold Trap]` & trajectory evaluation), automatically enabling **Include interrelated-concept links** when selected on a Giddens concept scope while keeping single-entry prompts byte-identical.
- **One-click Condition-to-Concept linker in Step 6 Concept Curriculum Audit (`auditKbConcepts`, `kbAssignConditionConcept`, `KnowledgeBaseBuilder`).** Surfaces unlinked conditions (`unlinkedConditions`, without inflating warn `issueCount`) alongside `orphanExemplars` in Step 6's **Concept Curriculum Audit (P-LATE)** panel with 1-click `<select>` controls to link any organ-system or orphan condition under an overarching Concept Overview, promote a condition to `◆ Concept Overview`, or unlink back to standalone directly in IndexedDB-persisted Knowledge Base state with zero API calls.

### Verification

- **6 new assertions (4,054 total)** in `tools/v21-1-concept-plate-tests.js` (exercising `kbProjectConceptMatrix` / `kbFormatConceptMatrixText` / `renderKBMarkdown`, `selectCaseFacts` + `caseRenderFactPacket` + `validateCaseStudy` standalone med/diagnostic auto-linking, `ngAllocateBatch` standalone med/diagnostic `SUPPORTING CONTEXT`, `caseBuildPrompt` `'cascade'` framing & single-entry byte parity, and `auditKbConcepts` `unlinkedConditions` + `kbAssignConditionConcept` strict IndexedDB restore round-tripping).
- **Prompt bytes.** All 11 frozen hashes in `prompt-baseline.json` are unchanged. `Prompts.md` regenerated and verified across all 22 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.1-release.md).

## [21.0] — 2026-11-13

5-bucket P-LATE (Triple-E) taxonomy cutover, RN Core vs. NP Mechanism Bridge firewall, 4-Pillar distractor & Slope Red Flag runtime directives (`NCLEX_PLATE_TRAP_RULES`, `CASE_SLOPE_SYNC_RULES`), subtype-balanced Case Study fact allocation, `[P] P-LATE` suite branding + HESI®/ATI® legal notices, and `CaseStudyGenerator` Temporal Dead Zone fix.

### Added

- **RN Core vs. NP Mechanism Bridge firewall (`KB_SOURCE_ROLES`, `KB_PLATE_BRIDGE_RULES`, `capBridgeTier`, `kbCoercePlateFields`, `KnowledgeBaseBuilder`, `PriorityAnalyzer`, `AnkiGenerator`, `NCLEXGenerator`, `CaseStudyGenerator`).** Adds per-source Step 01 role pills (`rn`, `patho-bridge`, `exam-bridge`, `pharm-bridge`) on PDFs, PPTX decks, and card/transcript chips, `clinicalLayer` (`'rn'` | `'bridge'`) and `plateSlot` (`exam-nuance`, `gold-standard`, `diff-tiebreaker`, `gdmt-bridge`, `evaluate`) fact metadata, cross-book acronym condition merging with RN-Core-wins deduplication, optional Tier-2 capping (`capBridgeTier`) on non-safety graduate mechanism bridge facts so Tier-1 RN exam facts are never displaced, collapsible NP Bridge `<details>` sections in Study View, `Layer::RNCore` / `Layer::NPBridge` Anki tags, and default-OFF **Include NP Bridge facts** toggles across Priority, NCLEX Generator, and Case Studies.
- **Non-frozen runtime trap & NGN slope synchronization directives (`NCLEX_PLATE_TRAP_RULES`, `CASE_SLOPE_SYNC_RULES`).** Injects `NCLEX_PLATE_TRAP_RULES` into both allocated and flat `NCLEXGenerator` batch packets (enforcing the RN/NP clinical layer firewall, 4-Pillar distractor traps, Action + Parameter multi-cue integration, and `T0 → T1 → T2` Slope Red Flag stems while preserving plain-text `PART 1–PART 4` worksheet parsing and `(Source: C#)` citations) and injects `CASE_SLOPE_SYNC_RULES` into `caseBuildPrompt` (enforcing synchronized `T0 → T1 → T2` physiological state-machine math inside cited `stage.data` rows while keeping `stage.narrative` qualitative so `scanUncitedProse` passes cleanly).
- **HESI® and ATI® non-affiliation trademark notices (`App` `.rail-foot`, `README.md`).** Adds explicit **HESI®** (Elsevier Inc.) and **ATI®** (Assessment Technologies Institute, LLC) non-affiliation notices alongside NCSBN® and Straight A Nursing in both the application rail footer and `README.md`.

### Changed

- **5-bucket P-LATE (Triple-E) taxonomy cutover, Pharmacology entity upgrade, & lossless legacy migration (`KB_FACT_BUCKETS`, `KB_ENTITY_FIELD_MAP`, `kbMigrateLegacyBucket`, `mergeLatteParts`, `kbNormalizeImported`, `normalizeKbEntities`, `kbBucketFacts`, `renderKBMarkdown`, `AnkiGenerator`, `GizmoImporter`, `NCLEXGenerator`, `CaseStudyGenerator`).** Consolidates the overlapping 6-bucket LATTE schema into the 5-bucket **P-LATE** framework — `Patho`, `Look`, `Analyze`, `Treat` (`dependent` | `independent`), and `Educate` (`discharge` | `evaluate`) — routing standalone `medications` across all 5 buckets with Pharm-native Study View headings, updating hierarchical Anki/NCLEX tags (`Nursing::PLATE::*`, `PLATE::*`) while preserving legacy `Nursing::LATTE::*` compatibility, and automatically migrating saved or imported v15–v20 LATTE Knowledge Bases (`BriefPatho → Patho`, `Tests → Analyze`, `Treatments → Treat`, and `Assess → Look / Analyze / Treat / Educate` by clinical target) at load, import, and bucket-read time without data loss.
- **User-approved targeted updates to 5 frozen prompt constants (`KB_EXTRACTION_PROMPT`, `KB_VERIFY_PROMPT`, `ANKI_MASTER_PROMPT`, `NCLEX_GEN_PROMPT`, `NCLEX_DISTRACTOR_RULES`).** Aligns the 4 P-LATE bucket/tag references across extraction, verification, Anki, and NCLEX generation, updates `NCLEX_DISTRACTOR_RULES` with named 4-Pillar clinical trap categories (`[Priority / First-Action Trap]`, `[Twin-Diagnosis Trap]`, `[Pharm / Lab Hold Trap]`, `[Further-Teaching / Context Trap]`), and updates `NCLEX_GEN_PROMPT` to recognize multi-timepoint `T0 → T1 → T2` trend stems inside `MCQ`/`SATA` CJMM tags (`docs/history/PLATE-v21.0-frozen-prompts.diff`; the other 6 frozen constants remain byte-identical).
- **Subtype-balanced Case Study fact allocation (`selectCaseFacts`, `selectCaseFactsMulti`).** Rebalances single-condition (`3/12/12/12/8 = 47`: `Patho (3) · Look (12) · Analyze (12) · Treat (12) · Educate (8)`) and multi-entry (`4/12/12/12/8 = 48`) case caps, reserving subtype sub-quotas inside `Treat` (`dependent` vs. `independent`) and `Educate` (`discharge` vs. `evaluate`) so bedside physical cues, labs/diagnostics, pharm hold rules, discharge teaching, and NGN trend evaluation cues dominate unfolding EHR stages.
- **P-LATE suite mark & navigation branding (`<title>`, `TOOLS`, `App` `.rail-brand`, `PriorityAnalyzer`).** Updates the top-left suite mark and title in-place from `[L] LATTE` to `[P] P-LATE Study Suite` (`v21.0`).

### Fixed

- **`CaseStudyGenerator` lazy-mount Temporal Dead Zone crash (`CaseStudyGenerator`, `cardFileId`, `PriorityAnalyzer`, `KnowledgeBaseBuilder`).** Moves `caseStudyRef.current = caseStudy` below `const [caseStudy, setCaseStudy] = useState(null)` so opening `06 · Case Studies` never throws `ReferenceError: can't access lexical declaration 'caseStudy' before initialization`, and guards module-level state identifiers inside extracted async handlers for standalone harness compatibility.

### Verification

- **14 new assertions (4,048 total)** across `tools/v21-0-plate-remediation-tests.js` and `tools/plate-bridge-tests.js` (exercising live `CaseStudyGenerator` hook-prefix initialization, `[P] P-LATE` branding + HESI®/ATI® legal notices, legacy 6-bucket to 5-bucket P-LATE migration + unmigrated `Assess` parity, multi-book `Saunders + Porth + Jarvis` attribution & acronym merging, Pharmacology `medications` 5-bucket P-LATE routing & Pharm-native Study View, Triple-E Study View rendering, RN/NP Bridge clinical-layer filtering across all downstream tools, `selectCaseFacts` / `selectCaseFactsMulti` `3/12/12/12/8` & `4/12/12/12/8` subtype quotas, approved frozen prompt rules, and runtime `NCLEX_PLATE_TRAP_RULES` / `CASE_SLOPE_SYNC_RULES` injection).
- **Prompt bytes.** 5 user-approved frozen hashes updated (`docs/history/PLATE-v21.0-frozen-prompts.diff`); the other 6 frozen hashes are byte-identical. `Prompts.md` regenerated and verified across all 22 documented prompt constants.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v21.0-release.md).

## [20.3] — 2026-11-12

Complete Hydrogen (`gemini-4-hydrogen`) model slot and profile cutover across all executable scripts and tooling, plus Production-Readiness Remediation Phases 1–10.

### Added

- **API key clear & password-manager ignore attributes (`ConfigSidebar`).** Adds `data-1p-ignore`, `data-lpignore`, `data-form-type="other"`, and an explicit **Clear** button beside `#suite-api-key`.
- **Step 6 bloated-exemplar concept check (`auditKbConcepts`, `KnowledgeBaseBuilder`).** Adds warn-only `bloatedExemplars` reporting when an exemplar's fact count exceeds $\max(2\times\text{sibling median}, 4)$ inside a multi-exemplar Giddens concept.

### Changed

- **Complete Hydrogen model slot & profile cutover (`MODEL_SETTINGS_DEFAULTS`, `TOOL_PROFILE_DEFAULTS`, `loadModelSettings`, `App`, `tools/repo-checks.js`).** Replaces all legacy fast-slot identifiers across state, storage keys, per-tool Auto profiles (`m: 'hydrogen'`), **Study settings** (`#suite-hydrogen-model`), **Anki** (`Hydrogen / Medium` recommendation and Source Checker selector), **NCLEX → Anki**, quota-fallback notices, and CLI measurement baselines with `gemini-4-hydrogen` (`hydrogenModel` / `hydrogenLevel`).
- **Transport secret redaction, SSE keep-alives, retry jitter, and implicit prefix caching (`redactApiSecrets`, `geminiRequest`, `callGemini`, `KnowledgeBaseBuilder`, `cardTranscribe`, `nclexCallGemini`, `i2aConvert`, `NCLEXGenerator`, `neia-retest.js`, `davis-transcribe-test.js`).** Scrubs echoed API keys and `AIza…` tokens from HTTP/stream error messages and `onMeta`, adds `stream: true` SSE keep-alive streaming (with JSON mock fallback) for KB Pass 1/Pass 2 and `nclexCallGemini`, applies uniform `0..999 ms` network/timeout retry jitter (plus bounded CLI jitter in `neia-retest.js` and `davis-transcribe-test.js`), and hoists static prompt blocks into `systemInstruction` or `parts[0]` for Gemini implicit prefix caching without altering any frozen prompt bytes.
- **Native plain `<script>` utility split & lazy tab mounting (`Nursing-Study-Suite v20.3.html`, `App`, `verify-repo.js`).** Moves ~1,080 lines of non-JSX ES2020 utilities, persistence, sanitization, PPTX, Gemini transport, PDF.js, and print/export helpers into a native `<script>` block ahead of `<script type="text/babel" data-presets="react">`, and initializes `visitedTabs` to `['knowledge']` (`NoopTool` for unvisited tabs) so only visited tabs mount while keeping visited tabs alive across switches.

### Fixed

- **Schema-versioned settings persistence, cross-tab sync, and non-Hydrogen `xhigh` clamping (`MODEL_SETTINGS_SCHEMA_VERSION`, `loadModelSettings`, `saveModelSettings`, `geminiGenerationConfig`, `App`, `tools/repo-checks.js`).** Stamps `schemaVersion: 2` when persisting model settings so one-time legacy model migration never overwrites an explicit custom model ID on reload, synchronizes `latte_model_settings_v1`, `latte_auto_profile_v1`, and `latte_tool_profiles_v1` across tabs via `window.addEventListener('storage', ...)`, and clamps `xhigh -> high` on non-Hydrogen custom models while keeping Argon's explicit pre-flight refusal.
- **IndexedDB watchdog & quota-safe recovery archiving (`kbOpenDB`, `kbArchiveRecovery`).** Adds `onblocked`, `db.onversionchange` auto-close, and a `4,000 ms` watchdog timer (closing late connections) to `kbOpenDB`, and updates `kbArchiveRecovery` to prune stale `latte_recovery-*` archives prior to writing, retry after full archive eviction on `QuotaExceededError`, and fall back to an automatic `.json` recovery download so `chooseRecovery` never deadlocks.
- **Standalone entity bucket coercion & cross-chunk/import deduplication (`KB_FACT_BUCKETS`, `kbCoerceEntityBucket`, `kbDedupEntities`, `normalizeKbEntities`, `mergeLatteParts`, `kbNormalizeImported`).** Validates explicit `facts[]` buckets on standalone `medications`, `diagnostics`, and `scoringTools` against `KB_FACT_BUCKETS` (remaining reference-idempotent when already valid) and merges duplicate standalone entities across chunks and imports while keeping `fact-N` IDs contiguous.
- **Deterministic Case Packet commits, `WeakMap` snapshot caching, and Fact Inspector registry pruning (`artifactSourceSnapshot`, `CaseStudyGenerator`, `App.pruneArtifact`).** Memoizes `artifactSourceSnapshot` per `sourceKB` via `WeakMap`, commits completed packet entries synchronously inside `CaseStudyGenerator.run` so sequential batch runs survive background-tab React effect coalescing, and prunes removed or cleared packet cases from `artifactRegistry.caseStudies`.
- **Binary, archive, worker, and prototype-map hardening (`getPdfDoc`, `destroyPdfDoc`, `probeImageDimensions`, `cardValidateImageSafety`, `cardFilePayload`, `i2aImagePayload`, `extractPptxText`, `i2aEmptyCache`, `i2aMergeCache`, `loadTranscripts`).** Enforces `150 MB` PDF, `25 MB` image / `15 MB` unresized inline / `64 MP` header-probed image dimension, and `50 MB` transcript JSON bounds; zeroes temporary canvas dimensions and releases PDF.js workers (`destroyPdfDoc`) across KB builds and NCLEX extraction; pre-checks PPTX ZIP EOCD entry counts in the tail `65,557` bytes before `JSZip.loadAsync`, rejects XML `<!DOCTYPE`/`<!ENTITY` declarations before `DOMParser`, and guards `zip.files` with `Object.prototype.hasOwnProperty.call`; and hardens unmapped-field and image-hash maps with `Object.create(null)` and `Object.hasOwn`.
- **DOMPurify CSS allowlist, Markdown link scheme allowlist, print-tab `sessionStorage` isolation, and PDF.js `isEvalSupported: false` (`n2aSanitizeStyle`, `ensureDomPurifyHooks`, `N2A_CARD_POLICY`, `mdToSafeHtml`, `pdfSafeDocParams`, `printViaIframe`, `exportAsPdf`).** Filters inline `style` attributes to safe typography declarations (stripping `position:fixed`, `z-index`, `url(...)`), freezes `N2A_CARD_POLICY` (`ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false`), restricts `mdToSafeHtml` `a[href]` to `https?://` or `#`, forces `isEvalSupported: false` via `pdfSafeDocParams`, clears cloned `sessionStorage` on `about:blank` print windows while binding opener `#lp-print` click handlers, and raises `printViaIframe` fallback removal to `180,000 ms`.
- **Persisted KB Points inheritance, `_batchCaps` routing, Priority chunk clamp, and $O(1)$ accumulation (`ngFocusPlan`, `NCLEXGenerator`, `PriorityAnalyzer`, `nclexAccumulate`, `kbReconcileStored`, `downloadBlob`, `latte-tests.js`).** Automatically inherits persisted `K.knowledgeBase.numberedPoints` in `NCLEXGenerator` when local Points are blank and routes overflow focus picks across `_batchCaps`, clamps `#priority-chunk-size` to `60,000`, indexes `nclexAccumulate` in $O(1)$ via `WeakMap`, deduplicates `kbReconcileStored` in one `JSON.stringify` per candidate, extends `downloadBlob` object-URL revocation to `60,000 ms`, and batches `git check-ignore --stdin` in `latte-tests.js`.

### Verification

- **31 new assertions (4,034 total)** across `tools/v20-2-review-remediation-tests.js` (29) and `latte-tests.js` (2).
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated (19 documented prompt constants).
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v20.3-release.md).

## [20.2] — 2026-11-12

Gemini 4 Hydrogen (`gemini-4-hydrogen`) default fast-slot model, `xhigh` thinking level, automatic migration of saved retired Flash model IDs, and Gemini 4 transport guards.

### Added

- **`xhigh` thinking level (`THINKING_LEVELS`, `ConfigSidebar`, `AnkiGenerator`, `NCLEXToAnki`, `tools/repo-checks.js`).** Expands `THINKING_LEVELS` to `['low','medium','high','xhigh']` and exposes `xhigh` across **Study settings** (per-tool Auto profile rows and Manual mode), the **Anki Source Checker** thinking selector, **NCLEX → Anki** image-reading thinking selector, and CLI `--level` parsing. Because `gemini-4-argon` supports `low` / `medium` / `high` only, `xhigh` is disabled on Argon rows in **Study settings**, clamped to `high` if a row switches from Hydrogen to Argon, and refused before network send if passed directly to an Argon model.
- **Model IDs reset action (`ConfigSidebar`).** Adds a one-click **Reset defaults** button beside **Model IDs** when either model string differs from `gemini-4-hydrogen` / `gemini-4-argon`.

### Changed

- **Default fast-slot model & saved-storage auto-migration (`MODEL_SETTINGS_DEFAULTS.flashModel`, `LEGACY_FLASH_DEFAULTS`, `loadModelSettings`).** Upgrades the shipped fast-slot default from retiring `gemini-3.8-flash` (shutting down August 18, 2026) to `gemini-4-hydrogen`, updates **Study settings** and **Anki Source Checker** labels from **Flash** to **Hydrogen**, and automatically migrates saved retired default Flash IDs (`gemini-3.5-flash` through `gemini-3.8-flash`) in `localStorage` to `gemini-4-hydrogen` on reload while preserving custom user-typed model IDs.
- **Gemini 4 transport guards (`geminiIsHydrogen`, `geminiGenerationConfig`, `geminiRequest`).** Requires an explicit `thinkingLevel` on Hydrogen requests as well as Argon requests so an omitted level cannot silently fall back to Hydrogen's `high` built-in default, and increases default HTTP client watchdog timeout (`timeoutMs`) from 10 minutes (`600,000 ms`) to 15 minutes (`900,000 ms`) per Google's Gemini 4 migration checklist.

### Verification

- **5 new assertions (4,003 total)** across `tools/transport-regression-tests.js`, `tools/settings-persistence-tests.js`, `tools/v18-0-low-transport-tests.js`, `tools/remediation-tooling-tests.js`, and `latte-tests.js`.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated (19 documented prompt constants).
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v20.2-release.md).

## [20.1] — 2026-11-12

Multi-case Session Packet (Exam Booklet & Paired exports) and Walk-Away Sequential Batch Queue inside **06 · Clinical Case Study Generator**.

### Added

- **Session Case Packet tray & 1-click Booklet / Paired printing (`caseSplitMarkdown`, `casePacketToMarkdown`, `casePacketJsonExport`, `CaseStudyGenerator`).** Generated cases now accumulate in an ordered session **Case Packet** tray instead of overwriting earlier runs, with pill switching (`CaseRenderer` keyed on `activePacketId` so revealed answers never bleed across cases), per-case removal, and **Clear packet**. Splits `caseToMarkdown` at its `<div class="pagebreak"></div>` boundary to support 1-click multi-case exports (**🖨 Packet PDF (N)**, **⬇ Packet .md**, **⬇ Packet .json**) in **Booklet (Worksheets → Keys)** order (default: all clean student worksheets `1..N` first with `[fact-*]` omitted on PDF, followed by all Answer Keys, Clinical Debriefs, and Review Appendices `1..N` at the back) or **Paired (Case → Key)** order. Stamps unverified cases (`error` findings) at the packet header, table of contents, worksheet, and answer key, and preserves per-case earlier-KB disclosures (`v15.17`).
- **Walk-Away Sequential Batch Queue (`caseBuildBatchTargets`, `caseRunBatchQueue`, `MAX_CASE_BATCH = 8`, `CaseStudyGenerator.runBatch`).** Adds a **Select ≥8 facts** quick-pick button inside **Mix specific conditions**, a **Multi-entry run mode** toggle (**Combine into 1 mixed case** vs. **Batch Queue: separate cases**), and a **Batch queue grouping** toggle (**1 standalone case per entry** vs. **1 mixed case per concept**). Enforces `MAX_CASE_BATCH = 8`, skips 0-fact entries cleanly without wasting a batch slot, shows upfront estimated API calls and `<RunStatus label="Case study batch" .../>`, executes each queued target sequentially through `CaseStudyGenerator.run` via `batchOverrideRef` (reusing deterministic grounding validation, Fisher–Yates option shuffling, NEIA MCQ audit pool, 1-round repair, and Fact Inspector registration), and halts remaining items on Cancel or API quota exhaustion while keeping completed cases `1..k` in `casePacket`.

### Verification

- **14 new assertions (3,998 total)** in `tools/case-packet-batch-tests.js`.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated (19 documented prompt constants).
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v20.1-release.md).

## [20.0] — 2026-11-12

Concept-based curriculum (`LATTE + P`), HESI/ATI/NGN Exam Trap Blocks (`LATTE + P + Traps` Phase 1), unified Giddens Concept + Condition multi-select scope & mixing across NCLEX and Case Studies, and the **08 · Import to Gizmo** AI-driven chunked Anki-to-Gizmo.ai converter.

### Added

- **Concept-based curriculum activation and prompt rules (`KnowledgeBaseBuilder`, `kbBuildFocusBlock`, `KB_CONCEPT_CURRICULUM_RULES`).** Step 01 (`Sources`) adds an optional **Overarching concept(s)** input (`#kb-concepts`) and an **Auto-detect overarching concepts from source** toggle. When active, `kbBuildFocusBlock` appends `KB_CONCEPT_CURRICULUM_RULES` separately from Focus `SCOPE MODE` / `PRIORITIZE MODE`, and Pass-2 omission recovery receives `[CONCEPT OVERVIEW]` / `[EXEMPLAR OF ...]` tags in `inventory` so shared care recorded on the parent Concept Overview is not re-extracted onto every exemplar.
- **Additive Concept Overview, Exemplar Concept Bridge (`BriefPatho`), sibling hoist, entity linking, and Concept Curriculum Audit (`mergeLatteParts`, `kbCanonConceptKey`, `kbNormalizeImported`, `kbInferEntityConcept`, `auditKbConcepts`, `kbOrderByConcept`, `renderKBMarkdown`, `KBFactList`, `FactInspectorDrawer`).** Conditions optionally carry `entryRole` (`'concept'` | `'exemplar'`), `concept`, and `relatedConcepts` (`string[]`); standalone medications, diagnostics, and scoring tools optionally carry `concept` (preserved via `KB_ENTITY_META_FIELDS` or deterministically inferred in `kbFactView` via `kbInferEntityConcept`); facts optionally carry `conceptScope` (`'shared'` | `'delta'` | `'differentiator'`); and `metadata` optionally persists `concepts` / `conceptAuto` (zero extra keys on plain KBs). `mergeLatteParts` canonicalizes cross-chunk qualifier drift (`kbCanonConceptKey`), hoists exact normalized `(bucket, fact)` duplicates shared by $\ge 2$ sibling exemplars onto the parent Concept Overview as `conceptScope: 'shared'`, upgrades `conceptScope` across duplicate merges, promotes parent concepts, unions `relatedConcepts`, and groups Concept Overviews before their exemplars. Step 6 adds a warn-only **Concept Curriculum Audit** panel (`auditKbConcepts`). `renderKBMarkdown` renders `BriefPatho` (**P**) as cited bullets (serving as the Concept Bridge on exemplars), displays Interrelated Concepts, flags `**⚑ Priority Differentiator:** ` facts first under `Assess` and `Treatments`, and groups residual `shared` facts on exemplars. Browser rows, `KBFactList`, and `FactInspectorDrawer` surface concept roles, interrelated concepts, linked entities, and scopes.
- **HESI/ATI/NGN Exam Trap Blocks & active-recall trap pipeline (`KB_EXAM_TRAP_RULES`, `KB_TRAP_ROLES`, `kbProjectExamTraps`, `kbFormatExamTrapText`, `auditKbExamTraps`, `KBExamTrapCard`, `ankiStampTrapTags`).** Step 01 defaults **Map HESI/ATI Exam Traps** (`#kb-exam-traps`) ON, mapping 10 `trapRole` values (`twin-cue`, `twin-rx-opposite`, `trend-slope`, `pseudo-improvement`, `therapy-overshoot`, `bedside-first`, `ordered-escalation`, `hold-triangle`, `dynamic-monitor`, `never-click`), `contrastWith`, and `contrastPartners` while emitting zero extra JSON keys when no trap metadata exists. Study View projects cited **Twin Tie-Breaker**, **Slope Red Flag**, **Action Split**, **Hold & Monitor**, and **Never-Click Trap** bullets plus a 2-column **Twin-Diagnosis Contrast Strip** table (`kbProjectExamTraps`), with an optional empty worksheet toggle (`#kb-trap-worksheet`) and warn-only Step 6 `auditKbExamTraps`. Anki guides active-recall slope/pseudo-improvement, `[<Condition> — NEVER DO]`, hold-triangle, and twin tie-breaker clozes, stamps hierarchical `Trap::<Kind>` tags (`ankiStampTrapTags`), accepts twin-condition `Topic::Contrast` notes, and adds **Exam Traps only** scope + **EXAM TRAPS** review filter pills; Priority, NCLEX, and Case Studies surface `[TRAP: ...]` markers and weight trap facts (`TRAP_ROLE_WEIGHT = 1`).
- **Anki concept-based clozes, deterministic `Concept::` / `Scope::` tags, and concept filters (`kbForAnki`, `ankiChunkText`, `kbAdapter`, `ankiStampConceptTags`, `ankiConditionTagCheck`, `ankiFilterFactView`, `AnkiGenerator`).** `kbForAnki` emits `CONCEPT ROLE:` and `| Scope:` only on concept-tagged entries/facts (plain KBs stay byte-identical), and `ankiChunkText` keeps a Concept Overview with its exemplars when they fit `max`. `kbAdapter` guides Concept Bridge (`[<Concept> → <Exemplar>]`), differentiator, and sibling-exemplar contrast clozes. Post-dedupe `ankiStampConceptTags` stamps `Concept::<Slug>` and `Scope::<Overview|Bridge|Differentiator|Contrast|Delta>` tags, and `ankiConditionTagCheck` accepts clean same-concept contrast notes tagged `Topic::Contrast` or `Condition::<ParentConceptSlug>`. `AnkiGenerator` adds Step 01 **Concept / condition filter** + **Concept / trap scope** controls and **CONCEPT SCOPE** review filter pills.
- **Unified Giddens Concept + Condition multi-select scope & mixing across NCLEX and Case Studies (`kbResolveScopeGroups`, `kbCollectScopeCatalog`, `ngBuildFactPool`, `ngAllocateBatch`, `ngFocusMatch`, `ngConceptCoverage`, `selectCaseFactsMulti`, `caseRenderFactPacket`, `caseBuildPrompt`, `validateCaseStudy`).** `NCLEXGenerator` and `CaseStudyGenerator` add multi-select **Giddens Concepts** pills, **Mix conditions / exemplars under selected concept(s)**, **Include interrelated-concept links**, and a searchable grouped **Choose / mix specific conditions** checklist supporting any simultaneous union of Giddens Concepts and specific Conditions/meds/labs while keeping blank/single-entry packets byte-identical. Multi-entry Case Studies sample facts round-robin per LATTE bucket (`selectCaseFactsMulti`), stamp per-fact `ENTRY:` attribution, support **Comorbid / Evolving Trajectory** vs. **Differential / Twin Tie-Breaker** framing, and validate constituent `allowedConditionNames` under strict packet-scoped `allowedFactIds`.
- **08 · Import to Gizmo (`GizmoImporter`, `GIZMO_CONVERT_PROMPT`, `AnkiDeckCtx`, `gizmoParseAnkiInput`, `gizmoDeterministicCard`, `gizmoReconcileChunk`, `gizmoPaginateCards`, `gizmoBuildPageChunks`, `gizmoSlicePageRange`).** Eighth study tool (`Flash · low` in Auto profile) replacing the standalone Python `Gizmo Converter` script. Reads live kept cards from **03 · Anki** (with tier filter and optional source pointers) or uploaded/pasted `.txt`/`.tsv`/`.csv` Anki exports (handling UTF-8/UTF-16 BOMs, `#separator:Pipe` + `#html:true` multi-line quoted rows, v19 `Concept::`/`Scope::`/`Trap::` tags, cloze `::hints`, and 4-column `NCLEX to Anki` exports). Runs chunked AI conversion via `GIZMO_CONVERT_PROMPT` with card-by-card deterministic post-reconciliation so empty `Extra` backs remain strictly `""`, all `{{cN::...}}` clozes stay on one card as `[blanks]`, non-cloze `[brackets]` become `(parentheses)`, `&lt;`/`&gt;` comparators survive HTML stripping, and zero cards or numbers drift. Includes an editable, `localStorage`-saveable Gizmo Import Instructions box + **Copy** button and virtual textbook PDF pagination (~18 cards / ~2,500 chars per page) with **Chunk slideshow** (default 5 PDF pages' worth per slide), **Copy all** (`*_gizmo.txt`), and **Page range** copy modes.

### Changed

- **Auto profile (`TOOL_PROFILE_DEFAULTS.nclexgen`, `TOOL_PROFILE_DEFAULTS.gizmo`).** `NCLEX · generate` (`nclexgen`) defaults to `Argon · high` (`{m:'argon',lv:'high'}`) for stronger first-draft multi-cue stems and distractors, and `Import to Gizmo` (`gizmo`) defaults to `Flash · low` (`{m:'flash',lv:'low'}`). Saved browser profile overrides remain preserved until **Reset to recommended**.

### Verification

- **83 new assertions (3,984 total)** across `tools/concept-curriculum-tests.js` (34), `tools/exam-trap-block-tests.js` (15), `tools/scope-mixing-tests.js` (14), `tools/gizmo-import-tests.js` (18), `tools/visual-regression-tests.js` (1), and `latte-tests.js` (1).
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated (19 documented prompt constants, adding `KB_CONCEPT_CURRICULUM_RULES`, `KB_EXAM_TRAP_RULES`, and `GIZMO_CONVERT_PROMPT`).
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.

See the [release verification record](docs/reviews/v20.0-release.md).

## [19.1] — 2026-10-22

Ten-phase production code review remediation across all seven tools, transport/intake utilities, and repository verification gates.

### Fixed

- **Clinical answer-keying (`C1`).** `n2aAnswerLabels`, `x2aResolveAnswer` (`x2aNorm`, `x2aTextHits`), and `i2aAnswerLabels` preserve decimal points between digits (`0.5 mg` $\neq$ `5 mg`), require word boundaries on text matches (`Productive cough` $\neq$ `Nonproductive cough`), and require an explicit label separator or end-of-string for single-character label matching so `"2 mL"` and `"A client..."` are not misread as choice `2` or `A`.
- **Point-ID & entity normalization (`H1`–`H6`, `M2`, `M3`, `M12`).** `parseAndNumberPoints` filters out bare prefixes (`P1 —`, `1. `) and bulleted headings (`- **Heading**:`); `kbStripPointTags`, `ankiParseCards`, and `ankiSourceSnapshot` strip `[P#]` / `[NONE]` tags without corrupting leading-dot decimals (`Administer .5 mg`) and normalize embedded newlines in tagged facts; `kbExtractPointAnchors` normalizes bracketed/comma anchors and drops `NONE` when paired with real `P#` IDs; `mergeLatteParts` and `normalizeKbEntities` strip `[P#]` tags from medication/diagnostic/scoring-tool fields into `pointAnchors`, bind chunk `sourcePointer` for derived facts, and preserve non-ASCII condition slugs across IndexedDB restore; `KnowledgeBaseBuilder` blocks builds while card photos remain untranscribed, isolates `importJSON` from source-chip removal aborts, and preserves persisted `numberedPoints` in Step 6 audit and `AnkiGenerator`.
- **Audit, repair, transport, converter & tooling resilience (`H7`–`H11`, `M1`–`M15`, `L1`, `L2`, Phases 3–10).** `NCLEXGenerator` skips post-audit repair after `QuotaStopError`, rejects no-op repairs, refreshes `citedAll` after repairs, pulls neighbor context from actual hit group objects when condition names collide, caps pre-filled focus facts at `perCondition`, and carries deferred focus picks into subsequent batches (`ngFocusPlan` also supports per-batch capacity limits via `batchCaps`); `validateCaseStudy` resolves option-label Calculation answers; `caseShuffleQuestion` avoids cross-newline option-word corruption; `kbClassifyQuoteMiss` forwards decimal marks; `extractJSON` handles uppercase fences and multi-line-start JSON; `geminiRequest` maps numeric gRPC error codes and retains `bestPartial` across retries; `paParseTiers` rejects rule-only sections and parses bold/label-italicized `Audit` footers, `paMergeTopics` merges `##` headings, `kbForPriority` and `kbForAnki` collapse embedded newlines, and `PriorityAnalyzer` scales Stage-1 harvest `0→50%` so progress never jumps backwards into Stage-2 synthesis, drops unparseable preamble fragments on failed parts when surviving parts parsed into tiers, and merges completed parts into `parsedTiers` when multi-part synthesis stops early on quota or cancel; `ankiDedupeCards` unions `unresolvedFactIds` across exact-duplicate merges and `ankiAuditGroups` trims oversized chunk-wide support-fact payloads on unmapped-note units; `nclexDropOptionRuns`, `n2aSplitStemOptions`, `n2aSplitBlocks`, `n2aStripSources`, `nclexAccumulate`, `nclexAdmitRecord`, `nclexRepairOptions`, `nclexMergePairs`, `NCLEXExtractor.runSplit`, `x2aBlocks`, `x2aParseExport`, `x2aBuildCard`, `x2aSplitRationale`, `i2aApplyAi`, `i2aBuildCards`, `i2aWorksheetMd`, and `i2aConvert` harden edge-case parsing and resume behavior; `_zipNormalizePath` decodes URI-encoded OPC relationship targets; `markdownToPlainText` prevents bold span bridging across `**`; `useCappedLog` strictly caps log length at `cap`; `pdfWalkPages`, `n2aReadPdfPages`, `NCLEXToAnki`, `FactInspectorDrawer`, `ResultsHead`, `Step`, `Disclose`, `CaseStudyGenerator`, `ConfigSidebar`, and the startup boot check guard post-await aborts (including during SHA-256 image hashing), unmount cancellation, transcript loading during active runs, PDF export cancellation, numeric zero props, empty condition lists, 2-stage Priority badge display, and missing CDN globals; `verify-repo.js`, `tools/check-prompts.js`, and `tools/render-prompts.js` enforce strict CLI flag validation (`parseCliArgs`), `tools/visual-browser-tests.js` covers all 7 rail tools (`nclex2anki` included), `verify-repo.js` runs offline tooling and browser-fixture checks (`remediation-tooling-tests.js`) as a standard gate, `tools/v18-0-low-*.js` enforce start-anchor uniqueness, and `Prompts.md` documents all 16 prompt constants (including `KB_SOURCE_ANCHOR_RULES`).

### Verification

- **36 new assertions (3,901 total)** across `tools/v19-0-point-anchor-tests.js`, `tools/production-priority-tests.js`, and `tools/remediation-tooling-tests.js`.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated (16 documented prompt constants).

See the [release verification record](docs/reviews/v19.1-release.md).

## [19.0] — 2026-10-18

The user locked in five changes for v19.0: plain `text/babel`-safe function declarations for Point-ID parsing, schema building and auditing; dynamic `enum` schema generation with a `NONE` escape hatch; the regex fix for dotted section numbers (`2.1`) and heading filters; dynamic `2× median` bleed detection on atomic Points (Step 6 KB Audit); and the fourth Anki category covering Nursing Interventions and Patient Education (LATTE's T & E, Step 7).

### Added

- **Plain-JS (`text/babel`-safe) Point-ID helpers and built-in harness.**
  - `parseAndNumberPoints(rawPointsText)` strips Markdown headings (`#`), bold-only headers (`**Topic**`) and bare label lines ending in `:`, and requires trailing whitespace after dotted/numbered prefixes (`2.1 Hypokalemia` → `Hypokalemia`) while preserving clinical numbers (`12-lead ECG`, `2 L/min O2`).
  - `formatPointsForPrompt(numberedPoints)` formats numbered atomic `P1…Pn` lines for prompt injection.
  - `buildKbFactItemSchema(numberedPoints)` builds the per-run JSON schema locking `pointAnchors` to the exact `P1…Pn` enum plus `"NONE"`.
  - `auditKbFacts(numberedPoints, kbFacts)` deduplicates repeated tags (`['P1', 'P1']` counts once), flags empty/invalid/`NONE` anchor arrays (including partial bad arrays like `['P1', 'P99']`), identifies uncovered points (`Fact Count = 0`), and flags bleed-suspect points strictly greater than `2× median` (`Math.max(medianCount * 2, 1)`).
  - `runPointAnchorHarness()` verifies the dotted-section regex, clinical number preservation, duplicate-tag deduplication, and partial invalid array flagging.
- **Ready-to-run `SOURCE & ANCHOR RULES` (with `[NONE]` escape hatch) in `kbBuildFocusBlock`.**
  - Formats user-supplied Points as `P1…Pn` and injects `KB_SOURCE_ANCHOR_RULES` (Strict Point-ID Mapping with `[NONE]` Escape Hatch, Keep Tags Out of Fact Prose / in `pointAnchors`, Preserve Causal Context, Inverse Consolidation `[P3, P4]`, and Zero-Tolerance Exclusion List) while keeping all 11 byte-frozen prompt constants untouched.
- **Step 6 — Atomic Point Persistence & Point-to-Fact Audit Panel in the Knowledge Base tab.**
  - `mergeLatteParts` and `kbNormalizeImported` strip any trailing `[P#]` / `[NONE]` tags out of fact prose into `pointAnchors` and persist `numberedPoints` alongside the Knowledge Base so Point IDs never shift across exports, imports, or reloads.
  - `KnowledgeBaseBuilder` renders the Step 6 Point-to-Fact Audit panel reporting Uncovered Points (`Fact Count = 0`), Unmapped/Invalid Facts (`[NONE]` or invalid ID), Max Facts on a Single Point & Bleed Suspects (`> 2× Median`), and the collapsible Point-to-Fact Audit Table (`P1…Pn`). `KBFactList` displays `[P#]` badges and supports filtering by Point ID.
- **Step 7 — Anki 4-Category LATTE Scope & `[P#]` Tag Stripping.**
  - `kbForAnki` and `ankiParseCards` strip any residual `[P#]` / `[NONE]` tags from fact and card text/extra while keeping untagged strings byte-identical.
  - `AnkiGenerator` formats numbered Points in `buildFocusBlock` and updates `kbAdapter` with the four exam-testable categories covering full LATTE scope (Clinical Discriminators, Exact Numeric Parameters, Direct Clinical Associations, and Nursing Interventions & Patient Education — LATTE T & E), front-anchored clozes, closed sets vs. open symptom lists, and strict source grounding for priorities and numeric thresholds.

### Verification

- **11 new assertions (3,865 total)** in `tools/v19-0-point-anchor-tests.js`.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated.

See the [release verification record](docs/reviews/v19.0-release.md).

## [18.6] — 2026-10-15

The user asked whether the NCLEX Generator's Outcomes, Points and Additional Context boxes are still respected after v18.5. They reached the model, but no box decided which facts a batch got. The user approved a matching rule after seeing its false-match risk.

### Added

- **The NCLEX Generator's Points and Outcomes choose facts, not just wording.**
  - **What was wrong.** The boxes reached the model only as prompt text. The allocator never read them, and a batch can cite only the facts it is given, so a Point whose facts no batch received could not get a question. A default 50-question run on the Exam 1 KB gave facts to 12 of 20 realistic Points.
  - **Change.** `ngFocusPlan` gives each Point and Outcome line up to facts-per-question facts, placed first in one batch.
    - **Matching.** A line picks facts from a group whose name or alias it contains; a Point also picks facts holding more than half of its words, one of them rare (`ngFocusMatch`).
    - **Limits.** Picks take at most half of a run's target facts. `ngAllocateBatch` takes them through a new `first` option, counted toward the group limit.
    - **Log.** The run log names the Points that matched nothing.
  - **Unchanged.** The v18.5 walk fills the rest of every batch. Additional Context, `buildFocusBlock` and every prompt are unchanged.
- **Measured on the Exam 1 KB (dry run, no API call), 20 realistic Points:** 12 → 20 Points with an allocated fact (50 questions), 5 → 19 (20 questions), 17 → 20 (100 questions). All 48 picks were on-topic. Of 17 generic Points, 3 got weak or wrong facts.

### Verification

- **24 new assertions (3,854 total)** in `tools/v18-6-focus-allocation-tests.js`. Thirteen mutations of the rule, the allocator and the call site each fail the module.
- **Updated assertions.** The call-site pins in `tools/v18-0-low-cases-tests.js` and `tools/v18-5-allocation-tests.js`, version literals 18.6.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated.
- **SRI.** The eight SRI-pinned scripts and both PDF worker copies were re-hashed against their CDNs and match.
- **Not measured.** No live NCLEX run. Whether the model writes a question on a Point's picked facts is unmeasured: a batch has about 30 target facts for 10 questions.

See the [release verification record](docs/reviews/v18.6-release.md).

## [18.5] — 2026-10-15

The v18.4 checks found that the NCLEX Generator only ever wrote questions from the start of the Knowledge Base, and the user asked for it fixed.

### Fixed

- **A run now covers the whole Knowledge Base.**
  - **What was wrong.** The allocator's comment says it round-robins across conditions, but every batch started at the first group with facts left. A run used up the KB from its first page onward. A default 50-question run on the Exam 1 KB (931 facts in 145 groups) reached the first 20 groups, all in the first fifth of the book, and none of the medication, diagnostic or scoring-tool entries.
  - **Change.** `ngAllocateBatch` takes a `start` group, walks forward from it and wraps at the end. The new `ngBatchStart` gives batch b of n the group holding fact floor((b-1)·poolSize/n), so batches are spread evenly through the KB by fact count.
  - **Unchanged.** A batch's shape: up to 4 target facts from each of several neighbouring groups, then up to 2 same-group context facts. With no start the order is the old one. Prompts are unchanged.
- **Measured on the Exam 1 KB (dry run, no API call):**
  - 50 questions: 20 → 45 groups; 0 → 12 entry groups; mannitol now targeted.
  - 100 questions: 35 → 92 groups.
  - No fact is allocated twice. A run long enough allocates all 931 facts once.

### Verification

- **12 new assertions (3,830 total)** in `tools/v18-5-allocation-tests.js`:
  - the start option: old order at 0, the walk and wrap, out-of-range starts;
  - even spacing by fact count;
  - an Exam-1-shaped default run reaching more than twice the groups, entries included;
  - no fact allocated twice, and every fact once in a long run;
  - unchanged batch shape and box/table-first order;
  - the call site.
  - Three mutations of the fix each fail the module.
- **Updated assertions:** the call-site pin in `tools/v18-0-low-cases-tests.js`, version literals 18.5.
- **Prompt bytes.** All 11 frozen hashes unchanged. `Prompts.md` regenerated.
- **Not measured.** No live NCLEX run yet. Whether questions written from a batch near the end of the KB (mostly short entries) read as well as condition batches is unmeasured.

See the [release verification record](docs/reviews/v18.5-release.md).

## [18.4] — 2026-10-15

An audit of a real Exam 1 Knowledge Base (a 197-page textbook PDF, 650 condition facts) against the instructor's exam review found three gaps, and the user asked for them fixed. Mannitol, which the review says will be tested, had a good entry under medications but appeared in no card, guide or question.

### Fixed

- **Medications, diagnostics and scoring tools reach every tool.** Every consumer read `kb.conditions[].facts[]` only. Entry facts, and the 57 of 83 entries with flat fields instead of facts (33 of 45 medications, 16 of 29 diagnostics, 8 of 9 scoring tools), were invisible after the Knowledge Base tab.
  - **Normalizer.** `normalizeKbEntities` writes `facts[]` from an entry's flat fields (class, mechanism, indications, considerations, contraindications, side effects, monitoring, teaching, normal and critical ranges, purpose, interpretation, scoring range, components, and similar), one fact per list item. A derived fact has `derived: true`, Tier 1, `sourceQuote: null`, the entry's source pointer and `derivedFrom` naming its field. The flat fields are kept. It runs at the end of every build and on every import and restore, so a saved Knowledge Base is repaired without re-extraction. An entry that already has facts keeps them; they gain only a missing ID, sources or tier.
  - **Fact IDs.** Entry facts get `fact-N` IDs after the conditions' facts. The brief proposed `<entry>-dN`, but Anki's chunker and coverage map, the NCLEX Generator's citation check and the fact inspector accept only `fact-N`.
  - **One view for every consumer.** `kbFactView` adds one group per entry with facts after the conditions, shaped like a condition. The fact index and inspector, header fact count, Study view and validation, Knowledge Base browser, Anki (packet, snapshot, gate), NCLEX Generator (pool, packet, known IDs), Priority and the Case Studies topic list read it. The pinned packet builders (`kbForAnki`, `kbForNCLEX`, `ngBuildFactPool`, `kbForPriority`, `ankiSourceSnapshot`) are unchanged; only their call sites pass the view.
  - **Validation.** A derived fact is not warned for its missing verbatim anchor. A warning says how many entries still have no facts, and a status chip on the Knowledge Base tab reads **N entities without facts**.

### Added

- **Box and table provenance (schema 1.2).** Optional fact fields `sourceKind` (box, table, figure or prose), `sourceLabel` (the label as printed) and `printedPage` (the book's page number). The build and Import JSON keep them; an unknown `sourceKind` is read as prose with a warning. A 1.1 Knowledge Base loads unchanged. New builds write `schemaVersion` 1.2.
- **Prompt change (approved): `KB_EXTRACTION_PROMPT` and `KB_VERIFY_PROMPT` only.** Extraction asks for the three fields and for at least one fact per table row and box bullet, never one summary fact for a box. The omission audit checks every box and table label in the chunk and labels what it recovers. The audit's inventory now shows a fact's label (`- [Tests] [Table 8.1] …`). Exact diff: `docs/history/KB-v18.4-box-table-provenance.diff`.
- **Study view** shows the label and printed page after the source line.
- **Box and table facts first.** In the Anki packet and the NCLEX Generator's allocation, box and table facts come first within each group (`BOX_TABLE_WEIGHT = 2`, prose and figures 1); source order is kept otherwise. The selectors themselves are unchanged.

### Changed

- **Default chunk size 15,000 characters** (was 30,000). The audit had recovered missed facts in 13 of 14 chunks of the 197-page build. The audit stays on, overlap stays 1, two lanes stays off; the lanes help text says two lanes offset the extra calls. These settings were never saved, so every load starts from the defaults.

### Not changed, found while checking

- **Step 0 diagnostic.** Run with the app's own `pdfLayoutText` and pdf.js 3.11.174, aldosterone, mannitol, STOP-BANG, Epworth and zolpidem are in the extracted text, so their absence was a model-attention or schema problem. "Box 7.1", "Box 7.2", "Table 6-2", "Table 7.1", oliguria, "implement safety" and "risk for altered thermoregulation" are not in this PDF's text. The PDF holds Giddens Concepts 10–13 and Saunders chapters 8–10; all 43 of its box and table labels are in the text layer. Saunders chapters 8–10 map some glyphs (c, o, fi, fl) to private-use code points: 885 characters on 40 pages, most in chapter 9's tables.
- **NCLEX Generator allocation** starts every batch from the first group with facts left. A default 50-question run reaches the first 20 of 145 groups on the Exam 1 Knowledge Base (and reached the first 20 of 62 conditions in v18.3). The condition filter reaches later topics; it now matches entry names too.
- `formulas` (7 of 8 without facts in the Exam 1 KB) is not normalized; the brief named only the three collections above.

### Verification

- **49 new assertions (3,818 total)** in `tools/v18-4-kb-coverage-tests.js`:
  - the normalizer (the Mannitol fixture becomes 6 derived facts in the mapped buckets; a mixed KB ends with 0 entries without facts; idempotence, fact-N IDs, unmapped-field reporting);
  - the shipped build handler with an omission audit (derived facts with a null quote survive while an unlocatable recovery is discarded; provenance kept; an unknown kind coerced with a warning);
  - import and restore (1.1 unchanged; a 1.2 `Table 6-2` fact round-trips);
  - one assertion per consumer;
  - box/table ordering in Anki and NCLEX allocation;
  - the prompt contracts;
  - the defaults (15,000 / audit on / overlap 1).
  - Six mutations of the fix each fail the module.
- **Updated assertions:** the chunk-size fallback pin, the Anki guard and packet call sites, the transport pin around the audit inventory, the Priority run environment, version literals 18.4.
- **Prompt bytes.** Nine frozen hashes unchanged. `KB_EXTRACTION_PROMPT` and `KB_VERIFY_PROMPT` changed as approved and their baseline hashes were updated deliberately. `Prompts.md` regenerated.
- **SRI.** The eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- **Exam1_KB.json re-import (no API call).** Entries without facts 57 → 0; total facts 702 → 932 (230 derived); mannitol in the Anki packet 0 → 8 mentions and the NCLEX pool 0 → 7.
- **Browser.** On the synthetic real-App fixture, an imported KB with flat entries showed the entries in the browser and the Case Studies list, "0 entities without facts", and "Table 6-2 · printed p. 89" in the Study view.
- **Not measured.** No live build with the new prompts; whether the model fills the provenance fields, and how many box rows the audit now recovers, are unmeasured.

See the [release verification record](docs/reviews/v18.4-release.md).

## [18.3] — 2026-10-14

The user asked for the NCLEX to Anki image option to make a PDF as well as Anki cards. Questions read from screenshots or page photos could only become an Anki file, so they could not be printed or worked on paper.

### Added

- **🖨 PDF after an image run.** It sits beside the .txt download and prints the same questions as a worksheet in the NCLEX Extractor's layout:
  - the questions first, then the answer key on its own page;
  - each choice marked right or wrong with its rationale, then the rationale, strategy and the image each question came from;
  - AI-written answers and rationales are labelled, as on the cards.
- **Unanswered questions still print.** A question the images never answer is in the worksheet, and its key entry says so. When a run writes no cards, the results point to the PDF.
- Text read from an image is escaped, so a `*`, `#` or a leading "1." prints as written instead of as formatting.
- The PDF uses the suite's existing print export (Save as PDF in the print dialog). It makes no extra Gemini call.

### Verification

- **5 new assertions (3,769 total).** The worksheet lists every question before a page-broken answer key; the key marks the right choice with its rationale and source images; transcribed Markdown characters are escaped; an unanswered question still prints and an empty stem is left out; a run with no cards still returns the worksheet; the results button calls the shared print export.
- **Updated assertions:** version literals read 18.3.
- **Prompt bytes.** The eleven frozen prompt hashes and `prompt-baseline.json` are unchanged. `I2A_TRANSCRIBE_PROMPT` is unchanged.
- **SRI.** The eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- **Checked in a browser.** A synthetic three-question worksheet rendered through the app's print document with the expected questions, key, marks and escaping.
- **Not checked.** No real image run, and no printed or saved PDF was inspected.

See the [release verification record](docs/reviews/v18.3-release.md).

## [18.2] — 2026-10-14

v17.13 capped every Argon request at 32,768 output tokens (thinking included), on the belief that Argon refuses more on a non-streaming request. That figure came from a guide and was never checked on a real key. Google's Gemini API model page lists 65,536 as Argon's synchronous limit. The user approved one live probe: a non-streaming `generateContent` call to `gemini-4-argon` asking for 65,536 tokens, which returned HTTP 200.

### Changed

- **Argon's output ceiling is 65,536**, the same as Flash's. Priority synthesis, Case Studies and the item-quality audit (the three Auto rows on Argon) get twice the room; Priority synthesis has thought for 62,914 tokens in one request.
- **Priority synthesis parts are full size on Argon** (40,000 characters, as on Flash). They had been halved only because of the lower cap, so a large Knowledge Base now takes about half as many Argon requests.
- The per-model cap (`geminiOutputCap`) stays, so a model with a lower limit is a one-number change. The thinking-level rules are unchanged.

### Verification

- **1 new assertion (3,764 total).** An Argon request asking for more than 65,536 is still clamped to 65,536.
- **Updated assertions:**
  - Argon's ceiling, request body and truncation message name 65,536, and the source pins `ARGON_OUTPUT_CAP=65536`;
  - Priority parts are 40,000 characters on Argon;
  - the measurement tools' cap follows the app;
  - version literals read 18.2.
- **Prompt bytes.** The eleven frozen prompt hashes and `prompt-baseline.json` are unchanged.
- **SRI.** The eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- **Not measured.** No Argon run has hit the new ceiling yet, and Argon quality on these tasks is still unmeasured against Flash.

See the [release verification record](docs/reviews/v18.2-release.md).

## [18.1] — 2026-10-13

The user compared a test-taking strategy handout (ABCs, Maslow, safety, acute/unstable before chronic/stable, the Clinical Judgment Measurement Model) with the suite. Two gaps came out of that:
- **"Tier 1" meant different things in different tabs.** The Knowledge Base tier, which the Anki and Case tabs use, says how important a fact is for the exam. The NCLEX Generator re-tiered every concept by its own rules. The Priority Analyzer ranks by clinical urgency, which is a deliberately separate view.
- **The handout's priority frameworks lived only in the Priority Analyzer.** The two tabs that write practice questions were never told to use them when choosing the answer to a "what does the nurse do first" question.

### Changed

- **One exam tier.**
  - The NCLEX Generator now copies each fact's Knowledge Base tier to its concept and to the question's Tags line instead of re-tiering it. Worksheet tiers, and the `Tier::N` tags NCLEX to Anki makes from them, now match the KB, Anki and Case tabs.
  - The batch tier mix is a target among the supplied tiers, never a reason to change one.
  - Outcome and point matches still go first in selection and keep their KB tier.
- **One priority order.**
  - **Shared rules.** A new `PRIORITY_ORDER_RULES` block restates the Priority Analyzer's rules R1–R8 (ABC, crisis, psych-safety, critical lab, unstable, safety/scope, Maslow, nursing process) and its tiebreakers.
  - **Where it goes.** The NCLEX Generator gets it after the batch block, and the case prompt after the shared question rules.
  - **Grounding.** It is used to choose the key of a "what comes first" question. The key must still trace to supplied facts, and a priority a fact states itself wins. If the order can't single out one option, the item is not written as a priority question.
  - **Naming the rule.** The rule that decided the key is named in words (for example "ABCs: airway before circulation"): on the Strategy line of a worksheet item, or at the end of the correct option's rationale in a case.
  - **Not sent to** the case repair prompt or the item audit; the audit stays blind to grounding.
- **Priority tiebreakers** add emergent > urgent > nonurgent, the one handout priority order the cascade did not name.

### Fixed

- **Case Studies Tier 3 button.** It said "Tier 3 distractors" while its own help text says distractors come from any tier, not from Tier 3. It now reads "Tier 3 background".
- **README Priority section.** It described filters ("Filter by Strategy", search, "Show All") and a "time-critical interventions" rule that the tab does not have, and said to feed it your content (it reads the Knowledge Base).

### Verification

- **10 new assertions (3,763 total), all in `tools/v18-1-alignment-tests.js`.**
  - Both rule lists are parsed from the live prompts and must name the same eight rules in the same order. The tiebreakers must equal Priority's B2 line.
  - Each mutation was caught: swapping two shared rules, renaming Priority's R8, dropping "emergent" from B2, removing the block from either prompt, removing the adapter's tier line, and restoring the old button label.
- **Updated assertions:**
  - the grounding adapter is 9 lines, not 8;
  - one case-builder test passes the new constant;
  - version literals read 18.1.
- **Prompt documentation.** `PRIORITY_ORDER_RULES` joins the documented prompt list, so `Prompts.md` must carry its bytes; 15 constants are now documented.
- **Prompt bytes.** The eleven frozen prompt hashes and `prompt-baseline.json` are unchanged.
- **Browser check** on the synthetic real-App fixture with mocked generation:
  - the Case Studies button reads "Tier 3 background";
  - the live case prompt carries the block between the shared rules and the JSON shape;
  - an actual NCLEX Generator request carried the adapter's tier line and the block right after the batch block.
- **SRI.** All eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- **Not measured.** No live Gemini request was made, so whether models follow the KB tier and name the deciding rule is unmeasured.

## [18.0] — 2026-10-13

Steps 6–10 of the [v17.14 production review](docs/reviews/production-review-2026-10-13.md) plan (the work prepared as v17.16, released as v18.0):
- correct output that failed validation, which also skips the batch's item audit, and Priority text that was lost or merged away (M9, L31, M4, M5, M6, M21, M22);
- content the NCLEX to Anki converter and plain-text exports lost or misread (M23–M28, M33);
- gates and tests that could pass a broken app or let course content be committed (step 8: M29–M32, L45);
- start-up time, typing lag and freezes on degenerate model output (step 9: M1, M12, M18, L17, L27, L40);
- the remaining Low findings (step 10: L1–L16, L18–L29, L32–L44, and dead code).

### Fixed

- **"Why B is incorrect" (M9).** The prompt asks for "Why B is wrong", but a model that wrote "incorrect" had those lines folded into the previous rationale. The batch failed with "option B has no Why line", and its item audit was skipped. "incorrect" now reads as "wrong" in the worksheet parser, the numbered-choice relabeller and the shuffle. Such items also shuffle now.
- **Oxford-comma SATA keys (L31).** "ANSWER: A, C, and E" (or "A, C, & E") parsed as no answer and failed the batch. It now reads as A, C and E everywhere the key is read.
- **Case notation that failed good cases.**
  - **Clock times (M4).** "At 1400 hours" / "0800 hrs" are clock times. Elapsed time in the narrative ("2 hours later") is still checked, as since v17.1, and the case prompt now says so: write it in words or put it in the data. It also lists cm, mm, kg and lb.
  - **Pain scores and intervals (M5).**
    - A pain score such as 8/10 is supported when a cited fact states the same fraction.
    - An instantiated N/10 is supported when a cited fact gives a 0–10 scale.
    - "q4h" in a source supports "every 4 hours", and a written "q4h" is checked the same way.
    - No number is taken out of a fraction, so other fractions are still errors.
  - **Thousands separators (M6).** A calculation such as "25,000 units divided by 250 mL = 100 units/mL", or a bare answer "7,000", is now verified.
- **Priority synthesis.**
  - **Retries (M21).** A retry's empty reset no longer erases text already streamed, so a run whose retries all failed keeps its partial guide. A run that never streamed text shows the error view again instead of an empty results page.
  - **Merging parts (M22).** Duplicates were dropped line by line, so a sub-line such as "Notify the provider" repeated under two items survived once. Only a whole item repeated word for word is dropped now.
- **NCLEX to Anki (step 7).**
  - **Page-edge lines (M23).** A PDF line at a page edge that started with "88/50 mm Hg…", "8/10…", "1/2 tablet…" or "5 of 6…" was dropped as a browser page counter, taking vital signs or the question sentence with it. A counter must now stand alone or be followed by a date.
  - **Decimal answers (M24).** An answer such as "1.5 mL" was read as choice 1, and a calculation item with a numbered lab list showed a ✓ against a lab line. A decimal point no longer separates a label, and a Calculation answer is never matched to a choice.
  - **"sources:" in prose (M25).** A Why line containing "sources:" ("good sources: bananas…") lost everything after it. Only a concept citation ("Source: C3") is stripped now.
  - **Split choices (M26).** In a PDF, a choice ending "…vitamin D." or "…hepatitis B." was cut at its own letter, giving a truncated key and a GUID that differed from the .md import. The split now prefers a mark that follows sentence punctuation.
  - **Ordering digit lists (M27).** An ordering answer written only as numbers ("2, 4, 3, 1") is marked for review, since it can mean step numbers or positions.
  - **Count mismatches (M28).** When a PDF's question and answer counts disagree, questions are numbered in order and each answer follows the question that printed its number. Before, the first gap folded every later question into one card. Every card is still marked for review, and an answer with no question is named.
- **Repository gates (step 8).** No application behaviour changes.
  - **Boot check (M29).** `node verify-repo.js` has V8 compile the transformed app and the two head scripts, and evaluates the app's top level against inert stubs. An invalid regex body (`/[z-a]/`) or a constant read before its declaration used to pass every gate and then fail to start in the browser. Both now fail the verifier.
  - **Harness failures (L45).** A test module that throws now fails the harness (it used to exit 0 under `--unhandled-rejections=warn`). An assertion passes only on a real `true`.
  - **Committable exports (M31).** `.gitignore` covered older export names but not the current ones: `nclex_questions.*`, `*_anki*.txt` (NCLEX to Anki, Anki tiers), `nclex_images_anki_transcripts*.json`, `latte_anki_import*.txt`, `anki-source-*.json`, KB recovery `.txt` copies and `LATTE-Case-Study*.txt`. These carry course or publisher content and could reach the public repository through `git add -A`. A harness assertion now checks every download name the app writes against `.gitignore`.
  - **Golden GUIDs (M32).** Worksheet, Extractor and non-ASCII GUIDs are pinned to their recorded values, so a parser change cannot silently turn re-imports into duplicate notes.
  - **Truncation split (M30).** The v17.13 KB truncation split is tested through the shipped build handler: a truncated chunk is split and both halves are published, and an unsplittable one publishes nothing and is reported failed.
- **Speed (step 9).**
  - **Start-up (M1).** The app script had no `data-presets`, so @babel/standalone also ran preset-env and compiled the whole app to ES5 on every load. It now asks for the react preset only: in Node the compile drops from about 10 s to 1.6 s, and the browser runs the same modern code the verifier tests (the verifier now compiles with the page's exact options).
  - **Freezes on degenerate output (M12, L17, L40).** Three scans backtracked on long whitespace or range runs: the worksheet key split (8,000 spaces: 82 s), the Extractor's question numbering (100k blank characters: 14 s) and the case number parser (a 64k-character field of ranges: 4–7 s). Each now takes milliseconds, with the same results on 120,000 random inputs.
  - **Anki typing (M18).** Every edit re-linted the whole deck about seven times and rebuilt every note's duplicate-review rows. Both are now cached per note and re-checked against the fields they read, so an edit costs one lint. A 1,000-note deck goes from 67 to 33 ms per edit in Node, 2,000 notes from 136 to 62 ms.
  - **NCLEX to Anki (M18, L27).** The preview sanitized up to 80 cards on every render, including each keystroke in the deck and tag fields; it now sanitizes once per list. A PDF export read every page's text twice; once now.
- **Low findings (step 10).**
  - **Transport and Settings.**
    - **PPTX (L1).** A deck whose relationships use absolute part paths ("/ppt/slides/slide1.xml") lost slides and speaker notes; they resolve from the package root now.
    - **Thinking level (L2).** A call with no level was sent as "low", bypassing the Argon no-level refusal. No level is sent unless given; every current caller passes one.
    - **Mid-stream errors (L3).** A `{"error":…}` chunk inside a stream was treated as an incomplete reply and retried blindly. It now keeps its status: a 429 waits for its RetryInfo delay and halts batch runs, a permanent error is not retried.
    - **Settings badge and copy (L4).** NCLEX to Anki's badge names the Flash model with "level set in tab"; the drawer says seven tools.
    - **Model IDs (L5).** A typed ID is trimmed and checked against `MODEL_ID_RE` before it is used or saved. An invalid one stays in the field, marked invalid, and the previous model keeps running. The request URL encodes the ID.
    - **Number fields (L16).** Twelve fields clamped on every keystroke, so typing "12" into a field with a minimum of 5 became 5. `NumberInput` shows the digits while you type and clamps when you leave the field.
    - **CSP (L44).** `style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com` added. Print previews underline links on screen and keep them plain in print.
  - **Knowledge Base and cards.**
    - **Card transcripts (L6).** A null or non-text `numerics` entry or `title` crashed the KB tool; the transcript is now refused as malformed.
    - **Soft hyphens (L7).** A soft hyphen at a line end is joined before quote matching. Ordinary text normalizes exactly as before (3,000+ random inputs).
    - **Alias merging (L8).** Merging conditions depended on chunk order; the matched name is recorded as an alias, so both orders give one condition.
    - **Split labels (L9).** A chunk split twice is labelled from its own label ("page 3 (first half) (second half)").
    - **Card blocker (L10).** "Numbers changed" was shown when a comparison merely failed; changed numbers, changed bullets and comparison problems are reported separately. What blocks a card is unchanged.
    - **Chunk count (L11).** The "Chunks" stat counted recovered parts twice.
    - **Lanes (L12).** A halting failure in one lane now aborts the other lane's request in flight, which spent quota on a build that could no longer be saved. The unreachable truncated-audit branch is removed.
    - **"5mg" (L13).** The critical-fact check missed a number written against its unit.
  - **Anki and Priority.**
    - **Audit receipts (L14).** Allowed context references of an out-of-tier, manually excluded or invalid-note target were judged by the hidden-coverage rules, so valid receipts stayed unresolved and groups were retried. The rules now judge hidden references only.
    - **Tier headings (L15).** A bold ("## **TIER 2**", "**Tier 2**") or other-emoji tier heading put Tier 2 inside Tier 1. Plain headings match exactly as before (300k random lines).
  - **NCLEX Extractor.**
    - **Window merge (L18).** A longer unanswered copy of a question no longer replaces the answered one.
    - **Collision count (L19).** Printed question numbers no longer count every pair as a numbering collision.
    - **"101.3 F." (L20).** An inline temperature ending in a capital letter no longer breaks the choice list, inside a choice or at its end.
    - **Choice repair (L21).** Choices are restored only when the item's stem matches the page's, not on the model's question number alone.
    - **Lifecycle (L22).** The Extractor and NCLEX to Anki abort their run when the tool unmounts; the Extractor's remove button is disabled while running.
    - **Non-array replies (L23).** A JSON reply that is not a list counts as a failed chunk or batch, not a success.
    - **Printed choices (L24).** Lettered choices printed as one paragraph; the Extractor .md and printed cases now end each choice line with a hard break. The case audit text is unchanged.
  - **NCLEX to Anki.**
    - **Carriage returns (L25).** A bare `\r` in an image transcript split Anki rows.
    - **U+FEFF (L26).** JavaScript trimmed U+FEFF where Python's `strip()` keeps it, so such text got a different GUID from the Python scripts. It now matches them; other GUIDs are unchanged.
    - **Screenshot order (L28).** macOS 12-hour screenshot names sort by time (12 AM first, PM after AM). This differs from img2anki.py's plain natural sort; GUIDs do not depend on order.
    - **Repeated key numbers (L29).** A question whose number the key repeats more often than questions wait for it is marked NeedsReview. A restarted chapter still only warns.
  - **Worksheets and cases.**
    - **DISTRIBUTION (L32).** A "Distribution:" line in the text is no longer read as the batch's DISTRIBUTION line.
    - **Short batches (L33).** A short last batch is allocated target facts for its own size.
    - **Cancel (L34).** Both generators log "Cancelled."; a cancelled run no longer looks complete.
    - **Arrows in ordering steps (L35).** An ordering entry whose step text contains an arrow keeps its valid digit answer.
    - **Audit glyph (L37).** A skipped or unresolved case audit shows ⚑, not ✓, and an early return no longer leaves the audit "running".
    - **Repairs after quota (L39).** Case repairs are skipped when the audit stopped for quota.
    - **Key redaction (L41).** Case and worksheet audit error details remove the API key, as Anki's do.
    - **Calculation facts (L42).** The Calculation top-up adds up to four unselected numeric facts (it added none).
    - **Negated comparators (L43).** "no less than 90%" reads as at least 90; "no greater than" and "not more than" as at most.
  - **Dead code removed.** `ngParseFactIds`, `ITEM_AUDIT_STATUS`, the unreachable truncation branches in `nclexCallGemini` and `runImages`, the KB truncated-audit branch and a duplicated comment block.
  - **Not changed.**
    - L30 (cosmetic; the review proposes no fix).
    - L38 (a numeric `correctAnswers` scalar still discards the case: owner call).
    - `ankiChunkText`'s unreachable page path (its bytes are pinned).
    - `n2aConvertSources`/`x2aConvertSources` (tests use them to exercise converters directly).
- **Plain-text exports (step 7, M33).** Any two asterisks on a line were taken as emphasis, so "2 mg/kg * 70 kg * 2 doses" lost its operators in .txt exports and in the Anki cards built from them. Fenced text was deleted too. Both are kept now; real emphasis is still removed.

### Verification

- 111 new assertions (3,753 total; 83 for step 10). Steps 6, 7, 9 and 10 assertions fail on the bytes before their step, except step 9's two cache checks, which guard that an in-place edit is still seen; step 8's 5 pin existing behaviour (GUIDs, truncation split, ignored export names). The export-name check fails against the previous `.gitignore`.
- Covered by the new assertions:
  - worksheet "incorrect" lines and Oxford-comma keys;
  - case clock times, pain scores, q4h and thousands separators;
  - Priority retries and merge;
  - step 7's page-edge lines, decimal answers, "sources:" prose, split choices, ordering digit lists, count mismatches and .txt operators;
  - step 8's export names, golden GUIDs and truncation split;
  - step 9's preset attribute, the three degenerate inputs (each bounded at 1 s), the single PDF text read and the Anki caches;
  - step 10's findings, one test module per area (`tools/v18-0-low-*-tests.js`).
- The caches were compared with the uncached code on 18,000 random deck states with in-place edits: no differences.
- The new boot check was tested on two broken copies (an invalid regex, a read-before-declaration); both now fail the verifier with the exact error. A copy with a broken test anchor, run under `--unhandled-rejections=warn`, now exits 1.
- The v17.12 assertion that kept "Why B is incorrect" items unshuffled was changed deliberately: those lines are rationales now.
- Prompts.md carries the case prompt builder's new wording.
- Frozen prompts, model profiles and CDN pins are unchanged. No live Gemini request was made.

## [17.15] — 2026-10-13

Steps 1–5 of the [v17.14 production review](docs/reviews/production-review-2026-10-13.md) plan. These cover answer keys and rationales that the NCLEX Generator and case shuffles could leave pointing at the wrong choice (findings C1, H3, M8, M10, M11), questions that the converters and the NCLEX Extractor could merge, lose or mis-key (H1, H2, H4, H5, H9), study content shown as checked or correct when it was not (H6, H7, H8, H10, H11), and work lost or quota spent after a failure (M3, M7, M14, M15, M17).

### Fixed

- **Answer keys after the shuffle.** A "part 4" written anywhere before the real PART 4 heading started PART 4 early, so it also held PART 3. The v17.12 shuffle then rewrote the choices but could not find the old answer key to replace, and every shuffled item kept its old ANSWER and Why lines. Triggers include PART 2 restating the batch rule the app sends ("PART 3 and PART 4 must each contain exactly N numbered entries"), the prompt's own phrase 'Part 4 "Why" lines', and a source file named "…Part 4.pdf".
  - Section headings now count only at the start of a line, after any Markdown or rule characters, and a "PART 3 and PART 4" list is not a heading. A response with no line-start headings is read as before.
  - PART 3 and PART 4 are replaced together, by position (`ngSpliceParts`). When they overlap or one is missing, nothing is replaced: the shuffle keeps every item in its written order, and choice relabelling leaves the batch as written.
- **Repairs.** A repaired item was spliced the same way (since v15.8), so its new stem and choices could sit over the old answer key. A repair on overlapping sections is now refused and the worksheet is left as it was.
- **One letter-reference check for both shuffles** (`itemRefersByLetter`). Unless it is clearly something else, a capital letter that matches a choice label is now treated as a reference to that choice, so the item keeps its written order and the log says why. "Clearly something else" means:
  - a sentence-opening article "A";
  - a letter after a clinical noun ("vitamin D", "hepatitis B and C", "group A");
  - a temperature ("38.5 °C", "101 F");
  - "D-dimer", "C. difficile", "A&O".
  - **Worksheet.** "All of the above", "None of the above", "All of these" and "Both of the above" no longer move: shuffling them made the keyed "All of the above" leave a true finding below it. Some 18 phrasings the v17.12 check missed now also keep the order, among them "(see C)", "instead of C", "less urgent than A", "Options B through D", "choice c", "A is the priority", "B is wrong because…" and "the previous option".
  - **Cases.** The v17.1 check kept many case items in the model's order because of "A client…", "vitamin D", "38.5 °C", "below 60/min" or "vitamin K."; those items are now shuffled. A shuffled SATA key is listed in letter order.
- **Ordering answers (step 3, H2).** v17.8's rewrite read step lines that list each presented step's rank ("2. Alpha / 3. Beta / 1. Gamma", "Step 2: Alpha") as the order itself. It did the same with lines that only repeat the presented order, and printed a wrong sequence that then passed validation. Those entries are now left as written, with their validation errors.
- **NCLEX to Anki, Generator .md, .txt and Copy input (step 3, H1).** A question number counted only at the first question's indentation. The Generator's own export mixes indentations: the prompt indents questions "  1.", each batch's first question is trimmed flush-left, and repaired items are written back indented. So a real two-batch worksheet became one card holding all ten questions, not marked for review. A numbered line after a blank line now also starts a question. If the export's stated "N questions" disagrees with what was found, every card is marked NeedsReview.
- **NCLEX to Anki, question images (step 3, H9).** A continuation at the top of an image was merged into the last question read. An answer page's explanation that ran onto the next page therefore landed on another question's card. It now joins whatever the previous image ended with, whether that was an answer-key entry or a question. Joining a question that was not marked cut off is kept but marked for review.
- **NCLEX Extractor (step 3, H4, H5).**
  - In books that number choices 1–4, question 5 was swallowed into question 4's choices and the run still said Complete. A choice run now stops before the question number the sequence expects next.
  - A repeated question number threw its text away: a second chapter whose numbering restarts, or a wrapped line starting "7.". The text is now kept with the question before it, the repeat is logged, and the run summary reads Incomplete.
- **Study view headings (step 4, H6).** The extraction prompt allows treatment subtypes acute, discharge or none. Every Treatments fact that was not "independent" printed under **Dependent / Collaborative Orders**. Look findings that were neither early nor late followed the LATE bullets and rendered as part of that list. Both now have their own heading (**Other Treatments**, **Other Findings**) in the Study view and its .md and PDF exports.
- **Case validation (step 4, H7, H8).** Both are warnings, not errors.
  - A value written only into the keyed option ("Potassium chloride 40 mEq/L over 4 hours") was never compared with any fact. It is now checked against its rationale's cited facts. Distractors stay exempt.
  - A datum value whose unit the checker does not read (pH 7.21, INR 4.8, "39.4°C (102.9°F)", ng/mL, cell counts) passed as grounded. It is now marked as not compared.
- **Decimal doses in source quotes (step 4, H10).** Matching ignores punctuation, so "0.5" reads as "0 5", and a quote that dropped the leading "0." ("5 mg PO daily" in "Digoxin 0.5 mg PO daily") was located. The omission audit then admitted the fact as source-supported. A quote that starts or ends at a decimal point is now a partial number, like "60" inside "600". Exact decimals, "1,5" for "1.5", and PDF-spaced decimals still match.
- **Knowledge Base saves that would not reload (step 4, H11).** One fact filed under "Treatment", a non-text subtype, or a condition named only in non-Latin script saved normally and then put the next reload into recovery mode. Such a fact is now left out of the build and named in the log and the build warnings. A condition with no usable slug gets the id "condition".
- **Anki: Generate keeps the current deck (step 5, M17).** Before, the deck, its Text/Extra/tag edits, Keep choices, review decisions and source-check report were cleared before anything was generated, so a failed or cancelled run (quota, bad key, network) left the tool empty. They now stay until the new deck is complete.
- **Stopping on quota or key failures (step 5, M3).**
  - **Card transcription.** It now follows the v17.4 halting rule. Before, it sent one doomed request per remaining card and run, and marked earlier good cards as blocked. Now it publishes the current card and stops.
  - **Omission audit.** After a quota, provider-wait or key failure it is not sent for the remaining chunks, and the build warnings say so. Those chunks' facts are still extracted and kept.
- **NCLEX Extractor answer provenance (step 5, M14, M15).**
  - **Model-written answers.** When split mode found no answer for a question on the answer pages, the model wrote one, and it was shown as the book's. Such answers are now marked on the card, in the .md/.txt/PDF/Copy exports (inside the rationale, so NCLEX to Anki still reads the answer), and in the run summary, which reads Incomplete.
  - **Overlapping copies.** A question extracted twice from overlapping chunks now takes its answer and rationale from the later copy when the first lacked them.
  - **Missing fields.** Exports print "(not extracted)" instead of "undefined".
- **Case "Export invalid response" (step 5, M7).** It ran the raw model output through the Markdown-to-text converter, which broke the JSON it exists to preserve. It is now saved unchanged.
- **Misnumbered worksheet batches are not shuffled.** When a batch's question numbers or ANSWER numbers do not run 1, 2, 3…, each answer entry would have been permuted by the wrong question, and NCLEX to Anki could no longer realign it. Such a batch keeps its order, and the log says so.

### Verification

- 47 new assertions (3,642 total). In `tools/worksheet-remediation-tests.js`:
  - three stray-"part 4" layouts, each checking that every shuffled key and rationale follows its choice and the batch validates;
  - Markdown-styled headings;
  - an overlapping layout that keeps every item's order;
  - choice relabelling refused on overlap;
  - a repair after a restated rule, and a refused repair on overlap;
  - no remaining one-after-the-other PART 3/PART 4 splice;
  - "All/None/Both of the above" and "All of these" kept;
  - the 18 missed phrasings kept;
  - ten clinical-letter phrasings still shuffled;
  - a misnumbered batch left unshuffled;
  - both shuffles on the one shared check;
  - ranked and presented-order ordering answers left as written.

  In `tools/case-remediation-tests.js`:
  - ordinary clinical prose no longer blocks the case shuffle;
  - letter references still keep the order;
  - SATA keys are listed in letter order.

  In `tools/nclex-to-anki-tests.js`:
  - a two-batch Generator worksheet in the prompt's layout gives ten cards;
  - a count mismatch marks every card;
  - an answer-page continuation stays with its answer;
  - a join onto a question not marked cut off is flagged.

  In `latte-tests.js`:
  - Davis sections with 3–5 numbered choices keep every question;
  - a restarted chapter is kept and reported;
  - a wrapped number keeps its text;
  - a run needing review reads Incomplete;
  - Study view headings;
  - dropped-decimal quotes rejected while exact, comma and spaced decimals still match;
  - marks that keep positions;
  - matching build and restore category lists;
  - a build that leaves out unrestorable facts and restores;
  - the build log names them;
  - NCLEX duplicates fill missing answers;
  - model-written answers are marked and "undefined" is never printed;
  - split mode marks unmatched answers;
  - Generate keeps the deck until success;
  - the raw invalid-case export.

  In `tools/production-correctness-tests.js`: a card quota stop.

  In `tools/anki-integrity-source-regression.js`: an audit quota stop through the shipped build handler.

  In `tools/case-remediation-tests.js` (step 4):
  - keyed-option values are warned about;
  - distractors stay exempt;
  - unreadable-unit data is disclosed;
  - no warning for compared values or ages.
- Changed assertions:
  - three source pins now carry the decimal marks;
  - "kbNormForMatch is untouched" is now a behavioural check that its default output equals the old function's;
  - the card-transcription harness injects the shared halting rule;
  - R07 now checks that the factless guard precedes the only deck replacement;
  - the source-replacement race now checks that the earlier deck is kept unchanged rather than cleared.
- Changed fixture: the worksheet shuffle fixture's placeholder rationales read "reason a." instead of "reason A.", because a bare capital label is now treated as a reference.
- All eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- Prompts, model profiles and warning tiers are unchanged. No live Gemini request was made.

## [17.14] — 2026-10-13

With Argon in place (v17.13) and a paid key, the user asked for Argon as the shipped default for the three profile rows where deeper reasoning pays off and the output stays well inside Argon's 32,768-token ceiling.

### Changed

- **Auto profile defaults.**
  - Priority · synthesis is now **Argon / Medium**. The rule cascade is real reasoning, and its parts are already half size on Argon. Medium leaves room: the v17.7 run thought for 62,914 tokens.
  - Case studies is now **Argon / High**: one request per case, with output bounded at 5 stages × 4 questions.
  - Item quality · audit is now **Argon / High**. Flash had been a free-tier cost decision (v15.7), and the only measured audit configuration was 3.1 Pro / High.
- **Unchanged rows.** Knowledge extraction and audit, card OCR, the Priority harvest, Anki and both NCLEX rows stay on Flash with their levels.
- **Saved profiles are kept.** As in v16.2, a browser keeps the rows it already saved; **Reset to recommended** adopts the new ones. With the audit on Argon, every generated question is checked by the slower, more expensive model. On a free-tier key, set that row back to Flash.

### Verification

- 2 new assertions (3,595 total): the exact shipped profile table, and saved Flash rows surviving the new recommendation.
- Updated assertions:
  - the item-audit default and its documented reason;
  - Anki's "other defaults" table;
  - the NEIA `--app-profile` resolution, which now gives Argon / High;
  - a Pro-migration test moved to a row that still defaults to Flash, so it can't pass by accident.
- A browser check reset an all-Flash v17.13 profile table to exactly the new table. With the Cases tab open, the drawer badge read `gemini-4-argon · high`.
- All eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- Prompts, warning tiers and the transport are unchanged. No live Gemini request was made.

## [17.13] — 2026-10-13

The user asked to turn Pro mode into Argon mode. A bare model-ID swap would break or quietly change three things: Argon refuses the 65,536-token ceiling every request asked for, rejects a thinking budget or MINIMAL level, and drops to medium thinking when no level is sent.

### Changed

- **Argon replaces Pro.** The second model slot defaults to `gemini-4-argon` at high thinking. Every Pro label is now Argon: the manual toggle, the Thinking Level label, the per-tool Flash/Argon buttons, the Argon model field, the Anki source checker and the badge dot.
- **Saved settings carry over.** A saved Pro thinking level becomes the Argon level, and a per-tool row saved as Pro becomes Argon. A saved Pro model ID is not carried into the Argon slot.
- **Per-model output ceiling.** `geminiRequest` sets the ceiling from the model ID: 32,768 for any ID containing "argon", 65,536 otherwise. No call site sets its own. The truncation banner and log lines show the real ceiling.
- **Thinking settings checked before sending.** A `thinkingBudget`, a level outside low/medium/high, or an Argon request without a level is refused before sending, as the same HTTP 400 the API would return, so a batch stops at once.
- **Truncated JSON is a failure.** A JSON request that stops at the ceiling throws a fatal truncated error with the partial text, never retried and never stopping the batch on its own. Knowledge Base extraction still splits and requeues the chunk, and a truncated audit reply is kept as that chunk's evidence. A truncated case still shows its partial text in the invalid-response panel. Plain-text answers keep the partial return and warning.
- **Priority synthesis parts on Argon.** Parts scale with the synthesis model's ceiling: 40,000 characters on Flash, 20,000 on Argon.
- **Measurement tools.** `neia-retest.js` defaults to `gemini-4-argon` at high; reports before v17.13 were measured on 3.1 Pro and are not directly comparable. Both tools use the same per-model ceiling, NEIA refuses `--level minimal` on Argon, and `--app-profile` resolves Argon rows.

### Verification

- 23 new assertions (3,593 total):
  - the transport: Argon and Flash ceilings, an unmutated caller body, truncated JSON, refused thinking settings, a refusal that halts a batch, and the call-site contract;
  - settings and profile migration from Pro;
  - the Argon UI labels;
  - Priority part sizing;
  - the measurement tools.
- A browser check on saved Pro settings showed the migration, the new drawer labels, and a fresh default of Argon at high.
- All eight SRI-pinned scripts and both PDF worker copies were re-hashed and match.
- Prompts and warning tiers are unchanged. No live Gemini request was made.

## [17.12] — 2026-10-09

The user noticed that nearly every NCLEX Generator answer was A. The worksheet kept each choice where the model wrote it; the frozen prompt forbids rank cues but sets no position.

### Changed

- **Shuffled worksheet choices.** `ngShuffleWorksheetOptions` shuffles each lettered MCQ and SATA item's choices once (Fisher–Yates), after the v17.7 relabelling and v17.8 ordering fixes and before the batch is split, checked, audited or exported. The ANSWER labels and each "Why X is" line follow their choice; Why lines print correct first, then by letter, and SATA keys in letter order. A wrapped choice moves with its continuation lines, and a singular "option C" is relabelled with the choice it names. This is the case generator's v17.1 rule applied to the worksheet: no position quota and no new error tier.
- **Items kept as written.** Wording that names a choice by letter or position any other way ("A and C", "(B)", "Like B,", "the answer is B", "the latter", "first option"), a source quotation that names an option, or a layout that cannot be rearranged safely keeps the item's order, and the log names it. An article "A", "hepatitis B", "vitamin D" and "D-dimer" are not choice references. Ordering and Calculation items, PARTs 1-2 and the DISTRIBUTION line are unchanged. A repaired item keeps the labels the repair returned.

### Verification

- 15 assertions in `tools/worksheet-remediation-tests.js`: content-level answer and rationale mapping, unchanged validation results, Why and SATA key order, untouched ordering items and working parts, an even key spread over 400 seeded runs, wrapped choices, relabelled "option C", kept items for each letter and position pattern and for a quoted option, benign letters, rejection of an out-of-range random value, and the generator's call order.
- Prompts, model profiles, warning tiers and CDN pins are unchanged. The build environment's network policy denied the CDN hosts, so the SRI pins were re-hashed before publishing (2026-10-13): all eight script pins and both PDF worker copies match.

## [17.11] — 2026-10-09

Two real Generator worksheet PDFs (154 and 62 questions) converted to 66 cards with 196 warnings under v17.10. They now give 153 and 62 cards; the one missing question has no answer in its worksheet.

### Changed

- **One export option.** The worksheet converter and the Extractor converter are one "NCLEX export → Anki" option beside the image option. `n2aExportKind` routes each file by its layout (the Extractor's .md bold numbers or .txt ANSWER KEY rules go to extract2anki's converter, the rest to nclex2anki's), and `n2aConvertExports` writes one file; each kind keeps its own card IDs.

### Fixed

- PDF reading, from the two real files:
  - The line pitch is measured on body-size lines only; a 9pt note had lowered it, so every wrapped line became its own paragraph.
  - Choices printed as a paragraph of their own are split by following A, B, C… in sequence, so "by 2." inside a choice is text.
  - A browser footer printed at the page's left edge in body-size type is recognised at the page edges (date and time, "N of M", file or web address, print-title slug) and dropped before the margin is measured. Three-digit list numbers no longer define the margin.
  - Text before the first question (the FAILED VALIDATION stamp) is kept, so the stamp still marks every card.
- Pre-v17.7 PDFs printed numbered choices and steps as extra list numbers, so printed question and answer numbers drift apart. `n2aPdfToWorksheetText` now numbers questions (a numbered paragraph that asks, has choices or a blank, or is followed by them) and labelled answer entries in order and pairs them in order. A numbered list item between questions becomes that question's numbered choices; one inside an answer becomes its numbered steps. When the counts disagree, printed numbers are used and every card is marked NeedsReview.
- The worksheet converter, for .md, .txt and PDF alike:
  - Ordering answers labelled "CORRECT SEQUENCE:", "SEQUENCE:" or "ORDER:" (capitals) start an entry; they used to fold every later answer into the one before.
  - A skipped answer number no longer hides every answer after it. An entry printed twice uses the copy whose rationale lines fit the question's choices (never a "not parsed" copy) and is marked NeedsReview.
  - A "[not parsed — see Raw view]" placeholder is reported and skipped instead of becoming a broken card.
  - The question's choices are scanned with extract2anki's mark scan, which does not consume the whitespace before the next choice. The original lost choice C whenever choice B ended in "2." or "B.".
- **Misnumbered answer keys.** `n2aKeyFit` measures how well an entry's "Why X is" lines match choice X. A Generator numbering slip (a "not parsed" placeholder, the next answers one number late, then a number printed twice) is moved back one place by `n2aRealignKey` only when some entry fits the question before it and none fits its own question better; those cards are marked NeedsReview. An answer whose rationales describe a neighbouring question's choices is named in the warnings and marked NeedsReview.

### Added

- 14 assertions in `tools/nclex-to-anki-tests.js`. Among them is a synthetic worksheet printed the pre-v17.7 way, numbered choices and steps included, which gives the same cards as its correctly numbered source.

## [17.10] — 2026-10-09

### Added

- **NCLEX to Anki reads PDFs.** The worksheet converter and the Extractor converter accept the PDF exports from the NCLEX Generator and NCLEX Extractor. Those PDFs are browser prints of rendered Markdown, so their text keeps no line structure: choices and "Why X is" lines run together and wrap, and the browser may add a date/title header and a URL/page footer. `n2aPdfPageLines` reads each page's pdf.js text items through the shared `pdfWalkPages`; `n2aPdfBlocks` rebuilds paragraphs, list items and headings from indents, line pitch and paragraph gaps, drops the browser header and footer, and joins a paragraph split by a page break. `n2aPdfToWorksheetText` rebuilds a Generator worksheet (ANSWER lines, Why/Strategy/Tags lines, ordering steps, calculation blanks and worked math) and `x2aPdfToExportText` rebuilds the Extractor's .txt layout, where question numbers are the only numbered paragraphs at the left margin. The converters themselves are unchanged. A question count that disagrees with the PDF's own count, a PDF with no text layer, and a Generator PDF given to the Extractor option are reported.
- 16 assertions in `tools/nclex-to-anki-tests.js` with a geometry fixture (`tools/fixtures/nclex-to-anki-pdf.json`) read from synthetic exports printed by headless Chrome from the suite's own print document. Each PDF must give the same cards as its .md source.

## [17.9] — 2026-10-09

### Added

- **NCLEX to Anki** tab (07, Practice). The three stand-alone converters nclex2anki.py, img2anki.py and extract2anki.py are ported into the suite as one tab with three options: Generator/Extractor exports (.md/.txt), question images read by Gemini (with optional AI answers), and Extractor exports or Copy output. Card HTML, tags, NeedsReview checks, the Anki file header and the GUIDs match the scripts, so files from the suite and the scripts update the same notes. Image runs use the shared `callGemini` transport and `geminiHaltsBatch` stop rule; transcripts are cached for the session under the script's key and can be saved and reloaded, including the script's `_transcripts.json`. Card previews are sanitized with DOMPurify.
- `I2A_TRANSCRIBE_PROMPT` and `I2A_ANSWER_PROMPT`, copied verbatim from img2anki.py. They are not frozen; bump `I2A_PROMPT_VERSION` after an edit so cached transcripts are redone. Both are in the generated Prompts.md appendix.
- 39 assertions in `tools/nclex-to-anki-tests.js`: SHA-1 and GUID parity with the scripts, worksheet and Extractor parsing, NeedsReview flags, cross-image assembly, the cache, AI-answer labelling and quota stops.

### Changed

- Four source-shape assertions that count one use per tool now expect seven tools: Workbench, EmptyState, `useCappedLog` and `callGemini` call sites (13 → 14). No existing tool, prompt byte, model profile, warning tier or CDN pin changed.

## [17.8] — 2026-09-30

### Fixed

- NCLEX Generator ordering answers. NCLEX_GEN_PROMPT asks ordering items for "the correct sequence and one line per step" without a format, and the model writes it many ways. In a real 70-question run, 6 of 7 ordering answers failed the worksheet check: 15 of the run's 16 errors, which also kept the item audit off every batch. The shapes were:
  - `7. ORDER: 4, 1, 5, 2, 3` with no ANSWER header, so the entry was lost and the batch's counts failed.
  - `ANSWER:` over `1: Inspection` lines, over `___ 3` blanks, or over a numbered list.
  - `ANSWER: Inspection, Auscultation, …`.

  A bare digit list also meant the sequence of step numbers on one item and each step's position on another. `ngCanonicalOrderingAnswers` runs on each batch after `ngLetterNumberedOptions`. When the entry shows the order, it restates the ANSWER line as the step texts joined by arrows, which the checks read and a student cannot misread. The order can come from step texts on the ANSWER line, from the step and explanation lines (every listing must agree), or from blanks filled with positions. A digit list is kept only when those lines confirm one of its two meanings. An ordering entry labelled ORDER or SEQUENCE gets its ANSWER header so it is not lost. Anything else is left as written for the checks to report. Replayed on that run's exported worksheet, all seven ordering answers resolve to the order their own explanations give, and the ordering and count errors fall from 14 to 0. The one grounding error is unchanged.

### Added

- 9 assertions in `tools/worksheet-remediation-tests.js` cover the ANSWER-list, blank, ORDER-header, digit-as-sequence, contradictory-digit, comma-text and unconfirmed-ORDER shapes, plus pass-through and the generator order.

## [17.7] — 2026-09-30

Fixes for Priority and NCLEX Generator problems hit in real use. No prompt bytes, model profiles, warning tiers, storage formats or CDN pins change.

### Fixed

- Priority synthesis sent the whole harvested inventory in one request. Thinking shares that request's 65,536-token output ceiling with the guide. A 650-fact Knowledge Base (input 39,345 tokens) spent 62,914 tokens thinking and returned 2,618, so the guide stopped after two topics. When the harvest exceeds 40,000 characters (`PA_SYNTH_PART_CHARS`, about 10k input tokens), `paSynthGroups` packs the extractions in order, never splitting one, into parts. Each part is synthesized with the unchanged prompt. `paMergeSynthesis` joins the parts' Tier 1/2/3 sections and Study Strategy in order and sums their audit footers (`paMergeAudits`). If an audit footer is missing, it is listed rather than counted as zero. If a part has no tier headings, every part goes to the raw view instead of being dropped. A harvest at or under the limit makes the same single request, with the same progress item, metadata and failure handling, as v17.5.
- In a split run:
  - A content failure (for example an empty MAX_TOKENS answer or a safety block) costs only its own part. Any partial text that streamed is kept, and the error names the part.
  - A cancel, a deferred retry, an exhausted quota or a permanent HTTP failure stops before the next part (`geminiHaltsBatch`) and keeps the streamed text.
  - The truncation banner and the export notice name the truncated parts. Every export states how many parts were used and how they were combined.
- Priority chunked the Knowledge Base packet as prose: paragraphs, then sentences, then raw slices. It also prepended the last ~1,500 characters of each chunk to the next.
  - **"untitled" topics.** On the same Knowledge Base, 18 of 19 chunks began mid-fact with no condition heading. The harvest files those items under `[§ untitled]` (its rule for a headingless chunk), and the guide showed an "untitled" topic.
  - **Double ranking.** 109 of 650 facts were copied into two chunks and ranked twice once those chunks fell in different synthesis parts.
  - **The fix.** `paChunkText` now builds chunks from whole fact lines. Each chunk opens with the packet preamble, and every fact sits under its own condition heading. A condition that fits is never split. A larger one continues under the same heading, and only there does the overlap repeat that condition's preceding facts, capped at a quarter of a chunk. On that Knowledge Base: 16 chunks, none with a fact before a heading, and 5 facts repeated (all within the one condition too large for a chunk).
- `paChunkJoins` marks chunks that continue a condition, and `paSynthGroups` keeps those harvests in one part; a failed chunk inside a condition does not divide the rest of it. Only a condition larger than a whole part is divided. When the parts are joined, `paMergeTopics` combines each tier's `###` topics by heading (case and spacing ignored) in first-appearance order and keeps a word-for-word repeated item once.

- NCLEX Generator, from a real 154-question worksheet:
  - **Numbered choices.** When the model numbered a question's choices "1." to "6." and keyed it "ANSWER: 1, 2, 3", `ngSplitNumbered` read each choice numbered above the question's own number as a new question, and the key attached to the wrong blocks. `ngLetterNumberedOptions` now runs on each batch before it is split or checked. It relabels such a run to A, B, C… together with that question's ANSWER and "Why N is" lines, only when the key agrees exactly (every pick and rationale within the run, not every choice picked, no lettered rationales) and the stem is not an ordering item. Otherwise the batch is left as written for the worksheet check. The log names each relabelled question.
  - **PDF numbering.** Markdown continued the question list at any numbered line inside a question or answer: numbered choices, or ordering steps in the key. Those lines printed as the next question numbers, and every later number drifted away from the key. `ngMdLiteralNumbers` escapes numbers on a block's later lines in the printed, .md and copied worksheet. `markdownToPlainText` restores them in .txt exports, and the in-app view is unchanged.
  - **Self-check list in the key.** The prompt's FINAL VERIFY list (`Q1: topic=… gate=…`) was read as part of each batch's last answer and printed in the key. `ngSplitParts` ends PART 4 at the uppercase FINAL…VERIFY heading or the first `Qn: topic=` line, and drops trailing banner rules. Rationale prose is unaffected.

### Added

- The streaming row shows which part is running, and the Analyze note says a large Knowledge Base runs the cascade in parts.
- 14 assertions in `tools/worksheet-remediation-tests.js`: relabelling (indented and flush choices, a question number that continues a choice run, and no relabel for a lettered key, an ordering item, or a key that picks every choice), the self-check list trim and rationale prose kept, print escaping with the plain-text round trip, and source contracts for the generator loop and the worksheet export.
- 36 assertions in `tools/production-priority-tests.js`: grouping, merging, audits, notices, and the extracted `runAnalysis` with three parts (per-part prompts, a truncated part, a content failure, retained partial text, a quota halt, all parts failing, and an unchanged single part). The rest cover chunking (preamble and own heading for every fact, whole lines, conditions that fit never split, overlap limited to the continuing condition, joins), condition-aware grouping, topic merging, and `runAnalysis` keeping a continuing condition in one part. The R04 source contract counts the second `geminiHaltsBatch(err)` scheduler. A two-part scenario was added to `tools/production-priority-browser-tests.js`.

## [17.5] — 2026-09-24

### Added

- The rail footer shows "GPL-3.0 licensed" beside the version, linking to the license text. No other change; prompts, pins and behavior are identical to v17.4.

## [17.4] — 2026-09-24

Second production-review fixes from the [2026-09-24 review](docs/reviews/production-review-2026-09-24.md). No prompt bytes, model profiles, warning tiers, storage formats or export layouts change. DOMPurify moves to 3.4.16. R08 (PDF ingestion budgets) is deferred to its own measured change.

### Fixed

- R01: a calculation question whose rationale carries no supported equation had its answer skipped by the validator with no trace. It now carries the warning "calculation answer was not independently verified", which reaches the Markdown, JSON and print exports. Verified equations, and wrong answers against them, behave exactly as before; nothing is promoted to an error.
- R03: in split mode the AI pairing fallback replaced the regex pairing when it found more questions and only filled answers otherwise, so questions found by one pass and not the other vanished. The two results are merged by question number (`nclexMergePairs`): page text and matched answers are kept, missing answers are filled, questions only the model found are appended, and a number whose two texts clearly differ is counted in the log for a numbering check.
- R04: the transport gives up on a provider wait longer than a minute and on a permanent HTTP failure, but the Knowledge Base build, the Priority harvest, both NCLEX extraction modes and the NCLEX generator caught those as ordinary chunk failures and sent the next request half a second later. One rule (`geminiHaltsBatch`) now stops each scheduler on cancellation, a deferred retry, an exhausted quota window (429 after the transport's own retries) or a permanent HTTP failure and keeps what was already extracted; with two Knowledge Base lanes the other lane settles and nothing further is scheduled. Content failures without an HTTP status (malformed JSON, a safety block, an empty MAX_TOKENS answer) stay per-chunk.
- R05: NCLEX extraction admitted any record with a truthy question, so an object-valued question or answer from a malformed provider item crashed the tool and lost every extracted question. Each record is rebuilt from typed, bounded fields at admission (`nclexAdmitRecord`); malformed records are counted and sampled on the run summary, never rendered.
- R06: the extractor reported "Done" after swallowed chunk failures and after a cancel, and its exports carried no trace of either. A run summary (complete, incomplete, failed, cancelled, stopped, or nothing extracted) now appears in the results view and in every export, naming the failed chunks or batches and any skipped records.
- R07: the Anki generator checked for conditions, not facts, so a Knowledge Base whose conditions carry no facts cleared the current deck and sent a header-only packet to the model. It now refuses before clearing anything, with zero requests.
- R09: Priority discarded streamed text after a timeout, an incomplete stream or an exhausted retry. The text stays visible, labelled incomplete with the failure, and the export notice carries the same status.
- R10: the Priority overlap control treated a typed 0 as missing and restored 1500; 0 is accepted.
- R11: the browser fixture created its context outside its protected region and skipped closing its loopback server when the context failed to close. Both paths release the server.

### Changed

- R02: hydration read the browser fallback keys twice, once to restore and once to capture the save queue's conflict baseline. The reads were synchronous and back to back, so a browser cannot interleave another tab's write between them, but one read (`kbReadFallbackSnapshot`) now feeds both.
- DOMPurify 3.4.15 → 3.4.16 with both CDN pins re-hashed. The two advisories published on 2026-09-23 (GHSA-6688-9rhm-gjv2, GHSA-p98j-92pf-mc4p) require the in-place sanitization mode this file never uses; the update is routine currency, not a reachable exposure.
- R12: the README describes fact provenance as the source file plus its page or slide range with a quote check, instead of "the exact page".

### Added

- `tools/review-r-findings-tests.js`: the shipped validator, fallback reader, hydration effect, pairing merge, halting rule, inline extraction runner, record admission, run summary, fact counter and overlap parser exercised with synthetic data, plus source contracts for the handler edits. Three deferred-retry build scenarios in `tools/anki-integrity-source-regression.js` (sequential, two lanes, exhausted quota) and the single-read hydration environment in the two existing hydration harnesses.

## [17.3] — 2026-09-23

Production-review fixes from the [2026-09-23 review](docs/reviews/production-review-2026-09-23.md). No prompt, model profile, warning tier, storage key, export format or dependency pin changed; the pinned resources were re-hashed against both CDNs without edits.

### Fixed

- While the settings drawer was open, every `App` re-render re-ran the drawer's entry-focus effect, so typing a Flash or Pro model name moved the caret into the API key field after each character and stray characters landed there (v17.0 regression). The effect is mount-only, reads the latest close callback through a ref, and `closeSettings` is memoized.
- A model-written link in rendered study output was a live same-tab anchor: one click replaced the app and every unsaved artifact. Sanitized links now open in a new tab with `rel="noopener noreferrer"`.

### Changed

- The Knowledge Base study view and the four Priority tier sections memoize their sanitized HTML, `activeTool` left the config context, and the six tools are `React.memo` components. With a 2,400-fact Knowledge Base an API-key keystroke previously re-ran marked and DOMPurify for unchanged views (about 10 ms of a 16 ms keystroke); it now runs neither, and tab switches no longer re-render the tools.
- Persistence metadata carries a short digest of the serialized Knowledge Base instead of a second full copy (`meta.digest` replaces `meta.bytes`). IndexedDB and the localStorage fallback store the KB once; a 933 KB KB previously produced a 1.96 MB fallback record. Records saved by earlier versions still verify by their `bytes` field and are rewritten in digest form on their next save. Older builds cannot read digest-only records, as with the v15.18 metadata.
- The Knowledge Base build gains an opt-in **Two parallel lanes** setting under Extraction settings. Two chunks run at once through a bounded lane runner; halves from a truncated chunk are picked up by an idle lane; results are assembled in chunk order, so fact numbering and diagnostics order are identical to a sequential build. Default off, because it uses more per-minute quota. Priority, NCLEX and Anki pipelines remain sequential (Priority feeds each chunk the previous harvest).
- The Flash and Pro model names, the manual Flash/Pro switch and both manual thinking levels now persist across reloads (`latte_model_settings_v1`), validated field by field on read; a saved per-tool profile row is used only when it is a complete, recognized row. The shipped defaults moved into `MODEL_SETTINGS_DEFAULTS`, which the measurement tools read.
- Model-response JSON extraction tries every fenced block and retries a brace scan from the first line that begins with a brace, but only after the previous order fails, so every previously accepted response yields the same value.
- Recovery archives are pruned to the newest five in IndexedDB and in the browser fallback; the fresh archive is written first and pruning can never remove it.
- React 18.2.0 → 18.3.1 (the last 18.x line; 19 dropped the UMD builds this single file depends on), with both SRI pins re-hashed. Babel standalone 7.29.9 was measured and not adopted: it compiles the suite in the same time as 7.23.9. A PDF.js ESM migration is written up as its own plan in `docs/reviews/pdfjs-esm-migration-plan-2026-09-23.md`; nothing there is implemented.
- Maintainability: one `useCappedLog` hook replaces six copies of the capped log setter; the NCLEX grounding-adapter text exists once and feeds both packet forms byte-identically; eleven unused stylesheet rules (1,747 bytes) are removed; the Anki numeric tokenizer's two regexes are module-level and a fact's tokens are cached per snapshot fact instead of being recomputed for every note that links it; card identity conflicts are keyed by file identity rather than basename; the Anki batch-diagnostics JSON is built only while its details element is open; `AnkiGenerator` no longer writes refs during render (a memoized value serves render-time readers and an effect syncs the refs for handlers and in-flight checks). The Anki and case decimal normalizers stay separate because the harness extracts those sections independently; an assertion now keeps them byte-identical, and both unit vocabularies share one denominator grammar under assertion.

### Added

- Harness modules `tools/settings-focus-tests.js` (the shipped drawer compiled and driven under a minimal hook runtime), `tools/render-memo-tests.js`, `tools/persistence-digest-tests.js` (legacy and digest witnesses, fallback reads, once-only storage, tombstones) and `tools/kb-lanes-tests.js` (ordering, bounded concurrency, split pickup, cancellation, error propagation), plus lane assertions in `tools/anki-integrity-source-regression.js` comparing a two-lane build with a sequential one. `tools/visual-browser-tests.js` types into the Flash model field at every width, counts real `marked.parse` calls while typing the API key and switching tools, and checks rendered links.
- `tools/remediation-browser-tests.js` (optional Playwright acceptance, unchanged since v17.0) expected a copied case JSON to equal the mocked response byte for byte; since v17.1 the shuffle guard keeps the fixture's label-dependent options ("Marker A"/"Marker B") in their original order and records an advisory, so the scenario had failed on v17.2 as well. It now pins that advisory on the question, in the JSON review block and in the Markdown appendix.

### Withdrawn

- Review finding 5 (a boot timeout firing during a slow compile) did not reproduce: with the timer cut to 1 second and a 2.9 s compile the app mounted with no error, because the Babel compile runs synchronously inside DOMContentLoaded and a pending timer cannot interrupt it. No change was made.
- Review finding 16 (skip a nested PPTX text run instead of rejecting the deck) is withdrawn: the rejection is the v16.7 amplification guard, nested `a:t` never occurs in well-formed DrawingML, and a real-DOM browser test pins it. No change was made.
- Review finding 7's raw-response retention is intentional exportable evidence; moving the strings out of React state would retain the same memory. Only the per-render diagnostics stringify was removed.

## [17.2] — 2026-09-23

Publishes the case-generator fixes developed under the unreleased v17.1 version.

### Fixed

- Case numeric grounding checks stage titles and question stems, preserves both shared-range endpoints, and distinguishes supported units from trailing protocol/shift prose.
- Case numeric validation recognizes pound aliases and prevents bare g/L units from consuming ordinary words after numbers, which had incorrectly blocked supported cases before shuffling, audit and Fact Inspector registration.
- Case numeric validation now checks cm/mm and seconds/minutes/hours/days/weeks consistently in standalone data and prose. Threshold instantiation reads later bounds in multi-range facts and repeated identical-unit ranges; unsupported units, direct-value mismatches and conversions retain their existing gate.
- Exact, bounded multiplication/division evidence supports verified calculation explanations and answers without exempting other questions or data.
- Repairs preserve item identity and the original option label set/count. A note-only or unchanged repair retains FAIL; accepted revisions publish their own findings immediately and remain explicitly not re-audited.
- Assumed calculation weights stay visibly qualified. Case exports retain all validation findings and detailed item verdicts after the answer key; JSON includes equivalent review metadata. Pending/unscored items and interrupted audits remain explicit.

### Changed

- Eligible case answer options are shuffled once with Fisher–Yates, preserving answers, rationales and citations. Ordering and Calculation remain unchanged; ambiguous label/order references preserve the original order with an advisory.
- Unfrozen case-generation/repair guidance preserves source qualifications and prohibits inventing absent findings/history from generic descriptions. All eleven frozen prompts, model profiles, warning tiers and dependencies remain unchanged.
- Case-generation and repair prompts now explain numeric distractors using the cited rule, distinguish rejected option values from source evidence, and prohibit assigning unsupported values to invented alternative clinical contexts.
- Clinical source dispositions and remaining private-output/PDF evidence gaps are recorded separately from software acceptance. No independent live-model clinical measurement is claimed.

## [17.0] — 2026-09-19

Interface overhaul. Presentation only: no study logic, prompt, validation tier, storage key or
export format changed.

### Changed

- **Shell.** The nav rail plus a permanent 292px settings column plus a scrolling main area became a workflow rail beside a workspace. Navigation groups the same six tools under the three stages they actually belong to — Source, Plan, Practice — numbers them `01`–`06`, and names each one's role. Extraction and generation remain separate tools.
- **Workspace header.** One compact band carrying the active tool, its purpose, and live chips for Knowledge Base size, browser-save state and API-key state.
- **Settings.** Moved from a permanent column into a dismissable right-hand drawer, so configuration no longer sits beside every study result. It starts closed at every width, takes focus on open, closes on Escape or its named close button, and restores focus to its trigger. It has no scrim, so the workspace underneath stays usable.
- **Every tool.** The single stack of settings ending in an output box became a compact setup column beside a substantially larger results surface. Required inputs are numbered steps; secondary configuration is collapsible and reports its current value while closed; the run action sits under the last input and sticks to the column foot once it scrolls.
- **Outputs.** Each tool opens its results with what was produced, how much of it there is, and what you can do with it. Knowledge Base intake, transcript review, diagnostics and the browser are now four distinct regions; Anki's export control moved out of the middle of the note list into the results headline; NCLEX and case answers keep their existing reveal behaviour.
- **Empty states.** Each tool names the next useful action instead of reserving a large empty output panel.
- **Design system.** One stylesheet defines the tokens, type roles, surfaces, borders, radii, shadows and control states. Blue carries navigation, selection and structure; orange is the accent and the one important action per stage, and never paints a status surface, so amber, red and green keep their meanings. Playfair Display carries the brand, tool titles, results headlines and tier titles.
- **Responsive.** Three recompositions rather than one squeeze: the wide bench, a narrow bench, then a labelled horizontal tool strip over stacked task sections with 44px touch targets. The run action leaves its sticky position when stacked so it cannot cover content.

### Fixed

- The two Knowledge Base view buttons printed raw backslash-u escape sequences; those escapes sat in JSX text, where they are literal characters. Present since the labels were added.
- Below 1080px, a stage group in the tool strip could shrink below its own content and lay the next group on top of the previous label. Caught by direct box measurement, which the acceptance runner now performs at every width.
- A run log moved behind a collapsed disclosure also hid its failure lines. Each typed run log now opens itself when it holds an error entry, and its closed summary counts those errors.

### Verification

- The unified verifier passes 3,050 assertions, all eleven frozen prompt hashes and full JSX transformation. All ten CDN integrity pins were rechecked live and none was edited.
- Isolated browser acceptance passes at 360, 768, 1024 and 1440 px — empty and populated, keyboard focus, both drawers, and state retention across tool switches — with no live API calls. Ten further browser runners re-run and pass.
- Scope, the two behavioural findings the acceptance runs caught, and what was **not** tested are recorded in the [interface verification record](docs/reviews/v17.0-interface.md).

## [16.9] — 2026-09-19

### Fixed

- Accept a supported per-minute threshold followed by ordinary prose, and reject a blank calculation answer instead of printing it as an em dash.
- Stop a Fahrenheit reading inside an answer choice from erasing a question’s choice list or fabricating a sixth choice, and keep the unit in the export.
- Keep explicitly labelled questions when their answer choices are numbered, and merge recovered answers when AI pairing finds the same question count.
- Normalize scalar NCLEX condition metadata so the card view, disease filter and Markdown export cannot fail on it.
- Quote Anki fields a CSV importer would misread, so a quote survives import and cannot merge the notes that follow it.
- Keep a wrapped worksheet option intact for the item audit, refuse malformed card sections before they corrupt source text, and mark a cancelled transcription comparison incomplete.
- Clear stale Priority source, harvest and truncation notices when a run never starts, and offer an explicit tier change when Edit in Table targets a hidden note.

### Verification

- The unified verifier passes 3,045 assertions, all eleven frozen prompt hashes and full JSX transformation. 71 added assertions extract live functions and fail against the pre-fix bytes. See the [follow-up fix record](docs/reviews/review-followup-fixes-2026-09-19.md).
- Released as `Nursing-Study-Suite.v16.9.html`. Model settings, frozen prompts, dependency pins and warning tiers are unchanged. See the [release verification record](docs/reviews/v16.9-release.md).

## [16.8] — 2026-09-18

### Fixed

- Reject unsupported compound-unit prefixes in case grounding; preserve NCLEX text across chunk boundaries and parse all six A–F choices.
- Preserve damaged fallback bytes alongside readable saved KBs, archive recovery copies before resuming saves, and prevent failed card retranscription from leaving old evidence buildable.
- Bind Priority analysis to its captured KB, retain source/completeness notices in exports, and stop before synthesis when harvesting yields no usable evidence.
- Capture selected files before browser input reset so Knowledge and NCLEX selections survive deferred state updates.
- Bound PPTX compressed input, expanded XML, slide references and extracted text; propagate cancellation; sever print-preview opener authority; respect provider retry-delay floors.
- Repair the synthetic browser fixture and clarify image/API-key transmission in the privacy documentation.

### Performance

- Render Anki Table/List/Preview in 50-note pages while preserving full-deck selection, checks and export. Cache style diagnostics and remove duplicate copying/index construction from edit-time work.

### Verification

- The unified verifier passes 2,974 assertions, all eleven frozen prompt hashes and full JSX transformation. Synthetic browser acceptance, resource tests, measured performance and compatibility limits are recorded in the [production-fix implementation record](docs/reviews/production-fixes-2026-09-18.md).
- Released as `Nursing-Study-Suite.v16.8.html`. Model settings, frozen prompts, dependency pins and warning tiers are unchanged. See the [release verification record](docs/reviews/production-v16.8-release.md).

## [16.7] — 2026-09-18

### Fixed

- Preserve generated Anki fragments and ledger addresses, flag ambiguous line boundaries for Text repair, and distinguish no-note, partial/truncated, structurally repairable and complete generation.
- Preserve full KB text and provenance during import/restore. Reject exceeded import collection limits and invalid tier/category values explicitly; keep malformed saved records available for recovery and archive copies before resuming saves.
- Recover from malformed nested extraction/omission responses per chunk, retain raw failure evidence even if every chunk fails, bind primary pointers to the actual file/chunk, and disclose unavailable optional diagnostics.
- Report checked/matched/unverified/missing quotes separately and reject partial adjacent-digit anchors in both quote-matching paths. Primary quote misses and operator disagreements remain warnings.
- Preserve negative signs and exponent-bearing units in Anki numeric comparisons; include visible hints in advisory checks.
- Merge exact valid duplicates after proven condition-alias normalization while retaining original addresses, source unions and normalization history.

### Added

- Explicit exact-merge action after manual repairs, advisory source-link review after Text/Extra edits, and shared note provenance in private batch/source-check downloads.
- 256 synthetic regression assertions. The unified verifier passes 2,820 assertions, all eleven frozen prompt hashes and full JSX transformation. See the [implementation record](docs/reviews/anki-integrity-implementation-2026-09-18.md) for scope and remaining acceptance limits.

Released as `Nursing-Study-Suite.v16.7.html`. All eleven frozen prompts and advisory warning tiers remain unchanged. No automatic model call or clinical-correctness claim is added. See the [release verification record](docs/reviews/anki-v16.7-release.md) for CDN checks and acceptance limits.

## [16.6] — 2026-09-13

### Changed
- Preserve mixed Text/Extra audit locations and normalize repeated same-note references with disjoint cloze indices. Record original and canonical references in the interface and private reports. Invalid or ambiguous evidence remains pending.
- Supply exact canonical Condition tokens in structured source packets and require copying them, preserving conservative mapping safeguards.
- Clarify source support, substantive Extra-only targets and target preservation during note splitting in the runtime adapter and checker. All eleven frozen constants and Flash / Medium stay unchanged.

### Added
- Advisory review items for selected substantive context spans in mixed inventories, short noun-only citations attached to added predicates, and possible qualifier strengthening. Related hidden answers remain candidates for manual review.
- Synthetic quality fixtures including supported paraphrases, necessary scaffolding and known limits; no private course material is included.

### Verification
- See [implementation checks and measurement limits](docs/reviews/anki-v16.6-implementation.md). No new live Gemini run or native Anki import is part of this implementation.

## [16.5] — 2026-09-13

### Changed
- Validate complete hierarchical tags for newly generated structured-KB notes. Stray words require repair before export; Topic/custom namespaces remain supported and manual selection is preserved.
- Capture per-note condition-normalization decisions, including canonical tags and skipped repairs, in generation diagnostics. Source-check reports distinguish generation history from read-only checks of the captured audit notes and identify unavailable legacy history.
- Clarify the approved Anki master and adapter: allocate source targets before composing, restore targets displaced during compression, preserve source qualifiers and timing origins, and hide equivalent representations together. The existing two-block output remains unchanged.
- Update the filename, visible version and evidence version to 16.5. Flash / Medium and conservative condition-mapping guards remain unchanged.

### Verification
- See [implementation checks and measurement limits](docs/reviews/anki-v16.5-implementation.md). No live Gemini measurement or native Anki import is part of this implementation.

## [16.4] — 2026-09-13

### Changed
- Source checking uses exact short note handles and app-owned source-token addresses, preserving original capitalization, units and internal note identity without guessed repairs.
- Required source inventories account for every source token as a recall target or explained context. The dynamic audit prompt separates list members and compares complete source propositions, including actor, modality and frequency.
- Independently valid records survive partial group failures. Explicit retry keeps accepted work while unresolved required records and malformed findings prevent completion.
- Packet sizing measures the actual addressed payload under the existing 24,000-character limit. The added inventory can increase planned requests; preparation shows the count before Run.

### Added
- Separate tested and contextual references, inspectable inventory decisions and unresolved record locations.
- Advisory whole-deck candidate links with tier/selection context, broad tested-list warnings and review of facts classified entirely as context.
- Private report schema 4 with exact note-handle maps, unresolved issues and retained-group counts.

### Validation
- See [implementation checks and limits](docs/reviews/anki-v16.4-implementation.md). No live Gemini calls or native Anki import; all eleven frozen prompts, the generation adapter, Flash / Medium default and advisory export policy remain unchanged.

## [16.3] — 2026-09-13

### Changed
- Source checking continues past malformed or truncated groups. Explicit retry/resume retains accepted groups and uses the captured prompts and settings; transport failures stop the session.
- Citation failures identify the exact group, receipt path, note, fact and rejected text. Limited unambiguous whitespace and fact-initial prose-capital recovery records the original and canonical source spans.
- Strengthened dynamic checker instructions for proposed fixes, preserving the three-cloze limit and higher-priority coverage. All eleven frozen prompts and the generation adapter remain unchanged.
- Unified the visible sidebar and private evidence version as 16.3; the previous sidebar still displayed 16.1.

### Added
- Advisory checks for exposed numeric ranges, suspect numerical tested-target receipts, unexpected scripts and suggested fixes that may add bundles, invalid clozes, answer hints or priority loss.
- A bounded review queue with covered-elsewhere, intentional-context and manually fixed decisions. Decisions become outdated after relevant changes and never block export.
- Private report schema 3 includes pending/failed groups, attempt/session history, recovered citations and review-decision history.

### Validation
- The unified verifier passes 1,969 assertions, all eleven unchanged frozen prompt hashes, full JSX transformation and prompt/version checks. Synthetic Chrome acceptance, the actual sidebar version check and all ten CDN integrity checks pass. [Verification and limits](docs/reviews/anki-v16.3-implementation.md). No live Gemini calls or native Anki import are part of this update.

## [16.2] — 2026-09-13

### Changed
- Anki Auto now defaults to Flash / Medium, with an Anki-only reset for saved profiles and independent settings for the optional source checker. Other tool defaults remain unchanged.
- Reinforced source-supported Extra/Text, supplied definitions, clinical qualifiers and list recall in the dynamic KB adapter. All eleven frozen constants and the baseline are unchanged. [Exact adapter diff](docs/history/ANKI-v16.2-adapter.diff).
- Separated missing topic cues from retrieval labels and added advisory three-or-more shared-gap review. Normalized only unambiguous source-condition aliases after existing deduplication, retaining original tags.

### Added
- Explicit source-link diagnostics and manual repair against captured facts, with edit history and stale-check invalidation.
- Required per-fact recall-target and per-note Text/Extra source records for a completed AI check, with strict literal-reference and scope validation.
- Distinct unrun packet, incomplete and completed report downloads with captured generation/checker profiles, timestamps, source/note/prompt hashes and currentness.

### Validation
- The unified verifier passes 1,775 assertions, all eleven unchanged frozen prompt hashes, full JSX Babel transformation, prompt documentation and LF/version agreement. Synthetic Chrome acceptance and all ten CDN integrity checks pass. See the [release verification record](docs/reviews/anki-v16.2-implementation.md) for paired-export evidence and remaining generation/native-import measurements. No new live Gemini calls.

## [16.1] — 2026-09-11

Anki source/retrieval tools from the main-branch update at `6941e03`, plus the approved focused Extra revision.

### Changed
- Made Extra explicitly empty by default. It accepts only useful source-supplied explanations or contrasts not already conveyed by Text; generic captions, restatements, and inferred nursing explanations are excluded. Removed six generic cue-caption examples while preserving Phase 3.75. [Exact focused prompt diff](docs/history/ANKI-v16.1-extra-default.diff).
- Included the approved Anki prompt changes for source-supported Text/Extra, preserved source meaning, and independently gradable list targets. The three-field output is preserved. Only the Anki baseline changed; the other ten frozen prompts are unchanged. [Earlier source/retrieval diff](docs/history/ANKI-source-retrieval-update.diff).
- The Anki mapping adapter explicitly allows one source fact to support multiple notes through repeated one-edge mapping lines. Linked-fact counts remain associations, not claims of complete retrieval or correct meaning. Anki Auto remains Flash / Low.

### Added
- Review/source inspection of actual masked fronts, hidden answers, and captured fact text; finding filters and note links for review/editing.
- Advisory local checks for answers exposed on the visible front, conservative possible repeated targets, and inconsistent explicit Fahrenheit/Celsius source pairs with rounding tolerance. They do not change selection, export eligibility, or exact dedupe.
- Optional **Prepare source check** and separate **Run source check** actions. Preparation is local, displays planned requests/model/thinking, and bounds groups to 24,000 serialized payload characters without truncating source relationships. Only Run uses Gemini quota. Findings cover source fidelity, substantive recall omissions, duplicate targets, priority loss, and source conflicts. Suggestions can propose source-supported wording or retrieval-target changes; originals remain intact, and no correction is proposed when the source cannot support one. Completed groups and private evidence survive interruption, while edits/source changes mark results outdated.

### Validation
- The unified verifier passes 1,579 assertions, full JSX Babel parsing, all eleven approved prompt hashes, live prompt documentation, and LF/version agreement. All eight script CDN resources and both PDF worker copies match their SRI pins. Isolated Chrome source-review acceptance passes using synthetic notes and mocked Gemini. See the [release verification record](docs/reviews/anki-v16.1-release.md).
- Six user-supplied exports from that checkpoint comprised two matched Low/Medium pairs plus unpaired pharmacology Low and mental-health Medium runs. Source fidelity and retrieval gains were mixed, and Extra remained unreliable; these runs do not measure the focused v16.1 prompt change. No new live Gemini calls were made for release preparation. New-prompt efficacy, source-check accuracy, and native Anki import/review remain unmeasured. Flash / Low and all warning tiers are unchanged.

## [16.0] — 2026-09-11

Visual and usability redesign of the existing single-file study suite. The [v16.0 release](https://github.com/nursingschooltingz/Nursing-Study-Suite/tree/v16.0) implements the approved visual-update brief; the archived selective PDF-vision proposal remains unapproved and unbuilt.

### Changed
- Replaced the dark stylesheet with a cohesive light design system: blue primary actions, restrained orange accents, separate semantic status colors, readable type, consistent controls, focus rings and reduced-motion support.
- Added labeled workflow navigation, a workspace/source header, a keyboard skip link, and explicit settings visibility and focus handling. Small screens start with settings collapsed; all six tools remain mounted so switching tools retains inputs and outputs.
- Reflowed forms, source/fact browsing, Priority controls and output toolbars for phone, tablet and desktop. Wide editable tables scroll inside their panels. Tool forms, selected views, filters, progress indicators, range removal and Anki editing controls have programmatic labels and state.
- Increased small study/diagnostic text, removed low-contrast faded note states, and unified warnings, evidence surfaces, startup feedback and the Fact Inspector with the light theme.

### Validation
- The unified verifier passes 1,372 assertions, the full JSX Babel transform, LF/version agreement, generated documentation and all eleven frozen prompt hashes. All eight CDN script pins and both PDF worker pins were rehashed and match.
- Isolated Chrome acceptance covers responsive empty and populated views, keyboard/settings/Fact Inspector interactions, synthetic import and output editing/export. Existing storage, source ownership, worksheet, resource-policy and synthetic PDF/photo browser suites pass. Details and limitations are in [the visual update report](docs/reviews/visual-update-v16.0.md).
- Prompt bytes, generation/validation logic, model profiles, storage keys/schemas, import/export contracts and runtime dependencies are preserved. No private study material or live Gemini quota was used. Native Anki import, native print dialogs, live-generation accuracy and other browser engines remain unverified for this release.

## [15.18] — 2026-09-11

Reliability and evidence remediation. The [v15.18 release](https://github.com/nursingschooltingz/Nursing-Study-Suite/tree/v15.18) retains the frozen prompts and the single-file runtime. See [the execution ledger](docs/reviews/remediation-execution-v15.17.md) for verification and remaining acceptance.

### Fixed
- Ordered KB saves and clears, current-save status, hydration/replacement races, and ambiguous legacy storage recovery. Concurrent browser changes are reported instead of silently overwritten. Raw KB exports remain compatible; export active/recovery copies before downgrading because older code cannot interpret the new save metadata and fallback tombstones.
- Build/import ownership, Priority reentry while streaming, removed-photo transcript resurrection, and unresolved card-face/category/number comparisons. Card prompts and image resize settings are unchanged.
- Source-bound case/worksheet outputs and registry entries; Unicode-preserving fact/condition identity; complete numeric-value/unit evidence and safe invalid-case inspection. Worksheet checks retain the actual supplied packet, validate explicit concept references and answer structure, and reject malformed/ungrounded repair candidates before replacing usable output. Existing warning tiers and calculation/threshold exceptions remain.
- Anki equivalence now includes Extra, effective tags, and manual selection. Complete tier tags drive eligibility, display, filtering and export consistently. Plain and HTML import encoding retain their established meanings.
- Audit/completeness/stale-source notices survive worksheet/case exports, including case JSON Copy. Completed worksheets and finished verdicts remain available when an audit is interrupted; non-MCQ exclusions retain N/A status. Damaged or unterminated SSE responses cannot masquerade as completed artifacts; owned readers, abort listeners and timers are released before retry.
- Generated output cannot auto-load media or styles. DOMPurify 3.4.15 is pinned on both CDNs; PDF worker code is integrity-checked before a shared Blob worker executes. The PDF.js major migration is explicitly deferred.
- Collision groups render once, unchanged Anki notes reuse numeric checks, and original batch diagnostics no longer rerun on each edit. Inspector labels and links still follow meaningful changes.
- Measurement CLIs validate arguments, import without execution, support offline dry runs and require explicit live opt-in. Incomplete measurements cannot report conclusive stability. Removed unused helper wrappers while keeping production regression coverage.

### Validation
- All eleven prompt hashes and their baseline remain unchanged. Unified verification includes extracted live-function regression modules and the full JSX Babel transform. Isolated real-App Chrome tests cover storage/ownership/source races, output resources, verified worker fallback/cleanup and actual photo decoding. Exact totals and browser performance measurements are in the ledger.
- No private source files or live Gemini calls were used. Native Anki import/review and native printing remain unverified. The user separately authorized committing and publishing this release; publication does not close the remaining acceptance checks.

## [15.17] — 2026-09-11

Published as the [v15.17 GitHub release](https://github.com/nursingschooltingz/Nursing-Study-Suite/tree/v15.17), with the exact pre-pilot Anki prompt restored. Actual Anki import verification remains outstanding.

### Fixed
- Flat cloze structure now drives preview, index counting, numeric scanning, collisions, and export validation. Malformed delimiters, nesting, empty/nonpositive indices, and edits that insert pipes/newlines cannot silently export. Structural eligibility is independent of manual selection.
- Anki batches capture immutable facts/pointers and validate mapping edges against the supplied chunk before dedupe. Unknown/out-of-chunk IDs, omissions, invalid destinations, and unmapped notes are distinguished. Valid duplicate mappings are retained.
- Replacing the KB makes old notes stale and rejects late generation results. Live global coverage and Anki Fact Inspector entries now follow edits, deletion, exclusions, and repairs, without changing NCLEX/case entries.

### Added
- Explicit received-note, kept-note, and cloze-review totals; style filtering stays independent of export and coverage.
- Warning-only exact numeric comparisons with honest checked/not-checked status, quote-only and unsupported-form findings; identical rendered-front groups distinguish possible ambiguity and redundancy.
- Optional source-pointer footers in the existing pipe-delimited export, default off, with safe HTML/plain rendering and explicit unavailable sources.
- Private raw-response diagnostics, including interrupted runs; a synthetic browser fixture and a read-only pilot planner.
- Historical evidence for the example-only Anki prompt experiment and its failed live pilot. The candidate was applied and then rolled back under separate explicit approvals on 2026-09-11. Exact diffs: `docs/history/ANKI-v15.17-example-proposal.diff` and `docs/history/ANKI-v15.17-example-rollback.diff`.

### Validation
- `node verify-repo.js`: 904 assertions (143 added), full JSX Babel transform, LF/version checks, generated prompt documentation, and all eleven frozen hashes pass after rollback. The restored live prompt and rejected candidate retain their measured hashes; historical example formulation checks remain covered. All eight CDN SRI pins rechecked and matched on 2026-09-11.
- Synthetic browser checks passed for editing/repair, manual exclusion, deletion, counts, global coverage/registry, filters, cloze switching/reveal, inert markup, warnings, escaped source exports, empty regeneration, KB replacement and late-result rejection.
- The other ten frozen prompts, source packet, chunker, focus block, runtime adapter, API models/settings and transport remain unchanged. Only the Anki baseline changed for the approved experiment and rollback; it now matches the pre-pilot prompt exactly.
- The user-approved paired live pilot completed 16 logical generation calls on one scoped KB. The revised example candidate failed: 147/311 notes had four fields versus 0/315 baseline, and 26 more revised rows put explanations in Tags. Existing structural checks excluded the 147 malformed notes. The exact inverse prompt diff was applied after explicit approval, keeping all reliability improvements. Three baseline unmapped notes support a separately measured one-to-many adapter correction. See `docs/history/ANKI-v15.17-validation.md` for counts, manual sampling and the baseline raw-response capture limitation. Actual Anki import remains outstanding. No additional live calls, unrelated course-file reads, publication or push occurred during rollback.

## [15.16] — 2026-09-09

### Changed
- **Approved Anki prompt revision:** consistent condition/topic and retrieval labels, article clues absorbed into clozes or removed through label phrasing, one independently gradable clinical pivot per review card, and a soft 15-word front target that never drops necessary qualifiers. Supporting mechanisms and contrasts stay source-grounded in Extra; substantive mechanisms still receive recall notes. Anti-redundancy rules now preserve separate notes when combining would reveal the target.
- Only `ANKI_MASTER_PROMPT` receives a new baseline hash. [Exact prompt diff](docs/history/ANKI-v15.16-prompt.diff); the other ten frozen constants remain unchanged.

### Added
- **Review preview:** select a cloze index, reveal/hide its answer, and show Extra only after reveal. Same-index gaps hide together and other cloze answers remain visible. Generated text is rendered as inert text.
- **Advisory style warnings** for article clues, missing anchors/labels, multiple same-index gaps, and long review fronts. Warnings update after edits and never affect keep/export decisions.
- **Style warnings filter** across Table, List, and Preview. Export continues to include all kept notes in the selected tier, regardless of this review-only filter.

### Validation
- `node verify-repo.js` passes all 761 assertions (36 new), prompt hashes/documentation, LF/version checks, and the full JSX Babel transform. All eight CDN SRI pins rechecked on 2026-09-09 and matched.
- Browser check with synthetic notes confirmed same-index masking, c1/c2 switching, answer/Extra reveal, inert markup, combined tier/style filtering, and immediate warning removal after editing while preserving keep selection.
- Live generation adherence and a real Anki import/review remain unmeasured; no live Gemini calls were made.

## [15.15] — 2026-08-29

NCLEX Question Extractor. Three faults found by running v15.14 against a real question bank; all three were code, and **no prompt constant was touched**.

### Fixed
- **Answer choices were being read as question numbers, truncating every question to its stem and deleting most of the section.** `nclexSplitByQNum` matched `1.` at a line start, which is the stem marker *and* the first-choice marker. Question 1's slice therefore ended at its own first choice. On a three-question Davis-shaped sample the parser returned four items: the stem of Q1, and three of Q1's choices posing as questions — Q2 and Q3 were gone, their numbers already claimed. `nclexDropOptionRuns` now identifies choice runs by **spacing** (entries a line apart, ascending from 1, three to six of them) and removes them from the candidate question starts. Three guards must all hold before a run is dropped: it is preceded by something, it does not exceed `NCLEX_OPTION_RUN_MAX`, and the question sequence resumes afterwards. A section whose questions genuinely begin at 1, and a 20-question list, both survive untouched.
- **Multiple-choice options are now parsed, displayed and repaired.** `nclexSplitStemOptions` reads the choice list back out of the question text — numbered, lettered or parenthesised, on their own lines or inline — so question cards render choices as a list, and an item that arrived *without* choices is flagged on the card instead of looking complete. A numbered list inside the stem ("Vitals: 1. HR 110 2. BP 88/50") does not fool it: the real choices form the longer run and the longest run wins.
- **Split Q&A restores missing choices from the source page.** The batch still holds each question's verbatim page text, so when the model returns a bare stem `nclexRepairOptions` splices the choices back from the book's own bytes — no extra API call, nothing invented, and the log reports how many were restored. Inline mode has no equivalent source to repair from (the model itself decides where a question begins); the chunk overlap is what covers a split there.

### Changed
- **Every extractor export groups the answers at the end.** `.md`, `.txt`, **Copy** and **PDF** are now Questions first, then one Answer Key — the same `## Questions` / `## Answer Key` shape the NCLEX Generator worksheet has always used, pagebreak included, so the PDF starts its answer key on a fresh page. Answers previously sat directly beneath their own question, which made an exported set unusable for the thing it is exported for.

### Added
- **Page ranges on the Inline tab**, using the same `PageRangeSection` picker as Split Q&A, seeded from the detected page count. Opt-in via **Limit to specific pages**, so the default is still the whole document. With ranges on, Inline takes the same one-PDF-per-run restriction Split has always had — page 1–50 of file A applied to file B would quietly extract the wrong chapter.
- 41 assertions (678 → **719**), covering the Davis-shaped regression, each of the three drop guards, select-all runs, all four choice-label styles, the repair path, and the answer-key grouping in both export formats.

### Notes
- **Confirmed against a live PDF.** The maintainer ran this build on real source material after release and reports the extractor working as intended. That closes the check this release shipped with outstanding: the choice-run filter holds on genuine `pdfLayoutText` output, not only on fixtures.
- **A related hazard was found and deliberately left alone.** The splitter picks whichever pattern yields the most distinct numbers, so a book numbering stems `1.` and choices `1)` could still let the choice pattern win on count. No known source does this, and rewriting the selection rule is a larger change than the confirmed bug justified. If a book ever extracts as short fragments, look here first.

---

## Repository tooling — historical unreleased notes before v15.16

### Added
- **One deterministic repository gate:** `node verify-repo.js` resolves one canonical suite HTML, rejects Proton Drive Name clash copies, checks LF/version agreement, verifies the 11 frozen prompt hashes, checks the generated prompt documentation, enforces the regression assertion total, and Babel-transforms the full JSX block. `--setup-babel` installs the pinned scratch parser under the operating-system temp directory, never in the repository.
- **Machine-enforced prompt provenance:** `prompt-baseline.json`, `tools/check-prompts.js`, and a generated `Prompts.md` appendix now cover all 12 named constants. The three NCLEX Extractor prompts are correctly marked byte-frozen; `CARD_TRANSCRIBE_PROMPT` is correctly marked tunable but remeasurement-sensitive.
- **Progressive project context:** `AGENTS.md` is now the compact operating contract, with release evidence in `CURRENT_STATE.md`, deliberate behavior decisions in `DECISIONS.md`, and implementation routing in `DEVELOPMENT.md`. `CLAUDE.md` points to the same canonical contract rather than duplicating it.
- Six repository-tooling assertions (**719 → 725**) cover the baseline shape, shared resolver, Name clash recognition, harness wiring, generated prompt coverage, and unified gate wiring.

### Changed
- All three harnesses now share one suite-file resolver and fail on ambiguous auto-discovery instead of choosing the lexically last filename. An explicit filename remains supported after the canonical copy has been identified.
- Live Gemini retest/transcription harnesses are explicitly outside the deterministic gate and require user authorization because they consume quota and may handle copyrighted source material.

### To do
- **Verify v15.14 against live output.** It ships from a three-way review with all gates green, but nothing in it has met a real Knowledge Base or a real deck. In order: a chapter carrying both an up-arrow and a down-arrow form of one lab (they must stay separate facts); a hand-corrupted `sourceQuote` comparator (must now be reported); a card transcribed then its photo removed (must NOT build); one full-resolution phone photo through the new downscale path, measured at 2 runs per card; one split-mode run on a real Davis PDF to confirm windowed pairing recovers questions past the old 12,000-character cliff.
- **Measure `kbQuoteOperatorsAgree` before promoting it.** It is WARN tier deliberately. Once a real corpus shows its false-positive rate on multi-column and tabular sources, decide whether pass 2 should discard on it. Same measure-then-act sequence de-hyphenation went through in v15.11.
- **`responseSchema` on the structured calls.** `responseMimeType` is set in eight places, `responseSchema` in none. It is a `generationConfig` field so it touches no frozen prompt, but it changes what the model returns — needs a real batch, which is why it was held back from 15.14.
- **Spot-check the 2 `partial` quotes** that appeared in the v15.11 rebuild (0 in the previous run). Most likely a chunk-seam artifact or a light paraphrase; 2 out of ~180 is noise, but `partial` is the one bucket that can indicate a genuine quoting problem rather than a layout one.
- **Watch transcription accuracy as card volume grows.** One deck transcribed clean at a single pass. That is one sample of one card type in good light; a drug card with dose columns is the harder case. Re-run with 2 runs per card after any change to `CARD_TRANSCRIBE_PROMPT`, and eye-check numbers on any card whose legibility is not `clean`.
- Confirm against a primary NCSBN source whether the 2026 Test Plan renames *Safety and Infection Control* to *Safety and Infection Prevention and Control*. The v4.2 patch claimed it; it could not be verified. `NCLEX_CATEGORY_LABELS` keeps the long-standing label until then.
- Supply real NCLEX-RN Test Plan activity statements to the generator, then promote Test Plan Alignment from WARN-only to a hard FAIL in the v4.2 gate.
- **Run a real batch after any generator change.** Every v15.8 and v15.9 bug came from live output; none was reachable from the synthetic tests.
- **B3 / B4** from the v15.7 brief are unstarted. B3a needs approval to edit two frozen extractor prompts.

### Under consideration
- *(nothing open)*

### Decided against
- **v16 — selective multimodal page ingestion. Still not being built.** Decided 2026-08-28; unchanged by v15.12. The cancellation's stated trigger — "a change of source material re-opens it" — fired one day later when flashcards entered, but it fired *narrowly*: cards needed a transcriber, not this spec's page-vision architecture. Sections 4–7 (evidence states, dual-track propagation, visual safety gate, two-signal router) remain unbuilt and unneeded. The original reasoning, preserved:

- **v16 — the original cancellation (2026-08-28).** The §11 benchmark was never run and is not needed. Its decisive row is "facts visible on the page but absent from the KB," and the sources this suite is actually fed — specialized, text-first nursing material rather than publisher textbook chapters — contain essentially no drug tables rendered as images, ECG strips, flowcharts or raster figures. §2's premise does not hold for that material, so vision has nothing to recover. "Build nothing" is one of the three outcomes §11 names, reached on better evidence than a 20-page pilot would have produced.

  Two notes so this does not get re-opened by accident. **A high `reordered` count is not a reason to revisit it** — two-column layouts scramble the text stream and inflate that bucket, but the model still receives the full text and still extracts the fact; only the verbatim quote fails, so the fact is marked unverified rather than lost. **A change of source material is** — if the inputs ever become real textbook chapters, the premise returns and §11 becomes the right first step again. The spec is kept for that case; nothing in it is approved.

  v15.10's instrumentation is not wasted: it was built to answer this question and it still answers the cheaper one (de-hyphenation) on every ordinary build. The opt-in composition probe stays in the app, off by default, as the cheap way to re-check the source-profile assumption.

---

## [15.14] — 2026-08-29

A correctness release, driven by three independent production reviews (Claude Code, ChatGPT, Gemini) rather than by new features. Nothing here adds capability. Every finding carried over from an external review was re-verified against the actual bytes before being acted on, and the ones that did not survive that check are recorded below so they are not re-raised next cycle.

The reviews turned out near-disjoint — roughly thirty real findings across three reviewers with almost no overlap. The useful lesson is that one review is not a review.

Gates: **678 assertions, 0 failed** (up from 568) · Babel transform clean · all 11 frozen prompt constants byte-identical. No prompt text changed at all this release, `CARD_TRANSCRIBE_PROMPT` included, so `Prompts.md` needs no regeneration.

### Tier 1 — integrity of the material itself

A defect here changes what the app reports as true, so these came first.

- **`kbFactKey` deleted the clinical operators.** The character class kept ASCII `<` and `>` but stripped `≤ ≥ ↑ ↓ +`, so "↑ BUN" and "↓ BUN" produced an **identical** merge key. `mergeLatteParts` then silently kept the first and unioned the *other* chunk's source pointer onto it — a fact citing the page that said the reverse. `CARD_TRANSCRIBE_PROMPT` rule 3 exists entirely to preserve arrows; the merge key threw them away one step later. The class is widened; `-` stays last so it remains a literal. The two spellings of each operator are deliberately **not** canonicalised into one: two copies of a fact is the safe direction.
- **Verbatim quote verification was blind to inverted comparators.** `kbNormForMatch` replaces `[^a-z0-9]+` with a space, so `"HR < 60"` and `"HR > 60"` both normalize to `hr 60`, and a quote with a reversed comparator verified cleanly against a source saying the opposite. `kbNormForMatch` is **not** touched — editing it would move which quotes pass in both directions and alter the pass-2 discard set. Instead `kbQuoteOperatorsAgree` runs *after* a quote has already been accepted, so it can only ever add a finding. **WARN tier on purpose:** this is the measure step, not the act step. The check can false-positive on a column or table span the same way `reordered` misses do, so pass 2 records but does not discard. De-hyphenation earned its promotion by being measured first; this gets the same treatment.
- **A removed card photo was still built into the Knowledge Base.** Transcripts were keyed on basename while `addFiles` de-duplicates on name+size+lastModified, so two photos sharing a name collided — and removing a photo never removed its transcript, while `cardChunks` reads every transcript. `cardFileId` now keys the transcript map, the file-chip React key, and the removal prune.
- **The flashcard review gate was a paragraph of UI text, not code.** Build was disabled on busy/apiKey/files alone, so it was clickable mid-transcription, on an unpaired back (which carries no condition name at all), on two fronts merged as a pair (`faces.length<2` cleared that), and on numbers the app had already flagged as unstable between identical runs. `cardChunkBlockers` blocks those; `cardChunkWarnings` passes front-only and uncertain, which are incomplete but sound. A review acknowledgement is now required, is cleared by anything that invalidates it, and is recorded in the transcript export.
- **Card facts could not be traced back to their photo.** Cards entered as a bare `flashcards`. On a 60-card deck that removes the only pointer making the required eye-check tractable. Queued chunks now carry the card number and source filenames.

### Tier 2 — availability, machinery, and spend

- **A cleared "Questions per batch" field hung the tab.** `Number('') === 0`, and `i += 0` never terminates: an infinite loop pushing empty arrays until the tab dies, taking all six tools' unsaved state with it. A typed letter gives `NaN`, where the loop exits immediately and produces **zero** batches, so the run reports success and extracts nothing. Split Q&A is the Davis-style path, so this sat on a primary workflow. Same bug class v15 fixed for `nclexChunkText` and missed here. Clamped at the input and, independently, inside the function.
- **`targetCount` had no ceiling**, so one keystroke could schedule ~99,999 generation calls. Both it and `chunkChars` now carry the ceilings their own markup already declared.
- **`itemRunPool` did not stop its sibling lane.** `Promise.all` rejected on the first throw while the other lane stayed inside its own loop, issuing calls — which defeated the QuotaStop path entirely, since only one of two lanes ever stopped. `e.partial` was also snapshotted at rejection, so anything the survivor finished afterwards was written and never surfaced: paid for twice over.
- **An aborted IndexedDB transaction hung forever.** No helper handled `tx.onabort`, and `kbLoadPersisted` never closed the handle on `req.onerror`. The promise never settled, `persistenceStatus` stuck on `'loading'`, and the save effect early-returns on `'loading'` — so the Knowledge Base silently stopped persisting for the rest of the session, with no error anywhere, and the user found out on reload.
- **Rate-limit backoff read a header the API never sends.** The `generativelanguage` v1beta endpoint returns the wait in the error *body* as a `google.rpc.RetryInfo` detail; the `Retry-After` branch had never once fired. Lifted into `geminiRetryDelayMs` and tested directly. A server hint is treated as a floor, never as licence to retry sooner than our own curve, and capped at 60s.
- **Case repair mutated React state in place.** `st.questions[ix]=fixed` wrote into the object already handed to `setCaseStudy`; the memoized exports recomputed only because `setIssues` happened to fire afterwards and happened to be in their dependency list.
- **Card photos had no size bound** against Gemini's ~20 MB inline ceiling. Downscaling is deliberately conservative, because this is an OCR path whose prompt says *never guess a number* and whose transcript is the trust boundary: nothing under 3 MB is touched, above it the long edge lands at 3000px at q0.92, and **every** failure path passes the original bytes through rather than erroring — HEIC decodes in Safari but not Chrome, and Gemini accepts `image/heic` directly. Treat those three constants as `CARD_TRANSCRIBE_PROMPT`-class: re-measure with 2 runs per card before changing them.

### Tier 3 — consolidation, provenance, and debloat

- **Printable worksheets left the app unstamped**, while the case generator stamped failed artifacts and refused to register them. The permissive generator was the one producing the sheet a student studies from. `caseValidationStamp` now takes an optional noun (case wording byte-identical), the worksheet is stamped, and a batch with structural errors no longer earns a Fact Inspector badge.
- **Three PDF page walks became one.** `kbSourceUnits` checked the abort signal and cleaned up each page; `nclexExtractPageRange` checked the signal but never cleaned up; `extractPdfTextSpaced` did neither, so Cancel was dead for the entire local read of a 900-page book. `pdfWalkPages` cleans up in a `finally` *after* awaiting `onPage`, which is what keeps the v15.10 composition probe seeing the operator list.
- **AI pairing saw only the first 12,000 characters** of each section, and its result replaced the regex pairing whenever it returned more pairs — so ~20 pairs could beat a weak 2-pair regex result while 180 questions vanished silently. It now walks the whole text in proportional windows (both sections run in question-number order, which is the premise of split mode) and merges by number with a seam overlap.
- **NCLEX dedup was quadratic** — one Set per run now, sharing its key with the batch form. **Four of five tool logs grew without bound** and rendered every entry as an index-keyed div; capped at 200 like the KB builder always was.
- **Condition ids had no uniqueness check** on either the build or the import path, so two names that slug identically produced duplicate React keys and made the second unselectable. Fact ids were already re-keyed for exactly this reason.
- **A single dense page was discarded outright** when it hit `MAX_TOKENS`: `kbSplitChunk` returned null for any single-unit chunk. It now falls back to a paragraph, then line, then character split, keeping the page pointer on both halves.
- **Dead code removed.** Both `destroyAllPdfDocs` unmount effects were unreachable — `App` keeps all six tools mounted for the whole session — and the function was cross-tool global besides, so had either component unmounted it would have destroyed the other's documents. The leak the Set actually had is fixed: `destroyPdfDoc` destroyed the proxy but never removed it. Anki's `chunkSz`/`overlapPg` were two permanent constants wearing a state hook. `nclexSleep` and `nclexId` were local re-implementations of `_sleep` and `uid`, and the sleep copy leaked one abort listener per chunk.
- **`callGemini` took ten positional parameters**, one inert since v15, so passing an `onMeta` meant three placeholder slots. Options object, with a guard that throws if anyone passes the old form.
- Smaller: the NCLEX picker now filters and de-duplicates like the drop zone always did; the page-count effect is stale-guarded and stops wiping page ranges the user just set; an inverted range says so; the fact drawer traps focus, which `aria-modal` was already claiming; three sibling parsers agree on digit width; a deterministic `MAX_TOKENS` failure is no longer retried twice; `itemParseAuditVerdict` actually implements first-verdict-wins; and `kbNormalizeImported` stopped counting conditions it went on to keep.

### Security

- **A deliberately narrow CSP.** `connect-src` is the one with value: the file makes exactly one network call, so this pins where model output could ever be sent. `default-src` and `script-src` are **not** set, on purpose — under `file://`, which is how this file is opened, `default-src` falls through to `worker-src` and would kill the pdf.js worker, and `script-src` would need `unsafe-inline` plus `unsafe-eval` anyway. `object-src`, `base-uri` and `form-action` are locked because none of them is used at all.
- **Every SRI pin re-hashed against its CDN.** All eight match. The shared DOMPurify hash across cdnjs and jsDelivr was an *assumption* until now — if it had been wrong, the no-downgrade fallback was dead code and a cdnjs outage would have halted the app in exactly the scenario the fallback exists for. Both serve 29,209 identical bytes. Re-run that check on any version bump.
- `.gitattributes` added. Windows autocrlf was rewriting the working copy to CRLF on checkout, stash, and merge, which breaks `latte-tests.js` instantly and silently — every span anchor is written with `\n`, so extraction throws and it reads as a wholesale regression rather than a line-ending problem.

### Deliberately not done

- **`responseSchema` on the structured calls.** The right idea — the app constrains the MIME type but not the shape, then leans on prompt text plus `extractJSON`. But it changes what the model returns, and the standing rule is that a generator-pipeline change needs a real batch. Shipping it unverified is what that rule exists to prevent. Next release, with a live run.
- **Per-operation token budgets — withdrawn as wrong.** `maxOutputTokens` is a ceiling, not a reservation: you are billed for actual output, so lowering it saves nothing and only truncates earlier. On Gemini 3 thinking shares that budget, which makes a lower ceiling strictly worse. The existing 65,536 is already correct.

### Review findings rejected on verification

Recorded so they are not re-raised. Each was checked against the bytes.

- **"`gemini-3.1-pro-preview` is invalid and returns 404; downgrade to `gemini-2.5-*`."** False, and acting on it would break Pro and regress Flash from 3.7. It is the current Pro path; the reviewer that raised it was contradicted by another reviewer's own citation. A knowledge-cutoff artifact — the same failure mode already recorded for `thinkingLevel`.
- **"`caseSplitValue` corrupts `120/80 mmHg` into `unit:"/80mmhg"`."** False. It has exactly one call site and is fed only tokens from `CASE_CLINICAL_TOKEN_RE`, whose blood-pressure alternative carries no unit part, so `"120/80 mmHg"` tokenizes as `"120/80"` and the BP branch handles it correctly. Analyzed in isolation without tracing the call site.
- **"`ngSpliceSection` suffers offset corruption after the first splice."** False. It does `indexOf` on the old section's *content*, recomputed per call — it stores no offsets. The suggested regex replacement would also have discarded the "return null if ambiguous, leave the worksheet untouched" property v15.8 added deliberately.
- **"There is no in-repo testing harness; build one in Vitest."** False — `latte-tests.js` exists and runs clean. The proposed replacement also requires the forbidden build system.
- **"SSE `\r\n` handling corrupts JSON."** Non-issue; `line.trim()` already strips a trailing `\r`.
- **"`text +=` in PDF extraction is an O(n²) memory disaster."** Overstated — V8 uses rope strings. The real defect in that function was cancellability, which that reviewer missed.
- **Bundler / module split / backend / Interactions API.** All four are standing non-goals, and two reviewers proposed them anyway. The project note predicting exactly that is doing its job.

---

## [15.12] — 2026-08-29

Flashcard ingestion. Photographs of printed nursing flashcards become LATTE facts, through a transcription pass that the rest of the pipeline never has to know about.

### Why this is not v16

v16 was cancelled on 2026-08-28 because text-first specialized PDFs lose nothing to a text-only parser. **That is still true and v16 is still not built.** What changed is not the verdict — it is that a *new source type* entered the picture. Davis-style flashcards are photographs: no text layer at all, so there is nothing for `pdfLayoutText` to extract and nothing for the v16 debate to be about.

The cancellation record named exactly this trigger — "a change of source material re-opens it" — and it fired as written. It also fired *narrowly*: this release is a card transcriber, not the spec's selective page-vision architecture. No router, no five-state evidence model, no `visualGrounded`, no dual-track propagation, no deterministic visual safety gate. None of that was needed, for one reason given below.

### Added

- **Flashcard photos are a source type.** The Knowledge tab accepts `.jpg/.jpeg/.png/.webp/.heic/.heif` beside PDFs and decks.
- **Pass 1 — transcription.** Each card image becomes a structured, verbatim transcript: enumerated section keys with the printed heading kept alongside, one array entry per printed bullet, and a separate list of every clinically-meaningful number. `CARD_TRANSCRIBE_PROMPT` is new surface and freely tunable — it is *not* one of the 11 frozen constants — but its rules are load-bearing and pinned by the harness: never guess a number, never expand an abbreviation, preserve symbols exactly, keep an open enum for unrecognised headings.
- **Pass 2 is the extractor you already had.** The transcript enters the queue as ordinary source text, so `KB_EXTRACTION_PROMPT` runs unchanged and byte-frozen.
- **A review step between them.** Transcripts are shown before anything is built, with the numbers pulled into their own list to be checked against the card by eye, and legibility flagged per section. Optional repeat runs diff a card against itself and report anything that changed.
- **Front/back pairing on category + card number.** Not cosmetic: a Davis back face carries the running header and card number but **no condition name**. A back extracted alone produces facts with nothing to attach them to. Faces merge front-first so the condition name leads.
- **`cardTranscribe` profile row** — Flash at low thinking. Reading printed text off a photograph is transcription, not reasoning.

### Why this stayed small

Because pass 2 reads text, **the existing matcher verifies its quotes with no new machinery.** A quote taken from a transcript passes `kbQuoteInSource` exactly as a quote from a PDF does — verified in the live app, along with a fabricated quote correctly failing. That single property is what let sections 4 through 7 of the v16 spec stay unbuilt.

### The cost of the design, stated plainly

**The transcript is the trust boundary.** If pass 1 misreads `>3 cm` as `>8 cm`, pass 2 grounds against the wrong transcript flawlessly, the auditor agrees, and every downstream check passes. Nothing after pass 1 can catch it.

Repeat runs measure *self-agreement*, which is not accuracy — a model can misread the same digit identically every time and look perfectly stable. That is why the numbers are surfaced for a human eye check rather than a green tick, and why the panel says so on screen.

### Notes

- **First real cards transcribed clean on a single pass**, including a rotated photograph on a patterned background, a two-column back face, dilation thresholds in cm, and an `↑` before a lab value.
- **Vision fixes the reading-order problem here.** A two-column card back is the layout that produced v15.11's 107 `reordered` quote misses on PDFs. A model reading the image follows column order correctly, so that failure mode does not carry over to card sources.
- **Known and inherited, not new:** `kbNormForMatch` collapses newlines, so a quote spanning two *adjacent* bullets also verifies. Consecutive PDF lines have always behaved this way; the matcher was never line-aware. Fixing it would move which quotes pass on every existing source, so it is documented rather than changed.
- Harness 547 → 568 assertions. No prompt constant was touched.

---

## [15.11] — 2026-08-28

Acts on what v15.10 measured. One release cycle, one number, one decision.

### The measurement

A real cardiovascular chapter — 6 chunks, 362 facts, audit pass on — produced **190 failed quotes**:

| Reason | Count |
|---|---|
| line-break hyphenation / ligature | **83** |
| reading order (columns / tables) | **107** |
| partial | 0 |
| absent | 0 |
| too short | 0 |

**The zero row is the finding.** Across 190 verification failures, not one quote was fabricated or paraphrased. Every single failure was a typesetting artifact — a hyphen at a line break, or a two-column text stream. The extraction was never the problem; the matcher was reading a mangled source.

### Changed

- **De-hyphenation promoted into `kbQuoteInSource`.** `kbDehyphNormForMatch` shipped in v15.10 wired only to the classifier, precisely so the payoff could be measured before the policy moved. It has been, so it moves: 83 quotes per chapter stop being reported as unverified.

  The fallback is **strictly additive** — the plain normalized match runs first and returns on success; the de-hyphenated comparison is consulted only after a failure. It can turn a FAIL into a PASS and never the reverse. That property is load-bearing, because pass 2 *discards* a fact whose quote fails, and a matcher that could newly fail a previously passing quote would silently shrink the knowledge base. Do not collapse it into a single de-hyphenated comparison.

  It also cannot fabricate a match across records: de-hyphenation rejoins a token broken by a line break, never reorders, and never bridges two rows of a table. Asserted in the harness against a two-drug table.

- **Reading-order failures are left alone, deliberately.** The remaining 107 come from multi-column layout — all the words are present, hundreds of characters apart in the stream. Those facts are extracted correctly; only the verbatim proof fails. No matcher loose enough to accept them is safe for doses (v16 spec §4). Accepted as a known provenance cost, not a defect.

### Fixed

- **The diagnostics rollup mixed two populations under one label.** Pass-1 misses and pass-2 audit discards were counted into a single `byReason` object, rendered directly beneath the sentence reporting the *first-pass* count. A real build read "182 first-pass quote(s) could not be located" and then a breakdown summing to **190** — the extra 8 being that run's audit discards. The numbers were correct; the label was wrong, and the discrepancy was only visible on a build that had both misses and discards. They now roll up separately, each printed under the number it reconciles against.

- **A clean run rendered nothing at all.** Zero unverified quotes produced no line, which is indistinguishable from the panel being broken. It now says so explicitly.

### Added

- **`dehyphSaved`** — a count of quotes that verified *only* via the fallback, shown in the panel and included in the diagnostics export. It makes the fix visibly earn its keep, and would make it visible if it ever stopped working.

### Notes

- **The `hyphenation` bucket is now a regression detector.** `kbClassifyQuoteMiss` still diagnoses the *plain* match, and since this release it is only reached for quotes that failed plain **and** de-hyphenated. The bucket therefore cannot fire unless the matcher and the classifier have come apart. Do not "fix" a future non-zero reading by pointing the classifier at the promoted matcher — that would delete the signal.
- Harness 538 → 547 assertions. The v15.10 assertion pinning `kbQuoteInSource` as byte-identical was replaced, not deleted: the property under test is now "strictly additive" rather than "unchanged."
- No prompt constant was touched.
- **Confirmed on a live rebuild of the same chapter.** `hyphenation` collapsed to **0**, the regression detector stayed silent, and **77 quotes verified only via the fallback**. First-pass misses fell **182 → 97**; audit discards fell **8 → 3**, meaning five recovered facts that had been thrown away for a line-break hyphen are now retained — the fix recovered content, not just reporting.

  The cross-run agreement is the part worth keeping. v15.10's classifier predicted 83 of 190 failures (43.7%) were hyphenation-fixable; v15.11's fallback rescued 77 of 177 (43.5%) on an independently generated set of quotes. The diagnostic was an accurate predictor of the repair, which is the evidence that the measure-then-act sequence worked rather than got lucky.

  Both rollups reconciled against their own headline (97 = 95 reading order + 2 partial; 3 = 3 reading order), confirming the mislabelled-rollup fix.
- **Still zero `absent` across both runs.** Roughly 370 quotes over two independent builds, no fabricated citation in either. The residual 95 reading-order misses are the accepted structural cost of a two-column source.

---

## [15.10] — 2026-08-20

Instrumentation for the v16 decision. No behavior changed: `kbQuoteInSource` is byte-identical, the pass-1/pass-2 quote asymmetry is untouched, and no prompt constant was edited. This release only retains and labels what was previously counted and discarded.

### Why

v16 has been blocked on the 20-page benchmark in `docs/history/Nursing-Study-Suite-v16-spec.md` §11, and v15.9 could not answer its two most decision-relevant rows.

The spec's §4 splits quote-verification failures into two populations that argue in opposite directions. *Hyphenation and ligature* failures are fixable by normalizing the matcher — cheap, no vision. *Column-major reading-order* failures are the ones the spec says only seeing the rendered page can fix. Which population dominates decides whether v16 gets built at all. `quoteMiss` was a single integer, and the quote strings were thrown away, so the split could not be measured.

### Added

- **Quote misses are retained and classified** into `tooShort · hyphenation · reordered · partial · absent`. `kbClassifyQuoteMiss` labels every pass-1 miss and every pass-2 discard; the panel shows the rollup under the existing unverified-quote line. `tooShort` is a bucket rather than a silent drop specifically so the reasons reconcile with the count printed beside them.
- **`kbDehyphNormForMatch`** — the de-hyphenation candidate (line-break hyphen joining, ligature folding, soft-hyphen and superscript stripping), implemented but wired **only** to the classifier. This measures what promoting it would buy without moving the pass/fail line. Promotion is a one-line change once the numbers justify it.
- **`kbTextQuality` now names which pages are sparse** via an additive `perPage`. The four aggregate fields are unchanged — they are load-bearing for the scanned-source warning.
- **Opt-in page composition probe**, off by default. Counts raster ops, vector path ops, paint ops and text runs per page, and subtracts the document's own median so running heads, borders and logos cancel themselves out. This is §7's `repetitiveDecoration` term, and nothing routes on it — no thresholds, no vision, no page leaves the machine.
- **Diagnostics export (JSON)** — run config, per-chunk stats with page ranges, classified misses, per-page text quality, and the composition probe. The panel is a scroll box the next build discards, and §11 stages this run into a 50–100 page calibration set later, so the numbers have to outlive the session.

### Changed

- The diagnostics panel's note said diagnostics are "never written into … any export." A diagnostics export now exists, so it reads "any study artifact" and warns that the file quotes the source. `LATTE-Extraction-Diagnostics*.json` is gitignored — it carries verbatim copyrighted text.

### Notes

- Harness 505 → 538 assertions.
- **The v16 spec's §7 was wrong about the pinned build, and is corrected.** It listed `paintJpegXObject` among four raster operators "verified present" in pdf.js 3.11.174. It is not in the OPS table — JPEGs arrive as `paintImageXObject` — and the claim was evidently written from recall rather than checked. The spec also omitted the Repeat, Group and SolidColorImageMask variants, which is how tiled figures and scanned pages actually paint; counting only the singular forms would have undercounted precisely the pages the probe exists to find. Found by exercising `kbPageComposition` against the live `pdfjsLib.OPS` table in the browser.
- **The benchmark has not been run.** This release makes it answerable; it does not answer it. Next step is one dense pharmacology or cardiac chapter with the audit pass on and **chunk size at or near the 6,000-char floor** — at the 30,000 default a chunk spans 10–15 pages and averages prose, tables and diagrams into one number that means nothing.

---

## [15.9] — 2026-08-20

A correctness release with no new features. Every item came from either a two-reviewer production audit or a real generation run; none was reachable from the synthetic tests.

### Fixed
- **The worksheet repair splice could corrupt the worksheet.** `String.replace(str,str)` expands `$$`, `$&`, `` $` ``, `$'` and `$n` in the replacement, and the replacement is model-generated text — a repaired item containing `$&` grew a 99-char document to 147 by splicing a section into itself. It also wrote to the first match anywhere in the document. Now an index-based splice bounded to the located section.
- **A quota stop discarded verdicts already paid for.** When a lane threw `QuotaStop`, `Promise.all` rejected, the caller's assignment never ran, and every audit the other lanes had completed was dropped. Partial results now travel out on the error.
- **Ordering-step lists destroyed answer-key parsing.** PART 4's entry for an Ordering question carries its own numbered step list — the prompt asks for "one line per step" — restarting at 1 at question indentation. Each step parsed as a new question block, and because the lookup Map keeps the last match, an ordering step silently replaced question 1's real entry. Reported as "14 numbered entries" for 10 questions with Q1 missing its ANSWER line, across multiple runs. A block now starts only where the number ascends.
- **Comma-grouped and trailing-zero values compared wrongly.** `"7,000 mL"` tokenized as `"000 mL"`, a token that can never match source text, so a correctly grounded Parkland calculation was reported as fabricated every time. Separately `"8.0 g/dL"` did not match a source saying `"8 g/dL"` — while the terminology linter simultaneously asked for the shorter form, so following a style rule silently decided whether grounding passed. Numbers now canonicalise on both axes.
- **`instantiated` forbade the values an unfolding case exists to show.** A urine output of 22 mL/hr against a cited "maintain 30-50 mL/hr" target is the clinical point of a deterioration stage, and is grounded in the threshold precisely because it violates it. Now a warning naming both readings; a value with no threshold in any cited fact remains an error.
- **Rationales were double-jeopardied.** A datum accepted as case data was then rejected in every rationale that reasoned about it, because each rationale was audited against its own fact subset. A datum cites the facts that establish a value; a rationale cites the facts that support its reasoning. Rationales may now reference values the case itself presents as validated data — a datum that failed its own audit contributes nothing.
- **Calculation answers were checked against option labels**, and **rotated PDF text broke per glyph** (`transform[0]` is 0 for 90-degree text and `??` does not default 0). Anki lint and the unsafe-abbreviation scan now **recompute when you edit a card**, which they never did. `paParseTiers` no longer dumps the whole analysis into the Tier 1 box when the model writes `### TIER 2`.

### Changed
- **Both generators size themselves to the facts they have.** They checked that facts existed, never that there were enough. Three case runs generated 12 questions from 6, 8 and 13 facts — 0.5 to 1.1 per question, against the NCLEX generator's own `factsPerQ` default of 3 — so the model had nothing left to cite and reached forward into unrevealed stages. The case generator now names a shape that fits ("8 fact(s) supports about 4 grounded question(s) … Try 2 stage(s) × 2"), recomputed live. NCLEX batches shrink to what the pool can ground rather than letting the model invent the difference.
- **Body weight is explicitly permitted** for weight-based calculations with no supplied weight, presented as case data. A Parkland question is impossible without one, so the model had to invent it and was then errored for inventing it.
- **PDF documents are released on unmount**, and `ngParseCited` accepts bracket-less citations, which had been silently degrading cross-batch dedup.

### Notes
- **The v15.8 coverage fix is confirmed on real output.** Live runs report 18/30 and 23/30 where the metric had been structurally incapable of anything but 0.
- A two-reviewer audit produced 12 findings. Five were real and are fixed above; two "Critical" findings were verified as **not bugs** (a claimed `workRaw` race has no `await` between read and write, and the claimed IndexedDB wipe cannot occur — the persist effect early-returns while loading and the KB is set before the status flips), and four proposed fixes would have introduced regressions, including one that would have created the data-loss bug it claimed to prevent.
- Harness 386 → 505 assertions.

---

## [15.8] — 2026-08-20

First release driven by real usage rather than fixtures. Every item below was found by running the two generators against a live Knowledge Base; none was reachable from the synthetic tests.

### Fixed
- **Fact coverage was structurally always zero** (pre-existing since v15). A real 50-question run reported `Fact coverage: 0/122` — arithmetic, not a bad batch. The grounding adapter asks for `[fact-N]` in PART 1 concept names; `NCLEX_GEN_PROMPT` asks for C-numbers in PART 4; nothing asks for fact IDs in Parts 3/4, which is exactly where v15 narrowed the scan. `ngCitedFactIds()` now maps C-number → fact IDs through PART 1 and resolves what Parts 3/4 actually cite. No prompt change.
- **A malformed `DISTRIBUTION:` line silently disabled its own check.** One batch emitted the distribution as prose instead of the required bracketed shape; both regexes missed, every comparison loop iterated over nothing, and the batch reported 0 errors. The self-report check turned itself off on precisely the output it exists to police. It now warns that the counts could not be checked.
- **A repaired item kept displaying its pre-repair verdict.** The panel showed `FAIL — DISTRACTOR LENGTH` for an item the log had already reported as rewritten. New `REPAIRED` status, deliberately neither PASS (never re-audited) nor FAIL (no longer the shipped text), in both generators and the audit-trail export.

### Changed
- **The item audit defaults to Flash**, not Pro. A cost decision, not a quality one, and the comment says so: a real free-tier key exhausted its Pro allowance after ~26 calls, and the audit runs once per MCQ. Thinking stays high. One click restores Pro.
- **Audit calls are paced for free-tier limits.** Pool width 3 → 2, retry budget 1 → 3, and an early stop after two quota failures that explains the situation in plain language instead of grinding through every remaining item. `neia-retest.js` gains `--rpm` for the same reason. Note this helps a per-minute rate limit; a per-day allowance needs fewer calls or a cheaper tier.

### Notes
- **The audit gate is now measured, not assumed.** A full test–retest run (10 fixture items × 3, plus a 6-call top-up) produced **zero verdict flips**, zero false fatals on the sound items, and both seeded defects caught and correctly named in all three runs. No criterion warranted demotion, so the cutoffs and severities stand.
- `neia-retest.js` no longer counts a failed call as a changed verdict, and separates genuine verdict instability from label drift on a stable verdict.

Harness 356 → 386 assertions.

---

## [15.7] — 2026-08-20 — item quality for the NCLEX Generator

The v15.6 work gave the Case Study Generator deterministic checks and an independent audit. The NCLEX Generator — the suite's primary item producer — still had neither: its eleven-criterion gate ran *inside* the authoring call and reported itself on the `DISTRIBUTION:` line. "Never report compliance you have not verified" is unfalsifiable when the only witness is the thing being checked. v15.7 closes that.

- **`validateNCLEXWorksheet` (B1c).** Deterministic, no API calls. Parses the worksheet and checks what the model asserts about itself: question/answer counts against the batch size actually requested, a Why line for every option, truncation, and — the important one — whether the `DISTRIBUTION:` counts match the items really present. A mismatch is an **error**. Also runs the shared terminology lint and MCQ heuristics over each item.
- **One `itemAudit` profile, not one per tool (B1a/B1b).** `casesAudit` → `itemAudit`, labelled *Item quality · audit*. The payload is a rendered item and the criteria are the same regardless of which tool authored it, so two rows would be two places to drift. `caseAuditPayload` now delegates to a tool-agnostic `itemAuditPayload`. Saved v15.6 profiles are migrated on read so a customised model choice does not silently revert.
- **Worksheet MCQs route through the auditor (B1d).** Same pipeline and same order as the case generator: author → deterministic validation → audit (pool of 3) → repair → re-validate. Errors block the audit, exactly as they do for cases. Repair splices the rewritten item back into the worksheet text and **carries the original Strategy and Tags lines through verbatim**, so a repair cannot invalidate the distribution the worksheet just asserted; if the item cannot be located unambiguously the worksheet is left untouched.
- **Provenance stamp (B2).** `latteProvenanceStamp()` records the generator model and level, the auditor model and level, the criteria version (`LATTE_STANDARDS_VERSION`), and the Test Plan version. Captured at run time, because per-tool profiles can change between generating an artifact and exporting it — and because intra-rater consistency was never measured, so two runs of one configuration may not agree. Audit trail only, never the student-facing worksheet.
- **Anki unsafe-abbreviation lint (B5).** A `SAFE TRANSCRIPTION` directive in the prompt plus a code-side scan of generated cards for `q.d.`, `QOD`, `IU`, bare `U`, trailing zeros, and missing leading zeros. **WARN tier, kept out of `lint`** so flagged cards stay exportable. The preferred-vocabulary half (client/PHCP/UAP) is deliberately excluded — cloze cards test source recall, not NCLEX register, and rewriting mid-cloze risks breaking the deletion span. The authority here is medication-safety practice, which the NEIA reference reproduces rather than originates; this does not claim NEIA validates flashcards.

**The file is now `Nursing-Study-Suite v15.7.html`.** Both harnesses auto-detect any `Nursing-Study-Suite*.html`, so future version bumps need no code change.

`Prompts.md` regenerated from live bytes and extended: `paBuildExtractPrompt` was stale by 592 chars (the v15.6 Stage 1 carve-out had never been documented), and the Case Study Generator and item-quality auditor now have sections of their own.

Harness 307 → 356 assertions.

#### Not done, and why

- **The test–retest gate was not run.** It needs a live API key and ~30 calls. Every heuristic cutoff (`CASE_LEN_RATIO_*`, `CASE_JACCARD_DUP`) and every criterion severity therefore remains **provisional** — set from the brief's placeholders, not from measured flip data. Run `neia-retest.js` and tune before trusting any of them.
- **B3** (extractor item-quality scan), **B4** (Needs Review queue), **B6** (strict dual audit), **B7** (Test Plan alignment) are not started.
- **A2 and A3 needed no work** — both had already shipped in v15.6. The v15.7 brief was written against a stale copy of the file.

---

## [15.6] — 2026-08-20 — NEIA hardening for the Case Study Generator

Implements the v15.6 brief in full — all eight items.

Evidence tiering is enforced in code comments throughout: `[NEIA-VALIDATED]` for anything the rubric states, `[NEIA-DERIVED]` for our operationalization of a validated criterion, `[LATTE-HEURISTIC]` for our own inventions. No published reliability figure is cited as a property of this build — the June study tested five OpenAI and two Anthropic configurations and zero Gemini.

- **Terminology linter (item 1).** `NEIA_TERMINOLOGY_RULES` + `neiaTerminologyScan()` flag `patient`→`client`, `doctor/physician`→`primary health care provider`, and the unsafe abbreviations and decimal forms from Appendix A's Terminology Reference. **WARN tier only** — the rubric's Terminology subcategory carries no stop criterion. Scoped strictly to model-authored text: never runs over `sourceQuote`, the fact packet, or Priority Analyzer Stage 1 output.
- **`instantiated` support type (item 2).** New enum member plus `caseParseThreshold()`, which parses `<`, `>`, `≤`, `≥`, "less than", "below", "under", "at least", "no more than", and `a–b` ranges out of a cited fact. A value absent from its cited facts is now an **error** for `direct`/`combined`/`inference`, and for `instantiated` it must satisfy a threshold an actual cited fact states. This resolves a standing contradiction where the prompt forbade inventing vital-sign values while the validator only warned about them.
- **Deterministic item heuristics (item 3).** `caseItemHeuristics()` measures option-length ratio, stem/key lexical overlap, option Jaccard similarity, and negative stem construction on MCQ items. All findings are warn-tier and carry their measurements. **Every threshold is a LATTE heuristic, not a NEIA number** — the rubric names no ratios.
- **Case-level NEIA audit pass (item 4).** The Case Study Generator now runs a second review call per single-best-answer MCQ, checking the rendered item against the same eleven stop criteria the NCLEX generator got in v4.2. Key design points:
  - **The auditor is blind to grounding.** It receives the case exactly as the student sees it through the item's stage, built by truncating the case and reusing `caseToMarkdown()`, then cutting at the worksheet/answer-key page break. No fact IDs, no source quotes, no fact packet, no `supportType`, no prior audit output. Cutting at the renderer's own boundary means a future answer-key field cannot leak into the payload by accident.
  - **Answer-accuracy failures are never auto-repaired.** It is the only criterion where the reviewer overrules a keyed answer with no reference standard, and it sits in the AI's second-weakest measured domain. Those are surfaced for the user; every other failure routes to one repair round.
  - **`REVIEW` is a first-class verdict,** and unparseable output defaults to it rather than to PASS. Both rater types in the June study misclassified ~86–88% of moderate-quality items, nearly all by rating them upward.
  - **A `FAIL` naming Test Plan Alignment is downgraded to a warning in code,** not merely forbidden in the prompt. No Test Plan document is supplied, so that criterion can never disqualify an item.
  - Bounded concurrency (width 3) with a working abort path; code validation runs first so a structurally broken case never consumes audit calls. New `casesAudit` profile row defaults to Pro + high reasoning — applying a rubric to a rendered artifact is a judgment task, not a grounded extraction task.
  - **No total score, percentage, or quality band** is computed or displayed anywhere.
- **Operationalized difficulty (item 5).** `foundational`/`exam`/`advanced` previously had no behavioral contract — the level was interpolated bare into the prompt. Each level now carries a cognitive and distractor construction spec, and every level emits the same ceiling: difficulty rises through cue integration, competing priorities, and near-miss options, never through trivia or convoluted language. That asymmetry is deliberate — NEIA's Difficulty subcategory has no stop criterion but Stem Relevance does, so hard is permitted and out-of-scope is fatal. `caseDifficultySignals()` then validates structural signatures the model cannot relabel after the fact: cross-stage citation of revealed data, near-miss distractor density by fact tier, and required CJMM skills. Warn tier — a difficulty shortfall is a quality signal, not a broken artifact.
- **Priority Analyzer Stage 1 carve-out (item 6).** Rule 4 now distinguishes adding content (banned) from classifying content already present (permitted), resolving its conflict with the FLAGS block. CRIT-LAB gains a caveat that its ranges are heuristic buckets, not universal thresholds — a dialysis K+ or a therapeutic INR presented as this client's baseline is not critical.
- **UI copy fix (item 7).** Tier 3 was described as the distractor pool; distractors are built from contextually plausible near-misses at any tier. No logic change.

- **Gemini test–retest harness (item 8).** `neia-fixture.json` (10 fixed MCQs — 2 sound, 2 with a single injected defect each, 6 borderline) plus `neia-retest.js`, which runs each item N times under identical settings and reports verdict flips, per-criterion flips, false fatals on the sound items, missed defects on the seeded ones, answer-accuracy and distractor-plausibility disagreement, and latency/token cost. Any criterion that flips across identical runs is a demotion candidate: FAIL → WARN until it stabilises. This is also the run that will set item 3's provisional cutoffs.
  - **It measures; it does not decide.** Nothing it reports may be compared to a published ICC or accuracy figure — the June study tested zero Gemini configurations and lists intra-rater reliability as unmeasured.
  - The **borderline six are excluded from every accuracy rate** by design. They exist to confirm the gate does *not* discriminate at the moderate/high boundary; scoring them would mean tuning toward the exact band the published data says is unreliable.
  - The runner extracts the real prompt builders from the shipped HTML by anchor, never a copy. Built-ins only, key read from `GEMINI_API_KEY` and never written to the report. It costs live API calls and is deliberately **not** wired into `latte-tests.js` — but the fixture's shape and its compatibility with the shipped audit path *are* asserted there, so it cannot rot silently.

Harness 98 → 307 assertions (356 as of v15.7). `Prompts.md` regenerated from live bytes (its `NCLEX_GEN_PROMPT` section was still v4.1 after the v15.5 bump).

---

## [15.5] — 2026-08-20

### Added
- **SRI `integrity` pins on every CDN script tag.** All eight tags — React, ReactDOM, Babel, marked, pdf.js, JSZip, and **both** DOMPurify tags (cdnjs and the jsDelivr fallback inside `document.write`) — now carry a `sha384` hash computed from the bytes each CDN actually served. The two DOMPurify hashes are identical, confirming jsDelivr serves the npm dist bytes verbatim as the v15.3 comment claimed.
- **NCLEX generator prompt v4.1 → v4.2**, adapting the NEIA Scoring Tool (Simms, Hensel & Kumar, *Nurse Educ Pract* 93:104804, 2026):
  - **NCSBN terminology block** — `client`/`prescription`/`order`/`primary health care provider`/`UAP` in model-authored text, plus error-prone abbreviation and decimal-formatting rules. Explicitly scoped so it never overrides the ANCHOR RULE: verbatim source quotations keep their own wording.
  - **Eleven-criterion item-quality gate** in FINAL VERIFY, MCQ-only, emitting `gate=PASS/FAIL` per item. Criteria are written in the prompt's own voice, not reproduced verbatim — the rubric is Elsevier-copyrighted and this repo ships GPL-3.0.
  - **Bias check** — the prompt library previously had zero coverage of bias, equity, or cultural language.
  - **Five distractor tests** (length, plausibility, distinctiveness, clarity, consistency) and a content-blind **answer integration test** that explicitly forbids "make the key shortest" as a fix, since that just substitutes one test-wise cue for another.
  - **`NCLEX_CATEGORY_LABELS`** — category IDs are now documented as internal version-stable identifiers with official display labels held in a separate versioned map, so the enum never has to be renamed and existing Anki tags never orphan.

### Changed
- **Stem rule no longer mandates padding or demographics.** Was "2-4 sentences" with required patient age and history; now "shortest clinically sufficient scenario" with detail included only when it changes the clinical decision. The old rule pushed toward the exact gratuitous demographics the bias criterion penalizes.
- **Negatively constructed stems are now prohibited** ("which is NOT", "all are correct EXCEPT", "least likely"), with explicit carve-outs for the legitimate "requires intervention" false-response stem and for "least restrictive" as clinical content.
- **Honesty check no longer demands a defect.** Was "if you pass all 10 with zero revisions you have rubber-stamped"; that instructed the model to manufacture a finding whether or not one existed. The disclosure fallback — name the two weakest options and justify them — is kept.
- **Part 2d is now explicitly grounding-only**, since it runs before any text is rendered and structurally cannot assess clarity, integration, or bias.

### Notes
- **Test Plan Alignment is WARN-only in this build.** No Test Plan document is supplied to the model, and neither source paper reproduces the activity statements — Appendix A only links out to NCSBN. A gate that FAILs on an unverifiable criterion would reject every item or induce fabricated statements, so the criterion warns and never fails. The other ten stop criteria fail hard.
- Harness grew 69 → 98 assertions.

---

## [15.4] — 2026-08-14

### Fixed
- **Knowledge Base now uses the app's layout-aware PDF extractor.** `kbSourceUnits` had been flattening each page with `tc.items.map(x=>x.str).join(' ')`, merging table rows into their neighbours, while the coordinate-aware extractor already existed 40 lines away and was used only by the NCLEX Extractor. Both now share `pdfLayoutText()`.

### Added
- **Scanned-PDF detection.** `kbTextQuality()` probes the text layer and warns *before any API call* when a file yields little or no text (avg < 100 chars/page, or ≥60% of pages under 50 chars). Previously such files silently produced an empty Knowledge Base.

### Changed
- Default Flash model → `gemini-3.7-flash` (GA 2026-08-13). Same endpoint, same lowercase thinking levels, same 64K output ceiling. Pro default unchanged — no Pro successor has been announced.

---

## [15.3] — 2026-07-24

### Added
- Rationale-level numeric entailment auditing — the audit now runs where fabricated values actually live, in the text arguing an answer.
- Rationale `supportType` enum validation, closing a case where drifted casing produced a misleading required-factIds error.
- Warnings for missing `supportType`, `availability`, and `condition` fields.
- **Knowledge Base replace guards.** Building or importing over a non-empty KB now requires explicit confirmation showing condition and fact counts. Both paths previously replaced wholesale and overwrote IndexedDB, silently destroying prior work across sessions.

### Changed
- SATA questions with more than 4 correct answers are now an **error**, not a warning — the prompt states the 2–4 range explicitly. (Corrects a false claim in the 15.2 notes.)
- `exportAsPdf` wraps its `win.document` read so exotic popup blockers fall back to iframe printing.

---

## [15.2] — 2026-07-24

### Added
- **Numeric value-entailment auditing.** Unit-bearing values in case data are checked against the cited facts' text and source quotes, unit-normalized both directions. Warn-tier by design: instantiating a sourced threshold legitimately trips it.
- Validator structural contracts: MCQ exactly-one-correct, SATA minimums, Ordering as a full permutation of option labels, sequential stage numbering, condition echo, and supportType/availability enum checks.
- **`latte-tests.js`** — standalone dependency-free regression harness. Extracts live functions from the shipped HTML so tests can't drift from the code.

---

## [15.1] — 2026-07-24

### Security
- **Removed the DOMPurify 3.0.8 downgrade path.** The suite now loads 3.4.12 from cdnjs, falls back to the *same version* on jsDelivr, and if both fail halts with a visible error before the app can render anything unsanitized.

### Added
- Warn-tier qualitative clinical-term scanning in case narrative prose ("becomes hypotensive", "appears confused").
- Registry provenance split — stage clinical data and per-question rationales now get separate entries, so the Fact Inspector no longer claims every stage fact was used in every question.

### Changed
- Case prompt: replaced an allowed-narrative example that was itself an assessment finding.

---

## [15.0] — 2026-07-24

### Fixed
- **App-wide crash on every completed NCLEX-generator allocation run** — `showUncov` was rendered but declared in the wrong component, so the root error boundary wiped all six tools.
- **PPTX ingestion** — decks were split on a regex that never matched slide markers, collapsing every presentation into one mislabeled unit.
- Extractor freeze when Chunk Size was cleared (infinite loop on a zero stride).
- Two validator regexes whose trailing word boundary made `%` and `contraindicat` unmatchable — silently exempting the exact values they existed to catch.
- Abort now cancels in-flight requests, retries, and sleeps rather than only skipping future chunks.

### Security
- Mitigated **CVE-2024-4367** (pdf.js arbitrary JS execution from a crafted PDF) via `isEvalSupported:false`.
- DOMPurify 3.0.8 → 3.4.12; `crossorigin` on all CDN scripts.

### Added
- Per-tool error boundaries, so one tool's crash no longer erases the others' state.
- `destroyPdfDoc()` releases pdf.js worker memory when files are removed.
- Separate model profile for the Priority Analyzer's harvest stage.

### Changed
- Coverage metrics now count only student-facing output; question dedup uses full text; stable question IDs; unified clipboard handling.

---

## [14.x] — baseline

Pre-release. The 15.x series began with a full production review of the 5,075-line v14 file. The original review record is not included in this repository.
