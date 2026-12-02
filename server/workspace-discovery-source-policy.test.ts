import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {setTimeout as pause} from "node:timers/promises";
import test from "node:test";
import express from "express";
import {Pool} from "pg";
import {explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {requiredDataSearch} from "./data-search";
import {discoveryDelegationLookupPath,discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import {modelExecutionContext} from "./model-execution-context";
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
const prematureWeb="先查海纳，找不到再查网络，请找风速核验资料。";
const hainaHit="先查海纳，找不到再查网络，请找已有海纳候选的公开资料。";
const preferred="优先查海纳，看看有哪些湿度核验数据。";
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

test("executor discovery preserves original channel scope through PostgreSQL and A2A recovery",{skip:!fixture,timeout:22000},async t=>{
 assert.ok(fixture);
 const database=new URL(fixture);
 assert.equal(database.hostname,"127.0.0.1");assert.match(database.pathname,/(?:^|_)test(?:_|$)/u);
 const previous=Object.fromEntries(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_DISCOVERY_RECOVERY_TOKEN","ONEEARTH_DISCOVERY_URL"].map(key=>[key,process.env[key]]));
 const recoveryToken="fixed-discovery-policy-recovery-fixture";
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN=recoveryToken;
 t.after(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture});
 const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 let stop:Awaited<ReturnType<typeof workTasks>>|undefined;
 t.after(async()=>{await stop?.();await Promise.all([api.close(),worker.close(),db.end(),research.close()]);});
 const outbound:{id:string;query:string;fingerprint:string;channels:string[];grant:boolean}[]=[];
 const recovered:string[]=[];
 const grants:WebGrantInput[]=[];
 const grantToken="a".repeat(43);
 const webTools:RuntimeWebToolAuthority={
  async reserve(input){grants.push(input);return grantToken;},
  async bind(token){assert.equal(token,grantToken);},
  async revoke(token){assert.equal(token,grantToken);},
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
  outbound.push({id,query,fingerprint,channels,grant});
  const broadPlan={questionMode:"preserve",dataQuestion:query,dataNeed:null,hainaQueries:["湿度数据"],
   paper:{name:"",facets:[{need:"湿度数据",queries:["humidity observations"]}],region:[],scenario:[]},
   web:[{web:"humidity observations",dataset:"humidity data"}]};
  const result=await requiredDataSearch(query,new AbortController().signal,{
   plan:async()=>JSON.stringify({...broadPlan,...(query===restricted?{sourcePolicy:{mode:"restricted",sources:["web"]}}:{})}),
   report:()=>{},stage:()=>{},
   haina:async()=>{
    channels.push("haina");
    const assets=query===hainaHit?[{id:"haina:1",datasetId:"haina:1",caseId:"fixture",needIndex:0,kind:"dataset" as const,
     title:"Fixture Haina candidate",source:"海纳专区",type:"目录",categories:[],status:"公开",fit:"候选",why:"",origins:[],description:"",tabs:[]}]:[];
    return {assets,total:assets.length,synced:"",endpoint:"fixture",warning:""};
   },
   paper:async()=>{channels.push("paper");return {records:[],incomplete:[],tools:[]};},
   web:async()=>{channels.push("web");return [];},
  });
  const taskId=randomUUID();
  const task={id:taskId,contextId:taskId,status:{state:"TASK_STATE_COMPLETED"},
   artifacts:[{artifactId:taskId+":1",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result}}}]}]};
  tasks.set(id,{task,fingerprint});
  if(query===restricted){req.socket.destroy();return;}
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
 const adapter:RuntimeActionAdapter={
  capabilities:{identity:{id:"source-policy-fixture",revision:"test.v1"},executor:"codex",transport:"flash-structured",
   actions:["find_materials","research_web"],inputs:["query"],tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",
   stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
  accepts:()=>true,available:()=>({available:true}),
  async decide(input){
   const original=input.context.body?.query;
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
 const loop=(store:typeof api)=>runtimeActionLoop(store,[workspaceWebResearchDomain()],async()=>({catalogueTargets:{}}),
  (context,operations,phase)=>deriveRuntimeActionPhaseContext(store.operations,context,operations,phase),undefined,registry);
 const apiLoop=await loop(api),workerLoop=await loop(worker);
 await api.chat.acquire();
 const runner=runtimeWorkerRunner({tasks:worker,webTools,coverage:()=>assert.fail("unscoped discovery cannot read coverage")} as unknown as RuntimeServices,
  undefined,{operations:worker.operations,runtimeActions:workerLoop});
 const startWorker=()=>workTasks(worker,runner.run,{maintenance:runner.maintenance});
 stop=await startWorker();
 async function submit(query:string,legacy?:"queued"|"submitted"){
  if(legacy)await stop?.();
  const id=randomUUID(),body:RuntimeTurnInput={query,conversationId:randomUUID(),turnId:randomUUID(),history:[],
   config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:scopedQuestionContext([],null)};
  const prepared=await apiLoop.prepare(id,body,randomBytes(32).toString("hex"),research);
  assert.ok("kind" in prepared&&prepared.kind==="foreground");
  await api.chat.admit(id,body,10,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
  const output=await modelExecutionContext.run({role:"foreground",taskId:id,tasks:api},()=>prepared.run(id,new AbortController().signal,()=>{}));
  if(output.kind==="reply")await api.chat.finish(id,output.payload.error?"failed":"complete",output.payload);
  if(legacy){
   const [op]=await api.operations.listForRun(id);assert.ok(op?.currentStepId);
   // Reproduce persisted pre-fix rows while keeping the original Chat, admission
   // authority and operation ID. No discovery upstream request has been made.
   await api.operations.transaction(async tx=>{
    await tx.query("UPDATE runtime_operations SET body=body #- '{input,delegationQuery}' WHERE operation_id=$1",[op.operationId]);
    await tx.query("UPDATE runtime_action_admissions SET preparation=preparation #- '{input,delegationQuery}' WHERE operation_id=$1",[op.operationId]);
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
   if(await api.terminal(id))return {id,output,operations:await api.operations.listForRun(id)};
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
 assert.equal(open.operations[0].input.delegationQuery,undefined);
 assert.equal(outbound[3].query,proposal);assert.ok(outbound[3].channels.includes("web"));
 const forbidden=await submit("只依据所引材料，不再查找。");
 assert.equal(forbidden.output.kind,"reply");assert.deepEqual(forbidden.operations,[]);
 assert.equal(outbound.length,4);
 const legacyQuery="只查海纳，请找旧工作项的湿度资料。";
 const queued=await submit(legacyQuery,"queued");
 assert.equal(queued.operations[0].status,"complete");
 assert.equal(outbound[4].query,legacyQuery);assert.deepEqual(outbound[4].channels,["haina"]);
 const incompatible=await submit(legacyQuery,"submitted");
 assert.equal(incompatible.operations[0].status,"failed");
 assert.match(String((incompatible.operations[0].result?.result as {limitation?:string})?.limitation),/无法核对原委托的发现渠道/u);
 assert.equal(outbound.length,5);
 assert.equal(recovered.length,1);
 const blockedWeb=await submit(prematureWeb);
 assert.deepEqual(blockedWeb.operations,[]);
 assert.equal(grants.length,0);assert.equal(outbound.length,5);
 const priorHasHit=await submit(hainaHit);
 assert.equal(priorHasHit.operations.length,1);assert.equal(priorHasHit.operations[0].kind,"discover-materials");
 assert.deepEqual(outbound[5].channels,["haina"]);
 assert.equal(grants.length,0);
 const confirmed=await submit(conditionalWeb);
 // The inventory is ordered by UUID. The following outbound log records the actual call order.
 const completed=[...confirmed.operations].sort((left,right)=>left.kind.localeCompare(right.kind));
 assert.deepEqual(completed.map(op=>[op.kind,op.status]),[["discover-materials","complete"],["research-web","complete"]]);
 assert.deepEqual(outbound.slice(6).map(row=>[row.query,row.channels,row.grant]),[
  [conditionalWeb,["haina","web"],false],[conditionalWeb,["haina","web"],true],
 ]);
 assert.equal(grants.length,1);
 console.log(JSON.stringify({posts:outbound.length,restricted:outbound[0].channels,conditional:outbound[1].channels,
  sameScopeRefinement:outbound[2].channels,open:outbound[3].channels,recoveredOnce:recovered.length,forbiddenOperations:forbidden.operations.length,
  oldQueued:queued.operations[0].status,oldIncompatible:incompatible.operations[0].status,prematureWebOperations:blockedWeb.operations.length,
  webAfterCandidate:outbound[5].channels,confirmedWebGrants:grants.length}));
});
