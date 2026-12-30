import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {PGlite} from "@electric-sql/pglite";
import {requireRuntimeReleaseCompatibility} from "../scripts/runtime-release-schema-guard.mjs";
import {accountSchema} from "./account-store";
import {runtimeOperationsSchema} from "./runtime-operations";

const candidate=fileURLToPath(new URL("../",import.meta.url));
// The original three declarations from P1AH. Never edit the installed candidate.
const prior={writeKey:["run_id","operation_id"],advancePolicy:"runtime_advance_policy.v1",
  ordinaryDiscovery:"runtime_ordinary_discovery.v1"};

test("account cancellation obligations survive a release handoff even when the queue is empty",async t=>{
  const old=await mkdtemp(join(tmpdir(),"oe-release-stop-"));
  t.after(()=>rm(old,{recursive:true,force:true}));
  await mkdir(join(old,"server"));
  await writeFile(join(old,"server","runtime-operation-run-key.json"),JSON.stringify(prior),{flag:"wx",mode:0o600});
  // The pre-dispatch-check worker already declares cancellation accounting.
  const legacy=join(old,"account-aware");
  await mkdir(join(legacy,"server"),{recursive:true});
  const priorAccount={...prior,cancelReconciliation:"runtime_cancel_reconciliation.v1"};
  const declare=async(extra:Record<string,unknown>={})=>writeFile(
    join(legacy,"server","runtime-operation-run-key.json"),JSON.stringify({...priorAccount,...extra}),{mode:0o600});
  await declare();
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE TABLE runtime_tasks(id uuid PRIMARY KEY,body text NOT NULL,fingerprint text NOT NULL,
      status text NOT NULL CHECK(status IN ('queued','running','complete','failed','cancelled')),
      created bigint NOT NULL,updated bigint NOT NULL,lease_owner uuid,lease_until bigint,
      lease_fence bigint NOT NULL DEFAULT 0,recovered_fence bigint NOT NULL DEFAULT -1);
    CREATE TABLE runtime_steps(id uuid PRIMARY KEY REFERENCES runtime_tasks(id),checkpoint jsonb NOT NULL,wake_at bigint);
    CREATE TABLE runtime_remote_stops(task_id uuid NOT NULL REFERENCES runtime_tasks(id),discovery_id text NOT NULL,
      state text NOT NULL,remote_state text,updated bigint NOT NULL,PRIMARY KEY(task_id,discovery_id));
    CREATE TABLE runtime_advance_policy(singleton boolean PRIMARY KEY CHECK(singleton),enforced boolean NOT NULL);
    INSERT INTO runtime_advance_policy VALUES(true,false);`+runtimeOperationsSchema);

  const id=randomUUID(),conversationId=randomUUID(),account=randomUUID(),workspace=randomUUID();
  const messageId=randomUUID(),remote=randomUUID();
  const entry={operation:"discover",messageId,inputHash:"synthetic",events:[],reserved:true,
    submitted:true,submissionAttempts:1,binding:{transport:"a2a",messageId,discoveryId:remote,state:"TASK_STATE_WORKING"}};
  const ordinary={kind:"runtime-turn-step.v1",discoveryLog:{runId:id,messages:[messageId]},
    delegations:[{...entry,protocol:"a2a"}]};
  const single={kind:"workspace-discovery-step.v1",phase:"discover",stepId:randomUUID(),delegation:entry};
  const observation={phase:"discovery",initialMessageId:messageId,replyMessageId:randomUUID(),
    initialSent:true,attempts:1,binding:{taskId:remote,contextId:randomUUID()}};
  const settled={...ordinary,cancellation:{reconciled:true}};
  const verify=(dir:string)=>requireRuntimeReleaseCompatibility(db,dir);
  const read=async()=>(await db.query(`SELECT t.status,t.task_type,s.checkpoint,r.discovery_id,r.state,r.remote_state,r.updated
    FROM runtime_tasks t LEFT JOIN runtime_steps s USING(id) LEFT JOIN runtime_remote_stops r ON r.task_id=t.id`)).rows;

  async function check(label:string,blocked:boolean,step:Record<string,unknown>,options:{
    status?:"queued"|"running"|"cancelled"|"complete";stop?:"pending"|"unconfirmed"|"confirmed";
    dispatchRequired?:boolean;anonymous?:boolean;disabled?:boolean;kind?:"workspace-map"|"research-web"|"discover-materials";
  }={}){
    await t.test(label,async()=>{
      await db.exec("BEGIN");
      try{
        const operation=step.kind===single.kind || !!options.kind;
        const marker=operation?{type:"workspace-operation",operationId:id}:{conversationId};
        await db.query(`INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated,task_type)
          VALUES($1,$2,'synthetic',$3,1,2,$4)`,[id,JSON.stringify(marker),options.status??"cancelled",operation?"operation":"run"]);
        if(operation)await db.query(`INSERT INTO runtime_operations(operation_id,body,admission_checkpoint)
          VALUES($1,$2,'{}')`,[id,{...marker,conversationId,kind:options.kind??"discover-materials",input:{}}]);
        if(!options.anonymous){
          await db.query("INSERT INTO account_accounts(id,enabled) VALUES($1,$2)",[account,!options.disabled]);
          await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
          await db.query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",
            [id,account,workspace]);
        }
        await db.query("INSERT INTO runtime_steps(id,checkpoint) VALUES($1,$2)",[id,step]);
        if(options.stop)await db.query("INSERT INTO runtime_remote_stops VALUES($1,$2,$3,$4,1)",
          [id,remote,options.stop,options.stop==="confirmed"?"TASK_STATE_COMPLETED":null]);
        const before=await read();
        await verify(candidate);
        assert.deepEqual(await read(),before);
        if(blocked)await assert.rejects(verify(old),/账号库.*取消对账/,label);
        else await verify(old);
        if(options.dispatchRequired===true)await assert.rejects(verify(legacy),/账号库/,label);
        if(options.dispatchRequired===false)await verify(legacy);
        assert.deepEqual(await read(),before);
      }finally{await db.exec("ROLLBACK");}
    });
  }

  await check("anonymous cancellation",false,ordinary,{dispatchRequired:false,anonymous:true,stop:"pending"});
  await db.exec(accountSchema);
  await check("empty account tables",false,single,{dispatchRequired:false,anonymous:true});
  await check("queued ordinary discovery",true,ordinary,{dispatchRequired:true,status:"queued"});
  await check("running discovery operation",true,single,{dispatchRequired:true,status:"running"});
  await check("ordinary cancellation before a stop row exists",true,ordinary,{dispatchRequired:true});
  await check("disabled account still owns the operation",true,single,{dispatchRequired:true,disabled:true});
  await check("observation check",true,{...observation,kind:"observation-check-step.v1",expectedSha256:"a".repeat(64)},{dispatchRequired:false});
  await check("observation research",true,{...observation,kind:"observation-research-step.v1",materials:[],history:[]},{dispatchRequired:false});
  // Only the ledger changes. A stale whole-task flag cannot discharge a pending stop.
  await check("pending stop despite reconciled checkpoint",true,settled,{dispatchRequired:true,stop:"pending"});
  await check("disabled owner, unconfirmed stop",true,settled,{dispatchRequired:true,stop:"unconfirmed",disabled:true});
  await check("workspace cancellation retains a pending stop after stale settlement",true,
    {...single,cancellation:{reconciled:true}},{stop:"pending",dispatchRequired:true});
  await check("an incomplete workspace checkpoint cannot erase an unconfirmed stop",true,
    {kind:single.kind,cancellation:{reconciled:true}},{stop:"unconfirmed",disabled:true,dispatchRequired:true});
  await check("workspace cancellation already confirmed and reconciled",false,
    {...single,cancellation:{reconciled:true}},{stop:"confirmed",dispatchRequired:false});
  await check("remote terminal and reconciled cancellation",false,settled,{dispatchRequired:false,stop:"confirmed"});
  await check("completed archive",false,ordinary,{dispatchRequired:false,status:"complete"});
  await check("unrelated map operation",false,{stepId:randomUUID()},{dispatchRequired:false,status:"running",kind:"workspace-map"});
  for (const kind of ["research-web","discover-materials"] as const)
    await check("queued before the first discovery step: "+kind,true,{stepId:randomUUID()},{dispatchRequired:true,status:"queued",kind});
  const v1={operation:"discover",messageId,inputHash:"synthetic",events:[],v1Attempted:true,protocol:"v1"};
  await check("v1 attempt despite stale settlement",true,{...settled,
    delegations:[v1]},{dispatchRequired:false});
  await check("manual review only without a pending stop",false,{...ordinary,
    cancellation:{manualOnly:true,reconciled:false}},{dispatchRequired:false});
  // The old reconciliation contract still applies. These cases differ only in
  // whether the sweep could make a new remote request for this specific task.
  await check("cancelled turn without a delegation",true,{...ordinary,
    discoveryLog:{runId:id,messages:[]},delegations:[]},{dispatchRequired:false});
  await check("legacy reservation awaiting manual classification",true,{...settled,
    delegations:[{operation:"discover",messageId,inputHash:"synthetic",events:[],reserved:true}]},{dispatchRequired:false});
  const second=randomUUID();
  await check("legacy rescan with a separate submitted delegation in the same turn",true,{...settled,
    discoveryLog:{runId:id,messages:[second,messageId]},
    delegations:[{...v1,messageId:second},...ordinary.delegations]},{dispatchRequired:true});

  await t.test("second check sees a new stop after an idle first check",async()=>{
    await db.query("INSERT INTO account_accounts(id,enabled) VALUES($1,false)",[account]);
    await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
    await db.query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",
      [id,account,workspace]);
    await db.query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated) VALUES($1,'{}','synthetic','cancelled',1,2)",[id]);
    await db.query("INSERT INTO runtime_steps(id,checkpoint) VALUES($1,$2)",[id,settled]);
    await verify(old);
    await verify(legacy);
    await db.query("INSERT INTO runtime_remote_stops VALUES($1,$2,'pending',NULL,3)",[id,remote]);
    const before=await read();
    await assert.rejects(verify(legacy),/账号库/);
    await declare({cancelDispatchCheck:"runtime_cancel_dispatch_check.v10"});
    await assert.rejects(verify(legacy),/账号库/);
    // The new capability is additive, never a substitute for the earlier check.
    await declare({cancelDispatchCheck:"runtime_cancel_dispatch_check.v1",cancelReconciliation:undefined});
    await assert.rejects(verify(legacy),/账号库.*取消对账/);
    await declare({cancelDispatchCheck:"runtime_cancel_dispatch_check.v1"});
    await verify(legacy);
    await declare();
    await assert.rejects(verify(old),/账号库.*取消对账/);
    await writeFile(join(old,"server","runtime-operation-run-key.json"),
      JSON.stringify({...prior,cancelReconciliation:"runtime_cancel_reconciliation.v10"}));
    await assert.rejects(verify(old),/账号库.*取消对账/);
    await verify(candidate);
    assert.deepEqual(await read(),before);
    await db.query("UPDATE runtime_remote_stops SET state='confirmed',remote_state='TASK_STATE_COMPLETED',updated=4");
    await verify(old);
    await verify(legacy);
  });
});
