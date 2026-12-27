import {sha256} from "@noble/hashes/sha2.js";

/** Hash the supplied view, including its byte offset, before a caller can reuse it. */
export async function sha256Bytes(bytes:Uint8Array):Promise<string>{
 if(!(bytes instanceof Uint8Array))throw new TypeError("需要原始字节视图。");
 const snapshot=new Uint8Array(bytes);
 const subtle=globalThis.crypto?.subtle;
 let digest:Uint8Array;
 if(subtle?.digest===undefined)digest=sha256(snapshot);
 else{
  const result=await subtle.digest("SHA-256",snapshot);
  if(!(result instanceof ArrayBuffer))throw Error("原生 SHA-256 返回格式无效。");
  digest=new Uint8Array(result);
 }
 if(digest.byteLength!==32)throw Error("无法验证 SHA-256 摘要。");
 return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}
