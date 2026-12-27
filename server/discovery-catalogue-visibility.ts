/** Ordinary catalogue JSON is not a source of query-highlight grants. Keep
 * unrelated fields and text intact, including in historical editions. Only
 * copy branches that contain the reserved key, never modify stored records. */
export function withoutQueryHighlight<T>(value:T):T {
  if (!value || typeof value!=="object") return value;
  if (Array.isArray(value)) {
    let copy:unknown[]|undefined;
    for (let i=0;i<value.length;i++) {
      const child=withoutQueryHighlight(value[i]);
      if (child!==value[i]) (copy??=value.slice())[i]=child;
    }
    return (copy??value) as T;
  }
  const row=value as Record<string,unknown>;
  let copy:Record<string,unknown>|undefined;
  for (const key of Object.keys(row)) {
    if (key==="queryHighlight" || key==="spatialGrants" || key==="studyCenterIntensity" ||
        key==="comparisonGeo" || key==="comparisonEntry" || key==="comparison-geo" || key==="comparison-entry") {
      delete (copy??={...row})[key];
      continue;
    }
    const child=withoutQueryHighlight(row[key]);
    if (child!==row[key]) (copy??={...row})[key]=child;
  }
  return (copy??value) as T;
}
