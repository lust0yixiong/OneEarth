import {useEffect, useState} from "react";
import {SlidersHorizontal} from "lucide-react";
import {
  chatExecutorLabels, chatModelChoiceKey, chatModelServiceLabels, type ChatExecutorId,
} from "../domain/chat-executor-selection";
import {readChatModel, readSavedChatExecutorSelection, rememberedModel, saveChatModel} from "../domain/chat-model";
import {
  runtimeActionLabels, runtimeExecutorProfileForConfig, runtimeExecutorProfileForSelection,
  runtimeExecutorProfiles, runtimeInputLabels,
} from "../domain/runtime-executor-client";
import type {RuntimeExecutorProfile} from "../domain/runtime-executor-capabilities";

export function RuntimeExecutorSettings(){
  const [profiles,setProfiles]=useState<RuntimeExecutorProfile[]>([]);
  const [executor,setExecutor]=useState<ChatExecutorId|"">("");
  const [model,setModel]=useState("");
  const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [attempt,setAttempt]=useState(0);

  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError("");setProfiles([]);setExecutor("");setModel("");
    runtimeExecutorProfiles(controller.signal).then(rows=>{
      if(controller.signal.aborted)return;
      const saved=readSavedChatExecutorSelection();
      const profile=saved?runtimeExecutorProfileForSelection(rows,saved):runtimeExecutorProfileForConfig(rows,readChatModel());
      setProfiles(rows);
      if(profile){setExecutor(profile.selection.executorId);setModel(chatModelChoiceKey(profile.selection));}
    }).catch(err=>{
      if(!controller.signal.aborted)setError(err instanceof Error?err.message:"无法读取执行器与模型。");
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[attempt]);

  const executors=[...new Set(profiles.map(item=>item.selection.executorId))];
  const models=profiles.filter(item=>item.selection.executorId===executor);
  const profile=models.find(item=>chatModelChoiceKey(item.selection)===model);
  const available=profile?.availability.state==="available";

  return <section className="runtime-executor-settings" aria-labelledby="runtime-executor-heading">
    <h2 id="runtime-executor-heading"><SlidersHorizontal size={19}/>模型与执行器</h2>
    <form onSubmit={event=>{
      event.preventDefault();
      if(!profile||!available)return;
      try{
        saveChatModel(profile.config,{codex:rememberedModel("codex"),claude:rememberedModel("claude"),[profile.config.executor]:profile.config.model},profile.selection);
        setError("");setNotice("已保存，下一次新对话轮次使用此设置。");
      }catch{setError("浏览器未能保存设置，请检查本地存储权限。");}
    }}>
      <label>执行器<select value={executor} disabled={loading||!executors.length} onChange={event=>{
        const next=executors.find(id=>id===event.target.value)??"";
        setExecutor(next);setModel("");setNotice("");
      }}>
        <option value="">{loading?"正在读取执行器…":"请选择执行器"}</option>
        {executors.map(id=><option key={id} value={id}>
          {chatExecutorLabels[id]}{profiles.some(item=>item.selection.executorId===id&&item.availability.state==="available")?"":"（不可用）"}
        </option>)}
      </select></label>
      <label>模型<select value={model} disabled={loading||!models.length} onChange={event=>{setModel(event.target.value);setNotice("");}}>
        <option value="">{executor?"请选择模型":"请先选择执行器"}</option>
        {models.map(item=><option key={item.id} value={chatModelChoiceKey(item.selection)}>
          {item.selection.modelId} · {chatModelServiceLabels[item.selection.modelServiceId]}{item.availability.state==="available"?"":"（不可用）"}
        </option>)}
      </select></label>
      {!loading&&!error&&!executor&&<small role="status">当前配置未匹配已注册的执行器和模型，请重新选择。</small>}
      {!profile&&executor&&models.length>0&&models.every(item=>item.availability.state!=="available")&&
        <small role="status">{models[0].availability.reason??"此执行器当前没有可用模型。"}</small>}
      {profile&&<div className="runtime-executor-capabilities">
        <p role="status">{available?"当前可用":profile.availability.state==="unsupported"?"当前不支持":"当前不可用"}{profile.availability.reason?"："+profile.availability.reason:""}</p>
        <details><summary>查看能力</summary>
          <small>支持动作：{profile.capabilities.map(value=>runtimeActionLabels[value]??value).join("、")||"无"}</small>
          <small>支持输入：{profile.inputKinds.map(value=>runtimeInputLabels[value]??value).join("、")||"无"}</small>
        </details>
      </div>}
      {error&&<p role="alert">{error}</p>}
      {error&&!profiles.length&&<button type="button" disabled={loading} onClick={()=>setAttempt(value=>value+1)}>重新读取</button>}
      <button type="submit" className="settings-save" disabled={loading||!available}>保存设置</button>
      <small>设置用于新轮。进行中的任务和补答沿用原轮配置。</small>
      {notice&&<p role="status">{notice}</p>}
    </form>
  </section>;
}
