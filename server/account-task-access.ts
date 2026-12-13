import {randomBytes} from "node:crypto";
import type {Pool} from "pg";
import type {AccountPrincipal} from "../src/domain/account-session";
import {accountHash,AccountAccessError} from "./account-store";
import {assertOwnedResource} from "./account-ownership";
export async function restoreAccountTaskAccess(pool:Pool,owner:AccountPrincipal,sessionHash:string,taskId:string){
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  await assertOwnedResource(db,"task",taskId,owner);
  const active=await db.query("SELECT s.hash FROM account_sessions s JOIN account_accounts a ON a.id=s.account_id WHERE s.hash=$1 AND s.account_id=$2 AND s.revoked_at IS NULL AND s.expires_at>$3 AND s.active_until>$3 AND a.enabled FOR UPDATE OF a,s",[sessionHash,owner.accountId,Date.now()]);
  if(!active.rowCount)throw new AccountAccessError();
  const hashes=new Set<string>();
  if((await db.query("SELECT to_regclass('runtime_executor_run_authority') present")).rows[0]?.present){
   for(const row of (await db.query("SELECT access_hash FROM runtime_executor_run_authority WHERE run_id=$1",[taskId])).rows)hashes.add(row.access_hash);
  }
  if(!hashes.size)for(const row of (await db.query(`SELECT o.body#>>'{input,accessHash}' access_hash FROM runtime_operations o
   JOIN account_resource_owners a ON a.kind='task' AND a.id=o.operation_id
   WHERE a.account_id=$2 AND a.workspace_id=$3 AND (o.operation_id=$1 OR EXISTS(SELECT 1 FROM runtime_operation_runs r WHERE r.operation_id=o.operation_id AND r.run_id=$1))`,
   [taskId,owner.accountId,owner.workspaceId])).rows)if(typeof row.access_hash==="string")hashes.add(row.access_hash);
  if(hashes.size!==1||![...hashes].every(value=>/^[a-f0-9]{64}$/u.test(value)))throw new AccountAccessError(404,"该原任务没有可恢复的操作授权。");
  const accessKey=randomBytes(32).toString("hex"),expiresAt=Date.now()+15*60000;
  await db.query("INSERT INTO account_capability_grants(hash,session_hash,task_id,access_hash,expires_at) VALUES($1,$2,$3,$4,$5)",
   [accountHash(accessKey),sessionHash,taskId,[...hashes][0],expiresAt]);
  await db.query("INSERT INTO account_audit(at,actor,action,account_id) VALUES($1,$2,'task-access-restored',$3)",[Date.now(),owner.accountId,owner.accountId]);
  const result=await db.query("COMMIT");if(result.command!=="COMMIT")throw Error("权限恢复事务没有提交。");
  return {runId:taskId,accessKey,expiresAt};
 }catch(error){await db.query("ROLLBACK").catch(()=>{});throw error;}finally{db.release();}
}
export async function restoredAccountKeys(pool:Pool,owner:AccountPrincipal,sessionHash:string,keys:Iterable<string>,taskIds:Set<string>){
 const restored=new Map<string,string>();
 for(const key of keys){
  if(!/^[a-f0-9]{64}$/u.test(key))continue;
  const grant=(await pool.query(`SELECT g.task_id,g.access_hash FROM account_capability_grants g JOIN account_sessions s ON s.hash=g.session_hash
   JOIN account_accounts a ON a.id=s.account_id WHERE g.hash=$1 AND g.session_hash=$2 AND g.expires_at>$3
   AND s.account_id=$4 AND s.revoked_at IS NULL AND s.expires_at>$3 AND s.active_until>$3 AND a.enabled`,
   [accountHash(key),sessionHash,Date.now(),owner.accountId])).rows[0];
  if(grant&&taskIds.has(grant.task_id)){await assertOwnedResource(pool,"task",grant.task_id,owner);restored.set(key,grant.access_hash);}
 }
 return restored;
}
