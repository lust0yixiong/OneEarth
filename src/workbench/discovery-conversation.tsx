import { useState, type ReactNode } from "react";
import { ArrowUpRight, ArrowUpDown, BookOpen, ChevronDown, ChevronRight, Database, Link2, ListChecks, Search } from "lucide-react";
import { readResearchProgress, researchProgressAreas, researchProgressStates } from "../domain/native-agui-research-progress";
import type { EvidenceRow } from "./evidence-check";
import type { ResearchDeliveryReceipt } from "../domain/research-delivery";

const receiptNames: Record<ResearchDeliveryReceipt["capability"], string> = {
  find_materials: "检索资料", navigate_map: "定位研究区", set_map_control: "调整地图", workspace_collection: "整理研究集",
  research_web: "公开网络检索", adopt_research_range: "采用研究范围", clear_research_range: "清除研究范围",
  present_catalogue: "显示目录", query_catalogue: "查询目录", read_observation: "读取观测数据",
};
const receiptStates = { complete: "已完成", failed: "未完成", cancelled: "已取消" } as const;

export function ActionReceipts({ items }: { items: readonly ResearchDeliveryReceipt[] }) {
  return <ul className="oe-research-activity">
    {items.map(item => <li key={item.operationId + "/" + item.stepId}>
      <span>{receiptNames[item.capability]}</span><span>{receiptStates[item.status]}</span>
    </li>)}
  </ul>;
}

export function Activity({ run, snapshot, active }: { run: string; snapshot?: unknown; active: boolean }) {
  // Use only validated public progress fields and never surface raw provider summaries.
  const progress = readResearchProgress(snapshot, run);
  if (!progress) return null;
  const actions = progress.actions.filter(action => active || (action.status !== "running" && action.status !== "queued"));
  if (!actions.length) return null;
  const latest = active && actions.slice().reverse().find(action => action.status === "running");
  return <details className="oe-turn-fold oe-turn-activity">
    <summary><ListChecks size={15} aria-hidden="true" />{latest ? researchProgressAreas[latest.area].label : "研究过程"}
      <span>{actions.length} 项</span><ChevronDown size={15} aria-hidden="true" /></summary>
    <ul className="oe-research-activity">{actions.map(action => {
      const info = researchProgressAreas[action.area];
      return <li key={action.id}>
        <span>{info.label}{action.topic && <> · {action.topic}</>}</span>
        <span>{researchProgressStates[action.status]}
          {action.count !== undefined && info.unit && <> · {action.count} {info.unit}</>}</span>
      </li>;
    })}</ul>
  </details>;
}

export function FoldMaterials({ count, label, children }: { count: number; label: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  if (!count) return null;
  if (count <= 4) return <>{children}</>;
  return <details className="oe-turn-fold" onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>{label}<span>{count} 项</span><ChevronDown size={15} aria-hidden="true" /></summary>
    {opened && children}
  </details>;
}

export type EvidenceActions = {
  open?: (source:{citation:number;key:string})=>void;
  onCurrentPaper?: (id:string)=>void;
};
const icons = { "数据":Database, "文献":BookOpen, "网页":Link2 };
const missing = {
  "仅目录":"仅有目录资料，未核对原始文件。",
  "已读摘录":"仅核对了原轮保存的摘录。",
  "论文索引":"可核对文献索引与已保存的用法。",
  "检索条目":"仅有检索条目，未读取原页。",
  "待核对":"原轮缺少可核对的来源记录。",
};

function SourceItem({row,open,onCurrentPaper}: EvidenceActions & {row:EvidenceRow}) {
  const Icon = icons[row.kind];
  const {title,source,status,citation,context} = row;
  return <li><details className="oe-evidence-item">
    <summary>
      <span className="oe-evidence-glyph"><Icon size={16} aria-hidden="true"/></span>
      <span className="oe-evidence-label">
        <strong>{citation && <span>〔{citation}〕</span>}{title}</strong>
        <small>{[row.kind, source, row.edition, row.inherited && "来自已存记录"].filter(Boolean).join(" · ")}</small>
        {context && <span className="oe-evidence-context">{context}</span>}
      </span>
      <span className="oe-evidence-state" data-read={status==="已读摘录"} data-unverified={status==="待核对"}>{status}</span>
      <ChevronRight size={16} aria-hidden="true"/>
    </summary>
    <div className="oe-evidence-excerpt">
      {context && <p>原答复中提到“{context}”</p>}
      {row.detail && <blockquote>{row.detail}</blockquote>}
      <p>{row.limitation || missing[status]}</p>
      <div>
        {open && row.key && citation && <button type="button"
          onClick={()=>open({citation,key:row.key!})}>查看原轮依据<ChevronRight size={14}/></button>}
        {onCurrentPaper && row.paper && <button type="button"
          onClick={()=>onCurrentPaper(row.paper!)}>核对当前资料<ChevronRight size={14}/></button>}
        {row.link && <a href={row.link} target="_blank" rel="noreferrer">来源原页<ArrowUpRight size={14}/></a>}
      </div>
    </div>
  </details></li>;
}

type Filter = "全部类型" | EvidenceRow["kind"];
export function filterEvidenceRows(rows: EvidenceRow[], text: string, kind: Filter, byType: boolean) {
  const needle = text.trim().toLowerCase();
  const matches = rows.flatMap((row,index) => {
    if (kind !== "全部类型" && row.kind !== kind) return [];
    const tokens = [row.citation && String(row.citation),row.title,row.source,row.edition,row.status,row.context];
    return tokens.some(token=>token && token.toLowerCase().includes(needle)) ? [{index,row}] : [];
  });
  if (byType) matches.sort((a,b)=>a.row.kind.localeCompare(b.row.kind,"zh-CN") || a.index-b.index);
  return matches;
}

export function EvidenceList({rows,open,onCurrentPaper}: EvidenceActions & {rows:EvidenceRow[]}) {
  const [text,setText] = useState("");
  const [kind,setKind] = useState<Filter>("全部类型");
  const [byType,setByType] = useState(false);
  const matches = filterEvidenceRows(rows,text,kind,byType);
  return <>
    <div className="oe-evidence-filters">
      <label><Search size={15} aria-hidden="true"/><input type="search" value={text} maxLength={180}
        aria-label="查找名称、编号或来源" placeholder="查找名称、编号或来源" onChange={e=>setText(e.target.value)} /></label>
      <select value={kind} aria-label="资料类型" onChange={e=>setKind(e.target.value as Filter)}>
        <option>全部类型</option>{Array.from(new Set(rows.map(r=>r.kind))).map(k=><option key={k}>{k}</option>)}
      </select>
      <button type="button" aria-pressed={byType} onClick={()=>setByType(!byType)}>
        <ArrowUpDown size={15} aria-hidden="true"/>{byType?"按类型":"原始顺序"}
      </button>
    </div>
    <ul className="oe-evidence-list">{matches.map(({row,index}) =>
      <SourceItem key={index} row={row} open={open} onCurrentPaper={onCurrentPaper} />)}</ul>
    {!matches.length && <p className="oe-evidence-note" role="status">没有匹配资料。
      <button type="button" onClick={()=>{setText("");setKind("全部类型");}}>清除筛选</button></p>}
  </>;
}
