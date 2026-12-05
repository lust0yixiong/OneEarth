import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {nativeProviderBridge,compactNativeHistory,NativeBudgetRejected} from "./provider-bridge";
import type {RuntimeModel} from "../runtime-model-catalog";
test("native wire compacts only older original-session contexts using verified summaries",()=>{
 const old={session:{sessionId:"original"},phase:1,query:"question",receipts:[{operationId:"old-op",result:{full:"large-original-receipt"}}]},current={session:{sessionId:"original"},phase:2,receipts:[{operationId:"current-op",stepId:"current-step",result:{full:"complete-current-receipt"}}]},foreign={...old,session:{sessionId:"foreign"}},summary={phase:1,decisionSummary:{kind:"operations"},receiptSummaries:[{operationId:"old-op",stepId:"old-step",originalReference:{operationId:"old-op"}}]};
 const value={input:[{output:JSON.stringify({oneearthContinuation:old})},{output:JSON.stringify({oneearthContinuation:current})},{text:JSON.stringify(foreign)},{output:JSON.stringify({phase:1,receipts:old.receipts})}]},projected=compactNativeHistory(value,{...current,prior:[summary]},[{phase:1,input:old}]) as typeof value;
 assert.deepEqual(JSON.parse(projected.input[0].output!).oneearthVerifiedPhaseSummary,summary);assert.equal(projected.input[0].output!.includes("large-original-receipt"),false);assert.equal(projected.input[1].output,value.input[1].output);assert.equal(projected.input[2].text,value.input[2].text);
 assert.equal(projected.input[3].output,value.input[3].output,"current on-demand read of an older receipt remains full");assert.deepEqual(compactNativeHistory(value,{...current,prior:[summary]},[{phase:1,input:{...old,query:"different witness"}}]),value,"unmatched historical payload is never rewritten");
});

test("provider bridge pins model, strips native paths and builtins, counts actual requests and preserves usage",async()=>{
 const calls:any[]=[],upstream=createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);calls.push({body:JSON.parse(Buffer.concat(chunks).toString()),authorization:req.headers.authorization});res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"response",status:"completed",output:[],usage:{input_tokens:19,output_tokens:7,total_tokens:26}}));});
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));const address=upstream.address() as {port:number};
 const directory=mkdtempSync(join(tmpdir(),"native-bridge-protocol-")),config={protocol:"responses",modelId:"pinned",endpoint:`http://127.0.0.1:${address.port}/v1`,token:"literal-controlled-server-token"} as RuntimeModel,recorded:any[]=[];
 const bridge=await nativeProviderBridge(config,directory,new AbortController().signal,async body=>{recorded.push({bytes:body.length});return {async recordUsage(usage){recorded.at(-1).usage=usage;}};},["find_materials"]);
 const post=(body:unknown)=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token,"content-type":"application/json"},body:JSON.stringify(body)});
 try{
  assert.equal((await post({model:"pinned",tool_choice:{type:"web_search"}})).status,400);
  assert.equal((await post({model:"other"})).status,400);assert.equal(calls.length,0);assert.equal(recorded.length,0);
  const answer=await post({model:"pinned",input:[{type:"message",role:"user",content:[{type:"input_text",text:"cwd=/private/tmp/native-private/workspace and use the receipt"}]}],tools:[{type:"function",name:"shell"},{type:"function",name:"mcp__oneearth__find_materials"}]});assert.equal(answer.status,200);await answer.text();
  assert.equal(calls.length,1);assert.equal(calls[0].authorization,"Bearer literal-controlled-server-token");assert.deepEqual(calls[0].body.tools.map((t:any)=>t.name),["mcp__oneearth__find_materials"]);assert.equal(JSON.stringify(calls[0].body).includes("/private/tmp"),false);assert.equal(JSON.stringify(calls[0].body).includes(bridge.token),false);
  assert.equal(bridge.observations.length,1);assert.equal(bridge.observations[0].inputTokens,19);assert.equal(bridge.observations[0].outputTokens,7);assert.deepEqual(recorded[0].usage,{inputTokens:19,outputTokens:7});
 }finally{await bridge.close();upstream.closeAllConnections();await new Promise<void>(resolve=>upstream.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});
