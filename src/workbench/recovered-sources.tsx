import { recoveredItems } from "./recovery-items";
import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { accountSignal } from "../domain/account-runtime";
import { loadRuntimeRunOperationInventory, type RuntimeRunOperationInventory } from "../domain/runtime-operation-client";
import { readChatArchiveAccessKey } from "../domain/session-storage";
import { hasReadWebExcerpt, webUrl } from "../domain/web-preview";
import type { ChatRun } from "../domain/native-chat-client";

export function savedReadings(turn:ChatRun, inventory:RuntimeRunOperationInventory) {
  const pages = new Map<string,{title:string;url:string;excerpt:string}>();
  if (inventory.conversationId !== turn.threadId || inventory.runId !== turn.runId) return [];
  for (const op of inventory.runtimeOperations) {
    const r = op.receipt;
    if (op.runId !== turn.runId || op.accessRunId !== turn.runId || op.turnId !== turn.turnId ||
        op.conversationId !== turn.threadId || op.status === "cancelled" ||
        r?.capability !== "research_web" || r.status === "cancelled" || r.operationId !== op.operationId ||
        r.result?.mode !== "read" || r.result.receiptVersion !== 1 || !Array.isArray(r.result.searches)) continue;
    for (const row of r.result.searches) {
      if (row.kind !== "source-read" || !["done","partial"].includes(row.status) || !Array.isArray(row.hits)) continue;
      const source = webUrl(row.query);
      for (const hit of row.hits) {
        if (!source || webUrl(hit.url)?.href !== source.href || hit.readBy !== "platform" ||
            !["page-excerpt","pdf-excerpt"].includes(hit.stage ?? "") || !hasReadWebExcerpt(hit)) continue;
        pages.set(source.href,{url:source.href,title:typeof hit.title==="string" && !webUrl(hit.title) && hit.title.trim() || source.hostname+source.pathname.replace(/\/$/,""),excerpt:hit.pageExcerpt});
      }
    }
  }
  return [...pages.values()];
}

export function RecoveredSources({turn,prepare}:{turn:ChatRun & {question:string};prepare?:(text:string)=>void}) {
  const [leads,setLeads]=useState<ReturnType<typeof recoveredItems>>([]);
  const [attempt,setAttempt] = useState(0);
  const [pages,setPages] = useState<ReturnType<typeof savedReadings>>();
  const [error,setError] = useState(false);
  const {runId,threadId,turnId} = turn;
  useEffect(()=>{
    if (!attempt) return;
    const control = new AbortController(), signal = AbortSignal.any([control.signal,accountSignal]);
    async function read(){
      const key = await readChatArchiveAccessKey(runId);
      if (!key || signal.aborted) throw Error();
      const inventory = await loadRuntimeRunOperationInventory(threadId,runId,key,signal);
      if (!inventory) throw Error();
      if (!signal.aborted) {setPages(savedReadings({runId,threadId,turnId},inventory));setLeads(recoveredItems({runId,threadId,turnId},inventory));}
    }
    void read().catch(()=>{if(!signal.aborted)setError(true)});
    return ()=>control.abort();
  },[attempt,runId,threadId,turnId]);
  if(!attempt || error)return <button type="button" onClick={()=>{setError(false);setAttempt(n=>n+1)}}>
    <BookOpen size={14} aria-hidden="true" />{error?"未能读取，重试来源":"查看已读来源和目录"}</button>;
  if(!pages)return <span role="status">正在核对本轮原文…</span>;
  if(!pages.length&&!leads.length)return <span role="status">本轮没有可核对的原文或目录线索。</span>;
  return <div className="oe-recovered-sources">
    {leads.map(({url,title,excerpt},i)=>{
      const question=turn.question+"\n请核实这条目录线索的适用条件和获取方式，未读取原件时请说明。\n"+url;
      return <details key={"catalogue-"+i}><summary>{title}</summary>
        <p>{excerpt}</p><a href={url} rel="noreferrer noopener" target="_blank">打开来源</a>
        <button type="button" disabled={!prepare||question.length>4000} onClick={()=>prepare?.(question)}>用此线索继续起草</button>
      </details>;
    })}
    {pages.map(({url,title,excerpt})=>{
      const question=turn.question+"\n请重新核对以下已读来源后继续整理，区分原文和推断。\n"+url;
      return <details key={url}><summary>{title}</summary>
        <p>{excerpt}</p><a href={url} rel="noreferrer noopener" target="_blank">打开原文</a>
        <button type="button" disabled={!prepare || question.length>4000}
          onClick={()=>prepare?.(question)}>用此来源继续起草</button>
      </details>;
    })}
  </div>;
}
