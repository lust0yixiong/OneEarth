import test from "node:test";
import assert from "node:assert/strict";
import {readProductExecutorDecision} from "./product-executor";
import {executorLoopDecisionPayload} from "./executor-loop";
import {agUiInterruptDefinition} from "./ag-ui-interrupt";

test("Flash questions remain durable structured decisions with server option IDs",()=>{
 const value=readProductExecutorDecision(JSON.stringify({kind:"clarify",message:"采用哪个时段？",options:["2020年","2021年"]}));
 assert.equal(value.kind,"clarify");if(value.kind!=="clarify")throw Error();
 assert.deepEqual(value.prompt,{kind:"chat",question:"采用哪个时段？",options:[{id:"option-1",label:"2020年"},{id:"option-2",label:"2021年"}]});
 assert.deepEqual(value.responseSchema,agUiInterruptDefinition("original",value.prompt).responseSchema);
 assert.deepEqual(executorLoopDecisionPayload(value),{result:{message:"采用哪个时段？",clarification:true,clarificationPrompt:value.prompt}});
});
test("Flash free answers stay answers and free questions offer only bounded text",()=>{
 assert.deepEqual(readProductExecutorDecision('{"kind":"answer","message":"事实答复"}'),{kind:"answer",message:"事实答复"});
 const value=readProductExecutorDecision('{"kind":"clarify","message":"请补充时段。"}');
 assert.equal(value.kind,"clarify");if(value.kind!=="clarify")throw Error();assert.equal(value.prompt.options,undefined);
});
test("Flash cannot manufacture write confirmation, targets or stable authority identifiers",()=>{
 for(const extra of [{kind:"confirmation"},{action:{kind:"set-control"}},{pendingAction:{kind:"clear-research-range"}},{expectedRevision:7},{options:[{id:"approve",label:"批准"}]},{options:["重复","重复"]}])
  assert.throws(()=>readProductExecutorDecision(JSON.stringify({kind:"clarify",message:"请确认。",...extra})));
 assert.throws(()=>readProductExecutorDecision(JSON.stringify({kind:"clarify",message:"字".repeat(501)})));
});
