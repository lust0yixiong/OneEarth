import { releaseVersion } from "./version";
import {earthquakeDay,seismicStations} from "./earthquakes";
import {weatherStations} from "./weather-stations";
import {worldLightning} from "./world-lightning";
import {lightning} from "./lightning";

import {administrativeOrientation} from "./admin-orientation";
import { deepSeekKey } from "./model-service";
import { mkdirSync } from "node:fs";
import { accessGuard, ipv4LoopbackOnly, workbenchLan } from "./access";
import { workbenchStatic } from "./static-assets";
import { workspaceFiles } from "./workspace-files";
import { createPublicQuestions } from "./chat-home-rq1-public";
import { publicQuestionIndex } from "./public-question-index";
import { simulationGrid } from "./simulation-grid";
import { parseSources } from "./constellations";
import { spatialProxy } from "./spatial-proxy";
import { hainaPublicLayerRoute, hainaViirsRoute, hainaXuannvCoverageRoute } from "./haina-public-layer-routes";
import { createRuntimeApi } from "./runtime-api-service";
import { serveHttp } from "./http-lifecycle";
import { webToolPath } from "./web-tool-contract";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { decodeWind, installWindData } from "../src/domain/wind";
import { cases } from "../src/domain/catalog";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.ONEEARTH_ROLE && existsSync(path.join(root, ".env")))
  process.loadEnvFile(path.join(root, ".env"));
const distDir=process.env.ONEEARTH_DIST_DIR || path.join(root,"dist");
const stateDir=process.env.ONEEARTH_STATE_DIR||path.join(root,".local");
const dataDir =
  process.env.ONEEARTH_DATA_DIR ||
  path.join(root, ".local", "globe-data");
const windFile = path.join(root, "public/visualizations/gfs/wind.bin");
if (existsSync(windFile)) {
  const bytes = readFileSync(windFile);
  installWindData(
    decodeWind(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ),
  );
}
const app = express();
const host = process.env.ONEEARTH_HOST || "127.0.0.1";
const lanInterface=process.env.ONEEARTH_LAN_INTERFACE;
if(lanInterface&&host!=="127.0.0.1")throw Error("局域网入口要求 ONEEARTH_HOST=127.0.0.1。");
const lan=workbenchLan(lanInterface);
const port = Number(process.env.PORT || 5274);
const vite = process.env.NODE_ENV === "production" ? undefined : await import("vite").then(({createServer}) =>
  createServer({root,server:{middlewareMode:true},appType:"spa"}));
const runtime = await createRuntimeApi(stateDir).catch(async error => {
  await vite?.close();
  throw error;
});
app.disable("x-powered-by");
app.use((_req,res,next)=>{
  res.set({"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "X-Frame-Options":"DENY","Content-Security-Policy":"frame-ancestors 'none'"});
  next();
});
app.all(webToolPath, ipv4LoopbackOnly, accessGuard(), runtime.internal);
app.use("/internal", (_req,res)=>res.status(404).json({error:"未找到对应接口。"}));
app.use(accessGuard(process.env.ONEEARTH_ALLOWED_HOSTS,lan));
app.use(runtime.business);
app.use("/api/simulation-grid", simulationGrid(path.join(dataDir,"grid-data")));
app.use("/api/orientation",administrativeOrientation(process.env.ONEEARTH_ADMIN_BOUNDARY_DIR || path.join(root,".local","admin-boundaries"),
  {baseUrl:process.env.ONEEARTH_ADMIN_BOUNDARIES_URL}));
const configuredPushSources = Object.keys(parseSources(process.env.ONEEARTH_PUSH_SOURCES)).length;
const geo = spatialProxy(process.env.ONEEARTH_SPATIAL_URL || "http://127.0.0.1:5276");
app.use(["/precip-data","/visualizations/haina/1846764","/visualizations/haina/1846639"],geo);
app.get([hainaPublicLayerRoute,hainaViirsRoute,hainaXuannvCoverageRoute], geo);
app.get("/api/lightning/world",worldLightning(path.join(root,".local","lightning")));
app.get("/api/lightning", lightning);
app.get("/api/earthquakes/day",earthquakeDay);
app.get("/api/earthquakes/stations",seismicStations);
app.get("/api/weather/stations",weatherStations);

app.use(express.json({ limit: "192kb" }));
mkdirSync(stateDir, {recursive:true});
const publicQuestions = createPublicQuestions(publicQuestionIndex());
if (publicQuestions.enabled) {
  app.all(publicQuestions.rotationRoute, publicQuestions.getRotation);
  app.all(publicQuestions.route, publicQuestions.getMaterials);
}
app.use(workspaceFiles(stateDir, process.env.ONEEARTH_ACCOUNTS_ENABLED === "1", undefined, {
  ...runtime.chatHomeProviders,
  publicQuestionReferences: publicQuestions.questionReferences,
}));
app.get("/api/health", (_req, res) =>
  res.json({
    status: "ok",
    mode: "oneearth-next",
    version: releaseVersion,
    sources: { constellationPush: configuredPushSources, earthSearch: "collection-snapshot-and-live-item-search" },
    cases: cases.length,
    verifiedCases: cases.filter((c) => c.verified).length,
    spatialDataReady: existsSync(path.join(dataDir, "s2-data/manifest.json")),
  }),
);
app.use("/api/models",(req,res,next)=>{
  if (req.method==="POST" && !req.is("application/json")) {
    res.status(403).json({error:"请通过 OneEarth 页面提交模型请求。"}); return;
  }
  next();
});
app.get("/api/models/deepseek/tools", (_req,res) => res.set("Cache-Control","no-store").json({
  configured:!!deepSeekKey()?.trim(),
  defaults:{search:process.env.ONEEARTH_DEEPSEEK_SEARCH==="true",fetch:process.env.ONEEARTH_DEEPSEEK_FETCH==="true"},
}));
app.use("/grid-data", express.static(path.join(dataDir, "grid-data")));
app.use("/s2-data", express.static(path.join(dataDir, "s2-data")));
app.use(["/grid-data", "/s2-data"], (_req, res) =>
  res.status(404).json({ error: "网格数据文件未找到，请检查数据目录。" }),
);
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "未找到对应接口。" }),
);
if (!vite) {
  app.use(workbenchStatic(distDir));
} else {
  app.use(vite.middlewares);
}
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const large = (error as {type?:string})?.type === "entity.too.large";
  res.status(large ? 413 : error instanceof SyntaxError ? 400 : 500).json({
      error:
        large ? "推送内容超过大小限制。" : error instanceof SyntaxError
          ? "请求内容无效，请重新提交。"
          : "服务暂时无法完成请求。",
    });
  },
);
if(lanInterface&&!lan)console.warn("OneEarth LAN: 指定网络接口当前没有唯一可用的私有 IPv4 地址。");
await serveHttp([
  {app,host,port,label:"OneEarth workbench"},
  ...(lan?[{app,host:lan.address,port,label:"OneEarth LAN",optional:true}]:[]),
], {
  async stopAccepting() { await Promise.all([runtime.stopAccepting(),vite?.close()]); },
  close: runtime.close,
});
