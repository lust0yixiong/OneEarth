import {useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Database,Layers,MapPin,X} from "lucide-react";
import type {PublishedHomeQuestion} from "../domain/chat-home";
import {readPublishedMaterials,type PaperListedMaterial,type PublishedMaterials} from "./published-question-materials";
import {doiResolverUrl,paperUsageDois} from "../domain/paper-record";
import {mergeQuestionProjection,questionMaterialCounts,sameQuestion,type QuestionMaterialReader,type QuestionMaterialView} from "./desktop-question-materials";

type ReadState={reader:QuestionMaterialReader;view?:QuestionMaterialView;status:"reading"|"done"|"failed"};

export function PaperListedMaterials({materials}:{materials:readonly PaperListedMaterial[]}) {
  if(!materials.length)return null;
  return <div className="desktop-material-card">
    <h3><Database size={16} aria-hidden="true"/>论文所列资料</h3>
    <ul>{materials.map(({name},index)=><li key={index}>
      <div className="desktop-material">
        <span>{name}</span>
        <small>版次未核</small>
      </div>
    </li>)}</ul>
  </div>;
}

export function DesktopQuestionBrowse({title,active,close,reader,published,statusHost,onPositionRead}:{
  title:string;active:boolean;close:()=>void;reader?:QuestionMaterialReader;published?:PublishedHomeQuestion;
  statusHost?:HTMLElement|null;
  onPositionRead?:(valid:boolean)=>void;
}) {
  const heading=useRef<HTMLHeadingElement>(null);
  const last=useRef<ReadState|undefined>(undefined);
  const [read,setRead]=useState<ReadState>();
  useLayoutEffect(()=>{if(active)heading.current?.focus({preventScroll:true});},[active]);
  const [publishedRead,setPublishedRead]=useState<{key:string;result:PublishedMaterials}>();
  const {questionKey,questionVersion,source,catalogue}=published??{};
  const namespace=source?.namespace,revision=source?.revision;
  const generation=catalogue?.generation,catalogueRevision=catalogue?.revision;
  const requestKey=questionKey===undefined?undefined:JSON.stringify([questionKey,questionVersion,namespace,revision,generation,catalogueRevision,onPositionRead]);
  useLayoutEffect(()=>{
    setPublishedRead(undefined);
    if(!active||!requestKey||questionKey===undefined||questionVersion===undefined||
      namespace===undefined||revision===undefined)return;
    const request=new AbortController();
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(10000)]);
    const selected:PublishedHomeQuestion={questionKey,questionVersion,title:"",source:{namespace,revision},
      catalogue:generation!==undefined&&catalogueRevision!==undefined?{generation,revision:catalogueRevision}:undefined};
    const receive=(result:PublishedMaterials)=>{
      if(!request.signal.aborted){
        setPublishedRead({key:requestKey,result});
        onPositionRead?.(result.kind==="ready");
      }
    };
    void readPublishedMaterials(selected,signal).then(receive,()=>receive({kind:"unavailable"}));
    return ()=>request.abort();
  },[active,requestKey,questionKey,questionVersion,namespace,revision,generation,catalogueRevision,onPositionRead]);

  useLayoutEffect(()=>{
    if(published||!reader||!active||!reader.identity.paperId.trim()||!reader.identity.rqId.trim())return;
    const previous=last.current?.reader===reader?last.current:undefined;
    if(previous?.status==="done")return;
    const controller=new AbortController();
    let view=previous?.view;
    let incomplete=false;
    function publish(status:ReadState["status"]){
      if(controller.signal.aborted||!reader)return;
      const next={reader,view,status};
      last.current=next;
      setRead(next);
    }
    publish("reading");
    void (async()=>{
      try{
        for await(const page of reader.read(controller.signal)){
          if(controller.signal.aborted)return;
          incomplete||=!sameQuestion(reader.identity,page.path)||!page.revision.trim();
          const merged=mergeQuestionProjection(view,reader.identity,page);
          if(merged)view=incomplete?{...merged,incomplete:true}:merged;
          publish("reading");
        }
        publish("done");
      }catch{
        // A failed continuation does not erase the already verified members.
        publish("failed");
      }
    })();
    return ()=>controller.abort();
  },[active,reader,published]);

  const result=!published&&reader&&read?.reader===reader?read:undefined;
  const view=result?.view;
  const current=active&&publishedRead?.key===requestKey?publishedRead?.result:undefined;
  const delivered=current?.kind==="ready"?current:undefined;
  const paperListedMaterials=delivered?.paperListedMaterials??[];
  const counts=delivered?{total:delivered.counts.materials,located:delivered.counts.locatedMaterials,cells:delivered.counts.cells}
    :questionMaterialCounts(view,result?.status==="done");
  const materials=view?[...view.members.values()]:[];
  const presentation=new Map(materials.map(material=>[
    JSON.stringify([material.row.asset.id,material.row.asset.version??null]),material,
  ]));
  const paper=materials.flatMap(material=>{
    if(!view)return [];
    const doi=paperUsageDois(material.record)(view.path.paperId,material.relation.datasetId);
    const evidence=material.evidence;
    const edition=material.row.asset.version?.trim();
    const detail=edition&&evidence?.dataset?.version===edition?
      evidence.papers.find(item=>item.paperId===view.path.paperId&&item.datasetId===material.relation.datasetId):undefined;
    return [{doi,abstract:detail?.abstract}];
  });
  const dois=[...new Set(paper.flatMap(item=>item.doi?[item.doi]:[]))];
  const doi=dois.length===1?doiResolverUrl(dois[0]):undefined;
  const abstracts=[...new Set(paper.flatMap(item=>item.abstract?[item.abstract]:[]))];
  const excerpts=materials.flatMap(material=>material.excerpts?.filter(excerpt=>view&&
    excerpt.source.paperId===view.path.paperId&&excerpt.source.rqId===view.path.rqId&&
    excerpt.source.datasetId===material.relation.datasetId&&excerpt.source.dsKey===material.relation.dsKey)??[]);
  const quoteList=new Map(excerpts.map(excerpt=>[JSON.stringify([excerpt.source.dsKey,excerpt.block,excerpt.start,excerpt.end]),excerpt.quote]));
  const publicationStatus=!current?"正在核对关联资料…"
    :current.kind==="expired"?"关联资料暂不可用。题目版次已过期，请返回全球重新选择。"
    :!delivered?"关联资料暂不可用"
    :paperListedMaterials.length&&!delivered.materials.length?null
    :counts.total===0?"未找到关联资料"
    :!delivered.complete||counts.total===undefined?"关联资料尚未完整核对":null;
  const status=published?publicationStatus:result?.status==="reading"?"正在核对关联资料…"
    :result?.status==="failed"&&materials.length?"部分关联资料暂不可用，已保留可确认资料。"
    :result?.status==="failed"||!view?"关联资料暂不可用"
    :counts.total===0?"未找到关联资料"
    :counts.total===undefined?"关联资料尚未完整核对":null;
  return <section className="desktop-discovery desktop-question-browse" aria-label="研究问题资料" hidden={!active}>
    <header>
      <h2 ref={heading} tabIndex={-1}>研究问题 · 关联资料</h2>
      <button type="button" className="desktop-icon" aria-label="关闭研究问题资料" onClick={close}><X size={17}/></button>
    </header>
    <p className="desktop-discovery-query">{view?.path.question??title}</p>
    {view && <details className="desktop-material-card">
      <summary>研究问题原文与论文</summary>
      <p>{view.path.question}</p>
      {view.path.paperTitle&&<p>{doi?<a href={doi} target="_blank" rel="noreferrer">{view.path.paperTitle}</a>:view.path.paperTitle}</p>}
      {abstracts.length===1&&<p>{abstracts[0]}</p>}
      {[...quoteList].map(([key,quote])=><blockquote key={key}>{quote}</blockquote>)}
    </details>}
    {status&&<p role="status">{status}</p>}
    {!!delivered?.materials.length&&<p className="desktop-directory-summary">
      已核对 <strong>{delivered.materials.length} 份关联资料</strong>。资料详情与原文暂不可用。
    </p>}
    {(!!delivered?.materials.length||!!presentation.size)&&<div className="desktop-material-card">
      <h3><Database size={16} aria-hidden="true"/>关联数据集</h3>
      <ul>
        {delivered?.materials.map(material=><li key={JSON.stringify([material.datasetId,material.datasetVersion])}>
          <div className="desktop-material">
            <span>资料标识 {material.datasetId}</span>
            <small>版次 {material.datasetVersion}</small>
            <small>论文用法标识 {[...material.uses].join("、")}</small>
          </div>
        </li>)}
        {[...presentation].map(([key,{row}])=><li key={key}>
          <div className="desktop-material">
            <strong>{row.asset.title}</strong>
            <small>{[row.asset.source,row.asset.version].filter(Boolean).join(" · ")}</small>
          </div>
          {row.mappable===true&&<span className="desktop-material-location">
            <MapPin size={14} aria-hidden="true"/>可定位
          </span>}
        </li>)}
      </ul>
    </div>}
    {delivered?.partial&&<p role="status">仅显示已核实的部分资料</p>}
    <PaperListedMaterials materials={paperListedMaterials}/>
    {active&&statusHost&&createPortal(<aside className="desktop-catalogue-status" aria-label="地图状态">
      <dl>
        <div><dt>目录范围</dt><dd>关联资料</dd></div>
        <div><dt><Database size={15} aria-hidden="true"/>关联资料总数</dt><dd>{counts.total??"未知"}</dd></div>
        <div><dt><MapPin size={15} aria-hidden="true"/>可定位资料</dt><dd>{counts.located??"未知"}</dd></div>
        <div><dt><Layers size={15} aria-hidden="true"/>去重网格</dt><dd>{counts.cells??"未知"}</dd></div>
      </dl>
      <p><span className="desktop-question-position-verified">仅显示已核实位置</span>
        <span className="desktop-question-position-unavailable">关联资料的地图定位暂不可用。</span></p>
    </aside>,statusHost)}
  </section>;
}
