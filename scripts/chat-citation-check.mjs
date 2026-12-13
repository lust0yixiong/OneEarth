import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readActiveWorkspace} from './read-active-workspace.mjs';
import {nativeChatFixture} from './native-chat-fixture.mjs';
import {nativeChatSubmission} from './read-native-chat.mjs';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(20000);
const executor=process.argv.includes("--executor-error");
const errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));
const question='Retrieve atmospheric variables from satellite radiometer and sounder data products';
await page.route('**/api/ag-ui',route=>{
  requests.push(nativeChatSubmission(route.request()));
  if(requests.length===1)return nativeChatFixture(route,{error:executor?{message:"执行器返回的决策字段或内容不符合格式。",code:"EXECUTOR_DECISION_INVALID"}:{
    message:'这次回答的资料引用未能核实，请按原条件重试。',code:'invalid_answer_references',
  }});
  return nativeChatFixture(route,{response:{message:'本轮资料。〔1〕\n[Satellite product documentation](https://example.org/satellite)',modelIds:['wind-0'],answerNotes:{references:[{kind:'asset',id:'wind-0',title:'本轮资料',source:'资料目录'}],sources:[{id:'wind-0',reason:'本轮读取'}],limitation:'',followUp:'',reviewed:1,elapsedMs:1,executor:'UI 验证响应'}}});
});
try {
  await page.goto(new URL('/?view=earth',process.env.ONEEARTH_URL || 'http://127.0.0.1:5274').href);
  await page.locator('canvas[data-painted]').waitFor();
  await page.getByLabel('向 OneEarth 提问',{exact:true}).fill(question);
  await page.getByLabel('发送消息',{exact:true}).click();
  const failed=page.locator('.message.assistant.failed');await failed.waitFor();
  assert.match(await failed.innerText(),executor?/模型返回的操作指令格式有误/:/资料引用未通过核对/);
  assert.ok(!(await failed.innerText()).includes('这次请求没有完成'));
  await page.getByLabel('全景数据来源',{exact:true}).selectOption('haina');
  await failed.getByRole('button',{name:'重试',exact:true}).click();
  const answer=page.locator('.message.assistant:not(.failed)');await answer.waitFor();
  assert.equal(requests.length,2);
  assert.notEqual(requests[1].runId,requests[0].runId);
  assert.equal(requests[1].threadId,requests[0].threadId);
  assert.deepEqual(requests[1].messages.at(-1),requests[0].messages.at(-1));
  assert.equal(requests[1].messages.at(-1).content,question);
  assert.deepEqual(requests[1].forwardedProps.oneearth.submission.context,requests[0].forwardedProps.oneearth.submission.context);
  await answer.locator('.answer-citation').waitFor();
  await answer.getByRole('link',{name:'Satellite product documentation',exact:true}).waitFor();
  await answer.getByRole('button',{name:'查看对应提问',exact:true}).waitFor();
  assert.match(await answer.locator('.answer-reply-context').filter({hasText:'保持当前地图'}).innerText(),/保持当前地图/);
  assert.equal((await page.evaluate(readActiveWorkspace)).filters.source,'haina');
  assert.equal(await answer.locator('.answer-map-context.active').count(),0);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'/tmp/oneearth-citation-retry-verified.png'});
  console.log(JSON.stringify({executor,passed:'specific failure reason, exact original-question/scope retry, product-link rendering and historical-reply guard',errors},null,2));
} catch(error) {await page.screenshot({path:'/tmp/oneearth-citation-retry-failure.png'});throw error;}
finally {await browser.close();}
