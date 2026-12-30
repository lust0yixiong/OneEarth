import { validHainaRecord, type HainaRecord } from "../src/domain/haina-record";
import { doiIdentifier } from "../src/domain/paper-record";

// An exact identifier in a published use is a catalogue lead only. Neither
// the paper's study centre nor that lead establishes a product footprint.
type Index = Map<string, Set<number>>;
function add(index:Index, key:string, id:number) {
  const ids = index.get(key) ?? new Set<number>();
  ids.add(id);
  index.set(key, ids);
}
function sourceDoi(url:string | undefined) {
  if (!url) return;
  const plain = doiIdentifier(url);
  if (plain) return plain;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password)
      return doiIdentifier(parsed.searchParams.get("persistentId"));
  } catch { /* Invalid locators are never treated as identifiers. */ }
}

// The public catalogue escapes the first slash as an underscore. Do not
// collapse distinct DOI suffixes a_b and a/b. Only the explicit nested
// product-key structures below have additional escaped path separators.
function catalogueDoi(identifier:string) {
  const raw = doiIdentifier(identifier);
  if (raw) return raw;
  const slug = identifier.toLowerCase().replace(/^https?_{1,2}(?:dx\.)?doi\.org_/, "");
  if (!/^10\.\d{4,9}_[^\s/?#]+$/.test(slug)) return;
  const value = slug.replace("_","/")
    .replace(/^10\.5067\/measures_(srtm|nasadem)_/,"10.5067/measures/$1/")
    .replace(/^10\.5067\/viirs_/,"10.5067/viirs/")
    .replace(/^10\.5067\/aqua_modis_l3m_chl_/,"10.5067/aqua/modis/l3m/chl/");
  return doiIdentifier(value);
}
function productCodes(row:HainaRecord, identifier:string) {
  const codes = new Set<string>();
  if (/^(?=[A-Z0-9_-]*\d)[A-Z][A-Z0-9_-]{3,39}$/.test(identifier)) codes.add(identifier);
  // Explicit short names in product fields, never words from a description,
  // provider, input product or research topic. Preserve collection suffixes.
  const terminal = /\(([A-Z][A-Z0-9_-]{3,39})\)\s*$/.exec(row.name)?.[1];
  if (terminal && /\d/.test(terminal) && !/\bV\d/i.test(row.name.split("(")[0])) codes.add(terminal);
  const collection = /^((?:MOD|MYD|MCD|VNP)\d{2}[A-Z]\d(?:\.\d{3})?)(?:\s|$)/.exec(row.name)?.[1];
  if (collection) codes.add(collection);
  if (/^MODIS (?:M(?:OD|YD|CD)\d{2}[A-Z]\d(?:, |$))+$/.test(row.name))
    for (const code of row.name.slice(6).split(", ")) codes.add(code);
  const merra = /^MERRA-2 ((?:inst|tavg)\d_\dd_[a-z]+_N[a-z]):/.exec(row.name)?.[1];
  if (merra) codes.add(merra);
  return codes;
}

/** Build once for a single complete Haina publication. The caller binds
 * catalogue and paper revisions and passes only a single authorized use. */
export function studyHaina(records:readonly HainaRecord[]):(text:string,doi:string)=>number[] {
  const direct:Index = new Map(), codes:Index = new Map();
  const seen = new Set<number>(), duplicates = new Set<number>();
  for (const row of records) {
    if (!validHainaRecord(row)) continue;
    if (seen.has(row.id)) duplicates.add(row.id);
    seen.add(row.id);
    if (row.access !== "Public" || !row.version.trim() || /^(?:unknown|n\/a|null|未知|待核)$/i.test(row.version.trim())) continue;
    const identifier = typeof row.sourceIdentifier === "string" ? row.sourceIdentifier.trim() : "";
    const doi = catalogueDoi(identifier);
    const locator = sourceDoi(row.sourceUrl);
    if (locator && doi && locator !== doi) continue;
    const key = doi ?? locator;
    if (key) add(direct,key,row.id);
    else for (const code of productCodes(row,identifier)) add(codes,code,row.id);
    add(codes,"haina:" + row.id,row.id);
    add(codes,"haina:" + row.id + "@" + row.version.trim(),row.id);
  }
  const valid = (ids:Iterable<number>) => [...ids].filter(id=>!duplicates.has(id)).sort((a,b)=>a-b);
  return (text,doi) => {
    const key = doiIdentifier(doi);
    if (!key) return [];
    const exact = valid(direct.get(key) ?? []);
    if (exact.length) return exact;
    const hits = new Set<number>();
    // The scoped usage may explicitly cite another dataset DOI. Do not
    // mine URLs or bibliography fragments for unrelated product codes.
    for (const match of text.matchAll(/(?:^|[\s(（,，;；])(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[a-z0-9._/-]+)(?=$|[\s),，;；。）])/gi)) {
      const cited = doiIdentifier(match[1].replace(/\.$/,""));
      if (cited) for (const id of direct.get(cited) ?? []) hits.add(id);
    }
    // Do not match a token embedded in an unrelated DOI, URL or longer code.
    const content = text.replace(/(?:https?:\/\/|(?:doi:)?10\.\d{4,9}\/)[^\s]+/gi," ");
    for (const token of content.matchAll(/(?<![A-Za-z0-9_@-])(?:haina:\d+(?:@[A-Za-z0-9_.-]+)?|[A-Za-z0-9_-]+)(?:\.\d+)*(?![A-Za-z0-9_@-]|\.[A-Za-z0-9_])/g)) {
      const ids = codes.get(token[0]);
      if (ids?.size === 1) for (const id of ids) hits.add(id);
    }
    return valid(hits);
  };
}
