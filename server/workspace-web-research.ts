import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {discoverySourceNames,explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {readResearchRangeScope} from "../src/domain/research-range";
import {readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {SearchRun,WebHit} from "../src/domain/types";
import type {RuntimeWebResearchProposal,RuntimeWebResearchResult} from "../src/domain/runtime-web-research";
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

export type RuntimeWebTargets={search:boolean;sources:{url:string;title:string}[];confirmedFallback?:true};
type WebOperationInput={
 proposal:RuntimeWebResearchProposal;urls:string[];question:string;config:NonNullable<RuntimeActionContext["body"]>["config"];
 tools:NonNullable<RuntimeActionContext["body"]>["deepseekTools"];scope:RuntimeActionContext["frozen"]["scope"];confirmedFallback?:true;
};

function allowsWeb(question:string){
 const policy=explicitDiscoverySourcePolicy(question);
 return policy?.mode!=="restricted"||policy.sources.includes("web");
}
function webFallbackPredecessors(question:string){
 const policy=explicitDiscoverySourcePolicy(question);
 if(policy?.mode!=="restricted"||policy.fallback!=="no_match")return [];
 const index=policy.sources.indexOf("web");
 return index>0?policy.sources.slice(0,index):[];
}
function webFallbackAllowed(question:string,confirmed=false){
 return !webFallbackPredecessors(question).length||confirmed;
}
export function confirmedWorkspaceWebFallback(context:RuntimeActionContext,all:RuntimeOperation[],phase:number){
 const question=context.body?.query,binding=context.executorBinding;
 if(!question||!binding)return false;
 const predecessors=webFallbackPredecessors(question);
 if(!predecessors.length||predecessors.includes("constellation"))return false;
 const original=modelSafeText(question).trim();
 return all.some(op=>{
  if(op.kind!=="discover-materials"||op.status!=="complete"||op.runId!==binding.originRunId||op.turnId!==binding.originTurnId||
    op.conversationId!==context.conversationId||op.input.executorSessionId!==binding.sessionId||!(Number(op.input.executorCycle)<phase)||
    op.input.researchRevision!==context.frozen.researchRevision||!isDeepStrictEqual(op.input.scope,context.frozen.scope)||
    (op.input.delegationQuery??op.input.query)!==original)return false;
  const result=readWorkspaceDiscoveryResult(op.result?.result);
  if(result?.batchId!==op.operationId||!result.channels)return false;
  const receipts=new Map(result.channels.map(channel=>[channel.source,channel]));
  if(receipts.size!==result.channels.length)return false;
  const web=receipts.get(discoverySourceNames.web);
  return !!web&&web.status!=="not_requested"&&predecessors.every(source=>{
   const prior=source==="constellation"?undefined:receipts.get(discoverySourceNames[source]);
   return prior?.status==="done"&&prior.count===0;
  });
 });
}
export function allowsIndependentResearch(question:string){
 return researchEvidenceAuthority(question,{action:"read",targets:[]}).allowDiscovery;
}
export function buildRuntimeWebTargets(body:NonNullable<RuntimeActionContext["body"]>,receipts:RuntimeWebResearchResult[]=[],confirmedFallback=false):RuntimeWebTargets|undefined{
 if(!allowsWeb(body.query))return;
 if(!webFallbackAllowed(body.query,confirmedFallback))return {search:false,sources:[]};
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

export function verifyRuntimeWebProposal(proposal:RuntimeWebResearchProposal,targets:RuntimeWebTargets|undefined,question:string){
 return webFallbackAllowed(question,targets?.confirmedFallback===true)&&verifySavedRuntimeWebBinding(proposal,targets,question);
}
/** A pre-upgrade admission can still be locked for failure and grant revocation.
 * The worker separately enforces the frozen fallback confirmation before dispatch. */
export function verifySavedRuntimeWebBinding(proposal:RuntimeWebResearchProposal,targets:RuntimeWebTargets|undefined,question:string){
 if(!targets||!allowsWeb(question))return false;
 if(proposal.mode==="search")return targets.search&&modelSafeText(proposal.query)===proposal.query;
 const urls=proposal.sources.map(source=>publicPage(source.url));
 return urls.every((url,index)=>url&&url===proposal.sources[index].url&&targets.sources.some(target=>target.url===url))&&new Set(urls).size===urls.length;
}

/** Provider-specific choices stay frozen with the original action. The old
 * authority still independently checks approval, replay, host and budget. */
export function workspaceWebResearchDomain():RuntimeActionDomain{
 return {capabilities:["research_web"],async prepare(_db,context,action){
  if(action.capability!=="research_web"||!context.body||!verifyRuntimeWebProposal(action.proposal,context.webTargets,context.body.query))
   throw new TaskConflict("网页取证未获原用户范围或原来源授权。");
  const body=context.body,now=Date.now(),expiresAt=now+180000;
  const input:WebOperationInput={proposal:action.proposal,question:body.query,config:body.config,tools:body.deepseekTools,
   urls:action.proposal.mode==="read"?action.proposal.sources.map(source=>source.url):[],scope:context.frozen.scope,
   ...(context.webTargets?.confirmedFallback===true?{confirmedFallback:true}:{})};
  return {kind:"research-web",input:{webResearch:input},checkpoint:{stepId:context.stepId},wait:{stepId:context.stepId,kind:"service",
   request:{capability:"research_web",mode:action.proposal.mode},expiresAt},wakeAt:now};
 },receipt(op){
  if(op.kind!=="research-web"||!["complete","failed","cancelled"].includes(op.status))return;
  const result=readSavedWebResearch(op);
  return {capability:"research_web",operationId:op.operationId,stepId:op.currentStepId??String(op.checkpoint?.stepId),
   status:op.status as "complete"|"failed"|"cancelled",...(result?{result}:{})};
 }};
}

function webSearches(input:unknown):SearchRun[]{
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
 if(!input||saved?.mode!==input.proposal.mode)return;
 return {mode:saved.mode,searches:webSearches(saved.searches),complete:op.status==="complete"&&saved.complete===true};
}
type Checkpoint=WorkspaceDiscoveryStepState&{stepId:string;webResearch?:RuntimeWebResearchResult;terminalStatus?:"complete"|"failed"};

export async function runWorkspaceWebResearch(services:Pick<RuntimeServices,"tasks"|"coverage"|"webTools">,operations:RuntimeOperationsStore,op:RuntimeOperation,signal:AbortSignal){
 const input=op.input.webResearch as WebOperationInput|undefined,stepId=op.currentStepId;
 if(!input||!stepId)return new TaskParked();
 const step=await operations.readStep(op.operationId,stepId);
 if(!step)return new TaskParked();
 const locked=(db:import("pg").PoolClient,status:string[])=>lockVerifiedActionInTransaction(db,op,{expectedStepId:stepId,allowedStates:status});
 const finish=(status:"complete"|"failed",saved?:RuntimeWebResearchResult,requestId?:string)=>operations.transaction(async db=>{
  if(!await locked(db,["waiting","received","expired"]))return;
  if(requestId){
   const receipt=await operations.receiptInTransaction(db,{operationId:op.operationId,stepId,kind:"service",requestId,receiptId:requestId,
    payload:{webResearch:saved}},{requireLease:true});
   if(receipt.status!=="accepted")return;
  }
  await operations.finishInTransaction(db,op.operationId,status,saved?{webResearch:saved}:undefined);
 });
 if(!await operations.transaction(db=>locked(db,["waiting"])))return new TaskParked();
 const deadline=step.expiresAt??Date.now();
 const prior=op.checkpoint?.kind===workspaceDiscoveryStepKind?op.checkpoint as Checkpoint:undefined;
 const authority=services.webTools;
 if(!authority||!allowsWeb(input.question)||!webFallbackAllowed(input.question,input.confirmedFallback===true)){
  if(prior?.delegation.grant)await authority?.revoke(prior.delegation.grant).catch(()=>{});
  await finish("failed",prior?.webResearch);
  return new TaskParked();
 }
 if(deadline<=Date.now()){
  if(prior?.delegation.grant)await authority.revoke(prior.delegation.grant).catch(()=>{});
  await finish("failed",prior?.webResearch);
  return new TaskParked();
 }
 const dispatch=await operations.prepareDispatch(op.operationId,stepId);
 if(!dispatch)return new TaskParked();
 const {proposal,question,config,tools}=input;
 const read=proposal.mode==="read";
 const expected=webGrantInput(op.operationId,dispatch.requestId,config,tools,read?{kind:"source-read",question,urls:input.urls}:{kind:"discovery",question});
 if(!expected){await finish("failed");return new TaskParked();}
 const hash=createHash("sha256").update(JSON.stringify({proposal,question,config,tools,inputScope:input.scope})).digest("hex");
 if(prior&&(prior.delegation.messageId!==dispatch.requestId||prior.delegation.inputHash!==hash)){
  await finish("failed",prior.webResearch);
  return new TaskParked();
 }
 const saved:Checkpoint=prior??{kind:workspaceDiscoveryStepKind,stepId,delegation:{operation:read?"read":"discover",messageId:dispatch.requestId,inputHash:hash,events:[]}};
 const entry=saved.delegation;
 if(saved.terminalStatus&&saved.webResearch&&entry.grant){
  await authority.revoke(entry.grant);
  await finish(saved.terminalStatus,saved.webResearch,dispatch.requestId);
  return new TaskParked();
 }
 const persist=async()=>{
  signal.throwIfAborted();
  if(Buffer.byteLength(JSON.stringify(saved))>8*1024*1024||!await services.tasks.saveStep?.(op.operationId,saved))
   throw Error("原网页取证失去租约或超过恢复范围。");
 };
 if(!prior){
  const scope=readResearchRangeScope(input.scope);
  if(input.scope!==undefined&&(!scope||(await readWorkspaceResearchCoverage(scope,services.coverage,signal,true)).status!=="ready")){
   await finish("failed");return new TaskParked();
  }
 }
 if(!entry.reserved){
  // Persist a reservation boundary before acquiring a grant. An interrupted
  // reservation with no confirmed token is never retried or sent upstream.
  entry.reserved=true;await persist();
  try{entry.grant=await authority.reserve(expected);}
  catch(error){signal.throwIfAborted();await finish("failed");return new TaskParked();}
  try{await persist();}catch(error){await authority.revoke(entry.grant).catch(()=>{});throw error;}
 }
 if(!entry.grant){await finish("failed");return new TaskParked();}
 const grant=entry.grant;
 const projector=(searches:unknown,complete:boolean):RuntimeWebResearchResult=>({mode:proposal.mode,searches:webSearches(searches),complete});
 const options:DiscoveryA2AOptions={durable:entry,persist,park:async()=>{
  await operations.reschedule(op.operationId,stepId,Math.min(Date.now()+500,deadline));throw new TaskParked();
 },authorizeReplay:()=>authority.canReplay?.(grant,op.operationId,dispatch.requestId)??Promise.resolve(false),
  onAccepted:async binding=>{await authority.bind(grant,binding.discoveryId);entry.binding=binding;await persist();},
  onCheckpoint:async binding=>{entry.binding=binding;await persist();},
  onEvent:async event=>{
   const result=event.sourceReadResult??event.sourceReadProgress??event.result;
   if(result){saved.webResearch=projector(result.searches,false);await persist();}
  }};
 try{
  const scope=readResearchRangeScope(input.scope);
  const {filters,selection,caseId,citation,attachedScope}=scopedQuestionContext(scope?[scope]:[],null);
  const request:SourceReadInput|DiscoveryBusinessInput=read?{question:modelSafeText(question),deepseekFetch:tools?.fetch===true,
   targets:proposal.sources.map(source=>({kind:"web",url:source.url,title:source.url,...(source.locators?{locators:source.locators}:{})})),runtimeWebToolGrant:grant}
   :{query:explicitDiscoverySourcePolicy(question)?.mode==="restricted"?modelSafeText(question):proposal.query,history:[],references:[],currentDatasets:[],deepseekTools:tools,
     scope:{filters,selection,caseId,citation,attachedScope},runtimeWebToolGrant:grant};
  const result=read?await readSourcesThroughA2A(dispatch.requestId,request as SourceReadInput,signal,()=>{},options)
   :await discoverThroughA2A(dispatch.requestId,request as DiscoveryBusinessInput,signal,()=>{},options);
  const complete=entry.binding?.state==="TASK_STATE_COMPLETED"&&result.issues.length===0;
  const evidence=projector(result.searches,complete);
  saved.webResearch=evidence;saved.terminalStatus=complete?"complete":"failed";await persist();
  await authority.revoke(grant);
  await finish(saved.terminalStatus,evidence,dispatch.requestId);
 }catch(error){
  if(error instanceof TaskParked)return error;
  signal.throwIfAborted();
  if(error instanceof DiscoveryA2AError&&error.reason!=="RUNTIME_PERSISTENCE_FAILED"){
   await authority.revoke(grant).catch(()=>{});
   await finish("failed",saved.webResearch);
  }else await operations.reschedule(op.operationId,stepId,Math.min(Date.now()+1000,deadline)).catch(()=>{});
 }
 return new TaskParked();
}
