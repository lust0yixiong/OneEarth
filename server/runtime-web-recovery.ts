import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {hasReadWebExcerpt} from "../src/domain/web-preview";
import {publicPage} from "./fetch-pages";
import type {RuntimeActionDecision} from "./runtime-action-executor";
import type {RuntimeOperation} from "./runtime-operations";

// Count only saved, successful reads. Never use search snippets, submitted
// text, a requested locator or a model claim to infer completion.
export function webReadRecovery(receipts:readonly (RuntimeActionReceipt|undefined)[]){
 const pages=new Set<string>();
 for(const r of receipts){
  if(r?.capability!=="research_web"||r.status==="cancelled"||r.result?.mode!=="read"||r.result.receiptVersion!==1)continue;
  for(const run of r.result.searches){
   if(run.kind!=="source-read"||run.status!=="done"&&run.status!=="partial")continue;
   for(const hit of run.hits){
    const url=publicPage(hit.url);
    if(url&&url===publicPage(run.query)&&hit.readBy==="platform"&&
       (hit.stage==="page-excerpt"||hit.stage==="pdf-excerpt")&&hasReadWebExcerpt(hit))pages.add(url);
   }
  }
 }
 return pages.size?{kind:"review-sources" as const,readCount:pages.size}:undefined;
}

export function checkedWebRecovery(value:unknown){
 const r=value as {kind?:unknown;readCount?:unknown}|undefined;
 if(r?.kind!=="review-sources"||typeof r.readCount!=="number"||!Number.isSafeInteger(r.readCount)||r.readCount<1)return;
 return {kind:"review-sources" as const,readCount:r.readCount};
}
export function webRecoveryMessage(value:unknown){
 const r=checkedWebRecovery(value);
 if(!r)return;
 return "本轮已保存 "+r.readCount+" 个网页或 PDF 的原文节选，最终答复未通过核验。请打开本轮操作记录查看原文，选择需要的来源后继续核对。";
}

// Only compare completed operations in this session and frozen scope. Reads,
// new queries and retries after a failed search remain independent.
export function repeatedWebSearch(decision:RuntimeActionDecision,all:readonly RuntimeOperation[],
 receipt:(op:RuntimeOperation)=>RuntimeActionReceipt|undefined,question:string|undefined,revision:unknown){
 if(decision.kind!=="operations")return false;
 const queries=new Set<string>();
 for(const {action} of decision.operations){
  if(action.capability!=="research_web"||action.proposal.mode!=="search")continue;
  const query=action.proposal.query.trim();
  if(queries.has(query))return true;
  queries.add(query);
 }
 return !!queries.size&&all.some(op=>{
  if(op.kind!=="research-web"||op.status!=="complete"||op.input.researchRevision!==revision)return false;
  const prior=op.input.webResearch as {question?:string;proposal?:{mode?:string;query?:string}}|undefined;
  if(!prior||prior.question!==question||prior.proposal?.mode!=="search"||
    !prior.proposal.query||!queries.has(prior.proposal.query.trim()))return false;
  const r=receipt(op);
  return r?.capability==="research_web"&&r.status==="complete"&&r.result?.mode==="search"&&
   r.result.searches.some(run=>run.status==="done"&&run.hits.length>0);
 });
}
