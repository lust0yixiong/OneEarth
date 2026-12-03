import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import express from "express";
import {EventSchema} from "@ag-ui/core/schemas";
import {emptyFilters} from "../src/domain/spatial";
import {observationRestrictedMessage,observationRestrictedQuestion} from "../src/domain/observation-delivery";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {agUiObservationDelivery,agUiResponse} from "./ag-ui-observation-delivery";
import {agUiWorkbench} from "./ag-ui-workbench";
import {equalExecutorKey,readExecutorAuthority} from "./executor-run-authority";
import {observationModelMaterials} from "./observation-artifacts";
import {taskObservationDeliveryView} from "./observation-delivery";
import {observationResponse} from "./runtime-observation";
import {postgresTaskStore} from "./postgres-task-store";
import {mergeMessages,refreshObservationMessages} from "../src/domain/session-storage";
import type {Message} from "../src/domain/types";
import {taskStatusRoutes,type Payload} from "./task-store";

const fixture=process.env.ONEEARTH_OBSERVATION_DELIVERY_TEST_DATABASE_URL;
const evidence={artifactId:"authorized-test-source",version:"v1",variable:"WSPD",sha256:"a".repeat(64),unit:"m/s",
 count:2,first:"2026-01-01",last:"2026-01-02"};
const check={skill:"oneearth.observation-check@1" as const,artifactId:evidence.artifactId,version:evidence.version,variable:evidence.variable,
 unit:evidence.unit,start:evidence.first,end:evidence.last};
const original=observationResponse({status:"verified",evidence},check,1).result;
const protectedInput={observationCheck:check};
const plain={message:"Public methods do not require the original file."};
const privateTopic="PRIVATE_OBSERVATION_TOPIC";
const privateTitle="PRIVATE_OBSERVATION_PAPER";
const privateAsset="earthnano:"+"d".repeat(64);
const researchProgressFact={id:"literature-1",area:"literature",status:"done",topic:privateTopic,count:59,
 evidence:[{assetId:privateAsset,title:privateTitle}]};

const latch=()=>{let resolve!:()=>void;const promise=new Promise<void>(accept=>{resolve=accept;});return {resolve,promise};};

test("buffered AG-UI does not send protected text before grant, or publish it again after mid-stream revocation",async()=>{
 const send=(frames:Payload[])=>(event:Payload)=>{frames.push(EventSchema.parse(event));return Promise.resolve();};
 const id=randomUUID(),threadId=randomUUID();
 const terminal:Payload={type:"RUN_FINISHED",runId:id,threadId,result:{oneearth:{version:1,messageId:id,response:original}}};
 for(const publication of ["denied-before-content","denied-after-content","ordinary"]){
  const frames:Payload[]=[];
  let authorizations=0;
  const prefix={type:"TEXT_MESSAGE_START",messageId:id,role:"assistant"};
  const content={type:"TEXT_MESSAGE_CONTENT",messageId:id,delta:original.message};
  const suffix={type:"TEXT_MESSAGE_END",messageId:id};
  const ordinary=publication==="ordinary";
  const project=agUiObservationDelivery(id,ordinary?{}:protectedInput,undefined,send(frames),async()=>{
   authorizations++;
   return publication==="denied-after-content"&&authorizations<3?"authorized":"restricted";
  });
  await project({type:"RUN_STARTED",runId:id,threadId});
  await project(prefix);
  await project(ordinary?{...content,delta:plain.message}:content);
  await project(suffix);
  assert.equal(frames.length,ordinary?4:1);
  const normalEnd={...terminal,result:{oneearth:{version:1,messageId:id,response:plain}}};
  await project(ordinary?normalEnd:terminal);
  const value=frames.at(-1)!;
  if(ordinary){
   assert.deepEqual(value,normalEnd);
   assert.equal(authorizations,0);
  }else if(publication==="denied-before-content"){
   assert.equal(agUiResponse(value)?.message,observationRestrictedMessage);
   assert.doesNotMatch(JSON.stringify(frames),/authorized-test-source|2026-01-01|m\/s/u);
  }else{
   assert.equal(value.type,"RUN_ERROR");
   assert.equal(value.code,"OBSERVATION_VIEW_RESTRICTED");
   assert.equal(frames.filter(frame=>String(frame.delta).includes(evidence.artifactId)).length,1);
   assert.ok(!Object.hasOwn(value,"result"));
  }
 }
});

