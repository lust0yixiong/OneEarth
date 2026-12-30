import {PGlite} from "@electric-sql/pglite";
import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {EventEmitter} from "node:events";
import type {TestContext} from "node:test";
import type {Pool,PoolClient} from "pg";
import {accountRequest,claimAccountConversation} from "./account-ownership";
import {accountSchema} from "./account-store";
import {chatSchema,postgresChatMessages} from "./postgres-chat-messages";
import {conversationHistorySchema} from "./postgres-conversation-history";
import {postgresRuntimeOperations,runtimeOperationsSchema} from "./runtime-operations";
import {runtimeActionSchema} from "./runtime-action-admission";
import {runtimeActionRegistrySchema} from "./runtime-action-registry";
import {runtimeModelBudgetSchema} from "./runtime-model-budget";
import {createRuntimeModelCapacity} from "./runtime-model-capacity";
import {researchDeliverySchema} from "./runtime-research-context";
import {workspaceResearchSchema} from "./workspace-research-state";
import {advanceSchema} from "./research-advance";

// One SQL engine. Serialize complete transactions, never the lifetime of a
// borrowed client: chat.acquire retains one idle client for its advisory lock.
// This exercises application ordering, not PostgreSQL connection races.
function serializedPool(engine:PGlite){
  let tail=Promise.resolve();
  async function lock(){
    const before=tail;
    let release!:()=>void;
    tail=new Promise<void>(resolve=>{release=resolve;});
    await before;
    return release;
  }
  const local=new AsyncLocalStorage<{client:PoolClient;live:boolean}>();
  async function once<T>(fn:()=>Promise<T>){
    if(local.getStore()?.live)return fn();
    const done=await lock();
    try{return await fn();}finally{done();}
  }
  async function execute<T=Record<string,unknown>>(sql:string,args:unknown[]=[]){
    // The capacity migration passes several DDL statements in a single string.
    const result=!args.length&&/;\s*\S/u.test(sql)
      ?(await engine.exec(sql)).at(-1)!:await engine.query<T>(sql,args);
    return {...result,rows:result.rows as T[],rowCount:result.affectedRows||result.rows.length};
  }
  const query=<T=Record<string,unknown>>(sql:string,args:unknown[]=[])=>once(()=>execute<T>(sql,args));
  const db={query,exec:(sql:string)=>once(()=>engine.exec(sql))};
  async function connect(){
    if(local.getStore()?.live)throw Error("Nested connection requested in a single-engine transaction");
    let unlock:(()=>void)|undefined;
    let released=false;
    let serial=Promise.resolve();
    const clientQuery=(sql:string,args:unknown[]=[])=>{
      const result=serial.then(async()=>{
        if(released)throw Error("Released test client");
        const op=sql.trim().split(/[\s;]/u,1)[0].toUpperCase();
        if(op==="BEGIN"){
          assert(!unlock,"Nested BEGIN");
          unlock=await lock();
          try{return await execute(sql,args);}
          catch(error){unlock();unlock=undefined;throw error;}
        }
        if(!unlock)return once(()=>execute(sql,args));
        if(op==="COMMIT"||op==="ROLLBACK"){
          try{return await execute(sql,args);}
          finally{unlock();unlock=undefined;}
        }
        return execute(sql,args);
      });
      serial=result.then(()=>{},()=>{});
      return result;
    };
    return Object.assign(new EventEmitter(),{query:clientQuery,release(){
      if(released)return;
      released=true;
      if(unlock){
        const done=unlock;unlock=undefined;
        void execute("ROLLBACK").finally(done);
      }
    }}) as unknown as PoolClient;
  }
  const pool={query,connect} as unknown as Pool;
  async function transaction<T>(work:(client:PoolClient)=>Promise<T>){
    const client=await connect(),scope={client,live:true};
    try{
      await client.query("BEGIN");
      const result=await local.run(scope,()=>work(client));
      scope.live=false;
      const end=await client.query("COMMIT");
      assert.equal(end.command,"COMMIT");
      return result;
    }catch(error){
      scope.live=false;
      await client.query("ROLLBACK").catch(()=>{});
      throw error;
    }finally{client.release();}
  }
  return {pool,transaction,db,drain:()=>tail};
}

export async function advanceSession(t:TestContext){
  const previous=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
  t.after(()=>{if(previous===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=previous;});
  const engine=new PGlite();
  const {pool,transaction,db,drain}=serializedPool(engine);
  let releaseChat:(()=>void)|undefined;
  t.after(async()=>{releaseChat?.();await drain();await engine.close();});
  await db.exec(`
    CREATE TABLE runtime_tasks(id uuid PRIMARY KEY,body text NOT NULL,fingerprint text NOT NULL,
      status text NOT NULL CHECK(status IN ('queued','running','complete','failed','cancelled')),
      created bigint NOT NULL,updated bigint NOT NULL,lease_owner uuid,lease_until bigint,
      lease_fence bigint NOT NULL DEFAULT 0,recovered_fence bigint NOT NULL DEFAULT -1);
    CREATE TABLE runtime_steps(id uuid PRIMARY KEY REFERENCES runtime_tasks(id),checkpoint jsonb NOT NULL,wake_at bigint);
    CREATE TABLE runtime_events(seq bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      id uuid NOT NULL REFERENCES runtime_tasks(id),at bigint NOT NULL,payload jsonb NOT NULL);`+
    accountSchema+chatSchema+conversationHistorySchema+researchDeliverySchema+workspaceResearchSchema+
    runtimeModelBudgetSchema+runtimeOperationsSchema+runtimeActionSchema+runtimeActionRegistrySchema+advanceSchema);
  const principal={accountId:randomUUID(),workspaceId:randomUUID()};
  const sessions=[randomUUID(),randomUUID()] as const;
  await db.query("INSERT INTO account_accounts(id) VALUES($1)",[principal.accountId]);
  await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[principal.workspaceId,principal.accountId]);
  for(const hash of sessions)await db.query(
    "INSERT INTO account_sessions(hash,account_id,expires_at,active_until) VALUES($1,$2,$3,$3)",
    [hash,principal.accountId,Date.now()+600000]);
  const operations=postgresRuntimeOperations(pool,transaction);
  const chat=postgresChatMessages(pool,transaction,async()=>{throw Error("Unexpected background dispatch");});
  releaseChat=()=>chat.release();
  const capacity=await createRuntimeModelCapacity(pool,{total:2,foreground:2});
  async function asReader<T>(side:0|1,fn:()=>Promise<T>):Promise<T>{
    const sessionHash=sessions[side];
    let active=true;
    const chatHomeSession={sessionRef:randomUUID(),isActive:()=>active,async verifyCurrentSession(){
      if(!active)return null;
      const result=await db.query(`SELECT 1 FROM account_sessions s
        JOIN account_accounts a ON a.id=s.account_id AND a.enabled
        JOIN account_workspaces w ON w.account_id=a.id
        WHERE s.hash=$1 AND a.id=$2 AND w.id=$3 AND s.revoked_at IS NULL
          AND s.expires_at>$4 AND s.active_until>$4`,[sessionHash,principal.accountId,principal.workspaceId,Date.now()]);
      return active&&result.rows.length===1?{...principal}:null;
    }};
    try{return await accountRequest.run({principal:{...principal},sessionHash,chatHomeSession},fn);}
    finally{active=false;}
  }
  async function newThread(){
    const id=randomUUID();
    await claimAccountConversation(pool,principal,sessions[0],id);
    return id;
  }
  return {pool,db,chat,operations,capacity,asReader,newThread,principal};
}
