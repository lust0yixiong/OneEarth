import {catalogBatch} from "./batch-context";
import {caseById} from "./catalog";
import {activeHainaRecordVersion,assetById, assetIdentity} from "./datasets";
import {datasetLayers, globeCases} from "./regional-cases";
import {createResearchList, listKey, parseResearchList, persistResearchList, type SavedEvidence} from "./research-list";
import {makeCandidates} from "./results";
import {researchRangeAdoptionKey} from "./research-range";
import type {State} from "./store";
import type {CandidateSet, Citation} from "./types";
import {readWorkspaceCollectionSnapshot,readWorkspaceCollectionTarget,resolveWorkspaceCollectionTarget,workspaceCollectionIdentity,workspaceCollectionRevision,type WorkspaceCollectionItem,type WorkspaceCollectionOffer,type WorkspaceCollectionProposal,type WorkspaceCollectionReference,type WorkspaceCollectionSaveFact,type WorkspaceCollectionSnapshot,type WorkspaceCollectionTarget} from "./workspace-collection-action";
import type {WorkspaceCandidateItem, WorkspaceOperationKind} from "./workspace-operations";

export function chatCandidateBatch(s:State):CandidateSet|null {
  const inspector=s.inspector;
  const inspected=inspector && ("batch" in inspector ? inspector.batch
    : "comparedBatch" in inspector ? inspector.comparedBatch
    : "parent" in inspector ? inspector.parent : null);
  if (inspected) return inspected;
  if (s.view==="discover")
    return catalogBatch(s.search,s.search.pageIds ?? s.search.result?.ids ?? [],s.camera,s.gridSystem);
  if (s.view!=="earth") return null;
  if (s.mapResult) return s.mapResult;
  if (s.fieldLayer) {
    const id=s.fieldLayer.id;
    return {title:globeCases[id].dataset,caseId:null,ids:[datasetLayers[id]],filters:s.filters,
      selection:s.selection,layer:s.layer,camera:s.camera,gridSystem:s.gridSystem};
  }
  return s.caseId ? makeCandidates({title:caseById(s.caseId)?.title || "当前资料",caseId:s.caseId,
    filters:s.filters,selection:s.selection,layer:s.layer,gridSystem:s.gridSystem,camera:s.camera}) : null;
}

export function chatCandidateItems(s:State,batch:CandidateSet|null,labels:WorkspaceCandidateItem[]=[]):WorkspaceCandidateItem[] {
  if (!batch || s.view==="cases" || (s.view==="earth" && !s.mapResult && !s.inspector)) return [];
  const known=new Map(labels.map(item=>[item.id,item.label]));
  const items:WorkspaceCandidateItem[]=[];
  for (const id of batch.ids.slice(0,16)) {
    const label=(known.get(id) || assetById.get(id)?.title || "").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,200);
    // Stop at an unresolved row so a later row keeps its original ordinal.
    if (!label || !/^[a-z0-9][a-z0-9:_.-]{0,159}$/i.test(id) || items.some(item=>item.id===id)) break;
    items.push({id,label});
  }
  return items;
}

export function chatCandidateKey(batch:CandidateSet|null) {
  return batch ? JSON.stringify([batch.ids,batch.caseId,batch.filters,batch.selection,batch.layer,
    batch.gridSystem,batch.sceneKey,batch.lookups]) : undefined;
}

export type SaveTarget = {batch:CandidateSet;reference?:SavedEvidence;label:string};
export type ChatOperationTarget = {key:string;save?:SaveTarget};

