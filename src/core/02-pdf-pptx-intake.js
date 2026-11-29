// PDF text extraction (shared) — each File is parsed once and cached.
// v24.0 (Path 2): Upgraded to self-hosted pdfjs-dist 4.10.38 (>= 4.2.67, fixing CVE-2024-4367 at the library level)
// while preserving isEvalSupported:false unconditionally as defense-in-depth. Zero external CDN fetches:
// hosted PWA loads the same-origin content-hashed ESM worker (/assets/pdf.worker.<hash>.mjs), and the standalone
// offline HTML gunzips its embedded pdf.worker.min.mjs bytes into a same-origin Blob module worker.
let _pdfWorkerOwner=null;
const _pdfDocCache=new WeakMap(),_pdfLiveDocs=new Set(),_pdfLoadingTasks=new Set();
function pdfReleaseWorkerOwner(owner){
  if(!owner||owner.closed)return;
  owner.closed=true;owner.controller.abort();
  try{if(owner.pdfWorker)owner.pdfWorker.destroy();}catch(e){}
  try{if(owner.worker)owner.worker.terminate();}catch(e){}
  if(owner.url){try{URL.revokeObjectURL(owner.url);}catch(e){}owner.url=null;}
}
function pdfWorkerReady(worker,signal){
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);
      worker.removeEventListener('message',onMessage);worker.removeEventListener('error',onError);
      signal.removeEventListener('abort',onAbort);error?reject(error):resolve();};
    const onMessage=event=>{const data=event.data||{};if(data.action==='ready'&&data.sourceName==='worker'&&data.targetName==='main')finish();};
    const onError=()=>finish(new Error('Bundled PDF worker could not start.'));
    const onAbort=()=>finish(new Error('PDF worker initialization was cancelled.'));
    const timer=setTimeout(()=>finish(new Error('Bundled PDF worker startup timed out.')),15000);
    worker.addEventListener('message',onMessage);worker.addEventListener('error',onError);
    signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();
  });
}
async function _pdfDecodeEmbeddedWorkerBytes(){
  const b64=typeof window!=='undefined'?window.__SUITE_PDF_WORKER_GZ_B64__:'';
  if(!b64||typeof b64!=='string')return null;
  const bin=atob(b64);
  const gz=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)gz[i]=bin.charCodeAt(i);
  if(typeof DecompressionStream!=='function')throw new Error('Browser lacks DecompressionStream needed to unpack embedded PDF worker.');
  const ds=new DecompressionStream('gzip');
  const w=ds.writable.getWriter();
  w.write(gz).catch(()=>{});
  w.close().catch(()=>{});
  return new Response(ds.readable).arrayBuffer();
}
function pdfEnsureVerifiedWorker(){
  if(_pdfWorkerOwner)return _pdfWorkerOwner.promise;
  const owner={controller:new AbortController(),closed:false,worker:null,pdfWorker:null,url:null,promise:null};
  _pdfWorkerOwner=owner;
  owner.promise=(async()=>{
    const sameOriginUrl=typeof window!=='undefined'&&typeof window.__SUITE_PDF_WORKER_URL__==='string'?window.__SUITE_PDF_WORKER_URL__:'';
    if(sameOriginUrl){
      if(owner.closed||owner!==_pdfWorkerOwner)throw new Error('PDF worker initialization was cancelled.');
      owner.worker=new Worker(sameOriginUrl,{type:'module'});
    }else{
      const bytes=await _pdfDecodeEmbeddedWorkerBytes();
      if(!bytes)throw new Error('Bundled PDF worker is unavailable. Rebuild or reload the page.');
      if(owner.closed||owner!==_pdfWorkerOwner)throw new Error('PDF worker initialization was cancelled.');
      owner.url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
      owner.worker=new Worker(owner.url,{type:'module'});
    }
    await pdfWorkerReady(owner.worker,owner.controller.signal);
    if(owner.closed||owner!==_pdfWorkerOwner)throw new Error('PDF worker initialization was cancelled.');
    owner.pdfWorker=new pdfjsLib.PDFWorker({port:owner.worker});
    await owner.pdfWorker.promise;
    return owner.pdfWorker;
  })().catch(error=>{pdfReleaseWorkerOwner(owner);if(_pdfWorkerOwner===owner)_pdfWorkerOwner=null;throw error;});
  return owner.promise;
}
const MAX_PDF_BYTES=150*1024*1024;
// v20.2: enforce isEvalSupported:false unconditionally on every PDF.js document descriptor (defense-in-depth for CVE-2024-4367).
function pdfSafeDocParams(params){return Object.assign({},params,{isEvalSupported:false});}
function getPdfDoc(file){
  // v20.2: enforce a 150 MB PDF intake ceiling before reading the file into an ArrayBuffer.
  if(Number.isFinite(file?.size)&&file.size>MAX_PDF_BYTES)return Promise.reject(new Error((file.name||'PDF')+' exceeds the 150 MB PDF limit. Split the PDF into chapters before opening.'));
  const cached=_pdfDocCache.get(file);
  if(cached&&cached.owner===_pdfWorkerOwner&&!cached.disposed)return cached.promise;
  const workerPromise=pdfEnsureVerifiedWorker();
  const entry={owner:_pdfWorkerOwner,disposed:false,task:null,promise:null};
  entry.promise=Promise.all([file.arrayBuffer(),workerPromise]).then(([ab,worker])=>{
    if(ab&&ab.byteLength>MAX_PDF_BYTES)throw new Error((file?.name||'PDF')+' exceeds the 150 MB PDF limit. Split the PDF into chapters before opening.');
    if(entry.disposed||entry.owner!==_pdfWorkerOwner||entry.owner.closed)throw new Error('PDF opening was cancelled.');
    const task=pdfjsLib.getDocument(pdfSafeDocParams({data:ab,isEvalSupported:false,worker}));entry.task=task;_pdfLoadingTasks.add(task);
    return task.promise.finally(()=>{_pdfLoadingTasks.delete(task);entry.task=null;});
  }).then(doc=>{
    if(entry.disposed||entry.owner!==_pdfWorkerOwner||entry.owner.closed){Promise.resolve(doc.destroy()).catch(()=>{});throw new Error('PDF opening was cancelled.');}
    _pdfLiveDocs.add(doc);return doc;
  }).catch(error=>{if(_pdfDocCache.get(file)===entry)_pdfDocCache.delete(file);throw error;});
  _pdfDocCache.set(file,entry);return entry.promise;
}
function destroyPdfDoc(file){
  const entry=file&&_pdfDocCache.get(file);if(!entry)return;
  entry.disposed=true;_pdfDocCache.delete(file);
  if(entry.task){try{Promise.resolve(entry.task.destroy()).catch(()=>{});}catch(e){}}
  entry.promise.then(pdf=>{_pdfLiveDocs.delete(pdf);return pdf.destroy();}).catch(()=>{});
}
// A document releases only its own resources; the shared worker belongs to this page.
function pdfDisposeWorker(){
  const owner=_pdfWorkerOwner;_pdfWorkerOwner=null;
  for(const task of _pdfLoadingTasks){try{Promise.resolve(task.destroy()).catch(()=>{});}catch(e){}}
  _pdfLoadingTasks.clear();
  for(const doc of _pdfLiveDocs){try{Promise.resolve(doc.destroy()).catch(()=>{});}catch(e){}}
  _pdfLiveDocs.clear();pdfReleaseWorkerOwner(owner);
}
if(typeof window!=='undefined')window.addEventListener('pagehide',event=>{if(!event.persisted)pdfDisposeWorker();});
// v15.4: coordinate-aware page assembly, lifted out of extractPdfTextSpaced so the
// Knowledge Base can share it. pdf.js returns text as positioned runs in no guaranteed
// reading order; the naive tc.items.map(x=>x.str).join(' ') the KB used flattens a whole
// page into ONE space-joined line, so a table's rows merge into their neighbours and
// "Drug | Dose | Hold if" arrives as "Drug Dose Hold if" with the values that followed
// it. Rebuilding line breaks from y-deltas (and column wraps from large negative x-jumps)
// preserves row structure, which is most of what a nursing textbook's tables, alert
// boxes, and lab-value panels actually carry.
function pdfLayoutText(tc){
  // v19.0: use null instead of -1 for uninitialized coordinates so valid PDF items at x=-1 or y=-1 are not treated as uninitialized.
  const items=(tc&&tc.items)||[];let result='';let lastX=null,lastWidth=0,lastY=null;
  for(const item of items){if(!item.str)continue;const x=item.transform?.[4]??0,y=item.transform?.[5]??0;
    // v15.8: transform[0] alone is the horizontal scale, which is 0 for 90-degree rotated
    // text. ?? does not default 0, so fontSize became 0 and every y-delta exceeded the
    // 0.5*fontSize line threshold — one newline per glyph on landscape lab tables.
    // hypot(a,b) is the rotation-invariant scale.
    const _a=item.transform?.[0]??12,_b=item.transform?.[1]??0;
    const fontSize=Math.max(4,Math.hypot(_a,_b))||12;
    if(lastY!==null&&Math.abs(y-lastY)>fontSize*0.5){result+='\n';lastX=null;}
    if(lastX!==null){const gap=x-(lastX+lastWidth);if(gap>fontSize*0.25)result+=' ';else if(gap<-fontSize*2)result+='\n';}
    result+=item.str;lastX=x;lastWidth=item.width??(item.str.length*fontSize*0.5);lastY=y;}
  return result;
}
// Probe the text layer before spending API calls. A scanned or photographed PDF has no
// text layer at all, so pdf.js returns almost nothing and the build used to proceed in
// silence, producing an empty Knowledge Base with no explanation of why.
function kbTextQuality(units){
  const pages=(units||[]).filter(u=>u&&(u.kind==='page'||u.kind==='slide'));
  if(!pages.length)return null;
  const chars=pages.map(u=>String(u.text||'').replace(/^\s*---\s*(?:PAGE|SLIDE)\s*\d+\s*---/i,'').trim().length);
  const total=chars.reduce((a,b)=>a+b,0);
  // v15.10: perPage is purely additive. The four aggregate fields are load-bearing for the
  // scanned-source warning and must not move — but "3 pages nearly empty" does not say
  // WHICH, and naming them is what the v16 benchmark's sparse-page row needs.
  const perPage=pages.map((u,i)=>({n:u.n,kind:u.kind,chars:chars[i]}));
  return{pages:pages.length,empty:chars.filter(c=>c<50).length,total,avg:Math.round(total/pages.length),perPage};
}
// v15.14: ONE page walk. There were three, with three different levels of hygiene:
// kbSourceUnits checked the abort signal AND called page.cleanup() on every page;
// nclexExtractPageRange checked the signal but never cleaned up; extractPdfTextSpaced did
// neither — so Cancel was dead for the entire local read of a 900-page book (runInline
// awaits the whole extraction before its first abort check) and every page's operator list
// stayed alive until it finished. v15.8 consolidated pdfLayoutText across these same three
// callers with the note "One implementation, three callers"; this finishes the job for the
// walk itself.
//
// cleanup() sits in a finally AFTER onPage is awaited, which is what keeps the v15.10
// composition probe working: the operator list is exactly what cleanup() releases.
async function pdfWalkPages(file,{signal,from=1,to=Infinity,onPage}={}){
  // v19.0: check abort signal before and after async PDF worker calls so an aborted walk never invokes onPage.
  if(signal&&signal.aborted)throw new DOMException('Aborted','AbortError');
  const pdf=await getPdfDoc(file);
  if(signal&&signal.aborted)throw new DOMException('Aborted','AbortError');
  const first=Math.max(1,Math.floor(from)||1);
  const last=Math.min(pdf.numPages,to===Infinity?pdf.numPages:Math.floor(to)||0);
  for(let i=first;i<=last;i++){
    if(signal&&signal.aborted)throw new DOMException('Aborted','AbortError');
    const pg=await pdf.getPage(i);
    try{
      // v18.0 (review L27): the text content is passed on, so a caller that needs item positions does not read it twice.
      const tc=await pg.getTextContent(),text=pdfLayoutText(tc);
      if(signal&&signal.aborted)throw new DOMException('Aborted','AbortError');
      if(onPage)await onPage(text,i,pg,pdf.numPages,tc);
    }finally{
      try{pg.cleanup();}catch(e){}
    }
  }
  return pdf.numPages;
}
async function extractPdfTextSpaced(file,signal){
  const out=[];
  await pdfWalkPages(file,{signal,onPage:t=>{out.push(t);}});
  return out.length?out.join('\n\n')+'\n\n':'';
}

