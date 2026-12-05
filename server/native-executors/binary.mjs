import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {chmodSync,closeSync,constants,fstatSync,lstatSync,mkdtempSync,openSync,readSync,realpathSync,rmSync} from "node:fs";
import {isAbsolute,join} from "node:path";

export const nativePins={
 codex:{binary:"/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex",version:"0.163.0",sha256:"8813367285524ac798dd96d1b071aea30d58708c7226fd236cd275cf1cfdee31"},
 claude:{binary:"/opt/homebrew/bin/claude",version:"2.1.232",sha256:"7b39c1588df919d001dea3ffd5651adb682f2451b5a0e18d42d4233296b53cc7"},
};

export function configuredNativeBinary(kind){
 if(!Object.hasOwn(nativePins,kind))throw Error("Unsupported native executor.");
 const binary=process.env["ONEEARTH_NATIVE_"+kind.toUpperCase()+"_BINARY"]??nativePins[kind].binary;
 return binary;
}

const cached=new Map();
const identity=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join("/");
export function nativeBinaryDigest(path,useCache=true){
 const real=realpathSync(path);
 const fd=openSync(real,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const stat=fstatSync(fd,{bigint:true});
  if(!stat.isFile())throw Error("Native executable must be a regular file.");
  const key=identity(stat),prior=cached.get(real);
  if(useCache&&prior?.key===key)return prior.digest;
  const hash=createHash("sha256"),buffer=Buffer.allocUnsafe(1024*1024);
  let bytes;
  while((bytes=readSync(fd,buffer))>0)hash.update(buffer.subarray(0,bytes));
  if(identity(fstatSync(fd,{bigint:true}))!==key)throw Error("Native executable changed during verification.");
  const digest=hash.digest("hex");
  if(useCache)cached.set(real,{key,digest});
  return digest;
 }finally{closeSync(fd);}
}

// Execute the verified private copy. A subsequent replacement of the installed
// CLI cannot change what this process starts. The role and child cannot write
// the supervisor's copy. macOS cp -c uses an APFS copy-on-write clone.
export function stageNativeExecutable(kind,controlRoot){
 const configured=configuredNativeBinary(kind);
 if(!isAbsolute(configured))throw Error("Native executable needs an absolute path.");
 const source=realpathSync(configured);
 if(!lstatSync(source).isFile())throw Error("Native executable must be a regular file.");
 const stage=mkdtempSync(join(controlRoot,"oneearth-native-exec-")),binary=join(stage,kind);
 const remove=()=>rmSync(stage,{recursive:true,force:true});
 try{
  execFileSync("/bin/cp",["-cP",source,binary],{stdio:"ignore",timeout:10000});
  if(!lstatSync(binary).isFile()||nativeBinaryDigest(binary,false)!==nativePins[kind].sha256)
   throw Error("Installed native executable does not match the release pin.");
  chmodSync(binary,0o500);
  return {binary,configured,remove};
 }catch(error){remove();throw error;}
}
