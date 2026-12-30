import {AsyncLocalStorage} from "node:async_hooks";
import {createHash} from "node:crypto";
import type {PoolClient,Pool} from "pg";
import type {AccountPrincipal} from "../src/domain/account-session";
import {AccountAccessError} from "./account-store";
export interface ChatHomeRequestSession {
  /** Opaque, request-scoped reference. Never derived from credentials or stored across requests. */
  readonly sessionRef: string;
  /** Read-only recheck of the exact session authenticated for this request. */
  verifyCurrentSession(): Promise<AccountPrincipal | null>;
  /** False once the request finishes or aborts. */
  isActive(): boolean;
}
export const accountRequest=new AsyncLocalStorage<{principal:AccountPrincipal;sessionHash:string;restoredKeys?:Map<string,string>;chatHomeSession?:ChatHomeRequestSession}>();
export function accountAccessHash(key:string){return accountRequest.getStore()?.restoredKeys?.get(key)??createHash("sha256").update(key).digest("hex");}
export const accountsEnabled=()=>process.env.ONEEARTH_ACCOUNTS_ENABLED==="1";
export function accountTaskEnabledSql(alias:"t"|"runtime_tasks"){
 return accountsEnabled()?`EXISTS(SELECT 1 FROM account_resource_owners ao JOIN account_accounts aa ON aa.id=ao.account_id WHERE ao.kind='task' AND ao.id=${alias}.id AND aa.enabled)`:"true";
}
export async function accountTaskActive(db:Pick<Pool,"query">|PoolClient,id:string){
 if(!accountsEnabled())return true;
 return !!(await db.query("SELECT 1 FROM account_resource_owners o JOIN account_accounts a ON a.id=o.account_id WHERE o.kind='task' AND o.id=$1 AND a.enabled",[id])).rowCount;
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
export async function resourceOwner(db:Pick<Pool,"query">|PoolClient,kind:string,id:string):Promise<AccountPrincipal|undefined>{
 const row=(await db.query("SELECT account_id,workspace_id FROM account_resource_owners WHERE kind=$1 AND id=$2",[kind,id.toLowerCase()])).rows[0];
 return row?{accountId:row.account_id,workspaceId:row.workspace_id}:undefined;
}
export function sameAccount(a:AccountPrincipal|undefined,b:AccountPrincipal){return !!a&&a.accountId===b.accountId&&a.workspaceId===b.workspaceId;}
/** Revalidate the same request session before releasing a retained answer. */
export async function currentArchiveReader(){
 if(!accountsEnabled())return true;
 const request=accountRequest.getStore(),session=request?.chatHomeSession;
 if(!request||!session?.isActive())return false;
 try{
  const current=await session.verifyCurrentSession();
  return session.isActive()&&sameAccount(current??undefined,request.principal);
 }catch{return false;}
}
export async function assertOwnedResource(db:Pick<Pool,"query">|PoolClient,kind:string,id:string,owner:AccountPrincipal){
 if(!uuid.test(id)||!sameAccount(await resourceOwner(db,kind,id),owner))throw new AccountAccessError(404,"没有找到对应记录。");
}
export async function legacyResourceExists(db:Pick<Pool,"query">|PoolClient,kind:string,id:string){
 const tables=kind==="task"?[
  ["runtime_tasks","id=$1::uuid"],["runtime_chat_messages","id=$1::uuid"],["runtime_workspace_collection_snapshots","run_id=$1::uuid"],
 ]:[
  ["runtime_tasks","runtime_history_json(body)->>'conversationId'=$1"],["runtime_chat_messages","runtime_history_json(body)->>'conversationId'=$1"],
  ["runtime_operations","body->>'conversationId'=$1"],["runtime_workspace_research_states","conversation_id=$1::uuid"],
  ["runtime_workspace_collection_snapshots","conversation_id=$1::uuid"],
 ];
 for(const [table,condition] of tables){
  if((await db.query("SELECT to_regclass($1) present",[table])).rows[0]?.present&&
   (await db.query(`SELECT 1 FROM ${table} WHERE ${condition} LIMIT 1`,[id])).rowCount)return true;
 }
 return false;
}
/** Reserve an empty conversation before any preflight reads; existing anonymous rows are never claimed. */
export async function claimAccountConversation(pool:Pool,owner:AccountPrincipal,sessionHash:string,id:string){
 if(!uuid.test(id))throw new AccountAccessError(404,"没有找到对应会话。");
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const active=await db.query(`SELECT s.hash FROM account_sessions s JOIN account_accounts a ON a.id=s.account_id
   JOIN account_workspaces w ON w.account_id=a.id WHERE s.hash=$1 AND a.id=$2 AND w.id=$3
   AND a.enabled AND s.revoked_at IS NULL AND s.expires_at>$4 AND s.active_until>$4 FOR UPDATE OF a,s`,
   [sessionHash,owner.accountId,owner.workspaceId,Date.now()]);
  if(!active.rowCount)throw new AccountAccessError();
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7142592))",["conversation:"+id.toLowerCase()]);
  const current=await resourceOwner(db,"conversation",id);
  if(current){if(!sameAccount(current,owner))throw new AccountAccessError(404,"没有找到对应会话。");}
  else{
   if(await legacyResourceExists(db,"conversation",id))throw new AccountAccessError(404,"原会话尚未确认归属。");
   await db.query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('conversation',$1,$2,$3)",[id.toLowerCase(),owner.accountId,owner.workspaceId]);
  }
  const committed=await db.query("COMMIT");if(committed.command!=="COMMIT")throw Error("会话归属事务没有提交。");
 }catch(error){await db.query("ROLLBACK").catch(()=>{});throw error;}finally{db.release();}
}

