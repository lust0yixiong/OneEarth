import {createServer} from "node:http";
import type {ClientRequest,IncomingMessage} from "node:http";
import {createResponsesAdapter} from "../../vendor/open-science-providers/responses/adapter";
import type {ResponsesNamespacedTool} from "../../vendor/open-science-providers/responses/types";
import {configuredProviderRequest,providerHeaders,sendProviderBody} from "../user-model-transport";
import {readBoundedResponseBytes} from "../../vendor/open-science-providers/transport/body";
import {confirmedChatWire,grantKey,maxNativeReplyBytes,nativeReply} from "./provider-reply";
import {randomUUID,createHash} from "node:crypto";
import {appendFileSync} from "node:fs";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import type {ModelRequestReservation} from "../runtime-model-budget";
import {runtimeModelEndpoint,type RuntimeModel} from "../runtime-model-catalog";
import {modelSafeValue,assertModelContextSafe} from "../model-context-safety";

export type NativeProviderObservation={ordinal:number;requestId:string;nativeInputBytes:number;inputBytes:number;inputSha256:string;status?:number;inputTokens?:number;outputTokens?:number;reportedUsage?:unknown[];outcome:"started"|"complete"|"unknown"};
/** Created only after the original owner's persisted budget proves refusal. */
export class NativeBudgetRejected extends Error {}
export type NativePublicContinuation={session:{sessionId:string};phase:number;prior:Array<{phase:number;[key:string]:unknown}>};
/** Deterministic wire projection, never a second model summary. Native local
 * transcripts keep originals; earlier verified contexts use durable summaries
 * and references on the model wire. The current context remains complete. */
export function compactNativeHistory(value:unknown,current?:NativePublicContinuation,knownHistory:Array<{phase:number;input:unknown}>=[]):unknown{
 if(!current)return value;
 if(typeof value==="string"){
  const marker="\nOutput:\n",offset=value.lastIndexOf(marker),prefix=offset<0?"":value.slice(0,offset+marker.length),raw=offset<0?value:value.slice(offset+marker.length);
  try{const parsed=JSON.parse(raw),context=parsed.oneearthContinuation??parsed.oneearthHumanContinuation??parsed;
   if(context?.session?.sessionId===current.session.sessionId&&Number.isSafeInteger(context.phase)&&context.phase<current.phase){
    const summary=current.prior.find(p=>p.phase===context.phase);
    const witness=knownHistory.find(p=>p.phase===context.phase);
    if(summary&&witness&&isDeepStrictEqual(witness.input,context))return prefix+JSON.stringify({oneearthVerifiedPhaseSummary:summary,originalSessionId:current.session.sessionId,...(typeof context.query==="string"?{originalQuestion:context.query}:{}),readOriginalReceipts:{phase:context.phase}});
   }
  }catch{}
  return value;
 }
 if(Array.isArray(value))return value.map(item=>compactNativeHistory(item,current,knownHistory));
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,compactNativeHistory(item,current,knownHistory)]));return value;
}
/** Server-owned bridge. Native processes can contact only its loopback port,
 * never discover credentials or choose an upstream destination themselves. */
