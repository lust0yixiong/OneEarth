import { useState } from "react";
import { Actions, Note, type BodyProps } from "./primitives";
import type { ChartPayload, ChartPoint, ChartState } from "./types";

const frame = { left: 64, right: 625, top: 30, bottom: 210, width: 640, height: 255 };
const number = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 7 });
const axisNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumSignificantDigits: 4 });

function finite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function chartGeometry(points: readonly ChartPoint[], mean?: number) {
  let low = 0;
  let high = 0;
  let complete = points.length > 0;
  for (const point of points) {
    if (!finite(point.value)) { complete = false; continue; }
    low = Math.min(low, point.value);
    high = Math.max(high, point.value);
  }
  const meanValue = complete && finite(mean) && mean >= low && mean <= high ? mean : undefined;
  const step = (frame.right - frame.left) / Math.max(points.length, 1);
  // Normalize before subtraction so that a domain spanning both signs stays finite.
  const magnitude = Math.max(Math.abs(low), Math.abs(high)) || 1;
  const span = (high / magnitude - low / magnitude) || 1;
  const y = (value: number) => frame.bottom - (value / magnitude - low / magnitude) / span * (frame.bottom - frame.top);
  const marks = points.map((point, index) => ({ x: frame.left + (index + 0.5) * step, y: finite(point.value) ? y(point.value) : null }));
  const path = marks.map((mark, index) => mark.y === null ? "" :
    `${index > 0 && marks[index - 1].y !== null ? "L" : "M"}${mark.x} ${mark.y}`).filter(Boolean).join(" ");
  return { y, low, high, step, marks, path, meanValue };
}

export function ChartBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<ChartPayload> }) {
  const state: ChartState = view?.kind === "chart" ? view : { kind: "chart" };
  const [hovered, setHovered] = useState<number>();
  const { points, unit, valueLabel } = payload;
  const geometry = chartGeometry(points, payload.mean);
  const selected = points.findIndex(point => point.id === state.pointId);
  const active = points[hovered ?? selected];
  const line = !payload.categorical && state.style === "line";
  const compact = mode === "inline";
  const valueText = (value: number | null) => finite(value) ? [number.format(value), unit].filter(Boolean).join(" ") : "缺测";
  const axisTicks = [...new Set([0, ...[0, 0.25, 0.5, 0.75, 1].map(fraction =>
    geometry.low * (1 - fraction) + geometry.high * fraction)])].sort((left, right) => left - right);

  function indexAt(surface: HTMLButtonElement, clientX: number) {
    const bounds = surface.getBoundingClientRect();
    const x = (clientX - bounds.left) / bounds.width * frame.width;
    return Math.max(0, Math.min(points.length - 1, Math.floor((x - frame.left) / geometry.step)));
  }
  function pick(index: number) {
    if (points[index]) change?.({ ...state, pointId: points[index].id });
  }

  const svg = <svg aria-hidden="true" width={frame.width} height={frame.height}
    viewBox={compact ? "56 22 574 190" : `0 0 ${frame.width} ${frame.height}`}
    preserveAspectRatio={compact ? "none" : undefined}>
    {!compact && <text x={frame.left} y={18}>{[valueLabel, unit].filter(Boolean).join(" · ")}</text>}
    {axisTicks.map(tick => <g key={tick}>
      <line className="oe-ro-gridline" x1={frame.left} x2={frame.right} y1={geometry.y(tick)} y2={geometry.y(tick)} />
      {!compact && <text className="oe-ro-axis-label" x={frame.left - 7} y={geometry.y(tick)} dy=".34em" textAnchor="end">{axisNumber.format(tick)}</text>}
    </g>)}
    {line && <path className="oe-ro-series-line" d={geometry.path} />}
    {geometry.marks.map(({ x, y }, index) => <g key={points[index].id} data-active={index === (hovered ?? selected)}>
      {y !== null && (line
        ? <circle className="oe-ro-series-mark" cx={x} cy={y} r={index === (hovered ?? selected) ? 5 : 2.5} />
        : <rect className="oe-ro-series-mark" x={x - geometry.step * 0.33} width={geometry.step * 0.66}
            y={Math.min(y, geometry.y(0))} height={Math.max(1, Math.abs(y - geometry.y(0)))} />)}
      {y !== null && state.labels && !compact && <text className="oe-ro-value-label" x={x} y={y - 6} textAnchor="middle">{axisNumber.format(points[index].value!)}</text>}
      {!compact && index % Math.max(1, Math.ceil(points.length / 6)) === 0 &&
        <text className="oe-ro-axis-label" x={x} y={frame.bottom + 23} textAnchor="middle">{points[index].label}</text>}
    </g>)}
    {state.meanLine && geometry.meanValue !== undefined && <line className="oe-ro-mean" x1={frame.left} x2={frame.right}
      y1={geometry.y(geometry.meanValue)} y2={geometry.y(geometry.meanValue)} />}
  </svg>;

  if (!points.length) return <Note>原记录没有可显示的图表读数。</Note>;
  return <>
    {mode === "canvas" && change && <details className="oe-ro-menu oe-ro-settings">
      <summary className="oe-ro-control">图表设置</summary>
      <div>
        {!payload.categorical && <label>图形 <select value={state.style ?? "bar"} onChange={event => change({ ...state, style: event.currentTarget.value === "line" ? "line" : "bar" })}>
          <option value="bar">柱形</option><option value="line">折线</option></select></label>}
        <label><input type="checkbox" checked={!!state.labels} onChange={event => change({ ...state, labels: event.currentTarget.checked })} />数值标签</label>
        <label><input type="checkbox" disabled={geometry.meanValue === undefined} checked={geometry.meanValue !== undefined && !!state.meanLine}
          onChange={event => change({ ...state, meanLine: event.currentTarget.checked })} />均值线</label>
      </div>
    </details>}
    <figure className="oe-ro-chart" data-preview={compact}>
      {!compact && change ? <button type="button" className="oe-ro-plot" aria-label={`${valueLabel}，用左右方向键查看读数`}
        onPointerMove={event => { if (event.pointerType === "mouse") setHovered(indexAt(event.currentTarget, event.clientX)); }}
        onPointerLeave={() => setHovered(undefined)} onClick={event => pick(event.detail ? indexAt(event.currentTarget, event.clientX) : Math.max(selected, 0))}
        onKeyDown={event => {
          let index: number;
          switch (event.key) {
            case "ArrowLeft": index = Math.max(0, selected - 1); break;
            case "ArrowRight": index = Math.min(points.length - 1, selected + 1); break;
            case "Home": index = 0; break;
            case "End": index = points.length - 1; break;
            default: return;
          }
          event.preventDefault(); setHovered(undefined); pick(index);
        }}>{svg}</button> : svg}
      <figcaption>
        <span role="status">{points[selected] ? `${points[selected].label} · ${valueText(points[selected].value)}` : ""}</span>
        {hovered !== undefined && hovered !== selected && active ? <span aria-hidden="true">{active.label} · {valueText(active.value)}</span> : null}
        {!active && <span>{valueLabel}{unit && ` · ${unit}`}</span>}
        {state.meanLine && geometry.meanValue !== undefined && <span>均值 {valueText(geometry.meanValue)}</span>}
      </figcaption>
    </figure>
    {compact && payload.summary && <p className="oe-ro-text">{payload.summary}</p>}
    {points.every(point => !finite(point.value)) && <Note>原记录的图表读数均缺测。</Note>}
    {!compact && <Actions actions={actions} invoke={invoke}
      selection={points[selected] ? { pointId: points[selected].id } : undefined} />}
  </>;
}
