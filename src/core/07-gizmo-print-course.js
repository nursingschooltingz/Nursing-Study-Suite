const GIZMO_PROMPT_STORAGE_KEY='latte_gizmo_import_prompt_v1';
const GIZMO_LEGACY_IMPORT_PROMPT_V1=`Convert each line of this tab-separated text (Front <TAB> Back) into exactly ONE 2-sided flashcard:\n\n1. STRICT 1-TO-1 MAPPING (NO SPLITTING OR INVENTING):\n   - 1 input line = 1 card. Never split a line into multiple cards, never merge lines, and never create inverse/reverse cards.\n2. FRONT OF CARD (TEXT BEFORE THE TAB ONLY):\n   - Convert ONLY words inside square brackets [like this] into green fill-in-the-blank highlights, then remove the [ ] characters.\n   - Keep ALL bracketed [blanks] from the same line on the SAME card front.\n   - NEVER highlight unbracketed words, medical abbreviations, or words inside parentheses (like (CRP) or (hint)). Parentheses are NOT blanks.\n3. BACK OF CARD (TEXT AFTER THE TAB ONLY — ZERO BLANKS ALLOWED):\n   - Copy the text after the tab character verbatim into the Back / Explanation field as plain text.\n   - NEVER put green fill-in-the-blank highlights on the Back of a card. The Back must contain ZERO blanks.\n   - If there is no text after the tab, leave the Back completely blank/empty. Never invent or move text to the Back.\n4. 100% VERBATIM:\n   - Never reword, summarize, swap Front and Back, or turn statements into questions or True/False items.\n\nExample:\nTopic: Marker (CRP) indicates [inflammation] in [autoimmune disorders].\tDoes not diagnose a specific immune dysfunction.\n-> Front: Topic: Marker (CRP) indicates {blank: inflammation} in {blank: autoimmune disorders}. (Keep "(CRP)" as plain text — NOT a blank!)\n-> Back: Does not diagnose a specific immune dysfunction. (Plain text only — ZERO green blanks on Back!)`;
// v21.3: keep the original 4-line Gizmo.ai import instructions verbatim so Gizmo's parser reliably converts [brackets]
// into green blanks instead of falling back to multiple choice; auto-reset any stored verbose v21.3 prompt back to the original.
const GIZMO_DEFAULT_IMPORT_PROMPT=`Create standard 2-sided flashcards from this tab-separated text:\n\n1. ONE CARD PER LINE: Do not duplicate cards. Keep all blanks for a sentence on the SAME card.\n2. FRONT OF CARD: Use the sentence before the tab. Highlight every phrase inside square brackets [like this] in green as a blank. Remove the bracket symbols from the final text. Do not highlight any unbracketed words.\n3. BACK OF CARD: Place the exact text after the tab into the Back/Explanation field. Do not omit or shorten this text.\n4. VERBATIM: Do not summarize, rephrase, or convert into questions or True/False cards. Keep the wording identical to the input.`;
const GIZMO_DEFAULT_PAGES_PER_CHUNK=5;
const GIZMO_DEFAULT_CARDS_PER_PAGE=18;
const GIZMO_DEFAULT_PAGE_CHARS=2500;
const GIZMO_DEFAULT_AI_BATCH=25;
const GIZMO_PREVIEW_LIMIT=40;
// v21.6: standard JSON Schema envelope for Gizmo AI chunk output (constrained decoding via responseJsonSchema).
const GIZMO_RESPONSE_JSON_SCHEMA={type:'object',required:['cards'],properties:{cards:{type:'array',items:{type:'object',required:['index','front','back'],properties:{index:{type:'integer'},front:{type:'string'},back:{type:'string'}}}}}};

const GIZMO_CONVERT_PROMPT=`You are a strict, verbatim Anki-to-Gizmo flashcard formatter.
Convert each supplied Anki card in INPUT_CARDS into clean, single-line Front and Back fields for Gizmo.ai tab-separated import.
Return valid JSON only, with shape: {"cards":[{"index":1,"front":"string","back":"string"}]}

STRICT RULES — ZERO HALLUCINATION:
1. 1-TO-1 ORDER & COUNT: Return exactly one output object per input card, preserving every input "index" in order. Never skip, merge, split, or duplicate cards.
2. STRICT VERBATIM WORDING: Keep all clinical wording, numbers, decimals, units, signs (+, -, <, >, ≤, ≥), drug names, parenthetical abbreviations like (CRP), and negations identical to the input. NEVER summarize, paraphrase, reword, swap Front and Back, or turn statements into questions or True/False items.
3. NEVER INVENT BACK TEXT & ZERO BRACKETS ON BACK:
   - If input "rawBack" is empty (""), output "back" MUST be "" (empty string). Never generate explanations, definitions, or answers for an empty back.
   - If input "rawBack" is non-empty, preserve its exact wording as clean single-line plain text.
   - Output "back" MUST NEVER contain square brackets [ or ] (convert any [ or ] in "rawBack" into parentheses ( or ) so Gizmo never places green fill-in-the-blank highlights on the Back of a card).
4. FRONT SQUARE BRACKETS = CLOZE BLANKS ONLY (NEVER PARENTHESES):
   - Gizmo highlights EVERY phrase inside [square brackets] on "front" in green as a fill-in-the-blank target.
   - Convert every Anki cloze deletion {{c1::answer}}, {{c2::answer}}, {{c3::answer}} on the card into [answer]. Keep ALL blanks from that card on the SAME "front" line regardless of c1/c2/c3 numbering.
   - Cloze hints: Convert {{c1::answer::hint}} into [answer] (hint) so only the answer is inside square brackets and the hint stays visible in parentheses.
   - Parenthetical text: Keep parenthetical abbreviations or qualifiers like (CRP) or (1 full min) inside parentheses (...) — NEVER convert parentheses into [square brackets].
   - Leading topic/condition labels: Convert a leading bracketed label like "[Heart Failure] Hallmark: ..." or "[Perfusion → Heart Failure] ..." or "[DKA — NEVER DO] ..." into "Heart Failure: Hallmark: ..." (label followed by colon + space, NO square brackets).
   - Non-cloze brackets: Convert any other pre-existing square brackets in "rawFront" that were NOT {{cN::...}} clozes into parentheses (...) so Gizmo never turns non-blank text into a blank. Strip any residual [P1], [P2], or [NONE] point-anchor tags.
5. SINGLE-LINE PLAIN TEXT:
   - Strip HTML tags (<b>, <i>, <u>, <div>, <span>, <p>) while keeping their inner text verbatim, convert <br> or embedded line breaks into "; ", and decode HTML entities (&gt; -> >, &lt; -> <, &amp; -> &, &quot; -> ", &#39; -> ', &nbsp; -> space).
   - Output "front" and "back" MUST NOT contain tab characters (\\t) or line breaks (\\r, \\n).`;

function loadGizmoImportPrompt(storage){
  try{
    const v=storage&&storage.getItem(GIZMO_PROMPT_STORAGE_KEY);
    if(typeof v==='string'&&v.trim()&&v!==GIZMO_LEGACY_IMPORT_PROMPT_V1)return v;
    return GIZMO_DEFAULT_IMPORT_PROMPT;
  }catch{return GIZMO_DEFAULT_IMPORT_PROMPT;}
}
function saveGizmoImportPrompt(storage,text){
  // v21.10 (Phase 4): trim persisted custom prompts consistently so UI savedPrompt and localStorage stay identical.
  const v=typeof text==='string'&&text.trim()?text.trim():GIZMO_DEFAULT_IMPORT_PROMPT;
  try{if(storage)storage.setItem(GIZMO_PROMPT_STORAGE_KEY,v);return true;}catch{return false;}
}

function gizmoDecodeFileBytes(buffer){
  const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer||0);
  const enc=bytes.length>=2&&bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes.length>=2&&bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  const slice=enc==='utf-8'?bytes:bytes.subarray(2);
  try{
    const text=new TextDecoder(enc,{fatal:true}).decode(slice);
    return text.charCodeAt(0)===0xfeff?text.slice(1):text;
  }catch{
    throw new Error('This file is not UTF-8 or BOM-marked UTF-16. Save a UTF-8 copy first.');
  }
}

// v19.2: quote-aware CSV/TSV splitter that opens quote mode only when a field begins with `"`,
// so both RFC-4180 multi-line quoted Anki exports and unquoted mid-sentence `"quotes"` parse cleanly.
function gizmoParseDelimitedRecords(body,delimiter){
  const s=String(body||'').replace(/\r\n?/g,'\n'),rows=[];
  let i=0,line=1;
  while(i<s.length){
    while(i<s.length&&s[i]==='\n'){line++;i++;}
    if(i>=s.length)break;
    const recordLine=line,fields=[];
    while(true){
      let ws=i;while(ws<s.length&&(s[ws]===' '||delimiter!=='\t'&&s[ws]==='\t'))ws++;
      if(ws<s.length&&s[ws]==='"'){
        i=ws+1;let buf='';
        while(i<s.length){
          if(s[i]==='"'){
            if(s[i+1]==='"'){buf+='"';i+=2;continue;}
            i++;
            while(i<s.length&&s[i]!==delimiter&&s[i]!=='\n'){
              if(s[i]!==' '&&(delimiter==='\t'||s[i]!=='\t'))buf+=s[i];
              i++;
            }
            break;
          }
          if(s[i]==='\n')line++;
          buf+=s[i++];
        }
        fields.push(buf.trim());
      }else{
        let buf='';
        while(i<s.length&&s[i]!==delimiter&&s[i]!=='\n')buf+=s[i++];
        fields.push(buf.trim());
      }
      if(i>=s.length)break;
      if(s[i]===delimiter){i++;if(i>=s.length||s[i]==='\n')fields.push('');if(i>=s.length||s[i]==='\n'){if(i<s.length&&s[i]==='\n'){line++;i++;}break;}continue;}
      if(s[i]==='\n'){line++;i++;break;}
    }
    if(fields.some(Boolean))rows.push({lineNumber:recordLine,fields});
  }
  return rows;
}

const GIZMO_ANKI_META_RE=/^#(separator|html|tags|columns|tags column|notetype|deck|notetype column|deck column|guid column)\s*:\s*(.*)$/i;
const GIZMO_TAG_TOKEN_RE=/^(?:[A-Za-z0-9_.-]+::\S+|[A-Za-z0-9_.:-]+)$/;

function gizmoLooksLikeTagField(field){
  const t=String(field||'').trim();
  if(!t)return true;
  const parts=t.split(/\s+/).filter(Boolean);
  if(!parts.length)return true;
  if(parts.every(p=>p.includes('::')&&!/[<>]/.test(p)))return true;
  return parts.length<=12&&parts.every(p=>GIZMO_TAG_TOKEN_RE.test(p))&&parts.some(p=>p.includes('::')||/^(?:NeedsReview|AI_Answer|AI_Rationale|Tier\d)$/i.test(p));
}

