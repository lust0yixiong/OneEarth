import { Component, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChartNoAxesColumn, ChartSpline, Table2, MessageSquarePlus, ArrowDown, ArrowUp } from "lucide-react";
import { validAnswerSelection } from "../domain/answer-selection";
import { Result, exportFile } from "./Result";
import { useSurface } from "./context";
import { usePlotHeight } from "./usePlotHeight";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLOT_VIEW_WIDTH = 590;
const PLOT_BASE_LEFT = 60;
const PLOT_MAX_LEFT = 160;
const PLOT_RIGHT_PAD = 20;
const PLOT_BASE_HEIGHT = 225;
const PLOT_TOP = 30;
const PLOT_BASE_BOTTOM = 192;
const PLOT_BASE_SPAN = PLOT_BASE_BOTTOM - PLOT_TOP;
const PLOT_BASE_HIT_HEIGHT = 179;
const PLOT_BASE_X_LABEL_Y = 214;
const EXPORT_HEADER_HEIGHT = 28;
const EXPORT_TITLE_LINE_HEIGHT = 18;
const EXPORT_TITLE_FONT_SIZE = 13;

function charUnits(ch: string): number {
  return ch.charCodeAt(0) > 0xff || /[A-Zmw@%]/.test(ch) ? 1.04 : 0.62;
}

function textUnits(text: string): number {
  let total = 0;
  for (const ch of text) total += charUnits(ch);
  return total;
}

function truncateLabel(text: string, maxUnits: number): string {
  if (textUnits(text) <= maxUnits) return text;
  const limit = Math.max(1, maxUnits - 1);
  let acc = 0;
  let out = "";
  for (const ch of text) {
    const w = charUnits(ch);
    if (acc + w > limit) break;
    out += ch;
    acc += w;
  }
  return (out || text.slice(0, 1)) + "…";
}

function formatAxisNumber(v: number): string {
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e6 || abs < 1e-3) {
    return v
      .toExponential(2)
      .replace(/(\.\d*?[1-9])0+e/, "$1e")
      .replace(/\.0+e/, "e")
      .replace("e+", "e");
  }
  return String(+v.toPrecision(4));
}

