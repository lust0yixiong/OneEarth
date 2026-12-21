import {isPublishedPaperRelation,type PublishedHomeQuestion} from "../domain/chat-home";
import {sameOriginRequest} from "../domain/same-origin-request";

type Member={datasetId:string;datasetVersion:string;paperUsageKey:string};
type Material={datasetId:string;datasetVersion:string;uses:Set<string>};
type Counts={materials?:number;locatedMaterials?:number;cells?:number};
export type PaperListedMaterial={readonly name:string;readonly versionStatus:"unverified"};
export type PublishedMaterials =
  | {kind:"missing"|"expired"|"unavailable"}
  | {kind:"ready";materials:Material[];paperListedMaterials:readonly PaperListedMaterial[];partial?:true;complete:boolean;counts:Counts};

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const token=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.trim()===value;
const count=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:undefined;
const member=(value:unknown):value is Member=>object(value)&&token(value.datasetId)&&token(value.datasetVersion)&&token(value.paperUsageKey);
export function parsePaperListedMaterials(value:unknown):readonly PaperListedMaterial[] {
  if(!Array.isArray(value))return [];
  return value.flatMap<PaperListedMaterial>(item=>{
    if(!object(item)||Object.keys(item).length!==2||!Object.hasOwn(item,"name")||!Object.hasOwn(item,"versionStatus")||
      item.versionStatus!=="unverified"||typeof item.name!=="string"||!item.name.trim())return [];
    return [{name:item.name,versionStatus:item.versionStatus}];
  });
}
function supportedGrid(value:unknown) {
  if(!object(value)||typeof value.scheme!=="string")return false;
  const system=value.scheme.toLowerCase(), level=count(value.level);
  return level!==undefined&&(system==="h3"&&level<=15||system==="s2"&&level<=30);
}

export function parsePublishedMaterials(value:unknown, selected:PublishedHomeQuestion):PublishedMaterials {
  const expectedCatalogue=selected.catalogue;
  const paperRelation=!!expectedCatalogue&&selected.source.revision===null&&isPublishedPaperRelation(selected.questionKey,selected.questionVersion,selected.source.namespace);
  if(!object(value)||value.questionKey!==selected.questionKey||value.questionVersion!==selected.questionVersion||
    !object(value.source)||value.source.namespace!==selected.source.namespace||value.source.revision!==selected.source.revision||
    (selected.source.revision===null&&!paperRelation)||!Array.isArray(value.members)||
    !object(value.catalogue)||!token(value.catalogue.generation)||!token(value.catalogue.revision)||
    (expectedCatalogue&&(value.catalogue.generation!==expectedCatalogue.generation||value.catalogue.revision!==expectedCatalogue.revision)))
    return {kind:"unavailable"};

  const paperListedMaterials=paperRelation?parsePaperListedMaterials(value.paperListedMaterials):[];
  if(paperRelation)return paperListedMaterials.length
    ?{kind:"ready",materials:[],paperListedMaterials,partial:value.partial===true?true:undefined,complete:false,counts:{}}
    :{kind:"unavailable"};

  const entries=value.members.filter(member);
  const grouped=new Map<string,Material>();
  for(const item of entries){
    const key=JSON.stringify([item.datasetId,item.datasetVersion]);
    const existing=grouped.get(key);
    if(existing)existing.uses.add(item.paperUsageKey);
    else grouped.set(key,{datasetId:item.datasetId,datasetVersion:item.datasetVersion,uses:new Set([item.paperUsageKey])});
  }
  const materials=[...grouped.values()];
  const complete=value.complete===true&&entries.length===value.members.length;
  const counts:Counts={};
  if(complete&&object(value.counts)){
    const total=count(value.counts.materials), located=count(value.counts.locatedMaterials);
    if(total===materials.length)counts.materials=total;
    const cells=count(value.counts.cells);
    if(located!==undefined&&located<=materials.length&&(materials.length>0||counts.materials===0))
      counts.locatedMaterials=located;
    if(supportedGrid(value.grid)&&(materials.length>0||(counts.materials===0&&cells===0)))
      counts.cells=cells;
  }
  return {kind:"ready",materials,paperListedMaterials,complete,counts};
}

export async function readPublishedMaterials(selected:PublishedHomeQuestion,signal:AbortSignal):Promise<PublishedMaterials> {
  const path="/api/chat-home/questions/"+encodeURIComponent(selected.questionKey)+"/materials?"+
    new URLSearchParams({questionVersion:selected.questionVersion});
  const response=await sameOriginRequest(path,{method:"GET",cache:"no-store",credentials:"same-origin",signal});
  if(response.status===404)return {kind:"missing"};
  if(response.status===409)return {kind:"expired"};
  if(!response.ok)return {kind:"unavailable"};
  return parsePublishedMaterials(await response.json(),selected);
}