/** Order workspace writes by account before taking the range lock. Do not claim
 * resources or decide whether an action is a replay here. bindAccountTask still
 * checks enabled state, session and ownership at the original write boundary. */
export async function lockWorkspaceAdmissionAccount(db:PoolClient,conversationId:string){
 if(!accountsEnabled())return;
 const owner=accountRequest.getStore()?.principal??await resourceOwner(db,"conversation",conversationId);
 if(!owner)throw new AccountAccessError(403,"原记录没有可核对的账号归属。");
 // Include disabled accounts: an existing action must still reach its original
 // replay/conflict checks. A new write must pass bindAccountTask below.
 await db.query("SELECT a.id FROM account_accounts a WHERE a.id=$1 FOR UPDATE OF a",[owner.accountId]);
}

/** Must run in the same transaction as admission. Never assign pre-account records. */
export async function bindAccountTask(db:PoolClient,id:string,body:unknown){
 if(!accountsEnabled())return;
 const value=body as {conversationId?:string;runId?:string};
 const request=accountRequest.getStore();
 let owner=request?.principal;
 if(!owner&&value.conversationId)owner=await resourceOwner(db,"conversation",value.conversationId);
 if(!owner)owner=await resourceOwner(db,"task",id);
 if(!owner)throw new AccountAccessError(403,"原记录没有可核对的账号归属。");
 const active=(await db.query("SELECT a.id FROM account_accounts a JOIN account_workspaces w ON w.account_id=a.id WHERE a.id=$1 AND w.id=$2 AND a.enabled FOR UPDATE OF a",
  [owner.accountId,owner.workspaceId])).rowCount;
 if(!active)throw new AccountAccessError(403,"账号当前不可用。");
 if(request&&!((await db.query("SELECT hash FROM account_sessions WHERE hash=$1 AND account_id=$2 AND revoked_at IS NULL AND expires_at>$3 AND active_until>$3",
  [request.sessionHash,owner.accountId,Date.now()])).rowCount))throw new AccountAccessError();
 for(const [kind,resourceId] of [["conversation",value.conversationId],["task",id]] as const){
  if(!resourceId||!uuid.test(resourceId))throw new AccountAccessError(400,"任务和会话编号无效。");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7142592))",[kind+":"+resourceId.toLowerCase()]);
  const previous=await resourceOwner(db,kind,resourceId);
  if(previous){if(!sameAccount(previous,owner))throw new AccountAccessError(404,"没有找到对应记录。");}
  else{
   if(await legacyResourceExists(db,kind,resourceId))throw new AccountAccessError(404,"原记录尚未确认归属。");
   await db.query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES($1,$2,$3,$4)",[kind,resourceId.toLowerCase(),owner.accountId,owner.workspaceId]);
  }
 }
 if(value.runId)await assertOwnedResource(db,"task",value.runId,owner);
}
