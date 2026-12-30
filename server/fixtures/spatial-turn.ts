import assert from "node:assert/strict";
import type {TestContext} from "node:test";
import {fork} from "node:child_process";
import {once} from "node:events";
import {mkdtempSync,realpathSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID} from "node:crypto";
import {grant} from "./service-grants";
import {modelExecutionContext} from "../model-execution-context";
import {runtimeTaskLease,runtimeTaskLeaseMs,type RuntimeTaskLease} from "../runtime-task-lease";
import type {openTaskStore,TaskStore} from "../task-store";
import {researchAuthority} from "../research-authority";
import {serviceCall,ServiceDenied} from "../service-access";

type Memory=ReturnType<typeof openTaskStore>;

// Caller and provider must not share a process role. Keep independent copies
// of exactly one grant and use the real spatial router and both permit checks.
export async function spatialPeer(t:TestContext,caller:"workbench"|"worker",purpose:"coordinates"|"place",geocoder?:string){
  if(geocoder)assert.match(geocoder,/^http:\/\/127\.0\.0\.1:\d+\/geocode\/$/);
  const dir=realpathSync(mkdtempSync(join(tmpdir(),"oe-turn-peer-")));
  const clientFile=join(dir,"client.json"),serverFile=join(dir,"server.json");
  const saved=new Map(["ONEEARTH_ROLE","ONEEARTH_SERVICE_ACCESS_FILE"].map(key=>[key,process.env[key]] as const));
  let stopPeer:(()=>Promise<void>)|undefined;
  t.after(async()=>{
    for(const [key,value] of saved)if(value===undefined)delete process.env[key];else process.env[key]=value;
    try{await stopPeer?.();}finally{rmSync(dir,{recursive:true,force:true});}
  });
  const peer=fork(new URL("./spatial-turn-peer.mjs",import.meta.url),[],{
    execArgv:["--import","tsx"],env:{HOME:dir,TMPDIR:dir,TSX_DISABLE_CACHE:"1",ONEEARTH_ROLE:"spatial",
      ONEEARTH_CHINA_BOUNDARY:"off",ONEEARTH_GEOCODER:geocoder?"on":"off",ONEEARTH_GEOCODER_URL:geocoder,
      ONEEARTH_SERVICE_ACCESS_FILE:serverFile}
  });
  // A failed spawn may emit close without exit. Subscribe before waiting for readiness.
  // On a disconnected IPC channel the child may exit without a subsequent
  // close event. Wait for confirmed exit, or close on failure to spawn.
  const closed=new Promise<void>(resolve=>{
    peer.once("exit",()=>resolve());
    peer.once("close",()=>resolve());
  });
  stopPeer=async()=>{
    if(!peer.pid||peer.exitCode!==null||peer.signalCode!==null)return closed;
    const deadline=setTimeout(()=>{if(peer.exitCode===null&&peer.signalCode===null)peer.kill("SIGKILL");},1500);
    try{if(peer.connected)peer.disconnect();await closed;}finally{clearTimeout(deadline);}
  };
  const [{port}]=await Promise.race([
    once(peer,"message",{signal:AbortSignal.timeout(8000)}),
    closed.then(()=>{throw Error("spatial fixture exited before readiness")})
  ]);
  assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
  const permission=grant(purpose,port,caller),origin=permission.origin,endpoint=origin+"/internal/spatial/research";
  for(const file of [clientFile,serverFile])writeFileSync(file,JSON.stringify([permission]),{mode:0o600});
  process.env.ONEEARTH_ROLE=caller;
  process.env.ONEEARTH_SERVICE_ACCESS_FILE=clientFile;
  const calls:{id:string;operation:string;label:string}[]=[],transport=globalThis.fetch;
  const request:typeof fetch=async(url,init)=>{
    const scope=modelExecutionContext.getStore();
    const {operation,label}=JSON.parse(String(init?.body));
    calls.push({id:scope?.taskId??"",operation,label});
    assert.equal(String(url),endpoint);
    assert.equal(init?.method,"POST");assert.equal(init.redirect,"error");
    assert.equal(operation,purpose);assert.equal(scope?.role,caller==="worker"?"background":"foreground");
    assert.ok(scope?.taskId);
    assert.ok(new Headers(init.headers).get("authorization")==="Bearer "+permission.token);
    return transport(url,init);
  };
  const revoke=()=>{
    writeFileSync(clientFile,JSON.stringify([{...permission,revoked:true}]),{mode:0o600});
    assert.throws(()=>serviceCall(purpose,origin),denied);
  };
  return {origin,endpoint,calls,request,revoke};
}
function denied(error:unknown){return error instanceof ServiceDenied&&error.status===403;}

