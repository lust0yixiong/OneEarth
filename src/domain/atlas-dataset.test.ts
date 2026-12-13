import assert from "node:assert/strict";
import { test } from "node:test";
import { publishedAtlasDataset } from "./atlas-dataset";
import { atlasBand, atlasPalette, observeAtlasCoverage } from "../shell/atlas-coverage";
import { countBand } from "./distribution-heat";

const recordId = "earthnano:" + "1".repeat(64);
const doi = "10.1234/example123";
const key = "doi:" + doi;
const signal = new AbortController().signal;
test("atlas detail is resolved by exact current publication key, never by similar title or old version", async () => {
  const requests: string[] = [];
  const read: typeof fetch = async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    assert.equal(url.pathname, "/api/paper-records");
    assert.equal(init?.method ?? "GET", "GET");
    requests.push(url.searchParams.get("cursor")!);
    return Response.json(
      requests.length === 1
        ? { records: [{ dsKey: key + "-other", id: recordId }], nextCursor: key.slice(0, -1) + "2" }
        : { records: [{ dsKey: key, id: recordId }], nextCursor: null },
    );
  };
  assert.equal(await publishedAtlasDataset("https://doi.org/" + doi.toUpperCase(), signal, read), recordId);
  assert.deepEqual(requests, [key.slice(0, -1), key.slice(0, -1) + "2"]);
  assert.equal(await publishedAtlasDataset("not a DOI", signal, read), undefined);
  assert.equal(requests.length, 2);
  assert.equal(
    await publishedAtlasDataset(doi, signal, async () =>
      Response.json({ records: [{ dsKey: key + "z", id: recordId }], nextCursor: null }),
    ),
    undefined,
  );
  await assert.rejects(
    publishedAtlasDataset(doi, signal, async () => Response.json({ records: [{ dsKey: key, id: "row1" }] })),
    /身份/,
  );
});
test("atlas refuses a nonadvancing publication cursor", async () => {
  await assert.rejects(
    publishedAtlasDataset(doi, signal, async () =>
      Response.json({ records: [], nextCursor: key.slice(0, -1) }),
    ),
    /目录/,
  );
});
test("atlas and GeoView use identical count bands, including both sides of every breakpoint", () => {
  for (const n of [0, 1, 2, 4, 5, 9, 10, 19, 20, 49, 50, 133])
    assert.equal(atlasPalette[atlasBand(n)], countBand(n)?.color);
  for (const n of [undefined, -2, NaN, Infinity]) assert.equal(atlasBand(n), -1);
});
async function until(check: () => boolean) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("missing coverage update");
}
test("atlas distinguishes an unknown cell from zero, pauses when hidden and discards previous-revision counts", async () => {
  const frames: Map<string, number>[] = [];
  let version = 1;
  let reads = 0;
  const rev = () => String(version).repeat(64);
  const read: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/revision")) return Response.json({ revision: rev() });
    const body = JSON.parse(String(init?.body));
    if (String(url).endsWith("/scopes")) {
      assert.equal(body.batch, null);
      assert.equal(body.filters.source, "");
      return Response.json({ id: "scope" + version, revision: rev() });
    }
    assert.equal(body.grid.key, "h2");
    assert.equal(body.revision, rev());
    reads++;
    return Response.json({
      revision: rev(),
      ready: body.cells,
      cells: [["a", version === 1 ? 4 : 11]],
      pending: 0,
    });
  };
  const client = observeAtlasCoverage(["a", "b"], (f) => frames.push(new Map(f.values)), read);
  try {
    client.setVisible(true);
    assert.equal(frames[0].has("b"), false);
    await until(() => frames.at(-1)?.get("a") === 4);
    assert.equal(frames.at(-1)?.get("b"), 0);
    client.setVisible(false);
    version = 2;
    client.verify();
    assert.equal(reads, 1);
    client.setVisible(true);
    await until(() => frames.at(-1)?.get("a") === 11);
    assert.ok(frames.slice(2, -1).some((f) => !f.has("a")));
    assert.equal(reads, 2);
  } finally {
    client.dispose();
  }
});
