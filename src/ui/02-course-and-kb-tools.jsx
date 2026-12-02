function CourseAnalyzer(){
  const cfg=useConfig();const K=useKnowledgeData();
  const [course,setCourse]=useState(''),[exam,setExam]=useState(''),[notes,setNotes]=useState('');
  const [files,setFiles]=useState([]),[fileRoles,setFileRoles]=useState({}),[carryToKb,setCarryToKb]=useState({});
  const [busy,setBusy]=useState(false),[prog,setProg]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [logs,pushLog,setLogs]=useCappedLog();
  const [result,setResult]=useState(null);
  const [editConcepts,setEditConcepts]=useState(''),[editOutcomes,setEditOutcomes]=useState(''),[editPoints,setEditPoints]=useState(''),[editExtra,setEditExtra]=useState('');
  const fileRef=useRef(null),abortRef=useRef(null),noticeTimer=useRef(null);
  useEffect(()=>()=>{abortRef.current?.abort();abortRef.current=null;if(noticeTimer.current)clearTimeout(noticeTimer.current);},[]);
  const showNotice=msg=>{setNotice(msg);if(noticeTimer.current)clearTimeout(noticeTimer.current);noticeTimer.current=setTimeout(()=>setNotice(''),3200);};
  const addCurriculumFiles=fl=>{
    const picked=Array.from(fl||[]).filter(f=>/\.(pdf|pptx|txt|md|markdown)$/i.test(f.name||''));
    if(!picked.length)return;
    setFileRoles(p=>{const n={...p};for(const f of picked){const id=cardFileId(f);if(!n[id])n[id]=caInferFileRole(f.name);}return n;});
    setCarryToKb(p=>{const n={...p};for(const f of picked){const id=cardFileId(f);if(!(id in n))n[id]=caDefaultCarryToKb(caInferFileRole(f.name));}return n;});
    setFiles(p=>[...p,...picked.filter(f=>!p.some(x=>cardFileId(x)===cardFileId(f)))]);
  };
  const removeFile=fid=>{
    if(busy)return;
    setFiles(p=>p.filter(x=>cardFileId(x)!==fid));
    setFileRoles(p=>{const n={...p};delete n[fid];return n;});
    setCarryToKb(p=>{const n={...p};delete n[fid];return n;});
  };
  const setRole=(fid,role)=>{setFileRoles(p=>({...p,[fid]:role}));setCarryToKb(p=>({...p,[fid]:caDefaultCarryToKb(role)}));};
  const runAnalyze=()=>caRunAnalysisWithEnv({cfg,course,exam,notes,files,fileRoles,abortRef,setBusy,setError,setProg,setLogs,pushLog,setResult,setEditConcepts,setEditOutcomes,setEditPoints,setEditExtra});
  const selectedKbFiles=useMemo(()=>files.filter(f=>{const id=cardFileId(f);return carryToKb[id]!==false&&/\.(pdf|pptx)$/i.test(f.name||'');}),[files,carryToKb]);
  const liveBrief=useMemo(()=>result?{...result,course:course.trim()||result.course,exam:exam.trim()||result.exam,concepts:editConcepts,outcomes:editOutcomes,points:editPoints,additionalContext:editExtra}:null,[result,course,exam,editConcepts,editOutcomes,editPoints,editExtra]);
  const livePointCount=useMemo(()=>editPoints.trim()?parseAndNumberPoints(editPoints).length:0,[editPoints]);
  const liveConceptCount=useMemo(()=>kbParseConceptNames(editConcepts).length,[editConcepts]);
  const fullMd=useMemo(()=>liveBrief?caFormatAllMarkdown(liveBrief):'',[liveBrief]);
  const sendToKb=()=>{
    if(!liveBrief||!K.sendCourseBriefToKb)return;
    K.sendCourseBriefToKb(caBuildKbHandoff(liveBrief,selectedKbFiles));
    showNotice('Synced to 02 · Knowledge Base');
  };
  const {model,level}=cfg.forTool('courseAnalyzer');
  const blocked=busy||!cfg.apiKey||!course.trim()||!exam.trim()||!files.length;
  const runLabel=busy?'Analyzing…':!cfg.apiKey?'Enter API Key':(!course.trim()||!exam.trim())?'Enter Course & Exam':!files.length?'Add Syllabus / Slides':'▶ Analyze Exam';
  const cov=result?.coverageReport;
  return <Workbench
    setupLabel="Course analyzer target exam and curriculum files"
    resultsLabel="Exam curriculum brief and Knowledge Base sync"
    setup={<>
      <Step n="01" title="Target exam" note={course.trim()&&exam.trim()?course.trim()+' · '+exam.trim():'required'} lede="Analyze one exam at a time. Specify the exact course and exam before running so boundaries stay focused.">
        <div className="form-grid" style={{marginBottom:6}}>
          <div className="field-block" style={{margin:0}}><label htmlFor="ca-course">Course</label><input id="ca-course" type="text" value={course} onChange={e=>setCourse(e.target.value)} placeholder="e.g. NUR221"/></div>
          <div className="field-block" style={{margin:0}}><label htmlFor="ca-exam">Exam</label><input id="ca-exam" type="text" value={exam} onChange={e=>setExam(e.target.value)} placeholder="e.g. Exam 2 or HESI Comprehensive"/></div>
        </div>
        <div role="group" aria-label="Quick-select exam targets" style={{display:'flex',flexWrap:'wrap',gap:4,marginBottom:8}}>
          {COURSE_ANALYZER_EXAM_PRESETS.map(p=>{const on=caHasExamPreset(exam,p);return <button key={p} type="button" className="btn-secondary" aria-pressed={on} style={{padding:'2px 7px',fontSize:11,borderColor:on?'var(--accent)':undefined,color:on?'var(--accent)':undefined,background:on?'rgba(99,179,237,.12)':undefined}} onClick={()=>setExam(v=>caToggleExamPreset(v,p))}>{p}</button>;})}
        </div>
        <div className="field-block" style={{marginBottom:0}}>
          <label htmlFor="ca-notes">Exam blueprint / instructor notes <span className="badge-opt">optional</span></label>
          <textarea id="ca-notes" rows={2} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="e.g. 'Focus on Ch. 14–16; professor stressed DKA vs. HHS & loop diuretic holds'"/>
        </div>
      </Step>
      <Step n="02" title="Curriculum materials" note={files.length?files.length+' file'+(files.length===1?'':'s'):'none yet'} lede="Upload syllabus, exam blueprint, and lecture PowerPoints/PDFs. Checked lecture files can carry straight into Knowledge Base Step 01 on sync.">
        <div role="button" tabIndex={0} aria-label="Add syllabus, blueprint, or lecture slide files" onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fileRef.current?.click();}}} className="upload-zone" onClick={()=>fileRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addCurriculumFiles(e.dataTransfer.files);}}>
          <h3>Drop syllabus, blueprint, &amp; lecture PPTX/PDFs</h3>
          <p>Reads PDFs, PPTX slides (with speaker notes), and .txt/.md locally. Large decks segment automatically on slide/page boundaries without skipping slides.</p>
          <input aria-label="Curriculum files" ref={fileRef} type="file" multiple accept=".pdf,.pptx,.txt,.md,.markdown" style={{display:'none'}} onChange={e=>{addCurriculumFiles(e.target.files);e.target.value='';}}/>
        </div>
        {files.length>0&&<div style={{marginTop:8}}>{files.map(f=>{const fid=cardFileId(f),role=fileRoles[fid]||caInferFileRole(f.name),canKb=/\.(pdf|pptx)$/i.test(f.name||''),carry=canKb&&carryToKb[fid]!==false;return <div className="file-chip" key={fid} style={{flexWrap:'wrap'}}>
          <div className={'f-icon '+getExt(f.name)}>{getExt(f.name)}</div><span className="f-name">{f.name}</span><span className="f-size">{formatSize(f.size)}</span>
          <button className="f-rm" aria-label={'Remove curriculum file '+f.name} disabled={busy} onClick={()=>removeFile(fid)}>×</button>
          <div style={{width:'100%',display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',paddingTop:5,marginTop:2,borderTop:'1px solid var(--border)'}}>
            <select aria-label={'Role for '+f.name} value={role} disabled={busy} onChange={e=>setRole(fid,e.target.value)} style={{fontSize:11.5,padding:'2px 6px',height:24}}>
              {COURSE_ANALYZER_FILE_ROLES.map(([v,l])=><option key={v} value={v}>{l}</option>)}
            </select>
            {canKb&&<label style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:11.5,color:carry?'var(--text)':'var(--text-dim)',cursor:'pointer'}}>
              <input type="checkbox" aria-label={'Send '+f.name+' to Knowledge Base'} checked={carry} onChange={e=>setCarryToKb(p=>({...p,[fid]:e.target.checked}))} style={{accentColor:'var(--accent)',margin:0}}/>
              <span>Send to KB Step 01</span>
            </label>}
          </div>
        </div>;})}</div>}
      </Step>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={blocked} onClick={runAnalyze}>{runLabel}</button>
        {busy&&<button className="btn-danger" onClick={()=>abortRef.current?.abort()}>Cancel</button>}
      </div>
      <p className="act-note">Analyze: {model} · {level} <span style={{color:'var(--text-dim)'}}>({cfg.autoProfile?'auto profile':'manual toggle'})</span></p>
    </>}
  >
    {busy&&<RunStatus label="Course curriculum analysis" value={prog} detail={logs.length?('['+logs[logs.length-1].ts+'] '+logs[logs.length-1].m):'Starting…'}/>}
    {error&&<div className="error-banner" style={{marginTop:10}}>⚠ {error}</div>}
    {notice&&<div className="tip-banner" role="status" style={{marginTop:10,color:'var(--accent-green)'}}>✓ {notice}</div>}
    {logs.length>0&&<Disclose summary="Analysis log" open={logs.some(l=>l.t==='err')} note={logs.length+' line(s)'}>
      <div className="log-stream">{logs.map((l,i)=><div key={i} style={{color:l.t==='ok'?'var(--accent-green)':l.t==='err'?'var(--accent-red)':l.t==='warn'?'var(--accent-warm)':'var(--text-dim)'}}>[{l.ts}] {l.m}</div>)}</div>
    </Disclose>}
    {liveBrief&&<>
      <ResultsHead title={liveBrief.course+' — '+liveBrief.exam} count={liveConceptCount+' concept(s) · '+livePointCount+' atomic point(s)'}>
        <button type="button" className="btn-primary" onClick={sendToKb}>↳ Send to Knowledge Base{selectedKbFiles.length?' (+'+selectedKbFiles.length+' file'+(selectedKbFiles.length===1?'':'s')+')':''}</button>
        <button type="button" className="btn-secondary" onClick={()=>{copyText(fullMd);showNotice('Copied full brief');}}>📋 Copy All</button>
        <button type="button" className="btn-secondary" onClick={()=>exportAsMd(fullMd,(liveBrief.course+'-'+liveBrief.exam).replace(/[^A-Za-z0-9_-]+/g,'_')+'-Course-Brief.md')}>⬇ .md</button>
        <button type="button" className="btn-secondary" onClick={()=>exportAsPdf(fullMd,'Nursing Course Brief',liveBrief.course+' · '+liveBrief.exam)}>🖨 PDF</button>
      </ResultsHead>
      {caRenderBriefPanels({Panel,editConcepts,setEditConcepts,editOutcomes,setEditOutcomes,editPoints,setEditPoints,editExtra,setEditExtra,livePointCount,cov,showNotice})}
    </>}
    {!liveBrief&&!busy&&<EmptyState mark="◎" title="No exam analyzed yet" note="Upload your syllabus and lecture PowerPoints once, generate conservative-retention KB inputs, and sync everything straight into Knowledge Base Step 01 in one click." steps={['Enter the target Course and Exam (one exam per run).','Drop your syllabus, optional exam blueprint, and lecture PPTX/PDF decks.','Analyze Exam, review or tweak the 4 blocks, then click Send to Knowledge Base.']}/>}
  </Workbench>;
}

