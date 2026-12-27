const stops = [
  { band: 0, rgb: [163, 210, 219] }, { band: 7, rgb: [142, 207, 197] },
  { band: 22, rgb: [74, 179, 145] }, { band: 40, rgb: [24, 143, 126] },
  { band: 56, rgb: [16, 106, 113] }, { band: 71, rgb: [16, 77, 103] },
];

export type IntensitySlot = { year: number; singleYear: boolean };
export type IntensityCell = { value: number; band: number };
export type IntensityFrame = { viewportKey: string; bands: ReadonlyMap<string, number> };

export function validIntensitySlot(slot: IntensitySlot) {
  return Number.isInteger(slot.year) && slot.year >= 2000 && slot.year <= 2026 && typeof slot.singleYear === "boolean";
}

export function mapFrameKey(gridKey: string, cells: readonly string[]) {
  return gridKey + "/" + [...cells].sort().join(",");
}

export async function collectIntensityFrame(cells: readonly string[], signal: AbortSignal,
  load: (cells: string[]) => Promise<ReadonlyMap<string, IntensityCell> | undefined>) {
  if (!cells.length || new Set(cells).size !== cells.length) return;
  const bands = new Map<string, number>();
  for (let offset = 0; offset < cells.length; offset += 512) {
    signal.throwIfAborted();
    const batch = cells.slice(offset, offset + 512);
    const values = await load(batch);
    signal.throwIfAborted();
    if (!values || values.size !== batch.length) return;
    for (const cell of batch) {
      const value = values.get(cell);
      if (!value || intensityBand(value.value) !== value.band) return;
      bands.set(cell, value.band);
    }
  }
  return bands;
}

export function intensityBand(intensity: number | undefined) {
  if (intensity === undefined || !Number.isFinite(intensity) || intensity < 0) return undefined;
  if (intensity === 0) return -1;
  return Math.min(71, Math.round(71 * Math.log1p(intensity * 1.8) / Math.log(65)));
}

export function intensityColor(band: number | undefined) {
  if (band === undefined || !Number.isInteger(band) || band < 0 || band > 71) return undefined;
  const upper = stops.findIndex((stop, index) => index > 0 && stop.band >= band);
  const left = stops[upper - 1], right = stops[upper];
  const fraction = (band - left.band) / (right.band - left.band);
  return "rgb(" + left.rgb.map((value, index) => Math.round(value + (right.rgb[index] - value) * fraction)).join(",") + ")";
}

export function frameIntensityColor(frame: IntensityFrame | undefined, key: string, cell: string) {
  return frame?.viewportKey === key ? intensityColor(frame.bands.get(cell)) : undefined;
}
