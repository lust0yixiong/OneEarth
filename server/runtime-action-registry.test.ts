import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {buildRuntimeActionPublicInput,publicRuntimeActionReceipt} from "./runtime-action-public-input";
import {readOriginalRuntimeReceipts} from "./runtime-action-receipt-read";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {ExecutorBinding} from "./runtime-action-domain";
const id=randomUUID(),binding:ExecutorBinding={version:2,originRunId:id,originTurnId:randomUUID(),conversationId:randomUUID(),sessionId:id,budgetOwnerId:id,
 adapter:{kind:"codex",id:"flash-structured",revision:"flash-structured.v3",metadata:{binaryPath:"/private/secret"}},config:{executor:"codex",model:"deepseek-flash",provider:"deepseek",endpoint:"https://private.example"},capabilities:["find_materials"]};
const receipt={operationId:randomUUID(),stepId:randomUUID(),capability:"present_catalogue" as const,status:"complete" as const,result:{status:"applied",sourceRunId:randomUUID(),publishedRevision:"original-version",sourceBatchId:randomUUID(),observedRows:[{id:"row-original",value:42}]}};
const input=():RuntimeActionAdapterInput=>({binding,context:{operationId:id,stepId:id,conversationId:binding.conversationId,actionId:id,accessHash:"privatehash",confirmed:false,frozen:{researchRevision:3},catalogueQueryTargets:{"scope:original":{capability:"query_catalogue",expectedResearchRevision:3,scope:{coverageScope:{id:"protected-scope-handle",revision:"v1",summary:{verified:true}}} as any}},body:{query:"当前原问题",serverExecutorInput:{researchRevision:3,materials:[],materialContexts:[],selectedContext:{selectedScope:{source:"server-frozen-research",researchRevision:3,coverageRevision:"v1"}}}} as any},phase:2,callId:"phase.2",receipts:[receipt],prior:[{phase:1,input:{binding,receipts:[receipt]},decision:{kind:"answer",message:"原决定"}}]});
test("registry resolves exact old Flash binding without confusing UI Codex with native",()=>{
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters());assert.equal(registry.resolve({...binding,adapter:{kind:"codex",revision:"flash-structured.v2"}})?.capabilities.transport,"flash-structured");
 assert.equal(registry.resolve({...binding,adapter:{kind:"codex",id:"codex-native",revision:"flash-structured.v2"}}),undefined);
 const profile=registry.profiles()[0];assert.equal(profile.label,"OneEarth 内置执行器");assert.equal(profile.config.adapterId,profile.id);assert.doesNotMatch(JSON.stringify(profile),/endpoint|privatehash|binaryPath|binarySha/);
 assert.throws(()=>registry.select({executor:"codex",provider:"native",model:"unregistered"}),/未注册/);
 assert.throws(()=>registry.select({...binding.config,adapterId:"codex-native"}),/未注册/);
});
test("canonical selections bind the registered adapter and never cross model-service constraints",()=>{
 const flash=flashRuntimeActionAdapters().map(adapter=>({...adapter,available:()=>({available:true})}));
 const latest=flash.find(adapter=>adapter.capabilities.identity.revision==="flash-structured.v4")!;
 const codex:typeof latest={...latest,capabilities:{...latest.capabilities,identity:{id:"codex-native",revision:"codex-native.v1"},transport:"codex-app-server",models:["first","second"]},
  accepts:config=>config.executor==="codex"&&config.provider==="native",available:()=>({available:true})};
 const registry=createRuntimeActionRegistry([...flash,codex]);
 const selection={executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"} as const;
 assert.equal(registry.select(registry.configForSelection(selection)),latest);
 assert.equal(registry.resolve(binding)?.capabilities.identity.revision,"flash-structured.v3");
 assert.deepEqual(registry.profiles().map(row=>row.selection.modelId),["deepseek-flash","first","second"]);
 const nativeConfig=registry.configForSelection({executorId:"codex",modelServiceId:"openai",modelId:"second"});
 assert.equal(nativeConfig.model,"second");assert.equal(registry.select(nativeConfig),codex);
 assert.throws(()=>registry.configForSelection({...selection,executorId:"codex"}),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
 const unavailable=createRuntimeActionRegistry([{...latest,available:()=>({available:false,reason:"服务端未配置"})}]);
 assert.throws(()=>unavailable.configForSelection(selection),{code:"EXECUTOR_ADAPTER_UNAVAILABLE",message:"服务端未配置"});
});
test("new internal read protocol cannot change old v2 decision parser",()=>{
 const raw=JSON.stringify({kind:"read_receipts",references:[{phase:1,operationIds:[receipt.operationId]}]});assert.throws(()=>readRuntimeActionDecision(raw));
 assert.equal(readRuntimeActionDecision(raw,true).kind,"read_receipts");
 for(const references of [[{phase:-1,operationIds:[receipt.operationId]}],[{phase:1,operationIds:["invented"]}],[{phase:1,operationIds:[],authority:true}]])assert.throws(()=>readRuntimeActionDecision(JSON.stringify({kind:"read_receipts",references}),true));
});
test("current receipts retain source/version/full fact while older phases have exact original refs",()=>{
 const original=input(),value=buildRuntimeActionPublicInput(original) as any;
 assert.deepEqual(value.receipts,[receipt]);assert.equal(value.prior[0].receiptSummaries[0].originalReference.operationId,receipt.operationId);
 assert.equal(value.prior[0].receiptSummaries[0].observedRows,undefined);
 assert.equal(value.targets.catalogueQueries["scope:original"].scope.coverageScope.id,undefined);
 assert.doesNotMatch(JSON.stringify(value),/privatehash|private.example|protected-scope-handle|binaryPath|private\/secret/);
 assert.equal(original.context.catalogueQueryTargets!["scope:original"].scope.coverageScope.id,"protected-scope-handle");
});
test("authorized old receipt read is exact, local and rejects forged session/current/future refs",()=>{
 const original=input(),refs=[{phase:1,operationIds:[receipt.operationId]}];
 assert.deepEqual(readOriginalRuntimeReceipts(binding,original.prior,refs,2),[receipt]);
 assert.deepEqual(readOriginalRuntimeReceipts(binding,original.prior,[...refs,...refs],2),[receipt]);
 for(const [owner,refs2,phase] of [[{...binding,sessionId:randomUUID()},refs,2],[binding,[{phase:1,operationIds:[randomUUID()]}],2],[binding,refs,1]] as const)
  assert.throws(()=>readOriginalRuntimeReceipts(owner,original.prior,refs2 as any,phase),/回执引用/);
 const requested=buildRuntimeActionPublicInput({...original,requestedReceipts:readOriginalRuntimeReceipts(binding,original.prior,refs,2)}) as any;
 assert.deepEqual(requested.requestedReceipts,[receipt]);
});
test("receipt projection removes protected scope handles from human target without losing revision",()=>{
 const raw={...receipt,humanResponse:{status:"not-approved",answer:{text:"原人工答复"},target:{capability:"adopt_research_range",range:{scope:{coverageScope:{id:"protected",revision:"original-v4",summary:{count:3}}}}}}} as any;
 const value=publicRuntimeActionReceipt(raw) as any;assert.equal(value.humanResponse.target.range.scope.coverageScope.id,undefined);assert.equal(value.humanResponse.target.range.scope.coverageScope.revision,"original-v4");assert.equal(raw.humanResponse.target.range.scope.coverageScope.id,"protected");
});
test("public input refuses known protected hashes even when copied into user prose",()=>{
 const original=input();original.context.accessHash="a".repeat(64);original.context.body!.query="请读取 "+original.context.accessHash;
 assert.throws(()=>buildRuntimeActionPublicInput(original),/Protected runtime identity/);
});
test("six-stage projection retains complete current facts and bounded prior summaries with original references",()=>{
 const original=input(),large={...receipt,result:{...receipt.result,observedRows:Array.from({length:30},(_,i)=>({id:"row-"+i,value:"完整原事实".repeat(100)}))}};
 const sizes=[];
 for(let phase=1;phase<=6;phase++){
  const prior=Array.from({length:phase},(_,i)=>({phase:i,input:{binding,receipts:[{...large,operationId:randomUUID()}]},decision:{kind:"operations" as const,operations:[{action:{capability:"find_materials" as const,query:"original"},completion:"await-result" as const,cancelScope:"run" as const}]}}));
  const projected=buildRuntimeActionPublicInput({...original,phase,receipts:[large],prior}) as any;
  assert.deepEqual(projected.receipts,[large]);assert.equal(projected.prior.length,phase);assert.ok(projected.prior.every((p:any)=>p.receiptSummaries[0].originalReference.operationId));
  sizes.push(Buffer.byteLength(JSON.stringify(projected)));
 }
 assert.ok(sizes[5]-sizes[0]<Buffer.byteLength(JSON.stringify(large)),"older complete receipts must not be repeatedly copied into the model input");
});
test("derived current research state stays separate from original selected input",()=>{
 const original=input();original.context.frozen={researchRevision:4,scope:{place:"本轮刚采用的范围",coverageScope:{id:"internal-handle",revision:"own-receipt-v4"}}};
 const afterAdopt=buildRuntimeActionPublicInput(original);assert.equal(afterAdopt.authorized?.researchState.revision,4);assert.equal((afterAdopt.authorized?.researchState.scope as any).coverageScope.revision,"own-receipt-v4");assert.equal((afterAdopt.authorized?.researchState.scope as any).coverageScope.id,undefined);
 assert.equal(afterAdopt.authorized?.selectedContext?.selectedScope?.coverageRevision,"v1");
 original.context.frozen={researchRevision:5};const afterClear=buildRuntimeActionPublicInput(original);assert.equal(afterClear.authorized?.researchState.revision,5);assert.equal(afterClear.authorized?.researchState.scope,undefined);
});
