import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ArrowRight, Database, Layers, MapPin, X} from "lucide-react";
import {assetById, loadRemoteAssetIds} from "../domain/datasets";
import {readAccessPage} from "../domain/data-access-client";
import type {AccessPage, AccessRow} from "../domain/data-access";
import {datasetScope} from "../domain/question-scope";
import {useWorkspace} from "../domain/store";
import type {DesktopPlace} from "./desktop-place";

export type DesktopDiscoveryEntry = {query: string; place: DesktopPlace; suggestedKey?:string};

export function DesktopDiscovery({entry, close, focusInput, active, statusHost}:{
  entry: DesktopDiscoveryEntry; close: () => void; focusInput: () => void; active:boolean; statusHost:HTMLElement|null;
}) {
  const {state, inspectAsset, attachScope} = useWorkspace();
  const [data, setData] = useState<AccessPage[]>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [loading,setLoading] = useState(true);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const control = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]);
    setError("");
    setLoading(true);
    const query = {query: entry.query, source: "", type: "", page: 0, limit: 15};
    void Promise.all([
      readAccessPage({...query, section: "entities"}, signal),
      readAccessPage({...query, section: "clues"}, signal),
    ]).then(result => {
      if (!abort.signal.aborted) setData(result);
    }).catch(reason => {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "暂时无法读取资料。");
    }).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return () => abort.abort();
  }, [entry.query, attempt]);
  useEffect(() => {
    if (!active) setBusy(false);
    return () => {
      control.current?.abort();
      control.current = null;
    };
  }, [active]);
  const rows = [...new Map(data?.flatMap(page => page.rows.map(row => [row.key, row] as const))).values()];
  const selected = rows.filter(row => checked.has(row.key));
  async function useRows(chosen: AccessRow[], action: "read" | "carry") {
    if (!chosen.length || !active || control.current) return;
    const request = new AbortController();
    control.current = request;
    setBusy(true);
    setActionError("");
    try {
      const ids = chosen.map(row => row.asset.id);
      await loadRemoteAssetIds(ids, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]));
      if (request.signal.aborted) return;
      const assets = ids.map(id => assetById.get(id));
      if (assets.some((asset, i) => !asset || asset.id !== chosen[i].asset.id || (asset.version??null) !== (chosen[i].asset.version??null)))
        throw Error("资料版次已变化，请重新读取。");
      if (action === "read") inspectAsset(ids[0]);
      else {
        attachScope(...assets.map(asset => datasetScope(asset!)));
        focusInput();
      }
    } catch (cause) {
      if (!request.signal.aborted) setActionError(cause instanceof Error ? cause.message : "资料读取失败。");
    } finally {
      if (control.current === request) {
        control.current = null;
        setBusy(false);
      }
    }
  }
  const located = rows.filter(row => row.mappable === true).length;
  const sources = [...new Set(rows.map(row=>row.asset.source?.trim()).filter(Boolean))].join("、");
  const allLocatedKnown = rows.every(row=>typeof row.mappable==="boolean");
  const unavailable = data?.some(page=>Object.values(page.catalogues??{}).some(catalogue=>catalogue.state!=="ready"));
  const positionStatus = loading ? "正在读取目录" : error || !data ? "目录定位暂不可用"
    : unavailable || !allLocatedKnown ? "目录定位待核对" : !rows.length ? "本页无匹配资料"
    : located ? `本页 ${located} 份可定位` : "本页暂无目录定位";
  const date = data && [...new Set(data.map(page=>page.checkedAt?.slice(0,10)))];
  const checkedAt = date?.length===1 && /^\d{4}-\d{2}-\d{2}$/.test(date[0]) ? date[0] : null;

  return <section className="desktop-discovery" aria-label="资料发现" hidden={!active}>
    <header>
      <h2>资料发现 · {entry.place.label}</h2>
      {checkedAt && !loading && !error && <small>目录核对 · {checkedAt}</small>}
      <button type="button" className="desktop-icon" aria-label="关闭资料发现" onClick={close}><X size={17}/></button>
    </header>
    <p className="desktop-discovery-query">{entry.query}</p>
    {error && <p role="alert">{error} <button type="button" onClick={() => retry(n => n+1)}>重试</button></p>}
    {actionError && <p role="alert">{actionError}</p>}
    {loading && !error && <p role="status">正在读取资料…</p>}
    {!loading && !!data && !rows.length && !error && <p role="status">
      {unavailable?"目录状态待核对。":"目录未找到匹配资料。"}</p>}
    {!!rows.length && <>
      {!loading && !error && <p className="desktop-directory-summary">
        本页 <strong>{rows.length} 份资料</strong>{!unavailable&&allLocatedKnown&&located>0&&`，其中 ${located} 份可定位`}。
      </p>}
      <div className="desktop-material-card">
        <h3><Database size={16} aria-hidden="true"/>关联数据集</h3>
        <ul>{rows.map(row => {
          const carried = state.draftScope?.some(item => item.kind === "dataset" && item.id === row.asset.id);
          return <li key={row.key}>
            <label>
              <input type="checkbox" checked={checked.has(row.key)} aria-label={"选择 "+row.asset.title}
                onChange={event => {
                  const selected=event.currentTarget.checked;
                  setChecked(current => {
                    const next = new Set(current);
                    if (selected) next.add(row.key);
                    else next.delete(row.key);
                    return next;
                  });
                }}/>
            </label>
            <button type="button" className="desktop-material" disabled={busy}
              aria-current={entry.suggestedKey===row.key||undefined}
              onClick={() => void useRows([row], "read")}>
              <strong>{row.asset.title}</strong>
              <small>{[row.asset.source,row.asset.type,row.asset.version,carried?"已带入":""].filter(Boolean).join(" · ")}</small>
            </button>
            {!unavailable && row.mappable === true && <span className="desktop-material-location" title="目录具有空间定位信息">
              <MapPin size={14} aria-hidden="true"/><span>可定位</span>
            </span>}
          </li>;
        })}</ul>
        <footer>
          {!!selected.length && <small>已选 {selected.length} 份</small>}
          <button type="button" className="desktop-carry" disabled={!selected.length || selected.length > 10 || busy}
            onClick={() => void useRows(selected, "carry")}>带入所选资料<ArrowRight size={15}/></button>
        </footer>
      </div>
    </>}
    {active && statusHost && createPortal(<aside className="desktop-catalogue-status" aria-label="地图状态">
      <dl>
        <div><dt><MapPin size={15} aria-hidden="true"/>目录范围</dt><dd>{entry.place.label}</dd></div>
        <div><dt><Layers size={15} aria-hidden="true"/>目录定位</dt><dd role="status">{positionStatus}</dd></div>
        {!loading && !error && !unavailable && sources && <div><dt>本页来源</dt><dd>{sources}</dd></div>}
      </dl>
      <p className="desktop-directory-hidden-note">定位网格已隐藏。</p>
      <p>目录定位仅供参考，网格不代表实测覆盖。</p>
    </aside>,statusHost)}
  </section>;
}
