import { coverageBatchKey, type CoverageBatch } from "../domain/coverage";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Filters } from "../domain/types";
import { CoverageChanged, coverageAccess, isCoverageDenied, wait, type CoverageHead, type GridRead } from "./coverage";
import type { MapCoverage, MapViewport } from "./GeoView";

type Snapshot = MapCoverage & { key: string; head?: CoverageHead; loading: boolean; error: string; doiUnknown: boolean; denied?: boolean };
type Metrics = { products: Map<string, number>; dois: Map<string, number> };
const empty = (): Metrics => ({ products: new Map(), dois: new Map() });

export function useCoverage(workspaceId: string, filters: Filters, view: MapViewport | undefined, candidates: CoverageBatch | null = null) {
  const access = useMemo(() => coverageAccess(), [workspaceId]);
  const cache = useMemo(() => new Map<string, Metrics>(), [workspaceId]);
  const sequence = useRef(0);
  const [retry, refresh] = useState(0);
  const batchKey = coverageBatchKey(candidates);
  const key = JSON.stringify([workspaceId, filters, view, retry, batchKey]);
  const [snapshot, setSnapshot] = useState<Snapshot>({ key: "", ...empty(), loading: true, error: "", doiUnknown: true });

  useEffect(() => {
    if (!view?.cells.length) return;
    const controller = new AbortController();
    const id = ++sequence.current;
    const signal = controller.signal;
    const visible = new Set(view.cells);
    const active = () => !signal.aborted && sequence.current === id;
    let expected: CoverageHead | undefined;
    const sampled = empty();
    const publish = (loading: boolean, error = "", doiUnknown = true, denied = false) => {
      if (active()) setSnapshot({ key, head: expected, loading, error, doiUnknown, denied, products: new Map(sampled.products), dois: new Map(sampled.dois) });
    };

    function accept(result: GridRead | undefined, target: Map<string, number>, metric: "products" | "doi", bucket: Metrics) {
      if (!result || !active() || (metric === "doi" && !result.doiCounts)) return false;
      const positive = metric === "products" ? result.counts : result.doiCounts!;
      const cached = metric === "products" ? bucket.products : bucket.dois;
      for (const cell of result.ready) {
        if (visible.has(cell)) target.set(cell, positive.get(cell) ?? 0);
        cached.set(cell, positive.get(cell) ?? 0);
      }
      if (cached.size > 16000) for (const cell of cached.keys()) if (!visible.has(cell)) cached.delete(cell);
      return true;
    }

    async function load() {
      try {
        await wait(120, signal);
        const head = expected = await access.head(signal);
        const cacheKey = JSON.stringify([head.revision, head.doiHead, head.current, filters, view?.grid.key, batchKey]);
        let bucket = cache.get(cacheKey);
        if (!bucket) {
          bucket = empty(); cache.set(cacheKey, bucket);
          if (cache.size > 6) cache.delete(cache.keys().next().value!);
        }
        for (const cell of visible) {
          const product = bucket.products.get(cell), doi = bucket.dois.get(cell);
          if (product !== undefined) sampled.products.set(cell, product);
          if (doi !== undefined) sampled.dois.set(cell, doi);
        }
        const grid = view!.grid;
        const eligibleForDoi = !!head.doiHead && (!filters.source || filters.source === "paper");
        publish(true, "", eligibleForDoi ? sampled.dois.size < visible.size : true);
        // Finish nearby cells first and retry only the cells the provider marks pending.
        let doiUnavailable = false;
        for (let round = 0; round < 3; round++) {
          const ids = view!.cells.filter(cell => !sampled.products.has(cell) || (eligibleForDoi && !doiUnavailable && !sampled.dois.has(cell)));
          if (!ids.length) break;
          if (round) await wait(230, signal);
          for (let start = 0; start < ids.length; start += 512) {
            signal.throwIfAborted();
            const batch = ids.slice(start, start + 512);
            const missingProducts = batch.filter(cell => !sampled.products.has(cell));
            if (missingProducts.length) accept(await access.viewport(head, filters, grid, missingProducts, signal, "products", candidates), sampled.products, "products", bucket);
            publish(true, "", sampled.dois.size < visible.size);
            const missingDois = batch.filter(cell => !sampled.dois.has(cell));
            if (eligibleForDoi && !doiUnavailable && missingDois.length) {
              try {
                doiUnavailable = !accept(await access.viewport(head, filters, grid, missingDois, signal, "doi", candidates), sampled.dois, "doi", bucket);
              } catch (error) {
                if (error instanceof CoverageChanged || signal.aborted) throw error;
                if (isCoverageDenied(error)) { sampled.dois.clear(); bucket.dois.clear(); }
                doiUnavailable = true;
              }
            }
            publish(true, "", sampled.dois.size < visible.size);
          }
        }
        publish(false, sampled.products.size < visible.size ? "部分网格覆盖未知。" : "", sampled.dois.size < visible.size);
      } catch (error) {
        if (!active()) return;
        if (error instanceof CoverageChanged || isCoverageDenied(error)) {
          access.clear(); cache.clear(); expected = undefined; sampled.products.clear(); sampled.dois.clear();
        }
        publish(false, error instanceof Error ? error.message : "覆盖暂不可用。", true, isCoverageDenied(error));
      }
    }
    void load();
    return () => controller.abort();
  }, [access, cache, key, view, filters, candidates]);

  const refreshCoverage = () => { access.clear(); cache.clear(); refresh(value => value + 1); };
  return { access, snapshot: snapshot.key === key ? snapshot : { key, ...empty(), loading: true, error: "", doiUnknown: true }, refreshCoverage };
}
