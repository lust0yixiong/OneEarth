import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {EventSchema} from "@ag-ui/core/schemas";
import {chromium} from "playwright-core";
import {createServer} from "vite";
import {nativeChatSubmission} from "./read-native-chat.mjs";

const catalogue={kind:"web",title:"观测数据目录",url:"https://example.org/catalogue"};
const original={kind:"web",title:"原文说明",url:"https://example.org/original.pdf"};
const hit={title:original.title,url:original.url,snippet:"测试说明",stage:"pdf-excerpt",
  pageExcerpt:"原文明确记录了仪器型号。",readAt:"2026-01-01T00:00:00Z"};
const notes={references:[catalogue,original],sources:[],webSources:[hit],followUp:"",limitation:"",
  reviewed:2,elapsedMs:0,executor:"固定回放"};
const batch={operationId:randomUUID(),batchId:randomUUID(),query:"测试资料",complete:false,items:[
  {kind:"dataset",id:"test-catalogue",title:catalogue.title,source:"测试目录",url:catalogue.url,catalogue:{level:"catalogue-metadata"}},
]};
const fastText="短答已经就绪。";
const longLead="追问首段已经就绪。";
const longText=longLead+"〔1〕〔2〕\n\n"+Array.from({length:45},(_,i)=>`第 ${i+1} 段用于验证长答的首段及滚动位置。`).join("\n\n");
const runs=[];
const steps=["preparing-model","discovery-wait","source-read-wait","finalizing-answer"];
const labels=["正在准备或等待模型答复","等待资料发现","等待读取资料","正在整理答复"];

