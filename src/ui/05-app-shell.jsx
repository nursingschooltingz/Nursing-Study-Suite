function ConfigSidebar({onClose,activeTool}){
  const cfg=useConfig();
  const [showProfiles,setShowProfiles]=useState(false);
  // v24.0: draft-buffer Gemini API key with 250ms debounce + onBlur flush so typing never re-renders all mounted tabs on every keystroke.
  const [apiKeyDraft,setApiKeyDraft]=useState(cfg.apiKey||'');
  const apiKeyTimerRef=useRef(null);
  useEffect(()=>{if(apiKeyTimerRef.current){clearTimeout(apiKeyTimerRef.current);apiKeyTimerRef.current=null;}setApiKeyDraft(cfg.apiKey||'');},[cfg.apiKey]);
  useEffect(()=>()=>{if(apiKeyTimerRef.current)clearTimeout(apiKeyTimerRef.current);},[]);
  const flushApiKey=val=>{if(apiKeyTimerRef.current){clearTimeout(apiKeyTimerRef.current);apiKeyTimerRef.current=null;}const clean=String(val||'').trim();if(clean!==cfg.apiKey)cfg.setApiKey(clean);};
  const onApiKeyChange=val=>{setApiKeyDraft(val);if(apiKeyTimerRef.current)clearTimeout(apiKeyTimerRef.current);apiKeyTimerRef.current=setTimeout(()=>{apiKeyTimerRef.current=null;const clean=String(val||'').trim();if(clean!==cfg.apiKey)cfg.setApiKey(clean);},250);};
  // v18.0 (review L5): a typed model ID was saved raw (spaces included) and checked only on reload, which silently
  // reverted it to the default. It is now trimmed and checked against MODEL_ID_RE as typed: a valid ID is used and
  // saved at once; an invalid one stays in the field, marked invalid, and the last valid ID keeps running.
  const [modelDraft,setModelDraft]=useState({});
  const commitModelId=(slot,raw,set)=>{const id=String(raw).trim(),ok=MODEL_ID_RE.test(id);setModelDraft(d=>({...d,[slot]:raw,[slot+'Bad']:!ok}));if(ok)set(id);};
  // v21.10 (Phase 4): clear stale valid modelDraft values when cross-tab storage updates cfg.hydrogenModel or cfg.neonModel while keeping any in-progress invalid draft visible.
  const prevModelsRef=useRef({h:cfg.hydrogenModel,n:cfg.neonModel});
  useEffect(()=>{
    const prev=prevModelsRef.current;
    if(prev.h!==cfg.hydrogenModel||prev.n!==cfg.neonModel){
      setModelDraft(d=>{
        const next={...d};
        if(prev.h!==cfg.hydrogenModel&&!next.hydrogenBad)delete next.hydrogen;
        if(prev.n!==cfg.neonModel&&!next.neonBad)delete next.neon;
        return next;
      });
      prevModelsRef.current={h:cfg.hydrogenModel,n:cfg.neonModel};
    }
  },[cfg.hydrogenModel,cfg.neonModel]);
  // v17.3: this effect depended on onClose, and App recreated closeSettings on every render, so
  // any App state change while the drawer was open (typing a model name, a save-status change
  // during a build, a profile pill) re-ran it and stole focus into the API key field. The latest
  // close callback is read through a ref; entry focus and the Escape listener are mount-only.
  const onCloseRef=useRef(onClose);
  useEffect(()=>{onCloseRef.current=onClose;},[onClose]);
  useEffect(()=>{
    // v21.10 (Phase 4): ignore Escape while a modal dialog (e.g. FactInspectorDrawer) is open above the settings drawer.
    const onKey=e=>{if(typeof document.querySelector==='function'&&document.querySelector('[role="dialog"][aria-modal="true"]'))return;if(e.key==='Escape'){e.preventDefault();onCloseRef.current();}};
    document.addEventListener('keydown',onKey);
    document.getElementById('suite-api-key')?.focus();
    return()=>document.removeEventListener('keydown',onKey);
  },[]);
  return(
    <aside className="drawer config-drawer" id="suite-settings" aria-label="Study settings">
      {/* v21.9: Course Analyzer brings the study suite to nine tools. */}
      <div className="drawer-head"><div><h2>Study settings</h2><p>Shared across all nine tools</p></div><button type="button" className="drawer-close settings-close" aria-label="Close study settings" onClick={onClose}>×</button></div>
      <div className="drawer-body sb-body">
      <div className="sb-section">
        <label className="sb-label" htmlFor="suite-api-key">Gemini API key</label>
        <div className="sb-field">
          {/* v20.2: password-manager ignore attributes and explicit Clear button prevent auto-save prompts and let shared workstations clear sessionStorage. */}
          <div style={{display:'flex',gap:6,alignItems:'center'}}>
            <input id="suite-api-key" aria-describedby="suite-api-help" autoComplete="off" type="password" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={apiKeyDraft} onChange={e=>onApiKeyChange(e.target.value)} onBlur={e=>flushApiKey(e.target.value)} placeholder="AIza..." spellCheck="false" style={{flex:1}}/>
            {(apiKeyDraft||cfg.apiKey)&&<button type="button" className="btn-secondary" aria-label="Clear Gemini API key" style={{padding:'4px 10px',fontSize:12,flexShrink:0}} onClick={()=>cfg.setApiKey('')}>Clear</button>}
          </div>
          <div className="sb-hint" id="suite-api-help">Kept for this browser session. Sent only to Google’s API when you run a tool (with per-request prompt logging disabled via store: false; free-tier keys remain subject to Google AI Studio terms).</div>
        </div>
      </div>
      {typeof NclexProSettingsField==='function'&&<NclexProSettingsField cfg={cfg}/>}
      <div className="sb-section">
        <div className="sb-label">Model Settings</div>
        <div className="toggle-row">
          <span>{cfg.autoProfile?'\u2699\uFE0F Auto profile':'\u270B Manual'}</span>
          <div role="switch" tabIndex={0} aria-checked={cfg.autoProfile} aria-label="Auto profile — per-tool model and thinking level" className={`toggle-switch ${cfg.autoProfile?'on':''}`} onClick={()=>cfg.setAutoProfile(v=>!v)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();cfg.setAutoProfile(v=>!v);}}}/>
        </div>
        {cfg.autoProfile?(
          <div style={{marginTop:6}}>
            <div className="sb-hint" style={{marginBottom:6}}>Each tool uses its own model and thinking level. The manual toggle is paused.</div>
            {/* v18.0 (review L4): NCLEX to Anki has no profile row, so this badge showed the Hydrogen · low fallback. That tab always
                runs the Hydrogen model, reads images at the level chosen in the tab and answers at high.
                v19.0: Priority runs both Stage-1 harvest (priorityHarvest) and Stage-2 synthesis (priority); display both in the badge. */}
            {(()=>{const r=activeTool==='nclex2anki'?{model:cfg.hydrogenModel,level:'level set in tab',family:'hydrogen'}:cfg.forTool(activeTool);const h=activeTool==='priority'?cfg.forTool('priorityHarvest'):null;return(
              <div className="model-badge"><div className={`model-dot ${r.family==='neon'?'neon':''}`}/><span style={{flex:1}}>{h?`${h.model} (${h.level}) → ${r.model}`:r.model}</span><span style={{fontSize:12,color:'var(--text-dim)'}}>{r.level}</span></div>
            );})()}
            <div style={{fontSize:12,color:'var(--text-dim)',marginTop:3,marginBottom:7}}>↑ what the open tab will use</div>
            <button className="btn-secondary" aria-expanded={showProfiles} aria-controls="suite-profiles" style={{width:'100%'}} onClick={()=>setShowProfiles(s=>!s)}>{showProfiles?'Hide':'Customize'} per-tool profiles</button>
            {showProfiles&&<div id="suite-profiles" style={{marginTop:8,paddingTop:8,borderTop:'1px solid var(--border)'}}>
              {PROFILE_ROWS.map(row=>{const p=cfg.profiles[row.id]||TOOL_PROFILE_DEFAULTS[row.id];const isArg=m=>{const id=m==='neon'?cfg.neonModel:cfg.hydrogenModel;return (typeof geminiIsArgon==='function'?geminiIsArgon(id):/argon/i.test(String(id||'')))||(typeof geminiIsCarbon==='function'?geminiIsCarbon(id):/carbon/i.test(String(id||'')));};return(
                <div key={row.id} style={{marginBottom:8}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:3,gap:6}}>
                    <span style={{fontSize:12,color:'var(--text-dim)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{row.label}</span>
                    <button className="btn-secondary" aria-label={row.label+': use '+(p.m==='neon'?'Hydrogen':'Neon')} onClick={()=>{const nm=p.m==='neon'?'hydrogen':'neon';cfg.setProfile(row.id,{m:nm,...(isArg(nm)&&p.lv==='xhigh'?{lv:'high'}:{})});}} style={{flexShrink:0,background:p.m==='neon'?'var(--orange-soft)':'var(--bg-input)',color:p.m==='neon'?'var(--accent2)':'var(--text)'}}>{p.m==='neon'?'Neon':'Hydrogen'}</button>
                  </div>
                  <div className="level-pills">
                    {['low','medium','high','xhigh'].map(lv=>{const dis=isArg(p.m)&&lv==='xhigh';return <button key={lv} type="button" disabled={dis} title={dis?'xhigh is supported on Hydrogen and Neon; Argon and Carbon support low, medium, and high':undefined} aria-pressed={p.lv===lv} aria-label={row.label+': '+lv+' thinking'} className={`level-pill ${p.lv===lv?'on':''}`} onClick={()=>!dis&&cfg.setProfile(row.id,{lv})}>{lv}</button>;})}
                  </div>
                </div>
              );})}
              <button className="btn-secondary" style={{width:'100%',padding:'4px 8px',fontSize:12,marginTop:2}} onClick={cfg.resetProfiles}>Reset to recommended</button>
            </div>}
            <div className="sb-hint" style={{marginTop:8,lineHeight:1.5}}>⚠ These are reasoned starting points, not measured results. Knowledge · extract is exactly the setting your A/B is meant to decide — <strong style={{color:'var(--text)'}}>turn Auto off to run that test</strong>, then set the winner here.</div>
          </div>
        ):(
          <div style={{marginTop:6}}>
            <div className="toggle-row" style={{marginBottom:6}}>
              <span>{cfg.thinkingMode?'\uD83E\uDDE0 Neon':'⚡ Hydrogen'}</span>
              <div role="switch" tabIndex={0} aria-checked={cfg.thinkingMode} aria-label="Use Neon model instead of Hydrogen" className={`toggle-switch ${cfg.thinkingMode?'on':''}`} onClick={()=>cfg.setThinkingMode(t=>!t)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();cfg.setThinkingMode(t=>!t);}}}/>
            </div>
            <label style={{fontSize:12,color:'var(--text-dim)',display:'block',marginBottom:4,fontWeight:500}}>Thinking Level · {cfg.thinkingMode?'Neon':'Hydrogen'}</label>
            <div className="level-pills">
              {['low','medium','high','xhigh'].map(lv=>{const activeId=cfg.thinkingMode?cfg.neonModel:cfg.hydrogenModel;const dis=((typeof geminiIsArgon==='function'?geminiIsArgon(activeId):/argon/i.test(String(activeId||'')))||(typeof geminiIsCarbon==='function'?geminiIsCarbon(activeId):/carbon/i.test(String(activeId||''))))&&lv==='xhigh';return(
                <button key={lv} type="button" disabled={dis} title={dis?'xhigh is supported on Hydrogen and Neon; Argon and Carbon support low, medium, and high':undefined} aria-pressed={cfg.thinkingLevel===lv} aria-label={lv+' thinking level'} className={`level-pill ${cfg.thinkingLevel===lv?'on':''}`} onClick={()=>!dis&&cfg.setThinkingLevel(lv)}>{lv}</button>
              );})}
            </div>
            <div className="sb-hint" style={{marginTop:5}}>Set per model — Hydrogen and Neon remember their levels independently (both support low, medium, high, and xhigh). Every tool uses the active one, except NCLEX to Anki, which always uses the Hydrogen model.</div>
            <div className="model-badge"><div className={`model-dot ${cfg.thinkingMode?'neon':''}`}/><span style={{flex:1}}>{cfg.activeModel}</span><span style={{fontSize:12,color:'var(--text-dim)'}}>{cfg.thinkingLevel}</span></div>
          </div>
        )}
        <div style={{marginTop:10}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',marginBottom:4}}><span className="sb-label" style={{marginBottom:0}}>Model IDs</span>{(cfg.hydrogenModel!=='gemini-4-hydrogen'||cfg.neonModel!=='gemini-4-neon')&&<button type="button" className="btn-ghost" style={{fontSize:11,padding:'2px 6px',minHeight:0}} onClick={()=>{setModelDraft({});cfg.setHydrogenModel('gemini-4-hydrogen');cfg.setNeonModel('gemini-4-neon');}}>Reset defaults</button>}</div>
          <div className="sb-field"><label htmlFor="suite-hydrogen-model">Hydrogen model</label><input id="suite-hydrogen-model" type="text" value={modelDraft.hydrogen??cfg.hydrogenModel} aria-invalid={modelDraft.hydrogenBad===true} aria-describedby={modelDraft.hydrogenBad?'suite-hydrogen-model-error':undefined} onChange={e=>commitModelId('hydrogen',e.target.value,cfg.setHydrogenModel)} spellCheck="false"/>{modelDraft.hydrogenBad&&<div className="sb-hint" id="suite-hydrogen-model-error" style={{color:'var(--accent-warm)'}}>Not a valid model ID (letters, digits, dot, dash, underscore). Still using {cfg.hydrogenModel}.</div>}</div>
          <div className="sb-field"><label htmlFor="suite-neon-model">Neon model</label><input id="suite-neon-model" type="text" value={modelDraft.neon??cfg.neonModel} aria-invalid={modelDraft.neonBad===true} aria-describedby={modelDraft.neonBad?'suite-neon-model-error':undefined} onChange={e=>commitModelId('neon',e.target.value,cfg.setNeonModel)} spellCheck="false"/>{modelDraft.neonBad&&<div className="sb-hint" id="suite-neon-model-error" style={{color:'var(--accent-warm)'}}>Not a valid model ID (letters, digits, dot, dash, underscore). Still using {cfg.neonModel}.</div>}</div>
        </div>
      </div>
      <div className="sb-section">
        <div className="sb-label">Pipeline Info</div>
        <div className="sb-hint">
          {cfg.autoProfile
            ?<>Auto profile is <strong style={{color:'var(--accent)'}}>on</strong> — each tool resolves its own model and level from the table above.</>
            :<>All tools run on the <strong style={{color:'var(--text)'}}>active model</strong> <span style={{color:cfg.thinkingMode?'var(--accent-warm)':'var(--accent)'}}>{cfg.activeModel} · {cfg.thinkingLevel}</span></>}
          <br/><br/>
          Priority runs two passes with their own profile rows: Stage-1 harvest (fast inventory sweep) and Stage-2 synthesis (rule cascade). In manual mode both follow the active model toggle.
        </div>
      </div>
      </div>
    </aside>
  );
}

