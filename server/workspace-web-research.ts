import {delegationScope} from "./discovery-delegation-owner";
import {discoveryFallbackQuestion,discoveryWebFirstQuestion} from "./discovery-source-authority";
import {supportsEvidenceContinuity} from "./research-summary";
import {workspaceDelegatedResearchProgress,type ResearchProgressFact} from "./research-progress";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {discoverySourceNames,explicitDiscoverySourcePolicy,type DiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {readResearchRangeScope} from "../src/domain/research-range";
import {readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {readResearchReceiptChannels,readResearchReceiptDiagnostic,type ResearchReceiptChannel,type ResearchReceiptDiagnostic} from "../src/domain/research-receipt";
import type {SearchRun,WebHit} from "../src/domain/types";
import type {RuntimeWebResearchProposal,RuntimeWebResearchResult} from "../src/domain/runtime-web-research";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {discoverThroughA2A,readSourcesThroughA2A,DiscoveryA2AError,type DiscoveryA2AOptions,type DiscoveryBusinessInput} from "./discovery-a2a-client";
import type {SourceReadInput} from "./discovery-materials-contract";
import {publicPage} from "./fetch-pages";
import {modelSafeText,modelSafeValue} from "./model-context-safety";
import {webGrantInput} from "./runtime-web-tool-authority";
import type {RuntimeActionContext,RuntimeActionDomain} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeServices} from "./runtime-turn";
import {TaskConflict,TaskParked} from "./task-store";
import {workspaceDiscoveryStepKind,type WorkspaceDiscoveryStepState} from "./runtime-step";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {researchEvidenceAuthority} from "./research-evidence";
import {readWorkspaceResearchCoverage} from "./workspace-research-state";
import {projectResearchChannels,projectWebSearches,reconcileWebChannel,researchFailure} from "./research-receipt-projection";
import {discoveryRecoveryPolicy,unconfirmedDiscoverySubmission} from "./discovery-delegation-recovery";
import {assertPublicAnswerSafe} from "./public-answer-stream";

export type RuntimeWebTargets={search:boolean;sources:{url:string;title:string}[];confirmedFallback?:true};
type WebOperationInput={
 proposal:RuntimeWebResearchProposal;urls:string[];question:string;config:NonNullable<RuntimeActionContext["body"]>["config"];
 tools:NonNullable<RuntimeActionContext["body"]>["deepseekTools"];scope:RuntimeActionContext["frozen"]["scope"];confirmedFallback?:true;sourcePolicy?:DiscoverySourcePolicy|null;
 searchScope?:"web";fallbackQuery?:string;
};

export function readWebHandoffQuery(value:unknown){
 if(typeof value!=="string"||value!==value.trim()||!value||value.length>120||value!==modelSafeText(value)||
    /https?:\/\/|[\u0000-\u001f\u007f]/iu.test(value))return;
 try{assertPublicAnswerSafe(value);return value;}catch{return;}
}

function allowsWeb(question:string,authority?:DiscoverySourcePolicy|null){
 const policy=authority===undefined?explicitDiscoverySourcePolicy(question):authority;
 return policy?.mode!=="restricted"||policy.sources.includes("web");
}
function webFallbackPredecessors(question:string,authority?:DiscoverySourcePolicy|null){
 const policy=authority===undefined?explicitDiscoverySourcePolicy(question):authority;
 if(policy?.mode!=="restricted"||policy.fallback!=="no_match")return [];
 const index=policy.sources.indexOf("web");
 return index>0?policy.sources.slice(0,index):[];
}
function webFallbackAllowed(question:string,confirmed=false,authority?:DiscoverySourcePolicy|null){
 return !webFallbackPredecessors(question,authority).length||confirmed;
}
export function workspaceCatalogueFallback(context:RuntimeActionContext,operations:RuntimeOperation[],phase:number){
 const binding=context.executorBinding,question=context.body?.query;
 if(!binding||!question)return;
 const authority=binding.discoverySourceAuthority;
 const policy=authority?authority.policy:explicitDiscoverySourcePolicy(question);
 if(!policy||!(policy.mode==="restricted"&&policy.fallback==="no_match"||policy.mode==="preferred")||
    policy.sources[0]!=="web")return;
 const original=discoveryWebFirstQuestion(authority,question);
 const searches=operations.filter(op=>{
  const input=op.input.webResearch as WebOperationInput|undefined;
  return op.kind==="research-web"&&op.input.executorSessionId===binding.sessionId&&
   op.runId===binding.originRunId&&op.turnId===binding.originTurnId&&op.conversationId===context.conversationId&&
   op.input.accessHash===context.accessHash&&Number(op.input.executorCycle)<phase&&
   op.input.researchRevision===context.frozen.researchRevision&&
   input?.searchScope==="web"&&input.proposal.mode==="search"&&(input.fallbackQuery??input.question)===original&&
   isDeepStrictEqual(input.scope,context.frozen.scope)&&isDeepStrictEqual(input.sourcePolicy,authority?.policy);
 });
 if(searches.some(op=>{
  const receipt=readSavedWebResearch(op);
  return receipt?.channels?.some(row=>row.source===discoverySourceNames.web&&row.count>0)||
   receipt?.searches.some(run=>(run.resultCount??run.hits.length)>0);
 })||searches.some(op=>op.status==="queued"||op.status==="running"))return;
 const source=searches.at(-1);
 if(source?.status!=="complete")return;
 const receipt=readSavedWebResearch(source),web=receipt?.channels?.find(row=>row.source===discoverySourceNames.web);
 if(receipt?.receiptVersion===1&&receipt.complete&&!receipt.truncated&&web?.status==="done"&&web.count===0&&
    !web.truncated&&receipt.searches.length&&receipt.searches.every(run=>run.status==="done"&&run.resultCount===0))
  return source.operationId;
}
export function confirmedWorkspaceWebFallback(context:RuntimeActionContext,all:RuntimeOperation[],phase:number){
 const question=context.body?.query,binding=context.executorBinding;
 if(!question||!binding)return false;
 const authority=binding.discoverySourceAuthority;
 const predecessors=webFallbackPredecessors(question,authority?.policy);
 if(!predecessors.length||predecessors.includes("constellation"))return false;
 const original=discoveryFallbackQuestion(authority)??modelSafeText(question).trim();
 const prior=all.filter(op=>{
  if(op.kind!=="discover-materials"||op.runId!==binding.originRunId||op.turnId!==binding.originTurnId||
    op.conversationId!==context.conversationId||op.input.executorSessionId!==binding.sessionId||!(Number(op.input.executorCycle)<phase)||
    op.input.researchRevision!==context.frozen.researchRevision||!isDeepStrictEqual(op.input.scope,context.frozen.scope)||
    (authority&&!isDeepStrictEqual(op.input.sourceAuthority,authority))||
    (op.input.delegationQuery??op.input.query)!==original)return false;
  return true;
 });
 if(prior.some(op=>op.status==="running"||op.status==="queued"))return false;
 const originalReceipts=prior.flatMap(op=>{
  const result=readWorkspaceDiscoveryResult(op.result?.result);
  return result?.batchId===op.operationId&&result.receiptVersion===1&&result.channels?[{op,channels:result.channels}]:[];
 });
 if(originalReceipts.some(({channels})=>channels.some(channel=>
   predecessors.some(source=>source!=="constellation"&&channel.source===discoverySourceNames[source])&&channel.count>0)))return false;
 return originalReceipts.some(({op,channels})=>{
  if(op.status!=="complete")return false;
  const receipts=new Map(channels.map(channel=>[channel.source,channel]));
  const web=receipts.get(discoverySourceNames.web);
  const handoff=web?.status==="not_requested"&&web.diagnostic?.reason==="separate-web-action"&&web.count===0;
  const webEligible=op.input.searchScope==="catalogue-handoff"?handoff:!!web&&web.status!=="not_requested";
  return webEligible&&predecessors.every(source=>{
   const prior=source==="constellation"?undefined:receipts.get(discoverySourceNames[source]);
   return prior?.status==="done"&&prior.count===0&&prior.truncated!==true;
  });
 });
}
export function allowsIndependentResearch(question:string){
 return researchEvidenceAuthority(question,{action:"read",targets:[]}).allowDiscovery;
}
export function buildRuntimeWebTargets(body:NonNullable<RuntimeActionContext["body"]>,receipts:RuntimeWebResearchResult[]=[],confirmedFallback=false,
 authority?:DiscoverySourcePolicy|null):RuntimeWebTargets|undefined{
 if(!allowsWeb(body.query,authority))return;
 if(!webFallbackAllowed(body.query,confirmedFallback,authority))return {search:false,sources:[]};
 const sources=new Map<string,string>();
 const add=(raw:string,title:string)=>{
  const url=publicPage(raw);if(url&&sources.size<24&&!sources.has(url))sources.set(url,modelSafeText(title).slice(0,240));
 };
 for(const [url] of body.query.matchAll(/https?:\/\/[^\s\u3000<>「」“”。，！？；）]+/gu))add(url.replace(/[),.;!?]+$/u,""),"用户给出的公开原站");
 for(const item of body.serverExecutorInput?.selectedContext?.answerReferences??[])
  if(item.reference.kind==="web")add(item.reference.url,item.reference.title);
 for(const receipt of receipts)for(const hit of receipt.searches.flatMap(run=>run.hits))add(hit.url,hit.title);
 return {search:allowsIndependentResearch(body.query),sources:Array.from(sources,([url,title])=>({url,title})),...(confirmedFallback?{confirmedFallback:true}:{})};
}

