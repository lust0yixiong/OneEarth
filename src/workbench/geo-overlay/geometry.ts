import type {
  GeoEndpoint, GeoEndpointActivation, GeoFloatCard, GeoOverlayFrame, GeoOverlayHit, GeoPoint, GeoProjection,
  GeoRect, GeoRelation, GeoSize,
} from "./types";

export type GeoDirection = "N" | "S" | "W" | "E" | "NW" | "NE" | "SW" | "SE";
export type GeoPlacement = GeoRect & { direction: GeoDirection };
export type GeoPlacementInput = {
  size: GeoSize;
  box: GeoSize;
  anchor: GeoProjection;
  occluders?: readonly GeoRect[];
};

export type GeoEndpointGroup = {
  key: string;
  point: GeoPoint;
  endpoints: readonly GeoEndpoint[];
};

const finite = Number.isFinite;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const validSize = ({ width, height }: GeoSize) => finite(width) && finite(height) && width > 0 && height > 0;
const validPoint = ({ x, y }: GeoPoint) => finite(x) && finite(y);
export const validRect = (rect: GeoRect) => validSize(rect) && validPoint(rect)
  && finite(rect.x + rect.width) && finite(rect.y + rect.height);
const contains = (rect: GeoRect, { x, y }: GeoPoint) =>
  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
