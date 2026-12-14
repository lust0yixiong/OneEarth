import {randomUUID} from "node:crypto";
import {derivePaperProjectionWatermark} from "../src/domain/paper-projection-watermark.ts";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {createServer} from "vite";
import {nativeChatFixture} from "./native-chat-fixture.mjs";
import {nativeChatSubmission} from "./read-native-chat.mjs";

const cacheDir=await mkdtemp(join(tmpdir(),"oe-home-"));
const vite=await createServer({cacheDir,server:{host:"127.0.0.1",port:0,hmr:false}});
const revision="a".repeat(64);
const at="2026-12-13T12:00:00Z",head={generation:"G0",revision:"local",publishedCount:2,versionCount:2};
const watermark=derivePaperProjectionWatermark({local:{...head,committedAt:at},upstream:{...head,observedAt:at},
  upstreamReachable:true,inFlight:false,lastAttemptAt:at,lastVerifiedAt:at,lastSyncedAt:at,lastError:null,coverageRevision:revision});
try{
  await vite.listen();
  const origin=new URL(vite.resolvedUrls.local[0]).origin;
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch(engine===chromium?{channel:"chrome",args:["--enable-unsafe-swiftshader"]}:{});
    try{
      for(const width of [320,1440,390,568]){
        const p=await browser.newPage({viewport:{width,height:width===568?320:width===320?600:844},reducedMotion:"reduce",serviceWorkers:"block"});
        const errors=[],runs=[],records=new Map();
        p.setDefaultTimeout(8500);
        p.on("pageerror",e=>{console.error(e);errors.push(e.message)});
        const mode=width===390?"empty":"full";
        let fail=width===1440;
        const actions=[],states=new Map();
        await p.route("**/*",route=>{
          const req=route.request(),url=new URL(req.url());
          if(url.origin!==origin)return route.abort();
          const reply=json=>route.fulfill({json});
          switch(url.pathname){
            case "/api/auth/session":return reply({enabled:false,principal:null});
            case "/api/settings/chat-home":return reply({questions:[],revision});
            case "/api/coverage/revision":return reply({revision});
            case "/api/coverage/scopes":{
              const {selection,filters}=req.postDataJSON();
              if(!selection)return reply({id:"local",revision});
              return reply({id:randomUUID(),revision,watermark,scope:{selection,filters,caseId:null,layer:"all",
                metric:"products",candidateCount:null,candidateIdentity:null}});
            }
            case "/api/coverage/cells":{
              const {cells,includeProducts}=req.postDataJSON();
              if(includeProducts && fail){fail=false;return route.fulfill({status:503,json:{}});}
              const ids=mode==="empty"?[]:["doi:10.1234/test","local-set"];
              return reply({revision,ready:cells,pending:0,cells:cells.map(id=>[id,ids.length]),
                ...(includeProducts?{members:cells.map(id=>[id,ids]),references:cells.map(id=>[id,ids.map(key=>[key,key==="local-set"?["haina:1"]:["earthnano:"+"a".repeat(64)]])])}:{})});
            }
            case "/api/ag-ui":{
              const {runId,forwardedProps,threadId,messages}=nativeChatSubmission(req);
              runs.push({runId,...forwardedProps.oneearth.submission});
              const result={message:"本地回复 "+runs.length},last=messages.at(-1),now=Date.now();
              records.set(runId,{id:runId,conversationId:threadId,turnId:last.id,question:last.content,
                created:now,updated:now+1,status:"complete",result});
              return nativeChatFixture(route,{response:result});
            }
          }
          const workspace=/^\/api\/workspaces\/([^/]+)\/(research-state|actions)$/.exec(url.pathname);
          if(workspace){
            const conversationId=workspace[1];
            const current=states.get(conversationId)??{conversationId,revision:0,range:null,actionId:null};
            if(workspace[2]==="research-state")return reply(current);
            if(req.method()==="POST"){
              const action=req.postDataJSON(),revision=current.revision+1;
              actions.push(action);
              const state={conversationId,actionId:action.actionId,revision,
                range:action.range?{scope:{...action.range.scope,conditionRevision:revision}}:null};
              states.set(conversationId,state);
              return reply({...state,state,operationId:randomUUID(),stepId:randomUUID(),status:"applied"});
            }
          }
          const task=/^\/api\/tasks\/([^/]+)(?:\/record)?$/.exec(url.pathname);
          if(task && records.has(task[1]))return reply(records.get(task[1]));
          return url.pathname.startsWith("/api/")||req.method()!=="GET"?route.fulfill({status:404,json:{}}):route.continue();
        });
        const button=name=>p.getByRole("button",{name,exact:true});
        await p.goto(origin,{waitUntil:"domcontentloaded"});
        const globe=p.locator('#atlas[data-coverage-status="ready"]'),panel=p.locator(".oe-home-grid");
        await globe.waitFor();
        const draft=p.locator("#ask textarea");
        await draft.fill("保留未发草稿");
        await globe.press("Enter");
        await panel.waitFor();
        const cell=await panel.getAttribute("data-grid");
        assert.match(cell,/^82[0-9a-f]{13}$/);
        if(width===1440)await panel.getByText("重试",{exact:true}).click();
        if(mode==="full"){
          await button("全部 2").waitFor();
          await panel.getByText(/最新状态未知/).waitFor();
          await button("海纳数据枢纽 1").click();
          assert.equal(await panel.locator(".hg-list button").count(),1);
          await button("论文目录 1").click();
          const row=panel.locator(".hg-list button");
          await row.click();
          assert.ok(await panel.evaluate(n=>[n,...n.querySelectorAll(".hg-list,button")].every(el=>el.scrollWidth<=el.clientWidth+1)), "grid controls fit");
          assert.equal(await row.getAttribute("aria-expanded"),"true");
          await row.evaluate(el=>el.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",isComposing:true,bubbles:true})));
          assert.equal(await row.getAttribute("aria-expanded"),"true");
          await p.keyboard.press("Escape");
          assert.ok(await panel.isVisible());
          assert.equal(await row.getAttribute("aria-expanded"),"false");
          assert.ok(await row.evaluate(el=>document.activeElement===el));
          await button("全部 2").click();
        }else await panel.getByText(/暂无可定位/).waitFor();
        await button("居中显示所选网格").click();
        assert.equal(await panel.getAttribute("data-grid"),cell);
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector(".oe-start").scrollWidth<=innerWidth));
        if(process.env.OE_SHOTS)await p.screenshot({path:join(process.env.OE_SHOTS,engine.name()+width+".png")});
        if(mode==="full")await p.keyboard.press("Escape");
        else await panel.getByText("返回",{exact:true}).click();
        await panel.waitFor({state:"detached"});
        assert.equal(await draft.inputValue(),"保留未发草稿");
        assert.ok(await globe.evaluate(n=>n===document.activeElement));
        await globe.click();
        await panel.waitFor();
        assert.equal(await panel.getAttribute("data-grid"),cell);
        await button("在此范围提问").click();
        await p.locator('#grid-data-popover[data-grid="'+cell+'"]').waitFor();
        await p.locator("#grid-data-popover .grid-data-scope-summary strong").first().waitFor();
        await p.waitForLoadState("networkidle");
        assert.equal(runs.length,0);
        const compact=p.locator("#grid-data-popover .grid-filter-pair");
        await compact.waitFor();
        const scope=compact.getByLabel("资料空间关联范围"),topic=compact.getByLabel("一级科学主题");
        assert.equal(await scope.inputValue(),"local");
        assert.equal(await scope.locator("option").count(),4);
        assert.equal(await topic.inputValue(),"全部");
        if(process.env.OE_SHOTS)await p.screenshot({path:join(process.env.OE_SHOTS,engine.name()+width+"-list.png")});
        await scope.selectOption("all");
        assert.equal(await scope.inputValue(),"all");
        if(await topic.locator("option").count()>1){
          await topic.selectOption({index:1});
          assert.notEqual(await topic.inputValue(),"全部");
          await topic.selectOption("全部");
        }
        await scope.selectOption("local");
        assert.equal(await p.locator("#grid-data-popover").getAttribute("data-grid"),cell);
        assert.equal(runs.length,0);
        const range=p.locator('[data-tool="range"]');
        assert.match(await range.getAttribute("aria-description"),/待采用/);
        const draftBox=p.locator("#chat-question-input");
        await draftBox.fill("原提问");
        await button("用此范围提问").click();
        await button("已应用此范围").waitFor();
        assert.ok(await button("已应用此范围").isDisabled());
        assert.match(await range.getAttribute("aria-description"),/^已应用/);
        if(await range.getAttribute("aria-expanded")!=="true")await range.click();
        assert.equal(await p.locator("[data-research-range]").getAttribute("data-cell-id"),cell);
        assert.equal(await button("采用当前选格").count(),0);
        assert.equal(await draftBox.inputValue(),"原提问");
        assert.deepEqual(actions.map(a=>a.kind),["adopt-research-range"]);
        await button("清除当前研究范围").click();
        await p.locator('[data-tool="range"][aria-description*="待采用"]').waitFor();
        assert.ok(await button("用此范围提问").isEnabled());
        assert.deepEqual(actions.map(a=>a.kind),["adopt-research-range","clear-research-range"]);
        assert.equal(runs.length,0);
        console.log("PASS grid",engine.name(),width);
        await p.goto(origin+"/?view=chat",{waitUntil:"domcontentloaded"});
        const input=p.locator("#chat-question-input");
        const reply=n=>p.locator(".message.assistant").filter({hasText:"本地回复 "+n});
        async function submit(question){
          const n=runs.length+1;
          await input.fill(question);
          await button("发送消息").click();
          await reply(n).waitFor();
          assert.equal(runs.length,n);
        }
        await submit("第一个问题");
        await submit("第二个问题");
        if(width===568)await p.waitForFunction(()=>document.querySelector(".chat-scroll").clientHeight>=44);
        const edit=p.locator(".question-meta").nth(1).getByText("编辑后提问");
        await edit.click();
        await p.locator('[data-tool="edit"]').click();
        await button("退出编辑").click();
        assert.equal(await input.inputValue(),"第二个问题");
        assert.ok(await input.evaluate(el=>el===document.activeElement),"exit edit restores input focus");
        await edit.click();
        assert.equal(await p.locator('[data-tool="edit"]').count(),0);
        assert.equal(await input.inputValue(),"第二个问题");
        if(width===568){
          await p.locator(".error-notice").getByText("请先处理正在编辑的草稿。").waitFor();
          for(const control of [input,button("发送消息"),button("关闭提示")]){
            assert.ok(await control.evaluate(el=>{
              const r=el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }),"landscape draft warning leaves input, send and dismiss accessible");
          }
        }
        await input.fill("");
        await edit.click();
        await submit("第二个问题的新版");
        assert.equal(runs[2].previousTaskId,runs[0].runId);
        await p.locator('[title="上一版问题"]:enabled').click();
        await reply(2).waitFor();
        assert.equal(await reply(3).count(),0);
        await p.locator('[title="下一版问题"]:enabled').click();
        await reply(3).waitFor();
        const session=await p.evaluate(()=>history.state.oneearthSession);
        await p.reload();
        await reply(3).waitFor();
        await button("开始新对话").click();
        await p.locator(".chat-greeting").waitFor();
        assert.equal(await input.inputValue(),"");
        await button("历史会话").click();
        await p.locator('[data-session-id="'+session+'"]').click();
        await reply(3).waitFor();
        assert.equal(await reply(2).count(),0);
        assert.equal(runs.length,3);
        console.log("PASS versions",engine.name(),width);
        assert.deepEqual(errors,[]);
        await p.close();
      }
    }finally{await browser.close();}
  }
}finally{await vite.close();await rm(cacheDir,{recursive:true,force:true});}