function currentMaterial(s:State, batch:CandidateSet|null, citation:Citation|null):SaveTarget|undefined {
  const doc=s.evidence || citation?.excerpt;
  const inspector=s.inspector && "assetId" in s.inspector ? s.inspector : null;
  const locator=doc?.assetId || doc?.locator?.documentId || doc?.id;
  const id=doc ? (assetById.has(locator || "") ? locator : locator?.split("-excerpt-")[0].replace(/-source$|\/\d+$/g,""))
    : inspector?.assetId;
  const asset=id ? assetById.get(id) : undefined;
  if (!asset || (doc?.version!==undefined && doc.version!==(asset.version ?? null))) return;
  const original=doc?.sourceBatch;
  if (doc && (doc.locator || doc.id.includes("-excerpt-")) && !original?.ids.includes(asset.id)) return;
  const item=inspector?.assetId===asset.id ? inspector : null;
  const parent=original || item?.parent || (batch?.ids.includes(asset.id) ? batch : null);
  const selection=original ? original.selection : item ? item.selection : parent ? parent.selection : s.selection;
  return {
    label:"当前资料",
    batch:{...parent,ids:[asset.id],title:parent?.title || asset.title,
      caseId:parent ? parent.caseId : caseById(asset.caseId)?.id || null,
      filters:original?.filters || item?.filters || parent?.filters || s.filters,selection,
      layer:parent?.layer || s.layer,camera:parent?.camera || s.camera,
      gridSystem:selection?.grid.system || parent?.gridSystem || s.gridSystem},
    ...(doc?.locator ? {reference:{assetId:asset.id,title:doc.title,locator:doc.locator,url:doc.url}} : {}),
  };
}

export function availableChatOperations(s:State, batch:CandidateSet|null, citation=s.citation) {
  const operations=new Map<WorkspaceOperationKind,ChatOperationTarget>();
  operations.set("open-saved",{key:"open-saved"});
  operations.set("open-research-lists",{key:"open-research-lists"});
  const rangeAdoption=researchRangeAdoptionKey(s);
  if (rangeAdoption) operations.set("adopt-research-range",{key:rangeAdoption});
  if(s.researchRange && s.researchRangeActionId)
    operations.set("clear-research-range",{key:s.researchRangeActionId});
  if(s.view==="earth" && s.overview==="catalog" && !s.caseId && !s.visualization && !s.dataView &&
    !s.fieldLayer && !s.publicLayer && !s.inspector && !s.evidence)
    operations.set("present-catalogue",{key:"catalogue-globe"});
  if (s.origin) operations.set("return-to-results",{key:JSON.stringify(s.origin)});
  const addSave=(kind:WorkspaceOperationKind,save:SaveTarget)=>{
    const {batch,reference}=save;
    if (!batch.ids.length || batch.selection?.simulated) return;
    const assets=batch.ids.map(id=>assetById.get(id));
    if (assets.some(asset=>!asset)) return;
    const key=JSON.stringify([batch,assets.map(asset=>assetIdentity(asset!)),reference]);
    operations.set(kind,{key,save});
  };
  const current=currentMaterial(s,batch,citation);
  if (current) addSave("save-current",current);
  if (batch) addSave("save-batch",{batch,label:"当前批次"});
  if (batch && s.view==="discover") addSave("save-checked",{label:"勾选资料",
    batch:{...batch,ids:s.search.compare.filter(id=>batch.ids.includes(id))}});
  return operations;
}

export function saveChatResearchList(id:string,target:SaveTarget,storage:Storage) {
  const existing=storage.getItem(listKey(id));
  const list=existing ? parseResearchList(existing) : {...createResearchList(target.batch,target.reference),id};
  if (list.id!==id || JSON.stringify(list.batch.ids)!==JSON.stringify(target.batch.ids))
    throw Error("同一消息已有不同的保存记录，请保留原清单。");
  if (!existing) persistResearchList(list,storage);
  return "已保存 " + list.items.length + " 项资料（" + target.label + "）：" +
    list.items.map(item=>item.title).join("、") + "。可在数据触达的「研究清单」中导出或恢复。";
}

function collectionItems(ids:string[]):WorkspaceCollectionItem[]|undefined{
 if(!ids.length||new Set(ids).size!==ids.length)return;
 const items:WorkspaceCollectionItem[]=[];
 for(const id of ids){
  const asset=assetById.get(id);if(!asset)return;
  items.push({id,version:asset.version??null,identity:workspaceCollectionIdentity(assetIdentity(asset)),...(asset.origins.includes("haina")?{publicationVersion:activeHainaRecordVersion(asset)||null}:{})});
 }
 return items;
}
function collectionReference(reference:SavedEvidence|undefined):WorkspaceCollectionReference|undefined{
 if(!reference)return;
 const {documentId,version,kind,page,rows,lines}=reference.locator;
 if(!["table","pdf","text","code","trace"].includes(kind))return;
 return {assetId:reference.assetId,documentId,version,kind,...(page!==undefined?{page}:{}),...(rows?{rows:[...rows]}:{}),...(lines?{lines:[...lines] as [number,number]}:{})};
}
/** Frozen browser observations only. The server still owns admission, targets
 * and page ownership; neither this projection nor its digest grants a write. */
