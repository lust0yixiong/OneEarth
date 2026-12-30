import {doiResolverUrl} from "../domain/paper-record";
import {usageText} from "./discovery-summary";
import {readCurrentPapers} from "../domain/current-paper-client";
import {geoInterpolate,geoDistance} from "d3-geo";
import "./linked-map.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { accountSignal } from "../domain/account-runtime";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { comparisonCell, createComparisonAction, currentComparison, requestComparison,
  type ComparisonAction, type ComparisonEndpoint, type ComparisonEntry, type ComparisonOffer, type ComparisonView } from "./comparison";
import type { coverageAccess, CoverageHead } from "./coverage";
import { gridMarkers, gridRead, gridSourceAllowed } from "./grid-workspace";
import { useGridWorkspace } from "./use-grid-workspace";
import { useObjectAvailability, type ObjectCanvasSlot } from "./workspace-ui/object-canvas";
import type { MapCamera, MapEndpoints } from "./GeoView";

const messages = {
  denied: "当前工作区无权读取此对照。",
  expired: "原对照范围已过期，请返回重新查找。",
  conflict: "对照版本已变化，请返回重新查找。",
  invalid: "服务未确认此对照请求。",
  missing: "未找到本次对照回执，请返回重新查找。",
  unavailable: "对照暂不可用。",
  unsupported: "暂未提供此对照。",
};
const cameraFor = (endpoint: ComparisonEndpoint): MapCamera => ({
  center: comparisonCell(endpoint.cell).point, zoom: 2.2,
});
function pairCamera(view:ComparisonView):MapCamera {
  const [a,b]=view.endpoints.map(e=>comparisonCell(e.cell).point);
  const angle=geoDistance(a,b);
  const center=geoInterpolate(a,b)(0.5);
  return {center,zoom:Math.max(1, Math.min(2.2, .78 / Math.max(.05,Math.sin(angle/2))))};
}
function coordinates(endpoint:ComparisonEndpoint) {
  const [lon,lat]=comparisonCell(endpoint.cell).point;
  return Math.abs(lon).toFixed(2)+"°"+(lon<0?"W":"E")+" · "+Math.abs(lat).toFixed(2)+"°"+(lat<0?"S":"N");
}
type View = { state: "pending" } | { state: "unknown" } | { state: keyof typeof messages } | ComparisonView;

export function useComparisonExpiry(expires: number | undefined) {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (expires === undefined || expires <= at) return;
    const timer = setTimeout(() => setAt(Date.now()), Math.min(2147483647, Math.max(0, expires - Date.now())));
    return () => clearTimeout(timer);
  }, [expires, at]);
  return expires !== undefined && Math.max(at, Date.now()) >= expires;
}

