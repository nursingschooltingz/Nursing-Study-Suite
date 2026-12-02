// ── v21.10 (Phase 5 M1): Hoisted pure non-JSX orchestrators & presentational helpers ──
async function kbImportJsonWithEnv(env,file){
  const {kbConfirmReplace,replacementSlot,setBusy,K,setCourse,setExam,setKbQuarter,setKbAcuityTier,setKbExamBlock,setSelected,setKbConcepts,setKbConceptAuto,setKbExamTraps,setError,setWarnings,abortRef}=env;
  const importJSON=async file=>{
    if(!kbConfirmReplace('Importing this file'))return;
    // v19.0: do not bind abortRef to importJSON so removing an unrelated source file chip in Step 01 cannot abort an active JSON import.
    const run=replacementSlot.current.start();setBusy(true);
    try{
      // Size gate first: file.text() on a multi-hundred-MB file would hang the tab
      // before a single validation check ran.
      if(file.size>KB_IMPORT_MAX_BYTES)throw new Error(`File is ${formatSize(file.size)} — larger than the ${formatSize(KB_IMPORT_MAX_BYTES)} import limit.`);
      const parsed=JSON.parse(await file.text());
      if(!replacementSlot.current.current(run))return;
      const {kb,dropped,warnings:provenanceWarnings=[],entityReport}=kbNormalizeImported(parsed);
      K.setKnowledgeBase(kb);
      setCourse(kb.metadata.course||'');setExam(kb.metadata.exam||'');setSelected(kb.conditions[0]?.id||null);
      if(typeof setKbQuarter==='function')setKbQuarter(kb.metadata.quarter||'');
      if(typeof setKbAcuityTier==='function')setKbAcuityTier(kb.metadata.acuityTier||'');
      if(typeof setKbExamBlock==='function')setKbExamBlock(kb.metadata.examBlock||'');
      if(typeof setKbConcepts==='function')setKbConcepts(Array.isArray(kb.metadata.concepts)?kb.metadata.concepts.join(', '):'');
      if(typeof setKbConceptAuto==='function')setKbConceptAuto(Boolean(kb.metadata.conceptAuto));
      if(typeof setKbExamTraps==='function'&&kb.metadata.examTraps!=null)setKbExamTraps(Boolean(kb.metadata.examTraps));
      const facts=kb.conditions.reduce((n,c)=>n+c.facts.length,0);
      setError('');
      // v18.4: the import also says which entries it gave facts and which sourceKind values it read as prose.
      const skWarn=provenanceWarnings.filter(w=>w.includes('sourceKind')),otherWarn=provenanceWarnings.filter(w=>!w.includes('sourceKind'));
      setWarnings([
        ...(dropped.conditions||dropped.facts?[`Imported ${kb.conditions.length} condition(s), ${facts} fact(s). Skipped ${dropped.conditions} malformed condition(s) and ${dropped.facts} malformed fact(s).`]:[]),
        ...(entityReport&&entityReport.summary?[entityReport.summary]:[]),
        ...(skWarn.length?[skWarn.length+' fact(s) had an unknown sourceKind and were read as prose: '+skWarn.slice(0,3).join('; ')+(skWarn.length>3?'; …':'')]:[]),
        ...(otherWarn.length?[otherWarn.length+' concept field warning(s): '+otherWarn.slice(0,3).join('; ')+(otherWarn.length>3?'; …':'')]:[]),
      ]);
    }
    catch(e){if(replacementSlot.current.owns(run))setError('Import failed: '+(e.message||String(e)));}
    finally{if(replacementSlot.current.finish(run)){abortRef.current=null;setBusy(false);}}
  };
  return importJSON(file);
}
// v21.10 (Phase 5 M6): standard JSON Schemas for KB Pass 1 extraction and Pass 2 omission audit (constrained decoding via responseJsonSchema).
const _KB_FACT_SCHEMA_PROPS={text:{type:'string'},latteBucket:{type:'string'},subtype:{type:['string','null']},factType:{type:['string','null']},safetyCritical:{type:'boolean'},tier:{type:'integer',enum:[1,2,3]},sourceQuote:{type:['string','null']},sourcePointer:{type:['object','null'],properties:{filename:{type:'string'},location:{type:'string'}}},sourceKind:{type:['string','null']},sourceLabel:{type:['string','null']},printedPage:{type:['string','integer','null']},clinicalLayer:{type:['string','null']},plateSlot:{type:['string','null']},conceptScope:{type:['string','null']},trapRole:{type:['string','null']},contrastWith:{type:['string','null']},pointAnchors:{type:'array',items:{type:'string'}}};
const KB_EXTRACTION_JSON_SCHEMA={type:'object',required:['conditions'],properties:{source:{type:'object',properties:{filename:{type:'string'}}},conditions:{type:'array',items:{type:'object',required:['name','facts'],properties:{name:{type:'string'},aliases:{type:'array',items:{type:'string'}},entryRole:{type:['string','null']},concept:{type:['string','null']},relatedConcepts:{type:'array',items:{type:'string'}},contrastPartners:{type:'array',items:{type:'string'}},facts:{type:'array',items:{type:'object',required:['text','latteBucket','tier'],properties:_KB_FACT_SCHEMA_PROPS}}}}},medications:{type:'array',items:{type:'object'}},diagnostics:{type:'array',items:{type:'object'}},scoringTools:{type:'array',items:{type:'object'}},formulas:{type:'array',items:{type:'object'}},contradictions:{type:'array',items:{type:'object'}}}};
const KB_VERIFY_JSON_SCHEMA={type:'object',required:['missed'],properties:{missed:{type:'array',items:{type:'object',required:['conditionName','text','latteBucket','tier','sourceQuote'],properties:{conditionName:{type:'string'},entryRole:{type:['string','null']},concept:{type:['string','null']},contrastPartners:{type:'array',items:{type:'string'}},..._KB_FACT_SCHEMA_PROPS}}}}};
async function kbBuildWithEnv(env){
  const {cfg,files,currentFiles,kbConfirmReplace,replacementSlot,setBusy,setError,setWarnings,setProg,setDiag,setLogs,setSelected,addLog,abortRef,kbConcepts,kbConceptAuto,kbExamTraps,kbPlateBridge,kbCapBridgeTier,kbKeepSafetyT1,defaultSourceRoles,sourceRoles,sourcePageRanges,kbOutcomes,kbPoints,kbExtra,focusMode,cardGate,chunkChars,overlapUnits,probeComposition,laneCount,verifyPass,course,exam,kbQuarter,kbAcuityTier,kbExamBlock,ownBuildKbRef,K}=env;
  const build=async()=>{
    if(!cfg.apiKey||!files.length||currentFiles.current!==files)return;
    if(!kbConfirmReplace('Building from the loaded files'))return;
    const run=replacementSlot.current.start(),controller=run.ctl;
    const guard=fn=>(...args)=>{if(replacementSlot.current.current(run))fn(...args);};
    const safeErr=e=>typeof redactApiSecrets==='function'?redactApiSecrets(e?.message||e,cfg.apiKey):String(e?.message||e||'');
    const [owned_setBusy,owned_setError,owned_setWarnings,owned_setProg,owned_setDiag,owned_setLogs,owned_setSelected,owned_addLog]=[setBusy,setError,setWarnings,setProg,setDiag,setLogs,setSelected,addLog].map(guard);
    owned_setBusy(true);owned_setError('');owned_setWarnings([]);owned_setProg(0);owned_setDiag(null);owned_setLogs([]);
    const parts=[];const problems=[];const stats=[];abortRef.current=controller;
    let auditHalt=''; // v17.15 (review M3): set when the omission audit hit a halting failure; later chunks skip it
    // v15.10: build-time QA collectors for the v16 §11 benchmark. Keyed by filename so a
    // multi-file run stays attributable. Never written into the Knowledge Base.
    const quality={},composition={},diagnosticsUnavailable=[];
    // Honor the sidebar toggle, exactly like every other tool in the suite.
    const {model,level}=cfg.forTool('knowledge');
    const auditCfg=cfg.forTool('knowledgeAudit');
    // v19.2: guard optional concept-curriculum and exam-trap state so extracted build() test closures without those bindings still run.
    const _concepts=typeof kbConcepts==='string'?kbConcepts:'';
    const _conceptAuto=typeof kbConceptAuto==='boolean'?kbConceptAuto:false;
    const _examTraps=typeof kbExamTraps==='boolean'?kbExamTraps:false;
    const _plateBridge=typeof kbPlateBridge==='boolean'?kbPlateBridge:false;
    const _capBridgeTier=typeof kbCapBridgeTier==='boolean'?kbCapBridgeTier:true;
    const _keepSafetyT1=typeof kbKeepSafetyT1==='boolean'?kbKeepSafetyT1:true;
    const _quarter=typeof kbQuarter==='string'?kbQuarter:'';
    const _acuityTier=typeof kbAcuityTier==='string'?kbAcuityTier:'';
    const _examBlock=typeof kbExamBlock==='string'?kbExamBlock:'';
    const _normRoles=r=>typeof kbNormalizeSourceRoles==='function'?kbNormalizeSourceRoles(r):(Array.isArray(r)?(r.length?r:['rn']):[r||'rn']);
    const _defaultRoles=typeof defaultSourceRoles!=='undefined'?_normRoles(defaultSourceRoles):['rn'];
    const _sourceRoles=typeof sourceRoles==='object'&&sourceRoles?sourceRoles:{};
    const _sourcePageRanges=typeof sourcePageRanges==='object'&&sourcePageRanges?sourcePageRanges:{};
    const baseFocusBlock=kbBuildFocusBlock(kbOutcomes,kbPoints,kbExtra,focusMode,_concepts,_conceptAuto,_examTraps,_plateBridge,'rn',_keepSafetyT1);
    const hasFocusText=Boolean(String(kbOutcomes||'').trim()||String(kbPoints||'').trim()||String(kbExtra||'').trim());
    const scoped=hasFocusText&&focusMode==='scope';
    try{
      const queue=[];
      // v15.12: merged card transcripts enter as ordinary source chunks. Front and back are
      // already joined by cardMergeFaces — a back face alone has no condition name on it, so
      // extracting one unpaired would produce facts with nothing to attach them to.
      // units:[] is deliberate: a card has no page structure to split on. Since v15.14
      // kbSplitChunk can still halve it on text if it ever truncates, rather than dropping it.
      // v15.14: only cards that clear cardChunkBlockers are queued, and each carries its card
      // number and source photo(s) into the pointer. A bare 'flashcards' was untraceable: a
      // misread number could not be walked back to the image it came from, which is precisely
      // the check the transcript-as-trust-boundary design depends on a human being able to do.
      for(const c of cardGate.buildable){
        // v21.2: propagate multi-select source role arrays across card/transcript photo chips cleanly.
        const srcSet=new Set(Array.isArray(c.sources)?c.sources:[]);
        const matchedRoles=(files||[]).filter(f=>f&&srcSet.has(f.name)).map(f=>_sourceRoles[typeof cardFileId==='function'?cardFileId(f):f.name]||_sourceRoles[f.name]).concat([...srcSet].map(s=>_sourceRoles[s])).filter(Boolean);
        const cardRoles=matchedRoles.length?_normRoles(matchedRoles.flatMap(r=>_normRoles(r))):_defaultRoles;
        const cardRole=cardRoles.length===1?cardRoles[0]:cardRoles;
        queue.push({file:{name:'flashcards · '+c.key},chunk:{text:c.text,label:c.title+(c.sources.length?' ['+c.sources.join(', ')+']':''),units:[]},role:cardRole,depth:0,order:[queue.length]});
      }
      if(cardGate.buildable.length)owned_addLog(cardGate.buildable.length+' transcribed card(s) queued as source text.','');
      for(const r of cardGate.blocked){
        const msg=r.card.key+' ('+r.card.title+') was NOT built: '+r.blockers.join('; ');
        owned_addLog('⚑ '+msg,'err');problems.push(msg);
      }
      for(const f of files.filter(x=>!cardIsImage(x))){
        // v21.0/v21.2: guard cardFileId so standalone build() source-regression closures without card helpers in scope still run.
        const fid=typeof cardFileId==='function'?cardFileId(f):f.name;
        const rawFileRoles=_sourceRoles[fid]||_defaultRoles;
        const normFileRoles=_normRoles(rawFileRoles);
        const fileRole=normFileRoles.length===1?normFileRoles[0]:normFileRoles;
        // v21.3: apply optional per-PDF page slices from Step 01 / Textbook TOC Slicer while preserving isolated build() test closures.
        const isPdfSrc=/\.pdf$/i.test(f.name||'')||f.type==='application/pdf';
        const rawSlice=isPdfSrc&&typeof _sourcePageRanges[fid]==='string'?_sourcePageRanges[fid].trim():(isPdfSrc&&typeof _sourcePageRanges[f.name]==='string'?_sourcePageRanges[f.name].trim():'');
        let sliceRanges=null;
        try{
          if(rawSlice&&typeof kbParsePageRanges==='function'){
            // v21.6: validate manual Step 01 PDF page slices against actual PDF page count when getPdfDoc is available so
            // out-of-bounds slices report the PDF's real page count instead of falsely claiming "no readable text".
            let totalPdfPages=Infinity;
            if(typeof getPdfDoc==='function'){
              try{const _doc=await getPdfDoc(f);if(Number.isFinite(_doc?.numPages)&&_doc.numPages>0)totalPdfPages=_doc.numPages;}
              catch(e){if(e&&e.name==='AbortError')throw e;}
            }
            const parsedSlice=kbParsePageRanges(rawSlice,totalPdfPages);
            if(parsedSlice.invalid.length||!parsedSlice.ranges.length){
              const boundsHint=Number.isFinite(totalPdfPages)?` (PDF has ${totalPdfPages} page(s))`:'';
              const msg=f.name+': invalid page slice "'+rawSlice+'"'+boundsHint+(parsedSlice.invalid.length?' (out of range or unrecognized: '+parsedSlice.invalid.join(', ')+')':'')+' — file skipped.';
              owned_addLog('✕ '+msg,'err');problems.push(msg);continue;
            }
            if(Number.isFinite(totalPdfPages)){
              const unclamped=kbParsePageRanges(rawSlice);
              if(parsedSlice.pageCount<unclamped.pageCount){
                const clampMsg=`${f.name}: page slice "${rawSlice}" exceeded ${totalPdfPages} PDF page(s) and was clamped to ${parsedSlice.formatted}.`;
                owned_addLog('⚠ '+clampMsg,'warn');problems.push(clampMsg);
              }
            }
            sliceRanges=parsedSlice.ranges;
            owned_addLog(`✂ ${f.name}: slicing PDF pages ${parsedSlice.formatted} (${parsedSlice.pageCount} page(s))`,'ok');
          }
          const chunks=await kbBuildSourceChunks(f,chunkChars,overlapUnits,{...(sliceRanges?{pageRanges:sliceRanges}:{}),signal:controller.signal,onProgress:(p,tot)=>owned_addLog(`Reading ${f.name} — page ${p}/${tot}`),
          composition:probeComposition,
          onComposition:c=>{composition[f.name]=c;},
          onDiagnostic:d=>{const issue={file:f.name,...d};diagnosticsUnavailable.push(issue);const msg=f.name+': '+d.kind+' diagnostics unavailable — '+d.message;problems.push(msg);owned_addLog('⚠ '+msg,'warn');},
          onQuality:q=>{
            quality[f.name]=q;
            if(q.avg<100||q.empty>=Math.ceil(q.pages*0.6)){
              const msg=`${f.name}: little or no text layer — ${q.total.toLocaleString()} character(s) across ${q.pages} page(s)${q.empty?`, ${q.empty} nearly empty`:''}. This is usually a scanned or photographed PDF. Only extracted text reaches the model, so this file will yield few or no facts. Use a text-based PDF (or OCR it first).`;
              owned_addLog('⚠ '+msg,'err');problems.push(msg);
            }
          }});if(!chunks.length)problems.push(f.name+': no readable text');for(const c of chunks)queue.push({file:f,chunk:c,role:fileRole,depth:0,order:[queue.length]});}
        catch(e){if(e.name==='AbortError')throw e;problems.push(f.name+': '+(e.message||String(e)));}
        // v20.2: release PDF.js worker memory as soon as source chunking finishes for each PDF.
        finally{if(typeof destroyPdfDoc==='function'&&(/\.pdf$/i.test(f.name||'')||f.type==='application/pdf'))destroyPdfDoc(f);}
      }
      if(!queue.length)throw new Error(problems[0]||'No readable source chunks were found.');
      const hasBridgeQueue=_plateBridge||queue.some(j=>_normRoles(j.role).some(r=>r!=='rn'));
      owned_addLog(`${queue.length} chunk(s) · ${model} [${level}]${cfg.autoProfile?' (auto)':''}${laneCount>1?' · 2 lanes':''}${verifyPass?` · audit: ${auditCfg.model} [${auditCfg.level}]`:''}${hasFocusText?` · focus: ${scoped?'SCOPE (out-of-scope content skipped)':'prioritize (nothing skipped)'}`:''}${(_concepts.trim()||_conceptAuto)?` · concept: ${_concepts.trim()&&_conceptAuto?'named + auto-detect':_concepts.trim()?'named':'auto-detect'}`:''}${_examTraps?' · traps: on':''}${hasBridgeQueue?' · NP bridge: on':''}`,'warn');
      const passesPerChunk=verifyPass?2:1;
      let total=queue.length*passesPerChunk,done=0;
      const bump=frac=>{done+=frac;owned_setProg(Math.min(96,(done/total)*96));};
      // v17.3: the loop body became a job function so an opt-in second lane can run it. kbRunLanes
      // keeps the per-job cancellation check; results are assembled in chunk order below.
      const finished=[];
      // v18.0 (review L12): requests use kbRunLanes' shared lane signal, which also follows the Cancel controller.
      const processJob=async(job,laneSignal=controller.signal)=>{
        const result={order:job.order||[0],parts:[],stat:null};
        const{file,chunk}=job;const tag=file.name+' ('+chunk.label+')';
        const jobRoles=_normRoles(job.role||'rn');
        const isPlainRn=jobRoles.length===1&&jobRoles[0]==='rn';
        const jobRole=jobRoles.length===1?jobRoles[0]:jobRoles;
        const srcRoleMeta=isPlainRn?{}:jobRoles.length===1?{sourceRole:jobRoles[0]}:{sourceRole:jobRoles.join(','),sourceRoles:jobRoles};
        const focusBlock=isPlainRn?baseFocusBlock:kbBuildFocusBlock(kbOutcomes,kbPoints,kbExtra,focusMode,_concepts,_conceptAuto,_examTraps,_plateBridge,jobRole,_keepSafetyT1);
        const srcNorm=kbNormForMatch(chunk.text);
        // v15.11: srcDehyph now feeds kbQuoteInSource as well as the classifier.
        const srcDehyph=kbDehyphNormForMatch(chunk.text),srcToks=new Set(srcNorm.split(' '));
        // v17.15 (review H10): decimal-point marks for both forms, built once per chunk.
        const srcMarks={norm:kbNormForMatch(chunk.text,true),dehyph:kbDehyphNormForMatch(chunk.text,true)};
        // v15.14: operator-preserving twins of the two sources above. Built once per chunk;
        // consulted only for quotes kbQuoteInSource has already accepted.
        const srcOpNorm=kbNormForMatch(kbCanonOperators(chunk.text)),srcOpDehyph=kbDehyphNormForMatch(kbCanonOperators(chunk.text));
        // v15.11: pass-1 misses and pass-2 discards are counted SEPARATELY. v15.10 merged
        // them under one "By reason" heading printed directly beneath a sentence about the
        // first-pass count, so a real build read "182 first-pass quotes" and then a
        // breakdown summing to 190 — the extra 8 being that run's audit discards. The
        // numbers were right and the label was wrong.
        const missDetail=[],missByReason={},discardByReason={};
        let dehyphSaved=0;
        const noteMiss=(pass,f,mNorm=srcNorm,mDehyph=srcDehyph,mToks=srcToks,mMarks=srcMarks)=>{
          const reason=kbClassifyQuoteMiss(f.sourceQuote,mNorm,mDehyph,mToks,mMarks);
          if(!reason)return;
          const bucket=pass===1?missByReason:discardByReason;
          bucket[reason]=(bucket[reason]||0)+1;
          // Capped: a pathological chunk should not put thousands of textbook quotes in memory.
          if(missDetail.length<25)missDetail.push({pass,reason,quote:String(f.sourceQuote||'').slice(0,240),fact:String(f.text||'').slice(0,160),latteBucket:f.latteBucket||null});
        };
        // v15.14: operator disagreements are counted SEPARATELY from quote misses. These are
        // quotes that VERIFIED — every word is present — but whose comparator or arrow does not
        // survive the check. Folding them into quoteMiss would bury them inside a number the
        // panel already explains away as typesetting, which is the opposite of what they mean.
        const opDetail=[];let opMismatch=0;
        const noteOp=(pass,f)=>{
          opMismatch++;
          if(opDetail.length<25)opDetail.push({pass,quote:String(f.sourceQuote||'').slice(0,240),fact:String(f.text||'').slice(0,160),latteBucket:f.latteBucket||null});
        };
        let meta=null,parsed=null,primaryResponse=null;
        // ---- Pass 1: extraction ----
        try{
          // v20.2: place static KB_EXTRACTION_PROMPT + focusBlock in systemInstruction for implicit prefix caching across all chunks,
          // and opt into SSE streaming transport (stream:true) so slow Hydrogen xhigh / Argon high reasoning re-arms the 900s watchdog per SSE frame.
          const raw=await geminiRequest(cfg.apiKey,model,{systemInstruction:{parts:[{text:KB_EXTRACTION_PROMPT+focusBlock}]},contents:[{parts:[{text:'SOURCE CHUNK SCOPE: ONE supplied source chunk named "'+file.name+'" ('+chunk.label+')\nSOURCE FILE: '+file.name+'\nSOURCE RANGE: '+chunk.label+'\n'+chunk.text}]}],generationConfig:{responseMimeType:'application/json',...(typeof KB_EXTRACTION_JSON_SCHEMA==='object'?{responseJsonSchema:KB_EXTRACTION_JSON_SCHEMA}:{}),thinkingConfig:{thinkingLevel:level}}},{signal:laneSignal,retries:2,stream:true,onMeta:m=>{meta=m;}});
          // v16.7: retain raw model evidence when shape validation quarantines a response.
          primaryResponse={text:raw,meta};
          parsed=kbValidateExtractionEnvelope(extractJSON(raw));
        }catch(e){
          // A truncated chunk is split and requeued rather than discarded. On Gemini 3
          // thinking and output share one budget, so a dense chunk at high thinking can
          // hit the ceiling mid-JSON — halving it recovers the content instead of losing it.
          // v17.13: geminiRequest now rejects JSON cut off at the ceiling (e.truncated) instead of returning it, so the
          // split moved here from after the call; the partial text stays as this chunk's evidence.
          if(e&&e.truncated){
            primaryResponse={text:e.partialText||'',meta};
            const halves=kbSplitChunk(chunk);
            if(halves&&job.depth<4){
              owned_addLog(`↯ ${tag} hit the token ceiling — splitting into ${halves.map(h=>h.label).join(' + ')} and retrying`,'warn');
              total+=passesPerChunk;queue.unshift(...halves.map((h,i)=>({file,chunk:h,role:jobRole,depth:job.depth+1,order:[...result.order,i]})));return;
            }
            e=new Error('output hit MAX_TOKENS and cannot be split further');
          }else if(e&&e.finishReason==='RECITATION'){
            // v23.1: Gemini RECITATION stops a whole multi-page chunk mid-stream; halving and requeuing via kbSplitChunk
            // recovers surrounding pages and paragraphs while isolating any flagged slice instead of losing the full chunk.
            primaryResponse={text:e.partialText||'',meta};
            const halves=kbSplitChunk(chunk);
            if(halves&&job.depth<4){
              owned_addLog(`↯ ${tag} stopped by RECITATION filter — splitting into ${halves.map(h=>h.label).join(' + ')} and retrying`,'warn');
              total+=passesPerChunk;queue.unshift(...halves.map((h,i)=>({file,chunk:h,role:jobRole,depth:job.depth+1,order:[...result.order,i]})));return;
            }
            e=new Error('Response stopped by the provider: RECITATION (cannot be split further)');
          }
          if(geminiHaltsBatch(e))throw e; // v17.4: a deferred retry, an exhausted quota or a permanent HTTP failure stops the build; kbRunLanes settles the other lane first
          const pe=safeErr(e);
          problems.push(tag+': '+pe);
          result.stat={tag,file:file.name,label:chunk.label,chars:chunk.text.length,facts:0,recovered:0,discarded:0,quoteMiss:0,quoteMissDetail:[],quoteMissByReason:{},discardByReason:{},dehyphSaved:0,opMismatch:0,opDetail:[],primaryResponse,failed:true};finished.push(result);
          owned_addLog(`✕ ${tag}: ${pe}`,'err');bump(verifyPass?2:1);return;
        }
        let nFacts=(parsed.conditions||[]).reduce((n,c)=>n+((c.facts||[]).length),0);
        // Quote spot-check on pass 1: flag only. pdf.js mangles spacing, so a failed
        // match is weak evidence — and dropping a primary fact would cause the very
        // omission this whole feature exists to prevent.
        // v16.7: denominator and original pointer evidence belong to this exact source chunk.
        let quoteMiss=0,quoteChecked=0,quoteMissing=0;const sourcePointerEvidence=[];
        // v15.11: the authoritative check now includes the de-hyphenated fallback. The
        // second call re-tests the plain matcher purely to count what the fallback rescued,
        // so the panel can show the fix earning its keep — and show it stop, if it ever does.
        for(const c of parsed.conditions||[])for(const f of c.facts||[]){
          // v16.7: model pointers are claims; only the runtime knows the file/range it read.
          const bound={filename:file.name,location:chunk.label};
          sourcePointerEvidence.push({condition:c.name,fact:f.text,modelPointer:f.sourcePointer??null,boundPointer:bound});
          f.sourcePointer=bound;
          if(!String(f.sourceQuote||'').trim()){quoteMissing++;continue;}
          quoteChecked++;
          if(!kbQuoteInSource(f.sourceQuote,srcNorm,srcDehyph,srcMarks)){quoteMiss++;noteMiss(1,f);continue;}
          if(!kbQuoteInSource(f.sourceQuote,srcNorm,null,srcMarks))dehyphSaved++;
          if(!kbQuoteOperatorsAgree(f.sourceQuote,srcOpNorm,srcOpDehyph))noteOp(1,f);
        }
        result.parts.push(Object.assign(parsed,{source:Object.assign({},parsed.source,{filename:file.name,range:chunk.label},srcRoleMeta)}));
        bump(1);
        owned_addLog(`✓ ${tag} — ${nFacts} fact(s)`,'ok');

        // ---- Pass 2: omission audit (optional) ----
        let recovered=0,discarded=0,auditStatus=verifyPass?'pending':'not-run',auditResponse=null;
        if(verifyPass&&auditHalt){auditStatus='skipped';bump(1);}
        else if(verifyPass){
          if(laneSignal.aborted)throw new DOMException('Aborted','AbortError');
          // v18.4: the inventory shows a fact's box or table label, so the audit can check every printed box and table against it.
          let vmeta=null;
          try{
            const inventory=(parsed.conditions||[]).map(c=>`# ${c.name}${c.entryRole==='concept'?' [CONCEPT OVERVIEW]':c.concept?' [Exemplar of '+c.concept+']':''}\n`+(c.facts||[]).map(f=>`- [${f.latteBucket}]${typeof f.sourceLabel==='string'&&f.sourceLabel.trim()?' ['+f.sourceLabel.trim()+']':''}${f.trapRole?' [trap:'+f.trapRole+']':''} ${f.text}`).join('\n')).join('\n\n')||'(nothing was extracted from this chunk)';
            // v23.1: auditQueue lets an omission audit stopped by RECITATION halve and retry sub-chunks instead of losing all audit recovery on the chunk.
            const auditQueue=[{chunk,depth:job.depth}],allMissed=[],auditRawParts=[];
            let auditFailedPartErr=null,lastRecitationPartial='';
            while(auditQueue.length){
              if(laneSignal.aborted)throw new DOMException('Aborted','AbortError');
              const ac=auditQueue.shift();
              try{
                // v20.2: place static KB_VERIFY_PROMPT + focusBlock in systemInstruction and enable SSE keep-alive streaming (stream:true).
                const vraw=await geminiRequest(cfg.apiKey,auditCfg.model,{systemInstruction:{parts:[{text:KB_VERIFY_PROMPT+focusBlock}]},contents:[{parts:[{text:'(A) SOURCE CHUNK — '+file.name+' ('+ac.chunk.label+')\n'+ac.chunk.text},{text:'(B) FACTS ALREADY EXTRACTED FROM THIS CHUNK\n'+inventory}]}],generationConfig:{responseMimeType:'application/json',...(typeof KB_VERIFY_JSON_SCHEMA==='object'?{responseJsonSchema:KB_VERIFY_JSON_SCHEMA}:{}),thinkingConfig:{thinkingLevel:auditCfg.level}}},{signal:laneSignal,retries:1,stream:true,onMeta:m=>{vmeta=m;}});
                // v16.7: a missing/wrong-shaped omission inventory is unresolved evidence, not zero omissions.
                auditResponse={text:auditRawParts.length?auditRawParts.concat([vraw]).join('\n'):vraw,meta:vmeta};
                const vp=kbValidateExtractionEnvelope(extractJSON(vraw),true);
                auditRawParts.push(vraw);
                if(vp.missed.length){
                  const sub=ac.chunk===chunk?null:(()=>{const norm=kbNormForMatch(ac.chunk.text);return{norm,dehyph:kbDehyphNormForMatch(ac.chunk.text),toks:new Set(norm.split(' ')),marks:{norm:kbNormForMatch(ac.chunk.text,true),dehyph:kbDehyphNormForMatch(ac.chunk.text,true)}};})();
                  for(const f of vp.missed)allMissed.push({fact:f,label:ac.chunk.label,sub});
                }
              }catch(aeSub){
                if(aeSub&&aeSub.name==='AbortError')throw aeSub;
                if(aeSub&&aeSub.finishReason==='RECITATION'){
                  lastRecitationPartial=aeSub.partialText||lastRecitationPartial;
                  const aHalves=kbSplitChunk(ac.chunk);
                  if(aHalves&&ac.depth<4){
                    owned_addLog(`  ↯ audit for ${file.name} (${ac.chunk.label}) stopped by RECITATION filter — splitting into ${aHalves.map(h=>h.label).join(' + ')} and retrying`,'warn');
                    auditQueue.unshift(...aHalves.map(h=>({chunk:h,depth:ac.depth+1})));
                    continue;
                  }
                  const subErr=Object.assign(new Error('Response stopped by the provider: RECITATION (cannot be split further)'),{finishReason:'RECITATION',partialText:aeSub.partialText||''});
                  if(ac.depth===job.depth&&!auditRawParts.length&&!auditQueue.length)throw subErr;
                  auditFailedPartErr=subErr;
                  problems.push(file.name+' ('+ac.chunk.label+') [audit]: '+safeErr(subErr));
                  owned_addLog(`  ⚠ audit failed for ${file.name} (${ac.chunk.label}): ${safeErr(subErr)}`,'warn');
                  continue;
                }
                if(ac.depth===job.depth&&!auditRawParts.length)throw aeSub;
                const subMsg=safeErr(aeSub);
                auditFailedPartErr=aeSub;
                problems.push(file.name+' ('+ac.chunk.label+') [audit]: '+subMsg);
                owned_addLog(`  ⚠ audit failed for ${file.name} (${ac.chunk.label}): ${subMsg}`,'warn');
                if(geminiHaltsBatch(aeSub)){
                  if(!auditHalt){auditHalt=subMsg;owned_addLog('  ⚠ The omission audit stopped: it was not sent for the remaining chunks, whose extracted facts are kept without an audit.','warn');problems.push('omission audit stopped after '+file.name+' ('+ac.chunk.label+'): '+auditHalt);}
                  break;
                }
              }
            }
            if(allMissed.length){
              // Code-enforced grounding: a recovered fact survives only if its claimed
              // verbatim quote is actually present in this chunk. Additive content gets
              // the strict rule; the risk profile is inverted from pass 1.
              const byCond=new Map();
              for(const {fact:f,label:srcLabel,sub:acSub} of allMissed){
                if(!String(f.text||'').trim())continue;
                if(acSub&&!kbQuoteInSource(f.sourceQuote,acSub.norm,acSub.dehyph,acSub.marks)){discarded++;noteMiss(2,f,acSub.norm,acSub.dehyph,acSub.toks,acSub.marks);continue;}
                if(!kbQuoteInSource(f.sourceQuote,srcNorm,srcDehyph,srcMarks)){discarded++;noteMiss(2,f);continue;}
                if(!kbQuoteInSource(f.sourceQuote,srcNorm,null,srcMarks))dehyphSaved++;
                if(!kbQuoteOperatorsAgree(f.sourceQuote,srcOpNorm,srcOpDehyph))noteOp(2,f);
                const cn=String(f.conditionName||'').trim()||'Unsorted';
                if(!byCond.has(cn))byCond.set(cn,{facts:[],entryRole:null,concept:'',contrastPartners:[]});
                // v19.2: lift any condition-level entryRole/concept/contrastPartners returned on a recovered fact onto its condition slot.
                const{conditionName,entryRole:fRole,concept:fConcept,contrastPartners:fPartners,...rest}=f;
                const slot=byCond.get(cn);
                if(fRole==='concept'||fRole==='exemplar')slot.entryRole=slot.entryRole==='concept'?'concept':fRole;
                if(!slot.concept&&typeof fConcept==='string'&&fConcept.trim())slot.concept=fConcept.trim();
                if(Array.isArray(fPartners))for(const cp of fPartners)if(typeof cp==='string'&&cp.trim())slot.contrastPartners.push(cp.trim());
                slot.facts.push({...rest,recovered:true,sourcePointer:{filename:file.name,location:srcLabel}});
                recovered++;
              }
              if(recovered)result.parts.push({source:{filename:file.name,range:chunk.label+' (recovered)',...srcRoleMeta},conditions:[...byCond.entries()].map(([name,slot])=>({name,aliases:[],...(slot.entryRole?{entryRole:slot.entryRole}:{}),...(slot.concept&&slot.entryRole!=='concept'?{concept:slot.concept}:{}),...(slot.contrastPartners.length?{contrastPartners:[...new Set(slot.contrastPartners)]}:{}),facts:slot.facts}))});
            }
            if(auditFailedPartErr&&!auditRawParts.length){
              auditStatus='failed';
              auditResponse={text:lastRecitationPartial,meta:vmeta};
            }else{
              // v18.0 (review L12): a 'truncated' status and warning followed here, but since v17.13 geminiRequest rejects a
              // JSON reply cut off at the ceiling (the catch below keeps its partial text), so a returned audit is complete.
              auditStatus=auditFailedPartErr?'partial':'complete';
              owned_addLog(`  ↳ audit${auditFailedPartErr?' (partial)':''}: +${recovered} recovered${discarded?`, ${discarded} discarded (quote not found in source)`:''}`,recovered?'ok':'');
            }
          }catch(e){
            if(e.name==='AbortError')throw e;
            auditStatus='failed';
            // v17.13: a truncated audit reply is now rejected by geminiRequest before it reaches the line above that kept
            // it; its partial text stays as this chunk's audit evidence, as an unparseable reply's did.
            if(e&&e.truncated)auditResponse={text:e.partialText||'',meta:vmeta};
            else if(e&&e.finishReason==='RECITATION')auditResponse={text:e.partialText||'',meta:vmeta};
            const ae=safeErr(e);
            problems.push(tag+' [audit]: '+ae);
            owned_addLog(`  ⚠ audit failed for ${tag}: ${ae}`,'warn');
            // v17.15 (review M3): the audit pass ignored the halting rule, so with a separate audit model every remaining
            // chunk sent a doomed audit request. It now stops for the remaining chunks; their extracted facts are kept.
            if(geminiHaltsBatch(e)&&!auditHalt){auditHalt=ae;owned_addLog('  ⚠ The omission audit stopped: it was not sent for the remaining chunks, whose extracted facts are kept without an audit.','warn');problems.push('omission audit stopped after '+tag+': '+auditHalt);}
          }
          bump(1);
        }
        if(opMismatch)owned_addLog(`  ⚠ ${tag}: ${opMismatch} verified quote(s) disagree with the source on a comparator or arrow — check these by eye`,'err');
        result.stat={tag,file:file.name,label:chunk.label,chars:chunk.text.length,facts:nFacts,recovered,discarded,auditStatus,quoteChecked,quoteMissing,quoteMatched:quoteChecked-quoteMiss,sourcePointerEvidence,primaryResponse,auditResponse,quoteMiss,quoteMissDetail:missDetail,quoteMissByReason:missByReason,discardByReason,dehyphSaved,opMismatch,opDetail,failed:false};finished.push(result);
      };
      // v17.4: a halting transport error stops scheduling. Completed chunks are never committed by a stopped
      // build, exactly as for a cancelled one, so the message says what was attempted and what was never sent.
      try{await kbRunLanes(queue,laneCount,processJob,controller.signal);}
      catch(e){
        if(e.name==='AbortError')throw e;
        owned_addLog(`■ Extraction stopped: ${finished.length+1} chunk(s) attempted, ${queue.length} never sent. Nothing was committed.`,'err');
        throw new Error(`Extraction stopped after ${finished.length+1} attempted chunk(s); ${queue.length} chunk(s) were not sent. `+safeErr(e));
      }
      // v17.3: chunk order, not completion order, decides fact numbering and diagnostics order.
      for(const entry of finished.sort((a,b)=>kbCompareOrder(a.order,b.order))){parts.push(...entry.parts);stats.push(entry.stat);}
      // v16.7: publish diagnostics even when every chunk failed; a failed build never replaces the KB.
      // v19.0: persist atomic numberedPoints alongside the KB so Point IDs never shift and auditKbFacts can run.
      const kb=parts.length?mergeLatteParts(parts,course,exam,kbPoints,{concepts:_concepts,conceptAuto:_conceptAuto,capBridgeTier:_capBridgeTier,quarter:_quarter,acuityTier:_acuityTier,examBlock:_examBlock}):null;
      // v17.15 (review H11): facts the restore check would reject are left out and named, so the saved copy reloads.
      if(kb&&kb.dropped&&kb.dropped.length){
        const sample=kb.dropped.slice(0,5).map(d=>d.condition+': '+d.reason+' — "'+d.text+'"').join('; ');
        owned_addLog('  ⚠ '+kb.dropped.length+' extracted fact(s) were left out because they could not be saved and reloaded: '+sample+(kb.dropped.length>5?'; …':''),'warn');
        problems.push(kb.dropped.length+' fact(s) left out (unknown category or non-text field): '+sample);
      }
      // v18.4: provenance the build could not read, and the entries normalizeKbEntities gave facts.
      if(kb&&kb.coerced&&kb.coerced.length){
        const skCoerced=kb.coerced.filter(d=>String(d.reason||'').includes('sourceKind'));
        const trapCoerced=kb.coerced.filter(d=>String(d.reason||'').includes('trapRole'));
        const conceptCoerced=kb.coerced.filter(d=>!String(d.reason||'').includes('sourceKind')&&!String(d.reason||'').includes('trapRole'));
        if(skCoerced.length){
          const sample=skCoerced.slice(0,5).map(d=>d.condition+': '+d.reason+' — "'+d.text+'"').join('; ');
          owned_addLog('  ⚠ '+skCoerced.length+' fact(s) had an unknown sourceKind and were read as prose: '+sample+(skCoerced.length>5?'; …':''),'warn');
          problems.push(skCoerced.length+' fact(s) with an unknown sourceKind read as prose: '+sample);
        }
        if(trapCoerced.length){
          const sample=trapCoerced.slice(0,5).map(d=>d.condition+': '+d.reason+' — "'+d.text+'"').join('; ');
          owned_addLog('  ⚠ '+trapCoerced.length+' trap field(s) ignored: '+sample+(trapCoerced.length>5?'; …':''),'warn');
          problems.push(trapCoerced.length+' trap field(s) ignored: '+sample);
        }
        if(conceptCoerced.length){
          const sample=conceptCoerced.slice(0,5).map(d=>d.condition+': '+d.reason+' — "'+d.text+'"').join('; ');
          owned_addLog('  ⚠ '+conceptCoerced.length+' concept field(s) ignored: '+sample+(conceptCoerced.length>5?'; …':''),'warn');
          problems.push(conceptCoerced.length+' concept field(s) ignored: '+sample);
        }
      }
      if(kb&&kb.entityReport&&kb.entityReport.summary)owned_addLog('  ↳ '+kb.entityReport.summary,'ok');
      if(kb&&kb.hoistedShared>0)owned_addLog('  ↳ Concept hoist: consolidated '+kb.hoistedShared+' duplicate sibling-exemplar fact(s) onto their parent Concept Overview as shared care.','ok');
      const flagged=kbFlagUnderextraction(stats,scoped);
      // v15.11: two independent rollups. byReason sums to quoteMiss and discardByReason
      // sums to discarded — each reconciles against the number printed next to it, which
      // the single merged rollup in v15.10 did not.
      const byReason={},discardByReason={};
      for(const s of stats){
        for(const k of Object.keys(s.quoteMissByReason||{}))byReason[k]=(byReason[k]||0)+s.quoteMissByReason[k];
        for(const k of Object.keys(s.discardByReason||{}))discardByReason[k]=(discardByReason[k]||0)+s.discardByReason[k];
      }
      owned_setDiag({buildStatus:kb?'complete':'failed',chunks:flagged,gaps:kb?kbBucketGaps(kb):[],
        recovered:stats.reduce((n,s)=>n+s.recovered,0),
        discarded:stats.reduce((n,s)=>n+s.discarded,0),
        quoteMiss:stats.reduce((n,s)=>n+s.quoteMiss,0),
        quoteChecked:stats.reduce((n,s)=>n+(s.quoteChecked||0),0),quoteMissing:stats.reduce((n,s)=>n+(s.quoteMissing||0),0),quoteMatched:stats.reduce((n,s)=>n+(s.quoteMatched||0),0),
        byReason,discardByReason,dehyphSaved:stats.reduce((n,s)=>n+(s.dehyphSaved||0),0),
        opMismatch:stats.reduce((n,s)=>n+(s.opMismatch||0),0),
        opDetail:stats.flatMap(s=>(s.opDetail||[]).map(d=>({...d,tag:s.tag}))).slice(0,60),
        quality,composition,diagnosticsUnavailable,chunkChars,overlapUnits,lanes:laneCount,
        model,level,auto:cfg.autoProfile,verified:verifyPass,focus:hasFocusText?(scoped?'scope':'prioritize'):null});
      owned_setWarnings(problems);
      if(!kb)throw new Error('No source chunk completed successfully. '+problems.join(' | '));
      if(!replacementSlot.current.current(run))return;
      if(typeof ownBuildKbRef!=='undefined')ownBuildKbRef.current=kb;
      K.setKnowledgeBase(kb);owned_setSelected(kb.conditions[0]?.id||null);
      owned_setProg(100);
      owned_addLog(`Knowledge Base built: ${kb.conditions.length} condition(s), ${(kb.conditions||[]).reduce((n,c)=>n+(c.facts||[]).length,0)} fact(s).`,'ok');
    }catch(e){if(replacementSlot.current.owns(run))setError(e.name==='AbortError'?'Knowledge Base extraction cancelled. Completed chunks were not committed.':safeErr(e));}
    finally{if(replacementSlot.current.finish(run)){abortRef.current=null;setBusy(false);}}
  };
  // v15.10: the diagnostics panel is a scroll box that the next build discards (payload builder hoisted to kbBuildExportDiag in v21.9).
  return build();
}
// ── BEGIN ANKI RUNNERS ──
const ANKI_CHUNK_CHARS=12000,ANKI_OVERLAP_PAGES=2;
// v21.10 (Phase 5 M5/M6): split static V4/V3 source-audit protocol into systemInstruction and constrain V4 responses via responseJsonSchema.
const _ANKI_REF_SCHEMA={type:'object',required:['start','end'],properties:{start:{type:'integer'},end:{type:'integer'}}};
const ANKI_SOURCE_AUDIT_V4_JSON_SCHEMA={type:'object',required:['factReviews','noteReviews','findings'],properties:{factReviews:{type:'array',items:{type:'object',required:['factId','inventory','targets'],properties:{factId:{type:'string'},inventory:{type:'array',items:{type:'object',required:['sourceRef','role','reason'],properties:{sourceRef:_ANKI_REF_SCHEMA,role:{type:'string',enum:['target','context']},reason:{type:'string'}}}},targets:{type:'array',items:{type:'object',required:['sourceRef','status','noteRefs','contextRefs'],properties:{sourceRef:_ANKI_REF_SCHEMA,status:{type:'string',enum:['tested','visible-only','extra-only','missing','source-conflict','manual-excluded','out-of-tier','invalid-note']},noteRefs:{type:'array',items:{type:'object',required:['noteId','clozeIndices'],properties:{noteId:{type:'string'},clozeIndices:{type:'array',items:{type:'integer'}}}}},contextRefs:{type:'array',items:{type:'object',required:['noteId','field'],properties:{noteId:{type:'string'},field:{type:'string',enum:['text','extra']}}}}}}}}}},noteReviews:{type:'array',items:{type:'object',required:['noteId','text','extra'],properties:{noteId:{type:'string'},text:{type:'object',required:['status','evidence'],properties:{status:{type:'string',enum:['supported','unsupported','changed-meaning','source-conflict','empty']},evidence:{type:'array',items:{type:'object',required:['factId','sourceRef'],properties:{factId:{type:'string'},sourceRef:_ANKI_REF_SCHEMA}}}}},extra:{type:'object',required:['status','evidence'],properties:{status:{type:'string',enum:['supported','unsupported','changed-meaning','source-conflict','empty']},evidence:{type:'array',items:{type:'object',required:['factId','sourceRef'],properties:{factId:{type:'string'},sourceRef:_ANKI_REF_SCHEMA}}}}}}}},findings:{type:'array',items:{type:'object',required:['code','message'],properties:{code:{type:'string'},factIds:{type:'array',items:{type:'string'}},noteIds:{type:'array',items:{type:'string'}},message:{type:'string'},suggestion:{type:['string','null']},sourceRefs:{type:'array',items:{type:'object',properties:{factId:{type:'string'},sourceRef:_ANKI_REF_SCHEMA}}}}}}}};
function ankiSplitSourceAuditPrompt(fullPrompt){
  const s=String(fullPrompt||''),marker='\n\nAUDIT PACKET:\n';
  const cut=s.indexOf(marker);
  return cut>0?{systemInstruction:s.slice(0,cut),userPrompt:s.slice(cut+2)}:{systemInstruction:undefined,userPrompt:s};
}
async function ankiRunSourceAuditWithEnv(env){
  const {sourceAudit,auditBusy,busy,auditRun,auditInputs,cfg,setSourceAudit,setAuditBusy}=env;
  const runSourceAudit=async()=>{
    if(!sourceAudit||!sourceAudit.preparedAt||auditBusy||busy||auditRun.current||!ankiSourceAuditCurrent(sourceAudit,auditInputs.current))return;
    const pending=ankiSourceAuditPending(sourceAudit);
    if(!pending.length&&sourceAudit.status==='complete')return;
    if(pending.length&&!cfg.apiKey){setSourceAudit(p=>({...p,message:'Enter an API key before running the source check.'}));return;}
    if(pending.some(group=>!(sourceAudit.prompts||[]).some(p=>p.groupId===group.id&&typeof p.text==='string'))){setSourceAudit(p=>({...p,message:'Captured request text is unavailable. Prepare a new source check.'}));return;}
    // v16.3: preserve accepted results and every prior attempt while starting a new explicit session.
    const at=new Date().toISOString(),apiKey=cfg.apiKey;
    const run={...sourceAudit,startedAt:sourceAudit.startedAt||at,finishedAt:null,ctl:new AbortController(),results:[...(sourceAudit.results||[])],responses:(sourceAudit.responses||[]).map(r=>({...r})),failures:[...(sourceAudit.failures||[])],failureHistory:[...(sourceAudit.failureHistory||[])],sessions:[...(sourceAudit.sessions||[]),{session:(sourceAudit.sessions||[]).length+1,groupIds:pending.map(g=>g.id),startedAt:at,finishedAt:null,status:'running'}]};
    auditRun.current=run;setAuditBusy(true);
    const publish=(status,message='')=>setSourceAudit(ankiSourceAuditState(run,status,message));
    const guard=()=>{
      if(auditRun.current!==run)return false;
      if(!ankiSourceAuditCurrent(run,auditInputs.current)){run.ctl.abort();publish('interrupted','Notes or source changed. Prepare a new check.');return false;}
      return true;
    };
    const errorText=e=>redactApiSecrets(e?.message||e||'Source check failed.',apiKey);
    const failure=(group,response,type,e)=>{
      const item={groupId:group.id,error:errorText(e),detail:e?.detail||{groupId:group.id},attempt:response.attempt,at:new Date().toISOString(),type};
      response.error=item.error;response.detail=item.detail;response.type=type;
      run.failures=[...run.failures.filter(f=>f.groupId!==group.id),item];run.failureHistory.push(item);
    };
    publish('running');
    try{
      for(const group of pending){
        if(!guard())return;
        const previous=run.responses.filter(r=>r.groupId===group.id),attempt=Math.max(0,...previous.map((r,i)=>Number.isInteger(r.attempt)?r.attempt:i+1))+1;
        const response={groupId:group.id,attempt,startedAt:new Date().toISOString(),finishedAt:null,raw:null,usage:null,truncated:false};
        run.responses.push(response);publish('running');
        let raw;
        try{
          const _rawPrompt=run.prompts.find(p=>p.groupId===group.id).text;
          const _sp=typeof ankiSplitSourceAuditPrompt==='function'?ankiSplitSourceAuditPrompt(_rawPrompt):{systemInstruction:undefined,userPrompt:_rawPrompt};
          const _gc=group.protocolVersion===4&&typeof ANKI_SOURCE_AUDIT_V4_JSON_SCHEMA==='object'?{responseMimeType:'application/json',responseJsonSchema:ANKI_SOURCE_AUDIT_V4_JSON_SCHEMA}:undefined;
          raw=await callGemini(apiKey,run.model,[{text:_sp.userPrompt}],{thinkingLevel:run.thinkingLevel,signal:run.ctl.signal,stream:true,...(_sp.systemInstruction?{systemInstruction:_sp.systemInstruction}:{}),...(_gc?{generationConfig:_gc}:{}),onMeta:m=>{if(auditRun.current===run&&!run.ctl.signal.aborted){if(m.usage)response.usage={...m.usage};if(m.truncated)response.truncated=true;}}});
        }catch(e){
          if(!guard())return;
          response.finishedAt=new Date().toISOString();if(e.name==='AbortError')response.aborted=true;
          // v24.0: V4 JSON-mode MAX_TOKENS rejects with e.truncated=true; quarantine the oversized group with partialText and continue running remaining independent groups.
          if(e&&e.truncated){
            response.raw=e.partialText||'';response.truncated=true;
            failure(group,response,'truncated',e);publish('running');continue;
          }
          failure(group,response,'transport',e);publish(e.name==='AbortError'?'cancelled':'failed',errorText(e));return;
        }
        if(!guard())return;
        response.raw=raw;response.finishedAt=new Date().toISOString();
        // v16.3: a malformed or truncated group is quarantined; other independent groups still run.
        if(response.truncated){failure(group,response,'truncated',Error('Source-check response was truncated.'));publish('running');continue;}
        try{
          // v16.4: a bad record cannot discard independently validated receipts, or make this group complete.
          const parsed=group.protocolVersion===4?ankiParseSourceAuditV4(raw,group):ankiParseSourceAudit(raw,group);
          const prior=run.results.find(r=>r.groupId===group.id);
          const result={groupId:group.id,...(group.protocolVersion===4?ankiMergeSourceAuditResult(prior,parsed,group):parsed)};
          run.results=[...run.results.filter(r=>r.groupId!==group.id),result];
          response.retainedRecords={facts:result.factReviews.length,notes:result.noteReviews.length,findings:result.findings.length};
          // v16.4: complementary partial attempts can complete a group without either raw response passing in full.
          response.unresolved=parsed.unresolved||[];response.accepted=parsed.complete!==false;response.groupComplete=result.complete!==false;
          response.acceptedRecords={facts:parsed.factReviews.length,notes:parsed.noteReviews.length,findings:parsed.findings.length};
          if(response.groupComplete)run.failures=run.failures.filter(f=>f.groupId!==group.id);
          else{const issue=Error('Some required source-check records remain unresolved. Valid records are retained.');issue.detail=result.unresolved[0]||{groupId:group.id};failure(group,response,'validation',issue);}
        }catch(e){failure(group,response,'validation',e);}
        publish('running');
      }
      const remaining=ankiSourceAuditPending(run).length;
      publish(remaining?'partial':'complete',remaining?'Some required records need another check. Valid records and all attempts are retained.':'');
    }catch(e){if(guard())publish(e.name==='AbortError'?'cancelled':'failed',errorText(e));}
    finally{if(auditRun.current===run){auditRun.current=null;setAuditBusy(false);}}
  };
  return runSourceAudit();
}
async function ankiRunWithEnv(env){
  const {cfg,log,K,ankiConditionFilter,ankiScopeMode,rxTargetFactIds=null,cancelSourceAudit,setBusy,setProg,setLogs,setInterruptedRun,activeRun,setAbortCtl,model,toolLevel,outcomes,points,focusContext,currentKB,buildFocusBlock,setLiveKB,setSourceAudit,setInspectNote,setShowUncovered,setNotePage,setEditBlocked,setBatch,setCards,setLedger}=env;
  const run=async()=>{
    if(!cfg.apiKey){log('Enter API key first.','err');return;}
    if(!(K.knowledgeBase.conditions||[]).length){log('Build the P-LATE Knowledge Base first.','err');return;}
    // v17.4: the guard counted conditions, not facts, so a Knowledge Base whose conditions carry no facts cleared
    // the current deck and sent a header-only packet to the model. Nothing is cleared or sent now.
    if(!kbUsableFactCount(kbFactView(K.knowledgeBase))){log('The Knowledge Base has no facts to convert; the current cards were kept and nothing was sent to the model. Build or import a Knowledge Base with facts first.','err');return;}
    // v19.2 + v25.1: optional Anki concept/condition, scope, and leech-fact pre-filter; refuse cleanly before clearing or aborting when empty.
    const hasRxTargets=Array.isArray(rxTargetFactIds)&&rxTargetFactIds.length>0;
    const hasAnkiScope=Boolean(ankiConditionFilter.trim()||ankiScopeMode!=='all'||hasRxTargets);
    const scopedView=hasAnkiScope?ankiFilterFactView(kbFactView(K.knowledgeBase,{boxTableFirst:true}),ankiConditionFilter,ankiScopeMode,hasRxTargets?rxTargetFactIds:null):null;
    if(hasAnkiScope&&!kbUsableFactCount(scopedView)){log('The current Anki concept/scope filter matched no facts; the current cards were kept and nothing was sent to the model. Clear the filter or widen the scope.','err');return;}
    // v17.15 (review M17): the deck, its edits, Keep choices, review decisions and source-check report were cleared here,
    // before anything was generated, so a failed or cancelled run (429, bad key, network) left the tool empty. They now
    // stay until the new deck is complete; a running source check is still stopped.
    cancelSourceAudit();
    setBusy(true);setProg(0);setLogs([]);setInterruptedRun(null);
    // v15.17: capture identity before awaiting; a replaced KB or superseded run cannot publish.
    activeRun.current?.ctl.abort();
    const ctl=new AbortController();setAbortCtl(ctl);
    // v18.4: the snapshot, packet and validation read kbFactView, so medication, diagnostic and scoring-tool facts are
    // converted and checked like condition facts, and the packet lists each group's box and table facts first.
    let sourceKB=K.knowledgeBase,snapshot=ankiSourceSnapshot(kbFactView(sourceKB));
    if(scopedView)snapshot=ankiSourceSnapshot(scopedView);
    const runState={sourceKB,ctl,snapshot,model,thinkingLevel:toolLevel,startedAt:new Date().toISOString(),context:{outcomes,points,focusContext},rawResponses:[],chunkIssues:[],truncated:false};activeRun.current=runState;
    const isCurrent=()=>ankiRunIsCurrent(runState,activeRun.current,currentKB.current)&&(!K.isCurrentSource||K.isCurrentSource(sourceKB));
    const focusBlock=buildFocusBlock();
    try{
      log('Loading structured P-LATE Knowledge Base...','warn');
      const allTxt=kbForAnki(kbFactView(K.knowledgeBase,{boxTableFirst:true}));
      const packetTxt=scopedView?kbForAnki(scopedView):allTxt;
      const validation=validateLatteKnowledgeBase(scopedView||kbFactView(K.knowledgeBase));
      const errors=validation.filter(x=>x.severity==='error').length;
      if(errors)log(`Knowledge Base has ${errors} validation error(s). Cards will be generated, but source issues should be reviewed.`,'warn');
      log(`Knowledge Base ready: ${(scopedView?scopedView.conditions:K.knowledgeBase.conditions).length} conditions, ${kbUsableFactCount(scopedView||kbFactView(K.knowledgeBase))} facts${hasAnkiScope?' (filtered scope)':''}.`,'ok');
      const chunks=packetTxt.trim()?ankiChunkText(packetTxt,ANKI_CHUNK_CHARS,ANKI_OVERLAP_PAGES):[''];const n=chunks.length||1;
      log(`${n} chunk(s) — Knowledge Base — Model: ${model} [Thinking: ${toolLevel}]${cfg.autoProfile?' (auto)':''}${focusBlock?' — with focus context':''}`, 'warn');
      const chunkIds=chunks.map(ankiChunkFactIds),ledgers=[];runState.chunkIds=chunkIds;
      // v16.2: record runtime prompt hashes with generation, separately from later audit settings.
      runState.promptHashes={masterRuntimeSha256:await ankiSha256(ANKI_MASTER_PROMPT),adapterRuntimeSha256:null};
      if(!isCurrent())return;
      let all=[],allLedg='';
      for(let i=0;i<n;i++){
        if(!isCurrent())return;
        log(`Chunk ${i+1}/${n}...`,'warn');const parts=[];
        setLiveKB(0);
        const ctx=n>1?`\n\n[CHUNK ${i+1} of ${n}. Process ALL content.]`:'';
        const sourceLabel='═══ STRUCTURED P-LATE KNOWLEDGE BASE ═══'; // v15: v14 shipped a literal template placeholder as the header the model saw above every KB
        // v16.0: the former primary-note map concealed valid split-note support and visible-only coverage.
        // v16.2: source fidelity failures included invented definitions, lost qualifiers and visible-only list targets.
        // v16.5: allocate targets before composing, then reconcile actual masked reviews without changing the mapping wire format.
        // v16.6: pin source-owned tags and check qualifier/action changes plus targets displaced into Extra or smaller bundles.
        // v19.0: Step 7 — 4 exam-testable categories covering full P-LATE scope (including T & E), front-anchored clozes, closed sets vs open lists, and strict source grounding for priorities/thresholds.
        const kbAdapter=`\n\nKNOWLEDGE BASE ADAPTER — THIS RUN USES A STRUCTURED KNOWLEDGE BASE, NOT RAW PDF TEXT.
- The structured FACT lines below are the sole source of truth. Each already carries a source-grounded meaning, exactly one P-LATE bucket, and exactly one Tier. Strip all [P#] or [NONE] tags from card text.
- Convert ALL substantive supplied FACT lines (ZERO-SKIP — when uncertain whether a detail is testable, convert or pack it rather than mapping it to line #0) across four exam-testable categories covering full P-LATE scope:
  1. Clinical Discriminators: Hallmark vs. early findings, expected side effect vs. adverse reaction to report immediately, Condition A vs. Condition B, parallel taxonomic/classification sets (e.g., Types I–IV hypersensitivity, IgG–IgD, COX-1 vs. COX-2, A-delta vs. C fibers), bedside functional exams/scales, and priority/first actions.
  2. Exact Numeric Parameters: Normal lab ranges, therapeutic drug levels, hold parameters, demographic/age/screening cutoffs, infusion rate limits, and calculation formulas.
  3. Direct Clinical Associations: Pathophysiology/etiology mechanisms, drug classes/suffixes, mechanisms of action that dictate nursing care, reversal agents/antidotes, and definitive diagnostic tests.
  4. Nursing Interventions & Patient Education (P-LATE T & E): Specific nursing actions, pre-/post-procedure and administration safety rules, therapeutic positioning, contraindications, and actionable patient teaching (diet/activity rules, self-care, and signs to report to the provider), plus expected vs. worsening evaluation trends.
- Non-Lossy Multi-Cloze Packing (c1–c3 max): Keep deck size compact without dropping content by packing tightly linked companion facts (e.g., a causal mechanism, demographic risk cutoff, or pre-procedure safety check paired with its hallmark cue or intervention) onto one parent/delta note using {{c2::...}} and {{c3::...}} (hard cap of 3 distinct cloze indices per note; map every supporting fact-<n> ID to that note line in CODE BLOCK #2). NEVER omit or leave visible-only a 4th substantive target to stay under c3 — split into an additional note whenever needed so zero substantive facts are lost. When a FACT carries "Layer: bridge" in a mixed packet, prefer routing provider-scope diagnostic/prescribing background as concise supporting context or packing only RN-relevant mechanisms unless NP Bridge scope is explicitly requested.
- Front-Anchored Clozes: The text outside the cloze must uniquely cue the exact answer inside the blank (specify whether the blank asks for the earliest sign, hallmark finding, normal range, mechanism, antidote, patient teaching point, or priority action — never leave bare blanks like "treated with {{c1::...}}").
- Closed Sets vs. Open Symptom Lists: For open-ended symptom lists, split distinct hallmark, earliest, or dangerous cues across atomic notes (max 1–2 items per cloze; never drop a substantive source-supported target). For testable closed sets or triads (e.g., Cushing's triad, Beck's triad, classic SATA clusters), preserve the full set by stating the item count in words outside the blank and assigning one numbered cloze per item (e.g., "[Increased ICP] Cushing's triad (three classic findings): {{c1::bradycardia}}, {{c2::widening pulse pressure}}, and {{c3::irregular respirations}}").
- Strict Source Grounding for Priorities & Thresholds: Generate "first/priority action" cards or numeric hold-parameter cards ONLY when the KB explicitly states that sequence or number. Never invent ordering or numeric cutoffs from general NCLEX knowledge.
- Concept-Based Curriculum Clozes (when CONCEPT ROLE or Scope is supplied):
  1. Concept Bridge ("P"): When a condition carries "CONCEPT ROLE: Exemplar of <Concept>", anchor its Patho note front with "[<Concept> → <Exemplar>]" so the card tests how the exemplar's mechanism impairs or alters the overarching concept.
  2. Priority Differentiators: When a FACT carries "Scope: differentiator", state the clinical stakes in the visible front cue (e.g., "[<Exemplar>] Highest-priority bedside complication/action distinguishing this exemplar: {{c1::...}}") using only supplied source wording.
  3. Sibling-Exemplar Contrast: When two sibling exemplars of the same overarching concept appear in this chunk with contrasting source-supported hallmarks, diagnostics, or treatments, you may add a concise contrast note mapping BOTH fact IDs in CODE BLOCK #2 and tagging it "Topic::Contrast" (without a Condition:: tag) or the parent concept's canonical Condition:: tag; still ensure each exemplar's individual targets have hidden destinations.
- Exam-Trap Active-Recall Clozes (when Trap or Contrast metadata is supplied):
  1. Two-Step Slope & Pseudo-Improvement Clozes: When a FACT carries "Trap: trend-slope", "Trap: pseudo-improvement", or "Trap: therapy-overshoot", frame the visible front around the source-stated trajectory, percentage shift, or deceptive quietness cue and mask the clinical meaning or priority action in {{c1::...}} (use ONLY exact numbers, percentages, or qualitative shifts present in the supplied FACT line — NEVER invent illustrative patient serial numbers).
  2. Never-Click Guardrails: When a FACT carries "Trap: never-click", anchor a dedicated "[<Condition> — NEVER DO]" cloze testing the harmful action, mechanism misconception, wrong-sequence slow-onset choice, or misread cue and why it fails when stated in the source.
  3. Cross-System Hold Triangles & Dynamic Safety Monitors: When a FACT carries "Trap: hold-triangle" or "Trap: dynamic-monitor", test the drug + lab/clinical hold trigger together, and pair high-alert rescue therapies with their fast-changing efficacy or iatrogenic safety monitor (e.g., capillary blood glucose during IV insulin + dextrose) when stated in the source.
  4. Twin Tie-Breaker Contrasts: When two twin conditions in this chunk link to each other via "CONTRAST PARTNERS:" or "Contrast: <Condition>", you may add a concise tie-breaker contrast note mapping BOTH fact IDs in CODE BLOCK #2 and tagging it "Topic::Contrast" (without a Condition:: tag); still ensure each condition's individual targets have hidden destinations.
- Keep Extra empty unless the supplied FACT text explicitly gives a useful supporting explanation or contrast. Do not add cue captions or move unsupported claims into Text. Source-supported symptoms, risk groups, actions and timing still need hidden destinations; Extra is not their substitute. A term listed without a definition must not become a definition card unless this input actually defines it; do not supply missing mechanisms, frequency rankings, severity labels, or durations from memory. Check the definition and heading themselves, not just whether the answer term occurs in a FACT.
- Before combining FACTs, preserve each fact's independent population, trigger, action, timing and certainty (may, often, as prescribed, if indicated). Separate notes when a merger would change AND/OR, preparation versus administration, or distinct eligibility criteria. Keep potential actions conditional; do not turn keeping a treatment available into immediate administration. A lower-priority repetition must not hide a higher-priority source target in the selected tier.
- Never leave a substantive list member permanently visible merely to satisfy a cloze limit. Test that target elsewhere when needed, preserving equivalent units and inseparable clinical decisions.
- CODE BLOCK #1 (ANKI IMPORT): keep the master-prompt rules and the Text | Extra | Tags format EXACTLY. Use each fact's supplied P-LATE bucket and Tier tag verbatim — never reassign a bucket or downgrade a tier. Copy the supplied CANONICAL CONDITION TAG verbatim for that condition; aliases are reading cues, not replacement tag values. Do not abbreviate or derive a different spelling. If marked unavailable, retain source-faithful condition/topic labeling for review rather than inventing a supplied canonical token.
- Before composing notes, internally allocate each FACT's independently important clinical targets to planned note(s) and cloze index/indices, retaining the relation and qualifiers needed to test each target. Distinguish necessary supporting context from substantive actions, findings, adverse effects, values and list members; do not classify an important target as context merely to reduce note count. Generic supporting directives without a distinct clinical target may remain as context on a related note; map their IDs there.
- After shortening, splitting or combining notes, reconcile that allocation against the final note lines and actual masked review fronts. Count independent items inside each cloze answer as well as separate gaps; replacing a bundle with fewer targets must not displace the remaining targets. Every planned target needs a hidden destination with its required relation and source priority preserved; add or restore notes when a target became only visible Text, Extra, or absent. A fact-id link alone does not satisfy this check. Do not create a cloze whose label, hint or visible sibling already supplies its answer.
- When the source gives alternative unit representations of the same quantity, hide answer-equivalent representations together under the same cloze index whenever an exposed representation would reveal the answer. Do not confuse equal numbers serving different clinical roles with equivalent representations, and do not calculate replacement source values.
- Keep the allocation and reconciliation internal. Return only the existing two code blocks; do not add target inventories, cloze indices, commentary or extra fields to the FACT COVERAGE MAP.

CODE BLOCK #2 IS REDEFINED FOR THIS RUN — DISREGARD THE "COVERAGE LEDGER FORMAT" SECTION ABOVE (Drug Names, Numeric Values, etc. do NOT apply to structured input).
- CODE BLOCK #2 is a FACT COVERAGE MAP: one line per distinct fact-to-note association, ordered by supplied FACT id and then note line, formatted EXACTLY as:
    fact-<n> -> line #<m>
  where <m> is the 1-based note line in CODE BLOCK #1 supported by that fact.
- If one fact supports several notes, repeat its id on separate mapping lines, one destination per line. If several facts support one note, map each id to that same note.
- Every supplied FACT id MUST appear at least once, and every generated note MUST have at least one supporting FACT id. Never invent, rename, renumber, or omit an id. Do not repeat the same id-and-line pair. Put NO pipe character anywhere in CODE BLOCK #2.
- Use line #0 only when that fact supports no note; never combine line #0 with another destination for the same id.
- The Phase 4/5 zero-skip and "every indexed item appears in the coverage map" requirements still apply, measured against this fact-id map.
`;
        if(!runState.promptHashes.adapterRuntimeSha256)runState.promptHashes.adapterRuntimeSha256=await ankiSha256(kbAdapter);
        if(!isCurrent())return;
        const sysPrompt=ANKI_MASTER_PROMPT+focusBlock+kbAdapter;
        parts.push({text:sourceLabel+'\n\n'+(chunks[i]||'')+ctx});
        // v21.10 (Phase 4 + Phase 5 M5): hoist invariant ANKI_MASTER_PROMPT + focusBlock + kbAdapter into systemInstruction for Gemini implicit prefix caching across multi-chunk runs, and isolate transient single-chunk failures so already-succeeded chunks survive.
        let resp;
        try{
          resp=await callGemini(cfg.apiKey,model,parts,{systemInstruction:sysPrompt,thinkingLevel:toolLevel,signal:ctl.signal,onUpdate:t=>{if(isCurrent()){runState.partialResponse=t;setLiveKB(Math.round(t.length/102.4)/10);}},onMeta:m=>{if(isCurrent()&&m.truncated){runState.truncated=true;const th=m.usage?.thoughtsTokenCount||0;log(`  \u26a0 Chunk ${i+1} hit the ${(m.maxOutputTokens||65536).toLocaleString()}-token ceiling \u2014 cards are missing from the end.`+(th?` Thinking used ${th.toLocaleString()} tok of that budget.`:' Lower the chunk size.'),'err');}}});
        }catch(ce){
          if(n<=1||ce?.name==='AbortError'||ctl.signal.aborted||(typeof geminiHaltsBatch==='function'&&geminiHaltsBatch(ce))||ce?.status===401||ce?.status===403)throw ce;
          if(!isCurrent()){if(activeRun.current===runState)setInterruptedRun(ankiRunEvidence(runState,'cancelled'));return;}
          const cmsg=typeof redactApiSecrets==='function'?redactApiSecrets(ce?.message||ce,cfg.apiKey):String(ce?.message||ce||'Chunk failed');
          runState.chunkIssues.push({chunk:i+1,code:'chunk-error',message:cmsg});
          setProg(((i+1)/n)*100);log(`⚠ Chunk ${i+1} failed (${cmsg}) — continuing with remaining chunks.`,'err');
          continue;
        }
        if(!isCurrent()){if(activeRun.current===runState)setInterruptedRun(ankiRunEvidence(runState,'cancelled'));return;}
        runState.rawResponses.push(resp);runState.partialResponse='';
        // v16.5: this structured-KB run owns the hierarchical tag contract; generic parser calls do not.
        const{cards:cc,ledger:cl}=ankiParseCards(resp,i+1,'hierarchical-v1');ledgers.push({chunk:i+1,text:cl});all=[...all,...cc];allLedg+=cl?'\n--- Chunk '+(i+1)+' ---\n'+cl:'';
        // v16.7: a nonempty STOP response can still contain no note records; retain evidence and mark it incomplete.
        if(!cc.length)runState.chunkIssues.push({chunk:i+1,code:'no-note-records',message:'Response contained no usable note records.'});
        setProg(((i+1)/n)*100);log(`Chunk ${i+1} done — ${cc.length} received notes`,cc.length?'ok':'warn');
      }
      if(!runState.rawResponses.length&&runState.chunkIssues.some(x=>x.code==='chunk-error'))throw new Error('All chunks failed: '+runState.chunkIssues.map(x=>'Chunk '+x.chunk+': '+x.message).join('; '));
      // Key on the FULL normalized text. The old 120-char prefix key silently dropped
      // distinct notes that shared an opening — exactly the zero-skip guarantee v10c
      // works hardest to enforce. A surviving near-duplicate is deletable in the UI;
      // a dropped card is not recoverable.
      const mappingIssues=attachCoverageToCards(all,ledgers,snapshot,chunkIds);
      // v16.7: proven alias normalization can create exact duplicates; merge again while retaining original provenance.
      const normalized=ankiNormalizeConditionTags(ankiDedupeCards(all),snapshot);
      // v19.2: stamp Concept::, Scope::, and Trap:: tags after final dedupe so unioned factIds determine contrast/trap scope.
      let deduped=ankiDedupeCards(normalized.cards);deduped=ankiStampConceptTags(deduped,snapshot);deduped=ankiStampTrapTags(deduped,snapshot);deduped=ankiStampLayerTags(deduped,snapshot);
      if(normalized.changes.length)log('Normalized '+normalized.changes.length+' condition tag(s) from supplied aliases; original tags retained.','warn');
      if(normalized.issues.length)log(normalized.issues.length+' condition/source metadata discrepancy(s) need review.','warn');
      if(all.length-deduped.length>0)log(`Removed ${all.length-deduped.length} duplicate(s); their fact IDs were merged into the surviving cards.`,'warn');
      deduped.forEach(c=>{c.lint=lintAnkiCard(c);});
      // v15.7 B5: unsafe-abbreviation findings are WARN tier and kept OUT of `lint`, because
      // `lint` unchecks the card. A dose written "5.0 mg" is worth flagging, not discarding —
      // the fact is right and the card is still usable once you fix the transcription.
      deduped.forEach(c=>{
        const found=[];
        ankiUnsafeAbbrevScan(c.text,'Text',found);
        ankiUnsafeAbbrevScan(c.extra,'Extra',found);
        c.abbrev=found.map(x=>x.msg);
      });
      const abbrevCount=deduped.filter(c=>(c.abbrev||[]).length).length;
      if(abbrevCount)log(`⚠ ${abbrevCount} card(s) contain an error-prone dose abbreviation (q.d., IU, bare U, trailing/missing zero). They are still exportable — fix the transcription before drilling them.`,'warn');
      const lintCount=deduped.filter(c=>c.lint.length).length;
      if(!isCurrent())return;
      const completed={sourceKB,snapshot,chunkIds,context:runState.context,parsedNotes:all.length,rawCards:all,postDedupeNotes:deduped.length,rawResponses:runState.rawResponses,mappingIssues,truncated:runState.truncated,chunkIssues:runState.chunkIssues||[],model,thinkingLevel:toolLevel,startedAt:runState.startedAt,completedAt:new Date().toISOString(),promptHashes:runState.promptHashes,conditionTagChanges:normalized.changes,conditionTagOutcomes:normalized.outcomes};
      const summary=ankiBatchSummary(deduped,completed,true);
      completed.outcome=ankiGenerationOutcome(deduped,summary,completed);
      setSourceAudit(null);setInspectNote(null);setShowUncovered(false);setNotePage(0);setEditBlocked(null);
      setBatch(completed);setCards(deduped);setLedger(allLedg);
      log(completed.outcome.label+'! '+all.length+' received notes; '+deduped.length+' after dedupe; '+summary.kept.length+' kept notes → '+summary.reviews+' review cards.',completed.outcome.level);
      log('Facts linked to kept notes: '+summary.coveredCount+'/'+summary.total+'.','ok');
      if(mappingIssues.length)log(mappingIssues.length+' mapping diagnostics; inspect the Fact Coverage Map.','warn');
      if(lintCount)log(lintCount+' structurally invalid note(s) excluded from export; correct them in Table.','warn');
    }catch(e){if(isCurrent()||activeRun.current===runState){setInterruptedRun(ankiRunEvidence(runState,e.name==='AbortError'?'cancelled':'failed'));if(e.name==='AbortError')log('Cancelled. The previous deck, if any, is unchanged.','warn');else log('Error: '+e.message+' The previous deck, if any, is unchanged.','err');}}
    finally{if(activeRun.current===runState){activeRun.current=null;setBusy(false);setAbortCtl(null);setLiveKB(0);}}
  };
  return run();
}
// ── END ANKI RUNNERS ──
// v21.10 (Phase 5 M6): standard JSON Schemas for NCLEXExtractor inline, split, and AI-pair modes.
const _NCLEX_Q_PROPS={question:{type:'string'},correct_answer:{type:['string','null']},rationale:{type:['string','null']},priority_nursing_tip:{type:['string','null']},test_taking_strategy:{type:['string','null']},clinical_judgment_skill:{type:['string','null']},diseases_conditions:{type:'array',items:{type:'string'}},keywords:{type:'array',items:{type:'string'}}};
const NCLEX_INLINE_JSON_SCHEMA={type:'array',items:{type:'object',required:['question','correct_answer','rationale'],properties:_NCLEX_Q_PROPS}};
const NCLEX_SPLIT_JSON_SCHEMA={type:'array',items:{type:'object',required:['question_number','question','correct_answer','rationale'],properties:{question_number:{type:['integer','string','null']},..._NCLEX_Q_PROPS}}};
const NCLEX_AI_PAIR_JSON_SCHEMA={type:'array',items:{type:'object',required:['number','question','answer'],properties:{number:{type:['integer','string']},question:{type:'string'},answer:{type:['string','null']}}}};
async function nclexCallGeminiWithEnv(env,prompt,signal){
  const {toolLevel,cfg,model}=env;
  async function nclexCallGemini(prompt,signal){
    // Was 8192 — the legacy ceiling. A dense chunk overflowed it, the JSON came back
    // truncated, the bare parse threw, and the whole chunk was silently skipped.
    // v17.13: no ceiling here; geminiRequest sets the called model's own (65,536 for Hydrogen and, since v18.2, Argon).
    const gc={responseMimeType:'application/json'};gc.thinkingConfig={thinkingLevel:toolLevel};
    // v18.0 (review dead code): a "cut" flag copied onMeta's truncated field for the parse error below. Since v17.13
    // geminiRequest rejects JSON cut off at the ceiling (e.truncated) before returning, and the last meta of a returned
    // reply always says truncated:false, so the flag was always false here. The rejection itself names the ceiling.
    // v20.2 + v21.10 (Phase 5 M6): hoist static NCLEX extraction prompt prefix into systemInstruction, enable SSE keep-alives, and attach matching responseJsonSchema.
    const promptStr=String(prompt||'');
    const sysPrompt=[NCLEX_INLINE_PROMPT,NCLEX_SPLIT_PROMPT,NCLEX_AI_PAIR_PROMPT].find(p=>typeof p==='string'&&p&&promptStr.startsWith(p));
    if(sysPrompt===NCLEX_INLINE_PROMPT&&typeof NCLEX_INLINE_JSON_SCHEMA==='object')gc.responseJsonSchema=NCLEX_INLINE_JSON_SCHEMA;
    else if(sysPrompt===NCLEX_SPLIT_PROMPT&&typeof NCLEX_SPLIT_JSON_SCHEMA==='object')gc.responseJsonSchema=NCLEX_SPLIT_JSON_SCHEMA;
    else if(sysPrompt===NCLEX_AI_PAIR_PROMPT&&typeof NCLEX_AI_PAIR_JSON_SCHEMA==='object')gc.responseJsonSchema=NCLEX_AI_PAIR_JSON_SCHEMA;
    const reqBody=sysPrompt?{systemInstruction:{parts:[{text:sysPrompt}]},contents:[{parts:[{text:promptStr.slice(sysPrompt.length)}]}],generationConfig:gc}:{contents:[{parts:[{text:promptStr}]}],generationConfig:gc};
    const raw=await geminiRequest(cfg.apiKey,model,reqBody,{signal,stream:true});
    const cleaned=raw.replace(/```json\s*/gi,'').replace(/```/g,'').trim();
    try{return JSON.parse(cleaned);}
    catch(e){
      // Fall back to the depth-scanning extractor before writing off the chunk.
      try{return extractJSON(cleaned);}catch(e2){}
      throw new Error('Model returned unparseable JSON (chunk skipped)');
    }
  }

  return nclexCallGemini(prompt,signal);
}
async function nclexRunInlineWithEnv(env,file,existingQ,signal,track){
  const {addLog,iRangeOn,iRanges,chunkSize,overlap,setProgress,nclexCallGemini,admit}=env;
  async function runInline(file,existingQ,signal,track){
    addLog(`📄 Extracting "${file.name}"...`);
    // v15.14: the signal is threaded now, so Cancel works during the local read instead of
    // only between chunks. runInline awaits the whole extraction before its first check.
    // v15.15: read only the requested pages when the range picker is on. nclexExtractPageRange
    // is the same cancellable, page-cleaning walk split mode uses.
    let text;
    if(iRangeOn&&iRanges.length){
      text='';
      for(const r of iRanges){addLog(`  Pages ${r.start}–${r.end}`);text+=await nclexExtractPageRange(file,r.start,r.end,signal);}
    }else text=await extractPdfTextSpaced(file,signal);
    addLog(`  ${text.length.toLocaleString()} chars`);
    const chunks=nclexChunkText(text,chunkSize,overlap);addLog(`  ${chunks.length} chunks (size: ${chunkSize}, overlap: ${overlap})`);
    setProgress({current:0,total:chunks.length});
    const allQ=[...existingQ],seen=new Set();for(const q of allQ)if(q&&q.question)seen.add(nclexKey(q)); // v15.14: one Set for the run
    // v24.0: run inline extraction chunks with bounded 2-lane concurrency via itemRunPool (removing redundant 500ms sleeps; geminiRequest handles RetryInfo backoff) and admit completed chunks in deterministic order even if a later chunk halts.
    let doneCount=0,poolErr=null,halted=false;
    const outcomes=new Array(chunks.length).fill(null);
    try{
      await itemRunPool(chunks,2,async(chunk,i,poolSig)=>{
        const laneSig=poolSig||signal;
        if(halted)return;
        if(laneSig.aborted){halted=true;throw new DOMException('Aborted','AbortError');}
        addLog(`  Chunk ${i+1}/${chunks.length}...`);
        try{
          track.attempted++;
          const result=await nclexCallGemini(NCLEX_INLINE_PROMPT+chunk,laneSig);
          // v18.0 (review L23): JSON that is not an array (an object, a string, a number) was counted as a successful
          // request that found no questions, so the run could still report Complete. It is a failed chunk now.
          if(!Array.isArray(result))throw new Error('Model returned JSON that is not a list of questions (chunk skipped)');
          track.succeeded++;
          outcomes[i]={ok:true,result};
        }catch(e){
          if(geminiHaltsBatch(e))halted=true;
          if(geminiHaltsBatch(e))throw e;
          addLog(`    ⚠ ${e.message}`);
          outcomes[i]={ok:false,result:null};
        }finally{
          doneCount++;
          setProgress({current:doneCount,total:chunks.length});
        }
      },signal);
    }catch(err){poolErr=err;}
    for(let i=0;i<outcomes.length;i++){
      const o=outcomes[i];
      if(!o)continue;
      if(!o.ok){track.failed.push(`Chunk ${i+1}`);continue;}
      if(Array.isArray(o.result)&&o.result.length>0){admit(seen,allQ,o.result.map(q=>({...q,id:uid()})),track);addLog(`    ✓ ${o.result.length} found → ${allQ.length} unique`);}else addLog(`    — No questions.`);
    }
    if(poolErr)throw poolErr;
    return allQ;
  }

  return runInline(file,existingQ,signal,track);
}
function nclexFormatExportTxt(filtered,runSummary){
  const nclexQText=q=>{const {stem,options}=nclexSplitStemOptions(q.question);return options.length?stem+'\n'+options.map(o=>`   ${o.label}. ${o.text}`).join('\n'):String(q.question||'');};
  let out='NCLEX PRACTICE QUESTIONS\n\n'+filtered.length+' questions\n\n'+(runSummary?nclexSummaryLine(runSummary)+'\n\n':'');
  filtered.forEach((q,i)=>{out+=`${i+1}. ${nclexQText(q)}\n\n`;});
  out+='\n============================\nANSWER KEY\n============================\n\n';
  filtered.forEach((q,i)=>{out+=`${i+1}. Answer: ${q.correct_answer||'(not extracted)'}\nRationale: ${q.rationale||'(not extracted)'}${(q.answer_unmatched?' ⚠ No answer for this question was found on the answer pages; this answer was written by the model. Check it against the book.':'')}\n${q.priority_nursing_tip?'Tip: '+q.priority_nursing_tip+'\n':''}${q.test_taking_strategy?'Strategy: '+q.test_taking_strategy+'\n':''}${q.clinical_judgment_skill?'CJ: '+q.clinical_judgment_skill+'\n':''}${q.diseases_conditions?.length?'Conditions: '+q.diseases_conditions.join(', ')+'\n':''}\n---\n\n`;});
  return out;
}
function nclexFormatExportMd(filtered,runSummary){
  let out='# NCLEX Practice Questions\n\n**'+filtered.length+' questions** extracted from source material.\n\n'+(runSummary?'> '+nclexSummaryLine(runSummary)+'\n\n':'')+'---\n\n## Questions\n\n';
  filtered.forEach((q,i)=>{
    const {stem,options}=nclexSplitStemOptions(q.question);
    out+=`**${i+1}.** ${options.length?stem:String(q.question||'')}\n\n`;
    if(options.length)out+=options.map(o=>`${o.label}. ${o.text}`).join('  \n')+'\n\n';
  });
  out+='<div class="pagebreak"></div>\n\n## Answer Key\n\n';
  filtered.forEach((q,i)=>{
    out+=`**${i+1}.** ${q.correct_answer||'(not extracted)'}\n\n`;
    out+=`${q.rationale||'(not extracted)'}${(q.answer_unmatched?' ⚠ No answer for this question was found on the answer pages; this answer was written by the model. Check it against the book.':'')}\n\n`;
    if(q.priority_nursing_tip)out+=`> ⚡ **Tip:** ${q.priority_nursing_tip}\n\n`;
    if(q.test_taking_strategy)out+=`> 🎯 **Strategy:** ${q.test_taking_strategy}\n\n`;
    if(q.clinical_judgment_skill)out+=`> 🧠 **CJ:** ${q.clinical_judgment_skill}\n\n`;
    if(q.diseases_conditions?.length)out+=`Conditions: ${q.diseases_conditions.join(', ')}\n\n`;
    out+='---\n\n';
  });
  return out;
}
// v24.0: structured raw JSON export for extracted review-book questions (clean schema with id, stem, options, answer, rationale for clinical audit or downstream tooling).
function nclexFormatExportJson(filtered,runSummary){
  const list=Array.isArray(filtered)?filtered:[];
  const questions=list.map((q,i)=>{
    const {stem,options}=nclexSplitStemOptions(q&&q.question);
    return {
      id:String((q&&q.id)||('ext-q-'+(i+1))),
      number:i+1,
      stem:options.length?stem:String((q&&q.question)||''),
      options:options.map(o=>({label:o.label,text:o.text})),
      answer:String((q&&q.correct_answer)||''),
      rationale:String((q&&q.rationale)||''),
      priorityTip:String((q&&q.priority_nursing_tip)||''),
      strategy:String((q&&q.test_taking_strategy)||''),
      clinicalJudgment:String((q&&q.clinical_judgment_skill)||''),
      conditions:Array.isArray(q&&q.diseases_conditions)?q.diseases_conditions.slice():[],
      answerUnmatched:Boolean(q&&q.answer_unmatched),
    };
  });
  return JSON.stringify({
    format:'latte-nclex-extracted-v1',
    exportedAt:new Date().toISOString(),
    count:questions.length,
    runSummary:runSummary||null,
    questions,
  },null,2);
}
async function n2aRunImagesWithEnv(env){
  const {cfg,images,busy,setError,setLog,setBusy,setProgress,abortRef,fresh,cacheRef,setCacheCount,deck,extraTags,sourceTag,aiAnswers,thinking,pushLog,setResults,results}=env;
  const runImages=async()=>{
    if(!cfg.apiKey||!images.length||busy)return;
    setError('');setLog([]);setBusy(true);setProgress({current:0,total:images.length});
    const ac=new AbortController();abortRef.current=ac;
    // The script's default model and its thinking levels: low to read images, high to answer.
    const model=cfg.hydrogenModel;
    // v24.0: clamp xhigh -> high when Hydrogen slot is pointed at an Argon or Carbon model ID.
    const safeThinking=(thinking==='xhigh'&&((typeof geminiIsArgon==='function'&&geminiIsArgon(model))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(model))))?'high':thinking;
    if(fresh){cacheRef.current=i2aEmptyCache();setCacheCount(0);}
    try{
      const ordered=[...images].sort((a,b)=>i2aNaturalCompare(a.name,b.name)),prepared=[];
      // v19.0: check abort signal during SHA-256 image hashing so cancel/unmount stops before reading remaining files.
      for(const f of ordered){if(ac.signal.aborted)throw new DOMException('Aborted','AbortError');prepared.push({name:f.name,key:await i2aFileKey(f),payload:()=>i2aImagePayload(f)});}
      if(ac.signal.aborted)throw new DOMException('Aborted','AbortError');
      const gemini=async(parts,level)=>{
        // v18.0 (review dead code): a post-call "last.truncated" check could never fire. Since v17.13 geminiRequest rejects
        // JSON cut off at the output limit before returning, so the last meta of a returned reply is never truncated.
        // v21.6: hoist static I2A_TRANSCRIBE_PROMPT / I2A_ANSWER_PROMPT into systemInstruction and constrain JSON shape via responseJsonSchema.
        let sys,schema=I2A_TRANSCRIBE_JSON_SCHEMA;
        if(Array.isArray(parts)&&parts[0]?.text===I2A_TRANSCRIBE_PROMPT&&parts.length>1){sys=I2A_TRANSCRIBE_PROMPT;parts=parts.slice(1);}
        else if(Array.isArray(parts)&&parts.length===1&&typeof parts[0]?.text==='string'&&parts[0].text.startsWith(I2A_ANSWER_PROMPT)){sys=I2A_ANSWER_PROMPT;parts=[{text:parts[0].text.slice(I2A_ANSWER_PROMPT.length)}];schema=I2A_ANSWER_JSON_SCHEMA;}
        // v22.6: enable SSE streaming keep-alives (stream:true) on NCLEX-to-Anki image transcription/answering to prevent proxy timeouts.
        const safeLevel=(level==='xhigh'&&((typeof geminiIsArgon==='function'&&geminiIsArgon(model))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(model))))?'high':level;
        const text=await callGemini(cfg.apiKey,model,parts,{thinkingLevel:safeLevel,signal:ac.signal,retries:4,stream:true,...(sys?{systemInstruction:sys}:{}),generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema}});
        try{return extractJSON(text);}catch(e){throw new Error(/No JSON/.test(e.message)?"no JSON in Gemini's reply":"malformed JSON in Gemini's reply");}
      };
      const r=await i2aConvert({images:prepared,gemini,halts:geminiHaltsBatch,model,cache:cacheRef.current,deck,extraTags,sourceTag:sourceTag.trim(),aiAnswers,thinking:safeThinking,log:m=>pushLog(m),onProgress:(current,total)=>setProgress({current,total})});
      setCacheCount(Object.keys(cacheRef.current.images).length);
      // v21.10 (Phase 6 L1): drop discarded n2aAnkiFileText call (NCLEXToAnki derives result.text reactively via useMemo).
      setResults(p=>({...p,images:{...r,initExtraTags:extraTags.filter(t=>t.trim()).map(n2aTagSafe),outName:'nclex_images_anki.txt'}}));
    }catch(e){if(e?.name==='AbortError'||ac.signal.aborted){if(!results.images?.cards?.length)setError('Cancelled.');}else setError(e.message||String(e));}
    finally{if(abortRef.current===ac)abortRef.current=null;setBusy(false);}
  };

  return runImages();
}
function ngBuildFocusBlockWithEnv(env){
  const {outcomes,points,focusContext,K}=env;
  function buildFocusBlock(){
    const parts=[];
    if(outcomes.trim())parts.push('OUTCOMES (Learning Objectives the student must master):\n'+outcomes.trim());
    const effPoints=points.trim()||((Array.isArray(K.knowledgeBase?.numberedPoints)&&K.knowledgeBase.numberedPoints.length>0)?formatPointsForPrompt(K.knowledgeBase.numberedPoints):'');
    if(effPoints)parts.push('POINTS (Specific content that must be covered):\n'+effPoints);
    if(focusContext.trim())parts.push('ADDITIONAL CONTEXT:\n'+focusContext.trim());
    if(!parts.length)return'';
    return'\n\n═══ STUDENT-PROVIDED FOCUS CONTEXT ═══\n'+parts.join('\n\n')+`

INSTRUCTIONS FOR FOCUS CONTEXT:
- Concepts matching the OUTCOMES or POINTS get Tier 1 priority for selection; their PART 1 and Tags tier stays the supplied KB tier.
- Every listed POINT should receive at least one question across the full run.
- If a POINT has no support in the source material, say so explicitly in PART 2 —
  do NOT fabricate content to cover it. The ANCHOR RULE still applies to focus items.
- ADDITIONAL CONTEXT may describe the source type, exam scope, or emphasis — honor it.
`;
  }

  return buildFocusBlock();
}
function ngBuildBatchBlock(b,total,size){
  function buildBatchBlock(b,total,size){
    return `

═══ BATCH CONTEXT — OVERRIDES THE DEFAULT BATCH SIZE ═══
This is BATCH ${b} of ${total}. Generate exactly ${size} questions in this batch —
NOT 10, unless ${size} happens to be 10. Number them 1 through ${size}; they will be
renumbered downstream.

Scale every quota to ${size} questions:
- Tier: ~50-60% Tier 1 · ~30% Tier 2 · ~10-20% Tier 3
- CJMM: no single skill may exceed 30% of this batch; at least 3 distinct skills
- Topic: no single topic may exceed 30% of this batch
- Include at least one SATA question.
- Include an ordering and/or calculation question if the source supports it. If a
  calculation question has already appeared in a previous batch and the source has
  no further computable content, an extra MCQ may replace it — say so in PART 2.
- The COMPLETENESS RULE applies to ${size}, not 10: PART 3 and PART 4 must each
  contain exactly ${size} numbered entries.
`;
  }



  return buildBatchBlock(b,total,size);
}
// v21.10 (Phase 5 M6) + v22.5 (#1, #2) + v23.2 (#5): standard JSON Schema for CaseStudyGenerator aligned 1-to-1 with CASE_NGN_TYPE_RULES & caseValidateNgnQuestion.
// Requiring `correctAnswers`, `stages`, and `questions` with `minItems: 1` prevents Gemini constrained JSON decoding from emitting empty `stages: []` or omitting `correctAnswers` on Matrix items.
const CASE_TYPE_KEY_MAP=[['mcq','MCQ'],['sata','SATA'],['prioritization','Prioritization'],['ordering','Ordering'],['calculation','Calculation'],['education','Education'],['bowtie','Bowtie'],['matrix','Matrix'],['cloze','Cloze'],['trend','Trend']];
const CASE_STUDY_JSON_SCHEMA={type:'object',required:['title','condition','difficulty','patient','stages','debrief'],properties:{title:{type:'string'},condition:{type:'string'},difficulty:{type:'string'},patient:{type:'object',required:['age','sex','background'],properties:{age:{type:['number','string']},sex:{type:'string'},background:{type:'string'}}},stages:{type:'array',minItems:1,items:{type:'object',required:['stageNumber','title','narrative','data','questions'],properties:{stageNumber:{type:'integer'},title:{type:'string'},narrative:{type:'string'},data:{type:'array',items:{type:'object',required:['label','value','supportType','availability','factIds'],properties:{label:{type:'string'},value:{type:'string'},supportType:{type:'string'},availability:{type:'string'},factIds:{type:'array',items:{type:'string'}}}}},questions:{type:'array',minItems:1,items:{type:'object',required:['id','type','stem','correctAnswers','rationales','cjmmSkill'],properties:{id:{type:'string'},type:{type:'string',enum:['MCQ','SATA','Prioritization','Ordering','Calculation','Education','Bowtie','Matrix','Cloze','Trend']},stem:{type:'string'},options:{type:'array',items:{type:'object',required:['label','text'],properties:{label:{type:'string'},text:{type:'string'},group:{type:'string'}}}},correctAnswers:{type:'array',minItems:1,description:'Required for every question. Matrix MUST list "<rowId>:<colId>" pairs for every row (e.g. ["R1:C1","R2:C2","R3:C1"]). Bowtie lists 5 labels (2 actions, 1 condition, 2 parameters). Cloze lists 1 label per blank (e.g. ["D1B","D2A"]).',items:{type:'string'}},matrix:{type:'object',description:'Required for Matrix questions. Put keyed cells in top-level correctAnswers as "<rowId>:<colId>" pairs, never omitted.',properties:{mode:{type:'string',enum:['single','multiple']},columns:{type:'array',items:{type:'object',required:['id','label'],properties:{id:{type:'string'},label:{type:'string'}}}},rows:{type:'array',items:{type:'object',required:['id','text'],properties:{id:{type:'string'},text:{type:'string'}}}}}},cloze:{type:'object',description:'Do not use for Cloze questions; populate top-level options (with group "D1".."D4") and top-level correctAnswers instead.',properties:{blanks:{type:'array',items:{type:'object',required:['id','options','correctAnswer'],properties:{id:{type:'string'},options:{type:'array',items:{type:'string'}},correctAnswer:{type:'string'}}}}}},trendTable:{type:'object',properties:{timepoints:{type:'array',items:{type:'string'}},rows:{type:'array',items:{type:'object',required:['label','values','factIds'],properties:{label:{type:'string'},values:{type:'array',items:{type:'string'}},supportType:{type:'string'},factIds:{type:'array',items:{type:'string'}}}}}}},rationales:{type:'array',items:{type:'object',required:['option','text','supportType','factIds'],properties:{option:{type:'string'},text:{type:'string'},supportType:{type:'string'},factIds:{type:'array',items:{type:'string'}}}}},cjmmSkill:{type:'string'}}}}}}},debrief:{type:'object',required:['priorityProblem','keyDecisions','notes'],properties:{priorityProblem:{type:'string'},keyDecisions:{type:'array',items:{type:'string'}},notes:{type:'string'},factIds:{type:'array',items:{type:'string'}}}}}};
function caseResolveEnabledTypeNames(types){
  if(!types||typeof types!=='object')return CASE_TYPE_KEY_MAP.map(([,nm])=>nm);
  const hasExplicit=CASE_TYPE_KEY_MAP.some(([k])=>typeof types[k]==='boolean');
  if(!hasExplicit)return CASE_TYPE_KEY_MAP.map(([,nm])=>nm);
  const out=CASE_TYPE_KEY_MAP.filter(([k])=>Boolean(types[k])).map(([,nm])=>nm);
  return out.length?out:CASE_TYPE_KEY_MAP.map(([,nm])=>nm);
}
function buildCaseStudyJsonSchema(types){
  const enabled=caseResolveEnabledTypeNames(types);
  const qItem=CASE_STUDY_JSON_SCHEMA.properties.stages.items.properties.questions.items;
  const stItem=CASE_STUDY_JSON_SCHEMA.properties.stages.items;
  return{
    ...CASE_STUDY_JSON_SCHEMA,
    properties:{
      ...CASE_STUDY_JSON_SCHEMA.properties,
      stages:{
        ...CASE_STUDY_JSON_SCHEMA.properties.stages,
        items:{
          ...stItem,
          properties:{
            ...stItem.properties,
            questions:{
              ...stItem.properties.questions,
              items:{...qItem,properties:{...qItem.properties,type:{type:'string',enum:enabled}}}
            }
          }
        }
      }
    }
  };
}
// v23.2 (#5): defensively normalize harmless Matrix/Cloze key-placement & separator drift without ever inventing missing answers.
function caseNormalizeParsedNgnFields(cs){
  if(!cs||typeof cs!=='object'||!Array.isArray(cs.stages))return cs;
  const normStr=s=>String(s==null?'':s).replace(/\s+/g,' ').trim();
  const normLow=s=>normStr(s).toLowerCase();
  for(const st of cs.stages){
    if(!st||!Array.isArray(st.questions))continue;
    for(const q of st.questions){
      if(!q||typeof q!=='object')continue;
      if(q.matrix&&typeof q.matrix==='object'&&!Array.isArray(q.matrix)){
        if(Array.isArray(q.matrix.columns))q.matrix.columns=q.matrix.columns.map((c,i)=>typeof c==='string'?{id:'C'+(i+1),label:c}:c);
        if(Array.isArray(q.matrix.rows))q.matrix.rows=q.matrix.rows.map(r=>r&&typeof r==='object'&&!Array.isArray(r)&&!r.text&&typeof r.label==='string'?{...r,text:r.label}:r);
        const cols=Array.isArray(q.matrix.columns)?q.matrix.columns:[];
        const rows=Array.isArray(q.matrix.rows)?q.matrix.rows:[];
        const colIdMap=new Map(),colLblCounts=new Map(),colLblMap=new Map();
        for(const c of cols){
          const cid=normStr(c&&c.id),clbl=normStr(c&&c.label);
          if(cid)colIdMap.set(cid.toLowerCase(),cid);
          if(cid&&clbl){const lk=clbl.toLowerCase();colLblCounts.set(lk,(colLblCounts.get(lk)||0)+1);colLblMap.set(lk,cid);}
        }
        const resolveCol=raw=>{
          const k=normLow(raw);if(!k)return '';
          if(colIdMap.has(k))return colIdMap.get(k);
          if(colLblCounts.get(k)===1)return colLblMap.get(k);
          return '';
        };
        const rowIdMap=new Map(),rowTxtCounts=new Map(),rowTxtMap=new Map();
        for(const r of rows){
          const rid=normStr(r&&r.id),rtxt=normStr(r&&r.text);
          if(rid)rowIdMap.set(rid.toLowerCase(),rid);
          if(rid&&rtxt){const tk=rtxt.toLowerCase();rowTxtCounts.set(tk,(rowTxtCounts.get(tk)||0)+1);rowTxtMap.set(tk,rid);}
        }
        const resolveRow=raw=>{
          const k=normLow(raw);if(!k)return '';
          if(rowIdMap.has(k))return rowIdMap.get(k);
          if(rowTxtCounts.get(k)===1)return rowTxtMap.get(k);
          return '';
        };
        const parsePair=raw=>{
          if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
            const rr=resolveRow(raw.rowId||raw.row||raw.row_id),cc=resolveCol(raw.colId||raw.columnId||raw.column||raw.col||raw.col_id);
            return rr&&cc?(rr+':'+cc):'';
          }
          const s=normStr(raw);if(!s)return '';
          const m=s.match(/^(.+?)\s*(?::|->|\u2192|=|\|)\s*(.+)$/);
          if(!m)return s;
          const rr=resolveRow(m[1]),cc=resolveCol(m[2]);
          return rr&&cc?(rr+':'+cc):s;
        };
        let ans=Array.isArray(q.correctAnswers)?q.correctAnswers.map(parsePair).filter(Boolean):[];
        if(!ans.length){
          const nested=Array.isArray(q.matrix.correctAnswers)?q.matrix.correctAnswers:Array.isArray(q.matrix.answers)?q.matrix.answers:null;
          if(nested){
            ans=nested.map(parsePair).filter(Boolean);
          }else if(q.matrix.correctAnswers&&typeof q.matrix.correctAnswers==='object'&&!Array.isArray(q.matrix.correctAnswers)){
            for(const [rk,cv] of Object.entries(q.matrix.correctAnswers)){
              const rr=resolveRow(rk);if(!rr)continue;
              for(const item of (Array.isArray(cv)?cv:[cv])){const cc=resolveCol(item);if(cc)ans.push(rr+':'+cc);}
            }
          }else{
            for(const r of rows){
              if(!r||typeof r!=='object')continue;
              const rid=normStr(r.id);if(!rid)continue;
              const rawRowAns=r.correctColumns??r.correctAnswers??r.correctColumn??r.correctAnswer??r.answer;
              if(rawRowAns==null)continue;
              for(const item of (Array.isArray(rawRowAns)?rawRowAns:[rawRowAns])){const cc=resolveCol(item);if(cc)ans.push(rid+':'+cc);}
            }
          }
        }
        if(ans.length)q.correctAnswers=[...new Set(ans)];
        delete q.matrix.correctAnswers;delete q.matrix.answers;
        for(const r of rows){if(r&&typeof r==='object'){delete r.correctColumns;delete r.correctAnswers;delete r.correctColumn;delete r.correctAnswer;delete r.answer;}}
      }
      if(q.type==='Cloze'&&q.cloze&&typeof q.cloze==='object'&&Array.isArray(q.cloze.blanks)&&q.cloze.blanks.length&&(!(q.options&&q.options.length)||!(q.correctAnswers&&q.correctAnswers.length))){
        const nextOpts=[],nextAns=[];
        let ok=true;
        q.cloze.blanks.forEach((bl,bi)=>{
          const bid=normStr(bl&&bl.id)||('D'+(bi+1));
          const bOpts=Array.isArray(bl&&bl.options)?bl.options.map(normStr).filter(Boolean):[];
          const bCor=normStr(bl&&bl.correctAnswer);
          if(!bOpts.length||!bCor){ok=false;return;}
          let matchedLbl='';
          bOpts.forEach((txt,oi)=>{
            const lbl=bid+String.fromCharCode(65+oi);
            nextOpts.push({label:lbl,group:bid,text:txt});
            if(!matchedLbl&&(txt.toLowerCase()===bCor.toLowerCase()||lbl.toLowerCase()===bCor.toLowerCase()))matchedLbl=lbl;
          });
          if(!matchedLbl)ok=false;
          else nextAns.push(matchedLbl);
        });
        if(ok&&nextOpts.length&&nextAns.length===q.cloze.blanks.length){
          q.options=nextOpts;q.correctAnswers=nextAns;
          delete q.cloze;
        }
      }
      if(q.trendTable&&typeof q.trendTable==='object'&&!Array.isArray(q.trendTable)&&Array.isArray(q.trendTable.rows)){
        q.trendTable.rows=q.trendTable.rows.map(tr=>tr&&typeof tr==='object'&&!Array.isArray(tr)&&!tr.label&&typeof tr.parameter==='string'?{...tr,label:tr.parameter}:tr);
      }
    }
  }
  return cs;
}
function caseAttachRunTypeContract(cs,types){
  if(!cs||typeof cs!=='object'||!types||typeof types!=='object')return cs;
  const hasExplicit=CASE_TYPE_KEY_MAP.some(([k])=>typeof types[k]==='boolean');
  if(!hasExplicit)return cs;
  const enabled=caseResolveEnabledTypeNames(types);
  Object.defineProperty(cs,'_mcqDisabled',{value:types.mcq===false,configurable:true,writable:true});
  Object.defineProperty(cs,'_allowedTypes',{value:new Set(enabled),configurable:true,writable:true});
  return cs;
}
async function caseRunSingleWithEnv(env){
  const {batchOverrideRef,activeCondition,selectedFacts,sufficiency,cfg,log,generatorSlot,setActivePacketId,K,stages,questionsPerStage,runAudit,setArtifactSource,setAuditState,currentSourceKB,setBusy,setLogs,setCaseStudy,setIssues,setCoverage,setLiveKB,setAudit,setAuditPhase,setProvenance,setInvalidCaseRaw,setAbortCtl,difficulty,types,setCasePacket,casePacketRef,priorTitles,priorUsedFactIds,onRecordUsedFacts,focusOutcomes,focusContext}=env;
  const run=async()=>{
    // v20.1: batchOverrideRef lets sequential batch runs reuse the full grounding/shuffle/audit/repair pipeline
    // without duplicating logic, while staying a transparent no-op in isolated single-case harnesses.
    const _ovr=(typeof batchOverrideRef!=='undefined'&&batchOverrideRef.current)||null;
    const _rawRunCond=_ovr?_ovr.condition:activeCondition;
    const runFacts=_ovr?_ovr.facts:selectedFacts;
    // v22.5 (#7): when running a single-wave broad "All topics" selection (>5 entries), narrow runCond's label & scopeEntries to the actual cluster inside runFacts rather than echoing (+293 more).
    const _factEntryNames=!_ovr&&_rawRunCond&&_rawRunCond.isMixed&&Array.isArray(_rawRunCond.conditions)&&_rawRunCond.conditions.length>(typeof CASE_BROAD_MIX_THRESHOLD==='number'?CASE_BROAD_MIX_THRESHOLD:5)?[...new Set((runFacts||[]).filter(f=>f&&!f.linkedEntity&&f.caseCondition).map(f=>String(f.caseCondition||'').replace(/\s*\[[^\]]+\]\s*$/,'').trim()).filter(Boolean))]:[];
    const runCond=_factEntryNames.length?{..._rawRunCond,name:_factEntryNames.length<=3?_factEntryNames.join(' + '):_factEntryNames.slice(0,3).join(' + ')+' (+'+(_factEntryNames.length-3)+' more)',scopeEntries:_factEntryNames,allowedNames:[...new Set([...(_rawRunCond.allowedNames||[]),..._factEntryNames])]}:_rawRunCond;
    const runSuff=_ovr?_ovr.sufficiency:sufficiency;
    const _priorTitles=(_ovr&&_ovr.priorTitles)||(typeof priorTitles!=='undefined'?priorTitles:null);
    if(!cfg.apiKey){log('Enter your API key in the config sidebar.','err');return;}
    if(!runCond){log('Build the LATTE Knowledge Base first, then pick a condition.','err');return;}
    if(!runFacts.length){log('This condition has no facts at the selected tiers. Include Tier 2/3 or pick another condition.','err');return;}
    if(generatorSlot.current.active)return;
    const runPid=(_ovr&&_ovr.packetId)||('pkt-'+Date.now().toString(36)+'-'+uid().slice(0,5));
    if(typeof setActivePacketId==='function')setActivePacketId(runPid);
    const operation=generatorSlot.current.start(),ctl=operation.ctl,source=artifactSourceSnapshot(K.knowledgeBase);
    const runArtifactSource={...source,requested:stages*questionsPerStage,auditRequested:runAudit};
    operation.sourceKB=K.knowledgeBase;setArtifactSource(runArtifactSource);setAuditState(runAudit?'running':'disabled');
    const current=()=>generatorSlot.current.current(operation)&&(K.isCurrentSource?K.isCurrentSource(source.sourceKB):source.sourceKB===currentSourceKB.current);
    const guard=fn=>(...args)=>{if(current())fn(...args);};
    const safeErr=e=>typeof redactApiSecrets==='function'?redactApiSecrets(e?.message||e,cfg.apiKey):(cfg.apiKey?String(e?.message||e||'').split(cfg.apiKey).join('[REDACTED]'):String(e?.message||e||''));
    let finalAudit=null;
    const [owned_setBusy,owned_setLogs,owned_setCaseStudy,owned_setIssues,owned_setCoverage,owned_setLiveKB,_rawSetAudit,owned_setAuditPhase,owned_setProvenance,owned_setInvalidCaseRaw,owned_setAbortCtl,owned_log]=[setBusy,setLogs,setCaseStudy,setIssues,setCoverage,setLiveKB,setAudit,setAuditPhase,setProvenance,setInvalidCaseRaw,setAbortCtl,log].map(guard);
    const owned_setAudit=v=>{if(!current())return;finalAudit=typeof v==='function'?v(finalAudit):v;_rawSetAudit(finalAudit);};
    const ownedCallGemini=async(...args)=>{if(!current())throw new DOMException('Aborted','AbortError');const result=await callGemini(...args);if(!current())throw new DOMException('Aborted','AbortError');return result;};
    const publishArtifact=(kind,entries,options={})=>{if(current())K.registerArtifact(kind,entries,{...options,sourceKB:source.sourceKB});};
    owned_setBusy(true);if(!(_ovr&&_ovr.keepLogs))owned_setLogs([]);owned_setCaseStudy(null);owned_setIssues([]);owned_setCoverage(null);owned_setLiveKB(0);
    owned_setAudit(null);owned_setAuditPhase('');owned_setProvenance(null);owned_setInvalidCaseRaw('');
    owned_setAbortCtl(ctl);
    const {model,level}=cfg.forTool('cases');
    // Captured at run time, not read from config at render time — the profile can change
    // between generating an artifact and exporting it.
    // v15.17: a quota-stopped case audit remains interrupted after the generated case finishes.
    let auditInterrupted=false;
    // v21.10 (Phase 4): track parsed case, coverage, and registry commit across run() so cancelling mid-audit still records valid coverage and registers the validated case instead of leaving coverage:null in casePacket.
    let parsedCase=null,caseErrCount=0,caseIssues=[],caseCoverage=null,registeredCaseId='',registerValidatedCase=null;
    const _aud=cfg.forTool('itemAudit');
    const runProvenance={genModel:model,genLevel:level,promptLabel:'case builder v17.3',
      auditModel:runAudit?_aud.model:'',auditLevel:runAudit?_aud.level:''};
    owned_setProvenance(runProvenance);
    try{
      const _anchorCount=runFacts.filter(f=>f&&f.contextAnchor).length;
      owned_log('Selected '+runFacts.length+' grounded fact(s) for '+runCond.name+(_anchorCount?' ('+(runFacts.length-_anchorCount)+' fresh + '+_anchorCount+' background context anchor'+(_anchorCount===1?'':'s')+')':'')+'.','ok');
      owned_log('Model: '+model+' [Thinking: '+level+']'+(cfg.autoProfile?' (auto)':''),'warn');
      for(const w of runSuff.warnings)owned_log('ⓘ '+w,'warn');
      const caseContract=Object.freeze({stages,questionsPerStage});
      // v22.6: forward optional NCLEX Pro Weak-Tag Prescription focusOutcomes/focusContext into caseBuildPrompt (guarded with typeof for isolated run() harness slices; omitted when blank so legacy prompts stay identical).
      const _rxFocusOut=typeof focusOutcomes!=='undefined'?focusOutcomes:'';
      const _rxFocusCtx=typeof focusContext!=='undefined'?focusContext:'';
      const prompt=caseBuildPrompt({conditionName:runCond.name,facts:runFacts,difficulty,stages,questionsPerStage,includeTypes:types,mixMode:runCond.mixMode,scopeEntries:runCond.scopeEntries,...(Array.isArray(_priorTitles)&&_priorTitles.length?{priorTitles:_priorTitles}:{}),...(_rxFocusOut?{focusOutcomes:_rxFocusOut}:{}),...(_rxFocusCtx?{focusContext:_rxFocusCtx}:{})});
      const _caseSplit=typeof caseSplitSystemPrompt==='function'?caseSplitSystemPrompt(prompt):{systemInstruction:undefined,userPrompt:prompt};
      owned_log('Generating unfolding case ('+stages+' stages · '+questionsPerStage+' Q/stage)...','warn');
      let raw;
      // v17.13: a case cut off at the ceiling is now rejected by geminiRequest instead of returned. It still lands in
      // the invalid-response panel with its partial text, as an unparseable truncated case did before.
      try{
        raw=await ownedCallGemini(cfg.apiKey,model,[{text:_caseSplit.userPrompt}],{
        thinkingLevel:level,signal:ctl.signal,
        ...(_caseSplit.systemInstruction?{systemInstruction:_caseSplit.systemInstruction}:{}),
        onUpdate:t=>owned_setLiveKB(Math.round(t.length/102.4)/10),
        onMeta:m=>{if(m.usage?.cachedContentTokenCount>0)owned_log('  ⚡ Prefix cache hit: '+Number(m.usage.cachedContentTokenCount).toLocaleString()+' cached prompt token(s).','ok');if(m.truncated)owned_log('  ⚠ Output hit the '+(m.maxOutputTokens||65536).toLocaleString()+'-token ceiling — the case may be cut short. Reduce stages or questions per stage.','err');},
        // v15 + v21.10 (Phase 5 M6) + v22.5 (#1, #2): enforce bare JSON and attach dynamic type-filtered schema (preserving CASE_STUDY_JSON_SCHEMA fallback).
        generationConfig:{responseMimeType:'application/json',...(typeof buildCaseStudyJsonSchema==='function'?{responseJsonSchema:buildCaseStudyJsonSchema(types)}:typeof CASE_STUDY_JSON_SCHEMA==='object'?{responseJsonSchema:CASE_STUDY_JSON_SCHEMA}:{})}});
      }catch(e){
        if(!e||!e.truncated)throw e;
        owned_setInvalidCaseRaw(e.partialText||'');owned_setIssues([{sev:'error',msg:'Response stopped at the output ceiling before the JSON was complete.'}]);owned_log(e.message,'err');return;
      }
      let parsed;
      try{parsed=extractJSON(raw);}catch(e){owned_setInvalidCaseRaw(raw);owned_setIssues([{sev:'error',msg:'Response JSON could not be parsed.'}]);owned_log('Could not parse JSON from the model output: '+e.message,'err');return;}
      if(typeof caseNormalizeParsedNgnFields==='function')caseNormalizeParsedNgnFields(parsed);
      const shapeIssues=caseShapeIssues(parsed);
      if(shapeIssues.length){owned_setInvalidCaseRaw(raw);owned_setIssues(shapeIssues);owned_log('Invalid case shape. Raw response is available for inspection.','err');return;}
      if(typeof caseAttachRunTypeContract==='function')caseAttachRunTypeContract(parsed,types);
      // Deterministic validation against the real KB.
      // Validate against the PACKET, not the whole KB. A fact that exists somewhere in the
      // Knowledge Base but was never sent to this run is not grounding — it is coincidence.
      const allowedFactIds=new Set(runFacts.map(f=>String(f.id).toLowerCase()));
      const revalidate=cs=>{
        if(typeof caseAttachRunTypeContract==='function')caseAttachRunTypeContract(cs,types);
        const s=runCond.allowedNames?validateCaseStudy(cs,source.factIndex,allowedFactIds,runCond.name,runCond.allowedNames):validateCaseStudy(cs,source.factIndex,allowedFactIds,runCond.name);
        return[...s,...validateStageTiming(cs),...caseCompletenessIssues(cs,caseContract),...caseShuffleIssues(cs)];
      };
      let allIssues=revalidate(parsed);
      // v17.1: shuffle once before publication/audit; malformed cases keep their original evidence.
      if(!allIssues.some(i=>i.sev==='error')){
        const _shuf={...parsed,stages:parsed.stages.map(s=>({...s,questions:(s.questions||[]).map(q=>caseShuffleQuestion(q))}))};
        parsed=typeof caseAttachRunTypeContract==='function'?caseAttachRunTypeContract(_shuf,types):_shuf;
        allIssues=revalidate(parsed);
      }
      owned_setIssues(allIssues);
      let errCount=allIssues.filter(x=>x.sev==='error').length;
      // v22.5 (#4): snapshot pre-run anchor IDs and previously-used ledger IDs BEFORE committing this case's own facts so post-run coverage clearly reports fresh vs. anchor vs. reused facts.
      const _runAnchorIds=new Set(runFacts.filter(f=>f&&f.contextAnchor&&f.id).map(f=>String(f.id).toLowerCase()));
      const _prePriorIds=(_ovr&&_ovr.priorUsedIds instanceof Set)?_ovr.priorUsedIds:(typeof priorUsedFactIds!=='undefined'&&priorUsedFactIds instanceof Set?new Set([...priorUsedFactIds].map(x=>String(x).toLowerCase())):new Set());
      const computeCaseCoverage=cs=>{
        const cited=new Set(caseAllFactIds(cs));
        const usedSelected=new Set([...cited].filter(id=>allowedFactIds.has(id)));
        const outOfPacket=[...cited].filter(id=>!allowedFactIds.has(id));
        const anchorIds=[...usedSelected].filter(id=>_runAnchorIds.has(id));
        const reusedIds=[...usedSelected].filter(id=>!_runAnchorIds.has(id)&&_prePriorIds.has(id));
        const freshIds=[...usedSelected].filter(id=>!_runAnchorIds.has(id)&&!_prePriorIds.has(id));
        const freshness={freshCount:freshIds.length,anchorCount:anchorIds.length,reusedCount:reusedIds.length,anchorIds,reusedIds};
        return{cited,usedSelected,coverage:{selected:runFacts.length,used:usedSelected.size,outOfPacket,uncovered:runFacts.filter(f=>!usedSelected.has(String(f.id).toLowerCase())),freshness}};
      };
      registerValidatedCase=(parsed,cited)=>{
        if(!K.registerArtifact||registeredCaseId)return registeredCaseId;
        const caseId='case-'+Date.now().toString(36)+'-'+uid().slice(0,6);
        registeredCaseId=caseId;
        const title=parsed.title||runCond.name;
        const entries=[];let qi=0;const claimed=new Set();
        for(const stage of parsed.stages||[]){
          const stageData=new Set();
          for(const d of stage.data||[])for(const id of d.factIds||[])stageData.add(String(id).toLowerCase());
          stageData.forEach(id=>claimed.add(id));
          if(stageData.size)entries.push({id:caseId+':'+stage.stageNumber+':data',caseId,factIds:[...stageData],label:title+' — Stage '+stage.stageNumber+' clinical data'});
          for(const q of stage.questions||[]){
            qi++;const ids=new Set();
            if(q.type==='Trend')for(const tr of (q.trendTable&&q.trendTable.rows)||[])for(const id of tr.factIds||[])ids.add(String(id).toLowerCase());
            for(const r of q.rationales||[])for(const id of r.factIds||[])ids.add(String(id).toLowerCase());
            ids.forEach(id=>claimed.add(id));
            if(ids.size)entries.push({id:caseId+':'+stage.stageNumber+':'+(q.id||('q'+qi)),caseId,factIds:[...ids],label:title+' — Stage '+stage.stageNumber+' '+(q.id||('Q'+qi))});
          }
        }
        const residual=[...cited].filter(id=>!claimed.has(id));
        if(residual.length)entries.push({id:caseId+':case',caseId,factIds:residual,label:title+' — case context / debrief'});
        publishArtifact('caseStudies',entries,{merge:true});
        return caseId;
      };
      const initCov=computeCaseCoverage(parsed);
      parsedCase=parsed;caseIssues=allIssues;caseErrCount=errCount;caseCoverage=initCov.coverage;
      owned_setCoverage(initCov.coverage);
      // v15.8: published BEFORE the audit. auditRows short-circuits on !caseStudy, so while
      // this ran after the pool every owned_setAudit() during the audit rendered nothing and the
      // panel popped in fully-formed at the end. The object is fully parsed and validated by
      // this point; the registry below still gates on the post-repair errCount.
      owned_setCaseStudy(parsed);
      if(_ovr)_ovr.completed=true;

      // ── v15.6 item 4: NEIA audit pass ──
      // Code validation runs FIRST, deliberately: a structurally broken case must never
      // consume audit calls. An ungrounded item is already disqualified, and paying for a
      // rubric review of it would be spending the user's quota to grade a known failure.
      if(runAudit&&errCount===0){
        const {model:aModel,level:aLevel}=cfg.forTool('itemAudit');
        const items=caseGateItems(parsed);
        const eligible=items.filter(i=>i.eligible);
        const naCount=items.length-eligible.length;
        const seed={};
        for(const it of items)if(!it.eligible)seed[it.key]={status:'N/A',criterion:'',warns:[]};
        owned_setAudit({...seed});
        if(!eligible.length){
          owned_log('Audit skipped: no single-best-answer MCQ items in this case ('+naCount+' marked N/A).','warn');
        }else{
          owned_setAuditPhase('audit');
          owned_log('Auditing '+eligible.length+' MCQ item(s) against 11 stop criteria · '+aModel+' [Thinking: '+aLevel+']'+(naCount?' · '+naCount+' item(s) N/A (rubric is MCQ-only)':''),'warn');
          let done=0,quotaFails=0,results=[];
          try{
          results=await itemRunPool(eligible,AUDIT_POOL_WIDTH,async(it,_idx,poolSig)=>{
            const payload=caseAuditPayload(parsed,it.stageNumber,it.q);
            let verdict;
            try{
              const _audPrompt=itemBuildAuditPrompt(payload);
              const _audSplit=typeof itemSplitAuditPrompt==='function'?itemSplitAuditPrompt(_audPrompt):{systemInstruction:undefined,userPrompt:_audPrompt};
              const out=await ownedCallGemini(cfg.apiKey,aModel,[{text:_audSplit.userPrompt}],{thinkingLevel:aLevel,signal:poolSig||ctl.signal,retries:AUDIT_RETRIES,stream:true,generationConfig:{maxOutputTokens:16384,responseMimeType:'application/json',...(typeof ITEM_AUDIT_JSON_SCHEMA==='object'?{responseJsonSchema:ITEM_AUDIT_JSON_SCHEMA}:{})},...(_audSplit.systemInstruction?{systemInstruction:_audSplit.systemInstruction}:{})});
              verdict=itemParseAuditVerdict(out);
            }catch(e){
              if(e.name==='AbortError')throw e;
              // v15.7: see the NCLEX audit — stop after two quota failures instead of
              // spending minutes confirming the allowance is still gone.
              if(isQuotaError(e)&&++quotaFails>=2)throw Object.assign(new Error('API quota exhausted'),{name:'QuotaStop'});
              // v18.0 (review L41) + v21.6: scrub echoed API keys and AIza tokens uniformly via redactApiSecrets.
              const auditError=e.message||String(e);
              verdict={status:'ERROR',criterion:'',detail:typeof redactApiSecrets==='function'?redactApiSecrets(auditError,cfg.apiKey):(cfg.apiKey?auditError.split(cfg.apiKey).join('[redacted]'):auditError),warns:[],autoRepairable:false};
            }
            done++;
            owned_setAudit(p=>({...(p||{}),[it.key]:verdict}));
            owned_setAuditPhase('audit '+done+'/'+eligible.length);
            return{...it,...verdict};
          },ctl.signal);
          }catch(e){
            if(e.name!=='QuotaStop')throw e;
            results=(e.partial||[]).filter(Boolean); // keep the verdicts already paid for
            auditInterrupted=true;
            if(generatorSlot.current.current(operation))setAuditState('interrupted');
            owned_log('⚠ Audit stopped early — your Gemini API quota is exhausted. The case itself is complete and still passed its grounding checks; only the optional item review was cut short. Wait for your quota to reset, switch the "Item quality · audit" profile to Hydrogen, or turn the audit off.','err');
          }

          const sum=itemAuditSummary(results.concat(Object.values(seed)));
          owned_log('Audit: '+sum.pass+' pass · '+sum.fail+' fail · '+sum.review+' review'+(sum.error?' · '+sum.error+' error':'')+(sum.na?' · '+sum.na+' N/A':'')+'.',sum.fail?'err':'ok');
          for(const r of results){
            if(r.status==='FAIL')owned_log('  ✗ Stage '+r.stageNumber+' '+(r.q.id||'')+' FAIL — '+r.criterion,'err');
            else if(r.status==='REVIEW')owned_log('  ? Stage '+r.stageNumber+' '+(r.q.id||'')+' REVIEW — '+(r.detail||'unresolved'),'warn');
            for(const w of r.warns||[])owned_log('  ⓘ Stage '+r.stageNumber+' '+(r.q.id||'')+' WARN '+w.criterion+': '+w.detail,'warn');
          }

          // ── Repair, one round only ──
          const accuracyFails=results.filter(r=>r.status==='FAIL'&&!r.autoRepairable);
          const repairable=results.filter(r=>r.autoRepairable);
          for(const r of accuracyFails)
            owned_log('  ⚠ Stage '+r.stageNumber+' '+(r.q.id||'')+' failed on answer accuracy — NOT auto-repaired. This is the one criterion where the reviewer overrules a keyed answer with no reference standard; it needs your eyes.','err');
          // v18.0 (review L39): repairs still ran after the audit stopped for quota, spending calls the allowance no longer
          // had. They are skipped and the failed items keep their FAIL verdicts.
          if(repairable.length&&auditInterrupted)owned_log('Repairs skipped: the audit stopped for quota, so '+repairable.length+' failed item(s) were not rewritten. Run again after your quota resets.','warn');
          else if(repairable.length){
            owned_setAuditPhase('repair');
            owned_log('Repairing '+repairable.length+' item(s) in a fresh call (one round, no re-audit)...','warn');
            let repaired=0,repairQuotaFails=0;
            // v21.10 (Phase 4): quota circuit breaker in the repair pool stops burning doomed calls after 2 quota failures, matching the audit pool.
            try{
            await itemRunPool(repairable,AUDIT_POOL_WIDTH,async(r,_idx,poolSig)=>{
              try{
                const visible=caseAuditPayload(parsed,r.stageNumber,r.q);
                // v24.0: enable SSE streaming keep-alives on Case Study repair (matching NCLEX repair) and drop unused stageNumber prop.
                const out=await ownedCallGemini(cfg.apiKey,model,[{text:caseBuildRepairPrompt({
                  conditionName:runCond.name,facts:runFacts,
                  q:r.q,criterion:r.criterion,visibleContext:visible})}],
                  {thinkingLevel:level,signal:poolSig||ctl.signal,retries:1,stream:true,generationConfig:{responseMimeType:'application/json',...(typeof CASE_REPAIR_JSON_SCHEMA==='object'?{responseJsonSchema:CASE_REPAIR_JSON_SCHEMA}:{})}});
                let fixed=extractJSON(out);
                if(!fixed||!fixed.stem||!Array.isArray(fixed.options))throw new Error('repair returned no usable item');
                // v15.14: rebuild rather than mutate. `parsed` is the SAME object already
                // handed to owned_setCaseStudy above, so st.questions[ix]=fixed wrote straight into
                // React state. caseMd/casePrintMd are useMemo'd on [caseStudy,...] and cannot
                // see a mutation; today they recompute only because owned_setIssues happens to fire
                // afterwards and happens to be in their dependency list. Reorder that, or add
                // a React.memo, and the EXPORT silently ships pre-repair item text while the
                // screen shows the repaired one. There is no await between the read and the
                // write below, so the swap stays atomic across the pool's lanes.
                const stIx=(parsed.stages||[]).findIndex(s=>Number(s.stageNumber)===Number(r.stageNumber));
                const st=stIx>=0?parsed.stages[stIx]:null;
                const ix=(st&&st.questions||[]).findIndex(x=>String(x.id||'')===String(r.q.id||''));
                if(!st||ix<0)throw new Error('could not locate the item to replace');
                const note=fixed.repairNote||'';
                delete fixed.repairNote;
                // v17.1: identity, option count/labels and substantive change are checked BEFORE shuffling.
                const contractFailure=caseRepairContract(st.questions[ix],fixed);
                if(contractFailure)throw new Error(contractFailure);
                fixed=caseShuffleQuestion(fixed);
                // v15.17 + v21.10 (Phase 6 L1): compute revalidate(candidate) once and reuse it for atomic publish.
                const candidate={...parsed,stages:parsed.stages.map((s,si)=>si!==stIx?s:{...s,questions:s.questions.map((q,qi)=>qi!==ix?q:fixed)})};
                const nextIssues=revalidate(candidate);
                if(fixed.id!==r.q.id||fixed.type!==r.q.type||nextIssues.some(i=>i.sev==='error'))throw new Error('repair failed the captured case contract; original kept');
                // v17.1: findings and content publish together before another repair can yield or cancel.
                allIssues=nextIssues;
                parsed=candidate;parsedCase=parsed;caseIssues=allIssues;
                owned_setIssues(allIssues);
                owned_setCaseStudy(parsed);
                repaired++;
                // Keep the panel honest: the old FAIL described text that no longer exists.
                owned_setAudit(p=>({...(p||{}),[r.key]:{status:'REPAIRED',criterion:r.criterion,
                  detail:'rewritten after failing; not re-audited',warns:[]}}));
                owned_log('  ✓ Stage '+r.stageNumber+' '+(r.q.id||'')+' repaired'+(note?' — '+note:''),'ok');
              }catch(e){
                if(e.name==='AbortError')throw e;
                const re=safeErr(e);
                owned_setAudit(p=>({...(p||{}),[r.key]:{...(p||{})[r.key],repairAttempt:re}}));
                owned_log('  ✗ Stage '+r.stageNumber+' '+(r.q.id||'')+' repair failed: '+re,'err');
                if(isQuotaError(e)&&++repairQuotaFails>=2)throw Object.assign(new Error('API quota exhausted'),{name:'QuotaStop'});
              }
            },ctl.signal);
            }catch(e){
              if(e.name!=='QuotaStop')throw e;
              auditInterrupted=true;
              if(generatorSlot.current.current(operation))setAuditState('interrupted');
              owned_log('⚠ Repairs stopped early — your Gemini API quota is exhausted. Remaining failed items keep their FAIL verdicts.','err');
            }
            if(repaired){
              // v21.10 (Phase 6 L1): every accepted repair already passed zero-error revalidate(candidate) above, so reuse allIssues instead of re-running revalidate(parsed) and dead errCount error branch.
              errCount=allIssues.filter(x=>x.sev==='error').length;
              caseIssues=allIssues;caseErrCount=errCount;
              owned_log('Re-validated after repair: '+errCount+' error(s), '+(allIssues.length-errCount)+' warning(s).',errCount?'err':'ok');
            }
          }
          owned_setAuditPhase('');
          if(_ovr&&auditInterrupted)_ovr.halted='quota';
        }
      }else if(runAudit&&errCount){
        const _errPreview=allIssues.filter(x=>x.sev==='error').slice(0,2).map(x=>x.msg).join('; ');
        owned_log('ⓘ Optional AI rubric review skipped (saved API quota): deterministic check flagged '+errCount+' error(s)'+(_errPreview?' ('+_errPreview+')':'')+'. Review the Validation box below or regenerate this case.','warn');
      }
      // Coverage counts only the intersection with the packet, so it can never report more
      // facts grounded than were actually supplied.
      const finalCovInfo=computeCaseCoverage(parsed);
      const {cited,usedSelected,coverage:finalCoverage}=finalCovInfo;
      const outOfPacket=finalCoverage.outOfPacket;
      caseCoverage=finalCoverage;
      owned_setCoverage(finalCoverage);
      // A case that failed validation is still shown and exportable (you may want to inspect
      // or hand-correct it), but it must NOT enter the registry: once a fact badge appears in
      // the inspector it reads as verified provenance, and linking an invalid case there would
      // make a fabrication look audited.
      if(errCount===0)registerValidatedCase(parsed,cited);
      // v22.4 + v23.2 (#2): report cited fact IDs & covered topic keys back to sequential wave runners and commit valid cases to the persistent per-KB ledger.
      const _resolveCaseTopics=idList=>{
        const out=new Set();
        const fx=source&&source.factIndex;
        for(const id of idList){
          const hit=fx&&fx.get(String(id||'').toLowerCase());
          if(hit&&hit.condition){const tk=typeof genLedgerTopicKey==='function'?genLedgerTopicKey(hit.condition):'';if(tk)out.add(tk);}
        }
        if(!out.size&&runCond&&!runCond.isMixed){const tk=typeof genLedgerTopicKey==='function'?genLedgerTopicKey(runCond):'';if(tk)out.add(tk);}
        return[...out];
      };
      const coveredTopics=_resolveCaseTopics([...usedSelected]);
      if(_ovr){_ovr.citedFactIds=[...usedSelected];_ovr.citedTopicKeys=coveredTopics;_ovr.errCount=errCount;_ovr.caseTitle=parsed.title||runCond.name;}
      if(errCount===0&&typeof onRecordUsedFacts==='function'&&current()){
        onRecordUsedFacts({factIds:[...usedSelected],topicIds:coveredTopics,titles:[parsed.title||runCond.name],caseDelta:1});
      }
      owned_log('✅ Case generated: '+parsed.stages.length+' stages, '+(parsed.stages||[]).reduce((n,s)=>n+((s.questions||[]).length),0)+' questions.','ok');
      const _fr=finalCoverage.freshness;
      owned_log('Validation: '+errCount+' error(s), '+(allIssues.length-errCount)+' warning(s). Coverage: '+usedSelected.size+'/'+runFacts.length+' supplied facts grounded'+(_fr?' ('+_fr.freshCount+' fresh unused'+(_fr.anchorCount?', '+_fr.anchorCount+' background anchor':'')+(_fr.reusedCount?', '+_fr.reusedCount+' reused from prior runs':'')+')':'')+'.',errCount?'err':'ok');
      if(outOfPacket.length)owned_log('⚠ '+outOfPacket.length+' cited fact ID(s) were never supplied to this run: '+outOfPacket.slice(0,6).join(', ')+(outOfPacket.length>6?'…':''),'err');
      if(errCount)owned_log('Case failed validation — it is shown and exportable, but was NOT linked into the Fact Inspector. Fix the errors or regenerate before using it as study content.','err');
      if(generatorSlot.current.current(operation))setAuditState(runAudit?(auditInterrupted?'interrupted':'complete'):'disabled');
      // v20.2: deterministically commit the completed packet snapshot inside run() so backgrounded tabs never lose auditState/coverage when runBatch advances.
      if(current()&&typeof setCasePacket==='function'){
        const finalAuditState=runAudit?(auditInterrupted?'interrupted':'complete'):'disabled';
        const snap={id:runPid,caseId:registeredCaseId,caseStudy:parsed,issues:allIssues,coverage:finalCoverage,audit:finalAudit,auditState:finalAuditState,provenance:runProvenance,artifactSource:runArtifactSource,...(_ovr&&_ovr.waveIndex?{waveIndex:_ovr.waveIndex}:{})};
        setCasePacket(prev=>{const ix=prev.findIndex(x=>x.id===runPid);const next=ix<0?[...prev,snap]:prev.map((x,i)=>i===ix?snap:x);if(typeof casePacketRef!=='undefined')casePacketRef.current=next;return next;});
      }
    }catch(e){
      if(_ovr){if(e&&e.name==='AbortError')_ovr.halted='abort';else if((typeof geminiHaltsBatch==='function'&&geminiHaltsBatch(e))||isQuotaError(e))_ovr.halted='quota';}
      if(generatorSlot.current.owns(operation))setAuditState(e.name==='AbortError'?'interrupted':'failed');
      // v21.10 (Phase 4): if cancelled mid-audit after the case itself passed validation, register its provenance and commit its coverage + caseId to casePacket so no unregistered coverage:null entry lingers.
      if(e&&e.name==='AbortError'&&parsedCase&&generatorSlot.current.owns(operation)&&(K.isCurrentSource?K.isCurrentSource(source.sourceKB):source.sourceKB===currentSourceKB.current)){
        const cited=new Set(caseAllFactIds(parsedCase));
        if(caseErrCount===0&&typeof registerValidatedCase==='function')registerValidatedCase(parsedCase,cited);
        const abortTopics=[];
        for(const id of cited){const hit=source&&source.factIndex&&source.factIndex.get(String(id||'').toLowerCase());if(hit&&hit.condition){const tk=typeof genLedgerTopicKey==='function'?genLedgerTopicKey(hit.condition):'';if(tk&&!abortTopics.includes(tk))abortTopics.push(tk);}}
        if(_ovr){_ovr.citedFactIds=[...cited];_ovr.citedTopicKeys=abortTopics;_ovr.errCount=caseErrCount;_ovr.caseTitle=parsedCase.title||runCond.name;}
        if(caseErrCount===0&&typeof onRecordUsedFacts==='function'){
          onRecordUsedFacts({factIds:[...cited],topicIds:abortTopics,titles:[parsedCase.title||runCond.name],caseDelta:1});
        }
        if(typeof setCasePacket==='function'){
          const snap={id:runPid,caseId:registeredCaseId,caseStudy:parsedCase,issues:caseIssues,coverage:caseCoverage,audit:finalAudit,auditState:'interrupted',provenance:runProvenance,artifactSource:runArtifactSource,...(_ovr&&_ovr.waveIndex?{waveIndex:_ovr.waveIndex}:{})};
          setCasePacket(prev=>{const ix=prev.findIndex(x=>x.id===runPid);const next=ix<0?[...prev,snap]:prev.map((x,i)=>i===ix?snap:x);if(typeof casePacketRef!=='undefined')casePacketRef.current=next;return next;});
        }
      }
      // v18.0 (review L34): see the NCLEX generator; "Cancelled." was dropped with every other line of an aborted run.
      if(e.name==='AbortError'){if(generatorSlot.current.owns(operation))log('Cancelled.','warn');}else owned_log('Error: '+safeErr(e),'err');
    // v18.0 (review L37): the truncated, unparseable and invalid-shape returns left the audit state "running". A run that
    // ends with the audit still running records it as failed.
    }finally{if(generatorSlot.current.finish(operation)){setBusy(false);setAbortCtl(null);setLiveKB(0);setAuditPhase('');setAuditState(s=>s==='running'?'failed':s);}}
  };
  return run();
}
function AnkiCollisionReferences({groups=[]}){
  const h=React.createElement;
  return groups.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:6}},groups.map(g=>h('button',{key:g.groupIndex,className:'btn-ghost',onClick:()=>{const panel=document.getElementById('anki-collision-panel');if(panel)panel.open=true;document.getElementById('anki-collision-group-'+g.groupIndex)?.scrollIntoView({block:'nearest'});}},'Identical-front group '+(g.groupIndex+1))));
}
function AnkiReviewCard({card,initialIndex,trapAudit=null,trapAuditMode='open'}){
  const h=React.createElement,{useState,useEffect}=React;
  const parsed=parseAnkiClozes(card.text),structure=lintAnkiCard(card),indices=structure.length?[]:parsed.indices;
  const [selected,setSelected]=useState(initialIndex||indices[0]||1);
  const [revealed,setRevealed]=useState(false);
  const index=indices.includes(selected)?selected:indices[0];
  useEffect(()=>{if(initialIndex){setSelected(initialIndex);setRevealed(false);}},[initialIndex]);
  useEffect(()=>{setRevealed(false);},[card.text,card.extra]);
  return h('div',{style:{marginTop:8,padding:12,background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:8}},
    h('div',{style:{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap',marginBottom:10}},
      h('span',{style:{fontSize:12,color:'var(--text-dim)'}},'Review card'),
      indices.map(n=>h('button',{key:n,className:'btn-secondary','aria-pressed':index===n,onClick:()=>{setSelected(n);setRevealed(false);},style:{padding:'3px 9px',borderColor:index===n?'var(--accent)':'var(--border)'}},'c'+n))
    ),
    h('div',{style:{fontSize:15,lineHeight:1.6,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},structure.length?'Structural error: '+structure.map(x=>LINT_LABEL[x]||x).join('; ')+'. Edit in Table.':ankiPreviewText(card.text,index,revealed)),
    indices.length>0
      ?h('button',{className:'btn-secondary',style:{marginTop:10},'aria-expanded':revealed,onClick:()=>setRevealed(v=>!v)},revealed?'Hide answer':'Show answer')
      :h('div',{style:{color:'var(--accent-warm)',marginTop:8}},'Correct the structural issues in Table to preview this note.'),
    revealed&&!structure.length&&card.extra&&h('div',{style:{fontSize:12,lineHeight:1.5,color:'var(--text-dim)',marginTop:10,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},'Extra: '+card.extra),
    revealed&&!structure.length&&trapAudit&&trapAudit.lines.length>0&&(trapAuditMode==='collapsible'
      ?h('details',{style:{fontSize:12,lineHeight:1.55,color:'var(--text-dim)',marginTop:8,padding:'6px 10px',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6}},
        h('summary',{style:{cursor:'pointer',fontWeight:600,color:'var(--accent-warm)'}},'⚡ 4-Pillar Trap Audit — '+trapAudit.condition),
        h('div',{style:{marginTop:4}},trapAudit.lines.map((l,i)=>h('div',{key:i},h('b',{style:{color:'var(--text)'}},l.tag),' ',l.text))))
      :h('div',{style:{fontSize:12,lineHeight:1.55,color:'var(--text-dim)',marginTop:8,padding:'6px 10px',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6}},
        h('div',{style:{fontWeight:600,color:'var(--accent-warm)',marginBottom:2}},'⚡ 4-Pillar Trap Audit — '+trapAudit.condition+':'),
        trapAudit.lines.map((l,i)=>h('div',{key:i},h('b',{style:{color:'var(--text)'}},l.tag),' ',l.text))))
  );
}
function AnkiSourceLinkEditor({card,batch,current,onChange}){
  const h=React.createElement,{useState,useEffect}=React;
  const [draft,setDraft]=useState((card.factIds||[]).join(', ')),[error,setError]=useState(''),[chosen,setChosen]=useState('');
  useEffect(()=>{setDraft((card.factIds||[]).join(', '));setError('');},[card.id,card.factIds]);
  if(!onChange)return null;
  const facts=batch?.snapshot?.facts||[],selected=facts.find(f=>f.id===chosen);
  return h('details',{style:{marginTop:10}},
    h('summary',null,'Edit source links'),
    h('p',null,'Choose only facts that support this note. Applying links records your edit; it does not verify the wording or change the source KB.'),
    card.sourceLinksNeedReview&&h('p',null,'Review the changed Text and Extra against the captured facts, then apply these links again to record your manual review.'),
    h('label',null,'Browse captured facts ',h('select',{'aria-label':'Source fact for note '+card.id,value:chosen,disabled:!current,onChange:e=>setChosen(e.target.value)},
      h('option',{value:''},'Choose a fact'),
      facts.map(f=>h('option',{key:f.id,value:f.id},f.id+' · '+f.condition+' · '+f.text.slice(0,85)))
    )),
    selected&&h('div',{style:{whiteSpace:'pre-wrap',marginTop:6}},selected.text,h('button',{className:'btn-secondary',disabled:!current,onClick:()=>setDraft(p=>Array.from(new Set([...p.split(/[\s,;]+/).filter(Boolean),selected.id])).join(', '))},'Add to draft links')),
    h('label',{style:{display:'block',marginTop:8}},'Supporting fact IDs ',h('input',{'aria-label':'Source links for note '+card.id,value:draft,disabled:!current,onChange:e=>setDraft(e.target.value),placeholder:'fact-1, fact-2'})),
    h('button',{className:'btn-secondary',disabled:!current,onClick:()=>{try{onChange(card.id,draft.split(/[\s,;]+/).filter(Boolean));setError('');}catch(e){setError(e.message);}}},'Apply source links'),
    error&&h('p',{role:'alert'},error),
    (card.sourceLinkEdits||[]).length>0&&h('p',null,card.sourceLinkEdits.length+' source-link edit(s) recorded. Original generation diagnostics are retained.')
  );
}
function AnkiReviewQueue({items,decisions,inputs,run,eligible,onDecision,onOpen,onEdit,disabled}){
  const h=React.createElement,{useState,useMemo}=React;
  const [showResolved,setShowResolved]=useState(false),[limit,setLimit]=useState(25),[activeKey,setActiveKey]=useState(null);
  const latest=useMemo(()=>{const map=new Map();for(const d of decisions)map.set(d.key,d);return map;},[decisions]);
  const resolved=item=>{const d=latest.get(item.key);return ankiReviewDecisionCurrent(d,item,inputs,run)&&d.disposition!=='unresolved'?d:null;};
  const unresolved=items.filter(item=>!resolved(item)),shown=(showResolved?items:unresolved),active=items.find(item=>item.key===activeKey);
  return h('details',{'data-anki-review-queue':true,style:{margin:'12px 0',padding:10,border:'1px solid var(--border)',borderRadius:8}},
    h('summary',null,'Review queue · '+unresolved.length+' unresolved / '+items.length+' items'),
    h('p',null,'Local checks and accepted source-check records identify possible recall gaps, context classifications and weak supporting citations. Review the source and other kept notes before deciding. These are advisory; your decisions do not change the cards or block export.'),
    h('label',null,h('input',{type:'checkbox',checked:showResolved,onChange:e=>setShowResolved(e.target.checked)}),'Show resolved items'),
    !items.length&&h('p',null,'No current queue items. This does not certify recall coverage.'),
    h('div',null,shown.slice(0,limit).map(item=>h('div',{key:item.key,style:{padding:8,borderBottom:'1px solid var(--border)'}},
      h('button',{className:'btn-ghost','aria-pressed':item.key===activeKey,onClick:()=>setActiveKey(item.key)},item.code+' · '+(item.noteIds.join(', ')||item.factIds.join(', '))),
      h('span',null,resolved(item)?' · '+resolved(item).disposition:' · unresolved'),
      h('div',null,item.message)
    ))),
    shown.length>limit&&h('button',{className:'btn-secondary',onClick:()=>setLimit(n=>n+25)},'Show 25 more review items'),
    active&&h(AnkiReviewDecisionForm,{key:active.key+active.signature,item:active,decision:resolved(active),snapshot:inputs.batch?.snapshot,eligible,onSave:onDecision,onOpen,onEdit,disabled})
  );
}
function NumberInput({value,onChange,onBlur,...props}){
  const h=React.createElement,{useState}=React;
  const [draft,setDraft]=useState(null);
  return h('input',{...props,value:draft??value,onChange:e=>{setDraft(e.target.value);onChange(e);},onBlur:e=>{setDraft(null);if(onBlur)onBlur(e);}});
}
function PageRangeSection({label:sLabel,ranges,onChange,maxPages}){
  const h=React.createElement;
  const addRange=()=>onChange([...ranges,{start:1,end:maxPages||100}]);
  const updateRange=(i,field,val)=>{const next=[...ranges];next[i]={...next[i],[field]:parseInt(val)||1};onChange(next);};
  const removeRange=i=>onChange(ranges.filter((_,j)=>j!==i));
  return h('div',{role:'group','aria-label':sLabel},
    h('div',{style:{display:'flex',alignItems:'center',gap:6,marginBottom:5}},
      h('span',{style:{fontSize:12,color:'var(--text-dim)',fontWeight:600}},sLabel),
      h('button',{onClick:addRange,style:{padding:'2px 7px',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:5,color:'var(--accent)',fontSize:12,cursor:'pointer',fontWeight:600}},'+ Range')
    ),
    ranges.map((r,i)=>h('div',{key:i,className:'page-range-row',style:{display:'flex',flexWrap:'wrap',alignItems:'center',gap:5,marginBottom:3}},
      h('span',{style:{fontSize:12,color:'var(--text-dim)',width:14}},(i+1)+'.'),
      h('span',{style:{fontSize:12,color:'var(--text-dim)'}},'Pages'),
      h(NumberInput,{'aria-label':sLabel+' range '+(i+1)+' start page','aria-invalid':r.start>r.end,type:'number',min:1,max:maxPages||9999,value:r.start,onChange:e=>updateRange(i,'start',e.target.value),style:{width:65,textAlign:'center',padding:'5px 6px'}}),
      h('span',{style:{fontSize:12,color:'var(--text-dim)'}},'to'),
      h(NumberInput,{'aria-label':sLabel+' range '+(i+1)+' end page','aria-invalid':r.start>r.end,type:'number',min:1,max:maxPages||9999,value:r.end,onChange:e=>updateRange(i,'end',e.target.value),style:{width:65,textAlign:'center',padding:'5px 6px'}}),
      ranges.length>1&&h('button',{type:'button',className:'f-rm','aria-label':'Remove '+sLabel+' range '+(i+1),onClick:()=>removeRange(i)},'×'),
      r.start>r.end&&h('span',{style:{fontSize:12,color:'var(--accent-warm)'}},'start is after end — this range yields nothing')
    ))
  );
}
function Step({n,title,note,lede,children}){
  const h=React.createElement;
  return h('div',{className:'sect'},
    h('div',{className:'sect-head'},
      n!=null&&n!==''&&n!==false&&h('span',{className:'sect-num','aria-hidden':'true'},n),
      h('h3',{className:'sect-title'},title),
      note!=null&&note!==''&&note!==false&&h('span',{className:'sect-note'},note)
    ),
    lede!=null&&lede!==''&&lede!==false&&h('p',{className:'sect-lede'},lede),
    children
  );
}
// v21.10 (Phase 4): accept optional onToggle so controlled disclosure state (e.g. TOC panel) stays synchronized with user clicks.
function Disclose({summary,note,children,open=false,onToggle,className=''}){
  const h=React.createElement;
  return h('details',{className:('disclose '+className).trim(),open:open||undefined,onToggle},
    h('summary',null,summary,note!=null&&note!==''&&note!==false&&h('span',{className:'disclose-note'},note)),
    h('div',null,children)
  );
}
function Panel({title,actions,children,className='',bodyClass='panel-body',...rest}){
  const h=React.createElement;
  return h('section',{className:('panel '+className).trim(),...rest},
    (title||actions)&&h('div',{className:'panel-head'},title&&h('h3',{className:'panel-title'},title),actions&&h('div',{className:'panel-actions'},actions)),
    h('div',{className:bodyClass},children)
  );
}
function EmptyState({mark,title,note,steps}){
  const h=React.createElement;
  return h('div',{className:'empty'},
    mark&&h('div',{className:'empty-mark','aria-hidden':'true'},mark),
    h('h2',{className:'empty-title'},title),
    note&&h('p',{className:'empty-note'},note),
    steps&&steps.length>0&&h('ol',{className:'empty-steps'},steps.map((s,i)=>h('li',{key:i},s)))
  );
}
function ResultsHead({title,count,children}){
  const h=React.createElement;
  return h('div',{className:'results-head'},
    h('h2',{className:'results-title'},title),
    count!=null&&count!==''&&count!==false&&h('span',{className:'results-count'},count),
    children&&h('div',{className:'results-actions'},children)
  );
}
function RunStatus({label,value,max=100,caption,detail,children}){
  const h=React.createElement;
  const ceiling=Number(max)>0?Number(max):100;
  const now=Math.max(0,Math.min(ceiling,Number(value)||0));
  return h('div',{className:'runstatus'},
    h('div',{className:'runstatus-head'},h('span',{className:'runstatus-label'},label),h('span',{className:'runstatus-pct'},caption!==undefined?caption:Math.round(now/ceiling*100)+'%')),
    h('div',{className:'progress-bar',role:'progressbar','aria-label':label,'aria-valuemin':0,'aria-valuemax':ceiling,'aria-valuenow':now},h('div',{className:'progress-fill',style:{width:(now/ceiling*100)+'%'}})),
    detail&&h('div',{className:'runstatus-detail'},detail),
    children
  );
}
// v22.2 + v22.6: NCLEX Pro Cloudflare Vault E2E Sync & Deterministic Converters (pure non-JSX helpers kept out of text/babel).
// v22.6: remove hardcoded personal workers.dev URL from public GPL-3.0 code; Vault URL is user-configured in Study Settings (localStorage suite_nclex_url).
