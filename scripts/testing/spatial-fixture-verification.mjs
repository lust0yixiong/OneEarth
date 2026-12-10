import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

const rainAssetRoot = "public/visualizations/precip/imerg-v07b-2024";
const hainaRoot = "/visualizations/haina/";
const levels = [2, 50, 200];
const missingRoute = "/precip-data/oneearth-fixture-missing.bin.gz";
const layerRoute = "/api/spatial/layers";
const chunksRoute = layerRoute + "/imerg/chunks?bbox=102,26,111,35&start=2024-07-01&end=2024-07-31&level=2";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

export async function snapshotSpatial(connectionString) {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3_000, query_timeout: 5_000 });
  try {
    const layers = await pool.query("SELECT id,entity_id,version,title,source FROM layers ORDER BY id");
    const objects = await pool.query(
      "SELECT route,layer_id,starts::text,ends::text,level,ST_AsText(geom) AS polygon,hash,size,media " +
      "FROM layer_chunks ORDER BY route");
    return { layers: layers.rows, objects: objects.rows };
  } finally {
    await pool.end();
  }
}

export async function installPublicationFault(connectionString) {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3_000, query_timeout: 5_000 });
  try {
    await pool.query("CREATE FUNCTION fixture_reject_layer_write() RETURNS trigger LANGUAGE plpgsql " +
      "AS $$ BEGIN RAISE EXCEPTION 'fixture publication fault'; END $$");
    await pool.query("CREATE TRIGGER fixture_layer_write_failure BEFORE INSERT OR UPDATE ON layers " +
      "FOR EACH ROW EXECUTE FUNCTION fixture_reject_layer_write()");
  } finally {
    await pool.end();
  }
}

export function fixtureHttp(origin, route, signal, options) {
  return fetch(new URL(route, origin), { ...options, redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]) });
}

async function jsonResponse(origin, route, signal) {
  const response = await fixtureHttp(origin, route, signal);
  assert.equal(response.status, 200, route);
  return response.json();
}

async function fetchObject(origin, row, signal) {
  const response = await fixtureHttp(origin, row.route, signal);
  assert.equal(response.status, 200, row.route);
  assert.equal(response.headers.get("x-oneearth-service"), "spatial", row.route);
  assert.equal(response.headers.get("etag"), '"' + row.hash + '"', row.route);
  assert.equal(response.headers.get("content-type")?.split(";")[0], row.media, row.route);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, row.size, row.route);
  assert.equal(sha256(bytes), row.hash, row.route);
  return bytes;
}

export async function verifySpatialInventory(spatialUrl, snapshot, signal) {
  assert.deepEqual(snapshot.layers.map(row => [row.id, row.entity_id]), [
    ["1846639", "haina:1846639"], ["1846764", "haina:1846764"], ["imerg", "nasa:imerg-monthly"],
  ]);
  assert.equal(snapshot.layers[2].version, "V07B");
  assert.equal(snapshot.objects.length, 271);
  const indexed = new Map(snapshot.objects.map(row => [row.route, row]));
  const verified = new Set();

  async function verifyRoute(route, layer, expectedAsset) {
    const row = indexed.get(route);
    assert.ok(row, route);
    assert.equal(row.layer_id, layer, route);
    const bytes = await fetchObject(spatialUrl, row, signal);
    if (expectedAsset) {
      const original = await readFile(expectedAsset);
      assert.ok(bytes.equals(original), "Fixture source bytes differ: " + expectedAsset);
    }
    verified.add(route);
    return bytes;
  }

  const catalog = JSON.parse(await verifyRoute("/precip-data/catalog.json", "imerg"));
  assert.equal(catalog.defaultYear, 2024);
  assert.deepEqual(catalog.years, [{ year: 2024, months: [7] }]);
  const manifest = JSON.parse(await verifyRoute("/precip-data/2024/manifest.json", "imerg"));
  const months = manifest.months.filter(Boolean);
  assert.equal(manifest.year, 2024);
  assert.equal(months.length, 1);
  const july = months[0];
  assert.equal(july.month, 7);
  assert.equal(july.through, "2024-07-31");
  const sourceManifest = JSON.parse(await readFile(join(rainAssetRoot, "manifest.json"), "utf8"));
  assert.equal(july.source.sha256, sourceManifest.sources[6].sha256);
  assert.match(july.path, /^2024\/07(?:[-a-zA-Z0-9_]*)$/u);
  for (const [level, count] of levels.entries()) {
    const dir = join(rainAssetRoot, "07", String(level));
    const filenames = (await readdir(dir)).filter(name => /^\d+-\d+\.bin\.gz$/u.test(name)).sort();
    assert.equal(filenames.length, count, dir);
    for (const name of filenames) {
      const route = "/precip-data/" + july.path + "/" + level + "/" + name;
      await verifyRoute(route, "imerg", join(dir, name));
      const row = indexed.get(route);
      assert.equal(row.level, level, route);
      assert.deepEqual([row.starts, row.ends], ["2024-07-01", "2024-07-31"], route);
      assert.ok(row.polygon, route);
    }
  }

  for (const [layer, count] of [["1846639", 3], ["1846764", 12]]) {
    const route = hainaRoot + layer + "/manifest.json";
    const manifest = JSON.parse(await verifyRoute(route, layer, "public" + route));
    assert.equal(snapshot.layers.find(row => row.id === layer).version, String(manifest.version));
    const frames = manifest.frames ?? manifest.cities;
    assert.equal(frames.length, count);
    for (const frame of frames) await verifyRoute(frame.image, layer, "public" + frame.image);
  }
  assert.equal(verified.size, snapshot.objects.length);
  return [
    indexed.get("/precip-data/" + july.path + "/2/15-3.bin.gz"),
    indexed.get(hainaRoot + "1846639/shanghai.webp"),
    indexed.get(hainaRoot + "1846764/20230715.webp"),
  ];
}

