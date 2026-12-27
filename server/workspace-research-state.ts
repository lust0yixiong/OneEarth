import {assertRuntimeFreshAdmissionOpen,RuntimeFreshAdmissionPaused} from "./runtime-fresh-admission";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {setTimeout as pause} from "node:timers/promises";
import type {Router} from "express";
import type {Pool,PoolClient} from "pg";
import {productDatabase} from "./product-database";
import {spatialCoverageClient} from "./spatial-coverage-client";
import {coverageAllowsNewDirectoryAction,coverageForNewDirectoryAction} from "./coverage-freshness";
import {workspaceDiscoveryAccessHeader,validWorkspaceDiscoveryKey} from "../src/domain/workspace-discovery";
import type {GridCoverageEvidence} from "../src/domain/grid-coverage";
import {normalizeResearchCoverage,readWorkspaceResearchAction,readWorkspaceResearchObservation,workspaceIdPattern,
  type WorkspaceResearchAction,type WorkspaceResearchErrorCode,type WorkspaceResearchReference,
  type WorkspaceResearchState,type WorkspaceResearchOperationView} from "../src/domain/workspace-research-state";

export const workspaceResearchSchema=`
  CREATE TABLE IF NOT EXISTS runtime_workspace_research_states (
    conversation_id uuid PRIMARY KEY,
    revision bigint NOT NULL CHECK(revision > 0),
    action_id uuid NOT NULL,
    range jsonb
  );
  CREATE TABLE IF NOT EXISTS runtime_workspace_research_actions (
    conversation_id uuid NOT NULL,
    action_id uuid NOT NULL,
    digest text NOT NULL,
    origin jsonb NOT NULL,
    decision jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(conversation_id,action_id)
  );`;

const messages:Record<WorkspaceResearchErrorCode,string>={
  WORKSPACE_REVISION_CONFLICT:"会话研究范围已变化，请读取当前范围后重新确认。",
  WORKSPACE_ACTION_ID_CONFLICT:"该动作编号已用于另一份提交。",
  WORKSPACE_COVERAGE_STALE:"覆盖句柄已过期或发布修订已更新，请明确重新采用。",
  WORKSPACE_COVERAGE_UNAVAILABLE:"时空服务暂时无法确认原选格的覆盖。",
  WORKSPACE_ACTION_NOT_AUTHORIZED:"本轮没有仍有效的研究范围操作授权。",
  WORKSPACE_STATE_UNAVAILABLE:"会话研究范围暂时无法读取。",
};
export type WorkspaceResearchDecision={status:200;state:WorkspaceResearchState} |
  {status:409|503;code:WorkspaceResearchErrorCode;error:string;state?:WorkspaceResearchState};
export type WorkspaceResearchOrigin={source:"workspace"} | {source:"chat";runId:string;turnId:string} | {source:"operation";operationId:string;stepId:string};
type StateRow={revision:string;action_id:string;range:WorkspaceResearchState["range"]};
type ActionRow={digest:string;decision:WorkspaceResearchDecision};
type Reader=Pool|PoolClient;
type Coverage=ReturnType<typeof spatialCoverageClient>;
type ResearchScope=NonNullable<WorkspaceResearchState["range"]>["scope"];
type BoundState=WorkspaceResearchState&{range:NonNullable<WorkspaceResearchState["range"]>};

export function workspaceResearchRejected(status:409|503,code:WorkspaceResearchErrorCode,state?:WorkspaceResearchState):WorkspaceResearchDecision {
  return {status,code,error:messages[code],...(state?{state}:{})};
}
export function workspaceResearchActionDigest(action:WorkspaceResearchAction) {
  const {kind,expectedRevision}=action;
  // Hash only the frozen conditions and publication identity. A scope handle
  // may expire or be reissued without changing the intended action.
  const range=kind==="adopt-research-range"?{
    place:action.range.scope.place,revision:action.range.scope.coverageScope.revision,
    summary:action.range.scope.coverageScope.summary,
  }:null;
  return createHash("sha256").update(JSON.stringify({kind,expectedRevision,range})).digest("hex");
}
export async function readWorkspaceResearchStateInTransaction(db:Reader,conversationId:string):Promise<WorkspaceResearchState> {
  const row=(await db.query<StateRow>(`SELECT revision,action_id,range FROM runtime_workspace_research_states
    WHERE conversation_id=$1`,[conversationId])).rows[0];
  return {conversationId,revision:Number(row?.revision??0),actionId:row?.action_id??null,range:row?.range??null};
}
export async function previousWorkspaceResearchAction(db:Reader,conversationId:string,actionId:string,digest:string):Promise<WorkspaceResearchDecision|undefined> {
  const saved=(await db.query<ActionRow>(`SELECT digest,decision FROM runtime_workspace_research_actions
    WHERE conversation_id=$1 AND action_id=$2`,[conversationId,actionId])).rows[0];
  if(saved)return saved.digest===digest?saved.decision:workspaceResearchRejected(409,"WORKSPACE_ACTION_ID_CONFLICT");
}
async function lock(db:PoolClient,conversationId:string){
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7142581))",[conversationId]);
}

