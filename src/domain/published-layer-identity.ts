export function isForestDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export const datasetLayers={rain:"nasa:imerg-monthly",rivers:"glofas:brazil-55-2024",lightning:"noaa:nldn-conus-2024",forest:"haina:1846764",c40:"haina:1846639"} as const;
export const publishedLayerTitles={forest:"大兴安岭森林 · 时空嵌入",c40:"C40 城市 · landuse 嵌入"} as const;
