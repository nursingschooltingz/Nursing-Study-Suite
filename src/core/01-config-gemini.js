// v21.10 (Phase 1): guard React destructuring so a blocked React CDN does not throw ReferenceError after bootFail already rendered.
const {useState,useRef,useCallback,useEffect,useMemo,createContext,useContext}=window.React||{createContext:()=>({Provider:()=>null})};

// ── Recommended per-tool profiles (Auto mode) ──
// Starting points synthesized from the model-routing discussion, NOT measured results.
// 'hydrogen'/'neon' resolve against whatever is typed in the Hydrogen/Neon model fields, so
// these stay correct when model names change. Every value is user-editable.
const TOOL_PROFILE_DEFAULTS={
  // v21.9: Syllabus + lecture slide inventory & exam-trap brief for 01 · Course Analyzer (grounded, non-pruning sweep).
  courseAnalyzer:{m:'hydrogen',lv:'medium'}, // syllabus + lecture slides -> conservative KB Focus brief
  // v22.1: upgraded Knowledge · extract default from medium to high — extraction is completeness-critical and benefits from deeper reasoning; saved overrides still win until Reset to recommended.
  knowledge:{m:'hydrogen',lv:'high'},        // extraction — completeness-critical
  knowledgeAudit:{m:'hydrogen',lv:'medium'}, // omission audit — comparison task
  // v15.12: reading printed text off a photograph is transcription, not reasoning. Low
  // thinking, and Hydrogen — the constraint is legibility, which more deliberation does not
  // improve. Raise it only if measured output drifts between identical runs.
  cardTranscribe:{m:'hydrogen',lv:'low'},    // flashcard photo -> verbatim transcript
  priorityHarvest:{m:'hydrogen',lv:'low'},   // stage-1 inventory — same default v14 hardcoded
  // v21.10: migrated second slot from Argon medium to Gemini 4 Neon high (Neon's native default, 65,536-token sync cap, full low/medium/high/xhigh support).
  priority:{m:'neon',lv:'high'},             // stage-2 R1–R9 cascade, needs rule evaluation
  // v16.2: paired exports showed fewer shared-index gap bundles with Medium; saved overrides still win.
  anki:{m:'hydrogen',lv:'medium'},           // recommended Anki Auto profile
  nclex:{m:'hydrogen',lv:'medium'},          // parsing existing Q&A out of messy PDF text
  // v21.10: upgraded second slot from Argon high to Gemini 4 Neon high for multi-cue stem/distractor synthesis.
  nclexgen:{m:'neon',lv:'high'},             // distractor plausibility + multi-cue synthesis
  // v21.10: upgraded second slot from Argon high to Gemini 4 Neon high (65,536-token sync cap + xhigh optional).
  cases:{m:'neon',lv:'high'},                // unfolding clinical reasoning + strict grounding
  // v15.7: originally defaulted to the first slot (now Hydrogen), not the second slot (then 3.1 Pro).
  // That was a COST decision, not a quality one: the audit runs once per MCQ, and a real
  // free-tier key exhausted its 3.1 Pro allowance after ~26 calls.
  // v17.14 -> v21.10: the shipped default is now Neon at high (upgraded from Argon at high). The cost reason assumed a free-tier key;
  // on a paid key the quality choice applies, and the only measured audit configuration
  // (2026-08-20: ten fixture items, three runs, zero verdict flips) was 3.1 Pro at high, which Neon replaces.
  itemAudit:{m:'neon',lv:'high'},            // NEIA item-quality review of a rendered item
  // v19.2: Anki-to-Gizmo chunk formatting is strict verbatim cleaning (no clinical synthesis), so Hydrogen · low avoids over-thinking rewrites and minimizes cost across multi-chunk decks.
  gizmo:{m:'hydrogen',lv:'low'},             // Anki -> Gizmo verbatim tab-separated chunk formatter
};
const PROFILE_ROWS=[
  {id:'courseAnalyzer',label:'Course Analyzer'},
  {id:'knowledge',label:'Knowledge · extract'},
  {id:'knowledgeAudit',label:'Knowledge · audit'},
  {id:'cardTranscribe',label:'Knowledge · card OCR'},
  {id:'priorityHarvest',label:'Priority · harvest'},
  {id:'priority',label:'Priority · synthesis'},
  {id:'anki',label:'Anki'},
  {id:'nclex',label:'NCLEX · extract'},
  {id:'nclexgen',label:'NCLEX · generate'},
  {id:'cases',label:'Case studies'},
  // v15.7: ONE audit row, not one per source tool. The payload is a rendered item and the
  // prompt is criterion text; neither differs by which tool authored the item. Two rows
  // would be two places to drift.
  {id:'itemAudit',label:'Item quality · audit'},
  {id:'gizmo',label:'Import to Gizmo'},
];

/* ═══════════════════════════════════════════════════════
   SHARED CONFIG CONTEXT
   ═══════════════════════════════════════════════════════ */
// v17.3: the model names and manual thinking settings were the only configuration that did not
// survive a reload; the Auto switch and the profile table already did. Saved values are validated
// field by field and fall back to these defaults. The measurement tools read the shipped defaults
// from this object (tools/repo-checks.js).
const MODEL_SETTINGS_KEY='latte_model_settings_v1';
// v20.2: the first slot ships on Gemini 4 Hydrogen (hydrogenModel / hydrogenLevel), and THINKING_LEVELS adds xhigh.
// v21.10: the second slot upgrades from Argon (gemini-4-argon) to Gemini 4 Neon (neonModel / neonLevel, default high, supports low/medium/high/xhigh).
// Schema v3 migrates untouched v2 default 'gemini-4-argon' -> 'gemini-4-neon' while preserving custom user-typed model IDs and explicit thinking levels.
const MODEL_SETTINGS_SCHEMA_VERSION=3;
const MODEL_SETTINGS_DEFAULTS=Object.freeze({hydrogenModel:'gemini-4-hydrogen',neonModel:'gemini-4-neon',thinkingMode:false,hydrogenLevel:'low',neonLevel:'high'});
const THINKING_LEVELS=Object.freeze(['low','medium','high','xhigh']);
const MODEL_ID_RE=/^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function loadModelSettings(storage,defaults=MODEL_SETTINGS_DEFAULTS){
  const out={...defaults};let saved=null;
  try{saved=JSON.parse(storage.getItem(MODEL_SETTINGS_KEY)||'null');}catch(e){saved=null;}
  if(!saved||typeof saved!=='object'||Array.isArray(saved))return out;
  const ver=Number(saved.schemaVersion)||0;
  const needsV3Migration=ver<MODEL_SETTINGS_SCHEMA_VERSION;
  for(const key of ['hydrogenModel','neonModel'])if(typeof saved[key]==='string'&&MODEL_ID_RE.test(saved[key]))out[key]=saved[key];
  // v21.10: migrate pre-v21.10 second-slot saves (argonModel -> neonModel); upgrade untouched default 'gemini-4-argon' to 'gemini-4-neon' while preserving custom user IDs.
  if(needsV3Migration&&!(typeof saved.neonModel==='string'&&MODEL_ID_RE.test(saved.neonModel))&&typeof saved.argonModel==='string'&&MODEL_ID_RE.test(saved.argonModel)&&saved.argonModel!=='gemini-4-argon')out.neonModel=saved.argonModel;
  // v17.13 + v20.2 + v21.10: carry explicit second-slot thinking level from argonLevel (schemaVersion < 3) or proLevel (schemaVersion < 2) when migrating.
  if(needsV3Migration&&!THINKING_LEVELS.includes(saved.neonLevel)){
    if(THINKING_LEVELS.includes(saved.argonLevel))out.neonLevel=saved.argonLevel;
    else if(ver<2&&THINKING_LEVELS.includes(saved.proLevel))out.neonLevel=saved.proLevel;
  }
  for(const key of ['hydrogenLevel','neonLevel'])if(THINKING_LEVELS.includes(saved[key]))out[key]=saved[key];
  // v21.10 + v24.0: Neon & Hydrogen support low/medium/high/xhigh; clamp xhigh -> high for Argon or Carbon on either slot.
  if(/argon|carbon/i.test(out.neonModel)&&out.neonLevel==='xhigh')out.neonLevel='high';
  if(/argon|carbon/i.test(out.hydrogenModel)&&out.hydrogenLevel==='xhigh')out.hydrogenLevel='high';
  if(typeof saved.thinkingMode==='boolean')out.thinkingMode=saved.thinkingMode;
  return out;
}
function saveModelSettings(storage,settings){
  if(!storage||typeof storage.setItem!=='function')return;
  const clean=loadModelSettings({getItem:()=>JSON.stringify(settings)});
  // v21.10 (Phase 1+4): catch quota/SecurityError writes and skip redundant localStorage writes when the serialized value already matches.
  try{const raw=JSON.stringify({...clean,schemaVersion:MODEL_SETTINGS_SCHEMA_VERSION});if(typeof storage.getItem!=='function'||storage.getItem(MODEL_SETTINGS_KEY)!==raw)storage.setItem(MODEL_SETTINGS_KEY,raw);}catch(e){}
}

const ConfigCtx=createContext();
function useConfig(){return useContext(ConfigCtx);}

