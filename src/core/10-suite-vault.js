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
const SUITE_VAULT_SYNCABLE_LS_KEYS=Object.freeze([
  'latte_model_settings_v2',
  'latte_tool_profiles_v1',
  'latte_gizmo_import_prompt_v1',
  'suite_nclex_url',
  'latte_course_brief_v1',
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
  let _session=null; // { authTokenB64, encKey, meta, nclexProOrigin }
  const _revCache=new Map(); // blobKey -> rev

  function _b64ToBytes(b64){
    const bin=atob(String(b64||''));
    const out=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
    return out;
  }
  function _bytesToB64(bytes){
    let bin='';
    const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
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

  async function _encryptJson(obj,encKey,blobKey){
    const raw=new TextEncoder().encode(JSON.stringify(obj));
    const gz=await _gzipBytes(raw);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=new TextEncoder().encode(SUITE_VAULT_AAD_PREFIX+blobKey);
    const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},encKey,gz));
    return _bytesToB64(_concatU8(iv,ct));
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
    const authBits=await crypto.subtle.deriveBits(
      {name:'PBKDF2',salt:_concatU8(new TextEncoder().encode(SUITE_VAULT_AUTH_PREFIX),authSalt),iterations:iters,hash:'SHA-256'},
      baseKey,256
    );
    const authTokenB64=_bytesToB64(new Uint8Array(authBits));
    const encKey=await crypto.subtle.deriveKey(
      {name:'PBKDF2',salt:_concatU8(new TextEncoder().encode(SUITE_VAULT_ENC_PREFIX),encSalt),iterations:iters,hash:'SHA-256'},
      baseKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
    );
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

  async function _apiFetch(pathname,{method='GET',body=null,token=null}={}){
    const headers={'Accept':'application/json'};
    if(token)headers['X-Vault-Token']=token;
    if(body!==null)headers['Content-Type']='application/json';
    const res=await fetch(pathname,{method,headers,body:body!==null?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store'});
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
    if(cfg.status===401)throw new Error('Incorrect Study Suite passphrase.');
    if(cfg.status===429)throw new Error(cfg.data.error||'Too many failed attempts. Please wait and retry.');
    if(cfg.status===503)throw new Error('Study Suite vault is not initialized yet. Run set_passphrase.mjs first.');
    if(!cfg.ok)throw new Error(cfg.data.error||`Vault verification failed (HTTP ${cfg.status}).`);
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

  async function tryResumeSession(){
    const meta=await fetchMeta();
    if(!meta.initialized)return {status:'uninitialized',meta};
    const saved=await _loadSessionFromIdb();
    if(!saved||!saved.meta||saved.meta.authSalt!==meta.authSalt||saved.meta.encSalt!==meta.encSalt){
      if(saved)await _clearSessionIdb();
      return {status:'locked',meta};
    }
    try{
      const out=await _verifyAndFinalizeSession(saved.authTokenB64,saved.encKey,meta);
      return {status:'unlocked',meta,nclexProOrigin:out.nclexProOrigin};
    }catch{
      await _clearSessionIdb();
      return {status:'locked',meta};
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
    if(r.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired. Unlock again.');}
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
    if(r.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired.');}
    if(!r.ok)throw new Error(r.data.error||`Could not fetch KB (HTTP ${r.status}).`);
    _revCache.set('kb:'+cleanId,Number(r.data.rev)||0);
    const decrypted=await _decryptJson(r.data.payload,s.encKey,'kb:'+cleanId);
    return {kbId:cleanId,rev:Number(r.data.rev)||0,updatedAt:r.data.updatedAt||'',kb:decrypted};
  }

  async function pushKb(kb,kbIdOverride){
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
    const payload=await _encryptJson(kb,s.encKey,blobKey);
    if(payload.length>SUITE_VAULT_MAX_UPLOAD_BYTES)throw new Error('Encrypted KB exceeds 16 MB cloud sync cap.');
    const labelEnc=await _encryptJson(labelObj,s.encKey,'kb_label:'+cleanId);
    let expectedRev=_revCache.has(blobKey)?_revCache.get(blobKey):0;
    for(let attempt=0;attempt<2;attempt++){
      const r=await _apiFetch('/api/kb/'+encodeURIComponent(cleanId),{
        method:'PUT',token:s.authTokenB64,body:{payload,labelEnc,expectedRev,encVer:2},
      });
      if(r.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired.');}
      if(r.status===409&&r.data&&r.data.current&&attempt===0){
        expectedRev=Number(r.data.current.rev)||0;
        _revCache.set(blobKey,expectedRev);
        continue;
      }
      if(!r.ok)throw new Error(r.data.error||`KB cloud sync failed (HTTP ${r.status}).`);
      const nextRev=Number(r.data.rev)||expectedRev+1;
      _revCache.set(blobKey,nextRev);
      try{if(typeof localStorage!=='undefined')localStorage.setItem(SUITE_VAULT_ACTIVE_KB_KEY,cleanId);}catch{}
      return {ok:true,kbId:cleanId,rev:nextRev,label:labelObj};
    }
    throw new Error('KB cloud sync conflict persisted after retry.');
  }

  async function deleteKb(kbId){
    const s=_requireSession();
    const cleanId=suiteVaultSanitizeKbId(kbId);
    const r=await _apiFetch('/api/kb/'+encodeURIComponent(cleanId),{method:'DELETE',token:s.authTokenB64});
    if(r.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired.');}
    if(!r.ok&&r.status!==404)throw new Error(r.data.error||`Could not delete KB (HTTP ${r.status}).`);
    _revCache.delete('kb:'+cleanId);
    return {ok:true,kbId:cleanId};
  }

  function _mergeLedgers(a,b){
    const out={version:1,kbs:{}};
    const mergeSide=(src)=>{
      const kbs=(src&&src.kbs&&typeof src.kbs==='object')?src.kbs:{};
      for(const [k,v] of Object.entries(kbs)){
        if(!v||typeof v!=='object'||k==='__proto__'||k==='constructor'||k==='prototype')continue;
        const dst=out.kbs[k]||(out.kbs[k]={facts:[],topics:[],runs:[]});
        const fSet=new Set([...(dst.facts||[]),...(Array.isArray(v.facts)?v.facts:[])]);
        const tSet=new Set([...(dst.topics||[]),...(Array.isArray(v.topics)?v.topics:[])]);
        dst.facts=[...fSet];dst.topics=[...tSet];
        const byId=new Map();
        for(const run of [...(dst.runs||[]),...(Array.isArray(v.runs)?v.runs:[])]){
          if(run&&typeof run==='object')byId.set(String(run.id||run.ts||JSON.stringify(run)),run);
        }
        dst.runs=[...byId.values()].slice(-200);
      }
    };
    mergeSide(a);mergeSide(b);
    return out;
  }

  async function syncLedger(localLedgerObj){
    const s=_requireSession();
    const blobKey='ledger:v1';
    const cur=await _apiFetch('/api/ledger',{token:s.authTokenB64});
    if(cur.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired.');}
    let remoteObj=null,expectedRev=0;
    if(cur.ok&&cur.data&&cur.data.payload){
      expectedRev=Number(cur.data.rev)||0;
      remoteObj=await _decryptJson(cur.data.payload,s.encKey,blobKey);
    }
    const merged=_mergeLedgers(remoteObj,localLedgerObj);
    const payload=await _encryptJson(merged,s.encKey,blobKey);
    for(let attempt=0;attempt<2;attempt++){
      const put=await _apiFetch('/api/ledger',{method:'PUT',token:s.authTokenB64,body:{payload,expectedRev,encVer:2}});
      if(put.status===409&&put.data&&put.data.current&&attempt===0){
        expectedRev=Number(put.data.current.rev)||0;
        const latest=await _decryptJson(put.data.current.payload,s.encKey,blobKey);
        const reMerged=_mergeLedgers(latest,merged);
        const rePayload=await _encryptJson(reMerged,s.encKey,blobKey);
        const put2=await _apiFetch('/api/ledger',{method:'PUT',token:s.authTokenB64,body:{payload:rePayload,expectedRev,encVer:2}});
        if(!put2.ok)throw new Error(put2.data.error||'Ledger sync failed on retry.');
        return {ok:true,rev:Number(put2.data.rev)||expectedRev+1,ledger:reMerged};
      }
      if(!put.ok)throw new Error(put.data.error||`Ledger sync failed (HTTP ${put.status}).`);
      return {ok:true,rev:Number(put.data.rev)||expectedRev+1,ledger:merged};
    }
    return {ok:true,rev:expectedRev,ledger:merged};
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
    if(cur.status===401){_session=null;await _clearSessionIdb();throw new Error('Vault session expired.');}
    let remoteObj=null,expectedRev=0;
    if(cur.ok&&cur.data&&cur.data.payload){
      expectedRev=Number(cur.data.rev)||0;
      remoteObj=await _decryptJson(cur.data.payload,s.encKey,blobKey);
    }
    const localObj=collectSyncableSettings();
    const mergedItems={...(remoteObj&&remoteObj.items||{}),...(pushLocal?localObj.items:{})};
    if(!pushLocal&&remoteObj&&remoteObj.items){
      for(const k of SUITE_VAULT_SYNCABLE_LS_KEYS){
        if(!Object.prototype.hasOwnProperty.call(mergedItems,k)&&Object.prototype.hasOwnProperty.call(localObj.items,k)){
          mergedItems[k]=localObj.items[k];
        }
      }
    }
    const merged={version:1,updatedAt:new Date().toISOString(),items:mergedItems};
    applySyncableSettings(merged);
    if(!pushLocal&&remoteObj)return {ok:true,rev:expectedRev,settings:merged};
    const payload=await _encryptJson(merged,s.encKey,blobKey);
    const put=await _apiFetch('/api/settings',{method:'PUT',token:s.authTokenB64,body:{payload,expectedRev,encVer:2}});
    if(put.status===409&&put.data&&put.data.current){
      const rev2=Number(put.data.current.rev)||0;
      const latest=await _decryptJson(put.data.current.payload,s.encKey,blobKey);
      const reMerged={version:1,updatedAt:new Date().toISOString(),items:{...(latest&&latest.items||{}),...mergedItems}};
      applySyncableSettings(reMerged);
      const put2=await _apiFetch('/api/settings',{method:'PUT',token:s.authTokenB64,body:{payload:await _encryptJson(reMerged,s.encKey,blobKey),expectedRev:rev2,encVer:2}});
      if(!put2.ok)throw new Error(put2.data.error||'Settings sync failed on retry.');
      return {ok:true,rev:Number(put2.data.rev)||rev2+1,settings:reMerged};
    }
    if(!put.ok)throw new Error(put.data.error||`Settings sync failed (HTTP ${put.status}).`);
    return {ok:true,rev:Number(put.data.rev)||expectedRev+1,settings:merged};
  }

  async function lockVault(){
    _session=null;
    _revCache.clear();
    await _clearSessionIdb();
    // Wipe sessionStorage secrets (Gemini API key & NCLEX Pro passphrase)
    try{if(typeof sessionStorage!=='undefined'){sessionStorage.removeItem('suite_key');sessionStorage.removeItem('suite_nclex_pass');}}catch{}
    // Wipe local cached KB IndexedDB & non-secret cached localStorage copies so shared devices stay clean
    try{if(typeof indexedDB!=='undefined')indexedDB.deleteDatabase('latte-study-suite');}catch{}
    try{
      if(typeof localStorage!=='undefined'){
        for(const k of [...SUITE_VAULT_SYNCABLE_LS_KEYS,SUITE_VAULT_ACTIVE_KB_KEY,'latte_gen_fact_ledger_v1','latte_knowledge_snapshot_v2','latte_knowledge_base_v1']){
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
    lockVault,
  };
})();
