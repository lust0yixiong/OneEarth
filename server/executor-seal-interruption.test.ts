import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {emptyFilters} from "../src/domain/spatial";
import {resumeExecutorLoop} from "./executor-loop";
import {ExecutorLoopAdmissionInterrupted,executorLoopCheckpointKind,type ExecutorLoopAdapter} from "./executor-loop-contract";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskParked} from "./task-store";
import type {WorkspaceDiscovery} from "./workspace-discovery-operations";

type Mode="reconciled"|"ready"|"independent"|"next"|"invalid";
async function exercise(mode:Mode,interrupted:boolean){
  const id=randomUUID(),conversationId=randomUUID(),turnId=randomUUID();
  const body:RuntimeTurnInput={conversationId,turnId,query:"合成资料",history:[],
    config:{executor:"codex",model:"fixture",provider:"native"},
    context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"fixture"}}};
  const checkpoint={kind:executorLoopCheckpointKind,cycleId:0};
  const independent=mode==="independent"||mode==="invalid";
  const operations:RuntimeOperation[]=[];
  const add=(cycle:number)=>{
    const callId="call-"+cycle;
    operations.push({type:"workspace-operation",operationId:randomUUID(),runId:id,activeRunId:id,
      conversationId,turnId,activeTurnId:turnId,kind:"discover-materials",status:"failed",
      input:{query:body.query,researchRevision:0,executorCycle:cycle,executorCallOrder:0,executorCallId:callId,
        executorCompletion:independent?"independent":"await-result",executorLoop:{version:1,completion:"await-result",
          callId,adapter:{kind:"codex",revision:"fixture.v1"},continuation:{id:callId}}}});
  };
  add(0);
  const store={listForRun:async()=>operations.slice(),
    executorCycle:async(_id:string,cycle:number)=>operations[cycle]?{
      ready:independent||mode==="next"&&cycle===0,outcome:null,operations:[operations[cycle]]
    }:undefined} as unknown as RuntimeOperationsStore;
  let seals=0,starts=0,saves=0,advances=0;
  const adapter:ExecutorLoopAdapter={kind:"codex",revision:"fixture.v1",supports:()=>true,
    start:async()=>assert.fail("not a fresh run"),ready:async()=>true,
    reconcile:async()=>{
      if(mode==="invalid")throw new ExecutorLoopAdmissionInterrupted("sealed cycle cannot add work");
      if(mode==="ready")return;
      return {kind:"answer",message:"占位答复"};
    },
    resume:async()=>{
      starts++;
      if(mode==="next")add(1);
      return {kind:"answer",message:"占位答复"};
    }};
  const discovery={sealExecutorCycle:async(_run:string,cycle:number)=>{
    seals++;
    assert.equal(cycle,mode==="next"?1:0);
    if(interrupted)throw new ExecutorLoopAdmissionInterrupted("expired while sealing");
    return false;
  }} as unknown as WorkspaceDiscovery;
  const value=await resumeExecutorLoop({id,body,checkpoint},new AbortController().signal,{
    saveStep:async()=>{saves++;return true;},park:async()=>{advances++;return true;}
  },store,{codex:adapter},undefined,discovery);
  if(mode==="invalid"){
    assert(!(value instanceof TaskParked));
    assert.equal(value.code,"EXECUTOR_RESUME_BINDING_INVALID");
    assert.equal(seals,0);
  } else {
    assert(value instanceof TaskParked,"expiry must not produce a terminal verdict");
    assert.equal(seals,1);
  }
  assert.equal(starts,mode==="next"?1:0);
  assert.equal(saves,mode==="next"?1:0);
  assert.equal(advances,0,"do not advance the checkpoint on an unconfirmed seal");
}
for(const mode of ["ready","reconciled","independent","next"] as const)
  for(const interrupted of [false,true])
    test("stop at a declined or interrupted executor seal: "+mode+" / "+(interrupted?"interrupted":"declined"),
      ()=>exercise(mode,interrupted));

test("adapter interruption outside sealing retains the invalid-binding decision",()=>exercise("invalid",true));
