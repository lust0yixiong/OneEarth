import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {isAbsolute} from "node:path";
import {validModelId,validModelServiceId,type ChatExecutorId,type ChatModelSelection} from "../src/domain/chat-executor-selection";
import type {ChatModel} from "../src/domain/chat-model";
import {userModelServiceId,type ModelApiFormat,type MessagesAuth} from "../src/domain/user-model-profile";
import {modelEndpointFromBase} from "./user-model-transport";
import type {userModelProfiles} from "./user-model-profiles";
import {isLoopbackProviderBaseUrl} from "../vendor/open-science-providers/transport/url-security";

export type ModelProtocol = ModelApiFormat;
export type ModelCapability = "tool-calling" | "structured-text";
export type ModelRequirements = {protocol:ModelProtocol; capability:ModelCapability; claudeGlm?:true};
export const claudeGlmAdapterId="claude-glm-structured";
export const claudeGlmEndpoint="https://open.bigmodel.cn/api/anthropic";
export type RuntimeModel = ChatModelSelection & {
  serviceLabel:string;
  protocol:ModelProtocol;
  capabilities:ModelCapability[];
  endpoint:string;
  credentialEnv:string;
  token?:string;
  revision:string;
  personal?:boolean;
  messagesAuth?:MessagesAuth;
  allowedLocal?:boolean;
  anonymous?:boolean;
};
export type RuntimeModelCatalog = ReturnType<typeof createRuntimeModelCatalog>;

export function createRuntimeModelCatalog(models:RuntimeModel[],profiles?:ReturnType<typeof userModelProfiles>){
  const records=new Map(models.map(model=>[JSON.stringify([model.modelServiceId,model.modelId]),model]));
  if(records.size!==models.length)throw Error("模型服务中存在重复模型。");
  return {models, authorize:profiles?.authorize, get:(serviceId:string,id:string)=>{
    const configured=records.get(JSON.stringify([serviceId,id]));
    if(configured)return configured;
    const personal=profiles?.get(serviceId,id);
    if(personal&&isLoopbackProviderBaseUrl(personal.endpoint)&&!models.some(model=>
      model.protocol===personal.protocol&&runtimeModelEndpoint(model).href===runtimeModelEndpoint(personal).href))return;
    return personal;
  }};
}

export function isClaudeGlmModel(model:RuntimeModel){
  return model.modelServiceId==="zhipu"&&model.modelId==="glm-5.4"&&model.protocol==="messages"&&
    model.endpoint===claudeGlmEndpoint&&model.credentialEnv==="ZHIPU_API_KEY"&&!model.personal&&!model.anonymous&&
    model.capabilities.length===1&&model.capabilities[0]==="structured-text";
}

export function acceptsRuntimeModel(requirements:ModelRequirements,model:RuntimeModel){
  // The CLI relay is a single deployment route, not a general Messages adapter.
  if(requirements.claudeGlm&&!isClaudeGlmModel(model))return false;
  const route=requirements.protocol===model.protocol||
    requirements.protocol==="responses"&&requirements.capability==="tool-calling"&&model.protocol==="chat-completions";
  return route&&model.capabilities.includes(requirements.capability);
}

export function configuredModelFor(catalog:RuntimeModelCatalog,executor:ChatExecutorId,config:ChatModel){
  const originalService=executor==="oneearth"?"deepseek":executor==="codex"?"openai":"anthropic";
  return catalog.get(config.modelServiceId??originalService,config.model);
}

export function runtimeModelEndpoint(model:RuntimeModel){
  if(model.personal||model.protocol==="chat-completions")return modelEndpointFromBase(model.endpoint,model.protocol);
  const url=new URL(model.endpoint);
  url.pathname=url.pathname.replace(/\/$/u,"")+(model.protocol==="responses"?"/responses":"/v1/messages");
  return url;
}

const allowedHosts:Record<string,{protocol:ModelProtocol;path:string}>={
  "api.openai.com":{protocol:"responses",path:"/v1"},
  "api.deepseek.com":{protocol:"responses",path:""},
  "api.anthropic.com":{protocol:"messages",path:""},
};
function safeEndpoint(value:unknown,protocol:ModelProtocol,official:boolean){
  if(typeof value!=="string")return;
  try{
    const url=new URL(value),path=url.pathname.replace(/\/$/u,"");
    if(url.username||url.password||url.hash||url.search)return;
    if(url.protocol==="http:"&&url.hostname==="127.0.0.1"&&url.port&&
      (protocol==="messages"?path==="":protocol==="chat-completions"?path.startsWith("/")||path==="":["","/v1"].includes(path)))return url.href;
    const known=allowedHosts[url.hostname];
    if(official&&url.protocol==="https:"&&!url.port&&known?.protocol===protocol&&known.path===path)return url.href;
  }catch{ /* Invalid deployment endpoint. */ }
}

function materialize(input:Omit<RuntimeModel,"revision"|"token">,env:NodeJS.ProcessEnv):RuntimeModel{
  const {serviceLabel: _label,...binding}=input;
  return {...input,token:env[input.credentialEnv]?.trim()||undefined,
    revision:createHash("sha256").update(JSON.stringify(binding)).digest("hex")};
}

