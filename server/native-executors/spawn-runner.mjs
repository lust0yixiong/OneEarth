import {execFile,spawn} from "node:child_process";
import {realpathSync} from "node:fs";
import {dirname} from "node:path";
import {stageNativeExecutable} from "./binary.mjs";
import {nativeRunPaths,nativeSandboxProfile,runner} from "./isolation.mjs";
import {promisify} from "node:util";

const exec=promisify(execFile);
const runnerEnv={PATH:"/usr/bin:/bin",LANG:"en_US.UTF-8",OPENSSL_CONF:"/dev/null"};

export function spawnNativeRunner({directory,port,ownerNonce,kind},stateRoot,controlRoot="/private/tmp") {
 if(!stateRoot||!(/^[a-f0-9-]{36}$/u).test(ownerNonce))throw Error("Invalid native runner binding.");
 const paths=nativeRunPaths(stateRoot,directory),stage=stageNativeExecutable(kind,controlRoot);
 try{
  const profile=nativeSandboxProfile(paths,stage.binary,port,kind);
  const binding={kind,binary:stage.binary,configured:stage.configured,directory,runDirectory:dirname(directory),port,parentPid:process.pid};
  const child=spawn("/usr/bin/sandbox-exec",["-p",profile,realpathSync(process.execPath),runner,JSON.stringify(binding),"--oneearth-native-owner="+ownerNonce],
   {detached:true,cwd:directory,env:runnerEnv,stdio:["pipe","pipe","pipe"]});
  child.once("close",()=>{
   try{stage.remove();}catch{console.error("Could not remove the private native executable staging directory.");}
  });
  return child;
 }catch(error){stage.remove();throw error;}
}

export async function nativeRunnerIdentity(pid,ownerNonce) {
 if(!Number.isSafeInteger(pid)||pid<2||!(/^[a-f0-9-]{36}$/u).test(ownerNonce))throw Error("Invalid native process identity.");
 const {stdout}=await exec("/bin/ps",["-ww","-p",String(pid),"-o","lstart=","-o","command="],{env:{PATH:"/usr/bin:/bin"}});
 const actual=stdout.trim();
 if(!actual.includes(runner)||!actual.endsWith("--oneearth-native-owner="+ownerNonce))throw Error("Native process owner could not be verified.");
 return actual;
}
export async function stopVerifiedNativeRunner({pid,ownerNonce,identity}) {
 if(!Number.isSafeInteger(pid)||pid<2)return "unconfirmed";
 try{process.kill(pid,0);}catch(error){return error.code==="ESRCH"?"not-running":"unconfirmed";}
 try{
  if(await nativeRunnerIdentity(pid,ownerNonce)!==identity)return "unconfirmed";
  process.kill(-pid,"SIGKILL");
  return "stopped";
 }catch{return "unconfirmed";}
}
