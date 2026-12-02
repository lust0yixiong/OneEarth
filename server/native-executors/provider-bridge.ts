import {createServer} from "node:http";
import type {ClientRequest} from "node:http";
import {createResponsesAdapter} from "../../vendor/open-science-providers/responses/adapter";
import type {ResponsesNamespacedTool} from "../../vendor/open-science-providers/responses/types";
import {configuredProviderRequest} from "../user-model-transport";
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
type ProviderPacket=Record<string,any>;
function personalNativeReply(raw:string,contentType:string,messages:boolean):{packets:ProviderPacket[];complete:boolean}{
 const body=raw.replace(/^\uFEFF/u,"");
 if(body.trimStart().startsWith("{")){
  const packet=JSON.parse(body) as ProviderPacket;
  const complete=packet.error==null&&(messages
   ?packet.type==="message"&&typeof packet.stop_reason==="string"&&packet.stop_reason.length>0&&Array.isArray(packet.content)
   :packet.object==="response"&&packet.status==="completed"&&Array.isArray(packet.output));
  return {packets:[packet],complete};
 }
 const packets:ProviderPacket[]=[];
 if(contentType.split(";")[0].trim().toLowerCase()!=="text/event-stream")return {packets,complete:false};
 const frames=body.replace(/\r\n?/gu,"\n").split("\n\n");
 const trailing=frames.pop();
 let valid=!trailing?.split("\n").some(line=>/^data(?::|$)/u.test(line));
 for(const frame of frames){
  let event:string|undefined;
  const data:string[]=[];
  for(const line of frame.split("\n")){
   if(line.startsWith("event:"))event=line.slice(6).replace(/^ /u,"");
   if(line.startsWith("data:"))data.push(line.slice(5).replace(/^ /u,""));
  }
  const payload=data.join("\n");
  if(!payload||payload==="[DONE]")continue;
  try{
   const packet:ProviderPacket=JSON.parse(payload);
   if(!packet||typeof packet.type!=="string"||event&&event!==packet.type){valid=false;continue;}
   packets.push(packet);
  }catch{valid=false;}
 }
 if(!valid||packets.some(packet=>packet.type==="error"))return {packets,complete:false};
 if(messages){
  const stops=packets.filter(packet=>packet.type==="message_stop");
  const last=packets.filter(packet=>packet.type!=="ping").at(-1);
  const complete=stops.length===1&&last===stops[0]&&packets.some(packet=>
   packet.type==="message_delta"&&typeof packet.delta?.stop_reason==="string"&&packet.delta.stop_reason.length>0);
  return {packets,complete};
 }
 const completions=packets.filter(packet=>packet.type==="response.completed");
 const response=completions[0]?.response;
 const failed=packets.some(packet=>packet.type==="response.failed"||packet.type==="response.incomplete");
 return {packets,complete:!failed&&completions.length===1&&response?.status==="completed"&&response.error==null&&Array.isArray(response.output)};
}
/** Server-owned bridge. Native processes can contact only its loopback port,
 * never discover credentials or choose an upstream destination themselves. */
