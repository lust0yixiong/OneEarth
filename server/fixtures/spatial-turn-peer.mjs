import assert from "node:assert/strict";
import express from "express";
import {loopbackGuard} from "../paper-internal.ts";
import {spatialResearchRouter} from "../spatial-research-router.ts";

// No remote geocoding, boundary download or unregistered fallback.
const transport=globalThis.fetch;
globalThis.fetch=(url,init)=>{
  const target=new URL(String(url));
  assert.ok(process.env.ONEEARTH_GEOCODER_URL);
  assert.equal(target.origin+target.pathname,process.env.ONEEARTH_GEOCODER_URL);
  assert.equal(target.searchParams.get("q"),"New York City");
  assert.equal(init?.redirect,"error");
  return transport(url,init);
};
const app=express();
app.use("/internal/spatial",loopbackGuard,(_req,res,next)=>{
  res.set("X-OneEarth-Service","spatial");
  next();
});
app.use(spatialResearchRouter(process.env.HOME));
const server=app.listen(0,"127.0.0.1",()=>process.send({port:server.address().port}));
process.on("disconnect",()=>{server.closeAllConnections();server.close();});
