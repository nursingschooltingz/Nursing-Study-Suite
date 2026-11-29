function NCLEXExtractor(){
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  const cfg=useConfig();
  const [files,setFiles]=useState([]);
  const [mode,setMode]=useState('inline'); // 'inline' or 'split'
  const [chunkSize,setChunkSize]=useState(3000);
  const [overlap,setOverlap]=useState(800);
  const [pageCount,setPageCount]=useState(null);
  // v15.15: inline mode gets the same page-range picker split mode has. OFF by default, so
  // the whole document stays the norm; a range is opt-in for the chapters you actually want.
  const [iRangeOn,setIRangeOn]=useState(false);
  const [iRanges,setIRanges]=useState([{start:1,end:50}]);
  const [qRanges,setQRanges]=useState([{start:1,end:50}]);
  const [aRanges,setARanges]=useState([{start:51,end:100}]);
  const [batchSize,setBatchSize]=useState(8);
  const [status,setStatus]=useState('idle');
  const [progress,setProgress]=useState({current:0,total:0});
  const [questions,setQuestions]=useState([]);
  const [error,setError]=useState('');
  const [log,pushLog,setLog]=useCappedLog();
  const [runSummary,setRunSummary]=useState(null); // v17.4: complete/incomplete/failed/cancelled/stopped; every export carries it
  const [filterStrategy,setFilterStrategy]=useState('');
  const [filterDisease,setFilterDisease]=useState('');
  const abortRef=useRef(null); // v15: holds the run's AbortController — the old boolean only skipped FUTURE chunks; in-flight requests and retries could not be cancelled
  const fRef=useRef(null),filesRef=useRef(files);filesRef.current=files;
  // v18.0 (review L22): an extraction kept sending requests after the tool unmounted (a ToolBoundary reset remounts
  // it), with no way left to cancel it. Unmounting now aborts the run, as the KB and Anki tools already do.
  useEffect(()=>()=>{abortRef.current?.abort();abortRef.current=null;},[]);
  // v20.2: destroy any cached PDF.js workers held for NCLEXExtractor files when unmounting.
  useEffect(()=>()=>{filesRef.current.forEach(destroyPdfDoc);},[]);

  const {model,level:toolLevel}=cfg.forTool('nclex');
  // v15.14: one intake path, filtering and de-duplicating on the same rule as the KB builder.
  // v16.7: capture the event's live FileList before input reset or drop completion empties it.
  const addPdfs=fl=>{const selected=Array.from(fl||[]);setFiles(p=>[...p,...selected
    // v21.10 (Phase 4): escape dot in /\.pdf$/i so non-PDF filenames like fooXpdf are not accepted.
    .filter(f=>/\.pdf$/i.test(f.name||'')||f.type==='application/pdf')
    .filter(f=>!p.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))]);};

  // Auto-detect page count when files change
  const [splitAutoNote,setSplitAutoNote]=useState('');
  const firstFileRef=useRef('');
  // v21.10 (Phase 4): key range-seeding effect on firstFile instead of [files] so adding a second PDF never cancels in-flight range detection for the first PDF.
  const firstFile=files[0]||null;
  useEffect(()=>{
    const f=firstFile;
    if(!f){setPageCount(null);setSplitAutoNote('');firstFileRef.current='';return;}
    let stale=false;const id=cardFileId(f);
    if(firstFileRef.current!==id){nclexSeedPdfRanges(f,{isStale:()=>stale,firstFileRef,id,setPageCount,setIRanges,setMode,setQRanges,setARanges,setSplitAutoNote});}
    else{getPdfPageCount(f).then(n=>{if(!stale)setPageCount(n);}).catch(()=>{if(!stale)setPageCount(null);});}
    return()=>{stale=true;};
  },[firstFile]);

  const allStrategies=useMemo(()=>[...new Set(questions.map(q=>q.test_taking_strategy).filter(Boolean))].sort(),[questions]);
  const filtered=useMemo(()=>questions.filter(q=>{
    if(filterStrategy&&q.test_taking_strategy!==filterStrategy)return false;
    if(filterDisease){const term=filterDisease.toLowerCase();if(!q.diseases_conditions?.some(d=>d.toLowerCase().includes(term))&&!q.question?.toLowerCase().includes(term))return false;}
    return true;
  }),[questions,filterStrategy,filterDisease]);

  const addLog=useCallback(msg=>pushLog(`[${new Date().toLocaleTimeString()}] ${msg}`),[pushLog]); // v15.14: capped, like the KB builder

  // ── v15: the run pipeline threads a real AbortController through every request and
  // inter-chunk sleep (the old boolean flag only skipped FUTURE chunks — an in-flight
  // request kept streaming and billing until it finished). Questions are tagged with
  // stable ids at extraction so React keys survive filtering, and split mode processes
  // one PDF per run because the page-range fields describe exactly one file's layout.
  // v15.14: nclexSleep and nclexId were local re-implementations of _sleep and uid. The
  // sleep copy leaked one abort listener per chunk; _sleep has always detached its own.

  // Gemini call for NCLEX (with retry)
  const nclexCallGemini=(prompt,signal)=>nclexCallGeminiWithEnv({toolLevel,cfg,model},prompt,signal);

  // v17.4: one admission path for both modes. Malformed provider records are counted on the run tracker and
  // never rendered (nclexAdmitRecord); the log names the count so a quiet skip stays visible.
  const admit=(seen,allQ,records,track)=>{const before=track.malformed;nclexAccumulate(seen,allQ,records,track);setQuestions(allQ.slice());if(track.malformed>before)addLog(`    ⚠ ${track.malformed-before} malformed record(s) skipped; see the run summary`);};

  // ── Inline mode runner ──
  const runInline=(file,existingQ,signal,track)=>nclexRunInlineWithEnv({addLog,iRangeOn,iRanges,chunkSize,overlap,setProgress,nclexCallGemini,admit},file,existingQ,signal,track);

  // ── Split Q&A mode runner ──
  const runSplit=(file,existingQ,signal,track)=>nclexRunSplitWithEnv({addLog,qRanges,aRanges,nclexCallGemini,batchSize,model,setProgress,admit},file,existingQ,signal,track);

  const run=useCallback(()=>nclexRunMainWithEnv({cfg,files,mode,iRangeOn,model,toolLevel,abortRef,setError,setQuestions,setRunSummary,setLog,setStatus,addLog,runInline,runSplit}),[cfg,files,mode,chunkSize,overlap,iRangeOn,iRanges,qRanges,aRanges,batchSize,model,toolLevel,addLog]);

  // v15.15: every export is now QUESTIONS first, then ONE answer key at the end. Answers used
  // to sit directly under their own question, so an exported file could not be worked through
  // without the answer already in view — which is the reason to export it at all. This is the
  // same shape the NCLEX Generator worksheet has always used (## Questions / ## Answer Key).
  const exportTxt=()=>downloadBlob(new Blob([nclexFormatExportTxt(filtered,runSummary)],{type:'text/plain'}),'nclex_questions.txt');
  const nclexToMd=()=>nclexFormatExportMd(filtered,runSummary);
  const exportMd=()=>downloadBlob(new Blob([nclexToMd()],{type:'text/markdown'}),'nclex_questions.md');
  const exportJson=()=>downloadBlob(new Blob([nclexFormatExportJson(filtered,runSummary)],{type:'application/json'}),'nclex_questions.json');
  const exportNclexProJson=()=>{const name=files.length===1?files[0].name.replace(/\.[^.]+$/,''):'Extracted NCLEX Review Questions';nclexProDownloadJson(nclexProConvertExtractedQuestions(filtered,{setName:name}),'NCLEX-Pro-Sync-Extracted.json');};
  const copyAll=()=>copyText(nclexToMd()); // v15: shared helper with textarea fallback
  const exportPdf=()=>exportAsPdf(nclexToMd(),'NCLEX Practice Questions',`${filtered.length} questions`);

  const isProcessing=status==='processing';

  // v17.0: mode, chunking, page ranges, upload, progress, filters and the questions
  // themselves used to stack in one column, so a long extraction pushed the questions far
  // below the settings that produced them. Intake and both mode configurations now sit in
  // the setup column; extracted questions, their filters and exports own the results
  // surface. Extraction modes, parsing and answer grouping are unchanged.
  return <Workbench
    setupLabel="Question extraction sources and settings"
    resultsLabel="Extracted practice questions"
    setup={<>
      <Step n="01" title="Book layout" lede="Inline books print a question and its answer together. Split books (Davis Test Success, Saunders Q&A 9e, LaCharity PDA) keep Questions first and Answers & Rationales at the end — dropping a concept-sort Q&A PDF auto-switches and reads its bookmark spans.">
      <div className="segmented-control" role="group" aria-label="Question extraction mode" style={{marginBottom:14}}>
        {[{id:'inline',icon:'📄',title:'Inline Mode',desc:'Q & A together on same pages'},{id:'split',icon:'📑',title:'Split Q&A Mode',desc:'Questions & answers on separate pages (Davis / Saunders Q&A / LaCharity)'}].map(m=>
          <button key={m.id} aria-pressed={mode===m.id} onClick={()=>setMode(m.id)} >
            <div style={{fontSize:13,fontWeight:600,color:mode===m.id?'var(--text-bright)':'var(--text-dim)'}}>{m.icon} {m.title}</div>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>{m.desc}</div>
          </button>
        )}
      </div>
      </Step>
      <Step n="02" title="Source PDFs" note={files.length?files.length+(files.length===1?' file':' files'):'none yet'}>
        <div role="button" tabIndex={0} aria-label="Add PDF files" onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fRef.current?.click();}}} className="upload-zone" onClick={()=>fRef.current?.click()} onDragOver={e=>{e.preventDefault();e.currentTarget.classList.add('dragover');}} onDragLeave={e=>e.currentTarget.classList.remove('dragover')} onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('dragover');addPdfs(e.dataTransfer.files);}}>
          <input aria-label="NCLEX review PDFs" ref={fRef} type="file" accept=".pdf" multiple style={{display:'none'}} onChange={e=>{addPdfs(e.target.files);e.target.value='';}}/>
          <div style={{fontSize:28,marginBottom:4,opacity:.6}}>📋</div>
          <p style={{fontSize:12,color:'var(--text)'}}>Drop PDFs or <strong style={{color:'var(--accent)'}}>click to browse</strong></p>
        </div>
        {files.map((f,i)=><div className="file-chip" key={f.name+f.size+f.lastModified}><div className="f-icon pdf">PDF</div><span className="f-name">{f.name}</span><span className="f-size">{formatSize(f.size)}</span>{/* v18.0 (review L22): removing a file mid-run destroyed the PDF the run was still reading; × waits for the run. */}<button className="f-rm" aria-label={'Remove PDF '+f.name} disabled={isProcessing} onClick={()=>{destroyPdfDoc(f);setFiles(p=>p.filter((_,j)=>j!==i));}}>×</button></div>)}
        {splitAutoNote&&<div style={{fontSize:11.5,color:'var(--accent-green)',marginTop:6,fontWeight:600}}>✓ {splitAutoNote}</div>}
      </Step>
      {mode==='inline'&&<Disclose summary="Inline settings" note={Math.round(chunkSize/1000)+'k'+(iRangeOn?' · page range':'')}>
<div className="form-grid" style={{marginBottom:10}}>
          <div className="sb-field"><label htmlFor="extract-chunk-size">Chunk Size (chars)</label><NumberInput id="extract-chunk-size" type="number" min={500} max={15000} value={chunkSize} onChange={e=>setChunkSize(Math.max(500,Math.min(15000,Number(e.target.value)||3000)))}/></div>
          <div className="sb-field"><label htmlFor="extract-overlap">Overlap (chars)</label><NumberInput id="extract-overlap" type="number" min={0} max={5000} value={overlap} onChange={e=>setOverlap(Math.max(0,Math.min(5000,Number(e.target.value)||0)))}/><div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>~800 = 1-2 pages. Duplicates auto-removed.</div></div>
        </div>
        {/* v15.15: page ranges for inline mode, the same picker split mode uses. Opt-in, so
            the default is still the whole document. */}
        <div style={{background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:8,padding:12,marginBottom:10}}>
          <label style={{display:'flex',alignItems:'center',gap:7,cursor:'pointer',fontSize:12,color:'var(--text)',fontWeight:600}}>
            <input type="checkbox" checked={iRangeOn} onChange={e=>setIRangeOn(e.target.checked)} style={{width:14,height:14,cursor:'pointer'}}/>
            📄 Limit to specific pages
          </label>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:4,lineHeight:1.5}}>Off = the whole PDF. On = only the pages you list, so you can pull one chapter out of a large book.</div>
          {iRangeOn&&<div style={{marginTop:10}}>
            {pageCount&&<div style={{fontSize:12,color:'var(--accent)',marginBottom:8}}>📖 This PDF has <b>{pageCount}</b> pages</div>}
            <div style={{padding:8,background:'var(--bg-card)',borderRadius:6,border:'1px solid var(--border)'}}><PageRangeSection label="📄 Pages to extract" ranges={iRanges} onChange={setIRanges} maxPages={pageCount}/></div>
            <div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6}}>With page ranges on, inline mode processes one PDF per run — the ranges describe a single file.</div>
          </div>}
        </div>
      </Disclose>}
      {mode==='split'&&<Disclose summary="Split Q&A settings" note={qRanges.length+'Q / '+aRanges.length+'A range(s)'} open={true}>
          <div style={{background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:8,padding:12,marginBottom:10}}>
            <div style={{fontSize:12,color:'var(--accent-warm)',fontWeight:600,marginBottom:6}}>📑 For PDFs like Davis Test Success, Saunders Q&amp;A 9e, and LaCharity PDA where questions and answers sit in separate sections.</div>
            <div style={{fontSize:12,color:'var(--text-dim)',lineHeight:1.5,marginBottom:8}}>Specify which pages contain <strong style={{color:'var(--text)'}}>questions</strong> and which contain <strong style={{color:'var(--text)'}}>answers/rationales</strong>. The tool pairs them by question number before sending to Gemini.</div>
            {pageCount&&<div style={{fontSize:12,color:'var(--accent)',marginBottom:8}}>📖 This PDF has <b>{pageCount}</b> pages</div>}
            <div className="form-grid">
              <div style={{padding:8,background:'var(--bg-card)',borderRadius:6,border:'1px solid var(--border)'}}><PageRangeSection label="📝 Question Pages" ranges={qRanges} onChange={setQRanges} maxPages={pageCount}/></div>
              <div style={{padding:8,background:'var(--bg-card)',borderRadius:6,border:'1px solid var(--border)'}}><PageRangeSection label="✅ Answer Pages" ranges={aRanges} onChange={setARanges} maxPages={pageCount}/></div>
            </div>
            <div style={{marginTop:8}}>
              <div className="sb-field"><label htmlFor="extract-batch-size">Questions per batch</label><NumberInput id="extract-batch-size" type="number" min={2} max={25} value={batchSize} onChange={e=>setBatchSize(Math.max(2,Math.min(25,Math.floor(Number(e.target.value))||8)))} style={{width:90}}/><span style={{fontSize:12,color:'var(--text-dim)',marginLeft:6}}>Lower = more reliable</span></div>
              <div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6}}>Split mode processes one PDF per run — these page ranges describe a single file.</div>
            </div>
          </div>
      </Disclose>}
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" onClick={run} disabled={!cfg.apiKey||!files.length||isProcessing}>{isProcessing?'⏳ Processing...':`🚀 Extract from ${files.length||0} PDF${files.length!==1?'s':''}`}</button>
        {isProcessing&&<button className="btn-danger" onClick={()=>abortRef.current?.abort()}>Abort</button>}
      </div>
      <div className="act-row">
        {files.length>0&&!isProcessing&&<button className="btn-secondary" onClick={()=>{files.forEach(destroyPdfDoc);setFiles([]);}}>Clear</button>}
        {pageCount&&<span className="act-note">This PDF has {pageCount} pages</span>}
      </div>
    </>}
  >
    {error&&<div className="error-banner"><span>❌</span>{error}</div>}
    {runSummary&&runSummary.status!=='complete'&&!isProcessing&&<div className={runSummary.status==='failed'?'error-banner':'tip-banner'}><span>⚠</span><div><strong>{runSummary.label}:</strong> {runSummary.detail} Exports carry this status.</div></div>}
    {(isProcessing||log.length>0)&&<RunStatus label="Question extraction" value={progress.current} max={progress.total||1} caption={isProcessing?(mode==='split'?`Batch ${progress.current}/${progress.total}`:`Chunk ${progress.current}/${progress.total}`):'Done'} detail={questions.length+' question(s) so far'}>
      <details className="disclose" style={{marginBottom:0}}><summary>Extraction log<span className="disclose-note">{log.length} line(s)</span></summary><div>
        <div className="log-stream">{log.map((l,i)=><div key={i}>{l}</div>)}</div>
      </div></details>
    </RunStatus>}
    {questions.length>0&&<>
      <ResultsHead title="Practice questions" count={<>Showing <b>{filtered.length}</b> of {questions.length}</>}>
        <button className="btn-secondary" onClick={copyAll}>📋 Copy</button><button className="btn-secondary" onClick={exportMd}>⬇ .md</button><button className="btn-secondary" onClick={exportTxt}>📝 .txt</button><button className="btn-secondary" onClick={exportJson}>⬇ .json</button><button className="btn-secondary" onClick={exportNclexProJson}>⬇ NCLEX Pro .json</button><button className="btn-secondary" onClick={exportPdf}>🖨 PDF</button>
      </ResultsHead>
      <Panel title="Filter" className="flat">
        <div className="form-grid">
            <div className="sb-field"><label htmlFor="extract-strategy">Filter by Strategy</label><select id="extract-strategy" value={filterStrategy} onChange={e=>setFilterStrategy(e.target.value)}><option value="">All ({allStrategies.length})</option>{allStrategies.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
            <div className="sb-field"><label htmlFor="extract-search">Search Disease/Keyword</label><input id="extract-search" type="text" placeholder="e.g. Heart Failure" value={filterDisease} onChange={e=>setFilterDisease(e.target.value)}/></div>
        </div>
        {(filterStrategy||filterDisease)&&<button className="btn-secondary" style={{padding:'3px 8px',fontSize:12}} onClick={()=>{setFilterStrategy('');setFilterDisease('');}}>Clear filters</button>}
      </Panel>
      {filtered.map((q,i)=><NCLEXQuestionCard key={q.id||i} q={q} index={i}/>)}{/* v15: id assigned at extraction — index keys made open/closed state jump across cards whenever the filter changed */}
    </>}
    {status==='idle'&&questions.length===0&&<EmptyState mark="?" title="No questions extracted yet" note="This tool reads practice questions out of a review book you already own — it does not write new ones. Question wording, rationales and answer keys come from the PDF." steps={['Choose the layout your book uses: inline, or split Q&A.','Add the PDF, and optionally limit it to the pages you care about.','Extract — answers are grouped into one key at the end of every export.']}/>}
  </Workbench>;
}

