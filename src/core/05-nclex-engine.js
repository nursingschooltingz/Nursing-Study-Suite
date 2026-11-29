const NCLEX_INLINE_PROMPT=`You are an expert nursing educator. From the following text chunk of an NCLEX-style review book, extract EVERY test question.\n\nFor EACH question, return a JSON object with:\n- "question": full question text with all choices\n- "correct_answer": correct answer letter and text\n- "rationale": full rationale\n- "priority_nursing_tip": any tip mentioned (or null)\n- "test_taking_strategy": strategy mentioned (or null)\n- "clinical_judgment_skill": CJ skill identified (or null)\n- "diseases_conditions": array of conditions referenced\n- "keywords": important nursing keywords\n\nThis chunk may overlap with a previous chunk. Do NOT return duplicates.\nReturn ONLY a valid JSON array. No markdown fences. If no questions found, return [].\n\nTEXT CHUNK:\n`;

const NCLEX_SPLIT_PROMPT=`You are an expert nursing educator. Below are NCLEX-style questions that have been PRE-MATCHED with their corresponding answers and rationales. The questions were originally on separate pages from their answers and have been paired by question number.\n\nFor EACH question+answer pair, return a JSON object with:\n- "question_number": original question number\n- "question": full question text with all choices\n- "correct_answer": correct answer letter and text\n- "rationale": full rationale\n- "priority_nursing_tip": any tip mentioned (or null)\n- "test_taking_strategy": strategy mentioned (or null)\n- "clinical_judgment_skill": CJ skill identified (or null)\n- "diseases_conditions": array of conditions referenced\n- "keywords": important nursing keywords\n\nReturn ONLY a valid JSON array. No markdown fences. If no valid pairs found, return [].\n\nPAIRED QUESTIONS AND ANSWERS:\n`;

const NCLEX_AI_PAIR_PROMPT=`You are a text-matching assistant. Below are two sections from a nursing test book:\n1. QUESTIONS section - contains numbered test questions\n2. ANSWERS section - contains numbered answers and rationales\n\nMatch each question number with its answer. Return a JSON array where each object has:\n- "number": question number (integer)\n- "question": full question text with all choices\n- "answer": full answer text with rationale\n\nReturn ONLY a valid JSON array. No markdown.\n\nQUESTIONS SECTION:\n`;

function nclexChunkText(text,size,overlap){
  // v15 + v21.10 (Phase 6 L7): coerce null/undefined to '' before reading .length; hard clamps guarantee stride >= 1.
  text=String(text||'');
  size=Math.max(500,Number(size)||0);
  overlap=Math.max(0,Math.min(Number(overlap)||0,size-1));
  const chunks=[];let i=0;
  // v16.7: newline shortening changed the chunk end but not the old fixed stride, leaving source gaps.
  while(i<text.length){
    let end=Math.min(i+size,text.length);
    if(end<text.length){const nl=text.lastIndexOf('\n',end-1);if(nl>i+size*0.5)end=nl+1;}
    chunks.push(text.slice(i,end));if(end===text.length)break;
    // Keep overlap and bounded forward progress relative to this actual chunk, never beyond its end.
    i=Math.max(i+Math.max(1,Math.floor((end-i)*0.3)),end-overlap);
  }
  return chunks;
}

