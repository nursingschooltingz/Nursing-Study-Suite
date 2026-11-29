# Nursing Study Suite

[![Latest release](https://img.shields.io/github/v/release/nursingschooltingz/Nursing-Study-Suite?label=latest%20release&color=4a7ff7)](https://github.com/nursingschooltingz/Nursing-Study-Suite/releases/latest)
[![Download](https://img.shields.io/badge/download-single%20HTML%20file-34d399)](https://github.com/nursingschooltingz/Nursing-Study-Suite/releases/latest)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-a78bfa)](LICENSE)

Turn your lecture PDFs and PowerPoints into a complete, source-cited study system: a structured knowledge base, prioritized study guides, tagged Anki flashcards, NCLEX-style practice questions, and unfolding clinical case studies — all generated from **your own course materials**, with every fact carrying its source file and page or slide range and a quote check against the extracted text.

The whole suite is **one HTML file**. There is nothing to install, no account to create, and no website collecting your data. You open the file in your web browser, paste in a free Google Gemini API key, upload your study materials, and go.

**Published release: v25.0.** [Download the standalone offline HTML](https://github.com/nursingschooltingz/Nursing-Study-Suite/releases/download/v25.0/Nursing-Study-Suite.v25.0.html) or open the [repository HTML](Nursing-Study-Suite%20v25.0.html) (100% self-contained with zero external CDNs and zero runtime Babel), or self-host the optional encrypted Cloudflare Workers PWA in `cloudflare-app/` for end-to-end encrypted cross-device KB/ledger/settings sync. See the standalone [P-LATE, Tagging System & Exam Study Guide](docs/PLATE-Tagging-and-Exam-Study-Guide.md) for a quick-reference workflow and Anki filter cheatsheet.

The left rail lists the nine tools in the order you use them, grouped by stage. **Source:** *Course Analyzer* reads your syllabus and lecture PowerPoints to build conservative, exam-specific Focus inputs and syncs them (plus checked lecture decks) straight into *Knowledge Base*, which builds or imports the cited facts everything else reads from. **Plan:** *Priority* ranks those facts by clinical urgency into its own Tier 1/2/3. **Practice:** *Anki* for recall, *NCLEX Extract* for questions out of a review book you already own, *NCLEX Generate* for new ones written from your facts, *Case Studies* for unfolding cases, *NCLEX to Anki* to turn NCLEX questions into Anki cards, and *Import to Gizmo* to convert Anki decks into Gizmo.ai tab-separated flashcards.

Inside each tool, what you supply sits on the left and what it produced sits on the right, with the larger share of the screen. Optional settings stay collapsed and show their current value on the closed row, so you can open them when you need them and ignore them when you don't. **Settings** — the API key and model choices shared by all nine tools — opens as a panel from the right and closes with Escape; when no key is set, the **Add API key** chip in the header opens it directly. Switching tools preserves your inputs, your results and any unsaved edits. A keyboard **Skip to study workspace** link bypasses navigation.

---

## Quick Start (no tech experience needed)

**What you need:**
- A computer with Chrome, Edge, or Firefox (a laptop/desktop works much better than a phone)
- An internet connection
- A free Google account
- Your course PDFs or PowerPoint files

**The five steps:**

1. **[Download the suite file](https://github.com/nursingschooltingz/Nursing-Study-Suite/releases/latest)** — grab the `.html` file from the latest release and save it somewhere you can find it. Your Desktop or a "Nursing" folder is fine.
2. **Double-click the file.** It opens in your web browser like a webpage. That's the whole "installation."
3. **Get a free Gemini API key** (5 minutes, instructions in the next section), select **Add API key**, and paste it into **Gemini API key** in Settings. The key is like a library card that lets the app talk to Google's AI.
4. **Go to "02 · Knowledge Base"** (or start in **"01 · Course Analyzer"** if you want the suite to turn your syllabus and lecture slides into exam-specific Focus inputs first), add the PDF or PowerPoint for your *current exam only* — just the relevant chapters, not the whole textbook — and click **Build Knowledge Base**. Wait a few minutes while it reads your material and extracts every testable fact, each one stamped with where it came from.
5. **Use the other tools.** Once the Knowledge Base exists, every other tool feeds from it: generate a prioritized study guide, Anki flashcards, practice questions, or a full clinical case study — all built from *your* lectures, not generic internet content.

That's genuinely it. Everything below is detail.

**What happens to my files?** Your files are read *inside your own browser*. Extracted text and selected card photos are sent to Google's Gemini API for generation and transcription, along with your API key for authentication. The suite has no application server or accounts, and your Knowledge Base is stored in your browser. Google's processing and retention depend on your API service and account terms.

**Does it cost money?** Google's Gemini API has a free tier that is enough for regular study use. If you hit a temporary "rate limit" message, wait a minute and try again, or generate in smaller batches.

---

## Getting a Gemini API key

An API key is a long code (it starts with `AIza...`) that lets the suite use Google's Gemini AI on your behalf.

1. Go to **Google AI Studio**: `https://aistudio.google.com`
2. Sign in with your Google account.
3. Look for **"Get API key"** (usually a button or a left-menu item), then **"Create API key."**
4. Copy the key it shows you — the long code starting with `AIza`.
5. Select **Add API key** and paste it into **Gemini API key** in Settings.

Notes worth knowing:

- **Treat the key like a password.** Don't post it publicly. Anyone with your key can use your quota.
- The suite keeps the key only for your current browser session — **you'll re-enter it after closing the browser.** Keeping it in a password manager makes that painless.
- The key is sent only to Google, directly from your browser, when the app generates something.
- If a generation ever fails with a message about an invalid key, re-copy it from AI Studio — a missing character at the end is the usual culprit.

---

## The one idea that makes everything work

**Build the Knowledge Base first. Everything else reads from it.**

When you build the Knowledge Base, the suite extracts your material into individual **facts**, organized by condition using the **P-LATE (Triple-E)** 5-bucket clinical workflow (evolved from Straight A Nursing's LATTE method to eliminate assessment/diagnostic overlap): **P**atho, **L**ook (bedside history & physical exam), **A**nalyze (labs, imaging & telemetry), **T**reat (`dependent` provider orders vs. `independent` priority bedside actions), and **E**ducate (`discharge` self-management & "further teaching needed" cues vs. `evaluate` NGN trend trajectories). Every fact gets:

- a **fact ID** (like `FACT-12`) — its name within this Knowledge Base
- a **tier** (1 = must-know, 2 = supporting, 3 = nice-to-know)
- a **verbatim quote** from your source and a pointer to the exact **file and page/slide**

Those fact IDs then appear throughout everything the suite generates — practice questions cite them, case studies cite them, rationales cite them. **Click a current fact reference** and the Fact Inspector opens showing the original quote and source page. References from an earlier KB are marked and disabled after replacement, so a reused ID cannot open an unrelated fact. Source links help you check the model's claims; they do not establish clinical correctness.

---

## Choosing a model (Settings)

Open **Settings** from the bottom of the left rail. The panel that slides in from the right controls which Gemini model does the work, and closes with Escape or its × button. Two ways to run it:

**Auto profile (recommended — the default).** Toggle showing **✋ Manual / Auto profile**. In Auto mode, each tool uses a tuned model + "thinking level" combination — fast models for bulk extraction, more thinking for rule-heavy work like priority synthesis. There's a **Reset to recommended** button if you experiment and want the defaults back. If you don't know what to pick: leave Auto on and never think about this again.

**Manual.** Flip the toggle and you get one global switch — **⚡ Hydrogen** or **🧠 Neon** — plus **Thinking Level** pills (`low` / `medium` / `high` / `xhigh`, enabled on both Hydrogen and Neon). Every tool then uses whatever you set.

**Hydrogen vs. Neon, practically:**

- **Hydrogen** (`gemini-4-hydrogen` by default) — Google's fast Gemini 4 workhorse with a 1M context window, 65,536 output ceiling, and `low` / `medium` / `high` / `xhigh` thinking levels. It handles course analysis, extraction, card OCR, Anki cards, Gizmo conversion, and Q&A parsing rapidly and economically.
- **Neon** (`gemini-4-neon` by default; replaced Argon in v21.10) — flagship deep reasoning (`low` / `medium` / `high` / `xhigh`), noticeably slower, paid-key tier. Auto uses it for Priority synthesis, NCLEX question generation, Case Studies, and the item-quality audit; it is overkill for per-chunk extraction. Neon defaults to **high** thinking here. Each Neon request has 65,536 output tokens, the same as Hydrogen, and thinking counts against them.
- **Thinking level** trades speed for care. `low` and `medium` keep bulk passes snappy; bump to `high` or `xhigh` when output depth matters more than waiting.

The **Hydrogen model / Neon model** text boxes exist so the suite doesn't go stale: when Google ships new model names, type them in — no update to the file needed, and **Reset defaults** restores `gemini-4-hydrogen` and `gemini-4-neon`.

**Auto profile defaults.** Four rows default to Neon (`high`): **Priority · synthesis**, **NCLEX · generate**, **Case studies**, and **Item quality · audit**. **Knowledge · extract** defaults to Hydrogen (`high`), while **Course Analyzer**, **Knowledge · audit**, card reading, Priority harvest, Anki, **NCLEX · extract**, and **Import to Gizmo** stay on Hydrogen (`low` or `medium`). Your browser keeps custom profile rows it already saved, so click **Reset to recommended** once under **Customize per-tool profiles** if you want the shipped table back. On a free-tier key, set the Neon rows back to Hydrogen.

---

# The tools, in rail order

## 01 · Source — Nursing Course Analyzer

*Turn your syllabus, exam blueprint, and lecture PowerPoints into conservative, exam-specific Focus inputs.*

Drop your course syllabus/blueprint PDFs alongside the lecture `.pptx` / `.pdf` decks for your upcoming exam and run **Analyze Course Materials** (`Hydrogen · medium` in Auto profile). Under a conservative-retention prompt (never pruning anatomy, secondary concepts, medications, labs, or bridge physiology), the tool extracts your **Course**, **Exam/unit**, **Overarching Giddens Concepts**, numbered **Outcomes**, grouped **Points**, and strictly additive **Additional Context**, then lets you click **Send to 02 · Knowledge Base** to populate Step 01 + Focus + checked lecture decks in one click (with **Prioritize**, **Keep safety/meds Tier 1**, **Concept Auto-detect**, and **Exam Traps** enabled automatically).

## 02 · Source — P-LATE Knowledge Base

*Extract once → reusable facts for every study output.*

**⚠️ The most important habit in this entire README: upload only the chapters that are on your exam.** Not the whole textbook. Not the full 900-page PDF. If Exam 2 covers chapters 61–63, give it chapters 61–63 (most PDF readers can save a page range as a new file). Why this matters so much:

- **Relevance** — everything downstream (cards, questions, cases) is generated from the KB. Feed it three chapters of exam material and every flashcard is exam material. Feed it the whole book and you'll study things that aren't on the test.
- **Quality** — extraction is more thorough on focused sources.
- **Speed and quota** — you'll burn far fewer tokens and finish in minutes instead of an hour.

The **focus box** helps here too — tell it things like *"Only Ch. 61–63 are on this exam"* or *"Skip the pediatric sections"* and extraction will honor it.

**How to use it:**

1. Optionally fill in **Course** and **Exam/unit** — these become organizational tags on your Anki cards later.
2. Add your PDF/PPTX file(s) — or photos of flashcards (see below) — and check one or more **Source roles** (`RN Core` for lecture slides, *Giddens*, *Saunders / Silvestri*, *McCuistion*, *Mark Klimek*, and drug cards; `Patho Bridge` for *Porth / Norris* and *McCance*; `Exam / Diff Bridge` for *Jarvis & Eckhardt* and *Bates*; and `Pharm / GDMT Bridge` for *Lehne / Rosenthal & Burchum* and clinical guidelines, with an inline reference guide right next to each checkbox). Dropping files from a Giddens `concept sort` Digital Library automatically pre-checks Bridge roles for *Lehne*, *Porth*, and *Jarvis*, populates **Overarching concept(s)** from *Giddens* concept chapters or numbered concept folders, and flags `04 - Practice Questions` Q-bank PDFs (*Davis Success*, *Saunders Q&A 9e*, *LaCharity PDA*) so you can extract them cleanly in **05 · NCLEX Extract** instead. You can customize checkboxes per file when uploading separate chapters at once, or check multiple roles together for a combined study packet.
3. Click **Build Knowledge Base**. Watch the log: it runs an extraction pass and then a second **audit pass** that re-reads each chunk hunting for facts the first pass missed. Recovered facts are only kept if their quoted text is actually found in your source — the suite verifies this in code, not on the AI's word.
4. Browse the result: conditions on the left, followed by medication, diagnostic and scoring-tool entries (each labelled with its kind), and facts (with tiers, buckets, and source pointers) on the right. **⬇ Study View** exports the whole thing as a readable markdown study guide.

**Medications, tests and scoring tools (v18.4).** The model often wrote these as a short profile (class, mechanism, indications, normal range, and so on) instead of as facts, and until v18.4 no other tool read them at all, so a drug like mannitol could have a good entry and still never appear on a card or in a question. The suite now turns each profile field into a fact (marked *derived*, Tier 1, citing the entry's source pages) at every build, import and reload, so an older saved or exported Knowledge Base is repaired without rebuilding. Anki, Priority, NCLEX Generate, Case Studies and the Fact Inspector all read them. On the Knowledge Base tab a chip in the header shows **N entities without facts**; it should read 0. Derived facts have no verbatim quote, by design, so they do not count as quote warnings.

**Boxes and tables (v18.4).** Textbook boxes and tables are where exam questions often come from. Each fact can now record whether it came from a box, table or figure, its label as printed (for example "Box 8.1"), and the book's printed page. The Study View shows these next to the source line, the audit pass checks every box and table in a chunk for missed rows, and Anki and NCLEX Generate take box and table facts first. Only Knowledge Bases built with v18.4 have these labels; older ones still work and simply show none.

**Point-ID anchoring and Point-to-Fact Audit (v19.0).** When you enter **Points** in the Knowledge Base focus box, the suite numbers each atomic line (`P1`, `P2`, …), strips headings (`# Topic`, `**Topic**:`), and links every extracted fact back to its matching Point ID(s) in `pointAnchors` (or `NONE` in Prioritize mode when a fact falls outside your listed Points). After building or restoring, the **Point-to-Fact Audit** panel highlights any uncovered Points (`0 facts`), unmapped `[NONE]` facts, and Points exceeding `2×` the median fact count (`> 2× Median` bleed suspects), and lets you filter the fact list by Point badge. Your numbered Points are saved inside the Knowledge Base so `P#` IDs stay stable across JSON exports, imports, and browser reloads.

**Concept-based curricula — LATTE + P.** If your program organizes units around overarching physiological concepts (such as *Perfusion*, *Gas Exchange*, or *Intracranial Regulation*) with disease exemplars underneath, enter your unit's **Overarching concept(s)** in Step 01 (`Sources`) — or turn on **Auto-detect overarching concepts from source** when your chapters or slides teach a parent concept alongside exemplars. The suite builds a master **Concept Overview** entry first (baseline physiology, universal risk factors, and shared nursing care), keeps Straight A Nursing's hidden **P** step (`BriefPatho`) as cited bullets bridging each exemplar's mechanism back to its parent concept, records exemplar **deltas** (automatically hoisting identical facts shared by two or more sibling exemplars onto the parent Concept Overview and unifying drifted labels like *Impaired Gas Exchange* → *Gas Exchange*), captures **Interrelated Concepts**, links standalone medications, labs, and scoring tools to their parent concept when unambiguous, and flags source-supported **⚑ Priority Differentiators** under `Assess` and `Treatments`. An advisory **Concept Curriculum Audit** panel highlights exemplars missing a parent concept, missing a `BriefPatho` Concept Bridge, missing a priority differentiator, or exceeding `2×` the sibling median fact count. Filtering by a parent concept name in Priority, Anki, or NCLEX pulls the Concept Overview together with all of its exemplars and linked meds/labs, and Case Studies automatically top up thin exemplar buckets with up to 6 baseline facts from the parent Concept Overview. Leave both Step 01 concept controls blank for traditional disease-by-disease courses.

**Exam Trap Blocks — HESI / ATI / NGN decision blocks (default on).** Step 01's **Map HESI/ATI Exam Traps** checkbox is enabled by default (and adds zero extra JSON fields when a source has no trap-tagged facts). While reading your pages, Pass 1 and the Pass 2 omission audit tag source-supported look-alike contrasts, serial lab/vital trajectory triggers, deceptive "pseudo-improvement" cues, immediate bedside actions vs. ordered rescue sequences, medication hold rules + dynamic bedside monitors, and 4-part "Never-Click" errors. At the bottom of every condition with trap-mapped facts in **Study view** and **Facts** (with a one-click **📋 Copy Exam Trap Block** button), the suite assembles a cited 5-line **⚡ Exam Trap Block** (`Twin Tie-Breaker`, `Slope Red Flag`, `Action Split`, `Hold & Monitor`, `Never-Click Trap`) plus an automatic 2-column **Twin-Diagnosis Contrast Strip** table whenever a paired look-alike condition exists in the Knowledge Base. Older saved Knowledge Bases stay uncluttered by default; check **Show empty trap worksheet (`[not stated in source]`)** in the Knowledge Base toolbar if you want fill-in-the-blank scaffolding on legacy conditions.

**Chunk size (v18.4).** The default is now 15,000 characters (about 7–8 dense textbook pages), half the old 30,000. On a 197-page book the audit pass found facts the first pass had missed in 13 of 14 chunks, mostly in boxes and tables, so smaller chunks give the model less to hold at once. A build makes about twice as many calls; **Two parallel lanes** offsets that if your key's rate limit allows. The setting resets to the default each time you open the app.

PPTX files are limited to 64 MiB and 2,000 slides (with separate limits on archive entry count, expanded XML, and extracted text), PDFs to 150 MB, card/question images to 25 MB and 64 megapixels, and saved transcript JSON files to 50 MB. If a file exceeds a limit, split or downscale it; the suite rejects oversized inputs up front instead of running out of browser memory or silently shortening content. Cancel stops extraction before it can publish a partial result.

**Extraction diagnostics.** After a build, a panel reports checked, matched, unverified and missing first-pass quotes separately, plus thin chunks and incomplete omission checks. A quote ending in `60` does not establish a match inside `600`. Primary facts remain available with quote warnings; omission recovery requires a matching quote. Comparator/arrow disagreements remain warnings. Source pointers identify the file and chunk actually read, and diagnostics retain the model's original pointer. A located quote still does not prove that its fact preserves the source's meaning.

Malformed chunk responses are recorded while other completed chunks remain usable. A build with no successful chunks preserves the previous KB and offers failure diagnostics. Optional source-quality or page-probe failures are also reported. **Export JSON** saves original responses and the report; it can contain source material, so treat it like the source itself.

**Page composition probe** (checkbox, off by default) counts the pictures, diagrams and text on each page while the file is read. It is there for development work on handling images, it measures only, and nothing is sent anywhere. Leave it off unless asked — it makes reading long books slower.

### Flashcards

You can also feed it **photographs of printed flashcards** (Davis-style and similar) — drop `.jpg`, `.png`, or `.heic` files in with everything else. A phone photo is fine; it can be rotated, at an angle, or sitting on a patterned tablecloth.

Cards go through an extra step first, and it's worth understanding why. The suite **transcribes** each card into plain text, and everything after that reads the transcript — never the photo again. That's what lets a card's facts be quoted and verified the same way a textbook's are.

It also means the transcript is the one thing nothing else can double-check. If a photo is blurry and "3 cm" is read as "8 cm", every later step will confirm that number perfectly, because every later step is reading the transcript. So:

1. Click **Transcribe**, and the cards are read.
2. **Check the numbers.** Every dose, threshold, and measurement is listed in its own box with a flag asking you to compare it against the card. This takes a few seconds per card and it's the only check that catches a misread digit.
3. Then **Build Knowledge Base** as usual.

Two other things worth knowing:

**Photograph both sides.** The back of a card doesn't have the condition's name printed on it — only the running header and the card number. The suite pairs the two faces automatically using those, but a back on its own has nothing to attach its facts to.

Removing a photo also removes its transcript from build inputs. If repeat transcriptions disagree about the face, category, or card number—or the requested comparison did not finish—the affected card stays blocked until re-transcribed. The conflicting runs remain available for inspection.

**Set "Runs per card" to 2** if you want a second opinion. Each card gets transcribed twice and anything that differs between the two is flagged. It costs a second call per card, and it catches wobbly reads — but it can't catch a card that gets misread the same way twice. The eye check in step 2 is still the one that counts.

**Saving and backups.** The KB auto-saves in your browser and survives closing it — but it lives *in that browser on that computer*. **Export JSON** regularly (before exams, before rebuilding) — that file is your backup and your way to move between computers via **Import JSON**. Clearing your browser data deletes the KB; your exported JSON is the safety net.

The workspace header shows the current browser-save status, and the Knowledge Base results area holds the recovery controls. If saved copies disagree or a saved record cannot be restored safely, it preserves them and offers **Inspect**, **Export copy**, and **Use this copy**. You can also import or build a replacement, then choose **Use current workspace**. Choosing either path first archives the preserved copies (pruning older recovery archives or downloading a recovery `.json` backup automatically if browser storage is full; if neither succeeds, they are not overwritten and saving remains paused). Saving also stops on a detected conflict with another tab. Export your in-memory KB before closing, then reload to reconcile. Before opening an older suite version, export the current KB and any recovery copies: older versions cannot interpret the new fallback/save-order metadata.

Import preserves full fact text, quotes and source strings. Invalid tier/category values or exceeded collection limits reject the import with an explanation instead of guessing values or keeping a shortened KB. Invalid rows that can be skipped are counted in the import notice. Restoring an app-saved KB preserves its IDs and content; invalid saved records stay available for recovery instead of being silently shortened or repaired. The one addition, since v18.4, is that import and restore write facts for medication, diagnostic and scoring-tool entries that have none; an import numbers them after the conditions' facts, and a restore keeps every saved ID.

**Rebuilding replaces.** Building or importing over an existing KB *replaces* it — the suite will show you exactly what you're about to lose ("3 conditions, 147 facts") and ask you to confirm. When in doubt: export first.

## 03 · Plan — Pyramid Priority Analyzer

*Triage study content into Tier 1/2/3 priorities.*

This tab answers the question every nursing student asks the night before an exam: **"Of all this material, what actually matters most?"** It runs your Knowledge Base through a two-stage pipeline: a fast harvest pass that inventories every testable item, then a synthesis pass that applies an explicit rule cascade to sort everything into **Tier 1 / Tier 2 / Tier 3** with the *reasoning shown*. The cascade runs in this order: ABCs, crisis, psych-safety, critical labs, unstable before stable, safety and scope, Maslow, then assess before you act. Ties go acute > chronic, unstable > stable, emergent > urgent > nonurgent. Each Tier 1 item also gets a "testable angle", which is how it's likely to be asked.

**Two kinds of tier.** The tier on each Knowledge Base fact says how important it is for the exam; Anki, NCLEX Generate and Case Studies all use that one. Priority's Tier 1/2/3 is a separate ranking by clinical urgency, so a fact can be Tier 1 in the Knowledge Base and Tier 2 here. For example, a drug's name and class is must-know content, but not urgent. Priority's tiers stay in this tab and never change the Knowledge Base.

**How to use it:** optionally limit it to one condition or to certain Knowledge Base tiers, add **Extra Context** (e.g. "Exam is on cardiac meds only"), adjust **Chunk size / Overlap** only for a very large Knowledge Base (defaults are fine), and run. Export as **.md**, **.txt**, or **PDF**. Study Tier 1 until you're solid before touching Tier 2.

**Large Knowledge Bases (v17.7).** One request has 65,536 output tokens on Hydrogen and Neon, shared between the model's thinking and the guide it writes. A whole exam's Knowledge Base can use that up in thinking before the guide is written; one 650-fact run stopped after two topics. When the harvest is large, the synthesis pass now runs in parts of about 10,000 input tokens each (on Neon too). The app merges them into one guide with the audit counts added together. Each part is one more request against your quota. The results and every export say how many parts were used. Each condition is kept whole inside one part, and topics that share a heading are combined into one section. If one part fails or is cut off, the notice names that part and the other parts are still shown. The harvest also reads your Knowledge Base whole facts at a time, always under their condition heading, so nothing is filed as "untitled". **Overlap** now only repeats facts within a condition too large for one chunk.

## 04 · Practice — P-LATE Anki Generator

*Anki cloze cards with P-LATE tagging + tiers.*

Generates cloze-deletion flashcards ready for Anki, from your Knowledge Base. Optional boxes — **Outcomes**, **Points**, **Additional Context** (e.g., *"Exam is on cardiac meds only"*) — steer emphasis without you writing prompts.

Anki's Auto profile defaults to **Hydrogen / Medium**. The paired tests favored easier-to-grade reviews at Medium, while both settings still needed source review. Existing saved choices are preserved; use **Use recommended Anki profile** in Anki to update just that tool, or reset all profiles in Settings. Manual mode continues to use its shared settings.

The generator now plans each substantive source target before writing and rechecks its hidden destination after shortening or combining notes. It explicitly preserves qualifiers, timing origins and equivalent-unit masking. Since v19.0, the structured-KB Anki adapter explicitly covers all four exam-testable LATTE categories — Clinical Discriminators, Exact Numeric Parameters, Direct Clinical Associations, and Nursing Interventions & Patient Education (LATTE's T & E) — with front-anchored clozes, closed-set vs. open-list rules, and strict source grounding for priority sequences and numeric thresholds, and automatically strips any `[P#]` or `[NONE]` point tags from card text and Extra. On concept-based Knowledge Bases, Step 01 adds a **Concept / condition filter** (with clickable concept pills) and a **Concept scope** selector (Full concept + exemplars, Concept Overviews + Bridges only, Exemplar Deltas & Differentiators only, or Priority Differentiators only); the generator keeps a Concept Overview and its exemplars together in one chunk when they fit, writes `[<Concept> → <Exemplar>]` Concept Bridge clozes, priority-differentiator cards, and same-concept sibling-contrast notes, and Review filters include **CONCEPT SCOPE** pills. These are generation instructions, not a guarantee of source coverage; review the resulting cards against your KB.

**Batch diagnostics → Save diagnostics and original responses** records a normalization outcome for every processed note, including canonical tags and skipped repairs with their reasons. Source-check downloads keep those generation decisions separate from read-only checks of the captured audit notes. Older batches without that history report it as unavailable.

### Preview and style checks

After generation, switch to **Preview**, select a cloze number (c1/c2/c3), and click **Show answer** to reveal the answer and Extra. Gaps sharing a number hide together; the other answers remain visible. Use **Edit in Table** to revise a note.

Table, List and Preview show up to 50 notes per page. Use **Previous notes** and **Next notes** to browse the rest. Paging does not limit selection, source checks or exports; **Edit in Table** opens the page containing that note.

Amber style warnings separately flag missing condition/topic cues and retrieval labels, possible article clues, several gaps hidden together (including a specific three-or-more-gap warning), a review front longer than the soft 15-word target, or an answer repeated on the visible front. The last check includes hints and other visible cloze answers. These are suggestions: keep necessary clinical qualifiers and omit anchors that would reveal the answer. The warnings update as you edit and never uncheck notes or prevent export.

Use **Style warnings** or the **Review findings** dropdown to focus on a particular issue, possible duplicate, or source finding. These filters only change which notes are shown; export includes every kept note in the selected tier. Open a finding's note to inspect its review, then use **Edit in Table** to revise it.

The generator instructions require source-supported Text and Extra, preserving certainty, population, timing, exceptions, and what each number measures. **Extra is empty by default.** It is populated only with a useful explanation or contrast explicitly supplied by the source and not already conveyed by Text; generic captions, restatements, and inferred nursing explanations do not belong there. Independent answers still count as separate targets when bundled into one comma/slash answer or hidden under the same cloze number; one inseparable clinical relationship can stay together. Testable mechanisms should receive recall notes of their own. These instructions still need review against the source; the supplied v16.1 tests still found source-fidelity errors, and the new v16.2 adapter requires another measured comparison.

New structured-KB runs capture a hierarchical tag contract. A stray word such as `Disorder` after `Condition::Panic` makes that note structurally ineligible for export until repaired. Complete `Topic::` and custom domain hierarchies remain allowed. Repairing a tag restores structural eligibility while preserving your Keep choice; existing unscoped notes remain compatible. Unknown condition names and mixed source conditions remain advisory discrepancies, with no majority-based relabeling.

Notes with different Extra text, tags, priority, case, or selection remain separate. Completely equivalent valid notes merge after proven condition-alias normalization, retaining their source links, original addresses and normalization history. If manual repairs create exact duplicates, **Merge … exact duplicate note(s)** lets you choose whether to merge them; similar wording is never enough. Tier tags must be complete whitespace-separated tags with one distinct `Tier::1`, `Tier::2`, or `Tier::3`; repeated copies of the same tier have one effective value.

When importing intentional equal-Text variants into Anki, choose to **import duplicates as new notes**. Anki normally matches the first field and updates an existing note, which can replace its Extra text. Use the Cloze note type, Pipe separator and Text/Extra/Tags mapping; disable HTML for plain exports and enable it for headered exports. See [Anki's import guidance](https://docs.ankiweb.net/importing/text-files.html#duplicates-and-updating). Actual desktop import/review acceptance remains outstanding.

### Counts, validation, and sources

The summary distinguishes **kept notes** from **review cards**: c1/c2/c3 makes three reviews, while two c1 gaps make one. These totals describe the exported deck, not your daily scheduled reviews.

This suite supports flat `{{c1::answer}}` clozes and optional `{{c1::answer::hint}}` hints, with at most three distinct positive indices per note. Nested or malformed clozes, missing tier tags, pipes inside fields, and embedded line breaks must be corrected in Table before export. Generated fragments are preserved; an ambiguous line boundary also flags its neighboring note so a dropped qualifier cannot silently become an exportable instruction. Review the source and repair Text to resolve that boundary warning. Invalid notes stay visible. Checkboxes record your choice: repairing a selected note restores eligibility, and repairing a manually unchecked note leaves it unchecked.

**Facts linked to kept notes** is the global count across all tiers. It follows your edits, selection, and deletions, as do the Anki entries in the Fact Inspector. One source fact can support several notes. A link records a source association; even all facts linked does not establish that every substantive detail is tested or that the wording preserves its meaning. Replacing the KB leaves old notes visible but disables their active links, numeric checks, coverage, and export until a new batch is generated.

Open **Review and source** to compare the actual masked review, its hidden answers, and the captured supporting fact text with its condition and tier. A detail shown on the front or only in Extra is not necessarily something the review asks you to recall. The captured fact text is the source supplied to generation; a quote or another KB table cannot supply missing support afterward.

Use **Edit source links** inside that inspector to select supporting facts or enter their IDs, then apply the links. Changes retain a history and update current counts and diagnostics. Editing Text or Extra keeps the original associations but marks them for fresh review. Compare the edited wording with the captured facts, then **Apply source links** to confirm or change them; this records your review, not a semantic guarantee. The **Source-link review** filter includes these edited notes as well as unmapped or disputed associations. **Condition-tag discrepancies** shows uncertain condition assignments. Only proven aliases with clean mappings normalize automatically; ambiguous names and source grouping need review.

Expand a note's **numeric status** to inspect exact value/unit discrepancies, quote-only support, or missing/partial mappings. The comparison preserves negative signs and reads complete units: unsupported forms such as `cm²` and `cm³` require review instead of being treated as `cm`. These advisory checks cover revealed Text, Extra and visible cloze hints; they cannot establish correct comparator direction, the roles of two values, or clinical meaning. Identical-front warnings show the actual masked front and expected answers, distinguishing possible ambiguity from redundancy. Neither warning changes selection.

**Possible duplicate** findings also flag lightly reworded reviews with the same hidden answers and overlapping source associations. They require judgment and never merge notes automatically. Local source warnings can identify inconsistent explicit Fahrenheit/Celsius pairs in the supplied fact text, allowing for displayed rounding. They report a source conflict without deciding which temperature is correct. These local checks do not call the model.

For an optional broader review, expand **Check against KB**, choose the checker model and thinking level, then **Prepare review packet — no AI check yet**. Preparation is local and displays the captured settings and request count. Only **Run … source check(s)** sends the packets to Gemini and uses quota; retries can add attempts. Changing checker settings requires preparing again.

In v16.4, valid source records and findings survive an invalid neighboring record, while the group stays incomplete until all required work is resolved. **Retry / resume** checks only remaining groups using the original captured settings; valid records and original attempts are retained. A transport failure stops the session. Editing notes, changing the tier selection or replacing the KB requires a fresh packet. Exact source addresses preserve the captured wording without asking the checker to retype citations. The added source inventory may increase the displayed request count and audit cost.

The **Review queue** brings together local recall warnings and accepted source-check findings. Inspect the linked note and source, then record **Covered elsewhere** with a kept note in the selected tier, **Intentional context**, or **Fixed — reviewed manually**. These are your review decisions, not an AI pass. Edits make earlier decisions outdated. Both visible-only and Extra-only targets can merit review; all queue items remain advisory and do not block export. Decisions and their history are included in source-check downloads for the current batch.

The check compares captured fact text with actual recall targets. A completed group must account for every source word as a target or explained context, with coverage records for the chosen targets and separate Text/Extra support records for each in-scope note. Expand **Checked targets and note fields** to inspect inventories, hidden versus contextual references and unresolved records. The queue also links a bounded set of related hidden answers across the deck, with their tier and selection status, so you can inspect possible coverage before adding or deleting a note. These are literal candidates, not proof of equivalent meaning. Findings and context classifications remain model judgments; complete accounting does not certify correct or exhaustive recall. Originals remain intact.

Preparation downloads an **unrun review packet**. After execution, **Download source-check report** records completed/incomplete/outdated status, profiles, timestamps, hashes, target records, findings and mapping history. Notes, selection, tier or source changes make old results outdated. Cancelled checks retain completed groups. A completed receipt is a model judgment about the captured KB: an error already in that KB or an incorrect checker judgment can still survive. Compare questionable claims with the original source. Keep these downloads with your private course files.

**4-Pillar Trap Audit in Extra** (enabled and **Always open** by default) appends a compact, source-grounded 4-line summary (`[1] Twin`, `[2] 1st vs. Rx`, `[3] Hold / Never`, `[4] Slope`, capped to one top RN-Core fact per pillar and omitting unstated pillars) to the exported `Extra` (`Back Extra`) field—and **Preview** card backs after clicking **Show answer**—for every single-exemplar note whose condition has trap-mapped facts. Use the **Always open** / **Collapsible (`<details>`)** toggle beside it to switch between zero-tap `<br>` scanning and tap-to-expand `<details>` on iOS AnkiMobile (check **Anki header** so `#html:true` enables multi-line HTML). Turn on **Include source references** to append concise filename/location pointers to Extra during export. Optionally check **`Source::Suite::<Course>_<Exam>`** (auto-populated from your KB’s Course & Exam metadata with an inline editable override) and **`Always stamp Layer::RNCore`** (`v22.2`) to deterministically tag exported notes for seamless merging into a master Anki deck (bridge-only notes keep `Layer::NPBridge`). None of these export options alter editable Extra or Tags cells, numeric audits, or Gizmo imports; missing pointers appear as `Source: unavailable` and quotes are not exported.

**Batch diagnostics** keeps the original response counts and findings separate from your current selection. Generation distinguishes no-note output, partial/truncated output, notes needing structural repair, and complete output. Available notes and raw responses remain inspectable. Its save button downloads original responses, the source snapshot and note provenance, including exact merges and manual repairs; source-check reports include the same provenance record. Interrupted runs have a separate diagnostics download. These files can contain course material; keep them with your private KB backups.

### The tag system (worth two minutes to learn)

Every card carries a structured set of tags, and this is where the suite quietly becomes powerful — in Anki you can filter, build filtered decks, and cram by any slice of them:

| Tag | Meaning | Example |
|---|---|---|
| `Nursing::PLATE::<Domain>` | Which P-LATE bucket the fact belongs to (`Patho`, `Look`, `Analyze`, `Treat`, `Educate`) | `Nursing::PLATE::Look` |
| `...::<Subtag>` | Optional finer slice | `Nursing::PLATE::Analyze::Labs`, `Nursing::PLATE::Treat::Meds`, `Nursing::PLATE::Educate::Evaluate` |
| `Condition::<Name>` | The disease/topic, CamelCase | `Condition::HeartFailure` |
| `Concept::<Name>` | Parent concept on concept-based KBs, CamelCase | `Concept::Perfusion` |
| `Scope::<Kind>` | Concept role on concept-based KBs (`Overview`, `Bridge`, `Differentiator`, `Contrast`, `Delta`) | `Scope::Differentiator` |
| `Trap::<Kind>` | Clinical exam trap on trap-mapped KBs (`TwinContrast`, `TrendSlope`, `PseudoImprovement`, `TherapyOvershoot`, `BedsideFirst`, `OrderedEscalation`, `HoldTriangle`, `DynamicMonitor`, `NeverClick`) | `Trap::NeverClick` |
| `Tier::1 / 2 / 3` | Exam priority — every card has exactly one | `Tier::1` |

Practical plays: five days out, build a **filtered deck** on `Tier::1` and clear it first. Night before a HESI or ATI exam? Choose **Exam Traps only** under **Concept / trap scope** before generating, or build a filtered deck in Anki on `Trap::NeverClick` or `Trap::PseudoImprovement`. Weak on labs? Filter `Nursing::PLATE::Analyze::Labs`. Professor said the exam is heavy on one condition? `Condition::` tag, done. (Tags are hierarchical in Anki's browser — click the little arrows to drill down.)

### Getting cards into Anki

1. Generate, review the output (the tool reports structural issues, advisory findings, and **facts linked to kept notes**).
2. Check the **Anki header** box before exporting — this stamps the file with import settings so Anki configures itself.
3. **⬇ Export .txt**, then in Anki: **File → Import**, pick the file. With the header on, separator (Pipe), HTML, note type (**Cloze**), and the tags column are set automatically — just confirm and import.
4. New to Anki itself? It's a free flashcard app (`apps.ankiweb.net`) built on spaced repetition — it schedules each card right before you'd forget it. Turn on the built-in **FSRS** scheduler in Anki's settings; it's the modern algorithm and works beautifully with these cards.

## 05 · Practice — NCLEX Question Extractor

*Extract practice questions from review PDFs.*

Different job from the Generator: this one pulls **existing** questions out of question-bank PDFs you already own (review books, instructor-provided practice exams) into a clean, uniform format with answers and rationales attached.

- **Inline mode** — for PDFs where each question is followed by its answer. Just add the PDF and run; **Chunk Size / Overlap** defaults are fine. Tick **Limit to specific pages** to pull a single chapter out of a large book instead of reading the whole file — the same **+ Range** picker Split Q&A uses. With page ranges on, Inline mode processes **one PDF per run**, since the ranges describe a single book.
- **Split Q&A mode** — for books with questions in one section and an answer key in another (*Davis Test Success* series, *Saunders Q&A 9e*, *LaCharity PDA*). Dropping a bookmarked `concept sort` Q&A slice automatically switches to **Split Q&A Mode** and fills the exact **Question Pages** and **Answer Pages** from the PDF's embedded bookmarks; otherwise enter the page **Ranges** manually (use **+ Range** for multiple spans), and the suite pairs them up by question number — with an AI-assisted fallback when the book's numbering is messy. Split mode processes **one PDF per run**, since the page ranges describe a single book.

Each question's **answer choices** are read out of the extracted text and shown as a list. If a question comes back with no choices attached, the card says so rather than looking complete — in Split Q&A mode the suite first tries to restore them verbatim from the source page.

Every export — **.md**, **.txt**, **Copy** and **PDF** — puts all the questions first and a single **Answer Key** at the end, so you can work through a set without the answers in view. The PDF starts the answer key on a fresh page.

You can **Abort** mid-run and keep everything extracted so far. Results appear as browsable cards with a filter, plus **Copy** and text export.

## 06 · Practice — NCLEX Question Generator

*Generate NEW NCLEX questions from your P-LATE guide.*

This writes **brand-new** NCLEX-style questions from your Knowledge Base — and this is where the fact-ID system earns its keep. The generator works on an *allocation* model: it divides your KB facts across the questions it's going to write, so coverage is systematic instead of the AI riffing on whatever it finds interesting. Every question and every answer rationale **cites the fact IDs it was built from.**

**How to use it:**

1. Set **Total Questions** (up to **500** per run, or click **Fill (N)** to match your remaining unused fact pool) and **Questions per Batch** (smaller batches are more reliable; the default is sensible). Since `v22.4`, **Non-overlap fact tracking** persists cited fact IDs per Knowledge Base across runs and browser reloads (kept separate from Case Studies by default, with an optional checkbox to also exclude facts already used in Case Studies and a 1-click **Reset NCLEX history** button). Once a worksheet is generated, clicking **New Worksheet** starts a clean Part 2 worksheet while skipping already-tested facts, or click **`+ Append N Qs`** to extend the active worksheet seamlessly without repeating facts.
2. Optionally scope your run by **Giddens Concept**, **specific Condition / Medication / Lab**, or **any combination of both at the same time** (*blank uses all conditions*). On concept-based KBs, click one or more **Giddens Concepts** pills (`◆ Perfusion`, `◆ Gas Exchange`, etc.): keep **Mix conditions / exemplars under selected concept(s)** checked to pool the Concept Overview together with every exemplar and linked med/lab under that concept, or uncheck it to test the pure Concept Overview alone (and optionally check **Include interrelated-concept links**). Open **Choose / mix specific conditions** to hand-pick custom subsets—such as twin look-alikes (*Left-Sided Heart Failure* + *Right-Sided Heart Failure*) or cross-system mixes (*Perfusion* + *Acute Kidney Injury*)—and add context (*"This exam is 50 questions, heavy on burns"*). Since v18.5 a run's batches start at evenly spaced points through the selected pool, by number of facts, and each batch takes a few facts from several neighbouring conditions or entries, so one batch stays on related topics. On concept-based KBs, `differentiator` and `trapRole` facts sort first inside each group, and each batch automatically includes up to 2 parent Concept Overview baseline facts and up to 2 sibling-exemplar facts in supporting context so questions can test cross-exemplar prioritization and grounded sibling distractors. Before v18.5 every batch began at the first condition: on one 197-page book a 50-question run reached only the first 20 of 145 groups. Now it reaches 45, spread across the whole book including medications and tests, and a 100-question run reaches 92. A 50-question run still cannot touch all 145, so use the scope controls when specific topics must be in the set.
3. Optionally list **Points** and **Outcomes**, one per line. Since v18.6 they also choose facts, not just wording. A Point picks up to as many facts as your facts-per-question setting (3 by default), and those facts go first in one batch. It picks them from a condition, medication or test whose name or alias it contains (*Glasgow Coma Scale*, *Mannitol*, *Hyponatremia*), from facts anchored to a matching `[P#]` Point ID, or from facts that share most of its words (*Seizure precautions*). An Outcome picks by name or overarching concept (fanning evenly across the Concept Overview and its exemplars). Together they take at most half of a run's facts; the rest still spreads across the book. On one 197-page book, 12 of 20 Points got a fact in a default run before v18.6, and all 20 do now. The run log names any Point that matched nothing, such as *Delegation to UAP*; rewrite it with the name the Knowledge Base uses. A Point with facts is not yet a promised question: a batch has about 30 facts for 10 questions. **Additional Context** still only guides the wording.
4. Generate, then flip between the **worksheet** view (questions only — print it, take it cold) and the answer-key view (answers + cited rationales).
5. Check the **coverage panel**: it reports which facts were actually used in the questions you can see, lists any that went uncovered — run another batch to sweep those up — and on concept-based KBs breaks down **Concept Blueprint Coverage** (overview, differentiator, and exemplar fact coverage plus question count per concept).
6. **📋 Copy**, **📝 .txt**, or **🖨 PDF** to take it with you.

Skeptical of any answer? Click its fact IDs — the source quote is one tap away.

Replacing the KB cancels pending worksheet/case generation from the old source. Completed outputs remain inspectable, but their earlier-source badges cannot open facts in the replacement KB. Worksheet and case exports state source staleness, requested/actual question counts, and incomplete or unresolved item-audit results. A repaired item is explicitly **not re-audited**; deterministic source checks do not establish clinical accuracy.

**Tiers and "what comes first" questions (v18.1).**
- **Tiers.** Each question's tier tag is the Knowledge Base tier of the fact it tests, the same tier Anki and Case Studies use. Before v18.1 the generator re-tiered facts by its own rules, so a worksheet's `Tier 1` (and its NCLEX to Anki `Tier::1`) could mean something different from your Anki deck's.
- **Priority questions.** Questions that ask what the nurse does first follow the same order as the Priority tab: ABCs, crisis, psych-safety, critical labs, unstable before stable, safety and scope, Maslow, assess before you act. Each one names the deciding rule on its Strategy line, for example "ABCs: airway before circulation". Your sources still win: when a fact states its own priority, the question follows the fact.
- Case Studies uses the same order and names the rule in the correct answer's rationale.

**Shuffled answer choices (v17.12).** The AI tends to put the correct answer at A, so on older worksheets A was right almost every time. Each multiple-choice and select-all question's choices are now shuffled once when its batch arrives, so the correct answer can be any letter. The answer key, the "Why" lines and the item audit all follow the shuffled order, and the order stays the same in every view and export. If a question's wording points at a choice by letter or position ("B and C", "the latter"), it keeps its original order, and the log names it. Ordering and calculation questions are not shuffled.

**Ordering answers (v17.8).** The model writes ordering answers in many shapes, and a bare list like "4, 1, 5, 2, 3" can mean either the order of the steps or each step's position. When the answer's own step lines show the order, the answer key states it as the steps themselves, for example "Aortic area → Pulmonic area → Erb's point → …". The log says which questions were restated. An answer that doesn't show its order clearly is left as written and flagged.

**Numbered choices (v17.7).** The model sometimes numbers a question's choices 1, 2, 3… instead of A, B, C…, and keys the answer "1, 2, 3". The generator now relabels those choices, the ANSWER line and the "Why" lines to letters together, and says so in the log. It does this only when the answer key agrees exactly, and never for an ordering question. Anything it can't safely relabel stays as written and the worksheet check flags it. The PDF also keeps question and answer numbers lined up. Numbered lines inside a question or answer used to print as extra question numbers, and the "FINAL — VERIFY" self-check list no longer appears at the end of each batch's answer key.

Cancelling an item audit keeps the completed worksheet and any finished verdicts. Non-MCQ questions show **N/A**, and a rejected repair keeps the previous item. Case JSON Copy retains the case fields and adds `_suiteReview` with source/audit notices and validation findings.

## 07 · Practice — Clinical Case Study Generator

*Source-grounded unfolding nursing cases.*

Builds an unfolding case — a patient whose situation evolves across stages, with questions at each stage — from a single condition, a Giddens Concept (Concept Overview only or mixed with all of its exemplars), a custom subset of sibling/twin conditions, or any combination of Giddens Concepts + Conditions in your Knowledge Base. This is next-gen-NCLEX-style practice: recognizing cues as they're revealed, prioritizing, deciding.

**How to use it:** pick a single **Condition** from the dropdown — or select one or more **Giddens Concepts** pills (with **Mix conditions / exemplars under selected concept(s)** checked or unchecked) and/or open **Mix specific conditions** to combine multiple conditions, twin look-alikes (*SIADH* + *Diabetes Insipidus*), or a concept plus an external condition/medication (*Perfusion* + *Acute Kidney Injury*). When two or more entries are in scope, choose **Combine into mixed case(s)** — with **Comorbid / Evolving Trajectory**, **Differential / Twin Tie-Breaker**, or **Interrelated Concept Cascade** framing, where facts are sampled round-robin per P-LATE bucket with per-fact `ENTRY:` attribution so look-alike findings are never swapped — or switch to **Batch Queue: separate cases** to generate standalone cases sequentially in one walk-away run. Since `v22.4`, you can pick **Combined cases (waves)** (`1`, `2`–`8`, or `Auto — slice all unused (max 8)`) on combined scopes or large single conditions (`> 47` facts): each wave dynamically slices remaining unused facts *after* the previous wave commits its cited fact IDs (borrowing up to 2 background-only `[CONTEXT ANCHOR]` facts only if `Look`, `Analyze`, or `Treat` runs empty so the unfolding EHR stays clinically coherent), and persistent **Non-overlap fact tracking** (separate from NCLEX Generator by default, with an optional cross-tab exclusion checkbox and **Reset Case history** independent of **Clear packet**) lets follow-up runs and Batch Queues continue smoothly through unused facts without repeating prior cases. Choose **Difficulty** (Foundational / Exam-level / Advanced), **Stages**, **Questions per stage**, and which question types to include — MCQ, SATA, Prioritization, Ordering, Calculation (only when your facts contain the needed numbers), Patient education, plus Next Generation NCLEX (NGN) **Bow-tie** (2 actions · 1 condition · 2 parameters), **Matrix / grid** (single-choice or multiple-response tables), **Cloze drop-down** (2–4 inline drop-downs), and **Trend** (serial multi-timepoint flowsheets). Generate, then work through each case stage by stage with interactive practice widgets.

**Generating & printing multiple cases at once (`Batch Queue` + `Case Packet`):**

- **Walk-Away Batch Queue** — select multiple conditions (or click **Select ≥8 facts** inside **Mix specific conditions** to check every well-grounded condition in one click) or multiple Giddens Concepts, then choose **Batch Queue: separate cases**. When Giddens Concepts are active with exemplar mixing, you can queue either **1 standalone case per entry** or **1 mixed case per concept**. Up to **8 cases** run one after another per batch with live progress and an upfront API-call estimate; 0-fact stubs are skipped automatically, and cancelling or hitting an API quota limit keeps every case already finished.
- **Session Case Packet & 1-Click Exam Booklet** — every generated case (whether created one by one or via Batch Queue) stays in your **Case Packet** tray above the case view so you can jump between cases via pill buttons, remove individual cases, or export the whole packet at once (**🖨 Packet PDF (N)**, **⬇ Packet .md**, **⬇ Packet .json**). Pick **Booklet (Worksheets → Keys)** (default) to print all clean student worksheets `1..N` first (with `[fact-*]` tags omitted on PDF) and all Answer Keys, Clinical Debriefs, and Review Appendices `1..N` together at the back, or **Paired (Case → Key)** to alternate each case immediately with its own Answer Key. Unverified cases (`error` findings) and cases from an earlier Knowledge Base stay clearly stamped in both packet layouts.

**Why you can trust what it produces** — this tool has the strictest checking in the suite, and it runs automatically in code after every generation:

- Every clinical value and every rationale must **cite fact IDs from your KB packet** — citations to facts that weren't supplied are hard errors.
- Numeric values are **audited against complete values and units in cited facts or source quotes**: a made-up "K⁺ 2.4 mEq/L" pinned to a fact that only says "monitor potassium" is an error. The established threshold-instantiation exceptions remain; values outside a cited threshold can describe deterioration and warn. An assumed calculation weight stays separately identified and must be used consistently.
- Narrative prose is scanned for smuggled clinical findings; question formats are checked structurally (a SATA must have 2–4 correct answers, an Ordering answer must use every step exactly once, a Bow-tie must select 2 actions + 1 condition + 2 parameters across grounded pools, a Matrix must map valid `row:column` cells with per-row rationales, a Cloze stem must carry 2–4 contiguous `{{D1}}..{{D4}}` drop-downs, and a Trend item must include a 3–5 timepoint cited flowsheet).

Case answer options are shuffled once when generated (including per-pool shuffling on Bow-tie, per-blank shuffling on Cloze, row shuffling on Matrix with column scales kept in order, and choice shuffling on Trend with chronological timepoints preserved), with the answer and rationale mappings kept together. Their order stays stable during study and export. Ordering and Calculation items retain their original form. Items whose wording depends on labels or position may retain their order with an advisory.

Calculation checking supports explicit quantity multiplication and division with exact decimal arithmetic and matching units, including a consistent permitted assumed weight. It does not verify arbitrary clinical formulas, conversions or inferred rounding. Assumed weights stay labeled **assumed for calculation** on screen and in exports.

The **Review appendix** follows the answer key and retains every validation finding and each item’s review status, criterion, detail and warnings. JSON Copy carries equivalent `_suiteReview` metadata. Pending, interrupted, unscored and N/A items are distinct from PASS. An unchanged attempted repair retains FAIL; an accepted rewrite remains **REPAIRED — not re-audited**. Source references, numeric checks and item-quality review do not establish clinical accuracy.

A validation panel reports the results: **errors** mean the case broke the rules (it's still viewable/exportable, but it's excluded from the trusted fact-link registry and stamped as failed); **amber warnings** are advisories worth a glance — sometimes they flag a real fabrication, sometimes just a legitimately derived value. Either way, you can see exactly why.

## 08 · Practice — NCLEX to Anki

*Convert NCLEX exports or question images into an Anki import file.*

The three Python converters, now one tab with two options. Pick one at the top:

- **NCLEX export → Anki** — the **.md**, **.txt** or **PDF** download from the NCLEX Generator worksheet or the NCLEX Extractor, or paste what either **Copy** button copied. Generator and Extractor files can be mixed: each file is recognised and read with the converter built for it, and the results say which kind each file was. When a review book explains each choice, every choice gets its own explanation on the back.
- **NCLEX images → Anki flashcards** — screenshots of a question bank, photos of review-book pages, or scans. Gemini copies each image word for word: it never guesses a number and never supplies an answer the image does not show. Images are read in file-name order, so a question cut off at the bottom of one image is finished by the next, and answer pages at the back of a chapter are matched to their questions by number. Tick **Have Gemini answer** to fill in questions the images never answer; those cards say so on the back and are tagged `AI_Answer` or `AI_Rationale`. This option needs your API key. After a run, **🖨 PDF** prints the same questions as a worksheet instead (v18.3): questions first, then the answer key on its own page, with each choice marked right or wrong and the image it came from. Choose **Save as PDF** in the print dialog. Questions the images never answer are printed too, and the key says so.

Set the **Deck** (use `::` for subdecks) and any **extra tags**, convert, check the **Card preview**, then download the .txt and import it in Anki with **File → Import**. The deck, note type and tags are preset in the file. Each card has the question and choices on the front; the answer, each choice marked right or wrong with its rationale, and any strategy, tip or CJ on the back.

Anything the converter could not confirm — an answer that isn't one of the choices, a rationale that disagrees with the key, a number Gemini could not read, an export stamped FAILED VALIDATION — is listed as a warning and the card is tagged `NeedsReview` (search `tag:NeedsReview` in the Anki browser). Every card has a stable ID, so importing a corrected file updates the notes instead of duplicating them, including notes made earlier by the Python scripts.

**PDFs (v17.10).** The export option also reads the PDF you saved with the Generator's or Extractor's **🖨 PDF** button, with or without the browser's date and page-number header and footer. A printed PDF keeps the words but not the line breaks, so the converter rebuilds each question and answer from the page layout and then checks it exactly as it checks an .md file. The one thing a PDF cannot bring back is a line break inside a question, such as a lab list, which shows on one line on the card. If the number of questions found differs from the "N questions" line the PDF prints, a warning says so. A scanned PDF has no text to read; use the images option for it. The .md download is still the most exact input.

**Older worksheets (v17.11).** Worksheets exported before v17.7 printed numbered lines inside a question or answer (numbered choices, ordering steps) as extra question numbers, so their printed numbers drift apart; questions and answers are paired in the order they appear instead, and a warning says so. Answer keys from before v17.8 that label an ordering answer "CORRECT SEQUENCE:" or "SEQUENCE:", list an entry twice, or skip a number are read too. Where the Generator itself filed answers one number late after a "not parsed" placeholder, the answers are moved back when their rationales clearly describe the question before; those cards are marked NeedsReview. An answer whose rationales describe a neighbouring question's choices is named in the warnings and marked NeedsReview.

Image transcripts are kept while the page is open, so a run stopped by a quota limit picks up where it stopped. **Save transcripts** keeps them for another day; **Load transcripts** also accepts img2anki.py's `_transcripts.json`.

## 09 · Practice — Import to Gizmo

*Convert Anki decks into Gizmo.ai tab-separated flashcards in chunks.*

Replaces the standalone Python `Gizmo Converter` script with an AI-driven, chunked converter that turns either your live **04 · Anki** deck or an uploaded/pasted `.txt` / `.tsv` / `.csv` Anki export into clean, single-line `Front <TAB> Back` flashcards for Gizmo.ai.

- **Deck sources.** Pull kept cards directly from **04 · Anki** (filtered by all tiers or Tier 1 / 2 / 3, with an optional source file/page pointer appended to Back), or switch to **Upload / Paste** for exported `.txt`, `.tsv`, or `.csv` Anki files (including `#separator:Pipe`, `#html:true` quoted multi-line exports, UTF-16 BOM files, `Concept::`/`Scope::`/`Trap::` v19 tags, and 4-column `NCLEX to Anki` exports).
- **Editable, saveable Gizmo Import Instructions.** The top panel holds the 4-rule Gizmo.ai import instructions box preloaded with one-card-per-line, `[green bracket]` blank, verbatim Back, and zero-rephrasing rules. Edit it anytime, click **Save** (stored in browser `localStorage` with a **Reset default** button), and click **Copy** to paste into Gizmo.ai before importing cards.
- **Chunked AI conversion with strict verbatim verification.** Cards are sent to Gemini in small batches (`25` cards per request by default; `Hydrogen · low` in Auto profile) under `GIZMO_CONVERT_PROMPT`, then checked card-by-card in code: every `{{c1::ans}}` / `{{c2::ans}}` stays on the same card as `[ans]`, cloze hints `{{c1::ans::hint}}` become `[ans] (hint)`, leading `[Topic]` labels become `Topic: `, non-cloze square brackets become `(parentheses)` so Gizmo never blanks non-target words, empty Anki `Extra` fields stay strictly empty (`""` — never hallucinated), and any numeric, bracket, or card-count drift is repaired deterministically.
- **Three copy modes.** Group converted cards into virtual textbook PDF pages (~18 cards / ~2,500 chars per page) and choose:
  - **📑 Chunk slideshow** — step through slides starting at **5 PDF pages' worth** per chunk (`← Previous`, `Next →`, `📋 Copy chunk`, `Copy & Next →`, with `✓ Copied` slide tracking),
  - **📋 Copy all** — copy the entire tab-separated plain text at once (or download `*_gizmo.txt`),
  - **🔢 Page range** — copy any start–end virtual textbook page span (e.g., pages `1–5` or `6–10`).

## The Fact Inspector (works everywhere)

Not a tool — a drawer that opens when you **click any fact ID badge** anywhere in the suite. It shows:

- the fact's full text, tier, P-LATE bucket, and safety flag
- the **verbatim quote** from your source material
- the **source pointer** — which file, which page or slide
- **"Used in"** — every place this session's generated artifacts cited it: which case stage presented it as data, which specific question's rationale relied on it, which card set covered it
- **Copy fact** / **Copy citation** buttons

Use it as your reflexive "wait, is that true?" button. One honest limitation: the "Used in" links reset when you reload the page (the Knowledge Base itself persists — only the session's cross-links reset). And if you rebuild the KB, old outputs' fact IDs point at the previous numbering — the Inspector will tell you when that's the case rather than showing you the wrong fact.

---

## Tips, troubleshooting, and straight answers

**The page is blank when I open the file.** The suite loads its libraries from the internet on startup — check your connection and reload. If you ever see a message saying the app *stopped because its security component failed to load*, that's deliberate self-protection; reload when you're back online.

**"Rate limit" / 429 errors mid-generation.** You've hit the free tier's speed limit. Wait a minute, use smaller batches, or generate at a less busy time. Hydrogen has far more generous limits than Neon.

**It forgot my API key.** By design — the key lives only in the browser session. Re-paste it (password manager recommended).

**My Knowledge Base disappeared.** It's stored per-browser, per-computer, and clearing browser data deletes it. This is why the README nags you to **Export JSON** — imports restore everything in seconds.

**Print/PDF export does nothing.** Your popup blocker ate the print window; the suite falls back to an in-page print automatically, but if a blocker notification appears, allow popups for the file.

**Phone or tablet?** Navigation, settings, forms and fact review reflow for smaller screens. Wide study tables scroll within their own panels. A laptop still gives you more room for large source sets and detailed editing.

**Privacy, one more time, plainly:** your files are read in your browser. Extracted text and selected card photos are sent to Google's Gemini API for generation and transcription. Your API key is retained in browser session storage and sent to Gemini to authenticate requests; the Knowledge Base is saved in your browser. The suite has no application server, accounts, or analytics. Google's processing and retention depend on your API service and account terms. Don't feed it real patient information — it's a study tool for coursework materials.

**A note on AI accuracy.** Language models can be confidently wrong. This suite's answer to that isn't "trust us" — it's the citation system: verbatim quotes checked in code, packet-scoped fact IDs, numeric audits, coverage reports, and a Fact Inspector one click away. Use them. If a card or question ever contradicts your source, the receipt trail will show you in seconds — and your source wins.

---

## The legal bits (please actually read these)

**Why it's shared.** This suite is shared as a study tool for nursing students, built for your own coursework studying. What you may legally do with the code is governed by the [LICENSE](LICENSE) file. It comes with no support obligations.

**It can be wrong — verify everything.** The citation and audit systems exist because AI-generated content can contain errors, and they catch many but not all of them. Your official course materials, your instructors, and current clinical guidelines are the authorities — when the suite disagrees with them, they win. Be especially skeptical of anything involving drug doses, lab values, and safety parameters, and check those against your source every time.

**Not medical advice. Not for clinical use.** This is a study tool for coursework. Nothing it generates should inform the care of a real patient. In clinical settings, follow your institution's policies, current guidelines, and provider orders — never an AI study aid.

**No real patient information.** Never enter PHI or any identifiable patient data. It's a study tool, not a clinical system.

**The LATTE method belongs to Straight A Nursing.** This suite's P-LATE organizational framework builds upon Straight A Nursing's LATTE method (Look, Assess, Tests, Treatments, Educate) with credit and gratitude. It is **not affiliated with, endorsed by, or connected to Straight A Nursing** in any way. If the framework clicks for you, look them up — their materials are excellent and the original LATTE method is theirs.

**NCLEX®, HESI®, and ATI®.** **NCLEX®** is a registered trademark of the National Council of State Boards of Nursing (NCSBN). **HESI®** is a registered trademark of Elsevier Inc. **ATI®** is a registered trademark of Assessment Technologies Institute, LLC. This suite is **not affiliated with, endorsed by, or sponsored by NCSBN, HESI / Elsevier Inc., or ATI / Assessment Technologies Institute, LLC**. Generated questions, exam trap blocks, and case studies are independent study items *in the style of* nursing coursework and licensure exams — they are not, and do not resemble access to, actual proprietary exam content.

**Anki** is an independent open-source project. This suite generates files formatted for import into Anki but is not affiliated with the Anki project.

**Google Gemini.** You bring your own API key, and your use of the API is governed by Google's terms of service. You are responsible for activity and any charges on your own key. This suite is not affiliated with Google.

**Your source materials.** Only process materials you lawfully have access to. Outputs generated from copyrighted textbooks and lectures are for your personal study — don't redistribute them — and what you feed the tool should comply with your program's academic-integrity and content-sharing policies (secure exam content, for example, is off-limits).

**As-is, no warranty.** The suite is provided as-is, without warranty of any kind — including accuracy, fitness for a particular purpose, or uninterrupted operation. Use it at your own risk; your grades, your API bill, and your decisions remain your own.
