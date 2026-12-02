import assert from "node:assert/strict";
import test from "node:test";
import {readRuntimeExecutorCatalog,readRuntimeExecutorProfiles,runtimeExecutorProfileForConfig,runtimeExecutorProfileForSelection,runtimeExecutorCatalog} from "./runtime-executor-client";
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
