import http from "node:http";
import https from "node:https";
import {lookup} from "node:dns";
import {BlockList,isIP} from "node:net";
import {Readable} from "node:stream";
import {isSecureProviderUrl,isLoopbackProviderBaseUrl} from "../vendor/open-science-providers/transport/url-security";
import {normalizeMessagesRootUrl,appendChatCompletionsPath} from "../vendor/open-science-providers/protocols/endpoints";
import {createResponsesAdapter} from "../vendor/open-science-providers/responses/adapter";
import type {ModelApiFormat,ModelProfileDraft} from "../src/domain/user-model-profile";
import {AgUiInputError} from "./ag-ui-input";

const privateAddresses=new BlockList();
for(const [address,mask] of [["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
 ["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],
 ["203.0.113.0",24],["224.0.0.0",3]] as const)privateAddresses.addSubnet(address,mask);
const globalV6=new BlockList();
globalV6.addSubnet("2000::",3,"ipv6");
privateAddresses.addSubnet("2001::",23,"ipv6");
privateAddresses.addSubnet("2001:db8::",32,"ipv6");
privateAddresses.addSubnet("2002::",16,"ipv6");

function publicAddress(address:string){
 const family=isIP(address);
 return family===4?!privateAddresses.check(address):
  family===6&&globalV6.check(address,"ipv6")&&!privateAddresses.check(address,"ipv6");
}
const publicLookup:typeof lookup=((host:string,options:{family?:number;all?:boolean},callback:(...args:any[])=>void)=>{
 lookup(host,{all:true,verbatim:true,family:options.family??0},(error,addresses)=>{
  if(error)return callback(error);
  if(!addresses.length||addresses.some(row=>!publicAddress(row.address)))
   return callback(Object.assign(Error("Model address is not public."),{code:"MODEL_ADDRESS_BLOCKED"}));
  return options.all?callback(null,addresses):callback(null,addresses[0].address,addresses[0].family);
 });
}) as typeof lookup;

export function modelEndpointFromBase(base:string,protocol:ModelApiFormat):URL {
 if(protocol==="messages")return new URL(normalizeMessagesRootUrl(base)+"/v1/messages");
 const url=new URL(base),clean=url.pathname.replace(/\/+$/u,"");
 if(protocol==="chat-completions")return clean.endsWith("/chat/completions")?url:new URL(appendChatCompletionsPath(base));
 if(!clean.endsWith("/responses"))url.pathname=clean+"/responses";
 return url;
}

export function modelConnectionPolicy(draft:ModelProfileDraft,token:string|undefined,approvedLocal:boolean){
 const url=new URL(draft.baseUrl),loopback=isLoopbackProviderBaseUrl(url.href);
 if(!isSecureProviderUrl(url))throw new AgUiInputError("远程模型服务必须使用 HTTPS。",400,"MODEL_URL_SCHEME");
 if(loopback&&!approvedLocal)throw new AgUiInputError("此回环地址尚未登记为 OneEarth 模型服务。",422,"MODEL_LOCAL_SERVICE_UNAPPROVED");
 const host=url.hostname.replace(/^\[|\]$/gu,"");
 if(!loopback&&((isIP(host)&&!publicAddress(host))||host.endsWith(".local")||!host.includes(".")&&!host.includes(":")))
  throw new AgUiInputError("请输入模型服务的公网地址。",422,"MODEL_ADDRESS_BLOCKED");
 if(!loopback&&!token)throw new AgUiInputError("远程模型服务需要填写 API Key。",400,"MODEL_KEY_REQUIRED");
 return loopback;
}

export function configuredProviderRequest(target:URL,options:http.RequestOptions,personal:boolean,allowedLocal:boolean,callback:(reply:http.IncomingMessage)=>void,onTransportEntered?:()=>void){
 const transport=target.protocol==="https:"?https.request:http.request;
 if(personal&&!allowedLocal&&target.protocol!=="https:")throw Error("Remote model address must be HTTPS.");
 onTransportEntered?.();
 return transport(target,{...options,...(personal&&!allowedLocal?{lookup:publicLookup}:{})},callback);
}

export async function providerProbe(draft:ModelProfileDraft,token:string|undefined,allowedLocal:boolean,bridge=false){
 const url=modelEndpointFromBase(draft.baseUrl,draft.protocol),signal=AbortSignal.timeout(12000);
 const headers:Record<string,string>={"content-type":"application/json",accept:"application/json"};
 if(draft.protocol==="messages"){
  headers["anthropic-version"]="2023-06-01";
  if(token)headers.authorization="Bearer "+token;
 }else if(token)headers.authorization="Bearer "+token;
 const prompt="Reply with OK.",message={role:"user",content:prompt};
 const adapter=bridge?createResponsesAdapter():undefined;
 const probeTool={type:"function",name:"oneearth_connection_probe",description:"Verify this connection can call a function.",
  parameters:{type:"object",properties:{ok:{type:"boolean"}},required:["ok"],additionalProperties:false}};
 try{
 const turn=adapter?.prepare({model:draft.modelId,body:{model:draft.modelId,input:prompt,stream:false,max_output_tokens:60,
  tools:[probeTool],tool_choice:{type:"function",name:probeTool.name}}});
 const wire=JSON.stringify(turn?.request??{model:draft.modelId,...(draft.protocol==="responses"?{input:prompt,max_output_tokens:40}:{messages:[message],max_tokens:40})});
  const res=await new Promise<http.IncomingMessage>((resolve,reject)=>{
   const req=configuredProviderRequest(url,{method:"POST",headers,signal},true,allowedLocal,resolve);
   req.once("error",reject);req.end(wire);
  });
  const status=res.statusCode??502;
  if(status!==200){
   res.destroy();
   const reason=status===401||status===403?"鉴权失败，请检查 API Key。":status===404?"该接口或模型 ID 未找到。":
    status===429?"模型服务报告额度或频率限制。":"模型服务返回 HTTP "+status+"。";
   throw new AgUiInputError(reason,422,"MODEL_PROBE_HTTP");
  }
  const chunks:Buffer[]=[];let bytes=0;
  for await(const part of res){if((bytes+=part.length)>262144)throw Error("Model probe response too large.");chunks.push(part);}
  const body=Buffer.concat(chunks);
  const value=turn?await (await turn.convert(new Response(body))).json():JSON.parse(body.toString());
  if(turn&&!value?.output?.some((item:{type?:string;name?:string})=>item.type==="function_call"&&item.name===probeTool.name))
   throw new AgUiInputError("服务收到了请求，但未完成 Codex 桥接所需的函数调用。",422,"MODEL_PROBE_TOOL_CALL");
  if(value?.error||!(draft.protocol==="responses"||turn?value?.output?.length>0:draft.protocol==="messages"?value?.content?.length>0:value?.choices?.length>0))
   throw new AgUiInputError("服务返回的响应与所选 API 格式不一致。",422,"MODEL_PROBE_PROTOCOL");
 }catch(error){
  if(error instanceof AgUiInputError)throw error;
  const code=(error as NodeJS.ErrnoException).code;
  throw new AgUiInputError(code==="MODEL_ADDRESS_BLOCKED"?"模型域名解析到了非公网地址。":
   signal.aborted?"模型服务连接超时。":"无法完成模型连接测试，请检查 Base URL 和 API 格式。",422,"MODEL_PROBE_NETWORK");
 }finally{adapter?.dispose();}
}
