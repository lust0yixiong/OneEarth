import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {createServer} from "vite";
import {nativeChatFixture} from "./native-chat-fixture.mjs";
import {nativeChatSubmission} from "./read-native-chat.mjs";

const settingsOnly=process.argv.includes("--settings-only");
const composerOnly=process.argv.includes("--composer-only");
const catalogueOnly=process.argv.includes("--catalogue-only")||composerOnly;
const engine=process.env.ONEEARTH_BROWSER??"chromium";
const deployedOrigin=process.env.ONEEARTH_BROWSER_TEST_ORIGIN
  ? new URL(process.env.ONEEARTH_BROWSER_TEST_ORIGIN).origin : undefined;
assert.ok(!settingsOnly||!catalogueOnly);
assert.ok(engine==="chromium"||engine==="webkit"&&catalogueOnly);
assert.ok(!deployedOrigin||catalogueOnly,"Deployed-origin tests must use the local catalogue and Chat fixtures");
const id="haina:99100327",version="release-2026-04-original";
const haina={
  kind:"web",title:"归档登记中的模拟河道测量清册",referenceType:"data",
  url:"https://cn.zero2x.org/data-hub/portal/dataset?id=99100327&lang=zh",
};
const paper={kind:"asset",id:"earthnano:"+"5".repeat(64),title:"独立文献目录记录",source:"EarthNano",sourceChannel:"assertion"};
const indexedPaper={kind:"paper",id:"earthnano:"+"8".repeat(64),title:"未记录外链的文献索引",source:"EarthNano",
  catalogue:{level:"literature-index",studyVariables:"Canopy height"}};
const dataCite={kind:"web",title:"外部 DOI 登记元数据",url:"https://doi.org/10.1000/source-fixture",referenceType:"data"};
const readWeb={kind:"web",title:"标准机构的网页原段",url:"https://example.invalid/standard"};
const excerpt="模拟登记说明：原登记只列河道位置和工期，不含原始测量值。";
const hainaHit={title:haina.title,url:haina.url,snippet:excerpt,stage:"search-snippet",referenceType:"data"};
const doiHit={title:dataCite.title,url:dataCite.url,doi:"10.1000/source-fixture",snippet:"公开 DOI 登记。",stage:"search-snippet"};
const webHit={title:readWeb.title,url:readWeb.url,snippet:"标准原段。",stage:"page-excerpt",pageExcerpt:"标准机构已经公布一段说明。"};
const batch={
  operationId:randomUUID(),batchId:randomUUID(),query:"核对海纳原目录版本",complete:true,receiptVersion:1,
  channels:[{source:"海纳专区检索",status:"done",count:1}],
  items:[{kind:"dataset",id,title:haina.title,source:"海纳",url:haina.url,catalogue:{
    level:"catalogue-metadata",version,access:"restricted",description:excerpt,reportedYears:[2019,2023],
  }}],
};
const questions=[
  "用本轮可信海纳目录与其余不同来源给出线索。",
  "这一轮相同入口只有网络查找线索，不使用其他轮的回执。",
];
const replyText=["原登记批次和其他来源均已保存。","本轮只有同址网页线索。"];
function fixedReply(index){
  const source=index===0?{...haina,catalogueOrigin:{operationId:batch.operationId,batchId:batch.batchId,itemId:id}}:haina;
  return {
    message:replyText[index]+"〔1〕\n\n登记入口：["+haina.title+"]("+haina.url+")。\n\n另有三项原始出处。〔2〕〔3〕〔4〕",
    answerNotes:{references:[source,paper,dataCite,readWeb],sources:[],webSources:[hainaHit,doiHit,webHit],
      searches:[{engine:"DataCite",query:"公开 DOI 登记",status:"done",hits:[doiHit]}],
      limitation:"目录只说明产品，后续需要查原文件。",followUp:"",reviewed:4,elapsedMs:5,executor:"固定浏览器夹具"},
    ...(index===0?{workspaceDiscoveries:[batch]}:{}),
  };
}

const lanHost="oneearth-lan.invalid";
const modelId={modelServiceId:"deepseek",modelId:"deepseek-flash"};
const modelCatalog={
  executors:[{id:"oneearth",label:"OneEarth 内置执行器",availability:{state:"available"}}],
  models:[{...modelId,serviceLabel:"浏览器验收部署预设"}],
  profiles:[{id:"flash-structured",label:"OneEarth 内置执行器",selection:{executorId:"oneearth",...modelId},
    config:{executor:"codex",provider:"deepseek",model:modelId.modelId,adapterId:"flash-structured"},
    adapter:{id:"flash-structured",revision:"flash-structured.v3"},availability:{state:"available"},
    capabilities:["find_materials"],inputKinds:["query"],recoveryMode:"application-checkpoint-only",
    stopMode:"abort-http",usageSource:"provider-response",
  }],
};
const personalProfile={id:"user-"+"a".repeat(32),label:"样例个人连接",modelId:"browser-test",baseUrl:"https://model-fixture.invalid/v1",
  protocol:"responses",hasKey:true};
const cacheDir=deployedOrigin?undefined:await mkdtemp(join(tmpdir(),"oneearth-inspector-lan-vite-"));
const vite=cacheDir?await createServer({cacheDir,server:{host:"127.0.0.1",port:0,allowedHosts:[lanHost],hmr:false}}):undefined;
let browser;
const errors=[],records=new Map(),archiveReads=[],fixtureReplies=new Map();
const modelWrites=[],publisherNavigations=[];
const paperDetailReads=[];
const doiNavigation=new Map([["https://doi.org/10.1000/dataset",[200,"已打开数据集 DOI 来源"]],
  ["https://doi.org/10.1000/known%233",[200,"已打开论文 DOI 来源"]],
  ["https://doi.org/10.1000/unavailable",[404,"DOI 暂无可用入口"]]]);
