import test from "node:test";
import assert from "node:assert/strict";
import {geoOrthographic} from "d3-geo";
import {embeddingBounds, embeddingFacesCamera} from "./embedding-painter";

test("forest 0.03° raster addresses cell centres from north to south", () => {
  const bounds=embeddingBounds({kind:"forest",width:370,height:303,bounds:[117.95,44.96,129.05,54.05]});
  for(const [i,v] of [117.965,44.975,129.035,54.035].entries())assert.ok(Math.abs(bounds[i]-v)<1e-10);
  assert.ok(Math.abs((bounds[2]-bounds[0])/369-0.03)<1e-10);
  assert.ok(Math.abs((bounds[3]-bounds[1])/302-0.03)<1e-10);
});

test("C40 retains already-reprojected lon/lat edges and rejects the far hemisphere", () => {
  const b:[number,number,number,number]=[121.03420448142965,30.89124323057981,121.82036240493447,31.50062823045384];
  const bounds=embeddingBounds({kind:"city",width:1600,height:1240,bounds:b});
  assert.deepEqual(bounds,b);
  const center:[number,number]=[(b[0]+b[2])/2,(b[1]+b[3])/2];
  const projection=geoOrthographic().translate([360,420]).scale(350*110).rotate([-center[0],-center[1],0]);
  assert.ok(embeddingFacesCamera(projection,bounds));
  const north=projection([center[0],b[3]])!,south=projection([center[0],b[1]])!;
  assert.ok(north[1]<420 && south[1]>420);
  projection.rotate([180-center[0],center[1],0]);
  assert.equal(embeddingFacesCamera(projection,bounds),false);
  projection.rotate([90-center[0],0,0]);
  assert.equal(embeddingFacesCamera(projection,bounds),true);
});
