import {useEffect,useId,useState} from "react";
import {SlidersHorizontal} from "lucide-react";
import {chatModelChoiceKey,type ChatExecutorId} from "../domain/chat-executor-selection";
import {readSavedChatExecutorSelection,rememberedModel,saveChatModel,type ChatModel} from "../domain/chat-model";
import {preferredResearchProfile,runtimeExecutorLabel,runtimeExecutorCatalog,type RuntimeExecutorCatalog} from "../domain/runtime-executor-client";
import {allowsPersonalModelProfiles,localModelProfiles,modelProfileSecureAccessMessage,rememberModelProfile,submitModelProfile} from "../domain/user-model-profile-client";
import {modelCredentialIssue,savedMessagesAuth,type MessagesAuth,readModelProfileDraft,type ModelApiFormat,type ModelLanAccess,type ModelProfileDraft,type SavedModelProfile} from "../domain/user-model-profile";

const emptyDraft:ModelProfileDraft={label:"",baseUrl:"",modelId:"",protocol:"responses"};
const protocolNames:Record<ModelApiFormat,string>={responses:"Responses",messages:"Messages","chat-completions":"Chat Completions"};

function routeIssue(executor:ChatExecutorId,protocol:ModelApiFormat){
 if(executor==="claude"&&protocol!=="messages")return "Claude Code 需要 Messages 接口。";
 if(executor==="codex"&&protocol==="messages")return "Codex 需要 Responses 或 Chat Completions 接口。";
 if(executor==="oneearth"&&protocol!=="responses")return "OneEarth 内置执行器需要 Responses 接口。";
}

