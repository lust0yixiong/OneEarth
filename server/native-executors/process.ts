import {hostname} from "node:os";
import {randomUUID} from "node:crypto";
import {writeFileSync,renameSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {openNativeRunner,stopNativeRunner} from "./broker";
import {nativeRunnerIdentity} from "./spawn-runner.mjs";
import type {NativeProcessIdentity} from "./checkpoint";
import type {NativeProposal} from "./protocol";

export type NativeTerminal={text:string;sessionId:string;turnId:string;rootTurnId:string;parentTurnId?:string;usage?:unknown};
export async function stopNativeProcess(identity:NativeProcessIdentity):Promise<"stopped"|"not-running"|"unconfirmed">{
 if(identity.host!==hostname())return "unconfirmed";
 return stopNativeRunner(identity);
}
export async function runNativeProcess(command:Record<string,unknown>&{directory:string;endpoint:string;timeoutMs:number},signal:AbortSignal,hooks:{
 process:(identity:NativeProcessIdentity)=>Promise<void>;
 session:(value:{sessionId:string;parentTurnId?:string;rootTurnId?:string})=>Promise<void>;
 proposal:(proposal:NativeProposal)=>Promise<unknown>;
 attachProcess:(pid:number)=>Promise<void>;
}):Promise<NativeTerminal>{
 const endpoint=new URL(command.endpoint),port=Number(endpoint.port||80),ownerNonce=randomUUID();
 const child=await openNativeRunner({directory:command.directory,port,ownerNonce},signal);
 let identity:NativeProcessIdentity|undefined,failure:Error|undefined,result:NativeTerminal|undefined,diagnostics="";
 const exit=child.exit;
 child.stderr.on("data",chunk=>{diagnostics=(diagnostics+chunk).slice(-1000);});
 const kill=child.stop;
 const abort=()=>kill();signal.addEventListener("abort",abort,{once:true});
 let heartbeat:ReturnType<typeof setInterval>|undefined;
 const lease=()=>{const path=join(command.directory,"lease.json"),tmp=path+".tmp";writeFileSync(tmp,JSON.stringify({ownerNonce,parentPid:child.parentPid,at:Date.now()}),{mode:0o600});renameSync(tmp,path);};
 const lines=createInterface({input:child.stdout});
 try{
  signal.throwIfAborted();if(!child.pid)throw Error("Native process did not start.");
  const iterator=lines[Symbol.asyncIterator](),first=await iterator.next();
  if(first.done||JSON.parse(first.value)?.ready?.pid!==child.pid)throw Error("Native process isolation did not start.");
  identity={pid:child.pid,host:hostname(),identity:child.identity??await nativeRunnerIdentity(child.pid,ownerNonce),ownerNonce};await hooks.process(identity);await hooks.attachProcess(child.pid);signal.throwIfAborted();
  lease();heartbeat=setInterval(lease,1000);heartbeat.unref();
  child.send(JSON.stringify({...command,parentPid:child.parentPid,ownerNonce})+"\n");
  for await(const line of {[Symbol.asyncIterator]:()=>iterator}){
   const event=JSON.parse(line);
   if(event.session){await hooks.session(event.session);signal.throwIfAborted();child.send(JSON.stringify({sessionAcknowledged:true})+"\n");}
   else if(event.proposal){try{const value=await hooks.proposal(event.proposal);signal.throwIfAborted();child.send(JSON.stringify({key:event.key,value})+"\n");}catch(error){child.send(JSON.stringify({key:event.key,error:true})+"\n");throw error;}}
   else if(event.result){result=event.result;kill();}
   else if(event.error)failure=Error(event.error);
  }
  const {code,signal:exitSignal}=await exit;signal.throwIfAborted();
  if(failure)throw failure;if(!result||code!==0&&exitSignal!=="SIGKILL")throw Error("Native executor process failed ("+code+"): "+diagnostics);
  return result;
 }finally{clearInterval(heartbeat);signal.removeEventListener("abort",abort);lines.close();kill();await exit;}
}
