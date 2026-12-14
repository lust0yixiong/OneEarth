import {useEffect, useMemo, useRef, useState} from "react";
import {ArrowLeft, ArrowUpRight, Database, Focus} from "lucide-react";
import {useCatalogRevision} from "../components/use-catalog-revision";
import {useGridMembership} from "../components/use-grid-membership";
import {assetById, loadRemoteAssetIds} from "../domain/datasets";
import {isImeKey} from "../domain/ime-key";
import {paperId} from "../domain/paper-record";
import {emptyFilters, gridSpec} from "../domain/spatial";
import type {mountAtlas} from "./atlas.js";
import type {Entry} from "./Start";

export type GridPreview = {
  entry: Extract<Entry, {kind:"grid"}>;
  name: string;
  coordinates: string;
  notice?: string;
  error?: string;
};
const filters = emptyFilters(), grid = gridSpec("h3",2);

export function HomeGrid({preview,atlas,enter,back,error}:{
  preview:GridPreview;
  atlas:ReturnType<typeof mountAtlas>;
  enter:(entry:Entry)=>void;
  back:()=>void;
  error?:string|null;
}){
  const {entry,name,coordinates}=preview;
  const {index,cell,center}=entry;
  const heading=useRef<HTMLHeadingElement>(null);
  const [facet,filter]=useState("全部");
  const [limit,show]=useState(30);
  const [selected,pick]=useState("");
  const membership=useGridMembership(!!index?.count,{grid,id:cell,point:center},filters,null,true,index?.revision);
  useCatalogRevision();
  const {members,references}=membership;
  const ready=index && !preview.error && (index.count===0 || members?.size===index.count);
  const failure=preview.error || (index?.count && (membership.error ||
    (members && !ready && "目录已变化，请重新选择网格。")));
  const {groups,shown,visible,referenceIds}=useMemo(()=>{
    const refs=new Map(references);
    const rows=ready && index?.count ? Array.from(members??[],id=>{
      const ids=refs.get(id)??[];
      return {id,ids,haina:ids.some(key=>/^haina:\d+$/.test(key)),study:ids.some(paperId)};
    }):[];
    const groups=[["全部",rows],["海纳数据枢纽",rows.filter(r=>r.haina)],["论文目录",rows.filter(r=>r.study)]] as const;
    const shown=groups.find(([key])=>key===facet)?.[1]??rows;
    const visible=shown.slice(0,limit);
    const referenceIds=visible.flatMap(row=>row.ids).filter(id=>paperId(id)||/^haina:\d+$/.test(id));
    return {groups,shown,visible,referenceIds};
  },[ready,index?.count,members,references,facet,limit]);
  useEffect(()=>{heading.current?.focus();},[]);
  useEffect(()=>{filter("全部");pick("");show(30);},[index?.revision]);
  useEffect(()=>{
    if(!referenceIds.length)return;
    const ctrl=new AbortController();
    void loadRemoteAssetIds(referenceIds,ctrl.signal).catch(()=>{}); // Keep canonical IDs if metadata is unavailable.
    return ()=>ctrl.abort();
  },[referenceIds]);
  useEffect(()=>{
    function escape(event:KeyboardEvent){
      if(event.key!=="Escape" || event.defaultPrevented || isImeKey(event) ||
        !(event.target instanceof Element && event.target.closest(".oe-home-grid,#atlas")))return;
      event.preventDefault();
      if(selected)pick("");else back();
    }
    document.addEventListener("keydown",escape);
    return ()=>document.removeEventListener("keydown",escape);
  },[selected,back]);
  return <section className="oe-home-grid" data-grid={cell} aria-labelledby="oe-home-cell"
    onClickCapture={event=>{
      // WebKit can leave focus on the document after a pointer click.
      if(event.target instanceof Element)
        event.target.closest("button")?.focus({preventScroll:true});
    }}>
    <div className="hg-actions">
      <button onClick={back}><ArrowLeft/>返回</button>
      <button className="hg-ask" onClick={()=>enter(entry)}>在此范围提问<ArrowUpRight/></button>
    </div>
    <h2 tabIndex={-1} id="oe-home-cell" ref={heading}>{name}</h2>
    <div className="hg-meta">{coordinates}
      <button aria-label="居中显示所选网格" title="居中显示所选网格" onClick={()=>atlas.focusGrid()}><Focus/></button>
    </div>
    <small>H3 · R2 · {cell}</small>
    {error && <p role="alert">{error}</p>}
    {(membership.notice||preview.notice) && <small>{membership.notice||preview.notice}</small>}
    {failure ? <p role="alert">{failure} <button onClick={()=>{atlas.verify();membership.retry();}}>重试</button></p> :
      !ready ? <p role="status">正在核对格内数据…</p> :
      !index.count ? <p>此网格暂无可定位的数据集。可在地球上选择其他网格。</p> :
      <>
        <div className="hg-facets" role="group" aria-label="筛选数据集">
          {groups.map(([key,items])=>key!=="全部" && !items.length?null:
            <button key={key} aria-pressed={facet===key} onClick={()=>{filter(key);pick("");show(30);}}>
              {key} {items.length}
            </button>)}
        </div>
        <div className="hg-list" key={facet} role="region" aria-label="网格数据集">
          {visible.map(row=>{
            const item=row.ids.map(key=>assetById.get(key)).find(Boolean);
            return <button key={row.id} aria-expanded={selected===row.id}
            onClick={()=>pick(selected===row.id?"":row.id)}>
            <Database/><span>{item?.title||row.id.replace(/^doi:/,"DOI ")}
              <small>{item?.source||(row.haina?"海纳数据枢纽":"数据目录")}</small>
            {selected===row.id && <small>目录标识 · {row.id}</small>}</span>
          </button>;
          })}
          {limit<shown.length && <button onClick={()=>show(limit+30)}>显示更多</button>}
        </div>
      </>}
  </section>;
}
