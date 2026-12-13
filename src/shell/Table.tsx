import { Component, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChartNoAxesColumn, ChartSpline, Table2, MessageSquarePlus, ArrowDown, ArrowUp } from "lucide-react";
import { validAnswerSelection } from "../domain/answer-selection";
import { Result, exportFile } from "./Result";
import { useSurface } from "./context";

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
    choose: (hour: number) => void;
    change: (hour: number, checked: boolean) => void;
    header: ReactNode;
    footer: (showTable: () => void) => ReactNode;
  };
}) {
  const shell = useSurface();
  const graph = useRef<SVGSVGElement>(null);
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
  const tag = marked.length
    ? "选中 " + scope.length + " 行"
    : query || minimum
      ? "筛选后 " + scope.length + " 行"
      : scope.length + " 行";
  const series = display ? scope.map((i) => cellValue(data[i][column])!) : [];
  const hi = Math.max(0, ...series),
    lo = Math.min(0, ...series),
    unit = hi - lo || 1;
  const y = (v: number) => 192 - (162 * (v - lo)) / unit,
    dx = 510 / Math.max(1, series.length);
  useLayoutEffect(() => point(null), [temporal?.hour]);
  const selected =
    focus !== null && scope.includes(focus)
      ? focus
      : temporal && scope.includes(temporal.hour)
        ? temporal.hour
        : scope[0];
  const selection = { taskId: origin, table: ordinal, rows: scope, ...(display ? { column } : {}) };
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
  const cite = () =>
    validAnswerSelection(selection) &&
    headers.length <= 16 &&
    summary.length + matrix.length * headers.length * 4 < 3100
      ? shell.citeRows(selection)
      : shell.draft("请分析" + title + "（" + source + "，" + tag + "）\n" + summary);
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
                        mark(marked.includes(i) ? marked.filter((j) => j !== i) : [...marked, i])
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
      download={() => {
        if (display && graph.current) {
          const node = graph.current.cloneNode(true) as SVGSVGElement;
          node.setAttribute(
            "style",
            "background:white;font:13px sans-serif;--oe-primary:#087376;--oe-gold:#D68A2F",
          );
          node.setAttribute("viewBox", "0 -26 590 253");
          const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
          label.setAttribute("x", "10");
          label.setAttribute("y", "-5");
          label.textContent = caption + " · " + source;
          node.append(label);
          exportFile(new XMLSerializer().serializeToString(node), "OneEarth.svg", "image/svg+xml");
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
      }}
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
              {!!marked.length && <button onClick={() => mark([])}>取消选择（{marked.length}）</button>}
              {sort.by >= 0 && <button onClick={() => order({ by: -1, dir: 1 })}>原始顺序</button>}
            </div>
          )}
          {display ? (
            !scope.length ? (
              <button onClick={() => switchView(false)}>没有可绘制的行，返回表格</button>
            ) : (
              <GraphBoundary fallback={<FallbackTable draw={() => table(full)} />}>
                <div className="result-chart">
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
                  <svg ref={graph} viewBox="0 0 590 225" role="group" aria-label={caption}>
                    {[lo, (lo + hi) / 2, hi].map((v, i) => (
                      <g key={i}>
                        <path d={"M60 " + y(v) + "h510"} stroke="#dbe5eb" />
                        <text x="54" y={y(v) + 4} textAnchor="end">
                          {+v.toPrecision(4)}
                        </text>
                      </g>
                    ))}
                    {line && (
                      <polyline
                        points={series.map((v, i) => [60 + dx * (i + 0.5), y(v)].join(",")).join(" ")}
                        stroke="var(--oe-primary)"
                        fill="none"
                        strokeWidth={2}
                      />
                    )}
                    {series.map((v, i) => {
                      const id = scope[i],
                        x = 60 + dx * (i + 0.5),
                        name = data[id][0] + " " + data[id][column];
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
                          <rect x={x - dx * 0.5} y={18} width={dx} height={179} fill="transparent" />
                          {i % (temporal ? 2 : Math.ceil(series.length / 5)) === 0 && (
                            <text x={x} y="214" textAnchor="middle">
                              {temporal ? data[id][0].slice(0, 2) : data[id][0].slice(0, 8)}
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
