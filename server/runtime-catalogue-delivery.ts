import {hasReadWebExcerpt} from "../src/domain/web-preview";
import type {AnswerReference,DiscoveryResponse} from "../src/domain/types";
import type {WorkspaceDiscoveryItem} from "../src/domain/workspace-discovery";
import {validObservationEvidence} from "./observation-check-contract";

const clockTime=/(?<![\d:])\d{1,2}[:：]\d{2}(?!\d)|\b(?:1[0-2]|0?[1-9])\s*(?:a\.?m\.?|p\.?m\.?(?![a-z]))\b|(?:凌晨|上午|早上|中午|下午|晚上)\s*[零〇一二两三四五六七八九十\d]{1,3}\s*[点时]/iu;
const duration=/(?<!弧)\d+(?:\.\d+)?[\s-]*(?:毫秒|秒钟?|分钟|小时|天|周)|\b\d+(?:\.\d+)?[\s-]*(?:ms|s|sec(?:ond)?s?|min(?:ute)?s?|h|hrs?|hours?|days?|weeks?)\b/iu;
const cadence=/(?:周期|(?:每|逐)(?:秒|分|小时|日|天|周|月|年)|(?:一|每)(?:天|日|周|小时)\s*[零〇一二两三四五六七八九十\d]+\s*次|\b(?:hourly|daily|weekly|monthly|annually|half[-\s]orbit)\b|半轨)/iu;
const timeField=/观测时[刻间]|时制|(?<!重)(?<!重新)采样|(?:时间|观测|产出|合成|采集)间隔|时间分辨率|时长|过境|重访|(?:采集|记录|测量|测录|观测)(?:的)?(?:间隔|周期|频率|时刻|时次|[一1]次)|标称周期|\b(?:sampling|sample rate|temporal resolution|output cadence|revisit|overpass|duration|time zone|interval)\b/iu;
const stepField=/步长|时间步(?:进|距)?|\b(?:time[ -]?step|(?:temporal|scene|product) step)\b/iu;
const timeStepLabel=/(?:时间|产品|场景|文件)(?:的)?步长|时间步(?:进|距)?|\b(?:time[ -]?step|(?:temporal|scene|product) step)\b/iu;
const catalogueAssertion=/目录(?:里|中)的[^。；\n]{1,140}(?:代表|表示|属于|是|指的是)|目录(?:原文|明写|明载|记载|写明|说明|条目)|原资料(?:明确|明写)|\b(?:catalog(?:ue)? (?:states|says|specifies)|the (?:dataset|record) (?:states|specifies))\b/iu;
const sourceColumn=/来源|条目|资料|产品|数据集|出处|\b(?:source|item|dataset|product|reference)\b/iu;
const timeGrouping=/实测采样|观测采样|观测间隔.*(?:明写|分.{0,4}类)|(?:产品)?(?:产出|合成)间隔|重访间隔|\b(?:measured sampling|sampling intervals|output intervals)\b/iu;
const sourceLabel=/^\s*(?:[-*+]\s+|\d+[.)、]\s*)?\*{0,2}(?:真[· ]*)?(?:(?:实际|实测|标称|产品级|原文件)\s*)?(?:(?:观测|采集|产品|轨道|文件)?(?:采样间隔|观测间隔|观测时刻|产出间隔|合成间隔|采集时长|文件时长|过境(?:时刻|间隔)|重访间隔|时制|采样率)(?:或)?){1,2}\*{0,2}\s*[:：]\s*$/iu;
const listItem=/^\s*(?:[-+*]|\d+[.)、])\s+/u;
const sharedSubject=/^[\s>*_~-]*(?:上述|以上|这些|两者|二者|它们|各条|各项|各资料|各产品|各自|[本该上前同]一?组|所有|全部|均|皆|都|(?:each|both|all|these|the (?:above|listed|previous))\b)/iu;
const sourceClaim=/目录|原文|原句|已保存|现有条目|批次|\b(?:catalog(?:ue)?|the source|available evidence)\b/iu;
const qualifiedNoValue=/未(?:见|给出|列出|载|提供|在.{0,24}出现)|无(?:实测|原位|台站|站号|观测|证据)|没有|\b(?:not (?:stated|provided)|no (?:value|record))\b/iu;
const definitionColumn=/^\s*(?:定义(?:项|字段)?|指标|字段(?:名|定义)?|问题|核对项|\b(?:definition|field|metric)\b)\s*$/iu;
const evidenceStatusColumn=/是否.{0,15}(?:明写|明载|记载|给出)|(?:现有来源|可见证据).{0,24}(?:有无|明写|明载|记载)|\b(?:evidence status|is it stated|stated in .{0,24}sources)\b/iu;
const dependsOnValue=/该(?:数值|值|时刻|间隔|周期)的|^(?:物理)?含义$|可比较性|\b(?:meaning|interpretation|comparability)\b/iu;
const inheritsValue=/^[\s>*_~-]*(?:同上|同前|同前一(?:条|项|组)|如上|沿用上述|沿用前(?:项|条)|同一(?:时刻|间隔|周期|频率|时制)|ditto\b|same as (?:above|(?:the )?previous)\b|as above\b)/iu;
const interpretsValue=/^[\s>*_~-]*(?:(?:(?:这|该|上述|以上)(?:些|一)?(?:个|项)?(?:数值|时刻|间隔|周期|频率|时间)?|它)(?:都|均)?(?:是|为|指|表示|代表|对应|等于)|(?:this|these|that)(?: (?:value|time|interval|times|values))? (?:is|are|means?|represents?)\b)/iu;
const comparable=/^[\s*_]*(?:(?:可以|可|能)(?:直接|互相|相互)?(?:比较|对照|配对)|(?:directly )?comparable)[\s*_。.!]*$/iu;
const missingField=/缺什么|尚缺|还需|仍需|待补|需补|还缺|说明里.*没有|\b(?:missing|follow.up|still require)\b/iu;
const statedClock=/的\s*[“"'「]?\d{1,2}[:：]\d{2}[^。；\n]{0,32}(?:是|为|属于|即)|\b(?:occurs?|takes? place|scheduled|reported)\s+at\s+\d/iu;
const plannedTime=/^(?:\s|[-*>]|\d+[.)])*(?:例如|比如|假设|建议|拟定|拟按|将按|可以|先将|请在|(?:for example|suppose|we (?:could|can)|let(?:'s| us))\b)/iu;
const singularSource=/^\s*(?:但|然而|不过|且|并|因此|所以|but\b|and\b|so\b)?\s*(?:它|其(?!中|余)|该(?:条|产品|来源|资料|记录)|(?:it|its|this (?:record|source|item))\b)/iu;
const procedure=/^\s*(?:建议|假设|例如|拟定|拟按|请在|(?:(?:独立)?(?:实验|分析|核验|复核|对照)\s*)?(?:先|再)(?:按|用|以|对|取|做|检验|核验|比较|绘制)|(?:for example|suppose|we (?:could|can)|let(?:'s| us))\b)/iu;
const independentLimit=/^\s*(?:但|然而|不过|且|并|but\b)?\s*(?:(?:不能|不应|不宜|不可|不得)(?:直接)?(?:视作|视为|等同|换算|推断|外推|比较)|不是(?:实地|现场|原位|原始)观测|(?:目录)?(?:版次|版本|口径)(?:仍|还)?待(?:原文)?(?:核对|确认|核实|查证)|(?:can(?:not|'t)|should not)\s+(?:infer|treat|equate|convert|compare)\b)/iu;
const qualifies=/^\s*(?:但|然而|不能|不宜|不适用|不是|并非|仍需|仍要|需先|可作为|无|未|没有|且|but\b)/iu;
const segmenter=new Intl.Segmenter("en",{granularity:"sentence"});
const maxItems=24;
const maxSentences=2;
export type CatalogueDeliveryIdentity={batchId:string;operationId:string;itemId:string};
type CatalogueRow={batchId:string;operationId:string;item:WorkspaceDiscoveryItem};
type EvidenceSentence={text:string;meaning:string;complete:boolean};
type CitationLookup={catalogue:CatalogueRow[];verified?:AnswerReference;ambiguous?:true};
type ClaimScope={catalogue:CatalogueRow[];verified:AnswerReference[];wrongReference:boolean;sourceUnclear:boolean};

const normalize=(value:string)=>value.normalize("NFKC").toLowerCase();
const escapedRegExp=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");

/** Split Markdown fields or prose at the outer level, never inside a link,
 * quoted expression, inline code or a parenthesized enumeration. */
function splitOutside(text:string,delimits:(character:string,rest:string,index:number)=>boolean,keepDelimiter=false){
 const parts:string[]=[];
 const brackets=new Map(Object.entries({"(" :")","（":"）","[":"]","【":"】","〔":"〕","{":"}","“":"”","‘":"’","「":"」","『":"』","《":"》",'"':'"'}));
 const pending:string[]=[];
 const emphasis:string[]=[];
 let start=0,code=0;
 for(let index=0;index<text.length;index++){
  const character=text[index];
  if(character==="\\"){index++;continue;}
  if(character==="`"){
   let end=index+1;
   while(text[end]==="`")end++;
   const size=end-index;
   if(code===size)code=0;
   else if(!code)code=size;
   index=end-1;continue;
  }
  if(code)continue;
  if(character===pending.at(-1)){pending.pop();continue;}
  const close=brackets.get(character);
  if(close){pending.push(close);continue;}
  if(!pending.length&&keepDelimiter&&"*_~".includes(character)){
   const marker=/^(?:\*{1,3}|_{1,3}|~~)/u.exec(text.slice(index))?.[0];
   if(marker){
    const before=text[index-1]??" ",after=text[index+marker.length]??" ";
    if(emphasis.at(-1)===marker&&!/\s/u.test(before))emphasis.pop();
    else if(!/\s/u.test(after)&&!(character==="_"&&/\w/u.test(before)&&/\w/u.test(after)))emphasis.push(marker);
    index+=marker.length-1;continue;
   }
  }
  if(!pending.length&&delimits(character,text.slice(index+1),index)){
   let end=index+1;
   // Keep complete emphasis spans intact. A sentence terminator immediately
   // before their closing markers belongs to that same span.
   if(emphasis.length){
    for(const marker of emphasis.slice().reverse()){
     if(!text.startsWith(marker,end))break;
     end+=marker.length;
    }
    if(end!==index+1+emphasis.join("").length)continue;
    emphasis.length=0;
   }
   parts.push(text.slice(start,keepDelimiter?end:index));start=end;index=end-1;
  }
 }
 return [...parts,text.slice(start)];
}
const tableCells=(line:string)=>splitOutside(line,character=>character==="|");
function claimClauses(text:string){
 return splitOutside(text,(character,rest)=>"。；;".includes(character)||
  "，,".includes(character)&&qualifies.test(rest),true);
}
function deliveryUnits(text:string){
 const periods=new Set<number>();
 if(text.includes("."))for(const {segment,index} of segmenter.segment(text)){
  const end=segment.search(/\.(?=[*_~]*\s*$)/u);
  if(end>=0)periods.add(index+end);
 }
 return splitOutside(text,(character,_rest,index)=>"。！？!?；;".includes(character)||periods.has(index),true);
}
const qualifiers=(text:string)=>splitOutside(text,(character,rest)=>"，,".includes(character)&&qualifies.test(rest),true);
const semicolonEnd=/[;；](?=[*_~]*\s*$)/u;
function wholeEmphasis(text:string){
 const match=/^(\s*)(\*{1,3}|_{1,3}|~~)([\s\S]+)\2(\s*)$/u.exec(text);
 if(!match||match[3].includes(match[2]))return {text,wrap:(value:string)=>value};
 return {text:match[3],wrap:(value:string)=>match[1]+match[2]+value.trim()+match[2]+match[4]};
}
function independentQualifier(text:string){
 if(!independentLimit.test(text)&&!procedure.test(text))return false;
 // Only a complete, source-free methodological limit or request for
 // verification can stand alone. A dependent interpretation is not one.
 const parts=splitOutside(text.trim(),character=>"，,；;。！？!?".includes(character));
 return parts.slice(1).every(part=>!part.trim());
}
function referenceMatches(ref:AnswerReference,row:CatalogueRow){
 return ref.kind==="asset"?ref.id===row.item.id:!!row.item.url&&ref.url===row.item.url;
}
function evidenceRows(result:DiscoveryResponse,bindings:ReadonlyMap<number,CatalogueDeliveryIdentity>){
 const rows=(result.workspaceDiscoveries??[]).flatMap(batch=>batch.items.map(item=>({operationId:batch.operationId,batchId:batch.batchId,item})));
 // The archived source link or asset binds the same inventory used for display.
 const citations=(result.answerNotes?.references??[]).map((reference,index):CitationLookup=>{
  const fact=result.answerReferenceFacts?.find(fact=>fact.citationNumber===index+1);
  const verified=reference.kind==="asset"&&reference.evidenceLevel==="observation-file"&&validObservationEvidence(reference.observationEvidence)||
   reference.kind==="web"&&fact?.savedSource?.url===reference.url&&hasReadWebExcerpt(fact.savedSource);
  if(verified)return {verified:reference,catalogue:[]};
  const known=bindings.get(index+1);
  const matches=rows.filter(row=>referenceMatches(reference,row)&&(!known||
   known.operationId===row.operationId&&known.batchId===row.batchId&&known.itemId===row.item.id));
  const catalogueOnly=reference.kind==="asset"&&reference.evidenceLevel==="catalogue-record"||!!fact?.datasetMetadata;
  return matches.length>1||!matches.length&&(!!known||catalogueOnly)?{catalogue:[],ambiguous:true}:{catalogue:matches};
 });
 return {rows,citations};
}
function rangeRows(line:string,rows:CatalogueRow[]){
 const ranged:CatalogueRow[]=[];
 let incomplete=false;
 for(const found of line.matchAll(/([\w.-]+:)0*(\d+)`?\s*(?:[-–—~至]|…+|\.{2,}|\bto\b)\s*`?(?:([\w.-]+:))?0*(\d+)/giu)){
  const [,prefix,lo,rightPrefix,hi]=found;
  if(rightPrefix&&prefix!==rightPrefix)continue;
  const start=Number(lo),end=Number(hi);
  const matches=rows.filter(({item})=>{
   if(!item.id.startsWith(prefix))return false;
   const suffix=item.id.slice(prefix.length);
   return /^\d+$/u.test(suffix)&&Number(suffix)>=start&&Number(suffix)<=end;
  });
  if(!matches.length)continue;
  ranged.push(...matches);
  incomplete||=!Number.isSafeInteger(end)||new Set(matches.map(row=>row.item.id)).size!==end-start+1;
 }
 return {ranged,incomplete};
}
/** Resolve a shortened numeric identity only within a list with an explicit
 * catalogue ID of the same namespace and width. Unknown members stay unknown. */
function abbreviatedRows(line:string,rows:CatalogueRow[],named:CatalogueRow[]){
 const series=new Map<string,string>();
 for(const {item} of named){
  const match=item.id.match(/^([\w.-]+:)(\d+)$/u);
  if(match)series.set(match[1]+"/"+match[2].length,match[1]);
 }
 if(series.size!==1)return {matches:[],incomplete:false};
 const [[key,prefix]]=series;
 const width=Number(key.split("/").at(-1));
 const siblings=[...normalize(line).matchAll(/(?:[;；、/,，＋+]|\band\b)\s*`?(\d+)`?(?![\d.:]|\s*(?:毫秒|秒|分钟|小时|年|天|米|月|日|km\b|hz\b))/giu)]
  .map(match=>match[1]).filter(suffix=>suffix.length===width);
 const matches=rows.filter(({item})=>siblings.some(suffix=>item.id===prefix+suffix));
 return {matches,incomplete:siblings.some(suffix=>!matches.some(row=>row.item.id===prefix+suffix))};
}
function attribution(line:string,rows:CatalogueRow[],citations:CitationLookup[]):ClaimScope{
 const numbers=new Set([...line.matchAll(/〔(\d{1,4})〕/gu)].map(match=>Number(match[1])-1));
 let incomplete=false;
 for(const range of line.matchAll(/〔(\d{1,4})〕\s*(?:[-–—~至]|…+|\.{2,}|\bto\b)\s*〔(\d{1,4})〕/giu)){
  const start=Number(range[1])-1,end=Number(range[2])-1;
  incomplete||=start<0||end>=citations.length||end<start;
  for(let i=Math.max(0,start);i<=Math.min(end,citations.length-1);i++)numbers.add(i);
 }
 const indexes=[...numbers].sort((a,b)=>a-b);
 const quoted=indexes.flatMap(index=>citations[index]?.catalogue??[]);
 const folded=normalize(line);
 const named=rows.filter(({item})=>{
  const id=escapedRegExp(normalize(item.id));
  return new RegExp("(?<![\\w.:-])"+id+"(?![\\w.:])","u").test(folded);
 });
 const titled=rows.filter(({item})=>item.title.length>=5&&folded.includes(normalize(item.title)));
 const longest=titled.filter(({item})=>!titled.some(other=>other.item.title.length>item.title.length&&normalize(other.item.title).includes(normalize(item.title))));
 const {ranged,incomplete:missingRows}=rangeRows(line,rows);
 const abbreviated=abbreviatedRows(line,rows,named);
 const concrete=[...named,...ranged,...abbreviated.matches];
 const aliases=concrete.length?[]:longest.length?longest:rows.filter(({item})=>!!item.url&&folded.includes(normalize(item.url)));
 const asserted=[...new Set([...concrete,...aliases])];
 const wrongReference=quoted.length>0&&asserted.some(row=>!quoted.some(other=>other.item.id===row.item.id));
 const matching=quoted.length?asserted.filter(row=>!quoted.some(other=>other.item.id===row.item.id)):[...asserted];
 const ambiguous=matching.some(row=>matching.some(other=>other!==row&&
  (row.item.id===other.item.id&&JSON.stringify(row.item.catalogue)!==JSON.stringify(other.item.catalogue)||
   !concrete.length&&(normalize(row.item.title)===normalize(other.item.title)||!!row.item.url&&row.item.url===other.item.url)&&row.item.id!==other.item.id)));
 const verified=indexes.flatMap(index=>citations[index]?.verified?[citations[index].verified!]:[]);
 const supportedQuotes=wrongReference?quoted.filter(row=>asserted.some(other=>other.item.id===row.item.id)):quoted;
 const catalogue=[...new Set([...supportedQuotes,...(ambiguous?[]:matching)])];
 return {catalogue,wrongReference,sourceUnclear:ambiguous||incomplete||missingRows||abbreviated.incomplete||
  indexes.some(index=>!citations[index]||citations[index]?.ambiguous),verified};
}
function scoped(claim:ClaimScope){
 return claim.catalogue.length>0||claim.verified.length>0||claim.sourceUnclear;
}
function knownScope(claim:ClaimScope){
 return !claim.wrongReference&&!claim.sourceUnclear&&scoped(claim);
}
function singleScope(claim:ClaimScope|undefined):claim is ClaimScope{
 return !!claim&&knownScope(claim)&&claim.catalogue.length+claim.verified.length===1;
}
function combineScopes(left:ClaimScope,right:ClaimScope):ClaimScope{
 return {catalogue:[...new Set([...left.catalogue,...right.catalogue])],verified:[...new Set([...left.verified,...right.verified])],
  wrongReference:left.wrongReference||right.wrongReference,sourceUnclear:left.sourceUnclear||right.sourceUnclear};
}
function sameScope(left:ClaimScope|undefined,right:ClaimScope){
 return !!left&&knownScope(left)&&knownScope(right)&&
  left.catalogue.length===right.catalogue.length&&left.verified.length===right.verified.length&&
  left.catalogue.every(row=>right.catalogue.includes(row))&&left.verified.every(ref=>right.verified.includes(ref));
}
function withoutTitles(value:string,claim:ClaimScope){
 return [...new Set(claim.catalogue.map(row=>row.item.title))].reduce((text,title)=>
  title.length>=5?text.replace(new RegExp(escapedRegExp(title),"giu"),""):text,value);
}
function sourceLead(clause:string,claim:ClaimScope){
 if(!claim.catalogue.length)return "";
 const [first,after]=splitOutside(clause,(character,rest)=>character==="："||character===":"&&/^\s/u.test(rest),true);
 const label=withoutTitles(first,claim);
 return after!==undefined&&!clockTime.test(label)&&!duration.test(label)&&!cadence.test(label)&&!timeField.test(label)?first:"";
}
function withoutClock(value:string){
 const all=new RegExp(clockTime.source,"giu");
 return value.replace(all,"所列时刻").replace(/“所列时刻”|「所列时刻」|所列时刻时刻/gu,"所列时刻");
}
function sentenceMeaning(text:string){
 const fields:ReadonlyArray<readonly [string,RegExp]>=[
  ["观测采样",/\bsampling (?:rate|interval|frequency)\b|(?<!重)(?<!重新)采样(?:间隔|率|频率|一次)|\bsamples? every\b/iu],
  ["文件或场景时长",/\bfiles? (?:containing|contain|spanning)\b|\b(?:file|scene) duration\b|\b\d+(?:\.\d+)?[- ](?:seconds?|minutes?|hours?)[- ](?:scenes?|files?)\b|(?:文件|场景)(?:时长|分段)|连续.{1,28}(?:写入|组成|存为).{0,8}文件/iu],
  ["产品产出或合成",/\b(?:available at .{0,32}intervals|daily composite|composite of daily estimates|gridded daily estimates|product output|output cadence)\b|(?:产出|合成|产品供应)间隔|每(?:隔)?.{1,16}(?:输出|产出|发布)(?:一幅|一次|一份|一个)/iu],
  ["时间步长",timeStepLabel],
  ["过境时刻",/\b(?:overpass|ascending|descending)\b|过境|升轨|降轨/iu],
  ["重访",/\brevisit\b|重访/iu],
  ["标称记录周期",/标称记录周期|\bnominal (?:recording|logging) (?:period|interval|cadence)\b/iu],
  ["时制",/\b(?:time zone|local solar time|UTC|GMT)\b|世界时|地方时/iu],
 ];
 const meanings=fields.filter(([,pattern])=>pattern.test(text)).map(([label])=>label);
 return meanings.join("、")||"时间口径待核";
}
function evidenceSentences(item:WorkspaceDiscoveryItem,inventory:CatalogueRow[]):EvidenceSentence[]{
 const description=item.catalogue?.description;
 if(!description)return [];
 const folded=normalize(description),ownTitle=normalize(item.title);
 const siblings=inventory.map(row=>row.item).filter(other=>other.id!==item.id);
 const shared=siblings.some(other=>other.catalogue?.description===description||
  other.title.length>=5&&!ownTitle.includes(normalize(other.title))&&folded.includes(normalize(other.title)));
 const evidence:EvidenceSentence[]=[];
 for(const {segment} of segmenter.segment(description)){
  const text=segment.trim(),sentence=normalize(text);
  if(shared&&!sentence.includes(ownTitle)&&!sentence.includes(normalize(item.id)))continue;
  const meaning=sentenceMeaning(text);
  const hasQuantity=clockTime.test(text)||duration.test(text);
  const explicitGap=!hasQuantity&&timeField.test(text)&&qualifiedNoValue.test(text);
  if(!(hasQuantity||cadence.test(text)||explicitGap))continue;
  // Old receipts may already be clipped without carrying an excerpt flag.
  const complete=/[.!?。！？]["”’)]*$/u.test(text)&&!/\b(?:[ap]\.m|e\.g|i\.e)\.$/iu.test(text);
  evidence.push({text,meaning:explicitGap?"目录明确说明未载该字段":meaning,complete});
 }
 const complete=evidence.filter(sentence=>sentence.complete);
 return complete.length?complete.slice(0,maxSentences):evidence.slice(0,1);
}
function literal(value:string){
 // Literal source copy cannot introduce a second citation or Markdown control.
 return value.replace(/[〔〕]/gu,mark=>mark==="〔"?"［":"］").replace(/[\\`*_[\]{}<>|]/gu,"\\$&");
}
function evidencePresentation(rows:CatalogueRow[],inventory:CatalogueRow[],references:AnswerReference[],bindings:ReadonlyMap<number,CatalogueDeliveryIdentity>,unresolved:boolean){
 const lines:string[]=[];
 const seen=new Set<string>();
 for(const row of rows){
  const {item}=row;
  const identity=JSON.stringify([item.id,item.catalogue?.version,item.catalogue?.description]);
  if(seen.has(identity))continue;
  seen.add(identity);
  if(seen.size>maxItems){unresolved=true;break;}
  const index=references.findIndex((ref,offset)=>{
   const known=bindings.get(offset+1);
   return !!known&&known.operationId===row.operationId&&known.batchId===row.batchId&&known.itemId===item.id&&referenceMatches(ref,row);
  });
  const label=item.catalogue?.level==="literature-index"?"文献索引说明":"目录说明";
  const source=literal(item.title)+"（"+literal(item.id)+(item.catalogue?.version?"，版本 "+literal(item.catalogue.version):"")+"）"+(index<0?"":"〔"+(index+1)+"〕");
  const facts=evidenceSentences(item,inventory);
  const note=item.catalogue?.descriptionExcerpt?"，原条目说明为节选":"";
  lines.push("- **"+source+"** · "+label+note+(facts.length
   ?"\n"+facts.map(f=>f.complete?"  - "+f.meaning+"，原句「"+literal(f.text)+"」":"  - 可见节选「"+literal(f.text)+"」。句末未取得，完整时间定义待核。").join("\n")
   +"\n  - 原句之外的时点和间隔待核。":"\n  - 本条现有说明没有可逐字复核的完整时间原句，待核。"));
 }
 if(unresolved||!lines.length)lines.push("- 其余时点和间隔缺少能逐条核对的来源绑定，待核。");
 return "### 逐条目录时间依据\n\n"+lines.join("\n");
}

/** Project bounded original sentences instead of an unsupported time assertion.
 * This evaluates delivery text and has no effect on tool or research decisions. */
export function groundCatalogueTimeDelivery(result:DiscoveryResponse,bindings:ReadonlyMap<number,CatalogueDeliveryIdentity>=new Map()):string{
 const {rows,citations}=evidenceRows(result,bindings);
 if(!rows.length&&!citations.some(citation=>citation.ambiguous)&&!catalogueAssertion.test(result.message))return result.message;
 const removed=new Set<number>(),revised=new Map<number,string>(),subjects:CatalogueRow[]=[];
 let unresolved=false,fence="",heading:number|undefined,label:number|undefined,nearest:ClaimScope|undefined,listed:ClaimScope|undefined;
 let blank=false,priorTime=false,paragraphWithdrew=false;
 let paragraphStanding:ClaimScope|undefined;
 function resetParagraph(){
  paragraphWithdrew=false;paragraphStanding=undefined;
 }
 const lines=result.message.split(/\r?\n/u);
 function guard(value:string,claim:ClaimScope,options:{temporal?:boolean;counts?:boolean;catalogueField?:boolean;inherits?:boolean}={}){
  const {temporal,counts,catalogueField,inherits}=options;
  const claimText=withoutTitles(value,claim),clock=clockTime.test(claimText),span=duration.test(claimText);
  const titleStep=timeStepLabel.test(claimText)&&claim.catalogue.some(({item})=>duration.test(item.title)||clockTime.test(item.title));
  if(!clock&&!span&&!titleStep&&qualifiedNoValue.test(claimText))return false;
  const explicit=catalogueAssertion.test(claimText)||statedClock.test(claimText);
  if(!temporal&&!explicit&&plannedTime.test(claimText))return false;
  const targeted=temporal||label!==undefined||timeField.test(claimText)||explicit||span&&scoped(claim)&&stepField.test(claimText);
  const groupClock=clock&&(scoped(claim)||!!catalogueField||sourceClaim.test(claimText)||statedClock.test(claimText)||/(?:条目|产品|系列)/u.test(claimText));
  const quantified=targeted&&(clock||span||cadence.test(claimText))||groupClock||titleStep||counts&&/\d+\s*(?:条|项)/u.test(claimText);
  if(!quantified&&!inherits)return false;
  if(!claim.catalogue.length){
   if(!claim.sourceUnclear&&(claim.verified.length||!catalogueField&&!counts&&!catalogueAssertion.test(value)&&!groupClock&&!inherits))return false;
   unresolved=true;
  }else{
   if(!claim.sourceUnclear&&!claim.wrongReference&&claim.catalogue.every(row=>claim.verified.some(ref=>referenceMatches(ref,row))))return false;
   subjects.push(...claim.catalogue);
   unresolved||=claim.wrongReference||claim.sourceUnclear;
  }
  if(heading!==undefined&&timeGrouping.test(lines[heading]))removed.add(heading);
  if(label!==undefined)removed.add(label);
  return true;
 }
 function replaceClaim(value:string,scope:ClaimScope,options:Parameters<typeof guard>[2]={},inheritTime=false,inquiry=false,
  priorWithdrawal=false,standing?:ClaimScope){
  const prefix=/^\s*(?:(?:[-+*]|\d+[.)、])\s+)?/u.exec(value)![0];
  let changed=false,withdrew=priorWithdrawal,gap=false;
  const survivors:string[]=[];
  function closePrevious(){
   const previous=survivors.at(-1);
   if(previous!==undefined)survivors[survivors.length-1]=previous.replace(semicolonEnd,mark=>mark===";"?".":"。");
  }
  function retain(text:string){
   if(gap){
    closePrevious();
    if(survivors.length&&!/\s$/u.test(survivors.at(-1)!))survivors.push(" ");
    text=text.trimStart();
   }
   survivors.push(text);gap=false;
  }
  for(const unit of deliveryUnits(value.slice(prefix.length))){
   if(!unit.trim())continue;
   const marked=wholeEmphasis(unit),own=attribution(marked.text,rows,citations);
   const continuation=!scoped(own)&&singleScope(standing)&&singularSource.test(marked.text)?standing:undefined;
   const unitScope=sharedSubject.test(marked.text)?combineScopes(scope,own):scoped(own)?own:continuation??scope;
   // Once the paragraph, item or cell loses a source assertion, another
   // sentence needs its own binding or a self-contained source-free method.
   const needsSource=withdrew&&!knownScope(own)&&!continuation&&(scoped(own)||!independentQualifier(marked.text));
   let lead="",cut=false,rewritten=false;
   let leadScope:ClaimScope|undefined;
   const kept:string[]=[],independent:string[]=[];
   for(const piece of qualifiers(marked.text)){
    const local=attribution(piece,rows,citations);
    const claim=sharedSubject.test(piece)?combineScopes(unitScope,local):scoped(local)?local:unitScope;
    const inherits=(inheritTime||changed||rewritten)&&(inheritsValue.test(piece)||interpretsValue.test(piece)&&timeField.test(piece));
    if(!guard(piece,claim,{...options,inherits})){
     kept.push(piece);
     // A qualifier can stand alone only as a general limit, or when an
     // intact preceding unit still binds exactly the same source.
     if(!scoped(local)&&independentQualifier(piece)||singularSource.test(piece)&&
      singleScope(standing)&&sameScope(standing,unitScope))independent.push(piece);
     continue;
    }
    rewritten=true;
    if(inquiry&&clockTime.test(piece)&&!statedClock.test(piece)&&!catalogueAssertion.test(piece)){
     kept.push(withoutClock(piece));continue;
    }
    cut=true;
    const candidate=sourceLead(piece,claim);
    // A known source list alone makes no temporal assertion. An erroneous
    // citation in the deleted predicate does not invalidate that source list.
    if(candidate){
     const names=attribution(candidate,rows,citations);
     if(sameScope(names,{...claim,wrongReference:false})){lead=candidate;leadScope=names;}
    }
   }
   if(!rewritten&&!needsSource){
    retain(unit);
    if(knownScope(own))standing=own;
   }else if(!cut&&!needsSource){
    retain(marked.wrap(kept.join("")));
   }else{
    // Splicing arbitrary comma fragments could reattach a predicate to a
    // different surviving source. Keep only proven independent language.
    const qualified=independent.join("").trim();
    gap=true;
    if(lead)retain(marked.wrap(lead+" 时间值见逐条目录时间依据。"));
    if(qualified)retain(marked.wrap(qualified));
    withdrew=true;gap=true;standing=leadScope;
   }
   changed||=rewritten||needsSource;
  }
  if(gap)closePrevious();
  const replacement=survivors.join("").trim();
  return {text:changed?(replacement?prefix+replacement:""):undefined,withdrew,standing};
 }
 for(let index=0;index<lines.length;index++){
  const line=lines[index],start=line.match(/^\s*(`{3,}|~{3,})/u)?.[1];
  if(start){
   if(!fence)fence=start;
   else if(start[0]===fence[0]&&start.length>=fence.length)fence="";
   nearest=undefined;listed=undefined;priorTime=false;resetParagraph();
   continue;
  }
  if(fence)continue;
  if(!line.trim()){blank=true;priorTime=false;resetParagraph();continue;}
  if(/^\s*#{1,6}\s+/u.test(line)||/^\s*\*\*[^*]+\*\*\s*$/u.test(line)){
   heading=index;label=undefined;listed=undefined;nearest=undefined;blank=false;priorTime=false;resetParagraph();continue;
  }
  if(sourceLabel.test(line)){label=index;listed=undefined;nearest=undefined;blank=false;priorTime=false;resetParagraph();continue;}
  const separator=tableCells(lines[index+1]??"").filter(cell=>cell.trim());
  const headers=tableCells(line);
  if(headers.length>1&&separator.length===headers.filter(cell=>cell.trim()).length&&separator.every(cell=>/^:?-{3,}:?$/u.test(cell.trim()))){
   const temporalColumns=headers.flatMap((cell,no)=>timeField.test(cell)?[no]:[]);
   const sourceTable=headers.some(cell=>sourceColumn.test(cell));
   const definition=headers.findIndex(cell=>definitionColumn.test(cell));
   const summaryTable=definition!==-1&&headers.some(cell=>evidenceStatusColumn.test(cell));
   const otherFields=headers.some((cell,no)=>cell.trim()&&!temporalColumns.includes(no)&&!sourceColumn.test(cell));
   const first=index;index+=2;
   let previousTimeColumns=new Set<number>();
   for(;index<lines.length;index++){
    const row=lines[index],cells=tableCells(row);
    if(cells.length<=1)break;
    const scope=attribution(row,rows,citations);
    const timeSummary=summaryTable&&timeField.test(cells[definition]??"");
    const timeColumns=new Set<number>();
    const affected:{no:number;next:string}[]=[];
    function reviewCell(cell:string,no:number,inherited:boolean){
     const header=headers[no]??"";
     const temporal=temporalColumns.includes(no)||timeSummary&&no!==definition;
     const catalogueField=temporal&&(timeSummary||sourceTable||scoped(scope))||
      (clockTime.test(cell)||duration.test(cell))&&(sourceClaim.test(cell)||scoped(scope));
     if(!cell.trim()||!catalogueField&&!scoped(scope)&&!inherited&&!catalogueAssertion.test(cell))return;
     const next=replaceClaim(cell,scope,{temporal,catalogueField,counts:timeSummary||/目录明写|目录明载/u.test(header)},inherited,missingField.test(header));
     if(next.text===undefined)return;
     timeColumns.add(no);affected.push({no,next:next.text});
    }
    cells.forEach((cell,no)=>reviewCell(cell,no,previousTimeColumns.has(no)));
    if(timeColumns.size)cells.forEach((cell,no)=>{
     if(!timeColumns.has(no)&&dependsOnValue.test(headers[no]??""))reviewCell(cell,no,true);
    });
    previousTimeColumns=timeColumns;
    if(!affected.length)continue;
    if(!otherFields&&affected.every(({no})=>temporalColumns.includes(no))&&affected.every(({next})=>!next))removed.add(index);
    else{
     for(const {no,next} of affected){
      const replacement=next?(next.includes("逐条目录时间依据")||missingField.test(headers[no]??"")?next:"见逐条目录时间依据；"+next):"待核，见逐条目录时间依据";
      cells[no]=" "+replacement+" ";
     }
     for(const [no,cell] of cells.entries()){
      const header=headers[no]??"";
      if(timeSummary&&evidenceStatusColumn.test(header)&&!qualifiedNoValue.test(cell)&&!timeColumns.has(no))cells[no]=" 待逐条核对 ";
      else if(dependsOnValue.test(header)&&comparable.test(cell))cells[no]=" 待核各条时间口径后再比较 ";
     }
     revised.set(index,cells.join("|"));
    }
   }
   if(lines.slice(first+2,index).every((_line,offset)=>removed.has(first+2+offset))){
    removed.add(first);removed.add(first+1);
   }
   index--;nearest=undefined;listed=undefined;blank=false;priorTime=false;resetParagraph();continue;
  }
  const own=attribution(line,rows,citations);
  if(listItem.test(line))resetParagraph();
  const repeated=sharedSubject.test(line)||claimClauses(line).some(part=>sharedSubject.test(part));
  const continuation=priorTime&&(inheritsValue.test(line)||interpretsValue.test(line));
  const prior=repeated?(listed??nearest):!blank&&(!listItem.test(line)||continuation)?nearest:undefined;
  const scope=prior?(scoped(own)?combineScopes(prior,own):prior):own;
  const next=replaceClaim(line,scope,{counts:/观测间隔.{0,25}(?:明写|明载)/u.test(line)},continuation,false,paragraphWithdrew,paragraphStanding);
  paragraphWithdrew=next.withdrew;
  paragraphStanding=next.standing;
  if(next.text!==undefined){
   if(next.text)revised.set(index,next.text);
   else removed.add(index);
  }
  if(listItem.test(line)&&scoped(own))listed=listed?combineScopes(listed,own):own;
  else if(!listItem.test(line)&&!repeated)listed=undefined;
  if(scoped(own))nearest=own;
  else if(blank&&!repeated)nearest=undefined;
  blank=false;
  priorTime=next.text!==undefined;
 }
 if(!removed.size&&!revised.size)return result.message;
 const prose=lines.flatMap((line,index)=>removed.has(index)?[]:[revised.get(index)??line]).join("\n").trim();
 return [prose,evidencePresentation(subjects,rows,result.answerNotes?.references??[],bindings,unresolved)].filter(Boolean).join("\n\n");
}
