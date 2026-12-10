import {createHash} from "node:crypto";
import {readdir, readFile} from "node:fs/promises";
import path from "node:path";
import {gunzipSync} from "node:zlib";
import type {Bounds, Layer} from "../../server/spatial-store";
import {publishedC40Cities} from "../../server/workspace-c40-publication";
import {publishedForestDates} from "../../server/workspace-forest-publication";
import {readRainCatalog} from "../../src/domain/rain-catalog";
import {validRainObservationSource} from "../../src/domain/layer-observations";
import {rainFactors, rainGrid, rainTileSize, type RainCatalog, type RainManifest} from "../../src/domain/rainfall";

/** Repository-tracked assets of the fixed spatial seed. The seed reads nothing outside these directories. */
export const spatialFixtureAssets = {
  imerg: {id: "imerg", directory: "public/visualizations/precip/imerg-v07b-2024", year: 2024, month: 7},
  forest: {id: "1846764", directory: "public/visualizations/haina/1846764", frames: 12},
  c40: {id: "1846639", directory: "public/visualizations/haina/1846639", images: 3},
} as const;

export type FixtureInput = {path: string; sha256: string; size: number};
export type FixtureRoute = {
  layer: string; route: string; media: string; starts: string | null; ends: string | null; level: number | null;
  bounds: Bounds | null; sha256: string; size: number;
  /** Digest of the original a derived asset came from, as the tracked manifest records it; null when it records none. */
  sourceSha256: string | null;
  inputs: string[];
};
export type FixtureDerivation = {
  rule: string; originals: FixtureInput[];
  files: {route: string; sha256: string; size: number; rule: string; from: string[]}[];
};
export type SpatialFixture = {
  layers: Layer[]; routes: FixtureRoute[]; inputs: FixtureInput[]; payload: Map<string, Buffer>;
  facts: Record<string, unknown>; derivation: FixtureDerivation;
};
/** A published month carries its bands and native-grid digest beside the shared month fields. */
export type PublishedMonth = NonNullable<RainManifest["months"][number]> &
  {bands: (number | null)[]; nativeSha256: string; source: {unit: string}};

const imergSource = "https://gpm.nasa.gov/data/imerg";
const sha256 = /^[a-f0-9]{64}$/u;
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

type Collect = {
  file(relative: string): Promise<FixtureInput & {bytes: Buffer}>;
  route(layer: Layer, route: string, media: string, bytes: Buffer, starts: string | null, ends: string | null,
    level: number | null, bounds: Bounds | null, inputs: string[], sourceSha256?: string | null): void;
  /** Records how a file the seed derives from a tracked asset was produced. */
  derived(original: FixtureInput, files: {route: string; bytes: Buffer; rule: string; from: string[]}[]): void;
};

function invalid(detail: string): never {
  throw Error("时空固定种子输入无效：" + detail);
}
/** A manifest that does not parse is reported by name, like every other unusable input. */
function parse(file: {path: string; bytes: Buffer}) {
  try {return JSON.parse(file.bytes.toString("utf8"));}
  catch {invalid(file.path + " 不是有效的 JSON");}
}

/** Every directory entry must equal the expected names, so a missing or foreign asset fails the seed. */
async function exactDirectory(root: string, directory: string, expected: string[]) {
  const present = (await readdir(path.join(root, directory))).sort(order);
  const wanted = [...expected].sort(order);
  if (present.join("\n") !== wanted.join("\n")) {
    const missing = wanted.filter(name => !present.includes(name));
    const foreign = present.filter(name => !wanted.includes(name));
    invalid(directory + " 与固定清单不一致：缺 " + missing.length + " 项，多 " + foreign.length + " 项" +
      (foreign.length ? "（" + foreign.slice(0, 5).join("、") + "）" : ""));
  }
}