function wrapSvgTitle(text: string, maxWidth: number, fontFamily: string): string[] {
  const ctx = document.createElement("canvas").getContext("2d");
  if (ctx) ctx.font = `600 ${EXPORT_TITLE_FONT_SIZE}px ${fontFamily}`;
  const width = (s: string) => ctx?.measureText(s).width ?? Array.from(s).length * EXPORT_TITLE_FONT_SIZE;
  const lines: string[] = [];
  let line = "";
  for (const ch of text.trim()) {
    if (line && width(line + ch) > maxWidth) {
      lines.push(line.trimEnd());
      line = "";
    }
    if (line || ch.trim()) line += ch;
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

function parseViewBox(svg: SVGSVGElement): [number, number, number, number] {
  const parts = (svg.getAttribute("viewBox") || "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
    return [parts[0], parts[1], parts[2], parts[3]];
  }
  return [0, 0, PLOT_VIEW_WIDTH, PLOT_BASE_HEIGHT];
}

export function serializeChartSvg(svg: SVGSVGElement, titleText: string): string {
  const [vx, vy, vw, vh] = parseViewBox(svg);
  const svgStyle = typeof getComputedStyle === "function" ? getComputedStyle(svg) : null;
  const token = (name: string, fallback: string) => svgStyle?.getPropertyValue(name).trim() || fallback;
  const primary = token("--oe-primary", "#087376");
  const gold = token("--oe-gold", "#d68a2f");
  const muted = token("--oe-muted", "#506779");
  const ink = token("--oe-ink", "#133354");
  const rule = token("--oe-rule", "#dbe5eb");
  const sampleText = svg.querySelector("text");
  const textStyle = sampleText && typeof getComputedStyle === "function" ? getComputedStyle(sampleText) : null;
  const fontFamily = (textStyle?.fontFamily || "sans-serif").replace(/[{}<>]/g, "");
  const fontSize = textStyle?.fontSize || "13px";
  const textFill = textStyle?.fill && textStyle.fill !== "none" ? textStyle.fill : muted;
  const strokeWidth = svgStyle?.strokeWidth || "1px";

  const node = svg.cloneNode(true) as SVGSVGElement;
  const resolveColor = (value: string) =>
    value
      .replaceAll("var(--oe-primary)", primary)
      .replaceAll("var(--oe-gold)", gold)
      .replaceAll("var(--oe-muted)", muted)
      .replaceAll("var(--oe-ink)", ink)
      .replaceAll("var(--oe-rule)", rule);
  for (const el of node.querySelectorAll("*")) {
    for (const attr of ["fill", "stroke"] as const) {
      const raw = el.getAttribute(attr);
      if (raw && raw.includes("var(")) el.setAttribute(attr, resolveColor(raw));
    }
    el.removeAttribute("tabindex");
  }

  const titleLines = wrapSvgTitle(titleText, vw - 24, fontFamily);
  const headerHeight = EXPORT_HEADER_HEIGHT + (titleLines.length - 1) * EXPORT_TITLE_LINE_HEIGHT;
  const exportY = vy - headerHeight;
  const exportHeight = vh + headerHeight;
  node.setAttribute("xmlns", SVG_NS);
  node.setAttribute("viewBox", `${vx} ${exportY} ${vw} ${exportHeight}`);
  node.setAttribute("width", String(vw));
  node.setAttribute("height", String(exportHeight));
  node.setAttribute(
    "style",
    `background:white;stroke-width:${strokeWidth};--oe-primary:${primary};--oe-gold:${gold};--oe-muted:${muted};--oe-ink:${ink};--oe-rule:${rule}`,
  );

  const styleEl = document.createElementNS(SVG_NS, "style");
  styleEl.textContent =
    `text{fill:${textFill};font-family:${fontFamily};font-size:${fontSize};}` +
    `.oe-export-title{fill:${ink};font-family:${fontFamily};font-size:${EXPORT_TITLE_FONT_SIZE}px;font-weight:600;}`;
  const backdrop = document.createElementNS(SVG_NS, "rect");
  backdrop.setAttribute("x", String(vx));
  backdrop.setAttribute("y", String(exportY));
  backdrop.setAttribute("width", String(vw));
  backdrop.setAttribute("height", String(exportHeight));
  backdrop.setAttribute("fill", "#ffffff");
  node.prepend(styleEl, backdrop);

  const heading = document.createElementNS(SVG_NS, "text");
  heading.setAttribute("class", "oe-export-title");
  heading.setAttribute("x", String(vx + 10));
  if (titleLines.length === 1) {
    heading.setAttribute("y", String(vy - 8));
    heading.textContent = titleLines[0];
  } else {
    heading.setAttribute("y", String(exportY + 18));
    titleLines.forEach((line, idx) => {
      const span = document.createElementNS(SVG_NS, "tspan");
      span.setAttribute("x", String(vx + 10));
      span.setAttribute("y", String(exportY + 18 + idx * EXPORT_TITLE_LINE_HEIGHT));
      span.textContent = line;
      heading.append(span);
    });
  }
  node.append(heading);
  return new XMLSerializer().serializeToString(node);
}

export function cellValue(raw: string) {
  const s = raw
    .replace(/〔\d+〕/g, "")
    .replaceAll("**", "")
    .trim();
  return /^[+\-]?(\d+(\.\d+)?|\.\d+)(e[+\-]?\d+)?$/i.test(s) && Number.isFinite(+s) ? +s : null;
}
function safeField(s: string) {
  return (/^[\s]*[=+@-]/.test(s) && cellValue(s) === null ? "'" : "") + s.replace(/[\n\t\r]/g, " ");
}
export function numericColumns([headers, ...data]: string[][]) {
  return headers
    .map((_, i) => i)
    .filter((c) => c > 0 && data.length > 1 && data.every((row) => cellValue(row[c] || "") !== null));
}
class GraphBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <>
        <div role="alert" className="oe-graph-error">
          绘图未完成，数据表仍可查看。
          <button onClick={() => this.setState({ failed: false })}>重试绘图</button>
        </div>
        {this.props.fallback}
      </>
    ) : (
      this.props.children
    );
  }
}

