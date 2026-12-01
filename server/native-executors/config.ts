import {createHash} from "node:crypto";
import {openSync,readSync,closeSync,realpathSync,statSync,lstatSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {homedir} from "node:os";
import type {NativeKind} from "./protocol";

export const nativePins={
 codex:{binary:"/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex",version:"0.163.0",sha256:"8813367285524ac798dd96d1b071aea30d58708c7226fd236cd275cf1cfdee31",model:"gpt-5.4"},
 claude:{binary:"/opt/homebrew/bin/claude",version:"2.1.232",sha256:"7b39c1588df919d001dea3ffd5651adb682f2451b5a0e18d42d4233296b53cc7",model:"claude-sonnet-4-6"},
} as const;
export type NativeExecutorConfig={kind:NativeKind;binary:string;version:string;sha256:string;model:string;endpoint?:string;token?:string;stateRoot?:string;timeoutMs:number;allowOfficialHttps?:boolean};
export function nativeExecutorConfig(kind:NativeKind):NativeExecutorConfig{
 const prefix="ONEEARTH_NATIVE_"+kind.toUpperCase()+"_",pin=nativePins[kind];
 return {kind,binary:process.env[prefix+"BINARY"]??pin.binary,version:pin.version,sha256:pin.sha256,model:process.env[prefix+"MODEL"]??pin.model,
  endpoint:process.env[prefix+"ENDPOINT"],token:process.env[prefix+"TOKEN"],stateRoot:process.env.ONEEARTH_NATIVE_STATE_DIR,timeoutMs:60000,allowOfficialHttps:process.env.ONEEARTH_NATIVE_ENABLE_OFFICIAL_HTTPS==="true"};
}
const hashes=new Map<string,{size:number;mtime:number;digest:string}>();
export function nativeBinaryDigest(path:string){
 const real=realpathSync(path),stat=statSync(real),prior=hashes.get(real);
 if(prior&&prior.size===stat.size&&prior.mtime===stat.mtimeMs)return prior.digest;
 const fd=openSync(real,"r"),hash=createHash("sha256"),buffer=Buffer.allocUnsafe(1024*1024);
 try{let bytes;while((bytes=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,bytes));}finally{closeSync(fd);}
 const digest=hash.digest("hex");hashes.set(real,{size:stat.size,mtime:stat.mtimeMs,digest});return digest;
}
export function nativeAvailability(config:NativeExecutorConfig):{available:boolean;reason?:string}{
 try{
  if(process.platform!=="darwin")return {available:false,reason:"当前原生适配器需要已验收的 macOS 隔离进程环境。"};
  if(config.model!==nativePins[config.kind].model)return {available:false,reason:"该执行器与模型组合尚未通过原生协议验证，当前不可用。"};
  if(!config.stateRoot||!isAbsolute(config.stateRoot)||!config.endpoint||!config.token)return {available:false,reason:"本机原生执行器的隔离状态目录和受控上游尚未配置。"};
  const root=realpathSync(config.stateRoot),state=lstatSync(config.stateRoot);
  if(!state.isDirectory()||state.isSymbolicLink()||state.mode&0o077||process.getuid&&state.uid!==process.getuid()||root===homedir()||[".codex",".claude","Library/Keychains"].some(part=>root===join(homedir(),part)||root.startsWith(join(homedir(),part)+"/")))return {available:false,reason:"原生执行器需要独立、仅服务账号可读写的状态目录。"};
  const endpoint=new URL(config.endpoint);
  const loopback=endpoint.protocol==="http:"&&endpoint.hostname==="127.0.0.1"&&!!endpoint.port;
  const official=config.allowOfficialHttps&&endpoint.protocol==="https:"&&endpoint.port===""&&endpoint.hostname===(config.kind==="codex"?"api.openai.com":"api.anthropic.com");
  if((!loopback&&!official)||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||config.kind==="codex"&&!/^\/v1\/?$/.test(endpoint.pathname)||config.kind==="claude"&&!/^\/$/.test(endpoint.pathname))return {available:false,reason:"原生执行器上游须为明确配置的受控回环或已授权的官方 HTTPS 接口。"};
  if(nativeBinaryDigest(config.binary)!==config.sha256)return {available:false,reason:"本机执行器版本与已固定的版本不一致。"};
  return {available:true};
 }catch{return {available:false,reason:"本机原生执行器不可用。"};}
}
