import test from "node:test";
import assert from "node:assert/strict";
import {nativeAvailability,nativeExecutorConfig,nativePins} from "./config";

test("native executor config contains the installed CLI and its isolation only",()=>{
 for(const kind of ["codex","claude"] as const){
  const config=nativeExecutorConfig(kind);
  assert.equal(config.version,nativePins[kind].version);
  assert.ok(!("endpoint" in config||"token" in config||"model" in config));
  if(process.platform==="darwin")assert.match(nativeAvailability({...config,stateRoot:undefined}).reason!,/隔离状态目录/);
 }
});