export async function lockWorkspaceResearchState(db:PoolClient,conversationId:string){
  await lock(db,conversationId);
  return readWorkspaceResearchStateInTransaction(db,conversationId);
}

export class WorkspaceResearchCoverageStale extends Error {
  readonly code="WORKSPACE_COVERAGE_STALE";
  constructor(){super(messages.WORKSPACE_COVERAGE_STALE);}
}

export class WorkspaceResearchConflict extends Error {
  readonly code="WORKSPACE_REVISION_CONFLICT";
  constructor(readonly state:WorkspaceResearchState){super(messages.WORKSPACE_REVISION_CONFLICT);}
}

export async function assertWorkspaceResearchBinding(
  db:PoolClient,conversationId:string,reference:WorkspaceResearchReference,
) {
  await lock(db,conversationId);
  await requireWorkspaceResearchReference(db,conversationId,reference);
}
async function requireWorkspaceResearchReference(db:Reader,conversationId:string,reference:WorkspaceResearchReference):Promise<BoundState>{
  const state=await readWorkspaceResearchStateInTransaction(db,conversationId);
  if(!state.range||state.revision!==reference.revision||state.actionId!==reference.actionId)
    throw new WorkspaceResearchConflict(state);
  return {...state,range:state.range};
}

export function sameWorkspaceCoverageSummary(a:ResearchScope["coverageScope"]["summary"],b:ResearchScope["coverageScope"]["summary"]) {
  return isDeepStrictEqual(normalizeResearchCoverage(a),normalizeResearchCoverage(b));
}

export async function readWorkspaceResearchCoverage(scope:Omit<ResearchScope,"conditionRevision">,coverage:Coverage,signal:AbortSignal,allowRebind=false):Promise<GridCoverageEvidence> {
  const {selection,coverageScope}=scope;
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
  let attachment=coverageScope;
  const unknown=(reason:"unavailable"|"pending"|"expired")=>({
    cellId:selection.id,gridKey:selection.grid.key,revision:coverageScope.revision,status:"unknown" as const,reason,
  });
  let timedOut:"unavailable"|"pending"="unavailable";
  try {
    for(;;){
      const checked=await coverage({cell:selection,scope:attachment},deadline);
      if(checked.status==="ready") {
        if(checked.scopeId!==attachment.id||checked.revision!==coverageScope.revision||
          !checked.summary||!sameWorkspaceCoverageSummary(checked.summary,coverageScope.summary))return unknown("expired");
        // A stored batch must still be usable under this exact handle. Never widen it on recovery.
        return checked.summary.candidateCount===null ? checked : coverageForNewDirectoryAction(checked);
      }
      if(checked.reason==="expired") {
        if(!allowRebind||attachment!==coverageScope||!coverage.rebind||coverageScope.summary.candidateCount!==null)return unknown("expired");
        const renewed=await coverage.rebind(coverageScope,deadline);
        if(typeof renewed==="string")return unknown(renewed);
        if(renewed.revision!==coverageScope.revision||!sameWorkspaceCoverageSummary(renewed.summary,coverageScope.summary))
          return unknown("expired");
        attachment=renewed;
        continue;
      }
      if(checked.reason==="unavailable")return unknown("unavailable");
      timedOut="pending";
      await pause(120,undefined,{signal:deadline});
    }
  } catch {
    signal.throwIfAborted();
    return unknown(timedOut);
  }
}

export async function saveWorkspaceResearchDecision(db:PoolClient,conversationId:string,action:WorkspaceResearchAction,
  digest:string,origin:WorkspaceResearchOrigin,decision:WorkspaceResearchDecision){
  await db.query(`INSERT INTO runtime_workspace_research_actions
    (conversation_id,action_id,digest,origin,decision) VALUES($1,$2,$3,$4,$5)`,[conversationId,action.actionId,digest,origin,decision]);
}