const overlap = (a: GeoRect, b: GeoRect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const outset = (rect: GeoRect, pixels: number): GeoRect => ({
  x: rect.x - pixels, y: rect.y - pixels, width: rect.width + 2 * pixels, height: rect.height + 2 * pixels,
});
const bounds = (size: GeoSize): GeoRect => ({ x: 0, y: 0, ...size });

export function pointVisible(size: GeoSize, point: GeoPoint, occluders: readonly GeoRect[] = []): boolean {
  return validSize(size) && validPoint(point) && contains(bounds(size), point)
    && !occluders.some(rect => validRect(rect) && contains(rect, point));
}

type Candidate = readonly [direction: GeoDirection, x: number, y: number];

function fit(input: GeoPlacementInput, preferred: readonly Candidate[], margin: GeoPoint, clearance: number) {
  const { size, box, occluders = [] } = input;
  if (!validSize(box) || box.width > size.width - 2 * margin.x || box.height > size.height - 2 * margin.y) return [];
  const blocks = occluders.filter(validRect).map(rect => outset(rect, clearance));
  return preferred.flatMap(([direction, x, y]): GeoPlacement[] => {
    const rect = {
      ...box, direction,
      x: clamp(Math.round(x), margin.x, size.width - margin.x - box.width),
      y: clamp(Math.round(y), margin.y, size.height - margin.y - box.height),
    };
    return blocks.some(block => overlap(rect, block) > 0) ? [] : [rect];
  });
}

/** The eight frozen landing offsets, including the original upward and node-clearance weights.
 * Chrome is a hard obstacle so a fallback can never cover an input or a map tool.
 */
export function placeGeoCallout(input: GeoPlacementInput & {
  nodes?: readonly GeoProjection[]; paths?: readonly GeoPoint[]; previous?: GeoDirection;
}): GeoPlacement | undefined {
  const { anchor, size, box: { width: w, height: h }, nodes = [] } = input;
  if (!anchor.visible || !pointVisible(size, anchor.point)) return;
  const { x, y } = anchor.point;
  const candidates = fit(input, [
    ["N", x - w / 2, y - h - 18], ["S", x - w / 2, y + 20],
    ["W", x - w - 16, y - h / 2], ["E", x + 18, y - h / 2],
    ["NW", x - w * .75, y - h - 16], ["NE", x + w * .15, y - h - 16],
    ["SW", x - w * .75, y + 18], ["SE", x + w * .15, y + 18],
  ], { x: 10, y: 12 }, 8);
  const obstacles = nodes.filter(node => node.visible && pointVisible(size, node.point))
    .map(({ point }) => outset({ ...point, width: 0, height: 0 }, 18));
  let best: GeoPlacement | undefined;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const bias = candidate.direction.startsWith("N") || candidate.direction === "W" || candidate.direction === "E" ? -40 : 0;
    const pathCost = input.paths?.reduce((sum,p) => sum + (contains(candidate,p) ? 85 : 0), 0) ?? 0;
    const stability = input.previous === candidate.direction ? 60 : 0;
    const score = obstacles.reduce((cost, rect) => cost + 12 * overlap(candidate, rect), bias + pathCost - stability);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** A pointer/card anchor is right of the point by default, or below/above the active callout. */
export function placeGeoFloatCard(input: GeoPlacementInput & {
  calloutBox?: GeoRect;
  role?: GeoFloatCard["role"];
}): GeoPlacement | undefined {
  const { anchor, box: { width: w, height: h }, calloutBox, size, occluders = [] } = input;
  if (!anchor.visible || !pointVisible(size, anchor.point, calloutBox ? [] : occluders)) return;
  const { x, y } = anchor.point;
  if (calloutBox) {
    return fit({ ...input, occluders: [...occluders, calloutBox] }, [
      ["S", calloutBox.x, calloutBox.y + calloutBox.height + 8],
      ["N", calloutBox.x, calloutBox.y - h - 8],
      ["E", calloutBox.x + calloutBox.width + 8, calloutBox.y],
      ["W", calloutBox.x - w - 8, calloutBox.y],
    ], { x: 10, y: 10 }, 0)[0];
  }
  const offsetY = input.role === "topic" || input.role === "shared-doi" ? 24 : 20;
  return fit(input, [
    ["E", x + 14, y - offsetY], ["W", x - w - 14, y - offsetY],
    ["S", x + 14, y + 14], ["N", x + 14, y - h - 14],
    ["SW", x - w - 14, y + 14], ["NW", x - w - 14, y - h - 14],
  ], { x: 10, y: 10 }, 0).find(rect => {
    if (rect.direction === "E") return rect.x > x;
    if (rect.direction === "W") return rect.x + rect.width < x;
    return !contains(rect, anchor.point);
  });
}

export function placeEndpointLabel(input: GeoPlacementInput): GeoPlacement | undefined {
  const { anchor, size, box: { width: w, height: h } } = input;
  if (!anchor.visible || !pointVisible(size, anchor.point)) return;
  const { x, y } = anchor.point;
  const side = w * .55 + 10;
  const far = w * .75 + 14;
  const offsets: readonly Candidate[] = [
    ["N", 0, -26], ["NE", side, -14], ["NW", -side, -14],
    ["S", 0, 24], ["SE", side, 18], ["SW", -side, 18],
    ["N", 0, -50], ["NE", far, -36], ["NW", -far, -36], ["S", 0, 48],
  ];
  return fit(input, offsets.map(([direction, dx, dy]) => [direction, x + dx - w / 2, y + dy - h / 2]),
    { x: 8, y: 8 }, 2).find(rect => !contains(outset(rect, 3), anchor.point));
}

/** An A/B pair gets one drawing position only when the caller identifies the same cell.
 * The projected A position wins when both are visible. Endpoint identities remain independent.
 */
export function groupGeoEndpoints(
  endpoints: readonly GeoEndpoint[], size: GeoSize, occluders: readonly GeoRect[] = [],
): GeoEndpointGroup[] {
  const byCell = new Map<string, GeoEndpoint[]>();
  for (const endpoint of endpoints) {
    const cell = byCell.get(endpoint.cellKey) ?? [];
    cell.push(endpoint);
    byCell.set(endpoint.cellKey, cell);
  }
  const isVisible = ({ projection }: GeoEndpoint) =>
    projection.visible && pointVisible(size, projection.point, occluders);
  const groups: GeoEndpointGroup[] = [];
  for (const [cellKey, cell] of byCell) {
    const visible = cell.filter(isVisible);
    if (!visible.length) continue;
    const a = visible.find(endpoint => endpoint.side === "A");
    const b = visible.find(endpoint => endpoint.side === "B");
    if (cellKey && visible.length === 2 && a && b) {
      groups.push({ key: JSON.stringify(["cell", cellKey]), point: a.projection.point, endpoints: [a, b] });
    } else {
      for (const endpoint of visible) {
        groups.push({ key: JSON.stringify([endpoint.side, endpoint.id]), point: endpoint.projection.point, endpoints: [endpoint] });
      }
    }
  }
  return groups;
}

export const endpointActivation = ({ id, side }: GeoEndpoint): GeoEndpointActivation => ({ kind: "endpoint", id, side });

type Interval = readonly [start: number, end: number];
type Segment = readonly [from: GeoPoint, to: GeoPoint];
const at = (a: GeoPoint, b: GeoPoint, t: number): GeoPoint =>
  t === 0 ? a : t === 1 ? b : { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };

/** Parametric part of a segment inside a rectangle. */
function clip([a, b]: Segment, rect: GeoRect): Interval | undefined {
  let start = 0, end = 1;
  for (const axis of ["x", "y"] as const) {
    const min = rect[axis];
    const max = min + (axis === "x" ? rect.width : rect.height);
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < min || a[axis] > max) return;
      continue;
    }
    const t0 = (min - a[axis]) / delta;
    const t1 = (max - a[axis]) / delta;
    start = Math.max(start, Math.min(t0, t1));
    end = Math.min(end, Math.max(t0, t1));
    if (end <= start) return;
  }
  return [start, end];
}

