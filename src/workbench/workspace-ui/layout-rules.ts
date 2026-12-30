import type { ObjectCanvasMode } from "./object-canvas";

export type WorkbenchView = "chat" | "globe" | "reading";
export type WorkbenchMode = "home" | "spatial" | "non-spatial";
export type WorkbenchSplitKind = "standard" | "research" | "table" | "canvas";

export const splitMinimum = 32;
export const splitMaximum = 62;

function clamp(minimum: number, value: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function chooseSplitKind(view: WorkbenchView, canvas: ObjectCanvasMode | undefined, research: boolean, expandedTable: boolean): WorkbenchSplitKind {
  if (view === "reading" && canvas === "side") return "canvas";
  if (!research) return "standard";
  return view !== "reading" && expandedTable ? "table" : "research";
}

export function resolveSplit(width: number, kind: WorkbenchSplitKind, manual?: number) {
  if (manual !== undefined && Number.isFinite(manual)) return clamp(splitMinimum, manual, splitMaximum);
  if (width < 1100 || kind === "standard") return 44;
  if (kind === "research") return clamp(44, 26 + 28000 / width, 48);
  const gutter = clamp(26, width * 0.048, 92);
  return clamp(44, (738 + gutter) * 100 / width, kind === "table" ? 49 : 50);
}

export function splitByKey(key: string, current: number) {
  if (key === "Home") return splitMinimum;
  if (key === "End") return splitMaximum;
  if (key === "ArrowLeft") return clamp(splitMinimum, current - 2, splitMaximum);
  if (key === "ArrowRight") return clamp(splitMinimum, current + 2, splitMaximum);
}

export function tailToKeepScrollTop(scrollTop: number, viewportHeight: number, scrollHeight: number, padding: number) {
  if (scrollTop <= 0) return 0;
  return Math.max(0, Math.ceil(scrollTop + viewportHeight - (scrollHeight - padding)));
}

export function visiblePanes(mode: WorkbenchMode, view: WorkbenchView, narrow: boolean, canvas?: ObjectCanvasMode) {
  if (view === "reading" && canvas) return { conversation: false, map: !narrow && canvas === "side", reading: true };
  return {
    conversation: view === "chat" || (mode === "home" ? view === "globe" : !narrow && (mode === "spatial" || view === "reading")),
    map: view !== "reading" && (narrow || mode === "non-spatial" ? view === "globe" : true),
    reading: view === "reading",
  };
}

// Compare in the split layout, before a width change reflows the paragraphs.
// Input events are not guaranteed for native scrollbar and keyboard scrolling.
export function sameReadingPosition(atSplit:number|undefined, current:number) {
  return atSplit !== undefined && Number.isFinite(atSplit) && Math.abs(atSplit - current) < 1;
}

// Keep the original offset whenever the same paragraph still intersects
// the viewport. A wider column may wrap it into fewer lines.
export function visibleReadingOffset(offset:number, height:number, lineHeight:number) {
  if (offset >= 0 || offset + height > 2) return offset;
  return Number.isFinite(lineHeight) && lineHeight > 0 ? Math.min(0, lineHeight - height) : 0;
}
