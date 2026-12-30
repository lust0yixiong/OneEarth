import {adminBoundaryDirectory} from "./admin-boundary-directory";
import {spatialModelProfile} from "./spatial-model";
import { createHash } from "node:crypto";
import express from "express";
import path from "node:path";
import { coverageIndex, coverageScope } from "./coverage-index";
import { coverageRouter } from "./coverage-router";
import { spatialMapPublication, loadSpatialPaperPublication, pollSpatialPaperPublication } from "./coverage-publication";
import { paperCoverageCandidates, spatialPaperStore } from "./spatial-paper-store";
import { emptyFilters } from "../src/domain/spatial";
import { regionRecords } from "../src/domain/product-distribution";
import { accessGuard } from "./access";
import { paperInternalRouter, loopbackGuard } from "./paper-internal";
import { spatialAccessMappabilityRouter } from "./spatial-access-mappability";
import { observationMatchesRouter } from "./spatial-observation-matches";
import { spatialResearchRouter } from "./spatial-research-router";
import { administrativeOrientation } from "./admin-orientation";
import { simulationGrid } from "./simulation-grid";
import { layerObjects, spatialStore, type Bounds } from "./spatial-store";
import { imergDisplayRouter } from "./imerg-display-router";
import { hainaPublicLayerRoute, hainaViirsRoute, hainaXuannvCoverageRoute } from "./haina-public-layer-routes";

import { hainaViirs } from "./haina-viirs";

const imergPins={inventory:process.env.ONEEARTH_IMERG_DISPLAY_SHA256,seal:process.env.ONEEARTH_IMERG_SEAL_SHA256};
const objects = layerObjects();
const index = await spatialStore(undefined, Object.values(imergPins).some(v=>v!==undefined) || objects.prefix.startsWith("v21-159/"));
const postgis = await index.version();
const app = express();
app.disable("x-powered-by");
const state = process.env.ONEEARTH_STATE_DIR || path.resolve(".local/state");
const papers = await spatialPaperStore();
const publication = spatialMapPublication();
await loadSpatialPaperPublication(papers, publication);
pollSpatialPaperPublication(papers, publication);
app.use(accessGuard());
app.use((_req,res,next)=>{res.set("X-OneEarth-Service","spatial");next();});
app.use(paperInternalRouter(publication));
app.use("/internal/spatial",loopbackGuard);
app.use(spatialAccessMappabilityRouter(publication, process.env.ONEEARTH_SPATIAL_MAP_TOKEN));
app.use(observationMatchesRouter());
const adminBoundaryDir = adminBoundaryDirectory(state);
app.use(spatialResearchRouter(adminBoundaryDir));
app.use("/api/orientation", administrativeOrientation(
  adminBoundaryDir,
  {baseUrl: process.env.ONEEARTH_ADMIN_BOUNDARIES_URL},
));
app.use("/api/simulation-grid", simulationGrid(path.join(
  process.env.ONEEARTH_DATA_DIR || path.resolve(".local/globe-data"), "grid-data",
)));
const coverage = coverageIndex(process.env.ONEEARTH_COVERAGE_DB || path.join(state,"spatial-coverage.sqlite"));
void coverage.warm(coverageScope(regionRecords(emptyFilters())).geometries).catch(()=>{
  console.error("OneEarth spatial coverage warm failed");
});
app.use("/api/coverage", express.json({ limit: "2mb" }), coverageRouter(coverage, {
  ...publication,
  paperCandidates: paperCoverageCandidates(papers),
}, process.env.ONEEARTH_SPATIAL_MAP_TOKEN));
app.get("/api/health", (_req,res) => res.json({
  status:"ok",service:"spatial",semanticModel:spatialModelProfile(),engine:index.engine,postgis,objects:objects.backend,
  paperProjection: publication.head(),
  watermark: publication.watermark(),
}));
app.use(imergDisplayRouter(index,objects,imergPins));
app.get("/api/spatial/layers", async (_req,res) => res.json(await index.layers()));
function date(value:unknown):value is string {
  return typeof value==="string" && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
app.get("/api/spatial/layers/:layer/chunks", async (req,res) => {
  const parts = typeof req.query.bbox === "string" ? req.query.bbox.split(",") : [];
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const [w,s,e,n] = parts.map(part => decimal.test(part.trim()) ? Number(part) : NaN);
  const {start,end} = req.query;
  const level = typeof req.query.level === "string" && /^[012]$/.test(req.query.level) ? Number(req.query.level) : NaN;
  if (!date(start) || !date(end) || start>end || !Number.isFinite(level) ||
    parts.length !== 4 ||
    ![w,s,e,n].every(Number.isFinite) || w===e || Math.abs(w)>180 || Math.abs(e)>180 || s< -90 || n>90 || s>=n) {
    res.status(400).json({error:"图层查询需要有效的 bbox、时段与尺度。"}); return;
  }
  const bounds:Bounds=[w,s,e,n];
  res.json({chunks:await index.chunks(req.params.layer,start,end,level,bounds)});
});
app.get(hainaViirsRoute, hainaViirs());
app.get([/^\/precip-data\//,/^\/visualizations\/haina\/(?:1846764|1846639)\//,hainaPublicLayerRoute,hainaXuannvCoverageRoute], async (req,res) => {
  const row = await index.object(req.path);
  if (!row) {res.status(404).json({error:"图层对象不存在。"});return;}
  const etag='"'+row.hash+'"';
  const cached=!req.path.endsWith(".json");
  const headers = {ETag:etag,"Cache-Control":cached?"public, max-age=86400":"no-cache"};
  if (req.headers["if-none-match"]===etag) {res.set(headers).status(304).end();return;}
  const bytes=await objects.read(row.hash);
  if (bytes.length!==row.size || createHash("sha256").update(bytes).digest("hex")!==row.hash) {res.status(502).json({error:"图层对象校验失败。"});return;}
  res.set(headers).type(row.media).set("Content-Length",String(bytes.length)).end(bytes);
});
app.use((_error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  res.status(503).json({error:"图层索引或对象存储暂不可用。"});
});
const port=Number(process.env.ONEEARTH_SPATIAL_PORT || 5276);
app.listen(port,"127.0.0.1",()=>console.log("OneEarth spatial listening on "+port));
