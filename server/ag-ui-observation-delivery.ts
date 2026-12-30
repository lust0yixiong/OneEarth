import {observationRestrictedMessage,restrictedObservationResponse} from "../src/domain/observation-delivery";
import {nativeAgUiStepLabel} from "../src/domain/native-agui-progress";
import type {DiscoveryResponse} from "../src/domain/types";
import {observationDeliveryView,protectedObservationDelivery} from "./observation-delivery";
import type {Payload} from "./task-store";

export function agUiResponse(event:Payload):DiscoveryResponse|undefined{
 return (event.result as {oneearth?:{response?:DiscoveryResponse}}|undefined)?.oneearth?.response;
}

export function agUiObservationDelivery(
 id:string,body:unknown,checkpoint:Payload|undefined,
 write:(event:Payload)=>Promise<void>,authorize=observationDeliveryView,
){
 let protectedRun=protectedObservationDelivery(body,undefined,checkpoint);
 let denied=false,textOpen=false,textEnded=false,textSent=false;
 const tools:Payload[]=[];
 const emit=async(event:Payload)=>{
  if(event.type==="TEXT_MESSAGE_START")textOpen=true;
  else if(event.type==="TEXT_MESSAGE_CONTENT")textSent=true;
  else if(event.type==="TEXT_MESSAGE_END")textEnded=true;
  await write(event);
 };
 async function current(response?:DiscoveryResponse){
  if(!denied)denied=await authorize(body,response,checkpoint)!=="authorized";
  return !denied;
 }
 async function endOpenText(){
  if(textOpen&&!textEnded)await emit({type:"TEXT_MESSAGE_END",messageId:id});
 }
 async function restricted(event:Payload){
  // A restricted ending is a delivery status, never new assistant prose.
  // Only close a message that actually reached this reader.
  await endOpenText();
  if(textSent||event.type==="RUN_ERROR")
   return emit({type:"RUN_ERROR",message:observationRestrictedMessage,code:"OBSERVATION_VIEW_RESTRICTED"});
  const response=restrictedObservationResponse();
  return emit({type:"RUN_FINISHED",runId:id,threadId:event.threadId,result:{oneearth:{version:1,messageId:id,response}}});
 }
 return async function project(event:Payload){
  const response=agUiResponse(event);
  protectedRun||=protectedObservationDelivery(body,response,checkpoint);
  if(!protectedRun)return emit(event);
  const {type}=event;
  if(type==="RUN_STARTED"||
   (type==="STEP_STARTED"||type==="STEP_FINISHED")&&typeof event.stepName==="string"&&nativeAgUiStepLabel(event.stepName))return emit(event);
  if(type==="STATE_SNAPSHOT"){
   // A stream cannot regain a lost grant, even if its first snapshot
   // was refused before any protected material had been written.
   if(await current())return emit(event);
   return;
  }
  // Protected prose is released from the original complete ending, with no
  // speculative text or archived reasoning preceding the reader check.
  if(type==="TOOL_CALL_START"||type==="TOOL_CALL_ARGS"||type==="TOOL_CALL_END"){
   if(!denied)tools.push(event);
   return;
  }
  if(type==="RUN_ERROR")return await current()?emit(event):restricted(event);
  if(type!=="RUN_FINISHED")return;
  if((event.outcome as {type?:unknown}|undefined)?.type==="cancelled"){
   await endOpenText();
   return emit({type:"RUN_FINISHED",runId:event.runId,threadId:event.threadId,outcome:{type:"cancelled"}});
  }
  if(!response||typeof response.message!=="string"||!await current(response))return restricted(event);
  if(!textOpen)await emit({type:"TEXT_MESSAGE_START",messageId:id,role:"assistant"});
  if(!await current(response))return restricted(event);
  if(!textSent)await emit({type:"TEXT_MESSAGE_CONTENT",messageId:id,delta:response.message});
  if(!textEnded)await emit({type:"TEXT_MESSAGE_END",messageId:id});
  for(const tool of tools){
   if(!await current(response))return restricted(event);
   await emit(tool);
  }
  if(!await current(response))return restricted(event);
  const terminal=event.result as {oneearth:Record<string,unknown>};
  await emit({...event,result:{...terminal,oneearth:{...terminal.oneearth,response:{...response,observationView:"authorized"}}}});
 };
}
