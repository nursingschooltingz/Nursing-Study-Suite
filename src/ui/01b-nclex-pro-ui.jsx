/* ── BEGIN NCLEX PRO & TOOL UI COMPONENTS ── */
// v24.0 (NSS-L3): extracted from src/core/09-nclex-pro-sync.js into src/ui/ now that esbuild replaces the 390 KB runtime Babel ceiling.
function AnkiNclexProSyncButtons({kept,keptCount,batch,kb,includeTrapAudit,current,passphrase,vaultUrl,scopeLabel='',syncState,setSyncState,onExported}){
  const h=React.createElement;
  // v22.6: allow customizing the deck name before syncing/exporting to NCLEX Pro and include active scopeLabel in default name so filtered subsets never overwrite full decks.
  const [deckName,setDeckName]=React.useState('');
  const srcKb=(batch&&batch.sourceKB)||kb||null;
  const km=React.useMemo(()=>nclexProKbMeta(srcKb),[srcKb]);
  const baseDeck=[km.course,km.exam].filter(Boolean).join(' · ')||'P-LATE Study Suite Flashcards';
  const defaultDeck=scopeLabel?`${baseDeck} · ${scopeLabel}`:baseDeck;
  const effDeckName=deckName.trim()||defaultDeck;
  const build=()=>nclexProConvertAnkiDeck(kept,batch,kb,{deckName:effDeckName,scopeLabel,getTrapAudit:includeTrapAudit?c=>ankiCardTrapAudit(c,batch,current):null,getSourceRef:c=>ankiSourcePointers(c,batch,current).join('; ')});
  return h(React.Fragment,null,
    h('input',{id:'anki-nclex-pro-deck-name','aria-label':'NCLEX Pro synced deck name',type:'text',value:deckName,onChange:e=>setDeckName(e.target.value),placeholder:defaultDeck,title:'Deck name in NCLEX Pro dropdown (leave blank for "'+defaultDeck+'")',style:{width:185,padding:'4px 8px',fontSize:12}}),
    h('button',{type:'button',className:'btn-secondary',disabled:!keptCount||syncState.busy,onClick:()=>nclexProRunFlashcardUiSync(build,passphrase,setSyncState,vaultUrl,onExported)},syncState.busy?'⟳ Syncing…':'☁ Sync to NCLEX Pro'),
    h('button',{type:'button',className:'btn-secondary',disabled:!keptCount,onClick:()=>{nclexProDownloadFlashcardsJson(build(),'NCLEX-Pro-Sync-Flashcards.json');if(typeof onExported==='function')try{onExported();}catch{}}},'⬇ NCLEX Pro .json')
  );
}
function NclexProSyncBanner({state}){
  if(!state||(!state.msg&&!state.err))return null;
  const h=React.createElement;
  return h('div',{style:{marginTop:8,marginBottom:8,padding:'8px 12px',borderRadius:8,fontSize:12,border:'1px solid '+(state.err?'var(--error-border)':'var(--success-border)'),background:state.err?'var(--error-bg)':'var(--success-bg)',color:state.err?'var(--accent-red)':'var(--accent-green)'}},state.err?('⚠ '+state.err):('✓ '+state.msg));
}
function NclexProSettingsField({cfg}){
  const h=React.createElement;
  const [urlDraft,setUrlDraft]=React.useState(cfg.nclexProUrl||'');
  const [passDraft,setPassDraft]=React.useState(cfg.nclexProPass||'');
  const [urlErr,setUrlErr]=React.useState('');
  const [urlWarn,setUrlWarn]=React.useState('');
  const passTimerRef=React.useRef(null);
  React.useEffect(()=>{setUrlDraft(cfg.nclexProUrl||'');setUrlErr('');},[cfg.nclexProUrl]);
  React.useEffect(()=>{setPassDraft(cfg.nclexProPass||'');},[cfg.nclexProPass]);
  React.useEffect(()=>()=>{if(passTimerRef.current)clearTimeout(passTimerRef.current);},[]);
  const commitPass=val=>{
    setPassDraft(val);
    if(passTimerRef.current)clearTimeout(passTimerRef.current);
    passTimerRef.current=setTimeout(()=>cfg.setNclexProPass?.(val),250);
  };
  const flushPass=val=>{
    if(passTimerRef.current){clearTimeout(passTimerRef.current);passTimerRef.current=null;}
    cfg.setNclexProPass?.(val);
  };
  const commitUrl=(raw,{confirmChange=false}={})=>{
    setUrlDraft(raw);
    const trimmed=String(raw||'').trim();
    if(!trimmed){setUrlErr('');setUrlWarn('');cfg.setNclexProUrl?.('');return;}
    try{
      const norm=nclexProNormalizeUrl(trimmed);
      if(confirmChange&&cfg.nclexProUrl&&cfg.nclexProUrl!==norm&&typeof window!=='undefined'&&typeof window.confirm==='function'){
        if(!window.confirm('Change NCLEX Pro Vault origin from '+cfg.nclexProUrl+' to '+norm+'? Only confirm if you control the new Worker URL.')){setUrlDraft(cfg.nclexProUrl);return;}
      }
      const p=new URL(norm);
      const isWorkersOrLoopback=p.hostname.endsWith('.workers.dev')||p.hostname==='localhost'||p.hostname==='127.0.0.1'||p.hostname==='[::1]';
      setUrlWarn(!isWorkersOrLoopback&&typeof location!=='undefined'&&location.protocol==='file:'?'Custom HTTPS domains require hosting Study Suite via the Option C Worker (standalone file CSP permits *.workers.dev and localhost only).':'');
      setUrlErr('');cfg.setNclexProUrl?.(norm);
    }catch(e){setUrlWarn('');setUrlErr(e?.message||'Enter a valid https:// Vault URL.');}
  };
  return h('div',{className:'sb-section'},
    h('label',{className:'sb-label',htmlFor:'suite-nclex-url'},'NCLEX Pro Vault Sync'),
    h('div',{className:'sb-field'},
      h('div',{style:{display:'flex',gap:6,alignItems:'center',marginBottom:6}},
        h('input',{id:'suite-nclex-url','aria-label':'NCLEX Pro Vault URL',type:'url',autoComplete:'off',value:urlDraft,onChange:e=>setUrlDraft(e.target.value),onBlur:e=>commitUrl(e.target.value,{confirmChange:true}),placeholder:'https://your-nclex-pro.workers.dev',spellCheck:false,style:{flex:1}}),
        urlDraft&&h('button',{type:'button',className:'btn-secondary','aria-label':'Clear NCLEX Pro Vault URL',style:{padding:'4px 10px',fontSize:12,flexShrink:0},onClick:()=>commitUrl('')},'Clear')
      ),
      urlErr&&h('div',{role:'alert',style:{fontSize:11,color:'var(--accent-red)',marginBottom:6}},'⚠ '+urlErr),
      urlWarn&&h('div',{role:'status',style:{fontSize:11,color:'var(--accent-warm)',marginBottom:6}},'ⓘ '+urlWarn),
      h('div',{style:{display:'flex',gap:6,alignItems:'center'}},
        h('input',{id:'suite-nclex-pass','aria-describedby':'suite-nclex-pass-help',autoComplete:'off',type:'password','data-1p-ignore':'true','data-lpignore':'true','data-form-type':'other',value:passDraft,onChange:e=>commitPass(e.target.value),onBlur:e=>flushPass(e.target.value),placeholder:'NCLEX Pro passphrase…',spellCheck:false,style:{flex:1}}),
        passDraft&&h('button',{type:'button',className:'btn-secondary','aria-label':'Clear NCLEX Pro passphrase',style:{padding:'4px 10px',fontSize:12,flexShrink:0},onClick:()=>{setPassDraft('');flushPass('');}},'Clear')
      ),
      h('div',{className:'sb-hint',id:'suite-nclex-pass-help'},'Configure your private Cloudflare NCLEX Pro Vault URL (saved locally) and session-only passphrase for E2E-encrypted sync of Anki flashcards, NCLEX worksheets, unfolding Case Studies, and FSRS-7 Weak-Tag Prescription pulls.')
    )
  );
}
function NclexProWeakTagBridge({idPrefix,mode,kb,passphrase,vaultUrl,unlockedCount=0,setters}){
  const h=React.createElement;
  const [rx,setRx]=useState(null);
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState('');
  const [err,setErr]=useState('');
  const [showPaste,setShowPaste]=useState(false);
  const [pasteText,setPasteText]=useState('');
  const [unlockLeeches,setUnlockLeeches]=useState(true);
  const fileRef=useRef(null);
  const rawSourceRef=useRef(null);

  // v22.6: re-resolve against the original raw pulled/loaded payload (not the already-filtered rx) when the active KB changes.
  useEffect(()=>{
    const src=rawSourceRef.current;
    if(!src)return;
    try{
      if(src.progress)setRx(nclexProAnalyzeWeakTagPrescription(src.progress,{aiBank:src.aiBank,aiFlashcards:src.aiFlashcards,kb}));
      else if(src.rawText)setRx(nclexProAnalyzeWeakTagPrescription(src.rawText,{kb}));
    }catch{}
  },[kb]);

  const handlePull=async()=>{
    setBusy(true);setErr('');setMsg('Connecting to NCLEX Pro…');
    try{
      const analyzed=await nclexProPullWeakTagPrescription({url:vaultUrl,passphrase,kb,onStatus:m=>setMsg(m)});
      rawSourceRef.current=analyzed._rawPull||null;
      setRx(analyzed);
      setMsg(`Loaded FSRS weaknesses from "${analyzed.scopeName}" (${analyzed.matchedConditionNames.length} matching KB condition(s)${analyzed.matchedLeechFactIds.length?` · ${analyzed.matchedLeechFactIds.length} leech fact(s)`:''}).`);
    }catch(e){setMsg('');setErr(e?.message||String(e));}
    finally{setBusy(false);}
  };
  const handleJsonText=(txt)=>{
    setErr('');
    try{
      const analyzed=nclexProAnalyzeWeakTagPrescription(txt,{kb});
      rawSourceRef.current={rawText:txt};
      setRx(analyzed);
      setShowPaste(false);setPasteText('');
      setMsg(`Loaded prescription "${analyzed.scopeName}" (${analyzed.matchedConditionNames.length} matching KB condition(s)).`);
    }catch(e){setErr(e?.message||String(e));}
  };
  const handleFile=e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    // v22.6: enforce 25 MB client file-size cap before loading prescription/progress JSON into memory.
    if(f.size>NCLEX_PRO_MAX_IMPORT_BYTES){
      setErr(`File too large (${(f.size/1048576).toFixed(1)} MB). Maximum supported JSON size is 25 MB.`);
      e.target.value='';
      return;
    }
    const r=new FileReader();
    r.onload=ev=>handleJsonText(String(ev.target?.result||''));
    r.readAsText(f);
    e.target.value='';
  };
  const handleApply=()=>{
    if(!rx)return;
    const res=mode==='cases'
      ?nclexProApplyPrescriptionToCases(rx,{unlockLeeches},setters)
      :(mode==='anki'
        ?nclexProApplyPrescriptionToAnki(rx,{unlockLeeches},setters)
        :nclexProApplyPrescriptionToNclex(rx,{unlockLeeches},setters));
    const targetLbl=mode==='cases'?'Case Study':(mode==='anki'?'Anki':'NCLEX');
    setMsg(`Applied to ${targetLbl} scope: ${res.appliedConditions?res.appliedConditions+' condition(s)':res.appliedConcepts+' concept(s)'}${rx.weakBuckets.length?' · P-LATE '+rx.weakBuckets.slice(0,3).join('/'):''}${Array.isArray(rx.matchedBridges)&&rx.matchedBridges.length?' · '+rx.matchedBridges.length+' cascade bridge(s)':''}${res.unlockedLeeches?' · '+res.unlockedLeeches+' leech fact(s) targeted':''}.`);
    setErr('');
  };
  const handleClear=()=>{
    rawSourceRef.current=null;
    setRx(null);setMsg('');setErr('');
    if(mode==='cases'){
      setters.setRxUnlockedCaseIds?.([]);
      setters.setCaseFocusOutcomes?.('');
      setters.setCaseFocusContext?.('');
    }else if(mode==='anki'){
      setters.setConditionFilter?.('');
      setters.setOutcomes?.('');
      setters.setFocusContext?.('');
      setters.setRxTargetFactIds?.([]);
    }else setters.setRxUnlockedFactIds?.([]);
  };

  return h('details',{id:idPrefix+'-nclex-pro-rx',style:{marginTop:8,marginBottom:8,padding:'7px 10px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',fontSize:11.5}},
    h('summary',{style:{cursor:'pointer',fontWeight:600,color:'var(--text-bright)',display:'flex',alignItems:'center',justifyContent:'space-between',gap:6,flexWrap:'wrap'}},
      h('span',null,'🎯 Prescribe from NCLEX Pro FSRS ',h('span',{className:'badge-opt'},'closed-loop remediation')),
      unlockedCount>0&&h('span',{style:{fontSize:10.5,color:'var(--accent-warm)',fontWeight:600}},'🩸 '+unlockedCount+' leech fact(s) unlocked')
    ),
    h('div',{style:{marginTop:7,display:'flex',flexDirection:'column',gap:6}},
      h('div',{style:{color:'var(--text-dim)',lineHeight:1.45}},'Pull live encrypted FSRS forgetting curves from NCLEX Pro (or load an exported Prescription / Progress JSON) to auto-target weak Conditions, P-LATE buckets, Exam Traps, and lapsed Leech facts in this Knowledge Base.'),
      h('div',{style:{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}},
        h('button',{type:'button',id:idPrefix+'-rx-pull-btn',className:'btn-secondary',disabled:busy,style:{padding:'3px 9px',fontSize:11.5},onClick:handlePull},busy?'⟳ Pulling…':'☁ Pull FSRS Weaknesses'),
        h('button',{type:'button',id:idPrefix+'-rx-file-btn',className:'btn-secondary',disabled:busy,style:{padding:'3px 9px',fontSize:11.5},onClick:()=>fileRef.current?.click()},'📂 Load Rx / Progress .json'),
        h('button',{type:'button',className:'btn-secondary',disabled:busy,style:{padding:'3px 9px',fontSize:11.5},onClick:()=>setShowPaste(v=>!v)},showPaste?'✕ Hide Paste':'📋 Paste JSON'),
        rx&&h('button',{type:'button',className:'btn-secondary',style:{padding:'3px 9px',fontSize:11.5,marginLeft:'auto'},onClick:handleClear},'Clear Rx'),
        h('input',{ref:fileRef,type:'file',accept:'.json',style:{display:'none'},onChange:handleFile})
      ),
      showPaste&&h('div',{style:{display:'flex',flexDirection:'column',gap:5}},
        h('textarea',{'aria-label':'Paste NCLEX Pro Prescription JSON',rows:3,value:pasteText,onChange:e=>setPasteText(e.target.value),placeholder:'Paste JSON from NCLEX Pro "📋 Suite Prescription"…',style:{fontSize:11,fontFamily:'var(--font-mono)'}}),
        h('div',null,h('button',{type:'button',className:'btn-secondary',style:{padding:'3px 9px',fontSize:11},onClick:()=>handleJsonText(pasteText)},'Parse Prescription JSON'))
      ),
      err&&h('div',{style:{color:'var(--accent-red)',fontSize:11.5}},'⚠ '+err),
      msg&&!err&&h('div',{style:{color:'var(--accent-green)',fontSize:11.5}},'✓ '+msg),
      rx&&h('div',{style:{padding:'7px 9px',borderRadius:5,border:'1px solid var(--border)',background:'var(--bg-card)',display:'flex',flexDirection:'column',gap:5}},
        h('div',{style:{fontSize:11.5,color:'var(--text)'}},
          h('b',null,'KB Match: '),
          rx.matchedConditionNames.length?rx.matchedConditionNames.slice(0,6).join(', ')+(rx.matchedConditionNames.length>6?` (+${rx.matchedConditionNames.length-6} more)`:''):(rx.matchedConcepts.length?'Concepts: '+rx.matchedConcepts.join(', '):'0 matching entries in current KB'),
          rx.weakBuckets.length?(' · Weak P-LATE: '+rx.weakBuckets.slice(0,3).join('/')):''
        ),
        rx.weakTraps.length>0&&h('div',{style:{fontSize:11,color:'var(--accent-warm)'}},'⚡ Weak Exam Traps: '+rx.weakTraps.slice(0,5).join(' · ')),
        Array.isArray(rx.weakCjmms)&&rx.weakCjmms.length>0&&h('div',{style:{fontSize:11,color:'var(--accent)'}},'🧠 Weak NCJMM Steps: '+rx.weakCjmms.slice(0,3).map(x=>{if(typeof x==='string')return x;const p=typeof x.accuracyPct==='number'?x.accuracyPct:(typeof x.pct==='number'?x.pct:null);return p!==null?`${x.step} (${p}%)`:x.step;}).join(' · ')),
        Array.isArray(rx.matchedBridges)&&rx.matchedBridges.length>0&&h('div',{style:{fontSize:11,color:'var(--accent-green)'}},'🔗 Weak Concept Bridges: '+rx.matchedBridges.slice(0,3).map(b=>`${b.sourceConcept} → ${b.targetConcept} (${b.triggerExemplarName})`).join(' · ')),
        rx.matchedLeechFactIds.length>0&&h('label',{style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',cursor:'pointer',fontSize:11.5}},
          h('input',{id:idPrefix+'-rx-unlock-leeches',type:'checkbox',checked:unlockLeeches,onChange:e=>setUnlockLeeches(e.target.checked),style:{accentColor:'var(--accent)'}}),
          h('span',null,'Unlock ',h('b',null,rx.matchedLeechFactIds.length),' lapsed Leech fact(s) from prior used-fact exclusion for fresh clinical re-angling')
        ),
        h('div',{style:{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}},
          h('button',{type:'button',id:idPrefix+'-rx-apply-btn',className:'btn-primary',disabled:!rx.matchedConditionIds.length&&!rx.matchedConcepts.length&&!rx.matchedLeechFactIds.length,style:{padding:'4px 11px',fontSize:11.5},onClick:handleApply},'✓ Apply Weak-Tag Scope')
        )
      )
    )
  );
}
function NgWorksheetPanel({ws,totalConcepts,view,setView,wsMd,workMd,syncState,onSync,onExportJson,onExportRawJson,diagnosticsAtEnd=true,setDiagnosticsAtEnd}){
  const h=React.createElement;
  const preStyle={whiteSpace:'pre-wrap',fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.7,color:'var(--text)',background:'transparent',border:'none',padding:0,margin:0};
  return h(React.Fragment,null,
    h(ResultsHead,{title:'NCLEX worksheet',count:ws.count+' questions · '+totalConcepts+' concepts'},
      h('button',{className:'btn-secondary'+(view==='worksheet'?' active':''),'aria-pressed':view==='worksheet',onClick:()=>setView('worksheet'),style:view==='worksheet'?{borderColor:'var(--accent)',color:'var(--accent)'}:{}},'📝 Worksheet'),
      h('button',{className:'btn-secondary'+(view==='working'?' active':''),'aria-pressed':view==='working',onClick:()=>setView('working'),style:view==='working'?{borderColor:'var(--accent)',color:'var(--accent)'}:{}},'🔍 Audit Trail'),
      h('button',{className:'btn-secondary',onClick:()=>copyText(view==='worksheet'?wsMd:workMd)},'📋 Copy'),
      h('button',{className:'btn-secondary',onClick:()=>exportAsMd(view==='worksheet'?wsMd:workMd,view==='worksheet'?'NCLEX-Practice-Questions.md':'NCLEX-Audit-Trail.md')},'⬇ .md'),
      h('button',{className:'btn-secondary',onClick:()=>exportAsTxt(view==='worksheet'?wsMd:workMd,view==='worksheet'?'NCLEX-Practice-Questions.txt':'NCLEX-Audit-Trail.txt')},'⬇ .txt'),
      typeof onExportRawJson==='function'&&h('button',{className:'btn-secondary',onClick:onExportRawJson},'⬇ .json'),
      h('button',{className:'btn-secondary',onClick:()=>exportAsPdf(view==='worksheet'?wsMd:workMd,view==='worksheet'?'NCLEX Practice Questions':'NCLEX Audit Trail',ws.count+' questions')},'🖨 PDF'),
      h('button',{className:'btn-secondary',disabled:syncState.busy,onClick:onSync},syncState.busy?'⟳ Syncing…':'☁ Sync to NCLEX Pro'),
      h('button',{className:'btn-secondary',onClick:onExportJson},'⬇ NCLEX Pro .json')
    ),
    typeof setDiagnosticsAtEnd==='function'&&view==='worksheet'&&h('div',{style:{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginTop:6,marginBottom:4,padding:'6px 10px',borderRadius:6,background:'var(--bg-input)',border:'1px solid var(--border)',fontSize:11.5,color:'var(--text-dim)'}},
      h('label',{style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',cursor:'pointer'}},
        h('input',{id:'nclex-diag-at-end',type:'checkbox',checked:diagnosticsAtEnd,onChange:e=>setDiagnosticsAtEnd(e.target.checked),style:{accentColor:'var(--accent)'}}),
        h('span',null,'Place all warnings, errors & review appendix together at end of worksheet export')
      )
    ),
    h(NclexProSyncBanner,{state:syncState}),
    h('div',{className:'output-container'},
      h('div',{className:'output-body'},
        view==='worksheet'
          ?h(React.Fragment,null,
            h('h2',{style:{fontFamily:'var(--font-ui)',fontSize:18,color:'var(--text-bright)',marginBottom:12}},'Questions'),
            h('pre',{style:preStyle},ws.questions.join('\n\n')),
            h('hr',{style:{margin:'28px 0',border:'none',borderTop:'1px solid var(--border)'}}),
            h('h2',{style:{fontFamily:'var(--font-ui)',fontSize:18,color:'var(--text-bright)',marginBottom:12}},'Answer Key'),
            h('pre',{style:preStyle},ws.answers.join('\n\n'))
          )
          :h(React.Fragment,null,
            h('div',{style:{fontSize:12,color:'var(--text-dim)',marginBottom:12,padding:10,background:'var(--bg-input)',borderRadius:6,border:'1px solid var(--border)'}},"The model's working: every concept it logged with its verbatim source anchor, and its grounding audit. Spot-check a few anchors against your PDF — if they're real quotes, the questions are grounded."),
            h('pre',{style:{...preStyle,lineHeight:1.6}},workMd)
          )
      )
    )
  );
}
function GenLedgerControl({idPrefix,primaryKind,ledger,scopeStats,topicStats=null,unrecordedPacketInfo=null,excludeOwn,setExcludeOwn,excludeOther,setExcludeOther,allowContextAnchors,setAllowContextAnchors,freshnessPreview,onReset,disabled,resetHint}){
  const h=React.createElement;
  const isCases=primaryKind==='cases';
  const own=isCases?(ledger&&ledger.cases):(ledger&&ledger.nclex);
  const other=isCases?(ledger&&ledger.nclex):(ledger&&ledger.cases);
  const ownCount=(own&&own.factIds&&own.factIds.length)||0;
  const ownTopicCount=(own&&own.topicIds&&own.topicIds.length)||0;
  const otherCount=(other&&other.factIds&&other.factIds.length)||0;
  const otherTopicCount=(other&&other.topicIds&&other.topicIds.length)||0;
  const ownMeta=isCases?(own&&own.caseCount?own.caseCount+' prior case'+(own.caseCount===1?'':'s'):''):(own&&own.questionCount?own.questionCount+' prior Q'+(own.questionCount===1?'':'s'):'');
  const otherLabel=isCases?'NCLEX Generator':'Case Studies';
  const ownLabel=isCases?'prior cases':'prior NCLEX runs';
  const hasAny=ownCount>0||ownTopicCount>0||otherCount>0||otherTopicCount>0;
  const hasTopicBar=Boolean(topicStats&&topicStats.totalTopics>0);
  const isPass2=Boolean(hasTopicBar&&topicStats.untouchedTopics===0&&scopeStats&&scopeStats.remaining>0);
  // v22.5 (#4) + v23.2 (#2): live status badge showing topic freshness, unused facts, background anchors, or Pass 2 sweep.
  let pill=null;
  if(freshnessPreview&&freshnessPreview.totalSelected>0){
    const {freshCount,anchorCount,reusedCount,isBatch,batchCount,batchFreshOnlyCount}=freshnessPreview;
    if(isBatch){
      const allFresh=batchCount===batchFreshOnlyCount;
      pill=h('div',{id:idPrefix+'-freshness-status',style:{marginTop:4,marginBottom:5,padding:'4px 8px',borderRadius:5,fontSize:11,fontWeight:600,background:allFresh?'var(--success-bg)':'var(--warning-bg)',border:'1px solid '+(allFresh?'var(--success-border)':'var(--warning-border)'),color:allFresh?'var(--accent-green)':'var(--accent-warm)'}},
        allFresh?('✓ Batch fact check: all '+batchCount+' queued case(s) use 100% unused facts (0 previously used)'):('↺ Batch fact check: '+batchFreshOnlyCount+'/'+batchCount+' queued case(s) are 100% unused · '+(batchCount-batchFreshOnlyCount)+' include background anchors or reused facts')
      );
    }else if(reusedCount>0){
      pill=h('div',{id:idPrefix+'-freshness-status',style:{marginTop:4,marginBottom:5,padding:'4px 8px',borderRadius:5,fontSize:11,fontWeight:600,background:'var(--warning-bg)',border:'1px solid var(--warning-border)',color:'var(--accent-warm)'}},
        '↺ Reusing previously used facts: '+reusedCount+' of '+freshnessPreview.totalSelected+' selected fact(s) were already used in prior runs ('+freshCount+' unused).'
      );
    }else if(anchorCount>0){
      pill=h('div',{id:idPrefix+'-freshness-status',style:{marginTop:4,marginBottom:5,padding:'4px 8px',borderRadius:5,fontSize:11,fontWeight:600,background:'var(--warning-bg)',border:'1px solid var(--warning-border)',color:'var(--accent-warm)'}},
        'ⓘ '+freshCount+' unused fact(s) + '+anchorCount+' previously used background context anchor(s) (Look/Analyze/Treat bucket had 0 unused facts — uncheck anchors below for strict 0 reuse).'
      );
    }else{
      pill=h('div',{id:idPrefix+'-freshness-status',style:{marginTop:4,marginBottom:5,padding:'4px 8px',borderRadius:5,fontSize:11,fontWeight:600,background:'var(--success-bg)',border:'1px solid var(--success-border)',color:'var(--accent-green)'}},
        '✓ Using 100% unused facts ('+freshCount+' fresh · 0 previously used)'+(isPass2?' · Pass 2 (all topics visited once; drawing remaining unused facts)':'')
      );
    }
  }
  return h('div',{style:{marginTop:9,padding:'8px 10px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',fontSize:11.5}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap',marginBottom:(hasAny||pill||hasTopicBar)?5:0}},
      h('span',{style:{fontWeight:600,color:'var(--text-bright)'}},'Non-overlap topic & fact tracking',
        scopeStats&&scopeStats.total>0&&h('span',{style:{fontWeight:400,color:scopeStats.remaining?'var(--text-dim)':'var(--accent-warm)',marginLeft:6}},'('+scopeStats.remaining+' of '+scopeStats.total+' facts unused'+(scopeStats.excluded?' · '+scopeStats.excluded+' excluded':'')+')')
      ),
      (ownCount>0||ownTopicCount>0)&&h('button',{type:'button',id:idPrefix+'-reset-history',className:'btn-secondary',disabled,style:{padding:'2px 8px',fontSize:11},onClick:onReset},'Reset '+(isCases?'Case':'NCLEX')+' history')
    ),
    hasTopicBar&&h('div',{id:idPrefix+'-topic-progress',style:{marginBottom:6}},
      h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'baseline',gap:8,fontSize:11,marginBottom:3}},
        h('span',{style:{color:'var(--text)'}},'Topics covered (current + past sessions): ',h('b',{style:{color:topicStats.pct>=100?'var(--accent-green)':'var(--accent)'}},topicStats.coveredTopics+' / '+topicStats.totalTopics),' (',topicStats.pct,'%)'),
        h('span',{style:{color:topicStats.untouchedTopics?'var(--text-dim)':'var(--accent-green)'}},topicStats.untouchedTopics?topicStats.untouchedTopics+' untouched remaining':'All topics visited once')
      ),
      h('div',{role:'progressbar','aria-label':(isCases?'Case Study':'NCLEX')+' topic progress across sessions','aria-valuemin':0,'aria-valuemax':topicStats.totalTopics,'aria-valuenow':topicStats.coveredTopics,style:{height:7,borderRadius:999,background:'var(--bg-deep)',border:'1px solid var(--border)',overflow:'hidden'}},
        h('div',{style:{height:'100%',width:Math.min(100,Math.max(0,topicStats.pct))+'%',background:topicStats.pct>=100?'var(--accent-green)':'var(--accent)',transition:'width .25s ease'}})
      )
    ),
    pill,
    unrecordedPacketInfo&&unrecordedPacketInfo.count>0&&h('div',{id:idPrefix+'-unrecorded-packet',style:{marginTop:4,marginBottom:5,padding:'5px 8px',borderRadius:5,fontSize:11,background:'var(--warning-bg)',border:'1px solid var(--warning-border)',color:'var(--accent-warm)',display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('span',null,'⚠ '+unrecordedPacketInfo.count+' case'+(unrecordedPacketInfo.count===1?'':'s')+' in your current packet failed validation and '+(unrecordedPacketInfo.count===1?'was':'were')+' not auto-saved to history.'),
      typeof unrecordedPacketInfo.onMarkUsed==='function'&&h('button',{type:'button',id:idPrefix+'-mark-packet-used',className:'btn-secondary',disabled,style:{padding:'2px 8px',fontSize:11},onClick:unrecordedPacketInfo.onMarkUsed},'Mark packet topics used')
    ),
    !hasAny
      ?h('div',{style:{color:'var(--text-dim)',marginTop:3,lineHeight:1.45}},'Tracks generated topics and cited facts for this Knowledge Base across runs and reloads so follow-up '+(isCases?'cases/waves':'worksheets/appends')+' pick untouched topics first without overlap.')
      :h('div',{style:{display:'flex',flexDirection:'column',gap:4}},
        h('label',{style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',cursor:'pointer'}},
          h('input',{id:idPrefix+'-exclude-prior',type:'checkbox',checked:excludeOwn,onChange:e=>setExcludeOwn(e.target.checked),style:{accentColor:'var(--accent)'}}),
          h('span',null,'Prioritize untouched topics & exclude facts from '+ownLabel+' (',h('b',null,ownTopicCount),' topic'+(ownTopicCount===1?'':'s')+' · ',h('b',null,ownCount),' fact'+(ownCount===1?'':'s')+(ownMeta?' · '+ownMeta:''),')')
        ),
        h('label',{style:{display:'flex',alignItems:'center',gap:6,color:(otherCount||otherTopicCount)?'var(--text)':'var(--text-dim)',cursor:'pointer'}},
          h('input',{id:idPrefix+'-exclude-other',type:'checkbox',checked:excludeOther,onChange:e=>setExcludeOther(e.target.checked),style:{accentColor:'var(--accent)'}}),
          h('span',null,'Also exclude topics & facts used in '+otherLabel+' (',h('b',null,otherTopicCount),' topic'+(otherTopicCount===1?'':'s')+' · ',h('b',null,otherCount),' fact'+(otherCount===1?'':'s'),') ',h('span',{className:'badge-opt'},'optional'))
        ),
        isCases&&(excludeOwn||(excludeOther&&(otherCount>0||otherTopicCount>0)))&&typeof setAllowContextAnchors==='function'&&h('label',{style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',cursor:'pointer'}},
          h('input',{id:idPrefix+'-allow-anchors',type:'checkbox',checked:allowContextAnchors!==false,onChange:e=>setAllowContextAnchors(e.target.checked),style:{accentColor:'var(--accent)'}}),
          h('span',null,'Allow ≤2 previously used background context anchors only if Look/Analyze/Treat has 0 unused facts ',h('span',{className:'badge-opt'},'uncheck = strict 0 reuse'))
        ),
        resetHint&&h('div',{style:{fontSize:11,color:'var(--text-dim)',marginTop:1}},resetHint)
      )
  );
}
function useGenLedger(kb){
  const [ledger,setLedger]=React.useState(()=>genLedgerLoad(kb));
  const lastKbRef=React.useRef(kb);
  React.useEffect(()=>{
    const kbKey=genLedgerKbKey(kb);
    // v24.0: skip redundant initial localStorage parse on mount; only reload when kb changes or a matching subscription/storage event arrives.
    if(lastKbRef.current!==kb){
      lastKbRef.current=kb;
      setLedger(genLedgerLoad(kb));
    }
    const unsub=genLedgerSubscribe((changedKey,rec)=>{
      if(changedKey&&kbKey&&changedKey!==kbKey)return;
      setLedger(rec&&typeof rec==='object'?rec:genLedgerLoad(kb));
    });
    const onSt=e=>{if(!e||e.key===GEN_LEDGER_STORAGE_KEY||e.key===null)setLedger(genLedgerLoad(kb));};
    window.addEventListener('storage',onSt);
    return()=>{unsub();window.removeEventListener('storage',onSt);};
  },[kb]);
  return[ledger,setLedger];
}
function CaseWaveControl({variant='mixed',caseWaveCount,setCaseWaveCount,wavePlan,activeCondition,isWaveBatch,freshSelectedCount,anchorSelectedCount}){
  const h=React.createElement;
  const waveOpts=[h('option',{key:'1',value:'1'},variant==='mixed'?'1 case (single mixed)':'1 case'),...[2,3,4,5,6,7,8].map(n=>h('option',{key:n,value:String(n)},n+' non-overlapping waves')),h('option',{key:'auto',value:'auto'},'Auto — slice all unused (max '+MAX_CASE_BATCH+')')];
  if(variant==='single'){
    return h('div',{style:{marginTop:8,padding:'7px 9px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('label',{htmlFor:'case-wave-count',style:{fontSize:11,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',margin:0}},'Cases (waves) from this condition:'),
      h('select',{id:'case-wave-count',value:caseWaveCount,onChange:e=>setCaseWaveCount(e.target.value),style:{width:'auto',padding:'3px 8px',fontSize:11.5}},waveOpts),
      h('span',{style:{fontSize:11,color:'var(--text-dim)'}},'~'+Math.max(1,wavePlan.maxUsefulWaves)+' wave(s) · '+wavePlan.unusedBefore+' unused of '+wavePlan.totalEligible+' facts')
    );
  }
  return h('div',{style:{marginTop:7}},
    h('div',{style:{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('label',{htmlFor:'case-wave-count',style:{fontSize:11,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',margin:0}},'Combined cases (waves):'),
      h('select',{id:'case-wave-count',value:caseWaveCount,onChange:e=>setCaseWaveCount(e.target.value),style:{width:'auto',padding:'3px 8px',fontSize:11.5}},waveOpts),
      wavePlan.maxUsefulWaves>1&&h('span',{style:{fontSize:11,color:'var(--text-dim)'}},'~'+wavePlan.maxUsefulWaves+' wave(s) supported by '+wavePlan.unusedBefore+' unused facts')
    ),
    h('div',{style:{fontSize:11.5,color:'var(--text-dim)',marginTop:5,lineHeight:1.45}},
      isWaveBatch
        ?h(React.Fragment,null,'Dynamic multi-wave queue across ',h('b',{style:{color:'var(--text)'}},activeCondition.name),': each wave slices unused facts after the prior wave commits its cited IDs (borrowing up to 2 background context anchors only if Look/Analyze/Treat empties out).')
        :h(React.Fragment,null,'Active scope: ',h('b',{style:{color:'var(--text)'}},activeCondition.name),' — round-robin packet across '+activeCondition.conditions.length+' entries ('+freshSelectedCount+' fresh'+(anchorSelectedCount?' + '+anchorSelectedCount+' context anchor':'')+' facts'+(wavePlan.unusedBefore>freshSelectedCount?' · '+(wavePlan.unusedBefore-freshSelectedCount)+' more unused for follow-up waves':'')+').')
    )
  );
}
function NgScopePicker({scopeCatalog,kbConditionFilter,validKbCondIds,setKbSelectedConditionIds,toggleKbConditionId}){
  const h=React.createElement;
  const fq=kbConditionFilter.trim().toLowerCase();
  const matchesFilter=c=>!fq||validKbCondIds.includes(c.id)||String(c.name||'').toLowerCase().includes(fq)||String(c.concept||'').toLowerCase().includes(fq)||(c.aliases||[]).some(a=>String(a||'').toLowerCase().includes(fq));
  const visGroups=scopeCatalog.groups.map(g=>({...g,items:g.items.filter(matchesFilter)})).filter(g=>g.items.length);
  const visIds=visGroups.flatMap(g=>g.items.map(c=>c.id));
  return h('div',{style:{marginTop:6,padding:8,borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',maxHeight:220,overflowY:'auto'}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:6,fontSize:11,color:'var(--text-dim)'}},
      h('span',null,'Check any combination of concepts, exemplars, or medications/labs:'),
      h('span',{style:{display:'flex',gap:6}},
        visIds.length>0&&h('button',{type:'button',className:'btn-secondary',style:{padding:'1px 7px',fontSize:11},onClick:()=>setKbSelectedConditionIds(p=>[...new Set([...p,...visIds])])},'Select visible'),
        validKbCondIds.length>0&&h('button',{type:'button',className:'btn-secondary',style:{padding:'1px 7px',fontSize:11},onClick:()=>setKbSelectedConditionIds([])},'Uncheck all')
      )
    ),
    visGroups.map(g=>h('div',{key:g.heading,style:{marginBottom:6}},
      h('div',{style:{fontSize:10.5,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',marginBottom:3}},g.heading),
      h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(190px,1fr))',gap:4}},
        g.items.map(c=>{
          const checked=validKbCondIds.includes(c.id);
          return h('label',{key:c.id,style:{display:'flex',alignItems:'center',gap:5,fontSize:11.5,color:checked?'var(--accent)':'var(--text)',cursor:'pointer'}},
            h('input',{type:'checkbox',checked,onChange:()=>toggleKbConditionId(c.id),style:{accentColor:'var(--accent)'}}),
            h('span',{style:{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},title:c.name},(c.entryRole==='concept'?'◆ ':(!c.entityKind&&c.concept)?'↳ ':'')+c.name+(c.entityKind?' · '+c.entityKind:'')+' ('+(c.facts||[]).length+')')
          );
        })
      )
    )),
    !visGroups.length&&h('div',{style:{fontSize:11.5,color:'var(--text-dim)'}},'No entries match "'+kbConditionFilter.trim()+'".')
  );
}
function NgCoveragePanel({coverage,showUncov,setShowUncov,FactTagComp}){
  const h=React.createElement;
  if(!coverage)return null;
  const hasUncov=coverage.uncovered&&coverage.uncovered.length>0;
  return h('div',{style:{marginTop:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(hasUncov?'var(--warning-border)':'var(--success-border)'),background:hasUncov?'var(--warning-bg)':'var(--success-bg)'}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('span',{style:{fontSize:12,fontWeight:600,color:hasUncov?'var(--accent-warm)':'var(--accent-green)'}},
        (hasUncov?'\u2691':'\u2713')+' Fact coverage: '+coverage.cited+'/'+coverage.allocated+' allocated fact(s) cited',
        coverage.priorExcluded>0&&h('span',{style:{color:'var(--text-dim)',fontWeight:400}},' \u00b7 '+coverage.priorExcluded+' prior excluded'),
        coverage.unallocated>0&&h('span',{style:{color:'var(--text-dim)',fontWeight:400}},' \u00b7 '+coverage.unallocated+' of '+coverage.poolSize+' pool fact(s) still unused')
      ),
      hasUncov&&h('button',{className:'btn-secondary',style:{padding:'3px 10px',fontSize:12},'aria-expanded':showUncov,onClick:()=>setShowUncov(s=>!s)},(showUncov?'Hide':'Show')+' '+coverage.uncovered.length)
    ),
    h('div',{style:{fontSize:12,color:'var(--text-dim)',marginTop:5}},'Fact IDs handed to the model, diffed in code against the IDs it actually cited. Unallocated and uncited facts remain available for follow-up New Worksheet or + Append runs without repeating tested facts.'),
    Array.isArray(coverage.conceptBreakdown)&&coverage.conceptBreakdown.length>0&&h('div',{style:{marginTop:8,padding:'7px 9px',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6}},
      h('div',{style:{fontSize:11,fontWeight:700,textTransform:'uppercase',letterSpacing:.6,color:'var(--text-dim)',marginBottom:5}},'Concept Blueprint Coverage'),
      h('div',{style:{display:'flex',gap:6,flexWrap:'wrap'}},
        coverage.conceptBreakdown.map(cb=>h('span',{key:cb.concept,style:{fontSize:11,fontFamily:'var(--font-mono)',padding:'2px 7px',borderRadius:6,background:'var(--bg-card)',border:'1px solid var(--border)',color:'var(--text)'}},
          h('b',null,cb.concept),' ('+cb.exemplarCount+' ex): '+cb.cited+'/'+cb.allocated+' cited · '+cb.allocated+'/'+cb.poolFacts+' alloc'+(cb.diffTotal>0?' · diff '+cb.diffCited+'/'+cb.diffTotal:'')
        ))
      )
    ),
    showUncov&&hasUncov&&h('div',{style:{marginTop:8,maxHeight:180,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}},
      coverage.uncovered.map(f=>h('div',{key:f.id,style:{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.5,marginBottom:4,color:'var(--text-dim)',display:'flex',gap:6,alignItems:'baseline',flexWrap:'wrap'}},
        h(FactTagComp,{factId:f.id}),
        h('span',null,f.condition+' \u00b7 T'+f.tier+' \u00b7 '+f.latteBucket+' \u2014 '+f.text)
      ))
    )
  );
}
function CaseValidationBanner({errCount,issues,coverage}){
  const h=React.createElement;
  const fr=coverage&&coverage.freshness;
  return h('div',{style:{marginTop:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(errCount?'var(--error-border)':issues.length?'var(--warning-border)':'var(--success-border)'),background:errCount?'var(--error-bg)':issues.length?'var(--warning-bg)':'var(--success-bg)'}},
    h('span',{style:{fontSize:12,fontWeight:600,color:errCount?'var(--accent-red)':issues.length?'var(--accent-warm)':'var(--accent-green)'}},
      (errCount?'⚠':issues.length?'⚑':'✓')+' Validation: '+errCount+' error(s), '+(issues.length-errCount)+' warning(s)',
      coverage&&h('span',{style:{color:'var(--text-dim)',fontWeight:400}},' · '+coverage.used+'/'+coverage.selected+' selected facts grounded'),
      fr&&h('span',{style:{marginLeft:6,fontWeight:600,color:(fr.reusedCount||fr.anchorCount)?'var(--accent-warm)':'var(--accent-green)'}},
        fr.reusedCount?('· ↺ '+fr.freshCount+' fresh + '+fr.reusedCount+' previously used ['+fr.reusedIds.slice(0,4).join(', ')+(fr.reusedIds.length>4?'…':'')+']')
          :fr.anchorCount?('· ⓘ '+fr.freshCount+' fresh + '+fr.anchorCount+' background anchor ['+fr.anchorIds.join(', ')+']')
          :('· ✓ 100% fresh facts ('+fr.freshCount+' unused, 0 reused)')
      )
    ),
    h('div',{style:{fontSize:12,color:'var(--text-dim)',marginTop:5}},'Structural checks, unknown-fact-ID checks, and stage-timing all run in code against the current Knowledge Base — not on the model\'s word.'),
    issues.length>0&&h('div',{style:{marginTop:8,maxHeight:170,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8}},
      issues.map((x,i)=>h('div',{key:i,style:{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6,color:x.sev==='error'?'var(--accent-red)':'var(--accent-warm)'}},(x.sev==='error'?'✕':'⚠')+' '+x.msg))
    ),
    coverage&&coverage.outOfPacket&&coverage.outOfPacket.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-red)',marginTop:7,lineHeight:1.5}},coverage.outOfPacket.length+' cited fact ID(s) were never supplied to this run: '+coverage.outOfPacket.slice(0,8).join(', ')+(coverage.outOfPacket.length>8?'…':'')),
    coverage&&coverage.uncovered.length>0&&h('div',{style:{fontSize:12,color:'var(--text-dim)',marginTop:7,lineHeight:1.5}},coverage.uncovered.length+' supplied fact(s) were not referenced by the case — that is expected; uncited facts stay available for follow-up waves.'),
    errCount>0&&h('div',{style:{fontSize:12,color:'var(--accent-red)',marginTop:8,lineHeight:1.5,paddingTop:8,borderTop:'1px solid var(--border)'}},'This case was ',h('b',null,'not'),' linked into the Fact Inspector. Export is still available, and the exported file is stamped with these errors.')
  );
}
function CaseExportLayoutBar({factCategoryPlacement,setFactCategoryPlacement,diagnosticsPlacement,setDiagnosticsPlacement}){
  const h=React.createElement;
  return h('div',{style:{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',marginTop:6,marginBottom:8,padding:'6px 10px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',fontSize:11.5}},
    h('label',{htmlFor:'case-fact-cat-pos',style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',margin:0}},
      h('span',{style:{color:'var(--text-dim)'}},'Answer Key fact categories:'),
      h('select',{id:'case-fact-cat-pos',value:factCategoryPlacement,onChange:e=>setFactCategoryPlacement(e.target.value),style:{width:'auto',padding:'2px 7px',fontSize:11.5}},
        h('option',{value:'auto'},'Auto (start if ≤6 topics, end if longer)'),
        h('option',{value:'start'},'Beginning of Answer Key'),
        h('option',{value:'end'},'End of Answer Key'),
        h('option',{value:'off'},'Off')
      )
    ),
    h('label',{htmlFor:'case-diag-pos',style:{display:'flex',alignItems:'center',gap:6,color:'var(--text)',margin:0}},
      h('span',{style:{color:'var(--text-dim)'}},'Warnings, errors & review appendix:'),
      h('select',{id:'case-diag-pos',value:diagnosticsPlacement,onChange:e=>setDiagnosticsPlacement(e.target.value),style:{width:'auto',padding:'2px 7px',fontSize:11.5}},
        h('option',{value:'end'},'Grouped together at end (default)'),
        h('option',{value:'top-of-key'},'Grouped at start of Answer Key'),
        h('option',{value:'inline'},'Per-case / top banner (classic)')
      )
    )
  );
}
function CaseUsedCategoriesCard({caseStudy,factIndex,FactTagComp}){
  const h=React.createElement;
  const info=React.useMemo(()=>typeof caseResolveUsedFactCategories==='function'?caseResolveUsedFactCategories(caseStudy,factIndex):{totalFacts:0,categories:[]},[caseStudy,factIndex]);
  if(!info.categories.length)return null;
  return h('div',{style:{background:'var(--bg-card-alt)',borderRadius:8,padding:'10px 14px',marginTop:10,border:'1px solid var(--border)'}},
    h('div',{style:{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:.8,color:'var(--text-dim)',marginBottom:6}},'Categories of Facts Used ('+info.totalFacts+' cited across '+info.categories.length+' '+(info.categories.length===1?'topic':'topics')+')'),
    info.categories.map(cat=>h('div',{key:cat.name,style:{fontSize:12.5,marginBottom:5,lineHeight:1.55,display:'flex',flexWrap:'wrap',gap:6,alignItems:'baseline'}},
      h('span',null,h('b',{style:{color:'var(--text-bright)'}},cat.name),cat.entityKind?' ['+cat.entityKind+']':(cat.concept&&cat.concept.toLowerCase()!==cat.name.toLowerCase()?' ('+cat.concept+')':''),' ('+cat.total+'):'),
      cat.buckets.map(b=>h('span',{key:b.bucket,style:{display:'inline-flex',flexWrap:'wrap',gap:4,alignItems:'baseline',marginRight:4}},
        h('span',{style:{fontFamily:'var(--font-mono)',fontSize:11,color:'var(--accent)'}},b.bucket+':'),
        b.factIds.map(fid=>FactTagComp?h(FactTagComp,{key:fid,factId:fid}):h('span',{key:fid,className:'fact-tag'},fid))
      ))
    ))
  );
}
function CaseRunAuditToggle({runAudit,setRunAudit}){
  const h=React.createElement;
  return h('div',{style:{marginTop:12,paddingTop:12,borderTop:'1px solid var(--border)'}},
    h('label',{style:{display:'flex',alignItems:'flex-start',gap:8,fontSize:12,cursor:'pointer'}},
      h('input',{type:'checkbox',checked:runAudit,onChange:()=>setRunAudit(v=>!v),style:{marginTop:2}}),
      h('span',null,
        h('b',null,'Run the item-quality audit'),' after generating',
        h('span',{style:{display:'block',fontSize:12,color:'var(--text-dim)',lineHeight:1.5,marginTop:3}},
          'A second review pass over each single-best-answer MCQ, checked against 11 stop criteria adapted from the NEIA scoring tool. Costs one extra API call per MCQ. Items that fail are rewritten once — except answer-accuracy failures, which are surfaced for you rather than auto-corrected.'
        )
      )
    )
  );
}
function CaseScopeMixerDropdown({caseCatalog,caseFilterText,setCaseFilterText,validCaseCondIds,singleCondition,toggleCaseCondId,setCaseExtraConditionIds}){
  const h=React.createElement;
  const fq=caseFilterText.trim().toLowerCase();
  const matchesFilter=c=>!fq||validCaseCondIds.includes(c.id)||String(c.name||'').toLowerCase().includes(fq)||String(c.concept||'').toLowerCase().includes(fq)||(c.aliases||[]).some(a=>String(a||'').toLowerCase().includes(fq));
  const visGroups=caseCatalog.groups.map(g=>({...g,items:g.items.filter(matchesFilter)})).filter(g=>g.items.length);
  const visIds=visGroups.flatMap(g=>g.items.map(c=>c.id));
  const visSubstantialIds=visGroups.flatMap(g=>g.items.filter(c=>(c.facts||[]).length>=8).map(c=>c.id));
  return h('div',{style:{marginTop:6,padding:8,borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',maxHeight:220,overflowY:'auto'}},
    h('div',{style:{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap',marginBottom:6}},
      h('input',{id:'case-mix-filter',type:'text','aria-label':'Filter conditions to mix',value:caseFilterText,onChange:e=>setCaseFilterText(e.target.value),placeholder:'Filter conditions, concepts, or meds…',style:{flex:'1 1 160px',padding:'4px 8px',fontSize:11.5}}),
      singleCondition&&!validCaseCondIds.includes(singleCondition.id)&&h('button',{type:'button',className:'btn-secondary',style:{padding:'2px 7px',fontSize:11},onClick:()=>toggleCaseCondId(singleCondition.id)},'+ Current'),
      visSubstantialIds.length>0&&h('button',{type:'button',className:'btn-secondary',title:'Check visible entries with at least 8 facts (skips thin stubs)',style:{padding:'2px 7px',fontSize:11},onClick:()=>setCaseExtraConditionIds(p=>[...new Set([...p,...visSubstantialIds])])},'Select ≥8 facts'),
      visIds.length>0&&h('button',{type:'button',className:'btn-secondary',style:{padding:'2px 7px',fontSize:11},onClick:()=>setCaseExtraConditionIds(p=>[...new Set([...p,...visIds])])},'Select visible'),
      validCaseCondIds.length>0&&h('button',{type:'button',className:'btn-secondary',style:{padding:'2px 7px',fontSize:11},onClick:()=>setCaseExtraConditionIds([])},'Uncheck all')
    ),
    visGroups.map(g=>h('div',{key:g.heading,style:{marginBottom:6}},
      h('div',{style:{fontSize:10.5,fontWeight:700,letterSpacing:.5,textTransform:'uppercase',color:'var(--text-dim)',marginBottom:3}},g.heading),
      h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(190px,1fr))',gap:4}},
        g.items.map(c=>{
          const checked=validCaseCondIds.includes(c.id);
          return h('label',{key:c.id,style:{display:'flex',alignItems:'center',gap:5,fontSize:11.5,color:checked?'var(--accent)':'var(--text)',cursor:'pointer'}},
            h('input',{type:'checkbox',checked,onChange:()=>toggleCaseCondId(c.id),style:{accentColor:'var(--accent)'}}),
            h('span',{style:{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},title:c.name},(c.entryRole==='concept'?'◆ ':(!c.entityKind&&c.concept)?'↳ ':'')+c.name+(c.entityKind?' · '+c.entityKind:'')+' ('+(c.facts||[]).length+')')
          );
        })
      )
    )),
    !visGroups.length&&h('div',{style:{fontSize:11.5,color:'var(--text-dim)'}},'No entries match "'+caseFilterText.trim()+'".')
  );
}
function CaseQuestionTypesGrid({types,toggleType,setTypes}){
  const h=React.createElement;
  const list=[['mcq','Multiple choice'],['sata','SATA'],['prioritization','Prioritization (1 best)'],['ordering','Ordered response'],['calculation','Calculation (when sourced)'],['education','Patient education (1 best)'],['bowtie','Bow-tie (NGN)'],['matrix','Matrix / grid (NGN)'],['cloze','Cloze drop-down (NGN)'],['trend','Trend (NGN)']];
  const applyPreset=mode=>{
    if(typeof setTypes!=='function')return;
    if(mode==='all')setTypes({mcq:true,sata:true,prioritization:true,ordering:true,calculation:true,education:true,bowtie:true,matrix:true,cloze:true,trend:true});
    else if(mode==='ngn-sata')setTypes({mcq:false,sata:true,prioritization:false,ordering:true,calculation:true,education:false,bowtie:true,matrix:true,cloze:true,trend:true});
    else if(mode==='classic')setTypes({mcq:true,sata:true,prioritization:true,ordering:true,calculation:true,education:true,bowtie:false,matrix:false,cloze:false,trend:false});
  };
  return h(React.Fragment,null,
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:6,flexWrap:'wrap',marginBottom:8}},
      h('div',{style:{fontSize:12,fontWeight:600,textTransform:'uppercase',letterSpacing:1,color:'var(--text-dim)'}},'Question types to include'),
      typeof setTypes==='function'&&h('div',{role:'group','aria-label':'Question type presets',style:{display:'inline-flex',gap:4,flexWrap:'wrap'}},
        h('button',{type:'button',id:'case-preset-all',className:'btn-secondary',style:{padding:'1px 7px',fontSize:10.5},onClick:()=>applyPreset('all')},'All types'),
        h('button',{type:'button',id:'case-preset-ngn-sata',className:'btn-secondary',title:'Disables Multiple choice and other 4-option single-answer formats; keeps SATA, Ordering, Calculation, and all 4 NGN formats',style:{padding:'1px 7px',fontSize:10.5},onClick:()=>applyPreset('ngn-sata')},'NGN + SATA only'),
        h('button',{type:'button',id:'case-preset-classic',className:'btn-secondary',style:{padding:'1px 7px',fontSize:10.5},onClick:()=>applyPreset('classic')},'Classic only')
      )
    ),
    h('div',{style:{display:'flex',flexWrap:'wrap',gap:8}},
      list.map(([k,lbl])=>h('label',{key:k,style:{display:'flex',alignItems:'center',gap:5,fontSize:12,color:types[k]?'var(--text)':'var(--text-dim)',cursor:'pointer',userSelect:'none'}},
        h('input',{type:'checkbox',checked:types[k],onChange:()=>toggleType(k),style:{accentColor:'var(--accent)'}}),lbl
      ))
    )
  );
}
function AnkiNoteDiagnostics({card,audit,current}){
  const h=React.createElement;
  const FT=typeof FactTag==='function'?FactTag:null;
  return h('details',{style:{fontSize:12,marginTop:6,color:audit.findings.length?'var(--accent-warm)':'var(--text-dim)'}},
    h('summary',null,audit.status,' · ',audit.checked,' revealed numeric token',audit.checked===1?'':'s',' checked · ',audit.hintChecked||0,' hint token(s) checked'),
    audit.findings.map((x,i)=>h('div',{key:i},x.msg)),
    h('div',null,'Source association (retained after edits): ',current?(card.factIds||[]).map(id=>FT?h(FT,{key:id,factId:id}):h('span',{key:id,className:'fact-tag'},id)):'earlier KB; links inactive',current&&!(card.factIds||[]).length&&'unavailable'),
    h('div',null,'Checks value/unit occurrence in revealed Text, Extra and visible hints; comparators, roles, and clinical meaning still need review.'),
    card.sourceLinksNeedReview&&h('div',null,'Text or Extra changed; review and confirm the source links.')
  );
}
function GizmoChunkAndAllPanels({outputMode,activeChunk,chunks,pages,copiedChunks,safeChunkIdx,setChunkIdx,handleCopyChunk,result,allText,handleCopyAll}){
  const h=React.createElement;
  return h(React.Fragment,null,
    h('div',{style:{display:outputMode==='chunks'?'block':'none'}},
      activeChunk&&h(Panel,{
        title:'Chunk '+activeChunk.chunkNumber+' of '+chunks.length+' · Pages '+activeChunk.startPage+'–'+activeChunk.endPage+' of '+pages.length,
        className:'flat',
        actions:h(React.Fragment,null,
          copiedChunks.has(activeChunk.chunkIndex)&&h('span',{className:'chip ok',style:{minHeight:26,padding:'2px 8px'}},'✓ Copied'),
          h('button',{type:'button',className:'btn-secondary',disabled:safeChunkIdx<=0,onClick:()=>setChunkIdx(i=>Math.max(0,i-1))},'← Previous'),
          h('button',{type:'button',className:'btn-secondary',disabled:safeChunkIdx>=chunks.length-1,onClick:()=>setChunkIdx(i=>Math.min(chunks.length-1,i+1))},'Next →'),
          h('button',{type:'button',className:'btn-primary',onClick:()=>handleCopyChunk(false)},'📋 Copy chunk ',activeChunk.chunkNumber),
          safeChunkIdx<chunks.length-1&&h('button',{type:'button',className:'btn-secondary',onClick:()=>handleCopyChunk(true)},'Copy & Next →')
        )
      },
        h('div',{style:{display:'flex',flexWrap:'wrap',gap:6,alignItems:'center',marginBottom:10}},
          h('span',{style:{fontSize:12,color:'var(--text-dim)',marginRight:4}},'Cards ',activeChunk.startCard,'–',activeChunk.endCard,' (',activeChunk.cardCount,' card',activeChunk.cardCount===1?'':'s',' · ',activeChunk.charCount.toLocaleString(),' chars)'),
          chunks.length>1&&h('div',{role:'group','aria-label':'Chunk slides',style:{display:'flex',flexWrap:'wrap',gap:4,marginLeft:'auto'}},
            chunks.map(ch=>{
              const active=ch.chunkIndex===safeChunkIdx,done=copiedChunks.has(ch.chunkIndex);
              return h('button',{key:ch.chunkIndex,type:'button','aria-pressed':active,'aria-label':'Chunk '+ch.chunkNumber+' (pages '+ch.startPage+' to '+ch.endPage+')',className:'btn-secondary',style:{padding:'2px 8px',fontSize:11,borderColor:active?'var(--accent)':done?'var(--ok-line)':undefined,background:active?'var(--blue-tint)':done?'var(--ok-tint)':undefined,color:active?'var(--blue-deep)':done?'var(--ok)':undefined},onClick:()=>setChunkIdx(ch.chunkIndex)},(done?'✓ ':'')+'#'+ch.chunkNumber+' (p.'+ch.startPage+'–'+ch.endPage+')');
            })
          )
        ),
        h('textarea',{'aria-label':'Converted Gizmo chunk plain text',readOnly:true,rows:12,value:activeChunk.text,onFocus:e=>e.target.select(),style:{fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.5,whiteSpace:'pre'}})
      )
    ),
    h('div',{style:{display:outputMode==='all'?'block':'none'}},
      h(Panel,{
        title:'All converted cards · Pages 1–'+pages.length+' ('+result.cards.length+' cards)',
        className:'flat',
        actions:h('button',{type:'button',className:'btn-primary',onClick:handleCopyAll},'📋 Copy all (',result.cards.length,' cards)')
      },
        h('div',{style:{fontSize:12,color:'var(--text-dim)',marginBottom:8}},allText.length.toLocaleString(),' characters · 1 card per line, tab-separated. If Gizmo truncates large pastes, switch to ',h('b',null,'Chunk slideshow'),'.'),
        h('textarea',{'aria-label':'All converted Gizmo plain text',readOnly:true,rows:14,value:allText,onFocus:e=>e.target.select(),style:{fontFamily:'var(--font-mono)',fontSize:12,lineHeight:1.5,whiteSpace:'pre'}})
      )
    )
  );
}
function GizmoPreviewDisclose({activePreviewCards}){
  const h=React.createElement;
  return h(Disclose,{summary:'Preview highlighted [blanks] & backs',note:'showing '+Math.min(activePreviewCards.length,GIZMO_PREVIEW_LIMIT)+' of '+activePreviewCards.length},
    activePreviewCards.slice(0,GIZMO_PREVIEW_LIMIT).map(c=>h('div',{key:c.index,style:{border:'1px solid var(--border)',borderRadius:8,padding:'10px 12px',marginBottom:8,background:'var(--bg-card)'}},
      h('div',{style:{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--text-dim)',marginBottom:4}},'Card #',c.index,' · ',c.blankCount,' blank',c.blankCount===1?'':'s'),
      h('div',{style:{fontSize:13,lineHeight:1.55,color:'var(--text-bright)'}},
        gizmoRenderHighlightedFront(c.front).map((seg,si)=>seg.blank
          ?h('mark',{key:si,style:{background:'var(--ok-tint)',color:'var(--ok)',border:'1px solid var(--ok-line)',borderRadius:4,padding:'0 4px',fontWeight:600}},seg.text)
          :h(React.Fragment,{key:si},seg.text))
      ),
      h('div',{style:{borderTop:'1px dashed var(--border)',margin:'8px 0'}}),
      h('div',{style:{fontSize:12,lineHeight:1.5,color:c.back?'var(--text)':'var(--text-dim)',fontStyle:c.back?'normal':'italic'}},c.back||'(empty Back — source Extra was blank)')
    )),
    activePreviewCards.length>GIZMO_PREVIEW_LIMIT&&h('div',{className:'hint'},'Showing first ',GIZMO_PREVIEW_LIMIT,' of ',activePreviewCards.length,' cards in this view. Copy includes every card in the selected mode.')
  );
}
function KbPointAuditBanner({pointAudit}){
  if(!pointAudit)return null;
  const h=React.createElement;
  const warn=Boolean(pointAudit.uncoveredPoints.length||pointAudit.flaggedFacts.length||pointAudit.bleedSuspectPoints.length);
  return h('div',{style:{marginBottom:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(warn?'var(--warning-border)':'var(--success-border)'),background:warn?'var(--warning-bg)':'var(--success-bg)'}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('span',{style:{fontSize:12,fontWeight:600,color:warn?'var(--accent-warm)':'var(--accent-green)'}},
        (warn?'⚑':'✓')+' Step 6 · Point-to-Fact Audit — '+pointAudit.numberedPoints.length+' atomic Point(s) · '+pointAudit.uncoveredPoints.length+' uncovered (0 facts) · '+pointAudit.flaggedFacts.length+' unmapped/invalid ([NONE]) · max '+pointAudit.maxCount+' fact(s)/Point (median '+pointAudit.medianCount+', 2× cutoff '+pointAudit.bleedCutoff+', '+pointAudit.bleedSuspectPoints.length+' bleed suspect'+(pointAudit.bleedSuspectPoints.length===1?'':'s')+')'
      )
    ),
    pointAudit.uncoveredPoints.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}},
      h('b',null,'1. Uncovered Points (Fact Count = 0):'),' ',pointAudit.uncoveredPoints.map(p=>`${p.id} (${p.text})`).join(' · '),' — PDF page range may be cut too tight or slide concept is missing from textbook.'
    ),
    pointAudit.flaggedFacts.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}},
      h('b',null,'2. Unmapped / Invalid Facts ('+pointAudit.flaggedFacts.length+'):'),' ',pointAudit.flaggedFacts.slice(0,6).map(f=>`${f.id||'fact'} [${f.flagReason}] (${f.conditionName||''}: "${String(f.text||f.fact||'').slice(0,80)}${String(f.text||f.fact||'').length>80?'…':''}")`).join(' · '),pointAudit.flaggedFacts.length>6?` · +${pointAudit.flaggedFacts.length-6} more`:'',' — honest textbook bleed to delete or a missing Point to add.'
    ),
    pointAudit.bleedSuspectPoints.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}},
      h('b',null,'3. Bleed Suspects (> 2× Median = >'+pointAudit.bleedCutoff+' facts):'),' ',pointAudit.bleedSuspectPoints.map(p=>`${p.id}: ${p.factCount} facts (${p.text})`).join(' · '),' — spot-check these high-count Points for textbook bleed hiding under a valid tag.'
    ),
    h('details',{style:{marginTop:7}},
      h('summary',{style:{fontSize:12,color:'var(--text-dim)',cursor:'pointer'}},'Point-to-Fact Audit Table ('+pointAudit.numberedPoints.length+' Points)'),
      h('div',{style:{maxHeight:200,overflowY:'auto',background:'var(--bg-deep)',border:'1px solid var(--border)',borderRadius:6,padding:8,marginTop:6}},
        pointAudit.numberedPoints.map(p=>{
          const cnt=pointAudit.countsByPoint[p.id]||0;
          const status=cnt===0?'UNCOVERED (0 facts)':cnt>pointAudit.bleedCutoff?`BLEED SUSPECT (>2× median = ${pointAudit.bleedCutoff})`:'OK';
          const col=cnt===0?'var(--accent-red)':cnt>pointAudit.bleedCutoff?'var(--accent-warm)':'var(--text-dim)';
          return h('div',{key:p.id,style:{fontSize:12,fontFamily:'var(--font-mono)',lineHeight:1.6,color:col}},p.id+' · '+cnt+' fact'+(cnt===1?'':'s')+' ['+status+'] — '+p.text);
        })
      )
    )
  );
}
function KbTrapAuditBanner({trapAudit}){
  if(!trapAudit)return null;
  const h=React.createElement;
  const warn=Boolean(trapAudit.gapCount);
  return h('div',{style:{marginBottom:12,padding:'11px 13px',borderRadius:8,border:'1px solid '+(warn?'var(--warning-border)':'var(--success-border)'),background:warn?'var(--warning-bg)':'var(--success-bg)'}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}},
      h('span',{style:{fontSize:12,fontWeight:600,color:warn?'var(--accent-warm)':'var(--accent-green)'}},
        (warn?'⚑':'✓')+' Exam Trap Readiness (HESI / ATI / NGN) — '+trapAudit.coveredConditionCount+' of '+trapAudit.conditionCount+' condition(s) with trap facts · '+trapAudit.trapFactCount+' trap-tagged fact(s)'
      )
    ),
    h('div',{style:{fontSize:12,color:'var(--text-dim)',marginTop:4,lineHeight:1.45}},'Advisory only: missing trap slots reflect what the source stated (',h('code',null,'[not stated in source]'),') rather than extraction errors.'),
    trapAudit.unpairedConditions.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:6,lineHeight:1.5}},h('b',null,'No Twin Tie-Breaker ('+trapAudit.unpairedConditions.length+'):'),' ',trapAudit.unpairedConditions.join(' · ')),
    trapAudit.missingSlopeConditions.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:5,lineHeight:1.5}},h('b',null,'No Slope Red Flag ('+trapAudit.missingSlopeConditions.length+'):'),' ',trapAudit.missingSlopeConditions.join(' · ')),
    trapAudit.missingHoldMonitorConditions.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:5,lineHeight:1.5}},h('b',null,'No Hold & Monitor ('+trapAudit.missingHoldMonitorConditions.length+'):'),' ',trapAudit.missingHoldMonitorConditions.join(' · ')),
    trapAudit.missingNeverClickConditions.length>0&&h('div',{style:{fontSize:12,color:'var(--accent-warm)',marginTop:5,lineHeight:1.5}},h('b',null,'No Never-Click Trap ('+trapAudit.missingNeverClickConditions.length+'):'),' ',trapAudit.missingNeverClickConditions.join(' · '))
  );
}
/* ── END NCLEX PRO & TOOL UI COMPONENTS ── */
