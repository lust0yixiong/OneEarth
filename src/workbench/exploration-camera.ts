import { cellToLatLng } from "h3-js";
import { geoCentroid, geoDistance } from "d3-geo";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import type { CoverageSelection } from "../domain/coverage-attachment";
import type { MapCamera } from "./GeoView";

// The visual centre is independent of the exact point the researcher clicked.
export function cellCamera(selection: CoverageSelection, current: MapCamera): MapCamera {
  const [lat, lon] = cellToLatLng(selection.id);
  const zoom = Math.min(2200, Math.max(current.zoom, 2.2 * 2.6 ** (selection.grid.n - 2)));
  return { center: [lon, lat], zoom, animate: true };
}

export function questionCamera(question: Pick<PublishedHomeQuestion,"anchors">, current: MapCamera): MapCamera | undefined {
  const points = question.anchors?.map(anchor => anchor.point);
  if (!points?.length) return;
  const center = geoCentroid({type:"MultiPoint", coordinates:points});
  const nearest = points.reduce((a,b)=>geoDistance(current.center,a) <= geoDistance(current.center,b) ? a : b);
  const extent = Math.max(...points.map(point => geoDistance(center,point)));
  if (!Number.isFinite(extent) || extent >= Math.PI / 2) return {center:nearest,zoom:1,animate:true};
  return {center, zoom:Math.max(1,Math.min(2.3,0.74 / Math.max(0.01,Math.sin(extent)))), animate:true};
}