test("provider bridge rejects ungranted tool output before native execution and never retries unknown supplier output",async()=>{
 let calls=0;const upstream=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"response",status:"completed",output:[{type:"function_call",name:"shell",call_id:"forbidden",arguments:"{}"}]}));});
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));const address=upstream.address() as {port:number},directory=mkdtempSync(join(tmpdir(),"native-bridge-reject-"));
 const bridge=await nativeProviderBridge({protocol:"responses",modelId:"pinned",endpoint:`http://127.0.0.1:${address.port}/v1`,token:"literal-controlled-server-token"} as RuntimeModel,directory,new AbortController().signal,undefined,["find_materials"]);
 try{
  const invoke=()=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token,"content-type":"application/json"},body:JSON.stringify({model:"pinned",tools:[{type:"function",name:"mcp__oneearth__find_materials"}]})});
  assert.equal((await invoke()).status,502);assert.equal(bridge.observations[0].outcome,"unknown");assert.equal((await invoke()).status,400);assert.equal(calls,1);assert.equal(bridge.observations[0].inputTokens,undefined);
 }finally{await bridge.close();upstream.closeAllConnections();await new Promise<void>(resolve=>upstream.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});

test("vendored OpenScience conversion preserves allowed namespaced tool identities and rejects ungranted functions",async()=>{
 const forwarded:any[]=[];
 let allowed=true;
 const upstream=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  forwarded.push({route:req.url,request:JSON.parse(Buffer.concat(chunks).toString())});
  const target=allowed?"oneearth__find_materials":"shell";
  res.setHeader("content-type","application/json");
  res.end(JSON.stringify({id:"chatcmpl-fixture",model:"user-glm",choices:[{finish_reason:"tool_calls",message:{role:"assistant",
   tool_calls:[{id:"call_original",type:"function",function:{name:target,arguments:'{"query":"sample"}'}}]}}],usage:{prompt_tokens:20,completion_tokens:4}}));
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const {port}=upstream.address() as {port:number};
 const directory=mkdtempSync(join(tmpdir(),"native-openscience-bridge-"));
 const model={protocol:"chat-completions",modelId:"user-glm",endpoint:`http://127.0.0.1:${port}/api/paas/v4`,
  token:"fixture-server-token",personal:true,allowedLocal:true} as RuntimeModel;
 const bridge=await nativeProviderBridge(model,directory,new AbortController().signal,undefined,["find_materials"]);
 try{
  const post=()=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token,"content-type":"application/json"},
   body:JSON.stringify({model:model.modelId,stream:false,input:"sample",tools:[{type:"namespace",name:"oneearth",
    tools:[{type:"function",name:"find_materials",parameters:{type:"object"}}]},{type:"function",name:"shell"}]})});
  const result=await post();
  assert.equal(result.status,200);
  const value=await result.json();
  assert.deepEqual(value.output.find((item:any)=>item.type==="function_call"),
   {...value.output.find((item:any)=>item.type==="function_call"),namespace:"oneearth",name:"find_materials",call_id:"call_original"});
  assert.equal(forwarded[0].route,"/api/paas/v4/chat/completions");
  assert.deepEqual(forwarded[0].request.tools.map((tool:any)=>tool.function.name),["oneearth__find_materials"]);
  assert.equal(bridge.observations[0].inputTokens,20);
  allowed=false;
  assert.equal((await post()).status,502);
  assert.equal((await post()).status,400);
  assert.equal(forwarded.length,2);
 }finally{await bridge.close();upstream.closeAllConnections();await new Promise<void>(resolve=>upstream.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});

