import { MaterialFilters } from "./MaterialFilters";
import { assetById } from "../domain/datasets";
import { DatasetSummary, datasetSummary, exportMetadata } from "./DatasetView";
import { useSurface } from "./context";
import { WebSourceReader } from "../components/WebSourceReader";
import { useMemo, useState, useRef, useLayoutEffect } from "react";
import { ArrowUpRight, BookOpen, Files, Link2 } from "lucide-react";
import type { Message } from "../domain/types";
import { messageCitationDetails, type SourceRow } from "../domain/answer-sources";
import { useWorkspace } from "../domain/store";
import { citeMaterial } from "../domain/evidence-citation";
import type { ReadingPosition, SourcePreview, SourceQuote } from "../domain/source-preview";
import { Result, exportFile } from "./Result";

function Reading({
  url,
  title,
  id,
  position,
  onKind,
  onExcerpt,
  compact,
}: {
  url: string;
  title: string;
  id: string;
  position: ReadingPosition;
  onExcerpt: (quote: SourceQuote | null) => void;
  onKind: (k: SourcePreview["kind"]) => void;
  compact: boolean;
}) {
  const { patch } = useWorkspace();
  const [excerpt, setExcerpt] = useState<SourceQuote | null>(null);
  function cite() {
    if (!excerpt) return;
    const part = {
      kind: "text" as const,
      label: excerpt.label,
      body: excerpt.body,
      url: excerpt.url,
      sourcePage: excerpt.page,
    };
    const doc = { id, title, scope: "来源摘录", source: new URL(url).hostname, url, tabs: [part] };
    patch({ citation: citeMaterial(doc, part, 0), chatOpen: true });
    requestAnimationFrame(() =>
      document.getElementById("chat-question-input")?.focus({ preventScroll: true }),
    );
  }
  return (
    <>
      <div className="reading-actions">
        <a href={url} rel="noreferrer" target="_blank">
          打开原始来源 <ArrowUpRight />
        </a>
        {excerpt && (
          <button onClick={cite}>
            {excerpt.page
              ? excerpt.label.endsWith("所选文字")
                ? "引用所选文字"
                : "引用第 " + excerpt.page + " 页文字"
              : "引用来源摘录"}{" "}
            <Link2 />
          </button>
        )}
      </div>
      <WebSourceReader
        url={url}
        title={title}
        position={position}
        compact={compact}
        onKind={onKind}
        onContent={(q) => {
          setExcerpt(q);
          onExcerpt(q);
        }}
      />
    </>
  );
}

