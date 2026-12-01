import assert from "node:assert/strict";
import test from "node:test";
import {readRuntimeExecutorProfiles,runtimeExecutorProfileForConfig,runtimeExecutorProfiles} from "./runtime-executor-client";
import {validChatModel} from "./chat-model";
import type {RuntimeExecutorProfile} from "./runtime-executor-capabilities";
const flash:RuntimeExecutorProfile={id:"flash-structured",label:"Flash 结构化",config:{executor:"codex",provider:"deepseek",model:"deepseek-flash",adapterId:"flash-structured"},adapter:{id:"flash-structured",revision:"flash-structured.v3"},availability:{state:"available"},capabilities:["find_materials"],inputKinds:["query","authorized-history"],recoveryMode:"application-checkpoint-only",stopMode:"abort-http",usageSource:"provider-response"};
test("registered combination identity distinguishes Flash from native Codex and retains legacy selection",()=>{
 const native:RuntimeExecutorProfile={...flash,id:"codex-native",label:"Codex 原生",config:{executor:"codex",provider:"native",model:"fixed-loopback",adapterId:"codex-native"},adapter:{id:"codex-native",revision:"native.v1"},stopMode:"local-process-group",usageSource:"cli-observed"};
 const profiles=readRuntimeExecutorProfiles({profiles:[flash,native]});
 assert.equal(runtimeExecutorProfileForConfig(profiles,flash.config)?.label,"Flash 结构化");
 assert.equal(runtimeExecutorProfileForConfig(profiles,{executor:"codex",provider:"deepseek",model:"deepseek-flash"})?.id,flash.id);
 assert.equal(runtimeExecutorProfileForConfig(profiles,{...flash.config,adapterId:native.id}),undefined);
 assert.equal(validChatModel({...flash.config,adapterId:"/private/internal"}),false);
 assert.equal(validChatModel({...flash.config,adapterId:"a".repeat(101)}),false);
});
test("unavailable registered configurations retain explicit reasons and malformed identities are rejected",()=>{
 const profile={...flash,availability:{state:"unavailable",reason:"此部署未配置固定样本执行器。"}};
 assert.equal(readRuntimeExecutorProfiles({profiles:[profile]})[0].availability.reason,profile.availability.reason);
 for(const profiles of [[flash,flash],[{...flash,config:{...flash.config,adapterId:"another"}}],[{...flash,inputKinds:["arbitrary-file"]}],[{...flash,recoveryMode:"resume-and-retry"}]])assert.throws(()=>readRuntimeExecutorProfiles({profiles}));
});
test("opening settings reads the local registry only and never lists or tests a model account",async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});const calls:unknown[][]=[];
 globalThis.fetch=(async(...args:Parameters<typeof fetch>)=>{calls.push(args);return new Response(JSON.stringify({profiles:[flash]}),{headers:{"Content-Type":"application/json"}});}) as typeof fetch;
 assert.equal((await runtimeExecutorProfiles())[0].id,flash.id);
 assert.equal(calls.length,1);assert.equal(calls[0][0],"/api/runtime/executors");
 assert.equal((calls[0][1] as RequestInit).method,undefined);assert.equal((calls[0][1] as RequestInit).body,undefined);
});