/* ── NCLEX TO ANKI UI ── */
function NCLEXToAnki(){
  if(typeof ensureDomPurifyHooks==='function')ensureDomPurifyHooks();
  const cfg=useConfig();
  const [mode,setMode]=useState('export');
  const [decks,setDecks]=useState(()=>Object.fromEntries(N2A_MODES.map(m=>[m.id,m.deck])));
  const [tagText,setTagText]=useState('');
  const [textFiles,setTextFiles]=useState({export:[]});
  const [pasted,setPasted]=useState('');
  const [images,setImages]=useState([]);
  const [aiAnswers,setAiAnswers]=useState(false);
  const [sourceTag,setSourceTag]=useState('');
  const [thinking,setThinking]=useState('low');
  const [fresh,setFresh]=useState(false);
  const [results,setResults]=useState({});
  const [busy,setBusy]=useState(false),[reading,setReading]=useState(false);
  const [progress,setProgress]=useState({current:0,total:0});
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [log,pushLog,setLog]=useCappedLog();
  const [reviewOnly,setReviewOnly]=useState(false);
  const cacheRef=useRef(i2aEmptyCache());
  const [cacheCount,setCacheCount]=useState(0);
  // v24.0: separate AbortController refs for export text/PDF vs Gemini image reads so concurrent or switched modes cannot clobber each other's cancel handle.
  const exportAbortRef=useRef(null),imagesAbortRef=useRef(null),fileRef=useRef(null),imgRef=useRef(null),cacheFileRef=useRef(null);
  // v18.0 (review L22): an image run kept calling Gemini after the tab unmounted (a ToolBoundary reset remounts it).
  // Unmounting now aborts both export and image controllers.
  useEffect(()=>()=>{exportAbortRef.current?.abort();exportAbortRef.current=null;imagesAbortRef.current?.abort();imagesAbortRef.current=null;},[]);
  const meta=N2A_MODES.find(m=>m.id===mode),deck=decks[mode].trim()||meta.deck,rawResult=results[mode];
  const files=mode==='images'?images:textFiles[mode];
  const extraTags=tagText.split(/\s+/).filter(Boolean);
  // v21.6: derive live cards, deck header, and Anki export text reactively when #n2a-deck or #n2a-tags change post-conversion
  // without re-running Gemini OCR or re-sanitizing unchanged card HTML previews.
  const liveExtraTags=useMemo(()=>tagText.split(/\s+/).filter(Boolean).map(n2aTagSafe),[tagText]);
  const liveCards=useMemo(()=>n2aDeriveLiveCards(rawResult,liveExtraTags),[rawResult,liveExtraTags]);
  const result=useMemo(()=>rawResult?{...rawResult,cards:liveCards,deck,text:liveCards.length?n2aAnkiFileText(liveCards,deck,mode==='images'):''}:undefined,[rawResult,liveCards,deck,mode]);
  // v21.10 (Phase 4): reset reviewOnly when a subsequent conversion produces zero NeedsReview cards so Card Preview is never trapped blank with the toggle hidden.
  useEffect(()=>{if(reviewOnly&&result&&!(result.needsReview>0))setReviewOnly(false);},[reviewOnly,result]);
  const fileKey=f=>f.name+'|'+f.size+'|'+f.lastModified;
  const addInputs=fl=>{
    const picked=Array.from(fl||[]);setNote('');
    if(mode==='images'){
      const ok=picked.filter(f=>I2A_IMAGE_EXT.includes(getExt(f.name||''))),bad=picked.filter(f=>!ok.includes(f));
      if(bad.length)setNote(bad.map(f=>f.name).join(', ')+': not a supported image (jpg, png, webp, heic) - skipped.');
      setImages(p=>{const have=new Set(p.map(fileKey));return [...p,...ok.filter(f=>!have.has(fileKey(f)))];});
    }else{
      const ok=picked.filter(f=>/\.(md|txt|markdown|pdf)$/i.test(f.name||'')),bad=picked.filter(f=>!ok.includes(f));
      if(bad.length)setNote(bad.map(f=>f.name).join(', ')+': not a .md, .txt or .pdf export - skipped.');
      setTextFiles(p=>{const have=new Set(p[mode].map(fileKey));return {...p,[mode]:[...p[mode],...ok.filter(f=>!have.has(fileKey(f)))]};});
    }
  };
  const removeFile=i=>{if(busy||reading)return;mode==='images'?setImages(p=>p.filter((_,j)=>j!==i)):setTextFiles(p=>({...p,[mode]:p[mode].filter((_,j)=>j!==i)}));};
  const clearFiles=()=>{if(busy||reading)return;if(mode==='images')setImages([]);else{setTextFiles(p=>({...p,[mode]:[]}));setPasted('');}setNote('');};
  const base=f=>f.name.replace(/\.[^.]*$/,'');

  const convertText=()=>n2aConvertTextWithEnv({textFiles,pasted,reading,abortRef:exportAbortRef,setReading,setError,setResults,deck,extraTags,mode,base});
  const runImages=()=>n2aRunImagesWithEnv({cfg,images,busy,setError,setLog,setBusy,setProgress,abortRef:imagesAbortRef,fresh,cacheRef,setCacheCount,deck,extraTags,sourceTag,aiAnswers,thinking,pushLog,setResults,results});

  const saveTranscripts=()=>downloadBlob(new Blob([JSON.stringify(cacheRef.current,null,1)],{type:'application/json'}),'nclex_images_anki_transcripts.json');
  const loadTranscripts=async fl=>{
    if(busy||reading)return;
    const f=fl&&fl[0];if(!f)return;setNote('');
    if(Number.isFinite(f.size)&&f.size>50*1024*1024){setNote(f.name+': transcripts file exceeds the 50 MB limit.');return;}
    try{const n=i2aMergeCache(cacheRef.current,JSON.parse(await f.text()));setCacheCount(Object.keys(cacheRef.current.images).length);setNote('Loaded '+n+' cached transcript(s) from '+f.name+'. Images that match are not sent to Gemini again.');}
    catch(e){setNote(f.name+': '+(e.message||String(e)));}
  };

  const canRun=mode==='images'?!!cfg.apiKey&&images.length>0&&!busy:(textFiles.export.length>0||!!pasted.trim());
  const canConvert=canRun&&!reading;
  const shown=useMemo(()=>reviewOnly?liveCards.filter(c=>c.tags.includes('NeedsReview')):liveCards,[liveCards,reviewOnly]);
  const types=useMemo(()=>{const t={};for(const c of result?result.cards:[])t[c.type]=(t[c.type]||0)+1;return Object.entries(t).sort(([a],[b])=>a<b?-1:1);},[result]);
  // v18.0 (review M18): the preview sanitized up to 80 cards on every render, including each keystroke in the deck and
  // tag fields. It is sanitized once per shown list.
  const previews=useMemo(()=>shown.slice(0,N2A_PREVIEW_LIMIT).map(c=>({c,front:DOMPurify.sanitize(c.front,N2A_CARD_POLICY),back:DOMPurify.sanitize(c.back,N2A_CARD_POLICY)})),[shown]);

  return <Workbench
    setupLabel="NCLEX to Anki converter and inputs"
    resultsLabel="Anki import file"
    setup={<>
      <Step n="01" title="Converter" lede="Two converters, one Anki format. Every card gets the same layout, tags and a stable GUID, so importing a corrected file updates the notes instead of duplicating them.">
        <div className="segmented-control" role="group" aria-label="NCLEX to Anki converter" style={{marginBottom:14}}>
          {N2A_MODES.map(m=><button key={m.id} disabled={busy||reading} aria-pressed={mode===m.id} onClick={()=>{if(busy||reading)return;setMode(m.id);setNote('');setReviewOnly(false);}}>
            <div style={{fontSize:13,fontWeight:600,color:mode===m.id?'var(--text-bright)':'var(--text-dim)'}}>{m.icon} {m.title}</div>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>{m.desc}</div>
          </button>)}
        </div>
      </Step>
      <Step n="02" title={mode==='images'?'Question images':'Export files'} note={files.length?files.length+(files.length===1?' file':' files'):'none yet'}
        lede={mode==='export'?'The .md, .txt or PDF download from the NCLEX Generator worksheet or the NCLEX Extractor, or paste what either Copy button copied. Each file is recognised and read with the converter built for it; the .md is the most exact.':'Screenshots of a question bank, photos of review-book pages, or scans. They are read in file-name order, so a question cut off at the bottom of one image is finished by the next.'}>
        <div role="button" tabIndex={0} aria-label={mode==='images'?'Add question images':'Add NCLEX export files'} className="upload-zone"
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();(mode==='images'?imgRef:fileRef).current?.click();}}}
          onClick={()=>(mode==='images'?imgRef:fileRef).current?.click()}
          onDragOver={e=>{e.preventDefault();e.currentTarget.classList.add('dragover');}} onDragLeave={e=>e.currentTarget.classList.remove('dragover')}
          onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('dragover');addInputs(e.dataTransfer.files);}}>
          <input aria-label="NCLEX export files" ref={fileRef} type="file" accept=".md,.txt,.markdown,.pdf" multiple style={{display:'none'}} onChange={e=>{addInputs(e.target.files);e.target.value='';}}/>
          <input aria-label="Question images" ref={imgRef} type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif" multiple style={{display:'none'}} onChange={e=>{addInputs(e.target.files);e.target.value='';}}/>
          <div style={{fontSize:28,marginBottom:4,opacity:.6}}>{meta.icon}</div>
          <p style={{fontSize:12,color:'var(--text)'}}>Drop {mode==='images'?'images':'.md / .txt / .pdf files'} or <strong style={{color:'var(--accent)'}}>click to browse</strong></p>
        </div>
        {files.map((f,i)=><div className="file-chip" key={fileKey(f)}><div className={'f-icon'+(getExt(f.name)==='pdf'?' pdf':'')}>{mode==='images'?'IMG':getExt(f.name).toUpperCase()}</div><span className="f-name">{f.name}</span><span className="f-size">{formatSize(f.size)}</span><button className="f-rm" aria-label={'Remove '+f.name} disabled={busy||reading} onClick={()=>removeFile(i)}>×</button></div>)}
        {mode==='export'&&<div className="sb-field" style={{marginTop:10}}><label htmlFor="n2a-paste">Or paste a Copy output</label><textarea id="n2a-paste" rows={5} value={pasted} onChange={e=>setPasted(e.target.value)} placeholder="Press Copy in the NCLEX Extractor or Generator, then paste here" style={{width:'100%',fontFamily:'var(--font-mono)',fontSize:12}}/></div>}
        {note&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>{note}</div>}
      </Step>
      <Step n="03" title="Anki deck and tags">
        <div className="sb-field"><label htmlFor="n2a-deck">Deck (use :: for subdecks)</label><input id="n2a-deck" type="text" value={decks[mode]} placeholder={meta.deck} onChange={e=>{const v=e.target.value;setDecks(p=>({...p,[mode]:v}));}}/></div>
        <div className="sb-field" style={{marginTop:8}}><label htmlFor="n2a-tags">Extra tags for every card</label><input id="n2a-tags" type="text" value={tagText} placeholder="e.g. exam2 cardiac" onChange={e=>setTagText(e.target.value)}/><div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>Separate tags with spaces.</div></div>
        {mode==='images'&&<div className="sb-field" style={{marginTop:8}}><label htmlFor="n2a-source">Source tag (optional)</label><input id="n2a-source" type="text" value={sourceTag} placeholder="e.g. Saunders_Ch12" onChange={e=>setSourceTag(e.target.value)}/></div>}
      </Step>
      {mode==='images'&&<Disclose summary="Gemini reading" note={(aiAnswers?'AI answers on':'AI answers off')+' · '+thinking+' · '+cacheCount+' cached'}>
        <label style={{display:'flex',gap:7,alignItems:'flex-start',fontSize:12,color:'var(--text)',cursor:'pointer',lineHeight:1.5}}>
          <input type="checkbox" checked={aiAnswers} onChange={e=>setAiAnswers(e.target.checked)} style={{marginTop:3}}/>
          <span><b>Have Gemini answer</b> questions whose answer or rationale is not in the images. Those cards say so on the back and are tagged AI_Answer / AI_Rationale. Check them against your source.</span>
        </label>
        {(()=>{const noXhigh=(typeof geminiIsArgon==='function'&&geminiIsArgon(cfg.hydrogenModel))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(cfg.hydrogenModel));const effT=noXhigh&&thinking==='xhigh'?'high':thinking;return <div className="sb-field" style={{marginTop:10}}><label htmlFor="n2a-thinking">Thinking level for reading images</label><select id="n2a-thinking" value={effT} onChange={e=>setThinking(e.target.value)}>{['low','medium','high','xhigh'].map(v=><option key={v} value={v} disabled={noXhigh&&v==='xhigh'}>{v}{v==='low'?' (default)':''}{noXhigh&&v==='xhigh'?' (unsupported on '+cfg.hydrogenModel+')':''}</option>)}</select></div>;})()}
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,lineHeight:1.5}}>Model: {cfg.hydrogenModel} (the Hydrogen model in Settings). One call per image, plus one per 8 questions for AI answers.</div>
        <label style={{display:'flex',gap:7,alignItems:'center',fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:10}}><input type="checkbox" checked={fresh} onChange={e=>setFresh(e.target.checked)}/>Ignore cached transcripts and re-read every image</label>
        <div className="act-row" style={{marginTop:10}}>
          <button className="btn-secondary" onClick={saveTranscripts} disabled={!cacheCount}>⬇ Save transcripts</button>
          <button className="btn-secondary" onClick={()=>cacheFileRef.current?.click()} disabled={busy||reading}>⬆ Load transcripts</button>
          <input aria-label="Transcripts file" ref={cacheFileRef} type="file" accept=".json" style={{display:'none'}} onChange={e=>{loadTranscripts(e.target.files);e.target.value='';}}/>
        </div>
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,lineHeight:1.5}}>Transcripts are kept while this page is open, so a run stopped by a quota limit resumes where it stopped. Save them to resume another day; img2anki.py's _transcripts.json loads here too.</div>
      </Disclose>}
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={mode==='images'?!canRun:!canConvert} onClick={mode==='images'?runImages:convertText}>
          {mode==='images'?(busy?'⏳ Reading images...':'📷 Read '+images.length+' image'+(images.length!==1?'s':'')+' → Anki'):reading?'⏳ Reading PDF...':'🔄 Convert to Anki'}
        </button>
        {((busy&&mode==='images')||(reading&&mode==='export'))&&<button className="btn-danger" onClick={()=>(mode==='images'?imagesAbortRef:exportAbortRef).current?.abort()}>Cancel</button>}
      </div>
      <div className="act-row">
        {(files.length>0||(mode==='export'&&pasted))&&!busy&&!reading&&<button className="btn-secondary" onClick={clearFiles}>Clear</button>}
        {mode==='images'&&!cfg.apiKey&&<span className="act-note">Add your Gemini API key in Settings to read images.</span>}
      </div>
    </>}
  >
    {error&&<div className="error-banner"><span>❌</span>{error}</div>}
    {mode==='images'&&(busy||log.length>0)&&<RunStatus label="Reading images" value={progress.current} max={progress.total||1} caption={busy?'Image '+Math.min(progress.current+1,progress.total)+'/'+progress.total:'Done'}>
      <details className="disclose" style={{marginBottom:0}}><summary>Run log<span className="disclose-note">{log.length} line(s)</span></summary><div>
        <div className="log-stream">{log.map((l,i)=><div key={i}>{l}</div>)}</div>
      </div></details>
    </RunStatus>}
    {result&&<>
      <ResultsHead title="Anki import file" count={<><b>{result.cards.length}</b> card{result.cards.length!==1?'s':''}</>}>
        <button className="btn-primary" disabled={!result.text} onClick={()=>downloadBlob(new Blob([result.text],{type:'text/plain;charset=utf-8'}),result.outName)}>⬇ {result.outName}</button>
        {mode==='images'&&result.worksheet&&<button className="btn-secondary" disabled={!result.worksheet.count} title="Questions first, then the answer key on its own page. Choose Save as PDF in the print dialog." onClick={()=>exportAsPdf(result.worksheet.md,'NCLEX Practice Questions',result.worksheet.count+' question'+(result.worksheet.count===1?'':'s')+' from images')}>🖨 PDF</button>}
      </ResultsHead>
      {result.cards.length>0?<div className="tip-banner"><span>✓</span><div>
        <div><b>{result.cards.length}</b> card(s) for deck <b>{result.deck}</b>{types.length>0&&<> · {types.map(([k,v])=>k+' '+v).join(', ')}</>}</div>
        {result.read&&result.read.length>0&&<div>Read {result.read.join(' · ')}</div>}
        {result.ai>0&&<div>{result.ai} answered by AI (tag:AI_Answer) - check them against your source.</div>}
        {result.needsReview>0&&<div>{result.needsReview} tagged NeedsReview (search tag:NeedsReview in the Anki browser).</div>}
        <div>Import: Anki → File → Import → pick the file. Deck, note type and tags are preset.</div>
      </div></div>:<div className="error-banner"><span>⚠</span><div>No cards written.{mode==='images'&&result.worksheet&&result.worksheet.count>0?' The questions can still be printed with 🖨 PDF.':''}{result.needsAi>0&&!aiAnswers?' '+result.needsAi+' question(s) show no answer in the images; tick "Have Gemini answer" and run again (images already read are not sent again).':''}</div></div>}
      {result.warnings.length>0&&<Panel title={result.warnings.length+' warning(s)'} className="flat">
        <div className="log-stream" style={{maxHeight:260,overflowY:'auto'}}>{result.warnings.map((w,i)=><div key={i}>- {w}</div>)}</div>
      </Panel>}
      {result.cards.length>0&&<Panel title="Card preview" className="flat" actions={result.needsReview>0&&<label style={{display:'flex',gap:6,alignItems:'center',fontSize:12,cursor:'pointer'}}><input type="checkbox" checked={reviewOnly} onChange={e=>setReviewOnly(e.target.checked)}/>NeedsReview only</label>}>
        {previews.map(({c,front,back})=><div key={c.guid} style={{border:'1px solid var(--border)',borderRadius:8,padding:12,marginBottom:10,background:'var(--bg-card)'}}>
          <div style={{fontSize:13,lineHeight:1.55}} dangerouslySetInnerHTML={{__html:front}}/>
          <div style={{borderTop:'1px dashed var(--border)',margin:'10px 0'}}/>
          <div style={{fontSize:13,lineHeight:1.55}} dangerouslySetInnerHTML={{__html:back}}/>
          <div style={{fontFamily:'var(--font-mono)',fontSize:11,color:c.tags.includes('NeedsReview')?'var(--accent-warm)':'var(--text-dim)',marginTop:8,overflowWrap:'anywhere'}}>{c.tags.join(' ')}</div>
        </div>)}
        {shown.length>N2A_PREVIEW_LIMIT&&<div style={{fontSize:12,color:'var(--text-dim)'}}>Showing the first {N2A_PREVIEW_LIMIT} of {shown.length}. The download has every card.</div>}
      </Panel>}
    </>}
    {!result&&!(mode==='images'&&(busy||log.length>0))&&<EmptyState mark="⇄" title={meta.title}
      note={mode==='export'?'Turns NCLEX Generator worksheets and NCLEX Extractor exports into one Anki import file: question and choices on the front; the answer, every choice marked right or wrong with its rationale, and the strategy, tip and CJ on the back. For review-book questions, a rationale that explains each choice is split onto every choice.':'Gemini copies each image verbatim — it never guesses a number and never supplies an answer the image does not show — then the questions are assembled and checked here.'}
      steps={mode==='images'?['Add the images (and your API key in Settings).','Optionally let Gemini answer questions the images never answer.','Read the images, then download the .txt and import it in Anki, or press 🖨 PDF for a printable worksheet.']:['Add the exports (.md, .txt or PDF; Generator and Extractor can be mixed) or paste a Copy output.','Set the deck and any extra tags.','Convert, then download the .txt and import it in Anki (File → Import).']}/>}
  </Workbench>;
}

// ──── TOOL: NCLEX Question Generator ────

