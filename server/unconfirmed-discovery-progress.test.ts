import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {agUiProgressStep} from "./ag-ui-persistence";
import {RuntimeStep,type DurableDelegation} from "./runtime-step";
import {TaskParked,type Payload,type TaskStore} from "./task-store";
import {nativeAgUiStepLabel,discoveryWaitLabel} from "../src/domain/native-agui-progress";
import {readTaskLifecycle,mergeTaskLifecycle} from "../src/domain/task-lifecycle-client";

for(const operation of ["discover","read"] as const)
test("unacknowledged "+operation+" projects a fixed wait, receipt clears it, and the original identity remains private",async()=>{
  const id=randomUUID(),messageId=randomUUID(),events:Payload[]=[];
  const entry:DurableDelegation={operation,messageId,inputHash:"private-input",events:[],
    request:{kind:operation==="discover"?"oneearth.discovery.request.v1":"oneearth.source.read.v1",input:{query:"private-query"}}};
  const tasks={async park(run:string,_state:Payload,_wake:number,event:Payload){assert.equal(run,id);events.push(event);return true;}} as unknown as TaskStore;
  const step=new RuntimeStep(tasks,id,{kind:"runtime-turn-step.v1",fingerprint:"private",startedAt:1,
    delegations:[entry],models:[],windows:[],ids:{}},new AbortController().signal,()=>{},randomUUID());
  const park=async()=>{
    await assert.rejects(step.options(entry,{}).park!(),TaskParked);
    const event=events.at(-1)!;
    const name=agUiProgressStep(event);
    assert(name);
    const facts=readTaskLifecycle(event);
    assert(facts?.runtimePhase);
    assert.equal(discoveryWaitLabel(facts.runtimePhase),nativeAgUiStepLabel(name));
    assert(!JSON.stringify(event).includes(messageId));
    assert(!JSON.stringify(event).includes("private"));
    return {name,facts};
  };
  const normal=operation==="discover"?"discovery-wait":"source-read-wait";
  const waiting=operation==="discover"?"discovery-unconfirmed":"source-read-unconfirmed";
  assert.equal((await park()).name,normal);
  entry.submitted=true;entry.submissionAttempts=1;entry.issue="unavailable";
  const first=await park();
  assert.equal(first.name,waiting);
  entry.issue="unconfirmed";
  const unknown=await park();
  assert.match(discoveryWaitLabel(unknown.facts.runtimePhase)!,/受理待核实/);
  assert.equal(unknown.name,waiting);
  entry.receipt={taskId:randomUUID(),state:"TASK_STATE_WORKING"};
  const known=await park();
  assert.equal(known.name,normal);
  assert.equal(mergeTaskLifecycle(first.facts,known.facts)?.runtimePhase?.acceptance,undefined);
  assert.equal(mergeTaskLifecycle(known.facts,unknown.facts)?.runtimePhase?.acceptance,"unconfirmed");
  assert.equal(mergeTaskLifecycle({runtimePhase:{phase:"cancelled"}},unknown.facts).runtimePhase?.phase,"cancelled");
});

test("an unknown or unrelated phase cannot manufacture a pending discovery notice",()=>{
  for(const runtimePhase of [
    {phase:"waiting-discovery",operation:"other",acceptance:"unconfirmed"},
    {phase:"waiting-discovery",acceptance:"unconfirmed"},
    {phase:"waiting-discovery",operation:"read",acceptance:"other"},
    {phase:"executing",operation:"discover",acceptance:"unconfirmed"}
  ]){
    assert.equal(readTaskLifecycle({runtimePhase})?.runtimePhase?.acceptance,undefined);
    assert(!agUiProgressStep({runtimePhase})?.endsWith("-unconfirmed"));
  }
});
