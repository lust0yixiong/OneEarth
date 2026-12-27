import {useLayoutEffect,useRef} from "react";
import {Database,X} from "lucide-react";
import {coverageMeaning,historicalCases,historyCells,historyDate,historyEntry,type HistoryId,type HistorySelection} from "../domain/desktop-historical-flight";

export function DesktopHistoryBrowse({selection,active,close,onRelated}:{selection:HistorySelection;active:boolean;close:()=>void;onRelated:(id:HistoryId)=>void}) {
  const title=useRef<HTMLHeadingElement>(null);
  const {id,route}=selection;
  const study=historicalCases[id];
  useLayoutEffect(()=>{if(active)title.current?.focus({preventScroll:true});},[active,id]);
  return <section className="desktop-discovery desktop-question-browse" aria-label="历史案例资料" hidden={!active}>
    <header>
      <h2 ref={title} tabIndex={-1}>历史案例 · {historyDate}</h2>
      <button type="button" className="desktop-icon" aria-label="关闭历史案例" onClick={close}><X size={17}/></button>
    </header>
    <p className="desktop-discovery-query">{study.title}</p>
    <p>{study.description}</p>
    {route&&<div className="desktop-directory-summary">
      <strong>{route.kind==="shared"?"两格对应同一份资料":route.kind==="related"?"同题的两份不同资料":"本题当前显示的两份资料"}</strong>
      {[route.from,route.to].map(node=><p key={node}>{historyCells[node].label} · {historyEntry(id,node).title}</p>)}
    </div>}
    <p className="desktop-directory-summary">历史关联 {study.total} 条 · 本示例 {study.located} 份可定位资料 · {study.nodes.length} 格</p>
    <div className="desktop-material-card">
      <h3><Database size={16} aria-hidden="true"/>可定位资料</h3>
      <ul>{study.entries.map(row=><li key={row.doi}>
        <div className="desktop-material">
          <a href={"https://doi.org/"+row.doi} target="_blank" rel="noreferrer">{row.title}</a>
          <small>{row.usage?row.usage+" · ":""}DOI {row.doi}</small>
        </div>
      </li>)}</ul>
    </div>
    <p>{coverageMeaning}</p>
    <ul>{study.nodes.map(key=><li key={key}>
      <span>{historyCells[key].label}</span><small> {historyCells[key].cell}</small>
    </li>)}</ul>
    <p><a href={study.source.href} target="_blank" rel="noreferrer">{study.source.label}</a></p>
    {(id==="acclip-rq1"||id==="acclip-rq3")&&<button type="button" className="desktop-resume"
      onClick={()=>onRelated(id==="acclip-rq1"?"acclip-rq3":"acclip-rq1")}>
      {id==="acclip-rq1"?"查看同论文的 RQ3":"返回同论文的 RQ1"}
    </button>}
  </section>;
}
