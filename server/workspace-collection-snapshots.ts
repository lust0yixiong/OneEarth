import express,{type Router} from "express";
import {bindAccountTask} from "./account-ownership";
import {isDeepStrictEqual} from "node:util";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {workspacePageHeader} from "../src/domain/workspace-action-effect";
import {readWorkspaceCollectionSnapshot,workspaceCollectionSnapshotsPath,type WorkspaceCollectionSnapshot} from "../src/domain/workspace-collection-action";
import {assertRuntimeFreshAdmissionOpen,RuntimeFreshAdmissionPaused} from "./runtime-fresh-admission";
import {AgUiInputError,workspacePageHash} from "./ag-ui-input";
import {executorAccessHash} from "./executor-run-authority";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

export const workspaceCollectionSnapshotsSchema=`
 CREATE TABLE IF NOT EXISTS runtime_workspace_collection_snapshots (
  run_id uuid PRIMARY KEY,conversation_id uuid NOT NULL,turn_id uuid NOT NULL,
  page_hash text NOT NULL,access_hash text NOT NULL,digest text NOT NULL,snapshot jsonb NOT NULL,expires_at bigint NOT NULL
 );
 CREATE INDEX IF NOT EXISTS runtime_workspace_collection_snapshots_expiry ON runtime_workspace_collection_snapshots(expires_at);
`;
const snapshotLifetimeMs=15*60*1000;
type SnapshotRow={conversation_id:string;turn_id:string;page_hash:string;access_hash:string;digest:string;snapshot:WorkspaceCollectionSnapshot};
const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);
const inaccessible=()=>new AgUiInputError("无法核对本轮原工作台集合，请回到原页面重新提交。",404,"WORKSPACE_COLLECTION_SNAPSHOT_NOT_FOUND");

export function workspaceCollectionSnapshotRoutes(router:Router,operations:RuntimeOperationsStore){
 router.post(workspaceCollectionSnapshotsPath+"/:conversationId/:runId",
  express.json({limit:"16mb"}),async(req,res)=>{
  const {conversationId,runId}=req.params,provided=req.body,turnId=provided?.turnId;
  const key=req.get(workspaceDiscoveryAccessHeader),page=workspacePageHash(req.get(workspacePageHeader));
  if(!id(conversationId)||!id(runId)||!id(turnId)||!validWorkspaceDiscoveryKey(key)||!page||!req.is("application/json")){
   res.sendStatus(404);return;
  }
  const snapshot=readWorkspaceCollectionSnapshot(provided.snapshot);
  if(!snapshot||Object.keys(provided).some(key=>key!=="turnId"&&key!=="snapshot")){
   res.status(422).json({code:"WORKSPACE_COLLECTION_SNAPSHOT_INVALID"});return;
  }
  const access=executorAccessHash(key);
  try{
   assertRuntimeFreshAdmissionOpen();
   const saved=await operations.transaction(async db=>{
    await bindAccountTask(db,runId,{conversationId});
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7142604))",[runId]);
    const now=Date.now();
    await db.query("DELETE FROM runtime_workspace_collection_snapshots WHERE expires_at<=$1",[now]);
    const prior=(await db.query<SnapshotRow>("SELECT * FROM runtime_workspace_collection_snapshots WHERE run_id=$1",[runId])).rows[0];
    if(prior){
     if(prior.conversation_id!==conversationId||prior.turn_id!==turnId||prior.page_hash!==page||prior.access_hash!==access||
      prior.digest!==snapshot.revision||!isDeepStrictEqual(prior.snapshot,snapshot))return false;
     return true;
    }
    if((await db.query("SELECT 1 FROM runtime_agui_runs WHERE id=$1",[runId])).rowCount)return false;
    await db.query(`INSERT INTO runtime_workspace_collection_snapshots(run_id,conversation_id,turn_id,page_hash,access_hash,digest,snapshot,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[runId,conversationId,turnId,page,access,snapshot.revision,snapshot,now+snapshotLifetimeMs]);
    return true;
   });
   res.set("Cache-Control","no-store");
   if(saved)res.json({runId,conversationId,turnId,revision:snapshot.revision});
   else res.status(409).json({code:"WORKSPACE_COLLECTION_SNAPSHOT_CONFLICT"});
  }catch(error){
   res.status(503).json({code:error instanceof RuntimeFreshAdmissionPaused?"RUNTIME_FRESH_ADMISSION_PAUSED":"WORKSPACE_COLLECTION_SNAPSHOT_UNAVAILABLE"});
  }
 });
}

export async function bindWorkspaceCollectionSnapshot(operations:RuntimeOperationsStore,runId:string,body:RuntimeTurnInput,
 accessKey:string|undefined,pageHash:string|undefined){
 const reference=body.context.workspaceCollectionReference;
 if(!reference)return;
 if(body.context.workspaceCollection||!validWorkspaceDiscoveryKey(accessKey)||!pageHash)throw inaccessible();
 const saved=await operations.transaction(async db=>(await db.query<SnapshotRow>(`SELECT * FROM runtime_workspace_collection_snapshots
  WHERE run_id=$1 AND conversation_id=$2 AND turn_id=$3 AND page_hash=$4 AND access_hash=$5 AND digest=$6 AND expires_at>$7`,
  [runId,body.conversationId,body.turnId,pageHash,executorAccessHash(accessKey),reference.revision,Date.now()])).rows[0]);
 const snapshot=readWorkspaceCollectionSnapshot(saved?.snapshot);
 if(!snapshot||snapshot.revision!==reference.revision||
  snapshot.batch&&!isDeepStrictEqual(snapshot.batch.visibleIds,body.context.workspaceView?.candidateItems?.map(item=>item.id)??[]))throw inaccessible();
 body.context={...body.context,workspaceCollection:snapshot};
}
