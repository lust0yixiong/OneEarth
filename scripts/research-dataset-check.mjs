import assert from "node:assert/strict";
import { isNativeChatSubmission, nativeChatSubmission } from "./read-native-chat.mjs";
import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";

const url = new URL(process.env.ONEEARTH_URL || "http://127.0.0.1:5894/");
assert.equal(url.hostname, "127.0.0.1");
assert.ok(url.port && url.port!=="5174");
const out=".local/shell-check";
await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
try {
  for(const width of [1440,390,320,768,1024]){
    const p=await browser.newPage({viewport:{width,height:width===320?690:width===390?844:width===768?1024:900}});
    p.setDefaultTimeout(12000);
    const errors=[],sent=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{if(r.method()==="POST" && new URL(r.url()).pathname==="/api/ag-ui")sent.push(true)});
    const btn=(label,root=p)=>root.getByRole("button",{name:label,exact:true});
    const shot=async name=>{
      await p.evaluate(()=>document.fonts.ready);
      await p.screenshot({path:out+"/"+name+"-"+width+".png"});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    };
    try {
      await p.goto(new URL("/?task=wind",url).href);
      await btn("查看研究所需资料").click();
      const card=p.locator(".overview-inspector");
      await card.locator(".batch-list button").first().click();
      await card.getByRole("heading",{name:/GFS/}).waitFor();
      const draft=p.locator("#chat-question-input");
      await draft.fill("把这个时次和上一时次对比");
      const download=p.waitForEvent("download");
      await btn("下载元数据 JSON",card).click();
      const meta=JSON.parse(await readFile(await (await download).path(),"utf8"));
      assert.equal(meta.datasetId,"gfs-wind");
      assert.ok(meta.source && !meta.tabs && !meta.materials.some(m=>m.body || m.rows));
      await btn("数据结构",card).click();
      const body=card.locator(".overview-body");
      await p.waitForFunction(()=>document.querySelector(".overview-body").scrollTop>0);
      await btn("数据概览",card).click();
      await shot("dataset");
      await btn("数据上球",card).click();
      await p.waitForFunction(()=>document.querySelector(".oe-shell").dataset.paired==="true" &&
        Number(document.querySelector(".wind-particles-canvas")?.dataset.particles)>0);
      await p.waitForTimeout(900);
      const a=await card.boundingBox(),b=await p.locator(".main-workspace").boundingBox();
      assert.ok(width>900 ? a.x+a.width<=b.x+1 : a.y>=b.y+b.height-1,JSON.stringify({a,b}));
      assert.equal(await draft.inputValue(),"把这个时次和上一时次对比");
      assert.ok(await card.locator(".data-inspector-heading").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await shot("paired-wind");
      await btn("切换底图").click();
      const layers=p.locator(".globe-layer-menu");
      await layers.waitFor();
      const box=await layers.boundingBox();
      assert.ok(box.x>=b.x-1 && box.x+box.width<=b.x+b.width+1,JSON.stringify({box,b}));
      await btn("关闭底图菜单",layers).click();
      await btn("数据预览",card).click();
      await btn("预览原始网格",card).click();
      const reader=p.locator(".evidence-reader:visible");
      await reader.locator("table tbody tr").first().waitFor();
      await shot("wind-data");
      await btn("返回数据速览",reader).click();
      await btn("恢复对话",card).waitFor();
      assert.ok(await body.evaluate(el=>el.scrollTop>0));
      await btn("恢复对话",card).click();
      await p.locator('.oe-shell[data-paired=false] .chat-panel:visible').waitFor();
      assert.equal(await draft.inputValue(),"把这个时次和上一时次对比");
      await btn("关闭数据速览",card).click();
      await p.locator(".wind-particles-canvas").waitFor();
      assert.deepEqual(errors,[]);
      assert.deepEqual(sent,[]);
      // Only the serialization step uses a local stub. No model or external request.
      await p.locator(".need-section").getByRole("button",{name:/数据速览：NCEP GFS/}).click();
      await btn("数据上球",card).click();
      await p.locator(".oe-shell[data-paired=true]").waitFor();
      await p.route("**/api/ag-ui",r=>r.fulfill({status:503,json:{error:"local transport check"}}));
      const intercepted=p.waitForRequest(isNativeChatSubmission);
      await draft.press("Enter");
      const input=nativeChatSubmission(await intercepted).forwardedProps.oneearth.submission.context.browserTurnFrame;
      assert.equal(input.presentation.layout,"dataset-map");
      assert.deepEqual(input.presentation.views.filter(v=>v.placement==="canvas").map(v=>v.kind),
        width>900?["DatasetView","GeoView"]:["GeoView","DatasetView"]);
      console.log(width,"metadata, tabs, wind, preview, return, draft, no chat passed");
    }catch(e){
      await p.screenshot({path:".local/dataset-failure.png"});
      console.log("page errors",errors);
      throw e;
    }finally{await p.close()}
  }
}finally{await browser.close()}
