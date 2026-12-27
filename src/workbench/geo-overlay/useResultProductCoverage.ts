import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { accountSignal, hasAccount } from "../../domain/account-runtime";
import { coverageStatus, readCoverageBody } from "../../domain/coverage-freshness";
import type { AccessPage, AccessSection } from "../../domain/data-access";
import { paperId } from "../../domain/paper-record";
import { sameOriginRequest } from "../../domain/same-origin-request";
import type { Filters } from "../../domain/types";
import type { MapViewport } from "../GeoView";
import { readGrid, wait, type CoverageHead } from "../coverage";
import { mapFrameKey } from "../intensity";

export type ProductPage = { key: string; revision: string; ids: string[] };
export type ResultProductCoverage = { kind: "products"; viewportKey: string; hits: ReadonlySet<string> };

// These are catalogued product footprints only. Never extend to search aliases,
// hidden pages, paper study locations, or a catalogue lacking a matching head.
export function productPage(page: AccessPage, section: AccessSection): ProductPage | undefined {
  const source = page.catalogues?.paper;
  if (section !== "clues" || source?.state !== "ready" || !source.revision || page.rows.length > 24) return;
  const ids = [...new Set(page.rows.flatMap(({ asset, ids, mappable }) =>
    mappable === true && paperId(asset.id) && ids.includes(asset.id) &&
    asset.origins.length === 1 && asset.origins[0] === "paper" && asset.profile?.extent !== "world" ? [asset.id] : []))].sort();
  if (!ids.length) return;
  return { key: JSON.stringify([page.revision, source.revision, page.page, ids]), revision: source.revision, ids };
}

function filterKey(filters: Filters) {
  return JSON.stringify([filters.need, filters.type, filters.source, filters.place, filters.period, filters.depth, filters.maxDem, filters.utcWindow]);
}

export async function readProductFootprint(page: ProductPage, filters: Filters, head: CoverageHead, view: MapViewport,
  signal: AbortSignal, fetcher: typeof fetch = fetch) {
  if (hasAccount() || !head.current || head.doiHead?.revision !== page.revision || !view.cells.length ||
      view.grid.system !== "h3" || !page.ids.length || !page.ids.every(paperId)) return;
  async function request(path: string, data: unknown) {
    signal.throwIfAborted();
    const response = await sameOriginRequest("/api/coverage/" + path, {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify(data), signal,
    }, fetcher);
    const reply = await readCoverageBody(response);
    signal.throwIfAborted();
    const { watermark, freshness } = coverageStatus(reply);
    if (hasAccount() || reply.revision !== head.revision || freshness !== "current" ||
        watermark?.local?.generation !== head.doiHead?.generation || watermark?.local?.revision !== page.revision)
      throw Error("产品目录版本已变化。");
    return reply;
  }
  const batch = { ids: page.ids, metric: "products", caseId: null, layer: "all", selection: null, filters };
  const issued = await request("scopes", { revision: head.revision, filters, batch });
  // Mirror the server's scopeBatchKey for the exact list that was displayed.
  const digest = bytesToHex(sha256(utf8ToBytes(JSON.stringify([null, page.ids, "all", "products", null, null, []]))));
  const scope = issued.scope;
  if (!scope?.filters || scope.candidateCount !== page.ids.length || scope.candidateIdentity !== digest ||
      scope.metric !== "products" || scope.layer !== "all" || scope.caseId !== null || scope.selection !== null ||
      filterKey(scope.filters) !== filterKey(filters) || typeof issued.id !== "string" || !issued.id) return;
  const hits = new Set<string>();
  for (let start = 0; start < view.cells.length; start += 512) {
    let cells = view.cells.slice(start, start + 512);
    for (let attempt = 0; cells.length && attempt < 3; attempt++) {
      if (attempt) await wait(240, signal);
      const result = await request("cells", { id: issued.id, revision: head.revision, grid: view.grid, cells });
      const { ready, counts } = readGrid(result, head, cells);
      for (const id of counts.keys()) hits.add(id);
      cells = cells.filter(id => !ready.has(id));
    }
    if (cells.length) return;
  }
  return hits;
}

function observeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  window.addEventListener("offline", notify);
  window.addEventListener("online", notify);
  accountSignal.addEventListener("abort", notify);
  return () => {
    document.removeEventListener("visibilitychange", notify);
    window.removeEventListener("offline", notify);
    window.removeEventListener("online", notify);
    accountSignal.removeEventListener("abort", notify);
  };
}

const activeDocument = () => !document.hidden && navigator.onLine && !accountSignal.aborted && !hasAccount();

export function useResultProductCoverage(page: ProductPage | undefined, filters: Filters, head?: CoverageHead, view?: MapViewport) {
  const active = useSyncExternalStore(observeVisibility, activeDocument, () => false);
  const [result, setResult] = useState<{ ticket: object; value: ResultProductCoverage }>();
  // A fresh request ticket is required on every view, document, publication
  // or page change, even when the user goes back to a previously shown page.
  const ticket = useMemo(() => active && page && head?.current && head.doiHead?.revision === page.revision && view?.cells.length
    ? { viewportKey: mapFrameKey(view.grid.key, view.cells) } : undefined, [active, page, head, view, filters]);
  useEffect(() => {
    if (!ticket || !page || !view || !head || !activeDocument()) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal, AbortSignal.timeout(10000)]);
    void readProductFootprint(page, filters, head, view, signal).then(hits => {
      if (!signal.aborted && activeDocument() && hits?.size)
        setResult({ ticket, value: { kind: "products", viewportKey: ticket.viewportKey, hits } });
    }).catch(() => { /* No verified footprint. The catalogue remains readable. */ });
    return () => controller.abort();
  }, [ticket, page, filters, head, view]);
  return ticket && result?.ticket === ticket ? result.value : undefined;
}
