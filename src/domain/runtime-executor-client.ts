import {validChatModel,type ChatModel} from "./chat-model";
import type {RuntimeExecutorProfile} from "./runtime-executor-capabilities";
const actions=["find_materials","query_catalogue","adopt_research_range","clear_research_range","present_catalogue","navigate_map","read_observation","set_map_control","workspace_collection","research_web"];
const inputs=["query","authorized-history","human-answer","selected-scope","case-observation","layer-observation","attachments"];
const text=(v:unknown,max=200):v is string=>typeof v==="string"&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/u.test(v);
/** Only server-published combinations are selectable. This does not discover CLI accounts. */
export function readRuntimeExecutorProfiles(value:unknown):RuntimeExecutorProfile[]{
 const profiles=(value as {profiles?:unknown})?.profiles;
 if(!Array.isArray(profiles)||profiles.length>32)throw Error("执行器组合列表格式无效。");
 const seen=new Set<string>();
 for(const p of profiles){
  if(!p||!text(p.id,100)||seen.has(p.id)||!text(p.label)||!validChatModel(p.config)||p.config.adapterId!==p.id||
   !p.adapter||p.adapter.id!==p.id||!text(p.adapter.revision,100)||
   !p.availability||!["available","unavailable","unsupported"].includes(p.availability.state)||
   (p.availability.reason!==undefined&&!text(p.availability.reason,500))||
   !Array.isArray(p.capabilities)||p.capabilities.some((v:unknown)=>!actions.includes(String(v)))||
   !Array.isArray(p.inputKinds)||p.inputKinds.some((v:unknown)=>!inputs.includes(String(v)))||
   p.recoveryMode!=="application-checkpoint-only"||!["abort-http","local-process-group"].includes(p.stopMode)||
   !["provider-response","cli-observed"].includes(p.usageSource)||(p.testScope!==undefined&&!text(p.testScope,500)))throw Error("执行器组合列表格式无效。");
  seen.add(p.id);
 }
 return profiles;
}
export async function runtimeExecutorProfiles(signal?:AbortSignal):Promise<RuntimeExecutorProfile[]>{
 const response=await fetch("/api/runtime/executors",{signal,cache:"no-store"});
 if(!response.ok)throw Error("执行器组合当前无法读取，请稍后重试。");
 return readRuntimeExecutorProfiles(await response.json());
}
export function runtimeExecutorProfileForConfig(profiles:RuntimeExecutorProfile[],config:ChatModel){
 return profiles.find(profile=>config.adapterId?profile.id===config.adapterId&&sameConfig(profile.config,config):sameConfig(profile.config,config));
}
function sameConfig(a:ChatModel,b:ChatModel){return a.executor===b.executor&&(a.provider??"native")===(b.provider??"native")&&a.model===b.model&&a.endpoint===b.endpoint;}
export const runtimeActionLabels:Record<string,string>={navigate_map:"地图导航",set_map_control:"地图控件",workspace_collection:"工作台资料",research_web:"网页取证",find_materials:"资料发现",query_catalogue:"目录查询",adopt_research_range:"采用研究范围",clear_research_range:"清除研究范围",present_catalogue:"目录绘制",read_observation:"读取观测文件"};
export const runtimeInputLabels:Record<string,string>={query:"问题", "authorized-history":"授权历史资料", "human-answer":"人工补答", "selected-scope":"获准选区", "case-observation":"案例观测", "layer-observation":"图层观测",attachments:"已核输入条件"};