test("native bridge rejects overlapping requests before reserving and blocks retries after supplier failure",{timeout:5000},async()=>{
 let calls=0,reservations=0;
 let markReserved!:()=>void,releaseReservation!:()=>void;
 const firstReservation=new Promise<void>(resolve=>{markReserved=resolve;});
 const reservationGate=new Promise<void>(resolve=>{releaseReservation=resolve;});
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  calls++;
  res.writeHead(503,{"content-type":"application/json"}).end('{"error":"fixed failure"}');
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const {port}=upstream.address() as {port:number};
 const directory=mkdtempSync(join(tmpdir(),"native-bridge-inflight-"));
 const bridge=await nativeProviderBridge({protocol:"responses",modelId:"pinned",endpoint:`http://127.0.0.1:${port}/v1`} as RuntimeModel,
  directory,new AbortController().signal,async()=>{
   if(++reservations===1){
    markReserved();
    await reservationGate;
   }
   return undefined;
  });
 const post=()=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token},
  body:JSON.stringify({model:"pinned",input:"fixed input"})});
 const original=post();
 try{
  await firstReservation;
  const overlapping=await post();
  releaseReservation();
  const failed=await original;
  assert.equal(overlapping.status,400);
  assert.equal(failed.status,503);
  assert.equal((await post()).status,400);
  assert.equal(calls,1);
  assert.equal(reservations,1);
  assert.equal(bridge.observations.length,1);
  assert.equal(bridge.observations[0].status,503);
 }finally{
  releaseReservation();
  await original.catch(()=>{});
  await bridge.close();
  upstream.closeAllConnections();
  await new Promise<void>(resolve=>upstream.close(()=>resolve()));
  rmSync(directory,{recursive:true,force:true});
 }
});

test("native bridge can proceed after a local budget refusal and after a successful request",async()=>{
 let calls=0,reservations=0;
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  calls++;
  res.writeHead(200,{"content-type":"application/json"}).end('{"object":"response","status":"completed","output":[]}');
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const {port}=upstream.address() as {port:number};
 const directory=mkdtempSync(join(tmpdir(),"native-bridge-budget-"));
 const bridge=await nativeProviderBridge({protocol:"responses",modelId:"pinned",endpoint:`http://127.0.0.1:${port}/v1`} as RuntimeModel,
  directory,new AbortController().signal,async()=>{
   if(++reservations===1)throw new NativeBudgetRejected();
   return undefined;
  });
 const post=()=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token},
  body:JSON.stringify({model:"pinned",input:"fixed input"})});
 try{
  assert.equal((await post()).status,400);
  assert.equal(calls,0);
  assert.equal(bridge.observations.length,0);
  assert.equal(bridge.blockedBudgetRequests,1);
  assert.equal((await post()).status,200);
  assert.equal((await post()).status,200);
  assert.equal(calls,2);
  assert.equal(reservations,3);
  assert.deepEqual(bridge.observations.map(({ordinal,outcome})=>({ordinal,outcome})),
   [{ordinal:1,outcome:"complete"},{ordinal:2,outcome:"complete"}]);
 }finally{
  await bridge.close();
  upstream.closeAllConnections();
  await new Promise<void>(resolve=>upstream.close(()=>resolve()));
  rmSync(directory,{recursive:true,force:true});
 }
});

