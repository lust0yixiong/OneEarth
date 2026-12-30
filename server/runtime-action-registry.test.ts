import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import type {ClientRequest,IncomingMessage} from "node:http";
import type https from "node:https";
import {PassThrough,Writable} from "node:stream";
import {createRuntimeModelCatalog,loadRuntimeModelCatalog,type RuntimeModel} from "./runtime-model-catalog";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {buildRuntimeActionPublicInput,publicRuntimeActionReceipt} from "./runtime-action-public-input";
import {readOriginalRuntimeReceipts} from "./runtime-action-receipt-read";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {ExecutorBinding} from "./runtime-action-domain";
import {evidenceContinuityRevision,workPlanResearchRevision,type ResearchBranchContext} from "./research-summary";
import type {ResearchContinuityAnswer} from "./runtime-action-executor";
const id=randomUUID(),binding:ExecutorBinding={version:2,originRunId:id,originTurnId:randomUUID(),conversationId:randomUUID(),sessionId:id,budgetOwnerId:id,
 adapter:{kind:"codex",id:"flash-structured",revision:"flash-structured.v3",metadata:{binaryPath:"/private/secret"}},config:{executor:"codex",model:"deepseek-flash",provider:"deepseek",endpoint:"https://private.example"},capabilities:["find_materials"]};