function NCLEXGenerator(){
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  const [liveKB,setLiveKB]=useState(0);
  const cfg=useContext(ConfigCtx);
  const K=useKnowledgeData();
  const [targetCount,setTargetCount]=useState(50);
  const [batchSize,setBatchSize]=useState(10);
  const [outcomes,setOutcomes]=useState('');
  const [points,setPoints]=useState('');
  const [focusContext,setFocusContext]=useState('');
  const [kbTiers,setKbTiers]=useState([1,2,3]);
  const [kbConditionFilter,setKbConditionFilter]=useState('');
  const [kbSelectedConcepts,setKbSelectedConcepts]=useState([]);
  const [kbSelectedConditionIds,setKbSelectedConditionIds]=useState([]);
  const [kbMixExemplars,setKbMixExemplars]=useState(true);
  const [kbIncludeRelated,setKbIncludeRelated]=useState(false);
  const [kbIncludeBridge,setKbIncludeBridge]=useState(false);
  const [showCondPicker,setShowCondPicker]=useState(false);
  const [busy,setBusy]=useState(false);
  const [prog,setProg]=useState(0);
  const [logs,pushLog,setLogs]=useCappedLog();
  const [batches,setBatches]=useState([]);
  const [trackers,setTrackers]=useState([]);
  const [view,setView]=useState('worksheet');
  const [abortCtl,setAbortCtl]=useState(null);
  const [allocMode,setAllocMode]=useState(true);
  const [runAudit,setRunAudit]=useState(true); // v15.7 B1d: independent per-MCQ item audit
  const [provenance,setProvenance]=useState(null); // v15.7 B2: what produced this worksheet
  const [factsPerQ,setFactsPerQ]=useState(3);
  const [coverage,setCoverage]=useState(null);
  // v15: the coverage panel referenced this state but it was declared only in
  // AnkiGenerator — every completed allocation run threw ReferenceError and the ROOT
  // boundary replaced the whole app, discarding all six tools' unsaved state.
  const [showUncov,setShowUncov]=useState(false);
  const [syncState,setSyncState]=useState({busy:false,msg:'',err:''});
  // v22.5 (#6): default UI export layout to grouped warnings/errors/review appendix at end, with toggle in NgWorksheetPanel.
  const [ngDiagnosticsAtEnd,setNgDiagnosticsAtEnd]=useState(true);
  // v22.4: persistent per-KB used-fact ledger (separate from Case Studies by default with opt-in cross-tab exclusion).
  const [ledger,setLedger]=useGenLedger(K.knowledgeBase);
  const [excludePriorNclex,setExcludePriorNclex]=useState(true);
  const [excludeCaseFacts,setExcludeCaseFacts]=useState(false);
  const [rxUnlockedFactIds,setRxUnlockedFactIds]=useState([]);
  useEffect(()=>{setRxUnlockedFactIds([]);},[K.knowledgeBase]);
  const buildNclexProWs=()=>nclexProConvertWorksheet(ws,batches,K.knowledgeBase,{concepts:validKbConcepts,conditions:validKbCondIds.map(id=>(scopeFactView.conditions.find(c=>String(c.id)===String(id))||{}).name).filter(Boolean)});

  const log=useCallback((msg,t='')=>pushLog({msg,t}),[pushLog]); // v15.14: capped, like the KB builder
  const numBatches=Math.max(1,Math.ceil(targetCount/batchSize));
  // v19.2: unified multi-select Giddens Concept + Condition scope & mixing (pruned against active KB so stale IDs never strand a run).
  const scopeFactView=useMemo(()=>kbFactView(K.knowledgeBase,{boxTableFirst:true}),[K.knowledgeBase]);
  const scopeCatalog=useMemo(()=>kbCollectScopeCatalog(scopeFactView.conditions),[scopeFactView]);
  const validKbConcepts=useMemo(()=>{const ok=new Set(scopeCatalog.concepts.map(c=>c.key));return kbSelectedConcepts.filter(x=>ok.has(String(x||'').replace(/\s+/g,' ').trim().toLowerCase()));},[kbSelectedConcepts,scopeCatalog]);
  const validKbCondIds=useMemo(()=>{const ok=new Set(scopeFactView.conditions.map(c=>String(c.id)));return kbSelectedConditionIds.filter(id=>ok.has(String(id)));},[kbSelectedConditionIds,scopeFactView]);
  // v21.10 (Phase 4): prune stale scope selections when K.knowledgeBase changes so removed IDs/concepts do not linger in state.
  useEffect(()=>{
    const okC=new Set(scopeCatalog.concepts.map(c=>c.key));
    setKbSelectedConcepts(p=>{const n=p.filter(x=>okC.has(String(x||'').replace(/\s+/g,' ').trim().toLowerCase()));return n.length===p.length?p:n;});
    const okIds=new Set(scopeFactView.conditions.map(c=>String(c.id)));
    setKbSelectedConditionIds(p=>{const n=p.filter(id=>okIds.has(String(id)));return n.length===p.length?p:n;});
  },[scopeCatalog,scopeFactView]);
  const nclexScope=useMemo(()=>({concepts:validKbConcepts,conditionIds:validKbCondIds,mixConceptExemplars:kbMixExemplars,includeRelated:kbIncludeRelated,query:kbConditionFilter}),[validKbConcepts,validKbCondIds,kbMixExemplars,kbIncludeRelated,kbConditionFilter]);
  const nclexHasBridge=useMemo(()=>Boolean(K.knowledgeBase.metadata?.plateBridge)||scopeFactView.conditions.some(c=>(c.facts||[]).some(f=>f&&f.clinicalLayer==='bridge')),[K.knowledgeBase,scopeFactView]);
  const hasStructuredScope=kbScopeHasSelection(nclexScope);
  const previewPool=useMemo(()=>ngBuildFactPool(scopeFactView,{tiers:kbTiers,conditionQuery:kbConditionFilter,scope:hasStructuredScope?nclexScope:null,includeBridge:kbIncludeBridge}),[scopeFactView,kbTiers,kbConditionFilter,hasStructuredScope,nclexScope,kbIncludeBridge]);
  const previewPoolFacts=useMemo(()=>ngPoolSize(previewPool),[previewPool]);
  const nclexExcludeSet=useMemo(()=>{const s=genLedgerExcludeSet(ledger,'nclex',{excludeOwn:excludePriorNclex,excludeOther:excludeCaseFacts});for(const id of rxUnlockedFactIds)s.delete(String(id).toLowerCase());return s;},[ledger,excludePriorNclex,excludeCaseFacts,rxUnlockedFactIds]);
  const nclexExcludeTopicSet=useMemo(()=>{const s=genLedgerExcludeTopicSet(ledger,'nclex',{excludeOwn:excludePriorNclex,excludeOther:excludeCaseFacts});if(rxUnlockedFactIds.length){const u=new Set(rxUnlockedFactIds.map(x=>String(x||'').toLowerCase()));for(const g of previewPool)if((g.facts||[]).some(f=>f&&f.id&&u.has(String(f.id).toLowerCase())))s.delete(genLedgerTopicKey(g));}return s;},[ledger,excludePriorNclex,excludeCaseFacts,rxUnlockedFactIds,previewPool]);
  const scopeLedgerStats=useMemo(()=>genLedgerScopeStats(previewPool,nclexExcludeSet),[previewPool,nclexExcludeSet]);
  const scopeTopicStats=useMemo(()=>genLedgerTopicScopeStats(previewPool,nclexExcludeSet,nclexExcludeTopicSet),[previewPool,nclexExcludeSet,nclexExcludeTopicSet]);
  const remainingTargetEst=Math.min(MAX_NCLEX_TARGET,Math.floor(scopeLedgerStats.remaining/Math.max(1,factsPerQ)));
  const previewScopeDesc=useMemo(()=>hasStructuredScope?kbDescribeScopeSelection(kbResolveScopeGroups(scopeFactView,nclexScope),nclexScope):null,[hasStructuredScope,scopeFactView,nclexScope]);
  const toggleKbConcept=cn=>setKbSelectedConcepts(p=>p.some(x=>x.toLowerCase()===cn.toLowerCase())?p.filter(x=>x.toLowerCase()!==cn.toLowerCase()):[...p,cn]);
  const toggleKbConditionId=id=>setKbSelectedConditionIds(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const clearNclexScope=()=>{setKbSelectedConcepts([]);setKbSelectedConditionIds([]);setKbConditionFilter('');};
  // v24.0: genLedgerRecord/genLedgerReset already notify useGenLedger subscribers synchronously; avoid duplicate state updates.
  const recordNclexUsed=useCallback(rec=>{genLedgerRecord(K.knowledgeBase,'nclex',rec);},[K.knowledgeBase]);
  const resetNclexHistory=useCallback(()=>{genLedgerReset(K.knowledgeBase,'nclex');},[K.knowledgeBase]);

  // v18.1: focus matches still go first in selection, but their tier tag stays the KB tier (see NG_GROUNDING_ADAPTER).
  // v20.2: automatically inherit persisted KB numberedPoints when the local Points field is empty, matching AnkiGenerator.
  const buildFocusBlock=()=>ngBuildFocusBlockWithEnv({outcomes,points,focusContext,K});

  const buildBatchBlock=(b,total,size)=>ngBuildBatchBlock(b,total,size);

  // v15.17: retain old artifacts, but abort old-source work and disable its current links.
  const generatorSlot=useRef(createOperationSlot()),currentSourceKB=useRef(K.knowledgeBase);
  currentSourceKB.current=K.knowledgeBase;
  const [artifactSource,setArtifactSource]=useState(null),[auditState,setAuditState]=useState('disabled');
  useEffect(()=>{const op=generatorSlot.current.active;if(op&&op.sourceKB!==K.knowledgeBase){generatorSlot.current.cancel();setBusy(false);setAbortCtl(null);setLiveKB(0);setAuditState('interrupted');}},[K.knowledgeBase]);
  useEffect(()=>()=>generatorSlot.current.cancel(),[]);
  const run=useCallback((appendMode=false)=>ngRunGeneratorWithEnv({cfg,log,K,generatorSlot,setArtifactSource,targetCount,runAudit,setAuditState,currentSourceKB,setBusy,setProg,setLogs,setBatches,setCoverage,setShowUncov,setAbortCtl,setProvenance,setTrackers,setLiveKB,numBatches,batchSize,hasStructuredScope,nclexScope,kbIncludeBridge,kbTiers,kbConditionFilter,allocMode,factsPerQ,points,outcomes,buildBatchBlock,buildFocusBlock,appendMode:appendMode===true,existingBatches:batches,prevRequested:artifactSource?.requested||0,excludeFactIds:nclexExcludeSet.size?nclexExcludeSet:null,excludeTopicKeys:nclexExcludeTopicSet.size?nclexExcludeTopicSet:null,priorStems:excludePriorNclex?ledger.nclex.stems:null,onRecordUsedFacts:recordNclexUsed}),[cfg,targetCount,batchSize,numBatches,outcomes,points,focusContext,K.knowledgeBase,kbTiers,kbConditionFilter,hasStructuredScope,nclexScope,kbIncludeBridge,log,allocMode,factsPerQ,runAudit,batches,artifactSource,nclexExcludeSet,nclexExcludeTopicSet,excludePriorNclex,ledger.nclex.stems,recordNclexUsed]);

  const ws=useMemo(()=>ngAssembleWorksheet(batches),[batches]);
  const wsIssuesAll=useMemo(()=>batches.flatMap(b=>(b.wsIssues||[]).map(x=>({...x,msg:'Batch '+b.n+': '+x.msg}))),[batches]);
  const exportNotice=useMemo(()=>artifactExportNotice({source:artifactSource,activeKB:K.knowledgeBase,requested:artifactSource?.requested,actual:ws.count,auditRequested:artifactSource?.auditRequested,auditState,rows:batches.flatMap(b=>b.auditRows||[])}),[artifactSource,K.knowledgeBase,ws.count,auditState,batches]);
  const wsMd=useMemo(()=>ngBuildWorksheetMd(ws,wsIssuesAll,exportNotice,{diagnosticsAtEnd:ngDiagnosticsAtEnd,provenance,batches}),[ws,wsIssuesAll,exportNotice,ngDiagnosticsAtEnd,provenance,batches]);

  // v15.7: the audit trail now carries the deterministic worksheet findings, the per-item
  // audit verdicts, and the provenance stamp. The printable worksheet stays clean.
  const workMd=useMemo(()=>ngFormatWorkMd(exportNotice,provenance,batches),[batches,provenance,exportNotice]);

  const totalConcepts=useMemo(()=>new Set(batches.flatMap(b=>b.concepts.map(c=>c.name))).size,[batches]);
  const poolExhausted=previewPoolFacts>0&&nclexExcludeSet.size>0&&scopeLedgerStats.remaining===0;
  const canAppend=ws.count>0&&(!artifactSource||artifactSourceCurrent(artifactSource,K.knowledgeBase));
  const canRun=cfg.apiKey&&(K.knowledgeBase.conditions||[]).length&&!busy&&!poolExhausted;

  // v17.0: scope, batch settings, focus context, progress, coverage and the worksheet ran
  // down one column, so the generated questions started below three panels of configuration.
  // Generation settings now live in the setup column, separate from the study experience;
  // the worksheet, its answer key and the grounding evidence own the results surface.
  // Batching, dedup, allocation, the audit and every prompt are unchanged.
  return(
    <ArtifactSourceCtx.Provider value={artifactSource}><Workbench
    setupLabel="NCLEX generation scope and batch settings"
    resultsLabel="Generated NCLEX worksheet"
    setup={<>
      <Step n="01" title="Knowledge Base scope" note={'tiers '+(kbTiers.slice().sort().join('/')||'none')+(scopeFactView.conditions.length?' · '+previewPoolFacts+' facts':'')}>
        <div className="field-block" style={{marginBottom:10}}>
          <label htmlFor="nclex-condition">Concept / condition filter <span className="badge-opt">optional</span></label>
          <input id="nclex-condition" type="text" value={kbConditionFilter} onChange={e=>setKbConditionFilter(e.target.value)} placeholder={hasStructuredScope?'Search checklist below (selected scope stays pinned)…':'e.g. Perfusion or heart failure — blank uses all conditions'}/>
          {scopeCatalog.concepts.length>0&&<div style={{marginTop:8}}>
            <div style={{display:'flex',gap:5,flexWrap:'wrap',alignItems:'center'}}>
              <span style={{fontSize:11,color:'var(--text-dim)'}}>Giddens Concepts (multi-select):</span>
              {scopeCatalog.concepts.map(rec=>{
                const active=validKbConcepts.some(x=>x.toLowerCase()===rec.name.toLowerCase());
                const cnt=rec.exemplarCount+rec.entityCount+(rec.hasOverview?1:0);
                return <button key={rec.key} type="button" className="btn-secondary" aria-pressed={active} style={{padding:'2px 8px',fontSize:11,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>toggleKbConcept(rec.name)}>◆ {rec.name} ({cnt})</button>;
              })}
            </div>
            <div style={{display:'flex',gap:12,flexWrap:'wrap',marginTop:6}}>
              <label style={{display:'flex',alignItems:'center',gap:6,fontSize:11.5,color:'var(--text)',cursor:'pointer'}}>
                <input id="nclex-mix-exemplars" type="checkbox" checked={kbMixExemplars} onChange={e=>setKbMixExemplars(e.target.checked)} style={{accentColor:'var(--accent)'}}/>
                <span>Mix conditions / exemplars under selected concept(s)</span>
              </label>
              {scopeCatalog.hasRelated&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:11.5,color:'var(--text-dim)',cursor:'pointer'}}>
                <input id="nclex-include-related" type="checkbox" checked={kbIncludeRelated} onChange={e=>setKbIncludeRelated(e.target.checked)} style={{accentColor:'var(--accent)'}}/>
                <span>Include interrelated-concept links</span>
              </label>}
            </div>
          </div>}
          {scopeFactView.conditions.length>0&&<div style={{marginTop:8}}>
            <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
              <button type="button" className="btn-secondary" aria-expanded={showCondPicker} style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>setShowCondPicker(v=>!v)}>
                {showCondPicker?'▾':'▸'} Choose / mix specific conditions ({validKbCondIds.length?validKbCondIds.length+' checked':'all '+scopeFactView.conditions.length})
              </button>
              {(hasStructuredScope||kbConditionFilter.trim())&&<button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={clearNclexScope}>Clear scope</button>}
            </div>
            {showCondPicker&&<NgScopePicker scopeCatalog={scopeCatalog} kbConditionFilter={kbConditionFilter} validKbCondIds={validKbCondIds} setKbSelectedConditionIds={setKbSelectedConditionIds} toggleKbConditionId={toggleKbConditionId}/>}
          </div>}
          {scopeFactView.conditions.length>0&&<div style={{marginTop:7,fontSize:11.5,color:previewPoolFacts?'var(--text-dim)':'var(--accent-warm)',lineHeight:1.45}}>
            Scope: <b style={{color:previewPoolFacts?'var(--text)':'var(--accent-warm)'}}>{previewScopeDesc?(previewScopeDesc.label||'No matching entries'):kbConditionFilter.trim()?'Filter "'+kbConditionFilter.trim()+'"':'All Knowledge Base entries'}</b> — {previewPoolFacts} fact(s) across {previewPool.length} group(s) at selected tiers.
          </div>}
        </div>
        <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
          <span style={{fontSize:12,color:'var(--text-dim)',marginRight:3}}>Include tiers:</span>
          {[1,2,3].map(t=><button key={t} type="button" aria-pressed={kbTiers.includes(t)} className={'tier-btn t'+t+(kbTiers.includes(t)?' active':'')} onClick={()=>setKbTiers(p=>p.includes(t)?(p.length>1?p.filter(x=>x!==t):p):[...p,t].sort())}><b>Tier {t}</b></button>)}
        </div>
        {nclexHasBridge&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:8}}><input id="nclex-include-bridge" type="checkbox" checked={kbIncludeBridge} onChange={e=>setKbIncludeBridge(e.target.checked)} style={{accentColor:'var(--accent)'}}/><span>Include NP Bridge facts <span className="badge-opt">off = RN Core only</span></span></label>}
        {scopeFactView.conditions.length>0&&<NclexProWeakTagBridge idPrefix="nclex" mode="nclex" kb={K.knowledgeBase} passphrase={cfg.nclexProPass} vaultUrl={cfg.nclexProUrl} unlockedCount={rxUnlockedFactIds.length} setters={{setKbSelectedConditionIds,setKbSelectedConcepts,setKbTiers,setOutcomes,setFocusContext,setRxUnlockedFactIds}}/>}
        {scopeFactView.conditions.length>0&&<GenLedgerControl idPrefix="nclex" primaryKind="nclex" ledger={ledger} scopeStats={scopeLedgerStats} topicStats={scopeTopicStats} excludeOwn={excludePriorNclex} setExcludeOwn={setExcludePriorNclex} excludeOther={excludeCaseFacts} setExcludeOther={setExcludeCaseFacts} onReset={resetNclexHistory} disabled={busy}/>}
        {poolExhausted&&<div className="tip-banner" style={{marginTop:8,marginBottom:0,fontSize:12,lineHeight:1.45,color:'var(--accent-warm)'}}>⚠ All {previewPoolFacts} fact(s) in this scope have already been tested. Click <b>Reset NCLEX history</b> above, uncheck exclusion, or widen your scope to generate more.</div>}
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:9,lineHeight:1.5}}>Tier 1–3 are included by default. Narrowing scope can improve depth, but excluding lower tiers may reduce distractor variety and concept inventory size.</div>
      </Step>
      <Step n="02" title="Batch settings" note={targetCount+' questions · '+numBatches+' call(s)'}>
        <div className="form-grid" style={{marginBottom:10}}>
          <div className="field-block" style={{margin:0}}><label htmlFor="nclex-total">Total Questions <span className="badge-opt">up to {MAX_NCLEX_TARGET}</span></label>
            <div style={{display:'flex',gap:6,alignItems:'center'}}>
              <NumberInput id="nclex-total" type="number" min={5} max={MAX_NCLEX_TARGET} step={5} value={targetCount} onChange={e=>setTargetCount(Math.max(5,Math.min(MAX_NCLEX_TARGET,parseInt(e.target.value)||50)))}/>
              {allocMode&&remainingTargetEst>=5&&<button type="button" id="nclex-fill-remaining" className="btn-secondary" style={{padding:'5px 8px',fontSize:11,whiteSpace:'nowrap'}} title={'Set to remaining unused pool capacity ('+scopeLedgerStats.remaining+' unused facts ÷ '+factsPerQ+' facts/Q)'} onClick={()=>setTargetCount(remainingTargetEst)}>Fill ({remainingTargetEst})</button>}
            </div>
          </div>
          <div className="field-block" style={{margin:0}}><label htmlFor="nclex-batch-size">Questions per Batch</label>
            <select id="nclex-batch-size" value={batchSize} onChange={e=>setBatchSize(parseInt(e.target.value))}>
              <option value={5}>5 — highest accuracy</option>
              <option value={10}>10 — recommended</option>
              <option value={15}>15 — faster, more drift</option>
            </select></div>
        </div>
        {targetCount>200&&<div style={{fontSize:11.5,color:'var(--accent-warm)',marginBottom:8,lineHeight:1.45}}>ⓘ Large single run ({targetCount} Qs). For safer quota/network recovery, you can also generate in 100–200 Q chunks using <b>New Worksheet</b> or <b>+ Append</b> below without repeating facts.</div>}
        <div style={{fontSize:12,color:'var(--text-dim)',lineHeight:1.5,padding:10,background:'var(--bg-input)',borderRadius:6,border:'1px solid var(--border)'}}>
          <b style={{color:'var(--accent)'}}>{numBatches} API call{numBatches!==1?'s':''}</b> of {batchSize} questions each.{' '}
          {allocMode
            ?<>Each batch receives its own <b style={{color:'var(--text)'}}>disjoint slice of facts</b>, so duplicates are impossible by construction and the payload does not grow across batches.</>
            :<>Each batch receives the full Knowledge Base plus a growing list of concepts already logged and already tested, so it must find <b style={{color:'var(--text)'}}>new</b> material each time.</>}
        </div>
        <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:10}}>
          <input type="checkbox" checked={allocMode} onChange={e=>setAllocMode(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
          <span>Fact allocation <span className="badge-opt">recommended</span>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.5}}>The app picks each batch's facts instead of resending the whole Knowledge Base and asking the model to avoid repeats. Cuts tokens sharply and makes duplicates structurally impossible. Turn off to compare against the original behaviour.</div>
          </span>
        </label>
        {/* v15.7 B1d: the worksheet's own quality gate is self-reported. This is the
            external check — free structural validation always, plus an optional
            independent review of each MCQ. */}
        <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:10}}>
          <input type="checkbox" checked={runAudit} onChange={e=>setRunAudit(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
          <span>Independent item audit
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.5}}>Every worksheet is structurally validated in code for free — question/answer counts, a rationale per option, truncation, and whether the DISTRIBUTION line matches what was actually produced. This adds a second review pass over each single-best-answer MCQ against 11 stop criteria, in a fresh call that never sees the source facts. <b style={{color:'var(--text)'}}>Costs one extra API call per MCQ</b> ({batchSize} per batch at most), so a run takes materially longer. Failed items are rewritten once, except answer-accuracy failures, which are surfaced for you instead.</div>
          </span>
        </label>
        {allocMode&&<div className="field-block" style={{marginTop:10,marginBottom:0}}>
          <label htmlFor="nclex-facts-per-question" style={{fontSize:12}}>Target facts per question</label>
          <NumberInput id="nclex-facts-per-question" type="number" min={1} max={8} step={1} value={factsPerQ} onChange={e=>setFactsPerQ(Math.max(1,Math.min(8,Number(e.target.value)||3)))} style={{width:90}}/>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>{Math.max(1,Math.round(batchSize*factsPerQ))} target facts per batch, plus same-condition context facts for realistic distractors. Higher = more material per question; lower = deeper coverage of a small pool.</div>
        </div>}
      </Step>
      <Disclose summary="Focus context" note={(outcomes||points||focusContext)?'set':'not set'}>
        <div className="field-block"><label htmlFor="nclex-outcomes">Outcomes</label>
          <textarea id="nclex-outcomes" rows={3} value={outcomes} onChange={e=>setOutcomes(e.target.value)} placeholder={"1. Describe nursing care for the burn patient across all phases\n2. Identify infection control precautions for integumentary disorders"}/></div>
        <div className="field-block"><label htmlFor="nclex-points">Points</label>
          <textarea id="nclex-points" rows={3} value={points} onChange={e=>setPoints(e.target.value)} placeholder={"• Parkland formula\n• Herpes zoster staffing restrictions\n• ABCDs of melanoma screening"}/></div>
        <div className="field-block" style={{marginBottom:0}}><label htmlFor="nclex-context">Additional Context</label>
          <textarea id="nclex-context" rows={2} value={focusContext} onChange={e=>setFocusContext(e.target.value)} placeholder="e.g. 'This is a LATTE study guide' or 'Exam is 50 questions, heavy on burns'"/></div>
      </Disclose>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={!canRun} onClick={()=>run(false)}>
        {busy?'⟳ Generating...':!cfg.apiKey?'Enter API Key':!(K.knowledgeBase.conditions||[]).length?'Build Knowledge Base':poolExhausted?'No Unused Facts Left':ws.count>0?('▶ New Worksheet ('+targetCount+' Qs)'):('▶ Generate '+targetCount+' Questions ('+numBatches+' batch'+(numBatches!==1?'es':'')+')')}
        </button>
        {canAppend&&!busy&&<button type="button" id="nclex-append-btn" className="btn-secondary" disabled={!canRun} title="Add new non-overlapping batches onto your current worksheet" onClick={()=>run(true)}>+ Append {targetCount} Qs</button>}
        {busy&&<button className="btn-danger" onClick={()=>abortCtl?.abort()}>Cancel</button>}
      </div>
      <p className="act-note">Structural validation always runs in code. The independent item audit is optional and costs one extra call per MCQ.</p>
    </>}
  >
    {artifactSource&&!artifactSourceCurrent(artifactSource,K.knowledgeBase)&&<div className="error-banner">Earlier Knowledge Base: this output and its coverage belong to the original source. Current fact links are disabled.</div>}
    <div className="note-info">Uses the shared, source-cited LATTE facts while preserving the existing NCLEX item-writing prompt, batching, grounding audit, distractor rules, and deduplication safeguards.</div>
    {(busy||trackers.length>0)&&<RunStatus label="NCLEX question generation" value={prog} detail={<>{busy?'Generating…':'Complete'}{liveKB>0&&<span> · receiving {liveKB} KB</span>}</>}>
        <div style={{marginTop:8}}>{trackers.map(t=>
          <div className="chunk-item" key={t.id}>
            <div className={'chunk-dot '+t.status}>{t.status==='done'?'✓':t.status==='error'?'!':''}</div>
            <span style={{flex:1,fontWeight:500}}>{t.name}</span>
            {t.q>0&&<span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--accent-green)'}}>{t.q} Q</span>}
            <span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--text-dim)',textTransform:'uppercase'}}>{t.status}</span>
          </div>)}</div>
    </RunStatus>}
    {logs.length>0&&<Disclose summary="Generation log" open={logs.some(l=>l.t==='err')} note={logs.length+' line(s)'+(logs.filter(l=>l.t==='err').length?' · '+logs.filter(l=>l.t==='err').length+' error(s)':'')}>
      <div className="log-stream">
        {logs.map((l,i)=><div key={i} style={{color:l.t==='err'?'var(--accent-red)':l.t==='ok'?'var(--accent-green)':l.t==='warn'?'var(--accent-warm)':'var(--text-dim)'}}>{l.msg}</div>)}
      </div>
    </Disclose>}
      <NgCoveragePanel coverage={coverage} showUncov={showUncov} setShowUncov={setShowUncov} FactTagComp={FactTag}/>
    {ws.count>0&&<NgWorksheetPanel ws={ws} totalConcepts={totalConcepts} view={view} setView={setView} wsMd={wsMd} workMd={workMd} syncState={syncState} diagnosticsAtEnd={ngDiagnosticsAtEnd} setDiagnosticsAtEnd={setNgDiagnosticsAtEnd} onSync={()=>nclexProRunUiSync(buildNclexProWs,cfg.nclexProPass,setSyncState,'Q(s)',cfg.nclexProUrl)} onExportRawJson={()=>downloadBlob(new Blob([ngWorksheetExportJson(ws,batches,K.knowledgeBase)],{type:'application/json'}),'NCLEX-Practice-Questions.json')} onExportJson={()=>nclexProDownloadJson(buildNclexProWs(),'NCLEX-Pro-Sync-Questions.json')}/>}
    {!ws.count&&!busy&&<EmptyState mark="✎" title="No questions generated yet" note="Every question is written from fact IDs in your Knowledge Base and checked back against them, so nothing appears that your sources do not support." steps={['Choose which conditions and tiers the questions may draw on.','Set how many questions you want and how large each batch is.','Generate — questions first, then one answer key, with the grounding evidence beside it.']}/>}
    </Workbench></ArtifactSourceCtx.Provider>
  );
}

