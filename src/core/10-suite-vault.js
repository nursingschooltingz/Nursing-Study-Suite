// ── v24.0 (Option C): Dedicated Study Suite Encrypted Vault & Cloudflare DO Cloud Sync Client ──
// Independent Vault v2 passphrase (domain-separated PBKDF2-SHA256 600k + AES-256-GCM + AAD).
// Syncs KBs, Generation Ledger, and non-secret Settings across devices.
// HARD INVARIANT: Gemini API key (`suite_key`) and NCLEX Pro passphrase (`suite_nclex_pass`)
// stay strictly in sessionStorage and are NEVER persisted to localStorage or uploaded to the cloud vault.
const SUITE_VAULT_AUTH_PREFIX='suite-auth-v2:';
const SUITE_VAULT_ENC_PREFIX='suite-enc-v2:';
const SUITE_VAULT_AAD_PREFIX='suite-v2:';
const SUITE_VAULT_MIN_ITER=200000;
const SUITE_VAULT_MAX_ITER=2000000;
const SUITE_VAULT_MAX_GUNZIP_BYTES=32*1024*1024;
const SUITE_VAULT_MAX_UPLOAD_BYTES=16*1024*1024;
const SUITE_VAULT_DB_NAME='suite-vault-session-v1';
const SUITE_VAULT_DB_STORE='session';
const SUITE_VAULT_ACTIVE_KB_KEY='suite_vault_active_kb_id';
// v24.0: align allowlist with real localStorage keys (latte_model_settings_v1 + latte_auto_profile_v1; drop nonexistent _v2 and dead latte_course_brief_v1).
const SUITE_VAULT_SYNCABLE_LS_KEYS=Object.freeze([
  'latte_model_settings_v1',
  'latte_auto_profile_v1',
  'latte_tool_profiles_v1',
  'latte_gizmo_import_prompt_v1',
  'suite_nclex_url',
]);

function suiteVaultIsHostedMode(){
  if(typeof window==='undefined'||window.__SUITE_HOSTED_PWA__!==true)return false;
  const proto=typeof location!=='undefined'?location.protocol:'';
  return proto==='https:'||proto==='http:';
}

function suiteVaultKbId(kb){
  const m=(kb&&kb.metadata&&typeof kb.metadata==='object')?kb.metadata:{};
  const parts=[m.course,m.exam,m.title].filter(Boolean).join('-');
  const raw=(parts||((kb&&Array.isArray(kb.conditions)&&kb.conditions[0]&&kb.conditions[0].name)||'default')).toLowerCase();
  const slug=raw.replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48);
  return slug||'default';
}

function suiteVaultSanitizeKbId(id){
  const clean=String(id||'default').trim().toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);
  return clean||'default';
}

