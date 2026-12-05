/** Only validated, re-encoded packets cross from a provider into the native CLI. */
export const maxNativeReplyBytes=4*1024*1024;
type Packet=Record<string,any>;
type Frame={event?:string;packet:Packet};
type Wire={stream:boolean;frames:Frame[];done:boolean;framed:boolean};
function requireWire(condition:unknown):asserts condition{
 if(!condition)throw Error("Invalid native provider protocol or tool grant.");
}
function record(value:unknown):value is Packet{return !!value&&typeof value==="object"&&!Array.isArray(value);}
function identifier(value:unknown):value is string{return typeof value==="string"&&!!value.length;}
function index(value:unknown):value is number{return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;}

function decode(bytes:Buffer,contentType:string):Wire{
 requireWire(bytes.length<=maxNativeReplyBytes);
 const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 const mime=contentType.split(";")[0].trim().toLowerCase();
 if(mime!=="text/event-stream"){
  requireWire(mime==="application/json"||mime.endsWith("+json"));
  const packet:unknown=JSON.parse(raw);
  requireWire(record(packet));
  return {stream:false,frames:[{packet}],done:false,framed:true};
 }
 const frames:Frame[]=[];
 let pending:string[]=[],event:string|undefined,done=false;
 // Match SSE lines as a stream over the bounded buffer. Do not allocate an array per empty line.
 for(const match of raw.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/gu)){
  const [,line,delimiter]=match;
  if(!delimiter&&!line)break;
  if(!line){
   if(pending.length){
    const payload=pending.join("\n");
    requireWire(!done);
    if(payload==="[DONE]"){requireWire(!event);done=true;}
    else{
     const packet=JSON.parse(payload);
     requireWire(record(packet)&&frames.length<16384);
     frames.push({packet,event});
    }
   }else requireWire(!event);
   pending=[];event=undefined;continue;
  }
  if(line.startsWith(":"))continue;
  const colon=line.indexOf(":"),key=colon<0?line:line.slice(0,colon);
  const value=colon<0?"":line.slice(colon+1).replace(/^ /u,"");
  if(key==="event"){requireWire(event===undefined);event=value;}
  if(key==="data"){requireWire(pending.length<8192);pending.push(value);}
 }
 return {stream:true,frames,done,framed:!pending.length&&event===undefined};
}
function encode(wire:Wire){
 if(!wire.stream)return Buffer.from(JSON.stringify(wire.frames[0].packet));
 return Buffer.from(wire.frames.map(({event,packet})=>(event?"event: "+event+"\n":"")+"data: "+JSON.stringify(packet)+"\n\n").join("")+(wire.done?"data: [DONE]\n\n":""));
}

/** Validate the original Chat wire before conversion can fill missing fields.
 * Tool fragments are reassembled first, so the converter sees one complete
 * witnessed identity instead of freezing an early partial name or call ID. */
export function confirmedChatWire(bytes:Buffer,contentType:string){
 const wire=decode(bytes,contentType);
 requireWire(wire.framed);
 const calls=new Map<number,{id:string;name:string;arguments:string;typed:boolean;hasArguments:boolean}>();
 let finished=false;
 for(const {event,packet} of wire.frames){
  requireWire((!event||event==="message")&&!packet.error&&Array.isArray(packet.choices));
  if(!packet.choices.length){requireWire(wire.stream&&finished&&record(packet.usage));continue;}
  requireWire(!finished&&packet.choices.length===1);
  const choice=packet.choices[0];
  requireWire(record(choice)&&(choice.index===undefined||choice.index===0));
  const message=wire.stream?choice.delta:choice.message;
  requireWire(record(message)&&message.function_call===undefined&&
   (message.role===undefined||message.role==="assistant"));
  if(message.tool_calls!==undefined){
   requireWire(Array.isArray(message.tool_calls));
   const seen=new Set<number>();
   for(const [position,call] of message.tool_calls.entries()){
    requireWire(record(call)&&(call.function===undefined||record(call.function)));
    const fn=call.function??{};
    const slot=wire.stream?call.index:position;
    requireWire(index(slot)&&slot<1024&&!seen.has(slot));seen.add(slot);
    const state=calls.get(slot)??{id:"",name:"",arguments:"",typed:false,hasArguments:false};
    for(const [field,target] of [[call.id,"id"],[fn.name,"name"],[fn.arguments,"arguments"]] as const){
     if(field!==undefined){requireWire(typeof field==="string");state[target]+=field;}
    }
    if(call.type!==undefined){requireWire(call.type==="function");state.typed=true;}
    if(fn.arguments!==undefined)state.hasArguments=true;
    calls.set(slot,state);
   }
   if(wire.stream)delete message.tool_calls;
  }
  if(choice.finish_reason!=null){
   requireWire(["stop","tool_calls","length","content_filter"].includes(choice.finish_reason));
   const ids=new Set<string>();
   for(const state of calls.values()){
    requireWire(identifier(state.id)&&identifier(state.name)&&state.typed&&state.hasArguments&&!ids.has(state.id));
    ids.add(state.id);completeArguments(state.arguments);
   }
   if(choice.finish_reason==="stop"||choice.finish_reason==="tool_calls")
    requireWire((choice.finish_reason==="tool_calls")===(calls.size>0));
   if(wire.stream&&calls.size)message.tool_calls=[...calls].sort(([a],[b])=>a-b).map(([index,call])=>({
    index,id:call.id,type:"function",function:{name:call.name,arguments:call.arguments},
   }));
   finished=true;
  }
 }
 requireWire(finished);
 return encode(wire);
}

