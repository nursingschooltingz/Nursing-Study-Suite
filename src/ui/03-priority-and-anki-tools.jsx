function PriorityAnalyzer(){
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  const cfg=useConfig();
  const K=useKnowledgeData();
  const [kbTiers,setKbTiers]=useState([1,2,3]);
  const [kbConditionFilter,setKbConditionFilter]=useState('');
  const [paIncludeBridge,setPaIncludeBridge]=useState(false);
  const paFactView=useMemo(()=>kbFactView(K.knowledgeBase),[K.knowledgeBase]);
  const paReadyFacts=useMemo(()=>kbUsableFactCount(paFactView),[paFactView]);
  const paHasBridge=useMemo(()=>Boolean(K.knowledgeBase.metadata?.plateBridge)||paFactView.conditions.some(c=>(c.facts||[]).some(f=>f&&f.clinicalLayer==='bridge')),[K.knowledgeBase,paFactView]);
  const [context,setContext]=useState('');
  const [chunkSize,setChunkSize]=useState(12000);
  const [overlapSize,setOverlapSize]=useState(1500);
  const [step,setStep]=useState('idle');
  const [progress,setProgress]=useState(0);
  const [phase,setPhase]=useState('');
  const [output,setOutput]=useState('');
  const [parsedTiers,setParsedTiers]=useState(null);
  const [chunks,setChunks]=useState([]);
  const [error,setError]=useState('');
  const [isStreaming,setIsStreaming]=useState(false);
  const [abortController,setAbortController]=useState(null);
  const [meta,setMeta]=useState(null);

  // v15.17: results view starts during synthesis, so step cannot own busy/reentry.
  const analysisSlot=useRef(createOperationSlot());const [analysisBusy,setAnalysisBusy]=useState(false);
  const analysisSource=useRef(null);const [resultSource,setResultSource]=useState(null),[harvestState,setHarvestState]=useState(null);
  useEffect(()=>()=>analysisSlot.current.cancel(),[]);
  // v16.7: mounted tools outlive KB replacement; an old run must stop before publishing or spending again.
  useEffect(()=>{
    if(analysisSlot.current.active&&analysisSource.current!==K.knowledgeBase){
      analysisSlot.current.cancel();analysisSource.current=null;setAnalysisBusy(false);setIsStreaming(false);setAbortController(null);
      setError('Knowledge Base changed. The earlier analysis was stopped.');setStep(p=>p==='processing'?'error':p);
    }
  },[K.knowledgeBase]);
  const runAnalysis=()=>paRunAnalysisWithEnv({cfg,analysisSlot,setResultSource,setHarvestState,setMeta,K,setError,setStep,paIncludeBridge,kbTiers,kbConditionFilter,chunkSize,overlapSize,analysisSource,setAnalysisBusy,setProgress,setPhase,setOutput,setParsedTiers,setChunks,setIsStreaming,setAbortController,context});

  const resultNotice=paResultNotice({source:resultSource,activeKB:K.knowledgeBase,harvest:harvestState,meta,error,busy:analysisBusy});
  const exportOutput=resultNotice+output;
  const copyOutput=()=>copyText(exportOutput); // v15: shared helper — navigator.clipboard is undefined under file://
  const downloadMd=()=>exportAsMd(exportOutput,'priority-analysis.md');
  const resetAll=()=>{analysisSlot.current.cancel();analysisSource.current=null;setResultSource(null);setHarvestState(null);setMeta(null);setAnalysisBusy(false);setAbortController(null);setIsStreaming(false);setStep('idle');setOutput('');setParsedTiers(null);setError('');setProgress(0);setChunks([]);};

  const tiers=parsedTiers;
  // v17.3: four inline sanitizer passes per render; memoize on the parsed tiers.
  const tierHtml=useMemo(()=>tiers?{tier1:tiers.tier1?mdToSafeHtml(tiers.tier1):'',tier2:tiers.tier2?mdToSafeHtml(tiers.tier2):'',tier3:tiers.tier3?mdToSafeHtml(tiers.tier3):'',strategy:tiers.strategy?mdToSafeHtml(tiers.strategy):''}:null,[tiers]);
  // Same O(n^2) guard as the Study Guide — see note there.
  const renderedHTML=useMemo(()=>(!isStreaming&&output)?mdToSafeHtml(output):'',[output,isStreaming]);

  // v17.0: the analyzer already had two columns, but scope, chunking, the idle placeholder
  // and the tier output all shared one scrolling panel. Configuration now sits in the setup
  // column with the run action pinned beneath it, and the tier cascade owns the results
  // surface. Tier meaning, ordering, classification and the rule cascade are untouched.
  return <Workbench
    setupLabel="Priority analysis scope and chunking"
    resultsLabel="Priority analysis results"
    setup={<>
      <Step n="01" title="Knowledge Base scope" note={(K.knowledgeBase.conditions||[]).length?(K.knowledgeBase.conditions||[]).length+' conditions':'empty'}>
            <div style={{fontSize:12,color:(K.knowledgeBase.conditions||[]).length?'var(--accent-green)':'var(--accent-warm)',marginBottom:9}}>{(K.knowledgeBase.conditions||[]).length?`${K.knowledgeBase.conditions.length} conditions · ${paReadyFacts} facts ready`:'Build the Knowledge Base first.'}</div>
            <label htmlFor="priority-condition" className="sb-label">Condition filter <span className="badge-opt">optional</span></label><input id="priority-condition" type="text" value={kbConditionFilter} onChange={e=>setKbConditionFilter(e.target.value)} placeholder="Optional condition filter"/>
            <div style={{display:'flex',gap:5,marginTop:8}}>{[1,2,3].map(t=><button key={t} aria-pressed={kbTiers.includes(t)} className={`tier-btn t${t} ${kbTiers.includes(t)?'active':''}`} onClick={()=>setKbTiers(p=>p.includes(t)?(p.length>1?p.filter(x=>x!==t):p):[...p,t].sort())}><b>T{t}</b></button>)}</div>
            {paHasBridge&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:12,color:'var(--text)',cursor:'pointer',marginTop:8}}><input id="priority-include-bridge" type="checkbox" checked={paIncludeBridge} onChange={e=>setPaIncludeBridge(e.target.checked)} style={{accentColor:'var(--accent)'}}/><span>Include NP Bridge facts <span className="badge-opt">off = RN Core only</span></span></label>}
            <div className="sb-hint">Source tiers only limit which facts enter the analyzer. The analyzer still applies its unchanged rule cascade and may assign a different final tier.</div>
      </Step>
      <Disclose summary="Extra context" note={context?'set':'not set'}>
            <label className="sb-label" htmlFor="priority-context">Extra Context</label>
            <textarea id="priority-context" value={context} onChange={e=>setContext(e.target.value)} placeholder="e.g. 'Exam is on cardiac meds only'" rows={3}/>
      </Disclose>
      <Disclose summary="Chunking" note={Math.round(chunkSize/1000)+'k · '+overlapSize+' overlap'}>
            <div className="sb-field"><label htmlFor="priority-chunk-size">Chunk size</label><NumberInput id="priority-chunk-size" type="number" min={2000} max={60000} value={chunkSize} onChange={e=>setChunkSize(Math.min(60000,Math.max(2000,parseInt(e.target.value)||12000)))}/></div>
            <div className="sb-field"><label htmlFor="priority-overlap">Overlap</label><NumberInput id="priority-overlap" type="number" value={overlapSize} onChange={e=>setOverlapSize(paParseOverlap(e.target.value))}/></div>
      </Disclose>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" disabled={!cfg.apiKey||!(K.knowledgeBase.conditions||[]).length||analysisBusy} onClick={runAnalysis}>{analysisBusy?'⏳ Analyzing...':'△ Analyze Knowledge Base'}</button>
        {step==='processing'&&abortController&&<button className="btn-danger" onClick={()=>abortController.abort()}>Cancel</button>}
      </div>
      <p className="act-note">Two passes: a Stage-1 inventory harvest, then the Stage-2 rule cascade that assigns every tier. A large Knowledge Base runs the cascade in parts so each part has room to finish.</p>
    </>}
  >
    {resultNotice&&<div role="status" style={{whiteSpace:'pre-wrap',padding:12,marginBottom:12,border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',color:'var(--accent-warm)'}}>{resultNotice.replace(/^> ?/gm,'').trim()}</div>}
    {step==='processing'&&<Panel title="Analysis in progress" className="fade-up">
            <div style={{display:'flex',justifyContent:'space-between',marginBottom:8}}><h3 style={{fontSize:13,fontWeight:600,color:'var(--text-bright)'}}>Analyzing...</h3><span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--accent)'}}>{progress}%</span></div>
            <div className="progress-bar" role="progressbar" aria-label="Priority analysis" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><div className="progress-fill" style={{width:`${progress}%`}}/></div>
            <div style={{fontSize:12,fontFamily:'var(--font-mono)',color:'var(--text-dim)',marginTop:8}}>{phase}</div>
            <div style={{marginTop:10}}>{chunks.map(c=><div className="chunk-item" key={c.id}><div className={`chunk-dot ${c.status}`}>{c.status==='done'?'✓':c.status==='error'?'!':''}</div><span style={{flex:1,fontWeight:500}}>{c.name}</span><span style={{fontSize:12,color:'var(--text-dim)',textTransform:'uppercase'}}>{c.phase}</span></div>)}</div>
    </Panel>}
    {step==='results'&&<>
            {isStreaming&&abortController&&<div className="meta-row"><span className="spinner" aria-hidden="true"/><span>{phase.startsWith('Synthesizing part')?phase:'Streaming the analysis…'}</span><button className="btn-danger" onClick={()=>abortController.abort()}>■ Stop</button></div>}
            {!isStreaming&&<TruncationNotice meta={meta} label={meta&&meta.parts>1&&meta.part?'Synthesis part '+meta.part+' of '+meta.parts:''}/>}
            {!isStreaming&&error&&<div className="tip-banner"><span>⚠</span><div><strong>Incomplete analysis:</strong> {error} The text below is what arrived before that; copies and exports carry the same notice.</div></div>}
      <ResultsHead title="Priority Analysis">
        <button className="btn-secondary" onClick={copyOutput}>📋 Copy</button><button className="btn-secondary" onClick={downloadMd}>⬇ .md</button><button className="btn-secondary" onClick={()=>exportAsTxt(exportOutput,'priority-analysis.txt')}>⬇ .txt</button><button className="btn-secondary" onClick={()=>exportAsPdf(exportOutput,'Pyramid Priority Analysis','P-LATE Knowledge Base')}>🖨 PDF</button><button className="btn-secondary" onClick={resetAll}>↺ New</button>
      </ResultsHead>
            {tiers&&(tiers.tier1||tiers.tier2||tiers.tier3)?<>
              {tiers.tier1&&<div className="tier-section t1"><div className="tier-header"><span className="tier-badge t1">TIER 1</span><span className="tier-title">Must Know</span></div><div className="tier-body" dangerouslySetInnerHTML={{__html:tierHtml.tier1}}/></div>}
              {tiers.tier2&&<div className="tier-section t2"><div className="tier-header"><span className="tier-badge t2">TIER 2</span><span className="tier-title">Should Know</span></div><div className="tier-body" dangerouslySetInnerHTML={{__html:tierHtml.tier2}}/></div>}
              {tiers.tier3&&<div className="tier-section t3"><div className="tier-header"><span className="tier-badge t3">TIER 3</span><span className="tier-title">Good to Know</span></div><div className="tier-body" dangerouslySetInnerHTML={{__html:tierHtml.tier3}}/></div>}
              {tiers.strategy&&<div style={{background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:'14px 16px',marginTop:12}}>
                <div style={{fontSize:12,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--accent2)',marginBottom:8}}>Study Strategy</div>
                <div className="tier-body" dangerouslySetInnerHTML={{__html:tierHtml.strategy}}/>
              </div>}
              {tiers.audit&&<div style={{display:'flex',alignItems:'center',gap:8,marginTop:12,padding:'9px 13px',background:'var(--bg-card-alt)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)'}}>
                <span style={{fontSize:12,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)',flexShrink:0}}>Audit</span>
                <span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--accent)'}}>{tiers.audit}</span>
              </div>}
            </>:<div className="output-container"><div className="output-toolbar"><h3>{isStreaming?'Streaming...':'Full Analysis'}</h3></div>{isStreaming?<div className="output-body"><pre style={{whiteSpace:'pre-wrap',fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.65,margin:0,padding:0,background:'transparent',border:'none',color:'var(--text)'}}>{output}</pre></div>:<div className="output-body" dangerouslySetInnerHTML={{__html:renderedHTML}}/>}</div>}
          </>}
    {step==='error'&&<div className="error-banner"><span>⚠</span><div><strong>Failed:</strong> {error}<div style={{marginTop:6}}><button className="btn-secondary" onClick={resetAll}>↺ Try Again</button></div></div></div>}
    {step==='idle'&&<EmptyState mark="△" title="Nothing triaged yet" note="The analyzer reads the shared Knowledge Base and sorts it into Tier 1 / 2 / 3 by a fixed rule cascade. It adds no clinical content — it re-ranks what your sources already say." steps={['Build or import a Knowledge Base under Knowledge Base.','Optionally narrow the scope to one condition or a subset of tiers.','Analyze — every tier cites the rule that put it there.']}/>}
  </Workbench>;
}

// ──── TOOL: Anki Generator ────
// v21.10 (Phase 4): AnkiStyleBadges, AnkiAuditReceipts, and TierBadge hoisted to plain script above.
// v15.17: rendering every full group beneath every note made one group quadratic.
function AnkiCollisionWarnings({groups=[],current}){
  return groups.length>0&&<details id="anki-collision-panel" style={{fontSize:12,color:'var(--accent-warm)',marginTop:6}}><summary>Identical-front warnings ({groups.length} groups)</summary>
    {groups.map((g,i)=><div key={i} id={'anki-collision-group-'+i} style={{padding:8,border:'1px solid var(--border)',marginTop:6}}>
      <b>Group {i+1}: {g.kind==='different-answer'?'Possible ambiguous retrieval':'Possible redundant review'}</b><div style={{whiteSpace:'pre-wrap'}}>{g.front}</div>
      {g.members.map(m=><div key={m.noteId+':'+m.index} data-anki-collision-member>{m.noteId} · c{m.index} · expected: {m.answers.join(' / ')} {current&&m.factIds.map(id=><FactTag key={id} factId={id}/>)}</div>)}
    </div>)}
  </details>;
}
// v21.10 (Phase 5): AnkiReviewCard & AnkiSourceLinkEditor hoisted to plain script above.
// v22.6: AnkiNoteDiagnostics hoisted to plain script above.
// v16.0: source links were buried in numeric diagnostics; inspect actual targets beside their supplied facts.
function AnkiReviewSource({card,batch,current,initialIndex,expanded=false,onSourcesChange,conditionCheck}){
  const [open,setOpen]=useState(expanded);
  useEffect(()=>{if(expanded)setOpen(true);},[expanded,card.id,initialIndex]);
  const facts=(card.factIds||[]).map(id=>batch?.snapshot?.byId[id]).filter(Boolean);
  // v16.2: share the parent tag result; rebuilding its registry per closed note was quadratic.
  const tagCheck=conditionCheck||(open?ankiConditionTagCheck(card,batch?.snapshot):null),linkStatus=ankiSourceLinkStatus(card,batch?.snapshot);
  return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)} style={{marginTop:8,fontSize:12}}>
    <summary>Review and source · {(card.factIds||[]).length} linked fact(s){card.sourceLinksNeedReview?' · edited; review links':''}</summary>
    {open&&<div style={{overflowWrap:'anywhere'}}>
      <AnkiReviewCard card={card} initialIndex={initialIndex}/>
      <p>Hidden answers by review: {parseAnkiClozes(card.text).indices.map(n=><span key={n} style={{display:'block'}}>c{n}: {parseAnkiClozes(card.text).spans.filter(x=>x.index===n).map(x=>x.answer).join(' / ')}</span>)}</p>
      <p>Source links identify supporting facts; they do not establish complete recall or correct meaning.</p>
      {!current&&<p>Captured earlier KB; active source links are unavailable.</p>}
      {!facts.length&&<p>No valid source association is available.</p>}
      {linkStatus.code!=='linked'&&<p style={{color:'var(--accent-warm)'}}>{linkStatus.message}</p>}
      {tagCheck?.status==='review'&&<p style={{color:'var(--accent-warm)'}}>Condition tag: {tagCheck.message}</p>}
      {card.conditionTagNormalization&&<p>Condition tag normalized from a supplied alias. Original tags are retained in generation diagnostics.</p>}
      <AnkiSourceLinkEditor card={card} batch={batch} current={current} onChange={onSourcesChange}/>
      {facts.map(f=><div key={f.id} style={{padding:8,border:'1px solid var(--border)',marginTop:6}}>{current?<FactTag factId={f.id}/>:<b>{f.id}</b>} · {f.condition} · Tier {f.tier} · {f.bucket}<div style={{whiteSpace:'pre-wrap'}}>{f.text}</div></div>)}
    </div>}
  </details>;
}