function json(res,value,status=200){
  res.writeHead(status,{"Content-Type":"application/json"});
  res.end(JSON.stringify(value));
}
const cacheDir=await mkdtemp(join(tmpdir(),"oneearth-workbench-vite-"));
const vite=await createServer({cacheDir,server:{host:"127.0.0.1",port:0},plugins:[{
  name:"workbench-offline-chat",
  configureServer(server){
    server.middlewares.use(async (req,res,next)=>{
      if(!req.url?.startsWith("/api/"))return next();
      if(req.url==="/api/settings/chat-home")return json(res,{questions:[],revision:"a".repeat(64)});
      if(req.method!=="POST" || req.url!=="/api/ag-ui")return json(res,{},404);
      let body="";
      for await(const chunk of req)body+=chunk;
      const {runId,threadId}=nativeChatSubmission({method:()=>req.method,
        url:()=>`http://127.0.0.1${req.url}`,postDataJSON:()=>JSON.parse(body)});
      res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache"});
      const push=event=>res.write("data: "+JSON.stringify(EventSchema.parse(event))+"\n\n");
      let step;
      const closeStep=()=>{if(step)push({type:"STEP_FINISHED",stepName:step});};
      const phase=nextStep=>{closeStep();step=nextStep;push({type:"STEP_STARTED",stepName:step});};
      const research=revision=>push({type:"STATE_SNAPSHOT",snapshot:{oneearth:{researchProgress:{version:1,runId,revision,
        actions:[{id:"fixture-read",order:1,area:"reading",status:revision===1?"running":"partial",...(revision>1?{count:1}:{})}]}}}});
      const finish=(response,holdDraft=false)=>{
        closeStep();
        push({type:"TEXT_MESSAGE_START",messageId:runId,role:"assistant"});
        push({type:"TEXT_MESSAGE_CONTENT",messageId:runId,delta:response.message});
        const terminal=()=>{
          push({type:"TEXT_MESSAGE_END",messageId:runId});
          push({type:"RUN_FINISHED",runId,threadId,result:{oneearth:{version:1,messageId:runId,response}}});
          res.end();
        };
        if(holdDraft)return terminal;
        terminal();
      };
      push({type:"RUN_STARTED",runId,threadId,protocolVersion:"1.0"});
      runs.push({phase,research,finish});
      if(runs.length===1)finish({message:fastText});
    });
  },
}]});
await vite.listen();
const origin=new URL(vite.resolvedUrls.local[0]).origin;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    args:["--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1360,height:820}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  // The app and the fixture have one loopback origin. All other requests are blocked.
  await page.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
  await page.goto(origin+"/?view=chat");
  const submit=async question=>{
    await page.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).fill(question);
    const start=performance.now();
    await page.getByRole("button",{name:"发送消息",exact:true}).click();
    return start;
  };
  const first=page.locator(".message.assistant").first();
  const latest=page.locator(".message.assistant").last();
  const status=page.locator("[data-chat-progress-status]");
  const viewport=page.locator(".chat-scroll");
  const jump=page.getByRole("button",{name:"回到最新位置"});
  const waitForBottom=()=>page.waitForFunction(()=>{
    const scroll=document.querySelector(".chat-scroll");
    return scroll && scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<=2;
  });
  async function inView(selector){
    await page.waitForFunction(sel=>{
      const r=document.querySelector(sel)?.getBoundingClientRect();
      const scroll=document.querySelector(".chat-scroll")?.getBoundingClientRect();
      return r && scroll && r.top>=scroll.top && r.top+20<=scroll.bottom;
    },selector);
  }
  const fastStart=await submit("普通短答");
  await first.getByText(fastText,{exact:true}).waitFor();
  await inView(".message.assistant [data-answer-start]");
  const fastVisible=Math.round(performance.now()-fastStart);
  const longStart=await submit("长答、取证与部分失败");
  await status.getByText("已受理，正在准备",{exact:true}).waitFor();
  const firstStatus=Math.round(performance.now()-longStart);
  const [run]=runs.slice(1);
  for(const [i,step] of steps.entries()){
    run.phase(step);
    if(i===2)run.research(1);
    await status.getByText(labels[i],{exact:true}).waitFor();
    await inView("[data-chat-progress-status]");
    if(i===2){
      await delay(300);
      assert.equal(await page.locator(".chat-stream-draft").count(),0);
      assert.equal(await status.innerText(),labels[i]);
    }
    if(i===3){
      run.research(2);
      await page.locator("[data-action-id='fixture-read'][data-status='partial']").waitFor();
    }
  }
  const finish=run.finish({message:longText,answerNotes:notes,workspaceDiscoveries:[batch]},true);
  await page.locator(".chat-stream-draft").waitFor();
  const firstDraft=Math.round(performance.now()-longStart);
  await inView(".chat-stream-draft");
  const firstVisible=Math.round(performance.now()-longStart);
  await viewport.hover();
  await page.mouse.wheel(0,-850);
  await jump.waitFor();
  await page.waitForFunction(()=>document.querySelector(".chat-scroll")?.scrollTop===0);
  const earlierTop=await viewport.evaluate(el=>el.scrollTop);
  finish();
  await latest.getByText(longLead,{exact:false}).first().waitFor();
  const terminal=Math.round(performance.now()-longStart);
  assert.equal(await viewport.evaluate(el=>el.scrollTop),earlierTop);
  await jump.click();
  await waitForBottom();
  const lastParagraph=latest.getByText("第 45 段用于验证长答的首段及滚动位置。",{exact:true});
  assert.ok(await lastParagraph.evaluate(node=>{
    const paragraph=node.getBoundingClientRect(),scroll=node.closest(".chat-scroll").getBoundingClientRect();
    return paragraph.top>=scroll.top&&paragraph.bottom<=scroll.bottom;
  }));
  assert.equal(await jump.count(),0);
  await viewport.hover();
  await page.mouse.wheel(0,-850);
  await jump.waitFor();
  await viewport.press("End");
  await jump.waitFor({state:"hidden"});
  await waitForBottom();
  await page.setViewportSize({width:1260,height:700});
  await waitForBottom();
  const inspectSources=async()=>{
    await page.locator(".composer-sources").click();
    const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据"});
    await drawer.getByRole("button",{name:"网页来源 2"}).click();
    assert.match(await drawer.locator("[data-evidence-level='saved-read']").innerText(),/已读 PDF 原文摘录/);
    assert.equal(await drawer.getByRole("button",{name:"查看已保存依据"}).count(),1);
    assert.match(await drawer.locator("[data-evidence-level='catalogue']").innerText(),/目录元数据 · 未保存原文摘录/);
    assert.equal(await drawer.locator("[data-evidence-level='catalogue']").getByRole("button",{name:"查看已保存依据"}).count(),0);
    await drawer.getByRole("button",{name:"关闭来源与依据"}).click();
  };
  await inspectSources();
  await page.reload();
  await latest.getByText(longLead,{exact:false}).first().waitFor();
  await inView(".message.assistant:last-child [data-answer-start]");
  await inspectSources();
  assert.deepEqual(errors,[]);
  assert.equal(runs.length,2);

  const mapPage=await browser.newPage({viewport:{width:1024,height:660}});
  mapPage.setDefaultTimeout(8000);
  await mapPage.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
  await mapPage.goto(origin+"/?view=chat");
  const mapTools=mapPage.locator(".earth-side-controls");
  const checkMapControls=async()=>{
    await mapPage.locator(".earth-view .globe-timeline").waitFor();
    await mapPage.waitForFunction(()=>{
      const tools=document.querySelector(".earth-side-controls");
      const footer=document.querySelector(".earth-view .map-footer");
      if(!tools||!footer||footer.getBoundingClientRect().top-tools.getBoundingClientRect().bottom<7)return false;
      return [...tools.querySelectorAll("button:not(:disabled)")].every(button=>{
        const {left,top,width,height}=button.getBoundingClientRect();
        return [.15,.5,.85].every(y=>button.contains(document.elementFromPoint(left+width/2,top+height*y)));
      });
    });
    await mapTools.getByRole("button",{name:"缩小地球"}).click({trial:true});
  };
  const chatToggle=mapTools.getByRole("button",{name:"收起 Chat",exact:true});
  const openChat=mapTools.getByRole("button",{name:"打开 Chat",exact:true});
  const boundaryToggle=mapPage.locator(".chat-boundary-toggle");
  const resize=mapPage.getByRole("separator",{name:"调整 Chat 宽度"});
  await checkMapControls();
  await resize.waitFor();
  const widthBefore=Number(await resize.getAttribute("aria-valuenow"));
  await resize.press("ArrowRight");
  assert.ok(Number(await resize.getAttribute("aria-valuenow"))<widthBefore);
  assert.equal(await boundaryToggle.count(),0);
  await chatToggle.click();
  await openChat.waitFor();
  assert.equal(await boundaryToggle.count(),0);
  await checkMapControls();
  await mapPage.setViewportSize({width:320,height:568});
  await checkMapControls();
  await openChat.click();
  await chatToggle.waitFor();
  assert.equal(await boundaryToggle.count(),0);
  await chatToggle.click();
  await openChat.waitFor();

  await mapPage.setViewportSize({width:1024,height:660});
  for(const view of ["discover","cases"]){
    await mapPage.goto(origin+"/?view="+view);
    await mapPage.locator(view==="discover"?".discover-view":".cases-view").waitFor();
    assert.equal(await mapTools.count(),0);
    await boundaryToggle.waitFor();
    if(await boundaryToggle.getAttribute("aria-expanded")==="true")await boundaryToggle.click();
    await mapPage.getByRole("button",{name:"打开 Chat",exact:true}).waitFor();
    await boundaryToggle.click();
    await mapPage.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).waitFor();
    assert.equal(await boundaryToggle.getAttribute("aria-expanded"),"true");
    await boundaryToggle.click();
  }
  await mapPage.close();

  console.log(JSON.stringify({fixture:"offline",timingsMs:{fastVisible,firstStatus,firstDraft,firstVisible,terminal},
    phases:steps,checks:["first paragraph visible", "older scroll retained", "return reaches bottom", "bottom survives resize", "manual scroll reaches bottom", "partial read", "source groups", "reload", "timeline and map tools stay clickable", "contextual Chat entry and keyboard width adjustment"]},null,2));
}finally{
  await browser?.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
