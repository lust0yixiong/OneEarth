import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import test from "node:test";
import express from "express";
import {discoverySourceNames} from "../src/domain/discovery-source-policy";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {agUiWorkbench} from "./ag-ui-workbench";
import {sourceReadKind} from "./discovery-materials-contract";
import {postgresTaskStore} from "./postgres-task-store";
import {deriveRuntimeActionPhaseContext} from "./runtime-action-factory";
import {runtimeActionLoop} from "./runtime-action-loop";
import {runtimeReceiptSummary,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import type {RuntimeServices} from "./runtime-turn";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeWebToolAuthority,WebGrantInput} from "./runtime-web-tool-store";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {workTasks} from "./task-store";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceWebResearchDomain} from "./workspace-web-research";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const discoveryKind="oneearth.discovery.request.v1";
const catalogueQueries=["First fixed catalogue survey","Second fixed catalogue survey"];
const searchQuery="Independent station register search";
const publicSource="https://example.org/technical-register.pdf";
const channels=[
 {source:discoverySourceNames.haina,status:"partial",count:15},
 {source:discoverySourceNames.paper,status:"failed",count:0},
 {source:discoverySourceNames.web,status:"failed",count:0},
] as const;

test("discovery summary distinguishes saved zero, failed with no result, and a legacy batch",()=>{
 const operationId=randomUUID(),stepId=randomUUID(),batchId=randomUUID();
 const receipt={operationId,stepId,capability:"find_materials" as const,status:"complete" as const};
 const empty={batchId,query:"A verified query",complete:true,items:[]};
 const zeroChannel={source:discoverySourceNames.haina,status:"done" as const,count:0};
 assert.deepEqual(runtimeReceiptSummary({...receipt,result:{...empty,channels:[zeroChannel]}}),{
  ...receipt,facts:{batchId,savedCatalogueCandidateCount:0,complete:true,channels:[zeroChannel]},originalReference:{operationId,stepId},
 });
 const failed={...receipt,status:"failed" as const};
 assert.deepEqual(runtimeReceiptSummary(failed),{...failed,facts:{channelCoverage:"unknown"}});
 assert.deepEqual(runtimeReceiptSummary({...failed,result:{...empty,complete:false,channels:[{...zeroChannel,status:"failed"}]}}).facts,
  {batchId,savedCatalogueCandidateCount:0,complete:false,channels:[{...zeroChannel,status:"failed"}]});
 const legacy={...empty,items:[{id:"old",title:"Original archive title",source:"Catalogue",kind:"dataset" as const}]};
 assert.deepEqual(runtimeReceiptSummary({...receipt,result:legacy}).facts,{batchId,savedCatalogueCandidateCount:1,complete:true,channelCoverage:"unknown"});
 const partialChannels=[{...zeroChannel,status:"partial" as const,count:31},{source:discoverySourceNames.web,status:"not_requested" as const,count:0}];
 assert.deepEqual(runtimeReceiptSummary({...receipt,result:{...legacy,complete:false,channels:partialChannels}}).facts,
  {batchId,savedCatalogueCandidateCount:1,complete:false,channels:partialChannels});
 assert.deepEqual(runtimeReceiptSummary({...receipt,capability:"present_catalogue",result:{status:"rendered",items:[1]}}).facts,{status:"rendered"});
});