function KnowledgeBaseBuilder(){
  // v16.0: full-opacity text preserves contrast; background and checkboxes convey exclusions.
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  const cfg=useConfig();const K=useKnowledge();const kbHandoff=useCourseBrief();
  const [handoffNotice,setHandoffNotice]=useState('');const lastHandoffRef=useRef(0);
  // v21.10 (Phase 4): track external KB replacement (import/recovery) to clear stale diagnostics/logs/handoff banners, and gate recovery JSON inspection on open details.
  const prevKbRef=useRef(K.knowledgeBase),ownBuildKbRef=useRef(null);
  const [openRecovery,setOpenRecovery]=useState({});
  useEffect(()=>{
    if(prevKbRef.current!==K.knowledgeBase){
      prevKbRef.current=K.knowledgeBase;
      if(ownBuildKbRef.current===K.knowledgeBase){ownBuildKbRef.current=null;}
      else{setDiag(null);setLogs([]);setHandoffNotice('');}
    }
  },[K.knowledgeBase]);
  // v15.8: release worker-side PDF documents on unmount. Collecting the File does not free
  // them; pdf.js holds each document in the worker until destroy() is called.
  const [files,setFiles]=useState([]),[course,setCourse]=useState(''),[exam,setExam]=useState(''),[kbQuarter,setKbQuarter]=useState(()=>K.knowledgeBase?.metadata?.quarter||''),[kbAcuityTier,setKbAcuityTier]=useState(()=>K.knowledgeBase?.metadata?.acuityTier||''),[kbExamBlock,setKbExamBlock]=useState(()=>K.knowledgeBase?.metadata?.examBlock||''),[busy,setBusy]=useState(false),[prog,setProg]=useState(0),[error,setError]=useState(''),[warnings,setWarnings]=useState([]),[selected,setSelected]=useState(null);const fileRef=useRef(null),importRef=useRef(null),baselineFileRef=useRef(null),abortRef=useRef(null);
  // v25.1: keep spiral metadata inputs synced when a KB is restored from IndexedDB or switched via Suite Vault so editing one field never wipes the others.
  useEffect(()=>{
    const m=K.knowledgeBase&&K.knowledgeBase.metadata;
    if(!m||!(K.knowledgeBase.conditions||[]).length)return;
    setKbQuarter(m.quarter||'');
    setKbAcuityTier(m.acuityTier||'');
    setKbExamBlock(m.examBlock||'');
  },[K.knowledgeBase]);
  const [kbSyncState,setKbSyncState]=useState({busy:false,msg:'',err:''});
  const [stripNpBridgeOnSync,setStripNpBridgeOnSync]=useState(false);
  const [vaultKbs,setVaultKbs]=useState([]);
  const [baselineBusy,setBaselineBusy]=useState(false);
  const [baselineMsg,setBaselineMsg]=useState('');
  const [baselineErr,setBaselineErr]=useState('');
  const [verifyPass,setVerifyPass]=useState(KB_DEFAULT_AUDIT);
  const [chunkChars,setChunkChars]=useState(KB_DEFAULT_CHUNK_CHARS);
  const [overlapUnits,setOverlapUnits]=useState(KB_DEFAULT_OVERLAP);
  // v23.2: default to 2 parallel lanes so Knowledge Base builds finish roughly twice as fast out of the box (uncheck on rate-limited free-tier keys).
  const [laneCount,setLaneCount]=useState(2);
  const [diag,setDiag]=useState(null);
  const [logs,pushLog,setLogs]=useCappedLog();
  const [showDiag,setShowDiag]=useState(false);
  const [probeComposition,setProbeComposition]=useState(false);
  // v15.12: card transcripts are kept in component state keyed by filename, NOT written
  // into the Knowledge Base. They are pass-1 output awaiting review.
  const [transcripts,setTranscripts]=useState({});
  const [txBusy,setTxBusy]=useState(false);
  const [txRuns,setTxRuns]=useState(1);
  const [txErr,setTxErr]=useState('');
  // v15.14: the review acknowledgement. CLAUDE.md says transcripts are reviewed before use;
  // nothing enforced it. Cleared by anything that invalidates the review — a new
  // transcription run, or a removed source.
  const [txReviewed,setTxReviewed]=useState(false);
  const txAbortRef=useRef(null),replacementSlot=useRef(createOperationSlot()),currentFiles=useRef(files);
  currentFiles.current=files;
  const [sourcePageRanges,setSourcePageRanges]=useState({});
  // v21.3: local zero-API-call Textbook TOC Inspector & Section Slicer state inside KnowledgeBaseBuilder.
  const [tocOpen,setTocOpen]=useState(false);
  const [tocFile,setTocFile]=useState(null);
  const [tocBusy,setTocBusy]=useState(false);
  const [tocErr,setTocErr]=useState('');
  const [tocReport,setTocReport]=useState(null);
  const [tocSelectedIds,setTocSelectedIds]=useState([]);
  const [tocExpandedIds,setTocExpandedIds]=useState([]);
  const [tocQuery,setTocQuery]=useState('');
  const [tocPadEnd,setTocPadEnd]=useState(false);
  const [tocFilterMatched,setTocFilterMatched]=useState(false);
  const [tocShowPanel,setTocShowPanel]=useState(true);
  const [tocNotice,setTocNotice]=useState('');
  const [tocManualRange,setTocManualRange]=useState('');
  const tocFileRef=useRef(null),tocAbortRef=useRef(null),tocNoticeTimer=useRef(null),currentTocFile=useRef(null);
  currentTocFile.current=tocFile;
  useEffect(()=>()=>{replacementSlot.current.cancel();txAbortRef.current?.abort();txAbortRef.current=null;tocAbortRef.current?.abort();tocAbortRef.current=null;if(tocNoticeTimer.current)clearTimeout(tocNoticeTimer.current);if(currentTocFile.current)destroyPdfDoc(currentTocFile.current);currentFiles.current.forEach(destroyPdfDoc);},[]);
  const [kbOutcomes,setKbOutcomes]=useState('');
  const [kbPoints,setKbPoints]=useState('');
  const [kbExtra,setKbExtra]=useState('');
  const [focusMode,setFocusMode]=useState('prioritize');
  const [kbKeepSafetyT1,setKbKeepSafetyT1]=useState(true);
  const [kbConcepts,setKbConcepts]=useState('');
  const [kbConceptAuto,setKbConceptAuto]=useState(false);
  // v19.2 (Decision 2 & Decision 3): Exam Trap mapping defaults ON during builds (omitting extra keys when no traps exist),
  // while empty [not stated in source] Study View worksheets default OFF so legacy saved KBs stay uncluttered.
  const [kbExamTraps,setKbExamTraps]=useState(true);
  const [kbTrapWorksheet,setKbTrapWorksheet]=useState(false);
  const [defaultSourceRoles,setDefaultSourceRoles]=useState(['rn']);
  const [sourceRoles,setSourceRoles]=useState({});
  const [kbPlateBridge,setKbPlateBridge]=useState(false);
  const [kbCapBridgeTier,setKbCapBridgeTier]=useState(true);
  const [kbView,setKbView]=useState('study');
  const noteTocStatus=msg=>{setTocNotice(msg);if(tocNoticeTimer.current)clearTimeout(tocNoticeTimer.current);tocNoticeTimer.current=setTimeout(()=>setTocNotice(''),3200);};
  const tocMatchInfo=useMemo(()=>tocReport?kbMatchTocNodes(tocReport.flat,tocQuery):{terms:[],matchedIds:new Set(),recommendedIds:new Set(),matchedTermsById:new Map()},[tocReport,tocQuery]);
  const tocSelection=useMemo(()=>tocReport?kbResolveTocSelectionRanges(tocReport.flat,tocSelectedIds,{padEnd:tocPadEnd?1:0,numPages:tocReport.numPages}):{ranges:[],formatted:'',pageCount:0,selectedNodes:[]},[tocReport,tocSelectedIds,tocPadEnd]);
  const {inspectPdfForSlice,autoSelectTocMatches,addTocFeatureNodes,applyTocSliceToStep1}=kbCreateTocHandlers({tocAbortRef,setTocOpen,setTocFile,setTocBusy,setTocErr,setTocShowPanel,setTocNotice,kbConcepts,kbPoints,kbOutcomes,tocQuery,setTocQuery,setTocReport,setTocSelectedIds,setTocExpandedIds,setTocFilterMatched,tocReport,noteTocStatus,tocFile,tocSelection,setFiles,setSourcePageRanges,setSourceRoles});
  // A Knowledge Base restored from persistence never ran through build()/importJSON(), so
  // nothing was selected and the detail pane sat on "Select a condition." after every reload.
  // v24.0: moved below memoized `view` to reuse view.conditions without a redundant kbFactView call.
  // v15.12: flashcard photos join PDFs and decks as a source type. They take a different
  // path — transcription first, then the same extractor — so they are filtered apart below
  // rather than handed to kbBuildSourceChunks, which would throw on them.
  // v16.7: input reset and drop completion invalidate their FileList before deferred React updates; capture the selected files during the event.
  // v21.8: auto-assign unambiguous textbook Bridge roles (Lehne/Porth/Jarvis) and Giddens concepts on Step 01 file drop; typeof guard keeps isolated FileList-lifetime tests pure.
  const addFiles=fl=>{const selected=Array.from(fl).filter(f=>/\.(pdf|pptx|jpe?g|png|webp|heic|heif)$/i.test(f.name));if(typeof kbInferUploadDropMeta==='function'&&selected.length){const meta=kbInferUploadDropMeta(selected,cardFileId);const rIds=Object.keys(meta.rolesById);if(rIds.length)setSourceRoles(p=>{const n={...p};for(const k of rIds)if(!n[k])n[k]=meta.rolesById[k];return n;});if(meta.concepts.length)setKbConcepts(prev=>kbMergeConceptInput(prev,meta.concepts));}setFiles(p=>[...p,...selected.filter(f=>!p.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))]);};
  const importJSON=file=>kbImportJsonWithEnv({kbConfirmReplace,replacementSlot,setBusy,K,setCourse,setExam,setKbQuarter,setKbAcuityTier,setKbExamBlock,setSelected,setKbConcepts,setKbConceptAuto,setKbExamTraps,setError,setWarnings,abortRef},file);
  const applySpiralMetaToKb=()=>{
    const q=kbNormalizeQuarter(kbQuarter),aq=kbNormalizeAcuityTier(kbAcuityTier),eb=kbNormalizeExamBlock(kbExamBlock);
    K.setKnowledgeBase(prev=>{
      const m={...(prev.metadata||{})};
      if(q)m.quarter=q;else delete m.quarter;
      if(aq)m.acuityTier=aq;else delete m.acuityTier;
      if(eb)m.examBlock=eb;else delete m.examBlock;
      return {...prev,metadata:m};
    });
    setKbSyncState({busy:false,msg:'Updated active KB spiral metadata'+(q?' ('+q+')':'')+'.',err:''});
  };
  const loadVaultKbListForBaseline=async()=>{
    setBaselineErr('');setBaselineMsg('');
    if(typeof SuiteVaultClient==='undefined'||!SuiteVaultClient.isHostedMode()||!SuiteVaultClient.isUnlocked()){
      setBaselineErr('Unlock the hosted Study Suite Vault (or pick a local .json KB file) to import Concept Baselines.');
      return;
    }
    setBaselineBusy(true);
    try{
      const list=await SuiteVaultClient.listKbs();
      setVaultKbs(Array.isArray(list)?list:[]);
      if(!list||!list.length)setBaselineMsg('No cloud KBs stored in Study Suite Vault yet.');
    }catch(e){setBaselineErr(e?.message||String(e));}
    finally{setBaselineBusy(false);}
  };
  const runBaselineImportFromKb=(srcKb,srcLabel='')=>{
    setBaselineErr('');
    const res=kbImportConceptBaselines(K.knowledgeBase,srcKb);
    if(!res.importedConcepts.length){
      setBaselineErr('No Concept Overview (entryRole: "concept") baseline nodes were found in '+(srcLabel||'that KB')+'.');
      return;
    }
    K.setKnowledgeBase(res.kb);
    setBaselineMsg(`Imported ${res.importedConcepts.length} concept baseline(s) (${res.importedConcepts.join(', ')}) · +${res.addedFacts} shared fact(s)${res.dedupedExemplarFacts?` · deduplicated ${res.dedupedExemplarFacts} repeated exemplar fact(s)`:''}.`);
  };
  const importBaselinesFromVaultKb=async(kbId,title)=>{
    setBaselineBusy(true);setBaselineErr('');setBaselineMsg('');
    try{
      const pulled=await SuiteVaultClient.pullKb(kbId);
      if(!pulled||!pulled.kb)throw new Error('Could not load cloud KB "'+kbId+'".');
      runBaselineImportFromKb(pulled.kb,title||kbId);
    }catch(e){setBaselineErr(e?.message||String(e));}
    finally{setBaselineBusy(false);}
  };
  const importBaselinesFromFile=e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    setBaselineErr('');setBaselineMsg('');
    if(f.size>KB_IMPORT_MAX_BYTES){setBaselineErr('KB file exceeds 25 MB limit.');e.target.value='';return;}
    const r=new FileReader();
    r.onload=ev=>{
      try{
        const parsed=JSON.parse(String(ev.target?.result||''));
        const normRes=kbNormalizeImported(parsed);
        runBaselineImportFromKb(normRes.kb,f.name);
      }catch(err){setBaselineErr(err?.message||String(err));}
    };
    r.readAsText(f);
    e.target.value='';
  };
  // v15.3 (Gemini's BUG-02, verified): both build and import REPLACE the whole KB, and
  // the persistence effect then overwrites IndexedDB — cross-session incremental building
  // silently destroyed prior work. This guard makes replacement explicit. True MERGE is
  // deliberately deferred: mergeLatteParts renumbers every fact id ("let factN=0"), which
  // would break registry links and exported artifacts — merge lands with content-derived
  // stable fact IDs.
  const kbConfirmReplace=(action)=>{
    const conds=(K.knowledgeBase.conditions||[]).length;
    if(!conds)return true;
    const nFacts=K.knowledgeBase.conditions.reduce((n,c)=>n+((c.facts||[]).length),0);
    return window.confirm(action+' will REPLACE the current Knowledge Base ('+conds+' condition'+(conds!==1?'s':'')+', '+nFacts+' fact'+(nFacts!==1?'s':'')+').\n\nExport it first if you want to keep it. Continue?');
  };
  // v21.9: receive 1-click syllabus/slide brief & checked lecture decks from 01 · Course Analyzer with conservative defaults.
  useEffect(()=>{
    if(!kbHandoff||!kbHandoff.sentAt||kbHandoff.sentAt===lastHandoffRef.current)return;
    lastHandoffRef.current=kbHandoff.sentAt;
    if(kbHandoff.course)setCourse(kbHandoff.course);
    if(kbHandoff.exam){setExam(kbHandoff.exam);setKbExamBlock(prev=>prev||kbHandoff.exam);}
    if(kbHandoff.concepts!=null)setKbConcepts(kbHandoff.concepts);
    setKbConceptAuto(true);setKbExamTraps(true);setFocusMode('prioritize');setKbKeepSafetyT1(true);
    if(kbHandoff.outcomes!=null)setKbOutcomes(kbHandoff.outcomes);
    if(kbHandoff.points!=null)setKbPoints(kbHandoff.points);
    if(kbHandoff.additionalContext!=null)setKbExtra(kbHandoff.additionalContext);
    if(Array.isArray(kbHandoff.files)&&kbHandoff.files.length)addFiles(kbHandoff.files);
    const lbl=[kbHandoff.course,kbHandoff.exam].filter(Boolean).join(' · ')||'Exam brief';
    setHandoffNotice('Synced from 01 · Course Analyzer ('+lbl+') — Focus set to Prioritize + Tier-1 safety floor'+(kbHandoff.pointCount?' · '+kbHandoff.pointCount+' atomic point(s)':'')+(kbHandoff.files?.length?' · '+kbHandoff.files.length+' file(s) added':'')+'.');
  },[kbHandoff]);
  // v15.12: hoisted out of build() — pass 1 logs to the same panel, and two copies would
  // drift. Identical behaviour, wider scope.
  const addLog=(m,t='')=>pushLog({m,t,ts:new Date().toLocaleTimeString()});
  // v15.12 pass 1. Deliberately a separate button from Build: transcription is the trust
  // boundary for everything downstream, so it gets its own step with its own review, rather
  // than disappearing inside a build that reports only fact counts.
  const transcribeCards=()=>kbTranscribeCardsWithEnv({files,cfg,txAbortRef,setTxBusy,setTxErr,setTxReviewed,addLog,txRuns,setTranscripts,currentFiles});
  // v15.14: tag each transcript with the photo it came from so cardMergeFaces can carry
  // `sources` into the source pointer. Shallow copy — the stored transcript is untouched.
  const cardChunks=useMemo(()=>cardMergeFaces(
    cardCurrentEntries(transcripts,files).filter(x=>x&&x.transcript).map(x=>({...x.transcript,_srcFile:x.file}))
  ),[transcripts,files]);
  // Instability is a property of the RUN, not of the transcript, so it is joined here on the
  // card key rather than threaded through cardMergeFaces.
  // v18.0 (review L10): the counts are kept apart (cardRunInstability) so the blocker names what actually happened.
  const cardUnstable=useMemo(()=>cardRunInstability(cardCurrentEntries(transcripts,files)),[transcripts,files]);
  // Partition ONCE. The review list, the Build gate and build()'s queue all read this, so the
  // panel can never disagree with what is actually extracted.
  const cardGate=useMemo(()=>{
    const rows=cardChunks.map(c=>({card:c,blockers:cardChunkBlockers(c,cardUnstable.get(c.key)||0),warnings:cardChunkWarnings(c)}));
    return{rows,buildable:rows.filter(r=>!r.blockers.length).map(r=>r.card),blocked:rows.filter(r=>r.blockers.length)};
  },[cardChunks,cardUnstable]);
  // v17.3: keyed by file identity rather than basename; two photos can share a name.
  const identityConflicts=useMemo(()=>{const ids=new Set(files.filter(cardIsImage).map(cardFileId));return Object.entries(transcripts).filter(([id,entry])=>ids.has(id)&&cardIdentityConflict(entry));},[transcripts,files]);
  const exportTranscripts=()=>downloadBlob(new Blob([JSON.stringify(kbBuildCardTranscriptsExport(cardChunks,transcripts,txReviewed,cardGate),null,2)],{type:'application/json'}),'card-transcripts-'+new Date().toISOString().slice(0,10)+'.json');
  const build=()=>kbBuildWithEnv({cfg,files,currentFiles,kbConfirmReplace,replacementSlot,setBusy,setError,setWarnings,setProg,setDiag,setLogs,setSelected,addLog,abortRef,kbConcepts,kbConceptAuto,kbExamTraps,kbPlateBridge,kbCapBridgeTier,kbKeepSafetyT1,defaultSourceRoles,sourceRoles,sourcePageRanges,kbOutcomes,kbPoints,kbExtra,focusMode,cardGate,chunkChars,overlapUnits,probeComposition,laneCount,verifyPass,course,exam,kbQuarter,kbAcuityTier,kbExamBlock,ownBuildKbRef,K});
  const exportDiag=()=>{if(diag)downloadBlob(new Blob([JSON.stringify(kbBuildExportDiag(diag,course,exam),null,2)],{type:'application/json'}),'LATTE-Extraction-Diagnostics-'+new Date().toISOString().slice(0,10)+'.json');};
  // v15.14: Build was gated only on busy/apiKey/files, so it was clickable mid-transcription
  // and clickable on cards nobody had looked at. Named conditions rather than one long
  // boolean, so the disabled button can say WHICH one is stopping it.
  const cardsNeedReview=cardChunks.length>0&&!txReviewed;
  const onlyCardSources=files.length>0&&!files.some(x=>!cardIsImage(x));
  // v19.0: block Build whenever any uploaded card image has not yet been transcribed, even alongside a PDF/PPTX or previously reviewed cards.
  const untranscribedCards=files.filter(cardIsImage).some(f=>!transcripts[cardFileId(f)]);
  // Covers both shapes: images loaded but not yet transcribed, and images transcribed but
  // none clearing the gate. Previously the first fell through to a thrown 'no readable source
  // chunks' after the click, which is a worse way to learn the same thing.
  const nothingToBuild=untranscribedCards||(onlyCardSources&&!cardGate.buildable.length);
  const buildBlocked=busy||txBusy||!cfg.apiKey||!files.length||cardsNeedReview||nothingToBuild;
  const buildLabel=busy?'Extracting…':txBusy?'Transcribing…':!cfg.apiKey?'Enter API Key'
    :!files.length?'Add Sources':cardsNeedReview?'Confirm the card numbers first'
    :nothingToBuild?(untranscribedCards?'Transcribe the cards first':cardChunks.length?'No card clears the gate':'Transcribe the cards first')
    :'Build Knowledge Base';
  // v18.4: the browser, Study view, validation and fact count read kbFactView, so medication, diagnostic and scoring-tool
  // entries are listed after the conditions.
  // v21.10 (Phase 4): defer full-KB Markdown serialization until export click instead of running renderKBMarkdown on every KB change.
  const kb=K.knowledgeBase,view=useMemo(()=>kbFactView(kb),[kb]),validation=useMemo(()=>validateLatteKnowledgeBase(view),[view]),facts=view.conditions.reduce((n,c)=>n+(c.facts||[]).length,0),sel=view.conditions.find(c=>c.id===selected),entries=view.conditions.length-(kb.conditions||[]).length;
  // v24.0: reuse memoized view.conditions when auto-selecting the first condition after load/replacement.
  useEffect(()=>{
    const conds=view.conditions;
    if(conds.length&&!conds.some(c=>c.id===selected))setSelected(conds[0].id);
  },[view,selected]);
  // v19.0: Step 6 deterministic Point-to-Fact Audit across active numberedPoints (0-fact uncovered points, [NONE]/invalid IDs, >2x median bleed suspects).
  const pointAudit=useMemo(()=>{
    if(typeof auditKbFacts!=='function'||!(view.conditions||[]).length)return null;
    // v19.0: exclude un-anchored derived entity facts from Step 6 audit, and only fall back to live kbPoints when the KB itself carries pointAnchors.
    const allFacts=(view.conditions||[]).flatMap(c=>(c.facts||[]).filter(f=>!f.derived||(Array.isArray(f.pointAnchors)&&f.pointAnchors.length>0)).map(f=>({...f,conditionName:c.name})));
    const hasPersistedPts=Array.isArray(kb.numberedPoints)&&kb.numberedPoints.length>0;
    const hasAnyAnchors=allFacts.some(f=>Array.isArray(f.pointAnchors)&&f.pointAnchors.length>0);
    const pts=hasPersistedPts?kb.numberedPoints:(hasAnyAnchors&&typeof parseAndNumberPoints==='function'?parseAndNumberPoints(kbPoints):[]);
    if(!pts.length||!allFacts.length)return null;
    const audit=auditKbFacts(pts,allFacts);
    const maxCount=Object.values(audit.countsByPoint).reduce((m,v)=>Math.max(m,v),0);
    return {...audit,numberedPoints:pts,maxCount,totalFacts:allFacts.length};
  },[kb,view,kbPoints]);
  // v17.3: the study view ran marked and DOMPurify inline on every render of this component,
  // which every App re-render triggers (API-key keystrokes, save-status ticks, tab switches).
  const conceptAudit=useMemo(()=>typeof auditKbConcepts==='function'&&(view.conditions||[]).length?auditKbConcepts(view):null,[view]);
  const trapAudit=useMemo(()=>typeof auditKbExamTraps==='function'&&(view.conditions||[]).length?auditKbExamTraps(view):null,[view]);
  const kbBridges=useMemo(()=>typeof kbDeriveConceptBridges==='function'&&(kb.conditions||[]).length?kbDeriveConceptBridges(kb):[],[kb]);
  const buildExportMd=()=>renderKBMarkdown(view,kbTrapWorksheet?{showEmptyTrapWorksheet:true}:undefined);
  const selTrapProj=useMemo(()=>sel&&typeof kbProjectExamTraps==='function'?kbProjectExamTraps(sel,kb,{showEmptyTrapWorksheet:kbTrapWorksheet}):null,[sel,kb,kbTrapWorksheet]);
  const selConceptMat=useMemo(()=>sel&&typeof kbProjectConceptMatrix==='function'?kbProjectConceptMatrix(sel,kb):null,[sel,kb]);
  // v21.10 (Phase 4): render selected condition via full view + onlyConditionId + showEmptyTrapWorksheet so sibling context (Twin Contrast Strips, Concept Matrices) and trap worksheet toggle apply in Study View.
  const selHtml=useMemo(()=>sel&&kbView==='study'?mdToSafeHtml(renderKBMarkdown(view,{showEmptyTrapWorksheet:kbTrapWorksheet,onlyConditionId:sel.id})):'',[view,sel,kbView,kbTrapWorksheet]);
  // v21.10 (Phase 4): memoize TOC tree projection so unrelated KB builder renders do not rebuild the full node projection.
  const tocProjection=useMemo(()=>tocReport?kbProjectTocView(tocReport,tocSelectedIds,tocExpandedIds,tocFilterMatched,tocMatchInfo,tocSelection):null,[tocReport,tocSelectedIds,tocExpandedIds,tocFilterMatched,tocMatchInfo,tocSelection]);
  const normDefRoles=kbNormalizeSourceRoles(defaultSourceRoles);
  const hasAnyBridgeRole=normDefRoles.some(r=>r!=='rn')||Object.values(sourceRoles).some(r=>kbNormalizeSourceRoles(r).some(x=>x!=='rn'));
  const hasCustomPerFileRoles=files.length>0&&files.some(f=>kbNormalizeSourceRoles(sourceRoles[cardFileId(f)]||normDefRoles).join(',')!==normDefRoles.join(','));
  // v17.0: intake, extraction controls, processing status and knowledge review used to be
  // one vertical stack, so the built Knowledge Base opened below several screens of
  // configuration. Controls now sit in the setup column and everything the build produces —
  // status, transcript review, diagnostics and the browser — owns the larger results surface.
  return <Workbench
    setupLabel="Knowledge Base sources and extraction settings"
    resultsLabel="Knowledge Base build status and contents"
    setup={<>
      <Step n="01" title="Sources" note={files.length?files.length+(files.length===1?' file':' files'):'none yet'} lede="PDFs and PPTX decks are read as text. Flashcard photos have no text layer, so they are transcribed first and reviewed before they become facts.">
    <div role="button" tabIndex={0} aria-label="Add PDF, PPTX, or flashcard image source files" onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fileRef.current?.click();}}} className="upload-zone" onClick={()=>fileRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files)}}><h3>Drop PDF, PPTX, or flashcard photos</h3><p>Large sources are processed in page or slide chunks; successful chunks are retained even if another chunk fails. Flashcard photos are transcribed first, and you review the transcript before it becomes facts.</p><input aria-label="Source files" ref={fileRef} type="file" multiple accept=".pdf,.pptx,.jpg,.jpeg,.png,.webp,.heic,.heif" style={{display:'none'}} onChange={e=>{addFiles(e.target.files);e.target.value=''}}/></div>
    {files.length>0&&<div style={{marginTop:8}}>{files.map((f,i)=>{const fid=cardFileId(f),fRoles=kbNormalizeSourceRoles(sourceRoles[fid]||normDefRoles),isPdf=/\.pdf$/i.test(f.name||'')||f.type==='application/pdf',rawSlice=isPdf?(sourcePageRanges[fid]||''):'',parsedSlice=rawSlice?kbParsePageRanges(rawSlice):null,isQb=kbIsPracticeQBankFile(f);return <div className="file-chip" key={cardFileId(f)} style={{flexWrap:'wrap'}}><div className={'f-icon '+getExt(f.name)}>{getExt(f.name)}</div><span className="f-name">{f.name}</span>{isQb&&<span style={{fontSize:10.5,padding:'1px 6px',borderRadius:4,border:'1px solid var(--warning-border)',background:'var(--warning-bg)',color:'var(--accent-warm)',fontWeight:600}} title="Practice Q-Bank — questions & rationales belong in 05 · NCLEX Extract (Split Q&A)">Q-Bank → 05 · NCLEX Extract</span>}<span className="f-size">{formatSize(f.size)}</span>{isPdf&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'1px 7px',minHeight:22}} title="Inspect PDF Table of Contents and choose exact sections to slice (0 API calls)" onClick={()=>inspectPdfForSlice(f)}>✂ Slice / TOC</button>}<button className="f-rm" aria-label={'Remove source '+f.name} onClick={()=>{destroyPdfDoc(f);currentFiles.current=currentFiles.current.filter(x=>cardFileId(x)!==fid);txAbortRef.current?.abort();if(busy)abortRef.current?.abort();setTranscripts(p=>{const n={...p};delete n[cardFileId(f)];return n;});setTxReviewed(false);setSourceRoles(p=>{const n={...p};delete n[fid];return n;});setSourcePageRanges(p=>{const n={...p};delete n[fid];return n;});setFiles(currentFiles.current);}}>×</button><div role="group" aria-label={'Source roles for '+f.name} style={{width:'100%',display:'flex',flexWrap:'wrap',gap:'4px 6px',paddingTop:5,marginTop:2,borderTop:'1px solid var(--border)'}}>{KB_SOURCE_ROLES.map(([rv,rl])=>{const checked=fRoles.includes(rv);return <label key={rv} title={KB_SOURCE_ROLE_GUIDE[rv]} style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11,padding:'1px 6px',borderRadius:4,border:'1px solid '+(checked?'var(--blue-line)':'var(--border)'),background:checked?'var(--blue-tint)':'var(--bg-deep)',color:checked?'var(--blue-deep)':'var(--text-dim)',cursor:'pointer',fontWeight:checked?600:400}}><input type="checkbox" aria-label={rl+' role for '+f.name} checked={checked} onChange={()=>setSourceRoles(p=>({...p,[fid]:kbToggleSourceRole(p[fid]||normDefRoles,rv)}))} style={{accentColor:'var(--accent)',margin:0}}/><span>{rl}</span></label>;})}</div>{isPdf&&<div style={{width:'100%',display:'flex',alignItems:'center',gap:6,flexWrap:'wrap',paddingTop:5,marginTop:3,borderTop:'1px dashed var(--border)'}}><span style={{fontSize:11,color:'var(--text-dim)',fontWeight:600}}>Page slice:</span><input type="text" aria-label={'Page slice for '+f.name} value={rawSlice} onChange={e=>setSourcePageRanges(p=>({...p,[fid]:e.target.value}))} placeholder="All pages (or e.g. 512-520, 531-536)" style={{flex:1,minWidth:170,fontSize:11.5,padding:'2px 7px',height:24,fontFamily:'var(--font-mono)'}}/>{parsedSlice&&(parsedSlice.invalid.length>0||!parsedSlice.ranges.length?<span style={{fontSize:11,color:'var(--accent-red)',fontWeight:600}}>Invalid range</span>:<span style={{fontSize:11,color:'var(--accent-green)',fontFamily:'var(--font-mono)'}}>{parsedSlice.pageCount} pp. ({parsedSlice.formatted})</span>)}{rawSlice&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'1px 6px',minHeight:22}} onClick={()=>setSourcePageRanges(p=>{const n={...p};delete n[fid];return n;})}>All pages</button>}</div>}</div>;})}</div>}
    {files.some(kbIsPracticeQBankFile)&&(()=>{const qbList=files.filter(kbIsPracticeQBankFile);return <div className="tip-banner" style={{marginTop:8,fontSize:11.5,lineHeight:1.45,display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}><span>ⓘ <b>{qbList.length} Practice Q-Bank PDF{qbList.length!==1?'s':''}</b> detected (<i>Davis</i>, <i>Saunders Q&amp;A</i>, <i>LaCharity PDA</i>) — use <b>05 · NCLEX Extract</b> for question extraction.</span><button type="button" className="btn-ghost" disabled={busy} style={{fontSize:11,padding:'2px 8px',minHeight:22}} onClick={()=>kbRemoveFileSubset({targetFiles:qbList,cardFileId,destroyPdfDoc,currentFiles,setSourceRoles,setSourcePageRanges,setFiles})}>Remove Q-banks ({qbList.length})</button></div>;})()}
    <div className="field-block" style={{marginTop:10,padding:'9px 11px',borderRadius:'var(--radius)',border:'1px solid var(--border)',background:'var(--bg-deep)'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap',marginBottom:5}}>
        <span style={{fontSize:12,fontWeight:600,color:'var(--text-bright)'}}>Source roles <span className="badge-opt">select one or more</span></span>
        {hasCustomPerFileRoles&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px',minHeight:24}} onClick={()=>setSourceRoles({})}>Apply to all {files.length} files</button>}
      </div>
      <div style={{fontSize:11.5,color:'var(--text-dim)',marginBottom:7,lineHeight:1.45}}>Check one or more lenses for combined packets/chapters, or customize individual files above (dropping from your <code>concept sort</code> library auto-tags <b>Lehne</b> = Pharm Bridge, <b>Porth</b> = Patho Bridge, <b>Jarvis</b> = Exam Bridge, and keeps <b>Giddens</b>, <b>Saunders</b>, <b>McCuistion</b> &amp; <b>Klimek</b> on RN Core).</div>
      {KB_SOURCE_ROLES.map(([rv,rl],idx)=>{const checked=normDefRoles.includes(rv);return <label key={rv} style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:idx?7:0}}>
        <input type="checkbox" aria-label={'Default source role: '+rl} checked={checked} onChange={()=>setDefaultSourceRoles(p=>kbToggleSourceRole(p,rv))} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span style={{lineHeight:1.45}}><b style={{color:checked?'var(--blue-deep)':'var(--text-bright)'}}>{rl}</b> — <span style={{color:'var(--text-dim)'}}>{KB_SOURCE_ROLE_GUIDE[rv]}</span></span>
      </label>;})}
    </div>
    <div className="form-grid" style={{margin:'12px 0 10px'}}><div className="field-block"><label htmlFor="kb-course">Course <span className="badge-opt">optional</span></label><input id="kb-course" type="text" value={course} onChange={e=>setCourse(e.target.value)} placeholder="Course name"/></div><div className="field-block"><label htmlFor="kb-exam">Exam / unit <span className="badge-opt">optional</span></label><input id="kb-exam" type="text" value={exam} onChange={e=>setExam(e.target.value)} placeholder="Exam or unit name"/></div></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:8,marginBottom:10}}>
      <div className="field-block" style={{marginBottom:0}}><label htmlFor="kb-quarter" style={{fontSize:11.5}}>Quarter <span className="badge-opt">spiral</span></label><input id="kb-quarter" type="text" value={kbQuarter} onChange={e=>setKbQuarter(e.target.value)} placeholder="2027-Q1"/></div>
      <div className="field-block" style={{marginBottom:0}}><label htmlFor="kb-acuity" style={{fontSize:11.5}}>Acuity tier</label><select id="kb-acuity" value={kbAcuityTier} onChange={e=>setKbAcuityTier(e.target.value)}><option value="">Auto / none</option>{KB_ACUITY_TIERS.map(t=><option key={t} value={t}>{t}</option>)}</select></div>
      <div className="field-block" style={{marginBottom:0}}><label htmlFor="kb-exam-block" style={{fontSize:11.5}}>Exam block</label><input id="kb-exam-block" type="text" value={kbExamBlock} onChange={e=>setKbExamBlock(e.target.value)} placeholder="Exam 1"/></div>
    </div>
    {(kb.conditions||[]).length>0&&<div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',marginBottom:10}}>
      <button type="button" className="btn-secondary" style={{fontSize:11,padding:'3px 9px'}} onClick={applySpiralMetaToKb}>Tag active KB with Quarter / Acuity</button>
      <details style={{flex:1,minWidth:200}}>
        <summary style={{cursor:'pointer',fontSize:11.5,color:'var(--accent)',fontWeight:600}}>♻ Import Concept Baselines from prior KB</summary>
        <div style={{marginTop:6,padding:'7px 9px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-deep)',fontSize:11.5}}>
          <div style={{color:'var(--text-dim)',marginBottom:6}}>Copy parent Concept Overview shared baselines from a prior quarter without duplicating facts across sibling exemplars.</div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
            <button type="button" className="btn-secondary" disabled={baselineBusy} style={{fontSize:11,padding:'3px 8px'}} onClick={loadVaultKbListForBaseline}>{baselineBusy?'Loading…':'☁ Browse Vault KBs'}</button>
            <button type="button" className="btn-secondary" disabled={baselineBusy} style={{fontSize:11,padding:'3px 8px'}} onClick={()=>baselineFileRef.current?.click()}>📂 Pick prior KB .json</button>
            <input ref={baselineFileRef} type="file" accept=".json" style={{display:'none'}} onChange={importBaselinesFromFile}/>
          </div>
          {vaultKbs.length>0&&<div style={{marginTop:6,display:'flex',flexDirection:'column',gap:4,maxHeight:130,overflowY:'auto'}}>
            {vaultKbs.map(vk=><div key={vk.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,padding:'3px 6px',borderRadius:4,border:'1px solid var(--border)',background:'var(--bg-card)'}}>
              <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{vk.label?.title||vk.id}</span>
              <button type="button" className="btn-secondary" disabled={baselineBusy} style={{fontSize:10.5,padding:'2px 7px'}} onClick={()=>importBaselinesFromVaultKb(vk.id,vk.label?.title||vk.id)}>Import Baselines</button>
            </div>)}
          </div>}
          {baselineErr&&<div style={{color:'var(--accent-red)',marginTop:5}}>⚠ {baselineErr}</div>}
          {baselineMsg&&<div style={{color:'var(--accent-green)',marginTop:5}}>✓ {baselineMsg}</div>}
        </div>
      </details>
    </div>}
    <div className="field-block" style={{marginBottom:6}}>
      <label htmlFor="kb-concepts">Overarching concept(s) <span className="badge-opt">optional · concept curriculum</span></label>
      <input id="kb-concepts" type="text" value={kbConcepts} onChange={e=>setKbConcepts(e.target.value)} placeholder="e.g. Perfusion, Gas Exchange, Intracranial Regulation"/>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:7}}>
        <input type="checkbox" checked={kbConceptAuto} onChange={e=>setKbConceptAuto(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Auto-detect overarching concepts from source <span className="badge-opt">Giddens / Elsevier</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.45}}>Anchors a master Concept Overview first, keeps Patho (P) as each exemplar&apos;s bridge, routes shared nursing care to the parent concept so exemplars hold only deltas, and flags priority differentiators.</div>
        </span>
      </label>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:8}}>
        <input id="kb-exam-traps" type="checkbox" checked={kbExamTraps} onChange={e=>setKbExamTraps(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Map HESI/ATI Exam Traps (Twin, Slope, Action Split, Hold &amp; Monitor, Never-Click) <span className="badge-opt">default on · zero extra keys if none</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.45}}>Tags source-supported twin contrasts, trajectory/pseudo-improvement slopes, bedside-first vs. ordered rescue sequences, hold rules + dynamic monitors, and 4-part Never-Click traps to assemble a 5-line Exam Trap Block per condition.</div>
        </span>
      </label>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:8}}>
        <input id="kb-plate-bridge" type="checkbox" checked={kbPlateBridge} onChange={e=>setKbPlateBridge(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Tag NP Mechanism / Provider Bridge facts <span className="badge-opt">P-LATE · zero hallucination</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.45}}>Preserves source-quoted neurohormonal, receptor-level, and physical-exam differential nuances in collapsible NP Bridge sections while keeping downstream RN exam generators clean by default.</div>
        </span>
      </label>
      {(kbPlateBridge||hasAnyBridgeRole)&&<label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text-dim)',cursor:'pointer',marginTop:6,marginLeft:22}}>
        <input id="kb-cap-bridge-tier" type="checkbox" checked={kbCapBridgeTier} onChange={e=>setKbCapBridgeTier(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Cap non-safety NP Bridge facts at Tier 2 <span className="badge-opt">keeps RN safety/thresholds at Tier 1</span></span>
      </label>}
    </div>
      </Step>
      {files.some(cardIsImage)&&<Step n="02" title="Flashcard transcription" note={cardChunks.length?cardChunks.length+' transcribed':'not run'} lede="Pass 1 reads each card photo into verbatim text. Nothing downstream ever sees the photo again — every fact, quote and citation is grounded against this transcript, so a number misread here is verified flawlessly against the wrong text. The transcript review is on the right.">
      <div style={{display:'flex',gap:8,alignItems:'flex-end',flexWrap:'wrap',marginBottom:10}}>
        <div className="field-block" style={{marginBottom:0}}>
          <label htmlFor="kb-runs" style={{fontSize:12}}>Runs per card</label>
          <NumberInput id="kb-runs" type="number" min={1} max={3} step={1} value={txRuns} onChange={e=>setTxRuns(Math.max(1,Math.min(3,Number(e.target.value)||1)))} style={{width:80}}/>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>2+ transcribes each card twice and flags anything that changed between identical runs. Costs a call per run.</div>
        </div>
        <button className="btn-primary" style={{flex:1,minWidth:160}} disabled={txBusy||!cfg.apiKey} onClick={transcribeCards}>
          {txBusy?'Transcribing…':'Transcribe '+files.filter(cardIsImage).length+' card image(s)'}
        </button>
        {txBusy&&<button className="btn-danger" onClick={()=>txAbortRef.current?.abort()}>Cancel</button>}{identityConflicts.map(([id,e])=><details key={id} className="error-banner"><summary>{e.file}: card identity disagrees or comparison is incomplete. Re-transcribe before building this card.</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(e.runs,null,2)}</pre></details>)}
        {cardChunks.length>0&&<button className="btn-secondary" onClick={exportTranscripts}>Export JSON</button>}
      </div>
      <div style={{fontSize:12,color:'var(--accent)'}}>Transcribe: {cfg.forTool('cardTranscribe').model} · {cfg.forTool('cardTranscribe').level}</div>
      {txErr&&<div className="error-banner" style={{marginTop:10}}>⚠ {txErr}</div>}
      </Step>}
      <Disclose summary="Textbook TOC & section slicer" open={tocOpen} onToggle={e=>setTocOpen(e.currentTarget.open)} note={tocBusy?'scanning…':tocReport?(tocSelection.pageCount?tocSelection.pageCount+' pp. selected':tocReport.flat.length+' headings'):'local · 0 API calls'}>
        <p className="sect-lede">Inspect any master or chapter PDF locally (Giddens, Porth/Norris, Jarvis &amp; Eckhardt, McCuistion, Lehne/Rosenthal &amp; Burchum, Saunders/Silvestri, Mark Klimek) with zero API calls. Match your exam topics to exact start-to-finish sections, copy the <code>Ctrl + P</code> Custom Pages range, or send the sliced PDF straight to Step 01 so Build reads only those pages.</p>
        <div role="button" tabIndex={0} aria-label="Choose a textbook PDF to inspect its Table of Contents" onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tocFileRef.current?.click();}}} className="upload-zone" style={{padding:'12px 14px',marginBottom:8}} onClick={()=>tocFileRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=Array.from(e.dataTransfer.files||[]).find(x=>/\.pdf$/i.test(x.name||'')||x.type==='application/pdf');if(f)inspectPdfForSlice(f);}}>
          <h3 style={{fontSize:13,marginBottom:3}}>{tocFile?'📄 '+tocFile.name:'Drop or choose a textbook PDF to inspect'}</h3>
          <p style={{fontSize:11.5,margin:0}}>{tocReport?`${tocReport.numPages} PDF pages · ${tocReport.flat.length} TOC entries · Suggested lens: ${tocReport.suggestedRole?.badge||'RN Core'}`:'Reads embedded PDF bookmarks (or front-matter Contents pages) right in your browser — nothing is uploaded.'}</p>
          <input aria-label="Textbook PDF for TOC inspection" ref={tocFileRef} type="file" accept=".pdf,application/pdf" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0];if(f)inspectPdfForSlice(f);e.target.value='';}}/>
        </div>
        {files.some(f=>/\.pdf$/i.test(f.name||'')||f.type==='application/pdf')&&<div style={{display:'flex',gap:5,flexWrap:'wrap',marginBottom:8}}>
          <span style={{fontSize:11,color:'var(--text-dim)',alignSelf:'center'}}>From Step 01:</span>
          {files.filter(f=>/\.pdf$/i.test(f.name||'')||f.type==='application/pdf').map(f=><button key={cardFileId(f)} type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px',minHeight:22}} onClick={()=>inspectPdfForSlice(f)}>Inspect {f.name}</button>)}
        </div>}
        <div className="field-block" style={{marginBottom:8}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap',marginBottom:4}}>
            <label htmlFor="kb-toc-query" style={{fontSize:12,margin:0}}>Exam topics, exemplars, or drug classes <span className="badge-opt">optional</span></label>
            {(kbConcepts.trim()||kbPoints.trim()||kbOutcomes.trim())&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'1px 6px',minHeight:22}} onClick={()=>{const merged=[kbConcepts,kbPoints,kbOutcomes].map(s=>String(s||'').trim()).filter(Boolean).join('\n');setTocQuery(merged);if(tocReport)autoSelectTocMatches(merged);}}>↳ Pull from Concepts / Focus</button>}
          </div>
          <textarea id="kb-toc-query" rows={2} value={tocQuery} onChange={e=>setTocQuery(e.target.value)} placeholder="e.g. Heart Failure, Loop Diuretics, Cardiac Glycosides, Abnormal Findings"/>
          {tocReport&&tocQuery.trim()&&<div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap',marginTop:5}}>
            <span style={{fontSize:11.5,color:tocMatchInfo.recommendedIds.size?'var(--accent-green)':'var(--text-dim)'}}>{tocMatchInfo.recommendedIds.size?`${tocMatchInfo.recommendedIds.size} exact section(s) matched (${tocMatchInfo.matchedIds.size} total hits)`:'No TOC heading matched those terms yet'}</span>
            {tocMatchInfo.recommendedIds.size>0&&<button type="button" className="btn-secondary" style={{fontSize:11,padding:'2px 8px'}} onClick={()=>autoSelectTocMatches()}>🎯 Select {tocMatchInfo.recommendedIds.size} match(es)</button>}
          </div>}
        </div>
        <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:tocReport?9:2}}>
          <input id="kb-toc-pad" type="checkbox" checked={tocPadEnd} onChange={e=>setTocPadEnd(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
          <span>Pad section ends by +1 PDF page <span className="badge-opt">catches shared mid-page endings</span></span>
        </label>
        {tocReport&&<div style={{padding:'8px 10px',borderRadius:'var(--radius)',border:'1px solid var(--border)',background:'var(--bg-deep)',fontSize:12}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap'}}>
            <span style={{fontWeight:600,color:'var(--text-bright)'}}>Ctrl+P Custom Pages:</span>
            <span style={{fontSize:11.5,color:'var(--text-dim)'}}>{tocSelection.pageCount} of {tocReport.numPages} pp.</span>
          </div>
          <div style={{fontFamily:'var(--font-mono)',fontSize:12,color:tocSelection.formatted?'var(--accent)':'var(--text-dim)',margin:'4px 0 7px',wordBreak:'break-word'}}>{tocSelection.formatted||'(check sections in the TOC tree on the right)'}</div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
            <button type="button" className="btn-secondary" style={{fontSize:11.5,padding:'3px 9px'}} disabled={!tocSelection.formatted} onClick={()=>{copyText(tocSelection.formatted);noteTocStatus('✓ Copied Ctrl+P pages: '+tocSelection.formatted);}}>📋 Copy Ctrl+P Pages</button>
            <button type="button" className="btn-primary" style={{fontSize:11.5,padding:'3px 10px'}} disabled={!tocSelection.ranges.length} onClick={()=>applyTocSliceToStep1({applyRole:true})}>➕ Send Sliced PDF to Step 01</button>
            {!tocShowPanel&&<button type="button" className="btn-ghost" style={{fontSize:11.5,padding:'3px 8px'}} onClick={()=>setTocShowPanel(true)}>Show TOC Tree</button>}
          </div>
          {tocNotice&&<div style={{fontSize:11.5,color:'var(--accent-green)',marginTop:6,fontWeight:600}}>{tocNotice}</div>}
        </div>}
      </Disclose>
      <Disclose summary="Focus context" note={focusMode==='scope'?'scope · lossy':(kbOutcomes||kbPoints||kbExtra)?'set':'not set'}>
        <p className="sect-lede">Tailors extraction when a source covers more than your exam does. Leave blank to extract everything at normal priority.</p>
      <div className="segmented-control" role="group" aria-label="Extraction focus mode" style={{marginBottom:12}}>
        {[{id:'prioritize',t:'Prioritize',d:'Extract everything · off-topic → Tier 3'},{id:'scope',t:'Scope',d:'Skip off-topic content entirely'}].map(m=>
          <button key={m.id} aria-pressed={focusMode===m.id} onClick={()=>setFocusMode(m.id)} >
            <div style={{fontSize:12,fontWeight:600,color:focusMode===m.id?'var(--text-bright)':'var(--text-dim)'}}>{m.t}</div>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>{m.d}</div>
          </button>)}
      </div>
      {focusMode==='prioritize'&&<label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:10}}>
        <input id="kb-keep-safety-t1" type="checkbox" checked={kbKeepSafetyT1} onChange={e=>setKbKeepSafetyT1(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Preserve Tier 1 floor on drugs, doses &amp; safety thresholds <span className="badge-opt">conservative</span></span>
      </label>}
      {focusMode==='scope'&&<div className="tip-banner" style={{marginBottom:11,fontSize:12,lineHeight:1.5}}>⚠ Scope mode is lossy and permanent. Content skipped here never enters the Knowledge Base, so no downstream tool can recover it — you would need to rebuild. Prefer Prioritize unless the off-topic material is large enough to be worth the tokens.</div>}
      <div className="field-block" style={{marginBottom:8}}>
        <label htmlFor="kb-outcomes" style={{fontSize:12}}>Outcomes <span className="badge-opt">optional</span></label>
        <textarea id="kb-outcomes" rows={3} value={kbOutcomes} onChange={e=>setKbOutcomes(e.target.value)} placeholder={"1. Describe nursing care for the burn patient across all phases\n2. Identify infection control precautions for integumentary disorders"}/>
      </div>
      <div className="field-block" style={{marginBottom:8}}>
        <label htmlFor="kb-points" style={{fontSize:12}}>Points <span className="badge-opt">optional</span></label>
        <textarea id="kb-points" rows={3} value={kbPoints} onChange={e=>setKbPoints(e.target.value)} placeholder={"\u2022 Parkland formula\n\u2022 Herpes zoster staffing restrictions\n\u2022 ABCDs of melanoma screening"}/>
      </div>
      <div className="field-block">
        <label htmlFor="kb-context" style={{fontSize:12}}>Additional Context <span className="badge-opt">optional</span></label>
        <textarea id="kb-context" rows={2} value={kbExtra} onChange={e=>setKbExtra(e.target.value)} placeholder="e.g. 'Only Ch. 61–63 are on this exam' or 'Skip the pediatric sections'"/>
      </div>
      </Disclose>
      <Disclose summary="Extraction settings" note={(verifyPass?'audit on':'audit off')+' · '+Math.round(chunkChars/1000)+'k'+(laneCount>1?' · 2 lanes':'')}>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:10}}>
        <input type="checkbox" checked={verifyPass} onChange={e=>setVerifyPass(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Second-pass omission audit <span className="badge-opt">recommended</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.5}}>Re-reads each chunk against what was extracted and recovers what the first pass missed. Roughly doubles build time and token use. Recovered facts are discarded automatically unless their verbatim quote is found in the source.</div>
        </span>
      </label>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:10}}>
        <input type="checkbox" checked={probeComposition} onChange={e=>setProbeComposition(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Page composition probe <span className="badge-opt">benchmark</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.5}}>Counts images, vector paths and text runs per page while the file is read, for the v16 multimodal benchmark. Measurement only — nothing routes on it and no page is sent anywhere. It adds a pass over each page's operator list, so leave it off for routine builds of long books.</div>
        </span>
      </label>
      <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginBottom:10}}>
        <input type="checkbox" checked={laneCount>1} onChange={e=>setLaneCount(e.target.checked?2:1)} style={{accentColor:'var(--accent)',marginTop:2}}/>
        <span>Two parallel lanes <span className="badge-opt">default · faster</span>
          <div style={{fontSize:12,color:'var(--text-dim)',marginTop:2,lineHeight:1.5}}>Runs two chunks at once so a long source finishes in roughly half the time while keeping original page order. Enabled by default; uncheck on a free-tier key that already hits rate limits. The smaller 15,000-character default makes about twice as many calls per build; two lanes offset that.</div>
        </span>
      </label>
      <div className="form-grid">
        <div className="field-block"><label htmlFor="kb-chunk-size" style={{fontSize:12}}>Chunk size (characters)</label><NumberInput id="kb-chunk-size" type="number" min={6000} max={120000} step={1000} value={chunkChars} onChange={e=>setChunkChars(Math.max(6000,Math.min(120000,Number(e.target.value)||KB_DEFAULT_CHUNK_CHARS)))}/><div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>Smaller = more thorough per page, more calls. About {Math.max(1,Math.round(chunkChars/2000))} textbook page(s) per chunk at ~2,000 characters a page. Oversized chunks split automatically on truncation.</div><div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>Default lowered to 15,000 in v18.4: smaller chunks capture boxes and tables more reliably.</div></div>
        <div className="field-block"><label htmlFor="kb-overlap" style={{fontSize:12}}>Overlap (pages/slides)</label><NumberInput id="kb-overlap" type="number" min={0} max={5} step={1} value={overlapUnits} onChange={e=>setOverlapUnits(Math.max(0,Math.min(5,Number(e.target.value)||0)))}/><div style={{fontSize:12,color:'var(--text-dim)',marginTop:3}}>Carries trailing pages into the next chunk so content on a seam keeps its context. Duplicates are merged.</div></div>
      </div>
      </Disclose>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={buildBlocked} onClick={build}>{buildLabel}</button>
        {busy&&<button className="btn-danger" onClick={()=>abortRef.current?.abort()}>Cancel</button>}
      </div>
      <div className="act-row">
        <button className="btn-secondary" onClick={()=>importRef.current?.click()}>Import JSON</button>
        <input aria-label="Import Knowledge Base JSON" ref={importRef} type="file" accept=".json,application/json" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0];if(f)importJSON(f);e.target.value='';}}/>
      </div>
      <p className="act-note">Extract: {cfg.forTool('knowledge').model} · {cfg.forTool('knowledge').level}{verifyPass?` — Audit: ${cfg.forTool('knowledgeAudit').model} · ${cfg.forTool('knowledgeAudit').level}`:''} <span style={{color:'var(--text-dim)'}}>({cfg.autoProfile?'auto profile':'manual toggle'})</span></p>
    </>}
  >
    {K.persistenceError&&<div className="error-banner"><span>⚠</span><div>{K.persistenceError}</div></div>}
    {handoffNotice&&<div className="tip-banner" role="status" style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:10,color:'var(--accent-green)'}}><span>✓ {handoffNotice}</span><button type="button" className="btn-ghost" style={{fontSize:11,padding:'1px 7px',minHeight:22}} onClick={()=>setHandoffNotice('')}>Dismiss</button></div>}
    {K.recoveryChoices?.length>0&&<div className="card"><p>Saving is paused while these copies are preserved. Choose a saved copy, or import/build a replacement and use the current workspace. The saved copies are archived before saving resumes.</p><button className="btn-secondary" onClick={()=>K.chooseRecovery(-1)}>Use current workspace</button>{K.recoveryChoices.map((record,index)=>record.recoveryError?<div key={index}><strong>Unreadable saved copy {index+1}</strong> · {record.storageKey}<p>{record.recoveryError}</p>{typeof record.raw==='string'&&<><button className="btn-ghost" onClick={()=>downloadBlob(new Blob([record.raw],{type:'text/plain'}),'LATTE-Knowledge-Base-recovery-'+(index+1)+'-raw.txt')}>Export raw copy</button><details><summary>Inspect raw copy</summary><pre style={{whiteSpace:'pre-wrap',maxHeight:240,overflow:'auto'}}>{record.raw}</pre></details></>}</div>:<div key={index}><strong>Saved copy {index+1}</strong> · {(record.kb?.conditions||[]).length} conditions <button className="btn-ghost" onClick={()=>downloadBlob(new Blob([JSON.stringify(record.kb||EMPTY_LATTE_KB,null,2)],{type:'application/json'}),'LATTE-Knowledge-Base-recovery-'+(index+1)+'.json')}>Export copy</button><button className="btn-ghost" onClick={()=>K.chooseRecovery(index)}>Use this copy</button><details onToggle={e=>{const isOpen=e.currentTarget.open;setOpenRecovery(p=>p[index]===isOpen?p:{...p,[index]:isOpen});}}><summary>Inspect copy</summary>{openRecovery[index]&&<pre style={{whiteSpace:'pre-wrap',maxHeight:240,overflow:'auto'}}>{JSON.stringify(record.kb||EMPTY_LATTE_KB,null,2)}</pre>}</details></div>)}</div>}
    {busy&&<RunStatus label="Knowledge Base extraction" value={prog} detail={logs.length?('['+logs[logs.length-1].ts+'] '+logs[logs.length-1].m):'Starting…'}/>}
    {error&&<div className="error-banner" style={{marginTop:10}}>⚠ {error}</div>}{warnings.length>0&&<div className="tip-banner" style={{marginTop:10}}>Build notices ({warnings.length}): {warnings.slice(0,3).join(' · ')}{warnings.length>3?' …':''}</div>}
    {/* v16.7: a failed first build has no KB browser, but its quarantined response must remain downloadable. */}
    {diag&&diag.buildStatus==='failed'&&!(kb.conditions||[]).length&&<div className="tip-banner" style={{marginTop:10}}>
      Extraction diagnostics: {diag.chunks.length} failed chunk(s). {kbQuoteCheckSummary(diag).text}
      <button className="btn-secondary" style={{marginLeft:8}} onClick={exportDiag}>Export failed-build diagnostics</button>
    </div>}
    {tocShowPanel&&(tocBusy||tocErr||tocReport)&&<Panel title="Textbook TOC & section slicer" className="fade-up" actions={<div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>{tocNotice&&<span style={{fontSize:11.5,color:'var(--accent-green)',fontWeight:600}}>{tocNotice}</span>}{tocBusy&&<button type="button" className="btn-danger" style={{fontSize:11.5,padding:'2px 8px'}} onClick={()=>tocAbortRef.current?.abort()}>Cancel</button>}<button type="button" className="btn-ghost" style={{fontSize:11.5,padding:'2px 8px'}} onClick={()=>setTocShowPanel(false)}>Hide</button></div>}>
      {tocBusy&&<RunStatus label="Inspecting PDF Table of Contents" value={100} caption="Local · 0 API calls" detail={'Reading bookmarks and page boundaries from '+(tocFile?.name||'PDF')+'…'}/>}
      {tocErr&&<div className="error-banner" style={{marginBottom:tocReport?10:0}}>⚠ {tocErr}</div>}
      {tocReport&&tocProjection&&(()=>{
        const {selSet,expSet,hasAbnormal,hasPharmBoxes,hasKeySummaries,visibleNodes,savedPct,featBadge}=tocProjection;
        return <>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap',marginBottom:9,fontSize:12}}>
            <div>
              <strong style={{color:'var(--text-bright)'}}>{tocReport.fileName}</strong>
              <span style={{color:'var(--text-dim)'}}> · {tocReport.numPages.toLocaleString()} PDF pages · {tocReport.source==='outline'?`Embedded bookmarks (${tocReport.flat.length})`:tocReport.source==='printed-toc'?`Printed TOC scan (${tocReport.flat.length} entries · offset ${tocReport.tocOffset>=0?'+'+tocReport.tocOffset:tocReport.tocOffset})`:'No bookmarks found'}</span>
            </div>
            <span style={{fontSize:11.5,padding:'2px 8px',borderRadius:999,border:'1px solid var(--blue-line)',background:'var(--blue-tint)',color:'var(--blue-deep)',fontWeight:600}} title={tocReport.suggestedRole?.reason||''}>Suggested Step 01 lens: {tocReport.suggestedRole?.badge||'RN Core'}</span>
          </div>
          {tocReport.source==='printed-toc'&&<div className="tip-banner" style={{marginBottom:9,fontSize:12,lineHeight:1.5}}>ⓘ This PDF has no embedded bookmark outline, so the suite scanned the printed front-matter Table of Contents and estimated a PDF page offset of <b>{tocReport.tocOffset>=0?'+'+tocReport.tocOffset:tocReport.tocOffset}</b>. Spot-check the first section&apos;s starting PDF page before printing or building.</div>}
          {tocReport.source==='none'
            ?<div className="tip-banner" style={{fontSize:12,lineHeight:1.55}}>
              <div>This PDF does not carry embedded bookmarks or a machine-readable Table of Contents in its first 35 pages. You can still slice exact PDF page numbers directly into Step 01 (zero external tools required):</div>
              <div style={{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',marginTop:8}}>
                <input id="kb-toc-manual-range" aria-label="Manual PDF page slice" type="text" value={tocManualRange} onChange={e=>setTocManualRange(e.target.value)} placeholder="Enter PDF pages, e.g. 410-418, 425-429" style={{flex:1,minWidth:220,fontFamily:'var(--font-mono)',fontSize:12}}/>
                <button type="button" className="btn-primary" style={{fontSize:12,padding:'4px 11px'}} onClick={()=>applyTocSliceToStep1({applyRole:true,customRange:tocManualRange})}>➕ Send Manual Slice to Step 01</button>
              </div>
            </div>
            :<>
              <div style={{padding:'9px 11px',borderRadius:8,border:'1px solid var(--border)',background:'var(--bg-deep)',marginBottom:9}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
                  <div style={{fontSize:12}}>
                    <span style={{fontWeight:600,color:'var(--text-bright)'}}>Ctrl+P Custom Pages: </span>
                    <code style={{fontSize:12.5,color:tocSelection.formatted?'var(--accent)':'var(--text-dim)'}}>{tocSelection.formatted||'Check one or more sections below'}</code>
                    {tocSelection.pageCount>0&&<span style={{color:'var(--text-dim)',marginLeft:6}}>({tocSelection.pageCount} of {tocReport.numPages} PDF pp. · <b>{savedPct}% fewer pages</b>{tocPadEnd?' · includes +1 end-page pad':''})</span>}
                  </div>
                  <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                    <button type="button" className="btn-secondary" style={{fontSize:11.5,padding:'3px 9px'}} disabled={!tocSelection.formatted} onClick={()=>{copyText(tocSelection.formatted);noteTocStatus('✓ Copied Ctrl+P range: '+tocSelection.formatted);}}>📋 Copy Ctrl+P Pages</button>
                    <button type="button" className="btn-secondary" style={{fontSize:11.5,padding:'3px 9px'}} disabled={!tocSelection.ranges.length} onClick={()=>{copyText(kbFormatTocSlicePlanMd(tocReport,tocSelection,{padEnd:tocPadEnd?1:0}));noteTocStatus('✓ Copied Markdown slice plan');}}>📋 Copy Slice Plan (.md)</button>
                    <button type="button" className="btn-primary" style={{fontSize:11.5,padding:'3px 10px'}} disabled={!tocSelection.ranges.length} onClick={()=>applyTocSliceToStep1({applyRole:true})}>➕ Send Sliced PDF + {tocReport.suggestedRole?.badge||'Role'} to Step 01</button>
                    <button type="button" className="btn-ghost" style={{fontSize:11.5,padding:'3px 8px'}} disabled={!tocSelection.ranges.length} onClick={()=>applyTocSliceToStep1({applyRole:false})}>Send Slice Only</button>
                  </div>
                </div>
              </div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap',marginBottom:8}}>
                <div style={{display:'flex',gap:5,flexWrap:'wrap',alignItems:'center'}}>
                  {tocMatchInfo.recommendedIds.size>0&&<button type="button" className="btn-secondary" style={{fontSize:11,padding:'2px 8px'}} onClick={()=>autoSelectTocMatches()}>🎯 Auto-select {tocMatchInfo.recommendedIds.size} topic match(es)</button>}
                  {hasAbnormal&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>addTocFeatureNodes(['abnormal-table'])}>+ ⚡ Abnormal Findings</button>}
                  {hasPharmBoxes&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>addTocFeatureNodes(['prototype-drug','nursing-process'])}>+ 💊 Prototypes &amp; Nursing Process</button>}
                  {hasKeySummaries&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>addTocFeatureNodes(['key-concepts'])}>+ 📌 Key Concepts</button>}
                  {tocMatchInfo.matchedIds.size>0&&<label style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11.5,color:'var(--text-dim)',cursor:'pointer',marginLeft:4}}><input id="kb-toc-filter-matched" type="checkbox" checked={tocFilterMatched} onChange={e=>setTocFilterMatched(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Only show matches</label>}
                </div>
                <div style={{display:'flex',gap:5,flexWrap:'wrap'}}>
                  <button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>setTocExpandedIds(tocReport.flat.filter(n=>n.childIds.length>0).map(n=>n.id))}>Expand all</button>
                  <button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>setTocExpandedIds([])}>Collapse</button>
                  {tocSelectedIds.length>0&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 7px'}} onClick={()=>setTocSelectedIds([])}>Clear ({tocSelectedIds.length})</button>}
                </div>
              </div>
              <div role="group" aria-label="Textbook Table of Contents sections" style={{maxHeight:390,overflowY:'auto',border:'1px solid var(--border)',borderRadius:8,background:'var(--bg-deep)',padding:'4px 0'}}>
                {visibleNodes.map(n=>{
                  const checked=selSet.has(n.id);
                  const coveredByParent=!checked&&n.ancestorIds.some(aid=>selSet.has(aid));
                  const isRecommended=tocMatchInfo.recommendedIds.has(n.id);
                  const isMatched=tocMatchInfo.matchedIds.has(n.id);
                  const hasKids=n.childIds.length>0;
                  const expanded=expSet.has(n.id)||(tocFilterMatched&&tocMatchInfo.matchedIds.size>0);
                  const fb=featBadge(n.feature);
                  const pdfSpan=n.startPage===n.endPage?`PDF p. ${n.startPage}`:`PDF pp. ${n.startPage}–${n.endPage}`;
                  const bookSpan=n.bookLabelDiffers?` · Book ${n.bookStart===n.bookEnd?'p. '+n.bookStart:'pp. '+n.bookStart+'–'+n.bookEnd}`:'';
                  return <div key={n.id} style={{display:'flex',alignItems:'center',gap:6,padding:'4px 10px',paddingLeft:8+n.depth*18,borderBottom:'1px solid rgba(148,163,184,0.08)',background:checked?'var(--blue-tint)':isRecommended?'rgba(34,197,94,0.08)':coveredByParent?'rgba(56,189,248,0.04)':'transparent',fontSize:12}}>
                    {hasKids
                      ?<button type="button" aria-label={(expanded?'Collapse ':'Expand ')+n.title} aria-expanded={expanded} onClick={()=>setTocExpandedIds(prev=>prev.includes(n.id)?prev.filter(x=>x!==n.id):[...prev,n.id])} style={{width:18,height:18,padding:0,border:'none',background:'transparent',color:'var(--text-dim)',cursor:'pointer',fontSize:11,flexShrink:0}}>{expanded?'▾':'▸'}</button>
                      :<span style={{width:18,flexShrink:0}}/>}
                    <label style={{display:'flex',alignItems:'center',gap:7,flex:1,minWidth:0,cursor:'pointer'}}>
                      <input type="checkbox" aria-label={'Slice section '+n.title+' ('+pdfSpan+')'} checked={checked} onChange={()=>setTocSelectedIds(prev=>prev.includes(n.id)?prev.filter(x=>x!==n.id):[...prev,n.id])} style={{accentColor:'var(--accent)',margin:0,flexShrink:0}}/>
                      <span style={{fontWeight:n.depth===0?600:checked||isRecommended?600:400,color:checked?'var(--blue-deep)':isMatched?'var(--text-bright)':'var(--text)',overflow:'hidden',textOverflow:'ellipsis'}}>{n.title}</span>
                      {isRecommended&&<span style={{fontSize:10.5,padding:'0 5px',borderRadius:4,background:'var(--success-bg)',border:'1px solid var(--success-border)',color:'var(--accent-green)',fontWeight:600,flexShrink:0}}>🎯 match</span>}
                      {fb&&<span style={{fontSize:10.5,padding:'0 5px',borderRadius:4,background:'var(--bg)',border:'1px solid var(--border)',color:'var(--text-dim)',flexShrink:0}}>{fb}</span>}
                      {coveredByParent&&<span style={{fontSize:10.5,color:'var(--text-dim)',fontStyle:'italic',flexShrink:0}}>(in selected parent)</span>}
                    </label>
                    <span style={{fontFamily:'var(--font-mono)',fontSize:11,color:'var(--text-dim)',whiteSpace:'nowrap',flexShrink:0}}>{pdfSpan}{bookSpan} <span style={{opacity:0.75}}>({n.pageCount} pp.)</span></span>
                  </div>;
                })}
              </div>
              <div style={{fontSize:11.5,color:'var(--text-dim)',marginTop:6,lineHeight:1.45}}>Tip: Checking a section grabs its complete start-to-finish PDF page span (prose + boxes + tables + diagrams together). Sending to Step 01 slices locally during Build — no need to print a separate PDF unless you want to save a slim chapter copy via <code>Ctrl + P</code> → <b>Save as PDF</b> → <b>Pages: Custom</b>.</div>
            </>}
        </>;
      })()}
    </Panel>}
    {cardChunks.length>0&&<Panel title="Pass 1 · transcript review" className="fade-up">
        <div style={{fontSize:12,fontWeight:600,color:'var(--text-bright)',marginBottom:6}}>{cardChunks.length} card(s) transcribed — review before building</div>
        {cardChunks.map((c,i)=><div key={c.key} style={{marginBottom:9,padding:'9px 11px',borderRadius:8,background:'var(--bg-deep)',border:'1px solid '+(c.legibility==='clean'?'var(--border)':'var(--warning-border)')}}>
          <div style={{fontSize:12,fontWeight:600,color:'var(--text-bright)'}}>{c.title}
            <span style={{fontWeight:400,color:'var(--text-dim)'}}> · {c.key} · {c.faces.join(' + ')}</span>
            {c.legibility!=='clean'&&<span style={{color:'var(--accent-warm)',fontWeight:400}}> · legibility {c.legibility}</span>}
            {c.faces.length<2&&<span style={{color:'var(--accent-warm)',fontWeight:400}}> · only one face — the back has no condition name on it, so pair it before building</span>}
          </div>
          {c.numerics.length>0
            ?<div style={{marginTop:6}}>
              <div style={{fontSize:12,fontWeight:600,color:'var(--accent-warm)',marginBottom:3}}>⚑ Check these {c.numerics.length} number(s) against the card by eye</div>
              {c.numerics.map((n,j)=><div key={j} style={{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6,color:n.legibility==='clean'?'var(--text)':'var(--accent-warm)'}}>
                {n.value} <span style={{color:'var(--text-dim)'}}>— {n.context}</span>{n.legibility!=='clean'&&<span style={{color:'var(--accent-warm)'}}> [{n.legibility}]</span>}
              </div>)}
            </div>
            :<div style={{fontSize:12,color:'var(--text-dim)',marginTop:5}}>No clinically-meaningful numbers found on this card.</div>}
          <details style={{marginTop:7}}>
            <summary style={{fontSize:12,color:'var(--text-dim)',cursor:'pointer'}}>Transcript text ({c.text.length.toLocaleString()} chars) — this is what pass 2 will read</summary>
            <pre style={{whiteSpace:'pre-wrap',fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.55,color:'var(--text-dim)',marginTop:6,maxHeight:260,overflowY:'auto'}}>{c.text}</pre>
          </details>
        </div>)}
        {Object.values(transcripts).some(t=>t&&t.agreement&&(t.agreement.numericsUnstable.length||t.agreement.bulletsUnstable.length))&&<div className="error-banner" style={{marginTop:4}}>
          <span>⚠</span><div>Some text changed between identical transcription runs. Anything unstable is untrustworthy whatever it says — the numbers especially. Try a stronger model or higher thinking in Study settings → per-tool profiles before building on this.
            {Object.values(transcripts).filter(t=>t&&t.agreement&&t.agreement.numericsUnstable.length).map((t,i)=><div key={i} style={{fontFamily:'var(--font-mono)',fontSize:12,marginTop:4}}>{t.file}: {t.agreement.numericsUnstable.join(' · ')}</div>)}
          </div>
        </div>}
        {Object.values(transcripts).some(t=>t&&t.error)&&<div className="tip-banner" style={{marginTop:4}}>Some images failed: {Object.values(transcripts).filter(t=>t&&t.error).map(t=>t.file).join(', ')}</div>}
        {cardGate.blocked.length>0&&<div className="error-banner" style={{marginTop:6,display:'block'}}>
          <div style={{fontWeight:700,marginBottom:5}}>⚑ {cardGate.blocked.length} card(s) will NOT be built</div>
          {cardGate.blocked.map(r=><div key={r.card.key} style={{fontSize:12,lineHeight:1.6,marginBottom:3}}>
            <b>{r.card.key}</b>{r.card.title!==r.card.key?' — '+r.card.title:''}: {r.blockers.join('; ')}
          </div>)}
          <div style={{fontSize:12,marginTop:5,lineHeight:1.5}}>Re-shoot or re-transcribe these, or remove the photos. The other {cardGate.buildable.length} card(s) still build.</div>
        </div>}
        {cardGate.rows.some(r=>!r.blockers.length&&r.warnings.length)&&<div className="tip-banner" style={{marginTop:4,display:'block'}}>
          {cardGate.rows.filter(r=>!r.blockers.length&&r.warnings.length).map(r=><div key={r.card.key} style={{fontSize:12,lineHeight:1.6}}><b>{r.card.key}</b>: {r.warnings.join('; ')} — still built</div>)}
        </div>}
        <label style={{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:8,padding:'9px 11px',borderRadius:8,border:'1px solid '+(txReviewed?'var(--success-border)':'var(--warning-border)'),background:txReviewed?'var(--success-bg)':'var(--warning-bg)'}}>
          <input type="checkbox" checked={txReviewed} onChange={e=>setTxReviewed(e.target.checked)} style={{accentColor:'var(--accent)',marginTop:2}}/>
          <span><b>I have checked the numbers above against the physical cards.</b>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:3,lineHeight:1.5}}>Required before Build. Nothing downstream can catch a number misread here — the extractor, the auditor and every numeric check all verify against this transcript, so they will agree with each other and all be wrong together. Re-transcribing, or removing a source, clears this box.</div>
          </span>
        </label>
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,lineHeight:1.5}}>Running twice checks the model against itself, which is weaker than checking it against the card: it can misread the same digit the same way every time and look perfectly stable. The eye check is the one that counts.</div>
    </Panel>}
    {logs.length>0&&<Disclose summary="Build log" open={logs.some(l=>l.t==='err')} note={logs.length+' line(s)'+(logs.filter(l=>l.t==='err').length?' · '+logs.filter(l=>l.t==='err').length+' error(s)':'')}>
      <div className="log-stream">
      {logs.map((l,i)=><div key={i} style={{color:l.t==='ok'?'var(--accent-green)':l.t==='err'?'var(--accent-red)':l.t==='warn'?'var(--accent-warm)':'var(--text-dim)'}}>[{l.ts}] {l.m}</div>)}
      </div>
    </Disclose>}
    {(kb.conditions||[]).length>0&&<><div className="stats-grid" style={{margin:'16px 0'}}><div className="stat-box"><div className="stat-val">{kb.conditions.length}</div><div className="stat-lbl">Conditions</div></div><div className="stat-box"><div className="stat-val">{facts}</div><div className="stat-lbl">Facts</div></div><div className="stat-box">{/* v18.0 (review L11): distinct chunks; a recovered part is not a second chunk. */}<div className="stat-val">{kbDistinctChunkCount(kb.sources)}</div><div className="stat-lbl">Chunks</div></div><div className="stat-box"><div className="stat-val" style={{color:validation.some(x=>x.severity==='error')?'var(--accent-red)':'var(--accent-green)'}}>{validation.filter(x=>x.severity==='error').length}</div><div className="stat-lbl">Validation Errors</div></div></div>
      {validation.length>0&&<div className={validation.some(x=>x.severity==='error')?'error-banner':'tip-banner'} style={{marginBottom:10}}>Knowledge-base validation: {validation.filter(x=>x.severity==='error').length} error(s), {validation.filter(x=>x.severity==='warning').length} warning(s).</div>}
      {diag&&<div style={{marginBottom:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(diag.chunks.some(c=>c.flag)?'var(--warning-border)':'var(--success-border)'),background:diag.chunks.some(c=>c.flag)?'var(--warning-bg)':'var(--success-bg)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
          <span style={{fontSize:12,fontWeight:600,color:diag.chunks.some(c=>c.flag)?'var(--accent-warm)':'var(--accent-green)'}}>
            {diag.chunks.some(c=>c.flag)?'⚑':'✓'} Extraction diagnostics — {diag.chunks.filter(c=>c.flag).length} of {diag.chunks.length} chunk(s) flagged
            {diag.opMismatch>0&&<span style={{color:'var(--accent-red)',fontWeight:700}}> · {diag.opMismatch} operator mismatch(es)</span>}
            {diag.verified&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · audit recovered {diag.recovered}{diag.discarded?`, discarded ${diag.discarded} ungrounded`:''}</span>}
            {diag.focus==='scope'&&<span style={{color:'var(--accent-warm)',fontWeight:400}}> · SCOPE mode — off-topic content was skipped</span>}
            {diag.focus==='prioritize'&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · focus: prioritize</span>}
          </span>
          <span style={{display:'flex',gap:6}}>
            <button className="btn-secondary" style={{padding:'3px 10px',fontSize:12}} onClick={exportDiag}>Export JSON</button>
            <button className="btn-secondary" style={{padding:'3px 10px',fontSize:12}} aria-expanded={showDiag} onClick={()=>setShowDiag(s=>!s)}>{showDiag?'Hide':'Details'}</button>
          </span>
        </div>
        <div style={{fontSize:12,color:'var(--text-dim)',marginTop:5}}>Build-time QA only — never written into the Knowledge Base or any study artifact. Export JSON writes these numbers to a separate file; it quotes the source, so keep it out of shared repos.</div>
        {showDiag&&<div style={{marginTop:9}}>
          <div style={{maxHeight:210,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}}>
            {diag.chunks.map((c,i)=><div key={i} style={{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6,marginBottom:3,color:c.flag?'var(--accent-warm)':'var(--text-dim)'}}>
              {c.flag?'⚑':'·'} {c.file} <span>({c.label})</span> — {c.facts} fact{c.facts===1?'':'s'} / {(c.chars/1000).toFixed(1)}k chars · density {c.density.toFixed(2)}
              {c.recovered>0&&<span style={{color:'var(--accent-green)'}}> · +{c.recovered} recovered</span>}
              {c.discarded>0&&<span style={{color:'var(--accent-red)'}}> · {c.discarded} discarded</span>}
              {c.quoteMiss>0&&<span style={{color:'var(--text-dim)'}}> · {c.quoteMiss} quote(s) unverified</span>}
              {c.flag&&<span style={{color:'var(--accent-warm)'}}> — {KB_FLAG_LABEL[c.flag]}</span>}
            </div>)}
          </div>
          {/* v16.7: report attempted and missing anchors separately; location never proves entailment. */}
          <div style={{fontSize:12,color:kbQuoteCheckSummary(diag).complete?'var(--accent-green)':'var(--text-dim)',marginTop:7,lineHeight:1.5}}>{kbQuoteCheckSummary(diag).text} First-pass facts are retained for review; a located quote does not establish that its fact preserves the source meaning.</div>
          {(diag.diagnosticsUnavailable||[]).length>0&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:7}}>⚠ Diagnostics unavailable: {diag.diagnosticsUnavailable.map(d=>d.file+' ('+d.kind+')').join('; ')}. See the build warnings for details.</div>}
          {diag.byReason&&Object.keys(diag.byReason).length>0&&<div style={{fontSize:12,color:'var(--text-dim)',marginTop:5,lineHeight:1.5}}>
            Those {diag.quoteMiss} by reason: {KB_QUOTE_MISS_REASONS.filter(r=>diag.byReason[r]).map(r=>diag.byReason[r]+' ' + KB_QUOTE_MISS_LABEL[r]).join(' · ')}
            <div style={{marginTop:3}}>Reading-order misses can come from multi-column or tabular layout: matching words may be far apart in the text stream. Review the source to decide whether the fact is sound; word presence alone does not establish meaning. A non-zero hyphenation count here would mean the de-hyphenation fallback has regressed.</div>
          </div>}
          {diag.discarded>0&&diag.discardByReason&&Object.keys(diag.discardByReason).length>0&&<div style={{fontSize:12,color:'var(--text-dim)',marginTop:5,lineHeight:1.5}}>
            The {diag.discarded} audit discard(s) by reason: {KB_QUOTE_MISS_REASONS.filter(r=>diag.discardByReason[r]).map(r=>diag.discardByReason[r]+' ' + KB_QUOTE_MISS_LABEL[r]).join(' · ')}
          </div>}
          {diag.dehyphSaved>0&&<div style={{fontSize:12,color:'var(--accent-green)',marginTop:5,lineHeight:1.5}}>
            ✓ {diag.dehyphSaved} quote(s) verified only after de-hyphenation — line-break hyphens and ligatures that would have counted as unverified before v15.11.
          </div>}
          {/* v15.14: these quotes PASSED verification. Every word is present; only the
              comparator or arrow disagrees. Rendered in red and above the fold because a
              reversed threshold is the worst thing this pipeline can produce, and because
              the count is expected to be zero — a non-zero value is worth stopping for. */}
          {diag.opMismatch>0&&<div style={{fontSize:12,color:'var(--accent-red)',marginTop:7,lineHeight:1.5,padding:'7px 9px',borderRadius:6,border:'1px solid var(--error-border)',background:'var(--error-bg)'}}>
            ⚠ {diag.opMismatch} verified quote(s) disagree with the source on a comparator or arrow (&lt; &gt; ≤ ≥ ↑ ↓ %). The words all matched — only the operator did not, and the operator is usually the fact. <b>Check each of these against the source by eye before using the Knowledge Base.</b>
            <div style={{marginTop:5,maxHeight:150,overflowY:'auto'}}>
              {(diag.opDetail||[]).map((d,i)=><div key={i} style={{fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.55,marginBottom:4,color:'var(--text-dim)'}}>
                <span style={{color:'var(--accent-red)'}}>pass {d.pass}</span> · {d.tag} — “{d.quote}”
              </div>)}
            </div>
            <div style={{marginTop:4}}>Warn tier by design: a quote spanning columns or a table can carry an operator that sits elsewhere in the text stream, the same way reading-order quote misses do. Measure the rate on a real corpus before this becomes a discard.</div>
          </div>}
          {diag.gaps.length>0&&<div style={{marginTop:9}}>
            <div style={{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:1,color:'var(--text-dim)',marginBottom:5}}>P-LATE bucket gaps ({diag.gaps.length} condition{diag.gaps.length===1?'':'s'})</div>
            <div style={{maxHeight:150,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}}>
              {diag.gaps.map((g,i)=><div key={i} style={{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6,color:'var(--text-dim)'}}>{g.condition} <span>({g.total} facts)</span> — no {g.missing.join(', ')}</div>)}
            </div>
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:5,lineHeight:1.5}}>A source may legitimately carry no content for a bucket. This points the eye; it does not assert an error.</div>
          </div>}
        </div>}
      </div>}
      <KbPointAuditBanner pointAudit={pointAudit}/>
      {conceptAudit&&<div style={{marginBottom:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(conceptAudit.issueCount?'var(--warning-border)':'var(--success-border)'),background:conceptAudit.issueCount?'var(--warning-bg)':'var(--success-bg)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
          <span style={{fontSize:12,fontWeight:600,color:conceptAudit.issueCount?'var(--accent-warm)':'var(--accent-green)'}}>
            {conceptAudit.issueCount?'⚑':'✓'} Concept Curriculum Audit (P-LATE) — {conceptAudit.concepts.length} concept overview(s) · {conceptAudit.exemplarCount} exemplar(s){conceptAudit.linkedEntityCount>0?` · ${conceptAudit.linkedEntityCount} linked med/test/tool entr${conceptAudit.linkedEntityCount===1?'y':'ies'}`:''}
          </span>
        </div>
        {conceptAudit.orphanExemplars.length>0&&(()=>{
          const conceptOpts=[...new Set([...conceptAudit.concepts.map(c=>c.name),...(Array.isArray(kb.metadata?.concepts)?kb.metadata.concepts:[])].filter(Boolean))];
          return <div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>
            <div><b>Orphan Exemplar(s) ({conceptAudit.orphanExemplars.length}):</b> {conceptAudit.orphanExemplars.map(o=>`${o.name} → ${o.concept}`).join(' · ')} — parent Concept Overview entry was not found in the extracted pages.</div>
            {typeof kbAssignConditionConcept==='function'&&<div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:5}}>
              {conceptAudit.orphanExemplars.map(o=><span key={o.id||o.name} style={{display:'inline-flex',alignItems:'center',gap:5,padding:'2px 7px',borderRadius:5,border:'1px solid var(--border)',background:'var(--bg-deep)',color:'var(--text)'}}>
                <span>{o.name}:</span>
                {/* v21.10 (Phase 4): bind placeholder value="_noop" instead of "" so "Reassign from ..." displays by default and selecting "Unlink" (value="") fires onChange. */}
                <select aria-label={'Reassign concept for '+o.name} value="_noop" onChange={e=>{const v=e.target.value;if(v==='_noop')return;K.setKnowledgeBase(prev=>kbAssignConditionConcept(prev,o.id||o.name,v));}} style={{fontSize:11,padding:'1px 5px'}}>
                  <option value="_noop">Reassign from {o.concept}…</option>
                  {conceptOpts.map(cn=><option key={cn} value={cn}>↳ Link to ◆ {cn}</option>)}
                  <option value="__concept__">◆ Promote {o.name} to Concept Overview</option>
                  <option value="">Unlink (standalone condition)</option>
                </select>
              </span>)}
            </div>}
          </div>;
        })()}
        {conceptAudit.unlinkedConditions?.length>0&&typeof kbAssignConditionConcept==='function'&&(()=>{
          const conceptOpts=[...new Set([...conceptAudit.concepts.map(c=>c.name),...(Array.isArray(kb.metadata?.concepts)?kb.metadata.concepts:[]),...conceptAudit.orphanExemplars.map(o=>o.concept).filter(x=>x&&x!=='(unspecified)')].filter(Boolean))];
          if(!conceptOpts.length)return null;
          return <div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,lineHeight:1.5}}>
            <div><b>Unlinked Condition(s) ({conceptAudit.unlinkedConditions.length}):</b> Assign organ-system or standalone conditions under an overarching concept in 1 click (zero API calls):</div>
            <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:5}}>
              {conceptAudit.unlinkedConditions.map(u=><span key={u.id||u.name} style={{display:'inline-flex',alignItems:'center',gap:5,padding:'2px 7px',borderRadius:5,border:'1px solid var(--border)',background:'var(--bg-deep)',color:'var(--text)'}}>
                <span>{u.name}</span>
                <select aria-label={'Link '+u.name+' to concept'} value="" onChange={e=>{const v=e.target.value;if(!v)return;K.setKnowledgeBase(prev=>kbAssignConditionConcept(prev,u.id||u.name,v));}} style={{fontSize:11,padding:'1px 5px'}}>
                  <option value="">Link to concept…</option>
                  {conceptOpts.map(cn=><option key={cn} value={cn}>↳ Exemplar of {cn}</option>)}
                  <option value="__concept__">◆ Promote to Concept Overview</option>
                </select>
              </span>)}
            </div>
          </div>;
        })()}
        {conceptAudit.missingBridgeExemplars.length>0&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>
          <b>Missing "P" Concept Bridge ({conceptAudit.missingBridgeExemplars.length}):</b> {conceptAudit.missingBridgeExemplars.join(' · ')} — no <code>Patho</code> mechanism tying the exemplar back to its parent concept.
        </div>}
        {conceptAudit.missingDifferentiatorExemplars.length>0&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>
          <b>No Priority Differentiator Flagged ({conceptAudit.missingDifferentiatorExemplars.length}):</b> {conceptAudit.missingDifferentiatorExemplars.map(d=>`${d.name} (${d.concept})`).join(' · ')} — multi-exemplar concept has no source-supported <code>differentiator</code> under Look, Analyze, or Treat for this exemplar.
        </div>}
        {conceptAudit.nearDuplicateOverlaps.length>0&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>
          <b>Possible Shared Care Left on Siblings ({conceptAudit.nearDuplicateOverlaps.length}):</b> {conceptAudit.nearDuplicateOverlaps.slice(0,4).map(o=>`${o.exemplars[0]} / ${o.exemplars[1]} ("${o.sample}")`).join(' · ')}{conceptAudit.nearDuplicateOverlaps.length>4?` · +${conceptAudit.nearDuplicateOverlaps.length-4} more`:''} — review whether these belong on the parent Concept Overview.
        </div>}
        {conceptAudit.bloatedExemplars?.length>0&&<div style={{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}}>
          <b>Bloated Exemplar(s) (&gt; 2× Sibling Median) ({conceptAudit.bloatedExemplars.length}):</b> {conceptAudit.bloatedExemplars.map(b=>`${b.name} (${b.factCount} facts vs. median ${b.medianCount} in ${b.concept})`).join(' · ')} — review whether shared baseline facts belong on the parent Concept Overview.
        </div>}
        {conceptAudit.unlinkedEntities.length>0&&<div style={{fontSize:12,color:'var(--text-dim)',marginTop:6,lineHeight:1.5}}>
          <b>Unlinked Medications/Tests/Tools ({conceptAudit.unlinkedEntities.length}):</b> {conceptAudit.unlinkedEntities.slice(0,6).join(', ')}{conceptAudit.unlinkedEntities.length>6?` (+${conceptAudit.unlinkedEntities.length-6} more)`:''} — shared across multiple concepts or no single concept match.
        </div>}
      </div>}
      <KbTrapAuditBanner trapAudit={trapAudit}/>
      {kbBridges.length>0&&<details style={{marginBottom:12,padding:'9px 12px',borderRadius:8,border:'1px solid var(--border)',background:'var(--bg-input)',fontSize:12}}>
        <summary style={{cursor:'pointer',fontWeight:600,color:'var(--text-bright)'}}>🔗 Derived Cross-Concept Bridges ({kbBridges.length}) <span className="badge-opt">zero-LLM · RN Core</span></summary>
        <div style={{marginTop:7,display:'flex',flexDirection:'column',gap:5}}>
          {kbBridges.map(br=><div key={br.bridgeId} style={{padding:'6px 8px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-card)',fontSize:11.5}}>
            <b style={{color:'var(--accent)'}}>{br.sourceConcept} {br.directionality==='bidirectional'?'↔':'→'} {br.targetConcept}</b> via <b>{br.triggerExemplarName}</b> <span style={{color:'var(--text-dim)'}}>· {br.cascadeFacts.length} cascade fact(s){br.slopeRedFlagFactIds.length?` · ${br.slopeRedFlagFactIds.length} slope red flag(s)`:''}</span>
          </div>)}
        </div>
      </details>}
      <ResultsHead title="Reusable P-LATE Knowledge Base" count={<>{kb.conditions.length} conditions{entries?' · '+entries+' medication, diagnostic and tool entries':''} · {facts} facts{kb.metadata?.quarter?' · '+kb.metadata.quarter:''}{kb.metadata?.acuityTier?' · '+kb.metadata.acuityTier:''}</>}>
        <div className="segmented-control" role="group" aria-label="Knowledge Base view">
          <button aria-pressed={kbView==='study'} onClick={()=>setKbView('study')}>Study view</button>
          <button aria-pressed={kbView==='facts'} onClick={()=>setKbView('facts')}>Facts</button>
        </div><label style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:12,color:'var(--text-dim)',cursor:'pointer'}} title="Show fill-in-the-blank Exam Trap Block scaffolding ([not stated in source]) even on older KBs without trap metadata"><input id="kb-trap-worksheet" type="checkbox" checked={kbTrapWorksheet} onChange={e=>setKbTrapWorksheet(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Show empty trap worksheet (<code>[not stated in source]</code>)</label><label style={{display:'inline-flex',alignItems:'center',gap:5,fontSize:12,color:'var(--text-dim)',cursor:'pointer'}} title="When checked, strips AGACNP clinicalLayer:bridge facts completely before syncing to NCLEX Pro instead of isolating them in the hidden npBridge array."><input id="kb-strip-np-bridge" type="checkbox" checked={stripNpBridgeOnSync} onChange={e=>setStripNpBridgeOnSync(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Strip NP Bridge on sync</label><button className="btn-secondary" onClick={()=>copyText(JSON.stringify(kb,null,2))}>Copy JSON</button><button className="btn-secondary" onClick={()=>downloadBlob(new Blob([JSON.stringify(kb,null,2)],{type:'application/json'}),'LATTE-Knowledge-Base.json')}>⬇ JSON</button><button className="btn-secondary" onClick={()=>exportAsMd(buildExportMd(),'LATTE-Study-View.md')}>⬇ Study View</button><button className="btn-secondary" onClick={()=>exportAsPdf(buildExportMd(),'LATTE Study View',course+(exam?' · '+exam:''))}>🖨 PDF</button><button className="btn-primary" disabled={kbSyncState.busy} onClick={()=>nclexProRunKbUiSync(kb,cfg.nclexProPass,setKbSyncState,cfg.nclexProUrl,{stripNpBridge:stripNpBridgeOnSync})}>{kbSyncState.busy?'⟳ Syncing…':'☁ Sync Study Guide to NCLEX Pro'}</button><button className="btn-secondary" onClick={()=>nclexProDownloadKbBriefJson(kb,'NCLEX-Pro-Sync-KB-Brief.json',{stripNpBridge:stripNpBridgeOnSync})}>⬇ KB Brief .json</button>
      </ResultsHead>
      {typeof NclexProSyncBanner==='function'&&<NclexProSyncBanner state={kbSyncState}/>}
      <div className="output-container"><div className="kb-browser"><div className="kb-condition-list" role="group" aria-label="Knowledge Base conditions">{view.conditions.map(c=><button key={c.id} className="kb-condition" style={c.entryRole==='concept'?{borderColor:'var(--accent)',background:'rgba(56,189,248,0.06)'}:(!c.entityKind&&c.concept)?{paddingLeft:20}:undefined} aria-pressed={selected===c.id} onClick={()=>setSelected(c.id)}><span className="kb-condition-name">{c.entryRole==='concept'?'◆ ':(!c.entityKind&&c.concept)?'↳ ':''}{c.name}{c.entryRole==='concept'&&<span style={{color:'var(--accent)',fontWeight:500}}> · concept</span>}{!c.entityKind&&c.entryRole!=='concept'&&c.concept&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · {c.concept}</span>}{c.entityKind&&<span style={{color:'var(--text-dim)',fontWeight:400}}> · {c.entityKind}{c.concept?' ('+c.concept+')':''}</span>}</span><span className="kb-condition-count">{c.facts.length}</span></button>)}</div><div className="output-body">{!sel?<div>Select a condition.</div>:kbView==='facts'?<KBFactList condition={sel} showEmptyTrapWorksheet={kbTrapWorksheet}/>:<><div dangerouslySetInnerHTML={{__html:selHtml}}/>{selConceptMat&&<div style={{marginTop:10}}><button type="button" className="btn-secondary" style={{padding:'4px 10px',fontSize:12}} onClick={()=>copyText(kbFormatConceptMatrixText(selConceptMat))}>📋 Copy Sibling P-LATE Matrix</button></div>}{selTrapProj&&(selTrapProj.hasExplicitTrap?<div style={{marginTop:10}}><button type="button" className="btn-secondary" style={{padding:'4px 10px',fontSize:12}} onClick={()=>copyText(kbFormatExamTrapText(selTrapProj))}>📋 Copy Exam Trap Block</button></div>:<KBExamTrapCard condition={sel} showEmptyTrapWorksheet={true}/>)}</>}</div></div></div></>}
    {!(kb.conditions||[]).length&&!busy&&<EmptyState mark="◆" title="No Knowledge Base yet" note="Everything else in the suite reads from this one source of cited facts. Build it once and Priority, Anki, NCLEX and Cases all reuse it." steps={['Add PDFs, PPTX decks or flashcard photos on the left.','Optionally narrow the focus to what your exam actually covers.','Build — every fact keeps its verbatim source quote and page pointer.']}/>}
  </Workbench>;
}

// ──── TOOL: Priority Analyzer ────