// Shared, project-level LATTE knowledge base. Existing tools remain independent;
// consumers can opt into this source without changing their established prompts.
const KnowledgeCtx=createContext();
function useKnowledge(){return useContext(KnowledgeCtx);}
// v21.10 (Phase 4): split stable KB data/actions from frequently changing persistence/registry state so background tabs skip re-renders on save ticks and artifact registration while isolated fixtures providing only KnowledgeCtx fall back cleanly.
const KnowledgeDataCtx=createContext(null);
function useKnowledgeData(){return useContext(KnowledgeDataCtx)||useContext(KnowledgeCtx);}
const EMPTY_LATTE_KB={
  metadata:{course:'',exam:'',createdAt:'',schemaVersion:'1.0'},
  sources:[],conditions:[],medications:[],diagnostics:[],scoringTools:[],formulas:[],contradictions:[]
};

// Shared Fact Inspector state. One selected fact ID drives a read-only drawer that can be
// opened from any fact-* reference across the suite. Kept separate from KnowledgeCtx so a
// fact-tag click never re-renders every KB consumer.
const FactInspectorCtx=createContext(null);
function useFactInspector(){return useContext(FactInspectorCtx);}
// v21.10 (Phase 4): stable Fact Inspector callbacks context so opening/closing the drawer never re-renders every mounted FactTag.
const FactInspectorActionsCtx=createContext(null);
function useFactInspectorActions(){return useContext(FactInspectorActionsCtx)||useContext(FactInspectorCtx);}
// v19.2: KnowledgeCtx carries stable publishAnkiDeck while AnkiDeckCtx exposes the live deck only to GizmoImporter, avoiding extra AnkiGenerator or KB-consumer re-renders and keeping standalone Anki fixtures zero-config.
const AnkiDeckCtx=createContext(null);
function useAnkiDeck(){return useContext(AnkiDeckCtx);}
// v21.9: KnowledgeCtx carries stable sendCourseBriefToKb while CourseBriefCtx exposes the synced syllabus/slide brief only to KnowledgeBaseBuilder, avoiding unrelated tab re-renders.
const CourseBriefCtx=createContext(null);
function useCourseBrief(){return useContext(CourseBriefCtx);}

// Indexed KB lookup: id -> {condition, fact}. Normalizes case once so opening the inspector
// is O(1) instead of scanning every condition's facts on each click.
function buildFactIndex(kb){
  const map=new Map();
  // v18.4: medication, diagnostic and scoring-tool facts resolve too (kbFactView); only condition facts did before.
  // v19.0: skip facts with empty/missing IDs so an empty factId lookup never resolves to an id-less fact.
  for(const condition of kbFactView(kb).conditions)
    for(const fact of condition.facts||[]){
      const id=String(fact&&fact.id||'').trim().toLowerCase();
      if(id)map.set(id,{condition,fact});
    }
  return map;
}
function findFactById(index,factId){const id=String(factId||'').trim().toLowerCase();return index&&id?index.get(id)||null:null;}

// Compact, shared registry of generated artifacts, so the inspector can answer "Used in".
// Only lightweight indexes live here (id + factIds + a short label); full bodies stay in
// their own component/tab state.
// NOT PERSISTED, deliberately. kbNormalizeImported re-keys every fact id on load, so a
// registry restored across a KB rebuild would point at the wrong facts and show confident,
// wrong provenance. Persisting this safely needs content-derived fact ids (or a KB
// fingerprint that invalidates the registry); until then it is session-scoped.
const EMPTY_ARTIFACT_REGISTRY={schemaVersion:'1.0',ankiNotes:[],nclexQuestions:[],caseStudies:[]};
// Upsert by id, unioning factIds. Used where outputs ACCUMULATE (cases): generating a second
// case must not erase the first one's provenance. Regenerating Anki cards or NCLEX batches
// replaces the visible output, so those kinds keep replace semantics — merging there would
// leave "Used in" pointing at cards that no longer exist in the UI.
function mergeArtifactEntries(existing,incoming){
  const map=new Map((existing||[]).map(i=>[i.id,i]));
  for(const item of incoming||[]){
    const prev=map.get(item.id);
    map.set(item.id,prev?{...prev,...item,factIds:[...new Set([...(prev.factIds||[]),...(item.factIds||[])])]}:item);
  }
  return[...map.values()];
}
function getFactUsage(registry,factId){
  const id=String(factId||'').trim().toLowerCase();
  if(!id||!registry)return{anki:[],nclex:[],cases:[]};
  const hit=arr=>(arr||[]).filter(item=>(item.factIds||[]).some(x=>String(x||'').trim().toLowerCase()===id));
  return{anki:hit(registry.ankiNotes),nclex:hit(registry.nclexQuestions),cases:hit(registry.caseStudies)};
}

/* ═══════════════════════════════════════════════════════
   SHARED UTILITIES
   ═══════════════════════════════════════════════════════ */