test("successive web failures keep both partial discovery summaries and their exact original receipt reads",
 {skip:!fixture,timeout:25_000},async t=>{
 assert.ok(fixture);
 const database=new URL(fixture);
 assert.equal(database.hostname,"127.0.0.1");
 assert.match(database.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const previous=new Map<string,string|undefined>();
 const set=(name:string,value:string)=>{previous.set(name,process.env[name]);process.env[name]=value;};
 set("ONEEARTH_RUNTIME_DATABASE_URL",fixture);
 set("ONEEARTH_EXECUTOR_LOOP_ENABLED","true");
 set("DEEPSEEK_API_KEY","FIXTURE_ONLY");
 t.after(()=>{for(const [name,value] of previous){if(value===undefined)delete process.env[name];else process.env[name]=value;}});
 const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),research=await workspaceResearchStateStore();
 const inputs:RuntimeActionPublicInput[]=[],outbound:string[]=[],promptInstructions:string[]=[];
 const grants=new Map<string,WebGrantInput>(),revoked=new Set<string>();
 const webTools:RuntimeWebToolAuthority={
  async reserve(input){const token=randomBytes(32).toString("base64url");grants.set(token,input);return token;},
  async bind(token){assert.ok(grants.has(token));},
  async revoke(token){assert.ok(grants.has(token));revoked.add(token);},
 };
 const app=express();
 app.use(express.json({type:["application/a2a+json","application/json"]}));
 const terminalTasks=new Map<string,unknown>();
 app.post("/message:send",(req,res)=>{
  const {messageId,parts}=req.body.message;
  const {kind,input}=parts[0].data;
  const grant=grants.get(input.runtimeWebToolGrant),taskId=randomUUID();
  let event:Record<string,unknown>,state:string;
  if(kind===sourceReadKind){
   assert.equal(grant?.messageId,messageId);
   assert.equal(grant?.kind,"source-read");
   assert.deepEqual(input.targets,[{kind:"web",url:publicSource,title:publicSource}]);
   outbound.push("web-read");
   // Terminal failure before a readable source artifact, rather than a zero-entry catalogue.
   state="TASK_STATE_FAILED";
   event={seq:1,error:"Fixed original-source retrieval failed."};
  }else{
   assert.equal(kind,discoveryKind);
   if(input.query===searchQuery){
    assert.equal(grant?.messageId,messageId);
    assert.equal(grant?.kind,"discovery");
    outbound.push("web-search");
    state="TASK_STATE_FAILED";
    event={seq:1,result:{plan:{},papers:[],haina:[],searches:[
     {engine:"DataCite",query:searchQuery,status:"done",hits:[]},
     {engine:"Bing",query:searchQuery,status:"failed",hits:[],error:"ISOLATED_EGRESS_DENIED"},
    ],issues:["Fixed public search failed."],
     sourceStatus:[{source:discoverySourceNames.web,status:"failed",count:0,detail:"Upstream unavailable"}]}};
   }else{
    assert.equal(input.runtimeWebToolGrant,undefined);
    const index=catalogueQueries.indexOf(input.query);
    assert.ok(index>=0);
    outbound.push(input.query);
    state="TASK_STATE_COMPLETED";
    event={seq:1,result:{plan:{},papers:[],searches:[],issues:["Two channels failed."],
     sourceStatus:channels.map(row=>({...row,detail:"Original upstream detail remains outside the summary."})),
     haina:Array.from({length:15},(_,item)=>({id:`haina:${1000+index*15+item}`,kind:"dataset",title:`Original catalogue item ${index}-${item}`,
      source:"Fixed catalogue",url:`https://example.org/catalogue/${index}/${item}`,description:"Saved catalogue description."}))}};
   }
  }
  const task={id:taskId,contextId:taskId,status:{state},artifacts:[{artifactId:taskId+":1",
   parts:[{data:{kind:"oneearth.discovery.event.v1",event}}]}]};
  terminalTasks.set(taskId,task);
  res.type("application/a2a+json").json({task});
 });
 app.get("/tasks/:id",(req,res)=>{
  const task=terminalTasks.get(String(req.params.id));
  assert.ok(task);
  res.type("application/a2a+json").json(task);
 });
 app.post("/responses",(req,res)=>{
  const [instructions,publicInput]=req.body.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n");
  const input=JSON.parse(publicInput) as RuntimeActionPublicInput;
  inputs.push(input);
  promptInstructions.push(instructions);
  let decision:unknown;
  if(input.phase===0){
   decision={kind:"operations",operations:catalogueQueries.map(query=>({action:{capability:"find_materials",query}}))};
  }else if(input.phase===1){
   decision={kind:"operations",operations:[
    {action:{capability:"research_web",proposal:{mode:"search",query:searchQuery}}},
    {action:{capability:"research_web",proposal:{mode:"read",sources:[{url:publicSource}]}}},
   ]};
  }else if(input.phase===2){
   const original=input.prior.find(call=>call.phase===1)?.receiptSummaries.map(receipt=>receipt.originalReference);
   assert.equal(original?.length,2);
   const [first,second]=original!;
   assert.ok(first&&second);
   decision={kind:"read_receipts",references:[{phase:first.phase,operationIds:[first.operationId]},
    {phase:0,operationIds:[second.operationId]}]};
  }else{
   assert.equal(input.phase,3);
   decision={kind:"answer",message:"Completed the comparison of the original returns and evidence gaps."};
  }
  const text=JSON.stringify(decision);
  res.writeHead(200,{"Content-Type":"text/event-stream"}).end(
   "data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text})+
   "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const address=server.address();
 assert.ok(address&&typeof address!=="string");
 const origin="http://127.0.0.1:"+address.port;
 set("ONEEARTH_DISCOVERY_URL",origin);
 const transport=((options:http.RequestOptions,reply:(r:http.IncomingMessage)=>void)=>
  http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port,path:"/responses"},reply)) as typeof https.request;
 const loopFor=(tasks:typeof api)=>runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({catalogueTargets:{}}),
  (context,operations,phase)=>deriveRuntimeActionPhaseContext(tasks.operations,context,operations,phase),transport);
 const loop=await loopFor(api),workerLoop=await loopFor(worker);
 const chat=await agUiWorkbench(app,api,(id,body,_case,_layer,key,sources)=>
  loop.prepare(id,body as RuntimeTurnInput,key!,research,sources));
 const services={tasks:worker,webTools,coverage:()=>assert.fail("Unscoped fixture must not use spatial coverage")} as unknown as RuntimeServices;
 const runner=runtimeWorkerRunner(services,undefined,{operations:worker.operations,runtimeActions:workerLoop});
 const stop=await workTasks(worker,runner.run,{maintenance:runner.maintenance});
 t.after(async()=>{
  await stop();await chat.close();
  server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  await Promise.all([api.close(),worker.close(),research.close(),closeRuntimeModelCapacity()]);
 });
 const runId=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
 const response=await fetch(origin+"/api/ag-ui",{method:"POST",headers:{
  "Content-Type":"application/json",Accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:randomBytes(32).toString("hex"),
 },body:JSON.stringify({runId,threadId,messages:[{id:turnId,role:"user",content:"Compare the two catalogue surveys and verify "+publicSource}],
  tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission:{config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
   context:{caseId:null,gridSystem:"h3",layer:"all",filters:emptyFilters(),camera:{center:[0,0],zoom:1,reason:"No area"},selection:null,citation:null},
  }}}}),signal:AbortSignal.timeout(18_000)});
 assert.equal(response.status,200,response.status===200?"":await response.text());
 const frames=(await response.text()).split("\n").filter(line=>line.startsWith("data: ")).map(line=>JSON.parse(line.slice(6)));
 assert.equal(frames.filter(frame=>frame.type==="RUN_FINISHED").length,1);
 assert.equal(frames.some(frame=>frame.type==="RUN_ERROR"),false);
 assert.equal((await api.get(runId))?.status,"complete");
 assert.deepEqual(inputs.map(input=>input.phase),[0,1,2,3]);
 const returned=inputs[1].receipts as Array<Extract<RuntimeActionReceipt,{capability:"find_materials"}>>;
 assert.equal(returned.length,2);
 assert.equal(new Set(returned.map(receipt=>receipt.result?.batchId)).size,2);
 for(const receipt of returned){
  assert.equal(receipt.capability,"find_materials");
  assert.equal(receipt.status,"complete");
  assert.equal(receipt.result?.complete,false);
  assert.equal(receipt.result?.items.length,15);
  assert.deepEqual(receipt.result?.channels?.map(({source,status,count})=>({source,status,count})),channels);
  assert.equal(receipt.result?.channels?.[1]?.diagnostic?.stage,"catalogue");
 }
 assert.deepEqual(inputs[2].receipts.map(receipt=>[receipt.capability,receipt.status]),[["research_web","failed"],["research_web","failed"]]);
 const [webSearch,webRead]=inputs[2].receipts;
 assert.equal(webSearch.capability,"research_web");
 assert.equal(webRead.capability,"research_web");
 assert.deepEqual(webSearch.result?.searches.map(({engine,status,resultCount,diagnostic})=>({engine,status,resultCount,diagnostic})),[
  {engine:"DataCite",status:"done",resultCount:0,diagnostic:undefined},
  {engine:"Bing",status:"failed",resultCount:0,diagnostic:{stage:"search",reason:"egress-denied"}},
 ]);
 assert.deepEqual(webRead.result?.diagnostic,{stage:"delegation",reason:"request-failed"});
 const earlier=inputs[2].prior.find(call=>call.phase===1)?.receiptSummaries;
 assert.deepEqual(earlier,returned.map(receipt=>({operationId:receipt.operationId,stepId:receipt.stepId,capability:"find_materials",status:"complete",
  facts:{batchId:receipt.result?.batchId,savedCatalogueCandidateCount:15,complete:false,channels:receipt.result?.channels},originalReference:{phase:1,operationId:receipt.operationId,stepId:receipt.stepId},
 })));
 assert.match(promptInstructions[2],/候选数不能用作已验证适用资料数或实际配对数/u);
 assert.doesNotMatch(JSON.stringify(earlier),/Original catalogue item|Saved catalogue description|example\.org\/catalogue\//u);
 assert.equal(inputs[2].citationReferences?.length,30,"the separate citation inventory retains public references");
 assert.doesNotMatch(JSON.stringify(inputs[2]),/Saved catalogue description/u);
 assert.equal(inputs[2].requestedReceipts,undefined);
 assert.deepEqual(inputs[3].requestedReceipts,returned);
 assert.deepEqual(inputs[3].receipts,inputs[2].receipts);
 assert.equal((await api.operations.listForRun(runId)).length,4,"read_receipts creates no operation");
 assert.deepEqual(outbound.slice(0,2).sort(),catalogueQueries);
 assert.deepEqual(outbound.slice(2).sort(),["web-read","web-search"]);
 assert.equal(grants.size,2);
 assert.equal(revoked.size,2);
});