function CaseStudyGenerator(){
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  // v21.10 (Phase 4): use split KnowledgeDataCtx when available, falling back to useKnowledge in isolated harness spans.
  const cfg=useConfig();const K=(typeof useKnowledgeData==='function'?useKnowledgeData:useKnowledge)();
  const [conditionId,setConditionId]=useState('');
  const [caseSelectedConcepts,setCaseSelectedConcepts]=useState([]);
  const [caseExtraConditionIds,setCaseExtraConditionIds]=useState([]);
  const [caseMixExemplars,setCaseMixExemplars]=useState(true);
  const [caseIncludeRelated,setCaseIncludeRelated]=useState(false);
  const [caseMixMode,setCaseMixMode]=useState('comorbid');
  const [caseFilterText,setCaseFilterText]=useState('');
  const [showCaseMixer,setShowCaseMixer]=useState(false);
  // v20.1: session Case Packet tray & sequential Batch Queue state so multiple cases can be generated without
  // overwriting earlier runs and printed together as a single Exam Booklet or Paired packet.
  const [caseRunMode,setCaseRunMode]=useState('mixed');
  const [caseBatchUnit,setCaseBatchUnit]=useState('conditions');
  const [batchBusy,setBatchBusy]=useState(false);
  const [batchStatus,setBatchStatus]=useState(null);
  const [casePacket,setCasePacket]=useState([]);
  const [activePacketId,setActivePacketId]=useState('');
  const [packetLayout,setPacketLayout]=useState('booklet');
  const batchOverrideRef=useRef(null),batchCancelRef=useRef(false),casePacketRef=useRef([]),caseStudyRef=useRef(null);
  const [difficulty,setDifficulty]=useState('exam');
  const [stages,setStages]=useState(4);
  const [questionsPerStage,setQuestionsPerStage]=useState(3);
  const [includeTier2,setIncludeTier2]=useState(true);
  const [includeTier3,setIncludeTier3]=useState(false);
  const [caseIncludeBridge,setCaseIncludeBridge]=useState(false);
  const [types,setTypes]=useState({mcq:true,sata:true,prioritization:true,ordering:true,calculation:true,education:true,bowtie:true,matrix:true,cloze:true,trend:true});
  const [busy,setBusy]=useState(false);
  const [logs,pushLog,setLogs]=useCappedLog();
  const [liveKB,setLiveKB]=useState(0);
  const [caseStudy,setCaseStudy]=useState(null),[invalidCaseRaw,setInvalidCaseRaw]=useState('');
  // v21.0: sync refs AFTER caseStudy is initialized so first-visit lazy mount never hits a Temporal Dead Zone ReferenceError.
  casePacketRef.current=casePacket;caseStudyRef.current=caseStudy;
  const [issues,setIssues]=useState([]);
  const [coverage,setCoverage]=useState(null);
  const [view,setView]=useState('case');
  const [abortCtl,setAbortCtl]=useState(null);
  // v15.6 item 4: NEIA audit pass. `audit` is a map of stage:qid -> verdict so per-item
  // status can render while the pool is still running.
  const [runAudit,setRunAudit]=useState(true);
  const [audit,setAudit]=useState(null);
  const [auditPhase,setAuditPhase]=useState('');
  const [provenance,setProvenance]=useState(null); // v15.7 B2: what produced this artifact
  const log=useCallback((msg,t='')=>pushLog({msg,t}),[pushLog]); // v15.14: capped, like the KB builder

  // v18.4: a medication, diagnostic or scoring-tool entry with facts can be a case topic too (kbFactView).
  const conditions=useMemo(()=>kbFactView(K.knowledgeBase).conditions,[K.knowledgeBase]);
  // v22.4: multi-wave combined/single case count & persistent per-KB used-fact ledger (placed after conditions to preserve v21.0 TDZ init span).
  const [caseWaveCount,setCaseWaveCount]=useState('1');
  const [ledger,setLedger]=useGenLedger(K.knowledgeBase);
  const [excludePriorCases,setExcludePriorCases]=useState(true);
  const [excludeNclexFacts,setExcludeNclexFacts]=useState(false);
  const [allowContextAnchors,setAllowContextAnchors]=useState(true);
  const [rxUnlockedCaseIds,setRxUnlockedCaseIds]=useState([]);
  // v22.6: store Weak-Tag Prescription focus strings for CaseStudyGenerator -> caseBuildPrompt so weak P-LATE buckets and traps shape generated unfolding cases.
  const [caseFocusOutcomes,setCaseFocusOutcomes]=useState('');
  const [caseFocusContext,setCaseFocusContext]=useState('');
  useEffect(()=>{setRxUnlockedCaseIds([]);setCaseFocusOutcomes('');setCaseFocusContext('');},[K.knowledgeBase]);
  const [factCategoryPlacement,setFactCategoryPlacement]=useState('auto');
  const [diagnosticsPlacement,setDiagnosticsPlacement]=useState('end');
  const caseHasBridge=useMemo(()=>Boolean(K.knowledgeBase.metadata?.plateBridge)||conditions.some(c=>(c.facts||[]).some(f=>f&&f.clinicalLayer==='bridge')),[K.knowledgeBase,conditions]);
  const singleCondition=conditions.find(c=>c.id===conditionId)||conditions[0]||null;
  // Auto-select the first condition once the KB is available or when a replaced KB no longer contains conditionId; clear conditionId if the KB has no conditions.
  useEffect(()=>{if((!conditionId||!conditions.some(c=>c.id===conditionId))&&conditions[0])setConditionId(conditions[0].id);else if(!conditions.length&&conditionId)setConditionId('');},[conditions,conditionId]);
  // v19.2: unified multi-select Giddens Concept + Condition scope & mixing. Attaching `isMixed`, `mixMode`, `allowedNames`,
  // and `scopeEntries` onto `activeCondition` keeps `run` self-contained without new free closure bindings.
  const caseCatalog=useMemo(()=>kbCollectScopeCatalog(conditions),[conditions]);
  const validCaseConcepts=useMemo(()=>{const ok=new Set(caseCatalog.concepts.map(c=>c.key));return caseSelectedConcepts.filter(x=>ok.has(String(x||'').replace(/\s+/g,' ').trim().toLowerCase()));},[caseSelectedConcepts,caseCatalog]);
  const validCaseCondIds=useMemo(()=>{const ok=new Set(conditions.map(c=>String(c.id)));return caseExtraConditionIds.filter(id=>ok.has(String(id)));},[caseExtraConditionIds,conditions]);
  // v21.10 (Phase 4): prune stale case scope selections whenever the active KB changes.
  useEffect(()=>{
    const okC=new Set(caseCatalog.concepts.map(c=>c.key));
    setCaseSelectedConcepts(p=>{const n=p.filter(x=>okC.has(String(x||'').replace(/\s+/g,' ').trim().toLowerCase()));return n.length===p.length?p:n;});
    const okIds=new Set(conditions.map(c=>String(c.id)));
    setCaseExtraConditionIds(p=>{const n=p.filter(id=>okIds.has(String(id)));return n.length===p.length?p:n;});
  },[caseCatalog,conditions]);
  const caseScope=useMemo(()=>({concepts:validCaseConcepts,conditionIds:validCaseCondIds,mixConceptExemplars:caseMixExemplars,includeRelated:caseIncludeRelated}),[validCaseConcepts,validCaseCondIds,caseMixExemplars,caseIncludeRelated]);
  const hasCustomCaseScope=kbScopeHasSelection(caseScope);
  const resolvedCaseConditions=useMemo(()=>hasCustomCaseScope?kbResolveScopeGroups({conditions},caseScope):[],[hasCustomCaseScope,conditions,caseScope]);
  const activeCondition=useMemo(()=>{
    if(!hasCustomCaseScope)return singleCondition;
    if(!resolvedCaseConditions.length)return null;
    const desc=kbDescribeScopeSelection(resolvedCaseConditions,caseScope);
    if(resolvedCaseConditions.length===1)return resolvedCaseConditions[0];
    return{id:'mixed:'+resolvedCaseConditions.map(c=>c.id).join('+'),name:desc.label,isMixed:true,mixMode:caseMixMode,allowedNames:desc.allowedNames,scopeEntries:desc.entryNames,conditions:resolvedCaseConditions};
  },[hasCustomCaseScope,singleCondition,resolvedCaseConditions,caseScope,caseMixMode]);
  const toggleCaseConcept=cn=>setCaseSelectedConcepts(p=>p.some(x=>x.toLowerCase()===cn.toLowerCase())?p.filter(x=>x.toLowerCase()!==cn.toLowerCase()):[...p,cn]);
  const toggleCaseCondId=id=>setCaseExtraConditionIds(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const resetCaseScope=()=>{setCaseSelectedConcepts([]);setCaseExtraConditionIds([]);setCaseFilterText('');};
  const recordCaseUsed=useCallback(rec=>{genLedgerRecord(K.knowledgeBase,'cases',rec);},[K.knowledgeBase]);
  const resetCaseHistory=useCallback(()=>{genLedgerReset(K.knowledgeBase,'cases');},[K.knowledgeBase]);

  const caseExcludeSet=useMemo(()=>{const s=genLedgerExcludeSet(ledger,'cases',{excludeOwn:excludePriorCases,excludeOther:excludeNclexFacts});for(const id of rxUnlockedCaseIds)s.delete(String(id).toLowerCase());return s;},[ledger,excludePriorCases,excludeNclexFacts,rxUnlockedCaseIds]);
  const allPriorUsedSet=useMemo(()=>genLedgerExcludeSet(ledger,'cases',{excludeOwn:true,excludeOther:excludeNclexFacts}),[ledger,excludeNclexFacts]);
  const activeScopeGroups=useMemo(()=>{
    if(!activeCondition)return[];
    const list=activeCondition.isMixed?activeCondition.conditions:[activeCondition];
    const tierOk=f=>(caseIncludeBridge||f.clinicalLayer!=='bridge')&&(Number(f.tier)===1||(includeTier2&&Number(f.tier)===2)||(includeTier3&&Number(f.tier)===3));
    return list.map(c=>({id:c&&c.id,name:c&&c.name,entityKind:c&&c.entityKind,facts:(c&&c.facts||[]).filter(tierOk)}));
  },[activeCondition,includeTier2,includeTier3,caseIncludeBridge]);
  const caseExcludeTopicSet=useMemo(()=>{const s=genLedgerExcludeTopicSet(ledger,'cases',{excludeOwn:excludePriorCases,excludeOther:excludeNclexFacts});if(rxUnlockedCaseIds.length){const u=new Set(rxUnlockedCaseIds.map(x=>String(x||'').toLowerCase()));for(const g of activeScopeGroups)if((g.facts||[]).some(f=>f&&f.id&&u.has(String(f.id).toLowerCase())))s.delete(genLedgerTopicKey(g));}return s;},[ledger,excludePriorCases,excludeNclexFacts,rxUnlockedCaseIds,activeScopeGroups]);
  const caseScopeStats=useMemo(()=>genLedgerScopeStats(activeScopeGroups,caseExcludeSet),[activeScopeGroups,caseExcludeSet]);
  const caseTopicStats=useMemo(()=>genLedgerTopicScopeStats(activeScopeGroups,caseExcludeSet,caseExcludeTopicSet),[activeScopeGroups,caseExcludeSet,caseExcludeTopicSet]);
  const caseFactOpts=useMemo(()=>({includeTier2,includeTier3,includeCalculation:types.calculation,includeEducation:types.education,includeBridge:caseIncludeBridge,excludeFactIds:caseExcludeSet.size?caseExcludeSet:null,excludeTopicKeys:caseExcludeTopicSet.size?caseExcludeTopicSet:null,allowContextAnchors}),[includeTier2,includeTier3,types.calculation,types.education,caseIncludeBridge,caseExcludeSet,caseExcludeTopicSet,allowContextAnchors]);
  const selectedFacts=useMemo(()=>activeCondition?(activeCondition.isMixed?selectCaseFactsMulti(activeCondition.conditions,{...caseFactOpts,allConditions:conditions}):selectCaseFacts(activeCondition,{...caseFactOpts,allConditions:conditions})):[],[activeCondition,conditions,caseFactOpts]);
  const freshSelectedCount=useMemo(()=>selectedFacts.filter(f=>!f.contextAnchor&&!allPriorUsedSet.has(String(f.id||'').toLowerCase())).length,[selectedFacts,allPriorUsedSet]);
  // v24.0 (INT-04): count non-anchor selected facts separately from freshSelectedCount so unchecking "Exclude prior" restores canRun even when all selected facts appeared in earlier cases.
  const eligibleSelectedCount=useMemo(()=>selectedFacts.filter(f=>!f.contextAnchor).length,[selectedFacts]);
  const anchorSelectedCount=useMemo(()=>selectedFacts.filter(f=>f.contextAnchor).length,[selectedFacts]);
  const reusedSelectedCount=selectedFacts.length-freshSelectedCount-anchorSelectedCount;
  // v15.8: the requested shape drives the sufficiency check, so the warning updates live as
  // stages/questions change rather than only describing the fact pool.
  const sufficiency=useMemo(()=>caseFactSufficiency(selectedFacts,stages*questionsPerStage,types),[selectedFacts,stages,questionsPerStage,types]);
  const toggleType=k=>setTypes(p=>({...p,[k]:!p[k]}));

  // v15.17: retain old artifacts, but abort old-source work and disable its current links.
  const generatorSlot=useRef(createOperationSlot()),currentSourceKB=useRef(K.knowledgeBase);
  currentSourceKB.current=K.knowledgeBase;
  const [artifactSource,setArtifactSource]=useState(null),[auditState,setAuditState]=useState('disabled');
  // v21.10 (Phase 4): also reset auditPhase and trip batchCancelRef when KB changes even between queued batch items.
  useEffect(()=>{const op=generatorSlot.current.active;if((op&&op.sourceKB!==K.knowledgeBase)||batchBusy){batchCancelRef.current=true;generatorSlot.current.cancel();setBusy(false);setBatchBusy(false);setBatchStatus(null);setAbortCtl(null);setLiveKB(0);setAuditPhase('');setAuditState(s=>s==='running'?'interrupted':s);}},[K.knowledgeBase]);
  useEffect(()=>()=>{batchCancelRef.current=true;generatorSlot.current.cancel();},[]);
  const run=useCallback(async()=>{return caseRunSingleWithEnv({batchOverrideRef,activeCondition,selectedFacts,sufficiency,cfg,log,generatorSlot,setActivePacketId,K,stages,questionsPerStage,runAudit,setArtifactSource,setAuditState,currentSourceKB,setBusy,setLogs,setCaseStudy,setIssues,setCoverage,setLiveKB,setAudit,setAuditPhase,setProvenance,setInvalidCaseRaw,setAbortCtl,difficulty,types,setCasePacket,casePacketRef,priorTitles:excludePriorCases?ledger.cases.titles:null,priorUsedFactIds:allPriorUsedSet,onRecordUsedFacts:recordCaseUsed,focusOutcomes:caseFocusOutcomes,focusContext:caseFocusContext});},[cfg,activeCondition,selectedFacts,sufficiency,difficulty,stages,questionsPerStage,types,K,runAudit,excludePriorCases,ledger.cases.titles,allPriorUsedSet,recordCaseUsed,caseFocusOutcomes,caseFocusContext]);

  // v15.6: audit verdicts joined back to their items for display.
  // NOTE: deriving the rows does NOT by itself keep them fresh — the verdict map is written
  // once during the audit, so a repair must explicitly restamp its entry as REPAIRED. An
  // earlier comment here claimed staleness was impossible; it was not, and that claim is
  // what masked the stale-verdict bug fixed in v15.8.
  // v17.1: include pending/unscored items and captured status, even before the first verdict.
  const auditRows=useMemo(()=>caseStudy?caseReviewRows(caseStudy,audit,auditState):[],[caseStudy,audit,auditState]);
  const auditUnresolved=auditState!=='complete'||auditRows.some(r=>['PENDING','UNSCORED','ERROR','REVIEW','REPAIRED'].includes(r.status));
  const auditTotals=useMemo(()=>caseComputeAuditTotals(auditRows),[auditRows]);

  // The audit-trail view carries the provenance stamp; the printable student view does not.
  // v21.10 (Phase 4): build Markdown strings lazily on Copy/Export/PDF click instead of recomputing full case/packet serializations on every SSE or audit tick.
  const exportNotice=useMemo(()=>artifactExportNotice({source:artifactSource,activeKB:K.knowledgeBase,requested:artifactSource?.requested,actual:(caseStudy?.stages||[]).reduce((n,s)=>n+(s.questions||[]).length,0),auditRequested:artifactSource?.auditRequested,auditState,rows:auditRows}),[artifactSource,K.knowledgeBase,caseStudy,auditState,auditRows]);
  const activeFactIndex=useMemo(()=>(artifactSource&&artifactSource.factIndex)||K.factIndex||null,[artifactSource,K.factIndex]);
  const buildCaseMd=()=>caseStudy?caseComposeSingleExportMd({caseStudy,exportNotice,issues,provenance,worksheetFactIds:true,includeProvenance:true,factIndex:activeFactIndex,factCategoryPlacement,diagnosticsPlacement,reviewAppendix:caseReviewAppendix(caseStudy,issues,auditRows)}):'';
  const buildCasePrintMd=()=>caseStudy?caseComposeSingleExportMd({caseStudy,exportNotice,issues,provenance:null,worksheetFactIds:false,includeProvenance:false,factIndex:activeFactIndex,factCategoryPlacement,diagnosticsPlacement,reviewAppendix:caseReviewAppendix(caseStudy,issues,auditRows)}):'';
  // v20.1: synchronize the active Case Packet entry with live generation, NEIA audit verdicts, and 1-round repairs.
  useEffect(()=>{
    if(!activePacketId||!caseStudy)return;
    setCasePacket(prev=>{
      const ix=prev.findIndex(x=>x.id===activePacketId);
      const cur=ix>=0?prev[ix]:null;
      const snap={id:activePacketId,caseId:cur?.caseId||'',...(cur?.waveIndex?{waveIndex:cur.waveIndex}:{}),caseStudy,issues,coverage,audit,auditState,provenance,artifactSource};
      if(ix<0)return[...prev,snap];
      if(cur.caseStudy===caseStudy&&cur.issues===issues&&cur.coverage===coverage&&cur.audit===audit&&cur.auditState===auditState&&cur.provenance===provenance&&cur.artifactSource===artifactSource)return prev;
      const next=prev.slice();next[ix]=snap;return next;
    });
  },[activePacketId,caseStudy,issues,coverage,audit,auditState,provenance,artifactSource]);
  const selectPacketEntry=useCallback(entry=>{
    if(!entry)return;
    setActivePacketId(entry.id);setCaseStudy(entry.caseStudy);setIssues(entry.issues||[]);
    setCoverage(entry.coverage||null);setAudit(entry.audit||null);setAuditState(entry.auditState||'disabled');
    setProvenance(entry.provenance||null);setArtifactSource(entry.artifactSource||null);setInvalidCaseRaw('');
  },[]);
  const removePacketEntry=useCallback(id=>{
    // v20.2: prune removed Case Packet entry's provenance from artifactRegistry.caseStudies.
    const removed=casePacketRef.current.find(x=>x.id===id);
    if(removed?.caseId)K.pruneArtifact?.('caseStudies',[removed.caseId]);
    const remaining=casePacketRef.current.filter(x=>x.id!==id);
    casePacketRef.current=remaining;
    setCasePacket(remaining);
    if(activePacketId===id){
      const next=remaining[remaining.length-1]||null;
      if(next)selectPacketEntry(next);
      else{setActivePacketId('');setCaseStudy(null);setIssues([]);setCoverage(null);setAudit(null);setAuditState('disabled');setProvenance(null);setArtifactSource(null);setInvalidCaseRaw('');}
    }
  },[activePacketId,selectPacketEntry,K]);
  const clearPacket=useCallback(()=>{
    K.pruneArtifact?.('caseStudies',null);
    casePacketRef.current=[];
    setCasePacket([]);setActivePacketId('');setCaseStudy(null);setIssues([]);setCoverage(null);
    setAudit(null);setAuditState('disabled');setProvenance(null);setArtifactSource(null);setInvalidCaseRaw('');
  },[K]);
  const isBatchMode=hasCustomCaseScope&&resolvedCaseConditions.length>1&&caseRunMode==='batch';
  const wavePlan=useMemo(()=>!isBatchMode&&activeCondition?caseEstimateWavePlan({condition:activeCondition,conditions,factOpts:{includeTier2,includeTier3,includeCalculation:types.calculation,includeEducation:types.education,includeBridge:caseIncludeBridge},includeTypes:types,stages,questionsPerStage,excludeFactIds:caseExcludeSet.size?caseExcludeSet:null,excludeTopicKeys:caseExcludeTopicSet.size?caseExcludeTopicSet:null,allowContextAnchors,requestedWaves:caseWaveCount,maxBatch:MAX_CASE_BATCH}):{waves:0,maxUsefulWaves:0,totalEligible:0,unusedBefore:0,freshCounts:[],exhausted:true},[isBatchMode,activeCondition,conditions,includeTier2,includeTier3,types,caseIncludeBridge,stages,questionsPerStage,caseExcludeSet,caseExcludeTopicSet,allowContextAnchors,caseWaveCount]);
  const isWaveBatch=!isBatchMode&&!!activeCondition&&caseWaveCount!=='1'&&!wavePlan.exhausted;
  const batchPlan=useMemo(()=>isBatchMode?caseBuildBatchTargets({conditions,resolvedConditions:resolvedCaseConditions,concepts:validCaseConcepts,mixConceptExemplars:caseMixExemplars,includeRelated:caseIncludeRelated,mixMode:caseMixMode,batchUnit:(validCaseConcepts.length>0&&caseMixExemplars)?caseBatchUnit:'conditions',factOpts:caseFactOpts,includeTypes:types,stages,questionsPerStage,maxBatch:MAX_CASE_BATCH}):{targets:[],skipped:[],overflowCount:0,totalEligible:0},[isBatchMode,conditions,resolvedCaseConditions,validCaseConcepts,caseMixExemplars,caseIncludeRelated,caseMixMode,caseBatchUnit,caseFactOpts,types,stages,questionsPerStage]);
  const freshnessPreview=useMemo(()=>isBatchMode?{totalSelected:batchPlan.targets.length,isBatch:true,batchCount:batchPlan.targets.length,batchFreshOnlyCount:batchPlan.targets.filter(t=>t.facts.every(f=>!f.contextAnchor&&!allPriorUsedSet.has(String(f.id||'').toLowerCase()))).length}:{totalSelected:selectedFacts.length,isBatch:false,freshCount:freshSelectedCount,anchorCount:anchorSelectedCount,reusedCount:reusedSelectedCount},[isBatchMode,batchPlan,allPriorUsedSet,selectedFacts.length,freshSelectedCount,anchorSelectedCount,reusedSelectedCount]);
  const unrecordedPacket=useMemo(()=>caseCollectUnrecordedPacketTopics(casePacket,K.knowledgeBase,caseExcludeSet,caseExcludeTopicSet),[casePacket,K.knowledgeBase,caseExcludeSet,caseExcludeTopicSet]);
  const unrecordedPacketInfo=useMemo(()=>unrecordedPacket.count>0?{count:unrecordedPacket.count,onMarkUsed:()=>recordCaseUsed({factIds:unrecordedPacket.factIds,topicIds:unrecordedPacket.topicIds,titles:unrecordedPacket.titles,caseDelta:unrecordedPacket.count})}:null,[unrecordedPacket,recordCaseUsed]);
  const runBatch=useCallback(()=>caseRunBatchWithEnv({cfg,batchPlan,initialPriorTitles:excludePriorCases?ledger.cases.titles:null,priorUsedFactIds:allPriorUsedSet,generatorSlot,batchBusy,K,batchCancelRef,setBatchBusy,setLogs,log,currentSourceKB,setBatchStatus,batchOverrideRef,run,caseStudyRef,casePacketRef,selectPacketEntry}),[cfg.apiKey,batchPlan,excludePriorCases,ledger.cases.titles,allPriorUsedSet,batchBusy,K.knowledgeBase,log,setLogs,run,selectPacketEntry]);
  const runWaves=useCallback(()=>caseRunBatchWithEnv({cfg,batchPlan:{targets:[],skipped:[],overflowCount:0},waveConfig:{condition:activeCondition,conditions,factOpts:{includeTier2,includeTier3,includeCalculation:types.calculation,includeEducation:types.education,includeBridge:caseIncludeBridge},includeTypes:types,stages,questionsPerStage,requestedWaves:caseWaveCount,maxBatch:MAX_CASE_BATCH,initialExcludeIds:caseExcludeSet,initialExcludeTopicKeys:caseExcludeTopicSet,initialPriorTitles:excludePriorCases?ledger.cases.titles:[],allowContextAnchors},generatorSlot,batchBusy,K,batchCancelRef,setBatchBusy,setLogs,log,currentSourceKB,setBatchStatus,batchOverrideRef,run,caseStudyRef,casePacketRef,selectPacketEntry}),[cfg.apiKey,activeCondition,conditions,includeTier2,includeTier3,types,caseIncludeBridge,stages,questionsPerStage,caseWaveCount,caseExcludeSet,caseExcludeTopicSet,excludePriorCases,ledger.cases.titles,allowContextAnchors,batchBusy,K.knowledgeBase,log,setLogs,run,selectPacketEntry]);
  const cancelCaseRun=useCallback(()=>{batchCancelRef.current=true;abortCtl?.abort();},[abortCtl]);
  const buildPacketMd=()=>casePacket.length?casePacketToMarkdown(casePacket,{activeKB:K.knowledgeBase,layout:packetLayout,worksheetFactIds:true,includeProvenance:true,factCategoryPlacement,diagnosticsPlacement}):'';
  const buildPacketPrintMd=()=>casePacket.length?casePacketToMarkdown(casePacket,{activeKB:K.knowledgeBase,layout:packetLayout,worksheetFactIds:false,includeProvenance:false,factCategoryPlacement,diagnosticsPlacement}):'';
  // v21.10 (Phase 4): memoize per-packet badge summaries so caseReviewRows is not recomputed for every packet item on each 150ms SSE streaming tick.
  const packetMeta=useMemo(()=>casePacket.map(p=>{
    const pErrs=(p.issues||[]).filter(x=>x.sev==='error').length;
    const pRows=caseReviewRows(p.caseStudy,p.audit,p.auditState||'disabled');
    const pFail=pRows.some(r=>r.status==='FAIL');
    const pWarn=(p.issues||[]).length>0||(p.auditState!=='complete'&&p.auditState!=='disabled')||pRows.some(r=>['PENDING','UNSCORED','ERROR','REVIEW','REPAIRED'].includes(r.status));
    const pStale=!!(p.artifactSource&&!artifactSourceCurrent(p.artifactSource,K.knowledgeBase));
    const pFr=p.coverage&&p.coverage.freshness;
    const frNote=pFr?(pFr.reusedCount?' · ↺'+pFr.reusedCount+' reused':pFr.anchorCount?' · +'+pFr.anchorCount+' anchor':''):'';
    const pFx=(p.artifactSource&&p.artifactSource.factIndex)||K.factIndex||null;
    const pDispCond=pFx&&typeof caseResolveUsedFactCategories==='function'?caseResolveUsedFactCategories(p.caseStudy,pFx).displayCondition:(p.caseStudy.condition||'');
    return{p,badge:pErrs||pFail?'⚠':pWarn?'⚑':'✓',badgeColor:pErrs||pFail?'var(--accent-red)':pWarn?'var(--accent-warm)':'var(--accent-green)',label:(p.waveIndex?'W'+p.waveIndex+' · ':'')+(pDispCond||p.caseStudy.title||'Case')+frNote+(pStale?' (earlier KB)':'')};
  }),[casePacket,K.knowledgeBase,K.factIndex]);
  const packetSubtitle=useMemo(()=>casePacket.map((p,i)=>(i+1)+'. '+(p.caseStudy?.condition||p.caseStudy?.title||'Case')).join(' · '),[casePacket]);
  const [syncState,setSyncState]=useState({busy:false,msg:'',err:''});
  const syncCaseToNclexPro=(u)=>nclexProRunUiSync(()=>u?nclexProConvertCasePacket(casePacket,K.knowledgeBase):nclexProConvertCaseStudy(caseStudy,K.knowledgeBase),cfg.nclexProPass,setSyncState,'case Q(s)',cfg.nclexProUrl);
  const thinBatchCount=useMemo(()=>batchPlan.targets.filter(t=>t.sufficiency.warnings.length>0).length,[batchPlan]);
  const estMcqPerCase=types.mcq?Math.max(1,Math.ceil(stages*questionsPerStage*0.5)):0;
  // Every checkbox can be unchecked, which would send the model an empty type list.
  const enabledTypeCount=Object.values(types).filter(Boolean).length;
  const isBusy=busy||batchBusy;
  const caseExhausted=!isBatchMode&&!!activeCondition&&caseExcludeSet.size>0&&freshSelectedCount===0&&caseScopeStats.total>0;
  const canRun=cfg.apiKey&&(isBatchMode?batchPlan.targets.length>0:(!!activeCondition&&eligibleSelectedCount>0&&!caseExhausted))&&enabledTypeCount>0&&!isBusy;
  const errCount=issues.filter(x=>x.sev==='error').length;

  // v17.0: condition scope, case shape, logs, validation, the item audit and the case itself
  // shared one column, so an unfolding case opened below every generation setting. Generation
  // settings now sit in the setup column, away from the study experience; validation, the
  // audit verdicts and the case own the results surface. Answer-reveal behaviour, grounding
  // and every validation tier are unchanged — no answer or rationale renders before its
  // existing disclosure is opened.
  return(
    <ArtifactSourceCtx.Provider value={artifactSource}><Workbench
    setupLabel="Case generation scope and shape"
    resultsLabel="Generated clinical case"
    setup={<>
      <Step n="01" title="Condition & fact scope" note={conditions.length?(isBatchMode?batchPlan.targets.length+' queued case(s)':isWaveBatch?(caseWaveCount==='auto'?'up to '+Math.max(1,wavePlan.maxUsefulWaves)+' wave(s)':caseWaveCount+' wave(s)')+' · '+caseScopeStats.remaining+' unused':activeCondition?(activeCondition.isMixed?activeCondition.conditions.length+' entries · ':'')+selectedFacts.length+' facts in scope':'no matching scope'):'no Knowledge Base'}>
        <div className="field-block" style={{marginBottom:10}}>
          <label htmlFor="case-condition">Condition {hasCustomCaseScope&&<span className="badge-opt">multi-scope active below</span>}</label>
          <select id="case-condition" value={conditionId} onChange={e=>{setConditionId(e.target.value);setCaseSelectedConcepts([]);setCaseExtraConditionIds([]);}} style={hasCustomCaseScope?{opacity:.72}:undefined}>
            {conditions.map(c=><option key={c.id} value={c.id}>{c.entryRole==='concept'?'◆ ':(!c.entityKind&&c.concept)?'↳ ':''}{c.name}{c.entityKind?' · '+c.entityKind:''} ({(c.facts||[]).length} facts){c.entryRole==='concept'?' [concept]':(!c.entityKind&&c.concept)?' ['+c.concept+']':''}</option>)}
          </select>
          {caseCatalog.concepts.length>0&&<div style={{marginTop:8}}>
            <div style={{display:'flex',gap:5,flexWrap:'wrap',alignItems:'center'}}>
              <span style={{fontSize:11,color:'var(--text-dim)'}}>Giddens Concepts (multi-select):</span>
              {caseCatalog.concepts.map(rec=>{
                const active=validCaseConcepts.some(x=>x.toLowerCase()===rec.name.toLowerCase());
                const cnt=rec.exemplarCount+rec.entityCount+(rec.hasOverview?1:0);
                return <button key={rec.key} type="button" className="btn-secondary" aria-pressed={active} style={{padding:'2px 8px',fontSize:11,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>toggleCaseConcept(rec.name)}>◆ {rec.name} ({cnt})</button>;
              })}
            </div>
            <div style={{display:'flex',gap:12,flexWrap:'wrap',marginTop:6}}>
              <label style={{display:'flex',alignItems:'center',gap:6,fontSize:11.5,color:'var(--text)',cursor:'pointer'}}>
                <input id="case-mix-exemplars" type="checkbox" checked={caseMixExemplars} onChange={e=>setCaseMixExemplars(e.target.checked)} style={{accentColor:'var(--accent)'}}/>
                <span>Mix conditions / exemplars under selected concept(s)</span>
              </label>
              {caseCatalog.hasRelated&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:11.5,color:'var(--text-dim)',cursor:'pointer'}}>
                <input id="case-include-related" type="checkbox" checked={caseIncludeRelated} onChange={e=>setCaseIncludeRelated(e.target.checked)} style={{accentColor:'var(--accent)'}}/>
                <span>Include interrelated-concept links</span>
              </label>}
            </div>
          </div>}
          {conditions.length>0&&<div style={{marginTop:8}}>
            <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
              <button type="button" className="btn-secondary" aria-expanded={showCaseMixer} style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>setShowCaseMixer(v=>!v)}>
                {showCaseMixer?'▾':'▸'} Mix specific conditions ({validCaseCondIds.length?validCaseCondIds.length+' checked':'single dropdown'})
              </button>
              {hasCustomCaseScope&&<button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={resetCaseScope}>Reset to single condition</button>}
            </div>
            {showCaseMixer&&<CaseScopeMixerDropdown caseCatalog={caseCatalog} caseFilterText={caseFilterText} setCaseFilterText={setCaseFilterText} validCaseCondIds={validCaseCondIds} singleCondition={singleCondition} toggleCaseCondId={toggleCaseCondId} setCaseExtraConditionIds={setCaseExtraConditionIds}/>}
          </div>}
          {hasCustomCaseScope&&!activeCondition&&<div className="tip-banner" style={{marginTop:8,marginBottom:0,fontSize:11.5,lineHeight:1.45,color:'var(--accent-warm)'}}>
            ⚠ No standalone Concept Overview entry exists for the selected concept(s) with exemplar mixing turned off. Enable <b>Mix conditions / exemplars</b> above or check specific conditions below.
          </div>}
          {activeCondition&&activeCondition.isMixed&&<div style={{marginTop:8,padding:8,borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)'}}>
            <div style={{fontSize:11,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',marginBottom:5}}>Multi-Entry Run Mode ({activeCondition.conditions.length} entries)</div>
            <div role="group" aria-label="Multi-entry run mode" style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:7}}>
              {[['mixed','Combine into mixed case(s)','Builds integrated mixed case(s) across the selected entries — choose 1 case or multiple non-overlapping waves below'],['batch','Batch Queue: separate cases','Generates standalone cases sequentially and collects them into one printable packet']].map(([m,lbl,hint])=>{
                const active=caseRunMode===m;
                return <button key={m} type="button" className="btn-secondary" aria-pressed={active} title={hint} style={{padding:'3px 9px',fontSize:11.5,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>setCaseRunMode(m)}>{lbl}</button>;
              })}
            </div>
            {caseRunMode==='batch'&&validCaseConcepts.length>0&&caseMixExemplars&&<div style={{marginBottom:7}}>
              <div style={{fontSize:10.5,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',marginBottom:4}}>Batch Queue Grouping</div>
              <div role="group" aria-label="Batch queue grouping" style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                {[['conditions','1 standalone case per entry','Queues a separate case for each resolved condition/entry'],['concepts','1 mixed case per concept','Queues one mixed case for each selected Giddens Concept']].map(([u,lbl,hint])=>{
                  const active=caseBatchUnit===u;
                  return <button key={u} type="button" className="btn-secondary" aria-pressed={active} title={hint} style={{padding:'3px 9px',fontSize:11.5,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>setCaseBatchUnit(u)}>{lbl}</button>;
                })}
              </div>
            </div>}
            {(caseRunMode==='mixed'||(caseRunMode==='batch'&&validCaseConcepts.length>0&&caseMixExemplars&&caseBatchUnit==='concepts'))&&<>
              <div style={{fontSize:11,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',marginBottom:5}}>Multi-Entry Case Framing</div>
              <div role="group" aria-label="Case mix framing" style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                {[['comorbid','Comorbid / Evolving Trajectory','Integrates or progresses across selected conditions/concepts'],['differential','Differential / Twin Tie-Breaker','Stage 1–2 overlapping cues → Stage 3–4 definitive care'],['cascade','Interrelated Concept Cascade','Stage 1 primary concept disruption → Stage 2 interrelated concept complication → Stage 3+ Pharm/Hold & trajectory shift']].map(([m,lbl,hint])=>{
                  const active=caseMixMode===m;
                  return <button key={m} type="button" className="btn-secondary" aria-pressed={active} title={hint} style={{padding:'3px 9px',fontSize:11.5,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>{setCaseMixMode(m);if(m==='cascade'&&caseCatalog.hasRelated&&validCaseConcepts.length>0)setCaseIncludeRelated(true);}}>{lbl}</button>;
                })}
              </div>
            </>}
            {caseRunMode==='mixed'?<CaseWaveControl variant="mixed" caseWaveCount={caseWaveCount} setCaseWaveCount={setCaseWaveCount} wavePlan={wavePlan} activeCondition={activeCondition} isWaveBatch={isWaveBatch} freshSelectedCount={freshSelectedCount} anchorSelectedCount={anchorSelectedCount}/>:<div style={{fontSize:11.5,color:'var(--text-dim)',marginTop:5,lineHeight:1.5}}>
              <div>Queue ready: <b style={{color:'var(--text)'}}>{batchPlan.targets.length}</b> separate {batchPlan.targets.length===1?'case':'cases'}{batchPlan.overflowCount>0?<span style={{color:'var(--accent-warm)'}}> (capped at {MAX_CASE_BATCH}/run · {batchPlan.overflowCount} extra omitted — run again to continue)</span>:null}{batchPlan.skipped.length>0?<span style={{color:'var(--accent-warm)'}}> · {batchPlan.skipped.length} skipped</span>:null}.</div>
              <div style={{fontFamily:'var(--font-mono)',fontSize:11,marginTop:2}}>Est. API load: {batchPlan.targets.length} generation call(s){runAudit&&estMcqPerCase>0?' + up to ~'+(batchPlan.targets.length*estMcqPerCase)+' MCQ audit calls':' (item audit off)'}</div>
            </div>}
          </div>}
          {activeCondition&&!activeCondition.isMixed&&(caseScopeStats.total>47||caseWaveCount!=='1')&&<CaseWaveControl variant="single" caseWaveCount={caseWaveCount} setCaseWaveCount={setCaseWaveCount} wavePlan={wavePlan} activeCondition={activeCondition} isWaveBatch={isWaveBatch} freshSelectedCount={freshSelectedCount} anchorSelectedCount={anchorSelectedCount}/>}
        </div>
        <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',marginBottom:8}}>
          <span style={{fontSize:12,color:'var(--text-dim)',marginRight:3}}>Fact tiers:</span>
          <span className="tier-btn t1 active" style={{cursor:'default'}}><b>Tier 1</b> always</span>
          <button type="button" className={'tier-btn t2'+(includeTier2?' active':'')} aria-pressed={includeTier2} onClick={()=>setIncludeTier2(v=>!v)}><b>Tier 2</b> context</button>
          <button type="button" className={'tier-btn t3'+(includeTier3?' active':'')} aria-pressed={includeTier3} onClick={()=>setIncludeTier3(v=>!v)}><b>Tier 3</b> background</button>{/* v18.1: the label said "distractors", but distractors come from any tier (see the help text below) */}
        </div>
        {caseHasBridge&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:8}}><input id="case-include-bridge" type="checkbox" checked={caseIncludeBridge} onChange={e=>setCaseIncludeBridge(e.target.checked)} style={{accentColor:'var(--accent)'}}/><span>Include NP Bridge facts <span className="badge-opt">off = RN Core only</span></span></label>}
        {conditions.length>0&&<NclexProWeakTagBridge idPrefix="case" mode="cases" kb={K.knowledgeBase} passphrase={cfg.nclexProPass} vaultUrl={cfg.nclexProUrl} unlockedCount={rxUnlockedCaseIds.length} setters={{setConditionId,setCaseExtraConditionIds,setCaseSelectedConcepts,setCaseMixMode,setCaseRunMode,setIncludeTier2,setTypes,setRxUnlockedCaseIds,setCaseFocusOutcomes,setCaseFocusContext}}/>}
        {conditions.length>0&&<GenLedgerControl idPrefix="case" primaryKind="cases" ledger={ledger} scopeStats={caseScopeStats} topicStats={caseTopicStats} unrecordedPacketInfo={unrecordedPacketInfo} excludeOwn={excludePriorCases} setExcludeOwn={setExcludePriorCases} excludeOther={excludeNclexFacts} setExcludeOther={setExcludeNclexFacts} allowContextAnchors={allowContextAnchors} setAllowContextAnchors={setAllowContextAnchors} freshnessPreview={freshnessPreview} onReset={resetCaseHistory} disabled={isBusy} resetHint="Separate from Clear packet — clearing the packet tray keeps used-topic & fact history so your next run continues from untouched topics."/>}
        {caseExhausted&&<div className="tip-banner" style={{marginTop:8,marginBottom:0,fontSize:12,lineHeight:1.45,color:'var(--accent-warm)'}}>⚠ All {caseScopeStats.total} fact(s) in this scope have already been used in prior cases. Click <b>Reset Case history</b>, uncheck exclusion, include Tier 2/3, or widen your scope.</div>}
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:8,lineHeight:1.5}}>Tier 1 facts drive the critical decisions. Tier 2 adds realistic context; Tier 3 adds lower-priority background detail. Distractors are built from contextually plausible near-misses at any tier, not from Tier 3. {isBatchMode?<>Queued cases select facts per entry independently.</>:<> <b style={{color:'var(--text)'}}>{freshSelectedCount}</b> fresh fact(s){anchorSelectedCount?<> + <b style={{color:'var(--text)'}}>{anchorSelectedCount}</b> background context anchor(s)</>:null} selected for {isWaveBatch?'Wave 1':'this case'}.</>}</div>
        {!isBatchMode&&sufficiency.warnings.length>0&&<div className="tip-banner" style={{marginTop:10,marginBottom:0,fontSize:12,lineHeight:1.5}}>⚠ {sufficiency.warnings.join(' · ')} The generator will not invent to fill these gaps.</div>}
        {isBatchMode&&thinBatchCount>0&&<div className="tip-banner" style={{marginTop:10,marginBottom:0,fontSize:12,lineHeight:1.5}}>⚠ {thinBatchCount} of {batchPlan.targets.length} queued case(s) have thin fact pools for {stages*questionsPerStage} questions. Include Tier 2/3 or fewer questions/stage if needed; the generator will not invent to fill gaps.</div>}
        <CaseRunAuditToggle runAudit={runAudit} setRunAudit={setRunAudit}/>
      </Step>
      <Step n="02" title="Case shape" note={stages+' stages × '+questionsPerStage+' questions'}>
        <div className="form-grid form-grid-three" style={{marginBottom:12}}>
          <div className="field-block" style={{margin:0}}><label htmlFor="case-difficulty">Difficulty</label>
            <select id="case-difficulty" value={difficulty} onChange={e=>setDifficulty(e.target.value)}>
              <option value="foundational">Foundational</option>
              <option value="exam">Exam-level</option>
              <option value="advanced">Advanced</option>
            </select></div>
          <div className="field-block" style={{margin:0}}><label htmlFor="case-stages">Stages</label>
            <select id="case-stages" value={stages} onChange={e=>setStages(parseInt(e.target.value))}>
              <option value={3}>3</option><option value={4}>4</option><option value={5}>5</option>
            </select></div>
          <div className="field-block" style={{margin:0}}><label htmlFor="case-questions-per-stage">Questions / stage</label>
            <select id="case-questions-per-stage" value={questionsPerStage} onChange={e=>setQuestionsPerStage(parseInt(e.target.value))}>
              <option value={2}>2</option><option value={3}>3</option><option value={4}>4</option>
            </select></div>
        </div>
        <CaseQuestionTypesGrid types={types} toggleType={toggleType} setTypes={setTypes}/>
      </Step>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={!canRun} onClick={isBatchMode?runBatch:isWaveBatch?runWaves:run}>
        {isBusy?(batchStatus?'⟳ Case '+(batchStatus.done+1)+'/'+batchStatus.total+'...':'⟳ Generating case...'):!cfg.apiKey?'Enter API Key':!enabledTypeCount?'Select at least one question type':caseExhausted?'No Unused Facts Left':isBatchMode?('▶ Generate '+batchPlan.targets.length+' Case '+(batchPlan.targets.length===1?'Study':'Studies')):isWaveBatch?('▶ Generate '+(caseWaveCount==='auto'?('up to '+Math.max(1,wavePlan.maxUsefulWaves)+' '):caseWaveCount+' ')+(activeCondition&&activeCondition.isMixed?'Combined ':'')+'Case Waves'):'▶ Generate Case Study'}
        </button>
        {isBusy&&<button className="btn-danger" onClick={cancelCaseRun}>Cancel</button>}
      </div>
      {batchStatus&&<div style={{marginTop:8}}><RunStatus label="Case study batch" value={batchStatus.done} max={batchStatus.total} caption={batchStatus.done+'/'+batchStatus.total} detail={'Case '+Math.min(batchStatus.total,batchStatus.done+1)+': '+batchStatus.currentName}/></div>}
      {!enabledTypeCount&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6}}>Select at least one question type above.</div>}
      {busy&&liveKB>0&&<div style={{fontSize:12,color:'var(--accent-cyan)',fontFamily:'var(--font-mono)',marginTop:6}}>▼ receiving {liveKB} KB</div>}
      {busy&&auditPhase&&<div style={{fontSize:12,color:'var(--accent-warm)',fontFamily:'var(--font-mono)',marginTop:6}}>⚖ {auditPhase==='repair'?'repairing failed items':auditPhase.startsWith('audit ')?'item-quality audit '+auditPhase.slice(6):'item-quality audit'}</div>}
    </>}
  >
    {artifactSource&&!artifactSourceCurrent(artifactSource,K.knowledgeBase)&&<div className="error-banner">Earlier Knowledge Base: this output and its coverage belong to the original source. Current fact links are disabled.</div>}
    {invalidCaseRaw&&<div className="error-banner"><div><strong>Invalid case response</strong><ul>{issues.map((x,i)=><li key={i}>{x.msg}</li>)}</ul><button className="btn-secondary" onClick={()=>downloadBlob(new Blob(['VALIDATION FAILED\n'+invalidCaseRaw],{type:'text/plain'}),'LATTE-Case-Study-invalid.txt')/* v17.15 (review M7): exportAsTxt stripped Markdown and broke the raw JSON */}>Export invalid response</button><pre style={{whiteSpace:'pre-wrap',maxHeight:400,overflow:'auto'}}>{invalidCaseRaw}</pre></div></div>}
    {!conditions.length&&!caseStudy&&<div className="tip-banner" style={{color:'var(--accent-warm)'}}>No Knowledge Base loaded. Open <strong>Knowledge&nbsp;Base</strong> and build it from your source files first — the case generator reads facts, never PDFs.</div>}
    <div className="note-info">Reuses the NCLEX Generator's item-quality rules (distractor plausibility, per-option rationales, anchor grounding, completeness) plus a strict source-boundary policy so the model cannot invent labs, doses, comorbidities, or diagnoses.</div>
    {casePacket.length>0&&<div style={{marginTop:12,padding:'10px 12px',borderRadius:8,border:'1px solid var(--border)',background:'var(--bg-card-alt)'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:8,marginBottom:8}}>
        <div style={{fontSize:12,fontWeight:600,color:'var(--text-bright)'}}>
          📚 Case Packet ({casePacket.length} {casePacket.length===1?'case saved — generate more to print a booklet':'cases in packet'})
        </div>
        <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
          {casePacket.length>1&&<>
            <div role="group" aria-label="Packet print order" style={{display:'inline-flex',gap:4}}>
              {[['booklet','Booklet (Worksheets → Keys)','All student worksheets first, followed by all answer keys at the back'],['paired','Paired (Case → Key)','Each case worksheet immediately followed by its answer key']].map(([ly,lbl,hint])=>{
                const active=packetLayout===ly;
                return <button key={ly} type="button" className="btn-secondary" aria-pressed={active} title={hint} style={{padding:'2px 8px',fontSize:11,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}} onClick={()=>setPacketLayout(ly)}>{lbl}</button>;
              })}
            </div>
            <button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>exportAsPdf(buildPacketPrintMd(),'Clinical Case Study Packet ('+casePacket.length+' Cases)',packetSubtitle)}>🖨 Packet PDF ({casePacket.length})</button>
            <button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>exportAsMd(buildPacketMd(),'LATTE-Case-Packet-'+casePacket.length+'-Cases.md')}>⬇ Packet .md</button>
            <button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>downloadBlob(new Blob([casePacketJsonExport(casePacket,K.knowledgeBase)],{type:'application/json'}),'LATTE-Case-Packet-'+casePacket.length+'-Cases.json')}>⬇ Packet .json</button>
            <button type="button" className="btn-secondary" style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>nclexProDownloadJson(nclexProConvertCasePacket(casePacket,K.knowledgeBase),'NCLEX-Pro-Sync-Case-Packet.json')}>⬇ Packet NCLEX Pro .json</button>
            <button type="button" className="btn-secondary" disabled={syncState.busy} style={{padding:'3px 9px',fontSize:11.5}} onClick={()=>syncCaseToNclexPro(true)}>{syncState.busy?'⟳ Syncing…':'☁ Sync Packet ('+casePacket.length+')'}</button>
          </>}
          <button type="button" className="btn-secondary" disabled={isBusy} style={{padding:'3px 9px',fontSize:11.5}} onClick={clearPacket}>Clear packet</button>
        </div>
      </div>
      {(casePacket.length>0||caseStudy)&&<CaseExportLayoutBar factCategoryPlacement={factCategoryPlacement} setFactCategoryPlacement={setFactCategoryPlacement} diagnosticsPlacement={diagnosticsPlacement} setDiagnosticsPlacement={setDiagnosticsPlacement}/>}
      <div role="group" aria-label="Session case packet" style={{display:'flex',gap:6,flexWrap:'wrap'}}>
        {packetMeta.map(({p,badge,badgeColor,label},idx)=>{
          const active=activePacketId===p.id;
          return <div key={p.id} style={{display:'inline-flex',alignItems:'center'}}>
            <button type="button" className="btn-secondary" aria-pressed={active} disabled={isBusy} onClick={()=>selectPacketEntry(p)} style={{padding:'3px 8px',fontSize:11.5,borderTopRightRadius:0,borderBottomRightRadius:0,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined,background:active?'rgba(99,179,237,.12)':undefined}}>
              <span style={{color:badgeColor,marginRight:4}}>{badge}</span>{idx+1}. {label}
            </button>
            <button type="button" className="btn-secondary" aria-label={'Remove case '+(idx+1)+' from packet'} disabled={isBusy} onClick={()=>removePacketEntry(p.id)} style={{padding:'3px 6px',fontSize:11,borderLeft:0,borderTopLeftRadius:0,borderBottomLeftRadius:0,color:'var(--text-dim)'}}>✕</button>
          </div>;
        })}
      </div>
    </div>}
    {logs.length>0&&<Disclose summary="Generation log" open={logs.some(l=>l.t==='err')} note={logs.length+' line(s)'+(logs.filter(l=>l.t==='err').length?' · '+logs.filter(l=>l.t==='err').length+' error(s)':'')}>
      <div className="log-stream">
        {logs.map((l,i)=><div key={i} style={{color:l.t==='err'?'var(--accent-red)':l.t==='ok'?'var(--accent-green)':l.t==='warn'?'var(--accent-warm)':'var(--text-dim)'}}>{l.msg}</div>)}
      </div>
    </Disclose>}
      {caseStudy&&<CaseValidationBanner errCount={errCount} issues={issues} coverage={coverage}/>}
      {/* v15.6: item-quality audit panel. Reports per-item verdicts only — deliberately no
          total score, percentage, or quality band, because those bands were set a priori and
          have never had criterion-validity testing. */}
      {auditRows.length>0&&<div style={{marginTop:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(auditTotals.fail?'var(--error-border)':auditUnresolved?'var(--warning-border)':'var(--success-border)'),background:auditTotals.fail?'var(--error-bg)':auditUnresolved?'var(--warning-bg)':'var(--success-bg)'}}>
        <span style={{fontSize:12,fontWeight:600,color:auditTotals.fail?'var(--accent-red)':auditUnresolved?'var(--accent-warm)':'var(--accent-green)'}}>
          {/* v18.0 (review L37): a skipped audit (unscored items) showed ✓ while the panel colour and exports said incomplete; the glyph now follows auditUnresolved. */}
          {auditTotals.fail?'⚠':auditUnresolved?'⚑':'✓'} Item quality: {auditTotals.pass} pass · {auditTotals.fail} fail · {auditTotals.review} review
          {auditTotals.repaired>0&&<span style={{color:'var(--accent-warm)',fontWeight:400}}> · {auditTotals.repaired} repaired</span>}
          {auditTotals.na>0&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · {auditTotals.na} N/A</span>}
          {auditTotals.error>0&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · {auditTotals.error} not scored</span>}
        </span>
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:5,lineHeight:1.5}}>{caseAuditProgress(caseStudy,auditRows,auditState,auditPhase)} Reviews use 11 stop criteria adapted from the NEIA scoring tool (Simms, Hensel &amp; Kumar 2026), seeing only what the student sees. <b>N/A means the rubric does not apply</b> to that format — it is not a pass. No total score is computed: the published quality bands have never been criterion-validated.</div>
        <div style={{marginTop:8,maxHeight:190,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}}>
          {auditRows.map(r=>{
            const c=r.status==='FAIL'?'var(--accent-red)':r.status==='REVIEW'||r.status==='REPAIRED'?'var(--accent-warm)':r.status==='PASS'?'var(--accent-green)':'var(--text-dim)';
            const mark=r.status==='FAIL'?'✕':r.status==='REPAIRED'?'⟳':r.status==='REVIEW'?'?':r.status==='PASS'?'✓':'–';
            return(<div key={r.key} style={{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6}}>
              <span style={{color:c}}>{mark} {r.label} — {r.status}{r.criterion?': '+r.criterion:''}{r.detail&&r.status!=='PASS'?': '+r.detail:''}{r.repairAttempt?' · Repair attempt: '+r.repairAttempt:''}</span>
              {(r.warns||[]).map((w,i)=><div key={i} style={{color:'var(--text-dim)',paddingLeft:14}}>⚠ {w.criterion}: {w.detail}</div>)}
            </div>);
          })}
        </div>
        {auditTotals.accuracyFails>0&&<div style={{fontSize:12,color:'var(--accent-red)',marginTop:8,lineHeight:1.5,paddingTop:8,borderTop:'1px solid var(--border)'}}>{auditTotals.accuracyFails} item(s) failed on <b>answer accuracy</b> and were deliberately <b>not</b> auto-repaired. This is the only criterion where the reviewer overrules a keyed answer with no reference standard, and an automated rewrite could replace a correct answer with a wrong one. Check these by hand against your source.</div>}
      </div>}
    {caseStudy&&<>
      <ResultsHead title={caseStudy.title||'Case Study'} count={caseStudy.condition}>
            <button className="btn-secondary" aria-pressed={view==='case'} onClick={()=>setView('case')} style={view==='case'?{borderColor:'var(--accent)',color:'var(--accent)'}:{}}>🩺 Case</button>
            <button className="btn-secondary" aria-pressed={view==='json'} onClick={()=>setView('json')} style={view==='json'?{borderColor:'var(--accent)',color:'var(--accent)'}:{}}>{'{ }'} JSON</button>
            <button className="btn-secondary" onClick={()=>copyText(view==='json'?artifactJsonExport(caseStudy,exportNotice,issues,auditRows):buildCaseMd())}>📋 Copy</button>
            <button className="btn-secondary" onClick={()=>exportAsMd(buildCaseMd(),'LATTE-Case-Study.md')}>⬇ .md</button>
            <button className="btn-secondary" onClick={()=>downloadBlob(new Blob([artifactJsonExport(caseStudy,exportNotice,issues,auditRows)],{type:'application/json'}),'LATTE-Case-Study.json')}>⬇ .json</button>
            <button className="btn-secondary" onClick={()=>exportAsPdf(buildCasePrintMd(),caseStudy.title||'Case Study',caseStudy.condition||'')}>🖨 PDF</button>
            <button className="btn-secondary" disabled={syncState.busy} onClick={()=>syncCaseToNclexPro(false)}>{syncState.busy?'⟳ Syncing…':'☁ Sync to NCLEX Pro'}</button>
            <button className="btn-secondary" onClick={()=>nclexProDownloadJson(nclexProConvertCaseStudy(caseStudy,K.knowledgeBase),'NCLEX-Pro-Sync-Case.json')}>⬇ NCLEX Pro .json</button>
      </ResultsHead>
      {!casePacket.length&&<CaseExportLayoutBar factCategoryPlacement={factCategoryPlacement} setFactCategoryPlacement={setFactCategoryPlacement} diagnosticsPlacement={diagnosticsPlacement} setDiagnosticsPlacement={setDiagnosticsPlacement}/>}
      <NclexProSyncBanner state={syncState}/>
      <div className="output-container">
        <div className="output-body">
          {/* v21.10 (Phase 4): hide CaseRenderer with display:none when viewing JSON instead of unmounting it so interactive Bowtie/Matrix/Cloze/Trend student picks survive Case <-> JSON toggles. */}
          {view==='json'&&<pre style={{whiteSpace:'pre-wrap',fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.55,color:'var(--text)',margin:0}}>{JSON.stringify(caseStudy,null,2)}</pre>}
          <div style={{display:view==='case'?'block':'none'}}><CaseRenderer key={activePacketId||'single'} caseStudy={caseStudy}/></div>
          {view==='case'&&factCategoryPlacement!=='off'&&<CaseUsedCategoriesCard caseStudy={caseStudy} factIndex={activeFactIndex} FactTagComp={FactTag}/>}
        </div>
      </div>
    </>}
    {!caseStudy&&!isBusy&&conditions.length>0&&<EmptyState mark="✚" title="No case generated yet" note="An unfolding case presents a patient one stage at a time. Every clinical value, answer and rationale is checked against real fact IDs in code before the case renders." steps={['Pick a condition, Giddens Concept, or batch queue of conditions and which fact tiers the case may use.','Choose how many stages and questions per stage you want.','Generate — answers stay hidden until revealed, and completed cases collect in your Case Packet to print together.']}/>}
    </Workbench></ArtifactSourceCtx.Provider>
  );
}

