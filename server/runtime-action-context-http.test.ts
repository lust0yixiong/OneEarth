import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {scopedQuestionContext} from "../src/domain/question-scope";
import assert from "node:assert/strict";
import test from "node:test";
import {once} from "node:events";
import {spawn,type ChildProcess} from "node:child_process";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes,randomUUID} from "node:crypto";
import express from "express";
import {Pool,type PoolClient} from "pg";
import {gridSpec,cellAt,emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
test("normal API operation child claim rolls back on killed API and committed child resumes the exact range/query phase",{skip:!fixture,timeout:90000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const scratch=await mkdtemp(join(tmpdir(),"oe-context-http-")),source=process.cwd(),pg=new Pool({connectionString:fixture}),roles:ChildProcess[]=[],errors:string[]=[],modelCalls:any[]=[],heldLocks=new Set<PoolClient>();
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point},filters=emptyFilters();
 const summary={selection,filters,caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null};
 const coverageScope={id:randomUUID(),revision:"d".repeat(64),summary},range={scope:{kind:"grid",place:"正常入口固定范围",selection,coverageScope}};
 const upstream=express();upstream.use(express.json({limit:"2mb",type:["application/json","application/a2a+json"]}));
 upstream.post("/api/coverage/cells",(req,res)=>{assert.equal(req.body.id,coverageScope.id);res.json({revision:coverageScope.revision,watermark:coverageWatermarkFixture(coverageScope.revision),ready:[selection.id],scope:summary,cells:[[selection.id,1]],members:[[selection.id,["haina:1"]]],sourceIds:[[selection.id,["haina:1"]]]});});
 upstream.post("/message:send",(req,res)=>{const {kind,input}=req.body.message.parts[0].data;if(kind==="oneearth.paper.query.v1"){res.json({message:{messageId:randomUUID(),contextId:randomUUID(),role:"ROLE_AGENT",parts:[{data:{kind:"oneearth.paper.result.v1",operation:input.operation,value:{records:[],total:0,nextCursor:null,cached:true,catalog:{complete:true,revision:"fixed",source:"fixture",sourceTotal:0,filteredOut:0,updatedAt:null}}}}]}});return;}assert.equal(kind,"oneearth.haina.catalog.query.v1");res.json({message:{messageId:randomUUID(),contextId:randomUUID(),role:"ROLE_AGENT",parts:[{data:{kind:"oneearth.haina.catalog.result.v1",value:{records:[{id:1,name:"原目录条目",description:"固定元数据",provider:"test",source:"test",version:"original-1",license:"Public",access:"Public",labels:[],card:{tags:[]}}],total:1,nextCursor:null,complete:true,refreshing:false,warning:"",areaId:"fixed",synced:"2026-11-29T00:00:00Z",endpoint:"https://example.test/catalogue"}}}]}});});
 upstream.post("/model",(req,res)=>{
  assert.equal(req.get("authorization"),"Bearer CONTEXT_FIXTURE_ONLY");const input=JSON.parse(req.body.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n")[1]);modelCalls.push(input);
  const ranged=input.session.query==="采用当前选格";let decision:any;
  if(input.phase===0){const capability=ranged?"adopt_research_range":"query_catalogue",targets=ranged?input.targets.ranges:input.targets.catalogueQueries;const entry=Object.entries(targets).find(([,v]:any)=>v.capability===capability);assert.ok(entry);decision={kind:"operations",operations:[{action:{capability,targetRef:entry[0]}}]};}
  else if(input.phase===1){assert.equal(input.receipts.length,1);assert.equal(input.receipts[0].status,"complete");assert.equal(input.receipts[0].capability,ranged?"adopt_research_range":"query_catalogue");const targets=ranged?input.targets.ranges:input.targets.catalogues;const entry=Object.entries(targets).find(([,v]:any)=>!ranged||v.capability==="clear_research_range");assert.ok(entry,"completed source must create a real phase-1 target");decision={kind:"operations",operations:[{action:{capability:ranged?"clear_research_range":"present_catalogue",targetRef:entry[0]}}]};}
  else{assert.ok(ranged);assert.equal(input.phase,2);assert.equal(input.receipts[0].capability,"clear_research_range");assert.equal(input.receipts[0].status,"complete");decision={kind:"answer",message:"已读取原清除回执，原会话继续完成。"};}
  res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"fixed",output_index:0,content_index:0,text:JSON.stringify(decision)})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });
 const upstreamServer=upstream.listen(12105,"127.0.0.1");await once(upstreamServer,"listening");
 const preload=join(scratch,"https-fixture.mjs"),apiScript=join(scratch,"api.mjs");
 await writeFile(preload,`import https from 'node:https';import http from 'node:http';import assert from 'node:assert/strict';import {syncBuiltinESMExports} from 'node:module';https.request=(o,c)=>{assert.equal(o.hostname,'api.deepseek.com');assert.equal(o.path,'/responses');assert.equal(o.headers.authorization,'Bearer CONTEXT_FIXTURE_ONLY');return http.request({...o,protocol:'http:',hostname:'127.0.0.1',port:12105,path:'/model'},c);};syncBuiltinESMExports();`);
 await writeFile(apiScript,`import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';const express=createRequire(process.env.ONEEARTH_CONTEXT_SOURCE+'/package.json')('express');const {createRuntimeApi}=await import(pathToFileURL(process.env.ONEEARTH_CONTEXT_SOURCE+'/server/runtime-api-service.ts').href);const built=await createRuntimeApi(process.env.ONEEARTH_STATE_DIR);const app=express();app.use(built.business);const server=app.listen(12104,'127.0.0.1',()=>console.log('CONTEXT_API_READY'));process.on('SIGTERM',async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await built.close();process.exit(0);});`);
 const env={PATH:"/usr/bin:/bin:/opt/homebrew/bin",HOME:join(scratch,"home"),ONEEARTH_RUNTIME_DATABASE_URL:fixture,ONEEARTH_EXECUTOR_LOOP_ENABLED:"true",DEEPSEEK_API_KEY:"CONTEXT_FIXTURE_ONLY",ONEEARTH_SPATIAL_URL:"http://127.0.0.1:12105",ONEEARTH_DISCOVERY_URL:"http://127.0.0.1:12105",ONEEARTH_STATE_DIR:join(scratch,"state"),ONEEARTH_CONTEXT_SOURCE:source};
 function spawnRole(script:string){const child=spawn(process.execPath,["--import",preload,"--import","tsx",script],{cwd:source,env,stdio:["ignore","pipe","pipe"]});child.stderr!.on("data",v=>errors.push(String(v).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gu,"[qa database]")));roles.push(child);return child;}
 async function api(){const child=spawnRole(apiScript);await new Promise<void>((resolve,reject)=>{child.stdout!.on("data",chunk=>{if(String(chunk).includes("CONTEXT_API_READY"))resolve();});child.once("exit",()=>reject(Error("API exited before ready: "+errors.join("\n"))));});return child;}
 const kill=async(child:ChildProcess,signal:NodeJS.Signals)=>{if(child.exitCode===null&&child.signalCode===null){const exit=once(child,"exit");child.kill(signal);await exit;}};
 t.after(async()=>{for(const lock of heldLocks){await lock.query("ROLLBACK").catch(()=>{});lock.release();}for(const role of roles){role.kill("SIGCONT");await kill(role,"SIGTERM");}upstreamServer.closeAllConnections();await new Promise<void>(r=>upstreamServer.close(()=>r()));await pg.end();await rm(scratch,{recursive:true,force:true});console.log(JSON.stringify({processCleanup:roles.map(p=>({pid:p.pid,exitCode:p.exitCode,signal:p.signalCode})),ports:[12104,12105]}));});
 const until=async(fn:()=>Promise<any>,label:string)=>{const end=Date.now()+25000;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,50));}throw Error(label+"; "+errors.join("\n"));};
 const base="http://127.0.0.1:12104",get=(path:string,key?:string)=>fetch(base+path,{headers:key?{[workspaceDiscoveryAccessHeader]:key}:{},signal:AbortSignal.timeout(30000)});
 let currentApi=await api();const workers=[spawnRole("server/runtime-worker.ts"),spawnRole("server/runtime-worker.ts")];
 for(const ranged of [true,false]){
  const id=randomUUID(),conversationId=randomUUID(),key=randomBytes(32).toString("hex"),page=randomBytes(32).toString("hex"),query=ranged?"采用当前选格":"读取本次明确范围目录，再请求呈现";
  const context={...(ranged?{filters,caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixed"}}:scopedQuestionContext([range.scope as any],null)),workspaceView:{version:1,surface:"earth"}};
  const config={executor:"codex",provider:"deepseek",model:"deepseek-flash"};
  const submission={context,config,workspacePage:{token:page},...(ranged?{workspaceResearchAction:{actionId:randomUUID(),expectedRevision:0,range}}:{})};
  const wire={protocolVersion:"1.0",runId:id,threadId:conversationId,messages:[{id:randomUUID(),role:"user",content:query}],tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission}}};
  const post=(body:unknown,k:string)=>fetch(base+"/api/ag-ui",{method:"POST",headers:{"content-type":"application/json",accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:k},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
  const first=await post(wire,key);assert.equal(first.status,200,first.status===200?undefined:await first.text());const events=(await first.text()).split("\n\n").filter(v=>v.startsWith("data: ")).map(v=>JSON.parse(v.slice(6)));assert.equal(events.at(-1).outcome?.type,"interrupt",JSON.stringify({ranged,ending:events.at(-1)}));
  const inventory=await(await get("/api/tasks/"+id+"/operations",key)).json();assert.equal(inventory.runtimeOperations.length,2);
  const target=inventory.runtimeOperations.find((op:any)=>op.phase===1);assert.equal(target.capability,ranged?"clear_research_range":"present_catalogue");
  const card=await(await get("/api/tasks/"+id+"/record",key)).json();assert.equal(card.interrupt.runtimeAction,true);assert.equal(card.interrupt.status,"pending");
  const childId=randomUUID(),childKey=randomBytes(32).toString("hex"),childWire={...wire,runId:childId,messages:[{id:randomUUID(),role:"user",content:"确认执行"}],resume:[{interruptId:id,status:"resolved",payload:{optionId:"approve"}}],forwardedProps:{oneearth:{version:1,submission:{context,config,workspacePage:{token:page},previousTaskId:id,operationReply:card.interrupt.operation,clarificationReference:{runId:id,accessKey:key}}}}};
  const originalDecision=(await pg.query("SELECT input,decision FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[id])).rows[0];
  const lock=await pg.connect();heldLocks.add(lock);await lock.query("BEGIN");await lock.query("SELECT id FROM runtime_agui_interrupts WHERE id=$1 FOR UPDATE",[id]);
  const blocked=post(childWire,childKey).then(async r=>({status:r.status,text:await r.text()})).catch(e=>({error:String(e.name)}));
  await until(async()=>Number((await pg.query("SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE runtime_agui_interrupts SET consumed_by=%' ")).rows[0].n)>0,"claim did not block at actual original-card UPDATE");
  await kill(currentApi,"SIGKILL");await lock.query("ROLLBACK");lock.release();heldLocks.delete(lock);await blocked;
  assert.equal((await pg.query("SELECT consumed_by FROM runtime_agui_interrupts WHERE id=$1",[id])).rows[0].consumed_by,null);
  assert.equal((await pg.query("SELECT count(*)::int n FROM runtime_chat_messages WHERE id=$1",[childId])).rows[0].n,0);
  assert.equal((await pg.query("SELECT state FROM runtime_operation_steps WHERE operation_id=$1 AND step_id=$2",[target.operationId,card.interrupt.operation.stepId])).rows[0].state,"waiting");
  currentApi=await api();for(const worker of workers)worker.kill("SIGSTOP");
  const retry=post(childWire,childKey).then(async r=>({status:r.status,text:await r.text()})).catch(e=>({error:String(e.name)}));
  await until(async()=>{const row=(await pg.query("SELECT m.status,t.status AS task_status FROM runtime_chat_messages m JOIN runtime_tasks t ON t.id=m.id WHERE m.id=$1",[childId])).rows[0];return row?.status==="handed_off"&&row.task_status==="queued";},"child claim and queue did not commit atomically");
  assert.equal((await pg.query("SELECT consumed_by FROM runtime_agui_interrupts WHERE id=$1",[id])).rows[0].consumed_by,childId);
  await kill(currentApi,"SIGKILL");await retry;for(const worker of workers)worker.kill("SIGCONT");currentApi=await api();
  await until(async()=>{const list=await(await get("/api/tasks/"+childId+"/operations",childKey)).json();const op=list.runtimeOperations?.find((v:any)=>v.operationId===target.operationId);return ranged?op?.status==="complete":op?.steps.some((s:any)=>s.kind==="browser"&&s.state==="waiting");},"original accepted phase did not resume");
  if(ranged){const record=await until(async()=>{const response=await get("/api/tasks/"+childId+"/record",childKey);if(response.status!==200)return;const record=await response.json();return record.result?.message==="已读取原清除回执，原会话继续完成。"&&record;},"range child did not deliver after exact receipt");assert.ok(record);assert.equal((await(await get("/api/workspaces/"+conversationId+"/research-state")).json()).revision,2);}
  else{assert.equal((await fetch(base+"/api/tasks/"+childId,{method:"DELETE",headers:{[workspaceDiscoveryAccessHeader]:childKey}})).status,204);const retained=await(await get("/api/tasks/"+childId+"/operations",childKey)).json();assert.equal(retained.runtimeOperations.find((v:any)=>v.phase===0).status,"complete");assert.equal(retained.runtimeOperations.find((v:any)=>v.phase===0).receipt.result.catalogue.hainaRecords[0].version,"original-1");}
  assert.deepEqual((await pg.query("SELECT input,decision FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[id])).rows[0],originalDecision);
  assert.equal((await pg.query("SELECT count(*)::int n FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1",[id])).rows[0].n,2);
  for(const phase of [0,1])assert.equal(modelCalls.filter(c=>c.session.originRunId===id&&c.phase===phase).length,1,"no original model request may be resent");
  assert.equal((await pg.query("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[childId])).rows[0].owner_id,id);
  assert.doesNotMatch(JSON.stringify(modelCalls),new RegExp(key+"|"+childKey+"|"+page));
 }
 console.log(JSON.stringify({normalApi:true,rangeAndQuery:true,blockedClaimKilledRollback:true,committedChildQueuedBeforeKill:true,originalDecisionsUnchanged:true,originalModelsZeroResend:true}));
});