/* ═══════════════════════════════════════════════════════
   APP SHELL
   ═══════════════════════════════════════════════════════ */
// Per-tool crash isolation (v15/v21.9). All nine tools stay mounted once visited to preserve state across
// tab switches; before this, any one tool's render error surfaced at the ROOT boundary
// and replaced the entire app — exactly what the v14 showUncov ReferenceError did.
class ToolBoundary extends React.Component{
  constructor(props){super(props);this.state={error:null};}
  static getDerivedStateFromError(error){return{error};}
  componentDidCatch(error,info){console.error('LATTE tool crash ('+this.props.name+')',error,info);}
  render(){
    if(!this.state.error)return this.props.children;
    return <div className="tool-panel"><div className="error-banner"><span>⚠</span><div>
      <strong>{this.props.name} hit a render error:</strong> {redactApiSecrets(this.state.error?.message||String(this.state.error))}
      <div style={{marginTop:6,fontSize:12,color:'var(--text-dim)',lineHeight:1.5}}>The other tabs are unaffected — export anything you need from them. The console has the full stack trace.</div>
      <div style={{marginTop:8}}><button className="btn-secondary" onClick={()=>this.setState({error:null})}>Retry this tab</button></div>
    </div></div></div>;
  }
}

class BootErrorBoundary extends React.Component{
  constructor(props){super(props);this.state={error:null};}
  static getDerivedStateFromError(error){return{error};}
  componentDidCatch(error,info){console.error('LATTE render error',error,info);}
  render(){if(!this.state.error)return this.props.children;return <div role="alert" style={{maxWidth:720,margin:'60px auto',padding:24,color:'var(--accent-red)',background:'var(--bg-surface)',border:'1px solid var(--danger-border)',borderRadius:12,fontFamily:'system-ui,sans-serif'}}><h2 style={{margin:'0 0 10px'}}>P-LATE Study Suite encountered an error</h2><p style={{lineHeight:1.55}}>{redactApiSecrets(this.state.error?.message||String(this.state.error))}</p><p style={{color:'var(--text-dim)',lineHeight:1.55}}>Reload the page after exporting any available data. Open the browser console for the technical stack trace.</p></div>;}
}

