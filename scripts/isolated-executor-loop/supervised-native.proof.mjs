// Runs as the unprivileged role under macos-native-supervisor.mjs, with only a
// temporary HOME and a localhost fixture provider. Invoked by isolation.test.ts.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {closeSync,existsSync,mkdirSync,openSync} from "node:fs";
import {createServer} from "node:http";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {runNativeProcess} from "../../server/native-executors/process.ts";
import {openNativeRunner} from "../../server/native-executors/broker.ts";
import {nativePins} from "../../server/native-executors/binary.mjs";
import {writeCodex,writeClaude} from "./loopback-model.mjs";

assert.equal(process.env.ONEEARTH_NATIVE_BROKER_REQUIRED,"true");
const root=process.env.ONEEARTH_NATIVE_STATE_DIR;
assert.ok(root.startsWith("/private/tmp/oe-isolation-"));
const kind=process.argv[2],model=kind==="codex"?"gpt-5.3-codex":"claude-sonnet-4-5";
const runDirectory=join(root,randomUUID()),originTurnId=randomUUID(),receipt=randomUUID();
mkdirSync(runDirectory,{mode:0o700});
const original=phase=>({phase,query:"Local fixture",...(phase?{receipts:[receipt]}:{})});
const seen=[[],[]];
let phase=0;
const provider=createServer(async(req,res)=>{
 try{
  if(kind==="claude"&&req.method==="HEAD"&&req.url==="/api/hello"){res.writeHead(200).end();return;}
  assert.equal(req.method,"POST");
  assert.equal(new URL(req.url,"http://127.0.0.1").pathname,kind==="codex"?"/v1/responses":"/v1/messages");
  assert.equal(kind==="codex"?req.headers.authorization:req.headers["x-api-key"],kind==="codex"?"Bearer fixture":"fixture");
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks));assert.equal(body.model,model);
  seen[phase].push(JSON.stringify(body).includes(receipt));
  const read=kind==="claude"&&phase===1&&seen[phase].length===1;
  const choice=read?{tool:{name:"mcp__oneearth__read_runtime_receipts"},args:{}}:{text:"fixture "+phase};
  (kind==="codex"?writeCodex:writeClaude)(res,model,choice,"toolu_receipt_fixture");
 }catch(error){res.writeHead(422).end(String(error));}
});
await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
const port=provider.address().port,endpoint="http://127.0.0.1:"+port+(kind==="codex"?"/v1":"");
const command=(n,prior)=>({
 kind,directory:join(runDirectory,"phase-"+n),runDirectory,binary:nativePins[kind].binary,endpoint,token:"fixture",timeoutMs:20000,
 model,instructions:"Use only the fixture tool.",originalReceipts:[],input:original(n),tools:[{name:"read_runtime_receipts",
 description:"Read the current original receipts",inputSchema:{type:"object",properties:{},additionalProperties:false}}],
 originTurnId,activeTurnId:originTurnId,callId:randomUUID(),requireReceipts:!!prior,prior,
});
const privateFile=join(root,"owner-fd-"+kind),privateFd=openSync(privateFile,"wx",0o600);
const hooks={async process({pid}){
 const files=execFileSync("/usr/sbin/lsof",["-nP","-a","-p",String(pid),"-Fn"],{encoding:"utf8",timeout:5000}).split("\n");
 assert.ok(files.includes("p"+pid));assert.ok(!files.includes("n"+privateFile),"Native driver inherited a parent file descriptor.");
},async attachProcess(){},async session(){},async proposal(){throw Error("Unexpected runtime action.");}};
try{
 let prior;
 for(;phase<2;phase++){
  const inputs=command(phase,prior);mkdirSync(inputs.directory,{mode:0o700});
  // The heartbeat must continue working when phase storage is unusable for a lease.
  mkdirSync(join(inputs.directory,"lease.json.tmp"));
  const result=await runNativeProcess(inputs,AbortSignal.timeout(30000),hooks);
  assert.equal(result.text,"fixture "+phase);
  if(prior){assert.equal(result.parentTurnId,prior.turnId);assert.equal(result.sessionId,prior.sessionId);assert.equal(result.rootTurnId,prior.rootTurnId);}
  if(kind==="claude"&&phase===1)assert.ok(existsSync(join(inputs.directory,"receipts-read.json")));
  assert.equal(existsSync(join(inputs.directory,"lease.json")),false);
  prior=result;
 }
 assert.deepEqual(seen,kind==="codex"?[[false],[true]]:[[false],[false,true]]);

 const inputs=command(2,prior);
 mkdirSync(inputs.directory,{mode:0o700});
 await assert.rejects(runNativeProcess({...inputs,binary:process.execPath},AbortSignal.timeout(12000),hooks),/supervisor binding/);
 assert.equal(existsSync(join(inputs.directory,"native.ndjson")),false);
 if(kind==="claude"){
  // Leave the role connection open after its first command. With no heartbeats
  // the driver must exit even while waiting for a session checkpoint.
  const ownerNonce=randomUUID();
  const child=await openNativeRunner({kind,directory:inputs.directory,port,ownerNonce},AbortSignal.timeout(10000));
  const lines=createInterface({input:child.stdout});
  try{
   const iterator=lines[Symbol.asyncIterator]();
   assert.equal(JSON.parse((await iterator.next()).value).ready.pid,child.pid);
   child.send(JSON.stringify({...inputs,ownerNonce,parentPid:child.parentPid})+"\n");
   assert.ok(JSON.parse((await iterator.next()).value).session);
   const timeout=AbortSignal.timeout(10000);
   const expired=new Promise((_,reject)=>timeout.addEventListener("abort",()=>reject(Error("Native owner heartbeat did not expire.")),{once:true}));
   const exit=await Promise.race([child.exit,expired]);
   assert.equal(exit.signal,"SIGKILL");
  }finally{lines.close();child.stop();await child.exit;}
 }
 assert.equal(seen.flat().length,kind==="codex"?2:3);
 console.log(JSON.stringify({kind,phases:2,requests:seen.flat().length,receipt:true,substitutionRejected:true,lease:kind==="claude"?"expired":"live"}));
}finally{
 closeSync(privateFd);provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
}
