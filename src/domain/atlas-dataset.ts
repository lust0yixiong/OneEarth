import { doiIdentifier, paperId } from "./paper-record";
import { sameOriginRequest } from "./same-origin-request";

// In v0.3.7, catalogue pages start strictly after ds_key, ordered by its bytes.
// Read the published index only. A full-text search can publish new results,
// and an older archived version is not proof of current publication.
export async function publishedAtlasDataset(doi: string, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const normalized = doiIdentifier(doi);
  if (!normalized) return;
  const key = "doi:" + normalized;
  const prefix = Array.from(key).slice(0, -1).join("");
  let cursor = prefix;
  const visited = new Set<string>();
  for (;;) {
    signal.throwIfAborted();
    if (visited.has(cursor)) throw Error("目录未能继续读取。");
    visited.add(cursor);
    const query = new URLSearchParams({ view: "map", cursor, limit: "32" });
    const response = await sameOriginRequest(
      "/api/paper-records?" + query,
      { signal, cache: "no-store" },
      fetcher,
    );
    if (!response.ok) throw Error("目录暂不可读。");
    const page = await response.json();
    if (!Array.isArray(page.records)) throw Error("目录格式有误。");
    const matches = page.records.filter((r: { dsKey?: string }) => r?.dsKey === key);
    if (matches.length) {
      if (matches.length !== 1 || !paperId(matches[0].id)) throw Error("当前目录身份不明确。");
      return matches[0].id as string;
    }
    if (!page.nextCursor || typeof page.nextCursor !== "string" || !page.nextCursor.startsWith(prefix))
      return;
    cursor = page.nextCursor;
  }
}
