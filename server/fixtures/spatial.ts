import assert from "node:assert/strict";
import {once} from "node:events";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {TestContext} from "node:test";
import express from "express";
import {loopbackGuard, paperInternalRouter} from "../paper-internal";
import {spatialResearchRouter} from "../spatial-research-router";

// Use the real internal routes, on the test's own origin. No proxy or upstream URL.
export function mountSpatialResearch(app: express.Express, t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "oe-spatial-research-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  app.use("/internal/spatial", loopbackGuard);
  app.use(["/internal/spatial", "/internal/paper"], (_req, res, next) => {
    res.set("X-OneEarth-Service", "spatial");
    next();
  });
  app.use(spatialResearchRouter(dir));
}

export async function startSpatialFixture(t: TestContext) {
  const app = express();
  mountSpatialResearch(app, t);
  app.use(paperInternalRouter({anchorPublication: () => ({state:"unavailable"})}));
  const server = app.listen(0, "127.0.0.1");
  const saved = new Map(["ONEEARTH_SPATIAL_URL", "ONEEARTH_GEOCODER", "ONEEARTH_CHINA_BOUNDARY"]
    .map(key => [key, process.env[key]] as const));
  t.after(async () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  process.env.ONEEARTH_SPATIAL_URL = "http://127.0.0.1:" + address.port;
  process.env.ONEEARTH_GEOCODER = "off";
  process.env.ONEEARTH_CHINA_BOUNDARY = "off";
}
