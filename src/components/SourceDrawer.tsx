import {useWebPreview} from "./use-web-preview";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {X,ArrowLeft,ArrowUpRight} from "lucide-react";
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
import {useSourcePreviewHost} from "./SourcePreviewHost";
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

export function SourceDrawer({rows,title,message,archived,question,close}:{rows:SourceRow[];title:string;message:Message;archived:boolean;question?:string;close:()=>void}) {
  const previewHost=useRef<HTMLDivElement>(null);
  const {setHost,frame}=useSourcePreviewHost();
  const previewOpenedHere=useRef(false);
  const targetUrls=archived?[]:rows.flatMap(({reference:r})=>r.kind==="web"?[r.url]:assetById.get(r.id)?.url?[assetById.get(r.id)!.url!]:[]);
  const webSources=message.answerNotes?.webSources;
  const webReceipts=useMemo(()=>answerWebChannelReceipts(message),[message]);
  const previewWeb=useWebPreview(archived?undefined:webSources,()=>{
    openPreview();patch({inspector:null});
  },targetUrls,()=>webSources);
  const revision=useCatalogRevision();
  const locations=useMemo(()=>{
    const batch=answerMapBatch(message);
    return batch?answerEvidence(batch):new Map();
  },[message,revision]);
  const groups=useMemo(()=>{
    const sources=rows.map(({reference,number,catalogue})=>({
      reference,number,catalogue,details:messageCitationDetails(reference,message,number,catalogue),
    }));
    return categories.map(category=>{
      const items=sources.filter(s=>s.details.type===category.type);
      return {...category,sources:items,available:items.length>0||category.type==="web"&&webReceipts.length>0};
    });
  },[rows,message,revision,webReceipts]);
  const dialog=useRef<HTMLDialogElement>(null);
  const assetOpen=useRef(0);
  const {state:s,patch,inspectAsset,openVisualization,flyToEvidence,attachScope}=useWorkspace();
  const previousPreview=useRef({inspector:s.inspector,evidence:s.evidence,previewKind:s.previewKind,readerPosition:s.readerPosition});
  const [assetStatus,setAssetStatus]=useState("");
  const {byReferenceUrl}=useObservationCatalogue();
  const [tab,setTab]=useState<CitationType>(()=>groups.find(g=>g.sources.length)?.type||groups.find(g=>g.available)?.type||"data");
  useEffect(()=>{
    if(!groups.some(g=>g.type===tab&&g.available))setTab(groups.find(g=>g.sources.length)?.type||groups.find(g=>g.available)?.type||"data");
  },[groups,tab]);
  useLayoutEffect(()=>{
    const d=dialog.current!,trigger=document.activeElement;
    const host=previewHost.current;
    d.showModal();
    return ()=>{
      assetOpen.current++;
      d.close();
      setHost(current=>current===host?null:current);
      if(trigger instanceof HTMLElement && trigger.isConnected)trigger.focus({preventScroll:true});
    };
  },[setHost]);
  function openPreview() {
    previewOpenedHere.current=true;
    setHost(previewHost.current);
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
    openPreview();
    inspectAsset(ref.id,message.candidates?.filters||emptyFilters(),message.candidates?.selection||null,message.candidates);
  }
  function continueChat() {
    if(previewOpenedHere.current)patch(previousPreview.current);
    close();
  }
  const reveal=frame?Math.min(36,Math.max(16,frame.width*.06)):0;
  const position=frame?{
    left:frame.x+reveal,top:frame.y,width:frame.width-reveal,height:frame.height,
    right:"auto",bottom:"auto",maxHeight:"none",
  }:undefined;
  const initialCitation=useRef(s.citation);
  useEffect(()=>{
    if(s.citation && s.citation!==initialCitation.current)continueChat();
  },[s.citation,close]);
  function mapAction(ref:AssetReference) {
    const action=evidenceAction(locations.get(ref.id));
    return action?<button className="chat-layer-link" onClick={()=>{continueChat();flyToEvidence(message,ref.id);}}>{action}</button>
      :<small className="oe-location-unavailable">暂无可定位范围</small>;
  }
  return createPortal(<dialog className="oe-source-dialog" ref={dialog} aria-label={title}
    onCancel={e=>{if(e.target!==e.currentTarget)return;if(previewHost.current?.childElementCount){e.preventDefault();patch(s.evidence?{evidence:null}:{inspector:null});}else {e.preventDefault();continueChat();}}}
    onClick={e=>{if(e.target===e.currentTarget)continueChat();}}>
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
      disabled={!group.available} aria-pressed={tab===group.type} onClick={()=>setTab(group.type)}>
      <CitationIcon type={group.type} size={15}/>
      {group.name} {group.sources.length}
    </button>)}</nav>
    {tab==="web"&&webReceipts.map(({operationId,query,channel})=><section key={operationId} className="oe-network-dataset">
      {webReceipts.length>1&&<p className="source-question">{query}</p>}
      <ResearchReceiptFacts channels={[channel]}/>
    </section>)}
    {groups.find(g=>g.type===tab)?.sources.map(({reference:r,details,number,catalogue:listedCatalogue})=>{
      const catalogue=listedCatalogue??savedDiscoveryCatalogue(r,message,number);
      const catalogueDocument=catalogue&&literatureDisplay(savedDiscoveryCatalogueDocument(catalogue));
      if(catalogue&&catalogueDocument&&details.type!=="web"){
        const url=safeUrl(catalogue.item.url);
        const openCatalogue=()=>{
          openPreview();
          if(details.type==="data")patch({inspector:{catalogueRecord:catalogueDocument,itemId:catalogue.item.id},evidence:null});
          else patch({inspector:null,evidence:catalogueDocument,previewKind:"table"});
        };
        return <section className="oe-network-dataset"
          data-reference-type={details.type} data-evidence-level={details.level} data-citation-number={number}
          data-dataset-id={catalogue.item.id} data-published-version={catalogue.item.catalogue.version} key={number??catalogueDocument.id}>
          <button type="button" className="oe-source-card" onClick={openCatalogue}
            aria-label={(details.type==="data"?"数据速览：":"打开本轮文献索引：")+r.title}>
            <b><CitationIcon type={details.type}/><span>{r.title} <ArrowUpRight size={13}/></span></b>
            <small>{details.channel===literatureDisplay(catalogue.item.source)?details.channel:
              details.channel+" · "+literatureDisplay(catalogue.item.source)}</small>
            <small>{details.evidence}</small>
          </button>
          {url&&<a className="oe-publisher-link" href={url.href} data-external target="_blank" rel="noreferrer">来源入口 · {url.hostname} ↗</a>}
          {listedCatalogue&&r.kind==="asset"&&paperId(r.id)&&<PaperEvidenceCard reference={r} deferCurrentEvidence/>}
        </section>;
      }
      if(r.kind==="web"){
        const fact=numberedAnswerReference(message,number);
        const url=safeUrl(r.url),doi=message.answerReferenceFacts?.length?fact?.savedSource?.doi:
          message.answerNotes?.webSources?.find(hit=>hit.url===r.url)?.doi;
        const evidence=catalogueDocument??savedWebDocument(r,message,number);
        const openEvidence=()=>{
          if(!evidence)return;
          openPreview();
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
                continueChat();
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
        return <section className="oe-network-dataset" data-reference-type={details.type}
          data-evidence-level={details.level} data-dataset-id={dataset.id} data-published-version={dataset.publishedVersion??undefined} key={number??dataset.id}>
          <button type="button" className="oe-source-card" aria-label={"打开本轮目录条目："+dataset.title} onClick={()=>{
            openPreview();
            patch({inspector:{catalogueRecord,itemId:dataset.id},evidence:null});
          }}>
            <b><CitationIcon type={details.type}/><span>{dataset.title} <ArrowUpRight size={13}/></span></b>
            <small>{dataset.source} · {dataset.publishedVersion??"目录未另列版次"}</small>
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
        {catalogueRecord && <button type="button" className="oe-source-card" aria-label={"打开本轮目录条目："+r.title} onClick={()=>inspect(r)}>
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
        {layer && <button className="chat-layer-link" onClick={()=>{continueChat();openVisualization(layer,null);}}>在数据地球打开图层</button>}
        {a && <EntityVisualization asset={a}/>}
      </section>;
    })}
    </div>
    <div className="source-preview-host" ref={previewHost}/>
    </div>
  </dialog>,document.body);
}