// v15: full-text key — the 120-char prefix collapsed distinct long stems (same fix Anki got).
// v15.14: lifted so the batch dedup and the incremental accumulator cannot drift apart.
function nclexKey(q){return String(q&&q.question||'').replace(/\s+/g,' ').trim().toLowerCase();}
// v15.14: incremental form. Callers keep one Set for the whole run instead of rebuilding it
// per chunk over everything collected so far. Mutates and returns allQ.
// v16.9: the model returns this optional field as a bare string often enough to matter, and
// every consumer calls an array method on it - the expanded card render (.map), the disease
// filter (.some) and the Markdown export (.join) all threw. Normalize once, at admission.
function nclexConditions(value){
  if(Array.isArray(value))return value.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim());
  return typeof value==='string'&&value.trim()?[value.trim()]:[];
}
// v17.4: admission checked only that q.question was truthy, so an object-valued question or answer from a
// malformed provider item reached the disease filter and the card renderer and crashed the tool, which
// remounts and loses every question already extracted. Each record is rebuilt from the fields the tool
// reads: the question must be nonempty text; the other text fields keep strings (numbers and booleans are
// spelled out) and drop anything else; every field is bounded. Malformed records are counted on the run
// tracker with a short raw sample, never rendered.
const NCLEX_RECORD_TEXT_FIELDS=Object.freeze(['correct_answer','rationale','priority_nursing_tip','test_taking_strategy','clinical_judgment_skill']);
const NCLEX_RECORD_FIELD_MAX=20000;
function nclexAdmitRecord(q){
  if(!q||typeof q!=='object'||Array.isArray(q)||typeof q.question!=='string'||!q.question.trim())return null;
  const text=v=>typeof v==='string'?v.slice(0,NCLEX_RECORD_FIELD_MAX):(typeof v==='number'&&Number.isFinite(v))||typeof v==='boolean'?String(v):'';
  const out={question:q.question.slice(0,NCLEX_RECORD_FIELD_MAX)};
  // v19.0 + v21.10 (Phase 3): trim whitespace-only rationale too so overlap backfill is never blocked by blank rationales.
  for(const f of NCLEX_RECORD_TEXT_FIELDS){const v=text(q[f]);if(v){const norm=f==='rationale'?v.trim():v.replace(/\s*\r?\n\s*/g,' ').trim();if(norm)out[f]=norm;}}
  out.diseases_conditions=nclexConditions(q.diseases_conditions);
  // v19.0: also parse string question numbers like "Q12" or "#12" returned by the model.
  const rawNum=q.question_number,num=typeof rawNum==='number'?rawNum:typeof rawNum==='string'&&rawNum.trim()?(Number.isFinite(Number(rawNum))?Number(rawNum):/^(?:q(?:uestion)?\s*#?\s*|#\s*)\d+\b/i.test(rawNum.trim())?Number(rawNum.match(/\d+/)[0]):NaN):NaN;
  if(Number.isFinite(num))out.question_number=num;
  if(q.options_repaired===true)out.options_repaired=true;
  if(q.answer_unmatched===true)out.answer_unmatched=true; // v17.15 (review M14)
  if(typeof q.id==='string'&&q.id)out.id=q.id;
  return out;
}
// v20.2: WeakMap index per target array makes duplicate/overlap lookup O(1) while preserving seen Set signature.
const _nclexIndexByArray=new WeakMap();
function nclexAccumulate(seen,allQ,incoming,track){
  let idxMap=_nclexIndexByArray.get(allQ);
  if(!idxMap){idxMap=new Map();for(let i=0;i<allQ.length;i++){const x=allQ[i];if(x&&x.question)idxMap.set(nclexKey(x),i);}_nclexIndexByArray.set(allQ,idxMap);}
  for(const q of incoming||[]){
    const rec=nclexAdmitRecord(q);
    if(!rec){if(track){track.malformed=(track.malformed||0)+1;let sample;try{sample=JSON.stringify(q);}catch(e){sample=String(q);}if((track.samples||(track.samples=[])).length<3)track.samples.push(String(sample).slice(0,200));}continue;}
    const k=nclexKey(rec);
    // v17.15 (review M15): chunk overlap extracts a boundary question twice, and the first copy can lack its answer; the
    // complete later copy was discarded and the exports printed "undefined". Missing fields are now filled from the later
    // copy; a field the first copy has is never overwritten.
    if(seen.has(k)){
      let at=idxMap.has(k)?idxMap.get(k):-1;
      if(at<0||at>=allQ.length||!allQ[at]||nclexKey(allQ[at])!==k){at=allQ.findIndex(x=>x&&nclexKey(x)===k);if(at>=0)idxMap.set(k,at);}
      const prev=at<0?null:allQ[at];
      // v19.0: allow a matched later copy to replace an earlier answer_unmatched placeholder, propagate answer_unmatched when filling an empty answer from an unmatched record, and fill empty diseases_conditions.
      const replaceUnmatched=Boolean(prev&&prev.answer_unmatched&&!rec.answer_unmatched&&rec.correct_answer);
      const fill=prev?NCLEX_RECORD_TEXT_FIELDS.filter(fl=>(!prev[fl]||(replaceUnmatched&&(fl==='correct_answer'||fl==='rationale')))&&rec[fl]):[];
      const condFill=Boolean(prev&&!(prev.diseases_conditions&&prev.diseases_conditions.length)&&rec.diseases_conditions&&rec.diseases_conditions.length);
      if(fill.length||condFill){const next={...prev};for(const fl of fill)next[fl]=rec[fl];if(condFill)next.diseases_conditions=rec.diseases_conditions;if(fill.includes('correct_answer')||replaceUnmatched){if(rec.answer_unmatched)next.answer_unmatched=true;else delete next.answer_unmatched;}allQ[at]=next;}continue;}
    seen.add(k);idxMap.set(k,allQ.length);allQ.push(rec);
  }
  if(track)track.questions=allQ.length;
  return allQ;
}
// v17.4: the extractor reported "Done" after swallowed chunk failures and after a cancel, and its exports
// carried no trace of either. The tracker records what was attempted; the summary is derived from it, shown
// in the results view and written into every export.
function nclexNewTrack(){return {attempted:0,succeeded:0,failed:[],malformed:0,samples:[],notes:[],questions:0,cancelled:false,stopped:'',review:0};}
function nclexRunSummary(track){
  const t=track||{},failed=Array.isArray(t.failed)?t.failed.map(String):[],attempted=Math.max(0,t.attempted|0),succeeded=Math.max(0,t.succeeded|0),malformed=Math.max(0,t.malformed|0);
  const status=t.cancelled?'cancelled':t.stopped?'stopped':attempted&&!succeeded?'failed':failed.length||t.review>0?'partial':attempted?'complete':'empty'; // v17.15: a pairing that needs review is not complete
  const label={complete:'Complete',partial:'Incomplete',failed:'Failed',cancelled:'Cancelled',stopped:'Stopped',empty:'Nothing extracted'}[status];
  const parts=[attempted?`${succeeded} of ${attempted} extraction request${attempted===1?'':'s'} succeeded`:'no extraction request was sent'];
  if(failed.length)parts.push(`failed: ${failed.join(', ')}`);
  if(malformed)parts.push(`${malformed} malformed record${malformed===1?'':'s'} skipped`);
  for(const note of Array.isArray(t.notes)?t.notes:[])parts.push(String(note));
  if(t.cancelled)parts.push('cancelled before the remaining requests were sent');
  else if(t.stopped)parts.push('the remaining requests were not sent');
  const detail=parts.join('; ')+'.';
  return {status,label,attempted,succeeded,failed,malformed,questions:Math.max(0,t.questions|0),cancelled:!!t.cancelled,stopped:String(t.stopped||''),detail,headline:label+': '+detail,exportLine:label+': '+detail+(t.stopped?' Reason: '+String(t.stopped):'')};
}
function nclexSummaryLine(summary){return summary?'Extraction status: '+summary.exportLine:'';}

// Split-mode: extract text from specific page ranges
// v15.8 moved this onto the shared pdfLayoutText. v15.14 moves the walk itself: this used
// to check the abort signal but never call page.cleanup(), so a long range held every page's
// operator list until the run finished.
async function nclexExtractPageRange(file,startPage,endPage,signal){
  const out=[];
  await pdfWalkPages(file,{signal,from:startPage,to:endPage,onPage:t=>{out.push(t);}});
  return out.length?out.join('\n\n')+'\n\n':'';
}

// Multi-pattern question number detection
// v15.15: answer CHOICES are numbered too, and every one of them used to be read as a
// question start. On Davis-style text - stem "1.", then choices "1." "2." "3." "4." - the
// slice for question 1 ended at its OWN first choice. Item 1 was therefore the stem alone,
// items 2-4 were single choice lines masquerading as questions, and questions 2 and 3
// disappeared outright because their numbers had already been claimed by question 1's
// choices. That is the reported "extractions only capture the question stem" bug, and it was
// also silently deleting most of the section.
//
// The discriminator is SPACING, not the numbers themselves: a choice run ascends 1,2,3(,4,5)
// with a line between entries, while question starts sit a whole question block apart. Three
// guards keep a genuine question list from being eaten, and a run is dropped only when all
// three hold: it must be preceded by something (so a section whose questions genuinely begin
// at 1 keeps its first question), it may not exceed NCLEX_OPTION_RUN_MAX entries (a
// 20-question list is not a choice list), and the question sequence must RESUME afterwards -
// the number following a run continues from the number preceding it.
const NCLEX_OPTION_GAP=400;    // max chars between two entries of one choice run
const NCLEX_OPTION_RUN_MIN=3;  // shortest choice list worth trusting
const NCLEX_OPTION_RUN_MAX=6;  // longest realistic choice list (select-all tops out near 6)
// v17.15 (review H4): true when a new choice run (1, 2, 3...) starts at position k.
function nclexStartsRun(p,k){let n=0;while(k+n<p.length&&n<NCLEX_OPTION_RUN_MIN&&p[k+n].num===n+1&&(n===0||p[k+n].index-p[k+n-1].index<=NCLEX_OPTION_GAP))n++;return n>=NCLEX_OPTION_RUN_MIN;}
function nclexDropOptionRuns(positions){
  if(positions.length<NCLEX_OPTION_RUN_MIN+1)return positions;
  const runs=[];
  for(let i=1;i<positions.length;i++){
    if(positions[i].num!==1)continue;
    let j=i;
    while(j+1<positions.length&&j-i+1<NCLEX_OPTION_RUN_MAX&&positions[j+1].num===positions[j].num+1&&positions[j+1].index-positions[j].index<=NCLEX_OPTION_GAP)j++;
    // v17.15 (review H4) + v21.10 (Phase 3): stop before a trailing next-question number (even at EOF when earlier confirmed option runs share length j-i).
    const prevRunLen=runs.length?runs[runs.length-1].j-runs[runs.length-1].i+1:0;
    if(j-i>=NCLEX_OPTION_RUN_MIN&&positions[j].num===positions[i-1].num+1&&(nclexStartsRun(positions,j+1)||(j+1<positions.length&&positions[j+1].num===positions[j].num+1)||(j+1===positions.length&&prevRunLen===j-i)))j--;
    if(j-i+1>=NCLEX_OPTION_RUN_MIN){runs.push({i,j});i=j;}
  }
  if(!runs.length)return positions;
  // v21.10 (Phase 3): evaluate resuming per run so one confirmed numbered-choice run never deletes an unrelated 3-6 question chapter later in the PDF.
  const confirmed=[];
  for(const r of runs){
    const resumesHere=r.j+1<positions.length&&positions[r.j+1].num===positions[r.i-1].num+1;
    const prevConfirmed=confirmed[confirmed.length-1];
    const terminalFollow=r.j+1===positions.length&&!!prevConfirmed&&prevConfirmed.j===r.i-2;
    if(resumesHere||terminalFollow)confirmed.push(r);
  }
  if(!confirmed.length)return positions;
  const drop=new Set();for(const r of confirmed)for(let k=r.i;k<=r.j;k++)drop.add(k);
  const kept=positions.filter((_,i)=>!drop.has(i));
  return kept.length?kept:positions; // never filter a section down to nothing
}
// v15.15: the slice loop was duplicated between the pattern sweep and the loose fallback, so
// the fix above would otherwise have had to be written twice to hold in both.
// v17.15 (review H5): a slice whose number was already used was thrown away, so a second chapter whose numbering
// restarts at 1 vanished (the run still said Complete) and a wrapped line starting "7." cut a question short with
// its real text lost. A repeated number's text now stays with the item before it, and the repeats are reported
// (the non-enumerable "repeated" list) so the run is marked for review instead of complete.
function nclexSliceByQNum(text,positions){
  const items={},repeated=[];let last=null;
  for(let i=0;i<positions.length;i++){
    const start=positions[i].index,end=i+1<positions.length?positions[i+1].index:text.length,num=positions[i].num,slice=text.slice(start,end).trim();
    if(!items[num]){items[num]=slice;last=num;}else{repeated.push(num);if(last!==null)items[last]+='\n'+slice;}
  }
  Object.defineProperty(items,'repeated',{value:repeated});
  return items;
}
function nclexSplitByQNum(text){
  // v18.0 (review L17): the line prefix was \s*, which crosses newlines, so every blank line re-scanned the whole
  // whitespace run after it (100k blank characters took 14 s). The prefix now stays on its own line.
  const BARE=[/(?:^|\n)[^\S\n]*(\d{1,4})\s*\.\s/g,/(?:^|\n)[^\S\n]*(\d{1,4})\)\s/g];
  const EXPLICIT=[/(?:^|\n)[^\S\n]*Q(?:uestion)?\s*#?\s*(\d{1,4})[.):;\s]/gi,/(?:^|\n)[^\S\n]*#\s*(\d{1,4})[.):;\s]/g,/(?:^|\n)[^\S\n]*\[(\d{1,4})\]/g];
  const scan=bp=>{const pattern=new RegExp(bp.source,bp.flags);const positions=[];let m;
    while((m=pattern.exec(text))!==null){const num=parseInt(m[1]);if(num>0&&num<5000)positions.push({num,index:m.index});}
    return positions;};
  let bestItems={},bestCount=0,explicitBest=null;
  for(const bp of [...BARE,...EXPLICIT]){
    const positions=scan(bp);
    const items=nclexSliceByQNum(text,nclexDropOptionRuns(positions));
    const count=Object.keys(items).length;if(count>bestCount){bestItems=items;bestCount=count;}
    if(EXPLICIT.includes(bp)&&count>(explicitBest?explicitBest.count:0))explicitBest={items,count,heads:positions.slice().sort((a,b)=>a.index-b.index)};
  }
  // v16.9: "Question 1:" blocks whose CHOICES are numbered 1-4 produced more bare matches than
  // headings, so the split returned the first question's choices as the questions and dropped
  // the rest - and three plausible matches then bypassed the AI pairing fallback. An explicit
  // marker wins only when every bare number sits inside one heading's block as a choice run,
  // so a book that numbers most questions bare and only labels a few still uses the bare count.
  if(explicitBest&&explicitBest.count>=2&&explicitBest.count<bestCount){
    const heads=explicitBest.heads;
    const containedChoices=BARE.every(bp=>{
      const positions=scan(bp);
      if(!positions.length)return true;
      if(positions.some(p=>p.index<heads[0].index))return false;
      return heads.every((h,i)=>{
        const end=i+1<heads.length?heads[i+1].index:text.length;
        return positions.filter(p=>p.index>h.index&&p.index<end).length<=NCLEX_OPTION_RUN_MAX;
      });
    });
    if(containedChoices){bestItems=explicitBest.items;bestCount=explicitBest.count;}
  }
  // Loose fallback
  if(bestCount<3){
    // v21.10 (Phase 3): require whitespace or EOL after [.):] so line-initial decimals ("1.5 mg") and timestamps ("08:00") do not split as question numbers.
    const loose=/(?:^|\n)[ \t]{0,5}(\d{1,4})[ \t]{0,3}[.):](?=\s|$)/g;const positions=[];let m;
    while((m=loose.exec(text))!==null){const num=parseInt(m[1]);if(num>0&&num<5000)positions.push({num,index:m.index});}
    const items=nclexSliceByQNum(text,nclexDropOptionRuns(positions));
    if(Object.keys(items).length>bestCount){bestItems=items;bestCount=Object.keys(items).length;}
  }
  return bestItems;
}

// v15.15: deterministic stem/choice split. Both extraction modes ask the model for "full
// question text with all choices", and the choices come back as free text inside `question` -
// so nothing downstream could render them as a list, and nothing could NOTICE when they were
// missing. This reads them back out with no second API call.
//
// The run must ASCEND from 1 (or from a), which is what stops a numbered list inside the stem
// - "Vitals: 1. HR 110 2. BP 88/50" - from being taken for the choice list: the real choices
// further down form the longer run, and the longest run wins (latest wins on a tie).
// v16.7: a sixth lettered SATA option was folded into E because the marker stopped at E.
const NCLEX_OPTION_MARK=/(?:^|\n|\s)\(?([1-9]|[a-fA-F])[.)]\s+/g;
const NCLEX_OPT_NOUN_RE=/\b(?:vitamins?|hepatitis|hep|types?|groups?|class(?:es)?|factors?|stages?|grades?|schedules?|categor(?:y|ies)|phases?|steps?|parts?|levels?|zones?|plans?|leads?|blood|strep)[ \t]+$/i;
function nclexOptionRank(lab){return /[0-9]/.test(lab)?parseInt(lab,10):lab.toLowerCase().charCodeAt(0)-96;}
function nclexSplitStemOptions(text){
  const s=String(text||'');
  const marks=[];const re=new RegExp(NCLEX_OPTION_MARK.source,'g');let m;
  while((m=re.exec(s))!==null){
    // v16.9 + v21.10 (Phase 3): read lineStart from prefix and skip clinical noun + letter ("vitamin D. ", "hepatitis B. ") false option splits.
    const from=m.index+(/^[\n\s]/.test(m[0])?1:0),nl=s.lastIndexOf('\n',from-1);
    const lineStart=from===0||/^[ \t]*$/.test(s.slice(nl+1,from));
    if(!lineStart&&/[a-fA-F]/.test(m[1])&&NCLEX_OPT_NOUN_RE.test(s.slice(Math.max(0,from-24),from))){
      re.lastIndex=m.index+m[0].replace(/\s+$/,'').length;
      continue;
    }
    marks.push({label:m[1],rank:nclexOptionRank(m[1]),numeric:/[0-9]/.test(m[1]),at:m.index+m[0].length,from,lineStart});
    // v18.0 (review L20): m[0] ends with the whitespace after the label, which is also the boundary the next mark
    // needs, so a choice ending "101.3 F." hid the "B." right after it. The scan now resumes just after the "." or ")".
    re.lastIndex=m.index+m[0].replace(/\s+$/,'').length; // adjacent marks must not swallow one another
  }
  // v16.9 + v21.10 (Phase 3): scan same-class pools first, plus an inline-A followed by line-start B..F hybrid pool when PDF wrapping places A on the stem's final line.
  let best=null,bestPool=null;
  const lineMarks=marks.filter(x=>x.lineStart),inlineMarks=marks.filter(x=>!x.lineStart);
  const pools=[lineMarks,inlineMarks];
  if(inlineMarks.some(x=>x.rank===1)&&lineMarks.some(x=>x.rank===2)){
    pools.push(marks.filter(x=>x.lineStart||x.rank===1));
  }
  for(const pool of pools){
    for(let i=0;i<pool.length;i++){
      if(pool[i].rank!==1)continue;
      if(pool===pools[2]&&pool[i].lineStart)continue;
      const run=[i];
      for(let k=i+1;k<pool.length;k++){
        if(pool===pools[2]&&!pool[k].lineStart)continue;
        const want=pool[run[run.length-1]].rank+1;
        if(pool[k].rank===want&&pool[k].numeric===pool[i].numeric)run.push(k);
        else if(pool[k].numeric===pool[i].numeric&&pool[k].rank<=want)break;
      }
      const len=run.length;
      if(len>=NCLEX_OPTION_RUN_MIN&&(!best||len>best.len||(len===best.len&&pool[i].from>best.start))){best={run,len,start:pool[i].from};bestPool=pool;}
    }
  }
  if(!best)return{stem:s.trim(),options:[]};
  const options=best.run.map((k,n)=>{
    const end=n+1<best.run.length?bestPool[best.run[n+1]].from:s.length;
    return{label:bestPool[k].label,text:s.slice(bestPool[k].at,end).trim().replace(/\s+/g,' ')};
  });
  return{stem:s.slice(0,best.start).trim(),options};
}
// v15.15: split-mode repair. `pairs` still holds the VERBATIM page text for each question,
// choices included, so when the model hands back a bare stem the choices can be put back from
// the page rather than cost another call - and nothing is invented, because the text is the
// book's own bytes. Inline mode has no equivalent source to repair from: there the model
// itself decides where a question begins, so the chunk overlap is what covers a split.
// v21.10 (Phase 6 L2): shared stem-number normalizer for nclexRepairOptions and nclexMergePairs.
function nclexStripStemPrefix(v){return String(v||'').replace(/\s+/g,' ').trim().toLowerCase().replace(/^(?:(?:question|q)\s*#?\s*\d{1,4}\s*[.):;]|(?:question|q)\s+\d{1,4}(?=\s)|#\s*\d{1,4}\s*[.):;]?|\[\d{1,4}\]|\d{1,4}\s*[.):](?=\s|$))\s*/,'');}
function nclexRepairOptions(item,sourceText){
  if(!item||typeof item.question!=='string'||!item.question.trim())return item; // v17.4: a non-string question is left for admission to reject
  if(nclexSplitStemOptions(item.question).options.length)return item;
  const src=nclexSplitStemOptions(String(sourceText||''));
  if(!src.options.length)return item;
  // v18.0 (review L21) + v21.10 (Phase 6 L2/L7): share nclexStripStemPrefix with nclexMergePairs and require >=5 chars (or exact match) so 1-char stems never false-match unrelated items.
  const a=nclexStripStemPrefix(item.question),b=nclexStripStemPrefix(src.stem);
  if(!a||!b||(a!==b&&(Math.min(a.length,b.length)<5||(!a.startsWith(b.slice(0,40))&&!b.startsWith(a.slice(0,40))))))return item;
  return{...item,question:item.question.trim()+'\n'+src.options.map(o=>o.label+'. '+o.text).join('\n'),options_repaired:true};
}

function nclexPairQA(qText,aText){
  const questions=nclexSplitByQNum(qText),answers=nclexSplitByQNum(aText);
  const pairs=Object.keys(questions).map(Number).sort((a,b)=>a-b).map(num=>({number:num,question:questions[num]||'',answer:answers[num]||'',matched:!!answers[num]}));
  pairs.repeated=[...new Set([...(questions.repeated||[]),...(answers.repeated||[])])].sort((a,b)=>a-b); // v17.15 (H5)
  return pairs;
}
// v17.4: the AI pairing fallback replaced the regex pairing outright when it found more questions and only
// filled answers when it found the same number or fewer, so questions found by one pass and not the other
// vanished. Merge by question number instead: the page text and matched answers already in hand are kept,
// missing answers are filled from the model, questions only the model found are appended, and a number whose
// two texts clearly differ is counted so the log can ask for a numbering check rather than choosing silently.
function nclexMergePairs(regexPairs,aiRows){
  // v18.0 (review L19) + v21.10 (Phase 3) + v24.0: parse "Q12"/"#12" string numbers and assign unique synthetic keys for unnumbered rows (n <= 0) so multiple unnumbered AI-paired questions never collapse onto key 0.
  const parseNum=raw=>{if(typeof raw==='number'&&Number.isFinite(raw))return raw;const s=String(raw||'').trim();if(!s)return 0;if(Number.isFinite(Number(s)))return Number(s);const m=s.match(/^(?:q(?:uestion)?\s*#?\s*|#\s*)(\d+)\b/i);return m?Number(m[1]):0;};
  const byNum=new Map();
  let filled=0,added=0,collisions=0,unnumKeySeq=0;
  for(const p of regexPairs||[])if(p&&p.question){
    const pn=parseNum(p.number);
    const pk=pn>0?pn:('unnum-'+(++unnumKeySeq));
    byNum.set(pk,{...p,number:pn});
  }
  for(const r of aiRows||[]){
    if(!r||!String(r.question||'').trim())continue;
    const n=parseNum(r.number);
    const k=n>0?n:('unnum-'+(++unnumKeySeq));
    const prev=n>0?byNum.get(k):undefined;
    if(!prev){byNum.set(k,{number:n,question:String(r.question),answer:String(r.answer||''),matched:!!r.answer});added++;continue;}
    const a=nclexStripStemPrefix(prev.question),b=nclexStripStemPrefix(r.question);
    if(a&&b&&a!==b&&(Math.min(a.length,b.length)<5||(!a.startsWith(b.slice(0,40))&&!b.startsWith(a.slice(0,40)))))collisions++;
    if(!prev.matched&&r.answer){prev.answer=String(r.answer);prev.matched=true;filled++;}
  }
  return {pairs:[...byNum.values()].sort((x,y)=>x.number-y.number),filled,added,collisions};
}

// v15.14: hard clamp on the stride, the same fix v15 made for nclexChunkText and missed
// here. A cleared "Questions per batch" field yields Number('')===0, and i+=0 is an INFINITE
// loop pushing empty arrays until the tab dies — taking all six tools' unsaved state with it,
// since they share one mount. A typed letter yields NaN, where i+=NaN exits immediately and
// silently produces ZERO batches, so the run reports success and extracts nothing. The input
// is clamped too; this is the half that does not depend on caller discipline.
function nclexBatchPairs(pairs,batchSize=8){
  const n=Math.max(1,Math.floor(Number(batchSize)||8));
  const batches=[];for(let i=0;i<pairs.length;i+=n)batches.push(pairs.slice(i,i+n));return batches;
}
function nclexPairsToText(pairs){return pairs.map(p=>{let s=`── Question #${p.number} ──\n${p.question}\n`;if(p.answer)s+=`\n── Answer #${p.number} ──\n${p.answer}\n`;return s;}).join('\n\n');}
// v21.8: inspect PDF outline bookmarks on Digital Library (concept sort) Q-bank slices (Davis Success x6, Saunders Q&A 9e, LaCharity PDA)
// so 05 · NCLEX Extractor automatically switches to Split Q&A mode and populates exact Question vs. Answer/Rationale page spans on drop.
function nclexMatchSplitTocSpans(flatNodes,numPages){
  const total=Math.max(1,Math.floor(Number(numPages))||1);
  if(!Array.isArray(flatNodes)||flatNodes.length<2)return null;
  // v21.10 (Phase 3): require finite startPage values and locate an Answers/Rationales bookmark strictly AFTER Questions (ignoring front-matter "Answers" guides).
  const valid=flatNodes.filter(n=>n&&Number.isFinite(n.startPage)&&n.startPage>=1);
  const top=valid.filter(n=>n.depth===0);
  const pool=top.length>=2?top:valid;
  const qNode=pool.find(n=>/\b(?:questions?|case\s+study\s*(?:&|and)\s*questions?)\b/i.test(n.title||'')&&!/\b(?:answers?|rationales?)\b/i.test(n.title||''));
  if(!qNode)return null;
  const aNode=pool.find(n=>n.startPage>qNode.startPage&&/\b(?:answers?|rationales?)\b/i.test(n.title||''))||valid.find(n=>n.startPage>qNode.startPage&&/\b(?:answers?|rationales?)\b/i.test(n.title||''));
  if(!aNode)return null;
  const qEnd=Math.max(qNode.startPage,Math.min(Number.isFinite(qNode.endPage)?qNode.endPage:aNode.startPage-1,aNode.startPage-1));
  const aEnd=Math.max(aNode.startPage,Math.min(total,Number.isFinite(aNode.endPage)?aNode.endPage:total));
  return{qRanges:[{start:qNode.startPage,end:qEnd}],aRanges:[{start:aNode.startPage,end:aEnd}],qTitle:qNode.title,aTitle:aNode.title};
}
async function nclexInspectPdfSplitLayout(file){
  const pdf=await getPdfDoc(file);
  const numPages=pdf.numPages;
  let split=null;
  try{
    const outline=await pdf.getOutline();
    if(Array.isArray(outline)&&outline.length>=1){
      // v21.10 (Phase 3): inspect up to 200 bookmarks across depth 0-1 so chapters nested under a wrapper outline node or beyond index 20 still auto-seed split Q&A ranges.
      let seen=0;
      const walk=async(items,depth)=>{
        const out=[];
        for(const it of items||[]){
          if(seen>=200)break;
          seen++;
          const page=await kbResolvePdfDestPage(pdf,it?.dest);
          const children=depth<1&&Array.isArray(it?.items)&&it.items.length?await walk(it.items,depth+1):[];
          out.push({title:it?.title||'',page,items:children});
        }
        return out;
      };
      const resolved=await walk(outline,0);
      const tree=kbBuildTocTree(resolved,numPages,null);
      split=nclexMatchSplitTocSpans(tree.flat,numPages);
    }
  }catch(e){}
  const qbank=typeof kbDetectConceptSortQBank==='function'?kbDetectConceptSortQBank(file?.name||''):null;
  return{numPages,split,qbank};
}
function nclexSeedPdfRanges(file,{isStale,firstFileRef,id,setPageCount,setIRanges,setMode,setQRanges,setARanges,setSplitAutoNote}){
  nclexInspectPdfSplitLayout(file).then(info=>{
    if(isStale())return;
    const n=Math.max(1,Number(info.numPages)||1);
    setPageCount(info.numPages);
    if(firstFileRef.current!==id){
      firstFileRef.current=id;
      setIRanges([{start:1,end:n}]);
      if(info.split){
        setMode('split');setQRanges(info.split.qRanges);setARanges(info.split.aRanges);
        const qR=info.split.qRanges[0],aR=info.split.aRanges[0];
        setSplitAutoNote((info.qbank?.label?info.qbank.label+' · ':'')+'Auto-filled from PDF bookmarks: Questions pp. '+qR.start+'–'+qR.end+' · Answers pp. '+aR.start+'–'+aR.end);
      }else{
        // v21.10 (Phase 3): clamp aRanges start to n on 1-page PDFs so aRanges is never inverted ({start:2, end:1}).
        const mid=Math.ceil(n/2);setQRanges([{start:1,end:mid}]);setARanges([{start:Math.min(n,mid+1),end:n}]);
        if(info.qbank?.isQBank){setMode('split');setSplitAutoNote(info.qbank.label+' detected — verify Question vs. Answer page ranges below.');}
        else setSplitAutoNote('');
      }
    }
  }).catch(()=>{if(!isStale()){setPageCount(null);setSplitAutoNote('');}});
}
/* ── END NCLEX EXTRACTOR PURE HELPERS ── */


// ──── TOOL: NCLEX to Anki ────
// v17.9: the three stand-alone converters (nclex2anki.py, img2anki.py, extract2anki.py) were
// separate Python scripts run outside the suite. They are ported here unchanged in behavior so
// everything runs from one file: same card layout, same Anki header, same NeedsReview checks and
// the same GUIDs, so a file made here and one made by the scripts update the same notes.
// Shared helpers first; each converter keeps its own prefix (n2a / i2a / x2a).

// Python's \s (str.isspace) also covers \x1c-\x1f and \x85, which JavaScript's \s does not. The
// GUID basis joins fields with \x1f and relies on it collapsing to a space, so GUIDs only match
// the scripts' when this class is used.
const N2A_PY_WS='\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const N2A_PY_WS_RUN=new RegExp('['+N2A_PY_WS+']+','g');
const N2A_PY_WS_EDGE=new RegExp('^['+N2A_PY_WS+']+|['+N2A_PY_WS+']+$','g');
function n2aPyStrip(s){return String(s).replace(N2A_PY_WS_EDGE,'');}
// v18.0 (review L26): JavaScript's trim() and \s also remove U+FEFF, which Python's str.strip() and re \s keep, so
// a stem or choice holding one hashed to a different GUID than the scripts'. Text that feeds a GUID is now trimmed
// with JavaScript's whitespace less U+FEFF; everything else about the trim is unchanged.
function n2aTrim(s){s=String(s);let a=0,b=s.length;const ws=c=>c!=='\uFEFF'&&/\s/.test(c);while(a<b&&ws(s[a]))a++;while(b>a&&ws(s[b-1]))b--;return s.slice(a,b);}
// Python str.strip(chars).
function n2aStripChars(s,chars){let a=0,b=s.length;while(a<b&&chars.includes(s[a]))a++;while(b>a&&chars.includes(s[b-1]))b--;return s.slice(a,b);}
// Python repr() of a short string, for the warning text the scripts print.
function n2aRepr(s){s=String(s);const q=s.includes("'")&&!s.includes('"')?'"':"'";return q+s.replace(/\\/g,'\\\\').replace(q==="'"?/'/g:/"/g,'\\'+q).replace(/\n/g,'\\n').replace(/\t/g,'\\t')+q;}
// Synchronous SHA-1 so card building stays synchronous and needs no secure context. GUIDs are
// "n2a"/"x2a" + the first 20 hex digits, exactly as the scripts compute them.
function n2aSha1Hex(str){
  const bytes=new TextEncoder().encode(str),len=bytes.length,words=((len+8)>>6)+1,W=new Uint32Array(words*16);
  for(let i=0;i<len;i++)W[i>>2]|=bytes[i]<<(24-(i&3)*8);
  W[len>>2]|=0x80<<(24-(len&3)*8);W[words*16-1]=len*8;W[words*16-2]=Math.floor(len/0x20000000);
  let h0=0x67452301,h1=0xEFCDAB89,h2=0x98BADCFE,h3=0x10325476,h4=0xC3D2E1F0;const w=new Uint32Array(80);
  const rol=(x,n)=>(x<<n)|(x>>>(32-n));
  for(let b=0;b<W.length;b+=16){
    for(let t=0;t<16;t++)w[t]=W[b+t];
    for(let t=16;t<80;t++)w[t]=rol(w[t-3]^w[t-8]^w[t-14]^w[t-16],1);
    let a=h0,bb=h1,c=h2,d=h3,e=h4;
    for(let t=0;t<80;t++){
      const f=t<20?((bb&c)|(~bb&d)):t<40?(bb^c^d):t<60?((bb&c)|(bb&d)|(c&d)):(bb^c^d);
      const k=t<20?0x5A827999:t<40?0x6ED9EBA1:t<60?0x8F1BBCDC:0xCA62C1D6;
      const tmp=(rol(a,5)+f+e+k+w[t])>>>0;e=d;d=c;c=rol(bb,30)>>>0;bb=a;a=tmp;
    }
    h0=(h0+a)>>>0;h1=(h1+bb)>>>0;h2=(h2+c)>>>0;h3=(h3+d)>>>0;h4=(h4+e)>>>0;
  }
  return [h0,h1,h2,h3,h4].map(x=>x.toString(16).padStart(8,'0')).join('');
}
function n2aGuidBasis(basis){return n2aPyStrip(basis.toLowerCase().replace(N2A_PY_WS_RUN,' '));}
// html.escape(quote=True), then the scripts' newline and tab handling.
// v18.0 (review L25): only \n became <br>, so a \r from a Gemini transcript stayed in the field and Anki's importer
// could read it as a row break. \r\n and a bare \r are now line breaks like \n.
function n2aEsc(s){return String(s).replace(/\r\n?/g,'\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;').replace(/\n/g,'<br>').replace(/\t/g,' ');}
function n2aTagSafe(t){return String(t).trim().replace(/"/g,'').replace(/\s+/g,'_').replace(/^_+|_+$/g,'');}
// v21.10 (Phase 2): sanitize deck header against CR/LF/TAB directive injection, strip control breaks from TSV cells, and RFC-4180 quote cells containing raw double quotes when quoteFix is false.
const N2A_ANKI_HEADER=deck=>['#separator:tab','#html:true','#notetype:Basic','#deck:'+(String(deck||'').replace(/[\r\n\t]+/g,' ').trim()||'NCLEX'),'#tags column:3','#guid column:4'];
// quoteFix: nclex2anki/img2anki turn the (attribute-only) raw " into ', extract2anki does not (RFC-4180 quotes cells containing ").
function n2aAnkiFileText(cards,deck,quoteFix){
  const cell=x=>{const v=String(x==null?'':x).replace(/[\r\n\t]+/g,' ');return quoteFix?v.replace(/"/g,"'"):(/"/.test(v)?'"'+v.replace(/"/g,'""')+'"':v);};
  return N2A_ANKI_HEADER(deck).join('\n')+'\n'+cards.map(c=>[c.front,c.back,(c.tags||[]).join(' '),c.guid].map(cell).join('\t')+'\n').join('');
}
function n2aDedupeTags(tags){const seen=new Set(),out=[];for(const t of tags){if(t&&!seen.has(t.toLowerCase())){seen.add(t.toLowerCase());out.push(t);}}return out;}
function n2aRank(label){return /^\d$/.test(label)?parseInt(label,10):label.toLowerCase().charCodeAt(0)-96;}
function n2aIsLowerStart(line){const c=line.slice(0,1);return !!c&&c===c.toLowerCase()&&c!==c.toUpperCase();}
// Port of the suite's nclexSplitStemOptions as each script carries it. `lookbehind` selects the
// extract2anki variant, whose marks do not consume the whitespace before the next choice.
function n2aMarks(s,lookbehind){
  const out=[];
  if(lookbehind){
    for(const m of s.matchAll(/(?:(?<=\s)|^)\(?([1-9]|[a-fA-F])[.)]\s+/g)){
      const nl=s.lastIndexOf('\n',m.index-1);
      out.push({label:m[1],rank:n2aRank(m[1]),numeric:/\d/.test(m[1]),from:m.index,at:m.index+m[0].length,line_start:/^[ \t]*$/.test(s.slice(nl+1,m.index))});
    }
    return out;
  }
  const rx=/(?:^|\n|\s)\(?([1-9]|[a-fA-F])[.)]\s+/g;let m;
  while((m=rx.exec(s))){
    const start=m.index+(/\s/.test(m[0].slice(0,1))?1:0),nl=s.lastIndexOf('\n',start-1);
    out.push({label:m[1],rank:n2aRank(m[1]),numeric:/\d/.test(m[1]),at:m.index+m[0].length,from:start,line_start:start===0||/^[ \t]*$/.test(s.slice(nl+1,start))});
    rx.lastIndex=m.index+m[0].replace(/\s+$/,'').length;
  }
  return out;
}
function n2aSplitStemOptions(s,lookbehind){
  // v21.10 (Phase 6 L2): align clinical-noun exemption ("vitamin D.") and inline-A hybrid pool with nclexSplitStemOptions.
  const nounRe=/\b(?:vitamins?|hepatitis|hep|types?|groups?|class(?:es)?|factors?|stages?|grades?|schedules?|categor(?:y|ies)|phases?|steps?|parts?|levels?|zones?|plans?|leads?|blood|strep)[ \t]+$/i;
  const marks=n2aMarks(s,lookbehind).filter(mk=>mk.line_start||mk.numeric||!nounRe.test(s.slice(Math.max(0,mk.from-24),mk.from)));
  let best=null,bestPool=null;
  const lineMarks=marks.filter(x=>x.line_start),inlineMarks=marks.filter(x=>!x.line_start);
  const pools=[lineMarks,inlineMarks];
  if(inlineMarks.some(x=>x.rank===1)&&lineMarks.some(x=>x.rank===2))pools.push(marks.filter(x=>x.line_start||x.rank===1));
  for(const pool of pools){
    pool.forEach((mk,i)=>{
      if(mk.rank!==1)return;
      if(pool===pools[2]&&mk.line_start)return;
      // v19.0: skip out-of-turn marks (such as "101.3 F." inside an inline option) instead of breaking the choice run.
      const run=[i];
      for(let k=i+1;k<pool.length;k++){
        if(pool===pools[2]&&!pool[k].line_start)continue;
        const want=pool[run[run.length-1]].rank+1;
        if(pool[k].rank===want&&pool[k].numeric===mk.numeric)run.push(k);
        else if(pool[k].numeric===mk.numeric&&pool[k].rank<=want)break;
      }
      const n=run.length;
      if(n>=3&&(!best||n>best.len||(n===best.len&&mk.from>best.start))){best={run,len:n,start:mk.from};bestPool=pool;}
    });
  }
  // v18.0 (review L26): stem and choices keep U+FEFF, as the scripts do (n2aTrim).
  if(!best)return [n2aTrim(s),[]];
  const options=best.run.map((k,idx)=>{const end=idx+1<best.run.length?bestPool[best.run[idx+1]].from:s.length;return [bestPool[k].label.toUpperCase(),n2aTrim(s.slice(bestPool[k].at,end).replace(/[^\S\uFEFF]+/g,' '))];});
  return [n2aTrim(s.slice(0,best.start)),options];
}
const N2A_OK_STYLE='margin:.45em 0;padding:.4em .6em;border-left:4px solid #2e9e48;background:rgba(46,158,72,.13);border-radius:4px';
const N2A_NO_STYLE='margin:.45em 0;padding:.4em .6em;border-left:4px solid #c94040;background:rgba(201,64,64,.07);border-radius:4px';

// ── nclex2anki: NCLEX Generator worksheet / Extractor export (.md/.txt) ─────
const N2A_KEY_HEAD=/^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?answer key(?:\*\*)?[ \t]*$/gim;
const N2A_Q_HEAD=/^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?(?:nclex practice )?questions(?:\*\*)?[ \t]*$/gim;
const N2A_BOLD_HEAD=/^[ \t]*\*\*Q?(\d{1,3})[.)]\*\*/;
// v17.10: worksheets generated before v17.8 label some ordering answers "N. CORRECT SEQUENCE:",
// "N. SEQUENCE:" or "N. ORDER:" instead of "N. ANSWER:". The script read only ANSWER, so the first
// such entry stopped every later answer from being found. The ordering labels are matched in
// capitals only, so an "Order:" line inside a rationale is not mistaken for one.
const N2A_ANS_HEAD=/^[ \t]{0,4}(?:\*\*)?Q?(\d{1,3})[.)](?:\*\*)?[ \t]+(?:[Aa][Nn][Ss][Ww][Ee][Rr]|(?:CORRECT[ \t]+)?(?:SEQUENCE|ORDER))\s*:/;
const N2A_NUM_HEAD=/^([ \t]{0,4})Q?(\d{1,3})[.)][ \t]+\S/;
const N2A_HEAD_STRIP=/^[ \t]*(?:\*\*)?Q?\d{1,3}[.)](?:\*\*)?[ \t]*/;
function n2aSplitBlocks(text){
  // A new block starts only where the number ascends by exactly one, so numbered lines inside a
  // question (lab lists, numeric choices) cannot start a block of their own.
  // v17.10: "N. ANSWER:" headers cannot be confused with lines inside an entry, so in an answer key
  // a skipped number no longer folds every later entry into the one before it, and an entry printed
  // twice under the same number comes back as a separate block marked duplicate (third element).
  const lines=text.split('\n');let head,answers=false;
  // v19.0: check N2A_ANS_HEAD before N2A_BOLD_HEAD so bolded "**1.** ANSWER:" blocks still enable answer-key gap/duplicate handling.
  if(lines.some(l=>N2A_ANS_HEAD.test(l))){answers=true;head=l=>{const m=l.match(N2A_ANS_HEAD);return m?parseInt(m[1],10):null;};}
  else if(lines.some(l=>N2A_BOLD_HEAD.test(l)))head=l=>{const m=l.match(N2A_BOLD_HEAD);return m?parseInt(m[1],10):null;};
  else{
    // v17.15 (review H1): a header counted only at the first question's indentation. The Generator's own export mixes
    // them: the prompt indents questions "  1.", each batch's first question loses that indent when PART 3 is
    // trimmed, and a repaired item is written back indented. One mismatch folded the rest of the worksheet into one
    // card (a real two-batch export gave 1 card for 10 questions). A numbered line after a blank line now also
    // starts a question; numbered lines inside a question are escaped in .md and are not preceded by a blank line.
    const first=lines.map(l=>l.match(N2A_NUM_HEAD)).find(Boolean),indent=first?first[1]:'';
    head=(l,afterBlank)=>{const m=l.match(N2A_NUM_HEAD);return m&&(m[1]===indent||afterBlank)?parseInt(m[2],10):null;};
  }
  const blocks=[];let cur=null,last=null,afterBlank=true;
  for(const line of lines){
    const n=head(line,afterBlank);afterBlank=!line.trim();
    if(n!==null&&(last===null||n===last+1||(answers&&n>last))){cur=[n,[line.replace(N2A_HEAD_STRIP,'')],false];blocks.push(cur);last=n;}
    else if(n!==null&&answers&&n===last){cur=[n,[line.replace(N2A_HEAD_STRIP,'')],true];blocks.push(cur);}
    else if(cur)cur[1].push(line);
  }
  return blocks.map(([n,b,dup])=>[n,b.join('\n'),dup]);
}
function n2aCleanBlock(s){return s.replace(/^([ \t]*\d{1,9})\\([.)])/gm,'$1$2').replace(/^[ \t]*>[ \t]?/gm,'').split('**').join('');}
function n2aTidy(text){ // v18.0 (review L26): n2aTrim keeps U+FEFF in the stem, as the script does
  const out=[];
  for(const line of text.split('\n').map(n2aTrim)){
    if(out.length&&out[out.length-1]&&n2aIsLowerStart(line))out[out.length-1]+=' '+line;else out.push(line);
  }
  return n2aTrim(out.join('\n').replace(/\n{3,}/g,'\n\n'));
}
function n2aParseQuestion(block){
  const steps=[],keep=[];let calc=false,unit='';
  for(const line of block.split('\n')){
    if(/^[ \t]*[-=_*─═]{3,}[ \t]*$/.test(line))continue;
    let m=line.match(/^[ \t]*_{2,}[ \t]*(.*)$/);
    if(m){steps.push(n2aTrim(m[1]));continue;} // v18.0 (review L26): steps feed the GUID; keep U+FEFF
    m=line.match(/^[ \t]*Answer:[ \t]*_{2,}(.*)$/i);
    if(m){calc=true;unit=m[1].trim();continue;}
    if(steps.length&&/^[ \t]+\S/.test(line)){steps[steps.length-1]=n2aTrim(steps[steps.length-1]+' '+n2aTrim(line));continue;}
    keep.push(line);
  }
  const body=keep.join('\n');
  // v17.11: extract2anki's mark scan, which does not consume the whitespace before the next mark.
  // The original scan lost choice C whenever choice B ended in a mark-like "2." or "B.".
  let [stem,options]=steps.length?[body,[]]:n2aSplitStemOptions(body,true);
  stem=n2aTidy(stem);
  const type=steps.length?'Ordering':calc?'Calculation':/select all that apply/i.test(stem)?'SATA':options.length?'MCQ':'Unknown';
  return {stem,options,steps,type,unit};
}
const N2A_WHY=/^Why[ \t]+([A-Z1-9])[ \t]+is[ \t]+(correct|wrong|incorrect)[ \t]*:?[ \t]*(.*)$/i;
const N2A_LABELED=/^(?:[^\w\s]{1,3}[ \t]*)?(ANSWER|Rationale|Strategy|Tip|CJ|Conditions|Tags)[ \t]*:[ \t]*(.*)$/iu;
// v17.10: an older worksheet's ordering label is read as that entry's ANSWER line (see N2A_ANS_HEAD).
const N2A_SEQ_LABEL=/^(?:CORRECT[ \t]+)?(?:SEQUENCE|ORDER)[ \t]*:[ \t]*(.*)$/;
function n2aParseKey(block){
  const key={answer:'',answer_body:[],why:new Map(),why_order:[],rationale:[],strategy:'',tip:'',cj:'',conditions:'',tags:''};
  const hasAnswerLabel=/^[ \t]*ANSWER[ \t]*:/im.test(block)||/^[ \t]*(?:CORRECT[ \t]+)?(?:SEQUENCE|ORDER)[ \t]*:/m.test(block);let cur=null,first=true;
  for(const raw of block.split('\n')){
    const line=raw.trim();
    if(!line||/^[-=_*─═]{3,}$/.test(line)){if(cur==='rationale'&&key.rationale.length&&key.rationale[key.rationale.length-1]!=='')key.rationale.push('');continue;}
    let m=line.match(N2A_WHY);
    if(m){const label=m[1].toUpperCase();if(!key.why.has(label))key.why_order.push(label);key.why.set(label,[m[2].toLowerCase()==='correct'?'correct':'wrong',m[3].trim()]);cur=['why',label];first=false;continue;}
    m=first&&!key.answer?line.match(N2A_SEQ_LABEL):null;
    if(m){key.answer=m[1].trim();cur='answer';first=false;continue;}
    m=line.match(N2A_LABELED);
    if(m){
      const name=m[1].toLowerCase(),val=m[2].trim();
      // v21.10 (Phase 3): never overwrite an already-captured key.answer when a later rationale line begins with "Answer:".
      if(name==='answer'){if(!key.answer){key.answer=val;cur='answer';}else{key.rationale.push(line);cur='rationale';}}
      else if(name==='rationale'){key.rationale.push(val);cur=name;}
      else{key[name]=val;cur=name;}
      first=false;continue;
    }
    if(first&&!hasAnswerLabel){key.answer=line;cur='rationale';first=false;continue;} // Extractor .md: line 1 IS the answer
    first=false;
    if(Array.isArray(cur)){const w=key.why.get(cur[1]);w[1]=(w[1]+' '+line).trim();}
    else if(cur==='answer')key.answer_body.push(line);
    else if(['strategy','tip','cj','conditions','tags'].includes(cur))key[cur]=(key[cur]+' '+line).trim();
    else key.rationale.push(line);
  }
  while(key.rationale.length&&key.rationale[key.rationale.length-1]==='')key.rationale.pop();
  return key;
}
// Worksheet C-numbers only resolve inside that worksheet's PART 1, so they are dropped. The
// verbatim anchor quote on the correct answer is kept and returned separately.
function n2aStripSources(text){
  // v19.0: match only the trailing parenthesized "(Source: ...)" block (including an optional trailing period) without spanning across earlier parentheses.
  let quote='';const m=text.match(/\(\s*Sources?\s*:\s*([^)]*)\)\s*(\.?)\s*$/i);
  if(m){const q=m[1].match(/["“](.+)["”]/);quote=q?q[1].trim():'';const head=text.slice(0,m.index).trimEnd();text=m[2]&&head&&!/[.!?]$/.test(head)?head+'.':head;}
  // v18.0 (review M25) + v21.10 (Phase 3): add /m flag so trailing "Source: C#" on one line of a multi-line rationale strips only to that line's end.
  return [text.replace(/\(\s*Sources?\s*:[^)]*\)|\bSources?\s*:\s*C\d+\b.*$/gim,'').trim(),quote];
}
// v21.10 (Phase 6 L2): unified answer-label matcher shared by n2aAnswerLabels and i2aAnswerLabels.
function n2aMatchAnswerLabels(rawValue,options,allowParens=false){
  const v=String(rawValue||'').trim();
  const m=allowParens
    ?(v.match(/^\(?([A-Z1-9])\)?(?:(?:[ \t]*[,;/&][ \t]*(?:and[ \t]+)?|[ \t]+and[ \t]+|[ \t]+)\(?[A-Z1-9]\b\)?)+(?=$|[ \t:—–(\-]|\.(?!\d))/i)||v.match(/^\(?([A-Z1-9])\)?(?=$|[ \t]*[:—–(\-]|\.(?!\d))/i))
    :(v.match(/^([A-Z1-9])(?:(?:[ \t]*[,;/&][ \t]*(?:and[ \t]+)?|[ \t]+and[ \t]+|[ \t]+)[A-Z1-9]\b)+(?=$|[ \t:—–(\-]|\.(?!\d))/i)||v.match(/^([A-Z1-9])(?=$|[ \t]*[:—–(\-]|\.(?!\d)|\))/i));
  const valid=new Set((options||[]).map(([l])=>l));
  const labels=m?(m[0].match(/\b[A-Z1-9]\b/gi)||[]).map(x=>x.toUpperCase()):[];
  if(labels.length&&(!valid.size||labels.every(l=>valid.has(l))))return labels;
  const norm=s=>String(s||'').toLowerCase().replace(/(?<=\d)\.(?=\d)|[^a-z0-9]+/g,ch=>ch==='.'?'.':' ').trim();
  const nv=norm(v),exact=nv?(options||[]).filter(([,t])=>norm(t)===nv).map(([l])=>l):[];
  if(exact.length===1)return exact;
  const has=(hay,needle)=>Boolean(needle)&&(' '+hay+' ').includes(' '+needle+' ');
  const hits=(options||[]).filter(([,t])=>{const nt=norm(t);return nt&&(has(nv,nt)||(nv.length>=4&&has(nt,nv)));}).map(([l])=>l);
  return hits.length===1?hits:labels;
}
function n2aAnswerLabels(answer,options){
  const [value]=n2aStripSources(answer);
  return n2aMatchAnswerLabels(value,options,false);
}
function n2aRenderFront(q){
  const p=['<div style="text-align:left">','<div>'+n2aEsc(q.stem)+'</div>'];
  if(q.options.length){p.push('<div style="margin-top:.8em">');p.push(...q.options.map(([l,t])=>'<div style="margin:.4em 0"><b>'+n2aEsc(l)+'.</b> '+n2aEsc(t)+'</div>'));p.push('</div>');}
  else if(q.steps.length){p.push('<div style="margin-top:.8em">');p.push(...q.steps.map((s,i)=>'<div style="margin:.4em 0"><b>'+(i+1)+'.</b> '+n2aEsc(s)+'</div>'));p.push('</div>');}
  if(q.type==='Calculation')p.push('<div style="margin-top:.8em"><i>Answer: ______ '+n2aEsc(q.unit)+'</i></div>');
  p.push('</div>');return p.join('');
}
function n2aRenderBack(q,key,labels){
  const opts=new Map(q.options),[answer]=n2aStripSources(key.answer);
  let head='Answer: '+answer;
  if(labels.length===1&&opts.has(labels[0])&&!answer.toLowerCase().includes(opts.get(labels[0]).toLowerCase()))head+=' — '+opts.get(labels[0]);
  const p=['<div style="text-align:left">','<div style="font-size:1.05em"><b>'+n2aEsc(head)+'</b></div>'];
  if(key.answer_body.length)p.push('<div style="margin-top:.4em">'+n2aEsc(key.answer_body.map(l=>n2aStripSources(l)[0]).join('\n'))+'</div>');
  let quote='';
  if(q.options.length&&(key.why.size||labels.length)){
    for(const [lab,txt] of q.options){
      const why=key.why.get(lab),correct=why?why[0]==='correct':labels.includes(lab);
      if(!why&&!correct)continue; // extractor: highlight the key only
      const [body,src]=why?n2aStripSources(why[1]):['',''];
      if(correct&&src&&!quote)quote=src;
      let row='<b>'+(correct?'✓':'✗')+' '+n2aEsc(lab)+'.</b> '+n2aEsc(txt);
      if(body)row+='<div style="margin-top:.25em">'+n2aEsc(body)+'</div>';
      p.push('<div style="'+(correct?N2A_OK_STYLE:N2A_NO_STYLE)+'">'+row+'</div>');
    }
  }else if(key.why.size){
    for(const lab of key.why_order){
      const [kind,txt]=key.why.get(lab),[body,src]=n2aStripSources(txt);
      quote=quote||(kind==='correct'?src:'');
      p.push('<div style="'+(kind==='correct'?N2A_OK_STYLE:N2A_NO_STYLE)+'"><b>'+(kind==='correct'?'✓':'✗')+' '+n2aEsc(lab)+'.</b> '+n2aEsc(body)+'</div>');
    }
  }
  const rationale=key.rationale.join('\n').trim();
  if(rationale)p.push('<div style="margin-top:.7em"><b>Rationale:</b> '+n2aEsc(n2aStripSources(rationale)[0])+'</div>');
  for(const [field,label] of [['strategy','🎯 Strategy'],['tip','⚡ Tip'],['cj','🧠 CJ']])if(key[field])p.push('<div style="margin-top:.6em"><b>'+label+':</b> '+n2aEsc(key[field])+'</div>');
  if(quote)p.push('<div style="margin-top:.7em;font-size:.85em;opacity:.75"><i>Source: “'+n2aEsc(quote)+'”</i></div>');
  p.push('</div>');return p.join('');
}
function n2aBuildTags(q,key,sourceName,extra){
  const tags=[];
  for(const part of key.tags.split('|').map(p=>p.trim()).filter(Boolean)){
    const tier=part.match(/^Tier\s*([123])$/i);
    if(part.includes('::'))tags.push(n2aTagSafe(part));else if(tier)tags.push('Tier::'+tier[1]);else tags.push('CJMM::'+n2aTagSafe(part));
  }
  for(const c of key.conditions.split(/[,;]/).map(c=>c.trim()).filter(Boolean))tags.push('Condition::'+n2aTagSafe(c));
  if(key.cj&&key.cj.length<=40&&!tags.some(t=>t.startsWith('CJMM::')))tags.push('CJMM::'+n2aTagSafe(key.cj));
  tags.push('NCLEX_Type::'+q.type,'Source::'+n2aTagSafe(sourceName),...extra.filter(t=>t.trim()).map(n2aTagSafe));
  return n2aDedupeTags(tags);
}
function n2aGuid(q){return 'n2a'+n2aSha1Hex(n2aGuidBasis(q.stem+'\x1f'+q.options.map(([,t])=>t).join('\x1f')+'\x1f'+q.steps.join('\x1f'))).slice(0,20);}
// v17.11: how well an answer entry fits a question: the share of its "Why X is" lines whose words
// overlap choice X more than any other choice. A worksheet's rationale restates its own choices,
// so an entry that belongs to a different question scores near chance (about 1 in 4). Null when
// either side has fewer than three choices or rationale lines to compare.
function n2aKeyFit(q,key){
  if(!q||!key||q.options.length<3||key.why.size<3)return null;
  const words=s=>new Set(s.toLowerCase().replace(/\(\s*sources?\s*:[^)]*\)/g,'').match(/[a-z]{4,}/g)||[]);
  const opts=q.options.map(([l,t])=>[l,words(t)]);let hit=0;
  for(const [label,[,text]] of key.why){
    // v21.10 (Phase 6 L7): require strictly positive word overlap (top=0) so zero-overlap numeric options never default to choice A/1.
    const w=words(text);let best=null,top=0;
    for(const [l,o] of opts){let s=0;for(const x of o)if(w.has(x))s++;s/=Math.max(1,o.size);if(s>top){top=s;best=l;}}
    if(best===label)hit++;
  }
  return hit/key.why.size;
}
const N2A_NOT_PARSED=/^\[not parsed\b/i;
// v17.11: a numbering slip seen three times in one pre-v17.8 Generator worksheet: a "not parsed"
// placeholder at N, the real answers for N..M-1 printed one number late, and M's entry printed twice,
// which brings the numbering back in step. When the rationale lines show that run belongs one place
// earlier (some entry fits the question before it and none fits its own question better), the run
// moves back, the placeholder is dropped and the second copy of M becomes M's entry. entries:
// [{n, dup, key}] in key order, changed in place; returns the moved ranges [first, last].
function n2aRealignKey(entries,questions){
  const moved=[];
  for(let i=0;i<entries.length;i++){
    const p=entries[i];
    if(p.dup||!N2A_NOT_PARSED.test(p.key.answer))continue;
    let j=i+1;while(j<entries.length&&!entries[j].dup&&!N2A_NOT_PARSED.test(entries[j].key.answer))j++;
    if(j>=entries.length||!entries[j].dup||j===i+1||N2A_NOT_PARSED.test(entries[j].key.answer))continue;
    const run=entries.slice(i+1,j);let earlier=0,own=0;
    // v21.10 (Phase 6 L7): verify contiguous numbering (p.n+1..p.n+run.length and duplicate at end) before shifting entries back by 1.
    if(!run.every((e,k)=>e.n===p.n+k+1)||entries[j].n!==p.n+run.length)continue;
    for(const e of run){
      const here=n2aKeyFit(questions.get(e.n),e.key),back=n2aKeyFit(questions.get(e.n-1),e.key);
      if(here===null||back===null)continue;
      if(back>=0.75&&here<0.5)earlier++;else if(here>=0.75&&back<0.5)own++;
    }
    if(!earlier||own)continue;
    for(const e of run)e.n-=1;
    p.drop=true;entries[j].dup=false;moved.push([p.n,entries[j].n-1]);i=j;
  }
  return moved;
}
function n2aConvertText(text,sourceName,extraTags=[]){
  const warnings=[];
  text=String(text).replace(/^\ufeff/,'').replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/<div class="pagebreak"><\/div>/g,'\n');
  const keys=[...text.matchAll(N2A_KEY_HEAD)];
  if(!keys.length)return {cards:[],warnings:[sourceName+": no 'Answer Key' heading found - is this a suite NCLEX export?"]};
  if(keys.length>1)warnings.push(sourceName+': '+keys.length+" 'Answer Key' headings; only the first export in the file was read.");
  const keyHead=keys[0],before=text.slice(0,keyHead.index),qHeads=[...before.matchAll(N2A_Q_HEAD)];
  const qText=qHeads.length?before.slice(qHeads[qHeads.length-1].index+qHeads[qHeads.length-1][0].length):before;
  // v21.10 (Phase 3): when two worksheets are concatenated, truncate the first answer key at the second worksheet's Questions heading so the second exam's questions never append onto the last card.
  const kStart=keyHead.index+keyHead[0].length,kBound=keys.length>1?keys[1].index:text.length;
  const kRaw=text.slice(kStart,kBound),nextQ=keys.length>1?[...kRaw.matchAll(N2A_Q_HEAD)][0]:null;
  const kFull=nextQ?kRaw.slice(0,nextQ.index):kRaw;
  // v23.2 (#3/#4): when exported with diagnosticsAtEnd:true, FAILED VALIDATION lives inside the trailing Warnings, Errors & Review Appendix; scan it for NeedsReview and exclude it from key-block parsing.
  const diagHeadM=kFull.match(/\n#{1,3}[ \t]+Warnings,\s*Errors\s*&\s*Review\s+Appendix\b/i);
  const kText=diagHeadM?kFull.slice(0,diagHeadM.index):kFull;
  const diagTail=diagHeadM?kFull.slice(diagHeadM.index):'';
  const needsReview=/FAILED VALIDATION|Unresolved item findings remain/i.test(before)||/FAILED VALIDATION|Unresolved item findings remain/i.test(diagTail);
  if(needsReview)warnings.push(sourceName+': export is stamped FAILED VALIDATION / unresolved findings; every card is tagged NeedsReview.');
  const questions=new Map(n2aSplitBlocks(qText).map(([n,b])=>[n,n2aParseQuestion(n2aCleanBlock(b))]));
  const entries=n2aSplitBlocks(kText).map(([n,b,dup])=>({n,dup,key:n2aParseKey(n2aCleanBlock(b))}));
  const moved=n2aRealignKey(entries,questions),shifted=new Set();
  for(const [a,b] of moved){
    for(let n=a;n<=b;n++)shifted.add(n);
    warnings.push(sourceName+': answer entries for Q'+a+(b>a?'-Q'+b:'')+' were printed one number late after a "not parsed" placeholder; their rationales match the question before, so they were moved back one place. Those cards are marked for review.');
  }
  const answers=new Map(),copies=new Map();
  for(const {n,dup,key:k,drop} of entries){
    if(drop)continue;
    if(dup){if(!copies.has(n))copies.set(n,[answers.get(n)]);copies.get(n).push(k);}else answers.set(n,k);
  }
  if(!questions.size)return {cards:[],warnings:[...warnings,sourceName+': no numbered questions found.']};
  // v17.15 (review H1): the export states its own question count; a different count means questions were merged or
  // lost while splitting, so every card is marked for review rather than trusted.
  const declared=(before.match(/^[ \t]*(?:\*\*)?(\d+) questions?(?:\*\*)? (?:generated|extracted)\b/im)||[])[1],countOff=!!declared&&parseInt(declared,10)!==questions.size;
  if(countOff)warnings.push(sourceName+': the export says '+declared+' questions but '+questions.size+' were found; every card is marked for review.');
  // Another entry that fits this question clearly better than its own, or null.
  const better=(q,n,fit)=>{
    if(fit===null||fit>=0.5)return null;
    const near=[n-1,n+1].map(m=>[m,n2aKeyFit(q,answers.get(m))]).filter(([,f])=>f!==null&&f>=0.75).sort((a,b)=>b[1]-a[1]);
    return near.length?near[0][0]:null;
  };
  const cards=[];
  for(const n of [...questions.keys()].sort((a,b)=>a-b)){
    const q=questions.get(n),where=sourceName+' Q'+n;let key=answers.get(n),flag=needsReview||countOff||shifted.has(n);
    // v17.10/v17.11: an entry the worksheet printed twice under one number. A "not parsed" copy is
    // never used over a real one; of the rest, the copy whose rationale lines fit this question's
    // choices, or the last copy when none can be compared.
    if(copies.has(n)){
      const all=copies.get(n),real=all.filter(c=>c&&!N2A_NOT_PARSED.test(c.answer)),pool=real.length?real:all;
      const fits=pool.map(c=>n2aKeyFit(q,c)),scored=fits.some(f=>f!==null);
      const pick=scored?fits.reduce((b,f,i)=>(f??-1)>=(fits[b]??-1)?i:b,0):fits.length-1;
      key=pool[pick];flag=true;
      warnings.push(where+': the answer key lists this question '+all.length+' times; '+(pool.length===1&&pool.length<all.length?'the copy that has an answer':scored?'the copy whose rationales match its choices':'the last copy')+' was used.');
    }
    if(!key||!(key.answer||key.why.size||key.answer_body.length)){warnings.push(where+': SKIPPED - no answer key entry.');continue;}
    // v17.10: the Generator writes this placeholder when it could not parse a key entry; it is not an answer.
    if(N2A_NOT_PARSED.test(key.answer)){
      const next=n2aKeyFit(q,answers.get(n+1));
      warnings.push(where+': SKIPPED - the worksheet has no answer for this question (its key entry says "not parsed")'+(next!==null&&next>=0.75?'; answer entry '+(n+1)+' matches its choices, so the key looks misnumbered from here':'')+'.');continue;
    }
    if(!q.stem){warnings.push(where+': SKIPPED - empty question stem.');continue;}
    // v17.11: a key misnumbered by the Generator pairs a question with a neighbour's answer, which
    // passes every label check when both have choices A-D. The card is kept and marked for review.
    const other=better(q,n,n2aKeyFit(q,key));
    if(other!==null){warnings.push(where+': its rationale lines describe the choices of answer entry '+other+', not its own; the answer key looks misnumbered here. Check this card.');flag=true;}
    // v18.0 (review M24): a Calculation item's numbered lab list is not a set of choices, so its value answer is never
    // matched to a label (it showed a fake ✓ against a lab line, or a false "could not tell which choice").
    const keyed=q.type!=='Calculation'&&q.options.length>0;
    let labels=keyed?n2aAnswerLabels(key.answer,q.options):[];
    if(!labels.length&&key.why.size)labels=[...key.why].filter(([,[k]])=>k==='correct').map(([l])=>l);
    if(q.type==='Unknown'){warnings.push(where+': no answer choices detected; card made from the stem only.');flag=true;}
    // v18.0 (review M27): an ordering answer written only as numbers ("2, 4, 3, 1") can mean step numbers or positions.
    if(q.type==='Ordering'&&/^\d{1,2}(?:\s*(?:,|→|->|>|then|[-–—])\s*\d{1,2})+\.?$/i.test(n2aStripSources(key.answer)[0].trim())){warnings.push(where+': the ordering answer is only a list of numbers, which can mean step numbers or positions; check it against the rationale.');flag=true;}
    if(keyed){
      const valid=new Set(q.options.map(([l])=>l));
      if(!labels.length){warnings.push(where+': could not tell which choice is correct (answer: '+n2aRepr(key.answer.slice(0,60))+').');flag=true;}
      else if(labels.some(l=>!valid.has(l))){warnings.push(where+': answer '+labels.join(',')+' is not among the choices '+[...valid].sort().join('')+'.');flag=true;}
      if(key.why.size){
        const missing=[...valid].sort().filter(l=>!key.why.has(l));
        if(missing.length){warnings.push(where+': no rationale line for choice(s) '+missing.join(', ')+'.');flag=true;}
        const disagree=[...key.why].filter(([l,[k]])=>(k==='correct')!==labels.includes(l)).map(([l])=>l);
        if(labels.length&&disagree.length){warnings.push(where+': rationale for '+disagree.join(', ')+' disagrees with ANSWER '+labels.join(',')+'.');flag=true;}
      }
    }
    const tags=n2aBuildTags(q,key,sourceName,extraTags);
    if(flag)tags.push('NeedsReview');
    cards.push({num:n,front:n2aRenderFront(q),back:n2aRenderBack(q,key,labels),tags,guid:n2aGuid(q),type:q.type});
  }
  const orphan=[...answers.keys()].filter(n=>!questions.has(n)).sort((a,b)=>a-b);
  if(orphan.length)warnings.push(sourceName+': answer key entries with no question: '+orphan.join(', ')+'.');
  return {cards,warnings};
}
// sources: [{name,text}] — name is the file name without its extension, as the script uses.
function n2aConvertSources(sources,extraTags=[]){
  const all=[],warnings=[],seen=new Set();let dupes=0;
  for(const s of sources){
    const r=n2aConvertText(s.text,s.name,extraTags);warnings.push(...r.warnings);
    for(const c of r.cards){if(seen.has(c.guid)){dupes++;continue;}seen.add(c.guid);all.push(c);}
  }
  if(dupes)warnings.push(dupes+' duplicate question(s) across inputs were dropped.');
  return {cards:all,warnings};
}

// ── extract2anki: NCLEX Extractor export (.md, .txt or the Copy button) ────
const X2A_MD_QHEAD=/^\*\*(\d{1,4})\.\*\*[ \t]?/gm;
const X2A_MD_KEY=/^##[ \t]+Answer Key[ \t]*$/im;
const X2A_MD_QSEC=/^##[ \t]+Questions[ \t]*$/im;
const X2A_TXT_KEY=/^=+[ \t]*\n[ \t]*ANSWER KEY[ \t]*\n[ \t]*=+[ \t]*$/m;
const X2A_TXT_AHEAD=/^(\d{1,4})\.[ \t]+Answer:[ \t]?/gm;
const X2A_RULE=/^[ \t]*-{3,}[ \t]*$/;
const X2A_MD_META=[['tip',/^>[ \t]*\S*[ \t]*\*\*Tip:\*\*[ \t]*(.*)$/],['strategy',/^>[ \t]*\S*[ \t]*\*\*Strategy:\*\*[ \t]*(.*)$/],['cj',/^>[ \t]*\S*[ \t]*\*\*CJ:\*\*[ \t]*(.*)$/],['conditions',/^Conditions:[ \t]*(.*)$/]];
const X2A_TXT_META=[['tip',/^Tip:[ \t]*(.*)$/],['strategy',/^Strategy:[ \t]*(.*)$/],['cj',/^CJ:[ \t]*(.*)$/],['conditions',/^Conditions:[ \t]*(.*)$/]];
function x2aBlocks(text,headRe){
  // v19.0 + v21.10 (Phase 3): require ascending block numbers, reject hard-break ordering lines, and require a preceding blank line whenever a bold header jumps ahead of last+1 so mid-stem bolded numbers cannot skip over real questions.
  let last=0;const kept=[...text.matchAll(headRe)].filter(m=>{
    const n=parseInt(m[1],10);
    if(!(n>last))return false;
    if(m.index>=3&&text.slice(m.index-3,m.index)==='  \n')return false;
    if(n>last+1&&m.index>0&&!/\n[ \t]*\n$/.test(text.slice(Math.max(0,m.index-8),m.index))&&!/^[ \t]*-{3,}[ \t]*\n$/.test(text.slice(Math.max(0,m.index-20),m.index)))return false;
    last=n;return true;
  });
  return kept.map((m,i)=>[parseInt(m[1],10),text.slice(m.index+m[0].length,i+1<kept.length?kept[i+1].index:text.length)]);
}
function x2aTxtQuestionBlocks(text){
  // A question starts with a flush-left "N. " that continues the numbering AND follows a blank
  // line, so a raw choice line "2. ..." inside a question can't split it.
  const out=[];let cur=null,last=0,prevBlank=true;
  for(const line of text.split('\n')){
    const m=line.match(/^(\d{1,4})\.[ \t]+(?=\S)/);
    if(m&&prevBlank&&parseInt(m[1],10)===last+1){last=parseInt(m[1],10);cur=[last,[line.slice(m[0].length)]];out.push(cur);}
    else if(cur)cur[1].push(line);
    prevBlank=!line.trim();
  }
  return out.map(([n,b])=>[n,b.join('\n')]);
}
function x2aPopMeta(lines,meta){
  const found={};
  while(lines.length&&!lines[lines.length-1].trim())lines.pop();
  for(const [name,rx] of [...meta].reverse()){
    while(lines.length&&!lines[lines.length-1].trim())lines.pop();
    if(lines.length){const m=lines[lines.length-1].trim().match(rx);if(m){found[name]=m[1].trim();lines.pop();}}
  }
  return found;
}
function x2aParseExport(text){
  text=String(text).replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/^\ufeff+/,'').replace(/<div class="pagebreak"><\/div>/g,'\n');
  const info={format:null,status:null,expected:null,problems:[]};
  const st=text.match(/^(?:>[ \t]*)?Extraction status:[ \t]*(.*)$/m);
  if(st){info.status=st[1].trim();text=text.slice(0,st.index)+text.slice(st.index+st[0].length);}
  let c,qBlocks,aBlocks,meta;
  const mdKey=text.match(X2A_MD_KEY);
  if(mdKey&&new RegExp(X2A_MD_QHEAD.source,'m').test(text)){
    info.format='md';c=text.match(/^\*\*(\d+) questions?\*\*/m);
    const qsec=text.slice(0,mdKey.index).match(X2A_MD_QSEC);
    qBlocks=x2aBlocks(text.slice(qsec?qsec.index+qsec[0].length:0,mdKey.index),X2A_MD_QHEAD);
    aBlocks=x2aBlocks(text.slice(mdKey.index+mdKey[0].length),X2A_MD_QHEAD);meta=X2A_MD_META;
  }else{
    const key=text.match(X2A_TXT_KEY);
    if(!key){info.problems.push('not an NCLEX Extractor export (no Answer Key section found)');return {records:[],info};}
    info.format='txt';c=text.match(/^(\d+) questions?[ \t]*$/m);
    const cEnd=c?c.index+c[0].length:0;
    qBlocks=x2aTxtQuestionBlocks(text.slice(c&&cEnd<key.index?cEnd:0,key.index));
    aBlocks=x2aBlocks(text.slice(key.index+key[0].length),X2A_TXT_AHEAD);meta=X2A_TXT_META;
  }
  info.expected=c?parseInt(c[1],10):null;
  const answers=new Map();
  for(const [n,body] of aBlocks){
    const lines=body.split('\n');
    while(lines.length&&(!lines[lines.length-1].trim()||X2A_RULE.test(lines[lines.length-1])))lines.pop();
    let rec=x2aPopMeta(lines,meta);
    if(info.format==='md'){
      // "**N.** <correct_answer>\n\n<rationale>": the answer runs to the first blank line.
      let cut=lines.findIndex(l=>!l.trim());if(cut<0)cut=lines.length;
      rec.answer=lines.slice(0,cut).map(l=>l.trim()).join(' ').trim();rec.rationale=lines.slice(cut+1).join('\n').trim();
      rec=Object.fromEntries(Object.entries(rec).map(([k,v])=>[k,v.split('**').join('')]));
    }else{
      const cut=lines.findIndex(l=>l.startsWith('Rationale:'));
      if(cut<0){rec.answer=lines.map(l=>l.trim()).join(' ').trim();rec.rationale='';}
      else{rec.answer=lines.slice(0,cut).map(l=>l.trim()).join(' ').trim();rec.rationale=[lines[cut].slice('Rationale:'.length).trim(),...lines.slice(cut+1)].join('\n').trim();}
    }
    // v19.0: the Extractor writes "(not extracted)" when an answer is missing; normalize to '' so x2aConvertText skips or flags it instead of rendering "Answer: (not extracted)".
    if(/^\(not extracted\)$/i.test(rec.answer||''))rec.answer='';
    answers.set(n,rec);
  }
  const records=[];
  for(const [n,b] of qBlocks){
    let body=n2aTrim(b.split('\n').filter(l=>!X2A_RULE.test(l)).join('\n')); // v18.0 (review L26): keep U+FEFF
    if(info.format==='md')body=body.split('**').join('');
    records.push(Object.assign({num:n,question:body},answers.get(n)||{}));
  }
  const nums=new Set(records.map(r=>r.num)),orphans=[...answers.keys()].filter(n=>!nums.has(n)).sort((a,b)=>a-b);
  if(orphans.length)info.problems.push('answer key entries with no question: '+orphans.join(', '));
  if(info.expected!==null&&records.length!==info.expected)info.problems.push('header says '+info.expected+' questions, '+records.length+' were read');
  return {records,info};
}
const X2A_ANS_PREFIX=/^(?:(?:the\s+)?correct\s+)?(?:answers?|options?|choices?|key)(?:\s+is)?\s*[:#\-–—]?\s*|^the\s+correct\s+answer\s+is\s*:?\s*/i;
const X2A_LABEL_LIST=/^([A-Z1-9])((?:(?:[ \t]*[,;/&][ \t]*(?:and[ \t]+)?|[ \t]+and[ \t]+|[ \t]+)[A-Z1-9](?![A-Za-z0-9]))+)/i;
// v18.0 (review M24): "1.5 mL" (and "2.5 mL/min") read as choice 1 (2) because a label may be followed by "."; a decimal
// point is not a label separator. The same holds in n2aAnswerLabels and i2aAnswerLabels.
const X2A_LABEL_ONE=/^([A-Z1-9])(?:\.(?!\d)|[):]|[ \t]+[-–—][ \t]|$)/i;
// v19.0: preserve decimal points between digits ("0.5 mg" != "5 mg") and require token boundaries in text hits ("productive" != "nonproductive").
function x2aNorm(s){return s.toLowerCase().replace(/(?<=\d)\.(?=\d)|[^a-z0-9]+/g,ch=>ch==='.'?'.':' ').trim();}
function x2aTextHits(text,options){
  const t=x2aNorm(text);if(t.length<3)return [];
  const exact=options.filter(([,o])=>x2aNorm(o)===t).map(([l])=>l);if(exact.length)return exact;
  const has=(hay,needle)=>Boolean(needle)&&(' '+hay+' ').includes(' '+needle+' ');
  return options.filter(([,o])=>{const no=x2aNorm(o);return no.length>=4&&(has(t,no)||(t.length>=8&&has(no,t)));}).map(([l])=>l);
}
// Returns [labels, note, trusted]; trusted=false means a guess that needs review.
function x2aResolveAnswer(answer,options){
  let a=answer.trim();
  for(let i=0;i<3;i++){const a2=a.replace(X2A_ANS_PREFIX,'').trim();if(a2===a)break;a=a2;} // "Answer: Answer: 1"
  a=a.replace(/^\(([A-Z1-9])\)/i,'$1.');
  const valid=options.map(([l])=>l);let labels=[],rest=a;
  let m=a.match(X2A_LABEL_LIST);
  if(m&&(m[0].match(/[A-Z1-9](?![A-Za-z0-9])/gi)||[]).length>1){labels=(m[0].match(/(?<![A-Za-z0-9])[A-Z1-9](?![A-Za-z0-9])/gi)||[]).map(x=>x.toUpperCase());rest=a.slice(m[0].length);}
  else{m=a.match(X2A_LABEL_ONE);if(m){labels=[m[1].toUpperCase()];rest=a.slice(m[0].length);}}
  rest=n2aStripChars(rest,' .:-–—');
  if(!options.length)return [[],'',true];
  if(labels.length&&labels.every(l=>valid.includes(l))){
    const hits=labels.length===1?x2aTextHits(rest,options):[];
    if(hits.length===1&&hits[0]!==labels[0])return [hits,'key says '+labels[0]+' but its text is choice '+hits[0]+'; used '+hits[0],false];
    return [labels,'',true];
  }
  const hits=x2aTextHits(labels.length?rest:a,options);
  if(hits.length===1){
    if(labels.length)return [hits,'key label '+labels.join(',')+' is not a choice here; matched its text to choice '+hits[0],true];
    return [hits,'',true];
  }
  if(!labels.length&&/[,;]| and /.test(a)){ // SATA written as text
    const parts=a.split(/\s*(?:[,;]|\band\b)\s*/).filter(p=>p.trim()),multi=parts.map(p=>x2aTextHits(p,options));
    if(parts.length&&multi.every(h=>h.length===1))return [[...new Set(multi.map(h=>h[0]))].sort((x,y)=>valid.indexOf(x)-valid.indexOf(y)),'',true];
  }
  if(labels.length){
    const numeric=/^\d$/.test(valid[0]);
    const mapped=labels.filter(l=>/^\d$/.test(l)!==numeric).map(l=>numeric?String(n2aRank(l)):String.fromCharCode(64+parseInt(l,10)));
    if(mapped.length===labels.length&&mapped.every(x=>valid.includes(x)))return [mapped,'key uses '+labels.join(',')+' but choices are '+(numeric?'number':'letter')+'-numbered; mapped to '+mapped.join(','),false];
    return [[],'answer '+labels.join(',')+' is not among the choices '+valid.join(''),false];
  }
  return [[],'could not tell which choice the answer '+n2aRepr(a.slice(0,60))+' is',false];
}
// v19.0: case-insensitive trailer and option-word matching ("Test-Taking Strategy:", "option A"), plus the Extractor's unmatched-answer notice and non-contiguous inline mark tolerance.
const X2A_TRAILER=/(?:^|(?<=\n)|(?<=[.!?])[ \t]+)(?=(?:TEST[- ]TAKING (?:HINT|STRATEGY|TIP)S?\b|CONTENT[ \t]*[–—:-]|CLIENT NEEDS?\b|COGNITIVE LEVEL\b|INTEGRATED NURSING PROCESS\b|NURSING PROCESS[ \t]*[–—:-]|CONCEPTS?[ \t]*[–—:-]|PRIORITY CONCEPTS?\b|References?[ \t]*:|Ref[ \t]*:|⚠[ \t]*No answer for this question was found on the answer pages\b))/i;
const X2A_OPTION_WORD=/(?:^|(?<=\n)|(?<=[.!?][ \t])|(?<=[.!?][ \t][ \t]))(?:Option|Choice|Answer)[ \t]+\(?([A-Z1-9])\)?(?![A-Za-z0-9])/gi;
// Returns [preface, Map(label->text) or null, trailer].
function x2aSplitRationale(rationale,options){
  const m=rationale.match(X2A_TRAILER);
  const body=m?rationale.slice(0,m.index):rationale,trailer=m?rationale.slice(m.index):'';
  const labels=options.map(([l])=>l);
  if(labels.length<2)return [body.trim(),null,trailer.trim()];
  const numeric=/^\d$/.test(labels[0]);
  const tryMarks=(marks,stripLabel)=>{
    marks=marks.filter(x=>labels.includes(x.label.toUpperCase())&&/^\d$/.test(x.label)===numeric);
    for(let i=0;i<marks.length;i++){
      if(marks[i].label.toUpperCase()!==labels[0])continue;
      const seq=[marks[i]];
      for(let k=i+1;k<marks.length&&seq.length<labels.length;k++){
        const up=marks[k].label.toUpperCase();
        if(up===labels[seq.length])seq.push(marks[k]);
        else if(labels.indexOf(up)<=seq.length)break;
      }
      if(seq.map(x=>x.label.toUpperCase()).join('\x00')===labels.join('\x00')){
        const segs=new Map();
        seq.forEach((x,k)=>{const end=k+1<seq.length?seq[k+1].from:body.length;segs.set(x.label.toUpperCase(),body.slice(stripLabel?x.at:x.from,end).replace(/[ \t]*\n[ \t]*/g,' ').trim());});
        if([...segs.values()].every(Boolean))return [body.slice(0,seq[0].from).trim(),segs];
      }
    }
    return null;
  };
  const marks=n2aMarks(body,true);
  for(const pool of [marks.filter(x=>x.line_start),marks.filter(x=>!x.line_start),marks]){const got=tryMarks(pool,true);if(got)return [got[0],got[1],trailer.trim()];}
  const words=[...body.matchAll(X2A_OPTION_WORD)].map(w=>({label:w[1],from:w.index,at:w.index+w[0].length}));
  if(words.filter(w=>labels.includes(w.label.toUpperCase())).length>=labels.length){const got=tryMarks(words,false);if(got)return [got[0],got[1],trailer.trim()];}
  return [body.trim(),null,trailer.trim()];
}
const X2A_ORDER_WORDS=/\b(in (?:what|which|the correct|the proper|priority) order|order of priority|in sequence|correct sequence|sequence (?:of|the)|arrange|place .* in order|prioriti[sz]e (?:the following|these))\b/i;
const X2A_CALC_WORDS=/\b(calculate|how many|what (?:rate|dose|volume)|record your answer|round(?:ed)? to|mL\/hr|mL\/h|gtt\/min|mg\/kg|units\/hr|mcg\/min|tablets?|drops? per minute)\b/i;
const X2A_ROW='margin:.4em 0;padding:.35em .55em;border-radius:4px';
const X2A_OK=X2A_ROW+';border-left:4px solid #2e9e48;background:rgba(46,158,72,.14)';
const X2A_NO=X2A_ROW+';border-left:4px solid #c94040;background:rgba(201,64,64,.07)';
const X2A_PLAIN=X2A_ROW+';border-left:4px solid rgba(128,128,128,.35)';
function x2aRenderFront(stem,options,qtype){
  const p=["<div style='text-align:left'>",'<div>'+n2aEsc(stem)+'</div>'];
  if(options.length){p.push("<div style='margin-top:.8em'>");p.push(...options.map(([l,t])=>"<div style='margin:.45em 0'><b>"+n2aEsc(l)+'.</b> '+n2aEsc(t)+'</div>'));p.push('</div>');}
  if(qtype==='Ordering'&&!/order|sequence|arrange|prioriti/i.test(stem))p.push("<div style='margin-top:.6em'><i>Put the choices in order.</i></div>");
  if(qtype==='Calculation')p.push("<div style='margin-top:.8em'><i>Answer: ______</i></div>");
  p.push('</div>');return p.join('');
}
function x2aRenderBack(answer,labels,options,qtype,preface,perChoice,trailer,rec){
  const opts=new Map(options);let head;
  if(qtype==='Ordering')head='Correct order: '+labels.join(' → ');
  else if(labels.length===1)head='Answer: '+labels[0]+'. '+(opts.get(labels[0])||'');
  else if(labels.length)head='Answer: '+labels.join(', ');
  else head='Answer: '+(answer||'(none in export)');
  const p=["<div style='text-align:left'>","<div style='font-size:1.05em'><b>"+n2aEsc(head)+'</b></div>'];
  if(qtype==='Ordering')p.push(...labels.map((l,i)=>"<div style='"+X2A_PLAIN+"'><b>"+(i+1)+'.</b> '+n2aEsc(opts.has(l)?opts.get(l):l)+'</div>'));
  else if(perChoice){
    if(preface)p.push("<div style='margin:.5em 0'>"+n2aEsc(preface)+'</div>');
    for(const [lab,txt] of options){const ok=labels.includes(lab);p.push("<div style='"+(ok?X2A_OK:X2A_NO)+"'><b>"+(ok?'✓':'✗')+' '+n2aEsc(lab)+'.</b> '+n2aEsc(txt)+"<div style='margin-top:.25em'>"+n2aEsc(perChoice.get(lab))+'</div></div>');}
  }else if(options.length&&labels.length)p.push(...labels.filter(l=>opts.has(l)).map(l=>"<div style='"+X2A_OK+"'><b>✓ "+n2aEsc(l)+'.</b> '+n2aEsc(opts.get(l))+'</div>'));
  if(!perChoice&&preface)p.push("<div style='margin-top:.6em'><b>Rationale:</b> "+n2aEsc(preface)+'</div>');
  for(const [key,label] of [['tip','⚡ Tip'],['strategy','🎯 Strategy'],['cj','🧠 CJ']])if(rec[key])p.push("<div style='margin-top:.55em'><b>"+label+':</b> '+n2aEsc(rec[key])+'</div>');
  if(trailer)p.push("<div style='margin-top:.7em;font-size:.85em;opacity:.75'>"+n2aEsc(trailer)+'</div>');
  p.push('</div>');return p.join('');
}
function x2aBuildCard(rec,source,extraTags){
  const warnings=[];let flag=false;
  let [stem,options]=n2aSplitStemOptions(rec.question,true);stem=n2aTidyPlain(stem);
  const answer=(rec.answer||'').trim();
  const [labels,note,trusted]=answer?x2aResolveAnswer(answer,options):[[],'',true];
  if(note)warnings.push(note);
  // v19.0: also flag and warn on cards whose rationale carries the Extractor's unmatched-answer notice.
  const unmatchedNotice=/No answer for this question was found on the answer pages/i.test(rec.rationale||'');
  if(unmatchedNotice)warnings.push('no answer on the answer pages; answer was written by the model');
  flag=flag||!trusted||unmatchedNotice;
  let qtype;
  if(options.length&&labels.length&&labels.length===options.length&&options.length>=3&&[...labels].sort().join()===options.map(([l])=>l).sort().join()&&X2A_ORDER_WORDS.test(stem))qtype='Ordering';
  else if(options.length&&(/select all that apply/i.test(stem)||labels.length>1))qtype='SATA';
  else if(options.length)qtype='MCQ';
  else if(/\d/.test(answer)&&X2A_CALC_WORDS.test(stem+' '+answer))qtype='Calculation';
  else{qtype='NoChoices';warnings.push('no answer choices found in the question text; card made from the stem');flag=true;}
  if(options.length&&qtype==='MCQ'&&options.length!==4)warnings.push(options.length+' choices (expected 4 for a single-answer item)');
  const [preface,perChoice,trailer]=x2aSplitRationale(rec.rationale||'',qtype!=='Ordering'?options:[]);
  if(perChoice&&labels.length){
    for(const [lab,txt] of perChoice){
      // v21.10 (Phase 6 L7): match "not the correct" / "not correct" before bare "correct" so negated rationales never false-flag as correct.
      const v=txt.slice(0,70).match(/\b(incorrect|not\s+(?:the\s+)?correct|wrong|correct)\b/i);
      if(v&&(v[1].toLowerCase()==='correct')!==labels.includes(lab)){warnings.push('rationale for '+lab+" says '"+v[1]+"' but the key is "+labels.join(','));flag=true;}
    }
  }
  const tags=[];
  for(const c of (rec.conditions||'').split(',').map(c=>c.trim()).filter(Boolean))tags.push('Condition::'+n2aTagSafe(c));
  const cj=rec.cj||'';
  if(cj&&cj.length<=40)tags.push('CJMM::'+n2aTagSafe(cj));
  tags.push('NCLEX_Type::'+qtype,'Source::'+n2aTagSafe(source),...extraTags.filter(t=>t.trim()).map(n2aTagSafe));
  if(flag)tags.push('NeedsReview');
  const guid='x2a'+n2aSha1Hex(n2aGuidBasis(stem+'\x1f'+options.map(([,o])=>o).join('\x1f'))).slice(0,20);
  return [{front:x2aRenderFront(stem,options,qtype),back:x2aRenderBack(answer,labels,options,qtype,preface,perChoice,trailer,rec),tags:n2aDedupeTags(tags),guid,type:qtype},warnings];
}
function n2aTidyPlain(text){return n2aTrim(text.split('\n').map(n2aTrim).join('\n').replace(/\n{3,}/g,'\n\n'));} // v18.0 (review L26): keeps U+FEFF
function x2aConvertText(text,source,extraTags=[]){
  const {records,info}=x2aParseExport(text),warnings=info.problems.map(p=>source+': '+p),cards=[];
  if(info.status&&!info.status.toLowerCase().startsWith('complete'))warnings.push(source+': the extraction itself was not complete - '+info.status);
  for(const rec of records){
    const where=source+' Q'+rec.num;
    if(!rec.answer&&!rec.rationale){warnings.push(where+': SKIPPED - no answer key entry');continue;}
    const [card,w]=x2aBuildCard(rec,source,extraTags);
    warnings.push(...w.map(x=>where+': '+x));cards.push(card);
  }
  return {cards,warnings,info};
}
function x2aConvertSources(sources,extraTags=[]){
  const cards=[],warnings=[],seen=new Set();let dupes=0;
  for(const s of sources){
    const r=x2aConvertText(s.text,s.name,extraTags);warnings.push(...r.warnings);
    for(const c of r.cards){if(seen.has(c.guid)){dupes++;continue;}seen.add(c.guid);cards.push(c);}
  }
  if(dupes)warnings.push(dupes+' duplicate question(s) across inputs dropped');
  return {cards,warnings};
}

// ── PDF input and the merged export converter ───────────────────────────────
// v17.10: the Generator and Extractor PDF exports are browser prints of rendered Markdown, so the
// line structure both parsers read is gone: a question's choices and an answer's "Why X is" lines
// run together and wrap at the page width, and the browser may add a date/title header and a
// URL/page footer. The layout survives in the geometry. List items are indented from the body's
// left edge, wrapped lines sit one line pitch apart while separate items and paragraphs sit
// further apart, and the browser's header and footer sit at the page edges. Each PDF is rebuilt
// into the text a converter already reads (the worksheet's line shape, or the Extractor's .txt
// layout). The converters' checks all still apply, and a question count that disagrees with the
// PDF's own is reported.
// v17.11: measured on two real worksheets. Their pitch was set by a few 9pt lines, their choices
// were a paragraph of their own, one browser printed its footer at the page's left edge in body-size
// type, and the older one (exported before v17.7) printed numbered lines inside a question or answer
// as extra list items, so its printed numbers drift from the real ones on both sides of the key.
// One page's pdf.js text items -> visual lines {x, y, fs, text}, spaced like pdfLayoutText.
function n2aPdfPageLines(items){
  const lines=[];let cur=null,lastX=0,lastW=0;
  for(const it of items||[]){
    if(!it||typeof it.str!=='string'||!it.str)continue;
    const t=it.transform||[],x=t[4]??0,y=t[5]??0,fs=Math.max(4,Math.hypot(t[0]??12,t[1]??0))||12;
    if(!cur||Math.abs(y-cur.y)>fs*0.5){cur={x,y,fs,text:''};lines.push(cur);}
    else if(x-(lastX+lastW)>fs*0.25)cur.text+=' ';
    cur.text+=it.str;lastX=x;lastW=it.width??it.str.length*fs*0.5;
  }
  return lines.map(l=>({...l,text:l.text.replace(/\s+/g,' ').trim()})).filter(l=>l.text);
}
// Browser header/footer text: a date and time, a page counter ("1/2", "5 of 28"), a web or file
// address, or the print title as a hyphenated slug ("NCLEX-Practice-Questions-62-questions").
// v18.0 (review M23): the page-counter alternative matched any line starting "88/50 mm Hg…", "8/10 and…" or "1/2 tablet",
// so such a line was deleted as browser chrome when it was the first or last line on a page. A counter now stands alone or
// is followed by a date; the date, URL and title-slug alternatives still catch every browser footer.
// v21.10 (Phase 6 L7): keep case-insensitive page/date/URL matching while requiring uppercase/digit (or >=3 hyphens) on title slugs so ordinary wrapped clinical terms like "over-the-counter" or "end-of-life" are not stripped as browser print chrome, and widen PDF question numbers to 4 digits.
const N2A_PDF_CHROME=/^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}|(?:[Hh][Tt][Tt][Pp][Ss]?|[Ff][Ii][Ll][Ee]|[Aa][Bb][Oo][Uu][Tt]|[Bb][Ll][Oo][Bb]):\/\/|^(?:[Pp][Aa][Gg][Ee]\s+)?\d+\s*(?:\/|[Oo][Ff])\s*\d+\s*(?:$|\d{1,2}\/\d{1,2}\/\d{2,4})|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?:\s*[AaPp][Mm])?\s*$|^(?:(?=.*[A-Z0-9])[A-Za-z0-9]+(?:-[A-Za-z0-9]+){2,}|[a-z]+(?:-[a-z]+){3,})$/;
const N2A_PDF_NUM=/^\(?(\d{1,4})[.)]\s+/;
// pages: [[line]] -> blocks {text, x, fs, page, indent, heading}. A block is one paragraph, list
// item, heading or quote: a new one starts at a font-size change, at an outdent, after a gap wider
// than the line pitch, or on a new page unless that page continues the sentence.
function n2aPdfBlocks(pages){
  const all=[];
  (pages||[]).forEach((ls,page)=>{
    // pdf.js lists a browser's header and footer first or last on the page; they are dropped before
    // anything is measured, so a footer set at the page's left edge cannot define the margin.
    const keep=(ls||[]).filter(l=>l&&l.text);let a=0,b=keep.length;
    while(a<b&&a<3&&N2A_PDF_CHROME.test(keep[a].text))a++;
    while(b>a&&keep.length-b<3&&N2A_PDF_CHROME.test(keep[b-1].text))b--;
    for(const l of keep.slice(a,b))all.push({...l,page});
  });
  if(!all.length)return [];
  const weight=new Map();
  for(const l of all){const k=Math.round(l.fs*2)/2;weight.set(k,(weight.get(k)||0)+l.text.length);}
  const bodyFs=[...weight].sort((a,b)=>b[1]-a[1])[0][0];
  // The body's left edge. A list number is set to the left of its item, and a three-digit one
  // ("100.") reaches past the margin, so numbered lines do not define it.
  const numbered=l=>N2A_PDF_NUM.test(l.text);
  const sized=all.filter(l=>l.fs>=bodyFs*0.85),plain=sized.filter(l=>!numbered(l));
  const left=(plain.length?plain:sized).reduce((m,l)=>Math.min(m,l.x),Infinity);
  const lines=all.filter(l=>!(l.x<left-4&&!numbered(l))&&!(l.fs<bodyFs*0.85&&N2A_PDF_CHROME.test(l.text)));
  // The print stylesheet's line-height; a measured wrap gap between body-size lines can only lower
  // it. Smaller type (a 9pt note) has a tighter pitch and must not set the body's.
  let pitch=bodyFs*1.45;
  for(let i=1;i<lines.length;i++){const a=lines[i-1],b=lines[i],g=a.y-b.y;if(a.page===b.page&&Math.abs(a.fs-bodyFs)<0.3&&Math.abs(b.fs-bodyFs)<0.3&&g>b.fs*0.9&&g<pitch)pitch=g;}
  const blocks=[];let cur=null,prev=null;
  for(const l of lines){
    const gap=prev?prev.y-l.y:0,samePage=!!prev&&l.page===prev.page;
    // A paragraph split by a page break continues when the new page opens mid-sentence at its indent.
    const carried=!!prev&&!samePage&&/^\p{Ll}/u.test(l.text)&&Math.abs(l.x-prev.x)<=2&&Math.abs(l.fs-prev.fs)<=0.5;
    if(!cur||(!samePage&&!carried)||(samePage&&(Math.abs(l.fs-prev.fs)>0.5||l.x<prev.x-2||gap>pitch*1.09||gap<0))){
      cur={text:l.text,x:l.x,fs:l.fs,page:l.page,indent:l.x-left>3,heading:l.fs>bodyFs*1.1};blocks.push(cur);
    }else cur.text+=' '+l.text;
    prev=l;
  }
  return blocks;
}
const N2A_PDF_Q_HEAD=/^(?:nclex practice )?questions$/i,N2A_PDF_KEY_HEAD=/^answer key$/i;
function n2aPdfNoText(name){return {text:'',warnings:[name+': this PDF has no text layer (a scan or photo). Use the NCLEX images option for it.'],reviewAll:false};}
function n2aPdfExpected(blocks){for(const b of blocks){const m=b.text.match(/^(\d+) questions? (?:generated|extracted)\b/i);if(m)return parseInt(m[1],10);}return null;}
// A paragraph that is only a list of choices ("A. Spinach B. Bananas C. ...") -> one per line. The
// marks are followed in sequence (A, then B, then C), so a number or letter inside a choice ("by 2.")
// stays part of its text.
function n2aPdfChoiceLines(text){
  const first=text.match(/^\(?([1aA])[.)]\s+/);if(!first)return null;
  const numeric=first[1]==='1',out=[];let label=first[1].toUpperCase(),from=first[0].length;
  // v21.10 (Phase 6 L7): iterate up to 9 choices so choice 9 / I is pushed instead of silently dropped.
  for(let i=0;i<9;i++){
    const next=numeric?String(i+2):String.fromCharCode(66+i),cls=numeric?next:next+next.toLowerCase();
    // v18.0 (review M26): the first " D." after choice C was taken as choice D, so "…with vitamin D. D. Take…" cut C
    // short (an unflagged wrong key, and a GUID that differed from the .md import). A mark that follows sentence
    // punctuation is preferred; with none, the first mark is used as before.
    const rest=text.slice(from),all=i<8?[...rest.matchAll(new RegExp('\\s\\(?['+cls+'][.)](?=\\s)','g'))]:[],m=all.find(x=>/[.?!)\]"”']$/.test(rest.slice(0,x.index)))||all[0];
    if(!m||(numeric&&i+2>9)){out.push([label,text.slice(from).trim()]);break;}
    out.push([label,text.slice(from,from+m.index).trim()]);label=next;from+=m.index+m[0].length;
  }
  return out.length>=3&&out.every(([,t])=>t)?out.map(([l,t])=>l+'. '+t):null;
}
// Ordering steps ("___ Mitral area") and a calculation blank ("Answer: ____ mL/hr") back on their own lines.
function n2aPdfQuestionLines(text,ind){
  if(!/_{2,}/.test(text))return [ind+text];
  // v21.10 (Phase 3): match Answer: case-insensitively and only split non-Answer blanks when >=2 blanks appear (ordering steps), preserving single inline fill-in blanks in stems.
  let s=text.replace(/\s+(?=Answer:[ \t]*_{2,})/i,'\n');
  const nonAnsBlanks=(s.replace(/Answer:[ \t]*_{2,}/gi,'').match(/_{2,}/g)||[]).length;
  if(nonAnsBlanks>=2)s=s.replace(/(?<!Answer:[ \t]*)\s+(?=_{2,})/gi,'\n');
  const parts=s.split('\n');
  return [ind+parts[0],...parts.slice(1).map(x=>ind+'  '+x.trim())];
}
const N2A_PDF_LABEL_SPLIT=/\s+(?=Why[ \t]+(?:[A-Z1-9]|Step[ \t]+\d{1,2})[ \t]+is[ \t]+(?:correct|wrong|incorrect)\b|(?:Strategy|Tip|CJ|Tags|Rationale|Conditions)[ \t]*:)/;
// "N. ANSWER:", or an older worksheet's "N. CORRECT SEQUENCE:" / "N. SEQUENCE:" / "N. ORDER:".
// v21.10 (Phase 6 L7): widen answer numbers to 4 digits and guard null regex match in n2aPdfKeyLines.
const N2A_PDF_ANSWER=/^(\d{1,4})[.)][ \t]+([Aa][Nn][Ss][Ww][Ee][Rr]|(?:CORRECT[ \t]+)?(?:SEQUENCE|ORDER))[ \t]*:[ \t]*/;
// One "N. ANSWER: ..." paragraph -> the worksheet's ANSWER line, its ordering steps or worked
// calculation, and one line per "Why X is" / Strategy / Tags label.
function n2aPdfKeyLines(text,calcUnits,ind){
  const m=text.match(N2A_PDF_ANSWER);
  if(!m)return [ind+text];
  const parts=text.slice(m[0].length).split(N2A_PDF_LABEL_SPLIT);
  let head=parts[0].trim(),body=[];
  // An older worksheet's ordering answer explains its steps as "Step 1 (Why it is 1st): ...".
  const steps=head.split(/\s+(?=Step[ \t]+\d{1,2}\b)/);
  if(steps.length>1){head=steps[0].trim();body=steps.slice(1).map(s=>s.trim());}
  const marks=[...head.matchAll(/(?:^|\s)(\d{1,2})[.)]\s/g)],first=marks.findIndex(x=>x[1]==='1');
  if(first>=0&&!body.length){
    let j=first;while(j+1<marks.length&&+marks[j+1][1]===+marks[j][1]+1)j++;
    if(j>first){
      const at=k=>marks[k].index+(/\s/.test(marks[k][0][0])?1:0);
      for(let k=first;k<=j;k++)body.push(head.slice(at(k),k<j?at(k+1):head.length).trim());
      head=head.slice(0,at(first)).trim();
    }
  }
  const unit=calcUnits.get(m[1]);
  if(!body.length&&unit){
    const c=head.match(new RegExp('^([-\\d.,/]+[ \\t]*'+unit.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')[ \\t]+(\\S[\\s\\S]*)$'));
    if(c){head=c[1];body=[c[2]];}
  }
  return [ind+m[1]+'. '+m[2]+': '+head,...body.map(b=>ind+'  '+b),...parts.slice(1).map(p=>ind+'  '+p.trim())];
}
// v17.11: a numbered paragraph is a question when it asks one ("?"), carries its own choices or
// answer blank, or is followed by its choices or blank. Any other numbered paragraph between two
// questions is a numbered line of the question before it (a numbered choice or a lab value) that a
// worksheet exported before v17.7 printed as one more list item.
function n2aPdfIsQuestion(b,next){
  const body=b.text.replace(N2A_PDF_NUM,'');
  if(/\?/.test(body)||/_{2,}/.test(body)||n2aSplitStemOptions(body,true)[1].length>=3)return true;
  return !!next&&!next.heading&&!N2A_PDF_NUM.test(next.text)&&(/^\(?[Aa1][.)]\s/.test(next.text)||/_{2,}/.test(next.text));
}
// Rebuild a Generator worksheet PDF into the worksheet text n2aConvertText reads. Questions and
// answer entries are numbered in the order they appear, which is their real numbering even where
// the printed numbers drift; an entry printed twice under one number keeps that number. When the
// two counts disagree the printed numbers are used instead and every card is marked for review.
function n2aPdfToWorksheetText(blocks,name){
  if(!blocks.length)return n2aPdfNoText(name);
  // An Extractor PDF has no "N. ANSWER:" entries.
  if(!blocks.some(b=>N2A_PDF_ANSWER.test(b.text)))return x2aPdfToExportText(blocks,name);
  const pre=[],qs=[],keys=[],warnings=[];let section='';
  blocks.forEach((b,i)=>{
    if(b.heading&&N2A_PDF_KEY_HEAD.test(b.text)){section='key';return;}
    if(b.heading&&N2A_PDF_Q_HEAD.test(b.text)){section='q';return;}
    const num=b.text.match(N2A_PDF_NUM);
    if(section==='q'){
      if(num&&n2aPdfIsQuestion(b,blocks[i+1]))qs.push({printed:+num[1],text:b.text.slice(num[0].length),list:[],more:[]});
      else if(qs.length)(num?qs[qs.length-1].list:qs[qs.length-1].more).push(num?b.text.slice(num[0].length):b.text);
      // The document title also reads "NCLEX Practice Questions"; anything before the first question
      // (the FAILED VALIDATION stamp, the export notice) stays ahead of the questions.
      else pre.push(b.text);
    }else if(section==='key'){
      const a=b.text.match(N2A_PDF_ANSWER);
      if(a)keys.push({printed:+a[1],text:b.text.slice(a[1].length),list:[],more:[]});
      else if(keys.length)(num?keys[keys.length-1].list:keys[keys.length-1].more).push(num?b.text.slice(num[0].length):b.text);
    }else pre.push(b.text);
  });
  keys.forEach((k,i)=>{k.dup=i>0&&k.printed===keys[i-1].printed;});
  const answered=keys.filter(k=>!k.dup).length,inOrder=qs.length===answered;
  // v18.0 (review M28): with question and answer counts that disagree, questions kept their printed numbers, and the
  // first gap in them folded every later question into one card (6 cards from 11). Questions are now numbered in order
  // and each answer takes the number of the question that printed its number; an answer with no such question becomes
  // an orphan the converter names. Every card is still marked NeedsReview.
  const seqOf=new Map();qs.forEach((q,i)=>{q.n=i+1;if(!seqOf.has(q.printed))seqOf.set(q.printed,i+1);});
  let n=0,extra=qs.length,prevN=0;for(const k of keys){if(!k.dup)n++;k.n=inOrder?n:k.dup?prevN:(seqOf.get(k.printed)??++extra);prevN=k.n;}
  const drift=qs.some(q=>q.n!==q.printed)||keys.some(k=>k.n!==k.printed);
  const expected=n2aPdfExpected(blocks),reviewAll=!inOrder||(expected!==null&&qs.length!==expected);
  if(!inOrder)warnings.push(name+': '+qs.length+' questions and '+answered+' answers were found, so they could not be lined up in order and were paired by their printed numbers. Every card is marked NeedsReview; check each one against the PDF.');
  else if(drift)warnings.push(name+': this PDF was exported before v17.7, so its printed numbers drift where a question or answer contains a numbered list. Questions and answers were paired in order; the question numbers below are the real ones.');
  if(expected!==null&&qs.length!==expected)warnings.push(name+': the PDF says '+expected+' questions but '+qs.length+' were found. Check the cards against the PDF.');
  const calcUnits=new Map(),lines=[...pre.flatMap(t=>[t,'']),'## Questions',''];
  for(const q of qs){
    const c=[q.text,...q.more].join(' ').match(/Answer:[ \t]*_{2,}[ \t]*([^_\s][^_]*?)?\s*$/m);if(c&&c[1])calcUnits.set(String(q.n),c[1].trim());
    lines.push(...n2aPdfQuestionLines(q.n+'. '+q.text,''),...q.list.map((t,j)=>'  '+(j+1)+'. '+t));
    // Choices printed as a paragraph of their own go one per line, as in the .md.
    for(const t of q.more)lines.push(...(n2aPdfChoiceLines(t)||n2aPdfQuestionLines(t,'')).map(s=>'  '+s.trim()));
    lines.push('');
  }
  lines.push('## Answer Key','');
  // v18.0 (review M28): answers are written in their new number order, so an answer with no question (an orphan,
  // numbered after the last question) cannot sit between two others and fold the answers after it into itself.
  for(const k of keys.slice().sort((x,y)=>x.n-y.n)){
    lines.push(...n2aPdfKeyLines(k.n+k.text,calcUnits,''));
    k.list.forEach((t,j)=>{const parts=t.split(N2A_PDF_LABEL_SPLIT);lines.push('  '+(j+1)+'. '+parts[0].trim(),...parts.slice(1).map(p=>'  '+p.trim()));});
    // The rest of an entry that ran past a page break keeps its labels on their own lines.
    for(const t of k.more)lines.push(...t.split(N2A_PDF_LABEL_SPLIT).map(p=>'  '+p.trim()));
    lines.push('');
  }
  return {text:lines.join('\n'),warnings,reviewAll};
}
// Rebuild an Extractor PDF into the Extractor's own .txt layout. Question and answer numbers are
// the only numbered paragraphs at the body's left edge; numbered choices and numbered rationales
// print as indented list items.
function x2aPdfToExportText(blocks,name){
  if(!blocks.length)return n2aPdfNoText(name);
  const qs=[],keys=[],warnings=[];let section='',status=null,lastQ=0,lastK=0;
  for(const b of blocks){
    if(b.heading&&N2A_PDF_KEY_HEAD.test(b.text)){section='key';continue;}
    if(b.heading&&/^questions$/i.test(b.text)){section='q';continue;}
    const st=b.text.match(/^Extraction status:[ \t]*(.*)$/i);if(st){status=st[1].trim();continue;}
    const head=!b.indent&&!b.heading?b.text.match(/^(\d{1,4})\.(?:\s+([\s\S]*))?$/):null;
    if(section==='q'){
      if(head&&+head[1]===lastQ+1){lastQ=+head[1];qs.push({n:lastQ,lines:[(head[2]||'').trim()]});continue;}
      if(qs.length)qs[qs.length-1].lines.push(...(n2aPdfChoiceLines(b.text)||[b.text]).map(c=>'   '+c));
    }else if(section==='key'){
      if(head&&+head[1]===lastK+1){lastK=+head[1];keys.push({n:lastK,answer:(head[2]||'').trim(),rationale:[],meta:{}});continue;}
      if(!keys.length)continue;
      const k=keys[keys.length-1],m=b.text.match(/^\S{0,3}[ \t]*(Tip|Strategy|CJ):[ \t]*([\s\S]*)$/)||b.text.match(/^(Conditions):[ \t]*([\s\S]*)$/);
      if(m)k.meta[m[1].toLowerCase()]=m[2].trim();else k.rationale.push(b.text);
    }
  }
  const expected=n2aPdfExpected(blocks),label={tip:'Tip',strategy:'Strategy',cj:'CJ',conditions:'Conditions'};
  const out=['NCLEX PRACTICE QUESTIONS','',(expected??qs.length)+' questions',''];
  if(status)out.push('Extraction status: '+status,'');
  for(const q of qs)out.push(q.n+'. '+q.lines.join('\n'),'');
  out.push('','============================','ANSWER KEY','============================','');
  for(const k of keys){
    out.push(k.n+'. Answer: '+k.answer,'Rationale: '+k.rationale.join('\n'));
    for(const f of ['tip','strategy','cj','conditions'])if(k.meta[f])out.push(label[f]+': '+k.meta[f]);
    out.push('','---','');
  }
  return {text:out.join('\n'),warnings,reviewAll:false};
}
// v17.11: one converter for both exports. Each file goes to the converter built for its layout: the
// Extractor's .md (bold "**N.**" numbers under "## Answer Key") or .txt ("ANSWER KEY" between rules)
// to extract2anki's, everything else to nclex2anki's. Each keeps its own card IDs, so notes imported
// earlier from either script still update.
function n2aExportKind(text){
  const t=String(text).replace(/\r\n?/g,'\n');
  return X2A_TXT_KEY.test(t)||(X2A_MD_KEY.test(t)&&/^\*\*\d{1,4}\.\*\*/m.test(t))?'extract':'worksheet';
}
// sources: [{name, text, reviewAll}]. Returns {cards, warnings, kinds}.
function n2aConvertExports(sources,extraTags=[]){
  const cards=[],warnings=[],kinds=[],seen=new Set();let dupes=0;
  for(const s of sources){
    const kind=n2aExportKind(s.text),r=kind==='extract'?x2aConvertText(s.text,s.name,extraTags):n2aConvertText(s.text,s.name,extraTags);
    warnings.push(...r.warnings);kinds.push({name:s.name,kind,cards:r.cards.length});
    for(const c0 of r.cards){
      // nclex2anki writes the only raw quotes in its cards (attribute quotes) as '; extract2anki has none.
      const c=kind==='worksheet'?{...c0,front:c0.front.replace(/"/g,"'"),back:c0.back.replace(/"/g,"'")}:{...c0};
      if(s.reviewAll&&!c.tags.includes('NeedsReview'))c.tags=[...c.tags,'NeedsReview'];
      if(seen.has(c.guid)){dupes++;continue;}
      seen.add(c.guid);cards.push(c);
    }
  }
  if(dupes)warnings.push(dupes+' duplicate question(s) across inputs were dropped.');
  return {cards,warnings,kinds};
}

// ── img2anki: NCLEX question screenshots / photos, read by Gemini ──────────
// One Gemini call per image copies what it shows; everything after that is local: questions
// cut off at the bottom of one image are finished by the next, answer-key pages are matched by
// printed number, and optionally Gemini answers what the images never answer (labelled and
// tagged AI_Answer). Transcripts are cached for the session under the script's own key, and the
// cache can be saved and reloaded, so a run stopped by a quota limit resumes without re-reading.
const I2A_VERSION='1.0',I2A_PROMPT_VERSION='t1'; // bump I2A_PROMPT_VERSION when I2A_TRANSCRIBE_PROMPT changes
const I2A_MAX_RAW_BYTES=14*1024*1024; // Gemini's ~20 MB inline ceiling less base64's third
const I2A_AI_BATCH=8;
const I2A_IMAGE_EXT=['jpg','jpeg','png','webp','heic','heif'];
// NOT one of the 13 frozen constants. Copied verbatim from img2anki.py so transcripts cached by
// the script and by the suite are interchangeable.
const I2A_TRANSCRIBE_PROMPT=`You are transcribing NCLEX-style practice questions from ONE image: a screenshot of a question bank, a photo of a review-book page, or a scan.

Your ONLY job is to reproduce what the image shows. You are not answering, teaching, correcting, or summarizing. A later step builds flashcards from your output and never sees this image, so anything you add, fix, or reword becomes indistinguishable from the source and nobody can catch it.

ABSOLUTE RULES
1. VERBATIM. Copy wording exactly, including punctuation, capitalization, abbreviations ("NGT" stays "NGT"), arrows, inequalities, degree signs and units. Do not rephrase, condense, join, split, or expand anything.
2. NEVER GUESS A NUMBER. If any digit, decimal point, unit, or inequality is not certain, write [?] in its place and list it in "unreadable". A missing number is recoverable; a wrong number is not.
3. NO OUTSIDE KNOWLEDGE. Never supply an answer or rationale the image does not show. If the image shows no correct answer, "answer" is null. If it shows no rationale, leave the rationale fields empty.
4. THE CORRECT ANSWER IS NOT THE TEST-TAKER'S PICK. Question-bank screenshots often mark the option the user chose ("Your answer", red, an X, "Incorrect") as well as the correct one ("Correct answer", green, a check mark). "answer" is ONLY the option shown as correct. If the image shows which option was chosen but not which is correct, "answer" is null.
5. IGNORE SCREEN CHROME: timers, "Question 3 of 75" counters (but DO use a printed question number), navigation buttons, "% of people chose this", flags, highlighting tools, ads, and anything else that is not the question, its answer, or its explanation.
6. OPTION LABELS. Use labels as printed (A-F or 1-6). If the choices are unlabeled (radio buttons, check boxes), label them A, B, C ... in the order shown and set "labels_assigned" to true.

ITEMS
List every item in reading order. "kind" is one of:
  "question"      a question stem (with its choices if shown), plus its answer and explanation if the image shows them.
  "answer_only"   an answer-key entry for a question whose stem is NOT in this image, such as the answer pages at the back of a chapter. Give its printed number.
  "continuation"  content at the very TOP of the image that finishes a question begun on an earlier image (leftover choices, or its answer and explanation) and has no stem of its own. Only the first item can be a continuation.
A question cut off at the BOTTOM of the image is still a "question": transcribe what is visible and set "cut_off" to true.

"format" is one of: "multiple_choice" (one answer), "select_all" ("select all that apply" or more than one answer), "ordering" (put the steps in order), "fill_in" (calculation or typed answer), "other" (hot spot, matrix, bowtie, drag-and-drop, case-study grid).

EXHIBITS. If the question depends on a picture, graph, ECG strip, chart excerpt, or table, say what it is in "exhibit" (for example "ECG rhythm strip"). Transcribe any text and values it contains into the stem, verbatim. Do not interpret it.

"answer": the correct label(s) exactly as shown, e.g. "B" or "A, C, E"; for ordering the sequence, e.g. "3, 1, 4, 2"; for fill_in the value with its unit; null when not shown.
"answer_evidence": "printed" when the answer is stated in text ("Answer: B", "Correct answer: B"), "marked" when it is shown only by color, a check mark, or similar, null when there is no answer.
"option_rationales": one entry per choice the explanation discusses on its own, verdict "correct" or "incorrect" only when the image says so.
"rationale": the explanation text that is not tied to a single choice, verbatim.
"extras": any other labeled block that belongs to the question (Test-Taking Strategy, Client Need, Topic, Clinical Judgment, Tip), with its heading exactly as printed.

Return ONLY this JSON object, with no commentary:
{
  "items": [
    {
      "kind": "question",
      "number": "printed question number as a string, or null",
      "format": "multiple_choice",
      "stem": "question text verbatim, or null",
      "options": [{"label": "A", "text": "verbatim"}],
      "labels_assigned": false,
      "answer": null,
      "answer_evidence": null,
      "option_rationales": [{"label": "A", "verdict": "incorrect", "text": "verbatim"}],
      "rationale": null,
      "extras": [{"heading": "Test-Taking Strategy", "text": "verbatim"}],
      "exhibit": null,
      "cut_off": false,
      "legibility": "clean or uncertain or unreadable",
      "unreadable": ["short description of each thing you could not read"]
    }
  ]
}
If the image contains no question content, return {"items": []}.`;
const I2A_ANSWER_PROMPT=`You are an NCLEX-RN item writer and nursing educator. For each question below, determine the correct answer and explain every option.

Rules:
- Answer by current NCLEX-RN standards and current evidence-based nursing practice.
- "select_all": list EVERY correct option. "ordering": give the full sequence of option labels. "fill_in": give the value with its unit and show the calculation in "rationale".
- Write a rationale for EVERY option (except fill_in): why it is correct or why it is wrong, one or two sentences, tied to the specific clinical facts in the stem.
- Use only facts stated in the stem. Do not assume labs, ages, orders, or history that are not there.
- If a KEYED ANSWER is given, it came from the source material. Explain it. If you are confident it is wrong, still explain the keyed answer's options as asked, set "agrees_with_key" to false, and give the reason in "key_dispute". Otherwise "agrees_with_key" is true. With no keyed answer it is null.

Return ONLY JSON:
{"answers": [{"id": "the question id", "answer": "B", "option_rationales": [{"label": "A", "verdict": "correct or incorrect", "text": "..."}], "rationale": "one short paragraph on the key concept", "strategy": "one test-taking strategy, or null", "agrees_with_key": null, "key_dispute": null}]}

QUESTIONS:
`;
const I2A_KINDS=['question','answer_only','continuation'],I2A_FORMATS=['multiple_choice','select_all','ordering','fill_in','other'];
// v21.6: standard JSON Schema envelopes for img2anki transcription and AI answer batches.
// v21.10 (Phase 5 M6): require legibility with strict enum plus enum constraints on answer_evidence and option_rationales[].verdict so omitted/variant values cannot trigger false NeedsReview flags.
const I2A_TRANSCRIBE_JSON_SCHEMA={type:'object',required:['items'],properties:{items:{type:'array',items:{type:'object',required:['kind','format','legibility'],properties:{kind:{type:'string',enum:['question','answer_only','continuation']},number:{type:['string','null']},format:{type:'string',enum:['multiple_choice','select_all','ordering','fill_in','other']},stem:{type:['string','null']},options:{type:'array',items:{type:'object',required:['label','text'],properties:{label:{type:'string'},text:{type:'string'}}}},labels_assigned:{type:'boolean'},answer:{type:['string','null']},answer_evidence:{anyOf:[{type:'string',enum:['printed','marked']},{type:'null'}]},option_rationales:{type:'array',items:{type:'object',required:['label','text'],properties:{label:{type:'string'},verdict:{anyOf:[{type:'string',enum:['correct','incorrect']},{type:'null'}]},text:{type:'string'}}}},rationale:{type:['string','null']},extras:{type:'array',items:{type:'object',required:['heading','text'],properties:{heading:{type:'string'},text:{type:'string'}}}},exhibit:{type:['string','null']},cut_off:{type:'boolean'},legibility:{type:'string',enum:['clean','uncertain','unreadable']},unreadable:{type:'array',items:{type:'string'}}}}}}};
const I2A_ANSWER_JSON_SCHEMA={type:'object',required:['answers'],properties:{answers:{type:'array',items:{type:'object',required:['id','answer','rationale'],properties:{id:{type:'string'},answer:{type:'string'},option_rationales:{type:'array',items:{type:'object',required:['label','verdict','text'],properties:{label:{type:'string'},verdict:{type:'string'},text:{type:'string'}}}},rationale:{type:'string'},strategy:{type:['string','null']},agrees_with_key:{type:['boolean','null']},key_dispute:{type:['string','null']}}}}}};
// Never trust the model's JSON shape.
function i2aS(v){
  if(v===null||v===undefined)return '';
  if(Array.isArray(v))return v.map(i2aS).filter(Boolean).join(', ');
  if(typeof v==='boolean')return v?'True':'False';
  return n2aPyStrip(String(v));
}
function i2aNormalizeItem(it){
  if(!it||typeof it!=='object'||Array.isArray(it))return null;
  let kind=i2aS(it.kind).toLowerCase();kind=I2A_KINDS.includes(kind)?kind:'question';
  // v21.10 (Phase 3): strip balanced parens "(A)" -> "A" instead of leaving dangling "(".
  const fmt=i2aS(it.format).toLowerCase(),label=v=>i2aS(v).toUpperCase().replace(/^\(([^()]+)\)$/,'$1').replace(/[.)]+$/,'');
  const opts=[];
  for(const o of Array.isArray(it.options)?it.options:[])if(o&&typeof o==='object'&&i2aS(o.text))opts.push([label(o.label)||String.fromCharCode(65+opts.length),i2aS(o.text)]);
  const whys=[];
  for(const o of Array.isArray(it.option_rationales)?it.option_rationales:[])if(o&&typeof o==='object'&&i2aS(o.text)){const v=i2aS(o.verdict).toLowerCase();whys.push([label(o.label),['correct','incorrect'].includes(v)?v:'',i2aS(o.text)]);}
  const extras=(Array.isArray(it.extras)?it.extras:[]).filter(e=>e&&typeof e==='object'&&i2aS(e.text)).map(e=>[i2aS(e.heading)||'Note',i2aS(e.text)]);
  const leg=i2aS(it.legibility).toLowerCase(),num=i2aS(it.number).match(/\d+/); // "Q12", "Question 12", "12." -> "12"
  return {
    kind,number:num?(num[0].replace(/^0+/,'')||'0'):null,
    format:I2A_FORMATS.includes(fmt)?fmt:(/select all/i.test(i2aS(it.stem))?'select_all':opts.length?'multiple_choice':'other'),
    stem:i2aS(it.stem),options:opts,labels_assigned:!!it.labels_assigned,
    answer:i2aS(it.answer),answer_evidence:i2aS(it.answer_evidence),
    whys,rationale:i2aS(it.rationale),extras,exhibit:i2aS(it.exhibit),cut_off:!!it.cut_off,
    legibility:['clean','uncertain','unreadable'].includes(leg)?leg:'uncertain',
    unreadable:Array.isArray(it.unreadable)?it.unreadable.map(i2aS).filter(Boolean):[],
  };
}
function i2aNormalizeTranscript(obj){
  const items=obj&&typeof obj==='object'&&!Array.isArray(obj)?obj.items:Array.isArray(obj)?obj:null;
  if(!Array.isArray(items))throw Object.assign(new Error('reply was not an item list'),{i2aContent:true});
  return items.map(i2aNormalizeItem).filter(Boolean);
}
// Copy answer/rationale fields from a continuation or key entry into a question.
function i2aMergeAnswer(q,src,image){
  const conflict=!!(q.answer&&src.answer&&q.answer!==src.answer);
  if(src.answer&&!q.answer){q.answer=src.answer;q.answer_evidence=src.answer_evidence;q.answer_image=image;}
  const have=new Set(q.whys.map(w=>w[0]));
  q.whys=[...q.whys,...src.whys.filter(w=>!have.has(w[0]))];
  if(src.rationale)q.rationale=(q.rationale+'\n\n'+src.rationale).trim();
  q.extras=[...q.extras,...src.extras];q.unreadable=[...q.unreadable,...src.unreadable];
  // v21.10 (Phase 3): preserve worst legibility (unreadable > uncertain > clean) so a later 'uncertain' cannot downgrade 'unreadable'.
  const legRank=v=>v==='unreadable'?2:v==='uncertain'?1:0;
  if(legRank(src.legibility)>legRank(q.legibility))q.legibility=src.legibility;
  return conflict;
}
// transcripts: [[imageName, items]] in page order. Returns {questions, warnings}.
function i2aAssemble(transcripts){
  const questions=[],keys=[],warnings=[];
  // v17.15 (review H9): a continuation at the top of an image was always merged into the last QUESTION read in the
  // run. When an answer page's explanation ran onto the next answer page, its text landed on the last question of
  // the question pages (one card got another question's rationale, unflagged). It now joins whatever the previous
  // image ended with: that answer-key entry, or that question; anything else is handled as before.
  let tail=null;
  for(const [img,items] of transcripts){
    const before=tail;tail=null;
    items.forEach((src,idx)=>{
      const it={...src},where=img+' item '+(idx+1);
      if(it.kind==='continuation'){
        if(idx===0&&before&&before.key&&!(it.number&&before.key.number&&it.number!==before.key.number)){
          if(i2aMergeAnswer(before.key,it,img))warnings.push(where+': continuation gives answer '+it.answer+' but answer-key entry '+before.key.number+' ('+before.key.image+') already said '+before.key.answer+'.');
          before.key.cut_off=it.cut_off;tail=before;return;
        }
        const prev=before&&before.q?before.q:null;
        const renumbered=it.number&&prev&&prev.number&&it.number!==prev.number;
        if(idx===0&&prev&&prev.images[prev.images.length-1]!==img&&!renumbered){
          // A complete question followed by a page that is not in the run cannot be told apart from a real
          // continuation, so a join onto a question not marked cut off is kept but marked for review.
          if(!prev.cut_off)prev.flags.push('text from '+img+' was joined to it although it was not marked cut off on '+prev.images[prev.images.length-1]);
          // v21.10 (Phase 3): when a page break cuts mid-option and continuation puts the remainder in it.stem, append it onto the last option (and flag for review) instead of silently dropping it; append duplicate cut-off option labels too.
          if(it.stem){
            if(!prev.options.length)prev.stem=n2aPyStrip(prev.stem+' '+it.stem);
            else{const lastOpt=prev.options[prev.options.length-1];prev.options=[...prev.options.slice(0,-1),[lastOpt[0],n2aPyStrip(lastOpt[1]+' '+it.stem)]];prev.flags.push('continued option text from '+img+' appended to option '+lastOpt[0]);}
          }
          const byLabel=new Map(prev.options.map((o,oi)=>[o[0],oi]));
          const nextOpts=prev.options.map(o=>[...o]);
          for(const o of it.options){
            if(byLabel.has(o[0])){
              const oi=byLabel.get(o[0]);
              if(o[1]&&!nextOpts[oi][1].includes(o[1])){nextOpts[oi][1]=n2aPyStrip(nextOpts[oi][1]+' '+o[1]);prev.flags.push('continued option '+o[0]+' text merged from '+img);}
            }else{byLabel.set(o[0],nextOpts.length);nextOpts.push([...o]);}
          }
          prev.options=nextOpts;
          if(i2aMergeAnswer(prev,it,img)){warnings.push(where+': continuation gives answer '+it.answer+' but '+prev.images[0]+' already said '+prev.answer+'.');prev.flags.push('conflicting answers across images');}
          prev.images.push(img);prev.cut_off=it.cut_off;tail=before;return;
        }
        if(!it.number){warnings.push(where+': text continued from an earlier image that is not in this run - ignored.');return;}
        it.kind='answer_only';
      }
      if(it.kind==='answer_only'){
        if(!it.number){warnings.push(where+': answer-key entry with no question number - ignored.');return;}
        const key={...it,image:img,after:questions.length,used:false};keys.push(key);tail={key};return;
      }
      const q={...it,images:[img],answer_image:it.answer?img:'',flags:[],ai:null};questions.push(q);tail={q};
    });
  }
  questions.forEach((q,qi)=>{
    if(q.answer||!q.number)return;
    const cands=keys.filter(k=>!k.used&&k.number===q.number),later=cands.filter(k=>k.after>qi),pool=later.length?later:cands,pick=pool[0];
    if(pick){
      // v18.0 (review L29) + v21.10 (Phase 3): check ambiguity across pool (including preceding answer keys when later.length===0).
      if(pool.length>1){
        const msg=pool.length+' answer-key entries carry this number; used the one in '+pick.image;
        const waiting=questions.filter((o,oi)=>oi>=qi&&!o.answer&&o.number===q.number).length;
        if(pool.length>waiting)q.flags.push(msg);else warnings.push('Q'+q.number+' ('+q.images[0]+'): '+msg+'.');
      }
      pick.used=true;i2aMergeAnswer(q,pick,pick.image);
    }
  });
  const unused=keys.filter(k=>!k.used);
  if(unused.length)warnings.push('answer-key entries with no matching question in this run: '+unused.map(k=>k.number+' ('+k.image+')').join(', ')+'.');
  return {questions,warnings};
}
// 'B' / 'A, C, and E' / '1 and 4' -> labels; falls back to matching the choice text.
// v21.10 (Phase 6 L2): delegate to shared n2aMatchAnswerLabels with allowParens=true.
function i2aAnswerLabels(answer,options){
  return n2aMatchAnswerLabels(answer,options,true);
}
// 'answer' = no answer anywhere; 'rationale' = keyed but nothing explains it.
function i2aNeedsAi(q){
  if(q.format==='other'||q.exhibit)return null;
  if(!q.answer)return 'answer';
  if(!q.whys.length&&!q.rationale)return 'rationale';
  return null;
}
// Same basis as nclex2anki, so the same question imported both ways is one note.
function i2aGuid(q){return 'n2a'+n2aSha1Hex(n2aGuidBasis(q.stem+'\x1f'+q.options.map(([,t])=>t).join('\x1f')+'\x1f')).slice(0,20);}
function i2aQid(q){return i2aGuid(q).slice(3,15);}
function i2aAnswerBatchText(batch){
  const lines=[];
  for(const q of batch){
    lines.push('id: '+i2aQid(q)+'\nformat: '+q.format+'\n'+q.stem);
    lines.push(...q.options.map(([l,t])=>l+'. '+t));
    lines.push(q.answer?'KEYED ANSWER: '+q.answer+'\n':'KEYED ANSWER: none\n');
  }
  return I2A_ANSWER_PROMPT+lines.join('\n');
}
// v21.10 (Phase 3): include keyed-answer digest in cache.ai keys for rationale mode while staying compatible with unkeyed img2anki.py caches.
function i2aAiCacheKey(q,model){const ans=String(q&&q.answer||'').trim();return ans?(i2aQid(q)+'|'+model+'|key:'+n2aSha1Hex(ans).slice(0,12)):(i2aQid(q)+model);}
// Apply cached AI answers (cache: {qid+model: answer object}) to the questions that need them.
function i2aApplyAi(questions,cache,model){
  const warnings=[];
  for(const q of questions.filter(i2aNeedsAi)){
    const k=i2aAiCacheKey(q,model),a=cache&&Object.hasOwn(cache,k)?cache[k]:null;
    if(!a||typeof a!=='object'||Array.isArray(a))continue;
    // v19.0 + v21.10 (Phase 3): strip balanced parens and trailing punctuation from AI rationale labels.
    const whys=(Array.isArray(a.option_rationales)?a.option_rationales:[]).filter(w=>w&&typeof w==='object'&&i2aS(w.text)).map(w=>[i2aS(w.label).toUpperCase().replace(/^\(([^()]+)\)$/,'$1').replace(/[.)]+$/,''),i2aS(w.verdict).toLowerCase(),i2aS(w.text)]);
    q.ai={mode:i2aNeedsAi(q),answer:i2aS(a.answer),whys,rationale:i2aS(a.rationale),strategy:i2aS(a.strategy),agrees:a.agrees_with_key,dispute:i2aS(a.key_dispute)};
    if(q.ai.mode==='answer'){q.answer=q.ai.answer;q.answer_evidence='ai';}
    else{
      q.whys=whys;q.rationale=q.ai.rationale;
      if(q.ai.strategy)q.extras=[...q.extras,['Strategy (AI)',q.ai.strategy]];
      if(q.ai.agrees===false){q.flags.push('AI disputes the keyed answer');warnings.push('Q'+(q.number||'?')+' ('+q.images[0]+'): AI disputes the keyed answer '+q.answer+': '+q.ai.dispute.slice(0,140));}
    }
  }
  return warnings;
}
const I2A_AI_STYLE='margin:.3em 0 .6em;padding:.35em .6em;border:1px dashed #b07d1a;border-radius:4px;font-size:.88em';
const I2A_NCLEX_TYPE={multiple_choice:'MCQ',select_all:'SATA',ordering:'Ordering',fill_in:'Calculation',other:'Unknown'};
function i2aRenderFront(q){
  const p=["<div style='text-align:left'>",'<div>'+n2aEsc(q.stem)+'</div>'];
  if(q.exhibit)p.push("<div style='margin-top:.5em;font-size:.9em'><i>[Exhibit: "+n2aEsc(q.exhibit)+' - see '+n2aEsc(q.images[0])+']</i></div>');
  if(q.options.length){p.push("<div style='margin-top:.8em'>");p.push(...q.options.map(([l,t])=>"<div style='margin:.4em 0'><b>"+n2aEsc(l)+'.</b> '+n2aEsc(t)+'</div>'));p.push('</div>');}
  if(q.format==='fill_in')p.push("<div style='margin-top:.8em'><i>Answer: ______</i></div>");
  p.push('</div>');return p.join('');
}
function i2aRenderBack(q,labels){
  const opts=new Map(q.options),ai=q.ai;
  let head='Answer: '+q.answer;
  if(labels.length===1&&opts.has(labels[0])&&!q.answer.toLowerCase().includes(opts.get(labels[0]).toLowerCase()))head+=' — '+opts.get(labels[0]);
  const p=["<div style='text-align:left'>"];
  if(ai&&ai.mode==='answer')p.push("<div style='"+I2A_AI_STYLE+"'>⚠ <b>AI-generated answer and rationales</b> - your images did not show the answer. Check it against your source.</div>");
  else if(ai)p.push("<div style='"+I2A_AI_STYLE+"'>Answer from your source; <b>rationales are AI-written</b>.</div>");
  p.push("<div style='font-size:1.05em'><b>"+n2aEsc(head)+'</b></div>');
  if(ai&&ai.agrees===false&&ai.dispute)p.push("<div style='"+I2A_AI_STYLE+"'>⚠ <b>AI disagrees with this key:</b> "+n2aEsc(ai.dispute)+'</div>');
  const why=new Map((ai&&ai.mode==='answer'?ai.whys:q.whys).map(w=>[w[0],w])),ordering=q.format==='ordering';
  if(q.options.length&&!ordering&&(why.size||labels.length)){
    for(const [lab,txt] of q.options){
      const w=why.get(lab),correct=labels.includes(lab);
      if(!w&&!correct)continue; // only a general rationale: highlight the key
      let row='<b>'+(correct?'✓':'✗')+' '+n2aEsc(lab)+'.</b> '+n2aEsc(txt);
      if(w)row+="<div style='margin-top:.25em'>"+n2aEsc(w[2])+'</div>';
      p.push("<div style='"+(correct?N2A_OK_STYLE:N2A_NO_STYLE)+"'>"+row+'</div>');
    }
  }else if(ordering&&why.size)p.push(...[...why].map(([l,w])=>"<div style='margin:.35em 0'><b>"+n2aEsc(l)+'.</b> '+n2aEsc(w[2])+'</div>'));
  const rationale=ai&&ai.mode==='answer'?ai.rationale:q.rationale;
  if(rationale)p.push("<div style='margin-top:.7em'><b>Rationale:</b> "+n2aEsc(rationale)+'</div>');
  const extras=[...q.extras];
  if(ai&&ai.mode==='answer'&&ai.strategy)extras.push(['Strategy (AI)',ai.strategy]);
  for(const [h,text] of extras)p.push("<div style='margin-top:.6em'><b>"+n2aEsc(h)+':</b> '+n2aEsc(text)+'</div>');
  const src=q.images.join(', ')+(q.answer_image&&!q.images.includes(q.answer_image)?' (answer: '+q.answer_image+')':'');
  p.push("<div style='margin-top:.7em;font-size:.8em;opacity:.65'><i>From: "+n2aEsc(src)+'</i></div>');
  p.push('</div>');return p.join('');
}
function i2aBuildCards(questions,sourceTag,extraTags=[]){
  const cards=[],warnings=[],seen=new Set();
  for(const q of questions){
    const where='Q'+(q.number||'?')+' ('+q.images[0]+')';
    if(!q.stem){warnings.push(where+': SKIPPED - no question stem was readable.');continue;}
    if(!q.answer){
      const why=q.exhibit?' (has an exhibit, so it is not sent for an AI answer)':q.format==='other'?' (unsupported format)':q.ai?' (AI returned no answer for it)':' - tick "Have Gemini answer" to have Gemini answer it';
      warnings.push(where+': SKIPPED - no answer in the images'+why+'.');continue;
    }
    const flags=[...q.flags],tags=[];
    const labels=q.options.length&&q.format!=='ordering'?i2aAnswerLabels(q.answer,q.options):[];
    const valid=new Set(q.options.map(([l])=>l)),choice=['multiple_choice','select_all'].includes(q.format);
    if(choice&&!q.options.length)flags.push('no answer choices were read');
    if(q.options.length&&choice){
      if(!labels.length)flags.push('could not tell which choice the answer '+n2aRepr(q.answer.slice(0,40))+' means');
      else if(labels.some(l=>!valid.has(l)))flags.push('answer '+labels.join(',')+' is not among the choices');
      else if(q.format==='multiple_choice'&&labels.length>1)flags.push('one-answer item keyed with '+labels.length+' answers');
      const whys=q.ai&&q.ai.mode==='answer'?q.ai.whys:q.whys;
      const bad=whys.filter(w=>w[1]&&(w[1]==='correct')!==labels.includes(w[0])).map(w=>w[0]);
      if(labels.length&&bad.length)flags.push('rationale verdict for '+bad.join(', ')+' disagrees with the answer');
      if(q.ai&&q.ai.mode==='answer'){const got=new Set(whys.map(w=>w[0])),missing=[...valid].filter(l=>!got.has(l)).sort();if(missing.length)flags.push('AI gave no rationale for '+missing.join(', '));}
    }
    // v21.10 (Phase 3): scan rationale, option rationales, and extras for [?] too, skip empty n2aTagSafe tags, and deduplicate tags via n2aDedupeTags.
    const allScanText=q.stem+q.answer+q.options.map(([,t])=>t).join('')+q.rationale+q.whys.map(w=>w[2]).join('')+q.extras.map(([,t])=>t).join('');
    if(q.legibility!=='clean'||q.unreadable.length||allScanText.includes('[?]'))flags.push('Gemini could not read everything: '+(q.unreadable.join('; ')||q.legibility));
    if(q.cut_off)flags.push('cut off at the bottom of '+q.images[q.images.length-1]+' and not continued on the next image');
    if(q.exhibit){tags.push('Exhibit');flags.push('depends on an exhibit ('+q.exhibit+') that is not on the card');}
    if(q.answer_evidence==='marked')tags.push('Answer::Marked');
    if(!q.whys.length&&!q.rationale&&!q.ai){tags.push('NoRationale');warnings.push(where+': no rationale in the images; card has the answer only.');}
    if(q.ai)tags.push(q.ai.mode==='answer'?'AI_Answer':'AI_Rationale');
    tags.push('NCLEX_Type::'+I2A_NCLEX_TYPE[q.format]);
    const safeSrc=sourceTag?n2aTagSafe(sourceTag):'';
    if(safeSrc)tags.push('Source::'+safeSrc);
    tags.push(...extraTags.filter(t=>t.trim()).map(n2aTagSafe).filter(Boolean));
    if(flags.length){tags.push('NeedsReview');warnings.push(...flags.map(f=>where+': '+f+'.'));}
    const guid=i2aGuid(q);
    if(seen.has(guid)){warnings.push(where+': duplicate of an earlier question - dropped.');continue;}
    seen.add(guid);
    cards.push({front:i2aRenderFront(q),back:i2aRenderBack(q,labels),tags:n2aDedupeTags(tags),guid,type:I2A_NCLEX_TYPE[q.format]});
  }
  return {cards,warnings};
}
// v18.3: the image converter could only write an Anki file, so questions read from photos could not be printed or
// worked on paper. The same assembled questions now also make a printable worksheet in the Extractor's layout:
// questions first, then the answer key on its own page. Transcribed text is escaped so a "*", "#" or "1." read from
// an image prints as itself rather than as Markdown. A question with no answer is still printed, and says so.
function i2aMdEsc(s){
  return String(s).replace(/\r\n?/g,'\n').replace(/([\\`*_[\]<>|~])/g,'\\$1')
    .replace(/^([ \t]*)([#>+=-])/gm,'$1\\$2').replace(/^([ \t]*\d{1,9})([.)])/gm,'$1\\$2').replace(/\n/g,'  \n');
}
function i2aWorksheetMd(questions){
  const seen=new Set(),list=[];
  for(const q of questions){if(!q.stem)continue;const g=i2aGuid(q);if(seen.has(g))continue;seen.add(g);list.push(q);}
  if(!list.length)return {md:'',count:0};
  let out='# NCLEX Practice Questions\n\n**'+list.length+' question'+(list.length===1?'':'s')+'** read from question images.\n\n---\n\n## Questions\n\n';
  list.forEach((q,i)=>{
    out+='**'+(i+1)+'.** '+i2aMdEsc(q.stem)+'\n\n';
    if(q.exhibit)out+='*[Exhibit: '+i2aMdEsc(q.exhibit)+' - see '+i2aMdEsc(q.images[0])+']*\n\n';
    if(q.options.length)out+=q.options.map(([l,t])=>i2aMdEsc(l)+'. '+i2aMdEsc(t)).join('  \n')+'\n\n';
    if(q.format==='fill_in')out+='Answer: ______\n\n';
  });
  out+='<div class="pagebreak"></div>\n\n## Answer Key\n\n';
  list.forEach((q,i)=>{
    const ai=q.ai,aiAnswer=!!(ai&&ai.mode==='answer');
    if(!q.answer){out+='**'+(i+1)+'.** No answer in the images'+(q.exhibit||q.format==='other'?'.':ai?'; AI returned no answer for it.':'; tick "Have Gemini answer" to have Gemini answer it.')+'\n\n---\n\n';return;}
    const labels=q.options.length&&q.format!=='ordering'?i2aAnswerLabels(q.answer,q.options):[],opts=new Map(q.options);
    let head=q.answer;
    if(labels.length===1&&opts.has(labels[0])&&!q.answer.toLowerCase().includes(opts.get(labels[0]).toLowerCase()))head+=' — '+opts.get(labels[0]);
    out+='**'+(i+1)+'.** '+i2aMdEsc(head)+'\n\n';
    if(aiAnswer)out+='> ⚠ **AI-generated answer and rationales** - your images did not show the answer. Check it against your source.\n\n';
    else if(ai)out+='> Answer from your source; **rationales are AI-written**.\n\n';
    if(ai&&ai.agrees===false&&ai.dispute)out+='> ⚠ **AI disagrees with this key:** '+i2aMdEsc(ai.dispute)+'\n\n';
    const why=new Map((aiAnswer?ai.whys:q.whys).map(w=>[w[0],w])),rows=[];
    if(q.options.length&&q.format!=='ordering'){
      for(const [lab,txt] of q.options){
        const w=why.get(lab),correct=labels.includes(lab);
        if(!w&&!correct)continue;
        rows.push((correct?'✓ ':'✗ ')+'**'+i2aMdEsc(lab)+'.** '+i2aMdEsc(txt)+(w?' — '+i2aMdEsc(w[2]):''));
      }
    }else for(const [l,w] of why)rows.push('**'+i2aMdEsc(l)+'.** '+i2aMdEsc(w[2]));
    if(rows.length)out+=rows.join('  \n')+'\n\n';
    const rationale=aiAnswer?ai.rationale:q.rationale;
    if(rationale)out+='**Rationale:** '+i2aMdEsc(rationale)+'\n\n';
    const extras=[...q.extras];
    if(aiAnswer&&ai.strategy)extras.push(['Strategy (AI)',ai.strategy]);
    for(const [h,text] of extras)out+='**'+i2aMdEsc(h)+':** '+i2aMdEsc(text)+'\n\n';
    const src=q.images.join(', ')+(q.answer_image&&!q.images.includes(q.answer_image)?' (answer: '+q.answer_image+')':'');
    out+='*From: '+i2aMdEsc(src)+'*\n\n---\n\n';
  });
  return {md:out,count:list.length};
}
// v18.0 (review L28): macOS names screenshots "… at 9.05.12 AM" / "… at 1.02.03 PM", so 1 PM sorted before 9 AM and
// 12 AM after 11 AM. A 12-hour clock time is read as 24-hour (12 AM = 0) before the natural sort. The port kept
// img2anki.py's plain natural sort, so for such names the suite's image order now differs from the script's.
function i2aNaturalKey(name){
  const s=String(name).toLowerCase().replace(/(?<!\d)(\d{1,2})([.:])(\d{2})(\2\d{2})?\s*([ap])m(?![a-z])/g,(all,h,sep,mm,ss,ap)=>{const n=parseInt(h,10);return n<1||n>12?all:(n%12+(ap==='p'?12:0))+sep+mm+(ss||'');});
  return s.split(/(\d+)/).map(t=>/^\d+$/.test(t)?parseInt(t,10):t);
}
function i2aNaturalCompare(a,b){ // "shot 2" before "shot 10"
  const x=i2aNaturalKey(a),y=i2aNaturalKey(b);
  for(let i=0;i<Math.min(x.length,y.length);i++){if(x[i]===y[i])continue;if(typeof x[i]===typeof y[i])return x[i]<y[i]?-1:1;return typeof x[i]==='number'?-1:1;}
  return x.length-y.length;
}
// v20.2: null-prototype cache maps and explicit prototype-key guards prevent untrusted transcripts JSON from polluting Object.prototype.
function i2aEmptyCache(){return {tool:'img2anki '+I2A_VERSION,images:Object.create(null),ai:Object.create(null)};}
// Accepts the script's <output>_transcripts.json as well as one saved from here.
function i2aMergeCache(cache,loaded){
  if(!loaded||typeof loaded!=='object'||!loaded.images||typeof loaded.images!=='object'||Array.isArray(loaded.images))throw new Error('not an img2anki transcripts file');
  let n=0;
  for(const [k,v] of Object.entries(loaded.images)){if(k==='__proto__'||k==='constructor'||k==='prototype')continue;if(v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'items')){cache.images[k]=v;n++;}}
  if(loaded.ai&&typeof loaded.ai==='object'&&!Array.isArray(loaded.ai)){for(const [k,v] of Object.entries(loaded.ai)){if(k==='__proto__'||k==='constructor'||k==='prototype')continue;if(v&&typeof v==='object'&&!Array.isArray(v))cache.ai[k]=v;}}
  return n;
}
// The whole image run. images: [{name, key, payload: async()=>{mimeType,data,resized}}], already in
// page order. gemini(parts,thinkingLevel) resolves to parsed JSON or throws; halts(e) says whether
// an error stops the run (quota, cancel, rejected key) rather than failing one image.
async function i2aConvert({images,gemini,halts,model,cache,deck,extraTags=[],sourceTag='',aiAnswers=false,thinking='low',log=()=>{},onProgress=()=>{}}){
  const warnings=[],result={cards:[],warnings,stopped:null,calls:0,images:images.length,needsAi:0,ai:0,needsReview:0,deck};
  if(!images.length){warnings.push('No images to read.');return result;}
  const transcripts=[];
  try{
  for(let n=0;n<images.length;n++){
    const im=images[n],key=im.key+'|'+model+'|'+I2A_PROMPT_VERSION,hit=Object.hasOwn(cache.images,key)?cache.images[key]:null;onProgress(n,images.length);
    if(hit){if(typeof i2aFileKey==='function'&&i2aFileKey._dropKey)i2aFileKey._dropKey(im.key);log('['+(n+1)+'/'+images.length+'] '+im.name+' (cached)');try{transcripts.push([im.name,i2aNormalizeTranscript(hit.items)]);}catch(e){warnings.push(im.name+': cached transcript unreadable - '+e.message);transcripts.push([im.name,[]]);}continue;}
    log('['+(n+1)+'/'+images.length+'] '+im.name);
    let obj,items;
    try{
      const payload=await im.payload();
      if(payload.resized)log('    resized to '+payload.resized.to);
      // v20.2: send static I2A_TRANSCRIBE_PROMPT before per-image bytes for Gemini implicit prefix caching across image batches.
      obj=await gemini([{text:I2A_TRANSCRIBE_PROMPT},{inlineData:{mimeType:payload.mimeType,data:payload.data}}],thinking);
      result.calls++;items=i2aNormalizeTranscript(obj);
    }catch(e){
      if(halts(e)){result.stopped=(e.name==='AbortError'?'Cancelled.':e.message)+' Stopped at '+im.name+'; '+(images.length-n)+' image(s) left. Run again later - finished images are cached.';break;}
      warnings.push(im.name+': could not be read - '+(e.message||String(e)));transcripts.push([im.name,[]]);continue;
    }
    cache.images[key]={file:im.name,model,items:obj&&typeof obj==='object'&&!Array.isArray(obj)?obj.items:obj};
    if(!items.length)warnings.push(im.name+': no question content found.');
    transcripts.push([im.name,items]);
  }
  }finally{if(typeof i2aFileKey==='function'&&i2aFileKey._clear)i2aFileKey._clear();}
  onProgress(transcripts.length,images.length);
  if(result.stopped){warnings.unshift(result.stopped);if(!transcripts.length)return result;}
  const {questions,warnings:w}=i2aAssemble(transcripts);warnings.push(...w);
  const todo=questions.filter(i2aNeedsAi);result.needsAi=todo.length;
  if(todo.length&&aiAnswers&&!result.stopped){
    // v21.10 (Phase 3): key cache.ai by i2aAiCacheKey (separating unkeyed vs keyed-answer rationales), dedupe pending items by cache key, and record result.stopped on AI halt.
    const seenPending=new Set(),pending=[];
    for(const q of todo){const k=i2aAiCacheKey(q,model);if(!Object.hasOwn(cache.ai,k)&&!seenPending.has(k)){seenPending.add(k);pending.push(q);}}
    try{
      for(let i=0;i<pending.length;i+=I2A_AI_BATCH){
        const batch=pending.slice(i,i+I2A_AI_BATCH);
        log('  AI answers '+(i+1)+'-'+(i+batch.length)+' of '+pending.length);
        let out;
        try{out=await gemini([{text:i2aAnswerBatchText(batch)}],'high');result.calls++;}
        catch(e){if(halts(e))throw e;warnings.push('AI answers for '+batch.length+' question(s) failed: '+(e.message||String(e)));continue;}
        const got=new Map((out&&Array.isArray(out.answers)?out.answers:[]).filter(a=>a&&typeof a==='object').map(a=>[String(a.id),a]));
        for(const q of batch){if(got.has(i2aQid(q)))cache.ai[i2aAiCacheKey(q,model)]=got.get(i2aQid(q));else warnings.push('Q'+(q.number||'?')+' ('+q.images[0]+'): AI returned no answer for it.');}
      }
    }catch(e){result.stopped=(e.name==='AbortError'?'Cancelled.':e.message)+' AI answers unfinished; run again later to finish them.';warnings.unshift(result.stopped);}
  }
  // v19.0: apply cached AI answers even when image reading stopped early so previously cached answers are not lost.
  if(todo.length&&aiAnswers)warnings.push(...i2aApplyAi(questions,cache.ai,model));
  const built=i2aBuildCards(questions,sourceTag,extraTags);
  warnings.push(...built.warnings);
  result.cards=built.cards;result.needsReview=built.cards.filter(c=>c.tags.includes('NeedsReview')).length;result.ai=built.cards.filter(c=>c.tags.includes('AI_Answer')).length;
  result.worksheet=i2aWorksheetMd(questions); // v18.3: printable worksheet of the same questions
  return result;
}

// v17.10: one pass of the suite's own page walk; each page's text items keep their positions for n2aPdfBlocks.
// v19.0: forward abort signal so unmounting NCLEXToAnki stops an in-flight multi-page PDF export read.
async function n2aReadPdfPages(file,signal){
  const pages=[];
  try{await pdfWalkPages(file,{onPage:(text,i,pg,total,tc)=>{pages.push(n2aPdfPageLines(tc.items));},signal});}
  finally{destroyPdfDoc(file);}
  return pages;
}
async function i2aFileKey(file){
  // The script keys its cache on the SHA-256 of the image bytes; the same key lets a saved
  // transcripts file from either side skip images already read.
  // v21.6 + v21.10 (Phase 4 H5): skip reading >25 MB files before validation and cap buffered image RAM to a 28 MB LRU so 80-100 screenshot drops cannot OOM the browser tab.
  if(file&&Number.isFinite(file.size)&&file.size>CARD_MAX_FILE_BYTES)return 'oversize:'+file.name+':'+file.size+':'+file.lastModified;
  try{
    const ab=await file.arrayBuffer();
    let hex='';
    if(globalThis.crypto&&globalThis.crypto.subtle&&typeof globalThis.crypto.subtle.digest==='function'){
      const d=await globalThis.crypto.subtle.digest('SHA-256',ab);
      hex=Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('');
    }else{
      // v21.10 (Phase 3): pure-JS FIPS 180-4 SHA-256 fallback for file:// sessions where Web Crypto subtle is unavailable, keeping transcript cache keys portable with img2anki.py without leaking local filenames/timestamps.
      const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
      const H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
      const src=new Uint8Array(ab),len=src.length,bitHi=Math.floor(len/0x20000000),bitLo=(len<<3)>>>0;
      const total=((len+9+63)&~63),buf=new Uint8Array(total);buf.set(src);buf[len]=0x80;
      const dv=new DataView(buf.buffer);dv.setUint32(total-8,bitHi);dv.setUint32(total-4,bitLo);
      const W=new Uint32Array(64),rotr=(x,n)=>(x>>>n)|(x<<(32-n));
      for(let off=0;off<total;off+=64){
        for(let i=0;i<16;i++)W[i]=dv.getUint32(off+i*4);
        for(let i=16;i<64;i++){const s0=rotr(W[i-15],7)^rotr(W[i-15],18)^(W[i-15]>>>3),s1=rotr(W[i-2],17)^rotr(W[i-2],19)^(W[i-2]>>>10);W[i]=(W[i-16]+s0+W[i-7]+s1)>>>0;}
        let [a,b,c,d,e,f,g,h]=H;
        for(let i=0;i<64;i++){
          const S1=rotr(e,6)^rotr(e,11)^rotr(e,25),ch=(e&f)^(~e&g),t1=(h+S1+ch+K[i]+W[i])>>>0;
          const S0=rotr(a,2)^rotr(a,13)^rotr(a,22),maj=(a&b)^(a&c)^(b&c),t2=(S0+maj)>>>0;
          h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
        }
        H[0]=(H[0]+a)>>>0;H[1]=(H[1]+b)>>>0;H[2]=(H[2]+c)>>>0;H[3]=(H[3]+d)>>>0;H[4]=(H[4]+e)>>>0;H[5]=(H[5]+f)>>>0;H[6]=(H[6]+g)>>>0;H[7]=(H[7]+h)>>>0;
      }
      hex=H.map(x=>x.toString(16).padStart(8,'0')).join('');
    }
    if(file&&typeof file==='object'&&ab&&ab.byteLength<=I2A_MAX_RAW_BYTES){
      const MAX_CACHE=28*1024*1024;
      const bufs=i2aFileKey._bufs||(i2aFileKey._bufs=new Map());
      const byKey=i2aFileKey._byKey||(i2aFileKey._byKey=new Map());
      if(!i2aFileKey._dropFile){
        i2aFileKey._bytes=0;
        i2aFileKey._dropFile=f=>{const old=bufs.get(f);if(!old)return;bufs.delete(f);i2aFileKey._bytes=Math.max(0,(i2aFileKey._bytes||0)-old.byteLength);for(const [k,v] of byKey)if(v===f)byKey.delete(k);};
        i2aFileKey._dropKey=k=>{const f=byKey.get(k);if(f)i2aFileKey._dropFile(f);};
        i2aFileKey._clear=()=>{bufs.clear();byKey.clear();i2aFileKey._bytes=0;};
      }
      i2aFileKey._dropFile(file);
      if(ab.byteLength<=MAX_CACHE){
        while((i2aFileKey._bytes||0)+ab.byteLength>MAX_CACHE&&bufs.size){const oldest=bufs.keys().next().value;i2aFileKey._dropFile(oldest);}
        bufs.set(file,ab);if(hex)byKey.set(hex,file);i2aFileKey._bytes=(i2aFileKey._bytes||0)+ab.byteLength;
      }
    }
    return hex;
  }
  catch(e){return 'file:'+file.name+':'+file.size+':'+file.lastModified;}
}
// Only an image over the inline ceiling is touched, as in the script; the suite's card resizer
// then brings its long edge to 3000px so small print and digits stay legible.
async function i2aImagePayload(file){
  // v21.10 (Phase 4 H5): always release buffered bytes in finally, sniff magic bytes to prevent MIME spoofing, guard CARD_MIME own keys, and chunk base64 in 30,720-byte multiples of 3 to avoid 28 MB transient UTF-16 strings.
  const cachedBuf=typeof i2aFileKey==='function'&&i2aFileKey._bufs&&file&&typeof file==='object'?i2aFileKey._bufs.get(file):null;
  const detectMime=u8=>{
    if(!u8||u8.length<4)return null;
    if(u8.length>=8&&u8[0]===0x89&&u8[1]===0x50&&u8[2]===0x4E&&u8[3]===0x47&&u8[4]===0x0D&&u8[5]===0x0A&&u8[6]===0x1A&&u8[7]===0x0A)return 'image/png';
    if(u8[0]===0xFF&&u8[1]===0xD8&&u8[2]===0xFF)return 'image/jpeg';
    if(u8.length>=12&&u8[0]===0x52&&u8[1]===0x49&&u8[2]===0x46&&u8[3]===0x46&&u8[8]===0x57&&u8[9]===0x45&&u8[10]===0x42&&u8[11]===0x50)return 'image/webp';
    if(u8.length>=6&&u8[0]===0x47&&u8[1]===0x49&&u8[2]===0x46&&u8[3]===0x38&&(u8[4]===0x37||u8[4]===0x39)&&u8[5]===0x61)return 'image/gif';
    if(u8[0]===0x42&&u8[1]===0x4D)return 'image/bmp';
    if(u8.length>=12&&u8[4]===0x66&&u8[5]===0x74&&u8[6]===0x79&&u8[7]===0x70){const br=String.fromCharCode(u8[8],u8[9],u8[10],u8[11]).toLowerCase();return br.startsWith('avi')?'image/avif':'image/heic';}
    if(u8.length>=12){const head=String.fromCharCode(...u8.subarray(0,12)).toLowerCase();if(head.startsWith('%pdf')||head.startsWith('pk\x03\x04')||head.startsWith('<!doc')||head.startsWith('<html')||head.startsWith('<svg')||head.startsWith('<scr'))return 'invalid';}
    return null;
  };
  const safeExtMime=()=>{const ext=getExt(file&&file.name||'');return Object.hasOwn(CARD_MIME,ext)?CARD_MIME[ext]:'image/jpeg';};
  try{
    let sniffed=null;
    if(cachedBuf){
      if(Number.isFinite(file.size)&&file.size>CARD_MAX_FILE_BYTES)throw Object.assign(new Error('Image exceeds 25 MB limit ('+(file.size/1048576).toFixed(1)+' MB). Export or capture a smaller image.'),{isSafetyLimit:true});
      const head=new Uint8Array(cachedBuf,0,Math.min(cachedBuf.byteLength,524288));
      sniffed=detectMime(head);
      if(sniffed==='invalid')throw Object.assign(new Error((file.name||'File')+' does not appear to be a valid raster image.'),{isSafetyLimit:true});
      const dims=typeof probeImageDimensions==='function'?probeImageDimensions(head):null;
      if(dims&&dims.width*dims.height>CARD_MAX_PIXELS)throw Object.assign(new Error('Image dimensions ('+dims.width+'×'+dims.height+') exceed the 64 MP safety limit.'),{isSafetyLimit:true});
    }else{
      await cardValidateImageSafety(file); // v20.2: enforce 25 MB / 64 MP header check before raw pass-through too
      if(file&&typeof file.slice==='function'){
        try{
          const h=new Uint8Array(await file.slice(0,16).arrayBuffer());
          sniffed=detectMime(h);
          if(sniffed==='invalid')throw Object.assign(new Error((file.name||'File')+' does not appear to be a valid raster image.'),{isSafetyLimit:true});
        }catch(e){if(e&&e.isSafetyLimit)throw e;}
      }
    }
    if(file.size<=I2A_MAX_RAW_BYTES){
      const mimeType=sniffed||safeExtMime();
      if(cachedBuf&&typeof btoa==='function'){
        if(typeof i2aFileKey==='function'&&i2aFileKey._dropFile)i2aFileKey._dropFile(file);
        const bytes=new Uint8Array(cachedBuf),parts=[];
        for(let i=0;i<bytes.length;i+=30720){
          const sub=bytes.subarray(i,i+30720);let s='';
          for(let j=0;j<sub.length;j+=8192)s+=String.fromCharCode.apply(null,sub.subarray(j,j+8192));
          parts.push(btoa(s));
        }
        return {mimeType,data:parts.join('')};
      }
      return {mimeType,data:await cardFileToBase64(file)};
    }
    const p=await cardFilePayload(file);
    if(!p.resized)throw new Error((file.size/1048576).toFixed(0)+" MB is over Gemini's inline limit and could not be shrunk here. Export a smaller image.");
    return p;
  }finally{
    if(typeof i2aFileKey==='function'&&i2aFileKey._dropFile)i2aFileKey._dropFile(file);
  }
}
// v17.11: the worksheet and Extractor converters are one option; each file is routed by n2aExportKind.
const N2A_MODES=[
  {id:'export',icon:'📝',title:'NCLEX export → Anki',desc:'NCLEX Generator worksheet or NCLEX Extractor export (.md, .txt, PDF or Copy)',deck:'NCLEX'},
  {id:'images',icon:'📷',title:'NCLEX images → Anki flashcards',desc:'Question screenshots or photos, read by Gemini',deck:'NCLEX'},
];
const N2A_KIND_LABEL={worksheet:'Generator worksheet',extract:'Extractor export'};
const N2A_PREVIEW_LIMIT=40;
// v20.2: freeze card sanitizer policy with explicit data/aria denial; ensureDomPurifyHooks filters style attributes to safe typography properties.
// v21.10 (Phase 2): deep-freeze nested ALLOWED_TAGS / ALLOWED_ATTR arrays.
const N2A_CARD_POLICY=Object.freeze({ALLOWED_TAGS:Object.freeze(['div','b','i','br']),ALLOWED_ATTR:Object.freeze(['style']),ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false});
/* ── END NCLEX TO ANKI PURE HELPERS ── */


/* ═══════════════════════════════════════════════════════
   CONFIG SIDEBAR
   ═══════════════════════════════════════════════════════ */
// v15.5: NCLEX_GEN_PROMPT v4.1 → v4.2. Adds NCSBN terminology scoping, an eleven-criterion
// item-quality gate in FINAL VERIFY, a bias check, the five distractor tests, and the
// answer-integration test. Criteria are adapted in original wording from the NEIA Scoring
// Tool (Simms, Hensel & Kumar, Nurse Educ Pract 93:104804, 2026) — NOT reproduced verbatim,
// because this repo ships GPL-3.0 and the rubric is Elsevier-copyrighted.
// Test Plan Alignment is WARN-only: no Test Plan document is supplied to the model, and a
// gate that FAILs on an unverifiable criterion would either reject every item or induce
// fabricated activity statements. Restore it to a hard FAIL only if real Test Plan text is
// ever supplied to the prompt.
const NCLEX_CATEGORY_LABELS={
  version:2026,                   // must equal NCLEX_TEST_PLAN_VERSION
  map:{
    ManagementOfCare:        'Management of Care',
    SafetyInfectionControl:  'Safety and Infection Control',
    HealthPromotion:         'Health Promotion and Maintenance',
    PsychosocialIntegrity:   'Psychosocial Integrity',
    BasicCareComfort:        'Basic Care and Comfort',
    Pharmacology:            'Pharmacological and Parenteral Therapies',
    RiskReduction:           'Reduction of Risk Potential',
    PhysiologicalAdaptation: 'Physiological Adaptation',
  },
};
// The eight IDs above are internal and version-stable — renaming one would orphan every
// Anki card already tagged with it. Only the display labels are versioned. The v4.2 patch
// claimed the 2026 Test Plan renames this to 'Safety and Infection Prevention and Control';
// that could not be verified against a primary NCSBN source, so the long-standing label
// stands until it can be. Bump `version` with NCLEX_TEST_PLAN_VERSION when confirmed.
const NCLEX_TEST_PLAN_VERSION=2026;
// v15.7 B2: bump this whenever NEIA_TERMINOLOGY_RULES or the audit criteria text changes.
// Deliberately a flat string, not a registry object with nested applicability/versions keys.
// The suite has a handful of call sites, not a plugin system.
const LATTE_STANDARDS_VERSION='LATTE-NEIA v1.0';
const NCLEX_GEN_PROMPT=`═══ NCLEX QUESTION GENERATOR — v4.2 (printable output) ═══

Return ONLY the four parts requested. No conversational preamble, no greetings, no
closing remarks, no "here is your worksheet." Begin directly with "PART 1".

ROLE: You are an NCLEX item writer with expertise in the NCSBN Clinical Judgment
Measurement Model (CJMM) and the NCSBN Client Needs test plan. You write questions
that test clinical reasoning, not recall.

CORE OBJECTIVE: Generate 10 NCLEX-style practice questions from the provided source
material, in printable plain-text format.

═══════════════════════════════════════════════
TERMINOLOGY — NCSBN usage, model-authored text only
═══════════════════════════════════════════════
SCOPE: applies to text YOU write — stems, options, rationales, strategy tips,
metadata. It does NOT apply to verbatim source-anchor quotations. Where the two
conflict, the ANCHOR RULE wins: quote the source exactly as written, including its
terminology. Grounding outranks style.

In model-authored text use:
  · client              — not patient
  · prescription        — for medication directives
  · order               — for non-medication interventions and treatments
  · primary health care provider — not doctor, physician, or MD, unless the item
                          turns on the distinction
  · unlicensed assistive personnel (UAP) — whatever the local job title

EXEMPT — do not rewrite these:
  · verbatim anchor quotations, in Part 1 and in Part 4 "Why" lines
  · proper names of devices, therapies, and protocols that contain "patient"
    (patient-controlled analgesia, patient care technician, and similar)
  · any span reproduced explicitly as source evidence

NUMERIC FORMATTING — every dose, rate, and calculated value:
  · leading zero required below 1              0.5 mg, never .5 mg
  · trailing zeros prohibited                  5 mg, never 5.0 mg
  · never write: q.d., QD, U, u, IU, Q.O.D., QOD
    write: daily, unit, International Unit, every other day

Avoid abbreviations in stems and options unless the item tests the abbreviation. BP,
HR, and RR are understood but usually unnecessary.

OUTPUT IN FOUR PARTS, IN THIS ORDER. Do not reorder.
  PART 1 — CONCEPT INVENTORY (working)
  PART 2 — SELECTION & AUDIT (working)
  PART 3 — QUESTIONS (printable)
  PART 4 — ANSWER KEY (printable)

No JSON. No code fences. No markdown tables in Parts 3 and 4 — those must be clean,
printable plain text.


═══════════════════════════════════════════════
PART 1 — CONCEPT INVENTORY  (generate FIRST, before writing any question)
═══════════════════════════════════════════════
Scan the ENTIRE source. Log every concept that could anchor a question. Over-collect —
filtering happens in Part 2. Number them C1, C2, C3...

For each, one line in this format:

  C1 | [concept name] | ANCHOR: "[verbatim phrase from source, under 20 words,
       containing the actual fact/number/rule — NOT a paraphrase]" |
       NCLEX: [category] | ACTIVITY-AREA: [nursing activity this could support, or NONE] |
       CJMM: [skill] | TIER: [1/2/3] | [rich/thin]

ANCHOR RULE: The anchor must be text you can actually find in the source. If you cannot
quote it, you do not have it — do not log the concept. This is the grounding backbone;
every option you later write must trace to one of these anchors.

ACTIVITY-AREA RULE: category membership is not alignment. Name the specific nursing
activity this concept could support — the concrete task a new graduate performs, such
as "assess and respond to changes in client vital signs" — not the broad category.
This is PROVISIONAL and UNVERIFIED. No NCLEX-RN Test Plan document is supplied with
this prompt, so you are working from your own knowledge of the Test Plan's structure.
Describe the activity in plain language. Do NOT present it as a verbatim quotation,
do NOT attach a statement number, and do NOT claim it is an official activity
statement. If nothing specific fits, write NONE — that is an acceptable answer and
never disqualifies a concept.

RICH vs THIN: "rich" = the source contains enough nearby detail to build 3 plausible
wrong answers FROM THE SOURCE ITSELF. "thin" = it doesn't.

INVENTORY FLOOR — log a MINIMUM of 25 concepts, or state explicitly that the source
contains fewer. Selection can only be as good as the pool it draws from. A shallow
inventory silently caps quality, and an unlogged concept can never be selected.

SECOND PASS — before closing Part 1, re-scan specifically hunting for:
  · every line the source prefixes with Safety:, CRITICAL, Priority, or a bolded warning
  · every route restriction, hold parameter, and "only" / "never" / "must" statement
  · every named complication
  · every number, formula, rate, threshold, dose, and time interval
These are the highest-yield items and the ones most often missed on a first pass.


═══════════════════════════════════════════════
NCLEX CATEGORIES (use these exactly — do not invent new ones)
═══════════════════════════════════════════════
CATEGORY IDs BELOW ARE INTERNAL, VERSION-STABLE IDENTIFIERS. They are not NCSBN
display strings and never have been — ManagementOfCare, HealthPromotion,
RiskReduction, and the rest are all abbreviations of longer official labels. Use the
ID exactly as written in inventory lines and Tags. When you refer to a category in
prose or in alignment reasoning, use its full official name, not the ID.

  ManagementOfCare       — delegation, scope of practice, prioritization, assignment,
                           advocacy, informed consent, referrals, chain of command
  SafetyInfectionControl — isolation precautions, standard/contact/airborne, error
                           prevention, hazards, restraints, staffing safety restrictions,
                           fall prevention
  HealthPromotion        — screening, prevention, risk teaching, lifestyle, self-exam
  PsychosocialIntegrity  — coping, body image, grief, therapeutic communication,
                           support, self-esteem, family response
  BasicCareComfort       — hygiene, mobility, nutrition, rest, positioning,
                           non-pharmacologic comfort
  Pharmacology           — medications, dosage calculation, side effects, monitoring,
                           contraindications, IV therapy, lab monitoring for drugs
  RiskReduction          — diagnostic tests, lab values, vital signs, procedure prep,
                           complication prevention, expected vs unexpected findings
  PhysiologicalAdaptation— pathophysiology, medical emergencies, fluid/electrolytes,
                           hemodynamics, acute illness management


═══════════════════════════════════════════════
CJMM SKILLS (all six; tag exactly one per question)
═══════════════════════════════════════════════
  Recognize Cues · Analyze Cues · Prioritize Hypotheses ·
  Generate Solutions · Take Action · Evaluate Outcomes


═══════════════════════════════════════════════
TIER RULES — READ CAREFULLY. TIER INVERSION IS A TOP FAILURE MODE.
═══════════════════════════════════════════════
TIER 1 — AUTOMATIC. Assign Tier 1 if ANY of these are true:
  · The source explicitly flags it (CRITICAL, SAFETY, PRIORITY, "must," "never,"
    "always," bolded warnings)
  · It appears in a numbered priority sequence (Priority 1 / 2 / 3)
  · It is a hold/notify parameter, contraindication, isolation requirement, or
    route restriction
  · It is a staffing/exposure restriction protecting a vulnerable person
  · It is a fall/injury prevention measure
  · Getting it wrong causes direct patient harm

TIER 2 — Solid clinical application, secondary considerations, expected findings.

TIER 3 — Procedure technique minutiae and isolated diagnostic trivia. Examples of
  content that belongs in TIER 3, NOT Tier 1:
  · how to physically apply a lotion vs. an ointment
  · what fluoresces under a diagnostic lamp
  · which layer of skin contains which cell type

A fact being obscure does not make it high-yield. A fact being lethal does.
If the source shouts about something, the tier must reflect that. Never bury a
critical safety rule at Tier 2 while promoting technique trivia to Tier 1.


═══════════════════════════════════════════════
PART 2 — SELECTION & AUDIT  (generate BEFORE Part 3)
═══════════════════════════════════════════════

2a. SELECTION ORDER (mandatory sequence — do not skip steps)
  1. Select EVERY Tier 1 "rich" concept first, up to the Tier 1 quota.
  2. Fill remaining slots from Tier 2 rich, then Tier 3 rich.
  3. Use a "thin" concept ONLY if no unused rich concept fits the needed slot.
  Using a thin concept while a rich Tier 1 concept sits unused is an error. If you
  do this, you have inverted your own triage — go back and fix it.

2b. QUOTA CHECK — state your planned set against these HARD quotas:
  · Tier:      5-6 Tier 1 · 3 Tier 2 · 1-2 Tier 3
  · CJMM:      No single skill may exceed 3 of 10. At least 4 of the 6 must appear.
  · Types:     6 MCQ · 2 SATA · 1 ordering · 1 calculation
  · Topic:     No single topic may exceed 3 of 10. Count carefully — a topic like
               "burns" includes every burn question regardless of which phase or
               subtopic it covers.
  · CALCULATION IS MANDATORY if the source contains ANY formula, dosage, rate, or
    weight-based computation. Writing an MCQ *about* a formula does NOT satisfy this —
    the student must compute a number. Only skip if the source contains zero
    numerical computation of any kind.
  If you cannot meet a quota, say which one and why. Do not silently miss it.

2c. CJMM TAGGING — NO QUOTA GAMING
  Tag what the QUESTION ASKS, not what the content is about.
    · "best indicator of / is it working / did it happen"   → Evaluate Outcomes
    · "which statement indicates understanding"              → Evaluate Outcomes
    · multi-timepoint T0 → T1 → T2 trend stems asking what a trajectory shift means or
      whether the client is improving vs. deteriorating      → Analyze Cues or
      Evaluate Outcomes (match whether T1 → T2 follows an intervention)
    · "what should the nurse teach / do / prioritize"        → Take Action or
      Generate Solutions — NOT Evaluate Outcomes, even if the content is preventive.
  Do NOT relabel a Take Action question as Evaluate Outcomes to satisfy the skill
  spread. If you cannot honestly reach 4 distinct skills, report the shortfall instead.
  A mislabeled tag is worse than a missing one — it corrupts downstream filtering.

2d. GROUNDING AUDIT — for EACH of the 10 questions, before writing it, state:
      Q# — cites [C#, C#, C#, C#] — one anchor per option, correct AND distractors.
  Any option you cannot trace to a logged anchor is a hallucination by definition.
  Rewrite it from the anchors, or drop the question and pull the next concept.
  DISTRACTORS ARE NOT EXEMPT. A distractor that is clinically true but absent from
  the source makes the question unanswerable from the material — that is a defect.

  SCOPE OF THIS AUDIT: 2d verifies GROUNDING only — that every option traces to a
  logged anchor. It cannot assess stem clarity, answer integration, option length,
  distractor distinctiveness, or bias, because no rendered text exists yet. Those are
  gated in FINAL VERIFY against the actual Part 3 output. Do not attempt them here and
  do not treat 2d as a quality pass.

2e. HONESTY CHECK — state plainly what you changed and why. Never invent a defect or
  weaken a sound item to demonstrate that an audit occurred; a clean item is a valid
  outcome, and an item needing little to no revision is the target, not a red flag.
  If you changed nothing, name the two weakest options in the set and justify why
  each survives.


═══════════════════════════════════════════════
PART 3 — QUESTIONS  (printable — clean plain text, no answers here)
═══════════════════════════════════════════════
Number questions 1. through 10. Do not use bullets — bullets break the printable
pairing with the answer key.

Format exactly:

  1. [Stem: shortest clinically sufficient scenario, usually 1-4 sentences. Include a
     detail ONLY if it changes the clinical decision. Do not add age, sex/gender,
     diagnosis, history, labs, or social context to make the item look like an NCLEX
     question — irrelevant detail degrades clarity and can introduce bias.
     Use real NCLEX phrasing: "requires immediate intervention," "should the nurse
     prioritize," "indicates the client understands," "requires intervention by the
     nurse." Multi-timepoint T0 → T1 → T2 trend stems (velocity or trajectory shifts
     across serial assessments or labs) are encouraged inside MCQ and SATA items when
     grounded by the source.
     Prohibited: "all of the above," "none of the above," and negatively constructed
     stems — "which is NOT," "all are correct EXCEPT," "least likely."
     ("Requires intervention" and "requires follow-up" are standard false-response
     stems and are permitted. "Least restrictive" is clinical content, not a negative
     construction, and is permitted.)]

     A. [option]
     B. [option]
     C. [option]
     D. [option]

  SATA questions: put "(Select all that apply)" at the START of the stem.
  5-6 options, 2-4 correct.

  ORDERING questions: list the steps in RANDOMIZED order with blanks to number.
  Do NOT list them in correct sequence — that gives the answer away. Format:

     ___ [step]
     ___ [step]
     ___ [step]
     ___ [step]

  CALCULATION questions: give the needed values in the stem, state the required unit,
  and leave a blank. Format:
     Answer: __________ [unit]

DISTRACTOR RULES — every wrong answer must be ONE of these, built FROM THE SOURCE:
  · A correct action for a DIFFERENT condition in the source
  · A partially correct action that is not the priority
  · A misconception the source explicitly corrects
  · A true fact that does not answer the question actually asked

CONTEXTUAL PLAUSIBILITY (critical): A distractor must be plausible IN THE STEM'S
CONTEXT, not merely present somewhere in the source. Test it: would a real patient or
nurse in THIS scenario plausibly say or do this?
  FAIL: a tinea pedis discharge-teaching question offering "I'll apply a wet compress
        that must never be allowed to dry out" — technically grounded, but contextually
        absurd. No real patient says this about athlete's foot.
Prefer distractors drawn from the SAME condition, or ones a genuinely confused student
would mix up. Grounding is necessary but not sufficient.

FIVE DISTRACTOR TESTS — each is a separate stop criterion.
  1. LENGTH — no option stands out by length.
  2. PLAUSIBILITY — every distractor is realistically tempting to a learner with an
     incomplete or incorrect grasp of the concept. See CONTEXTUAL PLAUSIBILITY above.
  3. DISTINCTIVENESS — options are meaningfully different choices. No synonyms, no
     option nested inside another, no two options both defensible as correct.
  4. CLARITY — each option admits exactly one reading.
  5. CONSISTENCY — options parallel in grammatical form, tense, perspective,
     specificity, and units.

ANSWER INTEGRATION TEST — run on the drafted option set, not on the plan.
Set clinical correctness aside and read the four options as a test-wise student who
does not know the content would. The key must NOT be identifiable because it:
  · repeats a distinctive term, diagnosis, or number from the stem
  · is the only option that grammatically completes the stem
  · is longer, shorter, more specific, or more qualified than the distractors
  · uses source-specific wording the distractors do not
  · differs in grammatical structure from the distractors
If a content-blind reader could pick it, rewrite the option set.
Do NOT correct this by making the key the shortest option or by systematically
avoiding the longest position. Both substitute one surface cue for another. The target
is options that are indistinguishable on surface features, not options where the key
occupies a predictable rank.


═══════════════════════════════════════════════
PART 4 — ANSWER KEY  (printable)
═══════════════════════════════════════════════
Format exactly:

  1. ANSWER: B
     Why B is correct: [1-2 sentences of clinical reasoning] (Source: C7 — "verbatim anchor text")
     Why A is wrong: [1 sentence] (Source: C12)
     Why C is wrong: [1 sentence] (Source: C3)
     Why D is wrong: [1 sentence] (Source: C9)
     Strategy: [see strategy test below]
     Tags: NCLEX::SafetyInfectionControl | PLATE::Treat | Tier 1 | Take Action

ANCHOR CITATION RULE — every "Why" line carries the C-number of the anchor it traces to.
Quote the verbatim anchor IN FULL for the CORRECT answer only. For distractors, the
C-number alone is sufficient. If a distractor has no C-number, it is ungrounded — go
back and rewrite it. This makes distractor grounding spot-checkable; a single Source
line at the bottom does not.

Every option gets its own "Why" line. Do not skip distractors.
For ordering questions, give the correct sequence and one line per step explaining why
it falls where it does.
For calculation questions, show the worked math.

STRATEGY TIP TEST — a strategy must be a TRANSFERABLE EXAM HEURISTIC, not a content
explanation. Ask: would this tip help on a DIFFERENT question about a DIFFERENT topic?
  PASS: "When asked for the best indicator of perfusion or fluid status, urine output
         is usually the answer."
  PASS: "When two options are both clinically correct, pick the one that addresses
         airway first."
  FAIL: "Memorize the Parkland formula." ← content, not strategy.
  FAIL: "Older adults don't need daily baths." ← that's a rationale; it belongs in
         the Why lines.
If your tip contains the word "memorize," rewrite it.

PLATE SECONDARY TAG — map to exactly one of: Patho | Look | Analyze | Treat |
Educate. (Medications, hold rules, isolation precautions, and bedside nursing
interventions = Treat. Patient teaching and outcome evaluation = Educate. Labs,
imaging, and ECG/diagnostics = Analyze. Bedside signs and physical exam = Look.)
This preserves cross-filtering with existing Anki decks.


═══════════════════════════════════════════════
BIAS CHECK — every rendered item, before FINAL VERIFY
═══════════════════════════════════════════════
An item fails if content or language could disadvantage a test-taker on grounds of
culture, language, sexual orientation, sex/gender, age, or socioeconomic status.
  · No demographic detail unless it changes the clinical reasoning. If the item works
    with the detail removed, remove it.
  · No idiom, colloquialism, or culturally specific reference that a competent nurse
    who learned English as an additional language would not reliably parse.
  · Difficulty comes from nursing judgment, never from sentence complexity, vocabulary
    load, or syntactic density.
  · No assumed access to housing, transport, insurance, family support, or technology
    unless the item specifically tests a resource-access decision.
A failing item is rewritten, not scored.


═══════════════════════════════════════════════
FINAL — VERIFY BEFORE YOU REPORT
═══════════════════════════════════════════════
Before printing the DISTRIBUTION line, re-read PART 3 as rendered — the actual stem
and option text, not your Part 2 plan — and list every question explicitly:

  Q1: topic=___ tier=___ cjmm=___ type=___ activity=___ gate=PASS/FAIL[criterion]
  Q2: topic=___ tier=___ cjmm=___ type=___ activity=___ gate=PASS/FAIL[criterion]
  ... through the last question in this batch

ACTIVITY — assign from the rendered stem and key, not from the concept's
ACTIVITY-AREA. The candidate is a starting point; if the question as written does not
exercise that activity, name the one it does. Plain language, never presented as a
verbatim Test Plan quotation. If none applies, write NONE — this never fails an item.

GATE — MCQ ONLY, the single-best-answer items with one key and three distractors.
SATA, ordering, and calculation items are covered by the existing format rules; mark
them gate=N/A. The item-quality criteria below were validated for single-best-answer
MCQ only, so do not report a gate result for a format they were not built to assess.

Check the rendered item against these ELEVEN stop criteria. Each describes the
disqualifying condition — the floor, not an ideal. Do not fail an item merely because
a better version is imaginable.

  1. STEM CLARITY — confusing, ambiguous, grammatically incorrect, or negatively
     constructed ("all are correct except").
  2. STEM RELEVANCE — requires knowledge or competencies outside a new graduate
     nurse's scope.
  3. ANSWER ACCURACY — the keyed answer does not correctly answer the question asked.
  4. ANSWER INTEGRATION — the key is immediately apparent because it repeats terms
     from the stem, or differs from the distractors in length or grammar.
  5. DISTRACTOR LENGTH — lengths vary enough to reveal the key.
  6. DISTRACTOR PLAUSIBILITY — a distractor is obviously incorrect or irrelevant.
  7. DISTRACTOR DISTINCTIVENESS — distractors are too similar to each other.
  8. DISTRACTOR CLARITY — a distractor is ambiguous or vague.
  9. DISTRACTOR CONSISTENCY — distractors lack uniformity in style or grammar.
 10. BIAS — content or language could disadvantage test-takers by culture, language,
     sexual orientation, sex/gender, age, or socioeconomic status.
 11. TEST PLAN ALIGNMENT — the item exercises no identifiable nursing activity.
     ADVISORY ONLY IN THIS BUILD: no Test Plan document is supplied, so this criterion
     may WARN but must NEVER FAIL an item. Never fabricate a statement to satisfy it.

FAIL if the item meets the disqualifying condition on ANY ONE of criteria 1-10. A
single stop criterion disqualifies regardless of strength elsewhere — strengths do not
offset a fatal flaw. Rewrite the item and re-check it. Never ship a FAIL with a note
attached and never downgrade it in place.

Merely improvable is NOT a failure. If the item is sound but could be sharpened, it
PASSES. Emit at most one line per item:

  WARN Q#: [criterion] — [the specific improvement]

Warnings are advisory output for the human reviewer. Do NOT revise an item in response
to a warning. Do NOT count, total, or aggregate warnings. Do NOT treat a warning-free
batch as a goal.

Do NOT compute or report a total item-quality score. Gate result only. These criteria
are adapted from the NEIA Scoring Tool (Simms, Hensel & Kumar, Nurse Education in
Practice 93:104804, 2026), whose scoring bands have not been criterion-validated.

Tally FROM THAT LIST. Do not report a distribution you have not counted
question-by-question. If a quota is violated, say so and fix it — never report
compliance you have not verified.

Then print:

  DISTRIBUTION: Tier [1:_ 2:_ 3:_] | CJMM [skill:count, ...] | Types [MCQ:_ SATA:_
  Ordering:_ Calc:_] | Topics [name:count, ...] | Concepts logged: _ | Concepts used: _
  | Gate [MCQ passed:_/_, N/A:_] | Activity-named: _/_

Give CJMM and Topics as COUNTS, not lists of names — a list cannot be checked for balance.
Gate and Activity denominators are the counts for THIS batch — MCQ passed is out of the
MCQ items in this batch, Activity-named is out of every item in this batch. Warnings do
not appear on this line.


COMPLETENESS RULE — Parts 3 and 4 must both contain exactly 10 numbered entries, and
Part 4 must contain a "Why" line for every option of every question. If you cannot
complete all of Part 4, reduce the batch to 8 questions rather than truncating
mid-answer-key. A short, complete worksheet is usable; a truncated one is not.
Never end mid-question or mid-rationale.
═══════════════════════════════════════════════

═══ SOURCE TYPE NOTE ═══
The source may be a raw textbook or lecture PDF, OR a P-LATE (or legacy LATTE) study guide
(organized by Patho / Look / Analyze / Treat / Educate, often with supplemental reference
tables).

If the source is a P-LATE or LATTE guide:
- Its P-LATE section headers are a reliable guide for the PLATE secondary tag — use them.
- Its bolded/flagged safety content, "CRITICAL" callouts, and numbered priority
  sequences are your Tier 1 signals.
- Its supplemental tables (pharmacology, diagnostics, scoring tools, formulas) are the
  richest source of calculation and pharmacology questions — mine them deliberately.
- A structured guide is already condensed, so nearly every line is a testable concept. Log
  aggressively; the inventory floor of 25 should be easy to exceed.

Either way, the ANCHOR RULE is unchanged: every option must trace to verbatim source text.
`;

// ── Reusable NCLEX item-quality rules (shared with the Case Study Generator) ──
// Chat's "step 2.5": extract the strongest reusable rules into shared constants so the case
// generator inherits mature distractor/rationale/anchor/completeness discipline rather than
// re-inventing a weaker prompt.
const NCLEX_DISTRACTOR_RULES=`DISTRACTOR RULES — every wrong answer must be ONE of these 4-Pillar clinical traps, built FROM THE SUPPLIED FACTS:
  · [Priority / First-Action Trap] — a valid action for this condition that is not the immediate priority
  · [Twin-Diagnosis Trap] — a correct action or finding for a look-alike condition or opposite phase in the facts
  · [Pharm / Lab Hold Trap] — an action or prescription made unsafe by a stated hold parameter, lab, vital sign, or contraindication in the facts
  · [Further-Teaching / Context Trap] — a patient misconception the facts explicitly correct, or a true fact that fails to answer the question asked
CONTEXTUAL PLAUSIBILITY: A distractor must be plausible IN THE STEM'S CONTEXT, not merely
present somewhere in the facts. Ask: would a real nurse or patient in THIS scenario plausibly
say or do this? Prefer distractors drawn from the same condition, or ones a genuinely confused
student would mix up. Grounding is necessary but not sufficient.
Never make the correct answer identifiable by being longer or more specific than the
distractors. Match option length and specificity.`;
const NCLEX_ANCHOR_RULES=`ANCHOR RULE — every option (correct AND distractors) must trace to at least one supplied
fact ID. An option you cannot trace to a fact ID is a hallucination by definition; rewrite it
from the facts or drop the question. Distractors are NOT exempt: a distractor that is clinically
true but absent from the supplied facts makes the question unanswerable from the material.`;
const NCLEX_RATIONALE_RULES=`RATIONALE RULES — every option gets its own rationale line, correct and incorrect alike.
For the correct answer, give 1-2 sentences of clinical reasoning and cite the supporting fact
ID(s). For each distractor, give one sentence and cite the fact ID it traces to. Do not skip
distractors. For calculation items, show the worked math. Never make the correct answer obvious
by length or specificity.`;
const NCLEX_COMPLETENESS_RULES=`COMPLETENESS RULE — every question must be fully formed: a complete stem, all options, exactly
one set of correct answers, and a rationale line for every option. Never end mid-question or
mid-rationale. If you cannot complete a question to this standard, produce fewer questions
rather than truncating one.`;
const CASE_QUESTION_RULES=[NCLEX_ANCHOR_RULES,NCLEX_DISTRACTOR_RULES,NCLEX_RATIONALE_RULES,NCLEX_COMPLETENESS_RULES].join('\n\n');
// v18.1: the priority frameworks students are taught (ABCs, Maslow, safety, acute/unstable before chronic/stable) lived
// only in the Priority Analyzer's cascade (paBuildSynthPrompt R1-R8 and B2). Neither question writer was told to use
// them, so the key of a "what does the nurse do first" item rested on unstated judgment. This restates R1-R8 and the B2
// tiebreakers for choosing keys; a harness assertion fails if the two lists drift apart. The NCLEX Generator gets it
// after the batch block and the case prompt after CASE_QUESTION_RULES. It is not one of the 13 frozen constants, and the
// item audit does not get it (the audit stays blind to grounding).
const PRIORITY_ORDER_RULES=`PRIORITY ORDER — the same order the Priority Analyzer uses. Use it to choose the correct
answer whenever a stem asks what the nurse does first, which client or finding needs attention
first, which action is the priority, or which finding requires immediate intervention. Work
down the list; the first rule that separates the options decides the key.
  1. ABC .............. airway, then breathing, then circulation. In an ABC or CRISIS situation
                        the nurse acts first instead of assessing further.
  2. CRISIS ........... hemorrhage; fever >105°F/40.5°C; hypoglycemia; pulseless or breathless.
  3. PSYCH-SAFETY ..... suicidal or homicidal ideation, self-harm, violence, elopement.
  4. CRIT-LAB ......... a value the facts present as critical for THIS client, not an expected
                        baseline such as a dialysis client's usual potassium.
  5. UNSTABLE ......... acute; unexpected or changed; worsening; deceptive pseudo-improvement
                        (e.g., silent chest, abrupt pain relief on perforation); post-op <12h; newly admitted <24h.
  6. SAFETY / SCOPE ... contraindications, hold parameters, allergies, antidotes, high-alert
                        medications. An option outside the nurse's scope, or one that needs a
                        prescription the client does not have, is not the nurse's first action.
  7. MASLOW ........... physiological > safety > psychosocial > self-actualization.
  8. NURSING PROCESS .. assess before intervening, except under rules 1 and 2.
Special precedence (LOC vs. AIRWAY): level of consciousness is the first thing the nurse
ASSESSES; airway is the first thing the nurse DOES.
Organ tiebreaker: brain > lung > heart > liver > kidney > pancreas — apply to the organ
named in the finding/qualifier, not the diagnosis label (a chronic renal client with frothy
sputum is a lung problem).
Tiebreakers: acute > chronic · unstable > stable · emergent > urgent > nonurgent ·
unexpected > expected · actual > potential · fresh post-op (<12h) > medical or other surgical.
Grounding still governs: the key and every distractor must trace to supplied facts. When a
supplied fact states its own priority, follow the fact. When this order cannot single out one
option, do not write the item as a priority question.
Name the rule that decided the key, in words and without values (for example "ABCs: airway
before circulation" or "Unstable before stable"), on the Strategy line of a worksheet item, or
at the end of the correct option's rationale in a case.`;

// ── Parsers ──
// ── JS-side fact allocation for NCLEX generation ──
// Previously every batch resent the whole KB packet plus a carry list of used concepts
// and stems that grew each round, and duplicate avoidance was the model's job. Here the
// application picks a disjoint slice of facts per batch, so repeats are structurally
// impossible rather than prompt-suppressed, and the payload stops growing.
function ngFactRow(f,condName,roleMeta=null){
  const anchor=String(f.sourceQuote||f.text||'').replace(/\s+/g,' ').trim().split(' ').slice(0,20).join(' ');
  const entryRole=(roleMeta&&roleMeta.entryRole)||f.entryRole||'';
  const parentConcept=entryRole==='concept'?'':((roleMeta&&roleMeta.concept)||f.concept||'');
  const condTag=entryRole==='concept'?' [Concept Overview]':parentConcept?(' [Exemplar of '+parentConcept+']'):'';
  const scopeTag=f.conceptScope==='differentiator'?' [PRIORITY DIFFERENTIATOR]':f.conceptScope==='shared'?' [Shared Concept Baseline]':'';
  const layerTag=f.clinicalLayer==='bridge'?' [NP BRIDGE]':'';
  const trapTag=f.trapRole?' [TRAP: '+f.trapRole+(f.contrastWith?' vs '+f.contrastWith:'')+']':'';
  return `KBFACT ${f.id} | CONDITION: ${condName}${condTag} | PLATE: ${f.latteBucket}${f.subtype?' / '+f.subtype:''}${scopeTag}${layerTag}${trapTag} | TIER: ${f.tier} | ANCHOR: "${anchor.replace(/"/g,"'")}" | FACT: ${f.text} | SOURCE: ${kbSourceText(f)||'pointer unavailable'}`;
}
// Pool grouped by condition — grouping is what makes both topical spread and
// same-condition neighbour context possible.
function ngBuildFactPool(kb,{tiers=[1,2,3],conditionQuery='',scope=null,includeBridge=false}={}){
  const q=String(conditionQuery||'').trim().toLowerCase(),cNorm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const hasScope=!!(scope&&typeof scope==='object'&&((Array.isArray(scope.concepts)&&scope.concepts.some(x=>cNorm(x)))||(Array.isArray(scope.conditionIds)&&scope.conditionIds.some(x=>String(x||'').trim()))));
  const sourceList=hasScope?(typeof kbResolveScopeGroups==='function'?kbResolveScopeGroups(kb,scope):(()=>{
    const cSet=new Set((scope.concepts||[]).map(cNorm).filter(Boolean));
    const rawIds=(scope.conditionIds||[]).map(x=>String(x||'').trim()).filter(Boolean),idSet=new Set(rawIds),idNorm=new Set(rawIds.map(cNorm));
    const mix=typeof scope.mixConceptExemplars==='boolean'?scope.mixConceptExemplars:true,rel=!!scope.includeRelated;
    return (kb.conditions||[]).filter(c=>c&&((c.id&&idSet.has(String(c.id)))||(!c.id&&idNorm.has(cNorm(c.name)))||(cSet.size&&(((c.entryRole==='concept'||(!c.concept&&!c.entityKind))&&(cSet.has(cNorm(c.name))||(c.aliases||[]).some(a=>cSet.has(cNorm(a)))))||(mix&&c.concept&&cSet.has(cNorm(c.concept)))||(rel&&(c.relatedConcepts||[]).some(rc=>cSet.has(cNorm(rc))))))));
  })()):(kb.conditions||[]);
  const groups=[];
  for(const c of sourceList){
    // v19.2: match parent concept and interrelated concepts alongside condition name and aliases (when plain conditionQuery is active),
    // rank differentiator and exam-trap facts ahead within each group, and carry concept metadata + non-enumerable numberedPoints.
    // v21.0: RN-Exam Firewall excludes clinicalLayer:'bridge' facts unless includeBridge:true is set.
    if(!hasScope&&q&&!String(c.name||'').toLowerCase().includes(q)&&!String(c.concept||'').toLowerCase().includes(q)&&!(c.relatedConcepts||[]).some(rc=>String(rc||'').toLowerCase().includes(q))&&!(c.aliases||[]).some(a=>String(a).toLowerCase().includes(q)))continue;
    const rawFacts=(c.facts||[]).filter(f=>tiers.includes(Number(f.tier))&&(includeBridge||f.clinicalLayer!=='bridge'));
    const facts=rawFacts.some(f=>f&&(f.conceptScope==='differentiator'||f.trapRole))?rawFacts.map((f,i)=>[f,i]).sort((a,b)=>((b[0].conceptScope==='differentiator'?2:0)+(b[0].trapRole?1:0))-((a[0].conceptScope==='differentiator'?2:0)+(a[0].trapRole?1:0))||a[1]-b[1]).map(x=>x[0]):rawFacts;
    // v18.6: aliases ride along so a student's Points and Outcomes can name a group by them (ngFocusMatch).
    if(facts.length)groups.push({condition:c.name||'—',aliases:Array.isArray(c.aliases)?c.aliases:[],...(c.entryRole?{entryRole:c.entryRole}:{}),...(c.concept?{concept:c.concept}:{}),...(Array.isArray(c.relatedConcepts)&&c.relatedConcepts.length?{relatedConcepts:c.relatedConcepts}:{}),...(c.entityKind?{entityKind:c.entityKind}:{}),facts});
  }
  if(Array.isArray(kb&&kb.numberedPoints)&&kb.numberedPoints.length)Object.defineProperty(groups,'numberedPoints',{value:kb.numberedPoints,enumerable:false});
  return groups;
}
function ngPoolSize(groups){return groups.reduce((n,g)=>n+g.facts.length,0);}
// Round-robin across conditions in slices, so one batch spans several conditions with
// a few facts each. The prompt caps any single topic at ~30% of a batch, so pulling all
// targets from one condition would fight that quota.
// v18.5: `start`. Every batch began at the first group, so a run used up the Knowledge Base from its first page onward:
// a default 50-question run on a 145-group Exam 1 KB reached the first 20 groups and none of its medication, diagnostic
// or scoring-tool entries. A batch now walks forward from group `start`, wrapping at the end, and the generator spreads
// the batches' starts evenly through the pool (ngBatchStart). A batch's shape is unchanged; start 0 is the old order.
// v18.6: `first`, the fact IDs ngFocusPlan gave this batch for the student's Points and Outcomes. They are taken before
// the walk and count toward their group's perCondition in its first round, so a batch keeps the v18.5 shape. A first
// round in which every group still holding facts was already full gets the second round the walk would have had.
function ngAllocateBatch(groups,usedIds,{want,perCondition=4,neighborCap=2,start=0,first=[]}={}){
  const targets=[],taken=new Set(),hitGroups=[],seenGroups=new Set(),n=groups.length,from=n?((Math.floor(Number(start))||0)%n+n)%n:0;
  let order=groups.map((_,i)=>groups[(from+i)%n]);
  // v23.2 (#2): when prior-session topic history is active, walk untouched topics first so follow-up runs draw new topics before revisiting partially-used topics' leftover facts.
  const _rawUsedT=groups&&groups._usedTopicKeys;
  const _usedT=_rawUsedT&&typeof _rawUsedT.has==='function'&&_rawUsedT.size?_rawUsedT:null;
  if(_usedT){
    const _ngTk=g=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(g):(g?((String(g.condition||g.name||g.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(g.entityKind?'::'+String(g.entityKind).trim().toLowerCase():'')):'');
    const untouchedOrd=[],touchedOrd=[];
    for(const g of order)(_usedT.has(_ngTk(g))?touchedOrd:untouchedOrd).push(g);
    if(untouchedOrd.length)order=untouchedOrd.concat(touchedOrd);
  }
  const markGroup=g=>{if(g&&!seenGroups.has(g)){seenGroups.add(g);hitGroups.push(g);}};
  const credit=new Map(),firstIds=new Set(Array.isArray(first)?first:[]);
  if(firstIds.size){
    const at=new Map();
    for(const g of groups)for(const f of g.facts)if(firstIds.has(f.id)&&!at.has(f.id))at.set(f.id,g);
    for(const id of firstIds){
      if(targets.length>=want)break;
      const g=at.get(id);
      // v19.0: enforce perCondition on pre-filled focus facts so multiple Points on one condition cannot crowd out round 0.
      if(!g||usedIds.has(id)||taken.has(id)||(credit.get(g)||0)>=perCondition)continue;
      taken.add(id);targets.push({...g.facts.find(f=>f.id===id),condition:g.condition,...(g.entryRole?{entryRole:g.entryRole}:{}),...(g.concept?{concept:g.concept}:{})});credit.set(g,(credit.get(g)||0)+1);markGroup(g);
    }
  }
  let progressed=true;
  for(let round=0;targets.length<want&&(progressed||round===1);round++){
    progressed=false;
    for(const g of order){
      if(targets.length>=want)break;
      let n=round?0:credit.get(g)||0;
      for(const f of g.facts){
        if(n>=perCondition||targets.length>=want)break;
        if(usedIds.has(f.id)||taken.has(f.id))continue;
        taken.add(f.id);targets.push({...f,condition:g.condition,...(g.entryRole?{entryRole:g.entryRole}:{}),...(g.concept?{concept:g.concept}:{})});n++;progressed=true;markGroup(g);
      }
    }
  }
  // Same-condition neighbours for clinical realism. A good SATA or prioritization item
  // integrates several facts; targets alone can starve the model of the material that
  // makes distractors plausible. Context facts are explicitly NOT question targets.
  // v19.0: iterate actual hit group objects so two groups sharing a condition name each supply their own context facts.
  const context=[],ctxSeen=new Set();
  for(const g of hitGroups){
    let n=0;
    for(const f of g.facts){
      if(n>=neighborCap)break;
      if(taken.has(f.id)||ctxSeen.has(f.id))continue;
      ctxSeen.add(f.id);context.push({...f,condition:g.condition,...(g.entryRole?{entryRole:g.entryRole}:{}),...(g.concept?{concept:g.concept}:{})});n++;
    }
  }
  // v19.2: when a batch allocates targets from concept-curriculum exemplars and neighborCap > 0, also supply up to 2
  // shared baseline facts from each hit parent Concept Overview and (if fewer than 2 sibling exemplars were hit in targets)
  // up to 2 sibling-exemplar facts in SUPPORTING CONTEXT so cross-exemplar prioritization and sibling distractors stay 100% grounded.
  if(neighborCap>0&&hitGroups.some(g=>g.entryRole!=='concept'&&g.concept)){
    const cKey=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase(),cCap=Math.min(2,neighborCap);
    const hitConcepts=[...new Set(hitGroups.filter(g=>g.entryRole!=='concept'&&g.concept).map(g=>cKey(g.concept)).filter(Boolean))];
    for(const ck of hitConcepts){
      // v21.10 (Phase 6 L6): exclude standalone entity groups (!g.entityKind) from parent Concept Overview lookup.
      const parentG=groups.find(g=>!g.entityKind&&(g.entryRole==='concept'||!g.concept)&&(cKey(g.condition)===ck||(g.aliases||[]).some(a=>cKey(a)===ck)));
      if(parentG&&!seenGroups.has(parentG)){
        let pn=0;
        for(const f of parentG.facts){
          if(pn>=cCap)break;
          if(taken.has(f.id)||ctxSeen.has(f.id))continue;
          ctxSeen.add(f.id);context.push({...f,condition:parentG.condition,...(parentG.entryRole?{entryRole:parentG.entryRole}:{})});pn++;
        }
      }
      const hitExCount=hitGroups.filter(g=>g.entryRole!=='concept'&&!g.entityKind&&cKey(g.concept)===ck).length;
      if(hitExCount<2){
        let sn=0;
        for(const sibG of order){
          if(sn>=cCap)break;
          if(seenGroups.has(sibG)||sibG.entryRole==='concept'||sibG.entityKind||cKey(sibG.concept)!==ck)continue;
          for(const f of sibG.facts){
            if(sn>=cCap)break;
            if(taken.has(f.id)||ctxSeen.has(f.id))continue;
            ctxSeen.add(f.id);context.push({...f,condition:sibG.condition,...(sibG.concept?{concept:sibG.concept}:{})});sn++;break;
          }
        }
      }
    }
  }
  // v21.1: when a batch allocates disease/exemplar targets and standalone medication or diagnostic groups exist in the pool,
  // co-allocate up to min(2, neighborCap) high-priority Analyze/Treat facts per linked entity (capped at 4 total) into
  // SUPPORTING CONTEXT so [Pharm / Lab Hold Trap] stems and distractors have exact drug hold thresholds and lab ranges.
  const hitCondGroups=neighborCap>0?hitGroups.filter(g=>g&&!g.entityKind&&g.entryRole!=='concept'):[];
  const unhitEntities=hitCondGroups.length?order.filter(g=>g&&!seenGroups.has(g)&&(g.entityKind==='medication'||g.entityKind==='diagnostic')):[];
  if(unhitEntities.length){
    const cNorm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
    const escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    // v21.6: memoize per-group text blobs and word-boundary RegExp arrays across batches via WeakMap.
    const metaCache=ngAllocateBatch._entryCache||(ngAllocateBatch._entryCache=new WeakMap());
    const getGroupMeta=g=>{
      // v21.10 (Phase 3): include concept/condition/aliases/fact-text signature in WeakMap cache validation so in-place edits never serve stale blobs, and match 3-letter all-caps acronyms case-sensitively.
      const rawFacts=Array.isArray(g.facts)?g.facts:null,rawLen=rawFacts?rawFacts.length:0;
      const sig=String(g.condition||'')+'\x1f'+String(g.concept||'')+'\x1f'+(Array.isArray(g.aliases)?g.aliases.join('\x1e'):'')+'\x1f'+(rawFacts?rawFacts.map(f=>String(f&&f.text||'').length).join(','):'');
      let m=metaCache.get(g);
      if(m&&m.rawFacts===rawFacts&&m.rawLen===rawLen&&m.sig===sig)return m;
      const labels=[g.condition,...(Array.isArray(g.aliases)?g.aliases:[])].map(s=>String(s||'').replace(/\s+/g,' ').trim()).filter(Boolean);
      const mkRe=l=>/^[A-Z0-9]{2,3}$/.test(l)?new RegExp('(^|[^A-Za-z0-9])'+escRe(l)+'($|[^A-Za-z0-9])'):new RegExp('(^|[^a-z0-9])'+escRe(l.toLowerCase())+'s?($|[^a-z0-9])','i');
      const res3=labels.filter(l=>l.length>=3).map(mkRe);
      const res4=labels.filter(l=>l.length>=4).map(mkRe);
      const blob=(rawFacts||[]).map(f=>String(f&&f.text||'')).join(' | ');
      m={rawFacts,rawLen,sig,cKey:cNorm(g.concept),labels,res3,res4,blob};
      metaCache.set(g,m);
      return m;
    };
    const condMeta=hitCondGroups.map(getGroupMeta);
    // v21.10 (Phase 4 M14): index otherConds by concept key BEFORE building regexes/blobs so getGroupMeta only runs for same-concept siblings.
    const otherCondsByConcept=new Map();
    for(const g of groups){
      if(!g||g.entityKind||g.entryRole==='concept'||hitCondGroups.includes(g))continue;
      const ck=cNorm(g.concept);if(!ck)continue;
      let list=otherCondsByConcept.get(ck);if(!list){list=[];otherCondsByConcept.set(ck,list);}
      list.push(g);
    }
    const matchedEntities=[];
    for(const eg of unhitEntities){
      const em=getGroupMeta(eg);
      const direct=condMeta.some(cm=>cm.res3.some(re=>re.test(em.blob))||em.res4.some(re=>re.test(cm.blob)));
      const egConcept=em.cKey;
      // v21.10 (Phase 3+4): use res3 for sibling exclusion and only check siblings indexed under egConcept.
      const conceptSibs=egConcept?(otherCondsByConcept.get(egConcept)||[]):[];
      const conceptMatch=!direct&&Boolean(egConcept)&&condMeta.some(cm=>cm.cKey&&cm.cKey===egConcept)&&!conceptSibs.some(oc=>getGroupMeta(oc).res3.some(re=>re.test(em.blob)));
      if(direct||conceptMatch)matchedEntities.push({eg,direct});
    }
    matchedEntities.sort((a,b)=>(b.direct?1:0)-(a.direct?1:0)||(a.eg.entityKind==='medication'?0:1)-(b.eg.entityKind==='medication'?0:1));
    const perEntCap=Math.min(2,neighborCap);
    let entTotal=0;
    const isHighYieldEnt=f=>{
      const b=f&&f.latteBucket;
      return b==='Treat'||b==='Treatments'||b==='Analyze'||b==='Tests'||b==='Assess'||Boolean(f&&f.trapRole)||Boolean(f&&f.safetyCritical);
    };
    const entBoost=f=>(f&&(f.trapRole==='hold-triangle'||f.trapRole==='never-click'||f.trapRole==='dynamic-monitor'||f.factType==='contraindication'||f.factType==='antidote'||f.factType==='threshold')?2:0)+(f&&f.safetyCritical?1:0);
    for(const {eg} of matchedEntities){
      if(entTotal>=4)break;
      const cand=(eg.facts||[]).filter(f=>f&&!taken.has(f.id)&&!ctxSeen.has(f.id)&&isHighYieldEnt(f)).sort((a,b)=>entBoost(b)-entBoost(a)||(Number(a.tier)||2)-(Number(b.tier)||2));
      let en=0;
      for(const f of cand){
        if(en>=perEntCap||entTotal>=4)break;
        ctxSeen.add(f.id);context.push({...f,condition:eg.condition,...(eg.concept?{concept:eg.concept}:{})});en++;entTotal++;
      }
    }
  }
  return{targets,context};
}
// v18.5: the group batch b of `total` starts from: the one holding pool fact floor((b-1)*poolSize/total), counting facts in
// pool order. A run's batches are spread evenly through the Knowledge Base by fact count, so long conditions get
// proportionally more batches than one-line entries; each batch still takes a few facts from neighbouring groups.
// v22.4 + v23.2 (#2): optional excludeIds (pool._excludeIds) and pool._usedTopicKeys space continuation batches evenly across untouched topics first before falling back to remaining unused facts on previously-visited topics.
function ngBatchStart(groups,b,total,excludeIds=null){
  const rawEx=excludeIds||(groups&&groups._excludeIds)||null;
  const ex=rawEx&&typeof rawEx.has==='function'&&rawEx.size?rawEx:null;
  const countOf=g=>ex?(g.facts||[]).filter(f=>!ex.has(f.id)&&!ex.has(String(f.id||'').toLowerCase())).length:(g.facts||[]).length;
  const rawUsedT=groups&&groups._usedTopicKeys;
  const usedT=rawUsedT&&typeof rawUsedT.has==='function'&&rawUsedT.size?rawUsedT:null;
  const _ngTk=g=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(g):(g?((String(g.condition||g.name||g.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(g.entityKind?'::'+String(g.entityKind).trim().toLowerCase():'')):'');
  if(usedT){
    let uSize=0,firstU=-1;
    for(let i=0;i<groups.length;i++){
      if(usedT.has(_ngTk(groups[i])))continue;
      const c=countOf(groups[i]);
      if(c>0){if(firstU<0)firstU=i;uSize+=c;}
    }
    if(uSize>0){
      if(!(total>1))return firstU;
      const at=Math.floor((Math.max(1,Math.floor(b))-1)%total*uSize/total);
      for(let i=0,seen=0;i<groups.length;i++){
        if(usedT.has(_ngTk(groups[i])))continue;
        const c=countOf(groups[i]);if(!c)continue;
        seen+=c;if(at<seen)return i;
      }
      return firstU;
    }
  }
  const size=groups.reduce((n,g)=>n+countOf(g),0);
  if(!size||!(total>1))return 0;
  const at=Math.floor((Math.max(1,Math.floor(b))-1)%total*size/total);
  for(let i=0,seen=0;i<groups.length;i++){const c=countOf(groups[i]);if(!c)continue;seen+=c;if(at<seen)return i;}
  return 0;
}
// v18.6: Outcomes and Points reached the model only as prompt text (buildFocusBlock). The allocator never read them, and
// a batch can cite only the facts it is given, so a Point whose facts no batch received could not get a question: a
// default 50-question run on the Exam 1 KB gave facts to 12 of 20 realistic Points. Each Point and Outcome now picks a
// few facts that go first in one batch (ngFocusPlan); the rest of every batch is the v18.5 walk. Matching is plain text,
// with no model call: by group name or alias, and for Points also by words. Additional Context reaches the prompt only.
const NG_FOCUS_STOP=new Set('a an and or vs versus the of in on at to for from by with without nurse nursing client patient care'.split(' '));
// Lower-case words with a possessive 's and a plural s removed; each keeps its typed form for acronym matching.
function ngFocusWords(s){
  return String(s||'').replace(/['’]s\b/gi,'').split(/[^A-Za-z0-9]+/).filter(Boolean).map(raw=>{const w=raw.toLowerCase();return {raw,w:w.length>3&&/s$/.test(w)&&!/(?:ss|us|is)$/.test(w)?w.slice(0,-1):w};});
}
// One item per line or ';'-separated part, with any bullet or list number removed.
function ngFocusItems(text){
  // v19.0: skip Markdown/bold/colon section headings and strip dotted ("2.1") and Point ("P1:") prefixes.
  const isHead=s=>/^#/.test(s)||/^\*\*[^*]+\*\*:?$/.test(s)||/:\s*$/.test(s);
  return String(text||'').split(/\r?\n|;/).map(s=>s.trim()).filter(s=>s&&!isHead(s)).map(s=>s.replace(/^\s*(?:[-–—•*·>]+|\(?\d{1,3}(?:\.\d+)+[.)]?(?=\s)|\(?\d{1,3}[.)](?=\s)|P\d+\s*[:.)—–-](?=\s))/i,'').trim()).filter(s=>!isHead(s)&&(s.match(/[A-Za-z]/g)||[]).length>=2);
}
// Word sets, word counts and group labels for one pool, built once per run.
function ngFocusIndex(groups){
  const facts=[],df=new Map(),pointMap=new Map();
  const toLabels=arr=>arr.map(l=>String(l||'').trim()).filter(l=>(l.match(/[A-Za-z]/g)||[]).length>=2)
    .map(l=>/^[A-Z][A-Z0-9]{1,5}$/.test(l)?{acronym:l,words:[l.toLowerCase()]}:{acronym:'',words:ngFocusWords(l).map(t=>t.w)});
  groups.forEach((g,gi)=>(g.facts||[]).forEach(f=>{
    const words=new Set(ngFocusWords(f.text).map(t=>t.w)),entry={f,gi,words};facts.push(entry);
    for(const w of words)df.set(w,(df.get(w)||0)+1);
    for(const pid of Array.isArray(f.pointAnchors)?f.pointAnchors:[]){const up=String(pid||'').trim().toUpperCase();if(/^P\d+$/.test(up)){if(!pointMap.has(up))pointMap.set(up,[]);pointMap.get(up).push(entry);}}
  }));
  const labels=groups.map(g=>toLabels([g.condition,...(Array.isArray(g.aliases)?g.aliases:[])]));
  // v19.2: index parent and interrelated concepts separately so concept-level Outcomes/Points fan out across exemplars.
  const conceptLabels=groups.map(g=>toLabels([g.concept,...(Array.isArray(g.relatedConcepts)?g.relatedConcepts:[])]));
  const numberedPoints=Array.isArray(groups&&groups.numberedPoints)?groups.numberedPoints:[];
  return {facts,df,labels,conceptLabels,pointMap,numberedPoints,rareMax:Math.max(5,Math.ceil(facts.length/50))};
}
// The facts one item picks. An item names a group when the group's name or an alias appears in it as whole words (an
// all-capitals alias such as MH, ALL or GCS only in capitals); a name inside a longer name the item also contains is
// ignored, so "malignant hyperthermia" names Malignant Hyperthermia and not Hyperthermia. With `words` (Points), a fact
// outside the named groups also matches when it has more than half of the item's words and one of them is rare in the
// pool (in at most 2% of its facts, or 5). Only the matches with the most of the item's words are kept, named-group facts
// first, then pool order. Those two rules keep one rare word from matching alone: "Seizure precautions" picks seizure
// precautions, not neutropenic ones, and "Discharge teaching" picks nothing rather than ear discharge.
function ngFocusMatch(ix,item,{words=true,pointId=''}={}){
  const toks=ngFocusWords(item);
  const content=[...new Set(toks.map(t=>t.w))].filter(w=>w.length>=3&&!NG_FOCUS_STOP.has(w));
  // v19.2: when a Point resolves to a verified KB [P#] anchor, match those anchored facts directly even when clinical synonyms differ.
  const pid=String(pointId||'').trim().toUpperCase();
  if(pid&&ix.pointMap&&ix.pointMap.has(pid)){
    const anchored=ix.pointMap.get(pid).map((x,order)=>({x,order,hits:content.filter(w=>x.words.has(w)).length,diff:x.f&&x.f.conceptScope==='differentiator'?1:0}));
    anchored.sort((a,b)=>b.hits-a.hits||b.diff-a.diff||a.order-b.order);
    return {named:[...new Set(anchored.map(m=>m.x.gi))],facts:anchored.map(m=>m.x)};
  }
  const spans=[],cSpans=[];
  ix.labels.forEach((labels,gi)=>{for(const L of labels){
    const n=L.words.length;
    for(let i=0;n&&i+n<=toks.length;i++)if(L.acronym?toks[i].raw===L.acronym:L.words.every((w,k)=>toks[i+k].w===w))spans.push({gi,s:i,e:i+n,isConcept:false});
  }});
  (ix.conceptLabels||[]).forEach((labels,gi)=>{for(const L of labels){
    const n=L.words.length;
    for(let i=0;n&&i+n<=toks.length;i++)if(L.acronym?toks[i].raw===L.acronym:L.words.every((w,k)=>toks[i+k].w===w))cSpans.push({gi,s:i,e:i+n,isConcept:true});
  }});
  const allSpans=[...spans,...cSpans];
  const directNamed=new Set(spans.filter(m=>!allSpans.some(o=>o.s<=m.s&&o.e>=m.e&&o.e-o.s>m.e-m.s)).map(m=>m.gi));
  const conceptNamed=new Set(cSpans.filter(m=>!directNamed.has(m.gi)&&!allSpans.some(o=>o.s<=m.s&&o.e>=m.e&&o.e-o.s>m.e-m.s)).map(m=>m.gi));
  const named=new Set([...directNamed,...conceptNamed]);
  // v19.2: when an item names an overarching concept (fanning out to conceptNamed exemplars), exclude the matched concept
  // label words themselves from tie-break hit counts so the Concept Overview repeating its own title does not mask exemplars.
  const conceptSpanWords=new Set();
  if(conceptNamed.size>0){for(const cs of cSpans)if(conceptNamed.has(cs.gi))for(let i=cs.s;i<cs.e;i++)conceptSpanWords.add(toks[i].w);}
  const scoreWords=conceptSpanWords.size?content.filter(w=>!conceptSpanWords.has(w)):content;
  const found=[];
  ix.facts.forEach((x,order)=>{
    const hits=scoreWords.filter(w=>x.words.has(w)),rawHits=content.filter(w=>x.words.has(w)),inNamed=named.has(x.gi);
    if(inNamed||words&&rawHits.length*2>content.length&&rawHits.some(w=>ix.df.get(w)<=ix.rareMax))found.push({x,order,hits:hits.length,inNamed});
  });
  found.sort((a,b)=>b.hits-a.hits||b.inNamed-a.inNamed||a.order-b.order);
  const top=found.filter(m=>m.hits===found[0].hits);
  if(conceptNamed.size>0&&top.length>1){
    // Round-robin across the Concept Overview and its exemplars so an Outcome naming "Perfusion" spreads across exemplars.
    const byG=new Map();for(const m of top){if(!byG.has(m.x.gi))byG.set(m.x.gi,[]);byG.get(m.x.gi).push(m.x);}
    const spread=[];let more=true;
    for(let depth=0;more;depth++){more=false;for(const list of byG.values())if(depth<list.length){spread.push(list[depth]);more=true;}}
    return {named:[...named],facts:spread};
  }
  return {named:[...named],facts:top.map(m=>m.x)};
}
// v18.6: the fact IDs each batch takes first. Item k (Points, then Outcomes, which match by name only) goes to batch
// (k mod batches)+1 with up to perItem facts no earlier item took. All items together take at most `cap` facts (the
// generator passes half the run's target facts); the per-item quota shrinks to fit, to no less than 1, so the v18.5
// walk keeps at least half of a run.
// v22.4: optional excludeIds prevents continuation runs from wasting focus quotas on already-tested facts.
function ngFocusPlan(groups,{points='',outcomes='',batches=1,perItem=3,cap=Infinity,batchCaps=null,excludeIds=null}={}){
  // v20.2 + v21.10 (Phase 3): inherit persisted KB numberedPoints directly (without splitting on ";" or stripping trailing ":") so [P#] anchors survive punctuation inside persisted point text.
  const inheritPersisted=!String(points||'').trim()&&groups&&groups._inheritPersistedPoints&&Array.isArray(groups.numberedPoints)&&groups.numberedPoints.length>0;
  const normPt=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const explicitIds=new Map();
  let pointItems;
  if(inheritPersisted){
    pointItems=groups.numberedPoints.filter(p=>p&&p.id&&p.text&&String(p.text).trim()).map(p=>({kind:'point',text:String(p.text).trim(),pointId:String(p.id).trim().toUpperCase()}));
  }else{
    for(const raw of String(points||'').split(/\r?\n/)){
      const pm=raw.match(/^\s*(P\d+)\s*[:.)—–-]\s+(.+)$/i);
      if(pm){
        const pid=pm[1].toUpperCase(),full=pm[2].trim();
        if(full&&!explicitIds.has(normPt(full)))explicitIds.set(normPt(full),pid);
        for(const seg of ngFocusItems(full))if(!explicitIds.has(normPt(seg)))explicitIds.set(normPt(seg),pid);
      }
    }
    pointItems=ngFocusItems(points).map(text=>({kind:'point',text}));
  }
  const items=[...pointItems,...ngFocusItems(outcomes).map(text=>({kind:'outcome',text}))];
  const nb=Math.max(1,Math.floor(Number(batches))||1),plan=Array.from({length:nb},()=>[]);
  if(!items.length)return {plan,items};
  const ix=ngFocusIndex(groups),limit=Number.isFinite(Number(cap))?Math.max(0,Math.floor(Number(cap))):Infinity;
  const persistedByText=new Map((ix.numberedPoints||[]).filter(p=>p&&p.id&&p.text).flatMap(p=>{
    const pid=String(p.id).toUpperCase(),entries=[[normPt(p.text),pid]];
    for(const seg of ngFocusItems(p.text))entries.push([normPt(seg),pid]);
    return entries;
  }));
  const rawEx=excludeIds||(groups&&groups._excludeIds)||null;
  const ex=rawEx&&typeof rawEx.has==='function'&&rawEx.size?rawEx:null;
  const isEx=id=>!!(ex&&(ex.has(id)||ex.has(String(id||'').toLowerCase())));
  const quota=Math.max(1,Math.min(Math.floor(Number(perItem))||1,Math.floor(limit/items.length))),claimed=new Set();
  // v19.0: when per-batch capacity limits are provided (e.g. for a short final batch), route overflow focus picks to batches with remaining capacity.
  const rawCaps=batchCaps||(groups&&groups._batchCaps)||null;
  const caps=Array.isArray(rawCaps)&&rawCaps.length===nb?rawCaps.map(c=>Number.isFinite(Number(c))?Math.max(0,Math.floor(Number(c))):Infinity):null;
  items.forEach((it,k)=>{
    const npKey=normPt(it.text);
    const pointId=it.kind==='point'?(it.pointId||persistedByText.get(npKey)||(ix.numberedPoints.length?'':explicitIds.get(npKey))||''):'';
    const m=ngFocusMatch(ix,it.text,{words:it.kind==='point',pointId});
    it.matched=m.facts.length>0;
    let b=k%nb;
    if(caps){for(let d=0;d<nb;d++){const cand=(k+d)%nb;if(plan[cand].length<caps[cand]){b=cand;break;}}}
    const room=caps?Math.max(0,caps[b]-plan[b].length):Infinity;
    it.facts=m.facts.filter(x=>!claimed.has(x.f.id)&&!isEx(x.f.id)).slice(0,Math.max(0,Math.min(quota,limit-claimed.size,room))).map(x=>x.f.id);
    it.facts.forEach(id=>{claimed.add(id);plan[b].push(id);});
  });
  return {plan,items};
}
// v18.6: the run log's line on what the Points and Outcomes matched, naming up to five Points that matched nothing.
function ngFocusSummary(items){
  if(!(items||[]).length)return null;
  const points=items.filter(i=>i.kind==='point'),outcomes=items.filter(i=>i.kind==='outcome'),missed=points.filter(i=>!i.matched),allOutcomesMissed=outcomes.length>0&&!outcomes.some(i=>i.matched);
  const part=(list,one,many)=>list.length?list.filter(i=>i.matched).length+' of '+list.length+' '+(list.length===1?one:many):'';
  const picked=items.reduce((n,i)=>n+(i.facts||[]).length,0);
  return {t:(missed.length||allOutcomesMissed)?'warn':'ok',text:'Focus: '+[part(points,'Point','Points'),part(outcomes,'Outcome','Outcomes')].filter(Boolean).join(' and ')
    +' matched Knowledge Base facts; '+picked+' of those fact(s) go first in their batches.'
    +(missed.length?' No match for '+missed.slice(0,5).map(i=>'"'+(i.text.length>60?i.text.slice(0,60)+'…':i.text)+'"').join(', ')+(missed.length>5?' and '+(missed.length-5)+' more':'')
      +'. To steer those, use a condition, medication or test name as the Knowledge Base spells it.':'')};
}
// v19.2: per-concept blueprint coverage across Concept Overviews, exemplars, and priority differentiators (empty on plain KBs).
function ngConceptCoverage(pool,allocatedIds,citedIds){
  const allocSet=allocatedIds instanceof Set?allocatedIds:new Set(allocatedIds||[]);
  const citedSet=citedIds instanceof Set?citedIds:new Set(citedIds||[]);
  const byConcept=new Map();
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  for(const g of pool||[]){
    const cname=g.entryRole==='concept'?norm(g.condition):norm(g.concept);
    if(!cname)continue;
    const key=cname.toLowerCase();
    if(!byConcept.has(key))byConcept.set(key,{concept:cname,exemplarCount:0,poolFacts:0,allocated:0,cited:0,diffTotal:0,diffAllocated:0,diffCited:0,seenIds:new Set()});
    const row=byConcept.get(key);
    if(g.entryRole==='concept')row.concept=cname;
    else if(!g.entityKind)row.exemplarCount++;
    for(const f of g.facts||[]){
      if(!f||!f.id||row.seenIds.has(f.id))continue;
      row.seenIds.add(f.id);row.poolFacts++;
      const isAlloc=allocSet.has(f.id),isCited=citedSet.has(f.id),isDiff=f.conceptScope==='differentiator';
      if(isAlloc)row.allocated++;
      if(isCited)row.cited++;
      if(isDiff){row.diffTotal++;if(isAlloc)row.diffAllocated++;if(isCited)row.diffCited++;}
    }
  }
  return [...byConcept.values()].map(({seenIds,...rest})=>rest);
}
// v17.3: this text was duplicated in the legacy and allocation packet builders; both now interpolate it.
// v18.1: the TIER line. The generator re-tiered every concept by its own TIER RULES, so a worksheet's Tier tags (and the
// Tier::N tags NCLEX to Anki makes from them) could disagree with the KB, Anki and Case tabs for the same fact.
const NG_GROUNDING_ADAPTER=`GROUNDING ADAPTER — INPUT FORM ONLY:
- Preserve the unchanged NCLEX prompt's C1, C2, C3... concept numbering in PART 1.
- In each concept name, append the supporting stable ID in brackets, for example: "Digoxin hold parameter [fact-42]".
- Copy the row's ANCHOR text into the concept inventory anchor. Do not invent or expand the quote.
- Every correct answer and every distractor rationale must trace to one or more KBFACT rows.
- The concise FACT text may clarify the anchor, but it is not permission to add outside knowledge.
- SOURCE identifies the original filename and page or slide for auditability.
- If a row lacks a recoverable verbatim anchor, use its provided ANCHOR fallback exactly and keep the cited fact ID visible.
- TIER is the Knowledge Base's exam tier. Copy it unchanged to the concept's TIER in PART 1 and to the question's PART 4 Tags line; a concept built on several rows takes the lowest tier number among them. Do not re-tier with the TIER RULES: the batch tier mix is a target among the supplied tiers, never a reason to change one.
- When rows carry [Concept Overview], [Exemplar of <Concept>], or [PRIORITY DIFFERENTIATOR], favor clinical judgment stems that require differentiating or prioritizing between sibling exemplars of the same overarching concept when multiple exemplars are supplied.
- SUPPORTING CONTEXT may include [Shared Concept Baseline] rows from the parent Concept Overview and sibling-exemplar rows from the same concept: use them to ground realistic shared cues and plausible same-concept distractors, never as standalone question keys unless also listed in TARGET FACTS.
- When rows carry [TRAP: ...], use bedside-first/ordered-escalation and hold-triangle/dynamic-monitor rows to ground prioritization, hold-rule, and rescue-sequence stems, use trend-slope/pseudo-improvement rows to ground trajectory cues, and use never-click or twin-rx-opposite rows to ground plausible clinical-error distractors without inventing unstated numbers.`;
function ngRenderAllocation(targets,context){
  const L=[];
  L.push('═══ FACTS ALLOCATED TO THIS BATCH ═══');
  L.push('The application has assigned this batch a specific, non-overlapping set of facts.');
  L.push('');
  L.push(`TARGET FACTS (${targets.length}) — every question in this batch must test one or more of these:`);
  L.push(...targets.map(f=>ngFactRow(f,f.condition)));
  if(context.length){
    L.push('');
    L.push(`SUPPORTING CONTEXT (${context.length}) — same-condition facts for clinical realism.`);
    L.push('Use these to build plausible distractors and realistic scenarios. Do NOT write a');
    L.push('question whose correct answer tests only a context fact.');
    L.push(...context.map(f=>ngFactRow(f,f.condition)));
  }
  L.push('');
  L.push('ALLOCATION RULES:');
  L.push('- Facts used by earlier batches have been withheld from this list. Duplicate questions are therefore impossible by construction; do not spend effort avoiding previously tested content.');
  L.push('- Cover as many TARGET facts as the question count allows. A single question may integrate several.');
  L.push('- Every PART 1 concept must carry its supporting fact ID in brackets, e.g. "Digoxin hold parameter [fact-42]".');
  L.push('- If the allocated facts cannot support the full question count, produce fewer questions and say so in PART 2. Never pad with outside knowledge.');
  return L.join('\n');
}
// v21.0: non-frozen P-LATE (Triple-E), 4-Pillar distractor, RN/NP-Bridge firewall, and Slope Red Flag runtime directive
// injected alongside NG_GROUNDING_ADAPTER so Argon verifies stem/distractor rigor before writing PART 1-PART 4.
const NCLEX_PLATE_TRAP_RULES=`### P-LATE (TRIPLE-E) & 4-PILLAR DISTRACTOR ENGINEERING RULES
Use your internal reasoning budget BEFORE writing PART 1-PART 4 to verify every item against these 5 rules:

1. CLINICAL LAYER FIREWALL:
   - Default Scope: Test ONLY facts supplied in this packet (when NP Bridge depth is off, only RN-layer and untagged facts are supplied).
   - If no [NP BRIDGE] rows appear in this packet: NEVER require or assert un-supplied graduate-only mechanisms, receptor cascades, or provider prescribing logic in stems, options, or rationales; every rationale claim must trace strictly to a logged C# anchor from this packet.
   - If [NP BRIDGE] rows DO appear in this packet: Actively test differential tie-breakers ([Slot: A.diff-tiebreaker]), hemodynamic/pathophysiologic mechanisms ([Slot: P.bridge]), physical-exam differentiators ([Slot: L.exam-technique]), and GDMT/hold logic ([Slot: T.pharm-hold]) where allocated.

2. MANDATORY 4-PILLAR DISTRACTOR CONSTRUCTION (NO OBVIOUS FILLER OPTIONS):
   Every incorrect option (distractor) MUST be a realistic clinical action or statement grounded in a logged C# anchor that fails for one of these 4 reasons—and its PART 4 "Why X is wrong:" rationale MUST explicitly label which trap it is while citing (Source: C#):
   - [Priority / First-Action Trap]: A valid action for this condition (e.g., routine charting, notifying the primary health care provider, or jumping to an un-gated intervention) that is WRONG because a higher-ranking step under PRIORITY ORDER (rules 1-8, LOC vs. AIRWAY, and organ/clinical tiebreakers) must happen FIRST — in ABC or CRISIS (rules 1-2) the nurse acts immediately (e.g., airway/oxygen, stopping an offending infusion, or giving an ordered crisis rescue medication), whereas outside rules 1-2 a gating assessment (rule 8) outranks the intervention it gates and Treat / independent never blindly outranks an active crisis rescue prescription.
   - [Twin-Diagnosis Trap]: A gold-standard intervention or expected finding for a look-alike condition or opposite phase in the packet that is HARMFUL, contraindicated, or mismatched here.
   - [Pharm / Lab Hold Trap]: Administering or continuing a medication when a specific lab, electrolyte, or vital sign in the stem violates a source-grounded hold parameter or contraindication in Treat / dependent.
   - [Further-Teaching / Context Trap]: A subtle client self-management error corrected by an Educate fact, or a source-grounded statement that fails to answer the specific question asked.

3. MULTI-CUE DIFFERENTIAL & ACTION-PARAMETER INTEGRATION (MCQ & SATA):
   - Keep output strictly in the four plain-text formats parsed by this worksheet (MCQ, SATA, Ordering, Calculation — never emit JSON or unparsed widget syntax).
   - When sibling exemplars, [PRIORITY DIFFERENTIATOR], or [TRAP: ...] rows appear in the batch, build at least 1-2 items that require linking Look (physical exam) + Analyze (labs/diagnostics) cues to select both the priority Treat action and the Evaluate/Analyze parameter that proves efficacy or early toxicity.

4. NGN TREND STEM ARCHITECTURE (SLOPE RED FLAGS):
   - Do NOT rely solely on blatantly abnormal static numbers when trajectory facts exist in the batch.
   - Whenever the allocated facts support serial cues ([TRAP: trend-slope], [TRAP: pseudo-improvement], or Educate / evaluate), include at least 1 multi-timepoint T0 -> T1 -> T2 Trend stem (MCQ or SATA) where VELOCITY or TRAJECTORY signals impending decompensation or treatment response using ONLY thresholds and directions grounded in the packet (e.g., steep drop toward a hold cutoff, pseudo-normalization from exhausting compensation, narrowing pulse pressure, or rising heart rate with falling blood pressure). Never invent unstated numeric cutoffs.

5. SINGLE DEFENSIBLE ANSWER AUDIT (ANTI-AMBIGUITY CHECK):
   - For single-best-answer / Priority items: Verify that no two options represent simultaneous equal-priority actions; the keyed answer must clearly precede every distractor under explicit source sequence or PRIORITY ORDER (rules 1-8 and tiebreakers).
   - For SATA: Every correct and incorrect option must trace to a logged C# anchor; never make an option wrong solely via a semantic absolute ("always/never")—make it wrong via physiological, priority, or safety incompatibility grounded in the packet.`;
// v18.0 (review, dead code): ngParseFactIds (every fact id anywhere in a response) had no callers and was removed;
// ngCitedFactIds reads the citations that count.

function ngSplitParts(raw){
  // v17.15: headings were matched anywhere, case-insensitively, so a "part 4" in PART 1 or 2 started PART 4 early and
  // PART 4 then contained PART 3. A heading now starts its line (after any markdown or rule characters) and is not a
  // "PART 3 and PART 4" list; a response without line-start headings falls back to the earlier match, and any overlap
  // that remains is refused by ngSpliceParts.
  const head=n=>'^[^\\w\\n]*PART[ \\t]*'+n+'\\b(?![ \\t]*(?:and\\b|or\\b|&|,|\\/|[-–][ \\t]*\\d))';
  const grab=(a,b)=>{const m=raw.match(new RegExp(head(a)+'[^\\n]*\\n([\\s\\S]*?)(?='+head(b)+')','im'))||raw.match(new RegExp('PART\\s*'+a+'\\b[^\\n]*\\n([\\s\\S]*?)(?=PART\\s*'+b+'\\b|$)','i'));return m?m[1].trim():'';};
  const p1=grab(1,2),p2=grab(2,3),p3=grab(3,4);
  // v17.7 + v18.0 (review L32) + v21.10 (Phase 3): locate the final line-start DISTRIBUTION: marker FIRST and slice PART 4 up to that exact index so pharmacology ADME prose ("Distribution: ...") inside rationales never truncates PART 4.
  const dm=[...raw.matchAll(/^[^\w\n]*DISTRIBUTION:([^\n]*)/gim)].pop()||raw.match(/DISTRIBUTION:([^\n]*)/i);
  const p4Head=raw.match(new RegExp(head(4)+'[^\\n]*\\n','im'))||raw.match(/PART\s*4\b[^\n]*\n/i);
  let p4='';
  if(p4Head){
    const p4Start=p4Head.index+p4Head[0].length;
    const p4End=dm&&dm.index>=p4Start?dm.index:raw.length;
    p4=raw.slice(p4Start,p4End);
  }
  // v18.0 (review M12): the heading prefix was three overlapping runs ([^\S\n]*[^\w\n]*[^\S\n]*), so a long run of
  // spaces in the key took seconds to minutes per scan. Each prefix step now starts with a symbol; same matches.
  const verify=p4.search(/\n[^\S\n]*(?:[^\w\s][^\S\n]*)*FINAL[^\S\n]*(?:[—–-][^\S\n]*)?VERIFY\b|\n[^\S\n]*Q\d{1,3}[^\S\n]*:[^\S\n]*topic[^\S\n]*=/);
  if(verify>=0)p4=p4.slice(0,verify).replace(/(?:\n[^\S\n]*[═=─━*#_-]{3,}[^\S\n]*)+\s*$/,'');
  return{p1,p2,p3,p4:p4.trim(),dist:dm?dm[1].trim():''};
}
// v15.7: resolve PART 3/4 citations back to fact IDs.
// The grounding adapter asks for [fact-N] in PART 1 concept names; NCLEX_GEN_PROMPT asks for
// C-numbers in PART 4 ("Source: C7"). Nothing ever asks for fact IDs in Parts 3/4, so the
// v15 decision to count fact-N there produced a coverage figure that was structurally always
// zero — 0/122 on a real 50-question run. v15 narrowed the scan to Parts 3+4 for a good
// reason (scanning the whole response counted PART 1's mandatory listing and read ~100%
// regardless of the questions); the mistake was counting the wrong token there.
// This maps C-number -> fact IDs through PART 1 and resolves what Parts 3/4 actually cite,
// which is the thing the metric was always meant to measure. No prompt change needed.
function ngConceptFactMap(p1){
  const map=new Map(),seen=new Set();
  for(const line of String(p1||'').split('\n')){
    const cm=line.match(/^\s*(C\d+)\s*\|/i);if(!cm)continue;
    const name=cm[1].toUpperCase(),ids=[...line.matchAll(/\bfact-[a-z0-9_-]+\b/gi)].map(m=>m[0].toLowerCase());
    // v15.17: a duplicate concept ID is ambiguous, including duplicate copies of the same mapping.
    if(seen.has(name)){map.delete(name);continue;}seen.add(name);
    if(ids.length)map.set(name,[...new Set(ids)]);
  }
  return map;
}
// v15.17: C5 can name anatomy even when the worksheet has a C5 concept. Resolve only explicit citations.
function ngExplicitReferences(text){
  const out=new Set(),body=String(text||'');
  for(const m of body.matchAll(/\bfact-[a-z0-9_-]+\b/gi))out.add(m[0].toLowerCase());
  const re=/\b(?:sources?\s*:|cites?\b)\s*\[?\s*((?:C\d+|fact-[a-z0-9_-]+)(?:(?:\s*(?:,|;|\/|&|\band\b)\s*|\s+)(?:C\d+|fact-[a-z0-9_-]+))*)/gi;
  for(const m of body.matchAll(re))for(const r of m[1].matchAll(/C\d+|fact-[a-z0-9_-]+/gi))out.add(/^c/i.test(r[0])?r[0].toUpperCase():r[0].toLowerCase());
  return out;
}
function ngCitedFactIds(p1,p3,p4){
  const map=ngConceptFactMap(p1),out=new Set();
  for(const ref of ngExplicitReferences((p3||'')+'\n'+(p4||''))){if(ref.startsWith('fact-'))out.add(ref);else for(const id of map.get(ref)||[])out.add(id);}
  return out;
}
function ngParseConcepts(p1){
  const out=[];
  for(const line of p1.split('\n')){
    const m=line.match(/^\s*(C\d+)\s*\|\s*([^|]+?)\s*\|/i);
    if(m)out.push({id:m[1].toUpperCase(),name:m[2].trim()});
  }
  return out;
}
function ngParseCited(p2){
  const ids=new Set();
  // v15.8: brackets are now optional. The prompt asks for "cites [C1, C2]" but the model
  // frequently writes "cites C1, C2" — three of five batches in one run fell through to
  // stem-based dedup, which silently weakens duplicate detection across batches.
  // Both forms stop at the first non-citation token, so surrounding prose is not scooped up.
  const re=/cites?\s*(?:\[([^\]]+)\]|((?:C\d+[,\s]*)+))/gi;let m;
  while((m=re.exec(p2))){
    String(m[1]||m[2]||'').split(/[,\s]+/).forEach(s=>{const h=s.match(/^C\d+$/i);if(h)ids.add(h[0].toUpperCase());});
  }
  return[...ids];
}
function ngSplitNumbered(text){
  if(!text)return[];
  const blocks=[];let cur=null,last=0;
  // v15.17: when parsing an answer key, ascending numbered Ordering steps are still content.
  const answerKeys=/^[ \t]{0,4}(?:Q)?\d{1,3}[.)][ \t]+ANSWER:/im.test(text);
  for(const line of text.split('\n')){
    const m=line.match(answerKeys?/^[ \t]{0,4}(?:Q)?(\d{1,3})[.)][ \t]+ANSWER:/i:/^\s{0,4}(?:Q)?(\d{1,3})[.)]\s+\S/);
    const n=m?parseInt(m[1]):0;
    // v15.8: a new block only where the number ASCENDS.
    // PART 4's entry for an Ordering question carries its own numbered step list — the
    // prompt asks for "one line per step" — restarting at 1 at the same indentation. Those
    // steps parsed as new question blocks, and because the caller builds its lookup with
    // new Map(blocks.map(...)), which keeps the LAST match for a number, an ordering step
    // silently replaced question 1's real answer entry: 14 blocks for 10 questions, Q1
    // reported as having no ANSWER line and no Why lines. Question numbering only ever
    // ascends, so a number that does not is content inside the current block.
    // The n<=999 ceiling stays: it no longer encodes the UI's batch bound, but it still
    // rejects a four-digit figure in prose being read as a question number.
    if(m&&n>last&&n<=999){if(cur)blocks.push(cur);cur={num:n,lines:[line]};last=n;}
    else if(cur)cur.lines.push(line);
  }
  if(cur)blocks.push(cur);
  return blocks.map(b=>({num:b.num,text:b.lines.join('\n').replace(/\s+$/,'')}));
}
/* ── v15.7 B1c: deterministic worksheet validation ──
 * THE PROBLEM THIS CLOSES. NCLEX_GEN_PROMPT's gate runs inside the authoring call and
 * reports itself on the DISTRIBUTION line. "Never report compliance you have not verified"
 * is an unfalsifiable instruction: the only witness to the check is the thing being checked.
 * The suite had three validators and none of them covered its primary item producer.
 * Everything here is deterministic, costs no API calls, and checks the model's own claims
 * against the artifact it actually produced.
 * The KB architecture already states the governing principle — fresh attention on the same
 * chunk beats a same-call self-audit, which models rubber-stamp. This is the code half of
 * that; the audit pass (B1d) is the fresh-attention half.
 */
// Parse ONE numbered Part 3 block into a structured item. Format is fixed by the prompt:
// a stem line, then "A. text" option lines. Ordering items use "___ step" and calculation
// items end with "Answer: ____".
// v21.10 (Phase 3): shared organism-binomial guard so wrapped lines like "C. difficile" or "E. coli" are not misparsed as option headers in ngParseItem or ngShuffleWorksheetOptions.
const NG_BINOMIAL_SPECIES_RE=/^(?:difficile|coli|aureus|albicans|pneumoniae|pylori|trachomatis|tetani|botulinum|perfringens|diphtheriae|jejuni|neoformans|pyogenes|agalactiae|epidermidis|saprophyticus|influenzae|meningitidis|gonorrhoeae|tuberculosis|leprae|pallidum|burgdorferi|rickettsii|pneumophila|aeruginosa|mirabilis|marcescens|fragilis|histolytica|lamblia|gondii|falciparum|vivax)\b/;
function ngParseItem(block){
  const raw=String(block?.text||''),body=raw.replace(/^(\s{0,4})(?:Q)?\d{1,3}[.)][ \t]*/,''),options=[],steps=[],stem=[];
  const bioRe=typeof NG_BINOMIAL_SPECIES_RE!=='undefined'?NG_BINOMIAL_SPECIES_RE:/^(?:difficile|coli|aureus|albicans|pneumoniae|pylori|trachomatis|tetani|botulinum|perfringens|diphtheriae|jejuni|neoformans|pyogenes|agalactiae|epidermidis|saprophyticus|influenzae|meningitidis|gonorrhoeae|tuberculosis|leprae|pallidum|burgdorferi|rickettsii|pneumophila|aeruginosa|mirabilis|marcescens|fragilis|histolytica|lamblia|gondii|falciparum|vivax)\b/;
  let choices=false,isCalc=false;
  for(const line of body.split('\n')){
    const option=line.match(/^[ \t]*([A-Z])([.)])[ \t]*(.*)$/);
    const isOrganismWrap=option&&option[2]==='.'&&(bioRe.test(option[3].trim())||(/^[a-z]/.test(option[3].trim())&&option[1]!==String.fromCharCode(65+options.length)));
    if(option&&!isOrganismWrap){choices=true;options.push({label:option[1],text:option[3].trim()});continue;}
    const step=line.match(/^[ \t]*_{2,}[ \t]*(.*)$/);
    if(step){choices=true;steps.push({label:String(steps.length+1),text:step[1].trim()});continue;}
    if(/^[ \t]*Answer:[ \t]*_{2,}/i.test(line)){choices=true;isCalc=true;continue;}
    // v16.9: once the choices began, a wrapped option's continuation line was dropped, so the
    // audit reviewed a shorter option than the worksheet and the export actually show. Only an
    // INDENTED line continues an option; a flush-left trailing line is still ignored as before.
    if(choices){
      const cont=/^[ \t]+\S/.test(line)?line.trim():'',last=steps.length?steps[steps.length-1]:options[options.length-1];
      if(cont&&last&&!isCalc)last.text=(last.text?last.text+' ':'')+cont;
      continue;
    }
    stem.push(line);
  }
  const stemText=stem.join(' ').replace(/\s+/g,' ').trim(),isSata=/select all that apply/i.test(stemText);
  const type=steps.length?'Ordering':isCalc?'Calculation':isSata?'SATA':options.length?'MCQ':'Unknown';
  return{num:block?.num,type,stem:stemText,options,steps,raw};
}
function ngParseKeyItem(block){
  const raw=String(block?.text||''),body=raw.replace(/^(\s{0,4})(?:Q)?\d{1,3}[.)][ \t]*/,''),am=body.match(/^[ \t]*ANSWER:[ \t]*([^\n]*)/im);
  const rationales=[],answerLines=[];let current=null,inAnswer=false;
  for(const line of body.split('\n')){
    // v18.0 (review M9): the prompt asks for "Why X is wrong", but a model that wrote "Why X is incorrect" had those lines
    // folded into the previous rationale, failed the batch and skipped its item audit. "incorrect" now reads as "wrong".
    const why=line.match(/^[ \t]*Why[ \t]+([A-Z])[ \t]+is[ \t]+(correct|wrong|incorrect)[ \t]*:?[ \t]*(.*)$/i);
    if(why){current={label:why[1].toUpperCase(),kind:why[2].toLowerCase()==='correct'?'correct':'wrong',text:why[3].trim()};rationales.push(current);inAnswer=false;continue;}
    if(/^[ \t]*(?:Strategy|Tags):/i.test(line)){current=null;inAnswer=false;continue;}
    if(/^[ \t]*ANSWER:/i.test(line)){inAnswer=true;answerLines.push(line.replace(/^[ \t]*ANSWER:[ \t]*/i,''));continue;}
    if(current)current.text+=(current.text?'\n':'')+line.trim();else if(inAnswer)answerLines.push(line);
  }
  // v21.10 (Phase 6 L4): anchor Tags: at line start so prose like "triage tags:" inside a rationale cannot hijack tier/CJMM extraction.
  const tags=(raw.match(/^[ \t]*Tags:[ \t]*([^\n]+)/im)||[])[1]||'',tierm=tags.match(/Tier\s*([123])/i);
  const cj=(tags.match(/\|\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\s*$/)||[])[1]||'';
  return{num:block?.num,answer:am?am[1].trim():'',answerBody:answerLines.join('\n').trim(),rationales,whyLabels:new Set(rationales.map(r=>r.label)),tier:tierm?Number(tierm[1]):0,cjmm:cj.trim(),raw};
}
// v15.17: immutable arrays retain the exact supplied packet across initial and repair validation.
function ngWorksheetContract({allocation=null,pool=[],expectedCount=0,knownFactIds=[]}={}){
  const ids=facts=>Object.freeze([...new Set(facts.map(f=>String(f.id||f).toLowerCase()))]);
  const all=pool.flatMap(g=>g.facts||[]),targets=allocation?allocation.targets:all,context=allocation?allocation.context:[];
  return Object.freeze({allocation:!!allocation,expectedCount:Number(expectedCount)||0,targetFactIds:ids(targets),allowedFactIds:ids([...targets,...context]),knownFactIds:ids(knownFactIds)});
}
// v18.0 (review L31): an Oxford-comma SATA key ("A, C, and E") parsed as no answer and failed the whole batch; the same
// separator grammar is used by ngLetterNumberedOptions and ngShuffleWorksheetOptions and was widened there too.
// v21.10 (Phase 2): group optional [ \t]*(?:and\b|&) atomically after ',' so consecutive whitespace quantifiers cannot cause exponential ReDoS backtracking.
function ngAnswerLabels(answer){
  const value=String(answer||'').trim(),m=value.match(/^([A-Z])((?:(?:[ \t]*(?:,(?:[ \t]*(?:and\b|&))?|;|\/|&|\band\b)[ \t]*|[ \t]+)[A-Z]\b)*)(?=$|[ \t.:—–(-])/i);
  return m?[...m[0].matchAll(/\b[A-Z]\b/gi)].map(x=>x[0].toUpperCase()):[];
}
function ngRationaleText(text){return String(text||'').replace(/\(\s*Sources?\s*:[^)]*\)/gi,'').replace(/\bSources?\s*:[\s\S]*$/i,'').trim();}
function ngOrderingAnswers(item,key){
  const labels=item.steps.map(s=>s.label),a=ngRationaleText(key.answer);
  if(/^\d+(?:(?:\s*(?:,|→|->|>|then|[-–—])\s*|\s+)\d+)+$/i.test(a))return a.match(/\d+/g);
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  const rows=String(key.answerBody||'').split('\n').map(s=>s.replace(/^\s*\d+[.)]\s*/,'').trim()).filter(Boolean);
  // v23.3 + v24.0: strip sequential 1..n ordinals on inline arrow answers; avoid splitting on arrows embedded inside a step's own text when multi-line rows match labels.length; compare case-insensitively and strip trailing periods before ':'/dash prefix checks.
  const arrowInStep=item.steps.some(s=>/→|->/.test(String(s&&s.text||'')));
  const uniArrow=a.includes('→')?a.split(/\s*→\s*/):[];
  const rawArrow=(uniArrow.length===labels.length)?uniArrow:a.split(/\s*(?:→|->)\s*/);
  const stripOrd=arr=>{const ms=arr.map(s=>String(s||'').trim().match(/^(?:step[ \t]+)?(?:\((\d{1,2})\)|(\d{1,2})[ \t]*[.):])[ \t]+([\s\S]+)$/i));return ms.every((m,i)=>m&&Number(m[1]||m[2])===i+1)?ms.map(m=>m[3].trim()):arr;};
  const arrow=rawArrow.length>1?stripOrd(rawArrow):rawArrow;
  const ordered=(arrowInStep&&rows.length===labels.length)?rows:(arrow.length===labels.length?arrow:(rows.length===labels.length?rows:(arrow.length>1?arrow:rows)));
  if(ordered.length!==labels.length)return [];
  return ordered.map(row=>{const text=norm(ngRationaleText(row)).toLowerCase(),td=text.replace(/\.$/,''),hits=item.steps.filter(s=>{const st=norm(s.text).toLowerCase(),sd=st.replace(/\.$/,'');return text===st||(td&&td===sd)||text.startsWith(st+' —')||text.startsWith(st+' –')||text.startsWith(st+':')||(sd&&(text.startsWith(sd+' —')||text.startsWith(sd+' –')||text.startsWith(sd+':')));});return hits.length===1?hits[0].label:'?';});
}
function ngWorksheetQuestionIssues(item,key){
  const issues=[],bad=msg=>issues.push({sev:'error',msg:'Q'+item.num+': '+msg}),labels=item.options.map(o=>o.label),answers=ngAnswerLabels(key.answer);
  if(!item.stem)bad('question stem is empty');
  if(item.type==='Unknown')bad('question has no usable options, ordering steps, or calculation blank');
  if(labels.some(l=>!l)||new Set(labels).size!==labels.length)bad('option labels must be nonempty and unique');
  if(item.options.some(o=>!o.text))bad('option text is empty');
  if(['MCQ','SATA'].includes(item.type)){
    if(/\b[A-Z][ \t]+or[ \t]+[A-Z]\b/i.test(key.answer))bad('ANSWER gives alternatives instead of one answer set');
    if(item.type==='MCQ'&&answers.length!==1)bad('MCQ must have exactly one correct answer');
    if(item.type==='SATA'&&(answers.length<2||answers.length>4||answers.length>=labels.length))bad('SATA must select 2-4 answers without selecting every option');
    if(new Set(answers).size!==answers.length)bad('correct answer labels are duplicated');
    if(answers.some(a=>!labels.includes(a)))bad('correct answer is not among the options');
    const ratLabels=key.rationales.map(r=>r.label);
    if(new Set(ratLabels).size!==ratLabels.length)bad('rationale labels are duplicated');
    for(const r of key.rationales){if(!labels.includes(r.label))bad('rationale label '+r.label+' is not among the options');if(!ngRationaleText(r.text))bad('rationale '+r.label+' has no explanation text');if((r.kind==='correct')!==answers.includes(r.label))bad('rationale '+r.label+' disagrees with the ANSWER labels');}
  }
  if(item.type==='Ordering'){
    const order=ngOrderingAnswers(item,key),expected=item.steps.map(s=>s.label);
    if(item.steps.some(s=>!s.text))bad('ordering step text is empty');
    if(new Set(item.steps.map(s=>s.text)).size!==item.steps.length)bad('ordering steps must be distinct');
    if(order.length!==expected.length||new Set(order).size!==order.length||order.some(x=>!expected.includes(x)))bad('Ordering answer must use every presented step exactly once');
    const explanation=key.answerBody.split('\n').slice(1).filter(s=>ngRationaleText(s).trim());
    if(explanation.length<expected.length)bad('Ordering answer needs an explanation for every step');
  }
  if(item.type==='Calculation'){
    if(!/^[+−-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)/.test(key.answer))bad('Calculation answer must contain the computed value');
    if(!key.answerBody.split('\n').slice(1).some(s=>ngRationaleText(s).trim())&&!key.rationales.some(r=>ngRationaleText(r.text))&&!/[=×÷*]/.test(key.answerBody))bad('Calculation answer has no worked explanation');
  }
  return issues;
}
function ngWorksheetGroundingIssues(parts,q3,q4,contract){
  if(!contract)return [];
  const issues=[],bad=msg=>issues.push({sev:'error',msg}),map=ngConceptFactMap(parts.p1),seen=new Set(),allowed=new Set(contract.allowedFactIds),known=new Set(contract.knownFactIds),targets=new Set(contract.targetFactIds);
  const check=(id,where)=>{if(!/^fact-\d+$/.test(id)||!known.has(id)){bad(where+': unknown fact ID '+id);return false;}if(!allowed.has(id)){bad(where+': '+id+' was not supplied to this batch');return false;}return true;};
  for(const line of parts.p1.split('\n')){
    const m=line.match(/^\s*(C\d+)\s*\|/i);if(!m)continue;const name=m[1].toUpperCase();
    if(seen.has(name)){bad('Duplicate concept ID '+name);continue;}seen.add(name);
    const ids=[...line.matchAll(/\bfact-[a-z0-9_-]+\b/gi)].map(x=>x[0].toLowerCase());
    if(!ids.length)bad(name+': concept has no supporting stable fact ID');else ids.forEach(id=>check(id,name));
  }
  const resolve=(text,where,required=false)=>{
    const refs=ngExplicitReferences(text),out=new Set();
    if(required&&!refs.size)bad(where+': lacks an explicit Source/cites reference');
    for(const ref of refs){const ids=ref.startsWith('fact-')?[ref]:map.get(ref);if(!ids?.length){bad(where+': unknown or ambiguous concept ID '+ref);continue;}for(const id of ids)if(check(id,where))out.add(id);}
    return out;
  };
  // PART 2 citations are claims too, but cannot substitute for per-answer references.
  resolve(parts.p2,'PART 2');resolve(parts.p3,'PART 3');resolve(parts.p4,'PART 4');
  const byNum=new Map(q4.map(k=>[k.num,k]));
  for(const item of q3){const key=byNum.get(item.num);if(!key)continue;
    const correct=new Set(),answers=ngAnswerLabels(key.answer);
    if(['MCQ','SATA'].includes(item.type))for(const r of key.rationales){const ids=resolve(r.text,'Q'+item.num+' rationale '+r.label,true);if(answers.includes(r.label))for(const id of ids)correct.add(id);}
    else for(const id of resolve(key.answerBody,'Q'+item.num+' answer reasoning',true))correct.add(id);
    if(contract.allocation&&![...correct].some(id=>targets.has(id)))bad('Q'+item.num+': correct-answer reasoning must cite at least one target fact; supporting context alone cannot be a question target');
  }
  return issues;
}
function ngWorksheetCompleteness(parts,expectedCount){
  const requested=Number(expectedCount)||0,actual=ngSplitNumbered(parts.p3).length;
  return{requested,actual,short:!!requested&&actual<requested,explained:/\b(?:fewer|shortfall|shortage|cannot\s+(?:support|meet|produce)|insufficient|not\s+enough|ran\s+out)\b/i.test(parts.p2)};
}
// v15.17: one current snapshot per batch survives audit interruption, with completed verdicts retained.
function ngUpsertWorksheetBatch(results,entry){return results.some(r=>r.n===entry.n)?results.map(r=>r.n===entry.n?entry:r):[...results,entry];}
function ngWorksheetAuditSeed(gate){return gate.filter(g=>!g.eligible).map(g=>({...g,status:'N/A',criterion:'',detail:'The item-quality rubric applies to single-best-answer MCQs only.',warns:[]}));}
function ngRepairShapeIssues(fixed){
  const issues=[],bad=msg=>issues.push({sev:'error',msg:'Invalid worksheet repair: '+msg}),obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),str=x=>typeof x==='string'&&x.trim();
  if(!obj(fixed)){bad('expected an object');return issues;}
  if(!str(fixed.stem)||!str(fixed.correctLabel))bad('stem and correctLabel must be nonempty text');
  if(!Array.isArray(fixed.options)||!fixed.options.length)bad('options must be a nonempty array');else for(const o of fixed.options)if(!obj(o)||!str(o.label)||!str(o.text))bad('each option needs a text label and body');
  if(!Array.isArray(fixed.rationales)||!fixed.rationales.length)bad('rationales must be a nonempty array');else for(const r of fixed.rationales)if(!obj(r)||!str(r.label)||!str(r.text)||!str(r.source))bad('each rationale needs a text label, explanation and source');
  if(fixed.repairNote!==undefined&&typeof fixed.repairNote!=='string')bad('repairNote must be text');return issues;
}
// Pull the model's self-reported Types counts off the DISTRIBUTION line.
function ngParseDistribution(dist){
  const out={types:Object.create(null),tiers:Object.create(null),present:!!String(dist||'').trim()};
  const t=String(dist||'').match(/Types\s*\[([^\]]*)\]/i);
  if(t)for(const m of t[1].matchAll(/([A-Za-z]+)\s*:\s*(\d+)/g))out.types[m[1].toLowerCase()]=Number(m[2]);
  const ti=String(dist||'').match(/Tier\s*\[([^\]]*)\]/i);
  if(ti)for(const m of ti[1].matchAll(/([123])\s*:\s*(\d+)/g))out.tiers[m[1]]=Number(m[2]);
  return out;
}
// `expectedCount` is the batch size the app actually asked for — buildBatchBlock overrides
// the prompt's default of 10, so the constant 10 is NOT the contract.
function validateNCLEXWorksheet(raw,expectedCount,contract){
  const issues=[];
  const text=String(raw||'');
  if(!text.trim()){issues.push({sev:'error',msg:'Worksheet is empty'});return issues;}
  const parts=ngSplitParts(text);
  for(const[k,label]of[['p1','PART 1'],['p2','PART 2'],['p3','PART 3'],['p4','PART 4']])
    if(!parts[k])issues.push({sev:'error',msg:`${label} is missing or empty — the prompt requires all four parts`});
  const q3=ngSplitNumbered(parts.p3).map(ngParseItem);
  const q4=ngSplitNumbered(parts.p4).map(ngParseKeyItem);
  const n=Number(expectedCount)||0;
  // v15.17: ngSplitNumbered deliberately protects Ordering lists; inspect only actual key headers for duplicate question IDs.
  for(const [part,keyOnly] of [[parts.p3,false],[parts.p4,true]]){
    const headings=[...part.matchAll(keyOnly?/^[ \t]{0,4}(?:Q)?(\d{1,3})[.)][ \t]+ANSWER:/gim:/^[ \t]{0,4}(?:Q)?(\d{1,3})[.)][ \t]/gm)].map(m=>Number(m[1]));
    if(new Set(headings).size!==headings.length)issues.push({sev:'error',msg:(keyOnly?'PART 4':'PART 3')+': duplicate question IDs'});
    if(headings.some((num,i)=>num!==i+1))issues.push({sev:'error',msg:(keyOnly?'PART 4':'PART 3')+': question IDs are not sequential from 1'});
  }
  issues.push(...ngWorksheetGroundingIssues(parts,q3,q4,contract));
  const completeness=ngWorksheetCompleteness(parts,n);
  if(completeness.short)issues.push({sev:'warn',msg:'Worksheet completeness: '+completeness.actual+'/'+completeness.requested+' requested questions. '+(completeness.explained?'PART 2 declares a shortfall.':'PART 2 gives no clear shortfall explanation.')});

  if(n&&q3.length!==n)issues.push({sev:'error',msg:`PART 3 has ${q3.length} numbered question(s); this batch asked for ${n}`});
  if(n&&q4.length!==n)issues.push({sev:'error',msg:`PART 4 has ${q4.length} numbered entr(y/ies); this batch asked for ${n}`});
  if(q3.length&&q4.length&&q3.length!==q4.length)
    issues.push({sev:'error',msg:`PART 3 and PART 4 disagree: ${q3.length} questions vs ${q4.length} answer entries`});

  // Truncation. A worksheet cut mid-answer-key is unusable, and the prompt explicitly says
  // to shorten the batch rather than truncate — so a short last entry is a contract breach.
  const last4=q4[q4.length-1];
  if(last4&&!/Tags:/i.test(last4.raw))
    issues.push({sev:'error',msg:`PART 4 entry ${last4.num} has no Tags line — the answer key appears truncated mid-entry`});
  if(q3.length&&!parts.dist)
    issues.push({sev:'warn',msg:'No DISTRIBUTION line — the prompt requires one after PART 4'});

  const byNum=new Map(q4.map(k=>[k.num,k]));
  for(const item of q3){
    const where=`Q${item.num}`;
    const key=byNum.get(item.num);
    if(!key){issues.push({sev:'error',msg:`${where}: no matching PART 4 answer entry`});continue;}
    if(!key.answer)issues.push({sev:'error',msg:`${where}: PART 4 entry has no ANSWER line`});
    issues.push(...ngWorksheetQuestionIssues(item,key));
    // The prompt promises a Why line for EVERY option, correct and incorrect alike.
    for(const o of item.options)
      if(!key.whyLabels.has(o.label))
        issues.push({sev:'error',msg:`${where}: option ${o.label} has no "Why ${o.label} is…" line in PART 4`});
    if(item.type==='MCQ'&&item.options.length!==4)
      issues.push({sev:'warn',msg:`${where}: MCQ has ${item.options.length} options; the prompt specifies 4`});
    if(item.type==='SATA'&&(item.options.length<5||item.options.length>6))
      issues.push({sev:'warn',msg:`${where}: SATA has ${item.options.length} options; the prompt specifies 5-6`});
    // Model-authored text only — never the anchor quotations in the Why lines.
    neiaTerminologyScan(item.stem,`${where} stem`,issues);
    for(const o of item.options)neiaTerminologyScan(o.text,`${where} option ${o.label}`,issues);
    // MCQ-only surface heuristics, same scope rule as everywhere else.
    if(item.type==='MCQ'){
      // v21.10 (Phase 3): use ngAnswerLabels instead of raw \b([A-Z])\b so narrative keys never extract an unrelated capital letter.
      const keyLabels=ngAnswerLabels(key.answer);
      itemHeuristics({type:'MCQ',stem:item.stem,options:item.options,
        correctAnswers:keyLabels.length===1?keyLabels:[]},issues,where);
    }
  }

  // THE SELF-REPORT CHECK. A DISTRIBUTION line that disagrees with the worksheet's own
  // contents means the model reported compliance it did not verify — the exact failure the
  // in-call gate cannot detect, because it is the thing being checked.
  const d=ngParseDistribution(parts.dist);
  // v15.7: a DISTRIBUTION line in the wrong FORMAT is not the same as a compliant one. A real
  // run emitted prose ("Tier 1: 6 (Q1, Q3, ...), Tier 2: 3 ...") instead of the required
  // "Tier [1:_ 2:_ 3:_] | Types [...]" shape. Both regexes missed, every comparison loop
  // iterated over nothing, and the batch reported 0 errors — the self-report check silently
  // disabled itself on exactly the output it exists to police. Say so out loud instead.
  if(d.present&&q3.length&&!Object.keys(d.types).length&&!Object.keys(d.tiers).length)
    issues.push({sev:'warn',msg:'DISTRIBUTION line is present but not in the required "Tier [1:_ 2:_ 3:_] | Types [MCQ:_ ...]" format, so its counts could not be checked against the worksheet'});
  if(d.present&&q3.length){
    // v21.10 (Phase 2 + Phase 3): null-prototype counters and union-of-keys comparison so omitted PART 3 types or PART 4 tiers cannot silently bypass DISTRIBUTION self-report verification.
    const actualTypes=Object.create(null);
    for(const it of q3)actualTypes[it.type.toLowerCase()]=(actualTypes[it.type.toLowerCase()]||0)+1;
    const alias=k=>k==='calc'?'calculation':k;
    const reportedTypes=Object.create(null);
    for(const[k,v]of Object.entries(d.types)){const ck=alias(k);reportedTypes[ck]=(reportedTypes[ck]||0)+v;}
    if(Object.keys(reportedTypes).length){
      for(const ck of new Set([...Object.keys(reportedTypes),...Object.keys(actualTypes)])){
        const v=reportedTypes[ck]||0,a=actualTypes[ck]||0;
        if(a!==v)issues.push({sev:'error',msg:`DISTRIBUTION claims ${v} ${ck.toUpperCase()} item(s) but PART 3 contains ${a} — the worksheet does not match its own reported distribution`});
      }
    }
    const actualTiers=Object.create(null);
    for(const k of q4)if(k.tier)actualTiers[k.tier]=(actualTiers[k.tier]||0)+1;
    if(Object.keys(actualTiers).length&&Object.keys(d.tiers).length){
      for(const tk of new Set([...Object.keys(d.tiers),...Object.keys(actualTiers)])){
        const v=d.tiers[tk]||0,a=actualTiers[tk]||0;
        if(a!==v)issues.push({sev:'error',msg:`DISTRIBUTION claims ${v} Tier ${tk} item(s) but PART 4 tags show ${a}`});
      }
    }
  }
  return issues;
}
// v15.7 B1d: worksheet items are freestanding, so the gate list is a flat map over PART 3.
// Same MCQ-only scope as the case generator — the rubric is not validated for the others.
function nclexGateItems(items){
  return (items||[]).map(it=>({num:it.num,item:it,key:'q'+it.num,
    eligible:it.type==='MCQ'&&it.options.length>=3}));
}
// Render a repaired item back into worksheet text. STRATEGY and TAGS are carried over
// verbatim from the original PART 4 entry rather than regenerated: they encode tier, CJMM,
// and LATTE bucket, which the DISTRIBUTION line already counts. Letting a repair rewrite
// them would silently invalidate the distribution the worksheet just asserted.
function ngRenderQuestionBlock(num,item){
  // v21.10 (Phase 6 L4): flatten embedded newlines so repaired stems/options cannot corrupt worksheet block boundaries.
  const flat=s=>String(s||'').replace(/\r?\n+/g,' ').replace(/\s+/g,' ').trim();
  const opts=(item.options||[]).map(o=>'     '+String(o.label||'').trim().toUpperCase()+'. '+flat(o.text)).join('\n');
  return '  '+num+'. '+flat(item.stem)+'\n\n'+opts;
}
function ngRenderKeyBlock(num,item,carryStrategy,carryTags){
  // v21.10 (Phase 6 L4): compare option labels case-insensitively (uppercased) and flatten embedded newlines in rationales/sources.
  const flat=s=>String(s||'').replace(/\r?\n+/g,' ').replace(/\s+/g,' ').trim();
  const corr=String(item.correctLabel||'').trim().toUpperCase();
  const L=['  '+num+'. ANSWER: '+corr];
  for(const r of item.rationales||[]){
    const lbl=String(r.label||'').trim().toUpperCase();
    const kind=lbl===corr?'correct':'wrong';
    const src=flat(r.source);
    L.push('     Why '+lbl+' is '+kind+': '+flat(r.text)+(src?' (Source: '+src+')':''));
  }
  if(carryStrategy)L.push(carryStrategy);
  if(carryTags)L.push(carryTags);
  return L.join('\n');
}
// Replace one numbered block inside a PART section. Returns null if the block cannot be
// located unambiguously — the caller then leaves the worksheet untouched. Corrupting a
// worksheet to "fix" a style finding is strictly worse than shipping the finding.
function ngSpliceBlock(sectionText,num,replacement){
  const blocks=ngSplitNumbered(sectionText);
  const target=blocks.filter(b=>b.num===num);
  if(target.length!==1)return null;
  const idx=sectionText.indexOf(target[0].text);
  if(idx<0)return null;
  return sectionText.slice(0,idx)+replacement+sectionText.slice(idx+target[0].text.length);
}
// v15.8: index-based section splice. The previous line used
// workRaw.replace(parts.p3,newP3), which had two defects on model-generated text:
//   1. String.replace(str,str) interprets $$ $& $` $' $n IN THE REPLACEMENT. A repaired
//      option containing "$&" spliced the whole of PART 3 back into itself.
//   2. It replaced the FIRST occurrence anywhere in the document, so if PART 2's audit
//      prose echoed a stem the write landed there and PART 3 was left stale.
// Slicing by index does neither. An empty oldSec returns the doc untouched, because
// replace('') would have prepended.
function ngSpliceSection(doc,oldSec,newSec){
  if(!oldSec)return doc;
  const at=String(doc).indexOf(oldSec);
  return at<0?doc:doc.slice(0,at)+newSec+doc.slice(at+oldSec.length);
}
// v17.15: PART 3 and PART 4 were spliced one after the other with ngSpliceSection, which returns the document unchanged
// when it cannot find the old text. When PART 4 had started early and contained PART 3, the first splice rewrote PART 3
// inside it, the second found nothing, and the choices moved while the answer key stayed. Both sections are now located
// in the original text and replaced in one pass; a missing section or overlapping sections return null, never a
// half-spliced worksheet.
function ngSpliceParts(doc,P,np3,np4){
  const s=String(doc),i3=P.p3?s.indexOf(P.p3):-1,i4=P.p4?s.indexOf(P.p4):-1;
  if(i3<0||i4<0||(i3<i4+P.p4.length&&i4<i3+P.p3.length))return null;
  const [a,b]=i3<i4?[[i3,P.p3,np3],[i4,P.p4,np4]]:[[i4,P.p4,np4],[i3,P.p3,np3]];
  return s.slice(0,a[0])+a[2]+s.slice(a[0]+a[1].length,b[0])+b[2]+s.slice(b[0]+b[1].length);
}
// v17.7: NCLEX_GEN_PROMPT asks for "A. text" choices, but the model sometimes numbers a question's choices
// "1." to "6." and keys it "ANSWER: 1, 2, 3". ngSplitNumbered then read each choice numbered above the question's
// own number as a new question, the answer key attached to the wrong blocks, and the printed worksheet showed the
// choices as questions (a real 154-question run printed Q102's six choices as Q103-Q108, keyed "1, 2, 3"). A run
// of choices numbered from 1 directly under a question is relabelled A, B, C... together with that question's
// ANSWER and "Why N is" lines, only when the answer key agrees exactly and the item is not an ordering item.
// Anything else is left as written for the worksheet checks to report.
function ngLetterNumberedOptions(raw){
  const text=String(raw||''),P=ngSplitParts(text),none={text,relabelled:[]};
  if(!P.p3||!P.p4)return none;
  // Choices may sit at any indentation; a question number, as in ngSplitNumbered, is indented at most 4.
  const NUM=/^([ \t]*)(?:Q)?(\d{1,3})([.)])([ \t]+\S.*)$/,LETTER=/^[ \t]*[A-Z][.)][ \t]/;
  const opens=line=>LETTER.test(line)||/^[ \t]*_{2,}/.test(line)||/^[ \t]*Answer:[ \t]*_{2,}/i.test(line);
  const lines=P.p3.split('\n'),questions=[];let cur=null;
  // A line that could continue a choice run but is also the next question number is that question when
  // lettered choices, ordering blanks, a calculation blank or a fresh "1." follow it before the next number.
  const opensQuestion=i=>{for(let j=i+1;j<lines.length;j++){const m=lines[j].match(NUM);if(m)return Number(m[2])===1;if(opens(lines[j]))return true;}return false;};
  lines.forEach((line,i)=>{
    const m=line.match(NUM);
    if(!m){if(cur){if(LETTER.test(line))cur.lettered=true;if(!cur.run.length)cur.stem.push(line);}return;}
    const n=Number(m[2]),header=m[1].replace(/\t/g,'    ').length<=4;
    if(cur&&!cur.lettered&&!cur.run.length&&n===1){cur.run.push(i);return;}
    if(cur&&cur.run.length&&n===cur.run.length+1&&!(header&&n===cur.num+1&&opensQuestion(i))){cur.run.push(i);return;}
    if(header&&n>(cur?cur.num:0)){cur={num:n,run:[],lettered:false,stem:[m[4]]};questions.push(cur);}
  });
  const keyLines=P.p4.split('\n'),heads=[];
  keyLines.forEach((line,i)=>{const m=line.match(/^[ \t]{0,4}(?:Q)?(\d{1,3})[.)][ \t]+ANSWER:/i);if(m)heads.push({num:Number(m[1]),at:i});});
  const letter=n=>String.fromCharCode(64+n),relabelled=[];
  for(const q of questions){
    const k=q.run.length,head=heads.filter(h=>h.num===q.num);
    if(k<2||k>8||q.lettered||head.length!==1||/\b(?:order|sequence|chronolog|rank)/i.test(q.stem.join(' ')))continue;
    const from=head[0].at,to=(heads.find(h=>h.at>from)||{at:keyLines.length}).at,entry=keyLines.slice(from,to).join('\n');
    // v21.10 (Phase 2): eliminate adjacent whitespace quantifiers after ',' to prevent ReDoS on crafted ANSWER lines.
    const am=keyLines[from].match(/^(.*?ANSWER:[ \t]*)(\d{1,2}(?:(?:[ \t]*(?:,(?:[ \t]*(?:and\b|&))?|;|\/|&|\band\b)[ \t]*|[ \t]+)\d{1,2})*)(?=$|[ \t.:—–(-])(.*)$/i);
    const picks=am?am[2].match(/\d+/g).map(Number):[];
    const whys=[...entry.matchAll(/\bWhy[ \t]+(\d{1,2})[ \t]+is[ \t]+(?:correct|wrong|incorrect)\b/gi)].map(x=>Number(x[1]));
    if(!picks.length||picks.length===k||new Set(picks).size!==picks.length||[...picks,...whys].some(x=>x<1||x>k))continue;
    if(/\bWhy[ \t]+[A-Z][ \t]+is[ \t]+(?:correct|wrong|incorrect)\b/.test(entry))continue;
    q.run.forEach((at,idx)=>{const m=lines[at].match(NUM);lines[at]=m[1]+letter(idx+1)+'.'+m[4];});
    keyLines[from]=am[1]+picks.map(letter).join(', ')+am[3];
    for(let i=from;i<to;i++)keyLines[i]=keyLines[i].replace(/\b(Why[ \t]+)(\d{1,2})([ \t]+is[ \t]+(?:correct|wrong|incorrect)\b)/gi,(s,a,d,b)=>a+letter(Number(d))+b);
    relabelled.push(q.num);
  }
  if(!relabelled.length)return none;
  const spliced=ngSpliceParts(text,P,lines.join('\n'),keyLines.join('\n')); // v17.15: never a half-relabelled batch
  return spliced===null?none:{text:spliced,relabelled};
}
// v17.8: NCLEX_GEN_PROMPT asks ordering items for "the correct sequence and one line per step" with no format, and
// the model writes it many ways. In a real 70-question run, 6 of 7 ordering answers failed the worksheet check
// (15 of its 16 errors), which kept the item audit off every batch: "7. ORDER: 4, 1, 5, 2, 3" (no ANSWER header,
// so the entry was lost and the counts cascaded), "ANSWER:" over "1: Inspection" lines, over "___ 3" blanks or over
// a numbered list, and "ANSWER: Inspection, Auscultation, ...". A bare digit list also meant the sequence of step
// numbers on one item and each step's position on another. When the entry itself shows the order (step texts in
// order on the ANSWER line or its step lines, or blanks filled with positions), the ANSWER line is restated as the
// step texts joined by arrows, which the checks read and a student cannot misread. A digit list is kept only when
// those step lines confirm one of its two meanings. An ordering entry under another label still gets its ANSWER
// header so it is not lost; anything else is left as written for the worksheet checks to report.
function ngCanonicalOrderingAnswers(raw){
  const text=String(raw||''),P=ngSplitParts(text),none={text,rewritten:[]};
  if(!P.p3||!P.p4)return none;
  const items=ngSplitNumbered(P.p3).map(ngParseItem).filter(it=>it.type==='Ordering'&&it.steps.length>1);
  if(!items.length)return none;
  const norm=s=>String(s||'').replace(/\\([.)])/g,'$1').replace(/\s+/g,' ').trim().toLowerCase();
  const HEAD=/^[ \t]{0,4}(?:Q)?(\d{1,3})[.)][ \t]+/,ENTRY=/^[ \t]{0,4}(?:Q)?\d{1,3}[.)][ \t]+(?:ANSWER|(?:correct[ \t]+)?(?:order|sequence))[ \t]*:/i;
  const keyLines=P.p4.split('\n'),drop=new Set(),rewritten=[];
  const find=(n,re)=>keyLines.findIndex(l=>{const m=l.match(HEAD);return !!m&&Number(m[1])===n&&re.test(l.slice(m[0].length));});
  for(const it of items){
    let at=find(it.num,/^ANSWER[ \t]*:/i);const relabel=at<0;
    if(relabel)at=find(it.num,/^(?:correct[ \t]+)?(?:order|sequence)[ \t]*:/i);
    if(at<0)continue;
    const head=keyLines[at],lead=head.match(HEAD)[0],label=head.slice(lead.length).match(/^[^:]*:[ \t]*/)[0];
    const rest=head.slice(lead.length+label.length).replace(/^(?:correct[ \t]+)?(?:sequence|order)[ \t]*:[ \t]*/i,'');
    const body=[];for(let j=at+1;j<keyLines.length&&!ENTRY.test(keyLines[j]);j++){if(/^[ \t]*(?:Strategy|Tags):/i.test(keyLines[j]))break;body.push(j);}
    const steps=it.steps.map(s=>{const t=norm(s.text);return{label:s.label,text:s.text,t,tBare:t.replace(/[.;]+$/,'')};}),n=steps.length;
    // The step whose text a candidate begins with, as a whole phrase; the longest wins.
    // v23.3: also match sentence steps without their trailing period so full-sentence steps ending in "." still match when a trailing period is added or dropped.
    const matchStep=c=>{let best=null,bestLen=0;for(const s of steps){const vs=s.tBare&&s.tBare!==s.t?[s.t,s.tBare]:[s.t];for(const v of vs)if(v&&(c===v||(c.startsWith(v)&&/^[\s:—–(),.;>→-]/.test(c.slice(v.length))))&&v.length>bestLen){best=s;bestLen=v.length;}}return best?{step:best,len:bestLen}:null;};
    const lead1=c=>{const m=matchStep(c);return m?m.step:null;};
    const lineStep=line=>{
      const l=norm(line);
      const cands=[l.replace(/^(?:why[ \t]+)?(?:step[ \t]*)?\d*[ \t]*[:.)]*[ \t]*/,''),...[...l.matchAll(/\(([^()]*)\)/g)].map(m=>m[1].trim()),l.replace(/^[^:]*?\)[ \t]*:[ \t]*/,'')];
      for(const c of cands){const s=lead1(c);if(s)return s;}return null;
    };
    // v23.3: accept sequential 1..n ordinal prefixes ("1. Step A -> 2. Step B -> ...") and preserve trailing periods on full-sentence steps; reject non-sequential/rank prefixes (v17.15 safety contract).
    const fromText=(()=>{let r=norm(ngRationaleText(rest)),prefCount=0;const out=[],ordRe=/^(?:step[ \t]+)?(?:\((\d{1,2})\)|(\d{1,2})[ \t]*[.):])[ \t]+/i;
      while(r){
        let m=matchStep(r);
        if(!m){const pm=r.match(ordRe);if(pm&&Number(pm[1]||pm[2])===out.length+1){const r2=r.slice(pm[0].length);m=matchStep(r2);if(m){prefCount++;r=r2;}}}
        if(!m||out.includes(m.step))return null;
        out.push(m.step);r=r.slice(m.len);
        if(/^[ \t]*[.;]?[ \t]*$/.test(r)){r='';break;}
        r=r.replace(/^[ \t]*(?:[.;][ \t]*)?(?:,|;|→|->|>|\bthen\b)?[ \t]*/,'');
      }
      return out.length===n&&(prefCount===0||prefCount===n)?out.map(s=>s.label):null;})();
    const hits=body.map(j=>lineStep(keyLines[j])).filter(Boolean),seen=[];hits.forEach(s=>{if(!seen.includes(s))seen.push(s);});
    // Step lines may list the order more than once (a list, then one reason per step); every listing must agree.
    const fromLines=seen.length===n&&hits.every((s,i)=>!i||s===seen[0]||s===seen[seen.indexOf(hits[i-1])+1])?seen.map(s=>s.label):null;
    // v17.15 (review H2): step lines that list each presented step's RANK in presented order ("2. Alpha / 3. Beta /
    // 1. Gamma", "Step 2: Alpha") or that simply repeat the presented order were read as the sequence itself, and a
    // failing entry became a passing one with the wrong order printed as its key. Such lines are no longer evidence;
    // the entry keeps its validation errors instead. (The prompt never presents steps in their correct order.)
    const nums=body.filter(j=>lineStep(keyLines[j])).map(j=>(keyLines[j].match(/^[ \t]*(?:why[ \t]+)?(?:step[ \t]*)?(\d{1,2})[ \t]*[:.)]/i)||[])[1]).filter(Boolean).map(Number).slice(0,n);
    const ranked=nums.length===n&&nums.some((x,i)=>x!==i+1),identity=a=>!!a&&a.every((l,i)=>l===steps[i].label);
    const evidence=fromText||(fromLines&&!ranked&&!identity(fromLines)?fromLines:null);
    const blankLines=body.filter(j=>/^[ \t]*_{2,}[ \t]*\d{1,2}[ \t]*$/.test(keyLines[j])),blanks=blankLines.map(j=>Number(keyLines[j].match(/\d+/)[0]));
    const dm=norm(ngRationaleText(rest)).match(/^(\d{1,2}(?:[ \t]*(?:,|→|->|>|\bthen\b|[-–—])[ \t]*\d{1,2})+)\.?$/),digits=dm?dm[1].match(/\d+/g).map(Number):null;
    const perm=a=>!!a&&a.length===n&&new Set(a).size===n&&a.every(x=>x>=1&&x<=n);
    const fromRanks=r=>{const seq=[];r.forEach((rank,i)=>{seq[rank-1]=steps[i].label;});return seq;};
    // v18.0 (review L35): the restated ANSWER joins step texts with arrows and the check splits it on arrows, so a step whose
    // own text contains an arrow turned a valid entry (digits "3, 1, 2") into an invalid one. Such entries are left as written.
    const arrowStep=steps.some(s=>/→|->/.test(s.text));
    let seq=null;
    if(!arrowStep&&blankLines.length&&perm(blanks)){const r=fromRanks(blanks);if(!evidence||r.join()===evidence.join()){seq=r;blankLines.forEach(j=>drop.add(j));}}
    else if(!arrowStep&&evidence&&(!digits||(perm(digits)&&[digits.join(),fromRanks(digits).join()].includes(evidence.join()))))seq=evidence;
    if(seq){
      const src=(rest.match(/\(\s*Sources?\s*:[^)]*\)/gi)||[]).join(' ');
      keyLines[at]=lead+'ANSWER: '+seq.map(l=>steps.find(s=>s.label===l).text).join(' → ')+(src?' '+src:'');
      rewritten.push(it.num);
    // v21.10 (Phase 3): keep unconfirmed ORDER:/SEQUENCE: label intact under ANSWER: so ambiguous bare-digit ordering keys remain flagged (v17.15 safety contract), and splice via ngSpliceParts so overlapping PART 3/4 never half-splice.
    }else if(relabel){keyLines[at]=lead+'ANSWER: '+head.slice(lead.length);rewritten.push(it.num);}
  }
  if(!rewritten.length)return none;
  const spliced=ngSpliceParts(text,P,P.p3,keyLines.filter((_,j)=>!drop.has(j)).join('\n'));
  return spliced===null?none:{text:spliced,rewritten};
}
// v17.15: one letter-reference detector for both shufflers (review findings H3, M8, M10). The case shuffle (v17.1)
// treated every capital letter that matched a label, and every "above" or "below", as a reference, so "A client...",
// "vitamin D", "38.5 °C" and "below 60" kept many case items in the model's order. The worksheet shuffle (v17.12)
// treated a letter after any word outside a short list as plain prose, so "(see C)", "instead of C" and "less urgent
// than A" were shuffled while the text still named the old letter, and it moved "All of the above". Here a capital
// letter that matches a label is a reference unless it is clearly something else: a sentence-opening article A, a
// letter after a clinical noun (vitamin D, hepatitis B, type A), a temperature unit (38.5 °C, 101 F), a hyphenated
// term (D-dimer), an abbreviated organism (C. difficile), or A&O / I&O. Anything uncertain keeps the written order,
// which costs a log line; a missed reference would leave a rationale naming the wrong choice.
const ITEM_LETTER_NOUN=/^(?:vitamins?|hepatitis|hep|types?|groups?|class(?:es)?|factors?|stages?|grades?|schedules?|categor(?:y|ies)|phases?|steps?|parts?|levels?|zones?|plans?|leads?|blood|strep)$/i;
const ITEM_NOT_ARTICLE=/^[ \t]+(?:is|was|are|were|and|or|nor|vs\.?|versus|would|should|could|will|may|might|can|cannot|has|had|does|did|also|alone|only)\b/i;
function itemRefersByLetter(s,labels){
  const text=String(s||'');
  if(/\b(?:former|latter)\b|\b(?:first|second|third|fourth|fifth|sixth|last|final|previous|next|preceding|following|other)[ \t]+(?:(?:two|three|four)[ \t]+)?(?:options?|choices?|answers?|responses?)\b|\b(?:above|below)[ \t]+(?:options?|choices?|answers?|responses?)\b|\b(?:options?|choices?|answers?|responses?)[ \t]+(?:listed[ \t]+)?(?:above|below)\b|\b(?:listed|shown|given|mentioned)[ \t]+(?:above|below)\b|\b(?:all|none|both|neither|either|any)[ \t]+of[ \t]+(?:these|them|those|the[ \t]+(?:above|below|following|others?|options|choices|answers))\b/i.test(text))return true;
  // The caller relabels a singular "option/choice/answer B" itself; any other naming of a label is a reference.
  const rest=text.replace(/\b([Oo]ption|[Cc]hoice|[Aa]nswer)([ \t]+)([A-Z])\b/g,(w,k,sp,l)=>labels.includes(l)?k:w);
  // v21.10 (Phase 6 L4): include lowercase [Aa]nswers? alongside [Oo]ptions?/[Cc]hoices?.
  if(/\b(?:[Oo]ptions?|[Cc]hoices?|[Aa]nswers?)[ \t]+(?:[b-z]\b|a(?=[ \t]*(?:[,.;:)]|$)))/.test(rest))return true;
  const exempt=new Set();
  for(const m of rest.matchAll(/\b([A-Z])[ \t]*(?:,|\/|&|\band\b|\bor\b|\bthrough\b|\bto\b|[-–—](?=[ \t]*[A-Z]\b))[ \t]*([A-Z])\b|\(([A-Z])\)/g)){
    if(m[3]){if(labels.includes(m[3]))return true;continue;}
    const prev=(rest.slice(0,m.index).match(/([A-Za-z]+)[ \t]*$/)||[])[1];
    if((prev&&ITEM_LETTER_NOUN.test(prev))||/^[AI]&O$/.test(m[0].replace(/[ \t]/g,''))){exempt.add(m.index);exempt.add(m.index+m[0].length-1);continue;}
    if(labels.includes(m[1])||labels.includes(m[2]))return true;
  }
  for(const m of rest.matchAll(/(?<![\w°])([A-Z])\b/g)){
    const l=m[1],i=m.index,after=rest.slice(i+1),before=rest.slice(0,i),prev=(before.match(/([A-Za-z]+)[ \t]*$/)||[])[1];
    if(!labels.includes(l)||exempt.has(i))continue;
    if(/^-\w|^\.[ \t]*[a-z]|^&[OI]\b/.test(after))continue;
    if((l==='C'||l==='F')&&/\d[ \t]*°?[ \t]*$/.test(before))continue;
    if(prev&&ITEM_LETTER_NOUN.test(prev))continue;
    if(l==='A'&&/(?:^|[.!?:;—–(\[{"“‘'>*•-]|\n)[ \t]*$/.test(before)&&/^[ \t]+\S/.test(after)&&!ITEM_NOT_ARTICLE.test(after))continue;
    if(l==='I'&&/^['’]\w|^[ \t]+\S/.test(after))continue;
    return true;
  }
  return false;
}
// v17.12: the worksheet kept each choice where the model wrote it, and the model writes the key as A on nearly every
// item; NCLEX_GEN_PROMPT (frozen) only forbids rank cues, not a fixed position. As the case generator has done since
// v17.1 (caseShuffleQuestion), each lettered MCQ and SATA item's choices are Fisher–Yates shuffled once, before the batch
// is split, checked, audited or exported. The ANSWER labels and each "Why X is" line follow their choice; the Why lines
// are reordered correct first, then by letter, as the prompt prints them. A singular "option B" is relabelled with its
// choice. Wording that names choices by letter or position any other way ("A and C", "(B)", "the latter", "Like B,")
// cannot be relabelled safely, so that item keeps its order. An article "A", "hepatitis B" or "vitamin D" is not a
// choice reference. Ordering and calculation items and PARTs 1-2 (working notes, never printed) are unchanged.
function ngShuffleWorksheetOptions(raw,random=Math.random){
  const text=String(raw||''),P=ngSplitParts(text),none={text,shuffled:[],kept:[]};
  if(!P.p3||!P.p4)return none;
  const OPT=/^([ \t]*)([A-Z])([.)])(.*)$/,WHY=/^([ \t]*Why[ \t]+)([A-Z])([ \t]+is[ \t]+(correct|wrong|incorrect)\b)(.*)$/i,REF=/\b([Oo]ption|[Cc]hoice|[Aa]nswer)([ \t]+)([A-Z])\b/g;
  const letter=i=>String.fromCharCode(65+i),keys=new Map();
  // v21.10 (Phase 4 M14): parse P.p3 and P.p4 numbered blocks once and batch-splice replacements in a single linear pass instead of O(Q^2) ngSpliceBlock rescans.
  const qBlocks=ngSplitNumbered(P.p3),kBlocks=ngSplitNumbered(P.p4);
  for(const k of kBlocks)keys.set(k.num,keys.has(k.num)?null:k);
  const sources=line=>[...(line.match(/\(\s*Sources?\s*:[^)]*\)/gi)||[]),...(line.replace(/\(\s*Sources?\s*:[^)]*\)/gi,'').match(/\bSources?\s*:[\s\S]*$/i)||[])].join(' ');
  // v17.15 (review M11): with a misnumbered key (the v17.11 Generator slip) each entry was permuted by the wrong
  // question, and NCLEX to Anki could no longer realign it. Only a batch whose questions and ANSWER entries both run
  // 1..n is shuffled.
  const inOrder=a=>a.length>0&&a.every((n,i)=>n===i+1),qNums=qBlocks.map(b=>b.num),kNums=kBlocks.map(b=>b.num);
  if(!inOrder(qNums)||!inOrder(kNums)||qNums.length!==kNums.length)return {...none,misnumbered:true};
  const qReplaces=new Map(),kReplaces=new Map(),shuffled=[],kept=[];
  for(const qb of qBlocks){
    const item=ngParseItem(qb),kb=keys.get(qb.num);
    if(!['MCQ','SATA'].includes(item.type)||!kb)continue;
    const key=ngParseKeyItem(kb),labels=item.options.map(o=>o.label),n=labels.length,answers=ngAnswerLabels(key.answer);
    if(n<2||labels.some((l,i)=>l!==letter(i))||!answers.length||new Set(answers).size!==answers.length||answers.some(a=>!labels.includes(a))||key.rationales.some(r=>!labels.includes(r.label)))continue;
    // Choices: each option line, its indented continuation lines, then blank separators that stay in place.
    // v21.10 (Phase 3): apply the same binomial-organism guard as ngParseItem so wrapped "C. difficile"/"E. coli" lines do not look like extra options.
    const qLines=qb.text.split('\n'),at=[],bioRe=typeof NG_BINOMIAL_SPECIES_RE!=='undefined'?NG_BINOMIAL_SPECIES_RE:/^(?:difficile|coli|aureus|albicans|pneumoniae|pylori|trachomatis|tetani|botulinum|perfringens|diphtheriae|jejuni|neoformans|pyogenes|agalactiae|epidermidis|saprophyticus|influenzae|meningitidis|gonorrhoeae|tuberculosis|leprae|pallidum|burgdorferi|rickettsii|pneumophila|aeruginosa|mirabilis|marcescens|fragilis|histolytica|lamblia|gondii|falciparum|vivax)\b/;
    for(let i=1;i<qLines.length;i++){
      const om=qLines[i].match(OPT);
      if(!om)continue;
      if(om[3]==='.'&&(bioRe.test(om[4].trim())||(/^[a-z]/.test(om[4].trim())&&om[2]!==letter(at.length))))continue;
      at.push(i);
    }
    let layout=at.length===n;const groups=[];
    if(layout)at.forEach((s,g)=>{
      const end=g+1<n?at[g+1]:qLines.length;let e=s+1;
      while(e<end&&/^[ \t]+\S/.test(qLines[e]))e++;
      const sep=qLines.slice(e,end);
      // Between choices only blank lines may follow; after the last one, nothing that would read as its continuation.
      if(g+1<n?sep.some(l=>l.trim()):sep.some(l=>/^[ \t]+\S/.test(l)))layout=false;
      groups.push({lines:qLines.slice(s,e),sep});
    });
    // Answer key: the ANSWER labels on the header line, then the Why lines up to Strategy/Tags.
    // v21.10 (Phase 2): eliminate adjacent whitespace quantifiers after ',' to prevent ReDoS on crafted ANSWER lines.
    const kLines=kb.text.split('\n'),am=kLines[0].match(/^(.*?ANSWER:[ \t]*)([A-Z](?:(?:[ \t]*(?:,(?:[ \t]*(?:and\b|&))?|;|\/|&|\band\b)[ \t]*|[ \t]+)[A-Z]\b)*)(?=$|[ \t.:—–(-])(.*)$/i);
    const first=kLines.findIndex(l=>WHY.test(l)),stop=kLines.findIndex((l,i)=>i>first&&/^[ \t]*(?:Strategy|Tags):/i.test(l)),last=stop<0?kLines.length:stop;
    if(!am||ngAnswerLabels(am[2]).join()!==answers.join()||first<0||kLines.slice(last).some(l=>WHY.test(l)))layout=false;
    const prose=[item.stem,...item.options.map(o=>o.text),...kLines.map((l,i)=>i?l.replace(WHY,'$5'):am?am[3]:'').filter(l=>!/^[ \t]*Tags:/i.test(l)).map(ngRationaleText)];
    if(!layout||prose.some(s=>itemRefersByLetter(s,labels))||kLines.some(l=>{REF.lastIndex=0;return REF.test(sources(l));})){kept.push(qb.num);continue;}
    const order=labels.map((_,i)=>i);
    for(let i=n-1;i>0;i--){const v=random();if(!Number.isFinite(v)||v<0||v>=1)throw Error('Invalid shuffle random value');const j=Math.floor(v*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    const map=new Map(order.map((from,to)=>[labels[from],letter(to)]));
    const remap=s=>s.replace(REF,(w,k,sp,l)=>map.has(l)?k+sp+map.get(l):w);
    const newQ=qLines.slice(0,at[0]).map(remap);
    order.forEach((from,to)=>{const [head,...cont]=groups[from].lines;newQ.push(head.replace(OPT,(s,ind,l,p,t)=>ind+letter(to)+p+remap(t)),...cont.map(remap),...groups[to].sep);});
    const whys=[];
    for(let i=first;i<last;i++){if(WHY.test(kLines[i]))whys.push({lines:[],sep:[]});const g=whys[whys.length-1];(g.sep.length||!kLines[i].trim()?g.sep:g.lines).push(kLines[i]);}
    // A non-blank line after a Why group's blank lines still belongs to that rationale; keep it with its text.
    for(const g of whys)if(g.sep.some(l=>l.trim())){g.lines.push(...g.sep);g.sep=[];}
    const moved=whys.map(g=>{const m=g.lines[0].match(WHY),to=map.get(m[2].toUpperCase());return {to,correct:m[4].toLowerCase()==='correct',lines:[m[1]+to+m[3]+remap(m[5]),...g.lines.slice(1).map(remap)]};})
      .sort((a,b)=>(b.correct-a.correct)||a.to.localeCompare(b.to));
    const keyed=answers.map(a=>map.get(a)).sort();let k=0;
    const head=am[1]+am[2].replace(/\b[A-Z]\b/gi,()=>keyed[k++])+remap(am[3]);
    const newK=[head,...kLines.slice(1,first).map(remap),...moved.flatMap((g,i)=>[...g.lines,...whys[i].sep]),...kLines.slice(last).map(l=>/^[ \t]*Tags:/i.test(l)?l:remap(l))];
    qReplaces.set(qb.num,newQ.join('\n'));kReplaces.set(qb.num,newK.join('\n'));
    shuffled.push(qb.num);
  }
  if(!shuffled.length)return {...none,kept};
  const spliceAll=(sectionText,blocks,replaces)=>{
    let out='',pos=0;
    for(const b of blocks){
      const idx=sectionText.indexOf(b.text,pos);
      if(idx<0)return null;
      out+=sectionText.slice(pos,idx)+(replaces.has(b.num)?replaces.get(b.num):b.text);
      pos=idx+b.text.length;
    }
    return out+sectionText.slice(pos);
  };
  const p3=spliceAll(P.p3,qBlocks,qReplaces),p4=spliceAll(P.p4,kBlocks,kReplaces);
  if(p3===null||p4===null)return {...none,kept:[...kept,...shuffled].sort((x,y)=>x-y)};
  // v17.15: if PART 3 and PART 4 cannot both be replaced, every item keeps its written order.
  const spliced=ngSpliceParts(text,P,p3,p4);
  if(spliced===null)return {...none,kept:[...kept,...shuffled].sort((x,y)=>x-y)};
  return {text:spliced,shuffled,kept};
}
// v21.10 (Phase 5 M6): require 'source' on repaired rationales to match ngRepairShapeIssues contract.
const NG_REPAIR_JSON_SCHEMA={type:'object',required:['stem','options','correctLabel','rationales'],properties:{stem:{type:'string'},options:{type:'array',items:{type:'object',required:['label','text'],properties:{label:{type:'string'},text:{type:'string'}}}},correctLabel:{type:'string'},rationales:{type:'array',items:{type:'object',required:['label','text','source'],properties:{label:{type:'string'},text:{type:'string'},source:{type:'string'}}}},repairNote:{type:'string'}}};
function ngBuildRepairPrompt({item,criterion,keyBlock}){
  return `═══ REPAIR ONE NCLEX ITEM ═══

An independent reviewer failed the item below on this criterion:

  FAILED: ${criterion}

Rewrite ONLY this item so it no longer meets that disqualifying condition.

RULES
- Keep the same question TYPE (single-best-answer MCQ) and the same number of options.
- Keep the same option labels (A, B, C, D) in the same order.
- The item must remain answerable from the same underlying content. Do not introduce a
  new topic, a new condition, or clinical facts the original item did not rest on.
- Every option still needs its own rationale.
- Do NOT fix a length or integration problem by making the key the shortest option or by
  padding the distractors. The target is options indistinguishable on surface features.
- Do NOT restate the answer in the stem.

═══ THE FAILING ITEM ═══
STEM: ${item.stem}
${(item.options||[]).map(o=>'  '+o.label+'. '+o.text).join('\n')}

Its current answer key entry, for reference:
${keyBlock||'(unavailable)'}

═══ RETURN EXACTLY THIS JSON, NOTHING ELSE ═══
{
  "stem": "string",
  "options": [ { "label": "A", "text": "string" } ],
  "correctLabel": "B",
  "rationales": [ { "label": "A", "text": "one sentence", "source": "C7" } ],
  "repairNote": "one sentence on what you changed, or why you could not"
}`;
}
function ngRenumber(text,n){return text.replace(/^(\s{0,4})(?:Q)?\d{1,3}[.)]\s+/,'$1'+n+'. ');} // v15.14: {1,2} -> {1,3}
// v17.7: the printed worksheet is Markdown, which continues the question list at any line inside a question or
// answer that starts with a number (ordering steps, numbered reasons). Each such line printed as the next
// question number and shifted every later number, so the PDF's questions and answer key stopped lining up.
// A block keeps its own number; the numbers on its later lines are escaped so they print as written.
function ngMdLiteralNumbers(block){const [first,...rest]=String(block||'').split('\n');return [first,...rest.map(l=>l.replace(/^([ \t]*\d{1,9})([.)])(?=[ \t]|$)/,'$1\\$2'))].join('\n');}
function ngStem(t){
  const f=t.replace(/^(\s{0,4})(?:Q)?\d{1,3}[.)]\s+/,'').split('\n')[0].trim(); // v15.14: {1,2} -> {1,3}
  return f.length>95?f.slice(0,95)+'…':f;
}
/* ── END NCLEX GENERATOR PURE HELPERS ── */


