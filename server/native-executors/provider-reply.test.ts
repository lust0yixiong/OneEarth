import test from "node:test";
import assert from "node:assert/strict";
import {nativeReply,confirmedChatWire,grantKey} from "./provider-reply";

const grants=new Set([grantKey("oneearth","clarify"),grantKey(undefined,"clarify")]);
const stream=(...packets:object[])=>Buffer.from(packets.map(packet=>"data:"+JSON.stringify(packet)+"\r\n\r\n").join(""));
const call={type:"function_call",id:"item-1",call_id:"call-1",namespace:"oneearth",name:"clarify",arguments:'{"message":"question"}'};
const end=(items:object[])=>({type:"response.completed",response:{id:"original",object:"response",status:"completed",output:items}});
const position={output_index:0,item_id:call.id};
const added={type:"response.output_item.added",output_index:0,item:{...call,arguments:""}};
const delta={type:"response.function_call_arguments.delta",...position,delta:call.arguments};
const done={type:"response.function_call_arguments.done",...position,arguments:call.arguments};
const parse=(bytes:Buffer)=>nativeReply(bytes,"text/event-stream",false,grants);
test("Responses keeps a granted streamed identity and its complete arguments from add through terminal",()=>{
 const valid=stream(added,delta,done,{type:"response.output_item.done",output_index:0,item:call},end([call]));
 const delivered=parse(valid).body;
 assert.ok(delivered);
 assert.match(delivered.toString(),/response.function_call_arguments.done/u);
 for(const packets of [
  [added,{...delta,item_id:"another"},end([call])],
  [added,delta,{...done,name:"other"},end([call])],
  [added,delta,done,end([{...call,call_id:"another"}])],
  [added,delta,done,end([])],
  [added,{...delta,delta:"{}"},done,end([call])],
  [end([{...call,arguments:"["}])],
  [end([{...call,namespace:"unregistered"}])],
  [end([{type:"web_search_call"}])],
  [{type:"response.web_search_call.completed"},end([])],
 ])assert.throws(()=>parse(stream(...packets)));
});
test("SSE accepts multiline data, pings and CR separators, and rejects ambiguous or unfinished frames",()=>{
 const completed=JSON.stringify(end([]));
 const records=[": ping","","event:ping",'data:{"type":"ping"}',"","event:response.completed",
  'data:{"type":"response.completed",','data:'+completed.slice(completed.indexOf('"response":')),"","data:[DONE]","",""];
 const reply=parse(Buffer.from(records.join("\r"))).body!.toString();
 assert.match(reply,/event: ping/u);assert.match(reply,/data: \[DONE\]/u);
 assert.throws(()=>parse(Buffer.from('event:error\ndata:'+completed+'\n\n')));
 assert.throws(()=>parse(Buffer.from('data:[DONE]\n\ndata:'+completed+'\n\n')));
 assert.equal(parse(Buffer.from('data:'+completed+'\n')).body,undefined);
 assert.throws(()=>parse(Buffer.from('data:{\n\ndata:'+completed+'\n\n')));
});
test("Messages tool input deltas require a granted open block and complete input",()=>{
 const start={type:"message_start",message:{id:"msg_fixture",role:"assistant",type:"message",content:[],stop_reason:null}};
 const block={type:"content_block_start",index:0,content_block:{type:"tool_use",id:"call",name:"clarify",input:{}}};
 const json={type:"content_block_delta",index:0,delta:{type:"input_json_delta",partial_json:"{}"}};
 const close={type:"content_block_stop",index:0},stop={type:"message_delta",delta:{stop_reason:"tool_use"}},end={type:"message_stop"};
 const read=(...packets:object[])=>nativeReply(stream(...packets),"text/event-stream",true,grants).body;
 assert.ok(read(start,block,json,close,stop,end));
 assert.throws(()=>read(start,block,{...json,index:1},close,stop,end));
 assert.throws(()=>read(start,{...block,content_block:{...block.content_block,type:"server_tool_use"}},close,stop,end));
 assert.throws(()=>read(start,block,{...json,delta:{...json.delta,partial_json:"{"}},close,stop,end));
 assert.equal(read(start,block,json,close,stop),undefined);
});
test("Chat conversion requires a witnessed terminal before optional usage and DONE",()=>{
 const chunk={choices:[{index:0,delta:{content:"ok"},finish_reason:null}]};
 const finished={choices:[{index:0,delta:{},finish_reason:"stop"}]};
 const done=Buffer.from("data:[DONE]\n\n");
 const valid=Buffer.concat([stream(chunk,finished,{choices:[],usage:{completion_tokens:1}}),done]);
 assert.ok(confirmedChatWire(valid,"text/event-stream"));
 assert.throws(()=>confirmedChatWire(Buffer.concat([stream(chunk),done]),"text/event-stream"));
 assert.throws(()=>confirmedChatWire(stream(finished,chunk),"text/event-stream"));
 assert.throws(()=>confirmedChatWire(Buffer.from(JSON.stringify(chunk)),"application/json"));
});
test("Chat conversion requires original tool identities and arguments, preserving valid fragments",()=>{
 const tool={id:"original-call",type:"function",function:{name:"oneearth__clarify",arguments:'{"message":"question"}'}};
 const json=(value:unknown)=>Buffer.from(JSON.stringify({choices:[{message:{role:"assistant",tool_calls:[value]},finish_reason:"tool_calls"}]}));
 assert.ok(confirmedChatWire(json(tool),"application/json"));
 for(const value of [{...tool,id:undefined},{...tool,type:undefined},{...tool,type:"local_shell"},
  {...tool,function:{name:tool.function.name}},{...tool,function:{name:tool.function.name,arguments:"[]"}},
  {...tool,function:{arguments:"{}"}}])assert.throws(()=>confirmedChatWire(json(value),"application/json"));
 const chunk=(call:unknown,finish_reason:string|null=null)=>({choices:[{index:0,delta:{tool_calls:[call]},finish_reason}]});
 const valid=stream(
  chunk({index:0,id:"original-",type:"function"}),
  chunk({index:0,id:"call",function:{name:"oneearth__",arguments:'{"message":'}}),
  chunk({index:0,function:{name:"clarify",arguments:'"question"}'}}),
  {choices:[{index:0,delta:{},finish_reason:"tool_calls"}]},
 );
 const normalized=confirmedChatWire(valid,"text/event-stream").toString();
 assert.match(normalized,/"id":"original-call"/u);assert.match(normalized,/"name":"oneearth__clarify"/u);
 assert.throws(()=>confirmedChatWire(stream(chunk({index:0,type:"function",function:{name:"clarify",arguments:"{}"}},"tool_calls")),"text/event-stream"));
 assert.throws(()=>confirmedChatWire(stream(chunk({index:0,...tool},"stop")),"text/event-stream"));
});
test("native text requires well-formed fields and the final message matches streamed text",()=>{
 const reasoning={type:"reasoning",id:"reasoning-1",summary:[],encrypted_content:null};
 assert.ok(parse(stream({type:"response.output_item.added",output_index:0,item:reasoning},end([reasoning]))).body);
 assert.ok(nativeReply(Buffer.from(JSON.stringify({object:"response",status:"completed",output:[reasoning]})),"application/json",false,grants).body);
 const item={type:"message",id:"message-1",role:"assistant",content:[{type:"output_text",text:"actual"}]};
 const position={output_index:0,item_id:item.id,content_index:0};
 const packets=[{type:"response.output_item.added",output_index:0,item:{...item,content:[]}},
  {type:"response.content_part.added",...position,part:{type:"output_text",text:""}},
  {type:"response.output_text.delta",...position,delta:"actual"},
  {type:"response.output_text.done",...position,text:"actual"}];
 assert.ok(parse(stream(...packets,end([item]))).body);
 assert.throws(()=>parse(stream(...packets,end([{...item,content:[{type:"output_text",text:"different"}]}]))));
 assert.throws(()=>parse(stream(...packets.slice(0,2),{...packets[2],delta:{}},end([item]))));
 assert.throws(()=>parse(stream(...packets.slice(0,2),{...packets[2],item_id:"foreign"},end([item]))));
 assert.throws(()=>parse(stream(end([{...item,content:[{type:"output_text",text:{}}]}]))));
 assert.throws(()=>parse(stream(end([{...item,role:"user"}]))));
 const start={type:"message_start",message:{id:"msg",role:"assistant",type:"message",stop_reason:null}};
 const block={type:"content_block_start",index:0,content_block:{type:"text",text:""}};
 assert.throws(()=>nativeReply(stream(start,block,{type:"content_block_delta",index:0,delta:{type:"text_delta",text:{}}}),"text/event-stream",true,grants));
});
