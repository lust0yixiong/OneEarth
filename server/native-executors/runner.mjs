import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync,appendFileSync,readdirSync,existsSync,renameSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline";
import {setTimeout as delay} from "node:timers/promises";
import {isDeepStrictEqual} from "node:util";

const lines=createInterface({input:process.stdin}),inbox=lines[Symbol.asyncIterator]();
const emit=value=>process.stdout.write(JSON.stringify(value)+"\n");
const mcpPath=fileURLToPath(new URL("./mcp.mjs",import.meta.url));
let child,command,stopped=false,guardian;
function journal(value){appendFileSync(join(command.directory,"native.ndjson"),JSON.stringify({at:Date.now(),...value})+"\n",{mode:0o600});}
function save(name,value){const path=join(command.directory,name),tmp=path+".tmp";writeFileSync(tmp,JSON.stringify(value),{mode:0o600});renameSync(tmp,path);}
async function waitFor(read,label){const until=Date.now()+command.timeoutMs;while(Date.now()<until){const value=read();if(value)return value;if(stopped)throw Error("Native executor exited before "+label);await delay(10);}throw Error("Native executor timed out at "+label);}
async function run(){
 const binding=JSON.parse(process.argv[2]);
 const ownerNonce=process.argv[3].slice("--oneearth-native-owner=".length);
 command=JSON.parse((await inbox.next()).value);
 const expectedEndpoint="http://127.0.0.1:"+binding.port+(binding.kind==="codex"?"/v1":"");
 if(command.kind!==binding.kind||command.directory!==binding.directory||command.runDirectory!==binding.runDirectory||
    command.binary!==binding.configured||command.endpoint!==expectedEndpoint||command.ownerNonce!==ownerNonce||
    command.parentPid!==binding.parentPid||!Number.isSafeInteger(command.timeoutMs)||command.timeoutMs<1||command.timeoutMs>60000)
  throw Error("Native command does not match its supervisor binding.");
 command.binary=binding.binary;
 let lastHeartbeat=performance.now();
 guardian=setInterval(()=>{
  if(process.ppid!==binding.parentPid||performance.now()-lastHeartbeat>6000){
   try{process.kill(-process.pid,"SIGKILL");}catch{process.exit(1);}
  }
 },500);
 const {kind,directory,runDirectory,binary,model,endpoint,token,tools,input,prior}=command;
 const home=join(runDirectory,"home"),tmp=join(runDirectory,"tmp"),workspace=join(runDirectory,"workspace"),config=join(runDirectory,"config");
 for(const path of [home,tmp,workspace,config])mkdirSync(path,{recursive:true,mode:0o700});
 save("manifest.json",{tools,input,originalReceipts:command.originalReceipts,requireReadback:kind==="claude"&&command.requireReceipts,timeoutMs:command.timeoutMs});
 const env={PATH:"/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",LANG:"en_US.UTF-8",OPENSSL_CONF:"/dev/null",HOME:home,TMPDIR:tmp,XDG_CONFIG_HOME:config,XDG_CACHE_HOME:config};
 let threadId,turnId,rootTurnId,terminal,usage;
 const messages=[],nativeTools=new Map(),pending=new Map(),processed=new Set();
 let nextRpc=0,exitReason,resolveExit;
 const exit=new Promise(resolve=>{resolveExit=resolve;});
 const send=packet=>{journal({direction:"driver-to-native",message:packet});child.stdin.write(JSON.stringify(packet)+"\n");};
 function launch(args,extra){
  child=spawn(binary,args,{cwd:workspace,env:{...env,...extra},stdio:["pipe","pipe","pipe"]});
  journal({event:"spawn",pid:child.pid,kind,model,binary,argv:args,environmentKeys:Object.keys({...env,...extra}).sort()});emit({event:"spawn",pid:child.pid,kind,model});
  child.stdin.on("error",()=>{});
  child.once("error",error=>{exitReason={error:error.message};stopped=true;resolveExit(exitReason);});
  child.once("close",(code,signal)=>{exitReason={code,signal};stopped=true;journal({event:"exit",...exitReason});resolveExit(exitReason);});
  createInterface({input:child.stderr}).on("line",line=>journal({direction:"stderr",line}));
  createInterface({input:child.stdout}).on("line",line=>{
   let packet;try{packet=JSON.parse(line);}catch{return;}
   journal({direction:"native-to-driver",message:packet});messages.push(packet);
   if(kind==="codex"){
    if(packet.id!==undefined&&packet.method)send({id:packet.id,error:{code:-32601,message:"Only explicitly granted OneEarth MCP tools are available."}});
    const p=packet.params;
    if(packet.method==="item/started"&&p.item?.type==="mcpToolCall")nativeTools.set(p.item.id,{name:p.item.tool,args:p.item.arguments,threadId:p.threadId,turnId:p.turnId});
   }else if(packet.type==="assistant"){
    for(const item of packet.message?.content??[])if(item.type==="tool_use")nativeTools.set(item.id,{name:item.name.replace(/^mcp__oneearth__/,""),args:item.input});
   }
  });
 }
 const get=filter=>messages.find(filter);
 async function rpc(method,params){const id=++nextRpc;send({id,method,params});const reply=await waitFor(()=>get(p=>p.id===id&&("result"in p||"error"in p)),method);if(reply.error)throw Error("Native protocol rejected "+method);return reply.result;}
 let pumpError;
 const pump=async()=>{
  for(const name of readdirSync(directory).filter(n=>/^request-\d+\.json$/.test(n)).sort()){
   if(processed.has(name))continue;
   const {key,request}=JSON.parse(readFileSync(join(directory,name),"utf8")),meta=request.params?._meta??{};
   const id=kind==="codex"?meta.callId:meta["claudecode/toolUseId"],actual=nativeTools.get(id);
   if(!actual||!threadId||!turnId)continue;
   if(actual.name!==request.params.name||!isDeepStrictEqual(actual.args,request.params.arguments))throw Error("Native MCP proposal does not match actual executor call.");
   if(kind==="codex"&&(meta.threadId!==threadId||meta["x-codex-turn-metadata"]?.turn_id!==turnId||actual.turnId!==turnId))throw Error("Native MCP session/turn mismatch.");
   processed.add(name);pending.set(key,true);
   emit({proposal:{nativeCallId:id,toolName:actual.name,arguments:actual.args,sessionId:threadId,turnId,rootTurnId},key});
  }
 };
 const interval=setInterval(()=>{void pump().catch(error=>{pumpError=error;child?.kill("SIGKILL");});},10);
 let acknowledgeSession;
 const sessionCheckpoint=async value=>{const persisted=new Promise(resolve=>{acknowledgeSession=resolve;});emit({session:value});await persisted;};
 const acknowledgements=(async()=>{for await(const line of inbox){const ack=JSON.parse(line);if(ack.heartbeat===ownerNonce){lastHeartbeat=performance.now();continue;}if(ack.sessionAcknowledged){if(!acknowledgeSession)throw Error("Unexpected session acknowledgement.");acknowledgeSession();acknowledgeSession=undefined;continue;}if(!pending.has(ack.key))throw Error("Unexpected proposal acknowledgement.");save("response-"+ack.key+".json",ack);pending.delete(ack.key);}})();
 void acknowledgements.catch(error=>{pumpError=error;child?.kill("SIGKILL");});
 try{
  if(kind==="codex"){
   writeFileSync(join(config,"config.toml"),`model = ${JSON.stringify(model)}\nmodel_provider = "oneearth_runtime"\napproval_policy = "never"\nsandbox_mode = "read-only"\nweb_search = "disabled"\ncli_auth_credentials_store = "file"\n[analytics]\nenabled = false\n[features]\nshell_tool = false\nunified_exec = false\nplugins = false\nmulti_agent = false\napps = false\n[model_providers.oneearth_runtime]\nname = "OneEarth controlled native transport"\nbase_url = ${JSON.stringify(endpoint)}\nwire_api = "responses"\nenv_key = "ONEEARTH_NATIVE_TRANSPORT_TOKEN"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\nsupports_websockets = false\n[mcp_servers.oneearth]\ncommand = ${JSON.stringify(process.execPath)}\nargs = ${JSON.stringify(["--openssl-config=/dev/null",mcpPath,directory])}\nstartup_timeout_sec = 10\ntool_timeout_sec = 60\nrequired = true\n`,{mode:0o600});
   launch(["app-server","--listen","stdio://","--strict-config"],{CODEX_HOME:config,ONEEARTH_NATIVE_TRANSPORT_TOKEN:token});
   await rpc("initialize",{clientInfo:{name:"oneearth_runtime",title:"OneEarth runtime native adapter",version:"1"},capabilities:{experimentalApi:true,requestAttestation:false,explicitGatewayOauth:true}});send({method:"initialized"});
   const bindings={model,modelProvider:"oneearth_runtime",cwd:workspace,approvalPolicy:"never",sandbox:"read-only"};
   let thread,turn;
   if(prior){
    ({thread}=await rpc("thread/resume",{threadId:prior.sessionId,...bindings}));
    if(thread.id!==prior.sessionId||thread.status.type==="active"||!thread.turns.some(t=>t.id===prior.turnId&&t.status==="completed"))throw Error("Original Codex session is not safely resumable.");
    threadId=thread.id;rootTurnId=prior.rootTurnId;
    await sessionCheckpoint({sessionId:threadId,parentTurnId:prior.turnId,rootTurnId});
    ({turn}=await rpc("turn/start",{threadId,parentTurnId:prior.turnId,rootTurnId,...(command.humanContinuation?{input:[{type:"text",text:JSON.stringify({oneearthHumanContinuation:input}),text_elements:[]}],clientUserMessageId:command.activeTurnId}:{input:[],toolOutput:{name:"oneearth_receipts",namespace:null,retain:true,output:JSON.stringify({oneearthContinuation:input})}})}));
   }else{
    ({thread}=await rpc("thread/start",{...bindings,ephemeral:false,historyMode:"legacy",experimentalRawEvents:true,baseInstructions:command.instructions}));threadId=thread.id;
    await sessionCheckpoint({sessionId:threadId});
    ({turn}=await rpc("turn/start",{threadId,input:[{type:"text",text:JSON.stringify(input),text_elements:[]}],clientUserMessageId:command.originTurnId}));rootTurnId=turn.rootTurnId??turn.id;
   }
   turnId=turn.id;
   const completed=await waitFor(()=>get(p=>p.method==="turn/completed"&&p.params.turn.id===turnId),"turn completion");
   if(completed.params.turn.status!=="completed"||completed.params.threadId!==threadId)throw Error("Native Codex turn did not complete.");
   terminal=get(p=>p.method==="item/completed"&&p.params.turnId===turnId&&p.params.item.type==="agentMessage")?.params.item.text??"";
   usage=get(p=>p.method==="thread/tokenUsage/updated"&&p.params.threadId===threadId)?.params.tokenUsage;
   child.stdin.end();child.kill("SIGKILL");await exit;
  }else{
   threadId=prior?.sessionId??randomUUID();turnId=randomUUID();rootTurnId=prior?.rootTurnId??turnId;
   await sessionCheckpoint({sessionId:threadId,...(prior?{parentTurnId:prior.turnId,rootTurnId}:{})});
   const configJSON=JSON.stringify({mcpServers:{oneearth:{command:process.execPath,args:["--openssl-config=/dev/null",mcpPath,directory]}}});
   const args=["--bare","--print","--verbose","--input-format","stream-json","--output-format","stream-json","--replay-user-messages","--model",model,"--system-prompt",command.instructions,"--setting-sources","","--settings","{}","--strict-mcp-config","--mcp-config",configJSON,"--tools","","--permission-mode","dontAsk","--allowedTools",...tools.map(t=>"mcp__oneearth__"+t.name),prior?"--resume":"--session-id",threadId];
   launch(args,{CLAUDE_CODE_TMPDIR:tmp,CLAUDE_CONFIG_DIR:config,ANTHROPIC_BASE_URL:endpoint,ANTHROPIC_API_KEY:token,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",DISABLE_TELEMETRY:"1",DISABLE_ERROR_REPORTING:"1",DISABLE_AUTOUPDATER:"1"});
   const text=command.humanContinuation?JSON.stringify({oneearthHumanContinuation:input}):prior?JSON.stringify({oneearthContinuation:{phase:input.phase,callId:command.callId},instruction:"Call read_runtime_receipts to obtain the complete original receipts and authorized context, then decide."}):JSON.stringify(input);
   send({type:"user",message:{role:"user",content:[{type:"text",text}]},session_id:threadId,parent_tool_use_id:null,uuid:turnId});child.stdin.end();
   const result=await waitFor(()=>get(p=>p.type==="result"),"Claude terminal result");const code=await exit;
   if(code.code!==0||result.is_error||result.subtype!=="success"||result.session_id!==threadId)throw Error("Native Claude turn did not complete.");
   if(prior&&command.requireReceipts&&!existsSync(join(directory,"receipts-read.json")))throw Error("Original Claude did not read current receipts.");
   terminal=result.result??"";usage=result.usage;
  }
  if(pumpError)throw pumpError;await pump();if(pending.size)throw Error("Unacknowledged native proposal.");
  emit({result:{text:terminal,sessionId:threadId,turnId,rootTurnId,parentTurnId:prior?.turnId,usage}});
 }finally{clearInterval(interval);child?.kill("SIGKILL");}
}
emit({ready:{pid:process.pid}});
try{await run();}catch(error){emit({error:error.message});process.exitCode=1;}finally{clearInterval(guardian);lines.close();process.stdin.destroy();}
