const NCLEX_PRO_DEFAULT_URL='';
const NCLEX_PRO_URL_KEY='suite_nclex_url';
const NCLEX_PRO_TIMEOUT_MS=30000;
const NCLEX_PRO_MAX_IMPORT_BYTES=25*1024*1024;
const NCLEX_PRO_LEGACY_TOMBSTONE_TS='1970-01-01T00:00:00.000Z';

function nclexProNormalizeUrl(raw){
  const s=String(raw||'').trim();
  if(!s)return '';
  let parsed;
  try{parsed=new URL(s);}catch{throw new Error('Invalid NCLEX Pro Vault URL. Enter a full https:// origin (for example https://your-vault.workers.dev).');}
  if(parsed.username||parsed.password)throw new Error('NCLEX Pro Vault URL must not include embedded credentials.');
  const isLocal=parsed.protocol==='http:'&&(parsed.hostname==='localhost'||parsed.hostname==='127.0.0.1'||parsed.hostname==='[::1]');
  if(parsed.protocol!=='https:'&&!isLocal)throw new Error('Blocked untrusted NCLEX Pro sync origin: '+parsed.origin+' (HTTPS required).');
  return parsed.origin;
}
function nclexProLoadUrl(storage){
  try{
    const st=storage||(typeof localStorage!=='undefined'?localStorage:null);
    const raw=st?st.getItem(NCLEX_PRO_URL_KEY):'';
    return raw?nclexProNormalizeUrl(raw):'';
  }catch{return '';}
}
function nclexProSaveUrl(raw,storage){
  const st=storage||(typeof localStorage!=='undefined'?localStorage:null);
  const trimmed=String(raw||'').trim();
  if(!trimmed){try{st&&st.removeItem(NCLEX_PRO_URL_KEY);}catch{}return '';}
  const normalized=nclexProNormalizeUrl(trimmed);
  try{st&&st.setItem(NCLEX_PRO_URL_KEY,normalized);}catch{}
  return normalized;
}

function nclexProHashId(str){
  let h=2166136261;
  const s=String(str||'');
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return 'ai_'+(h>>>0).toString(16).padStart(8,'0');
}
function nclexProInferDomain(text){
  const t=String(text||'').toLowerCase();
  if(/\b(delegate|uap|lpn|priorit|triage|first\s+client|assess\s+first|ethics|informed\s+consent|advance\s+directive|hipaa|handoff|sbar)\b/.test(t))return 'management';
  if(/\b(isolation|precaution|droplet|airborne|contact|fall\s+risk|restraint|fire|race|pass|infection\s+control|sterile|needle|error|incident)\b/.test(t))return 'safety';
  if(/\b(medication|mg|mcg|units?|dose|infusion|ml\/hr|gtt|adverse\s+effect|side\s+effect|antidote|toxicity|contraindicat|beta[- ]blocker|diuretic|insulin|heparin|warfarin|digoxin|lithium|vancomycin|opioid|antibiotic)\b/.test(t))return 'pharmacology';
  if(/\b(pregnant|prenatal|postpartum|newborn|neonate|pediatric|milestone|vaccine|immuniz|screen|aging|health\s+promotion|smoking\s+cessation)\b/.test(t))return 'health';
  if(/\b(depress|suicid|schizophren|bipolar|anxiety|panic|grief|therapeutic\s+communication|delusion|hallucination|substance|withdrawal|abuse|coping)\b/.test(t))return 'psychosocial';
  if(/\b(lab|abg|potassium|sodium|troponin|creatinine|bun|inr|aptt|ecg|ekg|telemetry|diagnostic|colonoscopy|biopsy|catheteriz|post[- ]?op|complication|hemorrhage)\b/.test(t))return 'reduction';
  if(/\b(nutrition|mobility|crutch|cane|walker|sleep|hygiene|pain\s+scale|positioning|pressure\s+injury|ostomy|tube\s+feeding|foley)\b/.test(t))return 'basic';
  return 'physio';
}
function nclexProKbTagLookup(kb,text,fallbackConcepts=[],fallbackConditions=[]){
  const hay=String(text||'').toLowerCase();
  const cOut=new Set((fallbackConcepts||[]).map(x=>String(x||'').trim()).filter(Boolean));
  const kOut=new Set((fallbackConditions||[]).map(x=>String(x||'').trim()).filter(Boolean));
  const conds=(kb&&Array.isArray(kb.conditions))?kb.conditions:[];
  for(const c of conds){
    if(!c||!c.name)continue;
    const names=[c.name,...(c.aliases||[])].filter(Boolean);
    if(names.some(n=>n.length>=3&&hay.includes(String(n).toLowerCase()))){
      if(c.entryRole==='concept')cOut.add(String(c.name).trim());
      else kOut.add(String(c.name).trim());
      if(c.concept)cOut.add(String(c.concept).trim());
    }
  }
  if(!cOut.size&&kb&&kb.metadata&&Array.isArray(kb.metadata.concepts)){
    for(const cn of kb.metadata.concepts)if(cn)cOut.add(String(cn).trim());
  }
  return{conceptNames:[...cOut],conditionNames:[...kOut]};
}
// v22.5 (#8): build a self-contained KB metadata & fact lookup so NCLEX Pro Question, Case Study, and Anki Flashcard
// Shared P-LATE bucket canonicalizer used across KB meta, Study Graph compiler, Weak-Tag Prescription & Case category rollups.
function nclexProCanonBucket(bOrFact,opts={}){
  const isObj=Boolean(bOrFact&&typeof bOrFact==='object');
  const raw=isObj?bOrFact.latteBucket:bOrFact;
  if(isObj&&raw==='Assess'&&typeof kbResolveLegacyAssessBucket==='function'){
    return kbResolveLegacyAssessBucket(bOrFact,Boolean(opts.isMed)).bucket;
  }
  const s=String(raw||'').trim();
  const k=s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
  if(k==='patho'||k==='briefpatho'||k==='brief patho')return'Patho';
  if(k==='look')return'Look';
  if(k==='analyze'||k==='tests'||k==='assess')return'Analyze';
  if(k==='treat'||k==='treatments')return'Treat';
  if(k==='educate')return'Educate';
  if(opts.preserveUnknown&&s)return s;
  return opts.fallback!==undefined?opts.fallback:'';
}
// converters stamp identical kbKey, examKey, factIds, P-LATE buckets, and trap tags for bidirectional remediation on the site.
function nclexProKbMeta(kb){
  const course=String((kb&&kb.metadata&&kb.metadata.course)||'').trim();
  const exam=String((kb&&kb.metadata&&kb.metadata.exam)||'').trim();
  const quarter=typeof kbNormalizeQuarter==='function'?kbNormalizeQuarter(kb&&kb.metadata&&kb.metadata.quarter):String((kb&&kb.metadata&&kb.metadata.quarter)||'').trim();
  const acuityTier=typeof kbNormalizeAcuityTier==='function'?kbNormalizeAcuityTier(kb&&kb.metadata&&kb.metadata.acuityTier):String((kb&&kb.metadata&&kb.metadata.acuityTier)||'').trim();
  const examBlock=typeof kbNormalizeExamBlock==='function'?kbNormalizeExamBlock(kb&&kb.metadata&&kb.metadata.examBlock):String((kb&&kb.metadata&&kb.metadata.examBlock)||'').trim();
  const examKey=[course,exam].filter(Boolean).join(' · ');
  // v24.0: honor kbResolveLegacyAssessBucket via shared nclexProCanonBucket and read kbFactView so standalone entities inherit inferred concepts.
  const factMap=new Map(),condByNorm=new Map(),conceptByNorm=new Map();
  const normSlug=s=>String(s||'').replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
  const view=kb&&typeof kbFactView==='function'?kbFactView(kb):null;
  const groups=[];
  if(view&&Array.isArray(view.conditions))groups.push(...view.conditions);
  else{
    if(kb&&Array.isArray(kb.conditions))groups.push(...kb.conditions);
    for(const col of ['medications','diagnostics','scoringTools']){
      if(kb&&Array.isArray(kb[col]))for(const e of kb[col])if(e)groups.push(e);
    }
  }
  let totalFacts=0,lastId='';
  const sigParts=[];
  for(const g of groups){
    if(!g)continue;
    const isMed=g.entityKind==='medication';
    const gName=String(g.name||'').trim();
    const gConcept=String(g.entryRole==='concept'?g.name:(g.concept||'')).trim();
    if(gName){
      if(g.entryRole==='concept')conceptByNorm.set(normSlug(gName),gName);
      else condByNorm.set(normSlug(gName),gName);
    }
    for(const al of (g.aliases||[]))if(al&&gName&&g.entryRole!=='concept')condByNorm.set(normSlug(al),gName);
    if(gConcept)conceptByNorm.set(normSlug(gConcept),gConcept);
    const ids=[];
    for(const f of (g.facts||[])){
      if(!f||!f.id)continue;
      const fid=String(f.id).trim().toLowerCase();
      ids.push(fid);
      factMap.set(fid,{
        id:fid,
        tier:Number(f.tier)||1,
        bucket:nclexProCanonBucket(f,{isMed,preserveUnknown:true}),
        trapRole:f.trapRole?String(f.trapRole).trim():'',
        clinicalLayer:f.clinicalLayer==='bridge'?'bridge':'rn',
        conditionName:g.entryRole==='concept'?'':gName,
        conceptName:gConcept,
      });
    }
    if(ids.length){
      totalFacts+=ids.length;
      lastId=ids[ids.length-1];
      sigParts.push(String(g.id||gName||'').toLowerCase()+':'+ids.length+':'+ids[0]+':'+lastId);
    }
  }
  if(kb&&kb.metadata&&Array.isArray(kb.metadata.concepts)){
    for(const cn of kb.metadata.concepts)if(cn)conceptByNorm.set(normSlug(cn),String(cn).trim());
  }
  const kbKey=typeof genLedgerKbKey==='function'&&kb?genLedgerKbKey(kb):(totalFacts?nclexProHashId(sigParts.join('|')+'#'+totalFacts):'');
  const resolveFactMeta=rawIds=>{
    const fids=[],buckets=new Set(),traps=new Set(),conds=new Set(),concepts=new Set();
    let bestTier=0,hasRn=false,hasBridge=false;
    for(const raw of (rawIds||[])){
      const id=String(raw||'').trim().toLowerCase();
      if(!id||fids.includes(id))continue;
      fids.push(id);
      const m=factMap.get(id);
      if(m){
        if(m.bucket)buckets.add(m.bucket);
        if(m.trapRole)traps.add(m.trapRole);
        if(m.conditionName)conds.add(m.conditionName);
        if(m.conceptName)concepts.add(m.conceptName);
        if(m.clinicalLayer==='bridge')hasBridge=true;else hasRn=true;
        if(!bestTier||m.tier<bestTier)bestTier=m.tier;
      }
    }
    return{factIds:fids,plateBuckets:[...buckets],trapRoles:[...traps],conditionNames:[...conds],conceptNames:[...concepts],tier:bestTier||0,clinicalLayer:hasBridge&&!hasRn?'bridge':'rn'};
  };
  const bridges=typeof kbDeriveConceptBridges==='function'&&kb?kbDeriveConceptBridges(kb):[];
  const resolveBridgeIds=(conditionNames=[],conceptNames=[],factIds=[])=>{
    if(!bridges.length)return[];
    const condNorms=new Set((conditionNames||[]).map(normSlug).filter(Boolean));
    const concNorms=new Set((conceptNames||[]).map(normSlug).filter(Boolean));
    const fidSet=new Set((factIds||[]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean));
    const out=[];
    for(const br of bridges){
      const trigNorm=normSlug(br.triggerExemplarName||'');
      const hitTrigger=trigNorm&&condNorms.has(trigNorm);
      const hitPair=concNorms.has(normSlug(br.sourceConcept))&&concNorms.has(normSlug(br.targetConcept));
      const hitFact=fidSet.size>0&&((br.mechanismFactIds||[]).some(id=>fidSet.has(String(id).toLowerCase()))||(br.slopeRedFlagFactIds||[]).some(id=>fidSet.has(String(id).toLowerCase())));
      if(hitTrigger||hitPair||hitFact)out.push(br.bridgeId);
    }
    return out;
  };
  return{course,exam,quarter,acuityTier,examBlock,examKey,kbKey,factMap,condByNorm,conceptByNorm,normSlug,resolveFactMeta,bridges,resolveBridgeIds};
}
// v23.2 + v24.0: canonical trap-tag normalizer shared across Questions, Cases, Anki Flashcards, and FSRS Prescription analytics.
const NCLEX_PRO_TRAP_TAG_MAP=Object.freeze(Object.assign(Object.create(null),{'twin-cue':'TwinContrast','twin-rx-opposite':'TwinContrast','twincontrast':'TwinContrast','trend-slope':'TrendSlope','trendslope':'TrendSlope','pseudo-improvement':'PseudoImprovement','pseudoimprovement':'PseudoImprovement','therapy-overshoot':'TherapyOvershoot','therapyovershoot':'TherapyOvershoot','bedside-first':'BedsideFirst','first-action':'BedsideFirst','bedsidefirst':'BedsideFirst','ordered-escalation':'OrderedEscalation','orderedescalation':'OrderedEscalation','hold-triangle':'HoldTriangle','holdtriangle':'HoldTriangle','dynamic-monitor':'DynamicMonitor','dynamicmonitor':'DynamicMonitor','never-click':'NeverClick','neverclick':'NeverClick'}));
function nclexProCanonTrapTag(raw){
  const s=String(raw||'').trim().replace(/^Trap::/i,'');
  if(!s)return'';
  const low=s.toLowerCase();
  if(Object.prototype.hasOwnProperty.call(NCLEX_PRO_TRAP_TAG_MAP,low))return NCLEX_PRO_TRAP_TAG_MAP[low];
  const compact=low.replace(/[^a-z0-9]/g,'');
  if(Object.prototype.hasOwnProperty.call(NCLEX_PRO_TRAP_TAG_MAP,compact))return NCLEX_PRO_TRAP_TAG_MAP[compact];
  return s;
}
function nclexProComposeTags({tier=0,conceptNames=[],conditionNames=[],plateBuckets=[],trapRoles=[],clinicalLayer='rn',course='',exam='',cjmm='',extraTags=[]}={}){
  const slug=s=>String(s||'').trim().replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
  const out=[],seen=new Set();
  const add=tg=>{const clean=String(tg||'').trim();if(!clean)return;const lo=clean.toLowerCase();if(!seen.has(lo)){seen.add(lo);out.push(clean);}};
  for(const tg of (Array.isArray(extraTags)?extraTags:[]))add(tg);
  if(tier>=1&&tier<=3)add('Tier::'+tier);
  add(clinicalLayer==='bridge'?'Layer::NPBridge':'Layer::RNCore');
  for(const cn of (Array.isArray(conceptNames)?conceptNames:[])){const s=slug(cn);if(s)add('Concept::'+s);}
  for(const kn of (Array.isArray(conditionNames)?conditionNames:[])){const s=slug(kn);if(s)add('Condition::'+s);}
  for(const bk of (Array.isArray(plateBuckets)?plateBuckets:[])){const s=slug(bk);if(s)add('Nursing::PLATE::'+s);}
  for(const tr of (Array.isArray(trapRoles)?trapRoles:[])){
    const raw=String(tr||'').trim();if(!raw)continue;
    const mapped=NCLEX_PRO_TRAP_TAG_MAP[raw.toLowerCase()]||slug(raw);
    if(mapped)add('Trap::'+mapped);
  }
  if(cjmm){const s=slug(cjmm);if(s)add('CJMM::'+s);}
  const srcSlug=[course,exam].map(slug).filter(Boolean).join('_');
  if(srcSlug)add('Source::Suite::'+srcSlug);
  return out;
}
// v24.0: shared PART 1 C# / fact-N mapper for both nclexProConvertWorksheet and ngWorksheetExportJson.
function ngBuildQuestionFactMap(batches){
  const qFactMap=new Map();
  let cumNum=0;
  for(const b of (Array.isArray(batches)?batches:[])){
    if(!b)continue;
    const cMap=new Map();
    for(const line of String(b.p1||'').split(/\r?\n/)){
      const cm=line.match(/^\s*(C\d+)\b/i);
      if(!cm)continue;
      const fids=[...line.matchAll(/\bfact-\d+\b/gi)].map(m=>m[0].toLowerCase());
      if(fids.length)cMap.set(cm[1].toUpperCase(),fids);
    }
    const bQs=ngSplitNumbered(b.p3||''),bKs=new Map(ngSplitNumbered(b.p4||'').map(x=>[x.num,x.text||'']));
    const p2Lines=String(b.p2||'').split(/\r?\n/);
    for(const bq of bQs){
      cumNum++;
      const kTxt=bKs.get(bq.num)||'';
      const p2Hit=p2Lines.filter(l=>new RegExp('^\\s*Q?'+bq.num+'\\b','i').test(l)).join(' ');
      const blob=bq.text+'\n'+kTxt+'\n'+p2Hit;
      const refs=typeof ngExplicitReferences==='function'
        ? ngExplicitReferences(blob)
        : (()=>{
            const out=new Set();
            for(const m of blob.matchAll(/\bfact-[a-z0-9_-]+\b/gi))out.add(m[0].toLowerCase());
            const re=/\b(?:sources?\s*:|cites?\b)\s*\[?\s*((?:C\d+|fact-[a-z0-9_-]+)(?:(?:\s*(?:,|;|\/|&|\band\b)\s*|\s+)(?:C\d+|fact-[a-z0-9_-]+))*)/gi;
            for(const m of blob.matchAll(re))for(const r of m[1].matchAll(/C\d+|fact-[a-z0-9_-]+/gi))out.add(/^c/i.test(r[0])?r[0].toUpperCase():r[0].toLowerCase());
            return out;
          })();
      const ids=new Set();
      for(const ref of refs){
        if(ref.startsWith('fact-'))ids.add(ref);
        else{
          const mapped=cMap.get(ref);
          if(mapped)for(const fid of mapped)ids.add(fid);
        }
      }
      if(ids.size)qFactMap.set(cumNum,[...ids]);
    }
  }
  return qFactMap;
}

function nclexProConvertWorksheet(ws,batches,kb,opts={}){
  const km=nclexProKbMeta(kb);
  const metaCourse=km.course,metaExam=km.exam;
  const defaultName=[metaCourse,metaExam].filter(Boolean).join(' · ')||'NCLEX Study Suite Worksheet';
  const setName=String(opts.setName||defaultName).trim();
  const createdAt=new Date().toISOString();
  const setId='set_ws_'+nclexProHashId(setName+'|'+(km.kbKey||[metaCourse,metaExam].filter(Boolean).join('|'))).slice(3);
  const qBlocks=ngSplitNumbered((ws&&Array.isArray(ws.questions)?ws.questions:[]).join('\n\n'));
  const aBlocks=ngSplitNumbered((ws&&Array.isArray(ws.answers)?ws.answers:[]).join('\n\n'));
  const keyMap=new Map(aBlocks.map(b=>[b.num,ngParseKeyItem(b)]));
  const fbConcepts=Array.isArray(opts.concepts)?opts.concepts:[];
  const fbConditions=Array.isArray(opts.conditions)?opts.conditions:[];
  // v22.5 (#8): map worksheet batch question numbers + PART 1 C# concept rows to exact KB factIds so NCLEX Pro links questions <-> Anki flashcards 1-to-1.
  const qFactMap=ngBuildQuestionFactMap(batches);
  const items=[];
  let skipped=0;

  for(const qb of qBlocks){
    const parsed=ngParseItem(qb);
    const key=keyMap.get(qb.num);
    if(!parsed||!parsed.stem||!key){skipped++;continue;}
    const stratM=String(key.raw||'').match(/^[ \t]*Strategy:[ \t]*([^\n]+)/im);
    const tip=stratM?stratM[1].trim():'';
    const ratLines=(key.rationales||[]).map(r=>`${r.kind==='correct'?'✓':'✗'} ${r.label}. ${ngRationaleText(r.text)}`);
    const rat=ratLines.length?ratLines.join('\n'):ngRationaleText(key.answerBody||key.answer||'');
    const inlineIds=[...(String(qb.text||'')+'\n'+String(key.raw||'')).matchAll(/\bfact-\d+\b/gi)].map(m=>m[0].toLowerCase());
    const fm=km.resolveFactMeta([...(qFactMap.get(qb.num)||[]),...inlineIds]);
    const tags=nclexProKbTagLookup(kb,parsed.stem+' '+rat+' '+String(key.raw||''),[...fbConcepts,...fm.conceptNames],[...fbConditions,...fm.conditionNames]);
    const isPri=/\b(first|priority|immediately|most important|delegate|assess first)\b/i.test(parsed.stem);
    const itemTier=key.tier||fm.tier||1;
    const baseB=itemTier===1?0.55:itemTier===2?0.2:itemTier===3?-0.2:0.25;
    let t='mcq',optsArr=[],cor=0,unit='';

    if(parsed.type==='MCQ'&&parsed.options.length>=2){
      t='mcq';
      optsArr=parsed.options.map(o=>o.text);
      const labels=ngAnswerLabels(key.answer);
      const ci=labels.length?parsed.options.findIndex(o=>o.label.toUpperCase()===labels[0]):-1;
      if(ci<0){skipped++;continue;}
      cor=ci;
    }else if(parsed.type==='SATA'&&parsed.options.length>=2){
      t='sata';
      optsArr=parsed.options.map(o=>o.text);
      const labels=ngAnswerLabels(key.answer);
      const idxs=labels.map(lb=>parsed.options.findIndex(o=>o.label.toUpperCase()===lb)).filter(i=>i>=0);
      if(!idxs.length){skipped++;continue;}
      cor=[...new Set(idxs)].sort((a,b)=>a-b);
    }else if(parsed.type==='Ordering'&&parsed.steps.length>=2){
      t='ordering';
      optsArr=parsed.steps.map(s=>s.text);
      // v23.3: resolve arrow-separated / sequential-ordinal / digit ordering keys via ngOrderingAnswers first so canonical "Step A → Step B → ..." answers never mis-grade to presented index 0 on line-by-line scan.
      let order=[];
      if(typeof ngOrderingAnswers==='function'){
        const ordLabels=ngOrderingAnswers(parsed,key),expected=parsed.steps.map(s=>s.label);
        if(ordLabels.length===expected.length&&new Set(ordLabels).size===ordLabels.length&&ordLabels.every(x=>expected.includes(x)))order=ordLabels.map(lb=>parsed.steps.findIndex(s=>s.label===lb));
      }
      if(order.length!==optsArr.length){
        order=[];
        const ansLines=String(key.answerBody||'').split('\n').map(l=>l.replace(/^\s*\d+[.)]\s*/,'').trim()).filter(Boolean);
        for(const al of ansLines){
          const low=al.toLowerCase();
          const found=optsArr.findIndex((txt,i)=>!order.includes(i)&&(txt.toLowerCase()===low||txt.toLowerCase().includes(low.slice(0,24))||low.includes(txt.toLowerCase().slice(0,24))));
          if(found>=0)order.push(found);
        }
      }
      // v22.6: fail closed on unmapped Ordering keys instead of silently grading [0,1,2,...] as correct.
      if(order.length!==optsArr.length){skipped++;continue;}
      cor=order;
    }else if(parsed.type==='Calculation'){
      t='fill_blank';
      const ansClean=String(key.answer||'').replace(/\(Source:[^)]*\)/gi,'').trim();
      const numM=ansClean.match(/(-?\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?)\s*([a-zA-Z/%][a-zA-Z0-9/% .-]*)?/);
      cor=numM?numM[1].trim():ansClean;
      unit=numM&&numM[2]?numM[2].trim():'';
      if(!cor){skipped++;continue;}
    }else{
      skipped++;continue;
    }

    const diffB=Math.max(-1.8,Math.min(2.1,Math.round((baseB+(t==='sata'?0.35:t==='ordering'?0.4:0)+(isPri?0.25:0))*100)/100));
    const itemTags=nclexProComposeTags({tier:itemTier,conceptNames:tags.conceptNames,conditionNames:tags.conditionNames,plateBuckets:fm.plateBuckets,trapRoles:fm.trapRoles,clinicalLayer:fm.clinicalLayer,course:metaCourse,exam:metaExam,cjmm:key.cjmm||''});
    const itemBridgeIds=km.resolveBridgeIds(tags.conditionNames,tags.conceptNames,fm.factIds);
    items.push({
      aiId:nclexProHashId(setName+'|'+parsed.stem+'|'+optsArr.join('|')),
      setId,setName,t,
      d:nclexProInferDomain(parsed.stem+' '+rat),
      b:diffB,
      tier:itemTier,
      clinicalLayer:fm.clinicalLayer,
      stem:parsed.stem,
      opts:optsArr.length?optsArr:undefined,
      cor,
      unit:unit||undefined,
      rat,tip,
      ref:'✨ AI Study Suite · '+setName+' (Q'+qb.num+')',
      cjs:key.cjmm||'',
      pri:isPri,
      conceptNames:tags.conceptNames,
      conditionNames:tags.conditionNames,
      tags:itemTags.length?itemTags:undefined,
      kbKey:km.kbKey||undefined,
      course:metaCourse||undefined,
      exam:metaExam||undefined,
      examKey:km.examKey||undefined,
      quarter:km.quarter||undefined,
      acuityTier:km.acuityTier||undefined,
      examBlock:km.examBlock||undefined,
      bridgeIds:itemBridgeIds.length?itemBridgeIds:undefined,
      factIds:fm.factIds.length?fm.factIds:undefined,
      plateBuckets:fm.plateBuckets.length?fm.plateBuckets:undefined,
      trapRoles:fm.trapRoles.length?fm.trapRoles:undefined,
    });
  }
  return{set:{setId,name:setName,kind:'worksheet',createdAt,updatedAt:createdAt,count:items.length,kbKey:km.kbKey||undefined,course:metaCourse||undefined,exam:metaExam||undefined,examKey:km.examKey||undefined,quarter:km.quarter||undefined,acuityTier:km.acuityTier||undefined,examBlock:km.examBlock||undefined},items,skipped};
}
// v24.0: clean raw structured JSON export for NCLEX Generator worksheets (preserves id, stem, options, answer, per-option rationales, strategy, factIds, and audit status for clinical review).
function ngWorksheetExportJson(ws,batches,kb){
  const km=nclexProKbMeta(kb);
  const qBlocks=ngSplitNumbered((ws&&Array.isArray(ws.questions)?ws.questions:[]).join('\n\n'));
  const aBlocks=ngSplitNumbered((ws&&Array.isArray(ws.answers)?ws.answers:[]).join('\n\n'));
  const keyMap=new Map(aBlocks.map(b=>[b.num,ngParseKeyItem(b)]));
  const qFactMap=ngBuildQuestionFactMap(batches);
  const questions=qBlocks.map(qb=>{
    const parsed=ngParseItem(qb);
    const key=keyMap.get(qb.num)||null;
    const stratM=String(key&&key.raw||'').match(/^[ \t]*Strategy:[ \t]*([^\n]+)/im);
    const inlineIds=[...(String(qb.text||'')+'\n'+String(key&&key.raw||'')).matchAll(/\bfact-\d+\b/gi)].map(m=>m[0].toLowerCase());
    const fm=km.resolveFactMeta([...(qFactMap.get(qb.num)||[]),...inlineIds]);
    // v24.0: preserve Ordering items' parsed.steps in raw worksheet JSON export (previously exported options: []).
    const rawOpts=(parsed&&parsed.type==='Ordering'&&Array.isArray(parsed.steps))
      ?parsed.steps
      :(parsed&&Array.isArray(parsed.options)?parsed.options:[]);
    return {
      id:'ng-q-'+qb.num,
      number:qb.num,
      type:(parsed&&parsed.type)||'MCQ',
      tier:(key&&key.tier)||fm.tier||1,
      cjmm:(key&&key.cjmm)||'',
      stem:(parsed&&parsed.stem)||String(qb.text||''),
      options:rawOpts.map(o=>({label:o.label,text:o.text})),
      answer:String((key&&key.answer)||''),
      rationales:(key&&Array.isArray(key.rationales)?key.rationales:[]).map(r=>({label:r.label,kind:r.kind,text:ngRationaleText(r.text)})),
      rationaleSummary:key?ngRationaleText(key.answerBody||key.answer||''):'',
      strategy:stratM?stratM[1].trim():'',
      factIds:fm.factIds,
      concepts:fm.conceptNames,
      conditions:fm.conditionNames,
    };
  });
  return JSON.stringify({
    format:'latte-nclex-worksheet-v1',
    exportedAt:new Date().toISOString(),
    metadata:{course:km.course||'',exam:km.exam||'',kbKey:km.kbKey||''},
    count:questions.length,
    questions,
  },null,2);
}
// v24.0: convert extracted NCLEXExtractor review-book questions into NCLEX Pro ai-bank sync JSON schema.
function nclexProConvertExtractedQuestions(filtered,opts={}){
  const list=Array.isArray(filtered)?filtered:[];
  const setName=String(opts.setName||'Extracted NCLEX Review Questions').trim();
  const createdAt=new Date().toISOString();
  const firstQSeed=list.length&&list[0]&&list[0].question?String(list[0].question).slice(0,80):'';
  const setId='set_ext_'+nclexProHashId(setName+'|'+list.length+'|'+firstQSeed).slice(3);
  const items=[];
  let skipped=0;
  for(let i=0;i<list.length;i++){
    const q=list[i];
    if(!q||!q.question){skipped++;continue;}
    const {stem,options}=nclexSplitStemOptions(q.question);
    const cleanStem=(options.length?stem:String(q.question||'')).trim();
    if(!cleanStem){skipped++;continue;}
    const rawAns=String(q.correct_answer||'').trim();
    const optsArr=options.map(o=>String(o.text||'').trim());
    const labels=options.map(o=>String(o.label||'').toUpperCase());
    let t='mcq',cor=0,unit='';
    if(optsArr.length>=2){
      // v24.0: extract only leading answer-label prefixes so prose articles ("a") or dosages ("2 mg") inside answer explanations never misclassify MCQs as SATAs.
      const normLead=rawAns.replace(/^(?:(?:correct\s+)?(?:answers?|options?)\s*[:.-]?\s*)+/i,'').trim();
      const parenM=normLead.match(/^(\((?:[A-Ha-h]|[1-8])\)(?:\s*(?:,|\/|&|\+|\band\b)\s*\((?:[A-Ha-h]|[1-8])\))*)(?=\s|$|[.,;:—–\-])/i);
      const leadM=parenM||normLead.match(/^((?:[A-Ha-h]|[1-8])(?:\s*(?:,|\/|&|\+|\band\b)\s*(?:[A-Ha-h]|[1-8]))*)(?=\s*(?:[.):(—–\-\n]|$|\b(?:is|are)\b))/i);
      const ansTokens=leadM?[...new Set((leadM[1].toUpperCase().match(/\b([A-H]|[1-8])\b/g)||[]))]:[];
      const matchedIdxs=[];
      for(const tok of ansTokens){
        const idx=labels.indexOf(tok);
        if(idx>=0&&!matchedIdxs.includes(idx))matchedIdxs.push(idx);
      }
      if(!matchedIdxs.length){
        // Fallback: match numeric 1-based answer against A-H options
        for(const tok of ansTokens){
          if(/^[1-8]$/.test(tok)){
            const idx=parseInt(tok,10)-1;
            if(idx>=0&&idx<optsArr.length&&!matchedIdxs.includes(idx))matchedIdxs.push(idx);
          }
        }
      }
      if(!matchedIdxs.length){skipped++;continue;}
      if(matchedIdxs.length>1||/\bselect\s+all\s+that\s+apply\b/i.test(cleanStem)){
        t='sata';
        cor=matchedIdxs.sort((a,b)=>a-b);
      }else{
        t='mcq';
        cor=matchedIdxs[0];
      }
    }else if(rawAns){
      t='fill_blank';
      const numM=rawAns.match(/(-?\d+(?:\.\d+)?)\s*([a-zA-Z/%][a-zA-Z0-9/% .-]*)?/);
      cor=numM?numM[1].trim():rawAns;
      unit=numM&&numM[2]?numM[2].trim():'';
    }else{
      skipped++;continue;
    }
    const rat=String(q.rationale||'').trim();
    const tip=[q.priority_nursing_tip,q.test_taking_strategy].filter(Boolean).join(' · ').trim();
    const isPri=/\b(first|priority|immediately|most important|delegate|assess first)\b/i.test(cleanStem);
    const conds=Array.isArray(q.diseases_conditions)?q.diseases_conditions.map(x=>String(x||'').trim()).filter(Boolean):[];
    items.push({
      aiId:nclexProHashId(setName+'|'+cleanStem+'|'+optsArr.join('|')),
      setId,setName,t,
      d:nclexProInferDomain(cleanStem+' '+rat),
      b:Math.round(((t==='sata'?0.45:0.15)+(isPri?0.25:0))*100)/100,
      tier:1,
      clinicalLayer:'rn',
      stem:cleanStem,
      opts:optsArr.length?optsArr:undefined,
      cor,
      unit:unit||undefined,
      rat,tip,
      ref:'✨ Extracted · '+setName+' (Q'+(i+1)+')',
      cjs:String(q.clinical_judgment_skill||'').trim(),
      pri:isPri,
      conceptNames:[],
      conditionNames:conds,
    });
  }
  return {set:{setId,name:setName,kind:'extracted',createdAt,updatedAt:createdAt,count:items.length},items,skipped};
}

