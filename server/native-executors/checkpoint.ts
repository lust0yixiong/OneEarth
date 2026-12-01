import {isDeepStrictEqual} from "node:util";
import {createHash} from "node:crypto";
import {runtimeActionDigest} from "../runtime-action-admission";
import {TaskConflict} from "../task-store";
import type {RuntimeOperationsStore} from "../runtime-operations";
import type {RuntimeActionAdapterInput,RuntimeActionAdapterResult} from "../runtime-action-adapter-contract";
import {RuntimeActionExecutionStopped,type RuntimeActionExecutionStopFacts} from "../runtime-action-adapter-contract";
import {nativeTools,nativeRecordedDecision,type NativeProposal} from "./protocol";
import type {NativeTerminal} from "./process";

/** Applied only by postgresTaskStore's serialized startup migration. */
export const nativeRuntimeActionSchema=`CREATE TABLE IF NOT EXISTS runtime_native_calls(
 session_id uuid NOT NULL,phase integer NOT NULL,call_id text NOT NULL,input_sha256 text NOT NULL,
 binding jsonb NOT NULL,proposals jsonb NOT NULL DEFAULT '[]',result jsonb,
 process jsonb,native_session jsonb,terminal jsonb,invocation_input_bytes integer,invocation_input_sha256 text,visible_input jsonb,visible_input_fingerprint text,execution_stop jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,
 PRIMARY KEY(session_id,phase));
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS terminal jsonb;
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS invocation_input_bytes integer;
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS invocation_input_sha256 text;
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS visible_input jsonb;
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS visible_input_fingerprint text;
 ALTER TABLE runtime_native_calls ADD COLUMN IF NOT EXISTS execution_stop jsonb;`;