export async function verifySpatialEndpoints(spatialUrl, workbenchUrl, snapshot, representatives, signal) {
  const spatial = await jsonResponse(spatialUrl, "/api/health", signal);
  const workbench = await jsonResponse(workbenchUrl, "/api/health", signal);
  assert.equal(spatial.service, "spatial");
  assert.equal(spatial.engine, "postgresql");
  assert.equal(spatial.objects, "s3");
  assert.match(spatial.postgis, /^\d+\.\d+/u);
  assert.equal(workbench.mode, "oneearth-next");
  const directChunks = await jsonResponse(spatialUrl, chunksRoute, signal);
  assert.ok(directChunks.chunks.length > 0);
  assert.ok(directChunks.chunks.every(row => row.route.includes("/07")));
  for (const origin of [spatialUrl, workbenchUrl]) {
    assert.deepEqual(await jsonResponse(origin, layerRoute, signal), snapshot.layers);
    assert.deepEqual(await jsonResponse(origin, chunksRoute, signal), directChunks);
    for (const row of representatives) {
      assert.ok(row, "Missing the expected representative object.");
      await fetchObject(origin, row, signal);
      const conditional = await fixtureHttp(origin, row.route, signal, {
        headers: { "If-None-Match": '"' + row.hash + '"' },
      });
      assert.equal(conditional.status, 304, row.route);
      assert.equal((await conditional.arrayBuffer()).byteLength, 0, row.route);
      assert.equal(conditional.headers.get("etag"), '"' + row.hash + '"', row.route);
    }
    const missing = await fixtureHttp(origin, missingRoute, signal);
    assert.equal(missing.status, 404);
    await missing.arrayBuffer();
  }
  return { postgis: spatial.postgis, spatialUrl, workbenchUrl, representativeObjects: representatives,
    intersectingChunks: directChunks.chunks.length };
}

export async function verifyStoredObjects(garage, snapshot, signal) {
  const client = new S3Client({
    endpoint: garage.env.ONEEARTH_OBJECT_ENDPOINT,
    region: garage.env.AWS_REGION,
    forcePathStyle: true,
    credentials: { accessKeyId: garage.env.AWS_ACCESS_KEY_ID, secretAccessKey: garage.env.AWS_SECRET_ACCESS_KEY },
  });
  try {
    const listed = await client.send(new ListObjectsV2Command({ Bucket: garage.bucket, Prefix: garage.prefix }),
      { abortSignal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
    assert.equal(Boolean(listed.IsTruncated), false);
    const expected = new Set(snapshot.objects.map(({ hash }) => garage.prefix + hash.slice(0, 2) + "/" + hash));
    assert.deepEqual((listed.Contents ?? []).map(object => object.Key).sort(), [...expected].sort());
    return expected.size;
  } finally {
    client.destroy();
  }
}
