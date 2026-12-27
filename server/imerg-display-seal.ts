import {createHash} from "node:crypto";
import type {DisplayBinding} from "./spatial-store";
import {current,imergInventory,sha,validHash,type ImergInventory} from "./imerg-display";

function requireSeal(value:unknown):asserts value {
  if(!value)throw Error("未通过独立封存复核。");
}
export function uniqueObjects(input:ImergInventory) {
  const prefix="v21-159/imerg/"+input.displayScope.revision+"/";
  const keys=new Map<string,number>();
  for(const {hash,size} of input.chunks.values()){
    const key=prefix+hash.slice(0,2)+"/"+hash;
    requireSeal(!keys.has(key)||keys.get(key)===size);
    keys.set(key,size);
  }
  return [...keys].sort(([a],[b])=>a<b?-1:a>b?1:0);
}
export function readbackDigest(keys:[string,number][]) {
  const digest=createHash("sha256");
  for(const [key,size] of keys)digest.update(JSON.stringify([key,size,key.slice(-64)])+"\n");
  return digest.digest("hex");
}
export type DisplayPins={inventory?:string;seal?:string};
export function pinned(binding:DisplayBinding,pins:DisplayPins) {
  return validHash(pins.inventory)&&validHash(pins.seal)&&binding.revision===pins.inventory&&
    binding.sealRevision===pins.seal&&binding.seal.length<=65536&&binding.inventory.length<=1048576&&
    sha(binding.inventory)===pins.inventory&&sha(binding.seal)===pins.seal;
}

/** Both independent pins come from the reviewed deployment, not the input files.
 * ACL, exclusive control and revocation evidence must be audited before pinning. */
export function verifiedScope(binding:DisplayBinding,pins:DisplayPins,store:{bucket:string;prefix:string}){
  requireSeal(pinned(binding,pins));
  const scope=imergInventory(binding.inventory,binding.revision);
  const seal=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(binding.seal));
  const keys=uniqueObjects(scope);
  const evidence=["lockDigest","aclDigest","emptyDigest","noMultipartDigest","putLedgerDigest","revocationDigest","denialDigest"];
  const stamps=["revokedAt","deniedAt","verifiedAt"].map(key=>{
    const stamp=seal[key];
    requireSeal(typeof stamp==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(stamp) &&
      new Date(stamp).toISOString().slice(0,19)===stamp.slice(0,19));
    return Date.parse(stamp);
  });
  requireSeal(seal.schema==="oneearth.imerg-seal/1" && seal.inventoryRevision===binding.revision &&
    seal.authorizationRef===scope.authorizationRef && seal.expiresAt===scope.displayScope.expiresAt &&
    binding.expiresAt===seal.expiresAt && current(seal.expiresAt) && stamps[0]<=stamps[1] && stamps[1]<=stamps[2] &&
    stamps[2]<=Date.now() && store.bucket && seal.bucket===store.bucket && seal.prefix===store.prefix &&
    store.prefix==="v21-159/imerg/"+binding.revision+"/" && seal.sealed===true && seal.writers===0 &&
    seal.routeCount===scope.chunks.size && seal.uniqueCount===keys.length && seal.actualPutCount===keys.length &&
    seal.byteCount===keys.reduce((n,[,size])=>n+size,0) && seal.retries===0 && seal.multipart===0 &&
    evidence.every(key=>validHash(seal[key])) && seal.readbackDigest===readbackDigest(keys));
  return scope;
}