test("personal native bridges require confirmed protocol completion before another supplier request",async t=>{
 const sse=(type:string,data:unknown)=>`event: ${type}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`;
 const usage={input_tokens:2,output_tokens:3};
 const responseSuccess={object:"response",status:"completed",output:[{type:"message",id:"msg_response",role:"assistant",content:[{type:"output_text",text:"literal response.failed"}]}],usage};
 const completed={type:"response.completed",response:responseSuccess};
 const failed={type:"response.failed",response:{...responseSuccess,status:"failed",error:{code:"server_error",message:"fixed failure"}}};
 const messageStart={type:"message_start",message:{id:"msg_fixture",role:"assistant",type:"message",stop_reason:null,usage:{input_tokens:2}}};
 const messageDelta={type:"message_delta",delta:{stop_reason:"end_turn"},usage:{output_tokens:3}};
 const messageStop={type:"message_stop"};
 const messageError={type:"error",error:{type:"overloaded_error",message:"fixed failure"}};
 const rows=[
  {protocol:"responses",name:"typed failure",wire:sse(failed.type,failed),success:false,usage:true},
  {protocol:"responses",name:"incomplete",wire:sse("response.incomplete",{type:"response.incomplete",response:{status:"incomplete"}}),success:false},
  {protocol:"responses",name:"no terminal",wire:sse("response.output_text.done",{type:"response.output_text.done",text:"literal response.completed"}),success:false},
  {protocol:"responses",name:"success followed by error",wire:sse(completed.type,completed)+sse("error",{type:"error",code:"server_error"}),success:false,usage:true},
  {protocol:"responses",name:"stream success",wire:`data:${JSON.stringify(completed)}\n\n`,success:true,usage:true},
  {protocol:"responses",name:"JSON success",wire:JSON.stringify(responseSuccess),success:true,json:true,usage:true},
  {protocol:"messages",name:"typed error",wire:sse(messageStart.type,messageStart)+sse(messageError.type,messageError),success:false},
  {protocol:"messages",name:"closed before stop",wire:sse(messageStart.type,messageStart)+sse(messageDelta.type,messageDelta),success:false,usage:true},
  {protocol:"messages",name:"unfinished stop frame",wire:sse(messageStart.type,messageStart)+sse(messageDelta.type,messageDelta)+sse(messageStop.type,messageStop).slice(0,-2),success:false,usage:true},
  {protocol:"messages",name:"stream success",wire:sse(messageStart.type,messageStart)+sse("content_block_start",{type:"content_block_start",index:0,content_block:{type:"text",text:""}})+sse("content_block_delta",{type:"content_block_delta",index:0,delta:{type:"text_delta",text:"literal overloaded_error"}})+sse("content_block_stop",{type:"content_block_stop",index:0})+sse(messageDelta.type,messageDelta)+sse(messageStop.type,messageStop),success:true,usage:true},
  {protocol:"messages",name:"JSON success",wire:JSON.stringify({id:"msg_fixture",role:"assistant",type:"message",stop_reason:"end_turn",content:[],usage}),success:true,json:true,usage:true},
  {protocol:"messages",name:"JSON error",wire:JSON.stringify(messageError),success:false,json:true},
 ] as const;
 let calls=0,contentType="",wire="";
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  calls++;
  res.writeHead(200,{"content-type":contentType}).end(wire);
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const {port}=upstream.address() as {port:number};
 try{
  for(const fixture of rows)await t.test(fixture.protocol+" "+fixture.name,async()=>{
   const directory=mkdtempSync(join(tmpdir(),"native-terminal-"));
   const priorCalls=calls,recorded:Array<{inputTokens:number;outputTokens:number}>=[];
   wire=fixture.wire;
   contentType="json" in fixture?"application/json":"text/event-stream";
   const bridge=await nativeProviderBridge({protocol:fixture.protocol,modelId:"pinned",endpoint:`http://127.0.0.1:${port}`,
    personal:true,allowedLocal:true} as RuntimeModel,directory,new AbortController().signal,async()=>({
     async recordUsage(value){recorded.push(value);}
    }));
   const path=fixture.protocol==="messages"?"/v1/messages":"/responses";
   const request=()=>fetch(bridge.endpoint+path,{method:"POST",headers:{authorization:"Bearer "+bridge.token},body:JSON.stringify({model:"pinned"})});
   try{
    const first=await request();
    assert.equal(first.status,fixture.success?200:502);
    const delivered=await first.text();
    if(fixture.success)assert.ok(delivered.includes(fixture.protocol==="responses"?"completed":"stop_reason"));
    else assert.equal(delivered,"");
    assert.deepEqual({status:(await request()).status,calls:calls-priorCalls,outcome:bridge.observations[0].outcome},
     {status:fixture.success?200:400,calls:fixture.success?2:1,outcome:fixture.success?"complete":"unknown"});
    if("usage" in fixture)assert.deepEqual(recorded[0],{inputTokens:2,outputTokens:3});
   }finally{
    await bridge.close();
    rmSync(directory,{recursive:true,force:true});
   }
  });
 }finally{
  upstream.closeAllConnections();
  await new Promise<void>(resolve=>upstream.close(()=>resolve()));
 }
});
test("converted incomplete Chat replies block native delivery and a second dispatch",async t=>{
 let calls=0;
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  calls++;
  res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({choices:[{message:{content:"partial"},finish_reason:"length"}]}));
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 t.after(()=>{upstream.closeAllConnections();upstream.close();});
 const directory=mkdtempSync(join(tmpdir(),"native-converted-stop-"));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const model={protocol:"chat-completions",modelId:"pinned",endpoint:"http://127.0.0.1:"+(upstream.address() as {port:number}).port} as RuntimeModel;
 const bridge=await nativeProviderBridge(model,directory,new AbortController().signal);
 t.after(()=>bridge.close());
 const post=()=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token},body:JSON.stringify({model:"pinned",stream:false,input:"sample"})});
 const reply=await post();
 assert.equal(reply.status,502);assert.equal(await reply.text(),"");
 assert.equal((await post()).status,400);assert.equal(calls,1);assert.equal(bridge.observations[0].outcome,"unknown");
});