async function getPdfPageCount(file){const pdf=await getPdfDoc(file);return pdf.numPages;}

// v21.3: Local zero-API-call Textbook PDF Table of Contents (TOC) Inspector & Section Slicer.
// Reads embedded PDF bookmarks (or falls back to front-matter printed TOC pages when bookmarks are absent),
// computes exact start-to-finish PDF page ranges + printed book page labels, matches exam topics/exemplars/drugs,
// formats Ctrl+P Custom Page strings, and slices selected page ranges directly inside Step 01 without external tools.
function kbMergePageRanges(ranges,maxPages=Infinity){
  const cap=Number.isFinite(maxPages)&&maxPages>0?Math.floor(maxPages):Infinity;
  const clean=[];
  for(const r of Array.isArray(ranges)?ranges:[]){
    if(!r||typeof r!=='object')continue;
    let a=Math.floor(Number(r.start)),b=Math.floor(Number(r.end));
    if(!Number.isFinite(a)||!Number.isFinite(b)||a<1||b<1)continue;
    if(a>b){const tmp=a;a=b;b=tmp;}
    if(a>cap)continue;
    b=Math.min(b,cap);
    clean.push({start:a,end:b});
  }
  clean.sort((x,y)=>x.start-y.start||x.end-y.end);
  const merged=[];
  for(const r of clean){
    const last=merged[merged.length-1];
    if(last&&r.start<=last.end+1)last.end=Math.max(last.end,r.end);
    else merged.push({start:r.start,end:r.end});
  }
  return merged;
}
function kbFormatPageRanges(ranges,maxPages=Infinity){
  return kbMergePageRanges(ranges,maxPages).map(r=>r.start===r.end?String(r.start):r.start+'-'+r.end).join(', ');
}
function kbCountPagesInRanges(ranges,maxPages=Infinity){
  return kbMergePageRanges(ranges,maxPages).reduce((n,r)=>n+(r.end-r.start+1),0);
}
function kbParsePageRanges(input,maxPages=Infinity){
  const cap=Number.isFinite(maxPages)&&maxPages>0?Math.floor(maxPages):Infinity;
  if(Array.isArray(input)){
    const ranges=kbMergePageRanges(input,cap);
    return{ranges,invalid:[],pageCount:kbCountPagesInRanges(ranges,cap),formatted:kbFormatPageRanges(ranges,cap)};
  }
  const raw=String(input||'').trim();
  if(!raw)return{ranges:[],invalid:[],pageCount:0,formatted:''};
  const parts=raw.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
  const valid=[],invalid=[];
  for(const tok of parts){
    const stripped=tok.replace(/^(?:pdf\s+)?(?:pages?|pp?\.?)\s*/i,'').trim();
    const m=stripped.match(/^(\d+)\s*(?:[-\u2013\u2014]\s*(\d+))?$/);
    if(!m){invalid.push(tok);continue;}
    const a=Number.parseInt(m[1],10),b=m[2]!=null?Number.parseInt(m[2],10):a;
    if(!Number.isFinite(a)||!Number.isFinite(b)||a<1||b<1||a>b||a>cap){invalid.push(tok);continue;}
    valid.push({start:a,end:Math.min(b,cap)});
  }
  const ranges=kbMergePageRanges(valid,cap);
  return{ranges,invalid,pageCount:kbCountPagesInRanges(ranges,cap),formatted:kbFormatPageRanges(ranges,cap)};
}
// v21.8: check explicit author/textbook tokens on filename BEFORE generic TOC section words ("Pathophysiology"), and map all 15
// Digital Library (concept sort) textbook/lecture/Q-bank prefixes and authors (7 core reading resources + 8 Q&A practice banks).
const KB_CONCEPT_SORT_QBANKS=[
  ['saunders-qa',/\bsaunders\s+q\s*(?:and\s*)?a\b/,'Saunders Q&A Review (Silvestri)'],
  ['lacharity-pda',/\b(?:lacharity|hosler|kumagai|pda)\b/,'LaCharity PDA (LaCharity, Hosler & Kumagai)'],
  ['davis-fundamentals',/\b(?:davis\s+fundamentals|fundamentals\s+success|nugent|vitale)\b/,'Davis Fundamentals Success (Nugent & Vitale)'],
  ['davis-med-surg',/\b(?:davis\s+med\s+surg|med\s+surg\s+success)\b/,'Davis Med-Surg Success (Colgrove)'],
  ['davis-pharm',/\b(?:davis\s+pharm|pharmacology\s+success|doherty)\b/,'Davis Pharmacology Success (Colgrove & Doherty)'],
  ['davis-psych',/\b(?:davis\s+psych|psychiatric\s+mental\s+health\s+nursing\s+success|curtis|fegley)\b/,'Davis Psych Success (Curtis & Fegley)'],
  ['davis-maternal',/\b(?:davis\s+maternal|maternal\s+and\s+newborn\s+success|de\s+sevo)\b/,'Davis Maternal & Newborn Success (De Sevo)'],
  ['davis-peds',/\b(?:davis\s+peds|pediatric\s+success|richardson)\b/,'Davis Pediatric Success (Richardson)'],
  ['davis-qa',/\bcolgrove\b/,'Davis Success Q&A (Colgrove)']
];
function kbDetectConceptSortQBank(filename=''){
  const raw=String(filename||'');
  const fn=raw.toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
  for(const [id,re,label] of KB_CONCEPT_SORT_QBANKS){
    if(re.test(fn)){
      const isGuide=/\b(?:appendices|appendix\s+a\s+drug\s+charts|drug\s+cards|race\s+model|test\s+taking\s+strateg|nclex\s+rn\s+test\s+plan|guidelines|graduate\s+s\s+perspective|self\s+efficacy)\b/.test(fn)||(/\bsaunders\s+q\s+and\s+a\b/.test(fn)&&/\bchapter\s+0?(?:1|2|3|4|5|10)\b/.test(fn));
      return{id,label,isQBank:!isGuide||/\bq\s*(?:and\s*)?a\s+pdf$/.test(fn)};
    }
  }
  if(/\bq\s*&\s*a\s*\.\s*pdf$/i.test(raw)||/\b(?:comprehensive\s+(?:final\s+)?exam|practice\s+questions?)\s+q\s*&\s*a\b/i.test(raw)){
    return{id:'generic-qa',label:'Practice Q&A PDF',isQBank:true};
  }
  return null;
}
function kbSuggestTextbookRole(filename='',titles=[]){
  const rawFn=String(filename||'');
  const fn=rawFn.toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ');
  const toc=(Array.isArray(titles)?titles.slice(0,25).join(' '):'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ');
  const probe=(fn+' '+toc).trim();
  const qbank=kbDetectConceptSortQBank(rawFn);
  if(qbank&&qbank.isQBank)return{roles:['rn'],badge:'Practice Q-Bank → 05 · NCLEX Extract',reason:qbank.label+' — split Q&A practice bank (use 05 · NCLEX Extract → Split Q&A)',isQBank:true,sourceLabel:qbank.label};
  if(/\b(?:lehnes?|burchum|rosenthal|katzung|goodman|pharmacotherapeutics)\b/.test(fn))return{roles:['pharm-bridge'],badge:'Pharm / GDMT Bridge',reason:'Mechanistic Pharmacology text detected (Lehne — Rosenthal & Burchum)'};
  if(/\b(?:porths?|mccances?|huethers?|brashers|norris)\b/.test(fn))return{roles:['patho-bridge'],badge:'Patho Bridge',reason:'Pathophysiology text detected (Porth — Norris / McCance)'};
  if(/\b(?:jarvis|eckhardt|bates|bickleys?|dains|seidels?)\b/.test(fn))return{roles:['exam-bridge'],badge:'Exam / Diff Bridge',reason:'Health Assessment text detected (Jarvis & Eckhardt / Bates)'};
  if(/\b(?:mccuistions?|dimaggio|winton|yeager|lilleys?|karch|adams)\b/.test(fn))return{roles:['rn'],badge:'RN Core (Pharm)',reason:'Nursing-Process Pharmacology text detected (McCuistion et al. / Lilley)'};
  if(/\bklimek\b/.test(fn))return{roles:['rn'],badge:'RN Core (NCLEX Lecture)',reason:'NCLEX Lecture Guide detected (Mark Klimek Lectures 1–12)'};
  if(/\bgiddens\b/.test(fn))return{roles:['rn'],badge:'RN Core (Concept)',reason:'Concept Curriculum text detected (Giddens)'};
  if(/\b(?:saunders|silvestri|ignatavicius|hesi|ati)\b/.test(fn)||(qbank&&!qbank.isQBank))return{roles:['rn'],badge:'RN Core',reason:qbank?qbank.label+' reference chapter':'Standard RN Core source (Saunders — Silvestri)'};
  if(/\b(?:lehnes?|burchum|rosenthal|katzung|goodman|pharmacotherapeutics|prescribing\s+considerations|prescriptive\s+authority)\b/.test(probe))return{roles:['pharm-bridge'],badge:'Pharm / GDMT Bridge',reason:'Mechanistic Pharmacology text detected (Lehne — Rosenthal & Burchum)'};
  const fnLooksPharm=/\b(?:drugs?\s+for|pharmacology|antivirals?|antibacterials?|antimicrobials?|analgesics?|antihypertensives?|diuretics?|antidepressants?|antipsychotics?)\b/.test(fn);
  if(/\b(?:porths?|mccances?|huethers?|brashers|norris)\b/.test(probe)||(!fnLooksPharm&&/\bpathophysiology\b/.test(probe)))return{roles:['patho-bridge'],badge:'Patho Bridge',reason:'Pathophysiology text detected (Porth — Norris / McCance)'};
  if(/\b(?:jarvis|eckhardt|bates|bickleys?|dains|seidels?|health\s+assessment|physical\s+examination)\b/.test(probe))return{roles:['exam-bridge'],badge:'Exam / Diff Bridge',reason:'Health Assessment text detected (Jarvis & Eckhardt / Bates)'};
  if(/\b(?:mccuistions?|dimaggio|winton|yeager|lilleys?|karch|adams|pharmacology)\b/.test(probe))return{roles:['rn'],badge:'RN Core (Pharm)',reason:'Nursing-Process Pharmacology text detected (McCuistion et al. / Lilley)'};
  return{roles:['rn'],badge:'RN Core',reason:'Standard RN Core source'};
}
// v21.8: conservative Step 01 drop inference — auto-tags per-file Bridge roles ONLY for unambiguous bridge textbook prefixes/titles
// (keeping course lecture slides, Giddens, Saunders, McCuistion, and Klimek on default RN Core), extracts Giddens overarching concepts,
// and flags 04 - Practice Questions Q-bank PDFs (Davis Success x6, Saunders Q&A 9e, LaCharity PDA) with a 05 · NCLEX Extract advisory.
function kbMergeConceptInput(existing='',additions=[]){
  const cur=String(existing||'').split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
  const seen=new Set(cur.map(s=>s.toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ')));
  for(const raw of Array.isArray(additions)?additions:[additions]){
    const clean=String(raw||'').replace(/\s+/g,' ').trim();
    if(!clean||/^(?:front\s+matter|table\s+of\s+contents|index|nclex\s+prep|pharm\s+foundations)/i.test(clean))continue;
    const key=clean.toLowerCase().replace(/[–—]/g,'-');
    if(!seen.has(key)){seen.add(key);cur.push(clean);}
  }
  return cur.join(', ');
}
function kbIsPracticeQBankFile(f){
  if(!f)return false;
  const qb=kbDetectConceptSortQBank(f.name||'');
  if(qb&&qb.isQBank)return true;
  return /(?:^|[\\/])04\s*-\s*practice\s+questions(?:[\\/]|$)/i.test(String(f.webkitRelativePath||''));
}
function kbRemoveFileSubset({targetFiles,cardFileId,destroyPdfDoc,currentFiles,setSourceRoles,setSourcePageRanges,setFiles}){
  const dropSet=new Set((targetFiles||[]).map(cardFileId));
  (targetFiles||[]).forEach(destroyPdfDoc);
  currentFiles.current=currentFiles.current.filter(x=>!dropSet.has(cardFileId(x)));
  setSourceRoles(p=>{const n={...p};for(const id of dropSet)delete n[id];return n;});
  setSourcePageRanges(p=>{const n={...p};for(const id of dropSet)delete n[id];return n;});
  setFiles(currentFiles.current);
}
function kbProjectTocView(tocReport,tocSelectedIds,tocExpandedIds,tocFilterMatched,tocMatchInfo,tocSelection){
  const selSet=new Set(tocSelectedIds),expSet=new Set(tocExpandedIds);
  const hasAbnormal=tocReport.flat.some(n=>n.feature==='abnormal-table');
  const hasPharmBoxes=tocReport.flat.some(n=>n.feature==='prototype-drug'||n.feature==='nursing-process');
  const hasKeySummaries=tocReport.flat.some(n=>n.feature==='key-concepts');
  const matchAncestors=new Set(),matchDescendants=new Set();
  if(tocFilterMatched&&tocMatchInfo.matchedIds.size>0){
    for(const n of tocReport.flat){
      if(tocMatchInfo.matchedIds.has(n.id))for(const aid of n.ancestorIds)matchAncestors.add(aid);
      else if(n.ancestorIds.some(aid=>tocMatchInfo.matchedIds.has(aid)))matchDescendants.add(n.id);
    }
  }
  const visibleNodes=tocReport.flat.filter(n=>{
    if(tocFilterMatched&&tocMatchInfo.matchedIds.size>0)return tocMatchInfo.matchedIds.has(n.id)||matchAncestors.has(n.id)||matchDescendants.has(n.id);
    return n.depth===0||n.ancestorIds.every(aid=>expSet.has(aid));
  });
  const savedPct=tocReport.numPages>0&&tocSelection.pageCount>0?Math.max(0,Math.round((1-tocSelection.pageCount/tocReport.numPages)*100)):0;
  const featBadge=f=>f==='abnormal-table'?'⚡ Abnormal Findings':f==='prototype-drug'?'💊 Prototype / Drug Table':f==='nursing-process'?'🩺 Nursing Process':f==='key-concepts'?'📌 Key Concepts':null;
  return{selSet,expSet,hasAbnormal,hasPharmBoxes,hasKeySummaries,visibleNodes,savedPct,featBadge};
}
function kbInferUploadDropMeta(files=[],fileIdFn=null){
  const idOf=typeof fileIdFn==='function'?fileIdFn:f=>String(f?.name||'')+':'+Number(f?.size||0)+':'+Number(f?.lastModified||0);
  const rolesById=Object.create(null),qbankById=Object.create(null),concepts=[],qbankFiles=[];
  for(const f of Array.isArray(files)?files:[]){
    if(!f||!f.name)continue;
    const rawName=String(f.name||'');
    const fn=rawName.toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ');
    const rel=String(f.webkitRelativePath||'');
    const fid=idOf(f);
    const qb=kbDetectConceptSortQBank(rawName);
    const inPracticeDir=/(?:^|[\\/])04\s*-\s*practice\s+questions(?:[\\/]|$)/i.test(rel);
    if((qb&&qb.isQBank)||inPracticeDir){
      const label=qb?qb.label:'Practice Questions Q-Bank';
      qbankById[fid]=label;
      qbankFiles.push({name:rawName,label});
    }else if(/\b(?:lehnes?|burchum|rosenthal|katzung|goodman|pharmacotherapeutics)\b/.test(fn))rolesById[fid]=['pharm-bridge'];
    else if(/\b(?:porths?|mccances?|huethers?|brashers|norris)\b/.test(fn))rolesById[fid]=['patho-bridge'];
    else if(/\b(?:jarvis|eckhardt|bates|bickleys?|dains|seidels?)\b/.test(fn))rolesById[fid]=['exam-bridge'];
    const cm=rawName.match(/^(?:giddens\s*[-–—:]\s*)?concept\s+\d+\s*[-–—:]\s*(.+?)\.(?:pdf|pptx)$/i)
      ||rawName.match(/^saunders\s+q&a\s+\d+e\s*[-–—:]\s*(?!00[ab]\b)\d{2}\s*[-–—:]\s*(.+?)(?:\s*\([^)]+\))?\s+q&a\.pdf$/i);
    if(cm&&cm[1])concepts.push(cm[1].trim());
    if(rel){
      for(const seg of rel.split(/[\\/]+/)){
        const fm=seg.match(/^(?!00[ab]\b)\d{2}\s*-\s*([A-Za-z][A-Za-z0-9\s,–—-]+)$/);
        if(fm&&fm[1]&&!/^(?:foundations|core\s+patho|lifespan|practice\s+questions)/i.test(fm[1].trim()))concepts.push(fm[1].trim());
      }
    }
  }
  return{rolesById,qbankById,qbankFiles,concepts:kbMergeConceptInput('',concepts).split(',').map(s=>s.trim()).filter(Boolean)};
}
function kbClassifyTocFeature(title){
  const t=String(title||'');
  if(/\babnormal\s+findings\b|\btables?\s+of\s+abnormal\b|\bdifferential\s+diagnos/i.test(t))return'abnormal-table';
  if(/\bprototype\s+drugs?\b|\bsummary\s+drug\b|\bdrug\s+chart\b|\bdrug\s+therapy\s+table|\bblack\s+box\s+warnings?\b|\bdrugs\s+to\s+avoid\b/i.test(t))return'prototype-drug';
  if(/\bnursing\s+process\b|\bpatient[-\s]centered\s+(?:collaborative\s+)?care\b|\bnursing\s+(?:management|implications)\b|\b(?:key\s+)?prescribing\s+considerations\b|\bevaluating\s+(?:treatment|therapeutic)\b/i.test(t))return'nursing-process';
  if(/\bkey\s+(?:concepts?|points?)\b|\bchapter\s+summary\b|\breview\s+of\s+key/i.test(t))return'key-concepts';
  return null;
}
function kbBuildTocTree(rawNodes,numPages,pageLabels=null){
  const totalPages=Math.max(1,Math.floor(Number(numPages))||1);
  const labels=Array.isArray(pageLabels)&&pageLabels.length===totalPages?pageLabels:null;
  let seq=0;
  const flat=[];
  const firstValidPage=items=>{
    for(const it of Array.isArray(items)?items:[]){
      const p=Math.floor(Number(it?.page));
      if(Number.isFinite(p)&&p>=1&&p<=totalPages)return p;
      const childP=firstValidPage(it?.items);
      if(childP)return childP;
    }
    return null;
  };
  const walk=(items,depth,parentId,ancestors,parentTitles)=>{
    const ids=[];
    for(const raw of Array.isArray(items)?items:[]){
      const title=String(raw?.title||'').replace(/\s+/g,' ').trim();
      const ownPage=Math.floor(Number(raw?.page));
      const page=Number.isFinite(ownPage)&&ownPage>=1&&ownPage<=totalPages?ownPage:firstValidPage(raw?.items);
      if(!title||!page)continue;
      const id='toc-'+(++seq);
      const node={id,title,depth,page,startPage:page,endPage:page,pageCount:1,parentId:parentId||null,ancestorIds:[...ancestors],parentPath:parentTitles.join(' › '),feature:kbClassifyTocFeature(title),childIds:[],bookStart:null,bookEnd:null,bookLabelDiffers:false};
      flat.push(node);
      ids.push(id);
      if(Array.isArray(raw?.items)&&raw.items.length){
        node.childIds=walk(raw.items,depth+1,id,[...ancestors,id],[...parentTitles,title]);
      }
    }
    return ids;
  };
  const roots=walk(rawNodes,0,null,[],[]);
  for(let i=0;i<flat.length;i++){
    const cur=flat[i];
    let nextPeerPage=null;
    for(let j=i+1;j<flat.length;j++){
      if(flat[j].depth<=cur.depth&&flat[j].page>=cur.page){nextPeerPage=flat[j].page;break;}
    }
    cur.endPage=nextPeerPage===null?totalPages:(nextPeerPage>cur.page?nextPeerPage-1:cur.page);
  }
  const byId=new Map(flat.map(n=>[n.id,n]));
  for(let i=flat.length-1;i>=0;i--){
    const n=flat[i];
    for(const cid of n.childIds){
      const ch=byId.get(cid);
      if(ch&&ch.endPage>n.endPage)n.endPage=Math.min(totalPages,ch.endPage);
    }
    n.pageCount=Math.max(1,n.endPage-n.startPage+1);
    if(labels){
      const bs=String(labels[n.startPage-1]??'').trim(),be=String(labels[n.endPage-1]??'').trim();
      if(bs){
        n.bookStart=bs;n.bookEnd=be||bs;
        n.bookLabelDiffers=bs!==String(n.startPage)||(be&&be!==String(n.endPage));
      }
    }
  }
  const hasBookLabels=flat.some(n=>n.bookLabelDiffers);
  return{flat,roots,numPages:totalPages,hasBookLabels};
}
function _kbStemToken(w){
  const s=String(w||'').toLowerCase();
  if(s.length>=6&&s.endsWith('ies'))return s.slice(0,-3)+'y';
  if(s.length>=5&&s.endsWith('es')&&!/(?:ses|xes|zes|ches|shes)$/.test(s))return s.slice(0,-1);
  if(s.length>=5&&s.endsWith('s')&&!s.endsWith('ss')&&!s.endsWith('is')&&!s.endsWith('us'))return s.slice(0,-1);
  return s;
}
function _kbNormSearchTokens(str){
  const STOP=new Set(['the','and','for','with','from','into','across','under','over','care','client','patient','patients','nursing','chapter','unit','part','section','disorder','disorders']);
  return String(str||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).filter(w=>w.length>=2&&!STOP.has(w)).map(_kbStemToken);
}
function kbMatchTocNodes(flatNodes,queryText){
  const rawTerms=String(queryText||'').split(/[\n,;]+/).map(s=>s.replace(/^\s*(?:[-*•]|\d+[.)]|P\d+[:.)]?)\s*/i,'').trim()).filter(s=>s.length>=2);
  const matchedIds=new Set(),recommendedIds=new Set(),matchedTermsById=new Map();
  if(!rawTerms.length||!Array.isArray(flatNodes)||!flatNodes.length)return{terms:[],matchedIds,recommendedIds,matchedTermsById};
  const nodeMeta=flatNodes.map(n=>{
    const normTitle=n.title.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const normFull=(n.parentPath+' '+n.title).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const titleToks=new Set(_kbNormSearchTokens(n.title));
    const fullToks=new Set(_kbNormSearchTokens(n.parentPath+' '+n.title));
    return{node:n,normTitle,normFull,titleToks,fullToks};
  });
  for(const term of rawTerms){
    const normTerm=term.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    if(!normTerm)continue;
    const qToks=_kbNormSearchTokens(term);
    const exactSubRe=normTerm.length>=3?new RegExp('(?:^|\\s)'+normTerm.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:s|es)?(?:\\s|$)'):null;
    const directHits=[],contextHits=[];
    for(const m of nodeMeta){
      const exactSub=exactSubRe!==null&&exactSubRe.test(m.normTitle);
      const tokHit=qToks.length>0&&qToks.every(qt=>m.titleToks.has(qt)||[...m.titleToks].some(tt=>tt.length>=4&&qt.length>=4&&(tt.startsWith(qt)||qt.startsWith(tt))));
      if(exactSub||tokHit){
        directHits.push(m.node);
        matchedIds.add(m.node.id);
        if(!matchedTermsById.has(m.node.id))matchedTermsById.set(m.node.id,[]);
        if(!matchedTermsById.get(m.node.id).includes(term))matchedTermsById.get(m.node.id).push(term);
        continue;
      }
      if(qToks.length>=2&&qToks.every(qt=>m.fullToks.has(qt))&&qToks.some(qt=>m.titleToks.has(qt))){
        contextHits.push(m.node);
      }
    }
    const candidates=directHits.length?directHits:contextHits;
    if(!candidates.length)continue;
    for(const c of candidates){
      matchedIds.add(c.id);
      if(!matchedTermsById.has(c.id))matchedTermsById.set(c.id,[]);
      if(!matchedTermsById.get(c.id).includes(term))matchedTermsById.get(c.id).push(term);
    }
    const candIds=new Set(candidates.map(c=>c.id));
    // Prefer the most specific matched node (no matched descendant for the same term) so "Heart Failure" inside
    // "Ch 20: Heart Failure and Shock -> Heart Failure in Adults" slices the exact 9-page Heart Failure section,
    // while "Heart Failure -> Pathophysiology / Manifestations / Treatment" keeps the whole Heart Failure parent.
    let specific=candidates.filter(c=>!candidates.some(other=>other.id!==c.id&&Array.isArray(other.ancestorIds)&&other.ancestorIds.includes(c.id)));
    const nonMega=specific.filter(c=>!(c.depth===0&&c.pageCount>65&&/^(?:part|unit|section)\b/i.test(c.title)));
    if(nonMega.length)specific=nonMega;
    for(const s of specific)if(candIds.has(s.id))recommendedIds.add(s.id);
  }
  return{terms:rawTerms,matchedIds,recommendedIds,matchedTermsById};
}
function kbResolveTocSelectionRanges(flatNodes,selectedIds,{padEnd=0,numPages=Infinity}={}){
  const selSet=selectedIds instanceof Set?selectedIds:new Set(Array.isArray(selectedIds)?selectedIds:[]);
  const pad=Math.max(0,Math.min(5,Math.floor(Number(padEnd))||0));
  const cap=Number.isFinite(numPages)&&numPages>0?Math.floor(numPages):Infinity;
  const selectedNodes=(Array.isArray(flatNodes)?flatNodes:[]).filter(n=>selSet.has(n.id));
  const rawRanges=selectedNodes.map(n=>({start:n.startPage,end:Math.min(cap,n.endPage+pad)}));
  const ranges=kbMergePageRanges(rawRanges,cap);
  return{ranges,formatted:kbFormatPageRanges(ranges,cap),pageCount:kbCountPagesInRanges(ranges,cap),selectedNodes};
}
function kbFormatTocSlicePlanMd(report,selection,{padEnd=0}={}){
  if(!report||!selection)return'';
  const lines=[
    '### Textbook Slice Plan — '+(report.fileName||'PDF'),
    '- **Ctrl+P Custom Pages:** `'+(selection.formatted||'none')+'` ('+selection.pageCount+' of '+report.numPages+' PDF pages'+(padEnd>0?' · includes +'+padEnd+' boundary page pad':'')+')',
    '- **Suggested Step 01 Role:** '+(report.suggestedRole?.badge||'RN Core')+' — '+(report.suggestedRole?.reason||''),
  ];
  if(report.source==='printed-toc')lines.push('- **TOC Source:** Printed front-matter Table of Contents scan (estimated PDF offset '+(report.tocOffset>=0?'+'+report.tocOffset:report.tocOffset)+'; verify first page before printing)');
  if(selection.selectedNodes.length){
    lines.push('- **Selected Sections ('+selection.selectedNodes.length+'):**');
    for(const n of selection.selectedNodes){
      const pdfSpan=n.startPage===n.endPage?'PDF p. '+n.startPage:'PDF pp. '+n.startPage+'–'+n.endPage;
      const bookSpan=n.bookLabelDiffers?' (Book '+(n.bookStart===n.bookEnd?'p. '+n.bookStart:'pp. '+n.bookStart+'–'+n.bookEnd)+')':'';
      lines.push('  - '+(n.parentPath?n.parentPath+' › ':'')+'**'+n.title+'** — '+pdfSpan+bookSpan+' ('+n.pageCount+' pp.)');
    }
  }
  return lines.join('\n');
}
async function kbResolvePdfDestPage(pdf,dest){
  try{
    let d=dest;
    if(typeof d==='string')d=await pdf.getDestination(d);
    if(!Array.isArray(d)||!d.length)return null;
    const ref=d[0];
    if(typeof ref==='number'&&Number.isFinite(ref))return Math.floor(ref)+1;
    if(ref&&typeof ref==='object'){
      const idx=await pdf.getPageIndex(ref);
      if(Number.isFinite(idx))return idx+1;
    }
  }catch(e){}
  return null;
}
async function kbScanPrintedTocFallback(file,numPages,{signal}={}){
  const maxScan=Math.min(numPages,35);
  const tocEntries=[];
  let tocEndPdfPage=0;
  const lineRe=/^(?:(unit|part|section|chapter|ch\.?)\s+([0-9ivxlcdm]+)\s*[:.—–-]?\s*)?([A-Za-z][^\n\t]{3,110}?)(?:\s*[.\u2024\u00b7…]{2,}\s*|\s{2,}|\t+)(\d{1,4})\s*$/i;
  await pdfWalkPages(file,{signal,from:1,to:maxScan,onPage:(text,pdfPage)=>{
    const lines=String(text||'').split('\n').map(l=>l.trim()).filter(Boolean);
    const headerBlob=lines.slice(0,6).join(' ').toLowerCase();
    const looksLikeToc=/\b(?:contents|table\s+of\s+contents|brief\s+contents)\b/.test(headerBlob)||(tocEntries.length>0&&pdfPage<=tocEndPdfPage+2);
    let pageHits=0;
    const pending=[];
    for(const ln of lines){
      const m=ln.match(lineRe);
      if(!m)continue;
      const kind=(m[1]||'').toLowerCase(),num=m[2]||'',rawTitle=m[3].replace(/\s*[.\u2024\u00b7…]+\s*$/,'').trim(),bookPage=Number.parseInt(m[4],10);
      if(!rawTitle||!Number.isFinite(bookPage)||bookPage<1||bookPage>numPages+100)continue;
      if(/^(?:figure|table|box|chart|appendix|index|glossary)\s+\d/i.test(rawTitle))continue;
      const isUnit=/^(?:unit|part|section)$/i.test(kind);
      const isChap=/^(?:chapter|ch\.?)$/i.test(kind);
      const fullTitle=kind?(kind[0].toUpperCase()+kind.slice(1)+' '+num+': '+rawTitle):rawTitle;
      pending.push({title:fullTitle,bookPage,level:isUnit?0:isChap?1:2});
      pageHits++;
    }
    if((looksLikeToc&&pageHits>=2)||pageHits>=5){
      tocEntries.push(...pending);
      tocEndPdfPage=Math.max(tocEndPdfPage,pdfPage);
    }
  }});
  if(!tocEntries.length)return{rawNodes:[],offset:0};
  // Estimate PDF-page minus printed-book-page offset by sampling a few pages right after the TOC.
  const offsets=[];
  const probeStart=Math.min(numPages,Math.max(tocEndPdfPage+1,2)),probeEnd=Math.min(numPages,probeStart+25);
  if(probeStart<=probeEnd){
    await pdfWalkPages(file,{signal,from:probeStart,to:probeEnd,onPage:(text,pdfPage)=>{
      const lines=String(text||'').split('\n').map(l=>l.trim()).filter(Boolean);
      for(const edge of [lines[0],lines[1],lines[lines.length-1],lines[lines.length-2]]){
        if(!edge||/^(?:chapter|ch\.?|unit|part|section)\s+\d+$/i.test(edge))continue;
        const m=edge.match(/^(?:page\s+)?(\d{1,3})$/i)||edge.match(/\b(\d{1,3})\s*$/);
        if(m){
          const bp=Number.parseInt(m[1],10);
          const diff=pdfPage-bp;
          if(bp>=1&&bp<=60&&diff>=0&&diff<=80){offsets.push(diff);break;}
        }
      }
    }});
  }
  offsets.sort((a,b)=>a-b);
  const offset=offsets.length?offsets[Math.floor(offsets.length/2)]:tocEndPdfPage;
  // Build nested structure from level 0/1/2
  const hasUnits=tocEntries.some(e=>e.level===0),hasChaps=tocEntries.some(e=>e.level===1);
  const roots=[];let curUnit=null,curChap=null;
  for(const e of tocEntries){
    const pdfPage=Math.max(1,Math.min(numPages,e.bookPage+offset));
    const item={title:e.title,page:pdfPage,items:[]};
    if(e.level===0){roots.push(item);curUnit=item;curChap=null;}
    else if(e.level===1){if(hasUnits&&curUnit)curUnit.items.push(item);else roots.push(item);curChap=item;}
    else{if(hasChaps&&curChap)curChap.items.push(item);else if(hasUnits&&curUnit)curUnit.items.push(item);else roots.push(item);}
  }
  return{rawNodes:roots,offset};
}
async function kbInspectPdfToc(file,{signal}={}){
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  if(!file||!(/\.pdf$/i.test(file.name||'')||file.type==='application/pdf'))throw new Error('Select a PDF textbook file to inspect its Table of Contents.');
  try{
    const pdf=await getPdfDoc(file);
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    const numPages=pdf.numPages;
    let outline=null,pageLabels=null;
    try{outline=await pdf.getOutline();}catch(e){outline=null;}
    if(typeof pdf.getPageLabels==='function'){try{pageLabels=await pdf.getPageLabels();}catch(e){pageLabels=null;}}
    const resolveItems=async items=>{
      const out=[];
      for(const it of Array.isArray(items)?items:[]){
        if(signal?.aborted)throw new DOMException('Aborted','AbortError');
        const page=await kbResolvePdfDestPage(pdf,it.dest);
        const kids=Array.isArray(it.items)&&it.items.length?await resolveItems(it.items):[];
        out.push({title:it.title||'',page,items:kids});
      }
      return out;
    };
    let source='outline',tocOffset=0;
    let resolved=outline&&outline.length?await resolveItems(outline):[];
    let tree=kbBuildTocTree(resolved,numPages,pageLabels);
    if(!tree.flat.length){
      const fb=await kbScanPrintedTocFallback(file,numPages,{signal});
      if(fb.rawNodes.length){
        source='printed-toc';tocOffset=fb.offset;
        tree=kbBuildTocTree(fb.rawNodes,numPages,pageLabels);
      }else{
        source='none';
      }
    }
    const topTitles=tree.flat.filter(n=>n.depth<=2).slice(0,25).map(n=>n.title);
    const suggestedRole=kbSuggestTextbookRole(file.name,topTitles);
    return{
      fileName:file.name||'textbook.pdf',
      fileSize:file.size||0,
      numPages,
      source,
      tocOffset,
      hasBookLabels:tree.hasBookLabels,
      roots:tree.roots,
      flat:tree.flat,
      suggestedRole
    };
  }finally{
    destroyPdfDoc(file);
  }
}

