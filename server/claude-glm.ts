import { spawn } from "node:child_process";
import { createHash,randomBytes } from "node:crypto";
import { createServer,type IncomingMessage } from "node:http";
import { mkdtemp,rm } from "node:fs/promises";
import { closeSync,openSync,readSync,statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertModelContextSafe,modelSafeText } from "./model-context-safety";
import { ModelHttpResponseRejected,ModelRequestNotSent } from "./model-request-delivery";
import { executorDiagnostic } from "./executor-failure";
import type {ModelHttpDelivery,ModelRequestReservation,ModelUsage,ReserveModelRequest} from "./runtime-model-budget";

const binary="/opt/oneearth/bin/claude-2.1.232";
const digest="61d23f8749136907d586d5b11831ea8a5234d4c1dea40a5e55c33b52e204c6d1";
const model="glm-5.4";
const upstream="https://open.bigmodel.cn/api/anthropic/v1/messages";
let verified="";
export function verifyClaudeBinary():boolean{
 if(process.env.ONEEARTH_CLAUDE_BINARY!==binary)return false;
 try{
  const info=statSync(binary,{bigint:true});
  if(!info.isFile()||info.uid!==0n||(info.mode&0o022n)!==0n||!(info.mode&0o001n))return false;
  const id=[info.dev,info.ino,info.size,info.ctimeNs,info.mtimeNs].join(":");
  if(verified===id)return true;
  const hash=createHash("sha256"),buf=Buffer.alloc(1024*1024),fd=openSync(binary,"r");
  try{ for(let n;(n=readSync(fd,buf,0,buf.length,null))>0;)hash.update(buf.subarray(0,n)); }
  finally{closeSync(fd);}
  if(hash.digest("hex")!==digest)return false;
  verified=id;return true;
 }catch{return false;}
}

