import {doiIdentifier} from "./paper-record";
import {getResolution,isValidCell} from "h3-js";
import type {ComparisonEndpoint,ComparisonList,ComparisonPair,ComparisonRelation,ComparisonRequest,ComparisonView} from "./research-object";
import {workspaceIdPattern} from "./workspace-research-state";

type Fields=Record<string,unknown>;
export const onlyFields=(o:unknown,keys:string[]):o is Fields=>!!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
export const comparisonId=(id:unknown):id is string=>typeof id==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9.:_-]{0,199}$/u.test(id);
export const comparisonHash=(id:unknown):id is string=>typeof id==="string"&&/^[a-f0-9]{64}$/u.test(id);
export const comparisonUUID=(id:unknown):id is string=>typeof id==="string"&&workspaceIdPattern.test(id);
export const validPair=(v:unknown):v is ComparisonPair=>Array.isArray(v)&&v.length===2&&v.every(comparisonId)&&v[0]!==v[1];
export function comparisonTime(value:unknown):value is string{
 if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/u.test(value))return false;
 const time=Date.parse(value);
 return time>Date.now()&&new Date(time).toISOString().slice(0,19)===value.slice(0,19);
}
export function validComparisonRequest(v:unknown):v is ComparisonRequest{
 return onlyFields(v,["actionId","kind","scopeId","relationId","version","memberIds","cursor"])&&
  comparisonUUID(v.actionId)&&comparisonUUID(v.scopeId)&&comparisonId(v.relationId)&&comparisonHash(v.version)&&
  (v.kind==="open"||v.kind==="expand"||v.kind==="return"||v.kind==="read")&&
  (v.cursor===undefined||v.kind==="read"&&comparisonId(v.cursor)&&v.memberIds===undefined)&&
  (v.memberIds===undefined||validPair(v.memberIds));
}
function endpoint(v:unknown,side:"A"|"B"):v is ComparisonEndpoint{
 return onlyFields(v,["side","memberId","assetId","datasetId","sourceRef","version","cell","publicationYear"])&&
  v.side===side&&comparisonId(v.memberId)&&comparisonId(v.sourceRef)&&typeof v.assetId==="string"&&/^earthnano:[0-9a-f]{64}$/u.test(v.assetId)&&
  v.version===v.assetId&&typeof v.datasetId==="string"&&v.datasetId.length>0&&v.datasetId.length<=1000&&v.datasetId.trim()===v.datasetId&&!/[\x00-\x1f\x7f]/u.test(v.datasetId)&&
  typeof v.cell==="string"&&/^[a-f0-9]{15}$/u.test(v.cell)&&isValidCell(v.cell)&&getResolution(v.cell)===2&&
  (v.publicationYear===undefined||typeof v.publicationYear==="number"&&Number.isInteger(v.publicationYear)&&v.publicationYear>=2000&&v.publicationYear<=2026);
}
export function comparisonRelations(rows:unknown):rows is ComparisonRelation[]{
 if(!Array.isArray(rows)||rows.length>50)return false;
 const seen=new Set<string>();
 for(const row of rows){
  if(!onlyFields(row,["relationId","relationVersion","memberIds"])||!comparisonId(row.relationId)||!comparisonId(row.relationVersion)||
   seen.has(row.relationId)||!validPair(row.memberIds))return false;
  seen.add(row.relationId);
 }
 return true;
}
export type ComparisonDetail=Pick<ComparisonView,"mode"|"relationId"|"relationVersion"|"endpoints"|"groups"|"actions"|"nextCursor">;
export function comparisonDetail(value:unknown):value is ComparisonDetail{
 if(!onlyFields(value,["mode","relationId","relationVersion","endpoints","groups","actions","nextCursor"])||
    !comparisonId(value.relationId)||!comparisonId(value.relationVersion)||value.nextCursor!==undefined&&!comparisonId(value.nextCursor))return false;
 const {endpoints,groups,actions,mode}=value;
 if(!Array.isArray(endpoints)||endpoints.length!==2||!endpoint(endpoints[0],"A")||!endpoint(endpoints[1],"B")||
    !Array.isArray(groups)||!Array.isArray(actions)||actions[0]!=="read"||
    !(mode==="entry"&&(actions.length===1||actions.length===2&&actions[1]==="expand")||
      mode==="expanded"&&actions.length===2&&actions[1]==="return"))return false;
 const [a,b]=endpoints;
 if(a.memberId===b.memberId||groups.length!==(a.cell===b.cell?1:2))return false;
 return groups.every((g,i)=>{
  const ids=groups.length===1?[a.memberId,b.memberId]:[endpoints[i].memberId];
  return onlyFields(g,["cell","members"])&&g.cell===endpoints[i].cell&&Array.isArray(g.members)&&
   g.members.length===ids.length&&g.members.every((id,index)=>id===ids[index]);
 });
}
const common=["state","scopeId","version","head","coverageRevision","expiresAt","nextCursor"];
function scope(v:Fields){
 return v.state==="ready"&&comparisonUUID(v.scopeId)&&comparisonHash(v.version)&&comparisonHash(v.coverageRevision)&&comparisonTime(v.expiresAt)&&
  onlyFields(v.head,["generation","revision"])&&[v.head.generation,v.head.revision].every(s=>typeof s==="string"&&s.length>0&&s.length<=1200&&!/[\s\x00-\x1f\x7f]/u.test(s))&&
  (v.nextCursor===undefined||comparisonId(v.nextCursor));
}
export function publicComparisonList(v:unknown):ComparisonList{
 if(onlyFields(v,["state"])&&(v.state==="expired"||v.state==="unsupported"||v.state==="unavailable"))return {state:v.state};
 if(onlyFields(v,[...common,"relations"])&&scope(v)&&comparisonRelations(v.relations)&&(!v.nextCursor||v.relations.length===50))
  return v as Extract<ComparisonList,{state:"ready"}>;
 return {state:"unavailable"};
}
export function validComparisonView(v:unknown,request:ComparisonRequest):v is ComparisonView{
 if(!onlyFields(v,[...common,"studies","receipt","mode","relationId","relationVersion","endpoints","groups","actions"])||
  !scope(v)||!onlyFields(v.receipt,["actionId","revision"])||v.receipt.actionId!==request.actionId||
  typeof v.receipt.revision!=="number"||!Number.isSafeInteger(v.receipt.revision)||v.receipt.revision<1)return false;
 const {mode,relationId,relationVersion,endpoints,groups,actions,nextCursor}=v;
 if(relationId!==request.relationId||!comparisonDetail({mode,relationId,relationVersion,endpoints,groups,actions,nextCursor}))return false;
 if(v.studies!==undefined){
  if(mode!=="entry"||!Array.isArray(v.studies)||v.studies.length!==2||!Array.isArray(endpoints)||
    !v.studies.every((s,i)=>onlyFields(s,["memberId","title","usage","variables","doi"])&&s.memberId===endpoints[i].memberId&&
      typeof s.title==="string"&&!!s.title.trim()&&s.title.length<=4000&&typeof s.usage==="string"&&s.usage.length<=16000&&
      typeof s.variables==="string"&&s.variables.length<=8000&&(s.doi===undefined||doiIdentifier(s.doi)===s.doi)))return false;
 }
 if(request.kind!=="read"&&mode!==(request.kind==="expand"?"expanded":"entry"))return false;
 return !request.memberIds||Array.isArray(endpoints)&&request.memberIds.every((id,i)=>endpoints[i].memberId===id);
}