// Renders a validated case with clickable fact tags on every datum and rationale, so each
// clinical claim traces back through the Fact Inspector to its original source.
function CaseRenderer({caseStudy:cs}){
  const _crArt=typeof ArtifactSourceCtx!=='undefined'?useContext(ArtifactSourceCtx):null,_crKd=typeof useKnowledgeData==='function'?useKnowledgeData():null,factIndex=(_crArt&&_crArt.factIndex)||(_crKd&&_crKd.factIndex)||null;
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  // v21.7: interactive student selection state for Bowtie, Matrix, Cloze, and Trend items; resets per case via key={activePacketId||'single'}.
  const [showKey,setShowKey]=useState({}),[picks,setPicks]=useState({});
  // v21.10 (Phase 1): scope Bowtie picks per column (2/1/2 caps) so picking a Condition never wipes Actions/Parameters and toggling off works in any order.
  const toggleBowtiePick=(qk,colLabels,val,max)=>setPicks(prev=>{const cur=Array.isArray(prev[qk])?prev[qk]:[],cs=new Set(colLabels),cc=cur.filter(x=>cs.has(x)),rest=cur.filter(x=>!cs.has(x));const next=cc.includes(val)?cc.filter(x=>x!==val):max===1?[val]:cc.length>=max?[...cc.slice(1),val]:[...cc,val];return{...prev,[qk]:[...rest,...next]};});
  const setClozePick=(qk,bid,val)=>setPicks(prev=>({...prev,[qk]:{...(prev[qk]||{}),[bid]:val}}));
  const setMatrixPick=(qk,rid,cid,multi)=>setPicks(prev=>{const cur=[...(prev[qk]||[])],tok=rid+':'+cid;return{...prev,[qk]:multi?(cur.includes(tok)?cur.filter(x=>x!==tok):[...cur,tok]):[...cur.filter(x=>!x.startsWith(rid+':')),...(cur.includes(tok)?[]:[tok])]};});
  const p=cs.patient||{};
  // v24.0: memoize caseResolveUsedFactCategories so interactive Bowtie/Matrix/Cloze picks do not rescan every stage on each click (guards minimal test ReactStubs without useMemo).
  const _resolveDispCond=()=>factIndex&&typeof caseResolveUsedFactCategories==='function'?caseResolveUsedFactCategories(cs,factIndex).displayCondition:(cs.condition||'');
  const dispCond=typeof React.useMemo==='function'?React.useMemo(_resolveDispCond,[cs,factIndex]):_resolveDispCond();
  return <div style={{fontSize:14,lineHeight:1.6}}>
    <div style={{fontSize:14,color:'var(--text-dim)',marginBottom:4}}>{dispCond} · {cs.difficulty}{(p.age||p.sex)?' · '+[p.age&&p.age+' y/o',p.sex].filter(Boolean).join(' '):''}</div>
    {p.background&&<div style={{fontSize:14,color:'var(--text-dim)',marginBottom:14,fontStyle:'italic'}}>{p.background}</div>}
    {(cs.stages||[]).map((stage,si)=><div key={si} style={{marginBottom:22,paddingBottom:18,borderBottom:si<(cs.stages.length-1)?'1px solid var(--border)':'none'}}>
      <h3 style={{fontSize:14,color:'var(--accent)',marginBottom:6}}>Stage {stage.stageNumber} — {stage.title}</h3>
      {stage.narrative&&<div style={{marginBottom:10}}>{stage.narrative}</div>}
      {(stage.data||[]).length>0&&<div style={{background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:8,padding:'10px 12px',marginBottom:12}}>
        <div style={{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:1,color:'var(--text-dim)',marginBottom:6}}>Clinical data</div>
        {stage.data.map((d,i)=><div key={i} style={{fontSize:14,marginBottom:4,display:'flex',flexWrap:'wrap',gap:6,alignItems:'baseline'}}>
          {/* v17.1: keep assumed calculation weights visibly qualified, including failed cases. */}
          <span><b style={{color:'var(--text-bright)'}}>{d.label}:</b> {d.value}{d.supportType==='neutral-framing'&&/^(?:body\s+)?weight$/i.test(String(d.label||'').trim())?' (assumed for calculation; subject to validation)':''}</span>
          {(d.factIds||[]).map(id=><FactTag key={id} factId={id}/>)}
          {d.supportType&&d.supportType!=='direct'&&d.supportType!=='neutral-framing'&&<span style={{fontSize:12,color:'var(--text-dim)',fontStyle:'italic'}}>({d.supportType})</span>}
        </div>)}
      </div>}
      {(stage.questions||[]).map((q,qi)=>{
        const qk=stage.stageNumber+'-'+qi,kOpen=showKey[qk],keySet=new Set((q.correctAnswers||[]).map(String)),opts=q.options||[],sel=picks[qk];
        return <div key={qi} style={{marginBottom:12,border:'1px solid var(--border)',borderRadius:8,overflow:'hidden'}}>
          <div style={{padding:'10px 12px'}}>
            {q.type==='Cloze'?<div style={{fontSize:14,marginBottom:8,lineHeight:1.85}}>
              <span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--accent)',marginRight:6}}>{q.type}</span>
              {String(q.stem||'').split(/(\{\{D\d+\}\})/g).map((seg, idx)=>{
                const m=seg.match(/^\{\{(D\d+)\}\}$/);
                if(!m)return <React.Fragment key={idx}>{seg}</React.Fragment>;
                const bid=m[1],bOpts=opts.filter(o=>o.group===bid),picked=String((sel&&sel[bid])??''),keyed=String((bOpts.find(o=>keySet.has(String(o.label)))||{}).label??''),isRight=keyed!==''&&picked===keyed;
                const border=kOpen?(isRight?'var(--accent-green)':picked?'var(--accent-red)':'var(--accent)'):'var(--border)';
                return <select key={idx} aria-label={'Blank '+bid} value={picked} onChange={e=>setClozePick(qk,bid,e.target.value)} style={{display:'inline-block',width:'auto',minWidth:150,margin:'2px 4px',padding:'3px 8px',fontSize:13,borderColor:border,color:kOpen&&isRight?'var(--accent-green)':undefined}}>
                  <option value="">— {bid} —</option>
                  {bOpts.map(o=><option key={o.label} value={o.label}>{o.label}. {o.text}{kOpen&&keySet.has(String(o.label))?' ✓':''}</option>)}
                </select>;
              })}
            </div>:<div style={{fontSize:14,marginBottom:8}}><span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--accent)',marginRight:6}}>{q.type}</span>{q.stem}</div>}
            {q.type==='Trend'&&q.trendTable&&<div style={{overflowX:'auto',marginBottom:10,border:'1px solid var(--border)',borderRadius:6,background:'var(--bg-input)'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
                <thead><tr><th style={{textAlign:'left',padding:'6px 8px',borderBottom:'1px solid var(--border)',color:'var(--text-dim)'}}>Parameter</th>{(q.trendTable.timepoints||[]).map((tp,ti)=><th key={ti} style={{textAlign:'left',padding:'6px 8px',borderBottom:'1px solid var(--border)',color:'var(--accent)',fontFamily:'var(--font-mono)',fontSize:12}}>{tp}</th>)}</tr></thead>
                <tbody>{(q.trendTable.rows||[]).map((tr,ri)=><tr key={ri} style={{borderBottom:ri<(q.trendTable.rows.length-1)?'1px solid var(--border)':'none'}}>
                  <td style={{padding:'6px 8px',fontWeight:600,color:'var(--text-bright)'}}>{tr.label} {(tr.factIds||[]).map(id=><FactTag key={id} factId={id}/>)}</td>
                  {(q.trendTable.timepoints||[]).map((_,ti)=><td key={ti} style={{padding:'6px 8px',fontFamily:'var(--font-mono)',fontSize:12.5}}>{(tr.values||[])[ti]||'—'}</td>)}
                </tr>)}</tbody>
              </table>
            </div>}
            {q.type==='Bowtie'?<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(185px,1fr))',gap:8,marginBottom:4}}>
              {[['actions','Actions to Take (pick 2)',2],['condition','Potential Condition (pick 1)',1],['parameters','Parameters to Monitor (pick 2)',2]].map(([gk,glbl,max])=>{const colOpts=opts.filter(o=>o.group===gk),colLabels=colOpts.map(o=>String(o.label));return <div key={gk} style={{background:'var(--bg-input)',border:'1px solid var(--border)',borderRadius:6,padding:8}}>
                <div style={{fontSize:11,fontWeight:700,textTransform:'uppercase',letterSpacing:.6,color:'var(--text-dim)',marginBottom:6}}>{glbl}</div>
                {colOpts.map(o=>{
                  const lbl=String(o.label),on=Array.isArray(sel)&&sel.includes(lbl),isK=keySet.has(lbl);
                  const col=kOpen?(isK?'var(--accent-green)':on?'var(--accent-red)':'var(--text)'):(on?'var(--accent)':'var(--text)');
                  return <button key={lbl} type="button" className="btn-secondary" aria-pressed={on} onClick={()=>toggleBowtiePick(qk,colLabels,lbl,max)} style={{display:'block',width:'100%',textAlign:'left',marginBottom:4,padding:'5px 8px',fontSize:12.5,color:col,borderColor:kOpen&&isK?'var(--accent-green)':on?'var(--accent)':undefined}}><b>{lbl}.</b> {o.text}{kOpen?(isK?' ✓':on?' ✕':''):''}</button>;
                })}
              </div>;})}
            </div>:q.type==='Matrix'&&q.matrix?<div style={{overflowX:'auto',marginBottom:4,border:'1px solid var(--border)',borderRadius:6}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
                <thead><tr style={{background:'var(--bg-input)'}}><th style={{textAlign:'left',padding:'6px 8px',borderBottom:'1px solid var(--border)',color:'var(--text-dim)'}}>Finding / Nursing Action</th>{(q.matrix.columns||[]).map(c=><th key={c.id} style={{textAlign:'center',padding:'6px 8px',borderBottom:'1px solid var(--border)',color:'var(--text-bright)'}}>{c.label}</th>)}</tr></thead>
                <tbody>{(q.matrix.rows||[]).map((row,ri)=><tr key={row.id||ri} style={{borderBottom:ri<(q.matrix.rows.length-1)?'1px solid var(--border)':'none'}}>
                  <td style={{padding:'6px 8px'}}><b>{row.id}.</b> {row.text}</td>
                  {(q.matrix.columns||[]).map(c=>{
                    const tok=row.id+':'+c.id,on=Array.isArray(sel)&&sel.includes(tok),isK=keySet.has(tok),multi=q.matrix.mode==='multiple';
                    return <td key={c.id} style={{textAlign:'center',padding:'6px 8px',background:kOpen&&isK?'rgba(72,187,120,.12)':kOpen&&on&&!isK?'rgba(245,101,101,.12)':undefined}}>
                      <input type={multi?'checkbox':'radio'} name={multi?undefined:'mx-'+qk+'-'+row.id} aria-label={row.text+' — '+c.label} checked={on} onChange={()=>setMatrixPick(qk,row.id,c.id,multi)} style={{accentColor:'var(--accent)',cursor:'pointer'}}/>
                      {kOpen&&<span style={{marginLeft:4,fontSize:12,color:isK?'var(--accent-green)':'var(--accent-red)'}}>{isK?'✓':on?'✕':''}</span>}
                    </td>;
                  })}
                </tr>)}</tbody>
              </table>
            </div>:q.type==='Cloze'?null:opts.map((o,oi)=><div key={oi} style={{fontSize:14,padding:'2px 0 2px 8px',color:(kOpen&&keySet.has(String(o.label)))?'var(--accent-green)':'var(--text)'}}>
              <b>{o.label}.</b> {o.text}{kOpen&&keySet.has(String(o.label))?' ✓':''}
            </div>)}
            <button className="btn-secondary" style={{padding:'3px 10px',fontSize:12,marginTop:8}} aria-expanded={!!kOpen} onClick={()=>setShowKey(p=>({...p,[qk]:!p[qk]}))}>{kOpen?'Hide':'Show'} answer & rationale</button>
          </div>
          {kOpen&&<div style={{padding:'10px 12px',background:'var(--bg-input)',borderTop:'1px solid var(--border)'}}>
            <div style={{fontSize:12,marginBottom:6}}><b style={{color:'var(--accent-green)'}}>Answer:</b> {typeof caseFormatAnswerSummary==='function'?caseFormatAnswerSummary(q):((q.correctAnswers||[]).join(', ')||'—')}{q.cjmmSkill?<span style={{color:'var(--text-dim)'}}>  ·  {q.cjmmSkill}</span>:''}</div>
            {(q.rationales||[]).map((r,ri)=><div key={ri} style={{fontSize:12,marginBottom:5,lineHeight:1.5,display:'flex',flexWrap:'wrap',gap:5,alignItems:'baseline'}}>
              <span><b>{r.option}:</b> {r.text}</span>
              {(r.factIds||[]).map(id=><FactTag key={id} factId={id}/>)}
              {r.supportType&&r.supportType!=='direct'&&r.supportType!=='neutral-framing'&&<span style={{fontSize:12,color:'var(--text-dim)',fontStyle:'italic'}}>({r.supportType})</span>}
            </div>)}
          </div>}
        </div>;
      })}
    </div>)}
    {cs.debrief&&(cs.debrief.priorityProblem||(cs.debrief.keyDecisions||[]).length||cs.debrief.notes)&&<div style={{background:'var(--bg-card-alt)',borderRadius:8,padding:'12px 14px',marginTop:6}}>
      <div style={{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:1,color:'var(--text-dim)',marginBottom:6}}>Debrief</div>
      {cs.debrief.priorityProblem&&<div style={{fontSize:14,marginBottom:6}}><b style={{color:'var(--text-bright)'}}>Priority problem:</b> {cs.debrief.priorityProblem}</div>}
      {(cs.debrief.keyDecisions||[]).map((k,i)=><div key={i} style={{fontSize:14,marginBottom:3}}>• {k}</div>)}
      {cs.debrief.notes&&<div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,fontStyle:'italic'}}>{cs.debrief.notes}</div>}
    </div>}
  </div>;
}

