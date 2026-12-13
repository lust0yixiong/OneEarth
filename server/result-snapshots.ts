import express from "express";
import { resultIdPattern,snapshotMaxBytes,validResultSnapshot } from "../src/domain/result-snapshot";
import { productDatabase } from "./product-database";
import {httpRequestBudget} from "./http-request-budget";
import { workspacePrincipal } from "./workspace-key";

export async function resultSnapshots(enabled = process.env.ONEEARTH_ACCOUNTS_ENABLED === "1"){
  // Keep account data invisible to legacy deployments, including after rollback.
  const table=enabled?"workspace_result_snapshots":"result_snapshots";
  const database=productDatabase("RUNTIME");
  try{
    await database.query("CREATE TABLE IF NOT EXISTS result_snapshots (id uuid PRIMARY KEY, snapshot jsonb NOT NULL)");
    if(enabled)await database.query("CREATE TABLE IF NOT EXISTS workspace_result_snapshots (id uuid PRIMARY KEY, snapshot jsonb NOT NULL, workspace_id uuid NOT NULL REFERENCES account_workspaces(id))");
  }catch(error){await database.end();throw error;}
  const router=express.Router();
  const writes=httpRequestBudget({concurrency:2,perMinute:120,perClientPerMinute:30,timeoutMs:10_000});
  router.use((_req,res,next)=>{
    res.set("Cache-Control","private, no-store");
    if(enabled&&!workspacePrincipal(res)?.workspaceId){res.sendStatus(401);return;}
    next();
  });
  router.param("id",(_req,res,next,id)=>{
    if(!resultIdPattern.test(id)){res.status(400).json({error:"结果链接编号无效。"});return;}
    next();
  });
  router.get("/:id",async(req,res)=>{
    const row=(enabled
      ?await database.query("SELECT snapshot FROM workspace_result_snapshots WHERE id=$1 AND workspace_id=$2",[req.params.id,workspacePrincipal(res)?.workspaceId])
      :await database.query("SELECT snapshot FROM result_snapshots WHERE id=$1",[req.params.id])).rows[0];
    if(!row){res.status(404).json({error:"此服务没有该结果快照。"});return;}
    res.json(row.snapshot);
  });
  router.put("/:id",express.json({limit:snapshotMaxBytes}),async(req,res)=>{
    if(!validResultSnapshot(req.body)){
      res.status(400).json({error:"结果快照的格式或范围无效。"});return;
    }
    const input=JSON.stringify(req.body);
    await writes(req,res,async signal=>{
      const client=await database.connect();
      try{
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout='4000ms'");
        // Admission and usage are serialized across API processes. Existing IDs
        // retain their original idempotency even when new storage is full.
        await client.query("SELECT pg_advisory_xact_lock(7142534)");
        signal.throwIfAborted();
        const workspaceId=enabled?workspacePrincipal(res)?.workspaceId:undefined;
        if(enabled){
          const other=await client.query(`SELECT 1 FROM workspace_result_snapshots WHERE id=$1 AND workspace_id<>$2
            UNION ALL SELECT 1 FROM result_snapshots WHERE id=$1`,[req.params.id,workspaceId]);
          if(other.rowCount){
            await client.query("ROLLBACK");
            if(!res.destroyed&&!signal.aborted)res.status(404).json({error:"此服务没有该结果快照。"});
            return;
          }
        }
        const existing=(enabled
          ?await client.query("SELECT snapshot=$2::jsonb AS equal FROM workspace_result_snapshots WHERE id=$1 AND workspace_id=$3",[req.params.id,input,workspaceId])
          :await client.query("SELECT snapshot=$2::jsonb AS equal FROM result_snapshots WHERE id=$1",[req.params.id,input])).rows[0];
        if(existing){
          await client.query("COMMIT");
          if(!res.destroyed&&!signal.aborted){
            if(existing.equal)res.sendStatus(200);
            else res.status(409).json({error:"该编号已属于另一份结果。"});
          }
          return;
        }
        const usage=(await client.query<{count:string;bytes:string;requested:number}>(
          `SELECT count(*) AS count,coalesce(sum(octet_length(snapshot::text)),0) AS bytes,octet_length($1::jsonb::text) AS requested FROM ${table}`,[input])).rows[0];
        if(Number(usage.count)>=10_000||Number(usage.bytes)+usage.requested>256*1024*1024){
          await client.query("ROLLBACK");
          if(!res.destroyed&&!signal.aborted)res.status(507).json({error:"结果快照存储已满，请联系服务管理员。"});
          return;
        }
        signal.throwIfAborted();
        if(enabled)await client.query("INSERT INTO workspace_result_snapshots(id,snapshot,workspace_id) VALUES ($1,$2::jsonb,$3)",[req.params.id,input,workspaceId]);
        else await client.query("INSERT INTO result_snapshots(id,snapshot) VALUES ($1,$2::jsonb)",[req.params.id,input]);
        await client.query("COMMIT");
        if(!res.destroyed&&!signal.aborted)res.sendStatus(201);
      }catch(error){await client.query("ROLLBACK").catch(()=>{});if(!signal.aborted)throw error;}
      finally{client.release();}
    });
  });
  return {router,close:()=>database.end()};
}