async function imerg(root: string, collect: Collect, facts: Record<string, unknown>) {
  const {id, directory, year, month} = spatialFixtureAssets.imerg;
  const mm = String(month).padStart(2, "0");
  const tracked = await collect.file(directory + "/manifest.json");
  const original = parse(tracked);
  // The tracked file is the original direct asset layout: monthly sources, no published months or identity.
  if (!original || typeof original !== "object" || Array.isArray(original) || "months" in original)
    invalid("IMERG 清单不是旧的直接素材布局");
  if (original.year !== year || original.step !== rainGrid.step || original.columns !== rainGrid.columns ||
    original.rows !== rainGrid.rows || original.tileSize !== rainTileSize || String(original.factors) !== String(rainFactors) ||
    original.unit !== "mm/day" || original.scale !== 0.01 || original.missing !== 65535 || !Array.isArray(original.bands) ||
    original.bands.length !== 12 || original.bands.some((band: unknown) => !Array.isArray(band) || band.length !== 18) ||
    !Array.isArray(original.sources) || original.sources.length !== 12)
    invalid("IMERG 清单的网格、单位或分带与产品约定不一致");
  const origin = original.sources[month - 1];
  if (origin?.month !== month || typeof origin.sha256 !== "string" || !sha256.test(origin.sha256) ||
    !validRainObservationSource(origin.url, "Final", year + "-" + mm))
    invalid("IMERG 清单缺少 " + year + "-" + mm + " 的 Final 来源");

  // Published paths follow the precipitation publisher: {year}/{month}-{run}-{source digest}.
  const name = mm + "-final-" + origin.sha256.slice(0, 12);
  const published = year + "/" + name;
  await exactDirectory(root, directory + "/" + mm, rainFactors.map((_factor, level) => String(level)));
  const layer: Layer = {id, entity_id: "nasa:imerg-monthly", version: "V07B", title: "NASA GPM IMERG 月降水", source: imergSource};
  const starts = year + "-" + mm + "-01", ends = monthEnd(year, month);
  const tileBytes = rainTileSize * rainTileSize * 2;
  const native: Buffer[] = [];
  const counts: Record<string, number> = {};
  for (const [level, factor] of rainFactors.entries()) {
    const degrees = rainGrid.step * rainTileSize * factor;
    const columns = rainGrid.columns / (rainTileSize * factor), rows = rainGrid.rows / (rainTileSize * factor);
    const tiles = directory + "/" + mm + "/" + level;
    const names: string[] = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) names.push(x + "-" + y + ".bin.gz");
    await exactDirectory(root, tiles, names);
    counts[String(level)] = names.length;
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
      const tile = await collect.file(tiles + "/" + names[y * columns + x]);
      let bytes: Buffer;
      try {bytes = gunzipSync(tile.bytes);} catch {invalid(tile.path + " 不是有效的 gzip 瓦片");}
      if (bytes.length !== tileBytes) invalid(tile.path + " 解压后不是 " + tileBytes + " 字节");
      if (level === 2) native.push(bytes);
      const west = -180 + x * degrees, north = 90 - y * degrees;
      collect.route(layer, "/precip-data/" + published + "/" + level + "/" + names[y * columns + x],
        "application/octet-stream", tile.bytes, starts, ends, level,
        [west, north - degrees, west + degrees, north], [tile.path], origin.sha256);
    }
  }

  // The publisher stores each month with its own bands and the digest of the native grid.
  const entry: PublishedMonth = {
    month, path: published, bands: original.bands[month - 1],
    source: {run: "Final", version: "V07B", url: origin.url, sha256: origin.sha256, unit: "mm/hr",
      conversion: "monthly mean rate × 24 → mm/day", doi: "10.5067/GPM/IMERG/3B-MONTH/07"},
    complete: true, through: ends, nativeSha256: digest(Buffer.concat(native)),
  };
  const months: Array<PublishedMonth | null> = Array.from({length: 12}, (_value, index) => index === month - 1 ? entry : null);
  const manifest: RainManifest = {
    id: "imerg-" + year + "-" + digest(JSON.stringify(months)).slice(0, 12), product: "GPM IMERG", year,
    step: rainGrid.step, columns: rainGrid.columns, rows: rainGrid.rows, tileSize: rainTileSize, factors: [...rainFactors],
    unit: "mm/day", scale: 0.01, missing: 65535, months,
    bands: months.map(item => item ? item.bands : Array.from({length: 18}, () => null)), source: imergSource,
  };
  const catalog: RainCatalog = {id: "imerg-monthly", defaultYear: year, years: [{year, months: [month]}]};
  // The globe and the observation reader accept the publication only under these conditions.
  if (!new RegExp("^imerg-" + year + "-[a-f0-9]{12}$", "u").test(manifest.id) || manifest.months.some((item, index) =>
    item && (item.month !== index + 1 || !item.path.startsWith(year + "/") || item.through !== monthEnd(year, item.month))))
    invalid("生成的 IMERG 清单不满足产品读取约定");
  const publishedMonths = readRainCatalog(JSON.parse(JSON.stringify(catalog))).years.flatMap(entry => entry.months);
  if (publishedMonths.some(item => !manifest.months[item - 1]))
    invalid("生成的 IMERG 目录引用了未发布的月份");
  const catalogBytes = Buffer.from(JSON.stringify(catalog)), manifestBytes = Buffer.from(JSON.stringify(manifest));
  collect.route(layer, "/precip-data/catalog.json", "application/json", catalogBytes, null, null, null, null, []);
  collect.route(layer, "/precip-data/" + year + "/manifest.json", "application/json", manifestBytes, null, null, null, null, []);
  // A derived file exists only in the object store; the rule and the original it comes from are reported beside it.
  collect.derived(tracked, [
    {route: "/precip-data/catalog.json", bytes: catalogBytes, from: [tracked.path],
      rule: "只列实际存在的 " + year + " 年 " + month + " 月，不提供其他年份或月份"},
    {route: "/precip-data/" + year + "/manifest.json", bytes: manifestBytes, from: [tracked.path],
      rule: "沿用年度清单的网格、单位、分带与该月来源；months 只填该月，其余为 null，未发布月份的分带为 null；" +
        "月份路径为 年/月-运行-来源 sha256 前 12 位；编号为 imerg-年- months 序列化后的 sha256 前 12 位；" +
        "nativeSha256 为 2 级瓦片解压后按 y、x 升序拼接的 sha256"},
  ]);
  Object.assign(facts, {imergSourceUrl: origin.url, imergSourceSha256: origin.sha256, imergMonthPath: published,
    imergNativeSha256: entry.nativeSha256, imergManifestId: manifest.id, imergTiles: counts, imergPeriod: starts + "/" + ends});
}

