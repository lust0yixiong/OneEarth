import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {createServer} from "vite";
import {nativeChatFixture} from "./native-chat-fixture.mjs";
import {nativeChatSubmission} from "./read-native-chat.mjs";

const id="haina:99100327",version="release-2026-04-original";
const haina={
  kind:"web",title:"归档登记中的模拟河道测量清册",referenceType:"data",
  url:"https://cn.zero2x.org/data-hub/portal/dataset?id=99100327&lang=zh",
};
const paper={kind:"asset",id:"earthnano:"+"5".repeat(64),title:"独立文献目录记录",source:"EarthNano",sourceChannel:"assertion"};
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

const cacheDir=await mkdtemp(join(tmpdir(),"oneearth-source-provenance-vite-"));
const vite=await createServer({cacheDir,server:{host:"127.0.0.1",port:0}});
let browser;
const errors=[],records=new Map(),archiveReads=[];
let submissions=0,popups=0,external=0,materialReads=[];
try{
  await vite.listen();
  const origin=new URL(vite.resolvedUrls.local[0]).origin;
  browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless:true,args:["--enable-unsafe-swiftshader"],
  });
  async function open(){
    // A new context has no prior IndexedDB, localStorage or in-memory Haina registry.
    const page=await browser.newPage({viewport:{width:1420,height:956}});
    page.setDefaultTimeout(10000);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("popup",()=>popups++);
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin){external++;return route.abort();}
      const json=(value,status=200)=>route.fulfill({status,json:value});
      if(url.pathname==="/api/settings/chat-home")return json({questions:[],revision:"a".repeat(64)});
      if(url.pathname==="/api/ag-ui"){
        const input=nativeChatSubmission(req),last=input.messages.at(-1);
        const index=questions.indexOf(last.content);
        assert.ok(index>=0,"only explicit fixed prompts are accepted");
        const reply=fixedReply(index),now=Date.now();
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
        if(url.pathname==="/api/source-preview/check")return json({disposition:"external"});
        if(url.pathname.startsWith("/api/source-preview")||url.pathname.includes("/haina"))materialReads.push(url.pathname);
        return json({},404);
      }
      return route.continue();
    });
    return page;
  }
  async function checkSavedCatalogue(page,fieldsPresent){
    const preview=page.getByLabel("原始证据预览",{exact:true});
    await preview.getByRole("heading",{name:haina.title,exact:true}).waitFor();
    await preview.getByText("数据速览 · 本轮海纳目录记录",{exact:false}).waitFor();
    for(const [field,value] of [["条目编号",id],["目录版次",fieldsPresent?version:"原回执未记录"],
      ["目录访问标记",fieldsPresent?"受限":"原回执未记录"]]){
      const row=preview.getByRole("row").filter({hasText:field});
      await row.getByText(value,{exact:true}).waitFor();
    }
    assert.match(await preview.innerText(),/未读取原数据文件/u);
    await preview.getByRole("button",{name:"关闭预览",exact:true}).click();
  }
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
      await card.click();
      await checkSavedCatalogue(page,fieldsPresent);
      assert.equal(materialReads.length,before);
    }
    await tabs.filter({hasText:"网页来源"}).click();
    const externalCard=drawer.locator("[data-reference-type='web']").filter({hasText:dataCite.title});
    assert.ok(await externalCard.count()>0);
    const doiCard=drawer.locator(".oe-source-card").filter({hasText:dataCite.title});
    assert.match(await doiCard.innerText(),/目录线索|DOI 元数据/u);
    assert.equal(await doiCard.getAttribute("href"),dataCite.url);
    const verifiedRead=drawer.locator(".oe-web-source").filter({hasText:readWeb.title});
    assert.equal(await verifiedRead.getByRole("button",{name:"查看已保存依据",exact:true}).count(),1);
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
      await citations.first().click();
      await checkSavedCatalogue(page,fieldsPresent);
      await rawLink.click();
      await checkSavedCatalogue(page,fieldsPresent);
    }else{
      assert.equal(await citations.first().getAttribute("href"),haina.url);
      assert.equal(await rawLink.getAttribute("href"),haina.url);
    }
  }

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
  const cleanArchives=new Set(archiveReads).size;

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
  assert.equal(popups,0);
  assert.deepEqual(materialReads.filter(path=>path!=="/api/haina/catalog"),[],"opening the saved registration never fetched live material");
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:"Chromium",submissions,archives:cleanArchives,externalRequestsBlocked:external,
    verified:["three source groups","Haina registry provenance and version","three opening paths","missing access and version remain unknown","same-link web isolation","cached answer accepts only same-turn archive through history","DataCite web card","saved read web card"]}));
}finally{
  await browser?.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
