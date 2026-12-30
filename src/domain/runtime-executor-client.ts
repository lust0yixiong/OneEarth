import { accountLocal } from "./account-runtime";
import {validChatModel,readExplicitChatModel,readSavedChatExecutorSelection,type ChatModel} from "./chat-model";
import {chatExecutorLabels,validModelServiceId,validModelId,readChatExecutorSelection,type ChatExecutorSelection} from "./chat-executor-selection";
import type {RuntimeExecutorProfile,RuntimeExecutorChoice,RuntimeModelChoice} from "./runtime-executor-capabilities";
const actions=["find_materials","query_catalogue","adopt_research_range","clear_research_range","present_catalogue","navigate_map","read_observation","set_map_control","workspace_collection","research_web"];
const inputs=["query","authorized-history","human-answer","selected-scope","case-observation","layer-observation","attachments"];
const text=(v:unknown,max=200):v is string=>typeof v==="string"&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/u.test(v);
/** Only server-published combinations are selectable. This does not discover CLI accounts. */
export function readRuntimeExecutorProfiles(value:unknown):RuntimeExecutorProfile[]{
 const profiles=(value as {profiles?:unknown})?.profiles;
 if(!Array.isArray(profiles)||profiles.length>144)throw Error("执行器组合列表格式无效。");
 const seen=new Set<string>(),choices=new Set<string>();
 let defaults=0;
 for(const p of profiles){
  const selection=readChatExecutorSelection(p?.selection);
  const choice=JSON.stringify(selection);
  if(!p||!selection||!text(p.id,201)||seen.has(p.id)||choices.has(choice)||!text(p.label)||(p.serviceLabel!==undefined&&!text(p.serviceLabel,100))||!validChatModel(p.config)||
   (p.isDefault!==undefined&&typeof p.isDefault!=="boolean")||(p.isDefault&&++defaults>1)||
   (p.effort!==undefined&&p.effort!=="xhigh")||
   (p.config.modelServiceId!==undefined&&p.config.modelServiceId!==selection.modelServiceId)||
   selection.modelId!==p.config.model||!p.adapter||!text(p.adapter.id,100)||p.config.adapterId!==p.adapter.id||!text(p.adapter.revision,100)||
   !p.availability||!["available","unavailable","unsupported"].includes(p.availability.state)||
   (p.availability.reason!==undefined&&!text(p.availability.reason,500))||
   !Array.isArray(p.capabilities)||p.capabilities.some((v:unknown)=>!actions.includes(String(v)))||
   !Array.isArray(p.inputKinds)||p.inputKinds.some((v:unknown)=>!inputs.includes(String(v)))||
   p.recoveryMode!=="application-checkpoint-only"||!["abort-http","local-process-group"].includes(p.stopMode)||
   !["provider-response","cli-observed"].includes(p.usageSource)||(p.testScope!==undefined&&!text(p.testScope,500)))throw Error("执行器组合列表格式无效。");
  if(p.adapter.id==="claude-glm-structured"&&
     (selection.executorId!=="claude"||selection.modelServiceId!=="zhipu"||selection.modelId!=="glm-5.4"||
      p.config.executor!=="claude"||p.config.provider!=="native"||p.config.modelServiceId!=="zhipu"||p.config.endpoint!==undefined))
   throw Error("Claude Code 的部署组合与模型清单不一致。");
  seen.add(p.id);choices.add(choice);
 }
 return profiles;
}
export type RuntimeExecutorCatalog={executors:RuntimeExecutorChoice[];models:RuntimeModelChoice[];profiles:RuntimeExecutorProfile[]};
export function readRuntimeExecutorCatalog(value:unknown):RuntimeExecutorCatalog{
 const profiles=readRuntimeExecutorProfiles(value);
 const {executors,models}=value as Partial<RuntimeExecutorCatalog>;
 if(!Array.isArray(executors)||executors.length>3||!executors.every(row=>row&&Object.hasOwn(chatExecutorLabels,row.id)&&text(row.label)&&
    (row.availability===undefined||row.availability&&["available","unavailable"].includes(row.availability.state)&&
     (row.availability.reason===undefined||text(row.availability.reason,500))))||
    !Array.isArray(models)||models.length>49||!models.every(row=>row&&validModelServiceId(row.modelServiceId)&&validModelId(row.modelId)&&text(row.serviceLabel,100)))
  throw Error("执行器或模型清单格式无效。");
 const executorIds=new Set(executors.map(row=>row.id)),modelKeys=new Set(models.map(row=>JSON.stringify([row.modelServiceId,row.modelId])));
 if(executorIds.size!==executors.length||modelKeys.size!==models.length||profiles.some(({selection})=>
  !executorIds.has(selection.executorId)||!modelKeys.has(JSON.stringify([selection.modelServiceId,selection.modelId]))))
  throw Error("执行器和模型清单与兼容组合不一致。");
 return {executors,models,profiles};
}
export async function runtimeExecutorCatalog(signal?:AbortSignal):Promise<RuntimeExecutorCatalog>{
 const response=await fetch("/api/runtime/executors",{signal,cache:"no-store"});
 if(!response.ok)throw Error("执行器和模型清单当前无法读取，请稍后重试。");
 return readRuntimeExecutorCatalog(await response.json());
}
export function runtimeExecutorProfileForSelection(profiles:RuntimeExecutorProfile[],selection:ChatExecutorSelection){
 return profiles.find(({selection:row})=>row.executorId===selection.executorId&&row.modelServiceId===selection.modelServiceId&&row.modelId===selection.modelId);
}

