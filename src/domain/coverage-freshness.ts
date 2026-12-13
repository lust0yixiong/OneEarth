import {readPaperProjectionWatermark} from "./paper-projection-watermark";
import {sameOriginRequest} from "./same-origin-request";

// A coverage revision identifies the local index. The upstream head can move independently.
export function coverageStatus(payload: unknown) {
  const body = payload as {revision?: unknown; watermark?: unknown} | null;
  let parsed;
  try {
    parsed = readPaperProjectionWatermark(body?.watermark);
  } catch {
    parsed = null;
  }
  const watermark = parsed && parsed.coverageRevision === (body?.revision ?? null) ? parsed : null;
  const freshness = watermark?.freshness ?? "unknown";
  const current = freshness === "current" || freshness === "lagging_history";
  const notice = freshness === "current" ? "" :
    freshness === "lagging_history" ? "公开目录已同步，历史版本同步中" :
    freshness === "lagging_published" ? "显示本地目录，最新发布尚未同步" :
    "显示本地目录，最新状态未知";
  return {watermark, freshness, current, notice};
}

export function requirePublishedCoverage(payload: unknown) {
  const status = coverageStatus(payload);
  if (!status.current) throw Error(status.notice + "。请稍后重试。");
}

export class CoverageUnavailable extends Error {
  constructor(message: string, readonly watermark: ReturnType<typeof coverageStatus>["watermark"]) {
    super(message);
  }
}

export async function readCoverageBody(response: Response) {
  const body = await response.json().catch(() => null);
  if (response.status === 503) {
    const {watermark} = coverageStatus(body);
    if (body?.code === "coverage_inputs_unavailable")
      throw new CoverageUnavailable("覆盖未知，原批次的部分来源尚不可读。", watermark);
    throw new CoverageUnavailable(watermark && !watermark.local
      ? "覆盖未知，尚无可用的本地目录。"
      : "覆盖未知，暂时无法读取网格分布。", watermark);
  }
  if (!response.ok || !body) throw Error("覆盖未知，暂时无法读取网格分布。");
  return body;
}

export async function readCoverageRevision(signal: AbortSignal, historical: boolean): Promise<string> {
  const body = await readCoverageBody(await sameOriginRequest("/api/coverage/revision", {cache:"no-store",signal}));
  if (!historical) requirePublishedCoverage(body);
  if (typeof body.revision !== "string" || !/^[a-f0-9]{64}$/.test(body.revision))
    throw Error("覆盖修订未知。");
  return body.revision;
}

// The existing paper status poll also invalidates freshness on a stable revision.
const listeners = new Set<() => void>();
let epoch = 0;
export function coverageEpoch() { return epoch; }
export function subscribeCoverageChecks(refresh: () => void) {
  listeners.add(refresh);
  return () => { listeners.delete(refresh); };
}
export function refreshCoverageClients() {
  epoch++;
  for (const refresh of listeners) refresh();
}
