import {useEffect, useState} from "react";
import {SlidersHorizontal} from "lucide-react";
import {
  chatModelChoiceKey, type ChatExecutorId,
} from "../domain/chat-executor-selection";
import {readChatModel, readSavedChatExecutorSelection, rememberedModel, saveChatModel} from "../domain/chat-model";
import {
  runtimeActionLabels, runtimeExecutorProfileForConfig, runtimeExecutorProfileForSelection,
  runtimeExecutorCatalog, runtimeInputLabels, type RuntimeExecutorCatalog,
} from "../domain/runtime-executor-client";

export function RuntimeExecutorSettings(){
  const [catalog,setCatalog]=useState<RuntimeExecutorCatalog>({executors:[],models:[],profiles:[]});
  const [executor,setExecutor]=useState<ChatExecutorId|"">("");
  const [model,setModel]=useState("");
  const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [attempt,setAttempt]=useState(0);

  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError("");setCatalog({executors:[],models:[],profiles:[]});setExecutor("");setModel("");
    runtimeExecutorCatalog(controller.signal).then(result=>{
      const rows=result.profiles;
      if(controller.signal.aborted)return;
      const saved=readSavedChatExecutorSelection();
      const profile=saved?runtimeExecutorProfileForSelection(rows,saved):runtimeExecutorProfileForConfig(rows,readChatModel());
      const selection=saved??profile?.selection;
      setCatalog(result);
      if(selection){
        if(result.executors.some(row=>row.id===selection.executorId))setExecutor(selection.executorId);
        const modelKey=chatModelChoiceKey(selection);
        if(result.models.some(row=>chatModelChoiceKey(row)===modelKey))setModel(modelKey);
      }
    }).catch(err=>{
      if(!controller.signal.aborted)setError(err instanceof Error?err.message:"无法读取执行器与模型。");
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[attempt]);

  const {executors,models,profiles}=catalog;
  const profilesForExecutor=profiles.filter(item=>item.selection.executorId===executor);
  const profile=profilesForExecutor.find(item=>chatModelChoiceKey(item.selection)===model);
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
        const next=executors.find(row=>row.id===event.target.value)?.id??"";
        setExecutor(next);setNotice("");
      }}>
        <option value="">{loading?"正在读取执行器…":"请选择执行器"}</option>
        {executors.map(({id,label})=><option key={id} value={id}>
          {label}{profiles.some(item=>item.selection.executorId===id&&item.availability.state==="available")?"":"（不可用）"}
        </option>)}
      </select></label>
      <label>模型<select value={model} disabled={loading||!models.length} onChange={event=>{setModel(event.target.value);setNotice("");}}>
        <option value="">请选择模型</option>
        {models.map(item=>{
          const id=chatModelChoiceKey(item);
          const compatibility=profilesForExecutor.find(row=>chatModelChoiceKey(row.selection)===id);
          const suffix=!executor?"":!compatibility?"（不兼容）":compatibility.availability.state==="available"?"":"（不可用）";
          return <option key={id} value={id}>{item.modelId} · {item.serviceLabel}{suffix}</option>;
        })}
      </select></label>
      {!loading&&!error&&!executor&&<small role="status">请分别选择执行器与模型。</small>}
      {!loading&&executor&&model&&!profile&&<small role="status">该执行器与模型的协议或能力不兼容。</small>}
      {!loading&&executor&&!profilesForExecutor.length&&<small role="status">当前部署尚未配置适合此执行器的模型。</small>}
      {!profile&&!model&&profilesForExecutor.length>0&&profilesForExecutor.every(item=>item.availability.state!=="available")&&
        <small role="status">{profilesForExecutor[0].availability.reason??"此执行器当前没有可用模型。"}</small>}
      {profile&&<div className="runtime-executor-capabilities">
        <p role="status">{available?"当前可用":profile.availability.state==="unsupported"?"当前不支持":"当前不可用"}{profile.availability.reason?"："+profile.availability.reason:""}</p>
        <details><summary>查看能力</summary>
          <small>支持动作：{profile.capabilities.map(value=>runtimeActionLabels[value]??value).join("、")||"无"}</small>
          <small>支持输入：{profile.inputKinds.map(value=>runtimeInputLabels[value]??value).join("、")||"无"}</small>
        </details>
      </div>}
      {error&&<p role="alert">{error}</p>}
      {error&&!executors.length&&<button type="button" disabled={loading} onClick={()=>setAttempt(value=>value+1)}>重新读取</button>}
      <button type="submit" className="settings-save" disabled={loading||!available}>保存设置</button>
      <small>设置用于新轮。进行中的任务和补答沿用原轮配置。</small>
      {notice&&<p role="status">{notice}</p>}
    </form>
  </section>;
}
