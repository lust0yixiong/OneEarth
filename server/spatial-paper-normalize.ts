import { rectangle } from "../src/domain/geo-rectangle";
import type { Coordinate, SourceProfile } from "../src/domain/types";

type Row = Record<string, unknown>;
const obj = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(obj) : [];
const str = (value: unknown) => typeof value === "string" ? value.trim() : "";
const strings = (value: unknown) => Array.isArray(value) ? value.map(str).filter(Boolean) : [];

export interface NormalizedPaperSpace {
  points: Coordinate[];
  area: SourceProfile["area"];
  coverage: string;
  world: boolean;
  broad: boolean;
}

/** Spatial metadata normalization moved from the discovery service; pure and synchronous. */
export function normalizePaperSpace(spatial: unknown): NormalizedPaperSpace {
  const points: Coordinate[] = [];
  const boxes: number[][] = [];
  const labels: string[] = [];
  for (const item of rows(obj(spatial).values)) {
    const value = obj(item.value);
    labels.push(...strings(value.places));
    if (value.raw_kind === "geoLocations" && Array.isArray(value.points)) {
      for (const point of value.points) {
        if (!Array.isArray(point) || point.length !== 2 || !point.every(x => typeof x === "number" || (typeof x === "string" && x.trim()))) continue;
        const [lat,lon] = point.map(Number);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180) points.push([lon,lat]);
      }
    }
    const rawBox = value.bbox;
    const b=Array.isArray(rawBox) && rawBox.length===4 && rawBox.every(v=>typeof v==="number" || (typeof v==="string" && v.trim()))?rawBox.map(Number):[];
    if (b.length === 4 && b.every(Number.isFinite)) {
      const [w,s,e,n] = b;
      if (w>=-180 && e<=180 && w<e && s>=-90 && n<=90 && s<n) boxes.push(b as number[]);
    }
  }
  const world = boxes.some(([w,s,e,n]) => w===-180 && e===180 && s===-90 && n===90);
  const polygons = boxes.map(([w,s,e,n]) => rectangle(w,s,e,n));
  const area: SourceProfile["area"] = world || !boxes.length ? undefined : boxes.length === 1
    ? polygons[0]
    : {type:"MultiPolygon", coordinates:polygons.flatMap(p=>p.coordinates)};
  const coverage = world ? "官方元数据标注全球范围" : [
    ...boxes.map(b=>"官方边界框（西、南、东、北）"+b.join(", ")),
    ...(points.length ? [points.length+" 个官方坐标"] : []), ...labels,
  ].join(" · ") || "官方元数据未提供可定位范围";
  return {points, area, coverage, world,broad:boxes.some(([w,,e])=>e-w>=180)};
}