export function runtimeExecutorProfileForConfig(profiles:RuntimeExecutorProfile[],config:ChatModel){
 const flash=config.model==="deepseek-flash"&&(config.provider==="deepseek"||
  config.provider==="custom"&&config.endpoint==="https://api.deepseek.com");
 return profiles.find(profile=>(!config.adapterId||profile.adapter.id===config.adapterId)&&
  (flash ? profile.selection.executorId==="oneearth"&&profile.selection.modelServiceId==="deepseek"&&profile.selection.modelId===config.model
   : profile.selection.modelServiceId===(config.modelServiceId??(config.executor==="codex"?"openai":"anthropic"))&&
     profile.config.executor===config.executor&&(profile.config.provider??"native")===(config.provider??"native")&&
     profile.config.model===config.model&&profile.config.endpoint===config.endpoint));
}

/** Display only the policy published by the runtime. It is never sent as an override. */
export function runtimeExecutorLabel(profile:RuntimeExecutorProfile):string {
 const model=profile.selection.modelServiceId==="zhipu"&&profile.selection.modelId==="glm-5.4"
  ? "GLM 5.4" : profile.selection.modelId;
 return [profile.label,model,...(profile.effort==="xhigh"?["极高"]:[])].join(" · ");
}

export function deploymentProfile(profiles:RuntimeExecutorProfile[]) {
 return profiles.find(row=>row.isDefault) ?? profiles.find(row=>row.availability.state==="available");
}

// Only public selection identities are saved. A local override belongs to exactly one conversation.
const choiceKey=(conversation:string)=>"v21/executor/"+conversation;
export function rememberResearchExecutor(conversation:string,selection:ChatExecutorSelection) {
 try { accountLocal().setItem(choiceKey(conversation),JSON.stringify(selection));return true; }
 catch { return false; }
}
export function readResearchExecutor(conversation:string) {
 try { return readChatExecutorSelection(JSON.parse(accountLocal().getItem(choiceKey(conversation))??"null")); }
 catch { return undefined; }
}

export function preferredResearchProfile(profiles:RuntimeExecutorProfile[],choice?:ChatExecutorSelection) {
 const selection=choice??readSavedChatExecutorSelection();
 if(selection)return runtimeExecutorProfileForSelection(profiles,selection);
 const explicit=readExplicitChatModel();
 return explicit ? runtimeExecutorProfileForConfig(profiles,explicit) : deploymentProfile(profiles);
}

export const runtimeActionLabels:Record<string,string>={navigate_map:"地图导航",set_map_control:"地图控件",workspace_collection:"工作台资料",research_web:"网页取证",find_materials:"资料发现",query_catalogue:"目录查询",adopt_research_range:"采用研究范围",clear_research_range:"清除研究范围",present_catalogue:"目录绘制",read_observation:"读取观测文件"};
export const runtimeInputLabels:Record<string,string>={query:"问题", "authorized-history":"授权历史资料", "human-answer":"人工补答", "selected-scope":"获准选区", "case-observation":"案例观测", "layer-observation":"图层观测",attachments:"已核输入条件"};
