// Offline rendering of the product ERA5 map, chart, shelf and submission context.
import {build} from "esbuild";
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
const fixture=String.raw`
import {createRoot} from "react-dom/client";
import {emptySlots,placeResult} from "./src/domain/canvas-slots";
import {focusedSlot,viewCommand} from "./src/shell/view-command";
import {TableResult} from "./src/shell/Table";
import {useState,useReducer,useRef,useLayoutEffect} from "react";
import {Surface} from "./src/shell/context";
import {HourlyMap,HourlyChart,HourlyStats} from "./src/shell/Hourly";
import {useHourlyTask} from "./src/shell/useHourlyTask";
import {initialSelection} from "./src/domain/hourly-selection";
import {hourlyResult} from "./src/domain/hourly-rain";
import {useComposer,ComposerControls,HourlySelectionChip} from "./src/components/Composer";
import {snapshot} from "./src/components/composer-state";
import {WorkbenchShelf,filterEntry,useWorkbenchPanel} from "./src/components/WorkbenchShelf";
import "./src/shell/workspace.css";
const host=document.getElementById("root");
const pairCheck=innerWidth>900;
function Fixture(){
  const [slots,place]=useReducer(placeResult,emptySlots);
  const [previewOpen,preview]=useState(false),[layout,layoutTo]=useState("both");
  const active=focusedSlot({layout,previewOpen,active:slots.focus});
  useLayoutEffect(()=>{
    document.getElementById("stage").hidden=!slots.focus || previewOpen;
  },[slots.focus,previewOpen]);
  const task=useHourlyTask(active),{resultControls,hourly,setHourly}=task;
  const input=useRef(null),control=useComposer("rain");
  useLayoutEffect(()=>setHourly(initialSelection),[]);
  const entries={time:{title:"时间轴"},space:{title:"位置"},stats:{title:"统计",body:<HourlyStats/>}};
  const [tableFilter,setTableFilter]=useState(null);
  if(tableFilter && tableFilter.slot===active)entries.filter=filterEntry(tableFilter,()=>panel.select("stats"));
  const panel=useWorkbenchPanel({workspaceId:"one",sessionId:"rain",objectId:"era5"},entries,input,undefined,
    {active:!!hourly,background:resultControls?.background,pending:resultControls?.pending,compact:!!slots.focus});
  if(!hourly)return null;
  const {sum,selected}=hourlyResult(hourly);
  const surface={...task,tableFilter,setTableFilter,single:innerWidth<740,layout,previewOpen,slots,active:slots.focus,place,show:id=>place({type:"open",id}),layoutTo,
    stage:document.getElementById("stage"),drag:()=>({}),selectHours:()=>{},
    readings:new Map(),chartControls:new Map(),rowScopes:new Map(),materialControls:new Map(),setLayerTimeHost:()=>{}};
  return <Surface.Provider value={surface}>
    <button hidden id="chat" data-layout={layout} onClick={()=>layoutTo("chat")}>对话</button>
    <button hidden id="preview" onClick={()=>preview(!previewOpen)}>资料预览</button>
    <div className="views"><HourlyMap/><div className="chat-scroll"><HourlyChart/></div></div>
    {pairCheck&&<div id="other"><TableResult title="对照表" rows={[["序号","读数"],["1","2"],["2","3"]]}/></div>}
    {pairCheck&&<button id="plot" onClick={()=>viewCommand(surface,"绘制图表")}>绘制当前表</button>}
    <output hidden>{JSON.stringify({hourly,playing:resultControls.playing,selected,sum,context:snapshot(control.draft,resultControls.background)})}</output>
    <div id="oe-composer"><div className="chat-compose">
      <HourlySelectionChip control={control}/>
      <WorkbenchShelf panel={panel}><ComposerControls control={control} input={input} host={host} panel={panel}
        hourly={hourly} setHourly={setHourly}/></WorkbenchShelf>
      <div className="chat-composer-input"><form>
        <button className="cp-plus" type="button" onClick={()=>panel.select("add")}>+</button>
        <textarea ref={input} onFocus={panel.focusInput}/></form></div>
    </div></div>
  </Surface.Provider>
}
createRoot(document.getElementById("root")).render(<Fixture/>);
`;
const bundle=await build({stdin:{contents:fixture,loader:"tsx",resolveDir:process.cwd()},write:false,outdir:"out",
  bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const source=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
try{
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    const p=await browser.newPage({offline:true,viewport:{width,height},hasTouch:width<=390});
    const errors=[];
    p.on("pageerror",error=>{console.error(error.message);errors.push(error.message);});
    p.setDefaultTimeout(4000);
    await p.setContent('<div id="stage" style="display:flex;height:0"></div><div class="app oe-shell" data-layout="both" id="root"></div>');
    await p.addStyleTag({content:source(".css")+
      "*{box-sizing:border-box}body{margin:0}#stage[hidden]{display:none!important}.views{display:grid;grid-template-columns:55% 45%;height:48vh}.views>*{min-width:0;overflow:auto}@media(max-width:600px){.views{grid-template-columns:100%;grid-template-rows:65% 35%}}"});
    await p.addScriptTag({content:source(".js")});
    const click=selector=>p.locator(selector).click();
    const button=name=>p.getByRole("button",{name,exact:true}).click();
    const preview=()=>p.locator("#preview").dispatchEvent("click");
    const state=async()=>JSON.parse(await p.locator("output").textContent());
    const tabs=()=>p.locator(".wb-shelf").getAttribute("data-panel");
    await p.locator(".hourly-map").waitFor();
    const map=p.locator(".rain-field > svg");
    const home=await map.getAttribute("viewBox");
    const original=await state();
    const more=p.getByRole("button",{name:"更多地图工具"});
    const mapTool=async name=>{
      if(await more.isVisible())await more.click();
      await button(name);
    };
    const hit=async selector=>assert.ok(await p.locator(selector).evaluate(el=>{
      const b=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }),selector+" is obstructed");
    await hit('[aria-label="放大地图"]');
    await button("放大地图");
    const zoomed=await map.getAttribute("viewBox");
    assert.notEqual(zoomed,home);
    await button("缩小地图");
    assert.equal(await map.getAttribute("viewBox"),home);
    await mapTool("回到研究范围");
    assert.notEqual(await map.getAttribute("viewBox"),home);
    if(width===1440){
      const box=await map.boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      const located=await map.getAttribute("viewBox");
      await p.mouse.move(x,y);await p.mouse.down();
      await p.mouse.move(x+40,y+10,{steps:5});await p.mouse.up();
      assert.notEqual(await map.getAttribute("viewBox"),located);
    }
    await mapTool("恢复地图初始视野");
    assert.equal(await map.getAttribute("viewBox"),home);
    if(await more.isVisible()){
      await more.click();
      await hit('[aria-label="返回数据地球"]');
      await p.keyboard.press("Escape");
      assert.equal(await more.getAttribute("aria-expanded"),"false");
    }
    const legend=p.getByRole("button",{name:"图例",exact:true});
    if(await legend.isVisible()){
      await hit(".map-scale button");
      await legend.click();
    }
    const scale=p.locator(".rain-key");
    assert.equal(await scale.locator("span").count(),9);
    assert.ok(await scale.isVisible());
    assert.ok(await scale.evaluate(node=>{
      const a=node.getBoundingClientRect(),b=node.closest(".rain-field").getBoundingClientRect();
      return a.top>=b.top && a.bottom<=b.bottom && a.left>=b.left && a.right<=b.right;
    }));
    if(await legend.isVisible()){
      await legend.click();
    }
    assert.deepEqual(await state(),original);
    // Check picking in SVG units after a camera change, without changing the stored study.
    await mapTool("回到研究范围");
    const point=await map.evaluate(el=>{
      const q=new DOMPoint(26*12+6,18*14+7).matrixTransform(el.getScreenCTM());
      return {x:q.x,y:q.y,clear:el.contains(document.elementFromPoint(q.x,q.y))};
    });
    assert.ok(point.clear);
    await p.mouse.click(point.x,point.y);
    assert.equal((await state()).hourly.cell,18*49+26);
    await button("框选区");
    await mapTool("恢复地图初始视野");
    assert.deepEqual(await state(),original);
    assert.equal(await tabs(),width>900?"time":"");
    if(width===1440){
      await p.setViewportSize({width:390,height:844});
      await p.locator('.wb-shelf[data-panel=""]').waitFor();
      await p.setViewportSize({width,height});
      await p.locator('.wb-shelf[data-panel=time]').waitFor();
      await button("收起操作区");
      await p.setViewportSize({width:390,height:844});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await p.setViewportSize({width,height});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await tabs(),"");
      await button("展开操作区");
    }
    if(width<=900)await click('[data-tool="time"]');
    await p.getByLabel("累计时长").selectOption("2");
    await p.locator(".cp-time footer button").first().click();
    const initial=await state();
    assert.deepEqual(initial.selected,[14,15]);
    await button("上海附近");
    assert.equal(await tabs(),"space");
    await button("取消");
    assert.deepEqual(await state(),initial);
    await click('[data-tool="space"]');
    await button("上海");await button("应用位置");
    await button("沿用这 2 个时段");
    const kept=await state();
    assert.equal(kept.hourly.cell,961);
    assert.equal(kept.context.study.cell,961);
    assert.deepEqual(kept.selected,initial.selected);
    assert.deepEqual(kept.context.references,initial.context.references);
    await button("框选区");await button("重新取前 2");
    const ranked=await state();
    assert.equal(ranked.hourly.method,"top");
    assert.equal(ranked.context.study.cell,-1);
    assert.equal(ranked.hourly.count,2);
    await click('[data-tool="time"]');
    await button("播放逐时降水");await button("收起操作区");
    await p.waitForFunction(h=>JSON.parse(document.querySelector("output").textContent).hourly.hour!==h,ranked.hourly.hour);
    assert.ok((await state()).playing);
    await button("暂停播放");
    const paused=await state();
    assert.equal(paused.playing,false);
    assert.equal(paused.context.focus.hour,paused.hourly.hour);
    assert.deepEqual(paused.context.references,initial.context.references);
    await click('[data-tool="time"]');await button("播放逐时降水");
    await button("收起操作区");await button("查看逐时表");
    const table=await state();
    assert.equal(table.playing,false);
    await p.waitForTimeout(1250);
    assert.deepEqual(await state(),table);
    assert.deepEqual(errors,[]);
    await button("查看图表");
    await click('[data-tool="stats"]');
    await p.getByLabel("统计计算方法").selectOption("manual");
    await button("03:00 起一小时");
    await button("21:00 起一小时");
    const custom=await state();
    assert.deepEqual(custom.selected,[3,21]);
    await button("上海附近");
    await button("沿用这 2 个时段");
    const moved=await state();
    assert.deepEqual(moved.selected,[3,21]);
    assert.equal(moved.context.study.cell,moved.hourly.cell);
    assert.equal(moved.context.focus.hour,moved.hourly.hour);
    await click('[data-tool="time"]');
    await button("播放逐时降水");
    await button("收起操作区");
    await p.locator(".views").evaluate(el=>el.hidden=true);
    await p.locator(".views").evaluate(el=>el.style.display="none");
    await p.waitForFunction(()=>!JSON.parse(document.querySelector("output").textContent).playing);
    assert.equal((await state()).hourly.hour,moved.hourly.hour);
    assert.deepEqual(errors,[]);
    if(width!==1440){
      await p.locator(".views").evaluate(el=>{el.hidden=false;el.style.display="grid"});
      await p.locator("#stage").evaluate(el=>el.style.cssText="position:fixed;inset:0 0 auto;height:240px;overflow:auto;z-index:10;background:white");
      const origin=p.locator(".views [aria-label=在画布中打开]");
      await origin.focus();
      await p.keyboard.press("Enter");
      const head=p.locator("#stage .in-stage > header");
      await p.locator("#stage .in-stage > header:focus").waitFor();
      assert.ok((await head.getAttribute("aria-label")).startsWith("画布 · "));
      const tools=head.locator(".oe-tools-toggle");
      if(await tools.isVisible()){
        await tools.focus();
        await p.keyboard.press("Enter");
        assert.equal(await tools.getAttribute("aria-expanded"),"true");
        await p.keyboard.press("Escape");
        assert.equal(await tools.getAttribute("aria-expanded"),"false");
        assert.ok(await tools.evaluate(n=>document.activeElement===n));
      }
      await head.evaluate(n=>n.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",isComposing:true,bubbles:true})));
      assert.ok(await head.isVisible());
      await p.keyboard.press("Escape");
      await p.locator(".views [aria-label=在画布中打开]:focus").waitFor();
      assert.equal(await head.count(),0);
      assert.deepEqual(errors,[]);
    }
    if(width===1440){
      await p.locator(".views").evaluate(el=>{el.hidden=false;el.style.display="grid";});
      assert.equal(await p.locator(".views [aria-label=在画布中打开] svg").getAttribute("data-icon"),"open-canvas");
      await p.locator(".views [aria-label=在画布中打开]").click();
      await p.locator("#stage").evaluate(el=>el.style.cssText="display:grid;grid-template-columns:1fr 1fr;position:fixed;inset:0 0 auto;height:420px;overflow:auto;z-index:10;background:white");
      const stage=p.locator("#stage");
      await stage.locator(".in-stage > header:focus").waitFor();
      assert.ok(await p.locator(".views .canvas-status").isVisible());
      await stage.getByRole("button",{name:"返回对话"}).click();
      const chat=p.locator("#chat");
      await chat.dispatchEvent("click");
      const open=p.locator(".views [aria-label=在画布中打开]");
      await open.click();
      assert.equal(await chat.getAttribute("data-layout"),"both");
      await stage.getByRole("button",{name:"返回对话"}).click();
      await p.locator(".views [aria-label=在画布中打开]:focus").waitFor();
      assert.equal(await chat.getAttribute("data-layout"),"chat");
      await open.click();
      const icon=async(name,id)=>assert.equal(await stage.getByRole("button",{name,exact:true}).locator("svg").getAttribute("data-icon"),id);
      await icon("返回对话","return-to-chat");
      await icon("固定此结果","pin-result");
      await stage.getByRole("button",{name:"固定此结果"}).click();
      await icon("取消固定","unpin-result");
      await stage.getByRole("button",{name:"取消固定"}).click();
      await icon("放大结果视图","maximize");
      await stage.getByRole("button",{name:"放大结果视图"}).click();
      await icon("恢复分屏","minimize");
      await stage.getByRole("button",{name:"恢复分屏"}).click();
      assert.ok(await stage.getByRole("button",{name:"放大结果视图"}).isVisible());
      await p.locator("#other [aria-label=与画布结果对照]").click();
      const slots=p.locator("#stage [data-slot]");
      assert.equal(await slots.count(),2);
      const chart=slots.filter({has:p.locator(".oe-hour-chart")});
      const other=slots.filter({hasNot:p.locator(".oe-hour-chart")});
      assert.equal(await p.locator("[data-tool=time]").count(),0);
      await click(".cp-plus");
      assert.equal(await p.locator(".cp-menu").getByRole("button",{name:"引用",exact:true}).count(),0);
      assert.ok(await p.locator(".cp-menu input[type=file]").count());
      await button("关闭添加");
      const chip=p.locator("#oe-composer .oe-selection-ref");
      assert.equal(await chip.count(),0);
      const saved=(await state()).context;
      assert.deepEqual(saved.references,initial.context.references);
      assert.equal(saved.study,undefined);
      assert.equal(saved.focus,undefined);
      await chart.locator("header button:visible:enabled").last().focus();
      assert.ok(await chip.isVisible());
      assert.equal(await chart.getAttribute("data-focused"),"true");
      await click("[data-tool=time]");
      await button("播放逐时降水");
      assert.ok((await state()).playing);
      await preview();
      const held=await state();
      assert.equal(held.playing,false);
      assert.equal(held.context.focus,undefined);
      assert.deepEqual(held.context.references,initial.context.references);
      assert.equal(await p.locator("[data-tool=time], [data-focused=true]").count(),0);
      await preview();
      assert.deepEqual((await state()).hourly,held.hourly);
      assert.equal((await state()).playing,false);
      if(await tabs()==="time")await button("收起操作区");
      const originalChip=await chip.innerText();
      await click("[data-tool=time]");
      await button("播放逐时降水");
      assert.ok((await state()).playing);
      await other.locator("header").first().click({position:{x:54,y:15}});
      const switched=await state();
      assert.equal(switched.playing,false);
      assert.equal(await chip.count(),0);
      await other.locator("input[type=search]").fill("2");
      assert.equal(await other.getAttribute("data-focused"),"true");
      await preview();
      assert.equal(await p.locator("[data-tool=filter]").count(),0);
      await p.locator("#plot").dispatchEvent("click");
      assert.equal(await other.getAttribute("data-object"),"DataTable");
      await preview();
      assert.equal(await other.locator("input[type=search]").inputValue(),"2");
      await click("[data-tool=filter]");
      assert.equal(await p.locator(".wb-filter").getByText("用于统计").count(),0);
      await chart.locator("header button:visible:enabled").last().focus();
      assert.equal(await p.locator("[data-tool=filter]").count(),0);
      assert.equal(await chip.innerText(),originalChip);
      await other.locator("input[type=search]").focus();
      await click("[data-tool=filter]");await click(".wb-filter button");
      assert.equal(await p.locator("[data-tool=time],[data-tool=stats],[data-tool=space]").count(),0);
      assert.equal(await other.getAttribute("data-object"),"DataTable");
      await click("#plot");
      assert.equal(await other.getAttribute("data-object"),"Chart");
      await p.waitForTimeout(1250);
      assert.deepEqual(await state(),switched);
      await chart.locator("header button:visible:enabled").last().focus();
      await click("[data-tool=time]");
      await button("下一小时");
      assert.equal((await state()).hourly.hour,switched.hourly.hour+1);
      assert.deepEqual((await state()).context.references,initial.context.references);
      await button("收起操作区");
      await chart.getByRole("button",{name:"查看逐时表"}).click();
      const search=chart.locator("input[type=search]");
      await search.fill("无匹配");
      await click("[data-tool=filter]");
      assert.ok(await p.getByRole("button",{name:"用于统计"}).isDisabled());
      await search.fill("");
      await chart.getByLabel("选择第 5 行",{exact:true}).check();
      await chart.getByLabel("选择第 2 行",{exact:true}).check();
      await click("[data-tool=filter]");
      await search.fill("08:00–09:00");
      assert.equal(await chart.locator("tbody tr").count(),1);
      assert.match(await p.locator(".wb-filter").innerText(),/1 行匹配.*其中选中 0 行.*已选行不在/);
      assert.ok(await p.getByRole("button",{name:"用于统计"}).isDisabled());
      await search.fill("04:00–05:00");
      assert.match(await p.locator(".wb-filter").innerText(),/1 行匹配.*其中选中 1 行/);
      assert.ok(await p.getByRole("button",{name:"用于统计"}).isEnabled());
      await search.fill("");
      await button("用于统计");assert.equal(await tabs(),"stats");
      assert.deepEqual((await state()).selected,[1,4]);
      await click("[data-tool=filter]");await button("清除筛选与选区");
      assert.equal(await p.locator("[data-tool=filter]").count(),0);
      assert.equal(await chart.locator("tbody input[aria-label^=选择]:checked").count(),0);
      assert.deepEqual((await state()).selected,[1,4]);
      assert.deepEqual((await state()).context.references,initial.context.references);
      const beforeSwitch=await state();
      await p.setViewportSize({width:320,height:568});
      await p.locator("#stage").evaluate(el=>el.style.cssText="position:fixed;inset:0 0 auto;height:260px;overflow:auto;z-index:10;background:white");
      await p.addStyleTag({content:"#stage [data-covered=true]{display:none}"});
      await chart.getByRole("button",{name:"切换对照结果"}).click();
      await other.locator(":scope > header:focus").waitFor();
      assert.equal(await chip.count(),0);
      await other.getByRole("button",{name:"切换对照结果"}).click();
      await chart.locator(":scope > header:focus").waitFor();
      assert.ok(await chip.isVisible());
      assert.deepEqual(await state(),beforeSwitch);
      assert.deepEqual(errors,[]);
    }
    console.log("PASS",width,height,initial.sum,kept.sum,ranked.sum,custom.sum,moved.sum);
    await p.close();
  }
}finally{await browser.close();}
