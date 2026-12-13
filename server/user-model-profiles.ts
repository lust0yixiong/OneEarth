import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";
import {closeSync,constants,fstatSync,linkSync,lstatSync,mkdirSync,openSync,readFileSync,unlinkSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import type {Request,Response} from "express";
import {workspaceKey} from "./workspace-key";
import {modelProfileAccessHeader} from "../src/domain/user-model-profile";
import {savedMessagesAuth,type ModelProfileDraft,type SavedModelProfile,userModelServiceId} from "../src/domain/user-model-profile";
import type {RuntimeModel} from "./runtime-model-catalog";
import {AgUiInputError} from "./ag-ui-input";
import {approvedLanModelBase} from "./user-model-transport";

type Record={view:SavedModelProfile;owner:string;allowedLocal:boolean;encrypted?:string};
const ownerHash=(owner:string)=>createHash("sha256").update(owner).digest("hex");
export const validModelProfileOwner=(v:unknown):v is string=>typeof v==="string"&&/^[a-f\d]{64}$/u.test(v);

export function modelProfileOwner(req:Request,res:Response){
 const original=req.get(modelProfileAccessHeader);
 if(!validModelProfileOwner(original))return;
 const key=workspaceKey(res);
 if(key)return ownerHash("profile:"+key+":"+original);
 return process.env.ONEEARTH_ACCOUNTS_ENABLED==="1"?undefined:original;
}

function privateFile(file:string):Buffer {
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.uid!==process.getuid?.()||s.mode&0o077||s.size>16384)throw Error("Invalid model profile file.");
  return readFileSync(fd);
 }finally{closeSync(fd);}
}
export function userModelProfiles(stateDir:string){
 const root=join(stateDir,process.env.ONEEARTH_ACCOUNTS_ENABLED==="1"?"workspace-model-profiles":"user-model-profiles"),secret=join(root,"key");
 function checkDirectory(){
  const stat=lstatSync(root);
  if(!stat.isDirectory()||stat.uid!==process.getuid?.()||stat.mode&0o077)throw Error("Invalid model profile directory.");
 }
 function vaultKey(create=false){
  if(create){
   mkdirSync(root,{recursive:true,mode:0o700});
   checkDirectory();
   const tmp=join(root,randomBytes(16).toString("hex")+".tmp");
   writeFileSync(tmp,randomBytes(32),{mode:0o600,flag:"wx"});
   try{linkSync(tmp,secret);}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
   finally{unlinkSync(tmp);}
  }
  checkDirectory();
  return privateFile(secret);
 }
 function read(id:string):Record|undefined {
  if(!userModelServiceId(id))return;
  try{checkDirectory();return JSON.parse(privateFile(join(root,id+".json")).toString());}
  catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return;throw e;}
 }
 function decrypt(row:Record){
  if(!row.encrypted)return;
  const packet=Buffer.from(row.encrypted,"base64");
  const cipher=createDecipheriv("aes-256-gcm",vaultKey(),packet.subarray(0,12));
  cipher.setAAD(Buffer.from(row.view.id+"\n"+row.view.baseUrl));
  cipher.setAuthTag(packet.subarray(12,28));
  return Buffer.concat([cipher.update(packet.subarray(28)),cipher.final()]).toString();
 }
 function credentials(draft:ModelProfileDraft,owner:string){
  const prev=draft.previousId?read(draft.previousId):undefined;
  if(draft.previousId&&(!prev||prev.owner!==ownerHash(owner)))throw new AgUiInputError("无法读取该模型服务配置。",404,"MODEL_PROFILE_UNKNOWN");
  return draft.apiKey??(prev&&prev.view.protocol===draft.protocol&&
   new URL(prev.view.baseUrl).href.replace(/\/+$/u,"")===new URL(draft.baseUrl).href.replace(/\/+$/u,"")?decrypt(prev):undefined);
 }
 function save(draft:ModelProfileDraft,owner:string,allowedLocal:boolean):SavedModelProfile {
  const token=credentials(draft,owner),key=vaultKey(true),id="user-"+randomBytes(16).toString("hex");
  const {label,baseUrl,modelId,protocol,lanAccess}=draft;
  const view={id,label,baseUrl,modelId,protocol,hasKey:!!token,...(protocol==="messages"?{messagesAuth:draft.messagesAuth??"x-api-key"}:{}),...(lanAccess?{lanAccess}:{})};
  let encrypted:string|undefined;
  if(token){
   const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
   cipher.setAAD(Buffer.from(id+"\n"+view.baseUrl));
   const ciphertext=Buffer.concat([cipher.update(token,"utf8"),cipher.final()]);
   encrypted=Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString("base64");
  }
  const file=join(root,id+".json");
  writeFileSync(file,JSON.stringify({view,owner:ownerHash(owner),allowedLocal,encrypted}),{flag:"wx",mode:0o600});
  return view;
 }
 function get(id:string,modelId:string):RuntimeModel|undefined {
  const row=read(id);
  if(!row||row.view.modelId!==modelId)return;
  if(row.view.lanAccess&&!approvedLanModelBase(row.view))return;
  const {baseUrl,protocol,label}=row.view,token=decrypt(row);
  return {modelId,modelServiceId:id,serviceLabel:label,endpoint:baseUrl,protocol,credentialEnv:"",
   ...(protocol==="messages"?{messagesAuth:savedMessagesAuth(row.view)}:{}),
   personal:true,allowedLocal:row.allowedLocal,token,anonymous:!token,revision:id,
   capabilities:protocol==="responses"?["tool-calling","structured-text"]:["tool-calling"]};
 }
 return {get,credentials,save,authorize:(id:string,owner:unknown)=>validModelProfileOwner(owner)&&read(id)?.owner===ownerHash(owner)};
}