export async function nativeProviderBridge(model:RuntimeModel,directory:string,signal:AbortSignal,reserve?:(body:Buffer)=>Promise<ModelRequestReservation|undefined>,grantedTools:string[]=[],privatePaths:string[]=[],continuation?:NativePublicContinuation,knownHistory:Array<{phase:number;input:unknown}>=[]){
 const endpoint=runtimeModelEndpoint(model),token=randomUUID(),observations:NativeProviderObservation[]=[],outgoing=new Set<ClientRequest>();let blockedBudgetRequests=0,reserving=false,closed=false;
 const responsesToChat=model.protocol==="chat-completions"?createResponsesAdapter({maxResponseBytes:maxNativeReplyBytes}):undefined;
 const messages=model.protocol==="messages";
 const journal=(value:unknown)=>appendFileSync(join(directory,"provider.ndjson"),JSON.stringify({at:Date.now(),...value as object})+"\n",{mode:0o600});
 const server=createServer(async(req,res)=>{
  let row:NativeProviderObservation|undefined,stage="input",ownsReservation=false;
  let reservation:ModelRequestReservation|undefined;
  const requireLive=()=>{
   signal.throwIfAborted();
   if(closed||res.destroyed||res.writableEnded||req.aborted)throw Error("Model request closed.");
  };
  try{
   // Claude's custom-endpoint liveness probe is local-only, never forwarded and
   // never counted as a model request.
   if(messages&&req.method==="HEAD"&&req.url==="/api/hello"){res.writeHead(200).end();return;}
   const auth=req.headers.authorization===`Bearer ${token}`||req.headers["x-api-key"]===token;
   if(!auth||req.method!=="POST"){res.writeHead(403).end();return;}
   const path=req.url??"",allowed=messages?/^\/v1\/messages(?:\?[^#]*)?$/:/^\/v1\/responses$/;
   if(!allowed.test(path)){res.writeHead(403).end();return;}
   const inputChunks:Buffer[]=[];let inputBytes=0;
   for await(const chunk of req){inputBytes+=chunk.length;if(inputBytes>512*1024)throw Error("Native request exceeds full-input byte budget.");inputChunks.push(Buffer.from(chunk));}
   const nativeBody=Buffer.concat(inputChunks),parsed=JSON.parse(nativeBody.toString("utf8"));
   if(parsed.model!==model.modelId)throw Error("Native request changed the bound model.");
   // Native CLIs add their own environment/cwd prose. No local workspace path,
   // credential or protected locator is allowed past the server-owned bridge.
   const advertised=new Set<string>();
   function granted(name:unknown){return typeof name==="string"&&grantedTools.some(t=>name===t||name==="mcp__oneearth__"+t);}
   function toolsOnly(tools:any[],namespace?:string):any[]{return tools.flatMap(tool=>{
    if(tool.type==="namespace"){if(messages||namespace||!["oneearth","mcp__oneearth"].includes(tool.name))return [];const children=toolsOnly(tool.tools??[],tool.name);return children.length?[{...tool,tools:children}]:[];}
    if(!granted(tool.name)||(messages?tool.type!==undefined&&tool.type!=="custom":tool.type!=="function"))return [];
    advertised.add(grantKey(namespace,tool.name));return [tool];
   });}
   parsed.tools=toolsOnly(parsed.tools??[]);
   const choice=parsed.tool_choice;
   if(choice!=null){
    const specific=(tool:any)=>tool?.type===(messages?"tool":"function")&&typeof tool.name==="string"&&
     (tool.namespace===undefined||!messages&&typeof tool.namespace==="string")&&advertised.has(grantKey(tool.namespace,tool.name));
    const allowedChoice=messages?["auto","any","none"].includes(choice.type)||specific(choice):
     ["auto","none","required"].includes(choice)||specific(choice)||
     choice.type==="allowed_tools"&&["auto","required"].includes(choice.mode)&&Array.isArray(choice.tools)&&choice.tools.every(specific);
    if(!allowedChoice)throw Error("Native tool choice is outside the server grant.");
   }
   function removePrivatePaths(value:unknown):unknown{
    if(typeof value==="string")return privatePaths.reduce((text,path)=>path?text.split(path).join("[native workspace]"):text,value);
    if(Array.isArray(value))return value.map(removePrivatePaths);
    if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,removePrivatePaths(item)]));return value;
   }
   const sanitized=removePrivatePaths(modelSafeValue(compactNativeHistory(parsed,continuation,knownHistory))) as Record<string,unknown>;
   const namespaced:ResponsesNamespacedTool[]=Array.isArray(sanitized.tools)?sanitized.tools.flatMap((tool:any)=>
    tool?.type==="namespace"&&typeof tool.name==="string"&&Array.isArray(tool.tools)?
     tool.tools.map((item:any)=>({...item,namespace:tool.name})):[]):[];
   // Claim the phase synchronously. Once dispatch begins the observation
   // blocks further requests until a successful supplier response is read.
   stage="admission";
   if(reserving||observations.some(r=>r.outcome!=="complete"||(r.status??0)<200||(r.status??500)>=300))
    throw Error("Original native model request remains unconfirmed.");
   reserving=true;ownsReservation=true;stage="input";
   const turn=responsesToChat?.prepare({body:sanitized,model:model.modelId,tools:namespaced,scope:continuation?.session.sessionId});
   const body=Buffer.from(JSON.stringify(turn?.request??sanitized));assertModelContextSafe(body.toString("utf8"));
   if(privatePaths.some(path=>path&&body.includes(path)))throw Error("Native model body contains a private state path.");
   if(body.includes(token)||model.token&&body.includes(model.token))throw Error("Native model body contains transport credentials.");
   requireLive();stage="budget";reservation=await reserve?.(body);requireLive();stage="dispatch";
   const target=new URL(endpoint);target.search=new URL(path,"http://127.0.0.1").search;
   const headers=providerHeaders(model.protocol,model.token,model.messagesAuth);
   if(messages)for(const name of ["anthropic-version","anthropic-beta"])if(typeof req.headers[name]==="string")headers[name]=req.headers[name] as string;
   const response=await new Promise<IncomingMessage>((resolve,reject)=>{
    const upstream=configuredProviderRequest(target,{method:"POST",headers,signal},!!model.personal,!!model.allowedLocal,resolve);
    outgoing.add(upstream);
    upstream.once("close",()=>{
     outgoing.delete(upstream);
     if(!row)reject(Error("Model request closed before dispatch."));
    });
    upstream.once("error",reject);
    sendProviderBody(upstream,body,()=>{
     requireLive();
     const observation:NativeProviderObservation={ordinal:observations.length+1,requestId:randomUUID(),nativeInputBytes:nativeBody.length,inputBytes:body.length,
      inputSha256:createHash("sha256").update(body).digest("hex"),outcome:"started"};
     journal(observation);
     row=observation;
     observations.push(observation);
    },reservation?.authorizeDispatch?.bind(reservation));
   });
   if(!row)throw Error("Model response preceded dispatch.");
   const status=response.statusCode??502;
   row.status=status;
   if(status!==200){
    response.destroy();
    row.outcome="unknown";journal(row);
    res.writeHead(status>=300&&status<=599?status:502).end();
    return;
   }
   const chunks:Buffer[]=[];let captured=0;
   for await(const chunk of response){
    captured+=chunk.length;
    if(captured>maxNativeReplyBytes)throw Error("Provider reply exceeds bridge limit.");
    chunks.push(chunk);
   }
   let bytes:Buffer=Buffer.concat(chunks,captured),contentType=response.headers["content-type"]??"application/json";
   if(turn){
    const confirmed=confirmedChatWire(bytes,contentType);
    const converted=await turn.convert(new Response(new Uint8Array(confirmed),{headers:{"content-type":contentType}}));
    bytes=await readBoundedResponseBytes(converted,maxNativeReplyBytes,"Native bridge converted response",undefined,signal);
    contentType=converted.headers.get("content-type")??"application/json";
   }
   const reply=nativeReply(bytes,contentType,messages,advertised);
   let inputTokens:number|undefined,outputTokens:number|undefined;
   for(const usage of reply.usage){
    if(Number.isSafeInteger(usage.input_tokens))inputTokens=usage.input_tokens;
    if(Number.isSafeInteger(usage.output_tokens))outputTokens=usage.output_tokens;
   }
   if(reply.usage.length)row.reportedUsage=reply.usage;
   if(inputTokens!==undefined&&outputTokens!==undefined&&inputTokens>=0&&outputTokens>=0){
    row.inputTokens=inputTokens;row.outputTokens=outputTokens;
    void reservation?.recordUsage({inputTokens,outputTokens}).catch(()=>{});
   }
   if(!reply.body)throw Error("Provider did not complete the requested turn.");
   row.outcome="complete";journal(row);
   res.writeHead(200,{"content-type":contentType,"cache-control":"no-store"}).end(reply.body);
  }catch(error){
   if(error instanceof NativeBudgetRejected)blockedBudgetRequests++;
   if(row){row.outcome="unknown";journal(row);}
   else{
    // The journal precedes request.end. Do not turn a post-entry failure
    // into permission to retry the same model phase.
    await reservation?.recordHttpDelivery?.({state:"not-sent"}).catch(()=>{
     console.error("OneEarth could not persist the unsent native model receipt");
    });
    journal({event:"request-not-forwarded",stage,budgetRefused:error instanceof NativeBudgetRejected,phaseHadForward:observations.length>0});
   }
   if(!res.headersSent)res.writeHead(row||stage==="dispatch"?502:400);
   res.end();
  }finally{if(ownsReservation)reserving=false;}
 });
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const address=server.address();if(!address||typeof address==="string")throw Error("Native provider bridge did not bind.");
 const abort=()=>{closed=true;for(const request of outgoing)request.destroy();server.closeAllConnections();};signal.addEventListener("abort",abort,{once:true});
 return {endpoint:`http://127.0.0.1:${address.port}${messages?"":"/v1"}`,token,observations,get blockedBudgetRequests(){return blockedBudgetRequests;},
  async close(){signal.removeEventListener("abort",abort);responsesToChat?.dispose();abort();await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}
