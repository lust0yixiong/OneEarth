import {useSurface} from "../shell/context";
import {isImeKey} from "../domain/ime-key";
import {literatureDisplay} from "../domain/literature-label";
import {BackToSourceList,sourcePreviewSummary,useShortSourcePreview,useSourceReturn} from "./SourcePreviewHost";
import type {SourceQuote} from "../domain/source-preview";
import {WebSourceReader} from "./WebSourceReader";
import {webUrl} from "../domain/web-preview";
import {useWebPreview} from "./use-web-preview";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Expand,
  Minimize2,
  ExternalLink,
  Quote,
  FileText,
  Table2,
  Code2,
  ListTree,
  Copy,
  Download,
  Check,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowLeft,
  Search,
  Link2,
} from "lucide-react";
import { useWorkspace } from "../domain/store";
import type { EvidenceDocument } from "../domain/types";
import { citeMaterial, materialUrl, tablePageSize } from "../domain/evidence-citation";
export function EvidenceReader({docked=false,visible=true}:{docked?:boolean;visible?:boolean}={}) {
  const { state } = useWorkspace();
  return state.evidence ? (
    <Reader
      key={state.evidence.id + state.evidence.scope}
      doc={state.evidence}
      docked={docked}
      visible={visible}
    />
  ) : null;
}
function Reader({ doc: storedDoc,docked,visible }: { doc: EvidenceDocument;docked:boolean;visible:boolean }) {
  const doc=useMemo(()=>{
    const display=literatureDisplay(storedDoc);
    return {...display,tabs:display.tabs.map((tab,i)=>storedDoc.tabs[i].savedWebExcerpt?storedDoc.tabs[i]:tab)};
  },[storedDoc]);
  const { state: s, patch, registerWorkspacePanel } = useWorkspace();
  const previewWeb=useWebPreview();
  const {sourceReturn}=useSourceReturn();
  const position = s.readerPosition;
  const tab = Math.min(position?.tab ?? Math.max(0, doc.tabs.findIndex(t => t.kind === s.previewKind)), doc.tabs.length - 1);
  const setPage = (page: number) => patch({ readerPosition: { tab, page } });
  const [loadedSource,setLoadedSource]=useState<{tab:number;quote:SourceQuote|null}>();
  const shell=useSurface();
  const inShell=docked && !!shell && !sourceReturn;
  const inCanvas=inShell && shell.layout==="canvas";
  const [expanded, setExpanded] = useState(false);
  const short=useShortSourcePreview(docked) && !inShell;
  const [details,setDetails]=useState(false);
  const [openedDetails,setOpenedDetails]=useState(false);
  const [summaryOnly,setSummaryOnly]=useState(false);
  const [fieldQuery,setFieldQuery]=useState("");
  const contentId=useId();
  const summarized=!expanded&&(short?!details:summaryOnly);
  useLayoutEffect(()=>visible?registerWorkspacePanel("evidence",{evidence:expanded || inCanvas?"expanded":"docked"}):undefined,
    [expanded,inCanvas,registerWorkspacePanel,visible]);
  const [pdfZoom, setPdfZoom] = useState(1);
  const [imageError, setImageError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const host = useRef<HTMLDialogElement>(null);
  const previewToggle=useRef<HTMLButtonElement>(null);
  const restorePreviewFocus=useRef(true);
  useLayoutEffect(()=>{
    const dialog=host.current;
    if(!dialog)return;
    if(expanded && visible){
      if(dialog.open)dialog.close();
      dialog.showModal();
      heading.current?.focus({preventScroll:true});
    }else{
      const wasModal=dialog.matches("dialog:modal");
      if(wasModal)dialog.close();
      dialog.open=visible;
      if(wasModal && visible && restorePreviewFocus.current)previewToggle.current?.focus({preventScroll:true});
      restorePreviewFocus.current=true;
    }
  },[expanded,visible]);
  const heading=useRef<HTMLSpanElement>(null);
  const oldFocus = useRef<Element | null>(document.activeElement);
  const part = doc.tabs[tab];
  const remoteSource=part.kind==="web" || (part.kind==="pdf"&&!part.pages?.length);
  const [detected,detect]=useState<{tab:number;kind:import("../domain/source-preview").SourcePreview["kind"]}>();
  const onKind=(kind:import("../domain/source-preview").SourcePreview["kind"])=>detect({tab,kind});
  const pageSize = tablePageSize;
  const sourceQuote=loadedSource?.tab===tab?loadedSource.quote:null;
  const setSourceQuote=(quote:SourceQuote|null)=>setLoadedSource({tab,quote});
  const maxPage = part.kind === "pdf" ? (part.pages?.length || 1) - 1 : Math.ceil((part.rows?.length || 1) / pageSize) - 1;
  const page = Math.max(0, Math.min(position?.page || 0, maxPage));
  useLayoutEffect(()=>{
    if(!shell||!visible)return;
    const type=remoteSource&&detected?.tab===tab?detected.kind:part.kind;
    shell.reader.current=type==="pdf"||type==="markdown"?
      {kind:"DocumentView",page:type==="pdf"?(remoteSource?sourceQuote?.page:page+1):undefined}:
      type==="web"||type==="html"?{kind:"WebView"}:{kind:"EvidenceView"};
    return ()=>{shell.reader.current=null};
  },[shell,visible,detected,tab,part.kind,remoteSource,page,sourceQuote]);
  const rows = part.rows?.slice(page * pageSize, (page + 1) * pageSize) || [];
  const catalogueFields=part.kind==="table"&&part.columns?.[0]==="字段"&&part.columns[1]==="记录值";
  const fieldFilter=catalogueFields?fieldQuery.trim().toLocaleLowerCase():"";
  const matchingFields=fieldFilter?part.rows?.flatMap((row,index)=>
    row.some(value=>String(value??"").toLocaleLowerCase().includes(fieldFilter))?[{row,index}]:[])??[]:[];
  const visibleRows=fieldFilter?matchingFields.map(field=>field.row):rows;
  const singleField=matchingFields.length===1?matchingFields[0]:undefined;
  const fieldLabel=singleField?.row.map(value=>String(value??"缺测")).join(" · ");
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (oldFocus.current?.isConnected)
        (oldFocus.current as HTMLElement).focus({ preventScroll: true });
    };
  }, []);
  function closePreview() {
    if(inCanvas)shell.layoutTo("both");
    // Closing is also a navigation boundary: an old animation must never
    // remove a source the user has just reopened.
    if(docked&&!s.inspector&&sourceReturn)sourceReturn.resume();
    else patch({evidence:null});
  }
  useEffect(() => {
    if(!visible)return;
    const handler=(event:KeyboardEvent)=>{
      if(expanded || event.key!=="Escape" || event.defaultPrevented || isImeKey(event))return;
      const modal=document.querySelector("dialog:modal");
      if(modal && !modal.contains(host.current))return;
      event.preventDefault();
      if(inCanvas)shell.layoutTo("both");
      else if(short && details)setDetails(false);
      else closePreview();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [details, docked, expanded, patch, short, s.inspector, sourceReturn, visible,inCanvas,shell]);
  function cite(field?:typeof matchingFields[number]) {
    const citationPart=field?{...part,rows:[field.row],rowNumbers:[part.rowNumbers?.[field.index]??field.index+1]}:
      remoteSource && sourceQuote?{...part,kind:"text" as const,label:sourceQuote.label,body:sourceQuote.body,quote:sourceQuote.body,url:sourceQuote.url,sourcePage:sourceQuote.page}:part;
    const citation=citeMaterial(doc,citationPart,field?0:page);
    if(field)citation.title=field.row.map(value=>String(value??"缺测")).join(" · ");
    if(expanded){
      restorePreviewFocus.current=false;
      setExpanded(false);
    }
    patch({ citation, evidence:docked&&!remoteSource?storedDoc:null, chatOpen: true });
    sourceReturn?.discard();
    requestAnimationFrame(()=>document.getElementById("chat-question-input")?.focus({preventScroll:true}));
  }
  const original = materialUrl(doc, part, page);
  const publisher = webUrl(part.savedWebExcerpt?.publisherUrl);
  return (
    <dialog
      ref={host} onClick={previewWeb}
      onKeyDown={event=>{
        if(expanded && event.key==="Escape" && isImeKey(event.nativeEvent))event.preventDefault();
      }}
      onCancel={event=>{
        event.preventDefault();
        setExpanded(false);
      }}
      className={"evidence-reader" + (expanded ? " expanded" : "")}
      role={expanded ? "dialog" : "region"}
      aria-modal={expanded ? true : undefined}
      aria-label="原始证据预览"
    >
      <div className="evidence-top">
        <div className="preview-heading-group">
          <span className="eyebrow" ref={heading} tabIndex={-1}><FileText size={14} />内容预览</span>
          {docked&&!short&&doc.scope.includes("本轮")&&<span className="preview-provenance"><Link2 size={13}/>本轮资料</span>}
        </div>
        <div className="icon-actions">
          {docked&&<BackToSourceList/>}
          {docked && s.inspector && <button type="button" aria-label="返回数据速览" title="返回数据速览" onClick={closePreview}>
            <ArrowLeft size={16}/>{!short&&<span>数据速览</span>}
          </button>}
          {docked&&!short&&!expanded&&<button type="button" aria-label={summaryOnly?"展开内容预览":"收起内容预览"} aria-expanded={!summaryOnly}
            aria-controls={contentId} onClick={()=>setSummaryOnly(!summaryOnly)}>
            <ChevronDown size={16} className={summaryOnly?"preview-chevron-closed":undefined}/>
          </button>}
          {short && !expanded ? <button className="preview-disclosure" ref={previewToggle} type="button" aria-expanded={details} aria-controls={contentId}
            onClick={()=>{setOpenedDetails(true);setDetails(!details);}}>
            {details?"收起详情":"展开完整内容"}<ChevronDown size={14}/>
          </button> : <button
            ref={previewToggle}
            aria-label={inCanvas || expanded ? "缩回预览" : "放大预览"}
            onClick={event => {
              if(!inShell){setExpanded(!expanded);return;}
              // Pointer activation in WebKit can leave focus on the surrounding dialog.
              event.currentTarget.focus({preventScroll:true});
              setSummaryOnly(false);
              shell.layoutTo(inCanvas?"both":"canvas");
            }}
          >
            {inCanvas || expanded ? <Minimize2 size={16} /> : <Expand size={16} />}
          </button>}
          <button
            aria-label="关闭预览"
            onClick={closePreview}
          >
            <X size={17} />
          </button>
        </div>
      </div>
      {summarized && <div className="preview-summary">
        <strong>{doc.title}</strong>
        <span>{sourcePreviewSummary(doc)}</span>
      </div>}
      <div className="evidence-content" id={contentId} hidden={summarized}
        role={docked?"region":undefined} aria-label={docked?"完整资料内容":undefined} tabIndex={docked?0:undefined}>
      {(expanded || !short || openedDetails) && <>
      {docked&&catalogueFields&&<p className="preview-content-kind">来源目录记录</p>}
      <h2>{doc.title}</h2>
      <div className="evidence-scope">
        {doc.scope} · {doc.source}
      </div>
      {(doc.tabs.length > 1 || doc.fullSource) && <div className="evidence-tabs">
        {doc.fullSource && (
          <button
            onClick={() =>
              patch({ evidence: doc.fullSource!, previewKind: null })
            }
          >
            查看来源材料（不限区域）
          </button>
        )}
        {doc.tabs.map((t, i) => (
          <button
            key={i}
            aria-pressed={tab === i}
            onClick={() => {
              patch({readerPosition: {tab: i, page: 0}});
              setImageError(false);
              setCopied(false);
              setCopyError(false);
              setFieldQuery("");
            }}
          >
            {t.kind === "table" ? (
              <Table2 size={12} />
            ) : t.kind === "code" ? (
              <Code2 size={12} />
            ) : t.kind === "trace" ? (
              <ListTree size={12} />
            ) : (
              <FileText size={12} />
            )}{" "}
            {t.savedWebExcerpt || doc.tabs.filter((p) => p.kind === t.kind).length > 1
              ? t.label
              : {
                  table: "表格",
                  web: "网页",
                  pdf: "PDF 引用页",
                  text: "文字片段",
                  code: t.label,
                  trace: t.label,
                }[t.kind]}
          </button>
        ))}
      </div>}
      {docked&&catalogueFields&&<div className="preview-field-filter">
        <div className="preview-field-search">
          <Search size={16} aria-hidden="true"/>
          <input type="search" aria-label="查找字段或值" placeholder="查找字段或值" value={fieldQuery}
            onChange={event=>setFieldQuery(event.target.value)}/>
        </div>
        <div className="preview-field-status">
          <span role="status" className={singleField?"preview-field-value":undefined} title={fieldLabel}>
            {fieldLabel??(fieldFilter?"匹配 "+matchingFields.length+" / "+part.rows?.length+" 项":"共 "+(part.rows?.length??0)+" 个字段")}
          </span>
          {singleField&&<button type="button" onClick={()=>cite(singleField)}><Link2 size={14}/>引用该字段</button>}
        </div>
      </div>}
      <div className="evidence-body" key={tab}>
        {part.kind === "code" ? (
          <div className="code-preview">
            <div className="code-toolbar">
              <span>
                {part.language || "text"} · {part.label}
              </span>
              <div className="icon-actions">
                <button
                  aria-label="复制代码"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(part.body || "");
                      setCopied(true);
                      setCopyError(false);
                    } catch {
                      setCopyError(true);
                    }
                  }}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "已复制" : "复制"}
                </button>
                <button
                  aria-label="下载代码"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([part.body || ""], {
                        type: "text/plain;charset=utf-8",
                      }),
                    );
                    const link = document.createElement("a");
                    link.href = url;
                    link.download =
                      "oneearth-preview." +
                      (part.language === "json"
                        ? "json"
                        : part.language === "javascript"
                          ? "js"
                          : "txt");
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                >
                  <Download size={14} />
                  下载
                </button>
              </div>
            </div>
            {copyError && (
              <p role="status">浏览器未能复制，可以选中文字复制或下载文件。</p>
            )}
            <pre tabIndex={0}>
              <code>{part.body}</code>
            </pre>
          </div>
        ) : part.kind === "trace" ? (
          <ol className="execution-trace">
            {part.steps?.map((step, index) => (
              <li key={index}>
                <span className="trace-number">{index + 1}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : part.kind === "table" ? (
          <>
            <table>
              <caption>
                {part.label} · {part.rows!.length.toLocaleString()} 行
              </caption>
              <thead>
                <tr>
                  {part.columns!.map((col, i) => (
                    <th key={i}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      j===0&&catalogueFields ? <th key={j} scope="row">{String(v??"缺测")}</th> :
                      <td key={j} className={v === null ? "missing-value" : ""}>
                        {typeof v === "string" && /^https?:\/\//i.test(v)
                          ? <a href={v} target="_blank" rel="noreferrer">打开原始条目</a>
                          : v === null || v === "" ? "缺测" : String(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!visibleRows.length && (
              <div className="empty-state">
                {fieldFilter?"没有匹配的字段或值。":"当前条件下没有可展示的原始表行。"}
              </div>
            )}
          </>
        ) : part.kind === "pdf" && !part.pages?.length && webUrl(original) ? (
          <WebSourceReader key={original} url={original!} title={doc.title} snippet={part.body} onKind={onKind} onContent={setSourceQuote}/>
        ) : part.kind === "pdf" && !!part.pages?.length ? (
          <>
            <div className="pdf-pages">
              {part.pages!.map((p, i) => (
                <button
                  key={i}
                  aria-pressed={page === i}
                  onClick={() => {
                    setPage(i);
                    setImageError(false);
                  }}
                >
                  第 {p.number} 页 · {p.label}
                </button>
              ))}
              <div className="pdf-zoom">
                <button
                  aria-label="缩小 PDF"
                  disabled={pdfZoom <= 1}
                  onClick={() => setPdfZoom(Math.max(1, pdfZoom - 0.25))}
                >
                  <Minus size={13} />
                </button>
                <button
                  title="适应宽度"
                  aria-label="PDF 适应宽度"
                  onClick={() => setPdfZoom(1)}
                >
                  {Math.round(pdfZoom * 100)}%
                </button>
                <button
                  aria-label="放大 PDF"
                  disabled={pdfZoom >= 3}
                  onClick={() => setPdfZoom(Math.min(3, pdfZoom + 0.25))}
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>
            {imageError ? (
              <p>引用页图像暂时无法加载，可以打开原始 PDF 查看。</p>
            ) : (
              <div
                className="pdf-image"
                style={{ width: `${pdfZoom * 100}%`, maxWidth: "none" }}
              >
                <img
                  src={"/evidence/" + part.pages![page].image}
                  alt={
                    doc.title + " · PDF 第 " + part.pages![page].number + " 页"
                  }
                  onError={() => setImageError(true)}
                />
                {part.pages![page].box && (
                  <span
                    className="pdf-highlight"
                    style={{
                      left: part.pages![page].box![0] * 100 + "%",
                      top: part.pages![page].box![1] * 100 + "%",
                      width: part.pages![page].box![2] * 100 + "%",
                      height: part.pages![page].box![3] * 100 + "%",
                    }}
                  />
                )}
              </div>
            )}
          </>
        ) : part.kind === "text" ? (
          <>
            <p>{part.before}</p>
            <blockquote className={part.savedWebExcerpt?"saved-web-excerpt":undefined}>{part.quote || part.body}</blockquote>
            <p>{part.after}</p>
          </>
        ) : part.kind==="web" && webUrl(original) ? (
          <WebSourceReader key={original} url={original!} title={doc.title} snippet={part.body} onKind={onKind} onContent={setSourceQuote}/>

        ) : (
          <p className="evidence-explanation">
            {part.body
              ?.split(/(https?:\/\/[^\s，。；、）]+)/)
              .map((chunk, i) =>
                /^https?:/.test(chunk) ? (
                  <a key={i} href={chunk} target="_blank" rel="noreferrer">
                    来源链接 ↗
                  </a>
                ) : (
                  chunk
                ),
              )}
          </p>
        )}
      </div>
      <div className="evidence-bottom">
        {original && (
          <a href={original} title={doc.title} data-external={remoteSource || part.savedWebExcerpt?true:undefined} target="_blank" rel="noreferrer">
            {remoteSource || part.savedWebExcerpt?"在新标签页打开原始来源":"预览原始来源"}
            <ExternalLink size={12} />
          </a>
        )}
        {publisher && <a href={publisher.href} data-external target="_blank" rel="noreferrer">
          打开记录中的发布页 <ExternalLink size={12}/>
        </a>}
        {part.kind === "table" && !fieldFilter && part.rows!.length > pageSize && (
          <div className="table-pagination">
            <button
              aria-label="上一组"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            <span>
              {page * pageSize + 1}–
              {Math.min((page + 1) * pageSize, part.rows!.length)} /{" "}
              {part.rows!.length.toLocaleString()}
            </span>
            <button
              aria-label="下一组"
              disabled={(page + 1) * pageSize >= part.rows!.length}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
        <button
          className="cite-button"
          disabled={(part.kind === "table" && (!visibleRows.length || (!!fieldFilter && matchingFields.length!==1))) || (remoteSource && !sourceQuote)}
          onClick={()=>cite(fieldFilter?matchingFields[0]:undefined)}
        >
          <Quote size={13} />
          引用到追问
        </button>
      </div>
      </>}
      </div>
    </dialog>
  );
}