// v17.3/v21.9: all nine tools take no props, so React.memo lets an App re-render (tab switch, header chip,
// drawer toggle) skip them; changes to the contexts they consume still reach them.
const TOOL_COMPONENTS={courseAnalyzer:React.memo(CourseAnalyzer),knowledge:React.memo(KnowledgeBaseBuilder),priority:React.memo(PriorityAnalyzer),anki:React.memo(AnkiGenerator),nclex:React.memo(NCLEXExtractor),nclexgen:React.memo(NCLEXGenerator),cases:React.memo(CaseStudyGenerator),nclex2anki:React.memo(NCLEXToAnki),gizmo:React.memo(GizmoImporter)}; // v15/v21.9: hoisted — was rebuilt on every App render
const NoopTool=()=>null; // v20.2: unvisited tabs render NoopTool on boot and stay mounted once visited

function App(){
  const [apiKey,setApiKey]=useState(()=>{try{return sessionStorage.getItem('suite_key')||'';}catch{return'';}});
  const [nclexProPass,setNclexProPass]=useState(()=>{try{return sessionStorage.getItem('suite_nclex_pass')||'';}catch{return'';}});
  // v22.6: user-configured NCLEX Pro Vault origin persisted in localStorage (suite_nclex_url), replacing hardcoded personal workers.dev URL.
  const [nclexProUrl,setNclexProUrlState]=useState(()=>typeof nclexProLoadUrl==='function'?nclexProLoadUrl():'');
  const setNclexProUrl=useCallback(raw=>{const saved=typeof nclexProSaveUrl==='function'?nclexProSaveUrl(raw):'';setNclexProUrlState(saved);if(typeof nclexProClearVaultKeyCache==='function')nclexProClearVaultKeyCache();},[]);
  // v17.3: hydrate once from the validated snapshot; loadModelSettings holds the defaults and the validation.
  const [savedModels]=useState(()=>{try{return loadModelSettings(localStorage);}catch(e){return {...MODEL_SETTINGS_DEFAULTS};}});
  const [hydrogenModel,setHydrogenModel]=useState(savedModels.hydrogenModel); // v20.2: Gemini 4 Hydrogen (gemini-4-hydrogen) supports low/medium/high/xhigh thinking levels and a 65,536-token output ceiling.
  const [neonModel,setNeonModel]=useState(savedModels.neonModel); // v21.10: Gemini 4 Neon (gemini-4-neon) replaces Argon in the second slot; defaults to high and supports low/medium/high/xhigh.
  const [thinkingMode,setThinkingMode]=useState(savedModels.thinkingMode);
  // Thinking level is tracked per model family so decoupling doesn't silently change
  // anyone's defaults: Hydrogen keeps running at low and Neon at high until changed.
  // The old single toggle couldn't express Hydrogen/Neon independent levels at all.
  const [hydrogenLevel,setHydrogenLevel]=useState(savedModels.hydrogenLevel);
  const [neonLevel,setNeonLevel]=useState(savedModels.neonLevel);
  // Auto mode: each tool resolves its own model+level from a profile table, overriding
  // the manual Hydrogen/Neon toggle. Opt-in and persisted, so an untouched build behaves
  // exactly as before and a customized profile survives reload.
  const [autoProfile,setAutoProfile]=useState(()=>{try{const v=localStorage.getItem('latte_auto_profile_v1');return v===null?true:v==='1';}catch{return true;}});
  // v15.7: `casesAudit` was renamed to `itemAudit`. A saved profile from v15.6 still carries
  // the old key, which would silently fall back to defaults and quietly change the model a
  // user had deliberately chosen. Migrate on read, and drop the stale key so it cannot
  // resurface later. Keep this shim — removing it re-breaks anyone who has not re-saved.
  const [profiles,setProfiles]=useState(()=>{try{const r=localStorage.getItem('latte_tool_profiles_v1');const p=r?JSON.parse(r):null;if(!p||typeof p!=='object'||Array.isArray(p))return TOOL_PROFILE_DEFAULTS;if(p.casesAudit&&!p.itemAudit){p.itemAudit=p.casesAudit;}delete p.casesAudit;
    // v17.3/v21.10: migrate legacy 'pro'/'argon' family keys to 'neon' and admit low/medium/high/xhigh on both Hydrogen and Neon.
    const valid={};for(const id of Object.keys(TOOL_PROFILE_DEFAULTS)){const row=p[id];const m=(row&&(row.m==='pro'||row.m==='argon'))?'neon':row&&row.m;if(row&&typeof row==='object'&&!Array.isArray(row)&&['hydrogen','neon'].includes(m)&&['low','medium','high','xhigh'].includes(row.lv))valid[id]={m,lv:row.lv};}
    return{...TOOL_PROFILE_DEFAULTS,...valid};}catch{return TOOL_PROFILE_DEFAULTS;}});
  // v21.10 (Phase 4): skip redundant localStorage write-backs when cross-tab storage already updated the exact same serialized values.
  useEffect(()=>{try{const ap=autoProfile?'1':'0',pr=JSON.stringify(profiles);if(localStorage.getItem('latte_auto_profile_v1')!==ap)localStorage.setItem('latte_auto_profile_v1',ap);if(localStorage.getItem('latte_tool_profiles_v1')!==pr)localStorage.setItem('latte_tool_profiles_v1',pr);}catch(e){}},[autoProfile,profiles]);
  useEffect(()=>{try{saveModelSettings(localStorage,{hydrogenModel,neonModel,thinkingMode,hydrogenLevel,neonLevel});}catch(e){}},[hydrogenModel,neonModel,thinkingMode,hydrogenLevel,neonLevel]);
  // v20.2: keep model settings, auto-profile toggle, and per-tool profiles synchronized across sibling browser tabs.
  useEffect(()=>{
    const onStorage=ev=>{
      let ls=null;try{ls=localStorage;}catch(e){return;}
      if(!ev||ev.storageArea!==ls)return;
      // v24.0: handle localStorage.clear() (ev.key === null) by resetting all persisted settings & vault key cache.
      if(ev.key===null){
        const next=loadModelSettings(ls);
        setHydrogenModel(next.hydrogenModel);setNeonModel(next.neonModel);
        setThinkingMode(next.thinkingMode);setHydrogenLevel(next.hydrogenLevel);setNeonLevel(next.neonLevel);
        setAutoProfile(true);
        setProfiles(TOOL_PROFILE_DEFAULTS);
        setNclexProUrlState('');
        if(typeof nclexProClearVaultKeyCache==='function')nclexProClearVaultKeyCache();
        return;
      }
      if(ev.key===MODEL_SETTINGS_KEY){
        const next=loadModelSettings(ls);
        setHydrogenModel(next.hydrogenModel);setNeonModel(next.neonModel);
        setThinkingMode(next.thinkingMode);setHydrogenLevel(next.hydrogenLevel);setNeonLevel(next.neonLevel);
      }else if(ev.key==='latte_auto_profile_v1'){
        setAutoProfile(ev.newValue===null?true:ev.newValue==='1');
      }else if(ev.key==='suite_nclex_url'){
        setNclexProUrlState(typeof nclexProLoadUrl==='function'?nclexProLoadUrl(ls):'');
        if(typeof nclexProClearVaultKeyCache==='function')nclexProClearVaultKeyCache();
      }else if(ev.key==='latte_tool_profiles_v1'){
        try{
          const p=ev.newValue?JSON.parse(ev.newValue):null;
          if(!p||typeof p!=='object'||Array.isArray(p)){setProfiles(TOOL_PROFILE_DEFAULTS);return;}
          const cp={...p};if(cp.casesAudit&&!cp.itemAudit)cp.itemAudit=cp.casesAudit;delete cp.casesAudit;
          const valid={};for(const id of Object.keys(TOOL_PROFILE_DEFAULTS)){const row=cp[id];const m=(row&&(row.m==='pro'||row.m==='argon'))?'neon':row&&row.m;if(row&&typeof row==='object'&&!Array.isArray(row)&&['hydrogen','neon'].includes(m)&&['low','medium','high','xhigh'].includes(row.lv))valid[id]={m,lv:row.lv};}
          setProfiles({...TOOL_PROFILE_DEFAULTS,...valid});
        }catch(e){}
      }
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[]);
  const setProfile=useCallback((id,patch)=>setProfiles(p=>{const cur=p[id]||TOOL_PROFILE_DEFAULTS[id]||{m:'hydrogen',lv:'low'};const next={...cur,...patch};return{...p,[id]:next};}),[]);
  const resetProfiles=useCallback(()=>setProfiles(TOOL_PROFILE_DEFAULTS),[]);
  const [activeTool,setActiveTool]=useState('knowledge');
  // v20.2: mount only the active/visited tool(s) at boot so 7 unvisited workbenches skip initial hook & memo startup,
  // while keeping visited tabs mounted across subsequent tab switches so running work and state are never lost.
  const [visitedTabs,setVisitedTabs]=useState(()=>new Set(['knowledge']));
  const selectTool=useCallback(id=>{setVisitedTabs(prev=>{if(prev.has(id))return prev;const next=new Set(prev);next.add(id);return next;});setActiveTool(id);},[]);
  const [knowledgeBase,publishKnowledgeBase]=useState(EMPTY_LATTE_KB);
  // v15.17: mutation ownership, source object identity, and durable save order are distinct.
  const currentKnowledge=useRef(EMPTY_LATTE_KB),kbMutation=useRef(0),mounted=useRef(true);
  const [hydrated,setHydrated]=useState(false),[recoveryChoices,setRecoveryChoices]=useState([]);
  const [saveRequest,setSaveRequest]=useState(null);
  const makeSaveQueue=useCallback(()=>kbCreateSaveQueue({write:kbSavePersisted,remove:kbDeletePersisted,writeFallback:record=>localStorage.setItem(KB_FALLBACK_KEY,JSON.stringify(record)),captureFallbacks:kbCaptureFallbacks,clearFallbacks:kbClearFallbacks,writer:Date.now()+'-'+Math.random().toString(36).slice(2)}),[]);
  const saveQueue=useRef(null);
  if(!saveQueue.current)saveQueue.current=makeSaveQueue();
  const setKnowledgeBase=useCallback(value=>{
    const kb=typeof value==='function'?value(currentKnowledge.current):value;
    const replaced=kb!==currentKnowledge.current;currentKnowledge.current=kb;const mutation=++kbMutation.current;
    publishKnowledgeBase(kb);setSaveRequest({kb,mutation});setPersistenceStatus('pending');
    if(replaced){setArtifactRegistry(EMPTY_ARTIFACT_REGISTRY);setInspectedFactId(null);}
  },[]);
  const [persistenceStatus,setPersistenceStatus]=useState('loading');
  const [persistenceError,setPersistenceError]=useState('');
  // v16.0: narrow screens start with the study tool visible; settings remain one named button away.
  // v17.0: settings is a drawer at every width, so it starts closed everywhere. The old
  // width test opened a permanent 292px column on desktop, which is exactly the
  // configuration-over-content problem this release removes. The workspace header still
  // surfaces missing-key state, so nothing is hidden by starting closed.
  const [showConfig,setShowConfig]=useState(false);
  const settingsTrigger=useRef(null);
  // v17.3: memoized so the drawer receives a stable callback; see the ConfigSidebar effect note.
  const closeSettings=useCallback(()=>{setShowConfig(false);settingsTrigger.current?.focus();},[]);
  // v17.0: the drawer owns its own entry focus in a mount effect. Scheduling the focus from
  // here raced the drawer's first paint — a caller that focused a control inside the drawer
  // straight after opening it could have that focus stolen a frame later.
  const openSettings=()=>setShowConfig(true);
  // Fact Inspector: one selected fact ID drives the read-only drawer.
  const [inspectedFactId,setInspectedFactId]=useState(null);
  // Shared, session-scoped artifact registry powering the inspector's "Used in".
  const [artifactRegistry,setArtifactRegistry]=useState(EMPTY_ARTIFACT_REGISTRY);
  // v19.2: live Anki deck bridge so Import to Gizmo reads kept Anki cards without re-rendering other tabs.
  const [sharedAnkiDeck,setSharedAnkiDeck]=useState(null);
  // v21.9: live Course Analyzer -> Knowledge Base handoff bridge (read only by KnowledgeBaseBuilder).
  const [kbHandoff,setKbHandoff]=useState(null);
  const sendCourseBriefToKb=useCallback(brief=>{setKbHandoff({...brief,sentAt:Date.now()});selectTool('knowledge');},[selectTool]);

  useEffect(()=>{try{if(apiKey)sessionStorage.setItem('suite_key',apiKey);else sessionStorage.removeItem('suite_key');}catch{}},[apiKey]);
  useEffect(()=>{try{if(nclexProPass)sessionStorage.setItem('suite_nclex_pass',nclexProPass);else sessionStorage.removeItem('suite_nclex_pass');}catch{}if(typeof nclexProClearVaultKeyCache==='function')nclexProClearVaultKeyCache();},[nclexProPass]);
  useEffect(()=>{
    mounted.current=true;let alive=true;const started=kbMutation.current;
    (async()=>{
      try{
        let durable=null,unavailable=false;
        try{durable=await kbLoadPersisted();}catch{unavailable=true;}
        // v16.7: failed fallback access also enters paused recovery; it cannot leave hydration pending forever.
        // v17.4: one read supplies both the restored records and the save queue's conflict baseline.
        const {records:fallbackRecords,captured:capturedFallbacks}=kbReadFallbackSnapshot();
        const reconciled=kbReconcileStored([durable,...fallbackRecords]);
        if(!alive)return;saveQueue.current.setHead(durable,capturedFallbacks);
        if(reconciled.choices.length){setRecoveryChoices(reconciled.choices);setPersistenceStatus('conflict');setPersistenceError('Saved copies disagree. Both are preserved. Export or inspect each copy, then choose one to continue saving.');}
        else{
          if(kbMutation.current===started&&reconciled.record){
            try{const kb=reconciled.record.kb?kbNormalizeImported(reconciled.record.kb,{restore:true}).kb:EMPTY_LATTE_KB;currentKnowledge.current=kb;publishKnowledgeBase(kb);}
            // v16.7: rejected saved data stays exportable; a recovery choice pauses writes, not the whole session.
            catch(e){setRecoveryChoices([reconciled.record]);setPersistenceStatus('conflict');setPersistenceError('Saved copy could not be restored: '+(e.message||String(e))+' Export or inspect the preserved copy. Import a corrected copy or build a new Knowledge Base, then choose Use current workspace to resume saving.');setHydrated(true);return;}
          }
          setPersistenceStatus(unavailable?'fallback':'ready');setPersistenceError(unavailable?'IndexedDB is unavailable. Export JSON regularly; the browser fallback may have limited space.':'');
        }
        setHydrated(true);
      }catch(e){if(alive){setPersistenceStatus('error');setPersistenceError(e.message);setHydrated(true);}}
    })();return()=>{alive=false;mounted.current=false;};
  },[]);
  useEffect(()=>{
    if(!hydrated||recoveryChoices.length||!saveRequest)return;
    const request=saveRequest;setPersistenceStatus('saving');
    saveQueue.current.save((request.kb.conditions||[]).length?request.kb:null).then(result=>{
      if(!mounted.current||kbMutation.current!==request.mutation)return;
      setPersistenceStatus(result.status);setPersistenceError(result.status==='saved'?'':'Saved in browser fallback. Export JSON regularly; IndexedDB is unavailable.');
    },e=>{if(mounted.current&&kbMutation.current===request.mutation){setPersistenceStatus('error');setPersistenceError(e.message);}});
  },[hydrated,recoveryChoices,saveRequest]);
  const chooseRecovery=useCallback(async index=>{
    // v21.10 (Phase 1): guard double-clicks, validate before archiving, and keep currentKnowledge identity on index===-1 so artifactRegistry/tabs stay live.
    if(chooseRecovery._busy)return;
    chooseRecovery._busy=true;
    const choices=recoveryChoices,mutation=kbMutation.current;try{
      const record=index===-1?{kb:currentKnowledge.current}:choices[index];if(!record)return;
      // v16.7: raw failures are exportable evidence, not usable KBs; inaccessible bytes cannot be safely replaced.
      if(record.recoveryError)throw new Error('This raw copy cannot be restored directly. Export it for correction, or choose a readable copy or the current workspace.');
      if(choices.some(copy=>copy.unavailable))throw new Error('Browser fallback bytes could not be read. Restore browser storage access, then reload before choosing a recovery copy.');
      // v16.7 + v21.10: validate the entire chosen copy BEFORE archiving or clearing recovery choices.
      const kb=record.kb?(index===-1?(kbNormalizeImported(record.kb,{restore:true}),record.kb):kbNormalizeImported(record.kb,{restore:true}).kb):EMPTY_LATTE_KB;
      await kbArchiveRecovery(choices);if(!mounted.current||kbMutation.current!==mutation)return;
      setRecoveryChoices([]);setPersistenceError('');setKnowledgeBase(kb);
    }catch(e){setPersistenceError('Could not restore this recovery copy: '+(e.message||String(e))+'. Existing data is unchanged. Export the saved copies before retrying.');}
    finally{chooseRecovery._busy=false;}
  },[recoveryChoices,setKnowledgeBase]);

  // cfg.thinkingLevel stays in the API for all existing consumers, derived from the
  // active model's level; setThinkingLevel routes the write to that model's level.
  // Single resolution point for "what model and thinking level does this tool use?"
  // Auto on -> the tool's profile row. Auto off -> the manual global toggle, unchanged.
  // v21.10 (Phase 3) + v24.0: clamp Argon and Carbon xhigh -> high in live state, forTool, and cfg.thinkingLevel so switching either model slot never sends xhigh (HTTP 400).
  const _noXhigh=m=>(typeof geminiIsArgon==='function'&&geminiIsArgon(m))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(m));
  useEffect(()=>{
    if(geminiIsArgon(neonModel)&&neonLevel==='xhigh')setNeonLevel('high');
    if(geminiIsArgon(hydrogenModel)&&hydrogenLevel==='xhigh')setHydrogenLevel('high');
    if(typeof geminiIsCarbon==='function'&&geminiIsCarbon(neonModel)&&neonLevel==='xhigh')setNeonLevel('high');
    if(typeof geminiIsCarbon==='function'&&geminiIsCarbon(hydrogenModel)&&hydrogenLevel==='xhigh')setHydrogenLevel('high');
    if(_noXhigh(neonModel)||_noXhigh(hydrogenModel))setProfiles(p=>{let ch=false,n={...p};for(const k of Object.keys(n))if(n[k].lv==='xhigh'&&_noXhigh(n[k].m==='neon'?neonModel:hydrogenModel)){n[k]={...n[k],lv:'high'};ch=true;}return ch?n:p;});
  },[neonModel,hydrogenModel,neonLevel,hydrogenLevel]);
  const forTool=useCallback(id=>{
    const clamp=(m,lv)=>((typeof geminiIsArgon==='function'&&geminiIsArgon(m))||(typeof geminiIsCarbon==='function'&&geminiIsCarbon(m)))&&lv==='xhigh'?'high':lv;
    if(autoProfile){
      const p=profiles[id]||TOOL_PROFILE_DEFAULTS[id]||{m:'hydrogen',lv:'low'},m=p.m==='neon'?neonModel:hydrogenModel;
      return{model:m,level:clamp(m,p.lv),family:p.m,auto:true};
    }
    const m=thinkingMode?neonModel:hydrogenModel;
    return{model:m,level:clamp(m,thinkingMode?neonLevel:hydrogenLevel),family:thinkingMode?'neon':'hydrogen',auto:false};
  },[autoProfile,profiles,neonModel,hydrogenModel,thinkingMode,neonLevel,hydrogenLevel]);

  // v17.3: activeTool left this context; it invalidated every mounted tool on each tab switch and only the settings drawer read it.
  const activeModel=thinkingMode?neonModel:hydrogenModel;
  const cfg=useMemo(()=>({apiKey,setApiKey,nclexProPass,setNclexProPass,nclexProUrl,setNclexProUrl,hydrogenModel,setHydrogenModel,neonModel,setNeonModel,thinkingMode,setThinkingMode,hydrogenLevel,neonLevel,thinkingLevel:(_noXhigh(activeModel)&&(thinkingMode?neonLevel:hydrogenLevel)==='xhigh')?'high':(thinkingMode?neonLevel:hydrogenLevel),setThinkingLevel:thinkingMode?setNeonLevel:setHydrogenLevel,activeModel,autoProfile,setAutoProfile,profiles,setProfile,resetProfiles,forTool}),[apiKey,nclexProPass,nclexProUrl,setNclexProUrl,hydrogenModel,neonModel,thinkingMode,hydrogenLevel,neonLevel,activeModel,autoProfile,profiles,setProfile,resetProfiles,forTool]);

  // O(1) fact lookup, rebuilt only when the KB changes — powers FactTag and the drawer.
  const factIndex=useMemo(()=>buildFactIndex(knowledgeBase),[knowledgeBase]);
  // v18.4: a status chip on the Knowledge Base tab; 0 once normalizeKbEntities has run, unless an entry has no usable field.
  const entitiesWithoutFacts=useMemo(()=>kbEntitiesWithoutFacts(knowledgeBase),[knowledgeBase]);
  // v20.2: prune deleted or cleared Case Packet provenance from artifactRegistry so the Fact Inspector never cites removed cases.
  const pruneArtifact=useCallback((kind,caseIds=null)=>{
    setArtifactRegistry(r=>{
      const cur=Array.isArray(r[kind])?r[kind]:[];
      if(!cur.length)return r;
      if(caseIds===null)return{...r,[kind]:[]};
      const drop=new Set((Array.isArray(caseIds)?caseIds:[caseIds]).filter(Boolean));
      if(!drop.size)return r;
      const next=cur.filter(entry=>!entry||!drop.has(entry.caseId));
      return next.length===cur.length?r:{...r,[kind]:next};
    });
  },[]);
  // Merge a batch of generated artifacts into the registry (replacing any prior entries of
  // the same kind, since a fresh generation supersedes the last).
  const registerArtifact=useCallback((kind,entries,{merge=false,sourceKB=currentKnowledge.current}={})=>{
    if(sourceKB!==currentKnowledge.current)return;
    const next=Array.isArray(entries)?entries:[];
    setArtifactRegistry(r=>({...r,[kind]:merge?mergeArtifactEntries(r[kind],next):next}));
  },[]);
  const knowledgeValue=useMemo(()=>({knowledgeBase,setKnowledgeBase,isCurrentSource:sourceKB=>sourceKB===currentKnowledge.current,persistenceStatus,persistenceError,recoveryChoices,chooseRecovery,factIndex,artifactRegistry,registerArtifact,pruneArtifact,publishAnkiDeck:setSharedAnkiDeck,sendCourseBriefToKb}),[knowledgeBase,persistenceStatus,persistenceError,recoveryChoices,chooseRecovery,factIndex,artifactRegistry,registerArtifact,pruneArtifact,sendCourseBriefToKb]);
  const closeFactInspector=useCallback(()=>setInspectedFactId(null),[]);
  const isCurrentSource=useCallback(sourceKB=>sourceKB===currentKnowledge.current,[]);
  // v21.10 (Phase 4): split stable KB data/actions and FactInspector callbacks into separate contexts so persistence/registry ticks and drawer toggles never re-render background tabs or every FactTag.
  const knowledgeDataValue=useMemo(()=>({knowledgeBase,setKnowledgeBase,isCurrentSource,factIndex,registerArtifact,pruneArtifact,publishAnkiDeck:setSharedAnkiDeck,sendCourseBriefToKb}),[knowledgeBase,setKnowledgeBase,isCurrentSource,factIndex,registerArtifact,pruneArtifact,sendCourseBriefToKb]);
  const inspectorValue=useMemo(()=>({inspectedFactId,openFactInspector:setInspectedFactId,closeFactInspector}),[inspectedFactId,closeFactInspector]);
  const inspectorActionsValue=useMemo(()=>({openFactInspector:setInspectedFactId,closeFactInspector}),[closeFactInspector]);

  // v24.0 (Option C): Hosted Cloudflare PWA encrypted vault session & cloud sync state (dormant in offline HTML)
  const isHostedVault=typeof SuiteVaultClient!=='undefined'&&SuiteVaultClient.isHostedMode();
  const [vaultStatus,setVaultStatus]=useState(isHostedVault?'checking':'offline');
  const [vaultError,setVaultError]=useState('');
  const [cloudBusy,setCloudBusy]=useState(false);
  const [cloudNote,setCloudNote]=useState('');
  const [cloudKbs,setCloudKbs]=useState([]);
  const [showCloudModal,setShowCloudModal]=useState(false);
  const [cloudConflict,setCloudConflict]=useState(null);
  // v24.0: keep nclexProUrl in a ref and gate initial boot check behind a once-per-mount ref after local IDB hydration so editing nclexProUrl never unmounts all 9 tools or races local IDB restore.
  const nclexProUrlRef=useRef(nclexProUrl);
  useEffect(()=>{nclexProUrlRef.current=nclexProUrl;},[nclexProUrl]);
  const bootCheckedRef=useRef(false);

  const rehydrateSettingsFromStorage=useCallback(()=>{
    let ls=null;try{ls=localStorage;}catch{return;}
    if(!ls)return;
    const next=loadModelSettings(ls);
    setHydrogenModel(next.hydrogenModel);setNeonModel(next.neonModel);
    setThinkingMode(next.thinkingMode);setHydrogenLevel(next.hydrogenLevel);setNeonLevel(next.neonLevel);
    try{const ap=ls.getItem('latte_auto_profile_v1');if(ap!==null)setAutoProfile(ap==='1');}catch{}
    try{
      const r=ls.getItem('latte_tool_profiles_v1');
      const p=r?JSON.parse(r):null;
      if(p&&typeof p==='object'&&!Array.isArray(p)){
        const cp={...p};if(cp.casesAudit&&!cp.itemAudit)cp.itemAudit=cp.casesAudit;delete cp.casesAudit;
        const valid={};for(const id of Object.keys(TOOL_PROFILE_DEFAULTS)){const row=cp[id];const m=(row&&(row.m==='pro'||row.m==='argon'))?'neon':row&&row.m;if(row&&typeof row==='object'&&!Array.isArray(row)&&['hydrogen','neon'].includes(m)&&['low','medium','high','xhigh'].includes(row.lv))valid[id]={m,lv:row.lv};}
        setProfiles({...TOOL_PROFILE_DEFAULTS,...valid});
      }
    }catch{}
    try{
      const savedUrl=typeof nclexProLoadUrl==='function'?nclexProLoadUrl(ls):'';
      if(savedUrl)setNclexProUrlState(savedUrl);
    }catch{}
  },[]);

  const syncCanonicalLedger=useCallback(async()=>{
    const localObj=typeof _genLedgerReadStore==='function'?_genLedgerReadStore():{schemaVersion:1,byKb:Object.create(null),ankiRegistry:Object.create(null)};
    const lRes=await SuiteVaultClient.syncLedger(localObj);
    // v25.1: delegate persistence to _genLedgerWriteStore so cross-quarter ankiRegistry survives cloud hydration/sync even when byKb is empty.
    if(lRes&&lRes.ledger){
      if(typeof _genLedgerWriteStore==='function')_genLedgerWriteStore(lRes.ledger,'',undefined,null);
      else if(typeof _genLedgerNotify==='function')_genLedgerNotify('',null);
    }
  },[]);

  const hydrateFromCloud=useCallback(async()=>{
    if(!isHostedVault||!SuiteVaultClient.isUnlocked())return;
    setCloudBusy(true);setVaultError('');
    try{
      const origin=SuiteVaultClient.getNclexProOrigin();
      if(origin&&!nclexProUrlRef.current)setNclexProUrl(origin);
      const partialWarnings=[];
      try{await SuiteVaultClient.syncSettings(false);rehydrateSettingsFromStorage();}
      catch(e){if(e&&e.status===401)throw e;partialWarnings.push('Settings: '+(e&&e.message?e.message:String(e)));}
      try{await syncCanonicalLedger();}
      catch(e){if(e&&e.status===401)throw e;partialWarnings.push('Ledger: '+(e&&e.message?e.message:String(e)));}
      const list=await SuiteVaultClient.listKbs();
      setCloudKbs(list);
      // Auto-load the latest synced KB if the local workspace is currently empty
      if(list.length>0&&!(currentKnowledge.current&&currentKnowledge.current.conditions&&currentKnowledge.current.conditions.length)){
        const pulled=await SuiteVaultClient.pullKb(list[0].id);
        if(pulled&&pulled.kb&&Array.isArray(pulled.kb.conditions)&&pulled.kb.conditions.length){
          const norm=typeof kbNormalizeImported==='function'?kbNormalizeImported(pulled.kb,{restore:true}):{kb:pulled.kb};
          const clean=norm&&norm.kb?norm.kb:pulled.kb;
          if(clean&&clean.conditions&&clean.conditions.length)setKnowledgeBase(clean);
        }
      }
      if(partialWarnings.length){
        setVaultError('Partial cloud sync warning — '+partialWarnings.join(' · '));
        setCloudNote('error');
      }else{
        setCloudNote('synced');
      }
    }catch(err){
      if(err&&err.status===401)setVaultStatus('locked');
      setVaultError(err&&err.message?err.message:String(err));
      setCloudNote('error');
    }finally{setCloudBusy(false);}
  },[isHostedVault,setNclexProUrl,setKnowledgeBase,rehydrateSettingsFromStorage,syncCanonicalLedger]);

  useEffect(()=>{
    if(!isHostedVault||typeof SuiteVaultClient==='undefined'||typeof SuiteVaultClient.onAuthExpired!=='function')return;
    return SuiteVaultClient.onAuthExpired(err=>{
      setVaultStatus('locked');
      setVaultError(err&&err.message?err.message:'Vault session expired. Unlock again.');
      setCloudNote('error');
    });
  },[isHostedVault]);

  const checkVaultSession=useCallback(async()=>{
    if(!isHostedVault)return;
    setVaultStatus('checking');setVaultError('');
    try{
      const res=await SuiteVaultClient.tryResumeSession();
      setVaultStatus(res.status);
      if(res.status==='unlocked'){
        if(res.offline)setCloudNote('offline');
        else await hydrateFromCloud();
      }
    }catch(err){
      setVaultStatus('locked');
      setVaultError(err&&err.message?err.message:String(err));
    }
  },[isHostedVault,hydrateFromCloud]);

  useEffect(()=>{
    if(isHostedVault&&hydrated&&!bootCheckedRef.current){
      bootCheckedRef.current=true;
      checkVaultSession();
    }
  },[isHostedVault,hydrated,checkVaultSession]);

  const handleVaultUnlock=useCallback(async(passphrase)=>{
    await SuiteVaultClient.unlockWithPassphrase(passphrase);
    setVaultStatus('unlocked');setVaultError('');
    await hydrateFromCloud();
  },[hydrateFromCloud]);

  const handleCloudSyncNow=useCallback(async()=>{
    if(!isHostedVault||!SuiteVaultClient.isUnlocked()||cloudBusy)return;
    setCloudBusy(true);setVaultError('');setCloudConflict(null);setCloudNote('syncing');
    try{
      await SuiteVaultClient.syncSettings(true);
      let ledgerErr=null;
      try{await syncCanonicalLedger();}catch(e){if(e&&e.status===401)throw e;ledgerErr=e;}
      const curKb=currentKnowledge.current;
      if(curKb&&Array.isArray(curKb.conditions)&&curKb.conditions.length){
        await SuiteVaultClient.pushKb(curKb);
      }
      const list=await SuiteVaultClient.listKbs();
      setCloudKbs(list);
      if(ledgerErr){
        setVaultError('KB & settings synced, but generation ledger sync failed: '+(ledgerErr.message||String(ledgerErr)));
        setCloudNote('error');
      }else{
        setCloudNote('synced');
      }
    }catch(err){
      if(err&&err.status===401)setVaultStatus('locked');
      if(err&&err.conflict){
        setCloudConflict({kbId:err.kbId,currentRev:err.currentRev,remoteKb:err.remoteKb||null});
        setShowCloudModal(true);
        setVaultError(err.message);
        setCloudNote('conflict');
      }else{
        setVaultError(err&&err.message?err.message:String(err));
        setCloudNote('error');
      }
    }finally{setCloudBusy(false);}
  },[isHostedVault,cloudBusy,syncCanonicalLedger]);

  const handleResolveCloudConflict=useCallback(async(action)=>{
    if(!isHostedVault||!cloudConflict||cloudBusy)return;
    setCloudBusy(true);setVaultError('');
    try{
      if(action==='pull'){
        let remoteKb=cloudConflict.remoteKb;
        if(!remoteKb){
          const pulled=await SuiteVaultClient.pullKb(cloudConflict.kbId);
          remoteKb=pulled&&pulled.kb;
        }
        if(remoteKb&&Array.isArray(remoteKb.conditions)&&remoteKb.conditions.length){
          const norm=typeof kbNormalizeImported==='function'?kbNormalizeImported(remoteKb,{restore:true}):{kb:remoteKb};
          const clean=norm&&norm.kb?norm.kb:remoteKb;
          if(clean&&clean.conditions&&clean.conditions.length)setKnowledgeBase(clean);
        }
        setCloudConflict(null);
        setCloudKbs(await SuiteVaultClient.listKbs());
        setShowCloudModal(false);
        setCloudNote('synced');
      }else if(action==='overwrite'){
        const curKb=currentKnowledge.current;
        if(curKb&&Array.isArray(curKb.conditions)&&curKb.conditions.length){
          await SuiteVaultClient.pushKb(curKb,cloudConflict.kbId,{forceOverwrite:true,expectedRev:cloudConflict.currentRev});
        }
        setCloudConflict(null);
        setCloudKbs(await SuiteVaultClient.listKbs());
        setCloudNote('synced');
      }
    }catch(err){
      setVaultError(err&&err.message?err.message:String(err));
      setCloudNote('error');
    }finally{setCloudBusy(false);}
  },[isHostedVault,cloudConflict,cloudBusy,setKnowledgeBase]);

  const handleCloudPullKb=useCallback(async(kbId)=>{
    if(!isHostedVault||cloudBusy)return;
    setCloudBusy(true);setVaultError('');
    try{
      const pulled=await SuiteVaultClient.pullKb(kbId);
      if(pulled&&pulled.kb){
        const norm=typeof kbNormalizeImported==='function'?kbNormalizeImported(pulled.kb,{restore:true}):{kb:pulled.kb};
        const clean=norm&&norm.kb?norm.kb:pulled.kb;
        if(clean&&clean.conditions&&clean.conditions.length){
          setKnowledgeBase(clean);
          setShowCloudModal(false);
          setCloudNote('synced');
        }
      }
    }catch(err){setVaultError(err&&err.message?err.message:String(err));}
    finally{setCloudBusy(false);}
  },[isHostedVault,cloudBusy,setKnowledgeBase]);

  const handleCloudDeleteKb=useCallback(async(kbId)=>{
    if(!isHostedVault||cloudBusy)return;
    setCloudBusy(true);setVaultError('');
    try{
      await SuiteVaultClient.deleteKb(kbId);
      setCloudKbs(await SuiteVaultClient.listKbs());
    }catch(err){setVaultError(err&&err.message?err.message:String(err));}
    finally{setCloudBusy(false);}
  },[isHostedVault,cloudBusy]);

  const handleVaultLock=useCallback(async()=>{
    if(!isHostedVault)return;
    // v24.0: bypass saveQueue (previously setKnowledgeBase(EMPTY_LATTE_KB) enqueued kbDeletePersisted on deleted IDB, tripping KBConflict and permanently wedging blocked=true), reset saveQueue cleanly, and purge all App-level study/handoff state.
    await SuiteVaultClient.lockVault();
    setApiKey('');setNclexProPass('');setNclexProUrlState('');
    setHydrogenModel(MODEL_SETTINGS_DEFAULTS.hydrogenModel);
    setNeonModel(MODEL_SETTINGS_DEFAULTS.neonModel);
    setThinkingMode(MODEL_SETTINGS_DEFAULTS.thinkingMode);
    setHydrogenLevel(MODEL_SETTINGS_DEFAULTS.hydrogenLevel);
    setNeonLevel(MODEL_SETTINGS_DEFAULTS.neonLevel);
    setAutoProfile(true);
    setProfiles({...TOOL_PROFILE_DEFAULTS});
    ++kbMutation.current;
    currentKnowledge.current=EMPTY_LATTE_KB;
    publishKnowledgeBase(EMPTY_LATTE_KB);
    setSaveRequest(null);setRecoveryChoices([]);setPersistenceError('');setPersistenceStatus('ready');
    const freshQueue=makeSaveQueue();
    try{freshQueue.setHead(null,kbCaptureFallbacks());}catch{freshQueue.setHead(null,undefined);}
    saveQueue.current=freshQueue;
    setArtifactRegistry(EMPTY_ARTIFACT_REGISTRY);setInspectedFactId(null);
    setSharedAnkiDeck(null);setKbHandoff(null);
    setVisitedTabs(new Set(['knowledge']));setActiveTool('knowledge');
    setCloudKbs([]);setShowCloudModal(false);setCloudNote('');setCloudConflict(null);
    setVaultStatus('locked');
  },[isHostedVault,setApiKey,setNclexProPass,makeSaveQueue]);

  if(isHostedVault&&vaultStatus!=='unlocked'){
    return <SuiteVaultLockOverlay status={vaultStatus} error={vaultError} onUnlock={handleVaultUnlock} onRefresh={checkVaultSession}/>;
  }

  return(
    <ConfigCtx.Provider value={cfg}>
      <FactInspectorActionsCtx.Provider value={inspectorActionsValue}>
      <FactInspectorCtx.Provider value={inspectorValue}>
      <KnowledgeDataCtx.Provider value={knowledgeDataValue}>
      <KnowledgeCtx.Provider value={knowledgeValue}>
      <CourseBriefCtx.Provider value={kbHandoff}>
      <AnkiDeckCtx.Provider value={sharedAnkiDeck}>
      <ToolBoundary name="Fact Inspector">
      <FactInspectorDrawer/>
      </ToolBoundary>
      {/* v16.0: landmark navigation and a source-aware header clarify the workflow; all tools remain mounted. */}
      {/* v17.0/v21.9: the shell is a rail + workspace grid. Navigation is grouped under the three
          workflow stages and numbered, so the order of the nine tools is readable at a glance;
          extraction and generation stay separate entries because they behave differently.
          The workspace header is one compact band carrying the active tool, its live source
          context and the settings trigger. All nine tools remain mounted once visited, so switching tabs
          still preserves running work, results and unsaved edits. */}
      <a className="skip-link" href="#study-workspace">Skip to study workspace</a>
      <div className="app">
        <nav className="rail" aria-label="Study tools">
          <div className="rail-brand"><div className="rail-mark nav-logo" aria-hidden="true">P</div><div className="rail-word"><b>P-LATE</b><span>Study Suite</span></div></div>
          <div className="rail-nav">
            {TOOL_STAGES.map(stage=>(
              <div className="rail-group" key={stage.id}>
                <h2 className="rail-group-label" title={stage.note}>{stage.label}</h2>
                {TOOLS.filter(t=>t.stage===stage.id).map(t=>(
                  <button key={t.id} className={`rail-item ${activeTool===t.id?'on':''}`} aria-current={activeTool===t.id?'page':undefined} aria-controls={'tool-'+t.id} onClick={()=>selectTool(t.id)} title={t.title}>
                    <span className="rail-index" aria-hidden="true">{TOOL_INDEX.get(t.id)}</span>
                    <span className="rail-text"><span className="rail-name">{t.label}</span><span className="rail-role">{t.step}</span></span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="rail-foot">
            <button ref={settingsTrigger} className="rail-settings" aria-label="Study settings" aria-expanded={showConfig} aria-controls="suite-settings" onClick={()=>showConfig?closeSettings():openSettings()} title="Show or hide study settings">
              <NavIcons.gear/>Settings<span className="rail-settings-state">{apiKey?'key set':'no key'}</span>
            </button>
            <span className="rail-stat">Version {suiteVersion()} · <a className="rail-license" href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener noreferrer">GPL-3.0 licensed</a></span>{/* v17.5: the license was only in the repository; the file itself now says so beside the version */}
            <span className="rail-stat">Built for your next step.</span>
            <span className="rail-stat" title="NCLEX® is a registered trademark of NCSBN. HESI® is a registered trademark of Elsevier Inc. ATI® is a registered trademark of Assessment Technologies Institute, LLC. LATTE belongs to Straight A Nursing.">Not affiliated with NCSBN®, HESI®, ATI®, or Straight A Nursing.</span>
          </div>
        </nav>
        {showConfig&&<ToolBoundary name="Study settings"><ConfigSidebar onClose={closeSettings} activeTool={activeTool}/></ToolBoundary>}
        <main className="workspace" id="study-workspace" tabIndex={-1}>
          <header className="ws-bar">
            <div className="ws-id">
              <span className="ws-eyebrow">{TOOL_INDEX.get(activeTool)} · {(TOOL_STAGES.find(s=>s.id===TOOL_BY_ID.get(activeTool)?.stage)||{}).label}</span>
              <h1 className="ws-title">{TOOL_BY_ID.get(activeTool)?.title}</h1>
              <p className="ws-sub">{TOOL_BY_ID.get(activeTool)?.desc}</p>
            </div>
            <div className="ws-meta">
              <span className={'chip '+(knowledgeBase.conditions?.length?'ok':'')} title="Shared P-LATE Knowledge Base — the source every generator reads">
                <span className="chip-dot"/>{knowledgeBase.conditions?.length?knowledgeBase.conditions.length+' conditions · '+factIndex.size+' facts':'No Knowledge Base yet'}
              </span>
              {activeTool==='knowledge'&&knowledgeBase.conditions?.length>0&&<span className={'chip '+(entitiesWithoutFacts?'warn':'ok')} title="Medication, diagnostic and scoring-tool entries with no facts reach no other tool">{entitiesWithoutFacts} entities without facts</span>}
              <span className={'chip mono '+(persistenceStatus==='error'||persistenceStatus==='conflict'?'bad':persistenceStatus==='fallback'?'warn':'')} title="Browser save state for the Knowledge Base">save: {persistenceStatus}</span>
              {isHostedVault&&<button type="button" className={'chip '+(cloudNote==='error'||cloudNote==='conflict'?'bad':cloudNote==='offline'?'warn':cloudNote==='synced'?'ok':'')} disabled={cloudBusy} onClick={handleCloudSyncNow} title="Encrypt and sync active Knowledge Base, Ledger, and Settings to Cloudflare Vault">{cloudBusy?'☁ syncing…':cloudNote==='conflict'?'☁ Conflict':cloudNote==='offline'?'☁ Offline':cloudNote==='synced'?'☁ Synced':'☁ Sync'}</button>}
              {isHostedVault&&<button type="button" className="chip" onClick={()=>{setShowCloudModal(true);SuiteVaultClient.listKbs().then(setCloudKbs).catch(()=>{});}} title="Browse and load encrypted Knowledge Bases stored in your Cloudflare Vault">📚 Cloud ({cloudKbs.length})</button>}
              {isHostedVault&&<button type="button" className="chip" onClick={handleVaultLock} title="Lock vault and wipe local decrypted session and Gemini API key">🔒 Lock</button>}
              <button type="button" className={'chip '+(apiKey?'act':'warn')} onClick={openSettings}>{apiKey?'API key added':'Add API key'}</button>
            </div>
          </header>
          {isHostedVault&&showCloudModal&&<SuiteCloudKbModal kbs={cloudKbs} busy={cloudBusy} error={vaultError} conflict={cloudConflict} onResolveConflict={handleResolveCloudConflict} hasLocalKb={Boolean(knowledgeBase.conditions?.length)} onClose={()=>setShowCloudModal(false)} onPull={handleCloudPullKb} onDelete={handleCloudDeleteKb} onPushCurrent={handleCloudSyncNow} onRefresh={()=>{setCloudBusy(true);SuiteVaultClient.listKbs().then(setCloudKbs).catch(e=>setVaultError(e.message)).finally(()=>setCloudBusy(false));}}/>}
          <div className="workspace-body">
            {TOOLS.map(t=>{const C=(visitedTabs.has(t.id)||activeTool===t.id)?TOOL_COMPONENTS[t.id]:NoopTool;return <section key={t.id} id={'tool-'+t.id} aria-label={t.title} style={{display:activeTool===t.id?'contents':'none'}}><ToolBoundary name={t.title}><C/></ToolBoundary></section>;})}
          </div>
        </main>
      </div>
      </AnkiDeckCtx.Provider>
      </CourseBriefCtx.Provider>
      </KnowledgeCtx.Provider>
      </KnowledgeDataCtx.Provider>
      </FactInspectorCtx.Provider>
      </FactInspectorActionsCtx.Provider>
    </ConfigCtx.Provider>
  );
}

try{if(!window.React)throw new Error('React failed to load.');if(!window.ReactDOM)throw new Error('ReactDOM failed to load.');const _hasPurify=()=>Boolean(window.DOMPurify&&typeof window.DOMPurify.sanitize==='function'&&window.DOMPurify.isSupported);const _failMount=e=>{console.error(e);window.__latteBootFail?.(e?.message||String(e));};const _mountApp=()=>{if(window.__latteBootFailed)return;if(!_hasPurify()){if(typeof _renderSanitizerHaltBanner==='function')_renderSanitizerHaltBanner();return;}if(typeof ensureDomPurifyHooks==='function')ensureDomPurifyHooks();ReactDOM.createRoot(document.getElementById('root')).render(<BootErrorBoundary><App/></BootErrorBoundary>);window.__latteMounted=true;};if(_hasPurify())_mountApp();else if(window.__domPurifyReady)window.__domPurifyReady.then(_mountApp).catch(_failMount);else _mountApp();}catch(e){console.error(e);window.__latteBootFail?.(e.message||String(e));}
