import {createConnection} from "node:net";
import {createInterface} from "node:readline";
import {PassThrough} from "node:stream";
import {spawnNativeRunner,stopVerifiedNativeRunner} from "./spawn-runner.mjs";
import type {NativeProcessIdentity} from "./checkpoint";

type RunnerRequest={kind:"codex"|"claude";directory:string;port:number;ownerNonce:string};
type Exit={code:number|null;signal:NodeJS.Signals|null};
type Runner={
 pid:number|undefined;parentPid:number;identity?:string;stdout:NodeJS.ReadableStream;stderr:NodeJS.ReadableStream;
 send:(data:string)=>void;stop:()=>void;exit:Promise<Exit>;
};

export async function openNativeRunner(request:RunnerRequest,signal:AbortSignal):Promise<Runner>{
 signal.throwIfAborted();
 const path=process.env.ONEEARTH_NATIVE_BROKER_SOCKET,key=process.env.ONEEARTH_NATIVE_BROKER_KEY;
 if(!path&&!key&&process.env.ONEEARTH_NATIVE_BROKER_REQUIRED!=="true"){
  const child=spawnNativeRunner(request,process.env.ONEEARTH_NATIVE_STATE_DIR);
  child.stdin.on("error",()=>{});
  const exit=new Promise<Exit>(resolve=>{
   child.once("error",()=>resolve({code:null,signal:null}));
   child.once("close",(code,signal)=>resolve({code,signal}));
  });
  return {pid:child.pid,parentPid:process.pid,stdout:child.stdout,stderr:child.stderr,exit,
   send:data=>{child.stdin.write(data);},stop:()=>{
    if(child.pid&&child.exitCode===null&&child.signalCode===null){try{process.kill(-child.pid,"SIGKILL");}catch{}}
   }};
 }
 if(!path||!key)throw Error("Native supervisor is unavailable.");
 const socket=createConnection({path});
 const stdout=new PassThrough(),stderr=new PassThrough();
 const lineReader=createInterface({input:socket});
 let completed:Exit|undefined;
 let settle!: (value:Exit)=>void;
 const exit=new Promise<Exit>(resolve=>{settle=resolve;});
 socket.on("error",()=>socket.destroy());
 socket.once("close",()=>{
  lineReader.close();stdout.end();stderr.end();
  settle(completed??{code:null,signal:null});
 });
 const connected=new Promise<{pid:number;parentPid:number;identity:string}>((resolve,reject)=>{
  socket.once("close",()=>reject(Error("Native supervisor closed before spawning.")));
  let first=true;
  lineReader.on("line",value=>{
   try{
    const frame=JSON.parse(value);
    if(first){first=false;
     if(!Number.isInteger(frame.pid)||!Number.isInteger(frame.parentPid)||typeof frame.identity!=="string"||!frame.identity.endsWith("--oneearth-native-owner="+request.ownerNonce))throw Error();
     resolve({pid:frame.pid,parentPid:frame.parentPid,identity:frame.identity});return;
    }
    if(typeof frame.stdout==="string")stdout.write(Buffer.from(frame.stdout,"base64"));
    else if(typeof frame.stderr==="string")stderr.write(Buffer.from(frame.stderr,"base64"));
    else if(Object.hasOwn(frame,"code"))completed={code:frame.code,signal:frame.signal};
    else throw Error();
   }catch{socket.destroy();}
  });
 });
 const abort=()=>socket.destroy();
 if(signal.aborted)abort();
 signal.addEventListener("abort",abort,{once:true});
 socket.setTimeout(5000,abort);
 socket.write(JSON.stringify({...request,token:key})+"\n");
 try{
  const process=await connected;
  socket.setTimeout(0);
  return {...process,stdout,stderr,exit,send:data=>{socket.write(data);},stop:()=>{
   if(!socket.destroyed){socket.write('{"stop":true}\n');socket.setTimeout(5000,abort);}
  }};
 }finally{signal.removeEventListener("abort",abort);}
}


export async function stopNativeRunner(identity:NativeProcessIdentity):Promise<"stopped"|"not-running"|"unconfirmed">{
 const path=process.env.ONEEARTH_NATIVE_BROKER_SOCKET,key=process.env.ONEEARTH_NATIVE_BROKER_KEY;
 if(!path&&!key&&process.env.ONEEARTH_NATIVE_BROKER_REQUIRED!=="true")return stopVerifiedNativeRunner(identity);
 if(!path||!key)return "unconfirmed";
 return new Promise(resolve=>{
  const socket=createConnection({path}),reader=createInterface({input:socket});
  socket.on("error",()=>socket.destroy());
  socket.setTimeout(4000,()=>socket.destroy());
  socket.once("close",()=>resolve("unconfirmed"));
  reader.once("line",line=>{
   try {
    const state=JSON.parse(line).stopped;
    if(state==="stopped"||state==="not-running")resolve(state);
   }catch{}
   socket.destroy();
  });
  socket.write(JSON.stringify({token:key,stopIdentity:identity})+"\n");
 });
}
