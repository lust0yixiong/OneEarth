import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {nativeProviderBridge,compactNativeHistory} from "./provider-bridge";
import type {RuntimeModel} from "../runtime-model-catalog";
test("native wire compacts only older original-session contexts using verified summaries",()=>{
 const old={session:{sessionId:"original"},phase:1,query:"question",receipts:[{operationId:"old-op",result:{full:"large-original-receipt"}}]},current={session:{sessionId:"original"},phase:2,receipts:[{operationId:"current-op",stepId:"current-step",result:{full:"complete-current-receipt"}}]},foreign={...old,session:{sessionId:"foreign"}},summary={phase:1,decisionSummary:{kind:"operations"},receiptSummaries:[{operationId:"old-op",stepId:"old-step",originalReference:{operationId:"old-op"}}]};
 const value={input:[{output:JSON.stringify({oneearthContinuation:old})},{output:JSON.stringify({oneearthContinuation:current})},{text:JSON.stringify(foreign)},{output:JSON.stringify({phase:1,receipts:old.receipts})}]},projected=compactNativeHistory(value,{...current,prior:[summary]},[{phase:1,input:old}]) as typeof value;
 assert.deepEqual(JSON.parse(projected.input[0].output!).oneearthVerifiedPhaseSummary,summary);assert.equal(projected.input[0].output!.includes("large-original-receipt"),false);assert.equal(projected.input[1].output,value.input[1].output);assert.equal(projected.input[2].text,value.input[2].text);
 assert.equal(projected.input[3].output,value.input[3].output,"current on-demand read of an older receipt remains full");assert.deepEqual(compactNativeHistory(value,{...current,prior:[summary]},[{phase:1,input:{...old,query:"different witness"}}]),value,"unmatched historical payload is never rewritten");
});

test("provider bridge pins model, strips native paths and builtins, counts actual requests and preserves usage",async()=>{
 const calls:any[]=[],upstream=createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);calls.push({body:JSON.parse(Buffer.concat(chunks).toString()),authorization:req.headers.authorization});res.setHeader("content-type","application/json");res.end(JSON.stringify({output:[],usage:{input_tokens:19,output_tokens:7,total_tokens:26}}));});
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));const address=upstream.address() as {port:number};
 const directory=mkdtempSync(join(tmpdir(),"native-bridge-protocol-")),config={protocol:"responses",modelId:"pinned",endpoint:`http://127.0.0.1:${address.port}/v1`,token:"literal-controlled-server-token"} as RuntimeModel,recorded:any[]=[];
 const bridge=await nativeProviderBridge(config,directory,new AbortController().signal,async body=>{recorded.push({bytes:body.length});return {async recordUsage(usage){recorded.at(-1).usage=usage;}};},["find_materials"]);
 const post=(body:unknown)=>fetch(bridge.endpoint+"/responses",{method:"POST",headers:{authorization:"Bearer "+bridge.token,"content-type":"application/json"},body:JSON.stringify(body)});
 try{
  assert.equal((await post({model:"other"})).status,400);assert.equal(calls.length,0);assert.equal(recorded.length,0);
  const answer=await post({model:"pinned",input:[{type:"message",role:"user",content:[{type:"input_text",text:"cwd=/private/tmp/native-private/workspace and use the receipt"}]}],tools:[{type:"function",name:"shell"},{type:"function",name:"mcp__oneearth__find_materials"}]});assert.equal(answer.status,200);await answer.text();
  assert.equal(calls.length,1);assert.equal(calls[0].authorization,"Bearer literal-controlled-server-token");assert.deepEqual(calls[0].body.tools.map((t:any)=>t.name),["mcp__oneearth__find_materials"]);assert.equal(JSON.stringify(calls[0].body).includes("/private/tmp"),false);assert.equal(JSON.stringify(calls[0].body).includes(bridge.token),false);
  assert.equal(bridge.observations.length,1);assert.equal(bridge.observations[0].inputTokens,19);assert.equal(bridge.observations[0].outputTokens,7);assert.deepEqual(recorded[0].usage,{inputTokens:19,outputTokens:7});
 }finally{await bridge.close();upstream.closeAllConnections();await new Promise<void>(resolve=>upstream.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});
test("provider bridge rejects ungranted tool output before native execution and never retries unknown supplier output",async()=>{
 let calls=0;const upstream=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.setHeader("content-type","application/json");res.end(JSON.stringify({output:[{type:"function_call",name:"shell",call_id:"forbidden",arguments:"{}"}]}));});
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