function nclexProConvertCaseStudy(cs,kb,opts={}){
  if(!cs||!Array.isArray(cs.stages))return{set:null,items:[],skipped:0};
  const km=nclexProKbMeta(kb);
  const title=String(cs.title||cs.condition||'AI Clinical Case Study').trim();
  const rawCondName=String(cs.condition||'').trim();
  // v23.2: split composite mixed-case labels ("A + B + C" / "(+N more)") instead of pushing the concatenated string into conditionNames as one fake condition.
  const condParts=rawCondName.replace(/\s*\(\+\d+\s+more\)\s*$/,'').split(/\s+\+\s+/).map(s=>s.trim()).filter(Boolean);
  const fallbackCondNames=condParts.filter(p=>!km.conceptByNorm.has(km.normSlug(p))||km.condByNorm.has(km.normSlug(p))).map(p=>km.condByNorm.get(km.normSlug(p))||p);
  const cleanCondName=condParts.length===1?condParts[0]:'';
  const metaCourse=km.course,metaExam=km.exam;
  const setName=String(opts.setName||([metaCourse,metaExam,title].filter(Boolean).join(' · '))).trim();
  const createdAt=new Date().toISOString();
  const csNs=[km.kbKey,metaCourse,metaExam].filter(Boolean).join('|');
  const csH1=nclexProHashId(csNs+'|'+title+'|'+rawCondName).slice(3);
  const csH2=nclexProHashId('cs2|'+rawCondName+'|'+title+'|'+csNs).slice(3,7);
  const csId='AI-CS-'+(csH1+csH2).toUpperCase();
  const setId='set_cs_'+nclexProHashId(setName+'|'+csId).slice(3);
  const p=cs.patient||{};
  const clientLine=[p.age!=null&&String(p.age).trim()!==''?String(p.age)+' y/o':'',p.sex||'',p.background||''].filter(Boolean).join(', ');
  const diffBase=String(cs.difficulty||'').toLowerCase().includes('hard')||String(cs.difficulty||'').toLowerCase().includes('advanced')?0.95:String(cs.difficulty||'').toLowerCase().includes('easy')||String(cs.difficulty||'').toLowerCase().includes('foundational')?-0.2:0.5;
  const items=[];
  let skipped=0;
  const histAccum=clientLine?['Client: '+clientLine]:[];
  const labsAccum=[],vitalsAccum=[],stageFactAccum=new Set();

  for(const stage of cs.stages){
    const sHdr=`Stage ${stage.stageNumber}: ${stage.title||''}`.trim();
    if(stage.narrative)histAccum.push(sHdr+'\n'+stage.narrative);
    for(const d of (stage.data||[])){
      for(const fid of (d.factIds||[]))if(fid)stageFactAccum.add(String(fid).toLowerCase());
      const line=(d.label?d.label+': ':'')+(d.value||'');
      if(/\b(bp|blood pressure|hr|heart rate|rr|resp|temp|spo2|o2 sat|pulse|pain)\b/i.test(String(d.label||'')))vitalsAccum.push(`[S${stage.stageNumber}] ${line}`);
      else if(/\b(lab|wbc|hgb|hct|plt|na|k\+|potassium|sodium|bun|creatinine|glucose|troponin|bnp|inr|ptt|abg|ph|paco2|hco3|lactate|ast|alt|bilirubin|ammonia|tsh|a1c)\b/i.test(String(d.label||'')))labsAccum.push(`[S${stage.stageNumber}] ${line}`);
      else histAccum.push(`• ${line}`);
    }
    const baseCd={history:histAccum.join('\n\n')};
    if(vitalsAccum.length)baseCd.vitals=vitalsAccum.join('\n');
    if(labsAccum.length)baseCd.labs=labsAccum.join('\n');

    (stage.questions||[]).forEach((q,qi)=>{
      const qType=String(q.type||'MCQ').trim();
      const ansRaw=(q.correctAnswers||[]).map(x=>String(x==null?'':x).trim()).filter(Boolean);
      const qOpts=Array.isArray(q.options)?q.options:[];
      const ratLines=(q.rationales||[]).map(r=>`${ansRaw.includes(String(r.option||'').trim())?'✓':'•'} ${r.option?r.option+': ':''}${r.text||''}`);
      const rat=ratLines.join('\n');
      const qFactIds=[...(q.rationales||[]).flatMap(r=>r.factIds||[]),...(qType==='Trend'&&q.trendTable&&Array.isArray(q.trendTable.rows)?q.trendTable.rows.flatMap(tr=>tr.factIds||[]):[])];
      const fm=km.resolveFactMeta(qFactIds.length?qFactIds:[...stageFactAccum]);
      const fbConds=fm.conditionNames.length?fm.conditionNames:fallbackCondNames;
      const tags=nclexProKbTagLookup(kb,title+' '+(cleanCondName||'')+' '+(q.stem||'')+' '+rat,fm.conceptNames,fbConds);
      const cd={...baseCd};
      if(qType==='Trend'&&q.trendTable&&Array.isArray(q.trendTable.timepoints)){
        const tps=q.trendTable.timepoints;
        const rows=(q.trendTable.rows||[]).map(tr=>'| '+(tr.label||'')+' | '+tps.map((_,ti)=>(tr.values||[])[ti]||'—').join(' | ')+' |');
        cd.trend=['| Parameter | '+tps.join(' | ')+' |','| --- | '+tps.map(()=>'---').join(' | ')+' |',...rows].join('\n');
      }

      const itemTags=nclexProComposeTags({tier:fm.tier||1,conceptNames:tags.conceptNames,conditionNames:tags.conditionNames,plateBuckets:fm.plateBuckets,trapRoles:fm.trapRoles,clinicalLayer:fm.clinicalLayer,course:metaCourse,exam:metaExam,cjmm:q.cjmmSkill||''});
      const itemBridgeIds=km.resolveBridgeIds(tags.conditionNames,tags.conceptNames,fm.factIds);
      let item={
        aiId:nclexProHashId(csId+'|S'+stage.stageNumber+'|Q'+(qi+1)+'|'+(q.stem||'')),
        setId,setName,csId,csTitle:title,
        d:nclexProInferDomain((q.stem||'')+' '+rat),
        b:Math.max(-1.8,Math.min(2.2,Math.round((diffBase+(qType==='Bowtie'||qType==='Matrix'||qType==='Trend'?0.35:qType==='SATA'||qType==='Prioritization'?0.25:0))*100)/100)),
        tier:fm.tier||1,
        clinicalLayer:fm.clinicalLayer,
        stem:q.stem||'',
        cd,rat,tip:cs.debrief&&cs.debrief.priorityProblem?'Priority Focus: '+cs.debrief.priorityProblem:'',
        ref:`✨ AI Case Study · ${title} (S${stage.stageNumber}.${qi+1})`,
        cjs:q.cjmmSkill||'',
        pri:qType==='Prioritization'||/\b(first|priority|immediately)\b/i.test(q.stem||''),
        conceptNames:tags.conceptNames,
        conditionNames:tags.conditionNames,
        tags:itemTags.length?itemTags:undefined,
        kbKey:km.kbKey||undefined,
        course:metaCourse||undefined,
        exam:metaExam||undefined,
        examKey:km.examKey||undefined,
        quarter:km.quarter||undefined,
        acuityTier:km.acuityTier||undefined,
        examBlock:km.examBlock||undefined,
        bridgeIds:itemBridgeIds.length?itemBridgeIds:undefined,
        factIds:fm.factIds.length?fm.factIds:undefined,
        plateBuckets:fm.plateBuckets.length?fm.plateBuckets:undefined,
        trapRoles:fm.trapRoles.length?fm.trapRoles:undefined,
      };

      // v22.6: fail closed on unmapped NGN Bowtie/Matrix/Cloze/Ordering/Calculation keys instead of fabricating index-0 or identity answers, and report skipped count.
      if(qType==='Bowtie'){
        const act=qOpts.filter(o=>String(o.group||'').trim()==='actions');
        const cnd=qOpts.filter(o=>String(o.group||'').trim()==='condition');
        const prm=qOpts.filter(o=>String(o.group||'').trim()==='parameters');
        const corA=[...new Set(ansRaw.map(a=>act.findIndex(o=>String(o.label||'').trim()===a)).filter(i=>i>=0))].sort((a,b)=>a-b);
        const corC=ansRaw.map(a=>cnd.findIndex(o=>String(o.label||'').trim()===a)).find(i=>i>=0);
        const corP=[...new Set(ansRaw.map(a=>prm.findIndex(o=>String(o.label||'').trim()===a)).filter(i=>i>=0))].sort((a,b)=>a-b);
        if(act.length<2||!cnd.length||prm.length<2||corA.length!==2||corC===undefined||corP.length!==2){skipped++;return;}
        item.t='ngn_bowtie';
        item.bowtie={actions:act.map(o=>o.text||''),conditions:cnd.map(o=>o.text||''),parameters:prm.map(o=>o.text||'')};
        item.cor={actions:corA,condition:corC,parameters:corP};
      }else if(qType==='Matrix'&&q.matrix){
        const cols=(q.matrix.columns||[]).map(c=>c.label||c.id||'');
        const colIds=(q.matrix.columns||[]).map(c=>String(c.id||'').trim());
        const rows=(q.matrix.rows||[]).map(r=>r.text||'');
        const rowIds=(q.matrix.rows||[]).map(r=>String(r.id||'').trim());
        const multi=q.matrix.mode==='multiple';
        const cor=multi?rows.map(()=>[]):rows.map(()=>-1);
        for(const ca of ansRaw){
          const m=ca.match(/^([^:]+):([^:]+)$/);
          if(!m)continue;
          const ri=rowIds.indexOf(m[1].trim()),ci=colIds.indexOf(m[2].trim());
          if(ri<0||ci<0)continue;
          if(multi){if(!cor[ri].includes(ci))cor[ri].push(ci);}
          else cor[ri]=ci;
        }
        const allRowsMapped=multi?cor.every(arr=>arr.length>0):cor.every(ci=>ci>=0);
        if(!cols.length||!rows.length||!allRowsMapped){skipped++;return;}
        item.t='ngn_matrix';
        item.matrix={cols,rows,multi};
        item.cor=cor;
      }else if(qType==='Cloze'){
        const rawBlanks=[...String(q.stem||'').matchAll(/\{\{(D\d+)\}\}/g)].map(m=>m[1]);
        const blanks=[...new Set(rawBlanks)];
        const groups=blanks.length?blanks:[...new Set(qOpts.map(o=>String(o.group||'').trim()).filter(Boolean))];
        const blankOpts=[],cor=[];
        let badBlank=Boolean(rawBlanks.length&&rawBlanks.length!==blanks.length)||!groups.length||ansRaw.length!==groups.length;
        if(!badBlank){
          for(const g of groups){
            const gOpts=qOpts.filter(o=>String(o.group||'').trim()===g);
            const gMatches=[...new Set(ansRaw.map(a=>gOpts.findIndex(o=>String(o.label||'').trim()===a)).filter(i=>i>=0))];
            if(gOpts.length<2||gMatches.length!==1){badBlank=true;break;}
            blankOpts.push(gOpts.map(o=>o.text||''));
            cor.push(gMatches[0]);
          }
        }
        if(!blankOpts.length||badBlank){skipped++;return;}
        item.t='ngn_cloze';
        item.stem=String(q.stem||'').replace(/\{\{(D\d+)\}\}/g,'[Blank $1]');
        item.cloze={blanks:blankOpts};
        item.cor=cor;
      }else if(qType==='Ordering'){
        if(qOpts.length<2){skipped++;return;}
        item.t='ordering';
        item.opts=qOpts.map(o=>o.text||'');
        const ord=ansRaw.map(a=>qOpts.findIndex(o=>String(o.label||'').trim()===a)).filter(i=>i>=0);
        if(ord.length!==qOpts.length||new Set(ord).size!==qOpts.length){skipped++;return;}
        item.cor=ord;
      }else if(qType==='Calculation'&&!qOpts.length){
        item.t='fill_blank';
        const rawA=String(ansRaw[0]||'').replace(/\(Source:[^)]*\)/gi,'').trim();
        const nm=rawA.match(/(-?\d+(?:\.\d+)?(?:\s*(?:to|-|–)\s*\d+(?:\.\d+)?)?)\s*([a-zA-Z/%][a-zA-Z0-9/% .-]*)?/);
        item.cor=nm?nm[1].trim():rawA;
        if(!item.cor){skipped++;return;}
        if(nm&&nm[2])item.unit=nm[2].trim();
      }else if(qType==='SATA'||(ansRaw.length>1&&qOpts.length>=2)){
        item.t='sata';
        item.opts=qOpts.map(o=>o.text||'');
        item.cor=[...new Set(ansRaw.map(a=>qOpts.findIndex(o=>String(o.label||'').trim()===a)).filter(i=>i>=0))].sort((a,b)=>a-b);
        if(!item.cor.length){skipped++;return;}
      }else{
        if(qOpts.length<2){skipped++;return;}
        item.t='mcq';
        item.opts=qOpts.map(o=>o.text||'');
        const ci=ansRaw.length?qOpts.findIndex(o=>String(o.label||'').trim()===ansRaw[0]):-1;
        if(ci<0){skipped++;return;}
        item.cor=ci;
      }
      items.push(item);
    });
  }
  return{set:{setId,name:setName,kind:'case_study',createdAt,updatedAt:createdAt,count:items.length,kbKey:km.kbKey||undefined,course:metaCourse||undefined,exam:metaExam||undefined,examKey:km.examKey||undefined,quarter:km.quarter||undefined,acuityTier:km.acuityTier||undefined,examBlock:km.examBlock||undefined},items,skipped};
}

