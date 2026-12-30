import assert from "node:assert/strict";
import test from "node:test";
import {deploymentProfile,preferredResearchProfile,rememberResearchExecutor,readResearchExecutor,runtimeExecutorLabel,readRuntimeExecutorCatalog,readRuntimeExecutorProfiles,runtimeExecutorProfileForConfig,runtimeExecutorProfileForSelection,runtimeExecutorCatalog} from "./runtime-executor-client";
import {validChatModel} from "./chat-model";
import type {RuntimeExecutorProfile} from "./runtime-executor-capabilities";
const flash:RuntimeExecutorProfile={id:"flash-structured",label:"OneEarth 内置执行器",selection:{executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"},config:{executor:"codex",provider:"deepseek",model:"deepseek-flash",adapterId:"flash-structured"},adapter:{id:"flash-structured",revision:"flash-structured.v3"},availability:{state:"available"},capabilities:["find_materials"],inputKinds:["query","authorized-history"],recoveryMode:"application-checkpoint-only",stopMode:"abort-http",usageSource:"provider-response"};
test("registered combination identity distinguishes Flash from native Codex and retains legacy selection",()=>{
 const native:RuntimeExecutorProfile={...flash,id:"codex-native",label:"Codex",selection:{executorId:"codex",modelServiceId:"openai",modelId:"fixed-loopback"},config:{executor:"codex",provider:"native",model:"fixed-loopback",adapterId:"codex-native"},adapter:{id:"codex-native",revision:"native.v1"},stopMode:"local-process-group",usageSource:"cli-observed"};
 const profiles=readRuntimeExecutorProfiles({profiles:[flash,native]});
 assert.equal(runtimeExecutorProfileForConfig(profiles,flash.config)?.label,"OneEarth 内置执行器");
 assert.equal(runtimeExecutorProfileForConfig(profiles,{executor:"codex",provider:"deepseek",model:"deepseek-flash"})?.id,flash.id);
 assert.equal(runtimeExecutorProfileForConfig(profiles,{...flash.config,adapterId:native.id}),undefined);
 assert.equal(runtimeExecutorProfileForConfig(profiles,{executor:"claude",provider:"custom",endpoint:"https://api.deepseek.com",model:"deepseek-flash"})?.id,flash.id);
 assert.equal(runtimeExecutorProfileForConfig(profiles,{executor:"codex",provider:"custom",endpoint:"https://other.example",model:"deepseek-flash"}),undefined);
 assert.equal(runtimeExecutorProfileForSelection(profiles,native.selection)?.id,native.id);
 assert.equal(runtimeExecutorProfileForSelection(profiles,{...native.selection,modelServiceId:"deepseek"}),undefined);
 const alternate={...native,id:"codex-native:alternate",config:{...native.config,model:"alternate"},selection:{...native.selection,modelId:"alternate"}};
 assert.equal(readRuntimeExecutorProfiles({profiles:[flash,native,alternate]}).length,3);
 assert.equal(validChatModel({...flash.config,adapterId:"/private/internal"}),false);
 assert.equal(validChatModel({...flash.config,adapterId:"a".repeat(101)}),false);
});
test("unavailable registered configurations retain explicit reasons and malformed identities are rejected",()=>{
 const profile={...flash,availability:{state:"unavailable",reason:"此部署未配置固定样本执行器。"}};
 assert.equal(readRuntimeExecutorProfiles({profiles:[profile]})[0].availability.reason,profile.availability.reason);
 for(const profiles of [[flash,flash],[flash,{...flash,id:"duplicate-combination"}],[{...flash,selection:{...flash.selection,modelId:"mismatch"}}],[{...flash,config:{...flash.config,adapterId:"another"}}],[{...flash,inputKinds:["arbitrary-file"]}],[{...flash,recoveryMode:"resume-and-retry"}]])assert.throws(()=>readRuntimeExecutorProfiles({profiles}));
});
test("executor availability is independent of preset model availability",()=>{
 const unavailable={state:"unavailable",reason:"本机执行器不可用。"};
 const payload={profiles:[],executors:[{id:"codex",label:"Codex",availability:unavailable}],models:[]};
 assert.deepEqual(readRuntimeExecutorCatalog(payload).executors[0].availability,unavailable);
 assert.throws(()=>readRuntimeExecutorCatalog({...payload,executors:[
  {...payload.executors[0],availability:{state:"unsupported"}},
 ]}));
});
test("opening settings reads the local registry only and never lists or tests a model account",async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});const calls:unknown[][]=[];
 globalThis.fetch=(async(...args:Parameters<typeof fetch>)=>{calls.push(args);return new Response(JSON.stringify({profiles:[flash],executors:[{id:"oneearth",label:"OneEarth"}],models:[{modelId:"deepseek-flash",modelServiceId:"deepseek",serviceLabel:"DeepSeek"}]}),{headers:{"Content-Type":"application/json"}});}) as typeof fetch;
 assert.equal((await runtimeExecutorCatalog()).profiles[0].id,flash.id);
 assert.equal(calls.length,1);assert.equal(calls[0][0],"/api/runtime/executors");
 assert.equal((calls[0][1] as RequestInit).method,undefined);assert.equal((calls[0][1] as RequestInit).body,undefined);
});

