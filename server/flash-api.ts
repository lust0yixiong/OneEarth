import {ModelHttpResponseRejected,ModelRequestNotSent,ModelResponsesTerminalFailure,rejectedModelHttpStatus} from "./model-request-delivery";
import https from "node:https";
import {StringDecoder} from "node:string_decoder";
import {randomUUID} from "node:crypto";
import {ProviderReasoningObserver,type ProviderReasoningSink} from "./provider-reasoning";
import {providerCliInstructions,projectProviderRequest} from "./provider-cli-request";
import {modelSafeText,assertModelContextSafe} from "./model-context-safety";
import {ExecutorFailure,type ExecutorFailureKind} from "./executor-failure";
import {modelUsage,type ModelHttpDelivery,type ModelResponsesTerminalOutcome,type ReserveModelRequest,type ModelUsage} from "./runtime-model-budget";
import {configuredProviderRequest,sendProviderBody} from "./user-model-transport";
import {runtimeModelEndpoint,type RuntimeModel} from "./runtime-model-catalog";
import type {ChatModel} from "../src/domain/chat-model";

export function authorizedFlashApi(config:ChatModel){return config.model==="deepseek-flash"&&(config.provider==="deepseek"||config.provider==="custom"&&config.endpoint==="https://api.deepseek.com");}
/** One request to the configured Responses endpoint, no CLI, provider tool, automatic retry, or fallback. */
export async function runFlashApi(prompt:string,key:string,signal:AbortSignal,options:{transport?:typeof https.request;reasoning?:ProviderReasoningSink;schema?:Record<string,unknown>;onOutputDelta?:(delta:string)=>void;reserveRequest?:ReserveModelRequest;model?:RuntimeModel;onTransportEntered?:()=>void;returnCompletedEmpty?:boolean}={}){
 let wire:Buffer,reservation:Awaited<ReturnType<ReserveModelRequest>>;
 try{
  signal.throwIfAborted();prompt=modelSafeText(prompt);assertModelContextSafe(prompt);
  if(options.schema)assertModelContextSafe(JSON.stringify(options.schema));
  if(!key)throw new ModelRequestNotSent("configuration","flash-api-key");
  wire=projectProviderRequest(Buffer.from(JSON.stringify({model:options.model?.modelId??"deepseek-flash",stream:true,store:false,tools:[],tool_choice:"none",input:[
   {type:"message",role:"developer",content:[{type:"input_text",text:providerCliInstructions}]},
   {type:"message",role:"user",content:[{type:"input_text",text:prompt}]},
  ]})),undefined,prompt,options.model?.modelId);
  assertModelContextSafe(wire.toString());
 }catch(error){if(error instanceof ModelRequestNotSent)throw error;throw new ModelRequestNotSent("input","flash-api-wire");}
 try{reservation=await options.reserveRequest?.(wire,"responses-api");}
 catch{throw new ModelRequestNotSent(signal.aborted?"preparation":"budget",signal.aborted?"flash-api-before-transport-aborted":"flash-api-reservation");}
 async function recordDelivery(delivery:ModelHttpDelivery,usage?:ModelUsage){
  if(reservation?.recordHttpDelivery)await reservation.recordHttpDelivery(delivery,usage).catch(()=>{
   console.error("OneEarth could not persist the model HTTP delivery receipt");
  });
  else if(usage)void reservation?.recordUsage(usage).catch(()=>{});
 }
 if(signal.aborted){
  await recordDelivery({state:"not-sent"});
  throw new ModelRequestNotSent("preparation","flash-api-before-transport-aborted");
 }
 let usage:ModelUsage|undefined;
 let delivery:ModelHttpDelivery={state:"not-sent"};
 const enterTransport=()=>{delivery={state:"unconfirmed"};options.onTransportEntered?.();};
 const authorize=reservation?.authorizeDispatch?.bind(reservation);
 const started=Date.now(),deadline=AbortSignal.any([signal,AbortSignal.timeout(110000)]);
 const fail=(kind:ExecutorFailureKind)=>new ExecutorFailure({kind,exitCode:null,signal:null,elapsedMs:Date.now()-started,outputChars:0,diagnosticTailChars:0});
 const endpoint=options.model?runtimeModelEndpoint(options.model):new URL("https://api.deepseek.com/responses");
 const observer=new ProviderReasoningObserver((options.reasoning?.taskId??"foreground")+":"+randomUUID(),value=>{if(!deadline.aborted)options.reasoning?.onSnapshot(value);});
 try{
  if(!options.model?.personal&&authorize){
   try{await authorize();deadline.throwIfAborted();}
   catch{throw new ModelRequestNotSent("preparation","flash-api-dispatch");}
  }
  return await new Promise<string>((resolve,reject)=>{
  let terminal:"completed"|ModelResponsesTerminalOutcome|undefined,responseId:string|undefined,terminalUsage:ModelUsage|undefined;
  let confirmedEmpty=false,pending="",sequence=-1,size=0;
  const outputs=new Map<string,string>(),finishedOutputs=new Set<string>(),decoder=new StringDecoder("utf8");
  const transport=options.transport??https.request;
  const requestOptions={protocol:endpoint.protocol,hostname:endpoint.hostname,port:endpoint.port||(endpoint.protocol==="https:"?443:80),path:endpoint.pathname,method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json",accept:"text/event-stream","accept-encoding":"identity","content-length":wire.length},signal:deadline};
  const receive=(response:import("node:http").IncomingMessage)=>{
   if(response.statusCode!==undefined)delivery={state:"http-response",status:response.statusCode,outcome:response.statusCode===200?"incomplete":"rejected"};
   if(response.statusCode!==200){
    response.once("error",()=>{});
    response.resume();
    const error=fail(response.statusCode===401||response.statusCode===403?"authentication":response.statusCode===429?"rate-limit":"network");
    const status=rejectedModelHttpStatus(delivery);
    reject(status===undefined||signal.aborted?error:new ModelHttpResponseRejected(status,error.diagnostic));
    return;
   }
   if(String(response.headers["content-type"]||"").split(";")[0].trim()!=="text/event-stream"||response.headers["content-encoding"]&&response.headers["content-encoding"]!=="identity"){
    response.destroy();reject(fail("network"));return;
   }
   function frame(text:string){
    const lines=text.split(/\r?\n/u),names=lines.filter(line=>line.startsWith("event:")).map(line=>line.slice(6).trim());
    const raw=lines.filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");
    if(!raw||raw==="[DONE]")return;
    const event=JSON.parse(raw);
    if(terminal||typeof event?.type!=="string"||names.some(name=>name!==event.type))throw fail("schema");
    if(event.sequence_number!==undefined){if(!Number.isSafeInteger(event.sequence_number)||event.sequence_number<=sequence)throw fail("schema");sequence=event.sequence_number;}
    const envelope=event.response;
    if(envelope!==undefined&&(!envelope||typeof envelope!=="object"||Array.isArray(envelope)||
      envelope.object!==undefined&&envelope.object!=="response"))throw fail("schema");
    const ids=[envelope?.id,event.response_id].filter(id=>id!==undefined);
    for(const id of ids){
     if(typeof id!=="string"||!(/^[A-Za-z0-9_-]{1,160}$/u).test(id)||responseId!==undefined&&id!==responseId)throw fail("schema");
     responseId=id;
    }
    if(event.type==="response.output_text.delta"||event.type==="response.output_text.done"){
     if(typeof event.item_id!=="string"||!Number.isSafeInteger(event.output_index)||event.output_index<0||!Number.isSafeInteger(event.content_index)||event.content_index<0||typeof (event.type.endsWith(".delta")?event.delta:event.text)!=="string")throw fail("schema");
     const id=event.output_index+":"+event.item_id+":"+event.content_index,old=outputs.get(id)||"",value=event.type.endsWith(".delta")?old+event.delta:event.text;
     if(typeof value!=="string"||event.type.endsWith(".done")&&!value.startsWith(old))throw fail("schema");
     if(options.onOutputDelta&&outputs.size&&!outputs.has(id))throw fail("schema");
     if(options.onOutputDelta&&value.length>old.length)options.onOutputDelta(value.slice(old.length));
     size+=value.length-old.length;if(size>150000)throw fail("output-limit");outputs.set(id,value);
     if(event.type.endsWith(".done"))finishedOutputs.add(id);
    }else if(event.type==="response.completed"){
     if(responseId!==undefined&&!ids.length||envelope?.status!==undefined&&envelope.status!=="completed")throw fail("unknown");
     const declaredOutput=envelope?.output;
     if(declaredOutput!==undefined&&!Array.isArray(declaredOutput))throw fail("schema");
     const emittedEmpty=[...outputs.values()].every(value=>!value.trim());
     const finalText=new Map<string,string>();
     if(emittedEmpty){
      for(const [i,item] of (declaredOutput??[]).entries()){
       if(!item||typeof item.type!=="string")throw fail("schema");
       if(item.type!=="message")continue;
       if(!Array.isArray(item.content)||item.content.some((part:any)=>!part||typeof part.type!=="string"||part.type==="output_text"&&typeof part.text!=="string"))throw fail("schema");
       const text=item.content.filter((part:any)=>part.type==="output_text").map((part:any)=>part.text).join("");
       finalText.set(String(i),text);
      }
      const declaredEmpty=[...finalText.values()].every(value=>!value.trim());
      if(outputs.size&&!declaredEmpty)throw fail("schema");
      confirmedEmpty=envelope?.status==="completed"&&Number.isSafeInteger(event.sequence_number)&&declaredEmpty&&
       (Array.isArray(declaredOutput)||outputs.size>0&&finishedOutputs.size===outputs.size);
      if(!outputs.size)for(const [i,text] of finalText){
       size+=text.length;if(size>150000)throw fail("output-limit");outputs.set(i,text);if(options.onOutputDelta)options.onOutputDelta(text);
      }
     }
     terminal="completed";
    }else if(event.type==="response.failed"||event.type==="response.incomplete"){
     const status=event.type==="response.failed"?"failed":"incomplete";
     if(!ids.length||envelope?.status!==status||!Number.isSafeInteger(event.sequence_number))throw fail("unknown");
     terminal=status==="failed"?"provider-failed":"provider-incomplete";
    }else if(event.type==="error")throw fail("unknown");
    if(terminal)terminalUsage=modelUsage(envelope?.usage);
   }
   response.on("data",chunk=>{
    try{
     if(!observer.feed(Buffer.from(chunk)))throw fail("schema");
     pending+=decoder.write(chunk);
     for(;;){const boundary=/\r?\n\r?\n/u.exec(pending);if(!boundary)break;const text=pending.slice(0,boundary.index);pending=pending.slice(boundary.index+boundary[0].length);frame(text);}
     if(Buffer.byteLength(pending)>4*1024*1024)throw fail("output-limit");
     if(terminal&&terminal!=="completed"){
      delivery={state:"http-response",status:200,outcome:terminal};
      usage=terminalUsage;
      reject(new ModelResponsesTerminalFailure(terminal,fail("unknown").diagnostic));
      response.destroy();request.destroy();
     }
    }catch(error){reject(error);response.destroy();request.destroy();}
   });
   response.on("error",()=>reject(fail(deadline.aborted?(signal.aborted?"aborted":"timeout"):"network")));
   response.on("end",()=>{
    if(deadline.aborted){reject(fail(signal.aborted?"aborted":"timeout"));return;}
    if(terminal!=="completed"||!outputs.size&&!confirmedEmpty){reject(fail("network"));return;}
    const joined=[...outputs.values()].join("\n"),text=options.onOutputDelta?joined:modelSafeText(joined).trim();
    try{
     assertModelContextSafe(text);
     if(!text.trim()){
      if(confirmedEmpty){delivery={state:"http-response",status:200,outcome:"completed-empty"};usage=terminalUsage;}
      if(!confirmedEmpty||!options.returnCompletedEmpty)throw fail("schema");
      resolve("");return;
     }
     delivery={state:"http-response",status:200,outcome:"completed"};usage=terminalUsage;resolve(text);
    }catch(error){reject(error);}
   });
  };
  const personal=options.model?.personal;
  if(!personal)enterTransport();
  const request=personal
   ?configuredProviderRequest(endpoint,requestOptions,true,!!options.model?.allowedLocal,receive)
   :transport(requestOptions,receive);
  request.on("error",()=>reject(fail(deadline.aborted?(signal.aborted?"aborted":"timeout"):"network")));
  if(personal){
   request.once("close",()=>{if(delivery.state==="not-sent")reject(new ModelRequestNotSent("preparation","configured-provider-before-send"));});
   sendProviderBody(request,wire,()=>{deadline.throwIfAborted();enterTransport();},authorize);
  }
  else request.end(wire);
 });}catch(error){
  if(options.model?.personal&&delivery.state==="not-sent")throw new ModelRequestNotSent("preparation","configured-provider-before-send");
  throw error;
 }finally{
  observer.close();
  await recordDelivery(delivery,usage);
 }
}
