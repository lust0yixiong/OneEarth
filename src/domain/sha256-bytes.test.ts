import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {sha256Bytes} from "./sha256-bytes";

const reference=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
async function withCrypto(value:unknown,run:()=>Promise<void>){
 const saved=Object.getOwnPropertyDescriptor(globalThis,"crypto");
 Object.defineProperty(globalThis,"crypto",{value,configurable:true});
 try{await run();}
 finally{if(saved)Object.defineProperty(globalThis,"crypto",saved);else Reflect.deleteProperty(globalThis,"crypto");}
}

test("native and local SHA-256 agree on known vectors, binary data, offsets and call-time snapshots",async()=>{
 const vectors:[Uint8Array,string][]=[
  [new Uint8Array(),"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  [Uint8Array.of(97,98,99),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
 ];
 const native=globalThis.crypto;assert.equal(typeof native.subtle.digest,"function");
 for(const env of [native,undefined,{}, {subtle:{}}])await withCrypto(env,async()=>{
  for(const [bytes,expected] of vectors)assert.equal(await sha256Bytes(bytes),expected);
  for(const size of [1,55,56,63,64,65,64800,98304]){
   const original=randomBytes(size+19);
   const view=original.subarray(7,7+size);
   const expected=reference(view);
   const promise=sha256Bytes(view);
   original.fill(0);
   assert.equal(await promise,expected);
  }
  const binary=Uint8Array.of(31,139,8,0,255,0,128,0,254);
  assert.equal(await sha256Bytes(binary),reference(binary));
 });
});

test("a failing or malformed native SHA-256 is not replaced and invalid byte inputs are rejected",async()=>{
 const error=Error("native digest unavailable after invocation");
 const bytes=Uint8Array.of(1,2,3);
 await withCrypto({subtle:{digest:async()=>{throw error;}}},async()=>{
  await assert.rejects(sha256Bytes(bytes),e=>e===error);
 });
 await withCrypto({subtle:{digest:async()=>new ArrayBuffer(31)}},async()=>{
  await assert.rejects(sha256Bytes(bytes),/SHA-256/);
 });
 await withCrypto({subtle:{digest:async()=>32}},async()=>{
  await assert.rejects(sha256Bytes(bytes),/SHA-256/);
 });
 await withCrypto({subtle:{digest:1}},async()=>{
  await assert.rejects(sha256Bytes(bytes),TypeError);
 });
 await assert.rejects(sha256Bytes(new Uint16Array(2) as unknown as Uint8Array),TypeError);
 const detached=new Uint8Array(8);
 structuredClone(detached.buffer,{transfer:[detached.buffer]});
 await assert.rejects(sha256Bytes(detached),TypeError);
});
