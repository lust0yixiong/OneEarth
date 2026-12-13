import { workspaceHeaders } from "../domain/account-runtime";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import type { SourceQuote, ReadingPosition } from "../domain/source-preview";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;
const resources = import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : "/pdf-resources/";

export default function SourcePdf({
  url,
  rangeSize,
  publicUrl,
  title,
  onContent,
  onRetry,
  position,
  initialPage,
  compact,
}: {
  compact?: boolean;
  position?: ReadingPosition;
  initialPage?: number;
  url: string;
  rangeSize?: number;
  publicUrl: string;
  title: string;
  onContent?: (quote: SourceQuote | null) => void;
  onRetry?: () => void;
}) {
  const contentCallback = useRef(onContent);
  contentCallback.current = onContent;
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [number, setNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pageText, setPageText] = useState("");
  const [find, setFind] = useState("");
  const [picked, pick] = useState("");
  const currentText = useRef<HTMLParagraphElement>(null);
  function captureSelection() {
    const sel = window.getSelection();
    pick(
      sel && currentText.current?.contains(sel.anchorNode) && currentText.current?.contains(sel.focusNode)
        ? sel.toString().trim()
        : "",
    );
  }
  const query = find.trim();
  const chunks = query ? pageText.split(query) : [pageText];
  const [width, setWidth] = useState(0);
  const [error, setError] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    setError("");
    setDoc(undefined);
    let timeout: ReturnType<typeof setTimeout>;
    let preparing = true;
    const noteProgress = () => {
      if (!preparing) return;
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        if (active) {
          setError("PDF 加载超时，可重新读取或打开原文件。");
          void task.destroy().catch((reason) => console.warn("PDF 清理失败", reason));
        }
      }, 60000);
    };
    const headers = url.startsWith("/api/source-preview/files/") ? workspaceHeaders() : {};
    const requests = new Set<AbortController>();
    const transport = rangeSize ? new PDFDataRangeTransport(rangeSize, null) : undefined;
    if (transport) {
      transport.requestDataRange = (begin, end) => {
        const controller = new AbortController();
        requests.add(controller);
        void fetch(url, { headers: { ...headers, Range: "bytes=" + begin + "-" + (end - 1) }, signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw Error("PDF 分段读取失败。");
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (active) {
              noteProgress();
              transport.onDataRange(begin, bytes);
            }
          })
          .catch(() => {
            if (active) {
              setError("PDF 分段读取失败，请重新读取或打开原文件。");
              void task.destroy().catch((reason) => console.warn("PDF 清理失败", reason));
            }
          })
          .finally(() => requests.delete(controller));
      };
      transport.abort = () => {
        for (const controller of requests) controller.abort();
        requests.clear();
      };
    }
    const task = getDocument({
      ...(transport
        ? { range: transport, disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536 }
        : { url, httpHeaders: headers }),
      withCredentials: false,
      isEvalSupported: false,
      cMapUrl: resources + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: resources + "standard_fonts/",
      wasmUrl: resources + "wasm/",
      iccUrl: resources + "iccs/",
    });
    noteProgress();
    task.promise
      .then((pdf) => {
        if (!active) return;
        const saved = position?.pdf?.file === url ? position.pdf : undefined;
        const requested = saved?.page ?? initialPage ?? 1;
        setNumber(
          Number.isSafeInteger(requested) && requested >= 1 && requested <= pdf.numPages ? requested : 1,
        );
        setZoom(saved?.zoom ?? 1);
        setDoc(pdf);
      })
      .catch((reason) => {
        if (active) {
          console.warn("OneEarth PDF read:", reason);
          setError("未能读取此 PDF，可打开原文件查看。");
        }
      })
      .finally(() => {
        preparing = false;
        clearTimeout(timeout);
      });
    return () => {
      active = false;
      transport?.abort();
      clearTimeout(timeout);
      void task.destroy().catch((reason) => console.warn("PDF 清理失败", reason));
    };
  }, [url, rangeSize, position, initialPage]);
  useEffect(() => {
    const el = host.current!;
    setWidth(el.clientWidth);
    let timer: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(el.clientWidth), 100);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  // A retained reader may move between two hosts before ResizeObserver fires.
  useLayoutEffect(() => {
    if (!doc || !position) return;
    const el = canvas.current;
    const box = host.current;
    if (!el || !box) return;
    delete el.dataset.page;
    const id = requestAnimationFrame(() => {
      if (box.clientWidth !== width) setWidth(box.clientWidth);
      else if (position.pdf?.file === url && el.width && el.style.visibility === "visible") {
        box.scrollTo(position.pdf.x * box.scrollWidth, position.pdf.y * box.scrollHeight);
        el.dataset.page = String(number);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [compact]);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !doc || !width) return;
    let active = true;
    const previous = position?.pdf;
    const same = previous?.file === url && previous.page === number;
    const bookmark = { file: url, page: number, zoom, x: same ? previous.x : 0, y: same ? previous.y : 0 };
    if (position) position.pdf = bookmark;
    let task: RenderTask | undefined;
    el.style.visibility = "hidden";
    delete el.dataset.page;
    setError("");
    void doc
      .getPage(number)
      .then(async (page) => {
        if (!active) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (Math.max(1, width - 2) * zoom) / base.width });
        const density = Math.min(
          window.devicePixelRatio || 1,
          2,
          4096 / Math.max(viewport.width, viewport.height),
        );
        el.width = Math.ceil(viewport.width * density);
        el.height = Math.ceil(viewport.height * density);
        el.style.width = viewport.width + "px";
        el.style.height = viewport.height + "px";
        task = page.render({ canvas: el, viewport, transform: [density, 0, 0, density, 0, 0] });
        await task.promise;
        if (active) {
          el.style.visibility = "visible";
          el.dataset.page = String(number);
          const container = host.current;
          if (container)
            container.scrollTo(bookmark.x * container.scrollWidth, bookmark.y * container.scrollHeight);
        }
      })
      .catch(() => {
        if (active) setError("此页渲染失败，可打开原文件查看。");
      });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [doc, number, width, zoom, publicUrl, url, position]);
  // Page text is independent of zoom and column width.
  useEffect(() => {
    let active = true;
    pick("");
    setPageText("");
    contentCallback.current?.(null);
    if (doc)
      void doc
        .getPage(number)
        .then((page) => page.getTextContent())
        .then((text) => {
          if (!active) return;
          const body = text.items
            .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
            .join("")
            .trim();
          setPageText(body.slice(0, 16000));
          if (body)
            contentCallback.current?.({
              body: body.slice(0, 16000),
              label: "PDF 第 " + number + " 页文字摘录",
              url: publicUrl.split("#")[0] + "#page=" + number,
              page: number,
            });
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [doc, number, publicUrl]);
  return (
    <section className="source-pdf">
      {doc && (
        <nav aria-label="PDF 阅读工具">
          <button disabled={number <= 1} onClick={() => setNumber(number - 1)}>
            上一页
          </button>
          {position && !compact ? (
            <label>
              第{" "}
              <input
                className="oe-page-input"
                type="number"
                aria-label="定位页码"
                min={1}
                max={doc.numPages}
                key={number}
                defaultValue={number}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  if (e.currentTarget.checkValidity() && e.currentTarget.value)
                    setNumber(e.currentTarget.valueAsNumber);
                  else e.currentTarget.value = String(number);
                }}
              />{" "}
              / {doc.numPages}
            </label>
          ) : (
            <span>
              {number} / {doc.numPages}
            </span>
          )}
          <button disabled={number >= doc.numPages} onClick={() => setNumber(number + 1)}>
            下一页
          </button>
          <button aria-label="缩小文档" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)}>
            −
          </button>
          <button aria-label="适合页宽" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button aria-label="放大文档" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>
            ＋
          </button>
        </nav>
      )}
      {(error || !doc) && <p role="status">{error || "正在读取 PDF…"}</p>}
      {error && <button onClick={onRetry}>重新读取 PDF</button>}
      <div
        className="source-pdf-page"
        ref={host}
        onScroll={(e) => {
          const bookmark = position?.pdf;
          if (!bookmark || canvas.current?.dataset.page !== String(number)) return;
          const el = e.currentTarget;
          bookmark.x = el.scrollLeft / Math.max(1, el.scrollWidth);
          bookmark.y = el.scrollTop / Math.max(1, el.scrollHeight);
        }}
      >
        <canvas ref={canvas} aria-label={title + " 第 " + number + " 页"} />
      </div>
      {position && (
        <details hidden={!pageText} className="pdf-text">
          <summary>本页文字摘录</summary>
          {!compact && (
            <div className="oe-text-search">
              <input
                type="search"
                aria-label="查找本页摘录"
                placeholder="查找本页摘录"
                value={find}
                onChange={(e) => {
                  setFind(e.target.value);
                  pick("");
                }}
              />
              <span aria-live="polite">{query ? chunks.length - 1 + " 处" : ""}</span>
              <button
                disabled={!picked}
                onClick={() =>
                  contentCallback.current?.({
                    body: picked,
                    label: "PDF 第 " + number + " 页所选文字",
                    url: publicUrl.split("#")[0] + "#page=" + number,
                    page: number,
                  })
                }
              >
                使用选中文字
              </button>
              <button
                onClick={() =>
                  contentCallback.current?.({
                    body: pageText,
                    label: "PDF 第 " + number + " 页文字摘录",
                    url: publicUrl.split("#")[0] + "#page=" + number,
                    page: number,
                  })
                }
              >
                使用本页摘录
              </button>
            </div>
          )}
          <p
            ref={currentText}
            onSelect={captureSelection}
            onMouseUp={captureSelection}
            onTouchEnd={captureSelection}
            onKeyUp={captureSelection}
          >
            {chunks.map((part, i) => (
              <span key={i}>
                {i > 0 && <mark>{query}</mark>}
                {part}
              </span>
            ))}
          </p>
        </details>
      )}
    </section>
  );
}
