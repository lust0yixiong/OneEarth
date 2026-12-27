import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "fflate";
import { cellAt } from "../data/evidence/research-grid.mjs";
import { gridSpec } from "../domain/grid-input";
import { sha256Bytes } from "../domain/sha256-bytes";
import { rainTileCell, rainTileSize } from "../domain/rainfall";
import { previewLayer, readRainFrame } from "./layers";
import { activeRainScope, currentRainFrame, rainPlan, rainQueryBoxes, rainScope, rainValue, readRainTile, registeredRainTiles, sameRainScope } from "./rain-preview";

const rawScope = {
  revision: "a".repeat(64), months: ["2098-01", "2098-03"], bounds: [-180, -90, 180, 90], levels: [0, 1, 2],
  expiresAt: "2099-12-01T00:00:00.000Z", unit: "mm/day", attribution: "NASA GPM IMERG Final V07B",
  doi: "10.5067/GPM/IMERG/3B-MONTH/07",
};
const publication = rainScope(rawScope);
if (!publication) throw Error("test publication missing");
const scope = publication;

test("preview scope controls months and projected LOD without old-year fallback", () => {
  assert.equal(activeRainScope(scope, "2098-01"), true);
  assert.equal(activeRainScope(scope, "2098-02"), false);
  assert.equal(sameRainScope(scope, rainScope({ ...rawScope, revision: "b".repeat(64) })), false);
  assert.equal(rainScope(rawScope, Date.parse(rawScope.expiresAt)), undefined);
  const base = { width: 400, height: 250, center: [178, 0] as [number, number] };
  const levels = [125, 210, 700].map(radius => rainPlan(scope, { ...base, radius })?.level);
  assert.deepEqual(levels, [1, 1, 2]);
  assert.equal(rainPlan(scope, { ...base, radius: 80 })?.level, 0);
});

test("required tiles are distinct from boundary neighbors and responses cannot change the set", () => {
  const plan = { level: 0, ids: [0], boxes: rainQueryBoxes(0, [0]) };
  const make = (x: number) => ({ route: `/precip-data/2098/01-final-000000000000/0/${x}-0.bin.gz`, hash: "b".repeat(64), size: 100 });
  const chunk = make(0);
  assert.equal(registeredRainTiles([[chunk, make(1)]], "2098-01", plan).size, 1);
  assert.throws(() => registeredRainTiles([[make(1)]], "2098-01", plan));
  assert.throws(() => registeredRainTiles([[]], "2098-01", plan));
  assert.throws(() => registeredRainTiles([[chunk, chunk]], "2098-01", plan));
  for (const other of [chunk.route.replace("-final-", "-late-"), chunk.route.replace("/01", "/03"),
    chunk.route.replace("/0/", "/2/"), "https://example.invalid" + chunk.route])
    assert.throws(() => registeredRainTiles([[{ ...chunk, route: other }]], "2098-01", plan));
});

test("antimeridian queries split required columns and deduplicate only identical cross-segment declarations", () => {
  const plan = { level: 2, ids: [0, 19], boxes: rainQueryBoxes(2, [0, 19]) };
  assert.deepEqual(plan.boxes, [[-180, 72, -162, 90], [162, 72, 180, 90]]);
  const make = (x: number) => ({ route: `/precip-data/2098/01-final-000000000000/2/${x}-0.bin.gz`, hash: "a".repeat(64), size: 123 });
  const [west, east] = [make(0), make(19)];
  assert.deepEqual([...registeredRainTiles([[west, east], [east, west]], "2098-01", plan).keys()], [0, 19]);
  assert.throws(() => registeredRainTiles([[west, east], [east, { ...west, hash: "b".repeat(64) }]], "2098-01", plan));
  assert.throws(() => registeredRainTiles([[west], [make(7)]], "2098-01", plan));
});

function gzipFixture() {
  const bytes = new Uint8Array(rainTileSize * rainTileSize * 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 65535, true);
  view.setUint16(2, 275, true);
  const gzip = gzipSync(bytes);
  const hash = createHash("sha256").update(gzip).digest("hex");
  const chunk = { route: "/precip-data/2098/01-final-000000000000/0/0-0.bin.gz", size: gzip.length, hash };
  const display = { "X-OneEarth-Display-Revision": scope.revision, "X-OneEarth-Display-Expires-At": scope.expiresAt };
  const headers = { ...display, "Content-Type": "application/octet-stream", etag: '"' + hash + '"' };
  return { bytes, gzip, hash, chunk, display, headers };
}