const system="你是 OneEarth 研究工作台的执行器。仅根据本轮提供的上下文和授权回执回答。遵守本轮的结构化输出协议，输出 JSON 时只写一个合法 JSON 对象，不要代码围栏。不能自行操作文件、调用工具或访问网络。";
const instruction="以下为本轮 OneEarth 受控输入。\n";
type Options={schema?:Record<string,unknown>;reserveRequest?:ReserveModelRequest;onTransportEntered?:()=>void};
type Result={text:string;usage?:ModelUsage};
async function readInput(req:IncomingMessage){
 const chunks:Buffer[]=[];let size=0;
 for await(const b of req){size+=b.length;if(size>1024*1024)throw Error("请求超过预算");chunks.push(b);}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Project the single approved Claude Code turn. Do not send CLI machine IDs,
// workspace descriptions, local calendar hints, tools, or prior CLI sessions.
export function projectClaudeRequest(value:unknown,expected:string){
 const v=value as {model?:string;stream?:unknown;output_config?:{effort?:string};tools?:unknown[];
  messages?:{role:string;content?:{text:string;type:string}[]}[]};
 const one=v?.messages?.[0],parts=one?.content,last=parts?.at(-1);
 if(v?.model!==model||v.stream!==true||v.output_config?.effort!=="xhigh"||
    !Array.isArray(v.tools)||v.tools.length!==0||!Array.isArray(v.messages)||v.messages.length!==1||one?.role!=="user"||
    !Array.isArray(parts)||last?.type!=="text"||last.text!==expected)
    throw new ModelRequestNotSent("input","claude-wire");
 return Buffer.from(JSON.stringify({model:v.model,stream:true,system,
    messages:[{role:"user",content:[{type:"text",text:last.text}]}],max_tokens:32000,
    thinking:{type:"adaptive"},output_config:{effort:v.output_config.effort}}));
}
function stripEnvelope(input:string){
 const s=input.trim();
 return /^\x60{3}(?:json)?\s*\n([\s\S]+?)\n\x60{3}$/i.exec(s)?.[1]?.trim()??s;
}

/** The command and its local relay share one attempt. An exit can arrive
 * while the relay is still awaiting a reservation or dispatch permission. */
export function claudeDispatchAttempt(signal:AbortSignal,options:Options){
 let dispatched=false,used=false,receipt:ModelRequestReservation|undefined;
 // CLI exit and the relay can race the same reservation. Commit at most one witness.
 let closed=false,settlement:Promise<void>|undefined;
 const seal=()=>{closed=true;};
 const record=(delivery:ModelHttpDelivery,usage?:ModelUsage)=>{
  const reserved=receipt;
  if(!reserved)return;
  return settlement??=(async()=>{
   if(reserved.recordHttpDelivery)await reserved.recordHttpDelivery(delivery,usage);
   else if(usage)await reserved.recordUsage(usage);
  })();
 };
 const interrupted=async()=>{
  try{await record({state:dispatched?"unconfirmed":"not-sent"});}
  catch{console.error("OneEarth could not persist the Claude delivery receipt");}
 };
 async function dispatch<T>(wire:Buffer,connected:()=>boolean,send:()=>Promise<T>){
  const checkOpen=()=>{
   signal.throwIfAborted();
   if(closed||!connected())throw new ModelRequestNotSent("preparation","claude-closed");
  };
  if(used)throw Error("Claude request already attempted.");
  used=true;
  try{
   checkOpen();
   try{receipt=await options.reserveRequest?.(wire,"claude-messages");}
   catch{throw new ModelRequestNotSent("budget","claude-reservation");}
   checkOpen();
   if(receipt?.authorizeDispatch){
    try{await receipt.authorizeDispatch();}
    catch{throw new ModelRequestNotSent("preparation","claude-dispatch-authorization");}
    checkOpen();
   }
   options.onTransportEntered?.();dispatched=true;
   return send();
  }catch(error){
   if(!dispatched)await interrupted();
   throw error;
  }
 }
 return {dispatch,seal,record,interrupted,get closed(){return closed;},get dispatched(){return dispatched;}};
}

export async function runClaudeGlm(prompt:string,outer:AbortSignal,options:Options={}):Promise<Result>{
 const key=process.env.ZHIPU_API_KEY?.trim();
 if(process.env.ONEEARTH_CLAUDE_GLM_DEFAULT!=="true"||!key||!verifyClaudeBinary())
  throw new ModelRequestNotSent("configuration","claude-config");
 const input=instruction+modelSafeText(prompt)+(options.schema?"\n按以下 JSON Schema 输出原始 JSON，不要额外文字。\n"+modelSafeText(JSON.stringify(options.schema)):"");
 assertModelContextSafe(input);
 outer.throwIfAborted();
 const started=Date.now(),lifetime=new AbortController();
 const signal=AbortSignal.any([outer,lifetime.signal,AbortSignal.timeout(360000)]);
 const dir=await mkdtemp(join(tmpdir(),"oneearth-glm-")),token=randomBytes(32).toString("hex");
 let used=false,providerStatus=0,relayError:unknown;
 const attempt=claudeDispatchAttempt(signal,options);
 const {seal,record,interrupted}=attempt;
 const relay=createServer(async(req,res)=>{
  if(attempt.closed||signal.aborted||req.method!=="POST"||req.url?.split("?")[0]!=="/v1/messages"||used||
   (req.headers["x-api-key"]!==token&&req.headers.authorization!=="Bearer "+token)){
   res.writeHead(403).end();return;
  }
  used=true;
  try{
   const wire=projectClaudeRequest(await readInput(req),input);
   if(wire.length>512*1024)throw new ModelRequestNotSent("budget","claude-size");
   const connected=()=>!req.aborted&&!req.socket.destroyed&&!res.destroyed&&!res.writableEnded;
   const reply=await attempt.dispatch(wire,connected,()=>fetch(upstream,{method:"POST",redirect:"error",signal,
    headers:{"Content-Type":"application/json","anthropic-version":"2023-06-01",Authorization:"Bearer "+key},body:wire}));
   providerStatus=reply.status;
   if(reply.status!==200||!reply.body){
    await reply.body?.cancel();
    if(reply.status>=400&&reply.status<=599){
     await record({state:"http-response",status:reply.status,outcome:"rejected"});
     throw new ModelHttpResponseRejected(reply.status,executorDiagnostic({exitCode:null,signal:null,elapsedMs:Date.now()-started,stdout:"",stderr:""}));
    }
    throw Error("模型响应格式无效");
   }
   res.writeHead(200,{"content-type":"text/event-stream","cache-control":"no-store"});
   let bytes=0;
   const reader=reply.body.getReader();
   for(;;) {
    const {value,done}=await reader.read();if(done)break;
    bytes+=value.byteLength;
    if(bytes>12*1024*1024||res.destroyed)throw Error("模型输出中断");
    res.write(value);
   }
   res.end();
  }catch(error){
   relayError=error;
   if(res.destroyed||res.writableEnded)return;
   if(!res.headersSent)res.writeHead(400);
   res.end();
  }
 });
 try{
  await new Promise<void>((resolve,reject)=>{relay.once("error",reject);relay.listen(0,"127.0.0.1",resolve);});
  const addr=relay.address();if(!addr||typeof addr==="string")throw new ModelRequestNotSent("preparation","claude-loopback");
  signal.throwIfAborted();
  const cli=spawn(binary,["--bare","-p","--no-session-persistence","--strict-mcp-config","--disable-slash-commands","--tools","",
   "--model",model,"--effort","xhigh","--system-prompt",system,"--output-format","json"],{cwd:dir,signal,killSignal:"SIGKILL",
    stdio:"pipe",env:{PATH:"/usr/bin:/bin",HOME:dir,TMPDIR:dir,CLAUDE_CONFIG_DIR:dir,
     CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",DISABLE_AUTOUPDATER:"1",CLAUDE_CODE_EFFORT_LEVEL:"xhigh",
     ANTHROPIC_BASE_URL:"http://127.0.0.1:"+addr.port,ANTHROPIC_API_KEY:token}});
  cli.once("exit",seal);cli.once("error",seal);cli.once("close",seal);
  const chunks:Buffer[]=[];let bytes=0;
  cli.stdout.on("data",(b:Buffer)=>{bytes+=b.length;if(bytes>2*1024*1024)cli.kill("SIGKILL");else chunks.push(b);});
  cli.stderr.resume();cli.stdin.on("error",()=>{});
  const code=await new Promise<number|null>((resolve,reject)=>{
    cli.on("error",reject);cli.once("close",resolve);cli.stdin.end(input);
  });
  if(relayError)throw relayError;
  if(!attempt.dispatched)throw new ModelRequestNotSent("preparation","claude-launch");
  const result=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(code!==0||providerStatus!==200||result.is_error||result.num_turns!==1||result.stop_reason!=="end_turn"||
     typeof result.result!=="string"||!result.result.trim())throw Error("Claude Code 未返回完整答复");
  const text=stripEnvelope(result.result);
  const inputTokens=result.usage?.input_tokens,outputTokens=result.usage?.output_tokens;
  const usage:ModelUsage|undefined=Number.isSafeInteger(inputTokens)&&inputTokens>=0&&Number.isSafeInteger(outputTokens)&&outputTokens>=0
    ?{inputTokens,outputTokens}:undefined;
  await record({state:"http-response",status:200,outcome:"completed"},usage);
  console.info(JSON.stringify({event:"claude-glm-complete",model,effort:"xhigh",executor:"claude",turns:1,elapsed:Date.now()-started}));
  return {text,usage};
 }catch(error){
  seal();
  await interrupted();
  if(error instanceof ModelRequestNotSent||error instanceof ModelHttpResponseRejected)throw error;
  if(!attempt.dispatched)throw new ModelRequestNotSent("preparation","claude-dispatch");
  if(outer.aborted)outer.throwIfAborted();
  throw Error("Claude Code 未返回可核验的完整答复。");
 }finally{
  seal();lifetime.abort();relay.close();relay.closeAllConnections();
  await rm(dir,{recursive:true,force:true}).catch(()=>{});
 }
}