test("restricted observation streams suppress all research progress facts",async()=>{
 const id=randomUUID(),frames:Payload[]=[];
 const snapshot={type:"STATE_SNAPSHOT",snapshot:{oneearth:{researchProgress:{version:1,runId:id,revision:1,
  actions:[{order:1,...researchProgressFact}]}}}};
 const write=async(event:Payload)=>{frames.push(event);};
 const restricted=agUiObservationDelivery(id,protectedInput,undefined,write,async()=>"restricted");
 const ordinary=agUiObservationDelivery(id,{},undefined,write,async()=>undefined);
 await restricted(snapshot);
 assert.deepEqual(frames,[]);
 await ordinary(snapshot);
 assert.deepEqual(frames,[snapshot]);
});

test("old cached questions and quoted attachments follow the actual authorized assistant run",async()=>{
 const session=randomUUID(),turnId=randomUUID(),id=randomUUID();
 const user:Message={id:turnId,role:"user",time:1,text:privateTopic,context:privateTitle,
  attachedScope:[{kind:"reference",number:1,messageId:randomUUID(),reference:original.answerNotes.references[0]}]};
 const oldReply:Message={id,role:"assistant",replyTo:turnId,time:2,text:original.message};
 const shown=await refreshObservationMessages(session,[user,oldReply],async()=>({
  id,conversationId:session,turnId,question:observationRestrictedQuestion,created:1,updated:2,
  result:{message:observationRestrictedMessage,observationView:"restricted"},
 }));
 assert.equal(shown[0].text,observationRestrictedQuestion);
 assert.equal(shown[1].text,observationRestrictedMessage);
 assert.ok(!shown[0].attachedScope);
 assert.ok(!shown[0].context);
 assert.ok(!JSON.stringify(shown).includes(privateTopic));
 assert.ok(!JSON.stringify(shown).includes(privateTitle));
 assert.equal(mergeMessages([user,oldReply],[shown[1]])[0].text,observationRestrictedQuestion);
 const allowed=await refreshObservationMessages(session,shown,async()=>({
  id,conversationId:session,turnId,question:user.text,created:1,updated:2,
  result:{message:original.message,observationView:"authorized"},
 }));
 assert.equal(allowed[0].text,user.text);
 assert.equal(allowed[1].text,original.message);
});

