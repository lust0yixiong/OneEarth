// Verify the normal native Chat stream and the built globe in a disposable origin.
import assert from "node:assert/strict";
import {once} from "node:events";
import {resolve} from "node:path";
import express from "express";
import {EventSchema} from "@ag-ui/core/schemas";
import {chromium} from "playwright-core";
import {researchFocusEventName} from "../src/domain/research-region.ts";
import {researchRegions} from "../server/research-region.ts";
import {nativeChatSubmission} from "./read-native-chat.mjs";
import {readActiveWorkspace} from "./read-active-workspace.mjs";

const globe=researchRegions(".local/admin-boundaries");
const west=await globe.locate("川西地区"),forest=await globe.locate("大兴安岭");
const questions=[
  {query:"研究川西地区2020—2023年的地表形变。",region:west,time:"2020—2023年",early:true},
  {query:"继续核对这些资料的覆盖。",region:west,time:"2020—2023年",early:true},
  {query:"研究大兴安岭2022年的森林结构。",region:forest,time:"2022年",early:false},
  {query:"换个话题，介绍地震波。",region:null,time:null,early:true},
  {query:"研究川西地区的温度变化，等待下一段回执。",region:west,time:null,early:true,holdFocus:true},
];
const app=express(),records=new Map(),submissions=[];
app.use(express.json());
app.get("/api/settings/chat-home",(_req,res)=>res.json({questions:[],revision:"a".repeat(64)}));
app.get("/api/tasks/:id/record",(req,res)=>{
  const record=records.get(req.params.id);
  if(!record)return res.sendStatus(404);
  res.json(record);
});
app.get("/api/tasks/:id",(req,res)=>{
  const record=records.get(req.params.id);
  if(!record)return res.sendStatus(404);
  const {id,conversationId,turnId,created,updated,status}=record;
  res.json({id,conversationId,turnId,created,updated,status});
});
app.post("/api/ag-ui",async(req,res)=>{
  const {threadId,runId,messages}=nativeChatSubmission({method:()=>req.method,
    url:()=>origin+req.url,postDataJSON:()=>req.body});
  const user=messages.at(-1),scenario=questions[submissions.length];
  assert.equal(user.content,scenario.query);
  const researchFocus={researchIntent:{purpose:"核对资料",task:"查找原始出处",region:scenario.region?.label??null,
    time:scenario.time,months:[]},researchRegion:scenario.region};
  const response={message:"联动验收答复 "+(submissions.length+1),...researchFocus};
  const record={id:runId,conversationId:threadId,turnId:user.id,question:user.content,created:Date.now(),updated:Date.now(),status:"running",result:response};
  records.set(runId,record);
  const focus=Promise.withResolvers(),finish=Promise.withResolvers();
  submissions.push({id:runId,focus,finish});
  const write=event=>res.write("data: "+JSON.stringify(EventSchema.parse(event))+"\n\n");
  res.set({"Content-Type":"text/event-stream","Cache-Control":"no-store"});
  write({type:"RUN_STARTED",runId,threadId,protocolVersion:"1.0"});
  if(scenario.holdFocus)await focus.promise;
  if(scenario===questions[0])write({type:"STATE_SNAPSHOT",snapshot:{oneearth:{researchProgress:{
    version:1,runId,revision:1,actions:[{id:"fixture-lit",order:1,area:"literature",status:"running",topic:"地表形变资料"}],
  }}}});
  if(scenario.early)write({type:"CUSTOM",name:researchFocusEventName,value:researchFocus});
  await finish.promise;
  record.status="complete";
  write({type:"TEXT_MESSAGE_START",messageId:runId,role:"assistant"});
  write({type:"TEXT_MESSAGE_CONTENT",messageId:runId,delta:response.message});
  write({type:"TEXT_MESSAGE_END",messageId:runId});
  write({type:"RUN_FINISHED",runId,threadId,result:{oneearth:{version:1,messageId:runId,response}}});
  res.end();
});
app.use("/api",(_req,res)=>res.sendStatus(404));
const dist=resolve(process.env.ONEEARTH_DIST_DIR??"dist");
app.use(express.static(dist));
app.get("/",(_req,res)=>res.sendFile(resolve(dist,"index.html")));
const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless:true,args:["--enable-unsafe-swiftshader","--no-proxy-server"]});
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+"/?view=chat");
  const canvas=page.locator("canvas[data-painted]");
  await canvas.waitFor();
  const workspace=()=>page.evaluate(readActiveWorkspace);
  const initiate=async index=>{
    await page.getByRole("textbox",{name:"向 OneEarth 提问",exact:true}).fill(questions[index].query);
    await page.getByRole("button",{name:"发送消息",exact:true}).click();
    for(let retries=0;!submissions[index]&&retries<100;retries++)await new Promise(resolve=>setTimeout(resolve,30));
    assert.ok(submissions[index]);
    return submissions[index];
  };
  const focused=async label=>{
    await page.waitForFunction(value=>{
      const surface=document.querySelector("canvas[data-painted]");
      return surface?.dataset.researchRegion===value&&surface.dataset.flying==="false";
    },label);
    for(let attempt=0;attempt<60;attempt++){
      if((await workspace())?.camera.reason==="研究区域 · "+label)return;
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    assert.fail("区域镜头没有保存："+label);
  };
  const answer=async(index,submission)=>{
    submission.finish.resolve();
    const message=page.locator("#message-"+submission.id);
    await message.getByText("联动验收答复 "+(index+1),{exact:true}).waitFor();
    return message;
  };
  const before=await workspace();
  const first=await initiate(0);
  await focused(west.label);
  assert.equal(records.get(first.id).status,"running");
  await page.locator("#message-"+first.id).getByText("地表形变资料",{exact:true}).waitFor({state:"attached"});
  assert.equal(await page.getByText("联动验收答复 1",{exact:true}).count(),0);
  const initial=await workspace();
  assert.equal(initial.filters.place,before.filters.place);
  const firstAnswer=await answer(0,first);
  await firstAnswer.getByLabel("本轮研究范围",{exact:true}).getByText("2020年-2023年",{exact:true}).waitFor();
  await firstAnswer.getByLabel("本轮研究范围",{exact:true}).getByText(west.label,{exact:true}).waitFor();

  await page.getByRole("switch",{name:"显示研究区域图层"}).click();
  const followup=await initiate(1);
  await answer(1,followup);
  assert.equal((await workspace()).researchRegion.visible,false);
  assert.deepEqual((await workspace()).camera,initial.camera);

  const different=await initiate(2);
  const thirdAnswer=await answer(2,different);
  await focused(forest.label);
  await thirdAnswer.getByLabel("本轮研究范围",{exact:true}).getByText("2022年",{exact:true}).waitFor();
  const newTopic=await initiate(3);
  await answer(3,newTopic);
  await page.waitForFunction(()=>document.querySelector("canvas[data-painted]")?.dataset.researchRegion==="");
  assert.equal((await workspace()).researchRegion,null);

  const late=await initiate(4);
  const beforeLate=await workspace();
  const box=await canvas.boundingBox(),focus=Number(await canvas.getAttribute("data-focus-width"));
  await page.mouse.move(box.x+focus*.4,box.y+box.height*.5);
  await page.mouse.down();
  await page.mouse.move(box.x+focus*.4+90,box.y+box.height*.5+15,{steps:12});
  await page.mouse.up();
  const previousCamera=beforeLate.camera;
  let moved=await workspace();
  for(let attempt=0;attempt<60&&JSON.stringify(previousCamera)===JSON.stringify(moved.camera);attempt++){
    await new Promise(resolve=>setTimeout(resolve,30));
    moved=await workspace();
  }
  assert.notDeepEqual(moved.camera,previousCamera);
  late.focus.resolve();
  await answer(4,late);
  assert.deepEqual((await workspace()).camera,moved.camera);
  assert.equal((await workspace()).researchRegion,null);
  await page.getByRole("button",{name:"定位研究区域：川西地区",exact:true}).last().click();
  await focused(west.label);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,earlyRegion:true,turnHeader:true,followupPreservesHiddenLayer:true,
    finalOnlyRecovery:true,newTopicClears:true,userCameraPreserved:true,historicalLocation:true}));
}finally{
  for(const {focus,finish} of submissions){focus.resolve();finish.resolve();}
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
