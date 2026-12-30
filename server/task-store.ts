import {checkedProjectionResult,legacyCatalogueRead} from "./synthesis-projection";
import {observationRestrictedQuestion,restrictedObservationResponse,type ObservationDeliveryView} from "../src/domain/observation-delivery";
import {runtimeTaskLease,runtimeTaskLeaseMs,type RuntimeTaskLease} from "./runtime-task-lease";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { Request, Router } from "express";
import type {WorkspaceDiscoveryArchiveBinding} from "./workspace-discovery-archive";
import { TaskCancelled } from "./task-cancellation";
import type { OneEarthAgUiInterruptRecord } from "../src/domain/native-ag-ui";
import type {ResearchProgress} from "../src/domain/native-agui-research-progress";
import type { NativeWorkspaceToolRecord } from "../src/domain/native-workspace-tool";
import type { AnswerReference, DiscoveryContext, DiscoveryResponse, EvidenceStage } from "../src/domain/types";
import type { ScopeItem } from "../src/domain/question-scope";
import {isBoundCoverageSummary} from "../src/domain/coverage-attachment";
import {readResearchRangeScope} from "../src/domain/research-range";
import {readWorkspaceResearchReference,type WorkspaceResearchReference} from "../src/domain/workspace-research-state";
import {sameWorkspaceCoverageSummary} from "./workspace-research-state";
import {readTaskLifecycle} from "../src/domain/task-lifecycle-client";
import {workspacePageHeader,type WorkspaceActionEffect} from "../src/domain/workspace-action-effect";

export const taskIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type TaskStatus = "queued" | "running" | "complete" | "failed" | "cancelled";
export type Payload = Record<string, unknown>;
export type CancelledStepQuery = {kinds: readonly string[]; checkAt?: number};
export function cancellationReceipt(event:Payload):Payload{
  const {error:_error,code:_code,result:_result,...receipt}=event;
  return {...receipt,cancellationReceipt:true};
}
export type Task = {id: string; body: string; fingerprint: string; status: TaskStatus; created: number; updated: number};
export type ConversationHistoryTurn = {
  taskId: string;
  turnId?: string;
  submittedAt: number;
  question: string;
  taskState: TaskStatus;
  assistantText?: string;
  references?: (AnswerReference & {webEvidenceStage?: EvidenceStage})[];
  observationRestricted: boolean;
  indexOnly?: true;
  bodyOmitted?: true;
  windowLimited?: true;
};
type EventRow = {seq: number; at: number; payload: string};

export class TaskConflict extends Error {}
/** A trusted worker outcome: the durable checkpoint owns continuation now. */
export class TaskParked {}
export type TaskStep = {id:string;body:any;checkpoint:Payload};
export type ResearchExecutionReceipt = {
  status: TaskStatus;
  bindings: {taskId: string; messageId: string; state: string; operation: "discover" | "read"}[];
};