function visibleSegments(segment: Segment, viewport: GeoRect, occluders: readonly GeoRect[]): Segment[] {
  const [a, b] = segment;
  if (!validPoint(a) || !validPoint(b) || (a.x === b.x && a.y === b.y)) return [];
  const span = clip(segment, viewport);
  if (!span) return [];
  let intervals: Interval[] = [span];
  for (const rect of occluders) {
    const blocked = clip(segment, rect);
    if (!blocked) continue;
    const [left, right] = blocked;
    intervals = intervals.flatMap(([start, end]): Interval[] => {
      if (right <= start || end <= left) return [[start, end]];
      const parts: Interval[] = [];
      if (start < left) parts.push([start, left]);
      if (right < end) parts.push([right, end]);
      return parts;
    });
  }
  return intervals.map(([start, end]) => [at(a, b, start), at(a, b, end)]);
}

export type VisibleGeoRelation = { relation: GeoRelation; runs: readonly (readonly GeoPoint[])[]; anchor: GeoPoint };

/** Clip each supplied run without joining across a missing or occluded part. */
export function visibleGeoRelations(
  size: GeoSize, relations: readonly GeoRelation[] = [], occluders: readonly GeoRect[] = [],
): VisibleGeoRelation[] {
  if (!validSize(size)) return [];
  const viewport = bounds(size);
  const blocks = occluders.filter(validRect);
  const result: VisibleGeoRelation[] = [];
  let sharedCount = 0;
  for (const relation of relations) {
    if (relation.role === "shared-doi" && sharedCount >= 5) continue;
    const runs: GeoPoint[][] = [];
    let anchor: GeoPoint | undefined;
    let longest = 0;
    for (const points of relation.segments) {
      let run: GeoPoint[] | undefined;
      for (let i = 1; i < points.length; i++) {
        const pieces = visibleSegments([points[i - 1], points[i]], viewport, blocks);
        if (!pieces.length) run = undefined;
        for (const [from, to] of pieces) {
          const last = run?.at(-1);
          if (!run || last?.x !== from.x || last.y !== from.y) {
            run = [from];
            runs.push(run);
          }
          run.push(to);
          const length = Math.hypot(to.x - from.x, to.y - from.y);
          if (length > longest) {
            anchor = at(from, to, .5);
            longest = length;
          }
        }
      }
    }
    if (!anchor) continue;
    result.push({ relation, runs, anchor });
    if (relation.role === "shared-doi") sharedCount++;
  }
  return result;
}

function nearSegment(point: GeoPoint, a: GeoPoint, b: GeoPoint, radius: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  const nearest = at(a, b, t);
  return Math.hypot(point.x - nearest.x, point.y - nearest.y) <= radius;
}

/** Use on the host's existing gesture-qualified pick path. Undefined leaves ordinary grid picking available. */
export function hitGeoOverlay(frame: GeoOverlayFrame, point: GeoPoint, pointer: "mouse" | "touch" = "mouse"): GeoOverlayHit | undefined {
  const { size, occluders, endpoints = [], callout } = frame;
  if (!pointVisible(size, point, occluders)) return;
  const radius = pointer === "touch" ? 24 : 15;
  const nearPoint = (target: GeoPoint) => Math.hypot(point.x - target.x, point.y - target.y) <= radius;
  const topicNodes = callout?.nodes ?? [];
  if (callout && topicNodes.some(node => node.visible && pointVisible(size, node.point, occluders) && nearPoint(node.point))) {
    return { kind: "callout", id: callout.id };
  }
  if (callout && frame.leaders?.id === callout.id && frame.leaders.lines.some(([a,b]) =>
      nearSegment(point,a,b,pointer === "touch" ? 16 : 7))) return {kind:"callout",id:callout.id};
  const relations = visibleGeoRelations(size, frame.relations, occluders);
  const hitRelation = (role: GeoRelation["role"]) => relations.find(({ relation, runs }) => relation.role === role && (
    relation.nodes?.some(node => node.visible && pointVisible(size, node.point, occluders) && nearPoint(node.point))
    || runs.some(run => run.some((b, i) => i > 0 && nearSegment(point, run[i - 1], b, radius)))
  ));
  const topic = hitRelation("topic");
  if (topic) return { kind: "relation", id: topic.relation.id };

  let nearest: GeoEndpointGroup | undefined;
  let nearestDistance = radius;
  for (const group of groupGeoEndpoints(endpoints, size, occluders)) {
    const distance = Math.hypot(point.x - group.point.x, point.y - group.point.y);
    if (distance > nearestDistance) continue;
    if (!nearest || distance < nearestDistance) {
      nearest = group;
      nearestDistance = distance;
    }
  }
  if (nearest) {
    const picks = nearest.endpoints.map(endpointActivation);
    return picks.length === 1 ? picks[0] : { kind: "endpoints", endpoints: picks };
  }
  const shared = hitRelation("shared-doi");
  return shared && { kind: "relation", id: shared.relation.id };
}
