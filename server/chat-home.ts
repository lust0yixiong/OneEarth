import {Router,type Response} from "express";
import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from "node:fs";
import path from "node:path";
import {defaultHomeQuestions,parseHomeQuestions} from "../src/domain/chat-home";
import {localAdministrationOnly} from "./access";
import {publicChatHomeQuestionItems,publicChatHomeQuestionReferences,type ChatHomeAuthorizationScope,type ChatHomePublicationStore,type ChatHomeQuestionReferenceView} from "./chat-home-publication";

export type ChatHomePublicQuestionReferences = (signal?: AbortSignal) => Promise<ChatHomeQuestionReferenceView[] | undefined>;

export interface ChatHomeSettingsOptions {
  publication?: ChatHomePublicationStore;
  scope?: (res: Response) => ChatHomeAuthorizationScope | undefined;
  /** Explicit deployment-enabled public RQ1 reference provider; used only when accounts are disabled. */
  publicQuestionReferences?: ChatHomePublicQuestionReferences;
}

export function chatHomeSettings(filename:string, options:ChatHomeSettingsOptions={}){
  const router=Router();
  function read(){
    let questions:string[];
    try{questions=parseHomeQuestions(JSON.parse(readFileSync(filename,"utf8")).questions);}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;
      questions=[...defaultHomeQuestions];
    }
    return {questions,revision:createHash("sha256").update(JSON.stringify(questions)).digest("hex")};
  }
  async function readWithTrustedItems(res:Response,signal?:AbortSignal){
    const base=read();
    const publicReferences=options.publicQuestionReferences;
    if(publicReferences){
      try{
        const references=await publicReferences(signal);
        if(references?.length)return {...base,questionReferences:references};
      }catch{
        // Public reference unavailable never changes legacy questions/revision or invents a card.
      }
      return base;
    }
    const publication=options.publication;
    const scope=options.scope?.(res);
    if(!publication || !scope)return base;
    try{
      const listed=await publication.list(scope, undefined, "chat-home.trusted-card.read");
      if(listed.status!=="ok" || !listed.items.length)return base;
      const questionItems=publicChatHomeQuestionItems(listed.items);
      // Unverified-edition paper relations are a separate, non-member read-only boundary:
      // frozen verified questionItems never receive fabricated revision values or counts.
      const questionReferences=publicChatHomeQuestionReferences(listed.items);
      if(!questionItems.length && !questionReferences.length)return base;
      return {...base,...(questionItems.length?{questionItems}:{}),...(questionReferences.length?{questionReferences}:{})};
    }catch{
      // Trusted extension unavailable never changes legacy questions/revision semantics.
      return base;
    }
  }
  router.get("/",async(req,res)=>{
    const controller=new AbortController();
    const abort=()=>controller.abort();
    res.once("close",abort);
    try{
      const body=await readWithTrustedItems(res,controller.signal);
      if(!res.destroyed)res.set("Cache-Control","no-store").json(body);
    }
    catch{if(!res.destroyed)res.status(500).json({error:"无法读取首页问题配置，请稍后重试。"});}
    finally{res.off("close",abort);}
  });
  router.put("/",localAdministrationOnly,async(req,res)=>{
    if(!req.is("application/json")){res.status(403).json({error:"请通过设置页面保存首页问题。"});return;}
    let questions:string[];
    try{
      questions=parseHomeQuestions(req.body?.questions);
      if(typeof req.body.revision!=="string" || !/^[a-f0-9]{64}$/.test(req.body.revision))throw Error("配置版本无效，请重新读取后保存。");
    }catch(error){res.status(400).json({error:error instanceof Error?error.message:"首页问题格式无效。"});return;}
    const temporary=filename+"."+randomUUID();
    try{
      if(read().revision!==req.body.revision){res.status(409).json({error:"其他页面已更新首页问题，请取消修改后重新编辑。"});return;}
      mkdirSync(path.dirname(filename),{recursive:true});
      // Legacy edits only write the legacy string list, never trusted bindings.
      writeFileSync(temporary,JSON.stringify({questions},null,2)+"\n",{mode:0o600});
      renameSync(temporary,filename);
      res.set("Cache-Control","no-store").json(await readWithTrustedItems(res));
    }catch{res.status(500).json({error:"首页问题保存失败，请稍后重试。"});}
    finally{rmSync(temporary,{force:true});}
  });
  return router;
}
