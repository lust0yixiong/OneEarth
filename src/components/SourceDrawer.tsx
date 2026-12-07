import {useWebPreview} from "./use-web-preview";
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {X,ArrowLeft,ArrowUpRight,Search} from "lucide-react";
import type {AnswerReference,CitationType,Message} from "../domain/types";
import {assetById,loadRemoteAssetIds} from "../domain/datasets";
import {savedDiscoveryCatalogue,savedDiscoveryCatalogueDocument} from "../domain/answer-discovery-source";
import {literatureDisplay} from "../domain/literature-label";
import {answerWebChannelReceipts,messageCitationDetails,doiFor,savedDatasetDocument,savedDatasetForReference,type AssetReference,type SourceRow} from "../domain/answer-sources";
import {answerEvidence,answerMapBatch,evidenceAction} from "../domain/answer-map";
import {useCatalogRevision} from "./use-catalog-revision";
import {EntityVisualization} from "./EntityVisualization";
import {regionalForDataset} from "../domain/regional-cases";
import {useWorkspace} from "../domain/store";
import {emptyFilters} from "../domain/spatial";
import {PaperEvidenceCard} from "./PaperEvidenceCard";
import {paperId} from "../domain/paper-record";
import {CitationIcon} from "./CitationIcon";
import {citationTypeLabels} from "../domain/citation-types";
import {useSourcePreviewFrame,useSourceReturn} from "./SourcePreviewHost";
import {numberedAnswerReference,savedWebDocument} from "../domain/web-preview";
import {observationAttachment,useObservationCatalogue} from "./observation-catalogue";
import {ObservationFileEvidence} from "./ObservationFileEvidence";
import {ResearchReceiptFacts} from "./ResearchReceiptFacts";

function safeUrl(raw:string|undefined) {
  try{
    const url=new URL(raw||"");
    return /^https?:$/.test(url.protocol) && !url.username && !url.password?url:undefined;
  }catch{return undefined;}
}

const categories=(["data","paper","web"] as const).map(type=>({type,name:citationTypeLabels[type]}));

function SavedPaperEvidence({assetId,entries}:{assetId:string;entries:Message["conversationAssertionEvidence"]}) {
  const saved=(Array.isArray(entries)?entries:[]).filter(entry=>entry?.stage==="assertion-excerpt" && entry.assetId===assetId &&
    typeof entry.quote==="string" && entry.quote.trim());
  if (!saved.length) return <small>此研究记录未保存这条来源的文献摘录。</small>;
  return <details className="oe-paper" aria-label="已保存文献依据">
    <summary>查看已保存依据</summary>
    {saved.map(entry=><article className="oe-paper-study"
      key={JSON.stringify([entry.paperId,entry.rqId,entry.datasetId,entry.block,entry.start,entry.end])}>
      <h3>{entry.label}</h3>
      {entry.block && <small>{entry.block}</small>}
      <blockquote><p>{entry.quote}</p></blockquote>
      <small>保存时间 {Number.isFinite(Date.parse(entry.recordedAt))?entry.recordedAt:"未记录"}
        {entry.sourceTurn!==undefined && " · 第 "+entry.sourceTurn+" 轮"}
        {entry.excerptTruncated?" · 保存时截断":entry.partial?" · 原文有省略":""}
      </small>
    </article>)}
  </details>;
}