export function buildWorkspaceCollectionSnapshot(s:State,batch:CandidateSet|null,citation=s.citation,labels:WorkspaceCandidateItem[]=[]):WorkspaceCollectionSnapshot{
 const batchItems=batch&&collectionItems(batch.ids),targets:WorkspaceCollectionSnapshot["targets"]=[];
 const visibleIds=batchItems?chatCandidateItems(s,batch,labels).map(item=>item.id):[];
 const checkedIds=batchItems&&s.view==="discover"?s.search.compare.filter(id=>batch!.ids.includes(id)):[];
 const batchRevision=batchItems?workspaceCollectionRevision({legacyCandidateKey:chatCandidateKey(batch),items:batchItems}):undefined;
 for(const kind of ["open-candidate","compare-candidates"] as const){
  if(!batchItems||!visibleIds.length||kind==="compare-candidates"&&visibleIds.length<2)continue;
  const items=visibleIds.map(id=>batchItems.find(item=>item.id===id)!);
  targets.push({kind,revision:workspaceCollectionRevision({kind,batchRevision,items}),ids:items.map(item=>item.id)});
 }
 for(const [kind,target] of availableChatOperations(s,batch,citation)){
  if(!["open-saved","open-research-lists","return-to-results","save-current","save-checked","save-batch"].includes(kind))continue;
  const items=target.save?collectionItems(target.save.batch.ids):[];if(!items)continue;
  if((kind==="save-batch"||kind==="save-checked")&&!batchItems)continue;
  const reference=collectionReference(target.save?.reference);
  if(target.save?.reference&&!reference)continue;
  targets.push({kind:kind as WorkspaceCollectionOffer["kind"],revision:workspaceCollectionRevision({kind,legacyOperationKey:target.key,items,reference}),ids:items.map(item=>item.id),...(kind==="save-current"?{items}:{}),...(reference?{reference}:{})});
 }
 const content={version:1 as const,...(batchItems?{batch:{revision:batchRevision!,items:batchItems,visibleIds}}:{}),checkedIds,targets};
 const snapshot=readWorkspaceCollectionSnapshot({...content,revision:workspaceCollectionRevision(content)});
 if(!snapshot)throw Error("当前候选或保存集合无法形成可核对快照。");
 return snapshot;
}
export function collectionProposalForTarget(target:WorkspaceCollectionTarget):WorkspaceCollectionProposal{
 return target.kind==="open-candidate"||target.kind==="compare-candidates"?{kind:target.kind,ids:target.items.map(item=>item.id)}:{kind:target.kind};
}
/** Compare the affected target, not unrelated selections elsewhere on the page.
 * The outer browser effect separately checks original page/view identity. */
export function matchesWorkspaceCollectionTarget(s:State,batch:CandidateSet|null,target:WorkspaceCollectionTarget,citation=s.citation,labels:WorkspaceCandidateItem[]=[]){
 const normalized=readWorkspaceCollectionTarget(target);if(!normalized)return false;
 const current=resolveWorkspaceCollectionTarget(buildWorkspaceCollectionSnapshot(s,batch,citation,labels),collectionProposalForTarget(normalized));
 if(!current)return false;
 const {snapshotRevision:_current,...currentTarget}=current,{snapshotRevision:_original,...originalTarget}=target;
 return workspaceCollectionRevision(currentTarget)===workspaceCollectionRevision(originalTarget);
}
const collectionJournalKey=(id:string)=>"oneearth.workspace-collection.v1."+id;
function listBinding(batch:CandidateSet,items:Array<{id:string;identity:string;version:string|null}>,reference:SavedEvidence|undefined,wireIdentities=false){
 return workspaceCollectionRevision({batch,items:items.map(({id,identity,version})=>({id,identity:wireIdentities?identity:workspaceCollectionIdentity(identity),version})),reference});
}
function normalizedSaveBatch(batch:CandidateSet):CandidateSet{
 return {...batch,...(batch.lookups?{lookups:batch.lookups.filter(lookup=>batch.ids.includes(lookup.assetId))}:{})};
}
/** This new-path wrapper keeps legacy manual/history saves unchanged. A small
 * operation journal recovers a committed list after a lost effect receipt. */
