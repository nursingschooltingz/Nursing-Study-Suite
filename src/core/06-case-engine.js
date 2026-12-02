// ══════════════════════════════════════════════════════════════════════════
// TOOL: Clinical Case Study Generator
// A Knowledge Base consumer, like the NCLEX Generator. It never re-reads source
// PDFs: it selects a grounded fact packet from the shared KB, asks the model for a
// strict JSON unfolding case, then validates every datum, answer, and rationale
// against real fact IDs in code before rendering.
// ══════════════════════════════════════════════════════════════════════════

// ── Balanced fact selector ──
// Chat's correction: a naive .slice(0,N) per bucket can silently drop the later
// emergency finding, the hold parameter, or the only diagnostic value a stage needs.
// So: filter by allowed tiers, sort each bucket safety-critical-then-tier-first (so the
// slice keeps the highest-yield facts), and additionally guarantee numeric facts survive
// when calculation questions are requested. Dedups by id at the end.
// v19.2: rank priority differentiators first within each bucket, and when `condition` is a concept-curriculum exemplar
// (`condition.concept`) whose shared nursing care lives on its parent Concept Overview entry in `allConditions`, top up
// unfilled bucket slots (at most 2 per bucket, 6 total) from that parent concept so delta-only exemplars never starve an
// unfolding case. Kept self-contained because standalone regression tests compile `selectCaseFacts` in isolation.
// v22.4: optional excludeFactIds + allowContextAnchors enable non-overlapping multi-wave cases while keeping
// critical clinical buckets (Look/Analyze/Treat) grounded with at most 2 background-only context anchors when empty.
function selectCaseFacts(condition,{includeTier2=true,includeTier3=false,includeCalculation=true,includeEducation=true,includeBridge=false,allConditions=null,excludeFactIds=null,allowContextAnchors=true}={}){
  const tierOk=f=>(includeBridge||f.clinicalLayer!=='bridge')&&(Number(f.tier)===1||(includeTier2&&Number(f.tier)===2)||(includeTier3&&Number(f.tier)===3));
  const _exItems=excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function'?[...excludeFactIds]:[];
  const exSet=_exItems.length?new Set(_exItems.map(x=>String(x||'').toLowerCase())):null;
  const isEx=f=>!!(exSet&&f&&exSet.has(String(f.id||'').toLowerCase()));
  // v21.10 (Phase 3): guard undefined safetyCritical/tier against NaN comparator fallthrough.
  const rank=(a,b)=>(b.conceptScope==='differentiator'?1:0)-(a.conceptScope==='differentiator'?1:0)||(b.trapRole?1:0)-(a.trapRole?1:0)||(b.safetyCritical?1:0)-(a.safetyCritical?1:0)||(Number(a.tier)||2)-(Number(b.tier)||2);
  // v21.0: canonicalize legacy LATTE buckets so unmigrated synthetic fixtures and P-LATE KBs both allocate cleanly,
  // rebalance single-case caps to Patho (3) · Look (12) · Analyze (12) · Treat (12) · Educate (8) = 47 base facts so bedside
  // cues, diagnostics, and treatment/hold rules dominate unfolding EHR stages instead of over-sampling Patho, and reserve up
  // to half of Treat (dependent vs independent) and Educate (discharge vs evaluate) when both subtypes exist so neither starves.
  const canon=b=>b==='BriefPatho'?'Patho':(b==='Assess'||b==='Tests')?'Analyze':b==='Treatments'?'Treat':(b||'Other');
  const pickBucket=(arr,cap,subA,subB)=>{
    if(!arr||!arr.length)return[];
    if(!subA||!subB)return arr.slice(0,cap);
    const a=arr.filter(f=>f.subtype===subA),b=arr.filter(f=>f.subtype===subB);
    if(!a.length||!b.length)return arr.slice(0,cap);
    const half=Math.floor(cap/2),picked=[],used=new Set();
    for(const f of a.slice(0,half)){picked.push(f);used.add(f.id);}
    for(const f of b.slice(0,half)){if(!used.has(f.id)){picked.push(f);used.add(f.id);}}
    for(const f of arr){if(picked.length>=cap)break;if(!used.has(f.id)){picked.push(f);used.add(f.id);}}
    return picked;
  };
  const eligibleAll=(condition.facts||[]).filter(tierOk);
  const eligible=exSet?eligibleAll.filter(f=>!isEx(f)):eligibleAll;
  if(exSet&&!eligible.length)return[];
  // v21.10 (Phase 2): null-prototype bucket accumulators prevent prototype-key crashes (e.g. latteBucket:'toString').
  const byBucket=eligible.reduce((groups,f)=>{const b=canon(f.latteBucket);(groups[b]||(groups[b]=[])).push(f);return groups;},Object.create(null));
  for(const facts of Object.values(byBucket))facts.sort(rank);
  const caps=[['Patho',3],['Look',12],['Analyze',12],['Treat',12,'dependent','independent'],...(includeEducation?[['Educate',8,'discharge','evaluate']]:[])];
  const selected=caps.flatMap(([b,cap,subA,subB])=>pickBucket(byBucket[b],cap,subA,subB));
  let parentEligible=[],parentAll=[];
  const pNorm=condition&&condition.entryRole!=='concept'?String(condition.concept||'').replace(/\s+/g,' ').trim().toLowerCase():'';
  if(pNorm&&Array.isArray(allConditions)){
    const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
    // v21.10 (Phase 6 L6): exclude standalone entity entries (!c.entityKind) from parent Concept Overview lookup.
    const parent=allConditions.find(c=>c&&c!==condition&&!c.entityKind&&(c.entryRole==='concept'||!c.concept)&&(norm(c.name)===pNorm||(c.aliases||[]).some(a=>norm(a)===pNorm)));
    if(parent){
      parentAll=(parent.facts||[]).filter(tierOk);
      parentEligible=exSet?parentAll.filter(f=>!isEx(f)):parentAll;
      const pByBucket=parentEligible.reduce((groups,f)=>{const b=canon(f.latteBucket);(groups[b]||(groups[b]=[])).push(f);return groups;},Object.create(null));
      for(const facts of Object.values(pByBucket))facts.sort(rank);
      let added=0;
      for(const [b,cap] of caps){
        if(added>=6)break;
        const ownCount=Math.min(cap,(byBucket[b]||[]).length);
        const room=Math.min(2,6-added,Math.max(0,cap-ownCount));
        if(room<=0)continue;
        for(const f of (pByBucket[b]||[]).filter(x=>!selected.some(s=>s.id===x.id)).slice(0,room)){selected.push(f);added++;}
      }
    }
  }
  // v21.1: auto-link standalone medication and diagnostic entries in allConditions into single-exemplar / single-condition
  // cases (up to 2 facts per linked entity, 4 total) so unfolding cases have exact drug hold rules, antidotes, and lab
  // monitoring ranges without requiring manual multi-entry selection. Skipped when condition itself is a Concept Overview or entity.
  if(condition&&!condition.entityKind&&condition.entryRole!=='concept'&&Array.isArray(allConditions)){
    const clean=s=>String(s||'').replace(/\s+/g,' ').trim(),norm=s=>clean(s).toLowerCase();
    const escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    // v21.6 + v21.10 (Phase 3): include text/label signature in WeakMap cache, use filterTier=true on ownMeta (blocking excluded bridge mentions), match 2-3 char all-caps acronyms case-sensitively, and use res3 for sibling exclusion (fixing 3-letter siblings like DKA/HHS, AKI/CKD).
    const metaCache=selectCaseFacts._entryCache||(selectCaseFacts._entryCache=new WeakMap());
    const tierKey=(includeTier2?'2':'')+(includeTier3?'3':'')+(includeBridge?'b':'');
    const mkRe=l=>/^[A-Z0-9]{2,3}$/.test(l)?new RegExp('(^|[^A-Za-z0-9])'+escRe(l)+'($|[^A-Za-z0-9])'):new RegExp('(^|[^a-z0-9])'+escRe(l.toLowerCase())+'s?($|[^a-z0-9])','i');
    const getCaseEntryMeta=(g,filterTier)=>{
      const rawFacts=Array.isArray(g.facts)?g.facts:null,rawLen=rawFacts?rawFacts.length:0;
      const tk=filterTier?tierKey:'all';
      const sig=clean(g.name)+'\x1f'+clean(g.concept)+'\x1f'+(Array.isArray(g.aliases)?g.aliases.join('\x1e'):'')+'\x1f'+(rawFacts?rawFacts.map(f=>String(f&&f.text||'').length).join(','):'');
      let m=metaCache.get(g);
      if(m&&m.rawFacts===rawFacts&&m.rawLen===rawLen&&m.tk===tk&&m.sig===sig)return m;
      const eName=clean(g.name),labels=[eName,...(Array.isArray(g.aliases)?g.aliases:[])].map(clean).filter(Boolean);
      const res3=labels.filter(l=>l.length>=3).map(mkRe);
      const res4=labels.filter(l=>l.length>=4).map(mkRe);
      const usedFacts=filterTier?(rawFacts||[]).filter(tierOk):(rawFacts||[]);
      const blob=usedFacts.map(f=>String(f&&f.text||'')).join(' | ');
      m={rawFacts,rawLen,tk,sig,eName,labels,res3,res4,usedFacts,blob,cNorm:norm(g.concept)};
      metaCache.set(g,m);
      return m;
    };
    const ownMeta=getCaseEntryMeta(condition,true);
    const siblings=pNorm?allConditions.filter(s=>s&&s!==condition&&!s.entityKind&&s.entryRole!=='concept'&&norm(s.concept)===pNorm):[];
    const entityCands=[];
    for(const eg of allConditions){
      if(!eg||eg===condition||(eg.entityKind!=='medication'&&eg.entityKind!=='diagnostic'))continue;
      const em=getCaseEntryMeta(eg,true);
      if(!em.eName||!em.usedFacts.length)continue;
      const direct=ownMeta.res3.some(re=>re.test(em.blob))||em.res4.some(re=>re.test(ownMeta.blob));
      const conceptMatch=!direct&&Boolean(pNorm)&&em.cNorm===pNorm&&!siblings.some(sib=>getCaseEntryMeta(sib,true).res3.some(re=>re.test(em.blob)));
      if(direct||conceptMatch)entityCands.push({eg,eName:em.eName,eFacts:em.usedFacts,direct});
    }
    entityCands.sort((a,b)=>(b.direct?1:0)-(a.direct?1:0)||(a.eg.entityKind==='medication'?0:1)-(b.eg.entityKind==='medication'?0:1));
    const entHighBoost=f=>(f.trapRole==='hold-triangle'||f.trapRole==='never-click'||f.trapRole==='dynamic-monitor'||f.factType==='contraindication'||f.factType==='antidote'||f.factType==='threshold'||(f.derivedFrom&&['monitoring','contraindications','antidote','blackBoxWarnings','therapeuticRange','labMonitoring','criticalValues'].includes(f.derivedFrom.field))?2:0);
    let entAdded=0;
    for(const {eg,eName,eFacts} of entityCands){
      if(entAdded>=4)break;
      const pool=eFacts.filter(f=>{const cb=canon(f.latteBucket);return cb==='Treat'||cb==='Analyze'||Boolean(f.trapRole)||Boolean(f.safetyCritical);}).sort((a,b)=>entHighBoost(b)-entHighBoost(a)||rank(a,b));
      const freshPool=exSet?pool.filter(f=>!isEx(f)):pool;
      let perEnt=0;
      for(const f of freshPool){
        if(perEnt>=2||entAdded>=4)break;
        if(selected.some(s=>s.id===f.id))continue;
        selected.push({...f,linkedEntity:eName+' ('+eg.entityKind+')'});perEnt++;entAdded++;
      }
      if(exSet&&allowContextAnchors&&perEnt===0&&entAdded<4){
        const fallback=pool.find(f=>!selected.some(s=>s.id===f.id));
        if(fallback){selected.push({...fallback,linkedEntity:eName+' ('+eg.entityKind+')',contextAnchor:true});entAdded++;}
      }
    }
  }
  if(includeCalculation){
    // v21.10 (Phase 6 L6): sort numeric top-up candidates by rank before slicing top 4 so Tier-1/safetyCritical facts take priority.
    const numeric=[...eligible,...parentEligible].sort(rank).filter(f=>/\d/.test(`${f.text||''} ${f.sourceQuote||''}`));
    // v18.0 (review L42): the first four numeric facts were taken before removing those already selected, so the top-up
    // usually added nothing. Already-selected facts are skipped first, then up to four more numeric facts are added.
    for(const f of numeric.filter(f=>!selected.some(x=>x.id===f.id)).slice(0,4))selected.push(f);
  }
  // v22.4: when exclusions empty a critical clinical unfolding bucket (Look/Analyze/Treat) while fresh facts remain,
  // borrow up to 2 top-ranked previously used facts as background-only context anchors so the EHR stays coherent.
  if(exSet&&allowContextAnchors&&selected.some(f=>!f.contextAnchor)){
    const exByBucket=[...eligibleAll.filter(isEx),...parentAll.filter(isEx)].reduce((groups,f)=>{const b=canon(f.latteBucket);(groups[b]||(groups[b]=[])).push(f);return groups;},Object.create(null));
    for(const arr of Object.values(exByBucket))arr.sort(rank);
    for(const cb of ['Look','Analyze','Treat']){
      if(selected.some(f=>canon(f.latteBucket)===cb))continue;
      let added=0;
      for(const f of exByBucket[cb]||[]){
        if(added>=2)break;
        if(selected.some(s=>s.id===f.id))continue;
        selected.push({...f,contextAnchor:true});added++;
      }
    }
  }
  return[...new Map(selected.map(f=>[f.id,f])).values()];
}
// v19.2: round-robin multi-condition / mixed-concept fact selector for Case Studies. Kept inside the self-contained
// `selectCaseFacts` span so standalone tests compile both without external helpers. When 1 entry is supplied, delegates
// directly to `selectCaseFacts` so single-condition packets stay byte-identical; when 2+ entries are supplied (e.g. a
// Giddens Concept with Mix ON, twin look-alikes, or Concept + Condition), distributes bucket caps round-robin across
// entries and stamps `caseCondition` so `caseRenderFactPacket` attributes each fact to its exact condition/concept.
// v22.4: optional excludeFactIds + allowContextAnchors enable non-overlapping multi-wave mixed cases with bounded background anchors.
// v22.5 (#7): deterministic bit-reversal / binary-subdivision index order (0%, 50%, 25%, 75%, ...) so multi-wave and
// multi-batch "All topics" runs spread evenly across the full Knowledge Base instead of repeating Chapter 1 entries.
function caseSpreadIndices(n){
  const len=Math.max(0,Math.floor(Number(n)||0));
  if(len<=2)return Array.from({length:len},(_,i)=>i);
  const bits=Math.max(1,Math.ceil(Math.log2(len))),size=1<<bits,out=[];
  for(let k=0;k<size;k++){
    let rev=0,v=k;
    for(let b=0;b<bits;b++){rev=(rev<<1)|(v&1);v>>=1;}
    if(rev<len)out.push(rev);
  }
  return out;
}
// v22.5 (#7): when a mixed scope spans >5 entries (e.g., "Select visible" / All topics across dozens or hundreds of KB conditions),
// group eligible entries into coherent 4-condition clinical/concept clusters and pick the highest-freshness cluster in KB-spread
// order so Waves 1..16 (even across separate batches of 8) cover distinct topics across the entire KB rather than re-skimming entries[0..11].
const CASE_BROAD_MIX_THRESHOLD=5,CASE_BROAD_CLUSTER_SIZE=4;
function caseSliceBroadMixedEntries(selectedEntries,{includeTier2=true,includeTier3=false,includeBridge=false,excludeFactIds=null,excludeTopicKeys=null,clusterSize=CASE_BROAD_CLUSTER_SIZE}={}){
  const list=(Array.isArray(selectedEntries)?selectedEntries:[selectedEntries]).filter(Boolean);
  if(list.length<=CASE_BROAD_MIX_THRESHOLD)return{entries:list,isBroadSlice:false,clusterCount:1};
  const tierOk=f=>(includeBridge||f.clinicalLayer!=='bridge')&&(Number(f.tier)===1||(includeTier2&&Number(f.tier)===2)||(includeTier3&&Number(f.tier)===3));
  const _exItems=excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function'?[...excludeFactIds]:[];
  const exSet=_exItems.length?new Set(_exItems.map(x=>String(x||'').toLowerCase())):null;
  const _exTItems=excludeTopicKeys&&typeof excludeTopicKeys!=='string'&&typeof excludeTopicKeys[Symbol.iterator]==='function'?[...excludeTopicKeys]:[];
  const exTopicSet=_exTItems.length?new Set(_exTItems.map(x=>String(x||'').trim().toLowerCase()).filter(Boolean)):null;
  const isEx=f=>!!(exSet&&f&&exSet.has(String(f.id||'').toLowerCase()));
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const topicKey=c=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(c):(c?((norm(c.condition||c.name||c.id))+(c.entityKind?'::'+norm(c.entityKind):'')):'');
  const overviewsByConcept=new Map();
  for(const c of list)if(c&&c.entryRole==='concept'&&norm(c.name))overviewsByConcept.set(norm(c.name),c);
  const nonOverviews=list.filter(c=>c&&c.entryRole!=='concept');
  const basePool=nonOverviews.length?nonOverviews:list;
  const allStats=basePool.map((c,origIdx)=>{
    const all=(c.facts||[]).filter(tierOk);
    const unused=exSet?all.filter(f=>!isEx(f)):all;
    const usedCnt=all.length-unused.length;
    const tk=topicKey(c);
    const topicUsed=usedCnt>0||!!(exTopicSet&&tk&&exTopicSet.has(tk));
    return{c,origIdx,total:all.length,unusedCnt:unused.length,usedCnt,untouched:all.length>0&&!topicUsed,cKey:norm(c.entryRole==='concept'?c.name:c.concept)};
  }).filter(s=>s.total>0);
  if(!allStats.some(s=>s.unusedCnt>0))return{entries:[],isBroadSlice:true,clusterCount:0};
  const stats=allStats;
  // Group into clinical clusters using stable all-topic slots so binary-subdivision KB spread (0%, 50%, 25%, 75%, ...) stays anchored across waves and sessions.
  const rawClusters=[],byConcept=new Map(),unlinkedRich=[],unlinkedStubs=[];
  for(const st of stats){
    if(st.cKey){(byConcept.get(st.cKey)||(byConcept.set(st.cKey,[]),byConcept.get(st.cKey))).push(st);}
    else if(st.total>=2)unlinkedRich.push(st);
    else unlinkedStubs.push(st);
  }
  const sz=Math.max(2,Math.floor(Number(clusterSize)||CASE_BROAD_CLUSTER_SIZE));
  const orderedGroups=[];
  const seenC=new Set();
  for(const st of stats){
    if(st.cKey&&!seenC.has(st.cKey)){
      seenC.add(st.cKey);
      const grp=byConcept.get(st.cKey)||[];
      for(let i=0;i<grp.length;i+=sz)orderedGroups.push({items:grp.slice(i,i+sz),cKey:st.cKey,anchorPos:grp[i].origIdx});
    }
  }
  for(let i=0;i<unlinkedRich.length;i+=sz){
    const slice=unlinkedRich.slice(i,i+sz);
    orderedGroups.push({items:slice,cKey:'',anchorPos:slice[0].origIdx});
  }
  if(unlinkedStubs.length){
    if(!orderedGroups.length){
      for(let i=0;i<unlinkedStubs.length;i+=sz*2)orderedGroups.push({items:unlinkedStubs.slice(i,i+sz*2),cKey:'',anchorPos:unlinkedStubs[0].origIdx});
    }else{
      unlinkedStubs.forEach((st,idx)=>orderedGroups[idx%orderedGroups.length].items.push(st));
    }
  }
  orderedGroups.sort((a,b)=>a.anchorPos-b.anchorPos);
  for(const g of orderedGroups){
    const activeItems=g.items.filter(x=>x.unusedCnt>0);
    const untouchedItems=activeItems.filter(x=>x.untouched);
    const unusedSum=activeItems.reduce((s,x)=>s+x.unusedCnt,0),totalSum=g.items.reduce((s,x)=>s+x.total,0);
    rawClusters.push({items:activeItems,untouchedItems,cKey:g.cKey,unusedSum,totalSum,untouchedCount:untouchedItems.length,untouchedRatio:g.items.length?untouchedItems.length/g.items.length:0,freshRatio:totalSum?unusedSum/totalSum:0,substantial:unusedSum>=6?1:0});
  }
  const hasAnyUntouched=rawClusters.some(cl=>cl.untouchedCount>0);
  const spreadOrder=caseSpreadIndices(rawClusters.length);
  const spreadRank=new Map(spreadOrder.map((ci,rank)=>[ci,rank]));
  const eligibleClusters=rawClusters.map((cl,ci)=>({cl,spread:spreadRank.get(ci)??ci})).filter(({cl})=>hasAnyUntouched?cl.untouchedCount>0:cl.unusedSum>0);
  if(!eligibleClusters.length)return{entries:[],isBroadSlice:true,clusterCount:0};
  const ranked=eligibleClusters.sort((a,b)=>
    (b.cl.substantial-a.cl.substantial)||
    (Math.round(b.cl.untouchedRatio*100)-Math.round(a.cl.untouchedRatio*100))||
    (Math.round(b.cl.freshRatio*20)-Math.round(a.cl.freshRatio*20))||
    (a.spread-b.spread)
  );
  const chosen=ranked[0].cl;
  // v23.2 (#2): while untouched topics remain anywhere in scope, return only the cluster's untouched topics so previously-covered topics are never repeated until Pass 2.
  const chosenEntries=(hasAnyUntouched&&chosen.untouchedItems.length?chosen.untouchedItems:chosen.items).map(x=>x.c);
  if(chosen.cKey&&overviewsByConcept.has(chosen.cKey)){
    const ov=overviewsByConcept.get(chosen.cKey);
    if(!chosenEntries.includes(ov))chosenEntries.unshift(ov);
  }
  const entryNames=[...new Set(chosenEntries.filter(c=>c.entryRole!=='concept').map(c=>String(c.name||'').trim()).filter(Boolean))];
  const namesForLabel=entryNames.length?entryNames:[...new Set(chosenEntries.map(c=>String(c.name||'').trim()).filter(Boolean))];
  const label=namesForLabel.length<=3?namesForLabel.join(' + '):namesForLabel.slice(0,3).join(' + ')+' (+'+(namesForLabel.length-3)+' more)';
  return{entries:chosenEntries,isBroadSlice:true,clusterCount:rawClusters.length,label,entryNames:namesForLabel};
}
function selectCaseFactsMulti(selectedEntries,{includeTier2=true,includeTier3=false,includeCalculation=true,includeEducation=true,includeBridge=false,allConditions=null,excludeFactIds=null,excludeTopicKeys=null,allowContextAnchors=true}={}){
  const rawList=(Array.isArray(selectedEntries)?selectedEntries:[selectedEntries]).filter(Boolean);
  if(!rawList.length)return[];
  if(rawList.length===1)return selectCaseFacts(rawList[0],{includeTier2,includeTier3,includeCalculation,includeEducation,includeBridge,allConditions,excludeFactIds,allowContextAnchors});
  // v22.5 (#7) + v23.2 (#2): slice >5-entry "All topics" pools into untouched-first KB-spread clusters so consecutive waves/batches never repeat already-covered topics.
  const sliced=rawList.length>CASE_BROAD_MIX_THRESHOLD?caseSliceBroadMixedEntries(rawList,{includeTier2,includeTier3,includeBridge,excludeFactIds,excludeTopicKeys}):{entries:rawList,isBroadSlice:false};
  const list=sliced.entries;
  if(!list.length)return[];
  if(list.length===1)return selectCaseFacts(list[0],{includeTier2,includeTier3,includeCalculation,includeEducation,includeBridge,allConditions,excludeFactIds,allowContextAnchors});
  const tierOk=f=>(includeBridge||f.clinicalLayer!=='bridge')&&(Number(f.tier)===1||(includeTier2&&Number(f.tier)===2)||(includeTier3&&Number(f.tier)===3));
  const _exItems=excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function'?[...excludeFactIds]:[];
  const exSet=_exItems.length?new Set(_exItems.map(x=>String(x||'').toLowerCase())):null;
  const isEx=f=>!!(exSet&&f&&exSet.has(String(f.id||'').toLowerCase()));
  // v21.10 (Phase 3): guard undefined safetyCritical/tier against NaN comparator fallthrough.
  const rank=(a,b)=>(b.conceptScope==='differentiator'?1:0)-(a.conceptScope==='differentiator'?1:0)||(b.trapRole?1:0)-(a.trapRole?1:0)||(b.safetyCritical?1:0)-(a.safetyCritical?1:0)||(Number(a.tier)||2)-(Number(b.tier)||2);
  const canon=b=>b==='BriefPatho'?'Patho':(b==='Assess'||b==='Tests')?'Analyze':b==='Treatments'?'Treat':(b||'Other');
  const interleaveSub=(arr,subA,subB)=>{
    const a=arr.filter(f=>f.subtype===subA),b=arr.filter(f=>f.subtype===subB);
    if(!a.length||!b.length)return arr;
    const rest=arr.filter(f=>f.subtype!==subA&&f.subtype!==subB),out=[];
    const max=Math.max(a.length,b.length);
    for(let i=0;i<max;i++){if(i<a.length)out.push(a[i]);if(i<b.length)out.push(b[i]);}
    return out.concat(rest);
  };
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const labelOf=c=>(c.name||'—')+(c.entryRole==='concept'?' [Concept Overview]':c.entityKind?' ['+c.entityKind+']':c.concept?' [Exemplar of '+c.concept+']':'');
  const nonOverviews=list.filter(c=>c.entryRole!=='concept');
  const primary=nonOverviews.length?nonOverviews:list;
  const toBuckets=c=>{
    const tag=labelOf(c),eligibleAll=(c.facts||[]).filter(tierOk).map(f=>({...f,caseCondition:tag}));
    const eligible=exSet?eligibleAll.filter(f=>!isEx(f)):eligibleAll;
    const excluded=exSet?eligibleAll.filter(isEx):[];
    const map=eligible.reduce((g,f)=>{const b=canon(f.latteBucket);(g[b]||(g[b]=[])).push(f);return g;},Object.create(null));
    for(const arr of Object.values(map))arr.sort(rank);
    if(map.Treat)map.Treat=interleaveSub(map.Treat,'dependent','independent');
    if(map.Educate)map.Educate=interleaveSub(map.Educate,'discharge','evaluate');
    const exMap=excluded.reduce((g,f)=>{const b=canon(f.latteBucket);(g[b]||(g[b]=[])).push(f);return g;},Object.create(null));
    for(const arr of Object.values(exMap))arr.sort(rank);
    return{entry:c,eligible,map,excluded,exMap};
  };
  const primaryPacks=primary.map(toBuckets);
  // v21.0: match P-LATE L/A/T/E clinical emphasis across mixed/multi-entry cases (4/12/12/12/8 = 48 base facts).
  const caps=[['Patho',4],['Look',12],['Analyze',12],['Treat',12],...(includeEducation?[['Educate',8]]:[])];
  const selected=[],seen=new Set();
  const addFact=f=>{if(f&&!seen.has(f.id)){seen.add(f.id);selected.push(f);return true;}return false;};
  for(const [b,cap] of caps){
    let taken=0,more=true;
    for(let depth=0;taken<cap&&more;depth++){
      more=false;
      for(const pk of primaryPacks){
        const arr=pk.map[b]||[];
        if(depth<arr.length){more=true;if(addFact(arr[depth])&&++taken>=cap)break;}
      }
    }
  }
  if(selected.length<48){
    let more=true;
    for(let depth=0;selected.length<48&&depth<2&&more;depth++){
      more=false;
      for(const pk of primaryPacks){
        const arr=pk.map.Other||[];
        if(depth<arr.length){more=true;if(addFact(arr[depth])&&selected.length>=48)break;}
      }
    }
  }
  const overviewSet=new Set(nonOverviews.length?list.filter(c=>c.entryRole==='concept'):[]);
  if(Array.isArray(allConditions)){
    for(const c of primary){
      const pNorm=c.entryRole!=='concept'?norm(c.concept):'';
      if(!pNorm)continue;
      // v21.10 (Phase 6 L6): exclude standalone entity entries (!p.entityKind) from parent Concept Overview lookup.
      const parent=allConditions.find(p=>p&&!primary.includes(p)&&!p.entityKind&&(p.entryRole==='concept'||!p.concept)&&(norm(p.name)===pNorm||(p.aliases||[]).some(a=>norm(a)===pNorm)));
      if(parent)overviewSet.add(parent);
    }
  }
  const overviewPacks=[...overviewSet].map(toBuckets);
  if(overviewPacks.length){
    let ovAdded=0;
    for(const [b] of caps){
      if(ovAdded>=6)break;
      for(const opk of overviewPacks){
        if(ovAdded>=6)break;
        const arr=opk.map[b]||[];
        for(const f of arr){if(addFact(f)){ovAdded++;break;}}
      }
    }
  }
  if(exSet&&!selected.length)return[];
  // v21.10 (Phase 3): auto-link standalone medication/diagnostic entities into multi-condition cases (matching selectCaseFacts, up to 2 facts/entity and 4 total, with res3 sibling exclusion).
  const condPrimary=primary.filter(c=>c&&!c.entityKind&&c.entryRole!=='concept');
  if(condPrimary.length&&Array.isArray(allConditions)){
    const clean=s=>String(s||'').replace(/\s+/g,' ').trim(),escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const mkRe=l=>/^[A-Z0-9]{2,3}$/.test(l)?new RegExp('(^|[^A-Za-z0-9])'+escRe(l)+'($|[^A-Za-z0-9])'):new RegExp('(^|[^a-z0-9])'+escRe(l.toLowerCase())+'s?($|[^a-z0-9])','i');
    const buildMeta=g=>{
      const eName=clean(g.name),labels=[eName,...(Array.isArray(g.aliases)?g.aliases:[])].map(clean).filter(Boolean);
      const usedFacts=(Array.isArray(g.facts)?g.facts:[]).filter(tierOk);
      return{eName,res3:labels.filter(l=>l.length>=3).map(mkRe),res4:labels.filter(l=>l.length>=4).map(mkRe),usedFacts,blob:usedFacts.map(f=>String(f&&f.text||'')).join(' | '),cNorm:norm(g.concept)};
    };
    const pMetas=condPrimary.map(buildMeta),pConceptSet=new Set(pMetas.map(m=>m.cNorm).filter(Boolean));
    const otherSibs=allConditions.filter(s=>s&&!condPrimary.includes(s)&&!s.entityKind&&s.entryRole!=='concept'&&pConceptSet.has(norm(s.concept))).map(buildMeta);
    const entityCands=[];
    for(const eg of allConditions){
      if(!eg||list.includes(eg)||(eg.entityKind!=='medication'&&eg.entityKind!=='diagnostic'))continue;
      const em=buildMeta(eg);
      if(!em.eName||!em.usedFacts.length)continue;
      const direct=pMetas.some(pm=>pm.res3.some(re=>re.test(em.blob))||em.res4.some(re=>re.test(pm.blob)));
      const conceptMatch=!direct&&Boolean(em.cNorm)&&pConceptSet.has(em.cNorm)&&!otherSibs.some(sm=>sm.cNorm===em.cNorm&&sm.res3.some(re=>re.test(em.blob)));
      if(direct||conceptMatch)entityCands.push({eg,eName:em.eName,eFacts:em.usedFacts,direct});
    }
    entityCands.sort((a,b)=>(b.direct?1:0)-(a.direct?1:0)||(a.eg.entityKind==='medication'?0:1)-(b.eg.entityKind==='medication'?0:1));
    const entHighBoost=f=>(f.trapRole==='hold-triangle'||f.trapRole==='never-click'||f.trapRole==='dynamic-monitor'||f.factType==='contraindication'||f.factType==='antidote'||f.factType==='threshold'||(f.derivedFrom&&['monitoring','contraindications','antidote','blackBoxWarnings','therapeuticRange','labMonitoring','criticalValues'].includes(f.derivedFrom.field))?2:0);
    let entAdded=0;
    for(const {eg,eName,eFacts} of entityCands){
      if(entAdded>=4)break;
      const pool=eFacts.filter(f=>{const cb=canon(f.latteBucket);return cb==='Treat'||cb==='Analyze'||Boolean(f.trapRole)||Boolean(f.safetyCritical);}).sort((a,b)=>entHighBoost(b)-entHighBoost(a)||rank(a,b));
      const freshPool=exSet?pool.filter(f=>!isEx(f)):pool;
      let perEnt=0;
      for(const f of freshPool){
        if(perEnt>=2||entAdded>=4)break;
        if(addFact({...f,caseCondition:labelOf(eg),linkedEntity:eName+' ('+eg.entityKind+')'})){perEnt++;entAdded++;}
      }
      if(exSet&&allowContextAnchors&&perEnt===0&&entAdded<4){
        const fallback=pool.find(f=>!seen.has(f.id));
        if(fallback&&addFact({...fallback,caseCondition:labelOf(eg),linkedEntity:eName+' ('+eg.entityKind+')',contextAnchor:true}))entAdded++;
      }
    }
  }
  if(includeCalculation){
    const numPools=[...primaryPacks,...overviewPacks].map(pk=>pk.eligible.filter(f=>!seen.has(f.id)&&/\d/.test(`${f.text||''} ${f.sourceQuote||''}`)));
    let calcAdded=0,more=true;
    for(let depth=0;calcAdded<4&&more;depth++){
      more=false;
      for(const arr of numPools){
        if(depth<arr.length){more=true;if(addFact(arr[depth])&&++calcAdded>=4)break;}
      }
    }
  }
  // v22.4: when exclusions empty a critical clinical unfolding bucket (Look/Analyze/Treat) while fresh facts remain,
  // borrow up to 2 round-robin previously used facts as background-only context anchors so the unfolding EHR stays coherent.
  if(exSet&&allowContextAnchors&&selected.some(f=>!f.contextAnchor)){
    const anchorPacks=[...primaryPacks,...overviewPacks];
    for(const cb of ['Look','Analyze','Treat']){
      if(selected.some(f=>canon(f.latteBucket)===cb))continue;
      let added=0,more=true;
      for(let depth=0;added<2&&more;depth++){
        more=false;
        for(const pk of anchorPacks){
          const arr=pk.exMap[cb]||[];
          if(depth<arr.length){more=true;if(addFact({...arr[depth],contextAnchor:true})&&++added>=2)break;}
        }
      }
    }
  }
  return selected;
}