// v22.5 (#8): deterministic Anki Cloze Deck -> NCLEX Pro Flashcard converter & E2E-encrypted /api/ai-flashcards sync.
// Expands multi-cloze notes (c1..c3) into independent reviewable flashcards while preserving exact KB factIds,
// P-LATE buckets, Exam Trap tags, 4-Pillar Trap Audits, and Giddens Concepts/Conditions for bidirectional question <-> card remediation.
// v22.6: ankiCardTrapAudit returns `{condition, lines:[{key,tag,text}]}`; calling `String(opts.getTrapAudit(n))` previously
// serialized that object into literal `"[object Object]"` inside synced /api/ai-flashcards payloads and .json exports.
function nclexProFormatTrapAudit(raw){
  if(!raw)return '';
  if(typeof raw==='string'){
    const t=raw.trim();
    return t==='[object Object]'?'':t;
  }
  if(typeof raw==='object'&&Array.isArray(raw.lines)&&raw.lines.length){
    const body=raw.lines.map(l=>l&&typeof l==='object'?[String(l.tag||'').trim(),String(l.text||'').trim()].filter(Boolean).join(' '):String(l||'').trim()).filter(Boolean).join('\n');
    if(!body)return '';
    const cond=String(raw.condition||'').trim();
    return cond?'['+cond+']\n'+body:body;
  }
  return '';
}
function nclexProConvertAnkiDeck(notes,batch,kb,opts={}){
  const list=Array.isArray(notes)?notes:[];
  const srcKb=(batch&&batch.sourceKB)||kb||null;
  const km=nclexProKbMeta(srcKb);
  const metaCourse=km.course,metaExam=km.exam;
  const baseDeck=[metaCourse,metaExam].filter(Boolean).join(' · ')||'P-LATE Study Suite Flashcards';
  const scopeSuffix=String(opts.scopeLabel||'').trim();
  const defaultDeck=scopeSuffix?`${baseDeck} · ${scopeSuffix}`:baseDeck;
  const deckName=String(opts.deckName||defaultDeck).trim();
  const createdAt=new Date().toISOString();
  const deckId='deck_'+nclexProHashId(deckName+'|'+(km.kbKey||createdAt.slice(0,10))).slice(3);
  const uncamel=s=>String(s||'').replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/[_-]+/g,' ').trim();
  const cards=[];
  let noteCount=0;

  for(const n of list){
    if(!n||!String(n.text||'').trim())continue;
    const rawText=String(n.text||'').trim();
    const clozeRe=/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
    const spans=[];
    let m;
    while((m=clozeRe.exec(rawText))!==null){
      const ord=parseInt(m[1],10);
      if(ord>=1&&ord<=9&&String(m[2]||'').trim())spans.push({ord,answer:String(m[2]).trim(),hint:m[3]?String(m[3]).trim():''});
    }
    if(!spans.length)continue;
    noteCount++;
    const ords=[...new Set(spans.map(s=>s.ord))].sort((a,b)=>a-b);
    const tagTokens=String(n.tags||'').split(/\s+/).filter(Boolean);
    let tagTier=0,plateBucket='',plateSubtag='',scopeRole='',clinicalLayer='rn';
    const tagConds=new Set(),tagConcepts=new Set(),trapTags=new Set();
    for(const tok of tagTokens){
      let tm;
      if((tm=tok.match(/^Tier::([123])$/i)))tagTier=Number(tm[1]);
      else if((tm=tok.match(/^(?:Nursing::)?(?:PLATE|LATTE)::([^:]+)(?:::(.+))?$/i))){
        const bRaw=tm[1];
        plateBucket=/^patho|briefpatho$/i.test(bRaw)?'Patho':/^look$/i.test(bRaw)?'Look':/^analyze|tests|assess$/i.test(bRaw)?'Analyze':/^treat|treatments$/i.test(bRaw)?'Treat':/^educate$/i.test(bRaw)?'Educate':bRaw;
        if(tm[2])plateSubtag=tm[2];
      }else if((tm=tok.match(/^Condition::(.+)$/i))){
        const human=uncamel(tm[1]);
        tagConds.add(km.condByNorm.get(km.normSlug(human))||human);
      }else if((tm=tok.match(/^Concept::(.+)$/i))){
        const human=uncamel(tm[1]);
        tagConcepts.add(km.conceptByNorm.get(km.normSlug(human))||human);
      }else if((tm=tok.match(/^Trap::(.+)$/i))){const ct=nclexProCanonTrapTag(tm[1]);if(ct)trapTags.add(ct);}
      else if((tm=tok.match(/^Scope::(.+)$/i)))scopeRole=tm[1];
      else if(/^Layer::NPBridge$/i.test(tok))clinicalLayer='bridge';
    }
    const fm=km.resolveFactMeta(Array.isArray(n.factIds)?n.factIds:[]);
    for(const cn of fm.conditionNames)tagConds.add(cn);
    for(const cn of fm.conceptNames)tagConcepts.add(cn);
    for(const tr of fm.trapRoles){const ct=nclexProCanonTrapTag(tr);if(ct)trapTags.add(ct);}
    const lookup=nclexProKbTagLookup(srcKb,rawText+' '+String(n.extra||''),[...tagConcepts],[...tagConds]);
    const finalBucket=plateBucket||fm.plateBuckets[0]||'';
    const finalTier=tagTier||fm.tier||1;
    const extraText=String(n.extra||'').trim();
    const trapAudit=typeof opts.getTrapAudit==='function'?nclexProFormatTrapAudit(opts.getTrapAudit(n)):'';
    const sourceRef=typeof opts.getSourceRef==='function'?String(opts.getSourceRef(n)||'').trim():'';
    const noteId='fcn_'+nclexProHashId(deckName+'|'+rawText).slice(3);

    const cardTags=nclexProComposeTags({tier:finalTier,conceptNames:lookup.conceptNames,conditionNames:lookup.conditionNames,plateBuckets:finalBucket?[finalBucket]:fm.plateBuckets,trapRoles:[...trapTags],clinicalLayer,course:metaCourse,exam:metaExam,extraTags:tagTokens});
    const cardBridgeIds=km.resolveBridgeIds(lookup.conditionNames,lookup.conceptNames,fm.factIds);
    for(const ord of ords){
      const cardId='fc_'+nclexProHashId(deckName+'|'+rawText+'|c'+ord).slice(3);
      cards.push({
        cardId,noteId,deckId,deckName,ord,
        text:rawText,
        extra:extraText||undefined,
        trapAudit:trapAudit||undefined,
        sourceRef:sourceRef||undefined,
        d:nclexProInferDomain(rawText+' '+extraText),
        tier:finalTier,
        plateBucket:finalBucket||undefined,
        plateSubtag:plateSubtag||undefined,
        scopeRole:scopeRole||undefined,
        clinicalLayer,
        conceptNames:lookup.conceptNames,
        conditionNames:lookup.conditionNames,
        trapTags:trapTags.size?[...trapTags]:undefined,
        tags:cardTags.length?cardTags:undefined,
        factIds:fm.factIds.length?fm.factIds:undefined,
        kbKey:km.kbKey||undefined,
        course:metaCourse||undefined,
        exam:metaExam||undefined,
        examKey:km.examKey||undefined,
        quarter:km.quarter||undefined,
        acuityTier:km.acuityTier||undefined,
        examBlock:km.examBlock||undefined,
        bridgeIds:cardBridgeIds.length?cardBridgeIds:undefined,
      });
    }
  }
  // v22.6: stamp both cardCount and count plus updatedAt so NCLEX Pro displays accurate deck counts and honors LWW deck-replacement sync.
  return{deck:{deckId,name:deckName,noteCount,cardCount:cards.length,count:cards.length,createdAt,updatedAt:createdAt,kbKey:km.kbKey||undefined,course:metaCourse||undefined,exam:metaExam||undefined,examKey:km.examKey||undefined,quarter:km.quarter||undefined,acuityTier:km.acuityTier||undefined,examBlock:km.examBlock||undefined},cards};
}
function nclexProBuildFlashcardsExportJson(payload){
  const decks=Array.isArray(payload.decks)?payload.decks:(payload.deck?[payload.deck]:[]);
  const cards=Array.isArray(payload.cards)?payload.cards:[];
  return JSON.stringify({version:'1.0',kind:'flashcards',updatedAt:new Date().toISOString(),decks,cards},null,2);
}

function nclexProConvertCasePacket(packet,kb,opts={}){
  const sets=[],items=[];
  let skipped=0;
  for(const entry of (packet||[])){
    if(!entry||!entry.caseStudy)continue;
    const conv=nclexProConvertCaseStudy(entry.caseStudy,kb,opts);
    skipped+=Number(conv.skipped)||0;
    if(conv.set&&conv.items.length){sets.push(conv.set);items.push(...conv.items);}
  }
  return{sets,items,skipped};
}

function nclexProBuildExportJson(payload){
  const sets=Array.isArray(payload.sets)?payload.sets:(payload.set?[payload.set]:[]);
  const items=Array.isArray(payload.items)?payload.items:[];
  return JSON.stringify({version:'1.0',updatedAt:new Date().toISOString(),sets,items},null,2);
}

// v22.6: enforce HTTPS (or localhost) + exact origin matching against the configured Vault URL, disable cross-origin redirects, and abort hung requests after 30s.
function nclexProFetch(url,opts={},expectedOrigin=''){
  const parsed=new URL(url);
  const isLocal=parsed.protocol==='http:'&&(parsed.hostname==='localhost'||parsed.hostname==='127.0.0.1'||parsed.hostname==='[::1]');
  if(parsed.protocol!=='https:'&&!isLocal)throw new Error('Blocked untrusted NCLEX Pro sync origin: '+parsed.origin);
  const allowedOrigin=expectedOrigin?nclexProNormalizeUrl(expectedOrigin):nclexProLoadUrl();
  if(!allowedOrigin||parsed.origin!==allowedOrigin)throw new Error('Blocked untrusted NCLEX Pro sync origin: '+parsed.origin);
  const ac=typeof AbortController==='function'?new AbortController():null;
  let timer=null;
  const externalSig=opts&&opts.signal;
  const onExtAbort=()=>ac&&ac.abort();
  if(ac&&externalSig){
    if(externalSig.aborted)ac.abort();
    else if(typeof externalSig.addEventListener==='function')externalSig.addEventListener('abort',onExtAbort,{once:true});
  }
  if(ac&&typeof setTimeout==='function')timer=setTimeout(()=>ac.abort(),NCLEX_PRO_TIMEOUT_MS);
  const fetchOpts=Object.assign({redirect:'error'},opts||{},ac?{signal:ac.signal}:{});
  // v24.0: in hosted Cloudflare PWA mode, route requests targeting the pinned NCLEX_PRO_ORIGIN through the authenticated same-origin /api/nclex-proxy/* endpoint so CSP connect-src stays zero-leak.
  const useSameOriginProxy=typeof SuiteVaultClient!=='undefined'&&SuiteVaultClient&&typeof SuiteVaultClient.isHostedMode==='function'&&SuiteVaultClient.isHostedMode()&&typeof SuiteVaultClient.isUnlocked==='function'&&SuiteVaultClient.isUnlocked()&&typeof SuiteVaultClient.getNclexProOrigin==='function'&&SuiteVaultClient.getNclexProOrigin()===parsed.origin&&typeof SuiteVaultClient.nclexProxyFetch==='function';
  const reqPromise=useSameOriginProxy?SuiteVaultClient.nclexProxyFetch(parsed.pathname+parsed.search,fetchOpts):fetch(url,fetchOpts);
  return Promise.resolve(reqPromise).finally(()=>{
    if(timer!=null&&typeof clearTimeout==='function')clearTimeout(timer);
    if(ac&&externalSig&&typeof externalSig.removeEventListener==='function')externalSig.removeEventListener('abort',onExtAbort);
  });
}