export function verifyRuntimeWebProposal(proposal:RuntimeWebResearchProposal,targets:RuntimeWebTargets|undefined,question:string,
 authority?:DiscoverySourcePolicy|null){
 return webFallbackAllowed(question,targets?.confirmedFallback===true,authority)&&verifySavedRuntimeWebBinding(proposal,targets,question,authority);
}
/** A pre-upgrade admission can still be locked for failure and grant revocation.
 * The worker separately enforces the frozen fallback confirmation before dispatch. */
export function verifySavedRuntimeWebBinding(proposal:RuntimeWebResearchProposal,targets:RuntimeWebTargets|undefined,question:string,
 authority?:DiscoverySourcePolicy|null){
 if(!targets||!allowsWeb(question,authority))return false;
 if(proposal.mode==="search")return targets.search&&modelSafeText(proposal.query)===proposal.query;
 const urls=proposal.sources.map(source=>publicPage(source.url));
 return urls.every((url,index)=>url&&url===proposal.sources[index].url&&targets.sources.some(target=>target.url===url))&&new Set(urls).size===urls.length;
}

export function pendingWorkspaceWebHandoff(context:RuntimeActionContext,operations:RuntimeOperation[],phase:number){
 const binding=context.executorBinding,question=context.body?.query;
 if(!binding?.capabilities.includes("research_web")||!question||!context.webTargets?.search||
    operations.some(op=>op.kind==="research-web"&&(op.input.webResearch as WebOperationInput|undefined)?.proposal.mode==="search"))return;
 for(const op of operations){
  if(op.kind!=="discover-materials"||op.status!=="complete"||op.input.searchScope!=="catalogue-handoff"||
     op.input.executorCompletion!=="await-result"||op.input.executorCycle!==phase-1||
     op.input.executorSessionId!==binding.sessionId||op.runId!==binding.originRunId||op.turnId!==binding.originTurnId||
     op.conversationId!==context.conversationId||op.input.accessHash!==context.accessHash||
     op.input.researchRevision!==context.frozen.researchRevision||!isDeepStrictEqual(op.input.scope,context.frozen.scope))continue;
  const result=readWorkspaceDiscoveryResult(op.result?.result),query=readWebHandoffQuery(op.result?.webHandoffQuery);
  if(result?.batchId!==op.operationId||result.query!==op.input.query||
     !result.channels?.some(channel=>channel.source===discoverySourceNames.web&&channel.status==="not_requested"&&
      channel.count===0&&channel.diagnostic?.reason==="separate-web-action")||!query)continue;
  const proposal={mode:"search",query} as const;
  if(verifyRuntimeWebProposal(proposal,context.webTargets,question,binding.discoverySourceAuthority?.policy))
   return {operationId:op.operationId,proposal};
 }
}

