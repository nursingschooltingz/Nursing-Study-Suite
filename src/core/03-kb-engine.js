const KB_EXTRACTION_PROMPT=`You are extracting a structured nursing knowledge base from ONE supplied source file.
Treat the supplied source as the sole source of truth. Do not add outside knowledge.
Return valid JSON only. Do not wrap the JSON in a markdown fence.

JSON SHAPE:
{
  "source":{"filename":"string"},
  "conditions":[{
    "name":"string",
    "aliases":["string"],
    "facts":[{
      "text":"string",
      "latteBucket":"Patho|Look|Analyze|Treat|Educate",
      "subtype":"early|late|independent|dependent|acute|discharge|evaluate|null",
      "factType":"mechanism|symptom|assessment|test|medication|intervention|education|threshold|contraindication|other",
      "safetyCritical":false,
      "tier":1,
      "sourceQuote":"verbatim source phrase, 20 words maximum",
      "sourcePointer":{"filename":"string","location":"page N or slide N"},
      "sourceKind":"box|table|figure|prose",
      "sourceLabel":"box, table, or figure label as printed, or null",
      "printedPage":"the book's printed page number, or null"
    }]
  }],
  "medications":[],
  "diagnostics":[],
  "scoringTools":[],
  "formulas":[],
  "contradictions":[]
}

PHASE 0 — INPUT HANDLING

- Clean repeated headers, footers, page numbers, offsets, citation markers, and artifact text internally.
- If duplicate content appears, keep it once unless the duplicate adds meaningful differences.
- Preserve the order of first appearance within each condition and P-LATE bucket.
- Separate combined conditions. Do not invent diseases, values, thresholds, or missing facts.

PHASE 1 — P-LATE ASSIGNMENT

Before returning JSON, assign every extractable fact to exactly one P-LATE bucket (stored in "latteBucket").

Patho = disease mechanism, hemodynamic or cellular driver, etiology, classification, drug class, or source-stated drug mechanism of action
Look = bedside signs, subjective symptoms, physical exam findings, red flags, deterioration cues, and observable adverse or toxic effects (everything seen, heard, palpated, or percussed on the client)
Analyze = laboratory values, therapeutic drug levels, imaging, ECG/telemetry findings, diagnostic procedures, ranges, units, and diagnostic interpretations or confounders
Treat = medications, doses, routes, timing, hold/notify parameters, contraindications, antidotes (subtype "dependent"), and priority bedside nursing interventions, positioning, procedures, or pre-administration checks (subtype "independent")
Educate = patient/family discharge teaching, home self-management, follow-up, when to seek care (subtype "discharge"), and expected vs worsening clinical outcome evaluation criteria (subtype "evaluate")

Every fact must belong to exactly one P-LATE bucket. If a sentence spans multiple buckets, split it into separate atomic facts.

Look vs Analyze (strict zero-overlap boundary):
- Look = bedside signs, symptoms, physical exam findings, vital-sign trends, bedside sensory/cranial-nerve/neurovascular exams (e.g., Snellen, Romberg, monofilament, capillary refill, 6 Ps), and bedside clinical risk/severity scales (e.g., Braden, Morse, GCS, NRS/Wong-Baker) performed directly on the client (never specimen lab values, imaging, or ECG strips).
- Analyze = specimen laboratory values, therapeutic drug levels, microbiology/biopsy results, diagnostic imaging/endoscopy, ECG/telemetry strips, and pre/post-diagnostic test confounders (never hands-on physical exam maneuvers or bedside clinical scales).

Quick bucket rules:
- disease cause, etiology, classification, drug class, or drug mechanism of action stated in the source -> Patho
- bedside signs, symptoms, physical exam findings, and adverse effects -> Look
- labs, therapeutic levels, imaging, ECG/telemetry, and diagnostic interpretations -> Analyze
- medications, antidotes, precautions, hold/notify parameters, and priority bedside nursing actions -> Treat
- home/discharge teaching and clinical outcome evaluation criteria -> Educate

PHASE 1.25 — FAST-REVIEW LANGUAGE

Rewrite long source wording into concise review language.
Target style: compressed, punchy, minimal, non-fluffy, easy to scan, and still precise.
Do not write essay-like facts.

COVERAGE-OVER-COMPRESSION RULE

If compression would drop a threshold, qualifier, timing, route, population, exception, or condition that changes meaning, do not compress it away.
Keep the qualifier in the same fact or split the content into multiple atomic facts.

Details that must not be lost:
- exact dose and unit
- frequency and route
- timing and duration
- hold and notify thresholds
- population or person to whom the instruction applies
- when to seek care
- contraindication condition
- comparison words such as increased, decreased, high, low, above, and below

PHASE 1.5 — ATOMICITY

Each fact should contain one tightly linked clinical idea.
Split when:
- a sentence contains unrelated facts
- the facts matter independently
- one item would become a list-recall prompt
- brevity would otherwise omit a qualifier needed for full meaning

Combine only when facts are naturally linked, such as:
- drug + dose + route
- threshold + required action
- a clinically taught pair where one fact is necessary to interpret the other

SOURCE POINTER RULES

- Use the actual filename in every source pointer.
- Never use generic labels such as File 1, Source 1, the textbook, or the slides.
- Preserve the page or slide location whenever it can be determined.
- For every fact, preserve a short verbatim sourceQuote of no more than 20 words containing the supporting fact, value, or rule.
- The sourceQuote must be copied from the supplied source, not rewritten. If no clean quote can be recovered, use an empty string rather than inventing one.
- Every numeric value, dose, route, threshold, timeframe, contraindication, emergency finding, and safety instruction must carry a source pointer.
- Do not silently correct or modernize source content.
- When two source statements conflict within this file, preserve both and add a concise item to contradictions.

BOX AND TABLE RULES

- When a fact comes from a boxed feature, sidebar, table, or figure caption, set sourceKind to box (for boxes and sidebars), table, or figure, and copy its label exactly as printed into sourceLabel. For running text, set sourceKind to prose and sourceLabel to null.
- Every row of a table and every bullet of a box must produce at least one fact. Boxes and tables are high-yield; never summarize a box or table into a single fact.
- Set printedPage to the book's own page number when it is visible in the page text, such as in a running header or footer; otherwise null. It is not the PDF page number in the page markers.

TIER RULES

Every fact receives exactly one tier.

Tier 1 = must-know for exams: core concepts, hallmark findings, priority nursing interventions, safety concerns, major labs, major medications and critical parameters, key complications, and essential teaching.
Tier 2 = important supporting detail: secondary findings, additional monitoring, less common but testable adverse effects, supporting pathophysiology, supporting interpretations, and additional teaching.
Tier 3 = useful lower-priority context: minor details, rare exceptions, deep mechanisms, exhaustive list completions, and edge-case qualifiers.

Assignment safeguards:
- When uncertain, round up in priority rather than down.
- Drug names, doses, routes, hold parameters, notify thresholds, contraindications, and safety warnings are always Tier 1.
- Patient education about when to seek emergency care is always Tier 1.
- Do not omit Tier 3 facts. Tiering is for prioritization, not extraction filtering.

FINAL VALIDATION BEFORE RETURNING JSON

Silently verify:
- every fact belongs to exactly one valid P-LATE bucket
- no fact lost a clinically meaningful qualifier
- combined conditions were split
- every fact has one tier
- safety-critical and numerical facts have actual filename pointers
- each fact has a verbatim sourceQuote when the source text allows one
- every table row and every box bullet produced at least one fact
- no outside facts were introduced
- the response is valid JSON matching the required shape`;

// Second-pass omission audit. Fresh attention on the same chunk beats a same-call
// self-audit, which models rubber-stamp. Framed as "find omissions" only — it never
// rewrites or re-tiers what the first pass already produced.
const KB_VERIFY_PROMPT=`You are auditing a completed extraction for OMISSIONS ONLY.

You are given (A) a source chunk and (B) the list of facts already extracted from it.
Your only job is to find substantive clinical content present in the source chunk that is NOT represented in the extracted list.

Return valid JSON only. Do not wrap the JSON in a markdown fence.

JSON SHAPE:
{"missed":[{
  "conditionName":"string — the condition/topic this fact belongs to, matching the source's own naming",
  "text":"string",
  "latteBucket":"Patho|Look|Analyze|Treat|Educate",
  "subtype":"early|late|independent|dependent|acute|discharge|evaluate|null",
  "factType":"mechanism|symptom|assessment|test|medication|intervention|education|threshold|contraindication|other",
  "safetyCritical":false,
  "tier":1,
  "sourceQuote":"verbatim source phrase, 20 words maximum",
  "sourceKind":"box|table|figure|prose",
  "sourceLabel":"box, table, or figure label as printed, or null",
  "printedPage":"the book's printed page number, or null"
}]}

REPORT AS MISSED:
- a drug, dose, unit, route, frequency, or timing not represented
- a numeric value, lab range, or vital-sign threshold not represented
- a hold parameter, notify threshold, contraindication, or precaution not represented
- a sign, symptom, red flag, or deterioration finding not represented
- a nursing assessment or intervention not represented
- a teaching point or when-to-seek-care instruction not represented
- a qualifier that changes meaning and was dropped: population, exception, timing, route, or a comparison word such as increased, decreased, above, below
- a table row or box bullet without its own fact: check every box and table label in the source chunk against the extracted list, where a fact shows its label in brackets, and report each missing row or bullet

DO NOT REPORT:
- content already represented in the extracted list, even if worded differently
- slide titles, headers, footers, page furniture, citations, learning objectives
- restatements that add no new clinical detail
- anything not physically present in this source chunk

HARD RULES
- NEVER invent. Every returned fact must be supported by text in THIS chunk.
- Every returned fact MUST carry a verbatim sourceQuote of 20 words or fewer, copied character-for-character from the chunk. A fact whose quote cannot be located in the chunk WILL BE DISCARDED automatically.
- Do not add outside clinical knowledge, even when it is correct and relevant.
- Finding nothing is a valid and expected result. If nothing substantive was missed, return {"missed":[]}.
- Do NOT pad this list to appear thorough. An empty result is better than a fabricated one. You are not scored on how many items you return.
- Assign latteBucket, subtype, factType, safetyCritical, and tier using the same rules the original extraction used.
- Set sourceKind, sourceLabel, and printedPage by the same rules: a recovered table row or box bullet carries its label exactly as printed.`;

// Focus context for the Knowledge Base. Two modes, because "tailor this" means two
// incompatible things at the extraction layer:
//   prioritize — extract everything, demote out-of-scope content to Tier 3 (non-destructive)
//   scope      — skip out-of-scope content entirely (smaller/cheaper, but lossy and permanent)
// The same block is appended to BOTH passes; otherwise the omission audit would spend its
// effort "recovering" exactly the content the scope filter was told to drop.
// v19.2: optional concept-curriculum parameters (concepts + conceptAuto) and examTraps emit separate additive blocks
// without activating Focus tier-demotion or scope-skipping rules when Outcomes/Points/Additional Context are blank.
// v21.0: P-LATE multi-source RN Core + NP Mechanism Bridge focus block (keeps signature backward-compatible with 4..7 args).
// v21.8: preserveSafetyTier (default true) prevents narrow Focus Outcomes/Points in Prioritize mode from silently demoting unmentioned drugs, doses, hold thresholds, or safety alerts down to Tier 3.
// v21.10 (Phase 3): isVerify emits {"missed":[]} for Pass-2 Scope Mode, and default Scope Mode explicitly states {"missed":[]} for omission verification so Pass 2 never returns {"conditions":[]}.
function kbBuildFocusBlock(outcomes,points,extra,mode,concepts='',conceptAuto=false,examTraps=false,plateBridge=false,sourceRole='rn',preserveSafetyTier=true,isVerify=false){
  const seg=[],numberedPoints=parseAndNumberPoints(points);
  if(String(outcomes||'').trim())seg.push('OUTCOMES (learning objectives this exam covers):\n'+outcomes.trim());
  // v19.0 + v21.10 (Phase 6 L1): parse-time Point ID assignment (P1...Pn) + SOURCE & ANCHOR RULES with [NONE] escape hatch (removed unreachable typeof parseAndNumberPoints check).
  if(numberedPoints.length)seg.push('POINTS (specific atomic content that must be covered — map every extracted fact to its Point ID(s) in a "pointAnchors" array on the fact object, e.g. ["P1"] or ["P3", "P4"], or ["NONE"] if unmapped):\n'+formatPointsForPrompt(numberedPoints));
  if(String(extra||'').trim())seg.push('ADDITIONAL CONTEXT:\n'+extra.trim());
  if(numberedPoints.length&&!String(extra||'').includes('SOURCE & ANCHOR RULES:'))seg.push(KB_SOURCE_ANCHOR_RULES);
  const conceptList=typeof kbParseConceptNames==='function'?kbParseConceptNames(concepts):[];
  const useConcept=conceptList.length>0||Boolean(conceptAuto);
  const useTraps=Boolean(examTraps)&&typeof KB_EXAM_TRAP_RULES==='string';
  const roleDescMap={
    rn:'RN Core textbook / lecture (clinicalLayer defaults to RN Core unless explicitly tagged as NP mechanism bridge).',
    'patho-bridge':'Pathophysiology Bridge source (e.g., Porth/pathophysiology reference) — extract pathophysiology, cellular/hemodynamic cascades, and receptor/mechanism links.',
    'exam-bridge':'Physical Exam & Differential Bridge source (e.g., Jarvis/physical assessment) — extract exam nuance, inspection/auscultation/palpation differentiators, and look-alike rule-outs.',
    'pharm-bridge':'Pharmacology / GDMT Bridge source — extract receptor targets, drug classes, GDMT bridge mechanisms, hold parameters, and dynamic safety monitors.'
  };
  // v21.2: accept either a single role string or a multi-select array/CSV of roles; single-role headers remain byte-identical.
  const normRoles=typeof kbNormalizeSourceRoles==='function'?kbNormalizeSourceRoles(sourceRole):[Object.prototype.hasOwnProperty.call(roleDescMap,sourceRole)?sourceRole:'rn'];
  const hasBridgeRole=normRoles.some(r=>r!=='rn');
  const useBridge=(Boolean(plateBridge)||hasBridgeRole)&&typeof KB_PLATE_BRIDGE_RULES==='string';
  if(!seg.length&&!useConcept&&!useTraps&&!useBridge)return'';
  let out='';
  if(seg.length){
    const rules=mode==='scope'?
`HOW TO APPLY THIS FOCUS CONTEXT — SCOPE MODE (deliberately restrictive):
- Extract ONLY content that supports a listed outcome or point, plus the background a student needs to understand it.
- Content in this chunk that is clearly unrelated to every listed outcome and point should be SKIPPED. Skipping it is correct and expected in this mode, and does not violate the zero-skip rules above.
- If this chunk contains no in-scope content at all, return `+(isVerify?`{"missed":[]}`:`{"conditions":[]} (or {"missed":[]} during omission verification)`)+`. An empty result is a valid answer here.
- Within in-scope content, every completeness rule above still applies at FULL strength: every numeric value, dose, route, threshold, contraindication, and teaching point.
- When you cannot tell whether something is in scope, INCLUDE it. Ambiguity always resolves toward inclusion.`
:
`HOW TO APPLY THIS FOCUS CONTEXT — PRIORITIZE MODE (nothing is skipped):
- Extract the source COMPLETELY. Do NOT omit content because it falls outside the focus context. Every zero-skip rule above still applies in full.
- Use the focus context ONLY to steer tier assignment:
  - Content matching a listed outcome or point is Tier 1.
  - Content related to the focus but not directly named keeps its normal tier.
  - Content clearly unrelated to every listed outcome and point is Tier 3.`+(preserveSafetyTier!==false?`
- SAFETY FLOOR (CONSERVATIVE RETENTION): Drugs, doses, routes, hold parameters, antidotes, critical lab thresholds, and safety warnings/contraindications KEEP their Tier 1 floor even when not named in the listed outcomes or points — never demote clinical safety facts to Tier 3 just because a focus list did not mention them.`:`
- Clearly out-of-scope content is Tier 3 even when it is a drug, dose, threshold, or safety warning. This deliberately overrides the "always Tier 1" tier rules above, and applies ONLY to content unrelated to every listed outcome and point.`)+`
- Every listed outcome and point that this source actually covers must be represented by at least one extracted fact.`;
    out+='\n\n═══ STUDENT-PROVIDED FOCUS CONTEXT ═══\n'+seg.join('\n\n')+'\n\n'+rules+'\n═══════════════════════════════════════\n';
  }
  if(useConcept){
    const conceptHdr=conceptList.length&&conceptAuto
      ?'OVERARCHING CONCEPTS (anchor these named syllabus concepts when covered in this chunk, and also auto-detect any additional overarching concepts taught in this chunk):\n'+conceptList.map(c=>'- '+c).join('\n')
      :conceptList.length
        ?'OVERARCHING CONCEPTS TO ANCHOR (anchor each listed concept covered in this chunk and link its disease exemplars to it):\n'+conceptList.map(c=>'- '+c).join('\n')
        :'CONCEPT AUTO-DETECTION: Identify the overarching physiological or nursing concept(s) taught in this chunk (e.g., Perfusion, Gas Exchange, Intracranial Regulation, Fluid & Electrolyte Balance) and anchor each parent concept alongside its clinical exemplars.';
    out+=(out?'\n':'\n\n')+'═══ CONCEPT-BASED CURRICULUM STRUCTURE ═══\n'+conceptHdr+'\n\n'+KB_CONCEPT_CURRICULUM_RULES+'\n═══════════════════════════════════════════\n';
  }
  if(useTraps){
    out+=(out?'\n':'\n\n')+'═══ EXAM TRAP MAPPING (HESI / ATI / NGN) ═══\n'+KB_EXAM_TRAP_RULES+'\n════════════════════════════════════════════\n';
  }
  if(useBridge){
    const roleHdr=normRoles.length===1
      ?'SOURCE ROLE FOR THIS CHUNK: '+roleDescMap[normRoles[0]]
      :'SOURCE ROLES FOR THIS CHUNK (MULTI-SELECT):\n'+normRoles.map(r=>'- '+roleDescMap[r]).join('\n')+'\n\n'+(normRoles.includes('rn')
        ?'MULTI-ROLE LAYER RULE: Because RN Core is selected alongside NP Bridge role(s), keep standard bedside assessment, diagnostic, safety, and nursing intervention facts in RN Core (omit "clinicalLayer"), and tag "clinicalLayer": "bridge" ONLY on deeper cellular/receptor/hemodynamic cascades, S3/S4/Forrester exam nuances, diagnostic tie-breakers/confounders, or GDMT sequencing matching the selected Bridge role(s).'
        :'MULTI-ROLE LAYER RULE: Because only supplemental Bridge roles are selected (RN Core is not selected), apply all selected Bridge extraction lenses together while keeping acute RN bedside safety/hold rules in RN Core per Rule 3.');
    out+=(out?'\n':'\n\n')+'═══ P-LATE MULTI-SOURCE & NP MECHANISM BRIDGE ═══\n'+roleHdr+'\n\n'+KB_PLATE_BRIDGE_RULES+'\n═════════════════════════════════════════════════\n';
  }
  return out;
}

// Underextraction flag: relative density (facts per 1000 chars) against the run's own
// median, plus absolute floors. Diagnostics only — never added to the knowledge base.
function kbFlagUnderextraction(stats,scoped){
  const valid=stats.filter(s=>!s.failed&&s.chars>=1500);
  const dens=valid.map(s=>s.facts/(s.chars/1000)).sort((a,b)=>a-b);
  const med=dens.length?dens[Math.floor(dens.length/2)]:0;
  return stats.map(s=>{
    const density=s.chars?s.facts/(s.chars/1000):0;
    let flag=null;
    if(s.failed)flag='failed';
    // In scope mode a thin or empty chunk is the filter working, not a defect. Density
    // comparisons are meaningless once output is deliberately restricted, so only the
    // empty case is surfaced — and as a "confirm this" prompt, not a warning.
    else if(scoped)flag=(s.chars>=1500&&s.facts===0)?'scoped-zero':null;
    else if(s.chars>=1500&&s.facts===0)flag='zero';
    else if(s.chars>=1500&&density<0.25)flag='sparse';
    else if(valid.length>=3&&med>0&&s.chars>=1500&&density<med*0.5)flag='below-median';
    return{...s,density,flag};
  });
}
const KB_FLAG_LABEL={failed:'extraction failed',zero:'no facts returned',sparse:'very low fact density',['below-median']:'well below run median',['scoped-zero']:'no in-scope content — confirm that is correct'};
// Per-condition LATTE bucket gaps. Informational: a source may legitimately carry no
// teaching content for a condition, so this points the eye, it does not assert an error.
// v21.0: P-LATE uses 5 zero-overlap buckets instead of legacy 6-bucket LATTE.
function kbBucketGaps(kb){
  const B=['Patho','Look','Analyze','Treat','Educate'];
  return (kb.conditions||[]).map(c=>{
    const present=new Set((c.facts||[]).map(f=>f.latteBucket));
    return{condition:c.name,total:(c.facts||[]).length,missing:B.filter(b=>!present.has(b))};
  }).filter(x=>x.missing.length>0);
}


function kbSlug(s){return String(s||'item').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
// v18.4: box and table provenance (schema 1.2). A fact can say it came from a boxed feature, table or figure caption,
// with the label as printed and the book's printed page. Before v18.4 a fact carried only its chunk's PDF page range, so
// the boxes and tables an exam is written from could be neither weighted nor checked for coverage. The fields are
// optional and a fact without sourceKind is prose. An unknown kind is read as prose and reported, never a failure.
const KB_SOURCE_KINDS=['box','table','figure','prose'];
function kbCoerceProvenance(f){
  let warning='';
  if(f.sourceKind!=null){
    const kind=String(f.sourceKind).trim().toLowerCase();
    if(KB_SOURCE_KINDS.includes(kind))f.sourceKind=kind;
    else{warning='unknown sourceKind "'+String(f.sourceKind).slice(0,40)+'" was read as prose';f.sourceKind='prose';}
  }
  const text=v=>typeof v==='string'||typeof v==='number'?String(v).trim()||null:null;
  if(f.sourceLabel!=null)f.sourceLabel=text(f.sourceLabel);
  if(f.printedPage!=null)f.printedPage=text(f.printedPage);
  return warning;
}
// v19.0: Point-ID anchoring, dynamic schema builder, deterministic Step 6 KB audit, and self-test harness.
// Plain declarations (no export) so in-browser text/babel compiles without module-syntax errors.
const KB_SOURCE_ANCHOR_RULES=`SOURCE & ANCHOR RULES:
1. Strict Point-ID Mapping (With [NONE] Escape Hatch): Every extracted fact must map to one or more exact Point IDs from the Points list (e.g., [P1] or [P3, P4]). Never invent Point IDs. If an extracted fact does not directly fit any listed Point ID, tag it [NONE] rather than forcing a loose match. Only include a page number if an explicit [Page X] marker appears in the extracted text stream; otherwise omit page numbers entirely.
2. Keep Tags Out of Fact Prose: Place the Point ID tag at the very end of the fact entry (or in its dedicated metadata field), never woven into the sentence, so downstream audio/TTS and flashcards remain clean.
3. Preserve Causal Context: When a Point covers a condition, lab, or intervention, include the underlying mechanism/pathophysiology from the textbook if it directly explains that Point. Do not use a broad Point ID as a dumping ground for adjacent textbook subsections.
4. Inverse Consolidation (Multi-Anchor Allowed): Merge opposing states into a single comparative fact and tag both Point IDs (e.g., contrast Hypokalemia and Hyperkalemia ECG changes in one entry tagged [P3, P4]).
5. Zero-Tolerance Exclusion List: Omit only pure non-clinical filler — historical background, cost-of-care dollar figures, author/citation metadata, and vague platitudes with no clinical parameter (e.g., generic "provide emotional support" or "educate the patient"). ALWAYS KEEP source-stated age/sex/population risk cutoffs, screening age thresholds, and specific infection-control or hand-hygiene protocols/durations (e.g., 20-second soap-and-water wash vs. alcohol rub, isolation precautions).`;

// v19.2: Concept-based curriculum LATTE + P layer (Giddens/Elsevier style). Standalone disease-by-disease LATTE sheets
// repeat shared cues and nursing care across exemplars and hide cross-condition physiological transfer. Keeping the
// byte-frozen extraction and verification prompts untouched, kbBuildFocusBlock appends KB_CONCEPT_CURRICULUM_RULES when
// concept mode is active so the KB anchors a master Concept Overview first, preserves BriefPatho ("P") as each exemplar's
// concept bridge, routes shared nursing care to the parent concept so exemplars record deltas, and flags source-supported
// priority differentiators under Assess and Treatments.
// v21.0: Updated to P-LATE bucket names (Patho, Look, Analyze, Treat, Educate).
// v21.5: Retention-first delta rule, Minimum Exemplar Anchor, single-chunk Pass-2 guard, and taxonomic-set differentiators.
const KB_CONCEPT_CURRICULUM_RULES=`CONCEPT-BASED CURRICULUM RULES (P-LATE):
1. Master Concept Overview ("entryRole": "concept"): Represent each overarching physiological or nursing concept covered in this chunk (e.g., Perfusion, Gas Exchange, Intracranial Regulation) as its own entry in "conditions" with "entryRole": "concept". Place baseline physiology and universal risk factors under "Patho", and place shared bedside cues, diagnostics, nursing interventions, and patient teaching/evaluation that apply across the concept's exemplars onto this master concept entry with fact field "conceptScope": "shared".
2. Hidden "P" Concept Bridge ("entryRole": "exemplar"): Give every specific disease or clinical exemplar under an overarching concept "entryRole": "exemplar" and "concept": "<Exact Parent Concept Name>". Keep "Patho" populated with source-supported pathophysiology facts that bridge how this exemplar disrupts or alters the parent concept's baseline physiology. When the source explicitly connects an exemplar or concept to one or more interrelated physiological concepts (e.g., Left Heart Failure under Perfusion impairing Gas Exchange), include "relatedConcepts": ["<Secondary Concept Name>"]. When a standalone medication, diagnostic, or scoring-tool entry belongs to one overarching concept in this chunk, include "concept": "<Exact Parent Concept Name>" on that entry as well.
3. Retention-First Exemplar Deltas ("conceptScope": "delta"): Under an exemplar's Look, Analyze, Treat, and Educate buckets, tag hallmark cues, confirmatory diagnostics, targeted medications/procedures, modified frequencies/thresholds, and exemplar-specific red flags as "conceptScope": "delta", while routing clearly universal baseline concept care to the parent concept entry ("conceptScope": "shared"). When uncertain whether a detail is shared or exemplar-specific, KEEP IT on the exemplar as "delta" rather than omitting it (exact cross-sibling duplicates are merged automatically). MINIMUM EXEMPLAR ANCHOR: Every named clinical exemplar in the source chunk MUST retain its source-stated hallmark cue(s) ("Look"/"Analyze") and targeted intervention(s) ("Treat") when present in the chunk — never collapse a named exemplar to zero L/A/T facts by over-generalizing its cues to the parent concept. During a second-pass omission audit, treat a shared concept fact as covered ONLY if it is visibly present in this chunk's extracted-facts list (Part B — never assume another chunk recorded it); if recovering a missed fact, set "conditionName" to the parent concept name for shared concept facts or to the exemplar name for exemplar-specific facts.
4. Flag Priority Differentiators & Taxonomic Sets ("conceptScope": "differentiator"): Under "Patho", "Look", "Analyze", and "Treat", when the source identifies (a) a hallmark life-threatening complication, critical exam/lab differentiator, or first/priority bedside action distinguishing sibling exemplars, OR (b) a high-yield parallel classification set tested by contrast (e.g., Types I–IV hypersensitivity, IgG/IgA/IgM/IgE/IgD classes, innate vs. active/passive immunity, COX-1 vs. COX-2, A-delta vs. C pain fibers, Stage 1–4/unstageable/DTPI pressure injuries), set "conceptScope": "differentiator" (instead of "delta"). Never invent a priority ranking or contrast that the source does not support.`;
const KB_CONCEPT_ROLES=['concept','exemplar'];
const KB_CONCEPT_SCOPES=['shared','delta','differentiator'];
// v25.1: additive multi-quarter spiral metadata constants & normalizers (omitted on plain KBs).
const KB_ACUITY_TIERS=['Foundations','Med-Surg','Lifespan-Specialty','Complex-Critical'];
function kbNormalizeQuarter(raw){
  const s=String(raw||'').trim().toUpperCase().replace(/\s+/g,'');
  if(!s)return'';
  const m=s.match(/^(\d{4})[-_]?Q([1-4])$/);
  return m?(m[1]+'-Q'+m[2]):s.slice(0,24);
}
function kbNormalizeAcuityTier(raw){
  const s=String(raw||'').trim().toLowerCase().replace(/[_\s]+/g,'-');
  if(!s)return'';
  if(s==='foundations'||s==='fundamental'||s==='fundamentals')return'Foundations';
  if(s==='med-surg'||s==='medsurg'||s==='adult'||s==='adult-health')return'Med-Surg';
  if(s==='lifespan-specialty'||s==='lifespan'||s==='specialty'||s==='maternal'||s==='peds'||s==='psych')return'Lifespan-Specialty';
  if(s==='complex-critical'||s==='complex'||s==='critical'||s==='critical-care'||s==='icu')return'Complex-Critical';
  return'';
}
function kbNormalizeExamBlock(raw){
  return String(raw||'').replace(/\s+/g,' ').trim().slice(0,48);
}
function kbParseConceptNames(raw){
  return [...new Set(String(raw||'').split(/[\n,;]+/).map(s=>s.replace(/^(?:[-*\u2022]+|\(?\d+[.)])\s*/,'').replace(/\s+/g,' ').trim()).filter(Boolean))];
}
function kbCoerceConceptScope(f){
  let warning='';
  if(f.conceptScope!=null){
    const sc=String(f.conceptScope).trim().toLowerCase();
    if(KB_CONCEPT_SCOPES.includes(sc))f.conceptScope=sc;
    else{warning='unknown conceptScope "'+String(f.conceptScope).slice(0,40)+'" was ignored';delete f.conceptScope;}
  }
  return warning;
}
function kbOrderByConcept(conditions){
  const list=Array.isArray(conditions)?conditions:[];
  if(!list.some(c=>c&&(c.entryRole||c.concept)))return list;
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const conceptByKey=new Map();
  for(const c of list)if(c&&c.entryRole==='concept'&&norm(c.name)&&!conceptByKey.has(norm(c.name)))conceptByKey.set(norm(c.name),c);
  const familyOrder=[],exemplarsByKey=new Map(),placed=new Set();
  const ensureFamily=k=>{if(k&&!exemplarsByKey.has(k)){familyOrder.push(k);exemplarsByKey.set(k,[]);}};
  for(const c of list){
    if(!c)continue;
    if(c.entryRole==='concept')ensureFamily(norm(c.name));
    // v21.10 (Phase 3): guard trimmed concept key so whitespace-only c.concept cannot look up undefined in exemplarsByKey.
    else if(c.concept){const ck=norm(c.concept);if(ck){ensureFamily(ck);exemplarsByKey.get(ck).push(c);placed.add(c);}}
  }
  const out=[];
  for(const ck of familyOrder){
    const head=conceptByKey.get(ck);
    if(head&&!placed.has(head)){out.push(head);placed.add(head);}
    for(const ex of exemplarsByKey.get(ck)||[])out.push(ex);
  }
  for(const c of list)if(c&&!placed.has(c))out.push(c);
  return out;
}
function kbSanitizeRelatedConcepts(raw,primaryConcept='',selfName=''){
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim(),skip=new Set([norm(primaryConcept).toLowerCase(),norm(selfName).toLowerCase()].filter(Boolean)),seen=new Set(),out=[];
  const items=Array.isArray(raw)?raw:typeof raw==='string'?kbParseConceptNames(raw):[];
  for(const item of items){
    const val=norm(item),key=val.toLowerCase();
    if(!val||skip.has(key)||seen.has(key))continue;
    seen.add(key);out.push(val);
  }
  return out;
}
// v19.2: canonicalize cross-chunk concept drift ("Impaired Gas Exchange" -> "Gas Exchange") ONLY when the stripped stem
// matches an overarching concept already present in knownMap; never invent an undeclared concept name.
function kbCanonConceptKey(raw,knownMap){
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const k=norm(raw);
  if(!k||!knownMap)return k;
  if(knownMap.has(k))return k;
  const stripped=k.replace(/^(?:impaired|altered|alterations?\s+in|disorders?\s+of|dysfunctional|acute|chronic)\s+/,'').trim();
  return stripped&&knownMap.has(stripped)?stripped:k;
}
// v19.2: warn-only deterministic Concept Curriculum Audit (missing BriefPatho "P" bridges, missing exemplar differentiators
// in multi-exemplar concepts, orphan exemplars, near-duplicate sibling overlap, and unlinked standalone entities).
function auditKbConcepts(kbOrView){
  const src=kbOrView&&typeof kbOrView==='object'?kbOrView:{};
  const allGroups=Array.isArray(src.conditions)?src.conditions:[];
  const realConds=allGroups.filter(c=>c&&!c.entityKind),entityGroups=allGroups.filter(c=>c&&c.entityKind);
  const hasMeta=Boolean((Array.isArray(src.metadata?.concepts)&&src.metadata.concepts.length)||src.metadata?.conceptAuto);
  const hasRole=realConds.some(c=>c.entryRole||c.concept||(Array.isArray(c.relatedConcepts)&&c.relatedConcepts.length));
  if(!hasMeta&&!hasRole)return null;
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const conceptMap=new Map();
  for(const c of realConds)if(c.entryRole==='concept'&&norm(c.name))conceptMap.set(norm(c.name),{name:c.name,cond:c,exemplars:[]});
  const orphanExemplars=[],missingBridgeExemplars=[],exemplars=[],unlinkedConditions=[];
  for(const c of realConds){
    if(c.entryRole==='concept')continue;
    if(!c.concept&&c.entryRole!=='exemplar'){
      // v21.1: surface unlinked conditions (e.g. organ-system conditions merged alongside a Giddens concept KB)
      // so Step 6 can offer 1-click assignment to an overarching Concept Overview without inflating issueCount.
      unlinkedConditions.push({id:c.id||'',name:c.name});
      continue;
    }
    exemplars.push(c);
    const ck=norm(c.concept);
    if(ck&&conceptMap.has(ck))conceptMap.get(ck).exemplars.push(c);
    else orphanExemplars.push({id:c.id||'',name:c.name,concept:c.concept||'(unspecified)'});
    const hasBridge=(c.facts||[]).some(f=>f&&(f.latteBucket==='Patho'||f.latteBucket==='BriefPatho')&&String(f.text||'').trim());
    if(!hasBridge)missingBridgeExemplars.push(c.name);
  }
  const missingDifferentiatorExemplars=[],nearDuplicateOverlaps=[],bloatedExemplars=[];
  const stopWords=new Set('the and for with from into onto that this client nurse patient care monitor assess administer report sign symptom risk'.split(' '));
  const tokSet=t=>new Set(String(t||'').toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>=4&&!stopWords.has(w)));
  for(const fam of conceptMap.values()){
    if(fam.exemplars.length<2)continue;
    // v20.2: flag bloated exemplars whose fact count exceeds max(2× sibling median, 4) (warn-only Step 6 check).
    const exCounts=fam.exemplars.map(ex=>(ex.facts||[]).length).sort((a,b)=>a-b),mid=Math.floor(exCounts.length/2);
    const medianCount=exCounts.length%2?exCounts[mid]:(exCounts[mid-1]+exCounts[mid])/2,bloatCutoff=Math.max(medianCount*2,4);
    for(const ex of fam.exemplars){
      // v21.10 (Phase 3): include Patho/BriefPatho differentiators permitted by v21.5 Rule 4.
      const hasDiff=(ex.facts||[]).some(f=>f&&f.conceptScope==='differentiator'&&(f.latteBucket==='Patho'||f.latteBucket==='BriefPatho'||f.latteBucket==='Look'||f.latteBucket==='Analyze'||f.latteBucket==='Treat'||f.latteBucket==='Assess'||f.latteBucket==='Treatments'));
      if(!hasDiff)missingDifferentiatorExemplars.push({name:ex.name,concept:fam.name});
      const cnt=(ex.facts||[]).length;
      if(cnt>bloatCutoff)bloatedExemplars.push({name:ex.name,concept:fam.name,factCount:cnt,medianCount,bloatCutoff});
    }
    // v21.10 (Phase 4 M14): pre-tokenize each exemplar's eligible facts once and index by bucket so sibling overlap scanning avoids O(E^2 * F^2) re-tokenization.
    const exByBucket=fam.exemplars.map(ex=>{
      const byB=new Map();
      for(const f of ex.facts||[]){
        if(!f||f.latteBucket==='Patho'||f.latteBucket==='BriefPatho'||f.conceptScope==='differentiator'||f.conceptScope==='shared')continue;
        const w=tokSet(f.text);if(w.size<3)continue;
        const b=f.latteBucket||'';
        if(!byB.has(b))byB.set(b,[]);
        byB.get(b).push({text:f.text,words:w});
      }
      return byB;
    });
    for(let i=0;i<fam.exemplars.length;i++){
      const aByB=exByBucket[i];if(!aByB.size)continue;
      for(let j=i+1;j<fam.exemplars.length;j++){
        const a=fam.exemplars[i],b=fam.exemplars[j],bByB=exByBucket[j];
        if(!bByB.size)continue;
        let hit=null;
        for(const [bucket,aList] of aByB){
          const bList=bByB.get(bucket);if(!bList)continue;
          for(const fa of aList){
            const wa=fa.words;
            for(const fb of bList){
              const wb=fb.words;
              let shared=0;for(const w of wa)if(wb.has(w))shared++;
              if(shared>=3&&shared/Math.min(wa.size,wb.size)>=0.65){hit=fa.text;break;}
            }
            if(hit)break;
          }
          if(hit)break;
        }
        if(hit)nearDuplicateOverlaps.push({concept:fam.name,exemplars:[a.name,b.name],sample:String(hit).slice(0,110)});
      }
    }
  }
  const concepts=[...conceptMap.values()].map(fam=>({
    name:fam.name,
    exemplarCount:fam.exemplars.length,
    sharedFactCount:(fam.cond.facts||[]).length,
    hasBriefPatho:(fam.cond.facts||[]).some(f=>f&&(f.latteBucket==='Patho'||f.latteBucket==='BriefPatho'))
  }));
  const unlinkedEntities=entityGroups.filter(e=>!e.concept).map(e=>e.name);
  const linkedEntityCount=entityGroups.length-unlinkedEntities.length;
  const issueCount=orphanExemplars.length+missingBridgeExemplars.length+missingDifferentiatorExemplars.length+nearDuplicateOverlaps.length+bloatedExemplars.length+concepts.filter(c=>!c.hasBriefPatho).length;
  return {concepts,exemplarCount:exemplars.length,orphanExemplars,unlinkedConditions,missingBridgeExemplars,missingDifferentiatorExemplars,nearDuplicateOverlaps,bloatedExemplars,linkedEntityCount,unlinkedEntities,issueCount};
}
// v21.1: deterministic 1-click condition-to-concept linker for Step 6 Concept Curriculum Audit. Links an unlinked or orphan
// condition under an overarching concept ('exemplar'), promotes a condition to a Concept Overview ('__concept__'), or unlinks
// it (''), re-ordering conditions so Concept Overviews sit ahead of their exemplars without mutating the input KB.
function kbAssignConditionConcept(kb,conditionIdOrName,targetConcept){
  if(!kb||typeof kb!=='object'||!Array.isArray(kb.conditions))return kb;
  const clean=s=>String(s||'').replace(/\s+/g,' ').trim(),norm=s=>clean(s).toLowerCase();
  const keyRaw=clean(conditionIdOrName),keyNorm=norm(conditionIdOrName);
  if(!keyRaw)return kb;
  let targetIx=kb.conditions.findIndex(c=>c&&!c.entityKind&&c.id&&clean(c.id)===keyRaw);
  if(targetIx<0)targetIx=kb.conditions.findIndex(c=>c&&!c.entityKind&&norm(c.name)===keyNorm);
  if(targetIx<0)return kb;
  const rawConcept=clean(targetConcept);
  const canonMap=new Map();
  for(const n of (Array.isArray(kb.metadata?.concepts)?kb.metadata.concepts:[])){const cn=clean(n);if(cn)canonMap.set(norm(cn),cn);}
  for(const c of kb.conditions)if(c&&!c.entityKind&&clean(c.name)&&(c.entryRole==='concept'||(!c.concept&&!canonMap.has(norm(c.name)))))canonMap.set(norm(c.name),clean(c.name));
  const sanitizeRel=(raw,primary,selfName)=>typeof kbSanitizeRelatedConcepts==='function'?kbSanitizeRelatedConcepts(raw,primary,selfName):(Array.isArray(raw)?raw.map(clean).filter(x=>x&&norm(x)!==norm(primary)&&norm(x)!==norm(selfName)):[]);
  let trackedConcept='';
  const mapped=kb.conditions.map((c,ix)=>{
    if(!c||typeof c!=='object')return c;
    if(ix!==targetIx){
      // If assigning to a concept name that already exists as an untagged standalone condition, promote that condition to Concept Overview.
      if(rawConcept&&rawConcept!=='__concept__'&&!c.entityKind&&c.entryRole!=='concept'&&!c.concept&&norm(c.name)===norm(rawConcept)){
        const promoted={...c,aliases:Array.isArray(c.aliases)?c.aliases:[],entryRole:'concept'};
        delete promoted.concept;
        return promoted;
      }
      return c;
    }
    const next={...c,aliases:Array.isArray(c.aliases)?c.aliases:[]};
    if(rawConcept==='__concept__'){
      next.entryRole='concept';
      delete next.concept;
      trackedConcept=clean(next.name);
      if(Array.isArray(next.relatedConcepts)){const rc=sanitizeRel(next.relatedConcepts,'',next.name);if(rc.length)next.relatedConcepts=rc;else delete next.relatedConcepts;}
    }else if(!rawConcept){
      delete next.concept;
      if(next.entryRole==='exemplar')delete next.entryRole;
    }else{
      const canon=canonMap.get(norm(rawConcept))||rawConcept;
      next.entryRole='exemplar';
      next.concept=canon;
      trackedConcept=canon;
      if(Array.isArray(next.relatedConcepts)){const rc=sanitizeRel(next.relatedConcepts,canon,next.name);if(rc.length)next.relatedConcepts=rc;else delete next.relatedConcepts;}
    }
    return next;
  });
  const ordered=typeof kbOrderByConcept==='function'?kbOrderByConcept(mapped):mapped;
  const prevMeta=kb.metadata&&typeof kb.metadata==='object'?kb.metadata:{};
  const prevConcepts=Array.isArray(prevMeta.concepts)?prevMeta.concepts.map(clean).filter(Boolean):[];
  const nextConcepts=trackedConcept&&!prevConcepts.some(x=>norm(x)===norm(trackedConcept))?[...prevConcepts,trackedConcept]:prevConcepts;
  const nextMeta={...prevMeta,...(nextConcepts.length?{concepts:nextConcepts}:{})};
  return {...kb,metadata:nextMeta,conditions:ordered};
}
// v19.2: Exam Trap Mapping (LATTE + P + Traps) for HESI Bowtie, HESI Trend, ATI, and NGN partial-credit guardrails.
// Appended by kbBuildFocusBlock when kbExamTraps is active so Pass 1 & Pass 2 tag source-supported twin contrasts,
// slope/pseudo-improvement trajectories, bedside-first vs ordered escalations, hold triangles + dynamic monitors, and
// 4-part never-click clinical errors without altering any of the 11 byte-frozen prompt constants.
const KB_EXAM_TRAP_RULES=`EXAM TRAP MAPPING RULES (HESI / ATI / NGN):
1. Twin-Diagnosis, Classification-Set, Compensation-State & Artifact Contrast ("trapRole": "twin-cue" | "twin-rx-opposite", "contrastWith", "contrastPartners"): When the source contrasts look-alike mirror conditions (e.g., SIADH vs. Diabetes Insipidus, DKA vs. HHS, hyperkalemia vs. hypokalemia, left- vs. right-sided heart failure), multi-type physiological or pharmacologic classification sets tested as contrast pairs (e.g., Types I–IV hypersensitivity, innate vs. active/passive immunity, IgG/IgA/IgM/IgE/IgD classes, COX-1 vs. COX-2, A-delta vs. C pain fibers, conductive vs. sensorineural hearing loss, open-angle vs. angle-closure glaucoma), acute-vs-chronic compensation states (e.g., acute uncompensated respiratory acidosis vs. chronic compensated COPD baseline), or a pre-analytical specimen/measurement artifact to rule out before treating (e.g., specimen hemolysis causing pseudohyperkalemia when asymptomatic with a normal ECG), extract the diverging tie-breaker cues with "trapRole": "twin-cue" and treatment opposites where Twin A's therapy worsens Twin B with "trapRole": "twin-rx-opposite". Set "contrastWith": "<Exact Counterpart Condition, Class, State, or Artifact>" on that fact, and list counterpart conditions in "contrastPartners": ["<Partner Name>"] on the condition entry when present in this chunk.
2. Slope, Trajectory & Deceptive "Pseudo-Improvement" Triggers ("trapRole": "trend-slope" | "pseudo-improvement" | "therapy-overshoot"): Preserve relative/percentage drops, serial lab or vital-sign velocity cues, and within-reference-range shifts alongside static cutoffs ("trapRole": "trend-slope", e.g., >50% platelet drop from baseline signaling HIT even above 150,000/mm3, or rising serum potassium paired with rising creatinine and oliguria <30 mL/hr). Tag deceptive clinical quietness that mimics improvement while heralding impending failure ("trapRole": "pseudo-improvement", e.g., loud wheezes fading into a silent chest with rising PaCO2 and new drowsiness in status asthmaticus, or abrupt pain relief before rebound peritonitis). Tag signs that therapy overshot or caused a secondary complication ("trapRole": "therapy-overshoot", e.g., new crackles or dyspnea during IV crystalloid boluses, rapid serum sodium overcorrection).
3. Bedside-First vs. Ordered Escalation & Rescue Sequence ("trapRole": "bedside-first" | "ordered-escalation"): Under "Treat", tag immediate independent RN bedside stabilization actions ("subtype": "independent", "trapRole": "bedside-first", e.g., stopping an offending potassium-containing infusion including Lactated Ringer's, elevating the head of the bed to high-Fowler's, targeted oxygen titration, continuous telemetry) separately from provider-ordered pharmacological or procedural rescue escalations ("subtype": "dependent", "trapRole": "ordered-escalation"). Include mandatory pre-/post-procedure nursing safety checks around provider-ordered diagnostics (e.g., checking renal function/eGFR or holding metformin before iodinated contrast, verifying NPO/gag-reflex return, MRI metal screening, post-biopsy/catheterization bleeding and distal neurovascular checks) under "Treat" with "trapRole": "bedside-first" (or "hold-triangle" when medication-linked) so RN safety checks around diagnostics are never dropped as provider trivia. Whenever the source states a mandatory sequence among ordered rescue interventions (e.g., administer IV calcium gluconate first to stabilize cardiac membranes before IV regular insulin with dextrose), preserve that exact order explicitly in the "ordered-escalation" fact text.
4. Cross-System Hold Triangles & Dynamic Safety Monitors ("trapRole": "hold-triangle" | "dynamic-monitor"): Preserve multi-factor medication hold rules and cross-system interaction triangles ("trapRole": "hold-triangle", e.g., loop diuretic + K+ <3.5 mEq/L + digoxin, holding spironolactone/ACE inhibitors/ARBs/K+ supplements when K+ >5.0 mEq/L or oliguria develops, holding opioids/benzodiazepines/non-selective beta-blockers when PaCO2 rises or somnolence develops) with every stated trigger intact. Pair acute conditions and high-alert rescue therapies with fast-changing bedside parameters that prove efficacy, progression, or treatment-induced iatrogenic harm ("trapRole": "dynamic-monitor", e.g., continuous ECG morphology, hourly serum potassium, capillary blood glucose during IV insulin + dextrose, hourly urine output/specific gravity, serial arterial pH and PaCO2 slopes) rather than static chronic labs.
5. Never-Click Reflexive Clinical Errors ("trapRole": "never-click"): Tag explicit source-supported clinical errors across all four exam trap patterns with "trapRole": "never-click" (and "safetyCritical": true, "tier": 1 when harm-bearing): (a) direct contraindications or lethal administration errors (e.g., IV push KCl, PRN sedatives for hypercapnic restlessness, unmonitored high-flow oxygen in stable chronic CO2 retainers, platelet transfusion in HIT, saline boluses in cardiogenic shock), (b) mechanism or therapeutic-goal misconceptions (e.g., expecting IV calcium gluconate to lower serum potassium rather than stabilize myocardium), (c) wrong-sequence or slow-onset choices selected first during acute instability (e.g., choosing sodium polystyrene sulfonate first during acute QRS widening), and (d) misinterpreting a deceptive worsening cue as treatment success (e.g., reading disappearing wheezes with lethargy as bronchodilator success).
6. Strict Source Grounding (Zero Invented Numbers or Traps): Omit "trapRole", "contrastWith", and "contrastPartners" on ordinary facts and conditions that do not carry a source-supported trap role. Never invent patient vignette serial numbers, numeric cutoffs, medication hold thresholds, sequences, or twin comparisons from outside NCLEX/HESI knowledge; during a second-pass omission audit, recover any source-stated percentage/velocity drop, pseudo-improvement warning, hold parameter, rescue sequence, dynamic safety monitor, or contraindication/misconception missed on Pass 1 with its "trapRole" and verbatim "sourceQuote".`;
const KB_TRAP_ROLES=['twin-cue','twin-rx-opposite','trend-slope','pseudo-improvement','therapy-overshoot','bedside-first','ordered-escalation','hold-triangle','dynamic-monitor','never-click'];
function kbCoerceTrapFields(f,selfName=''){
  const warnings=[];
  if(f.trapRole!=null){
    const tr=String(f.trapRole).trim().toLowerCase();
    if(KB_TRAP_ROLES.includes(tr))f.trapRole=tr;
    else{if(tr)warnings.push('unknown trapRole "'+String(f.trapRole).slice(0,40)+'" was ignored');delete f.trapRole;}
  }else if('trapRole' in f)delete f.trapRole;
  if(f.contrastWith!=null){
    const cw=typeof f.contrastWith==='string'||typeof f.contrastWith==='number'?String(f.contrastWith).replace(/\s+/g,' ').trim():'';
    if(cw&&cw.toLowerCase()!==String(selfName||'').replace(/\s+/g,' ').trim().toLowerCase())f.contrastWith=cw;
    else delete f.contrastWith;
  }else if('contrastWith' in f)delete f.contrastWith;
  return warnings.join('; ');
}
function kbSanitizeContrastPartners(raw,selfName='',aliases=[]){
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  const skip=new Set([norm(selfName),...(Array.isArray(aliases)?aliases:[]).map(norm)].filter(Boolean).map(x=>x.toLowerCase()));
  const seen=new Set(),out=[];
  const items=Array.isArray(raw)?raw:typeof raw==='string'?kbParseConceptNames(raw):[];
  for(const item of items){
    const val=norm(item),key=val.toLowerCase();
    if(!val||skip.has(key)||seen.has(key))continue;
    seen.add(key);out.push(val);
  }
  return out;
}
// v21.0: P-LATE (Triple-E) multi-source RN Core + NP Bridge helpers and lossless legacy 6-bucket LATTE migration.
// Placed inside the kbSlug..kbDedupEntities span so standalone import, entity, and merge tests compile cleanly.
const KB_LEGACY_LATTE_BUCKETS=['BriefPatho','Assess','Tests','Treatments'];
// v21.5: shared legacy Assess -> P-LATE resolver. Previously collection==='medications' forced 100% of medication Assess
// facts (including bedside toxicities like tinnitus, visual halos, angioedema) into Analyze, and hasBedside omitted vitals,
// neuro/LOC, pain scales, and bedside functional/risk exams (Snellen, Romberg, monofilament, Braden, GCS, Morse), while
// pre-/post-procedure nursing safety checks around diagnostics fell into Analyze instead of Treat.
function kbResolveLegacyAssessBucket(f,isMedication=false){
  const sub=f&&f.subtype!=null?f.subtype:(f&&f.plateSlot==='evaluate'?'evaluate':null);
  const txt=String(f&&f.text||'');
  if(sub==='evaluate'||/\b(?:expected\s+outcome|goal\s+met|therapeutic\s+response|indicates?\s+(?:improvement|effectiveness|effective\s+treatment)|treatment\s+effectiveness)\b/i.test(txt)){
    return{bucket:'Educate',subtype:'evaluate'};
  }
  if(/\b(?:hold\s+(?:if|when|for|dose|medication|metformin|anticoagulant\w*)|withhold|before\s+(?:administer\w*|giving|each\s+dose|offering\s+(?:food|fluids?|oral))|apical\s+pulse\s+for\s+1\s+full\s+minute|contraindicat\w*|(?:before|prior\s+to)\s+(?:contrast|iodinated|ct|mri|biops\w*|bronchoscop\w*|endoscop\w*|catheteriz\w*|procedur\w*|surger\w*)|gag\s+reflex\s+return|verify\s+(?:informed\s+)?consent)\b/i.test(txt)){
    return{bucket:'Treat',subtype:sub||'dependent'};
  }
  const hasBedside=/\b(?:auscultat\w*|palpat\w*|percuss\w*|inspect\w*|skin\s+turgor|breath\s+sounds?|lung\s+sounds?|heart\s+sounds?|bowel\s+sounds?|capillary\s+refill|edema|jugular|jvd|gallop|murmur|crackles|wheez\w*|blood\s+pressure|hypotens\w*|hypertens\w*|heart\s+rate|tachycard\w*|bradycard\w*|respirat\w*|tachypn\w*|bradypn\w*|spo2|pulse\s+ox\w*|temp(?:erature)?|fever|pain\s+scale|wong-baker|braden|glasgow|gcs|morse|snellen|romberg|monofilament|tinnitus|halos?|angioedema|rash|urticaria|extravasat\w*|paresthesia\w*|sedation|letharg\w*|confusion|orientat\w*)\b/i.test(txt);
  const hasDiag=/\b(?:serum|plasma|lab(?:oratory)?|bnp|nt-probnp|troponin|creatinine|bun|gfr|egfr|potassium|sodium|calcium|magnesium|hemoglobin|hematocrit|wbc|platelets?|inr|aptt|ptt|abg|paco2|pao2|hco3|lactate|glucose|a1c|tsh|prealbumin|albumin|crp|esr|therapeutic\s+(?:range|level)|trough|peak\s+level|x-ray|cxr|ct\s+scan|mri|ultrasound|echocardiogram|echo|ecg|ekg|telemetry|biops\w*|culture|dxa|dexa|colonoscop\w*)\b/i.test(txt);
  if(!hasBedside&&hasDiag)return{bucket:'Analyze',subtype:sub};
  if(isMedication&&hasDiag&&/\b(?:monitor\s+(?:lab|serum|level|renal|liver|cbc|inr|aptt|trough|peak))\b/i.test(txt))return{bucket:'Analyze',subtype:sub};
  return{bucket:'Look',subtype:sub};
}
function kbMigrateLegacyBucket(bucket,f,collection=''){
  const sub=f&&f.subtype!=null?f.subtype:null;
  if(bucket==='BriefPatho')return{bucket:'Patho',subtype:sub};
  if(bucket==='Tests')return{bucket:'Analyze',subtype:sub};
  if(bucket==='Treatments')return{bucket:'Treat',subtype:sub};
  if(bucket==='Assess')return kbResolveLegacyAssessBucket(f,collection==='medications');
  return{bucket,subtype:sub};
}
const KB_CLINICAL_LAYERS=['rn','bridge'];
const KB_PLATE_SLOTS=['exam-nuance','gold-standard','diff-tiebreaker','gdmt-bridge','evaluate'];
const KB_SOURCE_ROLES=[
  ['rn','RN Core'],
  ['patho-bridge','Patho Bridge'],
  ['exam-bridge','Exam / Diff Bridge'],
  ['pharm-bridge','Pharm / GDMT Bridge']
];
// v21.2: inline Step 01 reference descriptions + canonical multi-select role normalizer/toggler.
const KB_SOURCE_ROLE_GUIDE={
  rn:'Lecture slides, RN textbooks & NCLEX guides (Giddens, Saunders/Silvestri, McCuistion, Mark Klimek, Ignatavicius, HESI/ATI), drug cards — testable by default across RN generators (wins on shared facts). (For Q&A banks — Davis Success, Saunders Q&A 9e, LaCharity PDA — use 05 · NCLEX Extract.)',
  'patho-bridge':'Pathophysiology references (Porth/Norris, McCance) — cellular, neurohormonal & hemodynamic cascades (P), filed under collapsible NP Bridge.',
  'exam-bridge':'Physical assessment & differential references (Jarvis & Eckhardt, Bates) — Abnormal Findings, bedside exam nuances (S3/S4) & look-alike tie-breakers (L/A), filed under NP Bridge.',
  'pharm-bridge':'Advanced pharmacology / GDMT references (Lehne/Rosenthal & Burchum, guidelines) — receptor targets, GDMT sequencing & dynamic monitors (T), filed under NP Bridge.'
};
function kbNormalizeSourceRoles(raw){
  const valid=new Set(KB_SOURCE_ROLES.map(r=>r[0]));
  const list=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(',').map(s=>s.trim()):[];
  const picked=new Set(list.filter(r=>valid.has(r)));
  const ordered=KB_SOURCE_ROLES.map(r=>r[0]).filter(r=>picked.has(r));
  return ordered.length?ordered:['rn'];
}
function kbToggleSourceRole(currentRoles,roleId){
  const cur=kbNormalizeSourceRoles(currentRoles);
  const next=cur.includes(roleId)?cur.filter(r=>r!==roleId):[...cur,roleId];
  return kbNormalizeSourceRoles(next);
}
const KB_PLATE_BRIDGE_RULES=`P-LATE MULTI-SOURCE & NP MECHANISM BRIDGE RULES (ZERO HALLUCINATION):
1. Strict Source-Only Grounding: Tag "clinicalLayer": "bridge" ONLY when the fact is explicitly stated in this source chunk with a verbatim "sourceQuote" matching the chunk word-for-word. Never invent cellular/receptor mechanisms, RAAS/neurohormonal cascades, Forrester classifications, numeric lab cutoffs, "gold-standard" claims, or artificial 3-step chronological lists that do not appear in the chunk.
2. When to Tag "clinicalLayer": "bridge":
   - Pathophysiology / Mechanism Bridge (under "Patho"): cellular, neurohormonal, hemodynamic, or receptor-level mechanisms explaining the disease driver when coming from a bridge textbook (e.g., Porth) or advanced patho sidebar.
   - Physical Exam & Differential Nuance (under "Look"): inspection/auscultation/palpation subtleties (e.g., S3 vs. S4 gallop mechanisms, Forrester warm/cold vs. wet/dry exam correlates) with "plateSlot": "exam-nuance" or "diff-tiebreaker".
   - Diagnostic & Differential Nuance (under "Analyze"): gold-standard test hierarchies ("plateSlot": "gold-standard"), look-alike differential tie-breakers ("plateSlot": "diff-tiebreaker"), or false-positive/false-negative confounders (e.g., obesity lowering BNP, renal dysfunction raising BNP).
   - Receptor & GDMT Pharmacologic Bridge (under "Treat"): receptor-level pharmacology, goal-directed medical therapy sequences, or APRN-only prescribing mechanics (prescriptive authority rules, outpatient initial dose-selection/step-up algorithms, and 2nd/3rd-line specialist add-on rationale) ("plateSlot": "gdmt-bridge") explicitly stated in the chunk.
   - Outcome Evaluation (under "Educate"): when explicitly stated as a bridge/prognostic nuance, set "subtype": "evaluate" and optionally "plateSlot": "evaluate".
3. RN Safety Stays in RN Core: Do NOT demote acute RN stabilization priorities, airway/hemodynamic red flags, boxed warnings, antidotes, required baseline/dynamic safety labs, teratogenicity, or medication hold parameters to the bridge layer — omit "clinicalLayer" (or set "clinicalLayer": "rn") for essential RN bedside safety facts.`;
function kbCoercePlateFields(f,{sourceRole='rn',capBridgeTier=false}={}){
  const warnings=[];
  // v21.2: when RN Core is selected alongside Bridge role(s), untagged facts remain RN Core; only pure-Bridge chunks default untagged facts to 'bridge'.
  const roles=kbNormalizeSourceRoles(sourceRole);
  const defaultToBridge=!roles.includes('rn')&&roles.some(r=>r!=='rn');
  if(f.clinicalLayer==null){
    if(defaultToBridge)f.clinicalLayer='bridge';
    else if('clinicalLayer' in f)delete f.clinicalLayer;
  }else{
    const cl=String(f.clinicalLayer).trim().toLowerCase();
    if(cl==='bridge')f.clinicalLayer='bridge';
    else if(cl==='rn')delete f.clinicalLayer;
    else{
      if(cl)warnings.push('unknown clinicalLayer "'+String(f.clinicalLayer).slice(0,40)+'" was ignored');
      if(defaultToBridge)f.clinicalLayer='bridge';
      else delete f.clinicalLayer;
    }
  }
  if(f.plateSlot!=null){
    const ps=String(f.plateSlot).trim().toLowerCase();
    if(KB_PLATE_SLOTS.includes(ps)){
      f.plateSlot=ps;
      if(ps==='evaluate'&&f.latteBucket==='Educate'&&!f.subtype)f.subtype='evaluate';
    }else{
      if(ps)warnings.push('unknown plateSlot "'+String(f.plateSlot).slice(0,40)+'" was ignored');
      delete f.plateSlot;
    }
  }else if('plateSlot' in f)delete f.plateSlot;
  // v21.5: protect conceptScope='differentiator' and active contrast/safety trapRoles from Tier-2 demotion under capBridgeTier so Tier-1 exports keep bridge tie-breakers and rescue checks.
  if(capBridgeTier&&f.clinicalLayer==='bridge'&&!f.safetyCritical&&f.conceptScope!=='differentiator'&&f.factType!=='threshold'&&f.factType!=='contraindication'&&!['hold-triangle','never-click','twin-cue','twin-rx-opposite','bedside-first','pseudo-improvement'].includes(f.trapRole)){
    f.tier=Math.max(2,Number(f.tier)||2);
  }
  return warnings.join('; ');
}
// v21.10 (Phase 1): only treat a parenthetical token as a strippable alias when it is an exact multi-word initialism of the preceding phrase.
// Previously any 2-10 char parenthetical was stripped unconditionally, silently merging distinct clinical conditions and drug formulations
// such as Heart Failure (Left)/(Right), HFrEF/HFpEF, MI (STEMI)/(NSTEMI), Diabetes (T1DM)/(T2DM), Insulin (Regular)/(Lispro)/(Glargine)/(NPH), and Heparin (UFH)/(LMWH).
function kbIsAbbrevOf(phrase,token){
  if(!/^[A-Z0-9]{2,8}$/.test(token))return false;
  const words=String(phrase||'').replace(/[^A-Za-z0-9\s-]/g,' ').split(/[\s-]+/).filter(Boolean);
  if(words.length<2)return false;
  const initials=words.map(w=>w[0].toUpperCase()).join('');
  const sig=words.filter(w=>!/^(?:of|the|and|in|on|with|to|for|by|a|an)$/i.test(w)).map(w=>w[0].toUpperCase()).join('');
  return token===initials||token===sig;
}
function kbConditionMatchKeys(name,aliases=[]){
  const keys=[];
  const seen=new Set();
  const add=s=>{const k=String(s||'').replace(/\s+/g,' ').trim().toLowerCase();if(k&&!seen.has(k)){seen.add(k);keys.push(k);}};
  for(const raw of [name,...(Array.isArray(aliases)?aliases:[])]){
    const clean=String(raw||'').replace(/\s+/g,' ').trim();
    if(!clean)continue;
    add(clean);
    const m=clean.match(/^(.+?)\s*\(([A-Za-z0-9/-]{2,10})\)$/);
    if(m&&kbIsAbbrevOf(m[1],m[2])){
      add(m[1]);
      add(m[2]);
    }
  }
  return keys;
}

// 1. Parse-time Point ID assignment (skips headings, preserves "2.1" from turning into "1")
// v21.8: previously colon headings rejected parentheses/periods ("Perfusion (Ch. 14):"), bracket/rule dividers ("[Perfusion]",
// "=== Gas Exchange ===") were numbered as points, and plain unbulleted concept headers directly above bulleted lists became
// orphan P# IDs. Now supports expanded explicit dividers plus block-level unbulleted concept headers above bulleted/reset lists
// while preserving plain unbulleted point lists and any clinical line containing operators, doses, or sentence punctuation.
// v21.10 (Phase 3): eliminate O(N^2) backtracking on dashed-rule dividers and stop stripping lowercase/biochemical prefixes ("p53", "P450", "P2") unless written with an explicit Point-ID separator or sequential P1..Pn list.
function parseAndNumberPoints(rawPointsText) {
  const isRuleWrapped = line =>
    (/^(?:={2,}|-{2,})/.test(line) && /(?:={2,}|-{2,})$/.test(line) && line.replace(/^(?:={2,}|-{2,})|(?:={2,}|-{2,})$/g, '').trim().length > 0);
  const isExplicitHeading = line =>
    /^#{1,6}\s+/.test(line) ||
    /^\*\*[^*]+\*\*:?$/.test(line) ||
    /^[A-Za-z0-9\s/&,.()'"–—-]+:$/.test(line) ||
    isRuleWrapped(line) ||
    /^[-=_*]{3,}$/.test(line) ||
    /^\[[^\]\r\n]{2,80}\]:?$/.test(line);

  const isBulletLine = line => /^[-*•]\s+/.test(line);
  const isResetNumLine = line => /^(?:1(?:\.1)?[.)]\s*\S|P1[ \t]*[:—–-](?:\s*\S|$))/.test(line);
  const isListPrefixed = line => /^(?:P\d+[ \t]*[:—–-](?:\s+|$)|[-*•](?:\s+|$)|\d+(?:\.\d+)+[.)]?(?:\s+|$)|\d+[.)](?:\s+|$))/.test(line);
  const looksLikePlainConceptHeader = line => {
    if (!line || isListPrefixed(line) || line.length > 72) return false;
    if (/[.?!]$/.test(line) || /[<>=≤≥%]/.test(line)) return false;
    if (/^\d+\s*[-/]/.test(line) || /\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|kg|mL|L|mEq|mmol|mmHg|bpm|hr|hrs|min|sec|mOsm|units?|IU)\b/i.test(line)) return false;
    return line.split(/\s+/).length <= 8;
  };

  const rawLines = String(rawPointsText || '').split(/\r?\n/).map(line => line.trim());
  const kept = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!line || isExplicitHeading(line)) continue;
    let nextNonEmpty = '';
    for (let j = i + 1; j < rawLines.length; j++) { if (rawLines[j]) { nextNonEmpty = rawLines[j]; break; } }
    const prevRaw = i > 0 ? rawLines[i - 1] : '';
    let prevNonEmpty = '';
    for (let j = i - 1; j >= 0; j--) { if (rawLines[j]) { prevNonEmpty = rawLines[j]; break; } }
    const startsBlock = i === 0 || !prevRaw || isExplicitHeading(prevNonEmpty) || isListPrefixed(prevNonEmpty);
    const leadsBullets = isBulletLine(nextNonEmpty) || (isResetNumLine(nextNonEmpty) && (i === 0 || !prevRaw || isExplicitHeading(prevNonEmpty)));
    if (startsBlock && leadsBullets && looksLikePlainConceptHeader(line)) continue;
    kept.push(line);
  }

  // Detect genuine sequential uppercase "P1 ...", "P2 ..." lists (without colon/dash) while sparing clinical prefixes like "P450 enzyme" or "P2 receptor".
  const seqSpaceP = new Set();
  for (let i = 0; i < kept.length; i++) {
    const m = kept[i].match(/^P(\d+)[ \t]+\S/);
    if (!m || Number(m[1]) !== 1) continue;
    let j = i;
    while (j + 1 < kept.length) {
      const nxt = kept[j + 1].match(/^P(\d+)[ \t]+\S/);
      if (!nxt || Number(nxt[1]) !== Number(kept[j].match(/^P(\d+)/)[1]) + 1) break;
      j++;
    }
    if (j > i) { for (let k = i; k <= j; k++) seqSpaceP.add(k); i = j; }
  }

  // v19.0: re-filter after prefix stripping so bare prefixes ("P1 —", "1.") or bulleted headings ("- **Topic**:") never emit empty or heading Points.
  const cleaned = kept
    .map((line, idx) =>
      line
        // Requires whitespace (or end-of-line) after numbered/dotted prefixes so "2.1 Hypokalemia" -> "Hypokalemia"
        // and clinical numbers like "12-lead ECG" or "2 L/min O2" are untouched.
        .replace(seqSpaceP.has(idx) ? /^P\d+[ \t]+/ : /^(?:P\d+[ \t]*[:—–-]+(?:[ \t]+|$)|[-*•](?:\s+|$)|\d+(?:\.\d+)+[.)]?(?:\s+|$)|\d+[.)](?:\s+|$))/, '')
        .trim()
    )
    .filter(line => Boolean(line) && !isExplicitHeading(line));

  return cleaned.map((cleanText, idx) => ({ id: `P${idx + 1}`, text: cleanText }));
}

// 2. Formatted string to inject into the KB Builder prompt (persist numberedPoints with the KB object!)
function formatPointsForPrompt(numberedPoints) {
  return numberedPoints.map(p => `${p.id}: ${p.text}`).join('\n');
}

// 3. Per-run dynamic JSON Schema builder (v21.6: standard lowercase JSON Schema for responseJsonSchema; enforces exact Point IDs + 'NONE')
function buildKbFactItemSchema(numberedPoints) {
  const allowedIds = [...numberedPoints.map(p => p.id), "NONE"];
  return {
    type: "object",
    properties: {
      text: {
        type: "string",
        description: "Clean clinical fact or comparative statement. Do NOT include Point IDs or page citations inside this string."
      },
      latteBucket: {
        type: "string",
        enum: ["Patho", "Look", "Analyze", "Treat", "Educate"],
        description: "P-LATE bucket assignment."
      },
      tier: {
        type: "integer",
        enum: [1, 2, 3],
        description: "Exam priority tier (1, 2, 3)."
      },
      sourceQuote: {
        type: "string",
        description: "Verbatim source phrase, 20 words maximum."
      },
      pointAnchors: {
        type: "array",
        minItems: 1,
        items: {
          type: "string",
          enum: allowedIds
        },
        description: "One or more exact Point IDs (e.g., ['P1'] or ['P3', 'P4']) that this fact directly explains, or ['NONE'] if it does not directly map to any listed Point."
      },
      sourcePage: {
        type: ["integer", "null"],
        description: "Page number ONLY if an explicit [Page X] marker is present in the source text; otherwise null."
      }
    },
    required: ["text", "latteBucket", "tier", "pointAnchors"]
  };
}

// 4. Deterministic KB Audit (deduplicates tags, flags partial invalid/NONE arrays, flags > 2x median)
function auditKbFacts(numberedPoints, kbFacts) {
  const validIds = new Set(numberedPoints.map(p => p.id));
  const countsByPoint = Object.fromEntries(numberedPoints.map(p => [p.id, 0]));

  const flaggedFacts = [];

  for (const item of kbFacts) {
    const rawAnchors = Array.isArray(item.pointAnchors) ? item.pointAnchors : [];
    // Deduplicate so ['P1', 'P1'] counts once
    const uniqueAnchors = [...new Set(rawAnchors)];

    const hasNone = uniqueAnchors.includes("NONE");
    const invalidIds = uniqueAnchors.filter(id => id !== "NONE" && !validIds.has(id));
    const validMatches = uniqueAnchors.filter(id => validIds.has(id));

    // Flag if empty, tagged NONE, or contains ANY invalid ID (catches ['P1', 'P99'])
    if (uniqueAnchors.length === 0 || hasNone || invalidIds.length > 0) {
      flaggedFacts.push({
        ...item,
        flagReason: hasNone
          ? "UNMAPPED_NONE"
          : invalidIds.length > 0
          ? `INVALID_ID:${invalidIds.join(",")}`
          : "EMPTY_ANCHORS"
      });
    }

    // Count valid unique matches
    for (const id of validMatches) {
      countsByPoint[id] += 1;
    }
  }

  const uncoveredPoints = numberedPoints.filter(p => countsByPoint[p.id] === 0);

  // Compute median across Points to flag bleed pile-ups (> 2x median)
  const sortedCounts = Object.values(countsByPoint).sort((a, b) => a - b);
  const mid = Math.floor(sortedCounts.length / 2);
  const medianCount =
    sortedCounts.length === 0
      ? 0
      : sortedCounts.length % 2 !== 0
      ? sortedCounts[mid]
      : (sortedCounts[mid - 1] + sortedCounts[mid]) / 2;

  const bleedCutoff = Math.max(medianCount * 2, 1);
  const bleedSuspectPoints = numberedPoints
    .filter(p => countsByPoint[p.id] > bleedCutoff)
    .map(p => ({ ...p, factCount: countsByPoint[p.id] }))
    .sort((a, b) => b.factCount - a.factCount);

  return {
    countsByPoint,
    uncoveredPoints,
    flaggedFacts,
    medianCount,
    bleedCutoff,
    bleedSuspectPoints
  };
}

// v19.0: strip [P#] / [P3, P4] / [NONE] tags from fact or card prose while leaving untagged strings byte-identical.
function kbStripPointTags(text){
  const str=String(text||'');
  if(!/\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\]/i.test(str))return str;
  // v19.0: collapse whitespace before punctuation only at the stripped tag boundary so leading-dot decimals ("Administer .5 mg") in prose stay intact, and normalize embedded newlines in tagged facts.
  return str.replace(/\s*\r?\n\s*/g,' ').replace(/(?:\s*\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\])+\s*(?=[.,;:]|$)/gi,'').replace(/\s*\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\]/gi,'').trim();
}
function kbExtractPointAnchors(rawText,rawAnchors){
  const str=String(rawText||''),tagRe=/\[((?:P\d+(?:\s*,\s*P\d+)*|NONE))\]/gi,fromText=[];
  let m;
  while((m=tagRe.exec(str))!==null){
    for(const part of m[1].split(',')){const tok=part.trim().toUpperCase();if(tok)fromText.push(tok);}
  }
  const cleanText=fromText.length?kbStripPointTags(str):str;
  const hasExplicit=Array.isArray(rawAnchors);
  // v19.0: normalize bracketed/comma-joined explicit anchors, deduplicate, and drop NONE when a real Point ID is present.
  const explicit=hasExplicit?rawAnchors.flatMap(a=>String(a||'').replace(/[\[\]]/g,'').split(',')).map(s=>s.trim().toUpperCase()).filter(Boolean):[];
  const combined=[...new Set([...explicit,...fromText])];
  const pointAnchors=combined.length>1&&combined.some(id=>/^P\d+$/.test(id))?combined.filter(id=>id!=='NONE'):combined;
  return{text:cleanText,pointAnchors,hadAnchors:hasExplicit||fromText.length>0};
}
// v18.4: medications, diagnostics and scoring tools reached no tool after the Knowledge Base tab. Every consumer reads
// facts[], and the extraction prompt gives these arrays no shape, so the model often returned flat fields instead (class,
// mechanism, indications[], normalRange, ...). In one 197-page build 33 of 45 medications, 16 of 29 diagnostics and 8 of
// 9 scoring tools had no facts, and mannitol, STOP-BANG, the Epworth scale and zolpidem were in no card or question.
// normalizeKbEntities writes facts[] from those fields without a model call and keeps the fields. A derived fact has
// derived:true, tier 1, sourceQuote null, the entry's source pointer as its source, and derivedFrom naming the field.
// Every entry fact gets a fact-N ID numbered after the conditions' facts, because Anki, the NCLEX Generator and the fact
// inspector recognise only fact-N IDs. An entry that already has facts keeps them; they only gain a missing ID, sources
// or tier. It runs at the end of every build (mergeLatteParts) and on every import and restore (kbNormalizeImported): an
// import numbers entry facts after the conditions, a restore keeps every saved ID. KB_ENTITY_COLLECTIONS must list the
// keys of KB_ENTITY_KINDS in order; a harness assertion pins the two together.
const KB_ENTITY_COLLECTIONS=['medications','diagnostics','scoringTools'];
// [field, LATTE bucket, factType, label, safetyCritical]. A label renders "<entry> — <label>: <value>"; an empty label is a
// class and renders "<entry> is a/an <class>.". The indications of a diagnostic or scoring tool go to Tests, not Treatments.
// v21.0: P-LATE (Triple-E) entity field map — pharm class/mechanism→Patho, hold/checks/routes/dosage→Treat, adverse→Look, therapeuticRange/labMonitoring/monitoring→Analyze, patientTeaching/expectedOutcomes→Educate.
const KB_ENTITY_FIELD_MAP=[
  ['class','Patho','other','',false],['classification','Patho','other','',false],['drugClass','Patho','other','',false],['classes','Patho','other','',false],
  ['mechanism','Patho','mechanism','mechanism',false],['mechanisms','Patho','mechanism','mechanism',false],
  ['genericName','Patho','other','generic name',false],['brandNames','Patho','other','brand name',false],
  ['indications','Treat','indication','indication',false],['indication','Treat','indication','indication',false],
  ['routes','Treat','medication','route',false],['dosage','Treat','medication','dosage',true],['antidote','Treat','medication','antidote',true],
  ['holdParameters','Treat','threshold','hold parameter',true],['preAdministrationChecks','Treat','nursing_action','pre-administration check',true],
  ['administrationInstructions','Treat','nursing_action','administration',false],
  ['considerations','Treat','nursing_action','nursing consideration',false],['nursingConsiderations','Treat','nursing_action','nursing consideration',false],
  ['nursingActions','Treat','nursing_action','nursing action',false],['nursingActionsAndPrecautions','Treat','nursing_action','nursing action',false],
  ['nursingImplications','Treat','nursing_action','nursing implication',false],
  ['contraindications','Treat','contraindication','contraindication',true],['blackBoxWarnings','Treat','other','boxed warning',true],
  ['sideEffects','Look','adverse_effect','side effect',false],['adverseEffects','Look','adverse_effect','adverse effect',false],['adverseReactions','Look','adverse_effect','adverse reaction',false],
  ['therapeuticRange','Analyze','threshold','therapeutic range',true],['therapeuticLevels','Analyze','threshold','therapeutic level',true],
  ['labMonitoring','Analyze','assessment','lab monitoring',false],['monitoring','Analyze','assessment','monitor',false],['monitoringParameters','Analyze','assessment','monitor',false],
  ['teaching','Educate','education','teaching',false],['patientTeaching','Educate','education','patient teaching',false],
  ['evaluation','Educate','other','expected outcome',false],['expectedOutcomes','Educate','other','expected outcome',false],
  ['purpose','Analyze','other','purpose',false],['clinicalUse','Analyze','indication','clinical use',false],['components','Analyze','other','component',false],
  ['normalRange','Analyze','threshold','normal range',false],['normalValues','Analyze','threshold','normal values',false],['normalOrTargetRange','Analyze','threshold','normal or target range',false],
  ['criticalValues','Analyze','threshold','critical values',true],['criticalAlertValues','Analyze','threshold','critical alert values',true],['criticalFindings','Analyze','threshold','critical findings',true],
  ['interpretation','Analyze','threshold','interpretation',false],['scoring','Analyze','threshold','scoring',false],['scoringRange','Analyze','threshold','scoring range',false],['actionThresholds','Analyze','threshold','action thresholds',false],
];
// Identity and bookkeeping, never clinical content. Any other field with content that no row maps is reported.
const KB_ENTITY_META_FIELDS=['name','aliases','facts','sourcePointer','sources','id','tier','safetyTier','concept','relatedConcepts','contrastPartners','clinicalLayer'];
// v21.10 (Phase 2): skip boolean false (so blackBoxWarnings:false never becomes a Tier-1 safetyCritical fact) and preserve nested object keys ("key: value").
function kbEntityValueTexts(value){
  const one=v=>v==null||v===false?'':typeof v==='string'?v.replace(/\s+/g,' ').trim():typeof v==='number'?String(v):v===true?'yes'
    :Array.isArray(v)?v.map(one).filter(Boolean).join(', '):typeof v==='object'?Object.entries(v).filter(([k])=>k!=='__proto__'&&k!=='constructor'&&k!=='prototype').map(([k,val])=>{const t=one(val);return t?k+': '+t:'';}).filter(Boolean).join(' — '):'';
  return (Array.isArray(value)?value:[value]).map(one).filter(Boolean);
}
// v17.15 (review H11): KB_FACT_BUCKETS must equal KB_BUCKETS; placed ahead of normalizeKbEntities so entity fact normalization shares the same bucket allowlist.
// v21.0: P-LATE buckets replace legacy 6-bucket LATTE.
const KB_FACT_BUCKETS=['Patho','Look','Analyze','Treat','Educate'];
// v21.5: route bedside scale/score/screen keywords and scoringTools fallback to Look while keeping diagnostics fallback in Analyze.
function kbCoerceEntityBucket(bucket,collection){
  if(KB_FACT_BUCKETS.includes(bucket))return bucket;
  const s=typeof bucket==='string'?bucket.trim():'';
  if(/^(?:brief\s*)?patho/i.test(s))return 'Patho';
  if(/^(?:look|sign|symptom|cue|present|manifest|scale|score|screen|physical)/i.test(s))return 'Look';
  if(/^(?:analyz|lab|diag|imag|level|trough|peak|ecg|ekg|tele|biops|cultur|test)/i.test(s))return 'Analyze';
  if(/^(?:assess|monitor|vital)/i.test(s))return collection==='diagnostics'?'Analyze':'Look';
  if(/^(?:treat|med|interven|pharm|therap|admin|manage|action|nurs|hold)/i.test(s))return 'Treat';
  if(/^(?:educ|teach|discharg|instruct|counsel|evaluat)/i.test(s))return 'Educate';
  return collection==='medications'?'Treat':collection==='scoringTools'?'Look':'Analyze';
}
function normalizeKbEntities(kb,{rekey=false}={}){
  // v20.2: null-prototype unmapped map blocks prototype-key pollution, and entity facts coerce invalid latteBucket values onto KB_FACT_BUCKETS.
  // v21.0: migrate legacy 6-bucket entity facts losslessly and preserve optional clinicalLayer:'bridge' only when set on bridge entries.
  const report={entries:0,withoutFactsBefore:0,withoutFactsAfter:0,factsWritten:0,factsRepaired:0,unmapped:Object.create(null),summary:''};
  if(!kb||typeof kb!=='object'||Array.isArray(kb))return{kb,report};
  // v19.0: require typeof f.text==='string', filter invalid elements from e.facts, sanitize f.sources, and extract [P#] tags on entity facts.
  const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),hasText=f=>isObj(f)&&typeof f.text==='string'&&!!f.text.trim(),factId=id=>typeof id==='string'&&/^fact-\d+$/.test(id);
  const pointer=p=>isObj(p)&&(p.filename||p.location)?{filename:String(p.filename||''),location:String(p.location||'')}:null;
  const firstSource=arr=>Array.isArray(arr)?arr.map(pointer).find(Boolean)||null:null;
  const owner=new Map();let max=0;
  const claim=f=>{if(!isObj(f)||!factId(f.id)||owner.has(f.id))return;owner.set(f.id,f);max=Math.max(max,Number(f.id.slice(5)));};
  for(const c of Array.isArray(kb.conditions)?kb.conditions:[])for(const f of isObj(c)&&Array.isArray(c.facts)?c.facts:[])claim(f);
  if(!rekey)for(const key of KB_ENTITY_COLLECTIONS)for(const e of Array.isArray(kb[key])?kb[key]:[])for(const f of isObj(e)&&Array.isArray(e.facts)?e.facts:[])claim(f);
  const nextId=()=>'fact-'+(++max),mapped=new Set(KB_ENTITY_FIELD_MAP.map(r=>r[0])),out={...kb};let changed=false;
  for(const key of KB_ENTITY_COLLECTIONS){
    if(!Array.isArray(kb[key]))continue;
    out[key]=kb[key].map(e=>{
      if(!isObj(e))return e;
      report.entries++;
      const name=String(e.name||'').replace(/\s+/g,' ').trim()||'Unnamed entry',source=pointer(e.sourcePointer)||firstSource(e.sources);
      const entryLayer=e.clinicalLayer==='bridge'?'bridge':null;
      if(Array.isArray(e.facts)&&e.facts.some(hasText)){
        let touched=e.facts.some(f=>!hasText(f));
        const validFacts=touched?e.facts.filter(hasText):e.facts;
        const facts=validFacts.map(f=>{
          const {text:cleanText,pointAnchors,hadAnchors}=kbExtractPointAnchors(f.text,f.pointAnchors);
          const textChanged=cleanText!==f.text;
          const anchorsChanged=hadAnchors&&(!Array.isArray(f.pointAnchors)||f.pointAnchors.length!==pointAnchors.length||f.pointAnchors.some((a,idx)=>a!==pointAnchors[idx]));
          const keepId=!rekey&&owner.get(f.id)===f,tier=[1,2,3].includes(Number(f.tier))?Number(f.tier):(f.safetyCritical?1:2);
          let rawB=f.latteBucket,effSub=f.subtype;
          if(KB_LEGACY_LATTE_BUCKETS.includes(rawB)){const mig=kbMigrateLegacyBucket(rawB,f,key);rawB=mig.bucket;if(mig.subtype!==(effSub??null))effSub=mig.subtype;}
          const bucket=kbCoerceEntityBucket(rawB,key),bucketChanged=bucket!==f.latteBucket||effSub!==f.subtype;
          const effLayer=f.clinicalLayer==='bridge'?'bridge':(!f.clinicalLayer&&entryLayer==='bridge'?'bridge':null);
          const layerChanged=effLayer?(f.clinicalLayer!==effLayer):('clinicalLayer' in f);
          const badSources=Array.isArray(f.sources)&&f.sources.some(s=>!pointer(s));
          const needsSources=!Array.isArray(f.sources)||badSources;
          if(keepId&&tier===f.tier&&!bucketChanged&&!layerChanged&&!needsSources&&!textChanged&&!anchorsChanged)return f;
          if(!factId(f.id)||tier!==f.tier||(!KB_LEGACY_LATTE_BUCKETS.includes(f.latteBucket)&&bucket!==f.latteBucket)||needsSources||textChanged||anchorsChanged)report.factsRepaired++;
          touched=true;
          const g={...f,id:keepId?f.id:nextId(),text:cleanText,latteBucket:bucket,subtype:effSub??null,tier,...(hadAnchors?{pointAnchors}:{})};
          if(effLayer)g.clinicalLayer=effLayer;else delete g.clinicalLayer;
          if(needsSources){const cleanSrc=Array.isArray(f.sources)?f.sources.map(pointer).filter(Boolean):[];const p=pointer(f.sourcePointer)||source;g.sources=cleanSrc.length?cleanSrc:(p?[p]:[]);}
          return g;
        }).filter(f=>!!f.text.trim());
        if(facts.length!==validFacts.length)touched=true;
        if(!touched)return e;
        changed=true;return{...e,facts};
      }
      report.withoutFactsBefore++;
      const facts=[];
      for(const [field,bucket,factType,label,safetyCritical] of KB_ENTITY_FIELD_MAP){
        if(!Object.prototype.hasOwnProperty.call(e,field))continue;
        for(const rawVal of kbEntityValueTexts(e[field])){
          const {text:value,pointAnchors,hadAnchors}=kbExtractPointAnchors(rawVal,e.pointAnchors);
          if(!value||(field==='genericName'&&value.toLowerCase()===name.toLowerCase()))continue;
          const text=label?name+' — '+label+': '+value
            :name+' is '+(/^[aeiou]/i.test(value)?'an ':'a ')+(/^[A-Z][a-z]/.test(value)?value[0].toLowerCase()+value.slice(1):value)+(/[.!?]$/.test(value)?'':'.');
          // v21.5: bedside scoringTools (Braden, GCS, Morse, NRS/Wong-Baker) derive into Look, while diagnostics stay in Analyze.
          const effBucket=key==='scoringTools'&&(bucket==='Analyze'||field==='indications'||field==='indication')?'Look':key!=='medications'&&(field==='indications'||field==='indication')?'Analyze':(key==='medications'&&(field==='monitoring'||field==='monitoringParameters')&&/\b(?:hold|withhold|before\s+(?:administer|giving|each\s+dose)|apical\s+pulse|blood\s+pressure|bp\s*<|hr\s*<)\b/i.test(value))?'Treat':bucket;
          const effSubtype=(field==='evaluation'||field==='expectedOutcomes')?'evaluate':null;
          facts.push({id:nextId(),text,latteBucket:effBucket,subtype:effSubtype,factType,
            safetyCritical,tier:1,sourceQuote:null,sources:source?[source]:[],derived:true,derivedFrom:{collection:key,field},...(entryLayer==='bridge'?{clinicalLayer:'bridge'}:{}),...(hadAnchors?{pointAnchors}:{})});
        }
      }
      for(const field of Object.keys(e)){if(field==='__proto__'||field==='constructor'||field==='prototype')continue;if(!mapped.has(field)&&!KB_ENTITY_META_FIELDS.includes(field)&&kbEntityValueTexts(e[field]).length)report.unmapped[field]=(Object.hasOwn(report.unmapped,field)?report.unmapped[field]:0)+1;}
      if(!facts.length){report.withoutFactsAfter++;return e;}
      report.factsWritten+=facts.length;changed=true;return{...e,facts};
    });
  }
  const unmapped=Object.entries(report.unmapped).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).map(([field,n])=>field+' ('+n+')');
  if(report.withoutFactsBefore||report.factsRepaired||unmapped.length)report.summary='Medication, diagnostic and scoring-tool entries: '+report.withoutFactsBefore+' of '+report.entries
    +' had no facts, and '+report.factsWritten+' fact(s) were written from their fields (Tier 1, marked derived)'+(report.factsRepaired?'; '+report.factsRepaired+' existing fact(s) gained a missing ID, bucket, source or tier':'')
    +'. '+report.withoutFactsAfter+' entr'+(report.withoutFactsAfter===1?'y still has':'ies still have')+' no facts.'+(unmapped.length?' Fields kept but not turned into facts: '+unmapped.join(', ')+'.':'');
  return{kb:changed?out:kb,report};
}
// v20.2: deduplicate standalone medications, diagnostics, and scoringTools across chunks/imports by normalized name+aliases,
// unioning sources, flat fields, and facts while keeping entity fact-N IDs contiguous after condition facts.
function kbDedupEntities(kb){
  if(!kb||typeof kb!=='object'||Array.isArray(kb))return kb;
  const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const normKey=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const ptr=p=>isObj(p)&&(p.filename||p.location)?{filename:String(p.filename||''),location:String(p.location||'')}:null;
  const entFactKey=f=>[f.latteBucket||'',f.subtype||'',String(f.text||'').replace(/\s+/g,' ').trim().toLowerCase()].join('|');
  const out={...kb};let mergedAny=false;const clonedCols=new Set();
  for(const col of KB_ENTITY_COLLECTIONS){
    if(!Array.isArray(kb[col])||kb[col].length<2)continue;
    const list=[],entries=[];let colMerged=false;
    for(const e of kb[col]){
      if(!isObj(e)){list.push(e);continue;}
      const eName=String(e.name||'').replace(/\s+/g,' ').trim();
      const eAliases=Array.isArray(e.aliases)?e.aliases.map(a=>String(a||'').replace(/\s+/g,' ').trim()).filter(Boolean):[];
      const names=kbConditionMatchKeys(eName,eAliases);
      const hit=names.length?entries.find(row=>names.some(n=>row.keys.has(n))):null;
      if(!hit){
        const clone={...e};
        if(Array.isArray(e.facts))clone.facts=e.facts.map(f=>isObj(f)?{...f}:f);
        const keys=new Set(names);
        entries.push({target:clone,keys});
        list.push(clone);
        continue;
      }
      colMerged=true;mergedAny=true;
      const target=hit.target,tName=String(target.name||'').replace(/\s+/g,' ').trim();
      names.forEach(n=>hit.keys.add(n));
      const mergedAliases=[...new Set([...(Array.isArray(target.aliases)?target.aliases.map(a=>String(a||'').trim()).filter(Boolean):[]),...eAliases,...(eName&&normKey(eName)!==normKey(tName)?[eName]:[])])];
      if(mergedAliases.length||Array.isArray(target.aliases))target.aliases=mergedAliases;
      const tSrc=[...(Array.isArray(target.sources)?target.sources.map(ptr).filter(Boolean):[]),...(ptr(target.sourcePointer)?[ptr(target.sourcePointer)]:[])];
      const eSrc=[...(Array.isArray(e.sources)?e.sources.map(ptr).filter(Boolean):[]),...(ptr(e.sourcePointer)?[ptr(e.sourcePointer)]:[])];
      if(tSrc.length||eSrc.length)target.sources=[...new Map([...tSrc,...eSrc].map(x=>[x.filename+'|'+x.location,x])).values()];
      for(const field of Object.keys(e)){
        if(field==='__proto__'||field==='constructor'||field==='prototype'||KB_ENTITY_META_FIELDS.includes(field))continue;
        if(!Object.hasOwn(target,field)||target[field]==null||target[field]==='')target[field]=e[field];
        else if(Array.isArray(target[field])&&Array.isArray(e[field]))target[field]=[...new Set([...target[field],...e[field]])];
      }
      if(!target.concept&&typeof e.concept==='string'&&e.concept.trim())target.concept=e.concept.replace(/\s+/g,' ').trim();
      if(e.relatedConcepts!=null){const rc=kbSanitizeRelatedConcepts([...(target.relatedConcepts||[]),...(Array.isArray(e.relatedConcepts)?e.relatedConcepts:[e.relatedConcepts])],target.concept||'',tName);if(rc.length)target.relatedConcepts=rc;}
      if(e.contrastPartners!=null){const cp=kbSanitizeContrastPartners([...(target.contrastPartners||[]),...(Array.isArray(e.contrastPartners)?e.contrastPartners:[e.contrastPartners])],tName,target.aliases||[]);if(cp.length)target.contrastPartners=cp;}
      if(target.clinicalLayer==='bridge'&&e.clinicalLayer!=='bridge')delete target.clinicalLayer;
      if(Array.isArray(e.facts)&&e.facts.length){
        if(!Array.isArray(target.facts))target.facts=[];
        const byKey=new Map(target.facts.filter(isObj).map(f=>[entFactKey(f),f]));
        for(const rf of e.facts){
          if(!isObj(rf)||typeof rf.text!=='string'||!rf.text.trim())continue;
          let f={...rf};
          if(f.derived&&tName&&eName&&normKey(tName)!==normKey(eName)){
            if(f.text.startsWith(eName+' — '))f.text=tName+f.text.slice(eName.length);
            else if(f.text.startsWith(eName+' is '))f.text=tName+f.text.slice(eName.length);
          }
          const fk=entFactKey(f),prev=byKey.get(fk);
          if(prev){
            prev.tier=Math.min(Number(prev.tier)||2,Number(f.tier)||2);
            if(f.safetyCritical)prev.safetyCritical=true;
            if(prev.clinicalLayer==='bridge'&&f.clinicalLayer!=='bridge')delete prev.clinicalLayer;
            if(!prev.plateSlot&&f.plateSlot)prev.plateSlot=f.plateSlot;
            const uSrc=[...new Map([...(Array.isArray(prev.sources)?prev.sources.map(ptr).filter(Boolean):[]),...(Array.isArray(f.sources)?f.sources.map(ptr).filter(Boolean):[])].map(x=>[x.filename+'|'+x.location,x])).values()];
            if(uSrc.length||Array.isArray(prev.sources))prev.sources=uSrc;
            if(Array.isArray(f.pointAnchors)&&f.pointAnchors.length){const ma=[...new Set([...(prev.pointAnchors||[]),...f.pointAnchors])];prev.pointAnchors=ma.length>1&&ma.some(id=>/^P\d+$/.test(id))?ma.filter(id=>id!=='NONE'):ma;}
            if(!prev.sourceQuote&&f.sourceQuote)prev.sourceQuote=f.sourceQuote;
            if(!f.derived&&prev.derived){delete prev.derived;delete prev.derivedFrom;}
          }else{target.facts.push(f);byKey.set(fk,f);}
        }
      }
    }
    if(colMerged){out[col]=list;clonedCols.add(col);}
  }
  if(!mergedAny)return kb;
  let max=0;
  for(const c of Array.isArray(out.conditions)?out.conditions:[])for(const f of isObj(c)&&Array.isArray(c.facts)?c.facts:[])if(isObj(f)&&typeof f.id==='string'&&/^fact-\d+$/.test(f.id))max=Math.max(max,Number(f.id.slice(5)));
  // v21.10 (Phase 2): clone untouched entity collections before re-indexing f.id so caller KB snapshots are never mutated in place.
  for(const col of KB_ENTITY_COLLECTIONS){
    if(!Array.isArray(out[col]))continue;
    if(!clonedCols.has(col))out[col]=out[col].map(e=>isObj(e)?{...e,...(Array.isArray(e.facts)?{facts:e.facts.map(f=>isObj(f)?{...f}:f)}:{})}:e);
    for(const e of out[col])if(isObj(e)&&Array.isArray(e.facts))for(const f of e.facts)if(isObj(f))f.id='fact-'+(++max);
  }
  return out;
}
// v15.14: the class kept ASCII < and > but DELETED the Unicode operators and '+', so "↑ BUN"
// and "↓ BUN" produced an IDENTICAL key and mergeLatteParts silently merged two opposite
// facts — first one wins, sources unioned, so the survivor cites the chunk that said the
// reverse. CARD_TRANSCRIBE_PROMPT rule 3 is built entirely around preserving arrows ("an up
// arrow before a lab value means increased, and dropping it silently reverses the fact");
// this key threw them away one step later. Widening the class is the minimal fix: nothing
// that keys distinctly today starts colliding. The '-' must stay LAST or it forms a range.
// Deliberately NOT canonicalising ≤ into <=: that would make the two spellings merge, a
// second behaviour change with no measured need. Two copies of one fact is the safe
// direction — a near-duplicate is deletable in the UI, a silently reversed fact is not.
// v15.17: stripping Unicode, punctuation and unit case merged distinct clinical evidence. Only whitespace is equivalent.
function kbFactKey(f){return [f.latteBucket||'',f.subtype||'',String(f.text||'').replace(/\s+/g,' ').trim()].join('|');}
// v17.15 (review H11): the build saved whatever category and field types the model returned, while restoring a saved
// Knowledge Base requires a known category, text subtype/factType and a nonempty condition id. One fact filed under
// "Treatment", or a condition named only in Greek (kbSlug gives ''), saved normally and then sent the next reload
// into recovery mode with every tool empty. Such a fact is now left out of the build and listed (never re-filed under
// a guessed category), and a condition with no usable slug gets the id "condition". KB_FACT_BUCKETS must equal
// KB_BUCKETS; a harness assertion pins the two together.
function mergeLatteParts(parts,course='',exam='',numberedPoints=null,conceptOpts=null){
  const map=new Map();let factN=0;const usedCondIds=new Set(),dropped=[],coerced=[]; // v15.14: see below
  // v21.10 (Phase 4 M14): index existing condition match keys via Map for O(1) cross-chunk condition lookup while preserving earliest-inserted target precedence.
  const condKeyIndex=new Map();let condOrder=0;
  const indexCondKeys=(entry)=>{for(const mk of kbConditionMatchKeys(entry.target.name,entry.target.aliases)){const cur=condKeyIndex.get(mk);if(!cur||entry.order<cur.order)condKeyIndex.set(mk,entry);}};
  const scopeRank={differentiator:3,delta:2,shared:1};
  const capBridge=Boolean(conceptOpts&&conceptOpts.capBridgeTier);
  for(const part of parts){
    const partRole=kbNormalizeSourceRoles(part&&part.source?(part.source.sourceRoles??part.source.sourceRole):'rn');
    for(const c of part.conditions||[]){
      const aliases=(c.aliases||[]).map(x=>String(x).trim()).filter(Boolean);
      // v15.17: condition aliases use the same conservative identity; Greek names must not disappear.
      // v21.0: match cross-book condition names case-insensitively with optional parenthetical acronyms (e.g., "Acute Decompensated Heart Failure (ADHF)" <-> "ADHF").
      const names=[c.name,...aliases].map(x=>String(x||'').replace(/\s+/g,' ').trim()).filter(Boolean);
      const matchKeys=kbConditionMatchKeys(c.name,aliases);
      let hit=null;
      for(const mk of matchKeys){const found=condKeyIndex.get(mk);if(found&&(!hit||found.order<hit.order))hit=found;}
      let target=hit?hit.target:null,key=hit?hit.key:null;
      if(!target){
        key=names[0]||('condition-'+map.size);
        // v15.14: was id:kbSlug(c.name) with no uniqueness check.
        const base=kbSlug(c.name)||'condition';let cid=base,cn=2;while(usedCondIds.has(cid))cid=base+'-'+(cn++);
        usedCondIds.add(cid);
        target={id:cid,name:c.name||'Unnamed Condition',aliases:[],facts:[]};map.set(key,target);
        hit={key,target,order:condOrder++};
      }
      // v18.0 (review L8): a condition that joined an existing entry through one of its aliases kept its aliases but not
      // its own name, so a later chunk using that name started a second entry and the result depended on chunk order.
      // The incoming name is now recorded as an alias whenever it differs from the entry's name.
      const ownName=String(c.name||'').replace(/\s+/g,' ').trim(),targetName=String(target.name||'').replace(/\s+/g,' ').trim();
      target.aliases=[...new Set([...target.aliases,...aliases,...(ownName&&ownName!==targetName?[String(c.name).trim()]:[])])];
      indexCondKeys(hit);
      // v19.2: merge optional concept-curriculum role and parent concept link across chunks ('concept' wins over 'exemplar').
      if(c.entryRole!=null){
        const role=String(c.entryRole).trim().toLowerCase();
        if(KB_CONCEPT_ROLES.includes(role)){if(role==='concept'){target.entryRole='concept';delete target.concept;}else if(!target.entryRole)target.entryRole=role;}
        else coerced.push({condition:String(c.name||''),text:String(c.name||'').slice(0,160),reason:'unknown entryRole "'+String(c.entryRole).slice(0,40)+'" was ignored'});
      }
      if(c.concept!=null&&target.entryRole!=='concept'){
        const parentName=typeof c.concept==='string'||typeof c.concept==='number'?String(c.concept).replace(/\s+/g,' ').trim():'';
        if(parentName&&!target.concept)target.concept=parentName;
      }
      if(c.relatedConcepts!=null){
        const rel=kbSanitizeRelatedConcepts(c.relatedConcepts,'',target.name);
        if(rel.length)target._rawRelated=[...(target._rawRelated||[]),...rel];
      }
      if(c.contrastPartners!=null){
        const cp=kbSanitizeContrastPartners(c.contrastPartners,target.name,target.aliases);
        if(cp.length)target._rawContrast=[...(target._rawContrast||[]),...cp];
      }
      const existing=new Map(target.facts.map(f=>[kbFactKey(f),f]));
      for(const raw of c.facts||[]){
        if(!raw||!String(raw.text||'').trim())continue;
        // v19.0: extract any trailing [P#]/[NONE] tags from fact text into pointAnchors so prose stays clean.
        const {text:cleanText,pointAnchors,hadAnchors}=kbExtractPointAnchors(raw.text,raw.pointAnchors);
        if(!cleanText.trim())continue;
        // v21.0: migrate legacy 6-bucket LATTE names to P-LATE before KB_FACT_BUCKETS validation (still rejecting truly invalid names like "Treatment").
        let rawMig=raw;
        if(KB_LEGACY_LATTE_BUCKETS.includes(raw.latteBucket)){
          const mig=kbMigrateLegacyBucket(raw.latteBucket,{...raw,text:cleanText});
          rawMig={...raw,latteBucket:mig.bucket,...(mig.subtype!==(raw.subtype??null)?{subtype:mig.subtype}:{})};
        }
        const bad=!KB_FACT_BUCKETS.includes(rawMig.latteBucket)?'unknown category "'+String(rawMig.latteBucket)+'"':rawMig.subtype!=null&&typeof rawMig.subtype!=='string'?'subtype is not text':rawMig.factType!=null&&typeof rawMig.factType!=='string'?'factType is not text':'';
        if(bad){dropped.push({condition:String(c.name||''),text:String(raw.text).slice(0,160),reason:bad});continue;}
        const rawClean=cleanText===rawMig.text?rawMig:{...rawMig,text:cleanText};
        const k=kbFactKey(rawClean),src=rawMig.sourcePointer?[rawMig.sourcePointer]:[];
        if(existing.has(k)){
          const f=existing.get(k);f.sources=[...new Map([...(f.sources||[]),...src].map(x=>[(x.filename||'')+'|'+(x.location||''),x])).values()];
          // v21.0 + v21.10 (Phase 3): preserve incoming safetyCritical, higher-priority tier, sourceQuote, box/table provenance, and RN Core precedence on duplicate fact merge.
          if(rawMig.safetyCritical===true)f.safetyCritical=true;
          const pProbe={latteBucket:f.latteBucket,subtype:f.subtype,clinicalLayer:rawMig.clinicalLayer,plateSlot:rawMig.plateSlot};
          kbCoercePlateFields(pProbe,{sourceRole:partRole,capBridgeTier:false});
          if(!pProbe.clinicalLayer&&f.clinicalLayer==='bridge')delete f.clinicalLayer;
          const incTier=[1,2,3].includes(Number(rawMig.tier))?Number(rawMig.tier):(rawMig.safetyCritical===true?1:null);
          // v24.0: protect safetyCritical Bridge facts at Tier 1 on duplicate merge, matching kbCoercePlateFields.
          if(incTier!==null&&(f.clinicalLayer!=='bridge'||f.safetyCritical===true||incTier>=2))f.tier=Math.min(Number(f.tier)||2,incTier);
          const incQuote=String(rawMig.sourceQuote||'').trim();
          if(!f.sourceQuote&&incQuote)f.sourceQuote=incQuote;
          const provProbe={sourceKind:rawMig.sourceKind,sourceLabel:rawMig.sourceLabel,printedPage:rawMig.printedPage};
          kbCoerceProvenance(provProbe);
          if(provProbe.sourceKind&&(!f.sourceKind||(f.sourceKind!=='box'&&f.sourceKind!=='table'&&(provProbe.sourceKind==='box'||provProbe.sourceKind==='table'))))f.sourceKind=provProbe.sourceKind;
          if(!f.sourceLabel&&provProbe.sourceLabel)f.sourceLabel=provProbe.sourceLabel;
          if(!f.printedPage&&provProbe.printedPage)f.printedPage=provProbe.printedPage;
          if(!f.plateSlot&&pProbe.plateSlot)f.plateSlot=pProbe.plateSlot;
          if(hadAnchors){const mergedAnchors=[...new Set([...(f.pointAnchors||[]),...pointAnchors])];f.pointAnchors=mergedAnchors.length>1&&mergedAnchors.some(id=>/^P\d+$/.test(id))?mergedAnchors.filter(id=>id!=='NONE'):mergedAnchors;}
          if(rawMig.conceptScope!=null){const probe={conceptScope:rawMig.conceptScope};kbCoerceConceptScope(probe);if(probe.conceptScope&&(scopeRank[probe.conceptScope]||0)>(scopeRank[f.conceptScope]||0))f.conceptScope=probe.conceptScope;}
          if(rawMig.trapRole!=null||rawMig.contrastWith!=null){const probe={trapRole:rawMig.trapRole,contrastWith:rawMig.contrastWith};kbCoerceTrapFields(probe,target.name);if(probe.trapRole&&!f.trapRole)f.trapRole=probe.trapRole;if(probe.contrastWith&&!f.contrastWith)f.contrastWith=probe.contrastWith;}
        }else{
          const f={...rawClean,id:'fact-'+(++factN),sourceQuote:String(rawMig.sourceQuote||'').trim(),tier:[1,2,3].includes(Number(rawMig.tier))?Number(rawMig.tier):(rawMig.safetyCritical?1:2),sources:src};delete f.sourcePointer;delete f.entryRole;delete f.concept;delete f.contrastPartners;
          if(hadAnchors)f.pointAnchors=pointAnchors;
          const warning=kbCoerceProvenance(f);if(warning)coerced.push({condition:String(c.name||''),text:String(raw.text).slice(0,160),reason:warning}); // v18.4
          const scWarning=kbCoerceConceptScope(f);if(scWarning)coerced.push({condition:String(c.name||''),text:String(raw.text).slice(0,160),reason:scWarning}); // v19.2
          const trWarning=kbCoerceTrapFields(f,target.name);if(trWarning)coerced.push({condition:String(c.name||''),text:String(raw.text).slice(0,160),reason:trWarning}); // v19.2
          const plWarning=kbCoercePlateFields(f,{sourceRole:partRole,capBridgeTier:capBridge});if(plWarning)coerced.push({condition:String(c.name||''),text:String(raw.text).slice(0,160),reason:plWarning}); // v21.0
          target.facts.push(f);existing.set(k,f);
        }
      }
    }
  }
  // v19.2: promote any condition named in explicit conceptOpts or referenced as another condition's parent concept,
  // canonicalize exemplar parent names to the concept entry's display name, and order concepts ahead of their exemplars.
  const normConcept=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const explicitConcepts=kbParseConceptNames(conceptOpts&&conceptOpts.concepts);
  const conceptKeys=new Set(explicitConcepts.map(normConcept));
  for(const v of map.values())if(v.concept&&v.entryRole!=='concept')conceptKeys.add(normConcept(v.concept));
  if(conceptKeys.size){
    for(const v of map.values()){
      const vNames=[v.name,...v.aliases].map(normConcept).filter(Boolean);
      if(vNames.some(n=>conceptKeys.has(n))){v.entryRole='concept';delete v.concept;}
    }
  }
  const conceptHeads=new Map();
  for(const v of map.values())if(v.entryRole==='concept'){for(const n of [v.name,...v.aliases].map(normConcept).filter(Boolean))if(!conceptHeads.has(n))conceptHeads.set(n,v.name);}
  // v19.2: resolve cross-chunk concept drift ("Impaired Gas Exchange" -> "Gas Exchange"), canonicalize relatedConcepts,
  // hoist exact duplicate facts repeated across >=2 sibling exemplars onto their parent Concept Overview as shared care,
  // and preserve optional entity concept links without adding keys to non-concept KBs.
  const condByKey=new Map();
  for(const v of map.values())if(v.entryRole!=='concept'){for(const n of [v.name,...v.aliases].map(normConcept).filter(Boolean))if(!condByKey.has(n))condByKey.set(n,v.name);}
  for(const v of map.values()){
    if(v.entryRole!=='concept'&&v.concept){
      const ck=kbCanonConceptKey(v.concept,conceptHeads);
      const canon=conceptHeads.get(ck);
      if(canon)v.concept=canon;
      if(!v.entryRole)v.entryRole='exemplar';
    }
    if(v._rawRelated){
      const rel=kbSanitizeRelatedConcepts(v._rawRelated,v.concept||'',v.name).map(r=>conceptHeads.get(kbCanonConceptKey(r,conceptHeads))||r);
      delete v._rawRelated;
      const dedupRel=kbSanitizeRelatedConcepts(rel,v.concept||'',v.name);
      if(dedupRel.length)v.relatedConcepts=dedupRel;
    }
    // v19.2: canonicalize fact contrastWith against peer condition names while keeping non-condition states/artifacts
    // ("specimen hemolysis") intact, and union condition contrastPartners only when present (zero extra keys on plain KBs).
    const factPartnerConds=[];
    for(const f of v.facts||[]){
      if(f&&f.contrastWith){
        const canonPartner=condByKey.get(normConcept(f.contrastWith));
        if(canonPartner&&canonPartner!==v.name){f.contrastWith=canonPartner;factPartnerConds.push(canonPartner);}
      }
    }
    if(v._rawContrast||factPartnerConds.length){
      const mergedPartners=[...(v._rawContrast||[]),...factPartnerConds].map(p=>condByKey.get(normConcept(p))||p);
      delete v._rawContrast;
      const dedupPartners=kbSanitizeContrastPartners(mergedPartners,v.name,v.aliases);
      if(dedupPartners.length)v.contrastPartners=dedupPartners;
    }
  }
  let hoistedShared=0;
  if(conceptHeads.size){
    const siblingsByHead=new Map();
    for(const v of map.values()){
      if(v.entryRole==='concept'||!v.concept)continue;
      const headName=conceptHeads.get(normConcept(v.concept));
      if(!headName)continue;
      if(!siblingsByHead.has(headName))siblingsByHead.set(headName,[]);
      siblingsByHead.get(headName).push(v);
    }
    for(const [headName,sibs] of siblingsByHead){
      if(sibs.length<2)continue;
      const head=[...map.values()].find(v=>v.entryRole==='concept'&&v.name===headName);
      if(!head)continue;
      const occ=new Map();
      for(const sib of sibs){
        for(const f of sib.facts||[]){
          if(!f||f.latteBucket==='Patho'||f.conceptScope==='differentiator')continue;
          const fk=kbFactKey(f);
          if(!occ.has(fk))occ.set(fk,[]);
          occ.get(fk).push({sib,f});
        }
      }
      const headKeys=new Map((head.facts||[]).map(f=>[kbFactKey(f),f]));
      for(const [fk,hits] of occ){
        const distinctSibs=new Set(hits.map(h=>h.sib));
        if(distinctSibs.size<2)continue;
        let master=headKeys.get(fk);
        if(!master){
          master={...hits[0].f,conceptScope:'shared'};
          head.facts.push(master);headKeys.set(fk,master);
        }else if(!master.conceptScope){
          master.conceptScope='shared';
        }
        for(const {sib,f} of hits){
          // v21.10 (Phase 3): preserve RN Core precedence, safetyCritical, sourceQuote, trapRole/contrastWith, plateSlot, and provenance when hoisting sibling duplicates.
          if(f.clinicalLayer!=='bridge'&&master.clinicalLayer==='bridge')delete master.clinicalLayer;
          if(f.safetyCritical===true)master.safetyCritical=true;
          if(!master.sourceQuote&&f.sourceQuote)master.sourceQuote=f.sourceQuote;
          if(!master.trapRole&&f.trapRole)master.trapRole=f.trapRole;
          if(!master.contrastWith&&f.contrastWith)master.contrastWith=f.contrastWith;
          if(!master.plateSlot&&f.plateSlot)master.plateSlot=f.plateSlot;
          if(f.sourceKind&&(!master.sourceKind||(master.sourceKind!=='box'&&master.sourceKind!=='table'&&(f.sourceKind==='box'||f.sourceKind==='table'))))master.sourceKind=f.sourceKind;
          if(!master.sourceLabel&&f.sourceLabel)master.sourceLabel=f.sourceLabel;
          if(!master.printedPage&&f.printedPage)master.printedPage=f.printedPage;
          master.tier=Math.min(Number(master.tier)||2,Number(f.tier)||2);
          master.sources=[...new Map([...(master.sources||[]),...(f.sources||[])].map(x=>[(x.filename||'')+'|'+(x.location||''),x])).values()];
          if(Array.isArray(f.pointAnchors)&&f.pointAnchors.length){
            const ma=[...new Set([...(master.pointAnchors||[]),...f.pointAnchors])];
            master.pointAnchors=ma.length>1&&ma.some(id=>/^P\d+$/.test(id))?ma.filter(id=>id!=='NONE'):ma;
          }
          sib.facts=sib.facts.filter(x=>x!==f);
        }
        hoistedShared++;
      }
    }
  }
  const orderedConditions=kbOrderByConcept([...map.values()]);
  const conceptAutoFlag=Boolean(conceptOpts&&conceptOpts.conceptAuto);
  // v18.4: schema 1.2 adds the optional fact fields sourceKind, sourceLabel and printedPage (kbCoerceProvenance) and the
  // facts normalizeKbEntities writes for entries; a 1.1 Knowledge Base still imports and restores.
  // v19.0: persist numberedPoints alongside the KB when present so Point IDs never shift, and bind chunk sourcePointer onto entity entries when absent.
  const cleanPoints=typeof numberedPoints==='string'?parseAndNumberPoints(numberedPoints):Array.isArray(numberedPoints)?numberedPoints.filter(p=>p&&typeof p.id==='string'&&typeof p.text==='string'&&p.id.trim()&&p.text.trim()):[];
  const bindEntitySource=(p,items)=>(items||[]).map(e=>{
    if(!e||typeof e!=='object'||Array.isArray(e))return e;
    let next=e;
    if(!e.sourcePointer&&!e.sources&&p&&p.source&&(p.source.filename||p.source.range))next={...next,sourcePointer:{filename:String(p.source.filename||''),location:String(p.source.range||p.source.location||'')}};
    if(next.concept!=null||next.relatedConcepts!=null){
      const rawC=typeof next.concept==='string'||typeof next.concept==='number'?String(next.concept).replace(/\s+/g,' ').trim():'';
      const canonC=rawC?(conceptHeads.get(kbCanonConceptKey(rawC,conceptHeads))||rawC):'';
      const relC=kbSanitizeRelatedConcepts(next.relatedConcepts,canonC,next.name).map(r=>conceptHeads.get(kbCanonConceptKey(r,conceptHeads))||r);
      next={...next};delete next.concept;delete next.relatedConcepts;
      if(canonC)next.concept=canonC;
      if(relC.length)next.relatedConcepts=relC;
    }
    if(next.contrastPartners!=null){
      const cp=kbSanitizeContrastPartners(next.contrastPartners,next.name,next.aliases);
      next={...next};delete next.contrastPartners;
      if(cp.length)next.contrastPartners=cp;
    }
    const entRoles=kbNormalizeSourceRoles(p&&p.source?(p.source.sourceRoles??p.source.sourceRole):'rn');
    const entDefaultBridge=!entRoles.includes('rn')&&entRoles.some(r=>r!=='rn');
    if(entDefaultBridge&&next.clinicalLayer==null)next={...next,clinicalLayer:'bridge'};
    if(Array.isArray(next.facts)&&next.facts.some(f=>f&&(f.trapRole!=null||f.contrastWith!=null||f.clinicalLayer!=null||f.plateSlot!=null||entDefaultBridge))){
      next={...next,facts:next.facts.map(f=>{if(!f||typeof f!=='object')return f;const fc={...f};if(fc.trapRole!=null||fc.contrastWith!=null){const tw=kbCoerceTrapFields(fc,next.name);if(tw)coerced.push({condition:String(next.name||''),text:String(f.text||'').slice(0,160),reason:tw});}if(fc.clinicalLayer!=null||fc.plateSlot!=null||entDefaultBridge){const pw=kbCoercePlateFields(fc,{sourceRole:entRoles,capBridgeTier:capBridge});if(pw)coerced.push({condition:String(next.name||''),text:String(f.text||'').slice(0,160),reason:pw});}return fc;})};
    }
    return next;
  });
  const medsOut=parts.flatMap(p=>bindEntitySource(p,p.medications)),diagsOut=parts.flatMap(p=>bindEntitySource(p,p.diagnostics)),toolsOut=parts.flatMap(p=>bindEntitySource(p,p.scoringTools));
  // v19.2 (Decision 2): omit metadata.examTraps whenever no trap metadata exists on any condition or entity so plain KBs keep exact legacy keys.
  // v21.0: omit metadata.plateBridge whenever no clinicalLayer:'bridge' or plateSlot metadata exists so plain RN KBs keep exact legacy keys.
  const hasAnyTrapMeta=orderedConditions.some(c=>(Array.isArray(c.contrastPartners)&&c.contrastPartners.length)||(c.facts||[]).some(f=>f&&(f.trapRole||f.contrastWith)))||[medsOut,diagsOut,toolsOut].some(arr=>arr.some(e=>e&&((Array.isArray(e.contrastPartners)&&e.contrastPartners.length)||(Array.isArray(e.facts)&&e.facts.some(f=>f&&(f.trapRole||f.contrastWith))))));
  const hasAnyPlateBridge=orderedConditions.some(c=>(c.facts||[]).some(f=>f&&(f.clinicalLayer==='bridge'||f.plateSlot)))||[medsOut,diagsOut,toolsOut].some(arr=>arr.some(e=>e&&(e.clinicalLayer==='bridge'||(Array.isArray(e.facts)&&e.facts.some(f=>f&&(f.clinicalLayer==='bridge'||f.plateSlot))))));
  // v25.1: additive multi-quarter spiral metadata (omitted when blank so plain KBs emit zero extra keys).
  const metaQuarter=kbNormalizeQuarter(conceptOpts&&conceptOpts.quarter);
  const metaAcuity=kbNormalizeAcuityTier(conceptOpts&&conceptOpts.acuityTier);
  const metaExamBlock=kbNormalizeExamBlock(conceptOpts&&conceptOpts.examBlock);
  const out={metadata:{course,exam,createdAt:new Date().toISOString(),schemaVersion:'1.2',...(metaQuarter?{quarter:metaQuarter}:{}),...(metaAcuity?{acuityTier:metaAcuity}:{}),...(metaExamBlock?{examBlock:metaExamBlock}:{}),...(explicitConcepts.length?{concepts:explicitConcepts}:{}),...(conceptAutoFlag?{conceptAuto:true}:{}),...(hasAnyTrapMeta?{examTraps:true}:{}),...(hasAnyPlateBridge?{plateBridge:true}:{})},...(cleanPoints.length?{numberedPoints:cleanPoints}:{}),sources:parts.map(p=>p.source).filter(Boolean),conditions:orderedConditions,medications:medsOut,diagnostics:diagsOut,scoringTools:toolsOut,formulas:parts.flatMap(p=>p.formulas||[]),contradictions:parts.flatMap(p=>p.contradictions||[])};
  const {kb:normKb,report}=normalizeKbEntities(out);
  const merged=kbDedupEntities(normKb);
  Object.defineProperty(merged,'dropped',{value:dropped}); // not saved: diagnostics for this build only
  Object.defineProperty(merged,'coerced',{value:coerced}); // v18.4: facts whose unknown sourceKind was read as prose
  Object.defineProperty(merged,'entityReport',{value:report}); // v18.4: what normalizeKbEntities wrote
  Object.defineProperty(merged,'hoistedShared',{value:hoistedShared}); // v19.2: sibling duplicates hoisted to Concept Overview
  return merged;
}
// v18.0 (review L11): the "Chunks" stat showed kb.sources.length, and a chunk whose omission audit recovered facts has
// a second source entry ("… (recovered)"), so it counted twice. Chunks are now counted once each by file and range.
function kbDistinctChunkCount(sources){
  return new Set((Array.isArray(sources)?sources:[]).map((s,i)=>s&&typeof s==='object'?String(s.filename||'')+'|'+String(s.range||'').replace(/ \(recovered\)$/,''):'#'+i)).size;
}
// ── Imported-KB sanitizer (structural; runs BEFORE anything enters app state) ──
// An imported file is untrusted input. Previously only `Array.isArray(conditions)` was
// checked and the raw object was committed straight to state and localStorage, so
// {"conditions":[null,12,{"facts":"nope"}]} passed and detonated later during render.
// This coerces to a known shape, drops unusable entries, and reports what it dropped.
const KB_IMPORT_MAX_BYTES=25*1024*1024;
const KB_BUCKETS=['Patho','Look','Analyze','Treat','Educate'];
// v16.7: preserve source and provenance strings; the file-size gate bounds external input.
const _kbStr=v=>typeof v==='string'?v:(v==null?'':String(v));
// Explicit key skip: untrusted JSON keys must never reach a spread/assign path.
// v21.10 (Phase 2): shallow copy before top-level bounded() checks, plus recursive _kbSafeKeys (depth cap 16) across nested objects and arrays.
const _kbShallowSafe=o=>{const out={};for(const k of Object.keys(o||{})){if(k==='__proto__'||k==='constructor'||k==='prototype')continue;out[k]=o[k];}return out;};
const _kbSafeKeys=(o,d=0)=>{if(!o||typeof o!=='object')return d?o:{};if(d>=16)return Array.isArray(o)?[]:{};if(Array.isArray(o))return o.map(x=>_kbSafeKeys(x,d+1));const out={};for(const k of Object.keys(o)){if(k==='__proto__'||k==='constructor'||k==='prototype')continue;out[k]=_kbSafeKeys(o[k],d+1);}return out;};
function kbNormalizeImported(raw,{restore=false}={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('This file is not a P-LATE Knowledge Base object.');
  const src=_kbShallowSafe(raw);
  if(!Array.isArray(src.conditions))throw new Error('This JSON does not contain a P-LATE Knowledge Base (no conditions array).');
  const dropped={conditions:0,facts:0},warnings=[];
  // v16.7: a resource cap must reject the import, never silently keep a shortened KB.
  // App-created snapshots have already been saved; restoring them must not impose import caps.
  const bounded=(value,max,path)=>{if(!restore&&value.length>max)throw new Error(path+' contains '+value.length+' entries; the import limit is '+max+'. No Knowledge Base was imported. Split the source file before importing.');return value;};
  const unusable=(kind,path)=>{if(restore)throw new Error('Saved Knowledge Base has an invalid '+path+'. Existing saved data was preserved.');dropped[kind]++;};
  // v16.7: restoring typed source bytes must never stringify malformed stored objects.
  const str=(value,path,required=false)=>{if(restore&&(required||value!=null)&&typeof value!=='string')throw new Error('Saved Knowledge Base '+path+' must be text. Existing saved data was preserved.');return _kbStr(value);};
  let conditions=[];
  for(const [ci,c0] of bounded(src.conditions,2000,'conditions').entries()){
    const cp='conditions['+ci+']';
    if(!c0||typeof c0!=='object'||Array.isArray(c0)){unusable('conditions',cp);continue;}
    const c=_kbShallowSafe(c0),name=str(c.name,cp+'.name',true);
    if(!name.trim()){unusable('conditions',cp+'.name');continue;}
    const facts=[];
    if(!Array.isArray(c.facts)&&(restore||c.facts!=null))unusable('facts',cp+'.facts');
    for(const [fi,f0] of bounded(Array.isArray(c.facts)?c.facts:[],5000,cp+'.facts').entries()){
      const fp=cp+'.facts['+fi+']';
      if(!f0||typeof f0!=='object'||Array.isArray(f0)){unusable('facts',fp);continue;}
      if(!restore&&Array.isArray(f0.pointAnchors))bounded(f0.pointAnchors,200,fp+'.pointAnchors');
      const f=_kbSafeKeys(f0),rawText=str(f.text,fp+'.text',true);
      const {text,pointAnchors,hadAnchors}=kbExtractPointAnchors(rawText,f.pointAnchors);
      if(!text.trim()){unusable('facts',fp+'.text');continue;}
      // v16.7: unknown priority/category cannot be safely guessed from a malformed import.
      const tier=(typeof f.tier==='number'||typeof f.tier==='string'&&f.tier.trim())?Number(f.tier):NaN;
      if(![1,2,3].includes(tier))throw new Error(fp+'.tier must be 1, 2, or 3. Correct this value before '+(restore?'restoring':'importing')+'; no priority was assigned.');
      // v21.0: losslessly migrate legacy 6-bucket LATTE imports and saved snapshots to P-LATE before KB_BUCKETS check.
      let effBucket=f.latteBucket,effSubtype=f.subtype;
      if(KB_LEGACY_LATTE_BUCKETS.includes(effBucket)){
        const mig=kbMigrateLegacyBucket(effBucket,{...f,text});
        effBucket=mig.bucket;
        if(mig.subtype!==(effSubtype??null))effSubtype=mig.subtype;
      }
      if(!KB_BUCKETS.includes(effBucket))throw new Error(fp+'.latteBucket must be one of '+KB_BUCKETS.join(', ')+'. Correct this value before '+(restore?'restoring':'importing')+'; no category was assigned.');
      if((restore||f.sources!=null)&&!Array.isArray(f.sources))throw new Error(fp+'.sources must be an array. No provenance was discarded.');
      const sources=bounded(f.sources||[],50,fp+'.sources').map((s,si)=>{
        if(!s||typeof s!=='object'||Array.isArray(s))throw new Error(fp+'.sources['+si+'] must be a source object. No provenance was discarded.');
        const x=_kbSafeKeys(s);return{...(restore?x:{}),filename:str(x.filename,fp+'.sources['+si+'].filename'),location:str(x.location,fp+'.sources['+si+'].location')};
      });
      // v18.4: an import kept only the fields listed here, so the schema 1.2 provenance fields were lost on the way in.
      // They now survive; an unknown sourceKind is read as prose and reported. A restore already keeps every saved field.
      const provenance={};
      if(!restore){for(const k of ['sourceKind','sourceLabel','printedPage'])if(f[k]!=null)provenance[k]=f[k];const warning=kbCoerceProvenance(provenance);if(warning)warnings.push(fp+': '+warning);}
      // v19.2: preserve optional conceptScope and exam-trap fields on facts (strict validation on restore, warning coercion on import; zero extra keys when absent).
      // v21.0: preserve optional clinicalLayer ('bridge') and plateSlot on facts without adding keys to plain RN KBs.
      const conceptFact={},trapFact={},plateFact={};
      if(restore){
        if(f.conceptScope!=null&&(typeof f.conceptScope!=='string'||!KB_CONCEPT_SCOPES.includes(f.conceptScope)))throw new Error('Saved Knowledge Base '+fp+'.conceptScope is invalid. Existing saved data was preserved.');
        if(f.trapRole!=null&&(typeof f.trapRole!=='string'||!KB_TRAP_ROLES.includes(f.trapRole)))throw new Error('Saved Knowledge Base '+fp+'.trapRole is invalid. Existing saved data was preserved.');
        if(f.contrastWith!=null&&typeof f.contrastWith!=='string')throw new Error('Saved Knowledge Base '+fp+'.contrastWith must be text. Existing saved data was preserved.');
        if(f.clinicalLayer!=null&&(typeof f.clinicalLayer!=='string'||!KB_CLINICAL_LAYERS.includes(f.clinicalLayer)))throw new Error('Saved Knowledge Base '+fp+'.clinicalLayer is invalid. Existing saved data was preserved.');
        if(f.plateSlot!=null&&(typeof f.plateSlot!=='string'||!KB_PLATE_SLOTS.includes(f.plateSlot)))throw new Error('Saved Knowledge Base '+fp+'.plateSlot is invalid. Existing saved data was preserved.');
        if(f.plateSlot==='evaluate'&&effBucket==='Educate'&&effSubtype==null)effSubtype='evaluate';
      }else{
        if(f.conceptScope!=null){conceptFact.conceptScope=f.conceptScope;const cw=kbCoerceConceptScope(conceptFact);if(cw)warnings.push(fp+': '+cw);}
        if(f.trapRole!=null||f.contrastWith!=null){if(f.trapRole!=null)trapFact.trapRole=f.trapRole;if(f.contrastWith!=null)trapFact.contrastWith=f.contrastWith;const tw=kbCoerceTrapFields(trapFact,name);if(tw)warnings.push(fp+': '+tw);}
        if(f.clinicalLayer!=null||f.plateSlot!=null){
          plateFact.latteBucket=effBucket;plateFact.subtype=effSubtype==null?null:str(effSubtype,fp+'.subtype');
          if(f.clinicalLayer!=null)plateFact.clinicalLayer=f.clinicalLayer;
          if(f.plateSlot!=null)plateFact.plateSlot=f.plateSlot;
          const pw=kbCoercePlateFields(plateFact,{sourceRole:'rn',capBridgeTier:false});if(pw)warnings.push(fp+': '+pw);
          effSubtype=plateFact.subtype;
          delete plateFact.latteBucket;delete plateFact.subtype;
        }
      }
      const pushed={
        ...(restore?f:{}),id:str(f.id,fp+'.id',true)||'',text,tier,latteBucket:effBucket,
        subtype:effSubtype==null?null:str(effSubtype,fp+'.subtype'),factType:str(f.factType,fp+'.factType')||'other',
        safetyCritical:!!f.safetyCritical,recovered:!!f.recovered,sourceQuote:str(f.sourceQuote,fp+'.sourceQuote'),sources,...provenance,...conceptFact,...trapFact,...plateFact,
        ...(hadAnchors?{pointAnchors}:{}),
      };
      if(restore&&pushed.clinicalLayer==='rn')delete pushed.clinicalLayer;
      facts.push(pushed);
    }
    if((restore||c.aliases!=null)&&!Array.isArray(c.aliases))throw new Error(cp+'.aliases must be an array. No aliases were discarded.');
    // v21.10 (Phase 2): strip ':' from imported condition IDs so they cannot collide with synthetic entity IDs (e.g., medications:0).
    const rawCid=str(c.id,cp+'.id',true),cid=restore?rawCid:rawCid.replace(/:/g,'-');if(restore&&!cid)unusable('conditions',cp+'.id');
    // v19.2: preserve optional entryRole ('concept'|'exemplar'), parent concept name, relatedConcepts, and contrastPartners on conditions without adding keys to plain KBs.
    const conceptCond={},cleanAliases=bounded(c.aliases||[],50,cp+'.aliases').map((a,ai)=>str(a,cp+'.aliases['+ai+']',true)).filter(Boolean);
    if(restore){
      if(c.entryRole!=null&&(typeof c.entryRole!=='string'||!KB_CONCEPT_ROLES.includes(c.entryRole)))throw new Error('Saved Knowledge Base '+cp+'.entryRole is invalid. Existing saved data was preserved.');
      if(c.concept!=null)str(c.concept,cp+'.concept');
      if(c.relatedConcepts!=null&&(!Array.isArray(c.relatedConcepts)||c.relatedConcepts.some(x=>typeof x!=='string')))throw new Error('Saved Knowledge Base '+cp+'.relatedConcepts must be a text array. Existing saved data was preserved.');
      if(c.contrastPartners!=null&&(!Array.isArray(c.contrastPartners)||c.contrastPartners.some(x=>typeof x!=='string')))throw new Error('Saved Knowledge Base '+cp+'.contrastPartners must be a text array. Existing saved data was preserved.');
      if(c.inheritedFromKbKey!=null)str(c.inheritedFromKbKey,cp+'.inheritedFromKbKey');
      if(c.inheritedQuarter!=null)str(c.inheritedQuarter,cp+'.inheritedQuarter');
    }else{
      if(c.entryRole!=null){
        const er=_kbStr(c.entryRole).trim().toLowerCase();
        if(KB_CONCEPT_ROLES.includes(er))conceptCond.entryRole=er;
        else warnings.push(cp+': unknown entryRole "'+_kbStr(c.entryRole).slice(0,40)+'" was ignored');
      }
      if(c.concept!=null&&conceptCond.entryRole!=='concept'){
        const cn=_kbStr(c.concept).replace(/\s+/g,' ').trim();
        if(cn){conceptCond.concept=cn;if(!conceptCond.entryRole)conceptCond.entryRole='exemplar';}
      }
      if(c.relatedConcepts!=null){
        if(!Array.isArray(c.relatedConcepts)&&typeof c.relatedConcepts!=='string')warnings.push(cp+': non-array relatedConcepts was ignored');
        else{const rc=kbSanitizeRelatedConcepts(bounded(Array.isArray(c.relatedConcepts)?c.relatedConcepts:kbParseConceptNames(c.relatedConcepts),50,cp+'.relatedConcepts'),conceptCond.concept||'',name);if(rc.length)conceptCond.relatedConcepts=rc;}
      }
      if(c.contrastPartners!=null){
        if(!Array.isArray(c.contrastPartners)&&typeof c.contrastPartners!=='string')warnings.push(cp+': non-array contrastPartners was ignored');
        else{const pts=kbSanitizeContrastPartners(bounded(Array.isArray(c.contrastPartners)?c.contrastPartners:kbParseConceptNames(c.contrastPartners),50,cp+'.contrastPartners'),name,cleanAliases);if(pts.length)conceptCond.contrastPartners=pts;}
      }
      if(c.inheritedFromKbKey!=null){const ik=_kbStr(c.inheritedFromKbKey).trim().slice(0,64);if(ik)conceptCond.inheritedFromKbKey=ik;}
      if(c.inheritedQuarter!=null){const iq=kbNormalizeQuarter(c.inheritedQuarter);if(iq)conceptCond.inheritedQuarter=iq;}
    }
    // v19.0: fall back to 'condition' when kbSlug(name) is empty (e.g. non-ASCII condition name) so restore never sees id:"".
    conditions.push({...(restore?c:{}),id:cid||kbSlug(name)||'condition',name,aliases:cleanAliases,...conceptCond,facts});
  }
  if(!restore)conditions=kbOrderByConcept(conditions);
  // v16.7: an intentionally empty saved KB is a valid snapshot, not malformed input.
  if(!conditions.length&&!restore)throw new Error('No usable conditions were found in this file.');
  // v16.7: imports establish a fresh identity; restore retains the saved fact identifiers.
  const factIds=new Set();let n=0;
  for(const c of conditions)for(const f of c.facts){
    if(restore){if(!f.id||factIds.has(f.id))throw new Error('Saved Knowledge Base has missing or duplicate fact IDs. Existing saved data was preserved.');factIds.add(f.id);}
    else f.id='fact-'+(++n);
  }
  const seenCondIds=new Set();
  for(const c of conditions){
    if(restore&&seenCondIds.has(c.id))throw new Error('Saved Knowledge Base has duplicate condition IDs. Existing saved data was preserved.');
    let id=c.id,k=2;while(seenCondIds.has(id))id=c.id+'-'+(k++);seenCondIds.add(id);c.id=id;
  }
  if(restore&&(!src.metadata||typeof src.metadata!=='object'||Array.isArray(src.metadata)))throw new Error('Saved Knowledge Base metadata must be an object. Existing saved data was preserved.');
  const meta=_kbSafeKeys(src.metadata||{});
  if(restore&&meta.concepts!=null&&(!Array.isArray(meta.concepts)||meta.concepts.some(x=>typeof x!=='string')))throw new Error('Saved Knowledge Base metadata.concepts must be a text array. Existing saved data was preserved.');
  if(restore&&meta.conceptAuto!=null&&typeof meta.conceptAuto!=='boolean')throw new Error('Saved Knowledge Base metadata.conceptAuto must be a boolean. Existing saved data was preserved.');
  if(restore&&meta.examTraps!=null&&typeof meta.examTraps!=='boolean')throw new Error('Saved Knowledge Base metadata.examTraps must be a boolean. Existing saved data was preserved.');
  if(restore&&meta.plateBridge!=null&&typeof meta.plateBridge!=='boolean')throw new Error('Saved Knowledge Base metadata.plateBridge must be a boolean. Existing saved data was preserved.');
  if(restore&&meta.quarter!=null)str(meta.quarter,'metadata.quarter');
  if(restore&&meta.acuityTier!=null&&(typeof meta.acuityTier!=='string'||!KB_ACUITY_TIERS.includes(meta.acuityTier)))throw new Error('Saved Knowledge Base metadata.acuityTier is invalid. Existing saved data was preserved.');
  if(restore&&meta.examBlock!=null)str(meta.examBlock,'metadata.examBlock');
  const importedQuarter=!restore&&meta.quarter!=null?kbNormalizeQuarter(meta.quarter):'';
  let importedAcuity='';
  if(!restore&&meta.acuityTier!=null&&String(meta.acuityTier).trim()){
    importedAcuity=kbNormalizeAcuityTier(meta.acuityTier);
    if(!importedAcuity)warnings.push('metadata.acuityTier: unknown acuityTier "'+_kbStr(meta.acuityTier).slice(0,40)+'" was ignored');
  }
  const importedExamBlock=!restore&&meta.examBlock!=null?kbNormalizeExamBlock(meta.examBlock):'';
  const importedConcepts=!restore?(Array.isArray(meta.concepts)?bounded(meta.concepts,100,'metadata.concepts').map((x,xi)=>str(x,'metadata.concepts['+xi+']').replace(/\s+/g,' ').trim()).filter(Boolean):typeof meta.concepts==='string'?kbParseConceptNames(meta.concepts):[]):[];
  const importedConceptAuto=!restore&&Boolean(meta.conceptAuto);
  const arr=k=>{if((restore||src[k]!=null)&&!Array.isArray(src[k]))throw new Error(k+' must be an array. No source data was discarded.');return bounded(src[k]||[],5000,k).map(x=>x&&typeof x==='object'&&!Array.isArray(x)?_kbSafeKeys(x):x);};
  if((restore||src.sources!=null)&&!Array.isArray(src.sources))throw new Error('sources must be an array. No provenance was discarded.');
  // v19.0: preserve numberedPoints across import and restore when present.
  const numberedPoints=Array.isArray(src.numberedPoints)?bounded(src.numberedPoints,1000,'numberedPoints').map((p,pi)=>{
    if(!p||typeof p!=='object'||Array.isArray(p))return null;
    const x=_kbSafeKeys(p),id=str(x.id,'numberedPoints['+pi+'].id',true).trim(),ptText=str(x.text,'numberedPoints['+pi+'].text',true).trim();
    return id&&ptText?{id,text:ptText}:null;
  }).filter(Boolean):null;
  const entityNorm=col=>{
    if((restore||src[col]!=null)&&!Array.isArray(src[col]))throw new Error(col+' must be an array. No source data was discarded.');
    return bounded(src[col]||[],5000,col).map((e0,ei)=>{
      if(!e0||typeof e0!=='object'||Array.isArray(e0))return e0;
      const ep=col+'['+ei+']';
      // v21.10 (Phase 2): bound entity facts[] and pointAnchors[] before deep key scrubbing to prevent memory exhaustion on crafted KB imports.
      if(!restore&&Array.isArray(e0.facts)){
        bounded(e0.facts,5000,ep+'.facts');
        e0.facts.forEach((ef,efi)=>{if(ef&&typeof ef==='object'&&Array.isArray(ef.pointAnchors))bounded(ef.pointAnchors,200,ep+'.facts['+efi+'].pointAnchors');});
      }
      const e=_kbSafeKeys(e0);
      if(restore){
      if(e.concept!=null)str(e.concept,ep+'.concept');
      if(e.relatedConcepts!=null&&(!Array.isArray(e.relatedConcepts)||e.relatedConcepts.some(x=>typeof x!=='string')))throw new Error('Saved Knowledge Base '+ep+'.relatedConcepts must be a text array. Existing saved data was preserved.');
      if(e.contrastPartners!=null&&(!Array.isArray(e.contrastPartners)||e.contrastPartners.some(x=>typeof x!=='string')))throw new Error('Saved Knowledge Base '+ep+'.contrastPartners must be a text array. Existing saved data was preserved.');
      if(e.clinicalLayer!=null&&(typeof e.clinicalLayer!=='string'||!KB_CLINICAL_LAYERS.includes(e.clinicalLayer)))throw new Error('Saved Knowledge Base '+ep+'.clinicalLayer is invalid. Existing saved data was preserved.');
      let anyLegacy=false;
      if(Array.isArray(e.facts))e.facts.forEach((ef,efi)=>{
        if(!ef||typeof ef!=='object')return;
        if(ef.trapRole!=null&&(typeof ef.trapRole!=='string'||!KB_TRAP_ROLES.includes(ef.trapRole)))throw new Error('Saved Knowledge Base '+ep+'.facts['+efi+'].trapRole is invalid. Existing saved data was preserved.');
        if(ef.contrastWith!=null&&typeof ef.contrastWith!=='string')throw new Error('Saved Knowledge Base '+ep+'.facts['+efi+'].contrastWith must be text. Existing saved data was preserved.');
        if(ef.clinicalLayer!=null&&(typeof ef.clinicalLayer!=='string'||!KB_CLINICAL_LAYERS.includes(ef.clinicalLayer)))throw new Error('Saved Knowledge Base '+ep+'.facts['+efi+'].clinicalLayer is invalid. Existing saved data was preserved.');
        if(ef.plateSlot!=null&&(typeof ef.plateSlot!=='string'||!KB_PLATE_SLOTS.includes(ef.plateSlot)))throw new Error('Saved Knowledge Base '+ep+'.facts['+efi+'].plateSlot is invalid. Existing saved data was preserved.');
        if(KB_LEGACY_LATTE_BUCKETS.includes(ef.latteBucket))anyLegacy=true;
      });
      if(anyLegacy){
        return{...e,facts:e.facts.map(ef=>{
          if(!ef||typeof ef!=='object'||!KB_LEGACY_LATTE_BUCKETS.includes(ef.latteBucket))return ef;
          const mig=kbMigrateLegacyBucket(ef.latteBucket,ef,col);
          return{...ef,latteBucket:mig.bucket,...(mig.subtype!==(ef.subtype??null)?{subtype:mig.subtype}:{})};
        })};
      }
      return e;
    }
    const out={...e};
    if(out.concept!=null){const cn=_kbStr(out.concept).replace(/\s+/g,' ').trim();if(cn)out.concept=cn;else delete out.concept;}
    if(out.relatedConcepts!=null){const rc=kbSanitizeRelatedConcepts(out.relatedConcepts,out.concept||'',out.name||'');if(rc.length)out.relatedConcepts=rc;else delete out.relatedConcepts;}
    if(out.contrastPartners!=null){const cp=kbSanitizeContrastPartners(out.contrastPartners,out.name||'',out.aliases||[]);if(cp.length)out.contrastPartners=cp;else delete out.contrastPartners;}
    if(out.clinicalLayer!=null){const cl=_kbStr(out.clinicalLayer).trim().toLowerCase();if(cl==='bridge')out.clinicalLayer='bridge';else{if(cl&&cl!=='rn')warnings.push(ep+': unknown clinicalLayer "'+cl.slice(0,40)+'" was ignored');delete out.clinicalLayer;}}
    if(Array.isArray(out.facts)&&out.facts.some(ef=>ef&&(ef.trapRole!=null||ef.contrastWith!=null||ef.clinicalLayer!=null||ef.plateSlot!=null||KB_LEGACY_LATTE_BUCKETS.includes(ef.latteBucket)))){
      out.facts=out.facts.map((ef,efi)=>{
        if(!ef||typeof ef!=='object')return ef;
        const fc={...ef};
        if(KB_LEGACY_LATTE_BUCKETS.includes(fc.latteBucket)){const mig=kbMigrateLegacyBucket(fc.latteBucket,fc,col);fc.latteBucket=mig.bucket;if(mig.subtype!==(fc.subtype??null))fc.subtype=mig.subtype;}
        if(fc.trapRole!=null||fc.contrastWith!=null){const tw=kbCoerceTrapFields(fc,out.name||'');if(tw)warnings.push(ep+'.facts['+efi+']: '+tw);}
        if(fc.clinicalLayer!=null||fc.plateSlot!=null){const pw=kbCoercePlateFields(fc,{sourceRole:'rn',capBridgeTier:false});if(pw)warnings.push(ep+'.facts['+efi+']: '+pw);}
        return fc;
      });
    }
    return out;
    });
  };
  const medsNorm=entityNorm('medications'),diagsNorm=entityNorm('diagnostics'),toolsNorm=entityNorm('scoringTools');
  const importedExamTraps=!restore&&(meta.examTraps===true||conditions.some(c=>(Array.isArray(c.contrastPartners)&&c.contrastPartners.length)||(c.facts||[]).some(f=>f&&(f.trapRole||f.contrastWith)))||[medsNorm,diagsNorm,toolsNorm].some(list=>list.some(e=>e&&((Array.isArray(e.contrastPartners)&&e.contrastPartners.length)||(Array.isArray(e.facts)&&e.facts.some(f=>f&&(f.trapRole||f.contrastWith)))))));
  const importedPlateBridge=!restore&&(meta.plateBridge===true||conditions.some(c=>(c.facts||[]).some(f=>f&&(f.clinicalLayer==='bridge'||f.plateSlot)))||[medsNorm,diagsNorm,toolsNorm].some(list=>list.some(e=>e&&(e.clinicalLayer==='bridge'||(Array.isArray(e.facts)&&e.facts.some(f=>f&&(f.clinicalLayer==='bridge'||f.plateSlot)))))));
  const explicitBridges=Array.isArray(src.conceptBridges)?bounded(src.conceptBridges,500,'conceptBridges').filter(b=>b&&typeof b==='object'&&!Array.isArray(b)).map(b=>_kbSafeKeys(b)):null;
  // v18.4: medication, diagnostic and scoring-tool entries get facts and fact IDs here (normalizeKbEntities): an import
  // numbers them after the conditions' fresh IDs, a restore keeps every saved ID. A saved Knowledge Base needs no rebuild.
  const normalized=normalizeKbEntities({
    ...(restore?src:{}),metadata:{...(restore?meta:{}),course:str(meta.course,'metadata.course'),exam:str(meta.exam,'metadata.exam'),createdAt:str(meta.createdAt,'metadata.createdAt'),schemaVersion:str(meta.schemaVersion,'metadata.schemaVersion')||'1.1',...(importedQuarter?{quarter:importedQuarter}:{}),...(importedAcuity?{acuityTier:importedAcuity}:{}),...(importedExamBlock?{examBlock:importedExamBlock}:{}),...(importedConcepts.length?{concepts:importedConcepts}:{}),...(importedConceptAuto?{conceptAuto:true}:{}),...(importedExamTraps?{examTraps:true}:{}),...(importedPlateBridge?{plateBridge:true}:{})},
    ...(numberedPoints&&numberedPoints.length?{numberedPoints}:{}),
    ...(explicitBridges&&explicitBridges.length?{conceptBridges:explicitBridges}:{}),
    sources:bounded(src.sources||[],500,'sources').map(x=>x&&typeof x==='object'&&!Array.isArray(x)?_kbSafeKeys(x):x),conditions,
    medications:medsNorm,
    diagnostics:diagsNorm,
    scoringTools:toolsNorm,
    formulas:arr('formulas'),contradictions:arr('contradictions'),
  },{rekey:!restore});
  return {kb:restore?normalized.kb:kbDedupEntities(normalized.kb),dropped,warnings,entityReport:normalized.report};
}
// ── Durable Knowledge Base persistence (IndexedDB; localStorage is migration fallback only) ──
const KB_DB_NAME='latte-study-suite';
const KB_DB_VERSION=1;
const KB_DB_STORE='knowledge';
const KB_DB_KEY='active';
function kbOpenDB(timeoutMs=4000){
  // v20.2: guard blocked upgrades, versionchange locks, and hung IndexedDB open calls with a 4s watchdog so hydration falls back instead of hanging.
  return new Promise((resolve,reject)=>{
    if(typeof indexedDB==='undefined'||!indexedDB)return reject(new Error('IndexedDB is unavailable in this browser.'));
    let settled=false;
    const timer=setTimeout(()=>{if(!settled){settled=true;reject(new Error('IndexedDB open timed out.'));}},timeoutMs);
    const done=(ok,val)=>{if(settled)return false;settled=true;clearTimeout(timer);ok?resolve(val):reject(val);return true;};
    let req;
    try{req=indexedDB.open(KB_DB_NAME,KB_DB_VERSION);}
    catch(e){done(false,e);return;}
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(KB_DB_STORE))db.createObjectStore(KB_DB_STORE);};
    req.onblocked=()=>done(false,new Error('IndexedDB upgrade is blocked by another open tab.'));
    req.onsuccess=()=>{
      const db=req.result;
      if(db)db.onversionchange=()=>{try{db.close();}catch(e){}};
      if(!done(true,db)){try{db?.close();}catch(e){}}
    };
    req.onerror=()=>done(false,req.error||new Error('Could not open IndexedDB.'));
  });
}
// v15.14: one transaction runner, so every path settles AND closes.
// Three defects, all in the same shape. kbLoadPersisted resolved inside req.onsuccess —
// ahead of tx.oncomplete — and never called db.close() on the req.onerror path. And none of
// the three handled tx.onabort, which is the one that matters: an aborted transaction left
// the promise PENDING FOREVER. That is not a leak, it is a silent functional failure. App's
// load effect awaits kbLoadPersisted, so it never reaches setPersistenceStatus('ready') or
// 'fallback'; persistenceStatus stays 'loading'; and the save effect early-returns on
// 'loading'. The Knowledge Base then quietly stops persisting for the rest of the session,
// with no error anywhere, and the user finds out on reload.
function kbRunTx(db,mode,body){
  return new Promise((resolve,reject)=>{
    let tx,result=null,done=false,bodyErr=null;
    const settle=fn=>()=>{if(done)return;done=true;try{db.close();}catch(e){}fn();};
    try{tx=db.transaction(KB_DB_STORE,mode);}
    catch(e){try{db.close();}catch(e2){}return reject(e);}
    tx.oncomplete=settle(()=>resolve(result));
    tx.onerror=settle(()=>reject(bodyErr||tx.error||new Error('IndexedDB transaction failed.')));
    tx.onabort=settle(()=>reject(bodyErr||tx.error||new Error('IndexedDB transaction aborted.')));
    // A synchronous throw here (a non-cloneable value reaching put, a missing store) would
    // otherwise escape before any handler is armed, leaving the promise pending.
    // v21.10 (Phase 1): preserve the original body error and settle immediately if tx.abort() throws so the promise never hangs.
    try{body(tx.objectStore(KB_DB_STORE),v=>{result=v;});}
    catch(e){bodyErr=e;try{tx.abort();}catch(e2){settle(()=>reject(e))();}}
  });
}
// v15.17: raw KB and save metadata commit together; imported createdAt never orders saves.
const KB_META_KEY='active-save-v2',KB_FALLBACK_KEY='latte_knowledge_snapshot_v2',KB_LEGACY_KEY='latte_knowledge_base_v1';
function kbStoredRecord(kb,meta=null){
  if(!kb&& !meta?.deleted)return null;
  const bytes=JSON.stringify(kb||null);
  return {kb:kb||null,meta:kbMetaMatches(meta,bytes)?meta:null};
}
// v17.3: meta.bytes carried the entire serialized KB as the witness that a metadata record
// belongs to its KB, so IndexedDB and the localStorage fallback each held the KB twice (a
// 933 KB KB measured as a 1.96 MB fallback record). A short digest of the same serialization
// is the witness now. Records that still carry bytes verify by bytes and are rewritten in
// digest form on their next save. cyrb53 (public domain, two seeds): integrity against a
// mismatched pair, not against an adversary.
function kbDigest(text){
  const s=String(text);
  const hash=seed=>{let h1=0xdeadbeef^seed,h2=0x41c6ce57^seed;
    for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
    h1=Math.imul(h1^(h1>>>16),2246822507);h1^=Math.imul(h2^(h2>>>13),3266489909);
    h2=Math.imul(h2^(h2>>>16),2246822507);h2^=Math.imul(h1^(h1>>>13),3266489909);
    return (4294967296*(2097151&h2)+(h1>>>0)).toString(16).padStart(14,'0');};
  return 'cyrb53:'+hash(0)+hash(1);
}
function kbMetaMatches(meta,bytes){
  if(!meta||typeof meta!=='object')return false;
  if(typeof meta.digest==='string')return meta.digest===kbDigest(bytes);
  return typeof meta.bytes==='string'&&meta.bytes===bytes;
}
function kbStoredKey(record){return record?.meta?JSON.stringify([record.meta.writer,record.meta.sequence]):JSON.stringify(record?.kb||null);}
async function kbLoadPersisted(){
  const db=await kbOpenDB();
  return kbRunTx(db,'readonly',(store,set)=>{
    // v21.6: wait for both store reads before calling kbStoredRecord so the KB is serialized once instead of twice on load.
    let kb=null,meta=null,n=0;const publish=()=>{if(++n===2)set(kbStoredRecord(kb,meta));};
    const a=store.get(KB_DB_KEY),b=store.get(KB_META_KEY);
    a.onsuccess=()=>{kb=a.result||null;publish();};b.onsuccess=()=>{meta=b.result||null;publish();};
  });
}
async function kbSavePersisted(record,expected=null){
  const db=await kbOpenDB();
  const result=await kbRunTx(db,'readwrite',(store,set)=>{
    const writeNow=()=>{
      if(record.kb)store.put(record.kb,KB_DB_KEY);else store.delete(KB_DB_KEY);
      store.put(record.meta,KB_META_KEY);set({saved:true});
    };
    // v21.6: read small KB_META_KEY first; when expected carries a modern digest witness that matches stored meta,
    // commit immediately without deserializing and re-stringifying the multi-MB KB_DB_KEY payload on every save.
    const b=store.get(KB_META_KEY);
    b.onsuccess=()=>{
      const meta=b.result||null;
      const expMeta=expected&&expected.meta;
      if(expMeta&&typeof expMeta.digest==='string'&&meta&&meta.writer===expMeta.writer&&meta.sequence===expMeta.sequence&&meta.digest===expMeta.digest){
        writeNow();return;
      }
      const a=store.get(KB_DB_KEY);
      a.onsuccess=()=>{
        const actual=kbStoredRecord(a.result||null,meta);
        if(kbStoredKey(actual)!==kbStoredKey(expected)){set({conflict:true,actual});return;}
        writeNow();
      };
    };
  });
  if(result?.conflict){const e=new Error('Another browser changed the saved Knowledge Base. Export this snapshot and reload to reconcile.');e.name='KBConflict';e.actual=result.actual;throw e;}
}
async function kbDeletePersisted(record,expected=null){
  // An ordered tombstone prevents an older fallback from resurrecting a cleared KB.
  // v17.3: the tombstone witnesses the null snapshot by digest; a legacy bytes field is dropped.
  const {bytes:legacyBytes,...meta}=record.meta||{};
  return kbSavePersisted({...record,kb:null,meta:{...meta,deleted:true,digest:kbDigest('null')}},expected);
}
function kbReconcileStored(records){
  // v16.7: unreadable raw fallback copies are recovery evidence, never equivalent to empty KB tombstones.
  // v20.2: serialize each candidate KB once via seenByJson instead of re-stringifying inside an O(n^2) find loop.
  const damaged=records.filter(record=>record?.recoveryError),choices=[],seenByJson=new Map();
  for(const record of records.filter(record=>record&&!record.recoveryError)){
    const key=JSON.stringify(record.kb),same=seenByJson.get(key);
    if(same){if(!same.meta&&record.meta){same.meta=record.meta;}continue;}
    const copy={...record};seenByJson.set(key,copy);choices.push(copy);
  }
  if(damaged.length)return {record:null,choices:[...choices,...damaged]};
  if(choices.length<2)return {record:choices[0]||null,choices:[]};
  // Only metadata written by this app within one writer lineage orders snapshots.
  const newest=choices.find(x=>x.meta&&choices.every(y=>y===x||y.meta&&y.meta.writer===x.meta.writer&&y.meta.sequence<x.meta.sequence||x.meta.parent===kbStoredKey(y)));
  return newest?{record:newest,choices:[]}:{record:null,choices};
}
// v17.4: hydration parsed the fallback keys here and then read them a second time for the save queue's
// conflict baseline. The two reads are synchronous and back to back, so a browser cannot interleave another
// tab's write between them, but the shape was still a hazard: the restored copy and the accepted baseline
// could in principle differ, and a later save would then clear a copy that was never restored. One read now
// feeds both: the parsed records and the exact bytes the queue compares against.
function kbReadFallbackSnapshot(){
  const records=[],captured={};let complete=true;
  // v16.7: one malformed fallback previously hid healthy durable data and prevented every later save.
  // Preserve its exact bytes alongside readable copies for explicit archive-and-replace recovery.
  for(const key of [KB_FALLBACK_KEY,KB_LEGACY_KEY]){
    let raw;
    try{raw=localStorage.getItem(key);}
    catch(e){complete=false;records.push({kb:null,storageKey:key,raw:null,unavailable:true,recoveryError:'Browser fallback access failed: '+String(e.message||e)+'. Restore browser storage access, then reload before choosing a recovery copy.'});continue;}
    captured[key]=raw;
    if(!raw)continue;
    try{
      const parsed=JSON.parse(raw);
      if(key===KB_FALLBACK_KEY&&(!parsed||!Object.hasOwn(parsed,'kb')||!parsed.meta||!kbMetaMatches(parsed.meta,JSON.stringify(parsed.kb))))throw new Error('Saved fallback metadata is invalid.');
      records.push(key===KB_FALLBACK_KEY?kbStoredRecord(parsed.kb,parsed.meta):kbStoredRecord(parsed));
    }catch(e){records.push({kb:null,storageKey:key,raw,recoveryError:String(e.message||e)+' Existing raw browser data was preserved.'});}
  }
  return {records,captured:complete?captured:undefined};
}
function kbReadFallbacks(){return kbReadFallbackSnapshot().records;}
function kbClearFallbacks(captured){
  for(const key of [KB_FALLBACK_KEY,KB_LEGACY_KEY])if(localStorage.getItem(key)===captured[key])localStorage.removeItem(key);
}
function kbCaptureFallbacks(){return Object.fromEntries([KB_FALLBACK_KEY,KB_LEGACY_KEY].map(key=>[key,localStorage.getItem(key)]));}
// v17.3: archives were written on every recovery choice and never removed. The archive is written
// first, exactly as before; pruning to the newest few runs afterwards and can never take the
// fresh archive with it.
const KB_RECOVERY_ARCHIVES=5;
function kbStaleArchives(keys){return keys.filter(k=>typeof k==='string'&&k.startsWith('recovery-')).sort().slice(0,-KB_RECOVERY_ARCHIVES);}
async function kbArchiveRecovery(records){
  // Preserve both candidates before a recovery choice may overwrite either active store.
  // v20.2: prune stale localStorage recovery archives BEFORE writing, retry after full archive eviction on quota errors,
  // and fall back to an automatic JSON file download so a full localStorage never deadlocks chooseRecovery.
  const key='recovery-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  try{const db=await kbOpenDB();await kbRunTx(db,'readwrite',store=>store.put(records,key));}
  catch(e){
    const payload=JSON.stringify(records);
    const listArchived=()=>{
      const out=[];
      try{
        if(typeof localStorage.length==='number'&&typeof localStorage.key==='function'){
          for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(typeof k==='string'&&k.startsWith('latte_recovery-'))out.push(k.slice(6));}
        }else{for(const k of Object.keys(localStorage||{}))if(k.startsWith('latte_recovery-'))out.push(k.slice(6));}
      }catch(e2){}
      return out;
    };
    try{for(const old of kbStaleArchives([...listArchived(),key]))localStorage.removeItem('latte_'+old);}catch(e2){}
    try{localStorage.setItem('latte_'+key,payload);return{archived:'localStorage',key};}
    catch(e2){
      try{for(const old of listArchived())localStorage.removeItem('latte_'+old);localStorage.setItem('latte_'+key,payload);return{archived:'localStorage',key};}
      catch(e3){
        if(typeof downloadBlob==='function'&&typeof Blob==='function'){downloadBlob(new Blob([payload],{type:'application/json;charset=utf-8'}),'LATTE-Knowledge-Base-'+key+'.json');return{archived:'download',key};}
        throw e3;
      }
    }
  }
  try{const db=await kbOpenDB();await kbRunTx(db,'readwrite',store=>{const all=store.getAllKeys();all.onsuccess=()=>{for(const old of kbStaleArchives(all.result||[]))store.delete(old);};});}catch(e){}
  return{archived:'indexedDB',key};
}
function kbCreateSaveQueue({write,remove,writeFallback,captureFallbacks,clearFallbacks,writer}){
  let tail=Promise.resolve(),sequence=0,head=null,blocked=false,acceptedFallbacks;
  const conflict=()=>{blocked=true;return Object.assign(new Error('Another browser changed the fallback Knowledge Base. Both existing data and this in-memory snapshot are preserved; export and reload to reconcile.'),{name:'KBConflict'});};
  // v21.10 (Phase 1): isolate localStorage SecurityError during captureFallbacks so restricted storage never breaks IndexedDB saves, and commit head only after post-write conflict verification passes.
  const safeCapture=()=>{try{return{ok:true,val:captureFallbacks()};}catch(e){return{ok:false,val:undefined};}};
  return {
    setHead(record,fallbacks){head=record;acceptedFallbacks=fallbacks;},
    save(kb){
      // v17.3 + v24.0: use native structuredClone (when available) instead of main-thread JSON.parse(JSON.stringify(kb)) on multi-MB KBs.
      const n=++sequence,text=JSON.stringify(kb||null),copy=kb?(typeof structuredClone==='function'?structuredClone(kb):JSON.parse(text)):null;
      const job=async()=>{
        if(blocked)throw new Error('Saving paused after a storage conflict. Export and reload to reconcile.');
        const record={kb:copy,meta:{writer,sequence:n,parent:kbStoredKey(head),deleted:!copy,digest:kbDigest(text)}};
        const cap0=safeCapture(),captured=cap0.val;
        if(cap0.ok&&acceptedFallbacks!==undefined&&JSON.stringify(captured)!==JSON.stringify(acceptedFallbacks))throw conflict();
        try{await(copy?write:remove)(record,head);const cap1=safeCapture();if(cap0.ok&&cap1.ok&&JSON.stringify(cap1.val)!==JSON.stringify(captured))throw conflict();head=record;if(cap0.ok){try{clearFallbacks(captured);}catch{}const cap2=safeCapture();if(cap2.ok)acceptedFallbacks=cap2.val;}return {status:'saved',sequence:n};}
        catch(error){
          if(error.name==='KBConflict'){blocked=true;throw error;}
          const capErr=safeCapture();
          if(cap0.ok&&capErr.ok&&JSON.stringify(capErr.val)!==JSON.stringify(captured))throw conflict();
          try{writeFallback(record);const capFb=safeCapture();if(capFb.ok)acceptedFallbacks=capFb.val;return {status:'fallback',sequence:n};}
          catch{throw new Error('Neither browser store saved this Knowledge Base. Export JSON before closing.');}
        }
      };
      const result=tail.then(job);tail=result.catch(()=>{});return result;
    }
  };
}

function validateLatteKnowledgeBase(kb){
  const issues=[];
  const buckets=new Set(['Patho','Look','Analyze','Treat','Educate']);
  const ids=new Set();
  for(const c of kb.conditions||[]){
    if(!String(c.name||'').trim())issues.push({severity:'error',message:'A condition is missing its name.'});
    if(!(c.facts||[]).length)issues.push({severity:'warning',condition:c.name,message:'Condition has no extracted facts.'});
    for(const f of c.facts||[]){
      if(ids.has(f.id))issues.push({severity:'error',condition:c.name,factId:f.id,message:'Duplicate fact ID.'});
      ids.add(f.id);
      if(!buckets.has(f.latteBucket))issues.push({severity:'error',condition:c.name,factId:f.id,message:'Invalid LATTE bucket: '+String(f.latteBucket)});
      if(![1,2,3].includes(Number(f.tier)))issues.push({severity:'error',condition:c.name,factId:f.id,message:'Fact does not have exactly one valid tier.'});
      if(!String(f.text||'').trim())issues.push({severity:'error',condition:c.name,factId:f.id,message:'Fact text is empty.'});
      // v18.4: a derived fact (normalizeKbEntities) has no quote by design; the extraction of its entry grounded it.
      if(!f.derived&&!String(f.sourceQuote||'').trim())issues.push({severity:'warning',condition:c.name,factId:f.id,message:'Fact has no short verbatim source anchor; NCLEX grounding will fall back to the concise fact text.'});
      // v18.0 (review L13): "5mg" never matched, because the \b before a unit cannot sit between a digit and a letter. A
      // unit written straight after a digit is now its own alternative; everything the old pattern matched still matches.
      const critical=!!f.safetyCritical||f.factType==='threshold'||f.factType==='contraindication'||/(?:\b(?:mg|mcg|mEq|mm\s*Hg|bpm|mL|hours?|minutes?|days?|hold|notify|emergency|rapid response)\b|\d(?:mg|mcg|mEq|mm\s*Hg|bpm|mL|hours?|minutes?|days?)\b|contraindicat|\d\s*%)/i.test(f.text||''); // v15: "%" and "contraindicat" sat before a \b that a non-word/continuing char can never satisfy — neither alternative had ever matched
      if(critical&&!(f.sources||[]).some(x=>x&&typeof x==='object'&&String(x.filename||'').trim()))issues.push({severity:'error',condition:c.name,factId:f.id,message:'Safety-critical or numerical fact lacks an actual filename source pointer.'});
    }
  }
  // v18.4: an entry without facts reaches no other tool; normalizeKbEntities brings this to 0 unless no field maps.
  const without=kbEntitiesWithoutFacts(kb);
  if(without)issues.push({severity:'warning',message:without+' medication, diagnostic or scoring-tool entr'+(without===1?'y has':'ies have')+' no facts, so no other tool can use '+(without===1?'it':'them')+'.'});
  return issues;
}
// v18.4: the entry collections as [key, kind]. Kept beside the view because the view is read by every tool;
// KB_ENTITY_COLLECTIONS (normalizeKbEntities) must name the same keys in the same order.
const KB_ENTITY_KINDS=[['medications','medication'],['diagnostics','diagnostic'],['scoringTools','scoring tool']];
function kbEntitiesWithoutFacts(kb){
  let n=0;
  for(const [key] of KB_ENTITY_KINDS)for(const e of Array.isArray(kb&&kb[key])?kb[key]:[])
    if(e&&typeof e==='object'&&!Array.isArray(e)&&!(Array.isArray(e.facts)&&e.facts.some(f=>f&&typeof f==='object'&&typeof f.text==='string'&&f.text.trim())))n++;
  return n;
}
// v18.4: the one view of the Knowledge Base that every consumer reads: the fact index and inspector, the Study view and
// validation, Anki, the NCLEX Generator, Priority and Case Studies. Until v18.4 each read kb.conditions only, so a fact
// filed under a medication, diagnostic or scoring tool never reached a card, question, guide or case. The view appends
// one group per entry that has facts, shaped like a condition ({id, name, aliases, facts}) plus entityKind. Group IDs
// contain ':', which a condition slug never does. boxTableFirst (Anki and NCLEX Generator fact selection) moves box and
// table facts ahead of the rest within each group and keeps source order otherwise: a fact's weight is BOX_TABLE_WEIGHT
// for a box or table and 1 for prose or a figure, and the selectors take facts in that order.
const BOX_TABLE_WEIGHT=2,DIFFERENTIATOR_WEIGHT=2,TRAP_ROLE_WEIGHT=1;
function kbFactWeight(f){return (f&&(f.sourceKind==='box'||f.sourceKind==='table')?BOX_TABLE_WEIGHT:1)+(f&&f.conceptScope==='differentiator'?DIFFERENTIATOR_WEIGHT:0)+(f&&f.trapRole?TRAP_ROLE_WEIGHT:0);}
// v19.2 + v21.10 (Phase 4 M14): precompile condition label regexes and pointer index once per kbFactView call (optional _condCache) instead of recompiling RegExp inside O(E * C * A) loops.
function kbBuildEntityConceptIndex(realConditions){
  const conds=(Array.isArray(realConditions)?realConditions:[]).filter(c=>c&&typeof c==='object'&&(c.entryRole==='concept'||c.concept));
  if(!conds.length)return null;
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  const conceptOf=c=>c.entryRole==='concept'?norm(c.name):norm(c.concept);
  const ptrKey=p=>p&&typeof p==='object'&&(p.filename||p.location)?String(p.filename||'')+'|'+String(p.location||''):'';
  const entries=[],ptrMap=new Map();
  for(const c of conds){
    const pName=conceptOf(c);if(!pName)continue;
    const pKey=pName.toLowerCase();
    const labels=[c.name,...(Array.isArray(c.aliases)?c.aliases:[])].map(norm).filter(x=>x.length>=3||/^[A-Z0-9]{2,3}$/.test(x));
    const regexes=labels.map(lbl=>{const esc=lbl.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return /^[A-Z0-9]{2,3}$/.test(lbl)?new RegExp('(^|[^A-Za-z0-9])'+esc+'($|[^A-Za-z0-9])'):new RegExp('(^|[^a-z0-9])'+esc+'s?($|[^a-z0-9])','i');});
    entries.push({pName,pKey,regexes});
    for(const f of c.facts||[]){
      for(const s of (Array.isArray(f?.sources)?f.sources:[])){
        const pk=ptrKey(s);if(!pk)continue;
        let m=ptrMap.get(pk);if(!m){m=new Map();ptrMap.set(pk,m);}
        if(!m.has(pKey))m.set(pKey,pName);
      }
    }
  }
  return{entries,ptrMap,ptrKey};
}
function kbInferEntityConcept(e,facts,realConditions,_condCache=null){
  if(e&&typeof e.concept==='string'&&e.concept.trim())return e.concept.replace(/\s+/g,' ').trim();
  const idx=_condCache||kbBuildEntityConceptIndex(realConditions);
  if(!idx||!idx.entries.length)return '';
  // v21.10 (Phase 3): match 2-3 char all-caps acronyms (ALL, AGE, HIT) case-sensitively so lowercase English prose does not false-link unrelated concepts.
  const rawBlob=[e?.indications,e?.indication,e?.clinicalUse,e?.purpose,...(facts||[]).map(f=>f.text)].flat().filter(Boolean).map(x=>String(x)).join(' | ');
  if(rawBlob){
    const byText=new Map();
    for(const item of idx.entries){
      if(byText.has(item.pKey))continue;
      if(item.regexes.some(re=>re.test(rawBlob))){
        byText.set(item.pKey,item.pName);
        if(byText.size>1)break;
      }
    }
    if(byText.size===1)return [...byText.values()][0];
  }
  const ptrKey=idx.ptrKey;
  const ePtrs=new Set([ptrKey(e?.sourcePointer),...((Array.isArray(e?.sources)?e.sources:[]).map(ptrKey)),...(facts||[]).flatMap(f=>(Array.isArray(f?.sources)?f.sources:[]).map(ptrKey))].filter(Boolean));
  if(ePtrs.size){
    const byLoc=new Map();
    for(const pk of ePtrs){
      const hits=idx.ptrMap.get(pk);if(!hits)continue;
      for(const [pKey,pName] of hits){byLoc.set(pKey,pName);if(byLoc.size>1)break;}
      if(byLoc.size>1)break;
    }
    if(byLoc.size===1)return [...byLoc.values()][0];
  }
  return '';
}
function kbFactView(kb,{boxTableFirst=false}={}){
  // v21.10 (Phase 2) + v24.0: WeakMap-memoize per immutable kb object with an O(1) shallow witness so render hot paths avoid rebuilding views on every tick.
  const src=kb&&typeof kb==='object'&&!Array.isArray(kb)?kb:{},realConds=Array.isArray(src.conditions)?src.conditions:[];
  const _cache=kbFactView._cache||(kbFactView._cache=new WeakMap());
  const _f0=realConds[0],_fN=realConds[realConds.length-1];
  const _wSig=realConds.length+':'+(Array.isArray(_f0&&_f0.facts)?_f0.facts.length:0)+':'+(Array.isArray(_fN&&_fN.facts)?_fN.facts.length:0)+':'+(Array.isArray(src.medications)?src.medications.length:0)+':'+(Array.isArray(src.diagnostics)?src.diagnostics.length:0)+':'+(Array.isArray(src.scoringTools)?src.scoringTools.length:0)+':'+(boxTableFirst?1:0);
  if(kb&&typeof kb==='object'&&!Array.isArray(kb)){
    const hit=_cache.get(kb);
    if(hit&&hit.sig===_wSig&&hit.first===_f0&&hit.last===_fN)return hit.view;
  }
  const groups=realConds.map(c=>c&&typeof c==='object'&&!Array.isArray(c)?{...c}:c);
  let _entityConceptIdx=undefined;
  for(const [key,kind] of KB_ENTITY_KINDS)(Array.isArray(src[key])?src[key]:[]).forEach((e,i)=>{
    if(!e||typeof e!=='object'||Array.isArray(e)||!Array.isArray(e.facts))return;
    const facts=e.facts.filter(f=>f&&typeof f==='object'&&typeof f.text==='string'&&f.text.trim());
    if(!facts.length)return;
    if(_entityConceptIdx===undefined)_entityConceptIdx=kbBuildEntityConceptIndex(realConds);
    const concept=kbInferEntityConcept(e,facts,realConds,_entityConceptIdx);
    const related=Array.isArray(e.relatedConcepts)?e.relatedConcepts.filter(r=>typeof r==='string'&&r.trim()):[];
    const partners=Array.isArray(e.contrastPartners)?e.contrastPartners.filter(p=>typeof p==='string'&&p.trim()):[];
    groups.push({id:key+':'+i,name:String(e.name||'').replace(/\s+/g,' ').trim()||'Unnamed '+kind,aliases:Array.isArray(e.aliases)?e.aliases.filter(a=>typeof a==='string'):[],...(concept?{concept}:{}),...(related.length?{relatedConcepts:related}:{}),...(partners.length?{contrastPartners:partners}:{}),facts,entityKind:kind});
  });
  const order=facts=>facts.map((f,i)=>[f,i]).sort((a,b)=>kbFactWeight(b[0])-kbFactWeight(a[0])||a[1]-b[1]).map(x=>x[0]);
  const outConds=boxTableFirst?groups.map(g=>({...g,facts:order(Array.isArray(g.facts)?g.facts:[])})):groups;
  // v19.2: attach non-enumerable _kbGroups so single-condition Study View renders ({...kb,conditions:[sel]}) can still resolve twin partners and linked med/lab entities without mutating enumerable keys.
  for(const g of outConds)if(g&&typeof g==='object'&&Object.isExtensible(g)){try{Object.defineProperty(g,'_kbGroups',{value:outConds,enumerable:false,configurable:true});}catch(e){}}
  const view={...src,conditions:outConds};
  if(kb&&typeof kb==='object'&&!Array.isArray(kb))_cache.set(kb,{sig:_wSig,first:realConds[0],last:realConds[realConds.length-1],view});
  return view;
}

function kbBucketFacts(c,bucket,subtype){
  // v21.0: previously mapped every unmigrated legacy Assess fact to Analyze, which put physical-exam Assess cues under Labs
  // when rendering unmigrated in-memory fixtures. Mirrors kbResolveLegacyAssessBucket deterministically even in isolated VIEW test spans.
  const isMed=Boolean(c&&c.entityKind==='medication');
  const mapLegacy=f=>{
    const b=f&&f.latteBucket,sub=f&&f.subtype!=null?f.subtype:(f&&f.plateSlot==='evaluate'?'evaluate':null);
    if(b==='BriefPatho')return['Patho',sub];
    if(b==='Tests')return['Analyze',sub];
    if(b==='Treatments')return['Treat',sub];
    if(b==='Assess'){
      if(typeof kbResolveLegacyAssessBucket==='function'){const r=kbResolveLegacyAssessBucket(f,isMed);return[r.bucket,r.subtype];}
      const txt=String(f&&f.text||'');
      if(sub==='evaluate'||/\b(?:expected\s+outcome|goal\s+met|therapeutic\s+response|indicates?\s+(?:improvement|effectiveness|effective\s+treatment)|treatment\s+effectiveness)\b/i.test(txt))return['Educate','evaluate'];
      if(/\b(?:hold\s+(?:if|when|for|dose|medication|metformin|anticoagulant\w*)|withhold|before\s+(?:administer\w*|giving|each\s+dose|offering\s+(?:food|fluids?|oral))|apical\s+pulse\s+for\s+1\s+full\s+minute|contraindicat\w*|(?:before|prior\s+to)\s+(?:contrast|iodinated|ct|mri|biops\w*|bronchoscop\w*|endoscop\w*|catheteriz\w*|procedur\w*|surger\w*)|gag\s+reflex\s+return|verify\s+(?:informed\s+)?consent)\b/i.test(txt))return['Treat',sub||'dependent'];
      const hasBedside=/\b(?:auscultat\w*|palpat\w*|percuss\w*|inspect\w*|skin\s+turgor|breath\s+sounds?|lung\s+sounds?|heart\s+sounds?|bowel\s+sounds?|capillary\s+refill|edema|jugular|jvd|gallop|murmur|crackles|wheez\w*|blood\s+pressure|hypotens\w*|hypertens\w*|heart\s+rate|tachycard\w*|bradycard\w*|respirat\w*|tachypn\w*|bradypn\w*|spo2|pulse\s+ox\w*|temp(?:erature)?|fever|pain\s+scale|wong-baker|braden|glasgow|gcs|morse|snellen|romberg|monofilament|tinnitus|halos?|angioedema|rash|urticaria|extravasat\w*|paresthesia\w*|sedation|letharg\w*|confusion|orientat\w*)\b/i.test(txt);
      const hasDiag=/\b(?:serum|plasma|lab(?:oratory)?|bnp|nt-probnp|troponin|creatinine|bun|gfr|egfr|potassium|sodium|calcium|magnesium|hemoglobin|hematocrit|wbc|platelets?|inr|aptt|ptt|abg|paco2|pao2|hco3|lactate|glucose|a1c|tsh|prealbumin|albumin|crp|esr|therapeutic\s+(?:range|level)|trough|peak\s+level|x-ray|cxr|ct\s+scan|mri|ultrasound|echocardiogram|echo|ecg|ekg|telemetry|biops\w*|culture|dxa|dexa|colonoscop\w*)\b/i.test(txt);
      if(!hasBedside&&hasDiag)return['Analyze',sub];
      if(isMed&&hasDiag&&/\b(?:monitor\s+(?:lab|serum|level|renal|liver|cbc|inr|aptt|trough|peak))\b/i.test(txt))return['Analyze',sub];
      return['Look',sub];
    }
    return[b,sub];
  };
  return (c.facts||[]).filter(f=>{const [mb,ms]=mapLegacy(f);return mb===bucket&&(!subtype||ms===subtype);});
}
function kbSourceText(f){return (f.sources||[]).filter(x=>x&&typeof x==='object').map(x=>[x.filename,x.location].filter(Boolean).join(', ')).join('; ');}
// v18.4: a box or table label and the book's printed page (schema 1.2), shown next to the source line in the Study view.
function kbProvenanceText(f){
  const text=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
  const label=text(f&&f.sourceLabel),page=text(f&&f.printedPage);
  return [label,page?'printed p. '+page:''].filter(Boolean).join(' · ');
}
// v19.2: render BriefPatho ("P") as cited bullets with Concept Bridge / Baseline Physiology headings, surface Concept
// Overview and Exemplar banners, sort and badge priority differentiators under Assess/Treatments, separate any residual
// shared facts on an exemplar from its exemplar-specific deltas, and append deterministic Exam Trap Blocks when trap-mapped
// facts exist (or when opts.showEmptyTrapWorksheet is enabled). Kept self-contained for standalone test spans.
// v21.0: Native P-LATE (Triple-E) Study View Markdown renderer with Pharm-native headings, Gold Standard highlights,
// independent vs. dependent Treat sub-headers, Educate + Evaluate split, and collapsible NP Bridge details blocks.
function renderKBMarkdown(kb){
  const opts=arguments[1]&&typeof arguments[1]==='object'?arguments[1]:{};
  // v21.10 (Phase 2): escape HTML tag openers (< followed by letter, /, !, or ?) across untrusted KB fields so raw tags (</details>, <img...>, <q4h) cannot break out or be eaten while preserving clinical "< 60 bpm" / "<30 mL/hr" comparators.
  const escHtml=s=>String(s||'').replace(/<(?=[A-Za-z/!?])/g,'&lt;');
  const escPipe=s=>escHtml(s).replace(/\|/g,'·').replace(/\r?\n/g,' ');
  const slotLabel={
    'exam-nuance':'Exam Nuance',
    'gold-standard':'Gold Standard',
    'diff-tiebreaker':'Differential Tie-Breaker',
    'gdmt-bridge':'GDMT Bridge',
    'evaluate':'Evaluate'
  };
  const bullet=(f,flagDiff=false)=>{
    const src=escHtml([kbSourceText(f),kbProvenanceText(f)].filter(Boolean).join(' · '));
    const diffPfx=flagDiff&&f.conceptScope==='differentiator'?'**⚑ Priority Differentiator:** ':'';
    const slotPfx=f&&f.plateSlot&&f.plateSlot!=='evaluate'?'**['+escHtml(slotLabel[f.plateSlot]||f.plateSlot)+']** ':'';
    const trapPfx=f&&f.trapRole?'**[⚡ '+escHtml((KB_TRAP_ROLE_BADGE[f.trapRole]||f.trapRole)+(f.contrastWith?' vs. '+f.contrastWith:''))+']** ':'';
    return '- '+diffPfx+slotPfx+trapPfx+escHtml(f.text)+(src?'  \n  *Source: '+src+'*':'');
  };
  const sortDiff=arr=>[...arr].sort((a,b)=>(b.conceptScope==='differentiator'?1:0)-(a.conceptScope==='differentiator'?1:0));
  const renderList=(arr,{empty,isExemplar=false,parentName='',flagDiff=false}={})=>{
    if(!arr.length)return empty;
    const ordered=flagDiff?sortDiff(arr):arr;
    if(!isExemplar)return ordered.map(f=>bullet(f,flagDiff)).join('\n');
    const deltas=ordered.filter(f=>f.conceptScope!=='shared'),shared=ordered.filter(f=>f.conceptScope==='shared');
    return [deltas.length?deltas.map(f=>bullet(f,flagDiff)).join('\n'):'',shared.length?'*Shared with '+escHtml(parentName||'parent concept')+':*\n'+shared.map(f=>bullet(f,false)).join('\n'):''].filter(Boolean).join('\n\n')||empty;
  };
  const renderBridgeBox=(title,arr,{isExemplar=false,parentName='',flagDiff=false}={})=>{
    if(!arr.length)return '';
    return '\n\n<details open><summary><strong>'+escHtml(title)+'</strong></summary>\n\n'+renderList(arr,{empty:'',isExemplar,parentName,flagDiff})+'\n\n</details>';
  };
  const splitLayer=arr=>({rn:arr.filter(f=>f.clinicalLayer!=='bridge'),bridge:arr.filter(f=>f.clinicalLayer==='bridge')});
  // v21.10 (Phase 4): optional opts.onlyConditionId renders one condition while keeping the full kb intact for sibling contrast strips and concept matrices.
  const condList=opts.onlyConditionId!=null?(kb.conditions||[]).filter(c=>c&&c.id===opts.onlyConditionId):(kb.conditions||[]);
  return condList.map(c=>{
    const isConcept=c.entryRole==='concept',isExemplar=!isConcept&&!c.entityKind&&Boolean(c.entryRole==='exemplar'||c.concept),isMed=c.entityKind==='medication';
    const cName=escHtml(c.name),cConcept=escHtml(c.concept);
    const relNote=Array.isArray(c.relatedConcepts)&&c.relatedConcepts.length?' · *Interrelated concepts: '+c.relatedConcepts.map(escHtml).join(', ')+'*':'';
    const partnerNote=Array.isArray(c.contrastPartners)&&c.contrastPartners.length?' · *Contrast twin(s): '+c.contrastPartners.map(escHtml).join(', ')+'*':'';
    const roleBanner=isConcept?'\n\n> **◆ Overarching Concept Overview** — Baseline physiology, universal risk factors, and shared nursing care across exemplars.'+relNote:isExemplar?'\n\n> **↳ Exemplar'+(cConcept?' of '+cConcept:'')+'** — Focuses on pathophysiology bridge (`P`), exemplar-specific deltas, and priority differentiators.'+relNote+partnerNote:(c.entityKind&&cConcept?'\n\n> **↳ Linked to '+cConcept+'**'+relNote:((relNote||partnerNote)?'\n\n> '+(relNote+partnerNote).slice(3):''));
    // P — Pathophysiology / Pharmacodynamics
    const pathoHead=isConcept?'### P — Baseline Physiology & Risk Factors (Patho)':isMed?'### P — Pharmacodynamics & Drug Class':isExemplar?'### P — Pathophysiology & Hemodynamic Driver'+(cConcept?' (Concept Bridge → '+cConcept+')':' (Concept Bridge)'):'### P — Pathophysiology & Hemodynamic Driver';
    const pathAll=splitLayer(kbBucketFacts(c,'Patho'));
    // v21.10 (Phase 3): surface Patho Priority Differentiators permitted by v21.5 Rule 4.
    const pathRn=pathAll.rn.length?renderList(pathAll.rn,{empty:'',isExemplar:false,flagDiff:true}):(pathAll.bridge.length?'':'_No source-supported pathophysiology extracted._');
    const pathBridge=renderBridgeBox(isMed?'NP Receptor & Mechanism Bridge':'NP Mechanism Bridge',pathAll.bridge,{flagDiff:true});
    // L — Look For (Bedside Signs, Symptoms & Physical Exam)
    const lookHead=isMed?'### L — Look For: Side Effects & Toxicity':'### L — Look For (Bedside Signs, Symptoms & Physical Exam)';
    const lookAll=splitLayer(kbBucketFacts(c,'Look'));
    const early=lookAll.rn.filter(f=>f.subtype==='early'),late=lookAll.rn.filter(f=>f.subtype==='late'),other=lookAll.rn.filter(f=>!['early','late'].includes(f.subtype));
    const lookSub=arr=>renderList(arr,{empty:'',isExemplar,parentName:c.concept,flagDiff:true});
    const lookRnBlock=[early.length?'**EARLY**\n'+lookSub(early):'',late.length?'**LATE / EMERGENCY**\n'+lookSub(late):'',
      other.length?((early.length||late.length)?'**OTHER FINDINGS (not staged as early or late)**\n':'')+lookSub(other):''].filter(Boolean).join('\n\n')||(lookAll.bridge.length?'':'_No bedside findings extracted._');
    const lookBridge=renderBridgeBox(isMed?'NP Toxicity & Differential Nuance':'NP Physical Exam & Differential Nuance',lookAll.bridge,{isExemplar,parentName:c.concept,flagDiff:true});
    // A — Analyze (Labs, Diagnostics & Monitoring)
    const analyzeHead=isMed?'### A — Analyze: Therapeutic Levels, Labs & Telemetry':'### A — Analyze (Labs, Diagnostics & Monitoring)';
    const analyzeAll=splitLayer(kbBucketFacts(c,'Analyze'));
    const goldFacts=analyzeAll.rn.filter(f=>f.plateSlot==='gold-standard'),stdAnalyze=analyzeAll.rn.filter(f=>f.plateSlot!=='gold-standard');
    const analyzeRnBlock=goldFacts.length?[
      '**Gold Standard / Confirmatory**\n'+renderList(goldFacts,{empty:'',isExemplar,parentName:c.concept,flagDiff:true}),
      stdAnalyze.length?'**Labs, Imaging & Monitoring**\n'+renderList(stdAnalyze,{empty:'',isExemplar,parentName:c.concept,flagDiff:true}):''
    ].filter(Boolean).join('\n\n'):renderList(stdAnalyze,{empty:(analyzeAll.bridge.length?'':'_No labs or diagnostics extracted._'),isExemplar,parentName:c.concept,flagDiff:true});
    const analyzeBridge=renderBridgeBox(isMed?'NP Lab Monitoring & Confounder Bridge':'NP Diagnostic & Differential Nuance',analyzeAll.bridge,{isExemplar,parentName:c.concept,flagDiff:true});
    // T — Treat (Priority Nursing Interventions & Medications)
    const treatHead=isMed?'### T — Treat: Indications, Hold Rules, Antidotes & Safe Administration':'### T — Treat (Priority Nursing Interventions & Medications)';
    const treatAll=splitLayer(kbBucketFacts(c,'Treat'));
    const isDepTreat=f=>f&&(f.subtype==='dependent'||(f.latteBucket==='Assess'&&!f.subtype));
    const dep=treatAll.rn.filter(isDepTreat),ind=treatAll.rn.filter(f=>f.subtype==='independent'),unk=treatAll.rn.filter(f=>!isDepTreat(f)&&f.subtype!=='independent');
    // v21.2: order bedside stabilization (1) ahead of pharmacology/MAR hold rules (2), and evaluate trends (1) ahead of discharge teaching (2) to mirror the inpatient-to-discharge Q1->Q6 NGN sequence.
    const indBlock='**1. Priority Bedside & Safe-Administration Actions**\n'+renderList(ind,{empty:'_None extracted._',isExemplar,parentName:c.concept,flagDiff:true});
    const depBlock='**2. Pharmacology, Hold Rules & Provider Orders**\n'+renderList(dep,{empty:'_None extracted._',isExemplar,parentName:c.concept,flagDiff:true});
    const unkBlock=unk.length?'\n\n**Other Interventions (not classified as independent or dependent)**\n'+renderList(unk,{empty:'',isExemplar,parentName:c.concept,flagDiff:true}):'';
    const treatBridge=renderBridgeBox('NP Receptor & GDMT Bridge',treatAll.bridge,{isExemplar,parentName:c.concept,flagDiff:true});
    // E — Educate, Evaluate & Exam Traps (Triple-E)
    const educHead=isMed?'### E — Educate, Evaluate & Pharm Traps (Triple-E)':'### E — Educate, Evaluate & Exam Traps (Triple-E)';
    const educAll=splitLayer(kbBucketFacts(c,'Educate'));
    const isEval=f=>f&&(f.subtype==='evaluate'||f.plateSlot==='evaluate'||f.latteBucket==='Assess');
    const teachFacts=educAll.rn.filter(f=>!isEval(f)),evalFacts=educAll.rn.filter(isEval);
    const evalBlock='**1. Evaluate — Expected vs. Worsening Trends**\n'+renderList(evalFacts,{empty:'_None extracted._',isExemplar,parentName:c.concept,flagDiff:false});
    const teachBlock='**2. Educate — Discharge & Self-Management**\n'+renderList(teachFacts,{empty:'_None extracted._',isExemplar,parentName:c.concept,flagDiff:false});
    const educBridge=renderBridgeBox('NP Bridge Teaching / Prognostic Nuance',educAll.bridge,{isExemplar,parentName:c.concept,flagDiff:false});
    const trapProj=kbProjectExamTraps(c,kb,opts);
    const stripMd=trapProj&&trapProj.contrastStrip?`\n\n**Twin-Diagnosis Contrast Strip (${escPipe(trapProj.contrastStrip.selfName)} vs. ${escPipe(trapProj.contrastStrip.partnerName)})**\n\n| Dimension | ${escPipe(trapProj.contrastStrip.selfName)} | ${escPipe(trapProj.contrastStrip.partnerName)} |\n|---|---|---|\n| **Tie-Breaker Cues** | ${escPipe(trapProj.contrastStrip.selfCueMd)} | ${escPipe(trapProj.contrastStrip.partnerCueMd)} |\n| **Treatment Opposite** | ${escPipe(trapProj.contrastStrip.selfRxMd)} | ${escPipe(trapProj.contrastStrip.partnerRxMd)} |`:'';
    const trapBlock=trapProj?`\n\n### ⚡ Exam Trap Block — ${escHtml(trapProj.header)}${stripMd}\n\n`+trapProj.rows.map(r=>`- **${escHtml(r.label)}:** ${escHtml(r.mdText)}`).join('\n'):'';
    // v21.1: assemble a deterministic Sibling Exemplar P-LATE Matrix on Concept Overviews with >= 2 sibling exemplars.
    const conceptMat=isConcept?kbProjectConceptMatrix(c,kb):null;
    const matrixBlock=conceptMat?`\n\n### 🧭 Sibling Exemplar P-LATE Matrix — ${cName} (${conceptMat.rows.length} exemplars)\n\n| Exemplar | P — Concept Bridge | L — Hallmark Cue | A — Gold-Standard / Tie-Breaker | T — 1st Bedside / Key Rx | E — Slope / Red-Flag Trend |\n|---|---|---|---|---|---|\n`+conceptMat.rows.map(r=>`| **${escPipe(r.name)}** | ${escPipe(r.pathoMd)} | ${escPipe(r.lookMd)} | ${escPipe(r.analyzeMd)} | ${escPipe(r.treatMd)} | ${escPipe(r.educateMd)} |`).join('\n'):'';
    return `## ${cName}${c.entityKind?' ('+escHtml(c.entityKind)+')':''}${roleBanner}\n\n${pathoHead}\n${pathRn}${pathBridge}\n\n${lookHead}\n${lookRnBlock}${lookBridge}\n\n${analyzeHead}\n${analyzeRnBlock}${analyzeBridge}\n\n${treatHead}\n\n${indBlock}\n\n${depBlock}${unkBlock}${treatBridge}\n\n${educHead}\n\n${evalBlock}\n\n${teachBlock}${educBridge}${trapBlock}${matrixBlock}`;
  }).join('\n\n---\n\n');
}
const KB_TRAP_ROLE_BADGE={
  'twin-cue':'Twin Tie-Breaker',
  'twin-rx-opposite':'Twin Rx Opposite',
  'trend-slope':'Trend Slope',
  'pseudo-improvement':'Pseudo-Improvement',
  'therapy-overshoot':'Therapy Overshoot',
  'bedside-first':'Bedside First',
  'ordered-escalation':'Ordered Escalation',
  'hold-triangle':'Hold Triangle',
  'dynamic-monitor':'Dynamic Monitor',
  'never-click':'Never-Click Trap'
};
// v19.2 (Decision 3): deterministically assemble a cited 5-part Exam Trap Block + 2-column Twin Contrast Strip from KB
// facts with zero extra LLM calls. Returns null by default when no trap metadata exists on the condition, or renders a
// [not stated in source] study worksheet when opts.showEmptyTrapWorksheet is true.
function kbProjectExamTraps(c,kb,opts){
  if(!c||typeof c!=='object'||c.entryRole==='concept'||c.entityKind)return null;
  const o=opts&&typeof opts==='object'?opts:{};
  const allGroups=Array.isArray(o.allConditions)?o.allConditions:(Array.isArray(c._kbGroups)?c._kbGroups:(kb&&Array.isArray(kb.conditions)?kb.conditions:[]));
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // v21.6: memoize per-entry fact blobs, partner sets, and word-boundary RegExp instances via WeakMap so rendering
  // Study View across 60 conditions × 50 entities avoids O(C^2 + C*E) string joins and ~36,000 RegExp compilations.
  const entryCache=kbProjectExamTraps._entryCache||(kbProjectExamTraps._entryCache=new WeakMap());
  const groupCache=kbProjectExamTraps._groupCache||(kbProjectExamTraps._groupCache=new WeakMap());
  const getEntryMeta=g=>{
    const rawFacts=Array.isArray(g.facts)?g.facts:null;
    const rawLen=rawFacts?rawFacts.length:0;
    let m=entryCache.get(g);
    if(m&&m.rawFacts===rawFacts&&m.rawLen===rawLen)return m;
    const cleanName=String(g.name||'').replace(/\s+/g,' ').trim();
    const labels=[cleanName,...(Array.isArray(g.aliases)?g.aliases:[])].map(x=>String(x||'').replace(/\s+/g,' ').trim()).filter(Boolean);
    const labelNorms=labels.map(norm).filter(Boolean);
    const keys=new Set(labelNorms);
    const validFacts=(rawFacts||[]).filter(f=>f&&typeof f==='object'&&String(f.text||'').trim());
    const wanted=new Set([
      ...(Array.isArray(g.contrastPartners)?g.contrastPartners:[]),
      ...validFacts.map(f=>f.contrastWith).filter(Boolean)
    ].map(norm).filter(Boolean));
    const anchors=new Set(validFacts.flatMap(f=>Array.isArray(f.pointAnchors)?f.pointAnchors.filter(a=>/^P\d+$/.test(a)):[]));
    const multiAnchors=validFacts.filter(f=>Array.isArray(f.pointAnchors)&&f.pointAnchors.length>1).flatMap(f=>f.pointAnchors);
    // v21.10 (Phase 3): match 2-3 char all-caps acronyms (ALL, AGE, HIT) case-sensitively against raw case-preserved fact text.
    const res3=labels.filter(l=>l.length>=3||/^[A-Z0-9]{2,3}$/.test(l)).map(l=>/^[A-Z0-9]{2,3}$/.test(l)?new RegExp('(^|[^A-Za-z0-9])'+escRe(l)+'($|[^A-Za-z0-9])'):new RegExp('(^|[^a-z0-9])'+escRe(l.toLowerCase())+'s?($|[^a-z0-9])','i'));
    const nameRe4=cleanName.length>=4?new RegExp('(^|[^a-z0-9])'+escRe(cleanName.toLowerCase())+'s?($|[^a-z0-9])','i'):null;
    const blob=validFacts.map(f=>String(f.text||'')).join(' | ');
    m={rawFacts,rawLen,cleanName,labels,labelNorms,keys,validFacts,wanted,anchors,multiAnchors,res3,nameRe4,blob};
    entryCache.set(g,m);
    return m;
  };
  let grp=groupCache.get(allGroups);
  if(!grp||grp.len!==allGroups.length){
    grp={
      len:allGroups.length,
      realConds:allGroups.filter(x=>x&&typeof x==='object'&&!x.entityKind&&x.entryRole!=='concept'),
      entityGroups:allGroups.filter(x=>x&&typeof x==='object'&&x.entityKind)
    };
    groupCache.set(allGroups,grp);
  }
  const {realConds,entityGroups}=grp;
  const ownMeta=getEntryMeta(c);
  const ownName=ownMeta.cleanName,ownKeys=ownMeta.keys,ownFacts=ownMeta.validFacts,explicitWanted=ownMeta.wanted,ownAnchors=ownMeta.anchors;
  const explicitPartners=[],siblingPartners=[];
  const cConceptNorm=c.concept?norm(c.concept):'';
  for(const other of realConds){
    if(other===c)continue;
    const om=getEntryMeta(other);
    if(om.labelNorms.some(k=>ownKeys.has(k)))continue;
    if(om.labelNorms.some(k=>explicitWanted.has(k))||ownMeta.labelNorms.some(k=>om.wanted.has(k))){explicitPartners.push(other);continue;}
    const sameConcept=Boolean(cConceptNorm&&other.concept&&cConceptNorm===norm(other.concept));
    const sharedAnchor=ownAnchors.size>0&&om.multiAnchors.some(a=>ownAnchors.has(a));
    if(sameConcept||sharedAnchor)siblingPartners.push(other);
  }
  const partners=[...explicitPartners,...siblingPartners];
  const ownBlob=ownMeta.blob;
  const linkedEntityFacts=[];
  for(const eg of entityGroups){
    const em=getEntryMeta(eg);
    if(!em.validFacts.length)continue;
    const condNamedInEntity=ownMeta.res3.some(re=>re.test(em.blob));
    const entityNamedInCond=em.nameRe4!==null&&em.nameRe4.test(ownBlob);
    if(condNamedInEntity||entityNamedInCond){
      for(const ef of em.validFacts)if(ef.trapRole||ef.factType==='contraindication')linkedEntityFacts.push(ef);
    }
  }
  const hasExplicitTrap=Boolean(
    (Array.isArray(c.contrastPartners)&&c.contrastPartners.length)||
    ownFacts.some(f=>f.trapRole||f.contrastWith)||
    explicitPartners.some(p=>(p.facts||[]).some(f=>f&&(f.trapRole==='twin-cue'||f.trapRole==='twin-rx-opposite')))||
    linkedEntityFacts.some(f=>f.trapRole)
  );
  if(!hasExplicitTrap&&!o.showEmptyTrapWorksheet)return null;
  const cleanTxt=f=>String(f.text||'').replace(/\s+/g,' ').trim();
  const citeMd=(f,pfx='')=>{const src=[kbSourceText(f),kbProvenanceText(f)].filter(Boolean).join(' · ');const meta=[f.id,src].filter(Boolean).join('; ');return (pfx?pfx+' ':'')+cleanTxt(f)+(meta?' *(['+meta+'])*':'');};
  const plainItem=(f,pfx='')=>(pfx?pfx+' ':'')+cleanTxt(f);
  const rankTrap=(a,b)=>(b.trapRole?2:0)-(a.trapRole?2:0)||(b.conceptScope==='differentiator'?1:0)-(a.conceptScope==='differentiator'?1:0)||(Number(a.tier)||2)-(Number(b.tier)||2);
  const dedup=items=>{const seen=new Set(),out=[];for(const it of items){if(!it||!it.f)continue;const k=it.f.id||cleanTxt(it.f);if(seen.has(k))continue;seen.add(k);out.push(it);}return out;};
  const buildSimpleRow=(key,label,items)=>{
    const clean=dedup(items);
    if(!clean.length)return{key,label,text:'[not stated in source]',mdText:'[not stated in source]',factIds:[],empty:true};
    return{
      key,label,
      text:clean.map(x=>plainItem(x.f,x.pfx)).join('; '),
      mdText:clean.map(x=>citeMd(x.f,x.pfx)).join('; '),
      factIds:clean.map(x=>x.f.id).filter(Boolean),
      empty:false
    };
  };
  // 1. Twin Tie-Breaker
  const twinItems=[...ownFacts].filter(f=>f.trapRole==='twin-cue'||f.trapRole==='twin-rx-opposite'||f.contrastWith).sort(rankTrap).slice(0,3).map(f=>({
    f,pfx:f.contrastWith&&!cleanTxt(f).toLowerCase().includes(String(f.contrastWith).toLowerCase())?'[vs. '+f.contrastWith+']':''
  }));
  if(partners[0]){
    const pName=String(partners[0].name||'').trim();
    const alreadyNamesPartner=twinItems.some(x=>cleanTxt(x.f).toLowerCase().includes(pName.toLowerCase())||x.pfx.toLowerCase().includes(pName.toLowerCase()));
    const pFacts=(Array.isArray(partners[0].facts)?partners[0].facts:[]).filter(f=>f&&typeof f==='object'&&String(f.text||'').trim());
    const pTwin=pFacts.filter(f=>f.trapRole==='twin-cue'||f.trapRole==='twin-rx-opposite').sort(rankTrap).slice(0,alreadyNamesPartner?1:2);
    for(const pf of pTwin)if(twinItems.length<4)twinItems.push({f:pf,pfx:'[vs. '+pName+']'});
    if(!twinItems.length){
      const ownDiff=ownFacts.filter(f=>f.conceptScope==='differentiator').sort(rankTrap)[0];
      const sibDiff=pFacts.filter(f=>f.conceptScope==='differentiator').sort(rankTrap)[0];
      if(ownDiff)twinItems.push({f:ownDiff,pfx:''});
      if(sibDiff)twinItems.push({f:sibDiff,pfx:'[vs. '+pName+']'});
    }
  }
  const rowTwin=buildSimpleRow('twinTieBreaker','Twin Tie-Breaker',twinItems);
  // 2. Slope Red Flag
  const slopeItems=[...ownFacts].filter(f=>f.trapRole==='trend-slope'||f.trapRole==='pseudo-improvement'||f.trapRole==='therapy-overshoot').sort(rankTrap).slice(0,3).map(f=>({
    f,pfx:f.trapRole==='pseudo-improvement'&&!/pseudo-improvement|silent/i.test(cleanTxt(f))?'[Pseudo-improvement]':f.trapRole==='therapy-overshoot'&&!/overshoot|overcorrect/i.test(cleanTxt(f))?'[Therapy overshoot]':''
  }));
  const rowSlope=buildSimpleRow('slopeRedFlag','Slope Red Flag',slopeItems);
  // 3. Action Split (Bedside First vs Ordered Escalation + Sequence)
  let bedFacts=[...ownFacts].filter(f=>f.trapRole==='bedside-first').sort(rankTrap);
  if(!bedFacts.length)bedFacts=[...ownFacts].filter(f=>f.latteBucket==='Treat'&&f.subtype==='independent').sort(rankTrap);
  bedFacts=bedFacts.slice(0,2);
  let ordFacts=[...ownFacts].filter(f=>f.trapRole==='ordered-escalation').sort(rankTrap);
  if(!ordFacts.length)ordFacts=[...ownFacts].filter(f=>f.latteBucket==='Treat'&&f.subtype==='dependent').sort(rankTrap);
  ordFacts=ordFacts.slice(0,2);
  const actionIds=[...new Set([...bedFacts,...ordFacts].map(f=>f.id).filter(Boolean))];
  const rowAction=(bedFacts.length||ordFacts.length)?{
    key:'actionSplit',label:'Action Split',
    text:'Bedside first: '+(bedFacts.length?bedFacts.map(cleanTxt).join('; '):'[not stated in source]')+' | Ordered escalation: '+(ordFacts.length?ordFacts.map(cleanTxt).join('; '):'[not stated in source]'),
    mdText:'*Bedside first:* '+(bedFacts.length?bedFacts.map(f=>citeMd(f)).join('; '):'[not stated in source]')+' · *Ordered escalation:* '+(ordFacts.length?ordFacts.map(f=>citeMd(f)).join('; '):'[not stated in source]'),
    factIds:actionIds,empty:false
  }:{key:'actionSplit',label:'Action Split',text:'[not stated in source]',mdText:'[not stated in source]',factIds:[],empty:true};
  // 4. Hold & Monitor
  const holdItems=dedup([...ownFacts.filter(f=>f.trapRole==='hold-triangle').sort(rankTrap).map(f=>({f,pfx:''})),...linkedEntityFacts.filter(f=>f.trapRole==='hold-triangle').sort(rankTrap).map(f=>({f,pfx:''}))]).slice(0,2);
  const monItems=dedup([...ownFacts.filter(f=>f.trapRole==='dynamic-monitor').sort(rankTrap).map(f=>({f,pfx:''})),...linkedEntityFacts.filter(f=>f.trapRole==='dynamic-monitor').sort(rankTrap).map(f=>({f,pfx:''}))]).slice(0,2);
  const hmIds=[...new Set([...holdItems,...monItems].map(x=>x.f.id).filter(Boolean))];
  const rowHoldMon=(holdItems.length||monItems.length)?{
    key:'holdAndMonitor',label:'Hold & Monitor',
    text:'Hold: '+(holdItems.length?holdItems.map(x=>plainItem(x.f,x.pfx)).join('; '):'[not stated in source]')+' | Monitor: '+(monItems.length?monItems.map(x=>plainItem(x.f,x.pfx)).join('; '):'[not stated in source]'),
    mdText:'*Hold:* '+(holdItems.length?holdItems.map(x=>citeMd(x.f,x.pfx)).join('; '):'[not stated in source]')+' · *Monitor:* '+(monItems.length?monItems.map(x=>citeMd(x.f,x.pfx)).join('; '):'[not stated in source]'),
    factIds:hmIds,empty:false
  }:{key:'holdAndMonitor',label:'Hold & Monitor',text:'[not stated in source]',mdText:'[not stated in source]',factIds:[],empty:true};
  // 5. Never-Click Trap
  let ncItems=dedup([...ownFacts.filter(f=>f.trapRole==='never-click').sort(rankTrap).map(f=>({f,pfx:''})),...linkedEntityFacts.filter(f=>f.trapRole==='never-click').sort(rankTrap).map(f=>({f,pfx:''}))]);
  if(!ncItems.length)ncItems=dedup([...ownFacts,...linkedEntityFacts].filter(f=>f&&f.factType==='contraindication').sort(rankTrap).map(f=>({f,pfx:''}))).slice(0,2);
  else ncItems=ncItems.slice(0,3);
  const rowNever=buildSimpleRow('neverClickTrap','Never-Click Trap',ncItems);
  // Optional 2-Column Twin-Diagnosis Contrast Strip when a paired condition exists in the KB
  let contrastStrip=null;
  if(partners[0]){
    const p=partners[0],pFacts=(Array.isArray(p.facts)?p.facts:[]).filter(f=>f&&typeof f==='object'&&String(f.text||'').trim());
    const pickCues=fs=>{const tc=fs.filter(f=>f.trapRole==='twin-cue').sort(rankTrap);return tc.length?tc.slice(0,2):fs.filter(f=>f.conceptScope==='differentiator'&&f.latteBucket!=='Treat').sort(rankTrap).slice(0,1);};
    const pickRxs=fs=>{const tr=fs.filter(f=>f.trapRole==='twin-rx-opposite').sort(rankTrap);return tr.length?tr.slice(0,2):fs.filter(f=>f.latteBucket==='Treat'&&(f.trapRole==='bedside-first'||f.trapRole==='ordered-escalation'||f.conceptScope==='differentiator')).sort(rankTrap).slice(0,1);};
    const sCues=pickCues(ownFacts),pCues=pickCues(pFacts),sRxs=pickRxs(ownFacts),pRxs=pickRxs(pFacts);
    if(sCues.length||pCues.length||sRxs.length||pRxs.length||o.showEmptyTrapWorksheet){
      contrastStrip={
        selfName:ownName,
        partnerName:String(p.name||'').replace(/\s+/g,' ').trim(),
        selfCue:sCues.length?sCues.map(cleanTxt).join('; '):'[not stated in source]',
        partnerCue:pCues.length?pCues.map(cleanTxt).join('; '):'[not stated in source]',
        selfRx:sRxs.length?sRxs.map(cleanTxt).join('; '):'[not stated in source]',
        partnerRx:pRxs.length?pRxs.map(cleanTxt).join('; '):'[not stated in source]',
        selfCueMd:sCues.length?sCues.map(f=>citeMd(f)).join('; '):'[not stated in source]',
        partnerCueMd:pCues.length?pCues.map(f=>citeMd(f)).join('; '):'[not stated in source]',
        selfRxMd:sRxs.length?sRxs.map(f=>citeMd(f)).join('; '):'[not stated in source]',
        partnerRxMd:pRxs.length?pRxs.map(f=>citeMd(f)).join('; '):'[not stated in source]',
        factIds:[...new Set([...sCues,...pCues,...sRxs,...pRxs].map(f=>f.id).filter(Boolean))]
      };
    }
  }
  const rows=[rowTwin,rowSlope,rowAction,rowHoldMon,rowNever];
  const allFactIds=[...new Set([...(contrastStrip?contrastStrip.factIds:[]),...rows.flatMap(r=>r.factIds)])];
  return{
    header:(c.concept?String(c.concept).trim()+' Exemplar: ':'Exemplar: ')+ownName,
    hasExplicitTrap,
    partnerNames:partners.map(p=>p.name).filter(Boolean),
    contrastStrip,
    rows,
    factIds:allFactIds
  };
}
function kbFormatExamTrapText(proj){
  if(!proj)return '';
  const lines=['**'+proj.header+'**',''];
  if(proj.contrastStrip){
    lines.push('| Dimension | '+proj.contrastStrip.selfName+' | '+proj.contrastStrip.partnerName+' |');
    lines.push('|---|---|---|');
    lines.push('| **Tie-Breaker Cues** | '+proj.contrastStrip.selfCue.replace(/\|/g,'·')+' | '+proj.contrastStrip.partnerCue.replace(/\|/g,'·')+' |');
    lines.push('| **Treatment Opposite** | '+proj.contrastStrip.selfRx.replace(/\|/g,'·')+' | '+proj.contrastStrip.partnerRx.replace(/\|/g,'·')+' |');
    lines.push('');
  }
  for(const r of proj.rows||[])lines.push('* **'+r.label+':** '+r.text);
  return lines.join('\n');
}
// v21.1: deterministically assemble a cited side-by-side P/L/A/T/E comparison matrix across all sibling exemplars of an
// overarching Concept Overview (requires >= 2 sibling exemplars so single-exemplar overviews stay concise). Reads RN Core
// facts (clinicalLayer !== 'bridge') via kbBucketFacts so legacy v15-v20 LATTE KBs populate all 5 columns automatically.
function kbProjectConceptMatrix(c,kb){
  if(!c||typeof c!=='object'||c.entryRole!=='concept'||c.entityKind)return null;
  // v21.1: honor explicit multi-entry kb.conditions (filtered/subset renders) while falling back to c._kbGroups for single-selection Study View ({...kb,conditions:[sel]}).
  const explicitConds=kb&&Array.isArray(kb.conditions)?kb.conditions:null;
  const allGroups=(explicitConds&&(explicitConds.length>1||explicitConds[0]!==c))?explicitConds:(Array.isArray(c._kbGroups)?c._kbGroups:(explicitConds||[]));
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const cleanTxt=f=>String(f&&f.text||'').replace(/\s+/g,' ').trim();
  const cKey=norm(c.name),aliasKeys=new Set([cKey,...(Array.isArray(c.aliases)?c.aliases:[]).map(norm)].filter(Boolean));
  if(!cKey)return null;
  const siblings=allGroups.filter(x=>x&&typeof x==='object'&&!x.entityKind&&x.entryRole!=='concept'&&aliasKeys.has(norm(x.concept)));
  if(siblings.length<2)return null;
  const rnOk=f=>f&&typeof f==='object'&&f.clinicalLayer!=='bridge'&&cleanTxt(f).length>0;
  const baseRank=(a,b)=>(b.conceptScope==='differentiator'?4:0)-(a.conceptScope==='differentiator'?4:0)||(b.trapRole?2:0)-(a.trapRole?2:0)||(b.safetyCritical?1:0)-(a.safetyCritical?1:0)||(Number(a.tier)||2)-(Number(b.tier)||2);
  const pickBest=(arr,boostFn)=>{
    if(!arr.length)return null;
    return [...arr].sort((a,b)=>(boostFn?boostFn(b)-boostFn(a):0)||baseRank(a,b))[0]||null;
  };
  const cellMd=f=>{
    if(!f)return '[not stated in source]';
    const src=[kbSourceText(f),kbProvenanceText(f)].filter(Boolean).join(' · ');
    const meta=[f.id,src].filter(Boolean).join('; ');
    return cleanTxt(f)+(meta?' *(['+meta+'])*':'');
  };
  const cellPlain=f=>f?cleanTxt(f)+(f.id?' ['+f.id+']':''):'[not stated in source]';
  const rows=siblings.map(ex=>{
    const ownRn=(Array.isArray(ex.facts)?ex.facts:[]).filter(rnOk);
    const pFact=pickBest(kbBucketFacts(ex,'Patho').filter(rnOk),()=>0);
    const lFact=pickBest(kbBucketFacts(ex,'Look').filter(rnOk),f=>(f.trapRole==='twin-cue'?3:0)+(f.conceptScope==='differentiator'?2:0)+(f.subtype==='late'?1:0));
    const aFact=pickBest(kbBucketFacts(ex,'Analyze').filter(rnOk),f=>(f.plateSlot==='gold-standard'||f.plateSlot==='diff-tiebreaker'?3:0)+(f.trapRole==='twin-cue'?2:0)+(f.conceptScope==='differentiator'?1:0));
    const tFact=pickBest(kbBucketFacts(ex,'Treat').filter(rnOk),f=>(f.trapRole==='bedside-first'||f.trapRole==='twin-rx-opposite'||f.trapRole==='hold-triangle'||f.trapRole==='ordered-escalation'?3:0)+(f.conceptScope==='differentiator'?2:0)+(f.subtype==='independent'?1:0));
    const slopePool=[...ownRn.filter(f=>f.trapRole==='trend-slope'||f.trapRole==='pseudo-improvement'||f.trapRole==='therapy-overshoot'),...kbBucketFacts(ex,'Educate').filter(rnOk)];
    const seenE=new Set(),dedupE=slopePool.filter(f=>{const k=f.id||cleanTxt(f);if(seenE.has(k))return false;seenE.add(k);return true;});
    const eFact=pickBest(dedupE,f=>(f.trapRole==='trend-slope'||f.trapRole==='pseudo-improvement'||f.trapRole==='therapy-overshoot'?4:0)+(f.subtype==='evaluate'||f.plateSlot==='evaluate'?2:0));
    return{
      id:ex.id||'',
      name:String(ex.name||'').replace(/\s+/g,' ').trim(),
      patho:cellPlain(pFact),pathoMd:cellMd(pFact),
      look:cellPlain(lFact),lookMd:cellMd(lFact),
      analyze:cellPlain(aFact),analyzeMd:cellMd(aFact),
      treat:cellPlain(tFact),treatMd:cellMd(tFact),
      educate:cellPlain(eFact),educateMd:cellMd(eFact),
      factIds:[pFact,lFact,aFact,tFact,eFact].filter(Boolean).map(f=>f.id).filter(Boolean)
    };
  });
  return{conceptName:String(c.name||'').replace(/\s+/g,' ').trim(),rows};
}
function kbFormatConceptMatrixText(mat){
  if(!mat||!Array.isArray(mat.rows)||!mat.rows.length)return '';
  const esc=s=>String(s||'').replace(/\|/g,'·').replace(/\r?\n/g,' ');
  const lines=[
    '### Sibling Exemplar P-LATE Matrix — '+mat.conceptName+' ('+mat.rows.length+' exemplars)',
    '',
    '| Exemplar | P — Concept Bridge | L — Hallmark Cue | A — Gold-Standard / Tie-Breaker | T — 1st Bedside / Key Rx | E — Slope / Red-Flag Trend |',
    '|---|---|---|---|---|---|'
  ];
  for(const r of mat.rows)lines.push('| **'+esc(r.name)+'** | '+esc(r.patho)+' | '+esc(r.look)+' | '+esc(r.analyze)+' | '+esc(r.treat)+' | '+esc(r.educate)+' |');
  return lines.join('\n');
}
// v19.2: warn-only Step 6 Exam Trap Readiness audit (returns null when no trap metadata exists on the KB).
function auditKbExamTraps(kbOrView){
  const src=kbOrView&&typeof kbOrView==='object'?kbOrView:{};
  const allGroups=Array.isArray(src.conditions)?src.conditions:[];
  const realConds=allGroups.filter(c=>c&&!c.entityKind&&c.entryRole!=='concept');
  const hasMeta=Boolean(src.metadata&&src.metadata.examTraps);
  const trapFactCount=allGroups.reduce((n,c)=>n+((c&&c.facts)||[]).filter(f=>f&&f.trapRole).length,0);
  const hasPartnerMeta=allGroups.some(c=>c&&((Array.isArray(c.contrastPartners)&&c.contrastPartners.length)||(c.facts||[]).some(f=>f&&f.contrastWith)));
  if(!hasMeta&&!trapFactCount&&!hasPartnerMeta)return null;
  const coveredConditions=[],unpairedConditions=[],missingSlopeConditions=[],missingHoldMonitorConditions=[],missingNeverClickConditions=[];
  for(const c of realConds){
    const proj=kbProjectExamTraps(c,src,{allConditions:allGroups,showEmptyTrapWorksheet:true});
    if(!proj)continue;
    if(proj.hasExplicitTrap)coveredConditions.push(c.name);
    const byKey=Object.fromEntries(proj.rows.map(r=>[r.key,r]));
    if(realConds.length>=2&&byKey.twinTieBreaker.empty)unpairedConditions.push(c.name);
    if(byKey.slopeRedFlag.empty)missingSlopeConditions.push(c.name);
    if(byKey.holdAndMonitor.empty)missingHoldMonitorConditions.push(c.name);
    if(byKey.neverClickTrap.empty)missingNeverClickConditions.push(c.name);
  }
  const gapCount=unpairedConditions.length+missingSlopeConditions.length+missingHoldMonitorConditions.length+missingNeverClickConditions.length;
  return{
    conditionCount:realConds.length,
    coveredConditionCount:coveredConditions.length,
    trapFactCount,
    unpairedConditions,
    missingSlopeConditions,
    missingHoldMonitorConditions,
    missingNeverClickConditions,
    gapCount
  };
}
function kbForNCLEX(kb,{tiers=[1,2,3],buckets=null,conditionQuery='',scope=null,includeBridge=false,excludeFactIds=null}={}){
  const rows=[];
  // v19.2: support multi-select Giddens Concept + Condition union scopes while preserving plain conditionQuery behavior.
  // v21.0: RN-Exam Firewall — exclude clinicalLayer:'bridge' facts unless includeBridge:true is requested.
  // v22.4: optional excludeFactIds skips previously tested facts in non-allocation legacy mode as well (cross-realm Set/Array safe).
  const _exItems=excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function'?[...excludeFactIds]:[];
  const ex=_exItems.length?new Set(_exItems.map(x=>String(x||'').toLowerCase())):null;
  const list=kbScopeHasSelection(scope)?kbResolveScopeGroups(kb,scope):kbResolveScopeGroups(kb,{query:conditionQuery});
  for(const c of list){
    for(const f of c.facts||[]){
      if(!tiers.includes(Number(f.tier)))continue;
      if(!includeBridge&&f.clinicalLayer==='bridge')continue;
      if(buckets&&buckets.length&&!buckets.includes(f.latteBucket))continue;
      if(ex&&(ex.has(f.id)||ex.has(String(f.id||'').toLowerCase())))continue;
      rows.push(ngFactRow(f,c.name,c));
    }
  }
  return rows.join('\n');
}
// v19.2: deterministic multi-select Giddens Concept + Condition scope resolver shared by NCLEX Generator and Case Studies.
// Supports (1) single condition, (2) single Giddens concept (Concept Overview only when mixConceptExemplars=false, or
// Concept Overview + all exemplars/linked entities when mixConceptExemplars=true), (3) custom subsets of conditions under a
// concept, and (4) any simultaneous union of Giddens Concepts + Conditions, falling back to `query` when neither is set.
function kbScopeHasSelection(scope){
  if(!scope||typeof scope!=='object')return false;
  return (Array.isArray(scope.concepts)&&scope.concepts.some(x=>String(x||'').trim()))||(Array.isArray(scope.conditionIds)&&scope.conditionIds.some(x=>String(x||'').trim()));
}
function kbResolveScopeGroups(kb,scope={}){
  const list=(kb&&kb.conditions)||[];
  const cNorm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const concepts=(Array.isArray(scope&&scope.concepts)?scope.concepts:[]).map(cNorm).filter(Boolean);
  const rawIds=(Array.isArray(scope&&scope.conditionIds)?scope.conditionIds:[]).map(x=>String(x||'').trim()).filter(Boolean);
  const mix=scope&&typeof scope.mixConceptExemplars==='boolean'?scope.mixConceptExemplars:true;
  const rel=!!(scope&&scope.includeRelated);
  const q=cNorm(scope&&scope.query||'');
  if(!concepts.length&&!rawIds.length){
    if(!q)return list.slice();
    return list.filter(c=>c&&(cNorm(c.name).includes(q)||cNorm(c.concept).includes(q)||(c.relatedConcepts||[]).some(rc=>cNorm(rc).includes(q))||(c.aliases||[]).some(a=>cNorm(a).includes(q))));
  }
  const cSet=new Set(concepts),idSet=new Set(rawIds),idNormSet=new Set(rawIds.map(cNorm));
  return list.filter(c=>{
    if(!c)return false;
    if((c.id&&idSet.has(String(c.id)))||(!c.id&&idNormSet.has(cNorm(c.name))))return true;
    if(!cSet.size)return false;
    const isOverview=c.entryRole==='concept'||(!c.concept&&!c.entityKind);
    if(isOverview&&(cSet.has(cNorm(c.name))||(c.aliases||[]).some(a=>cSet.has(cNorm(a)))))return true;
    if(mix&&c.concept&&cSet.has(cNorm(c.concept)))return true;
    if(rel&&(c.relatedConcepts||[]).some(rc=>cSet.has(cNorm(rc))))return true;
    return false;
  });
}
function kbDescribeScopeSelection(resolved,scope={}){
  const entries=(resolved||[]).filter(Boolean);
  if(!entries.length)return{label:'',isMixed:false,allowedNames:[],entryNames:[]};
  const concepts=(Array.isArray(scope&&scope.concepts)?scope.concepts:[]).map(s=>String(s||'').trim()).filter(Boolean);
  const mix=scope&&typeof scope.mixConceptExemplars==='boolean'?scope.mixConceptExemplars:true;
  const entryNames=[...new Set(entries.map(c=>String(c.name||'').trim()).filter(Boolean))];
  const allowedNames=[...new Set([...concepts,...entryNames,...entries.map(c=>String(c.concept||'').trim()).filter(Boolean)])];
  if(entries.length===1&&!concepts.length)return{label:entries[0].name||'—',isMixed:false,allowedNames,entryNames};
  if(entries.length===1&&concepts.length===1&&!mix)return{label:entries[0].name||'—',isMixed:false,allowedNames,entryNames};
  const cNorm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const cSet=new Set(concepts.map(cNorm));
  if(concepts.length){
    const exemplars=entries.filter(c=>c.entryRole!=='concept'&&c.concept&&cSet.has(cNorm(c.concept))).map(c=>c.name);
    const extras=entries.filter(c=>!(c.entryRole==='concept'&&cSet.has(cNorm(c.name)))&&!(c.concept&&cSet.has(cNorm(c.concept)))).map(c=>c.name);
    const head=concepts.join(' + ')+(mix&&exemplars.length?' ('+exemplars.slice(0,4).join(', ')+(exemplars.length>4?', +'+String(exemplars.length-4)+' more':'')+')':!mix?' (Concept Overview)':'');
    return{label:extras.length?head+' + '+extras.slice(0,3).join(' + ')+(extras.length>3?' (+'+(extras.length-3)+' more)':''):head,isMixed:entries.length>1,allowedNames,entryNames};
  }
  const label=entryNames.length<=3?entryNames.join(' + '):entryNames.slice(0,3).join(' + ')+' (+'+(entryNames.length-3)+' more)';
  return{label,isMixed:entries.length>1,allowedNames,entryNames};
}
function kbCollectScopeCatalog(conditions){
  const list=Array.isArray(conditions)?conditions:[],cNorm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const conceptMap=new Map();
  let hasRelated=false;
  for(const c of list){
    if(!c)continue;
    if(Array.isArray(c.relatedConcepts)&&c.relatedConcepts.length)hasRelated=true;
    const rawC=c.entryRole==='concept'?c.name:c.concept;
    if(rawC){
      const k=cNorm(rawC);
      if(k){
        if(!conceptMap.has(k))conceptMap.set(k,{name:String(rawC).trim(),key:k,hasOverview:false,exemplarCount:0,entityCount:0});
        const rec=conceptMap.get(k);
        if(c.entryRole==='concept'){rec.name=String(c.name||rawC).trim();rec.hasOverview=true;}
        else if(c.entityKind)rec.entityCount++;
        else rec.exemplarCount++;
      }
    }
  }
  const concepts=[...conceptMap.values()];
  const groups=[],byConcept=new Map(),plainConds=[],standaloneEntities=[];
  for(const rec of concepts)byConcept.set(rec.key,{heading:'◆ '+rec.name,concept:rec.name,items:[]});
  for(const c of list){
    if(!c)continue;
    const ck=c.entryRole==='concept'?cNorm(c.name):cNorm(c.concept);
    if(ck&&byConcept.has(ck))byConcept.get(ck).items.push(c);
    else if(c.entityKind)standaloneEntities.push(c);
    else plainConds.push(c);
  }
  for(const g of byConcept.values())if(g.items.length)groups.push(g);
  if(plainConds.length)groups.push({heading:concepts.length?'Other Conditions':'Conditions',concept:'',items:plainConds});
  if(standaloneEntities.length)groups.push({heading:'Medications · Diagnostics · Scoring Tools',concept:'',items:standaloneEntities});
  return{concepts,hasRelated,groups};
}
// v25.1: deterministic zero-LLM Concept Bridge synthesis from exemplar relatedConcepts[] and explicit kb.conceptBridges[] overrides.
function kbDeriveConceptBridges(kb){
  if(!kb||typeof kb!=='object')return[];
  const conds=Array.isArray(kb.conditions)?kb.conditions:[];
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const snake=s=>kbSlug(s).replace(/-/g,'_')||'concept';
  const slug=s=>kbSlug(s)||'item';
  // Index directed concept edges across exemplars & concept overviews to detect bidirectional bridges deterministically.
  const directedEdges=new Set();
  for(const c of conds){
    if(!c||c.entityKind)continue;
    const srcC=c.entryRole==='concept'?String(c.name||'').trim():String(c.concept||'').trim();
    if(!srcC)continue;
    const srcK=norm(srcC);
    for(const rc of (Array.isArray(c.relatedConcepts)?c.relatedConcepts:[])){
      const tgt=String(rc||'').replace(/\s+/g,' ').trim();
      if(tgt&&norm(tgt)!==srcK)directedEdges.add(srcK+'->'+norm(tgt));
    }
  }
  const byId=new Map();
  const bucketRank={Patho:0,Look:1,Analyze:2,Treat:3,Educate:4};
  const slopeRoles=new Set(['trend-slope','pseudo-improvement','therapy-overshoot']);
  const tokensOf=s=>norm(s).split(/[^a-z0-9]+/).filter(w=>w.length>=4);

  for(const c of conds){
    if(!c||c.entityKind||c.entryRole==='concept')continue;
    const srcConcept=String(c.concept||'').replace(/\s+/g,' ').trim();
    const rels=Array.isArray(c.relatedConcepts)?c.relatedConcepts:[];
    if(!srcConcept||!rels.length)continue;
    const srcK=norm(srcConcept);
    // RN-Exam Firewall: strictly exclude clinicalLayer==='bridge' (AGACNP graduate notes) from RN Concept Bridges.
    const rnFacts=(Array.isArray(c.facts)?c.facts:[]).filter(f=>f&&f.text&&f.clinicalLayer!=='bridge');
    const slopeFactIds=rnFacts.filter(f=>f.id&&slopeRoles.has(f.trapRole)).map(f=>f.id);
    const exName=String(c.name||'').replace(/\s+/g,' ').trim();
    const exSlug=slug(exName||c.id||'exemplar');
    const exSnake=exSlug.replace(/-/g,'_');

    for(const rawTarget of rels){
      const tgtConcept=String(rawTarget||'').replace(/\s+/g,' ').trim();
      if(!tgtConcept||norm(tgtConcept)===srcK)continue;
      const tgtK=norm(tgtConcept);
      const bridgeId='bridge.'+snake(srcConcept)+'_to_'+snake(tgtConcept)+'.'+exSnake;
      if(byId.has(bridgeId))continue;
      const tgtTokens=tokensOf(tgtConcept);
      const mentionsTarget=f=>{
        const tx=norm(f.text);
        return tx.includes(tgtK)||tx.includes('concept bridge')||tgtTokens.some(w=>tx.includes(w));
      };
      const pathoFacts=rnFacts.filter(f=>f.latteBucket==='Patho');
      const mechMention=pathoFacts.filter(mentionsTarget);
      const mechPicked=(mechMention.length?mechMention:pathoFacts.filter(f=>f.conceptScope==='differentiator'||f.conceptScope==='delta')).slice(0,3);
      const mechFallback=mechPicked.length?mechPicked:pathoFacts.slice(0,2);
      const mechanismFactIds=mechFallback.map(f=>f.id).filter(Boolean);

      // Build ordered P-LATE cascade steps (Patho -> Look -> Analyze -> Treat -> Educate)
      const cascadeCandidates=[...rnFacts].sort((a,b)=>{
        const br=(bucketRank[a.latteBucket]??9)-(bucketRank[b.latteBucket]??9);
        if(br!==0)return br;
        const mDiff=(mentionsTarget(b)?1:0)-(mentionsTarget(a)?1:0);
        if(mDiff!==0)return mDiff;
        const dDiff=(b.conceptScope==='differentiator'?2:b.trapRole?1:0)-(a.conceptScope==='differentiator'?2:a.trapRole?1:0);
        if(dDiff!==0)return dDiff;
        return (Number(a.tier)||2)-(Number(b.tier)||2);
      });
      const pickedCascade=[];
      const bucketUsed=new Set();
      for(const f of cascadeCandidates){
        if(pickedCascade.length>=6)break;
        if(!bucketUsed.has(f.latteBucket)||mentionsTarget(f)||slopeRoles.has(f.trapRole)){
          bucketUsed.add(f.latteBucket);
          pickedCascade.push({
            factId:f.id||'',
            bucket:f.latteBucket,
            text:String(f.text||'').replace(/\s+/g,' ').trim(),
            tier:Number(f.tier)||1,
            ...(f.trapRole?{trapRole:f.trapRole}:{}),
          });
        }
      }
      const directionality=directedEdges.has(tgtK+'->'+srcK)?'bidirectional':'unidirectional';
      byId.set(bridgeId,{
        bridgeId,
        sourceConcept:srcConcept,
        targetConcept:tgtConcept,
        sourceConceptKey:slug(srcConcept),
        targetConceptKey:slug(tgtConcept),
        triggerExemplarId:String(c.id||exSlug),
        triggerExemplarKey:exSlug,
        triggerExemplarName:exName,
        directionality,
        mechanismFactIds,
        cascadeFacts:pickedCascade,
        slopeRedFlagFactIds:slopeFactIds,
      });
    }
  }
  // Merge optional explicit kb.conceptBridges[] overrides deterministically.
  if(Array.isArray(kb.conceptBridges)){
    for(const eb of kb.conceptBridges){
      if(!eb||typeof eb!=='object')continue;
      const srcConcept=String(eb.sourceConcept||'').replace(/\s+/g,' ').trim();
      const tgtConcept=String(eb.targetConcept||'').replace(/\s+/g,' ').trim();
      if(!srcConcept||!tgtConcept)continue;
      const exName=String(eb.triggerExemplarName||eb.triggerExemplarId||'').trim();
      const bid=String(eb.bridgeId||('bridge.'+snake(srcConcept)+'_to_'+snake(tgtConcept)+'.'+snake(exName||'manual'))).trim();
      const prev=byId.get(bid);
      byId.set(bid,{
        bridgeId:bid,
        sourceConcept:srcConcept,
        targetConcept:tgtConcept,
        sourceConceptKey:slug(srcConcept),
        targetConceptKey:slug(tgtConcept),
        triggerExemplarId:String(eb.triggerExemplarId||(prev&&prev.triggerExemplarId)||slug(exName||'manual')),
        triggerExemplarKey:slug(eb.triggerExemplarKey||exName||(prev&&prev.triggerExemplarKey)||'manual'),
        triggerExemplarName:exName||(prev&&prev.triggerExemplarName)||'',
        directionality:eb.directionality==='bidirectional'?'bidirectional':((prev&&prev.directionality)||'unidirectional'),
        mechanismFactIds:Array.isArray(eb.mechanismFactIds)?eb.mechanismFactIds.map(x=>String(x||'').trim()).filter(Boolean):((prev&&prev.mechanismFactIds)||[]),
        // v25.1: enforce RN-Exam Firewall on explicit conceptBridges overrides so clinicalLayer:'bridge' facts never enter RN cascades.
        cascadeFacts:Array.isArray(eb.cascadeFacts)?eb.cascadeFacts.filter(f=>f&&typeof f==='object'&&f.clinicalLayer!=='bridge'&&String(f.text||'').trim()).map(f=>({factId:String(f.factId||f.id||'').trim(),bucket:String(f.bucket||f.latteBucket||'Patho').trim(),text:String(f.text||'').replace(/\s+/g,' ').trim(),tier:Number(f.tier)||1,...(f.trapRole?{trapRole:String(f.trapRole)}:{})})):((prev&&prev.cascadeFacts)||[]),
        slopeRedFlagFactIds:Array.isArray(eb.slopeRedFlagFactIds)?eb.slopeRedFlagFactIds.map(x=>String(x||'').trim()).filter(Boolean):((prev&&prev.slopeRedFlagFactIds)||[]),
      });
    }
  }
  return [...byId.values()].sort((a,b)=>a.sourceConcept.localeCompare(b.sourceConcept)||a.targetConcept.localeCompare(b.targetConcept)||a.triggerExemplarName.localeCompare(b.triggerExemplarName));
}
// v25.1: cross-quarter Concept Baseline importer — copies selected parent concept nodes (and shared facts) from a prior KB
// into targetKb, stamps inheritedFromKbKey/inheritedQuarter, and deduplicates exact (bucket, text) duplicates out of sibling exemplars.
function kbImportConceptBaselines(targetKb,sourceKb,opts={}){
  if(!targetKb||typeof targetKb!=='object'||!sourceKb||typeof sourceKb!=='object'){
    return{kb:targetKb,importedConcepts:[],addedFacts:0,dedupedExemplarFacts:0};
  }
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const wanted=Array.isArray(opts&&opts.conceptNames)&&opts.conceptNames.length
    ?new Set(opts.conceptNames.map(norm).filter(Boolean))
    :null;
  const srcConcepts=(Array.isArray(sourceKb.conditions)?sourceKb.conditions:[]).filter(c=>{
    if(!c||c.entryRole!=='concept')return false;
    if(wanted&&!wanted.has(norm(c.name)))return false;
    return true;
  });
  if(!srcConcepts.length)return{kb:targetKb,importedConcepts:[],addedFacts:0,dedupedExemplarFacts:0};

  const srcKbKey=String((opts&&opts.sourceKbKey)||(typeof genLedgerKbKey==='function'?genLedgerKbKey(sourceKb):'')).trim();
  const srcQuarter=kbNormalizeQuarter((opts&&opts.sourceQuarter)||(sourceKb.metadata&&sourceKb.metadata.quarter)||'');
  const nextConds=(Array.isArray(targetKb.conditions)?targetKb.conditions:[]).map(c=>({...c,aliases:[...(c.aliases||[])],facts:(c.facts||[]).map(f=>({...f}))}));
  // Find max existing numeric fact-N across conditions & standalone entities so existing IDs never collide or shift.
  let maxFactN=0;
  const scanFactMax=arr=>{for(const g of (arr||[]))for(const f of ((g&&g.facts)||[])){const m=String(f&&f.id||'').match(/^fact-(\d+)$/i);if(m)maxFactN=Math.max(maxFactN,Number(m[1]));}};
  scanFactMax(nextConds);scanFactMax(targetKb.medications);scanFactMax(targetKb.diagnostics);scanFactMax(targetKb.scoringTools);
  const usedIds=new Set(nextConds.map(c=>c.id).filter(Boolean));
  const factKey=f=>norm(f.latteBucket)+'|'+norm(f.text);

  const importedConcepts=[];
  let addedFacts=0,dedupedExemplarFacts=0;
  for(const sc of srcConcepts){
    const cName=String(sc.name||'').replace(/\s+/g,' ').trim();
    const cNorm=norm(cName);
    if(!cNorm)continue;
    const allSrcFacts=(Array.isArray(sc.facts)?sc.facts:[]).filter(f=>f&&String(f.text||'').trim());
    const sharedOnly=allSrcFacts.filter(f=>f.conceptScope==='shared');
    const baselineFacts=(sharedOnly.length?sharedOnly:allSrcFacts).filter(f=>f.clinicalLayer!=='bridge');
    if(!baselineFacts.length)continue;

    let targetNode=nextConds.find(c=>c.entryRole==='concept'&&norm(c.name)===cNorm);
    if(!targetNode){
      let cid=kbSlug(cName)||'concept';let k=2;
      while(usedIds.has(cid))cid=(kbSlug(cName)||'concept')+'-'+(k++);
      usedIds.add(cid);
      targetNode={
        id:cid,name:cName,aliases:[...(sc.aliases||[])],entryRole:'concept',
        ...(Array.isArray(sc.relatedConcepts)&&sc.relatedConcepts.length?{relatedConcepts:[...sc.relatedConcepts]}:{}),
        ...(srcKbKey?{inheritedFromKbKey:srcKbKey}:{}),
        ...(srcQuarter?{inheritedQuarter:srcQuarter}:{}),
        facts:[],
      };
      nextConds.push(targetNode);
    }else{
      if(srcKbKey&&!targetNode.inheritedFromKbKey)targetNode.inheritedFromKbKey=srcKbKey;
      if(srcQuarter&&!targetNode.inheritedQuarter)targetNode.inheritedQuarter=srcQuarter;
    }
    const existingKeys=new Set((targetNode.facts||[]).map(factKey));
    let nodeAdded=0;
    for(const bf of baselineFacts){
      const fk=factKey(bf);
      if(existingKeys.has(fk))continue;
      existingKeys.add(fk);
      targetNode.facts.push({
        ...bf,
        id:'fact-'+(++maxFactN),
        conceptScope:'shared',
        sources:Array.isArray(bf.sources)?bf.sources.map(s=>({...s})):[],
      });
      addedFacts++;nodeAdded++;
    }
    // Deduplicate identical baseline (bucket, text) facts out of sibling exemplars under this concept.
    const parentKeys=new Set((targetNode.facts||[]).map(factKey));
    for(const ex of nextConds){
      if(!ex||ex===targetNode||ex.entryRole==='concept'||norm(ex.concept)!==cNorm)continue;
      const before=ex.facts.length;
      ex.facts=ex.facts.filter(f=>!parentKeys.has(factKey(f)));
      dedupedExemplarFacts+=(before-ex.facts.length);
    }
    if(nodeAdded>0||!importedConcepts.includes(cName))importedConcepts.push(cName);
  }
  const existingMetaConcepts=Array.isArray(targetKb.metadata&&targetKb.metadata.concepts)?targetKb.metadata.concepts:[];
  const mergedMetaConcepts=[...new Set([...existingMetaConcepts,...importedConcepts])];
  const ordered=kbOrderByConcept(nextConds);
  const nextKb={
    ...targetKb,
    metadata:{
      ...(targetKb.metadata||{}),
      ...(mergedMetaConcepts.length?{concepts:mergedMetaConcepts}:{}),
    },
    conditions:ordered,
  };
  return{kb:nextKb,importedConcepts,addedFacts,dedupedExemplarFacts};
}

// v17.4: facts with text, across every condition; the Anki run refuses to start without any (see AnkiGenerator.run).
function kbUsableFactCount(kb){return ((kb&&kb.conditions)||[]).reduce((n,c)=>n+((c&&c.facts)||[]).filter(f=>f&&String(f.text||'').trim()).length,0);}
function kbForAnki(kb){
  // v16.6: raw names and aliases invited shortened tags; supply the same safe canonical token used by review.
  const conditionIndex=ankiConditionTagIndex({facts:(kb.conditions||[]).flatMap(c=>(c.facts||[]).map(f=>({id:f.id,condition:c.name,aliases:c.aliases})))});
  const lines=[];
  lines.push('STRUCTURED P-LATE KNOWLEDGE BASE — TREAT AS THE SOLE SOURCE MATERIAL');
  lines.push('Each FACT line is already source-grounded and assigned to one P-LATE bucket and tier.');
  lines.push('Preserve every fact ID, clinical qualifier, numeric value, source pointer, P-LATE bucket, and tier.');
  lines.push('Do not reclassify a fact into another P-LATE bucket or lower its tier. Convert facts into Anki notes using the unchanged Anki instructions.');
  for(const c of kb.conditions||[]){
    lines.push('');
    lines.push('=== CONDITION: '+c.name+' ===');
    const entry=conditionIndex.conditions.get(c.name),key=entry&&ankiConditionTagKey(entry.slug);
    const canonical=conditionIndex.valid&&entry?.valid&&entry.slug&&(conditionIndex.owners.get(key)||new Set()).size===1?entry.slug:'';
    // v16.6: this non-FACT prefix survives condition splitting; ambiguous names never receive an invented token.
    lines.push('CANONICAL CONDITION TAG: '+(canonical?'Condition::'+canonical:'unavailable — source condition name requires review'));
    if((c.aliases||[]).length)lines.push('ALIASES: '+c.aliases.join(', '));
    // v19.2: emit CONCEPT ROLE metadata for Anki only when concept-curriculum fields are present, leaving plain KB packets byte-identical.
    const relC=Array.isArray(c.relatedConcepts)&&c.relatedConcepts.length?' | Interrelated: '+c.relatedConcepts.join(', '):'';
    if(c.entryRole==='concept')lines.push('CONCEPT ROLE: Overarching Concept Overview'+relC);
    else if(c.concept)lines.push('CONCEPT ROLE: '+(c.entityKind?'Linked to ':'Exemplar of ')+c.concept+relC);
    else if(relC)lines.push('CONCEPT ROLE: '+relC.slice(3));
    // v19.2: emit CONTRAST PARTNERS and per-fact Trap/Contrast markers only when present, leaving plain KB packets byte-identical.
    if(Array.isArray(c.contrastPartners)&&c.contrastPartners.length)lines.push('CONTRAST PARTNERS: '+c.contrastPartners.join(', '));
    for(const f of c.facts||[]){
      const subtype=f.subtype?' | Subtype: '+f.subtype:'';
      const scope=f.conceptScope?' | Scope: '+f.conceptScope:'';
      const layer=f.clinicalLayer==='bridge'?' | Layer: bridge':'';
      const slot=f.plateSlot?' | Slot: '+f.plateSlot:'';
      const trap=f.trapRole?' | Trap: '+f.trapRole:'';
      const contrast=f.contrastWith?' | Contrast: '+f.contrastWith:'';
      // v19.0: strip any residual [P#] / [NONE] tags from fact text for Anki while keeping untagged text byte-identical.
      const cleanText=/\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\]/i.test(String(f.text||''))?String(f.text||'').replace(/(?:\s*\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\])+\s*(?=[.,;:]|$)/gi,'').replace(/\s*\[(?:P\d+(?:\s*,\s*P\d+)*|NONE)\]/gi,'').trim():f.text;
      lines.push(`FACT ${f.id} | PLATE: ${f.latteBucket}${subtype}${scope}${layer}${slot}${trap}${contrast} | Tier: ${f.tier} | ${cleanText} | Source: ${kbSourceText(f)||'pointer unavailable'}`);
    }
  }
  return lines.join('\n');
}

// ── KB source chunking (unit-based: one unit = one page or one slide) ──
// Splitting on unit boundaries keeps a page intact, gives every chunk a truthful
// page/slide label, and lets a truncated chunk be halved and retried losslessly.
function kbUnitLabel(units){
  if(!units||!units.length)return'chunk';
  const a=units[0],b=units[units.length-1];
  return a.n===b.n?`${a.kind} ${a.n}`:`${a.kind}s ${a.n}–${b.n}`;
}
async function kbSourceUnits(file,{signal,onProgress,composition,pageRanges}={}){
  const name=(file.name||'').toLowerCase();
  if(name.endsWith('.pptx')){
    // v16.7: PPTX extraction must share the same Cancel signal as PDF extraction.
    const text=await extractPptxText(file,{signal});
    // v15: split on the slide markers extractPptxText actually emits. v14 split on
    // /(fact-\d+)/gi (FactText's regex, pasted here), which collapsed every deck into ONE
    // unit mislabeled "slide 1", broke per-slide source pointers, ignored the chunk-size
    // setting, and made kbSplitChunk's MAX_TOKENS halving impossible. The number match is
    // deliberately un-anchored: each part begins with the "\n" the extractor emits.
    const parts=String(text||'').split(/(?=--- SLIDE \d+ ---)/g).filter(p=>p.trim());
    if(!parts.length)return[];
    return parts.map((t,i)=>{const m=t.match(/--- SLIDE (\d+) ---/);return{kind:'slide',n:m?parseInt(m[1],10):i+1,text:t};});
  }
  if(name.endsWith('.pdf')){
    // v15.14: the walk, the abort check and the cleanup now live in pdfWalkPages. Text still
    // comes from pdfLayoutText (v15.4: was tc.items.map(x=>x.str).join(' ')), and the v15.10
    // probe still runs before cleanup, because pdfWalkPages cleans up in a finally AFTER
    // awaiting onPage — the operator list is exactly what cleanup() releases.
    const units=[];
    // v21.3: when a textbook PDF carries an explicit page slice in Step 01, walk only those exact segments
    // while keeping each unit's true PDF page number `i` intact for citations.
    const _segs=Array.isArray(pageRanges)&&pageRanges.length?(typeof kbMergePageRanges==='function'?kbMergePageRanges(pageRanges):pageRanges.filter(r=>r&&r.start>=1&&r.end>=r.start)):[];
    if(_segs.length){
      const seen=new Set(),sliceTotal=_segs.reduce((n,r)=>n+Math.max(0,r.end-r.start+1),0);
      let sliceDone=0;
      for(const seg of _segs){
        await pdfWalkPages(file,{signal,from:seg.start,to:seg.end,onPage:async(text,i,pg)=>{
          if(seen.has(i))return;seen.add(i);sliceDone++;
          units.push({kind:'page',n:i,text:'\n--- PAGE '+i+' ---\n'+text});
          if(composition){try{units[units.length-1].composition=await kbPageComposition(pg);}catch(e){units[units.length-1].compositionError=String(e.message||e);}}
          if(onProgress&&(sliceDone%10===0||sliceDone>=sliceTotal))onProgress(sliceDone,sliceTotal);
        }});
      }
      return units;
    }
    await pdfWalkPages(file,{signal,onPage:async(text,i,pg,total)=>{
      units.push({kind:'page',n:i,text:'\n--- PAGE '+i+' ---\n'+text});
      // v16.7: unavailable composition evidence must not look like a successful empty probe.
      if(composition){try{units[units.length-1].composition=await kbPageComposition(pg);}catch(e){units[units.length-1].compositionError=String(e.message||e);}}
      if(onProgress&&(i%10===0||i===total))onProgress(i,total);
    }});
    return units;
  }
  throw new Error('Unsupported Knowledge Base source: '+file.name);
}
// Group units into chunks, carrying `overlap` trailing units of the previous chunk
// forward. Overlap is free of duplicate cost: mergeLatteParts keys facts by
// bucket+subtype+normalized text, so a fact seen in both chunks merges into one
// entry with its source pointers unioned. Without overlap, a condition straddling
// a chunk seam is extracted twice from half its context.
function kbGroupUnits(units,maxChars,overlap){
  if(!units||!units.length)return[];
  const groups=[];let cur=[],len=0;
  for(let i=0;i<units.length;i++){
    // v21.3: break groups at non-contiguous page jumps (e.g. sliced pp. 410-414 + pp. 580-584) so chunk labels stay truthful and distant chapters never share a chunk.
    const pageJump=cur.length>0&&Number.isFinite(units[i]?.n)&&Number.isFinite(units[i-1]?.n)&&units[i].n>units[i-1].n+1;
    if(pageJump||(cur.length&&len+units[i].text.length>maxChars)){groups.push(cur);cur=[];len=0;}
    cur.push(i);len+=units[i].text.length;
  }
  if(cur.length)groups.push(cur);
  return groups.map((g,gi)=>{
    let idx=g;
    if(gi>0&&overlap>0){
      const prev=groups[gi-1],lastPrev=units[prev[prev.length-1]],firstCur=units[g[0]];
      const contiguous=!Number.isFinite(lastPrev?.n)||!Number.isFinite(firstCur?.n)||firstCur.n<=lastPrev.n+1;
      if(contiguous){
        const carry=prev.slice(Math.max(0,prev.length-overlap)),have=new Set(idx);
        idx=[...carry.filter(x=>!have.has(x)),...idx];
      }
    }
    const u=idx.map(x=>units[x]);
    return{text:u.map(x=>x.text).join('\n'),label:kbUnitLabel(u),units:u};
  });
}
// Halve a chunk on a unit boundary so a MAX_TOKENS truncation can be retried
// instead of discarded. Returns null when the chunk is a single indivisible unit.
function kbSplitChunk(chunk){
  const u=(chunk&&chunk.units)||[];
  if(u.length>=2){
    const mid=Math.ceil(u.length/2);
    return[u.slice(0,mid),u.slice(mid)].map(part=>({text:part.map(x=>x.text).join('\n'),label:kbUnitLabel(part),units:part}));
  }
  // v15.14: SECOND level. This used to return null for any chunk of fewer than two units,
  // and the caller then threw 'cannot be split further' and discarded the chunk entirely —
  // so one unusually dense page, one table-heavy slide, or one slide carrying long speaker
  // notes took all of its content with it. Splitting the TEXT is a strictly better outcome
  // than losing the page: both halves keep the original unit's page/slide pointer, so the
  // source label stays truthful, and a half that truncates again recurses through here
  // (the caller's depth<4 cap still bounds it).
  const only=u[0]||null;
  const text=String((chunk&&chunk.text)||'');
  if(text.length<2000)return null; // nothing useful left to divide
  const target=Math.floor(text.length/2);
  // Prefer a paragraph break near the midpoint, then a line break, then a hard cut. The
  // 20-80% band stops a break near one end producing a useless 5%/95% split.
  const cutAt=(()=>{
    for(const re of [/\n\s*\n/g,/\n/g]){
      let best=-1,m;re.lastIndex=0;
      while((m=re.exec(text))!==null){
        if(best<0||Math.abs(m.index-target)<Math.abs(best-target))best=m.index;
        if(m.index>target)break;
      }
      if(best>text.length*0.2&&best<text.length*0.8)return best;
    }
    return target;
  })();
  const halves=[text.slice(0,cutAt),text.slice(cutAt)].map(t=>t.trim()).filter(Boolean);
  if(halves.length<2)return null;
  // v18.0 (review L9): the label was rebuilt from the page alone, so the halves of a half were labelled as halves of
  // the whole page. It now extends the chunk's own label ("page 3 (first half) (second half)"); a chunk without a
  // label falls back to the page or "chunk" as before.
  const base=String((chunk&&chunk.label)||'')||(only?kbUnitLabel([only]):'chunk');
  return halves.map((t,i)=>({text:t,label:base+' ('+(i?'second':'first')+' half)',
    units:only?[{...only,text:t}]:[]}));
}
async function kbBuildSourceChunks(file,maxChars=45000,overlap=1,opts){
  const units=await kbSourceUnits(file,opts);
  // v15.4: report text-layer quality before grouping, so the caller can warn the user
  // rather than billing them for a run over a page of nothing.
  // v16.7: keep extraction usable when optional diagnostics fail, but preserve that failure.
  const unavailable=(kind,error)=>{if(opts&&opts.onDiagnostic)opts.onDiagnostic({kind,message:String(error.message||error)});};
  if(opts&&opts.onQuality){try{const q=kbTextQuality(units);if(q)opts.onQuality(q);}catch(e){unavailable('text quality',e);}}
  // v15.10: composition is reported the same way quality is — measured during the scan,
  // handed to the caller, never consulted by the extraction path itself.
  for(const unit of units)if(unit.compositionError)unavailable('page '+unit.n+' composition',unit.compositionError);
  if(opts&&opts.onComposition){try{const c=kbCompositionSummary(units);if(c)opts.onComposition(c);}catch(e){unavailable('composition summary',e);}}
  return kbGroupUnits(units,maxChars,overlap);
}
// v17.3: bounded lanes over a growable job queue. A chunk that splits on truncation pushes its
// halves back; a lane that finds the queue empty waits while another lane is still working, so
// those halves are picked up. Jobs carry chunk-order keys and the caller assembles results in
// source order afterwards, so the lane count never changes fact numbering. Errors other than
// cancellation are handled inside the worker; a thrown error stops scheduling and propagates
// once in-flight work has settled.
function kbCompareOrder(a,b){
  for(let i=0;i<Math.max(a.length,b.length);i++){
    if(a[i]===undefined)return -1;if(b[i]===undefined)return 1;
    if(a[i]!==b[i])return a[i]-b[i];
  }
  return 0;
}
async function kbRunLanes(queue,width,worker,signal){
  let fatal=null,active=0,waiters=[];
  // v18.0 (review L12): a halting failure stopped new jobs, but the other lane's request already in flight ran to the
  // end and spent quota on a build that could no longer be committed. Every job now also gets a shared lane signal,
  // aborted by the first failure or by the caller's cancel, so the sibling request is cancelled with it.
  const stop=new AbortController(),relay=()=>stop.abort();
  if(signal?.aborted)stop.abort();else signal?.addEventListener?.('abort',relay,{once:true});
  const wake=()=>{const list=waiters;waiters=[];for(const resume of list)resume();};
  const lane=async()=>{
    for(;;){
      if(fatal)return;
      if(signal?.aborted){fatal=fatal||new DOMException('Aborted','AbortError');wake();return;}
      const job=queue.shift();
      if(!job){if(!active)return;await new Promise(resume=>waiters.push(resume));continue;}
      active++;
      try{await worker(job,stop.signal);}catch(error){fatal=fatal||error;stop.abort();}
      finally{active--;wake();}
    }
  };
  // v21.6: spawn full requested lane width even when queue starts with 1 chunk so MAX_TOKENS split halves run in parallel.
  try{await Promise.all(Array.from({length:queue.length?Math.max(1,Math.min(8,Math.floor(Number(width))||1)):1},lane));}
  finally{signal?.removeEventListener?.('abort',relay);}
  if(fatal)throw fatal;
}
// Verify a model-supplied verbatim quote actually occurs in the source chunk.
// Normalized comparison because PDF text extraction mangles whitespace and ligatures.
// v17.15 (review H10): with decimalMarks, a decimal point between two digits becomes "~" instead of a space. The result
// has exactly the same length and positions as the plain form (the point is a one-character run either way), so it can
// be read alongside it to see where a normalized space was really a decimal point.
function kbNormForMatch(s,decimalMarks=false){
  let t=String(s||'');
  if(decimalMarks)t=t.replace(/~/g,' ').replace(/(\d)[.,](?=\d)/g,'$1~');
  return t.toLowerCase().replace(decimalMarks?/[^a-z0-9~]+/g:/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
}
// v15.11: de-hyphenation promoted into the matcher, on measured evidence. A real build of
// a cardiovascular chapter produced 190 failed quotes: 83 line-break hyphenation/ligature,
// 107 column reading order, and — the number that mattered — ZERO 'partial' and ZERO
// 'absent'. Not one quote was fabricated; every failure was a typesetting artifact. The 83
// are safely recoverable, so they are now recovered.
//
// The de-hyphenation fallback is additive to the plain match. v16.7 separately tightens
// both paths at numeric edges: a quote ending in 60 must not match the prefix of 600.
// This approved bounded change affects pass-2 admission; partial numeric anchors receive
// their own diagnostic. It does not change the separate WARN-only operator policy.
//
// It also cannot manufacture a false match across records. De-hyphenation only rejoins a
// token broken by a line break; it never reorders, and it never bridges two rows of a table.
// The 107 reading-order failures are untouched by design — see kbClassifyQuoteMiss.
// v16.7: search every occurrence; a partial numeric token cannot prove a source location.
// Non-numeric substring behavior is unchanged, and later complete occurrences still count.
// v17.15 (review H10): normalization turns "0.5" into "0 5", so a quote that dropped the leading "0." ("5 mg PO daily"
// in "Digoxin 0.5 mg PO daily") or a trailing ".5" ("dose is 2" in "2.5 g") met no adjacent digit and was located,
// a 10x or 1000x dose error admitted as source evidence. With the decimal marks of the same source (kbNormForMatch(...,
// true)), a quote that starts or ends at a decimal point is a partial number too. Without marks, behavior is unchanged.
function kbQuoteNumericBoundedMatch(needle,source,marks){
  const q=String(needle||''),s=String(source||'');if(!q)return false;
  const m=marks&&marks.length===s.length?marks:null;
  for(let at=s.indexOf(q);at!==-1;at=s.indexOf(q,at+1)){
    const left=/[0-9]/.test(q[0])&&at>0&&(/[0-9]/.test(s[at-1])||!!m&&m[at-1]==='~');
    const end=at+q.length,right=/[0-9]/.test(q[q.length-1])&&end<s.length&&(/[0-9]/.test(s[end])||!!m&&m[end]==='~');
    if(!left&&!right)return true;
  }
  return false;
}
function kbQuoteInSource(quote,sourceNorm,sourceDehyphNorm,marks){
  const q=kbNormForMatch(quote);
  if(q.length<10)return false;
  if(kbQuoteNumericBoundedMatch(q,sourceNorm,marks&&marks.norm))return true;
  return !!sourceDehyphNorm&&kbQuoteNumericBoundedMatch(kbDehyphNormForMatch(quote),sourceDehyphNorm,marks&&marks.dehyph);
}
// v16.7: validate nested model envelopes before leaving the per-chunk recovery boundary.
// Quarantine the malformed response; never publish a partly interpreted object as complete.
function kbValidateExtractionEnvelope(value,audit=false){
  const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const fact=(f,path)=>{
    if(!object(f)||typeof f.text!=='string'||!f.text.trim())throw new Error(path+' must be a fact with nonempty text');
    if(f.sourceQuote!=null&&typeof f.sourceQuote!=='string')throw new Error(path+'.sourceQuote must be text');
    if(f.sourcePointer!=null&&!object(f.sourcePointer))throw new Error(path+'.sourcePointer must be an object');
  };
  const key=audit?'missed':'conditions';
  if(!object(value)||!Array.isArray(value[key]))throw new Error('response must contain a '+key+' array');
  if(audit)value.missed.forEach((f,i)=>fact(f,'missed['+i+']'));
  else{
    // v21.10 (Phase 3): validate optional top-level collection arrays before mergeLatteParts iterates them.
    for(const col of ['medications','diagnostics','scoringTools','formulas','contradictions'])
      if(value[col]!=null&&!Array.isArray(value[col]))throw new Error(col+' must be an array');
    value.conditions.forEach((c,i)=>{
      const path='conditions['+i+']';
      if(!object(c)||typeof c.name!=='string'||!c.name.trim()||!Array.isArray(c.facts))throw new Error(path+' must have a name and facts array');
      if(c.aliases!=null&&(!Array.isArray(c.aliases)||c.aliases.some(a=>typeof a!=='string')))throw new Error(path+'.aliases must be a text array');
      c.facts.forEach((f,j)=>fact(f,path+'.facts['+j+']'));
    });
  }
  return value;
}
// v16.7: wording reflects the denominator; zero attempted checks cannot become green proof.
function kbQuoteCheckSummary(diag){
  const checked=Number(diag.quoteChecked)||0,missing=Number(diag.quoteMissing)||0,failed=Number(diag.quoteMiss)||0,matched=Math.max(0,checked-failed);
  return{checked,missing,failed,matched,complete:checked>0&&missing===0&&failed===0,
    text:checked+' first-pass quote(s) checked: '+matched+' matched, '+failed+' unverified; '+missing+' fact(s) missing a quote.'};
}
// ── v15.14: operator agreement — a STRICTLY ADDITIVE check layered on the matcher above ──
// kbNormForMatch replaces [^a-z0-9]+ with a space, so "HR < 60" and "HR > 60" BOTH normalize
// to "hr 60" and a quote carrying an INVERTED comparator verifies cleanly against a source
// saying the opposite. That is the one class of quote corruption the verbatim check is
// structurally blind to, and it is the highest-consequence class in this domain: the arrow
// or the comparator IS the fact.
//
// kbNormForMatch is deliberately NOT touched. Editing it would move which quotes pass in
// BOTH directions and silently alter the pass-2 discard set — the same reasoning that keeps
// the v15.11 de-hyphenation fallback additive. This runs only AFTER a quote has already been
// accepted, so it can never turn a PASS into a FAIL; it can only add a finding beside it.
//
// WARN TIER ON PURPOSE. This is the measure step, not the act step. The check can
// false-positive: a quote drawn across a multi-column or tabular span can carry an operator
// that sits elsewhere in the text stream, exactly like the 107 'reordered' quote misses.
// De-hyphenation earned its promotion by being measured first (83 of 190 misses; classifier
// predicted 43.7% fixable, fallback recovered 43.5%). This gets the same treatment: report,
// measure on a real corpus, and only then decide whether pass 2 should discard on it.
const KB_OPERATOR_RE=/[<>≤⩽≥⩾↑⇑⬆↓⇓⬇%]/;
// Rewrite operators as ASCII words so they survive kbNormForMatch's [^a-z0-9] strip. Word
// tokens rather than preserved symbols, because that leaves both existing normalizers
// byte-identical — and "lte"/"gte"/"uparrow"/"downarrow"/"pct" do not occur in clinical prose.
function kbCanonOperators(s){
  // v21.10 (Phase 3): canonicalize ASCII <= and >= before single-char < and > so "<= 60" does not collapse to "lt 60".
  return String(s||'')
    .replace(/<=|[≤⩽]/g,' lte ').replace(/>=|[≥⩾]/g,' gte ')
    .replace(/</g,' lt ').replace(/>/g,' gt ')
    .replace(/[↑⇑⬆]/g,' uparrow ').replace(/[↓⇓⬇]/g,' downarrow ')
    .replace(/%/g,' pct ');
}
// True when the quote carries no operator at all (nothing to disagree about), or when its
// operator-preserving form still occurs in the operator-preserving source. Callers reach this
// ONLY for quotes kbQuoteInSource has already accepted, which is what makes it additive.
function kbQuoteOperatorsAgree(quote,sourceOpNorm,sourceOpDehyphNorm){
  const raw=String(quote||'');
  if(!KB_OPERATOR_RE.test(raw))return true;
  const q=kbNormForMatch(kbCanonOperators(raw));
  if(q.length<10)return true;
  // v21.10 (Phase 3): enforce numeric token boundaries so "HR < 60" does not match inside "HR < 600".
  if(kbQuoteNumericBoundedMatch(q,String(sourceOpNorm||'')))return true;
  return !!sourceOpDehyphNorm&&kbQuoteNumericBoundedMatch(kbDehyphNormForMatch(kbCanonOperators(raw)),String(sourceOpDehyphNorm));
}
// v15.10: quoteMiss has always been a bare count, and a bare count cannot answer the one
// question the v16 build decision turns on. A failed quote is either a line-break
// hyphenation artifact — fixable by normalizing kbNormForMatch, no vision needed — or
// column-major reading-order scrambling, which only seeing the rendered page can fix.
// Those two populations argue in opposite directions, and the strings were being thrown
// away before anyone could tell them apart.
//
// kbDehyphNormForMatch is a CANDIDATE normalizer used ONLY for classification.
// kbQuoteInSource is deliberately left alone: this release measures what de-hyphenation
// would buy without changing which facts are kept.
function kbDehyphNormForMatch(s,decimalMarks=false){
  return kbNormForMatch(String(s||'')
    // v18.0 (review L7): a soft hyphen ending a line was deleted by the next step and the line break then became a
    // space, so the word stayed split in two. A soft hyphen with its line break is now removed first and the word
    // rejoins. Text with no U+00AD before a line break normalizes exactly as before.
    .replace(/\u00AD[ \t]*\r?\n[ \t]*/g,'')
    // soft hyphens and zero-width joiners the typesetter injected mid-token
    .replace(/[­​‌‍⁠﻿]/g,'')
    // ligatures: pdf.js emits these as single glyphs, so "inflammation" arrives as "in<fl>ammation"
    .replace(/ﬀ/g,'ff').replace(/ﬁ/g,'fi').replace(/ﬂ/g,'fl').replace(/ﬃ/g,'ffi').replace(/ﬄ/g,'ffl')
    // superscript footnote/reference marks interrupting a token run
    .replace(/[¹²³⁰⁴-⁹†‡∗]/g,'')
    // the actual de-hyphenation: join a hyphen ending a line to the word starting the next
    // v21.10 (Phase 3): restrict dehyphenation to letter-to-letter line wraps so numeric ranges ("18-\n65") never fuse into "1865".
    .replace(/([\p{L}])[-‐‑‒–—][ \t]*\r?\n[ \t]*(?=[\p{L}])/gu,'$1'),decimalMarks);
}
// Reason codes, ordered cheapest-to-fix first. 'tooShort' exists so the rollup reconciles
// with quoteMiss: kbQuoteInSource fails a sub-10-char quote outright, and a reason bucket
// that silently dropped those would not sum to the count shown beside it.
const KB_QUOTE_MISS_REASONS=['tooShort','numericBoundary','hyphenation','reordered','partial','absent'];
const KB_QUOTE_MISS_LABEL={tooShort:'too short to verify',numericBoundary:'partial numeric token — check the complete source number',hyphenation:'line-break hyphenation or ligature',reordered:'reading order (columns/tables)',partial:'partly present — paraphrase or seam',absent:'not present in this chunk'};
// Diagnostics only. Returns null when the quote is NOT a miss, so a reason code can never
// be mistaken for a verification result. sourceTokens is an optional prebuilt Set; without
// it the token bag is rebuilt per call, which is fine at the volume misses occur in.
//
// v15.11: this deliberately still diagnoses the PLAIN normalized match, not kbQuoteInSource.
// Since v15.11 the caller only reaches it for quotes that failed BOTH the plain and the
// de-hyphenated match, so 'hyphenation' can no longer fire in the app — and that turns this
// bucket into a free regression detector. A non-zero 'hyphenation' count in the diagnostics
// panel means the matcher's fallback and this function have come apart, which is a bug.
function kbClassifyQuoteMiss(quote,sourceNorm,sourceDehyphNorm,sourceTokens,marks){
  const q=kbNormForMatch(quote);
  if(q.length<10)return 'tooShort';
  // v16.7: an old substring hit at a partial number is a distinct miss, not an absent quote.
  // v19.0: forward decimal-point marks to kbQuoteNumericBoundedMatch so "5 mg" inside "0.5 mg" is classified as numericBoundary rather than returning null.
  if(kbQuoteNumericBoundedMatch(q,sourceNorm,marks&&marks.norm))return null;
  const d=kbDehyphNormForMatch(quote);
  if(sourceDehyphNorm&&kbQuoteNumericBoundedMatch(d,sourceDehyphNorm,marks&&marks.dehyph))return 'hyphenation';
  if(String(sourceNorm||'').includes(q)||(sourceDehyphNorm&&sourceDehyphNorm.includes(d)))return 'numericBoundary';
  // Two things this must get right, both found by running it against real drug text:
  // 1. Word-boundary membership, not substring containment — "ate" lives inside
  //    "moderate" and would push every score toward 'reordered'.
  // 2. Content words only. Function words occur in every source, so scoring them rated a
  //    wholly fabricated warfarin quote 'partial' against a digoxin paragraph on the
  //    strength of "and", "the" and "daily".
  // caseContentWords/CASE_STOPWORDS are shared with the NCLEX item heuristics. That is a
  // real coupling: widening that stopword list to tune distractor overlap would also
  // change classification here. latte-tests.js pins the behavior this side needs.
  const toks=caseContentWords(quote);
  if(!toks.length)return 'absent';
  const bag=sourceTokens||new Set(String(sourceNorm||'').split(' '));
  let hit=0;for(const t of toks)if(bag.has(t))hit++;
  const frac=hit/toks.length;
  if(frac>=0.9)return 'reordered';
  if(frac>=0.5)return 'partial';
  return 'absent';
}
// v15.10: page composition, measured and recorded — never routed on. §7 of the v16 spec
// wants a two-signal router; nothing here routes anything, and no threshold is applied.
// Opt-in, because getOperatorList() on a 900-page textbook is not free.
async function kbPageComposition(pg){
  const OPS=(typeof pdfjsLib!=='undefined'&&pdfjsLib.OPS)||{};
  const ol=await pg.getOperatorList();
  const fns=ol.fnArray||[];
  // The v16 spec's §7 named four raster operators as "verified present" in the pinned
  // 3.11.174 build. paintJpegXObject is NOT among them — checked against the live OPS
  // table, not recalled — and JPEGs arrive as paintImageXObject. The spec also omitted the
  // Repeat and Group variants, which is how a tiled figure or a scanned page gets its
  // bitmap on screen; counting only the singular forms would undercount exactly the pages
  // this probe exists to find. The null filter keeps the set tolerant of a version bump
  // in either direction.
  const RASTER=new Set([OPS.paintImageXObject,OPS.paintImageXObjectRepeat,OPS.paintInlineImageXObject,OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObject,OPS.paintImageMaskXObjectGroup,OPS.paintImageMaskXObjectRepeat,OPS.paintSolidColorImageMask].filter(v=>v!=null));
  const PAINT=new Set([OPS.stroke,OPS.closeStroke,OPS.fill,OPS.eoFill,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke,OPS.shadingFill].filter(v=>v!=null));
  let raster=0,path=0,paint=0,text=0;
  for(const fn of fns){
    if(RASTER.has(fn))raster++;
    else if(fn===OPS.constructPath)path++;
    else if(PAINT.has(fn))paint++;
    else if(fn===OPS.showText||fn===OPS.showSpacedText)text++;
  }
  return{raster,path,paint,text,ops:fns.length};
}
// Page furniture — running heads, rules, borders, logos — repeats across every page, so
// the document's own median is a better zero than 0 is. That is §7's repetitiveDecoration
// term, computed here and used by nobody yet.
function kbCompositionSummary(units){
  const withComp=(units||[]).filter(u=>u&&u.composition);
  if(!withComp.length)return null;
  const med=a=>{const s=a.slice().sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
  const medianPath=med(withComp.map(u=>u.composition.path));
  const medianRaster=med(withComp.map(u=>u.composition.raster));
  return{medianPath,medianRaster,pages:withComp.map(u=>({n:u.n,raster:u.composition.raster,path:u.composition.path,paint:u.composition.paint,text:u.composition.text,
    excessPath:u.composition.path-medianPath,excessRaster:u.composition.raster-medianRaster}))};
}
// ── v15.12: flashcard ingestion, pass 1 of 2 ────────────────────────────────
// Davis-style flashcards arrive as PHOTOGRAPHS of physical cards: rotated, mildly
// keystoned, shot on patterned backgrounds. There is no text layer to extract, so the
// pipeline is split in two:
//   pass 1  image  -> structured transcript, verbatim, no interpretation   (this block)
//   pass 2  transcript -> LATTE facts, via the EXISTING frozen extractor   (unchanged)
//
// The split is the whole design. Because pass 2 never sees the image, the transcript is
// the artifact everything downstream grounds against — kbQuoteInSource verifies quotes
// against transcript text exactly as it does against PDF text, so no new evidence model
// is needed. It also means iterating on extraction costs zero image calls.
//
// The cost of that split, stated plainly: THE TRANSCRIPT IS THE TRUST BOUNDARY. If pass 1
// misreads "small bowel >3 cm" as ">8 cm", pass 2 grounds against the wrong transcript
// flawlessly and every downstream check agrees. Nothing after pass 1 can catch it. That is
// why the transcript is shown for review, why numerics are pulled into their own list, and
// why running twice and diffing is offered rather than buried.
const CARD_IMAGE_RE=/\.(jpe?g|png|webp|heic|heif)$/i;
// v21.10 (Phase 2): null-prototype frozen MIME map prevents prototype-key lookups (e.g. photo.toString) from returning Function values.
const CARD_MIME=Object.freeze(Object.assign(Object.create(null),{jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif'}));
function cardIsImage(f){return !!f&&CARD_IMAGE_RE.test(f.name||'');}
// v15.14: stable per-source identity. Transcripts were keyed on f.name alone while addFiles
// dedupes on name+size+lastModified, so two photos sharing a basename — routine when a phone
// restarts its numbering, or when two folders are dropped — both entered `files` and the
// SECOND silently overwrote the first's transcript. The same key drives the file-chip React
// key and the removal prune, so all three now agree on what one source file is.
function cardFileId(f){return f?String(f.name||'')+'|'+String(f.size||'')+'|'+String(f.lastModified||''):'';}
// FileReader rather than arrayBuffer+btoa: btoa on a multi-megabyte photo builds a huge
// intermediate string and blows the call stack via String.fromCharCode(...chunk).
function cardFileToBase64(file){
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onerror=()=>reject(new Error('could not read '+file.name));
    r.onload=()=>{const s=String(r.result||'');const i=s.indexOf(',');resolve(i<0?s:s.slice(i+1));};
    r.readAsDataURL(file);
  });
}
// ── v15.14: bound the upload before it leaves the browser ────────────────────
// A 12MP phone photo is roughly 7-11 MB once base64-encoded, against Gemini's ~20 MB
// inline-data ceiling; a large HEIC exceeds it outright. That lands on the exact workflow
// v15.12 exists for — photographing a Davis deck — as an HTTP 413 or a tab that spikes memory
// on a phone.
//
// THE CONSTRAINT THAT SETS THE NUMBERS. This is an OCR path whose prompt says NEVER GUESS A
// NUMBER, and the transcript is the trust boundary for everything downstream. An aggressive
// resize would trade a 413 for the precise failure the two-pass design exists to prevent: a
// digit that is still legible enough to be read, and read wrong. So nothing below the
// threshold is touched at all, and above it the long edge lands at 3000px — still well over
// the resolution a 3.5-inch card needs — at a quality that keeps small print crisp.
//
// Treat any edit to these three numbers as a CARD_TRANSCRIBE_PROMPT-class change and
// re-measure with 2 runs per card. Legibility is the thing being traded here.
const CARD_MAX_EDGE=3000, CARD_JPEG_QUALITY=0.92, CARD_RESIZE_ABOVE_BYTES=3*1024*1024;
// v20.2: intake safety ceilings — reject >25 MB image files, >64 MP header/decoded dimensions before rasterization, and >15 MB unresized inline fallbacks.
const CARD_MAX_FILE_BYTES=25*1024*1024, CARD_MAX_INLINE_BYTES=15*1024*1024, CARD_MAX_PIXELS=64000000;
function probeImageDimensions(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<10)return null;
  if(bytes.length>=24&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4E&&bytes[3]===0x47&&bytes[4]===0x0D&&bytes[5]===0x0A&&bytes[6]===0x1A&&bytes[7]===0x0A){
    return{width:((bytes[16]<<24)|(bytes[17]<<16)|(bytes[18]<<8)|bytes[19])>>>0,height:((bytes[20]<<24)|(bytes[21]<<16)|(bytes[22]<<8)|bytes[23])>>>0};
  }
  if(bytes[0]===0x47&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x38&&(bytes[4]===0x37||bytes[4]===0x39)&&bytes[5]===0x61){
    return{width:bytes[6]|(bytes[7]<<8),height:bytes[8]|(bytes[9]<<8)};
  }
  if(bytes.length>=30&&bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&bytes[8]===0x57&&bytes[9]===0x45&&bytes[10]===0x42&&bytes[11]===0x50){
    const c0=bytes[12],c1=bytes[13],c2=bytes[14],c3=bytes[15];
    if(c0===0x56&&c1===0x50&&c2===0x38&&c3===0x20&&bytes[23]===0x9D&&bytes[24]===0x01&&bytes[25]===0x2A)return{width:(bytes[26]|(bytes[27]<<8))&0x3fff,height:(bytes[28]|(bytes[29]<<8))&0x3fff};
    if(c0===0x56&&c1===0x50&&c2===0x38&&c3===0x4C&&bytes[20]===0x2F){const b0=bytes[21],b1=bytes[22],b2=bytes[23],b3=bytes[24];return{width:1+(b0|((b1&0x3F)<<8)),height:1+(((b1&0xC0)>>6)|(b2<<2)|((b3&0x0F)<<10))};}
    if(c0===0x56&&c1===0x50&&c2===0x38&&c3===0x58)return{width:1+(bytes[24]|(bytes[25]<<8)|(bytes[26]<<16)),height:1+(bytes[27]|(bytes[28]<<8)|(bytes[29]<<16))};
  }
  if(bytes[0]===0xFF&&bytes[1]===0xD8){
    let pos=2;
    while(pos+4<=bytes.length){
      if(bytes[pos]!==0xFF){pos++;continue;}
      while(pos<bytes.length&&bytes[pos]===0xFF)pos++;
      if(pos>=bytes.length)break;
      const marker=bytes[pos++];
      if(marker===0xD9||marker===0xDA)break;
      if(marker===0xD8||marker===0x01||(marker>=0xD0&&marker<=0xD7))continue;
      if(pos+2>bytes.length)break;
      const segLen=(bytes[pos]<<8)|bytes[pos+1];
      if(segLen<2)break;
      if(marker>=0xC0&&marker<=0xCF&&marker!==0xC4&&marker!==0xC8&&marker!==0xCC){
        if(pos+7<=bytes.length)return{width:(bytes[pos+5]<<8)|bytes[pos+6],height:(bytes[pos+3]<<8)|bytes[pos+4]};
        break;
      }
      pos+=segLen;
    }
  }
  // v21.6: probe ISO-BMFF (HEIC/HEIF/AVIF) ftyp + ispe FullBox headers and return the largest declared frame area
  // so a small thumbnail ispe box never masks a >64 MP primary image decompression bomb.
  // v21.10 (Phase 2): also check ftyp compatible_brands, cap recursion depth (16) and visited boxes (4096) against crafted nested-box DoS, and always advance hdr=16 on 64-bit sz===1 boxes even when hi>0.
  if(bytes.length>=28&&bytes[4]===0x66&&bytes[5]===0x74&&bytes[6]===0x79&&bytes[7]===0x70){
    const readU32=o=>((bytes[o]<<24)|(bytes[o+1]<<16)|(bytes[o+2]<<8)|bytes[o+3])>>>0;
    const bmffRe=/^(?:heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif|avis)$/i;
    const brand=String.fromCharCode(bytes[8],bytes[9],bytes[10],bytes[11]);
    let isBmff=bmffRe.test(brand);
    if(!isBmff){
      const ftypSz=readU32(0),ftypEnd=Math.min(bytes.length,ftypSz>=16?ftypSz:bytes.length);
      for(let bp=16;bp+4<=ftypEnd;bp+=4){
        if(bmffRe.test(String.fromCharCode(bytes[bp],bytes[bp+1],bytes[bp+2],bytes[bp+3]))){isBmff=true;break;}
      }
    }
    if(isBmff){
      let best=null,boxes=0;
      const MAX_DEPTH=16,MAX_BOXES=4096;
      const scanBoxes=(start,end,depth=0)=>{
        if(depth>MAX_DEPTH||boxes>=MAX_BOXES)return;
        let p=start;
        while(p+8<=end&&boxes<MAX_BOXES){
          boxes++;
          let sz=readU32(p);
          const tp=String.fromCharCode(bytes[p+4],bytes[p+5],bytes[p+6],bytes[p+7]);
          let hdr=8;
          if(sz===1){
            if(p+16>end)break;
            hdr=16;
            const hi=readU32(p+8),lo=readU32(p+12);
            sz=hi>0?end-p:lo;
          }else if(sz===0){sz=end-p;}
          if(sz<hdr)break;
          const boxEnd=Math.min(end,p+sz);
          if(tp==='ispe'&&p+hdr+12<=boxEnd&&bytes[p+hdr]===0){
            const w=readU32(p+hdr+4),h=readU32(p+hdr+8);
            if(w>0&&h>0&&(!best||w*h>best.width*best.height))best={width:w,height:h};
          }else if(tp==='meta'&&p+hdr+4<boxEnd){
            scanBoxes(p+hdr+4,boxEnd,depth+1);
          }else if((tp==='iprp'||tp==='ipco'||tp==='moov'||tp==='trak'||tp==='mdia'||tp==='minf'||tp==='stbl')&&p+hdr<boxEnd){
            scanBoxes(p+hdr,boxEnd,depth+1);
          }
          if(p+sz<=p)break;
          p+=sz;
        }
      };
      scanBoxes(0,bytes.length,0);
      if(best)return best;
    }
  }
  return null;
}
async function cardValidateImageSafety(file){
  if(file&&Number.isFinite(file.size)&&file.size>CARD_MAX_FILE_BYTES)throw Object.assign(new Error('Image exceeds 25 MB limit ('+(file.size/1048576).toFixed(1)+' MB). Export or capture a smaller image.'),{isSafetyLimit:true});
  if(file&&typeof file.slice==='function'){
    // v21.6: read 512 KB header slice (up from 64 KB) so JPEG EXIF/ICC metadata and HEIC meta/iprp/ispe boxes are not skipped.
    const head=file.slice(0,524288);
    if(head&&typeof head.arrayBuffer==='function'){
      const dims=probeImageDimensions(new Uint8Array(await head.arrayBuffer()));
      if(dims&&dims.width*dims.height>CARD_MAX_PIXELS)throw Object.assign(new Error('Image dimensions ('+dims.width+'×'+dims.height+') exceed the 64 MP safety limit.'),{isSafetyLimit:true});
    }
  }
}
// Returns {mimeType,data,resized?} ready for inlineData. Falls back to the original bytes on
// non-safety decode failure, deliberately: HEIC decodes in Safari but not in Chrome, and passing
// a <=15 MB original through to Gemini (which accepts image/heic) is strictly better than a canvas step
// that throws.
async function cardFilePayload(file){
  await cardValidateImageSafety(file);
  const ext=getExt(file&&file.name||''),mimeType=CARD_MIME[ext]||'image/jpeg';
  const original=async()=>{
    if(file&&Number.isFinite(file.size)&&file.size>CARD_MAX_INLINE_BYTES)throw Object.assign(new Error('Image is '+(file.size/1048576).toFixed(1)+' MB and could not be resized below the 15 MB inline limit. Export a smaller JPEG or PNG.'),{isSafetyLimit:true});
    return{mimeType,data:await cardFileToBase64(file)};
  };
  if(!file||!(file.size>CARD_RESIZE_ABOVE_BYTES))return original();
  let bmp=null,cv=null;
  try{
    if(typeof createImageBitmap!=='function'||typeof document==='undefined')return original();
    bmp=await createImageBitmap(file);
    const ow=bmp.width,oh=bmp.height;                       // read BEFORE close(); a closed bitmap reports 0
    if(ow*oh>CARD_MAX_PIXELS)throw Object.assign(new Error('Image dimensions ('+ow+'×'+oh+') exceed the 64 MP safety limit.'),{isSafetyLimit:true});
    const scale=Math.min(1,CARD_MAX_EDGE/Math.max(ow||1,oh||1));
    // v21.10 (Phase 3): re-encode >15 MB PNGs even when scale===1, paint white behind transparent PNGs before JPEG export, and enforce the 15 MB ceiling on the encoded output.
    const overInline=Number.isFinite(file.size)&&file.size>CARD_MAX_INLINE_BYTES;
    if(!(scale<1)&&!overInline)return original();
    const w=Math.max(1,Math.round(ow*scale)),h=Math.max(1,Math.round(oh*scale));
    cv=document.createElement('canvas');cv.width=w;cv.height=h;
    const ctx=cv.getContext('2d');
    if(!ctx)return original();
    if(typeof ctx.fillRect==='function'){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);}
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(bmp,0,0,w,h);
    try{bmp.close();bmp=null;}catch(e){}
    const b64Bytes=s=>Math.floor(s.length*3/4)-(s.endsWith('==')?2:s.endsWith('=')?1:0);
    let url=cv.toDataURL('image/jpeg',CARD_JPEG_QUALITY),i=url.indexOf(',');
    if(i<0||url.slice(0,15)!=='data:image/jpeg')return original();
    let data=url.slice(i+1);
    if(b64Bytes(data)>CARD_MAX_INLINE_BYTES){
      url=cv.toDataURL('image/jpeg',0.72);i=url.indexOf(',');
      if(i>=0&&url.slice(0,15)==='data:image/jpeg')data=url.slice(i+1);
    }
    if(b64Bytes(data)>CARD_MAX_INLINE_BYTES)throw Object.assign(new Error('Resized image still exceeds the 15 MB inline limit. Export a smaller JPEG or PNG.'),{isSafetyLimit:true});
    return{mimeType:'image/jpeg',data,resized:{from:ow+'x'+oh,to:w+'x'+h}};
  }catch(e){if(e&&e.isSafetyLimit)throw e;return original();}
  finally{if(bmp){try{bmp.close();}catch(e){}}if(cv){cv.width=0;cv.height=0;}}
}
// NOT one of the 13 frozen constants. This is new surface and may be tuned freely — but
// every rule below exists to stop the model doing what it otherwise does, which is tidy
// the content up in transit. Loosen them only against measured output.
const CARD_TRANSCRIBE_PROMPT=`You are transcribing ONE face of a printed nursing flashcard from a photograph.

Your ONLY job is to reproduce what is printed. You are not summarizing, teaching, correcting, or organizing. A later step does all of that, and it will only ever see your output — never this image. If you improve the wording here, the improvement becomes indistinguishable from the source and nobody downstream can catch it.

ORIENTATION
The photograph may be rotated by any amount, shot at an angle, or sit on a patterned background. Read the card in whatever orientation it appears. Ignore everything outside the card's edges.

ABSOLUTE RULES
1. VERBATIM. Reproduce the printed wording exactly, including punctuation and capitalization. Do not rephrase, condense, join, or split.
2. DO NOT EXPAND ABBREVIATIONS. "NGT" stays "NGT". "F and E" stays "F and E". "H&H" stays "H&H". Never write the expansion, not even in parentheses.
3. PRESERVE SYMBOLS EXACTLY. Arrows carry clinical meaning: an up arrow before a lab value means "increased", and dropping it silently reverses the fact. Reproduce every arrow, inequality, degree sign, and unit exactly as printed.
4. NEVER GUESS A NUMBER. If any digit, unit, or inequality is not certain, mark it unreadable rather than reporting your best guess. A missing number is recoverable; a wrong number is not.
5. NO OUTSIDE KNOWLEDGE. If the card says something you believe is incomplete or outdated, transcribe it as printed anyway. Do not add what you know should be there.
6. ONE PRINTED BULLET = ONE ARRAY ENTRY. Do not merge bullets, and do not break one bullet into several.

SECTION KEYS
Use these keys where the printed heading matches. Headings vary between cards and editions, so ALWAYS also record the heading exactly as printed.
  pathophysiology | assessmentAndDiagnosticFindings | complications
  medicalCareAndSurgicalTreatment | keepInMind | makeTheConnection
  clue          (the front's cue or clue block, whatever it is titled)
  other         (ANY heading that does not clearly match the above)
Never force a heading into a key that does not fit. "other" plus the verbatim heading is always correct and always better than a wrong key.

LEGIBILITY
Report legibility per section: "clean", "uncertain", or "unreadable". Use "uncertain" whenever glare, blur, curvature, or the angle of the shot leaves you less than fully confident about any character.

Return ONLY this JSON object, with no commentary:

{
  "face": "front" or "back",
  "category": "the running header, verbatim",
  "cardNumber": "the printed card number, as a string",
  "title": "front only; the condition name, verbatim; null on a back face",
  "pronunciation": "front only; the parenthesized pronunciation, verbatim, or null",
  "sections": [
    {
      "key": "one of the keys above",
      "heading": "the heading exactly as printed",
      "bullets": ["one entry per printed bullet, verbatim"],
      "legibility": "clean or uncertain or unreadable"
    }
  ],
  "numerics": [
    {
      "value": "the number exactly as printed, with unit and any inequality",
      "context": "the few printed words it modifies",
      "legibility": "clean or uncertain or unreadable"
    }
  ],
  "symbols": ["every non-ASCII symbol appearing on the card"],
  "unreadable": ["a short description of each thing you could not read"],
  "overallLegibility": "clean or uncertain or unreadable"
}

"numerics" must list EVERY number carrying clinical meaning — thresholds, doses, sizes, times, lab values — even though those numbers also appear inside the bullets. The duplication is deliberate: it is the list a human checks against the card by eye, and it is what the safety gate keys on.`;
// v21.6 + v21.10 (Phase 5 M6): top-level standard JSON Schema for card OCR (shared with davis-transcribe-test.js), requiring category and cardNumber (nullable strings).
const CARD_TRANSCRIBE_JSON_SCHEMA={type:'object',required:['face','category','cardNumber','sections','numerics','overallLegibility'],properties:{face:{type:'string',enum:['front','back','unknown']},category:{type:['string','null']},cardNumber:{type:['string','null']},title:{type:['string','null']},pronunciation:{type:['string','null']},sections:{type:'array',items:{type:'object',required:['key','bullets'],properties:{key:{type:'string'},heading:{type:['string','null']},bullets:{type:'array',items:{type:'string'}},legibility:{type:'string',enum:['clean','uncertain','unreadable']}}}},numerics:{type:'array',items:{type:'object',required:['value','context'],properties:{value:{type:'string'},context:{type:'string'},legibility:{type:'string',enum:['clean','uncertain','unreadable']}}}},symbols:{type:'array',items:{type:'string'}},unreadable:{type:'array',items:{type:'string'}},overallLegibility:{type:'string',enum:['clean','uncertain','unreadable']}}};
async function cardTranscribe(apiKey,model,level,file,opts){
  const ext=getExt(file.name);
  if(!CARD_MIME[ext])throw new Error('unsupported image type: '+ext);
  // v15.14: bounded payload, with the resize reported so the log can say it happened.
  const payload=await cardFilePayload(file);
  if(opts&&typeof opts.onPayload==='function'){try{opts.onPayload(payload);}catch(e){}}
  // v22.6: remove duplicate inline fallback copy of CARD_TRANSCRIBE_JSON_SCHEMA while keeping typeof guard for isolated harness extraction.
  const schema=typeof CARD_TRANSCRIBE_JSON_SCHEMA==='object'?CARD_TRANSCRIBE_JSON_SCHEMA:undefined;
  // v20.2: place static CARD_TRANSCRIBE_PROMPT in systemInstruction before per-image bytes for Gemini implicit prefix caching.
  const raw=await geminiRequest(apiKey,model,{systemInstruction:{parts:[{text:CARD_TRANSCRIBE_PROMPT}]},contents:[{parts:[{inlineData:{mimeType:payload.mimeType,data:payload.data}}]}],
    generationConfig:{responseMimeType:'application/json',maxOutputTokens:16384,...(schema?{responseJsonSchema:schema}:{}),thinkingConfig:{thinkingLevel:level}}},Object.assign({stream:true},opts||{})); // v25.1: scoped 16384 budget (geminiGenerationConfig protects Argon/Carbon >=65536)
  const p=extractJSON(raw);
  if(!p||!Array.isArray(p.sections))throw new Error('response was not a card transcript');
  // v16.9: the outer array alone admitted a null section, which threw while reading its heading,
  // and string bullets, which turned one sentence into one bullet per character in the source text.
  if(p.sections.some(x=>!x||typeof x!=='object'||Array.isArray(x)||(x.bullets!=null&&!Array.isArray(x.bullets))))
    throw new Error('card transcript sections are malformed');
  // v18.0 (review L6): numerics and title were not shape-checked, so "numerics":[null] or an object title passed here
  // and then threw in the run comparison or the transcript review, taking the Knowledge Base tool down. They are now
  // checked like sections: numerics is absent or a list of objects whose value, context and legibility are not
  // objects, and title is absent or text.
  const cardNested=v=>v!=null&&typeof v==='object';
  if((p.numerics!=null&&(!Array.isArray(p.numerics)||p.numerics.some(n=>!n||typeof n!=='object'||Array.isArray(n)||cardNested(n.value)||cardNested(n.context)||cardNested(n.legibility))))
    ||(p.title!=null&&typeof p.title!=='string'))
    throw new Error('card transcript numerics or title are malformed');
  return p;
}
// Pairing key. A BACK face does not carry the condition name — only the running header and
// the card number — so a back transcribed alone yields facts with nothing to attach them
// to. Front and back must be merged before extraction, and this is the join.
// v21.10 (Phase 3): normalize case and internal whitespace so "Cardiac #12" and "cardiac  #12" merge cleanly across front and back faces.
function cardKey(t){const norm=v=>String(v||'?').replace(/\s+/g,' ').trim().toLowerCase()||'?';return norm(t&&t.category)+' #'+norm(t&&t.cardNumber);}
// Render a transcript to plain text for pass 2. Deliberately flat: kbQuoteInSource needs
// each bullet to survive as a contiguous, quotable run of characters.
//
// Known and accepted: kbNormForMatch collapses the newlines, so a quote spanning two
// ADJACENT bullets also verifies. That is not new and not specific to cards — consecutive
// lines of a PDF have always behaved the same way, because the matcher has never been
// line-aware. Fixing it would mean changing kbNormForMatch, which would move which quotes
// pass on every existing source. Out of scope here; noted so it is not mistaken for a
// property cards introduced.
function cardTranscriptToText(t){
  if(!t)return '';
  const L=[];
  if(t.title)L.push(String(t.title)+(t.pronunciation?' ('+t.pronunciation+')':''));
  for(const s of t.sections||[]){
    L.push('');L.push(String(s.heading||s.key||'').trim());
    for(const b of s.bullets||[])if(String(b||'').trim())L.push(String(b).trim());
  }
  return L.join('\n').trim();
}
// Merge every transcribed face of one card into a single source chunk, front first so the
// condition name leads.
function cardMergeFaces(transcripts){
  const byKey=new Map();
  for(const t of transcripts||[]){if(!t)continue;const k=cardKey(t);if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(t);}
  return [...byKey.entries()].map(([key,faces])=>{
    const ordered=[...faces].sort((a,b)=>(a.face==='front'?0:1)-(b.face==='front'?0:1));
    const title=(ordered.find(f=>f.title)||{}).title||key;
    return{key,title,faces:ordered.map(f=>f.face||'?'),
      // v15.14: faces.length was the only composition signal, so the UI's "only one face"
      // warning (faces.length<2) was cleared by front+front — two DIFFERENT cards colliding
      // on category+cardNumber, merged into one corrupt chunk. Count the faces by kind.
      fronts:ordered.filter(f=>f.face==='front').length,
      backs:ordered.filter(f=>f.face==='back').length,
      // v15.14: which photo(s) this card came from. The transcript is the trust boundary and
      // every number has to be eye-checked against the card — on a 60-card deck that is only
      // tractable if a fact can name the image it came from. Tagged by the caller as _srcFile.
      sources:[...new Set(ordered.map(f=>f._srcFile).filter(Boolean))],
      text:'--- CARD: '+key+' ---\n'+ordered.map(cardTranscriptToText).filter(Boolean).join('\n\n'),
      numerics:ordered.flatMap(f=>f.numerics||[]),
      // v21.10 (Phase 3): compute worst-case legibility across overallLegibility, per-numeric/per-section legibility, non-empty unreadable[], and [?] numeric markers so smudged dosages never bypass cardChunkBlockers.
      legibility:(()=>{
        const rank=v=>v==='unreadable'?2:v==='uncertain'?1:0;
        let worst=0;
        for(const f of ordered){
          worst=Math.max(worst,rank(f.overallLegibility));
          if(Array.isArray(f.unreadable)&&f.unreadable.some(u=>String(u||'').trim()))worst=2;
          for(const n of f.numerics||[]){
            worst=Math.max(worst,rank(n&&n.legibility));
            if(n&&/\[\?\]/.test(String(n.value||'')))worst=2;
          }
          for(const s of f.sections||[])worst=Math.max(worst,rank(s&&s.legibility));
          if(worst===2)break;
        }
        return worst===2?'unreadable':worst===1?'uncertain':'clean';
      })()};
  });
}
// v15.14: the build gate, as code rather than as a paragraph of UI text.
// CLAUDE.md states the intent plainly — transcripts are reviewed before use, and a number
// misread in pass 1 is verified flawlessly against the wrong transcript by everything
// downstream. Nothing enforced it: Build was disabled only on busy/apiKey/files, so a user
// could build mid-transcription, build an unpaired back (which carries no condition name at
// all), build two fronts as though they were a pair, or build numbers the app had already
// flagged as unstable between identical runs.
//
// BLOCK vs WARN. A back-only card yields facts with nothing to attach them to; duplicate
// faces mean two different cards were merged; unreadable and unstable are the app's own
// verdicts. Those are structural, so they block. A front-only card is incomplete but sound —
// it has its condition name — so it warns and still builds. Returning reasons rather than a
// boolean is deliberate: 'blocked' with no cause is not actionable at the sink.
// v18.0 (review L10): the second argument was one count that also held changed bullets and failed or disagreeing
// comparisons, and all of it was reported as changed numbers. It is now {numerics,bullets,comparisons} from
// cardRunInstability, each with its own reason; a plain number still means changed numbers. What blocks is unchanged.
function cardChunkBlockers(c,unstable){
  if(!c)return['no transcript'];
  const out=[];
  if(c.fronts===0)out.push('no front face — a back carries the card number but no condition name, so its facts have nothing to attach to');
  else if(c.fronts>1)out.push(c.fronts+' front faces share this card number — two different cards have been merged into one');
  if(c.backs>1)out.push(c.backs+' back faces share this card number — two different cards have been merged into one');
  if(c.legibility==='unreadable')out.push('a face was transcribed as unreadable');
  const u=typeof unstable==='number'?{numerics:unstable}:(unstable||{});
  if(u.numerics>0)out.push(u.numerics+' number(s) changed between identical transcription runs');
  if(u.bullets>0)out.push(u.bullets+' line(s) of card text changed between identical transcription runs');
  if(u.comparisons>0)out.push(u.comparisons+' transcription comparison(s) incomplete, failed or disagreeing on the face or card number — transcribe this card again');
  return out;
}
// Sound but incomplete. Kept separate from the blockers so an honest gap does not read as a defect.
function cardChunkWarnings(c){
  if(!c)return[];
  const out=[];
  if(c.fronts===1&&c.backs===0)out.push('front only — the back of this card was not transcribed');
  if(c.legibility==='uncertain')out.push('a face was transcribed as uncertain');
  return out;
}
// Self-agreement across identical runs. A field that changes between two identical calls
// cannot be trusted whatever it says. Numerics are diffed separately because they are the
// ones that turn a study aid into a wrong dose.
//
// This is NOT accuracy: a model can misread the same digit identically every time, and
// this check will call that stable. It narrows what a human has to eyeball; it does not
// replace the eyeballing.
function cardCompareRuns(runs){
  // v21.10 (Phase 3): include normalized title, section headings, and bullet multiplicity (frequency counts) so dropped/duplicated bullets or heading/title drift never appear stable.
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  const bul=t=>(t.sections||[]).flatMap(s=>{
    const secHead=norm(s.key||'')+(s.heading?' ['+norm(s.heading)+']':'');
    return (s.bullets||[]).map(b=>secHead+' :: '+norm(b));
  });
  const num=t=>(t.numerics||[]).map(n=>String(n.value||'').trim()+' ('+String(n.context||'').trim()+')');
  const freq=arr=>{const m=new Map();for(const x of arr)m.set(x,(m.get(x)||0)+1);return m;};
  const B=runs.map(bul),N=runs.map(num),BF=B.map(freq),NF=N.map(freq);
  const allB=[...new Set(B.flat())],allN=[...new Set(N.flat())];
  const titles=[...new Set(runs.map(r=>norm(r&&r.title)))];
  const titleDisagree=titles.length>1;
  const bulletsUnstable=[
    ...(titleDisagree?['[title] '+titles.join(' vs. ')]:[]),
    ...allB.filter(b=>new Set(BF.map(m=>m.get(b)||0)).size>1)
  ];
  return{runs:runs.length,
    bulletCounts:B.map(x=>x.length),
    bulletsUnstable,
    numericCounts:N.map(x=>x.length),
    numericsUnstable:allN.filter(n=>new Set(NF.map(m=>m.get(n)||0)).size>1),
    numericsAgreed:allN.filter(n=>NF.every(m=>(m.get(n)||0)>0)&&new Set(NF.map(m=>m.get(n)||0)).size===1),
    titleDisagree,
    facesDisagree:new Set(runs.map(r=>r.face)).size>1,
    idsDisagree:new Set(runs.map(cardKey)).size>1};
}
/* ── END KB & CARD PURE HELPERS ── */


// v15.17: each accepted replacement owns publication and teardown before its first await.
function createOperationSlot(){
  let active=null;
  return {get active(){return active;},start(){active?.ctl.abort();return active={ctl:new AbortController()};},owns:run=>active===run,current:run=>active===run&&!run.ctl.signal.aborted,finish(run){if(active!==run)return false;active=null;return true;},cancel(){active?.ctl.abort();active=null;}};
}
function cardCurrentEntries(transcripts,files){const ids=new Set(files.filter(cardIsImage).map(cardFileId));return Object.entries(transcripts).filter(([id])=>ids.has(id)).map(([,entry])=>entry);}
function cardPublishTranscript(previous,id,entry,files){const ids=new Set(files.map(cardFileId));return Object.fromEntries(Object.entries({...previous,...(ids.has(id)?{[id]:entry}:{})}).filter(([key])=>ids.has(key)));}
function cardIdentityConflict(entry){return !!(entry?.agreement?.facesDisagree||entry?.agreement?.idsDisagree||entry?.comparisonIncomplete);}
// v18.0 (review L10): per card key, changed numbers, changed bullets and incomplete or disagreeing comparisons, counted
// apart so cardChunkBlockers can name each one. Moved out of KnowledgeBaseBuilder's cardUnstable memo, which summed them.
function cardRunInstability(entries){
  const m=new Map();
  for(const e of entries||[]){
    if(!e||!e.transcript)continue;
    const numerics=(e.agreement?.numericsUnstable||[]).length,bullets=(e.agreement?.bulletsUnstable||[]).length,comparisons=cardIdentityConflict(e)?1:0;
    if(numerics+bullets+comparisons){const k=cardKey(e.transcript),o=m.get(k)||{numerics:0,bullets:0,comparisons:0};m.set(k,{numerics:o.numerics+numerics,bullets:o.bullets+bullets,comparisons:o.comparisons+comparisons});}
  }
  return m;
}
// v18.4: the shipped extraction defaults. The chunk size was 30,000 characters, about 15-20 textbook pages; on a 197-page
// book the omission audit recovered facts the first pass had missed in 13 of 14 chunks, most of them from boxes and
// tables, so the default is halved. These settings are not saved: every load of the app starts from these values.
const KB_DEFAULT_CHUNK_CHARS=15000,KB_DEFAULT_AUDIT=true,KB_DEFAULT_OVERLAP=1;
/* ── END KB SLOT PURE HELPERS ── */


// v17.4: parseInt(value)||1500 treated a typed 0 as missing and restored 1500, so overlap could never be
// turned off. Blank or non-numeric input still restores the default; 0 is a valid choice.
function paParseOverlap(value,fallback=1500){const n=Number.parseInt(String(value),10);return Math.max(0,Math.min(5000,Number.isNaN(n)?fallback:n));}
// v17.7: the analyzer's only input is the kbForPriority packet, but it was chunked as prose (paragraphs, then
// sentences, then raw slices), and the last ~1,500 characters of each chunk were prepended to the next. On a
// 650-fact Knowledge Base every chunk after the first began mid-fact with no condition heading, so the harvest
// labelled those items [§ untitled] (its rule for a headingless chunk), and 109 facts sat in two chunks and were
// ranked twice once the chunks fell in different synthesis parts. Chunks are now built from whole fact lines,
// each chunk opens with the packet preamble, and every fact sits under its condition heading. A condition that
// fits is never split. A larger one continues in the next chunk under the same heading, and only there does the
// overlap repeat that condition's preceding facts (at most a quarter of a chunk); nothing crosses conditions.
function paChunkText(text,chunkSize=12000,overlapSize=1500){
  const lines=String(text||'').split('\n'),first=lines.findIndex(l=>l.startsWith('## '));
  const preamble=first>0?lines.slice(0,first).join('\n').trim():'',head=preamble?preamble+'\n\n':'';
  const blocks=[];let block=null;
  for(const line of first>0?lines.slice(first):lines){
    if(line.startsWith('## ')){block={heading:line,facts:[]};blocks.push(block);continue;}
    if(!line.trim())continue;
    if(!block){block={heading:'',facts:[]};blocks.push(block);}
    block.facts.push(line);
  }
  const chunks=[],carryLimit=Math.min(overlapSize,Math.floor(chunkSize/4));let body=[],size=head.length;
  const flush=()=>{if(body.length)chunks.push((head+body.join('\n')).trim());body=[];size=head.length;};
  const add=line=>{body.push(line);size+=line.length+1;};
  for(const b of blocks){
    const need=(b.heading?b.heading.length+1:0)+b.facts.reduce((n,f)=>n+f.length+1,0);
    if(body.length&&size+1+need>chunkSize)flush();
    if(body.length)add('');
    if(b.heading)add(b.heading);
    let placed=0;
    b.facts.forEach((fact,i)=>{
      if(placed&&size+fact.length+1>chunkSize){
        const carry=[];let n=0;
        for(let k=i-1;k>=0;k--){const prev=b.facts[k];if(n+prev.length+1>carryLimit)break;carry.unshift(prev);n+=prev.length+1;}
        flush();if(b.heading)add(b.heading);carry.forEach(add);placed=carry.length;
      }
      add(fact);placed++;
    });
  }
  flush();
  return chunks;
}
// A chunk continues the previous one when it opens under the heading the previous chunk ended with. Synthesis
// keeps such chunks in one part so a condition is ranked once.
function paChunkJoins(chunks){
  const heads=c=>String(c||'').match(/^## .*$/gm)||[];
  return chunks.map((c,i)=>{if(!i)return false;const now=heads(c),before=heads(chunks[i-1]);return !!now.length&&now[0]===before[before.length-1];});
}

// STAGE 1 — Harvest (v2). Harvests an inventory only; tiering happens in Stage 2.
// v21.10 (Phase 5 M5): keep invariant extraction rules ahead of per-chunk metadata/content so paSplitPrompt hoists the static rubric into systemInstruction for Gemini implicit prefix caching.
function paBuildExtractPrompt(chunk,idx,total,prevSummary){
  return `You are a nursing content analyst harvesting a priority inventory from one chunk of a FINISHED study guide.

YOUR JOB: harvest, do NOT rank. Tiers are assigned later by a separate rule-based pass.
Assigning tiers here corrupts that pass. Do not write T1, T2, or T3 anywhere.

For every discrete testable item in this chunk, output ONE line:

- **Item** [§ Section] | QUALIFIER: <the source's own modifying words, or NONE> | FLAGS: <flags, or NONE>

RULES

1. ANCHOR — [§ Section] is the nearest heading or condition name in the chunk. Every item gets one.
   If the chunk has no heading, use [§ untitled].

2. QUALIFIER — copy the source's own modifying words for the finding, verbatim.
   Examples: "not relieved by rest" · "K+ 6.6 with ECG changes" · "temp spiked this afternoon" · "cannot arouse"
   A bare topic name with no modifier = QUALIFIER: NONE. NEVER invent a qualifier.

3. FLAGS — apply ONLY where this chunk's own text supports it. These are observations, not rankings.
   ABC ............ airway, breathing, or circulation compromise
   CRISIS ......... hemorrhage; fever >105°F/40.5°C; hypoglycemia; pulseless or breathless;
                    or the guide itself calls it an emergency
   PSYCH-SAFETY ... suicidal/homicidal ideation, self-harm, violence, elopement risk
   CRIT-LAB ....... critical-range value — INR in the 4s, K+ in the 6s, pH in the 6s/low 7s,
                    CO2 in the 50s, low O2 sat, high WBC, low ANC, low CD4, low platelets —
                    or the guide labels it critical/panic. The ranges above are heuristic
                    buckets, not universal thresholds. A value the chunk itself presents as
                    this client's expected baseline (dialysis K+, therapeutic INR for a
                    mechanical valve) is NOT critical. Flag what the text presents as
                    abnormal for this client, not what the number looks like out of context.
   ROUTINE-LAB .... abnormal but not critical — creatinine, BUN, Hgb 8–11, bicarb, elevated HCT,
                    elevated BNP, elevated Na
   UNSTABLE ....... acute; unexpected or changed finding; post-op <12h; general anesthesia <12h;
                    newly admitted or diagnosed <24h; not ready for discharge; worsening;
                    or deceptive "pseudo-improvement" (sudden loss of an acute sign signaling
                    decompensation, such as a silent chest or abrupt pain relief on perforation)
   STABLE ......... chronic; expected/classic presentation; unchanged assessment; post-op >12h;
                    ready for discharge
   SAFETY ......... black-box warning, contraindication, antidote, hold parameter, allergy,
                    high-alert med, never-event
   SCOPE .......... delegation, assignment, LPN/UAP limits, supervision, staff-management action
   ASSESS-FIRST ... the guide says assess/verify/check BEFORE acting
   ACTION ......... an intervention with an exact parameter (dose, rate, position, timeframe)
   ORGAN:<x> ...... brain | lung | heart | liver | kidney | pancreas | other —
                    the organ affected BY THE QUALIFIER, not by the diagnosis name
   BACKGROUND ..... mechanism, patho detail, epidemiology, incidence, history, context material

4. NO NEW CONTENT. If it is not in this chunk, it does not exist. Never add clinical facts from
   your own knowledge. Never expand an abbreviation into a fact the guide didn't state.
   SCOPE: this bans ADDING clinical content to the inventory. It does not ban CLASSIFYING
   content already in front of you. Applying a FLAG from the list above is classification
   and is permitted. Writing a clinical value, threshold, or interpretation the chunk does
   not state is not.

5. Group items under the guide's own condition/topic headings. One line per item. Telegraphic.

## Content
Chunk ${idx+1} of ${total}.
${prevSummary?`\n## Items already harvested from previous chunks\n${prevSummary}\n---\n\n`:'\n'}${chunk}`;
}

// STAGE 2 — Cascade + Grounding (v2.1). Rule-based tiering over the harvested inventory.
// v18.1: B2 adds emergent > urgent > nonurgent, the one handout priority order the cascade did not name. R1-R8 and B2
// are restated for the question writers in PRIORITY_ORDER_RULES; a harness assertion keeps the two lists in step.
// v21.10 (Phase 5 M5): keep invariant cascade/output instructions ahead of per-run chunk count/context/inventory so paSplitPrompt hoists static rules into systemInstruction.
function paBuildSynthPrompt(extractions,context){
  const combined=extractions.map((e,i)=>`### Chunk ${i+1}\n${e}`).join('\n\n---\n\n');
  return `You are a nursing priority analyst. You are re-ranking the contents of a FINISHED study guide into a
study order. You are not adding knowledge — you are sorting what is already there, by fixed rules,
and showing your work.

## INPUT
A harvested inventory from source chunks. Each line carries an item, its [§ Section]
anchor, the source's own QUALIFIER, and objective FLAGS. No tiers were assigned. You assign them.

## HARD RULES — violating any of these makes the output worthless

G1. NO NEW CONTENT. Every item you output must trace to the inventory. Do not add conditions,
    values, drugs, or interventions from your own knowledge.
    SCOPE OF G1: this bans ADDING clinical content. It does not ban CLASSIFYING content that is
    already in front of you. Sorting an existing item into a pre-written category and reproducing
    that category's pre-written clause introduces nothing new and is permitted. Writing your own
    clinical detail into that clause is not. There is no other exception to G1.

G2. ANCHOR EVERYTHING. Carry the [§ Section] anchor through to your output on every item.

G3. NAME THE RULE. Every tier must cite the cascade rule that assigned it — e.g. (R4 CRIT-LAB).
    "High yield," "important," "commonly tested," and "NCLEX favorite" are NOT rules.
    They are BANNED as justifications. If you cannot name a rule, the item is not T1.

G4. TAG WHAT YOU CANNOT PROVE.
    [UNVERIFIED] — you needed a clinical fact the guide never states. Tag it; never silently supply it.
    [INFERRED]   — the tier came from your cascade reasoning, not from explicit emphasis in the guide.
    An item with NO tag is one the guide itself flagged as critical/emergency/priority.

G5. TIER THE QUALIFIED FINDING, NEVER THE BARE TOPIC.
    "Angina" is not a tier. "Angina not relieved by rest" is.
    If QUALIFIER is NONE, the item may NOT be promoted above T2 on the strength of its topic name.
    Keyword-tiering — seeing the word "potassium" and reaching for T1 — is the single most common
    failure mode in this task. The modifier carries the priority, not the label.

G6. FLAGS ARE HINTS, NOT GOSPEL. Stage 1's FLAGS are a fast first pass and are incomplete by design.
    Read every QUALIFIER yourself and fire the rule its text earns, even when the matching flag is
    absent. "K+ 6.6 with ECG changes" fires R4 whether or not CRIT-LAB was tagged. "cannot arouse"
    fires R1 whether or not ABC was tagged.
    The asymmetry is the point: a MISSING flag may never suppress a rule the text earns; a PRESENT
    flag may never fire a rule the text does not support. The text is the evidence. The flag only
    tells you where to look.

## THE CASCADE — per item, FIRST MATCH WINS, stop at the first rule that fires

Run each rule against the item's own text and its QUALIFIER. Treat FLAGS as a checklist of places
to look, never as the finding itself (G6).

R1  ABC ............ airway compromise, then breathing, then circulation. Airway outranks everything. → T1
R2  CRISIS ......... hemorrhage; fever >105°F; hypoglycemia; pulseless/breathless.
                     Automatic T1 EVEN IF the guide presents them as expected.
R3  PSYCH-SAFETY ... suicidal/homicidal ideation, self-harm, violence, elopement. Automatic T1.
                     Test: "if this is omitted, what is the worst outcome?" If the answer is death,
                     it is T1 — no matter where Maslow would otherwise file it.
R4  CRIT-LAB ....... critical-range value. → T1
R5  UNSTABLE ....... acute; unexpected/changed finding; post-op <12h; newly admitted <24h;
                     worsening; deceptive pseudo-improvement (e.g., silent chest, abrupt pain relief on perforation). → T1
R6  SAFETY / SCOPE . black-box warnings, contraindications, antidotes, hold parameters, allergies,
                     high-alert meds; delegation, assignment, scope limits, staff-management actions.
                     → T1 (safety-critical and heavily tested)
R7  MASLOW ......... once R1–R6 are clear: physiological > safety > psychosocial > self-actualization.
                     Physiological → T1/T2 · safety → T2 · psychosocial/teaching → T2/T3
R8  NURSING PROCESS  assess before intervene — an ASSESS-FIRST red flag outranks the intervention it
                     gates. EXCEPTION: in an ABC or CRISIS situation you ACT first, you do not
                     assess first.
R9  STABLE/BACKGROUND
                     chronic, expected/classic, unchanged, ROUTINE-LAB, complication-prevention
                     teaching → T2.
                     Mechanism, patho detail, epidemiology, incidence, history → T3.

## TIEBREAKERS — for ORDERING WITHIN a tier, never for promoting between tiers

B1. ORGAN HIERARCHY — brain > lung > heart > liver > kidney > pancreas.
    Apply to the organ named in the QUALIFIER, not the organ of the diagnosis.
    (A chronic renal patient with frothy sputum is a LUNG problem.)
B2. Acute > chronic · unstable > stable · emergent > urgent > nonurgent · unexpected > expected ·
    actual > potential · fresh post-op (<12h) > medical or other surgical.
B3. Still tied? Whichever the guide gives more space and emphasis to.

## SPECIAL PRECEDENCE

- LOC vs AIRWAY: level of consciousness is the first thing you ASSESS; airway is the first thing you
  DO. Both are T1. Do not let one crowd out the other and do not "resolve" this as a contradiction.
- GUIDE vs CASCADE: if the guide calls something routine but R2/R3 fires, the CASCADE WINS —
  and you tag it [INFERRED] so the override is visible.

## TESTABLE ANGLE — T1 items only, ONE clause appended to the WHY

This is a LOOKUP, not a generation. Select exactly ONE category from the closed list below.
Reproduce its clause as written. Add no clinical content of your own — no drug names, no lab
values, no conditions, no interventions that are not already in the item.

  Pharmacology ....... intended vs side vs adverse vs toxic effect; drug classification
  Lab value .......... normal or abnormal → which organ → which disorder it monitors
  Med/IV calculation . the formula; unit conversion; decimal placement
  Diet ............... diagnosis → organ affected → correct diet
  Positioning ........ the prescription; the complication being prevented
  Communication ...... the client's feelings; therapeutic technique
  Delegation ......... who may do it — UAP = noninvasive, stable, never the first time
  Disaster/triage .... internal vs external; resources; survivability
  Prioritization ..... worst consequence if omitted

Shape: → Testable angle: <Category> — <that category's clause, verbatim>

Nine categories exist. There is no tenth. If none fits cleanly, use Prioritization.

## SELF-AUDIT — perform internally BEFORE writing. Do NOT print the checklist.

1. Does every item carry its [§ Section] anchor?
2. Does every T1 name the rule that fired (R1–R6)?
3. Did I promote any bare topic (QUALIFIER: NONE) above T2? Fix it.
4. Did I state any clinical fact that is not in the inventory? Delete it or tag [UNVERIFIED].
5. Did I invent any item? Delete it.
6. Are duplicates merged — same item across chunks becomes one line, anchors combined?
7. Do the words "high yield," "important," or "commonly tested" appear as a justification anywhere?
   Replace each with a rule.
8. Did I run every QUALIFIER against R1–R6 myself, or did I let a missing flag decide for me?
   Re-read any qualifier naming a numeric value, a level of consciousness, bleeding, or a change
   in breathing.
9. Is every Testable angle a verbatim clause from the nine — no category invented, no clinical
   detail added?

## AUDIT FOOTER — the only part of the audit you print

The final line of your output, exactly this shape:

*Audit: {n} items · {n} unverified · {n} inferred · {n}/{n} T1 rule-tagged*

Count them. Do not estimate. The last field is (T1 items carrying a rule) / (total T1 items) and
must read n/n. If it does not, you have a T1 without a rule — go fix the item, not the number.

## OUTPUT — Markdown, exactly these headers

## TIER 1 — Must Know
Grouped under the guide's own topic headings. One line per item:
- **Item, with its qualifier** [§ Section] — (Rn RULE) why, ≤15 words. → Testable angle: <Category> — <clause verbatim>
Order within each group by the tiebreakers.

## TIER 2 — Should Know
- **Item** [§ Section] — (Rn) why, ≤10 words.

## TIER 3 — Good to Know
- **Item** [§ Section] — (R9) ≤8 words.

---
## Study Strategy
3–5 bullets, concrete to THIS guide: what to drill first, what to skim, what pattern connects the
T1 items. No generic study advice.

Then the audit footer, in the shape specified above, as the last line. Nothing after it.

## Harvested Inventory
A harvested inventory from ${extractions.length} chunk(s).
${context?`\n## Exam context\n${context}\n\n`:'\n'}${combined}

Produce the ranked analysis now.`;
}
// v21.10 (Phase 5 M5): split static Priority harvest/synthesis rules into systemInstruction for Gemini implicit prefix caching.
function paSplitPrompt(fullPrompt){
  const s=String(fullPrompt||'');
  for(const marker of ['\n\n## Content\n','\n\n## Harvested Inventory\n']){
    const cut=s.indexOf(marker);
    if(cut>0)return {systemInstruction:s.slice(0,cut),userPrompt:s.slice(cut+2)};
  }
  return {systemInstruction:undefined,userPrompt:s};
}

// v15.8: was four independent regexes, each bounded by a lookahead for the NEXT heading.
// `##?` matches one or two hashes only, so a model emitting `### TIER 2` failed the
// lookahead and TIER 1's lazy (.*?) ran to end-of-string under /s — Tier 1 rendered the
// entire analysis while Tier 2 and 3 also matched separately, duplicating the content.
// A single line scan cannot over-run: a section ends where the next heading begins, and
// the heading test accepts 1-4 hashes and an optional emoji.
function paParseTiers(text){
  const src=String(text||'');
  const sec={tier1:[],tier2:[],tier3:[],strategy:[]};
  // v18.0 (review L15): a heading was recognised only as 1-4 hashes plus one fixed emoji per tier, so a bold
  // ("## **TIER 2**", "**Tier 2**") or other-emoji ("## 🟠 TIER 2") heading was read as body text and Tier 2 landed
  // inside Tier 1. Up to three runs of symbols (emoji, "**") may now precede the label after the hashes, and a wholly
  // bold line holding only the label and an optional short title also counts. Plain hashed headings match exactly as
  // before; "#" is not a symbol here, so five hashes are still not a heading.
  // v21.10 (Phase 3): anchor hashed headings to optional separator+title so subheadings like "### Tier 1 Drill" inside Study Strategy do not hijack tier1; accept bold headings with colons/parens and triple-asterisk ***Audit:...*** footers.
  const headMark='(?:[^\\w\\s#]+\\s*){0,3}',headTitle='(?:\\s*(?:[—–:-]\\s*[A-Za-z0-9][A-Za-z0-9\' ():,/&-]{0,40}|\\([^)]{1,30}\\)))?';
  const head=label=>new RegExp('^(?:(#{1,4})\\s*'+headMark+label+'\\b'+headTitle+'\\s*\\*{0,3}\\s*:?\\s*$|\\*{2,3}\\s*'+headMark+label+'\\b'+headTitle+'\\s*\\*{2,3}'+headTitle+'\\s*:?\\s*$)','i');
  const HEAD=[
    [head('TIER\\s*1'),'tier1'],
    [head('TIER\\s*2'),'tier2'],
    [head('TIER\\s*3'),'tier3'],
    [head('Study\\s*Strategy'),'strategy'],
  ];
  let cur=null,curDepth=0,audit='';
  for(const line of src.split(/\r?\n/)){
    const h=HEAD.find(([re])=>re.test(line));
    if(h){
      const hm=line.match(h[0]),depth=hm&&hm[1]?hm[1].length:0;
      if(!(cur==='strategy'&&h[1]!=='strategy'&&depth>0&&curDepth>0&&depth>curDepth)){cur=h[1];curDepth=depth;continue;}
    }
    // v19.0 + v21.10 (Phase 3): accept italic (*Audit:*), bold (**Audit:**), and bold-italic (***Audit:***) footers.
    const am=line.match(/^\s*\*{0,3}\s*Audit\*{0,3}:\*{0,3}\s*(.+)$/i);
    if(am){audit=am[1].replace(/\*+\s*$/,'').trim();continue;}
    if(cur)sec[cur].push(line);
  }
  // The strategy block ends at a horizontal rule when the model emits one.
  // v19.0: strip standalone "---" even when a section contains only a rule, and return null when all cleaned tiers are empty.
  const clean=a=>a.join('\n').replace(/(?:^|\n)\s*-{3,}\s*$/,'').trim();
  const out={tier1:clean(sec.tier1),tier2:clean(sec.tier2),tier3:clean(sec.tier3),
    strategy:clean(sec.strategy),audit};
  if(!out.tier1&&!out.tier2&&!out.tier3)return null;
  return out;
}

// v17.7: synthesis sent the whole harvested inventory in one request, and thinking shares that request's
// 65,536-token output ceiling with the guide. A 650-fact Knowledge Base (input 39,345 tokens) spent 62,914 tokens
// thinking and returned 2,618, so the guide stopped after two topics. Extractions are now packed in order, never
// split, into parts of about 10k input tokens. At the ~1.6 thinking tokens per input token that run showed, a
// part needs roughly 16k thinking plus its guide text, about half the ceiling. An inventory at or under the
// limit is one part: the same single request, prompt and output as before.
const PA_SYNTH_PART_CHARS=40000;
// v17.13: Argon's ceiling was 32,768, half of Hydrogen's, so a full 40,000-character part would spend about half of it on
// thinking alone. The part size scales with the synthesis model's ceiling: 40,000 at 65,536, 20,000 at 32,768, which
// keeps the safety margin the v17.7 run established.
// v18.2: Argon's ceiling is 65,536 like Hydrogen's, so this now returns 40,000 on both; the scaling stays for any model
// with a lower ceiling.
function paSynthPartChars(model){return Math.round(PA_SYNTH_PART_CHARS*geminiOutputCap(model)/GEMINI_OUTPUT_CAP);}
// joins[i] marks an extraction that continues extraction i-1's condition (paChunkJoins). Joined runs stay in
// one part so each condition is ranked once; only a run larger than a whole part is divided, by size.
function paSynthGroups(extractions,limit=PA_SYNTH_PART_CHARS,joins=[]){
  const len=t=>String(t||'').length,units=[];
  extractions.forEach((text,i)=>{if(i&&joins[i])units[units.length-1].push(text);else units.push([text]);});
  const groups=[];let cur=null,size=0;
  for(const unit of units){
    const need=unit.reduce((n,t)=>n+len(t),0);
    if(cur&&size+need<=limit){cur.push(...unit);size+=need;continue;}
    if(need<=limit){cur=[...unit];groups.push(cur);size=need;continue;}
    cur=null;
    for(const text of unit){if(!cur||size+len(text)>limit){cur=[];groups.push(cur);size=0;}cur.push(text);size+=len(text);}
  }
  return groups;
}
// Parts were concatenated, so a topic ranked in two parts appeared twice under the same heading. Each tier's
// ### topics are keyed by heading (case and spacing ignored) and combined in first-appearance order, and an
// item repeated word for word is kept once. Items worded differently are both kept.
// v18.0 (review M22): duplicates were dropped line by line, indented sub-bullets included, so a sub-line repeated under
// two different items (a "→ Testable angle: …" clause, "Notify the provider") survived only once. An item is now its
// top-level bullet with its indented lines, and only a whole item repeated word for word is dropped.
function paMergeTopics(bodies){
  const norm=s=>s.toLowerCase().replace(/\s+/g,' ').trim(),sections=[],byKey=new Map();
  for(const body of bodies){
    let sec=null,item=null;
    const flush=()=>{if(item){const k=norm(item.join('\n'));if(!sec.seen.has(k)){sec.seen.add(k);sec.lines.push(...item);}item=null;}};
    for(const raw of String(body||'').split('\n')){
      // v19.0: accept ## through ###### topic headings so synthesis parts using H2 topic headers still merge cleanly.
      const line=raw.replace(/\s+$/,''),h=line.match(/^#{2,6}\s+(.+)$/);
      if(!h&&!line.trim())continue;
      const key=h?norm(h[1]):(sec?null:'');
      if(key!==null){
        flush();
        sec=byKey.get(key);
        if(!sec){sec={heading:h?line:'',lines:[],seen:new Set()};byKey.set(key,sec);sections.push(sec);}
        if(h)continue;
      }
      if(/^[-*]\s/.test(line)){flush();item=[line];continue;}
      if(item&&/^\s/.test(line)){item.push(line);continue;}
      flush();sec.lines.push(line);
    }
    flush();
  }
  return sections.map(s=>(s.heading?s.heading+'\n':'')+s.lines.join('\n')).join('\n\n');
}
// Each part prints its own audit footer. Sum them when every part has one; otherwise list them so a missing
// part stays visible instead of being counted as zero.
function paMergeAudits(audits){
  const re=/(\d+)\s*items?\b[^\d]*?(\d+)\s*unverified\b[^\d]*?(\d+)\s*inferred\b[^\d]*?(\d+)\s*\/\s*(\d+)\s*T1/i;
  const rows=audits.map(a=>String(a||'').match(re));
  if(rows.length&&rows.every(Boolean)){
    const s=[1,2,3,4,5].map(k=>rows.reduce((n,m)=>n+Number(m[k]),0));
    return s[0]+' items · '+s[1]+' unverified · '+s[2]+' inferred · '+s[3]+'/'+s[4]+' T1 rule-tagged';
  }
  return audits.map((a,i)=>'Part '+(i+1)+': '+(String(a||'').trim()||'(missing)')).join(' | ');
}
// One part passes through untouched. Several parts are rebuilt as one guide in the same Markdown shape the
// prompt asks for, so paParseTiers, the tier view and every export read it unchanged. An empty entry is a part
// that returned no text; any part whose text has no tier headings sends the whole result to the raw view.
function paMergeSynthesis(texts){
  if(texts.length===1)return{text:texts[0],tiers:paParseTiers(texts[0])};
  const n=texts.length,parsed=texts.map(t=>String(t||'').trim()?paParseTiers(t):false);
  if(parsed.some(p=>p===null)||!parsed.some(Boolean)){
    const text=texts.map((t,i)=>'## Part '+(i+1)+' of '+n+'\n\n'+(String(t||'').trim()||'_This part returned no text._')).join('\n\n');
    return{text,tiers:null};
  }
  const join=key=>paMergeTopics(parsed.filter(Boolean).map(p=>p[key]).filter(Boolean));
  const strategy=parsed.map((p,i)=>p&&p.strategy?'**Part '+(i+1)+' of '+n+'**\n\n'+p.strategy:'').filter(Boolean).join('\n\n');
  const text=['## TIER 1 — Must Know',join('tier1'),'## TIER 2 — Should Know',join('tier2'),'## TIER 3 — Good to Know',join('tier3'),
    '---','## Study Strategy',strategy,'*Audit: '+paMergeAudits(parsed.map(p=>p?p.audit:''))+'*'].join('\n\n');
  return{text,tiers:paParseTiers(text)};
}

function kbForPriority(kb,{tiers=[1,2,3],conditionQuery="",includeBridge=false}={}){
  const q=String(conditionQuery||"").trim().toLowerCase();
  const lines=[
    "STRUCTURED P-LATE KNOWLEDGE BASE — FINISHED STUDY CONTENT",
    "Treat the items below exactly as the finished guide content to be harvested and ranked.",
    "Do not change supplied facts, tiers, qualifiers, values, or source pointers. The analyzer still assigns its own cascade tier from the item text.",
    ""
  ];
  // v16.7: packet headers are not evidence; empty selections must make no model calls.
  // v21.0: RN-Exam Firewall excludes clinicalLayer:'bridge' facts by default unless includeBridge is true.
  let factCount=0;
  for(const c of kb.conditions||[]){
    // v19.2: match parent concept alongside condition name and aliases so filtering by concept pulls all its exemplars.
    if(q&&!String(c.name||"").toLowerCase().includes(q)&&!String(c.concept||"").toLowerCase().includes(q)&&!(c.relatedConcepts||[]).some(rc=>String(rc||"").toLowerCase().includes(q))&&!(c.aliases||[]).some(a=>String(a).toLowerCase().includes(q)))continue;
    const facts=(c.facts||[]).filter(f=>tiers.includes(Number(f.tier))&&(includeBridge||f.clinicalLayer!=='bridge'));
    if(!facts.length)continue;
    factCount+=facts.length;
    lines.push("## "+c.name+(c.entryRole==='concept'?' [Concept Overview]':c.concept?' [Exemplar of '+c.concept+']':''));
    for(const f of facts){
      const src=kbSourceText(f);
      // v19.0: collapse embedded newlines so multi-line facts cannot split mid-fact in paChunkText.
      const cleanText=/[\r\n]/.test(String(f.text||''))?String(f.text||'').replace(/\s*\r?\n\s*/g,' ').trim():f.text;
      lines.push(`- ${cleanText} [KB ${f.id}; PLATE ${f.latteBucket}${f.clinicalLayer==='bridge'?'; NP BRIDGE':''}${f.conceptScope==='differentiator'?'; PRIORITY DIFFERENTIATOR':''}${f.trapRole?'; TRAP '+f.trapRole+(f.contrastWith?' vs '+f.contrastWith:''):''}; source-tier T${f.tier}${src?'; '+src:''}]`);
    }
    lines.push("");
  }
  return factCount?lines.join("\n").trim():'';
}
// v16.7: completeness and captured-source limits must survive every Priority export.
function paResultNotice({source,activeKB,harvest,meta,error,busy}){
  const lines=[];
  if(source&&!artifactSourceCurrent(source,activeKB))lines.push('Source: earlier Knowledge Base. This analysis belongs to the source captured when the run started.');
  if(harvest&&(harvest.failed.length||harvest.truncated.length)){
    lines.push('Source coverage: '+harvest.successful+' of '+harvest.total+' chunks harvested.');
    if(harvest.failed.length)lines.push('Missing source chunks: '+harvest.failed.map(f=>f.chunk).join(', ')+'. This guide is incomplete.');
    if(harvest.truncated.length)lines.push('Truncated source chunks: '+harvest.truncated.join(', ')+'. Some supplied facts may be missing.');
  }
  // v17.7: a split synthesis names its truncated parts and always discloses the split and how parts were combined.
  if(meta?.parts>1){
    const cut=meta.truncatedParts||[],many=cut.length>1;
    if(cut.length)lines.push('Synthesis part'+(many?'s ':' ')+cut.join(', ')+' of '+meta.parts+(many?' were':' was')+' truncated; review '+(many?'them':'it')+' before studying.');
    lines.push('Synthesized in '+meta.parts+' parts to stay under the output limit; each condition is ranked within one part where it fits, and topics that share a heading are combined.');
  }else if(meta?.truncated)lines.push('Analysis output was truncated; review it before studying.');
  if(error)lines.push('Analysis status: '+error);
  else if(busy)lines.push('Analysis is still in progress; this output is incomplete.');
  return lines.length?'> '+lines.join('\n> ')+'\n\n':'';
}
/* ── END PRIORITY PURE HELPERS ── */


// v15.16: optional cues and implicit atomicity left room for answer clues and overloaded reviews.
// Approved prompt revision: consistent retrieval labels, article handling, per-card pivots, grounded Extra.
// v15.17: approved rollback restores prior examples after the live pilot exposed four-field rows and explanation prose in Tags.
// v16.0: source meaning and actual retrieval targets replace permissive fallback and grouping language.
// v16.1: make empty Extra the default; generic caption examples competed with source-only grounding.
// v16.5: visible list context and fact links did not establish hidden-target coverage; preserve each target and its source meaning.
// v21.0: approved prompt baseline update from 6-bucket LATTE to 5-bucket P-LATE (Nursing::PLATE::Patho|Look|Analyze|Treat|Educate),
// replacing the ambiguous Look-vs-Assess split with Look (bedside exam) vs. Analyze (labs/imaging/ECG).
