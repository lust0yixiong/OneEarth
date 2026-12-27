/** Only already authorized, per-record research points may enter the projected frame. */
export type BrushFrame = Readonly<{
  context: "research" | "catalog" | "study32" | "haina";
  scope: string;
  version: string;
  projection: string;
  points?: readonly ProjectedBrushPoint[];
}>;
type ProjectedBrushPoint = Readonly<{ id: string; x: number; y: number; visible: boolean }>;
export type BrushPoint = Readonly<{ x: number; y: number }>;
export type BrushFilter = Readonly<{ frame: BrushFrame; ids: ReadonlySet<string> }>;

export function canBoxSelect(frame?: BrushFrame) {
  return frame?.context === "research" && !!frame.scope && !!frame.version && !!frame.projection && !!frame.points &&
    frame.points.every(point => point.id.length > 0 && Number.isFinite(point.x) && Number.isFinite(point.y));
}

export function completeBoxSelection(startFrame: BrushFrame, endFrame: BrushFrame, from: BrushPoint, to: BrushPoint): BrushFilter | undefined {
  // Reuse only the exact authorized projected session from pointer down.
  if (startFrame !== endFrame || !canBoxSelect(endFrame) || !endFrame.points ||
      ![from.x, from.y, to.x, to.y].every(Number.isFinite)) return;
  const left = Math.min(from.x, to.x), right = Math.max(from.x, to.x);
  const top = Math.min(from.y, to.y), bottom = Math.max(from.y, to.y);
  if (right - left < 6 || bottom - top < 6) return;
  return { frame: endFrame, ids: new Set(endFrame.points.filter(point => point.visible &&
    point.x >= left && point.x <= right && point.y >= top && point.y <= bottom).map(point => point.id)) };
}

/** An absent filter means the original scoped group, while a verified empty set means no rows. */
export function currentBoxFilter(frame: BrushFrame | undefined, filter: BrushFilter | undefined) {
  return filter?.frame === frame && canBoxSelect(frame) ? filter?.ids : undefined;
}

export function clearBoxFilter(): undefined { return undefined; }
