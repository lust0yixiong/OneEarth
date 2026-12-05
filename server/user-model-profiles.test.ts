import test from "node:test";
import assert from "node:assert/strict";
import {createServer,type Server} from "node:http";
import {createServer as tcpServer} from "node:net";
import {nativeProviderBridge} from "./native-executors/provider-bridge";
import express from "express";
import {mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {modelProfileAccessHeader,readModelProfileDraft,savedMessagesAuth,type ModelProfileDraft} from "../src/domain/user-model-profile";
import {userModelProfiles} from "./user-model-profiles";
import {approvedLanModelBase,configuredProviderRequest,sendProviderBody,providerProbe,modelConnectionPolicy,modelEndpointFromBase} from "./user-model-transport";
import {acceptsRuntimeModel,createRuntimeModelCatalog,loadRuntimeModelCatalog,type RuntimeModel} from "./runtime-model-catalog";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {userModelProfileRoutes} from "./user-model-profile-routes";

const draft:ModelProfileDraft={label:"独立模型服务",baseUrl:"https://models.example/api/paas/v4",modelId:"glm-user-name",protocol:"chat-completions",apiKey:"fixture-gateway-key"};
test("model service credentials and revisions are bound to the original owner and endpoint",t=>{
 const root=mkdtempSync(join(tmpdir(),"oneearth-model-profile-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const owner="a".repeat(64),other="b".repeat(64),store=userModelProfiles(root);
 const first=store.save(draft,owner,false);
 assert.equal(first.hasKey,true);
 assert.equal(store.authorize(first.id,owner),true);
 assert.equal(store.authorize(first.id,other),false);
 assert.equal(store.authorize(first.id,undefined),false);
 assert.equal(store.credentials({...draft,previousId:first.id,apiKey:undefined},owner),draft.apiKey);
 assert.equal(store.credentials({...draft,baseUrl:"https://another.example/v1",previousId:first.id,apiKey:undefined},owner),undefined);
 assert.equal(store.credentials({...draft,baseUrl:"https://models.example/unrelated",previousId:first.id,apiKey:undefined},owner),undefined);
 assert.equal(store.credentials({...draft,baseUrl:draft.baseUrl+"/",previousId:first.id,apiKey:undefined},owner),draft.apiKey);
 assert.throws(()=>store.credentials({...draft,previousId:first.id,apiKey:undefined},other),{code:"MODEL_PROFILE_UNKNOWN"});
 const second=store.save({...draft,modelId:"second-user-model",previousId:first.id,apiKey:undefined},owner,false);
 assert.notEqual(second.id,first.id);
 const catalog=loadRuntimeModelCatalog({},userModelProfiles(root));
 assert.equal(catalog.get(first.id,draft.modelId)?.token,draft.apiKey);
 assert.equal(catalog.get(first.id,second.modelId),undefined);
 const model=catalog.get(second.id,second.modelId)!;
 assert.equal(model.revision,second.id);
 assert.equal(acceptsRuntimeModel({protocol:"responses",capability:"tool-calling"},model),true);
 assert.equal(acceptsRuntimeModel({protocol:"messages",capability:"tool-calling"},model),false);
 const files=join(root,"user-model-profiles");
 for(const name of readdirSync(files))assert.ok(!readFileSync(join(files,name)).includes(draft.apiKey!));
});
test("provider endpoints preserve a custom path and reject unauthorised private connections",()=>{
 const local={...draft,baseUrl:"http://127.0.0.1:8317/v1"};
 assert.equal(modelEndpointFromBase(draft.baseUrl,draft.protocol).href,"https://models.example/api/paas/v4/chat/completions");
 assert.equal(modelEndpointFromBase("https://models.example/anthropic/v1/messages","messages").href,"https://models.example/anthropic/v1/messages");
 assert.equal(modelEndpointFromBase("https://models.example/v1/responses","responses").href,"https://models.example/v1/responses");
 assert.equal(modelConnectionPolicy(draft,draft.apiKey,false),false);
 assert.throws(()=>modelConnectionPolicy(draft,undefined,false),{code:"MODEL_KEY_REQUIRED"});
 assert.throws(()=>modelConnectionPolicy(local,undefined,false),{code:"MODEL_LOCAL_SERVICE_UNAPPROVED"});
 assert.equal(modelConnectionPolicy(local,undefined,true),true);
 for(const baseUrl of ["https://192.168.0.2/v1","https://169.254.169.254/","https://[::ffff:127.0.0.1]/v1"])
  assert.throws(()=>modelConnectionPolicy({...draft,baseUrl},draft.apiKey,false),{code:"MODEL_ADDRESS_BLOCKED"});
 assert.equal(readModelProfileDraft({...draft,baseUrl:"https://key@models.example/v1"}),undefined);
 assert.equal(readModelProfileDraft({...draft,baseUrl:"https://models.example/v1?secret=1"}),undefined);
});

test("profile test and admission agree on the built-in key requirement without changing inventory storage",async t=>{
 const root=mkdtempSync(join(tmpdir(),"oneearth-model-profile-ready-"));
 const store=userModelProfiles(root),owner="a".repeat(64),calls:string[]=[];
 const servers:Server[]=[];
 t.after(async()=>{
  for(const server of servers.reverse()){
   server.closeAllConnections();
   await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
  rmSync(root,{recursive:true,force:true});
 });
 async function listen(server:Server){
  servers.push(server);
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  return "http://127.0.0.1:"+(server.address() as {port:number}).port;
 }
 const upstream=await listen(createServer(async(req,res)=>{
  for await(const _ of req){}
  calls.push(req.headers.authorization??"anonymous");
  res.writeHead(200,{"Content-Type":"application/json"}).end('{"output":[{"type":"message"}]}');
 }));
 const model:RuntimeModel={...loadRuntimeModelCatalog({}).models[0],endpoint:upstream+"/v1"};
 const catalog=createRuntimeModelCatalog([model],store);
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(undefined,catalog),catalog);
 const app=express().use("/api/runtime/model-profiles",userModelProfileRoutes(store,[model]));
 const api=await listen(createServer(app));
 const profile:ModelProfileDraft={...draft,baseUrl:model.endpoint,protocol:"responses",apiKey:undefined};
 async function post(action:"test"|"save",executor:string,input=profile){
  const response=await fetch(api+"/api/runtime/model-profiles/"+action,{method:"POST",
   headers:{"Content-Type":"application/json",[modelProfileAccessHeader]:owner},body:JSON.stringify({executor,profile:input})});
  return {status:response.status,body:await response.json()};
 }
 const result=await post("test","oneearth");
 assert.equal(result.status,422);
 assert.equal(result.body.code,"EXECUTOR_ADAPTER_UNAVAILABLE");
 assert.equal(calls.length,0);
 const saved=await post("save","oneearth");
 assert.equal(saved.status,200);
 assert.equal(saved.body.profile.hasKey,false);
 const select=(serviceId:string)=>({executorId:"oneearth" as const,modelServiceId:serviceId,modelId:profile.modelId});
 assert.throws(()=>registry.configForSelection(select(saved.body.profile.id),owner),
  {code:result.body.code,message:result.body.error});
 assert.equal((await post("test","codex")).status,200);
 assert.equal((await post("test","claude")).body.code,"MODEL_PROTOCOL_UNAVAILABLE");
 assert.equal((await post("save","claude")).status,200);
 assert.equal((await post("test","oneearth",{...profile,apiKey:"FIXTURE_KEY"})).status,200);
 const keyed=await post("save","oneearth",{...profile,apiKey:"FIXTURE_KEY"});
 const chosen=registry.configForSelection(select(keyed.body.profile.id),owner);
 assert.equal(chosen.adapterId,"flash-structured");
 assert.equal(chosen.modelServiceId,keyed.body.profile.id);
 assert.deepEqual(calls,["anonymous","Bearer FIXTURE_KEY"]);
});

test("personal LAN authorization requires the exact configured base and the selected scheme",t=>{
 const https={...draft,baseUrl:"https://10.15.48.143:8443/v1",lanAccess:"https" as const};
 const http={...draft,baseUrl:"http://10.15.48.143:8080/v1",lanAccess:"http" as const};
 const previous=process.env.ONEEARTH_MODEL_LAN_BASE_URLS;
 t.after(()=>{
  if(previous===undefined)delete process.env.ONEEARTH_MODEL_LAN_BASE_URLS;
  else process.env.ONEEARTH_MODEL_LAN_BASE_URLS=previous;
 });
 process.env.ONEEARTH_MODEL_LAN_BASE_URLS=https.baseUrl+"/,"+http.baseUrl;
 for(const profile of [https,http]){
  assert.equal(readModelProfileDraft(profile)?.lanAccess,profile.lanAccess);
  assert.equal(modelConnectionPolicy(profile,profile.apiKey,false),true);
  assert.throws(()=>modelConnectionPolicy({...profile,baseUrl:profile.baseUrl+"/other"},profile.apiKey,false),{code:"MODEL_LAN_SERVICE_UNAPPROVED"});
 }
 assert.throws(()=>modelConnectionPolicy({...https,lanAccess:undefined},https.apiKey,false),{code:"MODEL_ADDRESS_BLOCKED"});
 assert.throws(()=>modelConnectionPolicy({...http,lanAccess:undefined},http.apiKey,false),{code:"MODEL_URL_SCHEME"});
 assert.throws(()=>modelConnectionPolicy({...https,lanAccess:"http"},https.apiKey,false),{code:"MODEL_LAN_SERVICE_UNAPPROVED"});
 assert.throws(()=>modelConnectionPolicy(https,undefined,false),{code:"MODEL_KEY_REQUIRED"});
 const metadata={baseUrl:"http://169.254.169.254/v1",lanAccess:"http" as const};
 assert.equal(approvedLanModelBase(metadata,metadata.baseUrl),false);
 assert.throws(()=>configuredProviderRequest(new URL(metadata.baseUrl),{},true,true,()=>{}),{code:"MODEL_ADDRESS_BLOCKED"});

 const root=mkdtempSync(join(tmpdir(),"oneearth-lan-model-profile-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const store=userModelProfiles(root),owner="a".repeat(64);
 const profile=store.save(https,owner,true);
 assert.equal(profile.lanAccess,"https");
 assert.equal(userModelProfiles(root).get(profile.id,profile.modelId)?.allowedLocal,true);
 process.env.ONEEARTH_MODEL_LAN_BASE_URLS=http.baseUrl;
 assert.equal(userModelProfiles(root).get(profile.id,profile.modelId),undefined);
});

test("Messages auth choices are identical in the profile probe and native bridge",async t=>{
 const seen:Array<[string|undefined,string|string[]|undefined]>=[];
 const upstream=createServer(async(req,res)=>{
  for await(const _ of req){}
  seen.push([req.headers.authorization,req.headers["x-api-key"]]);
  res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({id:"msg_fixture",role:"assistant",type:"message",stop_reason:"end_turn",content:[{type:"text",text:"ok"}]}));
 });
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 t.after(()=>{upstream.closeAllConnections();upstream.close();});
 const baseUrl="http://127.0.0.1:"+(upstream.address() as {port:number}).port;
 const root=mkdtempSync(join(tmpdir(),"personal-messages-auth-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const store=userModelProfiles(root),owner="a".repeat(64);
 for(const mode of [undefined,"bearer"] as const){
  const profile=readModelProfileDraft({...draft,baseUrl,protocol:"messages",messagesAuth:mode})!;
  const saved=store.save(profile,owner,true),model=store.get(saved.id,profile.modelId)!;
  assert.equal(model.messagesAuth,mode??"x-api-key");
  await providerProbe(profile,model.token,true);
  const bridge=await nativeProviderBridge(model,root,new AbortController().signal);
  try{
   const res=await fetch(bridge.endpoint+"/v1/messages",{method:"POST",headers:{authorization:"Bearer "+bridge.token},body:JSON.stringify({model:model.modelId})});
   assert.equal(res.status,200);
  }finally{await bridge.close();}
 }
 assert.deepEqual(seen,[[undefined,draft.apiKey],[undefined,draft.apiKey],["Bearer "+draft.apiKey,undefined],["Bearer "+draft.apiKey,undefined]]);
 assert.equal(savedMessagesAuth({baseUrl:"https://api.anthropic.com/v1"}),"x-api-key");
 assert.equal(savedMessagesAuth({baseUrl:"https://gateway.example/messages"}),"bearer");
 assert.equal(readModelProfileDraft({...draft,messagesAuth:"x-api-key"}),undefined);
});
test("dispatch starts only after TCP and verified TLS policy allow an HTTP body",async t=>{
 const upstream=tcpServer(socket=>socket.once("data",()=>socket.destroy()));
 await new Promise<void>(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 t.after(()=>upstream.close());
 const port=(upstream.address() as {port:number}).port;
 const dispatch=async(url:URL,options:import("node:http").RequestOptions={})=>{
  let entered=0;
  await new Promise<void>((resolve,reject)=>{
   const req=configuredProviderRequest(url,{method:"POST",signal:AbortSignal.timeout(1500),...options},true,true,()=>reject(Error("Unexpected response")));
   req.once("error",()=>resolve());
   sendProviderBody(req,"fixture",()=>{entered++;});
  });
  return entered;
 };
 assert.equal(await dispatch(new URL("https://127.0.0.1:"+port)),0);
 assert.equal(await dispatch(new URL("http://localhost:"+port),{lookup:(_host,_options,callback)=>callback(Error("fixture lookup failure"),"",4)}),0);
 assert.equal(await dispatch(new URL("http://127.0.0.1:"+port)),1);
});