/** Provider-specific choices stay frozen with the original action. The old
 * authority still independently checks approval, replay, host and budget. */
export function workspaceWebResearchDomain():RuntimeActionDomain{
 return {capabilities:["research_web"],async prepare(_db,context,action){
  const sourcePolicy=context.executorBinding?.discoverySourceAuthority?.policy;
  if(action.capability!=="research_web"||!context.body||!verifyRuntimeWebProposal(action.proposal,context.webTargets,context.body.query,sourcePolicy))
   throw new TaskConflict("网页取证未获原用户范围或原来源授权。");
  const body=context.body,now=Date.now(),expiresAt=now+180000;
  const recovery=discoveryRecoveryPolicy(context.executorBinding?.adapter.revision);
  const authority=context.executorBinding?.discoverySourceAuthority;
  const policy=authority?authority.policy:explicitDiscoverySourcePolicy(body.query);
  const fallbackQuery=discoveryFallbackQuestion(authority)??(policy?.mode==="preferred"&&policy.sources[0]==="web"?
   discoveryWebFirstQuestion(authority,body.query):undefined);
  const input:WebOperationInput={proposal:action.proposal,question:body.query,config:body.config,tools:body.deepseekTools,
   urls:action.proposal.mode==="read"?action.proposal.sources.map(source=>source.url):[],scope:context.frozen.scope,
   ...(action.proposal.mode==="search"?{searchScope:"web"}:{}),
   ...(action.proposal.mode==="search"&&fallbackQuery?{fallbackQuery}:{}),
   ...(context.webTargets?.confirmedFallback===true?{confirmedFallback:true}:{}),
   ...(sourcePolicy!==undefined?{sourcePolicy}:{})};
  return {kind:"research-web",input:{webResearch:input,researchRevision:context.frozen.researchRevision,
   ...(supportsEvidenceContinuity(context.executorBinding?.adapter.revision)?{webResearchStepId:context.stepId}:{}),
   ...(recovery?{discoveryRecovery:recovery}:{})},checkpoint:{stepId:context.stepId},wait:{stepId:context.stepId,kind:"service",
   request:{capability:"research_web",mode:action.proposal.mode},expiresAt},wakeAt:now};
 },receipt(op){
  if(op.kind!=="research-web"||!["complete","failed","cancelled"].includes(op.status))return;
  const result=readSavedWebResearch(op);
  return {capability:"research_web",operationId:op.operationId,stepId:op.currentStepId??String(op.input.webResearchStepId??op.checkpoint?.stepId??op.input.runtimeActionStepId),
   status:op.status as "complete"|"failed"|"cancelled",...(result?{result}:{})};
 }};
}