function FallbackTable({ draw }: { draw: () => ReactNode }) {
  return draw();
}

export function TableResult({
  rows,
  inline,
  title,
  initial = true,
  source = "本轮回答",
  startAsChart = false,
  startAsLine = false,
  origin,
  ordinal = 0,
  temporal,
}: {
  rows: string[][];
  inline?: (s: string) => ReactNode;
  title: string;
  initial?: boolean;
  source?: string;
  startAsChart?: boolean;
  startAsLine?: boolean;
  origin?: string;
  ordinal?: number;
  temporal?: {
    cell: number;
    hour: number;
    included: number[];
    manual: boolean;
    applyRows: (rows:number[])=>void;
    choose: (hour: number) => void;
    change: (hour: number, checked: boolean) => void;
    header: ReactNode;
    footer: (showTable: () => void) => ReactNode;
  };
}) {
  const shell = useSurface();
  const [headers, ...data] = rows;
  const columns = numericColumns(rows);
  const [column, choose] = useState(columns[0]),
    [chart, plot] = useState(startAsChart && !!columns.length),
    [line, asLine] = useState(startAsLine);
  const [sort, order] = useState({ by: -1, dir: 1 });
  const [marked, mark] = useState<number[]>([]),
    [focus, point] = useState<number | null>(null),
    [query, search] = useState("");
  const [hidden, hide] = useState<number[]>([]);
  const [minimum, setMinimum] = useState("");
  const [options, setOptions] = useState(false);
  const [lastCell, setCell] = useState(temporal?.cell);
  if (lastCell !== temporal?.cell) {
    setCell(temporal?.cell);
    mark([]);
    search("");
    setMinimum("");
    point(null);
  }
  const visible = data
    .map((_, id) => id)
    .filter((id) => minimum === "" || (cellValue(data[id][column]) ?? -Infinity) >= Number(minimum))
    .filter((id) => data[id].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (sort.by >= 0)
    visible.sort((a, b) => {
      const x = data[a][sort.by] || "",
        y = data[b][sort.by] || "",
        m = cellValue(x),
        n = cellValue(y);
      return sort.dir * (m !== null && n !== null ? m - n : x.localeCompare(y, "zh-CN", { numeric: true }));
    });
  const picks = visible.filter((i) => marked.includes(i)),
    scope = marked.length ? picks : visible;
  const shownColumns = headers.map((_, i) => i).filter((i) => !hidden.includes(i));
  const matrix = [headers, ...scope.map((i) => data[i])].map((row) => shownColumns.map((i) => row[i] ?? ""));
  const scroll = useRef<HTMLDivElement>(null);
  const scrollPos = useRef([0, 0]);
  useLayoutEffect(() => {
    if (!temporal || !shell) return;
    shell.selectHours(marked.length || query || minimum ? { cell: temporal.cell, hours: scope } : null);
    return () => shell.selectHours(null);
  }, [marked, query, minimum, temporal?.cell, sort, column]);
  function mountTable(node: HTMLDivElement | null) {
    if (!node || scroll.current === node) return;
    scroll.current = node;
    if (scrollPos.current[0] || scrollPos.current[1]) {
      node.scrollTop = scrollPos.current[0];
      node.scrollLeft = scrollPos.current[1];
    } else if (temporal) {
      const row = node.querySelector<HTMLElement>('tr[data-current="true"]');
      if (row)
        node.scrollTop = Math.max(
          0,
          row.getBoundingClientRect().top - node.getBoundingClientRect().top - node.clientHeight / 2,
        );
    }
  }
  const summary = matrix.map((r) => r.map(safeField).join("\t")).join("\n");
  const display = chart && columns.includes(column);
  const { graph, attach, extra } = usePlotHeight({
    viewWidth: PLOT_VIEW_WIDTH,
    baseHeight: PLOT_BASE_HEIGHT,
    active: display && scope.length > 0,
  });
  const conditions=[query.trim(),minimum && headers[column]+" ≥ "+minimum].filter(Boolean).join(" · ");
  const matched=visible.length?visible.length+" 行匹配":"无匹配行";
  const intersection=marked.length?"其中选中 "+picks.length+" 行":"";
  const tag=conditions && marked.length ? matched+" · "+intersection :
    (conditions?"筛选后 ":marked.length?"选中 ":"")+scope.length+" 行";
  const series = display ? scope.map((i) => cellValue(data[i][column])!) : [];
  const hi = Math.max(0, ...series),
    lo = Math.min(0, ...series),
    unit = hi - lo || 1;
  const yTicks = [lo, (lo + hi) / 2, hi];
  const yTickKey = yTicks.map(formatAxisNumber).join("|");
  const [plotMetrics, setPlotMetrics] = useState({ left: PLOT_BASE_LEFT, fontSize: 14 });
  useLayoutEffect(() => {
    if (!display || !graph) {
      setPlotMetrics((prev) =>
        prev.left === PLOT_BASE_LEFT && prev.fontSize === 14 ? prev : { left: PLOT_BASE_LEFT, fontSize: 14 },
      );
      return;
    }
    const sync = () => {
      let maxYWidth = 0;
      let fontSize = 14;
      const yNodes = graph.querySelectorAll<SVGTextElement>('text[text-anchor="end"]');
      yNodes.forEach((node, idx) => {
        if (idx === 0 && typeof getComputedStyle === "function") {
          const parsed = Number.parseFloat(getComputedStyle(node).fontSize);
          if (Number.isFinite(parsed) && parsed > 0) fontSize = parsed;
        }
        try {
          const w = node.getBBox().width;
          if (Number.isFinite(w) && w > maxYWidth) maxYWidth = w;
        } catch {
          // Non-rendered SVG environments fall back to base left margin.
        }
      });
      const left = Math.min(PLOT_MAX_LEFT, Math.max(PLOT_BASE_LEFT, Math.ceil(maxYWidth) + 12));
      setPlotMetrics((prev) => (prev.left === left && prev.fontSize === fontSize ? prev : { left, fontSize }));
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(graph);
    return () => observer.disconnect();
  }, [display, graph, yTickKey, extra]);
  const plotLeft = plotMetrics.left;
  const plotWidth = PLOT_VIEW_WIDTH - plotLeft - PLOT_RIGHT_PAD;
  const plotBottom = PLOT_BASE_BOTTOM + extra,
    plotSpan = PLOT_BASE_SPAN + extra;
  const y = (v: number) => plotBottom - (plotSpan * (v - lo)) / unit,
    dx = plotWidth / Math.max(1, series.length);
  const maxXLabels = temporal
    ? Math.max(2, Math.floor(plotWidth / Math.max(plotMetrics.fontSize * 2.6, 40)))
    : Math.max(2, Math.min(5, Math.floor(plotWidth / Math.max(plotMetrics.fontSize * 5.2, 84))));
  const xStep = temporal
    ? Math.max(2, Math.ceil(series.length / maxXLabels))
    : Math.max(1, Math.ceil(series.length / maxXLabels));
  const xTickGap = 12;
  const xTickSlotWidth = dx * xStep - xTickGap;
  const xLeftBound = plotLeft + 2;
  const xRightBound = PLOT_VIEW_WIDTH - 4;
  useLayoutEffect(() => point(null), [temporal?.hour]);
  const selected =
    focus !== null && scope.includes(focus)
      ? focus
      : temporal && scope.includes(temporal.hour)
        ? temporal.hour
        : scope[0];
  const playback=temporal?shell?.resultControls:undefined;
  const [slot,setSlot]=useState("");
  const bindPlayback=playback?.bindSlot;
  const bindSlot=useCallback((id:string)=>{
    setSlot(id);
    bindPlayback?.(id);
  },[bindPlayback]);
  const publish=shell?.setTableFilter;
  const focused=!!slot && shell?.active===slot && shell.layout!=="chat";
  const applyRows=temporal?.applyRows;
  const filtered=!!conditions || !!(applyRows && marked.length);
  const count=conditions?visible.length:picks.length;
  const detail=filtered && focused ? [
    conditions,conditions && matched,conditions && intersection,
    visible.length>0 && marked.length>0 && !picks.length && "已选行不在当前筛选结果中",
    applyRows && scope.map(i=>data[i][0]).join(" · ")
  ].filter(Boolean).join(" · ") : "";
  useLayoutEffect(()=>{
    if(!publish || !focused || !filtered)return;
    // A filter changes visible rows. Explicit answer references have a separate owner.
    const current={slot,count,detail,
      clear:()=>{search("");setMinimum("");if(applyRows)mark([]);},
      apply:applyRows?{enabled:scope.length>0,run:()=>applyRows(scope)}:undefined};
    publish(current);
    return ()=>publish(prev=>prev===current?null:prev);
  },[publish,focused,filtered,slot,detail,count,scope.length,applyRows,marked,sort,column,query,minimum]);
  const showTable=playback?.showTable;
  useLayoutEffect(()=>{
    if(!showTable || display)return;
    showTable(true);
    return ()=>showTable(false);
  },[display,showTable]);
  const selection = { taskId: origin, table: ordinal, rows: scope, ...(display ? { column } : {}) };
  const attached=useRef<NonNullable<typeof shell.selection>|null>(null);
  useLayoutEffect(()=>{
    if(attached.current && attached.current!==shell?.selection){
      attached.current=null;
      mark([]);
    }
  },[shell?.selection]);
  function selectRows(next:number[]){
    mark(next);
    if(!shell || temporal || !origin)return;
    const picked={taskId:origin,table:ordinal,rows:next};
    const cells=[headers,...next.map(i=>data[i])];
    if(validAnswerSelection(picked) && headers.length<=16 &&
      cells.reduce((sum,row)=>sum+row.join("\t").length+4*headers.length,0)<3100){
      attached.current=picked;
      shell.citeRows(picked,false);
    }else if(shell.selection && shell.selection===attached.current){
      attached.current=null;
      shell.citeRows(null);
    }
  }
  const caption = temporal
    ? display
      ? column === 1
        ? "逐时降水量"
        : "逐时降水占比"
      : "逐时降水明细"
    : display
      ? headers[column]
      : title;
  const label = caption + " · " + tag;
  const [originalView, setOriginalView] = useState<boolean | null>(null);
  const switchView = (next: boolean) => {
    if (next === display) return;
    if (next && hidden.includes(column)) {
      const first = columns.find((c) => !hidden.includes(c));
      if (first === undefined) return;
      choose(first);
    }
    setOriginalView(originalView === null ? display : null);
    point(null);
    plot(next);
  };
  const preview = display
    ? (line ? "折线图" : "柱状图") +
      " · " +
      tag +
      "\n" +
      (selected === undefined ? "" : data[selected][0] + "　" + data[selected][column])
    : [matrix[0], ...matrix.slice(1, 4)].map((r) => r.join("　")).join("\n");
  const toggleColumn = (i: number) =>
    hide(hidden.includes(i) ? hidden.filter((c) => c !== i) : [...hidden, i]);
  const cite = () => {
    if(validAnswerSelection(selection) && headers.length<=16 && summary.length+matrix.length*headers.length*4<3100){
      attached.current=selection;
      shell.citeRows(selection);
    }else shell.draft("请分析" + title + "（" + source + "，" + tag + "）\n" + summary);
  };
  function table(full = false) {
    return (
      <div
        className="result-table"
        ref={mountTable}
        onScroll={(e) => {
          scrollPos.current = [e.currentTarget.scrollTop, e.currentTarget.scrollLeft];
        }}
      >
        <table>
          <thead>
            <tr>
              {full && <th scope="col">选择</th>}
              {temporal?.manual && <th scope="col">计入</th>}
              {headers.map(
                (h, i) =>
                  !hidden.includes(i) && (
                    <th
                      scope="col"
                      key={i}
                      aria-sort={sort.by === i ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
                    >
                      {full ? (
                        <button onClick={() => order({ by: i, dir: sort.by === i ? -sort.dir : 1 })}>
                          {h}
                          {sort.by === i && (sort.dir === 1 ? <ArrowUp /> : <ArrowDown />)}
                        </button>
                      ) : (
                        h
                      )}
                    </th>
                  ),
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((i) => (
              <tr key={i} data-current={temporal?.hour === i} data-picked={marked.includes(i)}>
                {full && (
                  <th scope="row">
                    <input
                      type="checkbox"
                      aria-label={"选择第 " + (i + 1) + " 行"}
                      checked={marked.includes(i)}
                      onChange={() =>
                        selectRows(marked.includes(i) ? marked.filter((j) => j !== i) : [...marked, i])
                      }
                    />
                  </th>
                )}
                {temporal?.manual && (
                  <td>
                    <input
                      aria-label={"手选 " + data[i][0].slice(0, 5)}
                      type="checkbox"
                      checked={temporal.included.includes(i)}
                      onChange={(e) => temporal.change(i, e.target.checked)}
                    />
                  </td>
                )}
                {headers.map(
                  (_, c) =>
                    !hidden.includes(c) && (
                      <td key={c}>
                        {temporal && c === 0 ? (
                          <button onClick={() => temporal.choose(i)}>{data[i][0]}</button>
                        ) : inline ? (
                          inline(data[i][c] || "")
                        ) : (
                          data[i][c]
                        )}
                      </td>
                    ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p>当前筛选下没有记录。</p>}
      </div>
    );
  }
  function controls(canvas = false) {
    return (
      <>
        {canvas && display && columns.length > 1 && (
          <select
            aria-label="数值列"
            value={column}
            onChange={(e) => {
              choose(+e.target.value);
              setMinimum("");
            }}
          >
            {columns
              .filter((i) => !hidden.includes(i))
              .map((i) => (
                <option value={i} key={i}>
                  {headers[i]}
                </option>
              ))}
          </select>
        )}
        {canvas && display && (
          <button
            aria-label={line ? "柱状图" : "折线图"}
            title={line ? "柱状图" : "折线图"}
            onClick={() => asLine(!line)}
          >
            {line ? <ChartNoAxesColumn /> : <ChartSpline />}
          </button>
        )}
        {columns.length > 0 && (
          <button
            title={display ? (temporal ? "查看逐时表" : "查看数据表") : temporal ? "查看图表" : "绘制图表"}
            aria-label={
              display ? (temporal ? "查看逐时表" : "查看数据表") : temporal ? "查看图表" : "绘制图表"
            }
            disabled={!display && (!scope.length || columns.every((c) => hidden.includes(c)))}
            onClick={() => switchView(!display)}
          >
            {display ? <Table2 /> : <ChartNoAxesColumn />}
          </button>
        )}
        {!temporal && shell && scope.length > 0 && summary.length <= 3200 && (
          <button title="引用所示数据" aria-label="引用所示数据" onClick={cite}>
            <MessageSquarePlus />
          </button>
        )}
      </>
    );
  }
  return (
    <Result
      bindSlot={bindSlot}
      view={() => ({
        kind: display ? "Chart" : "DataTable",
        ...(display ? { chartStyle: line ? ("line" as const) : ("bar" as const) } : {}),
        ...(origin ? { table: ordinal + 1 } : {}),
      })}
      icon={display ? ChartNoAxesColumn : Table2}
      title={label}
      preview={{
        label: temporal
          ? title
          : display && selected !== undefined
            ? data[selected][0] + " · " + data[selected][column]
            : headers.slice(0, 3).join("、"),
        prefix: temporal ? "研究区域　" : display ? caption + "　" : "表中字段　",
        summary: preview,
        content:
          display && series.length > 0 ? (
            <svg className="oe-inline-spark" viewBox="0 0 300 70" role="img" aria-label={caption}>
              {line ? (
                <polyline
                  points={series
                    .map((v, i) => [((i + 0.5) * 300) / series.length, 65 - (60 * (v - lo)) / unit].join(","))
                    .join(" ")}
                  fill="none"
                  stroke="#097472"
                  strokeWidth="2"
                />
              ) : (
                series.map((v, i) => (
                  <rect
                    key={i}
                    x={((i + 0.1) * 300) / series.length}
                    width={240 / series.length}
                    y={65 - ((Math.max(v, 0) - lo) * 60) / unit}
                    height={Math.max(1, (Math.abs(v) * 60) / unit)}
                    fill={scope[i] === selected ? "#cf8925" : "#258784"}
                  />
                ))
              )}
            </svg>
          ) : undefined,
      }}
      configure={
        columns.length
          ? (command) => {
              if (command === "table") {
                switchView(false);
                return true;
              }
              if (command === "selected" && !marked.length) return false;
              if (!scope.length || columns.every((i) => hidden.includes(i))) return false;
              if (!display) switchView(true);
              if (command === "line" || command === "bar") asLine(command === "line");
              return true;
            }
          : undefined
      }
      initial={initial}
      source={source}
      origin={origin}
      rowScope={
        !temporal && (marked.length || query.trim() || minimum)
          ? validAnswerSelection(selection) &&
            headers.length <= 16 &&
            summary.length + matrix.length * headers.length * 4 < 3100
            ? selection
            : null
          : undefined
      }
      extra={controls()}
      stageActions={controls(true)}
      back={originalView === null ? undefined : () => switchView(originalView)}
      downloadLabel={display ? "下载图表 SVG" : "下载数据表 CSV"}
      cite={!temporal && shell && scope.length > 0 && summary.length <= 3200 ? cite : undefined}
      summary={summary}
      download={
        display && !scope.length
          ? undefined
          : () => {
              if (display) {
                if (!graph) return;
                const exportTitle =
                  conditions || marked.length
                    ? `${caption} · ${source} · ${tag}`
                    : `${caption} · ${source}`;
                exportFile(serializeChartSvg(graph, exportTitle), "OneEarth.svg", "image/svg+xml");
                return;
              }
              exportFile(
                "\uFEFF" +
                  matrix
                    .map((row) => row.map((field) => '"' + safeField(field).replaceAll('"', '""') + '"').join(","))
                    .join("\r\n"),
                "OneEarth-" + title.slice(0, 24) + ".csv",
                "text/csv;charset=utf-8",
              );
            }
      }
    >
      {(full) => (
        <div className={temporal ? "oe-hour-chart" : "oe-series"}>
          {temporal && (!display || (selected === temporal.hour && column === 1)) && temporal.header}
          {!display && (
            <div className="result-filter">
              {full && (
                <button aria-expanded={options} onClick={() => setOptions(!options)}>
                  筛选与列
                </button>
              )}
              {full && (
                <input
                  type="search"
                  placeholder="筛选当前结果"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              )}
              {full && options && (
                <div className="oe-table-options">
                  {columns.length > 0 && (
                    <label>
                      {headers[column]} ≥{" "}
                      <input
                        type="number"
                        value={minimum}
                        aria-label="数值下限"
                        onChange={(e) => setMinimum(e.target.value)}
                      />
                    </label>
                  )}
                  {headers.map(
                    (h, i) =>
                      i > 0 && (
                        <label key={i}>
                          <input
                            type="checkbox"
                            checked={!hidden.includes(i)}
                            disabled={
                              !hidden.includes(i) &&
                              (shownColumns.length <= 2 || (i === column && minimum !== ""))
                            }
                            onChange={() => toggleColumn(i)}
                          />
                          {h}
                        </label>
                      ),
                  )}
                </div>
              )}
              {(query || minimum || hidden.length > 0) && (
                <button
                  onClick={() => {
                    search("");
                    setMinimum("");
                    hide([]);
                  }}
                >
                  清除筛选
                </button>
              )}
              {!!marked.length && <button onClick={() => selectRows([])}>取消选择（{marked.length}）</button>}
              {sort.by >= 0 && <button onClick={() => order({ by: -1, dir: 1 })}>原始顺序</button>}
            </div>
          )}
          {display ? (
            !scope.length ? (
              <button onClick={() => switchView(false)}>没有可绘制的行，返回表格</button>
            ) : (
              <GraphBoundary fallback={<FallbackTable draw={() => table(full)} />}>
                <div className="result-chart" data-playback-for={playback?.id}>
                  {(!temporal || selected !== temporal.hour || column !== 1) && (
                    <div>
                      {selected !== undefined && (
                        <>
                          {data[selected][0]}
                          {" · "}
                          <b>
                            {headers[column]}{" "}
                            {temporal ? Number(data[selected][column]).toFixed(2) : data[selected][column]}
                          </b>
                        </>
                      )}
                    </div>
                  )}
                  <svg
                    ref={attach}
                    viewBox={`0 0 ${PLOT_VIEW_WIDTH} ${PLOT_BASE_HEIGHT + extra}`}
                    role="group"
                    aria-label={caption}
                  >
                    {yTicks.map((v, i) => (
                      <g key={i}>
                        <path d={`M${plotLeft} ${y(v)}h${plotWidth}`} stroke="#dbe5eb" />
                        <text x={plotLeft - 6} y={y(v) + 4} textAnchor="end">
                          {formatAxisNumber(v)}
                        </text>
                      </g>
                    ))}
                    {line && (
                      <polyline
                        points={series.map((v, i) => [plotLeft + dx * (i + 0.5), y(v)].join(",")).join(" ")}
                        stroke="var(--oe-primary)"
                        fill="none"
                        strokeWidth={2}
                      />
                    )}
                    {series.map((v, i) => {
                      const id = scope[i],
                        x = plotLeft + dx * (i + 0.5),
                        name = data[id][0] + " " + data[id][column];
                      const showXLabel = i % xStep === 0;
                      const slotHalf = Math.max(plotMetrics.fontSize, xTickSlotWidth / 2);
                      const edgeAvail =
                        i === 0
                          ? xStep < series.length
                            ? plotLeft + dx * (xStep + 0.5) - slotHalf - xTickGap - xLeftBound
                            : xRightBound - xLeftBound
                          : i + xStep >= series.length
                            ? xRightBound - (x - dx * xStep + slotHalf + xTickGap)
                            : xTickSlotWidth;
                      const xLabelMaxWidth = Math.max(plotMetrics.fontSize * 2, Math.min(xTickSlotWidth, edgeAvail));
                      const xLabelUnits = Math.min(
                        8,
                        Math.max(2, Math.floor(xLabelMaxWidth / (plotMetrics.fontSize * 1.06))),
                      );
                      const xLabelText = showXLabel
                        ? temporal
                          ? data[id][0].slice(0, 2)
                          : truncateLabel(data[id][0], xLabelUnits)
                        : "";
                      const xLabelHalf = (textUnits(xLabelText) * plotMetrics.fontSize * 1.06) / 2;
                      const xLabelX = Math.min(
                        xRightBound - xLabelHalf,
                        Math.max(xLeftBound + xLabelHalf, x),
                      );
                      return (
                        <g
                          key={id}
                          tabIndex={0}
                          aria-label={name}
                          onMouseEnter={() => point(id)}
                          onFocus={() => point(id)}
                          role="button"
                          onMouseLeave={() => temporal && point(null)}
                          onClick={() => {
                            point(id);
                            temporal?.choose(id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              point(id);
                              temporal?.choose(id);
                            }
                          }}
                          fill={
                            id === selected
                              ? "var(--oe-gold)"
                              : temporal && !temporal.included.includes(id)
                                ? "#96c6c6"
                                : "#198683"
                          }
                        >
                          <title>{name}</title>
                          {line ? (
                            <circle cx={x} cy={y(v)} r={id === selected ? 5 : 3} />
                          ) : (
                            <rect
                              x={x - dx * 0.36}
                              y={Math.min(y(v), y(0))}
                              width={dx * 0.72}
                              height={Math.max(1, Math.abs(y(v) - y(0)))}
                              rx={Math.min(2, dx * 0.15)}
                            />
                          )}
                          <rect
                            x={x - dx * 0.5}
                            y={18}
                            width={dx}
                            height={PLOT_BASE_HIT_HEIGHT + extra}
                            fill="transparent"
                          />
                          {showXLabel && (
                            <text x={xLabelX} y={PLOT_BASE_X_LABEL_Y + extra} textAnchor="middle">
                              {xLabelText}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </GraphBoundary>
            )
          ) : (
            table(full)
          )}
          {temporal?.footer(() => switchView(false))}
        </div>
      )}
    </Result>
  );
}