async function haina(root: string, collect: Collect, kind: "forest" | "c40", facts: Record<string, unknown>) {
  const {id, directory} = spatialFixtureAssets[kind];
  const tracked = await collect.file(directory + "/manifest.json");
  const data = parse(tracked);
  // The runtime reads this manifest through its own publication validators.
  const expected = kind === "forest" ? spatialFixtureAssets.forest.frames : spatialFixtureAssets.c40.images;
  let dates: string[] | null = null, published: number;
  try {
    if (kind === "forest") dates = publishedForestDates(data);
    published = kind === "forest" ? dates!.length : publishedC40Cities(data).length;
  } catch {invalid(directory + " 的清单未通过运行时发布校验");}
  const frames: any[] = kind === "forest" ? data.frames : data.cities;
  if (published !== expected || frames.length !== expected) invalid(directory + " 的发布条目数不是 " + expected);
  const layer: Layer = {id, entity_id: "haina:" + id, version: String(data.version), title: data.name || "海纳 " + id,
    source: "https://cn.zero2x.org/data-hub/portal/dataset?id=" + id};
  const base = "/visualizations/haina/" + id;
  const images: string[] = [];
  for (const frame of frames) {
    const file = path.basename(frame.image ?? "");
    if (typeof frame.image !== "string" || frame.image !== base + "/" + file || !file.endsWith(".webp") ||
      frame.bounds !== undefined && !(Array.isArray(frame.bounds) && frame.bounds.length === 4 && frame.bounds.every(Number.isFinite)))
      invalid(directory + " 的条目没有指向本目录的图像或范围无效");
    const image = await collect.file(directory + "/" + file);
    if (image.bytes.subarray(0, 4).toString() !== "RIFF" || image.bytes.subarray(8, 12).toString() !== "WEBP")
      invalid(image.path + " 不是 WebP 图像");
    if (frame.sourceSha256 !== undefined && !sha256.test(frame.sourceSha256)) invalid(directory + " 的条目原件摘要无效：" + file);
    const date = frame.date ?? data.date ?? null;
    // The original's digest travels beside the WebP's own; neither stands in for the other.
    collect.route(layer, frame.image, "image/webp", image.bytes, date, date, 0, frame.bounds ?? data.grid?.bounds ?? null, [image.path],
      frame.sourceSha256 ?? null);
    images.push(file);
  }
  await exactDirectory(root, directory, [...images, "manifest.json"]);
  collect.route(layer, base + "/manifest.json", "application/json", tracked.bytes, null, null, null, null, [tracked.path]);
  Object.assign(facts, kind === "forest" ? {forestDates: dates, forestBounds: data.grid?.bounds ?? null} : {c40Cities: frames.map(frame => frame.id)});
}