function formatSize(b){return b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':(b/1048576).toFixed(1)+' MB';}
// v19.0: return '' when filename has no extension separator (instead of returning the whole filename).
function getExt(name){const s=String(name||''),i=s.lastIndexOf('.');return(i>0?s.slice(i+1):'').toLowerCase();}
// All markdown that reaches the DOM goes through this — marked does NOT sanitize HTML.
// v15.17: default sanitization admitted styles and auto-fetch media; study output needs only text markup.
// v21.10 (Phase 2): deep-freeze nested allowlist arrays so sanitizer policy tags/attributes cannot be mutated at runtime.
const STUDY_OUTPUT_POLICY=Object.freeze({
  ALLOWED_TAGS:Object.freeze(['h1','h2','h3','h4','h5','h6','p','br','hr','strong','em','b','i','u','s','del','blockquote','ul','ol','li','table','thead','tbody','tfoot','tr','th','td','caption','pre','code','sup','sub','a','div','span']),
  ALLOWED_ATTR:Object.freeze(['href','title','colspan','rowspan','scope','start','class']),
  ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,RETURN_DOM_FRAGMENT:true,
});
// v20.2 + v21.10 (Phase 4): allow safe typography plus exact N2A_OK_STYLE/N2A_NO_STYLE highlight properties (border-left, border-radius, background color/rgba) while strictly rejecting url(), expression(), var(), position, and z-index.
const N2A_SAFE_STYLE_PROP=/^(?:text-align|margin(?:-top|-bottom)?|padding(?:-top|-bottom)?|border-left|border-radius|background(?:-color)?|font-size|font-weight|font-style|line-height|color|opacity)$/i;
const N2A_SAFE_STYLE_VAL=/^[#a-zA-Z0-9.,% \t-]+$/;
const N2A_SAFE_COLOR_VAL=/^(?:#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+|1\.0+))?\s*\))$/i;
function n2aSanitizeStyle(raw){
  return String(raw||'').split(';').map(decl=>{
    const idx=decl.indexOf(':');if(idx<=0)return '';
    const prop=decl.slice(0,idx).trim().toLowerCase(),val=decl.slice(idx+1).trim();
    if(!N2A_SAFE_STYLE_PROP.test(prop)||!val||/\b(?:url|expression|javascript|import|var|image-set)\b/i.test(val))return '';
    if(prop==='background'||prop==='background-color'){if(!N2A_SAFE_COLOR_VAL.test(val))return '';}
    else if(!N2A_SAFE_STYLE_VAL.test(val)&&!(prop==='color'&&N2A_SAFE_COLOR_VAL.test(val)))return '';
    return prop+':'+val;
  }).filter(Boolean).join(';');
}
let _n2aStyleHookInstalled=false;
function ensureDomPurifyHooks(){
  if(_n2aStyleHookInstalled||typeof DOMPurify==='undefined'||typeof DOMPurify?.addHook!=='function')return;
  _n2aStyleHookInstalled=true;
  DOMPurify.addHook('uponSanitizeAttribute',(_node,data)=>{
    if(data&&data.attrName==='style'){
      const clean=n2aSanitizeStyle(data.attrValue);
      if(clean)data.attrValue=clean;else data.keepAttr=false;
    }
  });
}
ensureDomPurifyHooks();
function mdToSafeHtml(md){
  if(!DOMPurify||!DOMPurify.isSupported)throw new Error('The required HTML sanitizer is unavailable.');
  ensureDomPurifyHooks();
  const fragment=DOMPurify.sanitize(marked.parse(md||''),STUDY_OUTPUT_POLICY);
  for(const node of fragment.querySelectorAll('[class]')){
    if(node.tagName==='DIV'&&node.classList.contains('pagebreak'))node.setAttribute('class','pagebreak');
    else node.removeAttribute('class');
  }
  // v20.2: allow only explicit https?:// or fragment (#) hrefs on rendered study links, stripping file:// or custom URI schemes.
  for(const anchor of fragment.querySelectorAll('a[href]')){
    const href=String((typeof anchor.getAttribute==='function'?anchor.getAttribute('href'):anchor.attrs?.href)||'').trim();
    if(!/^(?:https?:\/\/|#)/i.test(href)){if(typeof anchor.removeAttribute==='function')anchor.removeAttribute('href');else if(anchor.attrs)delete anchor.attrs.href;}
  }
  // v17.3: a model-written link rendered as a live same-tab anchor, and one click replaced the
  // app with every unsaved artifact. Links open in a new tab with no opener; DOMPurify already
  // rejects javascript: and data: hrefs.
  for(const anchor of fragment.querySelectorAll('a[href]')){anchor.setAttribute('target','_blank');anchor.setAttribute('rel','noopener noreferrer');}
  const wrapper=document.createElement('div');wrapper.appendChild(fragment);return wrapper.innerHTML;
}
// navigator.clipboard requires a secure context. Under file:// or plain http:// it can be
// undefined or reject, which would silently break Copy buttons. Fall back to execCommand.
async function copyText(text){
  try{await navigator.clipboard.writeText(text);return true;}
  catch{
    // v19.0 + v21.10 (Phase 4): preserve activeElement and never reject so unawaited copy calls cannot trigger unhandled rejections.
    try{
      const prev=typeof document!=='undefined'?document.activeElement:null;
      const ta=typeof document!=='undefined'?document.createElement('textarea'):null;
      if(!ta)return false;
      try{
        ta.value=text;ta.style.position='fixed';ta.style.left='-9999px';
        document.body.appendChild(ta);ta.select();return Boolean(document.execCommand('copy'));
      }catch{return false;}
      finally{try{ta.remove();}catch{}try{prev&&prev.focus&&prev.focus();}catch{}}
    }catch{return false;}
  }
}
// A merged fact can carry several supporting sources — cite all of them, not just the first.
function formatFactCitation(fact){
  const sources=(fact.sources||[]).map(s=>`${s.filename||''}${s.location?` (${s.location})`:''}`).filter(Boolean).join('; ');
  // v19.0: include box/table/figure label and printed page provenance in copied citations when present.
  const prov=typeof kbProvenanceText==='function'?kbProvenanceText(fact):'';
  const tail=[sources,prov].filter(Boolean).join(' · ');
  return `"${fact.sourceQuote||fact.text||''}"${tail?` — ${tail}`:''}`;
}
// crypto.randomUUID requires a secure context. file:// and https:// are fine, but on a
// plain http:// host it is undefined and calling it throws — which would kill card
// parsing outright. Fall back to a collision-safe local id.
let _uidN=0;
function uid(){
  try{if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')return crypto.randomUUID();}catch(e){}
  return 'id-'+Date.now().toString(36)+'-'+(_uidN++).toString(36)+'-'+Math.random().toString(36).slice(2,8);
}



// PPTX text extraction. A .pptx is a ZIP of XML; slide text lives in <a:t> runs.
// Gemini's document understanding is PDF-centric — Office binary formats are not a
// documented inline_data type, so a deck sent as raw bytes can come back empty or
// error. Extracting client-side guarantees the slide content actually reaches the
// model, and preserves per-slide numbering so Source Pointers stay citable.
const _OOXML_A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
function _pptxAssertXml(doc){
  // v19.0: DOMParser returns a <parsererror> document on truncated/corrupt XML rather than throwing; fail explicitly instead of silently dropping slides or notes.
  if(doc&&typeof doc.getElementsByTagName==='function'&&doc.getElementsByTagName('parsererror').length)throw new Error('PPTX contains malformed XML. Repair the deck or convert it to PDF.');
  return doc;
}
function _pptxParseXml(xml){
  // v20.2: reject XML DTD/ENTITY declarations ("Billion Laughs" internal entity bombs) before DOMParser expands entities in memory.
  if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(String(xml||'')))throw new Error('PPTX XML contains a disallowed DOCTYPE or ENTITY declaration. Convert the deck to PDF.');
  return _pptxAssertXml(new DOMParser().parseFromString(xml,'application/xml'));
}
function _pptxRunText(xml,maxChars=PPTX_LIMITS.textChars) {
  const doc = _pptxParseXml(xml);
  let runs = doc.getElementsByTagNameNS(_OOXML_A_NS, 't');
  if (!runs || !runs.length) runs = doc.getElementsByTagName('a:t');
  const out = [];let chars=0;
  for (let i = 0; i < runs.length; i++) {
    // v16.7: DrawingML a:t is leaf text; nested runs duplicated descendants before the final limit.
    if(runs[i].firstElementChild)throw new Error('PPTX text runs contain nested markup. Repair the deck or convert it to PDF.');
    const t=(runs[i].textContent||'').trim();
    if(!t)continue;
    const extra=t.length+(out.length?1:0); // both slide and note joins use a one-character separator
    if(extra>maxChars-chars)throw new Error('PPTX extracted text exceeds the safe limit. Split the deck before importing.');
    chars+=extra;out.push(t);
  }
  return out;
}
function _zipNormalizePath(basePath,target){
  // v18.0 (review L1): an absolute OPC target ("/ppt/slides/slide1.xml") was appended to the source part's folder,
  // so its slide or speaker notes were not found and later slides were renumbered. A leading "/" now starts at the
  // package root; relative targets resolve exactly as before.
  // v19.0: ECMA-376 OPC Target attributes are URI references that may percent-encode characters (e.g. "slides/slide%201.xml")
  // while JSZip keys use decoded entry names ("ppt/slides/slide 1.xml"); decode percent-encoded path segments safely.
  const t=String(target||'').replace(/\\/g,'/');
  const base=t.startsWith('/')?[]:basePath.split('/');if(base.length)base.pop();
  for(const part of t.split('/')){
    if(!part||part==='.')continue;
    if(part==='..')base.pop();else{let seg=part;if(seg.includes('%'))try{seg=decodeURIComponent(seg);}catch(e){}base.push(seg);}
  }
  return base.join('/').replace(/^\//,'');
}
function _xmlElementsByLocalName(doc,name){
  return Array.from(doc.getElementsByTagName('*')).filter(el=>el.localName===name||el.nodeName.split(':').pop()===name);
}
function _relsMap(xml){
  const doc=_pptxParseXml(xml);const map=new Map();
  for(const rel of _xmlElementsByLocalName(doc,'Relationship'))map.set(rel.getAttribute('Id'),{target:rel.getAttribute('Target')||'',type:rel.getAttribute('Type')||''});
  return map;
}
// v16.7: eager ZIP strings allowed compressed decks to exhaust the tab before chunking.
const PPTX_LIMITS=Object.freeze({fileBytes:64*1024*1024,entries:10000,xmlBytes:4*1024*1024,totalBytes:32*1024*1024,slides:2000,textChars:4*1024*1024});
function pptxCheckAbort(signal){if(signal?.aborted)throw new DOMException('Aborted','AbortError');}
function pptxAwait(promise,signal){
  if(!signal)return promise;
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(fn,value)=>{if(done)return;done=true;signal.removeEventListener('abort',abort);fn(value);};
    const abort=()=>finish(reject,new DOMException('Aborted','AbortError'));
    // Observe the source promise even if cancellation wins during its creation.
    Promise.resolve(promise).then(value=>{if(signal.aborted)abort();else finish(resolve,value);},error=>finish(reject,error));
    if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
  });
}
// v21.11 (Option B / M7): native bounded ZIP Central-Directory parser + DecompressionStream('deflate-raw') reader replaces unmaintained jszip@3.10.1 and closes ZIP64/spoofed-EOCD gaps.
function _pptxZipEocdEntries(bytes){
  // v20.2: inspect the ZIP End-of-Central-Directory (EOCD) entry count in the file tail before reading the full archive.
  if(!(bytes instanceof Uint8Array)||bytes.length<22)return 0;
  const minPos=Math.max(0,bytes.length-65557);
  for(let pos=bytes.length-22;pos>=minPos;pos--){
    if(bytes[pos]===0x50&&bytes[pos+1]===0x4b&&bytes[pos+2]===0x05&&bytes[pos+3]===0x06){
      const commentLen=bytes[pos+20]|(bytes[pos+21]<<8);
      if(pos+22+commentLen===bytes.length)return bytes[pos+10]|(bytes[pos+11]<<8);
    }
  }
  return 0;
}
function _pptxParseZip(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<22)throw new Error('Invalid PPTX archive: missing ZIP end-of-central-directory record.');
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd=-1;
  const minPos=Math.max(0,bytes.length-65557);
  for(let pos=bytes.length-22;pos>=minPos;pos--){
    if(dv.getUint32(pos,true)===0x06054b50){
      const commentLen=dv.getUint16(pos+20,true);
      if(pos+22+commentLen===bytes.length){eocd=pos;break;}
    }
  }
  if(eocd<0)throw new Error('Invalid PPTX archive: missing ZIP end-of-central-directory record.');
  const diskNum=dv.getUint16(eocd+4,true),cdDisk=dv.getUint16(eocd+6,true);
  const diskEntries=dv.getUint16(eocd+8,true),totalEntries=dv.getUint16(eocd+10,true);
  const cdSize=dv.getUint32(eocd+12,true),cdOffset=dv.getUint32(eocd+16,true);
  if(diskNum===0xFFFF||cdDisk===0xFFFF||diskEntries===0xFFFF||totalEntries===0xFFFF||cdSize===0xFFFFFFFF||cdOffset===0xFFFFFFFF){
    throw new Error('PPTX uses unsupported ZIP64 archive features. Split the deck or convert it to PDF.');
  }
  if(diskNum!==0||cdDisk!==0)throw new Error('PPTX uses unsupported multi-disk ZIP archives. Convert the deck to PDF.');
  if(totalEntries>PPTX_LIMITS.entries||diskEntries>PPTX_LIMITS.entries)throw new Error('PPTX contains too many ZIP entries. Split the deck or convert it to PDF.');
  if(cdOffset+cdSize>eocd)throw new Error('Invalid PPTX archive: ZIP central directory is truncated or corrupted.');
  const files=Object.create(null),nameDecoder=new TextDecoder('utf-8'),cdEnd=cdOffset+cdSize;
  let off=cdOffset,seen=0;
  while(off<cdEnd){
    if(++seen>PPTX_LIMITS.entries)throw new Error('PPTX contains too many ZIP entries. Split the deck or convert it to PDF.');
    if(off+46>cdEnd||dv.getUint32(off,true)!==0x02014b50)throw new Error('Invalid PPTX archive: corrupted ZIP central directory entry.');
    const flags=dv.getUint16(off+8,true),method=dv.getUint16(off+10,true);
    const compSize=dv.getUint32(off+20,true),uncompSize=dv.getUint32(off+24,true);
    const nameLen=dv.getUint16(off+28,true),extraLen=dv.getUint16(off+30,true),commentLen=dv.getUint16(off+32,true);
    const localOffset=dv.getUint32(off+42,true);
    if(flags&1)throw new Error('PPTX is password-protected or encrypted and cannot be read.');
    if(compSize===0xFFFFFFFF||uncompSize===0xFFFFFFFF||localOffset===0xFFFFFFFF){
      throw new Error('PPTX uses unsupported ZIP64 archive entries. Split the deck or convert it to PDF.');
    }
    const nextOff=off+46+nameLen+extraLen+commentLen;
    if(nextOff>cdEnd)throw new Error('Invalid PPTX archive: truncated ZIP central directory entry.');
    const name=nameDecoder.decode(bytes.subarray(off+46,off+46+nameLen));
    if(name&&!name.endsWith('/'))files[name]={name,method,compSize,uncompSize,localOffset,bytes};
    off=nextOff;
  }
  return {files,count:seen};
}
async function pptxReadXml(entry,budget,signal){
  pptxCheckAbort(signal);
  if(!entry||!(entry.bytes instanceof Uint8Array))throw new Error('Invalid PPTX archive entry.');
  const bytes=entry.bytes,dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(entry.localOffset+30>bytes.length||dv.getUint32(entry.localOffset,true)!==0x04034b50){
    throw new Error('Invalid PPTX archive: corrupted local ZIP header.');
  }
  const lNameLen=dv.getUint16(entry.localOffset+26,true),lExtraLen=dv.getUint16(entry.localOffset+28,true);
  const dataStart=entry.localOffset+30+lNameLen+lExtraLen,dataEnd=dataStart+entry.compSize;
  if(dataEnd>bytes.length)throw new Error('Invalid PPTX archive: truncated ZIP member payload.');
  const raw=bytes.subarray(dataStart,dataEnd);
  // Count actual output bytes before decoding/DOM parsing; ZIP size headers are not trusted.
  if(entry.method===0){
    if(raw.length>PPTX_LIMITS.xmlBytes||raw.length>PPTX_LIMITS.totalBytes-budget.bytes){
      throw new Error('PPTX XML expansion exceeds the safe extraction limit. Split the deck or convert it to PDF.');
    }
    budget.bytes+=raw.length;
    return new TextDecoder('utf-8').decode(raw);
  }
  if(entry.method!==8){
    throw new Error('PPTX uses an unsupported ZIP compression method ('+entry.method+'). Re-save the deck in PowerPoint or convert it to PDF.');
  }
  if(typeof DecompressionStream!=='function'||typeof ReadableStream!=='function'){
    throw new Error('This browser lacks native ZIP decompression (DecompressionStream). Update your browser or convert the deck to PDF.');
  }
  const ds=new DecompressionStream('deflate-raw');
  const src=new ReadableStream({start(c){c.enqueue(raw);c.close();}});
  const reader=src.pipeThrough(ds).getReader();
  const chunks=[];let size=0,aborted=false;
  const onAbort=()=>{aborted=true;chunks.length=0;try{reader.cancel().catch(()=>{});}catch(e){}};
  signal?.addEventListener('abort',onAbort,{once:true});
  try{
    for(;;){
      if(aborted||signal?.aborted)throw new DOMException('Aborted','AbortError');
      const step=await reader.read();
      if(aborted||signal?.aborted)throw new DOMException('Aborted','AbortError');
      if(step.done)break;
      const chunk=step.value;
      if(!chunk||!chunk.length)continue;
      if(chunk.length>PPTX_LIMITS.xmlBytes-size||chunk.length>PPTX_LIMITS.totalBytes-budget.bytes){
        chunks.length=0;
        try{await reader.cancel();}catch(e){}
        throw new Error('PPTX XML expansion exceeds the safe extraction limit. Split the deck or convert it to PDF.');
      }
      size+=chunk.length;budget.bytes+=chunk.length;chunks.push(chunk);
    }
    if(aborted||signal?.aborted)throw new DOMException('Aborted','AbortError');
    const decoder=new TextDecoder('utf-8'),text=chunks.map(c=>decoder.decode(c,{stream:true}));
    text.push(decoder.decode());
    chunks.length=0;
    return text.join('');
  }catch(err){
    chunks.length=0;
    try{await reader.cancel();}catch(e){}
    if(aborted||signal?.aborted)throw new DOMException('Aborted','AbortError');
    throw err;
  }finally{
    signal?.removeEventListener('abort',onAbort);
    try{reader.releaseLock();}catch(e){}
  }
}
async function extractPptxText(file,{signal}={}) {
  pptxCheckAbort(signal);
  if(!Number.isFinite(file.size)||file.size>PPTX_LIMITS.fileBytes)throw new Error('PPTX exceeds the 64 MiB source limit. Split the deck or convert it to PDF.');
  if(typeof file.slice==='function'){
    const tailBlob=file.slice(Math.max(0,file.size-65557),file.size);
    if(tailBlob&&typeof tailBlob.arrayBuffer==='function'){
      const tailBuf=await pptxAwait(tailBlob.arrayBuffer(),signal);
      pptxCheckAbort(signal);
      const tailCount=_pptxZipEocdEntries(new Uint8Array(tailBuf));
      if(tailCount===0xFFFF)throw new Error('PPTX uses unsupported ZIP64 archive features. Split the deck or convert it to PDF.');
      if(tailCount>PPTX_LIMITS.entries)throw new Error('PPTX contains too many ZIP entries. Split the deck or convert it to PDF.');
    }
  }
  const ab=await pptxAwait(file.arrayBuffer(),signal);
  pptxCheckAbort(signal);
  if(!ab||ab.byteLength>PPTX_LIMITS.fileBytes)throw new Error('PPTX exceeds the 64 MiB source limit. Split the deck or convert it to PDF.');
  const zip=_pptxParseZip(new Uint8Array(ab));
  pptxCheckAbort(signal);
  const entries=Object.keys(zip.files),budget={bytes:0};
  if(entries.length>PPTX_LIMITS.entries)throw new Error('PPTX contains too many ZIP entries. Split the deck or convert it to PDF.');
  // v20.2: guard zip.files lookups with Object.prototype.hasOwnProperty so OPC targets like "toString" or "constructor" never resolve prototype properties.
  const hasZipEntry=name=>Boolean(name&&Object.prototype.hasOwnProperty.call(zip.files,name)&&zip.files[name]);
  const read=name=>pptxReadXml(zip.files[name],budget,signal);
  let slides=[];
  // PowerPoint presentation order is defined by presentation.xml relationships, not slide filenames.
  if(hasZipEntry('ppt/presentation.xml')&&hasZipEntry('ppt/_rels/presentation.xml.rels')){
    const presXml=await read('ppt/presentation.xml');
    const presDoc=_pptxParseXml(presXml);
    const rels=_relsMap(await read('ppt/_rels/presentation.xml.rels'));
    const references=_xmlElementsByLocalName(presDoc,'sldId');
    if(references.length>PPTX_LIMITS.slides)throw new Error('PPTX contains more than 2,000 slide references. Split the deck before importing.');
    slides=references.map(el=>{
      const rid=el.getAttribute('r:id')||el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
      const rel=rels.get(rid);return rel?_zipNormalizePath('ppt/presentation.xml',rel.target):null;
    }).filter(n=>hasZipEntry(n));
  }
  // Fallback for malformed decks. Repeated valid references retain presentation order.
  if(!slides.length)slides=entries.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>parseInt(a.match(/slide(\d+)/)[1])-parseInt(b.match(/slide(\d+)/)[1]));
  if (!slides.length) throw new Error('No slides found in "' + file.name + '" — is it a valid .pptx?');
  if(slides.length>PPTX_LIMITS.slides)throw new Error('PPTX contains more than 2,000 slides. Split the deck before importing.');
  let out = '';
  for (let i = 0; i < slides.length; i++) {
    pptxCheckAbort(signal);
    const slidePath=slides[i];
    // v16.7: reserve framing and earlier output before collecting or joining another slide.
    const marker='\n--- SLIDE ' + (i + 1) + ' ---\n';
    const remaining=PPTX_LIMITS.textChars-out.length-marker.length-1;
    if(remaining<0)throw new Error('PPTX extracted text exceeds the safe limit. Split the deck before importing.');
    const body = _pptxRunText(await read(slidePath),remaining).join('\n');
    // v19.0: derive the OPC .rels path from slidePath's own directory rather than hardcoding ppt/slides/_rels/.
    const slash=slidePath.lastIndexOf('/'),slideDir=slash>=0?slidePath.slice(0,slash+1):'',slideBase=slash>=0?slidePath.slice(slash+1):slidePath;
    const relPath=slideDir+'_rels/'+slideBase+'.rels';
    let notes = '';
    if(hasZipEntry(relPath)){
      const rels=_relsMap(await read(relPath));
      const noteRel=[...rels.values()].find(r=>/\/notesSlide$/i.test(r.type));
      const notesPath=noteRel?_zipNormalizePath(slidePath,noteRel.target):'';
      if(hasZipEntry(notesPath)){
        const prefix='\n[Speaker notes] ';
        const n=_pptxRunText(await read(notesPath),Math.max(0,remaining-body.length-prefix.length));
        if(n.length)notes=prefix+n.join(' ');
      }
    }
    const segment=marker+body+notes+'\n';
    if(segment.length>PPTX_LIMITS.textChars-out.length)throw new Error('PPTX extracted text exceeds the safe limit. Split the deck before importing.');
    out += segment;
  }
  pptxCheckAbort(signal);return out;
}





// Single core for ALL Gemini traffic: header auth, retry/backoff on 429/5xx,
// SAFETY detection, empty-response retry, thought-part filtering.
// Adjustable safety filters pinned to BLOCK_NONE. Docs (June 2026): these filters
// already default to Off for Gemini 2.5/3 models; pinning makes behavior deterministic
// across any model string. Medical-education content (dosages, self-harm assessment,
// abuse scenarios) is a classic false-positive source. Core-harm protections are
// built into the API and are NOT adjustable by this setting.
// v22.6: drop deprecated HARM_CATEGORY_CIVIC_INTEGRITY (removed from current Gemini API enum); keep the 4 active categories at BLOCK_NONE.
const SAFETY_SETTINGS=[
  {category:'HARM_CATEGORY_HARASSMENT',threshold:'BLOCK_NONE'},
  {category:'HARM_CATEGORY_HATE_SPEECH',threshold:'BLOCK_NONE'},
  {category:'HARM_CATEGORY_SEXUALLY_EXPLICIT',threshold:'BLOCK_NONE'},
  {category:'HARM_CATEGORY_DANGEROUS_CONTENT',threshold:'BLOCK_NONE'}
];

// Single core for ALL Gemini traffic. Pass onUpdate(fullTextSoFar) to stream via SSE;
// omit it for a standard request. Retry/backoff, SAFETY + prompt-block detection,
// empty-response retry, and thought-part filtering apply to both paths.
// Abortable delay. Retry backoff can be up to 60s (Retry-After), so a plain
// setTimeout would leave Cancel unresponsive for that whole window. Rejects with
// AbortError the instant the signal fires, and always detaches its listener.
const _sleep=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(new DOMException('Aborted','AbortError'));
  let onAbort=null;
  const done=fn=>()=>{clearTimeout(timer);if(onAbort&&signal)signal.removeEventListener('abort',onAbort);fn();};
  const finish=done(resolve);
  const timer=setTimeout(finish,ms);
  if(signal){onAbort=done(()=>reject(new DOMException('Aborted','AbortError')));signal.addEventListener('abort',onAbort,{once:true});}
});
// v15.14: how long to wait after a retryable failure. Named and lifted out of geminiRequest
// so it can be exercised against real 429 bodies instead of only in production.
//
// The Retry-After branch had never once fired. The generativelanguage v1beta endpoint does
// not send that header — it returns the wait inside the error BODY as a google.rpc.RetryInfo
// detail ("retryDelay":"37s"). So every 429 fell through to blind exponential backoff, which
// either over-waits or retries inside a still-closed per-minute window. The number was
// already in hand: the caller parses `err` three lines earlier and then discards it. Free-tier
// per-minute limits are the constraint this whole build is paced around (see the
// AUDIT_POOL_WIDTH note), so honouring the figure the API actually supplies is not cosmetic.
//
// v16.7: server hints are floors; clipping 120s to 60s retried inside the closed quota window.
function geminiRetryDelayMs(err,headers,attempt){
  const exp=Math.pow(2,attempt+1)*1000+Math.random()*1000;
  let headerMs=0;
  try{
    const value=String(headers?.get?.('retry-after')||'').trim();
    if(/^\d+(?:\.\d+)?$/.test(value))headerMs=Number(value)*1000;
    else if(value){const when=Date.parse(value);if(Number.isFinite(when))headerMs=Math.max(0,when-Date.now());}
  }catch(e){}
  const details=err?.error?.details;
  let infoMs=0;
  if(Array.isArray(details))for(const detail of details){
    if(!detail||!/RetryInfo$/.test(String(detail['@type']||'')))continue;
    const value=String(detail.retryDelay||'');
    if(/^\d+(?:\.\d{1,9})?s$/.test(value))infoMs=Math.max(infoMs,Number(value.slice(0,-1))*1000);
  }
  // Invalid/infinite hints cannot produce an overflowing browser timeout.
  return Math.max(Number.isFinite(headerMs)?headerMs:0,Number.isFinite(infoMs)?infoMs:0,exp);
}
// v15.17: an SSE line is not an event, and EOF alone never proves the artifact completed.
// v24.0: track scan offset so long single-frame SSE payloads parse in O(N) instead of O(N^2) rescanning from index 0.
function geminiSSEParser(onEvent){
  let buffer='',scanFrom=0,data=[],hasData=false;
  const line=s=>{
    if(s===''){if(hasData){const payload=data.join('\n');if(payload.trim())onEvent(payload);}data=[];hasData=false;return;}
    if(s[0]===':')return;
    const at=s.indexOf(':'),field=at<0?s:s.slice(0,at),value=at<0?'':s.slice(at+1).replace(/^ /,'');
    if(field==='data'){data.push(value);hasData=true;}
  };
  const feed=(text,final=false)=>{
    if(text)buffer+=text;
    let start=0;
    while(scanFrom<buffer.length){
      const ch=buffer.charCodeAt(scanFrom);
      if(ch===10||ch===13){
        if(ch===13&&scanFrom===buffer.length-1&&!final)break;
        const width=ch===13&&buffer.charCodeAt(scanFrom+1)===10?2:1;
        line(buffer.slice(start,scanFrom));
        start=scanFrom+width;scanFrom=start;
        continue;
      }
      scanFrom++;
    }
    if(start>0){buffer=buffer.slice(start);scanFrom-=start;}
    if(final&&buffer.length){line(buffer);buffer='';scanFrom=0;}
    if(final&&hasData)throw Object.assign(new Error('Incomplete SSE event at end of response.'),{incomplete:true});
  };
  return {feed};
}
// v17.13: geminiRequest now owns the output ceiling and the thinking rules, so no call site can send what the model
// refuses. The cap follows the model ID actually called, not the settings slot it was typed into.
// v18.2: Argon was capped at 32,768 on the belief that it refuses more on a non-streaming request. That came from a
// guide and was never checked on a real key. Google's Gemini API model page lists 65,536 as Argon's synchronous
// limit, and on 2026-10-14 a non-streaming generateContent call to gemini-4-argon with maxOutputTokens 65,536
// returned HTTP 200. The lower cap stopped reasoning-heavy Argon work (Priority synthesis has thought for 62,914
// tokens in one request) at half the allowed budget. Both caps are now 65,536; the per-model split stays so a model
// with a lower limit is a one-number change.
// v24.0 (owner-approved): raise Gemini 4 output cap from 65,536 to 131,072 (128K) so long-decode requests can cross
// the 65,536-token single-hop boundary transparently via FinishReason.CONTINUATION + continuationToken (up to 3 hops)
// without losing generateContent's store:false privacy opt-out (Interactions background:true requires store:true).
const GEMINI_OUTPUT_CAP=131072,NEON_OUTPUT_CAP=131072,ARGON_OUTPUT_CAP=131072;
function geminiIsNeon(model){return /neon/i.test(String(model||''));}
function geminiIsArgon(model){return /argon/i.test(String(model||''));}
function geminiIsCarbon(model){return /carbon/i.test(String(model||''));}
function geminiIsHydrogen(model){return /hydrogen/i.test(String(model||''));}
function geminiOutputCap(model){return geminiIsNeon(model)?NEON_OUTPUT_CAP:geminiIsArgon(model)?ARGON_OUTPUT_CAP:GEMINI_OUTPUT_CAP;}
// v17.13: Argon answers a thinkingBudget or a MINIMAL level with HTTP 400, and with no level it falls back to medium.
// v20.2: Gemini 4 Hydrogen supports low/medium/high/xhigh and defaults to high when thinkingLevel is omitted.
// v21.10: Gemini 4 Neon (gemini-4-neon) also supports low/medium/high/xhigh and defaults to high when thinkingLevel is omitted;
// require an explicit level on Hydrogen, Neon, Argon, and Carbon, allow xhigh on Hydrogen and Neon, refuse xhigh on Argon/Carbon, and clamp xhigh -> high on unknown custom models.
function geminiGenerationConfig(model,gc){
  const out=Object.assign({},gc),cap=geminiOutputCap(model),tc=out.thinkingConfig;
  const refuse=msg=>Object.assign(new Error(msg),{status:400,isFatal:true,retryable:false});
  const requestedCap=Number(out.maxOutputTokens);
  if(Number.isFinite(requestedCap)&&requestedCap>0){
    // Never cap Argon/Carbon at <=32K because their reasoning tokens share maxOutputTokens.
    const floor=(geminiIsArgon(model)||geminiIsCarbon(model))?Math.min(65536,cap):requestedCap;
    out.maxOutputTokens=Math.min(Math.max(requestedCap,floor),cap);
  }else{
    out.maxOutputTokens=cap;
  }
  if(tc!=null){
    if(typeof tc!=='object'||Array.isArray(tc))throw refuse('thinkingConfig must be an object.');
    if('thinkingBudget' in tc)throw refuse('thinkingBudget is never sent; set a thinking level of low, medium, high or xhigh instead.');
    if(!THINKING_LEVELS.includes(tc.thinkingLevel))throw refuse('Thinking level must be low, medium, high or xhigh (got '+String(tc.thinkingLevel)+').');
    if(geminiIsArgon(model)&&tc.thinkingLevel==='xhigh')throw refuse('Argon does not support thinking level xhigh; choose low, medium or high.');
    if(geminiIsCarbon(model)&&tc.thinkingLevel==='xhigh')throw refuse('Carbon does not support thinking level xhigh; choose low, medium or high.');
    // v21.10: Gemini 4 Hydrogen and Gemini 4 Neon accept xhigh natively; clamp xhigh to high on unknown custom models while preserving Argon/Carbon's explicit refusal.
    out.thinkingConfig=!(geminiIsHydrogen(model)||geminiIsNeon(model))&&tc.thinkingLevel==='xhigh'?{...tc,thinkingLevel:'high'}:{...tc};
  }else if(geminiIsNeon(model))throw refuse('Neon requests must name a thinking level; without one Neon falls back to high.');
  else if(geminiIsArgon(model))throw refuse('Argon requests must name a thinking level; without one Argon falls back to medium.');
  else if(geminiIsCarbon(model))throw refuse('Carbon requests must name a thinking level; without one Carbon falls back to medium.');
  else if(geminiIsHydrogen(model))throw refuse('Hydrogen requests must name a thinking level; without one Hydrogen falls back to high.');
  return out;
}
// v20.2: scrub echoed API keys and AIza... tokens from provider error messages and diagnostics metadata before UI or file export.
// v21.6: match >=8-char custom keys and URI-encoded keys so app and CLI secret scrubbing share one threshold.
// v24.0: also scrub active sessionStorage Gemini API key and NCLEX Pro passphrase so error boundaries and logs never leak secrets even when apiKey is omitted.
function redactApiSecrets(msg,apiKey){
  let out=String(msg??'');
  const scrub=secret=>{
    const s=typeof secret==='string'?secret.trim():'';
    if(s.length>=8){
      out=out.split(s).join('[REDACTED]');
      const enc=encodeURIComponent(s);
      if(enc!==s)out=out.split(enc).join('[REDACTED]');
    }
  };
  scrub(apiKey);
  try{
    if(typeof sessionStorage!=='undefined'&&sessionStorage&&typeof sessionStorage.getItem==='function'){
      scrub(sessionStorage.getItem('suite_key'));
      const pass=sessionStorage.getItem('suite_nclex_pass');
      if(typeof pass==='string'&&pass.trim().length>=4){
        const p=pass.trim();
        out=out.split(p).join('[REDACTED]');
        const ep=encodeURIComponent(p);
        if(ep!==p)out=out.split(ep).join('[REDACTED]');
      }
    }
  }catch{}
  return out.replace(/AIza[0-9A-Za-z_-]{20,}/g,'[REDACTED_GEMINI_KEY]');
}
function _geminiStoreScopeKey(apiKey,model){
  // Non-reversible FNV-1a fingerprint so switching from a free-tier key to a paid key re-enables store:false without keeping raw apiKey in module state.
  let h1=0x811c9dc5,h2=0x01000193;
  const s=String(apiKey||'')+'|'+String(model||'');
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);h1=Math.imul(h1^c,16777619)>>>0;h2=Math.imul(h2^(c+i),2246822519)>>>0;}
  return h1.toString(16)+':'+h2.toString(16);
}
async function geminiRequest(apiKey,model,body,{signal,retries=2,onUpdate,onMeta,timeoutMs=900000,stream=false}={}){
  // v21.10 (Phase 4): trim pasted leading/trailing whitespace from apiKey so x-goog-api-key never fails header validation or returns cryptic HTTP 400s.
  apiKey=typeof apiKey==='string'?apiKey.trim():String(apiKey||'').trim();
  body=Object.assign({},body,{safetySettings:SAFETY_SETTINGS}); // v15.14: never mutate the caller's body
  // v21.6 + v24.0: opt out of 55-day server-side prompt logging by default on paid projects (store:false);
  // track unsupported endpoints per (apiKey fingerprint, model) so switching keys re-enables store:false cleanly.
  const storeUnsupportedMap=geminiRequest._storeUnsupportedKeys||(geminiRequest._storeUnsupportedKeys=new Set());
  const storeScopeKey=_geminiStoreScopeKey(apiKey,model);
  if(body.store===undefined&&!geminiRequest._storeUnsupported&&!storeUnsupportedMap.has(storeScopeKey))body.store=false;
  body.generationConfig=geminiGenerationConfig(model,body.generationConfig||{});
  const cap=body.generationConfig.maxOutputTokens,jsonMode=body.generationConfig.responseMimeType==='application/json';
  const hasOnUpdate=typeof onUpdate==='function',streaming=hasOnUpdate||Boolean(stream);
  // Keep >=15 min inter-frame SSE timeout for 128K long-decode calls (cap > 65536) while tightening short-task streams to 180s.
  const streamIdleMs=cap>65536?timeoutMs:Math.min(timeoutMs,180000);
  // v18.0 (review L5): the model ID went into the URL unencoded. Settings now admit only MODEL_ID_RE IDs, which
  // encoding leaves unchanged; anything else can no longer alter the request path.
  const url=`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(String(model))}:${streaming?'streamGenerateContent?alt=sse':'generateContent'}`;
  const meta=m=>{if(typeof onMeta==='function')try{const safe=m&&typeof m.error==='string'?{...m,error:redactApiSecrets(m.error,apiKey)}:m;onMeta({...safe,model,maxOutputTokens:cap});}catch(e){}};
  // v22.6: separate per-call storeFallbackUsed from per-attempt retryingStoreFallback so a later dropped stream (finish===null) never bypasses Incomplete-response handling and returns undefined.
  let bestPartial='',storeFallbackUsed=false;
  const MAX_CONTINUATION_HOPS=3;
  // v24.0: preserve completed continuation hops across transient retries instead of discarding finished hop tokens back to hop 0.
  let committedText='',committedUsage=null,committedContHops=0,committedBody=body;
  const mergeUsage=(prev,next)=>{
    if(!next)return prev;
    if(!prev)return {...next};
    const sum=(a,b)=>(Number(a)||0)+(Number(b)||0);
    // v22.6 + v25.1: sum promptTokenCount & cachedContentTokenCount across continuation hops for billing parity (so cachedContentTokenCount never exceeds promptTokenCount) and record Hop 1's initialPromptTokenCount separately for context sizing.
    const initPrompt=prev.initialPromptTokenCount!==undefined?prev.initialPromptTokenCount:(Number(prev.promptTokenCount)||0);
    return {...prev,...next,
      initialPromptTokenCount:initPrompt,
      promptTokenCount:sum(prev.promptTokenCount,next.promptTokenCount),
      candidatesTokenCount:sum(prev.candidatesTokenCount,next.candidatesTokenCount),
      thoughtsTokenCount:sum(prev.thoughtsTokenCount,next.thoughtsTokenCount),
      cachedContentTokenCount:sum(prev.cachedContentTokenCount,next.cachedContentTokenCount),
      totalTokenCount:sum(prev.totalTokenCount,next.totalTokenCount)
    };
  };
  for(let attempt=0;attempt<=retries;attempt++){
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    const wd=new AbortController();let timedOut=false,timer=null,reader=null,readerDone=false,activeWaitMs=timeoutMs;
    let text=committedText,lastEmitted='',finish=null,blocked=null,usage=committedUsage,failure=null,retryDelay=null,result,contHops=committedContHops,activeBody=committedBody,retryingStoreFallback=false;
    const arm=(ms=timeoutMs)=>{activeWaitMs=ms;clearTimeout(timer);timer=setTimeout(()=>{timedOut=true;wd.abort();},ms);};
    const onOuterAbort=()=>wd.abort();
    if(signal)signal.addEventListener('abort',onOuterAbort,{once:true});
    arm(timeoutMs);
    try{
      // Each retry owns a fresh preview for the retried hop (clearing to committedText when resuming a continuation hop).
      if(hasOnUpdate&&attempt){onUpdate(committedText);lastEmitted=committedText;}
      // v21.10 (Phase 5 M6) + v25.1: transparently follow Gemini FinishReason.CONTINUATION + continuationToken hops (up to MAX_CONTINUATION_HOPS), preserving generationConfig.maxOutputTokens across hops per Gemini 4 long-decode spec.
      while(true){
        let hopFinish=null,hopContToken=null,hopUsage=null;
        reader=null;readerDone=false;arm(timeoutMs);
        const resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify(activeBody),signal:wd.signal});
        if(!resp.ok){
          const err=await resp.json().catch(()=>({})),rawMsg=String(err.error?.message||'API error '+resp.status);
          if(resp.status===400&&activeBody.store===false&&!storeFallbackUsed&&/\bstore\b/i.test(rawMsg)){
            if(storeUnsupportedMap.size>=32)storeUnsupportedMap.clear();
            storeUnsupportedMap.add(storeScopeKey);storeFallbackUsed=true;retryingStoreFallback=true;delete body.store;delete committedBody.store;delete activeBody.store;
            clearTimeout(timer);if(signal)signal.removeEventListener('abort',onOuterAbort);
            attempt--;failure=null;result=undefined;break;
          }
          const msg=redactApiSecrets(rawMsg,apiKey);
          const retryable=resp.status===429||resp.status===408||resp.status>=500;
          const e=Object.assign(new Error(msg),{status:resp.status,retryable,isFatal:!retryable});
          if(retryable)e.retryDelayMs=geminiRetryDelayMs(err,resp.headers,attempt);
          throw e;
        }
        const accept=d=>{
          if(!d||typeof d!=='object'||Array.isArray(d))throw Object.assign(new Error('Malformed SSE data object.'),{incomplete:true});
          // v18.0 (review L3): an {"error":...} object sent after the HTTP 200 (mid-stream) was ignored, so a 429 or 5xx
          // ended as a statusless "incomplete" response: no RetryInfo pacing, and geminiHaltsBatch could not stop the run.
          // It now fails with the same status, retryable and isFatal fields as an HTTP error; one without a code stays incomplete.
          // v19.0: also map canonical gRPC integer/string status codes (8 / RESOURCE_EXHAUSTED -> 429, 14 / UNAVAILABLE -> 503, etc.).
          if(d.error&&typeof d.error==='object'){
            const grpcMap={3:400,4:504,7:403,8:429,13:500,14:503,16:401,INVALID_ARGUMENT:400,DEADLINE_EXCEEDED:504,PERMISSION_DENIED:403,RESOURCE_EXHAUSTED:429,INTERNAL:500,UNAVAILABLE:503,UNAUTHENTICATED:401};
            const code=Number(d.error.code),status=(Number.isInteger(code)&&code>=400?code:0)||grpcMap[code]||grpcMap[String(d.error.status||'').toUpperCase()]||0,msg=redactApiSecrets(d.error.message||'API error '+(status||'in stream'),apiKey);
            if(!status)throw Object.assign(new Error(msg),{incomplete:true});
            const retryable=status===429||status===408||status>=500;
            const e=Object.assign(new Error(msg),{status,retryable,isFatal:!retryable});
            if(retryable)e.retryDelayMs=geminiRetryDelayMs(d,resp.headers,attempt);
            throw e;
          }
          if(d.promptFeedback?.blockReason)blocked=d.promptFeedback.blockReason;
          if(d.usageMetadata)hopUsage=d.usageMetadata;
          const c=d.candidates?.[0];
          if(typeof c?.finishReason==='string'&&c.finishReason&&c.finishReason!=='FINISH_REASON_UNSPECIFIED')hopFinish=c.finishReason;
          if(typeof c?.continuationToken==='string'&&c.continuationToken)hopContToken=c.continuationToken;
          if(c?.content?.parts){if(!Array.isArray(c.content.parts))throw Object.assign(new Error('Malformed response content parts.'),{incomplete:true});for(const p of c.content.parts)if(p&&p.text&&!p.thought)text+=String(p.text);}
        };
        // v21.6 + v24.0: route plain application/json responses to resp.json() even when body.getReader exists.
        // Keep the full timeoutMs (900s) armed while waiting for the FIRST SSE chunk (Gemini 4 Neon/Hydrogen high/xhigh
        // emits HTTP 200 SSE headers immediately, then thinks silently until the first frame); switch to streamIdleMs
        // (180s default, >=900s when cap > 65536) only after frames begin arriving.
        const isJsonCt=typeof resp.json==='function'&&/\bapplication\/json\b/i.test(String(resp.headers?.get?.('content-type')||''));
        if(streaming&&!isJsonCt&&(hasOnUpdate||resp.body?.getReader)){
          if(!resp.body?.getReader)throw Object.assign(new Error('Streaming response has no readable body.'),{incomplete:true});
          reader=resp.body.getReader();const dec=new TextDecoder('utf-8',{fatal:true});let lastEmit=0;
          const parser=geminiSSEParser(payload=>{
            if(payload.trim()==='[DONE]')return;
            let d;try{d=JSON.parse(payload);}catch(e){throw Object.assign(new Error('Malformed nonempty SSE data payload.'),{incomplete:true});}
            accept(d);
          });
          while(true){
            if(wd.signal.aborted)throw new DOMException('Aborted','AbortError');
            const {done,value}=await reader.read();if(done){readerDone=true;break;}
            arm(streamIdleMs);parser.feed(dec.decode(value,{stream:true}));
            const now=Date.now();if(hasOnUpdate&&text&&now-lastEmit>150){lastEmit=now;lastEmitted=text;onUpdate(text);}
          }
          parser.feed(dec.decode(),true);
          try{reader.releaseLock();}catch(e){}
          reader=null;
        }else accept(await resp.json());
        if(signal?.aborted)throw new DOMException('Aborted','AbortError');
        finish=hopFinish;usage=mergeUsage(usage,hopUsage);
        if(finish==='CONTINUATION'&&hopContToken&&contHops<MAX_CONTINUATION_HOPS){
          contHops++;
          // v25.1: preserve generationConfig.maxOutputTokens across continuation hops per Gemini 4 long-decode spec; omitting it reverts to the 65,536 default already spent on Hop 1.
          const nextGc={...(activeBody.generationConfig||{})};
          activeBody={...activeBody,generationConfig:nextGc,continuationToken:hopContToken};
          committedText=text;committedUsage=usage;committedContHops=contHops;committedBody=activeBody;
          continue;
        }
        break;
      }
      if(retryingStoreFallback)continue;
      if(finish==='SAFETY'||blocked){const e=new Error('Response blocked by safety filters'+(blocked?' (prompt: '+blocked+')':'.'));e.isFatal=true;throw e;}
      if(!finish)throw Object.assign(new Error('Incomplete response: the stream ended without finish metadata.'),{incomplete:true});
      // v15.17 + v21.10 (Phase 5 M6): accept STOP, MAX_TOKENS, and terminal CONTINUATION; reject other unsuccessful reasons.
      if(!['STOP','MAX_TOKENS','CONTINUATION'].includes(finish)){
        const blockedReason=['RECITATION','LANGUAGE','BLOCKLIST','PROHIBITED_CONTENT','SPII','MALFORMED_FUNCTION_CALL','IMAGE_SAFETY'].includes(finish);
        throw Object.assign(new Error((blockedReason?'Response stopped by the provider: ':'Unrecognized or unsuccessful finish reason: ')+finish),{incomplete:true,isFatal:blockedReason,finishReason:finish});
      }
      const isTrunc=finish==='MAX_TOKENS'||finish==='CONTINUATION';
      if(!text.trim()){
        if(isTrunc){const e=new Error('The model spent its whole output budget on thinking and returned nothing. Lower the Thinking Level for this tool, or reduce the input size.');e.isFatal=true;throw e;}
        throw Object.assign(new Error('Empty response from API.'),{retryDelayMs:2000});
      }
      // v17.13: JSON cut off at the ceiling was returned as if it were an answer, and each caller then failed to parse
      // it or, worse, parsed a fragment. It is now a failure, never retried, with the partial text kept as diagnostics.
      // Thinking tokens count against the same ceiling. Plain-text answers keep the partial return and truncated flag.
      if(isTrunc&&jsonMode){
        const think=usage?.thoughtsTokenCount||0;
        throw Object.assign(new Error('Output hit the '+cap.toLocaleString()+'-token ceiling before the JSON was complete'+(think?' (thinking used '+think.toLocaleString()+' tokens)':'')+'. Lower the Thinking Level for this tool, or reduce the input size.'),{isFatal:true,truncated:true,finishReason:finish});
      }
      if(hasOnUpdate){lastEmitted=text;onUpdate(text);}
      meta({attempt:attempt+1,status:isTrunc?'truncated':'complete',complete:!isTrunc,finishReason:finish,truncated:isTrunc,usage,...(contHops?{continuationHops:contHops}:{})});
      result=text;
    }catch(err){
      failure=err;
      // v19.0: flush any unthrottled trailing stream delta before failing, and retain the best partial text across retries.
      if(hasOnUpdate&&text&&text!==lastEmitted){try{onUpdate(text);}catch(e){}lastEmitted=text;}
      if(text)bestPartial=text;
      if(timedOut&&!signal?.aborted)failure=Object.assign(new Error('No response data for '+Math.round(activeWaitMs/1000)+'s — request timed out.'),{incomplete:true,retryable:true});
      if(signal?.aborted&&failure.name!=='AbortError')failure=new DOMException('Aborted','AbortError');
      // v20.2: never assign .message on AbortError or getter-only DOMException instances in strict mode unless redaction changed the string.
      if(failure&&typeof failure.message==='string'&&failure.name!=='AbortError'){
        const cleanMsg=redactApiSecrets(failure.message,apiKey);
        if(cleanMsg!==failure.message){try{failure.message=cleanMsg;}catch(e2){failure=Object.assign(new Error(cleanMsg),failure,{name:failure.name||'Error'});}}
      }
      failure.partialText=text||bestPartial;failure.attempt=attempt+1;
      meta({attempt:attempt+1,status:failure.name==='AbortError'?'interrupted':'incomplete',complete:false,incomplete:true,finishReason:finish,truncated:finish==='MAX_TOKENS'||finish==='CONTINUATION',usage,partialText:text,error:failure.message,httpStatus:failure.status});
      // v20.2: add uniform 0..999 ms jitter on network/timeout retries where no provider RetryInfo floor was returned.
      retryDelay=failure.retryDelayMs??(Math.pow(2,attempt+1)*1000+Math.floor((typeof Math.random==='function'?Math.random():0)*1000));
    }finally{
      // v15.17: close the attempt before backoff. Cleanup failures cannot replace its diagnostic.
      clearTimeout(timer);if(signal)signal.removeEventListener('abort',onOuterAbort);
      if(reader){if(!readerDone){wd.abort();try{await reader.cancel();}catch(e){}}try{reader.releaseLock();}catch(e){}}
      if(!wd.signal.aborted)wd.abort();
    }
    if(!failure)return result;
    if(failure.name==='AbortError'||failure.isFatal||attempt===retries)throw failure;
    // v16.7: show a long provider wait instead of silently retrying before its floor.
    if(retryDelay>60000){
      failure.name='RetryDeferredError';failure.retryDeferred=true;failure.retryAfterMs=retryDelay;
      failure.message='The provider requested a wait of '+Math.ceil(retryDelay/1000)+' seconds. No automatic retry was sent; wait before trying again. '+failure.message;
      throw failure;
    }
    await _sleep(retryDelay,signal);
  }
}

