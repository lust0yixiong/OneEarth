import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Globe2 } from "lucide-react";
import { TableResult } from "./Table";
import { useSurface } from "./context";
import { FocusView } from "./FocusView";
import {
  clock,
  hours,
  methods,
  changeMethod,
  shanghai,
  coordinates,
  type HourlySelection,
} from "../domain/hourly-selection";
import { frames, hourlyResult } from "../domain/hourly-rain";
import base from "./yangtze-map.json" with { type: "json" };

const bands = [0.1, 0.5, 1, 2, 4, 8, 12, 20];
const colors = ["#9cdecf", "#63c9b9", "#25ad9b", "#0e8790", "#21669b", "#544995", "#923e88", "#b63464"];
function pixel(i: number) {
  return [(i % 49) * 12 + 6, Math.floor(i / 49) * 14 + 7];
}
function mapPoint([lon, lat]: number[]) {
  return [(lon - 114) * 48 + 6, (36 - lat) * 56 + 7];
}
function path(lines: number[][][]) {
  return lines.map((line) => "M" + line.map((pt) => mapPoint(pt).join(",")).join("L")).join("");
}
const geography = Object.fromEntries(Object.entries(base).map(([key, lines]) => [key, path(lines)]));
const cities: [string, number, number][] = [
  ["杭州", 120.16, 30.25],
  ["南京", 118.8, 32.06],
  ["上海", 121.47, 31.23],
  ["宁波", 121.55, 29.87],
  ["合肥", 117.23, 31.82],
  ["南通", 120.89, 31.98],
  ["温州", 120.7, 28],
  ["苏州", 120.59, 31.3],
  ["盐城", 120.15, 33.35],
  ["黄山", 118.34, 29.72],
  ["台州", 121.42, 28.66],
];
export function HourlyMap() {
  const { hourly, setHourly } = useSurface();
  const s = hourly!;
  const [playing, play] = useState(false);
  const [pending, setPending] = useState<{ from: HourlySelection; cell: number } | null>(null);
  const target = pending?.from === s ? pending.cell : null;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setHourly({ ...s, hour: (s.hour + 1) % 24 }), 1150);
    return () => clearTimeout(timer);
  }, [playing, s]);
  const frame = frames[s.hour];
  const tiles = useMemo(
    () =>
      frame.map((rain, i) => {
        if (rain < bands[0]) return null;
        const [x, y] = pixel(i);
        return (
          <rect
            key={i}
            x={x - 6}
            y={y - 7}
            width={12.15}
            height={14.15}
            fill={colors[bands.filter((v) => v <= rain).length - 1]}
          />
        );
      }),
    [frame],
  );
  const [x, y] = pixel(s.cell);
  function seek(h: number) {
    play(false);
    setHourly({ ...s, hour: (h + 24) % 24 });
  }
  function choose(cell: number) {
    play(false);
    if (s.method === "manual" && s.hours.length > 0 && s.cell !== cell) {
      setPending({ from: s, cell });
      return;
    }
    setPending(null);
    setHourly({ ...s, cell });
  }
  return (
    <section className="hourly-map" aria-label="长三角降水空间分布">
      <header>
        <b>长三角逐时降水</b>
        <span>ERA5 · 0.25°</span>
        <FocusView label="地图" />
        <button aria-label="返回数据地球" title="返回数据地球" onClick={() => setHourly(null)}>
          <Globe2 />
        </button>
      </header>
      <div className="rain-field">
        <svg
          viewBox="0 0 588 630"
          preserveAspectRatio="xMidYMid slice"
          role="application"
          aria-label="点击查看格点，方向键移动，Esc 恢复框选区"
          tabIndex={0}
          onKeyDown={(e) => {
            const cell = s.cell < 0 ? shanghai : s.cell;
            const next: Record<string, number> = {
              ArrowUp: cell - 49,
              ArrowDown: cell + 49,
              ArrowLeft: cell % 49 ? cell - 1 : cell,
              ArrowRight: cell % 49 < 48 ? cell + 1 : cell,
              Escape: -1,
            };
            if (!Object.hasOwn(next, e.key)) return;
            e.preventDefault();
            if ((next[e.key] >= 0 && next[e.key] < 2205) || e.key === "Escape") choose(next[e.key]);
          }}
          onClick={(e) => {
            const matrix = e.currentTarget.getScreenCTM();
            if (!matrix) return;
            const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
            if (p.x >= 0 && p.x < 588 && p.y >= 0 && p.y < 630)
              choose(Math.floor(p.y / 14) * 49 + Math.floor(p.x / 12));
          }}
        >
          <path d={geography.land} fill="#f6f6ee" stroke="#9cb6c0" strokeWidth=".7" />
          <path d={geography.lakes} fill="#daebf3" stroke="#9cb6c0" strokeWidth=".6" />
          <path d={geography.rivers_lake_centerlines} fill="none" stroke="#a5c6d4" strokeWidth=".8" />
          <g opacity=".82">{tiles}</g>
          {cities.map(([name, lon, lat]) => {
            const [x, y] = mapPoint([lon, lat]);
            return (
              <g
                key={name}
                transform={"translate(" + x + "," + y + ")"}
                stroke="white"
                paintOrder="stroke"
                fill="#183954"
              >
                <circle r={2.5} strokeWidth={2} />
                <text x={6} y={3} strokeWidth={3}>
                  {name}
                </text>
              </g>
            );
          })}
          <rect
            x={240}
            y={196}
            width={132}
            height={126}
            stroke={s.cell < 0 ? "#133354" : "#496579"}
            strokeDasharray={s.cell < 0 ? "" : "5 4"}
            strokeWidth={1.4}
            fill="none"
          />
          {s.cell >= 0 && (
            <g>
              <rect x={x - 6} y={y - 7} width={12} height={14} stroke="white" fill="none" strokeWidth={3} />
              <circle cx={x} cy={y} r={4} fill="#d68a2f" stroke="#133354" />
            </g>
          )}
        </svg>
        <div className="rain-presets">
          <button aria-pressed={s.cell === -1} onClick={() => choose(-1)}>
            框选区
          </button>
          <button aria-pressed={s.cell === shanghai} onClick={() => choose(shanghai)}>
            上海附近
          </button>
        </div>
      </div>
      {target !== null ? (
        <div className="rain-decision" role="group" aria-label="切换地点后的计算方式">
          <span aria-live="polite">
            换到{target === -1 ? "框选区" : target === shanghai ? "上海附近" : coordinates(target)}
            后，怎么算？
          </span>
          <button
            onClick={() => {
              setPending(null);
              setHourly({ ...s, cell: target });
            }}
          >
            沿用这 {s.hours.length} 个时段
          </button>
          <button
            onClick={() => {
              setPending(null);
              setHourly({ ...changeMethod(s, "top"), cell: target, count: s.hours.length });
            }}
          >
            重新取前 {s.hours.length}
          </button>
          <button onClick={() => setPending(null)}>取消</button>
        </div>
      ) : (
        <div className="rain-key">
          <span>小时降水量 · mm</span>
          {bands.map((b, i) => (
            <span key={b} style={{ borderTopColor: colors[i] }}>
              {b === 20 ? "20+" : b}
            </span>
          ))}
        </div>
      )}
      <footer>
        <span>
          09 月 16 日 · 北京时间
          <b>
            {clock(s.hour)}–{clock(s.hour + 1)}
          </b>
        </span>
        <button title="上一小时" onClick={() => seek(s.hour - 1)}>
          <ChevronLeft />
        </button>
        <button aria-label={playing ? "暂停" : "播放"} onClick={() => play(!playing)}>
          {playing ? <Pause /> : <Play />}
        </button>
        <button title="下一小时" onClick={() => seek(s.hour + 1)}>
          <ChevronRight />
        </button>
        <input
          type="range"
          min="0"
          max="23"
          aria-label="显示时段"
          value={s.hour}
          onChange={(e) => seek(+e.target.value)}
        />
      </footer>
    </section>
  );
}