export async function nativeProviderBridge(model:RuntimeModel,directory:string,signal:AbortSignal,reserve?:(body:Buffer)=>Promise<ModelRequestReservation|undefined>,grantedTools:string[]=[],privatePaths:string[]=[],continuation?:NativePublicContinuation,knownHistory:Array<{phase:number;input:unknown}>=[]){
 const endpoint=runtimeModelEndpoint(model),token=randomUUID(),observations:NativeProviderObservation[]=[],outgoing=new Set<ClientRequest>();let blockedBudgetRequests=0,reserving=false;
 const responsesToChat=model.protocol==="chat-completions"?createResponsesAdapter({maxResponseBytes:4*1024*1024}):undefined;
 const messages=model.protocol==="messages";
 const journal=(value:unknown)=>appendFileSync(join(directory,"provider.ndjson"),JSON.stringify({at:Date.now(),...value as object})+"\n",{mode:0o600});
 const server=createServer(async(req,res)=>{
  let row:NativeProviderObservation|undefined,stage="input",ownsReservation=false;
  try{
   // Claude's custom-endpoint liveness probe is local-only, never forwarded and
   // never counted as a model request.
   if(messages&&req.method==="HEAD"&&req.url==="/api/hello"){res.writeHead(200).end();return;}
   const auth=req.headers.authorization===`Bearer ${token}`||req.headers["x-api-key"]===token;
   if(!auth||req.method!=="POST"){res.writeHead(403).end();return;}
   const path=req.url??"",allowed=messages?/^\/v1\/messages(?:\?[^#]*)?$/:/^\/v1\/responses$/;
   if(!allowed.test(path)){res.writeHead(403).end();return;}
   const chunks:Buffer[]=[];let bytes=0;
   for await(const chunk of req){bytes+=chunk.length;if(bytes>512*1024)throw Error("Native request exceeds full-input byte budget.");chunks.push(Buffer.from(chunk));}
   const nativeBody=Buffer.concat(chunks),parsed=JSON.parse(nativeBody.toString("utf8"));
   if(parsed.model!==model.modelId)throw Error("Native request changed the bound model.");
   // Native CLIs add their own environment/cwd prose. No local workspace path,
   // credential or protected locator is allowed past the server-owned bridge.
   const advertised=new Set<string>();
   function granted(name:unknown){return typeof name==="string"&&grantedTools.some(t=>name===t||name==="mcp__oneearth__"+t);}
   function toolsOnly(tools:any[],namespace?:string):any[]{return tools.flatMap(tool=>{
    if(tool.type==="namespace"){const children=toolsOnly(tool.tools??[],tool.name);return children.length?[{...tool,tools:children}]:[];}
    if(!granted(tool.name)||!messages&&tool.type!=="function")return [];
    advertised.add((namespace??"")+":"+tool.name);return [tool];
   });}
   parsed.tools=toolsOnly(parsed.tools??[]);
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
   signal.throwIfAborted();stage="budget";const reservation=await reserve?.(body);signal.throwIfAborted();stage="dispatch";
   const target=new URL(endpoint);target.search=new URL(path,"http://127.0.0.1").search;
   const headers:Record<string,string>={"content-type":"application/json"};
   if(model.token){
    if(messages&&!model.personal)headers["x-api-key"]=model.token;
    else headers.authorization=`Bearer ${model.token}`;
   }
   if(messages)for(const name of ["anthropic-version","anthropic-beta"])if(typeof req.headers[name]==="string")headers[name]=req.headers[name] as string;
   const upstream=configuredProviderRequest(target,{method:"POST",headers,signal},!!model.personal,!!model.allowedLocal,response=>{
    row!.status=response.statusCode;
    const responseChunks:Buffer[]=[];let captured=0;
    response.on("data",chunk=>{captured+=chunk.length;if(captured<=4*1024*1024)responseChunks.push(Buffer.from(chunk));else{upstream.destroy();res.destroy();}});
    response.once("end",async()=>{
     try{
      const status=response.statusCode??502;
      let bytes=Buffer.concat(responseChunks),contentType=response.headers["content-type"]??"application/json";
      if(turn&&status===200){
       const converted=await turn.convert(new Response(new Uint8Array(bytes),{headers:{"content-type":contentType}}));
       bytes=Buffer.from(await converted.arrayBuffer());
       contentType=converted.headers.get("content-type")??"application/json";
      }
      const raw=bytes.toString("utf8");
      let packets:unknown[]=[],complete=true;
      if(model.personal&&!turn&&status>=200&&status<300){
       const reply=personalNativeReply(raw,contentType,messages);
       packets=reply.packets;
       complete=reply.complete;
      }else if(raw.trim().startsWith("{"))packets.push(JSON.parse(raw));
      else for(const line of raw.split("\n"))if(line.startsWith("data: ")&&line!=="data: [DONE]"){try{packets.push(JSON.parse(line.slice(6)));}catch{}}
      const validateCalls=(value:any):void=>{
       if(!value||typeof value!=="object")return;
       if(["function_call","tool_use"].includes(value.type)&&!advertised.has((value.namespace??"")+":"+value.name))throw Error("Provider returned a tool outside the server grant.");
       for(const child of Object.values(value))if(Array.isArray(child))child.forEach(validateCalls);else validateCalls(child);
      };
      packets.forEach(validateCalls);
      let inputTokens:number|undefined,outputTokens:number|undefined;const reportedUsage:unknown[]=[];
      for(const packet of packets){const p=packet as any,u=p.response?.usage??p.message?.usage??p.usage;if(!u)continue;
       reportedUsage.push(u);
       if(Number.isSafeInteger(u.input_tokens))inputTokens=u.input_tokens;
       if(Number.isSafeInteger(u.output_tokens))outputTokens=u.output_tokens;
      }
      if(reportedUsage.length)row!.reportedUsage=reportedUsage;
      if(inputTokens!==undefined&&outputTokens!==undefined&&inputTokens>=0&&outputTokens>=0){row!.inputTokens=inputTokens;row!.outputTokens=outputTokens;void reservation?.recordUsage({inputTokens,outputTokens}).catch(()=>{});}
      if(row!.outcome==="started")row!.outcome=complete?"complete":"unknown";
      journal(row);res.writeHead(status,{"content-type":contentType,"cache-control":"no-store"});res.end(bytes);
     }catch{row!.outcome="unknown";journal(row);res.writeHead(502).end();}
    });
    response.once("error",()=>{row!.outcome="unknown";journal(row);res.destroy();});
   },()=>{
    const observation:NativeProviderObservation={ordinal:observations.length+1,requestId:randomUUID(),nativeInputBytes:nativeBody.length,inputBytes:body.length,
     inputSha256:createHash("sha256").update(body).digest("hex"),outcome:"started"};
    journal(observation);
    row=observation;
    observations.push(observation);
   });
   outgoing.add(upstream);upstream.once("close",()=>outgoing.delete(upstream));upstream.once("error",()=>{row!.outcome="unknown";journal(row);if(!res.headersSent)res.writeHead(502);res.end();});upstream.end(body);
  }catch(error){if(error instanceof NativeBudgetRejected)blockedBudgetRequests++;if(row){row.outcome="unknown";journal(row);}else journal({event:"request-not-forwarded",stage,budgetRefused:error instanceof NativeBudgetRejected,phaseHadForward:observations.length>0});if(!res.headersSent)res.writeHead(400);res.end();}finally{if(ownsReservation)reserving=false;}
 });
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const address=server.address();if(!address||typeof address==="string")throw Error("Native provider bridge did not bind.");
 const abort=()=>{for(const request of outgoing)request.destroy();server.closeAllConnections();};signal.addEventListener("abort",abort,{once:true});
 return {endpoint:`http://127.0.0.1:${address.port}${messages?"":"/v1"}`,token,observations,get blockedBudgetRequests(){return blockedBudgetRequests;},
  async close(){signal.removeEventListener("abort",abort);responsesToChat?.dispose();abort();await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}