// v17.4: geminiRequest gives up on a provider wait longer than a minute (RetryDeferredError) and on a
// permanent HTTP failure, but every batch loop caught those as ordinary chunk failures and sent the next
// request half a second later: a 429 carrying a two-minute wait produced one failed request per remaining
// chunk, and the run then reported itself finished. One rule for every scheduler: cancellation, a deferred
// retry, an exhausted quota window (429 after the transport's own retries) and a permanent HTTP failure stop
// the run and keep what was already extracted; content failures without an HTTP status (malformed JSON, a
// safety block, an empty MAX_TOKENS answer) stay per-chunk, exactly as before.
function geminiHaltsBatch(e){return !!e&&(e.name==='AbortError'||e.retryDeferred===true||e.status===429||(e.isFatal===true&&!!e.status));}
async function callGemini(apiKey,model,parts,opts={}){
  // v15.14: options object. The old signature was TEN positional parameters, one of them
  // (useThinking) inert since v15 and kept only so existing call sites stayed valid — so
  // passing an onMeta meant filling three earlier slots with true/null/null placeholders.
  // The guard below makes a missed migration fail loudly and immediately instead of binding
  // a stray boolean to opts and silently losing every option after it.
  if(typeof opts!=='object'||opts===null||Array.isArray(opts))
    throw new Error('callGemini: pass an options object - the positional signature was removed in v15.14');
  const {thinkingLevel,signal,retries=2,onUpdate,onMeta,generationConfig,systemInstruction,stream}=opts;
  // generationConfig: optional per-request overrides (e.g. responseMimeType) so a call site
  // can opt in without forking the wrapper. NOTE: never set a JSON mime here globally —
  // Priority/Anki/NCLEXgen consume markdown / code-block / plain-text from this same wrapper.
  // v17.13: no maxOutputTokens here; geminiRequest sets the called model's ceiling (geminiOutputCap).
  const body={contents:[{parts}],generationConfig:Object.assign({},generationConfig||{})};
  // v20.2: support optional systemInstruction so static prompt prefixes sit at token 0 for Gemini implicit context caching.
  if(systemInstruction!=null)body.systemInstruction=typeof systemInstruction==='string'?{parts:[{text:systemInstruction}]}:systemInstruction;
  // The level is applied as given — it is no longer forced to 'low' when the Argon toggle is
  // off. cfg.thinkingLevel already resolves to the active model's level, so Hydrogen+medium/high/xhigh
  // is expressible.
  // v18.0 (review L2): a missing level was sent as 'low', so an Argon call without one ran at low instead of being
  // refused by geminiGenerationConfig. The level is now set only when given. Every caller passes one from a validated
  // profile row, settings value or tab control, so no current request changes.
  if(thinkingLevel!=null)body.generationConfig.thinkingConfig={thinkingLevel};
  return geminiRequest(apiKey,model,body,{signal,retries,onUpdate,onMeta,stream});
}

