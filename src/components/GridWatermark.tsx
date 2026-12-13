import type { PaperProjectionWatermark } from "../domain/paper-projection-watermark";

const summaries = {
  current: "公开目录已同步",
  lagging_history: "公开目录已同步，历史版本同步中",
  lagging_published: "显示本地目录，最新发布尚未同步",
  unknown: "仅供本地参考，最新状态未知",
};

export function GridWatermark({ watermark, historical }: {
  watermark: PaperProjectionWatermark | null | undefined;
  historical: boolean;
}) {
  const status = watermark === undefined ? "核对中…" : summaries[watermark?.freshness ?? "unknown"];
  return (
    <details style={{ overflowWrap: "anywhere" }}>
      <summary>{historical ? "历史批次 · 读取时水位" : "目录水位"} · {status}</summary>
      <small>
        本地代 {watermark?.local?.generation ?? "未知"} · 上游代 {watermark?.upstream?.generation ?? "未知"}<br />
        syncState {watermark?.syncState ?? "unknown"} · lagKind {watermark?.lagKind ?? "unknown"}<br />
        freshness {watermark?.freshness ?? "unknown"} · lastError {watermark ? watermark.lastError?.code ?? "无" : "未知"}
      </small>
    </details>
  );
}