type Row={call_id:string;input_sha256:string;binding:unknown;proposals:NativeProposal[];result:RuntimeActionAdapterResult|null;process?:NativeProcessIdentity;native_session?:{sessionId:string;parentTurnId?:string;rootTurnId?:string};terminal?:NativeTerminal;visible_input?:{input:unknown};visible_input_fingerprint?:string;execution_stop?:RuntimeActionExecutionStopFacts};
export type NativeProcessIdentity={pid:number;host:string;identity:string;ownerNonce:string};
export function nativeCheckpointStore(operations:RuntimeOperationsStore){
 const fingerprint=(input:RuntimeActionAdapterInput)=>runtimeActionDigest(input);
 function validate(row:Row,input:RuntimeActionAdapterInput){
  if(row.call_id!==input.callId||row.input_sha256!==fingerprint(input)||!isDeepStrictEqual(row.binding,input.binding))throw new TaskConflict("原生执行器原调用、输入或版本检查点不匹配。");
  if(row.execution_stop)throw new RuntimeActionExecutionStopped("MODEL_BUDGET_EXCEEDED",row.execution_stop);
 }
 function validateResult(row:Row,input:RuntimeActionAdapterInput,result:RuntimeActionAdapterResult){
  const native=result.native,metadata=input.binding.adapter.metadata;
  const expectedCalls=row.proposals.filter(p=>p.toolName!=="clarify").map((p,index)=>({operationIndex:index,nativeCallId:p.nativeCallId,toolName:p.toolName}));
  if(!native||!row.native_session||!row.terminal||typeof row.terminal.text!=="string"||native.sessionId!==row.native_session.sessionId||native.threadId!==native.sessionId||!native.turnId||!native.rootTurnId||
   native.sessionId!==row.terminal.sessionId||native.turnId!==row.terminal.turnId||native.rootTurnId!==row.terminal.rootTurnId||native.parentTurnId!==row.terminal.parentTurnId||
   row.native_session.parentTurnId!==native.parentTurnId||row.native_session.rootTurnId!==undefined&&row.native_session.rootTurnId!==native.rootTurnId||
   native.inputFingerprint!==fingerprint(input)||native.phaseCallId!==input.callId||native.model!==metadata?.model||native.binarySha256!==metadata?.binarySha256||native.executorVersion!==metadata?.executorVersion||
   !isDeepStrictEqual(expectedCalls,native.toolCalls)||row.proposals.some(p=>p.sessionId!==native.sessionId||p.turnId!==native.turnId||p.rootTurnId!==native.rootTurnId)||
   result.decision.kind==="operations"&&result.decision.operations.length!==expectedCalls.length)
   throw new TaskConflict("原生结果与原会话、工具提案或固定版本检查点不匹配。");
  let expected;try{expected=nativeRecordedDecision(row.proposals,nativeTools(input.binding,input.context,input.phase>0),row.terminal.text);}catch{throw new TaskConflict("原生工具或原答复见证无效。");}
  if(!isDeepStrictEqual(expected,result.decision))throw new TaskConflict("原生恢复决策与实际原工具参数或原答复不一致。");
 }
 return {
  async inspect(input:RuntimeActionAdapterInput){return operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase])).rows[0];if(!row)return;validate(row,input);if(row.result)validateResult(row,input,row.result);return {result:row.result??undefined};
  });},
  async claim(input:RuntimeActionAdapterInput){return operations.transaction(async db=>{
   const saved=await db.query("INSERT INTO runtime_native_calls(session_id,phase,call_id,input_sha256,binding) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",[input.binding.sessionId,input.phase,input.callId,fingerprint(input),input.binding]);
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase])).rows[0];validate(row,input);
   if(row.result)validateResult(row,input,row.result);return {fresh:!!saved.rowCount,result:row.result??undefined};
  });},
  async proposal(input:RuntimeActionAdapterInput,proposal:NativeProposal){return operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native invocation checkpoint.");validate(row,input);
   const old=row.proposals.find(p=>p.nativeCallId===proposal.nativeCallId);if(old){if(!isDeepStrictEqual(old,proposal))throw new TaskConflict("原生工具调用身份冲突。");return row.proposals.indexOf(old);}
   if(row.result||row.proposals.length>=8)throw new TaskConflict("原生阶段已经完成或超过工具提案上限。");
   await db.query("UPDATE runtime_native_calls SET proposals=proposals||$3::jsonb WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase,JSON.stringify([proposal])]);return row.proposals.length;
  });},
  async process(input:RuntimeActionAdapterInput,process:NativeProcessIdentity){await operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native checkpoint.");validate(row,input);
   if(row.process&&!isDeepStrictEqual(row.process,process))throw new TaskConflict("原生进程身份已经绑定。");
   await db.query("UPDATE runtime_native_calls SET process=$3 WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase,process]);
  });},
  async visibleInput(input:RuntimeActionAdapterInput,visible:unknown){const bytes=Buffer.from(JSON.stringify(visible));await operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native invocation.");validate(row,input);
   await db.query("UPDATE runtime_native_calls SET invocation_input_bytes=$3,invocation_input_sha256=$4,visible_input=$5,visible_input_fingerprint=$6 WHERE session_id=$1 AND phase=$2 AND invocation_input_bytes IS NULL",[input.binding.sessionId,input.phase,bytes.length,createHash("sha256").update(bytes).digest("hex"),visible,runtimeActionDigest(visible)]);
  });},
  async history(input:RuntimeActionAdapterInput){return operations.transaction(async db=>{
   const rows=(await db.query<Row&{phase:number}>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase<$2 ORDER BY phase",[input.binding.sessionId,input.phase])).rows;
   return input.prior.map(prior=>{
    const row=rows.find(r=>r.phase===prior.phase);
    if(!row?.result?.native||!row.visible_input||runtimeActionDigest(row.visible_input)!==row.visible_input_fingerprint||!isDeepStrictEqual(row.binding,input.binding)||
     !isDeepStrictEqual(row.result.native,prior.metadata?.native)||!isDeepStrictEqual(row.result.decision,prior.decision)||row.result.native.inputFingerprint!==row.input_sha256)
     throw new TaskConflict("原生历史上下文与原已核阶段见证不匹配。");
    return {phase:prior.phase,input:row.visible_input.input};
   });
  });},
  async executionStop(input:RuntimeActionAdapterInput,facts:RuntimeActionExecutionStopFacts){await operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native invocation.");validate(row,input);
   if(row.result||facts.proposalsRecorded!==row.proposals.length||facts.forwardedRequests<0||facts.blockedRequests<1||facts.phaseOutcome!==(facts.forwardedRequests?"unknown":"not-sent"))throw new TaskConflict("原生预算停止事实与原阶段不一致。");
   await db.query("UPDATE runtime_native_calls SET execution_stop=$3 WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase,facts]);
  });},
  async session(input:RuntimeActionAdapterInput,session:{sessionId:string;parentTurnId?:string;rootTurnId?:string}){await operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native checkpoint.");validate(row,input);
   if(row.native_session&&!isDeepStrictEqual(row.native_session,session))throw new TaskConflict("原生会话身份已经绑定。");
   await db.query("UPDATE runtime_native_calls SET native_session=$3 WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase,session]);
  });},
  async processes(sessionId:string){return operations.transaction(async db=>(await db.query<{process:NativeProcessIdentity}>("SELECT process FROM runtime_native_calls WHERE session_id=$1 AND process IS NOT NULL ORDER BY phase DESC",[sessionId])).rows.map(r=>r.process));},
  async complete(input:RuntimeActionAdapterInput,result:RuntimeActionAdapterResult,terminal:NativeTerminal){await operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2 FOR UPDATE",[input.binding.sessionId,input.phase])).rows[0];if(!row)throw Error("Missing native invocation checkpoint.");validate(row,input);
   if(row.terminal&&!isDeepStrictEqual(row.terminal,terminal))throw new TaskConflict("原生执行器原输出见证冲突。");row.terminal=terminal;validateResult(row,input,result);if(row.result&&!isDeepStrictEqual(row.result,result))throw new TaskConflict("原生执行器结果检查点冲突。");
   await db.query("UPDATE runtime_native_calls SET result=$3,terminal=$4,completed_at=now() WHERE session_id=$1 AND phase=$2 AND result IS NULL",[input.binding.sessionId,input.phase,result,terminal]);
  });},
  async recover(input:RuntimeActionAdapterInput){return operations.transaction(async db=>{
   const row=(await db.query<Row>("SELECT * FROM runtime_native_calls WHERE session_id=$1 AND phase=$2",[input.binding.sessionId,input.phase])).rows[0];if(!row)return;validate(row,input);if(row.result)validateResult(row,input,row.result);return row.result??undefined;
  });},
  fingerprint,
 };
}