/** Caller must hold the conversation lock and authenticate the original operation before business application. */
export async function applyWorkspaceResearchActionInTransaction(db:PoolClient,conversationId:string,action:WorkspaceResearchAction,
  origin:WorkspaceResearchOrigin,checked:GridCoverageEvidence|undefined,signal:AbortSignal=new AbortController().signal):Promise<WorkspaceResearchDecision>{
  await lock(db,conversationId);
  const digest=workspaceResearchActionDigest(action);
  const replay=await previousWorkspaceResearchAction(db,conversationId,action.actionId,digest);
  if(replay)return replay;
  signal.throwIfAborted();
  const state=await readWorkspaceResearchStateInTransaction(db,conversationId);
  let decision:WorkspaceResearchDecision;
  if(state.revision!==action.expectedRevision){
    decision=workspaceResearchRejected(409,"WORKSPACE_REVISION_CONFLICT",state);
  }else if(action.kind==="adopt-research-range"&&(!checked||!coverageAllowsNewDirectoryAction(checked)||!checked.summary)){
    decision=checked?.status==="unknown"&&checked.reason==="expired"?workspaceResearchRejected(409,"WORKSPACE_COVERAGE_STALE"):workspaceResearchRejected(503,"WORKSPACE_COVERAGE_UNAVAILABLE");
  }else{
    const revision=state.revision+1;
    const range=action.kind==="adopt-research-range"&&checked?.status==="ready"&&checked.summary?{scope:{
      kind:"grid" as const,selection:checked.summary.selection,place:action.range.scope.place,conditionRevision:revision,
      coverageScope:{id:checked.scopeId,revision:checked.revision,summary:normalizeResearchCoverage(checked.summary)},
    }}:null;
    signal.throwIfAborted();
    await db.query(`INSERT INTO runtime_workspace_research_states VALUES($1,$2,$3,$4)
      ON CONFLICT(conversation_id) DO UPDATE SET revision=EXCLUDED.revision,action_id=EXCLUDED.action_id,range=EXCLUDED.range`,
      [conversationId,revision,action.actionId,range]);
    decision={status:200,state:{conversationId,revision,actionId:action.actionId,range}};
  }
  await saveWorkspaceResearchDecision(db,conversationId,action,digest,origin,decision);
  return decision;
}

export async function workspaceResearchStateStore(pool=productDatabase("RUNTIME"),coverage=spatialCoverageClient()){
  try{await pool.query(workspaceResearchSchema);}catch(error){await pool.end();throw error;}
  async function apply(conversationId:string,input:WorkspaceResearchAction,origin:WorkspaceResearchOrigin,signal:AbortSignal=new AbortController().signal):Promise<WorkspaceResearchDecision>{
    const action=readWorkspaceResearchAction(input);
    if(!action||!workspaceIdPattern.test(conversationId))throw Error("研究范围操作无效。");
    const digest=workspaceResearchActionDigest(action);
    const replay=await previousWorkspaceResearchAction(pool,conversationId,action.actionId,digest);
    if(!replay&&origin.source==="workspace")assertRuntimeFreshAdmissionOpen();
    const observed=await readWorkspaceResearchStateInTransaction(pool,conversationId);
    const checked=!replay&&observed.revision<=action.expectedRevision&&action.kind==="adopt-research-range"
      ?await readWorkspaceResearchCoverage(action.range.scope,coverage,signal):undefined;
    const db=await pool.connect();
    try{
      await db.query("BEGIN");
      await lock(db,conversationId);
      const replay=await previousWorkspaceResearchAction(db,conversationId,action.actionId,digest);
      if(replay){await db.query("COMMIT");return replay;}
      if(origin.source==="workspace")assertRuntimeFreshAdmissionOpen();
      signal.throwIfAborted();
      let decision:WorkspaceResearchDecision;
      const taskObservation=origin.source==="chat"?(await db.query<{observation:unknown}>(`SELECT body::jsonb->'serverWorkspaceResearchAction' AS observation FROM runtime_chat_messages
        WHERE id=$1 AND status='planning' AND body::jsonb->>'conversationId'=$2 AND body::jsonb->>'turnId'=$3
        AND body::jsonb->'serverWorkspaceResearchAction'->>'actionId'=$4 FOR UPDATE`,
        [origin.runId,conversationId,origin.turnId,action.actionId])).rows[0]:undefined;
      const authorized=readWorkspaceResearchObservation(taskObservation?.observation);
      if(origin.source==="chat"&&(!authorized||authorized.expectedRevision!==action.expectedRevision||
        action.kind==="adopt-research-range"&&!isDeepStrictEqual(authorized.range,action.range))){
        decision=workspaceResearchRejected(409,"WORKSPACE_ACTION_NOT_AUTHORIZED");
      }else{
        decision=await applyWorkspaceResearchActionInTransaction(db,conversationId,action,origin,checked,signal);
      }
      if(origin.source==="chat"&&decision.status!==200&&decision.code==="WORKSPACE_ACTION_NOT_AUTHORIZED")
        await saveWorkspaceResearchDecision(db,conversationId,action,digest,origin,decision);
      await db.query("COMMIT");
      return decision;
    }catch(error){
      await db.query("ROLLBACK").catch(()=>{});
      throw error;
    }finally{db.release();}
  }
  return {
    read:(conversationId:string)=>readWorkspaceResearchStateInTransaction(pool,conversationId),
    bind:(conversationId:string,reference:WorkspaceResearchReference)=>requireWorkspaceResearchReference(pool,conversationId,reference),
    apply,
    close:()=>pool.end(),
  };
}

