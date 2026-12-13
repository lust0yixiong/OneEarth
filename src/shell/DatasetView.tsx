import { useEffect, useState, type RefObject } from "react";
import { CopyButton } from "../components/RunDetails";
import { Download } from "lucide-react";
import type { Asset } from "../domain/datasets";
import { exportFile } from "./Result";

export function datasetSummary(asset: Asset) {
  return [
    asset.title,
    asset.version,
    asset.source,
    asset.description,
    asset.profile?.coverage,
    asset.profile?.access,
    asset.profile?.limitation,
    asset.url,
  ]
    .filter(Boolean)
    .join("\n");
}

// A metadata export contains catalogue descriptors only. Do not serialize tabs,
// draft selections, whole assets, or the underlying observation payload.
export function exportMetadata(asset: Asset) {
  const { id, datasetId, title, source, description, status, url, profile, version, categories } = asset;
  const metadata = {
    id,
    datasetId,
    title,
    version: version ?? null,
    source,
    status,
    description,
    categories,
    url,
    coverage: profile?.coverage,
    years: profile?.years,
    catalogYears: profile?.catalogYears,
    access: profile?.access,
    limitation: profile?.limitation,
    materials: asset.tabs.map(({ label, kind, columns, version }) => ({ label, kind, columns, version })),
  };
  exportFile(
    JSON.stringify(metadata, null, 2),
    title.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 75) + "-metadata.json",
    "application/json",
  );
}

export function MetadataTools({ asset }: { asset: Asset }) {
  return (
    <>
      <CopyButton text={datasetSummary(asset)} label="复制数据集摘要" />
      <button title="下载元数据 JSON" aria-label="下载元数据 JSON" onClick={() => exportMetadata(asset)}>
        <Download size={16} />
      </button>
    </>
  );
}

export function DatasetSummary({ asset, full = false }: { asset: Asset; full?: boolean }) {
  const { profile } = asset;
  return (
    <div className="oe-dataset-summary">
      <div className="oe-dataset-provider">
        {[asset.source, asset.version, asset.status].filter(Boolean).join(" · ")}
      </div>
      {profile?.access && <p className="oe-dataset-access">{profile.access}</p>}
      {asset.description && <p className={full ? "" : "brief"}>{asset.description}</p>}
      <dl className="oe-verified-metadata">
        {profile?.coverage && (
          <>
            <dt>覆盖与粒度</dt>
            <dd>{profile.coverage}</dd>
          </>
        )}
        {profile?.years && (
          <>
            <dt>覆盖年份</dt>
            <dd>
              {profile.years[0]}–{profile.years[1] ?? "持续更新"}
            </dd>
          </>
        )}
        {profile?.limitation && (
          <>
            <dt>使用条件</dt>
            <dd>{profile.limitation}</dd>
          </>
        )}
        {full && asset.why && ![asset.description, profile?.limitation].includes(asset.why) && (
          <>
            <dt>研究用途</dt>
            <dd>{asset.why}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

// Sections are ordinary document flow. Recompute on content, font and panel
// changes. Hiding the nav must not itself cause the document to overflow.
export function DatasetNavigation({ body }: { body: RefObject<HTMLDivElement | null> }) {
  const [sections, setSections] = useState<HTMLElement[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    let nodes: HTMLElement[] = [];
    let frame = 0;
    function sync() {
      const top = el!.getBoundingClientRect().top;
      const index = nodes.reduce(
        (best, node, i) => (node.getBoundingClientRect().top <= top + 18 ? i : best),
        0,
      );
      setActive(
        el!.scrollHeight - el!.scrollTop - el!.clientHeight < 2 ? Math.max(0, nodes.length - 1) : index,
      );
    }
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const height =
          el!.clientHeight + (el!.previousElementSibling?.classList.contains("dataset-nav") ? 44 : 0);
        const list = Array.from(el!.querySelectorAll<HTMLElement>("[data-dataset-section]")).filter(
          (n) => n.offsetHeight > 0,
        );
        nodes = height > 0 && el!.scrollHeight > height + 2 && list.length > 1 ? list : [];
        setSections((old) =>
          old.length === nodes.length && old.every((item, i) => item === nodes[i]) ? old : nodes,
        );
        sync();
      });
    }
    const resize = new ResizeObserver(update);
    const observe = () => {
      resize.disconnect();
      resize.observe(el);
      for (const child of el.children) resize.observe(child);
      update();
    };
    const mutations = new MutationObserver(observe);
    mutations.observe(el, { childList: true, subtree: true });
    observe();
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      el.removeEventListener("scroll", sync);
      mutations.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [body]);
  return sections.length ? (
    <nav className="dataset-nav" aria-label="数据集章节">
      {sections.map((node, i) => (
        <button
          key={node.dataset.datasetSection}
          aria-current={i === active ? "location" : undefined}
          onClick={() => {
            const el = body.current;
            if (el)
              el.scrollTop =
                i === 0
                  ? 0
                  : el.scrollTop + node.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
          }}
        >
          {node.dataset.datasetSection}
        </button>
      ))}
    </nav>
  ) : null;
}
