import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Actions, Note, type BodyProps } from "./primitives";
import type { DocumentPayload, DocumentState } from "./types";

const rasterTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const zoomLevels = [0.75, 1, 1.25, 1.5, 2];

function PageImage({ raster, page, zoom }: { raster: Blob; page: number; zoom: number }) {
  const [asset, setAsset] = useState<{ blob: Blob; url: string }>();
  useEffect(() => {
    if (!rasterTypes.has(raster.type)) return;
    const url = URL.createObjectURL(raster);
    setAsset({ blob: raster, url });
    return () => URL.revokeObjectURL(url);
  }, [raster]);
  if (!rasterTypes.has(raster.type)) return <Note>此页的图像格式暂不可查看。</Note>;
  return <div className="oe-ro-scroll oe-ro-page-image" tabIndex={0} aria-label={`第 ${page} 页原页，可滚动`}>
    {asset?.blob === raster && <img src={asset.url} alt={`第 ${page} 页原页`} style={{ inlineSize: `${zoom * 100}%` }} />}
  </div>;
}

function Excerpt({ text, query }: { text: string; query: string }) {
  const parts = query ? text.split(query) : [text];
  return <blockquote className="oe-ro-text oe-ro-excerpt">{parts[0]}{parts.slice(1).map((part, index) =>
    <span key={index}><mark>{query}</mark>{part}</span>)}</blockquote>;
}

function selectionIn(element: HTMLElement | null) {
  const selection = window.getSelection();
  if (!element || !selection?.anchorNode || !selection.focusNode ||
      !element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return "";
  return selection.toString().trim();
}

export function DocumentBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: DocumentPayload }) {
  const state: DocumentState = view?.kind === "document" ? view : { kind: "document" };
  const preview = mode === "inline";
  const canvas = mode === "canvas";
  const pdf = payload.format === "pdf" ? payload : undefined;
  const pageCount = pdf?.pageCount && Number.isSafeInteger(pdf.pageCount) && pdf.pageCount > 0 ? pdf.pageCount : undefined;
  const currentPage = state.page ?? pdf?.initialPage ?? pdf?.pages[0]?.number;
  const page = currentPage && Number.isSafeInteger(currentPage) && currentPage > 0 && (pageCount === undefined || currentPage <= pageCount)
    ? currentPage : undefined;
  const loaded = pdf?.pages.find(item => item.number === page);
  const [selection, setSelection] = useState<{ payload: DocumentPayload; page?: number; source?: boolean; quote: string }>();
  const selectable = useRef<HTMLDivElement>(null);
  const pageInput = useRef<HTMLInputElement>(null);
  const allowQuote = !preview && !!invoke && actions.some(action => action.kind === "cite" && action.target === undefined);
  const quote = selection?.payload === payload && selection.page === page && selection.source === state.source ? selection.quote : "";
  const requestedZoom = zoomLevels.indexOf(state.zoom ?? 1);
  const zoomIndex = requestedZoom < 0 ? 1 : requestedZoom;
  const query = state.query?.trim() ?? "";

  useEffect(() => {
    if (!allowQuote) return;
    function onSelectionChange() {
      setSelection({ payload, page, source: state.source, quote: selectionIn(selectable.current) });
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [allowQuote, payload, page, state.source]);

  useEffect(() => {
    if (pageInput.current && page !== undefined) pageInput.current.value = String(page);
  }, [page]);

  return <>
    {pdf && <>
      {preview && page !== undefined && <p className="oe-ro-note">PDF · 第 {page} 页</p>}
      {!preview && page !== undefined && <nav className="oe-ro-paging" aria-label="文档分页">
        <button type="button" className="oe-ro-icon" aria-label="上一页" disabled={!change || page <= 1 ||
          (pageCount === undefined && !pdf.pages.some(item => item.number === page - 1))}
          onClick={() => change?.({ ...state, page: page - 1 })}><ChevronLeft aria-hidden="true" /></button>
        <output aria-live="polite">第 {page}{pageCount !== undefined && ` / ${pageCount}`} 页</output>
        <button type="button" className="oe-ro-icon" aria-label="下一页" disabled={!change ||
          (pageCount === undefined ? !pdf.pages.some(item => item.number === page + 1) : page >= pageCount)}
          onClick={() => change?.({ ...state, page: page + 1 })}><ChevronRight aria-hidden="true" /></button>
        {canvas && change && pageCount !== undefined && <form className="oe-ro-paging" onSubmit={event => {
          event.preventDefault(); event.stopPropagation();
          const input = event.currentTarget.elements.namedItem("page");
          if (!(input instanceof HTMLInputElement)) return;
          const number = input.valueAsNumber;
          if (Number.isSafeInteger(number) && number >= 1 && number <= pageCount) change({ ...state, page: number });
        }}><label>页码 <input ref={pageInput} name="page" type="number" min={1} max={pageCount} defaultValue={page} required /></label>
          <button type="submit" className="oe-ro-control">跳转</button>
        </form>}
      </nav>}
      {canvas && loaded && change && <div className="oe-ro-tools">
        {loaded.raster && <div className="oe-ro-paging" role="group" aria-label="原页缩放">
          <button type="button" className="oe-ro-icon" aria-label="缩小" disabled={zoomIndex <= 0}
            onClick={() => change({ ...state, zoom: zoomLevels[zoomIndex - 1] })}><Minus aria-hidden="true" /></button>
          <output>{zoomLevels[zoomIndex] * 100}%</output>
          <button type="button" className="oe-ro-icon" aria-label="放大" disabled={zoomIndex >= zoomLevels.length - 1}
            onClick={() => change({ ...state, zoom: zoomLevels[zoomIndex + 1] })}><Plus aria-hidden="true" /></button>
        </div>}
        {loaded.excerpt && <label>查找本页摘录 <input type="search" value={state.query ?? ""}
          onChange={event => change({ ...state, query: event.currentTarget.value })} /></label>}
      </div>}
      {!preview && loaded?.raster && page !== undefined && <PageImage raster={loaded.raster} page={page} zoom={zoomLevels[zoomIndex]} />}
      {!preview && loaded?.excerpt && !loaded.raster && <Note>原记录仅保存此页的文字摘录。</Note>}
      {loaded?.excerpt && <div ref={selectable}><Excerpt text={loaded.excerpt} query={canvas ? query : ""} /></div>}
      {canvas && loaded?.excerpt && query && !loaded.excerpt.includes(query) && <Note>本页摘录没有匹配文字。</Note>}
      {preview && loaded?.raster && !loaded.excerpt && <Note>打开画布查看此页。</Note>}
      {!loaded?.raster && !loaded?.excerpt && <Note>{page === undefined ? "原记录没有可显示的文档页。" : "原记录未提供此页内容。"}</Note>}
    </>}
    {payload.format === "markdown" && <>
      {canvas && change && <button type="button" className="oe-ro-control" aria-pressed={!!state.source}
        onClick={() => change({ ...state, source: !state.source })}>源文</button>}
      {payload.body ? <div className="oe-ro-markdown" ref={selectable}>
        {preview || canvas && state.source ? <pre>{preview ? payload.body.slice(0, 360) : payload.body}</pre> :
          <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
            a: ({ children }) => <span>{children}</span>, img: ({ alt }) => alt ? <span>{alt}</span> : null,
          }}>{payload.body}</Markdown>}
      </div> : <Note>原记录没有可显示的文档源文。</Note>}
    </>}
    {!preview && <Actions actions={actions} invoke={invoke} blocked={quote ? undefined : ["cite"]}
      selection={{ page, quote: quote || undefined }} />}
  </>;
}