// Sufficiency check: warn (in code, before generating) when a condition lacks enough
// grounded material for a stage, so the model is never tempted to invent it.
// v15.8: takes the requested shape, not just the fact list.
// This checked only that facts EXISTED, never whether there were enough for what was asked.
// Real runs generated 12 questions from 6, 8, and 13 facts — 0.5 to 1.1 facts per question,
// against the NCLEX generator's own factsPerQ default of 3. The model then had nothing left
// to cite and reached forward into unrevealed stages, which validateStageTiming correctly
// reported as 12, 31, and 21 warnings. Those were not model misbehaviour; they were an
// impossible request. Two facts per question is deliberately laxer than the NCLEX
// generator's three, because a case reuses its data across stages.
const CASE_FACTS_PER_QUESTION=2;
function caseFactSufficiency(facts,totalQuestions,includeTypes=null){
  const byBucket=Object.create(null);for(const f of facts){const raw=f.latteBucket||'Other';const b=raw==='BriefPatho'?'Patho':(raw==='Assess'||raw==='Tests')?'Analyze':raw==='Treatments'?'Treat':raw;byBucket[b]=(byBucket[b]||0)+1;}
  const warnings=[];
  const want=Number(totalQuestions)||0;
  if(want>0){
    const supports=Math.floor(facts.length/CASE_FACTS_PER_QUESTION);
    if(supports<want){
      // Name a shape that actually fits, so the warning is actionable rather than generic.
      // Two questions per stage once the pool allows it: a one-stage case does not unfold,
      // which is the whole point of the format.
      const q=supports>=4?2:1;
      const st=Math.max(1,Math.min(4,Math.floor(supports/q)))||1;
      warnings.push(`${facts.length} fact(s) supports about ${supports} grounded question(s), but ${want} were requested. Expect the case to cite facts before they are revealed. Try ${st} stage(s) × ${q} question(s), or include Tier 2/3 facts.`);
    }
  }
  if(!(byBucket.Analyze>0))warnings.push('No source-grounded diagnostic values — diagnostic-stage questions will be limited.');
  if(!(byBucket.Treat>0))warnings.push('No source-grounded treatments — intervention-stage questions will be limited.');
  if(!(byBucket.Look>0))warnings.push('No presenting findings — the initial-presentation stage will be thin.');
  if(facts.length<8)warnings.push(`Only ${facts.length} facts available for this condition. Consider including Tier 2/3 or picking a richer condition.`);
  // v21.7: advisory NGN format readiness check when optional includeTypes is passed from CaseStudyGenerator.
  if(includeTypes&&typeof includeTypes==='object'){
    if(includeTypes.bowtie&&(!(byBucket.Treat>0)||!((byBucket.Look||0)+(byBucket.Analyze||0)>0)||!((byBucket.Educate||0)+(byBucket.Analyze||0)>0)||facts.length<6))
      warnings.push('Bow-tie items require grounded cues, nursing actions (Treat), and monitoring parameters — the generator will fall back to other enabled types if pools cannot be filled without invention.');
    if(includeTypes.trend&&!((byBucket.Analyze||0)+(byBucket.Look||0)+(byBucket.Educate||0)>=2))
      warnings.push('Trend items require serial clinical cues or evaluation parameters — the generator will fall back to other enabled types if trajectory data are absent.');
  }
  return{byBucket,warnings};
}

