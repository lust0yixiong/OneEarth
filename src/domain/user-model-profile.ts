import {validModelId,type ChatExecutorId} from "./chat-executor-selection";

export const modelProfileAccessHeader="X-OneEarth-Model-Profile-Key";
export const userModelServiceId=(value:unknown):value is string=>typeof value==="string"&&/^user-[a-f\d]{32}$/u.test(value);
export type ModelApiFormat="responses"|"chat-completions"|"messages";
export const modelApiFormats:ModelApiFormat[]=["responses","chat-completions","messages"];
export type ModelLanAccess="https"|"http";
export type ModelProfileDraft={label:string;baseUrl:string;modelId:string;protocol:ModelApiFormat;apiKey?:string;previousId?:string;lanAccess?:ModelLanAccess};
export type SavedModelProfile=Omit<ModelProfileDraft,"apiKey"|"previousId">&{id:string;hasKey:boolean};
export const modelCredentialUnavailable="所选模型服务尚未配置运行时凭据。";
export function modelCredentialIssue(executor:ChatExecutorId|undefined,hasKey:boolean,allowsAnonymous:boolean){
 if(!hasKey&&(!allowsAnonymous||executor==="oneearth"))return modelCredentialUnavailable;
}


export function readModelProfileDraft(raw:unknown):ModelProfileDraft|undefined {
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return;
 const {label,baseUrl,modelId,protocol,apiKey,previousId,lanAccess}=raw as Partial<ModelProfileDraft>;
 if(Object.keys(raw).some(k=>!["label","baseUrl","modelId","protocol","apiKey","previousId","lanAccess"].includes(k))||
  typeof label!=="string"||!label.trim()||label.length>80||/[\u0000-\u001f]/u.test(label)||
  typeof baseUrl!=="string"||baseUrl.length>1000||typeof modelId!=="string"||!validModelId(modelId.trim())||!protocol||!modelApiFormats.includes(protocol)||
  apiKey!==undefined&&(typeof apiKey!=="string"||apiKey.length>4096||/[\s\u0000-\u001f]/u.test(apiKey.trim()))||
  previousId!==undefined&&!userModelServiceId(previousId)||
  lanAccess!==undefined&&lanAccess!=="https"&&lanAccess!=="http")return;
 try{
  const url=new URL(baseUrl.trim());
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)return;
  return {label:label.trim(),baseUrl:url.href,modelId:modelId.trim(),protocol,
   ...(apiKey?.trim()?{apiKey:apiKey.trim()}:{}),...(previousId?{previousId}:{}),...(lanAccess?{lanAccess}:{})};
 }catch{return;}
}
