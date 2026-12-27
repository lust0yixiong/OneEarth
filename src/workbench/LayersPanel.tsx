import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Globe2, MapPin, MapPinned } from "lucide-react";
import { accountSignal } from "../domain/account-runtime";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { cellAt } from "../data/evidence/research-grid.mjs";
import { isImerg, previewLayer, readLayers, type LayerPreview, type SpatialLayer } from "./layers";
import { isEmbedding, readEmbedding, readEmbeddingOptions, type EmbeddingOption } from "./embedding";
import "./embedding-panel.css";

type PanelProps = {
  selected?: CoverageSelection;
  preview?: LayerPreview;
  setPreview: (value: LayerPreview | undefined) => void;
};

function containsPoint({ bounds: [west, south, east, north] }: EmbeddingOption, { point: [lon, lat] }: CoverageSelection) {
  return lat >= south && lat <= north && (west <= east ? lon >= west && lon <= east : lon >= west || lon <= east);
}

function centerInCell(option: EmbeddingOption, selection: CoverageSelection) {
  return cellAt(option.center, selection.grid) === selection.id;
}

function initialOption(options: EmbeddingOption[], selected?: CoverageSelection, previous?: EmbeddingOption) {
  const last = options.find(item => item.key === previous?.key && item.route === previous.route);
  if (!selected) return last ?? options[0];
  if (last && containsPoint(last, selected)) return last;
  return options.find(item => containsPoint(item, selected))
    ?? options.find(item => centerInCell(item, selected)) ?? last ?? options[0];
}

function previewContext(option: EmbeddingOption, selected?: CoverageSelection) {
  if (!selected) return "未选网格，将显示完整图层范围。";
  if (containsPoint(option, selected)) return "选格位置在图层边界内，局部可能没有数据。";
  if (centerInCell(option, selected)) return "图层中心在所选网格内，选点在图层边界外。";
  return "所选位置在图层边界外，预览时将定位到图层。";
}

function frameLabel(item: EmbeddingOption) {
  if (item.kind === "city" || !item.date) return item.label;
  const [year, month, day] = item.date.split("-");
  return `${year} 年 ${Number(month)} 月 ${Number(day)} 日`;
}

function degrees(value: number, lon: boolean) {
  const direction = value === 0 ? "" : lon ? value < 0 ? "W" : "E" : value < 0 ? "S" : "N";
  return Math.abs(value).toFixed(2) + "°" + direction;
}

