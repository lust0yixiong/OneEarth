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
 let denied=false,protectedSnapshotSent=false,textOpen=false,textEnded=false,textSent=false;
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
 async function restricted(event:Payload){
  if(textSent||event.type==="RUN_ERROR"){
   if(textOpen&&!textEnded)await emit({type:"TEXT_MESSAGE_END",messageId:id});
   return emit({type:"RUN_ERROR",message:observationRestrictedMessage,code:"OBSERVATION_VIEW_RESTRICTED"});
  }
  if(!textOpen)await emit({type:"TEXT_MESSAGE_START",messageId:id,role:"assistant"});
  const response=restrictedObservationResponse();
  await emit({type:"TEXT_MESSAGE_CONTENT",messageId:id,delta:response.message});
  await emit({type:"TEXT_MESSAGE_END",messageId:id});
  await emit({type:"RUN_FINISHED",runId:id,threadId:event.threadId,result:{oneearth:{version:1,messageId:id,response}}});
 }
 return async function project(event:Payload){
  const response=agUiResponse(event);
  protectedRun||=protectedObservationDelivery(body,response,checkpoint);
  if(!protectedRun)return emit(event);
  const {type}=event;
  if(type==="RUN_STARTED"||
   (type==="STEP_STARTED"||type==="STEP_FINISHED")&&typeof event.stepName==="string"&&nativeAgUiStepLabel(event.stepName))return emit(event);
  if(type==="STATE_SNAPSHOT"){
   if(!denied&&await authorize(body,undefined,checkpoint)==="authorized"){
    protectedSnapshotSent=true;
    return emit(event);
   }
   if(protectedSnapshotSent)denied=true;
   return;
  }
  // Protected prose is released from the original complete ending, with no
  // speculative text or archived reasoning preceding the reader check.
  if(type==="TOOL_CALL_START"||type==="TOOL_CALL_ARGS"||type==="TOOL_CALL_END"){
   tools.push(event);
   return;
  }
  if(type==="RUN_ERROR")return await current()?emit(event):restricted(event);
  if(type!=="RUN_FINISHED")return;
  if((event.outcome as {type?:unknown}|undefined)?.type==="cancelled")return emit(event);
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