type WebMaterial={searches?:SearchRun[];sourceStatus?:unknown;issues?:string[];clarification?:string;questionCheck?:unknown};

export function projectManagedDiscoveryWeb(material:WebMaterial|undefined,finished:boolean,diagnostic?:ResearchReceiptDiagnostic):RuntimeWebResearchResult|undefined{
 const {searches,truncated}=projectWebSearches(material?.searches);
 const channels=projectResearchChannels(material?.sourceStatus,searches).filter(channel=>channel.source===discoverySourceNames.web);
 if(!channels.length&&!searches.length&&!diagnostic)return;
 return {mode:"search",searches,receiptVersion:1,complete:finished&&channels[0]?.status==="done",
  ...(channels.length?{channels}:{}),...(diagnostic?{diagnostic}:{}),...(truncated?{truncated:true}:{})};
}

export function readManagedDiscoveryWeb(op:RuntimeOperation):RuntimeWebResearchResult|undefined{
 if(op.kind!=="discover-materials"||op.input.searchScope!=="discovery-managed")return;
 const saved=op.result?.webResearch as RuntimeWebResearchResult|undefined;
 if(saved?.receiptVersion!==1||saved.mode!=="search")return;
 const {searches,truncated}=projectWebSearches(saved.searches);
 const channels=readResearchReceiptChannels(saved.channels)?.map(row=>reconcileWebChannel(row,searches));
 const diagnostic=readResearchReceiptDiagnostic(saved.diagnostic);
 return {mode:"search",searches,receiptVersion:1,complete:op.status==="complete"&&saved.complete===true&&searches.every(r=>r.status==="done"),
  ...(channels?{channels}:{}),...(diagnostic?{diagnostic}:{}),...(truncated||saved.truncated?{truncated:true}:{})};
}