export const grantKey=(namespace:string|undefined,name:string)=>JSON.stringify([namespace??null,name]);
function checkCall(item:Packet,grants:ReadonlySet<string>){
 requireWire(identifier(item.name)&&(item.namespace===undefined||identifier(item.namespace))&&grants.has(grantKey(item.namespace,item.name)));
}
function completeArguments(value:unknown){
 requireWire(typeof value==="string"&&record(JSON.parse(value)));
}
function textPart(part:unknown,types:readonly string[]){
 requireWire(record(part)&&types.includes(part.type));
 const field=part.type==="refusal"?"refusal":"text";
 requireWire(typeof part[field]==="string");
 if(part.annotations!==undefined)requireWire(Array.isArray(part.annotations)&&part.annotations.every(record));
 return {type:part.type as string,text:part[field] as string};
}
function responseItem(item:Packet,grants:ReadonlySet<string>,final=false){
 requireWire(record(item)&&(!final||item.status==null||item.status==="completed"));
 switch(item.type){
  case "function_call":
   checkCall(item,grants);
   requireWire(identifier(item.call_id)&&typeof item.arguments==="string");
   if(final)completeArguments(item.arguments);
   return JSON.stringify([item.type,item.id,item.call_id,item.namespace,item.name]);
  case "message":
   requireWire(identifier(item.id)&&item.role==="assistant"&&Array.isArray(item.content));
   item.content.forEach((part:unknown)=>textPart(part,["output_text","refusal"]));
   break;
  case "reasoning":
   requireWire(identifier(item.id)&&Array.isArray(item.summary));
   item.summary.forEach((part:unknown)=>textPart(part,["summary_text"]));
   if(item.content!==undefined){requireWire(Array.isArray(item.content));item.content.forEach((part:unknown)=>textPart(part,["reasoning_text"]));}
   if(item.encrypted_content!=null)requireWire(typeof item.encrypted_content==="string");
   break;
  case "compaction":requireWire(identifier(item.id)&&typeof item.encrypted_content==="string");break;
  default:requireWire(false);
 }
 return JSON.stringify([item.type,item.id]);
}
function completedResponse(response:Packet){
 return response.object==="response"&&response.status==="completed"&&response.error==null&&Array.isArray(response.output);
}
const responseTextEvent=/^response\.(?:(?:content_part|reasoning_summary_part)\.(?:added|done)|(?:output_text|refusal|reasoning_text|reasoning_summary_text)\.(?:delta|done)|output_text\.annotation\.added)$/u;
function responseTerminal(wire:Wire,grants:ReadonlySet<string>){
 let completed=false,responseId:string|undefined;
 const items=new Map<number,{identity:string;item:Packet;deltas:string[];doneArguments?:string}>();
 const texts=new Map<string,{outputIndex:number;partIndex:number;summary:boolean;type:string;initial:string;deltas:string[];value?:string}>();
 function verifyTexts(item:Packet,outputIndex:number){
  for(const state of texts.values())if(state.outputIndex===outputIndex){
   const part=(state.summary?item.summary:item.content)?.[state.partIndex];
   const actual=textPart(part,[state.type]);
   if(state.value!==undefined)requireWire(actual.text===state.value);
   if(state.deltas.length)requireWire(actual.text===state.initial+state.deltas.join(""));
  }
 }
 for(const {packet:p} of wire.frames){
  if(wire.stream&&p.type==="ping")continue;
  if(completed||p.error||["error","response.failed","response.incomplete","response.cancelled"].includes(p.type))return false;
  const response=wire.stream?p.response:p;
  if(response!==undefined){
   requireWire(record(response));
   if(response.id!==undefined){requireWire(identifier(response.id)&&(!responseId||responseId===response.id));responseId=response.id;}
   if(response.output!==undefined){
    requireWire(Array.isArray(response.output));
    const final=!wire.stream||p.type==="response.completed",callIds=new Set<string>();
    response.output.forEach((item:Packet,i:number)=>{
     const identity=responseItem(item,grants,final),prior=items.get(i);
     requireWire(!prior||prior.identity===identity);
     if(final)verifyTexts(item,i);
     if(item.type==="function_call"){
      requireWire(!callIds.has(item.call_id));callIds.add(item.call_id);
      if(final&&prior){
       if(prior.doneArguments!==undefined)requireWire(prior.doneArguments===item.arguments);
       if(prior.deltas.length)requireWire(prior.deltas.join("")===item.arguments);
      }
     }
    });
   }
  }
  if(!wire.stream||p.type==="response.completed"){
   if(!response||!completedResponse(response))return false;
   for(const [i] of items)requireWire(i<response.output.length);
   completed=true;continue;
  }
  if(["response.created","response.in_progress","response.queued"].includes(p.type)){requireWire(response&&["in_progress","queued"].includes(response.status));continue;}
  if(p.type==="response.output_item.added"||p.type==="response.output_item.done"){
   requireWire(index(p.output_index));
   const done=p.type==="response.output_item.done";
   const identity=responseItem(p.item,grants,done),prior=items.get(p.output_index);
   requireWire(!prior||done&&prior.identity===identity);
   const state=prior??{identity,item:p.item,deltas:[],doneArguments:undefined};
   if(done)verifyTexts(p.item,p.output_index);
   if(p.item.type==="function_call"&&done){
    if(state.doneArguments!==undefined)requireWire(state.doneArguments===p.item.arguments);
    state.doneArguments=p.item.arguments;
   }
   items.set(p.output_index,state);continue;
  }
  if(p.type==="response.function_call_arguments.delta"||p.type==="response.function_call_arguments.done"){
   const state=items.get(p.output_index);
   requireWire(state&&state.doneArguments===undefined);
   const item=state.item;
   requireWire(item?.type==="function_call"&&identifier(item.id)&&p.item_id===item.id&&
    (p.name===undefined||p.name===item.name)&&(p.namespace===undefined||p.namespace===item.namespace)&&
    typeof (p.type.endsWith(".delta")?p.delta:p.arguments)==="string");
   if(p.type.endsWith(".delta"))state.deltas.push(p.delta);
   else{completeArguments(p.arguments);state.doneArguments=p.arguments;}
   continue;
  }
  requireWire(responseTextEvent.test(p.type)&&index(p.output_index));
  const original=items.get(p.output_index)?.item;
  requireWire(original&&identifier(original.id)&&p.item_id===original.id);
  const summary=p.type.startsWith("response.reasoning_summary"),partIndex=summary?p.summary_index:p.content_index;
  requireWire(index(partIndex)&&original.type===(summary||p.type.startsWith("response.reasoning_text")?"reasoning":"message"));
  if(p.type==="response.output_text.annotation.added"){requireWire(index(p.annotation_index)&&record(p.annotation));continue;}
  const key=JSON.stringify([p.output_index,summary,partIndex]);
  const partEvent=p.type.includes("_part."),adding=p.type.endsWith(".added");
  const type=partEvent?textPart(p.part,summary?["summary_text"]:original.type==="reasoning"?["reasoning_text"]:["output_text","refusal"]).type:
   summary?"summary_text":p.type.startsWith("response.reasoning_text")?"reasoning_text":p.type.startsWith("response.refusal")?"refusal":"output_text";
  const state=texts.get(key)??{outputIndex:p.output_index,partIndex,summary,type,initial:"",deltas:[] as string[],value:undefined as string|undefined};
  requireWire(state.type===type);
  if(adding){requireWire(!texts.has(key));state.initial=textPart(p.part,[type]).text;}
  else if(p.type.endsWith(".delta")){requireWire(state.value===undefined&&typeof p.delta==="string");state.deltas.push(p.delta);}
  else{
   const text=partEvent?textPart(p.part,[type]).text:p[type==="refusal"?"refusal":"text"];
   requireWire(typeof text==="string"&&(state.value===undefined||state.value===text));
   if(state.deltas.length)requireWire(text===state.initial+state.deltas.join(""));
   state.value=text;
  }
  texts.set(key,state);
 }
 return completed;
}
function messageBlock(block:Packet,grants:ReadonlySet<string>){
 requireWire(record(block));
 if(block.type==="tool_use"){checkCall(block,grants);requireWire(identifier(block.id)&&record(block.input)&&block.namespace===undefined);}
 else if(block.type==="text")requireWire(typeof block.text==="string");
 else if(block.type==="thinking")requireWire(typeof block.thinking==="string"&&(block.signature===undefined||typeof block.signature==="string"));
 else requireWire(block.type==="redacted_thinking"&&typeof block.data==="string");
}
function messageTerminal(wire:Wire,grants:ReadonlySet<string>){
 const blocks=new Map<number,{type:string;deltas:string[];initialInput?:Packet}>(),seen=new Set<number>(),callIds=new Set<string>();
 function checkBlock(block:Packet){
  messageBlock(block,grants);
  if(block.type==="tool_use"){requireWire(!callIds.has(block.id));callIds.add(block.id);}
 }
 let started=false,reason:string|undefined,stopped=false;
 const success=(value:unknown)=>typeof value==="string"&&["end_turn","stop_sequence","tool_use","refusal"].includes(value)&&(value==="tool_use")===(callIds.size>0);
 for(const {packet:p} of wire.frames){
  if(p.type==="ping"&&wire.stream)continue;
  if(stopped||p.error||p.type==="error")return false;
  if(!wire.stream){
   requireWire(p.type==="message"&&p.role==="assistant"&&identifier(p.id)&&Array.isArray(p.content));
   p.content.forEach(checkBlock);
   return success(p.stop_reason);
  }
  if(p.type==="message_start"){
   requireWire(!started&&p.message?.type==="message"&&p.message.role==="assistant"&&identifier(p.message.id)&&p.message.stop_reason==null);
   if(p.message.content!==undefined)requireWire(Array.isArray(p.message.content)&&!p.message.content.length);
   started=true;continue;
  }
  requireWire(started);
  if(p.type==="message_stop"){stopped=true;continue;}
  if(p.type==="message_delta"){requireWire(!reason&&!blocks.size&&identifier(p.delta?.stop_reason));reason=p.delta.stop_reason;continue;}
  requireWire(!reason&&index(p.index));
  if(p.type==="content_block_start"){
   requireWire(!seen.has(p.index));checkBlock(p.content_block);
   seen.add(p.index);blocks.set(p.index,{type:p.content_block.type,deltas:[],initialInput:p.content_block.input});
  }else if(p.type==="content_block_delta"){
   const state=blocks.get(p.index);requireWire(state);
   const block=state.type;
   requireWire(block==="text"&&["text_delta","citations_delta"].includes(p.delta?.type)||
    block==="tool_use"&&p.delta?.type==="input_json_delta"&&typeof p.delta.partial_json==="string"||
    block==="thinking"&&["thinking_delta","signature_delta"].includes(p.delta?.type));
   if(p.delta.type==="text_delta")requireWire(typeof p.delta.text==="string");
   if(p.delta.type==="citations_delta")requireWire(record(p.delta.citation));
   if(p.delta.type==="thinking_delta")requireWire(typeof p.delta.thinking==="string");
   if(p.delta.type==="signature_delta")requireWire(typeof p.delta.signature==="string");
   if(block==="tool_use"){requireWire(!Object.keys(state.initialInput!).length);state.deltas.push(p.delta.partial_json);}
  }else{
   const state=blocks.get(p.index);
   requireWire(p.type==="content_block_stop"&&state&&blocks.delete(p.index));
   if(state.type==="tool_use"&&state.deltas.length)completeArguments(state.deltas.join(""));
  }
 }
 return stopped&&success(reason)&&blocks.size===0;
}
export function nativeReply(bytes:Buffer,contentType:string,messages:boolean,grants:ReadonlySet<string>){
 const wire=decode(bytes,contentType);
 for(const {event,packet} of wire.frames){
  if(wire.stream)requireWire(identifier(packet.type)&&(!event||event===packet.type));
 }
 const complete=(messages?messageTerminal(wire,grants):responseTerminal(wire,grants))&&wire.framed;
 return {body:complete?encode(wire):undefined,usage:wire.frames.map(({packet:p})=>p.response?.usage??p.message?.usage??p.usage).filter(record)};
}