const receipt={operationId:randomUUID(),stepId:randomUUID(),capability:"present_catalogue" as const,status:"complete" as const,result:{status:"applied",sourceRunId:randomUUID(),publishedRevision:"original-version",sourceBatchId:randomUUID(),observedRows:[{id:"row-original",value:42}]}};
const input=():RuntimeActionAdapterInput=>({binding,context:{operationId:id,stepId:id,conversationId:binding.conversationId,actionId:id,accessHash:"privatehash",confirmed:false,frozen:{researchRevision:3},catalogueQueryTargets:{"scope:original":{capability:"query_catalogue",expectedResearchRevision:3,scope:{coverageScope:{id:"protected-scope-handle",revision:"v1",summary:{verified:true}}} as any}},body:{query:"当前原问题",serverExecutorInput:{researchRevision:3,materials:[],materialContexts:[],selectedContext:{selectedScope:{source:"server-frozen-research",researchRevision:3,coverageRevision:"v1"}}}} as any},phase:2,callId:"phase.2",receipts:[receipt],prior:[{phase:1,input:{binding,receipts:[receipt]},decision:{kind:"answer",message:"原决定"}}]});
test("registry resolves exact old Flash binding without confusing UI Codex with native",()=>{
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters());assert.equal(registry.resolve({...binding,adapter:{kind:"codex",revision:"flash-structured.v2"}})?.capabilities.transport,"flash-structured");
 assert.equal(registry.resolve({...binding,adapter:{kind:"codex",id:"codex-native",revision:"flash-structured.v2"}}),undefined);
 const profile=registry.profiles()[0];assert.equal(profile.label,"OneEarth 内置执行器");assert.equal(profile.config.adapterId,profile.id);assert.doesNotMatch(JSON.stringify(profile),/endpoint|privatehash|binaryPath|binarySha/);
 assert.throws(()=>registry.select({executor:"codex",provider:"native",model:"unregistered"}),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
 assert.throws(()=>registry.select({...binding.config,adapterId:"codex-native"}),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
});
test("independent model directory routes across executors by protocol and capabilities",()=>{
 const flashModel=loadRuntimeModelCatalog({DEEPSEEK_API_KEY:"fixture-only"}).models[0];
 const model=(service:string,id:string,protocol:RuntimeModel["protocol"],capabilities:RuntimeModel["capabilities"]):RuntimeModel=>
  ({...flashModel,modelServiceId:service,modelId:id,serviceLabel:service,protocol,capabilities});
 const catalog=createRuntimeModelCatalog([flashModel,model("relay","both","responses",["tool-calling","structured-text"]),
  model("relay","another","responses",["tool-calling"]),model("second-relay","both","messages",["tool-calling"])]);
 const flash=flashRuntimeActionAdapters(undefined,catalog).find(adapter=>adapter.capabilities.identity.revision===evidenceContinuityRevision)!;
 const native=(kind:"codex"|"claude",protocol:"responses"|"messages"):typeof flash=>({...flash,
  capabilities:{...flash.capabilities,identity:{id:kind+"-native",revision:"native.v1"},executor:kind,transport:kind==="codex"?"codex-app-server":"claude-stream-json"},
  selection:{executorId:kind,requires:{protocol,capability:"tool-calling"}},
  accepts:config=>config.executor===kind&&config.provider==="native"});
 const codex=native("codex","responses"),claude=native("claude","messages"),registry=createRuntimeActionRegistry([flash,codex,claude],catalog);
 const input=(executorId:"oneearth"|"codex"|"claude",modelServiceId:string,modelId:string)=>({executorId,modelServiceId,modelId});
 const builtin=registry.configForSelection(input("oneearth","relay","both"));
 assert.equal(builtin.provider,undefined);assert.equal(registry.select(builtin),flash);
 assert.equal(registry.select(registry.configForSelection(input("codex","relay","both"))),codex);
 const another=registry.configForSelection(input("codex","relay","another"));
 assert.equal(another.model,"another");assert.equal(registry.select(another),codex);
 assert.equal(registry.select(registry.configForSelection(input("claude","second-relay","both"))),claude);
 for(const incompatible of [input("codex","second-relay","both"),input("oneearth","relay","another"),input("codex","relay","absent")])
  assert.throws(()=>registry.configForSelection(incompatible),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
 const publicListing={models:registry.models(),profiles:registry.profiles(),executors:registry.executors()};
 assert.equal(publicListing.models.length,4);assert.equal(publicListing.profiles.length,5);assert.equal(publicListing.executors.length,3);
 assert.doesNotMatch(JSON.stringify(publicListing),/token|credentialEnv|api.deepseek.com|fixture-only/);
 assert.equal(createRuntimeActionRegistry([codex]).executors()[0].id,"codex");
 assert.deepEqual(createRuntimeActionRegistry([codex]).profiles(),[]);
 const unavailable=createRuntimeActionRegistry([{...flash,available:()=>({available:false,reason:"服务端未配置"})}],catalog);
 assert.deepEqual(unavailable.executors()[0].availability,{state:"unavailable",reason:"服务端未配置"});
 assert.deepEqual(createRuntimeActionRegistry([codex]).executors()[0].availability,{state:"available"});
 assert.throws(()=>unavailable.configForSelection(input("oneearth","deepseek","deepseek-flash")),{code:"EXECUTOR_ADAPTER_UNAVAILABLE",message:"服务端未配置"});
});
test("versioned Flash adapters preserve legacy decisions and bind V12 evidence, updates and retained findings",async()=>{
 let fixedOutput="";
 const wires:Array<{input:Array<{content:Array<{text:string}>}>;text?:unknown;response_format?:unknown}>=[];
 const transport=((_options:unknown,receive:(response:IncomingMessage)=>void)=>{
  const chunks:Buffer[]=[];
  return new Writable({
   write(chunk:Buffer,_encoding,callback){chunks.push(chunk);callback();},
   final(callback){
    wires.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    const response=Object.assign(new PassThrough(),{statusCode:200,headers:{"content-type":"text/event-stream"}});
    const frame=(type:string,sequence_number:number,data:object)=>"data: "+JSON.stringify({
     type,sequence_number,item_id:"fixed",output_index:0,content_index:0,...data,
    })+"\n\n";
    const cut=Math.floor(fixedOutput.length/2);
    receive(response as unknown as IncomingMessage);
    response.end(frame("response.output_text.delta",0,{delta:fixedOutput.slice(0,cut)})+
     frame("response.output_text.delta",1,{delta:fixedOutput.slice(cut)})+
     frame("response.output_text.done",2,{text:fixedOutput})+
     frame("response.completed",3,{response:{status:"completed"}}));
    callback();
   },
  }) as unknown as ClientRequest;
 }) as typeof https.request;
 const catalog=loadRuntimeModelCatalog({DEEPSEEK_API_KEY:"fixture-only"});
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport,catalog),catalog);
 const config=registry.configForSelection({executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"});
 assert.equal(registry.select(config).capabilities.identity.revision,evidenceContinuityRevision);
 const original=input();
 async function decide(revision:string,output:string,decisionCorrection?:RuntimeActionAdapterInput["decisionCorrection"]){
  fixedOutput=output;
  const binding={...original.binding,config,adapter:{kind:"codex" as const,id:"flash-structured",revision}};
  const adapter=registry.resolve(binding);
  assert.ok(adapter);
  const value=await adapter.decide({...original,decisionCorrection,binding:{...binding,adapter:{...binding.adapter,metadata:adapter.bindingMetadata?.(config)}}},AbortSignal.timeout(3000));
  return value.decision;
 }
 const v4="flash-structured.v4",v5="flash-structured.v5";
 const heading="Content-Type: text/markdown";
 const example=String.raw`## 复验

采用 $\Delta x=\sqrt{a^2+b^2}$，保留“引号”。

{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"仅作为正文的示例"}}]}`;
 for(const newline of ["\n","\r\n"]){
  assert.deepEqual(await decide(v5,heading+newline+newline+example),{kind:"answer",message:example});
 }
 await assert.rejects(decide(v4,heading+"\n\n"+example),{code:"EXECUTOR_DECISION_INVALID",issue:"invalid-json"});
 const nearLimit="字".repeat(16000);
 assert.deepEqual(await decide(v5,heading+"\n\n"+nearLimit),{kind:"answer",message:nearLimit});
 await assert.rejects(decide(v5,heading+"\n\n"+nearLimit+"字"),{code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-message"});
 for(const raw of [example,heading+"\n\n ",heading+"\n"+example,"content-type: text/markdown\n\n"+example]){
  await assert.rejects(decide(v5,raw),{code:"EXECUTOR_DECISION_INVALID"});
 }
 const json=JSON.stringify({kind:"answer",message:example});
 for(const revision of [v4,v5] as const)assert.deepEqual(await decide(revision,json),{kind:"answer",message:example});
 const action={kind:"operations",operations:[{action:{capability:"find_materials",query:"固定检索问题"}}]};
 assert.equal((await decide(v5,JSON.stringify(action))).kind,"operations");
 await assert.rejects(decide(v5,JSON.stringify({...action,message:"不能混合正文和动作"})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"operations-envelope"});
 assert.ok(wires.every(wire=>wire.text===undefined&&wire.response_format===undefined));
 const prompts=wires.map(wire=>wire.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n")[0]);
 assert.match(prompts[0],/Content-Type: text\/markdown/u);
 assert.doesNotMatch(prompts[0],/"operationIds":\["原operationId"\]/u);
 assert.doesNotMatch(prompts[2],/Content-Type: text\/markdown/u);
 assert.match(prompts[2],/每次只输出一个JSON/u);
 const summary={goal:"比较两站的观测范围",constraints:["同一时制"],findings:["目录只有产品说明"],openQuestions:["站号未核实"]};
 const draft={kind:"answer",message:heading+"\n\n现有记录不足以配对。",researchSummary:summary};
 const v6="flash-structured.v6";
 assert.deepEqual(await decide(v6,JSON.stringify(draft)),{kind:"answer",message:"现有记录不足以配对。",researchSummary:summary});
 assert.deepEqual(await decide(v6,JSON.stringify({...draft,researchSummary:{bad:true}})),{kind:"answer",message:"现有记录不足以配对。"});
 await assert.rejects(decide(v5,JSON.stringify(draft)),{code:"EXECUTOR_DECISION_INVALID"});
 await assert.rejects(decide(v6,JSON.stringify({...action,researchSummary:summary})),{code:"EXECUTOR_DECISION_INVALID"});
 assert.deepEqual(await decide(v6,heading+"\n\n"+example),{kind:"answer",message:example});
 const v7="flash-structured.v7";
 const corrected={previousPhase:1,reason:"invalid-json"} as const;
 const lastPrompt=()=>{
  const request=wires.at(-1);
  assert.ok(request);
  return request.input[1].content[0].text;
 };
 assert.deepEqual(await decide(v7,JSON.stringify(draft)),{kind:"answer",message:"现有记录不足以配对。",researchSummary:summary});
 assert.doesNotMatch(lastPrompt(),/上一阶段的回复格式未通过校验/u);
 assert.equal((await decide(v7,JSON.stringify(action),corrected)).kind,"operations");
 assert.match(lastPrompt(),/上一阶段的回复格式未通过校验/u);
 assert.equal((await decide(v6,JSON.stringify(action),corrected)).kind,"operations");
 assert.doesNotMatch(lastPrompt(),/上一阶段的回复格式未通过校验/u);
 await assert.rejects(decide("flash-structured.v12",JSON.stringify(action),
  {previousPhase:6,reason:"invalid-shape",repair:"source-witness"}),{code:"EXECUTOR_DECISION_INVALID",repair:"answer-focus"});
 assert.match(lastPrompt(),/引文、定位或观测值未通过核验/);
 assert.doesNotMatch(lastPrompt(),/原件身份未绑定|audited_method|firstAction/);
 assert.deepEqual(JSON.parse(lastPrompt().split("ONEEARTH_EXECUTOR_INPUT\n").at(-1)!).capabilities,[]);
 assert.equal((await decide("flash-structured.v12",JSON.stringify({kind:"answer",message:"未取得可核对的原文。"}),
  {previousPhase:6,reason:"invalid-shape",repair:"source-witness"})).kind,"answer");
 {
  const bound:ExecutorBinding={...binding,config,capabilities:["research_web"],adapter:{kind:"codex",id:"flash-structured",revision:"flash-structured.v28"}};
  const adapter=registry.resolve(bound)!;
  bound.adapter.metadata=adapter.bindingMetadata?.(config);
  const url="https://public.example/humidity",quote="Sampling intervals do not establish vertical resolution.";
  const phase:RuntimeActionAdapterInput={...original,binding:bound,phase:6,callId:"phase.6",
   prior:[{phase:5,ready:true,input:{phase:5,binding:bound,receipts:[]},decision:{kind:"record_research_audit",
    brief:{target:"核对湿度廓线",method:{kind:"limited_delivery",state:"limited",scope:"间隔不足以证明分辨率。",
     plan:{work:"检查平均核",deliverable:"响应表",readyWhen:"仪器相符"}},evidence:{claims:"有采样间隔",limits:"缺少平均核"},action:"核实响应"}}}],
   receipts:[{operationId:randomUUID(),stepId:randomUUID(),capability:"research_web",status:"complete",
    result:{mode:"read",complete:true,receiptVersion:1,searches:[{kind:"source-read",engine:"原站读取",query:url,requestUrl:url,status:"done",
     hits:[{url,title:"Humidity",snippet:"Not evidence",stage:"page-excerpt",readBy:"platform",pageExcerpt:quote}]}]}}]};
  const select=async(source:unknown)=>{
   fixedOutput=JSON.stringify({kind:"reviewed_answer",review:{method:"limited",evidence:"limited",context:"supported",action:"supported",check:"待核原件"},
    answer:{kind:"audited_method",ref:"L1",sources:[source]}});
   return (await adapter.decide(phase,AbortSignal.timeout(3000))).decision as ResearchContinuityAnswer;
  };
  await assert.rejects(select({ref:"W1",sentenceId:"invented"}),{repair:"source-witness"});
  const data=JSON.parse(lastPrompt().split("ONEEARTH_EXECUTOR_INPUT\n").at(-1)!);
  const {ref,sentences}=data.researchEvidence[0];
  assert.equal(sentences[0].text,quote);
  const choice={ref,sentenceId:sentences[0].sentenceId};
  const answer=await select(choice);
  assert.deepEqual(answer.researchEvidence?.[0].witness,{quote});
  assert.equal(answer.researchEvidence?.[0].document?.actualUrl,url);
  assert.ok(answer.message.includes(quote)&&!answer.message.includes(choice.sentenceId));
  await assert.rejects(select({...choice,witness:{quote:"fake"}}),{repair:"source-witness"});
 }
 const v8="flash-structured.v8";
 assert.deepEqual(await decide(v8,JSON.stringify(draft)),{kind:"answer",message:"现有记录不足以配对。",researchSummary:summary});
 assert.match(lastPrompt(),/按来源系统和原条目 ID 去重/u);
 await assert.rejects(decide(v8,heading+"\n\n核对 [[来源:42]]"),{code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-message"});
 assert.deepEqual(await decide(v7,heading+"\n\n[[来源:42]]"),{kind:"answer",message:"[[来源:42]]"});
 const dataset={id:"haina:10",kind:"dataset",title:"首份原表目录",source:"原发布单位",url:"https://cn.zero2x.org/data-hub/portal/dataset?id=10&lang=zh",catalogue:{level:"catalogue-metadata",version:"7"}} as const;
 const originalOperation=randomUUID(),originalBatch=randomUUID();
 original.receipts.push({capability:"find_materials",operationId:originalOperation,stepId:randomUUID(),status:"complete",result:{batchId:originalBatch,query:"查询两份资料",complete:true,items:[dataset]}});
 const message="先取 [[来源:1]]，随后查单位。[[目录统计]]。";
 for(const output of [JSON.stringify({kind:"answer",message}),heading+"\n\n"+message]){
  const answer=await decide(v8,output);
  assert.ok(answer.kind==="answer");
  assert.match(answer.message,/首份原表目录.*haina:10.*目录版本 7/u);
  assert.match(answer.message,/1 批目录记录，1 条次，按来源及条目 ID 去重后核定 1 项/u);
  assert.doesNotMatch(answer.message,/\[\[目录|\[\[来源/u);
  const deliveredInput=JSON.parse(lastPrompt().split("ONEEARTH_EXECUTOR_INPUT\n").at(-1)!);
  assert.equal(deliveredInput.catalogueFacts.entries[0].catalogueVersion,"7");
 }
 const v9="flash-structured.v9";
 const step={kind:"handoff",message:"现有来源可用于准备。",firstAction:{sources:[1],work:"取原表看单位。",deliverable:"字段对照表",readyWhen:"同年且样本能一一匹配"}};
 const handoff=await decide(v9,JSON.stringify(step),corrected);
 assert.match(lastPrompt(),/下面五种格式任选其一/u);
 assert.doesNotMatch(lastPrompt(),/researchEvidence|researchUpdate/u);
 assert.doesNotMatch(lastPrompt(),/下面四种格式任选其一/u);
 assert.ok(handoff.kind==="answer");
 assert.match(handoff.message,/先取材料[^]*首份原表目录[^]*应交付[^]*字段对照表[^]*继续条件[^]*1 批目录记录/u);
 assert.doesNotMatch(handoff.message,/\[\[来源/u);
 await assert.rejects(decide(v9,JSON.stringify({...step,firstAction:{...step.firstAction,sources:[2]}})),{code:"EXECUTOR_DECISION_INVALID"});
 for(const firstAction of [{...step.firstAction,sources:[1,1]},{...step.firstAction,readyWhen:""},{...step.firstAction,authority:"unknown"}]){
  await assert.rejects(decide(v9,JSON.stringify({...step,firstAction})),{code:"EXECUTOR_DECISION_INVALID"});
 }
 const requestFromOwner=await decide(v9,JSON.stringify({...step,firstAction:{...step.firstAction,sources:[],work:"向档案馆索要原字段表。"}}));
 assert.ok(requestFromOwner.kind==="answer"&&requestFromOwner.message.includes("向档案馆")&&!requestFromOwner.message.includes("先取材料"));
 await assert.rejects(decide(v8,JSON.stringify(step)),{code:"EXECUTOR_DECISION_INVALID"});
 const v10="flash-structured.v10";
 const route={kind:"handoff",message:"现有来源可以定位待取材料。",firstAction:{
  purpose:"核对数据原表的字段。",work:"向归档机构索取原字段表。",deliverable:"字段表和版本说明",
  readyWhen:"字段和版本匹配",gaps:["缺少原数据字典"],evidence:[{ref:"C1",level:"locator",use:"用于定位数据发布页。"}]}};
 const typed=await decide(v10,JSON.stringify(route),corrected);
 assert.ok(typed.kind==="answer");
 assert.match(typed.message,/首步目的[^]*取件线索 · .*首份原表目录[^]*缺少原数据字典[^]*字段表和版本说明/u);
 assert.deepEqual(typed.researchEvidence,[{level:"locator",use:"用于定位数据发布页。",origin:{kind:"catalogue",materialId:"haina:10",sourceSystem:"haina",operationId:originalOperation,batchId:originalBatch,version:"7"}}]);
 assert.match(lastPrompt(),/下面五种格式任选其一/u);
 assert.match(lastPrompt(),/researchUpdate/u);
 assert.match(lastPrompt(),/"researchEvidence":\[\{"ref":"C1"/u);
 assert.deepEqual(await decide(v10,JSON.stringify({kind:"answer",message:"先固定共同的比较条件。"})),{kind:"answer",message:"先固定共同的比较条件。"});
 const observationId=randomUUID();
 original.receipts.push({operationId:observationId,stepId:randomUUID(),capability:"read_observation",status:"complete",
  result:{status:"read",evidence:{artifactId:"variables",version:"released",sha256:"a".repeat(64),variable:"record",unit:"m",count:1,first:"2026-10-01",last:"2026-10-01"}}});
 const judgement="在本表中，该字段的单位是米。";
 const checkField={ref:"O1",use:"核对附件单位。",level:"observed",witness:{field:"unit",value:"m"}};
 const updates={changes:[{kind:"upsert",category:"finding",text:judgement,anchor:{from:"answer",quote:judgement}}]};
 const referencedAnswer=await decide(v10,JSON.stringify({kind:"answer",message:judgement,evidence:[checkField],researchUpdate:updates}));
 assert.ok(referencedAnswer.kind==="answer");
 assert.equal(referencedAnswer.researchEvidence?.[0].origin.operationId,observationId);
 assert.deepEqual(referencedAnswer.researchUpdate,updates);
 assert.match(referencedAnswer.message,/variables[^]*unit = m/u);
 assert.doesNotMatch(lastPrompt(),new RegExp("a".repeat(64),"u"));
 await assert.rejects(decide(v10,JSON.stringify({kind:"answer",message:judgement,evidence:[{...checkField,witness:{field:"unit",value:"mm"}}]})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 await assert.rejects(decide(v10,JSON.stringify(step)),{code:"EXECUTOR_DECISION_INVALID"});
 await assert.rejects(decide(v9,JSON.stringify(route)),{code:"EXECUTOR_DECISION_INVALID"});
 const empty=await decide(v10,JSON.stringify({...route,firstAction:{...route.firstAction,evidence:[]}}));
 assert.ok(empty.kind==="answer"&&empty.message.includes("归档机构")&&!empty.message.includes("证据和用途"));
 // V4 instructions captured from 284e3da through the same fixed Responses transport.
 assert.equal(createHash("sha256").update(prompts[2]).digest("hex"),"323026559b70d91e61f039ed3497a31d4e33a7f12a63fa1446664cc4a545ac9e");

 const v11=workPlanResearchRevision,v12=evidenceContinuityRevision;
 assert.deepEqual(await decide(v11,heading+"\n\n"+example),{kind:"answer",message:example});
 for(const raw of [example,heading+"\n\n"+example])await assert.rejects(decide(v12,raw),
  {code:"EXECUTOR_DECISION_INVALID",issue:"invalid-json"});
 // The legacy fixture includes an internal action name. In v12 it must
 // stay private even when it is nested inside the response message.
 await assert.rejects(decide(v12,json,corrected),{code:"EXECUTOR_DECISION_INVALID",repair:"internal-wording"});
 const publicExample=example.split("\n{")[0].trim();
 assert.deepEqual(await decide(v12,JSON.stringify({kind:"answer",message:publicExample}),corrected),
  {kind:"answer",message:publicExample,retainedFindings:[]});
 assert.match(lastPrompt(),/上一阶段的回复格式未通过校验/u);
 assert.match(lastPrompt(),/Markdown 写在 message 内/u);
 const source={version:"v".repeat(64),sourceRunId:randomUUID(),sourceTurnId:randomUUID()};
 const items:ResearchBranchContext["items"]=Array.from({length:37},(_,index)=>({
  source,id:(index+1).toString(16).padStart(24,"0"),category:index===0?"exclusion":index===1?"open-question":index===5?"constraint":"finding",
  status:index===2?"review":index===3?"withdrawn":"active",...(index===4?{}:{text:"已交付的原研究判断。"}),
 }));
 original.context.body!.serverExecutorInput!.researchContext={...source,items};
 const active=items.filter(item=>item.status==="active"&&item.category!=="open-question"&&item.text).map(item=>item.id);
 const retainedFindings=active.slice(0,32);
 const boundEvidence={...checkField,claim:judgement};
 const update={changes:[{kind:"upsert",category:"finding",anchor:{from:"answer",quote:judgement}}]};
 const continuityAnswer={kind:"answer",message:judgement,researchUpdate:update,evidence:[boundEvidence],retainedFindings};
 const continuity=await decide(v12,JSON.stringify(continuityAnswer));
 assert.ok(continuity.kind==="answer");
 assert.deepEqual((continuity as ResearchContinuityAnswer).retainedFindings,retainedFindings);
 assert.equal(continuity.researchEvidence?.[0].claim,judgement);
 assert.equal(continuity.researchEvidence?.[0].use,checkField.use);
 assert.deepEqual(continuity.researchUpdate,updates);
 assert.equal(continuity.message.split(judgement).length,2,"claim is not repeated by the evidence renderer");
 assert.doesNotMatch(continuity.message,new RegExp(retainedFindings[0],"u"));
 for(const rejected of [null,"active",[...active],[active[0],active[0]],...items.slice(1,5).map(item=>[item.id]),["f".repeat(24)]]){
  await assert.rejects(decide(v12,JSON.stringify({...continuityAnswer,retainedFindings:rejected})),
   {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 }
 for(const [message,evidence] of [
  ["附件正式名称仍待核。",[boundEvidence]],
  ["仅假设"+judgement,[boundEvidence]],
  [judgement+judgement,[boundEvidence]],
  ["观测阈值为 1.5 m。",[{...boundEvidence,claim:"观测阈值为 1."}]],
  [judgement,[{...boundEvidence,level:"locator"}]],
  [judgement,[{...boundEvidence,witness:{field:"unit",value:"mm"}}]],
  ["核对附件。",[{...boundEvidence,use:judgement}]],
 ] as const)await assert.rejects(decide(v12,JSON.stringify({...continuityAnswer,message,evidence})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 await assert.rejects(decide(v11,JSON.stringify(continuityAnswer)),{code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 await assert.rejects(decide(v11,JSON.stringify({kind:"answer",message:judgement,evidence:[boundEvidence]})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 await assert.rejects(decide(v12,JSON.stringify({...continuityAnswer,researchUpdate:{changes:null}})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 const handoffWithClaim={...route,message:judgement,retainedFindings:[active[0]],firstAction:{...route.firstAction,evidence:[boundEvidence]}};
 const continuityHandoff=await decide(v12,JSON.stringify(handoffWithClaim));
 assert.ok(continuityHandoff.kind==="answer");
 assert.deepEqual((continuityHandoff as ResearchContinuityAnswer).retainedFindings,[active[0]]);
 assert.equal(continuityHandoff.researchWorkPlan?.work,route.firstAction.work);
 assert.equal(continuityHandoff.researchEvidence?.[0].claim,judgement);
 await assert.rejects(decide(v12,JSON.stringify({...handoffWithClaim,retainedFindings:[items[2].id]})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
 await assert.rejects(decide(v12,JSON.stringify({...handoffWithClaim,message:"仍需核原件。",firstAction:{...handoffWithClaim.firstAction,work:judgement}})),
  {code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-fields"});
});
test("new internal read protocol cannot change old v2 decision parser",()=>{
 const raw=JSON.stringify({kind:"read_receipts",references:[{phase:1,operationIds:[receipt.operationId]}]});assert.throws(()=>readRuntimeActionDecision(raw));
 assert.equal(readRuntimeActionDecision(raw,true).kind,"read_receipts");
 for(const references of [[{phase:-1,operationIds:[receipt.operationId]}],[{phase:1,operationIds:["invented"]}],[{phase:1,operationIds:[],authority:true}]])assert.throws(()=>readRuntimeActionDecision(JSON.stringify({kind:"read_receipts",references}),true));
});
test("current receipts retain source/version/full fact while older phases have exact original refs",()=>{
 const original=input(),value=buildRuntimeActionPublicInput(original) as any;
 assert.deepEqual(value.receipts,[receipt]);assert.equal(value.prior[0].receiptSummaries[0].originalReference.operationId,receipt.operationId);
 assert.equal(value.prior[0].receiptSummaries[0].observedRows,undefined);
 assert.equal(value.prior[0].receiptSummaries[0].originalReference.phase,undefined);
 const v5=buildRuntimeActionPublicInput({...original,binding:{...binding,adapter:{...binding.adapter,revision:"flash-structured.v5"}}});
 assert.deepEqual(v5.prior[0].receiptSummaries[0].originalReference,{phase:1,operationId:receipt.operationId,stepId:receipt.stepId});
 assert.equal(value.targets.catalogueQueries["scope:original"].scope.coverageScope.id,undefined);
 assert.doesNotMatch(JSON.stringify(value),/privatehash|private.example|protected-scope-handle|binaryPath|private\/secret/);
 assert.equal(original.context.catalogueQueryTargets!["scope:original"].scope.coverageScope.id,"protected-scope-handle");
});
test("unknown historical decisions are projected as unknown without losing original receipts",()=>{
 const original=input();
 const projection=buildRuntimeActionPublicInput({...original,prior:[{...original.prior[0],decision:null}]});
 assert.equal(projection.prior[0].decisionSummary,null);
 assert.equal(projection.prior[0].receiptSummaries[0].originalReference?.operationId,receipt.operationId);
 assert.deepEqual(projection.receipts,[receipt]);
});
test("authorized old receipt read is exact, local and rejects forged session/current/future refs",()=>{
 const original=input(),refs=[{phase:1,operationIds:[receipt.operationId]}];
 assert.deepEqual(readOriginalRuntimeReceipts(binding,original.prior,refs,2),[receipt]);
 assert.deepEqual(readOriginalRuntimeReceipts(binding,original.prior,[...refs,...refs],2),[receipt]);
 for(const [owner,refs2,phase] of [[{...binding,sessionId:randomUUID()},refs,2],[binding,[{phase:1,operationIds:[randomUUID()]}],2],[binding,refs,1]] as const)
  assert.throws(()=>readOriginalRuntimeReceipts(owner,original.prior,refs2 as any,phase),/回执引用/);
 const requested=buildRuntimeActionPublicInput({...original,requestedReceipts:readOriginalRuntimeReceipts(binding,original.prior,refs,2)}) as any;
 assert.deepEqual(requested.requestedReceipts,[receipt]);
});
test("receipt projection removes protected scope handles from human target without losing revision",()=>{
 const raw={...receipt,humanResponse:{status:"not-approved",answer:{text:"原人工答复"},target:{capability:"adopt_research_range",range:{scope:{coverageScope:{id:"protected",revision:"original-v4",summary:{count:3}}}}}}} as any;
 const value=publicRuntimeActionReceipt(raw) as any;assert.equal(value.humanResponse.target.range.scope.coverageScope.id,undefined);assert.equal(value.humanResponse.target.range.scope.coverageScope.revision,"original-v4");assert.equal(raw.humanResponse.target.range.scope.coverageScope.id,"protected");
});
test("public input refuses known protected hashes even when copied into user prose",()=>{
 const original=input();original.context.accessHash="a".repeat(64);original.context.body!.query="请读取 "+original.context.accessHash;
 assert.throws(()=>buildRuntimeActionPublicInput(original),/Protected runtime identity/);
});
test("six-stage projection retains complete current facts and bounded prior summaries with original references",()=>{
 const original=input(),large={...receipt,result:{...receipt.result,observedRows:Array.from({length:30},(_,i)=>({id:"row-"+i,value:"完整原事实".repeat(100)}))}};
 const sizes=[];
 for(let phase=1;phase<=6;phase++){
  const prior=Array.from({length:phase},(_,i)=>({phase:i,input:{binding,receipts:[{...large,operationId:randomUUID()}]},decision:{kind:"operations" as const,operations:[{action:{capability:"find_materials" as const,query:"original"},completion:"await-result" as const,cancelScope:"run" as const}]}}));
  const projected=buildRuntimeActionPublicInput({...original,phase,receipts:[large],prior}) as any;
  assert.deepEqual(projected.receipts,[large]);assert.equal(projected.prior.length,phase);assert.ok(projected.prior.every((p:any)=>p.receiptSummaries[0].originalReference.operationId));
  sizes.push(Buffer.byteLength(JSON.stringify(projected)));
 }
 assert.ok(sizes[5]-sizes[0]<Buffer.byteLength(JSON.stringify(large)),"older complete receipts must not be repeatedly copied into the model input");
});
test("derived current research state stays separate from original selected input",()=>{
 const original=input();original.context.frozen={researchRevision:4,scope:{place:"本轮刚采用的范围",coverageScope:{id:"internal-handle",revision:"own-receipt-v4"}}};
 const afterAdopt=buildRuntimeActionPublicInput(original);assert.equal(afterAdopt.authorized?.researchState.revision,4);assert.equal((afterAdopt.authorized?.researchState.scope as any).coverageScope.revision,"own-receipt-v4");assert.equal((afterAdopt.authorized?.researchState.scope as any).coverageScope.id,undefined);
 assert.equal(afterAdopt.authorized?.selectedContext?.selectedScope?.coverageRevision,"v1");
 original.context.frozen={researchRevision:5};const afterClear=buildRuntimeActionPublicInput(original);assert.equal(afterClear.authorized?.researchState.revision,5);assert.equal(afterClear.authorized?.researchState.scope,undefined);
});
