import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import express from "express";
import {Pool} from "pg";
import {accountStore,accountHash,AccountAccessError} from "./account-store";
import {accountRequest,assertOwnedResource,bindAccountTask} from "./account-ownership";
import {createAccountAccess} from "./account-routes";
import {postgresTaskStore} from "./postgres-task-store";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {executorAuthoritySchema,equalExecutorKey} from "./executor-run-authority";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {runtimeWebToolStore} from "./runtime-web-tool-store";

const database=process.env.ONEEARTH_ACCOUNT_TEST_DATABASE_URL;
test("account codes, sessions and private runtime ownership on isolated PostgreSQL",{skip:!database},async t=>{
 assert.ok(database);assertPgTestDsn(database);
 const previous={enabled:process.env.ONEEARTH_ACCOUNTS_ENABLED,database:process.env.ONEEARTH_RUNTIME_DATABASE_URL};
 process.env.ONEEARTH_ACCOUNTS_ENABLED="1";process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const pool=new Pool({connectionString:database});let time=Date.now();
 const store=await accountStore(pool,{now:()=>time}),tasks=await postgresTaskStore("runtime");
 t.after(async()=>{await tasks.close();await store.close();for(const [key,value] of [["ONEEARTH_ACCOUNTS_ENABLED",previous.enabled],["ONEEARTH_RUNTIME_DATABASE_URL",previous.database]])
  if(value===undefined)delete process.env[key!];else process.env[key!]=value;});
 const issue=()=>store.issueInvite({expiresAt:time+60000,actorId:"synthetic-admin"});
 const [inviteA,inviteB]=await Promise.all([issue(),issue()]);
 const a=await store.redeem(inviteA.code,"127.0.0.1"),b=await store.redeem(inviteB.code,"127.0.0.1");
 assert.notEqual(a.principal.workspaceId,b.principal.workspaceId);assert.equal(a.backupCodes?.length,8);
 await t.test("atomic concurrent redemption creates exactly one private workspace and no plaintext code storage",async()=>{
  const invite=await issue(),before=Number((await pool.query("SELECT count(*) FROM account_workspaces")).rows[0].count);
  const outcomes=await Promise.allSettled([store.redeem(invite.code,"127.0.0.2"),store.redeem(invite.code,"127.0.0.2")]);
  assert.equal(outcomes.filter(value=>value.status==="fulfilled").length,1);
  assert.equal(Number((await pool.query("SELECT count(*) FROM account_workspaces")).rows[0].count),before+1);
  assert.equal((await pool.query("SELECT hash FROM account_codes WHERE hash=$1",[accountHash(invite.code)])).rows[0].hash,accountHash(invite.code));
  await assert.rejects(store.redeem(invite.code,"127.0.0.2"),{status:401});
 });
 await t.test("expired, revoked, IP-restricted and throttled code attempts preserve one-time state",async()=>{
  const expired=await issue();time+=60001;await assert.rejects(store.redeem(expired.code,"127.0.0.3"),{status:401});
  const revoked=await issue();await store.revokeCode(revoked.code,"synthetic-admin");await assert.rejects(store.redeem(revoked.code,"127.0.0.3"),{status:401});
  const fixed=await store.issueInvite({actorId:"synthetic-admin",expiresAt:time+60000,allowedIp:"127.0.0.4"});
  await assert.rejects(store.redeem(fixed.code,"127.0.0.5"),{status:401});
  assert.ok((await store.redeem(fixed.code,"127.0.0.4")).principal);
  for(let i=0;i<20;i++)await assert.rejects(store.redeem("invalid","127.0.0.6"),{status:401});
  await assert.rejects(store.redeem("invalid","127.0.0.6"),{status:429});
 });
 const access=await createAccountAccess({store,enabled:true}),app=express();
 app.use(access.router,access.privateApi);
 app.get("/api/health",(_req,res)=>res.json({ok:true}));
 app.get("/static-fixture",(_req,res)=>res.send("public"));
 app.post("/api/tasks",async(req,res)=>{try{const task=await tasks.submit(req.body.id,req.body.input);res.status(202).json({id:task.id});}
  catch(error){res.status(error instanceof AccountAccessError?error.status:500).json({error:"rejected"});}});
 app.get("/api/tasks/:id",async(req,res)=>res.json(await tasks.get(req.params.id)));
 app.get("/api/workspaces/:id/research",(_req,res)=>res.json({revision:0,range:null}));
 app.get("/api/tasks/:id/private-ref",async(req,res)=>{
  const row=(await pool.query("SELECT access_hash FROM runtime_executor_run_authority WHERE run_id=$1",[req.params.id])).rows[0];
  res.status(row&&equalExecutorKey(row.access_hash,req.get(workspaceDiscoveryAccessHeader))?200:403).json({source:"synthetic-original-version"});
 });
 app.post("/api/coverage/echo",(req,res)=>{let body="";req.on("data",chunk=>{body+=chunk;});req.on("end",()=>res.json({body}));});
 app.get("/api/slow-stream",(_req,res)=>{res.set("Content-Type","text/event-stream");res.write("event: ready\\ndata: {}\\n\\n");});
 app.get("/api/constellations/observations",(_req,res)=>res.json({secret:"must not escape"}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const origin="http://127.0.0.1:"+address.port;
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));});
 const headers=(session:typeof a,workspace=session.principal.workspaceId)=>({"Content-Type":"application/json",Cookie:"oneearth_session="+session.token,"X-OneEarth-Workspace":workspace});
 const taskA=randomUUID(),conversationA=randomUUID(),taskB=randomUUID(),conversationB=randomUUID();
 await t.test("two accounts cannot create, read, resume or cancel one another's resources; unknown old records stay quarantined",async()=>{
  const empty=randomUUID();assert.equal((await fetch(origin+"/api/workspaces/"+empty+"/research",{headers:headers(a)})).status,200);
  assert.equal((await fetch(origin+"/api/workspaces/"+empty+"/research",{headers:headers(b)})).status,404);
  for(const [session,id,conversationId] of [[a,taskA,conversationA],[b,taskB,conversationB]] as const){
   const response=await fetch(origin+"/api/tasks",{method:"POST",headers:headers(session),body:JSON.stringify({id,input:{conversationId,query:"synthetic"}})});
   assert.equal(response.status,202);
  }
  assert.equal((await fetch(origin+"/api/tasks/"+taskA,{headers:headers(a)})).status,200);
  assert.equal((await fetch(origin+"/api/tasks/"+taskA,{headers:headers(b)})).status,404);
  assert.equal((await fetch(origin+"/API/TASKS/"+taskA)).status,401);
  assert.equal((await fetch(origin+"/api/tasks/"+taskA,{headers:headers(a,b.principal.workspaceId)})).status,403);
  assert.equal((await fetch(origin+"/api/tasks",{method:"POST",headers:headers(b),body:JSON.stringify({id:randomUUID(),input:{conversationId:conversationA}})})).status,404);
  assert.equal((await fetch(origin+"/api/tasks",{method:"POST",headers:headers(b),body:JSON.stringify({id:randomUUID(),input:{conversationId:conversationB,previousTaskId:taskA}})})).status,404);
  assert.equal((await fetch(origin+"/API/TASKS/",{method:"POST",headers:headers(b),body:JSON.stringify({id:randomUUID(),input:{conversationId:conversationB,previousTaskId:taskA}})})).status,404);
  const old=randomUUID();await pool.query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated) VALUES($1,$2,'old','complete',0,0)",[old,JSON.stringify({conversationId:randomUUID()})]);
  assert.equal((await fetch(origin+"/api/tasks/"+old,{headers:headers(a)})).status,404);
  await assert.rejects(tasks.operations.transaction(db=>accountRequest.run({principal:b.principal,sessionHash:accountHash(b.token)},()=>bindAccountTask(db,taskA,{conversationId:conversationB}))),{status:404});
  await assert.rejects(assertOwnedResource(pool,"task",taskA,b.principal),{status:404});
 });
 await t.test("HTTP contract, origin, workspace logout and observation quarantine",async()=>{
  assert.equal((await fetch(origin+"/api/health")).status,200);assert.equal((await fetch(origin+"/static-fixture")).status,200);
  assert.equal((await fetch(origin+"/api/constellations/observations",{headers:headers(a)})).status,403);
  assert.equal((await fetch(origin+"/API/CONSTELLATIONS/EVENTS",{headers:headers(a)})).status,403);
  assert.equal((await fetch(origin+"/api/auth/logout",{method:"POST",headers:headers(a,b.principal.workspaceId)})).status,403);
  assert.ok(await store.authenticate(a.token,"127.0.0.1",true));
  assert.equal((await fetch(origin+"/api/auth/device-code",{method:"POST",headers:{...headers(a),Origin:"https://foreign.invalid"}})).status,401);
  const invite=await issue(),response=await fetch(origin+"/api/auth/redeem",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:invite.code})});
  assert.equal(response.status,200);assert.match(response.headers.get("set-cookie")!,/HttpOnly/u);assert.match(response.headers.get("set-cookie")!,/SameSite=Strict/u);
  const session=await response.json();assert.equal(session.enabled,true);assert.equal(session.backupCodes.length,8);
  const malformed=await fetch(origin+"/api/auth/redeem",{method:"POST",headers:{"Content-Type":"application/json"},body:"{"});
  assert.equal(malformed.status,400);assert.equal(typeof (await malformed.json()).error,"string");
  const bytes=JSON.stringify({scope:"unchanged raw JSON"});
  const echo=await fetch(origin+"/api/coverage/echo",{method:"POST",headers:headers(a),body:bytes});
  assert.equal(echo.status,200);assert.equal((await echo.json()).body,bytes);
 });
 await t.test("a new device restores only its original task access without changing the original capability",async()=>{
  await pool.query(executorAuthoritySchema);
  const original="e".repeat(64);
  await pool.query("INSERT INTO runtime_executor_run_authority(run_id,conversation_id,turn_id,access_hash,source_bindings) VALUES($1,$2,$3,$4,'[]')",[taskA,conversationA,randomUUID(),accountHash(original)]);
  const code=await store.deviceCode(a.principal,"127.0.0.1"),device=await store.redeem(code.code,"127.0.0.1");
  const mint=await fetch(origin+"/api/tasks/"+taskA+"/access",{method:"POST",headers:headers(device)});
  assert.equal(mint.status,200);const grant=await mint.json();assert.match(grant.accessKey,/^[a-f0-9]{64}$/u);
  assert.equal(grant.runId,taskA);assert.equal(grant.workspacePage,undefined);
  const withKey=(session:typeof a,key=grant.accessKey)=>({...headers(session),[workspaceDiscoveryAccessHeader]:key});
  const read=()=>fetch(origin+"/api/tasks/"+taskA+"/private-ref",{headers:withKey(device)});
  assert.equal((await read()).status,200);
  assert.equal((await fetch(origin+"/api/tasks/"+taskA+"/private-ref",{headers:withKey(a)})).status,403);
  assert.equal((await fetch(origin+"/api/tasks/"+taskA+"/private-ref",{headers:withKey(b)})).status,404);
  const other=randomUUID();await accountRequest.run({principal:a.principal,sessionHash:accountHash(a.token)},()=>tasks.submit(other,{conversationId:conversationA}));
  await pool.query("INSERT INTO runtime_executor_run_authority(run_id,conversation_id,turn_id,access_hash,source_bindings) VALUES($1,$2,$3,$4,'[]')",[other,conversationA,randomUUID(),accountHash(original)]);
  assert.equal((await fetch(origin+"/api/tasks/"+other+"/private-ref",{headers:withKey(device)})).status,403);
  assert.equal((await pool.query("SELECT access_hash FROM runtime_executor_run_authority WHERE run_id=$1",[taskA])).rows[0].access_hash,accountHash(original));
  await pool.query("UPDATE account_capability_grants SET expires_at=0 WHERE hash=$1",[accountHash(grant.accessKey)]);
  assert.equal((await read()).status,403);
  const fresh=await (await fetch(origin+"/api/tasks/"+taskA+"/access",{method:"POST",headers:headers(device)})).json();
  assert.equal((await fetch(origin+"/api/tasks/"+taskA+"/private-ref",{headers:withKey(device,fresh.accessKey)})).status,200);
  const stream=await fetch(origin+"/api/slow-stream",{headers:headers(device)}),reader=stream.body!.getReader();
  assert.equal((await reader.read()).done,false);
  await store.logout(device.token);
  assert.equal((await fetch(origin+"/api/tasks/"+taskA+"/private-ref",{headers:withKey(device,fresh.accessKey)})).status,401);
  const closed=await Promise.race([reader.read(),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("stream stayed open after logout")),2500).unref())]);
  assert.equal(closed.done,true);
 });
 await t.test("device and backup recovery retain the same workspace; admin recovery revokes every old capability",async()=>{
  const device=await store.deviceCode(a.principal,"127.0.0.1"),second=await store.redeem(device.code,"127.0.0.1");
  assert.deepEqual(second.principal,a.principal);await assert.rejects(store.redeem(device.code,"127.0.0.1"),{status:401});
  const backup=await store.redeem(a.backupCodes![0],"127.0.0.1");assert.deepEqual(backup.principal,a.principal);
  await assert.rejects(store.redeem(a.backupCodes![0],"127.0.0.1"),{status:401});
  const pending=await store.deviceCode(a.principal,"127.0.0.1");
  const recovery=await store.issueRecovery(a.principal.accountId,{actorId:"synthetic-admin",expiresAt:time+60000});
  assert.equal(await store.authenticate(a.token,"127.0.0.1",true),null);assert.equal(await store.authenticate(second.token,"127.0.0.1",true),null);
  await assert.rejects(store.redeem(a.backupCodes![1],"127.0.0.1"),{status:401});await assert.rejects(store.redeem(pending.code,"127.0.0.1"),{status:401});
  const restored=await store.redeem(recovery.code,"127.0.0.1");assert.deepEqual(restored.principal,a.principal);assert.equal(restored.backupCodes?.length,8);
  assert.ok(await store.authenticate(restored.token,"127.0.0.1",true));
  await store.logout(restored.token);assert.equal(await store.authenticate(restored.token,"127.0.0.1",true),null);
  assert.ok(Number((await pool.query("SELECT count(*) FROM account_audit WHERE action='recovery-issued'")).rows[0].count)>0);
 });
 await t.test("disabled accounts cannot authenticate or get new worker admissions",async()=>{
  const tools=await runtimeWebToolStore();t.after(()=>tools.close());
  const lease={id:taskB,owner:randomUUID(),fence:1};
  await pool.query("UPDATE runtime_tasks SET status='running',lease_owner=$2,lease_fence=1,lease_until=$3 WHERE id=$1",[taskB,lease.owner,Date.now()+15000]);
  assert.equal(await tasks.renewLease!(lease),true);
  const input={researchTaskId:taskB,messageId:randomUUID(),kind:"discovery" as const,allowSearch:true,allowFetch:false,deepseekSearch:false,deepseekFetch:false};
  const grant=await tools.reserve(input),discoveryId=randomUUID();await tools.bind(grant,discoveryId);
  const call={taskId:discoveryId,messageId:input.messageId,callId:randomUUID(),operation:{kind:"search" as const,provider:"Bing" as const,query:"synthetic"}};
  assert.deepEqual(await tools.request(grant,call),{state:"pending"});
  await store.disableAccount(b.principal.accountId,"synthetic-admin");
  assert.equal(await store.authenticate(b.token,"127.0.0.1",true),null);
  assert.equal(await tasks.renewLease!(lease),false);
  await assert.rejects(tools.request(grant,call),{status:403});
  assert.equal(await tools.claim(),undefined);
  await assert.rejects(tools.reserve({...input,messageId:randomUUID()}),{status:403});
  await assert.rejects(tasks.operations.transaction(db=>bindAccountTask(db,randomUUID(),{conversationId:conversationB})),{status:403});
  const claim=await tasks.claim();assert.notEqual(claim?.id,taskB);
 });
 await t.test("a populated account database cannot restart in anonymous compatibility mode",async()=>{
  process.env.ONEEARTH_ACCOUNTS_ENABLED="0";
  try{await assert.rejects(postgresTaskStore("runtime"),/必须启用/u);}finally{process.env.ONEEARTH_ACCOUNTS_ENABLED="1";}
 });
});
