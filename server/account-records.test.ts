import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import express from "express";
import { Pool } from "pg";
import { assertPgTestDsn } from "../scripts/testing/pg-test-dsn.mjs";
import { accountHistoryPath, type AccountHistory, type RunAccess } from "../src/domain/account-history";
import { workspaceDiscoveryAccessHeader, validWorkspaceDiscoveryKey } from "../src/domain/workspace-discovery";
import { workspaceHeader } from "../src/domain/account-session";
import { accountRequest } from "./account-ownership";
import { accountHash, accountStore } from "./account-store";
import { postgresTaskStore } from "./postgres-task-store";
import { createRuntimeApi } from "./runtime-api-service";

const database = process.env.ONEEARTH_ACCOUNT_TEST_DATABASE_URL;
test("runtime status, original record and references follow the authenticated workspace across devices", {skip:!database}, async t => {
  assert.ok(database);
  assertPgTestDsn(database);
  const spatial = express();
  spatial.post("/api/coverage/cells",express.json(),(req,res) => {
    res.json({body:req.body,hasSession:!!req.get("cookie"),hasWorkspace:!!req.get(workspaceHeader)});
  });
  const upstream = spatial.listen(0,"127.0.0.1");
  t.after(async () => {
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
  });
  await once(upstream,"listening");
  const target = upstream.address();
  assert.ok(target && typeof target !== "string");
  const settings = { ONEEARTH_ACCOUNTS_ENABLED:"1", ONEEARTH_RUNTIME_DATABASE_URL:database,
    ONEEARTH_SPATIAL_URL:"http://127.0.0.1:"+target.port };
  for (const [key,value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const dir = await mkdtemp(join(tmpdir(),"oneearth-account-records-"));
  const api = await createRuntimeApi(dir);
  const store = await accountStore(new Pool({connectionString:database}));
  const tasks = await postgresTaskStore("runtime");
  const server = express().use(api.business).listen(0,"127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await api.close();
    await tasks.close();
    await store.close();
    await rm(dir,{recursive:true,force:true});
  });
  await once(server,"listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:"+address.port+"/api/tasks/";
  const ip = "127.0.0.1";
  const activate = async () => store.redeem((await store.issueInvite({actorId:"fixture",expiresAt:Date.now()+60000})).code,ip);
  const a = await activate(), b = await activate();
  type Session = typeof a;
  const request = (session:Session, path:string, method="GET", accessKey?:string) => fetch(new URL(path,base),{method,headers:{
    ...(accessKey ? {[workspaceDiscoveryAccessHeader]:accessKey} : {}),
    cookie:"oneearth_session="+session.token, [workspaceHeader]:session.principal.workspaceId
  }});
  await t.test("the entry checks the account but preserves the upstream JSON stream",async () => {
    const body = {cells:["synthetic-cell"]};
    const response = await fetch(new URL("/api/coverage/cells",base),{
      method:"POST", headers:{"Content-Type":"application/json",cookie:"oneearth_session="+a.token,
        [workspaceHeader]:a.principal.workspaceId},body:JSON.stringify(body),signal:AbortSignal.timeout(3000)
    });
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{body,hasSession:false,hasWorkspace:false});
  });
  async function history(session:Session) {
    const response=await request(session,accountHistoryPath);
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control")??"",/no-store/);
    const {records}:AccountHistory=await response.json();
    for (const item of records) {
      assert.deepEqual(Object.keys(item).sort(),["runId","updated"]);
      assert.ok(Number.isSafeInteger(item.updated));
    }
    return records.map(item=>item.runId);
  }
  // Admit a synthetic completed turn through the actual persistence layer, with no model call.
  async function turn(session:Session, label:string, conversationId:string=randomUUID(),protectedRun=false){
    const id=randomUUID(),turnId=randomUUID();
    const reference={kind:"web",title:label,url:"https://example.org/"+label};
    await accountRequest.run({principal:session.principal,sessionHash:accountHash(session.token)},async () => {
      const admitted=await tasks.chat.admit(id,{conversationId,turnId,query:label},4,{threadId:conversationId,turnId,fingerprint:id},
        undefined,undefined,protectedRun ? {accessHash:accountHash(randomUUID()),sources:[]} : undefined);
      assert.ok(admitted?.started);
      assert.ok(await tasks.chat.finish(id,"complete",{result:{message:label,answerNotes:{references:[reference]}}}));
    });
    return {id,conversationId,reference};
  }
  const first=await turn(a,"first"),second=await turn(b,"second");
  for (const [own,other,record] of [[a,b,first],[b,a,second]] as const) {
    assert.deepEqual(await history(own),[record.id]);
    assert.equal((await request(own,record.id)).status,200);
    assert.equal((await request(other,record.id)).status,404);
    assert.equal((await request(other,record.id,"DELETE")).status,404);
    const denied=await request(other,record.id+"/record");
    assert.equal(denied.status,404);
    assert.equal((await denied.text()).includes(record.reference.url),false);
    const original=await request(own,record.id+"/record");
    assert.equal(original.status,200);
    assert.deepEqual((await original.json()).result.answerNotes.references,[record.reference]);
  }
  await assert.rejects(turn(b,"mixed",first.conversationId),{status:404});
  const device=await store.deviceCode(a.principal,ip);
  await store.logout(a.token);
  assert.equal((await request(a,first.id+"/record")).status,401);
  const next=await store.redeem(device.code,ip);
  assert.deepEqual(await history(next),[first.id]);
  const restored=await request(next,first.id+"/record");
  assert.equal(restored.status,200);
  assert.equal((await restored.json()).question,"first");
  const follow=await turn(next,"follow",first.conversationId);
  assert.equal((await request(b,follow.id+"/record")).status,404);
  assert.equal((await request(next,follow.id+"/record")).status,200);
  assert.deepEqual(await history(next),[follow.id,first.id]);
  assert.deepEqual(await history(b),[second.id]);
  const protectedTurn = await turn(next,"protected",first.conversationId,true);
  const path = protectedTurn.id+"/record";
  assert.equal((await request(next,path)).status,404);
  assert.equal((await request(b,protectedTurn.id+"/access","POST")).status,404);
  const grant = await request(next,protectedTurn.id+"/access","POST");
  assert.equal(grant.status,200);
  const issued:RunAccess = await grant.json();
  assert.equal(issued.runId,protectedTurn.id);
  assert.ok(validWorkspaceDiscoveryKey(issued.accessKey));
  const original=await request(next,path,"GET",issued.accessKey);
  assert.equal(original.status,200);
  assert.deepEqual((await original.json()).result.answerNotes.references,[protectedTurn.reference]);
  assert.equal((await request(b,path,"GET",issued.accessKey)).status,404);
});
