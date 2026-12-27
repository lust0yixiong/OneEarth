import { cellToLatLng, getResolution, isValidCell } from "h3-js";
import { accountSignal, accountTab } from "../domain/account-runtime";
import { gridSpec } from "../domain/grid-input";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { homeCamera, type MapCamera } from "./GeoView";
import { restoreDraft } from "./composer";

type TimeDraft = { from: string; until: string; year: string; source: string };
const emptyTime = (): TimeDraft => ({ from: "", until: "", year: "", source: "" });
export function getSession(key: string) {
  try { return accountTab().getItem(key); } catch { return null; }
}
export function setSession(key: string, value: string) {
  if (accountSignal.aborted) return;
  try { accountTab().setItem(key, value); } catch { /* Browsing is available when optional local persistence fails. */ }
}
export function readDraft(id: string) {
  let time = emptyTime();
  let saved: unknown;
  try {
    const value: { time?: TimeDraft } | null = JSON.parse(getSession("v21/draft/" + id) ?? "null");
    saved = value;
    if (value?.time && [value.time.from, value.time.until, value.time.year, value.time.source].every(field => typeof field === "string")) time = value.time;
  } catch { /* Invalid local drafts have no effect on the research state. */ }
  return { state: restoreDraft(id, saved), time };
}

export function receiptKey(conversation: string, operation: string) { return "v21/submission/" + conversation + "/" + operation; }

export function readCamera(id: string): MapCamera {
  try {
    const camera = JSON.parse(getSession("v21/camera/" + id) ?? "null") as MapCamera | null;
    if (camera && Array.isArray(camera.center) && camera.center.length === 2 && camera.center.every(Number.isFinite) &&
        Math.abs(camera.center[0]) <= 180 && Math.abs(camera.center[1]) <= 90 && camera.zoom >= 1 && camera.zoom <= 2200) return camera;
  } catch { /* Use the original home camera when a local position is invalid. */ }
  return homeCamera;
}

export function gridLink(): CoverageSelection | undefined {
  const id = new URLSearchParams(location.search).get("cell");
  if (!id || !isValidCell(id)) return;
  const level = getResolution(id);
  if (level < 2 || level > 7) return;
  const [lat, lon] = cellToLatLng(id);
  return { id, point: [lon, lat], grid: gridSpec("h3", level) };
}
