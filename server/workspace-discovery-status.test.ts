import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import type {RemoteStop} from "../src/domain/runtime-status";
import {readWorkspaceDiscoveryView} from "../src/domain/workspace-discovery";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {TaskStore} from "./task-store";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";

test("saved discovery stop facts belong to the original authorized operation and linked Chat status",async()=>{
  const conversationId=randomUUID(),operationId=randomUUID(),actionId=randomUUID(),runId=randomUUID();
  const referenceId=randomUUID(),formerRunId=randomUUID();
  const key="a".repeat(64),wrongKey="b".repeat(64),query="Archived glacier observations";
  const result={batchId:randomUUID(),query,items:[],complete:false};
  const operation:RuntimeOperation={type:"workspace-operation",kind:"discover-materials",status:"cancelled",
    operationId,activeRunId:runId,activeTurnId:randomUUID(),conversationId,result:{result},
    input:{actionId,query,researchRevision:0,accessHash:createHash("sha256").update(key).digest("hex")}};
  const discoveryTaskId=randomUUID();
  let stops:RemoteStop[]=[];
  const runtimeReads:string[]=[];
  const readRuntimeStatus:NonNullable<TaskStore["runtimeStatus"]>=async id=>{
    runtimeReads.push(id);
    return {runtimePhase:{phase:"cancelled"},...(id===operationId&&stops.length?{remoteStops:stops,remoteStop:stops[0]}:{})};
  };
  const discovery=workspaceDiscoveryOperations({
    read:async id=>id===operationId?operation:undefined,
    readForRun:async id=>id===runId||id===formerRunId?operation:undefined,
  } as RuntimeOperationsStore,undefined,readRuntimeStatus);
  for(const credential of [undefined,wrongKey]){
    assert.equal(await discovery.readStatus(conversationId,operationId,credential),undefined);
    assert.equal(await discovery.authorizeArchive({operationId},conversationId,credential),false);
  }
  assert.equal(await discovery.readStatus(randomUUID(),operationId,key),undefined);
  assert.deepEqual(runtimeReads,[]);
  assert.equal(await discovery.authorizeArchive({operationId},conversationId,key),true);
  assert.equal((await discovery.readStatus(conversationId,operationId,key))?.remoteStops,undefined);
  assert.equal((await discovery.statusForAuthorizedRun(runId)).remoteStops,undefined);
  const operationRecord=await discovery.read(conversationId,operationId,key);
  assert.ok(operationRecord);

  for(const state of ["pending","unconfirmed","confirmed"] as const){
    stops=[{discoveryTaskId,state,...(state==="confirmed"?{remoteState:"TASK_STATE_CANCELED"}:{})}];
    const operationStatus=await discovery.readStatus(conversationId,operationId,key);
    const runStatus=await discovery.statusForAuthorizedRun(runId);
    assert.equal(operationStatus?.status,"cancelled");
    assert.equal(operationStatus.operationId,operationId);
    assert.deepEqual(runStatus.runtimePhase,{phase:"cancelled"});
    assert.deepEqual(runStatus.remoteStop,stops[0]);
    assert.deepEqual(runStatus.remoteStops,stops);
    assert.deepEqual(readWorkspaceDiscoveryView(operationStatus)?.remoteStops,stops);
  }
  const readsBeforeReference=runtimeReads.length;
  assert.equal((await discovery.statusForAuthorizedRun(referenceId)).remoteStops,undefined);
  assert.equal((await discovery.statusForAuthorizedRun(formerRunId)).remoteStops,undefined);
  assert.deepEqual(runtimeReads.slice(readsBeforeReference),[referenceId,formerRunId]);
  assert.deepEqual(await discovery.read(conversationId,operationId,key),operationRecord);
  assert.deepEqual(await discovery.readReference(conversationId,{operationId,batchId:result.batchId,accessKey:key}),result);
  const validStop={...stops[0],privateField:"ignored"};
  const decoded=readWorkspaceDiscoveryView({...operationRecord,remoteStops:[validStop,{state:"unknown"},{discoveryTaskId}]});
  assert.deepEqual(decoded?.remoteStops,stops);
  assert.equal(readWorkspaceDiscoveryView({...operationRecord,status:"complete",remoteStops:stops})?.remoteStops,undefined);
});