export function saveWorkspaceCollectionTarget(operationId:string,target:WorkspaceCollectionTarget,s:State,batch:CandidateSet|null,storage:Storage,citation=s.citation,labels:WorkspaceCandidateItem[]=[]):WorkspaceCollectionSaveFact{
 const normalized=readWorkspaceCollectionTarget(target);if(!normalized)throw Error("原保存目标格式无效。");target=normalized;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(operationId)||!["save-current","save-checked","save-batch"].includes(target.kind))throw Error("原保存操作身份或类型无效。");
 const key=collectionJournalKey(operationId),raw=storage.getItem(key);
 let journal:undefined|{version:1;target:WorkspaceCollectionTarget;bindingRevision:string;state:"pending"|"applied";fact?:WorkspaceCollectionSaveFact};
 if(raw){
  try{journal=JSON.parse(raw);}catch{throw Error("原保存操作记录无法读取，未覆盖。");}
  if(!journal||journal.version!==1||!["pending","applied"].includes(journal.state)||workspaceCollectionRevision(journal.target)!==workspaceCollectionRevision(target))throw Error("同一原操作已有不同的保存目标，未覆盖。");
 }
 const existing=storage.getItem(listKey(operationId));
 if(!journal){
  if(!matchesWorkspaceCollectionTarget(s,batch,target,citation,labels))throw Error("原保存目标、版次或勾选集合已变化，未保存。");
  const save=availableChatOperations(s,batch,citation).get(target.kind as WorkspaceOperationKind)?.save;if(!save)throw Error("原保存目标不可用。");
  journal={version:1,target:structuredClone(target),bindingRevision:listBinding(normalizedSaveBatch(save.batch),target.items,save.reference,true),state:"pending"};
  if(existing){const list=parseResearchList(existing);if(listBinding(list.batch,list.items,list.items.find(item=>item.reference)?.reference)!==journal.bindingRevision)throw Error("原编号已有不同清单或版次，未覆盖。");}
  storage.setItem(key,JSON.stringify(journal));
 }
 if(!existing){
  if(journal.state==="applied")throw Error("原已保存清单已不可读，未重新创建。");
  if(!matchesWorkspaceCollectionTarget(s,batch,target,citation,labels))throw Error("原保存目标已变化，未保存。");
  const save=availableChatOperations(s,batch,citation).get(target.kind as WorkspaceOperationKind)?.save;if(!save)throw Error("原保存目标不可用。");
  saveChatResearchList(operationId,save,storage);
 }
 const saved=parseResearchList(storage.getItem(listKey(operationId))??"");
 if(saved.id!==operationId||listBinding(saved.batch,saved.items,saved.items.find(item=>item.reference)?.reference)!==journal.bindingRevision||
  JSON.stringify(saved.items.map(({id,identity,version})=>({id,identity:workspaceCollectionIdentity(identity),version})))!==JSON.stringify(target.items.map(({id,identity,version})=>({id,identity,version}))))throw Error("实际保存清单与原身份、集合或版次不一致，未确认成功。");
 if(journal.state==="applied"){
  const fact=journal.fact;
  if(!fact||fact.listId!==saved.id||fact.revision!==target.revision||workspaceCollectionRevision(fact.items)!==workspaceCollectionRevision(target.items)||!Number.isSafeInteger(fact.observedAt)||fact.observedAt<=0||fact.observedAt>Date.now()+10000)throw Error("原保存回执与实际清单不一致，未再次确认。");
  return structuredClone(fact);
 }
 const fact={listId:saved.id,items:structuredClone(target.items),revision:target.revision,observedAt:Date.now()};
 storage.setItem(key,JSON.stringify({...journal,state:"applied",fact}));
 return fact;
}
