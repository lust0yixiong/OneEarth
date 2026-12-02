import {hasReadWebExcerpt} from "../src/domain/web-preview";
import type {AnswerReference,DiscoveryResponse} from "../src/domain/types";
import type {WorkspaceDiscoveryItem} from "../src/domain/workspace-discovery";
import {validObservationEvidence} from "./observation-check-contract";

const clockTime=/(?<![\d:])\d{1,2}[:：]\d{2}(?!\d)|\b(?:1[0-2]|0?[1-9])\s*(?:a\.?m\.?|p\.?m\.?(?![a-z]))\b|(?:凌晨|上午|早上|中午|下午|晚上)\s*[零〇一二两三四五六七八九十\d]{1,3}\s*[点时]/iu;
const duration=/(?<!弧)\d+(?:\.\d+)?[\s-]*(?:毫秒|秒钟?|分钟|小时|天|周)|\b\d+(?:\.\d+)?[\s-]*(?:ms|s|sec(?:ond)?s?|min(?:ute)?s?|h|hrs?|hours?|days?|weeks?)\b/iu;
const cadence=/(?:周期|(?:每|逐)(?:秒|分|小时|日|天|周|月|年)|\b(?:hourly|daily|weekly|monthly|annually|half[-\s]orbit)\b|半轨)/iu;
const timeField=/观测时[刻间]|时制|(?<!重)(?<!重新)采样|(?:时间|观测|产出|合成|采集)间隔|时间分辨率|时长|过境|重访|\b(?:sampling|sample rate|temporal resolution|output cadence|revisit|overpass|duration|time zone|interval)\b/iu;
const catalogueAssertion=/目录(?:里|中)的[^。；\n]{1,140}(?:代表|表示|属于|是|指的是)|目录(?:原文|明写|明载|记载|写明|说明|条目)|原资料(?:明确|明写)|\b(?:catalog(?:ue)? (?:states|says|specifies)|the (?:dataset|record) (?:states|specifies))\b/iu;
const sourceColumn=/来源|条目|资料|产品|数据集|出处|\b(?:source|item|dataset|product|reference)\b/iu;
const timeGrouping=/实测采样|观测采样|观测间隔.*(?:明写|分.{0,4}类)|(?:产品)?(?:产出|合成)间隔|重访间隔|\b(?:measured sampling|sampling intervals|output intervals)\b/iu;
const sourceLabel=/^\s*(?:[-*+]\s+|\d+[.)、]\s*)?\*{0,2}(?:真[· ]*)?(?:(?:实际|实测|标称|产品级|原文件)\s*)?(?:(?:观测|采集|产品|轨道|文件)?(?:采样间隔|观测间隔|观测时刻|产出间隔|合成间隔|采集时长|文件时长|过境(?:时刻|间隔)|重访间隔|时制|采样率)(?:或)?){1,2}\*{0,2}\s*[:：]\s*$/iu;
const segmenter=new Intl.Segmenter("en",{granularity:"sentence"});
const maxItems=24;
const maxSentences=2;
export type CatalogueDeliveryIdentity={batchId:string;operationId:string;itemId:string};
type CatalogueRow={batchId:string;operationId:string;item:WorkspaceDiscoveryItem};
type EvidenceSentence={text:string;meaning:string;complete:boolean};
type CitationLookup={catalogue:CatalogueRow[];verified?:AnswerReference;ambiguous?:true};