async function withCrypto(value: unknown, run: () => Promise<void>) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value });
    await run();
  } finally {
    if (desc) Object.defineProperty(globalThis, "crypto", desc);
    else Reflect.deleteProperty(globalThis, "crypto");
  }
}

test("native and missing-API paths verify original gzip and only the supplied byte view", async () => {
  const { gzip, hash, chunk, headers } = gzipFixture();
  const backing = new Uint8Array(gzip.length + 5).fill(255);
  backing.set(gzip, 2);
  const exact = backing.subarray(2, 2 + gzip.length);
  assert.ok(globalThis.crypto?.subtle);
  assert.notEqual(createHash("sha256").update(backing).digest("hex"), hash);
  for (const environment of [globalThis.crypto, {}]) {
    await withCrypto(environment, async () => {
      assert.equal(await sha256Bytes(exact), hash);
      const output = await readRainTile(chunk, scope, AbortSignal.timeout(1000), async (_path, init) => {
        assert.equal(init?.cache, "no-store");
        assert.equal(init?.redirect, "error");
        return new Response(gzip, { headers });
      });
      assert.deepEqual([rainValue(output[0]), rainValue(output[1]), rainValue(output[2])], [null, 2.75, 0]);
    });
  }
});

test("both byte-verification paths reject modified, short, unbound or decoded responses", async () => {
  const { bytes, gzip, chunk, headers } = gzipFixture();
  const changed = gzip.map((value, index) => index === 10 ? value ^ 1 : value);
  for (const environment of [globalThis.crypto, {}]) {
    await withCrypto(environment, async () => {
      for (const response of [
        new Response(bytes, { headers }),
        new Response(gzip.subarray(0, -1), { headers }),
        new Response(gzip, { headers: { ...headers, "Content-Encoding": "gzip" } }),
        new Response(gzip, { headers: { ...headers, "X-OneEarth-Display-Revision": "bad" } }),
        new Response(gzip, { headers: { ...headers, etag: "W/" + headers.etag } }),
        new Response(changed, { headers }),
        new Response(null, { status: 403, headers }),
      ]) await assert.rejects(readRainTile(chunk, scope, AbortSignal.timeout(1000), async () => response));
    });
  }
});

test("native digest failure or an invalid digest cannot make a matching tile readable", async () => {
  const { gzip, chunk, headers } = gzipFixture();
  for (const behavior of [
    async () => { throw Error("synthetic native digest rejection"); },
    async () => new Uint8Array(31).buffer,
  ]) {
    let calls = 0;
    await withCrypto({ subtle: { digest: async () => { calls++; return behavior(); } } }, async () => {
      await assert.rejects(readRainTile(chunk, scope, AbortSignal.timeout(1000), async () => new Response(gzip, { headers })));
    });
    assert.equal(calls, 1);
  }
});

test("a verified hash finishing after cancellation does not make the tile readable", async () => {
  const { gzip, chunk, headers } = gzipFixture();
  const controller = new AbortController();
  let calls = 0;
  await withCrypto({ subtle: { digest: async () => {
    calls++;
    const actual = createHash("sha256").update(gzip).digest();
    controller.abort();
    return Uint8Array.from(actual).buffer;
  } } }, async () => {
    await assert.rejects(readRainTile(chunk, scope, controller.signal, async () => new Response(gzip, { headers })), { name: "AbortError" });
  });
  assert.equal(calls, 1);
});