// Markdown to plain text
function markdownToPlainText(md){
  // The print-only page-break marker must not leak into plaintext exports; render it as a rule.
  // v17.7: a line-leading number escaped for Markdown ("12\." in the NCLEX worksheet) reads as written.
  // v18.0 (review M33): any two asterisks on a line were treated as emphasis, so "2 mg/kg * 70 kg * 2 doses" lost its
  // operators in every .txt export (and on the Anki cards built from them), and the code-fence rule ran after the
  // inline-code rule and never matched. Emphasis now needs non-space text inside and no word character outside, and
  // fence marker lines are removed with their content kept.
  // v19.0: strip standalone markdown rules before converting <div class="pagebreak"></div> to \n---\n so the pagebreak rule survives and inline "---" in prose is not turned into a newline; disallow "**" inside bold spans so an unclosed or word-followed "**" cannot bridge across a later bold span.
  return String(md||'').replace(/^([ \t]*\d{1,9})\\([.)])/gm,'$1$2').replace(/^[ \t]*-{3,}[ \t]*$/gm,'').replace(/<div class="pagebreak"><\/div>/g,'\n---\n').replace(/^#{1,6}\s+/gm,'').replace(/^[ \t]*```[^\n]*$/gm,'').replace(/(^|[^\w*])\*\*(?=\S)((?:(?!\*\*)[^\n])*?\S)\*\*(?![\w*])/gm,'$1$2').replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/gm,'$1$2').replace(/`(.+?)`/g,'$1').replace(/^\|.*\|$/gm,line=>{if(/^[\|\s:-]+$/.test(line))return'';return line.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()).join('\t');}).replace(/^[-*+]\s+/gm,'\u2022 ').replace(/^>\s+/gm,'  ').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\n{3,}/g,'\n\n').trim();
}

