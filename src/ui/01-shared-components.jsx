
/* ═══════════════════════════════════════════════════════
   NAV ICONS (SVG)
   ═══════════════════════════════════════════════════════ */
// v17.0: the rail identifies tools by workflow position and a written name/role, so the
// six decorative glyphs are gone. An icon is kept only where it labels a control that is
// already named in text (Settings), which is also the inline-SVG canary the CSP tests probe.
const NavIcons={
  gear:()=><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>,
};
function FactTag({factId,children}){
  // v21.10 (Phase 4): subscribe to split KnowledgeDataCtx and FactInspectorActionsCtx so save ticks and drawer open/close do not re-render every FactTag.
  const K=useKnowledgeData();const FI=useFactInspectorActions();
  const source=useContext(ArtifactSourceCtx);
  const id=String(factId||'');
  if(source&&!artifactSourceCurrent(source,K.knowledgeBase))return <span className="fact-tag missing" title="Earlier Knowledge Base: this reference belongs to the original source">{children||id} (earlier source)</span>;
  const known=K.factIndex?K.factIndex.has(id.toLowerCase()):false;
  if(!FI)return <span className="fact-tag">{children||id}</span>;
  if(!known)return <span className="fact-tag missing" title={`${id} is not in the current Knowledge Base`}>{children||id}</span>;
  return <button type="button" className="fact-tag" onClick={()=>FI.openFactInspector(id)} title={`Inspect ${id}`}>{children||id}</button>;
}

