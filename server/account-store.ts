import {createHash,randomBytes,randomUUID} from "node:crypto";
import type {InviteRow} from "../src/domain/invite-admin";
import {isIP} from "node:net";
import type {Pool,PoolClient} from "pg";
import type {AccountPrincipal} from "../src/domain/account-session";

export const accountSchema=`
CREATE TABLE IF NOT EXISTS account_accounts(id uuid PRIMARY KEY,enabled boolean NOT NULL DEFAULT true,allowed_ip inet);
CREATE TABLE IF NOT EXISTS account_workspaces(id uuid PRIMARY KEY,account_id uuid NOT NULL UNIQUE REFERENCES account_accounts(id));
CREATE TABLE IF NOT EXISTS account_codes(hash text PRIMARY KEY,kind text NOT NULL CHECK(kind IN ('invite','device','backup','recovery')),
 account_id uuid REFERENCES account_accounts(id),expires_at bigint NOT NULL,allowed_ip inet,consumed_at bigint,revoked_at bigint);
CREATE TABLE IF NOT EXISTS account_sessions(hash text PRIMARY KEY,account_id uuid NOT NULL REFERENCES account_accounts(id),
 expires_at bigint NOT NULL,active_until bigint NOT NULL,revoked_at bigint);
CREATE INDEX IF NOT EXISTS account_sessions_account ON account_sessions(account_id);
CREATE TABLE IF NOT EXISTS account_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,at bigint NOT NULL,
 actor text NOT NULL,action text NOT NULL,account_id uuid,code_hash text);
CREATE TABLE IF NOT EXISTS account_invites(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, code_hash text NOT NULL UNIQUE REFERENCES account_codes(hash),
 issued_at bigint, note text NOT NULL DEFAULT '');
INSERT INTO account_invites(code_hash,issued_at)
 SELECT c.hash,min(a.at) FROM account_codes c
 LEFT JOIN account_audit a ON a.code_hash=c.hash AND a.action='invite-issued'
 WHERE c.kind='invite' AND NOT EXISTS(SELECT 1 FROM account_invites i WHERE i.code_hash=c.hash)
 GROUP BY c.hash ORDER BY min(a.at),c.hash ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS account_attempts(key text PRIMARY KEY,window_start bigint NOT NULL,attempts integer NOT NULL);
CREATE TABLE IF NOT EXISTS account_capability_grants(hash text PRIMARY KEY,session_hash text NOT NULL REFERENCES account_sessions(hash),
 task_id uuid NOT NULL,access_hash text NOT NULL,expires_at bigint NOT NULL);
CREATE TABLE IF NOT EXISTS account_resource_owners(kind text NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL REFERENCES account_accounts(id),
 workspace_id uuid NOT NULL REFERENCES account_workspaces(id),PRIMARY KEY(kind,id));
`;
export class AccountAccessError extends Error{
 constructor(readonly status=401,message="代码或登录凭据无效。"){super(message);}
}
export const accountHash=(value:string)=>createHash("sha256").update(value).digest("hex");
const secret=()=>randomBytes(32).toString("base64url");
const rememberedMs=30*86400000,activeMs=15*60000;
const cleanIp=(ip:string)=>ip.startsWith("::ffff:")?ip.slice(7):ip;
type IssueOptions={expiresAt:number;actorId:string;allowedIp?:string};
export async function accountStore(pool:Pool,options:{now?:()=>number}={}){
 const now=options.now??Date.now;
 await pool.query(accountSchema);
 async function transaction<T>(fn:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();
  try{await db.query("BEGIN");const result=await fn(db);const end=await db.query("COMMIT");
   if(end.command!=="COMMIT")throw Error("账号事务没有提交。");return result;
  }catch(error){await db.query("ROLLBACK").catch(()=>{});throw error;}finally{db.release();}
 }
 async function audit(db:PoolClient,actor:string,action:string,accountId:string|null,hash:string|null=null){
  await db.query("INSERT INTO account_audit(at,actor,action,account_id,code_hash) VALUES($1,$2,$3,$4,$5)",[now(),actor,action,accountId,hash]);
 }
 function issueOptions(input:IssueOptions){
  if(!input.actorId?.trim()||input.actorId.length>200||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=now()||
   input.allowedIp!==undefined&&!isIP(cleanIp(input.allowedIp)))throw new AccountAccessError(400,"代码签发参数无效。");
 }
 async function code(db:PoolClient,kind:string,accountId:string|null,expiresAt:number,ip:string|null=null){
  const value="oe_"+kind+"_"+secret();
  await db.query("INSERT INTO account_codes(hash,kind,account_id,expires_at,allowed_ip) VALUES($1,$2,$3,$4,$5)",
   [accountHash(value),kind,accountId,expiresAt,ip]);return {code:value,expiresAt};
 }
 async function principal(db:PoolClient,accountId:string,ip:string){
  const row=(await db.query("SELECT a.id,w.id workspace_id FROM account_accounts a JOIN account_workspaces w ON w.account_id=a.id WHERE a.id=$1 AND a.enabled AND (a.allowed_ip IS NULL OR a.allowed_ip=$2::inet) FOR UPDATE OF a",
   [accountId,cleanIp(ip)])).rows[0];
  if(!row)throw new AccountAccessError();
  return {accountId:row.id,workspaceId:row.workspace_id} satisfies AccountPrincipal;
 }
 async function revokeAll(db:PoolClient,id:string){
  await db.query("UPDATE account_sessions SET revoked_at=$2 WHERE account_id=$1 AND revoked_at IS NULL",[id,now()]);
  await db.query("UPDATE account_codes SET revoked_at=$2 WHERE account_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL",[id,now()]);
 }
 return {
  pool,
  async issueInvite(input:IssueOptions & {note?:string}){
   issueOptions(input);return transaction(async db=>{const result=await code(db,"invite",null,input.expiresAt,input.allowedIp?cleanIp(input.allowedIp):null);
    const hash=accountHash(result.code);
    const {rows}=await db.query("INSERT INTO account_invites(code_hash,issued_at,note) VALUES($1,$2,$3) RETURNING id",[hash,now(),input.note??""]);
    await audit(db,input.actorId,"invite-issued",null,hash);return {...result,id:rows[0].id as string};});
  },
  async listInvites():Promise<InviteRow[]>{
   const {rows}=await pool.query(`SELECT i.id,i.note,i.issued_at,c.expires_at,
    CASE WHEN c.consumed_at IS NOT NULL THEN 'used' WHEN c.revoked_at IS NOT NULL THEN 'revoked'
         WHEN c.expires_at<=$1 THEN 'expired' ELSE 'available' END state
    FROM account_invites i JOIN account_codes c ON c.hash=i.code_hash WHERE c.kind='invite' ORDER BY i.id DESC`,[now()]);
   return rows.map(row=>({id:row.id,note:row.note,issuedAt:row.issued_at===null?null:Number(row.issued_at),
    expiresAt:Number(row.expires_at),state:row.state}));
  },
  async revokeCode(value:string|{inviteId:string},actorId:string){
   if(!actorId?.trim())throw new AccountAccessError(400);
   return transaction(async db=>{
    const row=typeof value==="string"
     ?(await db.query("SELECT hash FROM account_codes WHERE hash=$1 FOR UPDATE",[accountHash(value)])).rows[0]
     :(await db.query(`SELECT c.hash FROM account_invites i JOIN account_codes c ON c.hash=i.code_hash
       WHERE i.id=$1 AND c.kind='invite' FOR UPDATE OF c`,[value.inviteId])).rows[0];
    if(!row)return false;
    const result=await db.query(`UPDATE account_codes SET revoked_at=$2
      WHERE hash=$1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>$2 RETURNING account_id`,[row.hash,now()]);
    if(!result.rowCount)return false;
    await audit(db,actorId,"code-revoked",result.rows[0].account_id,row.hash);
    return true;
   });
  },
  async issueRecovery(accountId:string,input:IssueOptions){
   issueOptions(input);return transaction(async db=>{
    const row=(await db.query("SELECT id FROM account_accounts WHERE id=$1 AND enabled FOR UPDATE",[accountId])).rows[0];
    if(!row)throw new AccountAccessError();await revokeAll(db,accountId);
    const result=await code(db,"recovery",accountId,input.expiresAt);
    await audit(db,input.actorId,"recovery-issued",accountId,accountHash(result.code));return result;
   });
  },
  async disableAccount(accountId:string,actorId:string){
   if(!actorId?.trim())throw new AccountAccessError(400);
   await transaction(async db=>{await db.query("UPDATE account_accounts SET enabled=false WHERE id=$1",[accountId]);
    await revokeAll(db,accountId);await audit(db,actorId,"account-disabled",accountId);});
  },
  async redeem(value:string,ip:string){
   if(typeof value!=="string"||value.length>200||!isIP(cleanIp(ip)))throw new AccountAccessError();
   const time=now(),key=accountHash(cleanIp(ip));
   const attempts=(await pool.query(`INSERT INTO account_attempts(key,window_start,attempts) VALUES($1,$2,1)
    ON CONFLICT(key) DO UPDATE SET window_start=CASE WHEN account_attempts.window_start<=$2-900000 THEN $2 ELSE account_attempts.window_start END,
    attempts=CASE WHEN account_attempts.window_start<=$2-900000 THEN 1 ELSE account_attempts.attempts+1 END RETURNING attempts`,[key,time])).rows[0].attempts;
   if(attempts>20)throw new AccountAccessError(429,"尝试次数较多，请稍后重试。");
   return transaction(async db=>{
    const hash=accountHash(value.trim()),row=(await db.query("SELECT *, (allowed_ip IS NULL OR allowed_ip=$2::inet) ip_matches FROM account_codes WHERE hash=$1 FOR UPDATE",[hash,cleanIp(ip)])).rows[0];
    if(!row||row.consumed_at!==null||row.revoked_at!==null||Number(row.expires_at)<=time)throw new AccountAccessError();
    if(!row.ip_matches)throw new AccountAccessError();
    let accountId=row.account_id as string|null;
    if(row.kind==="invite"){
     accountId=randomUUID();const workspaceId=randomUUID();
     await db.query("INSERT INTO account_accounts(id,allowed_ip) VALUES($1,$2)",[accountId,row.allowed_ip]);
     await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspaceId,accountId]);
    }
    const owner=await principal(db,accountId!,ip);
    await db.query("UPDATE account_codes SET consumed_at=$2 WHERE hash=$1",[hash,time]);
    const token=secret(),expiresAt=time+rememberedMs;
    await db.query("INSERT INTO account_sessions(hash,account_id,expires_at,active_until) VALUES($1,$2,$3,$4)",
     [accountHash(token),owner.accountId,expiresAt,time+activeMs]);
    let backupCodes:string[]|undefined;
    if(row.kind==="invite"||row.kind==="recovery"){
     backupCodes=[];for(let i=0;i<8;i++)backupCodes.push((await code(db,"backup",owner.accountId,time+365*86400000)).code);
    }
    await audit(db,owner.accountId,"redeemed-"+row.kind,owner.accountId,hash);
    return {principal:owner,token,expiresAt,...(backupCodes?{backupCodes}:{})};
   });
  },
  async authenticate(token:string|undefined,ip:string,restore=false):Promise<AccountPrincipal|null>{
   if(!token||!isIP(cleanIp(ip)))return null;
   const time=now(),hash=accountHash(token);
   const result=await pool.query(`SELECT a.id,w.id workspace_id FROM account_sessions s JOIN account_accounts a ON a.id=s.account_id
    JOIN account_workspaces w ON w.account_id=a.id WHERE s.hash=$1 AND s.revoked_at IS NULL AND s.expires_at>$2
    AND ($4 OR s.active_until>$2) AND a.enabled AND (a.allowed_ip IS NULL OR a.allowed_ip=$3::inet)`,[hash,time,cleanIp(ip),restore]);
   const row=result.rows[0];if(!row)return null;
   if(restore)await pool.query("UPDATE account_sessions SET active_until=LEAST(expires_at,$2) WHERE hash=$1 AND revoked_at IS NULL",[hash,time+activeMs]);
   return {accountId:row.id,workspaceId:row.workspace_id};
  },
  async logout(token:string|undefined){
   if(token)await pool.query("UPDATE account_sessions SET revoked_at=$2 WHERE hash=$1 AND revoked_at IS NULL",[accountHash(token),now()]);
  },
  async deviceCode(owner:AccountPrincipal,ip:string){
   return transaction(async db=>{await principal(db,owner.accountId,ip);return code(db,"device",owner.accountId,now()+5*60000);});
  },
  close:()=>pool.end(),
 };
}
export type AccountStore=Awaited<ReturnType<typeof accountStore>>;
