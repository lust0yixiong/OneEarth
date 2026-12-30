import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {GridCoverageEvidence} from "../src/domain/grid-coverage";
import type {ScopeItem} from "../src/domain/question-scope";
import type {DiscoveryResponse} from "../src/domain/types";
import {AgUiInputError} from "./ag-ui-input";
import {readPriorCatalogueSources} from "./executor-answer-references";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {runtimeActionLoop} from "./runtime-action-loop";
import {buildRuntimeActionPublicInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeServices} from "./runtime-turn";
import {TaskParked} from "./task-store";
import {queryCatalogueActionDomain,runWorkspaceCatalogueQueryOperation} from "./workspace-catalogue-query-operation";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;

test("natural catalogue follow-up reads only the latest authorized and delivered original selection",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);
 assertPgTestDsn(fixture);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime");
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point};
 const summary={selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null};
 const coverageScope={id:randomUUID(),revision:"a".repeat(64),summary};
 const scope={kind:"grid" as const,place:"Test catchment",selection,coverageScope};
 const record={id:90031,name:"Catchment sediment inventory",description:"Published sediment catalogue record",provider:"Institute",
  source:"River Survey",version:"edition-2",license:"Public",access:"Public",labels:[],card:{tags:[]}};
 const second={...record,id:90032,name:"Floodplain surface survey",version:"edition-7"};
 const records=[record,second],itemIds=records.map(item=>"haina:"+item.id);
 const coverage=async():Promise<GridCoverageEvidence>=>({status:"ready",scopeId:coverageScope.id,revision:coverageScope.revision,watermark:coverageWatermarkFixture(coverageScope.revision),
  cellId:selection.id,gridKey:grid.key,summary,count:records.length,members:itemIds,sourceIds:itemIds});
 const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}),coverage);
 t.after(async()=>{
  await Promise.all([tasks.close(),research.close()]);
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 const previousSpatial=process.env.ONEEARTH_SPATIAL_URL;
 process.env.ONEEARTH_SPATIAL_URL="https://spatial.fixture.invalid";
 t.after(()=>{if(previousSpatial===undefined) delete process.env.ONEEARTH_SPATIAL_URL;
  else process.env.ONEEARTH_SPATIAL_URL=previousSpatial;});
 let directoryReads=0;
 t.mock.method(globalThis,"fetch",async (url:URL,init:RequestInit)=>{
  // The runtime rechecks the selected grid through the spatial service before consulting the catalogue.
  if(url.pathname==="/api/coverage/cells"){
   assert.equal(url.origin,"https://spatial.fixture.invalid");
   assert.equal(init.method,"POST");
   assert.deepEqual(JSON.parse(String(init.body)),{id:coverageScope.id,revision:coverageScope.revision,grid,
    cells:[selection.id],includeProducts:true,includeReferences:true,requireSelection:true});
   return Response.json({revision:coverageScope.revision,scope:summary,watermark:coverageWatermarkFixture(coverageScope.revision),
    ready:[selection.id],cells:[[selection.id,itemIds.length]],members:[[selection.id,itemIds]],sourceIds:[[selection.id,itemIds]]});
  }
  assert.equal(url.pathname,"/message:send");
  const body=JSON.parse(String(init.body));
  const requested=records.find(item=>item.id===body.message.parts[0].data.input.cursor+1);
  assert.ok(requested);
  assert.deepEqual(body.message.parts,[{data:{kind:"oneearth.haina.catalog.query.v1",input:{cursor:requested.id-1,limit:1}}}]);
  directoryReads++;
  const value={records:[requested],total:1,areaId:"fixture",synced:"2026-11-20T00:00:00Z",endpoint:"https://example.org/catalogue",
   warning:"",complete:true,nextCursor:null,refreshing:false};
  return Response.json({message:{messageId:randomUUID(),contextId:"fixture",role:"ROLE_AGENT",
   parts:[{data:{kind:"oneearth.haina.catalog.result.v1",value}}]}});
 });
 const observed:RuntimeActionPublicInput[]=[];
 const attachedSourceSummary={goal:"Review the catchment catalogue.",constraints:["Use the selected original entry."],findings:["An original entry is attached."],openQuestions:["Verify its version."]};
 const adapter:RuntimeActionAdapter={capabilities:{identity:{id:"catalogue-test",revision:"flash-structured.v6"},executor:"codex",
  transport:"codex-app-server",actions:["query_catalogue"],inputs:["query","selected-scope","authorized-history"],tools:"native-mcp",
  continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"local-process-group",usage:"cli-observed",
  maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},accepts:()=>true,available:()=>({available:true}),
  async decide(input){
   const view=buildRuntimeActionPublicInput(input);
   observed.push(view);
   if(view.query==="List the adopted catchment catalogue."&&input.phase===0)
    return {decision:{kind:"operations",operations:[{action:{capability:"query_catalogue",targetRef:"scope:fixture"},completion:"await-result",cancelScope:"run"}]}};
   const history=view.authorized?.priorCatalogueSources??[],source=history[0];
   if(view.query==="Confirm item one."&&history.find(item=>item.parentCitationNumber===1)!==history.find(item=>item.origin.number===1))
    return {decision:readRuntimeActionDecision(JSON.stringify({kind:"clarify",
     message:"Do you mean the first citation or the first catalogue entry?",options:["First citation","First catalogue entry"]}))};
   const message=view.query==="What version and source did that item have?"&&source
    ?`${source.reference.title}: ${source.publishedVersion}, ${source.reference.source} (saved catalogue).`:"Completed.";
   return {decision:{kind:"answer",message,...(view.query==="Explain this exact entry."?{researchSummary:attachedSourceSummary}:{})}};
  }};
 const registry=createRuntimeActionRegistry([adapter]);
 const loop=await runtimeActionLoop(tasks,[queryCatalogueActionDomain()],async(_db,body)=>{
  const input=body.serverExecutorInput;
  if(!input?.scope)return {};
  return {catalogueQueryTargets:{"scope:fixture":{capability:"query_catalogue" as const,
   scope:input.scope as typeof scope,expectedResearchRevision:input.researchRevision}}};
 },undefined,undefined,registry);
 await tasks.chat.acquire();
 const conversationId=randomUUID();
 async function adopt(expectedRevision:number){
  const decision=await research.apply(conversationId,{kind:"adopt-research-range",actionId:randomUUID(),expectedRevision,range:{scope}},{source:"workspace"});
  assert.equal(decision.status,200);
  const state=await research.read(conversationId);
  assert.ok(state.range&&state.actionId);
  return {range:state.range.scope,reference:{revision:state.revision,actionId:state.actionId}};
 }
 let adopted=await adopt(0);
 async function prepare(query:string,parent?:{id:string;key:string},quotes:Extract<ScopeItem,{kind:"reference"}>[]=[],source=parent){
  const id=randomUUID(),key=randomBytes(32).toString("hex");
  const body:RuntimeTurnInput={query,conversationId,turnId:randomUUID(),previousTaskId:parent?.id,history:[],
   config:{executor:"codex",provider:"native",model:"fixture",adapterId:"catalogue-test"},
   context:{filters:emptyFilters(),selection,caseId:null,citation:null,gridSystem:"h3",layer:"all",
    camera:{center:point,zoom:1,reason:"window-only"},attachedScope:[...quotes,adopted.range]},
   serverWorkspaceResearch:adopted.reference};
  const prep=await loop.prepare(id,body,key,research,parent?{
   discoveryRunReference:{runId:parent.id,accessKey:parent.key},...(quotes.length&&source?{answerReferenceSources:[{runId:source.id,accessKey:source.key}]}:{}),
  }:undefined);
  assert.ok("kind" in prep&&prep.kind==="foreground");
  return {id,key,body,prep};
 }
 async function start(run:Awaited<ReturnType<typeof prepare>>){
  const {id,body,prep}=run;
  await tasks.chat.admit(id,body,20,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id,previousTaskId:body.previousTaskId},
   body.serverWorkspaceResearch,undefined,prep.executorAuthority);
  const out=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prep.run(id,new AbortController().signal,()=>{}));
  if(out.kind==="reply")await tasks.chat.finish(id,out.payload.error?"failed":"complete",out.payload);
  return out;
 }
 const catalogue=await prepare("List the adopted catchment catalogue.");
 assert.equal((await start(catalogue)).kind,"handed-off");
 let original:DiscoveryResponse|undefined;
 const signal=new AbortController().signal;
 for(let i=0;i<60&&!original;i++){
  const task=await tasks.claim();
  if(!task){await new Promise(resolve=>setTimeout(resolve,35));continue;}
  await runtimeTaskLease.run(task.lease,async()=>{
   if(task.body.type==="workspace-operation"){
    const op=await tasks.operations.read(task.id);
    assert.ok(op);
    await runWorkspaceCatalogueQueryOperation({coverage} as unknown as RuntimeServices,tasks.operations,op,signal);
    return;
   }
   const payload=await modelExecutionContext.run({role:"background",taskId:task.id,tasks},()=>loop.run(task.id,task.body,Number(task.checkpoint?.phase),signal));
   if(payload instanceof TaskParked)return;
   assert.equal(payload.error,undefined);
   await tasks.finish(task.id,"complete",payload);
   original=payload.result as DiscoveryResponse;
  });
 }
 const reference=original?.answerNotes?.references?.[0];
 assert.ok(reference?.kind==="asset");
 assert.ok(original?.catalogueSource);
 assert.equal(reference.id,itemIds[0]);
 const quote={kind:"reference" as const,messageId:catalogue.id,number:1,reference};
 const explicit=await prepare("Explain this exact entry.",catalogue,[quote]);
 assert.equal((await start(explicit)).kind,"reply");
 assert.equal((await tasks.get(explicit.id))?.status,"complete");
 assert.equal(observed.at(-1)?.citationReferences?.length,1);
 assert.equal(observed.at(-1)?.authorized?.priorCatalogueSources,undefined);
 const parent={runId:explicit.id,accessKey:explicit.key};

 await assert.rejects(prepare("Wrong parent key.",{...explicit,key:randomBytes(32).toString("hex")}),
  (error:unknown)=>error instanceof AgUiInputError&&error.code==="EXECUTOR_SOURCE_NOT_AUTHORIZED");
 const readHistory=(conversation:string,range=adopted.reference,revision=coverageScope.revision)=>
  tasks.operations.transaction(db=>readPriorCatalogueSources(db,conversation,parent,range,revision));
 assert.deepEqual(await readHistory(randomUUID()),[]);
 assert.deepEqual(await readHistory(conversationId,adopted.reference,"b".repeat(64)),[]);
 assert.deepEqual(await readHistory(conversationId,{...adopted.reference,actionId:randomUUID()}),[]);

 const natural=await prepare("What version and source did that item have?",explicit);
 const before=observed.length;
 const outcome=await start(natural);
 assert.equal(outcome.kind,"reply");
 if(outcome.kind!=="reply")assert.fail("Expected a synchronous answer");
 const delivered=outcome.payload.result as DiscoveryResponse;
 assert.equal(delivered.message,"Catchment sediment inventory: edition-2, River Survey (saved catalogue).");
 assert.equal(delivered.answerNotes,undefined);
 assert.deepEqual(await tasks.operations.listForRun(natural.id),[]);
 assert.equal(directoryReads,2);
 assert.equal(observed.length,before+1);
 const view=observed.at(-1)!;
 assert.deepEqual(view.authorized?.researchMemory,{
  sourceRunId:explicit.id,sourceTurnId:explicit.body.turnId,summary:attachedSourceSummary,
 });
 assert.deepEqual(view.authorized?.priorCatalogueSources,[{parentCitationNumber:1,
  origin:{sourceRunId:catalogue.id,sourceTurnId:catalogue.body.turnId,number:1},reference,publishedVersion:record.version}]);
 assert.equal(view.citationReferences,undefined);
 assert.equal(view.authorized?.selectedContext?.answerReferences,undefined);
 assert.deepEqual(view.targets.catalogues,{});
 assert.doesNotMatch(JSON.stringify(view),new RegExp(explicit.key));
 const older=await prepare("Use the older answer.",explicit);
 assert.equal(older.body.serverExecutorInput?.priorCatalogueSources,undefined);

 const otherReference=original?.answerNotes?.references?.[1];
 assert.ok(otherReference?.kind==="asset");
 assert.equal(otherReference.id,itemIds[1]);
 const anotherQuote={kind:"reference" as const,messageId:catalogue.id,number:2,reference:otherReference};
 const pair=[anotherQuote,quote];
 const secondExplicit=await prepare("Explain these entries in this order.",natural,pair,catalogue);
 assert.equal((await start(secondExplicit)).kind,"reply");
 const unrelated=await prepare("What is the meaning of the word water?",secondExplicit);
 assert.equal(unrelated.prep.executorAuthority?.answerReferences,undefined);
 const unrelatedReply=await start(unrelated);
 assert.ok(unrelatedReply.kind==="reply");
 assert.equal((unrelatedReply.payload.result as DiscoveryResponse).answerNotes,undefined);
 assert.equal((unrelatedReply.payload.result as DiscoveryResponse).message,"Completed.");
 assert.deepEqual(await tasks.operations.listForRun(unrelated.id),[]);

 const thirdExplicit=await prepare("Explain these entries in this order.",unrelated,pair,catalogue);
 assert.equal((await start(thirdExplicit)).kind,"reply");
 const ambiguous=await prepare("Confirm item one.",thirdExplicit);
 const uncertain=await start(ambiguous);
 assert.ok(uncertain.kind==="reply");
 assert.equal((uncertain.payload.result as DiscoveryResponse).clarification,true);
 assert.equal((uncertain.payload.result as DiscoveryResponse).answerNotes,undefined);
 assert.deepEqual(await tasks.operations.listForRun(ambiguous.id),[]);
 assert.equal(directoryReads,2);

 adopted=await adopt(1);
 assert.deepEqual(await readHistory(conversationId),[]);
});
