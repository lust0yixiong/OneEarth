import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {Pool} from "pg";
import {scopedQuestionContext} from "../src/domain/question-scope";
import type {DiscoveryResponse} from "../src/domain/types";
import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {readResearchHandoffV10} from "./research-handoff-skill";
import {branchResearchRevision,workPlanResearchRevision} from "./research-summary";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {runtimeActionLoop} from "./runtime-action-loop";
import {buildRuntimeActionPublicInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {researchDeliveryVersion} from "./runtime-research-context";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const replay=process.env.ONEEARTH_WORK_PLAN_REPLAY_FILE;

type OriginalAnswer={runId:string;turnId:string;version:string;decision:ExecutorLoopAnswer;message:string;revision:string};
const scopes={purpose:"确认历史图纸能对应同一批档案。",work:"先取原始图纸目录和修订签名。",gaps:["缺少修订记录。"],
 deliverable:"带档案号的图纸清单。",readyWhen:"图纸与修订签名可以逐一对应。",evidence:[]};
const plan=(firstAction=scopes,capture=true)=>readResearchHandoffV10({kind:"handoff",message:"可开始准备核验。",firstAction},new Map(),capture);

for(const fromArchive of [false,true])test(fromArchive?"offline replay of the original published V10 handoffs and rejected statement":"V11 commits and reads only the authorized parent's delivered work plan",
 {skip:!fixture||fromArchive&&!replay,timeout:20000},async t=>{
 assert.ok(fixture);
 const url=new URL(fixture);
 assert.equal(url.hostname,"127.0.0.1");
 assert.match(url.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime");
 const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{
  await Promise.all([tasks.close(),research.close()]);
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 await tasks.chat.acquire();
 const inputs=new Map<string,RuntimeActionPublicInput>(),decisions=new Map<string,ExecutorLoopAnswer>();
 let calls=0;
 function adapter(revision:string):RuntimeActionAdapter {
  return {capabilities:{identity:{id:"flash-structured",revision},executor:"codex",transport:"flash-structured",
   actions:["read_observation"],inputs:["query","authorized-history"],tools:"structured-decision",continuation:"full-current-receipts",
   recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
   accepts:()=>true,available:()=>({available:true}),async decide(input){
    calls++;
    inputs.set(input.binding.originRunId,buildRuntimeActionPublicInput(input));
    return {decision:decisions.get(input.binding.originRunId)!};
   }};
 }
 const active=await runtimeActionLoop(tasks,[],async()=>({}),undefined,undefined,createRuntimeActionRegistry([adapter(workPlanResearchRevision)]));
 const historical=await runtimeActionLoop(tasks,[],async()=>({}),undefined,undefined,createRuntimeActionRegistry([adapter(branchResearchRevision)]));
 const thread=randomUUID();
 type Ref={id:string;key:string};
 async function ask(query:string,decision:ExecutorLoopAnswer,parent?:Ref,options:{fail?:boolean;protectedResult?:boolean;old?:boolean;original?:OriginalAnswer;final?:string}={}){
  const {fail,protectedResult,old,original,final}=options;
  const id=original?.runId??randomUUID(),key=randomBytes(32).toString("hex");
  const body:RuntimeTurnInput={query,conversationId:thread,turnId:original?.turnId??randomUUID(),previousTaskId:parent?.id,
   config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:scopedQuestionContext([],null),history:[]};
  decisions.set(id,decision);
  const prepared=await (old?historical:active).prepare(id,body,key,research,parent?{discoveryRunReference:{runId:parent.id,accessKey:parent.key}}:{});
  assert.ok("kind" in prepared&&prepared.kind==="foreground");
  await tasks.chat.admit(id,body,20,{threadId:thread,turnId:body.turnId,fingerprint:id,previousTaskId:body.previousTaskId},
   undefined,undefined,prepared.executorAuthority);
  const outcome=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prepared.run(id,new AbortController().signal,()=>{}));
  assert.equal(outcome.kind,"reply");
  assert.ok(!outcome.payload.error);
  const result=outcome.payload.result as DiscoveryResponse;
  const payload={...outcome.payload,result:{...result,...(protectedResult?{observationCheckResult:true}:{}),...(final?{message:final}:{})}};
  assert.equal(await tasks.chat.finish(id,fail?"failed":"complete",fail?{error:"Stopped before delivery."}:payload),true);
  return {id,key,turnId:body.turnId,input:inputs.get(id),message:payload.result.message};
 }
 const plain={kind:"answer" as const,message:"这个问题需要另行核对出处。"};
 if(fromArchive){
  const originals=JSON.parse(await readFile(replay!,"utf8")) as OriginalAnswer[];
  assert.equal(originals.length,3);
  let checkedPlans=0;
  for(const original of originals){
   assert.equal(original.revision,branchResearchRevision);
   const parent=await ask("Replay saved first reply.",original.decision,undefined,{old:true,original,final:original.message});
   const source=researchDeliveryVersion(parent.id,parent.turnId,original.message);
   assert.equal(source.version,original.version);
   const child=await ask("Use the published handoff for this follow-up.",plain,parent);
   const inherited=child.input?.authorized?.researchContext;
   assert.equal(inherited?.version,original.version);
   const changes=original.decision.researchUpdate?.changes??[];
   const previousPlan=inherited?.previousWorkPlan;
   if(changes.length){
    assert.equal(changes.length,1);assert.equal(changes[0].anchor.from,"answer");
    assert.ok(!original.message.includes(changes[0].anchor.quote));
    assert.deepEqual(inherited?.items,[]);assert.equal(previousPlan,undefined);
   }else{
    assert.ok(previousPlan);
    assert.deepEqual(previousPlan.source,source);
    assert.ok(previousPlan.gaps.length>0);
    for(const field of [previousPlan.purpose,previousPlan.work,previousPlan.deliverable,previousPlan.readyWhen,...previousPlan.gaps])
     assert.ok(original.message.includes(field));
    assert.deepEqual(inherited?.items,[]);
    checkedPlans++;
   }
  }
  assert.equal(checkedPlans,2);assert.equal(calls,6);
 }else{
  const root=await ask("Prepare a first work plan.",plan());
  const stored=await tasks.operations.transaction(async db=>(await db.query("SELECT version,work_plan FROM runtime_research_deliveries WHERE run_id=$1",[root.id])).rows[0]);
  const {evidence:_evidence,...fields}=scopes;
  const expected={...fields,kind:"previous-work-plan",source:researchDeliveryVersion(root.id,root.turnId,root.message)};
  assert.deepEqual(stored.work_plan,expected);
  const sibling=await ask("Use a completely different collection.",plan({...scopes,work:"Review only the alternate collection."}),root);
  const next=await ask("Check the original proposed work.",plain,root);
  assert.deepEqual(next.input?.authorized?.researchContext?.previousWorkPlan,expected);
  assert.deepEqual(next.input?.authorized?.researchContext?.items,[]);
  const opening={text:"Prepare a first work plan.",sourceRunId:root.id,sourceTurnId:root.turnId};
  assert.deepEqual(next.input?.authorized?.researchContext?.branchOpeningQuestion,opening);
  assert.ok(!JSON.stringify(next.input).includes("Review only the alternate collection."));
  assert.ok(!next.input?.authorized?.history?.some(item=>item.role==="assistant"));
  const nextAgain=await ask("What changed after this follow-up?",plain,next);
  assert.equal(nextAgain.input?.authorized?.researchContext?.previousWorkPlan,undefined);
  assert.equal(nextAgain.input?.authorized?.researchContext?.latestDelivery,plain.message);
  assert.deepEqual(nextAgain.input?.authorized?.researchContext?.branchOpeningQuestion,opening);
  const oldChild=await ask("Use the earlier pinned input shape.",plain,root,{old:true});
  assert.equal(oldChild.input?.authorized?.researchContext?.previousWorkPlan,undefined);
  assert.equal(oldChild.input?.authorized?.researchContext?.latestDelivery,undefined);
  assert.equal(oldChild.input?.authorized?.researchContext?.branchOpeningQuestion,undefined);
  assert.ok(oldChild.input?.authorized?.history?.some(item=>item.role==="assistant"&&item.text===root.message));
  const modified=await ask("The delivery corrected the proposal.",plan(),undefined,{final:plan().message.replace(scopes.readyWhen,"暂不能继续。")});
  assert.equal((await ask("What was actually confirmed?",plain,modified)).input?.authorized?.researchContext?.previousWorkPlan,undefined);
  const failed=await ask("A later action failed before delivery.",plan(),root,{fail:true});
  assert.equal((await ask("Can I use a failed action as the immediate plan?",plain,failed)).input?.authorized?.researchContext?.previousWorkPlan,undefined);
  const protectedResult=await ask("File-specific plan.",plan(),undefined,{protectedResult:true});
  const protectedChild=await ask("Safely continue without those file contents.",plain,protectedResult);
  assert.equal(protectedChild.input?.authorized?.researchContext?.previousWorkPlan,undefined);
  assert.ok(!JSON.stringify(protectedChild.input).includes(scopes.work));
  assert.equal(sibling.input?.authorized?.researchContext?.sourceRunId,root.id);
  const goal="Use the newly designated archive as the research goal.";
  const changed=await ask(goal,{...plain,researchUpdate:{changes:[{kind:"upsert",category:"goal",text:goal,anchor:{from:"user",quote:goal}}]}},nextAgain);
  const changedChild=await ask("What is the new research focus?",plain,changed);
  assert.ok(changedChild.input?.authorized?.researchContext?.items.some(item=>item.category==="goal"&&item.status==="active"&&item.text===goal));
  assert.equal(changedChild.input?.authorized?.researchContext?.branchOpeningQuestion,undefined);
  assert.equal(changedChild.input?.authorized?.researchContext?.previousWorkPlan,undefined);
  let tail=nextAgain;
  for(let turn=0;turn<32;turn++)tail=await ask(`Bounded-history follow-up ${turn}.`,plain,tail);
  assert.equal(tail.input?.authorized?.researchContext?.branchOpeningQuestion,undefined,"a clipped window cannot designate a different root");
 }
 const accounted=await tasks.operations.transaction(async db=>(await db.query(
  "SELECT COUNT(*)::int AS count FROM runtime_model_request_receipts WHERE execution_task_id=ANY($1::uuid[])",[[...inputs.keys()]])).rows[0]);
 assert.equal(accounted.count,0,"fixed decisions exercised real persistence with zero supplier requests");
});