// Read-only Fact Inspector drawer. Slides in from the right; shows the fact, its LATTE
// bucket/tier/type, source pointer, verbatim anchor, and downstream "Used in" usage from
// the shared artifact registry. Accessible: role=dialog, Escape-to-close, focus management,
// body scroll lock, focus restoration.
function FactInspectorDrawer(){
  const K=useKnowledge();const FI=useFactInspector();
  const factId=FI&&FI.inspectedFactId;
  const closeRef=useRef(null),returnFocusRef=useRef(null),drawerRef=useRef(null);
  const found=useMemo(()=>factId?findFactById(K.factIndex,factId):null,[factId,K.factIndex]);
  const usage=useMemo(()=>factId&&K.artifactRegistry?getFactUsage(K.artifactRegistry,factId):{anki:[],nclex:[],cases:[]},[factId,K.artifactRegistry]);

  // v19.0: do not overwrite returnFocusRef.current when focus is already inside the drawer across context re-renders.
  useEffect(()=>{
    if(!factId)return;
    if(!drawerRef.current||!drawerRef.current.contains(document.activeElement))returnFocusRef.current=document.activeElement;
    const onKey=e=>{
      if(e.key==='Escape'){e.preventDefault();FI.closeFactInspector();return;}
      if(e.key!=='Tab')return;
      // v15.14: the dialog declared aria-modal but never trapped focus, so Tab left it.
      const root=drawerRef.current;if(!root)return;
      const f=[...root.querySelectorAll('a[href],button:not([disabled]),textarea,input:not([disabled]),select,[tabindex]:not([tabindex="-1"])')].filter(el=>el.offsetParent!==null);
      if(!f.length)return;
      const first=f[0],last=f[f.length-1],here=document.activeElement;
      if(!root.contains(here)){e.preventDefault();first.focus();}
      else if(e.shiftKey&&here===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&here===last){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',onKey);
    const prevOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
    const t=setTimeout(()=>{try{closeRef.current&&closeRef.current.focus();}catch(e){}},30);
    return()=>{
      document.removeEventListener('keydown',onKey);
      document.body.style.overflow=prevOverflow;
      clearTimeout(t);
      try{returnFocusRef.current&&returnFocusRef.current.focus&&returnFocusRef.current.focus();}catch(e){}
    };
  },[factId]);

  if(!factId)return null;
  const fact=found&&found.fact,condition=found&&found.condition;
  const doCopy=async(text)=>{await copyText(text);};

  return <>
    <div className="drawer-scrim fact-drawer-scrim" onClick={()=>FI.closeFactInspector()}/>
    <div ref={drawerRef} className="drawer fact-drawer" role="dialog" aria-modal="true" aria-labelledby="fact-inspector-title">
      <div className="drawer-head fact-drawer-head">
        <span className="fd-id" id="fact-inspector-title">{String(factId).toUpperCase()}</span>
        <button ref={closeRef} className="drawer-close fact-drawer-close" aria-label="Close fact inspector" onClick={()=>FI.closeFactInspector()}>×</button>
      </div>
      <div className="drawer-body fact-drawer-body">
        {!fact?<div style={{fontSize:12.5,color:'var(--text-dim)',lineHeight:1.6}}>This fact ID is not in the current Knowledge Base. It may have come from an older run, or the Knowledge Base was rebuilt since this output was generated.</div>:<>
          <div style={{fontSize:13,fontWeight:700,color:'var(--text-bright)',marginBottom:8}}>{condition?condition.name:'—'}{condition?.entryRole==='concept'&&<span style={{fontWeight:500,color:'var(--accent)',marginLeft:6}}>· Concept Overview</span>}{condition&&condition.entryRole!=='concept'&&condition.concept&&<span style={{fontWeight:400,color:'var(--text-dim)',marginLeft:6}}>· {condition.entityKind?'Concept: ':'Exemplar of '}{condition.concept}</span>}{Array.isArray(condition?.relatedConcepts)&&condition.relatedConcepts.length>0&&<span style={{fontWeight:400,color:'var(--text-dim)',marginLeft:6}}>· Interrelated: {condition.relatedConcepts.join(', ')}</span>}{Array.isArray(condition?.contrastPartners)&&condition.contrastPartners.length>0&&<span style={{fontWeight:400,color:'var(--text-dim)',marginLeft:6}}>· Twin(s): {condition.contrastPartners.join(', ')}</span>}</div>
          <div className="fd-meta-row" style={{marginBottom:14}}>
            <span className="fact-bucket-badge">{fact.latteBucket}{fact.subtype?' · '+fact.subtype:''}</span>
            <span className={'tier-badge t'+(fact.tier||'')}>Tier {fact.tier}</span>
            {fact.factType&&fact.factType!=='other'&&<span className="fact-bucket-badge" style={{color:'var(--text-dim)'}}>{fact.factType}</span>}
            {fact.safetyCritical&&<span className="tier-badge t1">safety-critical</span>}
            {fact.conceptScope==='differentiator'&&<span className="tier-badge t1">⚑ priority differentiator</span>}
            {fact.conceptScope==='delta'&&<span className="tier-badge t3">exemplar delta</span>}
            {fact.conceptScope==='shared'&&<span className="fact-bucket-badge">shared concept</span>}
            {fact.trapRole&&<span className={'tier-badge '+(fact.trapRole==='never-click'||fact.trapRole==='pseudo-improvement'||fact.trapRole==='hold-triangle'?'t1':'t2')}>⚡ {(typeof KB_TRAP_ROLE_BADGE==='object'&&KB_TRAP_ROLE_BADGE[fact.trapRole])||fact.trapRole}{fact.contrastWith?' vs. '+fact.contrastWith:''}</span>}
            {fact.recovered&&<span className="fact-bucket-badge" style={{color:'var(--accent-green)'}}>audit-recovered</span>}
            {fact.derived&&<span className="fact-bucket-badge" style={{color:'var(--accent)'}}>derived-entry</span>}
            {Array.isArray(fact.pointAnchors)&&fact.pointAnchors.map(id=><span key={id} className={'tier-badge '+(id==='NONE'?'t2':'t3')} title="Mapped Point ID">[{id}]</span>)}
          </div>
          <div className="fd-section-label">Fact</div>
          <div className="fd-fact-text">{fact.text}</div>
          {fact.sourceQuote&&<><div className="fd-section-label">Verbatim anchor</div><div className="fd-anchor">{fact.sourceQuote}</div></>}
          <div className="fd-section-label">Source</div>
          <div className="fd-source">{[kbSourceText(fact),typeof kbProvenanceText==='function'?kbProvenanceText(fact):''].filter(Boolean).join(' · ')||'Pointer unavailable'}</div>
          <div className="fd-section-label">Used in</div>
          {(usage.anki.length||usage.nclex.length||usage.cases.length)?<div>
            {usage.anki.map((a,i)=><div key={'a'+i} className="fd-usage-item">🗂 Anki note {a.label||a.id}</div>)}
            {usage.nclex.map((q,i)=><div key={'q'+i} className="fd-usage-item">✍️ {q.label||('NCLEX question '+q.id)}</div>)}
            {usage.cases.map((c,i)=><div key={'c'+i} className="fd-usage-item">🩺 {c.label||('Case '+c.id)}</div>)}
          </div>:<div className="fd-usage-empty">No generated Anki notes, NCLEX questions, or case studies reference this fact yet. Generate outputs to build the traceability chain.</div>}
        </>}
      </div>
      {fact&&<div className="drawer-actions fd-drawer-actions">
        <button className="btn-secondary" onClick={()=>doCopy(fact.text)}>Copy fact</button>
        <button className="btn-secondary" onClick={()=>doCopy(formatFactCitation(fact))}>Copy citation</button>
      </div>}
    </div>
  </>;
}

/* ═══════════════════════════════════════════════════════
   WORKBENCH PRIMITIVES
   ═══════════════════════════════════════════════════════ */
// v17.0: every tool answers the same five questions — what am I working on, what do I
// supply, what do I press, what happened, what can I do with it. Before this each tool
// hand-rolled that as one long stack of inline-styled boxes ending in an output panel,
// so results opened below the fold and optional configuration outranked them. These
// primitives hold no tool state: they only place a compact setup column beside a larger
// results surface and give sections, disclosures and empty states one shared shape.
function Workbench({setup,setupLabel,action,resultsLabel,children}){
  return <div className="workbench">
    <section className="wb-setup" aria-label={setupLabel}>
      <div className="setup-scroll">
        {setup}
        {/* The run action sits directly under the last input when the column is short and
            sticks to its foot once the column scrolls, so it is never off-screen and never
            floats above a half-empty panel. */}
        {action&&<div className="setup-act">{action}</div>}
      </div>
    </section>
    <section className="wb-results" aria-label={resultsLabel}>{children}</section>
  </div>;
}

// v24.0 (Option C): Encrypted Study Suite Vault Lock Screen & Cloud KB Manager
function SuiteVaultLockOverlay({status,error,onUnlock,onRefresh}){
  const [pass,setPass]=useState('');
  const [busy,setBusy]=useState(false);
  const [localErr,setLocalErr]=useState('');
  const submit=async e=>{
    e.preventDefault();
    if(busy||!pass)return;
    setBusy(true);setLocalErr('');
    try{await onUnlock(pass);setPass('');}
    catch(err){setLocalErr(err&&err.message?err.message:String(err));}
    finally{setBusy(false);}
  };
  return(
    <div className="suite-vault-overlay" role="dialog" aria-modal="true" aria-label="Encrypted Study Suite Vault">
      <div className="suite-vault-card">
        <div className="suite-vault-badge">🔐 Encrypted Vault v2 · PBKDF2-600k + AES-256-GCM</div>
        <h1>P-LATE Study Suite</h1>
        {status==='checking'?(
          <p>Checking encrypted vault session…</p>
        ):status==='uninitialized'?(
          <>
            <p>This Study Suite Cloudflare Worker is deployed and fail-closed. Choose your private Study Suite passphrase once from your terminal to initialize encrypted cloud sync:</p>
            <code className="suite-vault-code">cd cloudflare-app &amp;&amp; node scripts/set_passphrase.mjs</code>
            <p style={{fontSize:12}}>This passphrase is independent from NCLEX Pro. Your Gemini API key stays strictly in browser sessionStorage and is never synced to Cloudflare.</p>
            <button type="button" className="btn-primary" style={{width:'100%'}} onClick={onRefresh}>Refresh Vault Status</button>
          </>
        ):(
          <>
            <p>Enter your Study Suite passphrase to decrypt your synced Knowledge Bases, Generation Ledger, and Study Settings. Raw PDFs and your Gemini API key stay local to your browser.</p>
            <div className="suite-vault-form" onKeyDown={e=>{if(e.key==='Enter')submit(e);}}>
              <input type="password" autoFocus autoComplete="current-password" placeholder="Study Suite passphrase" value={pass} onChange={e=>setPass(e.target.value)} disabled={busy}/>
              {(localErr||error)&&<div className="suite-vault-err" role="alert">{localErr||error}</div>}
              <button type="button" className="btn-primary" disabled={busy||!pass} style={{width:'100%'}} onClick={submit}>{busy?'Deriving keys & unlocking…':'Unlock Encrypted Study Suite'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SuiteCloudKbModal({kbs,busy,error,conflict,onResolveConflict,onClose,onPull,onDelete,onPushCurrent,onRefresh,hasLocalKb}){
  return(
    <div className="suite-cloud-modal" role="dialog" aria-modal="true" aria-label="Encrypted Cloud Knowledge Bases" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
      <div className="suite-cloud-dialog">
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:10}}>
          <h2 style={{margin:0,fontSize:17}}>☁ Encrypted Cloud KBs</h2>
          <button type="button" className="btn-secondary" style={{padding:'4px 10px',fontSize:12}} onClick={onClose}>Close</button>
        </div>
        <p style={{fontSize:12,color:'var(--text-dim)',margin:'0 0 12px',lineHeight:1.5}}>All Knowledge Bases, Ledger entries, and Settings are encrypted client-side with AES-256-GCM before leaving your browser. Gemini API keys are never uploaded.</p>
        {error&&<div className="suite-vault-err" style={{marginBottom:10}}>{error}</div>}
        {conflict&&typeof onResolveConflict==='function'&&(
          <div style={{padding:'10px 12px',marginBottom:12,borderRadius:8,border:'1px solid var(--danger-border,rgba(180,35,24,0.28))',background:'var(--danger-bg,rgba(180,35,24,0.06))'}}>
            <div style={{fontWeight:600,fontSize:12.5,marginBottom:6}}>Sync conflict on "{conflict.kbId}" (remote rev {conflict.currentRev})</div>
            <div style={{fontSize:11.5,color:'var(--text-dim)',marginBottom:8}}>Another device updated this Knowledge Base in the cloud. Choose whether to load the remote copy or overwrite the cloud with your local workspace.</div>
            <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              <button type="button" className="btn-primary" style={{fontSize:12}} disabled={busy} onClick={()=>onResolveConflict('pull')}>↓ Load Remote (rev {conflict.currentRev})</button>
              <button type="button" className="btn-danger" style={{fontSize:12}} disabled={busy} onClick={()=>onResolveConflict('overwrite')}>↑ Overwrite Cloud with Local</button>
            </div>
          </div>
        )}
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:12}}>
          {hasLocalKb&&<button type="button" className="btn-primary" disabled={busy} onClick={onPushCurrent}>{busy?'Syncing…':'↑ Sync Active KB + Ledger + Settings'}</button>}
          <button type="button" className="btn-secondary" disabled={busy} onClick={onRefresh}>↻ Refresh List</button>
        </div>
        {kbs.length===0?(
          <div style={{fontSize:12,color:'var(--text-dim)',padding:'14px 0'}}>No Knowledge Bases stored in cloud vault yet. Build or import a KB, then click Sync.</div>
        ):kbs.map(item=>(
          <div key={item.id} className="suite-cloud-row">
            <div style={{minWidth:0}}>
              <div style={{fontWeight:600,fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{item.label?.title||item.id}</div>
              <div style={{fontSize:11,color:'var(--text-dim)'}}>{item.label?.conditionCount||0} conditions · {item.label?.factCount||0} facts · rev {item.rev} · {(item.size/1024).toFixed(1)} KB</div>
            </div>
            <div style={{display:'flex',gap:6,flexShrink:0}}>
              <button type="button" className="btn-secondary" style={{padding:'4px 9px',fontSize:12}} disabled={busy} onClick={()=>onPull(item.id)}>Load</button>
              <button type="button" className="btn-danger" style={{padding:'4px 9px',fontSize:12}} disabled={busy} onClick={()=>{if(typeof window==='undefined'||typeof window.confirm!=='function'||window.confirm(`Delete "${item.label?.title||item.id}" from Cloudflare Vault?`))onDelete(item.id);}}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
// A required step in the setup column. The numeral shows sequence; the heading is the label.
// v21.10 (Phase 5 M1): Step, Disclose, Panel, EmptyState, ResultsHead, and RunStatus hoisted to plain script above.

// v21.9: KBExamTrapCard and KBFactList live in the plain script block above for <500 KB Babel headroom.
// ──── TOOL: Nursing Course Analyzer (v21.9) ────