// v21.10 (Phase 5): AnkiReviewQueue hoisted to plain script above.
// v21.10 (Phase 4): AnkiReviewDecisionForm hoisted to plain script above.
function AnkiGenerator(){
  // v16.0: full-opacity text preserves contrast; background and checkboxes convey exclusions.
  // v16.0: named controls, visible selection states, and reflowing groups replace inaccessible fixed layouts.
  const [liveKB,setLiveKB]=useState(0);
  const cfg=useConfig();
  // v21.10 (Phase 4): subscribe to split KnowledgeDataCtx when available so persistence/registry ticks do not re-render AnkiGenerator while preserving isolated tests that mock only useKnowledge.
  const K=(typeof useKnowledgeData==='function'?useKnowledgeData:useKnowledge)();
  // v15.14: was useState with no UI and no setter call anywhere. Inlined; values unchanged (hoisted in v21.10 Phase 5).
  const [focusContext,setFocusContext]=useState('');
  const [outcomes,setOutcomes]=useState('');
  const [points,setPoints]=useState('');
  const [busy,setBusy]=useState(false);
  const [prog,setProg]=useState(0);
  const [logs,pushLog,setLogs]=useCappedLog();
  const [cards,setCards]=useState([]);
  const [ledger,setLedger]=useState('');
  const [view,setView]=useState('table');
  const [notePage,setNotePage]=useState(0);
  const [editBlocked,setEditBlocked]=useState(null);
  const [styleOnly,setStyleOnly]=useState(false); // v15.16: review filter only; export still uses kept notes in the selected tier.
  const [tierFilter,setTierFilter]=useState('all');
  const [ankiConditionFilter,setAnkiConditionFilter]=useState('');
  const [ankiScopeMode,setAnkiScopeMode]=useState('all');
  const [warningFilter,setWarningFilter]=useState('all');
  const [inspectNote,setInspectNote]=useState(null);
  const [editFocus,setEditFocus]=useState(null);
  const [sourceAudit,setSourceAudit]=useState(null);
  const [reviewDecisions,setReviewDecisions]=useState([]);
  const [auditBusy,setAuditBusy]=useState(false);
  // v16.2: source checking has its own explicit settings; changing generation settings is not an audit experiment.
  const [auditFamily,setAuditFamily]=useState('hydrogen'),[auditLevel,setAuditLevel]=useState('medium');
  const [savingEvidence,setSavingEvidence]=useState(false),[evidenceError,setEvidenceError]=useState('');
  const auditModel=auditFamily==='neon'?cfg.neonModel:cfg.hydrogenModel;
  const auditNoXhigh=(typeof geminiIsArgon==='function'?geminiIsArgon(auditModel):/argon/i.test(String(auditModel||'')))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(auditModel));
  const effAuditLevel=auditNoXhigh&&auditLevel==='xhigh'?'high':auditLevel;
  const auditRun=useRef(null),auditInputs=useRef(null);
  const [batch,setBatch]=useState(null);
  const [interruptedRun,setInterruptedRun]=useState(null);
  const [diagnosticsOpen,setDiagnosticsOpen]=useState(false); // v17.3: the diagnostics JSON is built only while its details element is open
  const activeRun=useRef(null),currentKB=useRef(K.knowledgeBase);
  const current=!!batch&&batch.sourceKB===K.knowledgeBase;
  // v21.10 (Phase 4): memoize kbFactView(K.knowledgeBase) once so render/keystroke paths do not rebuild it multiple times per render.
  const kbView=useMemo(()=>kbFactView(K.knowledgeBase),[K.knowledgeBase]);
  useEffect(()=>()=>{auditRun.current?.ctl.abort();auditRun.current=null;},[]);
  useEffect(()=>{setEditBlocked(null);},[tierFilter]); // v21.10 (Phase 4): clear stale blocked-edit banner when tier filter changes
  useEffect(()=>{if(editFocus&&view==='table'){const field=document.getElementById('anki-text-'+editFocus);if(field){field.scrollIntoView({block:'center'});field.focus();setEditFocus(null);}}},[editFocus,view,tierFilter,warningFilter,styleOnly,notePage]);
  const sourceConflicts=useMemo(()=>ankiSourceConflicts(batch?.snapshot||ankiSourceSnapshot(kbView)),[batch,kbView]); // v18.4: entry facts too
  const reviewCandidates=useMemo(()=>current?ankiReviewCandidates(cards):[],[cards,current]);
  const candidateIds=useMemo(()=>new Set(reviewCandidates.flatMap(g=>g.members.map(m=>m.noteId))),[reviewCandidates]);
  const conflictIds=useMemo(()=>new Set(sourceConflicts.map(f=>f.factId)),[sourceConflicts]);
  const coverage=useMemo(()=>ankiBatchSummary(cards,batch,current),[cards,batch,current]);
  // v16.2: mapping and condition discrepancies are review filters, independent of export selection.
  const conditionIndex=useMemo(()=>ankiConditionTagIndex(batch?.snapshot),[batch]);
  const sourceLinkIssues=useMemo(()=>new Map(cards.map(c=>[c.id,ankiSourceLinkStatus(c,batch?.snapshot)])),[cards,batch]);
  const conditionTagIssues=useMemo(()=>new Map(cards.map(c=>[c.id,ankiConditionTagCheck(c,batch?.snapshot,conditionIndex)])),[cards,batch,conditionIndex]);
  const selected=useMemo(()=>ankiSelection(cards,current,tierFilter),[cards,current,tierFilter]);
  const styleWarnings=useMemo(()=>ankiCreateStyleCache(),[batch]);
  // v16.3: stale checks retain downloadable evidence but cannot contribute current queue claims.
  const reviewItems=useMemo(()=>current?ankiAuditReviewItems(ankiSourceAuditCurrent(sourceAudit,{cards,batch,tier:tierFilter,current})?sourceAudit:null,cards,batch,tierFilter,styleWarnings):[],[sourceAudit,cards,batch,tierFilter,current,styleWarnings]);
  // v17.3: these refs used to be written during render. Render-time readers use the memoized value;
  // event handlers and in-flight source checks read the refs, which the effect below syncs before the
  // invalidation effect that follows it runs.
  const auditInputsValue=useMemo(()=>({cards,batch,tier:tierFilter,current,reviewItems,reviewDecisions,reviewRun:sourceAudit}),[cards,batch,tierFilter,current,reviewItems,reviewDecisions,sourceAudit]);
  useEffect(()=>{auditInputs.current=auditInputsValue;currentKB.current=K.knowledgeBase;},[auditInputsValue,K.knowledgeBase]);
  // v16.0: source checks describe a captured selection; edits and replacement cannot publish late verdicts.
  useEffect(()=>{
    const run=auditRun.current;
    if(run&&!ankiSourceAuditCurrent(run,auditInputs.current)){
      run.ctl.abort();auditRun.current=null;setAuditBusy(false);
      setSourceAudit(ankiSourceAuditState(run,'interrupted','Notes, tier selection or Knowledge Base changed. Prepare a new check.'));
    }
  },[cards,batch,tierFilter,current]);
  useEffect(()=>setReviewDecisions([]),[batch]);
  const saveReviewDecision=(item,disposition,coveredBy,reason)=>{
    if(busy||!reviewItems.some(x=>x.key===item.key&&x.signature===item.signature))throw Error('Review this item again after the notes finish changing.');
    const decision=ankiMakeReviewDecision(item,disposition,coveredBy,reason,auditInputsValue,sourceAudit);
    setReviewDecisions(previous=>[...previous,decision]);
  };
  // v15.17: changing one note previously reparsed every unchanged note and linked source.
  const numericCache=useMemo(()=>new WeakMap(),[batch,current]);
  const numericAudits=useMemo(()=>new Map(cards.map(c=>{if(!numericCache.has(c))numericCache.set(c,ankiNumericAudit(c,batch,current));return[c.id,numericCache.get(c)];})),[cards,batch,current,numericCache]);
  const collisionGroups=useMemo(()=>ankiCollisionGroups(cards).map((g,groupIndex)=>({...g,groupIndex})),[cards]);
  const collisionsByNote=useMemo(()=>{
    const map=new Map(cards.map(c=>[c.id,[]]));
    for(const group of collisionGroups)for(const id of new Set(group.members.map(m=>m.noteId)))map.get(id).push(group);
    return map;
  },[cards,collisionGroups]);
  // v24.0: derive actionableCollisions by filtering collisionGroups to kept noteIds instead of running a second full cloze parse scan.
  const actionableCollisions=useMemo(()=>{
    const keptIds=new Set((coverage.kept||[]).map(c=>c.id));
    const out=[];
    for(const g of collisionGroups){
      const members=g.members.filter(m=>keptIds.has(m.noteId));
      if(members.length>1)out.push({front:g.front,members,kind:new Set(members.map(m=>JSON.stringify(m.answers))).size>1?'different-answer':'same-answer'});
    }
    return out;
  },[collisionGroups,coverage.kept]);
  // v16.7: manual repairs may create exact duplicates; merging remains an explicit choice and preserves different Keep states.
  const exactDuplicateCount=useMemo(()=>ankiExactDuplicateCount(cards),[cards]);
  const mergeExactDuplicates=()=>{if(!current||busy||auditBusy||(K.isCurrentSource&&!K.isCurrentSource(batch.sourceKB)))return;setCards(rows=>ankiDedupeCards(rows));};
  // Original evidence recomputes on source-currentness changes, preserving Not checked for a stale batch.
  const originalDiagnostics=useMemo(()=>ankiBatchDiagnostics(batch?.rawCards||[],batch,current),[batch,current]);
  const diagnostics=useMemo(()=>({...originalDiagnostics,current:ankiCurrentStatistics(cards,batch,current,coverage)}),[originalDiagnostics,cards,batch,current,coverage]);
  const missingPointers=useMemo(()=>selected.kept.filter(c=>!ankiSourcePointers(c,batch,current).length).length,[selected.kept,batch,current]);
  const registerAnki=K.registerArtifact;
  // v15.17: generation-only publication left stale entries after edits/deletion. This
  // effect uses stable dependencies and replaces only Anki entries, across every tier.
  const publishedAnki=useRef(null);
  // v15.17: Extra-only edits have unchanged inspector entries; old-source effects cannot relink against a new KB.
  useEffect(()=>{if(!registerAnki)return;const sourceKB=batch?.sourceKB||K.knowledgeBase,key=JSON.stringify(coverage.entries);
    if(publishedAnki.current?.sourceKB===sourceKB&&publishedAnki.current.key===key)return;
    publishedAnki.current={sourceKB,key};registerAnki('ankiNotes',coverage.entries,{sourceKB});
  },[registerAnki,coverage.entries,batch?.sourceKB,K.knowledgeBase]);
  useEffect(()=>{
    const run=activeRun.current;
    if(run&&run.sourceKB!==K.knowledgeBase){run.ctl.abort();setInterruptedRun(ankiRunEvidence(run,'source-replaced'));activeRun.current=null;setBusy(false);setLiveKB(0);setAbortCtl(null);pushLog({msg:'Knowledge Base replaced; in-flight generation cancelled.',t:'warn',ts:new Date().toLocaleTimeString()});}
  },[K.knowledgeBase]);
  useEffect(()=>()=>{activeRun.current?.ctl.abort();activeRun.current=null;},[]);
  // v19.2: expose live Anki notes and current-KB validity to Import to Gizmo without adding global symbol dependencies to isolated Anki lifecycle harnesses.
  // v21.10 (Phase 4): debounce live deck sync (250 ms) so card-editor keystrokes do not re-render App and GizmoImporter on every character.
  const publishAnkiDeck=K.publishAnkiDeck;
  useEffect(()=>{if(!publishAnkiDeck)return;const t=setTimeout(()=>{if(publishAnkiDeck)publishAnkiDeck({cards,batch,current,tierFilter});},250);return()=>clearTimeout(t);},[publishAnkiDeck,cards,batch,current,tierFilter]);
  const [showUncovered,setShowUncovered]=useState(false);
  const [ankiHeader,setAnkiHeader]=useState(false);
  const [includeSources,setIncludeSources]=useState(false);
  // v21.3: export-only 4-Pillar Trap Audit in Extra — enabled and always-open (<br>) by default, with collapsible (<details>) toggle.
  const [includeTrapAudit,setIncludeTrapAudit]=useState(true);
  const [trapAuditMode,setTrapAuditMode]=useState('open');
  // v22.2: optional export-only Master Deck alignment tags (Source::Suite::<Course>_<Exam> + always-on Layer::RNCore).
  const [includeSuiteSourceTag,setIncludeSuiteSourceTag]=useState(false);
  const [suiteSourceTagOverride,setSuiteSourceTagOverride]=useState('');
  const [alwaysStampRnCore,setAlwaysStampRnCore]=useState(false);
  // v25.1: opt-in Quarter hierarchical export tag (defaults OFF for byte-identical legacy .txt exports) & cross-quarter baseline dedup registry.
  const [includeQuarterTag,setIncludeQuarterTag]=useState(false);
  const [quarterTagOverride,setQuarterTagOverride]=useState('');
  const [skipExportedBaselines,setSkipExportedBaselines]=useState(false);
  const [rxTargetFactIds,setRxTargetFactIds]=useState([]);
  const [ledgerTick,setLedgerTick]=useState(0);
  const [ankiSyncState,setAnkiSyncState]=useState({busy:false,msg:'',err:''});
  const [abortCtl,setAbortCtl]=useState(null);
  useEffect(()=>typeof genLedgerSubscribe==='function'?genLedgerSubscribe(()=>setLedgerTick(n=>n+1)):undefined,[]);

  const {model,level:toolLevel}=cfg.forTool('anki');
  const getTier=useCallback(ankiTier,[]);
  const filteredCards=useMemo(()=>tierFilter==='all'?cards:cards.filter(c=>getTier(c.tags)===tierFilter),[cards,tierFilter,getTier]);
  const displayedCards=useMemo(()=>{
    const rows=ankiReviewFilter(filteredCards,'all',styleOnly,styleWarnings);
    if(warningFilter.startsWith('scope:'))return rows.filter(c=>ankiCardScopes(c.tags).some(s=>s.toLowerCase()===warningFilter.slice(6).toLowerCase()));
    if(warningFilter.startsWith('trap:'))return rows.filter(c=>ankiCardTraps(c.tags).some(s=>s.toLowerCase()===warningFilter.slice(5).toLowerCase()));
    if(warningFilter.startsWith('layer:'))return rows.filter(c=>ankiCardLayers(c.tags).some(l=>l.toLowerCase()===warningFilter.slice(6).toLowerCase()));
    if(warningFilter==='source')return rows.filter(c=>numericAudits.get(c.id)?.findings.length||(c.factIds||[]).some(id=>conflictIds.has(id)));
    if(warningFilter==='duplicate')return rows.filter(c=>candidateIds.has(c.id));
    if(warningFilter==='mapping')return rows.filter(c=>sourceLinkIssues.get(c.id)?.code!=='linked');
    if(warningFilter==='condition-tag')return rows.filter(c=>conditionTagIssues.get(c.id)?.status==='review');
    return ankiReviewFilter(rows,'all',warningFilter,styleWarnings);
  },[filteredCards,styleOnly,warningFilter,numericAudits,conflictIds,candidateIds,sourceLinkIssues,conditionTagIssues,styleWarnings]);
  const scopeCounts=useMemo(()=>{const ct={};cards.forEach(c=>ankiCardScopes(c.tags).forEach(s=>{ct[s]=(ct[s]||0)+1;}));return ct;},[cards]);
  const trapCounts=useMemo(()=>{const ct={};cards.forEach(c=>ankiCardTraps(c.tags).forEach(s=>{ct[s]=(ct[s]||0)+1;}));return ct;},[cards]);
  const layerCounts=useMemo(()=>{const ct={};cards.forEach(c=>ankiCardLayers(c.tags).forEach(s=>{ct[s]=(ct[s]||0)+1;}));return ct;},[cards]);
  const kbConceptNames=useMemo(()=>[...new Set((K.knowledgeBase.conditions||[]).map(c=>c.entryRole==='concept'?c.name:c.concept).filter(Boolean))],[K.knowledgeBase]);
  const kbHasTraps=useMemo(()=>Boolean(K.knowledgeBase.metadata?.examTraps)||(K.knowledgeBase.conditions||[]).some(c=>(c.facts||[]).some(f=>f&&f.trapRole)),[K.knowledgeBase]);
  const kbHasBridge=useMemo(()=>Boolean(K.knowledgeBase.metadata?.plateBridge)||kbView.conditions.some(c=>(c.facts||[]).some(f=>f&&f.clinicalLayer==='bridge')),[K.knowledgeBase,kbView]);
  const defaultSuiteSourceTag=useMemo(()=>typeof ankiDefaultSuiteSourceTag==='function'?ankiDefaultSuiteSourceTag(batch?.sourceKB||K.knowledgeBase):'',[batch?.sourceKB,K.knowledgeBase]);
  const effSuiteSourceTag=typeof ankiSanitizeSourceTag==='function'?ankiSanitizeSourceTag(suiteSourceTagOverride||defaultSuiteSourceTag):'';
  const defaultQuarterTag=useMemo(()=>{const src=batch?.sourceKB||K.knowledgeBase;return typeof kbNormalizeQuarter==='function'?kbNormalizeQuarter(src&&src.metadata&&src.metadata.quarter):'';},[batch?.sourceKB,K.knowledgeBase]);
  const effQuarterTag=typeof ankiSanitizeQuarterTag==='function'?ankiSanitizeQuarterTag(quarterTagOverride||defaultQuarterTag):'';
  const activeKbKeyForAnki=useMemo(()=>typeof genLedgerKbKey==='function'?genLedgerKbKey(batch?.sourceKB||K.knowledgeBase):'',[batch?.sourceKB,K.knowledgeBase]);
  const baselineRegCheck=useMemo(()=>typeof ankiCheckBaselineRegistry==='function'?ankiCheckBaselineRegistry(cards,batch,current,{kbKey:activeKbKeyForAnki}):{duplicateCount:0,duplicateCardIds:new Set(),matchesByCardId:new Map(),registrySize:0},[cards,batch,current,activeKbKeyForAnki,ledgerTick]);
  const exportableCards=useMemo(()=>{
    if(!skipExportedBaselines||!baselineRegCheck.duplicateCount)return cards;
    return cards.filter(c=>!baselineRegCheck.duplicateCardIds.has(c.id||(typeof ankiNoteContentHash==='function'?ankiNoteContentHash(c,batch,current):'')));
  },[cards,skipExportedBaselines,baselineRegCheck,batch,current]);
  const exportableKept=useMemo(()=>ankiSelection(exportableCards,current,tierFilter).kept,[exportableCards,current,tierFilter]);
  const notePageInfo=useMemo(()=>ankiPageRows(displayedCards,notePage),[displayedCards,notePage]);
  const pagedCards=notePageInfo.rows;
  const styleCount=useMemo(()=>filteredCards.filter(c=>styleWarnings(c).length>0).length,[filteredCards,styleWarnings]);
  const tierCounts=useMemo(()=>{const ct={'1':0,'2':0,'3':0,'?':0};cards.forEach(c=>{const t=getTier(c.tags);ct[t]=(ct[t]||0)+1;});return ct;},[cards,getTier]);

  const log=useCallback((msg,t='')=>pushLog({msg,t,ts:new Date().toLocaleTimeString()}),[pushLog]); // v15.14: capped, like the KB builder

  // v16.0: preparing a source check is local; only its explicit Run button consumes API quota.
  const prepareSourceAudit=()=>{
    if(!current||busy||auditBusy||auditRun.current)return;
    try{
      const groups=ankiAuditGroups(cards,batch,tierFilter,4);
      // v16.3: capture exact request text now so a resume cannot silently rebuild another prompt.
      const prompts=groups.map(group=>({groupId:group.id,text:ankiBuildSourceAuditPrompt(group)}));
      const clampedLevel=((typeof geminiIsArgon==='function'?geminiIsArgon(auditModel):/argon/i.test(String(auditModel||'')))||(typeof geminiIsCarbon==='function'?geminiIsCarbon(auditModel):/carbon/i.test(String(auditModel||''))))&&auditLevel==='xhigh'?'high':auditLevel;
      setSourceAudit({cards,batch,tier:tierFilter,model:auditModel,thinkingLevel:clampedLevel,groups,prompts,status:'prepared',preparedAt:new Date().toISOString(),builderSource:[ankiBuildSourceAuditPrompt,ankiBuildSourceAuditPromptV4,ankiAuditPacket,ankiAuditSourceTokens].map(fn=>fn.toString()).join('\n'),results:[],responses:[],failures:[],failureHistory:[],sessions:[],message:''});
    }catch(e){setSourceAudit({cards,batch,tier:tierFilter,status:'failed',groups:[],results:[],responses:[],failures:[],failureHistory:[],sessions:[],message:redactApiSecrets(e?.message||e,cfg.apiKey)});}
  };
  const runSourceAudit=()=>ankiRunSourceAuditWithEnv({sourceAudit,auditBusy,busy,auditRun,auditInputs,cfg,setSourceAudit,setAuditBusy});
  const cancelSourceAudit=()=>{const run=auditRun.current;if(run){run.ctl.abort();auditRun.current=null;setAuditBusy(false);setSourceAudit(ankiSourceAuditState(run,'cancelled','Completed source-check groups are retained.'));}};
  const openNote=(id,index)=>{setInspectNote({id,index});};
  // v16.7: Edit in Table must mount the requested note before its existing focus effect runs.
  // v16.9: a source-check FINDING may reference a note outside the selected tier (unlike
  // receipt targets, which are filtered to the selection), so Edit set a focus request for a row
  // that never mounted and the request stuck. The tier filter also decides what exports, so the
  // change is offered explicitly rather than made silently.
  const editNote=id=>{
    const row=cards.find(c=>c.id===id);
    if(row&&!filteredCards.some(c=>c.id===id)){setEditBlocked({id,tier:getTier(row.tags)});return;}
    setEditBlocked(null);setView('table');setStyleOnly(false);setWarningFilter('all');setNotePage(ankiPageForNote(filteredCards,id));setEditFocus(id);
  };
  const acceptBlockedEdit=()=>{
    if(!editBlocked)return;
    const {id,tier}=editBlocked,next=tier==='?'?'all':tier;
    const rows=next==='all'?cards:cards.filter(c=>getTier(c.tags)===next);
    setTierFilter(next);setNotePage(ankiPageForNote(rows,id));setEditBlocked(null);
    setView('table');setStyleOnly(false);setWarningFilter('all');setEditFocus(id);
  };
  const saveSourceAudit=async()=>{
    if(!sourceAudit||savingEvidence)return;
    setSavingEvidence(true);setEvidenceError('');
    try{const evidence=await ankiSourceAuditEvidence(sourceAudit,()=>auditInputs.current);downloadBlob(new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'}),evidence.filename);}
    catch(e){setEvidenceError('Could not save source-check evidence: '+e.message);}
    finally{setSavingEvidence(false);}
  };
  const updateSourceLinks=(id,ids)=>{
    if(!current||busy||batch.sourceKB!==currentKB.current)throw new Error('Source changed or generation is active. Review the current batch before editing links.');
    const original=cards.find(c=>c.id===id);if(!original)throw new Error('This note is no longer available.');
    // v16.2: confirming unchanged clean links must not invalidate a completed check.
    if(ankiSetSourceLinks(original,ids,batch.snapshot)===original)return;
    setCards(rows=>rows.map(c=>c.id===id?ankiSetSourceLinks(c,ids,batch.snapshot):c));
  };

  // Build optional focus context block
  function buildFocusBlock(){
    const parts=[];
    // v19.0: fall back to persisted K.knowledgeBase.numberedPoints when local points state is empty, and suppress heading-only points.
    const localPts=typeof parseAndNumberPoints==='function'?parseAndNumberPoints(points):[];
    const persistedPts=!points.trim()&&Array.isArray(K.knowledgeBase?.numberedPoints)?K.knowledgeBase.numberedPoints:[];
    const numberedPts=localPts.length?localPts:persistedPts;
    if(outcomes.trim())parts.push(`OUTCOMES (Learning Objectives the student must master):\n${outcomes.trim()}`);
    if(numberedPts.length&&typeof formatPointsForPrompt==='function')parts.push(`POINTS (Specific atomic content that must be covered):\n${formatPointsForPrompt(numberedPts)}`);
    else if(typeof parseAndNumberPoints!=='function'&&points.trim())parts.push(`POINTS (Specific content that must be covered):\n${points.trim()}`);
    if(focusContext.trim())parts.push(`ADDITIONAL CONTEXT:\n${focusContext.trim()}`);
    if(!parts.length)return'';
    return`\n\n═══ STUDENT-PROVIDED FOCUS CONTEXT ═══\n${parts.join('\n\n')}\n\nINSTRUCTIONS FOR FOCUS CONTEXT:\n- If Outcomes are listed, ensure EVERY outcome is covered by at least one card.\n- If Points are listed, ensure EVERY point has dedicated cards. Strip all [P#] or [NONE] tags from card text.\n- Use these to guide Tier assignment: content matching outcomes/points should be Tier 1.\n- If the source material is non-nursing (e.g., anatomy, physiology, chemistry, biology), adapt tag hierarchy to match the subject. Use Topic:: instead of Condition:: and subject-appropriate domain tags instead of Nursing::PLATE:: (e.g., AandP::Musculoskeletal::Structure, Bio::CellBiology::Mitosis). Still use the Tier system and the same card quality standards. When the source is the structured P-LATE Knowledge Base, its supplied P-LATE/Tier tags take precedence — do not re-map them.\n═══════════════════════════════════════\n`;
  }

  const run=useCallback(async()=>{return ankiRunWithEnv({cfg,log,K,ankiConditionFilter,ankiScopeMode,rxTargetFactIds,cancelSourceAudit,setBusy,setProg,setLogs,setInterruptedRun,activeRun,setAbortCtl,model,toolLevel,outcomes,points,focusContext,currentKB,buildFocusBlock,setLiveKB,setSourceAudit,setInspectNote,setShowUncovered,setNotePage,setEditBlocked,setBatch,setCards,setLedger});},[cfg,model,toolLevel,log,K.knowledgeBase,focusContext,outcomes,points,ankiConditionFilter,ankiScopeMode,rxTargetFactIds]);
  const recordExportedBaselines=useCallback(()=>{
    if(typeof ankiRecordBaselineRegistry==='function'){
      ankiRecordBaselineRegistry(exportableKept,batch,current,{quarter:quarterTagOverride||defaultQuarterTag,kbKey:activeKbKeyForAnki});
    }
  },[exportableKept,batch,current,quarterTagOverride,defaultQuarterTag,activeKbKeyForAnki]);
  const toggle=useCallback(id=>setCards(p=>p.map(c=>c.id===id?{...c,keep:!c.keep}:c)),[]);
  const del=useCallback(id=>setCards(p=>p.filter(c=>c.id!==id)),[]);
  // v15.8: recompute BOTH lint tiers on edit. They were evaluated once at generation, so a
  // user who fixed a missing cloze or a bad dose abbreviation kept the badge permanently and
  // the card stayed unchecked — uncorrectable from the UI, which is where corrections happen.
  // v15.17: structural eligibility and manual selection are independent; edits never flip keep.
  const updateField=useCallback((id,f,v)=>setCards(p=>p.map(c=>{
    if(c.id!==id)return c;
    if(c[f]===v)return c;
    const next={...c,[f]:v};
    // v16.7: edits retain traceability but make the supporting links a fresh manual review; only Text repair resolves a parsed boundary.
    if(f==='text'||f==='extra')next.sourceLinksNeedReview=true;
    if(f==='text')next.parseIssues=[];
    if(f==='text'||f==='extra'||f==='tags'){
      // v15.17: revalidate the actual edited fields; selection belongs to the student.
      next.pipeCount=2;
      next.lint=lintAnkiCard(next);
      const found=[];
      ankiUnsafeAbbrevScan(next.text,'Text',found);
      ankiUnsafeAbbrevScan(next.extra,'Extra',found);
      next.abbrev=found.map(x=>x.msg);
    }
    return next;
  })),[]);

  const exportTxt=useCallback(()=>{
    // v15.17/v21.3/v22.2/v25.1: validate current fields and batch identity again at the export boundary; compose optional 4-Pillar Trap Audit, Master Deck, Quarter tag, and baseline dedup skip set at export.
    const skipCardIds=skipExportedBaselines&&baselineRegCheck.duplicateCount>0?baselineRegCheck.duplicateCardIds:null;
    const exportTags=(includeSuiteSourceTag&&effSuiteSourceTag)||alwaysStampRnCore||(includeQuarterTag&&effQuarterTag)||skipCardIds?{sourceTag:includeSuiteSourceTag?effSuiteSourceTag:'',alwaysRnCore:alwaysStampRnCore,quarterTag:includeQuarterTag?effQuarterTag:'',skipCardIds}:null;
    const text=ankiExportText(cards,batch,current,tierFilter,ankiHeader,includeSources,includeTrapAudit?trapAuditMode:false,exportTags);if(!text)return;
    recordExportedBaselines();
    downloadBlob(new Blob([text],{type:'text/plain'}),'latte_anki_import'+(tierFilter!=='all'?'_tier'+tierFilter:'')+'.txt');
  },[cards,batch,current,tierFilter,ankiHeader,includeSources,includeTrapAudit,trapAuditMode,includeSuiteSourceTag,effSuiteSourceTag,alwaysStampRnCore,includeQuarterTag,effQuarterTag,skipExportedBaselines,baselineRegCheck,recordExportedBaselines]);

  const exportJson=useCallback(()=>{
    // v24.0 + v25.1: download structured raw Anki notes JSON and record exported baseline hashes cleanly.
    const skipCardIds=skipExportedBaselines&&baselineRegCheck.duplicateCount>0?baselineRegCheck.duplicateCardIds:null;
    const exportTags=(includeSuiteSourceTag&&effSuiteSourceTag)||alwaysStampRnCore||(includeQuarterTag&&effQuarterTag)||skipCardIds?{sourceTag:includeSuiteSourceTag?effSuiteSourceTag:'',alwaysRnCore:alwaysStampRnCore,quarterTag:includeQuarterTag?effQuarterTag:'',skipCardIds}:null;
    const json=ankiExportJson(cards,batch,current,tierFilter,includeSources,includeTrapAudit,exportTags);if(!json)return;
    recordExportedBaselines();
    downloadBlob(new Blob([json],{type:'application/json'}),'latte_anki_notes'+(tierFilter!=='all'?'_tier'+tierFilter:'')+'.json');
  },[cards,batch,current,tierFilter,includeSources,includeTrapAudit,includeSuiteSourceTag,effSuiteSourceTag,alwaysStampRnCore,includeQuarterTag,effQuarterTag,skipExportedBaselines,baselineRegCheck,recordExportedBaselines]);

  const keptCount=selected.kept.length;
  const trapAuditCount=useMemo(()=>selected.kept.filter(c=>ankiCardTrapAudit(c,batch,current)).length,[selected.kept,batch,current]);
  const liveLint=useMemo(()=>cards.filter(c=>c.lint&&c.lint.length).length,[cards]);
  const liveAbbrev=useMemo(()=>cards.filter(c=>c.abbrev&&c.abbrev.length).length,[cards]);
  // v24.0: memoize live scope exclusion counts instead of running ankiFilterFactView + kbUsableFactCount inline on every render.
  const ankiScopeStats=useMemo(()=>{
    const totC=(kbView.conditions||[]).length,totF=kbUsableFactCount(kbView);
    const hasRx=Array.isArray(rxTargetFactIds)&&rxTargetFactIds.length>0;
    const hasFlt=Boolean(ankiConditionFilter.trim()||ankiScopeMode!=='all'||hasRx);
    const subV=hasFlt&&totC?ankiFilterFactView(kbView,ankiConditionFilter,ankiScopeMode,hasRx?rxTargetFactIds:null):null;
    const keptC=subV?(subV.conditions||[]).length:totC,keptF=subV?kbUsableFactCount(subV):totF;
    return{totC,totF,hasFlt,keptC,keptF,dropC:Math.max(0,totC-keptC),isPartial:!['all','rn-only'].includes(ankiScopeMode)};
  },[kbView,ankiConditionFilter,ankiScopeMode,rxTargetFactIds]);

  // v17.0: configuration, generation status, coverage, review filters, the editable notes and
  // export all shared one column, and the export control sat halfway down it. Source and focus
  // now configure from the setup column; the results surface opens with what was produced and
  // what you can do with it, then coverage, review tools and the notes themselves. Cloze
  // content, validation tiers, selection rules and the export format are unchanged.
  return <Workbench
    setupLabel="Anki source and focus context"
    resultsLabel="Generated Anki notes"
    setup={<>
      <Step n="01" title="Source" note={(K.knowledgeBase.conditions||[]).length?(K.knowledgeBase.conditions||[]).length+' conditions'+(ankiConditionFilter.trim()||ankiScopeMode!=='all'?' · filtered':''):'empty'}>
        {(K.knowledgeBase.conditions||[]).length?<><div style={{fontSize:13,fontWeight:700,color:'var(--text-bright)'}}>Shared Knowledge Base ready</div><div style={{fontSize:12,color:'var(--text-dim)',marginTop:4}}>{K.knowledgeBase.conditions.length} conditions · {ankiScopeStats.totF} source-grounded facts · schema {K.knowledgeBase.metadata?.schemaVersion||'1.0'}</div><div style={{fontSize:12,color:'var(--accent)',marginTop:7}}>The Anki prompt formats these facts into cards without re-extracting source files.</div>
        <div className="field-block" style={{marginTop:10,marginBottom:8}}>
          <label htmlFor="anki-condition-filter" style={{fontSize:12}}>Concept / condition filter <span className="badge-opt">optional</span></label>
          <input id="anki-condition-filter" type="text" value={ankiConditionFilter} onChange={e=>setAnkiConditionFilter(e.target.value)} placeholder="e.g. Perfusion or heart failure — blank uses all"/>
          {kbConceptNames.length>0&&<div style={{display:'flex',gap:5,flexWrap:'wrap',marginTop:6,alignItems:'center'}}><span style={{fontSize:11,color:'var(--text-dim)'}}>Concepts:</span>{kbConceptNames.map(cn=>{const active=ankiConditionFilter.trim().toLowerCase()===cn.toLowerCase();return <button key={cn} type="button" className="btn-secondary" aria-pressed={active} style={{padding:'2px 8px',fontSize:11,borderColor:active?'var(--accent)':undefined,color:active?'var(--accent)':undefined}} onClick={()=>setAnkiConditionFilter(active?'':cn)}>{cn}</button>;})}</div>}
        </div>
        {(kbConceptNames.length>0||kbHasTraps||kbHasBridge||ankiScopeMode!=='all')&&(()=>{
          const {totC,totF,hasFlt,keptC,keptF,dropC,isPartial}=ankiScopeStats;
          return <div className="field-block" style={{marginBottom:0}}>
          <label htmlFor="anki-scope-mode" style={{fontSize:12}}>Concept / trap / layer scope <span className="badge-opt">P-LATE + Bridge</span></label>
          <select id="anki-scope-mode" value={ankiScopeMode} onChange={e=>setAnkiScopeMode(e.target.value)}>
            <option value="all">Full Coverage — All concept + exemplar facts (recommended)</option>
            <option value="rn-only">Full Coverage — RN Core only (exclude NP Bridge)</option>
            <option value="bridge-only">Partial Cram — NP Bridge only (mechanism &amp; differential prep)</option>
            <option value="core">Partial Cram — Concept Overviews + P Bridges + Differentiators</option>
            <option value="differentiator">Partial Cram — Priority Differentiators only (rapid exam cram)</option>
            <option value="deltas">Partial Cram — Exemplar Deltas + P Bridges + Differentiators</option>
            <option value="traps">Partial Cram — Exam Traps only (skips non-trap topics)</option>
          </select>
          {hasFlt&&totC>0&&(dropC>0||isPartial)&&<div role="status" style={{marginTop:6,padding:'6px 8px',borderRadius:6,fontSize:11,lineHeight:1.4,background:'rgba(245,158,11,0.1)',border:'1px solid rgba(245,158,11,0.35)',color:'var(--accent-warm)'}}>
            <strong>{dropC>0?`\u26a0 Partial scope excludes ${dropC} of ${totC} entries`:'\u2139 Partial scope active'}:</strong> includes {keptC}/{totC} entries ({keptF}/{totF} facts).{isPartial?' Choose "Full Coverage" above to retain all exam topics.':''}
          </div>}
        </div>;})()}
        {typeof NclexProWeakTagBridge==='function'&&<NclexProWeakTagBridge idPrefix="anki" mode="anki" kb={K.knowledgeBase} passphrase={cfg.nclexProPass} vaultUrl={cfg.nclexProUrl} unlockedCount={rxTargetFactIds.length} setters={{setConditionFilter:setAnkiConditionFilter,setOutcomes,setFocusContext,setIncludeTrapAudit,setRxTargetFactIds}}/>}
        </>:<><div style={{fontSize:13,fontWeight:700,color:'var(--accent-warm)'}}>No Knowledge Base loaded</div><div style={{fontSize:12,color:'var(--text-dim)',marginTop:4}}>Open Knowledge and build it from your source files first.</div></>}
      </Step>
      <Disclose summary="Focus context" note={(outcomes||points||focusContext)?'set':'not set'}>
        <p className="sect-lede">Guide card generation toward specific topics. Works for nursing <em>and</em> non-nursing content (A&P, chemistry, etc.) — when non-nursing content is detected, LATTE tags adapt to match the subject.</p>
          <div className="field-block" style={{marginBottom:8}}>
            <label htmlFor="anki-outcomes" style={{fontSize:12}}>Outcomes <span className="badge-opt">optional</span></label>
            <textarea id="anki-outcomes" rows={3} value={outcomes} onChange={e=>setOutcomes(e.target.value)} placeholder={"e.g.:\n1. Describe the structure and function of skeletal muscle\n2. Explain the sliding filament mechanism"}/>
          </div>
          <div className="field-block" style={{marginBottom:8}}>
            <label htmlFor="anki-points" style={{fontSize:12}}>Points <span className="badge-opt">optional</span></label>
            <textarea id="anki-points" rows={3} value={points} onChange={e=>setPoints(e.target.value)} placeholder={"\u2022 Sarcomere structure (A-band, I-band, Z-disc)\n\u2022 Neuromuscular junction\n\u2022 Calcium role in contraction"}/>
          </div>
          <div className="field-block">
            <label htmlFor="anki-context" style={{fontSize:12}}>Additional Context <span className="badge-opt">optional</span></label>
            <textarea id="anki-context" rows={2} value={focusContext} onChange={e=>setFocusContext(e.target.value)} placeholder="e.g. 'Focus on Ch. 10 only' or 'Exam covers cardiac system' or 'This is a chemistry textbook'"/>
          </div>
      </Disclose>
    </>}
    action={<>
      <div className="act-row">
        <button className="btn-primary" onClick={run} disabled={busy||!cfg.apiKey||!(K.knowledgeBase.conditions||[]).length}>{busy?'⟳ Processing...':!cfg.apiKey?'Enter API Key':!(K.knowledgeBase.conditions||[]).length?'Build Knowledge Base':'▶ Generate Cards'}</button>{busy&&<button className="btn-danger" onClick={()=>abortCtl?.abort()}>Cancel</button>}
      </div>
      <p className="act-note">Recommended Anki profile: Hydrogen / Medium. Current: {model} / {toolLevel}.{cfg.autoProfile&&(cfg.profiles?.anki?.m!=='hydrogen'||toolLevel!=='medium')&&<button className="btn-secondary" onClick={()=>cfg.setProfile('anki',{m:'hydrogen',lv:'medium'})}>Use recommended Anki profile</button>}{!cfg.autoProfile&&' Manual settings are active; switch to Auto in Settings to use per-tool profiles.'}</p>
    </>}
  >
    {busy&&<RunStatus label="Anki generation" value={prog} detail={<>{logs.length?('['+logs[logs.length-1].ts+'] '+logs[logs.length-1].msg):'Starting…'}{liveKB>0&&<span> · receiving {liveKB} KB</span>}</>}/>}
    {logs.length>0&&<Disclose summary="Generation log" open={logs.some(l=>l.t==='err')} note={logs.length+' line(s)'+(logs.filter(l=>l.t==='err').length?' · '+logs.filter(l=>l.t==='err').length+' error(s)':'')}>
      <div className="log-stream">
          {logs.map((l,i)=><div key={i} style={{color:l.t==='ok'?'var(--accent-green)':l.t==='err'?'var(--accent-red)':l.t==='warn'?'var(--accent-warm)':'var(--text-dim)'}}>[{l.ts}] {l.msg}</div>)}
      </div>
    </Disclose>}
    {sourceConflicts.length>0&&<details style={{marginBottom:12,color:'var(--accent-warm)'}}><summary>Source inconsistencies ({sourceConflicts.length}){batch&&!current?' · captured earlier KB':''}</summary>{sourceConflicts.map((f,i)=><p key={f.factId+':'+i}>{f.factId}: {f.msg}</p>)}<p>Original source values are preserved. These warnings do not block generation or export.</p></details>}
    {(cards.length>0||batch)&&<>
      <ResultsHead title="Cloze notes" count={<span style={{fontSize:12,color:'var(--text-dim)'}}><b style={{color:'var(--text)'}}>{displayedCards.length}</b> matching · {filteredCards.length} notes · <b style={{color:'var(--accent-green)'}}>{keptCount}</b> kept notes → {selected.reviews} review cards{filteredCards.filter(c=>c.lint&&c.lint.length).length>0&&<span style={{color:'var(--accent-warm)'}}> · {filteredCards.filter(c=>c.lint&&c.lint.length).length} lint</span>}</span>}>
            <div className="segmented-control" role="group" aria-label="Anki review view">
              {['table','list','preview'].map(v=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)} >{v==='table'?'Table':v==='list'?'List':'Preview'}</button>)}
            </div>
        <button className="btn-primary" onClick={exportTxt} disabled={!exportableKept.length}>⬇ Export .txt</button>
        <button className="btn-secondary" onClick={exportJson} disabled={!exportableKept.length}>⬇ .json</button>
        {typeof AnkiNclexProSyncButtons==='function'&&<AnkiNclexProSyncButtons kept={exportableKept} keptCount={exportableKept.length} batch={batch} kb={K.knowledgeBase} includeTrapAudit={includeTrapAudit} current={current} passphrase={cfg.nclexProPass} vaultUrl={cfg.nclexProUrl} scopeLabel={[ankiConditionFilter.trim(),!['all','rn-only'].includes(ankiScopeMode)?ankiScopeMode:''].filter(Boolean).join(' · ')} syncState={ankiSyncState} setSyncState={setAnkiSyncState} onExported={recordExportedBaselines}/>}
      </ResultsHead>
      {typeof NclexProSyncBanner==='function'&&<NclexProSyncBanner state={ankiSyncState}/>}
      {baselineRegCheck.duplicateCount>0&&<div role="status" style={{marginBottom:8,padding:'7px 10px',borderRadius:6,border:'1px solid var(--warning-border)',background:'var(--warning-bg)',fontSize:11.5,display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}>
        <span style={{color:'var(--accent-warm)',fontWeight:600}}>♻ Cross-quarter Anki Registry: {baselineRegCheck.duplicateCount} baseline card(s) already exported in a prior quarter.</span>
        <label style={{display:'inline-flex',alignItems:'center',gap:5,color:'var(--text)',cursor:'pointer',fontWeight:600}}>
          <input id="anki-skip-baseline-dups" type="checkbox" checked={skipExportedBaselines} onChange={e=>setSkipExportedBaselines(e.target.checked)} style={{accentColor:'var(--accent)'}}/>
          Skip already-exported baseline cards ({exportableKept.length} kept to export)
        </label>
      </div>}
      <div className="meta-row">
            <label title="Prepend #separator:Pipe / #notetype:Cloze / #tags column:3 and HTML-escape < > & so the file imports in one click. Leave off if your importer maps fields manually.">
              <input type="checkbox" checked={ankiHeader} onChange={e=>setAnkiHeader(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Anki header
            </label>
            <label><input type="checkbox" checked={includeSources} onChange={e=>setIncludeSources(e.target.checked)}/>Include source references</label>
            <label title="Injects a concise, source-grounded 4-Pillar Trap Audit ([1] Twin, [2] 1st vs. Rx, [3] Hold / Never, [4] Slope) into the exported Extra (Back Extra) field for every single-exemplar note whose condition has trap-mapped facts. Leaves editable Extra cells, numeric checks, and Gizmo imports untouched.">
              <input id="anki-include-trap-audit" type="checkbox" checked={includeTrapAudit} onChange={e=>setIncludeTrapAudit(e.target.checked)} style={{accentColor:'var(--accent)'}}/>4-Pillar Trap Audit in Extra{trapAuditCount>0&&<span> ({trapAuditCount})</span>}
            </label>
            {includeTrapAudit&&<span role="group" aria-label="4-Pillar Trap Audit display mode" style={{display:'inline-flex',gap:4,alignItems:'center',flexWrap:'wrap'}}>
              <button type="button" className="btn-secondary" aria-pressed={trapAuditMode==='open'} style={{padding:'2px 8px',fontSize:11,borderColor:trapAuditMode==='open'?'var(--accent)':undefined,color:trapAuditMode==='open'?'var(--accent)':undefined}} onClick={()=>setTrapAuditMode('open')}>Always open</button>
              <button type="button" className="btn-secondary" aria-pressed={trapAuditMode==='collapsible'} style={{padding:'2px 8px',fontSize:11,borderColor:trapAuditMode==='collapsible'?'var(--accent)':undefined,color:trapAuditMode==='collapsible'?'var(--accent)':undefined}} onClick={()=>{setTrapAuditMode('collapsible');if(!ankiHeader)setAnkiHeader(true);}}>Collapsible (&lt;details&gt;)</button>
            </span>}
            {includeTrapAudit&&trapAuditCount>0&&!ankiHeader&&<span style={{color:'var(--accent-warm)'}}>Check <b>Anki header</b> (#html:true) for multi-line iOS formatting (<button type="button" className="btn-ghost" style={{padding:'0 4px',fontSize:11,textDecoration:'underline'}} onClick={()=>setAnkiHeader(true)}>enable</button>).</span>}
            <label title="Appends Source::Suite::<Course>_<Exam> at export without editing Tags cells.">
              <input id="anki-include-source-tag" type="checkbox" checked={includeSuiteSourceTag} onChange={e=>setIncludeSuiteSourceTag(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Source::Suite::{effSuiteSourceTag||'tag'}
            </label>
            {includeSuiteSourceTag&&<input id="anki-source-tag-input" aria-label="Suite export source tag" type="text" value={suiteSourceTagOverride} onChange={e=>setSuiteSourceTagOverride(e.target.value)} placeholder={defaultSuiteSourceTag||'NUR221_Exam1'} style={{width:140,padding:'2px 6px',fontSize:11,fontFamily:'var(--font-mono)'}}/>}
            <label title="Appends Layer::RNCore at export even on plain RN KBs (bridge-only notes keep Layer::NPBridge).">
              <input id="anki-always-rncore" type="checkbox" checked={alwaysStampRnCore} onChange={e=>setAlwaysStampRnCore(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Always stamp Layer::RNCore
            </label>
            <label title="Appends Quarter::<YYYYQN>::Concept::<Slug>::Ex::<Slug> at export without mutating editable Tags cells (unchecked preserves legacy byte-identical exports).">
              <input id="anki-include-quarter-tag" type="checkbox" checked={includeQuarterTag} onChange={e=>setIncludeQuarterTag(e.target.checked)} style={{accentColor:'var(--accent)'}}/>Quarter::{effQuarterTag||'YYYYQN'}
            </label>
            {includeQuarterTag&&<input id="anki-quarter-tag-input" aria-label="Anki export quarter tag" type="text" value={quarterTagOverride} onChange={e=>setQuarterTagOverride(e.target.value)} placeholder={defaultQuarterTag||'2027-Q1'} style={{width:96,padding:'2px 6px',fontSize:11,fontFamily:'var(--font-mono)'}}/>}
            <span>Export options apply to .txt (and Preview Trap Audit); editable Extra/Tags stay unchanged.</span>
      </div>
      {batch?.outcome&&<p role="status" style={{color:batch.outcome.level==='ok'?'var(--accent-green)':'var(--accent-warm)'}}>{batch.outcome.label}{batch.truncated?' · response truncated':''}{batch.chunkIssues?.length?' · '+batch.chunkIssues.length+' chunk(s) failed or returned no note records':''}. Original responses remain in batch diagnostics.</p>}
      {batch&&!current&&<p role="alert" style={{color:'var(--accent-warm)'}}>These notes belong to an earlier Knowledge Base. Generate a new batch to restore source links, coverage, and export.</p>}
        {current&&<div style={{marginBottom:12,padding:'10px 12px',borderRadius:8,border:'1px solid '+(coverage.uncovered.length?'var(--error-border)':'var(--success-border)'),background:coverage.uncovered.length?'var(--error-bg)':'var(--success-bg)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
            <span style={{fontSize:12,fontWeight:600,color:coverage.uncovered.length?'var(--accent-red)':'var(--accent-green)'}}>
              Facts linked to kept notes: {coverage.coveredCount}/{coverage.total} (all tiers)
              {liveLint>0&&<span style={{color:'var(--accent-warm)',marginLeft:8}}>· {liveLint} lint issue{liveLint>1?'s':''}</span>}
              {liveAbbrev>0&&<span style={{color:'var(--accent-warm)',marginLeft:8}} title="Error-prone dose abbreviations — exportable, but fix the transcription first">· {liveAbbrev} unsafe abbreviation{liveAbbrev>1?'s':''}</span>}
            </span>
            {coverage.uncovered.length>0&&<button className="btn-secondary" style={{padding:'3px 10px',fontSize:12}} aria-expanded={showUncovered} onClick={()=>setShowUncovered(s=>!s)}>{showUncovered?'Hide':'Show'} {coverage.uncovered.length} uncovered</button>}
          </div>
          {showUncovered&&coverage.uncovered.length>0&&<div style={{marginTop:8,maxHeight:180,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}}>
            {coverage.uncovered.map(f=><div key={f.id} style={{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.5,marginBottom:4,color:'var(--text-dim)',display:'flex',gap:6,alignItems:'baseline',flexWrap:'wrap'}}><FactTag factId={f.id}/><span>{f.condition} · T{f.tier} · {f.bucket} — {f.text}</span></div>)}
          </div>}
        </div>}
      <Panel title="Review filters" className="flat">
        <div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap',alignItems:'center'}}>
          <span style={{fontSize:12,color:'var(--text-dim)',fontWeight:500}}>TIERS:</span>
          {['1','2','3'].map(t=><button key={t} aria-pressed={tierFilter===t} className={`tier-btn t${t} ${tierFilter===t?'active':''}`} onClick={()=>{setTierFilter(tierFilter===t?'all':t);setNotePage(0);}}>T{t} <b>{tierCounts[t]} notes</b></button>)}
          {tierFilter!=='all'&&<button className="btn-secondary" style={{padding:'3px 8px',fontSize:12}} onClick={()=>{setTierFilter('all');setNotePage(0);}}>Show All</button>}
          <label style={{display:'flex',gap:5,alignItems:'center',fontSize:12,marginLeft:8}}><input type="checkbox" checked={styleOnly} onChange={e=>{setStyleOnly(e.target.checked);setNotePage(0);}}/>Style warnings ({styleCount})</label>
        </div>
        {Object.keys(scopeCounts).length>0&&<div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap',alignItems:'center'}}>
          <span style={{fontSize:12,color:'var(--text-dim)',fontWeight:500}}>CONCEPT SCOPE:</span>
          {['Overview','Bridge','Differentiator','Contrast','Delta'].filter(s=>scopeCounts[s]).map(s=>{const tok='scope:'+s;return <button key={s} type="button" aria-pressed={warningFilter===tok} className="btn-secondary" style={{padding:'3px 9px',fontSize:12,borderColor:warningFilter===tok?'var(--accent)':undefined,color:warningFilter===tok?'var(--accent)':undefined}} onClick={()=>{setWarningFilter(warningFilter===tok?'all':tok);setStyleOnly(false);setNotePage(0);}}>{s} <b>({scopeCounts[s]})</b></button>;})}
          {warningFilter.startsWith('scope:')&&<button type="button" className="btn-secondary" style={{padding:'3px 8px',fontSize:12}} onClick={()=>{setWarningFilter('all');setNotePage(0);}}>All Scopes</button>}
        </div>}
        {Object.keys(trapCounts).length>0&&<div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap',alignItems:'center'}}>
          <span style={{fontSize:12,color:'var(--text-dim)',fontWeight:500}}>EXAM TRAPS:</span>
          {['TwinContrast','TrendSlope','PseudoImprovement','TherapyOvershoot','BedsideFirst','OrderedEscalation','HoldTriangle','DynamicMonitor','NeverClick'].filter(s=>trapCounts[s]).map(s=>{const tok='trap:'+s;return <button key={s} type="button" aria-pressed={warningFilter===tok} className="btn-secondary" style={{padding:'3px 9px',fontSize:12,borderColor:warningFilter===tok?'var(--accent-warm)':undefined,color:warningFilter===tok?'var(--accent-warm)':undefined}} onClick={()=>{setWarningFilter(warningFilter===tok?'all':tok);setStyleOnly(false);setNotePage(0);}}>{s} <b>({trapCounts[s]})</b></button>;})}
          {warningFilter.startsWith('trap:')&&<button type="button" className="btn-secondary" style={{padding:'3px 8px',fontSize:12}} onClick={()=>{setWarningFilter('all');setNotePage(0);}}>All Traps</button>}
        </div>}
        {Object.keys(layerCounts).length>0&&<div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap',alignItems:'center'}}>
          <span style={{fontSize:12,color:'var(--text-dim)',fontWeight:500}}>LAYER:</span>
          {['RNCore','NPBridge'].filter(s=>layerCounts[s]).map(s=>{const tok='layer:'+s;return <button key={s} type="button" aria-pressed={warningFilter===tok} className="btn-secondary" style={{padding:'3px 9px',fontSize:12,borderColor:warningFilter===tok?'var(--accent)':undefined,color:warningFilter===tok?'var(--accent)':undefined}} onClick={()=>{setWarningFilter(warningFilter===tok?'all':tok);setStyleOnly(false);setNotePage(0);}}>{s==='RNCore'?'RN Core':'NP Bridge'} <b>({layerCounts[s]})</b></button>;})}
          {warningFilter.startsWith('layer:')&&<button type="button" className="btn-secondary" style={{padding:'3px 8px',fontSize:12}} onClick={()=>{setWarningFilter('all');setNotePage(0);}}>All Layers</button>}
        </div>}
        {current&&<p style={{fontSize:12}}>Notes needing source-link review: {cards.filter(c=>sourceLinkIssues.get(c.id)?.code!=='linked').length} · Condition-tag discrepancies: {cards.filter(c=>conditionTagIssues.get(c.id)?.status==='review').length}. Use the review filter, then open Review and source to inspect or edit links.</p>}
        <p style={{fontSize:12}}>Identical-front groups: {actionableCollisions.length} among kept notes · {collisionGroups.length} across current rows. Warnings do not change selection.</p>
        <AnkiCollisionWarnings groups={collisionGroups} current={current}/>
        <details style={{fontSize:12,marginBottom:10}}><summary>Possible duplicate reviews ({reviewCandidates.length} groups)</summary><p>Same answers with overlapping sources and similar context. Different decisions may still need separate cards; nothing is removed.</p>{reviewCandidates.map((g,i)=><div key={i} style={{padding:8,border:'1px solid var(--border)',marginTop:6}}>{g.members.map(m=><div key={m.noteId+':'+m.index}><button className="btn-ghost" onClick={()=>openNote(m.noteId,m.index)}>Review {m.noteId} · c{m.index}</button><div>{m.front}</div><div>Answer: {m.answers.join(' / ')}</div></div>)}</div>)}</details>
        <label style={{fontSize:12}}>Review findings <select aria-label="Anki review findings" value={warningFilter} onChange={e=>{setWarningFilter(e.target.value);setStyleOnly(false);setNotePage(0);}}>{(warningFilter.startsWith('scope:')||warningFilter.startsWith('trap:')||warningFilter.startsWith('layer:'))&&<option value={warningFilter}>Pill filter ({warningFilter})</option>}<option value="all">All notes</option><option value="answer-visible">Answer visible</option><option value="shared-gaps">Several gaps hide together</option><option value="list-recall">3+ gaps hide together</option><option value="long-front">Long front</option><option value="front-anchor">Condition/topic cue</option><option value="front-label">Retrieval label</option><option value="article-clue">Article clue</option><option value="duplicate">Possible duplicate</option><option value="source">Numeric/source warnings</option><option value="mapping">Source-link review</option><option value="condition-tag">Condition-tag discrepancies</option></select></label>
        <details style={{margin:'12px 0',padding:10,border:'1px solid var(--border)',borderRadius:8}}><summary>Optional · Check against KB</summary>
          <p>Checks source meaning, missing recall targets, duplicate targets and priority loss. Uses the captured fact text and all note tiers, with Tier {tierFilter==='all'?'1–3':tierFilter} selected for export. Findings are suggestions, not clinical validation. This checks against the captured KB, so a mistake already in that KB can survive the check; compare questionable facts with the original source.</p>
          {/* v16.2: preparation and a completed AI check must not share an ambiguous download label. */}
          <p>Prepare a review packet locally, then run the check explicitly. The checker accounts for source words as targets or context, then compares complete note claims. Valid records survive an incomplete check; unresolved records remain available for review and retry.</p>
          <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}><label>Checker model <select aria-label="Source checker model" value={auditFamily} disabled={auditBusy} onChange={e=>{const fam=e.target.value;setAuditFamily(fam);const mId=fam==='neon'?cfg.neonModel:cfg.hydrogenModel;if((geminiIsArgon(mId)||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(mId)))&&auditLevel==='xhigh')setAuditLevel('high');}}><option value="hydrogen">Hydrogen</option><option value="neon">Neon</option></select></label><label>Checker thinking <select aria-label="Source checker thinking" value={effAuditLevel} disabled={auditBusy} onChange={e=>setAuditLevel(e.target.value)}>{(auditNoXhigh?['low','medium','high']:['low','medium','high','xhigh']).map(level=><option key={level} value={level}>{level}</option>)}</select></label></div>
          <button className="btn-secondary" onClick={prepareSourceAudit} disabled={!current||busy||auditBusy}>Prepare review packet — no AI check yet</button>
          {sourceAudit&&<div>
            <p role="status">{ankiSourceAuditLabel(sourceAudit,ankiSourceAuditCurrent(sourceAudit,auditInputsValue))}{!ankiSourceAuditCurrent(sourceAudit,auditInputsValue)&&' · outdated for the current notes or source'}</p>
            {sourceAudit.message&&<p>{sourceAudit.message}</p>}
            {!auditBusy&&ankiSourceAuditPending(sourceAudit).length>0&&<><p>{ankiSourceAuditPending(sourceAudit).length} remaining model request(s) · {sourceAudit.model} / {sourceAudit.thinkingLevel}. Run uses API quota; transport retries may add attempts. Captured settings and prompts are reused; accepted groups are retained.</p><button className="btn-secondary" disabled={busy||!ankiSourceAuditCurrent(sourceAudit,auditInputsValue)} onClick={runSourceAudit}>{sourceAudit.status==='prepared'?'Run':'Retry / resume'} {ankiSourceAuditPending(sourceAudit).length} source check(s)</button></>}
            {(sourceAudit.failures||[]).length>0&&<details><summary>Unresolved or failed groups ({sourceAudit.failures.length})</summary>{sourceAudit.failures.map(f=><div key={f.groupId} style={{padding:8,overflowWrap:'anywhere'}}><b>{f.groupId} · {f.type} · attempt {f.attempt}</b><p>{f.error}</p>{f.detail&&<div>Location: {f.detail.path}{f.detail.factId&&' · '+f.detail.factId}{f.detail.noteId&&' · '+f.detail.noteId}{f.detail.sourceSpan&&<p style={{whiteSpace:'pre-wrap'}}>Rejected citation: {f.detail.sourceSpan}</p>}</div>}</div>)}</details>}
            {(sourceAudit.results||[]).some(g=>g.citationRecoveries?.length>0)&&<details><summary>Canonical citation matches recorded</summary>{sourceAudit.results.flatMap(g=>(g.citationRecoveries||[]).map((r,i)=><div key={g.groupId+':'+i} style={{padding:8,overflowWrap:'anywhere'}}>{g.groupId} · {r.path} · {r.factId} · {r.method}<p>Returned: {r.originalSourceSpan}</p><p>Captured source: {r.sourceSpan}</p></div>))}</details>}
            {auditBusy&&<button className="btn-secondary" onClick={cancelSourceAudit}>Cancel source check</button>}
            {sourceAudit.results.map(g=><div key={g.groupId} style={{marginTop:8}}><b>{g.groupId}</b><AnkiAuditReceipts result={g} onOpen={openNote} canOpen={sourceAudit.cards===cards&&sourceAudit.batch===batch&&current}/>{!g.findings.length&&<p>No validated findings in this group; unresolved records and semantic gaps may remain.</p>}{g.findings.map((f,i)=><div key={i} style={{padding:8,border:'1px solid var(--border)',marginTop:6}}><b>{f.code}</b> — {f.message}{f.suggestion&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><strong>Proposed edit to review — not applied:</strong> {f.suggestion}</p>}<div>{f.factIds.join(', ')}</div>{f.noteIds.map(id=><button key={id} className="btn-ghost" disabled={sourceAudit.cards!==cards||sourceAudit.batch!==batch} onClick={()=>openNote(id)}>{id}</button>)}</div>)}</div>)}
            <button className="btn-secondary" disabled={savingEvidence} onClick={saveSourceAudit}>{savingEvidence?'Saving evidence...':sourceAudit.status==='prepared'?'Download unrun review packet':'Download source-check report'}</button>{evidenceError&&<p role="alert">{evidenceError}</p>}
          </div>}
        </details>
      </Panel>
        <AnkiReviewQueue items={reviewItems} decisions={reviewDecisions} inputs={auditInputsValue} run={sourceAudit} eligible={selected.kept} onDecision={saveReviewDecision} onOpen={openNote} onEdit={editNote} disabled={busy||!current}/>
        {editBlocked&&<p role="status" style={{fontSize:12,color:'var(--accent-warm)'}}>Note {editBlocked.id} is Tier {editBlocked.tier} and the Tier {tierFilter} filter is selected, so its row is not shown. The tier filter also decides which notes export. <button className="btn-secondary" onClick={acceptBlockedEdit}>Select Tier {editBlocked.tier==='?'?'All':editBlocked.tier} and edit</button> <button className="btn-ghost" onClick={()=>setEditBlocked(null)}>Dismiss</button></p>}
        {inspectNote&&cards.find(c=>c.id===inspectNote.id)&&<div style={{padding:12,border:'1px solid var(--accent)',borderRadius:8,marginBottom:12}}><button className="btn-secondary" onClick={()=>setInspectNote(null)}>Close selected review</button><AnkiReviewSource conditionCheck={conditionTagIssues.get(inspectNote.id)} key={inspectNote.id} card={cards.find(c=>c.id===inspectNote.id)} batch={batch} current={current} initialIndex={inspectNote.index} expanded onSourcesChange={busy?null:updateSourceLinks}/></div>}
        {exactDuplicateCount>0&&<p><button className="btn-secondary" onClick={mergeExactDuplicates} disabled={!current||busy||auditBusy}>Merge {exactDuplicateCount} exact duplicate note(s)</button> Only identical valid Text, Extra, tags and Keep choices merge; source links and original note locations are retained.</p>}
        <p style={{fontSize:12}}>Excluded from export: {selected.invalid} structural · {selected.manualExcluded} manually unchecked. Structural repairs restore eligibility; checkboxes record your choice.</p>
        <p style={{fontSize:12,color:'var(--text-dim)',margin:'0 0 10px'}}>Style warnings are suggestions; notes stay exportable. The style filter affects review only. Export includes all kept notes in the selected tier.</p>
        {includeSources&&<p style={{fontSize:12}}>{missingPointers} kept note(s) in this tier have no usable source pointer; exported as “Source: unavailable”. References are added only to the exported Extra field.</p>}
        {(styleOnly||warningFilter!=='all')&&!displayedCards.length&&<p role="status" style={{fontSize:12}}>No matching review findings in this tier.</p>}
        {displayedCards.length>ANKI_NOTE_PAGE_SIZE&&<nav aria-label="Anki note pages" style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginBottom:12}}>
          <button className="btn-secondary" disabled={notePageInfo.page===0} onClick={()=>setNotePage(notePageInfo.page-1)}>Previous notes</button>
          <span aria-live="polite">Notes {notePageInfo.start+1}–{notePageInfo.end} of {notePageInfo.total} · Page {notePageInfo.page+1} of {notePageInfo.pages}</span>
          <button className="btn-secondary" disabled={notePageInfo.page+1>=notePageInfo.pages} onClick={()=>setNotePage(notePageInfo.page+1)}>Next notes</button>
        </nav>}
        {view==='table'&&<div className="anki-tbl-wrap"><table aria-label="Editable Anki notes"><thead><tr><th scope="col" style={{width:36}}>Keep</th><th scope="col" style={{width:38}}>Tier</th><th scope="col">Text</th><th scope="col" style={{width:'16%'}}>Extra</th><th scope="col" style={{width:'16%'}}>Tags</th><th scope="col" style={{width:36}}>Remove</th></tr></thead><tbody>
          {pagedCards.map(c=><tr key={c.id} className={c.keep?'':'dim'} style={c.lint&&c.lint.length?{boxShadow:'inset 3px 0 0 var(--accent-red)'}:undefined} title={c.lint&&c.lint.length?('Lint: '+c.lint.map(x=>LINT_LABEL[x]||x).join(', ')):undefined}><td><input aria-label={'Keep note '+c.id} type="checkbox" checked={c.keep} onChange={()=>toggle(c.id)} style={{accentColor:'var(--accent)'}}/></td><td><TierBadge tier={getTier(c.tags)}/>{c.lint&&c.lint.length>0&&<span style={{color:'var(--accent-red)',fontSize:12,fontWeight:700,marginLeft:3}}>!</span>}</td><td><textarea id={'anki-text-'+c.id} aria-label={'Text for note '+c.id} className="cell-ta" value={c.text} rows={2} onChange={e=>updateField(c.id,'text',e.target.value)}/>{baselineRegCheck.matchesByCardId.has(c.id)&&<span style={{display:'inline-block',marginTop:3,fontSize:10.5,padding:'1px 6px',borderRadius:4,background:'var(--warning-bg)',border:'1px solid var(--warning-border)',color:'var(--accent-warm)',fontWeight:600}}>Already in {baselineRegCheck.matchesByCardId.get(c.id).quarter||'prior KB'}</span>}<AnkiStyleBadges issues={styleWarnings(c)}/><AnkiNoteDiagnostics card={c} audit={numericAudits.get(c.id)} current={current}/><AnkiCollisionReferences groups={collisionsByNote.get(c.id)}/><AnkiReviewSource conditionCheck={conditionTagIssues.get(c.id)} card={c} batch={batch} current={current} onSourcesChange={busy?null:updateSourceLinks}/></td><td><textarea aria-label={'Extra for note '+c.id} className="cell-ta" value={c.extra} rows={2} onChange={e=>updateField(c.id,'extra',e.target.value)}/></td><td><textarea aria-label={'Tags for note '+c.id} className="cell-ta tags-ta" value={c.tags} rows={2} onChange={e=>updateField(c.id,'tags',e.target.value)}/></td><td><button className="f-rm" aria-label={'Delete note '+c.id} onClick={()=>del(c.id)}>×</button></td></tr>)}
        </tbody></table></div>}

        {view==='list'&&pagedCards.map(c=><div key={c.id} style={{display:'flex',gap:8,padding:'10px 12px',background:c.keep?'var(--bg-input)':'var(--bg-card-alt)',border:'1px solid var(--border)',borderRadius:6,marginBottom:4,fontSize:12}}>
          <input aria-label={'Keep note '+c.id} type="checkbox" checked={c.keep} onChange={()=>toggle(c.id)} style={{accentColor:'var(--accent)',marginTop:2}}/>
          <TierBadge tier={getTier(c.tags)}/>
          <div style={{flex:1,minWidth:0}}><div style={{fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.5,wordBreak:'break-word'}}>{c.text}</div>{baselineRegCheck.matchesByCardId.has(c.id)&&<span style={{display:'inline-block',marginTop:3,fontSize:10.5,padding:'1px 6px',borderRadius:4,background:'var(--warning-bg)',border:'1px solid var(--warning-border)',color:'var(--accent-warm)',fontWeight:600}}>Already in {baselineRegCheck.matchesByCardId.get(c.id).quarter||'prior KB'}</span>}<AnkiStyleBadges issues={styleWarnings(c)}/><AnkiNoteDiagnostics card={c} audit={numericAudits.get(c.id)} current={current}/><AnkiCollisionReferences groups={collisionsByNote.get(c.id)}/><AnkiReviewSource conditionCheck={conditionTagIssues.get(c.id)} card={c} batch={batch} current={current} onSourcesChange={busy?null:updateSourceLinks}/>{c.extra&&<div style={{fontSize:12,color:'var(--text-dim)',marginTop:2}}>Extra: {c.extra}</div>}{c.tags&&<div style={{display:'flex',flexWrap:'wrap',gap:3,marginTop:4}}>{c.tags.split(/\s+/).map((t,j)=><span key={j} style={{fontSize:12,padding:'1px 6px',borderRadius:8,background:'var(--bg-card-alt)',color:'var(--text-dim)',border:'1px solid var(--border)'}}>{t}</span>)}</div>}{c.lint&&c.lint.length>0&&<div style={{display:'flex',flexWrap:'wrap',gap:3,marginTop:4}}>{c.lint.map((x,j)=><span key={j} style={{fontSize:12,padding:'1px 6px',borderRadius:8,background:'var(--error-bg)',color:'var(--accent-red)',border:'1px solid var(--error-border)'}}>{LINT_LABEL[x]||x}</span>)}</div>}{c.abbrev&&c.abbrev.length>0&&<div style={{display:'flex',flexWrap:'wrap',gap:3,marginTop:4}}>{c.abbrev.map((x,j)=><span key={j} title={x} style={{fontSize:12,padding:'1px 6px',borderRadius:8,background:'var(--warning-bg)',color:'var(--accent-warm)',border:'1px solid var(--warning-border)'}}>unsafe abbreviation</span>)}</div>}</div>
          <button className="f-rm" aria-label={'Delete note '+c.id} onClick={()=>del(c.id)}>×</button>
        </div>)}
    </>}
      {cards.length>0&&view==='preview'&&<div style={{display:'grid',gap:10}}>{pagedCards.map(c=><div key={c.id} style={{padding:12,background:c.keep?'var(--bg-input)':'var(--bg-card-alt)',border:'1px solid var(--border)',borderRadius:8}}>
        <div style={{display:'flex',gap:8,alignItems:'center'}}><label style={{fontSize:12}}><input type="checkbox" checked={c.keep} onChange={()=>toggle(c.id)}/> Keep</label><TierBadge tier={getTier(c.tags)}/><button className="btn-secondary" style={{marginLeft:'auto',padding:'3px 9px'}} onClick={()=>editNote(c.id)}>Edit in Table</button></div>
        <AnkiReviewCard card={c} trapAudit={includeTrapAudit?ankiCardTrapAudit(c,batch,current):null} trapAuditMode={trapAuditMode}/>
        <AnkiStyleBadges issues={styleWarnings(c)}/><AnkiNoteDiagnostics card={c} audit={numericAudits.get(c.id)} current={current}/><AnkiCollisionReferences groups={collisionsByNote.get(c.id)}/><AnkiReviewSource conditionCheck={conditionTagIssues.get(c.id)} card={c} batch={batch} current={current} onSourcesChange={busy?null:updateSourceLinks}/>
        {(c.lint||[]).length>0&&<div style={{color:'var(--accent-red)',fontSize:12,marginTop:5}}>Structural lint: {c.lint.map(x=>LINT_LABEL[x]||x).join(', ')}</div>}
        {(c.abbrev||[]).map((msg,i)=><div key={i} style={{color:'var(--accent-warm)',fontSize:12,marginTop:5}}>{msg}</div>)}
      </div>)}</div>}
      {interruptedRun&&<details style={{marginTop:14}}><summary>Interrupted batch: {interruptedRun.status} · {interruptedRun.rawResponses.length} completed response(s)</summary>
        <p>Partial output is retained for inspection; it contributes no notes or coverage.</p><button className="btn-secondary" onClick={()=>downloadBlob(new Blob([JSON.stringify(interruptedRun,null,2)],{type:'application/json'}),'anki-batch-diagnostics-interrupted.json')}>Save interrupted diagnostics</button>
      </details>}
      {batch&&<details style={{marginTop:14}} onToggle={e=>setDiagnosticsOpen(e.currentTarget.open)}><summary>Batch diagnostics · original responses before edits and exclusions</summary>
        {diagnosticsOpen&&<pre style={{fontSize:12,whiteSpace:'pre-wrap'}}>{JSON.stringify(diagnostics,null,2)}</pre>}
        <button className="btn-secondary" onClick={()=>downloadBlob(new Blob([JSON.stringify({suiteVersion:suiteVersion(),model:batch.model,thinkingLevel:batch.thinkingLevel,startedAt:batch.startedAt,completedAt:batch.completedAt,promptHashes:batch.promptHashes,context:batch.context,snapshot:batch.snapshot,chunkIds:batch.chunkIds,outcome:batch.outcome||null,truncated:!!batch.truncated,chunkIssues:batch.chunkIssues||[],mappingIssues:batch.mappingIssues,conditionTagChanges:batch.conditionTagChanges,conditionTagOutcomes:batch.conditionTagOutcomes||null,noteProvenance:ankiNoteProvenance(cards),diagnostics,rawResponses:batch.rawResponses},null,2)],{type:'application/json'}),'anki-batch-diagnostics.json')}>Save diagnostics and original responses</button>
      </details>}
      {batch&&batch.mappingIssues.length>0&&<details style={{marginTop:14}}><summary>Mapping diagnostics ({batch.mappingIssues.length}) · {batch.parsedNotes} parsed notes</summary>{batch.mappingIssues.map((x,i)=><div key={i} style={{fontSize:12}}>{x.code} — {x.id||x.noteId} · chunk {x.chunk}, line {Number.isFinite(x.line)?x.line:x.code==='missing-id'?'missing':'invalid'}</div>)}</details>}
      {ledger&&<div style={{background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',padding:16,marginTop:14}}>
        <div style={{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:1,color:'var(--text-dim)',marginBottom:8}}>Fact Coverage Map (fact-id → line #)</div>
        <pre style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--text-dim)',whiteSpace:'pre-wrap',lineHeight:1.6,maxHeight:220,overflowY:'auto',background:'var(--bg-deep)',padding:10,borderRadius:6,border:'1px solid var(--border)'}}>{ledger}</pre>
      </div>}
    {!cards.length&&!batch&&!busy&&<EmptyState mark="▤" title="No cards generated yet" note="Cards are written from the shared Knowledge Base, not re-extracted from your files, so every cloze keeps the fact it came from. Nothing exports until you have reviewed it." steps={['Build a Knowledge Base first — this tool reads it, not your PDFs.','Optionally point generation at the outcomes your exam lists.','Generate, review the cloze preview and warnings, then export .txt.']}/>}
  </Workbench>;
}

// ──── TOOL: NCLEX Extractor ────

// v21.10 (Phase 5): PageRangeSection & NumberInput hoisted to plain script above.
// v21.10 (Phase 4): NCLEXQuestionCard hoisted to plain script above.
