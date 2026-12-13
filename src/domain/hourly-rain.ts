import raw from "./slices/era5-20240916.json" with { type: "json" };
import {
  hours,
  methodLabel,
  coordinates,
  place,
  clock,
  validHourlySelection,
  type HourlySelection,
} from "./hourly-selection";

export const frames = raw as number[][];
const cells = Array.from({ length: 99 }, (_, j) => {
  const y = 14 + Math.floor(j / 11);
  return { index: y * 49 + 20 + (j % 11), weight: Math.cos(((36 - y / 4) * Math.PI) / 180) };
});
const norm = cells.reduce((s, c) => s + c.weight, 0);
const region = frames.map((frame) => cells.reduce((s, c) => s + c.weight * frame[c.index], 0) / norm);
export function hourlyResult(input: HourlySelection) {
  if (!validHourlySelection(input)) throw Error("当前时段或点位无效");
  const { cell, method, hour } = input;
  const values = cell === -1 ? region : frames.map((f) => f[cell]);
  const selected =
    method === "top"
      ? [...hours]
          .sort((a, b) => values[b] - values[a] || a - b)
          .slice(0, input.count ?? 3)
          .sort((a, b) => a - b)
      : method === "threshold"
        ? hours.filter((h) => values[h] >= 5)
        : method === "manual"
          ? [...input.hours].sort((a, b) => a - b)
          : hours;
  const sum =
    method === "manual" && !selected.length ? null : selected.reduce((s, i) => s + values[i], 0).toFixed(2);
  return {
    values,
    selected,
    sum,
    period: clock(hour) + "–" + clock(hour + 1),
    label: place(cell),
    coordinates: coordinates(cell),
  };
}
// Recompute from the packaged source on both ends. The request contains no measurements.
export function describeHourlySelection(input: HourlySelection) {
  const r = hourlyResult(input);
  return {
    dataset: input.dataset,
    source: "ERA5 total_precipitation · ARCO-ERA5 · 0.25° · 2024-09-16 北京时间，单位 mm，逐时再分析切片",
    location: r.label + " " + r.coordinates,
    aggregation:
      input.cell === -1 ? "格点中心落在闭区间内，按纬度余弦加权逐时求均值" : "单个格点，不能代表整座城市",
    previewHour: r.period,
    seriesByStartHour: r.values.map((x) => +x.toFixed(6)),
    method: methodLabel(input),
    hoursByStart: r.selected,
    totalMm: r.sum,
    note: "从 00:00 开始，每小时一个值，先按未舍入值筛选并累加，最后保留两位。手选只说明时段，不推断原因。界面选择供指代，用户明确提出的新算法优先。",
  };
}
