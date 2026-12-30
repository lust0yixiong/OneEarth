import {randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {createServer} from "node:net";
import {closeSync,lstatSync,mkdtempSync,realpathSync,rmSync} from "node:fs";
import {isAbsolute,join,relative,sep} from "node:path";
import {nativeRunnerIdentity,spawnNativeRunner,stopVerifiedNativeRunner} from "../server/native-executors/spawn-runner.mjs";

const [rootArg,sandbox,...app]=process.argv.slice(2);
if(!rootArg||!sandbox||!app.length)throw Error("Native supervisor requires a role and its sandbox.");
const root=realpathSync(rootArg),stat=lstatSync(rootArg);
if(!isAbsolute(rootArg)||!stat.isDirectory()||stat.mode&0o077||stat.uid!==process.getuid())throw Error("Native state directory must be private.");
const socketDir=mkdtempSync("/private/tmp/oneearth-native-");
const path=join(socketDir,"runner.sock"),key=randomBytes(32).toString("base64url");

const clients=new Set();
const server=createServer(socket=>{
 clients.add(socket);
 let child,handshake=Buffer.alloc(0);
 const emit=value=>{if(!socket.destroyed)socket.write(JSON.stringify(value)+"\n");};
 const kill=()=>{if(child?.pid&&child.exitCode===null&&child.signalCode===null){try{process.kill(-child.pid,"SIGKILL");}catch{}}};
 socket.setTimeout(4000,()=>socket.destroy());
 socket.on("error",()=>{});
 socket.once("close",()=>{clients.delete(socket);kill();child?.stdin.end();});
 socket.on("data",function start(chunk){
  handshake=Buffer.concat([handshake,chunk]);
  if(handshake.length>4096){socket.destroy();return;}
  const end=handshake.indexOf(10);
  if(end<0)return;
  socket.removeListener("data",start);
  try{
   const {token,kind,directory,port,ownerNonce,stopIdentity}=JSON.parse(handshake.subarray(0,end).toString("utf8"));
   if(token!==key||end+1<handshake.length)throw Error();
   if(stopIdentity){
    stopVerifiedNativeRunner(stopIdentity).then(result=>{emit({stopped:result});socket.end();},()=>socket.destroy());
    return;
   }
   if(!Number.isInteger(port)||port<1024||port>65535||!(/^[a-f0-9-]{36}$/u).test(ownerNonce)||typeof directory!=="string")throw Error();
   const real=realpathSync(directory),segments=relative(root,real).split(sep);
   if(real!==directory||segments.length!==2||!(/^[a-f0-9-]{36}$/u).test(segments[0])||!/^phase-[0-9]+$/u.test(segments[1]))throw Error();
   child=spawnNativeRunner({kind,directory:real,port,ownerNonce},root,socketDir);
   child.stdin.on("error",()=>{});
   child.on("error",()=>socket.destroy());
   child.once("close",(code,signal)=>{emit({code,signal});socket.end();});
   const forward=(name,stream,data)=>{
    if(!socket.destroyed&&!socket.write(JSON.stringify({[name]:data.toString("base64")})+"\n")){
     stream.pause();socket.once("drain",()=>stream.resume());
    }
   };
   let ready=Buffer.alloc(0);
   child.stderr.pause();
   child.stdout.on("data",async function attest(chunk){
    ready=Buffer.concat([ready,chunk]);
    const newline=ready.indexOf(10);
    if(ready.length>4096){socket.destroy();return;}
    if(newline<0)return;
    child.stdout.pause();child.stdout.removeListener("data",attest);
    try {
     if(JSON.parse(ready.subarray(0,newline)).ready?.pid!==child.pid)throw Error();
     const identity=await nativeRunnerIdentity(child.pid,ownerNonce);
     emit({pid:child.pid,parentPid:process.pid,identity});
     socket.setTimeout(0);
     child.stdout.on("data",data=>forward("stdout",child.stdout,data));
     child.stderr.on("data",data=>forward("stderr",child.stderr,data));
     forward("stdout",child.stdout,ready);
     child.stdout.resume();child.stderr.resume();
    }catch{socket.destroy();}
   });
   const input=createInterface({input:socket});
   input.on("line",line=>{
    if(line==='{"stop":true}')kill();
    else if(Buffer.byteLength(line)>2*1024*1024)socket.destroy();
    else child.stdin.write(line+"\n");
   });
   socket.once("close",()=>input.close());
  }catch{socket.destroy();}
 });
});
server.listen(path,()=>{
 // Pass the one-shot grant descriptor only to the managed launcher.
 const managed=app[2]==="--managed";
 const role=spawn("/usr/bin/sandbox-exec",["-p",sandbox+"\n(deny file-write* (subpath "+JSON.stringify(socketDir)+"))",...app],{
  stdio:managed?["inherit","inherit","inherit",3]:"inherit",env:{...process.env,ONEEARTH_NATIVE_BROKER_REQUIRED:"true",ONEEARTH_NATIVE_BROKER_SOCKET:path,ONEEARTH_NATIVE_BROKER_KEY:key},
 });
 if(managed)closeSync(3);
 let closing=false;
 const close=(code)=>{
  if(closing)return;closing=true;
  for(const socket of clients)socket.destroy();
  server.close(()=>{rmSync(socketDir,{recursive:true,force:true});process.exit(code);});
 };
 role.on("error",()=>close(1));
 role.once("close",code=>close(code??1));
 for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>{
  role.kill(sig);
  const timer=setTimeout(()=>role.kill("SIGKILL"),12000);timer.unref();
 });
});