function EmbeddingPanel({ layer, selected, preview, setPreview }: PanelProps & { layer: SpatialLayer }) {
  const [options, setOptions] = useState<EmbeddingOption[]>();
  const [key, setKey] = useState("");
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined);
  const last = preview?.layer.id === layer.id && preview.layer.version === layer.version &&
    preview.layer.entity_id === layer.entity_id ? preview.embedding : undefined;
  const preferred = useRef(last);
  const point = useRef(selected);
  // Parent keys each viewer by layer/version and selection. Cancel before a
  // late image can be displayed in the next layer, location or workspace.
  useLayoutEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, accountSignal]);
    void readEmbeddingOptions(layer, signal).then(items => {
      if (signal.aborted) return;
      if (!items.length) throw Error("图层暂未发布可预览的区域或时相。");
      const frames = items[0].kind === "forest" ? [...items].sort((a,b) => (a.date ?? "").localeCompare(b.date ?? "")) : items;
      setOptions(frames);
      setKey(initialOption(frames, point.current, preferred.current).key);
    }).catch(() => {
      if (!signal.aborted) setError("暂时无法核对该图层的可用范围，请重新读取。");
    });
    return () => request.abort();
  }, [layer, retry]);

  function cancel() {
    pending.current?.abort();
    pending.current = undefined;
    setBusy(false);
    setError("");
  }
  function choose(next: EmbeddingOption) {
    if (next.key === key) return;
    cancel();
    setKey(next.key);
    if (preview) setPreview(undefined);
  }
  function display(event: FormEvent, option: EmbeddingOption) {
    event.preventDefault();
    if (pending.current || accountSignal.aborted) return;
    const request = new AbortController();
    pending.current = request;
    const signal = AbortSignal.any([request.signal, accountSignal]);
    setBusy(true);
    setError("");
    void readEmbedding(layer, option, signal).then(embedding => {
      if (signal.aborted || pending.current !== request) {
        embedding.image.close();
        return;
      }
      if (embedding.route !== option.route || embedding.key !== option.key || embedding.date !== option.date ||
          embedding.kind !== option.kind || embedding.revision !== option.revision ||
          embedding.image.width !== option.width || embedding.image.height !== option.height) {
        embedding.image.close();
        throw Error("图层内容已变化。");
      }
      setPreview({ layer, day: option.date ?? "", chunks: 1, embedding });
    }).catch(() => {
      if (signal.aborted || pending.current !== request) return;
      setError("未能读取所选区域的图像，请重试或重新选择图层。");
    }).finally(() => {
      if (pending.current === request && !signal.aborted) {
        pending.current = undefined;
        setBusy(false);
      }
    });
  }

  if (!options) return error ? <div className="oe-embedding-error">
    <p role="alert">{error}</p>
    <button className="v21-link" type="button" onClick={() => { setError(""); setRetry(n => n + 1); }}>重读图层范围</button>
  </div> : <p className="v21-muted" role="status">正在核对图层范围…</p>;

  const position = options.findIndex(item => item.key === key);
  const option = options[position];
  if (!option) return <p role="alert">所选内容已更新，请重新选择图层。</p>;
  const forest = option.kind === "forest";
  const [west,south,east,north] = option.bounds;
  return <form className="oe-embedding-view" onSubmit={e => display(e,option)}>
    <label>
      <span>{forest ? "森林影像日期" : "城市"}</span>
      <select value={key} onChange={event => {
        const next = options.find(item => item.key === event.target.value);
        if (next) choose(next);
      }}>
        {options.map(item => <option key={item.key} value={item.key}>{frameLabel(item)}</option>)}
      </select>
    </label>
    {forest && options.length > 1 && <div className="oe-embedding-steps">
      <button type="button" aria-label="上一期" title="上一期" disabled={position <= 0} onClick={() => choose(options[position-1])}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span>{position + 1} / {options.length}</span>
      <button type="button" aria-label="下一期" title="下一期" disabled={position + 1 >= options.length} onClick={() => choose(options[position+1])}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>}
    <section className="oe-embedding-bounds" aria-label="预览范围">
      <h3><MapPin size={16} aria-hidden="true" />{forest ? layer.title.replace(/^OneEarth\//i,"") : option.label}</h3>
      <p>{degrees(west,true)} – {degrees(east,true)}<wbr />　{degrees(south,false)} – {degrees(north,false)}</p>
      <p role="status">{previewContext(option,selected)}</p>
    </section>
    <p className="v21-muted">{forest
      ? "颜色表示森林嵌入特征的相对差异，不能直接换算为物理量。"
      : "图层未标注观测日期。点表示地块的投影中心，颜色反映嵌入特征差异，不能据此判定用地类别。"}</p>
    {error && <p role="alert">{error}</p>}
    <div className="oe-embedding-actions">
      <button type="submit" className="v21-primary" disabled={busy}>
        <Globe2 size={16} aria-hidden="true" />{busy ? "正在读取图层…" : "预览完整图层"}
      </button>
      {busy ? <button type="button" className="v21-link" onClick={cancel}>取消</button> :
        preview && <button type="button" className="v21-link" onClick={() => setPreview(undefined)}>移除预览</button>}
    </div>
  </form>;
}

export function LayersPanel({ selected, preview, setPreview }: PanelProps) {
  const [layers, setLayers] = useState<SpatialLayer[]>();
  const [error, setError] = useState("");
  const [load, retry] = useState(0);
  const [selectedId, setSelectedId] = useState(preview?.layer.id ?? "");
  const [date, setDate] = useState(preview?.day ?? "");
  const pending = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const active = layers?.find(layer => layer.id === selectedId);
  const imerg = !!active && isImerg(active);
  const months = active?.displayScope?.months;
  const choice = imerg && months?.includes(date.slice(0, 7)) ? date.slice(0, 7) : "";
  const selectionKey = JSON.stringify([selected?.grid.key,selected?.id,selected?.point]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    void readLayers(signal).then(value => { if (!signal.aborted) setLayers(value); })
      .catch(error => { if (!signal.aborted) setError(error instanceof Error ? error.message : "图层目录暂不可用。"); });
    return () => controller.abort();
  }, [load]);
  useLayoutEffect(() => {
    setBusy(false);
    return () => pending.current?.abort();
  }, [selectionKey]);
  useEffect(() => {
    if (!active?.displayScope) return;
    const timeout = setTimeout(() => {
      pending.current?.abort(); setBusy(false); setPreview(undefined);
      setLayers(undefined); setSelectedId(""); setDate(""); retry(value => value + 1);
    }, Math.max(0, Date.parse(active.displayScope.expiresAt) - Date.now()));
    return () => clearTimeout(timeout);
  }, [active?.displayScope, setPreview]);
  function clearSelectionPreview() {
    pending.current?.abort();
    setError(""); setBusy(false); setPreview(undefined);
  }
  function selectLayer(id: string) {
    clearSelectionPreview();
    setSelectedId(id); setDate("");
  }
  function previewSelected(event: FormEvent) {
    event.preventDefault();
    const layer = layers?.find(item => item.id === selectedId);
    if (!layer || !selected || isEmbedding(layer) || !date || (imerg && !choice) || busy) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setPreview(undefined);
    setBusy(true); setError("");
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    void previewLayer(layer, selected, date, signal).then(value => {
      if (!signal.aborted) setPreview(value);
    }).catch(error => { if (!signal.aborted) setError(error instanceof Error ? error.message : "该图层暂不可预览。"); })
      .finally(() => { if (!signal.aborted) setBusy(false); });
  }
  return <div className="v21-layer-fields oe-layer-panel">
    <p className="v21-muted">仅预览图层，不会改变已采用的研究范围。</p>
    {!layers ? error
      ? <button className="v21-link" type="button" onClick={() => { setError(""); retry(value => value + 1); }}>重读图层目录</button>
      : <p role="status">正在读取图层目录…</p>
      : !layers.length ? <p className="v21-muted">未返回可预览的图层。</p> : <>
        <label>图层<select value={active?.id ?? ""} onChange={event => selectLayer(event.target.value)}>
          <option value="">选择图层</option>{layers.map(layer => <option key={layer.id} value={layer.id}>{layer.title}</option>)}
        </select></label>
        {!active && layers.filter(isEmbedding).map(layer =>
          <button type="button" className="oe-layer-link" key={layer.id} onClick={() => selectLayer(layer.id)}>
            <MapPinned size={17} aria-hidden="true" />
            <span>{layer.title.replace(/^OneEarth\//i,"")}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>)}
        {active && (isEmbedding(active)
          ? <EmbeddingPanel key={JSON.stringify([active.id,active.entity_id,active.version,selectionKey])}
              layer={active} selected={selected} preview={preview} setPreview={setPreview} />
          : <form className="oe-layer-classic" onSubmit={previewSelected}>
            {imerg ? <label>图层月份<select required value={choice} onChange={event => {
              clearSelectionPreview(); setDate(event.target.value ? event.target.value + "-01" : "");
            }}><option value="">选择月份</option>{months?.map(month => <option key={month}>{month}</option>)}</select></label> :
              <label>图层日期<input type="date" required value={date} onChange={event => {
                clearSelectionPreview(); setDate(event.target.value);
              }}/></label>}
            {imerg && !months?.length && <p role="status">当前图层没有已核准的预览范围。</p>}
            {!selected && <p className="v21-muted">请先在地球选格。</p>}
            <button className="v21-primary" type="submit" disabled={busy || !date || !selectedId || !selected || (imerg && !choice)}>{busy ? "正在读取…" : "预览图层分块"}</button>
            {preview && <button className="v21-link" type="button" onClick={() => setPreview(undefined)}>移除预览</button>}
          </form>)}
      </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
