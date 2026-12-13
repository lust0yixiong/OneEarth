import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {chromium} from "playwright-core";
import {openQuestion,questionControls} from "./browser-entry.mjs";

if (process.argv.includes("--disconnect")) {
  const {runBrowserDisconnect} = await import("./browser-disconnect.mjs");
  await runBrowserDisconnect();
} else {
  await runLegacyBrowserCheck();
}

async function runLegacyBrowserCheck() {
// Development product-flow check. The independent acceptance runner owns its own assertions.
const base=new URL(process.env.ONEEARTH_PRODUCT_URL??"http://127.0.0.1:11904");
assert.equal(base.origin,"http://127.0.0.1:11904");
const output=process.env.ONEEARTH_PRODUCT_BROWSER_EVIDENCE;
assert.ok(output,"Choose an evidence directory explicitly");await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"});
const context=await browser.newContext({viewport:{width:1512,height:1000},deviceScaleFactor:1});
const page=await context.newPage(),submissions=[],errors=[],blocked=[];
await context.route("**/*",route=>{const url=new URL(route.request().url());
  if(url.origin===base.origin||["blob:","data:"].includes(url.protocol))return route.continue();
  blocked.push(url.href);return route.abort();
});
page.on("pageerror",error=>errors.push(error.message));
page.on("request",request=>{if(request.method()==="POST"&&new URL(request.url()).pathname==="/api/ag-ui")
  submissions.push({input:request.postDataJSON(),key:request.headers()["x-oneearth-operation-key"]});});
const counters=async()=>fetch("http://127.0.0.1:11905/control/state").then(r=>r.json());
const brief=s=>({model:s.modelCount,discovery:s.discoveryCount});
const protectedGet=async(run,path="")=>{const r=await page.request.get(base.origin+"/api/tasks/"+run.input.runId+path,{headers:{"X-OneEarth-Operation-Key":run.key}});assert.equal(r.status(),200);return r.json();};
async function ask(query,form){const n=submissions.length;await form.input.fill(query);
  assert.equal(submissions.length,n);
  // A rapid second click must not create a second run for the same first turn.
  if(n===0)await form.send.dblclick();
  else await form.send.click();
  await page.waitForFunction(expected=>document.querySelectorAll(".message.assistant[data-runtime-phase=complete]").length>=expected,n+1,{timeout:120000});
  assert.equal(submissions.length,n+1);const run=submissions[n];
  assert.equal(run.input.messages.at(-1).content,query);
  await page.locator("#message-"+run.input.runId+"[data-runtime-phase=complete]").waitFor();return run;
}
try{
  const before=brief(await counters());const form=await openQuestion(page,base);
  assert.equal(submissions.length,0);
  const first=await ask("开发浏览器：为地表温度研究整理两批数据资料，解释各自原出处。",form);
  const record=await protectedGet(first,"/record"),inventory=await protectedGet(first,"/operations");
  assert.equal(inventory.operations.length,2);assert.equal(record.result.workspaceDiscoveries.length,2);
  const message=page.locator("#message-"+first.input.runId);
  for(const detail of await message.locator("details[data-batch-id]").all())await detail.locator("summary").click();
  const identities=record.result.workspaceDiscoveries.map(row=>({operationId:row.operationId,batchId:row.batchId,item:row.items[0].id,url:row.items[0].url}));
  for(const row of identities)assert.equal(await message.locator('details[data-batch-id="'+row.batchId+'"]').locator('a[href="'+row.url+'"]').count(),1);
  await message.scrollIntoViewIfNeeded();await page.screenshot({path:output+"/multiple-batches.png"});
  const afterFirst=brief(await counters());assert.equal(afterFirst.discovery-before.discovery,2);
  await page.reload();await page.locator("#message-"+first.input.runId+"[data-runtime-phase=complete]").waitFor({timeout:30000});
  await page.waitForTimeout(1600);assert.deepEqual(brief(await counters()),afterFirst);assert.equal(submissions.length,1);
  assert.equal(await page.locator("#message-"+first.input.runId+" details[data-batch-id]").count(),2);
  const follow=await ask("第二批用了什么数据？",questionControls(page,"chat"));
  assert.equal(follow.input.threadId,first.input.threadId);
  const submission=follow.input.forwardedProps.oneearth.submission;
  assert.equal(submission.previousTaskId,first.input.runId);assert.equal(submission.discoveryRunReference.runId,first.input.runId);
  assert.equal(submission.discoveryRunReference.accessKey,first.key);assert.notEqual(follow.key,first.key);
  const followRecord=await protectedGet(follow,"/record");assert.ok(followRecord.result.message.includes(identities[1].item));
  assert.equal((await protectedGet(follow,"/operations")).operations.length,0);
  const afterFollow=brief(await counters());assert.equal(afterFollow.discovery,afterFirst.discovery);
  await page.locator("#message-"+follow.input.runId).scrollIntoViewIfNeeded();await page.screenshot({path:output+"/natural-follow-up.png"});
  await page.reload();await page.locator("#message-"+follow.input.runId+"[data-runtime-phase=complete]").waitFor({timeout:30000});
  await page.waitForTimeout(1600);assert.deepEqual(brief(await counters()),afterFollow);assert.equal(submissions.length,2);
  await page.screenshot({path:output+"/restored.png"});
  // Open the saved link in this context without a remembered navigation entry.
  await openQuestion(page,new URL("/?research="+first.input.runId,base));
  await message.waitFor();
  assert.equal(await page.evaluate(()=>history.state?.oneearthSession),first.input.threadId);
  assert.equal(await message.count(),1);
  assert.equal(await message.locator("details[data-batch-id]").count(),2);
  await page.waitForTimeout(1600);assert.deepEqual(brief(await counters()),afterFollow);assert.equal(submissions.length,2);
  await writeFile(output+"/result.json",JSON.stringify({purpose:"development product check, independent acceptance recorded separately",base:base.origin,browser:browser.version(),runs:[first.input.runId,follow.input.runId],
    entry:form.entry,firstAction:"dblclick",reopenedRun:first.input.runId,conversationId:first.input.threadId,identities,counters:{before,afterFirst,afterFollow},submissions:submissions.length,errors,blockedExternalRequests:blocked},null,2)+"\n");
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,output,runs:[first.input.runId,follow.input.runId]}));
}catch(error){await page.screenshot({path:output+"/failure.png"}).catch(()=>{});await writeFile(output+"/failure.json",JSON.stringify({error:error.stack,errors,blocked,submissions:submissions.map(x=>({runId:x.input.runId,submission:x.input.forwardedProps.oneearth.submission?Object.keys(x.input.forwardedProps.oneearth.submission):[]}))},null,2)+"\n");throw error;}
finally{await browser.close();}
}