export function Resources({
  message,
  rows,
  open,
  trace,
  quote,
}: {
  message: Message;
  rows: SourceRow[];
  open: (row: SourceRow) => void;
  trace: () => void;
  quote?: (row: SourceRow) => void;
}) {
  const shell = useSurface();
  function canQuote(row: SourceRow) {
    return !!(
      quote &&
      row.number &&
      !(row.reference.kind === "asset" && row.reference.evidenceLevel === "observation-file")
    );
  }
  const [query, search] = useState(""),
    [kind, filter] = useState(""),
    [sorted, sort] = useState(false);
  const items = useMemo(
    () =>
      rows.map((row, index) => {
        const info = messageCitationDetails(row.reference, message, row.number, row.catalogue);
        const type =
          info.type === "paper"
            ? "论文"
            : info.type === "data" || row.reference.kind === "asset"
              ? "数据"
              : "网页";
        return { row, index, type, info };
      }),
    [rows, message],
  );
  const [cursor, select] = useState<number | null>(null);
  const [read, load] = useState(false);
  const [extract, setExtract] = useState<{ url: string; text: string }>();
  const bookmarks = useRef(new Map<string, ReadingPosition>());
  const [formats, setFormats] = useState(new Map<string, SourcePreview["kind"]>());
  const list = useRef<HTMLDivElement>(null),
    position = useRef(0);
  const current = cursor === null ? undefined : items[cursor];
  useLayoutEffect(() => {
    const host = list.current?.parentElement;
    if (host) host.scrollTop = current ? 0 : position.current;
  }, [current]);
  const web = current?.row.reference.kind === "web" ? current.row.reference.url : undefined;
  const link = web && /^https?:\/\//i.test(web) ? web : undefined;
  const format = link ? formats.get(link) : undefined;
  const pdf = format ? format === "pdf" : link && /\.pdf(?:[?#]|$)/i.test(link);
  const openReader = () => {
    if (!link) return;
    if (!bookmarks.current.has(link)) bookmarks.current.set(link, {});
    load(true);
  };
  const identity = current?.row.reference;
  const live =
    current?.type === "数据" && identity?.kind === "asset" ? assetById.get(identity.id) : undefined;
  const details =
    identity?.kind === "asset"
      ? message.datasetMetadata?.find((asset) => asset.id === identity.id)
      : undefined;
  // Never silently substitute a newer edition for an archived answer.
  const matched =
    live && (!details || (details.publishedVersion && live.version === details.publishedVersion))
      ? live
      : undefined;
  const kinds = [...new Set(items.map((i) => i.type))];
  const matches = items.filter(
    ({ type, row, info }) =>
      (!kind || kind === type) &&
      [row.reference.title, info.channel, info.evidence]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (sorted) matches.sort((a, b) => a.type.localeCompare(b.type, "zh-CN") || a.index - b.index);
  const directory = matches.map(({ row, type, info }) => ({
    title: row.reference.title,
    type,
    source: info.channel,
    evidence: info.evidence,
  }));
  const docPage = link && read && format === "pdf" ? bookmarks.current.get(link)?.pdf?.page : undefined;
  const label = docPage
    ? "第 " + docPage + " 页"
    : current?.row.reference.title || matches.length + " 份材料";
  const excerpt = read && link && extract?.url === link ? extract.text : undefined;
  return (
    <Result
      retain={read}
      material={(n, dataOnly) => {
        if (n === 0) {
          load(false);
          select(null);
          return true;
        }
        const item = matches.filter((m) => !dataOnly || m.type === "数据")[n - 1];
        if (!item) return false;
        position.current = list.current?.parentElement?.scrollTop || 0;
        select(item.index);
        return true;
      }}
      preview={{
        prefix: current ? "当前来源　" : "本轮查阅　",
        label,
        summary:
          excerpt?.slice(0, 220) ||
          (matched ? datasetSummary(matched).slice(0, 220) : undefined) ||
          (current
            ? [current.info.channel, current.info.evidence, current.row.catalogue?.item.excerpt]
                .filter(Boolean)
                .join(" · ")
            : directory
                .slice(0, 3)
                .map((d) => d.title)
                .join("\n") || "无匹配材料"),
      }}
      view={() => {
        const kind = !current
          ? "ResourceList"
          : current.type === "数据"
            ? "DatasetView"
            : !read
              ? "EvidenceView"
              : format === "pdf" || format === "markdown"
                ? "DocumentView"
                : "WebView";
        const page = link && read && format === "pdf" ? bookmarks.current.get(link)?.pdf?.page : undefined;
        return {
          kind,
          ...(current?.row.number ? { reference: current.row.number } : {}),
          ...(page ? { page } : {}),
        };
      }}
      title={
        current
          ? read
            ? pdf
              ? "PDF · " + current.row.reference.title
              : format === "markdown"
                ? "Markdown · " + current.row.reference.title
                : format === "html"
                  ? new URL(link!).hostname + " · " + current.row.reference.title
                  : "读取来源"
            : current.type === "数据"
              ? current.row.reference.title
              : current.type + " · 来源核对"
          : "关联资料 · " + items.length
      }
      back={
        current
          ? () => {
              if (read) load(false);
              else select(null);
            }
          : undefined
      }
      source={current?.info.channel || "本轮来源"}
      initial={false}
      icon={Files}
      origin={message.id}
      cite={current && canQuote(current.row) ? () => quote!(current.row) : undefined}
      download={
        !current
          ? () => exportFile(JSON.stringify(directory, null, 2), "研究材料目录.json", "application/json")
          : matched
            ? () => exportMetadata(matched)
            : undefined
      }
      downloadLabel={current ? "下载元数据 JSON" : "下载目录"}
      summary={
        excerpt ||
        (matched
          ? datasetSummary(matched)
          : current
            ? [identity?.title, current.info.evidence, link].filter(Boolean).join(" · ")
            : matches
                .map(({ row, info }) => [row.reference.title, info.channel, info.evidence].join(" · "))
                .join("\n"))
      }
      extra={
        <button title="核对来源与检索回执" aria-label="核对来源与检索回执" onClick={trace}>
          <BookOpen />
        </button>
      }
    >
      {(full, move) => (
        <div className="oe-resources" ref={list}>
          {current ? (
            <section className="oe-evidence">
              {current.type !== "数据" && !read && <h3>{identity?.title}</h3>}
              {read && link ? (
                <Reading
                  key={link}
                  url={link}
                  title={current.row.reference.title}
                  id={message.id + "-source-" + current.index}
                  compact={!full}
                  position={bookmarks.current.get(link)!}
                  onExcerpt={(q) => setExtract(q ? { url: link, text: q.body } : undefined)}
                  onKind={(k) => setFormats((old) => (old.get(link) === k ? old : new Map(old).set(link, k)))}
                />
              ) : (
                <>
                  <p>
                    {current.info.channel} · {current.info.evidence}
                  </p>
                  {matched ? (
                    <DatasetSummary asset={matched} full={full} />
                  ) : (
                    details && (
                      <>
                        <p>{details.description}</p>
                        <p>
                          {details.publishedVersion}　{details.source}
                        </p>
                        <p>{details.limitation}</p>
                      </>
                    )
                  )}
                  {current.row.catalogue?.item.excerpt && <p>{current.row.catalogue.item.excerpt}</p>}
                  {link && (
                    <>
                      <button onClick={openReader}>
                        {pdf ? "阅读 PDF" : format === "markdown" ? "阅读文档" : "预览网页"}
                      </button>
                      <a href={link} rel="noreferrer" target="_blank">
                        打开原始来源 <ArrowUpRight />
                      </a>
                    </>
                  )}
                  <button onClick={() => open(current.row)}>
                    {current.type === "数据" ? "查看数据与获取方式" : "查看原回答依据"}
                  </button>
                  {quote &&
                    current.row.number &&
                    !(identity?.kind === "asset" && identity.evidenceLevel === "observation-file") && (
                      <button onClick={() => quote(current.row)}>
                        引用到提问 <Link2 />
                      </button>
                    )}
                </>
              )}
            </section>
          ) : (
            <>
              <MaterialFilters
                full={full}
                query={query}
                search={search}
                filter={filter}
                kinds={kinds}
                kind={kind}
                sorted={sorted}
                sort={sort}
              />
              {matches.map(({ row, type, info, index }) => (
                <div key={index} className="oe-resource">
                  <button
                    className="oe-item"
                    {...shell?.drag({
                      open: () => {
                        position.current = list.current?.parentElement?.scrollTop || 0;
                        select(index);
                        move();
                      },
                      cite: canQuote(row) ? () => quote!(row) : undefined,
                    })}
                    onClick={() => {
                      position.current = list.current?.parentElement?.scrollTop || 0;
                      select(index);
                    }}
                  >
                    <span>
                      {row.number ? "〔" + row.number + "〕" : ""}
                      {row.reference.title}
                      <small>{[type, info.channel, info.evidence].filter(Boolean).join(" · ")}</small>
                    </span>
                    <ArrowUpRight />
                  </button>
                  {quote && canQuote(row) && (
                    <button
                      aria-label={"引用资料 " + row.number}
                      title="引用到提问"
                      onClick={() => quote(row)}
                    >
                      <Link2 />
                    </button>
                  )}
                </div>
              ))}
              {!matches.length && <p>没有符合条件的资料。</p>}
            </>
          )}
        </div>
      )}
    </Result>
  );
}