const SuiteVaultClient=(()=>{
  const SUITE_FETCH_TIMEOUT_MS=30000;
  let _session=null; // { authTokenB64, encKey, meta, nclexProOrigin }
  const _revCache=new Map(); // blobKey -> rev
  const _authExpiredCbs=new Set();

  function onAuthExpired(fn){
    if(typeof fn!=='function')return ()=>{};
    _authExpiredCbs.add(fn);
    return ()=>_authExpiredCbs.delete(fn);
  }

  async function _handleAuthExpired(msg='Vault session expired. Unlock again.'){
    _session=null;
    await _clearSessionIdb();
    const err=Object.assign(new Error(msg),{status:401,authExpired:true});
    for(const cb of [..._authExpiredCbs]){try{cb(err);}catch{}}
    return err;
  }

  function _fetchWithTimeout(url,opts={},timeoutMs=SUITE_FETCH_TIMEOUT_MS){
    const ac=typeof AbortController==='function'?new AbortController():null;
    let timer=null;
    const extSig=opts&&opts.signal;
    const onExtAbort=()=>ac&&ac.abort();
    if(ac&&extSig){
      if(extSig.aborted)ac.abort();
      else if(typeof extSig.addEventListener==='function')extSig.addEventListener('abort',onExtAbort,{once:true});
    }
    if(ac&&typeof setTimeout==='function')timer=setTimeout(()=>ac.abort(),timeoutMs);
    const init=ac?{...opts,signal:ac.signal}:opts;
    return Promise.resolve(fetch(url,init)).finally(()=>{
      if(timer!=null&&typeof clearTimeout==='function')clearTimeout(timer);
      if(ac&&extSig&&typeof extSig.removeEventListener==='function')extSig.removeEventListener('abort',onExtAbort);
    });
  }

  function _b64ToBytes(b64){
    if(typeof nclexProB64ToBytes==='function')return nclexProB64ToBytes(String(b64||''));
    const bin=atob(String(b64||''));
    const out=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
    return out;
  }
  function _bytesToB64(bytes){
    const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
    if(typeof nclexProBytesToB64==='function')return nclexProBytesToB64(u8);
    let bin='';
    const CHUNK=0x8000;
    for(let i=0;i<u8.length;i+=CHUNK)bin+=String.fromCharCode.apply(null,u8.subarray(i,i+CHUNK));
    return btoa(bin);
  }
  function _concatU8(a,b){
    const out=new Uint8Array(a.length+b.length);
    out.set(a,0);out.set(b,a.length);
    return out;
  }

  async function _gzipBytes(u8){
    if(typeof CompressionStream!=='function')return u8;
    const cs=new CompressionStream('gzip');
    const w=cs.writable.getWriter();
    w.write(u8).catch(()=>{});
    w.close().catch(()=>{});
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  async function _gunzipBounded(u8){
    if(!(u8.length>=2&&u8[0]===0x1f&&u8[1]===0x8b))return u8;
    if(typeof DecompressionStream!=='function')throw new Error('Browser cannot decompress gzipped vault blob.');
    const ds=new DecompressionStream('gzip');
    const w=ds.writable.getWriter();
    w.write(u8).catch(()=>{});
    w.close().catch(()=>{});
    const reader=ds.readable.getReader();
    const chunks=[];let total=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        total+=value.byteLength;
        if(total>SUITE_VAULT_MAX_GUNZIP_BYTES){
          try{await reader.cancel();}catch{}
          throw new Error('Decompressed vault blob exceeds 32 MB safety cap.');
        }
        chunks.push(value);
      }
    }finally{try{reader.releaseLock();}catch{}}
    const out=new Uint8Array(total);
    let off=0;for(const c of chunks){out.set(c,off);off+=c.byteLength;}
    return out;
  }

  async function _encryptJsonBytes(obj,encKey,blobKey){
    const raw=new TextEncoder().encode(JSON.stringify(obj));
    const gz=await _gzipBytes(raw);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=new TextEncoder().encode(SUITE_VAULT_AAD_PREFIX+blobKey);
    const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},encKey,gz));
    return _concatU8(iv,ct);
  }

  async function _encryptJson(obj,encKey,blobKey){
    return _bytesToB64(await _encryptJsonBytes(obj,encKey,blobKey));
  }

  async function _decryptJson(payloadB64,encKey,blobKey){
    const raw=_b64ToBytes(payloadB64);
    if(raw.length<29)throw new Error('Corrupted encrypted vault blob.');
    const iv=raw.slice(0,12);
    const ct=raw.slice(12);
    const aad=new TextEncoder().encode(SUITE_VAULT_AAD_PREFIX+blobKey);
    const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},encKey,ct));
    const data=await _gunzipBounded(plain);
    return JSON.parse(new TextDecoder().decode(data));
  }

  async function _deriveKeys(passphrase,meta){
    if(!meta||meta.kdfVersion!==2)throw new Error('Unsupported Study Suite vault KDF version.');
    const iters=Number(meta.iterations);
    if(!Number.isInteger(iters)||iters<SUITE_VAULT_MIN_ITER||iters>SUITE_VAULT_MAX_ITER){
      throw new Error('Invalid Study Suite vault PBKDF2 iteration count.');
    }
    const authSalt=_b64ToBytes(meta.authSalt);
    const encSalt=_b64ToBytes(meta.encSalt);
    if(authSalt.length<16||encSalt.length<16||meta.authSalt===meta.encSalt){
      throw new Error('Invalid Study Suite vault salts.');
    }
    const baseKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(passphrase)),'PBKDF2',false,['deriveBits','deriveKey']);
    const te=new TextEncoder();
    const [authBits,encKey]=await Promise.all([
      crypto.subtle.deriveBits(
        {name:'PBKDF2',salt:_concatU8(te.encode(SUITE_VAULT_AUTH_PREFIX),authSalt),iterations:iters,hash:'SHA-256'},
        baseKey,256
      ),
      crypto.subtle.deriveKey(
        {name:'PBKDF2',salt:_concatU8(te.encode(SUITE_VAULT_ENC_PREFIX),encSalt),iterations:iters,hash:'SHA-256'},
        baseKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
      ),
    ]);
    const authTokenB64=_bytesToB64(new Uint8Array(authBits));
    return {authTokenB64,encKey};
  }

  function _openIdb(){
    return new Promise((resolve,reject)=>{
      if(typeof indexedDB==='undefined')return resolve(null);
      const req=indexedDB.open(SUITE_VAULT_DB_NAME,1);
      req.onupgradeneeded=()=>{
        const db=req.result;
        if(!db.objectStoreNames.contains(SUITE_VAULT_DB_STORE))db.createObjectStore(SUITE_VAULT_DB_STORE);
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error||new Error('Could not open vault session IndexedDB'));
    });
  }

  async function _saveSessionToIdb(sess){
    try{
      const db=await _openIdb();
      if(!db)return;
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(SUITE_VAULT_DB_STORE,'readwrite');
        tx.objectStore(SUITE_VAULT_DB_STORE).put({authTokenB64:sess.authTokenB64,encKey:sess.encKey,meta:sess.meta},'active');
        tx.oncomplete=()=>resolve();
        tx.onerror=()=>reject(tx.error);
      });
      db.close();
    }catch{}
  }

  async function _loadSessionFromIdb(){
    try{
      const db=await _openIdb();
      if(!db)return null;
      const val=await new Promise((resolve,reject)=>{
        const tx=db.transaction(SUITE_VAULT_DB_STORE,'readonly');
        const req=tx.objectStore(SUITE_VAULT_DB_STORE).get('active');
        req.onsuccess=()=>resolve(req.result||null);
        req.onerror=()=>reject(req.error);
      });
      db.close();
      return (val&&val.authTokenB64&&val.encKey&&val.meta)?val:null;
    }catch{return null;}
  }

  async function _clearSessionIdb(){
    try{
      const db=await _openIdb();
      if(!db)return;
      await new Promise((resolve)=>{
        const tx=db.transaction(SUITE_VAULT_DB_STORE,'readwrite');
        tx.objectStore(SUITE_VAULT_DB_STORE).clear();
        tx.oncomplete=()=>resolve();
        tx.onerror=()=>resolve();
      });
      db.close();
    }catch{}
  }

  async function _apiFetch(pathname,{method='GET',body=null,token=null,timeoutMs=SUITE_FETCH_TIMEOUT_MS}={}){
    const headers={'Accept':'application/json'};
    if(token)headers['X-Vault-Token']=token;
    if(body!==null)headers['Content-Type']='application/json';
    const res=await _fetchWithTimeout(pathname,{method,headers,body:body!==null?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store'},timeoutMs);
    const data=await res.json().catch(()=>({}));
    return {status:res.status,ok:res.ok,data};
  }

  async function fetchMeta(){
    const r=await _apiFetch('/api/meta');
    if(!r.ok)throw new Error(r.data&&r.data.error?r.data.error:`Vault metadata HTTP ${r.status}`);
    return r.data;
  }

  async function _verifyAndFinalizeSession(authTokenB64,encKey,meta){
    const cfg=await _apiFetch('/api/config',{token:authTokenB64});
    const makeErr=msg=>Object.assign(new Error(msg),{status:cfg.status});
    if(cfg.status===401)throw makeErr('Incorrect Study Suite passphrase.');
    if(cfg.status===429)throw makeErr(cfg.data.error||'Too many failed attempts. Please wait and retry.');
    if(cfg.status===503)throw makeErr('Study Suite vault is not initialized yet. Run set_passphrase.mjs first.');
    if(!cfg.ok)throw makeErr(cfg.data.error||`Vault verification failed (HTTP ${cfg.status}).`);
    const nclexProOrigin=(cfg.data&&typeof cfg.data.nclexProOrigin==='string')?cfg.data.nclexProOrigin.trim():'';
    _session={authTokenB64,encKey,meta,nclexProOrigin};
    await _saveSessionToIdb(_session);
    // Auto-fill NCLEX Pro URL from authenticated /api/config if not already configured locally
    if(nclexProOrigin&&typeof localStorage!=='undefined'){
      try{
        const existing=(localStorage.getItem('suite_nclex_url')||'').trim();
        if(!existing)localStorage.setItem('suite_nclex_url',nclexProOrigin);
      }catch{}
    }
    return {unlocked:true,nclexProOrigin};
  }

  // v24.0: preserve IDB session on offline/5xx/429 outages (only evict on HTTP 401/503 or salt mismatch) so the hosted PWA remains usable offline.
  async function tryResumeSession(){
    let meta=null;
    try{
      meta=await fetchMeta();
    }catch{
      const saved=await _loadSessionFromIdb();
      if(saved){
        let cachedOrigin='';
        try{if(typeof localStorage!=='undefined')cachedOrigin=(localStorage.getItem('suite_nclex_url')||'').trim();}catch{}
        _session={authTokenB64:saved.authTokenB64,encKey:saved.encKey,meta:saved.meta,nclexProOrigin:cachedOrigin};
        return {status:'unlocked',offline:true,meta:saved.meta,nclexProOrigin:cachedOrigin};
      }
      return {status:'locked',meta:null};
    }
    if(!meta.initialized)return {status:'uninitialized',meta};
    const saved=await _loadSessionFromIdb();
    if(!saved||!saved.meta||saved.meta.authSalt!==meta.authSalt||saved.meta.encSalt!==meta.encSalt){
      if(saved)await _clearSessionIdb();
      return {status:'locked',meta};
    }
    try{
      const out=await _verifyAndFinalizeSession(saved.authTokenB64,saved.encKey,meta);
      return {status:'unlocked',meta,nclexProOrigin:out.nclexProOrigin};
    }catch(err){
      if(err&&(err.status===401||err.status===503)){
        await _clearSessionIdb();
        return {status:err.status===503?'uninitialized':'locked',meta};
      }
      let cachedOrigin='';
      try{if(typeof localStorage!=='undefined')cachedOrigin=(localStorage.getItem('suite_nclex_url')||'').trim();}catch{}
      _session={authTokenB64:saved.authTokenB64,encKey:saved.encKey,meta:saved.meta,nclexProOrigin:cachedOrigin};
      return {status:'unlocked',offline:true,meta,nclexProOrigin:cachedOrigin};
    }
  }

  async function unlockWithPassphrase(passphrase){
    if(!passphrase||String(passphrase).length<8)throw new Error('Enter your Study Suite passphrase.');
    const meta=await fetchMeta();
    if(!meta.initialized)throw new Error('Study Suite vault passphrase is not configured yet.');
    const {authTokenB64,encKey}=await _deriveKeys(passphrase,meta);
    return _verifyAndFinalizeSession(authTokenB64,encKey,meta);
  }

  function _requireSession(){
    if(!_session)throw new Error('Study Suite vault is locked.');
    return _session;
  }

  async function listKbs(){
    const s=_requireSession();
    const r=await _apiFetch('/api/kbs',{token:s.authTokenB64});
    if(r.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    if(!r.ok)throw new Error(r.data.error||`Could not list KBs (HTTP ${r.status}).`);
    const rows=Array.isArray(r.data.kbs)?r.data.kbs:[];
    const out=[];
    for(const row of rows){
      let label={title:row.id,conditionCount:0,factCount:0};
      if(row.labelEnc){
        try{label=await _decryptJson(row.labelEnc,s.encKey,'kb_label:'+row.id);}catch{}
      }
      _revCache.set('kb:'+row.id,Number(row.rev)||0);
      out.push({id:row.id,rev:Number(row.rev)||0,updatedAt:row.updatedAt||'',size:Number(row.size)||0,label});
    }
    return out;
  }

  async function pullKb(kbId){
    const s=_requireSession();
    const cleanId=suiteVaultSanitizeKbId(kbId);
    const r=await _apiFetch('/api/kb/'+encodeURIComponent(cleanId),{token:s.authTokenB64});
    if(r.status===404)return null;
    if(r.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    if(!r.ok)throw new Error(r.data.error||`Could not fetch KB (HTTP ${r.status}).`);
    _revCache.set('kb:'+cleanId,Number(r.data.rev)||0);
    const decrypted=await _decryptJson(r.data.payload,s.encKey,'kb:'+cleanId);
    return {kbId:cleanId,rev:Number(r.data.rev)||0,updatedAt:r.data.updatedAt||'',kb:decrypted};
  }

  // v24.0: stop silently clobbering newer remote KBs on HTTP 409 Conflict; surface a structured conflict error with decrypted remoteKb unless the user explicitly confirms overwrite.
  async function pushKb(kb,kbIdOverride,opts={}){
    const s=_requireSession();
    const cleanId=suiteVaultSanitizeKbId(kbIdOverride||suiteVaultKbId(kb));
    const blobKey='kb:'+cleanId;
    const conds=Array.isArray(kb&&kb.conditions)?kb.conditions:[];
    let factCount=0;for(const c of conds)factCount+=Array.isArray(c&&c.facts)?c.facts.length:0;
    const labelObj={
      title:String((kb&&kb.metadata&&(kb.metadata.exam||kb.metadata.course||kb.metadata.title))||cleanId).slice(0,120),
      course:String((kb&&kb.metadata&&kb.metadata.course)||'').slice(0,80),
      exam:String((kb&&kb.metadata&&kb.metadata.exam)||'').slice(0,80),
      conditionCount:conds.length,
      factCount,
      updatedAt:new Date().toISOString(),
    };
    const rawPayloadBytes=await _encryptJsonBytes(kb,s.encKey,blobKey);
    const estB64Len=Math.ceil(rawPayloadBytes.byteLength/3)*4;
    if(estB64Len>SUITE_VAULT_MAX_UPLOAD_BYTES)throw new Error('Encrypted KB exceeds 16 MB cloud sync cap.');
    const labelEnc=await _encryptJson(labelObj,s.encKey,'kb_label:'+cleanId);
    const hasExplicitRev=Boolean(opts&&opts.forceOverwrite&&Number.isInteger(opts.expectedRev)&&opts.expectedRev>=0);
    const expectedRev=hasExplicitRev?opts.expectedRev:(_revCache.has(blobKey)?_revCache.get(blobKey):0);
    // v25.1: upload raw encrypted bytes via application/octet-stream (supported by worker-core.js) to cut upload size ~33% and avoid Worker JSON.parse RAM spikes.
    const binHeaders={'Accept':'application/json','Content-Type':'application/octet-stream','X-Vault-Token':s.authTokenB64,'X-Expected-Rev':String(expectedRev),'X-Enc-Ver':'2'};
    if(labelEnc)binHeaders['X-Label-Enc']=labelEnc;
    const rawRes=await _fetchWithTimeout('/api/kb/'+encodeURIComponent(cleanId),{
      method:'PUT',headers:binHeaders,body:rawPayloadBytes,credentials:'same-origin',cache:'no-store',
    },60000);
    const r={status:rawRes.status,ok:rawRes.ok,data:await rawRes.json().catch(()=>({}))};
    if(r.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    if(r.status===409&&r.data&&r.data.current){
      const currentRev=Number(r.data.current.rev)||0;
      let remoteKb=null;
      if(r.data.current.payload){
        try{remoteKb=await _decryptJson(r.data.current.payload,s.encKey,blobKey);}catch{}
      }
      throw Object.assign(
        new Error(`Cloud KB "${cleanId}" changed on another device (rev ${currentRev}). Load remote or confirm overwrite.`),
        {conflict:true,kbId:cleanId,currentRev,remoteKb}
      );
    }
    if(!r.ok)throw new Error(r.data.error||`KB cloud sync failed (HTTP ${r.status}).`);
    const nextRev=Number(r.data.rev)||expectedRev+1;
    _revCache.set(blobKey,nextRev);
    try{if(typeof localStorage!=='undefined')localStorage.setItem(SUITE_VAULT_ACTIVE_KB_KEY,cleanId);}catch{}
    return {ok:true,kbId:cleanId,rev:nextRev,label:labelObj};
  }

  async function deleteKb(kbId){
    const s=_requireSession();
    const cleanId=suiteVaultSanitizeKbId(kbId);
    const r=await _apiFetch('/api/kb/'+encodeURIComponent(cleanId),{method:'DELETE',token:s.authTokenB64});
    if(r.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    if(!r.ok&&r.status!==404)throw new Error(r.data.error||`Could not delete KB (HTTP ${r.status}).`);
    _revCache.delete('kb:'+cleanId);
    return {ok:true,kbId:cleanId};
  }

  function _normalizeLedgerRecFallback(raw,kbKey){
    const maxStems=typeof GEN_LEDGER_MAX_STEMS==='number'?GEN_LEDGER_MAX_STEMS:60;
    const maxTitles=typeof GEN_LEDGER_MAX_TITLES==='number'?GEN_LEDGER_MAX_TITLES:40;
    const uniqLower=arr=>[...new Set((Array.isArray(arr)?arr:[]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean))];
    const uniqText=(arr,max)=>[...new Set((Array.isArray(arr)?arr:[]).map(x=>String(x||'').replace(/\s+/g,' ').trim()).filter(Boolean))].slice(-max);
    const r=(raw&&typeof raw==='object')?raw:{};
    const n=(r.nclex&&typeof r.nclex==='object')?r.nclex:{};
    const c=(r.cases&&typeof r.cases==='object')?r.cases:{};
    return{
      kbKey:String(kbKey||r.kbKey||''),
      updatedAt:Math.max(0,Number(r.updatedAt)||0),
      nclex:{factIds:uniqLower(n.factIds),topicIds:uniqLower(n.topicIds),stems:uniqText(n.stems,maxStems),runCount:Math.max(0,Math.floor(Number(n.runCount)||0)),questionCount:Math.max(0,Math.floor(Number(n.questionCount)||0))},
      cases:{factIds:uniqLower(c.factIds),topicIds:uniqLower(c.topicIds),titles:uniqText(c.titles,maxTitles),caseCount:Math.max(0,Math.floor(Number(c.caseCount)||0))},
    };
  }

  // v24.0: merge canonical {schemaVersion:1, byKb} generation ledger with Object.create(null) instead of {version:1, kbs}, which previously wiped local used-fact history on every cloud sync; gracefully tolerates legacy empty {version:1, kbs:{}} DO blobs.
  function _mergeLedgers(a,b){
    const byKb=Object.create(null);
    const maxStems=typeof GEN_LEDGER_MAX_STEMS==='number'?GEN_LEDGER_MAX_STEMS:60;
    const maxTitles=typeof GEN_LEDGER_MAX_TITLES==='number'?GEN_LEDGER_MAX_TITLES:40;
    const maxKbs=typeof GEN_LEDGER_MAX_KBS==='number'?GEN_LEDGER_MAX_KBS:10;
    const normRec=(v,k)=>typeof _genLedgerNormalizeRec==='function'?_genLedgerNormalizeRec(v,k):_normalizeLedgerRecFallback(v,k);
    const mergeSide=(src)=>{
      const map=(src&&src.byKb&&typeof src.byKb==='object')?src.byKb:{};
      for(const [k,v] of Object.entries(map)){
        if(!k||!v||typeof v!=='object'||k==='__proto__'||k==='constructor'||k==='prototype')continue;
        const norm=normRec(v,k);
        const dst=byKb[k];
        if(!dst){byKb[k]=norm;continue;}
        dst.updatedAt=Math.max(dst.updatedAt||0,norm.updatedAt||0);
        for(const kind of ['nclex','cases']){
          dst[kind].factIds=[...new Set([...dst[kind].factIds,...norm[kind].factIds])];
          dst[kind].topicIds=[...new Set([...dst[kind].topicIds,...norm[kind].topicIds])];
        }
        dst.nclex.stems=[...new Set([...dst.nclex.stems,...norm.nclex.stems])].slice(-maxStems);
        dst.nclex.runCount=Math.max(dst.nclex.runCount,norm.nclex.runCount);
        dst.nclex.questionCount=Math.max(dst.nclex.questionCount,norm.nclex.questionCount);
        dst.cases.titles=[...new Set([...dst.cases.titles,...norm.cases.titles])].slice(-maxTitles);
        dst.cases.caseCount=Math.max(dst.cases.caseCount,norm.cases.caseCount);
      }
    };
    mergeSide(a);mergeSide(b);
    const entries=Object.entries(byKb).filter(([,v])=>v&&((v.nclex&&(v.nclex.factIds.length||v.nclex.topicIds.length))||(v.cases&&(v.cases.factIds.length||v.cases.topicIds.length))));
    entries.sort((x,y)=>(y[1].updatedAt||0)-(x[1].updatedAt||0));
    const trimmed=Object.create(null);
    for(const [k,v] of entries.slice(0,maxKbs))trimmed[k]=v;
    // v25.1: union-merge cross-quarter baseline Anki cloze hash registry (preserving earliest quarter/metadata on collision, prototype-safe).
    const reg=Object.create(null);
    const mergeReg=(src)=>{
      const map=(src&&src.ankiRegistry&&typeof src.ankiRegistry==='object'&&!Array.isArray(src.ankiRegistry))?src.ankiRegistry:{};
      for(const [h,v] of Object.entries(map)){
        if(!h||!v||typeof v!=='object'||h==='__proto__'||h==='constructor'||h==='prototype')continue;
        const clean={
          quarter:String(v.quarter||'').slice(0,24),
          kbKey:String(v.kbKey||'').slice(0,64),
          concept:String(v.concept||'').slice(0,80),
          exportedAt:typeof v.exportedAt==='string'?v.exportedAt:'',
        };
        const prev=reg[h];
        if(!prev){reg[h]=clean;}
        else if(clean.exportedAt&&(!prev.exportedAt||clean.exportedAt<prev.exportedAt)){
          reg[h]={quarter:clean.quarter||prev.quarter,kbKey:clean.kbKey||prev.kbKey,concept:clean.concept||prev.concept,exportedAt:clean.exportedAt};
        }
      }
    };
    mergeReg(a);mergeReg(b);
    const maxReg=typeof GEN_LEDGER_MAX_ANKI_REGISTRY==='number'?GEN_LEDGER_MAX_ANKI_REGISTRY:5000;
    const regEntries=Object.entries(reg).sort((x,y)=>String(y[1].exportedAt||'').localeCompare(String(x[1].exportedAt||''))).slice(0,maxReg);
    if(regEntries.length){
      const trimmedReg=Object.create(null);
      for(const [h,v] of regEntries)trimmedReg[h]=v;
      return {schemaVersion:1,byKb:trimmed,ankiRegistry:trimmedReg};
    }
    return {schemaVersion:1,byKb:trimmed};
  }

  // v24.0: shared singleton PUT helper handling HTTP 401 session eviction, null-safe 409 conflict payload decryption, and single re-merge retry (removes dead loop scaffolding).
  async function _putEncryptedSingleton({endpoint,blobKey,label,expectedRev,mergedObj,reMerge,onApplied}){
    const s=_requireSession();
    const payload=await _encryptJson(mergedObj,s.encKey,blobKey);
    const put=await _apiFetch(endpoint,{method:'PUT',token:s.authTokenB64,body:{payload,expectedRev,encVer:2}});
    if(put.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    if(put.status===409&&put.data&&put.data.current){
      const rev2=Number(put.data.current.rev)||0;
      const latest=put.data.current.payload?await _decryptJson(put.data.current.payload,s.encKey,blobKey):null;
      const reMerged=reMerge(latest,mergedObj);
      if(typeof onApplied==='function')onApplied(reMerged);
      const rePayload=await _encryptJson(reMerged,s.encKey,blobKey);
      const put2=await _apiFetch(endpoint,{method:'PUT',token:s.authTokenB64,body:{payload:rePayload,expectedRev:rev2,encVer:2}});
      if(put2.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
      if(!put2.ok)throw new Error((put2.data&&put2.data.error)||`${label} sync failed on retry.`);
      return {ok:true,rev:Number(put2.data.rev)||rev2+1,value:reMerged};
    }
    if(!put.ok)throw new Error((put.data&&put.data.error)||`${label} sync failed (HTTP ${put.status}).`);
    return {ok:true,rev:Number(put.data.rev)||expectedRev+1,value:mergedObj};
  }

  async function syncLedger(localLedgerObj){
    const s=_requireSession();
    const blobKey='ledger:v1';
    const cur=await _apiFetch('/api/ledger',{token:s.authTokenB64});
    if(cur.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    // v25.1: fail closed on non-401 GET errors (429/500/503) instead of treating as empty rev 0, and skip redundant boot PUT when ledger is empty or unchanged.
    if(!cur.ok)throw Object.assign(new Error((cur.data&&cur.data.error)||`Ledger sync GET failed (HTTP ${cur.status}).`),{status:cur.status});
    let remoteObj=null,expectedRev=0;
    if(cur.data&&cur.data.payload){
      expectedRev=Number(cur.data.rev)||0;
      remoteObj=await _decryptJson(cur.data.payload,s.encKey,blobKey);
    }
    const merged=_mergeLedgers(remoteObj,localLedgerObj);
    const hasAny=Object.keys(merged.byKb||{}).length>0||Object.keys(merged.ankiRegistry||{}).length>0;
    if(!remoteObj&&!hasAny)return {ok:true,rev:expectedRev,ledger:merged};
    if(remoteObj&&JSON.stringify(merged)===JSON.stringify(_mergeLedgers(remoteObj,null))){
      return {ok:true,rev:expectedRev,ledger:merged};
    }
    const res=await _putEncryptedSingleton({
      endpoint:'/api/ledger',blobKey,label:'Ledger',expectedRev,mergedObj:merged,
      reMerge:(latest,curMerged)=>_mergeLedgers(latest,curMerged),
    });
    return {ok:true,rev:res.rev,ledger:res.value};
  }

  function collectSyncableSettings(){
    // Strict allowlist of non-secret settings — NEVER includes Gemini API key (suite_key) or NCLEX passphrase!
    const items={};
    if(typeof localStorage!=='undefined'){
      for(const k of SUITE_VAULT_SYNCABLE_LS_KEYS){
        try{
          const v=localStorage.getItem(k);
          if(v!==null&&v!=='')items[k]=v;
        }catch{}
      }
    }
    return {version:1,updatedAt:new Date().toISOString(),items};
  }

  function applySyncableSettings(settingsObj){
    const items=(settingsObj&&settingsObj.items&&typeof settingsObj.items==='object')?settingsObj.items:{};
    if(typeof localStorage==='undefined')return;
    for(const k of SUITE_VAULT_SYNCABLE_LS_KEYS){
      if(Object.prototype.hasOwnProperty.call(items,k)&&typeof items[k]==='string'){
        try{localStorage.setItem(k,items[k]);}catch{}
      }
    }
  }

  async function syncSettings(pushLocal=true){
    const s=_requireSession();
    const blobKey='settings:v1';
    const cur=await _apiFetch('/api/settings',{token:s.authTokenB64});
    if(cur.status===401)throw await _handleAuthExpired('Vault session expired. Unlock again.');
    // v25.1: fail closed on non-401 GET errors (429/500/503) so read-only boot syncSettings(false) never overwrites remote settings on 409 retry.
    if(!cur.ok)throw Object.assign(new Error((cur.data&&cur.data.error)||`Settings sync GET failed (HTTP ${cur.status}).`),{status:cur.status});
    let remoteObj=null,expectedRev=0;
    if(cur.data&&cur.data.payload){
      expectedRev=Number(cur.data.rev)||0;
      remoteObj=await _decryptJson(cur.data.payload,s.encKey,blobKey);
    }
    const localObj=collectSyncableSettings();
    // v24.0: when !pushLocal && !remoteObj on first login, seed from localObj.items instead of pushing an empty {} object (and skip empty PUT when both sides are empty).
    const remoteItems=(remoteObj&&remoteObj.items&&typeof remoteObj.items==='object')?remoteObj.items:null;
    const mergedItems=pushLocal
      ?{...(remoteItems||{}),...localObj.items}
      :(remoteItems?{...localObj.items,...remoteItems}:{...localObj.items});
    const merged={version:1,updatedAt:new Date().toISOString(),items:mergedItems};
    applySyncableSettings(merged);
    if(!pushLocal&&(remoteObj||!Object.keys(mergedItems).length))return {ok:true,rev:expectedRev,settings:merged};
    const res=await _putEncryptedSingleton({
      endpoint:'/api/settings',blobKey,label:'Settings',expectedRev,mergedObj:merged,
      reMerge:(latest)=>({version:1,updatedAt:new Date().toISOString(),items:pushLocal?{...((latest&&latest.items)||{}),...mergedItems}:{...mergedItems,...((latest&&latest.items)||{})}}),
      onApplied:applySyncableSettings,
    });
    return {ok:true,rev:res.rev,settings:res.value};
  }

  // v24.0: authenticated same-origin proxy to pinned NCLEX_PRO_ORIGIN so hosted PWA CSP connect-src never leaks the private NCLEX Pro Worker origin.
  async function nclexProxyFetch(apiPath,opts={}){
    const s=_requireSession();
    const cleanPath=String(apiPath||'');
    if(!cleanPath.startsWith('/api/'))throw new Error('Invalid NCLEX Pro proxy path.');
    const hdrs=new Headers(opts&&opts.headers?opts.headers:undefined);
    const nclexToken=hdrs.get('X-Vault-Token');
    if(nclexToken){
      hdrs.delete('X-Vault-Token');
      hdrs.set('X-Nclex-Vault-Token',nclexToken);
    }
    hdrs.set('X-Vault-Token',s.authTokenB64);
    const init={...opts,headers:hdrs,credentials:'same-origin',redirect:'error'};
    const res=await _fetchWithTimeout('/api/nclex-proxy'+cleanPath,init,SUITE_FETCH_TIMEOUT_MS);
    const proxySrc=res&&res.headers&&typeof res.headers.get==='function'?res.headers.get('X-Proxy-Source'):'';
    if(res&&res.status===401&&proxySrc==='suite-auth'){
      const err=await _handleAuthExpired('Study Suite vault session expired. Unlock Study Suite again.');
      err.proxySource='suite-auth';
      throw err;
    }
    return res;
  }

  async function lockVault(){
    _session=null;
    _revCache.clear();
    await _clearSessionIdb();
    // Wipe sessionStorage secrets (Gemini API key & NCLEX Pro passphrase)
    try{if(typeof sessionStorage!=='undefined'){sessionStorage.removeItem('suite_key');sessionStorage.removeItem('suite_nclex_pass');}}catch{}
    // Wipe local cached KB IndexedDB stores BEFORE deleteDatabase so open-tab blocks cannot leave stale data behind
    try{
      if(typeof indexedDB!=='undefined'){
        try{
          const openReq=indexedDB.open('latte-study-suite');
          const db=await new Promise((resolve)=>{
            let done=false;
            const finish=(v)=>{if(!done){done=true;resolve(v);}};
            const t=typeof setTimeout==='function'?setTimeout(()=>finish(null),500):null;
            const wrap=(v)=>{if(t!=null&&typeof clearTimeout==='function')clearTimeout(t);finish(v);};
            if(!openReq){wrap(null);return;}
            openReq.onsuccess=()=>wrap(openReq.result||null);
            openReq.onerror=()=>wrap(null);
            openReq.onblocked=()=>wrap(null);
          });
          if(db){
            try{
              const names=db.objectStoreNames?Array.from(db.objectStoreNames):[];
              if(names.length&&typeof db.transaction==='function'){
                await new Promise((resolve)=>{
                  let done=false;
                  const finish=()=>{if(!done){done=true;resolve();}};
                  const t=typeof setTimeout==='function'?setTimeout(finish,500):null;
                  const wrap=()=>{if(t!=null&&typeof clearTimeout==='function')clearTimeout(t);finish();};
                  try{
                    const tx=db.transaction(names,'readwrite');
                    for(const sn of names){try{tx.objectStore(sn).clear();}catch{}}
                    tx.oncomplete=wrap;tx.onerror=wrap;tx.onabort=wrap;
                  }catch{wrap();}
                });
              }
            }finally{try{if(typeof db.close==='function')db.close();}catch{}}
          }
        }catch{}
        await new Promise((resolve)=>{
          let done=false;
          const finish=()=>{if(!done){done=true;resolve();}};
          const timer=typeof setTimeout==='function'?setTimeout(finish,1000):null;
          const wrap=()=>{if(timer!=null&&typeof clearTimeout==='function')clearTimeout(timer);finish();};
          const req=indexedDB.deleteDatabase('latte-study-suite');
          if(!req){wrap();return;}
          req.onsuccess=wrap;req.onerror=wrap;req.onblocked=wrap;
        });
      }
    }catch{}
    try{
      if(typeof localStorage!=='undefined'){
        const extraRecovery=[];
        if(typeof localStorage.length==='number'&&typeof localStorage.key==='function'){
          for(let i=0;i<localStorage.length;i++){
            const k=localStorage.key(i);
            if(typeof k==='string'&&k.startsWith('latte_recovery-'))extraRecovery.push(k);
          }
        }else{
          for(const k of Object.keys(localStorage||{}))if(k.startsWith('latte_recovery-'))extraRecovery.push(k);
        }
        for(const k of [...SUITE_VAULT_SYNCABLE_LS_KEYS,SUITE_VAULT_ACTIVE_KB_KEY,'latte_gen_fact_ledger_v1','latte_knowledge_snapshot_v2','latte_knowledge_base_v1',...extraRecovery]){
          localStorage.removeItem(k);
        }
      }
    }catch{}
    if(typeof nclexProClearVaultKeyCache==='function')nclexProClearVaultKeyCache();
    return {locked:true};
  }

  return {
    isHostedMode:suiteVaultIsHostedMode,
    isUnlocked:()=>Boolean(_session),
    getNclexProOrigin:()=>_session?_session.nclexProOrigin:'',
    onAuthExpired,
    fetchMeta,
    tryResumeSession,
    unlockWithPassphrase,
    listKbs,
    pullKb,
    pushKb,
    deleteKb,
    syncLedger,
    syncSettings,
    collectSyncableSettings,
    applySyncableSettings,
    nclexProxyFetch,
    lockVault,
  };
})();