// Older deployments supplied the model through the CLI environment. Import
// that setup into the catalog at startup so the adapters have one model source.
function legacyModelServices(env:NodeJS.ProcessEnv):RuntimeModel[]{
 const previous=[{name:"CODEX",modelServiceId:"openai",serviceLabel:"OpenAI",protocol:"responses",modelId:"gpt-5.4"},
  {name:"CLAUDE",modelServiceId:"anthropic",serviceLabel:"Anthropic",protocol:"messages",modelId:"claude-sonnet-4-6"}] as const;
 return previous.flatMap(({name,modelServiceId,serviceLabel,protocol,modelId})=>{
  const prefix="ONEEARTH_NATIVE_"+name+"_",candidate=env[prefix+"MODEL"]??modelId;
  if(candidate!==modelId)return [];
  const endpoint=safeEndpoint(env[prefix+"ENDPOINT"],protocol,env.ONEEARTH_NATIVE_ENABLE_OFFICIAL_HTTPS==="true");
  if(!endpoint||protocol==="responses"&&!/^\/v1\/?$/u.test(new URL(endpoint).pathname))return [];
  return [materialize({modelServiceId,serviceLabel,modelId,protocol,endpoint,credentialEnv:prefix+"TOKEN",capabilities:["tool-calling"]},env)];
 });
}

export function loadRuntimeModelCatalog(env:NodeJS.ProcessEnv=process.env,profiles?:ReturnType<typeof userModelProfiles>){
  const fallback=materialize({modelServiceId:"deepseek",serviceLabel:"DeepSeek",modelId:"deepseek-flash",
    protocol:"responses",capabilities:["structured-text"],endpoint:"https://api.deepseek.com/",credentialEnv:"DEEPSEEK_API_KEY"},env);
  const file=env.ONEEARTH_MODEL_CATALOG_FILE;
  const finish=(models:RuntimeModel[])=>{
    if(env.ONEEARTH_CLAUDE_GLM_DEFAULT==="true"){
      if(models.some(model=>model.modelServiceId==="zhipu"&&model.modelId==="glm-5.4"))
        throw Error("GLM 5.4 已由 Claude Code 专用通道管理，不能重复登记。");
      models.unshift(materialize({modelServiceId:"zhipu",serviceLabel:"智谱",modelId:"glm-5.4",protocol:"messages",
        capabilities:["structured-text"],endpoint:claudeGlmEndpoint,credentialEnv:"ZHIPU_API_KEY"},env));
    }
    if(models.length>49)throw Error("运行时模型目录与内置模型合计不能超过 49 项。");
    return createRuntimeModelCatalog(models,profiles);
  };
  if(!file)return finish([fallback,...legacyModelServices(env)]);
  if(!isAbsolute(file))throw Error("ONEEARTH_MODEL_CATALOG_FILE 必须是绝对路径。");
  let document:unknown;
  try{document=JSON.parse(readFileSync(file,"utf8"));}catch{throw Error("无法读取运行时模型目录。");}
  const versioned=document as {version?:unknown;services?:unknown}|null;
  if(versioned?.version!==1||!Array.isArray(versioned.services)||versioned.services.length>24)throw Error("运行时模型目录格式无效。");
  const models:RuntimeModel[]=[],services=new Set<string>();
  for(const row of versioned.services){
    const {id,label,protocol,credentialEnv,models:entries}=row??{};
    if(!validModelServiceId(id)||userModelServiceId(id)||services.has(id)||typeof label!=="string"||!label.trim()||label.length>100||/[\u0000-\u001f]/u.test(label)||
      (protocol!=="responses"&&protocol!=="messages"&&protocol!=="chat-completions")||typeof credentialEnv!=="string"||!/^[A-Z][A-Z0-9_]{1,99}$/u.test(credentialEnv)||
      !Array.isArray(entries)||!entries.length)throw Error("运行时模型服务配置无效。");
    const endpoint=safeEndpoint(row.endpoint,protocol,env.ONEEARTH_MODEL_ALLOW_OFFICIAL_HTTPS==="true");
    if(!endpoint)throw Error("运行时模型上游须使用受控回环或获准的官方 HTTPS 地址。");
    services.add(id);
    for(const entry of entries){
      const {id:modelId,capabilities}=entry??{};
      if(!validModelId(modelId)||!Array.isArray(capabilities)||!capabilities.length||
        capabilities.some(kind=>kind!=="tool-calling"&&kind!=="structured-text"))
        throw Error("运行时模型配置无效。");
      models.push(materialize({modelServiceId:id,serviceLabel:label,modelId,protocol,endpoint,credentialEnv,
        capabilities:[...new Set<ModelCapability>(capabilities)].sort()},env));
    }
  }
  if(models.length>48)throw Error("运行时模型目录最多支持 48 个模型。");
  if(!services.has("deepseek"))models.unshift(fallback);
  return finish(models);
}
