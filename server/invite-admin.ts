import express, {type Request} from "express";
import {inviteApi, inviteHours} from "../src/domain/invite-admin";
import type {AccountPrincipal} from "../src/domain/account-session";
import {isLocalAdministration} from "./access";
import {AccountAccessError, type AccountStore} from "./account-store";
import {workspacePrincipal} from "./workspace-key";

export function canManageInvites(req:Request, principal?:AccountPrincipal|null) {
  return !!principal?.accountId && principal.accountId===process.env.ONEEARTH_INVITE_ADMIN_ACCOUNT_ID &&
    isLocalAdministration(req) && ["localhost","127.0.0.1","[::1]"].includes(req.hostname);
}

export function inviteAdmin(store: AccountStore) {
  const router=express.Router();
  router.use(inviteApi,(req,res,next)=>{
    res.set("Cache-Control","private, no-store");
    if(!canManageInvites(req,workspacePrincipal(res))){
      res.status(403).json({error:"仅限本机指定管理员。"});return;
    }
    if(req.method!=="GET" && (!req.is("application/json") || req.get("origin")!==req.protocol+"://"+req.get("host"))){
      res.status(403).json({error:"请从本机管理页面操作。"});return;
    }
    next();
  },express.json({limit:"2kb"}));

  router.get(inviteApi,async (_req,res)=>{
    res.json({invites:await store.listInvites()});
  });
  router.post(inviteApi,async (req,res)=>{
    const {hours,note=""}=req.body??{};
    if(!inviteHours.includes(hours) || typeof note!=="string" || note.length>60 ||
      /[\u0000-\u001f]|oe_(invite|device|backup|recovery)_/i.test(note)){
      res.status(400).json({error:"请检查有效期和备注，勿填写代码。"});return;
    }
    const result=await store.issueInvite({actorId:workspacePrincipal(res)!.accountId,
      expiresAt:Date.now()+hours*3600000,note:note.trim()});
    res.status(201).json(result);
  });
  router.post(inviteApi+"/:id/revoke",async (req,res)=>{
    const id=req.params.id;
    if(typeof id!=="string" || !/^[1-9]\d{0,18}$/.test(id) || BigInt(id)>9223372036854775807n || req.body?.confirm!==true){
      res.status(400).json({error:"请确认要撤销的邀请码。"});return;
    }
    if(!await store.revokeCode({inviteId:id},workspacePrincipal(res)!.accountId)){
      res.status(409).json({error:"该邀请码已不可撤销，请查看最新状态。"});return;
    }
    res.sendStatus(204);
  });
  router.post(inviteApi+"/recovery",async (req,res)=>{
    const actorId=workspacePrincipal(res)!.accountId;
    const {accountId,verified}=req.body??{};
    if(verified!==true || typeof accountId!=="string" || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(accountId) || actorId===accountId){
      res.status(400).json({error:"请核对目标账号和身份确认信息。"});return;
    }
    try{
      const result=await store.issueRecovery(accountId,{actorId,expiresAt:Date.now()+15*60000});
      res.status(201).json(result);
    }catch(error){
      if(!(error instanceof AccountAccessError))throw error;
      res.status(404).json({error:"账号不存在或已停用。"});
    }
  });
  return router;
}