const doiReads=[],doiPreviewChecks=[];
let submissions=0,popups=0,external=0,materialReads=[],permitPublisher=false;
try{
  await vite?.listen();
  const origin=deployedOrigin??new URL(vite.resolvedUrls.local[0]).origin;
  const port=new URL(origin).port;
  const lanOrigin="http://"+lanHost+":"+port;
  browser=engine==="webkit"?await webkit.launch({headless:true}):await chromium.launch({
    executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless:true,args:["--enable-unsafe-swiftshader","--no-proxy-server",
      "--host-resolver-rules=MAP "+lanHost+" 127.0.0.1"],
  });
  async function open(address=origin,viewport={width:1420,height:956}){
    // A new context has no prior IndexedDB, localStorage or in-memory Haina registry.
    const page=await browser.newPage({viewport});
    page.setDefaultTimeout(10000);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("popup",()=>popups++);
    await page.context().route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==address){
        const landing=doiNavigation.get(url.href);
        if(landing&&req.isNavigationRequest()){
          doiReads.push(url.href);
          assert.equal(req.headers().referer,undefined);
          return route.fulfill({status:landing[0],contentType:"text/html; charset=utf-8",body:"<!doctype html><h1>"+landing[1]+"</h1>"});
        }
        if(permitPublisher&&url.href===haina.url&&req.isNavigationRequest()){
          publisherNavigations.push(url.href);
          return route.fulfill({contentType:"text/html; charset=utf-8",body:"<!doctype html><h1>已拦截的发布方校验页</h1>"});
        }
        external++;
        return route.abort();
      }
      const json=(value,status=200)=>route.fulfill({status,json:value});
      if(url.pathname==="/api/auth/session" && req.method()==="GET")return json({enabled:false,principal:null});
      if(url.pathname==="/api/settings/chat-home")return json({questions:[],revision:"a".repeat(64)});
      if(decodeURIComponent(url.pathname)==="/api/paper-records/"+indexedPaper.id+"/evidence"){
        assert.equal(req.method(),"GET");
        paperDetailReads.push(indexedPaper.id);
        return json({datasetDoi:"10.1000/dataset",dataset:{title:indexedPaper.title},papers:[
          {title:"按原条目编号展开的论文",paperId:"fixture-paper",datasetId:"fixture-dataset",doi:"10.1000/known#3",abstract:"库内论文摘要",quotes:[]},
          {title:"DOI 暂无可用入口的论文",paperId:"fixture-unavailable",datasetId:"fixture-dataset",doi:"10.1000/unavailable",abstract:"库内摘要仍可查看",quotes:[]},
          {title:"无 DOI 的论文",paperId:"fixture-no-doi",datasetId:"fixture-dataset",abstract:"无 DOI 时仍提供摘要",quotes:[]},
        ]});
      }
      if(url.pathname==="/api/runtime/executors")return json(modelCatalog);
      if(url.pathname.startsWith("/api/runtime/model-profiles/")||/^\/api\/models\/(service|test)(?:\/|$)/u.test(url.pathname)){
        modelWrites.push({method:req.method(),path:url.pathname});
        return json({},403);
      }
      if(url.pathname==="/api/ag-ui"){
        const input=nativeChatSubmission(req),last=input.messages.at(-1);
        const index=questions.indexOf(last.content);
        const reply=fixtureReplies.get(last.content)??(index>=0?fixedReply(index):undefined),now=Date.now();
        assert.ok(reply,"only explicit fixed prompts are accepted");
        submissions++;
        records.set(input.runId,{id:input.runId,conversationId:input.threadId,turnId:last.id,question:last.content,
          created:now,updated:now+1,result:reply});
        return nativeChatFixture(route,{response:reply});
      }
      const taskPath=/^\/api\/tasks\/([^/]+)(\/record)?$/u.exec(url.pathname);
      if(taskPath){
        assert.equal(req.method(),"GET");
        const record=records.get(taskPath[1]);
        if(!record)return json({},404);
        if(taskPath[2]){archiveReads.push(record.id);return json(record);}
        return json({id:record.id,conversationId:record.conversationId,turnId:record.turnId,
          created:record.created,updated:record.updated,status:"complete"});
      }
      if(url.pathname.startsWith("/api/")){
        // Link-disposition preflights may run in the background; they supply
        // no material. Neither a live directory nor a web reader is available.
        if(url.pathname==="/api/source-preview/check"){
          const target=req.postDataJSON()?.url;
          if(doiNavigation.has(target))doiPreviewChecks.push(target);
          return json({disposition:"external"});
        }
        if(url.pathname.startsWith("/api/source-preview")||url.pathname.includes("/haina"))materialReads.push(url.pathname);
        return json({},404);
      }
      return ["GET","HEAD"].includes(req.method()) ? route.continue() : route.abort();
    });
    return page;
  }
  async function focusReturns(page,control){
    const element=await control.elementHandle();
    assert.ok(element);
    await page.waitForFunction(target=>document.activeElement===target,element,{timeout:4000});
    await element.dispose();
  }

  async function requirePointerTarget(locator){
    const visible=await locator.evaluate(node=>{
      const rect=node.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return !!hit&&(hit===node||node.contains(hit));
    });
    assert.equal(visible,true,"the preview is rendered in the foreground and reachable by a pointer");
  }

  async function checkPointerDrawer(){
    const receipt=structuredClone(batch);
    receipt.items=Array.from({length:13},(_,index)=>{
      const item=batch.items[0],suffix=99100327+index;
      return {...item,id:"haina:"+suffix,title:item.title+" "+(index+1),
        url:"https://cn.zero2x.org/data-hub/portal/dataset?id="+suffix+"&lang=zh"};
    });
    const references=receipt.items.map(item=>({kind:"web",title:item.title,url:item.url,referenceType:"data",
      catalogueOrigin:{operationId:batch.operationId,batchId:batch.batchId,itemId:item.id}}));
    receipt.items.push(indexedPaper);
    const runId=randomUUID(),time=Date.now(),result=fixedReply(0);
    result.message="原目录记录。"+references.map((_,index)=>"〔"+(index+1)+"〕").join("");
    result.answerNotes.references=references;
    result.workspaceDiscoveries=[receipt];
    records.set(runId,{id:runId,conversationId:randomUUID(),turnId:randomUUID(),question:questions[0],
      created:time,updated:time,result});
    try{
      for(const viewport of [{width:1420,height:640},{width:390,height:844},{width:390,height:600}]){
        const page=await open(origin,viewport);
        try{
          await page.goto(origin+"/?research="+runId);
          const opener=page.locator("#message-"+runId).locator(".oe-sources-all");
          // Pause the actual entrance transition to cover clicks while the scroll
          // pane still has a transform and forms a fixed-position containing block.
          await page.evaluate(()=>document.addEventListener("animationstart",event=>{
            if(event.animationName!=="source-page-in")return;
            const animation=event.target.getAnimations().find(entry=>entry.animationName==="source-page-in");
            if(animation){animation.pause();animation.currentTime=48;}
          }));
          await opener.click();
          const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据"});
          await drawer.evaluate(node=>{
            node.dataset.openChanges="0";
            const observer=new MutationObserver(records=>{
              node.dataset.openChanges=String(Number(node.dataset.openChanges)+records.length);
            });
            observer.observe(node,{attributes:true,attributeFilter:["open"]});
          });
          const keepSourceView=async()=>{
            assert.equal(await drawer.evaluate(node=>node.matches(":modal")),true);
            assert.equal(await drawer.getAttribute("data-open-changes"),"0","opening and closing preview keeps the same sources dialog open");
          };
          const filter=drawer.getByRole("searchbox",{name:"查找来源",exact:true});
          await filter.fill(receipt.items[0].title.replace(/ 1$/u,""));
          const cards=drawer.locator(".oe-source-card");
          assert.equal(await cards.count(),13);
          const card=viewport.width>600?cards.first():cards.last();
          const pane=drawer.locator(".oe-source-drawer");
          await pane.evaluate(node=>{
            const animation=node.getAnimations().find(entry=>entry.animationName==="source-page-in");
            if(!animation)throw Error("source drawer entrance was missed");
            animation.pause();animation.currentTime=48;
          });
          await card.scrollIntoViewIfNeeded();
          const list=drawer.locator(".source-drawer-results");
          const scroll=await list.evaluate(node=>node.scrollTop);
          const short=viewport.height<=640&&viewport.width<=820;
          if(short)assert.ok(scroll>0);
          await card.click();
          await keepSourceView();
          assert.equal(await pane.isVisible(),viewport.width>900);
          const dock=drawer.locator(".workbench-preview");
          const inspector=dock.getByRole("region",{name:"数据速览",exact:true});
          await inspector.waitFor();
          if(!short)await requirePointerTarget(inspector.getByRole("heading"));
          assert.equal(await dock.getByRole("region",{name:"数据速览",exact:true}).count(),1);
          assert.equal(await page.locator("#chat-question-input").evaluate(input=>{
            input.focus();
            return document.activeElement===input;
          }),false,"the background Chat cannot take focus while sources are open");
          const openRecord=inspector.getByRole("button",{name:"预览原目录记录",exact:true});
          await openRecord.scrollIntoViewIfNeeded();
          await requirePointerTarget(openRecord);
          await openRecord.click();
          const reader=dock.getByLabel("原始证据预览",{exact:true});
          if(short)await reader.getByRole("button",{name:"展开完整内容",exact:true}).click();
          await reader.getByRole("heading").waitFor();
          await requirePointerTarget(reader.getByRole("heading"));
          if(!short){
            await reader.getByRole("button",{name:"放大预览",exact:true}).click();
            await requirePointerTarget(reader.getByRole("heading"));
          }
          await reader.getByRole("button",{name:"关闭预览",exact:true}).click();
          await keepSourceView();
          await inspector.waitFor();
          await inspector.getByRole("button",{name:"关闭数据速览",exact:true}).click();
          await focusReturns(page,card);
          await keepSourceView();
          assert.equal(await filter.inputValue(),receipt.items[0].title.replace(/ 1$/u,""));
          assert.equal(await list.evaluate(node=>node.scrollTop),scroll);
          assert.equal(await drawer.isVisible(),true);
          const reads=paperDetailReads.length;
          await filter.fill("");
          await drawer.getByRole("button",{name:"文献依据 1",exact:true}).click();
          await filter.fill(indexedPaper.title);
          const literature=drawer.locator(".oe-network-dataset").filter({hasText:indexedPaper.title});
          assert.equal(await literature.getAttribute("data-citation-number"),null);
          assert.equal(await literature.locator(".oe-publisher-link").count(),0);
          await literature.getByRole("button",{name:"打开本轮文献索引："+indexedPaper.title}).click();
          if(short)await reader.getByRole("button",{name:"展开完整内容",exact:true}).click();
          await reader.getByRole("heading",{name:indexedPaper.title,exact:true}).waitFor();
          await reader.getByRole("row").filter({hasText:"索引记录的变量"}).getByText("Canopy height").waitFor();
          await requirePointerTarget(reader.getByRole("heading",{name:indexedPaper.title,exact:true}));
          await keepSourceView();
          assert.equal(paperDetailReads.length,reads);
          await reader.getByRole("button",{name:"关闭预览",exact:true}).click();
          await keepSourceView();
          assert.equal(await filter.inputValue(),indexedPaper.title);
          assert.equal(await drawer.getByRole("button",{name:"文献依据 1",exact:true}).getAttribute("aria-pressed"),"true");
          await literature.locator("summary").click();
          await literature.getByRole("heading",{name:"按原条目编号展开的论文"}).waitFor();
          assert.equal(paperDetailReads.length,reads+1);
          const links=literature.getByRole("link",{name:/^通过 DOI /u});
          const urls=[...doiNavigation.keys()];
          assert.deepEqual(await links.evaluateAll(elements=>elements.map(link=>link.href)),urls);
          assert.equal(await links.evaluateAll(elements=>elements.every(link=>link.hasAttribute("data-external"))),true);
          assert.equal(await literature.getByText("无 DOI 时仍提供摘要",{exact:true}).isVisible(),true);
          const previousReads=doiReads.length;
          if(viewport.width>600&&engine==="chromium"){
            assert.equal(previousReads,0,"expanding paper details does not contact the resolver");
            for(const [index,[url,[,expected]]] of [...doiNavigation].entries()){
              const [tab]=await Promise.all([page.waitForEvent("popup"),links.nth(index).click()]);
              try{
                await tab.getByRole("heading",{name:expected,exact:true}).waitFor();
                assert.equal(tab.url(),url);
              }finally{await tab.close();}
            }
            assert.deepEqual(doiReads,urls);
            assert.equal(await literature.getByText("库内摘要仍可查看",{exact:true}).isVisible(),true);
            assert.equal(await drawer.isVisible(),true);
          }else assert.equal(doiReads.length,previousReads);
          if(viewport.width>600){
            await literature.getByRole("button",{name:"打开本轮文献索引："+indexedPaper.title}).click();
            await reader.getByRole("heading",{name:indexedPaper.title,exact:true}).waitFor();
            await page.keyboard.press("Escape");
            await reader.waitFor({state:"detached"});
            await keepSourceView();
            await drawer.getByRole("button",{name:"继续对话",exact:true}).click();
            const global=page.locator(".workbench-preview").getByLabel("数据速览",{exact:true});
            await page.locator("#message-"+runId+" .answer-citation").first().click();
            const firstTitle=receipt.items[0].title;
            await global.getByRole("heading",{name:firstTitle,exact:true}).waitFor();
            await global.getByRole("button",{name:"预览原目录记录",exact:true}).click();
            const originalReader=page.locator(".workbench-preview").getByLabel("原始证据预览",{exact:true});
            await originalReader.getByRole("heading",{name:firstTitle,exact:true}).waitFor();
            await opener.click();
            await page.keyboard.press("Escape");
            assert.equal(await drawer.count(),0);
            await originalReader.getByRole("heading",{name:firstTitle,exact:true}).waitFor();
            await originalReader.getByRole("button",{name:"关闭预览",exact:true}).click();
            await opener.click();
            await drawer.locator(".oe-source-card").nth(1).click();
            await global.getByRole("heading",{name:receipt.items[1].title,exact:true}).waitFor();
            await global.getByRole("button",{name:"返回来源列表",exact:true}).click();
            await drawer.getByRole("button",{name:"继续对话",exact:true}).click();
            await global.getByRole("heading",{name:firstTitle,exact:true}).waitFor();
            assert.equal(await drawer.count(),0);
          }
        }finally{await page.close();}
      }
    }finally{records.delete(runId);}
  }

  async function checkEmptyWebStatuses(){
    const statuses=[["not_requested","未查询"],["failed","失败"],["done","成功，零命中"]];
    for(const [expected,includeWebCard] of [[statuses,false],[[...statuses].reverse(),true]]){
      const question=includeWebCard?"同时核对并行检索和一条网页依据。":"核对所有渠道均无可引用结果的情况。";
      const result=fixedReply(0);
      result.message=includeWebCard?"取得一条网页依据。〔1〕":"没有可引用的结果。";
      result.answerNotes.references=includeWebCard?[readWeb]:[];
      result.answerNotes.webSources=includeWebCard?[webHit]:[];
      result.answerNotes.searches=[];
      result.workspaceDiscoveries=expected.map(([status])=>{
        const operationId=randomUUID();
        return {operationId,batchId:operationId,query:"固定检索 "+status,complete:status==="done",receiptVersion:1,items:[],
          channels:[{source:"网络检索",status,count:0}]};
      });
      fixtureReplies.set(question,result);
      const page=await open();
      try{
        await page.goto(origin+"/?view=chat");
        await page.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).fill(question);
        await page.getByRole("button",{name:"发送消息",exact:true}).click();
        const footer=page.locator(".oe-sources-all");
        await footer.waitFor();
        const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据"});
        for(const opener of [footer,page.locator(".composer-sources")]){
          await opener.click();
          await drawer.getByRole("button",{name:"网页来源 "+(includeWebCard?1:0),exact:true}).click();
          assert.deepEqual(await drawer.locator("[data-channel-status]").evaluateAll(rows=>rows.map(row=>row.dataset.channelStatus)),
            expected.map(([status])=>status));
          for(const [,label] of expected)
            await drawer.getByText("网络检索 · "+label,{exact:true}).waitFor();
          if(includeWebCard)await drawer.getByText(readWeb.title,{exact:true}).waitFor();
          await drawer.getByRole("button",{name:"继续对话",exact:true}).click();
        }
      }finally{await page.close();fixtureReplies.delete(question);}
    }
  }

  async function checkComposerContext(){
    for(const [width,height,hasScope] of [[1440,900,true],[390,844,true],[360,600,true],[390,844,false]]){
      const question=hasScope?"为大兴安岭2020—2023年的研究核对资料。":"说明资料版本的记录方式。";
      const result=fixedReply(0);
      if(hasScope)result.researchIntent={purpose:"核对资料",task:"地表观测",region:"大兴安岭",time:"2020—2023年",months:[]};
      fixtureReplies.set(question,result);
      const page=await open(origin,{width,height});
      try{
        await page.goto(origin+"/?view=chat");
        await page.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).fill(question);
        await page.getByRole("button",{name:"发送消息",exact:true}).click();
        const composer=page.locator(".chat-composer-frame");
        const entry=composer.getByRole("button",{name:/本轮来源与依据/u}),scope=composer.getByRole("group",{name:"对话研究条件",exact:true});
        await entry.waitFor().catch(async error=>{
          const present=await page.locator(".chat-panel").count();
          throw new Error(`Composer sources unavailable at ${width}×${height}, scope=${hasScope}, Chat panels=${present}`,{cause:error});
        });
        assert.equal(await scope.count(),Number(hasScope));
        assert.equal(await page.getByRole("button",{name:"查看本会话操作记录",exact:true}).count(),0);
        if(hasScope)assert.match(await scope.innerText(),/大兴安岭\s*·\s*2020—2023年/u);
        const header=page.locator(".workbench-chat-heading");
        assert.equal(await header.getByRole("button",{name:/大兴安岭|当前会话/u}).count(),0);
        const history=header.getByRole("button",{name:"历史会话",exact:true});
        await history.click();
        await page.getByRole("region",{name:"历史会话列表",exact:true})
          .getByRole("button",{name:"关闭历史会话",exact:true}).click();
        await focusReturns(page,history);
        const geometry=await composer.evaluate(node=>{
          const rect=selector=>node.querySelector(selector)?.getBoundingClientRect().toJSON();
          return {frame:node.getBoundingClientRect().toJSON(),bar:rect(".composer-context-bar"),input:rect(".chat-composer-input"),
            scope:rect(".workbench-composer-scope"),entry:rect(".composer-sources")};
        });
        assert.ok(geometry.entry.top>=geometry.input.bottom && geometry.entry.bottom<=height);
        assert.ok(geometry.entry.left>=geometry.frame.left && geometry.entry.right<=geometry.frame.right && geometry.frame.right-geometry.entry.right<16);
        assert.ok(geometry.input.top>=0 && geometry.input.bottom<=height);
        assert.equal(Boolean(geometry.bar),hasScope);
        if(geometry.scope){
          assert.ok(geometry.bar.bottom<=geometry.input.top && geometry.scope.bottom<=geometry.input.top);
          assert.equal(geometry.bar.left,geometry.input.left);
          assert.equal(geometry.bar.right,geometry.input.right);
          assert.ok(geometry.scope.left>=geometry.bar.left && geometry.scope.right<=geometry.bar.right);
        }
        const output=process.env.ONEEARTH_COMPOSER_SCREENSHOTS;
        if(output&&engine==="chromium")await composer.screenshot({path:join(output,`composer-${width}x${height}-${hasScope?"scope":"empty"}.png`)});
        await entry.click();
        const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据",exact:true});
        await drawer.getByRole("button",{name:"继续对话",exact:true}).click();
        await focusReturns(page,entry);
        if(hasScope && height>=844)await checkChatWindows(page,width);
      }finally{await page.close();fixtureReplies.delete(question);}
    }
  }

  async function checkChatWindows(page,width){
    const toggle=page.getByRole("button",{name:"资料预览",exact:true});
    const dock=page.locator("#workbench-preview"), chat=page.locator("#oneearth-chat-panel");
    const input=page.getByRole("textbox",{name:"向 OneEarth 提问",exact:true});
    assert.equal(await toggle.count(),0,"no empty preview control");
    assert.equal(await dock.isVisible(),false);
    const card=page.locator(".answer-citation").first();
    await card.click();
    await dock.getByRole("button",{name:"预览原目录记录",exact:true}).click();
    const reader=dock.getByLabel("原始证据预览",{exact:true});
    await reader.getByRole("heading",{name:haina.title,exact:true}).waitFor();
    const textTab=reader.getByRole("button",{name:"文字片段",exact:true});
    await textTab.click();
    assert.equal(await dock.isVisible(),true);
    assert.equal(await textTab.getAttribute("aria-pressed"),"true");
    const existingReader=await reader.elementHandle();
    await toggle.click();
    await dock.waitFor({state:"hidden"});
    assert.equal(await existingReader.evaluate(node=>node.isConnected),true);
    await toggle.click();
    await reader.waitFor();
    assert.equal(await textTab.getAttribute("aria-pressed"),"true","showing the preview restores the selected content tab");
    await existingReader.dispose();

    await input.fill("保留这段追问草稿");
    if(width>900)await page.getByRole("separator",{name:"调整研究视图宽度",exact:true}).press("ArrowLeft");
    const original=await chat.boundingBox();
    await page.getByRole("button",{name:"放大对话视图",exact:true}).click();
    const leave=page.getByRole("button",{name:"恢复研究视图",exact:true});
    await leave.waitFor();
    const expanded=await chat.boundingBox(),side=await dock.isVisible();
    assert.ok(width>900 ? expanded.width>original.width : expanded.height>original.height);
    assert.equal(side,false,"maximizing conversation preserves preview without covering the conversation");
    assert.equal(await input.inputValue(),"保留这段追问草稿");
    const output=process.env.ONEEARTH_COMPOSER_SCREENSHOTS;
    if(output&&engine==="chromium")await page.screenshot({path:join(output,`chat-expanded-${width}.png`)});
    await leave.click();
    const restored=await chat.boundingBox();
    for(const key of ["x","y","width","height"])assert.ok(Math.abs(restored[key]-original[key])<2,`Chat restores ${key}`);
    assert.equal(await dock.isVisible(),true);
    assert.equal(await textTab.getAttribute("aria-pressed"),"true");
  }

  async function checkSavedCatalogue(page,trigger,fieldsPresent,{publisher=false,escape=false}={}){
    const inspector=page.getByLabel("数据速览",{exact:true});
    const preview=page.getByLabel("原始证据预览",{exact:true});
    await trigger.focus();
    await trigger.press("Enter");
    await inspector.getByRole("heading",{name:haina.title,exact:true}).waitFor({timeout:5000});
    assert.equal(await preview.count(),0,"opening an entry must stop at the first-stage inspector");
    const openOriginal=inspector.getByRole("button",{name:"预览原目录记录",exact:true});
    await openOriginal.waitFor();
    if(publisher){
      const link=inspector.locator('a[href="'+haina.url+'"]');
      assert.equal(await link.count(),1);
      assert.equal(await link.getAttribute("target"),"_blank");
      permitPublisher=true;
      const [popup]=await Promise.all([page.waitForEvent("popup"),link.click()]);
      try{
        await popup.getByRole("heading",{name:"已拦截的发布方校验页"}).waitFor({timeout:5000});
        assert.equal(popup.url(),haina.url);
        assert.equal(await popup.evaluate(()=>window.opener===null),true);
      }finally{await popup.close();permitPublisher=false;}
      assert.equal(await preview.count(),0);
    }
    await openOriginal.focus();
    await openOriginal.press("Enter");
    await preview.getByRole("heading",{name:haina.title,exact:true}).waitFor();
    await preview.getByText("本轮海纳目录记录",{exact:false}).first().waitFor();
    for(const [field,value] of [["条目编号",id],["目录版次",fieldsPresent?version:"原回执未记录"],
      ["目录访问标记",fieldsPresent?"受限":"原回执未记录"]]){
      const row=preview.getByRole("row").filter({hasText:field});
      await row.getByText(value,{exact:true}).waitFor();
    }
    assert.match(await preview.innerText(),/未读取原数据文件/u);
    if(escape)await page.keyboard.press("Escape");
    else await preview.getByRole("button",{name:"关闭预览",exact:true}).click();
    await preview.waitFor({state:"detached"});
    await inspector.getByRole("heading",{name:haina.title,exact:true}).waitFor();
    await focusReturns(page,openOriginal);

    await inspector.getByRole("button",{name:"关闭数据速览",exact:true}).click();
    await inspector.waitFor({state:"detached"});
    await focusReturns(page,trigger);
  }
  let publisherChecked=false;
  async function inspect(page,runId,trusted,fieldsPresent=true){
    const answer=page.locator("#message-"+runId),citations=answer.locator(".answer-citation");
    await citations.nth(3).waitFor();
    await answer.locator(".oe-sources-all").click();
    const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据"});
    const tabs=drawer.getByRole("navigation",{name:"依据类型"}).getByRole("button");
    assert.deepEqual(await tabs.allTextContents().then(labels=>labels.map(label=>label.trim())),[
      `专区数据 ${trusted?1:0}`,"文献依据 1",`网页来源 ${trusted?2:3}`,
    ]);
    assert.equal(await citations.first().getAttribute("data-reference-type"),trusted?"data":"web");
    const dataTab=tabs.filter({hasText:"专区数据"});
    assert.equal(await dataTab.isEnabled(),trusted);
    if(trusted){
      await dataTab.click();
      const card=drawer.locator(".oe-source-card").filter({hasText:haina.title});
      assert.equal(await card.count(),1);
      assert.match(await card.innerText(),/目录/u);
      const before=materialReads.length;
      await checkSavedCatalogue(page,card,fieldsPresent,{publisher:engine==="chromium"&&!publisherChecked});
      publisherChecked=true;
      assert.ok(await drawer.isVisible(),"closing the inspector must reveal the original drawer");
      assert.equal(materialReads.length,before);
    }
    await tabs.filter({hasText:"网页来源"}).click();
    const externalCard=drawer.locator("[data-reference-type='web']").filter({hasText:dataCite.title});
    assert.ok(await externalCard.count()>0);
    const doiCard=drawer.locator(".oe-source-card").filter({hasText:dataCite.title});
    assert.match(await doiCard.innerText(),/目录线索|DOI 元数据/u);
    assert.equal(await doiCard.getAttribute("href"),dataCite.url);
    const verifiedRead=drawer.locator(".oe-web-source").filter({hasText:readWeb.title});
    const openWebEvidence=verifiedRead.getByRole("button",{name:"查看已保存依据",exact:true});
    assert.equal(await openWebEvidence.count(),1);
    await openWebEvidence.click();
    const webPreview=drawer.getByLabel("原始证据预览",{exact:true});
    await webPreview.getByRole("heading",{name:readWeb.title,exact:true}).waitFor();
    await webPreview.getByRole("button",{name:"关闭预览",exact:true}).click();
    await webPreview.waitFor({state:"detached"});
    assert.equal(await tabs.filter({hasText:"网页来源"}).getAttribute("aria-pressed"),"true");
    const sameUrl=drawer.locator(".oe-source-card").filter({hasText:haina.title});
    assert.equal(await sameUrl.count(),trusted?0:1);
    if(!trusted){
      assert.equal(await sameUrl.getAttribute("href"),haina.url);
      assert.equal(await drawer.getByText(version,{exact:false}).count(),0);
    }
    await drawer.getByRole("button",{name:"关闭来源与依据",exact:true}).click();
    const prose=answer.locator(".answer-prose");
    const rawLink=prose.getByRole("link",{name:haina.title,exact:true}).or(prose.getByRole("button",{name:haina.title,exact:true}));
    assert.equal(await rawLink.count(),1);
    if(trusted){
      await checkSavedCatalogue(page,citations.first(),fieldsPresent,{escape:true});
      await checkSavedCatalogue(page,rawLink,fieldsPresent);
    }else{
      assert.equal(await citations.first().getAttribute("href"),haina.url);
      assert.equal(await rawLink.getAttribute("href"),haina.url);
    }
  }

  async function checkPreviewActions(){
    const runId=randomUUID(),time=Date.now(),result=fixedReply(0);
    result.researchRegion={label:"测试研究范围",status:"located",
      geometry:{type:"Polygon",coordinates:[[[117,28],[119,28],[119,30],[117,30],[117,28]]]},
      precision:"boundary",source:"固定夹具",note:"用于验证资料速览中的定位"};
    records.set(runId,{id:runId,conversationId:randomUUID(),turnId:randomUUID(),question:questions[0],
      created:time,updated:time+1,result});
    const address=origin+"/?research="+runId+"&view=chat";
    const answer="#message-"+runId;
    for(const action of ["引用到追问","引用该字段","缩回预览"]){
      const page=await open(origin,{width:1440,height:900});
      try{
        await page.goto(address);
        await page.locator(answer+" .answer-citation").first().click();
        await page.getByLabel("数据速览",{exact:true}).getByRole("button",{name:"预览原目录记录",exact:true}).click();
        const reader=page.getByLabel("原始证据预览",{exact:true});
        await reader.getByRole("button",{name:"放大预览",exact:true}).click();
        assert.equal(await reader.evaluate(node=>node.matches(":modal")),false);
        assert.equal(await page.locator(".oe-shell").getAttribute("data-layout"),"canvas");
        assert.ok((await reader.boundingBox()).width>1000);
        if(action==="缩回预览"){
          await page.setViewportSize({width:820,height:640});
          await reader.getByRole("heading",{name:haina.title,exact:true}).waitFor();
          await reader.getByRole("button",{name:action,exact:true}).click();
          await focusReturns(page,reader.getByRole("button",{name:"放大预览",exact:true}));
        }else{
          if(action==="引用该字段")await reader.getByRole("searchbox",{name:"查找字段或值"}).fill("条目编号");
          await reader.getByRole("button",{name:action,exact:true}).click();
          await focusReturns(page,page.locator("#chat-question-input"));
          const references=page.locator('#oe-composer [data-tool="references"]');
          if(await references.getAttribute("aria-expanded")!=="true")await references.click();
          assert.equal(await references.getAttribute("aria-expanded"),"true");
          const attachment=page.getByRole("group",{name:"本次提问引用的材料"});
          await attachment.getByText(action==="引用该字段"?/条目编号/:haina.title).waitFor();
        }
        assert.equal(await reader.evaluate(node=>node.matches(":modal")),false);
        assert.equal(await reader.isVisible(),true);
      }finally{await page.context().close();}
    }
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
      const page=await open(origin,viewport);
      try{
        await page.goto(address);
        await page.getByRole("button",{name:"定位研究区域：测试研究范围",exact:true}).click();
        await page.locator(answer+" .oe-sources-all").click();
        const drawer=page.getByRole("dialog",{name:"本条回答的来源与依据"});
        await drawer.getByRole("button",{name:"专区数据 1",exact:true}).click();
        await drawer.locator(".oe-source-card").filter({hasText:haina.title}).click();
        const inspector=drawer.getByLabel("数据速览",{exact:true});
        await page.waitForFunction(()=>document.querySelector("canvas[data-flying=false]"));
        await page.locator("canvas[data-flying=false]").first().evaluate(canvas=>{
          new MutationObserver(records=>{
            if(canvas.dataset.flying==="true"||records.some(record=>record.oldValue==="true")){
              canvas.dataset.testLocationFlight="true";
            }
          }).observe(canvas,{attributes:true,attributeOldValue:true,attributeFilter:["data-flying"]});
        });
        await inspector.getByRole("button",{name:"定位研究范围",exact:true}).click();
        await drawer.waitFor({state:"detached"});
        const map=page.locator('canvas[data-test-location-flight="true"][data-flying="false"][data-research-region="测试研究范围"]');
        await map.first().waitFor();
        await page.waitForFunction(()=>{
          const view=document.querySelector(".earth-view");
          if(!view)return false;
          const box=view.getBoundingClientRect();
          return [0.2,0.4,0.6].some(ratio=>{
            const hit=document.elementFromPoint(box.left+box.width*ratio,box.top+box.height*0.5);
            return hit&&view.contains(hit)&&!hit.closest(".workbench-preview, .data-inspector");
          });
        });
      }finally{await page.context().close();}
    }
  }

  let cleanArchives=0;
  if(!settingsOnly&&!composerOnly){
    const live=await open();
    await live.goto(origin+"/?view=chat");
    for(const [index,query] of questions.entries()){
      await live.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).fill(query);
      await live.getByRole("button",{name:"发送消息",exact:true}).click();
      await live.getByText(replyText[index],{exact:false}).first().waitFor();
      const record=[...records.values()].at(-1);
      assert.equal(record?.question,query);
      await inspect(live,record.id,index===0);
    }

    // Older persisted batches can still provide their exact saved registration.
    const legacy=structuredClone([...records.values()][0]);
    legacy.id=randomUUID();legacy.turnId=randomUUID();legacy.conversationId=randomUUID();
    delete legacy.result.answerNotes.references[0].catalogueOrigin;
    delete legacy.result.workspaceDiscoveries[0].items[0].catalogue.version;
    delete legacy.result.workspaceDiscoveries[0].items[0].catalogue.access;
    records.set(legacy.id,legacy);

    archiveReads.length=0;
    for(const record of records.values()){
      const archived=await open();
      await archived.goto(origin+"/?research="+record.id);
      await inspect(archived,record.id,!!record.result.workspaceDiscoveries?.length,record.id!==legacy.id);
      await archived.close();
    }
    assert.deepEqual([...new Set(archiveReads)],[...records.keys()],"every archive was opened via read-only /record");
    cleanArchives=new Set(archiveReads).size;

    // Reproduce an existing browser cache that retained the answer but dropped
    // the batch. Even a plausible returned registration needs the exact turn.
    const cached=[...records.values()][1];
    const recovered={...cached,result:{...cached.result,workspaceDiscoveries:[batch]}};
    const recoveryUrl=origin+"/?research="+cached.id;
    records.set(cached.id,{...recovered,turnId:randomUUID()});
    const beforeWrongTurn=archiveReads.length;
    await live.goto(recoveryUrl);
    await inspect(live,cached.id,false);
    assert.ok(archiveReads.slice(beforeWrongTurn).includes(cached.id),"cache repair checks the original turn");

    await live.getByRole("button",{name:"开始新对话",exact:true}).click();
    const beforeHistory=archiveReads.length;
    records.set(cached.id,recovered);
    await live.getByRole("button",{name:"历史会话",exact:true}).click();
    await live.getByRole("region",{name:"历史会话列表",exact:true}).locator('[data-session-id="'+cached.conversationId+'"]').click();
    assert.ok(!new URL(live.url()).searchParams.has("research"));
    await inspect(live,cached.id,true);
    assert.ok(archiveReads.slice(beforeHistory).includes(cached.id),"history recovery must consult the original archive");
    await live.close();
    assert.equal(submissions,2,"reopening an archive did not trigger a new run");
    assert.deepEqual(publisherNavigations,engine==="chromium"?[haina.url]:[]);
    assert.equal(popups,engine==="chromium"?1:0,"only an explicit publisher link may open a new tab");
    assert.deepEqual(materialReads.filter(path=>path!=="/api/haina/catalog"),[],"opening the saved registration never fetched live material");
    await checkPointerDrawer();
    await checkPreviewActions();
    await checkEmptyWebStatuses();
    assert.deepEqual(doiPreviewChecks,[],"DOI navigation never enters the server preview path");
  }
  if(!settingsOnly)await checkComposerContext();
  if(!catalogueOnly)for(const [address,secure] of [[lanOrigin,false],[origin,true]]){
    const settingsPage=await open(address);
    await settingsPage.addInitScript(profile=>{
      localStorage.setItem("oneearth.model-profiles.v1",JSON.stringify([profile]));
    },personalProfile);
    await settingsPage.goto(address+"/?view=chat");
    assert.equal(await settingsPage.evaluate(()=>isSecureContext),secure);
    if(!await settingsPage.locator(".model-settings-trigger").isVisible())
      await settingsPage.getByRole("button",{name:"工作台菜单",exact:true}).click();
    await settingsPage.getByRole("button",{name:"设置",exact:true}).click();
    const settings=settingsPage.getByRole("region",{name:"模型与执行器",exact:true});
    const add=settings.getByRole("button",{name:"添加模型服务",exact:true});
    await add.waitFor();
    const service=settings.getByRole("combobox",{name:/^模型服务/u});
    const personal=service.locator("option").filter({hasText:personalProfile.label});
    await personal.waitFor({state:"attached"});
    assert.equal(await personal.evaluate(option=>option.disabled),!secure);
    await service.selectOption({label:"浏览器验收部署预设 · deepseek-flash（部署预设）"});
    const apply=settings.getByRole("button",{name:"应用对话设置",exact:true});
    assert.equal(await apply.isEnabled(),true);
    await apply.click();
    await settings.getByText("已应用到下一次新对话。",{exact:true}).waitFor();
    assert.equal(await add.isEnabled(),true);
    assert.equal(await settings.locator('input[type="password"]').count(),0);
    await add.focus();
    await add.press("Enter");
    const form=settings.getByRole("form",{name:"配置模型服务",exact:true});
    if(secure){
      await form.getByLabel("API Key",{exact:true}).waitFor();
      assert.equal(await form.getByRole("button",{name:"测试连接"}).isEnabled(),true);
      await form.getByRole("button",{name:"取消",exact:true}).click();
      await form.waitFor({state:"detached"});
    }else{
      assert.equal(await add.getAttribute("aria-expanded"),"true");
      const helpId=await add.getAttribute("aria-controls");
      assert.ok(helpId);
      const help=settings.locator('[id="'+helpId+'"]');
      await help.waitFor();
      assert.match(await help.innerText(),/HTTPS/u);
      const guidance=await help.innerText();
      assert.match(guidance,/在运行 OneEarth 的电脑/u);
      assert.ok(guidance.includes("http://127.0.0.1:"+port+"/"));
      assert.equal(await help.getByRole("link").count(),0);
      assert.equal(await form.count(),0);
      assert.equal(await settings.locator('input[type="password"]').count(),0);
      assert.equal(await settings.getByRole("button",{name:"保存模型服务"}).count(),0);
      await add.press("Enter");
      assert.equal(await add.getAttribute("aria-expanded"),"false");
      assert.equal(await help.isVisible(),false);
    }
    assert.equal(await settingsPage.evaluate(()=>localStorage.getItem("oneearth.model-profiles.v1.owner")),null);
    await settingsPage.close();
  }
  assert.deepEqual(modelWrites,[]);
  assert.deepEqual(errors,[]);
  assert.equal(external,0);
  console.log(JSON.stringify({browser:engine,submissions,archives:cleanArchives,externalRequestsBlocked:external,
    verified:[
      ...(!settingsOnly&&!composerOnly?["three source groups","Haina registry provenance and version","three two-stage opening paths","preview and inspector focus return",
        ...(engine==="chromium"?["publisher link navigation"]:[]),"missing access and version remain unknown","same-link web isolation","same-turn archive/cache","DataCite and saved-read web cards",
        "workbench previews remain reachable on desktop and narrow screens","return restores the original list position and workspace preview","URL-less literature index and explicit current detail",
        "expanded citations return focus to the composer","expanded evidence can shrink after resizing","locating from source preview closes the drawer and reveals the map",
        "optional DOI resolution, including an unavailable DOI","zero web results show the original channel outcome"]:[]),
      ...(!settingsOnly?["source entry below the input and optional scope above it on desktop and mobile",
        "preview toggle retains the content tab and maximizing Chat restores the original layout and draft"]:[]),
      ...(!catalogueOnly?["insecure LAN guidance and secure local model form"]:[]),
    ]}));
}finally{
  await browser?.close();
  await vite?.close();
  if(cacheDir)await rm(cacheDir,{recursive:true,force:true});
}
