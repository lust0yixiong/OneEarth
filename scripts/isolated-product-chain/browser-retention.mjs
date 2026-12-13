import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {parseEnv} from "node:util";
import {Pool} from "pg";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright-core";
import {openQuestion,questionControls} from "./browser-entry.mjs";

const base="http://127.0.0.1:11904",control="http://127.0.0.1:11905",output=process.env.ONEEARTH_PRODUCT_BROWSER_EVIDENCE;
assert.ok(output);await mkdir(output,{recursive:true});
const manifest=JSON.parse(await readFile(process.env.ONEEARTH_PRODUCT_MANIFEST,"utf8"));
assert.match(manifest.database,/^oneearth_product_chain_test_[a-f0-9]{12}$/u);
const env=parseEnv(await readFile(join(homedir(),"Library/Application Support/OneEarth Next/iterations/native-agui-20261126/m2-runtime-fixture/test.env"),"utf8"));
const databaseUrl=new URL(env.ONEEARTH_AGUI_TEST_DATABASE_URL);assert.equal(databaseUrl.host,"127.0.0.1:56578");databaseUrl.pathname="/"+manifest.database;
const db=new Pool({connectionString:databaseUrl.href,options:"-c default_transaction_read_only=on"});
const browser=await chromium.launch({headless:true,executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"});
const context=await browser.newContext({viewport:{width:1512,height:1000},deviceScaleFactor:1});
await context.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===base||["blob:","data:"].includes(url.protocol)?route.continue():route.abort();});
const page=await context.newPage(),runs=[],errors=[];
page.on("pageerror",error=>errors.push(error.message));
page.on("request",request=>{if(request.method()==="POST"&&new URL(request.url()).pathname==="/api/ag-ui")runs.push({input:request.postDataJSON(),key:request.headers()["x-oneearth-operation-key"]});});
const read=async(run,suffix="")=>{const r=await page.request.get(base+"/api/tasks/"+run.input.runId+suffix,{headers:{"X-OneEarth-Operation-Key":run.key}});assert.equal(r.status(),200);return r.json();};
const counters=async()=>{const s=await fetch(control+"/control/state").then(r=>r.json());return {model:s.modelCount,discovery:s.discoveryCount};};
async function until(fn){for(let i=0;i<150;i++){const v=await fn();if(v)return v;await delay(200);}throw Error("Timed out waiting for saved operation result");}
async function submit(query,form){const n=runs.length;await form.input.fill(query);await form.send.click();await until(()=>runs[n]);return runs[n];}
async function showRun(run){const panel=page.getByRole("region",{name:"本会话资料记录",exact:true});
  const button=panel.getByRole("button",{name:"查看本会话资料记录",exact:true});if(await button.count())await button.click();
  const detail=panel.locator('details[data-run-id="'+run.input.runId+'"]');await detail.waitFor({timeout:30000});
  if(await detail.getAttribute("open")===null)await detail.locator("summary").click();return detail;
}
async function terminal(run) {
  assert.ok(run.key);
  const {runId, threadId, messages} = run.input;
  const task = await until(async () => {
    const row = await read(run);
    return row.status === "cancelled" && row;
  });
  assert.equal(task.id, runId);
  assert.equal(task.conversationId, threadId);
  assert.equal(task.turnId, messages.at(-1).id);
  const {rows} = await db.query(`SELECT a.terminal, a.turn_id, a.thread_id,
    (SELECT count(*)::int FROM runtime_agui_events WHERE run_id=a.id AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR')) AS endings
    FROM runtime_agui_runs a WHERE a.id=$1`, [runId]);
  assert.deepEqual(rows, [{terminal:true, turn_id:task.turnId, thread_id:threadId, endings:1}]);
  return task;
}