export function HourlyChart() {
  const { hourly, setHourly, draft } = useSurface(),
    s = hourly!;
  const r = hourlyResult(s);
  const useMethod = (method: HourlySelection["method"]) => setHourly(changeMethod(s, method));
  const total = r.values.reduce((a, b) => a + b, 0);
  const rows = [
    ["北京时间", "降水量 (mm)", "全天占比 (%)"],
    ...hours.map((h) => [
      clock(h) + "–" + clock(h + 1),
      r.values[h].toFixed(6),
      total ? ((100 * r.values[h]) / total).toFixed(2) : "—",
    ]),
  ];
  return (
    <TableResult
      rows={rows}
      title={r.label}
      source="ERA5 · 2024-09-16"
      startAsChart
      temporal={{
        cell: s.cell,
        hour: s.hour,
        included: r.selected,
        manual: s.method === "manual",
        choose: (h) => setHourly({ ...s, hour: h }),
        change: (h, checked) =>
          setHourly({
            ...changeMethod(s, "manual"),
            hours: checked ? [...r.selected, h] : r.selected.filter((i) => i !== h),
            hour: h,
          }),
        header: (
          <div className="rain-label">
            <span>{coordinates(s.cell)}</span>
            <b>
              {r.period}　{r.values[s.hour].toFixed(2)} mm
            </b>
          </div>
        ),
        footer: (showTable) => (
          <>
            <div className="rain-label">
              <select
                value={s.method}
                aria-label="计算方法"
                onChange={(e) => {
                  useMethod(e.target.value as HourlySelection["method"]);
                  if (e.target.value === "manual") showTable();
                }}
              >
                {Object.entries(methods).map(([id, label]) => (
                  <option key={id} value={id}>
                    {id === "top" ? "雨量最大" : label}
                  </option>
                ))}
              </select>
              {s.method === "top" && (
                <select
                  aria-label="雨量最大小时数"
                  value={s.count ?? 3}
                  onChange={(e) => setHourly({ ...s, count: Number(e.target.value) })}
                >
                  {hours.map((h) => (
                    <option key={h} value={h + 1}>
                      {h + 1} 小时
                    </option>
                  ))}
                </select>
              )}
              <b>{r.sum === null ? "请在表内选择时段" : r.sum + " mm"}</b>
            </div>
            <details>
              <summary>数据和计算方法</summary>
              <p>
                ARCO-ERA5 · total_precipitation，0.25° 逐时再分析。北京时间 2024 年 9 月 16 日。
                {s.cell < 0 ? "取框内 99 个格点，逐小时按纬度余弦加权求均值。" : "取单格点，不代表全市。"}
                先按未舍入值选时并求和，再保留两位小数。
              </p>
              <a href="/atlas/era5-sources.json" target="_blank" rel="noreferrer">
                逐小时来源与校验值 ↗
              </a>
            </details>
            <button
              className="rain-follow"
              onClick={() =>
                draft(
                  s.method === "manual"
                    ? "我手选的几个小时合计下了多少雨？"
                    : "请按当前的计算方法核对累计降水量，并列出纳入计算的时段。",
                )
              }
            >
              核对这些时段的累计雨量 ↗
            </button>
          </>
        ),
      }}
    />
  );
}
