// Local page, product data and gestures. Local AG-UI fixture for long labels. No upstream access.
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {nativeChatSubmission} from "./read-native-chat.mjs";
import {nativeChatFixture} from "./native-chat-fixture.mjs";
import {createServer} from "vite";

const cacheDir=await mkdtemp(join(tmpdir(),"oe-short-"));
const vite=await createServer({cacheDir,server:{host:"127.0.0.1",port:0,hmr:false}});
const sizes=[[320,600],[390,600],[320,568],[320,844],[390,844]];
try{
  await vite.listen();
  const origin=new URL(vite.resolvedUrls.local[0]).origin;
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch(engine===chromium?(process.env.CHROME_PATH?
      {executablePath:process.env.CHROME_PATH}:{channel:"chrome"}):{});
    try{
      await checkDesktop(browser,origin);
      await checkClarification(browser,origin);
      await checkCanvas(browser,origin);
      await checkLandscape(browser,origin);
      await checkReading(browser,origin);
      const p=await browser.newPage({viewport:{width:320,height:600},hasTouch:true,serviceWorkers:"block"});
      p.setDefaultTimeout(9000);
      const errors=[];
      p.on("pageerror",e=>errors.push(e.message));
      await p.route("**/*",localRoute(origin));
      const button=name=>p.getByRole("button",{name,exact:true});
      const time=p.locator('[data-tool="time"]');
      const stage=p.locator("#oe-stage");
      const inspect=async kind=>{
        for(const [width,height] of sizes){
          await p.setViewportSize({width,height});
          await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
          if(process.env.ONEEARTH_COMPOSER_SCREENSHOTS && engine===chromium)
            await p.screenshot({path:join(process.env.ONEEARTH_COMPOSER_SCREENSHOTS,kind+"-"+width+"-"+height+".png")});
          const result=await p.evaluate(kind=>{
            const target=document.querySelector(kind==="plot"?"#oe-stage .result-chart svg":".rain-field");
            const box=target.getBoundingClientRect();
            const top=Math.min(...Array.from(document.querySelectorAll("#oe-composer .oe-selection-ref,#oe-composer .wb-shelf"),el=>el.getBoundingClientRect().top));
            const nodes=kind==="plot"?target.querySelectorAll("circle,text"):target.querySelectorAll(".map-scale button,.map-camera button");
            let checked=0;
            const blocked=[];
            for(const el of nodes){
              const r=el.getBoundingClientRect();
              if(!r.width)continue;
              checked++;
              const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
              if(!target.contains(hit) || !target.contains(document.elementFromPoint(r.x+r.width/2,r.bottom-1)))blocked.push(el.textContent||el.tagName);
            }
            if(kind==="plot"){
              if(target.querySelectorAll("circle").length!==24)blocked.push("missing data points");
            }else if(innerWidth===320 && innerHeight===600){
              if(!target.querySelector("svg").contains(document.elementFromPoint(138,232)))blocked.push("map (138,232)");
            }
            const field=document.querySelector("#chat-question-input").getBoundingClientRect();
            return {kind,layout:document.querySelector(".oe-shell").dataset.layout,top,bottom:box.bottom,checked,blocked,
              input:field.bottom<=innerHeight && field.top>=0,overflow:document.documentElement.scrollWidth>innerWidth};
          },kind);
          console.log(engine.name(),width,height,JSON.stringify(result));
          assert.equal(await time.getAttribute("aria-expanded"),"true");
          assert.ok(result.checked>=(kind==="plot"?24:4));
          assert.deepEqual(result.blocked,[]);
          assert.ok(result.top>=result.bottom && result.input && !result.overflow);
        }
      };
      await p.goto(origin);
      await button("长三角逐时降水").tap();
      assert.equal(await time.getAttribute("aria-expanded"),"false");
      await time.tap();
      await p.getByLabel("累计时长").selectOption("2");
      await p.locator(".cp-time footer button").first().tap();
      await button("上海附近").tap();
      await button("沿用这 2 个时段").tap();
      await p.locator("#chat-question-input").fill("保留逐时筛选与引用");
      await time.tap();
      await inspect("map");
      await p.setViewportSize({width:320,height:600});
      await button("收起操作区").tap();
      await button("在画布中打开").first().tap();
      await stage.getByRole("button",{name:"返回对话"}).waitFor();
      for(const name of ["恢复分屏","显示对话"])
        assert.equal(await p.getByRole("button",{name,exact:true}).count(),0);
      const line=stage.getByRole("button",{name:"折线图",exact:true});
      if(!await stage.locator("polyline").count()){
        if(!await line.isVisible())await stage.getByRole("button",{name:"结果操作"}).tap();
        await line.tap();
      }
      await stage.locator(".result-chart svg circle").first().waitFor();
      await time.tap();
      await inspect("plot");
      await p.setViewportSize({width:320,height:600});
      await p.locator(".cp-time footer").scrollIntoViewIfNeeded();
      assert.ok(await p.locator(".cp-time footer").evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
      await p.getByLabel("累计时长").scrollIntoViewIfNeeded();
      assert.equal(await p.getByLabel("累计时长").inputValue(),"2");
      await button("收起操作区").tap();
      await time.tap();
      await button("收起操作区").tap();
      await stage.getByRole("button",{name:"返回对话"}).tap();
      await button("框选区").tap();
      await button("沿用这 2 个时段").tap();
      await time.tap();
      await inspect("map");
      await p.setViewportSize({width:320,height:600});
      await button("图例").tap();
      assert.ok(await p.locator(".rain-key").isVisible());
      assert.equal(await p.locator("#chat-question-input").inputValue(),"保留逐时筛选与引用");
      assert.deepEqual(errors,[]);
    }finally{await browser.close();}
  }
}finally{await vite.close();await rm(cacheDir,{recursive:true,force:true});}