// Shared export helpers
// v20.2: hold the Blob object URL for 60 s so slow Save-As dialogs or large multi-MB KB/Anki writes never revoke mid-download.
function downloadBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);}
function exportAsMd(content,filename){downloadBlob(new Blob([content],{type:'text/markdown'}),filename);}
function exportAsTxt(content,filename){downloadBlob(new Blob([markdownToPlainText(content)],{type:'text/plain'}),filename);}
/* ═══ PURE DOMAIN ENGINES & VALIDATORS (PLAIN ES2020) — v21.6: moved out of text/babel (<500 KB) ═══ */

// A clickable fact-* reference. Renders anywhere a fact ID appears; opens the read-only
// inspector. Flagged as `.missing` (non-clickable) if the ID is not in the current KB.
// v15.17: old fact IDs must never resolve against a replacement KB with reused numbering.
const ArtifactSourceCtx=React.createContext(null);
function artifactSourceSnapshot(sourceKB){
  // v20.2: memoize frozen KB snapshots and factIndex per sourceKB object via WeakMap so multi-case batch runs do not deep-clone the entire KB per case.
  const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
  if(!sourceKB||typeof sourceKB!=='object'){
    const kb=freeze(JSON.parse(JSON.stringify(sourceKB||{})));
    return Object.freeze({sourceKB,kb,factIndex:buildFactIndex(kb)});
  }
  const cache=artifactSourceSnapshot._cache||(artifactSourceSnapshot._cache=new WeakMap());
  let snap=cache.get(sourceKB);
  if(!snap){
    const kb=freeze(JSON.parse(JSON.stringify(sourceKB)));
    snap=Object.freeze({sourceKB,kb,factIndex:buildFactIndex(kb)});
    cache.set(sourceKB,snap);
  }
  return snap;
}
function artifactSourceCurrent(source,kb){return !!source&&source.sourceKB===kb;}
function artifactExportNotice({source,activeKB,requested,actual,auditRequested,auditState,rows=[]}){
  const lines=[];
  if(source&&!artifactSourceCurrent(source,activeKB))lines.push('Source: earlier Knowledge Base. References belong to that original source; current links are disabled.');
  if(Number.isFinite(requested))lines.push('Completeness: '+actual+' of '+requested+' requested questions'+(actual<requested?' — incomplete generation; no padding was added.':'.'));
  if(!auditRequested)lines.push('Item quality audit: disabled.');
  else{
    const counts=['PASS','FAIL','ERROR','REVIEW','N/A','REPAIRED'].map(status=>[status,rows.filter(r=>r.status===status).length]);
    // v17.1: explicit pending/unscored rows are evidence of incomplete review too.
    const incomplete=auditState!=='complete'||rows.length<actual||rows.some(r=>['PENDING','UNSCORED'].includes(r.status));
    lines.push('Item quality audit: '+(incomplete?(auditState==='complete'?'incomplete':auditState||'not completed'):'complete')+'. '+counts.filter(([,n])=>n).map(([status,n])=>status+' '+n).join(', ')+'.');
    if(counts.some(([status,n])=>n&&['FAIL','ERROR','REVIEW'].includes(status)))lines.push('Unresolved item findings remain; review before studying.');
    if(counts.some(([status,n])=>status==='REPAIRED'&&n))lines.push('REPAIRED means rewritten, not re-audited. N/A is not a pass.');
  }
  return '> '+lines.join('\n> ')+'\n\n';
}
// v15.17: JSON-view Copy must retain the same review limitations as Markdown and print.
// v17.1: case rows retain detailed findings and display numbers; legacy worksheet metadata stays unchanged.
// v21.10 (Phase 6 L1): optional 5th arg asObject=true returns the structured record directly so casePacketJsonExport avoids stringify+parse round-trips while keeping artifactJsonExport self-contained.
function artifactJsonExport(artifact,notice,validation=[],auditRows=[]){
  const rec={...artifact,_suiteReview:{notice:String(notice||'').trim(),validation:validation.map(i=>({severity:i.sev,message:i.msg})),itemAudit:auditRows.map(r=>({id:r.key||r.num||r.q?.id||'',status:r.status,criterion:r.criterion||'',...(r.questionId?{questionId:r.questionId,number:r.number||'',detail:r.detail||'',warns:r.warns||[],repairAttempt:r.repairAttempt||''}:{})}))}};
  return arguments[4]===true?rec:JSON.stringify(rec,null,2);
}
/* ── END ARTIFACT SOURCE PURE HELPERS ── */