const glm:RuntimeExecutorProfile={
 ...flash,id:"claude-glm-structured",label:"Claude Code",serviceLabel:"智谱",
 selection:{executorId:"claude",modelServiceId:"zhipu",modelId:"glm-5.4"},
 config:{executor:"claude",provider:"native",modelServiceId:"zhipu",model:"glm-5.4",adapterId:"claude-glm-structured"},
 adapter:{id:"claude-glm-structured",revision:"flash-structured.v12"},
 stopMode:"local-process-group",usageSource:"cli-observed",effort:"xhigh",isDefault:true,
};
test("the runtime designates one GLM default independently of ordering and explicitly publishes the reasoning policy",()=>{
 const catalog=readRuntimeExecutorCatalog({
  executors:[{id:"oneearth",label:flash.label},{id:"claude",label:glm.label}],
  models:[{modelId:"deepseek-flash",modelServiceId:"deepseek",serviceLabel:"DeepSeek"},
   {modelId:"glm-5.4",modelServiceId:"zhipu",serviceLabel:"智谱"}],
  profiles:[flash,glm],
 });
 assert.equal(deploymentProfile(catalog.profiles),glm);
 assert.equal(runtimeExecutorProfileForConfig(catalog.profiles,glm.config),glm);
 assert.equal(runtimeExecutorProfileForSelection(catalog.profiles,glm.selection),glm);
 assert.equal(runtimeExecutorLabel(glm),"Claude Code · GLM 5.4 · 极高");
 assert.equal(runtimeExecutorLabel({...glm,effort:undefined}),"Claude Code · GLM 5.4");
 assert.equal(deploymentProfile([flash]),flash);
 assert.equal(deploymentProfile([flash,{...glm,availability:{state:"unavailable"}}])?.availability.state,"unavailable");
 assert.throws(()=>readRuntimeExecutorProfiles({profiles:[{...flash,isDefault:true},glm]}));
 for(const row of [{...glm,isDefault:"true"},{...glm,effort:"auto"},
    {...glm,config:{...glm.config,modelServiceId:"anthropic"}},
    {...glm,config:{...glm.config,executor:"codex"}},
    {...glm,selection:{...glm.selection,executorId:"oneearth"}}])
  assert.throws(()=>readRuntimeExecutorProfiles({profiles:[row]}));
});

test("new and reopened conversations honor the deployment without overriding explicit profile choices",t=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),values=new Map<string,string>();
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
   getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),
 }});
 t.after(()=>{if(descriptor)Object.defineProperty(globalThis,"localStorage",descriptor);else Reflect.deleteProperty(globalThis,"localStorage");});
 const profiles=[flash,glm];
 const forStudy=(id:string)=>preferredResearchProfile(profiles,readResearchExecutor(id));
 assert.equal(forStudy("first"),glm);
 assert.equal(forStudy("restored"),glm);
 assert.equal(values.size,0);
 assert.ok(rememberResearchExecutor("first",flash.selection));
 assert.equal(forStudy("first"),flash);
 assert.equal(forStudy("second"),glm);
 assert.deepEqual([...values.values()].map(text=>JSON.parse(text)),[flash.selection]);
 values.set("oneearth.chat-model.v1",JSON.stringify({...flash.config,executorSelection:flash.selection}));
 assert.equal(forStudy("third"),flash);
 assert.ok(rememberResearchExecutor("third",glm.selection));
 assert.equal(forStudy("third"),glm);
 assert.equal(forStudy("first"),flash);
 assert.equal(preferredResearchProfile([flash],readResearchExecutor("third")),undefined);
 values.set("oneearth.chat-model.v1",JSON.stringify(flash.config));
 assert.equal(forStudy("legacy"),flash);
});
