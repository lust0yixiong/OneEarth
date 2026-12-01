import {spawn,execFile} from "node:child_process";
import {hostname,homedir} from "node:os";
import {randomUUID} from "node:crypto";
import {writeFileSync,renameSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";
import type {NativeProcessIdentity} from "./checkpoint";
import type {NativeProposal} from "./protocol";

const runner=fileURLToPath(new URL("./runner.mjs",import.meta.url)),exec=promisify(execFile);
export type NativeTerminal={text:string;sessionId:string;turnId:string;rootTurnId:string;parentTurnId?:string;usage?:unknown};
export async function nativeProcessIdentity(pid:number,ownerNonce:string):Promise<NativeProcessIdentity>{
 const {stdout}=await exec("/bin/ps",["-ww","-p",String(pid),"-o","lstart=","-o","command="],{env:{PATH:"/usr/bin:/bin"}});
 if(!stdout.includes("--oneearth-native-owner="+ownerNonce))throw Error("Native process owner could not be verified.");
 return {pid,host:hostname(),identity:stdout.trim(),ownerNonce};
}
export async function stopNativeProcess(identity:NativeProcessIdentity):Promise<"stopped"|"not-running"|"unconfirmed">{
 if(identity.host!==hostname())return "unconfirmed";
 try{process.kill(identity.pid,0);}catch(error){return (error as NodeJS.ErrnoException).code==="ESRCH"?"not-running":"unconfirmed";}
 try{
  const actual=await nativeProcessIdentity(identity.pid,identity.ownerNonce);
  if(actual.identity!==identity.identity)return "unconfirmed";
  process.kill(-identity.pid,"SIGKILL");return "stopped";
 }catch{return "unconfirmed";}
}
export async function runNativeProcess(command:Record<string,unknown>&{directory:string;endpoint:string;timeoutMs:number},signal:AbortSignal,hooks:{
 process:(identity:NativeProcessIdentity)=>Promise<void>;
 session:(value:{sessionId:string;parentTurnId?:string;rootTurnId?:string})=>Promise<void>;
 proposal:(proposal:NativeProposal)=>Promise<unknown>;
 attachProcess:(pid:number)=>Promise<void>;
}):Promise<NativeTerminal>{
 const endpoint=new URL(command.endpoint),port=Number(endpoint.port||80),ownerNonce=randomUUID();
 // The native subprocess receives no inherited credentials or user config. The
 // network fence permits only the server-selected controlled upstream port.
 const blocked=[join(homedir(),".codex"),join(homedir(),".claude"),join(homedir(),"Library/Keychains")].map(path=>"(subpath "+JSON.stringify(path)+")").join(" ");
 const profile=`(version 1) (allow default) (deny network*) (allow network-outbound (remote ip "localhost:${port}")) (deny file-read* ${blocked}) (deny mach-lookup (global-name "com.apple.securityd"))`;
 const child=spawn("/usr/bin/sandbox-exec",["-p",profile,process.execPath,runner,"--oneearth-native-owner="+ownerNonce],{detached:true,cwd:command.directory,env:{PATH:"/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",LANG:"en_US.UTF-8"},stdio:["pipe","pipe","pipe"]});
 let identity:NativeProcessIdentity|undefined,failure:Error|undefined,result:NativeTerminal|undefined,diagnostics="",closed=false;
 const exit=new Promise<number|null>(resolve=>{child.once("error",error=>{failure=error;resolve(null);});child.once("close",code=>{closed=true;resolve(code);});});
 child.stderr.on("data",chunk=>{diagnostics=(diagnostics+chunk).slice(-1000);});child.stdin.on("error",()=>{});
 const kill=()=>{if(child.pid&&!closed){try{process.kill(-child.pid,"SIGKILL");}catch{}}};
 const abort=()=>kill();signal.addEventListener("abort",abort,{once:true});
 let heartbeat:ReturnType<typeof setInterval>|undefined;
 const lease=()=>{const path=join(command.directory,"lease.json"),tmp=path+".tmp";writeFileSync(tmp,JSON.stringify({ownerNonce,parentPid:process.pid,at:Date.now()}),{mode:0o600});renameSync(tmp,path);};
 const lines=createInterface({input:child.stdout});
 try{
  signal.throwIfAborted();if(!child.pid)throw Error("Native process did not start.");
  const iterator=lines[Symbol.asyncIterator](),first=await iterator.next();
  if(first.done||JSON.parse(first.value)?.ready?.pid!==child.pid)throw Error("Native process isolation did not start.");
  identity=await nativeProcessIdentity(child.pid,ownerNonce);await hooks.process(identity);await hooks.attachProcess(child.pid);signal.throwIfAborted();
  lease();heartbeat=setInterval(lease,1000);heartbeat.unref();
  child.stdin.write(JSON.stringify({...command,parentPid:process.pid,ownerNonce})+"\n");
  for await(const line of {[Symbol.asyncIterator]:()=>iterator}){
   const event=JSON.parse(line);
   if(event.session){await hooks.session(event.session);signal.throwIfAborted();child.stdin.write(JSON.stringify({sessionAcknowledged:true})+"\n");}
   else if(event.proposal){try{const value=await hooks.proposal(event.proposal);signal.throwIfAborted();child.stdin.write(JSON.stringify({key:event.key,value})+"\n");}catch(error){child.stdin.write(JSON.stringify({key:event.key,error:true})+"\n");throw error;}}
   else if(event.result){result=event.result;kill();}
   else if(event.error)failure=Error(event.error);
  }
  const code=await exit;signal.throwIfAborted();
  if(failure)throw failure;if(!result||code!==0&&child.signalCode!=="SIGKILL")throw Error("Native executor process failed ("+code+"): "+diagnostics);
  return result;
 }finally{clearInterval(heartbeat);signal.removeEventListener("abort",abort);lines.close();child.stdin.end();kill();await exit;}
}
