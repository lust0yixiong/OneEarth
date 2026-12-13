import { accountLocal } from "./account-runtime";
import {modelProfileAccessHeader,readModelProfileDraft,userModelServiceId,type ModelProfileDraft,type SavedModelProfile} from "./user-model-profile";
import type {ChatExecutorId} from "./chat-executor-selection";
import {ChatResponseError} from "./chat-response";

const profilesKey="oneearth.model-profiles.v1",ownerKey=profilesKey+".owner";
export const modelProfileSecureAccessMessage="请通过 HTTPS 或本机回环地址使用个人模型服务。";

export function allowsPersonalModelProfiles(address:Pick<Location,"protocol"|"hostname">|undefined=globalThis.location){
 return address?.protocol==="https:" || address?.protocol==="http:" &&
  ["localhost","127.0.0.1","[::1]"].includes(address.hostname);
}

export function modelProfileOwner(create=false){
 if(!allowsPersonalModelProfiles())return;
 let key=accountLocal().getItem(ownerKey)??undefined;
 if(!key&&create){
  key=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
  accountLocal().setItem(ownerKey,key);
 }
 return typeof key==="string"&&/^[a-f0-9]{64}$/u.test(key)?key:undefined;
}

export function chatModelProfileOwner(modelServiceId:unknown){
 if(!userModelServiceId(modelServiceId))return;
 if(!allowsPersonalModelProfiles())
  throw new ChatResponseError(modelProfileSecureAccessMessage,"MODEL_SETTINGS_SECURE_ACCESS");
 return modelProfileOwner();
}

export function localModelProfiles():SavedModelProfile[]{
 try {
  const all:unknown=JSON.parse(accountLocal().getItem(profilesKey)??"[]");
  return Array.isArray(all)?all.filter((row):row is SavedModelProfile=>!!row&&userModelServiceId(row.id)&&
   typeof row.hasKey==="boolean"&&!!readModelProfileDraft({label:row.label,baseUrl:row.baseUrl,modelId:row.modelId,protocol:row.protocol,lanAccess:row.lanAccess,messagesAuth:row.messagesAuth})).slice(0,40):[];
 }catch{return [];}
}
export function rememberModelProfile(profile:SavedModelProfile,previousId?:string){
 const next=[profile,...localModelProfiles().filter(row=>row.id!==profile.id&&row.id!==previousId)].slice(0,40);
 accountLocal().setItem(profilesKey,JSON.stringify(next));
 return next;
}
export async function submitModelProfile(action:"test"|"save",profile:ModelProfileDraft,executor:ChatExecutorId){
 if(!allowsPersonalModelProfiles())throw Error(modelProfileSecureAccessMessage);
 const owner=modelProfileOwner(true);
 if(!owner)throw Error("当前浏览器无法保存模型服务授权。");
 const response=await fetch("/api/runtime/model-profiles/"+action,{
  method:"POST",headers:{"content-type":"application/json",[modelProfileAccessHeader]:owner},
  body:JSON.stringify({profile,executor}),mode:"same-origin",referrerPolicy:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000),
 });
 const result=await response.json().catch(()=>undefined);
 if(!response.ok)throw Error(result?.error??"无法配置模型服务。");
 if(action==="test"&&result?.ok)return undefined;
 const saved=result?.profile;
 if(!saved||!userModelServiceId(saved.id)||typeof saved.hasKey!=="boolean")throw Error("服务器未返回已保存的模型服务。");
 return saved as SavedModelProfile;
}
