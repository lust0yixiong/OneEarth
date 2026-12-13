import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { Pool } from "pg";
import { assertPgTestDsn } from "../scripts/testing/pg-test-dsn.mjs";
import { workspaceHeader } from "../src/domain/account-session";
import { inviteApi, type InviteRow } from "../src/domain/invite-admin";
import { accountStore } from "./account-store";
import { createAccountAccess } from "./account-routes";
import { inviteAdmin } from "./invite-admin";

const database = process.env.ONEEARTH_ACCOUNT_TEST_DATABASE_URL;
test("explicit local administrator issues, lists, revokes and recovers without publishing codes", {skip:!database}, async t=>{
  assert.ok(database);
  assertPgTestDsn(database);
  const key = "ONEEARTH_INVITE_ADMIN_ACCOUNT_ID";
  const previous = process.env[key];
  delete process.env[key];
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  const pool = new Pool({connectionString:database});
  const store = await accountStore(pool);
  const auth = await createAccountAccess({enabled:true,store});
  const server = express().use(auth.router,auth.privateApi,inviteAdmin(store)).listen(0,"127.0.0.1");
  t.after(async ()=>{
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    await store.close();
  });
  await once(server,"listening");
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  const ip="127.0.0.1";
  const seed=async()=>store.redeem((await store.issueInvite({actorId:"fixture",expiresAt:Date.now()+60000})).code,ip);
  const user=await seed(),admin=await seed();
  function request(session:typeof admin,suffix="",body?:object,extra:Record<string,string>={}){
    return fetch(origin+inviteApi+suffix,{method:body?"POST":"GET",body:JSON.stringify(body),headers:{
      cookie:"oneearth_session="+session.token,[workspaceHeader]:session.principal.workspaceId,
      "content-type":"application/json",origin,...extra
    }});
  }
  const create={hours:24,note:"合成备注"};
  const list=async():Promise<InviteRow[]>=>{
    const response=await request(admin);
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control")??"",/no-store/);
    const {invites}=await response.json();
    for(const item of invites)assert.deepEqual(Object.keys(item).sort(),["expiresAt","id","issuedAt","note","state"]);
    return invites;
  };
  const issue=async()=>{
    const response=await request(admin,"",create);
    assert.equal(response.status,201);
    assert.match(response.headers.get("cache-control")??"",/no-store/);
    return response.json() as Promise<{id:string;code:string}>;
  };
  assert.equal((await fetch(origin+inviteApi)).status,401);
  assert.equal((await request(user)).status,403);
  assert.equal((await request(admin)).status,403);
  process.env[key]=admin.principal.accountId;
  assert.equal((await request(user,"",create)).status,403);
  assert.equal((await request(admin,"",create,{"X-Forwarded-For":ip})).status,403);
  assert.equal((await request(admin,"",create,{origin:"https://example.invalid"})).status,403);
  assert.equal((await request(admin,"",{hours:-1})).status,400);
  const active=await issue();
  assert.equal((await request(admin,"",{...create,note:active.code})).status,400);
  const path="/"+active.id+"/revoke";
  assert.equal((await request(user,path,{confirm:true})).status,403);
  assert.equal((await request(admin,path,{})).status,400);
  const [current]=await list();
  assert.equal(current.state,"available");
  assert.equal(current.note,create.note);
  assert.equal((await request(admin,path,{confirm:true})).status,204);
  assert.equal((await request(admin,path,{confirm:true})).status,409);
  await assert.rejects(store.redeem(active.code,ip),{status:401});
  const expired=await issue();
  await pool.query("UPDATE account_codes SET expires_at=0 WHERE hash=(SELECT code_hash FROM account_invites WHERE id=$1)",[expired.id]);
  assert.equal((await request(admin,"/"+expired.id+"/revoke",{confirm:true})).status,409);
  const used=await issue(),member=await store.redeem(used.code,ip);
  assert.equal((await request(admin,"/"+used.id+"/revoke",{confirm:true})).status,409);
  assert.deepEqual(await store.authenticate(member.token,ip),member.principal);
  assert.deepEqual((await list()).slice(0,3).map(row=>row.state),["used","expired","revoked"]);
  const race=await issue();
  const [claimed,revoked]=await Promise.all([
    store.redeem(race.code,ip).then(()=>true,error=>{assert.equal(error.status,401);return false;}),
    request(admin,"/"+race.id+"/revoke",{confirm:true})
  ]);
  assert.equal(revoked.status,claimed?409:204);
  assert.equal((await list())[0].state,claimed?"used":"revoked");
  const recovery={accountId:member.principal.accountId,verified:true};
  assert.equal((await request(user,"/recovery",recovery)).status,403);
  assert.equal((await request(admin,"/recovery",{...recovery,verified:false})).status,400);
  const result=await request(admin,"/recovery",recovery);
  assert.equal(result.status,201);
  assert.equal(await store.authenticate(member.token,ip),null);
  const recovered=await store.redeem((await result.json()).code,ip);
  assert.deepEqual(recovered.principal,member.principal);
  assert.equal((await list()).length,6);
  const audit=await pool.query("SELECT action,actor,code_hash FROM account_audit WHERE actor=$1",[admin.principal.accountId]);
  assert.ok(audit.rows.some(row=>row.action==="code-revoked"));
  assert.ok(audit.rows.some(row=>row.action==="recovery-issued"));
  assert.equal(JSON.stringify(audit.rows).includes("oe_invite_"),false);
});
