import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID,randomBytes} from "node:crypto";
import {advanceSession} from "./advance-session.fixture";
import {runtimeWebToolStore} from "./runtime-web-tool-store";
import {readSourcesThroughA2A} from "./discovery-a2a-client";
import {delegationScope} from "./discovery-delegation-owner";
import {TaskParked} from "./task-store";
import type {DurableDelegation} from "./runtime-step";

// This fixture is restricted to synthetic operations in a local engine. The
// transport never opens a socket. Never send a second message in this test.
test("an exact read retains its original policy and checks the grant only for eligible historical recovery",async t=>{
  const {pool,db,principal,newThread}=await advanceSession(t);
  let now=Date.now();
  const tools=await runtimeWebToolStore({pool,ttlMs:1200,now:()=>now});
  const url="https://example.invalid/annual-data";
  const route={origin:"http://127.0.0.1:11111",providerId:"test-source",ledgerId:"fixture",revision:"test-v1",
    serviceVersion:"1.0.0",protocolBinding:"HTTP+JSON",protocolVersion:"1.0",skills:{"oneearth.source.read":"v1"},
    permissions:["submit","read","lookup"],expiresAt:Date.now()+90000,recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN"};
  for(const [k,value] of Object.entries({ONEEARTH_DISCOVERY_URL:route.origin,
      ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[route]}),ONEEARTH_DISCOVERY_RECOVERY_TOKEN:randomBytes(32).toString("hex")})){
    const previous=process.env[k];process.env[k]=value;
    t.after(()=>{if(previous===undefined)delete process.env[k];else process.env[k]=previous;});
  }
  // Each case has its own running task and grant. No user data or caller secrets.
  for(const mode of ["lookup-only","expired","revoked","missing-hook","unknown"] as const)await t.test(mode,async s=>{
    const task=randomUUID(),message=randomUUID(),thread=await newThread();
    await db.query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated) VALUES($1,$2,'fixture','running',$3,$3)",
      [task,JSON.stringify({conversationId:thread}),now]);
    await db.query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",
      [task,principal.accountId,principal.workspaceId]);
    const grant=await tools.reserve({researchTaskId:task,messageId:message,kind:"source-read",allowFetch:true,
      allowSearch:false,deepseekSearch:false,deepseekFetch:false,urls:[url]});
    assert.equal(await tools.canReplay(grant,task,message),true);
    const policy=mode==="lookup-only"?"lookup-only":"legacy";
    const scope=delegationScope({runId:task,conversationId:thread},message);
    let entry:DurableDelegation={messageId:message,inputHash:"fixture",operation:"read",events:[]};
    let checkpoint=structuredClone(entry),checks=0,posts=0,queries=0,unexpected=0;
    let originalLookup=true;
    s.mock.method(globalThis,"fetch",async(input:URL,init:RequestInit)=>{
      if(init.method==="POST"){
        posts++;
        if(posts!==1||input.pathname!=="/message:send"||input.origin!==route.origin)unexpected++;
        throw Error("synthetic transport loss");
      }
      if(init.method!=="GET"){unexpected++;throw Error("unplanned traffic");}
      queries++;
      originalLookup&&=input.origin===route.origin&&input.pathname==="/internal/discovery-delegations/"+message;
      if(mode==="unknown")return Response.json({},{status:404});
      return Response.json({code:"DELEGATION_NOT_FOUND",idempotentReplay:true},{status:404});
    });
    const execute=()=>readSourcesThroughA2A(message,{question:"核对原来源",targets:[{kind:"web",title:"合成来源",url}],
      runtimeWebToolGrant:grant},AbortSignal.timeout(3000),()=>{},{
        durable:entry,scope,recovery:policy,
        persist:async()=>{checkpoint=structuredClone(entry);},
        park:async()=>{throw new TaskParked();},
        ...(mode!=="missing-hook"?{authorizeReplay:async()=>{
          checks++;
          return tools.canReplay(grant,task,message);
        }}:{}),
      });
    await assert.rejects(execute(),error=>error instanceof TaskParked);
    assert.equal(posts,1);
    assert.equal(checkpoint.owner?.recovery,policy);
    assert(checkpoint.envelope&&checkpoint.submitted);
    const original=structuredClone(checkpoint);
    if(mode==="expired")now+=1200;
    if(mode==="revoked")await tools.revoke(grant);
    const unavailable=mode==="expired"||mode==="revoked";
    assert.equal(await tools.canReplay(grant,task,message),!unavailable);
    entry=structuredClone(checkpoint);
    await assert.rejects(execute(),error=>error instanceof TaskParked);
    assert.deepEqual({posts,queries,checks,unexpected,originalLookup},{posts:1,queries:1,
      checks:unavailable?1:0,unexpected:0,originalLookup:true});
    assert.equal(checkpoint.issue,mode==="lookup-only"||mode==="unknown"?"unconfirmed":"denied");
    assert.equal(checkpoint.submissionAttempts,1);
    assert(checkpoint.envelope===original.envelope&&checkpoint.messageId===message);
    assert.deepEqual(checkpoint.owner,original.owner);
    assert(!checkpoint.receipt&&!checkpoint.binding&&!checkpoint.result);
    s.diagnostic(JSON.stringify({mode,policy,posts,queries,checks,issue:checkpoint.issue,storedAttempts:checkpoint.submissionAttempts}));
  });
});
