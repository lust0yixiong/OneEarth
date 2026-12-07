import {sameOriginRequest} from "../domain/same-origin-request";
import {readResearchPdf,saveResearchPdf} from "../domain/session-storage";
import {useState} from "react";
import {ListChecks,Download,ArrowRight,MapPin,ChevronRight,CircleAlert,CircleCheck} from "lucide-react";
import {CopyButton} from "./RunDetails";
import type {AnswerReference,Message} from "../domain/types";
import {answerWebChannelReceipts,doiFor} from "../domain/answer-sources";
import {answerLimitations} from "../domain/answer-limitations";
import {answerDeliveryLabel} from "../domain/research-delivery";
export function AnswerFooter({message:m,question,refs,sourceCount,open,openWeb,locate}:{message:Message;question:string;refs:AnswerReference[];sourceCount:number;open:()=>void;openWeb:()=>void;locate?:()=>void}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const completionLabel=m.taskLifecycle?.runtimePhase?.phase==="cancelled" ? "已取消" : m.answerDelivery ? "" : "完成";
  const name=(question || "OneEarth").slice(0,52).replace(/[\\/:*?"<>|]/g,"")+" · 研究记录.pdf";
  const notes=m.answerNotes;
  const receipts=answerWebChannelReceipts(m);
  const webFailed=receipts.some(({channel})=>channel.status==="failed"||channel.status==="partial");
  const webComplete=receipts.some(({channel})=>channel.status==="done");
  const savedLimitation=notes?.limitation ?? "";
  const limitation=answerLimitations(savedLimitation);
  const pdfCacheId=limitation===savedLimitation ? m.id : m.id+"/scope";
  const referenceLines=refs.map(ref=>ref.title+" · "+(ref.kind==="web"?ref.url:doiFor(ref.id)||ref.source));
  const record={question,answer:[m.text,notes?.followUp,...(m.research?.rows||[]).map(r=>r.name+"："+r.detail)].filter(Boolean).join("\n\n"),limitation,references:referenceLines,finished:m.time};
  async function download() {
    if(busy)return;
    setBusy(true);setError("");
    try {
      let pdf=await readResearchPdf(pdfCacheId).catch(()=>undefined);
      if(!pdf){
        const response=await sameOriginRequest("/api/research-record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(record)});
        if(!response.ok || !response.headers.get("content-type")?.includes("application/pdf"))throw Error();
        pdf=await response.blob();
        await saveResearchPdf(pdfCacheId,pdf).catch(()=>{});
      }
      const url=URL.createObjectURL(pdf),a=document.createElement("a");
      a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    } catch {setError("研究记录生成失败，请重新下载。");} finally {setBusy(false);}
  }
  return <footer className="oe-answer-footer">
    {error && <small role="alert">{error}</small>}
    <div className="answer-primary-actions">
      {(sourceCount>0 || receipts.length>0) && <button className="oe-sources-all" onClick={open}>
        <ListChecks size={15} aria-hidden="true"/>来源与依据<ArrowRight size={15} aria-hidden="true"/>
      </button>}
      {locate&&<button type="button" className="answer-locate" onClick={locate}><MapPin size={15} aria-hidden="true"/>定位研究范围</button>}
    </div>
    {(webFailed||webComplete)&&<div className="answer-channel-status" data-warning={webFailed}>
      {webFailed?<CircleAlert size={17}/>:<CircleCheck size={17}/>}
      <strong>{m.answerDelivery?answerDeliveryLabel(m.answerDelivery):
        webFailed?"已回答，网页检索有未完成项":"已回答，网页检索已完成"}</strong>
      <button type="button" onClick={openWeb}>查看检索回执</button>
    </div>}
    <details className="answer-record">
      <summary><ChevronRight size={15} aria-hidden="true"/>查看研究记录</summary>
      <div className="oe-meta">
      <button className="oe-record" title="导出为 PDF" disabled={busy} onClick={download}><Download size={13}/>{busy?"正在导出…":"导出研究记录"}</button>
      <CopyButton text={[record.answer,record.limitation,...referenceLines.map((s,i)=>(i+1)+". "+s)].filter(Boolean).join("\n\n")} label="复制回答"/>
      <time dateTime={new Date(m.time).toISOString()} title={new Date(m.time).toLocaleString("zh-CN")}>
        {new Date(m.time).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"})} {completionLabel}
      </time>
      </div>
    </details>
  </footer>;
}
