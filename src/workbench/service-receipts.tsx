import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Clock3, ListChecks, RefreshCw } from "lucide-react";
import type { ResearchRecord } from "../domain/runtime-client";
import { accountSignal } from "../domain/account-runtime";
import { readChatArchiveAccessKey } from "../domain/session-storage";
import { loadRuntimeRunOperationInventory } from "../domain/runtime-operation-client";
import { researchProgressAreas, researchProgressStates } from "../domain/native-agui-research-progress";
import { checkRecordedBatches, evidenceRows, publicText, serviceEvidence } from "./evidence-check";
import { ActionReceipts, EvidenceList, type EvidenceActions } from "./discovery-conversation";
import type { ReadableSourceRecords } from "./saved-evidence";
import "./service-receipts.css";

const states = {done:"完成",partial:"部分完成",failed:"失败",not_requested:"未请求"};
type EvidenceProps = EvidenceActions & {record:ResearchRecord; origins?:ReadableSourceRecords};

export function ServiceReceipts(props: EvidenceProps) {
  return <TurnEvidence key={JSON.stringify([props.record.id,props.record.turnId,props.record.updated])} {...props} />;
}

function TurnEvidence({ record, origins, open, onCurrentPaper }: EvidenceProps) {
  const {batches, itemCount, distinct, receipts, expectedBatches, progress, parent, operations} = useMemo(() => serviceEvidence(record), [record]);
  const rows = useMemo(() => evidenceRows(record, origins), [record,origins]);
  const confirmed = receipts.filter(r=>r.status==="complete").length;
  const [retry,setRetry] = useState(0);
  const [proof,setProof] = useState<{record: ResearchRecord; matched:number; count:number}>();
  useEffect(()=>{
    if (!confirmed) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    const verify = async () => {
      const key=await readChatArchiveAccessKey(record.id);
      if (!key || signal.aborted) return;
      const inventory=await loadRuntimeRunOperationInventory(record.conversationId,record.id,key,signal);
      if (inventory && !signal.aborted) return checkRecordedBatches(record,inventory);
    };
    setProof(undefined);
    void verify().catch(()=>undefined).then(result=>{
      if (!signal.aborted) setProof({record, matched:result?.matched ?? 0, count:result?.count ?? 0});
    });
    return ()=>controller.abort();
  },[record,confirmed,retry]);
  const current = proof?.record === record ? proof : undefined;
  const checked = confirmed > 0 && current?.matched === expectedBatches;
  // The receipt count covers this turn only. Keep older limitations with their saved batch.
  const incomplete = batches.some(batch=>batch.current && (!batch.complete || batch.truncated));
  const showBatchNotes = !accountSignal.aborted && record.result.observationView!=="restricted";
  const hasProcess = !!(batches.length || operations.length || progress?.actions.length || parent);
  const citations = rows.filter(row=>row.citation !== undefined).length;
  return <section className="oe-turn-evidence" aria-label="关联资料">
    <h3>{publicText(record.question) || "本轮研究"}</h3>
    {expectedBatches>0 && <div className="oe-receipt-proof" role="status" data-checked={checked}>
      {checked ? <CheckCircle2 size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />}
      <span>{!current && confirmed ? "正在核对检索回执…" : checked && current ?
        `服务回执已核对 · ${current.matched} 批 · ${current.count} 条次`
        : current?.matched ? `已核对 ${current.matched} / ${expectedBatches} 批回执` : "仅显示归档记录，服务回执暂未核对"}
        {incomplete && " · 资料部分返回"}</span>
      {current && !checked && <button type="button" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={14}/>重试</button>}
    </div>}
    {/* A batch with no selectable items can still explain what the search did not cover. */}
    {!showBatchNotes && expectedBatches>0 && !incomplete && batches.some(batch=>!batch.complete || batch.truncated) &&
      <p className="oe-evidence-note">有资料批次未完整返回。</p>}
    {showBatchNotes && batches.map((batch,index)=>{
      const note=publicText(batch.limitation);
      const savedPartial=!batch.current && (!batch.complete || batch.truncated);
      if (!note && !savedPartial) return null;
      return <p key={batch.operationId} className="oe-evidence-note">
        <strong>{batch.current ? "本轮检索" : "已存批次"} {index+1}</strong>　{note}
        {savedPartial && (note ? " · 本批次结果不完整" : "本批次结果不完整")}
      </p>;
    })}
    {rows.length>0 && <EvidenceList rows={rows} open={open} onCurrentPaper={onCurrentPaper} />}
    {!rows.length && !record.result.answerNotes?.basis && !record.researchRange &&
      <p className="oe-evidence-note">本轮未保存可逐条核对的来源。</p>}
    {rows.length>0 && <p className="oe-evidence-note">{citations>0 ? `引用编号沿用原答复，共 ${citations} 项。` : ""}
      {rows.some(row=>row.status==="仅目录" || row.status==="论文索引") &&
        "检索回执只核对资料清单，原文读取与计算另行核实。"}</p>}
    {hasProcess && <details className="oe-service-receipts">
      <summary><ListChecks size={16} aria-hidden="true" />执行进度记录
        <span>{confirmed ? `资料发现 · 完成 ${confirmed} 次` : operations.length ? `${operations.length} 项操作` : "展开"}</span>
        <ChevronDown size={15} aria-hidden="true"/>
      </summary>
      <section>
        {batches.length>0 && <p>共 {batches.length} 批，{itemCount} 条次，按来源及资料标识去重后 {distinct} 项。</p>}
        {parent && <p>本轮接续了已保存的研究记录。</p>}
        {batches.some(b=>!b.current) && <p>已存批次可能来自上轮，只有与本轮操作回执匹配的批次计为本轮检索。</p>}
        {batches.map((b,i)=><div className="oe-service-batch" key={b.operationId}>
          <b>{b.current ? "本轮检索" : "已存批次"} {i+1}</b>　{publicText(b.query)}
          <div>{b.channels?.map((c,j)=><span key={j}>{publicText(c.source)} · {states[c.status]}{c.status==="done" || c.status==="partial" ? " "+c.count+" 项" : ""}</span>)}</div>
          {(!b.complete || b.truncated) && <small>本批次结果不完整</small>}
        </div>)}
        {!!operations.length && <ActionReceipts items={operations}/>}
        {!!progress?.actions.length && <ul className="oe-research-activity">{progress.actions.map(action=>
          <li key={action.id}><span>{researchProgressAreas[action.area].label}</span>
            <span>{researchProgressStates[action.status]} {action.count !== undefined && researchProgressAreas[action.area].unit ?
              action.count + " " + researchProgressAreas[action.area].unit : ""}</span></li>)}</ul>}
      </section>
    </details>}
  </section>;
}
