import {Router,json} from "express";
import {modelCredentialIssue,modelProfileAccessHeader,readModelProfileDraft} from "../src/domain/user-model-profile";
import {chatExecutorLabels,type ChatExecutorId} from "../src/domain/chat-executor-selection";
import {validModelProfileOwner,type userModelProfiles} from "./user-model-profiles";
import {runtimeModelEndpoint,type RuntimeModel} from "./runtime-model-catalog";
import {modelConnectionPolicy,modelEndpointFromBase,providerProbe} from "./user-model-transport";
import {AgUiInputError} from "./ag-ui-input";
import {allowsPersonalModelRequest} from "./access";
import {httpRequestBudget} from "./http-request-budget";

export function userModelProfileRoutes(store:ReturnType<typeof userModelProfiles>,configured:ReadonlyArray<RuntimeModel>){
 const router=Router();
 const probes=httpRequestBudget({concurrency:2,perMinute:30,perClientPerMinute:6,timeoutMs:15_000});
 router.use(json({limit:"10kb"}));
 router.post(["/test","/save"],async(req,res,next)=>{
  res.set("Cache-Control","no-store");
  const owner=req.get(modelProfileAccessHeader);
  const draft=readModelProfileDraft(req.body?.profile);
  const executor=req.body?.executor;
  try{
   if(!draft||!validModelProfileOwner(owner)||typeof executor!=="string"||!Object.hasOwn(chatExecutorLabels,executor))
    throw new AgUiInputError("请核对模型服务名称、Base URL、模型 ID 和 API 格式。",400,"MODEL_PROFILE_INVALID");
   if(!allowsPersonalModelRequest(req))
    throw new AgUiInputError("请通过 HTTPS 或在服务器本机配置模型服务凭据。",403,"MODEL_SETTINGS_SECURE_ACCESS");
   const target=modelEndpointFromBase(draft.baseUrl,draft.protocol);
   const approvedLocal=configured.some(model=>model.protocol===draft.protocol&&runtimeModelEndpoint(model).href===target.href);
   const token=store.credentials(draft,owner);
   const allowedLocal=modelConnectionPolicy(draft,token,approvedLocal);
   if(req.path==="/test"){
    const bridge=executor==="codex"&&draft.protocol==="chat-completions";
    if(executor==="claude"&&draft.protocol!=="messages")throw new AgUiInputError("Claude Code 需要 Messages 接口。该模型服务仍可保存。",422,"MODEL_PROTOCOL_UNAVAILABLE");
    if(executor==="codex"&&!bridge&&draft.protocol!=="responses")throw new AgUiInputError("Codex 需要 Responses 或 Chat Completions 接口。该模型服务仍可保存。",422,"MODEL_PROTOCOL_UNAVAILABLE");
    if(executor==="oneearth"&&draft.protocol!=="responses")throw new AgUiInputError("OneEarth 内置执行器需要 Responses 接口。该模型服务仍可保存。",422,"MODEL_PROTOCOL_UNAVAILABLE");
    const issue=modelCredentialIssue(executor as ChatExecutorId,!!token,allowedLocal);
    if(issue)throw new AgUiInputError(issue,422,"EXECUTOR_ADAPTER_UNAVAILABLE");
    await probes(req,res,async signal=>{
     try{
      await providerProbe(draft,token,allowedLocal,bridge,signal);
      if(!signal.aborted&&!res.destroyed)res.json({ok:true,protocol:draft.protocol,bridged:bridge});
     }catch(error){if(!signal.aborted)throw error;}
    });return;
   }
   res.json({profile:store.save(draft,owner,allowedLocal)});
  }catch(error){
   if(error instanceof AgUiInputError){res.status(error.status).json({error:error.message,code:error.code});return;}
   next(error);
  }
 });
 return router;
}