export function SourceDrawer({rows,title,message,archived,question,initialTab,close}:{rows:SourceRow[];title:string;message:Message;archived:boolean;question?:string;initialTab?:CitationType;close:()=>void}) {
  const frame=useSourcePreviewFrame();
  const {sourceReturn,remember,forget}=useSourceReturn();
  const targetUrls=archived?[]:rows.flatMap(({reference:r})=>r.kind==="web"?[r.url]:assetById.get(r.id)?.url?[assetById.get(r.id)!.url!]:[]);
  const webSources=message.answerNotes?.webSources;
  const webReceipts=useMemo(()=>answerWebChannelReceipts(message),[message]);
  const previewWeb=useWebPreview(archived?undefined:webSources,()=>{
    beginPreview();patch({inspector:null});
  },targetUrls,()=>webSources);
  const revision=useCatalogRevision();
  const locations=useMemo(()=>{
    const batch=answerMapBatch(message);
    return batch?answerEvidence(batch):new Map();
  },[message,revision]);
  const groups=useMemo(()=>{
    const sources=rows.map(({reference,number,catalogue:listedCatalogue})=>{
      const catalogue=listedCatalogue??savedDiscoveryCatalogue(reference,message,number);
      return {reference,number,catalogue,archivedIndex:!!listedCatalogue,
        details:messageCitationDetails(reference,message,number,catalogue)};
    });
    return categories.map(category=>{
      const items=sources.filter(s=>s.details.type===category.type);
      return {...category,sources:items,available:items.length>0||category.type==="web"&&webReceipts.length>0};
    });
  },[rows,message,revision,webReceipts]);
  const dialog=useRef<HTMLDialogElement>(null);
  const previewHost=useRef<HTMLDivElement>(null);
  const results=useRef<HTMLDivElement>(null);
  const ownedReturn=useRef<Parameters<typeof remember>[0]|null>(null);
  const previewOrigin=useRef<{control:Element|null;scrollTop:number}|null>(null);
  const restoreOrigin=useRef(false);
  const searchInput=useRef<HTMLInputElement>(null);
  const assetOpen=useRef(0);
  const {state:s,patch,inspectAsset,openVisualization,flyToEvidence,attachScope}=useWorkspace();
  const [assetStatus,setAssetStatus]=useState("");
  const [sourceQuery,setSourceQuery]=useState("");
  const {byReferenceUrl}=useObservationCatalogue();
  const [tab,setTab]=useState<CitationType>(()=>initialTab||groups.find(g=>g.sources.length)?.type||groups.find(g=>g.available)?.type||"data");
  const group=groups.find(group=>group.type===tab);
  const previewOpen=sourceReturn!==null && sourceReturn===ownedReturn.current;
  const terms=sourceQuery.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const shown=group?.sources.filter(({reference,details,catalogue,number})=>{
    if(!terms.length)return true;
    const asset=reference.kind==="asset"?assetById.get(reference.id):undefined;
    const index=[reference.title,reference.kind==="web"?reference.url:reference.id,details.channel,details.evidence,
      catalogue?.item.id,catalogue?.item.source,asset?.source,
      reference.kind==="asset"?doiFor(reference.id):undefined,number===undefined?undefined:"["+number+"]"]
      .filter(Boolean).join("\n").toLocaleLowerCase();
    return terms.every(term=>index.includes(term));
  })??[];
  function updateQuery(query:string) {
    setSourceQuery(query);
    if(results.current)results.current.scrollTop=0;
  }
  function selectTab(next:CitationType) {
    setTab(next);
    if(results.current)results.current.scrollTop=0;
  }
  useEffect(()=>{
    if(!groups.some(g=>g.type===tab&&g.available))setTab(groups.find(g=>g.sources.length)?.type||groups.find(g=>g.available)?.type||"data");
  },[groups,tab]);
  useLayoutEffect(()=>{
    const d=dialog.current!,trigger=document.activeElement;
    d.showModal();
    return ()=>{
      assetOpen.current++;
      if(ownedReturn.current)forget(ownedReturn.current);
      if(d.open){
        d.close();
        if(trigger instanceof HTMLElement && trigger.isConnected)trigger.focus({preventScroll:true});
      }
    };
  },[forget]);
  useLayoutEffect(()=>{
    if(previewOpen||!restoreOrigin.current)return;
    restoreOrigin.current=false;
    const origin=previewOrigin.current;
    previewOrigin.current=null;
    if(origin?.control instanceof HTMLElement && origin.control.isConnected)origin.control.focus({preventScroll:true});
    if(origin&&results.current)results.current.scrollTop=origin.scrollTop;
  },[previewOpen]);
  function beginPreview() {
    const d=dialog.current,scroll=results.current,host=previewHost.current;
    if(!d||!scroll||!host)return;
    assetOpen.current++;
    previewOrigin.current={control:d.contains(document.activeElement)?document.activeElement:searchInput.current,
      scrollTop:scroll.scrollTop};
    if(ownedReturn.current)return;
    const {inspector,evidence,previewKind,readerPosition}=s;
    const link={
      host,
      resume:()=>{
        if(!d.isConnected||ownedReturn.current!==link)return;
        forget(link);
        ownedReturn.current=null;
        restoreOrigin.current=true;
        patch({inspector,evidence,previewKind,readerPosition});
      },
      discard:close,
    };
    ownedReturn.current=link;
    remember(link);
  }
  function dismiss() {
    if(ownedReturn.current)ownedReturn.current.resume();
    else close();
  }
  function continueChat() {
    ownedReturn.current?.resume();
    close();
  }
  async function inspect(ref:AssetReference) {
    const request=++assetOpen.current;
    if(!assetById.has(ref.id)){
      setAssetStatus("正在读取资料目录…");
      await loadRemoteAssetIds([ref.id]).catch(()=>undefined);
    }
    if(request!==assetOpen.current||!dialog.current?.open)return;
    if(!assetById.has(ref.id)){setAssetStatus("当前未能载入这条资料，请重试。");return;}
    setAssetStatus("");
    beginPreview();
    inspectAsset(ref.id,message.candidates?.filters||emptyFilters(),message.candidates?.selection||null,message.candidates);
  }
  const position=frame?{
    "--source-pane-left":frame.x+"px","--source-pane-top":frame.y+"px",
    "--source-pane-width":frame.width+"px","--source-pane-height":frame.height+"px",
  } as CSSProperties:undefined;
  function mapAction(ref:AssetReference) {
    const action=evidenceAction(locations.get(ref.id));
    return action?<button className="chat-layer-link" onClick={()=>{close();flyToEvidence(message,ref.id);}}>{action}</button>
      :<small className="oe-location-unavailable">暂无可定位范围</small>;
  }
  return <dialog className="oe-source-dialog" ref={dialog} aria-label={title} data-preview-open={previewOpen||undefined}
    onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();dismiss();}}}
    onClick={e=>{if(e.target===e.currentTarget)dismiss();}}>
    <div className="oe-source-pane" style={position}>
    <div className="oe-source-drawer" onClick={previewWeb} onClickCapture={e=>{
      const control=e.target instanceof Element?e.target.closest<HTMLElement>("button, a[href], summary"):null;
      if(control){
        assetOpen.current++;
        setAssetStatus("");
        if(control.matches("button.oe-source-card"))control.focus({preventScroll:true});
      }
    }}>
    <header><h2>{title}</h2><div className="source-page-actions">
      <button className="source-continue" onClick={continueChat}><ArrowLeft size={14}/>继续对话</button>
      <button onClick={continueChat} aria-label="关闭来源与依据"><X size={18}/></button>
    </div></header>
    {question && <p className="source-question" title={question}>对应问题：{question}</p>}
    {assetStatus&&<p className="source-question" role="status">{assetStatus}</p>}
    <nav aria-label="依据类型">{groups.map(group=><button key={group.type} data-reference-type={group.type}
      disabled={!group.available} aria-pressed={tab===group.type} onClick={()=>selectTab(group.type)}>
      <CitationIcon type={group.type} size={15}/>
      {group.name} {group.sources.length}
    </button>)}</nav>
    {Boolean(group?.sources.length)&&<div className="source-filter">
      <div className="source-filter-input"><Search size={16} aria-hidden="true"/>
        <input ref={searchInput} type="search" aria-label="查找来源" placeholder="查找名称、条目编号或来源"
          value={sourceQuery} onChange={event=>updateQuery(event.target.value)}/>
        {sourceQuery&&<button type="button" aria-label="清空来源搜索" onClick={()=>{updateQuery("");searchInput.current?.focus();}}>
          <X size={15} aria-hidden="true"/>
        </button>}
      </div>
      {terms.length>0&&<span className="source-filter-count" role="status">找到 {shown.length} / {group?.sources.length??0} 项</span>}
    </div>}
    <div className="source-drawer-results" ref={results} tabIndex={0} role="region" aria-label={group?.name||"来源列表"}>
    {tab==="web"&&webReceipts.map(({operationId,query,channel})=><section key={operationId} className="oe-network-dataset">
      {webReceipts.length>1&&<p className="source-question">{query}</p>}
      <ResearchReceiptFacts channels={[channel]}/>
    </section>)}
    {Boolean(group?.sources.length)&&terms.length>0&&!shown.length&&<p className="source-empty">没有匹配的来源</p>}
    {shown.map(({reference:r,details,number,catalogue,archivedIndex})=>{
      const catalogueDocument=catalogue&&literatureDisplay(savedDiscoveryCatalogueDocument(catalogue));
      if(catalogue&&catalogueDocument&&details.type!=="web"){
        const url=safeUrl(catalogue.item.url);
        const source=literatureDisplay(catalogue.item.source);
        const channel=details.channel===source?source:details.channel+" · "+source;
        const openCatalogue=()=>{
          beginPreview();
          if(details.type==="data")patch({inspector:{catalogueRecord:catalogueDocument,itemId:catalogue.item.id},evidence:null});
          else patch({inspector:null,evidence:catalogueDocument,previewKind:"table"});
        };
        return <section className="oe-network-dataset"
          data-reference-type={details.type} data-evidence-level={details.level} data-citation-number={number}
          data-dataset-id={catalogue.item.id} data-published-version={catalogue.item.catalogue.version} key={number??catalogueDocument.id}>
          <button type="button" className="oe-source-card" onClick={openCatalogue}
            aria-label={(details.type==="data"?"数据速览：":"打开本轮文献索引：")+[r.title,channel,details.evidence].join(" ")}>
            <b><CitationIcon type={details.type}/><span>{r.title} <ArrowUpRight size={13}/></span></b>
            <small>{channel}</small>
            <small>{details.evidence}</small>
          </button>
          {url&&<a className="oe-publisher-link" href={url.href} data-external target="_blank" rel="noreferrer">来源入口 · {url.hostname} ↗</a>}
          {archivedIndex&&r.kind==="asset"&&paperId(r.id)&&<PaperEvidenceCard reference={r} deferCurrentEvidence/>}
        </section>;
      }
      if(r.kind==="web"){
        const fact=numberedAnswerReference(message,number);
        const url=safeUrl(r.url),doi=message.answerReferenceFacts?.length?fact?.savedSource?.doi:
          message.answerNotes?.webSources?.find(hit=>hit.url===r.url)?.doi;
        const evidence=catalogueDocument??savedWebDocument(r,message,number);
        const openEvidence=()=>{
          if(!evidence)return;
          beginPreview();
          patch({inspector:null,evidence,previewKind:catalogueDocument?"table":"text"});
        };
        return url && <section className="oe-web-source" data-reference-type={details.type} data-evidence-level={details.level}
          data-citation-number={number} key={number??r.url}>
          <a className="oe-source-card" href={url.href} target="_blank" rel="noreferrer" onClick={fact?event=>{
            event.stopPropagation();
            if(evidence){event.preventDefault();openEvidence();}
          }:undefined}>
            <b><CitationIcon type={details.type}/><span>{r.title} <ArrowUpRight size={13}/></span></b>
            <small>{details.channel} · {url.hostname}{details.material && !details.evidence.startsWith(details.material) &&
              " · "+(archived?"归档链接类型 ":"")+details.material}</small>
            <small>{details.evidence}</small>{doi && <small>DOI {doi}</small>}
          </a>
          {evidence && <button type="button" className="saved-web-evidence-action" data-source-url={r.url} data-citation-number={number}
            onClick={openEvidence}>{catalogueDocument?"查看本轮目录记录":"查看已保存依据"}</button>}
          {Array.from(byReferenceUrl.get(r.url) ?? [],([key,{material,dataUrl,catalogUrl,versionLabel}])=>{
            const attached=s.draftScope?.some(item=>item.kind==="observation" &&
              item.artifactId===material.artifactId && item.version===material.version);
            const disabled=s.attachingMapScope || !!s.clarificationReply || attached;
            return <div className="oe-observation-source-actions" key={key}>
              <small>{material.title} · {versionLabel}（{material.version}）</small>
              <button type="button" disabled={disabled} onClick={()=>{
                attachScope(observationAttachment(material));
                close();
              }}>{attached?"已附加此文件版本":"用已验证文件版本提问"}</button>
              <a href={dataUrl} data-external target="_blank" rel="noreferrer">打开发布方文件入口</a>
              <a href={catalogUrl} data-external target="_blank" rel="noreferrer">打开发布目录</a>
            </div>;
          })}
        </section>;
      }
      if (r.evidenceLevel==="observation-file") {
        const evidence=r.observationEvidence;
        return <section className="oe-network-dataset" data-reference-type={details.type} data-observation-evidence={r.id} key={r.id}>
          <div className="oe-source-card">
            <b><CitationIcon type={details.type}/><span>{r.title}</span></b>
            <small>{details.evidence}</small>
            {evidence ? <ObservationFileEvidence evidence={evidence}/> : <small>这份档案未保存详细读取依据。</small>}
          </div>
        </section>;
      }
      const dataset=savedDatasetForReference(message,r.id,number);
      if(dataset){
        const catalogueRecord=savedDatasetDocument(dataset,numberedAnswerReference(message,number));
        const publication=dataset.source+" · "+(dataset.publishedVersion??"目录未另列版次");
        return <section className="oe-network-dataset" data-reference-type={details.type}
          data-evidence-level={details.level} data-dataset-id={dataset.id} data-published-version={dataset.publishedVersion??undefined} key={number??dataset.id}>
          <button type="button" className="oe-source-card" aria-label={"打开本轮目录条目："+[dataset.title,publication,details.evidence].join(" ")} onClick={()=>{
            beginPreview();
            patch({inspector:{catalogueRecord,itemId:dataset.id},evidence:null});
          }}>
            <b><CitationIcon type={details.type}/><span>{dataset.title} <ArrowUpRight size={13}/></span></b>
            <small>{publication}</small>
            <small>{details.evidence}</small>
          </button>
          {catalogueRecord.url&&<a className="oe-publisher-link" href={catalogueRecord.url} data-external target="_blank" rel="noreferrer">来源入口 ↗</a>}
        </section>;
      }
      const a=assetById.get(r.id),url=safeUrl(a?.url),doi=doiFor(r.id);
      const hasPaperEvidence=details.type==="paper";
      const catalogueRecord=r.evidenceLevel==="catalogue-record";
      const layer=a && (regionalForDataset(a.datasetId)||(a.datasetId==="gfs-wind"?"gfs-wind":undefined));
      return <section className="oe-network-dataset" data-reference-type={details.type} data-evidence-level={details.level} key={r.id}>
        {archived && !catalogueRecord && paperId(r.id) && <SavedPaperEvidence assetId={r.id} entries={message.conversationAssertionEvidence}/>}
        {catalogueRecord && <button type="button" className="oe-source-card" aria-label={"打开本轮目录条目："+r.title+" "+details.evidence} onClick={()=>inspect(r)}>
          <b><CitationIcon type={details.type}/><span>{r.title} <ArrowUpRight size={13}/></span></b>
          <small>{details.evidence}</small>
        </button>}
        {hasPaperEvidence?<PaperEvidenceCard reference={r} deferCurrentEvidence={archived||catalogueRecord}/>:!catalogueRecord&&<button className="oe-source-card" onClick={()=>inspect(r)}>
          <b><CitationIcon type={details.type}/><span>{r.title} <ArrowUpRight size={13}/></span></b>
          <small>{details.channel} · {a?.source || r.source}</small>
          {a?.description && <p>{a.description}</p>}
          {a?.profile?.coverage && <small>{a.profile.coverage}</small>}
          {doi && <small>DOI {doi}</small>}
        </button>}
        {url?<a className="oe-publisher-link" href={url.href} target="_blank" rel="noreferrer">来源入口 · {url.hostname} ↗</a>
          :<small>{catalogueRecord?"目录条目暂无原站地址":"本轮未保存来源链接"}</small>}
        {mapAction(r)}
        {layer && <button className="chat-layer-link" onClick={()=>{close();openVisualization(layer,null);}}>在数据地球打开图层</button>}
        {a && <EntityVisualization asset={a}/>}
      </section>;
    })}
    </div>
    </div>
    </div>
    <div className="source-preview-outlet" ref={previewHost}/>
  </dialog>;
}
