// Offline component checks. No API, preview or product storage is used.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium,webkit} from "playwright-core";

const fixture=String.raw`
import {useState,useRef} from "react";
import {createPortal} from "react-dom";
import {createRoot} from "react-dom/client";
import {Surface} from "./src/shell/context";
import {TableResult} from "./src/shell/Table";
import {question,snapshot} from "./src/components/composer-state";
import {ComposerSources,ComposerControls,ComposerRack,useComposer} from "./src/components/Composer";
import {WorkbenchShelf,manualEntries,filterEntry,useWorkbenchPanel} from "./src/components/WorkbenchShelf";
import {ClarificationCard} from "./src/components/ClarificationCard";
import "./src/shell/workspace.css";
const task="6038cb32-72aa-4699-b1ec-d740b645bf21";
const rows=[["序号","读数"],...Array.from({length:7},(_,i)=>[String(i+1),String(i*2)])];
const host=document.getElementById("oe-composer");
function Case(){
  const [active,show]=useState(""),[selection,citeRows]=useState(null);
  const [ready,setReady]=useState(false);
  const [pending,confirm]=useState(false);
  const control=useComposer("first"),input=useRef(null);
  const entries=manualEntries(control.draft);
  if(control.draft.files.length){
    entries.files={title:"附件",summary:control.draft.files[0].name,short:"1",body:<ComposerRack control={control} files/>};
    entries.range={title:"范围",summary:"已应用 · "+"较长范围名称".repeat(8),short:"已应用",body:null};
    entries.time={title:"时间轴",body:null};
    entries.space={title:"位置",body:null};
  }
  if(control.draft.items.some(item=>item.ref.placement==="rack"))
    entries.references={title:"引用",body:<ComposerRack control={control}/>};
  if(selection)entries.rows={title:"选区",summary:selection.rows.length+" 行",short:String(selection.rows.length),body:<button id="remove" onClick={()=>citeRows(null)}>移除</button>};
  if(pending)entries.clarify={title:"待确认",body:<ClarificationCard id="card" sessionId="first" parentTaskId={task}
    focusOnOpen={false} prompt={{kind:"chat",question:"请选择时段"}} close={()=>confirm(false)} />};
  const [tableFilter,setTableFilter]=useState(null);
  if(tableFilter && tableFilter.slot===active)entries.filter=filterEntry(tableFilter,()=>panel.select("stats"));
  const panel=useWorkbenchPanel({workspaceId:"one",sessionId:"first",objectId:task},entries,input,pending?task:undefined);
  return <Surface.Provider value={{tableFilter,setTableFilter,active,show,layout:"both",layoutTo:()=>{},place:()=>{},drag:()=>({}),
    stage:document.getElementById("stage"),slots:{items:active?[active]:[],fixed:[]},
    rowScopes:new Map(),readings:new Map(),chartControls:new Map(),materialControls:new Map(),selection,citeRows}}>
    {createPortal(<><button id="verify" onClick={()=>confirm(!pending)}>确认状态</button>
    <div hidden id="refs">{JSON.stringify(snapshot(control.draft)?.references??[])}</div>
    <div hidden id="outgoing">{question(control.draft)}</div>
    <output>{JSON.stringify(selection)}</output>
    <TableResult origin={task} title="原表" rows={rows}/>
    <button id="ready" onClick={()=>setReady(!ready)}>来源状态</button></>,document.getElementById("fixture"))}
    <div className="chat-compose"><div className="chat-composer-frame">
      <WorkbenchShelf panel={panel}>
        <ComposerControls control={control} panel={panel} host={host} input={input} hourly={null} setHourly={()=>{}}/>
      </WorkbenchShelf>
      <div className="chat-composer-input"><form>
        <button type="button" id="add" className="cp-icon cp-plus" onClick={()=>panel.select("add")}>+</button>
        <textarea rows={1} ref={input} value={control.draft.text} onChange={e=>control.setText(e.target.value)} onFocus={panel.focusInput}/>
        <div className="compose-bottom"><button type="submit">↑</button></div>
      </form></div>
      <ComposerSources source={ready?{question:"当前问题",count:2,open:()=>host.dataset.open="yes"}:undefined}/>
    </div></div>
  </Surface.Provider>;
}
createRoot(host).render(<Case/>);
`;
const {outputFiles}=await build({stdin:{contents:fixture,resolveDir:process.cwd(),loader:"tsx"},
  write:false,outdir:"out",bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const engine=process.env.ONEEARTH_BROWSER??"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=engine==="webkit"?await webkit.launch():await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
try{
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    const page=await browser.newPage({viewport:{width,height},offline:engine!=="webkit",serviceWorkers:"block",hasTouch:width<900});
    // Offline WebKit blocks local Blob reads. Abort network requests in both engines.
    await page.route("**/*",r=>r.abort());
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on("pageerror",error=>{errors.push(error.message);console.error(error.message);});
    await page.setContent('<style>*{box-sizing:border-box}body{margin:0}#stage{height:35vh;overflow:auto}</style><div class="app oe-shell" data-layout="both"><div id="fixture" style="position:fixed;top:0;right:0;z-index:1000"></div><div id="stage"></div><div id="oe-composer"></div></div>');
    const source=ext=>outputFiles.find(f=>f.path.endsWith(ext)).text;
    await page.addStyleTag({content:source(".css")});
    await page.addScriptTag({content:source(".js")});
    const click=selector=>page.locator(selector).click();
    const check=async key=>assert.equal(await page.locator(".wb-shelf").getAttribute("data-panel"),key);
    const box=selector=>page.locator(selector).boundingBox();
    const blankPassesThrough=()=>page.locator(".cp-switches").evaluate(node=>{
      const rect=node.getBoundingClientRect();
      return !node.closest("#oe-composer").contains(document.elementFromPoint(rect.left+4,rect.top+rect.height/2));
    });
    const start=await box(".chat-composer-input");
    assert.ok(await blankPassesThrough());
    await click("#ready");
    const entry=await box(".composer-sources");
    assert.ok(await blankPassesThrough());
    assert.deepEqual(await box(".chat-composer-input"),start);
    assert.ok(entry.y>=start.y+start.height && entry.y+entry.height<=height && entry.x>=0 && entry.x+entry.width<=width);
    for(const key of ["#add",".compose-bottom button",".chat-composer-input textarea",".composer-sources"]){
      const rect=await box(key);
      assert.ok(rect.height>=(width<900?44:key===".composer-sources"?30:40),key+" "+rect.height);
    }
    await click(".composer-sources");
    assert.equal(await page.locator("#oe-composer").getAttribute("data-open"),"yes");
    assert.equal(await page.locator(".composer-sources:focus").count(),1);
    await click("#ready");
    assert.equal(await page.locator(".composer-sources").count(),0);
    // macOS WebKit uses Option-Tab for full keyboard navigation.
    const next=engine==="webkit"&&process.platform==="darwin"?"Alt+Tab":"Tab";
    const press=key=>page.keyboard.press(key);
    const focused=async selector=>assert.equal(await page.locator(selector+":focus").count(),1,selector);
    await page.locator("#add").focus();
    await press("Enter");await check("add");await focused("[data-add=time]");
    await press(next);await check("add");await focused("[data-add=space]");
    await press("Enter");await check("space");await focused(".wb-back");
    await press("Enter");await check("add");await focused("[data-add=space]");
    await press("Shift+"+next);await press("Shift+"+next);await focused("[aria-label=关闭添加]");
    await press("Enter");await check("");await focused("#add");
    await click("#add");await check("add");
    await page.locator(".cp-menu").getByText("时间",{exact:true}).click();await check("time");
    await click(".wb-back");await check("add");await focused("[data-add=time]");
    await page.keyboard.press("Escape");await check("");
    assert.ok(await page.locator("#add:focus").count());
    await click("#verify");await check("clarify");
    assert.ok(await page.locator("#card").isVisible());
    await click("#add");await check("add");assert.ok(await page.locator("#card").isHidden());
    if(width<900)await page.locator(".chat-composer-input textarea").focus();
    else await page.keyboard.press("Escape");
    await check("");
    await click("#verify");
    await click('[aria-label="在画布中打开"]');
    const sort=page.locator("#stage thead button").first();
    await sort.click();await sort.click();
    for(const n of [3,4,5])await click('[aria-label="选择第 '+n+' 行"]');
    const picked=JSON.parse(await page.locator("output").textContent());
    assert.deepEqual(picked,{taskId:"6038cb32-72aa-4699-b1ec-d740b645bf21",table:0,rows:[2,3,4]});
    const search=page.locator("#stage input[type=search]");
    await search.fill("不存在");
    await click("[data-tool=filter]");await check("filter");
    const filterText=()=>page.locator(".wb-filter").innerText();
    const filterCount=()=>page.locator("[data-tool=filter]").getAttribute("aria-description");
    assert.match(await filterText(),/无匹配行/);
    assert.equal(await filterCount(),"0 行");
    await search.fill("7");
    assert.equal(await page.locator("#stage tbody tr").count(),1);
    assert.equal(await filterCount(),"1 行");
    assert.match(await filterText(),/1 行匹配.*其中选中 0 行.*已选行不在/);
    assert.doesNotMatch(await filterText(),/无匹配行/);
    assert.deepEqual(JSON.parse(await page.locator("output").textContent()),picked);
    await search.fill("6");
    assert.equal(await filterCount(),"2 行");
    assert.match(await filterText(),/2 行匹配.*其中选中 1 行/);
    await click(".wb-filter button");await check("");
    assert.equal(await search.inputValue(),"");
    assert.deepEqual(JSON.parse(await page.locator("output").textContent()),picked);
    assert.equal(await page.locator("#stage tbody input:checked").count(),3);
    await click('[data-tool="rows"]');await check("rows");
    assert.ok(await page.locator(".wb-shelf").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await click("#verify");await check("clarify");
    const tab=key=>page.locator('[data-tool="'+key+'"]');
    await tab("clarify").focus();
    await page.keyboard.press("ArrowLeft");await check("rows");
    await page.keyboard.press("End");await check("clarify");
    await page.keyboard.press("Escape");await check("");
    assert.ok(await tab("clarify").evaluate(el=>el===document.activeElement));
    await click('[aria-label="展开操作区"]');await check("clarify");
    await tab("clarify").focus();
    await page.keyboard.press("Home");await check("rows");
    await page.evaluate(()=>document.body.insertAdjacentHTML("beforeend",'<div class="session-history"></div>'));
    await page.keyboard.press("Escape");await check("rows");
    await page.locator(".session-history").evaluate(el=>el.remove());
    await click("#verify");
    await click("#add");
    const name="research-notes-".repeat(6)+"测量.txt";
    const chooseFile=async(file,text)=>{
      await page.locator(".cp-menu input[type=file]").setInputFiles({name:file,mimeType:"text/plain",buffer:Buffer.from(text)});
      assert.equal(await page.locator(".cp-review pre").textContent(),text);
      assert.equal(await page.locator(".cp-menu input[type=file]").count(),0);
      assert.ok(await page.locator(".wb-content").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    };
    const outgoing=()=>page.locator("#outgoing").textContent();
    const input=page.locator(".chat-composer-input textarea");
    await input.fill("保留草稿");await check("");
    await click("#add");await chooseFile(name,"测量记录");
    assert.equal(await outgoing(),"保留草稿");
    await focused(".cp-review header button");
    await click(".cp-review header button");await check("add");await focused("[data-add=file]");
    assert.equal(await page.locator(".cp-review").count(),0);
    await chooseFile(name,"测量记录");
    await click(".cp-menu .cp-apply");await check("");
    const sent="保留草稿\n\n附件《"+name+"》\n测量记录";
    assert.equal(await outgoing(),sent);
    assert.equal(await tab("rows").getAttribute("aria-description"),"3 行");
    assert.deepEqual(await page.locator("[data-tool]").evaluateAll(nodes=>nodes.map(n=>n.dataset.tool)),
      ["time","space","range","rows","files"]);
    if(width<900){
      assert.equal(await tab("rows").locator(".wb-short").innerText(),"3");
      assert.ok(await tab("range").locator(".wb-short").isVisible());
      assert.ok(await tab("range").evaluate(el=>el.getBoundingClientRect().height>=44));
    }
    await tab("rows").focus();
    await page.keyboard.press("End");await check("files");
    assert.ok(await tab("files").evaluate(el=>{
      const a=el.getBoundingClientRect(),b=el.parentElement.getBoundingClientRect();
      return a.left>=b.left-1 && a.right<=b.right+1;
    }));
    const button=name=>page.getByRole("button",{name,exact:true}).click();
    await button("预览");
    await focused(".cp-attachment button");
    await press(next);await focused(".cp-attachment pre");
    assert.equal(await page.locator(".cp-attachment pre").innerText(),"测量记录");
    await button("‹ 返回附件");await check("files");
    await focused(".cp-attachment button:first-of-type");
    await click("#add");await chooseFile("替换.txt","新的原文");
    await page.keyboard.press("Escape");await check("");
    assert.equal(await outgoing(),sent);
    await click("#add");await chooseFile("替换.txt","新的原文");
    await button("替换附件");await check("");
    assert.equal(await outgoing(),"保留草稿\n\n附件《替换.txt》\n新的原文");
    await tab("files").click();
    assert.ok(await page.locator(".wb-content").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.getByRole("button",{name:"移除附件"}).click();
    await check("");
    await focused("#add");
    assert.equal(await tab("files").count(),0);
    assert.equal(await outgoing(),"保留草稿");
    assert.deepEqual(JSON.parse(await page.locator("output").textContent()),picked);
    await tab("rows").click();
    await click("#remove");await check("");
    assert.equal(await page.locator("#stage tbody input:checked").count(),0);
    const refs=async()=>JSON.parse(await page.locator("#refs").textContent());
    await click("#add");await button("时间");await button("设为研究时段");
    await click(".wb-back");await button("引用");
    await check("add");
    assert.equal(await page.locator(".cp-menu input[type=file]").count(),0);
    await focused(".cp-options > button");
    await button("‹ 返回添加");await focused("[data-add=references]");
    assert.deepEqual(await refs(),[]);
    await button("引用");await button("引用到下一问");await check("");
    assert.equal((await refs())[0].placement,"rack");
    assert.equal(await input.inputValue(),"保留草稿");
    await click("#add");await button("引用");await button("引用到下一问");
    assert.equal(await page.locator(".cp-notice").innerText(),"已引用此项。");
    assert.equal((await refs()).length,1);
    await page.keyboard.press("Escape");
    await input.focus();
    await input.evaluate(el=>el.setSelectionRange(2,2));
    await click("#add");await button("引用");await button("插入句中");
    const inline=await input.inputValue();
    assert.match(inline,/^保留【.+】草稿$/);
    assert.equal(await input.evaluate(el=>el.selectionStart),inline.length-2);
    assert.deepEqual((await refs()).map(ref=>ref.placement),["rack","inline"]);
    await tab("references").click();await click(".cp-rack button");await focused("#add");
    assert.deepEqual((await refs()).map(ref=>ref.placement),["inline"]);
    await input.fill("保留草稿");assert.deepEqual(await refs(),[]);
    assert.equal(await tab("time").getAttribute("aria-description"),"2024-09-16");
    assert.equal(await tab("space").count(),0);
    await tab("time").click();await button("移除时间");await check("");
    assert.ok(await page.locator(".wb-shelf").isHidden());
    assert.equal(await page.locator("#add:focus").count(),1);
    await click("#add");await button("时间");
    await page.getByLabel("时间体系",{exact:true}).selectOption("geo");
    await button("设为研究时段");await button("收起操作区");
    assert.equal(await tab("time").getAttribute("title"),"时间轴 · 白垩纪");
    await click("#add");await button("位置");await button("今上海");await button("应用位置");
    assert.equal(await tab("space").getAttribute("aria-description"),"今上海");
    await tab("time").click();await button("移除时间");await check("");
    assert.equal(await tab("time").count(),0);
    assert.equal(await tab("space").getAttribute("title"),"位置 · 今上海");
    await tab("space").click();await button("移除位置");await check("");
    assert.ok(await page.locator(".wb-shelf").isHidden());
    assert.equal(await input.inputValue(),"保留草稿");
    assert.deepEqual(errors,[]);
    console.log("PASS",engine,width,height);
    await page.close();
  }
}finally{await browser.close();}