function localRoute(origin){
  return route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/auth/session")return route.fulfill({json:{enabled:false,principal:null}});
    if(url.pathname==="/api/settings/chat-home")return route.fulfill({json:{questions:[],revision:"a".repeat(64)}});
    if(url.pathname.startsWith("/api/"))return route.fulfill({status:404,json:{}});
    return req.method()==="GET"?route.continue():route.abort();
  };
}

async function checkDesktop(browser,origin){
  const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:"block"});
  page.setDefaultTimeout(9000);
  await page.route("**/*",localRoute(origin));
  await page.goto(origin);
  await page.getByRole("button",{name:"长三角逐时降水"}).click();
  await page.locator(".rain-field").waitFor();
  for(const [width,height] of [[1440,900],[1024,768],[901,680]]){
    await page.setViewportSize({width,height});
    for(const tool of ["time","stats"]){
      const tab=page.locator('[data-tool="'+tool+'"]');
      if(await tab.getAttribute("aria-expanded")!=="true")await tab.click();
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const result=await page.evaluate(()=>{
        const box=s=>document.querySelector(s).getBoundingClientRect();
        const map=box(".rain-field"),dock=box("#oe-composer"),key=box(".map-scale");
        return {bottom:map.bottom,center:(dock.left+dock.right)/2,gap:key.left-dock.right,
          hit:[...document.querySelectorAll(".map-camera button,.map-scale")].every(el=>{
            const r=el.getBoundingClientRect();
            return !r.width || el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          })};
      });
      console.log("desktop",browser.browserType().name(),width,tool,result);
      assert.ok(Math.abs(result.center-width/2)<1 && Math.abs(result.bottom-height)<1 && result.gap>=8 && result.hit);
      assert.equal(await page.locator(".chat-composer-frame > .oe-selection-ref").count(),0);
      assert.equal(await page.getByRole("button",{name:"退出逐时降水研究"}).isVisible(),tool==="stats");
    }
  }
  await page.close();
}

