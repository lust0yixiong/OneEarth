import {readFileSync,writeFileSync,renameSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as delay} from "node:timers/promises";

// This subprocess has no business authority. The only acknowledgement it can
// produce for an action is proposal-recorded/admitted:false after PG persistence.
const [directory]=process.argv.slice(2),manifest=JSON.parse(readFileSync(join(directory,"manifest.json"),"utf8"));
let next=0,readback=false;
const active=new Map();
const save=(name,value)=>{const path=join(directory,name),tmp=path+".tmp";writeFileSync(tmp,JSON.stringify(value),{mode:0o600});renameSync(tmp,path);};
const reply=(id,value)=>process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,...value})+"\n");
async function call(request){
 const {name,arguments:args={}}=request.params??{};
 if(!manifest.tools.some(t=>t.name===name))throw Error("Tool is not granted.");
 if(name==="read_runtime_receipts"){
  if(Object.keys(args).length)throw Error("Unexpected receipt arguments.");
  readback=true;save("receipts-read.json",{at:Date.now(),nativeCallId:request.params._meta?.["claudecode/toolUseId"]});return manifest.input;
 }
 if(name==="read_original_receipts"){
  if(Object.keys(args).some(k=>!["phase","operationIds"].includes(k))||!Number.isSafeInteger(args.phase))throw Error("Invalid receipt reference.");
  const phase=manifest.originalReceipts.find(p=>p.phase===args.phase);
  if(!phase)throw Error("Original receipt phase is not granted.");
  if(args.operationIds!==undefined&&(!Array.isArray(args.operationIds)||args.operationIds.some(id=>!phase.receipts.some(r=>r.operationId===id))))throw Error("Original operation is not granted.");
  return {phase:phase.phase,receipts:phase.receipts.filter(r=>!args.operationIds||args.operationIds.includes(r.operationId))};
 }
 if(manifest.requireReadback&&!readback)throw Error("Read current original receipts before a new decision.");
 const key=String(++next).padStart(6,"0"),controller=new AbortController();active.set(request.id,controller);
 save("request-"+key+".json",{key,request});
 try{
  const deadline=Date.now()+manifest.timeoutMs;
  while(!existsSync(join(directory,"response-"+key+".json"))){
   controller.signal.throwIfAborted();if(Date.now()>deadline)throw Error("Native proposal acknowledgement timed out.");await delay(15,undefined,{signal:controller.signal});
  }
  const ack=JSON.parse(readFileSync(join(directory,"response-"+key+".json"),"utf8"));
  if(ack.error)throw Error("Runtime rejected native proposal.");return ack.value;
 }finally{active.delete(request.id);}
}
async function handle(request){
 const {id,method,params}=request;
 if(method==="notifications/cancelled"){active.get(params?.requestId)?.abort();return;}
 if(id===undefined)return;
 let result;
 if(method==="initialize")result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"oneearth-runtime-proposals",version:"1"}};
 else if(method==="ping")result={};
 else if(method==="tools/list")result={tools:manifest.tools};
 else if(method==="tools/call"){const value=await call(request);result={content:[{type:"text",text:JSON.stringify(value)}],structuredContent:value};}
 else return reply(id,{error:{code:-32601,message:"Unknown OneEarth tool method."}});
 reply(id,{result});
}
const lines=createInterface({input:process.stdin});
lines.on("line",line=>{let request;try{request=JSON.parse(line);}catch{return;}
 void handle(request).catch(()=>reply(request.id,{error:{code:-32000,message:"OneEarth native tool request was not accepted."}}));});
lines.on("close",()=>{for(const c of active.values())c.abort();});