function gizmoParseAnkiInput(rawText,sourceName=''){
  const clean=String(rawText||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const rawLines=clean.split('\n');
  let explicitSep='',bodyStartIdx=0;
  const metaCols=new Set();
  let tagsCol=0;
  for(let i=0;i<rawLines.length;i++){
    const trimmed=rawLines[i].trim();
    if(!trimmed){bodyStartIdx=i+1;continue;}
    const m=trimmed.match(GIZMO_ANKI_META_RE);
    if(!m)break;
    bodyStartIdx=i+1;
    const key=m[1].toLowerCase(),val=m[2].trim();
    if(key==='separator'){
      if(/^(?:pipe|\|)$/i.test(val))explicitSep='|';
      else if(/^(?:tab|\\t)$/i.test(val))explicitSep='\t';
      else if(/^(?:comma|,)$/i.test(val))explicitSep=',';
    }else if(key.endsWith(' column')){
      const colNum=parseInt(val,10);
      if(Number.isInteger(colNum)&&colNum>=1){
        metaCols.add(colNum);
        if(key==='tags column')tagsCol=colNum;
      }
    }
  }
  const bodyLines=[];
  for(let i=bodyStartIdx;i<rawLines.length;i++){
    if(GIZMO_ANKI_META_RE.test(rawLines[i].trim()))bodyLines.push('');
    else bodyLines.push(rawLines[i]);
  }
  const bodyPrefixBlank='\n'.repeat(bodyStartIdx)+bodyLines.join('\n');
  if(!bodyLines.some(l=>l.trim()))return {cards:[],warnings:[],delimiter:explicitSep||'|'};

  let delimiter=explicitSep;
  if(!delimiter){
    const pipeRows=gizmoParseDelimitedRecords(bodyPrefixBlank,'|');
    const tabRows=gizmoParseDelimitedRecords(bodyPrefixBlank,'\t');
    const commaRows=gizmoParseDelimitedRecords(bodyPrefixBlank,',');
    const score=(rows)=>{
      if(!rows.length)return -1;
      const multi=rows.filter(r=>r.fields.length>=2).length;
      const threeTag=rows.filter(r=>r.fields.length===3&&gizmoLooksLikeTagField(r.fields[2])).length;
      const twoExact=rows.filter(r=>r.fields.length===2).length;
      return multi*10+threeTag*4+twoExact*3-rows.filter(r=>r.fields.length>4).length*5;
    };
    const ps=score(pipeRows),ts=score(tabRows),cs=score(commaRows);
    const isCsvHint=/\.csv$/i.test(String(sourceName||''));
    // v24.0: support headerless .csv decks when neither pipe nor tab yields multi-column records (or when .csv scores strictly best).
    if(ps<=0&&ts<=0&&cs>0)delimiter=',';
    else if(isCsvHint&&cs>=ps&&cs>=ts&&cs>0)delimiter=',';
    else delimiter=ts>ps?'\t':'|';
  }

  const parsedRows=gizmoParseDelimitedRecords(bodyPrefixBlank,delimiter);
  const cards=[],warnings=[],prefix=sourceName?sourceName+' ':'';
  for(const row of parsedRows){
    const f=row.fields;
    let rawFront='',rawBack='',tags='';
    if(metaCols.size>0){
      const contentCols=[];
      for(let c=0;c<f.length;c++){
        if(c+1===tagsCol)tags=f[c]||'';
        if(!metaCols.has(c+1))contentCols.push(f[c]||'');
      }
      rawFront=contentCols[0]||'';
      rawBack=contentCols[1]||'';
      if(contentCols.length>2&&contentCols.slice(2).some(Boolean)){
        warnings.push(prefix+'Line '+row.lineNumber+': extra unmapped column(s) merged into Back so nothing is dropped.');
        rawBack=[rawBack,...contentCols.slice(2).filter(Boolean)].filter(Boolean).join(' — ');
      }
    }else if(f.length===1){
      rawFront=f[0]||'';
    }else if(f.length===2){
      rawFront=f[0]||'';rawBack=f[1]||'';
    }else{
      rawFront=f[0]||'';rawBack=f[1]||'';
      if(f.length===3&&gizmoLooksLikeTagField(f[2])){
        tags=f[2]||'';
      }else if(f.length>=4&&gizmoLooksLikeTagField(f[2])&&/^[0-9a-f]{10,40}$/i.test(f[3]||'')){
        tags=f[2]||'';
      }else{
        const tail=f.slice(2);
        const lastLooksTag=gizmoLooksLikeTagField(tail[tail.length-1]);
        const extraBody=lastLooksTag?tail.slice(0,-1):tail;
        if(lastLooksTag)tags=tail[tail.length-1]||'';
        if(extraBody.some(Boolean)){
          warnings.push(prefix+'Line '+row.lineNumber+': extra separator column(s) joined into Back.');
          rawBack=[rawBack,...extraBody.filter(Boolean)].filter(Boolean).join(' | ');
        }
      }
    }
    if(!rawFront.trim()){
      warnings.push(prefix+'Line '+row.lineNumber+': skipped row with empty Front field.');
      continue;
    }
    cards.push({index:cards.length+1,lineNumber:row.lineNumber,rawFront,rawBack,tags});
  }
  return {cards,warnings,delimiter:delimiter==='\t'?'tabs':delimiter===','?'commas':'pipes'};
}

function gizmoCardsFromLiveAnki(liveDeck,{tier='all',includeSources=false}={}){
  if(!liveDeck||!Array.isArray(liveDeck.cards))return {cards:[],warnings:[],stale:false};
  const current=liveDeck.current!==false;
  const kept=ankiSelection(liveDeck.cards,true,tier).kept;
  const cards=kept.map((c,i)=>{
    let rawBack=String(c.extra||'');
    if(includeSources&&current&&liveDeck.batch){
      const src='Source: '+(ankiSourcePointers(c,liveDeck.batch,current).join('; ')||'unavailable');
      rawBack+=(rawBack?' — ':'')+src;
    }
    return {index:i+1,lineNumber:i+1,noteId:c.id,rawFront:String(c.text||''),rawBack,tags:String(c.tags||'')};
  });
  const warnings=!current&&cards.length?['The Anki tab deck was built from an earlier Knowledge Base; source pointers are unavailable until regenerated.']:[];
  return {cards,warnings,stale:!current};
}

// v19.2: strip real HTML markup BEFORE decoding &lt;/&gt; entities so clinical comparators like
// `&lt; 3.5 mEq/L and K+ &gt; 5.0` are never mistaken for an HTML `<tag>` and deleted.
function gizmoCleanPlainText(raw){
  let s=String(raw??'');
  if(!s)return '';
  s=s.replace(/<\s*br\s*\/?\s*>/gi,'\uE002')
     .replace(/<\/\s*(?:div|p|li|tr|h[1-6]|blockquote)\s*>/gi,'\uE002')
     .replace(/<\/?[a-zA-Z!][^>]*>/g,' ');
  s=s.replace(/&nbsp;/gi,' ')
     .replace(/&#(\d+);/g,(_,n)=>{const cp=parseInt(n,10);return Number.isFinite(cp)&&cp>0&&cp<=0x10ffff?String.fromCodePoint(cp):_;})
     .replace(/&#x([0-9a-f]+);/gi,(_,h)=>{const cp=parseInt(h,16);return Number.isFinite(cp)&&cp>0&&cp<=0x10ffff?String.fromCodePoint(cp):_;})
     .replace(/&quot;/gi,'"')
     .replace(/&(apos|#39);/gi,"'")
     .replace(/&lt;/gi,'<')
     .replace(/&gt;/gi,'>')
     .replace(/&amp;/gi,'&');
  s=kbStripPointTags(s);
  s=s.replace(/[\r\n]+/g,'\uE002')
     .replace(/\t+/g,' ')
     .replace(/^\s*\uE002+\s*|\s*\uE002+\s*$/g,'')
     .replace(/([.!?:;])\s*\uE002[\s\uE002]*/g,'$1 ')
     .replace(/(?:\s*\uE002\s*)+/g,'; ')
     .replace(/\s+/g,' ')
     .trim();
  return s;
}

function gizmoDeterministicCard(srcCard){
  const rawFront=String(srcCard&&srcCard.rawFront||'');
  const rawBack=String(srcCard&&srcCard.rawBack||'');
  const clozes=[];
  const tokenized=rawFront.replace(/\{\{c[1-9]\d*::([\s\S]*?)\}\}/g,(_,inner)=>{
    const at=inner.indexOf('::');
    const rawAns=at>=0?inner.slice(0,at):inner;
    const rawHint=at>=0?inner.slice(at+2):'';
    const ans=gizmoCleanPlainText(rawAns).replace(/\[/g,'(').replace(/\]/g,')').trim();
    const hint=gizmoCleanPlainText(rawHint).replace(/\[/g,'(').replace(/\]/g,')').trim();
    const idx=clozes.length;
    clozes.push({ans,hint});
    return '\uE000'+idx+'\uE001';
  });
  let front=gizmoCleanPlainText(tokenized);
  front=front.replace(/^\[([^\[\]\uE000\uE001]+)\]\s*/,(_,label)=>{
    const cleanLabel=label.trim().replace(/:+\s*$/,'');
    return cleanLabel?cleanLabel+': ':'';
  });
  front=front.replace(/\[/g,'(').replace(/\]/g,')').replace(/\{\{|\}\}/g,'');
  const blanks=[];
  front=front.replace(/\uE000(\d+)\uE001/g,(_,k)=>{
    const item=clozes[Number(k)]||{ans:'',hint:''};
    if(!item.ans)return item.hint?'('+item.hint+')':'';
    blanks.push(item.ans);
    return '['+item.ans+']'+(item.hint?' ('+item.hint+')':'');
  });
  front=front.replace(/\s+/g,' ').trim();
  // v21.3: strip any square brackets on Back to parentheses so Gizmo never places green fill-in-the-blank highlights on Back/Explanation.
  const back=gizmoCleanPlainText(rawBack).replace(/\[/g,'(').replace(/\]/g,')').replace(/\{\{|\}\}/g,'').replace(/\s+/g,' ').trim();
  return {front,back,blankCount:blanks.length,blanks};
}

function gizmoExtractBrackets(text){
  const s=String(text||''),spans=[];
  let depth=0,start=-1;
  for(let i=0;i<s.length;i++){
    if(s[i]==='['){
      if(depth>0)return {valid:false,spans:[]};
      depth=1;start=i+1;
    }else if(s[i]===']'){
      if(depth!==1)return {valid:false,spans:[]};
      const inner=s.slice(start,i).trim();
      if(!inner)return {valid:false,spans:[]};
      spans.push(inner);depth=0;start=-1;
    }
  }
  return {valid:depth===0,spans};
}

function gizmoNormCompare(s){
  return String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
}
function gizmoNumericSignature(s){
  const matches=String(s||'').match(/\d+(?:\.\d+)?/g)||[];
  return matches.slice().sort().join('|');
}
// v21.3: verify unbracketed prose word sequence and parenthetical tokens so AI cannot reword, drop negations, or turn `(CRP)` into `[CRP]`.
function gizmoProseSignature(s){
  return String(s||'').replace(/\[|\]/g,' ').toLowerCase().replace(/\s+/g,' ').trim();
}
function gizmoParenSignature(s){
  return (Array.from(String(s||'').matchAll(/\(([^()]+)\)/g),m=>m[1].toLowerCase().replace(/\s+/g,' ').trim())).join('|');
}

function gizmoReconcileChunk(inputChunk,aiResponse){
  const byIndex=new Map();
  if(aiResponse&&Array.isArray(aiResponse.cards)){
    for(const item of aiResponse.cards){
      const idx=Number(item&&item.index);
      if(Number.isInteger(idx)&&!byIndex.has(idx))byIndex.set(idx,item);
    }
  }
  const out=[],warnings=[];let repairedCount=0;
  for(const src of inputChunk||[]){
    const det=gizmoDeterministicCard(src);
    if(det.blankCount===0){
      warnings.push('Card #'+src.index+': Front has 0 [square bracket] blanks — Gizmo may invent blanks on unbracketed cards unless a [blank] is added.');
    }
    const ai=byIndex.get(src.index);
    if(!ai||typeof ai.front!=='string'||!ai.front.trim()){
      out.push({index:src.index,lineNumber:src.lineNumber,front:det.front,back:det.back,blankCount:det.blankCount});
      warnings.push('Card #'+src.index+': AI omitted or emptied this card; preserved exact deterministic conversion.');
      repairedCount++;
      continue;
    }
    let aiFront=kbStripPointTags(ai.front).replace(/[\t\r\n]+/g,' ').replace(/\s+/g,' ').trim();
    let aiBack=typeof ai.back==='string'?kbStripPointTags(ai.back).replace(/[\t\r\n]+/g,' ').replace(/\s+/g,' ').trim():'';
    if(!det.back&&aiBack){
      aiBack='';
      warnings.push('Card #'+src.index+': discarded non-source Back text because source Extra was empty.');
      repairedCount++;
    }
    if(/[\[\]]/.test(aiBack)){
      aiBack=aiBack.replace(/\[/g,'(').replace(/\]/g,')').replace(/\s+/g,' ').trim();
      warnings.push('Card #'+src.index+': stripped square brackets from Back so Gizmo never highlights blanks on the Back.');
      repairedCount++;
    }
    const bracketCheck=gizmoExtractBrackets(aiFront);
    const hasRawCloze=/\{\{|\}\}/.test(aiFront)||/\{\{|\}\}/.test(aiBack);
    const blanksMatch=bracketCheck.valid&&bracketCheck.spans.length===det.blanks.length&&
      bracketCheck.spans.every((sp,i)=>gizmoNormCompare(sp)===gizmoNormCompare(det.blanks[i]));
    const parensMatch=gizmoParenSignature(aiFront)===gizmoParenSignature(det.front);
    const proseMatch=gizmoProseSignature(aiFront)===gizmoProseSignature(det.front)&&
      gizmoProseSignature(aiBack)===gizmoProseSignature(det.back);
    const numsMatch=gizmoNumericSignature(aiFront+' '+aiBack)===gizmoNumericSignature(det.front+' '+det.back);
    const nonEmptyBackLost=!!det.back&&!aiBack;
    if(!blanksMatch||!parensMatch||!proseMatch||hasRawCloze||!numsMatch||nonEmptyBackLost){
      out.push({index:src.index,lineNumber:src.lineNumber,front:det.front,back:det.back,blankCount:det.blankCount});
      const reason=!numsMatch?'numeric mismatch':nonEmptyBackLost?'missing source Back text':!blanksMatch?'bracketed blank mismatch':!parensMatch?'parenthetical token mismatch':'verbatim wording drift';
      warnings.push('Card #'+src.index+': repaired '+reason+' so wording, numbers, and [blanks] match the source verbatim.');
      repairedCount++;
      continue;
    }
    out.push({index:src.index,lineNumber:src.lineNumber,front:aiFront,back:aiBack,blankCount:bracketCheck.spans.length});
  }
  return {cards:out,warnings,repairedCount};
}

function gizmoFormatTsv(cards){
  return (cards||[]).map(c=>String(c.front||'').replace(/[\t\r\n]+/g,' ').trim()+'\t'+String(c.back||'').replace(/[\t\r\n]+/g,' ').trim()).join('\n');
}

function gizmoPaginateCards(cards,{cardsPerPage=GIZMO_DEFAULT_CARDS_PER_PAGE,charsPerPage=GIZMO_DEFAULT_PAGE_CHARS}={}){
  const maxCards=Math.max(1,Math.floor(Number(cardsPerPage)||GIZMO_DEFAULT_CARDS_PER_PAGE));
  const maxChars=Math.max(200,Math.floor(Number(charsPerPage)||GIZMO_DEFAULT_PAGE_CHARS));
  const list=Array.isArray(cards)?cards:[],pages=[];
  let curCards=[],curLines=[],curChars=0,startCard=1;
  const flush=()=>{
    if(!curCards.length)return;
    pages.push({
      pageNumber:pages.length+1,
      startCard,
      endCard:startCard+curCards.length-1,
      cardCount:curCards.length,
      charCount:curChars,
      cards:curCards,
      text:curLines.join('\n')
    });
    startCard+=curCards.length;curCards=[];curLines=[];curChars=0;
  };
  for(let i=0;i<list.length;i++){
    const c=list[i];
    const line=String(c.front||'').replace(/[\t\r\n]+/g,' ').trim()+'\t'+String(c.back||'').replace(/[\t\r\n]+/g,' ').trim();
    const nextChars=curLines.length?curChars+1+line.length:line.length;
    if(curCards.length>0&&(curCards.length>=maxCards||nextChars>maxChars))flush();
    curCards.push(c);
    curLines.push(line);
    curChars=curLines.length===1?line.length:curChars+1+line.length;
  }
  flush();
  return pages;
}

function gizmoBuildPageChunks(pages,pagesPerChunk=GIZMO_DEFAULT_PAGES_PER_CHUNK){
  const step=Math.max(1,Math.floor(Number(pagesPerChunk)||GIZMO_DEFAULT_PAGES_PER_CHUNK));
  const list=Array.isArray(pages)?pages:[],chunks=[];
  for(let i=0;i<list.length;i+=step){
    const slice=list.slice(i,i+step);
    const cards=slice.flatMap(p=>p.cards);
    const text=slice.map(p=>p.text).join('\n');
    chunks.push({
      chunkIndex:chunks.length,
      chunkNumber:chunks.length+1,
      startPage:slice[0].pageNumber,
      endPage:slice[slice.length-1].pageNumber,
      pageCount:slice.length,
      startCard:slice[0].startCard,
      endCard:slice[slice.length-1].endCard,
      cardCount:cards.length,
      charCount:text.length,
      cards,
      text
    });
  }
  return chunks;
}

function gizmoSlicePageRange(pages,startPage,endPage){
  const list=Array.isArray(pages)?pages:[];
  if(!list.length)return {valid:false,startPage:1,endPage:1,pageCount:0,cardCount:0,startCard:0,endCard:0,cards:[],text:''};
  const s=Math.floor(Number(startPage)||1),e=Math.floor(Number(endPage)||1);
  if(s>e||s<1||e<1)return {valid:false,startPage:s,endPage:e,pageCount:0,cardCount:0,startCard:0,endCard:0,cards:[],text:''};
  const clampedStart=Math.max(1,Math.min(list.length,s));
  const clampedEnd=Math.max(clampedStart,Math.min(list.length,e));
  const slice=list.slice(clampedStart-1,clampedEnd);
  const cards=slice.flatMap(p=>p.cards);
  const text=slice.map(p=>p.text).join('\n');
  return {
    valid:true,
    startPage:clampedStart,
    endPage:clampedEnd,
    pageCount:slice.length,
    cardCount:cards.length,
    startCard:slice[0].startCard,
    endCard:slice[slice.length-1].endCard,
    cards,
    text
  };
}

function gizmoRenderHighlightedFront(front){
  const parts=[],s=String(front||'');
  let last=0;
  for(const m of s.matchAll(/\[([^\[\]]+)\]/g)){
    if(m.index>last)parts.push({blank:false,text:s.slice(last,m.index)});
    parts.push({blank:true,text:m[1]});
    last=m.index+m[0].length;
  }
  if(last<s.length)parts.push({blank:false,text:s.slice(last)});
  return parts;
}
/* ── END GIZMO PURE HELPERS ── */

// v21.6: lifted pure card-transcription and TOC-slice handlers out of KnowledgeBaseBuilder to keep JSX compilation under 500 KB.
function kbTranscribeCardsWithEnv({files,cfg,txAbortRef,setTxBusy,setTxErr,setTxReviewed,addLog,txRuns,setTranscripts,currentFiles}){
  const transcribeCards=async()=>{
    const imgs=files.filter(cardIsImage);
    if(!cfg.apiKey||!imgs.length||txAbortRef.current)return;
    setTxBusy(true);setTxErr('');setTxReviewed(false);
    const controller=new AbortController();txAbortRef.current=controller;
    const txLog=(...args)=>{if(txAbortRef.current===controller&&!controller.signal.aborted)addLog(...args);};
    const {model,level}=cfg.forTool('cardTranscribe');
    const out={};
    try{
      for(const f of imgs){
        if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
        txLog('Transcribing '+f.name+(txRuns>1?' ('+txRuns+' runs)':'')+'…','');
        const runs=[];let err='',halt=null;
        for(let r=0;r<txRuns;r++){
          try{runs.push(await cardTranscribe(cfg.apiKey,model,level,f,{signal:controller.signal,retries:1,
            onPayload:p=>{if(p.resized&&r===0)txLog('  ⓘ '+f.name+' resized '+p.resized.from+' → '+p.resized.to+' to stay under the request ceiling','');}}));}
          catch(e){
            // v16.9: cancelling partway through a requested comparison skipped the publish below,
            // so an earlier transcript stayed current with comparisonIncomplete false and remained
            // buildable. A partial attempt is published as incomplete, like a failed one.
            if(e.name==='AbortError'){
              if(runs.length&&txAbortRef.current===controller){
                const id=cardFileId(f);
                setTranscripts(previous=>cardPublishTranscript(previous,id,{...previous[id],file:f.name,transcript:runs[0],runs:[...runs],agreement:null,requestedRuns:txRuns,comparisonIncomplete:true,error:'',retainedTranscript:previous[id]?.retainedTranscript||previous[id]||null},currentFiles.current));
              }
              throw e;
            }
            err=e.message||String(e);
            // v17.15 (review M3): a 429 after retries, a provider wait over a minute or a refused key kept sending one doomed
            // request per remaining card and run, and republished each earlier-good card as blocked. The v17.4 halting rule
            // now applies here too: this card's result is published and the remaining cards are not sent.
            if(geminiHaltsBatch(e)){halt=e;break;}
          }
        }
        if(!runs.length){
          // v16.7: failed retries left an older clean transcript buildable and hid the failed comparison.
          const id=cardFileId(f);out[id]={file:f.name,error:err||'transcription failed',runs:[],requestedRuns:txRuns,comparisonIncomplete:true};
          if(txAbortRef.current===controller&&!controller.signal.aborted){
            setTranscripts(previous=>cardPublishTranscript(previous,id,{...previous[id],...out[id],retainedTranscript:previous[id]?.retainedTranscript||previous[id]||null},currentFiles.current));
            setTxErr(f.name+': '+out[id].error+'. This card is blocked until transcription succeeds; any earlier transcript is retained for inspection.');
          }
          txLog('✕ '+f.name+': '+err,'err');
          if(halt)throw new Error('Transcription stopped at '+f.name+': '+err+' The remaining cards were not sent and keep their current transcripts.');
          continue;
        }
        if(txAbortRef.current!==controller||controller.signal.aborted)throw new DOMException('Aborted','AbortError');
        const agreement=runs.length>1?cardCompareRuns(runs):null;
        out[cardFileId(f)]={file:f.name,transcript:runs[0],runs,agreement,comparisonIncomplete:runs.length<txRuns,error:err||''};
        const t=runs[0];
        txLog('✓ '+f.name+' — '+cardKey(t)+' ('+(t.face||'?')+'), '+(t.sections||[]).length+' section(s), '+((t.numerics||[]).length)+' number(s), legibility '+(t.overallLegibility||'?'),
          t.overallLegibility==='clean'?'ok':'warn');
        if(agreement&&agreement.numericsUnstable.length)txLog('  ⚠ '+agreement.numericsUnstable.length+' number(s) changed between identical runs — do not trust them','err');
        if(txAbortRef.current===controller&&!controller.signal.aborted)setTranscripts(previous=>cardPublishTranscript(previous,cardFileId(f),out[cardFileId(f)],currentFiles.current));
        if(halt)throw new Error('Transcription stopped after '+f.name+' (its comparison is incomplete): '+err+' The remaining cards were not sent and keep their current transcripts.');
      }
    }catch(e){if(txAbortRef.current===controller)setTxErr(e.name==='AbortError'?'Transcription cancelled. Completed cards were kept.':e.message||String(e));}
    finally{if(txAbortRef.current===controller){txAbortRef.current=null;setTxBusy(false);}}
  };
  return transcribeCards();
}

function kbCreateTocHandlers({tocAbortRef,setTocOpen,setTocFile,setTocBusy,setTocErr,setTocShowPanel,setTocNotice,kbConcepts,kbPoints,kbOutcomes,tocQuery,setTocQuery,setTocReport,setTocSelectedIds,setTocExpandedIds,setTocFilterMatched,tocReport,noteTocStatus,tocFile,tocSelection,setFiles,setSourcePageRanges,setSourceRoles}){
  const inspectPdfForSlice=async(file,queryOverride)=>{
    if(!file)return;
    tocAbortRef.current?.abort();
    const ctl=new AbortController();tocAbortRef.current=ctl;
    setTocOpen(true);setTocFile(file);setTocBusy(true);setTocErr('');setTocShowPanel(true);setTocNotice('');
    const fallbackFocus=[kbConcepts,kbPoints,kbOutcomes].map(s=>String(s||'').trim()).filter(Boolean).join('\n');
    const effectiveQuery=typeof queryOverride==='string'?queryOverride:(tocQuery.trim()||fallbackFocus);
    if(!tocQuery.trim()&&effectiveQuery)setTocQuery(effectiveQuery);
    try{
      const rep=await kbInspectPdfToc(file,{signal:ctl.signal});
      if(tocAbortRef.current!==ctl||ctl.signal.aborted)return;
      setTocReport(rep);
      const matches=effectiveQuery?kbMatchTocNodes(rep.flat,effectiveQuery):{matchedIds:new Set(),recommendedIds:new Set()};
      setTocSelectedIds([...matches.recommendedIds]);
      const exp=new Set(rep.roots.length<=12?rep.roots:[]);
      for(const n of rep.flat){if(matches.matchedIds.has(n.id))for(const aid of n.ancestorIds)exp.add(aid);}
      setTocExpandedIds([...exp]);
      setTocFilterMatched(false);
    }catch(e){
      if(tocAbortRef.current!==ctl||e?.name==='AbortError')return;
      setTocReport(null);setTocSelectedIds([]);setTocExpandedIds([]);
      setTocErr(e.message||String(e));
    }finally{
      if(tocAbortRef.current===ctl){tocAbortRef.current=null;setTocBusy(false);}
    }
  };
  const autoSelectTocMatches=(overrideQuery)=>{
    if(!tocReport)return;
    const q=typeof overrideQuery==='string'?overrideQuery:tocQuery;
    const m=kbMatchTocNodes(tocReport.flat,q);
    const ids=[...m.recommendedIds];
    setTocSelectedIds(ids);
    if(m.matchedIds.size){
      setTocExpandedIds(prev=>{
        const next=new Set(prev);
        for(const n of tocReport.flat){if(m.matchedIds.has(n.id))for(const aid of n.ancestorIds)next.add(aid);}
        return[...next];
      });
    }
    noteTocStatus(ids.length?'✓ Selected '+ids.length+' matching section(s)':'No matching TOC headings found');
  };
  const addTocFeatureNodes=kinds=>{
    if(!tocReport)return;
    const want=new Set(Array.isArray(kinds)?kinds:[kinds]);
    const hits=tocReport.flat.filter(n=>n.feature&&want.has(n.feature)).map(n=>n.id);
    if(!hits.length){noteTocStatus('No headings of that type in this TOC');return;}
    setTocSelectedIds(prev=>[...new Set([...prev,...hits])]);
    setTocExpandedIds(prev=>{
      const next=new Set(prev);
      for(const n of tocReport.flat){if(n.feature&&want.has(n.feature))for(const aid of n.ancestorIds)next.add(aid);}
      return[...next];
    });
    noteTocStatus('✓ Added '+hits.length+' section(s)');
  };
  const applyTocSliceToStep1=({applyRole=true,customRange}={})=>{
    if(!tocFile)return;
    const rangeStr=typeof customRange==='string'?customRange.trim():tocSelection.formatted;
    const parsed=kbParsePageRanges(rangeStr,tocReport?.numPages||Infinity);
    if(!parsed.ranges.length||parsed.invalid.length){
      setTocErr('Select at least one section in the TOC tree or enter a valid PDF page range (e.g. 512-520, 531-536) before sending to Step 01.');
      return;
    }
    setTocErr('');
    const fid=cardFileId(tocFile);
    setFiles(prev=>prev.some(x=>cardFileId(x)===fid)?prev:[...prev,tocFile]);
    setSourcePageRanges(prev=>({...prev,[fid]:parsed.formatted}));
    if(applyRole&&tocReport?.suggestedRole?.roles?.length){
      setSourceRoles(prev=>({...prev,[fid]:tocReport.suggestedRole.roles}));
    }
    noteTocStatus('✓ Sent pp. '+parsed.formatted+' ('+parsed.pageCount+' pp.'+(applyRole&&tocReport?.suggestedRole?.badge?' · '+tocReport.suggestedRole.badge:'')+') to Step 01');
  };
  return {inspectPdfForSlice,autoSelectTocMatches,addTocFeatureNodes,applyTocSliceToStep1};
}

// v21.6: lifted pure Priority 2-stage runner out of PriorityAnalyzer to keep JSX compilation under 500 KB.
function paRunAnalysisWithEnv({cfg,analysisSlot,setResultSource,setHarvestState,setMeta,K,setError,setStep,paIncludeBridge,kbTiers,kbConditionFilter,chunkSize,overlapSize,analysisSource,setAnalysisBusy,setProgress,setPhase,setOutput,setParsedTiers,setChunks,setIsStreaming,setAbortController,context}){
  async function runAnalysis(){
    if(!cfg.apiKey||analysisSlot.current.active)return;
    // v16.9: the early returns left the previous run's source, harvest and truncation notices
    // beside the new error, describing coverage the new attempt never had.
    const clearNotices=()=>{setResultSource(null);setHarvestState(null);setMeta(null);};
    if(!(K.knowledgeBase.conditions||[]).length){clearNotices();setError('Build the P-LATE Knowledge Base first.');setStep('error');return;}
    const source=artifactSourceSnapshot(K.knowledgeBase);
    // v21.0: guard paIncludeBridge so extracted runAnalysis() test closures without outer state still run.
    const _paBridge=typeof paIncludeBridge==='boolean'&&paIncludeBridge;
    const analysisText=kbForPriority(kbFactView(source.kb),{tiers:kbTiers,conditionQuery:kbConditionFilter,includeBridge:_paBridge}); // v18.4: entry facts are harvested too
    if(!analysisText.trim()){clearNotices();setError('The current Knowledge Base filters contain no facts. Include another tier or clear the condition filter.');setStep('error');return;}
    const textChunks=paChunkText(analysisText,chunkSize,overlapSize);const total=textChunks.length;const chunkJoins=paChunkJoins(textChunks);
    const chunkItems=[...textChunks.map((_,i)=>({id:`ext-${i}`,name:`Chunk ${i+1}/${total}`,phase:'extraction',status:'pending'})),{id:'synthesis',name:'Final Synthesis',phase:'synthesis',status:'pending'}];
    const run=analysisSlot.current.start(),controller=run.ctl;analysisSource.current=source.sourceKB;setAnalysisBusy(true);setResultSource(source);
    const sourceCurrent=()=>!K.isCurrentSource||K.isCurrentSource(source.sourceKB);
    const current=()=>analysisSlot.current.current(run)&&sourceCurrent();
    const guard=fn=>(...args)=>{if(analysisSlot.current.owns(run)&&sourceCurrent())fn(...args);};
    const [owned_setStep,owned_setProgress,owned_setPhase,owned_setOutput,owned_setParsedTiers,owned_setError,owned_setMeta,owned_setChunks,owned_setIsStreaming]=[setStep,setProgress,setPhase,setOutput,setParsedTiers,setError,setMeta,setChunks,setIsStreaming].map(guard);
    owned_setStep('processing');owned_setProgress(0);owned_setPhase(`${total} chunks`);owned_setOutput('');owned_setParsedTiers(null);owned_setError('');owned_setMeta(null);owned_setChunks(chunkItems);
    setAbortController(controller);
    let completed=0,synthParts=0;const extractions=[],extractionChunks=[],texts=[];let gotOutput=false;
    const harvest={total,successful:0,failed:[],truncated:[]};
    const publishHarvest=guard(()=>setHarvestState({...harvest,failed:[...harvest.failed],truncated:[...harvest.truncated]}));publishHarvest();
    try{
      for(let i=0;i<total;i++){
        if(!current())throw new DOMException('Aborted','AbortError');
        // v19.0: Stage-1 harvest scales 0→50% so Stage-2 synthesis (50→100%) never jumps progress backwards.
        owned_setChunks(p=>p.map(c=>c.id===`ext-${i}`?{...c,status:'running'}:c));owned_setPhase(`Extracting chunk ${i+1}/${total}...`);owned_setProgress(Math.floor(completed/total*50));
        let prevSummary='';if(extractions.length>0){const last=extractions[extractions.length-1];prevSummary=last.length>2000?last.slice(0,2000)+'\n[...truncated]':last;}
        try{
          const prompt=paBuildExtractPrompt(textChunks[i],i,total,prevSummary);
          const _hSplit=typeof paSplitPrompt==='function'?paSplitPrompt(prompt):{systemInstruction:undefined,userPrompt:prompt};
          // v15 + v21.10 (Phase 5 M5): resolve through the profile table, hoist static harvest rubric into systemInstruction, and enable stream:true for SSE keep-alives.
          const hCfg=cfg.forTool('priorityHarvest');
          let harvestMeta=null;
          const result=await callGemini(cfg.apiKey,hCfg.model,[{text:_hSplit.userPrompt}],{thinkingLevel:hCfg.level,signal:controller.signal,stream:true,...(_hSplit.systemInstruction?{systemInstruction:_hSplit.systemInstruction}:{}),onMeta:m=>{harvestMeta=m;}});
          if(!current())throw new DOMException('Aborted','AbortError');
          if(!String(result||'').trim())throw new Error('No usable text was returned for this source chunk.');
          extractions.push(result);extractionChunks.push(i);harvest.successful++;if(harvestMeta?.truncated)harvest.truncated.push(i+1);
          owned_setChunks(p=>p.map(c=>c.id===`ext-${i}`?{...c,status:'done'}:c));
        }catch(err){if(err.name==='AbortError'||!current())throw new DOMException('Aborted','AbortError');owned_setChunks(p=>p.map(c=>c.id===`ext-${i}`?{...c,status:'error'}:c));harvest.failed.push({chunk:i+1,message:err.message||String(err)});if(geminiHaltsBatch(err)){publishHarvest();throw new Error(`Harvest stopped at chunk ${i+1} of ${total}; the remaining chunks were not sent. `+(err.message||String(err)));}} // v17.4: stop instead of harvesting into a closed quota window
        publishHarvest();
        completed++;owned_setProgress(Math.floor(completed/total*50));
      }
      if(!current())throw new DOMException('Aborted','AbortError');
      // v16.7: transport failures are metadata, never study evidence for synthesis.
      if(!extractions.length)throw new Error('No source chunks were harvested successfully. Review the errors and try again.');
      // v17.7: synthesis runs in parts when the inventory exceeds PA_SYNTH_PART_CHARS (see there). One part keeps
      // the previous single request, chunk item, metadata and failure path exactly.
      // A harvest stays in the previous harvest's part when every chunk from there to it continues one condition
      // (paChunkJoins), so a failed chunk inside a condition does not divide what survived of it.
      const joins=extractionChunks.map((c,j)=>j>0&&chunkJoins.slice(extractionChunks[j-1]+1,c+1).every(Boolean));
      // v17.13: the synthesis model is resolved first because the part size depends on its output ceiling.
      const {model:synthModel,level:synthLevel}=cfg.forTool('priority');
      const groups=paSynthGroups(extractions,paSynthPartChars(synthModel),joins),parts=groups.length;
      const synthIds=parts>1?groups.map((_,k)=>'synthesis-'+(k+1)):['synthesis'];
      if(parts>1)owned_setChunks(p=>[...p.filter(c=>c.id!=='synthesis'),...synthIds.map((id,k)=>({id,name:'Synthesis '+(k+1)+'/'+parts,phase:'synthesis',status:'pending'}))]);
      synthParts=parts;const metas=[],failed=[],SEP='\n\n---\n\n';
      // Published metadata for a split run: the first truncated part's usage for the banner, plus every truncated part.
      const publishSynthMeta=()=>{const cut=[];metas.forEach((m,i)=>{if(m&&m.truncated)cut.push(i+1);});const base=cut.length?metas[cut[0]-1]:metas.filter(Boolean).pop();owned_setMeta({...(base||{}),part:cut[0]||null,parts,truncatedParts:cut});};
      if(parts>1)publishSynthMeta();
      for(let k=0;k<parts;k++){
        if(!current())throw new DOMException('Aborted','AbortError');
        owned_setChunks(p=>p.map(c=>c.id===synthIds[k]?{...c,status:'running'}:c));owned_setPhase(parts>1?'Synthesizing part '+(k+1)+' of '+parts+'...':'Synthesizing...');
        const synthPrompt=paBuildSynthPrompt(groups[k],context),before=texts.filter(t=>String(t||'').trim()).join(SEP);
        const _sSplit=typeof paSplitPrompt==='function'?paSplitPrompt(synthPrompt):{systemInstruction:undefined,userPrompt:synthPrompt};
        // v18.0 (review M21): each retry starts with onUpdate(''), which replaced the text already streamed, so a run whose
        // retries all failed showed an empty results view (or lost a part's partial text) despite v17.4's rule that streamed
        // text survives any failure. The last nonempty text is kept, and the results view opens only once there is text.
        let lastText='';
        owned_setIsStreaming(true);
        try{
          const full=await callGemini(cfg.apiKey,synthModel,[{text:_sSplit.userPrompt}],{thinkingLevel:synthLevel,signal:controller.signal,...(_sSplit.systemInstruction?{systemInstruction:_sSplit.systemInstruction}:{}),onUpdate:t=>{if(!current())return;if(t)lastText=t;const shown=before?before+SEP+lastText:lastText;gotOutput=!!shown.trim();owned_setOutput(shown);if(gotOutput)owned_setStep('results');},onMeta:m=>{metas[k]=m;if(parts>1)publishSynthMeta();else owned_setMeta(m);}});
          owned_setIsStreaming(false);
          if(!current())throw new DOMException('Aborted','AbortError');
          texts[k]=full;owned_setChunks(p=>p.map(c=>c.id===synthIds[k]?{...c,status:'done'}:c));owned_setProgress(Math.round(50+((k+1)/parts)*50));
        }catch(err){
          // A single part, a cancel, a source change or a halting transport failure ends the run as before;
          // the outer handler keeps whatever streamed. Any other failure costs only its own part.
          texts[k]=err.partialText||lastText;
          if(parts===1||err.name==='AbortError'||!current())throw err;
          if(geminiHaltsBatch(err))throw new Error('Synthesis stopped at part '+(k+1)+' of '+parts+'; the remaining parts were not sent. '+(err.message||String(err)));
          failed.push({part:k+1,message:err.message||String(err)});
          owned_setChunks(p=>p.map(c=>c.id===synthIds[k]?{...c,status:'error'}:c));owned_setProgress(Math.round(50+((k+1)/parts)*50));
        }
      }
      owned_setIsStreaming(false);
      if(!current())throw new DOMException('Aborted','AbortError');
      // v19.0: when at least one synthesis part parsed into tiers, drop any failed part's unparseable preamble fragment so it cannot force the entire guide into the raw fallback view.
      if(parts>1&&failed.length&&texts.some(t=>String(t||'').trim()&&paParseTiers(t))){for(const f of failed){if(texts[f.part-1]&&!paParseTiers(texts[f.part-1]))texts[f.part-1]='';}}
      if(parts>1&&!texts.some(t=>String(t||'').trim()))throw new Error('No synthesis part returned text. '+failed.map(f=>'Part '+f.part+': '+f.message).join(' '));
      const merged=paMergeSynthesis(texts);
      owned_setOutput(merged.text);owned_setParsedTiers(merged.tiers);owned_setProgress(100);owned_setStep('results');
      if(failed.length)owned_setError('Synthesis part'+(failed.length>1?'s ':' ')+failed.map(f=>f.part).join(', ')+' of '+parts+' failed ('+failed.map(f=>f.message).join('; ')+'). The other parts are shown.');
    }catch(e){
      owned_setIsStreaming(false);
      // v19.0 + v24.0: use owns(run)&&sourceCurrent() instead of current() because Cancel aborts run.ctl.signal before catch runs.
      if(synthParts>1&&analysisSlot.current.owns(run)&&sourceCurrent()&&texts.some(t=>String(t||'').trim())){
        const slots=Array.from({length:synthParts},(_,j)=>texts[j]||'');
        if(slots.some(t=>String(t||'').trim()&&paParseTiers(t))){for(let j=0;j<synthParts;j++)if(slots[j]&&!paParseTiers(slots[j]))slots[j]='';}
        if(slots.some(t=>String(t||'').trim())){const partialMerged=paMergeSynthesis(slots);owned_setOutput(partialMerged.text);owned_setParsedTiers(partialMerged.tiers);gotOutput=true;}
      }
      const cancelled=e.name==='AbortError';
      owned_setError(cancelled?'Cancelled.':e.message);
      // Keep whatever streamed in before the cancel — the error view would discard it.
      // v17.4: the same for a timeout, an incomplete stream or an exhausted retry; the results view labels
      // the text as incomplete and the export notice carries the failure.
      owned_setStep(gotOutput?'results':'error');
      owned_setChunks(p=>p.map(c=>c.status==='running'?{...c,status:'error'}:c));
    }finally{if(analysisSlot.current.finish(run)){
      // v16.7: a late continuation can finish before the source-change effect; retain an explicit stopped state.
      if(!sourceCurrent()){setError('Knowledge Base changed. The earlier analysis was stopped.');setStep(p=>p==='processing'?'error':p);}
      analysisSource.current=null;setAbortController(null);setAnalysisBusy(false);setIsStreaming(false);
    }}
  }
  return runAnalysis();
}

// v21.6: lifted pure Split Q&A batch runner out of NCLEXExtractor to keep JSX compilation under 500 KB.
function nclexRunSplitWithEnv({addLog,qRanges,aRanges,nclexCallGemini,batchSize,model,setProgress,admit},_file,_existingQ,_signal,_track){
  async function runSplit(file,existingQ,signal,track){
    addLog(`📄 Extracting QUESTION pages from "${file.name}"...`);
    let qText='';for(const r of qRanges){addLog(`  Pages ${r.start}–${r.end}`);qText+=await nclexExtractPageRange(file,r.start,r.end,signal)+'\n\n';}
    addLog(`  → ${qText.length.toLocaleString()} chars`);
    addLog(`📄 Extracting ANSWER pages...`);
    let aText='';for(const r of aRanges){addLog(`  Pages ${r.start}–${r.end}`);aText+=await nclexExtractPageRange(file,r.start,r.end,signal)+'\n\n';}
    addLog(`  → ${aText.length.toLocaleString()} chars`);
    addLog(`🔗 Pairing by question number...`);
    let pairs=nclexPairQA(qText,aText);
    const matched=pairs.filter(p=>p.matched).length;
    addLog(`  → Regex found ${pairs.length} questions, ${matched} matched, ${pairs.length-matched} unmatched`);
    // v17.15 (review H5): a question number that appears twice means the numbering restarted (two chapters in one
    // range list) or a wrapped line began with a number. Its text is kept with the question before it, but pairing
    // by number cannot be trusted there, so the run is marked for review rather than complete.
    if(pairs.repeated&&pairs.repeated.length){
      track.review++;
      track.notes.push('question number'+(pairs.repeated.length===1?' ':'s ')+pairs.repeated.join(', ')+' appeared more than once; check those questions, and run each chapter whose numbering restarts as its own range');
      addLog(`  ⚠ Question number${pairs.repeated.length===1?'':'s'} ${pairs.repeated.join(', ')} appeared more than once. Their text was kept with the question before them; if a chapter restarts its numbering, extract each chapter separately.`);
    }
    // AI fallback if regex found too few
    if(pairs.length<3||(pairs.length>0&&matched/pairs.length<0.3)){
      addLog('🤖 Regex found too few — using AI to pair...');
      try{
        // v15.14: was ONE call over qText.slice(0,12000)+aText.slice(0,12000), and its result
        // replaced the regex pairing whenever it returned more pairs. On a 200-question Davis
        // section the model saw roughly the first 20 questions, returned 20 pairs, beat a weak
        // 2-pair regex result - and the other 180 questions vanished with no warning at all.
        // The whole text is now walked in windows and merged by question number, so "better
        // than regex" is measured against everything rather than against a prefix.
        //
        // PROPORTIONAL windows, not equal-size ones: both sections run in question-number
        // order, which is the premise of split mode itself, so window w of the questions lines
        // up with window w of the answers. A 10% seam overlap keeps a pair that straddles a
        // boundary intact in at least one window.
        const MAX_WIN=12000;
        const W=Math.max(1,Math.ceil(Math.max(qText.length,aText.length)/MAX_WIN));
        const qStep=Math.ceil(qText.length/W)||1,aStep=Math.ceil(aText.length/W)||1;
        const grab=(s,step,w)=>s.slice(Math.max(0,Math.floor(w*step-step*0.1)),Math.ceil((w+1)*step+step*0.1));
        const byNum=new Map();
        // v24.0: run AI pairing windows with bounded 2-lane concurrency (no hardcoded 500ms sleep) and merge in deterministic window order with hoisted unnumSeq so unnumbered questions across windows never collide.
        const winIdxs=Array.from({length:W},(_,idx)=>idx);
        let pairHalted=false;
        const winParts=await itemRunPool(winIdxs,2,async(w,_idx,poolSig)=>{
          const laneSig=poolSig||signal;
          if(pairHalted)return null;
          if(laneSig.aborted){pairHalted=true;throw new DOMException('Aborted','AbortError');}
          const qs=grab(qText,qStep,w),as=grab(aText,aStep,w);
          if(!qs.trim()&&!as.trim())return null;
          if(W>1)addLog('  pairing window '+(w+1)+'/'+W+'...');
          // v19.0: isolate per-window non-halting errors so one malformed pairing window does not discard all other windows.
          try{return await nclexCallGemini(NCLEX_AI_PAIR_PROMPT+qs+'\n\nANSWERS SECTION:\n'+as,laneSig);}
          catch(we){if(geminiHaltsBatch(we)){pairHalted=true;throw we;}track.notes.push('AI pairing window '+(w+1)+' failed: '+we.message);addLog(`  ⚠ AI pairing window ${w+1} failed: ${we.message}`);return null;}
        },signal);
        let unnumSeq=0;
        for(const part of winParts){
          if(!Array.isArray(part))continue;
          for(const r of part){
            // v19.0 + v24.0: normalize string question numbers like "Q12" or "#12", and assign unique synthetic keys for missing/non-numeric numbers so multiple unnumbered questions never collide on 0.
            const rawNumStr=String(r&&r.number!=null?r.number:'').trim().replace(/^(?:q(?:uestion)?\s*#?\s*|#\s*)/i,'');
            const parsedNum=/^\d+$/.test(rawNumStr)?Number(rawNumStr):0;
            const mapKey=parsedNum>0?parsedNum:('unnum-'+(++unnumSeq));
            const row={number:parsedNum,question:String(r&&r.question||''),answer:String(r&&r.answer||''),matched:!!(r&&r.answer)};
            if(!row.question.trim())continue;
            const prev=byNum.get(mapKey);
            // An overlapping seam can yield the same number twice; keep the fuller record.
            // v18.0 (review L18): length alone decided, so a longer copy with no answer replaced a matched copy and its
            // answer was lost. Length now decides only between copies that are equally matched.
            if(!prev||(!prev.matched&&row.matched)||(row.matched===prev.matched&&row.question.length>prev.question.length))byNum.set(mapKey,row);
          }
        }
        const aiResult=[...byNum.values()].sort((x,y)=>x.number-y.number);
        // v17.4: union by question number (nclexMergePairs) instead of replace-if-larger / fill-answers-otherwise.
        const merged=nclexMergePairs(pairs,aiResult);pairs=merged.pairs;
        if(merged.added||merged.filled)addLog(`  → AI added ${merged.added} question(s) and recovered ${merged.filled} answer(s); ${pairs.length} questions total`);
        else addLog(`  → AI found nothing beyond the regex pairing; ${pairs.length} questions total`);
        if(merged.collisions)addLog(`  ⚠ ${merged.collisions} question number(s) carry clearly different text in the two passes; the page text was kept — check the numbering`);
      }catch(e){if(geminiHaltsBatch(e))throw e;track.notes.push('AI pairing failed: '+e.message);addLog(`  ⚠ AI pairing failed: ${e.message}`);}
    }
    if(!pairs.length){track.notes.push('no numbered questions were detected in the page ranges');addLog('⚠ No numbered questions detected. Try adjusting page ranges or Inline mode.');return existingQ;}
    // v17.15 (review M14): a question with no matched answer is still sent, and the split prompt asks for an answer anyway,
    // so the model writes one. Those records are marked, the card and exports say so, and the run is not reported complete.
    const unmatchedNums=new Set(pairs.filter(p=>!p.matched).map(p=>Number(p.number)));
    if(unmatchedNums.size){track.review++;track.notes.push(unmatchedNums.size+' question(s) had no answer on the answer pages; any answer shown for them was written by the model and is marked');addLog(`  ⚠ ${unmatchedNums.size} question(s) had no answer on the answer pages; answers for them will come from the model and are marked on their cards.`);}
    const batches=nclexBatchPairs(pairs,batchSize);
    addLog(`Sending ${batches.length} batches of ~${batchSize} to ${model}...`);
    setProgress({current:0,total:batches.length});
    const allQ=[...existingQ],seen=new Set();for(const q of allQ)if(q&&q.question)seen.add(nclexKey(q)); // v15.14: one Set for the run
    // v24.0: run split batches with bounded 2-lane concurrency (no hardcoded 500ms sleep; geminiRequest handles RetryInfo backoff) and admit completed batches in deterministic order even if a later batch halts.
    let doneCount=0,poolErr=null,batchHalted=false;
    const batchOutcomes=new Array(batches.length).fill(null);
    try{
      await itemRunPool(batches,2,async(batch,i,poolSig)=>{
        const laneSig=poolSig||signal;
        if(batchHalted)return;
        if(laneSig.aborted){batchHalted=true;throw new DOMException('Aborted','AbortError');}
        addLog(`  Batch ${i+1}/${batches.length} (Q#${batch[0].number}–#${batch[batch.length-1].number})...`);
        try{
          track.attempted++;
          const result=await nclexCallGemini(NCLEX_SPLIT_PROMPT+nclexPairsToText(batch),laneSig);
          if(!Array.isArray(result))throw new Error('Model returned JSON that is not a list of questions (batch skipped)'); // v18.0 (review L23): as in inline mode
          track.succeeded++;
          batchOutcomes[i]={ok:true,batch,result};
        }catch(e){
          if(geminiHaltsBatch(e))batchHalted=true;
          if(geminiHaltsBatch(e))throw e;
          addLog(`    ⚠ ${e.message}`);
          batchOutcomes[i]={ok:false,batch,result:null};
        }finally{
          doneCount++;
          setProgress({current:doneCount,total:batches.length});
        }
      },signal);
    }catch(err){poolErr=err;}
    for(let i=0;i<batchOutcomes.length;i++){
      const o=batchOutcomes[i];
      if(!o)continue;
      if(!o.ok){track.failed.push(`Batch ${i+1}`);continue;}
      const {batch,result}=o;
      if(Array.isArray(result)&&result.length>0){
        // v15.15: put the choices back from the page when the model returned a bare stem.
        // The batch still holds each question's verbatim source text, so this costs nothing
        // and invents nothing.
        const srcByNum=new Map(batch.map(p=>[Number(p.number),p.question]));
        // v19.0 + v24.0: normalize string question_number ("Q12", "#12") only when non-empty digits (prevent Number('')===0 bogus collisions with srcByNum/unmatchedNums).
        const fixed=result.map(q=>{const rawS=String(q&&q.question_number!=null?q.question_number:'').trim().replace(/^(?:q(?:uestion)?\s*#?\s*|#\s*)/i,'');const n=/^\d+$/.test(rawS)?Number(rawS):NaN;return q&&typeof q==='object'&&Number.isFinite(n)&&n>0?{...q,question_number:n}:q;}).map(q=>nclexRepairOptions(q,q&&Number(q.question_number)>0?srcByNum.get(Number(q.question_number)):undefined)).map(q=>q&&typeof q==='object'&&Number(q.question_number)>0&&unmatchedNums.has(Number(q.question_number))?{...q,answer_unmatched:true}:q);
        const nRepaired=fixed.filter(q=>q&&q.options_repaired).length;
        admit(seen,allQ,fixed.map(q=>({...q,id:uid()})),track);
        addLog(`    ✓ ${result.length} → ${allQ.length} unique${nRepaired?` (${nRepaired} choice list${nRepaired!==1?'s':''} restored from the page)`:''}`);
      }else addLog(`    — No output.`);
    }
    if(poolErr)throw poolErr;
    return allQ;
  }
  return runSplit(_file,_existingQ,_signal,_track);
}

// v21.10 (Phase 1): destructure the real NCLEXToAnki bindings (textFiles, setReading, setResults, extraTags, base) — previously v21.6 hoisting passed stale names and threw ReferenceError on every click.
function n2aConvertTextWithEnv({textFiles,pasted,reading,abortRef,setReading,setError,setResults,deck,extraTags,mode,base}){
  const convertText=async()=>{
    if(reading)return;
    setError('');setReading(true);
    const ac=new AbortController();abortRef.current=ac;
    const runMode=mode,list=(textFiles&&textFiles[runMode])||[],sources=[],readWarnings=[];
    try{
      for(const f of list){
        if(ac.signal.aborted)return;
        if(f.size>50*1024*1024){readWarnings.push(f.name+': could not read (larger than 50 MB).');continue;}
        try{
          // v17.10: a PDF export is rebuilt into the text a converter already reads; it routes itself.
          if(/\.pdf$/i.test(f.name||'')){
            const r=n2aPdfToWorksheetText(n2aPdfBlocks(await n2aReadPdfPages(f,ac.signal)),f.name);
            readWarnings.push(...r.warnings);if(r.text)sources.push({name:base(f),text:r.text,reviewAll:r.reviewAll,pdf:true});
          }else sources.push({name:base(f),text:await f.text()});
        }catch(e){if(ac.signal.aborted)return;readWarnings.push(f.name+': could not read ('+(e.message||e)+').');}
      }
      if(ac.signal.aborted)return;
      if(pasted.trim())sources.push({name:'clipboard',text:pasted});
      const r=n2aConvertExports(sources,extraTags),cards=r.cards;
      const outName=list.length===1&&sources.length===1?base(list[0])+'_anki.txt':'nclex_anki.txt';
      const read=r.kinds.map((k,i)=>k.name+(sources[i].pdf?' (PDF)':'')+': '+N2A_KIND_LABEL[k.kind]+', '+k.cards+' card'+(k.cards===1?'':'s'));
      setResults(p=>({...p,[runMode]:{cards,initExtraTags:extraTags.filter(t=>t.trim()).map(n2aTagSafe),warnings:[...readWarnings,...r.warnings],deck,outName,read,text:cards.length?n2aAnkiFileText(cards,deck,false):'',needsReview:cards.filter(c=>c.tags.includes('NeedsReview')).length,ai:0}}));
    }finally{if(abortRef.current===ac)abortRef.current=null;setReading(false);}
  };

  return convertText();
}

// v21.6: lifted pure NCLEX worksheet batch runner and audit-trail formatter out of NCLEXGenerator to keep JSX compilation under 500 KB.
  // In allocation mode the disjoint fact slices already guarantee no repeated content,
  // so the growing concept/used lists are dropped. A capped tail of recent stems is kept
  // purely as a phrasing-variety failsafe — it stops the payload growing per batch.
  function buildCarryLite(stems){
    const recent=stems.slice(-40);
    if(!recent.length)return'';
    return '\n\n═══ RECENT QUESTION STEMS — PHRASING VARIETY ONLY ═══\n'
      +'Facts are allocated per batch, so these cannot be re-tested. Vary your phrasing and scenario framing from:\n'
      +recent.map(t=>'  · '+t).join('\n')+'\n';
  }

  function buildCarry(logged,used,stems){
    if(!logged.length&&!used.length)return'';
    let s='\n\n═══ CARRIED-FORWARD CONTEXT — FAILSAFE AGAINST DUPLICATES ═══\n';
    if(used.length){
      s+='\nCONCEPTS ALREADY TESTED in previous batches. Do NOT write another question on any of these:\n';
      s+=used.map(u=>'  · '+u).join('\n')+'\n';
    }
    if(stems.length){
      s+='\nQUESTIONS ALREADY ASKED (stem openings) — do not re-ask these in any form:\n';
      s+=stems.map(t=>'  · '+t).join('\n')+'\n';
    }
    if(logged.length){
      s+='\nCONCEPTS ALREADY LOGGED in the inventory. You may re-log them, but PREFER concepts NOT on this list:\n';
      s+=logged.map(c=>'  · '+c).join('\n')+'\n';
    }
    s+=`
RULES FOR THIS BATCH:
- In PART 1, actively hunt for concepts NOT already logged above. The obvious surface
  content is used up. Go deeper: minor complications, specific numbers, route
  restrictions, secondary teaching points, contraindications, timing intervals.
- A question that tests the SAME FACT as a previous batch is a duplicate even if the
  stem, scenario, or patient is different. Do not do this.
- In PART 2, if fewer unused concepts remain than this batch needs, say so explicitly
  and generate FEWER questions. Never pad with duplicates or fabricated content.
`;
    return s;
  }
function ngFormatWorkMd(exportNotice,provenance,batches){
  return exportNotice+(provenance?latteProvenanceStamp(provenance):'')+batches.map(b=>{
    const wi=b.wsIssues||[],ar=b.auditRows||[];
    const errs=wi.filter(x=>x.sev==='error');
    let s='## Batch '+b.n+'\n\n### Concept Inventory\n\n'+(b.p1||'(none)')+'\n\n### Selection & Audit\n\n'+(b.p2||'(none)')+(b.dist?'\n\n### Distribution\n'+b.dist:'');
    if(wi.length){
      s+='\n\n### Worksheet checks (deterministic)\n\n'+errs.length+' error(s), '+(wi.length-errs.length)+' warning(s)\n\n'
        +wi.map(x=>'- '+(x.sev==='error'?'**ERROR**':'warn')+': '+x.msg).join('\n');
    }
    if(ar.length){
      s+='\n\n### Item quality audit\n\n'
        +ar.map(r=>'- Q'+r.num+': **'+r.status+'**'+(r.criterion?' — '+r.criterion:'')+(r.detail&&r.status!=='PASS'?' — '+r.detail:'')
          +(r.warns||[]).map(w=>'\n    - warn '+w.criterion+': '+w.detail).join('')).join('\n');
      s+='\n\nN/A means the rubric does not apply to that format — it is not a pass. No total score is computed.';
    }
    return s;
  }).join('\n\n---\n\n');
}
// v22.4: supports cross-run used-fact exclusion (excludeFactIds/priorStems), incremental ledger commits (onRecordUsedFacts),
// and optional appendMode to continue an active worksheet past 200 questions without overlap.
async function ngRunGeneratorWithEnv({cfg,log,K,generatorSlot,setArtifactSource,targetCount,runAudit,setAuditState,currentSourceKB,setBusy,setProg,setLogs,setBatches,setCoverage,setShowUncov,setAbortCtl,setProvenance,setTrackers,setLiveKB,numBatches,batchSize,hasStructuredScope,nclexScope,kbIncludeBridge,kbTiers,kbConditionFilter,allocMode,factsPerQ,points,outcomes,buildBatchBlock,buildFocusBlock,appendMode=false,existingBatches=null,prevRequested=0,excludeFactIds=null,excludeTopicKeys=null,priorStems=null,onRecordUsedFacts=null}){
    if(!cfg.apiKey){log('Enter your API key in the config sidebar.','err');return;}
    if(!(K.knowledgeBase.conditions||[]).length){log('Build the LATTE Knowledge Base first.','err');return;}
    if(generatorSlot.current.active)return;
    const prevBatches=appendMode&&Array.isArray(existingBatches)?existingBatches.slice():[];
    const batchOffset=prevBatches.reduce((mx,r)=>Math.max(mx,Number(r&&r.n)||0),0);
    const prevQCount=prevBatches.reduce((s,r)=>s+(Number(r&&r.qCount)||0),0);
    const reqTotal=appendMode?(Math.max(Number(prevRequested)||0,prevQCount)+targetCount):targetCount;
    const operation=generatorSlot.current.start(),ctl=operation.ctl,source=artifactSourceSnapshot(K.knowledgeBase);
    operation.sourceKB=K.knowledgeBase;setArtifactSource({...source,requested:reqTotal,auditRequested:runAudit});setAuditState(runAudit?'running':'disabled');
    const current=()=>generatorSlot.current.current(operation)&&(K.isCurrentSource?K.isCurrentSource(source.sourceKB):source.sourceKB===currentSourceKB.current);
    const guard=fn=>(...args)=>{if(current())fn(...args);};
    const [owned_setBusy,owned_setProg,owned_setLogs,owned_setBatches,owned_setCoverage,owned_setShowUncov,owned_setAbortCtl,owned_setProvenance,owned_setTrackers,owned_log,owned_setLiveKB]=[setBusy,setProg,setLogs,setBatches,setCoverage,setShowUncov,setAbortCtl,setProvenance,setTrackers,log,setLiveKB].map(guard);
    const ownedCallGemini=async(...args)=>{if(!current())throw new DOMException('Aborted','AbortError');const result=await callGemini(...args);if(!current())throw new DOMException('Aborted','AbortError');return result;};
    const publishArtifact=(kind,entries,options={})=>{if(current())K.registerArtifact(kind,entries,{...options,sourceKB:source.sourceKB});};
    owned_setBusy(true);owned_setProg(0);owned_setLogs([]);if(!appendMode)owned_setBatches([]);owned_setCoverage(null);owned_setShowUncov(false);
    owned_setAbortCtl(ctl);
    const {model,level:toolLevel}=cfg.forTool('nclexgen');
    // v15.7 B2: captured at run time — the profile can change before the artifact is exported.
    const _aud=cfg.forTool('itemAudit');
    owned_setProvenance({genModel:model,genLevel:toolLevel,promptLabel:'NCLEX v4.2',
      auditModel:runAudit?_aud.model:'',auditLevel:runAudit?_aud.level:''});
    const tk=Array.from({length:numBatches},(_,i)=>({id:batchOffset+i+1,name:'Batch '+(batchOffset+i+1),status:'pending',q:0}));
    owned_setTrackers(tk);

    owned_log((appendMode?'Appending ':'Target: ')+targetCount+' questions · '+numBatches+' batch'+(numBatches===1?'':'es')+' of '+batchSize+(appendMode?' (continuing after '+prevQCount+' existing Qs)':''),'warn');
    owned_log('Model: '+model+' [Thinking: '+toolLevel+']'+(cfg.autoProfile?' (auto)':''),'warn');

    let logged=[],used=[],stems=Array.isArray(priorStems)?priorStems.slice(-60):[],auditInterrupted=false;
    let results=prevBatches.slice(),committedRun=false;
    let pool=[],poolSize=0,preExcludedInPool=0,remainingPoolSize=0;
    const allocatedAll=new Set(),citedAll=new Set();
    if(appendMode&&prevBatches.length){
      for(const pb of prevBatches)for(const q of ngSplitNumbered(pb.p3||'')){const st=ngStem(q.text);if(st&&!stems.includes(st))stems.push(st);}
      if(stems.length>60)stems=stems.slice(-60);
    }
    try{
      owned_log('Preparing structured P-LATE knowledge base...');
      const fileParts=[];
      // v18.4: medication, diagnostic and scoring-tool facts join the pool (kbFactView), and each group's box and table
      // facts are allocated first (BOX_TABLE_WEIGHT).
      const activeScope=hasStructuredScope?nclexScope:null;
      const _kbBridge=typeof kbIncludeBridge==='boolean'&&kbIncludeBridge;
      const factView=kbFactView(K.knowledgeBase,{boxTableFirst:true});
      pool=ngBuildFactPool(factView,{tiers:kbTiers,conditionQuery:kbConditionFilter,scope:activeScope,includeBridge:_kbBridge});
      poolSize=ngPoolSize(pool);
      if(!poolSize)throw new Error('The current Knowledge Base filters contain no facts. Include another tier or clear the condition filter.');
      // v22.4: build case-normalized exclusion set from ledger + active appended batches so continuation runs never overlap.
      const preExLower=new Set();
      if(excludeFactIds&&typeof excludeFactIds!=='string'&&typeof excludeFactIds[Symbol.iterator]==='function')for(const id of excludeFactIds)if(id)preExLower.add(String(id).toLowerCase());
      if(appendMode)for(const pb of prevBatches)for(const id of (pb&&pb.factIds)||[])if(id)preExLower.add(String(id).toLowerCase());
      const preExcludedPoolIds=new Set();
      preExcludedInPool=0;
      const preUsedTopicKeys=new Set(excludeTopicKeys&&typeof excludeTopicKeys!=='string'&&typeof excludeTopicKeys[Symbol.iterator]==='function'?[...excludeTopicKeys].map(x=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(x):String(x||'').trim().toLowerCase()).filter(Boolean):[]);
      const _ngPoolTk=g=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(g):(g?((String(g.condition||g.name||g.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(g.entityKind?'::'+String(g.entityKind).trim().toLowerCase():'')):'');
      if(preExLower.size){
        for(const g of pool){
          let gHit=false;
          for(const f of g.facts||[]){
            const lo=String(f.id||'').toLowerCase();
            if(preExLower.has(lo)){preExcludedPoolIds.add(f.id);preExcludedPoolIds.add(lo);preExcludedInPool++;gHit=true;}
          }
          if(gHit){const tk=_ngPoolTk(g);if(tk)preUsedTopicKeys.add(tk);}
        }
      }
      remainingPoolSize=Math.max(0,poolSize-preExcludedInPool);
      if(preExLower.size&&remainingPoolSize<=0)throw new Error('All '+poolSize+' fact(s) in this scope have already been used in prior generations. Reset used history or widen your scope to generate more.');
      const kbPacket=allocMode?'':((activeScope||_kbBridge||preExLower.size)?kbForNCLEX(factView,{tiers:kbTiers,conditionQuery:kbConditionFilter,...(activeScope?{scope:activeScope}:{}),...(_kbBridge?{includeBridge:true}:{}),...(preExLower.size?{excludeFactIds:preExLower}:{})}):kbForNCLEX(factView,{tiers:kbTiers,conditionQuery:kbConditionFilter}));
      if(!allocMode)fileParts.push({text:`═══ STRUCTURED P-LATE KNOWLEDGE BASE ═══
Each KBFACT row is source-grounded and has a stable fact ID, P-LATE bucket, tier, short source anchor, concise fact, and source pointer.

${NG_GROUNDING_ADAPTER}

${typeof NCLEX_PLATE_TRAP_RULES==='string'?NCLEX_PLATE_TRAP_RULES+'\n\n':''}${kbPacket}`});
      const wantPerBatch=Math.max(1,Math.round(batchSize*factsPerQ));
      // v20.2 + v22.4 + v23.2 (#2): attach per-batch capacities, persisted-Point inheritance, prior-run exclusions, and prior-topic keys onto pool so follow-up runs target untouched topics first.
      if(allocMode){
        const batchCapsList=Array.from({length:numBatches},(_,i)=>Math.max(1,Math.round(Math.max(0,Math.min(batchSize,targetCount-i*batchSize))*factsPerQ)));
        Object.defineProperty(pool,'_batchCaps',{value:batchCapsList,configurable:true});
        Object.defineProperty(pool,'_inheritPersistedPoints',{value:!points.trim()&&Array.isArray(K.knowledgeBase?.numberedPoints)&&K.knowledgeBase.numberedPoints.length>0,configurable:true});
        if(preExcludedPoolIds.size)Object.defineProperty(pool,'_excludeIds',{value:preExcludedPoolIds,configurable:true});
        if(preUsedTopicKeys.size)Object.defineProperty(pool,'_usedTopicKeys',{value:preUsedTopicKeys,configurable:true});
      }
      // v18.6: the student's Points and Outcomes pick facts that go first in their batches, at most half the run's targets.
      const focus=allocMode?ngFocusPlan(pool,{points,outcomes,batches:numBatches,perItem:factsPerQ,cap:Math.floor(targetCount*factsPerQ/2)}):{plan:[],items:[]};
      if(allocMode){
        owned_log(`✓ Fact pool ready: ${remainingPoolSize} unused fact(s) (${poolSize} total across ${pool.length} condition(s)${preExcludedInPool?`, ${preExcludedInPool} prior excluded`:''}).`,'ok');
        owned_log(`Allocating ~${wantPerBatch} target facts per batch (${factsPerQ}× batch size) plus same-condition context; batches start at evenly spaced points through the remaining unused facts.`,'');
        const focusNote=ngFocusSummary(focus.items);
        if(focusNote)owned_log(focusNote.text,focusNote.t);
        const capacity=Math.ceil(remainingPoolSize/wantPerBatch);
        if(capacity<numBatches)owned_log(`ⓘ The remaining pool supports about ${capacity} full batch(es) at this rate. Later batches will be smaller or skipped.`,'warn');
      }else{
        const factCount=kbPacket.split('\n').filter(Boolean).length;
        owned_log('✓ Knowledge base ready: '+factCount+' selected facts across '+factView.conditions.length+' conditions and entries'+(preExcludedInPool?' ('+preExcludedInPool+' prior excluded)':'')+'.','ok');
      }
      const usedFactIds=new Set(preExcludedPoolIds);

      let produced=0;
      for(let b=1;b<=numBatches;b++){
        if(ctl.signal.aborted)break;
        let size=Math.min(batchSize,targetCount-produced); // v15.8: shrinkable when facts run low
        if(size<=0)break;
        const batchNum=batchOffset+b;
        owned_setTrackers(p=>p.map(t=>t.id===batchNum?{...t,status:'active'}:t));
        owned_setLiveKB(0);
        owned_log('── Batch '+batchNum+(batchOffset?' ('+b+'/'+numBatches+')':'/'+numBatches)+' — requesting '+size+' questions ──','warn');

        let alloc=null;
        if(allocMode){
          // v18.0 (review L33): a short last batch was allocated (and reserved) a full batch of target facts, most of which
          // it could not cite. The number of target facts now scales with this batch's size.
          // v18.5: each batch starts at its evenly spaced point in the pool (ngBatchStart), not at the first group.
          // v18.6: and takes the facts its Points and Outcomes picked (ngFocusPlan) before that walk.
          // v22.4: pool._excludeIds carries fixed prior-run exclusions into ngBatchStart so continuation batches space evenly over remaining unused facts.
          alloc=ngAllocateBatch(pool,usedFactIds,{want:Math.max(1,Math.round(size*factsPerQ)),perCondition:4,neighborCap:2,start:ngBatchStart(pool,b,numBatches),first:focus.plan[b-1]});
          if(!alloc.targets.length){
            owned_log('  ⓘ No unused facts remain — stopping early rather than repeating content.','warn');
            owned_setTrackers(p=>p.map(t=>t.id===batchNum?{...t,status:'pending'}:t));
            break;
          }
          // v15.8: shrink the batch to what the remaining facts can actually ground.
          // The guard above only caught a COMPLETELY empty allocation, so a real run reached
          // its last batch with 2 target facts, still asked for 10 questions, and got 20 back
          // — content with no grounding available, which the coverage metric then reported as
          // 0/2 cited. One question per CASE_FACTS_PER_QUESTION-equivalent is the same
          // discipline factsPerQ already applies when allocating.
          const canGround=Math.max(1,Math.floor(alloc.targets.length/Math.max(1,factsPerQ)));
          if(canGround<size){
            owned_log('  ⓘ Only '+alloc.targets.length+' unused fact(s) remain — reducing this batch from '+size+' to '+canGround+' question(s) rather than asking the model to invent the difference.','warn');
            size=canGround;
          }
          // Reserve before the call: a failed batch must not silently release its facts
          // back into the pool and let a later batch duplicate it.
          alloc.targets.forEach(f=>{usedFactIds.add(f.id);allocatedAll.add(f.id);});
          // v19.0: carry any focus picks deferred by perCondition or batch size into the next batch so claimed focus facts are not silently dropped.
          if(b<numBatches&&focus.plan[b-1]?.length){const deferred=focus.plan[b-1].filter(id=>!usedFactIds.has(id));if(deferred.length)focus.plan[b]=[...deferred,...(focus.plan[b]||[])];}
          else if(b===numBatches&&focus.plan[b-1]?.length){const unplaced=focus.plan[b-1].filter(id=>!usedFactIds.has(id));if(unplaced.length)owned_log('  ⚠ '+unplaced.length+' focus-matched fact(s) could not fit into the final batch capacity ('+size+' question(s)). Increase target question count to include them.','warn');}
          const focusTargets=alloc.targets.filter(f=>(focus.plan[b-1]||[]).includes(f.id)).length;
          owned_log(`  Allocated ${alloc.targets.length} target fact(s) across ${[...new Set(alloc.targets.map(t=>t.condition))].length} condition(s) + ${alloc.context.length} context fact(s).`+(focusTargets?` ${focusTargets} of the targets were picked for your Points and Outcomes.`:''));
        }
        // v15.17: validation retains targets AND supplied supporting context, or the filtered legacy packet.
        const worksheetContract=ngWorksheetContract({allocation:allocMode?alloc:null,pool,expectedCount:size,knownFactIds:[...source.factIndex.keys()]});
        // v22.6: hoist static NCLEX_GEN_PROMPT + priority/focus/adapter rules into systemInstruction (and place static fileParts before per-batch prompt in legacy mode) so Gemini implicit prefix caching hits across batches; log cachedContentTokenCount hits.
        const staticSysPrompt=NCLEX_GEN_PROMPT+'\n'+PRIORITY_ORDER_RULES+'\n'+buildFocusBlock()+(allocMode?`\n\n${NG_GROUNDING_ADAPTER}\n\n${typeof NCLEX_PLATE_TRAP_RULES==='string'?NCLEX_PLATE_TRAP_RULES+'\n\n':''}`.trimEnd():'');
        const batchPrompt=buildBatchBlock(b,numBatches,size)+(allocMode?buildCarryLite(stems):buildCarry(logged,used,stems));
        const groundingPayload=allocMode?`═══ STRUCTURED P-LATE FACTS ═══
Each KBFACT row is source-grounded with a stable fact ID, P-LATE bucket, tier, short source anchor, concise fact, and source pointer.

`+ngRenderAllocation(alloc.targets,alloc.context):'';
        const parts=allocMode?[{text:batchPrompt},{text:groundingPayload}]:[...fileParts,{text:batchPrompt}];

        let raw;
        try{raw=await ownedCallGemini(cfg.apiKey,model,parts,{thinkingLevel:toolLevel,systemInstruction:staticSysPrompt,signal:ctl.signal,onUpdate:t=>owned_setLiveKB(Math.round(t.length/102.4)/10),onMeta:m=>{if(m.usage?.cachedContentTokenCount>0)owned_log('  ⚡ Prefix cache hit: '+Number(m.usage.cachedContentTokenCount).toLocaleString()+' cached prompt token(s).','ok');if(m.truncated){const th=m.usage?.thoughtsTokenCount||0;owned_log('  \u26a0 Batch '+batchNum+' hit the '+(m.maxOutputTokens||65536).toLocaleString()+'-token ceiling \u2014 the answer key is likely cut short.'+(th?' Thinking used '+th.toLocaleString()+' tok of that budget.':' Try a smaller batch size.'),'err');}}});}
        catch(e){
          if(e.name==='AbortError')throw e;
          owned_log('  ⚠ Batch '+batchNum+' failed: '+e.message,'err');
          owned_setTrackers(p=>p.map(t=>t.id===batchNum?{...t,status:'error'}:t));
          // v15.17: a permanent HTTP failure cannot succeed by advancing to another batch.
          // v17.4: neither can a deferred retry or an exhausted quota window (geminiHaltsBatch).
          if(geminiHaltsBatch(e))throw e;
          owned_setProg((b/numBatches)*100);continue;
        }

        // v17.7: numbered choices are relabelled before anything splits or checks the batch (see ngLetterNumberedOptions).
        const lettered=ngLetterNumberedOptions(raw);
        if(lettered.relabelled.length){raw=lettered.text;owned_log('  ⓘ Batch '+batchNum+': Q'+lettered.relabelled.join(', Q')+' had choices numbered 1, 2, 3…; relabelled A, B, C… together with the answer key.','warn');}
        // v17.8: ordering answers are restated as their step sequence when the entry shows it (ngCanonicalOrderingAnswers).
        const ordered=ngCanonicalOrderingAnswers(raw);
        if(ordered.rewritten.length){raw=ordered.text;owned_log('  ⓘ Batch '+batchNum+': ordering answer for Q'+ordered.rewritten.join(', Q')+' restated as the step sequence.','warn');}
        // v17.12: choices are shuffled once, after those fixes and before anything splits, checks, audits or exports the batch.
        const mixed=ngShuffleWorksheetOptions(raw);
        if(mixed.shuffled.length){raw=mixed.text;owned_log('  Batch '+batchNum+': answer choices shuffled on '+mixed.shuffled.length+' item(s).');}
        if(mixed.misnumbered)owned_log('  ⓘ Batch '+batchNum+': its question and answer numbers do not both run 1, 2, 3…, so no choices were shuffled; each answer stays with the question it was written for.','warn');
        if(mixed.kept.length)owned_log('  ⓘ Batch '+batchNum+': Q'+mixed.kept.join(', Q')+' kept the choice order as written: its wording names a choice by letter or position, or its layout could not be rearranged safely.','warn');
        const P=ngSplitParts(raw);
        const concepts=ngParseConcepts(P.p1);
        const citedIds=ngParseCited(P.p2);
        const qs=ngSplitNumbered(P.p3);

        if(!qs.length){
          owned_log('  ⚠ Batch '+batchNum+': could not parse any questions from output. Raw output kept.','err');
          owned_setTrackers(p=>p.map(t=>t.id===batchNum?{...t,status:'error'}:t));
          results.push({n:batchNum,raw,...P,concepts,qCount:0});
          owned_setBatches([...results]);owned_setProg((b/numBatches)*100);continue;
        }

        // Which concepts got used? Prefer the grounding-audit citations; fall back to stems.
        let batchUsed=concepts.filter(c=>citedIds.includes(c.id)).map(c=>c.name);
        if(!batchUsed.length){
          batchUsed=qs.map(q=>ngStem(q.text));
          owned_log('  ⓘ Could not parse PART 2 citations — falling back to stem-based dedup.','warn');
        }

        logged=[...new Set([...logged,...concepts.map(c=>c.name)])];
        used=[...new Set([...used,...batchUsed])];
        const batchStems=qs.map(q=>ngStem(q.text));
        stems=[...stems,...batchStems];
        let batchCited=0;
        if(allocMode&&alloc){
          // v15: count citations from Parts 3+4 only. The adapter REQUIRES every
          // allocated fact to be logged in PART 1, so scanning the whole response made
          // the coverage metric ~always 100% regardless of the actual questions.
          const mentioned=ngCitedFactIds(P.p1,P.p3,P.p4);
          const allocIds=new Set(alloc.targets.map(f=>f.id));
          for(const id of mentioned)if(allocIds.has(id)){citedAll.add(id);batchCited++;}
          const missed=alloc.targets.length-batchCited;
          owned_log(`  Coverage: ${batchCited}/${alloc.targets.length} allocated fact(s) cited${missed>0?` — ${missed} not referenced`:''}.`,missed>0?'warn':'ok');
        }

        // ── v15.7 B1c/B1d: deterministic validation, then an independent audit ──
        // The in-call gate on the DISTRIBUTION line is self-reported and unfalsifiable.
        // These two passes are the external witness: code first (free, catches the
        // self-report gap), then fresh attention on each MCQ (costs a call per item).
        let workRaw=raw;
        let wsIssues=validateNCLEXWorksheet(workRaw,size,worksheetContract);
        let wsErr=wsIssues.filter(x=>x.sev==='error').length;
        owned_log('  Worksheet check: '+wsErr+' error(s), '+(wsIssues.length-wsErr)+' warning(s).',wsErr?'err':'ok');
        for(const x of wsIssues.filter(x=>x.sev==='error').slice(0,6))owned_log('    ✕ '+x.msg,'err');
        let auditRows=[];
        const publishBatch=()=>{
          const RP=ngSplitParts(workRaw);
          const entry={n:typeof batchNum!=='undefined'?batchNum:b,raw:workRaw,...RP,concepts,qCount:qs.length,completeness:ngWorksheetCompleteness(RP,size),factIds:[...ngCitedFactIds(RP.p1,RP.p3,RP.p4)],
            wsIssues,auditRows:auditRows.map(r=>({num:r.num,status:r.status,criterion:r.criterion,detail:r.detail,warns:r.warns||[]}))};
          results=ngUpsertWorksheetBatch(results,entry);owned_setBatches(results);
        };
        publishBatch();
        if(runAudit&&!wsErr){
          // v19.0: once QuotaStop fires on an earlier batch, skip per-item audit and repair calls on remaining batches.
          if(auditInterrupted){
            owned_log('  Audit skipped for this batch: Gemini API quota was exhausted on an earlier batch.','warn');
          }else{
          const {model:aModel,level:aLevel}=cfg.forTool('itemAudit');
          const parsedItems=ngSplitNumbered(ngSplitParts(workRaw).p3).map(ngParseItem);
          const keyItems=new Map(ngSplitNumbered(ngSplitParts(workRaw).p4).map(k=>[k.num,ngParseKeyItem(k)]));
          const gate=nclexGateItems(parsedItems);
          const eligible=gate.filter(g=>g.eligible);
          const naCount=gate.length-eligible.length;
          auditRows=ngWorksheetAuditSeed(gate);publishBatch();
          if(!eligible.length){
            owned_log('  Audit skipped for this batch: no single-best-answer MCQ items ('+naCount+' N/A).','warn');
          }else{
            owned_log('  Auditing '+eligible.length+' MCQ item(s) · '+aModel+' [Thinking: '+aLevel+']'+(naCount?' · '+naCount+' N/A (rubric is MCQ-only)':''),'warn');
            let adone=0,quotaFails=0;
            try{
            await itemRunPool(eligible,AUDIT_POOL_WIDTH,async(g,_idx,poolSig)=>{
              const k=keyItems.get(g.num);
              const q={type:'MCQ',stem:g.item.stem,options:g.item.options,
                correctAnswers:(typeof ngAnswerLabels==='function'?ngAnswerLabels(k&&k.answer):[(String(k&&k.answer||'').match(/\b([A-Z])\b/)||[])[1]||''].filter(Boolean)).slice(0,1)};
              let v;
              try{
                const _aPrompt=itemBuildAuditPrompt(itemAuditPayload('',q));
                const _aSplit=typeof itemSplitAuditPrompt==='function'?itemSplitAuditPrompt(_aPrompt):{systemInstruction:undefined,userPrompt:_aPrompt};
                const out=await ownedCallGemini(cfg.apiKey,aModel,[{text:_aSplit.userPrompt}],{thinkingLevel:aLevel,signal:poolSig||ctl.signal,retries:AUDIT_RETRIES,stream:true,generationConfig:{maxOutputTokens:16384,responseMimeType:'application/json',...(typeof ITEM_AUDIT_JSON_SCHEMA==='object'?{responseJsonSchema:ITEM_AUDIT_JSON_SCHEMA}:{})},...(_aSplit.systemInstruction?{systemInstruction:_aSplit.systemInstruction}:{})});
                v=itemParseAuditVerdict(out);
              }catch(e){
                if(e.name==='AbortError')throw e;
                // v15.7: stop after two quota failures rather than grinding through every
                // remaining item. geminiRequest already backed off and retried; a further
                // 429 means the allowance is gone and each attempt costs real time.
                if(isQuotaError(e)&&++quotaFails>=2)throw Object.assign(new Error('API quota exhausted'),{name:'QuotaStop'});
                // v18.0 (review L41) + v21.6: scrub echoed API keys and AIza tokens uniformly via redactApiSecrets.
                const auditError=e.message||String(e);
                v={status:'ERROR',criterion:'',detail:typeof redactApiSecrets==='function'?redactApiSecrets(auditError,cfg.apiKey):(cfg.apiKey?auditError.split(cfg.apiKey).join('[redacted]'):auditError),warns:[],autoRepairable:false};
              }
              adone++;
              owned_log('    '+(v.status==='PASS'?'✓':v.status==='FAIL'?'✗':v.status==='REVIEW'?'?':'!')+' Q'+g.num+' '+v.status+(v.criterion?' — '+v.criterion:'')+'  ('+adone+'/'+eligible.length+')',
                v.status==='FAIL'?'err':v.status==='PASS'?'ok':'warn');
              for(const w of v.warns||[])owned_log('      ⓘ Q'+g.num+' WARN '+w.criterion+': '+w.detail,'warn');
              const completed={...g,...v};
              auditRows=[...auditRows.filter(row=>row.num!==g.num),completed];publishBatch();
              return completed;
            },ctl.signal);
            }catch(e){
              if(e.name!=='QuotaStop')throw e;
              // Every completed verdict was already published; retain N/A and completed outcomes on interruption.
              auditInterrupted=true;
              if(generatorSlot.current.current(operation))setAuditState('interrupted');
              publishBatch();
              owned_log('  ⚠ Audit stopped early — your Gemini API quota is exhausted. The worksheet itself is complete and still passed its structural checks; only the optional item review was cut short. Wait for your quota to reset, switch the "Item quality · audit" profile to Hydrogen, or turn the audit off.','err');
            }

            const fails=auditRows.filter(r=>r.status==='FAIL');
            const accuracy=fails.filter(r=>!r.autoRepairable);
            for(const r of accuracy)
              owned_log('    ⚠ Q'+r.num+' failed on answer accuracy — NOT auto-repaired. The key here is the model\'s own and there is no reference standard; check it yourself.','err');
            const repairable=fails.filter(r=>r.autoRepairable);
            if(repairable.length&&!auditInterrupted){
              owned_log('  Repairing '+repairable.length+' item(s), one round, no re-audit...','warn');
              const {model:gModel,level:gLevel}=cfg.forTool('nclexgen');
              let repairQuotaFails=0;
              // v24.0: add 2-strike quota circuit breaker & geminiHaltsBatch halt in NCLEX repair pool matching CaseStudyGenerator.
              try{
              await itemRunPool(repairable,AUDIT_POOL_WIDTH,async(r,_idx,poolSig)=>{
                try{
                  const k=keyItems.get(r.num);
                  const keyRaw=k?k.raw:'';
                  // v22.6: enable SSE streaming keep-alives on NCLEX item repair so long high-thinking repairs cannot hit non-streaming proxy timeouts.
                  const out=await ownedCallGemini(cfg.apiKey,gModel,[{text:ngBuildRepairPrompt({item:r.item,criterion:r.criterion,keyBlock:keyRaw})}],{thinkingLevel:gLevel,signal:poolSig||ctl.signal,retries:1,stream:true,generationConfig:{responseMimeType:'application/json',...(typeof NG_REPAIR_JSON_SCHEMA==='object'?{responseJsonSchema:NG_REPAIR_JSON_SCHEMA}:{})}});
                  const fixed=extractJSON(out);
                  const repairShape=ngRepairShapeIssues(fixed);if(repairShape.length)throw new Error(repairShape.map(i=>i.msg).join('; '));
                  if(fixed.options.map(o=>o.label).join('|')!==r.item.options.map(o=>o.label).join('|'))throw new Error('repair changed the original option labels');
                  // v19.0 + v24.0: strip trailing (Source: ...) from origAns before comparing to fixed.correctLabel so no-op repairs cannot bypass the guard.
                  const _normRepair=s=>String(s||'').replace(/\s+/g,' ').trim();
                  const origAns=_normRepair(((String(keyRaw||'').match(/^\s*(?:\d+[.)]\s*)?ANSWER:\s*([^\n]+)/im)||[])[1]||'').replace(/\(\s*Sources?\s*:[^)]*\)\s*$/i,''));
                  const origWhys=[...String(keyRaw||'').matchAll(/^\s*Why\s+([A-Z])\s+is\s+(?:correct|wrong|incorrect)\s*:\s*([^\n]+)$/gim)].map(m=>{const body=m[2].replace(/\(\s*Sources?\s*:[^)]*\)\s*$/i,'').trim();return m[1].toUpperCase()+':'+_normRepair(body);}).join('|');
                  const fixedWhys=fixed.rationales.map(x=>String(x.label||'').trim().toUpperCase()+':'+_normRepair(String(x.text||'').replace(/\(\s*Sources?\s*:[^)]*\)\s*$/i,''))).join('|');
                  if(_normRepair(fixed.stem)===_normRepair(r.item.stem)&&fixed.options.map(o=>_normRepair(o.text)).join('|')===r.item.options.map(o=>_normRepair(o.text)).join('|')&&_normRepair(fixed.correctLabel).toUpperCase()===origAns.toUpperCase()&&fixedWhys===origWhys)throw new Error('repair returned an unchanged item');
                  const strat=(keyRaw.match(/^\s*Strategy:[\s\S]*?(?=\n\s*Tags:|(?![\s\S]))/m)||[])[0]||'';
                  const tags=(keyRaw.match(/^\s*Tags:[^\n]*$/m)||[])[0]||'';
                  const parts=ngSplitParts(workRaw);
                  const newP3=ngSpliceBlock(parts.p3,r.num,ngRenderQuestionBlock(r.num,fixed));
                  const newP4=ngSpliceBlock(parts.p4,r.num,ngRenderKeyBlock(r.num,fixed,strat,tags));
                  if(newP3===null||newP4===null)throw new Error('could not locate the item unambiguously — worksheet left untouched');
                  // v15.17: validate the candidate before replacing a usable worksheet; failed repair keeps the original.
                  // v17.15: a repair spliced the same way as the shuffle and could write the new stem and choices over the
                  // old answer key; overlapping or missing sections now leave the worksheet untouched.
                  const candidate=ngSpliceParts(workRaw,parts,newP3,newP4);
                  if(candidate===null)throw new Error('could not locate PART 3 and PART 4 separately — worksheet left untouched');
                  if(validateNCLEXWorksheet(candidate,size,worksheetContract).some(i=>i.sev==='error'))throw new Error('repair failed the captured worksheet contract');
                  workRaw=candidate;
                  // Same honesty fix as the case generator: the stored FAIL described the
                  // pre-repair text and would otherwise persist into the audit trail export.
                  const row=auditRows.find(x=>x.num===r.num);
                  if(row){row.status='REPAIRED';row.detail='rewritten after failing; not re-audited';}
                  publishBatch();
                  owned_log('    ✓ Q'+r.num+' repaired'+(fixed.repairNote?' — '+fixed.repairNote:''),'ok');
                }catch(e){
                  if(e.name==='AbortError')throw e;
                  if(geminiHaltsBatch(e)){repairQuotaFails=2;owned_log('    ✗ Q'+r.num+' repair halted ('+(e.message||e)+') — stopping remaining repairs.','err');throw Object.assign(new Error('repair halted'),{repairStop:true});}
                  if(isQuotaError(e)){repairQuotaFails++;if(repairQuotaFails>=2){owned_log('    ✗ Q'+r.num+' repair hit quota repeatedly — stopping remaining repairs.','err');throw Object.assign(new Error('repair quota'),{repairStop:true});}}
                  owned_log('    ✗ Q'+r.num+' repair failed: '+(e.message||e)+' (original kept)','err');
                }
              },ctl.signal);
              }catch(re){if(!re?.repairStop)throw re;}
              // Re-run the deterministic pass over the spliced worksheet. Repaired items are
              // deliberately NOT re-audited: one round, and anything still failing surfaces.
              wsIssues=validateNCLEXWorksheet(workRaw,size,worksheetContract);
              wsErr=wsIssues.filter(x=>x.sev==='error').length;
              if(allocMode&&alloc){
                const RP2=ngSplitParts(workRaw),allocIds=new Set(alloc.targets.map(f=>f.id));
                for(const id of ngCitedFactIds(RP2.p1,RP2.p3,RP2.p4))if(allocIds.has(id))citedAll.add(id);
              }
              owned_log('  Re-checked after repair: '+wsErr+' error(s), '+(wsIssues.length-wsErr)+' warning(s).',wsErr?'err':'ok');
            }
          }
          }
        }else if(runAudit&&wsErr){
          const _wsErrPreview=wsIssues.filter(x=>x.sev==='error').slice(0,2).map(x=>x.msg).join('; ');
          owned_log('  ⓘ Optional AI rubric review skipped for this batch (saved API quota): deterministic check flagged '+wsErr+' structural/grounding error(s)'+(_wsErrPreview?' ('+_wsErrPreview+')':'')+'. Regenerate or check the Audit Trail tab if needed.','warn');
        }

        publishBatch();
        // v22.4 + v23.2 (#2): commit each valid batch's cited facts, covered topics, and stems incrementally so cancelled or quota-halted runs still advance topic progress and prevent future overlap.
        if(qs.length>0&&wsErr===0&&typeof onRecordUsedFacts==='function'&&current()){
          const finalRP=ngSplitParts(workRaw);
          const batchCitedIds=[...ngCitedFactIds(finalRP.p1,finalRP.p3,finalRP.p4)];
          const batchCitedSet=new Set(batchCitedIds.map(id=>String(id||'').toLowerCase()));
          const batchTopicIds=[];
          for(const g of pool){if((g.facts||[]).some(f=>f&&f.id&&batchCitedSet.has(String(f.id).toLowerCase()))){const tk=_ngPoolTk(g);if(tk&&!batchTopicIds.includes(tk))batchTopicIds.push(tk);}}
          onRecordUsedFacts({factIds:batchCitedIds,topicIds:batchTopicIds,stems:batchStems,questionDelta:qs.length,runDelta:committedRun?0:1});
          committedRun=true;
        }
        produced+=qs.length;
        owned_setTrackers(p=>p.map(t=>t.id===batchNum?{...t,status:'done',q:qs.length}:t));

        owned_log('  ✓ '+qs.length+' questions · '+concepts.length+' concepts logged ('+logged.length+' cumulative) · '+batchUsed.length+' used','ok');
        if(P.dist)owned_log('    '+P.dist);
        if(qs.length<size)owned_log('  ⓘ Batch returned '+qs.length+' of '+size+' requested — likely ran out of unused grounded concepts.','warn');

        owned_setProg((b/numBatches)*100);
        // v15.17: batch pacing must release promptly on cancellation.
        if(b<numBatches&&!ctl.signal.aborted)await _sleep(900,ctl.signal);
      }
      if(allocMode){
        const uncovered=[...allocatedAll].filter(id=>!citedAll.has(id));
        const byId=new Map();for(const g of pool)for(const f of g.facts)byId.set(f.id,{...f,condition:g.condition});
        const remainingAfter=Math.max(0,remainingPoolSize-allocatedAll.size);
        owned_setCoverage({allocated:allocatedAll.size,cited:citedAll.size,poolSize,priorExcluded:preExcludedInPool,
          uncovered:uncovered.map(id=>byId.get(id)).filter(Boolean),
          unallocated:remainingAfter,
          conceptBreakdown:ngConceptCoverage(pool,allocatedAll,citedAll)});
        owned_log(`Fact coverage: ${citedAll.size}/${allocatedAll.size} allocated fact(s) cited${preExcludedInPool?` · ${preExcludedInPool} prior excluded`:''} · ${remainingAfter} of ${poolSize} pool fact(s) still unallocated.`,uncovered.length?'warn':'ok');
      }
      // v15.14: gated on validation, not just on question count. Once a fact badge shows up
      // in the Inspector it reads as verified provenance, and the case generator already
      // refuses to register a case that failed. These two now agree.
      if(K.registerArtifact)publishArtifact('nclexQuestions',results.filter(r=>r.qCount>0&&!(r.wsIssues||[]).some(x=>x.sev==='error')).map(r=>({id:'batch-'+r.n,factIds:r.factIds||[],label:'NCLEX batch '+r.n+' ('+r.qCount+' question'+(r.qCount===1?'':'s')+')'})));
      owned_log('✅ Done — '+produced+' new question'+(produced===1?'':'s')+(appendMode?' ('+(prevQCount+produced)+' total across '+results.filter(r=>r.qCount>0).length+' batches)':' across '+results.filter(r=>r.qCount>0).length+' batches')+'. '+logged.length+' unique concepts logged.','ok');
      if(produced<targetCount)owned_log('ⓘ Produced fewer than the '+targetCount+' target. The source may not support more non-duplicate questions.','warn');
      if(generatorSlot.current.current(operation))setAuditState(runAudit?(auditInterrupted?'interrupted':'complete'):'disabled');
    }catch(e){
      // v24.0: if Batch 1+ succeeded before cancel/quota stop, still publish coverage & Fact Inspector provenance for surviving validated batches.
      if(generatorSlot.current.owns(operation)&&results.some(r=>r.qCount>0)){
        if(allocMode&&allocatedAll.size>0){
          const uncovered=[...allocatedAll].filter(id=>!citedAll.has(id));
          const byId=new Map();for(const g of pool)for(const f of g.facts)byId.set(f.id,{...f,condition:g.condition});
          const remainingAfter=Math.max(0,remainingPoolSize-allocatedAll.size);
          setCoverage({allocated:allocatedAll.size,cited:citedAll.size,poolSize,priorExcluded:preExcludedInPool,uncovered:uncovered.map(id=>byId.get(id)).filter(Boolean),unallocated:remainingAfter,conceptBreakdown:ngConceptCoverage(pool,allocatedAll,citedAll)});
        }
        if(K.registerArtifact&&currentSourceKB.current===source.sourceKB){
          K.registerArtifact('nclexQuestions',results.filter(r=>r.qCount>0&&!(r.wsIssues||[]).some(x=>x.sev==='error')).map(r=>({id:'batch-'+r.n,factIds:r.factIds||[],label:'NCLEX batch '+r.n+' ('+r.qCount+' question'+(r.qCount===1?'':'s')+')'})),{sourceKB:source.sourceKB});
        }
      }
      if(generatorSlot.current.owns(operation))setAuditState(e.name==='AbortError'?'interrupted':'failed');
      // v18.0 (review L34): Cancel aborts the run's signal and owned_log drops every line once it is aborted, so "Cancelled."
      // never appeared and a cancelled run looked complete. It is logged while this run still owns the slot.
      if(e.name==='AbortError'){if(generatorSlot.current.owns(operation))log('Cancelled.','warn');}else owned_log('Error: '+e.message,'err');
    }finally{if(generatorSlot.current.finish(operation)){setBusy(false);setAbortCtl(null);setProg(100);setLiveKB(0);}}
}

// v21.6: lifted pure Gizmo input builder and chunk runner out of GizmoImporter to keep JSX compilation under 500 KB.
// v21.10 (Phase 4): avoid nested setFiles() side effects inside setFileEntries() state updaters; callers derive files from fileEntries or pass an optional onMerged callback.
function gizmoReadUploadFiles(fl,{fileKey,setNote,setFileEntries,setFiles}){
  (async()=>{
    const picked=Array.from(fl||[]);if(!picked.length)return;
    setNote('');
    const ok=picked.filter(f=>/\.(txt|tsv|csv)$/i.test(f.name||'')),bad=picked.filter(f=>!ok.includes(f));
    if(bad.length)setNote(bad.map(f=>f.name).join(', ')+': choose an exported .txt, .tsv, or .csv Anki deck — skipped.');
    const readNew=[];
    for(const f of ok){
      if(f.size>50*1024*1024){setNote(f.name+': larger than 50 MB — skipped.');continue;}
      try{readNew.push({key:fileKey(f),file:f,name:f.name,size:f.size,text:gizmoDecodeFileBytes(await f.arrayBuffer())});}
      catch(e){setNote(f.name+': '+(e.message||String(e)));}
    }
    if(!readNew.length)return;
    setFileEntries(prev=>{const seen=new Set(prev.map(x=>x.key));return [...prev,...readNew.filter(x=>!seen.has(x.key))];});
    if(typeof setFiles==='function')setFiles(prev=>{const seen=new Set(prev.map(fileKey));return [...prev,...readNew.map(x=>x.file).filter(f=>!seen.has(fileKey(f)))];});
  })();
}
function gizmoPrepareInputWithEnv({sourceMode,liveDeck,liveTier,liveIncludeSources,fileEntries,pasted}){
    if(sourceMode==='live'){
      const r=gizmoCardsFromLiveAnki(liveDeck,{tier:liveTier,includeSources:liveIncludeSources});
      return {cards:r.cards,warnings:r.warnings,sourceLabel:'Anki tab ('+(liveTier==='all'?'all tiers':'Tier '+liveTier)+')',outBase:'latte_anki'};
    }
    const allCards=[],allWarnings=[];
    for(const entry of fileEntries){
      const parsed=gizmoParseAnkiInput(entry.text,entry.name);
      for(const c of parsed.cards)allCards.push({...c,index:allCards.length+1});
      allWarnings.push(...parsed.warnings);
    }
    if(pasted.trim()){
      const parsed=gizmoParseAnkiInput(pasted,fileEntries.length?'pasted text':'');
      for(const c of parsed.cards)allCards.push({...c,index:allCards.length+1});
      allWarnings.push(...parsed.warnings);
    }
    const outBase=fileEntries.length===1&&!pasted.trim()?fileEntries[0].name.replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9_.-]+/g,'_'):'gizmo';
    return {cards:allCards,warnings:allWarnings,sourceLabel:fileEntries.length?fileEntries.map(x=>x.name).join(', ')+(pasted.trim()?' + pasted text':''):'pasted text',outBase};
}
function gizmoRunAiConvertWithEnv({canRun,preparedInput,aiBatchSize,abortRef,setError,setLogs,setBusy,setProgress,pushLog,model,toolLevel,cfg,setResult,setChunkIdx,setCopiedChunks,cardsPerPage,setRangeStart,setRangeEnd,pagesPerChunk,result,systemInstruction,responseJsonSchema}){
  const runAiConvert=async()=>{
    if(!canRun)return;
    const inputCards=preparedInput.cards;
    const batchLen=Math.max(5,Math.min(60,aiBatchSize||GIZMO_DEFAULT_AI_BATCH));
    const totalChunks=Math.ceil(inputCards.length/batchLen);
    const ac=new AbortController();abortRef.current=ac;
    setError('');setLogs([]);setBusy(true);setProgress({current:0,total:totalChunks});
    const logLine=(msg)=>pushLog('['+new Date().toLocaleTimeString()+'] '+msg);
    logLine('Starting AI Gizmo conversion: '+inputCards.length+' card(s) across '+totalChunks+' chunk(s) ('+model+' · '+toolLevel+')');
    const converted=[],runWarnings=[...preparedInput.warnings];
    let halted=false;
    try{
      // v24.0: execute Gizmo AI conversion chunks across 2 bounded lanes via itemRunPool while preserving deterministic card ordering and partial-run survival on halting errors.
      const slices=Array.from({length:totalChunks},(_,ci)=>inputCards.slice(ci*batchLen,(ci+1)*batchLen));
      const chunkResults=new Array(totalChunks).fill(null);
      let doneChunks=0,haltedErr=null,haltedChunkIdx=-1;
      try{
        await itemRunPool(slices,2,async(slice,ci,poolSig)=>{
          const laneSig=poolSig||ac.signal;
          if(haltedErr)return;
          if(laneSig.aborted)throw new DOMException('Aborted','AbortError');
          logLine('Chunk '+(ci+1)+'/'+totalChunks+' — cards '+slice[0].index+'–'+slice[slice.length-1].index+'...');
          const payload=JSON.stringify(slice.map(c=>({index:c.index,rawFront:c.rawFront,rawBack:c.rawBack})));
          try{
            // v21.6: hoist static GIZMO_CONVERT_PROMPT into systemInstruction for Gemini implicit prefix caching, stream SSE keep-alives, and enforce JSON Schema.
            const respText=await callGemini(cfg.apiKey,model,[{text:'INPUT_CARDS:\n'+payload}],{
              thinkingLevel:toolLevel,
              signal:laneSig,
              retries:3,
              stream:true,
              systemInstruction,
              generationConfig:{responseMimeType:'application/json',responseJsonSchema,maxOutputTokens:32768}
            });
            if(laneSig.aborted)throw new DOMException('Aborted','AbortError');
            const parsed=extractJSON(respText);
            const reconciled=gizmoReconcileChunk(slice,parsed);
            chunkResults[ci]={cards:reconciled.cards,warnings:reconciled.warnings};
            logLine('Chunk '+(ci+1)+'/'+totalChunks+' complete — '+reconciled.cards.length+' card(s)'+(reconciled.repairedCount?' ('+reconciled.repairedCount+' verified/repaired in code)':'')+'.');
          }catch(chunkErr){
            if(chunkErr?.name==='AbortError'||ac.signal.aborted)throw chunkErr;
            if(geminiHaltsBatch(chunkErr)){
              haltedErr=chunkErr;haltedChunkIdx=ci;
              throw chunkErr;
            }
            // Non-halting JSON/truncation error on one chunk: preserve deterministic verbatim output for this chunk rather than losing student cards.
            const fallbackCards=slice.map(src=>{const d=gizmoDeterministicCard(src);return {index:src.index,lineNumber:src.lineNumber,front:d.front,back:d.back,blankCount:d.blankCount};});
            const warnMsg='Chunk '+(ci+1)+'/'+totalChunks+' AI response failed ('+(chunkErr.message||String(chunkErr))+'); preserved deterministic verbatim formatting for cards '+slice[0].index+'–'+slice[slice.length-1].index+'.';
            chunkResults[ci]={cards:fallbackCards,warnings:[warnMsg]};
            logLine('⚠ '+warnMsg);
          }finally{
            doneChunks++;
            setProgress({current:doneChunks,total:totalChunks});
          }
        },ac.signal);
      }catch(poolErr){
        if(poolErr?.name==='AbortError'||ac.signal.aborted)throw poolErr;
        if(!haltedErr&&geminiHaltsBatch(poolErr))haltedErr=poolErr;
        if(!haltedErr)throw poolErr;
      }
      let completedChunks=0;
      for(let ci=0;ci<totalChunks;ci++){
        const cr=chunkResults[ci];
        if(!cr)continue;
        converted.push(...cr.cards);
        runWarnings.push(...cr.warnings);
        completedChunks++;
      }
      if(haltedErr){
        halted=true;
        const msg='Halted on chunk '+((haltedChunkIdx>=0?haltedChunkIdx:completedChunks)+1)+'/'+totalChunks+': '+(haltedErr.message||String(haltedErr));
        logLine('⚠ '+msg);
        if(!converted.length)throw haltedErr;
        runWarnings.push(msg+' — showing '+converted.length+' completed card(s) from '+completedChunks+' completed chunk(s).');
      }
      const totalBlanks=converted.reduce((s,c)=>s+(c.blankCount||0),0);
      const outName=(preparedInput.outBase||'gizmo')+'_gizmo.txt';
      setResult({cards:converted,warnings:runWarnings,totalBlanks,sourceLabel:preparedInput.sourceLabel,outName,halted,model,level:toolLevel});
      setChunkIdx(0);setCopiedChunks(new Set());
      const nextPages=gizmoPaginateCards(converted,{cardsPerPage});
      setRangeStart(1);setRangeEnd(Math.max(1,Math.min(nextPages.length,pagesPerChunk)));
      logLine((halted?'Partial run saved: ':'Done: ')+converted.length+' card(s), '+totalBlanks+' [blank] target(s).');
    }catch(e){
      if(e?.name==='AbortError'||ac.signal.aborted){
        logLine('Cancelled.');
        if(!result)setError('Conversion cancelled.');
      }else{
        setError(e.message||String(e));
        logLine('❌ '+(e.message||String(e)));
      }
    }finally{
      if(abortRef.current===ac)abortRef.current=null;
      setBusy(false);
    }
  };
  return runAiConvert();
}

// ── Native print-to-PDF (replaces html2pdf canvas rasterization) ──
// Renders real text into a paginated document and hands it to the browser's
// print engine. Output is selectable/searchable, tables repeat their headers
// across pages, and there is no canvas size ceiling on long guides.
function escHtml(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

function buildPrintDoc(mdContent,title,subtitle){
  const today=new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  const safeTitle=escHtml(title||'Study Guide');
  const safeSub=escHtml(subtitle||'');
  const fileTitle=(title||'export').replace(/[^a-zA-Z0-9]/g,'-')+(subtitle?'-'+subtitle.replace(/[^a-zA-Z0-9]/g,'-'):'');
  const body=mdToSafeHtml(mdContent);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
<title>${escHtml(fileTitle.replace(/-+/g,'-').replace(/^-|-$/g,'')||'export')}</title>
<style>
/* ── Page geometry ── */
@page{size:letter;margin:0.55in 0.5in 0.6in;}

/* ── Base type ── */
*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box;}
html,body{margin:0;padding:0;}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
     font-size:10.5pt;line-height:1.45;color:#14161f;background:#fff;}
.sheet{max-width:7.5in;margin:0 auto;}

/* ── Document header ── */
.doc-head{border-bottom:3pt solid #0f3460;padding-bottom:8pt;margin-bottom:16pt;}
.doc-title{font-size:20pt;font-weight:800;color:#12203a;letter-spacing:-0.4pt;line-height:1.15;}
.doc-sub{font-size:11pt;color:#3a4a63;margin-top:3pt;}
.doc-date{font-size:8pt;color:#7a8598;margin-top:6pt;letter-spacing:0.5pt;text-transform:uppercase;}

/* ── Headings: never strand a heading at the foot of a page ── */
h1,h2,h3,h4,h5,h6{break-after:avoid;page-break-after:avoid;break-inside:avoid;page-break-inside:avoid;}
h1{font-size:15pt;font-weight:800;color:#12203a;margin:20pt 0 7pt;padding-bottom:4pt;border-bottom:2pt solid #0f3460;}
h2{font-size:12.5pt;font-weight:700;color:#0f3460;margin:16pt 0 6pt;padding:4pt 7pt;background:#eef2fb;border-left:3pt solid #0f3460;}
h3{font-size:11pt;font-weight:700;color:#b32a45;margin:12pt 0 4pt;}
h4{font-size:10pt;font-weight:700;color:#16213e;margin:9pt 0 3pt;text-transform:uppercase;letter-spacing:0.3pt;}
h5,h6{font-size:10pt;font-weight:600;color:#33405c;margin:8pt 0 3pt;}

/* Explicit page break, emitted before an answer key so it never shares a sheet with the
   questions. Scoped to the marker, so ordinary h2 section headings still flow normally. */
.pagebreak{break-before:page;page-break-before:always;height:0;margin:0;padding:0;border:0;}

/* Optional: start every condition on a fresh page — uncomment to enable
h2{break-before:page;page-break-before:always;}
.sheet h2:first-of-type{break-before:auto;page-break-before:auto;} */

/* ── Body copy ── */
p{margin:4pt 0;orphans:2;widows:2;}
ul,ol{margin:4pt 0 7pt;padding-left:17pt;}
li{margin-bottom:2pt;break-inside:avoid;page-break-inside:avoid;orphans:2;widows:2;}
li>ul,li>ol{margin:2pt 0 2pt;}
strong,b{color:#0f3460;font-weight:700;}
em{color:#33405c;}
a{color:#14161f;text-decoration:none;}
hr{border:0;border-top:1pt solid #d8dde8;margin:14pt 0;}

/* ── Tables: flow across pages, repeat the header row, never overflow ── */
table{width:100%;border-collapse:collapse;margin:8pt 0 11pt;font-size:9pt;
      break-inside:auto;page-break-inside:auto;table-layout:auto;}
thead{display:table-header-group;}
tfoot{display:table-footer-group;}
tr{break-inside:avoid;page-break-inside:avoid;}
th{background:#e8ecf7;color:#12203a;text-align:left;font-weight:700;font-size:8.5pt;
   letter-spacing:0.2pt;padding:4.5pt 5pt;border-bottom:1.5pt solid #0f3460;}
td{padding:4pt 5pt;border-bottom:0.75pt solid #d5dae6;vertical-align:top;
   overflow-wrap:anywhere;word-break:break-word;}
tbody tr:nth-child(even){background:#f7f9fd;}

/* ── Callouts ── */
blockquote{margin:8pt 0;padding:6pt 10pt;background:#fdf3f4;border-left:3pt solid #b32a45;
           font-size:10pt;break-inside:avoid;page-break-inside:avoid;}
blockquote p{margin:2pt 0;}

/* ── Code ── */
code{font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;font-size:9pt;
     background:#f0f1f6;padding:0.5pt 2.5pt;border-radius:2pt;}
pre{background:#f4f5fa;border:0.75pt solid #dfe3ee;padding:7pt;border-radius:3pt;font-size:8.5pt;
    white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid;}
pre code{background:none;padding:0;}
img{max-width:100%;height:auto;}

/* ── Screen-only preview chrome ── */
.toolbar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;gap:10px;
         padding:11px 16px;margin:0 0 22px;background:#12203a;color:#fff;
         font-size:12.5px;box-shadow:0 2px 10px rgba(0,0,0,0.18);}
.toolbar button{font:inherit;font-weight:700;cursor:pointer;padding:7px 15px;border:0;border-radius:6px;
                background:#4a7ff7;color:#fff;}
.toolbar button:hover{background:#3a6ce4;}
.toolbar .hint{opacity:0.72;font-size:11.5px;line-height:1.35;}
@media screen{
  /* v18.0 (review L44): links matched body text in the preview, so a retained source link was invisible. They are underlined on screen; print keeps plain text. */
  a{text-decoration:underline;}
  body{background:#e9ecf3;padding-bottom:40px;}
  .sheet{background:#fff;max-width:8.5in;margin:0 auto;padding:0.5in 0.6in 0.7in;
         box-shadow:0 1px 14px rgba(20,30,60,0.14);}
}
@media print{
  .toolbar{display:none !important;}
  body{background:#fff;padding:0;}
  .sheet{max-width:none;margin:0;padding:0;box-shadow:none;}
}
</style></head>
<body>
<div class="toolbar no-print">
  <button id="lp-print" type="button">Print / Save as PDF</button>
  <span class="hint">In the print dialog choose <b>Destination &rarr; Save as PDF</b>. Tick <b>Background graphics</b> to keep the colored table headers.</span>
</div>
<div class="sheet">
  <header class="doc-head">
    <div class="doc-title">${safeTitle}</div>
    ${safeSub?`<div class="doc-sub">${safeSub}</div>`:''}
    <div class="doc-date">Generated ${escHtml(today)}</div>
  </header>
  ${body}
</div>
</body></html>`;
}

// Fallback when a popup blocker eats the preview window: print from a hidden iframe.
function printViaIframe(html){
  const frame=document.createElement('iframe');
  frame.setAttribute('aria-hidden','true');
  // v15.17: the fallback needs parent DOM access and print dialogs, but never frame scripts.
  frame.setAttribute('sandbox','allow-same-origin allow-modals');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:8.5in;height:11in;border:0;';
  frame.onload=()=>{
    // Remove as soon as the print dialog closes, with a 3-minute safety ceiling so slow Save-as-PDF dialogs never lose the frame mid-preview.
    let gone=false;
    const cleanup=()=>{if(gone)return;gone=true;try{frame.remove();}catch(e){}};
    try{frame.contentWindow.addEventListener('afterprint',cleanup,{once:true});}catch(e){}
    try{frame.contentWindow.focus();frame.contentWindow.print();}catch(e){console.error('Print failed',e);}
    setTimeout(cleanup,180000);
  };
  frame.srcdoc=html;
  document.body.appendChild(frame);
}

function exportAsPdf(mdContent,title,subtitle){
  if(!mdContent||!mdContent.trim()){alert('Nothing to export yet.');return;}
  const html=buildPrintDoc(mdContent,title,subtitle);
  let win=null,winDoc=null;
  // v15.3: belt-and-suspenders. Same-origin about:blank cannot throw on .document access
  // (COOP governs cross-origin), but the read is wrapped so any exotic blocker/embedding
  // environment falls back to iframe printing instead of dying mid-export.
  // v16.7: retained external links may navigate the preview; their destination must have no opener.
  // v20.2: clear cloned sessionStorage on the child about:blank tab immediately so suite_key is never retained in print tabs.
  try{win=window.open('','_blank');if(win){win.opener=null;try{win.sessionStorage?.clear();}catch(e){}}winDoc=win?win.document:null;}catch(e){win=null;winDoc=null;}
  if(!win||!winDoc){printViaIframe(html);return;}
  // v19.0 + v20.2 + v21.10 (Phase 4 H21.7) + v22.6: replace document.write() with DOMParser + importNode/replaceChild (falling back to printViaIframe), keeping single opener #lp-print listener.
  try{
    const Parser=typeof DOMParser==='function'?DOMParser:(win&&typeof win.DOMParser==='function'?win.DOMParser:(typeof window!=='undefined'&&typeof window.DOMParser==='function'?window.DOMParser:null));
    if(!Parser||typeof win.document.importNode!=='function'||typeof win.document.replaceChild!=='function'||!win.document.documentElement)throw new Error('DOM print transfer unavailable');
    const parsed=new Parser().parseFromString(html,'text/html');
    if(!parsed||!parsed.documentElement)throw new Error('DOMParser returned empty document');
    win.document.replaceChild(win.document.importNode(parsed.documentElement,true),win.document.documentElement);
    if(typeof win.addEventListener==='function'){win.addEventListener('click',ev=>{if(ev?.target?.id==='lp-print'||ev?.target?.closest?.('#lp-print'))win.print();});}
    else{const btn=win.document.getElementById('lp-print');if(btn)btn.onclick=()=>win.print();}
  }
  catch(e){try{win.close();}catch(err){}printViaIframe(html);return;}
  const fire=()=>{
    try{
      win.focus();
      win.print();
    }catch(e){console.error('Print failed',e);}
  };
  // Long guides need a beat to lay out before the print engine measures pages.
  if(win.document.readyState==='complete')setTimeout(fire,350);
  else win.addEventListener('load',()=>setTimeout(fire,350),{once:true});
}

/* ── COURSE ANALYZER PURE HELPERS (v21.9) ── */
const COURSE_ANALYZER_SAFETY_BULLET='All source-stated medication doses, routes, hold parameters, antidotes, critical lab thresholds, and safety/contraindication alerts';
const COURSE_ANALYZER_RETENTION_FOOTER='Preserve all source-stated clinical facts, pathophysiology bridges, tables, boxed alerts, numeric cutoffs, and nursing rationales in full; use the notes above only to highlight emphasis, contrasts, and exam traps, never to omit or demote other clinical content.';
const COURSE_ANALYZER_FILE_ROLES=[
  ['syllabus','Syllabus / Schedule'],
  ['lecture','Lecture Slides'],
  ['blueprint','Blueprint / Guide'],
];
// v21.10: 1-click multi-toggle exam presets synchronized with #ca-exam plus automatic unit-vs-comprehensive tailoring lens.
const COURSE_ANALYZER_EXAM_PRESETS=['Exam 1','Exam 2','Exam 3','Exam 4','Final Exam','HESI Specialty','HESI Comprehensive','ATI / NCLEX Review'];
function caSplitExamTargets(raw){
  return String(raw||'').split(/\s*(?:\+|,|;|\band\b)\s*/i).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
}
function caHasExamPreset(raw,preset){
  const k=String(preset||'').replace(/\s+/g,' ').trim().toLowerCase();
  return k?caSplitExamTargets(raw).some(t=>t.toLowerCase()===k):false;
}
function caToggleExamPreset(raw,preset){
  const p=String(preset||'').replace(/\s+/g,' ').trim();
  if(!p)return String(raw||'').trim();
  const k=p.toLowerCase(),cur=caSplitExamTargets(raw);
  const next=cur.some(t=>t.toLowerCase()===k)?cur.filter(t=>t.toLowerCase()!==k):[...cur,p];
  return next.join(' + ');
}
function caBuildExamTailoringHint(examText){
  const s=String(examText||'').trim();
  if(!s)return'';
  const hasUnit=/\b(?:exam\s*\d+|unit\s*\d+|module\s*\d+|quiz\s*\d*|midterm)\b/i.test(s);
  const hasComp=/\b(?:hesi|comprehensive|exit|final|ati|nclex|proctored|predictor)\b/i.test(s);
  if(hasUnit&&hasComp)return'EXAM TAILORING LENS (COMBINED UNIT + STANDARDIZED/COMPREHENSIVE): Keep topic boundaries strictly aligned to the specified unit exam syllabus dates and lecture decks, AND inside Additional Context explicitly elevate HESI/standardized-exam cross-concept synthesis, ABC/Maslow/safety priority rules, delegation/scope boundaries, and twin-diagnosis or medication hold-triangle traps.';
  if(hasComp)return'EXAM TAILORING LENS (COMPREHENSIVE / STANDARDIZED EXAM): Synthesize across all uploaded units/decks to emphasize high-yield cross-concept connections, ABC/Maslow/safety priority rules, RN delegation/scope, never-click contraindications, and HESI/ATI-style twin-diagnosis and medication hold-triangle traps without dropping unit-specific cutoffs or pathophysiology bridges.';
  if(hasUnit)return'EXAM TAILORING LENS (UNIT EXAM): Scope strictly to the target unit exam syllabus boundaries, SLOs, and professor-emphasized slide decks without bleeding into later exams, while preserving all secondary slide meds, labs, scales, and pathophysiology bridges for this unit.';
  return'';
}
// v21.9: Conservative-retention Nursing Course Analyzer prompt (tunable, documented in Prompts.md).
const COURSE_ANALYZER_PROMPT=`You are an expert nursing curriculum analyst specializing in concept-based nursing curricula, clinical reasoning, and exam-aligned study preparation.
Analyze ONLY the uploaded curriculum materials for the ONE target COURSE and EXAM specified by the user and return a single valid JSON object matching the required schema (no markdown fence, no commentary outside JSON).

SOURCE HIERARCHY:
1. Primary — Syllabus & Student Learning Outcomes (SLOs): course objectives, SLOs, exam coverage and boundaries, required overarching nursing concepts, and course structure. Do NOT assume a lecture held on an exam date belongs to that exam unless the schedule confirms it.
2. Secondary — Lecture PowerPoints & PDFs: instructor emphasis, slide objectives, concepts, exemplars, pathophysiology mechanisms (Patho), unified bedside cues/hallmark signs/physical exam findings/clinical scales (Look), labs/diagnostics/imaging/formulas/cutoffs (Analyze), bedside nursing interventions/medications/doses/routes/hold parameters/antidotes/pre- and post-procedure safety checks (Treat), patient/discharge teaching/call-provider triggers/therapeutic vs. deteriorating trajectories (Educate / Evaluate), and professor-signaled exam traps (bold/colored callouts, bedside-first vs. ordered-escalation sequences, medication hold triangles, trend-slope or pseudo-improvement cues, never-click errors, and contrasting twin condition pairs).
3. Optional — Exam Blueprints, Instructor Study Guides, and User Notes: refine scope, priorities, and exam expectations.

CONSERVATIVE RETENTION PRINCIPLE (ZERO OVER-PRUNING):
- Never invent or expand the curriculum using outside nursing knowledge, unuploaded textbooks, or generic NCLEX trivia.
- Never over-prune, summarize away, or drop secondary slide concepts, medications, labs, bedside scales, boxed callouts, or pathophysiology bridges. Favor complete, faithful capture over aggressive compression.
- NEVER emit "DROP background anatomy", "omit low-yield physiology", "only extract...", or "slide-only — ignore textbooks" instructions (the Study Suite enforces source-only grounding via verbatim quotes and separates RN Core vs. NP Bridge books via Step 01 per-file Source Role checkboxes).

OUTPUT FIELD RULES:
1. "overarchingConcepts": Array of the unit's overarching physiological/nursing concept names (e.g., ["Perfusion", "Gas Exchange", "Fluid & Electrolyte Balance"]) so Step 01 activates Concept-Based Curriculum structure.
2. "outcomes": Array of clean, measurable learning outcomes preserving explicit syllabus SLOs and lecture objectives faithfully (keep secondary objectives and pathophysiology bridges intact). Tag explicit safety, first-action, or differentiation SLOs with "[Priority / Safety]" where supported by the source without asking to drop lower-tier facts.
3. "pointGroups": Array of {"concept": "<Concept Name>", "points": ["<atomic clinical topic>", ...]}.
   - Group atomic clinical topics strictly under overarching concept headers — NEVER split Points into per-disease P-LATE subheadings ("Patho", "Look", "Analyze", "Treat", "Educate"), so downstream Point-ID anchors (P1, P2, ...) stay clean without split-anchor collisions.
   - Keep 1 concise topic bullet per clinical exemplar, contrasting pair, drug class, diagnostic/lab cluster, or high-alert protocol, preserving slide terminology across all P-LATEEE pillars (cues, scales, diagnostics, meds/holds/antidotes, teaching, trajectory trends). Do not write long explanatory paragraphs.
4. "additionalContext": Array of strictly ADDITIVE guidance bullets complementing Outcomes and Points without repeating them:
   - Instructor emphasis and expected depth of Patho -> Look -> Analyze -> Treat -> Educate/Evaluate connections.
   - Professor-emphasized contrasting pairs (twin-cue / twin-rx-opposite) to keep co-located and contrasted.
   - Slide-signaled exam traps (bedside-first vs. ordered-escalation, hold triangles, trend-slope, pseudo-improvement, never-click distractors).
   - Non-destructive exam boundary notes (which decks/chapters belong to this exam).
5. "coverageReport": Concise source verification object listing "materialsAnalyzed" (filenames and slide/page counts), "majorConceptsCovered", "missingOrUnreadable", "uncertainOrDiscrepancies" (syllabus vs. slide mismatches or uncertain exam dates), and "sourceVerification" (specific slides/syllabus sections supporting major topics, distinguishing explicit objectives from inferred ones).`;

const COURSE_ANALYZER_JSON_SCHEMA={
  type:'object',
  properties:{
    course:{type:'string'},
    exam:{type:'string'},
    overarchingConcepts:{type:'array',items:{type:'string'}},
    outcomes:{type:'array',items:{type:'string'}},
    pointGroups:{
      type:'array',
      items:{
        type:'object',
        properties:{
          concept:{type:'string'},
          points:{type:'array',items:{type:'string'}}
        },
        required:['concept','points']
      }
    },
    additionalContext:{type:'array',items:{type:'string'}},
    coverageReport:{
      type:'object',
      properties:{
        materialsAnalyzed:{type:'array',items:{type:'string'}},
        majorConceptsCovered:{type:'array',items:{type:'string'}},
        missingOrUnreadable:{type:'array',items:{type:'string'}},
        uncertainOrDiscrepancies:{type:'array',items:{type:'string'}},
        sourceVerification:{type:'array',items:{type:'string'}}
      },
      required:['materialsAnalyzed','majorConceptsCovered','missingOrUnreadable','uncertainOrDiscrepancies','sourceVerification']
    }
  },
  required:['course','exam','overarchingConcepts','outcomes','pointGroups','additionalContext','coverageReport']
};

function caInferFileRole(filename){
  const n=String(filename||'').toLowerCase();
  if(/(?:^|[^a-z0-9])(?:syllabus|syllabi|course[\s_-]*(?:outline|calendar|schedule|overview)|class[\s_-]*schedule|calendar|topical[\s_-]*outline)(?:[^a-z0-9]|$)/i.test(n))return 'syllabus';
  if(/(?:^|[^a-z0-9])(?:blueprint|study[\s_-]*guide|exam[\s_-]*guide|objectives?|slo|rubric|review[\s_-]*sheet|test[\s_-]*plan)(?:[^a-z0-9]|$)/i.test(n))return 'blueprint';
  return 'lecture';
}
function caDefaultCarryToKb(role){return role==='lecture';}
function caCleanList(arr){
  const seen=new Set(),out=[];
  for(const raw of Array.isArray(arr)?arr:[]){
    const s=String(raw||'').replace(/\s+/g,' ').trim();
    if(!s)continue;
    const k=s.toLowerCase();
    if(seen.has(k))continue;
    seen.add(k);out.push(s);
  }
  return out;
}
function caNormalizeAnalysis(raw,fallbackCourse='',fallbackExam=''){
  const src=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const course=String(src.course||fallbackCourse||'').replace(/\s+/g,' ').trim();
  const exam=String(src.exam||fallbackExam||'').replace(/\s+/g,' ').trim();
  const conceptArr=caCleanList(src.overarchingConcepts);
  const rawOutcomes=caCleanList((Array.isArray(src.outcomes)?src.outcomes:[]).map(x=>String(x||'').replace(/^\s*(?:\d+[.)]|[-*•])\s*/,'').trim()));
  const outcomesText=rawOutcomes.map((o,i)=>`${i+1}. ${o}`).join('\n');
  const groups=[];
  const groupByKey=new Map();
  for(const g of Array.isArray(src.pointGroups)?src.pointGroups:[]){
    if(!g||typeof g!=='object')continue;
    const cname=String(g.concept||'').replace(/^#+\s*/,'').replace(/\*\*/g,'').replace(/:+$/,'').replace(/\s+/g,' ').trim()||'General Concepts';
    const ckey=cname.toLowerCase();
    if(ckey==='safety & high-alert catch-all'||ckey==='safety catch-all')continue;
    let slot=groupByKey.get(ckey);
    if(!slot){slot={concept:cname,points:[],seen:new Set()};groupByKey.set(ckey,slot);groups.push(slot);}
    for(const rp of Array.isArray(g.points)?g.points:[]){
      const pt=String(rp||'').replace(/^\s*(?:[-*•]+|\d+[.)]|P\d+[\s:—-]+)\s*/i,'').replace(/\s+/g,' ').trim();
      if(!pt)continue;
      const pk=pt.toLowerCase();
      if(pk===COURSE_ANALYZER_SAFETY_BULLET.toLowerCase()||slot.seen.has(pk))continue;
      slot.seen.add(pk);slot.points.push(pt);
    }
  }
  const nonEmptyGroups=groups.filter(g=>g.points.length>0);
  if(!conceptArr.length&&nonEmptyGroups.length){
    for(const g of nonEmptyGroups)if(g.concept!=='General Concepts')conceptArr.push(g.concept);
  }
  const pointBlocks=nonEmptyGroups.map(g=>`## ${g.concept}\n`+g.points.map(p=>`- ${p}`).join('\n'));
  pointBlocks.push(`## Safety & High-Alert Catch-All\n- ${COURSE_ANALYZER_SAFETY_BULLET}`);
  const pointsText=pointBlocks.join('\n\n');
  const rawExtra=caCleanList((Array.isArray(src.additionalContext)?src.additionalContext:[]).map(x=>String(x||'').replace(/^\s*[-*•]+\s*/,'').trim()))
    .filter(x=>x.toLowerCase()!==COURSE_ANALYZER_RETENTION_FOOTER.toLowerCase());
  rawExtra.push(COURSE_ANALYZER_RETENTION_FOOTER);
  const additionalContextText=rawExtra.map(x=>`- ${x}`).join('\n');
  const covSrc=src.coverageReport&&typeof src.coverageReport==='object'?src.coverageReport:{};
  const coverageReport={
    materialsAnalyzed:caCleanList(covSrc.materialsAnalyzed),
    majorConceptsCovered:caCleanList(covSrc.majorConceptsCovered),
    missingOrUnreadable:caCleanList(covSrc.missingOrUnreadable),
    uncertainOrDiscrepancies:caCleanList(covSrc.uncertainOrDiscrepancies),
    sourceVerification:caCleanList(covSrc.sourceVerification)
  };
  return{
    course,exam,
    concepts:conceptArr.join(', '),
    overarchingConcepts:conceptArr,
    outcomes:outcomesText,
    points:pointsText,
    additionalContext:additionalContextText,
    pointGroups:nonEmptyGroups.map(g=>({concept:g.concept,points:g.points})),
    coverageReport
  };
}
function caMergeAnalysisParts(parts,course='',exam=''){
  const merged={
    course,exam,
    overarchingConcepts:[],
    outcomes:[],
    pointGroups:[],
    additionalContext:[],
    coverageReport:{materialsAnalyzed:[],majorConceptsCovered:[],missingOrUnreadable:[],uncertainOrDiscrepancies:[],sourceVerification:[]}
  };
  for(const p of Array.isArray(parts)?parts:[]){
    if(!p||typeof p!=='object')continue;
    if(!merged.course&&p.course)merged.course=p.course;
    if(!merged.exam&&p.exam)merged.exam=p.exam;
    if(Array.isArray(p.overarchingConcepts))merged.overarchingConcepts.push(...p.overarchingConcepts);
    if(Array.isArray(p.outcomes))merged.outcomes.push(...p.outcomes);
    if(Array.isArray(p.pointGroups))merged.pointGroups.push(...p.pointGroups);
    if(Array.isArray(p.additionalContext))merged.additionalContext.push(...p.additionalContext);
    const cov=p.coverageReport&&typeof p.coverageReport==='object'?p.coverageReport:{};
    for(const k of Object.keys(merged.coverageReport)){
      if(Array.isArray(cov[k]))merged.coverageReport[k].push(...cov[k]);
    }
  }
  return caNormalizeAnalysis(merged,course,exam);
}
function caFormatCoverageMarkdown(cov){
  const c=cov||{};
  const bullets=arr=>(Array.isArray(arr)&&arr.length?arr.map(x=>`- ${x}`).join('\n'):'- None reported');
  return [
    '## Source Coverage Report',
    '',
    '### Materials Analyzed',
    bullets(c.materialsAnalyzed),
    '',
    '### Coverage',
    '**Major Concepts Covered:**',
    bullets(c.majorConceptsCovered),
    '',
    '**Missing or Unreadable Material:**',
    bullets(c.missingOrUnreadable),
    '',
    '**Uncertain Exam Assignments or Discrepancies:**',
    bullets(c.uncertainOrDiscrepancies),
    '',
    '### Source Verification',
    bullets(c.sourceVerification)
  ].join('\n');
}
function caFormatAllMarkdown(res){
  const r=res||{};
  const header=[r.course,r.exam].filter(Boolean).join(' — ')||'Exam Curriculum Brief';
  return [
    `# ${header}`,
    '',
    '> **Suite Settings Reminder:** Focus Mode: Prioritize (NOT Scope) · Preserve Tier 1 safety floor: ON · Auto-detect overarching concepts: ON · Map HESI/ATI Exam Traps: ON · Second-pass omission audit: ON · Set RN Core vs. NP Bridge via Step 01 per-file Source Roles.',
    '',
    '## OVERARCHING CONCEPTS',
    r.concepts||'(none)',
    '',
    '## OUTCOMES',
    r.outcomes||'(none)',
    '',
    '## POINTS',
    r.points||'(none)',
    '',
    '## ADDITIONAL CONTEXT',
    r.additionalContext||'(none)',
    '',
    '---',
    '',
    caFormatCoverageMarkdown(r.coverageReport)
  ].join('\n');
}
function caBuildKbHandoff(res,selectedFiles=[]){
  const r=res||{};
  return{
    course:String(r.course||'').trim(),
    exam:String(r.exam||'').trim(),
    concepts:String(r.concepts||'').trim(),
    outcomes:String(r.outcomes||'').trim(),
    points:String(r.points||'').trim(),
    additionalContext:String(r.additionalContext||'').trim(),
    files:Array.isArray(selectedFiles)?selectedFiles.filter(Boolean):[],
    pointCount:typeof parseAndNumberPoints==='function'?parseAndNumberPoints(r.points||'').length:0
  };
}
async function caReadSourceFile(file,role='lecture',{signal,onProgress}={}){
  const ext=getExt(file.name||'');
  if(ext==='txt'||ext==='md'||ext==='markdown'){
    // v21.10 (Phase 4 H21.6): enforce 50 MB text intake ceiling before reading into RAM.
    if(Number.isFinite(file.size)&&file.size>50*1024*1024)throw new Error((file.name||'Text file')+' exceeds the 50 MB text limit.');
    const text=String(await file.text()||'').trim();
    const lines=text?text.split(/\r?\n/).length:0;
    return{name:file.name,role,ext,unitLabel:'lines',unitCount:lines,units:[{kind:'text',n:1,text}],text,warning:text?'':'file is empty'};
  }
  const isPdf=ext==='pdf'||file.type==='application/pdf';
  try{
    const units=await kbSourceUnits(file,{signal,onProgress});
    const kind=units[0]?.kind||(ext==='pptx'?'slide':'page');
    const text=units.map(u=>u.text).join('\n');
    const warn=!text.trim()?'no readable text layer (may be scanned/image-only)':(isPdf&&units.length>0&&text.length/units.length<100?'very low text density — may be a scanned PDF':'');
    return{name:file.name,role,ext,unitLabel:kind==='slide'?'slides':'pages',unitCount:units.length,units,text,warning:warn};
  }finally{
    if(isPdf&&typeof destroyPdfDoc==='function')destroyPdfDoc(file);
  }
}
function caSegmentMaterials(docs,maxChars=160000){
  const anchors=docs.filter(d=>d.role==='syllabus'||d.role==='blueprint');
  const lectures=docs.filter(d=>d.role!=='syllabus'&&d.role!=='blueprint');
  const fmtDoc=(d,body)=>`=== ${d.role.toUpperCase()} FILE: ${d.name} (${d.unitCount} ${d.unitLabel}) ===\n${body}`;
  const anchorText=anchors.map(d=>fmtDoc(d,d.text)).join('\n\n');
  const fullLectureText=lectures.map(d=>fmtDoc(d,d.text)).join('\n\n');
  const combined=[anchorText,fullLectureText].filter(Boolean).join('\n\n');
  if(combined.length<=maxChars)return[{label:'Full curriculum packet',text:combined,files:docs.map(d=>`${d.name} (${d.unitCount} ${d.unitLabel})`)}];
  // v21.10 (Phase 4 H21.6): segment oversized syllabus/blueprint-only packets cleanly instead of bypassing maxChars when !lectures.length.
  if(!lectures.length){
    const segBudget=Math.max(4000,maxChars-2000),segs=[];
    let cur=[],curLen=0,curFiles=new Set();
    const flush=()=>{if(!cur.length)return;segs.push({label:`Segment ${segs.length+1}`,text:cur.join('\n\n'),files:[...curFiles]});cur=[];curLen=0;curFiles=new Set();};
    for(const d of anchors){
      const ul=String(d.unitLabel||'units'),uc=d.unitCount||1;
      const rawUnits=Array.isArray(d.units)&&d.units.length?d.units:[{kind:'unit',n:1,text:d.text}];
      const chunks=[];
      for(const u of rawUnits){
        const ut=String(u.text||'');
        if(ut.length<=segBudget){chunks.push({n:u.n||1,text:ut});continue;}
        for(let off=0;off<ut.length;off+=segBudget)chunks.push({n:u.n||1,text:ut.slice(off,off+segBudget)});
      }
      let buf=[],bufLen=0,startN=chunks[0]?.n||1,lastN=startN;
      const pushBuf=()=>{
        if(!buf.length)return;
        const range=startN===lastN?`${ul.slice(0,-1)} ${startN}`:`${ul} ${startN}-${lastN}`;
        const block=`=== ${d.role.toUpperCase()} FILE: ${d.name} (${range} of ${uc}) ===\n${buf.join('\n')}`;
        if(cur.length&&curLen+block.length>segBudget)flush();
        cur.push(block);curLen+=block.length;curFiles.add(`${d.name} (${range})`);
        buf=[];bufLen=0;
      };
      for(const c of chunks){if(buf.length&&bufLen+c.text.length>segBudget){pushBuf();startN=c.n;}buf.push(c.text);bufLen+=c.text.length;lastN=c.n;}
      pushBuf();
    }
    flush();
    return segs.length?segs:[{label:'Full curriculum packet',text:combined.slice(0,maxChars),files:docs.map(d=>`${d.name} (${d.unitCount||1} ${d.unitLabel||'units'})`)}];
  }
  const anchorBudget=Math.min(anchorText.length,Math.floor(maxChars*0.45));
  const clippedAnchor=anchorText.length>anchorBudget?anchorText.slice(0,anchorBudget)+'\n...[syllabus/blueprint truncated for segment context]':anchorText;
  const segBudget=Math.max(30000,maxChars-clippedAnchor.length-4000);
  const segs=[];let cur=[],curLen=0,curFiles=new Set();
  const flush=()=>{
    if(!cur.length)return;
    segs.push({label:`Segment ${segs.length+1}`,text:[clippedAnchor,...cur].filter(Boolean).join('\n\n'),files:[...anchors.map(d=>`${d.name} (${d.unitCount} ${d.unitLabel})`),...curFiles]});
    cur=[];curLen=0;curFiles=new Set();
  };
  for(const d of lectures){
    const rawUnits=Array.isArray(d.units)&&d.units.length?d.units:[{kind:'unit',n:1,text:d.text}];
    // v24.0: slice oversized single-unit .txt/.md lecture files into segBudget chunks just like the anchor-only path so one large file never overflows 160k chars.
    const units=[];
    for(const u of rawUnits){
      const t=String(u.text||'');
      if(t.length<=segBudget){units.push({n:u.n||1,text:t});continue;}
      for(let pos=0;pos<t.length;pos+=segBudget)units.push({n:u.n||1,text:t.slice(pos,pos+segBudget)});
    }
    let buf=[],bufLen=0;
    const pushBuf=(startN,endN)=>{
      if(!buf.length)return;
      const range=startN===endN?`${d.unitLabel.slice(0,-1)} ${startN}`:`${d.unitLabel} ${startN}-${endN}`;
      const block=`=== LECTURE FILE: ${d.name} (${range} of ${d.unitCount}) ===\n${buf.join('\n')}`;
      if(cur.length&&curLen+block.length>segBudget)flush();
      cur.push(block);curLen+=block.length;curFiles.add(`${d.name} (${range})`);
      buf=[];bufLen=0;
    };
    let startN=units[0].n||1,lastN=startN;
    for(const u of units){
      const t=String(u.text||'');
      if(buf.length&&bufLen+t.length>segBudget){pushBuf(startN,lastN);startN=u.n||lastN+1;}
      buf.push(t);bufLen+=t.length;lastN=u.n||lastN;
    }
    pushBuf(startN,lastN);
  }
  flush();
  return segs.length?segs:[{label:'Full curriculum packet',text:combined,files:docs.map(d=>`${d.name} (${d.unitCount} ${d.unitLabel})`)}];
}
async function caRunAnalysisWithEnv({cfg,course,exam,notes,files,fileRoles,abortRef,setBusy,setError,setProg,setLogs,pushLog,setResult,setEditConcepts,setEditOutcomes,setEditPoints,setEditExtra}){
  const tCourse=String(course||'').trim(),tExam=String(exam||'').trim();
  // v21.10 (Phase 4 H21.6): reject overlapping concurrent runs and only clear busy/abortRef for the owning controller.
  if(!cfg.apiKey||!tCourse||!tExam||!files.length||abortRef.current)return;
  const ctl=new AbortController();abortRef.current=ctl;
  const {model,level}=cfg.forTool('courseAnalyzer');
  const log=(m,t='')=>pushLog({m,t,ts:new Date().toLocaleTimeString()});
  setBusy(true);setError('');setProg(2);setLogs([]);
  try{
    log(`Reading ${files.length} curriculum file(s) locally for ${tCourse} — ${tExam}...`,'warn');
    const docs=[],missing=[];
    for(let i=0;i<files.length;i++){
      if(ctl.signal.aborted)throw new DOMException('Aborted','AbortError');
      const f=files[i],fid=cardFileId(f),role=fileRoles[fid]||caInferFileRole(f.name);
      const doc=await caReadSourceFile(f,role,{signal:ctl.signal,onProgress:(p,tot)=>log(`  Reading ${f.name} — ${p}/${tot}`)});
      if(doc.warning){log(`  ⚠ ${f.name}: ${doc.warning}`,'warn');missing.push(`${f.name}: ${doc.warning}`);}
      if(doc.text.trim()){docs.push(doc);log(`  ✓ ${f.name} (${doc.role} · ${doc.unitCount} ${doc.unitLabel} · ${doc.text.length.toLocaleString()} chars)`,'ok');}
      else missing.push(`${f.name}: no extractable text`);
      setProg(Math.round(((i+1)/files.length)*35));
    }
    if(!docs.length)throw new Error('No readable text was found in the uploaded files.');
    const segs=caSegmentMaterials(docs,160000);
    log(`Analyzing ${segs.length} segment(s) · ${model} [${level}]${cfg.autoProfile?' (auto)':''}`,'warn');
    const parts=[];
    for(let si=0;si<segs.length;si++){
      if(ctl.signal.aborted)throw new DOMException('Aborted','AbortError');
      const seg=segs[si];
      log(`  Segment ${si+1}/${segs.length}: ${seg.label} (${seg.text.length.toLocaleString()} chars)...`);
      const tailHint=caBuildExamTailoringHint(tExam);
      const userPrompt=`TARGET COURSE: ${tCourse}\nTARGET EXAM: ${tExam}`+(tailHint?`\n${tailHint}`:'')+(String(notes||'').trim()?`\nINSTRUCTOR / STUDENT NOTES:\n${String(notes).trim()}`:'')+(segs.length>1?`\nSEGMENT: ${si+1} of ${segs.length} (extract all exam-relevant syllabus/slide coverage in this segment; segments will be merged downstream without dropping content).`:'')+`\n\nUPLOADED CURRICULUM MATERIALS:\n${seg.text}`;
      try{
        // v24.0: route through callGemini so Course Analyzer inherits maxOutputTokens, SAFETY_SETTINGS, and Argon/Carbon thinking validation, and halt on fatal/deferred errors via geminiHaltsBatch.
        const raw=await callGemini(cfg.apiKey,model,[{text:userPrompt}],{
          thinkingLevel:level,
          systemInstruction:COURSE_ANALYZER_PROMPT,
          generationConfig:{responseMimeType:'application/json',responseJsonSchema:COURSE_ANALYZER_JSON_SCHEMA},
          signal:ctl.signal,retries:2,stream:true
        });
        const parsed=extractJSON(raw);
        parts.push(parsed);
        setProg(35+Math.round(((si+1)/segs.length)*62));
        log(`  ✓ Segment ${si+1}/${segs.length} complete`,'ok');
      }catch(segErr){
        if(segErr?.name==='AbortError'||ctl.signal.aborted||segs.length===1)throw segErr;
        const sm=typeof redactApiSecrets==='function'?redactApiSecrets(segErr?.message||String(segErr),cfg.apiKey):String(segErr?.message||segErr);
        missing.push(`${seg.label} failed: ${sm}`);
        if(typeof geminiHaltsBatch==='function'&&geminiHaltsBatch(segErr)){
          if(!parts.length)throw segErr;
          log(`  ⚠ Segment ${si+1}/${segs.length} failed (${sm}) — halting remaining segments and keeping ${parts.length} completed segment(s)`,'warn');
          break;
        }
        log(`  ⚠ Segment ${si+1}/${segs.length} failed (${sm}) — continuing with remaining segments`,'warn');
      }
    }
    if(!parts.length)throw new Error('All analysis segments failed.'+(missing.length?' '+missing[missing.length-1]:''));
    const merged=caMergeAnalysisParts(parts,tCourse,tExam);
    const localMats=docs.map(d=>`${d.name} (${d.role} · ${d.unitCount} ${d.unitLabel})`);
    merged.coverageReport.materialsAnalyzed=caCleanList([...localMats,...merged.coverageReport.materialsAnalyzed]);
    if(missing.length)merged.coverageReport.missingOrUnreadable=caCleanList([...missing,...merged.coverageReport.missingOrUnreadable]);
    setResult(merged);
    setEditConcepts(merged.concepts);
    setEditOutcomes(merged.outcomes);
    setEditPoints(merged.points);
    setEditExtra(merged.additionalContext);
    setProg(100);
    const ptCnt=typeof parseAndNumberPoints==='function'?parseAndNumberPoints(merged.points).length:0;
    log(`✅ Ready: ${merged.overarchingConcepts.length} overarching concept(s) · ${ptCnt} atomic point(s). Review below or click Send to Knowledge Base.`,'ok');
  }catch(e){
    const rawMsg=e?.message||String(e);
    const safeMsg=typeof redactApiSecrets==='function'?redactApiSecrets(rawMsg,cfg.apiKey):(cfg.apiKey?rawMsg.split(cfg.apiKey).join('[redacted]'):rawMsg);
    if(e?.name==='AbortError'||ctl.signal.aborted){log('Cancelled.','warn');}
    else{setError(safeMsg);log('❌ '+safeMsg,'err');}
  }finally{
    if(abortRef.current===ctl){abortRef.current=null;setBusy(false);}
  }
}
/* ── END COURSE ANALYZER PURE HELPERS ── */

// v21.9: pure export, worksheet-assembly, batch-runner, and transcript helpers hoisted out of text/babel to keep Babel JSX compilation safely below the 500 KB ceiling with 9 tools.
function kbBuildExportDiag(diag,course,exam){
  return{
    kind:'latte-extraction-diagnostics',schemaVersion:2,exportedAt:new Date().toISOString(),
    run:{buildStatus:diag.buildStatus,model:diag.model,level:diag.level,autoProfile:diag.auto,auditPass:diag.verified,focus:diag.focus,chunkChars:diag.chunkChars,overlap:diag.overlapUnits,lanes:diag.lanes,course,exam},
    totals:{chunks:diag.chunks.length,flagged:diag.chunks.filter(c=>c.flag).length,recovered:diag.recovered,discarded:diag.discarded,quoteMiss:diag.quoteMiss,quoteChecked:diag.quoteChecked,quoteMissing:diag.quoteMissing,quoteMatched:diag.quoteMatched,quoteMissByReason:diag.byReason,discardByReason:diag.discardByReason,dehyphSaved:diag.dehyphSaved,opMismatch:diag.opMismatch},
    operatorMismatches:diag.opDetail,
    textQuality:diag.quality,pageComposition:diag.composition,diagnosticsUnavailable:diag.diagnosticsUnavailable,
    chunks:diag.chunks,bucketGaps:diag.gaps
  };
}
function kbBuildCardTranscriptsExport(cardChunks,transcripts,txReviewed,cardGate){
  return{kind:'latte-card-transcripts',schemaVersion:1,exportedAt:new Date().toISOString(),
    cards:cardChunks,raw:Object.values(transcripts),
    reviewed:txReviewed,blocked:cardGate.blocked.map(r=>({key:r.card.key,blockers:r.blockers}))};
}
async function nclexRunMainWithEnv({cfg,files,mode,iRangeOn,model,toolLevel,abortRef,setError,setQuestions,setRunSummary,setLog,setStatus,addLog,runInline,runSplit}){
  // v21.10 (Phase 4 H21.8): reject overlapping concurrent runs, guard finally on owning controller, and scrub API secrets from error text.
  if(!cfg.apiKey||!files.length||abortRef.current)return;
  const ctl=new AbortController();abortRef.current=ctl;
  setError('');setQuestions([]);setRunSummary(null);setLog([]);setStatus('processing');
  const track=nclexNewTrack();
  try{
    addLog(`Mode: ${mode==='inline'?'Inline (Q+A together)':'Split Q&A (separated sections)'} · ${model} [${toolLevel}]${cfg.autoProfile?' (auto)':''}`);
    const oneFile=files.length>1&&(mode==='split'||iRangeOn);
    const workFiles=oneFile?[files[0]]:files;
    if(oneFile)addLog(`⚠ ${mode==='split'?'Split mode':'Inline mode with page ranges'} uses one PDF per run — processing "${files[0].name}" only (the page ranges describe a single file). Run the other file(s) separately.`);
    addLog(`Processing ${workFiles.length} PDF(s)...`);
    let allQ=[];
    for(let fi=0;fi<workFiles.length;fi++){
      if(ctl.signal.aborted)throw new DOMException('Aborted','AbortError');
      addLog(`\n📁 File ${fi+1}/${workFiles.length}: ${workFiles[fi].name}`);
      try{
        if(mode==='inline')allQ=await runInline(workFiles[fi],allQ,ctl.signal,track);
        else allQ=await runSplit(workFiles[fi],allQ,ctl.signal,track);
      }finally{destroyPdfDoc(workFiles[fi]);}
    }
    const summary=nclexRunSummary(track);setRunSummary(summary);
    addLog(summary.status==='complete'?`✅ Done! ${allQ.length} unique questions from ${workFiles.length} file(s).`:`⚠ ${summary.headline} ${allQ.length} unique question(s) kept.`);setStatus('done');
  }catch(e){
    const rawMsg=e?.message||String(e),safeMsg=typeof redactApiSecrets==='function'?redactApiSecrets(rawMsg,cfg.apiKey):rawMsg;
    if(e?.name==='AbortError'){track.cancelled=true;setRunSummary(nclexRunSummary(track));addLog('⚠ Aborted \u2014 keeping the questions extracted so far.');setStatus('done');}
    else{track.stopped=safeMsg;setRunSummary(nclexRunSummary(track));setError(safeMsg);setStatus('error');addLog(`❌ ${safeMsg}`);}
  }finally{if(abortRef.current===ctl)abortRef.current=null;}
}
function ngAssembleWorksheet(batches){
  let n=1;const qs=[],ks=[];
  for(const b of batches){
    const bq=ngSplitNumbered(b.p3),bk=ngSplitNumbered(b.p4);
    for(const q of bq){
      const k=bk.find(x=>x.num===q.num);
      qs.push(ngRenumber(q.text,n));
      ks.push(k?ngRenumber(k.text,n):n+'. ANSWER: [not parsed — see Audit Trail view]');
      n++;
    }
  }
  return{questions:qs,answers:ks,count:n-1};
}
function ngBuildWorksheetMd(ws,wsIssuesAll,exportNotice,opts=null){
  if(!ws.count)return'';
  const body='# NCLEX Practice Questions\n\n**'+ws.count+' questions** generated from source material.\n\n---\n\n## Questions\n\n'
    +ws.questions.map(ngMdLiteralNumbers).join('\n\n')+'\n\n<div class="pagebreak"></div>\n\n## Answer Key\n\n'+ws.answers.map(ngMdLiteralNumbers).join('\n\n');
  if(!(opts&&opts.diagnosticsAtEnd))return exportNotice+caseValidationStamp(wsIssuesAll,'worksheet')+body;
  // v22.5 (#6) + v23.2 (#3/#4): consolidated Warnings, Errors & Review Appendix at the end of the exported worksheet with no red banner ahead of the student questions.
  const stamp=caseValidationStamp(wsIssuesAll,'worksheet');
  const prov=opts.provenance?latteProvenanceStamp(opts.provenance):'';
  const issueLines=(wsIssuesAll||[]).length?('### Deterministic Worksheet Checks\n\n'+(wsIssuesAll||[]).map(x=>'- '+x.sev.toUpperCase()+': '+x.msg).join('\n')):'### Deterministic Worksheet Checks\n\nValidation: no findings.';
  const auditBatches=Array.isArray(opts.batches)?opts.batches:[];
  const allAudit=auditBatches.flatMap(b=>(b.auditRows||[]).map(r=>({batch:b.n,...r})));
  const auditLines=allAudit.length?('### Item Quality Review\n\n'+allAudit.map(r=>'- Batch '+r.batch+' Q'+r.num+': **'+r.status+'**'+(r.criterion?' \u2014 '+r.criterion:'')+(r.detail&&r.status!=='PASS'?' \u2014 '+r.detail:'')+(r.warns||[]).map(w=>'\n  - WARN '+w.criterion+': '+w.detail).join('')).join('\n')):'';
  const diag=[exportNotice,stamp,prov,issueLines,auditLines].filter(Boolean).join('\n\n').trim();
  return body+'\n\n<div class="pagebreak"></div>\n\n## Warnings, Errors & Review Appendix\n\n'+diag+'\n';
}
function caseComputeAuditTotals(auditRows){
  const n=s=>auditRows.filter(r=>r.status===s).length;
  return{pass:n('PASS'),fail:n('FAIL'),repaired:n('REPAIRED'),review:n('REVIEW'),na:n('N/A'),error:n('ERROR'),
    accuracyFails:auditRows.filter(r=>r.status==='FAIL'&&itemAuditIsAnswerAccuracy(r.criterion)).length};
}
// v22.4: supports optional waveConfig for dynamic sequential multi-wave slicing across combined or large single-condition scopes,
// committing each wave's cited fact IDs before slicing the next wave so uncited facts are reclaimed and waves never overlap.
async function caseRunBatchWithEnv({cfg,batchPlan,waveConfig=null,initialPriorTitles=null,priorUsedFactIds=null,generatorSlot,batchBusy,K,batchCancelRef,setBatchBusy,setLogs,log,currentSourceKB,setBatchStatus,batchOverrideRef,run,caseStudyRef,casePacketRef,selectPacketEntry}){
  if(!cfg.apiKey){log('Enter your API key in the config sidebar.','err');return;}
  if(!waveConfig&&!batchPlan.targets.length){log('No queued entries have facts at the selected tiers. Include Tier 2/3 or adjust your selection.','err');return;}
  if(generatorSlot.current.active||batchBusy)return;
  const startKB=K.knowledgeBase;
  batchCancelRef.current=false;setBatchBusy(true);setLogs([]);
  try{
    if(waveConfig&&waveConfig.condition){
      const maxW=Math.max(1,Math.min(waveConfig.maxBatch||MAX_CASE_BATCH,waveConfig.requestedWaves==='auto'?(waveConfig.maxBatch||MAX_CASE_BATCH):(Math.floor(Number(waveConfig.requestedWaves))||1)));
      const cond=waveConfig.condition,allConds=waveConfig.conditions||[];
      const entries=cond.isMixed&&Array.isArray(cond.conditions)?cond.conditions:[cond];
      const fOptsBase={...(waveConfig.factOpts||{}),allConditions:allConds,allowContextAnchors:waveConfig.allowContextAnchors!==false};
      const st=waveConfig.stages||4,qps=waveConfig.questionsPerStage||3;
      const minFreshWave2=Math.min(8,Math.max(1,st*qps));
      const liveEx=new Set(waveConfig.initialExcludeIds&&typeof waveConfig.initialExcludeIds!=='string'&&typeof waveConfig.initialExcludeIds[Symbol.iterator]==='function'?[...waveConfig.initialExcludeIds].map(x=>String(x||'').toLowerCase()):[]);
      const liveTopics=new Set(waveConfig.initialExcludeTopicKeys&&typeof waveConfig.initialExcludeTopicKeys!=='string'&&typeof waveConfig.initialExcludeTopicKeys[Symbol.iterator]==='function'?[...waveConfig.initialExcludeTopicKeys].map(x=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(x):String(x||'').trim().toLowerCase()).filter(Boolean):[]);
      const _wTk=c=>typeof genLedgerTopicKey==='function'?genLedgerTopicKey(c):(c?((String(c.condition||c.name||c.id||'').replace(/\s+/g,' ').trim().toLowerCase())+(c.entityKind?'::'+String(c.entityKind).trim().toLowerCase():'')):'');
      const liveTitles=Array.isArray(waveConfig.initialPriorTitles)?waveConfig.initialPriorTitles.slice(-20):[];
      let completedCount=0,halted='';
      const isCancelled=()=>batchCancelRef.current||currentSourceKB.current!==startKB;
      try{
        for(let w=0;w<maxW;w++){
          if(isCancelled()){halted='abort';break;}
          // v22.5 (#7) + v23.2 (#2): focus each wave on its distinct untouched-first KB-spread topic cluster when >5 entries are selected ("All topics").
          const waveSlice=cond.isMixed&&entries.length>CASE_BROAD_MIX_THRESHOLD&&typeof caseSliceBroadMixedEntries==='function'?caseSliceBroadMixedEntries(entries,{...fOptsBase,excludeFactIds:liveEx,excludeTopicKeys:liveTopics}):null;
          const waveCond=waveSlice&&waveSlice.isBroadSlice&&waveSlice.label?{...cond,name:waveSlice.label,scopeEntries:waveSlice.entryNames,allowedNames:[...new Set([...(cond.allowedNames||[]),...(waveSlice.entryNames||[])])],conditions:waveSlice.entries}:cond;
          const waveFacts=cond.isMixed?selectCaseFactsMulti(waveSlice?waveSlice.entries:entries,{...fOptsBase,excludeFactIds:liveEx,excludeTopicKeys:liveTopics}):selectCaseFacts(cond,{...fOptsBase,excludeFactIds:liveEx});
          const freshFacts=waveFacts.filter(f=>!f.contextAnchor);
          if(!freshFacts.length||(w>0&&freshFacts.length<minFreshWave2)){
            log((w>0?'\n':'')+'ⓘ Stopped before Wave '+(w+1)+': only '+freshFacts.length+' unused fact(s) remain (need at least '+(w>0?minFreshWave2:1)+') — stopping rather than repeating content.','warn');
            break;
          }
          const waveSuff=caseFactSufficiency(waveFacts,st*qps,waveConfig.includeTypes||null);
          const anchorCnt=waveFacts.length-freshFacts.length;
          const label=waveCond.name+' (Wave '+(w+1)+')';
          setBatchStatus({done:w,total:maxW,currentName:label});
          log((w>0?'\n':'')+'═══ Multi-wave case '+(w+1)+' of up to '+maxW+': '+waveCond.name+' ('+freshFacts.length+' fresh'+(anchorCnt?' + '+anchorCnt+' context anchor':'')+' facts) ═══','warn');
          const ovr={condition:waveCond,facts:waveFacts,sufficiency:waveSuff,priorTitles:liveTitles.slice(-20),priorUsedIds:new Set(liveEx),waveIndex:w+1,keepLogs:true,packetId:'pkt-'+Date.now().toString(36)+'-w'+w+'-'+uid().slice(0,4),completed:false,halted:'',citedFactIds:[],citedTopicKeys:[],errCount:0,caseTitle:''};
          batchOverrideRef.current=ovr;
          try{await run();}finally{batchOverrideRef.current=null;}
          if(ovr.completed){
            completedCount++;
            if(ovr.caseTitle)liveTitles.push(ovr.caseTitle);
            if(ovr.errCount===0&&Array.isArray(ovr.citedFactIds)&&ovr.citedFactIds.length){
              for(const id of ovr.citedFactIds)liveEx.add(String(id||'').toLowerCase());
              if(Array.isArray(ovr.citedTopicKeys)&&ovr.citedTopicKeys.length)for(const tk of ovr.citedTopicKeys)liveTopics.add(tk);
              else if(waveSlice&&Array.isArray(waveSlice.entries))for(const e of waveSlice.entries){const tk=_wTk(e);if(tk)liveTopics.add(tk);}
            }else{
              // Local-only advance so a validation-failed wave does not loop on the exact same slice.
              for(const f of freshFacts)liveEx.add(String(f.id||'').toLowerCase());
              if(waveSlice&&Array.isArray(waveSlice.entries))for(const e of waveSlice.entries){const tk=_wTk(e);if(tk)liveTopics.add(tk);}
            }
          }else if(!ovr.halted&&!isCancelled()){
            // v24.0: advance wave cursor locally on structural/MAX_TOKENS/JSON failures so multi-wave never retries the exact same failing payload up to 8x.
            for(const f of freshFacts)liveEx.add(String(f.id||'').toLowerCase());
            if(waveSlice&&Array.isArray(waveSlice.entries))for(const e of waveSlice.entries){const tk=_wTk(e);if(tk)liveTopics.add(tk);}
            log('⚠ Wave '+(w+1)+' did not produce a valid case — advancing past its fact slice to avoid repeating a failing call.','warn');
          }
          if(isCancelled()||ovr.halted==='abort'){halted='abort';break;}
          if(ovr.halted==='quota'){
            halted='quota';
            if(w+1<maxW)log('⚠ Multi-wave queue stopped after Wave '+(w+1)+' due to API quota/rate limit. Completed cases remain in your Case Packet.','err');
            break;
          }
        }
      }finally{setBatchStatus(null);}
      if(halted==='abort')log('Multi-wave queue cancelled ('+completedCount+' case(s) completed and kept in packet).','warn');
      else if(!halted)log('═══ Multi-wave complete: '+completedCount+' non-overlapping case(s) generated in packet. ═══',completedCount>0?'ok':'warn');
    }else{
      const batchTitles=Array.isArray(initialPriorTitles)?initialPriorTitles.slice(-20):[];
      const batchPriorUsed=priorUsedFactIds instanceof Set?new Set([...priorUsedFactIds].map(x=>String(x).toLowerCase())):new Set();
      await caseRunBatchQueue({
        targets:batchPlan.targets,skipped:batchPlan.skipped,overflowCount:batchPlan.overflowCount,maxBatch:MAX_CASE_BATCH,
        isCancelled:()=>batchCancelRef.current||currentSourceKB.current!==startKB,
        log,onStatus:setBatchStatus,
        runOne:async(t,idx)=>{
          const ovr={condition:t.condition,facts:t.facts,sufficiency:t.sufficiency,priorTitles:batchTitles.length?batchTitles.slice(-20):null,priorUsedIds:new Set(batchPriorUsed),keepLogs:true,packetId:'pkt-'+Date.now().toString(36)+'-'+idx+'-'+uid().slice(0,4),completed:false,halted:'',citedFactIds:[],errCount:0,caseTitle:''};
          batchOverrideRef.current=ovr;
          try{await run();}finally{batchOverrideRef.current=null;}
          if(ovr.completed){
            if(ovr.caseTitle)batchTitles.push(ovr.caseTitle);
            if(ovr.errCount===0&&Array.isArray(ovr.citedFactIds))for(const id of ovr.citedFactIds)batchPriorUsed.add(String(id||'').toLowerCase());
          }
          return{completed:ovr.completed,halted:ovr.halted};
        }
      });
    }
    if(!caseStudyRef.current&&casePacketRef.current.length>0){
      selectPacketEntry(casePacketRef.current[casePacketRef.current.length-1]);
    }
  }finally{batchOverrideRef.current=null;setBatchBusy(false);setBatchStatus(null);}
}
function n2aDeriveLiveCards(rawResult,liveExtraTags){
  if(!rawResult)return[];
  const initSet=new Set(rawResult.initExtraTags||[]);
  return rawResult.cards.map(c=>{
    const base=c.tags.filter(tg=>!initSet.has(tg)),have=new Set(base);
    const merged=[...base,...liveExtraTags.filter(tg=>!have.has(tg))];
    return merged.length===c.tags.length&&merged.every((tg,i)=>tg===c.tags[i])?c:{...c,tags:merged};
  });
}

// v21.9: plain-script React.createElement panels hoisted out of text/babel for <500 KB headroom (zero JSX transform cost).
function KBExamTrapCard({condition,showEmptyTrapWorksheet=false}){
  const h=React.createElement;
  const proj=useMemo(()=>typeof kbProjectExamTraps==='function'?kbProjectExamTraps(condition,null,{showEmptyTrapWorksheet}):null,[condition,showEmptyTrapWorksheet]);
  if(!proj)return null;
  const cs=proj.contrastStrip;
  return h('div',{style:{marginTop:12,padding:'11px 13px',borderRadius:8,border:'1px solid var(--border)',background:'var(--bg-deep)'}},
    h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap',marginBottom:8}},
      h('span',{style:{fontSize:13,fontWeight:700,color:'var(--text-bright)'}},'⚡ Exam Trap Block — ',proj.header),
      h('button',{type:'button',className:'btn-secondary',style:{padding:'3px 10px',fontSize:12},onClick:()=>copyText(kbFormatExamTrapText(proj))},'📋 Copy Exam Trap Block')
    ),
    cs&&h('div',{style:{overflowX:'auto',marginBottom:9}},
      h('table',{style:{width:'100%',borderCollapse:'collapse',fontSize:12}},
        h('thead',null,h('tr',{style:{borderBottom:'1px solid var(--border)',textAlign:'left'}},
          h('th',{style:{padding:'5px 8px',color:'var(--text-dim)'}},'Twin Contrast'),
          h('th',{style:{padding:'5px 8px',color:'var(--text-bright)'}},cs.selfName),
          h('th',{style:{padding:'5px 8px',color:'var(--text-bright)'}},cs.partnerName)
        )),
        h('tbody',null,
          h('tr',{style:{borderBottom:'1px solid var(--border)'}},
            h('td',{style:{padding:'5px 8px',fontWeight:600,color:'var(--text-dim)'}},'Tie-Breaker Cues'),
            h('td',{style:{padding:'5px 8px',color:'var(--text)'}},cs.selfCue),
            h('td',{style:{padding:'5px 8px',color:'var(--text)'}},cs.partnerCue)
          ),
          h('tr',null,
            h('td',{style:{padding:'5px 8px',fontWeight:600,color:'var(--text-dim)'}},'Treatment Opposite'),
            h('td',{style:{padding:'5px 8px',color:'var(--text)'}},cs.selfRx),
            h('td',{style:{padding:'5px 8px',color:'var(--text)'}},cs.partnerRx)
          )
        )
      )
    ),
    h('div',{style:{display:'grid',gap:6}},
      proj.rows.map(r=>h('div',{key:r.key,style:{fontSize:12.5,lineHeight:1.55,color:r.empty?'var(--text-dim)':'var(--text)',display:'flex',gap:6,flexWrap:'wrap',alignItems:'baseline'}},
        h('span',null,h('b',{style:{color:'var(--text-bright)'}},r.label,':'),' ',r.text),
        r.factIds.map(id=>h(FactTag,{key:id,factId:id}))
      ))
    )
  );
}
function KBFactList({condition,showEmptyTrapWorksheet=false}){
  const h=React.createElement;
  const [q,setQ]=useState(''),[bucket,setBucket]=useState('all'),[onlyTraps,setOnlyTraps]=useState(false),[layerFilter,setLayerFilter]=useState('all');
  const facts=condition.facts||[];
  const trapCount=useMemo(()=>facts.filter(f=>f&&f.trapRole).length,[facts]);
  const bridgeCount=useMemo(()=>facts.filter(f=>f&&f.clinicalLayer==='bridge').length,[facts]);
  const rnCount=facts.length-bridgeCount;
  const counts=useMemo(()=>{const c={};for(const f of facts)c[f.latteBucket]=(c[f.latteBucket]||0)+1;return c;},[facts]);
  const shown=useMemo(()=>{
    const needle=q.trim().toLowerCase();
    return facts.filter(f=>(bucket==='all'||f.latteBucket===bucket)&&(!onlyTraps||Boolean(f.trapRole))&&
      (layerFilter==='all'||(layerFilter==='bridge'?f.clinicalLayer==='bridge':f.clinicalLayer!=='bridge'))&&
      (!needle||String(f.text||'').toLowerCase().includes(needle)||String(f.id||'').toLowerCase().includes(needle)||String(f.sourceQuote||'').toLowerCase().includes(needle)||String(f.conceptScope||'').toLowerCase().includes(needle)||String(f.plateSlot||'').toLowerCase().includes(needle)||String(f.trapRole||'').toLowerCase().includes(needle)||String(f.contrastWith||'').toLowerCase().includes(needle)||(Array.isArray(f.pointAnchors)&&f.pointAnchors.some(p=>String(p||'').toLowerCase().includes(needle)))));
  },[facts,q,bucket,onlyTraps,layerFilter]);
  const allOn=bucket==='all'&&!onlyTraps&&layerFilter==='all';
  return h('div',null,
    h('div',{style:{display:'flex',gap:6,flexWrap:'wrap',alignItems:'center',marginBottom:10}},
      h('input',{'aria-label':'Filter facts by text, ID, or source quote',type:'text',value:q,onChange:e=>setQ(e.target.value),placeholder:'Filter facts…',style:{flex:'1 1 150px',minWidth:110}}),
      h('button',{type:'button',className:'tier-btn'+(allOn?' t3 active':''),'aria-pressed':allOn,onClick:()=>{setBucket('all');setOnlyTraps(false);setLayerFilter('all');}},'All ',h('b',null,facts.length)),
      KB_BUCKETS.filter(b=>counts[b]).map(b=>h('button',{key:b,type:'button',className:'tier-btn'+(bucket===b?' t3 active':''),'aria-pressed':bucket===b,onClick:()=>setBucket(bucket===b?'all':b)},b,' ',h('b',null,counts[b]))),
      bridgeCount>0&&h(React.Fragment,null,
        h('button',{type:'button',className:'tier-btn'+(layerFilter==='rn'?' t3 active':''),'aria-pressed':layerFilter==='rn',onClick:()=>setLayerFilter(layerFilter==='rn'?'all':'rn')},'RN Core ',h('b',null,rnCount)),
        h('button',{type:'button',className:'tier-btn'+(layerFilter==='bridge'?' t2 active':''),'aria-pressed':layerFilter==='bridge',onClick:()=>setLayerFilter(layerFilter==='bridge'?'all':'bridge')},'NP Bridge ',h('b',null,bridgeCount))
      ),
      trapCount>0&&h('button',{type:'button',className:'tier-btn'+(onlyTraps?' t2 active':''),'aria-pressed':onlyTraps,onClick:()=>setOnlyTraps(v=>!v)},'⚡ Traps ',h('b',null,trapCount))
    ),
    h('div',{style:{fontSize:12,color:'var(--text-dim)',marginBottom:8}},'Click any fact ID to inspect its verbatim anchor, source pointer, and downstream usage.'),
    !shown.length&&h('div',{style:{fontSize:14,color:'var(--text-dim)'}},'No facts match this filter.'),
    shown.map(f=>h('div',{key:f.id,style:{display:'flex',gap:8,alignItems:'flex-start',padding:'7px 9px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg-input)',marginBottom:4}},
      h(FactTag,{factId:f.id}),
      h('div',{style:{flex:1,minWidth:0}},
        h('div',{style:{fontSize:14,lineHeight:1.5,color:'var(--text)'}},f.text),
        h('div',{style:{display:'flex',gap:5,flexWrap:'wrap',marginTop:4,alignItems:'center'}},
          h('span',{className:'fact-bucket-badge'},f.latteBucket,f.subtype?' \u00b7 '+f.subtype:''),
          h('span',{className:'tier-badge t'+(f.tier||'')},'T',f.tier),
          f.safetyCritical&&h('span',{className:'tier-badge t1'},'safety'),
          f.clinicalLayer==='bridge'&&h('span',{className:'tier-badge t2',title:'Provider / NP Mechanism Bridge'},'NP Bridge'),
          f.plateSlot&&h('span',{className:'fact-bucket-badge',title:'P-LATE semantic slot'},f.plateSlot),
          f.conceptScope==='differentiator'&&h('span',{className:'tier-badge t1',title:'Highest-priority complication or bedside differentiator'},'⚑ differentiator'),
          f.conceptScope==='delta'&&h('span',{className:'tier-badge t3',title:'Exemplar-specific deviation from parent concept'},'delta'),
          f.conceptScope==='shared'&&h('span',{className:'fact-bucket-badge',title:'Shared across exemplars of this overarching concept'},'shared concept'),
          f.trapRole&&h('span',{className:'tier-badge '+(f.trapRole==='never-click'||f.trapRole==='pseudo-improvement'||f.trapRole==='hold-triangle'?'t1':'t2'),title:'Exam Trap role'},'⚡ ',(typeof KB_TRAP_ROLE_BADGE==='object'&&KB_TRAP_ROLE_BADGE[f.trapRole])||f.trapRole,f.contrastWith?' vs. '+f.contrastWith:''),
          Array.isArray(f.pointAnchors)&&f.pointAnchors.length>0&&h('span',{className:'tier-badge '+(f.pointAnchors.includes('NONE')?'t2':'t3'),title:'Mapped Point ID(s)'},'[',f.pointAnchors.join(', '),']'),
          h('span',{style:{fontSize:12,color:'var(--text-dim)',fontFamily:'var(--font-mono)',wordBreak:'break-word'}},kbSourceText(f)||'no source pointer')
        )
      )
    )),
    h(KBExamTrapCard,{condition,showEmptyTrapWorksheet})
  );
}
function caRenderBriefPanels({Panel,editConcepts,setEditConcepts,editOutcomes,setEditOutcomes,editPoints,setEditPoints,editExtra,setEditExtra,livePointCount,cov,showNotice}){
  const h=React.createElement;
  const copyBtn=(txt,lbl)=>h('button',{type:'button',className:'btn-secondary',style:{padding:'3px 9px',fontSize:11.5},onClick:()=>{copyText(txt);showNotice('Copied '+lbl);}},'📋 Copy');
  const lblSt={fontSize:11.5,color:'var(--text-dim)',display:'block',marginBottom:4};
  return h(React.Fragment,null,
    h('div',{className:'note-info',style:{marginBottom:12}},'Conservative sync defaults: ',h('b',null,'Focus: Prioritize'),' (never Scope) · ',h('b',null,'Tier-1 safety floor ON'),' · ',h('b',null,'Auto-detect concepts ON'),' · ',h('b',null,'Map Exam Traps ON'),'. Edit any block below before syncing or copying.'),
    h(Panel,{title:'1 · Overarching Concepts',actions:copyBtn(editConcepts,'Overarching Concepts')},
      h('label',{htmlFor:'ca-out-concepts',style:lblSt},'Maps to Step 01 → Overarching concept(s)'),
      h('input',{id:'ca-out-concepts',type:'text',value:editConcepts,onChange:e=>setEditConcepts(e.target.value),style:{width:'100%'}})
    ),
    h(Panel,{title:'2 · Outcomes',actions:copyBtn(editOutcomes,'Outcomes')},
      h('label',{htmlFor:'ca-out-outcomes',style:lblSt},'Maps to Focus context → Outcomes'),
      h('textarea',{id:'ca-out-outcomes',rows:5,value:editOutcomes,onChange:e=>setEditOutcomes(e.target.value),style:{width:'100%'}})
    ),
    h(Panel,{title:'3 · Points ('+livePointCount+' atomic IDs)',actions:copyBtn(editPoints,'Points')},
      h('label',{htmlFor:'ca-out-points',style:lblSt},'Maps to Focus context → Points (concept-grouped, includes safety catch-all bullet)'),
      h('textarea',{id:'ca-out-points',rows:9,value:editPoints,onChange:e=>setEditPoints(e.target.value),style:{width:'100%',fontFamily:'var(--font-mono)',fontSize:12}})
    ),
    h(Panel,{title:'4 · Additional Context',actions:copyBtn(editExtra,'Additional Context')},
      h('label',{htmlFor:'ca-out-extra',style:lblSt},'Maps to Focus context → Additional Context (additive traps & contrasting pairs only)'),
      h('textarea',{id:'ca-out-extra',rows:5,value:editExtra,onChange:e=>setEditExtra(e.target.value),style:{width:'100%'}})
    ),
    cov&&h(Panel,{title:'Source Coverage Report',actions:copyBtn(caFormatCoverageMarkdown(cov),'Source Coverage Report')},
      h('div',{style:{display:'grid',gap:8,fontSize:12.5,lineHeight:1.5}},
        h('div',null,h('b',null,'Materials Analyzed: '),(cov.materialsAnalyzed.length?cov.materialsAnalyzed.join(' · '):'None listed')),
        h('div',null,h('b',null,'Major Concepts Covered: '),(cov.majorConceptsCovered.length?cov.majorConceptsCovered.join(' · '):'None listed')),
        cov.missingOrUnreadable.length>0&&h('div',{style:{color:'var(--accent-warm)'}},h('b',null,'Missing / Unreadable: '),cov.missingOrUnreadable.join(' · ')),
        cov.uncertainOrDiscrepancies.length>0&&h('div',{style:{color:'var(--accent-warm)'}},h('b',null,'Uncertain / Discrepancies: '),cov.uncertainOrDiscrepancies.join(' · ')),
        cov.sourceVerification.length>0&&h('div',null,h('b',null,'Source Verification:'),h('ul',{style:{margin:'4px 0 0 18px',padding:0}},cov.sourceVerification.map((v,i)=>h('li',{key:i},v))))
      )
    )
  );
}
// Surfaces a MAX_TOKENS stop. The model prompt cannot prevent this — the cut happens
// at the API layer, below the prompt's "never truncate silently" instruction.
// v16.0: long-form warnings need the same readable type and semantic surfaces as tool results.
// v21.10 (Phase 3): moved out of text/babel via React.createElement so the Babel block stays under its 500 KB compact-mode ceiling.
function TruncationNotice({meta,label}){
  if(!meta||!meta.truncated)return null;
  const h=React.createElement,u=meta.usage||{};
  const think=u.thoughtsTokenCount||0,out=u.candidatesTokenCount||0,inp=u.promptTokenCount||0;
  return h('div',{className:'error-banner',role:'status',style:{color:'var(--accent-warm)',borderColor:'var(--warning-border)',background:'var(--warning-soft)'}},
    h('span',null,'⚠'),
    h('div',null,
      h('strong',{style:{color:'var(--accent-warm)'}},(label?label+' — ':'')+'Output hit the token ceiling (MAX_TOKENS)'),
      h('div',{style:{fontSize:12,marginTop:5,lineHeight:1.65,color:'var(--text-dim)'}},
        'The response stopped because it ran out of room, not because it finished. Content is missing from the end.',
        (think>0||out>0||inp>0)&&h('div',{style:{fontFamily:'var(--font-mono)',fontSize:12,marginTop:6,color:'var(--text)'}},
          'input '+inp.toLocaleString()+' · thinking '+think.toLocaleString()+' · output '+out.toLocaleString()+' · ceiling '+(meta.maxOutputTokens||65536).toLocaleString()
        ),
        think>0
          ?h('div',{style:{marginTop:6}},'Thinking tokens draw from the same budget as the document. Dropping Thinking Level (or switching to Standard) would free about ',h('b',{style:{color:'var(--text)'}},think.toLocaleString()),' tokens for content.')
          :h('div',{style:{marginTop:6}},'Thinking was not the cause — the document itself filled the budget. Split the source into fewer files per run, or trim the prompt\'s output scope.')
      )
    )
  );
}

// v21.10 (Phase 4): moved presentational sub-components out of text/babel via React.createElement so the Babel block stays well below its 500 KB compact-mode ceiling.
function AnkiStyleBadges({issues}){
  const h=React.createElement;
  return issues.length>0&&h('div',{style:{display:'flex',flexWrap:'wrap',gap:4,marginTop:5}},issues.map(x=>h('span',{key:x.code,title:x.msg,style:{fontSize:12,color:'var(--accent-warm)'}},'⚠ ',x.msg)));
}
function TierBadge({tier}){
  const cls=tier==='1'?'t1':tier==='2'?'t2':tier==='3'?'t3':'';
  const label=tier==='1'?'T1':tier==='2'?'T2':tier==='3'?'T3':'?';
  return React.createElement('span',{className:'tier-badge '+cls},label);
}
function AnkiAuditReceipts({result,onOpen,canOpen}){
  const h=React.createElement;
  return h('details',{style:{marginTop:8}},
    h('summary',null,'Checked targets and note fields · ',(result.factReviews||[]).length,' facts / ',(result.noteReviews||[]).length,' notes',result.complete===false?' · incomplete group':''),
    h('p',null,"These are the checker's judgments. Exact source addresses and review references establish traceability; they do not prove meaning or exhaustive recall."),
    (result.unresolved||[]).length>0&&h('details',{'data-anki-unresolved-records':true},h('summary',null,'Unresolved records (',result.unresolved.length,')'),result.unresolved.map((r,i)=>h('p',{key:i},r.path,' · ',r.factId||r.noteId||'',' · ',r.reason))),
    (result.referenceRecoveries||[]).length>0&&h('details',{'data-anki-reference-recoveries':true},h('summary',null,'Reference normalizations (',result.referenceRecoveries.length,')'),result.referenceRecoveries.map((r,i)=>h('div',{key:i,style:{overflowWrap:'anywhere'}},r.path,' · ',r.method,h('div',null,'Returned: ',JSON.stringify(r.before)),h('div',null,'Recorded: ',JSON.stringify(r.after))))),
    (result.factReviews||[]).map(f=>h('div',{key:f.factId,style:{padding:8,border:'1px solid var(--border)',marginTop:6}},
      h('b',null,f.factId),
      f.inventory&&h('details',{'data-anki-source-inventory':true},h('summary',null,'Source inventory · ',f.inventory.length,' spans'),h('p',null,"All source words are accounted for. Review the checker's target/context choices; context can still conceal an omitted target."),f.inventory.map((entry,i)=>h('div',{key:i,style:{marginTop:5,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},h('b',null,entry.role),' — ',entry.sourceSpan,h('div',null,entry.reason)))),
      f.targets.map((target,i)=>h('div',{key:i,style:{marginTop:5}},
        h('strong',null,target.status),
        target.status==='visible-only'&&target.contextRefs?.some(ref=>ref.field==='extra')?' · Text and Extra':'',
        ' — ',target.sourceSpan,
        h('div',null,target.noteRefs.map(ref=>h('button',{key:ref.noteId,className:'btn-ghost',disabled:!canOpen,onClick:()=>onOpen(ref.noteId,ref.clozeIndices[0])},ref.noteId,ref.clozeIndices.length?' · '+ref.clozeIndices.map(n=>'c'+n).join(', '):''))),
        (target.contextRefs||[]).length>0&&h('div',null,'Supporting context: ',target.contextRefs.map(ref=>h('button',{key:ref.noteId+ref.field,className:'btn-ghost',disabled:!canOpen,onClick:()=>onOpen(ref.noteId)},ref.noteId,' · ',ref.field==='extra'?'Extra':'visible Text')))
      ))
    )),
    (result.noteReviews||[]).map(note=>h('div',{key:note.noteId,style:{padding:8,border:'1px solid var(--border)',marginTop:6}},
      h('button',{className:'btn-ghost',disabled:!canOpen,onClick:()=>onOpen(note.noteId)},note.noteId),
      ['text','extra'].map(field=>h('div',{key:field},h('b',null,field==='text'?'Text':'Extra',': ',note[field].status),note[field].evidence.map((e,i)=>h('div',{key:i},e.factId,': ',e.sourceSpan))))
    ))
  );
}
function NCLEXQuestionCard({q,index}){
  const h=React.createElement,[open,setOpen]=useState(false);
  const parsed=useMemo(()=>nclexSplitStemOptions(q.question),[q.question]);
  return h('div',{className:'nclex-card '+(open?'open':'')},
    h('button',{className:'nclex-header','aria-expanded':open,onClick:()=>setOpen(!open)},
      h('span',{className:'nclex-qnum'},'Q',index+1),
      h('span',{style:{color:'var(--text)',fontSize:14,lineHeight:1.5,flex:1}},parsed.stem.slice(0,180),parsed.stem.length>180?'…':''),
      h('span',{style:{color:'var(--text-dim)',fontSize:14,flexShrink:0,transform:open?'rotate(180deg)':'none',transition:'transform .2s'}},'▼')
    ),
    open&&h('div',{className:'nclex-body',style:{animation:'fadeUp .15s'}},
      h('pre',{style:{whiteSpace:'pre-wrap',fontFamily:'inherit',fontSize:14,color:'var(--text)',lineHeight:1.6,margin:'0 0 10px',padding:10,background:'var(--bg-deep)',borderRadius:6}},parsed.options.length?parsed.stem:q.question),
      parsed.options.length>0&&h('div',{style:{margin:'0 0 10px',padding:'0 4px'}},parsed.options.map((o,j)=>h('div',{key:j,style:{display:'flex',gap:8,fontSize:14,color:'var(--text)',lineHeight:1.6,marginBottom:4}},h('span',{style:{color:'var(--accent)',fontWeight:700,flexShrink:0,minWidth:16}},o.label,'.'),h('span',null,o.text)))),
      parsed.options.length===0&&h('div',{style:{margin:'0 0 10px',padding:'6px 10px',background:'var(--warning-bg)',borderLeft:'3px solid var(--accent-warm)',borderRadius:'0 6px 6px 0',fontSize:12,color:'var(--accent-warm)'}},'⚠ No answer choices detected in this item — check the source pages, or try the other extraction mode.'),
      q.options_repaired&&h('div',{style:{margin:'0 0 10px',fontSize:12,color:'var(--text-dim)'}},'Choices restored verbatim from the source page.'),
      h('div',{style:{background:'var(--success-bg)',borderLeft:'3px solid var(--accent-green)',padding:'8px 12px',borderRadius:'0 6px 6px 0',marginBottom:8}},
        h('span',{style:{fontWeight:700,color:'var(--accent-green)',fontSize:12}},'✔ CORRECT'),
        h('div',{style:{color:'var(--text-dim)',fontSize:14,marginTop:3}},q.correct_answer||'(not extracted)')
      ),
      q.answer_unmatched&&h('div',{style:{margin:'0 0 8px',padding:'6px 10px',background:'var(--warning-bg)',borderLeft:'3px solid var(--accent-warm)',borderRadius:'0 6px 6px 0',fontSize:12,color:'var(--accent-warm)'}},"⚠ This question had no answer on the book's answer pages. The answer and rationale above were written by the model; check them against the book."),
      h('div',{style:{marginBottom:8}},h('div',{style:{fontWeight:600,color:'var(--text-dim)',fontSize:12,textTransform:'uppercase',letterSpacing:.4,marginBottom:3}},'Rationale'),h('div',{style:{color:'var(--text-dim)',fontSize:14,lineHeight:1.6}},q.rationale)),
      q.priority_nursing_tip&&h('div',{style:{background:'var(--warning-bg)',borderLeft:'3px solid var(--accent-warm)',padding:'8px 12px',borderRadius:'0 6px 6px 0',marginBottom:8,fontSize:14}},h('strong',{style:{color:'var(--accent-warm)'}},'⚡ TIP:'),' ',h('span',{style:{color:'var(--text-dim)'}},q.priority_nursing_tip)),
      q.test_taking_strategy&&h('div',{style:{background:'var(--info-bg)',borderLeft:'3px solid var(--accent)',padding:'8px 12px',borderRadius:'0 6px 6px 0',marginBottom:8,fontSize:14}},h('strong',{style:{color:'var(--accent)'}},'🎯 STRATEGY:'),' ',h('span',{style:{color:'var(--text-dim)'}},q.test_taking_strategy)),
      q.clinical_judgment_skill&&h('div',{style:{background:'var(--info-bg)',borderLeft:'3px solid var(--accent2)',padding:'8px 12px',borderRadius:'0 6px 6px 0',marginBottom:8,fontSize:14}},h('strong',{style:{color:'var(--accent2)'}},'🧠 CJ:'),' ',h('span',{style:{color:'var(--text-dim)'}},q.clinical_judgment_skill)),
      h('div',{style:{display:'flex',flexWrap:'wrap',gap:4,marginTop:6}},q.diseases_conditions?.map((d,j)=>h('span',{key:j,style:{background:'var(--bg-deep)',color:'var(--text-dim)',fontSize:12,padding:'2px 7px',borderRadius:12,border:'1px solid var(--border)'}},d)))
    )
  );
}

function AnkiReviewDecisionForm({item,decision,snapshot,eligible,onSave,onOpen,onEdit,disabled}){
  const h=React.createElement;
  const [disposition,setDisposition]=useState(decision?.disposition||'intentional-context'),[coveredBy,setCoveredBy]=useState(decision?.coveredBy||''),[reason,setReason]=useState(decision?.reason||''),[search,setSearch]=useState(''),[error,setError]=useState('');
  const choices=useMemo(()=>eligible.filter(c=>!search||[c.id,c.text].join(' ').toLowerCase().includes(search.toLowerCase())).slice(0,50),[eligible,search]);
  return h('div',{'data-anki-review-decision':true,style:{marginTop:12,padding:10,border:'1px solid var(--accent)',borderRadius:8}},
    h('b',null,item.code),
    h('p',null,item.message),
    h('details',null,h('summary',null,'Captured source facts (',item.factIds.length,')'),(snapshot?.facts||[]).filter(f=>item.factIds.includes(f.id)).map(f=>h('div',{key:f.id,style:{padding:8,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},h('b',null,f.id,' · ',f.condition,' · Tier ',f.tier),h('p',null,f.text)))),
    item.sourceSpan&&h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},'Source target: ',item.sourceSpan),
    h('div',null,item.noteIds.map(id=>h('span',{key:id},h('button',{className:'btn-ghost',onClick:()=>onOpen(id,item.clozeIndices.find(x=>x.noteId===id)?.index)},'Open ',id),h('button',{className:'btn-ghost',onClick:()=>onEdit(id)},'Edit ',id,' in Table')))),
    item.reconciliation&&h('details',{'data-anki-reconciliation':true,open:true},
      h('summary',null,'Related hidden answers across this deck · ',item.reconciliation.total,' candidate(s)'),
      h('p',null,'Literal overlap is a review aid. Confirm the same target, meaning and selected tier before adding or removing a note.'),
      item.reconciliation.candidates.map((candidate,i)=>h('div',{key:candidate.noteId+':'+i},
        h('button',{className:'btn-ghost',onClick:()=>onOpen(candidate.noteId,candidate.clozeIndices[0])},candidate.noteId,' · Tier ',candidate.tier,candidate.clozeIndices.length?' · '+candidate.clozeIndices.map(n=>'c'+n).join(', '):''),
        ' · ',candidate.eligible?'eligible':!candidate.kept?'manually excluded':!candidate.inSelectedTier?'outside selected tier':'structurally invalid',
        h('div',null,candidate.matchedText)
      )),
      item.reconciliation.total>item.reconciliation.candidates.length&&h('p',null,'Showing ',item.reconciliation.candidates.length,' of ',item.reconciliation.total,' candidates. Other matching notes remain in the deck.'),
      item.reconciliation.warnings.map((warning,i)=>h('p',{key:i},warning.message))
    ),
    item.suggestion&&h('p',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},h('strong',null,'Proposed edit to review:'),' ',item.suggestion),
    item.suggestionWarnings.map((w,i)=>h('p',{key:i,style:{color:'var(--accent-warm)'}},'⚠ ',w.message)),
    h('p',null,'“Fixed” records your review; it does not mean an AI recheck passed. Editing a note, changing tiers or replacing the source makes earlier decisions outdated.'),
    h('label',null,'Review decision ',h('select',{'aria-label':'Review decision',value:disposition,disabled,onChange:e=>setDisposition(e.target.value)},
      h('option',{value:'intentional-context'},'Intentional context'),
      h('option',{value:'covered-elsewhere'},'Covered elsewhere'),
      h('option',{value:'fixed'},'Fixed — reviewed manually'),
      h('option',{value:'unresolved'},'Leave unresolved')
    )),
    disposition==='covered-elsewhere'&&h('div',null,
      h('label',null,'Find a kept note ',h('input',{'aria-label':'Find a kept note',value:search,onChange:e=>setSearch(e.target.value)})),
      h('label',null,'Covered by note ',h('select',{'aria-label':'Covered by note',value:coveredBy,onChange:e=>setCoveredBy(e.target.value)},
        h('option',{value:''},'Choose a kept note'),
        coveredBy&&!choices.some(c=>c.id===coveredBy)&&eligible.some(c=>c.id===coveredBy)&&h('option',{value:coveredBy},coveredBy),
        choices.map(c=>h('option',{key:c.id,value:c.id},c.id,' · ',c.text.slice(0,120)))
      )),
      h('p',null,'Showing up to 50 matches from the selected export tier. Confirm that the chosen cloze actually tests this target.'),
      coveredBy&&h('button',{className:'btn-ghost',onClick:()=>onOpen(coveredBy)},'Review covering note')
    ),
    h('label',null,'Review reason (optional) ',h('textarea',{'aria-label':'Review reason',value:reason,onChange:e=>setReason(e.target.value),rows:2})),
    h('button',{className:'btn-secondary',disabled,onClick:()=>{try{onSave(item,disposition,coveredBy,reason);setError('');}catch(e){setError(e.message);}}},'Save review decision'),
    decision&&h('p',{role:'status'},'Saved: ',decision.disposition),
    error&&h('p',{role:'alert'},error)
  );
}

/* ═══ JSX UI & APPLICATION SHELL ═══ */