function GizmoImporter(){
  const cfg=useConfig();
  const liveDeck=useAnkiDeck();
  const {model,level:toolLevel}=cfg.forTool('gizmo');
  const liveKeptTotal=useMemo(()=>liveDeck&&Array.isArray(liveDeck.cards)?ankiSelection(liveDeck.cards,true,'all').kept.length:0,[liveDeck]);
  const [sourceMode,setSourceMode]=useState('live');
  const [liveTier,setLiveTier]=useState('all');
  const [liveIncludeSources,setLiveIncludeSources]=useState(false);
  // v21.10 (Phase 4): derive files from fileEntries instead of calling setFiles() inside setFileEntries() state updaters.
  const [fileEntries,setFileEntries]=useState([]);
  const files=useMemo(()=>fileEntries.map(x=>x.file),[fileEntries]);
  const [pasted,setPasted]=useState('');
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [pagesPerChunk,setPagesPerChunk]=useState(GIZMO_DEFAULT_PAGES_PER_CHUNK);
  const [aiBatchSize,setAiBatchSize]=useState(GIZMO_DEFAULT_AI_BATCH);
  const [cardsPerPage,setCardsPerPage]=useState(GIZMO_DEFAULT_CARDS_PER_PAGE);
  const [importPrompt,setImportPrompt]=useState(()=>loadGizmoImportPrompt(typeof localStorage!=='undefined'?localStorage:null));
  const [savedPrompt,setSavedPrompt]=useState(()=>loadGizmoImportPrompt(typeof localStorage!=='undefined'?localStorage:null));
  const [promptNotice,setPromptNotice]=useState('');
  const [copyNotice,setCopyNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState({current:0,total:0});
  const [logs,pushLog,setLogs]=useCappedLog();
  const [result,setResult]=useState(null);
  const [outputMode,setOutputMode]=useState('chunks');
  const [chunkIdx,setChunkIdx]=useState(0);
  const [copiedChunks,setCopiedChunks]=useState(()=>new Set());
  const [rangeStart,setRangeStart]=useState(1);
  const [rangeEnd,setRangeEnd]=useState(GIZMO_DEFAULT_PAGES_PER_CHUNK);
  const abortRef=useRef(null),fileInputRef=useRef(null),noticeTimer=useRef(null),copyTimer=useRef(null);

  useEffect(()=>()=>{
    abortRef.current?.abort();abortRef.current=null;
    if(noticeTimer.current)clearTimeout(noticeTimer.current);
    if(copyTimer.current)clearTimeout(copyTimer.current);
  },[]);

  const showPromptNotice=msg=>{
    setPromptNotice(msg);
    if(noticeTimer.current)clearTimeout(noticeTimer.current);
    noticeTimer.current=setTimeout(()=>setPromptNotice(''),2000);
  };
  const showCopyNotice=msg=>{
    setCopyNotice(msg);
    if(copyTimer.current)clearTimeout(copyTimer.current);
    copyTimer.current=setTimeout(()=>setCopyNotice(''),2000);
  };

  const fileKey=f=>f.name+'|'+f.size+'|'+f.lastModified;
  const addFiles=function(fl){gizmoReadUploadFiles(fl,{fileKey,setNote,setFileEntries});};
  const removeFile=idx=>{
    if(busy)return;
    setFileEntries(prev=>prev.filter((_,i)=>i!==idx));
  };
  const clearUpload=()=>{if(busy)return;setFileEntries([]);setPasted('');setNote('');};

  const preparedInput=useMemo(()=>gizmoPrepareInputWithEnv({sourceMode,liveDeck,liveTier,liveIncludeSources,fileEntries,pasted}),[sourceMode,liveDeck,liveTier,liveIncludeSources,fileEntries,pasted]);

  const plannedChunkCount=Math.max(1,Math.ceil(preparedInput.cards.length/Math.max(5,aiBatchSize)));
  const canRun=!!cfg.apiKey&&preparedInput.cards.length>0&&!busy;

  const runAiConvert=()=>gizmoRunAiConvertWithEnv({canRun,preparedInput,aiBatchSize,abortRef,setError,setLogs,setBusy,setProgress,pushLog,model,toolLevel,cfg,setResult,setChunkIdx,setCopiedChunks,cardsPerPage,setRangeStart,setRangeEnd,pagesPerChunk,result,systemInstruction:GIZMO_CONVERT_PROMPT,responseJsonSchema:GIZMO_RESPONSE_JSON_SCHEMA});

  const pages=useMemo(()=>result?gizmoPaginateCards(result.cards,{cardsPerPage}):[],[result,cardsPerPage]);
  const chunks=useMemo(()=>gizmoBuildPageChunks(pages,pagesPerChunk),[pages,pagesPerChunk]);
  const allText=useMemo(()=>result?gizmoFormatTsv(result.cards):'',[result]);
  const safeChunkIdx=chunks.length?Math.min(chunkIdx,chunks.length-1):0;
  const activeChunk=chunks[safeChunkIdx]||null;
  const rangeSlice=useMemo(()=>gizmoSlicePageRange(pages,rangeStart,rangeEnd),[pages,rangeStart,rangeEnd]);

  useEffect(()=>{if(chunkIdx>=chunks.length&&chunks.length>0)setChunkIdx(chunks.length-1);},[chunks.length,chunkIdx]);
  // v21.10 (Phase 4): clear copied-chunk checkmarks whenever page or chunk sizing changes so old indices do not mark re-sliced chunks as copied.
  useEffect(()=>{setCopiedChunks(new Set());},[pagesPerChunk,cardsPerPage]);
  useEffect(()=>{
    if(pages.length>0){
      setRangeStart(s=>Math.max(1,Math.min(pages.length,s)));
      setRangeEnd(e=>Math.max(1,Math.min(pages.length,e)));
    }
  },[pages.length]);

  const activePreviewCards=useMemo(()=>{
    if(!result)return [];
    if(outputMode==='chunks')return activeChunk?activeChunk.cards:[];
    if(outputMode==='range')return rangeSlice.valid?rangeSlice.cards:[];
    return result.cards;
  },[result,outputMode,activeChunk,rangeSlice]);

  const handleSavePrompt=()=>{
    // v21.10 (Phase 4): align importPrompt and savedPrompt with the trimmed/default canonical string persisted by saveGizmoImportPrompt.
    const canonical=typeof importPrompt==='string'&&importPrompt.trim()?importPrompt.trim():GIZMO_DEFAULT_IMPORT_PROMPT;
    const ok=saveGizmoImportPrompt(typeof localStorage!=='undefined'?localStorage:null,canonical);
    if(ok){setImportPrompt(canonical);setSavedPrompt(canonical);showPromptNotice('Saved');}
    else showPromptNotice('Could not save in browser storage');
  };
  const handleResetPrompt=()=>{
    setImportPrompt(GIZMO_DEFAULT_IMPORT_PROMPT);
    saveGizmoImportPrompt(typeof localStorage!=='undefined'?localStorage:null,GIZMO_DEFAULT_IMPORT_PROMPT);
    setSavedPrompt(GIZMO_DEFAULT_IMPORT_PROMPT);
    showPromptNotice('Reset to default');
  };
  const handleCopyPrompt=async()=>{
    await copyText(importPrompt);
    showPromptNotice('Copied!');
  };
  const handleCopyChunk=async(advance=false)=>{
    if(!activeChunk)return;
    await copyText(activeChunk.text);
    setCopiedChunks(prev=>{const next=new Set(prev);next.add(activeChunk.chunkIndex);return next;});
    showCopyNotice('Copied chunk '+activeChunk.chunkNumber+' ('+activeChunk.cardCount+' cards)');
    if(advance&&safeChunkIdx<chunks.length-1)setChunkIdx(safeChunkIdx+1);
  };
  const handleCopyAll=async()=>{
    if(!allText)return;
    await copyText(allText);
    showCopyNotice('Copied all '+result.cards.length+' cards');
  };
  const handleCopyRange=async()=>{
    if(!rangeSlice.valid||!rangeSlice.text)return;
    await copyText(rangeSlice.text);
    showCopyNotice('Copied pages '+rangeSlice.startPage+'–'+rangeSlice.endPage+' ('+rangeSlice.cardCount+' cards)');
  };

  const promptDirty=importPrompt!==savedPrompt;

  return <Workbench
    setupLabel="Gizmo converter source and chunk settings"
    resultsLabel="Gizmo import prompt and converted flashcards"
    setup={<>
      <Step n="01" title="Anki deck source" note={preparedInput.cards.length?preparedInput.cards.length+' card'+(preparedInput.cards.length===1?'':'s'):'none yet'}
        lede="Convert the Anki deck already generated in 04 · Anki, or upload/paste an exported Anki .txt / .tsv file.">
        <div className="segmented-control" role="group" aria-label="Gizmo Anki source" style={{marginBottom:12}}>
          <button type="button" aria-pressed={sourceMode==='live'} onClick={()=>{setSourceMode('live');setNote('');}}>
            <div style={{fontSize:13,fontWeight:600,color:sourceMode==='live'?'var(--text-bright)':'var(--text-dim)'}}>🗂 Anki tab deck</div>
            <div style={{fontSize:11,color:'var(--text-dim)',marginTop:2}}>{liveKeptTotal?liveKeptTotal+' kept note'+(liveKeptTotal===1?'':'s')+' ready':'Use live generated cards'}</div>
          </button>
          <button type="button" aria-pressed={sourceMode==='upload'} onClick={()=>{setSourceMode('upload');setNote('');}}>
            <div style={{fontSize:13,fontWeight:600,color:sourceMode==='upload'?'var(--text-bright)':'var(--text-dim)'}}>📄 Upload / Paste</div>
            <div style={{fontSize:11,color:'var(--text-dim)',marginTop:2}}>Exported .txt / .tsv or paste</div>
          </button>
        </div>

        <div style={{display:sourceMode==='live'?'block':'none'}}>
          {liveKeptTotal>0?<>
            <div style={{fontSize:13,fontWeight:700,color:'var(--text-bright)'}}>Live Anki deck connected</div>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>{preparedInput.cards.length} kept card(s) selected for conversion{liveDeck&&liveDeck.current===false?' · built from an earlier KB':''}.</div>
            <div className="field-block" style={{marginTop:10,marginBottom:8}}>
              <label htmlFor="gizmo-live-tier">Tier filter</label>
              <select id="gizmo-live-tier" value={liveTier} onChange={e=>setLiveTier(e.target.value)}>
                <option value="all">All kept tiers ({liveKeptTotal})</option>
                <option value="1">Tier 1 only</option>
                <option value="2">Tier 2 only</option>
                <option value="3">Tier 3 only</option>
              </select>
            </div>
            {liveDeck&&liveDeck.current!==false&&liveDeck.batch&&<label style={{display:'flex',gap:7,alignItems:'center',fontSize:12,color:'var(--text)',cursor:'pointer'}}>
              <input type="checkbox" checked={liveIncludeSources} onChange={e=>setLiveIncludeSources(e.target.checked)}/>
              <span>Append source file/page pointer to Back</span>
            </label>}
          </>:<div style={{padding:'10px 12px',borderRadius:8,background:'var(--sunken)',border:'1px solid var(--border)',fontSize:12,color:'var(--text-dim)',lineHeight:1.55}}>
            No kept cards in <b>04 · Anki</b> yet. Generate an Anki deck first, or switch to <b>Upload / Paste</b> above to convert a saved <code>.txt</code> / <code>.tsv</code> deck.
          </div>}
        </div>

        <div style={{display:sourceMode==='upload'?'block':'none'}}>
          <div role="button" tabIndex={0} aria-label="Add Anki deck files" className="upload-zone"
            onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fileInputRef.current?.click();}}}
            onClick={()=>fileInputRef.current?.click()}
            onDragOver={e=>{e.preventDefault();e.currentTarget.classList.add('dragover');}}
            onDragLeave={e=>e.currentTarget.classList.remove('dragover')}
            onDrop={e=>{e.preventDefault();e.currentTarget.classList.remove('dragover');addFiles(e.dataTransfer.files);}}>
            <input aria-label="Anki deck files" ref={fileInputRef} type="file" accept=".txt,.tsv,.csv" multiple style={{display:'none'}} onChange={e=>{addFiles(e.target.files);e.target.value='';}}/>
            <div style={{fontSize:26,marginBottom:4,opacity:.65}}>🗂</div>
            <p style={{fontSize:12,color:'var(--text)'}}>Drop Anki <code>.txt</code> / <code>.tsv</code> deck or <strong style={{color:'var(--accent)'}}>click to browse</strong></p>
          </div>
          {files.map((f,i)=><div className="file-chip" key={fileKey(f)}><div className="f-icon">{getExt(f.name).toUpperCase()||'TXT'}</div><span className="f-name">{f.name}</span><span className="f-size">{formatSize(f.size)}</span><button className="f-rm" aria-label={'Remove '+f.name} disabled={busy} onClick={()=>removeFile(i)}>×</button></div>)}
          <div className="field-block" style={{marginTop:10,marginBottom:0}}>
            <label htmlFor="gizmo-paste">Or paste Anki export lines <span className="badge-opt">optional</span></label>
            <textarea id="gizmo-paste" rows={4} value={pasted} onChange={e=>setPasted(e.target.value)} placeholder="[Heart Failure] Hallmark sign: {{c1::dyspnea}}|Extra note|Nursing::PLATE::Look Tier::1" style={{fontFamily:'var(--font-mono)',fontSize:12}}/>
          </div>
          {note&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>{note}</div>}
        </div>
      </Step>

      <Step n="02" title="Textbook page chunks" note={pagesPerChunk+' page'+(pagesPerChunk===1?'':'s')+'/chunk'}
        lede="Sizes slideshow chunks like textbook PDF pages so Gizmo imports cleanly without skipping or hallucinating cards.">
        <div className="field-block" style={{marginBottom:0}}>
          <label htmlFor="gizmo-pages-per-chunk">PDF pages' worth per chunk</label>
          <NumberInput id="gizmo-pages-per-chunk" type="number" min={1} max={50} value={pagesPerChunk} onChange={e=>setPagesPerChunk(Math.max(1,Math.min(50,parseInt(e.target.value,10)||GIZMO_DEFAULT_PAGES_PER_CHUNK)))}/>
          <div className="hint">Defaults to 5 PDF pages' worth (~{pagesPerChunk*cardsPerPage} cards per slide). Adjust anytime — already-converted decks re-slice live.</div>
        </div>
      </Step>

      <Disclose summary="AI batch & page sizing" note={aiBatchSize+' cards/call · ~'+cardsPerPage+' cards/page'}>
        <div className="field-block">
          <label htmlFor="gizmo-ai-batch-size">Cards per AI request</label>
          <NumberInput id="gizmo-ai-batch-size" type="number" min={5} max={60} value={aiBatchSize} onChange={e=>setAiBatchSize(Math.max(5,Math.min(60,parseInt(e.target.value,10)||GIZMO_DEFAULT_AI_BATCH)))}/>
          <div className="hint">Smaller AI batches keep formatting exact and eliminate dropped cards.</div>
        </div>
        <div className="field-block" style={{marginBottom:6}}>
          <label htmlFor="gizmo-cards-per-page">Max cards per virtual PDF page</label>
          <NumberInput id="gizmo-cards-per-page" type="number" min={5} max={50} value={cardsPerPage} onChange={e=>setCardsPerPage(Math.max(5,Math.min(50,parseInt(e.target.value,10)||GIZMO_DEFAULT_CARDS_PER_PAGE)))}/>
          <div className="hint">Each virtual page holds up to {cardsPerPage} cards or ~2,500 characters (matching a printed US-Letter card sheet).</div>
        </div>
        <div className="hint">Model: <b>{model}</b> · thinking: <b>{toolLevel}</b>{cfg.autoProfile?' (Auto profile — customize in Settings)':' (Manual mode)'}.</div>
      </Disclose>
    </>}
    action={<>
      <div className="act-row">
        <button type="button" className="btn-primary" disabled={!canRun} onClick={runAiConvert}>
          {busy?'⏳ Converting chunk '+Math.min(progress.current+1,progress.total||1)+'/'+(progress.total||1)+'...':preparedInput.cards.length?'✨ Convert '+preparedInput.cards.length+' card'+(preparedInput.cards.length===1?'':'s')+' ('+plannedChunkCount+' AI chunk'+(plannedChunkCount===1?'':'s')+')':'✨ Convert for Gizmo'}
        </button>
        {busy&&<button type="button" className="btn-danger" onClick={()=>abortRef.current?.abort()}>Cancel</button>}
      </div>
      <div className="act-row">
        {sourceMode==='upload'&&(files.length>0||pasted.trim())&&!busy&&<button type="button" className="btn-secondary" onClick={clearUpload}>Clear</button>}
        {!cfg.apiKey&&<span className="act-note">Add your Gemini API key in Settings to run AI chunk conversion.</span>}
      </div>
    </>}
  >
    <Panel title="Gizmo import instructions" className="flat" actions={<>
      {promptNotice&&<span role="status" style={{fontSize:12,fontWeight:600,color:'var(--ok)',alignSelf:'center',marginRight:4}}>✓ {promptNotice}</span>}
      {promptDirty&&!promptNotice&&<span style={{fontSize:11,color:'var(--accent-warm)',alignSelf:'center',marginRight:4}}>Unsaved edits</span>}
      <button type="button" className="btn-secondary" disabled={!promptDirty} onClick={handleSavePrompt}>Save</button>
      {importPrompt!==GIZMO_DEFAULT_IMPORT_PROMPT&&<button type="button" className="btn-secondary" onClick={handleResetPrompt}>Reset default</button>}
      <button type="button" className="btn-primary" onClick={handleCopyPrompt}>Copy</button>
    </>}>
      <div className="field-block" style={{marginBottom:0}}>
        <label htmlFor="gizmo-import-prompt">Paste into Gizmo.ai's import instructions (editable &amp; saveable)</label>
        <textarea id="gizmo-import-prompt" rows={11} value={importPrompt} onChange={e=>setImportPrompt(e.target.value)} style={{fontFamily:'var(--font-ui)',fontSize:13,lineHeight:1.5}}/>
      </div>
    </Panel>

    {error&&<div className="error-banner"><span>❌</span><div>{error}</div></div>}

    {(busy||logs.length>0)&&<RunStatus label="Gizmo AI conversion" value={progress.current} max={progress.total||1} caption={busy?'Chunk '+Math.min(progress.current+1,progress.total||1)+'/'+(progress.total||1):'Complete'}>
      <details className="disclose" style={{marginBottom:0}}><summary>Run log<span className="disclose-note">{logs.length} line(s)</span></summary><div>
        <div className="log-stream">{logs.map((l,i)=><div key={i}>{l}</div>)}</div>
      </div></details>
    </RunStatus>}

    {result&&<>
      <ResultsHead title="Gizmo tab-separated output" count={<><b>{result.cards.length}</b> card{result.cards.length===1?'':'s'} · <b>{result.totalBlanks}</b> [blank]{result.totalBlanks===1?'':'s'} · <b>{pages.length}</b> page{pages.length===1?'':'s'}</>}>
        {copyNotice&&<span role="status" style={{fontSize:12,fontWeight:600,color:'var(--ok)',marginRight:4}}>✓ {copyNotice}</span>}
        <button type="button" className="btn-secondary" disabled={!allText} onClick={()=>downloadBlob(new Blob([allText],{type:'text/plain;charset=utf-8'}),result.outName)}>⬇ {result.outName}</button>
      </ResultsHead>

      <div className="tip-banner"><span>✓</span><div>
        <div>Converted <b>{result.cards.length}</b> card(s) from <b>{result.sourceLabel}</b> into <b>{pages.length}</b> virtual textbook PDF page(s) ({chunks.length} chunk{chunks.length===1?'':'s'} at {pagesPerChunk} page{pagesPerChunk===1?'':'s'}/chunk).</div>
        <div>Every line is <code>Front [with blanks] &lt;TAB&gt; Back</code> — copy the Gizmo instructions above once, then paste chunks or pages into Gizmo.ai.</div>
      </div></div>

      {result.warnings.length>0&&<Panel title={result.warnings.length+' review note'+(result.warnings.length===1?'':'s')} className="flat">
        <div className="log-stream" style={{maxHeight:220,overflowY:'auto'}}>{result.warnings.map((w,i)=><div key={i}>- {w}</div>)}</div>
      </Panel>}

      <div style={{display:'flex',flexWrap:'wrap',gap:10,alignItems:'center',justifyContent:'space-between',marginBottom:12}}>
        <div className="segmented-control" role="group" aria-label="Gizmo copy mode">
          <button type="button" aria-pressed={outputMode==='chunks'} onClick={()=>setOutputMode('chunks')}>📑 Chunk slideshow ({chunks.length})</button>
          <button type="button" aria-pressed={outputMode==='all'} onClick={()=>setOutputMode('all')}>📋 Copy all ({result.cards.length})</button>
          <button type="button" aria-pressed={outputMode==='range'} onClick={()=>setOutputMode('range')}>🔢 Page range (1–{pages.length})</button>
        </div>
      </div>

      <GizmoChunkAndAllPanels outputMode={outputMode} activeChunk={activeChunk} chunks={chunks} pages={pages} copiedChunks={copiedChunks} safeChunkIdx={safeChunkIdx} setChunkIdx={setChunkIdx} handleCopyChunk={handleCopyChunk} result={result} allText={allText} handleCopyAll={handleCopyAll}/>

      <div style={{display:outputMode==='range'?'block':'none'}}>
        <Panel title={'Page number range · '+(rangeSlice.valid?'Pages '+rangeSlice.startPage+'–'+rangeSlice.endPage+' of '+pages.length+' ('+rangeSlice.cardCount+' cards)':'Invalid page range')} className="flat"
          actions={<button type="button" className="btn-primary" disabled={!rangeSlice.valid||!rangeSlice.text} onClick={handleCopyRange}>📋 Copy pages {rangeStart}–{rangeEnd}</button>}>
          <div className="form-grid" style={{marginBottom:10,maxWidth:420}}>
            <div className="field-block" style={{marginBottom:0}}>
              <label htmlFor="gizmo-range-start">Start page (1–{pages.length})</label>
              <NumberInput id="gizmo-range-start" type="number" min={1} max={Math.max(1,pages.length)} aria-invalid={rangeStart>rangeEnd} value={rangeStart} onChange={e=>setRangeStart(Math.max(1,Math.min(Math.max(1,pages.length),parseInt(e.target.value,10)||1)))}/>
            </div>
            <div className="field-block" style={{marginBottom:0}}>
              <label htmlFor="gizmo-range-end">End page (1–{pages.length})</label>
              <NumberInput id="gizmo-range-end" type="number" min={1} max={Math.max(1,pages.length)} aria-invalid={rangeStart>rangeEnd} value={rangeEnd} onChange={e=>setRangeEnd(Math.max(1,Math.min(Math.max(1,pages.length),parseInt(e.target.value,10)||1)))}/>
            </div>
          </div>
          {!rangeSlice.valid?<div role="alert" style={{fontSize:12,color:'var(--bad)',marginBottom:8}}>Start page must be less than or equal to end page.</div>:<div style={{fontSize:12,color:'var(--text-dim)',marginBottom:8}}>Cards {rangeSlice.startCard}–{rangeSlice.endCard} ({rangeSlice.cardCount} card{rangeSlice.cardCount===1?'':'s'} · {rangeSlice.text.length.toLocaleString()} chars).</div>}
          <textarea aria-label="Page range converted Gizmo plain text" readOnly rows={12} value={rangeSlice.text} onFocus={e=>e.target.select()} style={{fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.5,whiteSpace:'pre'}}/>
        </Panel>
      </div>

      <GizmoPreviewDisclose activePreviewCards={activePreviewCards}/>
    </>}

    {!result&&!busy&&<EmptyState mark="⇄" title="Import to Gizmo"
      note="AI-driven, chunked Anki-to-Gizmo converter. Cleans Anki {{c1::clozes}}, hints, [Topic] prefixes, HTML, and tag columns into strict verbatim tab-separated text — then slices the output into 5-page textbook chunks, full-deck copy, or any custom page range."
      steps={['Pick the live deck from 04 · Anki or upload/paste an exported .txt / .tsv Anki file.','Click Copy on the Gizmo import instructions box above (edit and Save anytime).','Convert in AI chunks, then step through the 5-page chunk slideshow, Copy all, or Copy a page range into Gizmo.ai.']}/>}
  </Workbench>;
}

// v16.0: settings use named native controls; closing the panel returns focus to its trigger.
// v17.0: settings moved out of the page composition into a right-hand drawer. It used to
// occupy a permanent 292px column between navigation and the workspace, so technical
// configuration sat beside every study result and the bench had no room to split.
// The drawer is deliberately non-modal and carries no scrim: it may stay open beside a
// running tool, and the workspace underneath stays clickable. It takes focus on open,
// closes on Escape or its named close button, and hands focus back to its trigger.
