import assert from "node:assert/strict";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {chromium} from "playwright-core";
import {isNativeChatSubmission,nativeChatSubmission} from "./read-native-chat.mjs";
const url = "http://127.0.0.1:5894/";
assert(process.argv.includes("--with-model"),"Requires --with-model on isolated instance");
const dir=".local/audit/live-"+Date.now();
await mkdir(dir,{recursive:true});
const original=(await (await fetch(url+"api/settings/chat-home")).json()).questions;
// Keep research prompts in a local fixture outside the public repository.
const selected=process.argv.includes("--718")
  ? JSON.parse(await readFile(".local/718.json", "utf8")) : [];
assert(Array.isArray(selected) && selected.every(c=>/^[A-Za-z0-9_-]+$/.test(c.key) &&
  Array.isArray(c.turns) && c.turns.length && c.turns.every(q=>typeof q==="string" && q.trim())),
  "Expected an array of {key, turns} in .local/718.json");
const queue=process.argv.includes("--718") ? selected.filter(c=>!process.env.ONEEARTH_CASE||process.env.ONEEARTH_CASE===c.key) :
  original.map((q,i)=>({key:"home"+(i+1),turns:[q]})).filter(c=>!process.env.ONEEARTH_CASE||process.env.ONEEARTH_CASE===c.key);
assert(queue.length,"No recommended questions returned");
console.log("Evidence",dir);
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"});
async function run({key,turns}){
  assert(/^[\w-]+$/.test(key));
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[], requests=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{if(isNativeChatSubmission(r))requests.push(nativeChatSubmission(r))});
  const results=[];
  try{
    await p.goto(url);
    for(const [i,q] of turns.entries()){
      const name=dir+"/"+key+"-"+i;
      const started=Date.now();
      console.log(new Date(started).toISOString(),key,i,"start");
      const input=p.locator(i?"#chat-question-input":"#ask textarea");

      if(!i && key.startsWith("home")){
        await p.locator('[aria-controls="oe-home-questions"]').click();
        await p.getByText(q,{exact:true}).and(p.locator("#oe-home-questions button")).click();
        assert.equal(await input.inputValue(),q);
      }else await input.fill(q);
      const [submitted]=await Promise.all([
        p.waitForRequest(isNativeChatSubmission,{timeout:20000}),input.press("Enter"),
      ]);
      const req=nativeChatSubmission(submitted);
      const sub=req.forwardedProps.oneearth.submission;
      const r={q,run:req.runId,thread:req.threadId,parent:sub.previousTaskId,errors};
      results.push(r);
      assert.equal(req.messages.at(-1).content,q);
      if(i){assert.equal(r.parent,results[i-1].run);assert.equal(r.thread,results[0].thread)}
      await writeFile(dir+"/"+key+".json",JSON.stringify(results,null,2));
      const a=p.locator(".message.assistant").last();
      await p.waitForFunction(({id,n})=>{
        const answer=document.getElementById("message-"+id);
        return document.querySelectorAll(".message.assistant").length>=n && document.querySelectorAll(".message.assistant .oe-turn-actions").length>=n || answer && (answer.matches(".failed")
          || answer.querySelector(".clarification-card,.question-check"));
      },{id:req.runId,n:i+1},{timeout:900000});
      r.elapsedMs=Date.now()-started;
      await p.waitForTimeout(500);
      assert.equal(await a.getAttribute("id"),"message-"+r.run);
      r.ui=await a.innerText();
      r.status=await a.locator(".oe-turn-actions").count()?"rendered":"requires-review";
      r.cards=await a.locator(".result-frame").count();
      r.cites=await a.locator("a.answer-citation").count();
      r.layout=await p.locator(".oe-shell").getAttribute("data-layout");
      await p.screenshot({path:name+".png"});
      console.log(key,i,r.status,r.ui.length,r.cards,r.cites,r.layout);
      await writeFile(dir+"/"+key+".json",JSON.stringify(results,null,2));
      assert.equal(await p.locator(".message.assistant").count(),i+1);
      assert.equal(requests.length,i+1);
      assert.equal(r.status,"rendered");
      assert(r.ui.trim());
      assert.deepEqual(errors,[]);
      if(i===turns.length-1){
        await p.setViewportSize({width:390,height:844});
        await p.waitForTimeout(600);
        await p.screenshot({path:name+"-390.png"});
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
    }
  }catch(e){
    console.log(key,e.message.slice(0,300));process.exitCode=1;
    await p.screenshot({path:dir+"/"+key+"-issue.png"}).catch(()=>{});
  }finally{
    await writeFile(dir+"/"+key+".json",JSON.stringify(results,null,2));await p.close();
  }
}
// Preserve the discovery queue for normal use. No background retries or duplicate submissions.
try{for(const scenario of queue)await run(scenario)}finally{await browser.close()}