export function RuntimeExecutorSettings(){
 const [catalog,setCatalog]=useState<RuntimeExecutorCatalog>({executors:[],models:[],profiles:[]});
 const [executor,setExecutor]=useState<ChatExecutorId>("oneearth");
 const [connection,setConnection]=useState("");
 const [profiles,setProfiles]=useState(localModelProfiles);
 const [draft,setDraft]=useState<ModelProfileDraft|null>(null);
 const [accessHelp,setAccessHelp]=useState(false);
 const accessHelpId=useId();
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [error,setError]=useState(""),[notice,setNotice]=useState("");
 const [attempt,setAttempt]=useState(0);

 useEffect(()=>{
  const controller=new AbortController();
  setLoading(true);setError("");
  runtimeExecutorCatalog(controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   const saved=readSavedChatExecutorSelection()??preferredResearchProfile(result.profiles)?.selection;
   setCatalog(result);
   if(saved){setExecutor(saved.executorId);setConnection(chatModelChoiceKey(saved));}
  }).catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:"无法读取运行时设置。");})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[attempt]);

 const selected=profiles.find(row=>row.id+":"+row.modelId===connection);
 const preset=catalog.profiles.find(row=>row.selection.executorId===executor&&chatModelChoiceKey(row.selection)===connection);
 const personalModelAccess=allowsPersonalModelProfiles();
 const executorStatus=catalog.executors.find(row=>row.id===executor)?.availability;
 const issue=selected?routeIssue(executor,selected.protocol)??modelCredentialIssue(executor,selected.hasKey,true)??
  (executorStatus?.state==="available"?undefined:executorStatus?.reason??
   (executorStatus?"当前执行器不可用。":"当前执行器可用状态尚未确认。")):
  connection&&!preset?"所选模型服务未为当前执行器提供所需接口。":preset?.availability.reason;
 const canApply=selected?personalModelAccess&&!issue:preset?.availability.state==="available";
 const edit=(row:SavedModelProfile)=>setDraft({label:row.label,baseUrl:row.baseUrl,modelId:row.modelId,protocol:row.protocol,lanAccess:row.lanAccess,messagesAuth:row.protocol==="messages"?savedMessagesAuth(row):undefined,previousId:row.id});
 function changeLanAccess(mode:ModelLanAccess,checked:boolean){
  setDraft(current=>current?{...current,lanAccess:checked?mode:undefined}:current);
  setError("");setNotice("");
 }
 async function submitProfile(action:"test"|"save"){
  const value=readModelProfileDraft(draft);
  setError("");setNotice("");
  if(!value){setError("请填写有效的服务名称、Base URL 和模型 ID。");return;}
  setBusy(true);
  try{
   const saved=await submitModelProfile(action,value,executor);
   if(saved){
    const activeId=readSavedChatExecutorSelection()?.modelServiceId;
    setProfiles(rememberModelProfile(saved,activeId===value.previousId?undefined:value.previousId));
    setConnection(saved.id+":"+saved.modelId);
    setDraft(null);setNotice("模型服务已保存。");
   }else setNotice("连接测试通过。");
  }catch(reason){setError(reason instanceof Error?reason.message:"无法配置模型服务。");}
  finally{setBusy(false);}
 }
 function apply(){
  const selection=selected?{executorId:executor,modelServiceId:selected.id,modelId:selected.modelId}:preset?.selection;
  const config:ChatModel|undefined=selected?{executor:executor==="claude"?"claude":"codex",model:selected.modelId,modelServiceId:selected.id,
   adapterId:executor==="oneearth"?"flash-structured":executor==="codex"?"codex-native":"claude-code-native",
   ...(executor==="oneearth"?{}:{provider:"native"})}:preset?.config;
  if(!canApply||!selection||!config)return;
  try {
   saveChatModel(config,{codex:rememberedModel("codex"),claude:rememberedModel("claude"),[config.executor]:config.model},selection);
   setError("");setNotice("已应用到下一次新对话。");
  }catch{setError("浏览器未能保存设置。");}
 }

 return <section className="runtime-executor-settings" aria-labelledby="runtime-executor-heading">
  <h2 id="runtime-executor-heading"><SlidersHorizontal size={19}/>模型与执行器</h2>
  <label>执行器<select value={executor} disabled={loading||busy} onChange={event=>{setExecutor(event.target.value as ChatExecutorId);setNotice("");}}>
   {catalog.executors.map(({id,label})=><option key={id} value={id}>{label}</option>)}
  </select></label>
  <label>模型服务<select value={connection} disabled={loading||busy} onChange={event=>{setConnection(event.target.value);setNotice("");setDraft(null);}}>
   <option value="">选择已配置的连接</option>
   {profiles.map(row=><option key={row.id} disabled={!personalModelAccess} value={row.id+":"+row.modelId}>{row.label} · {row.modelId}</option>)}
   {catalog.models.map(row=><option key={chatModelChoiceKey(row)} value={chatModelChoiceKey(row)}>{row.serviceLabel} · {row.modelId}（部署预设）</option>)}
  </select></label>
  {selected&&<p><code>{selected.baseUrl}</code> · {protocolNames[selected.protocol]}{selected.lanAccess&&` · 局域网 ${selected.lanAccess.toUpperCase()}`}</p>}
  {preset?.effort&&<p>{runtimeExecutorLabel(preset)}</p>}
  {issue&&<p role="status">{issue}</p>}
  <div className="provider-settings-buttons">
   <button type="button" disabled={busy} aria-expanded={personalModelAccess?undefined:accessHelp}
    aria-controls={personalModelAccess?undefined:accessHelpId} onClick={()=>{
     if(!personalModelAccess){setAccessHelp(shown=>!shown);return;}
     setDraft({...emptyDraft});setNotice("");setError("");
    }}>添加模型服务</button>
   {selected&&<button type="button" disabled={busy||!personalModelAccess} onClick={()=>{edit(selected);setError("");setNotice("");}}>编辑模型服务</button>}
   <button type="button" className="settings-save" disabled={loading||busy||!canApply} onClick={apply}>应用对话设置</button>
  </div>
  {!personalModelAccess&&<div id={accessHelpId} hidden={!accessHelp} role="status">
   <p>{modelProfileSecureAccessMessage} 请在运行 OneEarth 的电脑上打开 <code>http://127.0.0.1:{location.port||"5474"}/</code>，或使用管理员提供的 HTTPS 地址。</p>
   <p>当前局域网 HTTP 页面可使用部署预设。</p>
  </div>}
  {personalModelAccess&&draft&&<form aria-label="配置模型服务" onSubmit={event=>{event.preventDefault();void submitProfile("save");}}>
   <label>服务名称<input required maxLength={80} disabled={busy} value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
   <label>Base URL<input required type="url" autoCapitalize="none" spellCheck={false} placeholder="https://gateway.example/v1" disabled={busy} value={draft.baseUrl} onChange={e=>setDraft({...draft,baseUrl:e.target.value,apiKey:""})}/></label>
   <fieldset className="model-lan-access" aria-describedby="model-lan-access-description">
    <legend>局域网连接</legend>
    <label><input type="checkbox" checked={draft.lanAccess==="https"} disabled={busy} onChange={e=>changeLanAccess("https",e.target.checked)}/>允许局域网 HTTPS</label>
    <label><input type="checkbox" checked={draft.lanAccess==="http"} disabled={busy} onChange={e=>changeLanAccess("http",e.target.checked)}/>允许局域网 HTTP</label>
    <small id="model-lan-access-description">Base URL 须由部署管理员登记，开关须与地址协议一致。</small>
    {draft.lanAccess==="http"&&<small role="status">API Key 和模型请求将以明文发送，请仅用于可信网络内的服务。</small>}
   </fieldset>
   <label>API 格式<select disabled={busy} value={draft.protocol} onChange={e=>setDraft({...draft,protocol:e.target.value as ModelApiFormat,messagesAuth:undefined,apiKey:""})}>
    {Object.entries(protocolNames).map(([id,name])=><option value={id} key={id}>{name}</option>)}
   </select></label>
   {draft.protocol==="messages"&&<label>鉴权方式<select disabled={busy} value={draft.messagesAuth??"x-api-key"} onChange={e=>setDraft({...draft,messagesAuth:e.target.value as MessagesAuth})}>
    <option value="x-api-key">Anthropic API Key（x-api-key）</option><option value="bearer">Bearer Token</option>
   </select></label>}
   <label>模型 ID<input required maxLength={100} spellCheck={false} disabled={busy} value={draft.modelId} onChange={e=>setDraft({...draft,modelId:e.target.value})}/></label>
   <label>API Key<input type="password" autoComplete="off" disabled={busy} placeholder={draft.previousId?"留空保留当前地址的密钥":""} value={draft.apiKey??""} onChange={e=>setDraft({...draft,apiKey:e.target.value})}/></label>
   <div className="provider-settings-buttons">
    <button type="button" disabled={busy} onClick={()=>void submitProfile("test")}>测试连接</button>
    <button type="submit" className="settings-save" disabled={busy}>保存模型服务</button>
    <button type="button" disabled={busy} onClick={()=>setDraft(null)}>取消</button>
   </div>
  </form>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {error&&!catalog.executors.length&&<button type="button" disabled={loading} onClick={()=>setAttempt(n=>n+1)}>重新读取</button>}
 </section>;
}
