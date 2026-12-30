import type {Pool} from "pg";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {runTranslationJobs,TranslationProviderUnavailable} from "./translation-engine";

// This file is written by the operator only after publication verification.
// Removing it stops admission without losing queued work or in-flight receipts.
export function startTranslationWorker(db:Pool,state:string){
 const controller=new AbortController();
 let inFlight=0,bulk=0,urgent=false,cooldown=0,failures=0;
 function control(){
  try{
   const v=JSON.parse(readFileSync(join(state,"translation-queue.json"),"utf8"));
   if(v?.language==="zh-CN"&&v?.enabled===true&&Number.isInteger(v.concurrency)&&v.concurrency>0&&v.concurrency<=6)
    return process.env.ONEEARTH_CLAUDE_GLM_DEFAULT==="true" ? 1 : v.concurrency as number;
  }catch{/* Disabled by default. */}
  return 0;
 }
 function report(event:Record<string,unknown>){
  const {model,size,good,elapsed,inputTokens,outputTokens,status,attempt,rejected,reason}=event;
  console.info(JSON.stringify({event:"discovery-translation",model,reason,size,good,elapsed,inputTokens,outputTokens,status,attempt,rejected:!!rejected}));
 }
 async function run(priority:boolean){
  inFlight++;if(priority)urgent=true;else bulk++;
  try{
   await runTranslationJobs(db,priority?1:7,controller.signal,report,priority?1000:undefined);
   failures=0;
  }catch(error){
   const unavailable=error instanceof TranslationProviderUnavailable;
   const wait=Math.min(unavailable?1800000:300000,(unavailable?300000:5000)*2**Math.min(6,failures++));
   cooldown=Math.max(cooldown,Date.now()+wait);
   console.warn("Translation worker paused after provider or publication failure");
  }finally{inFlight--;if(priority)urgent=false;else bulk--;}
 }
 let checking=false,nextCheck=0;
 async function tick(){
  if(checking||controller.signal.aborted||Date.now()<cooldown||Date.now()<nextCheck)return;
  checking=true;
  try{
   const concurrency=control();
   if(!concurrency){nextCheck=Date.now()+5000;return;}
   const result=await db.query(`SELECT max(priority) AS highest FROM translation_jobs WHERE lang='zh-CN' AND
    ((status='queued' AND available_at<=now()) OR (status='leased' AND lease_until<=now()))`);
   const highest=result.rows[0]?.highest;
   if(highest==null){nextCheck=Date.now()+2000;return;}
   if(highest>=1000&&!urgent)void run(true);
   if(bulk<concurrency&&inFlight<=concurrency)void run(false);
  }catch{cooldown=Date.now()+15000;}
  finally{checking=false;}
 }
 const timer=setInterval(()=>void tick(),1200);
 timer.unref();
 return ()=>{clearInterval(timer);controller.abort();};
}
