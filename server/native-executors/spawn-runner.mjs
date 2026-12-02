import {execFile,spawn} from "node:child_process";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";

const exec=promisify(execFile);
const runner=fileURLToPath(new URL("./runner.mjs",import.meta.url));
const runnerEnv={PATH:"/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",LANG:"en_US.UTF-8"};

export function spawnNativeRunner({directory,port,ownerNonce,blockedPaths=[]}) {
 const blocked=[join(homedir(),".codex"),join(homedir(),".claude"),join(homedir(),"Library/Keychains"),...blockedPaths]
  .map(path=>"(subpath "+JSON.stringify(path)+")").join(" ");
 const profile=`(version 1) (allow default) (deny network*) (allow network-outbound (remote ip "localhost:${port}")) (deny file-read* file-write* ${blocked}) (deny mach-lookup (global-name "com.apple.securityd"))`;
 return spawn("/usr/bin/sandbox-exec",["-p",profile,process.execPath,runner,"--oneearth-native-owner="+ownerNonce],
  {detached:true,cwd:directory,env:runnerEnv,stdio:["pipe","pipe","pipe"]});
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