async function checkReading(browser,origin){
  const page=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true,serviceWorkers:"block"});
  page.setDefaultTimeout(9000);
  const {message,rows,caption}=stationResult();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",localRoute(origin));
  await page.route(origin+"/api/ag-ui",route=>nativeChatFixture(route,{response:{message}}),{times:1});
  await page.goto(origin+"/?view=chat",{waitUntil:"domcontentloaded"});
  await page.locator("#chat-question-input").fill("请给出六个站点的折线图。");
  await page.getByRole("button",{name:"发送消息",exact:true}).click();
  await page.locator("[data-object=Chart] [aria-label=在画布中打开]").first().click();
  const chart=page.locator("#oe-stage .result-frame.in-stage:visible .result-chart");
  const points=chart.locator("svg g[role=button]");
  await points.nth(5).waitFor();
  for(const [width,height] of [[390,600],[320,600],[320,568],[320,844]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(390);
    for(const i of [5,3]){
      if(i===5){
        await points.nth(i).focus();
        await page.keyboard.press("Enter");
      }else{
        const box=await points.nth(i).locator("circle").boundingBox();
        await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
      }
      await page.waitForTimeout(250);
      const result=await chart.evaluate(el=>{
        const reading=el.querySelector(":scope > div"),box=reading.getBoundingClientRect();
        const container=el.closest(".oe-card-content"),bounds=container.getBoundingClientRect();
        const range=document.createRange();
        range.selectNodeContents(reading.firstChild);
        const first=range.getClientRects()[0];
        return {text:reading.innerText,top:box.top-bounds.top,bottom:bounds.bottom-box.bottom,
          hit:reading.contains(document.elementFromPoint(first.left+4,first.top+first.height/2)),
          overflow:container.scrollHeight-container.clientHeight,scroll:container.scrollTop};
      });
      console.log("reading",width,height,i+1,result.top,result.bottom,result.hit,result.overflow,result.scroll);
      assert.equal(result.text,rows[i][0]+" · "+caption+" "+rows[i][1]);
      assert.ok(result.top>=0 && result.bottom>=0 && result.hit,JSON.stringify(result));
      assert.equal(result.scroll,0);
      assert.ok(result.overflow<=1,"reading and axes must fit without scrolling");
    }
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

async function checkLandscape(browser,origin){
  const page=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,serviceWorkers:"block"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.route("**/*",localRoute(origin));
  const tap=name=>page.getByRole("button",{name,exact:true}).tap();
  await page.goto(origin);
  await tap("长三角逐时降水");
  await page.locator(".hourly-map").waitFor();
  const time=page.locator('[data-tool="time"]');
  const input=page.locator("#chat-question-input");
  async function inspect(height,expanded=false){
    await page.setViewportSize({width:568,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
    const geometry=await page.evaluate(expanded=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const map=rect(".rain-field"), dock=rect("#oe-composer");
      const blocked=[];
      const controls=".rain-field .map-camera button,.map-scale button,[data-tool=time],"+
        (expanded?".wb-timeline select":"#chat-question-input,.oe-selection-ref button");
      let checked=0;
      for(const el of document.querySelectorAll(controls)){
        const r=el.getBoundingClientRect();
        if(!r.width)continue;
        checked++;
        if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
          blocked.push(el.ariaLabel||el.textContent||el.tagName);
      }
      return {map:map.height,chat:rect(".chat-scroll").height,gap:map.left-dock.right,checked,blocked};
    },expanded);
    console.log("landscape",browser.browserType().name(),height,geometry);
    assert.ok(geometry.map>=96 && geometry.chat>=44 && geometry.gap>=0);
    assert.ok(geometry.checked>=6);
    assert.deepEqual(geometry.blocked,[]);
  }
  for(const h of [320,375,414,500,320])await inspect(h);
  await input.fill("横屏保留草稿");
  await time.tap();
  await page.getByLabel("累计时长").selectOption("2");
  await inspect(320,true);
  await tap("收起操作区");
  await inspect(320);
  await tap("图例");
  await page.locator(".rain-key").waitFor();
  await page.keyboard.press("Escape");
  await time.tap();
  assert.equal(await page.getByLabel("累计时长").inputValue(),"2");
  assert.equal(await input.inputValue(),"横屏保留草稿");
  assert.deepEqual(errors,[]);
  await page.close();
}

function stationResult(){
  const caption="区域累计变化总量（万吨标准当量）西北太平洋多源观测综合评估长期变化特征与邻近边缘海站点年度核对记录（2020—2024）";
  const rows=[["西北太平洋黑潮延伸区监测站","-1250000"],["青藏高原东缘冰川质量观测点","482000"],["长江中下游梅雨锋面雷达站","1234567"],["华北平原地下水漏斗核心观测井","2450000"],["东海陆架边缘上升流综合浮标","3680000"],["珠江口咸潮入侵长期观测断面","12500000"]];
  const message="## 区域观测\n\n| 站点名称 | "+caption+" |\n| --- | --- |\n"+rows.map(row=>"| "+row.join(" | ")+" |").join("\n");
  return {message,rows,caption};
}

async function checkCanvas(browser,origin){
  const {message}=stationResult();
  for(const kind of ["hourly","table","chart"]){
    const page=await browser.newPage({viewport:{width:568,height:320},hasTouch:true,serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",localRoute(origin));
    if(kind==="hourly"){
      await page.goto(origin);
      await page.getByRole("button",{name:"长三角逐时降水",exact:true}).tap();
    }else{
      await page.route(origin+"/api/ag-ui",route=>nativeChatFixture(route,{response:{message}}),{times:1});
      await page.goto(origin+"/?view=chat",{waitUntil:"domcontentloaded"});
      await page.locator("#chat-question-input").fill("请给出六个站点的"+(kind==="table"?"数据表":"折线图")+"。");
      await page.getByRole("button",{name:"发送消息",exact:true}).tap();
    }
    await page.getByRole("button",{name:"在画布中打开",exact:true}).first().tap();
    const stage=page.locator('.oe-shell[data-layout="canvas"] #oe-stage');
    await stage.locator(".in-stage").waitFor();
    if(kind==="hourly"){
      for(const [width,height] of [[900,700],[390,844],[320,568],[568,320]]){
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        const hits=await stage.locator(".in-stage > header button:visible").evaluateAll(buttons=>buttons.map(n=>{
          const b=n.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
          return {name:n.ariaLabel,width:b.width,height:b.height,hit:[[-21,0],[21,0],[0,-21],[0,21],[0,0]]
            .every(([dx,dy])=>n.contains(document.elementFromPoint(x+dx,y+dy)))};
        }));
        assert.ok(hits.some(h=>h.name==="返回对话"));
        if(width<600)assert.ok(hits.some(h=>h.name==="结果操作"));
        assert.ok(hits.every(h=>h.width>=44&&h.height>=44&&h.hit),width+JSON.stringify(hits));
      }
    }
    const verify=async()=>{
      await page.waitForTimeout(310);
      const report=await stage.evaluate((el,table)=>{
        const content=el.querySelector(".oe-card-content").getBoundingClientRect();
        const dock=document.querySelector("#oe-composer").getBoundingClientRect();
        const nodes=el.querySelectorAll(table?"thead th:first-child,tbody tr:nth-child(3) input,tbody tr:nth-child(3) td:first-of-type":".result-chart svg text,.result-chart svg g[role=button]");
        const blocked=[];
        for(const n of nodes){
          const r=n.getBoundingClientRect();
          if(r.left<content.left-1||r.right>content.right+1||r.top<content.top-1||r.bottom>content.bottom+1||
             !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))blocked.push(n.getAttribute("aria-label")||n.textContent);
        }
        return {height:content.height,overlap:dock.right>content.left && dock.top<content.bottom,count:nodes.length,blocked};
      },kind==="table");
      console.log(browser.browserType().name(),kind,report);
      assert.equal(report.overlap,false);
      assert.ok(report.count>=(kind==="table"?3:kind==="hourly"?26:8));
      assert.deepEqual(report.blocked,[]);
    };
    await verify();
    if(kind==="table"){
      const row=stage.getByLabel("选择第 3 行",{exact:true});
      await row.tap();
      assert.ok(await row.isChecked());
      await verify();
      await page.setViewportSize({width:390,height:844});
      await row.tap();
      assert.ok(!await row.isChecked());
      await row.tap();
      const selection=page.locator('[data-tool="rows"]');
      if(await selection.getAttribute("aria-expanded")!=="true")await selection.tap();
      await page.locator('[title="定位原回答"]').tap();
      await page.locator(".message.assistant:focus").waitFor();
      assert.equal(await selection.getAttribute("aria-description"),"1 行");
      const restored=page.locator('.oe-shell[data-layout="both"] #oe-stage').getByLabel("选择第 3 行",{exact:true});
      assert.ok(await restored.isChecked());
    }else{
      await stage.locator(".result-chart svg g[role=button]").nth(2).tap();
      await verify();
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
}

async function checkClarification(browser,origin){
  for(const width of [390,320]){
    const page=await browser.newPage({viewport:{width,height:width===390?844:568},hasTouch:true,serviceWorkers:"block"});
    page.setDefaultTimeout(7000);
    const runs=[],errors=[],records=new Map();
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",localRoute(origin));
    await page.route(origin+"/api/tasks/**",route=>{
      const record=records.get(new URL(route.request().url()).pathname.split("/")[3]);
      return record?route.fulfill({json:record}):route.fulfill({status:404,json:{}});
    });
    await page.route(origin+"/api/ag-ui",route=>{
      const request=nativeChatSubmission(route.request());
      runs.push(request);
      if(runs.length>1){
        const parent=records.get(runs[0].runId);
        parent.interrupt={...parent.interrupt,status:"resolved",resumedBy:request.runId};
        return nativeChatFixture(route,{response:{message:"已采用所选时段。"}});
      }
      const {runId,threadId}=request;
      const prompt={kind:"chat",question:"采用哪个时段？",options:[{id:"first",label:"首个时段"},{id:"second",label:"第二时段"}]};
      const response={message:prompt.question,clarification:true,clarificationPrompt:prompt};
      const turn=request.messages.at(-1),now=Date.now();
      records.set(runId,{id:runId,conversationId:threadId,turnId:turn.id,question:turn.content,
        created:now,updated:now+1,status:"complete",result:response,interrupt:{id:runId,status:"pending",prompt}});
      const interrupts=[{id:runId,reason:"oneearth.clarification",message:prompt.question,responseSchema:{type:"object"},
        metadata:{oneearth:{version:1,kind:"chat",options:prompt.options}}}];
      const events=[{type:"RUN_STARTED",threadId,runId,protocolVersion:"1.0"},
        {type:"RUN_FINISHED",threadId,runId,outcome:{type:"interrupt",interrupts},result:{oneearth:{version:1,messageId:runId,response}}}];
      return route.fulfill({contentType:"text/event-stream",body:events.map(e=>"data: "+JSON.stringify(e)+"\n\n").join("")});
    });
    await page.goto(origin+"/?view=chat",{waitUntil:"domcontentloaded"});
    await page.locator("#chat-question-input").fill("请确认研究时段");
    await page.getByRole("button",{name:"发送消息",exact:true}).tap();
    const card=page.locator("#chat-clarification-card");
    await card.waitFor();
    const check=async()=>{
      const actions=card.locator("footer button");
      assert.equal(await actions.count(),3);
      for(const action of await actions.all())assert.ok(await action.evaluate(n=>{
        const b=n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
      }),"decision visible without scrolling: "+await action.textContent());
    };
    await check();
    const options=page.getByRole("button",{name:"地图选项",exact:true});
    const recordsLink=page.getByRole("button",{name:"查看本会话资料记录",exact:true});
    await recordsLink.waitFor();
    for(const expanded of ["true","false"]){
      await options.tap();
      assert.equal(await options.getAttribute("aria-expanded"),expanded);
      assert.equal(await recordsLink.getAttribute("aria-expanded"),"false");
      await check();
      if(expanded==="true"){
        const panel=await page.locator("#globe-map-options").boundingBox();
        const record=await recordsLink.boundingBox();
        assert.ok(panel.height>=44 && record.y+record.height<=panel.y,JSON.stringify(panel));
      }
    }
    await recordsLink.tap();
    await page.getByRole("dialog",{name:"会话资料"}).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await recordsLink.evaluate(n=>document.activeElement===n));
    assert.equal(await recordsLink.getAttribute("aria-expanded"),"false");
    await check();
    if(width===320){
      const second=card.getByRole("button",{name:/第二时段/});
      await second.scrollIntoViewIfNeeded();
      assert.ok(await second.evaluate(n=>{
        const b=n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
      }));
    }
    if(width===390)await card.getByRole("button",{name:/首个时段/}).tap();
    else {
      await card.locator("textarea").fill("第一个时段");
      await check();
      await card.getByRole("button",{name:"提交回复"}).tap();
    }
    await page.getByText("已采用所选时段。",{exact:true}).first().waitFor();
    assert.equal(runs.length,2);
    assert.equal(runs[1].threadId,runs[0].threadId);
    assert.equal(runs[1].resume[0].interruptId,runs[0].runId);
    assert.equal(width===390?runs[1].resume[0].payload.optionId:runs[1].resume[0].payload.text,width===390?"first":"第一个时段");
    assert.deepEqual(errors,[]);
    console.log("clarify",browser.browserType().name(),width,"PASS");
    await page.close();
  }
}
