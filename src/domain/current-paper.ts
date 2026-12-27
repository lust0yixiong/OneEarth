import {paperId,validPaperRecord,type PaperDatasetEvidence,type PaperRecord} from "./paper-record";

export type PaperHead={generation:string;revision:string};
export type CurrentPaper={id:string;dsKey:string;head:PaperHead};
export type CurrentPaperPage={head:PaperHead;records:PaperRecord[]};
export type CurrentQuestions={items:NonNullable<PaperRecord["researchQuestions"]>;nextCursor:string|null};
export type CurrentChild<T>=CurrentPaper&{value:T};
export type CurrentPaperInput=
 |{operation:"current";ids:string[];expectedHead?:PaperHead}
 |{operation:"questions";id:string;dsKey:string;expectedHead:PaperHead;cursor:string}
 |{operation:"evidence";id:string;dsKey:string;expectedHead:PaperHead};
export const currentPaperPath="/api/paper-records/current";

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const token=(v:unknown,max=1000):v is string=>typeof v==="string"&&!!v&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/u.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&paperId(v);
export function validPaperHead(v:unknown):v is PaperHead{
 return object(v)&&Object.hasOwn(v,"generation")&&Object.hasOwn(v,"revision")&&only(v,["generation","revision"])&&token(v.generation,200)&&token(v.revision,200);
}
export function samePaperHead(a:PaperHead,b:PaperHead){
 return a.generation===b.generation&&a.revision===b.revision;
}
export function validCurrentInput(v:unknown):v is CurrentPaperInput{
 if(!object(v))return false;
 if(v.operation==="current")return only(v,["operation","ids","expectedHead"])&&Array.isArray(v.ids)&&
  v.ids.length>=1&&v.ids.length<=20&&new Set(v.ids).size===v.ids.length&&[...v.ids].every(id)&&
  (v.expectedHead===undefined||validPaperHead(v.expectedHead));
 if(!id(v.id)||!token(v.dsKey)||!validPaperHead(v.expectedHead))return false;
 const fields=["operation","id","dsKey","expectedHead"];
 return v.operation==="questions"?only(v,[...fields,"cursor"])&&typeof v.cursor==="string"&&v.cursor.length<=3000:
  v.operation==="evidence"&&only(v,fields);
}
// The legacy validator traverses nested tabs. A malformed transport body
// must become an unavailable response rather than escape as a TypeError.
function completeRecord(value:unknown):value is PaperRecord{
 try{return validPaperRecord(value);}catch{return false;}
}
export function validCurrentPage(v:unknown,ids:readonly string[]):v is CurrentPaperPage{
 if(!object(v)||!only(v,["head","records"])||!validPaperHead(v.head)||!Array.isArray(v.records)||v.records.length!==ids.length)return false;
 const keys=new Set<string>();
 for(const [i,row] of v.records.entries()){
  if(!completeRecord(row)||row.id!==ids[i]||row.catalogSummary!==undefined||!token(row.dsKey)||keys.has(row.dsKey)||
     row.need.datasetId!==undefined&&row.need.datasetId!==row.dsKey||
     ["coverageOnly","questionPublication","authorizationRevision","sourceId","publicMap","queryHighlight"].some(key=>Object.hasOwn(row,key)))return false;
  keys.add(row.dsKey);
 }
 return true;
}
export function validQuestions(v:unknown):v is CurrentQuestions{
 return object(v)&&only(v,["items","nextCursor"])&&(v.nextCursor===null||token(v.nextCursor,3000))&&Array.isArray(v.items)&&
  v.items.every(row=>object(row)&&["paperId","rqId","datasetId","paperTitle","question"].every(k=>typeof row[k]==="string"));
}
export function validEvidence(v:unknown):v is PaperDatasetEvidence{
 return object(v)&&only(v,["dataset","papers","datasetDoi"])&&(v.datasetDoi===undefined||token(v.datasetDoi))&&
  (v.dataset===null||object(v.dataset)&&typeof v.dataset.title==="string")&&Array.isArray(v.papers)&&
  v.papers.every(row=>object(row)&&token(row.paperId)&&token(row.datasetId)&&typeof row.title==="string"&&
    Array.isArray(row.quotes)&&row.quotes.every(q=>object(q)&&typeof q.quote==="string"&&Array.isArray(q.claims)&&q.claims.every((c:unknown)=>typeof c==="string")));
}
export function currentChild(v:unknown):v is CurrentChild<unknown>{
 return object(v)&&only(v,["id","dsKey","head","value"])&&id(v.id)&&token(v.dsKey)&&validPaperHead(v.head)&&Object.hasOwn(v,"value");
}
