import type { ViewportCell } from "../globe/viewport-pool";
import { frameIntensityColor, intensityColor, type IntensityFrame } from "./intensity";

// The public product count is a different measure from the study centre
// projection. A missing, stale or zero product count must never gain a colour.
const productColors = ["#65c5b7", "#40b69e", "#1f9a89", "#117e80", "#0e6676", "#104d67"] as const;
export const productCoverageRamp = "linear-gradient(90deg," + productColors.join(",") + ")";

export function productColor(count: number | undefined) {
  if (count === undefined || !Number.isSafeInteger(count) || count < 1) return;
  return productColors[Math.min(productColors.length - 1, Math.floor(Math.log2(count)))];
}

export function surfaceColor(cell: string, viewportKey: string, frame?: IntensityFrame, products?: ReadonlyMap<string, number>) {
  if (frame) return frameIntensityColor(frame, viewportKey, cell);
  return productColor(products?.get(cell));
}

export function globeRadius(width: number, height: number, desktopSearch = false) {
  // In split reading mode the earth continues behind the edge of the reading pane.
  // This changes the projection, not the persisted camera or H3 resolution.
  if (desktopSearch) return Math.min(width * .59, height * .57);
  return Math.min(width * (width <= 470 ? .479 : .481), height * .481);
}

type Surface = { width: number; height: number; radius: number; zoom: number };

/** Dimensional light is continuous across the sphere, never derived from
 * synthetic grid values. Only the cell fill pass encodes verified measures. */
export function paintBase(ctx: CanvasRenderingContext2D, { width, height, radius, zoom }: Surface, land?: Path2D) {
  const cx = width / 2, cy = height / 2;
  const r = radius * zoom;
  ctx.clearRect(0, 0, width, height);
  if (zoom <= 1.3) {
    const halo = ctx.createRadialGradient(cx, cy + .025 * r, r * .88, cx, cy + .025 * r, r * 1.19);
    halo.addColorStop(0, "rgba(15,79,112,.24)");
    halo.addColorStop(.39, "rgba(15,79,112,.09)");
    halo.addColorStop(.72, "rgba(54,121,157,.025)");
    halo.addColorStop(1, "rgba(54,121,157,0)");
    ctx.fillStyle = halo; ctx.fillRect(0, 0, width, height);
    // Fade the outer edge of the shadow within the canvas, leaving the
    // narrower side margins clean where the globe meets the page.
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    for (const gradient of [ctx.createLinearGradient(0, 0, width, 0), ctx.createLinearGradient(0, 0, 0, height)]) {
      gradient.addColorStop(0, "transparent"); gradient.addColorStop(.045, "#fff");
      gradient.addColorStop(.955, "#fff"); gradient.addColorStop(1, "transparent");
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }

  ctx.beginPath(); ctx.arc(cx, cy, Math.min(2 * Math.max(width, height), r), 0, 2 * Math.PI); ctx.clip();
  const water = ctx.createRadialGradient(cx + radius * .32, cy - radius * .46, 0, cx, cy, radius);
  water.addColorStop(0, "#f9fcfe"); water.addColorStop(.52, "#ecf5fa");
  water.addColorStop(.82, "#d7e8f3"); water.addColorStop(.97, "#bfd6e7"); water.addColorStop(1, "#afcee3");
  ctx.fillStyle = water; ctx.fillRect(0, 0, width, height);
  const light = ctx.createLinearGradient(cx + .50 * radius, cy - radius, cx - .67 * radius, cy + .95 * radius);
  light.addColorStop(.03, "#ffffff74"); light.addColorStop(.54, "#f3f9ff00"); light.addColorStop(1, "#1246701e");
  ctx.fillStyle = light; ctx.fillRect(0, 0, width, height);
  if (land) {
    ctx.fillStyle = "#91b2ad39";
    ctx.fill(land);
  }
}

export function paintCoast(ctx: CanvasRenderingContext2D, { width, height, radius, zoom }: Surface, weight: number, land?: Path2D) {
  if (land) {
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(250,255,255,.57)"; ctx.lineWidth = 2.2 * weight; ctx.stroke(land);
    ctx.strokeStyle = "rgba(46,109,132,.64)"; ctx.lineWidth = Math.max(.8, 1.03 * weight); ctx.stroke(land);
  }
  if (zoom > 2.2) return;
  const x = width / 2, y = height / 2, r = radius * zoom;
  const air = ctx.createRadialGradient(x, y, r * .72, x, y, r);
  air.addColorStop(0, "#a5cce400"); air.addColorStop(.77, "#9ac2de0f"); air.addColorStop(1, "#e3f8ff89");
  ctx.fillStyle = air; ctx.fillRect(0, 0, width, height);
  if (zoom < 1.35) {
    ctx.beginPath(); ctx.arc(x, y, r - Math.min(.5, r), 0, Math.PI * 2);
    ctx.strokeStyle = "#eaf7ffbd"; ctx.lineWidth = 1.1; ctx.stroke();
  }
}

/** Draw the V2.1 neutral mesh first. Group published cells by band and finish
 * all fills before their borders so an adjacent cell cannot erase a white edge.
 * Never infer an intensity from a product count or from a neighbouring cell. */
export function paintStudyGrid(
  ctx: CanvasRenderingContext2D,
  cells: readonly ViewportCell[],
  trace: (geometry: ViewportCell["geometry"]) => void,
  frame: IntensityFrame,
  weight: number,
  focus?: ReadonlySet<string>,
) {
  const normal = new Map<number,ViewportCell[]>();
  const selected = new Map<number,ViewportCell[]>();
  const hits: ViewportCell[] = [];
  const dim = !!focus?.size;
  ctx.save();
  ctx.beginPath();
  for (const cell of cells) {
    trace(cell.geometry);
    const hit = focus?.has(cell.id);
    if (hit) hits.push(cell);
    const band = frame.bands.get(cell.id);
    if (band === undefined || band < 0 || band > 71 || !Number.isInteger(band)) continue;
    const bins = hit ? selected : normal;
    if (!bins.has(band)) bins.set(band, []);
    bins.get(band)!.push(cell);
  }
  ctx.strokeStyle = "#37699335"; ctx.lineWidth = .56 * weight; ctx.stroke();
  function path(rows: readonly ViewportCell[]) {
    ctx.beginPath();
    for (const row of rows) trace(row.geometry);
  }
  function fill(bins: Map<number,ViewportCell[]>, opacity: number) {
    ctx.globalAlpha = opacity;
    for (const band of [...bins.keys()].sort((a,b) => a-b)) {
      path(bins.get(band)!);
      ctx.fillStyle = intensityColor(band)!;
      ctx.fill();
    }
  }
  fill(normal, dim ? .28 : .97);
  if (dim) {
    fill(selected,.92);
    ctx.globalAlpha=.95; ctx.strokeStyle="#087376"; ctx.lineWidth=1.25*weight;
    path(hits); ctx.stroke();
  } else {
    ctx.globalAlpha=1; ctx.strokeStyle="#ffffffca"; ctx.lineWidth=.84*weight;
    for (const rows of normal.values()) { path(rows); ctx.stroke(); }
  }
  ctx.restore();
}