test("offline layer endpoints only publish complete frames and the selected point in either crypto environment", async t => {
  const { gzip, chunk, display, headers } = gzipFixture();
  const layer = { id: "imerg", entity_id: "nasa:imerg-monthly", version: "fixture", title: "fixture", source: "fixture", displayScope: scope };
  const point: [number, number] = [0, 0];
  const grid = gridSpec("h3", 2);
  const selection = { grid, point, id: cellAt(point, grid) };
  const { x, y, offset } = rainTileCell(point, 2);
  const plan = { level: 0, ids: [0, 1], boxes: rainQueryBoxes(0, [0, 1]) };
  const east = { ...chunk, route: chunk.route.replace("0-0.bin", "1-0.bin") };
  const exact = { ...chunk, route: chunk.route.replace("0/0-0.bin", `2/${x}-${y}.bin`) };
  const tileRoutes: string[] = [];
  let fault: "none" | "missing" | "wrong-bytes" | "revoked" = "none";
  let binarySent = false;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/spatial/layers") {
      if (fault === "revoked" && binarySent) return new Response(null, { status: 403 });
      return Response.json([layer], { headers: display });
    }
    if (path.startsWith("/api/spatial/layers/imerg/chunks?")) {
      const level = new URLSearchParams(path.split("?")[1]).get("level");
      const chunks = level === "2" ? fault === "missing" ? [] : [exact] : fault === "missing" ? [chunk] : [chunk, east];
      return Response.json({ chunks, displayScope: scope }, { headers: display });
    }
    assert.ok([chunk.route, east.route, exact.route].includes(path));
    tileRoutes.push(path);
    binarySent = true;
    const body = fault === "wrong-bytes" ? gzip.map((value, index) => index === 10 ? value ^ 1 : value) : gzip;
    return new Response(body, { headers });
  });
  assert.ok(globalThis.crypto?.subtle);
  for (const environment of [globalThis.crypto, {}]) {
    await withCrypto(environment, async () => {
      fault = "none";
      const sample = await previewLayer(layer, selection, "2098-01-01", AbortSignal.timeout(1000));
      assert.equal(sample.reading?.value, offset === 0 ? null : offset === 1 ? 2.75 : 0);
      assert.deepEqual(tileRoutes.splice(0), [exact.route]);
      const frame = await readRainFrame(layer, "2098-01", plan, AbortSignal.timeout(1000));
      assert.deepEqual([...frame.tiles.keys()], [0, 1]);
      assert.deepEqual(tileRoutes.splice(0), [chunk.route, east.route]);

      for (const scenario of ["missing", "wrong-bytes", "revoked"] as const) {
        fault = scenario;
        binarySent = false;
        await assert.rejects(previewLayer(layer, selection, "2098-01-01", AbortSignal.timeout(1000)));
        if (scenario === "missing") assert.equal(tileRoutes.length, 0);
        tileRoutes.length = 0;
        binarySent = false;
        await assert.rejects(readRainFrame(layer, "2098-01", plan, AbortSignal.timeout(1000)));
        if (scenario === "missing") assert.equal(tileRoutes.length, 0);
        tileRoutes.length = 0;
      }
    });
  }

  fault = "none";
  const native = globalThis.crypto.subtle;
  for (const run of [
    (signal: AbortSignal) => previewLayer(layer, selection, "2098-01-01", signal),
    (signal: AbortSignal) => readRainFrame(layer, "2098-01", plan, signal),
  ]) {
    const canceled = new AbortController();
    let hashes = 0;
    await withCrypto({ subtle: { digest: async (algorithm: string, data: BufferSource) => {
      hashes++;
      const verified = await native.digest(algorithm, data);
      canceled.abort();
      return verified;
    } } }, async () => {
      await assert.rejects(run(canceled.signal), { name: "AbortError" });
    });
    assert.ok(hashes > 0);
    const failure = Error("synthetic native failure");
    await withCrypto({ subtle: { digest: async () => { throw failure; } } }, async () => {
      await assert.rejects(run(AbortSignal.timeout(1000)), result => result === failure);
    });
  }
});

test("complete frame follows the current ticket, month, authority and inventory revision", () => {
  const first = {};
  const frame = { scope, month: "2098-01", level: 0, ids: [0, 1],
    tiles: new Map([[0, new Uint16Array([0])], [1, new Uint16Array([65535])]]) };
  const reading = { frame, ticket: first };
  assert.equal(currentRainFrame(reading, first, scope, "2098-01", true), frame);
  assert.equal(currentRainFrame(reading, {}, scope, "2098-01", true), undefined);
  assert.equal(currentRainFrame(reading, first, scope, "2098-03", true), undefined);
  assert.equal(currentRainFrame(reading, first, scope, "2098-01", false), undefined);
  assert.equal(currentRainFrame(reading, first, { ...scope, revision: "b".repeat(64) }, "2098-01", true), undefined);
  assert.equal(currentRainFrame({ ...reading, frame: { ...frame, tiles: new Map([[0, new Uint16Array([0])]]) } },
    first, scope, "2098-01", true), undefined);
});

test("canceled binary reply is ignored before displaying or hashing", async () => {
  const controller = new AbortController();
  const headers = { "Content-Type": "application/octet-stream", etag: '"' + "b".repeat(64) + '"',
    "X-OneEarth-Display-Revision": scope.revision, "X-OneEarth-Display-Expires-At": scope.expiresAt };
  await assert.rejects(readRainTile({
    route: "/precip-data/2098/01-final-000000000000/0/0-0.bin.gz", size: 100, hash: "b".repeat(64),
  }, scope, controller.signal, async () => {
    controller.abort();
    return new Response(new Uint8Array(100), { headers });
  }), { name: "AbortError" });
});