async function noRecord(form) {
  const query = "开发无归档：请查找地表温度研究资料。";
  const post = async (path, body) => {
    const response = await fetch(control + path, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
    assert.equal(response.status, 200);
  };
  await post("/control/gates", {model:{enabled:true,query}});
  try {
    const run = await submit(query, form);
    const id = run.input.runId;
    await until(async () => (await fetch(control+"/control/state").then(r=>r.json())).gates.model.heldRunIds.includes(id));
    const before = await counters();
    await page.getByRole("button",{name:"取消本轮",exact:true}).click();
    const task = await terminal(run);
    await post("/control/release", {kind:"model"});
    for (let i=0;i<2;i++) {
      if (i) await delay(1400);
      const {rows} = await db.query(`SELECT status, terminal->>'code' AS code, terminal ? 'result' AS result,
        EXISTS(SELECT 1 FROM runtime_operations WHERE body->>'runId'=$1::text) AS operations
        FROM runtime_chat_messages WHERE id=$1::text::uuid`, [id]);
      assert.deepEqual(rows,[{status:"cancelled",code:"cancelled",result:false,operations:false}]);
      await terminal(run);
      const absent = await page.request.get(base+"/api/tasks/"+id+"/record",{headers:{"X-OneEarth-Operation-Key":run.key}});
      assert.equal(absent.status(),404);
      assert.equal((await absent.json()).error,"没有找到已完成的研究记录。");
      assert.deepEqual(await counters(),before);
      assert.equal(runs.length,1);
    }
    assert.deepEqual(errors,[]);
    await writeFile(output+"/no-record.json",JSON.stringify({id,turnId:task.turnId,conversationId:task.conversationId,status:task.status,recordStatus:404,before,after:await counters()}));
  } finally {
    await post("/control/release",{kind:"model"});
    await post("/control/gates",{model:{enabled:false}});
  }
}

async function retained(run, partial, cancelled) {
  const task = await terminal(run);
  const id = task.id;
  const inventory = await read(run,"/operations");
  assert.equal(inventory.runId,id);
  assert.equal(inventory.conversationId,task.conversationId);
  assert.equal(cancelled.operationId,partial.operationId);
  assert.equal(cancelled.result.batchId,partial.operationId);
  const owned = inventory.runtimeOperations.filter(op=>op.operationId===partial.operationId);
  assert.equal(owned.length,1);
  const [op] = owned;
  assert.equal(op.runId,id);
  assert.equal(op.accessRunId,id);
  assert.equal(op.turnId,task.turnId);
  assert.equal(op.conversationId,task.conversationId);
  assert.equal(op.status,"cancelled");
  assert.equal(op.capability,"find_materials");
  assert.deepEqual(op.result.result.items,partial.result.items);
  assert.deepEqual(inventory.operations.map(x=>x.operationId),[partial.operationId]);
  assert.deepEqual(inventory.operations[0].result,cancelled.result);
  const record = await read(run,"/record");
  assert.equal(record.id,id);
  assert.equal(record.turnId,task.turnId);
  assert.equal(record.conversationId,task.conversationId);
  assert.equal(record.question,run.input.messages.at(-1).content);
  const {rows} = await db.query(`SELECT s.checkpoint->'cancelledResult' AS retained,
    e.payload->'result' AS archived, e.seq, t.status
    FROM runtime_tasks t JOIN runtime_steps s USING(id) JOIN runtime_events e USING(id)
    WHERE t.id=$1 AND e.payload->>'code'='cancelled'`, [id]);
  assert.equal(rows.length,1);
  const [row] = rows;
  assert.equal(row.status,"cancelled");
  assert.ok(row.retained);
  for (const batch of row.archived.workspaceDiscoveries ?? []) {
    assert.equal(batch.operationId,partial.operationId);
    assert.equal(batch.batchId,partial.operationId);
    assert.deepEqual(batch.items,partial.result.items);
  }
  assert.deepEqual(row.archived,row.retained);
  assert.deepEqual(record.result,row.archived);
  return {record,seq:row.seq,operationId:op.operationId};
}

try{
  const form=await openQuestion(page,base);
  if(process.argv.includes("--no-record")) {
    await noRecord(form);
  } else {
  const cancel=await submit("开发取消：请整理可保留部分资料的地表温度研究依据。",form);
  const partial=await until(async()=>{const rows=(await db.query(`SELECT o.operation_id AS "operationId",s.checkpoint->'validatedResult' AS result, r.checkpoint ? 'cancelledResult' AS ready FROM runtime_operations o JOIN runtime_steps s ON s.id=o.operation_id JOIN runtime_steps r ON r.id=$1::text::uuid WHERE o.body->>'runId'=$1::text`,[cancel.input.runId])).rows;
    return rows.length===1&&rows[0].ready&&rows[0].result?.items.length===1?rows[0]:undefined;});
  assert.equal(partial.result.complete,false);await page.getByRole("button",{name:"取消本轮",exact:true}).click();
  await until(async()=>{const s=await read(cancel);return s.status==="cancelled";});
  const cancelled=await until(async()=>{const i=await read(cancel,"/operations");return i.operations[0]?.status==="cancelled"?i.operations[0]:undefined;});
  assert.equal(cancelled.result.batchId,partial.result.batchId);assert.equal(cancelled.result.query,partial.result.query);assert.equal(cancelled.result.complete,false);
  assert.deepEqual(cancelled.result.items,partial.result.items);assert.match(cancelled.result.limitation,/取消/u);
  const archived = await retained(cancel,partial,cancelled);
  const stable = await counters();
  await delay(1400);
  assert.deepEqual(await retained(cancel,partial,cancelled),archived);
  assert.deepEqual(await counters(),stable);
  assert.equal(runs.length,1);
  await writeFile(output+"/retained.json",JSON.stringify({runId:cancel.input.runId,recordStatus:200,operationId:archived.operationId,seq:archived.seq,stable}));
  await page.locator("#message-"+cancel.input.runId+"[data-runtime-phase=cancelled]").waitFor();assert.equal(await page.locator("#message-"+cancel.input.runId).count(),1);
  const detail=await showRun(cancel);await detail.getByText(partial.result.items[0].title,{exact:true}).waitFor();await page.screenshot({path:output+"/cancelled-partial.png"});
  const afterCancel=await counters();
  await page.getByLabel("开始新对话",{exact:true}).click();await page.locator('details[data-run-id="'+cancel.input.runId+'"]').waitFor({state:"detached"});
  const other=await page.evaluate(()=>history.state?.oneearthSession);assert.ok(other);assert.notEqual(other,cancel.input.threadId);
  // Reproduce a route entry whose history state remembers a different real local conversation.
  await page.evaluate(runId=>{const url="/?research="+runId;history.replaceState({...history.state,oneearthPath:url},"",url);},cancel.input.runId);
  await page.reload();await questionControls(page,"chat").input.waitFor({timeout:30000});
  const restored=await showRun(cancel);await restored.getByText(partial.result.items[0].title,{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>history.state?.oneearthSession),cancel.input.threadId);
  await page.waitForTimeout(1400);assert.deepEqual(await counters(),afterCancel);assert.equal(runs.length,1);
  assert.deepEqual(await retained(cancel,partial,cancelled),archived);
  await page.screenshot({path:output+"/cancelled-reopened.png"});
  await writeFile(output+"/cancellation.json",JSON.stringify({runId:cancel.input.runId,conversationId:cancel.input.threadId,otherConversation:other,
    workingCheckpoint:partial,cancelledView:cancelled,recordStatus:200,afterCancel,afterReopen:await counters(),submissions:runs.length},null,2)+"\n");
  await page.getByLabel("开始新对话",{exact:true}).click();
  await page.locator('details[data-run-id="'+cancel.input.runId+'"]').waitFor({state:"detached"});
  const independent=await submit("开发独立：请整理一批地表温度资料，并允许后续持续查找。",questionControls(page,"chat"));
  await page.locator("#message-"+independent.input.runId+"[data-runtime-phase=complete]").waitFor({timeout:120000});
  const record=await read(independent,"/record"),inventory=await until(async()=>{const saved=await read(independent,"/operations");return saved.operations.length===2&&saved.operations.some(op=>op.status==="running")?saved:undefined;});
  const pending=inventory.operations.find(op=>op.status==="running");assert.ok(pending);
  const html=await page.locator("#message-"+independent.input.runId).textContent();
  const state=await fetch(control+"/control/state").then(r=>r.json());const remote=state.submissions.find(x=>x.operationId===pending.operationId);assert.ok(remote);
  const beforeLate=await counters();
  const release=await fetch(control+"/control/release",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({remoteId:remote.remoteId})});assert.equal(release.status,200);
  const late=await until(async()=>{const i=await read(independent,"/operations"),op=i.operations.find(x=>x.operationId===pending.operationId);return op?.status==="complete"?op:undefined;});
  assert.equal(late.result?.complete,false,"Finishing the operation must not turn the fixed running source channel into complete material");
  assert.deepEqual(await read(independent,"/record"),record);assert.deepEqual(await counters(),beforeLate);
  assert.equal(await page.locator("#message-"+independent.input.runId).textContent(),html);
  const latePanel=await showRun(independent);await latePanel.getByRole("button",{name:"刷新资料状态",exact:true}).click();
  await latePanel.locator('section[data-operation-id="'+pending.operationId+'"] span[role=status]').getByText("查找部分完成",{exact:true}).waitFor({timeout:30000});
  assert.notEqual(await latePanel.getAttribute("open"),null,"Manual refresh must retain the expanded original operation record");
  await page.screenshot({path:output+"/independent-late.png"});
  assert.deepEqual(errors,[]);
  await writeFile(output+"/result.json",JSON.stringify({purpose:"development retention check, independent acceptance recorded separately",cancelledRun:cancel.input.runId,conversation:cancel.input.threadId,otherConversation:other,
    cancelledOperation:cancelled.operationId,partialItem:cancelled.result.items[0].id,recordStatus:200,independentRun:independent.input.runId,independentOperation:pending.operationId,
    submissions:runs.length,counters:{afterCancel,beforeLate,afterLate:await counters()},errors},null,2)+"\n");
  console.log(JSON.stringify({passed:true,output}));
  }
}catch(error){await page.screenshot({path:output+"/failure.png"}).catch(()=>{});await writeFile(output+"/failure.json",JSON.stringify({error:error.stack,errors,runs:runs.map(x=>x.input.runId)},null,2)+"\n");throw error;}
finally{await browser.close();await db.end();}
