import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import http from "node:http";
import https from "node:https";
import {EventEmitter} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {providerReasoningRelay} from "./provider-reasoning-relay";
import {nativeProviderBridge} from "./native-executors/provider-bridge";
import type {RuntimeModel} from "./runtime-model-catalog";
import type {ModelHttpDelivery} from "./runtime-model-budget";

// The loopback listener and the provider factory are both in-memory doubles.
// Exercise the real request projection and lifecycle without a port or CLI.
function harness(t:TestContext){
  let handler!:(req:unknown,res:unknown)=>Promise<void>;
  const server=Object.assign(new EventEmitter(),{
    listen(_port:number,_host:string,ready?:()=>void){
      queueMicrotask(()=>{server.emit("listening");ready?.();});
      return this;
    },
    address(){return {port:1};},closeAllConnections(){},close(done:()=>void){done();},
  });
  const mock=t.mock.method(http,"createServer",((fn:typeof handler)=>{
    handler=fn;return server;
  }) as unknown as typeof http.createServer);
  syncBuiltinESMExports();
  t.after(()=>{mock.mock.restore();syncBuiltinESMExports();});
  const directory=mkdtempSync(join(tmpdir(),"model-admission-"));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const invoke=async(path:string,token:string,body:unknown)=>{
    const req={method:"POST",url:path,headers:{authorization:"Bearer "+token},
      socket:{destroyed:false},aborted:false,async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(body));}};
    const res={destroyed:false,writableEnded:false,headersSent:false,status:0,
      writeHead(status:number){this.status=status;this.headersSent=true;return this;},
      end(){this.writableEnded=true;},destroy(){this.destroyed=true;}};
    await handler(req,res);
    return res;
  };
  return {directory,invoke};
}

function barrier(){
  let start!:()=>void,release!:(allowed:boolean)=>void;
  const entered=new Promise<void>(resolve=>{start=resolve;});
  const decision=new Promise<boolean>(resolve=>{release=resolve;});
  const facts:ModelHttpDelivery[]=[];
  let checks=0;
  const reserve=async()=>({
    async authorizeDispatch(){checks++;start();if(!await decision)throw Error("unavailable");},
    async recordHttpDelivery(fact:ModelHttpDelivery){facts.push(fact);},
    async recordUsage(){assert.fail("no usage expected");},
  });
  return {reserve,entered,release,facts,checks:()=>checks};
}

test("the relay does not forward when authorization fails or the relay closes during the check",{timeout:5000},async t=>{
  const {invoke}=harness(t);
  for(const reason of ["denied","closed"]){
    const gate=barrier(),abort=new AbortController();
    let calls=0;
    const request=(()=>{calls++;throw Error("unexpected dispatch");}) as typeof https.request;
    const relay=await providerReasoningRelay("synthetic",{taskId:"fixture",onSnapshot(){}},abort.signal,
      "demo",request,{reserveRequest:gate.reserve});
    try{
      const job=invoke("/responses",relay.token,{model:"deepseek-flash",stream:true,store:false,tools:[],
        input:[{type:"message",role:"user",content:[{type:"input_text",text:"demo"}]}]});
      await gate.entered;
      if(reason==="closed")await relay.close();
      gate.release(reason==="closed");
      const res=await job;
      assert.equal(gate.checks(),1);
      assert.equal(calls,0);
      assert.deepEqual(gate.facts,[{state:"not-sent"}]);
      if(reason==="closed")assert.equal(res.destroyed,true);
      else assert.equal(res.status,403);
    }finally{await relay.close();}
  }
});

test("the native bridge leaves no dispatch observation after denial or closure during authorization",{timeout:5000},async t=>{
  const {directory,invoke}=harness(t);
  let sends=0;
  t.mock.method(https,"request",(()=>{
    const events=new EventEmitter();
    const req=Object.assign(events,{
      destroyed:false,
      end(){sends++;this.destroy(Error("unexpected body"));},
      destroy(error?:Error){if(!this.destroyed){this.destroyed=true;if(error)events.emit("error",error);events.emit("close");}},
    });
    queueMicrotask(()=>req.emit("socket",{remoteAddress:"fixture"}));
    return req;
  }) as unknown as typeof https.request);
  for(const reason of ["denied","closed"]){
    const gate=barrier(),abort=new AbortController();
    const bridge=await nativeProviderBridge({protocol:"responses",modelId:"fixture",endpoint:"https://unit.invalid/v1"} as RuntimeModel,
      directory,abort.signal,gate.reserve);
    try{
      const job=invoke("/v1/responses",bridge.token,{model:"fixture",input:"synthetic"});
      await gate.entered;
      if(reason==="closed")await bridge.close();
      gate.release(reason==="closed");
      await job;
      assert.equal(gate.checks(),1);
      assert.deepEqual(bridge.observations,[]);
      assert.equal(sends,0);
      assert.deepEqual(gate.facts,[{state:"not-sent"}]);
    }finally{if(reason!=="closed")await bridge.close();}
  }
});
