import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {cellAt,gridSpec,emptyFilters} from "../src/domain/spatial";
import {readFile} from "node:fs/promises";
import type {ClientRequest,IncomingMessage} from "node:http";
import type https from "node:https";
import {PassThrough,Writable} from "node:stream";
import test from "node:test";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {loadRuntimeModelCatalog} from "./runtime-model-catalog";
import {researchThread} from "./runtime-action-thread";
import {resolveRuntimeAction} from "./runtime-action-admission";
import {discoveryActionDomain} from "./workspace-discovery-action-domain";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {RuntimeActionContext,ExecutorBinding} from "./runtime-action-domain";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import type {V12Turn} from "./runtime-action-research-turn";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";

const revision="flash-structured.v12";
type Parent=NonNullable<Parameters<typeof researchThread>[4]>;
type Wire=RuntimeActionPublicInput&{researchTurn:V12Turn;researchEvidence:{kind:string;ref:string;sentences?:unknown[]}[]};
type Authorized=NonNullable<NonNullable<RuntimeActionContext["body"]>["serverExecutorInput"]>;
const answer=(message:string)=>({kind:"answer",message});
const operation=(query:string)=>({kind:"operations",operations:[{action:{capability:"find_materials",query}}]});
const sample="The measurement interval is a sampling property.";
const url="https://public.example/guide";
function web():RuntimeActionReceipt{
 return {capability:"research_web",operationId:randomUUID(),stepId:randomUUID(),status:"complete",
  result:{mode:"read",complete:false,receiptVersion:1,searches:[
   {engine:"原站读取",kind:"source-read",query:url,requestUrl:url,status:"done",
    hits:[{url,title:"Guide",stage:"page-excerpt",readBy:"platform",snippet:"indexed",pageExcerpt:sample}]},
   {engine:"PDF 原文",kind:"source-read",query:url+".pdf",status:"failed",hits:[],diagnostic:{stage:"source-read",reason:"timeout"}},
  ]}};
}
function fixture(){
 const conversationId=randomUUID();
 let output:unknown,wire:Wire,instructions="";
 const transport=((_options:unknown,receive:(r:IncomingMessage)=>void)=>{
  const chunks:Buffer[]=[];
  return new Writable({write(chunk,_encoding,cb){chunks.push(chunk);cb();},final(cb){
   const text=JSON.parse(Buffer.concat(chunks).toString()).input[1].content[0].text;
   instructions=text.split("ONEEARTH_EXECUTOR_INPUT\n")[0];
   wire=JSON.parse(text.split("ONEEARTH_EXECUTOR_INPUT\n").at(-1));
   const response=Object.assign(new PassThrough(),{statusCode:200,headers:{"content-type":"text/event-stream"}});
   const frame=(type:string,n:number,data:object)=>"data: "+JSON.stringify({type,sequence_number:n,item_id:"unit",output_index:0,content_index:0,...data})+"\n\n";
   const raw=JSON.stringify(output);
   receive(response as unknown as IncomingMessage);
   response.end(frame("response.output_text.delta",0,{delta:raw})+frame("response.output_text.done",1,{text:raw})+
    frame("response.completed",2,{response:{status:"completed"}}));
   cb();
  }}) as unknown as ClientRequest;
 }) as typeof https.request;
 const catalog=loadRuntimeModelCatalog({DEEPSEEK_API_KEY:"offline-fixture-only"});
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport,catalog),catalog);
 const config=registry.configForSelection({executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"});
 const parent=(query:string,previous:string[]=[],prior?:Parent,extra:Partial<Authorized>={})=>{
  const id=randomUUID(),turnId=randomUUID();
  const binding:ExecutorBinding={version:2,conversationId,sessionId:id,originRunId:id,originTurnId:turnId,budgetOwnerId:id,
   adapter:{kind:"codex",id:"flash-structured",revision},config,capabilities:["find_materials","research_web"]};
  binding.adapter.metadata=registry.resolve(binding)!.bindingMetadata?.(config);
  const authorized:Authorized={materials:[],researchRevision:3,...extra,history:previous.slice(-7).map(text=>({role:"user",text}))};
  const context:RuntimeActionContext={operationId:id,stepId:id,actionId:"session",conversationId,accessHash:"private-fixture",confirmed:false,
   executorBinding:binding,frozen:{researchRevision:3},webTargets:{search:true,sources:[]},
   researchThread:researchThread(query,authorized,conversationId,prior?.active_run_id,prior),
   body:{query,turnId,conversationId,serverExecutorInput:authorized} as RuntimeActionContext["body"]};
  return {binding,context,active_turn_id:turnId,active_run_id:id,session_id:id};
 };
 async function decide(p:Parent,reply:unknown,receipts:RuntimeActionReceipt[]=[],extra:Partial<RuntimeActionAdapterInput>={}){
  output=reply;
  const adapter=registry.resolve(p.binding)!;
  const value=await adapter.decide({binding:p.binding,context:p.context,phase:0,callId:"phase.0",receipts,prior:[],...extra},AbortSignal.timeout(4000));
  return {decision:value.decision,input:wire,instructions};
 }
 return {parent,decide,conversationId};
}

test("RC1 ordered acceptance transcript travels through the deployed v12 adapter without editing any question",async t=>{
 const path=new URL("../../evidence/rc1-043/questions.json",import.meta.url);
 const raw=await readFile(path,"utf8").catch((e:NodeJS.ErrnoException)=>{if(e.code==="ENOENT")return;throw e;});
 if(!raw){t.skip("External acceptance transcript unavailable");return;}
 const questions:string[]=JSON.parse(raw);
 assert.equal(questions.length,11);
 const {decide,parent}=fixture();
 // Keep the reply independent of the question. Repeating a request for
 // downloads in an answer can turn it into an unsupported access claim.
 const reply=answer("尚无可核对的缩写和资料。");
 let prior:Parent|undefined;
 for(const [i,q] of questions.entries()){
  const session=parent(q,questions.slice(0,i),prior);
  const first=await decide(session,reply);
  let {input}=first;
  if(i===2){
   const partial=web();
   const malformed={...reply,evidence:[{ref:"W1",sentenceId:"invented"}]};
   await assert.rejects(decide(session,malformed,[partial],{phase:2}),{repair:"source-shape"});
   const correction={phase:3,decisionCorrection:{previousPhase:2,reason:"invalid-shape",repair:"source-shape"}} as const;
   await assert.rejects(decide(session,operation("search again"),[partial],correction),{repair:"answer-focus"});
   const repaired=await decide(session,reply,[partial],correction);
   assert.equal(repaired.decision.kind,"answer");
   assert.equal(repaired.input.query,q);
   assert.deepEqual(repaired.input.capabilities,[]);
  }
  if([0,5,8,9,10].includes(i)){
   assert.equal(first.decision.kind,"operations","expected catalogue admission on turn "+(i+1));
   const [op]=first.decision.operations;
   assert.equal(op.completion,"await-result");
   assert.equal(op.action.capability,"find_materials");
   const resolved=resolveRuntimeAction(op.action,session.context);
   const prepared=await discoveryActionDomain.prepare(null as never,session.context,resolved);
   assert.equal(prepared.kind,"discover-materials");
   assert.equal(prepared.input.researchQuestion,q);
   assert.ok(op.action.query.includes(q));
   if(i>0)assert.ok(op.action.query.includes(questions[0].split("，")[0]));
   if(i>=9)assert.ok(op.action.query.includes(questions[8]));
   if(i===10)assert.ok(!op.action.query.includes(questions[9]));
   const receipt:RuntimeActionReceipt={capability:"find_materials",operationId:session.context.operationId,
    stepId:session.context.stepId,status:"complete",result:{...batch(i+1),query:op.action.query}};
   const result=await decide(session,reply,[receipt],{phase:1,callId:"phase.1",
    prior:[{phase:0,ready:true,input:{phase:0,binding:session.binding,receipts:[]},decision:first.decision}]});
   assert.equal(result.decision.kind,"answer");
   input=result.input;
   assert.equal(input.researchTurn.candidates[0].batchId,receipt.result!.batchId);
  }else assert.equal(first.decision.kind,"answer");
  assert.equal(input.session.adapter.revision,revision);
  assert.equal(input.query,q);
  assert.deepEqual(input.researchTurn.focus.priorUserTurns,questions.slice(0,i));
  assert.equal(input.researchTurn.focus.opening,questions[0]);
  assert.equal(input.researchTurn.focus.previous,questions[i-1]);
  if(i===5)assert.equal(input.researchTurn.focus.returnToGoal,true);
  if(i>=6)assert.ok(input.researchTurn.focus.corrections.includes(questions[6]));
  if(i>=6)assert.equal(input.researchTurn.focus.distinctions.length,1);
  if(i>=8)assert.equal(input.researchTurn.focus.acquisitionRequest,questions[8]);
  assert.equal(input.researchTurn.scopeSource,"unconfirmed");
  assert.ok(!JSON.stringify(input).includes("private-fixture"));
  prior=session;
 }
});

test("v12 source-shape repair cannot issue operations or import another protocol",async()=>{
 const {parent,decide}=fixture();
 const p=parent("请查一下文章，那个概念的英文缩写是什么？");
 const r=web();
 if(r.capability!=="research_web"||!r.result)assert.fail();
 r.result.searches[0].hits[0].pageExcerpt="The field log calls this method Rapid Timing Analysis (RTA).";
 r.result.searches[0].status="partial";
 r.result.searches[1]={engine:"原站读取",kind:"source-read",query:url+"/other",status:"failed",hits:[],
  diagnostic:{stage:"source-read",reason:"timeout"}};
 const response=answer("已读的一篇网页中，缩写为 RTA。尚不能确认其他论文也这样使用。");
 const source={ref:"W1",use:"核对本篇写法",level:"observed"};
 await assert.rejects(decide(p,{...response,evidence:[{...source,sentenceId:"unbound"}]},[r]),{repair:"source-shape"});
 const retry={phase:3,decisionCorrection:{previousPhase:2,reason:"invalid-shape",repair:"source-shape"}} as const;
 const probe=await decide(p,answer("未核实对应缩写。"),[r],retry);
 assert.match(probe.instructions,/"witness":\{"sentenceId"/u);
 assert.doesNotMatch(probe.instructions,/firstAction|audited_method|handoff|reviewed_answer|operations|research_web/);
 assert.deepEqual(probe.input.capabilities,[]);
 const sentenceId=(probe.input.researchEvidence[0].sentences?.[0] as {sentenceId:string}).sentenceId;
 const deliver=(id:string)=>decide(p,{...response,evidence:[{...source,witness:{sentenceId:id}}]},[r],retry);
 const done=await deliver(sentenceId);
 assert.equal(done.decision.kind,"answer");
 assert.match(done.decision.message,/Rapid Timing Analysis/);
 assert.match(done.decision.message,/读取超时/);
 await assert.rejects(deliver("forged"),{repair:"source-witness"});
 for(const attempted of [operation("more records"),{kind:"operations",operations:[{action:{capability:"research_web",
  proposal:{mode:"search",query:"more papers"}}}]},answer("建议准备数据清单，再研究区域。")])
  await assert.rejects(decide(p,attempted,[r],retry),{repair:"answer-focus"});
 await assert.rejects(decide(p,answer("缩写为 XYZ。"),[r],retry),{repair:"research-claim"});
});

test("short lookup rejects another search with reordered keywords while allowing a new targeted read",async()=>{
 const {parent,decide}=fixture(),p=parent("查文献，术语是什么？");
 const search=(query:string)=>({kind:"operations",operations:[{action:{capability:"research_web",proposal:{mode:"search",query}}}]});
 const first=await decide(p,search("delta exchange records"));
 const receipt:RuntimeActionReceipt={operationId:randomUUID(),stepId:randomUUID(),capability:"research_web",status:"complete",
  result:{mode:"search",receiptVersion:1,complete:true,searches:[{kind:"search",engine:"Bing",query:"delta exchange records",
   status:"done",hits:[{url,title:"Guide",snippet:"Entry"}]}]}};
 const phase={phase:1,prior:[{phase:0,input:{binding:p.binding,phase:0,receipts:[]},decision:first.decision,ready:true}]};
 await assert.rejects(decide(p,search("Exchange DELTA records"),[receipt],phase),{repair:"duplicate-search"});
 const read={kind:"operations",operations:[{action:{capability:"research_web",proposal:{mode:"read",sources:[{url}]}}}]};
 assert.equal((await decide(p,read,[receipt],phase)).decision.kind,"operations");
 // Reading has already completed. The v12 final-only guard blocks any
 // subsequent operation, including another read of this exact URL.
 await assert.rejects(decide(p,read,[web()],phase),{code:"EXECUTOR_DECISION_INVALID",repair:"answer-focus"});
});

test("catalogue routing requires existing capability and never bypasses scope, restricted sources or an earlier attempt",async()=>{
 const {parent,decide}=fixture();
 const q="哪些数据集能公开下载？";
 const reply=answer("需核实来源。");
 const unavailable=parent(q);unavailable.binding.capabilities=["research_web"];
 const blocked=parent(q);blocked.context.independentDiscoveryBlocked=true;
 for(const input of [unavailable,blocked,parent("请只查网络，"+q),parent("只在附件里查找数据集"),
  parent("禁止检索，只讨论哪些数据有用"),parent("请先查网络，找不到再查论文，"+q),
  parent("这个数据集是什么意思？"),parent("只比较原表，"+q),parent(q,["只查网络，比较这些数据"]),
  parent("请转述“哪些数据可以下载”")]){
  assert.equal((await decide(input,reply)).decision.kind,"answer",input.context.body?.query);
 }
 const p=parent(q);
 for(const extra of [{phase:1},{humanAnswer:"yes"},{decisionCorrection:{previousPhase:0,reason:"invalid-shape" as const}}]){
  assert.equal((await decide(p,reply,[],extra)).decision.kind,"answer");
 }
 assert.equal((await decide(p,reply,[web()])).decision.kind,"answer");
 const restricted=parent("只查海纳，推荐可下载的数据集");
 const {decision}=await decide(restricted,reply);
 assert.equal(decision.kind,"operations");
 const action=resolveRuntimeAction(decision.operations[0].action,restricted.context);
 assert.equal(action.capability,"find_materials");
 assert.equal(action.query,restricted.context.body?.query);
 const prepared=await discoveryActionDomain.prepare(null as never,restricted.context,action);
 assert.equal(prepared.input.searchScope,"catalogue");
});

test("different disciplines route by request, carrying only the user goal and acquisition condition",async()=>{
 const {parent,decide}=fixture();
 const previous=["研究流域水量平衡，需要哪些资料？","这条备注不应外发","我想获取能公开下载的记录"];
 const p=parent("逐日流量有吗？",previous);
 const {decision}=await decide(p,operation("irrelevant"));
 assert.equal(decision.kind,"operations");
 assert.equal(decision.operations.length,1);
 const {action,completion,cancelScope}=decision.operations[0];
 assert.equal(action.capability,"find_materials");
 assert.equal(completion,"await-result");assert.equal(cancelScope,"run");
 assert.match(action.query,/逐日流量.*流域水量平衡.*公开下载/u);
 assert.doesNotMatch(action.query,/备注|irrelevant/u);
 const receipt:RuntimeActionReceipt={operationId:randomUUID(),stepId:randomUUID(),capability:"find_materials",status:"complete",
  result:{...batch(20),query:action.query}};
 await assert.rejects(decide(p,operation("逐日流量有吗？"),[receipt],{phase:1}),{repair:"repeat-catalogue"});
 const privateTurn=parent("逐日流量有吗？",["研究流域水量，内部资料不出网","可公开下载吗"]);
 assert.equal((await decide(privateTurn,answer("未核实。"))).decision.kind,"answer");
 await assert.rejects(decide(parent("只在附件里查找数据集"),operation("公开资料")),{repair:"table-boundary"});
 const secret=parent("逐日流量有吗？",["研究流域水量，内部资料","可公开下载吗"]);
 const {decision:clean}=await decide(secret,answer("未核实。"));
 assert.equal(clean.kind,"operations");
 const cleanAction=clean.operations[0].action;
 assert.equal(cleanAction.capability,"find_materials");
 assert.doesNotMatch(cleanAction.query,/内部资料|流域水量/u);
});

test("ordinary follow-ups retain context and an explicit topic boundary drops only earlier turns",()=>{
 const previous="研究近岸水体交换";
 const continueWith=(current:string,turns:string[])=>researchThread(current,
  {history:turns.map(text=>({role:"user",text}))},"session");
 assert.deepEqual(continueWith("获取条件呢？",[previous]),{turns:[previous]});
 for(const change of ["开始新课题，核对流域水量","Start a new study","换个话题"]){
  assert.deepEqual(continueWith(change,[previous]),{turns:[],reset:true});
  assert.deepEqual(continueWith("上一个问题呢？",[previous,change,"比较两个时段"]),
   {turns:[change,"比较两个时段"],reset:true});
 }
});

test("only the verified branch carries early raw user constraints beyond the history window",async()=>{
 const {parent,decide}=fixture();
 const turns=["在沿海平原研究河网变化","要求公开下载","请分别解释两种观测","甲和乙是两个概念","补充情况","如何对照","能测量吗","有哪些方法","下一步"];
 let prev:Parent|undefined;
 for(const [i,text] of turns.entries())prev=parent(text,turns.slice(0,i),prev);
 assert.ok(prev);
 const normal=parent("再核对变化率",turns,prev);
 assert.equal(normal.context.researchThread?.turns[0],turns[0]);
 const wrong=structuredClone(prev);wrong.binding.conversationId=randomUUID();
 assert.ok(!parent("继续",turns,wrong).context.researchThread?.turns.includes(turns[0]));
 assert.ok(!parent("继续",turns.slice(-2),prev).context.researchThread?.turns.includes(turns[0]));
 assert.deepEqual(parent("换个话题，研究沙尘",turns,prev).context.researchThread?.turns,[]);
 await assert.rejects(decide(normal,answer("甲与乙完全相同。")),{repair:"research-correction"});
 await decide(normal,answer("甲与乙不能混用。"));
});

test("v12 separates a successful HTML read from a failed PDF and rejects invented claims",async()=>{
 const {parent,decide}=fixture(),p=parent("查证原件和取得条件"),r=web();
 const good=await decide(p,answer("网页已读，PDF 未读取。"),[r]);
 assert.deepEqual(good.input.researchTurn.web.map(x=>[x.kind,x.state,x.reason]),[["page","read",undefined],["pdf","failed","timeout"]]);
 assert.ok(good.decision.kind==="answer"&&good.decision.message.includes("PDF · 读取超时"));
 for(const [message,repair] of [
  ["已读取 PDF。","reading-state"],["该区域不存在数据。","reading-state"],
  ["样本已通过验证。","access-proof"],["目录公开，可直接下载。","access-proof"],
  ["此产品由另一产品派生。","research-claim"],["这是唯一的方法。","research-claim"],
  ["该论文明确指出这一点。","research-claim"],
 ])await assert.rejects(decide(p,answer(message),[r]),{code:"EXECUTOR_DECISION_INVALID",repair});
 await decide(p,answer("现有证据不能证明这是唯一的方法。是否可直接下载仍待核验。"),[r]);
 if(r.capability!=="research_web"||!r.result)assert.fail();
 r.result.searches[0].query=url+"/other";
 const wrong=await decide(p,answer("未核实。"),[r]);
 assert.equal(wrong.input.researchEvidence[0].kind,"web-lead");
 assert.equal(wrong.input.researchTurn.web[0].state,"unverified");
});

test("v12 uses verified place and coverage revision only while the research revision matches",async()=>{
 const {parent,decide}=fixture();
 const grid=gridSpec("h3",2),point:[number,number]=[112,32],selection={id:cellAt(point,grid),point,grid};
 const selectedScope:NonNullable<Authorized["selectedContext"]>["selectedScope"]={
  source:"server-frozen-research",place:"研究区甲",researchRevision:3,coverageRevision:"area-r3",selection,
  summary:{selection,filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}};
 const p=parent("这个范围呢？",["之前浏览了研究区乙"],undefined,{selectedContext:{selectedScope}});
 const {input}=await decide(p,answer("范围已确认。"));
 assert.equal(input.researchTurn.confirmedPlace,"研究区甲");
 assert.equal(input.researchTurn.coverageRevision,"area-r3");
 p.context.frozen={researchRevision:4};
 const next=await decide(p,answer("请核对范围。"));
 assert.equal(next.input.researchTurn.scopeSource,"unconfirmed");
 assert.equal(next.input.researchTurn.confirmedPlace,undefined);
});

test("v12 native PDF selection binds a physical page, with a separate failed page request",async()=>{
 const {decide,parent}=fixture(),p=parent("解释一下这份文档的定义。");
 const r=web();
 if(r.capability!=="research_web"||!r.result)assert.fail();
 const pdf=url+".pdf";
 r.result.searches[0]={engine:"PDF 原文",status:"partial",kind:"source-read",query:pdf,requestUrl:pdf,hits:[
  {url:pdf,title:"Manual",readBy:"platform",stage:"pdf-excerpt",snippet:"Entry",
   pageExcerpt:"[PDF 第 7 页；文本字符 1–"+sample.length+"；局部片段 1] "+sample+"\n[检查范围] Only metadata."}]};
 r.result.searches[1].query=url+"/other.pdf";
 const {input}=await decide(p,answer("仅核实其中一段。"),[r]);
 const sentences=input.researchEvidence[0].sentences as Array<{sentenceId:string;text:string}>;
 assert.equal(sentences.length,1);assert.equal(sentences[0].text,sample);
 const selected={ref:"W1",use:"定位原件正文",level:"observed",witness:{sentenceId:sentences[0].sentenceId}};
 const result=await decide(p,{...answer("已读的 PDF 节选仅涉及这一测量。"),evidence:[selected]},[r]);
 assert.equal(result.decision.kind,"answer");
 assert.deepEqual(result.decision.researchEvidence?.[0].witness,{quote:sample,locator:{kind:"page",value:"7"}});
 await assert.rejects(decide(p,{...answer("所有 PDF 都已经读取。"),evidence:[selected]},[r]),{repair:"reading-state"});
 await assert.rejects(decide(p,{...answer("报告所示。"),evidence:[{...selected,witness:{sentenceId:"invalid"}}]},[r]),{repair:"source-witness"});
});

function batch(n:number):WorkspaceDiscoveryResult{
 return {batchId:randomUUID(),query:"Query "+n,complete:true,receiptVersion:1,items:[
  {kind:"dataset",id:"haina:"+n,title:"Layer "+n,source:"Catalogue",catalogue:{level:"catalogue-metadata",
   access:"public",version:"R"+n,reportedCoverage:"coastal",reportedYears:[2000,2020]}}]};
}
test("existing results bind a single batch; the selected table cannot silently acquire unrelated items",async()=>{
 const {parent,decide}=fixture(),materials=[batch(41),batch(42)];
 const materialContexts=materials.map(m=>({operationId:randomUUID(),batchId:m.batchId,researchRevision:3}));
 const p=parent("已有的数据可以支持什么分析？",[],undefined,{materials,materialContexts});
 const {input}=await decide(p,answer("可先核查 [[来源:2]] 的登记信息。"));
 const [row]=input.researchTurn.candidates;
 assert.equal(row.entryId,"haina:42");assert.equal(row.batchId,materials[1].batchId);
 assert.equal(row.catalogueAccess,"public");assert.equal(row.download,"unverified");assert.equal(row.sample,"unverified");
 assert.equal(row.reportedUtcWindow,undefined);
 await assert.rejects(decide(p,answer("直接使用 [[来源:1]]。")),{repair:"table-boundary"});
 await assert.rejects(decide(p,operation(materials[1].query)),{repair:"repeat-catalogue"});
 const table=parent("只比较原表内的对象",[],undefined,{materials,materialContexts,selectedContext:{selectedAnswer:{
  origin:"prior-assistant-table",table:1,rows:[1],data:[["名称","时段"],["Layer 42","未知"]],description:"用户指定的原表行"}}});
 await assert.rejects(decide(table,operation("new products")),{repair:"table-boundary"});
 await assert.rejects(decide(table,answer("推荐 ZEBRA99。")),{repair:"table-boundary"});
 await assert.rejects(decide(table,answer("| 产品 | 范围 |\n|---|---|\n| Layer 41 | 未知 |")),{repair:"table-boundary"});
 await decide(table,answer("Layer 42 的时段未知。"));
 await decide(table,answer("采用 PCA 比较各行，使用 RMSE 核对误差。"));
 await decide(table,answer("| 指标名称 | 用途 |\n|---|---|\n| RMSE | 比较误差 |"));
});

test("a pinned older batch wins, new items keep the current source and a paper remains only a lead",async()=>{
 const {parent,decide}=fixture();
 const a=batch(41),b=batch(42),c=batch(43);
 const materialContexts=[a,b].map(m=>({operationId:randomUUID(),batchId:m.batchId,researchRevision:3}));
 const p=parent("对照已有资料",[],undefined,{materials:[a,b],materialContexts});
 p.context.selectedDiscovery={operationId:materialContexts[0].operationId,batchId:a.batchId};
 const pinned=await decide(p,answer("推荐先检查 [[来源:1]] 。"));
 assert.equal(pinned.input.researchTurn.candidates[0].entryId,"haina:41");
 await assert.rejects(decide(p,answer("先查 [[来源:2]]。")),{repair:"table-boundary"});
 const next=parent("补查新的候选",[],undefined,{materials:[a,b],materialContexts});
 c.items.push({kind:"paper",id:"earthnano:"+"1".repeat(64),title:"Study",source:"Catalogue",
  catalogue:{level:"literature-index",datasetTitle:"Study data",datasetDoi:"10.1234/example"}});
 const receipt:RuntimeActionReceipt={operationId:randomUUID(),stepId:randomUUID(),capability:"find_materials",status:"complete",result:c};
 const out=await decide(next,answer("建议核对 [[来源:1]]。"),[receipt]);
 assert.equal(out.input.researchTurn.candidates.length,1);
 assert.equal(out.input.researchTurn.candidates[0].operationId,receipt.operationId);
 assert.equal(out.input.researchTurn.candidates[0].added,true);
 assert.equal(out.input.researchTurn.literature[0].reportedDoi,"10.1234/example");
 assert.equal(out.input.researchTurn.literature[0].download,"unverified");
 assert.ok(out.decision.kind==="answer"&&out.decision.message.includes("本轮检索新增")&&out.decision.message.includes("haina:43"));
});

test("a previous scope revision is not a present candidate; a new explicit topic starts with no prior batch",async()=>{
 const {parent,decide}=fixture();
 const a=batch(45);
 const materialContexts=[{operationId:randomUUID(),batchId:a.batchId,researchRevision:2}];
 const p=parent("比较已有资料",[],undefined,{materials:[a],materialContexts});
 await assert.rejects(decide(p,answer("采用 [[来源:1]]。")),{repair:"table-boundary"});
 materialContexts[0].researchRevision=3;
 const other=parent("换个话题，分析另一地区",["旧区域"],undefined,{materials:[a],materialContexts});
 const {input}=await decide(other,answer("请明确新区。"));
 assert.deepEqual(input.researchTurn.activeBatches,[]);
 assert.deepEqual(input.researchTurn.focus.priorUserTurns,[]);
});

test("an initial keyword batch retains distinct permitted proposals; reordered variants do not erase the first search",async t=>{
 const {parent,decide}=fixture();
 const p=parent("请查文章，横向交换的英文缩写是什么？");
 const queries=["delta exchange records","records exchange delta","tidal exchange abbreviation"];
 const result=await decide(p,{kind:"operations",operations:queries.map(query=>({action:{capability:"research_web",proposal:{mode:"search",query}}}))});
 assert.equal(result.decision.kind,"operations");
 if(result.decision.kind==="operations"){
  assert.equal(result.decision.operations.length,2);
  assert.deepEqual(result.decision.operations.map(({action})=>action.capability==="research_web"&&action.proposal.mode==="search"&&action.proposal.query),[queries[0],queries[2]]);
 }
});

test("a question assessing existing data returns a scoped answer without opening another data search",async()=>{
 const {parent,decide}=fixture();
 const p=parent("已有的数据能否支持这个结论？");
 const out=await decide(p,answer("证据不足，须核对观测时段。"));
 assert.equal(out.input.researchTurn.mode,"existing");
 assert.deepEqual(out.input.capabilities,[]);
 assert.equal(out.decision.kind,"answer");
});

test("a scoped material query with results can be assessed directly, explicit original reading remains available",async()=>{
 const {parent,decide}=fixture();
 const request="哪些风速数据能用？";
 const receipt:RuntimeActionReceipt={operationId:randomUUID(),stepId:randomUUID(),capability:"find_materials",status:"complete",result:{...batch(20),query:request}};
 const simple=await decide(parent(request),answer("目录仅登记该产品。"),[receipt],{phase:1});
 assert.deepEqual(simple.input.capabilities,[]);
 const full=await decide(parent(request+"请再检索官网原文。"),answer("目录登记情况待核。"),[receipt],{phase:1});
 assert.ok(full.input.capabilities.length>0);
});

test("assessment writer sees the active batch without stale product names while validation retains full inventory",async()=>{
 const {parent,decide}=fixture(),materials=[batch(41),batch(42)];
 const materialContexts=materials.map(m=>({operationId:randomUUID(),batchId:m.batchId,researchRevision:3}));
 const p=parent("已有数据能否解决问题？",[],undefined,{materials,materialContexts});
 const {input}=await decide(p,answer("仅有登记线索，观测文件尚需核实。"));
 assert.deepEqual(input.capabilities,[]);
 assert.ok(JSON.stringify(input).includes("Layer 42"));
 assert.ok(!JSON.stringify(input).includes("Layer 41"));
 await assert.rejects(decide(p,answer("建议使用 Layer 41。")),{repair:"table-boundary"});
});

test("access status is rendered from bound results only and never certifies the file",async()=>{
 const {parent,decide}=fixture(),p=parent("可以获取哪些数据集？"),result=batch(4);
 const r:RuntimeActionReceipt={operationId:result.batchId,stepId:randomUUID(),capability:"find_materials",status:"complete",result};
 const request=answer("Layer 4 只有登记信息。");
 const reply=await decide(p,request,[r],{phase:1});
 assert.equal(reply.decision.kind,"answer");
 if(reply.decision.kind==="answer"){
   assert.match(reply.decision.message,/1 条目录标称公开/);
   assert.match(reply.decision.message,/未核实文件下载/);
 }
 await assert.rejects(decide(p,answer("已成功下载。"),[r],{phase:1}),{repair:"access-proof"});
 const missing=await decide(p,request,[{...r,status:"failed"}],{phase:1});
 assert.equal(missing.decision.kind,"answer");
 if(missing.decision.kind==="answer")assert.doesNotMatch(missing.decision.message,/目录标称公开/);
});

test("RC2 repairs citation and file claims with an evidence gap and still validates the response",async()=>{
 const {parent,decide}=fixture(),p=parent("这个观测量有本地速率产品吗？");
 for (const repair of ["claim","access-proof"] as const) {
  const correction={phase:3,decisionCorrection:{previousPhase:2,reason:"invalid-shape",repair}} as const;
  const response=await decide(p,answer("现有线索不足以确认局地速率产品。仍须核对文件、覆盖和版本。"),[web()],correction);
  assert.equal(response.decision.kind,"answer");
  assert.match(response.instructions,/不附加其他字段/);
  assert.match(response.instructions,/不作论文归因/);
  await assert.rejects(decide(p,answer("文件可以直接下载。"),[web()],correction),{repair:"access-proof"});
  await assert.rejects(decide(p,operation("repeat search"),[web()],correction),{code:"EXECUTOR_DECISION_INVALID"});
 }
});

import {decisionLayout,separateLayout} from "./answer-layout";
test("RC3 v12 answers carry an optional layout without changing evidence or allowing new actions",async()=>{
 const {parent,decide}=fixture(),p=parent("请说明两项资料的差别");
 const composition={view:"table",after:"先核对当地资料",highlights:["Velocity sample"]};
 const value=await decide(p,{...answer("先核对当地资料。"),composition});
 assert.match(value.instructions,/composition/u);
 assert.deepEqual(decisionLayout(value.decision),composition);
 assert.equal(Object.hasOwn(value.decision,"composition"),false);
 const invalid=await decide(p,{...answer("先核对当地资料。"),composition:{...composition,actions:["download"]}});
 assert.equal(decisionLayout(invalid.decision),undefined);
 const operation=JSON.stringify({kind:"operations",composition});
 assert.equal(separateLayout(operation).raw,operation);
 await assert.rejects(decide(p,{...answer("文件可以直接下载。"),composition}),{repair:"access-proof"});
});
test("RC3 v12 invalid-JSON retry preserves the explicit layout protocol and escaped paragraph example",async()=>{
 const {parent,decide}=fixture();
 const p=parent("查找有依据的资料");
 const layout={view:"resources",after:"先核对资料时段",highlights:[]};
 const retry={phase:1,decisionCorrection:{previousPhase:0,reason:"invalid-json"}} as const;
 const v=await decide(p,{...answer("先核对资料时段。\n\n已保留原记录。"),composition:layout},[],retry);
 const example=v.instructions.split("\n").find(l=>l.startsWith('{"kind":"answer"')&&l.includes('"composition"'));
 assert.ok(example);assert.match(JSON.parse(example).message,/\n\n/);
 assert.deepEqual(decisionLayout(v.decision),layout);
});
