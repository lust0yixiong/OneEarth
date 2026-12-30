import express from "express";
import {randomBytes} from "node:crypto";
import {canManageInvites} from "./invite-admin";
import {restoreAccountTaskAccess,restoredAccountKeys} from "./account-task-access";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import type {Request,RequestHandler} from "express";
import {accountStore,accountHash,AccountAccessError,type AccountStore} from "./account-store";
import {productDatabase} from "./product-database";
import {accountRequest,assertOwnedResource,claimAccountConversation,resourceOwner,sameAccount,legacyResourceExists} from "./account-ownership";
import {workspaceHeader} from "../src/domain/account-session";
import {readAgUiInput} from "./ag-ui-input";
import {allowsPersonalModelRequest} from "./access";
const cookieName="oneearth_session";
function token(req:Request){
 const values=(req.headers.cookie??"").split(";").map(value=>value.trim()).filter(value=>value.startsWith(cookieName+"="));
 if(values.length!==1)return;
 const value=values[0].slice(cookieName.length+1);
 return /^[A-Za-z0-9_-]{43}$/u.test(value)?value:undefined;
}
function requestIp(req:Request){return req.socket.remoteAddress??"";}
function sameOrigin(req:Request){
 const origin=req.get("origin");
 return req.get("sec-fetch-site")!=="cross-site"&&(!origin||origin===req.protocol+"://"+req.get("host"));
}
function failure(res:express.Response,error:unknown){
 res.status(error instanceof AccountAccessError?error.status:503).json({error:error instanceof AccountAccessError?error.message:"账号服务暂时不可用。"});
}
export async function createAccountAccess(options:{store?:AccountStore;enabled?:boolean}={}){
 const enabled=options.enabled??process.env.ONEEARTH_ACCOUNTS_ENABLED==="1";
 const store=enabled?(options.store??await accountStore(productDatabase("RUNTIME"))):undefined;
 const router=express.Router();
 router.use("/api/auth",express.json({limit:"2kb"}),(_req,res,next)=>{res.set("Cache-Control","no-store");next();});
 const setCookie=(req:Request,res:express.Response,value:string,maxAge:number)=>res.cookie(cookieName,value,{httpOnly:true,sameSite:"strict",secure:req.secure,path:"/",maxAge});
 router.get("/api/auth/session",async(req,res)=>{
  try{const principal=store?await store.authenticate(token(req),requestIp(req),true):null;
   res.json({enabled,principal,...(canManageInvites(req,principal)?{canManageInvites:true}:{})});}catch(error){failure(res,error);}
 });
 router.post("/api/auth/redeem",async(req,res)=>{
  try{
   if(!sameOrigin(req)||!allowsPersonalModelRequest(req))throw new AccountAccessError(403,"请从同源 HTTPS 页面或服务器本机登录。");
   if(!store||!req.is("application/json")||typeof req.body?.code!=="string"||Object.keys(req.body).length!==1)throw new AccountAccessError(400,"请输入有效代码。");
   const result=await store.redeem(req.body.code,requestIp(req));
   setCookie(req,res,result.token,result.expiresAt-Date.now());
   res.json({enabled:true,principal:result.principal,...(canManageInvites(req,result.principal)?{canManageInvites:true}:{}),...(result.backupCodes?{backupCodes:result.backupCodes}:{})});
  }catch(error){failure(res,error);}
 });
 router.post("/api/auth/logout",async(req,res)=>{
  try{if(!sameOrigin(req))throw new AccountAccessError(403);
   const owner=await store?.authenticate(token(req),requestIp(req),true);
   if(owner&&req.get(workspaceHeader)!==owner.workspaceId)throw new AccountAccessError(403,"工作区已切换，请刷新后重试。");
   await store?.logout(token(req));setCookie(req,res,"",0);res.json({enabled,principal:null});
  }catch(error){failure(res,error);}
 });
 router.post("/api/auth/device-code",async(req,res)=>{
  try{
   if(!store||!sameOrigin(req)||!allowsPersonalModelRequest(req))throw new AccountAccessError();
   const principal=await store.authenticate(token(req),requestIp(req));
   if(!principal)throw new AccountAccessError();
   if(req.get(workspaceHeader)!==principal.workspaceId)throw new AccountAccessError(403,"工作区已切换，请刷新后重试。");
   res.json(await store.deviceCode(principal,requestIp(req)));
  }catch(error){failure(res,error);}
 });
 router.use("/api/auth",((error,req,res,next)=>{if(error)failure(res,new AccountAccessError(400,"账号请求正文无效。"));else next();}) as express.ErrorRequestHandler);
 const privateApi:RequestHandler=(req,res,next)=>{
  const path=req.path.toLowerCase().replace(/\/+$/u,"")||"/";
  if(!store||!path.startsWith("/api/")||path==="/api/health"){next();return;}
  if(path.startsWith("/api/auth/")){res.status(404).json({error:"没有找到对应接口。"});return;}
  void (async()=>{
   if(!sameOrigin(req))throw new AccountAccessError(403,"请通过同源页面访问。");
   const sessionToken=token(req),sessionIp=requestIp(req),principal=await store.authenticate(sessionToken,sessionIp);
   if(!principal)throw new AccountAccessError();
   if(req.get(workspaceHeader)!==principal.workspaceId)throw new AccountAccessError(403,"工作区已切换，请刷新后重试。");
   res.locals.accountPrincipal=principal;res.set("Cache-Control","no-store");
   // Existing anonymous observation holdings have no account grant; keep them quarantined.
   if(/^\/api\/(?:observation-materials|constellations\/(?:observations|events|[^/]+\/observations))(?:\/|$)/u.test(path))throw new AccountAccessError(403,"该资料尚未取得当前工作区授权。");
   const bindings:[string,string][]=[];
   const task=path.match(/^\/api\/tasks\/([^/]+)/u);
   const conversation=path.match(/^\/api\/workspaces\/([^/]+)/u)||path.match(/^\/api\/ag-ui\/threads\/([^/]+)/u);
   if(task)bindings.push(["task",task[1]]);
   if(conversation)bindings.push(["conversation",conversation[1]]);
   const operation=path.match(/\/operations\/([^/]+)/u);if(operation)bindings.push(["task",operation[1]]);
   const collection=path.match(/^\/api\/workspace-collection-snapshots\/([^/]+)\/([^/]+)/u);
   if(collection&&req.method!=="POST")bindings.push(["conversation",collection[1]],["task",collection[2]]);
   for(const [kind,id] of bindings){
    // The proof reader never claims an empty conversation on behalf of a caller.
    if(kind==="conversation" && (req.method==="GET"||req.method==="HEAD")&&path.endsWith("/advance"))
     await assertOwnedResource(store.pool,kind,id,principal);
    else if(kind==="conversation")await claimAccountConversation(store.pool,principal,accountHash(sessionToken!),id);
    else await assertOwnedResource(store.pool,kind,id,principal);
   }
   for(const [key,value] of Object.entries(req.query))if(["anchorRunId","taskId","runId","previousTaskId","sourceRunId","accessRunId"].includes(key)){
    if(typeof value!=="string")throw new AccountAccessError(400);await assertOwnedResource(store.pool,"task",value,principal);
   }
   const authorizeBody=async()=>{
    const body=req.body;
    const sessionHash=accountHash(sessionToken!);
    const taskIds=new Set(bindings.filter(([kind])=>kind==="task").map(([,id])=>id.toLowerCase()));
    for(const [key,value] of Object.entries(req.query))if(["anchorRunId","taskId","runId","previousTaskId","sourceRunId","accessRunId"].includes(key)&&typeof value==="string")taskIds.add(value.toLowerCase());
    const providedKeys=new Set<string>();
    const suppliedKey=req.get(workspaceDiscoveryAccessHeader);if(suppliedKey)providedKeys.add(suppliedKey);
    let newRun:string|undefined,newConversation:string|undefined;
    if(path==="/api/ag-ui"&&req.method==="POST"){const decoded=readAgUiInput(body);newRun=decoded.id;newConversation=decoded.body.conversationId;}
    else if(path==="/api/tasks"&&req.method==="POST"){newRun=body?.id;newConversation=body?.input?.conversationId;}
    else if(collection&&req.method==="POST"){newRun=collection[2];newConversation=collection[1];}
    if(newConversation){
     const owner=await resourceOwner(store.pool,"conversation",newConversation);
     if(owner?!sameAccount(owner,principal):await legacyResourceExists(store.pool,"conversation",newConversation))throw new AccountAccessError(404,"没有找到对应会话。");
    }
    if(newRun){
     const owner=await resourceOwner(store.pool,"task",newRun);
     if(owner?!sameAccount(owner,principal):await legacyResourceExists(store.pool,"task",newRun))throw new AccountAccessError(404,"没有找到对应任务。");
    }
    if(newConversation)await claimAccountConversation(store.pool,principal,sessionHash,newConversation);
    const walk=async(value:unknown,depth=0):Promise<void>=>{
     if(depth>32)throw new AccountAccessError(400);
     if(!value||typeof value!=="object")return;
     if("kind" in value&&value.kind==="reference"&&"messageId" in value&&typeof value.messageId==="string"){
      await assertOwnedResource(store.pool,"task",value.messageId,principal);taskIds.add(value.messageId.toLowerCase());
     }
     for(const [key,item] of Object.entries(value)){
      if(typeof item==="string"&&["runId","taskId","previousTaskId","parentTaskId","parentRunId","sourceRunId","anchorRunId","accessRunId","originRunId","operationId","interruptId"].includes(key)){
       if(item===newRun){const owner=await resourceOwner(store.pool,"task",item);if(owner&&!sameAccount(owner,principal))throw new AccountAccessError(404);}
       else {await assertOwnedResource(store.pool,"task",item,principal);taskIds.add(item.toLowerCase());}
      }
      else if(typeof item==="string"&&["conversationId","threadId"].includes(key)){
       if(item!==newConversation)await assertOwnedResource(store.pool,"conversation",item,principal);
      }
      else if(key==="accessKey"&&typeof item==="string")providedKeys.add(item);
      else await walk(item,depth+1);
     }
    };
    await walk(body);
    if(task&&path===`/api/tasks/${task[1]}/access`&&req.method==="POST"){
     res.json(await restoreAccountTaskAccess(store.pool,principal,sessionHash,task[1]));return;
    }
    const restoredKeys=await restoredAccountKeys(store.pool,principal,sessionHash,providedKeys,taskIds);
    let checking=false,closed=false;
    const finish=()=>{closed=true;clearInterval(timer);};
    const timer=setInterval(()=>{if(checking)return;checking=true;
     void store.authenticate(sessionToken,sessionIp,false).then(current=>{if(!sameAccount(current??undefined,principal))res.end();})
      .catch(()=>res.end()).finally(()=>{checking=false;});},1000);timer.unref();
    res.once("close",finish);res.once("finish",finish);
    const sessionRef=randomBytes(24).toString("base64url");
    const chatHomeSession={
     sessionRef,
     isActive:()=>!closed&&!res.destroyed&&!res.writableEnded,
     async verifyCurrentSession(){
      if(closed||res.destroyed||res.writableEnded)return null;
      const current=await store.authenticate(sessionToken,sessionIp,false);
      return current&&sameAccount(current,principal)?current:null;
     },
    };
    accountRequest.run({principal,sessionHash,restoredKeys,chatHomeSession},next);
   };
   const authorize=()=>void authorizeBody().catch(error=>failure(res,error instanceof AccountAccessError?error:new AccountAccessError(400,"请求身份无效。")));
   const needsBody=req.method==="POST"&&(path==="/api/ag-ui"||path==="/api/tasks"||!!collection||path.startsWith("/api/workspaces/"));
   if(!needsBody){authorize();return;}
   const limit=collection?"16mb":path.startsWith("/api/workspaces/")?"24kb":path==="/api/ag-ui"?"256kb":"192kb";
   express.json({limit})(req,res,error=>{if(error){failure(res,new AccountAccessError(400,"请求正文无效。"));return;}authorize();});
  })().catch(error=>failure(res,error));
 };
 return {router,privateApi,store,close:async()=>{if(store&&!options.store)await store.close();}};
}
