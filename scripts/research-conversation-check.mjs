import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {mkdir} from "node:fs/promises";
import {isNativeChatSubmission,nativeChatSubmission} from "./read-native-chat.mjs";
import {nativeChatFixture} from "./native-chat-fixture.mjs";

const url=new URL(process.env.ONEEARTH_URL || "http://127.0.0.1:5894/");
assert.equal(url.hostname,"127.0.0.1");
assert.ok(url.port&&url.port!=="5174");
const live=process.argv.includes("--with-model");
const dir=".local/shell-check";
await mkdir(dir,{recursive:true});
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
try{
 for(const width of live?[1440]:[320,1440,390,768,1024]){
  const p=await browser.newPage({viewport:{width,height:width<600?844:900}});
  const runs=[],errors=[];
  p.setDefaultTimeout(12000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(!isNativeChatSubmission(r))return;
    const {runId,forwardedProps}=nativeChatSubmission(r);
    runs.push({runId,...forwardedProps.oneearth.submission});
  });
  if(!live)await p.route("**/api/ag-ui",r=>nativeChatFixture(r,{response:{
    message:"交互验证 · 第 "+runs.length+" 轮\n\n**折线图（降水量）**\n\n~~~\n6 |  ●\n5 | ●\n4 |   ●\n~~~\n\n**数据表**\n\n| 小时 | 降水量 (mm) |\n| --- | --- |\n| 13:00 | 5.2 |\n| 14:00 | 5.8 |\n| 15:00 | 4.8 |",
    answerNotes:{sources:[],references:[],reviewed:0,elapsedMs:1,executor:"UI fixture",followUp:"哪一小时雨量最大？"}
  }}));
  const input=p.locator("#chat-question-input");
  const answers=p.locator(".message.assistant");
  const snap=async name=>{
    await p.evaluate(()=>document.fonts.ready);
    await p.waitForTimeout(350);
    await p.screenshot({path:dir+"/"+name+"-"+width+".png"});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  async function submit(q,expected){
    const n=runs.length;
    if(q){await input.fill(q);await input.press("Enter");}
    await p.waitForFunction(before=>document.querySelectorAll(".message.assistant .oe-turn-actions").length===before,
      expected,{timeout:live?180000:15000});
    await p.waitForTimeout(300);
    if(q)assert.equal(runs.length,n+1);
    assert.equal(await answers.count(),expected);
    if(live)assert.match(await answers.last().innerText(),runs.length%2 ? /17\.1/ : /14\.47/);
  }
  try{
    await p.goto(url.href);
    await p.locator(".oe-examples button").first().click();
    await p.locator(".oe-hour-chart").waitFor();
    const first=live?"计算当前范围雨量最大的三个小时的累计降水，只答数值及单位。":"先画折线图，再给出表格";
    if(!live && width===1440)await p.evaluate(()=>{
      const original=SVGElement.prototype.setAttribute;
      SVGElement.prototype.setAttribute=function(name,value){
        if(this.localName==="polyline"&&name==="points"&&String(value).includes("145,"))throw Error("fixture: chart unavailable");
        return original.call(this,name,value);
      };
      window.restoreChart=()=>{SVGElement.prototype.setAttribute=original};
    });
    await submit(first,1);
    if(!live){
      const cards=answers.first().locator(".result-frame");
      if(width===1440){
        await cards.first().getByText("重试绘图",{exact:true}).waitFor();
        assert.equal(await cards.first().locator("tbody tr").count(),3);
        await p.evaluate(()=>window.restoreChart());
        await cards.first().getByText("重试绘图",{exact:true}).click();
        assert.equal(runs.length,1);
      }
      await cards.nth(0).locator(".result-chart svg").waitFor();
      assert.equal(await answers.first().locator(".oe-text-plot:not([open])").count(),1);
      assert.equal(await answers.first().locator("pre:visible").count(),0);
      assert.equal(await cards.nth(1).locator('[aria-label="展开"]').count(),1);
      await answers.first().locator("button.answer-question").click();
      assert.equal(await input.inputValue(),"哪一小时雨量最大？");
      assert.equal(runs.length,1);
      await input.fill("");
      await snap("order");
    }
    await p.locator(".rain-presets button:last-child").first().click();
    await submit(live?"改为当前格点，按同样的方法算。只回答数值和单位。":"先列表再绘图",2);
    assert.equal(runs[1].previousTaskId,runs[0].runId);
    const initial=runs[0].context.browserTurnFrame.hourly;
    const changed=runs[1].context.browserTurnFrame.hourly;
    assert.notEqual(initial.cell,changed.cell);
    await input.fill("保留此草稿");
    await answers.first().hover();
    await answers.first().getByText("重新回答",{exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('[title="上一版问题"]'));
    await submit(null,1);
    assert.equal(await input.inputValue(),"保留此草稿");
    assert.equal(runs[2].previousTaskId,undefined);
    assert.deepEqual(runs[2].context.browserTurnFrame.hourly,initial);
    await answers.first().locator(".oe-run > summary").first().click();
    await answers.first().locator(".oe-input-steps details > summary").click();
    await answers.first().locator(".oe-input-steps").scrollIntoViewIfNeeded();
    await snap(live?"rerun":"version");
    await answers.first().locator(".oe-run > summary").first().click();
    await p.locator(".question-meta").first().scrollIntoViewIfNeeded();
    await snap(live?"branch":"versions");
    await p.locator('[title="上一版问题"]').first().click();
    await answers.nth(1).waitFor();
    assert.equal(await input.inputValue(),"保留此草稿");
    await submit(live?"再核对这个格点的三小时合计，仍只答数值和单位。":"继续原来的问题",3);
    assert.equal(runs[3].previousTaskId,runs[1].runId);
    assert.deepEqual(runs[3].context.browserTurnFrame.hourly,changed);
    if(width===1440||width===390){
      await p.reload();
      if(await p.locator('.oe-start [aria-label="历史会话"]').isVisible()){
        await p.locator('.oe-start [aria-label="历史会话"]').click();
        await p.locator(".session-history-item:not([aria-current])").first().click();
      }
      await answers.nth(2).waitFor();
      assert.equal(await answers.count(),3);
      assert.equal(runs.length,4);
      assert.equal(await p.locator('[title="下一版问题"]:enabled').count(),1);
      assert.match(await p.locator(".oe-selection-ref").first().innerText(),/上海/);
    }
    if(!live){
      await p.locator(".question-meta").nth(1).getByText("编辑后提问").click();
      assert.equal(await input.inputValue(),"先列表再绘图");
      await submit("改为柱状图",2);
      assert.equal(runs[4].previousTaskId,runs[0].runId);
      await p.locator('[title="上一版问题"]').nth(1).click();
      await answers.nth(2).waitFor();
      await p.locator('[title="下一版问题"]').first().click();
      await p.waitForFunction(()=>document.querySelectorAll(".message.assistant").length===1);
      assert.match(await answers.first().innerText(),/第 3 轮/);
      const cards=answers.first().locator(".result-frame");
      await cards.first().locator('[aria-label="在画布中打开"]').click();
      if(width<=900)await p.locator('[aria-label="显示对话"]').click();
      await cards.nth(1).locator('[aria-label="与画布结果对照"]').click();
      assert.equal(await p.locator(".oe-shell").getAttribute("data-layout"),"canvas");
      const visible=p.locator("#oe-stage .result-frame:visible");
      await p.waitForTimeout(250);
      const wide=width>=740;
      assert.equal(await visible.count(),wide?2:1);
      if(!wide){
        await visible.locator('[aria-label="切换对照结果"]').click();
        await visible.locator(".result-chart svg").waitFor();
      }
      if(width<441){
        await visible.locator('[aria-label="结果操作"]').click();
        await visible.locator('[aria-label="查看数据表"]').waitFor();
        await p.keyboard.press("Escape");
        await visible.locator('[aria-label="查看数据表"]').waitFor({state:"hidden"});
      }
      await visible.first().locator('[aria-label="固定此结果"]').click();
      await snap("compare");
      assert.ok(await visible.evaluateAll(cards=>cards.every(card=>card.firstElementChild.scrollWidth<=card.clientWidth+2)));
      await submit("对照当前两个结果",2);
      assert.equal(await p.locator(".oe-shell").getAttribute("data-layout"),"canvas");
      assert.equal(runs[5].context.browserTurnFrame.presentation.axis,"horizontal");
      const views=runs[5].context.browserTurnFrame.presentation.views;
      assert.deepEqual(views.filter(v=>v.placement==="canvas").map(v=>v.kind),wide?["Chart","DataTable"]:["Chart"]);
      assert.ok(views.some(v=>v.kind==="DataTable"&&v.placement===(wide?"canvas":"background")));
      await p.locator('#oe-stage [aria-label="取消固定"]:visible').click();
      await visible.first().locator('[aria-label="返回对话"]').click();
      assert.equal(await visible.count(),1);
      await visible.first().locator('[aria-label="返回对话"]').click();
      await p.locator("#oe-stage").waitFor({state:"hidden"});
      if(await p.locator('[aria-label="显示对话"]').isVisible())await p.locator('[aria-label="显示对话"]').click();
      await submit("把三个小时改为五个小时",3);
      assert.equal(runs[6].context.browserTurnFrame.hourly.count,5);
      assert.equal(await p.locator('[aria-label="雨量最大小时数"]').inputValue(),"5");
      const table=answers.last().locator(".result-frame").filter({hasText:"3 行"}).first();
      if(await table.locator('[aria-label="展开"]').isVisible())await table.locator('[aria-label="展开"]').click();
      await table.locator('[aria-label="在画布中打开"]').click();
      await p.locator('#oe-stage [aria-label="选择第 2 行"]').check();
      await submit("分析选中的行",4);
      assert.deepEqual(runs[7].context.browserTurnFrame.answerSelection.rows,[1]);
      assert.equal(runs[7].context.browserTurnFrame.hourly,undefined);
    }
    assert.deepEqual(errors,[]);
    console.log(width,live?"live":"fixture","PASS",runs.length,"turns");
  }catch(e){
    await snap("conversation-debug");
    console.error("failed",width,runs.length,await answers.count(),errors,e.stack?.slice(0,1050));
    throw e;
  }finally{await p.close()}
 }
}finally{await browser.close()}
