import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { geoOrthographic } from "d3-geo";
import { globeRadius } from "../geo-surface";
import { inViewport, unitVector } from "../../globe/viewport-pool";
import { cellShape, cellAt, gridSpec } from "../../data/evidence/research-grid.mjs";

test("map actions use a single five-button rail with a secondary layers disclosure", async () => {
  const hooks = registerHooks({ load(url, context, next) {
    if (url.startsWith("file:") && url.endsWith("/geo-overlay.css")) return { format:"module", source:"", shortCircuit:true };
    return next(url, context);
  } });
  try {
    const { GeoMapTools } = await import("./GeoMapTools");
    const noop = () => {};
    const html = renderToStaticMarkup(createElement(GeoMapTools, {
      maximized: false, gridVisible:true, onOperation:noop, onPickCenter:noop, onShowLayers:noop,
    }));
    const [primary, options] = html.split("</div>");
    assert.equal(primary.match(/<button /g)?.length,5);
    assert.match(primary,/aria-label="图层与取格" aria-expanded="false"/);
    assert.match(options,/hidden=""/);
    assert.equal(options.match(/<button /g)?.length,3);
    for (const name of ["隐藏网格分布","图层","查看中心网格"]) assert.ok(options.includes(name));
  } finally { hooks.deregister(); }
});

test("only the desktop search projection extends past the pane and clipped cells are excluded", () => {
  const w = 850, h = 900;
  const radius = globeRadius(w,h,true);
  assert.ok(radius > w / 2 && radius > h / 2);
  assert.ok(globeRadius(w,h) < w / 2);
  const projection=geoOrthographic().translate([w/2,h/2]).scale(radius);
  const center=unitVector([0,0]),grid=gridSpec("h3",2);
  const visible=(lon:number)=>inViewport(cellShape(cellAt([lon,0],grid),grid),projection,center,w,h);
  assert.equal(visible(0),true);
  assert.equal(visible(74),false);
});
