import { MaterialFilters } from "./MaterialFilters";
import { DatasetSummary, datasetSummary, exportMetadata } from "./DatasetView";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Database, MapPin, X, MessageSquarePlus } from "lucide-react";
import { datasetScope } from "../domain/question-scope";
import { useWorkspace } from "../domain/store";
import { useSurface } from "./context";
import { Result, exportFile } from "./Result";
import { assetById, loadRemoteAssetIds } from "../domain/datasets";
import { doiIdentifier, doiResolverUrl } from "../domain/paper-record";
import { publishedAtlasDataset } from "../domain/atlas-dataset";
import type { EntryMaterial } from "./Start";

type Resolved = { entry: EntryMaterial; id?: string; error?: string };
export function StudyCard() {
  const { study, closeStudy, draft, layoutTo, show } = useSurface();
  const { patch, inspectAsset, state, attachScope } = useWorkspace();
  const [reading, mark] = useState<{ index: number; id: string } | null>(null);
  const [chosen, choose] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [sorted, sort] = useState(false);
  const [kind, setKind] = useState("");
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [retry, refresh] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const pos = useRef(0);
  const current = chosen === null ? null : study?.resources[chosen];
  const hasIdentity = !!(current?.haina || doiIdentifier(current?.doi));
  useEffect(() => {
    setResolved(null);
    if (!current || !hasIdentity) return;
    const ctrl = new AbortController();
    async function resolve(entry: EntryMaterial) {
      try {
        const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]);
        const id = entry.haina ? "haina:" + entry.haina : await publishedAtlasDataset(entry.doi!, signal);
        if (id) await loadRemoteAssetIds([id], signal);
        signal.throwIfAborted();
        const asset = id ? assetById.get(id) : null;
        const exact =
          asset &&
          (entry.haina
            ? asset.id === "haina:" + entry.haina
            : asset.datasetId === "doi:" + doiIdentifier(entry.doi));
        setResolved(exact ? { entry, id } : { entry, error: "当前目录中未找到同一标识的记录。" });
      } catch {
        if (!ctrl.signal.aborted) setResolved({ entry, error: "暂时无法核对目录。" });
      }
    }
    void resolve(current);
    return () => ctrl.abort();
  }, [current, hasIdentity, retry, state.paperFeed?.revision, state.hainaFeed?.synced]);
  if (!study) return null;
  const row = current && resolved?.entry === current ? resolved : null;
  const asset = row?.id ? assetById.get(row.id) : undefined;
  const paper = doiResolverUrl(study.paper),
    doi = doiResolverUrl(current?.doi);
  const label = (item: EntryMaterial) => (item.haina ? "海纳数据枢纽" : item.doi ? "DOI" : "资料线索");
  const kinds = [...new Set(study.resources.map(label))];
  const matches = study.resources
    .map((r, i) => ({ r, i }))
    .filter(
      ({ r }) =>
        (!kind || label(r) === kind) &&
        [r.title, r.doi, r.period, r.haina].join(" ").toLowerCase().includes(filter.trim().toLowerCase()),
    );
  if (sorted) matches.sort((a, b) => a.r.title.localeCompare(b.r.title, "zh-CN", { numeric: true }));
  function back() {
    choose(null);
    requestAnimationFrame(() => {
      if (list.current?.parentElement) {
        const host = list.current.parentElement;
        host.scrollTop = pos.current;
        const focused = list.current.querySelector<HTMLElement>('[aria-current="true"]');
        if (focused) {
          const row = focused.getBoundingClientRect(),
            bounds = host.getBoundingClientRect();
          if (row.top < bounds.top || row.bottom > bounds.bottom) host.scrollTop += row.top - bounds.top - 16;
        }
      }
    });
  }
  function resume() {
    show("");
    layoutTo("both");
  }
  const ask = () => {
    if (asset) {
      attachScope(datasetScope(asset));
      layoutTo("both");
      return;
    }
    draft(
      current
        ? "核对这份数据的使用条件和版本：" +
            current.title +
            " " +
            (current.haina ? "海纳编号 " + current.haina : current.doi || "")
        : study.title + " 涉及哪些数据？" + (study.paper ? " 请核对论文 " + study.paper : ""),
    );
  };
  return (
    <div className="oe-study">
      <Result
        preview={{
          prefix: current ? "所选数据　" : "研究材料　",
          label: current?.title || matches.length + " 项",
          summary: current
            ? [current.period, current.doi].filter(Boolean).join(" · ")
            : matches
                .slice(0, 3)
                .map((m) => m.r.title)
                .join("\n"),
        }}
        material={(n) => {
          if (n === 0) {
            back();
            return true;
          }
          if (!matches[n - 1]) return false;
          pos.current = list.current?.parentElement?.scrollTop || 0;
          choose(matches[n - 1].i);
          return true;
        }}
        view={() => ({ kind: current ? "DatasetView" : "ResourceList" })}
        icon={Database}
        title={current ? current.title : study.title}
        source={"研究关联 · " + study.date}
        download={
          !current
            ? () =>
                exportFile(
                  JSON.stringify(
                    matches.map(({ r }) => ({ title: r.title, doi: r.doi, period: r.period })),
                    null,
                    2,
                  ),
                  "研究材料目录.json",
                  "application/json",
                )
            : asset
              ? () => exportMetadata(asset)
              : undefined
        }
        downloadLabel={current ? "下载元数据 JSON" : "下载目录"}
        summary={
          asset
            ? datasetSummary(asset)
            : current
              ? [current.title, current.doi, current.period].filter(Boolean).join("\n")
              : matches.map(({ r }) => [r.title, r.doi].filter(Boolean).join(" ")).join("\n")
        }
        cite={asset ? ask : undefined}
        back={current ? back : undefined}
        extra={
          <>
            <button
              title={asset ? "引用到提问" : "继续提问"}
              aria-label={asset ? "引用到提问" : "继续提问"}
              onClick={ask}
            >
              <MessageSquarePlus />
            </button>
            <button title="关闭关联研究" aria-label="关闭关联研究" onClick={closeStudy}>
              <X />
            </button>
          </>
        }
      >
        {(onCanvas) =>
          current ? (
            <section className="oe-evidence">
              <h3>{current.title}</h3>
              {asset ? (
                <DatasetSummary asset={asset} full={onCanvas} />
              ) : (
                current.area && <p>{current.area}</p>
              )}
              {current.period && <p>登记时段　{current.period}</p>}
              {hasIdentity && (
                <div className="oe-identity" role="status">
                  {row?.id ? (
                    <button
                      className="oe-open-asset"
                      onClick={() => {
                        resume();
                        if (chosen !== null) mark({ index: chosen, id: row.id! });
                        inspectAsset(row.id!, state.filters, null);
                        back();
                      }}
                    >
                      <Database />
                      查看当前目录中的数据集
                      <ChevronRight />
                    </button>
                  ) : row?.error ? (
                    <>
                      {row.error}
                      <button onClick={() => refresh((i) => i + 1)}>重新核对</button>
                    </>
                  ) : (
                    "正在核对当前目录…"
                  )}
                </div>
              )}
              {current.point && (
                <button
                  onClick={() => {
                    resume();
                    patch({
                      view: "earth",
                      inspector: null,
                      evidence: null,
                      flight: {
                        id: crypto.randomUUID(),
                        camera: { center: current.point!, zoom: 2.5, reason: "研究关联区域" },
                      },
                    });
                  }}
                >
                  <MapPin />
                  定位关联网格
                </button>
              )}
              {doi && (
                <a target="_blank" rel="noreferrer" href={doi}>
                  数据 DOI · {doiIdentifier(current.doi)} <ArrowUpRight />
                </a>
              )}
              {current.haina && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={"https://cn.zero2x.org/data-hub/portal/dataset?id=" + current.haina}
                >
                  海纳数据枢纽 · {current.haina}
                  <ArrowUpRight />
                </a>
              )}
            </section>
          ) : (
            <div className="oe-resources" ref={list}>
              {study.question && <p>{study.question}</p>}
              {paper && (
                <a href={paper} target="_blank" rel="noreferrer">
                  关联论文 · {doiIdentifier(study.paper)}
                  <ArrowUpRight />
                </a>
              )}
              {study.resources.length > 1 && (
                <MaterialFilters
                  study
                  full={onCanvas}
                  query={filter}
                  search={setFilter}
                  filter={setKind}
                  kinds={kinds}
                  kind={kind}
                  sorted={sorted}
                  sort={sort}
                />
              )}
              {matches.map(({ r, i }) => (
                <button
                  key={i}
                  className="oe-item"
                  aria-current={
                    reading?.index === i &&
                    state.inspector &&
                    "assetId" in state.inspector &&
                    state.inspector.assetId === reading.id
                      ? "true"
                      : undefined
                  }
                  onClick={() => {
                    pos.current = list.current?.parentElement?.scrollTop || 0;
                    choose(i);
                    if (list.current?.parentElement) list.current.parentElement.scrollTop = 0;
                  }}
                >
                  <span>
                    {r.title}
                    <small>
                      {[r.haina ? "海纳数据枢纽 · " + r.haina : r.doi || "资料线索", r.period]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!matches.length && <p>没有符合条件的资料。</p>}
            </div>
          )
        }
      </Result>
    </div>
  );
}