// The foreground has a planning admission, never a queued worker row.
export async function planningTurn<T>(store:Memory,id:string,body:object,run:()=>Promise<T>){
  const original=JSON.stringify(body),epoch=randomUUID();
  let planning=true;
  const tasks:TaskStore={...store,spatialExecution:async(key,lease,pick)=>
    planning&&key===id&&!lease&&!pick&&JSON.stringify(body)===original?epoch:undefined};
  const scope={role:"foreground" as const,taskId:id,tasks};
  try{
    await assert.rejects(modelExecutionContext.run({...scope,taskId:randomUUID()},()=>researchAuthority("place")),denied);
    await assert.rejects(modelExecutionContext.run(scope,()=>researchAuthority("navigation")),denied);
    return await modelExecutionContext.run(scope,run);
  }finally{planning=false;}
}

// Decorate only an explicitly bound original request. Keep the actual memory
// queue, job selection, step handling, results and worker runner intact.
export function leasedTurns(store:Memory){
  const allowed=new Map<string,string>();
  const active=new Map<string,{lease:RuntimeTaskLease;until:number}>();
  let fence=0;
  const match=(lease:RuntimeTaskLease)=>{
    const row=active.get(lease.id);
    return row&&row.lease.owner===lease.owner&&row.lease.fence===lease.fence&&row.until>Date.now();
  };
  const tasks={
    ...store,
    claim(){
      const job=store.claim();
      if(!job||!allowed.has(job.id))return job;
      assert.equal(JSON.stringify(job.body),allowed.get(job.id));
      const lease={id:job.id,owner:randomUUID(),fence:++fence};
      active.set(job.id,{lease:{...lease},until:Date.now()+runtimeTaskLeaseMs});
      return {...job,lease};
    },
    async releaseLease(lease:RuntimeTaskLease){if(match(lease))active.delete(lease.id);},
    spatialExecution:async(id,lease,pick)=>{
      const row=store.get(id);
      if(!pick&&lease?.id===id&&match(lease)&&row?.status==="running"&&row.body===allowed.get(id))return String(lease.fence);
    }
  } satisfies TaskStore;
  function bind(id:string,body:object){
    assert.ok(!allowed.has(id));allowed.set(id,JSON.stringify(body));
  }
  async function run<T>(id:string,body:object,execute:()=>Promise<T>){
    bind(id,body);
    const claimed=tasks.claim();
    assert.ok(claimed?.id===id&&claimed.lease);
    const lease=claimed.lease,scope={role:"background" as const,taskId:id,tasks};
    const check=()=>modelExecutionContext.run(scope,()=>researchAuthority("coordinates"));
    try{
      await assert.rejects(runtimeTaskLease.run(undefined,check),denied);
      await assert.rejects(runtimeTaskLease.run({...lease,fence:lease.fence+1},check),denied);
      return await runtimeTaskLease.run(lease,()=>modelExecutionContext.run(scope,execute));
    }finally{await tasks.releaseLease(lease);}
  }
  return {tasks,bind,run};
}

// Only the private spatial endpoint is handled here. Preserve the task and
// discovery transports already mounted by the selected observation tests.
export async function workerSpatial(t:TestContext,store:Memory,origin:string){
  const peer=await spatialPeer(t,"worker","coordinates");
  const original=globalThis.fetch,old=process.env.ONEEARTH_SPATIAL_URL;
  process.env.ONEEARTH_SPATIAL_URL=peer.origin;
  globalThis.fetch=(url,init)=>{
    if(String(url)===peer.endpoint)return peer.request(url,init);
    assert.equal(new URL(url instanceof Request?url.url:String(url)).origin,origin);
    return original(url,init);
  };
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined)delete process.env.ONEEARTH_SPATIAL_URL;else process.env.ONEEARTH_SPATIAL_URL=old;
  });
  return {...leasedTurns(store),calls:peer.calls};
}