// v22.6 + v24.0: shared base64/AES-GCM/PBKDF2 session helper with SHA-256-hashed cache keys (never storing raw passphrase in heap keys), 32 MB bounded gunzip, prototype-safe maps, O(S) case cd compaction, and 409 current reuse.
const NCLEX_PRO_MAX_GUNZIP_BYTES=32*1024*1024;
const NCLEX_PRO_MAX_UPLOAD_BYTES=6*1024*1024;
const _nclexProBadKey=k=>!k||k==='__proto__'||k==='constructor'||k==='prototype';
const _nclexProVaultKeyCache=new Map();
function nclexProClearVaultKeyCache(){_nclexProVaultKeyCache.clear();}
if(typeof window!=='undefined'&&typeof window.addEventListener==='function'){try{window.addEventListener('pagehide',nclexProClearVaultKeyCache);}catch{}}
function nclexProB64ToBytes(b64){const bin=atob(b64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);return arr;}
function nclexProBytesToB64(u8){let bin='';for(let i=0;i<u8.length;i+=0x8000)bin+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(bin);}
function nclexProScrubSecret(msg,...secrets){
  let s=String(msg||'');
  for(const raw of secrets){
    const p=String(raw||'');
    if(p.length>=4){
      s=s.split(p).join('[redacted]');
      const enc=encodeURIComponent(p);
      if(enc!==p)s=s.split(enc).join('[redacted]');
    }
  }
  return s;
}
function nclexProNormalizeTombstoneMap(tsMapRaw,legacyIdsRaw,fallbackTs){
  const out=Object.create(null);
  if(tsMapRaw&&typeof tsMapRaw==='object'&&!Array.isArray(tsMapRaw)){
    for(const [id,ts] of Object.entries(tsMapRaw))if(!_nclexProBadKey(id)&&typeof ts==='string'&&ts)out[id]=ts;
  }
  const legTs=(typeof fallbackTs==='string'&&fallbackTs)?fallbackTs:NCLEX_PRO_LEGACY_TOMBSTONE_TS;
  if(Array.isArray(legacyIdsRaw)){
    for(const id of legacyIdsRaw)if(!_nclexProBadKey(id)&&!Object.prototype.hasOwnProperty.call(out,id))out[id]=legTs;
  }
  return out;
}
async function nclexProBoundedGunzipText(u8,maxBytes=NCLEX_PRO_MAX_GUNZIP_BYTES){
  if(typeof DecompressionStream==='undefined')throw new Error('Browser does not support gzip decompression required for NCLEX Pro v2 vault.');
  const ds=new DecompressionStream('gzip');
  const reader=new Blob([u8]).stream().pipeThrough(ds).getReader();
  const chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(!value||!value.byteLength)continue;
      total+=value.byteLength;
      if(total>maxBytes){
        try{await reader.cancel();}catch{}
        throw new Error('Decompressed vault payload exceeds '+Math.round(maxBytes/(1024*1024))+' MB safety ceiling.');
      }
      chunks.push(value);
    }
  }finally{try{reader.releaseLock();}catch{}}
  const merged=new Uint8Array(total);let off=0;
  for(const c of chunks){merged.set(c,off);off+=c.byteLength;}
  return new TextDecoder('utf-8').decode(merged);
}
// v24.0: compact O(S^2) repeated stage clinical data inside multi-stage cases into O(S) cdDelta/cdInherit before 6 MB cloud upload (reconstructed seamlessly by NCLEX Pro rebuildCombinedBank).
function nclexProCompactCaseClinicalData(items){
  const prevByCase=new Map();
  const fields=['history','vitals','labs','orders','notes'];
  return (items||[]).map(raw=>{
    if(!raw||!raw.csId||!raw.cd||typeof raw.cd!=='object')return raw;
    const caseKey=(raw.setId||'')+'|'+raw.csId;
    const prev=prevByCase.get(caseKey);
    const cur=raw.cd;
    prevByCase.set(caseKey,{...cur});
    if(!prev){
      const {cd,...rest}=raw;
      return {...rest,cdDelta:{...cd}};
    }
    let identical=true;
    const delta={};
    for(const f of fields){
      const pVal=typeof prev[f]==='string'?prev[f]:'';
      const cVal=typeof cur[f]==='string'?cur[f]:'';
      if(cVal===pVal)continue;
      identical=false;
      if(pVal&&cVal.startsWith(pVal+'\n\n'))delta[f]=cVal.slice(pVal.length+2);
      else if(pVal&&cVal.startsWith(pVal+'\n'))delta[f]=cVal.slice(pVal.length+1);
      else return raw; // non-prefix mutation: fall back safely to full cd
    }
    for(const [k,v] of Object.entries(cur)){
      if(fields.includes(k))continue;
      if(v!==prev[k]){identical=false;delta[k]=v;}
    }
    const {cd,...rest}=raw;
    if(identical)return {...rest,cdInherit:true};
    return {...rest,cdDelta:delta};
  });
}
// v23.4 + v24.0: NCLEX Pro vault v2 with crypto.subtle guard, bounded salt lengths, SHA-256 hashed cache key, and 32 MB gunzip cap.
async function nclexProVaultSession(rawUrl,passphrase,onStatus){
  if(!globalThis.crypto||!globalThis.crypto.subtle)throw new Error('Web Crypto (crypto.subtle) is unavailable on this origin; open Study Suite via HTTPS or localhost.');
  const pass=String(passphrase||'');
  if(!pass)throw new Error('Enter your NCLEX Pro vault passphrase in Study Settings first.');
  const candidate=String(rawUrl||nclexProLoadUrl()||'').trim();
  if(!candidate)throw new Error('Configure your NCLEX Pro Vault URL in Study Settings first.');
  const base=nclexProNormalizeUrl(candidate);
  onStatus?.('Connecting to NCLEX Pro vault…');
  const metaRes=await nclexProFetch(base+'/api/meta',{cache:'no-store'},base);
  if(!metaRes.ok)throw new Error('Could not reach NCLEX Pro vault ('+metaRes.status+').');
  const meta=await metaRes.json();
  if(!meta||!meta.configured)throw new Error('NCLEX Pro vault is not configured.');
  if(Number(meta.kdfVersion)!==2)throw new Error('NCLEX Pro vault requires kdfVersion=2.');
  const iter=Number(meta.iterations);
  if(!Number.isInteger(iter)||iter<200000||iter>2000000)throw new Error('Invalid vault KDF iterations.');
  const authSaltB64=typeof meta.authSalt==='string'?meta.authSalt:'';
  const encSaltB64=typeof meta.encSalt==='string'?meta.encSalt:'';
  if(authSaltB64.length>512||encSaltB64.length>512)throw new Error('Invalid vault salt length.');
  const authSaltRaw=nclexProB64ToBytes(authSaltB64);
  const encSaltRaw=nclexProB64ToBytes(encSaltB64);
  if(authSaltRaw.length<16||encSaltRaw.length<16||authSaltRaw.length>256||encSaltRaw.length>256)throw new Error('Invalid vault salt length.');
  if(authSaltRaw.length===encSaltRaw.length&&authSaltRaw.every((v,i)=>v===encSaltRaw[i]))throw new Error('authSalt and encSalt must be distinct.');

  const enc=new TextEncoder();
  const concat=(a,b)=>{const o=new Uint8Array(a.length+b.length);o.set(a,0);o.set(b,a.length);return o;};
  const keyHashBuf=await crypto.subtle.digest('SHA-256',enc.encode([base,2,authSaltB64,encSaltB64,iter,pass].join('|')));
  const cacheKey=Array.from(new Uint8Array(keyHashBuf),b=>b.toString(16).padStart(2,'0')).join('');
  let derived=_nclexProVaultKeyCache.get(cacheKey);
  if(!derived){
    onStatus?.('Deriving AES-256-GCM key (PBKDF2 v2)…');
    const authSalt=concat(enc.encode('nclex-auth-v2:'),authSaltRaw);
    const encSalt=concat(enc.encode('nclex-enc-v2:'),encSaltRaw);
    const baseKey=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits','deriveKey']);
    const [authBits,aesKey]=await Promise.all([
      crypto.subtle.deriveBits({name:'PBKDF2',salt:authSalt,iterations:iter,hash:'SHA-256'},baseKey,256),
      crypto.subtle.deriveKey({name:'PBKDF2',salt:encSalt,iterations:iter,hash:'SHA-256'},baseKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt']),
    ]);
    derived={token:nclexProBytesToB64(new Uint8Array(authBits)),aesKey};
    if(_nclexProVaultKeyCache.size>=4)_nclexProVaultKeyCache.clear();
    _nclexProVaultKeyCache.set(cacheKey,derived);
  }
  const scrub=m=>nclexProScrubSecret(m,pass,derived.token);
  const decryptRec=async(rec,blobKey)=>{
    if(!rec||!rec.payload)return null;
    if(!blobKey||typeof blobKey!=='string')throw new Error('Missing vault blob key.');
    const raw=nclexProB64ToBytes(rec.payload);
    if(raw.byteLength<28)throw new Error('Encrypted payload truncated.');
    const aad=enc.encode('nclex-v2:'+blobKey);
    const plainBuf=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:aad},derived.aesKey,raw.slice(12));
    const u8=new Uint8Array(plainBuf);
    if(u8.length>=2&&u8[0]===0x1f&&u8[1]===0x8b){
      const text=await nclexProBoundedGunzipText(u8,NCLEX_PRO_MAX_GUNZIP_BYTES);
      return JSON.parse(text);
    }
    return JSON.parse(new TextDecoder('utf-8').decode(u8));
  };
  const encryptJson=async(obj,blobKey)=>{
    if(!blobKey||typeof blobKey!=='string')throw new Error('Missing vault blob key.');
    let body=enc.encode(JSON.stringify(obj));
    if(typeof CompressionStream!=='undefined'){
      const cs=new CompressionStream('gzip');
      body=new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(cs)).arrayBuffer());
    }
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=enc.encode('nclex-v2:'+blobKey);
    const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},derived.aesKey,body);
    const combined=new Uint8Array(12+ct.byteLength);
    combined.set(iv,0);combined.set(new Uint8Array(ct),12);
    return nclexProBytesToB64(combined);
  };
  return{base,token:derived.token,aesKey:derived.aesKey,scrub,decryptRec,encryptJson};
}

// v24.0: shared optimistic-concurrency sync engine reusing HTTP 409 current records, evicting cached keys on PUT 401, checking 6 MB ceiling, and scrubbing derived tokens.
async function _nclexProOptimisticSync({url,passphrase,endpoint,blobKey,onStatus,loadLabel,uploadLabel,mergeAndBuild}){
  let session=null;
  const scrub=m=>nclexProScrubSecret(m,passphrase,session&&session.token);
  try{
    session=await nclexProVaultSession(url,passphrase,onStatus);
    let remoteRec=null;
    for(let attempt=0;attempt<3;attempt++){
      if(!remoteRec){
        onStatus?.(attempt===0?loadLabel:'Sync conflict detected — re-merging latest vault state…');
        const getRes=await nclexProFetch(session.base+endpoint,{headers:{'X-Vault-Token':session.token},cache:'no-store'},session.base);
        if(getRes.status===401){
          if(getRes.headers&&getRes.headers.get&&getRes.headers.get('X-Proxy-Source')==='suite-auth')throw new Error('Study Suite vault session expired. Unlock Study Suite again.');
          nclexProClearVaultKeyCache();throw new Error('Incorrect NCLEX Pro vault passphrase.');
        }
        if(getRes.status===429){const ra=getRes.headers&&getRes.headers.get&&getRes.headers.get('Retry-After');throw new Error('NCLEX Pro rate-limited (HTTP 429'+(ra?' — retry after '+ra+'s':'')+').');}
        if(!getRes.ok)throw new Error('Failed to read '+endpoint+' ('+getRes.status+').');
        remoteRec=await getRes.json();
      }else{
        onStatus?.('Sync conflict detected — re-merging latest vault state…');
      }
      const expectedRev=Number.isInteger(remoteRec?.rev)&&remoteRec.rev>=0?remoteRec.rev:0;
      const existing=await session.decryptRec(remoteRec,blobKey);
      const built=mergeAndBuild(existing);
      onStatus?.(uploadLabel);
      const encPayload=await session.encryptJson(built.merged,blobKey);
      const putBodyStr=JSON.stringify({...built.putBody(encPayload),expectedRev,encVer:2});
      if(encPayload.length>NCLEX_PRO_MAX_UPLOAD_BYTES||putBodyStr.length>NCLEX_PRO_MAX_UPLOAD_BYTES+16*1024){
        const mb=(encPayload.length/(1024*1024)).toFixed(2);
        throw new Error('Encrypted upload ('+mb+' MB) exceeds NCLEX Pro\'s 6 MB cloud sync limit. Remove older AI sets or decks in NCLEX Pro to free space.');
      }
      const putRes=await nclexProFetch(session.base+endpoint,{
        method:'PUT',
        headers:{'Content-Type':'application/json','X-Vault-Token':session.token},
        body:putBodyStr,
      },session.base);
      if(putRes.status===401&&putRes.headers&&putRes.headers.get&&putRes.headers.get('X-Proxy-Source')==='suite-auth')throw new Error('Study Suite vault session expired. Unlock Study Suite again.');
      if(putRes.status===401){nclexProClearVaultKeyCache();throw new Error('Upload failed (401 — passphrase rotated or unauthorized).');}
      if(putRes.status===429){const ra=putRes.headers&&putRes.headers.get&&putRes.headers.get('Retry-After');throw new Error('Upload rate-limited (HTTP 429'+(ra?' — retry after '+ra+'s':'')+').');}
      if(putRes.status===413)throw new Error('Upload rejected (HTTP 413 — exceeds 6 MB cloud sync limit). Prune old sets/decks in NCLEX Pro and retry.');
      if(putRes.status===409&&attempt<2){
        const cBody=await putRes.json().catch(()=>null);
        remoteRec=(cBody&&cBody.current&&Number.isInteger(Number(cBody.current.rev)))?cBody.current:null;
        continue;
      }
      if(!putRes.ok)throw new Error('Upload failed ('+putRes.status+').');
      const saved=await putRes.json();
      return built.summarize(saved);
    }
    throw new Error('Upload conflicted repeatedly (409). Please try again.');
  }catch(e){
    throw new Error(scrub(e&&e.message?e.message:String(e)));
  }
}

