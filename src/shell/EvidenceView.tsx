import { useMemo, useState } from "react";
import { ListChecks, MapPin, RotateCw, ExternalLink } from "lucide-react";
import { describeHourlySelection, hourlyResult } from "../domain/hourly-rain";
import { clock, type HourlySelection } from "../domain/hourly-selection";
import { Result, exportFile } from "./Result";

// Always inspect the submitted selection, not the live map. It is a record of
// calculation inputs, not a claim that the model used every value in its answer.
export function EvidenceView({
  selection,
  origin,
  restore,
}: {
  selection: HourlySelection;
  origin: string;
  restore: () => void;
}) {
  const [revision, refresh] = useState(0);
  const [all, setAll] = useState(false);
  const evidence = useMemo(() => describeHourlySelection(selection), [selection, revision]);
  const { sum, selected, values } = useMemo(() => hourlyResult(selection), [selection, revision]);
  const total = sum === null ? "未选择时段" : sum + " mm";
  const times = selected.map((h) => clock(h) + "–" + clock(h + 1)).join("、") || "无";
  const summary = [
    evidence.source,
    evidence.location,
    evidence.aggregation,
    evidence.method,
    times,
    total,
    "https://doi.org/10.24381/cds.adbb2d47",
  ].join("\n");
  return (
    <Result
      preview={{
        prefix: "按提交时选区复算　",
        label: total,
        summary: evidence.location + " · " + evidence.method + "\n" + times,
      }}
      view={() => ({ kind: "EvidenceView" })}
      title="计算依据 · 逐时降水"
      source="ERA5 · 北京时间"
      origin={origin}
      initial={false}
      icon={ListChecks}
      summary={summary}
      downloadLabel="下载计算依据 JSON"
      download={() =>
        exportFile(
          JSON.stringify({ selection, evidence, doi: "10.24381/cds.adbb2d47" }, null, 2),
          "ERA5-" + origin + "-evidence.json",
          "application/json",
        )
      }
    >
      {(full) => (
        <section className="oe-evidence oe-calculation">
          <div className="oe-calculation-total">
            <span>{evidence.method}</span>
            <strong>{total}</strong>
          </div>
          <p>{evidence.location} · 2024-09-16 北京时间</p>
          <p>
            {evidence.aggregation}。
            {selected.length === 24
              ? "合计 24 个时段。"
              : selected.length
                ? "计入 " + selected.length + " 个时段。"
                : "没有符合条件的时段。"}
          </p>
          {full && (
            <>
              <h3>计算方法</h3>
              <p>
                按北京时间划分 24 个小时，将总降水量从米换算为毫米。
                {selection.method === "top"
                  ? "逐时雨量由大到小排列，取前 " +
                    (selection.count ?? 3) +
                    " 个小时。相等时优先取较早的小时。"
                  : selection.method === "threshold"
                    ? "逐时雨量达到 5 mm 才计入。"
                    : selection.method === "manual"
                      ? "仅计入本轮提交的手选时段。"
                      : "计入全天 24 个时段。"}
                先以未舍入值相加，再保留两位小数。
              </p>
            </>
          )}
          <div className="oe-check-table">
            <table className="result-table">
              <caption>{full ? "本轮逐时输入" : "计入时段"} · mm</caption>
              <thead>
                <tr>
                  <th>时段</th>
                  <th>降水量</th>
                  {full && <th>计入</th>}
                </tr>
              </thead>
              <tbody>
                {values.map((value, h) => {
                  const included = selected.includes(h);
                  if (!included && !(all && full)) return null;
                  return (
                    <tr key={h} data-counted={included}>
                      <td>
                        {clock(h)}–{clock(h + 1)}
                      </td>
                      <td>{value.toFixed(full ? 6 : 2)}</td>
                      {full && <td>{included ? "是" : "否"}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {full && selected.length < 24 && (
            <button onClick={() => setAll(!all)}>{all ? "只看计入时段" : "查看全部 24 小时"}</button>
          )}
          {full && (
            <>
              <h3>适用范围与来源</h3>
              <p>
                {evidence.source}。这是提问时选区的复算值。若问题指定了其他算法，请按回答中的方法另行核对。
              </p>
              <p>切片版本　{selection.dataset}</p>
            </>
          )}
          <div className="reading-actions">
            <button onClick={restore}>
              <MapPin />
              回看选区
            </button>
            {full && (
              <button onClick={() => refresh((n) => n + 1)}>
                <RotateCw />
                重新计算
              </button>
            )}
            <a target="_blank" rel="noreferrer" href="https://doi.org/10.24381/cds.adbb2d47">
              ERA5 数据来源 <ExternalLink />
            </a>
          </div>
          {revision > 0 && (
            <small role="status">
              已按本轮选区复算 {revision} 次 · {total}
            </small>
          )}
        </section>
      )}
    </Result>
  );
}

export function SelectionSteps({ selection }: { selection: HourlySelection }) {
  const info = describeHourlySelection(selection);
  return (
    <section className="oe-input-steps" aria-label="提交时的计算输入">
      <ol>
        <li>读取 ERA5 逐时降水 · 2024 年 9 月 16 日（北京时间）</li>
        <li>{info.location}</li>
        <li>
          {info.method} ·{" "}
          {info.totalMm === null
            ? "未选择时段"
            : info.hoursByStart.length + " 个时段，共 " + info.totalMm + " mm"}
        </li>
      </ol>
      <details>
        <summary>计算方法</summary>
        <p>{info.aggregation}。按未舍入值筛选、累加，最后保留两位小数。</p>
        <p>这是提交时的计算输入。正文如有新的筛选条件，以本轮实际计算为准。</p>
      </details>
    </section>
  );
}
