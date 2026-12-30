import {validPaperHead} from "../src/domain/current-paper";
import {paperId} from "../src/domain/paper-record";
import {readChatExecutorSelection} from "../src/domain/chat-executor-selection";
import {isDeepStrictEqual} from "node:util";
import {nativeWorkspaceTool,nativeWorkspaceToolName} from "../src/domain/native-workspace-tool";
import type {AgUiWorkspaceReply} from "./postgres-ag-ui-workspace";
import type {AgUiResume} from "./ag-ui-interrupt";
import {createHash} from "node:crypto";
import {RunAgentInputSchema} from "@ag-ui/core/schemas";
import {nativeAgUiProtocolVersion,readOneEarthAgUiSubmission,readOneEarthOperationReply} from "../src/domain/native-ag-ui";
import {taskIdPattern} from "./task-store";
import {readWorkspaceResearchObservation,readWorkspaceResearchReference} from "../src/domain/workspace-research-state";
import {hasWorkspaceDiscoveryIntent,readWorkspaceDiscoveryRunReference,readWorkspaceDiscoveryAction,readWorkspaceDiscoveryReference,validWorkspaceDiscoveryKey,workspaceDiscoveryIntent} from "../src/domain/workspace-discovery";
import {workspacePageTokenPattern} from "../src/domain/workspace-action-effect";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {AnswerReferenceSource} from "./executor-answer-references";

export class AgUiInputError extends Error {constructor(message:string,readonly status=400,readonly code?:string){super(message);}}
export function workspacePageHash(token:unknown){
 if(typeof token==="string"&&workspacePageTokenPattern.test(token))return createHash("sha256").update(token).digest("hex");
}
function readDiscoveryAction(value:unknown,query:string|undefined){
 if(!query||!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==3)return;
 const {actionId,expectedRevision,accessKey}=value as Record<string,unknown>;
 if(!validWorkspaceDiscoveryKey(accessKey))return;
 const action=readWorkspaceDiscoveryAction({actionId,expectedRevision,kind:"discover-materials",query});
 if(action)return {action,accessKey};
}

function readAnswerReferenceSources(value:unknown):AnswerReferenceSource[]|undefined{
 if(value===undefined)return;
 if(!Array.isArray(value)||!value.length||value.length>10)throw new AgUiInputError("原出处授权列表格式无效。");
 const sources:AnswerReferenceSource[]=[],seen=new Set<string>();
 for(const item of value){
  if(!item||typeof item!=="object"||Array.isArray(item)||Object.keys(item).some(key=>key!=="runId"&&key!=="accessKey")||
   typeof item.runId!=="string"||!taskIdPattern.test(item.runId)||item.runId!==item.runId.toLowerCase()||seen.has(item.runId)||
   item.accessKey!==undefined&&!validWorkspaceDiscoveryKey(item.accessKey))throw new AgUiInputError("原出处授权格式无效。");
  seen.add(item.runId);
  sources.push({runId:item.runId,...(item.accessKey!==undefined?{accessKey:item.accessKey}:{})});
 }
 return sources.sort((a,b)=>a.runId.localeCompare(b.runId));
}

