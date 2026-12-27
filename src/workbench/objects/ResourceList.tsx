import { ChevronLeft, ChevronRight } from "lucide-react";
import { Actions, Note, toggleIds, type BodyProps } from "./primitives";
import type { ResourceListPayload, ResourceListState } from "./types";

const pageSize = 50;
const collator = new Intl.Collator("zh-CN", { numeric: true });

export function resourcePage(payload: Readonly<ResourceListPayload>, state: ResourceListState) {
  const query = state.query?.trim().toLocaleLowerCase();
  const items = payload.items.filter(item => {
    if (state.type && item.type !== state.type) return false;
    return !query || [item.title, item.type, item.source, item.summary].some(value => value?.toLocaleLowerCase().includes(query));
  });
  if (state.order === "type") items.sort((left, right) => {
    if (!left.type || !right.type) return Number(!left.type) - Number(!right.type);
    return collator.compare(left.type, right.type);
  });
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const requestedPage = state.page ?? 1;
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pages)) : 1;
  return { items, pages, page, current: items.slice((page - 1) * pageSize, page * pageSize) };
}

export function ResourceBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<ResourceListPayload> }) {
  const state: ResourceListState = view?.kind === "resources" ? view : { kind: "resources" };
  const preview = mode === "inline";
  const canvas = mode === "canvas";
  const { items, pages, page, current } = resourcePage(payload, state);
  const visibleItems = preview ? payload.items.slice(0, 4) : current;
  const types = [...new Set(payload.items.flatMap(item => item.type ? [item.type] : []))];
  const chosen = new Set(state.itemIds);
  const selected = state.itemIds?.length ? items.filter(item => chosen.has(item.id)) : items;

  return <>
    {!preview && change && payload.items.length > 0 && <div className="oe-ro-tools">
      {canvas && <label>查找材料 <input type="search" value={state.query ?? ""} onChange={event => change({ ...state, query: event.currentTarget.value, page: 1 })} /></label>}
      {canvas && types.length > 0 && <label>类型 <select value={types.includes(state.type ?? "") ? state.type : ""}
        onChange={event => change({ ...state, type: event.currentTarget.value || undefined, page: 1 })}>
        <option value="">全部</option>{types.map(type => <option key={type} value={type}>{type}</option>)}
      </select></label>}
      <label>排序 <select value={state.order ?? "original"} onChange={event => change({ ...state, page: 1,
        order: event.currentTarget.value === "type" ? "type" : "original" })}>
        <option value="original">原始顺序</option><option value="type">按类型</option>
      </select></label>
      {!canvas && (state.query || state.type) && <button type="button" className="oe-ro-control"
        onClick={() => change({ ...state, page: 1, query: undefined, type: undefined })}>清除筛选</button>}
    </div>}
    {visibleItems.length ? <ul className="oe-ro-list">{visibleItems.map(item =>
      <li key={item.id} data-located={item.id === payload.locatedItemId} data-selected={canvas && chosen.has(item.id)}>
        {canvas && change && <label className="oe-ro-check"><input type="checkbox" aria-label={`选择 ${item.title}`} checked={chosen.has(item.id)}
          onChange={event => change({ ...state, itemIds: toggleIds(state.itemIds ?? [], [item.id], event.currentTarget.checked) })} /></label>}
        <div><strong>{item.title}</strong>
          {(item.type || item.source) && <p className="oe-ro-source">{[item.type, item.source].filter(Boolean).join(" · ")}</p>}
          {!preview && item.summary && <p className="oe-ro-text">{item.summary}</p>}
          {!preview && <Actions actions={actions} invoke={invoke} target={item.id} />}
        </div>
      </li>)}</ul> : <Note>{payload.items.length ? "已核材料中没有符合条件的条目。" : "原记录没有可显示的材料。"}</Note>}
    {!preview && pages > 1 && <nav className="oe-ro-paging" aria-label="材料分页">
      <button type="button" className="oe-ro-icon" aria-label="上一页" disabled={!change || page <= 1}
        onClick={() => change?.({ ...state, page: page - 1 })}><ChevronLeft aria-hidden="true" /></button>
      <output aria-live="polite">第 {page} / {pages} 页</output>
      <button type="button" className="oe-ro-icon" aria-label="下一页" disabled={!change || page >= pages}
        onClick={() => change?.({ ...state, page: page + 1 })}><ChevronRight aria-hidden="true" /></button>
    </nav>}
    {!preview && <Actions actions={actions} invoke={invoke} kinds={canvas ? undefined : ["source", "related", "copy", "download"]}
      blocked={selected.length ? undefined : ["copy", "download"]} selection={{ itemIds: selected.map(item => item.id) }} />}
  </>;
}
