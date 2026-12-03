import assert from "node:assert/strict";
import test from "node:test";
import {describeRemoteStops,mergeTaskLifecycle,readTaskLifecycle} from "./task-lifecycle-client";
import {mergeMessages} from "./session-storage";
import type {Message} from "./types";

test("late remote facts apply only to matching canceled messages and cannot downgrade a confirmed stop",()=>{
  const cancelled:Message={id:"task1",role:"assistant",replyTo:"turn1",text:"本地任务已取消。",time:1,
    taskLifecycle:{runtimePhase:{phase:"cancelled"},remoteStops:[{discoveryTaskId:"a",state:"pending"}]}};
  const [changed]=mergeMessages([cancelled],[{...cancelled,text:"inadmissible replacement",
    taskLifecycle:{runtimePhase:{phase:"cancelled"},remoteStops:[{discoveryTaskId:"a",state:"confirmed"},{discoveryTaskId:"b",state:"unconfirmed"}]}}]);
  assert.equal(changed.text,cancelled.text);
  assert.equal(changed.taskLifecycle?.runtimePhase?.phase,"cancelled");
  assert.deepEqual(changed.taskLifecycle?.remoteStops,[{discoveryTaskId:"a",state:"confirmed"},{discoveryTaskId:"b",state:"unconfirmed"}]);
  assert.equal(mergeMessages([changed],[cancelled])[0],changed);
  assert.equal(mergeMessages([changed],[{...cancelled,replyTo:"foreign-turn"}])[0],changed);
  assert.equal(mergeTaskLifecycle(changed.taskLifecycle,{runtimePhase:{phase:"resuming"}}),changed.taskLifecycle);
});

test("the read-side parser prefers a complete remote stop list to its summary and ignores malformed facts",()=>{
  assert.equal(readTaskLifecycle({runtimePhase:{phase:"invented"},remoteStop:{discoveryTaskId:"a",state:"success"}}),undefined);
  assert.deepEqual(readTaskLifecycle({
    runtimePhase:{phase:"waiting-discovery",operation:"unknown"},
    remoteStop:{discoveryTaskId:"a",state:"confirmed"},
    remoteStops:[{discoveryTaskId:"a",state:"confirmed"},{discoveryTaskId:"b",state:"pending"}],
  }),{runtimePhase:{phase:"waiting-discovery"},remoteStops:[{discoveryTaskId:"a",state:"confirmed"},{discoveryTaskId:"b",state:"pending"}]});
});

test("the cancellation label reflects the observed remote outcome",()=>{
  const remote=(remoteState:string)=>({discoveryTaskId:"original",state:"confirmed" as const,remoteState});
  assert.equal(describeRemoteStops([remote("TASK_STATE_COMPLETED")])?.label,"远端终态已核实");
  assert.equal(describeRemoteStops([remote("TASK_STATE_CANCELED")])?.label,"远端已确认取消");
  assert.equal(describeRemoteStops([remote("TASK_STATE_CANCELED"),{discoveryTaskId:"other",state:"unconfirmed"}])?.state,"unconfirmed");
  assert.equal(describeRemoteStops(),undefined);
});

 test("an unknown dispatched model result is a recoverable lifecycle fact, not a terminal",()=>{
  const waiting=readTaskLifecycle({runtimePhase:{phase:"waiting-executor"}});
  assert.deepEqual(waiting,{runtimePhase:{phase:"waiting-executor"}});
  assert.deepEqual(mergeTaskLifecycle(waiting,{runtimePhase:{phase:"cancelled"}}),{runtimePhase:{phase:"cancelled"}});
 });


test("new Chat wait stages restore from a confirmed task without reopening a terminal",()=>{
  const waiting=readTaskLifecycle({runtimePhase:{phase:"preparing-model"}});
  assert.deepEqual(waiting,{runtimePhase:{phase:"preparing-model"}});
  const finalizing=readTaskLifecycle({runtimePhase:{phase:"finalizing-answer"}});
  assert.deepEqual(finalizing,{runtimePhase:{phase:"finalizing-answer"}});
  for(const phase of ["complete","failed","cancelled"] as const){
    const finished={runtimePhase:{phase}};
    assert.equal(mergeTaskLifecycle(finished,waiting!),finished);
    assert.equal(mergeTaskLifecycle(finished,finalizing!),finished);
  }
});