async function nclexProSyncToCloud(payload,{url=NCLEX_PRO_DEFAULT_URL,passphrase='',onStatus}={}){
  const sets=Array.isArray(payload.sets)?payload.sets:(payload.set?[payload.set]:[]);
  const items=Array.isArray(payload.items)?payload.items:[];
  if(!items.length)throw new Error('No convertible questions found to sync.');
  const pushedSetIds=new Set(sets.map(s=>s&&s.setId).filter(Boolean));
  const pushedCaseIds=new Set(items.map(x=>x&&x.csId).filter(Boolean));
  return _nclexProOptimisticSync({
    url,passphrase,endpoint:'/api/ai-bank',blobKey:'ai_bank:v1',onStatus,
    loadLabel:'Loading existing synced AI sets…',
    uploadLabel:'Encrypting & uploading '+items.length+' question(s)…',
    mergeAndBuild:(existingRaw)=>{
      const existing=existingRaw||{version:'1.0',sets:[],items:[],deletedSetIds:[],deletedCaseIds:[],deletedSetAt:{},deletedCaseAt:{}};
      const delSetAt=nclexProNormalizeTombstoneMap(existing.deletedSetAt,existing.deletedSetIds,existing.updatedAt);
      const delCsAt=nclexProNormalizeTombstoneMap(existing.deletedCaseAt,existing.deletedCaseIds,existing.updatedAt);
      for(const sid of pushedSetIds)delete delSetAt[sid];
      for(const cid of pushedCaseIds)delete delCsAt[cid];
      const setTsById=new Map((existing.sets||[]).filter(s=>s&&s.setId).map(s=>[s.setId,s.updatedAt||s.createdAt||existing.updatedAt||'']));
      const isDel=(map,id,ts)=>Boolean(id&&Object.prototype.hasOwnProperty.call(map,id)&&(!ts||map[id]>=ts));
      const itemMap=new Map((existing.items||[]).filter(x=>{
        if(!x)return false;
        // v24.0: prune superseded items belonging to re-pushed setIds (symmetric with nclexProSyncFlashcardsToCloud).
        if(x.setId&&pushedSetIds.has(x.setId))return false;
        const ts=x.updatedAt||(x.setId?setTsById.get(x.setId):'')||existing.updatedAt||'';
        if(x.setId&&isDel(delSetAt,x.setId,ts))return false;
        if(x.csId&&isDel(delCsAt,x.csId,ts))return false;
        return true;
      }).map(x=>[x.aiId,x]));
      let added=0;
      for(const it of items){if(!itemMap.has(it.aiId))added++;itemMap.set(it.aiId,it);}
      const countBySet=Object.create(null);
      for(const it of itemMap.values())if(it&&!_nclexProBadKey(it.setId))countBySet[it.setId]=(countBySet[it.setId]||0)+1;
      const setMap=new Map((existing.sets||[]).filter(s=>{
        if(!s||_nclexProBadKey(s.setId))return false;
        const sTs=s.updatedAt||s.createdAt||existing.updatedAt||'';
        return !isDel(delSetAt,s.setId,sTs)&&(countBySet[s.setId]||0)>0;
      }).map(s=>[s.setId,{...s,count:countBySet[s.setId]}]));
      const nowIso=new Date().toISOString();
      for(const s of sets)if(s&&!_nclexProBadKey(s.setId)&&(countBySet[s.setId]||0)>0)setMap.set(s.setId,{...s,count:countBySet[s.setId],updatedAt:s.updatedAt||nowIso});
      const compactItems=nclexProCompactCaseClinicalData([...itemMap.values()]);
      const merged={version:'1.0',updatedAt:nowIso,deletedSetIds:Object.keys(delSetAt),deletedCaseIds:Object.keys(delCsAt),deletedSetAt:delSetAt,deletedCaseAt:delCsAt,sets:[...setMap.values()],items:compactItems};
      return{
        merged,
        putBody:(encPayload)=>({payload:encPayload,itemCount:merged.items.length}),
        summarize:(saved)=>({ok:true,syncedCount:items.length,addedCount:added,totalAiCount:merged.items.length,rev:saved.rev}),
      };
    },
  });
}
async function nclexProSyncFlashcardsToCloud(payload,{url=NCLEX_PRO_DEFAULT_URL,passphrase='',onStatus}={}){
  const decks=Array.isArray(payload.decks)?payload.decks:(payload.deck?[payload.deck]:[]);
  const cards=Array.isArray(payload.cards)?payload.cards:[];
  if(!cards.length)throw new Error('No kept cloze flashcards found to sync.');
  const pushedDeckIds=new Set(decks.map(d=>d&&d.deckId).filter(Boolean));
  return _nclexProOptimisticSync({
    url,passphrase,endpoint:'/api/ai-flashcards',blobKey:'ai_flashcards:v1',onStatus,
    loadLabel:'Loading existing synced flashcard decks…',
    uploadLabel:'Encrypting & uploading '+cards.length+' flashcard(s)…',
    mergeAndBuild:(existingRaw)=>{
      const existing=existingRaw||{version:'1.0',decks:[],cards:[],deletedDeckIds:[],deletedDeckAt:{}};
      const delDeckAt=nclexProNormalizeTombstoneMap(existing.deletedDeckAt,existing.deletedDeckIds,existing.updatedAt);
      for(const did of pushedDeckIds)delete delDeckAt[did];
      const deckTsById=new Map((existing.decks||[]).filter(d=>d&&d.deckId).map(d=>[d.deckId,d.updatedAt||d.createdAt||existing.updatedAt||'']));
      const isDel=(id,ts)=>Boolean(id&&Object.prototype.hasOwnProperty.call(delDeckAt,id)&&(!ts||delDeckAt[id]>=ts));
      const cardMap=new Map((existing.cards||[]).filter(c=>{
        if(!c)return false;
        if(c.deckId&&pushedDeckIds.has(c.deckId))return false;
        const ts=c.updatedAt||(c.deckId?deckTsById.get(c.deckId):'')||existing.updatedAt||'';
        if(c.deckId&&isDel(c.deckId,ts))return false;
        return true;
      }).map(c=>[c.cardId,c]));
      let added=0;
      for(const c of cards){if(!cardMap.has(c.cardId))added++;cardMap.set(c.cardId,c);}
      const countByDeck=Object.create(null);
      for(const c of cardMap.values())if(c&&!_nclexProBadKey(c.deckId))countByDeck[c.deckId]=(countByDeck[c.deckId]||0)+1;
      // v24.0: prune 0-card ghost decks symmetrically with NCLEX Pro normalizeAiFlashcards.
      const deckMap=new Map((existing.decks||[]).filter(d=>{
        if(!d||_nclexProBadKey(d.deckId))return false;
        const dTs=d.updatedAt||d.createdAt||existing.updatedAt||'';
        return !isDel(d.deckId,dTs)&&(countByDeck[d.deckId]||0)>0;
      }).map(d=>{const n=countByDeck[d.deckId];return[d.deckId,{...d,cardCount:n,count:n}];}));
      const nowIso=new Date().toISOString();
      for(const d of decks){const n=countByDeck[d.deckId]||0;if(d&&!_nclexProBadKey(d.deckId)&&n>0)deckMap.set(d.deckId,{...d,cardCount:n,count:n,updatedAt:d.updatedAt||nowIso});}
      const merged={version:'1.0',kind:'flashcards',updatedAt:nowIso,deletedDeckIds:Object.keys(delDeckAt),deletedDeckAt:delDeckAt,decks:[...deckMap.values()],cards:[...cardMap.values()]};
      return{
        merged,
        putBody:(encPayload)=>({payload:encPayload,cardCount:merged.cards.length,deckCount:merged.decks.length}),
        summarize:(saved)=>({ok:true,syncedCount:cards.length,addedCount:added,totalCardCount:merged.cards.length,totalDeckCount:merged.decks.length,rev:saved.rev}),
      };
    },
  });
}
async function nclexProRunFlashcardUiSync(buildPayload,passphrase,setSyncState,vaultUrl,onSynced){
  const payload=buildPayload();
  if(!(payload&&Array.isArray(payload.cards)&&payload.cards.length)){setSyncState({busy:false,msg:'',err:'No kept cloze flashcards found to sync.'});return;}
  setSyncState({busy:true,msg:'Encrypting & syncing flashcards…',err:''});
  try{
    const res=await nclexProSyncFlashcardsToCloud(payload,{url:vaultUrl,passphrase,onStatus:m=>setSyncState({busy:true,msg:m,err:''})});
    if(typeof onSynced==='function')try{onSynced();}catch{}
    setSyncState({busy:false,msg:`Synced ${res.syncedCount} review flashcard(s) as "${payload.deck?.name||'Deck'}" to NCLEX Pro (${res.totalCardCount} total across ${res.totalDeckCount} deck(s) — linked by fact ID & topic for bidirectional Q ↔ Card remediation).`,err:''});
  }catch(e){setSyncState({busy:false,msg:'',err:e?.message||String(e)});}
}
function nclexProDownloadFlashcardsJson(payload,filename){
  if(!(payload&&Array.isArray(payload.cards)&&payload.cards.length))return;
  downloadBlob(new Blob([nclexProBuildFlashcardsExportJson(payload)],{type:'application/json'}),filename);
}
// v24.0 (NSS-L3): AnkiNclexProSyncButtons, NclexProSyncBanner, and NclexProSettingsField moved to src/ui/01b-nclex-pro-ui.jsx.
async function nclexProRunUiSync(buildPayload,passphrase,setSyncState,kindLabel,vaultUrl){
  const payload=buildPayload();
  if(!(payload&&Array.isArray(payload.items)&&payload.items.length)){setSyncState({busy:false,msg:'',err:'No convertible questions found to sync.'});return;}
  setSyncState({busy:true,msg:'Encrypting & syncing…',err:''});
  try{
    const res=await nclexProSyncToCloud(payload,{url:vaultUrl,passphrase,onStatus:m=>setSyncState({busy:true,msg:m,err:''})});
    const skipNote=payload.skipped>0?` · skipped ${payload.skipped} unconvertible item(s)`:'';
    setSyncState({busy:false,msg:`Synced ${res.syncedCount} ${kindLabel} to NCLEX Pro (${res.totalAiCount} total AI Qs in vault${skipNote} — toggle "Include AI" in NCLEX Pro).`,err:''});
  }catch(e){setSyncState({busy:false,msg:'',err:e?.message||String(e)});}
}
function nclexProDownloadJson(payload,filename){
  if(!(payload&&Array.isArray(payload.items)&&payload.items.length))return;
  downloadBlob(new Blob([nclexProBuildExportJson(payload)],{type:'application/json'}),filename);
}
// v25.1: deterministic zero-LLM Relational KB Study Graph compiler (`ai_kb_graph:v1`) & E2E-encrypted `/api/ai-kb` sync.
// Projects any P-LATE KB into parent Concept Baselines + Exemplar Deltas + 4-Pillar Exam Traps + Showdown Contrast Strips
// + Concept Bridges while enforcing the RN-Exam Firewall (isolating clinicalLayer === 'bridge' into npBridge[] or stripping completely).
function nclexProCompileKbBrief(kb,opts={}){
  if(!kb||typeof kb!=='object')throw new Error('No Knowledge Base available to compile.');
  const stripNpBridge=Boolean(opts&&opts.stripNpBridge);
  const km=nclexProKbMeta(kb);
  const slug=s=>typeof kbSlug==='function'?kbSlug(s):String(s||'item').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const emptyPlate=()=>({Patho:[],Look:[],Analyze:[],Treat:[],Educate:[]});
  const canonBucket=b=>nclexProCanonBucket(b,{fallback:'Analyze'});
  const compactFact=f=>({
    id:String(f.id||'').trim().toLowerCase(),
    text:String(f.text||'').replace(/\s+/g,' ').trim(),
    tier:Number(f.tier)||1,
    ...(f.subtype?{subtype:String(f.subtype)}:{}) ,
    ...(f.conceptScope?{conceptScope:String(f.conceptScope)}:{}),
    ...(f.trapRole?{trapRole:String(f.trapRole)}:{}),
    ...(f.contrastWith?{contrastWith:String(f.contrastWith)}:{}),
    ...(f.plateSlot?{plateSlot:String(f.plateSlot)}:{}),
    ...(typeof kbSourceText==='function'&&kbSourceText(f)?{sourceRef:kbSourceText(f)}:{}),
  });

  const rawConds=Array.isArray(kb.conditions)?kb.conditions:[];
  const view=typeof kbFactView==='function'?kbFactView(kb):{conditions:rawConds};
  // RN-Exam Firewall: strip bridge-layer facts from the projection view passed into kbProjectExamTraps.
  const rnViewConditions=(view&&Array.isArray(view.conditions)?view.conditions:rawConds).map(g=>!g?g:({
    ...g,
    facts:(Array.isArray(g.facts)?g.facts:[]).filter(f=>f&&f.clinicalLayer!=='bridge'),
  }));
  const rnCondById=new Map(rnViewConditions.filter(g=>g&&!g.entityKind&&g.id).map(g=>[String(g.id),g]));

  const concepts=Object.create(null);
  const exemplars=Object.create(null);
  const ensureConcept=(name,rawEntry=null)=>{
    const clean=String(name||'').replace(/\s+/g,' ').trim();
    if(!clean)return '';
    const key=slug(clean)||'concept';
    if(!Object.prototype.hasOwnProperty.call(concepts,key)){
      concepts[key]={
        conceptKey:key,
        title:clean,
        aliases:Array.isArray(rawEntry&&rawEntry.aliases)?rawEntry.aliases.slice():[],
        ...(rawEntry&&rawEntry.inheritedFromKbKey?{inheritedFromKbKey:rawEntry.inheritedFromKbKey}:{}),
        ...(rawEntry&&rawEntry.inheritedQuarter?{inheritedQuarter:rawEntry.inheritedQuarter}:{}),
        baselinePlate:emptyPlate(),
        npBridge:[],
        exemplarKeys:[],
      };
    }
    return key;
  };

  // First pass: populate declared Concept Overview nodes (entryRole === 'concept')
  for(const c of rawConds){
    if(!c||c.entityKind||c.entryRole!=='concept')continue;
    const cKey=ensureConcept(c.name,c);
    if(!cKey)continue;
    const node=concepts[cKey];
    for(const f of (Array.isArray(c.facts)?c.facts:[])){
      if(!f||!String(f.text||'').trim())continue;
      const item=compactFact(f);
      if(f.clinicalLayer==='bridge'){
        if(!stripNpBridge)node.npBridge.push({...item,bucket:canonBucket(f.latteBucket)});
      }else{
        node.baselinePlate[canonBucket(f.latteBucket)].push(item);
      }
    }
  }

  // Second pass: compile Exemplars (and plain conditions) with deltaPlate, examTraps, contrastStrip, and isolated npBridge
  const exNameToKey=new Map();
  const realExemplars=rawConds.filter(c=>c&&!c.entityKind&&c.entryRole!=='concept');
  for(const c of realExemplars){
    const title=String(c.name||'').replace(/\s+/g,' ').trim();
    if(!title)continue;
    const deltaPlate=emptyPlate();
    const npBridge=[];
    let rnFactCount=0;
    for(const f of (Array.isArray(c.facts)?c.facts:[])){
      if(!f||!String(f.text||'').trim())continue;
      const item=compactFact(f);
      if(f.clinicalLayer==='bridge'){
        if(!stripNpBridge)npBridge.push({...item,bucket:canonBucket(f.latteBucket)});
      }else{
        deltaPlate[canonBucket(f.latteBucket)].push(item);
        rnFactCount++;
      }
    }
    // v25.1: when stripNpBridge removes all facts from a bridge-only exemplar, omit the empty ghost shell cleanly.
    if(stripNpBridge&&rnFactCount===0&&npBridge.length===0)continue;
    let exKey=slug(title)||slug(c.id)||'exemplar';
    let dupN=2;
    while(Object.prototype.hasOwnProperty.call(exemplars,exKey))exKey=(slug(title)||'exemplar')+'-'+(dupN++);
    exNameToKey.set(norm(title),exKey);
    for(const al of (c.aliases||[]))if(al)exNameToKey.set(norm(al),exKey);
    const parentConceptTitle=String(c.concept||'').replace(/\s+/g,' ').trim();
    const parentConceptKey=parentConceptTitle?ensureConcept(parentConceptTitle):'';
    if(parentConceptKey&&!concepts[parentConceptKey].exemplarKeys.includes(exKey)){
      concepts[parentConceptKey].exemplarKeys.push(exKey);
    }
    const secKeys=[];
    for(const rc of (Array.isArray(c.relatedConcepts)?c.relatedConcepts:[])){
      const rk=slug(rc);
      if(rk&&rk!==parentConceptKey&&!secKeys.includes(rk))secKeys.push(rk);
    }
    const rnEntry=rnCondById.get(String(c.id))||{...c,facts:(c.facts||[]).filter(f=>f&&f.clinicalLayer!=='bridge')};
    const trapProj=typeof kbProjectExamTraps==='function'?kbProjectExamTraps(rnEntry,kb,{allConditions:rnViewConditions}):null;
    const rnFacts=Array.isArray(rnEntry.facts)?rnEntry.facts:[];
    const examTraps={
      twinContrast:rnFacts.filter(f=>f.trapRole==='twin-cue'||f.trapRole==='twin-rx-opposite'||f.contrastWith).map(compactFact),
      actionSplit:rnFacts.filter(f=>f.trapRole==='bedside-first'||f.trapRole==='ordered-escalation').map(compactFact),
      holdAndNever:rnFacts.filter(f=>f.trapRole==='hold-triangle'||f.trapRole==='dynamic-monitor'||f.trapRole==='never-click'||f.factType==='contraindication').map(compactFact),
      slopeRedFlags:rnFacts.filter(f=>f.trapRole==='trend-slope'||f.trapRole==='pseudo-improvement'||f.trapRole==='therapy-overshoot').map(compactFact),
    };
    const cs=trapProj&&trapProj.contrastStrip?{
      selfName:trapProj.contrastStrip.selfName,
      partnerName:trapProj.contrastStrip.partnerName,
      selfCue:trapProj.contrastStrip.selfCue,
      partnerCue:trapProj.contrastStrip.partnerCue,
      selfRx:trapProj.contrastStrip.selfRx,
      partnerRx:trapProj.contrastStrip.partnerRx,
      factIds:trapProj.contrastStrip.factIds||[],
    }:null;
    const rawPartners=[...(Array.isArray(c.contrastPartners)?c.contrastPartners:[]),...((trapProj&&trapProj.partnerNames)||[])];
    exemplars[exKey]={
      exemplarKey:exKey,
      id:String(c.id||exKey),
      title,
      aliases:Array.isArray(c.aliases)?c.aliases.slice():[],
      parentConceptKey,
      parentConceptTitle,
      secondaryConceptKeys:secKeys,
      acuityTier:km.acuityTier||'',
      quarter:km.quarter||'',
      examBlock:km.examBlock||'',
      deltaPlate,
      examTraps,
      contrastStrip:cs,
      differentialCompareKeys:rawPartners,
      npBridge,
    };
  }
  // Resolve differentialCompareKeys from display names -> canonical exemplarKeys (plus sibling fallback under same concept)
  for(const ex of Object.values(exemplars)){
    const resolved=[];
    for(const rawName of (ex.differentialCompareKeys||[])){
      const k=exNameToKey.get(norm(rawName))||slug(rawName);
      if(k&&k!==ex.exemplarKey&&Object.prototype.hasOwnProperty.call(exemplars,k)&&!resolved.includes(k))resolved.push(k);
    }
    if(resolved.length<2&&ex.parentConceptKey&&concepts[ex.parentConceptKey]){
      for(const sibKey of concepts[ex.parentConceptKey].exemplarKeys){
        if(sibKey!==ex.exemplarKey&&!resolved.includes(sibKey))resolved.push(sibKey);
        if(resolved.length>=3)break;
      }
    }
    ex.differentialCompareKeys=resolved;
  }

  const conceptBridges=typeof kbDeriveConceptBridges==='function'?kbDeriveConceptBridges(kb):[];
  const kbKey=km.kbKey||nclexProHashId([km.course,km.exam,km.quarter,Object.keys(exemplars).join(',')].join('|'));
  return{
    version:'1.0',
    kind:'ai_kb_graph',
    kbKey,
    updatedAt:new Date().toISOString(),
    meta:{
      course:km.course||'',
      exam:km.exam||'',
      quarter:km.quarter||'',
      acuityTier:km.acuityTier||'',
      examBlock:km.examBlock||'',
      rnFirewallActive:true,
      stripNpBridge,
    },
    concepts:{...concepts},
    exemplars:{...exemplars},
    conceptBridges,
  };
}
function nclexProBuildKbBriefExportJson(brief){
  if(!brief||typeof brief!=='object')return'';
  const kbKey=String(brief.kbKey||'').trim();
  const kbs=kbKey?{[kbKey]:brief}:{};
  return JSON.stringify({version:'1.0',kind:'ai_kb_graph',updatedAt:brief.updatedAt||new Date().toISOString(),deletedKbIds:[],deletedKbAt:{},kbs},null,2);
}
async function nclexProSyncKbToCloud(kbOrBrief,{url=NCLEX_PRO_DEFAULT_URL,passphrase='',stripNpBridge=false,onStatus}={}){
  const brief=(kbOrBrief&&kbOrBrief.kind==='ai_kb_graph'&&kbOrBrief.exemplars)?kbOrBrief:nclexProCompileKbBrief(kbOrBrief,{stripNpBridge});
  const kbKey=String(brief.kbKey||'').trim();
  if(!kbKey)throw new Error('Could not compile a valid KB Study Graph key.');
  const exCount=Object.keys(brief.exemplars||{}).length;
  const conceptCount=Object.keys(brief.concepts||{}).length;
  const bridgeCount=Array.isArray(brief.conceptBridges)?brief.conceptBridges.length:0;
  return _nclexProOptimisticSync({
    url,passphrase,endpoint:'/api/ai-kb',blobKey:'ai_kb:v1',onStatus,
    loadLabel:'Loading existing synced KB Study Graphs…',
    uploadLabel:'Encrypting & uploading KB Study Graph ('+conceptCount+' concept(s), '+exCount+' exemplar(s))…',
    mergeAndBuild:(existingRaw)=>{
      const existing=(existingRaw&&typeof existingRaw==='object')?existingRaw:{version:'1.0',kbs:{},deletedKbIds:[],deletedKbAt:{}};
      const delKbAt=nclexProNormalizeTombstoneMap(existing.deletedKbAt,existing.deletedKbIds,existing.updatedAt);
      delete delKbAt[kbKey];
      const nextKbs=Object.create(null);
      const srcKbs=(existing.kbs&&typeof existing.kbs==='object'&&!Array.isArray(existing.kbs))?existing.kbs:{};
      for(const [k,v] of Object.entries(srcKbs)){
        if(_nclexProBadKey(k)||!v||typeof v!=='object')continue;
        const ts=String(v.updatedAt||existing.updatedAt||'');
        if(Object.prototype.hasOwnProperty.call(delKbAt,k)&&(!ts||delKbAt[k]>=ts))continue;
        nextKbs[k]=v;
      }
      const nowIso=new Date().toISOString();
      nextKbs[kbKey]={...brief,kbKey,updatedAt:nowIso};
      const merged={
        version:'1.0',
        kind:'ai_kb_graph',
        updatedAt:nowIso,
        deletedKbIds:Object.keys(delKbAt),
        deletedKbAt:delKbAt,
        kbs:{...nextKbs},
      };
      return{
        merged,
        putBody:(encPayload)=>({payload:encPayload,kbCount:Object.keys(merged.kbs).length}),
        summarize:(saved)=>({ok:true,kbKey,conceptCount,exemplarCount:exCount,bridgeCount,totalKbCount:Object.keys(merged.kbs).length,rev:saved.rev}),
      };
    },
  });
}
async function nclexProRunKbUiSync(kb,passphrase,setSyncState,vaultUrl,opts={}){
  if(!kb||!Array.isArray(kb.conditions)||!kb.conditions.length){
    setSyncState({busy:false,msg:'',err:'Build or load a Knowledge Base first.'});
    return;
  }
  setSyncState({busy:true,msg:'Compiling & encrypting KB Study Graph…',err:''});
  try{
    const res=await nclexProSyncKbToCloud(kb,{url:vaultUrl,passphrase,stripNpBridge:Boolean(opts&&opts.stripNpBridge),onStatus:m=>setSyncState({busy:true,msg:m,err:''})});
    setSyncState({busy:false,msg:`Synced KB Study Graph to NCLEX Pro (${res.conceptCount} concept(s) · ${res.exemplarCount} exemplar(s) · ${res.bridgeCount} bridge(s) · ${res.totalKbCount} KB(s) in vault).`,err:''});
  }catch(e){setSyncState({busy:false,msg:'',err:e?.message||String(e)});}
}
function nclexProDownloadKbBriefJson(kb,filename='NCLEX-Pro-Sync-KB-Brief.json',opts={}){
  if(!kb||!Array.isArray(kb.conditions)||!kb.conditions.length)return;
  const brief=nclexProCompileKbBrief(kb,opts);
  downloadBlob(new Blob([nclexProBuildKbBriefExportJson(brief)],{type:'application/json'}),filename);
}
// v22.6 + v24.0: Closed-loop NCLEX Pro FSRS-7 dual-trace Weak-Tag Prescription analyzer (with FSRS-5 fallback for legacy records), E2E-decrypted cloud pull, and Step 01 prescription bridge.
function nclexProStableAiNumericId(aiId){
  let h=2166136261;
  const s=String(aiId||'');
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return 200000+((h>>>0)%799000000);
}
const _NCLEX_FSRS7_W=Object.freeze([0.1104,2.2395,3.9221,11.7841,6.1686,0.6457,3.6807,1.9795,0.0,1.3826,0.7024,0.5999,0.8146,0.6398,1.0,1.3207,0.6707,3.8668,0.4416,0.0934,1.8631,0.6162,1.0869,0.1567,0.0801,0.2421,0.9464,0.1433,0.7145,0.0,0.5667,0.3734,0.5333,0.3048]);
function _nclexProParseLocalDateMs(dateStr){
  const m=String(dateStr||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m)return NaN;
  return new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),0,0,0,0).getTime();
}
function nclexProFsrsRetrievability(sr,nowMs=Date.now(),extraDays=0,fsrsOpt=null){
  if(!sr||typeof sr!=='object')return 0;
  const sL=(typeof sr.sLong==='number'&&sr.sLong>0)?sr.sLong:((typeof sr.stability==='number'&&sr.stability>0)?sr.stability:((typeof sr.interval==='number'&&sr.interval>0)?Math.max(0.5,sr.interval):(sr.reps?1.2:0)));
  if(!sL||sL<=0)return 0;
  let elapsed=1;
  if(sr.lastReviewTs){const ts=Date.parse(sr.lastReviewTs);if(Number.isFinite(ts))elapsed=Math.max(0,(nowMs-ts)/86400000);}
  else if(sr.lastSeen){const ts=_nclexProParseLocalDateMs(sr.lastSeen);if(Number.isFinite(ts))elapsed=Math.max(0,(nowMs-ts)/86400000);}
  else if(sr.updatedAt){const ts=Date.parse(sr.updatedAt);if(Number.isFinite(ts))elapsed=Math.max(0,(nowMs-ts)/86400000);}
  else if(sr.due&&typeof sr.interval==='number'){const dueMs=_nclexProParseLocalDateMs(sr.due);if(Number.isFinite(dueMs))elapsed=Math.max(0,sr.interval+(nowMs-dueMs)/86400000);}
  const t=Math.max(0,elapsed+Math.max(0,Number(extraDays)||0));
  // v24.0: Match NCLEX Pro's exact FSRS-7 11-param composite forgetting curve (computeRetrievabilityComponents) to <1e-9; previous power-blend formula drifted up to ~35pp on lapsed cards. Retain FSRS-5 fallback for legacy v5 records.
  if(Number(sr.fsrsVer)>=7||(typeof sr.sLong==='number'&&sr.sLong>0&&typeof sr.sShort==='number'&&sr.sShort>0)){
    const clamp=(lo,hi,v)=>Math.max(lo,Math.min(hi,v));
    const sS=(typeof sr.sShort==='number'&&sr.sShort>0)?sr.sShort:Math.max(0.01,0.8*sL);
    const dVal=clamp(1,10,typeof sr.difficulty==='number'&&sr.difficulty>=1?sr.difficulty:5.6);
    const presets=(fsrsOpt&&fsrsOpt.presets&&typeof fsrsOpt.presets==='object')?fsrsOpt.presets:null;
    const pid=(sr.presetId&&!_nclexProBadKey(sr.presetId)&&presets&&Object.prototype.hasOwnProperty.call(presets,sr.presetId))?sr.presetId:'general';
    const p=(presets&&Object.prototype.hasOwnProperty.call(presets,pid))?presets[pid]:null;
    const lMult=clamp(0.5,2.0,Number(p&&p.stabilityMult)||1.0);
    const sMult=clamp(0.5,2.0,(p&&Number.isFinite(Number(p.shortMult)))?Number(p.shortMult):lMult);
    const effSL=clamp(0.01,36500,sL*lMult),effSS=clamp(0.01,36500,sS*sMult);
    if(t<=0)return 1;
    const sdDelta=clamp(-0.06,0.08,Number(p&&p.shortDecayDelta)||0);
    const dDelta=clamp(-0.04,0.06,Number(p&&p.decayDelta)||0);
    const ddDelta=(fsrsOpt&&Number(fsrsOpt.version)>=4)?clamp(-0.12,0.12,Number(p&&p.diffDecayDelta)||0):0;
    const w23=clamp(0.05,0.40,_NCLEX_FSRS7_W[23]+sdDelta);
    const w24=clamp(0.025,0.25,_NCLEX_FSRS7_W[24]+dDelta);
    const w32=clamp(0.25,0.85,_NCLEX_FSRS7_W[32]+ddDelta);
    const dShort=clamp(0.015,4.0,w23*Math.pow(effSS,_NCLEX_FSRS7_W[33]-0.3));
    const w25=clamp(0.05,0.995,_NCLEX_FSRS7_W[25]);
    const fShort=Math.max(1e-6,Math.pow(w25,-1/dShort)-1);
    const rShort=Math.pow(1+(fShort*t)/effSS,-dShort);
    const wShort=Math.max(1e-6,_NCLEX_FSRS7_W[27]*Math.pow(effSS,-_NCLEX_FSRS7_W[29]));
    const dLong=clamp(0.015,4.0,w24);
    const w26=clamp(0.05,0.995,_NCLEX_FSRS7_W[26]);
    const fLong=Math.max(1e-6,Math.pow(w26,-1/dLong)-1);
    const dTimescale=Math.exp((w32-0.3)*(dVal-5));
    const rLong=Math.pow(1+(fLong*t*dTimescale)/effSL,-dLong);
    const wLong=Math.max(1e-6,_NCLEX_FSRS7_W[28]*Math.pow(effSL,_NCLEX_FSRS7_W[30])*Math.exp((_NCLEX_FSRS7_W[31]-0.5)*(dVal-5)));
    const r=clamp(0,1,(wShort*rShort+wLong*rLong)/(wShort+wLong));
    return Number.isFinite(r)?r:0;
  }
  return Math.pow(1+(19/81)*(t/sL),-0.5);
}
function nclexProIsLeechSr(sr){
  if(!sr||typeof sr!=='object')return false;
  const lapses=Number(sr.lapses)||0;
  const diff=typeof sr.difficulty==='number'?sr.difficulty:(typeof sr.ef==='number'?Math.max(1,Math.min(10,11-3.2*(sr.ef-1.3))):5.6);
  return lapses>=3||(lapses>=2&&diff>=6.8)||Boolean(sr.isLeech);
}
function nclexProAnalyzeWeakTagPrescription(rawInput,{aiBank=null,aiFlashcards=null,kb=null,nowMs=Date.now()}={}){
  let doc=rawInput;
  if(typeof rawInput==='string'){
    const trimmed=rawInput.trim();
    if(!trimmed)throw new Error('Paste or load a valid NCLEX Pro Prescription or Progress JSON first.');
    try{doc=JSON.parse(trimmed);}catch{throw new Error('Invalid JSON: expected an NCLEX Pro Weak-Tag Prescription or Progress backup.');}
  }
  if(!doc||typeof doc!=='object')throw new Error('Invalid NCLEX Pro payload.');
  const norm=s=>String(s||'').replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
  const canonBucket=b=>nclexProCanonBucket(b,{fallback:''});

  let rx=null;
  if(doc.kind==='nclex_pro_weak_tag_prescription'||Array.isArray(doc.weakConditions)){
    const rawTrapsByPillar=doc.weakTrapsByPillar&&typeof doc.weakTrapsByPillar==='object'&&!Array.isArray(doc.weakTrapsByPillar)?doc.weakTrapsByPillar:{};
    const cleanTrapsByPillar=Object.create(null);
    for(const [pk,pv] of Object.entries(rawTrapsByPillar)){
      if(_nclexProBadKey(pk))continue;
      const n=Number(pv);
      if(Number.isFinite(n)&&n>0)cleanTrapsByPillar[pk]=Math.trunc(n);
    }
    rx={
      version:String(doc.version||'1.0'),
      scopeName:String(doc.scopeName||'NCLEX Pro Prescription'),
      examDate:doc.examDate||null,
      daysToExam:typeof doc.daysToExam==='number'?doc.daysToExam:null,
      quarter:typeof doc.quarter==='string'?doc.quarter:'',
      examBlock:typeof doc.examBlock==='string'?doc.examBlock:'',
      weakConditions:Array.isArray(doc.weakConditions)?doc.weakConditions:[],
      weakConcepts:Array.isArray(doc.weakConcepts)?doc.weakConcepts:[],
      weakBuckets:(Array.isArray(doc.weakBuckets)?doc.weakBuckets:[]).map(canonBucket).filter(Boolean),
      weakTraps:Array.isArray(doc.weakTraps)?[...new Set(doc.weakTraps.map(nclexProCanonTrapTag).filter(Boolean))]:[],
      weakFactIds:Array.isArray(doc.weakFactIds)?doc.weakFactIds:[],
      // v22.6: preserve scoped {kbKey, factId} objects in leechFactIds instead of coercing them to "[object object]".
      leechFactIds:Array.isArray(doc.leechFactIds)?doc.leechFactIds.filter(Boolean):[],
      conceptCri:Array.isArray(doc.conceptCri)?doc.conceptCri:[],
      weakCjmms:Array.isArray(doc.weakCjmms)?doc.weakCjmms.filter(Boolean):[],
      weakBridges:Array.isArray(doc.weakBridges)?doc.weakBridges.filter(Boolean):[],
      weakTrapsByPillar:{...cleanTrapsByPillar},
    };
  }else if(doc.questionHistory||doc.flashcardSr||doc.conditionTotals||Array.isArray(doc.sessions)||Array.isArray(doc.attemptLog)){
    // Derive Weak-Tag Prescription deterministically from raw progress:v2 + optional aiBank & aiFlashcards using prototype-safe maps and FSRS-7 dual-trace retrievability.
    const condAgg=new Map(),concAgg=new Map(),bucketLoss=Object.create(null),trapLoss=Object.create(null),weakFactMap=new Map();
    const fsrsOpt=doc.fsrsOpt||null;
    const touchCond=(name,r,lapses,leech,bkt,traps)=>{
      const clean=String(name||'').trim();if(!clean)return;
      const k=norm(clean);
      if(!condAgg.has(k))condAgg.set(k,{name:clean,seen:0,rSum:0,lapses:0,leeches:0,buckets:new Map(),traps:new Set()});
      const rec=condAgg.get(k);
      rec.seen++;rec.rSum+=r;rec.lapses+=lapses;if(leech)rec.leeches++;
      if(bkt){const prev=rec.buckets.get(bkt)||{seen:0,rSum:0,lapses:0};prev.seen++;prev.rSum+=r;prev.lapses+=lapses;rec.buckets.set(bkt,prev);}
      for(const tr of (traps||[])){const ct=nclexProCanonTrapTag(tr);if(ct)rec.traps.add(ct);}
    };
    const cards=(aiFlashcards&&Array.isArray(aiFlashcards.cards))?aiFlashcards.cards:[];
    const cardById=new Map(cards.filter(c=>c&&c.cardId).map(c=>[c.cardId,c]));
    for(const [cid,sr] of Object.entries(doc.flashcardSr||{})){
      if(!sr||!(sr.reps>0||sr.lapses>0))continue;
      const r=nclexProFsrsRetrievability(sr,nowMs,0,fsrsOpt);
      const lapses=Number(sr.lapses)||0;
      const leech=nclexProIsLeechSr(sr);
      const c=cardById.get(cid)||(doc.remediation&&doc.remediation.qTargetsFromMissedCards&&doc.remediation.qTargetsFromMissedCards['fc_'+cid])||null;
      const bkt=c?canonBucket(c.plateBucket):'';
      const loss=(1-r)+lapses*0.35;
      if(bkt&&!_nclexProBadKey(bkt)&&loss>0.12)bucketLoss[bkt]=(bucketLoss[bkt]||0)+loss;
      const cTraps=(c&&Array.isArray(c.trapTags))?c.trapTags:[];
      for(const tr of cTraps){const ct=nclexProCanonTrapTag(tr);if(loss>0.12&&!_nclexProBadKey(ct))trapLoss[ct]=(trapLoss[ct]||0)+loss;}
      for(const kn of ((c&&c.conditionNames)||[]))touchCond(kn,r,lapses,leech,bkt,cTraps);
      for(const cn of ((c&&c.conceptNames)||[])){
        const ck=norm(cn);if(!concAgg.has(ck))concAgg.set(ck,{name:cn,correct:0,total:0});
        const cr=concAgg.get(ck);cr.total++;if(r>=0.8)cr.correct++;
      }
      if((r<0.85||lapses>0)&&c&&Array.isArray(c.factIds)){
        for(const fid of c.factIds){
          const lo=String(fid||'').trim().toLowerCase();if(!lo)continue;
          const fk=(c.kbKey||'')+'|'+lo,prev=weakFactMap.get(fk);
          if(!prev||r<prev.r)weakFactMap.set(fk,{kbKey:c.kbKey||undefined,factId:lo,condition:(c.conditionNames&&c.conditionNames[0])||undefined,plateBucket:bkt||undefined,retrievabilityPct:Math.round(r*100),r,lapses:Math.max((prev&&prev.lapses)||0,lapses),isLeech:Boolean((prev&&prev.isLeech)||leech||lapses>=2)});
        }
      }
    }
    const aiItems=(aiBank&&Array.isArray(aiBank.items))?aiBank.items:[];
    const aiByNumId=new Map();
    const usedIds=new Set();
    for(const it of aiItems){
      if(!it)continue;
      let nid=(typeof it.id==='number'&&it.id>=200000)?it.id:nclexProStableAiNumericId(it.aiId||it.stem);
      while(usedIds.has(nid))nid++;
      usedIds.add(nid);
      aiByNumId.set(String(nid),it);
    }
    for(const [qid,h] of Object.entries(doc.questionHistory||{})){
      if(!h||!h.seen)continue;
      const sr=h.sr;
      const r=sr?nclexProFsrsRetrievability(sr,nowMs,0,fsrsOpt):((h.correct||0)/Math.max(1,h.seen));
      const misses=Math.max(0,(h.seen||0)-(h.correct||0));
      const lapses=Math.max((sr&&sr.lapses)||0,misses);
      const leech=Boolean((sr&&nclexProIsLeechSr(sr))||lapses>=3);
      const it=aiByNumId.get(String(qid));
      if(!it)continue;
      const loss=(1-r)+lapses*0.4;
      const bkts=(it.plateBuckets||[]).map(canonBucket).filter(Boolean);
      for(const b of bkts)if(loss>0.12&&!_nclexProBadKey(b))bucketLoss[b]=(bucketLoss[b]||0)+loss;
      const traps=it.trapRoles||[];
      for(const tr of traps){const ct=nclexProCanonTrapTag(tr);if(loss>0.12&&!_nclexProBadKey(ct))trapLoss[ct]=(trapLoss[ct]||0)+loss;}
      for(const kn of (it.conditionNames||[]))touchCond(kn,r,lapses,leech,bkts[0]||'',traps);
      if((r<0.85||lapses>0)&&Array.isArray(it.factIds)){
        for(const fid of it.factIds){
          const lo=String(fid||'').trim().toLowerCase();if(!lo)continue;
          const fk=(it.kbKey||'')+'|'+lo,prev=weakFactMap.get(fk);
          if(!prev||r<prev.r)weakFactMap.set(fk,{kbKey:it.kbKey||undefined,factId:lo,condition:(it.conditionNames&&it.conditionNames[0])||undefined,plateBucket:bkts[0]||undefined,retrievabilityPct:Math.round(r*100),r,lapses:Math.max((prev&&prev.lapses)||0,lapses),isLeech:Boolean((prev&&prev.isLeech)||leech||lapses>=2)});
        }
      }
    }
    // Also fold cumulative conditionTotals & conceptTotals (captures published Saunders/LaCharity/Davis weaknesses!)
    for(const [name,tot] of Object.entries(doc.conditionTotals||{})){
      if(!tot||!tot.total)continue;
      const k=norm(name);
      if(!condAgg.has(k)){
        const acc=(tot.correct||0)/Math.max(1,tot.total);
        const misses=Math.max(0,tot.total-(tot.correct||0));
        if(acc<0.82||misses>0)condAgg.set(k,{name,seen:tot.total,rSum:acc*tot.total,lapses:misses,leeches:misses>=3?1:0,buckets:new Map(),traps:new Set()});
      }
    }
    for(const [name,tot] of Object.entries(doc.conceptTotals||{})){
      if(!tot||!tot.total)continue;
      const k=norm(name),prev=concAgg.get(k)||{name,correct:0,total:0};
      prev.correct+=(tot.correct||0);prev.total+=tot.total;
      concAgg.set(k,prev);
    }
    const weakConditions=[...condAgg.values()].map(c=>{
      const meanR=c.rSum/Math.max(1,c.seen);
      const wBuckets=[...c.buckets.entries()].filter(([,v])=>(v.rSum/Math.max(1,v.seen))<0.86||v.lapses>0).sort((a,b)=>(a[1].rSum/Math.max(1,a[1].seen))-(b[1].rSum/Math.max(1,b[1].seen))).map(([b])=>b);
      const score=(1-meanR)*100+c.leeches*18+Math.min(25,c.lapses*4);
      return{name:c.name,retrievabilityPct:Math.round(meanR*100),lapses:c.lapses,leeches:c.leeches,weakBuckets:wBuckets,weakTraps:[...c.traps].slice(0,5),_score:score};
    }).filter(c=>c.retrievabilityPct<88||c.lapses>0||c.leeches>0).sort((a,b)=>b._score-a._score).slice(0,12).map(({_score,...rest})=>rest);
    const weakConcepts=[...concAgg.values()].filter(c=>c.total>0).map(c=>({name:c.name,accuracyPct:Math.round((c.correct/c.total)*100),total:c.total})).filter(c=>c.accuracyPct<85).sort((a,b)=>a.accuracyPct-b.accuracyPct).slice(0,8);
    const weakFacts=[...weakFactMap.values()].sort((a,b)=>(Number(b.isLeech)-Number(a.isLeech))||(b.lapses-a.lapses)||(a.retrievabilityPct-b.retrievabilityPct)).slice(0,60).map(({r,...rest})=>rest);
    // v24.0: pick nearest UPCOMING exam date (daysToExam >= 0) so past exams never produce negative daysToExam.
    const nowDayMs=new Date(new Date(nowMs).getFullYear(),new Date(nowMs).getMonth(),new Date(nowMs).getDate()).getTime();
    const upcomingDecks=(Array.isArray(doc.customDecks)?doc.customDecks:[]).filter(d=>{
      if(!d||d.deleted||!d.examDate)return false;
      const dMs=_nclexProParseLocalDateMs(d.examDate);
      return Number.isFinite(dMs)&&Math.round((dMs-nowDayMs)/86400000)>=0;
    }).sort((a,b)=>String(a.examDate).localeCompare(String(b.examDate)));
    const soonest=upcomingDecks[0]||null;
    const daysToExam=soonest?Math.round((_nclexProParseLocalDateMs(soonest.examDate)-nowDayMs)/86400000):null;
    // v25.1: derive 4-Dimensional Spiral telemetry (NCJMM 6-step, weak Concept Bridges, and 4-Pillar Trap hits) from progress.attemptLog / progress.spiralTotals.
    const cjAgg=new Map(),bridgeAgg=new Map(),trapPillars=Object.create(null);
    const canonPillar=raw=>{
      const ct=nclexProCanonTrapTag(raw);
      if(!ct)return'';
      if(ct==='TwinContrast')return'TwinContrast';
      if(ct==='BedsideFirst'||ct==='OrderedEscalation')return'ActionSplit';
      if(ct==='HoldTriangle'||ct==='DynamicMonitor'||ct==='NeverClick')return'HoldNever';
      if(ct==='TrendSlope'||ct==='PseudoImprovement'||ct==='TherapyOvershoot')return'SlopeRedFlag';
      if(/delegat|scope/i.test(ct))return'DelegationScope';
      return ct;
    };
    const attempts=Array.isArray(doc.attemptLog)?doc.attemptLog:[];
    for(const ev of attempts){
      if(!ev||typeof ev!=='object')continue;
      const sc=typeof ev.sc==='number'&&Number.isFinite(ev.sc)?Math.max(0,Math.min(1,ev.sc)):(ev.ok?1:0);
      if(ev.cj&&typeof ev.cj==='string'){
        const step=ev.cj.trim();
        if(step){
          const rec=cjAgg.get(step)||{step,scoreSum:0,total:0};
          rec.scoreSum+=sc;rec.total++;
          cjAgg.set(step,rec);
        }
      }
      if(ev.bid&&typeof ev.bid==='string'){
        const bid=ev.bid.trim();
        if(bid){
          const rec=bridgeAgg.get(bid)||{bridgeId:bid,scoreSum:0,total:0,concepts:Array.isArray(ev.c)?ev.c.slice():[]};
          rec.scoreSum+=sc;rec.total++;
          bridgeAgg.set(bid,rec);
        }
      }
      if(!ev.ok&&ev.tr){
        const ct=nclexProCanonTrapTag(ev.tr);
        if(ct&&!_nclexProBadKey(ct))trapLoss[ct]=(trapLoss[ct]||0)+0.8;
        const pil=canonPillar(ev.tr);
        if(pil&&!_nclexProBadKey(pil))trapPillars[pil]=(trapPillars[pil]||0)+1;
      }
    }
    if(!attempts.length&&doc.spiralTotals&&typeof doc.spiralTotals==='object'){
      const stNcj=doc.spiralTotals.ncjmm&&typeof doc.spiralTotals.ncjmm==='object'?doc.spiralTotals.ncjmm:{};
      for(const [step,val] of Object.entries(stNcj)){
        if(_nclexProBadKey(step)||!val||!val.t)continue;
        cjAgg.set(step,{step,scoreSum:Number(val.c)||0,total:Number(val.t)||0});
      }
      const stTraps=doc.spiralTotals.trapPillars&&typeof doc.spiralTotals.trapPillars==='object'?doc.spiralTotals.trapPillars:{};
      for(const [pk,val] of Object.entries(stTraps)){
        if(_nclexProBadKey(pk))continue;
        const n=typeof val==='number'?val:Number(val&&val.misses);
        if(Number.isFinite(n)&&n>0)trapPillars[pk]=Math.trunc(n);
      }
    }
    const weakCjmms=[...cjAgg.values()].filter(x=>x.total>0).map(x=>({step:x.step,accuracyPct:Math.round((x.scoreSum/x.total)*100),total:x.total})).filter(x=>x.accuracyPct<82).sort((a,b)=>a.accuracyPct-b.accuracyPct).slice(0,4);
    const weakBridges=[...bridgeAgg.values()].filter(x=>x.total>0).map(x=>({bridgeId:x.bridgeId,accuracyPct:Math.round((x.scoreSum/x.total)*100),total:x.total,concepts:x.concepts})).filter(x=>x.accuracyPct<82).sort((a,b)=>a.accuracyPct-b.accuracyPct).slice(0,6);
    rx={
      version:'2.0',
      scopeName:soonest?soonest.name:'NCLEX Pro Cloud Progress',
      examDate:soonest?soonest.examDate:null,
      daysToExam,
      quarter:'',
      examBlock:'',
      weakConditions,
      weakConcepts,
      weakBuckets:Object.entries(bucketLoss).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([k])=>k),
      weakTraps:Object.entries(trapLoss).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([k])=>k).slice(0,8),
      weakFactIds:weakFacts,
      leechFactIds:weakFacts.filter(f=>f.isLeech).map(f=>f.kbKey?{kbKey:f.kbKey,factId:f.factId}:f.factId),
      conceptCri:[],
      weakCjmms,
      weakBridges,
      weakTrapsByPillar:{...trapPillars},
    };
  }else{
    throw new Error('Unrecognized JSON format: expected an NCLEX Pro Weak-Tag Prescription or Progress backup.');
  }

  // Resolve prescription tags against the active LATTE Knowledge Base
  const fv=kb?kbFactView(kb,{boxTableFirst:true}):{conditions:[]};
  const cat=kbCollectScopeCatalog(fv.conditions);
  const km=nclexProKbMeta(kb);
  const matchedCondIds=[],matchedCondNames=[];
  const seenCondId=new Set();
  const addCondEntry=entry=>{
    if(!entry||seenCondId.has(String(entry.id)))return;
    seenCondId.add(String(entry.id));
    matchedCondIds.push(entry.id);
    matchedCondNames.push(entry.name);
  };
  const findKbCondition=rawName=>{
    const q=norm(rawName);
    if(!q||q.length<2)return null;
    for(const c of fv.conditions){
      if(c.entryRole==='concept')continue;
      if(norm(c.name)===q||(c.aliases||[]).some(a=>norm(a)===q))return c;
    }
    for(const c of fv.conditions){
      if(c.entryRole==='concept')continue;
      const cn=norm(c.name);
      if(q.length>=4&&cn.length>=4&&(cn.includes(q)||q.includes(cn)))return c;
      if((c.aliases||[]).some(a=>{const an=norm(a);return an.length>=4&&(an.includes(q)||q.includes(an));}))return c;
    }
    return null;
  };
  for(const wc of rx.weakConditions){const hit=findKbCondition(wc&&wc.name);if(hit)addCondEntry(hit);}

  // v22.6: enforce KB isolation on both weakFactIds and leechFactIds (supporting {kbKey,factId}, "kbKey|factId", and blocking legacy bare leech IDs that belonged to a foreign KB).
  const matchedWeakFactIds=[],matchedLeechFactIds=[];
  const seenFid=new Set(),seenLeech=new Set(),foreignFactIds=new Set(),matchedSameKbFids=new Set();
  const parseScopedFact=entry=>{
    if(!entry)return{kbKey:'',factId:''};
    if(typeof entry==='object')return{kbKey:String(entry.kbKey||'').trim(),factId:String(entry.factId||'').trim().toLowerCase()};
    const raw=String(entry).trim();
    const pipe=raw.indexOf('|');
    if(pipe>0)return{kbKey:raw.slice(0,pipe).trim(),factId:raw.slice(pipe+1).trim().toLowerCase()};
    return{kbKey:'',factId:raw.toLowerCase()};
  };
  const sameKbLeechIds=new Set();
  const parsedLeeches=[];
  for(const rawL of (rx.leechFactIds||[])){
    const p=parseScopedFact(rawL);
    if(!p.factId)continue;
    if(p.kbKey&&km.kbKey&&p.kbKey!==km.kbKey){foreignFactIds.add(p.factId);continue;}
    parsedLeeches.push(p);
    sameKbLeechIds.add(p.factId);
  }
  for(const wf of (rx.weakFactIds||[])){
    const p=parseScopedFact(wf);
    if(!p.factId)continue;
    if(p.kbKey&&km.kbKey&&p.kbKey!==km.kbKey){foreignFactIds.add(p.factId);continue;}
    if(!km.factMap.has(p.factId))continue;
    if(p.kbKey&&km.kbKey&&p.kbKey===km.kbKey)matchedSameKbFids.add(p.factId);
    if(!seenFid.has(p.factId)){seenFid.add(p.factId);matchedWeakFactIds.push(p.factId);}
    if((wf&&typeof wf==='object'&&wf.isLeech)||sameKbLeechIds.has(p.factId)){
      if(!seenLeech.has(p.factId)){seenLeech.add(p.factId);matchedLeechFactIds.push(p.factId);}
    }
    const fm=km.factMap.get(p.factId);
    if(fm&&fm.conditionName){const hit=findKbCondition(fm.conditionName);if(hit)addCondEntry(hit);}
  }
  for(const p of parsedLeeches){
    if(!km.factMap.has(p.factId)||seenLeech.has(p.factId))continue;
    if(!p.kbKey&&foreignFactIds.has(p.factId)&&!matchedSameKbFids.has(p.factId))continue;
    seenLeech.add(p.factId);matchedLeechFactIds.push(p.factId);
  }

  const matchedConcepts=[];
  const seenConcept=new Set();
  const tryMatchConcept=rawName=>{
    const q=norm(rawName);if(!q)return;
    for(const rec of cat.concepts){
      const rk=norm(rec.name);
      if(rk===q||(q.length>=4&&rk.length>=4&&(rk.includes(q)||q.includes(rk)))){
        if(!seenConcept.has(rec.key)){seenConcept.add(rec.key);matchedConcepts.push(rec.name);}
      }
    }
  };
  for(const wc of rx.weakConcepts)tryMatchConcept(wc&&wc.name);
  for(const cid of matchedCondIds){
    const entry=fv.conditions.find(c=>String(c.id)===String(cid));
    if(entry&&entry.concept)tryMatchConcept(entry.concept);
  }

  // v25.1: match weak Concept Bridges against active KB derived bridges & incorporate weakest NCJMM steps into focusContextText.
  const matchedBridges=[];
  const seenBridgeId=new Set();
  const kbBridges=Array.isArray(km.bridges)?km.bridges:[];
  for(const wb of (rx.weakBridges||[])){
    const wbId=typeof wb==='string'?wb.trim():String((wb&&wb.bridgeId)||'').trim();
    const wbConcepts=Array.isArray(wb&&wb.concepts)
      ?wb.concepts.map(norm).filter(Boolean)
      :[wb&&wb.sourceConcept,wb&&wb.targetConcept].map(norm).filter(Boolean);
    for(const br of kbBridges){
      if(seenBridgeId.has(br.bridgeId))continue;
      const idHit=wbId&&br.bridgeId.toLowerCase()===wbId.toLowerCase();
      const pairHit=wbConcepts.length>=2&&wbConcepts.includes(norm(br.sourceConcept))&&wbConcepts.includes(norm(br.targetConcept));
      if(idHit||pairHit){
        seenBridgeId.add(br.bridgeId);
        matchedBridges.push(br);
        const trig=findKbCondition(br.triggerExemplarName);
        if(trig)addCondEntry(trig);
        tryMatchConcept(br.sourceConcept);
        tryMatchConcept(br.targetConcept);
      }
    }
  }

  // Build concise focus lines so ngFocusPlan boosts unused & unlocked-leech facts in weak (Condition, P-LATE, Trap) cells
  const focusLines=[];
  for(const wc of rx.weakConditions.slice(0,8)){
    if(!wc||!wc.name)continue;
    const hit=findKbCondition(wc.name);
    if(fv.conditions.length>0&&!hit)continue;
    const label=hit?hit.name:wc.name;
    const bkts=(wc.weakBuckets&&wc.weakBuckets.length?wc.weakBuckets:rx.weakBuckets).slice(0,3);
    const traps=(wc.weakTraps&&wc.weakTraps.length?wc.weakTraps:rx.weakTraps).slice(0,2);
    const detail=[bkts.length?bkts.join('/'):'',traps.length?'traps: '+traps.join(', '):''].filter(Boolean).join(' · ');
    focusLines.push(detail?`${label} — ${detail}`:label);
  }
  if(!focusLines.length&&matchedCondNames.length){
    for(const nm of matchedCondNames.slice(0,6)){
      const bkts=rx.weakBuckets.slice(0,2).join('/');
      focusLines.push(bkts?`${nm} — ${bkts}`:nm);
    }
  }
  const bktStr=rx.weakBuckets.slice(0,3).join(', ');
  const trapStr=rx.weakTraps.slice(0,4).join(', ');
  const cjmmStr=(rx.weakCjmms||[]).slice(0,3).map(x=>{
    if(typeof x==='string')return x;
    if(!x||!x.step)return '';
    const p=typeof x.accuracyPct==='number'?x.accuracyPct:(typeof x.pct==='number'?x.pct:null);
    return p!==null?`${x.step} (${p}%)`:x.step;
  }).filter(Boolean).join(', ');
  const bridgeStr=matchedBridges.slice(0,3).map(b=>`${b.sourceConcept} → ${b.targetConcept} (${b.triggerExemplarName})`).join('; ');
  const horizonStr=(typeof rx.daysToExam==='number'&&rx.daysToExam>=0)?` (${rx.daysToExam}d to exam)`:'';
  const focusContextText=[
    `NCLEX Pro FSRS Remediation — ${rx.scopeName}${horizonStr}.`,
    bktStr?`Prioritize weak P-LATE buckets: ${bktStr}.`:'',
    cjmmStr?`Target weakest NCJMM cognitive step(s): ${cjmmStr}.`:'',
    bridgeStr?`Emphasize cross-concept cascade bridge(s): ${bridgeStr}.`:'',
    trapStr?`Test recurring exam traps: ${trapStr}.`:'',
    matchedLeechFactIds.length?`Re-angle ${matchedLeechFactIds.length} lapsed leech fact(s) in fresh clinical stems rather than verbatim recall.`:'',
  ].filter(Boolean).join(' ');

  const hasTwinTrap=rx.weakTraps.some(t=>/twin/i.test(t))||rx.weakConditions.some(c=>(c.weakTraps||[]).some(t=>/twin/i.test(t)));
  const suggestedCaseMixMode=matchedBridges.length>0
    ?'cascade'
    :(hasTwinTrap&&matchedCondIds.length>=2?'differential':(matchedConcepts.length>=2&&!matchedCondIds.length?'cascade':'comorbid'));
  const suggestedCaseTypes={
    sata:true,
    bowtie:rx.weakBuckets.includes('Treat')||rx.weakTraps.some(t=>/priority|safety|hold/i.test(t)),
    matrix:hasTwinTrap||rx.weakBuckets.includes('Analyze'),
    trend:rx.weakBuckets.includes('Look')||rx.weakBuckets.includes('Analyze')||matchedBridges.length>0,
    cloze:rx.weakBuckets.includes('Patho')||rx.weakBuckets.includes('Educate'),
  };

  return{
    ...rx,
    matchedConditionIds:matchedCondIds,
    matchedConditionNames:matchedCondNames,
    matchedConcepts,
    matchedBridges,
    matchedWeakFactIds,
    matchedLeechFactIds,
    focusOutcomesText:focusLines.join('\n'),
    focusContextText,
    suggestedCaseMixMode,
    suggestedCaseTypes,
  };
}
async function nclexProPullWeakTagPrescription({url=NCLEX_PRO_DEFAULT_URL,passphrase='',kb=null,onStatus}={}){
  // v25.1: hoist session above try so derived X-Vault-Token is also scrubbed from caught error messages.
  let session=null;
  const scrub=m=>nclexProScrubSecret(m,passphrase,session&&session.token);
  try{
    session=await nclexProVaultSession(url,passphrase,onStatus);
    onStatus?.('Pulling encrypted FSRS progress & tag metadata…');
    const headers={'X-Vault-Token':session.token};
    const [progRes,aiRes,fcRes]=await Promise.all([
      nclexProFetch(session.base+'/api/progress',{headers,cache:'no-store'},session.base),
      nclexProFetch(session.base+'/api/ai-bank',{headers,cache:'no-store'},session.base).catch(()=>null),
      nclexProFetch(session.base+'/api/ai-flashcards',{headers,cache:'no-store'},session.base).catch(()=>null),
    ]);
    if(progRes.status===401){
      if(progRes.headers&&progRes.headers.get&&progRes.headers.get('X-Proxy-Source')==='suite-auth')throw new Error('Study Suite vault session expired. Unlock Study Suite again.');
      nclexProClearVaultKeyCache();throw new Error('Incorrect NCLEX Pro vault passphrase.');
    }
    if(progRes.status===429){const ra=progRes.headers&&progRes.headers.get&&progRes.headers.get('Retry-After');throw new Error('NCLEX Pro rate-limited (HTTP 429'+(ra?' — retry after '+ra+'s':'')+').');}
    if(!progRes.ok)throw new Error('Failed to read NCLEX Pro progress ('+progRes.status+').');
    // v23.4: pass endpoint-bound v2 blobKey AAD for each vault record so cross-endpoint ciphertext swaps fail authentication.
    const progRec=await progRes.json();
    const progress=await session.decryptRec(progRec,'progress:v2');
    if(!progress)throw new Error('No study progress stored in NCLEX Pro cloud vault yet.');
    const aiBank=(aiRes&&aiRes.ok)?await session.decryptRec(await aiRes.json(),'ai_bank:v1').catch(()=>null):null;
    const aiFlashcards=(fcRes&&fcRes.ok)?await session.decryptRec(await fcRes.json(),'ai_flashcards:v1').catch(()=>null):null;
    const analyzed=nclexProAnalyzeWeakTagPrescription(progress,{aiBank,aiFlashcards,kb});
    // v22.6: retain raw decrypted payloads non-enumerably so switching active KBs re-analyzes against the full cloud snapshot without re-fetching.
    Object.defineProperty(analyzed,'_rawPull',{value:{progress,aiBank,aiFlashcards},enumerable:false,configurable:true});
    return analyzed;
  }catch(e){
    throw new Error(scrub(e&&e.message?e.message:String(e)));
  }
}
function nclexProApplyPrescriptionToNclex(rx,{unlockLeeches=true}={},setters={}){
  if(!rx)return{appliedConditions:0,appliedConcepts:0,unlockedLeeches:0};
  const condIds=Array.isArray(rx.matchedConditionIds)?rx.matchedConditionIds:[];
  const concepts=Array.isArray(rx.matchedConcepts)?rx.matchedConcepts:[];
  if(condIds.length>0){
    setters.setKbSelectedConditionIds?.(condIds);
    setters.setKbSelectedConcepts?.([]);
  }else if(concepts.length>0){
    setters.setKbSelectedConcepts?.(concepts);
  }
  setters.setKbTiers?.([1,2]);
  if(rx.focusOutcomesText)setters.setOutcomes?.(rx.focusOutcomesText);
  if(rx.focusContextText)setters.setFocusContext?.(rx.focusContextText);
  const leeches=unlockLeeches&&Array.isArray(rx.matchedLeechFactIds)?rx.matchedLeechFactIds:[];
  setters.setRxUnlockedFactIds?.(leeches);
  return{appliedConditions:condIds.length,appliedConcepts:condIds.length?0:concepts.length,unlockedLeeches:leeches.length};
}
function nclexProApplyPrescriptionToCases(rx,{unlockLeeches=true,maxConditions=6}={},setters={}){
  if(!rx)return{appliedConditions:0,appliedConcepts:0,unlockedLeeches:0};
  const condIds=(Array.isArray(rx.matchedConditionIds)?rx.matchedConditionIds:[]).slice(0,Math.max(1,maxConditions));
  const concepts=Array.isArray(rx.matchedConcepts)?rx.matchedConcepts:[];
  if(condIds.length===1&&Array.isArray(rx.matchedBridges)&&rx.matchedBridges.length>0&&concepts.length>=2){
    setters.setConditionId?.(condIds[0]);
    setters.setCaseExtraConditionIds?.(condIds);
    setters.setCaseSelectedConcepts?.(concepts.slice(0,4));
    setters.setCaseRunMode?.('mixed');
    setters.setCaseMixMode?.('cascade');
  }else if(condIds.length===1){
    setters.setConditionId?.(condIds[0]);
    setters.setCaseExtraConditionIds?.([]);
    setters.setCaseSelectedConcepts?.([]);
  }else if(condIds.length>1){
    // v22.6: also sync primary conditionId to condIds[0] so the dropdown matches the prescribed multi-condition scope.
    setters.setConditionId?.(condIds[0]);
    setters.setCaseExtraConditionIds?.(condIds);
    setters.setCaseSelectedConcepts?.([]);
    setters.setCaseRunMode?.('mixed');
    if(rx.suggestedCaseMixMode)setters.setCaseMixMode?.(rx.suggestedCaseMixMode);
  }else if(concepts.length>0){
    setters.setCaseSelectedConcepts?.(concepts.slice(0,4));
    setters.setCaseRunMode?.('mixed');
    if(rx.suggestedCaseMixMode)setters.setCaseMixMode?.(rx.suggestedCaseMixMode);
  }
  setters.setIncludeTier2?.(true);
  // v22.6: forward FSRS weak-bucket & trap focus lines into CaseStudyGenerator -> caseBuildPrompt.
  if(rx.focusOutcomesText)setters.setCaseFocusOutcomes?.(rx.focusOutcomesText);
  if(rx.focusContextText)setters.setCaseFocusContext?.(rx.focusContextText);
  if(rx.suggestedCaseTypes&&typeof setters.setTypes==='function'){
    setters.setTypes(prev=>{
      const next={...prev};
      for(const [k,v] of Object.entries(rx.suggestedCaseTypes))if(v)next[k]=true;
      return next;
    });
  }
  const leeches=unlockLeeches&&Array.isArray(rx.matchedLeechFactIds)?rx.matchedLeechFactIds:[];
  setters.setRxUnlockedCaseIds?.(leeches);
  return{appliedConditions:condIds.length,appliedConcepts:condIds.length?0:Math.min(4,concepts.length),unlockedLeeches:leeches.length};
}
// v25.1: apply Weak-Tag Prescription v2 directly to 04 · Anki Generator (scoping condition filter + focus/outcomes + leech/trap targeting).
function nclexProApplyPrescriptionToAnki(rx,{unlockLeeches=true}={},setters={}){
  if(!rx)return{appliedConditions:0,appliedConcepts:0,unlockedLeeches:0,query:''};
  const condNames=Array.isArray(rx.matchedConditionNames)?rx.matchedConditionNames:[];
  const concepts=Array.isArray(rx.matchedConcepts)?rx.matchedConcepts:[];
  const query=condNames.length?condNames.slice(0,6).join(', '):(concepts.length?concepts.slice(0,4).join(', '):'');
  if(query)setters.setConditionFilter?.(query);
  if(rx.weakTraps&&rx.weakTraps.length)setters.setIncludeTrapAudit?.(true);
  const leeches=unlockLeeches&&Array.isArray(rx.matchedLeechFactIds)?rx.matchedLeechFactIds:[];
  setters.setRxTargetFactIds?.(leeches);
  if(rx.focusOutcomesText)setters.setOutcomes?.(rx.focusOutcomesText);
  const leechNote=leeches.length?` Prioritize lapsed Leech fact IDs: ${leeches.slice(0,12).join(', ')}.`:'';
  const ankiFocus=(rx.focusContextText||'')+leechNote;
  if(ankiFocus.trim())setters.setFocusContext?.(ankiFocus.trim());
  return{appliedConditions:condNames.length,appliedConcepts:condNames.length?0:concepts.length,unlockedLeeches:leeches.length,query};
}
// v24.0 (NSS-L3): NclexProWeakTagBridge and NgWorksheetPanel moved to src/ui/01b-nclex-pro-ui.jsx.
// v22.4: Persistent per-KB Used-Fact Ledger for non-overlapping multi-wave Case Studies & NCLEX Generator continuation beyond 200.
// Keeps NCLEX and Case Study ledgers separate by default with opt-in cross-tab exclusion, LRU-evicts beyond GEN_LEDGER_MAX_KBS,
// and notifies subscribed components immediately without touching App-level React contexts.
const GEN_LEDGER_STORAGE_KEY='latte_gen_fact_ledger_v1';
const GEN_LEDGER_MAX_KBS=10;
const GEN_LEDGER_MAX_STEMS=60;
const GEN_LEDGER_MAX_TITLES=40;
const GEN_LEDGER_MAX_ANKI_REGISTRY=5000;
const MAX_NCLEX_TARGET=500;
const _genLedgerListeners=new Set();
function genLedgerSubscribe(fn){
  if(typeof fn!=='function')return()=>{};
  _genLedgerListeners.add(fn);
  return()=>{_genLedgerListeners.delete(fn);};
}
function _genLedgerNotify(kbKey,rec){
  for(const fn of _genLedgerListeners){try{fn(kbKey,rec);}catch{}}
}
function genLedgerKbKey(kb){
  if(!kb||typeof kb!=='object')return'';
  // v24.0: O(1) shallow-witness WeakMap hit before calling kbFactView or scanning conditions on render hot paths.
  const cache=genLedgerKbKey._cache||(genLedgerKbKey._cache=new WeakMap());
  const rawConds=Array.isArray(kb.conditions)?kb.conditions:[];
  const r0=rawConds[0],rN=rawConds[rawConds.length-1];
  const wSig=rawConds.length+':'+(Array.isArray(r0&&r0.facts)?r0.facts.length:0)+':'+(Array.isArray(rN&&rN.facts)?rN.facts.length:0)+':'+(Array.isArray(kb.medications)?kb.medications.length:0)+':'+(Array.isArray(kb.diagnostics)?kb.diagnostics.length:0)+':'+(Array.isArray(kb.scoringTools)?kb.scoringTools.length:0);
  const fastHit=cache.get(kb);
  if(fastHit&&fastHit.wSig===wSig&&fastHit.r0===r0&&fastHit.rN===rN)return fastHit.key;
  const view=typeof kbFactView==='function'?kbFactView(kb):kb;
  const conds=Array.isArray(view&&view.conditions)?view.conditions:[];
  let totalFacts=0,lastId='';
  const parts=[];
  for(const c of conds){
    if(!c)continue;
    const ids=(c.facts||[]).filter(f=>f&&f.id).map(f=>String(f.id).toLowerCase());
    if(!ids.length)continue;
    totalFacts+=ids.length;
    lastId=ids[ids.length-1];
    parts.push(String(c.id||c.name||'').trim().toLowerCase()+':'+ids.length+':'+ids[0]+':'+lastId);
  }
  if(!totalFacts)return'';
  const sig=parts.join('|')+'#'+totalFacts;
  if(fastHit&&fastHit.sig===sig){fastHit.wSig=wSig;fastHit.r0=r0;fastHit.rN=rN;return fastHit.key;}
  const key=typeof kbDigest==='function'?kbDigest(sig):('kb:'+totalFacts+':'+parts.length);
  cache.set(kb,{sig,wSig,r0,rN,key});
  return key;
}
// v23.2 (#2): canonical topic key shared across persistent ledger, Case Study rotation, and NCLEX batch spacing.
function genLedgerTopicKey(entryOrName){
  if(!entryOrName)return'';
  if(typeof entryOrName==='string')return entryOrName.replace(/\s+/g,' ').trim().toLowerCase();
  const base=String(entryOrName.condition||entryOrName.name||entryOrName.id||'').replace(/\s+/g,' ').trim().toLowerCase();
  if(!base)return'';
  return entryOrName.entityKind?(base+'::'+String(entryOrName.entityKind).trim().toLowerCase()):base;
}
function genLedgerEmptyRecord(kbKey=''){
  return{kbKey:String(kbKey||''),updatedAt:0,nclex:{factIds:[],topicIds:[],stems:[],runCount:0,questionCount:0},cases:{factIds:[],topicIds:[],titles:[],caseCount:0}};
}
function _genLedgerResolveStorage(storage){
  if(storage)return storage;
  try{return typeof localStorage!=='undefined'?localStorage:null;}catch{return null;}
}
function _genLedgerNormalizeRec(raw,kbKey){
  const base=genLedgerEmptyRecord(kbKey);
  if(!raw||typeof raw!=='object')return base;
  const uniqLower=arr=>[...new Set((Array.isArray(arr)?arr:[]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean))];
  const uniqText=(arr,max)=>[...new Set((Array.isArray(arr)?arr:[]).map(x=>String(x||'').replace(/\s+/g,' ').trim()).filter(Boolean))].slice(-max);
  const n=raw.nclex&&typeof raw.nclex==='object'?raw.nclex:{};
  const c=raw.cases&&typeof raw.cases==='object'?raw.cases:{};
  return{
    kbKey:String(kbKey||raw.kbKey||''),
    updatedAt:Math.max(0,Number(raw.updatedAt)||0),
    nclex:{factIds:uniqLower(n.factIds),topicIds:uniqLower(n.topicIds),stems:uniqText(n.stems,GEN_LEDGER_MAX_STEMS),runCount:Math.max(0,Math.floor(Number(n.runCount)||0)),questionCount:Math.max(0,Math.floor(Number(n.questionCount)||0))},
    cases:{factIds:uniqLower(c.factIds),topicIds:uniqLower(c.topicIds),titles:uniqText(c.titles,GEN_LEDGER_MAX_TITLES),caseCount:Math.max(0,Math.floor(Number(c.caseCount)||0))}
  };
}
function _genLedgerNormalizeAnkiRegistry(raw){
  const out=Object.create(null);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
  for(const [h,v] of Object.entries(raw)){
    if(!h||h==='__proto__'||h==='constructor'||h==='prototype'||!v||typeof v!=='object')continue;
    out[h]={
      quarter:String(v.quarter||'').slice(0,24),
      kbKey:String(v.kbKey||'').slice(0,64),
      concept:String(v.concept||'').slice(0,80),
      exportedAt:typeof v.exportedAt==='string'?v.exportedAt:'',
    };
  }
  return out;
}
function _genLedgerReadStore(storage){
  const st=_genLedgerResolveStorage(storage);
  const byKb=Object.create(null);
  let ankiRegistry=Object.create(null);
  if(!st||typeof st.getItem!=='function')return{schemaVersion:1,byKb,ankiRegistry};
  try{
    const raw=st.getItem(GEN_LEDGER_STORAGE_KEY);
    if(!raw)return{schemaVersion:1,byKb,ankiRegistry};
    const parsed=JSON.parse(raw);
    if(parsed&&typeof parsed==='object'&&parsed.byKb&&typeof parsed.byKb==='object'){
      for(const [k,v] of Object.entries(parsed.byKb)){
        if(!k||k==='__proto__'||k==='constructor'||k==='prototype')continue;
        byKb[k]=_genLedgerNormalizeRec(v,k);
      }
    }
    if(parsed&&typeof parsed==='object'&&parsed.ankiRegistry&&typeof parsed.ankiRegistry==='object'){
      ankiRegistry=_genLedgerNormalizeAnkiRegistry(parsed.ankiRegistry);
    }
  }catch{}
  return{schemaVersion:1,byKb,ankiRegistry};
}
function _genLedgerWriteStore(store,kbKey,storage,rec){
  const st=_genLedgerResolveStorage(storage);
  if(st&&typeof st.setItem==='function'){
    const entries=Object.entries(store.byKb||{}).filter(([,v])=>v&&((v.nclex&&(v.nclex.factIds.length||v.nclex.topicIds.length))||(v.cases&&(v.cases.factIds.length||v.cases.topicIds.length))));
    entries.sort((a,b)=>(b[1].updatedAt||0)-(a[1].updatedAt||0));
    const trimmed=Object.create(null);
    for(const [k,v] of entries.slice(0,GEN_LEDGER_MAX_KBS))trimmed[k]=v;
    const regRaw=_genLedgerNormalizeAnkiRegistry(store.ankiRegistry);
    const regEntries=Object.entries(regRaw).sort((a,b)=>String(b[1].exportedAt||'').localeCompare(String(a[1].exportedAt||''))).slice(0,GEN_LEDGER_MAX_ANKI_REGISTRY);
    const trimmedReg=Object.create(null);
    for(const [h,v] of regEntries)trimmedReg[h]=v;
    const hasReg=regEntries.length>0;
    try{
      if(!Object.keys(trimmed).length&&!hasReg&&typeof st.removeItem==='function')st.removeItem(GEN_LEDGER_STORAGE_KEY);
      else st.setItem(GEN_LEDGER_STORAGE_KEY,JSON.stringify(hasReg?{schemaVersion:1,byKb:trimmed,ankiRegistry:trimmedReg}:{schemaVersion:1,byKb:trimmed}));
    }catch{}
  }
  _genLedgerNotify(kbKey,rec);
}
function genLedgerLoadAnkiRegistry(storage){
  return _genLedgerReadStore(storage).ankiRegistry;
}
function genLedgerRecordAnkiRegistry(entries,storage){
  const list=Array.isArray(entries)?entries:[];
  if(!list.length)return{recorded:0};
  const store=_genLedgerReadStore(storage);
  let recorded=0;
  for(const e of list){
    if(!e||!e.hash||e.hash==='__proto__'||e.hash==='constructor'||e.hash==='prototype')continue;
    const clean={
      quarter:String(e.quarter||'').slice(0,24),
      kbKey:String(e.kbKey||'').slice(0,64),
      concept:String(e.concept||'').slice(0,80),
      exportedAt:typeof e.exportedAt==='string'&&e.exportedAt?e.exportedAt:new Date().toISOString(),
    };
    const prev=Object.prototype.hasOwnProperty.call(store.ankiRegistry,e.hash)?store.ankiRegistry[e.hash]:null;
    // v25.1: preserve earliest export provenance on collision (matching SuiteVaultClient._mergeLedgers) so re-exporting without skipping never erases the prior quarter record.
    if(!prev){
      recorded++;
      store.ankiRegistry[e.hash]=clean;
    }else if(clean.exportedAt&&(!prev.exportedAt||clean.exportedAt<prev.exportedAt)){
      store.ankiRegistry[e.hash]={quarter:clean.quarter||prev.quarter,kbKey:clean.kbKey||prev.kbKey,concept:clean.concept||prev.concept,exportedAt:clean.exportedAt};
    }else if((!prev.quarter&&clean.quarter)||(!prev.concept&&clean.concept)){
      store.ankiRegistry[e.hash]={...prev,quarter:prev.quarter||clean.quarter,concept:prev.concept||clean.concept};
    }
  }
  _genLedgerWriteStore(store,'',storage,null);
  return{recorded,total:Object.keys(store.ankiRegistry).length};
}
function genLedgerLoad(kb,storage){
  const kbKey=genLedgerKbKey(kb);
  if(!kbKey)return genLedgerEmptyRecord('');
  const store=_genLedgerReadStore(storage);
  return _genLedgerNormalizeRec(store.byKb[kbKey],kbKey);
}
function genLedgerRecord(kb,kind,{factIds=[],topicIds=[],stems=[],titles=[],questionDelta=0,caseDelta=0,runDelta=0}={},storage){
  const kbKey=genLedgerKbKey(kb);
  if(!kbKey||(kind!=='nclex'&&kind!=='cases'))return genLedgerEmptyRecord(kbKey);
  const store=_genLedgerReadStore(storage);
  const rec=_genLedgerNormalizeRec(store.byKb[kbKey],kbKey);
  const addIds=arr=>{
    const seen=new Set(rec[kind].factIds);
    for(const id of Array.isArray(arr)?arr:[]){const lo=String(id||'').trim().toLowerCase();if(lo&&!seen.has(lo)){seen.add(lo);rec[kind].factIds.push(lo);}}
  };
  const addTopics=arr=>{
    const seen=new Set(rec[kind].topicIds);
    for(const tp of Array.isArray(arr)?arr:[]){const k=genLedgerTopicKey(tp);if(k&&!seen.has(k)){seen.add(k);rec[kind].topicIds.push(k);}}
  };
  addIds(factIds);
  addTopics(topicIds);
  // v23.2 (#2): also auto-derive owning KB topic keys for every recorded factId so topic-level progress stays accurate across sessions even for callers passing only factIds.
  if(Array.isArray(factIds)&&factIds.length&&kb){
    const idSet=new Set(factIds.map(x=>String(x||'').trim().toLowerCase()).filter(Boolean));
    if(idSet.size){
      const view=typeof kbFactView==='function'?kbFactView(kb):kb;
      const derived=[];
      for(const c of (view&&Array.isArray(view.conditions)?view.conditions:[])){
        if(!c||!Array.isArray(c.facts))continue;
        if(c.facts.some(f=>f&&f.id&&idSet.has(String(f.id).trim().toLowerCase()))){
          const tk=genLedgerTopicKey(c);
          if(tk)derived.push(tk);
        }
      }
      addTopics(derived);
    }
  }
  if(kind==='nclex'){
    const seenS=new Set(rec.nclex.stems);
    for(const s of Array.isArray(stems)?stems:[]){const cl=String(s||'').replace(/\s+/g,' ').trim();if(cl&&!seenS.has(cl)){seenS.add(cl);rec.nclex.stems.push(cl);}}
    if(rec.nclex.stems.length>GEN_LEDGER_MAX_STEMS)rec.nclex.stems=rec.nclex.stems.slice(-GEN_LEDGER_MAX_STEMS);
    rec.nclex.runCount+=Math.max(0,Math.floor(Number(runDelta)||0));
    rec.nclex.questionCount+=Math.max(0,Math.floor(Number(questionDelta)||0));
  }else{
    const seenT=new Set(rec.cases.titles);
    for(const ti of Array.isArray(titles)?titles:[]){const cl=String(ti||'').replace(/\s+/g,' ').trim();if(cl&&!seenT.has(cl)){seenT.add(cl);rec.cases.titles.push(cl);}}
    if(rec.cases.titles.length>GEN_LEDGER_MAX_TITLES)rec.cases.titles=rec.cases.titles.slice(-GEN_LEDGER_MAX_TITLES);
    rec.cases.caseCount+=Math.max(0,Math.floor(Number(caseDelta)||0));
  }
  rec.updatedAt=Date.now();
  store.byKb[kbKey]=rec;
  _genLedgerWriteStore(store,kbKey,storage,rec);
  return rec;
}
function genLedgerReset(kb,scope='both',storage){
  const kbKey=genLedgerKbKey(kb);
  if(!kbKey)return genLedgerEmptyRecord('');
  const store=_genLedgerReadStore(storage);
  const rec=_genLedgerNormalizeRec(store.byKb[kbKey],kbKey);
  if(scope==='nclex'||scope==='both')rec.nclex={factIds:[],topicIds:[],stems:[],runCount:0,questionCount:0};
  if(scope==='cases'||scope==='both')rec.cases={factIds:[],topicIds:[],titles:[],caseCount:0};
  rec.updatedAt=Date.now();
  if(!rec.nclex.factIds.length&&!rec.nclex.topicIds.length&&!rec.cases.factIds.length&&!rec.cases.topicIds.length)delete store.byKb[kbKey];
  else store.byKb[kbKey]=rec;
  const out=_genLedgerNormalizeRec(store.byKb[kbKey],kbKey);
  _genLedgerWriteStore(store,kbKey,storage,out);
  return out;
}
function genLedgerExcludeSet(rec,primaryKind,{excludeOwn=true,excludeOther=false}={}){
  const out=new Set();
  if(!rec||typeof rec!=='object')return out;
  const own=primaryKind==='cases'?rec.cases:rec.nclex;
  const other=primaryKind==='cases'?rec.nclex:rec.cases;
  if(excludeOwn&&own&&Array.isArray(own.factIds))for(const id of own.factIds)if(id)out.add(String(id).toLowerCase());
  if(excludeOther&&other&&Array.isArray(other.factIds))for(const id of other.factIds)if(id)out.add(String(id).toLowerCase());
  return out;
}
function genLedgerExcludeTopicSet(rec,primaryKind,{excludeOwn=true,excludeOther=false}={}){
  const out=new Set();
  if(!rec||typeof rec!=='object')return out;
  const own=primaryKind==='cases'?rec.cases:rec.nclex;
  const other=primaryKind==='cases'?rec.nclex:rec.cases;
  if(excludeOwn&&own&&Array.isArray(own.topicIds))for(const k of own.topicIds){const nk=genLedgerTopicKey(k);if(nk)out.add(nk);}
  if(excludeOther&&other&&Array.isArray(other.topicIds))for(const k of other.topicIds){const nk=genLedgerTopicKey(k);if(nk)out.add(nk);}
  return out;
}
function genLedgerScopeStats(factsOrGroups,excludeSet){
  const ex=excludeSet&&typeof excludeSet.has==='function'?excludeSet:new Set();
  const seen=new Set();
  let excluded=0;
  for(const item of Array.isArray(factsOrGroups)?factsOrGroups:[]){
    const list=item&&Array.isArray(item.facts)?item.facts:[item];
    for(const f of list){
      if(!f||!f.id)continue;
      const lo=String(f.id).toLowerCase();
      if(seen.has(lo))continue;
      seen.add(lo);
      if(ex.has(lo))excluded++;
    }
  }
  return{total:seen.size,excluded,remaining:Math.max(0,seen.size-excluded)};
}
function genLedgerTopicScopeStats(entriesOrGroups,excludeFactSet,excludeTopicSet){
  const exF=excludeFactSet&&typeof excludeFactSet.has==='function'?excludeFactSet:new Set();
  const exT=excludeTopicSet&&typeof excludeTopicSet.has==='function'?excludeTopicSet:new Set();
  const seenTopics=new Map();
  for(const entry of Array.isArray(entriesOrGroups)?entriesOrGroups:[]){
    if(!entry||typeof entry!=='object')continue;
    const facts=Array.isArray(entry.facts)?entry.facts.filter(f=>f&&f.id):[];
    if(!facts.length)continue;
    const tk=genLedgerTopicKey(entry);
    if(!tk)continue;
    const hit=exT.has(tk)||facts.some(f=>exF.has(String(f.id).toLowerCase()));
    seenTopics.set(tk,Boolean(seenTopics.get(tk)||hit));
  }
  const totalTopics=seenTopics.size;
  let coveredTopics=0;
  for(const v of seenTopics.values())if(v)coveredTopics++;
  const untouchedTopics=Math.max(0,totalTopics-coveredTopics);
  const pct=totalTopics?Math.round((coveredTopics/totalTopics)*100):0;
  return{totalTopics,coveredTopics,untouchedTopics,pct};
}
// v23.2 (#2): inspect current-KB packet entries that failed validation and were not auto-committed to the ledger,
// returning their cited fact IDs, covered topic keys, and titles so the user can opt into marking them used in 1 click.
function caseCollectUnrecordedPacketTopics(packet,activeKB,excludeFactSet,excludeTopicSet){
  const exF=excludeFactSet&&typeof excludeFactSet.has==='function'?excludeFactSet:new Set();
  const exT=excludeTopicSet&&typeof excludeTopicSet.has==='function'?excludeTopicSet:new Set();
  const factIds=new Set(),topicIds=new Set(),titles=[];
  let count=0;
  for(const p of Array.isArray(packet)?packet:[]){
    if(!p||!p.caseStudy)continue;
    if(p.artifactSource&&typeof artifactSourceCurrent==='function'&&!artifactSourceCurrent(p.artifactSource,activeKB))continue;
    const errs=(p.issues||[]).filter(x=>x&&x.sev==='error');
    if(!errs.length)continue;
    const fx=(p.artifactSource&&p.artifactSource.factIndex)||(activeKB&&typeof buildFactIndex==='function'?buildFactIndex(activeKB):null);
    const cited=typeof caseAllFactIds==='function'?caseAllFactIds(p.caseStudy):[];
    const pTopics=[];
    for(const id of cited){
      const lo=String(id||'').toLowerCase();
      const hit=fx&&fx.get(lo);
      if(hit&&hit.condition){const tk=genLedgerTopicKey(hit.condition);if(tk&&!pTopics.includes(tk))pTopics.push(tk);}
    }
    const alreadySaved=(pTopics.length>0&&pTopics.every(tk=>exT.has(tk)))||(cited.length>0&&cited.every(id=>exF.has(String(id||'').toLowerCase())));
    if(alreadySaved)continue;
    count++;
    for(const id of cited){const lo=String(id||'').toLowerCase();if(lo)factIds.add(lo);}
    for(const tk of pTopics)topicIds.add(tk);
    if(p.caseStudy.title)titles.push(p.caseStudy.title);
  }
  return{count,factIds:[...factIds],topicIds:[...topicIds],titles};
}
// v24.0 (NSS-L3): GenLedgerControl, useGenLedger, Case/NCLEX/Anki/Gizmo/KB audit UI components moved to src/ui/01b-nclex-pro-ui.jsx.
/* ── END NCLEX PRO & LEDGER CORE ── */
