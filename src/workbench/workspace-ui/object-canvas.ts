import { useCallback, useLayoutEffect, useState } from "react";
import type { WorkbenchView } from "./layout-rules";

export type ObjectCanvasMode = "side" | "wide";
export type ObjectCanvasSlot = { entry: object; onReady: (entry: object, ready: boolean, obscured?: boolean) => void };

export function objectCanvasMode(view: WorkbenchView, ready: boolean, wide: boolean): ObjectCanvasMode | undefined {
  if (view === "reading" && ready) return wide ? "wide" : "side";
}

export function objectCanvasBack(mode: ObjectCanvasMode | undefined, depth: number) {
  return mode === "wide" ? "restore-side" : depth > 1 ? "pop" : "close";
}

export function useObjectAvailability(slot: ObjectCanvasSlot | undefined, ready: boolean, obscured = false) {
  const entry = slot?.entry;
  const report = slot?.onReady;
  useLayoutEffect(() => {
    if (!entry || !report || !ready) return;
    return () => report(entry, false);
  }, [entry, report, ready]);
  useLayoutEffect(() => { if (entry && ready) report?.(entry, true, obscured); }, [entry, report, ready, obscured]);
}

export function useObjectCanvas(entry: object | undefined, view: WorkbenchView) {
  const [ready, setReady] = useState<ReadonlyMap<object, boolean>>(() => new Map());
  const [wide, setWide] = useState<object>();
  const onReady = useCallback((id: object, available: boolean, obscured = false) => {
    setReady(previous => {
      if (available ? previous.get(id) === obscured : !previous.has(id)) return previous;
      const next = new Map(previous);
      if (available) next.set(id, obscured);
      else next.delete(id);
      return next;
    });
    if (!available) setWide(previous => previous === id ? undefined : previous);
  }, []);
  const mode = objectCanvasMode(view, !!entry && ready.get(entry) === false, !!entry && wide === entry);
  return { mode, onReady, restore: () => setWide(undefined), toggle: mode && entry
    ? () => setWide(previous => previous === entry ? undefined : entry) : undefined };
}
