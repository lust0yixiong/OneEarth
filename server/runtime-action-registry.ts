import {chatExecutorLabels,type ChatExecutorSelection} from "../src/domain/chat-executor-selection";
import {validChatModel,type ChatModel} from "../src/domain/chat-model";
import type {RuntimeExecutorCapabilities,RuntimeExecutorProfile} from "../src/domain/runtime-executor-capabilities";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {ExecutorBinding} from "./runtime-action-domain";
import {runtimeActionFlashExecutor,runtimeActionAdapterRevision,runtimeActionInstructions,readRuntimeActionDecision,RuntimeActionDecisionInvalid} from "./runtime-action-executor";
import {buildRuntimeActionPublicInput} from "./runtime-action-public-input";
import {createModelExecutor} from "./executor";
import {authorizedFlashApi} from "./flash-api";
import {runtimeModelCredentialIssue} from "./model-service";
import {ModelRequestNotSent} from "./model-request-delivery";
import {AgUiInputError} from "./ag-ui-input";

const actions:RuntimeExecutorCapabilities["actions"]=["find_materials","query_catalogue","adopt_research_range","clear_research_range","present_catalogue"];
const inputs:RuntimeExecutorCapabilities["inputs"]=["query","authorized-history","human-answer","selected-scope","case-observation","layer-observation","attachments"];
export const runtimeActionRegistrySchema="ALTER TABLE runtime_action_calls ADD COLUMN IF NOT EXISTS metadata jsonb;";
export function flashRuntimeActionAdapters(transport?:typeof import("node:https").request):RuntimeActionAdapter[]{
 const old=runtimeActionFlashExecutor(transport),model=createModelExecutor(undefined,transport);
 const capabilities=(revision:string):RuntimeExecutorCapabilities=>({identity:{id:"flash-structured",revision},executor:"codex",transport:"flash-structured",models:["deepseek-flash"],actions:revision==="flash-structured.v4"?[...actions,"navigate_map","read_observation","set_map_control","workspace_collection","research_web"]:actions,inputs,tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1});
 const available=()=>{const reason=runtimeModelCredentialIssue({executor:"codex",provider:"deepseek",model:"deepseek-flash"});return {available:!reason,...(reason?{reason}:{})};};
 return [{capabilities:capabilities(runtimeActionAdapterRevision),accepts:()=>false,available,async decide(input,signal){return {decision:await old.decide(input.binding,input.context,input.phase,input.receipts,input.prior,signal,input.humanAnswer)};}},
  ...(["flash-structured.v3","flash-structured.v4"].map(revision=>({capabilities:capabilities(revision),accepts:revision==="flash-structured.v4"?authorizedFlashApi:()=>false,available,bindingMetadata:()=>({model:"deepseek-flash",providerMode:"structured-responses"}),async decide(input:RuntimeActionAdapterInput,signal){
   let prompt:string;try{prompt=runtimeActionInstructions+(revision==="flash-structured.v4"?"\nnavigate_map 是当前原地球页面的导航提案。仅当用户明确要求移动地图时提出 {capability:\"navigate_map\",targetRef:\"输入targets.navigation中的原身份\",place:\"用户所指地名或坐标\"}。place必须逐字使用该target的place，不得改目标、提供camera或自造经纬度。运行时核对原用户本次明确导航原话作为授权，worker从定位来源解析并等待原页面实际flight回执；读取该回执后再决定交付。导航不采用研究范围，不自动查询或显示目录。若原targets.navigation的arrivalCatalogue存在，只有原到达回执与权威覆盖范围核验保存后，后阶段targets.catalogueQueries才可能出现原到达网格目标；由你另提query_catalogue、读真实目录回执后决定交付或按用户原要求提present_catalogue。收到前不得用旧视野、原选格或假想到达点查询。无法确定目标时clarify。不要把否定、假设、只问解释当作移动许可。\nresearch_web 提议原用户允许的网页取证。仅 targets.webResearch 存在时可用；完成普通公开搜索用 {capability:\"research_web\",proposal:{mode:\"search\",query}}，读取指定原网页或PDF用 {capability:\"research_web\",proposal:{mode:\"read\",sources:[{url,locators?}]}}，URL 必须取自原目标。等真实原回执并按 stage 区分搜索摘要、网页节选和 PDF 原文；不把线索当已读取。\nworkspace_collection 在原工作台管理已显示的资料。提案为 {capability:\"workspace_collection\",proposal:{kind,ids?}}。只用 targets.collections 的 kinds；打开或比较候选时照 candidates 的原顺序按用户编号取 ids；保存（当前资料、勾选、整批）和打开清单、收藏或返回只传原 kind，运行时冻结集合与原版次。等原页面回执再交付。\nset_map_control 只接受当前页面的受控图层选项，提案为 {capability:\"set_map_control\",action:{kind:\"set-control\",layerId,controlId,valueId,publicationRevision}}。用 targets.mapControls 的原可见控制及发布修订。森林须用确切已发布日期，C40 须用原发布城市 ID；服务端会独立核对发布目录，页面控件状态和实际绘制分别回执。一次只提一项，读实际回执再交付，不宣称只接受配置就已绘制。\nread_observation 只读用户附加的原观测文件。action只含capability和targets.observations下发的targetRef；不得自报路径、变量、版本或统计值。附加文件只是读取授权，不是已经读到的数据，必须先提出read_observation并等待原文件真实回执，再决定继续或交付。回执中的netcdf提供原文件变量角色、非缺测UTC时段与掩码计数；未应用QC时不得宣称已通过质量筛选。较早阶段仅保留原引用，需要时可输出read_receipts读取同会话原回执。authorized.selectedContext.observationHistory 是经服务端核对的此前结构化读据，可直接复用并明示此前已保存；不得为复用重读原件。服务端会在读取及模型投递前复核原权限。":"")+"\nauthorized.selectedContext是原输入；researchState是按已核业务回执得到的当前阶段研究状态。较早阶段仅提供服务端核对摘要与原引用。若需要原文，输出{\"kind\":\"read_receipts\",\"references\":[{\"phase\":0,\"operationIds\":[\"原operationId\"]}]}。这是同会话内部只读读取，不创建业务操作；读取后下一阶段的requestedReceipts提供原回执。不得编造原引用。\nONEEARTH_EXECUTOR_INPUT\n"+JSON.stringify(buildRuntimeActionPublicInput(input));}
   catch{throw new ModelRequestNotSent("input","runtime-action-public-input");}
   const raw=await model(input.binding.config,prompt,signal,{outputSchema:{type:"object",description:"OneEarth动作或原回执读取JSON决策"},directFlash:true,singleRequest:true});
   try{return {decision:readRuntimeActionDecision(raw,true,revision==="flash-structured.v4")};}catch{throw new RuntimeActionDecisionInvalid("执行器返回的动作决策未通过格式或能力校验。");}
  }} satisfies RuntimeActionAdapter)))];
}
export function createRuntimeActionRegistry(adapters:RuntimeActionAdapter[]){
 const keys=new Set<string>();for(const adapter of adapters){const key=adapter.capabilities.identity.id+":"+adapter.capabilities.identity.revision;if(keys.has(key))throw Error("Duplicate runtime adapter revision.");keys.add(key);}
 const resolve=(binding:ExecutorBinding)=>adapters.find(a=>a.capabilities.identity.revision===binding.adapter.revision&&a.capabilities.identity.id===(binding.adapter.id??(binding.adapter.revision===runtimeActionAdapterRevision?"flash-structured":undefined)));
 const registered=adapters.filter(a=>![runtimeActionAdapterRevision,"flash-structured.v3"].includes(a.capabilities.identity.revision)).flatMap(adapter=>{
  const c=adapter.capabilities;
  const executorId=c.transport==="flash-structured"?"oneearth":c.executor;
  const modelServiceId=c.transport==="flash-structured"?"deepseek":c.executor==="codex"?"openai":"anthropic";
  return c.models.flatMap((model,index)=>{
   const config:ChatModel={executor:c.executor,provider:c.transport==="flash-structured"?"deepseek":"native",model,adapterId:c.identity.id};
   const selection:ChatExecutorSelection={executorId,modelServiceId,modelId:model};
   if(!model||!validChatModel(config)||!adapter.accepts(config))return [];
   return [{adapter,config,selection,id:index===0?c.identity.id:c.identity.id+":"+model}];
  });
 });
 function unsupported(){
  return new AgUiInputError("所选执行器与模型组合尚未注册，请选择可用组合。",422,"EXECUTOR_COMBINATION_UNSUPPORTED");
 }
 function select(config:ChatModel){
  const matches=adapters.filter(a=>a.accepts(config)&&a.capabilities.models.includes(config.model)&&(!config.adapterId||a.capabilities.identity.id===config.adapterId));
  if(matches.length!==1)throw unsupported();
  const adapter=matches[0],availability=adapter.available();if(!availability.available)throw new AgUiInputError(availability.reason??"所选执行器当前不可用。",422,"EXECUTOR_ADAPTER_UNAVAILABLE");
  return adapter;
 }
 function configForSelection(selection:ChatExecutorSelection):ChatModel {
  const matches=registered.filter(row=>row.selection.executorId===selection.executorId&&row.selection.modelServiceId===selection.modelServiceId&&row.selection.modelId===selection.modelId);
  if(matches.length!==1)throw unsupported();
  const config={...matches[0].config};
  select(config);
  return config;
 }
 function profiles():RuntimeExecutorProfile[]{return registered.map(({adapter,config,selection,id})=>{
  const c=adapter.capabilities,state=adapter.available();
  return {id,label:chatExecutorLabels[selection.executorId],config:{...config},selection:{...selection},adapter:c.identity,
   availability:{state:state.available?"available":"unavailable",...(state.reason?{reason:state.reason}:{})},capabilities:c.actions,inputKinds:c.inputs,recoveryMode:c.recovery,stopMode:c.stop,usageSource:c.usage,
   testScope:"隔离固定回环验证；"+(c.inputs.includes("attachments")?"附件支持明确时间条件与经服务端核对的数据集目录元数据；"+(c.actions.includes("read_observation")?"观测原件按当前授权和实际读回执提供；":""):"附件未注册；")+"真实供应商用量另行验收"};
 });}
 return {resolve,select,profiles,configForSelection};
}
export type RuntimeActionRegistry=ReturnType<typeof createRuntimeActionRegistry>;
