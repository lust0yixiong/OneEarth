import { cellToLatLng, isValidCell } from "h3-js";
import { loadDesktopRelief } from "../globe/desktop-relief";
import { atlasOpeningMesh } from "../globe/desktop-atlas-style";
import type { MapCamera } from "./GeoView";
import type { GeoCardContent } from "./geo-overlay";
import type { CoverageSelection } from "../domain/coverage-attachment";

const revealDuration = 4470;
const wrap = (degrees: number) => ((degrees + 540) % 360) - 180;
const ease = (t: number) => t * t * (3 - 2 * t);

export function focusStep(from: MapCamera, target: MapCamera, elapsed: number): MapCamera {
  const t = ease(Math.min(1, elapsed / 620));
  const [lon, lat] = from.center;
  if (t === 1) return { center: target.center, zoom: target.zoom };
  return {
    center: [wrap(lon + wrap(target.center[0] - lon) * t), lat + (target.center[1] - lat) * t],
    zoom: from.zoom * (target.zoom / from.zoom) ** t,
  };
}

export type ResearchCell = { topic:string; dois:number; haina?:number };
export function gridReading(cell: CoverageSelection, band?: number, products?: number, dois?: number, research?: ResearchCell): GeoCardContent {
  // Study centres, footprints and hub records use different counting rules.
  // Missing hub evidence must never be inferred from product coverage.
  const verified = cell.grid.system === "h3" && cell.grid.n === 2 && isValidCell(cell.id) && research &&
    Number.isSafeInteger(research.dois) && research.dois >= 0 ? research : undefined;
  const [lat, lon] = verified ? cellToLatLng(cell.id) : [cell.point[1],cell.point[0]];
  const hub = verified?.haina;
  const coordinate = Math.abs(lon).toFixed(2) + "°" + (lon < 0 ? "W" : "E") + "  " +
    Math.abs(lat).toFixed(2) + "°" + (lat < 0 ? "S" : "N");
  if (verified) return {
    title: verified.topic.trim() || "研究区中心网格",
    coordinate: coordinate + " · " + cell.id.slice(0,9),
    rows: ["研究 DOI " + verified.dois + " 个", hub !== undefined && Number.isSafeInteger(hub) && hub >= 0
      ? "海纳线索 " + hub + " 条" : "海纳线索待核实"],
    hint: "点击按科研问题浏览本网格 →",
  };
  const heat = band === undefined ? "" : band === -1 ? "暂未收录研究区中心" : "研究热度等级 " + (band + 1) + " / 72";
  return {
    title: heat || cell.grid.label + " 网格",
    coordinate,
    rows: ["格内产品 " + (products ?? "待核实"), "公开地图 DOI " + (dois ?? "待核实")],
    hint: cell.grid.n === 2 ? "点击按科研问题浏览" : "点击查看格内资料",
  };
}

/** The camera and draw loop belong to GeoView. No timers here start data reads. */
export function globeMotion(host: HTMLElement, camera: {current: MapCamera}, idle: () => boolean,
  schedule: () => void, signal: AbortSignal) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let relief: Awaited<ReturnType<typeof loadDesktopRelief>> = null;
  let opening = idle() && !reduce.matches && camera.current.zoom === 1;
  let age = 0, previous = 0, paused = false;
  let flight: {from: MapCamera; target: MapCamera; elapsed: number} | undefined;
  let timeout: number | undefined;
  function finishOpening() {
    opening = false;
    window.clearTimeout(timeout);
    relief?.dispose();
    relief = null;
  }
  if (opening) {
    // A missing texture or unavailable GPU must never block the live data map.
    timeout = window.setTimeout(() => { finishOpening(); schedule(); }, 1600);
    void loadDesktopRelief().then(value => {
      if (!opening) { value?.dispose(); return; }
      window.clearTimeout(timeout);
      if (!value) finishOpening();
      else relief = value;
      schedule();
    }).catch(() => { finishOpening(); schedule(); });
  }
  signal.addEventListener("abort", finishOpening, {once:true});
  const wake = () => { previous = 0; schedule(); };
  document.addEventListener("visibilitychange", wake, {signal});
  reduce.addEventListener("change", wake, {signal});
  for (const name of ["focusin", "focusout", "pointerover", "pointerout"] as const) {
    document.addEventListener(name, wake, {signal});
  }
  function interrupt() {
    finishOpening();
    if (flight) camera.current = { ...camera.current };
    flight = undefined;
    wake();
  }
  function focus(target: MapCamera) {
    interrupt();
    if (target.animate && !reduce.matches && !document.hidden) {
      flight = {from: camera.current, target, elapsed: 0};
    } else camera.current = {center: target.center, zoom: target.zoom};
  }
  function advance(now: number, interacting: boolean) {
    const elapsed = previous ? Math.min(90, now - previous) : 0;
    previous = 0;
    if (flight) {
      flight.elapsed += elapsed;
      if (reduce.matches || document.hidden || flight.elapsed >= 620) {
        camera.current = {center: flight.target.center, zoom: flight.target.zoom};
        flight = undefined;
        return false;
      }
      camera.current = focusStep(flight.from, flight.target, flight.elapsed);
      previous = now;
      schedule();
      return true;
    }
    if (!idle() || reduce.matches || camera.current.zoom > 1.08 ||
        document.activeElement?.matches("textarea,input,[contenteditable=true]")) {
      if (opening) finishOpening();
      return false;
    }
    if (document.hidden || paused || (opening && !relief)) return false;
    if (opening) {
      age += elapsed;
      if (age >= revealDuration) finishOpening();
    }
    if (!opening && (interacting ||
        host.querySelector(":is([data-geo-callout],.oe-go-relation-line,.v21-map-tools):is(:focus-within,:hover)"))) return false;
    previous = now;
    schedule();
    // Keep storage untouched. Only the live camera ref follows the rotating globe.
    if (!elapsed) return false;
    const {center:[lon, lat], zoom} = camera.current;
    camera.current = {center:[wrap(lon + 2.12 * elapsed / 1000), lat], zoom};
    return true;
  }
  function paint(ctx: CanvasRenderingContext2D, radius: number, mesh: () => void) {
    if (!relief || !opening) return;
    const {width, height} = ctx.canvas;
    const r = radius * ctx.getTransform().a;
    ctx.save();
    ctx.resetTransform();
    relief.draw(ctx, {...camera.current, reason:"opening"}, width / 2, height / 2, r, width, height, age);
    ctx.restore();
    if (age > 920) {
      const scale = ctx.getTransform();
      ctx.globalAlpha = Math.min(1, (age - 920) / 650, (revealDuration - age) / 700);
      ctx.strokeStyle = atlasOpeningMesh(ctx, width / (2 * scale.a), height / (2 * scale.d), radius, age);
      ctx.lineWidth = .78;
      ctx.beginPath();
      mesh();
      ctx.stroke();
    }
  }
  return {
    get opening() { return opening; },
    get covered() { return opening && age < 1820; },
    get flying() { return !!flight; },
    get scale() { return opening ? 1 + (host.clientWidth < 470 ? .025 : .043) * (1 - ease(Math.min(1, age / 4350))) : 1; },
    get waiting() { return opening && !relief; },
    toggle() { paused = !paused; interrupt(); },
    stop() { paused = true; interrupt(); },
    reset() { paused = false; interrupt(); },
    interrupt, focus, advance, paint,
  };
}