export function webEvidenceFromReceipt(receipt:RuntimeActionReceipt|undefined){
 return receipt?.capability==="research_web"?receipt.result:receipt?.capability==="find_materials"?receipt.result?.webResearch:undefined;
}

function projectWebResult(proposal:RuntimeWebResearchProposal,material:WebMaterial|undefined,complete:boolean,
 explicitDiagnostic?:ResearchReceiptDiagnostic):RuntimeWebResearchResult{
 const {searches,truncated}=projectWebSearches(proposal.mode==="read"
  ?material?.searches?.filter(run=>proposal.sources.some(source=>source.url===run?.query)):material?.searches);
 const diagnostics=searches.flatMap(run=>run.diagnostic?[run.diagnostic]:[]);
 let diagnostic=explicitDiagnostic,channels=projectResearchChannels(material?.sourceStatus,searches);
 const webChannel=channels.find(channel=>channel.source===discoverySourceNames.web);
 if(material?.clarification||material?.questionCheck){
  diagnostic={stage:"planning",reason:"awaiting-input"};
  if(!channels.length)channels=Object.values(discoverySourceNames).map(source=>({source,status:"not_requested",count:0,diagnostic}));
 }else if(proposal.mode==="read"&&material?.issues){
  const count=searches.filter(run=>run.kind==="source-read"&&run.hits.some(hit=>hit.pageExcerpt&&(hit.stage==="page-excerpt"||hit.stage==="pdf-excerpt"))).length;
  const requested=proposal.sources.length;
  const success=complete&&count===requested&&!diagnostics.length&&searches.every(run=>run.status==="done");
  diagnostic??=success?undefined:diagnostics[0]??{stage:"source-read",reason:"not-read"};
  channels=[{source:"原站读取",status:success?"done":count?"partial":"failed",count,...(diagnostic?{diagnostic}:{}),...(truncated?{truncated:true}:{})}];
  complete=success;
 }else if(webChannel&&webChannel.status!=="done"){
  diagnostic??=webChannel.diagnostic;
  complete=false;
 }else if(!material&&explicitDiagnostic&&["scope","authorization"].includes(explicitDiagnostic.stage)){
  const sources=proposal.mode==="read"?["原站读取"]:Object.values(discoverySourceNames);
  channels=sources.map(source=>({source,status:"not_requested",count:0,diagnostic:explicitDiagnostic}));
 }else if(!complete&&material?.issues?.length&&!diagnostic){
  diagnostic=diagnostics.find(fact=>fact.reason==="egress-denied")??diagnostics[0]??
   channels.find(channel=>channel.status==="failed"||channel.status==="partial")?.diagnostic??{stage:"planning",reason:"planning-incomplete"};
 }
 return {mode:proposal.mode,searches,complete:complete&&searches.every(run=>run.status==="done"),receiptVersion:1,...(channels.length?{channels}:{}),
  ...(diagnostic?{diagnostic}:{}),...(truncated?{truncated:true}:{})};
}
// Unversioned phase inputs are equality-checked against their original stored projection.
function legacyWebSearches(input:unknown):SearchRun[]{
 if(!Array.isArray(input))return [];
 let remaining=24;
 return input.slice(0,12).flatMap((run:SearchRun)=>{
  if(!run||typeof run.engine!=="string"||typeof run.query!=="string"||!Array.isArray(run.hits)||!remaining)return [];
  const hits=run.hits.slice(0,remaining).flatMap((hit:WebHit)=>{
   const url=publicPage(hit?.url);
   if(!url||typeof hit.title!=="string"||!hit.title.trim())return [];
   const stage=hit.stage;
   const read=stage==="page-excerpt"||stage==="pdf-excerpt"||stage==="abstract";
   const pageExcerpt=read&&typeof hit.pageExcerpt==="string"?hit.pageExcerpt.trim().slice(0,8000):"";
   return [modelSafeValue({...hit,url,title:modelSafeText(hit.title).slice(0,240),snippet:typeof hit.snippet==="string"?hit.snippet.slice(0,800):"",
    stage:pageExcerpt?stage:"search-snippet",pageExcerpt:pageExcerpt||undefined})];
  });
  remaining-=hits.length;
  const requestUrl=publicPage(run.requestUrl);
  return hits.length?[{engine:run.engine,query:modelSafeText(run.query).slice(0,1200),status:run.status,hits,...(requestUrl?{requestUrl}:{})}]:[];
 });
}
function readSavedWebResearch(op:RuntimeOperation):RuntimeWebResearchResult|undefined{
 const input=op.input.webResearch as WebOperationInput|undefined;
 const saved=(op.result?.webResearch??op.checkpoint?.webResearch) as RuntimeWebResearchResult|undefined;
 if(!input||!saved||saved.mode!==input.proposal.mode)return;
 if(saved.receiptVersion!==1)return {mode:saved.mode,searches:legacyWebSearches(saved.searches),complete:op.status==="complete"&&saved.complete===true};
 const {searches,truncated}=projectWebSearches(saved.searches);
 const channels=readResearchReceiptChannels(saved.channels)?.map(row=>reconcileWebChannel(row,searches));
 const diagnostic=readResearchReceiptDiagnostic(saved.diagnostic);
 return {mode:saved.mode,searches,complete:op.status==="complete"&&saved.complete===true&&
   searches.every(r=>r.status==="done"),receiptVersion:1,
  ...(channels?{channels}:{}),...(diagnostic?{diagnostic}:{}),...(truncated||saved.truncated===true?{truncated:true}:{})};
}
const searchProgressAreas:ReadonlySet<ResearchProgressFact["area"]>=new Set(["web"]);
const readProgressAreas:ReadonlySet<ResearchProgressFact["area"]>=new Set(["reading"]);
type Checkpoint=WorkspaceDiscoveryStepState&{stepId:string;webResearch?:RuntimeWebResearchResult;terminalStatus?:"complete"|"failed"};

