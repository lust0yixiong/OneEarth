import assert from "node:assert/strict";
import test from "node:test";
import type https from "node:https";
import {createServer} from "node:http";
import {ExecutorFailure} from "./executor-failure";
import type {RuntimeModel} from "./runtime-model-catalog";
import {runFlashApi} from "./flash-api";
import {createModelExecutor} from "./executor";
import {ModelRequestNotSent} from "./model-request-delivery";
import {modelExecutionContext} from "./model-execution-context";
import {openTaskStore} from "./task-store";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {closeRuntimeModelCapacity,createRuntimeModelCapacity} from "./runtime-model-capacity";

test("local safety, configuration and budget refusals prove zero transport entry without weakening guards",async()=>{
 let transports=0,reservations=0;
 const transport=(()=>{transports++;throw Error("must not dispatch");}) as typeof https.request;
 await assert.rejects(runFlashApi('fixed meta '+JSON.stringify({endpoint:'http://127.0.0.1:12105'}),'CONTROLLED_KEY',new AbortController().signal,{transport,reserveRequest:async()=>{reservations++;return undefined;}}),e=>e instanceof ModelRequestNotSent&&e.reason==="input"&&e.stage==="flash-api-wire");
 await assert.rejects(runFlashApi('safe fixed text','',new AbortController().signal,{transport}),e=>e instanceof ModelRequestNotSent&&e.reason==="configuration");
 await assert.rejects(runFlashApi('safe fixed text','CONTROLLED_KEY',new AbortController().signal,{transport,reserveRequest:async()=>{reservations++;throw Error("local budget rejected");}}),e=>e instanceof ModelRequestNotSent&&e.reason==="budget");
 assert.equal(reservations,1);assert.equal(transports,0);
});
test("the product executor rejects the old PATH CLI path before any process or model dispatch",async()=>{
 let transports=0;
 const run=createModelExecutor(undefined,(()=>{transports++;throw Error("must not dispatch");}) as typeof https.request);
 for(const executor of ["codex","claude"] as const)
  await assert.rejects(run({executor,model:executor==="codex"?"gpt-6-luna":"claude-sonnet-4-6"},"fixed local test",AbortSignal.timeout(1000)),
   error=>error instanceof ModelRequestNotSent&&error.stage==="legacy-cli-path-disabled");
 assert.equal(transports,0);
});
test("missing official API credentials are locally unsent in either product role",async()=>{
 const previous=process.env.DEEPSEEK_API_KEY;delete process.env.DEEPSEEK_API_KEY;
 const tasks=openTaskStore(":memory:");let transports=0;
 const run=createModelExecutor(undefined,(()=>{transports++;throw Error("must not dispatch");}) as typeof https.request);
 try{
  for(const role of ["foreground","background"] as const)
   await assert.rejects(modelExecutionContext.run({role,taskId:randomUUID(),tasks},()=>run({executor:"codex",provider:"deepseek",model:"deepseek-flash"},"fixed test",AbortSignal.timeout(1000))),
    error=>error instanceof ModelRequestNotSent&&error.reason==="configuration");
  assert.equal(transports,0);
 }finally{tasks.close();if(previous===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=previous;}
});
test("any transport factory entry is conservatively unknown even if it throws synchronously",async()=>{
 let transports=0;const tasks=openTaskStore(":memory:"),run=createModelExecutor((_config,_args,env)=>{env.ONEEARTH_EXECUTOR_KEY="CONTROLLED_KEY";},(()=>{transports++;throw Error("socket factory failed");}) as typeof https.request);
 try{await assert.rejects(modelExecutionContext.run({role:"foreground",taskId:randomUUID(),tasks},()=>run({executor:"codex",provider:"deepseek",model:"deepseek-flash"},"safe fixed text",new AbortController().signal,{directFlash:true})),e=>!(e instanceof ModelRequestNotSent));assert.equal(transports,1);}finally{tasks.close();}
});

test("personal Responses HTTP rejection and disconnect are never classified as locally unsent",{timeout:5000},async()=>{
 const calls:string[]=[];
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  calls.push(req.url??"");
  if(req.url==="/disconnect/responses")req.socket.destroy();
  else res.writeHead(429).end();
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const {port}=upstream.address() as {port:number};
 const config={executor:"codex",provider:"deepseek",model:"deepseek-flash"} as const;
 const model:RuntimeModel={modelServiceId:"fixture",serviceLabel:"Fixture",modelId:"personal-fixture",protocol:"responses",
  capabilities:["structured-text"],endpoint:`http://127.0.0.1:${port}/v1`,credentialEnv:"FIXTURE_TOKEN",token:"CONTROLLED_KEY",
  revision:"fixture",personal:true,allowedLocal:true};
 const execute=createModelExecutor();
 const run=(directModel:RuntimeModel)=>execute(config,"safe fixed text",AbortSignal.timeout(3000),{directModel});
 try{
  await assert.rejects(run(model),error=>error instanceof ExecutorFailure&&error.diagnostic.kind==="rate-limit");
  await assert.rejects(run({...model,endpoint:`http://127.0.0.1:${port}/disconnect`}),
   error=>error instanceof ExecutorFailure&&error.diagnostic.kind==="network");
  await assert.rejects(run({...model,allowedLocal:false}),
   error=>error instanceof ModelRequestNotSent&&error.reason==="preparation");
  await assert.rejects(run({...model,token:undefined}),
   error=>error instanceof ModelRequestNotSent&&error.reason==="configuration");
  assert.deepEqual(calls,["/v1/responses","/disconnect/responses"]);
 }finally{
  upstream.closeAllConnections();
  await new Promise<void>(resolve=>upstream.close(()=>resolve()));
 }
});

test("personal Responses before-send failure preserves the unsent receipt and never enters transport",async()=>{
 const model:RuntimeModel={modelServiceId:"fixture",serviceLabel:"Fixture",modelId:"personal-fixture",protocol:"responses",
  capabilities:["structured-text"],endpoint:"http://127.0.0.1:1/v1",credentialEnv:"FIXTURE_TOKEN",revision:"fixture",personal:true,allowedLocal:false};
 let entered=0;const deliveries:unknown[]=[];
 const reserveRequest:import("./runtime-model-budget").ReserveModelRequest=async()=>({recordUsage:async()=>{},
  recordHttpDelivery:async fact=>{deliveries.push(fact);}});
 await assert.rejects(runFlashApi("fixed input","FIXTURE_TOKEN",AbortSignal.timeout(1500),{model,reserveRequest,onTransportEntered:()=>{entered++;}}),
  error=>error instanceof ModelRequestNotSent&&error.stage==="configured-provider-before-send");
 assert.equal(entered,0);
 assert.deepEqual(deliveries,[{state:"not-sent"}]);
});

const deliveryDatabase=process.env.ONEEARTH_MODEL_REQUEST_DELIVERY_TEST_DATABASE_URL;
test("direct Responses accounting retains HTTP 429, interrupted response and actual returned usage separately",{skip:!deliveryDatabase,timeout:10000},async t=>{
 assert.ok(deliveryDatabase);
 const database=new URL(deliveryDatabase);
 assert.equal(database.hostname,"127.0.0.1");
 assert.ok(database.port);
 assert.match(database.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const pool=new Pool({connectionString:deliveryDatabase});
 let release:undefined|(()=>Promise<void>);
 t.after(async()=>{try{await release?.();}finally{await pool.end();}});
 const capacity=await createRuntimeModelCapacity(pool),runId=randomUUID();
 const lease=await capacity.acquire("foreground",runId);
 release=lease.release;
 const requests:string[]=[];
 const frame=(value:unknown)=>"data: "+JSON.stringify(value)+"\n\n";
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  requests.push(req.url??"");
  if(req.url==="/rejected/responses"){res.writeHead(429).end();return;}
  if(req.url==="/no-response/responses"){req.socket.destroy();return;}
  res.writeHead(200,{"content-type":"text/event-stream"});
  const text=frame({type:"response.output_text.delta",sequence_number:0,item_id:"fixture",output_index:0,content_index:0,delta:"原答复"});
  if(req.url==="/interrupted/responses"){res.write(text,()=>setTimeout(()=>res.destroy(),20));return;}
  res.end(text+frame({type:"response.completed",sequence_number:1,response:{status:"completed",usage:{input_tokens:9,output_tokens:3,total_tokens:12}}}));
 });
 const portHint=Number(process.env.ONEEARTH_MODEL_REQUEST_DELIVERY_TEST_PORT??0);
 await new Promise<void>((resolve,reject)=>{upstream.once("error",reject);upstream.listen(portHint,"127.0.0.1",resolve);});
 t.after(async()=>{
  upstream.closeAllConnections();
  await new Promise<void>(resolve=>upstream.close(()=>resolve()));
 });
 const {port}=upstream.address() as {port:number};
 const model:RuntimeModel={modelServiceId:"fixture",serviceLabel:"Fixture",modelId:"personal-fixture",protocol:"responses",
  capabilities:["structured-text"],endpoint:"",credentialEnv:"FIXTURE_TOKEN",revision:"fixture",personal:true,allowedLocal:true};
 const run=(path:string,allowedLocal=true)=>runFlashApi("safe fixed text","CONTROLLED_KEY",AbortSignal.timeout(3000),{
  model:{...model,allowedLocal,endpoint:`http://127.0.0.1:${port}/${path}`},reserveRequest:lease.reserveRequest,
 });
 for(const [path,kind] of [["rejected","rate-limit"],["interrupted","network"],["no-response","network"]] as const)
  await assert.rejects(run(path),error=>error instanceof ExecutorFailure&&error.diagnostic.kind===kind);
 assert.equal(await run("completed"),"原答复");
 await assert.rejects(run("local-refusal",false),error=>error instanceof ModelRequestNotSent&&error.stage==="configured-provider-before-send");
 assert.deepEqual(requests,["/rejected/responses","/interrupted/responses","/no-response/responses","/completed/responses"]);
 const {rows}=await pool.query(`SELECT ordinal,http_delivery,provider_input_tokens,provider_output_tokens
  FROM runtime_model_request_receipts WHERE task_id=$1 ORDER BY ordinal`,[runId]);
 assert.deepEqual(rows.map(row=>row.http_delivery),[
  {state:"http-response",status:429,outcome:"rejected"},
  {state:"http-response",status:200,outcome:"incomplete"},
  {state:"unconfirmed"},
  {state:"http-response",status:200,outcome:"completed"},
  {state:"not-sent"},
 ]);
 assert.deepEqual(rows.map(row=>[row.ordinal,row.provider_input_tokens,row.provider_output_tokens]),
  [[1,null,null],[2,null,null],[3,null,null],[4,"9","3"],[5,null,null]]);

 const controller=new AbortController(),abortedRunId=randomUUID();
 const previousDatabase=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 const query=Pool.prototype.query;
 const race=t.mock.method(Pool.prototype,"query",async function(this:Pool,...args:unknown[]){
  const result=await Reflect.apply(query,this,args);
  if(typeof args[0]==="string"&&args[0].includes("INSERT INTO runtime_model_request_receipts")&&Array.isArray(args[1])&&args[1][0]===abortedRunId)controller.abort();
  return result;
 });
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=deliveryDatabase;
 const tasks=openTaskStore(":memory:");
 try{
  await assert.rejects(modelExecutionContext.run({role:"foreground",taskId:abortedRunId,tasks},()=>
   createModelExecutor()({executor:"codex",provider:"deepseek",model:"deepseek-flash"},"safe fixed text",controller.signal,
    {directModel:{...model,token:"CONTROLLED_KEY",endpoint:`http://127.0.0.1:${port}/aborted`}})),
   error=>error instanceof ModelRequestNotSent&&error.stage==="flash-api-before-transport-aborted");
 }finally{
  race.mock.restore();
  tasks.close();
  await closeRuntimeModelCapacity();
  if(previousDatabase===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previousDatabase;
 }
 assert.equal(controller.signal.aborted,true);
 assert.equal(requests.length,4);
 const abortedRows=(await pool.query(`SELECT http_delivery,provider_input_tokens,provider_output_tokens
  FROM runtime_model_request_receipts WHERE task_id=$1`,[abortedRunId])).rows;
 assert.deepEqual(abortedRows,[{http_delivery:{state:"not-sent"},provider_input_tokens:null,provider_output_tokens:null}]);
});