/** Selects and verifies the fixed assets, then returns exactly what the seed publishes. */
export async function buildSpatialFixture(root: string): Promise<SpatialFixture> {
  const inputs: FixtureInput[] = [], routes: FixtureRoute[] = [], payload = new Map<string, Buffer>(), layers = new Map<string, Layer>();
  const facts: Record<string, unknown> = {};
  const files = new Map<string, FixtureInput & {bytes: Buffer}>();
  const derivation: FixtureDerivation = {rule: "", originals: [], files: []};
  const collect: Collect = {
    async file(relative) {
      let entry = files.get(relative);
      if (!entry) {
        let bytes: Buffer;
        try {bytes = await readFile(path.join(root, relative));}
        catch {invalid("无法读取固定输入 " + relative);}
        entry = {path: relative, sha256: digest(bytes), size: bytes.length, bytes};
        files.set(relative, entry);
        inputs.push({path: relative, sha256: entry.sha256, size: entry.size});
      }
      return entry;
    },
    route(layer, route, media, bytes, starts, ends, level, bounds, sources, sourceSha256 = null) {
      layers.set(layer.id, layer);
      payload.set(route, bytes);
      routes.push({layer: layer.id, route, media, starts, ends, level, bounds, sha256: digest(bytes), size: bytes.length,
        sourceSha256, inputs: sources});
    },
    derived(original, files) {
      derivation.rule = "派生件在内存中生成并发布到对象存储，不写入仓库或输入目录；原件与派生件的摘要分别记录";
      derivation.originals = [{path: original.path, sha256: original.sha256, size: original.size}];
      derivation.files = files.map(file => ({route: file.route, sha256: digest(file.bytes), size: file.bytes.length, rule: file.rule,
        from: file.from}));
    },
  };
  await imerg(root, collect, facts);
  await haina(root, collect, "forest", facts);
  await haina(root, collect, "c40", facts);
  if (new Set(routes.map(item => item.route)).size !== routes.length) invalid("目标路由重复");
  return {
    layers: [...layers.values()].sort((a, b) => order(a.id, b.id)),
    routes: routes.sort((a, b) => order(a.layer, b.layer) || order(a.route, b.route)),
    inputs: inputs.sort((a, b) => order(a.path, b.path)),
    payload,
    facts,
    derivation,
  };
}