const normalize=(value:string)=>value.normalize("NFKC").toLowerCase();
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
  return matches.length>1||known&&!matches.length?{catalogue:[],ambiguous:true}:{catalogue:matches};
 });
 return {rows,citations};
}
function rangeRows(line:string,rows:CatalogueRow[]){
 const ranged:CatalogueRow[]=[];
 let incomplete=false;
 for(const found of line.matchAll(/([\w.-]+:)0*(\d+)`?\s*[-–—~至]\s*`?(?:([\w.-]+:))?0*(\d+)/gu)){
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
function attribution(line:string,rows:CatalogueRow[],citations:CitationLookup[]){
 const numbers=new Set([...line.matchAll(/〔(\d{1,4})〕/gu)].map(match=>Number(match[1])-1));
 let incomplete=false;
 for(const range of line.matchAll(/〔(\d{1,4})〕\s*[-–—~至]\s*〔(\d{1,4})〕/gu)){
  const start=Number(range[1])-1,end=Number(range[2])-1;
  incomplete||=start<0||end>=citations.length||end<start;
  for(let i=Math.max(0,start);i<=Math.min(end,citations.length-1);i++)numbers.add(i);
 }
 const indexes=[...numbers].sort((a,b)=>a-b);
 const quoted=indexes.flatMap(index=>citations[index]?.catalogue??[]);
 const folded=normalize(line);
 const named=rows.filter(({item})=>{
  const id=normalize(item.id).replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
  return new RegExp("(?<![\\w.:-])"+id+"(?![\\w.:])","u").test(folded);
 });
 const titled=rows.filter(({item})=>item.title.length>=5&&folded.includes(normalize(item.title)));
 const longest=titled.filter(({item})=>!titled.some(other=>other.item.title.length>item.title.length&&normalize(other.item.title).includes(normalize(item.title))));
 const {ranged,incomplete:missingRows}=rangeRows(line,rows);
 const concrete=[...named,...ranged];
 const aliases=concrete.length?[]:longest.length?longest:rows.filter(({item})=>!!item.url&&folded.includes(normalize(item.url)));
 const asserted=[...new Set([...concrete,...aliases])];
 const wrongReference=quoted.length>0&&asserted.some(row=>!quoted.some(other=>other.item.id===row.item.id));
 const matching=quoted.length?asserted.filter(row=>!quoted.some(other=>other.item.id===row.item.id)):[...asserted];
 const ambiguous=matching.some(row=>matching.some(other=>other!==row&&
  (row.item.id===other.item.id&&JSON.stringify(row.item.catalogue)!==JSON.stringify(other.item.catalogue)||
   !concrete.length&&(normalize(row.item.title)===normalize(other.item.title)||!!row.item.url&&row.item.url===other.item.url)&&row.item.id!==other.item.id)));
 const verified=indexes.flatMap(index=>citations[index]?.verified?[citations[index].verified!]:[]);
 const catalogue=[...new Set([...(wrongReference?[]:quoted),...(ambiguous?[]:matching)])];
 return {catalogue,wrongReference,sourceUnclear:ambiguous||incomplete||missingRows||
  indexes.some(index=>!citations[index]||citations[index]?.ambiguous),verified};
}
function sentenceMeaning(text:string){
 const fields:ReadonlyArray<readonly [string,RegExp]>=[
  ["观测采样",/\bsampling (?:rate|interval|frequency)\b|(?<!重)(?<!重新)采样(?:间隔|率|频率|一次)|\bsamples? every\b/iu],
  ["文件或场景时长",/\bfiles? (?:containing|contain|spanning)\b|\b(?:file|scene) duration\b|(?:文件|场景)(?:时长|分段)|连续.{1,28}(?:写入|组成|存为).{0,8}文件/iu],
  ["产品产出或合成",/\b(?:available at .{0,32}intervals|daily composite|composite of daily estimates|gridded daily estimates|product output|output cadence)\b|(?:产出|合成|产品供应)间隔|每(?:隔)?.{1,16}(?:输出|产出|发布)(?:一幅|一次|一份|一个)/iu],
  ["过境时刻",/\b(?:overpass|ascending|descending)\b|过境|升轨|降轨/iu],
  ["重访",/\brevisit\b|重访/iu],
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
  if(!(clockTime.test(text)||duration.test(text)||cadence.test(text)))continue;
  // Old receipts may already be clipped without carrying an excerpt flag.
  const complete=/[.!?。！？]["”’)]*$/u.test(text)&&!/\b(?:[ap]\.m|e\.g|i\.e)\.$/iu.test(text);
  evidence.push({text,meaning,complete});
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
 if(unresolved)lines.push("- 其余时点和间隔缺少能逐条核对的来源绑定，待核。");
 return "### 逐条目录时间依据\n\n"+lines.join("\n");
}

/** Project bounded original sentences instead of an unsupported time assertion.
 * This evaluates delivery text and has no effect on tool or research decisions. */
export function groundCatalogueTimeDelivery(result:DiscoveryResponse,bindings:ReadonlyMap<number,CatalogueDeliveryIdentity>=new Map()):string{
 const {rows,citations}=evidenceRows(result,bindings);
 if(!rows.length)return result.message;
 const removed=new Set<number>(),revised=new Map<number,string>(),subjects:CatalogueRow[]=[];
 let unresolved=false,fence="",heading:number|undefined,label:number|undefined;
 const lines=result.message.split(/\r?\n/u);
 function guard(text:string,index:number,cell?:string,counts=false,lineBinding?:CatalogueRow[]){
  const value=cell??text;
  const targeted=cell!==undefined||label!==undefined||timeField.test(value)||catalogueAssertion.test(value);
  const groupClock=clockTime.test(value)&&/(?:目录|条目|产品|系列|批次)/u.test(text);
  if(!(targeted&&(clockTime.test(value)||duration.test(value)||cadence.test(value))||groupClock||
   counts&&/\d+\s*(?:条|项)/u.test(value)))return false;
  const claim=attribution(text,rows,citations);
  if(!claim.catalogue.length&&!claim.sourceUnclear&&!claim.verified.length&&catalogueAssertion.test(text)&&lineBinding)
   claim.catalogue=lineBinding;
  if(!claim.catalogue.length){
   if(!claim.sourceUnclear&&(claim.verified.length||cell===undefined&&!counts&&!catalogueAssertion.test(text)&&!groupClock))return false;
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
 for(let index=0;index<lines.length;index++){
  const line=lines[index],start=line.match(/^\s*(`{3,}|~{3,})/u)?.[1];
  if(start){
   if(!fence)fence=start;
   else if(start[0]===fence[0]&&start.length>=fence.length)fence="";
   continue;
  }
  if(fence)continue;
  if(/^\s*#{1,6}\s+/u.test(line)||/^\s*\*\*[^*]+\*\*\s*$/u.test(line)){
   heading=index;label=undefined;continue;
  }
  if(sourceLabel.test(line)){label=index;continue;}
  const separator=lines[index+1];
  if(line.includes("|")&&separator?.includes("|")&&separator.trim().replace(/^\||\|$/gu,"").split("|").every(cell=>/^:?-{3,}:?$/u.test(cell.trim()))){
   const headers=line.split(/(?<!\\)\|/u);
   const temporalColumns=headers.flatMap((cell,no)=>timeField.test(cell)?[no]:[]);
   const sourceTable=sourceColumn.test(line)&&temporalColumns.length>0;
   const countsTable=/现有来源|目录明写/u.test(line);
   const otherFields=headers.some((cell,no)=>cell.trim()&&!temporalColumns.includes(no)&&!sourceColumn.test(cell));
   const first=index;index+=2;
   for(;index<lines.length&&lines[index].includes("|");index++){
    const row=lines[index],cells=row.split(/(?<!\\)\|/u);
    if(countsTable&&!sourceTable&&timeField.test(cells[1]??"")){
     if(guard(row,index,cells.slice(2).join(" "),true))revised.set(index,"| "+cells[1].trim()+" | 待逐条核对 | 见逐条目录时间依据 |");
     continue;
    }
    const rowNamesSource=temporalColumns.length>0&&attribution(row,rows,citations).catalogue.length>0;
    const affected=sourceTable||rowNamesSource?temporalColumns.filter(no=>cells[no]&&guard(row,index,cells[no],/目录明写|目录明载/u.test(headers[no]))):[];
    if(affected.length&&!otherFields)removed.add(index);
    else if(affected.length){
     for(const no of affected)cells[no]=" 待核，见逐条目录时间依据 ";
     revised.set(index,cells.join("|"));
    }
   }
   if(lines.slice(first+2,index).every((_line,offset)=>removed.has(first+2+offset))){
    removed.add(first);removed.add(first+1);
   }
   index--;continue;
  }
  // Independent sourced clauses in prose can have different evidence levels.
  const pieces=line.split(/(?<=[。；;])(?=\s*\S)|(?<=[，,])(?=\s*(?:但|然而|不能|不宜|不适用|不是|并非|仍需|仍要|需先|but\b))/iu);
  const lineClaim=pieces.length>1?attribution(line,rows,citations):undefined;
  const lineBinding=lineClaim&&!lineClaim.sourceUnclear&&!lineClaim.wrongReference&&!lineClaim.verified.length&&
   new Set(lineClaim.catalogue.map(row=>row.item.id)).size===1?lineClaim.catalogue:undefined;
  const kept=pieces.filter(piece=>!guard(piece,index,undefined,/观测间隔.{0,25}(?:明写|明载)/u.test(piece),lineBinding));
  if(kept.length===0)removed.add(index);
  else if(kept.length<pieces.length)revised.set(index,kept.join("").trimStart());
 }
 if(!removed.size&&!revised.size)return result.message;
 const prose=lines.flatMap((line,index)=>removed.has(index)?[]:[revised.get(index)??line]).join("\n").trim();
 return [prose,evidencePresentation(subjects,rows,result.answerNotes?.references??[],bindings,unresolved)].filter(Boolean).join("\n\n");
}