export async function runWorkspaceWebResearch(services:Pick<RuntimeServices,"tasks"|"coverage"|"webTools">,operations:RuntimeOperationsStore,op:RuntimeOperation,signal:AbortSignal){
 const input=op.input.webResearch as WebOperationInput|undefined,stepId=op.currentStepId;
 if(!input||!stepId)return new TaskParked();
 const step=await operations.readStep(op.operationId,stepId);
 if(!step)return new TaskParked();
 const locked=(db:import("pg").PoolClient,status:string[])=>lockVerifiedActionInTransaction(db,op,{expectedStepId:stepId,allowedStates:status});
 const finish=(status:"complete"|"failed",saved?:RuntimeWebResearchResult,requestId?:string,
  unconfirmed?:ReturnType<typeof unconfirmedDiscoverySubmission>)=>operations.transaction(async db=>{
  if(!await locked(db,["waiting","received","expired"]))return;
  if(requestId){
   const receipt=await operations.receiptInTransaction(db,{operationId:op.operationId,stepId,kind:"service",requestId,receiptId:requestId,
    payload:{webResearch:saved}},{requireLease:true});
   if(receipt.status!=="accepted")return;
  }
  await operations.finishInTransaction(db,op.operationId,status,saved?{webResearch:saved,...(unconfirmed?{unconfirmedDiscoverySubmission:unconfirmed}:{})}:undefined);
 });
 if(!await operations.transaction(db=>locked(db,["waiting"])))return new TaskParked();
 const deadline=step.expiresAt??Date.now();
 const prior=op.checkpoint?.kind===workspaceDiscoveryStepKind?op.checkpoint as Checkpoint:undefined;
 const recovery=op.input.discoveryRecovery==="lookup-only"?"lookup-only":undefined;
 const authority=services.webTools;
 const failed=(diagnostic:ResearchReceiptDiagnostic,confirmedNotDispatched=false)=>{
  const saved=prior?.webResearch;
  return saved?{...saved,complete:false,diagnostic}:
   projectWebResult(input.proposal,confirmedNotDispatched?undefined:{},false,diagnostic);
 };
 if(!authority||!allowsWeb(input.question,input.sourcePolicy)||!webFallbackAllowed(input.question,input.confirmedFallback===true,input.sourcePolicy)){
  if(prior?.delegation.grant)await authority?.revoke(prior.delegation.grant).catch(()=>{});
  await finish("failed",failed({stage:"authorization",reason:!authority?"tool-unavailable":"grant-unavailable"},!prior?.delegation.submitted&&!prior?.delegation.binding));
  return new TaskParked();
 }
 if(deadline<=Date.now()){
  if(prior?.delegation.grant)await authority.revoke(prior.delegation.grant).catch(()=>{});
  const unconfirmed=recovery==="lookup-only"?unconfirmedDiscoverySubmission(prior?.delegation):undefined;
  await finish("failed",failed({stage:"delegation",reason:unconfirmed?"outcome-unknown":"timeout"}),undefined,unconfirmed);
  return new TaskParked();
 }
 const dispatch=await operations.prepareDispatch(op.operationId,stepId);
 if(!dispatch)return new TaskParked();
 const {proposal,question,config,tools}=input;
 const read=proposal.mode==="read";
 const allowedTools=input.searchScope==="web"&&tools?{...tools,fetch:false}:tools;
 const expected=webGrantInput(op.operationId,dispatch.requestId,config,allowedTools,read?{kind:"source-read",question,urls:input.urls}:{kind:"discovery",question});
 if(!expected){await finish("failed",failed({stage:"authorization",reason:"grant-unavailable"},!prior?.delegation.submitted&&!prior?.delegation.binding));return new TaskParked();}
 const hash=createHash("sha256").update(JSON.stringify({proposal,question,config,tools,inputScope:input.scope,searchScope:input.searchScope,fallbackQuery:input.fallbackQuery})).digest("hex");
 if(prior&&(prior.delegation.messageId!==dispatch.requestId||prior.delegation.inputHash!==hash)){
  await finish("failed",failed({stage:"delegation",reason:"binding-mismatch"}));
  return new TaskParked();
 }
 const saved:Checkpoint=prior??{kind:workspaceDiscoveryStepKind,stepId,delegation:{operation:read?"read":"discover",messageId:dispatch.requestId,inputHash:hash,events:[]}};
 const entry=saved.delegation;
 if(saved.terminalStatus&&saved.webResearch&&entry.grant){
  await authority.revoke(entry.grant);
  await finish(saved.terminalStatus,saved.webResearch,dispatch.requestId);
  return new TaskParked();
 }
 const persist=async(fact?:ResearchProgressFact)=>{
  signal.throwIfAborted();
  if(Buffer.byteLength(JSON.stringify(saved))>8*1024*1024||!await services.tasks.saveStep?.(op.operationId,saved,fact?{researchProgressFact:fact}:undefined))
   throw Error("原网页取证失去租约或超过恢复范围。");
 };
 if(!prior){
  const scope=readResearchRangeScope(input.scope);
  if(input.scope!==undefined&&(!scope||(await readWorkspaceResearchCoverage(scope,services.coverage,signal,true)).status!=="ready")){
   await finish("failed",failed({stage:"scope",reason:"scope-unverified"},true));return new TaskParked();
  }
 }
 if(!entry.reserved){
  // Persist a reservation boundary before acquiring a grant. An interrupted
  // reservation with no confirmed token is never retried or sent upstream.
  entry.reserved=true;await persist();
  try{entry.grant=await authority.reserve(expected);}
  catch(error){
   signal.throwIfAborted();
   const diagnostic=researchFailure("authorization",error);
   await finish("failed",failed(diagnostic.reason==="request-failed"?{stage:"authorization",reason:"grant-unavailable"}:diagnostic,true));
   return new TaskParked();
  }
  try{await persist();}catch(error){await authority.revoke(entry.grant).catch(()=>{});throw error;}
 }
 if(!entry.grant){await finish("failed",failed({stage:"authorization",reason:"grant-unavailable"},true));return new TaskParked();}
 const grant=entry.grant;
 const options:DiscoveryA2AOptions={durable:entry,scope:delegationScope(op,stepId,deadline),persist,recovery:recovery??"legacy",park:async()=>{
  await operations.reschedule(op.operationId,stepId,Math.min(Date.now()+500,deadline));throw new TaskParked();
 },authorizeReplay:()=>authority.canReplay?.(grant,op.operationId,dispatch.requestId)??Promise.resolve(false),
  onAccepted:async binding=>{await authority.bind(grant,binding.discoveryId);entry.binding=binding;await persist();},
  onCheckpoint:async binding=>{entry.binding=binding;await persist();},
  onEvent:async event=>{
   const result=event.sourceReadResult??event.sourceReadProgress??event.result;
   const searches=result?.searches?.length?result.searches:event.searches?.length?event.searches:saved.webResearch?.searches;
   if(searches||event.result)saved.webResearch=projectWebResult(proposal,{...result,searches},false);
   const fact=workspaceDelegatedResearchProgress(op.operationId,dispatch.requestId,event.researchProgressFact,read?readProgressAreas:searchProgressAreas);
   if(searches||event.result||fact)await persist(fact);
  }};
 try{
  const scope=readResearchRangeScope(input.scope);
  const {filters,selection,caseId,citation,attachedScope}=scopedQuestionContext(scope?[scope]:[],null);
  const request:SourceReadInput|DiscoveryBusinessInput=read?{question:modelSafeText(question),deepseekFetch:tools?.fetch===true,
   targets:proposal.sources.map(source=>({kind:"web",url:source.url,title:source.url,...(source.locators?{locators:source.locators}:{})})),runtimeWebToolGrant:grant}
   :{query:input.fallbackQuery??(explicitDiscoverySourcePolicy(question)?.mode==="restricted"?modelSafeText(question):proposal.query),history:[],references:[],currentDatasets:[],deepseekTools:allowedTools,
     ...(input.searchScope==="web"?{searchScope:input.searchScope}:{}),
     scope:{filters,selection,caseId,citation,attachedScope},runtimeWebToolGrant:grant};
  const result=read?await readSourcesThroughA2A(dispatch.requestId,request as SourceReadInput,signal,()=>{},options)
   :await discoverThroughA2A(dispatch.requestId,request as DiscoveryBusinessInput,signal,()=>{},options);
  const reachedTerminal=entry.binding?.state==="TASK_STATE_COMPLETED";
  const material={...result,searches:result.searches.length?result.searches:saved.webResearch?.searches??[]};
  const evidence=projectWebResult(proposal,material,reachedTerminal&&result.issues.length===0,
   reachedTerminal?undefined:{stage:"delegation",reason:"request-failed"});
  saved.webResearch=evidence;saved.terminalStatus=evidence.complete?"complete":"failed";await persist();
  await authority.revoke(grant);
  await finish(saved.terminalStatus,evidence,dispatch.requestId);
 }catch(error){
  if(error instanceof TaskParked)return error;
  signal.throwIfAborted();
  if(error instanceof DiscoveryA2AError&&error.reason!=="RUNTIME_PERSISTENCE_FAILED"){
   await authority.revoke(grant).catch(()=>{});
   const diagnostic=researchFailure("delegation",error);
   await finish("failed",saved.webResearch?{...saved.webResearch,complete:false,diagnostic}:failed(diagnostic));
  }else await operations.reschedule(op.operationId,stepId,Math.min(Date.now()+1000,deadline)).catch(()=>{});
 }
 return new TaskParked();
}
