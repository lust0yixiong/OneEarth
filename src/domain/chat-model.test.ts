import test from "node:test";
import assert from "node:assert/strict";
import {defaultChatModel,resolvedChatModel,readChatModel,rememberedModel,rememberedService,chatExecutorSubmission,saveChatModel} from "./chat-model";

test("new browsers default to Flash and previously configured native choices keep their model",t=>{
  const values=new Map<string,string>();
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,value:string)=>values.set(k,value)}});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,"localStorage",descriptor);else Reflect.deleteProperty(globalThis,"localStorage");});
  assert.deepEqual(defaultChatModel,{executor:"codex",provider:"deepseek",model:"deepseek-flash"});
  assert.deepEqual(readChatModel(),defaultChatModel);
  const explicit = {executor:"codex",provider:"native",model:"gpt-6.1-sol"};
  values.set("oneearth.chat-model.v1",JSON.stringify(explicit));
  assert.deepEqual(readChatModel(),explicit);
  values.set("oneearth.chat-model.v1",JSON.stringify({executor:"codex",model:""}));
  values.set("oneearth.chat-model.v1.codex.native",JSON.stringify({executor:"codex",provider:"native",model:""}));
  assert.equal(readChatModel().model,"gpt-6-luna");
  assert.equal(rememberedModel("codex"),"gpt-6-luna");
  assert.equal(rememberedService("codex","native").model,"gpt-6-luna");
  assert.equal(rememberedModel("claude"),"");
  values.set("oneearth.model-service-draft.v1",JSON.stringify({...explicit,model:"draft-only"}));
  assert.deepEqual(chatExecutorSubmission(false),{config:{executor:"codex",model:"gpt-6-luna"}});
  const config={...defaultChatModel,adapterId:"flash-structured"};
  const selection={executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"} as const;
  saveChatModel(config,{codex:"gpt-6-luna",claude:""},selection);
  assert.deepEqual(chatExecutorSubmission(false),{executorSelection:selection});
  assert.deepEqual(chatExecutorSubmission(true),{config});
  assert.equal(JSON.parse(values.get("oneearth.model-service-draft.v1")!).model,"draft-only");
  values.set("oneearth.chat-model.v1",JSON.stringify(explicit));
  assert.deepEqual(chatExecutorSubmission(false),{config:explicit});
});
test("explicit models and other providers retain their configured identity",()=>{
  for(const config of [
    {executor:"codex" as const,model:"gpt-6.1-sol"},
    {executor:"codex" as const,provider:"custom" as const,model:"",endpoint:"https://example.org"},
    {executor:"codex" as const,provider:"deepseek" as const,model:"deepseek-flash"},
    {executor:"claude" as const,model:""},
  ])assert.equal(resolvedChatModel(config),config);
  const config={executor:"codex" as const,model:""};
  assert.equal(resolvedChatModel(config).model,"gpt-6-luna");
  assert.equal(config.model,"");
});
