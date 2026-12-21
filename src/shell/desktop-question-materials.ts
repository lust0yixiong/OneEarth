import type {ResearchPath} from "../domain/assertion-relations";
import type {CoverageResponse} from "../domain/coverage";
import type {AccessRow} from "../domain/data-access";
import {paperId, type PaperRecord, type PaperDatasetEvidence} from "../domain/paper-record";
import type {GridSpec} from "../domain/types";
import type {EvidenceExcerpt} from "../../server/evidence-excerpts";

export type QuestionIdentity = Pick<ResearchPath,"paperId"|"rqId">;
type MemberIdentity = Pick<ResearchPath["members"][number],"dsKey"|"datasetId">;
type Coverage = {grid:GridSpec; result:CoverageResponse; complete:boolean};

/** Values at the view boundary, obtained by an authorized, question-bound consumer.
 * This is not a wire shape. No reader is wired for the current text-only home settings. */
export type QuestionProjection = {
  path:ResearchPath;
  revision:string;
  members:readonly {
    relation:MemberIdentity;
    row:Pick<AccessRow,"asset"> & Partial<Pick<AccessRow,"mappable">>;
    record:PaperRecord;
    authorized:boolean;
    coverage?:Coverage;
    evidence?:PaperDatasetEvidence;
    excerpts?:readonly EvidenceExcerpt[];
  }[];
};

export type QuestionMaterialReader = {
  identity:QuestionIdentity;
  read:(signal:AbortSignal)=>AsyncIterable<QuestionProjection>;
};
type Member=QuestionProjection["members"][number];
type ConfirmedMember=Member & {locationConflict?:boolean;coverageConflict?:boolean};
export type QuestionMaterialView = {
  path:ResearchPath;
  revision:string;
  members:Map<string,ConfirmedMember>;
  denied:Set<string>;
  incomplete:boolean;
};
const memberKey=({dsKey,datasetId}:MemberIdentity)=>JSON.stringify([dsKey,datasetId]);
const assetKey=(member:Member)=>JSON.stringify([member.row.asset.id,member.row.asset.version??null]);
const coverageScope=(coverage:Coverage)=>JSON.stringify([
  coverage.grid.system,coverage.grid.n,coverage.grid.key,coverage.result.revision,
]);
const gridKeys=(coverage:Coverage)=>JSON.stringify([...new Set(
  coverage.result.cells.filter(([,count])=>count>0).map(([key])=>key),
)].sort());

export function sameQuestion(a:QuestionIdentity,b:QuestionIdentity) {
  return !!a.paperId&&!!a.rqId&&a.paperId===b.paperId&&a.rqId===b.rqId;
}

export function mergeQuestionProjection(known:QuestionMaterialView|undefined, identity:QuestionIdentity, page:QuestionProjection):QuestionMaterialView|undefined {
  if(!sameQuestion(identity,page.path)||!page.revision.trim())return known&&{...known,incomplete:true};
  if(known&&known.revision!==page.revision)return {...known,incomplete:true};
  const relations=new Set(page.path.members.map(memberKey));
  const members=new Map(known?.members);
  const denied=new Set(known?.denied);
  let incomplete=known?.incomplete??false;
  for(const material of page.members){
    const {record,relation,row}=material;
    const key=memberKey(relation);
    const exactUsage=record.need.tabs.some(tab=>tab.label==="论文用法（本页）"&&
      tab.rows?.some(cells=>cells[4]===identity.paperId&&cells[5]===relation.datasetId));
    if(!relation.dsKey||!relation.datasetId||!relations.has(key)||!exactUsage||
      !paperId(record.id)||record.id!==row.asset.id||record.dsKey!==relation.dsKey||row.asset.datasetId!==relation.dsKey){
      incomplete=true;
      continue;
    }
    const edition=assetKey(material);
    if(material.authorized===false){
      denied.add(edition);
      for(const [member,admitted] of members){
        if(assetKey(admitted)===edition)members.delete(member);
      }
    }
    if(material.authorized!==true||denied.has(edition)){
      incomplete=true;
      continue;
    }
    const previous=members.get(key);
    if(previous&&assetKey(previous)!==edition){
      incomplete=true;
      continue;
    }
    const locationConflict=previous?.locationConflict||
      (typeof previous?.row.mappable==="boolean"&&typeof row.mappable==="boolean"&&previous.row.mappable!==row.mappable);
    const coverageConflict=previous?.coverageConflict||(
      previous?.coverage?.complete&&material.coverage?.complete&&
      (coverageScope(previous.coverage)!==coverageScope(material.coverage)||
        gridKeys(previous.coverage)!==gridKeys(material.coverage))
    );
    members.set(key,{
      ...material,locationConflict,coverageConflict,
      row:{...row,mappable:locationConflict?undefined:row.mappable??previous?.row.mappable},
      coverage:coverageConflict?undefined:material.coverage??previous?.coverage,
      evidence:material.evidence??previous?.evidence,
      excerpts:material.excerpts??previous?.excerpts,
    });
  }
  return {path:known?.path.complete&&!page.path.complete?known.path:page.path,revision:page.revision,members,denied,incomplete};
}

type Count={total?:number; located?:number; cells?:number};
export function questionMaterialCounts(view:QuestionMaterialView|undefined, finished:boolean):Count {
  if(!finished||!view||!view.path.complete||view.incomplete)return {};
  const expected=new Set(view.path.members.map(memberKey));
  if(expected.size!==view.members.size||[...expected].some(key=>!view.members.has(key)))return {};
  const materials=[...view.members.values()];
  const assets=new Map<string,Member>();
  const versions=new Map<string,string>();
  for(const material of materials){
    const {id,version}=material.row.asset;
    if(!version?.trim()||/^(?:unknown|n\/?a|none|未提供|未知|[-—]+)$/iu.test(version.trim())||
      (versions.has(id)&&versions.get(id)!==version))return {};
    versions.set(id,version);
    assets.set(assetKey(material),material);
  }
  const count:Count={total:assets.size};
  if(materials.some(material=>typeof material.row.mappable!=="boolean"))return count;
  const located=new Set(materials.filter(material=>material.row.mappable).map(assetKey));
  count.located=located.size;
  if(!assets.size){count.cells=0;return count;}
  let boundScope:string|undefined;
  const cells=new Set<string>();
  for(const material of materials){
    if(!material.row.mappable)continue;
    const coverage=material.coverage;
    if(!coverage?.complete||coverage.result.pending!==0||!coverage.result.revision||!coverage.result.cells.length||
      !coverage.grid.key)return count;
    const scope=coverageScope(coverage);
    if(boundScope&&boundScope!==scope)return count;
    boundScope=scope;
    const ready=new Set(coverage.result.ready);
    for(const [key,amount] of coverage.result.cells){
      if(!key.trim()||!ready.has(key)||!Number.isSafeInteger(amount)||amount<=0)return count;
      cells.add(key);
    }
  }
  if(boundScope)count.cells=cells.size;
  return count;
}