export function readAgUiInput(raw:unknown){
 const parsed=RunAgentInputSchema.safeParse(raw);
 if(!parsed.success)throw new AgUiInputError("AG-UI 请求格式无效。");
 const run=parsed.data;
 const version=run.protocolVersion??nativeAgUiProtocolVersion;
 if(/^\d+\.\d+$/u.test(version)&&Number(version.split(".")[0])!==1)throw new AgUiInputError("此服务只支持 AG-UI 1.x。",422);
 if(!taskIdPattern.test(run.runId)||!taskIdPattern.test(run.threadId))throw new AgUiInputError("运行与会话编号必须是有效 UUID。");
 if(run.parentRunId!==undefined)throw new AgUiInputError("此入口不将父运行作为历史或执行权限。",422);
 if(run.tools.length>1||run.tools.some(tool=>tool.name!==nativeWorkspaceToolName||!isDeepStrictEqual(tool.parameters,nativeWorkspaceTool.parameters)))throw new AgUiInputError("此入口只接受已登记的工作台工具声明。",422);
 const workspaceTool=run.tools.length===1;
 let resume:AgUiResume|undefined;
 if(run.resume!==undefined){
  if(run.resume.length!==1)throw new AgUiInputError("请明确回答同一原问题。",409);
  const item=run.resume[0];
  if(!taskIdPattern.test(item.interruptId)||item.interruptId!==item.interruptId.toLowerCase()||Object.keys(item).some(key=>!["interruptId","status","payload"].includes(key)))throw new AgUiInputError("原生追问编号或答复字段无效。");
  resume={interruptId:item.interruptId,status:item.status,...(item.payload!==undefined?{payload:item.payload}:{})};
 }
 const latest=run.messages.at(-1),submission=readOneEarthAgUiSubmission(run.forwardedProps);
 if(latest?.role!=="user"||typeof latest.content!=="string"||!taskIdPattern.test(latest.id)||!latest.content.trim()||!submission)
  throw new AgUiInputError("请提交实际用户消息与 OneEarth 工作台输入。");
 // AG-UI accepts extension keys on the outer envelope. Do not silently
 // interpret a misplaced version or proof as an old submission.
 if([run,run.forwardedProps,run.forwardedProps.oneearth].some(layer=>Object.hasOwn(layer,"identityVersion")||Object.hasOwn(layer,"advanceProof")))
  throw new AgUiInputError("推进凭据只能放在工作台提交内。");
 const allowed=new Set(["identityVersion","advanceProof","context","paperHead","config","executorSelection","deepseekTools","previousTaskId","clarificationReply","clarificationAnswer","observationCheck","workspaceResearch","workspaceResearchAction","workspacePage","operationReply","discoveryAction","discoveryReference","discoveryRunReference","clarificationReference","answerReferenceSources"]);
 if(Object.keys(submission).some(key=>!allowed.has(key)))throw new AgUiInputError("工作台输入含未登记的字段。");
 const {identityVersion,advanceProof:rawProof,paperHead:rawPaperHead,executorSelection:rawExecutorSelection,workspaceResearch:rawResearch,workspaceResearchAction:rawAction,workspacePage,operationReply:rawOperationReply,
  discoveryAction:rawDiscoveryAction,discoveryReference:rawDiscoveryReference,discoveryRunReference:rawRunReference,clarificationReference:rawClarificationReference,answerReferenceSources:rawAnswerSources,...turnSubmission}=submission;
 let advanceProof:{version:string;token:string}|undefined;
 if(Object.hasOwn(submission,"identityVersion")||Object.hasOwn(submission,"advanceProof")){
  if(resume||!Object.hasOwn(submission,"identityVersion")||identityVersion!==2||!Object.hasOwn(submission,"advanceProof")||
    !rawProof||typeof rawProof!=="object"||Array.isArray(rawProof)||Object.keys(rawProof).length!==2||
    !Object.hasOwn(rawProof,"version")||!Object.hasOwn(rawProof,"token"))
   throw new AgUiInputError("新轮推进凭据须与身份版本 2 成对提交，不能用于续接。");
  const proof=rawProof as Record<string,unknown>;
  if(typeof proof.version!=="string"||!/^(?:0|[1-9][0-9]{0,18})$/u.test(proof.version)||
    typeof proof.token!=="string"||!/^[a-f0-9]{64}$/u.test(proof.token))
   throw new AgUiInputError("新轮推进凭据格式无效。");
  advanceProof={version:proof.version,token:proof.token};
 }
 if(turnSubmission.config&&typeof turnSubmission.config==="object"&&Object.hasOwn(turnSubmission.config,"modelServiceId"))
  throw new AgUiInputError("模型服务由运行时从独立选择解析。",400,"EXECUTOR_SELECTION_INVALID");
 const executorSelection=readChatExecutorSelection(rawExecutorSelection);
 if(rawExecutorSelection!==undefined&&(!executorSelection||resume||Object.hasOwn(submission,"config")))
  throw new AgUiInputError("新轮须提交唯一的执行器与模型选择，续接沿用原轮。",400,"EXECUTOR_SELECTION_INVALID");
 const answerReferenceSources=readAnswerReferenceSources(rawAnswerSources);
 if(answerReferenceSources&&resume)throw new AgUiInputError("续接使用原轮已核对的出处。");
 const discoveryRunReference=readWorkspaceDiscoveryRunReference(rawRunReference);
 const clarificationReference=readWorkspaceDiscoveryRunReference(rawClarificationReference);
 if(rawClarificationReference!==undefined&&(!clarificationReference||!resume||clarificationReference.runId!==resume.interruptId))
  throw new AgUiInputError("原追问引用必须使用同一原运行与访问凭据。");
 if(rawRunReference!==undefined&&!discoveryRunReference)throw new AgUiInputError("原资料轮引用需要同会话运行和原凭据。");
 const discoveryQuery=workspaceDiscoveryIntent(latest.content);
 const discoveryAction=readDiscoveryAction(rawDiscoveryAction,discoveryQuery),discoveryReference=readWorkspaceDiscoveryReference(rawDiscoveryReference);
 if((rawDiscoveryAction!==undefined&&!discoveryAction)||(rawDiscoveryReference!==undefined&&!discoveryReference)||
   (hasWorkspaceDiscoveryIntent(latest.content)&&!discoveryAction)||(discoveryAction&&discoveryReference)||(discoveryRunReference&&(discoveryAction||discoveryReference)))
  throw new AgUiInputError("发现命令需要原动作凭据，引用已保存资料需要同会话的原批次。");
 if((discoveryAction||discoveryReference||discoveryRunReference)&&(resume||(discoveryAction&&rawResearch!==undefined)||rawAction!==undefined||
    ["operationReply","clarificationReply","clarificationAnswer","observationCheck"].some(key=>Object.hasOwn(submission,key))))
  throw new AgUiInputError("发现动作、资料引用与原任务续接或其他研究动作应分别提交。");
 const discovery=discoveryAction?{kind:"action" as const,...discoveryAction}:
   discoveryReference?{kind:"reference" as const,reference:discoveryReference}:undefined;
 const operation=readOneEarthOperationReply(rawOperationReply);
 if(rawOperationReply!==undefined&&(!operation||!resume))
  throw new AgUiInputError("操作答复必须明确指定原操作、步骤和标准续接。");

 if(resume&&operation)resume={...resume,operation};
 const pageHash=workspacePage&&typeof workspacePage==="object"&&Object.keys(workspacePage).length===1&&"token" in workspacePage
   ?workspacePageHash(workspacePage.token):undefined;
 if(workspacePage!==undefined&&!pageHash)throw new AgUiInputError("原页面的工作台凭据格式无效。");
 const research=readWorkspaceResearchReference(rawResearch),researchAction=readWorkspaceResearchObservation(rawAction);
 if((rawResearch!==undefined&&!research)||(rawAction!==undefined&&!researchAction))
  throw new AgUiInputError("会话研究范围的动作编号、修订或覆盖条件无效。");
 if((resume||submission.observationCheck!==undefined)&&(research||researchAction))
  throw new AgUiInputError("原任务续接和观测核对继续使用原授权。");
 if(resume&&["questionDecision","clarificationReply","clarificationAnswer","observationCheck"].some(key=>Object.hasOwn(submission,key)))throw new AgUiInputError("原生续接不接受第二份确认或执行镜像。");
 if([run.runId,run.threadId,latest.id].some(id=>id!==id.toLowerCase()))throw new AgUiInputError("运行、会话和用户消息编号必须使用规范小写UUID。");
 if(new Set(run.messages.map(message=>message.id)).size!==run.messages.length)throw new AgUiInputError("消息编号不能重复。");
 // Client transcript/state/context are untrusted display input. Existing PG
 // conversationHistory supplies model history after this run is admitted.
 const body={...turnSubmission,query:latest.content,history:[],conversationId:run.threadId.toLowerCase(),turnId:latest.id.toLowerCase()} as unknown as RuntimeTurnInput;
 // Only an explicit new attachment may constrain publication. A reference,
 // citation, map selection or continuation cannot supply a new binding.
 const paperHead=validPaperHead(rawPaperHead)?{generation:rawPaperHead.generation,revision:rawPaperHead.revision}:undefined;
 if(Object.hasOwn(submission,"paperHead")&&(!paperHead||resume||discoveryAction||
   ["operationReply","clarificationReply","clarificationAnswer","observationCheck"].some(key=>Object.hasOwn(submission,key))||
   !Array.isArray(body.context?.attachedScope)||
   !body.context.attachedScope.some(item=>item?.kind==="dataset"&&typeof item.id==="string"&&paperId(item.id))))
  throw new AgUiInputError("只有本轮明确附加的论文数据集可指定当前发布版本。",400,"EXECUTOR_DATASET_INPUT_INVALID");
 if(Array.isArray(body.context?.attachedScope)&&body.context.attachedScope.some(item=>item?.kind==="grid"&&item.conditionRevision!==undefined))
  throw new AgUiInputError("会话采用范围须引用服务端动作和修订。");
 const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])])):value;
 const workspaceReplies:AgUiWorkspaceReply[]=[],calls=run.messages.flatMap(message=>message.role==="assistant"?(message.toolCalls??[]).map(call=>({message,call})):[]),results=run.messages.filter(message=>message.role==="tool");
 if(calls.length>64||results.length!==calls.length||new Set(calls.map(entry=>entry.call.id)).size!==calls.length||new Set(results.map(entry=>entry.toolCallId)).size!==results.length)throw new AgUiInputError("工作台调用及结果必须逐一明确对应。");
 for(const {message,call} of calls){
  const result=results.find(entry=>entry.toolCallId===call.id);
  if(!taskIdPattern.test(message.id)||message.id!==message.id.toLowerCase()||call.function.name!==nativeWorkspaceToolName||call.id!=="workspace:"+message.id||call.function.arguments.length>32768||!result||typeof result.content!=="string"||result.content.length>4096||run.messages.indexOf(result)<=run.messages.indexOf(message)||run.messages.indexOf(result)>=run.messages.length-1)throw new AgUiInputError("工具结果必须引用原助手调用并位于新的实际用户消息之前。");
  workspaceReplies.push({runId:message.id,call,message:result});
 }
 const identity=paperHead||executorSelection||resume||workspaceTool||workspaceReplies.length||research||researchAction||pageHash||discovery||discoveryRunReference||answerReferenceSources
   ?{body,...(paperHead?{paperHead}:{}),...(executorSelection?{executorSelection}:{}),...(resume?{resume}:{}),...(workspaceTool?{workspaceTool:true}:{}),...(workspaceReplies.length?{workspaceReplies}:{}),
     ...(research?{research}:{}),...(researchAction?{researchAction}:{}),...(pageHash?{pageHash}:{}),
     ...(discovery?{discovery}:{}),...(discoveryRunReference?{discoveryRunReference}:{}),...(clarificationReference?{clarificationReference}:{}),...(answerReferenceSources?{answerReferenceSources}:{})}:body;
 if(body.context?.workspaceCollectionReference&&body.context.workspaceCollection)throw new AgUiInputError("只能提交一份原工作台资料集合。");
 // Keep both legacy identity shapes byte-for-byte stable. Proofs are
 // request metadata only, never part of the persisted turn or model input.
 const fingerprintInput=advanceProof?{identityVersion:2,advanceProof,identity}:identity;
 const fingerprint=createHash("sha256").update(JSON.stringify(canonical(fingerprintInput))).digest("hex");
 return {id:run.runId.toLowerCase(),body:canonical(body) as RuntimeTurnInput,fingerprint,...(advanceProof?{advanceProof}:{}),...(paperHead?{paperHead}:{}),executorSelection,protocolVersion:version,workspaceTool,workspaceReplies,research,researchAction,pageHash,discovery,discoveryRunReference,clarificationReference,answerReferenceSources,...(resume?{resume}:{})};
}
