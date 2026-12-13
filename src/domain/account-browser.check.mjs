import {nativeChatFixture} from "../../scripts/native-chat-fixture.mjs";
// Run from the workbench root. Only static Vite resources reach the loopback server.
import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {createServer} from "vite";
import {chromium} from "playwright-core";
const cacheDir=await mkdtemp("src/.account-check-");
let server,browser;
try {
  server=await createServer({configFile:false, cacheDir, server:{host:"127.0.0.1",port:0,hmr:false},
    plugins:[{name:"synthetic-pdf-view",
      resolveId(id){if(id==="virtual:account-preview")return id;},
      load(id){if(id==="virtual:account-preview")return `
        import { createElement } from "react";
        import { createRoot } from "react-dom/client";
        import Pdf from "/src/components/SourcePdf.tsx";
        const host=document.createElement("div");
        host.id="test-pdf";
        host.style="width:500px;height:460px;position:fixed;left:0;top:0";
        document.body.append(host);
        const root=createRoot(host);
        export function preview(size) {
          root.render(createElement("div",{key:size||"full",id:size?"range":"whole"},createElement(Pdf,{title:"fixture",publicUrl:location.origin,
            url:"/api/source-preview/files/"+"a".repeat(64)+".pdf",rangeSize:size})));
        }`;}}],
    optimizeDeps:{entries:["index.html"]},logLevel:"error"});
  await server.listen();
  const origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
  const context=await browser.newContext({serviceWorkers:"block"});
  context.setDefaultTimeout(30000);
  let owner=null,enabled=true,unavailable=true,first=true;
  const wrong=[], errors=[], pdfRequests=[];
  let delayed;
  const starts=[], researchReads=[], observations=[];

  const fixture=await context.newPage();
  await fixture.setContent("<h1>OneEarth synthetic document</h1>");
  const pdf=await fixture.pdf();
  await fixture.close();
  const session=()=>({enabled,principal:owner?{accountId:owner,workspaceId:"space-"+owner}:null});
  const handler=async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(!path.startsWith("/api/"))return route.continue();
    const send=(json,status=200)=>route.fulfill({json,status});
    const binding=req.headers()["x-oneearth-workspace"];
    if(path==="/api/auth/session")return unavailable?send({error:"模拟未就绪"},503):send(session());
    if(path==="/api/auth/redeem"){
      assert.equal(req.method(),"POST");
      const {code}=req.postDataJSON();
      if(!["A","B"].includes(code))return send({error:"模拟代码无效"},400);
      owner=code;
      const result=session();
      if(first){result.backupCodes=["demo-1","demo-2"];first=false;}
      return send(result);
    }
    if(enabled && (!owner || binding!=="space-"+owner))wrong.push({path,binding,owner});
    if(path.startsWith("/api/constellations/") || (path==="/api/data-access/search" && req.postDataJSON().section==="timely"))observations.push({path,enabled});
    if(path.endsWith("/research-state")){
      researchReads.push(path.split("/")[3]);
      return send({error:"synthetic unregistered conversation"},404);
    }
    if(path==="/api/ag-ui"){
      const {threadId}=req.postDataJSON();
      starts.push({threadId,read:researchReads.includes(threadId),binding});
      return nativeChatFixture(route,{response:{message:"合成首轮答复完成"}});
    }
    if(path==="/api/tasks/delayed") { delayed=route; return; }
    if(path.startsWith("/api/source-preview/files/")){
      const range=req.headers().range;
      pdfRequests.push({range,binding});
      if(!range)return route.fulfill({body:pdf,contentType:"application/pdf"});
      const [begin,end]=range.slice(6).split("-").map(Number);
      return route.fulfill({status:206,body:pdf.subarray(begin,end+1),contentType:"application/pdf",
        headers:{"Content-Range":"bytes "+begin+"-"+end+"/"+pdf.length}});
    }
    if(path==="/api/auth/logout"){owner=null;return send(session());}
    if(path==="/api/auth/device-code")return send({code:"demo-device",expiresAt:Date.now()+60000});
    return send({error:"fixture unavailable"},503);
  };
  await context.route("**/*",handler);
  context.on("page",page=>page.on("pageerror",error=>errors.push(error.message.slice(0,120))));
  const page=await context.newPage();
  const input=page.getByLabel("输入代码",{exact:true});
  const account=p=>p.locator(".oe-start button[aria-label=账号]");
  async function login(name){
    await input.fill(name);
    await page.getByRole("button",{name:"登录",exact:true}).click();
  }
  async function inspect(p,write){
    return p.evaluate(async name=>{
      const {accountLocal,accountTab}=await import("/src/domain/account-runtime.ts");
      const {writeFavorite,readFavorites}=await import("/src/domain/session-storage.ts");
      if(name){
        accountLocal().setItem("probe",name);
        accountTab().setItem("probe",name);
        await writeFavorite(name,true);
      }
      return [accountLocal().getItem("probe"),accountTab().getItem("probe"),await readFavorites()];
    },write);
  }
  async function logout(){
    await page.getByRole("button",{name:"退出并切换账号"}).click();
    await input.waitFor();
  }
  await page.goto(origin);
  await page.getByText("模拟未就绪").waitFor();
  assert.equal(await page.locator(".oe-start").count(),0);
  await page.evaluate(()=>{localStorage.setItem("probe","legacy"); sessionStorage.setItem("probe","legacy");});
  unavailable=false;
  await page.getByText("重新载入").click();
  await login("bad");
  await page.getByText("模拟代码无效").waitFor();
  await login("A");
  await page.getByText("已保存，进入工作区").waitFor();
  assert.equal(await page.locator(".oe-start").count(),0);
  await page.getByText("已保存，进入工作区").click();
  await account(page).waitFor();
  assert.deepEqual(await inspect(page),[null,null,[]]);
  assert.deepEqual(await inspect(page,"A"),["A","A",["A"]]);
  console.log("PASS preflight, invalid code, backup, anonymous cache isolation, A");
  let peer=await context.newPage();
  await peer.goto(origin);
  await account(peer).waitFor();
  assert.deepEqual(await inspect(peer),["A",null,["A"]]);
  const profile = p => p.evaluate(async () => (await import("/src/domain/user-model-profile-client.ts")).modelProfileOwner(true));
  const ownerA=await profile(page);
  assert.match(ownerA,/^[a-f0-9]{64}$/);
  assert.equal(await profile(peer),ownerA);
  for(const size of [null,pdf.length]){
    await peer.evaluate(async n=>(await import("/@id/virtual:account-preview")).preview(n),size);
    await peer.locator((size?"#range":"#whole")+" canvas[data-page='1']").waitFor({state:"attached"});
  }
  assert.ok(pdfRequests.some(r=>!r.range)&&pdfRequests.some(r=>r.range));
  assert.ok(pdfRequests.every(r=>r.binding==="space-A"));
  console.log("PASS PDF.js whole document and range in synthetic component host");
  await account(page).click();
  await page.getByText("生成换设备码").click();
  await page.getByText("demo-device").waitFor();
  const held=page.waitForRequest("**/api/tasks/delayed");
  await page.evaluate(()=>{
    void fetch("/api/tasks/delayed").then(()=>sessionStorage.setItem("stale-delivery","yes"),
      e=>sessionStorage.setItem("old-request",e.name));
  });
  await held;
  await logout();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("old-request")),"AbortError");
  await peer.getByLabel("输入代码",{exact:true}).waitFor();
  assert.equal(await peer.locator("#test-pdf").count(),0);
  await login("B");
  await account(page).waitFor();
  await account(peer).waitFor();
  assert.deepEqual(await inspect(page),[null,null,[]]);
  await delayed.fulfill({json:{synthetic:"old"}}).catch(()=>{ /* already aborted */ });
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("stale-delivery")),null);
  assert.notEqual(await profile(page),ownerA);
  assert.deepEqual(await inspect(page,"B"),["B","B",["B"]]);
  assert.deepEqual(await inspect(peer),["B",null,["B"]]);
  await account(page).click();
  await logout();
  await peer.getByLabel("输入代码",{exact:true}).waitFor();
  await login("A");
  await account(page).waitFor();
  assert.deepEqual(await inspect(page),["A","A",["A"]]);
  await account(peer).waitFor();
  await page.reload();
  await account(page).waitFor();
  assert.deepEqual(await inspect(page),["A","A",["A"]]);
  assert.equal(await profile(page),ownerA);
  assert.equal(await page.evaluate(()=>/demo-/.test(JSON.stringify([localStorage,sessionStorage,history.state]))),false);
  console.log("PASS device code, delayed request abort, peer logout, A-B-A, favorites and tab storage, cold reload");
  await peer.evaluate(async()=>{
    const {accountLocal}=await import("/src/domain/account-runtime.ts");
    accountLocal().setItem("oneearth.data-access-navigation.v1","true");
  });
  await peer.close();
  peer=await context.newPage();
  researchReads.length=0;
  await peer.goto(origin);
  await account(peer).waitFor();
  await peer.locator("#ask textarea").fill("模拟验证新对话");
  const submitted=peer.waitForResponse("**/api/ag-ui",{timeout:12000});
  await peer.locator("#ask .start-send").click();
  await submitted;
  await peer.getByText("合成首轮答复完成",{exact:true}).first().waitFor({timeout:10000});
  assert.equal(starts.length,1);
  assert.equal(starts[0].read,true);
  assert.equal(await peer.evaluate(()=>history.state.oneearthSession),starts[0].threadId);
  assert.equal(starts[0].binding,"space-A");
  console.log("PASS first conversation POST after research-state 404");
  await peer.locator(".workbench-menu-toggle").click();
  await peer.locator("#workspace-navigation button[aria-label=数据触达]").click();
  await peer.locator("#access-tab-timely").click();
  await peer.getByText("当前账号暂不可查看未归属的观测记录。").waitFor();
  const visible=await peer.evaluate(async()=>{
    const {canShowSource}=await import("/src/domain/account-runtime.ts");
    const {loadRemoteAssetIds}=await import("/src/domain/datasets.ts");
    const id="b".repeat(64);
    await loadRemoteAssetIds(["constellation:"+id]);
    const {visualizationEntities}=await import("/src/domain/entity-visualization.ts");
    const file="/api/constellations/observations/"+id+"/file";
    const links=visualizationEntities({id:"constellation:"+id,tabs:[],dataEntities:[
      {url:file,label:"restricted.tif"},{url:"https://example.invalid/public.tif",label:"public.tif"}]});
    return [canShowSource(file),links.map(row=>row.label)];
  });
  assert.deepEqual(visible,[false,["public.tif"]]);
  assert.equal(await peer.locator('a[href*="/api/constellations/"]').count(),0);
  await peer.close();
  // A second browser context has the same synthetic account but no local archive.
  const device=await browser.newContext({serviceWorkers:"block"});
  device.setDefaultTimeout(15000);
  const runId="11223344-1234-4123-a123-000000000001", other="55667788-1234-4123-a123-000000000002";
  const key="d".repeat(64), updated=Date.now();
  const archiveCalls=[],unexpected=[];
  let fixtureMode="valid";
  await device.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    const operation=req.headers()["x-oneearth-operation-key"];
    if(operation===key && path!=="/api/tasks/"+runId+"/record")unexpected.push(path);
    if(path==="/api/account/history" || path.startsWith("/api/tasks/"+runId+"/")){
      if(req.headers()["x-oneearth-workspace"]!=="space-A")wrong.push(path);
      const send=(json,status=200)=>route.fulfill({json,status});
      if(path==="/api/account/history"){
        archiveCalls.push(req.method()+" history");
        return send({records:[{runId:other,updated:updated-2000},{runId,updated,question:"not-for-list"}]});
      }
      if(path.endsWith("/access")){
        archiveCalls.push(req.method()+" access");
        if(operation)unexpected.push("access with operation key");
        if(fixtureMode==="denied")return send({},403);
        return send({runId:fixtureMode==="mismatch"?other:runId,accessKey:fixtureMode==="bad"?"invalid":key,
          expiresAt:Date.now()+(fixtureMode==="expired"?-1000:fixtureMode==="tooLong"?3600000:60000)});
      }
      if(path.endsWith("/record")){
        archiveCalls.push(req.method()+(operation===key?" temporary":operation?" original":" record"));
        if(!operation && fixtureMode==="forbidden")return send({},403);
        if(operation!==key || fixtureMode==="retry404")return send({},404);
        return send({id:runId,conversationId:other,turnId:"66778899-1234-4123-a123-000000000003",
          created:updated-500,updated,question:"合成历史问题",result:{message:"合成历史回答",
            camera:{center:[11,22],zoom:7,reason:"archive-only"},
            workspaceEffect:{effectId:"workspace:"+runId,state:"proposed",fields:["camera"]}}});
      }
    }
    if(path.startsWith("/api/") && ["PUT","DELETE","PATCH"].includes(req.method()))unexpected.push(path);
    return handler(route);
  });
  const historyPage=await device.newPage();
  historyPage.on("pageerror",e=>errors.push(e.message.slice(0,120)));
  await historyPage.goto(origin);
  await account(historyPage).click();
  assert.deepEqual(archiveCalls,[]);
  await historyPage.getByText("已完成的研究",{exact:true}).click();
  const links=historyPage.locator("dialog details a");
  await links.first().waitFor();
  assert.equal(await links.count(),2);
  assert.equal(await links.first().getAttribute("href"),"?research="+runId);
  assert.ok(!(await historyPage.locator("dialog").innerText()).includes("not-for-list"));
  await links.first().click();
  await historyPage.getByText("合成历史回答",{exact:true}).first().waitFor();
  assert.deepEqual(archiveCalls,["GET history","GET record","POST access","GET temporary"]);
  assert.equal(await historyPage.evaluate(async ({id,conversation,key})=>{
    const storage=await import("/src/domain/session-storage.ts");
    const saved=await storage.readSession(conversation);
    const answer=saved?.messages.find(m=>m.id===id);
    return answer?.historicalReply===true && answer.workspaceEffect?.fields[0]==="camera" &&
      !answer.workspaceReceipt && saved.workspace.camera?.reason!=="archive-only" &&
      !JSON.stringify(saved).includes(key) && !await storage.readChatArchiveAccessKey(id) &&
      !await storage.readChatOperationRun(id);
  },{id:runId,conversation:other,key}),true);
  assert.equal(await historyPage.evaluate(k=>JSON.stringify([history.state,localStorage,sessionStorage,location.href]).includes(k),key),false);
  for(const mode of ["forbidden","denied","expired","tooLong","bad","mismatch","retry404","background","original"]){
    fixtureMode=mode;
    archiveCalls.length=0;
    const failed=await historyPage.evaluate(async ({id,mode})=>{
      const {loadResearchRecord}=await import("/src/domain/runtime-client.ts");
      if(mode==="original"){
        const {saveChatDelivery}=await import("/src/domain/session-storage.ts");
        await saveChatDelivery(crypto.randomUUID(),{id,attempt:{context:{},query:"fixture",userMessageId:crypto.randomUUID()}},
          "b".repeat(64));
      }
      return loadResearchRecord(id,undefined,mode==="background"?undefined:"history-link").then(()=>false,()=>true);
    },{id:runId,mode});
    assert.ok(failed);
    assert.deepEqual(archiveCalls,mode==="original"?["GET original"]:
      ["forbidden","background"].includes(mode)?["GET record"]:
      mode==="retry404"?["GET record","POST access","GET temporary"]:["GET record","POST access"]);
  }
  assert.deepEqual(unexpected,[]);
  assert.equal(starts.length,1);
  await device.close();
  console.log("PASS new-device history, one scoped reread, no saved grant or replay, nine refusal controls");
  owner=null;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await input.waitFor();
  enabled=false;
  await page.reload();
  await page.locator(".oe-start").waitFor();
  assert.equal(await account(page).count(),0);
  const anonymous=[];
  await page.route("**/api/tasks/"+runId+"/**",route=>{
    anonymous.push(route.request().method());
    return route.fulfill({status:404,json:{}});
  });
  await page.evaluate(async id=>{
    const {loadResearchRecord}=await import("/src/domain/runtime-client.ts");
    await loadResearchRecord(id,undefined,"history-link").catch(()=>undefined);
  },runId);
  assert.deepEqual(anonymous,["GET"]);
  assert.equal(await page.evaluate(()=>localStorage.getItem("probe")),"legacy");
  await page.evaluate(()=>localStorage.setItem("oneearth.data-access-navigation.v1","true"));
  const listed=page.waitForResponse("**/api/constellations/observations");
  await page.reload();
  await listed;
  await page.locator(".oe-start button[aria-label=数据地球]").click();
  await page.locator(".workbench-menu-toggle").click();
  await page.locator("#workspace-navigation button[aria-label=数据触达]").click();
  const subscribed=page.waitForRequest("**/api/constellations/events");
  await page.locator("#access-tab-timely").click();
  await subscribed;
  assert.equal(await page.evaluate(async()=>(await import("/src/domain/account-runtime.ts")).canShowSource("/api/constellations/observations/example/file")),true);
  console.log("PASS account blocks observation list, events and originals; anonymous retains them");
  assert.deepEqual(observations.filter(r=>r.enabled),[]);
  assert.ok(observations.some(r=>!r.enabled&&r.path==="/api/constellations/observations"));
  assert.deepEqual(wrong,[]);
  assert.deepEqual(errors,[]);
  console.log("PASS revoked session on focus, disabled mode, request bindings, no page errors");
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir,{recursive:true,force:true});
}
