import {useEffect,useState} from "react";
import {SlidersHorizontal} from "lucide-react";
import {readChatModel,rememberedModel,saveChatModel} from "../domain/chat-model";
import {runtimeExecutorProfiles,runtimeExecutorProfileForConfig,runtimeActionLabels,runtimeInputLabels} from "../domain/runtime-executor-client";
import type {RuntimeExecutorProfile} from "../domain/runtime-executor-capabilities";

export function RuntimeExecutorSettings(){
 const [profiles,setProfiles]=useState<RuntimeExecutorProfile[]>([]),[selected,setSelected]=useState("");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError("");setProfiles([]);setSelected("");
  runtimeExecutorProfiles(controller.signal).then(rows=>{
   if(controller.signal.aborted)return;setProfiles(rows);setSelected(runtimeExecutorProfileForConfig(rows,readChatModel())?.id??"");
  }).catch(err=>{if(!controller.signal.aborted)setError(err instanceof Error?err.message:"无法读取执行器组合。");})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[attempt]);
 const profile=profiles.find(item=>item.id===selected);
 const available=profile?.availability.state==="available";
 return <section aria-labelledby="runtime-executor-heading"><h2 id="runtime-executor-heading"><SlidersHorizontal size={19}/>模型与执行器</h2>
  <form onSubmit={event=>{
   event.preventDefault();if(!profile||!available)return;
   try{saveChatModel(profile.config,{codex:rememberedModel("codex"),claude:rememberedModel("claude"),[profile.config.executor]:profile.config.model});setError("");setNotice("已保存，后续新轮使用 "+profile.label+"。进行中的原轮与人工补答沿用原组合。");}
   catch{setError("浏览器未能保存设置，请检查本地存储权限。");}
  }}>
   <label>Chat 执行组合<select aria-label="Chat 执行组合" value={selected} disabled={loading} onChange={event=>{setSelected(event.target.value);setNotice("");}}>
    <option value="">{loading?"正在读取组合…":"请选择已注册组合"}</option>
    {profiles.map(item=><option key={item.id} value={item.id}>{item.label}{item.availability.state!=="available"?"（"+(item.availability.state==="unsupported"?"不支持":"不可用")+"）":""}</option>)}
   </select></label>
   {!loading&&!selected&&<small role="status">当前保存的配置未匹配已注册组合，请重新选择。</small>}
   {profile&&<div className="runtime-executor-capabilities" aria-live="polite">
    <p>{profile.label} · {profile.config.model}</p>
    <p role="status">{available?"当前可用":profile.availability.state==="unsupported"?"当前不支持":"当前不可用"}{profile.availability.reason?"："+profile.availability.reason:""}</p>
    <small>支持动作：{profile.capabilities.map(value=>runtimeActionLabels[value]??value).join("、")||"无"}</small>
    <small>支持输入：{profile.inputKinds.map(value=>runtimeInputLabels[value]??value).join("、")||"无"}</small>
    <small>回执交回原会话；恢复读取应用已保存结果。{profile.stopMode==="local-process-group"?"停止本地执行器进程。":"支持中止当前模型连接。"}</small>
    <small>{profile.usageSource==="cli-observed"?"用量来自本地执行器可观测记录。":"用量以模型响应记录为准。"}</small>
    {profile.testScope&&<small>{profile.testScope}</small>}
   </div>}
   {error&&<p role="alert">{error}</p>}
   <button type="button" disabled={loading} onClick={()=>setAttempt(value=>value+1)}>重新读取组合</button>
   <button type="submit" className="settings-save" disabled={loading||!available}>保存设置</button>
   {notice&&<p role="status">{notice}</p>}
  </form>
 </section>;
}