export function openTaskStore(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, body TEXT NOT NULL, fingerprint TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('queued','running','complete','failed','cancelled')),
      created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS task_queue ON tasks(status, created);
    CREATE TABLE IF NOT EXISTS task_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL REFERENCES tasks(id),
      at INTEGER NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS task_replay ON task_events(id, seq);
    CREATE TABLE IF NOT EXISTS task_steps (
      id TEXT PRIMARY KEY REFERENCES tasks(id), checkpoint TEXT NOT NULL, wake_at INTEGER
    );
  `);
  const find = db.prepare("SELECT * FROM tasks WHERE id = ?");
  const get = (id: string) => find.get(id) as Task | undefined;
  const event = db.prepare("INSERT INTO task_events(id, at, payload) VALUES (?, ?, ?)");
  const write = (id: string, payload: Payload, at = Date.now()) => event.run(id, at, JSON.stringify(payload));
  function transaction<T>(work: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function finish(id: string, status: Exclude<TaskStatus, "queued" | "running">, payload: Payload) {
    return transaction(() => {
      const now = Date.now();
      if (!db.prepare("UPDATE tasks SET status=?,updated=? WHERE id=? AND status IN ('running','queued')").run(status, now, id).changes) return false;
      const step=db.prepare("SELECT checkpoint FROM task_steps WHERE id=?").get(id) as {checkpoint:string}|undefined;
      const retained=payload.result===undefined&&step&&status!=="complete"?JSON.parse(step.checkpoint)[status==="cancelled"?"cancelledResult":"failedResult"]:undefined;
      write(id,retained?{...payload,result:retained}:payload,now);
      return true;
    });
  }
  return {
    get,
    terminal(id: string): Payload | undefined {
      const task = get(id);
      if (!task || task.status === "queued" || task.status === "running") return;
      const row = db.prepare("SELECT payload FROM task_events WHERE id=? AND json_extract(payload,'$.cancellationReceipt') IS NOT 1 ORDER BY seq DESC LIMIT 1").get(id);
      if (row) return JSON.parse(String(row.payload));
    },
    submit(id: string, body: unknown, checkpoint?:Payload) {
      return transaction(() => {
        const raw = JSON.stringify(body);
        const hash = createHash("sha256").update(raw).digest("hex");
        const previous = get(id);
        if (previous) {
          if (previous.fingerprint !== hash) throw new TaskConflict("该任务编号已经用于另一份提交。");
          return previous;
        }
        const now = Date.now();
        db.prepare("INSERT INTO tasks VALUES (?, ?, ?, 'queued', ?, ?)").run(id, raw, hash, now, now);
        if(checkpoint)db.prepare("INSERT INTO task_steps VALUES (?,?,?)").run(id,JSON.stringify(checkpoint),now);
        write(id, {queued: true, queuedAt: now}, now);
        return get(id)!;
      });
    },
    claim():{id:string;body:any;checkpoint?:Payload;lease?:RuntimeTaskLease}|undefined {
      return transaction(() => {
        const row = db.prepare(`SELECT t.* FROM tasks t LEFT JOIN task_steps s ON s.id=t.id
          WHERE t.status='queued' OR (t.status='running' AND s.wake_at<=?) ORDER BY t.updated,t.created,t.id LIMIT 1`).get(Date.now()) as Task | undefined;
        if (!row) return;
        const now = Date.now();
        db.prepare("UPDATE tasks SET status='running',updated=? WHERE id=?").run(now, row.id);
        if(row.status==="queued")write(row.id, {started: true, startedAt: now}, now);
        const step=db.prepare("SELECT checkpoint FROM task_steps WHERE id=?").get(row.id) as {checkpoint:string}|undefined;
        if(step)db.prepare("UPDATE task_steps SET wake_at=NULL WHERE id=?").run(row.id);
        return {id:row.id, body:JSON.parse(row.body),...(step?{checkpoint:JSON.parse(step.checkpoint) as Payload}:{})};
      });
    },
    append(id: string, payload: Payload) {
      transaction(() => { if (get(id)?.status === "running") write(id, payload); });
    },
    finish,
    step(id:string):Payload|undefined{const row=db.prepare("SELECT checkpoint FROM task_steps WHERE id=?").get(id) as {checkpoint:string}|undefined;return row?JSON.parse(row.checkpoint):undefined;},
    clearStep(id:string){return transaction(()=>get(id)?.status==="running"?!!db.prepare("DELETE FROM task_steps WHERE id=?").run(id).changes:false);},
    saveStep(id:string,checkpoint:Payload,event?:Payload){return transaction(()=>{
      if(get(id)?.status!=="running")return false;
      db.prepare("INSERT INTO task_steps VALUES (?,?,NULL) ON CONFLICT(id) DO UPDATE SET checkpoint=excluded.checkpoint").run(id,JSON.stringify(checkpoint));
      if(event)write(id,event);return true;
    });},
    cancelStep(id:string,cancellation:Payload,event?:Payload){return transaction(()=>{
      if(get(id)?.status!=="cancelled")return false;
      const row=db.prepare("SELECT checkpoint FROM task_steps WHERE id=?").get(id) as {checkpoint:string}|undefined;
      if(!row)return false;
      const checkpoint=JSON.parse(row.checkpoint);checkpoint.cancellation={...checkpoint.cancellation,...cancellation};
      db.prepare("UPDATE task_steps SET checkpoint=? WHERE id=?").run(JSON.stringify(checkpoint),id);
      if(event)write(id,cancellationReceipt(event));return true;
    });},
    park(id:string,checkpoint:Payload,wakeAt:number,event?:Payload){return transaction(()=>{
      if(get(id)?.status!=="running")return false;
      db.prepare("INSERT INTO task_steps VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET checkpoint=excluded.checkpoint,wake_at=excluded.wake_at").run(id,JSON.stringify(checkpoint),wakeAt);
      const now=Date.now();db.prepare("UPDATE tasks SET updated=? WHERE id=?").run(now,id);if(event)write(id,event,now);return true;
    });},
    cancelledSteps(query?:CancelledStepQuery):TaskStep[]{
      const kinds=query ? JSON.stringify(query.kinds) : null;
      const checkAt=query?.checkAt ?? null;
      const rows=db.prepare(`SELECT t.id,t.body,s.checkpoint FROM task_steps s JOIN tasks t ON t.id=s.id
        WHERE t.status='cancelled' AND (? IS NULL OR json_extract(s.checkpoint,'$.cancellation.manualOnly') IS NOT 1)
          AND (json_extract(s.checkpoint,'$.cancellation.reconciled') IS NOT 1
            OR (json_extract(s.checkpoint,'$.kind')='runtime-turn-step.v1' AND EXISTS(
              SELECT 1 FROM json_each(s.checkpoint,'$.delegations') d WHERE d.type='object' AND (
                (json_type(d.value,'$.v1Attempted')='true' AND json_type(d.value,'$.v1Completed') IS NOT 'true')
                OR (json_extract(d.value,'$.operation')='discover' AND json_type(d.value,'$.protocol') IS NULL
                  AND json_type(d.value,'$.reserved')='true' AND json_type(d.value,'$.v1Attempted') IS NOT 'true'
                  AND json_type(d.value,'$.submitted') IS NOT 'true' AND COALESCE(json_extract(d.value,'$.submissionAttempts'),0)=0
                  AND json_extract(d.value,'$.binding') IS NULL AND json_extract(d.value,'$.receipt') IS NULL
                  AND json_extract(d.value,'$.owner') IS NULL AND json_extract(d.value,'$.request') IS NULL AND json_extract(d.value,'$.envelope') IS NULL)))))
          AND (? IS NULL OR json_extract(s.checkpoint,'$.kind') IN (SELECT value FROM json_each(?)))
          AND (? IS NULL OR COALESCE(json_extract(s.checkpoint,'$.cancellation.nextCheckAt'),0)<=?)
        ORDER BY t.updated,t.id LIMIT 20`).all(checkAt,kinds,kinds,checkAt,checkAt) as {id:string;body:string;checkpoint:string}[];
      return rows.map(row=>({id:row.id,body:JSON.parse(row.body),checkpoint:JSON.parse(row.checkpoint)}));
    },
    recoverInterrupted() {
      const rows = db.prepare("SELECT id FROM tasks WHERE status='running'").all() as {id:string}[];
      for (const {id} of rows) {
        if(db.prepare("UPDATE task_steps SET wake_at=? WHERE id=?").run(Date.now(),id).changes){write(id,{stepRecovered:true});continue;}
        finish(id, "failed", {
        error:"后台进程中断。已取得的结果仍可查看，请明确重试未完成的工作。",
        code:"worker_interrupted",
        });
      }
    },
    events(id: string, after: number) {
      return (db.prepare("SELECT seq,at,payload FROM task_events WHERE id=? AND seq>? ORDER BY seq LIMIT 128")
        .all(id, after) as EventRow[]).map(row => ({...JSON.parse(row.payload), seq:row.seq, at:row.at, taskId:id}));
    },
    materialEvents(id:string) {
      return (db.prepare(`SELECT seq,at,payload FROM task_events WHERE id=? AND
        json_type(payload,'$.researchMaterials')='object' ORDER BY seq`)
        .all(id) as EventRow[]).map(row=>({...JSON.parse(row.payload),seq:row.seq,at:row.at,taskId:id}));
    },
    close: () => db.close(),
  };
}
type LocalTaskStore = ReturnType<typeof openTaskStore>;
export type TaskStore = {
  [Method in Exclude<keyof LocalTaskStore,"materialEvents"|"step"|"clearStep"|"saveStep"|"park"|"cancelStep"|"cancelledSteps">]: (...args: Parameters<LocalTaskStore[Method]>) =>
    ReturnType<LocalTaskStore[Method]> | Promise<ReturnType<LocalTaskStore[Method]>>;
}&{runtimeStatus?:(id:string)=>Promise<{runtimePhase?:import("../src/domain/runtime-status").RuntimePhase;remoteStop?:import("../src/domain/runtime-status").RemoteStop;remoteStops?:import("../src/domain/runtime-status").RemoteStop[]}>;
  researchProgress?:(id:string)=>Promise<ResearchProgress|undefined>;
  recordRemoteStop?:(id:string,receipt:import("../src/domain/runtime-status").RemoteStop)=>Promise<boolean>;
  dueRemoteStops?:(retryBefore:number,id?:string)=>Promise<{id:string;discoveryTaskId:string}[]>;
  spatialExecution?:(id:string,lease:RuntimeTaskLease|undefined,selection?:import("./research-authority").SampleScope)=>Promise<string|undefined>;
  // A lost lease is not a cancellation. This optional notification only
  // represents a committed cancellation of the same task generation.
  renewLease?:(lease:RuntimeTaskLease,onCancelled?:()=>void)=>Promise<boolean>;releaseLease?:(lease:RuntimeTaskLease)=>Promise<void>;materialEvents?:(id:string)=>Payload[]|Promise<Payload[]>;researchHandoff?:(id:string)=>Promise<Payload|undefined>;
  workspaceDiscoveryArchive?:(id:string)=>Promise<WorkspaceDiscoveryArchiveBinding|undefined>;
  workspaceReceipt?:(id:string)=>Promise<import("../src/domain/turn-context").WorkspaceReceipt|undefined>;
  researchExecution?:(id:string)=>Promise<ResearchExecutionReceipt|undefined>;
  conversationHistory?:(conversationId:string,currentTaskId:string,request?:import("./conversation-history").ConversationHistoryRequest)=>Promise<ConversationHistoryTurn[]>}&{
  [Method in "step"|"clearStep"|"saveStep"|"park"|"cancelStep"|"cancelledSteps"]?:(...args:Parameters<LocalTaskStore[Method]>)=>ReturnType<LocalTaskStore[Method]>|Promise<ReturnType<LocalTaskStore[Method]>>;
};

export type TaskPreparation={checkpoint?:Payload;error?:string};
type TaskStatusRouteOptions = {
  researchRecords?: boolean;
  readCatalogueOperation?:(conversationId:string,operationId:string,req:Request)=>Promise<import("../src/domain/workspace-discovery").WorkspaceDiscoveryView|undefined>;
  chatIdentity?: boolean;
  authorizeTask?:(task:Task,req:Request)=>Promise<boolean>;
  currentReader?:()=>Promise<boolean>;
  recoverRecord?:(task:Task)=>Promise<unknown>;
  observationView?:(task:Task,result?:unknown)=>Promise<ObservationDeliveryView|undefined>;
  readResumeParent?:(id:string)=>Promise<string|undefined>;
  readInterrupt?:(id:string)=>Promise<OneEarthAgUiInterruptRecord | undefined>;
  readWorkspaceTool?:(id:string)=>Promise<NativeWorkspaceToolRecord | undefined>;
  readCataloguePresentation?:(id:string)=>Promise<import("../src/domain/catalogue-presentation").CataloguePresentation|undefined>;
  readWorkspaceEffect?:(id:string,token?:string)=>Promise<WorkspaceActionEffect|undefined>;
  readResearchDelivery?:(id:string,message?:string)=>Promise<import("../src/domain/research-delivery").ResearchDelivery|undefined>;
  readWorkspaceEffects?:(id:string)=>Promise<WorkspaceActionEffect[]|undefined>;
  onCancelled?:(id:string)=>void;
};

/** Historical range state only comes from a condition that the spatial service verified for this run. */
function archivedResearchRange(context:DiscoveryContext|undefined,result:DiscoveryResponse,
  workspaceResearch?:WorkspaceResearchReference):Extract<ScopeItem,{kind:"grid"}>|undefined {
  const items=context?.attachedScope;
  const attached=Array.isArray(items)?items.find(item=>item?.kind==="grid"):undefined;
  const evidence=result?.gridCoverage;
  const revision=attached?.conditionRevision;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<1||!attached?.coverageScope||
    evidence?.status!=="ready"||
    evidence.revision!==attached.coverageScope.revision||evidence.cellId!==attached.selection.id||
    evidence.gridKey!==attached.selection.grid.key||
    !isBoundCoverageSummary(evidence.summary,evidence.cellId,evidence.gridKey))return;
  const {selection}=evidence.summary;
  if(selection.grid.system!=="h3"||selection.point[0]!==attached.selection.point[0]||
    selection.point[1]!==attached.selection.point[1])return;
  if(evidence.scopeId!==attached.coverageScope.id){
    const original=readResearchRangeScope(attached);
    if(!original||workspaceResearch?.revision!==revision||original.coverageScope.summary.candidateCount!==null||
      !sameWorkspaceCoverageSummary(original.coverageScope.summary,evidence.summary))return;
  }
  return {kind:"grid",selection,place:attached.place,conditionRevision:revision,
    coverageScope:{id:evidence.scopeId,revision:evidence.revision,summary:evidence.summary}};
}

export function taskStatusRoutes(router: Router, base: string, store: TaskStore, options:TaskStatusRouteOptions={}) {
  router.param("taskId", (_req, res, next, id) => {
    if (!taskIdPattern.test(id)) { res.status(400).json({error:"无效的任务编号。"}); return; }
    next();
  });
  async function readableTask(req:Request) {
    const task=await store.get(String(req.params.taskId));
    return task&&(!options.authorizeTask||await options.authorizeTask(task,req))?task:undefined;
  }
  router.get(base + "/:taskId", async (req, res) => {
    res.set("Cache-Control","no-store");
    const task = await readableTask(req);
    if (!task) { res.status(404).json({error:"任务不存在。"}); return; }
    const identity: {conversationId?: string;turnId?: string} = {};
    if (options.chatIdentity) {
      const {conversationId,turnId} = JSON.parse(task.body);
      if (typeof conversationId === "string") identity.conversationId = conversationId;
      if (typeof turnId === "string") identity.turnId = turnId;
    }
    const [runtimeStatus,researchProgress,workspaceEffect,researchDelivery,resumeParentRunId]=await Promise.all([
      store.runtimeStatus?.(task.id),store.researchProgress?.(task.id),
      options.readWorkspaceEffect?.(task.id,task.status==="queued"||task.status==="running"?req.get(workspacePageHeader):undefined),
      task.status==="complete"?options.readResearchDelivery?.(task.id):undefined,
      options.readResumeParent?.(task.id),
    ]);
    // Aggregation may outlive the requester's authority. Keep this separate
    // from task progress: an updated timestamp alone is not a denial.
    if(options.authorizeTask&&!await options.authorizeTask(task,req)){
      if(!req.aborted&&!res.destroyed&&!res.writableEnded)res.status(404).json({error:"任务不存在。"});
      return;
    }
    const extended=workspaceEffect||researchProgress||researchDelivery||resumeParentRunId||
      runtimeStatus?.remoteStop||runtimeStatus?.remoteStops?.length;
    const view=extended?await options.observationView?.(task):undefined;
    const readable=!options.currentReader||await options.currentReader();
    if(req.aborted||res.destroyed||res.writableEnded)return;
    if(!readable){res.status(404).json({error:"任务不存在。"});return;}
    res.json({id:task.id,status:task.status,created:task.created,updated:task.updated,...identity,
      ...(view==="restricted"||!extended?{runtimePhase:readTaskLifecycle(runtimeStatus)?.runtimePhase}:{...runtimeStatus,researchProgress,workspaceEffect,researchDelivery,resumeParentRunId})});
  });
  if(options.researchRecords)router.get(base+"/:taskId/record",async(req,res)=>{
    const id=String(req.params.taskId);
    res.set("Cache-Control","no-store");
    const notFound=()=>res.status(404).json({error:"没有找到已完成的研究记录。"});
    const task=await readableTask(req);
    if(!task){notFound();return;}
    const initial={...task};
    const result=(await store.terminal(id))?.result??await options.recoverRecord?.(task);
    if(!result){notFound();return;}
    const {query,turnId,conversationId,context,serverWorkspaceResearch}=JSON.parse(task.body);
    const workspaceResearch=readWorkspaceResearchReference(serverWorkspaceResearch);
    const researchRange=archivedResearchRange(context,result as DiscoveryResponse,workspaceResearch);
    const [workspaceReceipt,interrupt,workspaceTool,researchProgress,legacyPresentation,workspaceEffect,workspaceEffects,researchDelivery]=await Promise.all([
      store.workspaceReceipt?.(id),options.readInterrupt?.(id),options.readWorkspaceTool?.(id),store.researchProgress?.(id),
      options.readCataloguePresentation?.(id),options.readWorkspaceEffect?.(id),options.readWorkspaceEffects?.(id),options.readResearchDelivery?.(id,(result as DiscoveryResponse).message),
    ]);
    const original={id,turnId,conversationId,question:query,result:result as DiscoveryResponse,researchDelivery};
    const read=options.readCatalogueOperation;
    const catalogueRead=read&&task.status==="complete"?await legacyCatalogueRead(original,op=>read(conversationId,op,req)):undefined;
    let view=await options.observationView?.(task,result);
    const current=await readableTask(req);
    if(req.aborted||res.destroyed||res.writableEnded)return;
    if(!current||current.id!==initial.id||current.fingerprint!==initial.fingerprint||current.body!==initial.body||
       current.updated!==initial.updated||current.status!==initial.status){notFound();return;}
    // A later read of the task cannot renew an earlier material grant.
    if(view==="authorized"&&await options.observationView?.(current,result)!=="authorized")view="restricted";
    const readable=!options.currentReader||await options.currentReader();
    if(req.aborted||res.destroyed||res.writableEnded)return;
    if(!readable){notFound();return;}
    if(view==="restricted"){
      res.json({id,question:observationRestrictedQuestion,turnId,conversationId,created:task.created,updated:task.updated,
        result:restrictedObservationResponse()});
      return;
    }
    const published=checkedProjectionResult(original,current.status==="complete");
    const receipt=workspaceEffect?.receipt;
    const cataloguePresentation=receipt?.kind==="catalogue-presentation"?{runId:id,...receipt.presentation}:legacyPresentation;
    res.json({id,question:query,turnId,conversationId,created:task.created,updated:task.updated,
      ...(catalogueRead?{catalogueRead}:{}),result:view==="authorized"?{...published,observationView:view}:published,workspaceReceipt,interrupt,workspaceTool,researchProgress,researchRange,workspaceResearch,cataloguePresentation,workspaceEffect,workspaceEffects,researchDelivery});
  });
  router.delete(base + "/:taskId", async (req, res) => {
    const id=String(req.params.taskId);
    if (!await readableTask(req)) { res.set("Cache-Control","no-store").status(404).json({error:"任务不存在。"}); return; }
    const cancelled = await store.finish(id, "cancelled", {error:"任务已取消。", code:"cancelled"});
    if(cancelled)options.onCancelled?.(id);
    res.sendStatus(cancelled ? 204 : 409);
  });
}

export function taskRoutes(router: Router, base: string, store: TaskStore, validate: (body: unknown) => string | undefined | Promise<string | undefined>, options:TaskStatusRouteOptions & {
  initialCheckpoint?:(id:string,input:unknown)=>Payload|undefined;
  prepareWhen?:(input:unknown)=>boolean|Promise<boolean>;
  prepare?:(id:string,input:unknown)=>Promise<TaskPreparation>;
}={}) {
  taskStatusRoutes(router,base,store,options);
  router.post(base, async (req, res) => {
    const {id, input} = req.body ?? {};
    if (typeof id !== "string" || !taskIdPattern.test(id)) { res.status(400).json({error:"无效的任务编号。"}); return; }
    const prepare=options.prepare&&(!options.prepareWhen||await options.prepareWhen(input))?options.prepare:undefined;
    if(!prepare){const issue=await validate(input);if(issue){res.status(400).json({error:issue});return;}}
    try {
      let checkpoint:Payload|undefined;
      if(prepare&&!await store.get(id)){
        const prepared=await prepare(id,input);
        if(prepared.error){
          // A concurrent first acceptance wins even if authorization was revoked
          // while this request was preparing. submit still checks the input hash.
          if(!await store.get(id)){res.status(400).json({error:prepared.error});return;}
        }else checkpoint=prepared.checkpoint;
      }
      const task = await store.submit(id, input,prepare?checkpoint:options.initialCheckpoint?.(id,input));
      res.status(202).set("Cache-Control", "no-store").json({id, status:task.status, created:task.created});
    } catch (error) {
      if (!(error instanceof TaskConflict)) throw error;
      res.status(409).json({error:error.message});
    }
  });
  router.get(base + "/:taskId/events", async (req, res) => {
    const id = String(req.params.taskId);
    if (!await store.get(id)) { res.status(404).json({error:"任务不存在。"}); return; }
    let cursor = Number(req.query.after ?? 0);
    if (!Number.isSafeInteger(cursor) || cursor < 0) { res.status(400).json({error:"无效的事件序号。"}); return; }
    res.type("application/x-ndjson").set({"Cache-Control":"no-store", "X-Accel-Buffering":"no"}).flushHeaders();
    let heartbeat=Date.now();
    let timer:ReturnType<typeof setTimeout>|undefined;
    res.once("close",()=>clearTimeout(timer));
    async function flush(){
      if(res.destroyed || res.writableEnded)return;
      try{
        if(!res.writableNeedDrain){
          const task=await store.get(id);
          const rows=await store.events(id,cursor);
          if(res.destroyed || res.writableEnded)return;
          let buffered=false;
          for(const event of rows){
            cursor=event.seq;
            const publicEvent=event.observationCancellation?cancellationReceipt(event):event;
            if(!res.write(JSON.stringify(publicEvent)+"\n")){buffered=true;break;}
          }
          if(!buffered && task && task.status!=="queued"&&task.status!=="running"&&rows.length<128){res.end();return;}
          if(Date.now()-heartbeat>=10000){res.write("\n");heartbeat=Date.now();}
        }
        timer=setTimeout(()=>void flush(),150);
      }catch{res.destroy();}
    }
    await flush();
  });
}

export async function workTasks(store: TaskStore, run: (task: {id:string; body:any;checkpoint?:Payload}, signal: AbortSignal, emit: (payload:Payload) => void) => Promise<Payload|TaskParked>,options:{maintenance?:()=>Promise<void>;concurrency?:number}={}) {
  const limit=options.concurrency??1;
  if(!Number.isInteger(limit)||limit<1||limit>32)throw Error("Invalid worker concurrency");
  await store.recoverInterrupted();
  // Claims and maintenance stay serialized. Long I/O in one leased step
  // must not prevent an unrelated session from using the other slot.
  const active=new Map<AbortController,Promise<void>>();
  let stopped=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let polling:Promise<void>;
  let lastSweep=Date.now();
  async function poll(){
    if(stopped)return;
    try{
      if(active.size>=limit)return;
      if(store.renewLease&&Date.now()-lastSweep>=5000){lastSweep=Date.now();await store.recoverInterrupted();}
      await options.maintenance?.();
      if(stopped)return;
      const claimStart=performance.now();
      const task=await store.claim();
      if(!task)return;
      const controller=new AbortController();
      const job=runtimeTaskLease.run(task.lease,async()=>{
      if(stopped)controller.abort();
      // The database still fences every write. Once renewal fails (or its
      // outcome is unknown), this worker must not attempt a new business write.
      let closed=false,lost=false;
      let timeout:ReturnType<typeof setTimeout>|undefined;
      let deadline=claimStart+runtimeTaskLeaseMs-1000;
      let endOwnership!:()=>void;
      const ended=new Promise<void>(resolve=>{endOwnership=resolve;});
      const invalidate=(reason:Error)=>{
        if(closed||lost)return;
        lost=true;
        clearTimeout(timeout);
        endOwnership();
        controller.abort(reason);
      };
      const expire=()=>invalidate(Error("后台步骤租约已失效。"));
      const current=()=>{
        if(task.lease&&!lost&&!closed&&performance.now()>=deadline)expire();
        return !closed&&!lost;
      };
      const arm=(start:number)=>{
        // A delayed response is not a fresh lease starting at response time.
        deadline=start+runtimeTaskLeaseMs-1000;
        if(!current())return;
        clearTimeout(timeout);
        timeout=setTimeout(expire,deadline-performance.now());
        timeout.unref?.();
      };
      if(task.lease)arm(claimStart);
      let renewal:Promise<void>|undefined;
      const writable=async()=>{
        if(renewal)await Promise.race([renewal,ended]);
        return current();
      };
      let lastRenew=0;
      let checking=false;
      const watch=setInterval(async()=>{
        if(checking||!current())return;
        checking=true;
        try{
          if(task.lease&&store.renewLease&&Date.now()-lastRenew>=5000){
            lastRenew=Date.now();
            const start=performance.now();
            let cancelled=false;
            renewal=store.renewLease(task.lease,()=>{cancelled=true;}).then(ok=>{
              if(!current())return;
              if(cancelled)invalidate(new TaskCancelled());
              else if(ok)arm(start);
              else invalidate(Error("后台步骤失去所有权。"));
            },()=>invalidate(Error("后台步骤租约无法核实。")));
            await renewal;
            renewal=undefined;
          }
          if(current()&&(await store.get(task.id))?.status==="cancelled"&&!closed){
            if(task.lease)invalidate(new TaskCancelled());
            else controller.abort(new TaskCancelled());
          }
        }catch{
          if(task.lease)invalidate(Error("后台步骤归属无法核实。"));
          else controller.abort();
        }finally{checking=false;}
      },200);
      let pending=Promise.resolve();
      let appendFailed=false,finishing=false;
      try{
        controller.signal.throwIfAborted();
        const payload=await run(task,controller.signal,event=>{
          pending=pending.then(async()=>{
            if(!appendFailed&&(!task.lease||await writable()))await store.append(task.id,event);
          }).catch(()=>{appendFailed=true;controller.abort();});
        });
        await pending;
        if(appendFailed)throw Error("Could not persist task events");
        if(!(payload instanceof TaskParked)&&(!task.lease||await writable())){
          finishing=true;
          await store.finish(task.id,payload.error?"failed":"complete",payload);
        }
      }catch(error){
        await pending;
        // An ambiguous terminal commit must not be followed by a fabricated failure.
        if(task.lease&&finishing)throw error;
        if(task.lease&&!await writable())return;
        const checkpoint=controller.signal.aborted&&!appendFailed?await store.step?.(task.id):undefined;
        if(checkpoint){
          if(!stopped&&(await store.get(task.id))?.status==="running"&&(!task.lease||await writable()))
            await store.park?.(task.id,checkpoint,Date.now()+500,{stepInterrupted:true,workerReleased:true});
        }else if(!task.lease||await writable()){
          await store.finish(task.id,"failed",{error:"后台执行未完成，请查看已取得的结果。",code:"worker_error"});
        }
      }finally{
        closed=true;clearInterval(watch);clearTimeout(timeout);endOwnership();
        if(task.lease)await store.releaseLease?.(task.lease);
      }
      }).catch(()=>{console.error("OneEarth task worker could not settle a step");})
        .finally(()=>{active.delete(controller);});
      active.set(controller,job);
    }catch{console.error("OneEarth task worker could not use its task store");}
    finally{if(!stopped)timer=setTimeout(()=>{polling=poll();},100);}
  }
  polling=poll();
  return async()=>{
    stopped=true;clearTimeout(timer);
    for(const controller of active.keys())controller.abort();
    await polling;
    await Promise.all(active.values());
  };
}
