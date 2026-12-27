import { useEffect, useState } from "react";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import type { Filters } from "../domain/types";
import { permitsIntensity, wait, type coverageAccess, type CoverageHead } from "./coverage";
import type { MapViewport } from "./GeoView";
import { collectIntensityFrame, mapFrameKey, validIntensitySlot, type IntensityFrame, type IntensitySlot } from "./intensity";

type Reading = { key: string; frame?: IntensityFrame; error: string; pending: boolean; complete: boolean };
const empty: Reading = { key: "", error: "", pending: false, complete: false };

export function useIntensity(access: ReturnType<typeof coverageAccess>, head: CoverageHead | undefined, view: MapViewport | undefined,
  filters: Filters, slot: IntensitySlot) {
  const allowed = !hasAccount() && !accountSignal.aborted;
  const permitted = allowed && validIntensitySlot(slot) && permitsIntensity(head, view?.grid, filters);
  const [reading, setReading] = useState(empty);
  const [retry, refresh] = useState(0);
  const viewportKey = view?.cells.length ? mapFrameKey(view.grid.key, view.cells) : "";
  const key = permitted && viewportKey ? JSON.stringify([head?.revision, head?.doiHead, slot, viewportKey, retry]) : "";

  useEffect(() => {
    if (!key || !head || !view?.cells.length) return;
    const { grid, cells } = view;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, accountSignal]);
    setReading({ key, pending: true, complete: false, error: "" });
    async function load() {
      try {
        await wait(160, signal);
        const bands = await collectIntensityFrame(cells, signal, async batch =>
          (await access.intensity(head!, filters, grid, batch, slot, signal))?.values);
        if (!signal.aborted) setReading(bands ? { key, frame: { viewportKey, bands }, pending: false, complete: true, error: "" }
          : { key, pending: false, complete: false, error: "研究热度未知。" });
      } catch (error) {
        if (!signal.aborted) setReading({ key, pending: false, complete: false, error: error instanceof Error ? error.message : "研究热度未知。" });
      }
    }
    void load();
    return () => abort.abort();
  }, [access, filters, head, key, slot, view, viewportKey]);

  return { reading: reading.key === key ? reading : empty, permitted,
    retry: () => refresh(value => value + 1) };
}