export function ComparisonReading({ entry, access, head, active, denied, onMap, onEndpoints, onFocus, onInvalid, onResearch, canvas }: {
  onResearch?: (question:string)=>void;
  entry: ComparisonEntry;
  access: ReturnType<typeof coverageAccess>;
  head?: CoverageHead;
  active: boolean;
  denied?: boolean;
  onMap: (selections: CoverageSelection[]) => void;
  onEndpoints: (markers: MapEndpoints | undefined) => void;
  onFocus: (camera: MapCamera) => void;
  onInvalid: (offer: ComparisonOffer) => void;
  canvas?: ObjectCanvasSlot;
}) {
  const [label,setLabel]=useState<{assetId:string;title:string}>();
  const [view, setView] = useState<View>({ state: "pending" });
  const pending = useRef<ComparisonAction | undefined>(undefined);
  const opened = useRef<ComparisonEntry | undefined>(undefined);
  const actionFlight = useRef<AbortController | undefined>(undefined);
  const invalidated = useRef(false);
  const initial = useRef<ComparisonView | undefined>(undefined);
  const placed = useRef<ComparisonView | undefined>(undefined);
  const latest = useRef({ head, denied, onInvalid });
  useLayoutEffect(() => { latest.current = { head, denied, onInvalid }; }, [head, denied, onInvalid]);
  const grids = useGridWorkspace(access, head, denied);
  const expired = useComparisonExpiry(Date.parse(view.state === "ready" ? view.expiresAt : entry.offer.expiresAt));
  const ready = !denied && !expired && view.state === "ready" && currentComparison(view, head) ? view : undefined;

  function invalidate() {
    if (invalidated.current) return;
    invalidated.current = true;
    pending.current = undefined;
    initial.current = undefined;
    placed.current = undefined;
    grids.clear();
    latest.current.onInvalid(entry.offer);
  }

  async function apply(action: ComparisonAction, reread: boolean) {
    if (invalidated.current || accountSignal.aborted || latest.current.denied || actionFlight.current || (!reread && pending.current)) return;
    if (!currentComparison(entry.offer, latest.current.head)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    pending.current = action;
    actionFlight.current = controller;
    setView({ state: "pending" });
    try {
      const result = await requestComparison(entry, action, reread, signal);
      if (signal.aborted || invalidated.current) return;
      if (result.state === "ready" && latest.current.head && !currentComparison(result, latest.current.head)) {
        setView({ state: "conflict" }); invalidate();
      } else {
        if (result.state === "ready" && action.kind === "open") initial.current = result;
        setView(result);
        if (result.state === "conflict" || result.state === "expired" || result.state === "denied" || result.state === "missing") invalidate();
      }
      if (result.state !== "unknown") pending.current = undefined;
    } catch {
      if (!signal.aborted) setView({ state: "unknown" });
    } finally {
      if (actionFlight.current === controller) actionFlight.current = undefined;
    }
  }

  // Moving from a search to the comparison projection invalidates the viewport
  // for a frame. Wait for the new head; never reissue an accepted action on pan.
  useEffect(() => () => {
    actionFlight.current?.abort();
    actionFlight.current = undefined;
    pending.current = undefined;
    opened.current = undefined;
  }, [entry]);
  useEffect(() => {
    if (!active || denied || expired || opened.current === entry || !currentComparison(entry.offer,head)) return;
    const begin = setTimeout(() => {
      if (opened.current === entry || invalidated.current || latest.current.denied ||
          accountSignal.aborted || !currentComparison(entry.offer,latest.current.head)) return;
      opened.current = entry;
      void apply(createComparisonAction(entry,"open"),false);
    },0);
    return () => clearTimeout(begin);
  },[entry,active,denied,expired,head]);

  useEffect(() => {
    const basis = view.state === "ready" ? view : entry.offer;
    if (!denied && !expired && (!head || currentComparison(basis, head))) return;
    actionFlight.current?.abort();
    actionFlight.current = undefined;
    pending.current = undefined;
    setView({ state: denied ? "denied" : expired ? "expired" : "conflict" });
    invalidate();
  }, [denied, expired, head, entry, view.state === "ready" ? view : undefined]);

  useEffect(() => {
    if (!ready || placed.current === ready) return;
    placed.current = ready;
    const [a, b] = ready.endpoints;
    grids.open({ selection: comparisonCell(a.cell), filters: entry.filters, camera: cameraFor(a) }, head,
      { selection: comparisonCell(b.cell), filters: entry.filters, camera: cameraFor(b) });
    onFocus(pairCamera(ready));
  }, [ready, entry.filters, grids.open, head, onFocus]);

  useLayoutEffect(() => {
    onMap(active && ready && placed.current === ready ? gridMarkers(grids.state) : []);
    return () => onMap([]);
  }, [active, ready, grids.state, onMap]);

  useLayoutEffect(() => {
    if (!active || !ready || placed.current !== ready) return;
    const endpoints = ready.endpoints.map(endpoint => ({
      id: endpoint.memberId, side: endpoint.side, cellKey: endpoint.cell, point: comparisonCell(endpoint.cell).point,
    }));
    onEndpoints({ endpoints, activeId: ready.endpoints[grids.state.focus === "A" ? 0 : 1].memberId, activate: event => {
      const endpoint = ready.endpoints.find(item => item.memberId === event.id && item.side === event.side);
      if (!endpoint || !currentComparison(ready, latest.current.head) || latest.current.denied || accountSignal.aborted) return;
      grids.focus(endpoint.side);
      onFocus(cameraFor(endpoint));
    } });
    return () => onEndpoints(undefined);
  }, [active, ready, grids.state, grids.focus, onEndpoints, onFocus]);

  const shownId=ready?.endpoints[0]?.assetId;
  useEffect(()=>{
    if (!active || !shownId || accountSignal.aborted) return;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,accountSignal]);
    void readCurrentPapers([shownId],signal,entry.offer.head).then(page=>{
      const record=page.records.find(r=>r.id===shownId);
      if (!signal.aborted && record) setLabel({assetId:shownId,title:record.need.product});
    }).catch(()=>{});
    return ()=>controller.abort();
  },[shownId,active,entry.offer]);
  // Changing the map camera temporarily clears viewport freshness. Reserving
  // the reading space independently avoids a resize / revalidation cycle.
  useObjectAvailability(canvas, active && view.state === "ready" && !denied && !expired);
  if (!active) return null;
  if (denied) return <p role="alert">{messages.denied}</p>;
  if (expired) return <p role="status">{messages.expired}</p>;
  if (view.state === "pending") return <p role="status">正在核对入口范围…</p>;
  if (view.state === "unknown") return <p role="status">本次对照回执待核对。 {pending.current &&
    <button type="button" onClick={() => { if (pending.current) void apply(pending.current, true); }}>重读回执</button>}</p>;
  if (view.state !== "ready") return <p role="status">{messages[view.state]}</p>;
  if (!ready || placed.current !== ready) return <p role="status">当前对照版本未核实。</p>;

  function focus(endpoint: ComparisonEndpoint) {
    grids.focus(endpoint.side);
    onFocus(cameraFor(endpoint));
  }
  return <section className="oe-pair">
    <p className="v21-muted">{ready.mode === "entry" ? ready.studies ? "首页共用 DOI" : "当前检索范围" : "已扩展至同组获准资料"} · {ready.groups.length===1?"两端位于同一网格":"跨网格对照"}</p>
    <h3>{shownId && label?.assetId===shownId ? label.title : "同一数据集的不同研究用法"}</h3>
    <p className="oe-pair-note">地图定位到论文研究区所在的 H3 二级网格。坐标表示网格中心。</p>
    <div className="oe-pair-tabs" aria-label="双端对照" onKeyDown={event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next = ready.endpoints[grids.state.focus === "A" ? 1 : 0];
      focus(next);
      event.currentTarget.querySelector<HTMLButtonElement>(`[data-side="${next.side}"]`)?.focus();
    }}>{ready.endpoints.map(endpoint => <button key={endpoint.side} type="button" data-side={endpoint.side}
      aria-pressed={endpoint.side === grids.state.focus} onClick={() => focus(endpoint)}><span>端点 {endpoint.side}</span>
      <small>{coordinates(endpoint)}</small><small>数据集发布年　{endpoint.publicationYear ?? "待核"}</small></button>)}</div>
    {ready.studies && <div className="oe-pair-research">
      {doiResolverUrl(ready.endpoints[0].datasetId) && <a href={doiResolverUrl(ready.endpoints[0].datasetId)} target="_blank" rel="noreferrer">数据集 DOI ↗</a>}
      {ready.studies.map((study,i)=><article key={study.memberId} data-focused={ready.endpoints[i].side===grids.state.focus}>
        <strong>{ready.endpoints[i].side} · {study.title}</strong>
        {study.usage && <p>{usageText(study.usage)}</p>}
        {study.variables && <p>变量 · {study.variables}</p>}
        {study.doi && <a href={doiResolverUrl(study.doi)} target="_blank" rel="noreferrer">论文原页 ↗</a>}
      </article>)}
    </div>}
    {ready.endpoints.map(endpoint => <section key={endpoint.memberId} hidden={endpoint.side !== grids.state.focus}>
      <div className="oe-cell-summary"><strong>端点 {endpoint.side} · 格内资料</strong>
      <EndpointStatus endpoint={endpoint} state={gridRead(grids.state.slots[endpoint.side], head)} /></div>
    </section>)}
    <div className="oe-pair-actions"><button type="button" onClick={()=>onFocus(pairCamera(ready))}>同屏查看</button>
    {ready.studies && onResearch && <button type="button" onClick={()=>{
      if(!currentComparison(ready,latest.current.head)||latest.current.denied||accountSignal.aborted)return;
      const places=ready.studies!.map((study,i)=>ready.endpoints[i].side+"（研究区网格中心 "+coordinates(ready.endpoints[i])+"）《"+study.title+"》");
      onResearch(["请从已发布的资料中核对数据集 "+ready.endpoints[0].datasetId+" 在以下两地的研究用法。",...places,
        "比较研究问题、变量、时间范围和适用限制，列出论文依据。网格中心仅用于定位，请核实实际研究区。"].join("\n"));
    }}>起草对照问题</button>}
    {ready.nextCursor && ready.actions.includes("read") && <button type="button" onClick={() => {
      void apply(createComparisonAction(entry, "read", ready, initial.current, ready.nextCursor), false);
    }}>换一组对照</button>}
    {ready.mode === "entry" && ready.actions.includes("expand") && <button type="button" onClick={() => {
      void apply(createComparisonAction(entry, "expand", ready), false);
    }}>扩展到同组资料 →</button>}
    {ready.mode === "expanded" && ready.actions.includes("return") && <button type="button" onClick={() => {
      void apply(createComparisonAction(entry, "return", ready, initial.current), false);
    }}>回到原范围</button>}
    </div>
  </section>;
}

function EndpointStatus({ endpoint, state }: { endpoint: ComparisonEndpoint; state: ReturnType<typeof gridRead> }) {
  if (state.state === "failure") return <p role="alert">{state.failure.message}</p>;
  if (state.state === "loading" || state.state === "empty") return <p role="status">正在核对原格覆盖…</p>;
  if (state.state === "changed" || state.state === "unknown") return <p role="status">原格覆盖版本未核实。</p>;
  if (state.state !== "ready") return null;
  const data = state.data;
  if (gridSourceAllowed(data, endpoint.assetId, false) || gridSourceAllowed(data, endpoint.assetId, true)) return <p>该数据集也在此格的目录覆盖范围内。</p>;
  if (data.productIssue) return <p role="status">{data.productIssue.message}</p>;
  if (data.products?.length === 0) return <p>当前格没有返回可显示的来源。</p>;
  return <p role="status">本格未核实该数据集的登记覆盖。</p>;
}