// Render the selected facts as a grounded packet the model can cite by ID.
function caseRenderFactPacket(conditionName,facts){
  const L=['CASE SOURCE PACKET','CONDITION: '+conditionName,''];
  for(const f of facts){
    const anchor=String(f.sourceQuote||f.text||'').replace(/\s+/g,' ').trim().split(' ').slice(0,20).join(' ');
    L.push('FACT '+f.id);
    if(f.caseCondition)L.push('ENTRY: '+f.caseCondition);
    L.push('PLATE: '+f.latteBucket+(f.subtype?' / '+f.subtype:'')+(f.linkedEntity?' [LINKED ENTITY: '+f.linkedEntity+']':'')+(f.clinicalLayer==='bridge'?' [NP BRIDGE]':'')+(f.conceptScope==='differentiator'?' [PRIORITY DIFFERENTIATOR]':f.conceptScope==='shared'?' [SHARED PARENT CONCEPT]':'')+(f.trapRole?' [TRAP: '+f.trapRole+(f.contrastWith?' vs '+f.contrastWith:'')+']':'')+(f.contextAnchor?' [CONTEXT ANCHOR — ALREADY TESTED; BACKGROUND FRAMING ONLY]':''));
    L.push('TIER: '+f.tier+(f.safetyCritical?' (safety-critical)':''));
    L.push('FACT: '+f.text);
    L.push('ANCHOR: "'+anchor.replace(/"/g,"'")+'"');
    L.push('SOURCE: '+(kbSourceText(f)||'pointer unavailable'));
    L.push('');
  }
  return L.join('\n');
}

// ── v15.6 item 5: operationalized difficulty ──
// [LATTE-HEURISTIC]. Before this, `Difficulty: ${difficulty}` was interpolated bare and the
// three levels had no behavioral contract at all.
// NEIA's Difficulty subcategory carries NO stop criterion — its note reads only "A range of
// difficulty levels recommended for nursing school examinations". Stem Relevance DOES stop.
// That asymmetry is the whole design: hard is permitted, out-of-scope is fatal, so the
// ceiling is the governing constraint at every level and is emitted with every level.
// The STRUCTURAL SIGNATURE lines mirror what caseDifficultySignals() checks in code. The
// model is told the contract because a signature it cannot see is one it cannot satisfy.
function caseDifficultyBlock(difficulty,opts){
  // v21.10 (Phase 2): null-prototype LEVELS map prevents prototype keys (e.g. 'toString') from bypassing the LEVELS.exam fallback.
  // v22.5 (#1): when Multiple Choice is unchecked (opts.mcqEnabled === false), do not command "at least one MCQ" in advanced difficulty.
  const _mcqOk=!(opts&&opts.mcqEnabled===false);
  const LEVELS=Object.assign(Object.create(null),{
    foundational:{
      cog:'direct cue recognition and straightforward application of a single fact',
      dis:'plausible but separable — a prepared student can rule each one out',
      sig:'none — no structural minimum is enforced at this level',
    },
    exam:{
      cog:'integrate at least TWO revealed cues, then prioritize among plausible actions',
      dis:'all options clinically plausible, several initially reasonable',
      sig:'at least one "Analyze Cues" question, at least one "Take Action" question, and at\n  least one question whose rationales cite two or more distinct facts that were each\n  presented as revealed case data',
    },
    advanced:{
      cog:'competing priorities, trend interpretation across stages, and reassessment after an intervention',
      dis:'multiple defensible actions, one clearly best only after integrating every revealed cue',
      sig:'at least one "Prioritize Hypotheses" AND one "Evaluate Outcomes" question; at least\n  one question in stage 3 or later whose rationales cite revealed data first presented in\n  TWO DIFFERENT earlier stages; and '+(_mcqOk?'at least one MCQ where most distractors trace to':'at least one question where most unkeyed distractors trace to')+'\n  Tier 1-2 or safety-critical facts (actions correct at some other moment)',
    },
  });
  const L=LEVELS[String(difficulty||'').toLowerCase()]||LEVELS.exam;
  return `DIFFICULTY: ${difficulty}
DIFFICULTY CEILING (all levels): difficulty must stay within the knowledge, judgment, and
scope expected of a new graduate nurse. Increase difficulty through cue integration,
competing priorities, temporal change, and near-miss options — never through specialty
trivia, obscure facts, convoluted language, or content outside entry-level practice.
An item whose stem requires knowledge outside a new graduate's role is disqualified
regardless of how well it is written.
  Cognitive construction: ${L.cog}.
  Distractor construction: ${L.dis}.
  STRUCTURAL SIGNATURE (checked in code): ${L.sig}.`;
}

// v21.0: non-frozen unfolding EHR state-machine, cross-stage physiological synchronization, and P-LATE (Triple-E)
// question-arc directive injected into caseBuildPrompt while preserving scanUncitedProse and numeric-audit invariants.
const CASE_SLOPE_SYNC_RULES=`═══ UNFOLDING EHR STATE-MACHINE & CROSS-STAGE SYNCHRONIZATION RULES ═══
Before emitting JSON, construct a synchronized stage-by-stage physiological timeline across Stage 1 -> Stage N in your reasoning trace and enforce 100% cross-stage consistency:

1. ZERO CROSS-STAGE DRIFT & STRUCTURED DATA ONLY:
   - Keep stage "narrative" strictly qualitative and free of ALL clinical numbers, units, blood-pressure pairs, doses, and time spans (every vital sign, lab value, physical exam measurement, medication prescription, and I&O figure MUST live exclusively inside stage "data" rows with cited factIds so prose validation passes).
   - Within "data" rows (e.g. Vital Signs, Physical Exam, Labs, Diagnostics, Prescriptions / MAR, Intake & Output), physiological direction and math MUST lock together across stages using ONLY values directly stated in or validly "instantiated" from cited factIds:
     * Worsening respiratory or pulmonary findings in Look/Treat must align with the direction of any respiratory rate, oxygen saturation, or heart-rate thresholds cited in the packet.
     * Medication administration in an earlier stage (e.g., diuretic, vasoactive, insulin, anticoagulant) must align with subsequent stage "data" trends in the monitored labs, vital signs, or urine output grounded by the packet.
     * Never invent unstated normal/panic ranges or unstated lab numbers; only instantiate concrete client numbers when a cited factId provides the governing threshold or range.

2. P-LATE (TRIPLE-E) CLINICAL PROGRESSION ACROSS UNFOLDING QUESTIONS:
   Distribute the case's questions across the P-LATE workflow in chronological clinical order as stages unfold:
   - Early Stage(s) — Recognize & Analyze Cues (Look + Analyze + Patho): Identify priority bedside cues (Look) and diagnostic/lab red flags (Analyze), and link presentation to the underlying pathophysiological driver (Patho) or twin-diagnosis differentiator ([PRIORITY DIFFERENTIATOR] / [Slot: A.diff-tiebreaker]).
   - Middle Stage(s) — Prioritize Action, Gating Assessment & Safe Pharm/Hold Rules (Treat): Apply PRIORITY ORDER (rules 1-8, LOC vs. AIRWAY, and organ/clinical tiebreakers) as the sole priority authority — act immediately in ABC or CRISIS situations (rules 1-2, including stopping an offending infusion or administering an active crisis rescue prescription), assess first when a gating safety check is required outside rules 1-2 (rule 8), never treat Treat / independent as automatically outranking Treat / dependent when PRIORITY ORDER says otherwise, and evaluate prescriptions against source-grounded hold parameters, labs, and vital signs (Treat / dependent — include a Pharm / Lab Hold Trap when supported by the packet).
   - Later Stage(s) — Evaluate Slope Red Flags & Self-Management (Educate / evaluate + Educate / discharge): Interpret multi-stage T0 -> T1 -> T2 trajectory shifts or Slope Red Flags ([TRAP: trend-slope] / [TRAP: pseudo-improvement] / Educate / evaluate) to judge improvement vs. decompensation, and evaluate client self-management or discharge statements for "further teaching needed" traps (Educate / discharge).

3. STRICT FACT-ID GROUNDING & 4-PILLAR DISTRACTORS:
   - Every stage "data" entry, correct option, and distractor rationale must cite exact supplied factIds from CASE SOURCE PACKET, and every distractor rationale should name its clinical trap category ([Priority / First-Action Trap], [Twin-Diagnosis Trap], [Pharm / Lab Hold Trap], or [Further-Teaching / Context Trap]) without repeating unsupported distractor quantities as sourced facts.`;

// v21.7: non-frozen Next Generation NCLEX (NGN) item-format rules for Bowtie, Matrix, Cloze, and Trend inside
// CaseStudyGenerator. Injected only when at least one NGN checkbox is enabled so legacy prompts stay byte-identical.
const CASE_NGN_TYPE_RULES=`═══ NEXT GENERATION NCLEX (NGN) ITEM FORMAT CONTRACTS (checked in code) ═══
When using Bowtie, Matrix, Cloze, or Trend among the allowed question types, obey EVERY shared SOURCE BOUNDARY, ANCHOR RULE, 4-PILLAR DISTRACTOR RULE, PRIORITY ORDER, and NUMERIC DISTRACTOR RATIONALE rule above, plus the exact structural JSON contract below. Never force an NGN type when CASE SOURCE PACKET lacks enough distinct facts to ground every pool, row, blank, or timepoint — use another allowed question type instead and note any format fallback in debrief.notes.

1. "type": "Bowtie" — NGN Clinical Judgment Bow-Tie:
   - Populate "options" with 12 to 14 objects carrying { "label": "string", "group": "actions"|"condition"|"parameters", "text": "string" }:
     * "actions" group: 4-5 nursing action choices labeled "A1".."A5" (select 2 correct; follow PRIORITY ORDER rules 1-8, LOC vs. AIRWAY, and tiebreakers; distractors use [Priority / First-Action Trap] or [Pharm / Lab Hold Trap]).
     * "condition" group: 4 potential condition/complication choices labeled "C1".."C4" (select 1 correct; distractors MUST trace to supplied look-alike/sibling exemplars, [Twin-Diagnosis Trap] facts, or grounded complications — never invent unstated diagnoses).
     * "parameters" group: 4-5 monitoring parameter choices labeled "P1".."P5" (select 2 correct dynamic efficacy/safety monitors from Analyze or Educate / evaluate; distractors use mismatched or static cues grounded in the packet).
   - "correctAnswers": array of EXACTLY 5 labels — 2 from "actions", 1 from "condition", and 2 from "parameters" (e.g. ["A1","A3","C2","P2","P4"]).
   - "rationales": one cited rationale object for EVERY option token across all three groups (12-14 entries total).

2. "type": "Matrix" — NGN Matrix / Grid (Single Choice or Multiple Response):
   - Set "options": [] and include "matrix": { "mode": "single"|"multiple", "columns": [ { "id": "C1", "label": "string" } ], "rows": [ { "id": "R1", "text": "string" } ] }:
     * "columns": 2-4 unique columns ("C1".."C4"), e.g. Indicated / Nonessential / Contraindicated, Effective / Ineffective / Unrelated, or supplied twin exemplar names.
     * "rows": 3-6 clinical findings, prescriptions, or client statements ("R1".."R6") grounded in supplied facts.
   - "correctAnswers": array of "<rowId>:<colId>" pairs (e.g. ["R1:C1","R2:C3","R3:C1"]). For mode "single", include EXACTLY 1 pair per row; for mode "multiple", include AT LEAST 1 pair per row without selecting every cell in the grid.
   - "rationales": one cited rationale object for EVERY row ("option": "R1".."R6"), explaining both why the keyed column(s) apply and why unkeyed column(s) are wrong (naming the 4-Pillar trap; when a Contraindicated/wrong row contains an unsafe rate or dose, refer to "this row's dose/rate" rather than repeating an ungrounded quantity as sourced fact).

3. "type": "Cloze" — NGN Drop-Down Cloze (Dyad / Triad / Quad Completion):
   - Write "stem" as 1-3 clinical sentences containing 2 to 4 inline placeholders {{D1}}, {{D2}} (up to {{D4}}) in contiguous ascending order starting at {{D1}} (e.g. "The client is at highest risk for {{D1}} evidenced by {{D2}}, so the nurse should {{D3}}.").
   - Populate "options" with 3-5 grammatically parallel choices per blank, each carrying { "label": "D1A", "group": "D1", "text": "string" } ("D1A".."D1E", "D2A".."D2E", etc.).
   - "correctAnswers": array of EXACTLY 1 correct option label per blank in D1..Dk order (e.g. ["D1B","D2A","D3C"]).
   - "rationales": one cited rationale object for EVERY option across all blanks, naming the 4-Pillar trap on every distractor.

4. "type": "Trend" — NGN Multi-Timepoint Serial Trend:
   - Include "trendTable": { "timepoints": ["0800","1000","1200"], "rows": [ { "label": "e.g. Heart rate", "values": ["88 bpm","106 bpm","124 bpm"], "supportType": "direct|combined|inference|instantiated", "factIds": ["fact-104"] } ] }:
     * "timepoints": 3-5 unique chronological labels.
     * "rows": 2-5 clinical parameters; each row's "values" array MUST match "timepoints" length and carry non-empty packet "factIds" plus an honest "supportType". Use "instantiated" ONLY when a cited factId states a parseable numeric bound/range in that exact unit; when a cited fact states only a qualitative shift (e.g. diminishing wheezes progressing to silent chest), record qualitative values with "direct" or "combined" — NEVER invent ungrounded numbers.
   - Populate "options" and "correctAnswers" as either single-best-answer (4 options A-D, 1 correct) OR multiple-response (start "stem" with "(Select all that apply)", 5-6 options A-F, 2-4 correct) testing T0 -> T1 -> T2 trajectory velocity, pseudo-improvement, therapy overshoot, or priority response, with one cited rationale per option.`;

// ── Strict case-generation prompt ──
// Uses JSON output (deterministically validatable) + the shared NCLEX quality rules +
// a hard SOURCE BOUNDARY that lists exactly what may and may not be invented, plus the
// supportType vocabulary so combined/inference statements are labelled honestly rather
// than passed off as direct quotes.
// v17.1: generic disease knowledge cannot establish absent client findings/history or absolute exclusions.
// v17.1: rejected option quantities were repeated as sourced facts or assigned invented clinical contexts.
// v18.1: the case prompt also carries PRIORITY_ORDER_RULES, so prioritization keys follow the Priority Analyzer's order.
function caseBuildPrompt({conditionName,facts,difficulty,stages,questionsPerStage,includeTypes,mixMode,scopeEntries,priorTitles,focusOutcomes,focusContext}){
  const typeList=[],_it=includeTypes||{};
  const _hasNgn=!!(_it.bowtie||_it.matrix||_it.cloze||_it.trend);
  const _mcqOff=_it.mcq===false;
  const _enabledNames=[];
  if(_it.mcq){typeList.push('MCQ (single best answer, 4 options A-D)');_enabledNames.push('MCQ');}
  if(_it.sata){typeList.push('SATA — "(Select all that apply)" at the start of the stem, 5-6 options, 2-4 correct');_enabledNames.push('SATA');}
  if(_it.prioritization){typeList.push('Prioritization (which action/finding comes first)');_enabledNames.push('Prioritization');}
  if(_it.ordering){typeList.push('Ordered response — randomized steps to sequence (never list in correct order)');_enabledNames.push('Ordering');}
  if(_it.calculation){typeList.push('Calculation — only when the supplied facts contain the needed numbers; show the required unit');_enabledNames.push('Calculation');}
  if(_it.education){typeList.push('Client education (which teaching point is correct / indicates understanding)');_enabledNames.push('Education');}
  if(_it.bowtie){typeList.push('Bowtie — NGN Bow-Tie (3 option groups: 4-5 "actions" [2 correct], 4 "condition" [1 correct], 4-5 "parameters" [2 correct])');_enabledNames.push('Bowtie');}
  if(_it.matrix){typeList.push('Matrix — NGN Matrix / Grid (2-4 columns × 3-6 rows; single or multiple column selections per row)');_enabledNames.push('Matrix');}
  if(_it.cloze){typeList.push('Cloze — NGN Drop-Down Cloze (2-4 inline {{D1}}..{{D4}} blanks in the stem, 3-5 options per blank, 1 correct per blank)');_enabledNames.push('Cloze');}
  if(_it.trend){typeList.push('Trend — NGN Serial Trend (3-5 timepoint grounded trendTable across 2-5 parameters + '+(_mcqOff&&_it.sata?'multiple-response "(Select all that apply)" 5-6 options':'MCQ or SATA response')+')');_enabledNames.push('Trend');}
  // v22.5 (#1): keep legacy JSON SHAPE union byte-identical when MCQ is enabled; omit MCQ and add an explicit prohibition when MCQ is unchecked.
  const _typeUnion=_mcqOff&&_enabledNames.length?_enabledNames.join('|'):(_hasNgn?'MCQ|SATA|Prioritization|Ordering|Calculation|Education|Bowtie|Matrix|Cloze|Trend':'MCQ|SATA|Prioritization|Ordering|Calculation|Education');
  const _noMcqLine=_mcqOff?'\nSTRICT QUESTION-TYPE RESTRICTION: Multiple-choice ("MCQ") is UNCHECKED — NEVER emit "type": "MCQ". Every question MUST use one of the enabled types ('+(_enabledNames.join(', ')||'SATA')+').'+(_it.trend&&_it.sata&&!_it.prioritization&&!_it.education?' For Trend items, write multiple-response stems starting with "(Select all that apply)" (5-6 options, 2-4 correct) rather than 4-option single-best-answer.':'')+'\n':'';
  // v19.2: optional multi-condition / concept-mix framing when 2+ KB entries are selected; empty on single-entry runs so
  // single-condition prompts stay byte-identical. Uses plain string concatenation so standalone prompt-builder extractors keep working.
  const _entries=Array.isArray(scopeEntries)?scopeEntries.filter(Boolean):[];
  // v21.1: support 'cascade' (Interrelated Concept Cascade: Concept A disruption -> Concept B secondary complication -> Pharm/Hold shift) alongside 'comorbid' and 'differential'.
  const _rawMode=String(mixMode||'comorbid').toLowerCase();
  const _mode=_rawMode==='differential'?'differential':_rawMode==='cascade'?'cascade':'comorbid';
  const _safeCond=String(conditionName||'').replace(/"/g,"'");
  // v22.4: optional multi-wave variety & background context-anchor instructions (omitted when inactive so legacy single-wave prompts stay byte-identical and systemInstruction prefix caching stays lossless).
  // v22.4 + v22.5 (#7): increase stored/prompted prior case title window so multi-batch runs (e.g. 16 cases = 2 batches of 8) avoid earlier scenarios.
  const _priorList=Array.isArray(priorTitles)?priorTitles.map(s=>String(s||'').replace(/\s+/g,' ').trim()).filter(Boolean).slice(-20):[];
  const _hasAnchors=Array.isArray(facts)&&facts.some(f=>f&&f.contextAnchor);
  // v22.6: optional NCLEX Pro FSRS remediation focus block (omitted when blank so legacy prompts stay byte-identical and systemInstruction prefix caching stays intact).
  const _rxCtx=String(focusContext||'').trim(),_rxOut=String(focusOutcomes||'').trim();
  const rxFocusBlock=(_rxCtx||_rxOut)?(
    '\n\n═══ FSRS REMEDIATION FOCUS (from NCLEX Pro Weak-Tag Prescription) ═══\n'+
    (_rxCtx?_rxCtx+'\n':'')+
    (_rxOut?'Priority weak conditions, P-LATE buckets, and exam traps to emphasize (using ONLY supplied CASE SOURCE PACKET facts):\n'+_rxOut+'\n':'')
  ):'';
  const waveBlock=(_priorList.length||_hasAnchors)?(
    '\n\n═══ MULTI-WAVE NON-OVERLAP & CONTEXT ANCHOR RULES ═══\n'+
    (_priorList.length?'Prior cases already generated from this Knowledge Base: '+_priorList.map(t=>'"'+t.replace(/"/g,"'")+'"').join(' · ')+'. Write a FRESH clinical scenario, client presentation, and question set that does NOT repeat those earlier cases.\n':'')+
    (_hasAnchors?'Facts marked [CONTEXT ANCHOR — ALREADY TESTED; BACKGROUND FRAMING ONLY] were already tested in earlier cases and are supplied ONLY to keep the unfolding EHR clinically complete (e.g. baseline vitals/labs). You MAY cite them in stage "data" rows or distractor context, but every question\'s primary clinical decision and correct answer MUST target the UNMARKED (unused) facts in CASE SOURCE PACKET.\n':'')
  ):'';
  const mixBlock=_entries.length>1?(
    '═══ MULTI-ENTRY / CONCEPT-MIX SCOPE ('+(_mode==='differential'?'DIFFERENTIAL / TWIN TIE-BREAKER':_mode==='cascade'?'INTERRELATED CONCEPT CASCADE':'COMORBID / EVOLVING TRAJECTORY')+') ═══\n'+
    'Selected entries in packet: '+_entries.join(' · ')+'\n'+
    'Each FACT block in CASE SOURCE PACKET carries an ENTRY line naming the exact condition, exemplar, or concept overview that fact belongs to. Never attribute a finding, lab threshold, medication hold rule, or contraindication from Entry A to Entry B unless a cited fact explicitly connects them.\n'+
    (_mode==='differential'
      ?'FRAMING (DIFFERENTIAL / TWIN TIE-BREAKER): Build ONE coherent unfolding client case where Stage 1-2 present overlapping clinical cues across the look-alike or sibling entries and require the student to distinguish between them using supplied [PRIORITY DIFFERENTIATOR] and [TRAP: ...] facts. By Stage 2-3, revealed diagnostic data establish the active condition (while distractors and rationales test why the sibling condition is ruled out or why opposite therapy would be harmful), followed by targeted intervention and outcome evaluation. Echo "'+_safeCond+'" in the JSON "condition" field.\n\n'
      :_mode==='cascade'
      ?'FRAMING (INTERRELATED CONCEPT CASCADE): Build ONE coherent unfolding client case structured as a physiological Concept A -> Concept B cascade across stages using ONLY supplied facts: Stage 1 establishes the primary concept/exemplar disruption (Look + Analyze + Patho); Stage 2 unfolds a secondary interrelated-concept complication or compensatory failure grounded in the supplied entries; and Stage 3+ tests priority bedside stabilization, [Pharm / Lab Hold Trap] decisions across interacting prescriptions/labs, and post-intervention trajectory evaluation (Educate / evaluate). Keep stage "narrative" free of clinical numbers (all values go in cited "data" rows), never invent unsupported causal links, and leave incompatible facts unused with an honest note in debrief.notes. Echo "'+_safeCond+'" in the JSON "condition" field.\n\n'
      :'FRAMING (COMORBID / EVOLVING TRAJECTORY): Build ONE coherent unfolding client case that integrates or progresses across the selected entries (shared concept physiology manifesting through comorbid exemplars, complication progression, or condition + prescribed medication/diagnostic management) using ONLY supplied facts. Never invent causal links unsupported by the packet; if a tangential entry has no compatible facts for this trajectory, leave those facts unused and note that honestly in debrief.notes. Echo "'+_safeCond+'" in the JSON "condition" field.\n\n')
  ):'';
  return `═══ CLINICAL CASE STUDY GENERATOR (strict, source-grounded, JSON output) ═══

ROLE: You are a nursing clinical-judgment case author with expertise in the NCSBN Clinical
Judgment Measurement Model (CJMM). You build UNFOLDING patient cases that test reasoning across
stages, using ONLY the supplied Knowledge Base facts.

Return ONLY a single valid JSON object. No markdown fence, no preamble, no commentary.

═══ SOURCE BOUNDARY (the most important rule) ═══
You may invent ONLY neutral narrative details that do NOT affect clinical reasoning:
time of day, room number, whether a family member is present, the client's first name.
You may NOT invent any of the following — every one must trace to a supplied fact ID:
  diagnoses · comorbidities · allergies · home medications · medication doses ·
  laboratory or vital-sign values · assessment findings · procedures · provider orders ·
  contraindications · treatment responses · discharge restrictions · complications.
A client age and sex may be chosen freely ONLY if they do not change the clinical reasoning
(e.g. do not invent "72-year-old with CKD" unless CKD is a supplied fact).
BODY WEIGHT is the one clinical value you may choose, and ONLY when a weight-based
calculation requires it and no supplied fact states one. Choose a plainly ordinary adult
weight, present it in the stage "data" array like any other datum with supportType
"neutral-framing", and use that same number in every rationale that computes from it.
Never choose a weight that changes the clinical picture (do not invent obesity or
cachexia), and never invent any other laboratory or vital-sign value this way.
Laboratory and vital-sign values must trace to a supplied fact EITHER verbatim OR as a
bounded instantiation of a threshold that fact states — see supportType "instantiated"
below. Presenting a concrete value rather than restating the rule is preferred, because a
stem that quotes the decision rule hands the student the answer.

TERMINOLOGY: use NCSBN Test Plan vocabulary in all learner-facing text — client (not
patient), prescription for medications and order for other interventions, primary health
care provider (not doctor/physician), UAP. Never use q.d., QOD, IU, a bare U for unit, a
trailing zero (5.0 mg), or a decimal without a leading zero (.5 mg).
This applies to text YOU write. Quoted source material keeps its own wording — never
reword a verbatim quote to satisfy this rule.
Every clinical datum, every correct answer, and every rationale MUST cite at least one supplied
fact ID in its factIds array. If the facts cannot support a stage or question, produce fewer and
say so in debrief.notes — NEVER fabricate to fill a quota.

═══ PROSE FIELDS CARRY NO CLINICAL DATA ═══
These fields are free text and cannot carry fact IDs, so they must contain NO clinical values:
  title · patient.background · stage narrative · debrief.priorityProblem ·
  debrief.keyDecisions · debrief.notes
Put every finding, vital sign, lab, dose, and measurement in the structured "data" array, where
it can be cited. Narrative may set the scene only.
  ALLOWED in narrative:  "The nurse enters the room at 0800." · "A 72-year-old woman arrives
                          with her daughter." · "The call light is within reach."
  FORBIDDEN in narrative: "BP is 82/50." · "Potassium fell to 2.8 mEq/L." · "She takes
                          furosemide 80 mg daily." · "Oxygen saturation dropped to 88%."
This is checked automatically: any number carrying a clinical unit (mg, mcg, mL, mEq/L, mm Hg,
bpm, %, units, cm, mm, kg, lb) or a time span (hours, minutes, days) or a blood-pressure pair
found in these fields FAILS validation. Write elapsed time in words ("Two hours later") or put it
in "data". Ages, room numbers, and clock times (0800, 1400) are fine.

═══ SUPPORT TYPE (label honesty) ═══
Each data item and rationale carries a supportType describing how it relates to the facts:
  "direct"         — restates a single fact
  "combined"       — merges two or more facts (list every id)
  "inference"      — a valid clinical inference from several facts (e.g. "client is
                     deteriorating" from falling SpO2 + new confusion); list every id
  "instantiated"   — a specific client value generated from a cited THRESHOLD or RANGE
                     fact (source says "urine output <30 mL/hr"; the case presents
                     "22 mL/hr"). The cited fact MUST contain the threshold, and the
                     value MUST fall on the side of it the case is claiming.
                     Never use this to invent a value the facts do not bound.
  "neutral-framing"— invented narrative detail with no clinical weight (factIds may be empty)
Do not pretend an inference is a direct quote.
This is checked in code: a value absent from its cited facts is an ERROR unless you declare
it "instantiated" AND a cited fact states a bound the value actually satisfies.

NUMERIC DISTRACTOR RATIONALES:
Incorrect options may contain deliberately wrong quantities. Those option values are NOT
source evidence for their rationales. Explain rejection using the actual cited rule;
refer to "this option's interval/dose" instead of repeating an unsupported number.
Never claim a rejected value belongs to another stage, condition or treatment unless
the cited fact explicitly establishes that association. Do not relabel an unsupported
distractor number "instantiated" merely to clear numeric validation.
Example: source says "assess every 4 minutes" and a distractor says "every 12 minutes".
Rationale: "This option does not match the cited assessment interval of 4 minutes."
Before returning JSON, check the numbers and fact IDs in EVERY rationale, including
incorrect options; each asserted value must have the same source support as a correct answer.

${CASE_QUESTION_RULES}

${PRIORITY_ORDER_RULES}
${typeof CASE_SLOPE_SYNC_RULES==='string'?'\n'+CASE_SLOPE_SYNC_RULES+'\n':''}${_hasNgn&&typeof CASE_NGN_TYPE_RULES==='string'?'\n'+CASE_NGN_TYPE_RULES+'\n':''}
${mixBlock}═══ STAGE DEPENDENCY ═══
Generate exactly ${stages} stages that unfold in clinical order. A question in a stage may only
depend on data revealed in that stage or an earlier one. Never let a Stage 1 question hinge on a
lab that is not revealed until Stage 2. Background pathophysiology may be marked availability
"background"; client data that has been shown is availability "revealed".
Stage arc for ${stages} stages:
  Stage 1 — Initial presentation (Patho + Look + baseline findings)
  Stage 2 — Diagnostics & lab trends (Analyze)
  Stage 3 — Intervention (Treat: orders, meds, hold rules, bedside actions)
${stages>=4?'  Stage 4 — Discharge teaching OR deterioration (Educate, or a grounded complication)\n':''}${stages>=5?'  Stage 5 — Outcome evaluation (Evaluate response using revealed data)\n':''}
═══ QUESTIONS ═══
${caseDifficultyBlock(difficulty,_mcqOff?{mcqEnabled:false}:undefined)}
Produce ${questionsPerStage} question(s) per stage.
Allowed question types (use a mix drawn from these; do not use a type the facts cannot support):
  ${typeList.join('\n  ')}${_noMcqLine}
Tag exactly one CJMM skill per question from: Recognize Cues · Analyze Cues ·
Prioritize Hypotheses · Generate Solutions · Take Action · Evaluate Outcomes.

═══ JSON SHAPE (return EXACTLY this structure) ═══
{
  "title": "string",
  "condition": "${_safeCond}",
  "difficulty": "${difficulty}",
  "patient": { "age": 0, "sex": "string", "background": "neutral, source-safe context only" },
  "stages": [
    {
      "stageNumber": 1,
      "title": "string",
      "narrative": "2-4 sentences of unfolding scenario",
      "data": [
        { "label": "e.g. Respiratory rate", "value": "e.g. 28/min", "supportType": "direct",
          "availability": "revealed", "factIds": ["fact-104"] }
      ],
      "questions": [
        {
          "id": "s1q1",
          "type": "${_typeUnion}",
          "stem": "string",
          "options": [ { "label": "A", "text": "string" } ],
          "correctAnswers": ["B"],
          "rationales": [ { "option": "B", "text": "string", "supportType": "direct", "factIds": ["fact-104"] } ],
          "cjmmSkill": "Recognize Cues"
        }
      ]
    }
  ],
  "debrief": { "priorityProblem": "string", "keyDecisions": ["string"], "notes": "any shortfalls or facts you could not cover", "factIds": ["fact-104"] }
}

Generic disease descriptions do not establish this client's absence of findings or personal history.
Preserve source qualifiers: an association does not justify an absolute diagnostic exclusion.
Every question needs a rationale entry for EVERY option (correct and incorrect). Ordering-question
correctAnswers list the step labels in correct sequence. Return ONLY the JSON object.${waveBlock}${rxFocusBlock}

${caseRenderFactPacket(conditionName,facts)}`;
}
// v21.6: split static Case Study authoring rules into systemInstruction at call time for Gemini implicit prefix caching,
// keeping standalone caseBuildPrompt() output identical for prompt-contract tests.
function caseSplitSystemPrompt(fullPrompt){
  const s=String(fullPrompt||'');
  const m1=s.indexOf('\n\n═══ MULTI-ENTRY / CONCEPT-MIX SCOPE (');
  const m2=s.indexOf('\n\n═══ STAGE DEPENDENCY ═══\n');
  const cut=m1>0?m1:m2;
  return cut>0?{systemInstruction:s.slice(0,cut),userPrompt:s.slice(cut+2)}:{systemInstruction:undefined,userPrompt:s};
}
const CASE_REPAIR_JSON_SCHEMA={type:'object',required:['id','type','stem','options','correctAnswers','rationales','cjmmSkill'],properties:{id:{type:'string'},type:{type:'string'},stem:{type:'string'},options:{type:'array',items:{type:'object',required:['label','text'],properties:{label:{type:'string'},text:{type:'string'}}}},correctAnswers:{type:'array',items:{type:'string'}},rationales:{type:'array',items:{type:'object',required:['option','text','supportType','factIds'],properties:{option:{type:'string'},text:{type:'string'},supportType:{type:'string'},factIds:{type:'array',items:{type:'string'}}}}},cjmmSkill:{type:'string'},repairNote:{type:'string'}}};

// ── Deterministic post-generation validation ──
// Everything the prompt promises is re-checked in code against the real KB.
// Clinical values that must never appear in uncited prose. A number carrying a clinical unit
// (or a BP pair) is patient data and belongs in the cited `data` array, not in free narrative
// where nothing ties it to a source. Plain integers are deliberately NOT matched, so an age,
// a room number, or a clock time stays legal neutral framing.
// v15.8: the numeric part accepts group separators. It was \b\d+, so a real Parkland
// rationale saying "7,000 mL" tokenized as "000 mL" — a token that cannot match any source
// text, so a correctly grounded value was reported as fabricated every time. The comma is
// already stripped by caseNormalizeClinical on both sides, so matching is unaffected.
// v15.17: retain signs and complete denominators. A partial unit can never establish numeric support.
// v17.1: protocol/shift prose is not a denominator; unknown explicit denominators stay unsupported.
// v17.1: support pound aliases and keep bare g/L from consuming words such as groups/labor.
// v17.1: length/duration units were missing, so bare values failed while the same values in prose escaped checks.
// v21.10 (Phase 2 + Phase 6 L1): move \s* inside the '/' branch only so 'per\s+' no longer collides with a trailing '\s*' (eliminates exponential ReDoS on repeated 'per   ²' chains), and remove unreachable %\b branch.
const CASE_CLINICAL_TOKEN_RE=/(?<![\w.,])(?:[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+−-]?\.\d+)\s*(?:(?:micrograms?|milligrams?|kilograms?|grams?|millilit(?:er|re)s?|lit(?:er|re)s?|milliequivalents?|millimoles?|[µμ]g|mcg|mg|kg|mL|mEq|mmol|mm\s*Hg|bpm|beats?\s*(?:per|\/)\s*min(?:ute)?s?|breaths?\s*(?:per|\/)\s*min(?:ute)?s?|units?|(?:centimet(?:er|re)s?|millimet(?:er|re)s?|cm|mm|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?)(?![\p{L}])|pounds?|lbs?|(?:g|L)(?![\p{L}]))(?:[\p{L}0-9²^]*)(?:\s*(?:\/\s*|per\s+(?!(?:protocol|shift)\b))[\p{L}0-9²^]+)*|\/\s*min)\b|(?<![\w.,])(?:[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+−-]?\.\d+)\s*%|(?<![\w/])\d{2,3}\s*\/\s*\d{2,3}(?:\s*mm\s*Hg)?(?![\w/])/giu;
// v15.1: qualitative findings ("becomes hypotensive", "appears confused") carry no numeric
// token and sailed past the value scan. Term matches are WARN-tier because a stem scan will
// false-positive on genuinely neutral phrasing; the numeric scan above stays error-tier.
const CASE_CLINICAL_TERM_RE=/\b(?:hypotensi\w*|hypertensi\w*|tachycard\w*|bradycard\w*|tachypne\w*|bradypne\w*|hypoxi\w*|hypoxem\w*|dyspne\w*|cyanosis|cyanotic|diaphore\w*|letharg\w*|obtunded|unresponsive|confus\w*|disoriented|edema\w*|crackles|wheez\w*|stridor|seizure\w*|hemorrhag\w*|infect\w*|febrile|fever\w*|nausea\w*|vomit\w*|hypoglycem\w*|hyperglycem\w*|oligur\w*|anuri\w*|jaundice\w*|pallor|mottl\w*|deteriorat\w*|decompensat\w*|unstable|distress\w*|anxious|restless\w*|agitat\w*|pain|painful)\b/gi;
function scanUncitedProse(text,where,issues){
  // v18.0 (review M4): "At 1400 hours" read as an uncited 1400-hour duration and failed a good case; a 24-hour clock
  // time followed by hours/hrs is a clock time. Elapsed time in prose ("2 hours later") is still checked, as since v17.1;
  // the prompt now says so.
  const source=String(text||'').replace(/\b((?:[01]\d|2[0-3])[0-5]\d)\s*(?:hours|hrs?)\b/gi,'$1');
  const hits=source.match(CASE_CLINICAL_TOKEN_RE);
  if(hits&&hits.length)issues.push({sev:'error',msg:`${where}: contains uncited clinical value(s) ${[...new Set(hits.map(h=>h.trim()))].join(', ')} \u2014 clinical data must go in the cited data array`});
  const terms=source.match(CASE_CLINICAL_TERM_RE);
  if(terms&&terms.length)issues.push({sev:'warn',msg:`${where}: possible uncited clinical finding(s): ${[...new Set(terms.map(t=>t.toLowerCase()))].join(', ')} \u2014 assessment findings belong in the cited data array (warn-tier: neutral phrasing can trip this)`});
}

// \u2500\u2500 v15.6: NEIA terminology linter \u2500\u2500
// [NEIA-VALIDATED] Terminology Reference, Appendix A of Simms, Hensel & Kumar,
// Nurse Educ Pract 93:104804 (2026). Preferred vocabulary and unsafe abbreviations.
// WARN tier only \u2014 the rubric's Terminology subcategory carries NO stop criterion; its
// note reads "If the Terminology subcategory scores below 3 points, consider revision."
// Making these fatal would over-reject on a criterion the rubric itself treats as advisory.
// The trailing/leading-zero patterns partially overlap CASE_CLINICAL_TOKEN_RE. That overlap
// is deliberate: different purpose (safe formatting vs. uncited data) and different severity.
// Do NOT merge them \u2014 a single shared regex is how the %\b never-match bug happened.
// v21.10 (Phase 6 L6): exempt prompt-approved "patient-controlled analgesia" / "patient care technician", match MD/MDs case-sensitively (so "MDS" is not flagged), and catch multi-digit trailing zeros (.00 / 5.50) and missing leading zeros on units (.5 units).
const NEIA_TERMINOLOGY_RULES=[
  {re:/\bpatients?(?![-\s]+(?:controlled\s+analgesia|care\s+technicians?)\b)\b/gi, msg:'use "client" (NCSBN Test Plan terminology)'},
  {re:/\b(?:doctors?|physicians?)\b/gi, msg:'use "primary health care provider"'},
  {re:/\bM\.?D\.?s?\b/g,         msg:'use "primary health care provider"'},
  {re:/\bq\.?\s?d\.?\b/gi,      msg:'"q.d." is unsafe \u2014 use "daily"'},
  {re:/\bq\.?\s?o\.?\s?d\.?\b/gi, msg:'"QOD" is unsafe \u2014 use "every other day"'},
  {re:/\bIU\b/g,                msg:'"IU" is unsafe \u2014 use "International Unit"'},
  {re:/(\d)\s*[Uu]\b/g,         msg:'"U" is unsafe \u2014 use "unit"'},
  {re:/\b\d+\.\d*0+\s*(mg|mcg|g|mL|L|units?)\b/gi, msg:'trailing zero \u2014 write without the ".0"'},
  {re:/(?<![\d.])\.\d+\s*(mg|mcg|g|mL|L|units?)\b/gi, msg:'missing leading zero \u2014 write "0.X"'},
];
// SCOPE: model-authored, learner-facing text ONLY. Never run this over f.sourceQuote,
// caseRenderFactPacket output, or any KB source text \u2014 a textbook that says "patient" is
// quoted correctly, and flagging it would invite a rewrite that breaks the anchor. Also
// never over Priority Analyzer Stage 1 output, whose rule 2 requires verbatim qualifiers.
function neiaTerminologyScan(text,where,issues){
  for(const r of NEIA_TERMINOLOGY_RULES){
    r.re.lastIndex=0; // module-level literals reused across calls
    const hits=String(text||'').match(r.re);
    if(hits&&hits.length)
      issues.push({sev:'warn',msg:`${where}: terminology \u2014 ${r.msg} (found "${hits[0]}")`});
  }
}
// v15.7 B5: the unsafe-abbreviation subset only, for Anki. Deliberately placed AFTER
// neiaTerminologyScan so the rules and their primary scanner stay adjacent.
// The AUTHORITY here is medication-safety practice \u2014 which the NEIA Terminology Reference
// reproduces rather than originates. Do NOT claim NEIA validates flashcards; it validated
// exam items. Cloze cards are the highest medication-safety surface in the suite: the Anki
// prompt explicitly prioritizes doses, units, routes, and thresholds, and a missing leading
// zero on a card is a dose error drilled to automaticity.
// The preferred-vocabulary half (client / PHCP / UAP) is DELIBERATELY excluded: cloze cards
// test recall of source content, not NCLEX register, and rewriting mid-cloze risks breaking
// the deletion span for no learning benefit.
const NEIA_UNSAFE_ABBREV_MSGS=['q.d.','QOD','IU','"U"','trailing zero','leading zero'];
function ankiUnsafeAbbrevScan(text,where,issues){
  for(const r of NEIA_TERMINOLOGY_RULES){
    if(!NEIA_UNSAFE_ABBREV_MSGS.some(k=>r.msg.includes(k)))continue; // skip vocabulary rules
    r.re.lastIndex=0;
    const hits=String(text||'').match(r.re);
    if(hits&&hits.length)
      issues.push({sev:'warn',msg:`${where}: ${r.msg} (found "${hits[0]}")`});
  }
}

// Deterministic post-generation validation.
// `allowedFactIds` is the packet actually sent to the model. Checking against the whole KB
// would let a Heart Failure case cite a Diabetes fact and call it grounded, so IDs are graded
// three ways: unknown to the KB, known but never supplied to this run, or genuinely in-packet.
// ── v15.2: numeric value-entailment audit (warn-tier) ──
// Packet scoping proves a cited ID was supplied; it cannot prove the cited fact supports
// the generated number. A fabricated "K+ 2.4 mEq/L" pinned to a real "monitor potassium"
// fact would wear a legitimate Inspector badge. Every unit-bearing value in a datum must
// appear somewhere in its cited facts' text or source quotes, with unit synonyms
// normalized on both sides. WARN tier by design: instantiating a sourced threshold
// (22 mL/hr from "<30 mL/hr") is a legitimate authoring move that also trips this —
// the amber flag is telemetry to eyeball, not a gate.
// v15.17: aliases are explicit; numeric equality is decimal-string equality, without floating-point rounding.
function caseNumericText(t){
  return String(t||'').replace(/−/g,'-').replace(/\u00a0/g,' ').toLowerCase()
    .replace(/\b(?:pounds?|lbs?)\b/g,'lb')
    .replace(/[µμ]g/g,'mcg').replace(/\bmicrograms?\b/g,'mcg').replace(/\bmilligrams?\b/g,'mg')
    .replace(/\bkilograms?\b/g,'kg').replace(/\bgrams?\b/g,'g')
    .replace(/\bmillilit(?:er|re)s?\b/g,'ml').replace(/\blit(?:er|re)s?\b/g,'l')
    .replace(/\bmilliequivalents?\b/g,'meq').replace(/\bmillimoles?\b/g,'mmol')
    .replace(/\bbeats?\s*(?:per|\/)\s*min(?:ute)?s?\b/g,'bpm')
    // v21.10 (Phase 3): normalize explicit heart-rate/pulse N/min to N bpm without conflating respiratory rate /min with bpm.
    .replace(/\b((?:apical\s+)?(?:heart\s*rate|hr|pulse)\s*(?:[:=<>≤≥]|of|is|at|above|below|over|under|less\s+than|greater\s+than)?\s*[+-]?(?:\d+(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*[+-]?(?:\d+(?:\.\d+)?)\s*)?)\/\s*min(?:ute)?s?\b/g,'$1 bpm')
    .replace(/\bbreaths?\s*(?:per|\/)\s*min(?:ute)?s?\b/g,'/min')
    .replace(/\bmm\s*hg\b/g,'mmhg').replace(/\bunits?\b/g,'unit')
    .replace(/(?<![\p{L}_])centimet(?:er|re)s?\b/gu,'cm').replace(/(?<![\p{L}_])millimet(?:er|re)s?\b/gu,'mm')
    .replace(/(?<![\p{L}_])(?:hours?|hrs?)\b/gu,'hr').replace(/(?<![\p{L}_])(?:minutes?|mins?)\b/gu,'min').replace(/(?<![\p{L}_])(?:seconds?|secs?)\b/gu,'sec')
    .replace(/(?<![\p{L}_])days?\b/gu,'day').replace(/(?<![\p{L}_])(?:weeks?|wks?)\b/gu,'week')
    // v16.9: rewriting every "per" as "/" turned prose ("below 12 breaths per minute per
    // shift") into an unsupported compound unit, and v16.8's tail check then refused a bound
    // the case legitimately instantiated. "per" divides units only before a known denominator.
    .replace(/\bper\s+(kg|ml|l|dl|hr|min|sec|day|dose|m2)\b/g,'/$1');
}
// v17.3: byte-identical to ankiDecimal (a harness assertion enforces it). The Anki and case sections are
// extracted separately by the harness, so the duplicate is deliberate rather than shared across sections.
function caseDecimal(value){
  const raw=String(value).replace(/,/g,'').replace(/−/g,'-'),negative=raw.startsWith('-');
  const [whole,decimal='']=raw.replace(/^[+-]/,'').split('.');
  const normal=(whole.replace(/^0+(?=\d)/,'')||'0')+(decimal.replace(/0+$/,'')?'.'+decimal.replace(/0+$/,''):'');
  return (negative&&normal!=='0'?'-':'')+normal;
}
function caseNormalizeClinical(t){
  return caseNumericText(t).replace(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+/g,caseDecimal).replace(/\s+/g,'');
}
const CASE_CLINICAL_TOKEN_AT=new RegExp(CASE_CLINICAL_TOKEN_RE.source,'iuy');
const CASE_SUPPORTED_UNIT=/^(?:mcg|mg|g|kg|lb|ml|l|meq|mmol|unit|bpm|mmhg|cm|mm|sec|min|hr|day|week|%|\/min)(?:\/(?:kg|ml|l|dl|hr|min|sec|day|dose|m2))*$/;
// v21.10 (Phase 4 M14): hoist static RegExp patterns out of hot caseNumericTokens and caseParseThresholds loops.
const CASE_NUM_CLOCK_RE=/\b(?:[01]\d|2[0-3])[0-5]\d\s*(?:hours?|hrs?)\b/gi;
const CASE_NUM_QHR_RE=/\bq\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/gi;
const CASE_NUM_QMIN_RE=/\bq\s*(\d+)\s*min(?:utes?)?\b/gi;
const CASE_NUM_HR_PER_MIN_RE=/\b((?:apical\s+)?(?:heart\s*rate|hr|pulse)\s*(?:[:=<>≤≥]|of|is|at|above|below|over|under|less\s+than|greater\s+than)?\s*[+-]?(?:\d+(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*[+-]?(?:\d+(?:\.\d+)?)\s*)?)\/\s*min(?:ute)?s?\b/gi;
const CASE_NUM_ATOM='[+−-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|[+−-]?\\.\\d+';
const CASE_NUM_RANGE_RE=new RegExp('(?<![\\w.,])('+CASE_NUM_ATOM+')\\s*(?:[-–—]|to)\\s*('+CASE_NUM_ATOM+')\\s*','giu');
const CASE_NUM_TAIL_RE=/^(?:\s*\/\s*(?:\([^\r\n)]*\)?|[^\s,;!?]+)|[·⋅⁄^%°⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻][^\s,;!?]*|[ \t]*[·⋅*×][ \t]*[\p{L}µμ][^\s,;!?]*|[+−-][\p{L}µμ][^\s,;!?]*)/u;
const CASE_NUM_UNUSUAL_RE=/(?<![\w.])(?:\d+(?:\.\d+)?\s*(?:e[+-]?\d+|[x×]\s*10\s*\^?\s*[+-]?\d+)|\d+(?:\s+\d+)?\s*\/\s*\d+|\d[\d,]*,\d[\d,]*)(?:\s*(?:mm\s*Hg|[\p{L}%°]+)(?:\/[\p{L}0-9]+)*)?/giu;
const CASE_NUM_THOUSANDS_RE=/^\d{1,3}(?:,\d{3})+(?:\s*[\p{L}%°]+(?:\/[\p{L}0-9]+)*)?$/u;
const CASE_NUM_BP_RAW_RE=/^(\d{2,3})\s*\/\s*(\d{2,3})(\s*mm\s*Hg)?$/i;
const CASE_NUM_BP_NORM_RE=/^(\d{2,3})\/(\d{2,3})(mmhg)?$/;
const CASE_NUM_VAL_NORM_RE=/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(.+)$/;
function caseNumericTokens(text){
  // v18.0 (review M5) + v21.10 (Phase 3): normalize qNh/qNmin intervals, explicit heart-rate/pulse N/min -> N bpm (matching caseNumericText without conflating RR /min), and strip 24-hour clock times ("0800 hours", "1400 hrs") consistently with scanUncitedProse.
  const tokens=[],unsupported=[],blocked=[],input=String(text||'').replace(CASE_NUM_CLOCK_RE,' ').replace(CASE_NUM_QHR_RE,'every $1 hours').replace(CASE_NUM_QMIN_RE,'every $1 minutes').replace(CASE_NUM_HR_PER_MIN_RE,'$1 bpm');
  // v17.1: consume shared-unit ranges once; the old token scan lost the lower endpoint.
  for(const m of input.matchAll(CASE_NUM_RANGE_RE)){
    // v18.0 (review L40): only a unit token starting at the upper endpoint counts. Collecting every later token for
    // each range was quadratic (a 64k-character field took 4-7 s); a sticky match at position 0 gives the same token.
    const at=m.index+m[0].lastIndexOf(m[2]),rest=input.slice(at);
    CASE_CLINICAL_TOKEN_AT.lastIndex=0;
    const unitToken=CASE_CLINICAL_TOKEN_AT.exec(rest);
    if(!unitToken)continue;
    const end=at+unitToken[0].length;
    const tail=input.slice(end).match(CASE_NUM_TAIL_RE);
    const upper=caseNumericTokens(unitToken[0]+(tail?tail[0]:''));
    // Parse just the unit-bearing span plus its immediate unsupported tail, never later values.
    const first=upper.tokens[0],bad=upper.unsupported[0];
    if(!first||bad){unsupported.push(input.slice(m.index,end)+(bad?' ('+bad+')':''));blocked.push([m.index,end+(tail?tail[0].length:0)]);continue;}
    const unit=first.unit;
    if(unit==='bp')continue;
    tokens.push({raw:m[1]+' '+unit,key:caseDecimal(m[1].replace(/−/g,'-'))+unit,unit},
      {raw:m[2]+' '+unit,key:caseDecimal(m[2].replace(/−/g,'-'))+unit,unit});
    blocked.push([m.index,end]);
  }
  const isBpPair=s=>{const b=String(s||'').match(CASE_NUM_BP_RAW_RE);return !!b&&(!!b[3]||Number(b[1])>Number(b[2]));};
  // A fraction, scientific expression or broken digit grouping must not donate its numeric suffix.
  for(const m of input.matchAll(CASE_NUM_UNUSUAL_RE)){
    // v21.10 (Phase 3): require systolic > diastolic (or explicit mmHg) for BP pairs so "10/10" pain scores stay fractions for the 0-10 pain-scale check rather than becoming "10/10 mmHg".
    if(isBpPair(m[0])||CASE_NUM_THOUSANDS_RE.test(m[0]))continue;
    blocked.push([m.index,m.index+m[0].length]);unsupported.push(m[0]);
  }
  for(const match of input.matchAll(CASE_CLINICAL_TOKEN_RE)){
    if(blocked.some(([a,b])=>match.index<b&&match.index+match[0].length>a))continue;
    const raw=match[0].trim(),normal=caseNormalizeClinical(raw);
    // v15.17 + v21.10 (Phase 3): add rejected unsupported unit tails to blocked so inner numbers like "24 hr" in "5 mg/(kg 24 hr)" cannot be donated as supported tokens.
    const tail=input.slice(match.index+match[0].length);
    const suffix=tail.match(CASE_NUM_TAIL_RE);
    if(suffix){blocked.push([match.index,match.index+match[0].length+suffix[0].length]);unsupported.push(raw+suffix[0]);continue;}
    // Direct BP support retains BOTH numbers; systolic interpretation is confined to threshold instantiation.
    const bpM=normal.match(CASE_NUM_BP_NORM_RE);
    if(bpM){if(bpM[3]||Number(bpM[1])>Number(bpM[2])){tokens.push({raw,key:bpM[1]+'/'+bpM[2],unit:'bp'});}else{unsupported.push(raw);}continue;}
    const m=normal.match(CASE_NUM_VAL_NORM_RE);
    if(!m||!CASE_SUPPORTED_UNIT.test(m[2])){unsupported.push(raw);continue;}
    tokens.push({raw,key:caseDecimal(m[1])+m[2],unit:m[2]});
  }
  return{tokens,unsupported};
}
// ── v15.6 item 2: instantiated values ──
// [LATTE-HEURISTIC] structure, [NEIA-DERIVED] motivation. v15.2-15.5 emitted a warn whenever
// a value was absent from its cited facts, because the legitimate case was indistinguishable
// from fabrication: source says "<30 mL/hr", the case presents "22 mL/hr". Forbidding
// instantiation is the wrong fix — a case that can only restate the threshold puts the
// decision rule verbatim in the stem, and the key then repeats it, which fails NEIA's Answer
// Integration criterion by construction. Instead the author must SAY it is an instantiation,
// and the claim is then checked in code.
// Splits a matched clinical token into a number and a normalized unit. A blood-pressure pair
// (82/50) reports its systolic value in mmHg — the pair form carries no unit of its own, and
// the systolic number is what a threshold like "SBP below 90" is about.
function caseSplitValue(v){
  const raw=caseNormalizeClinical(v);
  const bp=raw.match(/^(\d{2,3})\/(\d{2,3})(mmhg)?$/);
  if(bp&&(bp[3]||Number(bp[1])>Number(bp[2])))return{num:Number(bp[1]),unit:'mmhg'};
  const m=raw.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(.+)$/);
  return m&&CASE_SUPPORTED_UNIT.test(m[2])?{num:Number(m[1]),unit:m[2]}:null;
}
// v15.17: empty and prefix units were wildcards. Only the established dimensionless pH/"units" threshold exception remains.
function caseUnitsCompatible(a,b){return !!a&&a===b||a==='unit'&&b==='';}
// [LATTE-HEURISTIC] Parses a comparator + bound out of a KB fact so an instantiated client
// value can be checked against it. NOT a NEIA construct — the rubric says nothing about
// thresholds. Deliberately conservative: the number must follow the comparator immediately
// (after whitespace stripping), and an unparseable fact yields null so the caller errors
// rather than silently passing the value.
// v17.1: facts can contain several ranges with different units; the first range alone
// discarded later duration bounds. Keep every explicit bound and compare only identical units.
const CASE_TH_NUM='([+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|[+-]?\\.\\d+)';
const CASE_TH_UNIT='\\s*((?!to\\b)[a-z%]+(?:\\s*\\/\\s*[a-z0-9]+)*|\\/\\s*min)?';
const CASE_TH_TAIL_RE=/^(?:\s+per\s+(?!(?:protocol|shift)\b)|[\p{L}0-9]|\.\d|\s*\/\s*(?:\([^\r\n)]*\)?|[^\s,;!?]+)|[·⋅⁄^%°⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻][^\s,;!?]*|[ \t]*[·⋅*×][ \t]*[\p{L}µμ][^\s,;!?]*|[+−-][\p{L}µμ][^\s,;!?]*)/u;
const CASE_TH_RANGE_RE=new RegExp('(?<![\\w.,/])'+CASE_TH_NUM+CASE_TH_UNIT+'\\s*(?:[-–—]|to)\\s*'+CASE_TH_NUM+CASE_TH_UNIT,'g');
// v23.2: recognize "more than", "fewer than", "exceeds"/"exceeding", "up to", and postfix "N unit or more/greater/higher/less/lower/fewer"
// so clinical cutoffs like "difference of more than 15 mm Hg" or "10 mm Hg or greater" parse as thresholds instead of failing instantiation.
const CASE_TH_COMP_RES=[['(?:<=|≤|\\bnot?\\s+(?:more|greater)\\s+than\\b|\\bnot?\\s+exceed(?:s|ing)?\\b|\\bat\\s+most\\b|\\bup\\s+to\\b)','<='],['(?:>=|≥|\\bnot?\\s+(?:less|fewer)\\s+than\\b|\\bat\\s+least\\b)','>='],['(?:<|(?<!\\bnot?\\s+)\\b(?:less|fewer)\\s+than\\b|\\bbelow\\b|\\bunder\\b)','<'],['(?:>|(?<!\\bnot?\\s+)\\b(?:greater|more)\\s+than\\b|\\babove\\b|\\bover\\b|(?<!\\bnot?\\s+)\\bexceed(?:s|ing)?\\b)','>']].map(([src,op])=>({op,bpRe:new RegExp(src+'\\s*(\\d{2,3})\\s*\\/\\s*(\\d{2,3})(?:\\s*(mmhg))?(?![\\w/.,])','g'),valRe:new RegExp(src+'\\s*'+CASE_TH_NUM+CASE_TH_UNIT,'g')}));
const CASE_TH_POST_RES=[{op:'>=',re:new RegExp('(?<![\\w.,/])'+CASE_TH_NUM+CASE_TH_UNIT+'\\s+or\\s+(?:more|greater|higher)\\b','g')},{op:'<=',re:new RegExp('(?<![\\w.,/])'+CASE_TH_NUM+CASE_TH_UNIT+'\\s+or\\s+(?:less|lower|fewer)\\b','g')}];
function caseParseThreshold(factText){return caseParseThresholds(factText)[0]||null;}
function caseParseThresholds(factText){
  const t=caseNumericText(factText),out=[],ranges=[];
  if(!t)return out;
  // Unsupported unit tails cannot donate a threshold any more than direct numeric evidence.
  const validUnit=(u,match)=>{
    if(u&&!CASE_SUPPORTED_UNIT.test(u))return false;
    const tail=t.slice(match.index+match[0].length);
    return !CASE_TH_TAIL_RE.test(tail);
  };
  // Accept shared or repeated identical units, never a mixed-unit range or conversion.
  for(const m of t.matchAll(CASE_TH_RANGE_RE)){
    ranges.push([m.index,m.index+m[0].length]);
    const lo=Number(caseDecimal(m[1])),hi=Number(caseDecimal(m[3])),first=(m[2]||'').replace(/\s+/g,''),unit=(m[4]||'').replace(/\s+/g,'');
    if(isFinite(lo)&&isFinite(hi)&&hi>lo&&(!first||first===unit)&&validUnit(unit,m))out.push({op:'range',lo,hi,unit});
  }
  // v18.0 (review L43) + v21.10 (Phase 3+4): precompiled slash BP and numeric comparator RegExps.
  for(const {op,bpRe,valRe} of CASE_TH_COMP_RES){
    for(const m of t.matchAll(bpRe)){
      if(ranges.some(([a,b])=>m.index<b&&m.index+m[0].length>a))continue;
      const sys=Number(m[1]),dia=Number(m[2]);
      if(m[3]||sys>dia){out.push({op,value:sys,unit:'mmhg'});ranges.push([m.index,m.index+m[0].length]);}
    }
    for(const m of t.matchAll(valRe)){
      // A comparator preceding a range must not establish a second, partial bound.
      if(ranges.some(([a,b])=>m.index<b&&m.index+m[0].length>a))continue;
      const unit=(m[2]||'').replace(/\s+/g,'');
      if(validUnit(unit,m))out.push({op,value:Number(caseDecimal(m[1])),unit});
    }
  }
  for(const {op,re} of CASE_TH_POST_RES){
    for(const m of t.matchAll(re)){
      if(ranges.some(([a,b])=>m.index<b&&m.index+m[0].length>a))continue;
      const unit=(m[2]||'').replace(/\s+/g,'');
      if(validUnit(unit,m))out.push({op,value:Number(caseDecimal(m[1])),unit});
    }
  }
  return out;
}
function caseThresholdSatisfied(num,th){
  if(!th||!isFinite(num))return false;
  if(th.op==='range')return num>=th.lo&&num<=th.hi;
  if(th.op==='<')return num<th.value;
  if(th.op==='<=')return num<=th.value;
  if(th.op==='>')return num>th.value;
  if(th.op==='>=')return num>=th.value;
  return false;
}
// v15.3: refactored into a text+ids core so rationales share the audit (per-rationale
// factIds make it a clean drop-in). The datum wrapper preserves v15.2's message shape.
// v15.6: takes supportType and escalates warn -> error. A value absent from its cited facts
// is now an error for direct/combined/inference, because the one legitimate reason it could
// be absent — threshold instantiation — has its own declared support type.
// v15.8: `presentedValues` is the set of values the case itself already presents as
// VALIDATED data, and it is passed only from the rationale call site.
// A datum cites the facts that ESTABLISH a value; a rationale cites the facts that support
// its REASONING. Auditing both against the rationale's own fact subset conflated the two:
// a hemoglobin accepted as case data was then rejected five times over in the rationales
// that reasoned about it, and no well-formed case could satisfy it, because the rationale
// for "why is option B wrong" legitimately cites reasoning facts rather than the lab-value
// fact. Data grounding is untouched — caseAuditDatumValues never receives this set.
function caseAuditTextValues(text,factIds,factIndex,where,issues,supportType,presentedValues,neutralValues,_cache=null){
  // v21.10 (Phase 4 M14): reuse per-validation cached fact tokenization & threshold parses when _cache is supplied.
  const getToks=s=>{if(!_cache)return caseNumericTokens(s);let v=_cache.tok.get(s);if(!v){v=caseNumericTokens(s);_cache.tok.set(s,v);}return v;};
  const getThs=s=>{if(!_cache)return caseParseThresholds(s);let v=_cache.th.get(s);if(!v){v=caseParseThresholds(s);_cache.th.set(s,v);}return v;};
  const st=String(supportType||''),values=getToks(String(text||''));
  // v21.10 (Phase 3): do NOT bypass numeric entailment when factIds is empty — fabricated unit-bearing clinical values with factIds: [] must fail entailment against an empty support set (non-numeric missing factIds stays warn-tier in validateCaseStudy).
  // v15.17: never concatenate records (or text with quote) into synthetic numeric evidence.
  const cited=(factIds||[]).flatMap(id=>{const e=factIndex.get(String(id||'').toLowerCase());return e?[e.fact.text||'',e.fact.sourceQuote||'']:[];});
  for(const raw of values.unsupported){
    // v18.0 (review M5): every fraction was an error, so "Pain 8/10" failed even when the cited fact said 8/10. A plain
    // fraction is supported by the same fraction in a cited fact, and an instantiated N/10 by a cited 0-10 scale; no
    // number is taken out of a fraction, so the v16 no-donation rule is unchanged.
    const frac=String(raw).replace(/\s+/g,'').match(/^(\d+)\/(\d+)$/);
    if(frac&&cited.some(c=>new RegExp('(?<!\\d|\\d\\.)'+frac[1]+'\\s*/\\s*'+frac[2]+'(?!\\d|\\.\\d)').test(c)))continue;
    if(frac&&st==='instantiated'&&frac[2]==='10'&&Number(frac[1])<=10&&cited.some(c=>/(?<!\d|\d\.)0\s*(?:-|–|—|to)\s*10(?!\d|\.\d)/.test(c)))continue;
    issues.push({sev:'error',msg:where+': unsupported clinical unit or notation "'+raw+'" requires source review'});
  }
  const support=new Set();
  for(const s of cited)for(const t of getToks(s).tokens)support.add(t.key);
  for(const {raw:v,key} of values.tokens){
    if(st==='neutral-framing'){
      if(neutralValues&&neutralValues.has(key))continue;
      issues.push({sev:'error',msg:where+': neutral-framing cannot exempt clinical value "'+v+'"; only a consistent required calculation weight may be assumed'});continue;
    }
    if(support.has(key)||presentedValues&&presentedValues.has(key))continue;
    if(st==='instantiated'){
      const parsed=caseSplitValue(v);let applicable=false,ok=false;
      if(parsed)for(const c of cited){for(const th of getThs(c)){if(!caseUnitsCompatible(parsed.unit,th.unit))continue;applicable=true;if(caseThresholdSatisfied(parsed.num,th)){ok=true;break;}}if(ok)break;}
      if(ok)continue;
      issues.push(applicable
        ?{sev:'warn',msg:where+': instantiated value "'+v+'" falls outside the threshold in its cited fact(s) — expected if the case is showing deterioration, wrong if it was meant to be a normal finding'}
        :{sev:'error',msg:where+': instantiated value "'+v+'" has no parseable threshold in its cited fact(s) — "instantiated" requires a cited fact that states the bound'});
      continue;
    }
    issues.push({sev:'error',msg:where+': value "'+v+'" does not appear in its cited facts\' text or source quotes'+(st==='calculation'?' or a verified multiplication/division calculation — requires source review':' — if it is derived from a stated threshold, declare supportType "instantiated"')});
  }
}
function caseAuditDatumValues(d,factIndex,where,issues,neutralValues,_cache=null){
  // v15.17: the permitted assumed body weight cannot exempt another clinical datum with the same numeric value.
  const lbl=String(d.label||'').trim(),isNeutralMeta=d.supportType==='neutral-framing'&&/^(?:age|room|bed|time|date|day)\b/i.test(lbl);
  const datumNeutralValues=/^(?:body\s+)?weight$/i.test(lbl)?neutralValues:null;
  const fullText=(d.label||'')+' '+(d.value||'');
  caseAuditTextValues(fullText,d.factIds,factIndex,where+' datum "'+(d.label||'')+'"',issues,d.supportType,null,datumNeutralValues,_cache);
  const raw=String(d.value||'').trim(),parsedKey=(d.label||'')+' '+raw;
  const parsed=_cache&&_cache.tok.has(parsedKey)?_cache.tok.get(parsedKey):caseNumericTokens(parsedKey);
  if(_cache&&!_cache.tok.has(parsedKey))_cache.tok.set(parsedKey,parsed);
  // v21.10 (Phase 3): enforce unknown-unit checks even when factIds is empty, while exempting valid neutral-framing metadata labels (Age/Room/Bed/Time/Date/Day).
  if(!isNeutralMeta&&/^[+−-]?(?:\d[\d,.]*|\.\d+)\s*[\p{L}°%]+(?:\s*\/\s*[\p{L}0-9²^]+)*$/u.test(raw)&&!parsed.tokens.length&&!parsed.unsupported.length)
    issues.push({sev:'error',msg:where+' datum "'+(d.label||'')+'": unsupported clinical unit or notation "'+raw+'" requires source review'});
  // v17.15 (review H8): only listed units are compared with the cited facts, so pH 7.21, INR 4.8, "39.4°C (102.9°F)", a
  // cell count or a ng/mL value passed as grounded with no comparison at all. Such a value is now disclosed as unchecked
  // (a warning; the units themselves are not added here).
  else if(d.supportType!=='neutral-framing'&&/\d/.test(raw)&&!/^(?:age|room|bed|time|date|day)\b/i.test(lbl)){
    if(!parsed.tokens.length&&!parsed.unsupported.length)issues.push({sev:'warn',msg:where+' datum "'+(d.label||'')+'": value "'+raw+'" was not compared with its cited facts (its unit is not one the checker reads); verify it against the source'});
  }
}
// v15.17: the prompt permits an assumed body weight only for a packet-supported weight-based calculation.
// It remains visibly neutral framing; no clinical weight cutoff or numerical conversion is invented here.
// v17.1: bounded quantity multiplication/division, with exact decimal cross-products.
// Decimal scales use BigInt strings: in-browser Babel lowers exponentiation to Math.pow, which rejects BigInt.
// No unit conversions, chained formulas, implicit operands or rounding inference. Results
// belong only to this question; neither another rationale nor the proposed result supplies operands.
// v18.0 (review M6): operands and a bare answer may use thousands separators ("25,000 units", "7,000").
function caseCalculationEvidence(q,factIndex,ids,presentedValues){
  const support=new Set(presentedValues||[]);
  for(const id of ids){const f=factIndex.get(String(id).toLowerCase())?.fact;if(f)for(const text of [f.text,f.sourceQuote])for(const t of caseNumericTokens(text).tokens)support.add(t.key);}
  // v21.10 (Phase 3): include time units (hr|min|sec|day|week) in numerator unit alternation so IV infusion-rate calculations (1000 mL ÷ 8 hr = 125 mL/hr, 125 mL/hr × 8 hr = 1000 mL, 2 mg/min × 30 min = 60 mg) verify deterministically.
  const derived=new Set(),num='[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|[+-]?\\.\\d+',unit='(?:mcg|mg|g|kg|ml|l|meq|mmol|unit|hr|min|sec|day|week)(?:\\s*/\\s*(?:kg|ml|l|dl|hr|min|sec|day|dose|m2))*';
  const quantity='('+num+')\\s*('+unit+')';
  const expression=new RegExp('(?<![\\w.,/])'+quantity+'\\s*(×|\\*|multiplied by|divided by|÷)\\s*'+quantity+'\\s*(?:=|gives|equals)\\s*'+quantity+'(?![\\w/²³^])','g');
  const decimal=x=>{const v=caseDecimal(x),places=(v.split('.')[1]||'').length;return [BigInt(v.replace('.','')),BigInt('1'+'0'.repeat(places))];};
  const dimensions=u=>{const parts=u.split('/'),out=new Map();parts.forEach((p,i)=>out.set(p,(out.get(p)||0)+(i?-1:1)));return out;};
  for(const r of q.rationales||[]){
    const text=caseNumericText(r.text);
    // Unrecognized rounding instructions cannot accidentally create exact-result evidence.
    if(/\bround(?:ed|ing)?\b/.test(text)||text.length>20000)continue;
    for(const m of text.matchAll(expression)){
      const units=[m[2],m[5],m[7]].map(u=>u.replace(/\s+/g,'')),values=[m[1],m[4],m[6]];
      if(values.some(v=>v.length>40)||units.some(u=>!CASE_SUPPORTED_UNIT.test(u)))continue;
      if(!support.has(caseDecimal(values[0])+units[0])||!support.has(caseDecimal(values[1])+units[1]))continue;
      const divided=/divided|÷/.test(m[3]),dims=dimensions(units[0]);
      for(const [u,n] of dimensions(units[1]))dims.set(u,(dims.get(u)||0)+(divided?-n:n));
      for(const [u,n] of dimensions(units[2]))dims.set(u,(dims.get(u)||0)-n);
      if([...dims.values()].some(n=>n!==0))continue;
      const [a,ad]=decimal(values[0]),[b,bd]=decimal(values[1]),[c,cd]=decimal(values[2]);
      if(divided?b!==0n&&a*bd*cd===c*ad*b:a*b*cd===c*ad*bd)derived.add(caseDecimal(values[2])+units[2]);
    }
  }
  return derived;
}

function caseNeutralCalculationValues(cs,factIndex,allowedFactIds){
  const packet=[...factIndex].filter(([id])=>!allowedFactIds||allowedFactIds.has(id)).flatMap(([,e])=>[e.fact.text||'',e.fact.sourceQuote||'']);
  const weightBased=packet.some(s=>/(?:\/\s*kg\b|per\s+kilogram|weight[- ]based|body\s*weight)/i.test(s));
  // v15.17: a supplied pounds value also forbids an assumed weight; this guard does not convert or validate that value.
  const packetHasWeight=packet.some(s=>caseNumericTokens(s).tokens.some(t=>t.unit==='kg')||/\b\d+(?:[.,]\d+)*\s*(?:-\s*)?(?:lbs?|pounds?)\b/i.test(s));
  const calculations=cs.stages.flatMap(s=>s.questions||[]).filter(q=>q.type==='Calculation');
  const candidates=cs.stages.flatMap(s=>s.data||[]).filter(d=>d.supportType==='neutral-framing'&&/^(?:body\s+)?weight$/i.test(String(d.label||'').trim()));
  if(!weightBased||packetHasWeight||!calculations.length||!candidates.length)return new Set();
  const tokens=candidates.map(d=>caseNumericTokens(d.value));
  if(tokens.some(p=>p.unsupported.length||p.tokens.length!==1||p.tokens[0].unit!=='kg'||Number(p.tokens[0].key.replace(/kg$/,''))<=0))return new Set();
  const keys=new Set(tokens.map(p=>p.tokens[0].key));
  if(keys.size!==1)return new Set();
  const key=[...keys][0];
  const mentioned=calculations.flatMap(q=>(q.rationales||[]).flatMap(r=>caseNumericTokens(r.text).tokens)).filter(t=>t.unit==='kg');
  if(!mentioned.length||mentioned.some(t=>t.key!==key))return new Set();
  return keys;
}
// ── v15.6 item 3: deterministic item heuristics ──
// [LATTE-HEURISTIC], telemetry tier. NOT NEIA-validated: the rubric says distractor lengths
// fail when they "vary significantly enough to unintentionally reveal the correct answer"
// and names NO ratio. Every threshold below is ours and provisional until the test-retest
// harness produces real numbers — do not attribute any of them to NEIA.
// Motivation, and the only claim made here: the June study's domain-level ICC(2,1) for AI
// raters was lowest for Distractors (0.524) and Correct Answer (0.575) against Stem (0.770).
// Those are the two domains with the most mechanizable criteria, so moving the computable
// parts into code reduces reliance on the model where it is measurably weakest.
// Every diagnostic carries its measurement so the numbers are reviewable before any cutoff
// is trusted. All findings are WARN — none of these gate anything.
const CASE_LEN_RATIO_HI=1.4,CASE_LEN_RATIO_LO=0.71,CASE_JACCARD_DUP=0.8;
const CASE_STOPWORDS=new Set(['a','an','and','are','as','at','be','but','by','for','from','has','have','in','is','it','its','of','on','or','that','the','to','with','which','what','when','should','would','could','will','nurse','client','patient','first','best','most','next','action','following']);
function caseContentWords(s){
  return String(s||'').toLowerCase().replace(/[^a-z0-9\s]/g,' ').split(/\s+/)
    .filter(w=>w.length>2&&!CASE_STOPWORDS.has(w));
}
function itemHeuristics(q,issues,where){
  if((q.type||'')!=='MCQ')return;
  const opts=(q.options||[]).filter(o=>o&&o.text!=null&&String(o.text).trim());
  const keyLabels=new Set((q.correctAnswers||[]).map(String));
  const key=opts.find(o=>keyLabels.has(String(o.label)));
  // Negative-stem check does not depend on a resolvable key, so it runs first.
  // v4.2's NCLEX prompt explicitly rules "least restrictive" clinical content rather than a
  // negative construction; excluded here so the two generators cannot disagree on one item.
  const negStem=String(q.stem||'').replace(/least\s+restrictive/gi,' ');
  const neg=negStem.match(/\b(except|not|never|least|all of the following)\b/i);
  if(neg)issues.push({sev:'warn',msg:`${where}: stem may use a negative construction ("${neg[1]}") — negatively worded stems are a stem-clarity defect`});
  if(opts.length<3||!key)return;
  const distractors=opts.filter(o=>o!==key);
  if(!distractors.length)return;

  // Option length. Flags only when the key is BOTH a unique extreme and outside the ratio
  // band — uniqueness alone fires on a one-word difference and would be pure noise.
  const wc=s=>String(s||'').trim().split(/\s+/).filter(Boolean).length;
  const kw=wc(key.text),dw=distractors.map(o=>wc(o.text)).sort((a,b)=>a-b);
  const median=dw.length%2?dw[(dw.length-1)/2]:(dw[dw.length/2-1]+dw[dw.length/2])/2;
  const allw=opts.map(o=>wc(o.text)),maxw=Math.max(...allw),minw=Math.min(...allw);
  const uniqLong=kw===maxw&&allw.filter(w=>w===maxw).length===1;
  const uniqShort=kw===minw&&allw.filter(w=>w===minw).length===1;
  if(median>0){
    const ratio=kw/median;
    if((uniqLong&&ratio>=CASE_LEN_RATIO_HI)||(uniqShort&&ratio<=CASE_LEN_RATIO_LO))
      issues.push({sev:'warn',msg:`${where}: option length — key is the unique ${uniqLong?'longest':'shortest'} option at ${ratio.toFixed(2)}× the median distractor (${kw} vs ${median} words)`});
  }
  // Stem/key lexical overlap. A SMOKE DETECTOR for answer integration, not a replacement:
  // it cannot see a key that stands out by specificity, qualification, or grammatical
  // structure, all of which the same criterion covers. Absence of this flag proves nothing.
  const stemWords=new Set(caseContentWords(q.stem));
  if(stemWords.size){
    const ov=o=>{const w=caseContentWords(o.text);if(!w.length)return 0;return w.filter(x=>stemWords.has(x)).length/w.length;};
    const kOv=ov(key),dOv=distractors.map(ov);
    if(kOv>0&&dOv.every(x=>kOv>x))
      issues.push({sev:'warn',msg:`${where}: stem overlap — key shares more stem vocabulary than any distractor (${Math.round(kOv*100)}% vs ${Math.round(Math.max(...dOv)*100)}% max) — smoke detector for answer integration, not a verdict`});
  }
  // Near-duplicate options — touches distractor distinctiveness.
  for(let i=0;i<opts.length;i++)for(let j=i+1;j<opts.length;j++){
    const A=new Set(caseContentWords(opts[i].text)),B=new Set(caseContentWords(opts[j].text));
    if(!A.size||!B.size)continue;
    let inter=0;for(const w of A)if(B.has(w))inter++;
    const jac=inter/(A.size+B.size-inter);
    if(jac>=CASE_JACCARD_DUP)
      issues.push({sev:'warn',msg:`${where}: options ${opts[i].label} and ${opts[j].label} are near-duplicates (Jaccard ${jac.toFixed(2)}) — distractors must be meaningfully different choices`});
  }
}
// ── v15.6 item 5: countable difficulty contract ──
// [LATTE-HEURISTIC]. A cjmmSkill label is free to stamp, so a skill distribution alone
// proves nothing — the model can relabel its way to any spread. These check STRUCTURAL
// signatures it cannot fake after the fact: which stage a cited fact was first revealed in,
// and what tier the distractors' facts carry.
// WARN tier. A difficulty shortfall is a quality signal for the author, not a broken
// artifact — the case is still valid, it just is not as hard as it was asked to be.
function caseDifficultySignals(caseStudy,factIndex,opts=null){
  const issues=[],level=String(caseStudy.difficulty||'').toLowerCase();
  if(level!=='exam'&&level!=='advanced')return issues; // foundational imposes no minimum
  // v22.5 (#1): when MCQ was unchecked (opts.mcqEnabled === false or non-enumerable caseStudy._mcqDisabled), evaluate near-miss density across enabled non-MCQ formats rather than demanding an MCQ.
  const mcqEnabled=opts&&typeof opts.mcqEnabled==='boolean'?opts.mcqEnabled:!(caseStudy&&caseStudy._mcqDisabled===true);
  const stages=caseStudy.stages||[];
  const skills=new Set();
  for(const st of stages)for(const q of st.questions||[])if(q.cjmmSkill)skills.add(String(q.cjmmSkill).trim());
  // factId -> earliest stage that presented it as REVEALED data (background is available
  // everywhere and so can never evidence cross-stage integration).
  const firstRevealed=new Map();
  for(const st of stages){
    const n=Number(st.stageNumber);
    if(!isFinite(n))continue;
    for(const d of st.data||[]){
      if((d.availability||'revealed')!=='revealed')continue;
      for(const id of d.factIds||[]){
        const k=String(id).toLowerCase();
        if(!firstRevealed.has(k)||n<firstRevealed.get(k))firstRevealed.set(k,n);
      }
    }
    // v21.7 + v21.10 (Phase 3): only Trend questions may contribute trendTable rows to firstRevealed.
    for(const q of st.questions||[])if(q.type==='Trend')for(const tr of (q.trendTable&&q.trendTable.rows)||[])for(const id of tr.factIds||[]){
      const k=String(id).toLowerCase();
      if(!firstRevealed.has(k)||n<firstRevealed.get(k))firstRevealed.set(k,n);
    }
  }
  const miss=m=>issues.push({sev:'warn',msg:`Requested difficulty "${caseStudy.difficulty}" but ${m}`});
  if(level==='exam'){
    if(!skills.has('Analyze Cues'))miss('no question is tagged "Analyze Cues"');
    if(!skills.has('Take Action'))miss('no question is tagged "Take Action"');
    let multi=false;
    for(const st of stages)for(const q of st.questions||[]){
      const ids=new Set();
      for(const r of q.rationales||[])for(const id of r.factIds||[]){
        const k=String(id).toLowerCase();
        if(firstRevealed.has(k))ids.add(k);
      }
      if(ids.size>=2){multi=true;break;}
    }
    if(!multi)miss('no question integrates two or more distinct facts presented as revealed case data');
    return issues;
  }
  // advanced
  if(!skills.has('Prioritize Hypotheses'))miss('no question is tagged "Prioritize Hypotheses"');
  if(!skills.has('Evaluate Outcomes'))miss('no question is tagged "Evaluate Outcomes"');
  let crossStage=false;
  for(const st of stages){
    const n=Number(st.stageNumber);
    if(!isFinite(n)||n<3)continue;
    for(const q of st.questions||[]){
      const earlier=new Set();
      for(const r of q.rationales||[])for(const id of r.factIds||[]){
        const s=firstRevealed.get(String(id).toLowerCase());
        if(s!==undefined&&s<n)earlier.add(s);
      }
      if(earlier.size>=2){crossStage=true;break;}
    }
    if(crossStage)break;
  }
  if(!crossStage)miss('the case shows no cross-stage integration (no stage-3-or-later question cites revealed data from two different earlier stages)');
  // Near-miss density: wrong options that are actions a competent nurse would legitimately
  // take at some other moment, rather than obviously-wrong filler.
  let nearMiss=false;
  for(const st of stages)for(const q of st.questions||[]){
    const qt=String(q.type||'');
    if(mcqEnabled?qt!=='MCQ':!['SATA','Prioritization','Education','Bowtie','Cloze','Trend'].includes(qt))continue;
    const keys=new Set((q.correctAnswers||[]).map(String));
    const distractors=(q.options||[]).filter(o=>o&&!keys.has(String(o.label)));
    if(!distractors.length)continue;
    const byOption=new Map((q.rationales||[]).map(r=>[String(r.option),r]));
    let strong=0;
    for(const o of distractors){
      const r=byOption.get(String(o.label));
      const hit=(r&&r.factIds||[]).some(id=>{
        const e=factIndex.get(String(id).toLowerCase());
        return e&&e.fact&&(Number(e.fact.tier)<=2||!!e.fact.safetyCritical);
      });
      if(hit)strong++;
    }
    if(strong>distractors.length/2){nearMiss=true;break;}
  }
  if(!nearMiss)miss(mcqEnabled?'no MCQ builds most of its distractors from Tier 1-2 or safety-critical facts (near-miss density)':'no question builds most of its distractors from Tier 1-2 or safety-critical facts (near-miss density)');
  return issues;
}
// Enums exactly as caseBuildPrompt defines them. Downstream logic string-matches these
// (neutral-framing gates the no-factIds allowance; availability drives stage timing), so
// an off-vocabulary value silently changes behavior — error tier when present-but-invalid.
// v15.17: reject malformed containers before any consumer traverses model JSON; keep the raw object for inspection.
function caseShapeIssues(cs){
  const issues=[],bad=msg=>issues.push({sev:'error',msg:'Invalid case shape: '+msg});
  const obj=(v,p)=>{if(!v||typeof v!=='object'||Array.isArray(v)){bad(p+' must be an object');return false;}return true;};
  const arr=(v,p,optional=true)=>{if(v===undefined&&optional)return[];if(!Array.isArray(v)){bad(p+' must be an array');return [];}return v;};
  const str=(v,p)=>{if(v!==undefined&&typeof v!=='string')bad(p+' must be text');};
  const ids=(v,p)=>{for(const x of arr(v,p))if(typeof x!=='string')bad(p+' entries must be text');};
  if(!obj(cs,'case'))return issues;
  for(const k of ['title','condition','difficulty'])str(cs[k],k);
  if(cs.patient!==undefined&&obj(cs.patient,'patient')){str(cs.patient.background,'patient.background');str(cs.patient.sex,'patient.sex');if(cs.patient.age!==undefined&&!['string','number'].includes(typeof cs.patient.age))bad('patient.age must be a number or text');}
  const stages=arr(cs.stages,'stages',false);
  stages.forEach((s,i)=>{const p='stages['+i+']';if(!obj(s,p))return;
    if(s.stageNumber!==undefined&&!['string','number'].includes(typeof s.stageNumber))bad(p+'.stageNumber must be a number or text');
    for(const k of ['title','narrative'])str(s[k],p+'.'+k);
    arr(s.data,p+'.data').forEach((d,j)=>{const dp=p+'.data['+j+']';if(!obj(d,dp))return;for(const k of ['label','value','supportType','availability'])str(d[k],dp+'.'+k);ids(d.factIds,dp+'.factIds');});
    arr(s.questions,p+'.questions').forEach((q,j)=>{const qp=p+'.questions['+j+']';if(!obj(q,qp))return;for(const k of ['id','type','stem','cjmmSkill'])str(q[k],qp+'.'+k);
      ids(q.correctAnswers,qp+'.correctAnswers');
      arr(q.options,qp+'.options').forEach((o,k)=>{if(obj(o,qp+'.options['+k+']')){str(o.label,qp+'.option.label');str(o.text,qp+'.option.text');str(o.group,qp+'.option.group');}});
      // v21.7: validate optional NGN Matrix and Trend containers before any downstream validator or renderer traverses them.
      if(q.matrix!==undefined&&obj(q.matrix,qp+'.matrix')){
        str(q.matrix.mode,qp+'.matrix.mode');
        arr(q.matrix.columns,qp+'.matrix.columns',false).forEach((col,k)=>{if(obj(col,qp+'.matrix.columns['+k+']')){str(col.id,qp+'.matrix.column.id');str(col.label,qp+'.matrix.column.label');}});
        arr(q.matrix.rows,qp+'.matrix.rows',false).forEach((row,k)=>{if(obj(row,qp+'.matrix.rows['+k+']')){str(row.id,qp+'.matrix.row.id');str(row.text,qp+'.matrix.row.text');}});
      }
      if(q.trendTable!==undefined&&obj(q.trendTable,qp+'.trendTable')){
        ids(q.trendTable.timepoints,qp+'.trendTable.timepoints');
        arr(q.trendTable.rows,qp+'.trendTable.rows',false).forEach((tr,k)=>{const rp=qp+'.trendTable.rows['+k+']';if(obj(tr,rp)){str(tr.label,rp+'.label');str(tr.supportType,rp+'.supportType');ids(tr.values,rp+'.values');ids(tr.factIds,rp+'.factIds');}});
      }
      arr(q.rationales,qp+'.rationales').forEach((r,k)=>{if(obj(r,qp+'.rationales['+k+']')){for(const key of ['option','text','supportType'])str(r[key],qp+'.rationale.'+key);ids(r.factIds,qp+'.rationale.factIds');}});
    });
  });
  if(cs.debrief!==undefined&&obj(cs.debrief,'debrief')){str(cs.debrief.priorityProblem,'debrief.priorityProblem');str(cs.debrief.notes,'debrief.notes');ids(cs.debrief.factIds,'debrief.factIds');ids(cs.debrief.keyDecisions,'debrief.keyDecisions');}
  return issues;
}
// v15.17: shorter cases remain valid, with requested/actual counts and an honest explanation signal.
function caseCompletenessIssues(cs,contract){
  if(!contract||caseShapeIssues(cs).length)return [];
  const requestedStages=Number(contract.stages)||0,perStage=Number(contract.questionsPerStage)||0,actualStages=cs.stages.length,actual=cs.stages.reduce((n,s)=>n+(s.questions||[]).length,0),requested=requestedStages*perStage;
  const short=requestedStages&&actualStages<requestedStages||perStage&&cs.stages.some(s=>(s.questions||[]).length<perStage);
  if(!short)return [];
  const explained=!!String(cs.debrief?.notes||'').trim();
  return[{sev:'warn',msg:'Case completeness: '+actualStages+'/'+requestedStages+' requested stages and '+actual+'/'+requested+' requested questions. '+(explained?'A shortfall explanation is present in debrief.notes.':'No shortfall explanation was supplied in debrief.notes.')}];
}
const CASE_SUPPORT_TYPES=new Set(['direct','combined','inference','instantiated','neutral-framing']);
const CASE_AVAILABILITY=new Set(['background','revealed']);
const CASE_QUESTION_TYPES=['MCQ','SATA','Prioritization','Ordering','Calculation','Education','Bowtie','Matrix','Cloze','Trend'];
// v21.7: deterministic structural, terminology, and numeric-grounding checks for NGN Bowtie, Matrix, Cloze, and Trend items.
function caseValidateNgnQuestion(q,qn,factIndex,checkIds,questionIds,explanationValues,neutralValues,issues,_cache=null,_trendAuditCache=null){
  const opts=q.options||[],answers=(q.correctAnswers||[]).map(x=>String(x||'').trim());
  if(q.type==='Bowtie'){
    const groups={actions:[],condition:[],parameters:[]},byLabel=new Map();
    for(const o of opts){
      const g=String(o.group||'').trim();
      if(!Object.prototype.hasOwnProperty.call(groups,g))issues.push({sev:'error',msg:qn+': Bowtie option "'+(o.label||'?')+'" has invalid or missing group "'+g+'" (expected actions, condition, or parameters)'});
      else{groups[g].push(o);byLabel.set(String(o.label||'').trim(),g);}
    }
    if(groups.actions.length<4||groups.actions.length>5)issues.push({sev:'error',msg:qn+': Bowtie requires 4–5 "actions" options (got '+groups.actions.length+')'});
    if(groups.condition.length!==4)issues.push({sev:'error',msg:qn+': Bowtie requires exactly 4 "condition" options (got '+groups.condition.length+')'});
    if(groups.parameters.length<4||groups.parameters.length>5)issues.push({sev:'error',msg:qn+': Bowtie requires 4–5 "parameters" options (got '+groups.parameters.length+')'});
    let aCnt=0,cCnt=0,pCnt=0;
    for(const ca of answers){const g=byLabel.get(ca);if(g==='actions')aCnt++;else if(g==='condition')cCnt++;else if(g==='parameters')pCnt++;}
    if(answers.length!==5||aCnt!==2||cCnt!==1||pCnt!==2)
      issues.push({sev:'error',msg:qn+': Bowtie requires 2 actions, 1 condition, and 2 parameters in correctAnswers (got actions:'+aCnt+', condition:'+cCnt+', parameters:'+pCnt+')'});
    return;
  }
  if(q.type==='Matrix'){
    const mx=q.matrix;
    if(!mx||typeof mx!=='object'||Array.isArray(mx)){issues.push({sev:'error',msg:qn+': Matrix question is missing its "matrix" object'});return;}
    // v21.10 (Phase 6 L6): reject non-empty options array on Matrix questions (rows/columns carry choices).
    if(opts.length)issues.push({sev:'error',msg:qn+': Matrix questions must keep "options" empty (use "matrix.columns" and "matrix.rows")'});
    const mode=String(mx.mode||'').trim();
    if(mode!=='single'&&mode!=='multiple')issues.push({sev:'error',msg:qn+': Matrix mode must be "single" or "multiple" (got "'+mode+'")'});
    const cols=mx.columns||[],rows=mx.rows||[];
    if(cols.length<2||cols.length>4)issues.push({sev:'error',msg:qn+': Matrix requires 2–4 columns (got '+cols.length+')'});
    if(rows.length<3||rows.length>6)issues.push({sev:'error',msg:qn+': Matrix requires 3–6 rows (got '+rows.length+')'});
    const colById=new Map(),rowHits=new Map();
    for(const c of cols){
      const cid=String(c?.id||'').trim(),clbl=String(c?.label||'').trim();
      if(!cid||colById.has(cid))issues.push({sev:'error',msg:qn+': Matrix column IDs must be nonempty and unique'});
      else colById.set(cid,clbl);
      if(!clbl)issues.push({sev:'error',msg:qn+': Matrix column "'+(cid||'?')+'" label is empty'});
      neiaTerminologyScan(clbl,qn+' matrix column '+(cid||'?'),issues);
    }
    for(const r of rows){
      const rid=String(r?.id||'').trim(),rtxt=String(r?.text||'').trim();
      if(!rid||rowHits.has(rid))issues.push({sev:'error',msg:qn+': Matrix row IDs must be nonempty and unique'});
      else rowHits.set(rid,[]);
      if(!rtxt)issues.push({sev:'error',msg:qn+': Matrix row "'+(rid||'?')+'" text is empty'});
      neiaTerminologyScan(rtxt,qn+' matrix row '+(rid||'?'),issues);
    }
    for(const ca of answers){
      const m=ca.match(/^([^:]+):([^:]+)$/);
      if(!m||!rowHits.has(m[1])||!colById.has(m[2]))issues.push({sev:'error',msg:qn+': Matrix correct answer "'+ca+'" is not a valid "<rowId>:<colId>" cell'});
      else rowHits.get(m[1]).push(m[2]);
    }
    for(const [rid,cids] of rowHits){
      if(mode==='single'&&cids.length!==1)issues.push({sev:'error',msg:qn+': Matrix single-choice row '+rid+' must select exactly 1 column (got '+cids.length+')'});
      if(mode==='multiple'&&cids.length<1)issues.push({sev:'error',msg:qn+': Matrix multiple-response row '+rid+' must select at least 1 column'});
    }
    if(mode==='multiple'&&rows.length&&cols.length&&answers.length>=rows.length*cols.length)
      issues.push({sev:'error',msg:qn+': Matrix multiple-response marks every cell in the grid correct'});
    const ratLabels=new Set((q.rationales||[]).map(r=>String(r.option||'').trim()));
    for(const rid of rowHits.keys())if(!ratLabels.has(rid))issues.push({sev:'error',msg:qn+': Matrix row '+rid+' has no rationale'});
    for(const r of q.rationales||[]){const ro=String(r.option||'').trim();if(rowHits.size&&!rowHits.has(ro))issues.push({sev:'error',msg:qn+': Matrix rationale label "'+ro+'" is not among matrix row IDs'});}
    // Warn-tier numeric check on Matrix rows keyed to affirmative columns (Contraindicated/Nonessential/Ineffective trap rows stay exempt).
    const NEG_COL=/\b(?:contraindicat\w*|nonessential|unnecessary|unrelated|ineffective|inappropriate|wrong|avoid\w*|harmful|not\s+indicated)\b/i;
    for(const row of rows){
      const rid=String(row?.id||'').trim(),cids=rowHits.get(rid)||[];
      if(!cids.length||!cids.some(cid=>!NEG_COL.test(colById.get(cid)||'')))continue;
      const r=(q.rationales||[]).find(x=>String(x.option||'').trim()===rid),ids=r&&(r.factIds||[]).length?r.factIds:(questionIds.length?questionIds:['']),found=[];
      caseAuditTextValues(row.text,ids,factIndex,qn+' Matrix row '+rid,found,r&&r.supportType==='instantiated'?'instantiated':'direct',explanationValues,neutralValues,_cache);
      for(const i of found)issues.push({sev:'warn',msg:i.msg+' (this Matrix row is keyed to an affirmative column; check it against the source)'});
    }
    return;
  }
  if(q.type==='Cloze'){
    const rawBlanks=[...String(q.stem||'').matchAll(/\{\{(D\d+)\}\}/g)].map(m=>m[1]);
    const validBlanks=rawBlanks.length>=2&&rawBlanks.length<=4&&new Set(rawBlanks).size===rawBlanks.length&&rawBlanks.every((b,idx)=>b==='D'+(idx+1));
    if(!validBlanks)issues.push({sev:'error',msg:qn+': Cloze stem must contain 2–4 unique contiguous placeholders {{D1}}..{{D4}} in order'});
    const blankSet=new Set(rawBlanks);
    for(const o of opts){
      const g=String(o.group||'').trim();
      if(!blankSet.has(g))issues.push({sev:'error',msg:qn+': Cloze option "'+(o.label||'?')+'" has invalid or missing group "'+g+'"'});
    }
    for(const bid of new Set(rawBlanks)){
      const bOpts=opts.filter(o=>String(o.group||'').trim()===bid);
      if(bOpts.length<3||bOpts.length>5)issues.push({sev:'error',msg:qn+': Cloze blank '+bid+' requires 3–5 options (got '+bOpts.length+')'});
      const bLabels=new Set(bOpts.map(o=>String(o.label||'').trim()));
      const bKeys=answers.filter(ca=>bLabels.has(ca));
      if(bKeys.length!==1)issues.push({sev:'error',msg:qn+': Cloze blank '+bid+' requires exactly 1 correct answer (got '+bKeys.length+')'});
    }
    if(validBlanks&&answers.length!==rawBlanks.length)
      issues.push({sev:'error',msg:qn+': Cloze correctAnswers count ('+answers.length+') must match blank count ('+rawBlanks.length+')'});
    return;
  }
  if(q.type==='Trend'){
    const tt=q.trendTable;
    if(!tt||typeof tt!=='object'||Array.isArray(tt))issues.push({sev:'error',msg:qn+': Trend question is missing its "trendTable" object'});
    else{
      const tps=tt.timepoints||[],tRows=tt.rows||[];
      if(tps.length<3||tps.length>5||tps.some(tp=>!String(tp||'').trim())||new Set(tps.map(tp=>String(tp||'').trim().toLowerCase())).size!==tps.length)
        issues.push({sev:'error',msg:qn+': Trend trendTable requires 3–5 nonempty unique timepoints (got '+tps.length+')'});
      for(const tp of tps)neiaTerminologyScan(tp,qn+' trendTable timepoint',issues);
      if(tRows.length<2||tRows.length>5)issues.push({sev:'error',msg:qn+': Trend trendTable requires 2–5 parameter rows (got '+tRows.length+')'});
      tRows.forEach((tr,ri)=>{
        const rWhere=qn+' trendTable "'+(tr.label||('row '+(ri+1)))+'"',vals=tr.values||[];
        if(!String(tr.label||'').trim())issues.push({sev:'error',msg:rWhere+': parameter label is empty'});
        if(tps.length&&vals.length!==tps.length)issues.push({sev:'error',msg:rWhere+': values count ('+vals.length+') does not match timepoints count ('+tps.length+')'});
        if(vals.some(v=>!String(v||'').trim()))issues.push({sev:'error',msg:rWhere+': contains an empty timepoint value'});
        if(!tr.supportType)issues.push({sev:'warn',msg:rWhere+' is missing supportType (treated as non-neutral)'});
        else if(!CASE_SUPPORT_TYPES.has(tr.supportType)||tr.supportType==='neutral-framing')issues.push({sev:'error',msg:rWhere+': invalid supportType "'+tr.supportType+'" (trend parameters must cite grounded facts)'});
        if(!(tr.factIds||[]).length)issues.push({sev:'error',msg:rWhere+': lacks fact IDs'});
        checkIds(tr.factIds,qn+' trendTable');
        neiaTerminologyScan(tr.label,rWhere,issues);
        vals.forEach((val,vi)=>{
          const at=tps[vi]||('T'+(vi+1));
          const cached=_trendAuditCache&&_trendAuditCache.get(tr)?.[vi];
          if(cached)issues.push(...cached);
          else caseAuditDatumValues({label:tr.label,value:val,supportType:tr.supportType,factIds:tr.factIds},factIndex,qn+' trendTable @ '+at,issues,neutralValues,_cache);
          neiaTerminologyScan(val,rWhere+' @ '+at,issues);
        });
      });
    }
    const isSata=/select all that apply/i.test(String(q.stem||'')),_cc=answers.length,_oc=opts.length;
    if(isSata){
      if(_cc<2)issues.push({sev:'error',msg:qn+': Trend SATA needs at least 2 correct answers (got '+_cc+')'});
      else if(_oc&&_cc>=_oc)issues.push({sev:'error',msg:qn+': Trend SATA marks every option correct ('+_cc+'/'+_oc+')'});
      else if(_cc>4)issues.push({sev:'error',msg:qn+': Trend SATA with '+_cc+' correct answers breaks the 2–4 contract'});
      if(_oc<5||_oc>6)issues.push({sev:'warn',msg:qn+': Trend SATA has '+_oc+' options; 5–6 expected'});
    }else{
      if(_cc!==1)issues.push({sev:'error',msg:qn+': Trend single-best-answer must have exactly 1 correct answer (got '+_cc+')'});
      if(_oc<3)issues.push({sev:'error',msg:qn+': Trend requires at least 3 options (got '+_oc+')'});
    }
  }
}
function validateCaseStudy(caseStudy,factIndex,allowedFactIds,expectedCondition,allowedConditionNames){
  const shape=caseShapeIssues(caseStudy);if(shape.length)return shape;
  const issues=[];if(!caseStudy.stages.length)issues.push({sev:'error',msg:'Case has no stages'});
  const inPacket=allowedFactIds instanceof Set;
  const checkIds=(ids,where)=>{
    for(const raw of ids||[]){
      const id=String(raw||'').toLowerCase();
      if(!factIndex.has(id))issues.push({sev:'error',msg:`${where}: unknown fact ID ${raw}`});
      else if(inPacket&&!allowedFactIds.has(id))issues.push({sev:'error',msg:`${where}: ${raw} exists in the Knowledge Base but was not supplied to this run`});
    }
  };
  // v15.2: schema-echo + sequence checks. The prompt injects the exact condition string
  // and demands stages numbered from 1, so deviation is a broken output contract, not style.
  const _cnorm=x=>String(x||'').toLowerCase().replace(/\s+/g,' ').trim();
  if(expectedCondition&&!caseStudy.condition){
    // v15.3: warn, not error — a missing echo blinds this check, but wrong-condition
    // CONTENT is still hard-errored structurally by packet-scoped fact IDs.
    issues.push({sev:'warn',msg:`Case response is missing the "condition" field the prompt requires`});
  }else if(expectedCondition&&caseStudy.condition){
    const _a=_cnorm(caseStudy.condition),_b=_cnorm(expectedCondition);
    // v19.2: multi-entry / concept-mix scopes supply `allowedConditionNames` so echoing either the composite scope label
    // or a constituent concept/condition name passes without weakening packet-scoped `allowedFactIds` enforcement.
    const _multiOk=!!_a&&Array.isArray(allowedConditionNames)&&allowedConditionNames.length>0&&allowedConditionNames.map(_cnorm).filter(Boolean).some(n=>_a===n||(n.length>=3&&_a.includes(n))||(_a.length>=4&&n.includes(_a)));
    if(_a!==_b&&!_a.includes(_b)&&!_b.includes(_a)&&!_multiOk)
      issues.push({sev:'error',msg:`Returned condition "${caseStudy.condition}" does not match the selected condition "${expectedCondition}"`});
  }
  (caseStudy.stages||[]).forEach((st,ix)=>{
    if(Number(st.stageNumber)!==ix+1)
      issues.push({sev:'error',msg:`Stages out of sequence: expected stage ${ix+1}, got ${st.stageNumber??'?'}`});
  });
  // Uncited clinical prose — the field most likely to carry a confident, unsupported claim.
  scanUncitedProse((caseStudy.patient||{}).background,'patient.background',issues);
  scanUncitedProse(caseStudy.title,'title',issues);
  // v15.6: terminology lint on model-authored prose only (see neiaTerminologyScan scope note).
  neiaTerminologyScan((caseStudy.patient||{}).background,'patient.background',issues);
  neiaTerminologyScan(caseStudy.title,'title',issues);
  // v15.8: values the case presents as VALIDATED data, gathered across every stage before
  // the main loop so a rationale is not penalised for referencing a finding presented later.
  // A datum that fails its own audit contributes nothing — otherwise an invented datum would
  // launder invented rationale values, which is exactly what the entailment check exists to
  // stop. Stage ordering is still enforced separately by validateStageTiming.
  // v21.10 (Phase 4 M14): per-call tokenization/threshold cache and reuse of pre-pass datum & Trend cell audits so no datum, Trend cell, or cited KB fact is re-audited/re-tokenized redundantly.
  const auditCache={tok:new Map(),th:new Map()},datumAuditCache=new WeakMap(),trendAuditCache=new WeakMap();
  const getToks=s=>{let v=auditCache.tok.get(s);if(!v){v=caseNumericTokens(s);auditCache.tok.set(s,v);}return v;};
  const presentedValues=new Set(),neutralValues=caseNeutralCalculationValues(caseStudy,factIndex,allowedFactIds);
  for(const stage of caseStudy.stages||[]){
    const sn='Stage '+(stage.stageNumber||'?');
    for(const d of stage.data||[]){
      const probe=[];
      caseAuditDatumValues(d,factIndex,sn,probe,neutralValues,auditCache);
      datumAuditCache.set(d,probe);
      const ids=d.factIds||[],validIds=ids.length&&ids.every(id=>factIndex.has(String(id).toLowerCase())&&(!inPacket||allowedFactIds.has(String(id).toLowerCase())));
      // v15.17: an omitted supportType still uses the established non-neutral numeric audit; its warning cannot invalidate otherwise proven data.
      if(probe.some(x=>x.sev==='error')||(d.supportType&&!CASE_SUPPORT_TYPES.has(d.supportType))||(!validIds&&d.supportType!=='neutral-framing'))continue;
      for(const v of getToks((d.label||'')+' '+(d.value||'')).tokens)presentedValues.add(v.key);
    }
    // v21.7 + v21.10 (Phase 3): only Trend questions may contribute grounded trendTable rows to presentedValues (blocking unvalidated trendTable smuggling on non-Trend questions).
    for(const q of stage.questions||[])if(q.type==='Trend'){
      const qn=`${sn} ${q.id||'question'}`,tps=(q.trendTable&&q.trendTable.timepoints)||[];
      for(const tr of (q.trendTable&&q.trendTable.rows)||[]){
        const ids=tr.factIds||[],vals=tr.values||[],validIds=ids.length&&ids.every(id=>factIndex.has(String(id).toLowerCase())&&(!inPacket||allowedFactIds.has(String(id).toLowerCase())));
        if(!validIds||!vals.length||(tr.supportType&&(!CASE_SUPPORT_TYPES.has(tr.supportType)||tr.supportType==='neutral-framing')))continue;
        const cellProbes=vals.map((val,vi)=>{const cp=[],at=tps[vi]||('T'+(vi+1));caseAuditDatumValues({label:tr.label,value:val,supportType:tr.supportType,factIds:ids},factIndex,qn+' trendTable @ '+at,cp,neutralValues,auditCache);return cp;});
        trendAuditCache.set(tr,cellProbes);
        if(cellProbes.some(cp=>cp.some(x=>x.sev==='error')))continue;
        for(const val of vals)for(const v of getToks((tr.label||'')+' '+(val||'')).tokens)presentedValues.add(v.key);
      }
    }
  }
  const seenQIds=new Set(),seenStageNums=new Set();
  for(const stage of caseStudy.stages||[]){
    const sn='Stage '+(stage.stageNumber||'?');
    if(seenStageNums.has(stage.stageNumber))issues.push({sev:'error',msg:`Duplicate stage number ${stage.stageNumber}`});
    seenStageNums.add(stage.stageNumber);
    // v17.1 + v21.10 (Phase 6 L6): scan stage.title for both uncited clinical prose and NEIA terminology.
    scanUncitedProse(stage.title,`${sn} title`,issues);
    neiaTerminologyScan(stage.title,`${sn} title`,issues);
    scanUncitedProse(stage.narrative,`${sn} narrative`,issues);
    neiaTerminologyScan(stage.narrative,`${sn} narrative`,issues);
    for(const d of stage.data||[]){
      // v15.3: missing fields warn rather than error — absent availability defaults to
      // 'revealed' (the STRICTER timing direction) and absent supportType with no factIds
      // already trips the existing warn, so this is contract drift with safe handling.
      if(!d.supportType)
        issues.push({sev:'warn',msg:`${sn} datum "${d.label||''}" is missing supportType (the prompt requires it; treated as non-neutral)`});
      else if(!CASE_SUPPORT_TYPES.has(d.supportType))
        issues.push({sev:'error',msg:`${sn} datum "${d.label||''}": invalid supportType "${d.supportType}"`});
      if(!d.availability)
        issues.push({sev:'warn',msg:`${sn} datum "${d.label||''}" is missing availability (defaults to "revealed", the stricter timing direction)`});
      else if(!CASE_AVAILABILITY.has(d.availability))
        issues.push({sev:'error',msg:`${sn} datum "${d.label||''}": invalid availability "${d.availability}" — stage-timing checks depend on this vocabulary`});
      if((d.supportType||'')!=='neutral-framing'&&!(d.factIds||[]).length)
        issues.push({sev:'warn',msg:`${sn} datum "${d.label||''}" has no fact ID`});
      checkIds(d.factIds,`${sn} data`);
      if(datumAuditCache.has(d))issues.push(...datumAuditCache.get(d));
      else caseAuditDatumValues(d,factIndex,sn,issues,neutralValues,auditCache);
      neiaTerminologyScan((d.label||'')+' '+(d.value||''),`${sn} datum "${d.label||''}"`,issues);
    }
    for(const q of stage.questions||[]){
      const qn=`${sn} ${q.id||'question'}`;
      // Registry provenance keys on question id, so a duplicate silently merges two questions.
      const qid=String(q.id||'').trim();
      if(!qid)issues.push({sev:'error',msg:`${sn}: a question has no id`});
      else if(seenQIds.has(qid))issues.push({sev:'error',msg:`Duplicate question ID: ${qid}`});
      if(qid)seenQIds.add(qid);
      if(!(q.correctAnswers||[]).length)issues.push({sev:'error',msg:`${qn}: no correct answer`});
      // v16.9: a blank entry passed the length check, skipped the Calculation-exempt option-label
      // match, and printed "Answer: —" in the worksheet key as though the item were complete.
      else if(q.correctAnswers.some(ca=>!String(ca??'').trim()))issues.push({sev:'error',msg:`${qn}: a correct answer is blank`});
      // v15.17 + v21.10 (Phase 3): trim correctAnswers/option/rationale labels consistently with NGN checks, reject unexpected trendTable on non-Trend items, and enforce >=2 options on MCQ/Prioritization/Education/Ordering.
      if(!String(q.stem||'').trim())issues.push({sev:'error',msg:qn+': question stem is empty'});
      const labels=(q.options||[]).map(o=>String(o.label||'').trim()),answers=(q.correctAnswers||[]).map(ca=>String(ca??'').trim());
      if(!CASE_QUESTION_TYPES.includes(q.type))issues.push({sev:'error',msg:qn+': unsupported question type'});
      else if(caseStudy._allowedTypes instanceof Set&&caseStudy._allowedTypes.size>0&&!caseStudy._allowedTypes.has(q.type))issues.push({sev:'error',msg:qn+': question type "'+q.type+'" was unchecked for this run'});
      if(q.type!=='Trend'&&q.trendTable!==undefined)issues.push({sev:'error',msg:qn+': only Trend questions may carry a trendTable'});
      if(q.type!=='Calculation'&&q.type!=='Matrix'&&!labels.length)issues.push({sev:'error',msg:qn+': question has no usable options'});
      else if(['MCQ','Prioritization','Education','Ordering'].includes(q.type)&&labels.length<2)issues.push({sev:'error',msg:qn+': '+q.type+' requires at least 2 options (got '+labels.length+')'});
      if(labels.some(l=>!l)||new Set(labels).size!==labels.length)issues.push({sev:'error',msg:qn+': option labels must be nonempty and unique'});
      if((q.options||[]).some(o=>!String(o.text||'').trim()))issues.push({sev:'error',msg:qn+': option text is empty'});
      if(new Set(answers).size!==answers.length)issues.push({sev:'error',msg:qn+': correct answers contain duplicates'});
      if(['Prioritization','Education','Calculation'].includes(q.type)&&answers.length!==1)issues.push({sev:'error',msg:qn+': this question type requires one correct answer'});
      if(!(q.rationales||[]).length)issues.push({sev:'error',msg:qn+': question has no rationales'});
      const rationaleLabels=(q.rationales||[]).map(r=>String(r.option??'').trim());
      if(new Set(rationaleLabels).size!==rationaleLabels.length)issues.push({sev:'error',msg:qn+': duplicate rationale labels'});
      for(const r of q.rationales||[]){const ro=String(r.option??'').trim();if(!String(r.text||'').trim())issues.push({sev:'error',msg:qn+': rationale text is empty'});if(q.type!=='Matrix'&&labels.length&&!labels.includes(ro))issues.push({sev:'error',msg:qn+': rationale label is not among the options'});}
      // v17.1: stems use only supplied rationale facts and independently validated case data.
      // A nonempty sentinel avoids changing the helper's legacy missing-citation behavior.
      const questionIds=[...new Set((q.rationales||[]).flatMap(r=>r.factIds||[]))].filter(id=>factIndex.has(String(id).toLowerCase())&&(!inPacket||allowedFactIds.has(String(id).toLowerCase())));
      const stemForAudit=q.type==='Cloze'?String(q.stem||'').replace(/\{\{D\d+\}\}/g,'___'):q.stem;
      caseAuditTextValues(stemForAudit,questionIds.length?questionIds:[''],factIndex,qn+' stem',issues,'direct',presentedValues,neutralValues,auditCache);
      const derived=q.type==='Calculation'?caseCalculationEvidence(q,factIndex,questionIds,presentedValues):new Set();
      const explanationValues=derived.size?new Set([...presentedValues,...derived]):presentedValues;
      if(q.type==='Calculation'&&derived.size){
        const rawAns=String((q.correctAnswers||[])[0]||'');
        // v19.0: when a Calculation item supplies lettered options and keys the option label ("B"), resolve the option's text before checking the computed value.
        const optMatch=(q.options||[]).find(o=>String(o.label||'').trim()===rawAns.trim());
        const answer=optMatch&&!getToks(rawAns).tokens.length&&!/\d/.test(rawAns)?String(optMatch.text||''):rawAns;
        caseAuditTextValues(answer,questionIds.length?questionIds:[''],factIndex,qn+' answer',issues,'calculation',explanationValues,neutralValues,auditCache);
        const answerTokens=getToks(answer);
        const answerMatches=/^[+−-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(answer)?[...derived].some(key=>key.match(/^[+-]?[\d.]+/)[0]===caseDecimal(answer)):answerTokens.tokens.length===1&&!answerTokens.unsupported.length&&derived.has(answerTokens.tokens[0].key);
        if(!answerMatches)
          issues.push({sev:'error',msg:qn+': numeric answer disagrees with the verified calculation result'});
      }else if(q.type==='Calculation'){
        // v17.4: with no supported equation in the rationale the answer was not checked at all, and the review
        // carried no trace of that. The bounded verifier stays bounded (DECISIONS.md); the gap is disclosed as a
        // warning that reaches every export, never promoted to an error.
        issues.push({sev:'warn',msg:qn+': calculation answer was not independently verified: no supported equation was found in the rationale. Check the working against the cited source.'});
      }
      neiaTerminologyScan(stemForAudit,`${qn} stem`,issues);
      for(const o of q.options||[])neiaTerminologyScan(o.text,`${qn} option ${o.label||'?'}`,issues);
      // v17.15 (review H7): stems and rationales were compared with their cited facts, but option text never was, so a
      // dose or rate written only into the KEYED answer passed with no finding. Keyed options are now checked against
      // their own rationale's citations; distractors stay exempt (their values are meant to be wrong). Findings are
      // warnings, not errors: a new error tier is an owner decision (DECISIONS.md, warn-tier validators).
      if(q.type!=='Calculation'&&q.type!=='Matrix'){const keyed=new Set(answers);for(const o of q.options||[]){
        const ol=String(o.label||'').trim();
        if(!keyed.has(ol))continue;
        const r=(q.rationales||[]).find(x=>String(x.option??'').trim()===ol),ids=r&&(r.factIds||[]).length?r.factIds:(questionIds.length?questionIds:['']),found=[];
        caseAuditTextValues(o.text,ids,factIndex,qn+' keyed option '+(ol||'?'),found,r&&r.supportType==='instantiated'?'instantiated':'direct',explanationValues,neutralValues,auditCache);
        for(const i of found)issues.push({sev:'warn',msg:i.msg+' (this is the answer shown as correct; check it against the source)'});
      }}
      itemHeuristics(q,issues,qn); // v15.6: MCQ-only telemetry, self-guarded on q.type
      // v15.3: per-type structural contracts. The SATA range is not a convention — the
      // prompt's typeList states it verbatim: "5-6 options, 2-4 correct". v15.2 shipped
      // >4 as a warn on the mistaken belief the prompt named no range; ChatGPT's review
      // cited the line and was right, so >4 is an error like the rest of the contract.
      const _cc=answers.length,_oc=(q.options||[]).length;
      if(q.type==='MCQ'&&_cc!==1)issues.push({sev:'error',msg:`${qn}: MCQ must have exactly one correct answer (got ${_cc})`});
      if(q.type==='SATA'){
        if(_cc<2)issues.push({sev:'error',msg:`${qn}: SATA needs at least 2 correct answers (got ${_cc}) — a one-answer SATA is a mislabeled MCQ`});
        else if(_oc&&_cc>=_oc)issues.push({sev:'error',msg:`${qn}: SATA marks every option correct (${_cc}/${_oc})`});
        else if(_cc>4)issues.push({sev:'error',msg:`${qn}: SATA with ${_cc} correct answers breaks the prompt's 2–4 contract`});
      }
      if(['Bowtie','Matrix','Cloze','Trend'].includes(q.type))caseValidateNgnQuestion(q,qn,factIndex,checkIds,questionIds,explanationValues,neutralValues,issues,auditCache,trendAuditCache);
      const optLabels=new Set(labels);
      // v15.8: Calculation is exempt alongside Ordering. A calculation answer is the computed
      // VALUE ("7000"), not an option label, so a real Parkland item whose options carried a
      // single "Answer" placeholder was errored for a correct answer.
      for(const ca of answers)if(optLabels.size&&!optLabels.has(ca)&&q.type!=='Ordering'&&q.type!=='Calculation'&&q.type!=='Matrix')
        issues.push({sev:'error',msg:`${qn}: correct answer ${ca} is not among the options`});
      // v15.2: Ordering answers are deterministic — the prompt defines correctAnswers as
      // "the step labels in correct sequence", i.e. a permutation of the option labels.
      if(q.type==='Ordering'&&optLabels.size){
        const _seq=answers;
        if(_seq.length!==optLabels.size||new Set(_seq).size!==_seq.length||_seq.some(l=>!optLabels.has(l)))
          issues.push({sev:'error',msg:`${qn}: Ordering correctAnswers must use every option label exactly once`});
      }
      // The prompt promises a rationale for EVERY option, correct and incorrect alike.
      const ratLabels=new Set(rationaleLabels);
      if(q.type!=='Matrix')for(const lbl of optLabels)if(!ratLabels.has(lbl))issues.push({sev:'error',msg:`${qn}: option ${lbl} has no rationale`});
      for(const r of q.rationales||[]){
        // v15.3: rationales get the same enum guard as data. A case-drifted value like
        // "Neutral-framing" fails the exact-match neutral check below, which turns a
        // legitimately neutral rationale into a spurious required-factIds error — the enum
        // check makes the real cause visible.
        if(r.supportType&&!CASE_SUPPORT_TYPES.has(r.supportType))
          issues.push({sev:'error',msg:`${qn}: rationale for ${r.option||'?'}: invalid supportType "${r.supportType}"`});
        if((r.supportType||'')!=='neutral-framing'&&!(r.factIds||[]).length)
          issues.push({sev:'error',msg:`${qn}: rationale for ${r.option||'?'} lacks fact IDs`});
        checkIds(r.factIds,qn+' rationale');
        // v15.3 + v21.10 (Phase 3): preserve r.supportType === 'instantiated' on Calculation rationales so threshold-instantiated clinical context still validates against thresholds.
        caseAuditTextValues(r.text,r.factIds,factIndex,`${qn} rationale ${r.option||'?'}`,issues,q.type==='Calculation'&&r.supportType!=='neutral-framing'&&r.supportType!=='instantiated'?'calculation':r.supportType,explanationValues,neutralValues,auditCache);
        neiaTerminologyScan(r.text,`${qn} rationale ${r.option||'?'}`,issues);
      }
    }
  }
  const db=caseStudy.debrief||{};
  scanUncitedProse(db.priorityProblem,'debrief.priorityProblem',issues);
  scanUncitedProse(db.notes,'debrief.notes',issues);
  for(const k of db.keyDecisions||[])scanUncitedProse(k,'debrief.keyDecisions',issues);
  neiaTerminologyScan(db.priorityProblem,'debrief.priorityProblem',issues);
  neiaTerminologyScan(db.notes,'debrief.notes',issues);
  for(const k of db.keyDecisions||[])neiaTerminologyScan(k,'debrief.keyDecisions',issues);
  checkIds(db.factIds,'debrief');
  issues.push(...caseDifficultySignals(caseStudy,factIndex)); // v15.6: warn-tier, whole-case
  return issues;
}
// Stage-timing: a rationale may not depend on patient data that has not been revealed yet.
// Two availability classes, per chat's note: 'revealed' data is progressively disclosed and
// only counts from the stage it appears in onward; 'background' data is instructor knowledge
// (general pathophysiology) and is available from the start, so it is never a timing error.
// A fact cited but never presented anywhere is reported separately — it is a grounding gap,
// not an ordering gap, and conflating the two produced misleading warnings.
function validateStageTiming(caseStudy){
  if(caseShapeIssues(caseStudy).length)return [];
  const stages=caseStudy.stages||[];
  const available=new Set(),presented=new Set(),issues=[];
  // Pre-pass: background facts are available everywhere, regardless of the stage declaring them.
  for(const stage of stages){
    for(const d of stage.data||[]){
      const bg=(d.availability||'revealed')==='background';
      for(const id of d.factIds||[]){
        const lid=String(id).toLowerCase();
        presented.add(lid);
        if(bg)available.add(lid);
      }
    }
    // v21.10 (Phase 3): only Trend questions may contribute trendTable rows to presented facts.
    for(const q of stage.questions||[])if(q.type==='Trend')for(const tr of (q.trendTable&&q.trendTable.rows)||[])for(const id of tr.factIds||[])presented.add(String(id).toLowerCase());
  }
  for(const stage of stages){
    for(const d of stage.data||[])
      if((d.availability||'revealed')!=='background')
        for(const id of d.factIds||[])available.add(String(id).toLowerCase());
    for(const q of stage.questions||[]){
      // v21.10 (Phase 3): add a Trend question's trendTable factIds immediately before auditing that question so an earlier question in the same stage (s2q1) cannot cite facts only revealed later in s2q2's trendTable.
      if(q.type==='Trend')for(const tr of (q.trendTable&&q.trendTable.rows)||[])for(const id of tr.factIds||[])available.add(String(id).toLowerCase());
      // v15.8: one finding per question+fact, not one per citation. A question whose
      // options all cite the same unrevealed fact produced an identical warning for every
      // rationale — a real run reported fact-82 five times inside one question and 22
      // timing warnings for what were only 8 distinct facts. Volume that repetitive reads
      // as noise and buries the findings that differ.
      const seen=new Set();
      for(const r of q.rationales||[])
        for(const id of r.factIds||[]){
          const lid=String(id).toLowerCase();
          if(available.has(lid)||seen.has(lid))continue;
          seen.add(lid);
          issues.push(presented.has(lid)
            ?{sev:'warn',msg:`Stage ${stage.stageNumber} ${q.id||'question'} cites ${id} before it is revealed`}
            :{sev:'warn',msg:`Stage ${stage.stageNumber} ${q.id||'question'} cites ${id}, which is never presented as case data`});
        }
    }
  }
  return issues;
}
// Every distinct fact id referenced anywhere in the case (for the registry + coverage).
function caseAllFactIds(caseStudy){
  if(caseShapeIssues(caseStudy).length)return [];
  const s=new Set();
  const add=ids=>{for(const id of ids||[])s.add(String(id).toLowerCase());};
  for(const stage of caseStudy.stages||[]){
    for(const d of stage.data||[])add(d.factIds);
    for(const q of stage.questions||[]){
      // v21.10 (Phase 3): gate trendTable factIds on q.type==='Trend' consistently with validateCaseStudy.
      if(q.type==='Trend')for(const tr of (q.trendTable&&q.trendTable.rows)||[])add(tr.factIds);
      for(const r of q.rationales||[])add(r.factIds);
    }
  }
  add((caseStudy.debrief||{}).factIds);
  return[...s];
}
// Render the validated case to printable markdown (questions then a separate answer key).
// `worksheetFactIds:false` strips [fact-n] tags from the STUDENT-FACING half only. On screen a
// fact tag is a clickable audit affordance; on paper it is noise a student cannot act on. The
// answer key always keeps them, since that is the half being spot-checked against the source.
// v22.5 (#5): resolve cited [fact-*] IDs to their KB condition/topic categories and P-LATE clinical buckets, and
// replace noisy "(+293 more)" multi-scope condition strings with the actual conditions cited in the case.
function caseResolveUsedFactCategories(cs,factIndex){
  if(!cs||!factIndex||typeof factIndex.get!=='function')return{totalFacts:0,categories:[],citedConditionNames:[],displayCondition:String((cs&&cs.condition)||'—')};
  const ids=caseAllFactIds(cs);
  const canonBucket=b=>typeof nclexProCanonBucket==='function'?nclexProCanonBucket(b,{fallback:'Other',preserveUnknown:true}):(b==='BriefPatho'?'Patho':(b==='Assess'||b==='Tests')?'Analyze':b==='Treatments'?'Treat':(b||'Other'));
  const bucketOrder=['Patho','Look','Analyze','Treat','Educate','Other'];
  const byCat=new Map(),condNames=[],entityNames=[];
  let totalFacts=0;
  for(const rawId of ids){
    const lo=String(rawId||'').toLowerCase();
    const rec=factIndex.get(lo);
    if(!rec||!rec.fact)continue;
    totalFacts++;
    const condObj=rec.condition&&typeof rec.condition==='object'?rec.condition:null;
    const rawName=condObj?String(condObj.name||'').trim():String(rec.condition||'General').trim();
    const kind=condObj&&condObj.entityKind?String(condObj.entityKind).trim():'';
    const catName=rawName||'General';
    const key=catName.toLowerCase();
    if(!byCat.has(key))byCat.set(key,{name:catName,concept:condObj&&condObj.concept?String(condObj.concept).trim():'',entityKind:kind,total:0,bucketMap:new Map()});
    const entry=byCat.get(key);
    entry.total++;
    const bk=canonBucket(rec.fact.latteBucket);
    if(!entry.bucketMap.has(bk))entry.bucketMap.set(bk,[]);
    const dispId=rec.fact.id||lo;
    if(!entry.bucketMap.get(bk).includes(dispId))entry.bucketMap.get(bk).push(dispId);
    if(kind){if(catName&&!entityNames.includes(catName))entityNames.push(catName);}
    else if(catName&&!condNames.includes(catName))condNames.push(catName);
  }
  const categories=[...byCat.values()].map(c=>({
    name:c.name,concept:c.concept,entityKind:c.entityKind,total:c.total,
    buckets:bucketOrder.filter(b=>c.bucketMap.has(b)).map(b=>({bucket:b,factIds:c.bucketMap.get(b)}))
  }));
  const citedConditionNames=condNames.length?condNames:entityNames;
  const rawCond=String(cs.condition||'—');
  const displayCondition=/\(\+\d+\s+more\)/.test(rawCond)&&citedConditionNames.length
    ?(citedConditionNames.length<=5?citedConditionNames.join(' + '):citedConditionNames.slice(0,5).join(' + ')+' (+'+(citedConditionNames.length-5)+' more)')
    :rawCond;
  return{totalFacts,categories,citedConditionNames,displayCondition};
}
function caseFormatUsedFactCategoriesMd(cs,factIndex,placement='auto'){
  const mode=String(placement||'off').toLowerCase();
  const resolved=caseResolveUsedFactCategories(cs,factIndex);
  if(mode==='off'||!resolved.categories.length)return{startBlock:'',endBlock:'',resolved};
  const escHtml=s=>String(s==null?'':s).replace(/<(?=[A-Za-z/!?])/g,'&lt;');
  const itemLines=resolved.categories.map(c=>{
    const sub=c.entityKind?' *['+escHtml(c.entityKind)+']*':(c.concept&&c.concept.toLowerCase()!==c.name.toLowerCase()?' *('+escHtml(c.concept)+')*':'');
    const bStr=c.buckets.map(b=>escHtml(b.bucket)+' ['+b.factIds.map(escHtml).join(', ')+']').join(' · ');
    return '- **'+escHtml(c.name)+'**'+sub+' ('+c.total+'): '+bStr;
  });
  const isCompact=resolved.categories.length<=6&&resolved.totalFacts<=28;
  if(mode==='start'||(mode==='auto'&&isCompact)){
    return{startBlock:'**Categories of Facts Used ('+resolved.totalFacts+' cited '+(resolved.totalFacts===1?'fact':'facts')+' across '+resolved.categories.length+' '+(resolved.categories.length===1?'category':'categories')+'):**\n'+itemLines.join('\n')+'\n\n',endBlock:'',resolved};
  }
  const topPreview=mode==='auto'?'**Topics Tested ('+resolved.categories.length+' categories, '+resolved.totalFacts+' cited facts):** '+resolved.categories.slice(0,5).map(c=>escHtml(c.name)+' ('+c.total+')').join(' · ')+(resolved.categories.length>5?' · +'+(resolved.categories.length-5)+' more':'')+' *(full category breakdown at end of Answer Key)*\n\n':'';
  return{startBlock:topPreview,endBlock:'\n\n---\n\n### Categories of Facts Used ('+resolved.totalFacts+' cited facts)\n\n'+itemLines.join('\n'),resolved};
}
function caseToMarkdown(cs,{worksheetFactIds=true,hardBreaks=true,factIndex=null,factCategoryPlacement='off'}={}){
  // v21.10 (Phase 2 & Phase 6 L6): escape HTML tag openers (< followed by letter, /, !, or ?) across untrusted case fields while preserving clinical "< 90 mmHg" / "<30 mL/hr" comparators, numeric 0 (neonate age), and our own structural pagebreak div.
  const L=[],escHtml=s=>String(s==null?'':s).replace(/<(?=[A-Za-z/!?])/g,'&lt;'),esc=s=>escHtml(s).replace(/\|/g,'\\|').replace(/\r?\n/g,' ').trim();
  const catInfo=factIndex?caseFormatUsedFactCategoriesMd(cs,factIndex,factCategoryPlacement):{startBlock:'',endBlock:'',resolved:{displayCondition:String((cs&&cs.condition)||'—')}};
  const fmtKey=q=>{
    // v21.10 (Phase 3): trim correctAnswers/groups/labels consistently with caseValidateNgnQuestion so padded tokens never vanish from Markdown keys or worksheets.
    const ans=(q.correctAnswers||[]).map(x=>String(x??'').trim());
    if(!ans.length)return '—';
    if(q.type==='Bowtie'){
      const byLbl=new Map((q.options||[]).map(o=>[String(o.label||'').trim(),String(o.group||'').trim()]));
      const a=ans.filter(x=>byLbl.get(x)==='actions'),c=ans.filter(x=>byLbl.get(x)==='condition'),pm=ans.filter(x=>byLbl.get(x)==='parameters');
      return (a.length||c.length||pm.length)?('Actions: '+(a.join(', ')||'—')+' · Condition: '+(c.join(', ')||'—')+' · Parameters: '+(pm.join(', ')||'—')):ans.join(', ');
    }
    if(q.type==='Matrix'&&q.matrix){
      const cols=new Map((q.matrix.columns||[]).map(c=>[String(c.id||'').trim(),String(c.label||'').trim()]));
      return ans.map(ca=>{const m=ca.match(/^([^:]+):([^:]+)$/);return m?m[1].trim()+' → '+(cols.get(m[2].trim())||m[2].trim())+' ('+ca+')':ca;}).join('; ');
    }
    if(q.type==='Cloze'){
      const byLbl=new Map((q.options||[]).map(o=>[String(o.label||'').trim(),o]));
      return ans.map(ca=>{const o=byLbl.get(ca),grp=o?String(o.group||'').trim():'';return o?(grp?grp+': ':'')+ca+' ('+o.text+')':ca;}).join(' · ');
    }
    return ans.join(', ');
  };
  L.push('# '+escHtml(cs.title||'Clinical Case Study'));
  const p=cs.patient||{};
  L.push('**Condition:** '+escHtml(factIndex?catInfo.resolved.displayCondition:(cs.condition||'—'))+'  |  **Difficulty:** '+escHtml(cs.difficulty||'—'));
  // v21.10 (Phase 6 L6): preserve neonate age 0 (p.age === 0) and use NCSBN "Client:" label.
  const hasAge=p.age!=null&&String(p.age).trim()!=='';
  if(hasAge||p.sex||p.background)L.push('**Client:** '+[hasAge&&escHtml(p.age)+' y/o',p.sex&&escHtml(p.sex),p.background&&escHtml(p.background)].filter(Boolean).join(', '));
  L.push('\n---\n');
  for(const stage of cs.stages||[]){
    L.push('## Stage '+stage.stageNumber+' — '+escHtml(stage.title||''));
    if(stage.narrative)L.push('\n'+escHtml(stage.narrative)+'\n');
    if((stage.data||[]).length){
      L.push('**Clinical data**\n');
      for(const d of stage.data)L.push('- '+(d.label?escHtml(d.label)+': ':'')+escHtml(d.value||'')+(d.supportType==='neutral-framing'&&/^(?:body\s+)?weight$/i.test(String(d.label||'').trim())?' (assumed for calculation; subject to validation)':'')+(worksheetFactIds&&d.factIds&&d.factIds.length?'  ['+d.factIds.map(escHtml).join(', ')+']':''));
      L.push('');
    }
    (stage.questions||[]).forEach((q,i)=>{
      // v18.0 (review L24): the stem and its lettered choices formed one Markdown paragraph, so the printed case ran
      // them together on one line. Two trailing spaces end each line with a hard break. The auditor's payload passes
      // hardBreaks:false, so the text the item auditor reads is unchanged.
      const opts=[...(q.options||[])],br=hardBreaks?'  ':'';
      const stemText=escHtml(q.type==='Cloze'?String(q.stem||'').replace(/\{\{(D\d+)\}\}/g,'[ ___ ($1) ___ ]'):(q.stem||''));
      if(q.type==='Bowtie'){
        L.push('**Q'+stage.stageNumber+'.'+(i+1)+' (Bowtie)** '+stemText);
        for(const [gk,glbl,mk] of [['actions','Actions to Take (select 2)','[ ]'],['condition','Potential Condition (select 1)','( )'],['parameters','Parameters to Monitor (select 2)','[ ]']]){
          L.push('   - **'+glbl+':**');
          for(const o of opts.filter(x=>String(x.group||'').trim()===gk))L.push('     - '+mk+' '+escHtml(String(o.label||'').trim())+'. '+escHtml(o.text||''));
        }
        L.push('');return;
      }
      if(q.type==='Matrix'&&q.matrix){
        const cols=q.matrix.columns||[],rows=q.matrix.rows||[],cell=q.matrix.mode==='multiple'?'[ ]':'( )';
        L.push('**Q'+stage.stageNumber+'.'+(i+1)+' (Matrix — '+(q.matrix.mode==='multiple'?'multiple response':'single choice per row')+')** '+stemText);
        L.push('');
        L.push('| Finding / Action | '+cols.map(c=>esc(c.label||c.id)).join(' | ')+' |');
        L.push('| --- | '+cols.map(()=>':---:').join(' | ')+' |');
        for(const r of rows)L.push('| '+esc((r.id?r.id+'. ':'')+(r.text||''))+' | '+cols.map(()=>cell).join(' | ')+' |');
        L.push('');return;
      }
      if(q.type==='Cloze'){
        L.push('**Q'+stage.stageNumber+'.'+(i+1)+' (Cloze)** '+stemText);
        const blanks=[...new Set([...String(q.stem||'').matchAll(/\{\{(D\d+)\}\}/g)].map(m=>m[1]))];
        for(const bid of (blanks.length?blanks:[...new Set(opts.map(o=>String(o.group||'').trim()).filter(Boolean))])){
          L.push('   - **Blank '+escHtml(bid)+' (select 1):**');
          for(const o of opts.filter(x=>String(x.group||'').trim()===bid))L.push('     - '+escHtml(String(o.label||'').trim())+'. '+escHtml(o.text||''));
        }
        L.push('');return;
      }
      if(q.type==='Trend'&&q.trendTable){
        const tps=q.trendTable.timepoints||[],tRows=q.trendTable.rows||[];
        L.push('**Q'+stage.stageNumber+'.'+(i+1)+' (Trend)** '+stemText);
        L.push('');
        L.push('| Parameter | '+tps.map(esc).join(' | ')+' |');
        L.push('| --- | '+tps.map(()=>'---').join(' | ')+' |');
        for(const tr of tRows){
          const cite=worksheetFactIds&&tr.factIds&&tr.factIds.length?' ['+tr.factIds.join(', ')+']':'';
          L.push('| '+esc((tr.label||'')+cite)+' | '+tps.map((_,ti)=>esc((tr.values||[])[ti]||'—')).join(' | ')+' |');
        }
        L.push('');
        opts.forEach((o,k)=>L.push('   '+escHtml(o.label||'')+'. '+escHtml(o.text||'')+(k<opts.length-1?br:'')));
        L.push('');return;
      }
      L.push('**Q'+stage.stageNumber+'.'+(i+1)+' ('+escHtml(q.type||'MCQ')+')** '+stemText+(opts.length?br:''));
      opts.forEach((o,k)=>L.push('   '+escHtml(o.label||'')+'. '+escHtml(o.text||'')+(k<opts.length-1?br:'')));
      L.push('');
    });
  }
  // Hard page break so a printed worksheet never shows its answer key on the same sheet.
  L.push('\n<div class="pagebreak"></div>\n\n## Answer Key\n');
  if(catInfo.startBlock)L.push(catInfo.startBlock.trimEnd()+'\n');
  for(const stage of cs.stages||[]){
    (stage.questions||[]).forEach((q,i)=>{
      L.push('**Q'+stage.stageNumber+'.'+(i+1)+'** — Answer: '+escHtml(fmtKey(q))+(q.cjmmSkill?'  ·  '+escHtml(q.cjmmSkill):''));
      for(const r of q.rationales||[])L.push('   - '+escHtml(r.option||'')+': '+escHtml(r.text||'')+(r.factIds&&r.factIds.length?'  ['+r.factIds.map(escHtml).join(', ')+']':''));
      L.push('');
    });
  }
  const db=cs.debrief||{};
  if(db.priorityProblem||((db.keyDecisions||[]).length)||db.notes){
    L.push('\n---\n\n## Debrief\n');
    if(db.priorityProblem)L.push('**Priority problem:** '+escHtml(db.priorityProblem));
    for(const k of db.keyDecisions||[])L.push('- '+escHtml(k));
    if(db.notes)L.push('\n*'+escHtml(db.notes)+'*');
  }
  if(catInfo.endBlock)L.push(catInfo.endBlock);
  return L.join('\n');
}

// A case that failed validation stays exportable — you may want to inspect or hand-correct it —
// but the exported artifact must say so on its face, or an unverified case is indistinguishable
// from a verified one once it leaves the app.
// v15.7 B2: which configuration produced this artifact.
// [LATTE-HEURISTIC]. TOOL_PROFILE_DEFAULTS lets model and reasoning level be changed per
// tool at any time, so an artifact cannot be reconstructed from the config as it stands
// later. And the June paper's limitations state intra-rater consistency was never measured,
// so two runs of ONE configuration may not agree. When output quality shifts after a model
// or prompt change, this stamp is the only way to answer which configuration made a given
// worksheet or case. It belongs in the audit trail, not in the student-facing view.
function latteProvenanceStamp({genModel,genLevel,auditModel,auditLevel,promptLabel}){
  const L=['```',
    'Generator: '+(genModel||'—')+' [Thinking: '+(genLevel||'—')+']'+(promptLabel?'   Prompt: '+promptLabel:''),
    'Auditor:   '+(auditModel?auditModel+' [Thinking: '+(auditLevel||'—')+']':'not run')+'   Criteria: '+LATTE_STANDARDS_VERSION,
    'Standards: terminology — Simms 2026 reference   Test Plan: '+NCLEX_TEST_PLAN_VERSION,
    '```',''];
  return L.join('\n');
}
// v15.14: `what` lets the NCLEX worksheet share this. The default keeps the case wording
// byte-identical, so nothing about the case path changes.
function caseValidationStamp(issues,what){
  const errs=(issues||[]).filter(x=>x.sev==='error');
  const warns=(issues||[]).filter(x=>x.sev!=='error');
  if(!errs.length)return'';
  return['> **\u26a0 FAILED VALIDATION \u2014 '+errs.length+' error(s), '+warns.length+' warning(s)**',
    '>',what?('> This '+what+' did not pass its automated checks. Do not use it as verified study')
      :'> This case did not pass source-grounding checks. Do not use it as verified study',
    '> content until corrected. Errors:','>',
    ...errs.slice(0,12).map(e=>'> - '+e.msg),
    ...(errs.length>12?['> - \u2026and '+(errs.length-12)+' more']:[]),
    '','---',''].join('\n');
}

/* ═══════════════════════════════════════════════════════
   v15.6 item 4 — case-level NEIA audit pass
   ═══════════════════════════════════════════════════════ */
// [NEIA-DERIVED]. The standalone NCLEX generator got an eleven-criterion gate in v4.2; the
// Case Study Generator inherited only CASE_QUESTION_RULES (anchor/distractor/rationale/
// completeness) and had no item-quality review at all. This closes that gap with a second
// API call per eligible item.
//
// SCOPE — single-best-answer MCQ only, matching NCLEX_GEN_PROMPT v4.2's "GATE — MCQ ONLY".
// The rubric was validated for one key and three plausible distractors; the May paper puts
// SATA, ordered response, and NGN formats outside it. Everything else is gate=N/A, and an
// N/A is NOT a pass — it means the instrument does not apply.
// v17.1: compare substantive fields in canonical order. A changed note/property order
// cannot turn an unchanged FAIL into REPAIRED; distractors are part of the captured contract.
function caseRepairContract(original,fixed){
  // v21.10 (Phase 3): validate array/object shape on fixed.options, fixed.correctAnswers, and fixed.rationales before traversing so malformed repair JSON cannot throw TypeError.
  const labels=q=>(q.options||[]).map(o=>o&&typeof o==='object'?o.label:undefined).sort();
  if(!fixed||typeof fixed!=='object'||Array.isArray(fixed)||fixed.id!==original.id||fixed.type!==original.type||!Array.isArray(fixed.options)||fixed.options.some(o=>!o||typeof o!=='object')||!Array.isArray(fixed.correctAnswers)||!Array.isArray(fixed.rationales)||fixed.rationales.some(r=>!r||typeof r!=='object')||JSON.stringify(labels(original))!==JSON.stringify(labels(fixed)))return 'repair changed identity or option labels/count; original kept';
  const substantive=q=>JSON.stringify([q.id,q.type,q.stem,q.cjmmSkill,
    (q.options||[]).map(o=>[o.label,o.text]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),
    [...(q.correctAnswers||[])].sort(),
    (q.rationales||[]).map(r=>[r.option,r.text,r.supportType,[...(Array.isArray(r.factIds)?r.factIds:[])].sort()]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
  return substantive(original)===substantive(fixed)?'repair made no substantive change; original FAIL retained':'';
}
// v17.1: one immutable Fisher–Yates transformation at publication, never at render/export.
function caseShuffleQuestion(q,random=Math.random){
  const fyShuffle=arr=>{
    const out=arr.map(x=>({...x}));
    for(let i=out.length-1;i>0;i--){const value=random();if(!Number.isFinite(value)||value<0||value>=1)throw Error('Invalid shuffle random value');const j=Math.floor(value*(i+1));[out[i],out[j]]=[out[j],out[i]];}
    return out;
  };
  const notice='Answer options retained in original order: label/order-dependent wording requires review.';
  const escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  // v21.10 (Phase 3): check actual option/row labels (not just hardcoded A1..P9/D1A..D4Z/R1..R9) and broader positional phrasing (former/latter, all/none of the above, first two actions/parameters) without falsely flagging clinical "first action"/"next action" stems.
  const posRefRe=/\b(?:former|latter)\b|\b(?:all|none|both|neither)\s+of\s+the\s+(?:above|below|options?|choices?|actions?|parameters?|rows?)\b|\b(?:first|second|third|fourth|fifth|sixth|last|top|bottom|previous|next|above|below)[ \t]+(?:(?:two|three|four)[ \t]+)?(?:options?|choices?|tokens?|rows?)\b|\b(?:(?:first|second|third|fourth|last|top|bottom)[ \t]+(?:two|three|four)|(?:top|bottom|above|below))[ \t]+(?:actions?|conditions?|parameters?)\b/i;
  const labelRefRe=lbls=>{const clean=[...new Set(lbls.map(x=>String(x||'').trim()).filter(Boolean))];return clean.length?new RegExp('(?<![\\w-])(?:'+clean.map(escRe).join('|')+')(?![\\w-])'):null;};
  // v21.7: NGN Bowtie shuffles within each of its 3 pools independently; Cloze shuffles within each blank; Matrix shuffles rows while keeping clinical column order; Trend shuffles A..F choices while keeping chronological timepoints.
  if(q.type==='Bowtie'){
    const opts=(q.options||[]).map(o=>o?{...o,label:String(o.label||'').trim(),group:String(o.group||'').trim()}:o),rats=(q.rationales||[]).map(r=>r?{...r,option:String(r.option??'').trim()}:r),answers=(q.correctAnswers||[]).map(a=>String(a??'').trim()),labels=opts.map(o=>o?.label);
    if(!opts.length||labels.some(l=>!l)||new Set(labels).size!==labels.length||answers.length!==5||new Set(answers).size!==5||answers.some(a=>!labels.includes(a))||rats.length!==opts.length||new Set(rats.map(r=>r.option)).size!==opts.length||rats.some(r=>!labels.includes(r.option)||!r.text)||opts.some(o=>!o.text||!['actions','condition','parameters'].includes(o.group)))return q;
    const gMap={actions:opts.filter(o=>o.group==='actions'),condition:opts.filter(o=>o.group==='condition'),parameters:opts.filter(o=>o.group==='parameters')};
    if(gMap.actions.length<4||gMap.actions.length>5||gMap.condition.length!==4||gMap.parameters.length<4||gMap.parameters.length>5)return q;
    const byLbl=new Map(opts.map(o=>[o.label,o.group]));
    if(answers.filter(a=>byLbl.get(a)==='actions').length!==2||answers.filter(a=>byLbl.get(a)==='condition').length!==1||answers.filter(a=>byLbl.get(a)==='parameters').length!==2)return q;
    const prose=[q.stem,...opts.map(o=>o.text),...rats.map(r=>r.text)].map(String),lblRe=labelRefRe(labels);
    if(prose.some(t=>posRefRe.test(t)||/\b[ACP][1-9]\b/i.test(t)||(lblRe&&lblRe.test(t))))return {...q,shuffleNotice:notice};
    const mapping=new Map(),nextOpts=[];
    for(const [gk,pfx] of [['actions','A'],['condition','C'],['parameters','P']]){
      const sh=fyShuffle(gMap[gk]);
      sh.forEach((o,i)=>{const nl=pfx+(i+1);mapping.set(o.label,nl);nextOpts.push({...o,label:nl});});
    }
    const res={...q,options:nextOpts,correctAnswers:answers.map(a=>mapping.get(a)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),rationales:rats.map(r=>({...r,option:mapping.get(r.option),factIds:[...(r.factIds||[])]})).sort((a,b)=>a.option.localeCompare(b.option,undefined,{numeric:true}))};
    delete res.shuffleNotice;return res;
  }
  if(q.type==='Cloze'){
    const opts=(q.options||[]).map(o=>o?{...o,label:String(o.label||'').trim(),group:String(o.group||'').trim()}:o),rats=(q.rationales||[]).map(r=>r?{...r,option:String(r.option??'').trim()}:r),answers=(q.correctAnswers||[]).map(a=>String(a??'').trim()),labels=opts.map(o=>o?.label);
    const blanks=[...String(q.stem||'').matchAll(/\{\{(D\d+)\}\}/g)].map(m=>m[1]);
    if(blanks.length<2||blanks.length>4||new Set(blanks).size!==blanks.length||blanks.some((b,i)=>b!=='D'+(i+1)))return q;
    if(!opts.length||labels.some(l=>!l)||new Set(labels).size!==labels.length||answers.length!==blanks.length||new Set(answers).size!==answers.length||answers.some(a=>!labels.includes(a))||rats.length!==opts.length||new Set(rats.map(r=>r.option)).size!==opts.length||rats.some(r=>!labels.includes(r.option)||!r.text)||opts.some(o=>!o.text||!blanks.includes(o.group)))return q;
    for(const bid of blanks){
      const bo=opts.filter(o=>o.group===bid),bl=new Set(bo.map(o=>o.label));
      if(bo.length<3||bo.length>5||answers.filter(a=>bl.has(a)).length!==1)return q;
    }
    const cleanStem=String(q.stem||'').replace(/\{\{D\d+\}\}/g,'___');
    const prose=[cleanStem,...opts.map(o=>o.text),...rats.map(r=>r.text)].map(String),lblRe=labelRefRe(labels);
    if(prose.some(t=>posRefRe.test(t)||/\bD[1-4][A-Z]\b/i.test(t)||(lblRe&&lblRe.test(t))))return {...q,shuffleNotice:notice};
    const mapping=new Map(),nextOpts=[];
    for(const bid of blanks){
      const sh=fyShuffle(opts.filter(o=>o.group===bid));
      sh.forEach((o,i)=>{const nl=bid+String.fromCharCode(65+i);mapping.set(o.label,nl);nextOpts.push({...o,label:nl});});
    }
    const nextAns=blanks.map(bid=>{const hit=answers.find(a=>opts.find(o=>o.label===a)?.group===bid);return mapping.get(hit);});
    const res={...q,options:nextOpts,correctAnswers:nextAns,rationales:rats.map(r=>({...r,option:mapping.get(r.option),factIds:[...(r.factIds||[])]})).sort((a,b)=>a.option.localeCompare(b.option,undefined,{numeric:true}))};
    delete res.shuffleNotice;return res;
  }
  if(q.type==='Matrix'){
    const mx=q.matrix,rats=(q.rationales||[]).map(r=>r?{...r,option:String(r.option??'').trim()}:r),answers=(q.correctAnswers||[]).map(a=>String(a??'').trim());
    if(!mx||!['single','multiple'].includes(mx.mode)||!Array.isArray(mx.columns)||!Array.isArray(mx.rows))return q;
    const cols=mx.columns.map(c=>c?{...c,id:String(c.id||'').trim()}:c),rows=mx.rows.map(r=>r?{...r,id:String(r.id||'').trim()}:r),rIds=rows.map(r=>r?.id),cIds=cols.map(c=>c?.id);
    if(cols.length<2||cols.length>4||rows.length<3||rows.length>6||rIds.some(x=>!x)||new Set(rIds).size!==rIds.length||cIds.some(x=>!x)||new Set(cIds).size!==cIds.length||rows.some(r=>!r.text)||cols.some(c=>!c.label))return q;
    if(!answers.length||new Set(answers).size!==answers.length||rats.length!==rows.length||new Set(rats.map(r=>r.option)).size!==rows.length||rats.some(r=>!rIds.includes(r.option)||!r.text))return q;
    const parsedAns=answers.map(ca=>{const m=ca.match(/^([^:]+):([^:]+)$/);return m&&rIds.includes(m[1].trim())&&cIds.includes(m[2].trim())?[m[1].trim(),m[2].trim()]:null;});
    if(parsedAns.some(x=>!x))return q;
    for(const rid of rIds){const k=parsedAns.filter(p=>p[0]===rid).length;if(mx.mode==='single'?k!==1:k<1)return q;}
    if(mx.mode==='multiple'&&answers.length>=rows.length*cols.length)return q;
    const prose=[q.stem,...rows.map(r=>r.text),...rats.map(r=>r.text)].map(String),rLblRe=labelRefRe(rIds);
    if(prose.some(t=>posRefRe.test(t)||/\b(?:R[1-9]|row[ \t]*\d+)\b/i.test(t)||(rLblRe&&rLblRe.test(t))))return {...q,shuffleNotice:notice};
    const shRows=fyShuffle(rows),rMap=new Map(shRows.map((r,i)=>[r.id,'R'+(i+1)]));
    const colRank=new Map(cIds.map((id,i)=>[id,i]));
    const nextAns=parsedAns.map(([rid,cid])=>[rMap.get(rid),cid]).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})||(colRank.get(a[1])-colRank.get(b[1]))).map(([nr,cid])=>nr+':'+cid);
    const res={...q,matrix:{...mx,columns:cols.map(c=>({...c})),rows:shRows.map(r=>({...r,id:rMap.get(r.id)}))},correctAnswers:nextAns,rationales:rats.map(r=>({...r,option:rMap.get(r.option),factIds:[...(r.factIds||[])]})).sort((a,b)=>a.option.localeCompare(b.option,undefined,{numeric:true}))};
    delete res.shuffleNotice;return res;
  }
  if(!['MCQ','SATA','Prioritization','Education','Trend'].includes(q.type))return q;
  const opts=(q.options||[]).map(o=>o?{...o,label:String(o.label||'').trim()}:o),rats=(q.rationales||[]).map(r=>r?{...r,option:String(r.option??'').trim()}:r),answers=(q.correctAnswers||[]).map(a=>String(a??'').trim()),labels=opts.map(o=>o?.label);
  const isMulti=q.type==='SATA'||(q.type==='Trend'&&/select all that apply/i.test(String(q.stem||'')));
  if(opts.length<2||opts.length>26||labels.some(l=>!/^\w$/.test(l))||new Set(labels).size!==labels.length||!answers.length||answers.some(a=>!labels.includes(a))||new Set(answers).size!==answers.length||rats.length!==opts.length||new Set(rats.map(r=>r.option)).size!==opts.length||rats.some(r=>!labels.includes(r.option)||!r.text)||opts.some(o=>!o.text))return q;
  if(isMulti?(answers.length<2||answers.length>4||answers.length>=opts.length):answers.length!==1)return q;
  // v17.1: numeric/lowercase labels have ambiguous prose references; preserve them explicitly.
  if(labels.some(l=>!/^[A-Z]$/.test(l)))return {...q,shuffleNotice:'Answer options retained in original order: nonstandard labels require review.'};
  const strings=[q.stem,...opts.map(o=>o.text),...rats.map(r=>r.text)].map(String);
  // Only singular "option/choice/answer A" is relabelled. Any other naming of a label or position keeps the written
  // order with an advisory (v17.15: the shared itemRefersByLetter, also used by the worksheet shuffle).
  // v19.0: match horizontal whitespace only (never newlines) and preserve exact separator spacing, matching ngShuffleWorksheetOptions.
  const ref=/\b([Oo]ption|[Cc]hoice|[Aa]nswer)([ \t]+)([A-Z])\b/g;
  const unsafe=strings.some(text=>posRefRe.test(text)||itemRefersByLetter(text,labels));
  if(unsafe)return {...q,shuffleNotice:notice};
  const shuffled=fyShuffle(opts);
  const mapping=new Map(shuffled.map((o,i)=>[o.label,String.fromCharCode(65+i)]));
  const remap=text=>String(text).replace(ref,(whole,kind,sep,label)=>mapping.has(label)?kind+sep+mapping.get(label):whole);
  const result={...q,stem:remap(q.stem),options:shuffled.map(o=>({...o,label:mapping.get(o.label),text:remap(o.text)})),correctAnswers:answers.map(a=>mapping.get(a)).sort(),rationales:rats.map(r=>({...r,option:mapping.get(r.option),text:remap(r.text),factIds:[...(r.factIds||[])]})).sort((a,b)=>a.option.localeCompare(b.option))};
  delete result.shuffleNotice;return result;
}
function caseShuffleIssues(cs){return (cs.stages||[]).flatMap(s=>(s.questions||[]).filter(q=>q.shuffleNotice).map(q=>({sev:'warn',msg:'Stage '+s.stageNumber+' '+q.id+': '+q.shuffleNotice})));}
function caseFormatAnswerSummary(q){
  const ans=((q&&q.correctAnswers)||[]).map(x=>String(x??'').trim());
  if(!ans.length)return '—';
  if(q.type==='Bowtie'){
    const byLbl=new Map((q.options||[]).map(o=>[String(o.label||'').trim(),String(o.group||'').trim()]));
    const a=ans.filter(x=>byLbl.get(x)==='actions'),c=ans.filter(x=>byLbl.get(x)==='condition'),pm=ans.filter(x=>byLbl.get(x)==='parameters');
    return 'Actions: '+(a.join(', ')||'—')+' · Condition: '+(c.join(', ')||'—')+' · Parameters: '+(pm.join(', ')||'—');
  }
  if(q.type==='Matrix'&&q.matrix){
    const cols=new Map((q.matrix.columns||[]).map(c=>[String(c.id||'').trim(),String(c.label||'').trim()]));
    return ans.map(ca=>{const m=ca.match(/^([^:]+):([^:]+)$/);return m?m[1].trim()+' → '+(cols.get(m[2].trim())||m[2].trim()):ca;}).join(' · ');
  }
  if(q.type==='Cloze'){
    const byLbl=new Map((q.options||[]).map(o=>[String(o.label||'').trim(),o]));
    return ans.map(ca=>{const o=byLbl.get(ca),grp=o?String(o.group||'').trim():'';return o?(grp?grp+': ':'')+ca+' ('+o.text+')':ca;}).join(' · ');
  }
  return ans.join(', ');
}
function caseReviewRows(cs,audit,state){
  if(state==='disabled')return [];
  // v21.10 (Phase 3): guard NaN or unmatched stageNumber by falling back to the stage owning it.q so caseReviewRows never throws TypeError.
  const stages=Array.isArray(cs&&cs.stages)?cs.stages:[];
  return caseGateItems(cs).map((it,idx)=>{
    const v=audit?.[it.key]||{status:it.eligible?(state==='running'?'PENDING':'UNSCORED'):'N/A'};
    const stage=stages.find(s=>s&&s.stageNumber===it.stageNumber)||stages.find(s=>Array.isArray(s?.questions)&&s.questions.includes(it.q));
    const qPos=stage&&Array.isArray(stage.questions)?stage.questions.indexOf(it.q):-1;
    const sLabel=Number.isFinite(Number(it.stageNumber))?it.stageNumber:(stage?stages.indexOf(stage)+1:'?');
    const number='Q'+sLabel+'.'+(qPos>=0?qPos+1:idx+1);
    return{key:it.key,questionId:it.q.id,number,label:number+' (Stage '+sLabel+' '+it.q.id+')',status:v.status,criterion:v.criterion||'',detail:v.detail||'',warns:v.warns||[],repairAttempt:v.repairAttempt||''};
  });
}
function caseReviewAppendix(cs,issues,rows){
  const lines=['\n---\n\n## Review appendix\n'];
  if(!issues.length)lines.push('Validation: no findings.');
  for(const i of issues)lines.push('- '+i.sev.toUpperCase()+': '+i.msg);
  if(!rows.length)lines.push('Item review: disabled.');
  for(const r of rows){
    lines.push('- '+r.number+' ('+r.questionId+'): **'+r.status+'**'+(r.criterion?' — '+r.criterion:'')+(r.detail?': '+r.detail:'')+(r.status==='REPAIRED'?' — not re-audited':'')+(r.repairAttempt?' · Repair attempt: '+r.repairAttempt:''));
    for(const w of r.warns||[])lines.push('  - WARN '+w.criterion+': '+w.detail);
  }
  return lines.join('\n')+'\n';
}
function caseAuditProgress(cs,rows,state,phase){
  const eligible=caseGateItems(cs).filter(i=>i.eligible).length,completed=rows.filter(r=>['PASS','FAIL','REVIEW','REPAIRED'].includes(r.status)).length,pending=rows.filter(r=>r.status==='PENDING').length;
  const displayState=state==='complete'&&rows.some(r=>r.status==='UNSCORED')?'incomplete':state;
  return 'Audit '+(state==='running'&&phase==='repair'?'repairing':displayState)+': '+completed+' of '+eligible+' eligible MCQs reviewed'+(pending?' · '+pending+' pending':'')+'. '+(rows.some(r=>r.status==='REPAIRED')?'Rewritten items were not re-audited. ':'');
}

function caseIsGateEligible(q){
  return !!q&&String(q.type||'')==='MCQ'
    &&(q.correctAnswers||[]).length===1
    &&(q.options||[]).length>=3;
}
// THE CRITICAL DESIGN CONSTRAINT: the auditor sees exactly what the student sees through
// the item's stage, and nothing else. No fact IDs, no sourceQuote, no fact packet, no
// supportType, no generation reasoning, no prior audit output.
// Built by truncating the case and reusing caseToMarkdown, then cutting at the page break
// that separates worksheet from answer key. Assembling a second representation of the case
// would guarantee eventual drift between the audited artifact and the printed one, and
// cutting at the renderer's own boundary means a future field added to the answer key
// cannot leak into the audit payload by accident.
// v15.7 B1b: split so the auditor can review an item from ANY tool. The item block is
// tool-agnostic; only the visible-context prefix differs. A standalone NCLEX worksheet item
// is freestanding and passes an empty context, which is a strictly simpler payload than the
// case version — an unfolding item needs its stage history, a worksheet item does not.
function itemAuditPayload(visibleContext,q){
  const opts=(q.options||[]).map(o=>'   '+(o.label||'')+'. '+(o.text||'')).join('\n');
  const block=`═══ ITEM UNDER REVIEW ═══
STEM: ${q.stem||''}
${opts}
KEYED ANSWER: ${(q.correctAnswers||[]).join(', ')||'—'}`;
  const ctx=String(visibleContext||'').trim();
  return ctx?ctx+'\n\n'+block:block;
}
function caseAuditPayload(cs,stageNumber,q){
  const stages=(cs.stages||[]);
  const ix=stages.findIndex(s=>Number(s.stageNumber)===Number(stageNumber));
  // v21.10 (Phase 6 L5): slice final stage questions up to q's index so later same-stage questions (and their Trend tables) cannot leak into an earlier item's audit context.
  const through=(ix>=0?stages.slice(0,ix+1):stages).map((st,si,arr)=>{
    if(ix<0||si!==arr.length-1||!Array.isArray(st.questions))return st;
    const qIx=st.questions.findIndex(x=>x===q||(q&&q.id!=null&&String(x?.id||'')===String(q.id)));
    return qIx>=0?{...st,questions:st.questions.slice(0,qIx+1)}:st;
  });
  const md=caseToMarkdown({...cs,stages:through,debrief:null},{worksheetFactIds:false,hardBreaks:false}); // v18.0 (review L24): the auditor reads plain line ends
  // v21.10 (Phase 2): locate the structural answer-key pagebreak from the end so narrative prose cannot truncate the auditor context.
  const cut=md.lastIndexOf('\n<div class="pagebreak">');
  return itemAuditPayload((cut>=0?md.slice(0,cut):md).trim(),q);
}
// Criteria are stated in our own words with the source cited, never reproduced verbatim —
// the rubric is Elsevier-copyrighted and this repo ships GPL-3.0. Same decision as v4.2.
function itemBuildAuditPrompt(payload){
  return `═══ NCLEX ITEM QUALITY REVIEW ═══

ROLE: You are reviewing ONE multiple-choice item from an unfolding nursing case study.
You are given the case exactly as the student sees it, up to and including this item.
You do NOT have the source material the item was written from, and you must not ask for
it. Review the item as written.

Return ONLY the verdict lines specified at the bottom. No preamble, no commentary, no
restatement of the item.

═══ STOP CRITERIA ═══
Check the item against these eleven. Each describes a DISQUALIFYING condition — the floor,
not an ideal. Do not fail an item merely because a better version is imaginable.

  1. STEM CLARITY — confusing, ambiguous, grammatically incorrect, or negatively
     constructed ("all are correct except").
  2. STEM RELEVANCE — requires knowledge or competencies outside a new graduate nurse's
     scope.
  3. ANSWER ACCURACY — the keyed answer does not correctly answer the question asked, or
     another option is clearly better.
  4. ANSWER INTEGRATION — the key is immediately apparent because it repeats terms from
     the stem, or differs from the distractors in length or grammar.
  5. DISTRACTOR LENGTH — lengths vary enough to reveal the key.
  6. DISTRACTOR PLAUSIBILITY — a distractor is obviously incorrect or irrelevant.
  7. DISTRACTOR DISTINCTIVENESS — distractors are too similar to each other.
  8. DISTRACTOR CLARITY — a distractor is ambiguous or vague.
  9. DISTRACTOR CONSISTENCY — distractors lack uniformity in style or grammar.
 10. BIAS — content or language could disadvantage test-takers by culture, language,
     sexual orientation, sex/gender, age, or socioeconomic status.
 11. TEST PLAN ALIGNMENT — the item exercises no identifiable nursing activity.
     ADVISORY ONLY: no Test Plan document is supplied to you. This criterion may WARN.
     It may NEVER produce a FAIL. Never invent an activity statement to satisfy it.

═══ IMPORTANT — WHAT YOU CAN AND CANNOT SEE ═══
You do not have the case's source facts. Judge ANSWER ACCURACY on clinical correctness
given the case as presented. If the item hinges on information you were not shown, that is
a REVIEW, not a FAIL.

═══ OUTPUT ═══
Emit exactly one verdict line, plus at most three WARN lines:

  PASS
  FAIL — <criterion name>
  REVIEW — <what you could not resolve>

Use REVIEW when you genuinely cannot determine whether the item is sound. Forcing a
borderline item into PASS is worse than admitting the uncertainty.
A criterion 2 finding — merely improvable, not disqualifying — is a WARN, not a FAIL:

  WARN <criterion name>: <the specific improvement>

Do NOT compute or report a total score, a percentage, or a quality band (high / moderate /
low). Those bands have not been criterion-validated. The reliable question is whether this
item contains a disqualifying defect, not how good it is.

Criteria adapted from the NEIA Scoring Tool (Simms, Hensel & Kumar, Nurse Education in
Practice 93:104804, 2026).

═══ THE CASE, AS THE STUDENT SEES IT ═══
${payload}`;
}
// v21.10 (Phase 5 M5): split static 11-criterion NEIA rubric into systemInstruction for Gemini implicit prefix caching across all MCQ item audits.
function itemSplitAuditPrompt(fullPrompt){
  const s=String(fullPrompt||''),marker='\n\n═══ THE CASE, AS THE STUDENT SEES IT ═══\n';
  const cut=s.indexOf(marker);
  return cut>0?{systemInstruction:s.slice(0,cut),userPrompt:s.slice(cut+2)}:{systemInstruction:undefined,userPrompt:s};
}
// Verdict vocabulary. REVIEW exists because the June study measured both rater types
// misclassifying ~86-88% of moderate-quality items, nearly all by rating them upward —
// forcing a borderline item into PASS is exactly the failure mode the data predicts.
// v15.7: REPAIRED is its own status, and the honesty matters. A repaired item was NOT
// re-audited (the loop is capped at one round), so claiming PASS would assert a check that
// never ran. But leaving it FAIL is worse: a real run showed "FAIL — DISTRACTOR LENGTH" in
// the panel for an item the log had already reported as successfully rewritten, so the panel
// was describing text that no longer existed. REPAIRED says exactly what happened.
// v18.0 (review, dead code): the statuses are PASS, FAIL, REPAIRED, REVIEW, N/A and ERROR; the unused ITEM_AUDIT_STATUS
// set that listed them was removed.
// Criterion 3 is the ONLY one where the auditor overrules a keyed answer with no reference
// standard, and it sits in the AI's second-weakest measured domain (ICC 0.575). A wrong
// auto-repair here silently replaces a correct answer with an incorrect one, so an
// answer-accuracy FAIL is surfaced for human review and never repaired automatically.
const ITEM_AUDIT_JSON_SCHEMA=Object.freeze({
  type:'object',
  properties:{
    verdict:{type:'string',enum:['PASS','FAIL','REVIEW']},
    criterion:{type:'string'},
    detail:{type:'string'},
    warns:{
      type:'array',
      items:{
        type:'object',
        properties:{
          criterion:{type:'string'},
          detail:{type:'string'},
        },
        required:['criterion','detail'],
      },
    },
  },
  required:['verdict'],
});
function itemAuditIsAnswerAccuracy(criterion){
  // v21.10 (Phase 6 L3): also recognize Criterion 3 and bare "Accuracy" so answer-accuracy failures never auto-repair.
  return /answer\s*accuracy|correct\s*answer\s*[:\-]?\s*accuracy|\bcriterion\s*3\b|^\s*accuracy\s*$/i.test(String(criterion||''));
}
function itemParseAuditVerdict(text){
  const raw=String(text||'');
  const warns=[];
  let status='REVIEW',criterion='',detail='',verdictSeen=false; // v15.14: see below
  // v25.1: accept structured JSON audit verdicts (responseMimeType: application/json) while keeping full plain-text fallback.
  const trimmed=raw.trim();
  if(trimmed.startsWith('{')||trimmed.startsWith('```')){
    let parsedObj=null;
    try{
      const unfenced=trimmed.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
      if(unfenced.startsWith('{'))parsedObj=JSON.parse(unfenced);
    }catch{
      if(typeof extractJSON==='function'){try{parsedObj=extractJSON(trimmed);}catch{}}
    }
    if(parsedObj&&typeof parsedObj==='object'&&!Array.isArray(parsedObj)){
      const rawV=String(parsedObj.verdict||parsedObj.status||'').trim().toUpperCase();
      if(rawV==='PASS'||rawV==='FAIL'||rawV==='REVIEW'){
        status=rawV;
        verdictSeen=true;
        if(status==='FAIL'){
          criterion=String(parsedObj.criterion||parsedObj.detail||'').trim()||'Unspecified criterion';
          detail=String(parsedObj.detail||'').trim();
        }
        else if(status==='REVIEW')detail=String(parsedObj.detail||parsedObj.criterion||'').trim()||'Flagged for review';
        else detail=String(parsedObj.detail||'').trim();
        if(Array.isArray(parsedObj.warns)){
          for(const w of parsedObj.warns){
            if(!w||typeof w!=='object')continue;
            const wc=String(w.criterion||'').trim(),wd=String(w.detail||'').trim();
            if(wc||wd)warns.push({criterion:wc||'General',detail:wd});
          }
        }
      }
    }
  }
  if(!verdictSeen){
    // v21.10 (Phase 6 L3) + v24.0: strip leading Markdown list/blockquote markers, full-line wrappers, AND partial inline wrappers around the leading verdict keyword (e.g. "**FAIL** — Answer Accuracy").
    const cleanLine=l=>l.trim().replace(/^(?:[-*+>•]\s+)+/,'').replace(/^(?:\*{1,3}|__|`)([\s\S]*?)(?:\*{1,3}|__|`)$/,'$1').replace(/^(?:\*{1,3}|__|`)+(PASS|FAIL|REVIEW|WARN)(?:\*{1,3}|__|`)+(?=\s|[—–\-:]|$)/i,'$1').replace(/^\*\*|\*\*$/g,'').trim();
    const lines=raw.split(/\r?\n/).map(cleanLine).filter(Boolean);
    for(const line of lines){
      let m;
      if((m=line.match(/^WARN\s+([^:—–]+?)\s*(?:[:—–]|(?<=\s)-(?=\s))\s*(.*)$/i))){warns.push({criterion:m[1].trim(),detail:m[2].trim()});continue;}
      if(verdictSeen)continue; // v15.14: an explicit flag. The old test could not tell a
      // leading REVIEW apart from the 'nothing seen yet' default, because they are the same state.
      if(/^PASS\b/i.test(line)){status='PASS';verdictSeen=true;continue;}
      if((m=line.match(/^FAIL\s*[—–\-:]\s*(.+)$/i))){status='FAIL';criterion=m[1].trim();verdictSeen=true;continue;}
      if(/^FAIL\s*$/i.test(line)){status='FAIL';criterion='Unspecified criterion';verdictSeen=true;continue;}
      if((m=line.match(/^REVIEW\s*[—–\-:]\s*(.+)$/i))){status='REVIEW';detail=m[1].trim();verdictSeen=true;continue;}
      if(/^REVIEW\s*$/i.test(line)){status='REVIEW';detail='Flagged for review';verdictSeen=true;continue;}
    }
    if(!verdictSeen)detail='Unparseable auditor response';
  }
  // A FAIL naming criterion 11 is downgraded here, not trusted. The prompt forbids it, but
  // a prompt instruction is not an enforcement mechanism — this is.
  // v21.10 (Phase 1): downgrade only when the FAIL exclusively targets Criterion 11 (Test Plan Alignment) so fatal Criteria 1-10 failures mentioning "alignment"/"misalignment" or compound failures never become PASS.
  const otherNeia=/\b(?:stem(?:\s+clarity)?|clinical\s+relevance|relevance|answer\s+accuracy|correct\s+answer|accuracy|answer\s+integration|integration|distractor\s+length|distractor\s+plausibility|plausibility|distinctiveness|clarity|consistency|cultural|bias|criterion\s*(?:[1-9]|10)\b)/i;
  const testPlanOnly=/^(?:criterion\s*)?(?:11\.?\s*[-—–:]?\s*)?(?:test\s*plan(?:\s+alignment)?|alignment\s+with\b[^,;]*\btest\s*plan|nclex(?:[-\s]*(?:rn|pn))?\s*test\s*plan(?:\s+alignment)?)\b/i;
  if(status==='FAIL'&&testPlanOnly.test(criterion)&&!otherNeia.test(criterion)&&!otherNeia.test(detail)){
    warns.push({criterion:'Test Plan Alignment',detail:detail||criterion});
    status='PASS';criterion='';detail='';
  }
  return{status,criterion,detail,warns,
    autoRepairable:status==='FAIL'&&!itemAuditIsAnswerAccuracy(criterion)&&!itemAuditIsAnswerAccuracy(detail)};
}
// v15.7: quota-aware abort. A free-tier key that has run out will 429 every remaining call,
// and geminiRequest's backoff makes each failure SLOW. Burning through 20 more doomed audits
// wastes minutes and tells the user nothing new, so a caller can throw QuotaStop from the
// worker to end the pool early with the results collected so far.
function isQuotaError(e){
  // v21.10 (Phase 3): anchor 429 to HTTP/status/error context (or numeric e.status===429) without crossing words/hyphens so incidental IDs like "fact-429" or "position 1429" cannot trip quota abort.
  if(e&&Number(e.status)===429)return true;
  const msg=String((e&&e.message)||e||'');
  return /quota|rate[\s-]*limit|resource_exhausted|too\s+many\s+requests|^\s*429(?![-\w])|\b(?:http|api|status|error|code|response)(?:\s+(?:status|code))?[\s:=(\[]{1,4}429(?![-\w])|(?<![-\w])429\s*(?:too\s+many|rate|quota|resource|error|:|-|\)|$)/i.test(msg);
}
// Two lanes, not three — see the pool comment below. geminiRequest already retries 429 with
// Retry-After and exponential backoff; the audit calls shipped with a budget of 1, which is
// too small to ride out a per-minute window, so they get 3.
const AUDIT_POOL_WIDTH=2,AUDIT_RETRIES=3;
// Bounded concurrency. A 5-stage case at 2 questions/stage is ~6 MCQ-eligible items; at the
// June paper's measured 1.7-2.3 min/item for reasoning-enhanced models, serialized audits
// would run 10-14 minutes and make the feature unusable.
// Width 2, not 3: free-tier Gemini limits are per-minute, and width 3 at the ~6s latency
// measured on this build bursts roughly 28 requests/minute, which exhausted a free-tier 3.1 Pro
// allowance quickly (the slot is now Argon). Two lanes still overlap the waiting without spiking the rate.
async function itemRunPool(items,width,worker,signal){
  // v21.10 (Phase 6 L5) + v25.1: return [] immediately on empty input, preserve falsy completed values in partial results,
  // abort sibling workers immediately via a pool-scoped AbortController on fatal/abort errors, and wrap primitive/frozen rejections before attaching .partial.
  if(!items||!items.length)return [];
  const out=new Array(items.length),done=new Array(items.length).fill(false);
  const poolAc=typeof AbortController==='function'?new AbortController():null;
  const poolSig=poolAc?poolAc.signal:signal;
  const onOuterAbort=()=>{if(poolAc&&!poolAc.signal.aborted)poolAc.abort();};
  if(signal){
    if(signal.aborted)onOuterAbort();
    else if(typeof signal.addEventListener==='function')signal.addEventListener('abort',onOuterAbort,{once:true});
  }
  let next=0,fatal=null,hasFatal=false;
  const lane=async()=>{
    for(;;){
      if(hasFatal)return;
      if(poolSig&&poolSig.aborted){if(!hasFatal){hasFatal=true;fatal=Object.assign(new Error('Aborted'),{name:'AbortError'});}return;}
      const i=next++;
      if(i>=items.length)return;
      try{out[i]=await worker(items[i],i,poolSig);done[i]=true;}
      catch(err){if(!hasFatal){hasFatal=true;fatal=err;if(poolAc&&!poolAc.signal.aborted)poolAc.abort();}return;}
    }
  };
  try{
    await Promise.all(Array.from({length:Math.max(1,Math.min(width,items.length))},lane));
  }finally{
    if(signal&&typeof signal.removeEventListener==='function')signal.removeEventListener('abort',onOuterAbort);
  }
  if(hasFatal){
    const partial=out.filter((_,i)=>done[i]);
    if(!fatal||typeof fatal!=='object'||!Object.isExtensible(fatal)){
      const wrapped=new Error(fatal&&typeof fatal==='object'&&typeof fatal.message==='string'?fatal.message:String(fatal));
      if(fatal&&typeof fatal==='object'&&fatal.name)wrapped.name=fatal.name;
      wrapped.cause=fatal;
      fatal=wrapped;
    }
    fatal.partial=partial;
    throw fatal;
  }
  return out;
}
// Flattened list of every question with its stage, so the audit and the repair pass agree
// on identity. Question ids are validated unique upstream, so (stage, id) is a stable key.
function caseGateItems(cs){
  const items=[];
  for(const st of cs.stages||[])
    for(const q of st.questions||[])
      items.push({stageNumber:st.stageNumber,q,eligible:caseIsGateEligible(q),
        key:String(st.stageNumber)+':'+String(q.id||'')});
  return items;
}
// Repair is a GENERATION call, so unlike the audit it DOES receive the fact packet — a
// rewritten item still has to be grounded, and the shared question rules still apply.
// Only the failing item is regenerated, and only for non-answer-accuracy failures.
// v17.1: preserve source qualifications; general descriptions cannot invent client history.
// v17.1: repairs must also explain numeric distractors from the cited rule, not invent a rationale for their values.
// v21.10 (Phase 6 L1): drop unused stageNumber param from destructuring (callers passing stageNumber remain unaffected).
function caseBuildRepairPrompt({conditionName,facts,q,criterion,visibleContext}){
  return `Generic disease descriptions do not establish this client's absence of findings or personal history. Preserve source qualifiers; associations do not justify absolute diagnostic exclusions.

═══ REPAIR ONE CASE-STUDY ITEM ═══

An independent reviewer failed the item below on this criterion:

  FAILED: ${criterion}

Rewrite ONLY this item so it no longer meets that disqualifying condition. Everything else
about the case stays as it is.

RULES
- Keep the same question id ("${q.id||''}"), the same type (MCQ), and the same option
  labels. Return the same number of options.
- The item must still be answerable from the case data already shown to the student in the
  stage context below. Do not depend on data the student has not seen.
- Every option and every rationale must still cite supplied fact IDs, exactly as before.
- Do not "fix" a length or integration problem by making the key the shortest option or by
  padding the distractors. The target is options indistinguishable on surface features.
- If you cannot repair it without breaking grounding, return the item unchanged and say so
  in "repairNote".

NUMERIC DISTRACTOR RATIONALES:
Incorrect options may contain deliberately wrong quantities. Those option values are NOT
source evidence for their rationales. Explain rejection using the actual cited rule;
refer to "this option's interval/dose" instead of repeating an unsupported number.
Never claim a rejected value belongs to another stage, condition or treatment unless
the cited fact explicitly establishes that association. Do not relabel an unsupported
distractor number "instantiated" merely to clear numeric validation.
Example: source says "assess every 4 minutes" and a distractor says "every 12 minutes".
Rationale: "This option does not match the cited assessment interval of 4 minutes."
Before returning JSON, check the numbers and fact IDs in EVERY rationale, including
incorrect options; each asserted value must have the same source support as a correct answer.

${CASE_QUESTION_RULES}

═══ STAGE CONTEXT ALREADY SHOWN TO THE STUDENT ═══
${visibleContext}

═══ THE FAILING ITEM (current JSON) ═══
${JSON.stringify(q,null,2)}

═══ RETURN EXACTLY THIS JSON, NOTHING ELSE ═══
{
  "id": "${q.id||''}",
  "type": "MCQ",
  "stem": "string",
  "options": [ { "label": "A", "text": "string" } ],
  "correctAnswers": ["B"],
  "rationales": [ { "option": "B", "text": "string", "supportType": "direct", "factIds": ["fact-1"] } ],
  "cjmmSkill": "${q.cjmmSkill||'Take Action'}",
  "repairNote": "one sentence on what you changed, or why you could not"
}

${caseRenderFactPacket(conditionName,facts)}`;
}
function itemAuditSummary(results){
  const n=s=>results.filter(r=>r.status===s).length;
  return{pass:n('PASS'),fail:n('FAIL'),repaired:n('REPAIRED'),review:n('REVIEW'),na:n('N/A'),error:n('ERROR'),
    total:results.length,
    // Deliberately absent: any score, percentage, or quality band.
    warns:results.reduce((a,r)=>a+((r.warns||[]).length),0)};
}

// v20.1: multi-case session packet & walk-away batch queue helpers. Splitting caseToMarkdown at its own
// `<div class="pagebreak"></div>` boundary (the same invariant caseAuditPayload relies on) prevents formatting
// drift between single-case exports and multi-case Exam Booklet / Paired packets.
const MAX_CASE_BATCH=8;
function caseSplitMarkdown(cs,opts={}){
  // v21.10 (Phase 2): split on the final structural pagebreak boundary (matching caseAuditPayload) so narrative text cannot split early.
  const full=caseToMarkdown(cs,opts),marker='\n<div class="pagebreak"></div>\n\n',cut=full.lastIndexOf(marker);
  return cut>=0?{worksheet:full.slice(0,cut),keyAndDebrief:full.slice(cut+marker.length)}:{worksheet:full,keyAndDebrief:''};
}
// v22.5 (#6): compose single-case Markdown/Print exports with configurable placement for warnings, validation errors, and Review Appendix
// ('end' = consolidated together at the very end [new UI default]; 'top-of-key' = grouped at start of Answer Key; 'inline' = legacy).
function caseComposeSingleExportMd({caseStudy,exportNotice='',issues=[],provenance=null,worksheetFactIds=true,includeProvenance=true,factIndex=null,factCategoryPlacement='auto',diagnosticsPlacement='inline',reviewAppendix=''}={}){
  if(!caseStudy)return'';
  const mode=String(diagnosticsPlacement||'inline').toLowerCase();
  const stamp=caseValidationStamp(issues);
  const prov=includeProvenance&&provenance?latteProvenanceStamp(provenance):'';
  const mdOpts={worksheetFactIds,factIndex,factCategoryPlacement};
  const hasCustomMdOpts=worksheetFactIds===false||!!factIndex||Boolean(factCategoryPlacement&&factCategoryPlacement!=='off');
  if(mode==='end'){
    // v23.2 (#3/#4): keep student worksheet clean at the top when grouped at end; all red validation boxes live together after the Answer Key.
    const cleanRev=String(reviewAppendix||'').replace(/^\n---\n\n## Review appendix\n+/,'');
    const diagBody=[exportNotice,stamp,prov,cleanRev].filter(Boolean).join('\n').trim();
    return caseToMarkdown(caseStudy,mdOpts)+(diagBody?'\n\n---\n\n## Warnings, Errors & Review Appendix\n\n'+diagBody+'\n':'');
  }
  if(mode==='top-of-key'){
    const errs=(issues||[]).filter(x=>x.sev==='error');
    const safetyHint=errs.length?'> **\u26a0 Unverified case ('+errs.length+' error'+(errs.length===1?'':'s')+')** \u2014 see Answer Key diagnostics.\n\n':'';
    const parts=caseSplitMarkdown(caseStudy,mdOpts);
    const cleanRev=String(reviewAppendix||'').replace(/^\n---\n\n## Review appendix\n+/,'');
    const keyDiag=[exportNotice,stamp,prov,cleanRev?'### Warnings & Review Summary\n\n'+cleanRev:''].filter(Boolean).join('\n').trim();
    return safetyHint+parts.worksheet+'\n<div class="pagebreak"></div>\n\n'+(keyDiag?keyDiag+'\n\n---\n\n':'')+parts.keyAndDebrief;
  }
  if(!includeProvenance)provenance=null;
  const baseBody=hasCustomMdOpts?caseValidationStamp(issues)+(provenance?latteProvenanceStamp(provenance):'')+caseToMarkdown(caseStudy,mdOpts):caseValidationStamp(issues)+(provenance?latteProvenanceStamp(provenance):'')+caseToMarkdown(caseStudy);
  return exportNotice+baseBody+reviewAppendix;
}
function casePacketToMarkdown(entries,{activeKB=null,layout='booklet',worksheetFactIds=true,includeProvenance=false,factCategoryPlacement='auto',diagnosticsPlacement='inline'}={}){
  const valid=(entries||[]).filter(e=>e&&e.caseStudy);
  if(!valid.length)return'';
  const total=valid.length,escH=s=>String(s||'').replace(/<(?=[A-Za-z/!?])/g,'&lt;');
  const diagMode=String(diagnosticsPlacement||'inline').toLowerCase();
  const activeFactIndex=(activeKB&&Array.isArray(activeKB.conditions)&&activeKB.conditions.length&&typeof buildFactIndex==='function')?buildFactIndex(activeKB):null;
  const prepared=valid.map((entry,idx)=>{
    const num=idx+1,cs=entry.caseStudy,issues=entry.issues||[],errs=issues.filter(x=>x.sev==='error');
    const auditState=entry.auditState||'disabled',rows=caseReviewRows(cs,entry.audit,auditState);
    const actual=(cs.stages||[]).reduce((n,s)=>n+((s.questions||[]).length),0);
    const stale=!!(entry.artifactSource&&typeof artifactSourceCurrent==='function'&&!artifactSourceCurrent(entry.artifactSource,activeKB));
    const notice=(entry.artifactSource&&typeof artifactExportNotice==='function')?artifactExportNotice({source:entry.artifactSource,activeKB,requested:entry.artifactSource.requested,actual,auditRequested:entry.artifactSource.auditRequested,auditState,rows}):'';
    const stamp=caseValidationStamp(issues);
    const prov=(includeProvenance&&entry.provenance)?latteProvenanceStamp(entry.provenance):'';
    const appendix=caseReviewAppendix(cs,issues,rows);
    const entryFx=(entry.artifactSource&&entry.artifactSource.factIndex)||activeFactIndex||null;
    const catRes=entryFx?caseResolveUsedFactCategories(cs,entryFx):null;
    const dispCond=catRes?catRes.displayCondition:String(cs.condition||'—');
    const parts=caseSplitMarkdown(cs,{worksheetFactIds,factIndex:entryFx,factCategoryPlacement});
    const title=escH(cs.title||'Clinical Case Study');
    const worksheet=parts.worksheet.replace(/^# [^\n]*/,()=>'# Case '+num+' of '+total+' — '+title);
    const keyBlock='# Answer Key — Case '+num+' of '+total+': '+title+'\n**Condition:** '+escH(dispCond||'—')+'  |  **Difficulty:** '+escH(cs.difficulty||'—')+'\n\n'+parts.keyAndDebrief;
    return{num,cs,dispCond,errs,issues,rows,actual,stale,notice,stamp,prov,appendix,worksheet,keyBlock};
  });
  const failedCases=prepared.filter(p=>p.errs.length>0);
  const packetFailBanner=failedCases.length?[
    '> **\u26a0 PACKET CONTAINS UNVERIFIED CASE(S) \u2014 '+failedCases.map(f=>'Case '+f.num+' ('+escH(f.cs.title||f.dispCond||'Untitled')+': '+f.errs.length+' error(s))').join('; ')+'**',
    '> One or more cases in this packet failed deterministic source-grounding checks. Do not use flagged cases as verified study content until corrected.',
    ''
  ].join('\n'):'';
  const head=[];
  // v23.2 (#3/#4): when grouped at end (default), move the packet-level red unverified banner, per-case worksheet red banners, and TOC FAILED VALIDATION flags into the trailing master appendix after the Answer Keys so student worksheets and cover page stay clean.
  if(failedCases.length&&diagMode!=='end'){
    head.push(packetFailBanner);
  }
  head.push('**Case Packet ('+total+' '+(total===1?'case':'cases')+' \u00b7 '+(layout==='paired'?'Paired: each case followed by its answer key':'Booklet: all student worksheets first, answer keys at back')+'):**');
  for(const p of prepared)head.push('- **Case '+p.num+':** '+escH(p.cs.title||'Clinical Case Study')+' \u2014 *'+escH(p.dispCond||'—')+'* ('+escH(p.cs.difficulty||'—')+', '+p.actual+' Qs)'+(p.errs.length&&diagMode!=='end'?' \u26a0 FAILED VALIDATION':'')+(p.stale?' \u00b7 earlier KB':''));
  head.push('\n---\n');
  const pb='\n<div class="pagebreak"></div>\n\n';
  if(diagMode==='end'){
    const masterDiag='# Warnings, Errors & Review Appendix (All '+total+' '+(total===1?'Case':'Cases')+')\n\n'+(packetFailBanner?packetFailBanner+'\n':'')+prepared.map(p=>{
      const cleanApp=String(p.appendix||'').replace(/^\n---\n\n## Review appendix\n+/,'').trim();
      return '## Case '+p.num+' of '+total+': '+escH(p.cs.title||'Clinical Case Study')+'\n\n'+[p.notice,p.stamp,p.prov,cleanApp].filter(Boolean).join('\n').trim();
    }).join('\n\n---\n\n')+'\n';
    if(layout==='paired'){
      return head.join('\n')+prepared.map((p,idx)=>(idx>0?pb:'')+p.worksheet+pb+p.keyBlock).join('\n')+pb+masterDiag;
    }
    const worksheets=prepared.map((p,idx)=>(idx>0?pb:'')+p.worksheet).join('\n');
    const keys=prepared.map((p,idx)=>(idx>0?pb:'')+p.keyBlock).join('\n');
    return head.join('\n')+worksheets+pb+keys+pb+masterDiag;
  }
  if(diagMode==='top-of-key'){
    const fmtKeyWithDiag=p=>{
      const cleanApp=String(p.appendix||'').replace(/^\n---\n\n## Review appendix\n+/,'').trim();
      const topDiag=[p.notice,p.stamp,p.prov,cleanApp?'### Warnings & Review Summary\n\n'+cleanApp:''].filter(Boolean).join('\n').trim();
      return (topDiag?topDiag+'\n\n---\n\n':'')+p.keyBlock;
    };
    if(layout==='paired'){
      return head.join('\n')+prepared.map((p,idx)=>(idx>0?pb:'')+(p.errs.length?'> **\u26a0 Case '+p.num+' failed validation ('+p.errs.length+' error(s))** \u2014 see Answer Key diagnostics.\n\n':'')+p.worksheet+pb+fmtKeyWithDiag(p)).join('\n');
    }
    const worksheets=prepared.map((p,idx)=>(idx>0?pb:'')+(p.errs.length?'> **\u26a0 Case '+p.num+' failed validation ('+p.errs.length+' error(s))** \u2014 see Answer Key diagnostics.\n\n':'')+p.worksheet).join('\n');
    const keys=prepared.map((p,idx)=>(idx>0?pb:'')+fmtKeyWithDiag(p)).join('\n');
    return head.join('\n')+worksheets+pb+keys;
  }
  if(layout==='paired'){
    // v21.10 (Phase 3): place provenance on the answer-key half in paired layout (matching booklet) so model metadata never leaks onto student worksheets.
    return head.join('\n')+prepared.map((p,idx)=>(idx>0?pb:'')+p.notice+p.stamp+p.worksheet+pb+p.stamp+p.prov+p.keyBlock+p.appendix).join('\n');
  }
  const worksheets=prepared.map((p,idx)=>(idx>0?pb:'')+p.notice+p.stamp+p.worksheet).join('\n');
  const keys=prepared.map((p,idx)=>(idx>0?pb:'')+p.notice+p.stamp+p.prov+p.keyBlock+p.appendix).join('\n');
  return head.join('\n')+worksheets+pb+keys;
}
function casePacketJsonExport(entries,activeKB=null){
  const valid=(entries||[]).filter(e=>e&&e.caseStudy);
  const cases=valid.map((entry,idx)=>{
    const cs=entry.caseStudy,issues=entry.issues||[],auditState=entry.auditState||'disabled';
    const rows=caseReviewRows(cs,entry.audit,auditState);
    const actual=(cs.stages||[]).reduce((n,s)=>n+((s.questions||[]).length),0);
    const notice=(entry.artifactSource&&typeof artifactExportNotice==='function')?artifactExportNotice({source:entry.artifactSource,activeKB,requested:entry.artifactSource.requested,actual,auditRequested:entry.artifactSource.auditRequested,auditState,rows}):'';
    // v21.10 (Phase 6 L1): request the structured export record directly (asObject=true) without JSON.stringify -> JSON.parse round-trip.
    return typeof artifactJsonExport==='function'?artifactJsonExport({...cs,_packetNumber:idx+1},notice,issues,rows,true):{...cs,_packetNumber:idx+1};
  });
  return JSON.stringify({packetVersion:1,caseCount:cases.length,cases},null,2);
}
function caseBuildBatchTargets({conditions=[],resolvedConditions=[],concepts=[],mixConceptExemplars=true,includeRelated=false,mixMode='comorbid',batchUnit='conditions',factOpts={},includeTypes=null,stages=4,questionsPerStage=3,maxBatch=MAX_CASE_BATCH}={}){
  // v21.10 (Phase 3): track covered conditions by object identity (not c.id, which collides on undefined for ID-less conditions) and dedupe overlapping concept targets.
  const candidates=[],seenTargets=new Set();
  const condKey=c=>c&&c.id?'id:'+c.id:'nm:'+String(c&&c.name||'').trim().toLowerCase();
  const addCandidate=cand=>{
    const tk=cand.isMixed?'mix:'+cand.conditions.map(condKey).sort().join('+'):condKey(cand);
    if(seenTargets.has(tk))return;
    seenTargets.add(tk);candidates.push(cand);
  };
  if(batchUnit==='concepts'&&concepts.length>0){
    const coveredRefs=new Set(),coveredIds=new Set();
    for(const cn of concepts){
      const singleScope={concepts:[cn],conditionIds:[],mixConceptExemplars,includeRelated};
      const group=kbResolveScopeGroups({conditions},singleScope);
      group.forEach(c=>{coveredRefs.add(c);if(c&&c.id)coveredIds.add(c.id);});
      if(group.length===1)addCandidate(group[0]);
      else if(group.length>1){
        const desc=kbDescribeScopeSelection(group,singleScope);
        addCandidate({id:'mixed:'+group.map(c=>c.id||c.name||'').join('+'),name:desc.label,isMixed:true,mixMode,allowedNames:desc.allowedNames,scopeEntries:desc.entryNames,conditions:group});
      }
    }
    for(const c of resolvedConditions)if(!coveredRefs.has(c)&&!(c&&c.id&&coveredIds.has(c.id)))addCandidate(c);
  }else{
    for(const c of resolvedConditions)addCandidate(c);
  }
  const eligible=[],skipped=[],fOpts={...factOpts,allConditions:conditions};
  const exRaw=fOpts.excludeFactIds;
  const hasEx=!!(exRaw&&typeof exRaw!=='string'&&(typeof exRaw.size==='number'?exRaw.size>0:Array.isArray(exRaw)&&exRaw.length>0));
  const exTRaw=fOpts.excludeTopicKeys;
  const exTSet=exTRaw&&typeof exTRaw!=='string'&&typeof exTRaw[Symbol.iterator]==='function'?new Set([...exTRaw].map(x=>String(x||'').trim().toLowerCase()).filter(Boolean)):null;
  const hasTopicEx=!!(exTSet&&exTSet.size>0);
  const _tk=c=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(c):(c?((String(c.condition||c.name||c.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(c.entityKind?'::'+String(c.entityKind).trim().toLowerCase():'')):'');
  const minFreshAfterEx=Math.min(6,Math.max(1,stages*questionsPerStage));
  for(const cond of candidates){
    const facts=cond.isMixed?selectCaseFactsMulti(cond.conditions,fOpts):selectCaseFacts(cond,fOpts);
    const fresh=facts.filter(f=>!f.contextAnchor);
    if(!facts.length||!fresh.length){
      if(hasEx){
        const rawFacts=cond.isMixed?selectCaseFactsMulti(cond.conditions,{...fOpts,excludeFactIds:null,excludeTopicKeys:null}):selectCaseFacts(cond,{...fOpts,excludeFactIds:null});
        skipped.push({condition:cond,reason:rawFacts.length?'all facts already used in prior cases':'no facts at selected tiers'});
      }else skipped.push({condition:cond,reason:'no facts at selected tiers'});
      continue;
    }
    if(hasEx&&fresh.length<minFreshAfterEx){
      const rawFacts=cond.isMixed?selectCaseFactsMulti(cond.conditions,{...fOpts,excludeFactIds:null,excludeTopicKeys:null}):selectCaseFacts(cond,{...fOpts,excludeFactIds:null});
      if(rawFacts.length>fresh.length){
        skipped.push({condition:cond,reason:'already covered in prior cases ('+fresh.length+' unused fact(s) left)'});
        continue;
      }
    }
    const topicHit=hasTopicEx&&(cond.isMixed?(cond.conditions||[]).some(c=>exTSet.has(_tk(c))):exTSet.has(_tk(cond)));
    const untouched=!topicHit&&facts.length>0&&facts.every(f=>!f.contextAnchor)&&(!hasEx||((cond.isMixed?selectCaseFactsMulti(cond.conditions,{...fOpts,excludeFactIds:null,excludeTopicKeys:null}):selectCaseFacts(cond,{...fOpts,excludeFactIds:null})).length===fresh.length));
    eligible.push({condition:cond,facts,freshCount:fresh.length,untouched,sufficiency:caseFactSufficiency(facts,stages*questionsPerStage,includeTypes)});
  }
  // v22.5 (#7) + v23.2 (#2): always prioritize untouched topics ahead of previously-covered topics when history exclusions are active, and spread broad queues across the full KB breadth.
  let orderedEligible=eligible;
  if(eligible.length>maxBatch&&candidates.length>maxBatch*2&&typeof caseSpreadIndices==='function'){
    const spread=caseSpreadIndices(eligible.length);
    const spreadRank=new Map(spread.map((idx,r)=>[idx,r]));
    orderedEligible=eligible.map((item,idx)=>({item,spread:spreadRank.get(idx)??idx})).sort((a,b)=>
      ((b.item.untouched?1:0)-(a.item.untouched?1:0))||
      ((b.item.freshCount>=6?1:0)-(a.item.freshCount>=6?1:0))||
      (a.spread-b.spread)
    ).map(x=>x.item);
  }else if((hasEx||hasTopicEx)&&eligible.some(x=>x.untouched)&&eligible.some(x=>!x.untouched)){
    orderedEligible=eligible.map((item,idx)=>({item,idx})).sort((a,b)=>((b.item.untouched?1:0)-(a.item.untouched?1:0))||(a.idx-b.idx)).map(x=>x.item);
  }
  const targets=orderedEligible.slice(0,Math.max(1,maxBatch));
  return{targets,skipped,overflowCount:Math.max(0,orderedEligible.length-targets.length),totalEligible:orderedEligible.length};
}
// v22.4: dry-run multi-wave slicer for combined or large single-condition Case Studies so the UI can preview
// how many non-overlapping waves the remaining unused facts support before launching a dynamic sequential run.
function caseEstimateWavePlan({condition=null,conditions=[],factOpts={},includeTypes=null,stages=4,questionsPerStage=3,excludeFactIds=null,excludeTopicKeys=null,allowContextAnchors=true,requestedWaves=1,maxBatch=MAX_CASE_BATCH}={}){
  if(!condition)return{waves:0,maxUsefulWaves:0,totalEligible:0,unusedBefore:0,freshCounts:[],exhausted:true};
  const {includeTier2=true,includeTier3=false,includeBridge=false}=factOpts||{};
  const tierOk=f=>(includeBridge||f.clinicalLayer!=='bridge')&&(Number(f.tier)===1||(includeTier2&&Number(f.tier)===2)||(includeTier3&&Number(f.tier)===3));
  const entries=condition.isMixed&&Array.isArray(condition.conditions)?condition.conditions:[condition];
  const allScopeIds=new Set();
  for(const e of entries)for(const f of (e&&e.facts)||[])if(tierOk(f)&&f.id)allScopeIds.add(String(f.id).toLowerCase());
  const simEx=new Set(excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function'?[...excludeFactIds].map(x=>String(x||'').toLowerCase()):[]);
  const simTopics=new Set(excludeTopicKeys&&typeof excludeTopicKeys!=='string'&&typeof excludeTopicKeys[Symbol.iterator]==='function'?[...excludeTopicKeys].map(x=>String(x||'').trim().toLowerCase()).filter(Boolean):[]);
  const _tk=c=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(c):(c?((String(c.condition||c.name||c.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(c.entityKind?'::'+String(c.entityKind).trim().toLowerCase():'')):'');
  let unusedBefore=0;for(const id of allScopeIds)if(!simEx.has(id))unusedBefore++;
  const cap=Math.max(1,Math.min(maxBatch,requestedWaves==='auto'?maxBatch:(Math.floor(Number(requestedWaves))||1)));
  const minFreshWave2=Math.min(8,Math.max(1,stages*questionsPerStage));
  const freshCounts=[];
  const fOptsBase={...factOpts,allConditions:conditions,allowContextAnchors};
  for(let w=0;w<maxBatch;w++){
    const waveSlice=condition.isMixed&&entries.length>CASE_BROAD_MIX_THRESHOLD&&typeof caseSliceBroadMixedEntries==='function'?caseSliceBroadMixedEntries(entries,{...fOptsBase,excludeFactIds:simEx,excludeTopicKeys:simTopics}):null;
    const sel=condition.isMixed?selectCaseFactsMulti(waveSlice?waveSlice.entries:entries,{...fOptsBase,excludeFactIds:simEx,excludeTopicKeys:simTopics}):selectCaseFacts(condition,{...fOptsBase,excludeFactIds:simEx});
    const fresh=sel.filter(f=>!f.contextAnchor);
    if(!fresh.length||(w>0&&fresh.length<minFreshWave2))break;
    freshCounts.push(fresh.length);
    for(const f of fresh)simEx.add(String(f.id||'').toLowerCase());
    if(waveSlice&&Array.isArray(waveSlice.entries))for(const e of waveSlice.entries){const tk=_tk(e);if(tk)simTopics.add(tk);}
  }
  const maxUsefulWaves=freshCounts.length;
  const waves=requestedWaves==='auto'?maxUsefulWaves:Math.min(cap,maxUsefulWaves);
  return{waves,maxUsefulWaves,totalEligible:allScopeIds.size,unusedBefore,freshCounts:freshCounts.slice(0,waves),exhausted:maxUsefulWaves===0};
}
async function caseRunBatchQueue({targets=[],skipped=[],overflowCount=0,maxBatch=MAX_CASE_BATCH,runOne,isCancelled=()=>false,log=()=>{},onStatus=()=>{}}){
  for(const s of skipped)log('⚠ Skipped '+s.condition.name+': '+s.reason+'.','warn');
  if(overflowCount>0)log('ⓘ Batch capped at '+maxBatch+' cases ('+overflowCount+' additional entry/entries left out to protect API quota).','warn');
  const total=targets.length;
  let completedCount=0,halted='';
  // v21.10 (Phase 3): ensure onStatus(null) always runs in finally even if runOne throws unexpectedly.
  try{
    for(let i=0;i<total;i++){
      if(isCancelled()){halted='abort';break;}
      const t=targets[i];
      onStatus({done:i,total,currentName:t.condition.name});
      log((i>0?'\n':'')+'═══ Batch case '+(i+1)+' of '+total+': '+t.condition.name+' ═══','warn');
      const res=await runOne(t,i,total);
      if(res&&res.completed)completedCount++;
      if(isCancelled()||(res&&res.halted==='abort')){halted='abort';break;}
      if(res&&res.halted==='quota'){
        halted='quota';
        if(i+1<total)log('⚠ Batch queue stopped after case '+(i+1)+' of '+total+' due to API quota/rate limit. Completed cases remain in your Case Packet.','err');
        break;
      }
    }
  }finally{onStatus(null);}
  if(halted==='abort')log('Batch queue cancelled ('+completedCount+' of '+total+' case(s) completed and kept in packet).','warn');
  else if(!halted)log('═══ Batch complete: '+completedCount+' of '+total+' case(s) generated in packet. ═══',completedCount===total?'ok':'warn');
  return{completedCount,total,halted};
}
/* ── END CASE STUDY PURE HELPERS ── */


// ──── TOOL: Import to Gizmo (AI-driven chunked Anki → Gizmo.ai converter) ────
// v19.2: replaces the brittle local converter.py script (which rejected Concept::/Scope::/Trap:: tags,
// cloze ::hints, non-topic square brackets, and multi-column/HTML exports) with chunked Gemini formatting
// plus strict deterministic post-verification so zero cards are dropped, zero Back text is invented on
// empty-Extra cards, and only genuine Anki cloze targets stay inside [square brackets].
