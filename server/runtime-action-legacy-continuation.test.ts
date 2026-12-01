import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {persistedLegacyExecutorContinuation} from "./runtime-action-legacy-continuation";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
const parentId=randomUUID(),conversationId=randomUUID(),oldConfig={executor:"codex" as const,provider:"deepseek" as const,model:"deepseek-flash"};
const source={conversationId,config:oldConfig,deepseekTools:{webSearch:true},query:"原问题"};
const child={conversationId,previousTaskId:parentId,config:{executor:"claude",provider:"native",model:"changed-new-profile",adapterId:"claude-code-native"},query:"原补答"} as RuntimeTurnInput;
const parent={id:parentId,status:"complete" as const,body:JSON.stringify(source)};
for(const kind of ["clarificationPrompt","questionCheck","workspacePending","observationCheckResult","caseObservation","layerObservation"]){
 test("persisted legacy "+kind+" pins original model instead of selected new profile",()=>{
  const binding=persistedLegacyExecutorContinuation(child,parent,{[kind]:{original:true}});assert.ok(binding);assert.deepEqual(binding.config,oldConfig);assert.equal(binding.parentRunId,parentId);assert.deepEqual(binding.kinds,[kind]);assert.equal(child.config.model,"changed-new-profile");
 });
}
test("fresh, forged, cancelled and already-bound action/product rounds cannot enter the legacy branch",()=>{
 for(const [body,p,result] of [
  [{...child,previousTaskId:undefined},parent,{workspacePending:{}}],
  [child,{...parent,id:randomUUID()},{workspacePending:{}}],
  [child,{...parent,status:"cancelled"},{workspacePending:{}}],
  [child,{...parent,body:JSON.stringify({...source,conversationId:randomUUID()})},{workspacePending:{}}],
  [child,{...parent,body:JSON.stringify({...source,serverRuntimeAction:{binding:{adapter:{revision:"flash-structured.v2"}}}})},{clarificationPrompt:{}}],
  [child,{...parent,body:JSON.stringify({...source,serverProductClarification:{revision:"old"}})},{clarificationPrompt:{}}],
  [child,{...parent,body:JSON.stringify({...source,serverExecutorInput:{researchRevision:0,materials:[]}})},{clarificationPrompt:{}}],
  [child,parent,{message:"ordinary completed answer"}],
 ] as any[])assert.equal(persistedLegacyExecutorContinuation(body,p,result),undefined);
});
