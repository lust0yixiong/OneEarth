import {checkedSpatialGrants,type SpatialGrantPublication} from "./spatial-grant-publication";
import {checkedComparisonEntry,type ComparisonEntryPublication} from "./comparison-entry";
import {createHash} from "node:crypto";
import {validPaperRecord, paperId, type PaperRecord} from "../src/domain/paper-record";
import {curatedQuestionKeyFor} from "./discovery-question-membership-curated";
import {publicListedNameDigest, publicListedUsageIdentityDigest} from "./discovery-question-membership-public-listed";
import {bindingDigest, type QuestionPublication} from "./question-publication-bindings";

/** Private input from the approving publisher. No search results or UI requests
 * are accepted here. Names are used only to reproduce the approved digest. */
export interface SpatialApproval {
  paperId: string; rqId: string; datasetId: string; dsKey: string; sourceId: string;
  questionVersion: string; taskSha256: string; name: string;
}

type Upsert = {operation:"add"|"change"|"restore"; record:PaperRecord;
  spatialApprovals:SpatialApproval[]; previousId?:string};
type Removal = {operation:"revoke"; dsKey:string; previousId:string};
export interface AuthorizedBatch {
  schema:"oneearth.authorized-papers/1";
  expectedHead:{generation:string;revision:string};
  sourceVersion:string;
  authorizationRevision:string;
  /** Counts of THIS reviewed batch, not an upstream total. */
  complete:true;
  operationCount:number;
  approvalCount:number;
  operations:(Upsert|Removal)[];
  /** Full replacement for this head. [] explicitly withdraws all uses. */
  spatialGrants?:SpatialGrantPublication[];
  comparisonEntry?:ComparisonEntryPublication;
}

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("授权发布批次不完整或成员依据不符");
}
const text = (v:unknown):v is string => typeof v==="string" && !!v && v===v.trim() && !/[\x00-\x1f\x7f]/.test(v);
const hash = (data: unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");

function approvedRecord(row:Upsert,sourceVersion:string,authorizationRevision:string) {
  const record = row.record;
  check(validPaperRecord(record) && !record.catalogSummary && !("questionPublication" in record));
  check(text(record.dsKey) && Array.isArray(row.spatialApprovals));
  const usages = new Set<string>();
  for(const tab of record.need.tabs){
    if(tab.kind!=="table" || tab.label!=="论文用法（本页）") continue;
    for(const r of tab.rows ?? []) if(text(r[4]) && text(r[5])) usages.add(JSON.stringify([r[4],r[5]]));
  }
  const spatial = new Set<string>();
  for(const grant of row.spatialApprovals){
    check(grant.dsKey===record.dsKey && grant.sourceId===record.id);
    check(usages.has(JSON.stringify([grant.paperId,grant.datasetId])));
    const key=curatedQuestionKeyFor({paperId:grant.paperId,rqId:grant.rqId});
    check(key && text(grant.questionVersion) && text(grant.taskSha256) && /^[0-9a-f]{64}$/.test(grant.taskSha256));
    const seal=bindingDigest(key,grant.questionVersion,grant.taskSha256,{
      usageIdentitySha256:publicListedUsageIdentityDigest(grant.paperId,grant.datasetId,record.dsKey),
      nameSha256:publicListedNameDigest(grant.name)
    });
    check(!spatial.has(seal));
    spatial.add(seal);
  }
  const questionPublication: QuestionPublication = {sourceVersion,authorizationRevision,sourceId:record.id,
    spatial:[...spatial].sort()};
  const content={...record,questionPublication};
  return {...content,id:"earthnano:"+hash(content)};
}

/** Validate the entire delta before opening a transaction. Omission is never deletion. */
export function prepareAuthorizedBatch(input: AuthorizedBatch) {
  check(input?.schema==="oneearth.authorized-papers/1" && input.complete===true &&
    text(input.expectedHead?.generation) && text(input.expectedHead?.revision) &&
    text(input.sourceVersion) && text(input.authorizationRevision) &&
    Array.isArray(input.operations) && (input.operations.length>0 || input.spatialGrants!==undefined) && input.operations.length===input.operationCount);
  const additions: PaperRecord[]=[];
  const changes: {dsKey:string;record:PaperRecord;expectedCurrentId:string}[]=[];
  const revocations: {dsKey:string;expectedId:string}[]=[];
  const restorations: {dsKey:string;record:PaperRecord;expectedRevokedId:string}[]=[];
  const keys=new Set<string>();
  let approvals=0;
  for(const row of input.operations){
    const dsKey=row.operation==="revoke"?row.dsKey:row.record.dsKey;
    check(text(dsKey)&&!keys.has(dsKey));
    keys.add(dsKey);
    if(row.operation==="revoke"){
      check(paperId(row.previousId));
      revocations.push({dsKey,expectedId:row.previousId});
      continue;
    }
    const record=approvedRecord(row,input.sourceVersion,input.authorizationRevision);
    approvals+=row.spatialApprovals.length;
    if(row.operation==="add"){
      check(row.previousId===undefined);
      additions.push(record);
    }else{
      check(row.previousId && paperId(row.previousId));
      if(row.operation==="change") changes.push({dsKey,record,expectedCurrentId:row.previousId});
      else if(row.operation==="restore") restorations.push({dsKey,record,expectedRevokedId:row.previousId});
      else check(false);
    }
  }
  check(approvals===input.approvalCount);
  const {generation,revision}=input.expectedHead;
  const grants=input.spatialGrants===undefined?undefined:checkedSpatialGrants(input.spatialGrants);
  return {expectedHead:{generation,revision},sourceVersion:input.sourceVersion,authorizationRevision:input.authorizationRevision,
    additions,changes,revocations,restorations,
    ...(grants===undefined?{}:{spatialGrants:grants}),
    ...(input.comparisonEntry===undefined?{}:{comparisonEntry:checkedComparisonEntry(input.comparisonEntry,grants)})};
}