export type WorkspaceResearchStateStore=Awaited<ReturnType<typeof workspaceResearchStateStore>>;

export type WorkspaceResearchActionHandlers={
  submit(conversationId:string,action:WorkspaceResearchAction,accessKey:string):Promise<{status:number;view:WorkspaceResearchOperationView}>;
  read(conversationId:string,actionId:string,accessKey:string):Promise<WorkspaceResearchOperationView|undefined>;
  cancel?(conversationId:string,actionId:string,accessKey:string):Promise<WorkspaceResearchOperationView|undefined>;
};
export function workspaceResearchStateRoutes(router:Router,store:WorkspaceResearchStateStore,handlers?:WorkspaceResearchActionHandlers){
  router.param("conversationId",(_req,res,next,id)=>{
    if(typeof id!=="string"||!workspaceIdPattern.test(id)){res.status(400).json({error:"会话编号无效。"});return;}
    next();
  });
  router.get("/api/workspaces/:conversationId/research-state",async(req,res)=>{
    res.set("Cache-Control","no-store");
    try{res.json(await store.read(req.params.conversationId));}
    catch{res.status(503).json(workspaceResearchRejected(503,"WORKSPACE_STATE_UNAVAILABLE"));}
  });
  if(handlers)router.get("/api/workspaces/:conversationId/actions/:actionId",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    const key=req.get(workspaceDiscoveryAccessHeader);
    if(!validWorkspaceDiscoveryKey(key)){res.sendStatus(404);return;}
    try{
      const view=await handlers.read(req.params.conversationId,req.params.actionId,key);
      if(!view){next();return;}
      res.json(view);
    }catch{res.status(503).json({error:messages.WORKSPACE_STATE_UNAVAILABLE,code:"WORKSPACE_STATE_UNAVAILABLE"});}
  });
  if(handlers?.cancel)router.delete("/api/workspaces/:conversationId/actions/:actionId",async(req,res,next)=>{
    res.set("Cache-Control","no-store");const key=req.get(workspaceDiscoveryAccessHeader);
    if(!validWorkspaceDiscoveryKey(key)){res.sendStatus(404);return;}
    try{const view=await handlers.cancel!(req.params.conversationId,req.params.actionId,key);if(!view){next();return;}res.json(view);}
    catch{res.status(503).json({error:messages.WORKSPACE_STATE_UNAVAILABLE,code:"WORKSPACE_STATE_UNAVAILABLE"});}
  });
  router.post("/api/workspaces/:conversationId/actions",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(!req.is("application/json")){res.status(415).json({error:"研究范围动作需要 application/json。"});return;}
    const action=readWorkspaceResearchAction(req.body);
    if(!action){
      if(handlers&&req.body?.kind!=="adopt-research-range"&&req.body?.kind!=="clear-research-range"){next();return;}
      res.status(400).json({error:"研究范围动作或原覆盖条件无效。"});return;
    }
    try{
      if(handlers){
        const key=req.get(workspaceDiscoveryAccessHeader);
        if(!validWorkspaceDiscoveryKey(key)){res.status(400).json({error:"研究范围操作缺少原访问身份。"});return;}
        const {status,view}=await handlers.submit(req.params.conversationId,action,key);
        res.status(status).json(view.status==="applied"?{...view.state,...view}:view);return;
      }
      const decision=await store.apply(req.params.conversationId,action,{source:"workspace"});
      if(decision.status===200)res.json(decision.state);
      else res.status(decision.status).json({error:decision.error,code:decision.code,...(decision.state?{state:decision.state}:{})});
    }catch(error){
      if(error instanceof WorkspaceResearchConflict){res.status(409).json({error:error.message,code:error.code,state:error.state});return;}
      if(error instanceof RuntimeFreshAdmissionPaused){res.status(error.status).json({error:error.message,code:error.code});return;}
      const failure=error as {status?:number;code?:string;message?:string};
      if(failure.status===409||failure.code==="WORKSPACE_COVERAGE_STALE"){
        res.status(409).json({error:failure.message,code:failure.code});return;
      }
      res.status(503).json({error:failure.code==="WORKSPACE_COVERAGE_UNAVAILABLE"?failure.message:messages.WORKSPACE_STATE_UNAVAILABLE,
        code:failure.code==="WORKSPACE_COVERAGE_UNAVAILABLE"?failure.code:"WORKSPACE_STATE_UNAVAILABLE"});
    }
  });
}
