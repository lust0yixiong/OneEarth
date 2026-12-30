import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {researchFocusEventName} from "../src/domain/research-region";
import {explicitResearchDate,literalRelativeResearchTime,restoredIntent} from "./plan-adaptation";
import {researchAreaInQuestion,researchRegions} from "./research-region";
import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {setTimeout as pause} from "node:timers/promises";
import test from "node:test";
import express from "express";
import {Pool} from "pg";
import {explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {continuationSourcePolicy,requiredDataSearch,type DataSearchResult} from "./data-search";
import {discoveryFallbackQuestion,discoverySourceAuthority,readDiscoverySourceAuthority,type DiscoverySourceAuthority} from "./discovery-source-authority";
import {discoverySourceAuthorityRevision} from "./research-summary";
import {discoveryDelegationLookupPath,discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import {modelExecutionContext} from "./model-execution-context";
import {bindAnswerReferences} from "./executor-answer-references";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {deriveRuntimeActionPhaseContext} from "./runtime-action-factory";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import type {RuntimeServices} from "./runtime-turn";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {workspaceDiscoveryStepKind} from "./runtime-step";
import {workTasks} from "./task-store";
import {authorizedDiscoveryDelegationQuery} from "./workspace-discovery-action-domain";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceWebResearchDomain} from "./workspace-web-research";
import type {RuntimeWebToolAuthority,WebGrantInput} from "./runtime-web-tool-store";

const restricted="只查海纳，请找能用于湿度核验的公开数据。";
const conditional="先查海纳，找不到再查论文，请找湿度核验资料。";
const conditionalWeb="先查海纳，找不到再查网络，请找湿度核验资料。";
const webFirst="先查网络，找不到再查海纳，请找湿度核验资料。";
const prematureWeb="先查海纳，找不到再查网络，请找风速核验资料。";
const hainaHit="先查海纳，找不到再查网络，请找已有海纳候选的公开资料。";
const preferred="优先查海纳，看看有哪些湿度核验数据。";
const originalOpen="请找可供核对的测量数据及目录。";
const originalHaina="只查海纳，请找可供核对的测量数据及目录。";
const proposedOnlyWeb="只查网络，寻找可供核对的测量数据及目录。";
const inheritedQuery="继续核对目录版次。";
const lostManaged="请搜索并核对湿度观测产品的公开资料。";
const proposal="搜索湿度核验数据，可从网络和论文查找";
const allowedRefinement="只查海纳：核对湿度时序的原目录";
const fixture=process.env.ONEEARTH_WORKSPACE_DISCOVERY_TEST_DATABASE_URL;

test("only the original request can set a channel limit, fallback order or evidence-only boundary",()=>{
 assert.equal(authorizedDiscoveryDelegationQuery(restricted,proposal),restricted);
 assert.equal(authorizedDiscoveryDelegationQuery(conditional,proposal),conditional);
 assert.equal(authorizedDiscoveryDelegationQuery(conditional,"先查海纳，找不到再查论文，只检索一个狭义目录版本。"),conditional);
 assert.equal(authorizedDiscoveryDelegationQuery(preferred,proposal),preferred);
 assert.equal(authorizedDiscoveryDelegationQuery(restricted,allowedRefinement),allowedRefinement);
 assert.equal(authorizedDiscoveryDelegationQuery("请查湿度核验数据",proposal),proposal);
 assert.throws(()=>authorizedDiscoveryDelegationQuery("只依据所引材料，不再查找。",proposal),/未授权独立查找/u);
});

test("frozen source authority distinguishes open, explicit and inherited authorization",()=>{
 const query="请查湿度核验资料。";
 const open=discoverySourceAuthority(query);
 assert.deepEqual(open,{version:1,question:query,policy:null});
 const history=[{role:"user",text:restricted},{role:"assistant",text:"只查网络"}];
 const inherited=discoverySourceAuthority(query,history);
 assert.deepEqual(inherited,{version:1,question:query,policy:{mode:"restricted",sources:["haina"]},inheritedQuestion:restricted});
 assert.deepEqual(readDiscoverySourceAuthority(inherited),inherited);
 assert.equal(readDiscoverySourceAuthority({...inherited,policy:null}),undefined);
 assert.equal(readDiscoverySourceAuthority({...open,inheritedQuestion:restricted}),undefined);
 assert.equal(discoverySourceAuthority("不限来源，请查湿度核验资料。",history)?.policy,null);
 assert.equal(discoverySourceAuthority(query,[...history,{role:"user",text:"不限来源"}])?.policy,null);
 const namedOnTopicChange="换个话题，只查海纳，查区域环境资料。";
 assert.deepEqual(discoverySourceAuthority("继续补查各资料的版次。",[{role:"user",text:namedOnTopicChange}]),
  {version:1,question:"继续补查各资料的版次。",policy:{mode:"restricted",sources:["haina"]},inheritedQuestion:namedOnTopicChange});
 const planned=discoverySourceAuthority(conditionalWeb);
 const successfulParent={plan:{sourcePolicy:planned?.policy},
  sourceStatus:[{source:"海纳专区检索",status:"done",count:1},{source:"网络检索",status:"not_requested",count:0}]} as DataSearchResult;
 assert.deepEqual(continuationSourcePolicy(successfulParent,proposedOnlyWeb,planned?.policy),{mode:"restricted",sources:["haina"]});
 const openParent={plan:{},sourceStatus:[]} as unknown as DataSearchResult;
 assert.equal(continuationSourcePolicy(openParent,proposedOnlyWeb,null),null);
 assert.equal(discoveryFallbackQuestion(discoverySourceAuthority("继续核对各地的湿度。",[],planned)),conditionalWeb);
 assert.equal(discoveryFallbackQuestion(discoverySourceAuthority(query)),undefined);
 let previous=discoverySourceAuthority(namedOnTopicChange);
 for(let index=0;index<9;index++){
  previous=discoverySourceAuthority("继续补查各资料的版次。",[],previous);
  assert.deepEqual(previous?.policy,{mode:"restricted",sources:["haina"]});
 }
 assert.deepEqual(discoverySourceAuthority("继续核对。",history,discoverySourceAuthority("不限来源，先找原记录。"))?.policy,null);
});
test("literal location and calendar recognizers preserve geographic and temporal precision",()=>{
 const annual="研究川西2022年的地表形变。";
 assert.equal(restoredIntent(annual).time,"2022年");
 assert.equal(explicitResearchDate(annual),undefined);
 assert.deepEqual(explicitResearchDate("研究川西2022年9月的形变。"),{time:"2022年9月",months:[9]});
 assert.deepEqual(explicitResearchDate("研究西北太平洋2020—2023年各年6—8月的温度。"),
  {time:"2020—2023年各年6—8月",months:[6,7,8]});
 assert.equal(explicitResearchDate("研究某数据2022年9月发布的版本。"),undefined);
 assert.deepEqual(explicitResearchDate("研究川西2022年9月至2023年8月的形变。"),
  {time:"2022年9月至2023年8月",months:[]});
 assert.equal(literalRelativeResearchTime("研究降水变化，参考2022年9月发布的报告。","2022年9月"),undefined);
 assert.equal(literalRelativeResearchTime("研究过去三年的降水。","过去三年"),"过去三年");
 assert.equal(researchAreaInQuestion("研究墨西哥城城区2022年降水。","墨西哥"),"墨西哥城");
 assert.equal(researchAreaInQuestion("Study rainfall in Mexico City during 2022.","Mexico"),"Mexico City");
 assert.equal(researchAreaInQuestion("研究西北太平洋2022年的盐度。","北太平洋"),"西北太平洋");
});
test("executor discovery preserves original channel scope through PostgreSQL and A2A recovery",{skip:!fixture,timeout:35000},async t=>{
 assert.ok(fixture);
 assertPgTestDsn(fixture);
 const previous=Object.fromEntries(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_DISCOVERY_ROUTES","ONEEARTH_DISCOVERY_RECOVERY_TOKEN","ONEEARTH_DISCOVERY_URL",
  "ONEEARTH_DEEPSEEK_SEARCH","ONEEARTH_DEEPSEEK_FETCH","DEEPSEEK_API_KEY"].map(key=>[key,process.env[key]]));
 const recoveryToken="fixed-discovery-policy-recovery-fixture";
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN=recoveryToken;
 process.env.ONEEARTH_DEEPSEEK_SEARCH="true";
 process.env.ONEEARTH_DEEPSEEK_FETCH="true";
 process.env.DEEPSEEK_API_KEY="offline-discovery-policy-fixture";
 t.after(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture});
 const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 let stop:Awaited<ReturnType<typeof workTasks>>|undefined;
 t.after(async()=>{await stop?.();await Promise.all([api.close(),worker.close(),db.end(),research.close()]);});
 const outbound:{id:string;query:string;fingerprint:string;channels:string[];grant:boolean;searchScope?:string;authority?:DiscoverySourceAuthority}[]=[];
 const recovered:string[]=[];
 const grants:WebGrantInput[]=[];
 const revoked:string[]=[];
 let failGrant=false;
 const areaQuestion="研究西北太平洋2020—2023年的海表温度。";
 const areaFollowup="继续核对资料的时间覆盖和版次。";
 const areaDates="研究川西2022年9月至2023年8月的形变。";
 const areaPublication="研究川西降水变化，参考2022年9月发布的报告。";
 const newTopic="换个话题，介绍一下蒸发的物理过程。";
 const cancelManaged="查找公开气象站的湿度版本，用于验证停止时的部分结果。";
 let lateDiscovery:{taskId:string;messageId:string;result:DataSearchResult}|undefined;
 const grantToken="a".repeat(43);
 const webTools:RuntimeWebToolAuthority={
  async reserve(input){if(failGrant)throw Error("fixture grant authority unavailable");grants.push(input);return grantToken;},
  async bind(token){assert.equal(token,grantToken);},
  async revoke(token){assert.equal(token,grantToken);revoked.push(token);},
 };
 const tasks=new Map<string,{task:{id:string;contextId:string;status:{state:string};artifacts:unknown[]};fingerprint:string}>();
 const app=express();app.use(express.json({type:"application/a2a+json"}));
 app.post("/message:send",async(req,res)=>{
  const {messageId:id,parts}=req.body.message;
  const {kind,input}=parts[0].data;
  assert.equal(kind,"oneearth.discovery.request.v1");
  assert.equal(tasks.has(id),false);
  const grant=input.runtimeWebToolGrant!==undefined;
  if(grant)assert.equal(input.runtimeWebToolGrant,grantToken);
  else assert.deepEqual(input.deepseekTools,{search:false,fetch:false});
  const {query}=input,channels:string[]=[];
  const fingerprint=discoveryRequestFingerprint(kind,input);
  const authority=input.sourceAuthority===undefined?undefined:readDiscoverySourceAuthority(input.sourceAuthority);
  if(input.sourceAuthority!==undefined)assert.ok(authority);
  outbound.push({id,query,fingerprint,channels,grant,authority,searchScope:input.searchScope});
  const asksArea=authority?.question===areaQuestion;
  const priorIntent=input.previousResearchIntent;
  const requestedDate=authority?.question===areaDates?"2023年8月":authority?.question===areaPublication?"2022年9月":undefined;
  const researchIntent=asksArea?{purpose:"比较海表温度",task:"查找相关记录",region:"西北太平洋",time:"2020—2023年9月",months:[9]}:
    requestedDate?{purpose:"核对资料",task:"查询",region:"川西",time:requestedDate,months:[9]}:
    authority?.question===areaFollowup?priorIntent:undefined;
  const broadPlan={questionMode:"preserve",dataQuestion:query,dataNeed:null,researchIntent,hainaQueries:["湿度数据"],
   paper:{name:"",facets:[{need:"湿度数据",queries:["humidity observations"]}],region:[],scenario:[]},
   web:[{web:"humidity observations",dataset:"humidity data"}]};
  const result=await requiredDataSearch(query,new AbortController().signal,{
   lockedSourcePolicy:authority?.policy,searchScope:input.searchScope,catalogueFallbackAfterWeb:input.catalogueFallbackAfterWeb,
   plan:async()=>JSON.stringify({...broadPlan,...(query===restricted||authority?{sourcePolicy:{mode:"restricted",sources:["web"]}}:{})}),
   report:()=>{},stage:()=>{},
   haina:async()=>{
    channels.push("haina");
    const assets=query===hainaHit||authority&&!(grant&&query===conditionalWeb)?[{id:"haina:1",datasetId:"haina:1",caseId:"fixture",needIndex:0,kind:"dataset" as const,
     title:"Fixture Haina candidate",source:"海纳专区",type:"目录",categories:[],status:"公开",fit:"候选",why:"",origins:[],description:"",tabs:[]}]:[];
    return {assets,total:assets.length,synced:"",endpoint:"fixture",warning:""};
   },
   paper:async()=>{channels.push("paper");return {records:[],incomplete:[],tools:[]};},
   web:async()=>{
    channels.push("web");assert.ok(grant,"discovery uses an explicit runtime tool grant for web searches");
    return [{engine:"Bing",query:"humidity observations",status:"done",
     hits:query===webFirst?[]:[{url:"https://example.org/humidity",title:"Public humidity panel",snippet:"Printed public metadata."}]},
     ...(authority&&input.deepseekTools.fetch&&query!==webFirst?[{engine:"DeepSeek Fetch" as const,query:"https://example.org/humidity",status:"done" as const,hits:[{
      url:"https://example.org/humidity",title:"Public humidity panel",snippet:"Printed public metadata.",stage:"page-excerpt" as const,pageExcerpt:"This release reports hourly humidity."}]}]:[])];
   },
  });
  const taskId=randomUUID();
  const pending=authority?.question===cancelManaged;
  const task={id:taskId,contextId:taskId,status:{state:pending?"TASK_STATE_WORKING":"TASK_STATE_COMPLETED"},
   artifacts:[
    ...(researchIntent?[{artifactId:taskId+":planned",parts:[{data:{kind:"oneearth.discovery.event.v1",
      event:{seq:0,planned:result.plan}}}]}]:[]),
    {artifactId:taskId+":1",parts:[{data:{kind:"oneearth.discovery.event.v1",
      event:pending?{seq:1,searches:result.searches}:{seq:1,result}}}]}]};
  if(pending)lateDiscovery={taskId,messageId:id,result};
  tasks.set(id,{task,fingerprint});
  if(query===restricted||authority?.question===lostManaged){req.socket.destroy();return;}
  return res.type("application/a2a+json").json({task});
 });
 app.get(discoveryDelegationLookupPath+"/:messageId",(req,res)=>{
  const id=String(req.params.messageId),row=tasks.get(id);
  assert.ok(row);assert.equal(req.get("Authorization"),"Bearer "+recoveryToken);
  assert.equal(req.get("X-OneEarth-Request-Fingerprint"),row.fingerprint);
  recovered.push(id);
  return res.json({taskId:row.task.id,idempotentReplay:true});
 });
 app.get("/tasks/:id",(req,res)=>{
  const row=[...tasks.values()].find(value=>value.task.id===req.params.id);assert.ok(row);
  return res.type("application/a2a+json").json(row.task);
 });
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 t.after(()=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();}));
 const {port}=server.address() as {port:number};
 process.env.ONEEARTH_DISCOVERY_URL="http://127.0.0.1:"+port;
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[{providerId:"fixture",ledgerId:"fixture-policy",revision:"policy-test",
  origin:process.env.ONEEARTH_DISCOVERY_URL,serviceVersion:"1.0.0",protocolBinding:"HTTP+JSON",protocolVersion:"1.0",
  skills:{"oneearth.discovery":"v1","oneearth.source.read":"v1"},permissions:["submit","read","continue","lookup","cancel","subscribe"],
  streaming:true,recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN",expiresAt:Date.now()+60000}]});
 const adapter:RuntimeActionAdapter={
  capabilities:{identity:{id:"source-policy-fixture",revision:"test.v1"},executor:"codex",transport:"flash-structured",
   actions:["find_materials","research_web"],inputs:["query","authorized-history"],tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",
   stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
  accepts:()=>true,available:()=>({available:true}),
  async decide(input){
   const original=input.context.body?.query;
   if(original===webFirst&&input.phase===0)return {decision:{kind:"operations",operations:[{
    action:{capability:"research_web",proposal:{mode:"search",query:"humidity observations"}},completion:"await-result",cancelScope:"run",
   }]}};
   if(input.binding.adapter.revision===discoverySourceAuthorityRevision){
    if(original===inheritedQuery)assert.equal(input.context.webTargets,undefined);
    if(input.phase===0||original===webFirst&&input.phase===1)return {decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:proposedOnlyWeb},
     completion:"await-result",cancelScope:"run"}]}};
    if(input.phase===(original===webFirst?2:1))return {decision:{kind:"record_research_audit",brief:{
     target:"按已核范围整理资料。",method:{kind:"limited_delivery",state:"limited",scope:"原目录索引",
      plan:{work:"先核对原目录身份。",deliverable:"来源表。",readyWhen:"确认记录版次。"}},
     evidence:{claims:"仅核目录入口。",limits:"实际记录仍须另取。"},action:"核对目录。"}}};
    return {decision:{kind:"answer",message:"按已核目录整理入口。",researchReview:{method:"supported",evidence:"limited",
     context:"supported",action:"supported",check:"核对目录入口。"}}};
   }
   if(original===prematureWeb&&input.phase===0||(original===conditionalWeb||original===hainaHit)&&input.phase===1){
    assert.equal(input.context.webTargets?.search,original===conditionalWeb);
    return {decision:{kind:"operations",operations:[{action:{capability:"research_web",proposal:{mode:"search",query:"公开湿度核验资料"}},
     completion:"await-result",cancelScope:"run"}]}};
   }
   if(input.phase>0)return {decision:{kind:"answer",message:"固定目录查询已完成。"}};
   return {decision:{kind:"operations",operations:[{action:{capability:"find_materials",
    query:original==="只查海纳，核对原目录。"?allowedRefinement:proposal},completion:"await-result",cancelScope:"run"}]}};
  },
 };
 const registry=createRuntimeActionRegistry([adapter]);
 const loop=(store:typeof api,registryOverride=registry)=>runtimeActionLoop(store,[workspaceWebResearchDomain()],async()=>({catalogueTargets:{}}),
  (context,operations,phase)=>deriveRuntimeActionPhaseContext(store.operations,context,operations,phase),undefined,registryOverride);
 const apiLoop=await loop(api),workerLoop=await loop(worker);
 await api.chat.acquire();
 const runner=runtimeWorkerRunner({tasks:worker,webTools,coverage:()=>assert.fail("unscoped discovery cannot read coverage")} as unknown as RuntimeServices,
  undefined,{operations:worker.operations,runtimeActions:workerLoop});
 const startWorker=()=>workTasks(worker,runner.run,{maintenance:runner.maintenance});
 stop=await startWorker();
 async function submit(query:string,legacy?:"queued"|"submitted",apiRuntime=apiLoop,parent?:{id:string;key:string;body:RuntimeTurnInput},executor?:"codex"|"claude"){
  if(legacy)await stop?.();
  const id=randomUUID(),key=randomBytes(32).toString("hex"),body:RuntimeTurnInput={query,
   conversationId:parent?.body.conversationId??randomUUID(),...(parent?{previousTaskId:parent.id}:{}),turnId:randomUUID(),history:[],
   config:executor?{executor,provider:"native",model:"fixture-model"}:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
   ...(executor?{deepseekTools:{search:true,fetch:true}}:{}),context:scopedQuestionContext([],null)};
  const prepared=await apiRuntime.prepare(id,body,key,research,parent?{discoveryRunReference:{runId:parent.id,accessKey:parent.key}}:undefined);
  assert.ok("kind" in prepared&&prepared.kind==="foreground");
  await api.chat.admit(id,body,10,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
  const output=await modelExecutionContext.run({role:"foreground",taskId:id,tasks:api},()=>prepared.run(id,new AbortController().signal,()=>{}));
  if(output.kind==="reply")await api.chat.finish(id,output.payload.error?"failed":"complete",output.payload);
  if(legacy){
   const [op]=await api.operations.listForRun(id);assert.ok(op?.currentStepId);
   // Reproduce persisted pre-fix rows while keeping the original Chat, admission
   // authority and operation ID. No discovery upstream request has been made.
   await api.operations.transaction(async tx=>{
    await tx.query("UPDATE runtime_operations SET body=body #- '{input,delegationQuery}' #- '{input,searchScope}' #- '{input,researchQuestion}' WHERE operation_id=$1",[op.operationId]);
    await tx.query("UPDATE runtime_action_admissions SET preparation=preparation #- '{input,delegationQuery}' #- '{input,searchScope}' #- '{input,researchQuestion}' WHERE operation_id=$1",[op.operationId]);
    if(legacy==="submitted"){
     const scoped=scopedQuestionContext([],null),messageId=randomUUID();
     const oldInput={query:proposal,history:[],references:[],currentDatasets:[],deepseekTools:{search:false,fetch:false},
      scope:{filters:scoped.filters,selection:scoped.selection,caseId:scoped.caseId,citation:scoped.citation,attachedScope:scoped.attachedScope}};
     const inputHash=createHash("sha256").update(JSON.stringify(oldInput)).digest("hex");
     await tx.query("UPDATE runtime_operation_steps SET request_id=$2 WHERE step_id=$1",[op.currentStepId,messageId]);
     await tx.query("UPDATE runtime_steps SET checkpoint=$2 WHERE id=$1",[op.operationId,{kind:workspaceDiscoveryStepKind,phase:"discover",
      stepId:op.currentStepId,deadline:Date.now()+15000,delegation:{operation:"discover",messageId,inputHash,submissionAttempts:1,events:[]}}]);
    }
   });
   stop=await startWorker();
  }
  for(let attempt=0;attempt<120;attempt++){
   if(query===cancelManaged){
    const [op]=await api.operations.listForRun(id);
    if(op?.checkpoint?.validatedWebResearch){
     assert.ok(["queued","running"].includes(op.status));
     await api.finish(id,"cancelled",{message:"用户停止。"});
    }
   }
   if(await api.terminal(id))return {id,key,body,output,operations:await api.operations.listForRun(id)};
   await pause(40);
  }
  return assert.fail("Original run did not settle");
 }
 const first=await submit(restricted);
 const op=first.operations[0];assert.ok(op);assert.equal(op.input.query,proposal);assert.equal(op.input.delegationQuery,restricted);
 assert.equal((op.result?.result as {query:string})?.query,proposal,"published receipt still carries the original proposal identity");
 assert.deepEqual(outbound.map(row=>[row.query,row.channels]),[[restricted,["haina"]]]);
 assert.deepEqual(recovered,[outbound[0].id]);
 const step=await api.operations.readStep(op.operationId,String(op.input.runtimeActionStepId));
 assert.equal(step?.requestId,outbound[0].id);assert.equal(step?.state,"received");
 const next=await submit(conditional);
 assert.equal(next.operations[0].input.delegationQuery,conditional);
 assert.deepEqual(explicitDiscoverySourcePolicy(outbound[1].query),{mode:"restricted",sources:["haina","paper"],fallback:"no_match"});
 assert.deepEqual(outbound[1].channels,["haina","paper"]);
 const matching=await submit("只查海纳，核对原目录。");
 assert.equal(matching.operations[0].input.delegationQuery,undefined);
 assert.equal(outbound[2].query,allowedRefinement);assert.deepEqual(outbound[2].channels,["haina"]);
 const open=await submit("请查湿度核验数据。");
 const openCatalogue=open.operations.find(op=>op.kind==="discover-materials")!;
 const openWeb=open.operations.find(op=>op.kind==="research-web")!;
 assert.equal(openCatalogue.input.delegationQuery,undefined);
 assert.deepEqual(outbound.slice(3,5).map(row=>[row.query,row.channels,row.grant,row.searchScope]),[
  [proposal,["paper","haina"],false,"catalogue-handoff"],["humidity observations",["web"],true,"web"],
 ]);
 assert.deepEqual(readWorkspaceDiscoveryResult(openCatalogue.result?.result)?.channels?.find(row=>row.source==="网络检索")?.diagnostic,
  {stage:"delegation",reason:"separate-web-action"});
 assert.equal(openWeb.status,"complete");
 const auto=(await db.query("SELECT phase,metadata->>'webHandoffOperation' AS operation FROM runtime_action_calls WHERE metadata->>'webHandoffOperation'=$1",
  [openCatalogue.operationId])).rows;
 assert.deepEqual(auto,[{phase:1,operation:openCatalogue.operationId}]);
 assert.equal(grants.length,1);
 const forbidden=await submit("只依据所引材料，不再查找。");
 assert.equal(forbidden.output.kind,"reply");assert.deepEqual(forbidden.operations,[]);
 assert.equal(outbound.length,5);
 const legacyQuery="只查海纳，请找旧工作项的湿度资料。";
 const queued=await submit(legacyQuery,"queued");
 assert.equal(queued.operations[0].status,"complete");
 assert.equal(outbound[5].query,legacyQuery);assert.deepEqual(outbound[5].channels,["haina"]);
 const incompatible=await submit(legacyQuery,"submitted");
 assert.equal(incompatible.operations[0].status,"failed");
 assert.match(String((incompatible.operations[0].result?.result as {limitation?:string})?.limitation),/无法核对原委托的发现渠道/u);
 assert.equal(outbound.length,6);
 assert.equal(recovered.length,1);
 const blockedWeb=await submit(prematureWeb);
 assert.deepEqual(blockedWeb.operations,[]);
 assert.equal(grants.length,1);assert.equal(outbound.length,6);
 const priorHasHit=await submit(hainaHit);
 assert.equal(priorHasHit.operations.length,1);assert.equal(priorHasHit.operations[0].kind,"discover-materials");
 assert.deepEqual(outbound[6].channels,["haina"]);
 assert.equal(grants.length,1);
 const confirmed=await submit(conditionalWeb);
 // The inventory is ordered by UUID. The following outbound log records the actual call order.
 const completed=[...confirmed.operations].sort((left,right)=>left.kind.localeCompare(right.kind));
 assert.deepEqual(completed.map(op=>[op.kind,op.status]),[["discover-materials","complete"],["research-web","complete"]]);
 assert.deepEqual(outbound.slice(7).map(row=>[row.query,row.channels,row.grant]),[
  [conditionalWeb,["haina"],false],[conditionalWeb,["web"],true],
 ]);
 assert.equal(grants.length,2);
 const authorityRegistry=createRuntimeActionRegistry([{...adapter,capabilities:{...adapter.capabilities,
  identity:{...adapter.capabilities.identity,revision:discoverySourceAuthorityRevision}}}]);
 await stop();
 const newAPI=await loop(api,authorityRegistry),newWorker=await loop(worker,authorityRegistry);
 const authorityRunner=runtimeWorkerRunner({tasks:worker,webTools,researchRegionService:researchRegions("/nonexistent-fixture-boundaries"),coverage:()=>assert.fail("no coverage authority")} as unknown as RuntimeServices,
  undefined,{operations:worker.operations,runtimeActions:newWorker});
 stop=await workTasks(worker,authorityRunner.run,{maintenance:authorityRunner.maintenance});
 const openNew=await submit(originalOpen,undefined,newAPI);
 assert.equal(openNew.operations[0]?.status,"complete");
 const afterOpen=outbound.at(-1)!;
 assert.equal(afterOpen.query,proposedOnlyWeb);
 assert.deepEqual(afterOpen.authority,{version:1,question:originalOpen,policy:null});
 assert.deepEqual(new Set(afterOpen.channels),new Set(["haina","paper"]));
 assert.ok((openNew.operations[0]?.result?.result as {items?:{id:string}[]}).items?.some(item=>item.id==="haina:1"));
 const restrictedNew=await submit(originalHaina,undefined,newAPI);
 assert.equal(restrictedNew.operations[0]?.status,"complete");
 const afterRestricted=outbound.at(-1)!;
 assert.deepEqual(afterRestricted.authority,{version:1,question:originalHaina,policy:{mode:"restricted",sources:["haina"]}});
 assert.deepEqual(afterRestricted.channels,["haina"]);
 const inheritedNew=await submit(inheritedQuery,undefined,newAPI,restrictedNew);
 assert.equal(inheritedNew.operations[0]?.status,"complete");
 const inheritedWire=outbound.at(-1)!;
 assert.deepEqual(inheritedWire.authority,{version:1,question:inheritedQuery,inheritedQuestion:originalHaina,policy:{mode:"restricted",sources:["haina"]}});
 assert.deepEqual(inheritedWire.channels,["haina"]);
 const fallbackParent=await submit(conditionalWeb,undefined,newAPI);
 const scopedChild=await submit("继续查各地的湿度记录。",undefined,newAPI,fallbackParent);
 assert.equal(scopedChild.operations[0]?.status,"complete");
 assert.equal(scopedChild.operations[0]?.input.delegationQuery,conditionalWeb);
 const actualScoped=outbound.at(-1)!;
 assert.equal(actualScoped.query,conditionalWeb);
 assert.equal(actualScoped.authority?.inheritedQuestion,conditionalWeb);
 assert.deepEqual(actualScoped.channels,["haina"]);
 const reverse=await submit(webFirst,undefined,newAPI);
 const reverseCatalogue=reverse.operations.find(op=>op.kind==="discover-materials")!;
 const reverseWeb=reverse.operations.find(op=>op.kind==="research-web")!;
 assert.deepEqual(outbound.slice(-2).map(row=>[row.query,row.channels,row.grant]),[
  [webFirst,["web"],true],[webFirst,["haina"],false],
 ]);
 assert.equal(reverseCatalogue.input.catalogueFallbackAfterWeb,reverseWeb.operationId);
 assert.equal(readWorkspaceDiscoveryResult(reverseCatalogue.result?.result)?.channels?.find(row=>row.source==="网络检索")?.diagnostic?.reason,"prior-web-zero");
 const flashArea=await submit(areaQuestion,undefined,newAPI);
 const flashResult=(await api.terminal(flashArea.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(flashResult.researchIntent?.region,"西北太平洋");
 assert.match(flashResult.researchIntent?.time??"",/2020.*2023/u);
 assert.equal(flashResult.researchRegion?.status,"located");
 await stop();
 const nativeAdapters=(["codex","claude"] as const).map((executor):RuntimeActionAdapter=>({
  ...adapter,accepts:choice=>choice.executor===executor,
  capabilities:{...adapter.capabilities,executor,identity:{id:executor+"-managed-fixture",revision:"native.v1"},
   transport:executor==="codex"?"codex-app-server":"claude-stream-json",tools:"native-mcp",actions:["find_materials"]},
  async decide(input){
   assert.equal(input.binding.capabilities.includes("research_web"),false);
   if(input.phase===0)return {decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:proposedOnlyWeb},completion:"await-result",cancelScope:"run"}]}};
   const receipt=input.receipts[0];
   assert.equal(receipt?.capability,"find_materials");
   const web=input.context.citationReferences?.find(ref=>ref.reference.kind==="web"&&ref.reference.sourceChannel==="web");
   if(web)assert.ok(receipt?.capability==="find_materials"&&receipt.result?.webResearch?.searches.some(search=>search.hits.length));
   return {decision:{kind:"answer",message:web?"核对公开资料。〔"+web.number+"〕":"按原渠道整理资料。"}};
  },
 }));
 const nativeRegistry=createRuntimeActionRegistry(nativeAdapters);
 const nativeAPI=await loop(api,nativeRegistry),nativeWorker=await loop(worker,nativeRegistry);
 const nativeRunner=runtimeWorkerRunner({tasks:worker,webTools,researchRegionService:researchRegions("/nonexistent-fixture-boundaries"),coverage:()=>assert.fail("no coverage authority")} as unknown as RuntimeServices,
  undefined,{operations:worker.operations,runtimeActions:nativeWorker});
 stop=await workTasks(worker,nativeRunner.run,{maintenance:nativeRunner.maintenance});
 const beforeNative=grants.length;
 for(const executor of ["codex","claude"] as const){
  const native=await submit(originalOpen,undefined,nativeAPI,undefined,executor);
  assert.deepEqual(native.operations.map(operation=>[operation.kind,operation.status,operation.input.searchScope]),
   [["discover-materials","complete","discovery-managed"]]);
  const request=outbound.at(-1)!;
  assert.deepEqual(new Set(request.channels),new Set(["paper","haina","web"]));
  assert.equal(request.grant,true);
  assert.equal(request.searchScope,"discovery-managed");
  assert.equal(grants.at(-1)?.nativeModel,undefined,"web tools do not require the native answering executor");
  assert.equal(grants.at(-1)?.deepseekSearch,true);
  assert.equal(grants.at(-1)?.deepseekFetch,true);
  assert.equal(grants.at(-1)?.researchTaskId,native.operations[0].operationId);
  assert.equal(grants.at(-1)?.messageId,request.id);
  const archived=(await api.terminal(native.id))?.result as import("../src/domain/types").DiscoveryResponse;
  const web=archived.answerReferenceFacts?.find(ref=>ref.workspaceWebReceipt);
  assert.ok(web);
  assert.equal(web?.workspaceWebReceipt?.operationId,native.operations[0].operationId);
  assert.equal(web?.savedSource?.pageExcerpt,"This release reports hourly humidity.");
  assert.ok(archived.runtimeActionReceipts?.some(receipt=>receipt.capability==="find_materials"&&receipt.result?.webResearch?.complete));
  const [reopened]=await api.operations.transaction(tx=>bindAnswerReferences(tx,native.body.conversationId,
   [{kind:"reference",messageId:native.id,number:web.number,reference:web.reference}],[{runId:native.id,accessKey:native.key}]));
  assert.equal(reopened.fact.savedSource?.pageExcerpt,web.savedSource?.pageExcerpt);
 }
 assert.equal(grants.length,beforeNative+2);
 assert.equal(revoked.length,grants.length,"grants close after the original operation is saved");
 const nativeHaina=await submit(originalHaina,undefined,nativeAPI,undefined,"codex");
 assert.deepEqual(outbound.at(-1)?.channels,["haina"]);
 assert.equal(outbound.at(-1)?.grant,false);
 await submit(inheritedQuery,undefined,nativeAPI,nativeHaina,"codex");
 assert.deepEqual(outbound.at(-1)?.channels,["haina"]);
 assert.equal(outbound.at(-1)?.grant,false);
 await submit(conditionalWeb,undefined,nativeAPI,undefined,"codex");
 assert.deepEqual(outbound.at(-1)?.channels,["haina","web"]);
 await submit(webFirst,undefined,nativeAPI,undefined,"claude");
 assert.deepEqual(outbound.at(-1)?.channels,["web","haina"]);
 const priorPosts=outbound.length;
 await submit(lostManaged,undefined,nativeAPI,undefined,"codex");
 assert.equal(outbound.length,priorPosts+1);
 assert.equal(recovered.at(-1),outbound.at(-1)?.id);
 assert.equal(revoked.length,grants.length);
 const cancelled=await submit(cancelManaged,undefined,nativeAPI,undefined,"codex");
 assert.ok(lateDiscovery);
 const [cancelledOp]=cancelled.operations;
 assert.equal(cancelledOp.status,"cancelled");
 assert.deepEqual(readWorkspaceDiscoveryResult(cancelledOp.result?.result)?.items,[]);
 const cancelledReceipt=nativeAPI.admission.receipt(cancelledOp);
 assert.ok(cancelledReceipt?.capability==="find_materials"&&cancelledReceipt.result?.webResearch);
 assert.equal(cancelledReceipt.result.webResearch.complete,false);
 assert.ok(cancelledReceipt.result.webResearch.searches.some(run=>run.hits.some(hit=>hit.pageExcerpt)));
 const remote=tasks.get(lateDiscovery.messageId)!.task;
 remote.status.state="TASK_STATE_COMPLETED";
 remote.artifacts.push({artifactId:lateDiscovery.taskId+":2",parts:[{data:{kind:"oneearth.discovery.event.v1",
  event:{seq:2,result:lateDiscovery.result}}}]});
 await pause(1200);
 assert.deepEqual((await api.operations.read(cancelledOp.operationId))?.result,cancelledOp.result);
 const firstArea=await submit(areaQuestion,undefined,nativeAPI,undefined,"codex");
 const terminalArea=(await api.terminal(firstArea.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(terminalArea.researchIntent?.region,"西北太平洋");
 assert.match(terminalArea.researchIntent?.time??"",/^2020.*2023(?:年)?$/u);
 assert.deepEqual(terminalArea.researchIntent?.months,[]);
 assert.equal(terminalArea.researchRegion?.status,"located");
 assert.equal(terminalArea.researchRegion?.precision,"approximate");
 assert.equal(terminalArea.researchRegion?.label,"西北太平洋");
 const {rows:frames}=await db.query<{type:string;focus:unknown}>(`SELECT event->>'type' AS type,
   CASE WHEN event->>'name'=$2 AND event->>'type'='CUSTOM' THEN event->'value' END AS focus
   FROM runtime_agui_events WHERE run_id=$1 ORDER BY seq`,[firstArea.id,researchFocusEventName]);
 const focusFrame=frames.findIndex(row=>row.focus),finishFrame=frames.findIndex(row=>row.type==="RUN_FINISHED");
 assert.ok(focusFrame>0&&finishFrame>focusFrame,"the location is bound to the original run before answer completion");
 assert.deepEqual(frames[focusFrame].focus,{researchIntent:terminalArea.researchIntent,researchRegion:terminalArea.researchRegion});
 const nextArea=await submit(areaFollowup,undefined,nativeAPI,firstArea,"codex");
 const terminalFollowup=(await api.terminal(nextArea.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(terminalFollowup.researchIntent?.region,terminalArea.researchIntent?.region);
 assert.equal(terminalFollowup.researchIntent?.time,terminalArea.researchIntent?.time);
 const requestedDates=await submit(areaDates,undefined,nativeAPI,undefined,"codex");
 const dates=(await api.terminal(requestedDates.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(dates.researchIntent?.time,"2022年9月至2023年8月");
 assert.deepEqual(dates.researchIntent?.months,[]);
 const referencedPublication=await submit(areaPublication,undefined,nativeAPI,undefined,"codex");
 const publication=(await api.terminal(referencedPublication.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(publication.researchIntent?.time,null);
 assert.deepEqual(publication.researchIntent?.months,[]);
 const freshTopic=await submit(newTopic,undefined,nativeAPI,nextArea,"codex");
 const reset=(await api.terminal(freshTopic.id))?.result as import("../src/domain/types").DiscoveryResponse;
 assert.equal(reset.researchIntent?.region,null);
 assert.equal(reset.researchIntent?.time,null);
 assert.equal(reset.researchRegion,null);
 failGrant=true;
 const unavailable=await submit(originalOpen,undefined,nativeAPI,undefined,"codex");
 assert.equal(unavailable.operations[0].status,"complete");
 assert.equal(outbound.at(-1)?.grant,false);
 assert.deepEqual(new Set(outbound.at(-1)?.channels),new Set(["paper","haina"]));
 assert.equal(readWorkspaceDiscoveryResult(unavailable.operations[0].result?.result)?.channels?.find(row=>row.source==="网络检索")?.diagnostic?.reason,"grant-unavailable");
 console.log(JSON.stringify({posts:outbound.length,restricted:outbound[0].channels,conditional:outbound[1].channels,
  sameScopeRefinement:outbound[2].channels,open:outbound[3].channels,recoveredOnce:recovered.length,forbiddenOperations:forbidden.operations.length,
  oldQueued:queued.operations[0].status,oldIncompatible:incompatible.operations[0].status,prematureWebOperations:blockedWeb.operations.length,
  webAfterCandidate:outbound[6].channels,confirmedWebGrants:grants.length}));
});
