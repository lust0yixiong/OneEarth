import {realpathSync,lstatSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {homedir} from "node:os";
import type {NativeKind} from "./protocol";

import {nativeBinaryDigest,nativePins,configuredNativeBinary} from "./binary.mjs";
export {nativeBinaryDigest,nativePins} from "./binary.mjs";
export type NativeExecutorConfig={kind:NativeKind;binary:string;version:string;sha256:string;stateRoot?:string;timeoutMs:number};
export function nativeExecutorConfig(kind:NativeKind):NativeExecutorConfig{
 const pin=nativePins[kind];
 return {kind,binary:configuredNativeBinary(kind),version:pin.version,sha256:pin.sha256,stateRoot:process.env.ONEEARTH_NATIVE_STATE_DIR,timeoutMs:60000};
}
export function nativeAvailability(config:NativeExecutorConfig):{available:boolean;reason?:string}{
 try{
  if(process.platform!=="darwin")return {available:false,reason:"当前原生适配器需要已验收的 macOS 隔离进程环境。"};
  if(process.env.ONEEARTH_NATIVE_BROKER_REQUIRED==="true"&&(!process.env.ONEEARTH_NATIVE_BROKER_SOCKET||!process.env.ONEEARTH_NATIVE_BROKER_KEY))return {available:false,reason:"本机原生执行器启动监督器未就绪。"};
  if(!config.stateRoot||!isAbsolute(config.stateRoot))return {available:false,reason:"本机原生执行器尚未配置隔离状态目录。"};
  const root=realpathSync(config.stateRoot),state=lstatSync(config.stateRoot);
  if(!state.isDirectory()||state.isSymbolicLink()||state.mode&0o077||process.getuid&&state.uid!==process.getuid()||root===homedir()||[".codex",".claude","Library/Keychains"].some(part=>root===join(homedir(),part)||root.startsWith(join(homedir(),part)+"/")))return {available:false,reason:"原生执行器需要独立、仅服务账号可读写的状态目录。"};
  if(!isAbsolute(config.binary)||nativeBinaryDigest(config.binary)!==config.sha256)return {available:false,reason:"本机执行器版本与已固定的版本不一致。"};
  return {available:true};
 }catch{return {available:false,reason:"本机原生执行器不可用。"};}
}