function extractJSON(text){
  const source=String(text||'');
  // Bounded root-truncation-aware JSON extractor:
  // - Tries ```json fences before untagged fences, rejecting truncated root JSON instead of descending into inner fragments.
  // - Preserves prose recovery (e.g. "Chunk [P1]: {\"ok\":1}" or "[1, First item\n{\"a\": 1}") via valid-JSON-prefix checks.
  // - Bounds scans (MAX_SCANS) and total character steps (MAX_STEPS) so pathological inputs never stall O(N^2).
  const ROOT_RE=/^(?:\{\s*(?:"|\})|\[\s*(?:\{|\[|"|\]|-?\d|true\b|false\b|null\b))/;
  const MAX_SCANS=64;
  const MAX_STEPS=Math.max(2000000,source.length*4);
  let scans=0,steps=0;

  const isValidJsonPrefix=(str,start)=>{
    const tokRe=/\s+|"(?:\\.|[^"\\\r\n])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?![.eE\d])|true\b|false\b|null\b|[{}\[\]:,]/y;
    let pos=start,afterVal=false;
    while(pos<str.length){
      if(++steps>MAX_STEPS)return false;
      tokRe.lastIndex=pos;
      const m=tokRe.exec(str);
      if(!m){
        const tail=str.slice(pos);
        if(!afterVal&&(/^"(?:\\.|[^"\\\r\n])*\\?$/.test(tail)||tail==='-'||/^-?(?:0|[1-9]\d*)(?:\.(?:\d+(?:[eE][+-]?\d*)?)?|[eE][+-]?\d*)?$/.test(tail)||'true'.startsWith(tail)||'false'.startsWith(tail)||'null'.startsWith(tail))){
          return true;
        }
        return false;
      }
      const tok=m[0];
      pos=tokRe.lastIndex;
      const c0=tok.charCodeAt(0);
      if(c0<=32)continue;
      if(tok==='{'||tok==='['){if(afterVal)return false;afterVal=false;}
      else if(tok==='}'||tok===']'){afterVal=true;}
      else if(tok===':'||tok===','){if(!afterVal)return false;afterVal=false;}
      else{if(afterVal)return false;afterVal=true;}
    }
    return true;
  };

  const scanFrom=(str,start)=>{
    if(++scans>MAX_SCANS)throw Object.assign(new Error('Malformed JSON.'),{budgetExceeded:true});
    let firstNonWs=start+1;
    while(firstNonWs<str.length&&str.charCodeAt(firstNonWs)<=32)firstNonWs++;
    const isRoot=ROOT_RE.test(str[start]+str.slice(firstNonWs,firstNonWs+16));
    const stack=[];let inStr=false,esc=false;
    for(let i=start;i<str.length;i++){
      if(++steps>MAX_STEPS)throw Object.assign(new Error('Malformed JSON.'),{budgetExceeded:true});
      const ch=str[i];
      if(esc){esc=false;continue;}
      if(inStr){if(ch==='\\')esc=true;else if(ch==='"')inStr=false;continue;}
      if(ch==='"'){inStr=true;continue;}
      if(ch==='{')stack.push('}');
      else if(ch==='[')stack.push(']');
      else if(ch==='}'||ch===']'){
        if(stack[stack.length-1]!==ch)throw Object.assign(new Error('Malformed JSON.'),{end:i});
        stack.pop();
        if(stack.length===0){try{return JSON.parse(str.substring(start,i+1));}catch(e){throw Object.assign(new Error('Malformed JSON.'),{end:i});}}
      }
    }
    if(isRoot&&isValidJsonPrefix(str,start))throw Object.assign(new Error('JSON truncated.'),{truncatedRoot:true});
    throw new Error('JSON truncated.');
  };

  const fences=[...source.matchAll(/```(json)?\s*([\s\S]*?)```/gi)];
  const orderedFences=[...fences.filter(f=>f[1]),...fences.filter(f=>!f[1])];
  for(const fence of orderedFences){try{return JSON.parse(fence[2].trim());}catch(e){}}
  let fenceTruncatedRoot=null;
  for(const fence of orderedFences){
    const fb=fence[2].trimEnd(),f0=fb.search(/[{[]/);
    if(f0>=0){
      try{return scanFrom(fb,f0);}
      catch(e){if(e.truncatedRoot&&!fenceTruncatedRoot)fenceTruncatedRoot=e;}
    }
  }
  if(fenceTruncatedRoot)throw fenceTruncatedRoot;

  const first=source.search(/[{[]/);
  if(first<0)throw new Error('No JSON found.');
  let failure,skipUntil=-1;
  const tried=new Set([first]);
  try{return scanFrom(source,first);}
  catch(e){
    if(e.truncatedRoot)throw e;
    failure=e;
    if(Number.isInteger(e.end))skipUntil=e.end;
  }
  for(const m of source.matchAll(/(?:^|\n)[ \t]*[{[]/g)){
    const at=m.index+m[0].length-1;
    if(at<=first||at<=skipUntil||tried.has(at))continue;
    if(scans>=MAX_SCANS||steps>=MAX_STEPS)break;
    tried.add(at);
    try{return scanFrom(source,at);}
    catch(e){
      if(e.truncatedRoot)throw e;
      if(e.budgetExceeded)break;
      if(Number.isInteger(e.end)&&e.end>skipUntil)skipUntil=e.end;
    }
  }
  for(const m of source.matchAll(/[{[]/g)){
    const at=m.index;
    if(at<=skipUntil||at<=first||tried.has(at))continue;
    if(scans>=MAX_SCANS||steps>=MAX_STEPS)break;
    tried.add(at);
    try{return scanFrom(source,at);}
    catch(e){
      if(e.truncatedRoot)throw e;
      if(e.budgetExceeded)break;
      if(Number.isInteger(e.end)&&e.end>skipUntil)skipUntil=e.end;
    }
  }
  throw failure;
}

