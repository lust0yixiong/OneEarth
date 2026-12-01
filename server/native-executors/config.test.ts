import test from "node:test";
import assert from "node:assert/strict";
import {nativeAvailability,nativePins,type NativeExecutorConfig} from "./config";

test("unverified model combinations are unavailable before native dispatch or capability admission",()=>{
 for(const kind of ["codex","claude"] as const){
  const config:NativeExecutorConfig={kind,...nativePins[kind],model:"unverified-arbitrary-model",timeoutMs:1000};
  const result=nativeAvailability(config);assert.equal(result.available,false);assert.match(result.reason!,/尚未通过原生协议验证/);
 }
});
