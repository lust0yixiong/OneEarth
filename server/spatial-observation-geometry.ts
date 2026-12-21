import {geoArea,geoContains} from "d3-geo";
import type {Polygon} from "geojson";
import {isValidCell,getResolution} from "h3-js";
import {footprintInCell} from "../src/domain/push-observations";
import {cellAt,cellShape} from "../src/domain/spatial";
import type {Coordinate,GridSpec} from "../src/domain/types";
import type {ObservationFootprint,ObservationMatchRequest,ObservationMatchResponse,ObservationSpatialQuery,ObservationSpatialSelection} from "./spatial-observation-contract";

/** Invalid spatial input that the service must reject as a whole (400), never approximate. */
export class ObservationSpatialInputError extends Error {
  constructor(message = "空间查询或候选几何无效。") {
    super(message);
    this.name = "ObservationSpatialInputError";
  }
}

/**
 * Exact port of the baseline observation geometry normalization:
 * clone the official geometry, then reverse rings whose spherical area exceeds half the sphere.
 * The caller's geometry is never mutated; no cross-request cache is kept.
 */
export function normalizedObservationGeometry(footprint: ObservationFootprint): ObservationFootprint {
  const geometry = structuredClone(footprint);
  const polygons: number[][][][] =
    geometry.type === "Polygon" ? [geometry.coordinates] :
    geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  for (const rings of polygons) {
    if (rings.length && geoArea({ type: "Polygon", coordinates: [rings[0]] } as Polygon) > 2 * Math.PI) {
      rings.forEach(ring => ring.reverse());
    }
  }
  return geometry;
}

function checkedGrid({id,grid}:ObservationSpatialSelection):GridSpec{
  const {system,n,key}=grid;
  const invalid=()=>new ObservationSpatialInputError("选区网格或单元格无效。");
  if(system==="h3"){
    if(n<2||n>7||key!=="h"+n||!isValidCell(id)||getResolution(id)!==n)throw invalid();
  }else{
    if(![5,6,8,9,11,12].includes(n)||key!=="s"+n||!/^\d{1,20}$/.test(id))throw invalid();
    const bits=BigInt(id);
    if(bits<=0n||bits>>61n>5n||(bits&-bits)!==1n<<BigInt(2*(30-n)))throw invalid();
  }
  return {...grid,label:grid.label??key};
}

export interface ObservationGeometryMatcher {
  grid?: GridSpec;
  selectionCell?: Polygon;
}

/** Match one normalized official geometry against the exact point/selection conditions. */
export function observationGeometryMatches(
  footprint: ObservationFootprint,
  query: ObservationSpatialQuery,
  cache: ObservationGeometryMatcher = {},
): boolean {
  const geometry = normalizedObservationGeometry(footprint);
  if (!query.point && !query.selection) throw new ObservationSpatialInputError("缺少空间查询条件。");
  if (query.point && !geoContains(geometry, query.point)) return false;
  const selection = query.selection;
  if (!selection) return true;
  const grid=cache.grid??=checkedGrid(selection);
  if (geometry.type === "Point") {
    return cellAt(geometry.coordinates as Coordinate, grid) === selection.id;
  }
  if (!cache.selectionCell) cache.selectionCell = cellShape(selection.id, grid).geometry as Polygon;
  return footprintInCell(geometry, cache.selectionCell);
}

/** Pure batch computation; request structure is validated by the strict handler before calling. */
export function matchObservationCandidates(request: ObservationMatchRequest): ObservationMatchResponse {
  const cache: ObservationGeometryMatcher = {grid:request.query.selection?checkedGrid(request.query.selection):undefined};
  const results = request.candidates.map(candidate => ({
    id: candidate.id,
    matched: observationGeometryMatches(candidate.geometry, request.query, cache),
  }));
  return { version: request.version, results };
}
