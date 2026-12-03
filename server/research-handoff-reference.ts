type HandoffCount="inventory"|"batches"|"occurrences"|"distinct";
export type HandoffReference={kind:"source";ref:number}|{kind:"count";metric:HandoffCount};

const pairs:Record<string,string>={"[[":"]]","［［":"］］","〔":"〕","【":"】","[":"]","［":"］","(":")","（":"）"};
const counts:Record<string,HandoffCount>={"目录统计":"inventory","目录批次数":"batches","目录条目数":"occurrences","目录去重数":"distinct"};
const opening=/(\[\[|［［|〔|【|\[|［|（|\()[ \t　]*(来源|source|目录统计|目录批次数|目录条目数|目录去重数)(?=[ \t　:：\r\n\]］〕】)）]|$)/giu;
const remainder=/^([^\r\n\[\]［］〔〕【】()（）]*)(\]\]|］］|\]|］|〕|】|\)|）)?/u;
const sourceNumber=/^[ \t　]*[:：][ \t　]*([0-9０-９]+)[ \t　]*$/u;
const startsNumericSource=/^[ \t　]*[:：][ \t　]*[+\-＋－0-9０-９]/u;

function escaped(text:string,index:number){
 let slashes=0;
 while(text[index-slashes-1]==="\\")slashes++;
 return slashes%2===1;
}

function proseReferences(text:string,resolve:(reference:HandoffReference)=>string,invalid:()=>never){
 let result="",last=0;
 for(const match of text.matchAll(opening)){
  const start=match.index!,after=start+match[0].length;
  if(start<last||escaped(text,start))continue;
  const [,left,label]=match;
  const [suffix,body,right]=remainder.exec(text.slice(after))!;
  const reserved=left==="[["||left==="［［";
  const isSource=label==="来源"||label.toLowerCase()==="source";
  if(!reserved&&(!isSource||!startsNumericSource.test(body)))continue;
  const end=after+suffix.length;
  const next=text[end];
  // Source-looking link text or a reference definition belongs to Markdown.
  if(left==="["&&(text[start-1]==="!"||next==="("||next==="["||next===":"))continue;
  if(right!==pairs[left])invalid();
  let reference:HandoffReference;
  if(isSource){
   const digits=sourceNumber.exec(body)?.[1];
   if(!digits)invalid();
   const normalized=digits.replace(/[０-９]/gu,digit=>String(digit.charCodeAt(0)-0xff10));
   const ref=Number(normalized);
   if(normalized[0]==="0"||!Number.isSafeInteger(ref))invalid();
   reference={kind:"source",ref};
  }else{
   if(body.trim())invalid();
   reference={kind:"count",metric:counts[label]};
  }
  result+=text.slice(last,start)+resolve(reference);
  last=end;
 }
 return result+text.slice(last);
}

/** Keep literal Markdown spans as written. This parser only interprets
 * the explicitly labelled catalogue grammar in prose. */
export function projectHandoffReferences(text:string,resolve:(reference:HandoffReference)=>string,invalid:()=>never){
 // A fence is closed by the same delimiter and at least its original length.
 const fenceLine=/^(?: {0,3}>[ \t]?)*(?:[ \t]*[-+*][ \t]+)?[ \t]*([`]{3,}|~{3,})([^\r\n]*)/u;
 const inline=/<(code|pre)\b[^>]*>[\s\S]*?<\/\1\s*>|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\2(?!`)|!?\[(?:\\.|[^\]\r\n])*\]\((?:\\.|[^)\r\n])*\)/giu;
 function renderProse(block:string){
  let result="",last=0;
  inline.lastIndex=0;
  for(let match=inline.exec(block);match;match=inline.exec(block)){
   const start=match.index;
   if(escaped(block,start)){inline.lastIndex=start+1;continue;}
   result+=proseReferences(block.slice(last,start),resolve,invalid)+match[0];
   last=start+match[0].length;
  }
  return result+proseReferences(block.slice(last),resolve,invalid);
 }
 let result="",prose="",fence:string|undefined;
 for(const line of text.match(/[^\n]*\n|[^\n]+$/gu)??[]){
  const match=fenceLine.exec(line);
  if(fence!==undefined){
   result+=line;
   if(match&&match[1][0]===fence[0]&&match[1].length>=fence.length&&!match[2].trim())fence=undefined;
  }else if(match){
   result+=renderProse(prose)+line;
   prose="";
   fence=match[1];
  }else if(/^(?: {4}|\t)/u.test(line)){
   result+=renderProse(prose)+line;
   prose="";
  }else{
   prose+=line;
  }
 }
 return result+renderProse(prose);
}