// v16.0: explicit workflow labels replace ambiguous icon-only navigation without changing tool identities.
// v17.0: the same six tools, now ordered under the three stages the workflow actually has —
// source → plan → practice. `stage` and the printed index describe position only; tool ids,
// titles and behavior are unchanged, and extraction stays separate from generation.
const TOOL_STAGES=[
  {id:'source',label:'Source',note:'Turn material into cited facts'},
  {id:'plan',label:'Plan',note:'Decide what to study first'},
  {id:'practice',label:'Practice',note:'Work the facts until they stick'},
];
const TOOLS=[
  // v21.9: Curriculum analyst tab for syllabus + lecture PowerPoint analysis with 1-click sync into Knowledge Base Step 01.
  {id:'courseAnalyzer',stage:'source',label:'Course Analyzer',step:'Analyze syllabus & slides',title:'Nursing Course Analyzer',desc:'Turn syllabus + lecture slides into conservative KB Focus inputs'},
  {id:'knowledge',stage:'source',label:'Knowledge Base',step:'Build your source',title:'P-LATE Knowledge Base',desc:'Extract once → reusable facts for every study output'},
  {id:'priority',stage:'plan',label:'Priority',step:'Plan what to study',title:'Pyramid Priority Analyzer',desc:'Triage study content into Tier 1/2/3 priorities'},
  {id:'anki',stage:'practice',label:'Anki',step:'Practice recall',title:'P-LATE Anki Generator',desc:'Create cloze cards from your Knowledge Base'},
  {id:'nclex',stage:'practice',label:'NCLEX Extract',step:'Use existing questions',title:'NCLEX Question Extractor',desc:'Extract practice questions from review PDFs'},
  {id:'nclexgen',stage:'practice',label:'NCLEX Generate',step:'Create new questions',title:'NCLEX Question Generator',desc:'Create practice questions from your Knowledge Base'},
  {id:'cases',stage:'practice',label:'Case Studies',step:'Apply clinical reasoning',title:'Clinical Case Study Generator',desc:'Generate source-grounded unfolding nursing cases'},
  // v17.9: the three NCLEX → Anki scripts moved into the suite as one tab with three converters.
  {id:'nclex2anki',stage:'practice',label:'NCLEX to Anki',step:'Turn questions into cards',title:'NCLEX to Anki',desc:'Convert NCLEX exports or question images into an Anki import file'},
  // v19.2: AI-driven chunked Anki → Gizmo converter with editable Gizmo prompt, 5-page textbook chunk slideshow, copy-all, and page-range copy.
  {id:'gizmo',stage:'practice',label:'Import to Gizmo',step:'Send cards to Gizmo',title:'Import to Gizmo',desc:'Convert Anki decks into Gizmo.ai tab-separated flashcards in chunks'},
];
const TOOL_INDEX=new Map(TOOLS.map((t,i)=>[t.id,String(i+1).padStart(2,'0')]));
const TOOL_BY_ID=new Map(TOOLS.map(t=>[t.id,t]));
/* ── END TOOL STAGES PURE HELPERS ── */


// v17.3: one capped log per tool. Six copies of the same slice(-200) used to live in the tools.
// v19.0: slice after appending so the log length is strictly capped at `cap` (not `cap + 1`) and `cap <= 0` yields `[]`.
// v21.6: allocate at most one array per push instead of three ([...p.slice(-cap),entry].slice(-cap)).
function useCappedLog(cap=200){
  const [logs,setLogs]=useState([]);
  const push=useCallback(entry=>setLogs(p=>{if(!(cap>0))return [];if(cap===1)return [entry];if(p.length<cap)return [...p,entry];const next=p.slice(1-cap);next.push(entry);return next;}),[cap]);
  return [logs,push,setLogs];
}

// ──── TOOL: Shared P-LATE Knowledge Base ────
// v21.0: approved prompt baseline update from 6-bucket LATTE (which blurred bedside signs in Look against physical exam
// in Assess) to 5-bucket P-LATE (Patho · Look · Analyze · Treat · Educate) with a zero-overlap Look (bedside exam) vs.
// Analyze (labs/levels/imaging/ECG) boundary and "evaluate" subtype support under Educate (Triple-E).
