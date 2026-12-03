import assert from "node:assert/strict";
import test from "node:test";
import { EventSchema, RunAgentInputSchema } from "@ag-ui/core/schemas";
import {
  nativeAgUiProtocolVersion, oneEarthAgUiVersion, readOneEarthAgUiResult, readOneEarthAgUiEnding,
  readOneEarthAgUiInterruptRecord, readOneEarthAgUiSubmission, type OneEarthAgUiForwardedProps, type OneEarthAgUiResult,
} from "./native-ag-ui";

test("the native AG-UI input preserves the versioned workbench submission", () => {
  const submission = { previousTaskId:"prior-run", context:{view:"globe"} };
  const forwardedProps: OneEarthAgUiForwardedProps<typeof submission> = {
    oneearth:{version:oneEarthAgUiVersion,submission},
  };
  const input = RunAgentInputSchema.parse({
    protocolVersion:nativeAgUiProtocolVersion, threadId:"thread", runId:"run",
    messages:[{id:"turn",role:"user",content:"检查协议。"}],
    state:{}, tools:[], context:[], forwardedProps,
  });
  assert.equal(input.protocolVersion,"1.0");
  assert.equal(input.messages.at(-1)?.id,"turn");
  assert.deepEqual(readOneEarthAgUiSubmission(input.forwardedProps),submission);
  assert.equal(readOneEarthAgUiSubmission({oneearth:{version:2,submission}}),undefined);
  assert.equal(readOneEarthAgUiSubmission({oneearth:{version:1,submission:[]}}),undefined);
});

test("the read-only interrupt record only describes the original archived run", () => {
  const id = "a17993ba-0f17-4d00-9456-8259643cc9d2";
  const resumedBy = "60272fa0-f3de-447a-b401-ca02a3ca4915";
  const prompt = {kind:"chat",question:"选哪个区域？",options:[
    {id:"north",label:"北部"},{id:"south",label:"南部"},
  ]};
  const pending = {id,status:"pending",prompt};
  assert.deepEqual(readOneEarthAgUiInterruptRecord(pending,id),pending);
  assert.equal(readOneEarthAgUiInterruptRecord(pending,resumedBy),undefined);
  assert.equal(readOneEarthAgUiInterruptRecord({...pending,resumedBy},id),undefined);
  assert.equal(readOneEarthAgUiInterruptRecord({...pending,status:"resolved"},id),undefined);
  assert.equal(readOneEarthAgUiInterruptRecord({...pending,status:"resolved",resumedBy:id},id),undefined);
  assert.deepEqual(readOneEarthAgUiInterruptRecord({...pending,status:"cancelled"},id),{...pending,status:"cancelled"});
  assert.equal(readOneEarthAgUiInterruptRecord({...pending,prompt:{...prompt,options:[prompt.options[0]]}},id),undefined);
  assert.deepEqual(readOneEarthAgUiInterruptRecord({...pending,status:"resolved",resumedBy},id),
    {...pending,status:"resolved",resumedBy});
});

test("an original question check preserves its two authoritative values", () => {
  const id="a17993ba-0f17-4d00-9456-8259643cc9d2";
  const questionCheck={originalQuestion:"有哪些降水资料？",proposedQuestion:"核对2024年公开月降水产品。"};
  const card={id,status:"pending",kind:"question-check",questionCheck};
  assert.deepEqual(readOneEarthAgUiInterruptRecord(card,id),card);
  assert.equal(readOneEarthAgUiInterruptRecord({...card,questionCheck:{...questionCheck,proposedQuestion:""}},id),undefined);
});

test("the native AG-UI terminal response is bound to its assistant message", () => {
  const response = { message:"已核对原资料。" };
  const result: OneEarthAgUiResult = {
    oneearth:{version:oneEarthAgUiVersion,messageId:"run",response},
  };
  const event = EventSchema.parse({
    type:"RUN_FINISHED", threadId:"thread", runId:"run", result,
  });
  assert.equal(event.type,"RUN_FINISHED");
  assert.deepEqual(readOneEarthAgUiResult(event.result,"run"),response);
  assert.equal(readOneEarthAgUiResult(event.result,"other-run"),undefined);
  assert.equal(readOneEarthAgUiResult({oneearth:{version:1,messageId:"run",response:{message:3}}},"run"),undefined);

  const delivery={
    schema:1,version:"a".repeat(64),parent:{runId:"11111111-1111-4111-8111-111111111111",version:"b".repeat(64)},
    receipts:[{operationId:"22222222-2222-4222-8222-222222222222",stepId:"33333333-3333-4333-8333-333333333333",
      capability:"query_catalogue",status:"failed"}],
  };
  const ending=(researchDelivery:unknown)=>({oneearth:{...result.oneearth,researchDelivery}});
  assert.deepEqual(readOneEarthAgUiEnding(ending(delivery),"run"),{response,researchDelivery:delivery});
  assert.equal(readOneEarthAgUiEnding(ending(delivery),"other-run"),undefined);
  assert.equal(readOneEarthAgUiEnding(ending({...delivery,receipts:[...delivery.receipts,...delivery.receipts]}),"run"),undefined);
  assert.equal(readOneEarthAgUiEnding(ending({...delivery,version:"invalid"}),"run"),undefined);
  assert.deepEqual(readOneEarthAgUiEnding(result,"run"),{response});
});


test("durable v2 ordinary clarification keeps its server origin marker without an operation",()=>{
 const runId="11111111-1111-4111-8111-111111111111";
 const prompt={kind:"chat",question:"请补充原研究时段？"};
 const record=readOneEarthAgUiInterruptRecord({id:runId,status:"pending",runtimeAction:true,prompt},runId);
 assert.equal(record?.runtimeAction,true);
 assert.equal(record?.operation,undefined);
 assert.equal(readOneEarthAgUiInterruptRecord({id:runId,status:"pending",runtimeAction:false,prompt},runId),undefined);
});