test("native Chat hides stored observation details on original delivery, refresh and repeated reads after source revocation",
 {skip:!fixture,timeout:15000},async t=>{
 assert.ok(fixture);
 const fixtureUrl=new URL(fixture);
 assert.equal(fixtureUrl.hostname,"127.0.0.1");
 assert.match(fixtureUrl.pathname,/^\/oneearth_observation_delivery_test_[a-f0-9]+$/u);
 const config=Object.fromEntries(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_SKILL_REGISTRY","ONEEARTH_SKILL_SERVICE_TOKEN"].map(key=>[key,process.env[key]]));
 const directory=await mkdtemp(join(tmpdir(),"oneearth-observation-reader-"));
 const registry=join(directory,"grants.json");
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 process.env.ONEEARTH_SKILL_REGISTRY=registry;
 process.env.ONEEARTH_SKILL_SERVICE_TOKEN="f".repeat(48);
 const register=async (modelVisible:boolean,variables:string[])=>{
  await writeFile(registry,JSON.stringify({artifacts:[{id:evidence.artifactId,version:evidence.version,
   path:"test-file.json",variables,sha256:evidence.sha256,modelVisible}]}));
 };
 await register(true,[evidence.variable]);
 const tasks=await postgresTaskStore("runtime");
 const app=express();
 app.use(express.json());
 const gates=new Map<string,{ready:ReturnType<typeof latch>;finish:ReturnType<typeof latch>;observation:boolean}>();
 const native=await agUiWorkbench(app,tasks,async id=>({kind:"foreground",async run(_id,_signal,emit){
  const gate=gates.get(id)!;
  // The registry can be revoked while the turn is still in flight.
  gate.ready.resolve();await gate.finish.promise;
  emit({researchProgressFact});
  return {kind:"reply",payload:{result:gate.observation?original:plain}};
 }}),undefined,undefined,undefined,false,undefined,undefined,undefined,tasks.operations);
 taskStatusRoutes(app,"/api/tasks",tasks,{
  researchRecords:true,
  authorizeTask:async(task,req)=>{
   const authority=await tasks.operations.transaction(db=>readExecutorAuthority(db,task.id));
   return !authority||equalExecutorKey(authority.access_hash,req.get(workspaceDiscoveryAccessHeader));
  },
  observationView:(task,result)=>taskObservationDeliveryView(tasks,task,result,
   async()=>!!await tasks.operations.transaction(db=>readExecutorAuthority(db,task.id))),
 });
 const listening=app.listen(0,"127.0.0.1");
 await once(listening,"listening");
 const address=listening.address();
 assert.ok(address&&typeof address!=="string");
 const origin="http://127.0.0.1:"+address.port;
 t.after(async()=>{
  for(const gate of gates.values())gate.finish.resolve();
  await native.close();
  listening.closeAllConnections();await new Promise<void>(resolve=>listening.close(()=>resolve()));
  await tasks.close();
  await rm(directory,{recursive:true,force:true});
  for(const [key,value] of Object.entries(config))if(value===undefined)delete process.env[key];else process.env[key]=value;
 });
 async function begin(observation:boolean){
  const id=randomUUID(),threadId=randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex"),gate={ready:latch(),finish:latch(),observation};
  gates.set(id,gate);
  const input={protocolVersion:"1.0",runId:id,threadId,messages:[{id:turnId,role:"user",content:observation?"Inspect "+evidence.artifactId:plain.message}],
   tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission:{...(observation?protectedInput:{}),
    context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"test"}},
    config:{executor:"codex",model:"gpt-6-luna"}}}}};
  const response=await fetch(origin+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:key},body:JSON.stringify(input)});
  assert.equal(response.status,200);
  await gate.ready.promise;
  return {id,key,response,gate};
 }
 const observation=await begin(true);
 await register(true,["different-variable"]);
 observation.gate.finish.resolve();
 const frames=(await observation.response.text()).split("\n\n").filter(line=>line.startsWith("data: ")).map(line=>EventSchema.parse(JSON.parse(line.slice(6))));
 const terminal=frames.at(-1)! as Payload;
 assert.equal(terminal.type,"RUN_FINISHED");
 assert.equal(agUiResponse(terminal)?.message,observationRestrictedMessage);
 assert.doesNotMatch(JSON.stringify(frames),/authorized-test-source|2026-01-01|m\/s|PRIVATE_OBSERVATION|earthnano:/u);
 const status=await (await fetch(origin+"/api/tasks/"+observation.id,{headers:{[workspaceDiscoveryAccessHeader]:observation.key}})).json();
 assert.equal(status.status,"complete");
 assert.equal(status.researchProgress,undefined);
 assert.doesNotMatch(JSON.stringify(status),/PRIVATE_OBSERVATION|earthnano:/u);
 assert.deepEqual((await tasks.terminal(observation.id))?.result,original);
 assert.ok((await tasks.chat.agUiEvents(observation.id)).some(row=>agUiResponse(row.event)?.message===original.message));
 const endpoint=origin+"/api/tasks/"+observation.id+"/record";
 const read=(key:string)=>fetch(endpoint,{headers:{[workspaceDiscoveryAccessHeader]:key}});
 assert.equal((await read("b".repeat(64))).status,404);
 for(let i=0;i<2;i++){
  const response=await read(observation.key),record=await response.json();
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(record.question,observationRestrictedQuestion);
  assert.deepEqual(record.result,{message:observationRestrictedMessage,observationView:"restricted"});
  assert.doesNotMatch(JSON.stringify(record),/authorized-test-source|2026-01-01|m\/s/u);
 }
 await register(false,[evidence.variable]);
 assert.deepEqual(await observationModelMaterials(),[]);
 const authorized=await (await read(observation.key)).json();
 assert.equal(authorized.result.observationView,"authorized");
 assert.equal(authorized.result.message,original.message);

 const normal=await begin(false);
 normal.gate.finish.resolve();
 const regular=(await normal.response.text()).split("\n\n").filter(line=>line.startsWith("data: ")).map(line=>EventSchema.parse(JSON.parse(line.slice(6))));
 assert.deepEqual(agUiResponse(regular.at(-1)! as Payload),plain);
 const publicRecord=await (await fetch(origin+"/api/tasks/"+normal.id+"/record")).json();
 assert.deepEqual(publicRecord.result,plain);
 const publicStatus=await (await fetch(origin+"/api/tasks/"+normal.id)).json();
 assert.equal(publicStatus.researchProgress.actions[0].topic,privateTopic);
 assert.equal(publicStatus.researchProgress.actions[0].count,59);
});
