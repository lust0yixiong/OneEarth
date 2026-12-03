import {queryCatalogueActionDomain} from "./workspace-catalogue-query-operation";
import {gridCatalogueBatch} from "./runtime-result-batch";
import {gridSpec,cellAt} from "../src/domain/spatial";
import assert from "node:assert/strict";
import test from "node:test";
import {waitForReleasedChatOwner} from "./fixtures/released-chat-owner";
import {randomUUID,randomBytes} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeActionLoop} from "./runtime-action-loop";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {modelExecutionContext} from "./model-execution-context";
import {executorAuthorizedSources} from "./executor-run-authority";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeTaskLease} from "./runtime-task-lease";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import {workspaceWebResearchDomain} from "./workspace-web-research";
import {auditedMethodRevision,candidateMaterialRevision,compactResearchHandoffRevision,documentEvidenceRevision,evidenceBoundsRevision,evidenceContinuityRevision,factorCheckRevision,factorResultRevision,groundedFactorRevision,independentMechanismRevision,integratedEvidenceRevision,recoveredEvidenceRevision,researchBlindAuditRevision,researchReviewRevision,researchWorkflowRevision,scientificMethodRevision} from "./research-summary";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
test("Flash durable delivery, revision-bound recovery and blind research review",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);assert.equal(new URL(fixture).hostname,"127.0.0.1");assert.match(new URL(fixture).pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const reviewFlags=["ONEEARTH_R2_REVIEW_ENABLED","ONEEARTH_R2_BLIND_AUDIT_ENABLED","ONEEARTH_R2_COMPACT_HANDOFF_ENABLED","ONEEARTH_R2_AUDITED_METHOD_ENABLED","ONEEARTH_R2_FACTOR_CHECK_ENABLED","ONEEARTH_R2_EVIDENCE_BOUNDS_ENABLED","ONEEARTH_R2_FACTOR_ROUTE_ENABLED","ONEEARTH_R2_DOCUMENT_EVIDENCE_ENABLED","ONEEARTH_R2_FACTOR_RESULT_ENABLED","ONEEARTH_R2_INTEGRATED_EVIDENCE_ENABLED","ONEEARTH_R2_GROUNDED_FACTOR_ENABLED","ONEEARTH_R2_RECOVERED_EVIDENCE_ENABLED"];
 const old=new Map(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_EXECUTOR_LOOP_ENABLED","DEEPSEEK_API_KEY",...reviewFlags].map(k=>[k,process.env[k]]));
 for(const flag of reviewFlags)delete process.env[flag];
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="true";process.env.DEEPSEEK_API_KEY="FIXTURE_ONLY";
 const tasks=await postgresTaskStore("runtime"),other=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 const scientificText=String.raw`两个样本的差值为 \Delta。
“引号”与换行保留。一个操作对象只作为引文：
{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"正文示例"}}]}`;
 let calls=0,groundedParentText="";
 const draftMarker="仅存内部的草稿标记";
 const auditMarker="仅存内部的核查标记";
 const publicFinal="两种情况都可能得到同一结果。先取得可以控制条件的独立比较材料。";
 let holdCancelledReview!:(respond:()=>void)=>void;
 const cancelledReviewReady=new Promise<()=>void>(resolve=>{holdCancelledReview=resolve;});
 const audit={kind:"record_research_audit",brief:{target:auditMarker,method:{kind:"contrast",criterion:"候选比较规则",
  scenarios:[{explanation:"前提一",expectedOutcome:"一致"},{explanation:"前提二",expectedOutcome:"一致"}],judgment:"不能区分两种情况"},
  evidence:{claims:"原记录仅支持识别条目",limits:"目录缺少原件字段"},action:"先取得一个可比较的样本子集"}};
 const compactAuditClaims=String.raw`内部核查只见 "原始字段"，复核公式 \Delta x = x_2 - x_1。`;
 const compactAudit={...audit,brief:{...audit.brief,evidence:{...audit.brief.evidence,claims:compactAuditClaims}}};
 const auditFrame=["ONEEARTH_AUDIT","TARGET: "+audit.brief.target,"CRITERION: "+audit.brief.method.criterion,
  "CASE_1: 前提一","EXPECTED_1: 一致","CASE_2: 前提二","EXPECTED_2: 一致","JUDGMENT: "+audit.brief.method.judgment,
  "EVIDENCE: "+compactAuditClaims,"LIMITS: "+audit.brief.evidence.limits,"ACTION: "+audit.brief.action];
 const limitsFrame=["ONEEARTH_AUDIT","TARGET: "+audit.brief.target,"METHOD_LIMITS: 本轮仅需交代已核定义。",
  "EVIDENCE: "+compactAuditClaims,"LIMITS: "+audit.brief.evidence.limits,"ACTION: "+audit.brief.action];
 const compactMessage="现有目录可以定位候选文件。";
 const compactPortal="https://cn.zero2x.org/data-hub/portal/dataset?id=10&lang=zh";
 const compactStep={purpose:"核验原件适用的分析粒度",work:"从发布方读取原件说明",deliverable:"原件字段核验表",readyWhen:"核定单位和粒度",gaps:[]};
 const compactHandoff=(sources:unknown)=>({kind:"handoff",message:compactMessage,firstAction:{...compactStep,sources}});
 const compactLegacy={kind:"handoff",message:compactMessage,firstAction:{...compactStep,evidence:[{ref:"C1",use:"定位发布方。",level:"locator"}]}};
 const methodURL="https://public.example/r1-calibration.pdf";
 const productURL="https://public.example/same-name-device.pdf",productTitle="同名仪器原件说明";
 const productQuote="R1：字段 researchEvidence 记录有符号净交换量，不能换算整栋耗电。";
 const originalURL="https://public.example/same-name-device.html",actualURL="https://docs.public.example/current/meter.html";
 const originalTitle="计量器应用说明",originalRevision="D7";
 const originalQuote="第 3 节表明：研究字段 researchEvidence 所列净交换量只描述该接线条件。";
 const legacyDocumentQuery="legacy-document-reader "+originalURL;
 const documentFollowupQuery="Read the original manual and continue with the preceding plan "+originalURL;
 const documentCases=["document-correct","document-version-mismatch","document-passage-mismatch","document-product-mismatch","document-unversioned",
  "document-unsigned-product-mismatch","document-unsigned-quote-mismatch"];
 const testDate="2026-01-08";
 const verifiedRows=[{id:"K5",a:5,b:5.1},{id:"K6",a:6,b:6}].map(({id,a,b})=>{
  const difference=Math.abs(a-b).toFixed(1);
  return `R1 ${testDate} ${id} 配对 ${a.toFixed(1)} 与 ${b.toFixed(1)} mm，差 ${difference} mm，容差 0.2 mm，${Number(difference)<=0.2?"合格":"超差"}。`;
 });
 const unrelatedRow="R2 油介质 Z9 同日真实记录，未使用 R1 的水介质协议。";
 const fixedMethodFrame=[
  "ONEEARTH_METHOD_AUDIT","TARGET: 检查能否把合并修改后的提速单独归因于参数甲。","RELATION: necessary",
  "CONDITION: 仅启用参数甲。","OBJECT: 参数甲开关，区别于同时改变两项。","MEASURE: 同一输入下完成同一工作的耗时。",
  "FIXED: 使用同一输入与环境，固定参数乙；先在两个乙设置下各做一组单改对照。",
  "CASE_1: present met | 例设仅甲有作用，打开甲即可出现原来的改善。",
  "CASE_2: absent met | 例设仅乙有作用，保持甲关闭也会出现相同改善。",
  "LIMITS: 原先只比较同时开启与同时关闭，缺同一乙设定下单独改变甲的实际测次。",
  "WORK: 在相同输入和固定乙下各复跑甲开、关一轮。","DELIVERABLE: 同一输入下甲开关的成对计时表。",
  "READY_WHEN: 记录固定乙的状态、耗时单位和两次输出一致性。",
 ];
 const subsetMethodFrame=[
  "ONEEARTH_METHOD_AUDIT","TARGET: 生成 R1 协议下 K5 与 K6 的当日合格清单，另记录 30 mm 尚待核验。","RELATION: sufficient",
  "CONDITION: 同版本两件标准件通过同日比对。","OBJECT: 协议规定的本批标准件及两个通道。",
  "MEASURE: 同日原始配对差的绝对值是否不超过 0.2 mm。",
  "FIXED: 固定 R1 协议、配对日期、测量单位和判定容差。",
  "CASE_1: present not_met | 例设另一个尺寸因非线性产生超差，即使已测两件合格。",
  "CASE_2: absent unknown | 缺同日配对原表时不能判定当前两件的差值。",
  "LIMITS: 仅限 R1、2026-01-08 的 K5 和 K6；30 mm 尚无配对记录，其他介质和版本也需各自核查。",
  "WORK: 逐项复算原回执中的同日差值并交付已有两件，单列 30 mm 补测。",
  "DELIVERABLE: K5、K6 各一行的 R1 合格清单，注明日期、单位、差值、容差。",
  "READY_WHEN: K5、K6 的日期、单位和 0.2 mm 容差可追溯；30 mm 须单独获得同协议配对记录。",
 ];
 const limitedMethodFrame=[
  "ONEEARTH_LIMITED_AUDIT","TARGET: 按本轮原记录生成具名核对清单，并单列缺件。","STATE: ready",
  "SCOPE: R1 协议下 2026-01-08 同日的 K5、K6。",
  "LIMITS: 未测 30 mm，其他版本和介质也不沿用本次结果。",
  "WORK: 逐行从原记录核对配对值和差值，分开登记未测件。","DELIVERABLE: 带日期、单位和容差的具名核对清单。",
  "READY_WHEN: 按件号核准同日单位及容差，30 mm 单列补测。",
 ];
 const routedQuestion="Does changing the units of cycle_time affect the ordering?";
 const routedRetrieval="Find the parameter sheet first. Would changing the units of packing_time affect the ranking?";
 const routedUnclear="How does changing the weights affect the ranking?";
 const routedMetadata="Show the scoring weight table and its measurement units.";
 const partitionQuestion="Does changing the units of soil_depth affect the cluster result?";
 const compoundQuestion="Find the original calibration sheet first. Does changing the units of soil_depth affect the cluster result?";
 const needsNoClarification="Does changing the units of AirTemp_C affect grouping?";
 const unboundModelSelection="Would changing the weight of dwell_time affect ranking?";
 const factorDocumentQuestion=partitionQuestion+" Read the original calibration manual first at "+originalURL;
 const clarificationCases=[needsNoClarification,unboundModelSelection,routedUnclear,compoundQuestion];
 const materialRequest="Which sources should I obtain first?";
 const materialHandoff="给同事一份来源清单，注明分别的入口、版本和最先补件。";
 const materialAlternative="Which alternative sources are suitable for a spatial holdout plan?";
 const candidateFreshQuery="补找现场检验记录索引";
 const candidateCatalogueQuery="固定候选资料检索";
 const continuationQuestion="What source fields are still missing before I can run it?";
 const routedQuota="If I reweight uptime, would the final ranking change? Verify the baseline sum first.";
 const readinessQuestion="用现有材料给一个开工判断，哪些记录还能补齐？";
 const observableQuestion="两条混合采样能推回总装批次的值吗？";
 const observableCheck={kind:"check_linear_target",coefficients:[[1,1],[1,2]],observed:[3,5],target:[1,0]};
 const proposedMechanism=["ONEEARTH_MECHANISM_AUDIT","TARGET: 说明可恢复的装配值。","MEASURE: 同一工件的总量与部件值。",
  "CHOICE_1: 混合采样 || 有纯样 || 从一个纯样直读 || 无纯样不适用",
  "CHOICE_2: 部件细分 || 有逐件读数 || 直接读取 || 无逐件读数待核",
  "LIMITS: 此处只说明例设。","WORK: 获取当批实际观测。","DELIVERABLE: 记录抽样粒度。",
  "READY_WHEN: 核对当批数据和测量粒度。"].join("\n");
 const revisedMechanisms=[
  {object:"独立混合采样",usableWhen:"两条等式的系数行独立",mechanism:"利用两条独立观测可解各总装未知量",failsWhen:"系数行成比例时不能单独解"},
  {object:"未观测部件细分",usableWhen:"需能区分细分取值的观测",mechanism:"同一总装值可以来自多个不同部件组合",failsWhen:"仅有总装值不能恢复逐件值"},
 ];
 const independentLookup="新取件关键词附带一阶段特有的主张标记";
 const independentCountingMethod=["ONEEARTH_INDEPENDENT_MECHANISM","OBSERVABLE: 两条已知比例的混合观测。",
  "TARGET: 两种总装输入的值。","GRANULARITY: 总装批级；不外推到批内单件。","CONDITION: 至少有一条纯样记录。",
  "RELATION: necessary","FIXED: 固定无损线性模型及混合系数的记录精度。",
  "CASE_1: present target | 一个纯样加另一条含第二成分的观测可解两量。",
  "CASE_2: absent target | 两条都是混合观测，若两组系数线性独立仍可解两量。",
  "LIMITS: 整批混合前的单件未知，实际算法和误差待原件。","FALSIFIER: 查采样记录以核两组系数是否成比例。",
  "WORK: 索取两次混合的比例原表与采样记录。","DELIVERABLE: 带批号、采样对象和两组比例的核对表。"].join("\n");
 const server=http.createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));const wire=JSON.parse(Buffer.concat(chunks).toString());
  const [instructions,visibleInput]=wire.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n");
  const input=JSON.parse(visibleInput);calls++;
  const correcting=instructions.includes("上一阶段的回复格式未通过校验");
  const revision=input.session.adapter.revision;
  const query=input.session.query;
  if(revision===independentMechanismRevision&&query===observableQuestion){
   let output:unknown;
   if(input.phase===0)output={kind:"operations",operations:[{action:{capability:"find_materials",query:independentLookup}}]};
   else if(input.phase===1){
    assert.ok(visibleInput.includes(independentLookup));
    output=proposedMechanism;
   }else{
    assert.match(instructions,/从用户原问题、授权上下文和实际回执独立核对/u);
    assert.doesNotMatch(visibleInput,/无纯样不适用|record_research_audit/u);
    assert.ok(!visibleInput.includes(independentLookup));
    assert.ok(input.prior.every((stage:{decisionSummary?:unknown})=>stage.decisionSummary===undefined));
    assert.match(visibleInput,/现场计量点原始记录索引/u);
    assert.equal(input.query,observableQuestion);
    const check=input.phase===2?independentCountingMethod.replace(/\nCASE_2:[^\n]+/u,""):independentCountingMethod;
    if(input.phase===3)assert.match(instructions,/上一份核对格式或内容未达要求/u);
    output={kind:"reviewed_answer",review:{method:"limited",evidence:"not_applicable",context:"supported",action:"limited",
     check:"两条独立混合观测可形成必要性的反例。"},answer:{kind:"independent_mechanism",ref:"M1",sources:[],check}};
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"independent-mechanism",output_index:0,content_index:0,
     text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(revision===scientificMethodRevision&&[readinessQuestion,observableQuestion].includes(query)){
   let output:unknown;
   if(query===readinessQuestion){
    assert.equal(input.phase,0);
    assert.deepEqual(input.capabilities,[]);
    assert.match(instructions,/分析继续条件由运行时生成/u);
    output={kind:"candidate_material_plan",items:[],firstAction:{kind:"request-original",artifact:"comparison-records"},
     analysis:{kind:"comparison",prerequisites:["alignment-specification"]}};
   }else if(input.phase===0){
    assert.match(instructions,/check_linear_target/u);
    output=observableCheck;
   }else if(input.phase===1){
    assert.doesNotMatch(instructions,/check_linear_target/u);
    assert.equal(input.researchCheck?.result?.value,"1");
    output=proposedMechanism;
   }else{
    assert.match(instructions,/mechanismCases/u);
    output={kind:"reviewed_answer",review:{method:"revised",evidence:"not_applicable",context:"supported",action:"limited",check:"原机制的必要条件无法成立，已用独立等式核对。"},
     answer:{kind:"audited_method",ref:"M1",sources:[],mechanismCases:revisedMechanisms}};
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"scientific-method",output_index:0,content_index:0,
     text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(revision===candidateMaterialRevision){
   assert.ok([materialRequest,materialHandoff,materialAlternative].includes(query));
   const afterDiscovery=instructions.includes("candidate_material_plan");
   const corrected=instructions.includes("上一份资料决定未通过格式校验");
   let output:unknown;
   if(query===materialAlternative&&input.phase===0){
    assert.ok(afterDiscovery);
    assert.equal(input.catalogueFacts.counts.distinctEntries,2);
    assert.deepEqual(input.capabilities,["find_materials"]);
    output={kind:"operations",operations:[{action:{capability:"find_materials",query:candidateFreshQuery}}]};
   }else if(query===materialAlternative){
    assert.ok(afterDiscovery);
    assert.equal(input.catalogueFacts.counts.distinctEntries,3);
    assert.deepEqual(input.capabilities,[]);
    const newRef=input.catalogueFacts.entries.find((entry:{entryId:string})=>entry.entryId==="haina:1003")?.ref;
    assert.ok(newRef);
    output={kind:"candidate_material_plan",items:[{ref:newRef,role:"independent-comparison",checks:["upstream-independence"]}],
     firstAction:{kind:"request-original",artifact:"sample-and-boundary"},analysis:{kind:"comparison",prerequisites:[]},
     holdout:{unit:"spatial-block",criterion:"group-agreement",checks:[]}};
   }else if(afterDiscovery){
    assert.equal(input.catalogueFacts.counts.distinctEntries,2);
    if(query===materialHandoff)assert.deepEqual(input.capabilities,["find_materials"]);
    else assert.deepEqual(input.capabilities,[]);
    if(query===materialHandoff){
     assert.ok(input.authorized.researchContext?.previousWorkPlan);
     assert.equal(input.phase,0);
    }
    output={kind:"candidate_material_plan",items:[
     {ref:query===materialRequest&&!corrected?99:1,role:"original-input-candidate",checks:["version-and-origin","matching-keys"]},
     {ref:2,role:"derived-alternative",checks:["processing-and-lineage","variables-and-units"]},
    ],firstAction:{kind:"request-original",artifact:"original-matrix"},
    analysis:{kind:"replay",prerequisites:["sample-and-boundary"]}};
   }else{
    assert.equal(query,materialRequest);
    assert.equal(input.phase,0);
    output={kind:"operations",operations:[{action:{capability:"find_materials",query:candidateCatalogueQuery}}]};
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"candidate-material-plan",output_index:0,content_index:0,text:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if([groundedFactorRevision,recoveredEvidenceRevision].includes(revision)&&clarificationCases.includes(query)){
   const output=query===unboundModelSelection?{kind:"check_factor_transform",factor:"initial_score",transform:"weight",from:1,to:2,
    delivery:{kind:"method-only",comparison:"ranking"}}:{kind:"clarify_factor_transform"};
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"unnecessary-clarification",output_index:0,content_index:0,text:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(revision===researchWorkflowRevision||revision===factorResultRevision&&query!==legacyDocumentQuery||
     [documentEvidenceRevision,integratedEvidenceRevision,recoveredEvidenceRevision].includes(revision)&&[routedQuestion,factorDocumentQuestion].includes(query)){
   const sealedResult=[factorResultRevision,integratedEvidenceRevision,recoveredEvidenceRevision].includes(revision);
   const usesWeb=query===factorDocumentQuestion;
   const evidenceAfterFactor=query===compoundQuestion||usesWeb;
   const partition=[partitionQuestion,compoundQuestion,factorDocumentQuestion].includes(query);
   const routed=query!==routedMetadata&&query!==continuationQuestion;
   const tool={kind:"check_factor_transform",factor:query===routedQuestion?"cycle_time":query===routedRetrieval?"packing_time":
    query===routedQuota?"uptime":partition?"soil_depth":input.humanAnswer?.text?"burn_rate":"weights",transform:query===routedQuestion||partition?"scale":"weight",from:1,to:2,
    ...(sealedResult?{delivery:{kind:query===routedRetrieval?"integrate-evidence":"method-only",comparison:partition?"partition":"ranking"}}:{})};
   const factorFrame=["ONEEARTH_FACTOR_AUDIT","TARGET: 比较同一批对象的决策结果。","MEASURE: 原有排序。",
    partition?"COMPARE: partition":"COMPARE: ranking","LIMITS: 仅核本轮选定因素；实际结果待原设置。"].join("\n");
   const frame=limitedMethodFrame.join("\n");
   let output:unknown;
   if(query===continuationQuestion){
    const context=input.authorized.researchContext;
    assert.ok(context?.items.some((item:{category:string;text?:string})=>item.category==="open-question"&&item.text?.includes("进入决策前的变换顺序")));
    assert.match(context?.previousWorkPlan?.work??"",/soil_depth/u);
   }
   if(sealedResult&&query!==routedRetrieval&&!evidenceAfterFactor&&input.researchCheck?.kind==="check_factor_transform")output="This HTTP response must not be requested.";
   else if(instructions.includes('"kind":"audited_method"')){
    const ref=routed?"M1":"L1";
    assert.ok(instructions.includes('"kind":"audited_method","ref":"'+ref+'"'));
    const quote=revision===recoveredEvidenceRevision&&!correcting?"Unsupported compound conclusion.":originalQuote;
    const sources=usesWeb?[{ref:"W1",document:{title:originalTitle,revision:originalRevision},witness:{quote}}]:[];
    if(usesWeb)assert.deepEqual(input.researchEvidence[0]?.documentReading,
     {title:originalTitle,revision:originalRevision,requestedUrl:originalURL,actualUrl:actualURL});
    output={kind:"reviewed_answer",review:{method:"limited",evidence:"not_applicable",context:"supported",action:"supported",check:"当前范围已经核对。"},
     answer:{kind:"audited_method",ref,sources}};
   }else if(!routed){
    assert.match(instructions,/ONEEARTH_LIMITED_AUDIT/u);
    output=frame;
   }else if(sealedResult&&evidenceAfterFactor&&input.phase===1){
    assert.equal(input.researchCheck?.kind,"check_factor_transform");
    const action=usesWeb?{capability:"research_web",proposal:{mode:"read",sources:[{url:originalURL}]}}:
     {capability:"find_materials",query:"原计分表"};
    assert.ok(input.capabilities.includes(action.capability));
    output={kind:"operations",operations:[{action}]};
   }else if(input.researchCheck?.kind==="check_factor_transform"||sealedResult&&evidenceAfterFactor&&input.phase===2){
    assert.doesNotMatch(instructions,/ONEEARTH_METHOD_AUDIT|ONEEARTH_LIMITED_AUDIT/u);
    if(evidenceAfterFactor){
     if(usesWeb)assert.equal(input.receipts[0]?.result?.searches[0]?.hits[0]?.pageExcerpt,originalQuote);
     else assert.equal(input.receipts[0]?.result?.items[0]?.title,"原计分表资料");
     assert.deepEqual(input.capabilities,[]);
    }
    output=factorFrame;
   }else{
    assert.match(instructions,/"kind":"clarify_factor_transform"/u);
    if(sealedResult){
     const samples=instructions.split("\n").filter((line:string)=>line.startsWith('{"kind":"check_factor_transform"'));
     assert.equal(samples.length,1);
     assert.equal(JSON.parse(samples[0]).delivery.kind,"method-only");
    }
    assert.doesNotMatch(instructions,/ONEEARTH_METHOD_AUDIT|ONEEARTH_LIMITED_AUDIT|navigate_map/u);
    if(query===routedQuota&&input.phase<=1){
     assert.match(instructions,new RegExp("普通核对额度为 "+(input.phase===0?1:0)+" 次[^]*保留 1 次","u"));
     if(input.phase===1)assert.doesNotMatch(instructions,/"kind":"calculate_example"|"kind":"read_research_history"/u);
     output={kind:"calculate_example",operation:"arithmetic",arguments:'{"expression":"1+2"}'};
    }else if(query===routedQuestion&&input.phase===0)output=fixedMethodFrame.join("\n");
    else if(query===routedRetrieval&&(!input.phase||correcting))output={kind:"operations",operations:[{
     action:{capability:"find_materials",query:"原计分表"},...(!correcting?{completion:"independent",cancelScope:"independent"}:{})}]};
    else{
     if(query===routedQuota)assert.equal(input.researchCheck?.result?.value,3);
     if(query===routedRetrieval)assert.equal(input.receipts[0]?.result?.items[0]?.title,"原计分表资料");
     if(query===routedUnclear&&input.phase>0)assert.equal(input.humanAnswer?.text,"Use burn_rate to compare supplier ranking.");
     output=tool;
    }
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"route",output_index:0,content_index:0,text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if([evidenceBoundsRevision,documentEvidenceRevision,integratedEvidenceRevision,recoveredEvidenceRevision].includes(revision)||query===legacyDocumentQuery){
   const documentTest=[documentEvidenceRevision,integratedEvidenceRevision,recoveredEvidenceRevision].includes(revision);
   const legacyDocument=query===legacyDocumentQuery;
   if(legacyDocument)assert.doesNotMatch(visibleInput,/sourceRevision|sourceDocumentTitle|documentReading/u);
   if(query===documentFollowupQuery){
    assert.equal(revision,recoveredEvidenceRevision);
    assert.match(input.authorized.researchContext?.previousWorkPlan?.work??"",/AirTemp_C/u);
   }
   const unsignedDocument=query.startsWith("document-unsigned-");
   const factorTest=query==="bound-factor";
   const productTest=query.includes(productURL);
   let output:unknown;
   const methodRef=unsignedDocument?"L1":"M1";
   if(instructions.includes('"kind":"audited_method","ref":"'+methodRef+'"')){
    if(documentTest)assert.doesNotMatch(instructions,/同一产品名称、同一版本的实际原件见证/u);
    else assert.match(instructions,/同一产品名称、同一版本的实际原件见证/u);
    const wrongVersion=query.startsWith("bound-version-mismatch")&&!correcting;
    const wrongMechanism=query.startsWith("bound-mechanism-mismatch")&&!correcting;
    const product={title:productTitle,version:wrongVersion?"R2":"R1"};
    let sources:unknown[]=productTest?[{ref:"W1",product,witness:{quote:wrongMechanism?"公共算法可复原总耗电并保证固定偏差。":productQuote}}]:[];
    if(legacyDocument){
     assert.equal(input.researchEvidence[0]?.version,"R1");
     sources=[{ref:"W1",product,witness:{quote:originalQuote}}];
    }
    if(documentTest){
     const revision=query.startsWith("document-unversioned")?null:originalRevision;
     assert.deepEqual(input.researchEvidence[0]?.documentReading,unsignedDocument?undefined:
      {title:originalTitle,revision,requestedUrl:originalURL,actualUrl:actualURL});
     assert.match(instructions,/document:\{title,revision\}/u);
     const document={title:originalTitle,revision:query.startsWith("document-version-mismatch")&&!correcting?"D6":revision};
     const witness={quote:query.startsWith("document-passage-mismatch")&&!correcting?"同名计量器都能恢复耗电量。":originalQuote};
     sources=query.startsWith("document-product-mismatch")&&!correcting?
      [{ref:"W1",product:{title:productTitle,version:"R1"},witness}]:[{ref:"W1",document,witness}];
     if(unsignedDocument){
      assert.equal(input.researchEvidence[0]?.kind,"web-lead");
      assert.equal(input.researchEvidence[0]?.version,undefined);
      sources=correcting?[{ref:"W1"}]:[{ref:"W1",witness,
       ...(query.includes("-product-")?{product:{title:productTitle,version:"R1"}}:{})}];
     }
    }
    output={kind:"reviewed_answer",review:{method:"limited",evidence:"limited",context:"supported",action:"supported",check:"核对具体版本见证。"},
     answer:{kind:"audited_method",ref:methodRef,sources}};
   }else if(factorTest){
    if(input.phase===0)output={kind:"check_factor_transform",factor:"因素 X",transform:"scale",from:1,to:0.1};
    else{
     assert.match(instructions,/COMPARE: partition/u);
     output=["ONEEARTH_FACTOR_AUDIT","TARGET: 判断所选因素的相对作用。",
      "MEASURE: 对齐对象分组，注意 signal phase 和 receiver capabilities。（已记录的单因素核对：factor=X，status=plan_only）。",
      "COMPARE: partition","LIMITS: 本轮仅依据 phase 2 输入判读；尚无 receiptSummaries、researchEvidence、materials/materialContexts、capabilities，且单因素核对仅为 plan_only。"].join("\n");
    }
   }else if((productTest||documentTest||legacyDocument)&&input.phase===0){
    output={kind:"operations",operations:[{action:{capability:"research_web",proposal:{mode:"read",sources:[{url:documentTest||legacyDocument?originalURL:productURL}]}}}]};
   }else if(unsignedDocument){
    output=limitedMethodFrame.join("\n");
   }else{
    assert.match(instructions,/CHOICE 中写一般物理或算法的假设情形/u);
    output=["ONEEARTH_MECHANISM_AUDIT","TARGET: 核对同名设备在原任务的适用范围。","MEASURE: 同窗净交换量与总用电。",
     "CHOICE_1: 单外部流项 || 其余流项为零 || 能量平衡允许恢复目标量 || 有未记录的内部发电时不可外推",
     "CHOICE_2: 多能量流项 || 只有一个边界计量器 || 只约束合计净量 || 无原始计量口径时不能声称得到总量",
     "LIMITS: 具体版本的算法、阈值和偏差符号需逐条从原件核验。","WORK: 核对单独版本下的符号、能量流项和同窗数据。",
     "DELIVERABLE: 对应版本、数据窗口及可判定的目标量。","READY_WHEN: 证据指向同一版本、条件和变量。"].join("\n");
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"bounds",output_index:0,content_index:0,text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(input.session.adapter.revision===factorCheckRevision){
   const query=input.session.query;
   const factorFrame="ONEEARTH_FACTOR_AUDIT\nTARGET: 核查因素 X 对优先次序的影响，余项单列。\nMEASURE: 同一输入的排序。\nLIMITS: 原决策函数和完整记录尚待核实。";
   const mechanismFrame=[
    "ONEEARTH_MECHANISM_AUDIT","TARGET: 比较同窗净进线量和楼内总耗电。","MEASURE: 同一时间窗的楼内耗电量。",
    "CHOICE_1: 断开发电的单进线 || 无储能及其他流项 || 唯一的有符号净进线覆盖楼内用电 || 接入另一能量来源时不能这样计算",
    "CHOICE_2: 同窗接入分布式发电 || 单一净表且没有发电读数 || 净量只识别并网交换，零净量可以对应零用电零发电或两者均为 3 kWh || 缺独立发电读数不能识别总耗电",
    "CHOICE_3: 净表加独立发电表 || 同窗且无其他流项 || 净进口加本地发电由守恒恢复总耗电 || 时间窗不对齐或储能未核时无法按此相加",
    "LIMITS: 具体产品的符号、适用范围和测量精度需原件单独核验。","WORK: 核对同窗净表、发电表、其他流项及计量符号。",
    "DELIVERABLE: 两块表的同窗原始记录及流项核对单。","READY_WHEN: 同一时间窗、能量单位和进出口方向均可核对。",
   ].join("\n");
   let output:unknown;
   if(instructions.includes('"kind":"audited_method","ref":"M1"')){
    assert.deepEqual(input.capabilities,[]);
    output={kind:"reviewed_answer",review:{method:"limited",evidence:"not_applicable",context:"supported",action:"supported",check:"保持核定范围。"},
     answer:{kind:"audited_method",ref:"M1",sources:[]}};
   }else if(query==="factor-mechanism"){
    assert.match(instructions,/ONEEARTH_MECHANISM_AUDIT/u);
    output=mechanismFrame;
   }else if(input.phase===0){
    assert.match(instructions,/"kind":"check_factor_transform"/u);
    output={kind:"check_factor_transform",factor:"X",transform:"weight",from:1,to:4,
     ...(query==="factor-plan"?{}:{example:{algorithm:"weighted_rank",factors:["X","Y"],rows:[[2,0],[1,3]],weights:[1,1]}})};
   }else{
    assert.equal(input.researchCheck?.kind,"check_factor_transform");
    assert.match(instructions,/ONEEARTH_FACTOR_AUDIT/u);
    assert.doesNotMatch(instructions,/ONEEARTH_METHOD_AUDIT|ONEEARTH_LIMITED_AUDIT|"kind":"operations"/u);
    output=query==="factor-bypass"&&!correcting?fixedMethodFrame.join("\n"):factorFrame;
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"factor",output_index:0,content_index:0,text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(input.session.adapter.revision===auditedMethodRevision){
   const scoped=input.session.query.includes(methodURL);
   const limited=input.session.query.startsWith("method-limits");
   const rewrite=input.session.query.endsWith("rewrite");
   const followUp=input.session.query==="method-limits-follow-up";
   let output:unknown;
   if(instructions.includes("ONEEARTH_METHOD_AUDIT")){
    assert.doesNotMatch(visibleInput,/review_research_answer|record_research_audit/u);
    if(followUp){
     assert.equal(input.authorized.researchContext.previousWorkPlan.readyWhen,"按件号核准同日单位及容差，30 mm 单列补测。");
     assert.doesNotMatch(JSON.stringify(input.authorized.researchContext),/已证实甲有效|整批直接放行|所有尺寸可以放行/u);
    }
    if(scoped&&input.phase===0){
     assert.equal(input.targets.webResearch.sources[0].url,methodURL);
     output={kind:"operations",operations:[{action:{capability:"research_web",proposal:{mode:"read",sources:[{url:methodURL}]}}}]};
    }else{
     if(scoped)assert.ok(input.researchEvidence.some((item:{kind:string})=>item.kind==="web-excerpt"));
     output=(limited?limitedMethodFrame:scoped?subsetMethodFrame:fixedMethodFrame).join("\n");
    }
   }else{
    const ref=limited?"L1":"M1";
    assert.ok(instructions.includes('"kind":"audited_method","ref":"'+ref+'"'));
    assert.doesNotMatch(instructions,/"kind":"handoff"|"kind":"operations"/u);
    assert.deepEqual(input.capabilities,[]);
    assert.ok(input.prior.some((row:{decisionSummary?:{brief?:{method?:{kind:string}}}})=>
     row.decisionSummary?.brief?.method?.kind===(limited?"limited_delivery":"intervention")));
    const rows=input.session.query.startsWith("method-limits-unrelated")?[unrelatedRow]:verifiedRows;
    const sources=scoped?rows.map(quote=>({ref:"W1",witness:{quote}})):[];
    const selection={kind:"audited_method",ref,sources};
    const unchecked=limited?{kind:"answer",message:"已证实甲有效，所有尺寸可以放行。"}:
     {...selection,message:"已证实甲有效，所有尺寸可以放行。",firstAction:{readyWhen:"整批直接放行"}};
    output={kind:"reviewed_answer",review:{method:"limited",evidence:scoped?"supported":"limited",context:"supported",action:"supported",check:"核过对照范围与已读记录。"},
     answer:rewrite&&!correcting?unchecked:selection};
   }
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"audited-method",output_index:0,content_index:0,text:typeof output==="string"?output:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(input.session.adapter.revision===compactResearchHandoffRevision){
   const query=input.session.query;
   const auditCase=query.startsWith("compact-audit-");
   const ordinary=query==="compact-answer"||auditCase;
   const blindAudit=instructions.includes("你负责在没有候选答案的情况下独立核查");
   const finalReview=instructions.includes("你现在负责复核和重写科研答复");
   if(blindAudit){
    assert.doesNotMatch(instructions,/"kind":"handoff"|"kind":"reviewed_answer"/u);
    assert.doesNotMatch(instructions,/"kind":"record_research_audit"/u);
    assert.match(instructions,/^ONEEARTH_AUDIT$/mu);
    assert.match(instructions,/1000 UTF-8 字节/u);
    assert.doesNotMatch(visibleInput,/review_research_answer|record_research_audit|仅存内部的草稿标记/u);
   }else{
    assert.equal([...instructions.matchAll(/\{"kind":"handoff"/gu)].length,1);
    assert.match(instructions,/"sources":\[\{"ref":"C1","use":"/u);
    assert.doesNotMatch(instructions,/交接的 evidence 放在 firstAction|firstAction 含 purpose|交接格式示例/u);
   }
   if(!ordinary&&input.phase>0){
    assert.equal(input.catalogueFacts.counts.batches,2);
    assert.equal(input.catalogueFacts.counts.occurrences,2);
    assert.equal(input.catalogueFacts.counts.distinctEntries,1);
    assert.deepEqual(input.researchEvidence.map((row:{ref:string})=>row.ref),["C1"]);
   }
   const validHandoff=compactHandoff([{ref:"C1",use:"从权威发布目录定位原件入口。"}]);
   let decision:unknown;
   if(blindAudit){
    const lines=[...(query==="compact-audit-limits"?limitsFrame:auditFrame)];
    if(correcting){
     assert.match(instructions,/逐行填写/u);
     assert.doesNotMatch(instructions,/重新提交一个 JSON 对象/u);
    }
    if(query==="compact-audit-prose"){
     decision='建议查看原表。\n{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"不应有操作"}}]}';
    }else if(query==="compact-audit-read"&&input.phase===1){
     decision={kind:"calculate_example",operation:"arithmetic",arguments:'{"expression":"1+2"}'};
    }else{
     if(query==="compact-audit-read")assert.equal(input.researchCheck?.result?.value,3);
     if(!correcting){
      if(query==="compact-audit-missing")lines.splice(4,1);
      if(query==="compact-audit-duplicate")lines[2]="TARGET: 重复的目标行。";
      if(query==="compact-audit-oversize")lines[10]="ACTION: "+"查".repeat(334);
     }
     decision=lines.join("\r\n");
    }
   }else if(finalReview){
    assert.deepEqual(input.capabilities,[]);
    const saved=input.prior.find((row:{decisionSummary?:{kind:string}})=>row.decisionSummary?.kind==="record_research_audit")?.decisionSummary;
    const expected=query==="compact-audit-limits"?{...compactAudit,brief:{...compactAudit.brief,method:{kind:"limits",judgment:"本轮仅需交代已核定义。"}}}:compactAudit;
    assert.deepEqual(saved,expected);
    let answer:unknown=validHandoff;
    if(query==="compact-unverified")answer=compactHandoff([{ref:"C1",use:"主张已经查证的结果。",claim:compactMessage}]);
    if(query==="compact-final-corrects"&&!correcting)answer=compactLegacy;
    if(ordinary)answer={kind:"answer",message:compactMessage};
    decision={kind:"reviewed_answer",review:{method:"not_applicable",evidence:"limited",context:"supported",action:"supported",check:"已区分目录级线索和原件字段。"},answer};
   }else if(ordinary)decision={kind:"answer",message:draftMarker};
   else if(input.phase===0)decision={kind:"operations",operations:["原目录一","原目录二"].map(label=>({action:{capability:"find_materials",query:"compact-fixture "+label}}))};
   else if(query==="compact-unknown")decision=compactHandoff([{ref:"C999",use:"模拟未知引用。"}]);
   else if(query==="compact-draft-corrects"&&!correcting)decision=compactLegacy;
   else decision=validHandoff;
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"compact",output_index:0,content_index:0,text:typeof decision==="string"?decision:JSON.stringify(decision)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(input.session.adapter.revision===researchBlindAuditRevision){
   const query=input.session.query;
   const plain={kind:"answer",message:draftMarker};
   const verdict={kind:"reviewed_answer",review:{method:"revised",evidence:"limited",context:"supported",action:"supported",check:"同一结果不能区分两个解释。"},
    answer:{kind:"answer",message:publicFinal}};
   let output:unknown,defer=false;
   function assertReviewContract(closingKind:string){
    const allowed=instructions.includes("当前共余 0 次")?[]:["read_receipts","read_research_history","calculate_example"];
    const examples=instructions.split("\n").filter((line:string)=>line.startsWith('{"kind":')).map((line:string)=>JSON.parse(line).kind);
    assert.deepEqual(examples,[closingKind,...allowed]);
    assert.doesNotMatch(instructions,/"kind":"operations"|"kind":"clarify"|可用动作的格式示例/u);
    assert.deepEqual(input.capabilities,[]);
   }
   assert.equal(input.query,query);
   assert.ok(input.authorized?.researchState);
   if(instructions.includes("你负责在没有候选答案的情况下独立核查")){
    assertReviewContract("record_research_audit");
    assert.match(instructions,/1000 UTF-8 字节/u);
    assert.doesNotMatch(instructions,/"kind":"reviewed_answer"|"kind":"handoff"/u);
    assert.doesNotMatch(visibleInput,new RegExp(draftMarker+"|"+auditMarker+"|review_research_answer|record_research_audit","u"));
    assert.ok(input.prior.some((row:{phase:number;decisionSummary?:unknown})=>row.phase===0&&!Object.hasOwn(row,"decisionSummary")));
    if(query==="blind-invalid-audit")output=verdict;
    else if(query==="blind-check-limit"||query==="blind-with-check"&&input.phase===1){
     if(input.phase>2)assert.match(instructions,/当前共余 0 次/u);
     output={kind:"calculate_example",operation:"arithmetic",arguments:'{"expression":"1+2"}'};
    }else if(query==="blind-audit-corrects"){
     assert.equal(correcting,input.phase===2);
     output=correcting?audit:{...audit,brief:{...audit.brief,action:"查".repeat(334)}};
    }else{
     if(query==="blind-with-check"){
      assert.equal(input.researchCheck?.kind,"calculate_example");
      assert.equal(input.researchCheck?.status,"completed");
      assert.equal(input.researchCheck?.result?.value,3);
     }
     output=audit;
    }
   }else if(instructions.includes("你现在负责复核和重写科研答复")){
    assertReviewContract("reviewed_answer");
    assert.doesNotMatch(instructions,/"kind":"record_research_audit"/u);
    assert.equal(input.prior.find((row:{decisionSummary?:{kind:string}})=>row.decisionSummary?.kind==="review_research_answer").decisionSummary.draft.message,draftMarker);
    assert.deepEqual(input.prior.find((row:{decisionSummary?:{kind:string}})=>row.decisionSummary?.kind==="record_research_audit").decisionSummary,audit);
    if(query==="blind-final-corrects"){
     assert.equal(correcting,input.phase===3);
     output=correcting?{...verdict,answer:{kind:"handoff",message:publicFinal,firstAction:{
      purpose:"先验证材料能否比较",work:"取得约定条件下的原表和字典",deliverable:"可比范围核验表",
      readyWhen:"确认单位与粒度相同",gaps:["仍需原表"],evidence:[]}}}:{...verdict,review:{...verdict.review,check:""}};
    }else output=query==="blind-invalid-final"?audit:verdict;
    defer=query==="blind-cancel";
   }else{
    assert.doesNotMatch(visibleInput,new RegExp(draftMarker+"|"+auditMarker,"u"));
    output=query==="blind-early-audit"?audit:plain;
   }
   const respond=()=>res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"review",output_index:0,content_index:0,text:JSON.stringify(output)})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   if(defer)holdCancelledReview(respond);else respond();
   return;
  }
  if(input.session.adapter.revision===researchReviewRevision){
   const held=input.prior.find((row:{decisionSummary?:{kind:string}})=>row.decisionSummary?.kind==="review_research_answer");
   const draft="未核实的判断不应出现在流式正文中。";
   const plain={kind:"answer",message:draft};
   const verdict={kind:"reviewed_answer",review:{method:"revised",evidence:"limited",context:"supported",action:"supported",check:"已区分比较的条件和所需原件。"},
    answer:{kind:"answer",message:"已核对适用条件。先取得可比样本。"}};
   if(held){
    assert.match(instructions,/独立复核|复核和重写科研答复/u);
    assert.equal(held.decisionSummary.draft.message,draft);
   }
   const raw=JSON.stringify(held&&input.session.query!=="review-invalid"?verdict:plain);
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+
    JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"review",output_index:0,content_index:0,text:raw})+
    "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  assert.doesNotMatch(wire.input[1].content[0].text,/RAW_PRIVATE_MARKER/u);
  assert.match(instructions,/authorized\.researchState/u);
  assert.match(instructions,/材料不足时可用 answer/u);
  assert.match(instructions,/相同检索已返回无结果或渠道不可用时，不重复相同操作/u);
  assert.equal(wire.text,undefined);
  assert.equal(wire.response_format,undefined);
  if(input.session.adapter.revision==="flash-structured.v4"){
   assert.doesNotMatch(instructions,/Content-Type: text\/markdown/u);
   assert.match(instructions,/每次只输出一个JSON/u);
  }else{
   assert.equal(input.session.adapter.revision,evidenceContinuityRevision);
   assert.match(instructions,/authorized\.researchContext/u);
   assert.match(instructions,/普通答复用 \{"kind":"answer","message":"面向用户的答复"\}/u);
   assert.doesNotMatch(instructions,/每次只输出一个JSON/u);
   const contractExamples=instructions.split("\n").filter((line:string)=>line.startsWith('{"kind":'));
   if(correcting){
    assert.equal(input.phase,1);
    assert.ok(["invalid-decision","mixed-answer","invalid-json","bare-markdown"].includes(input.session.query));
    assert.deepEqual(input.receipts,[]);
    const corrected=instructions.split("上一阶段的回复格式未通过校验")[1].split("\n").slice(1,6);
    assert.deepEqual(corrected.slice(0,4).map((line:string)=>readRuntimeActionDecision(line,true,true).kind),["answer","clarify","operations","read_receipts"]);
    assert.equal(JSON.parse(corrected[4]).kind,"handoff");
    assert.equal(JSON.parse(contractExamples.at(-1)!).kind,"handoff");
   }else assert.deepEqual(contractExamples.map((line:string)=>JSON.parse(line).kind),["clarify","operations","read_receipts","handoff"]);
  }
  assert.equal(input.targets.catalogueQueries!==undefined,true);
  if(input.session.query.startsWith("read-recording-again")){
   const withSource=input.session.query.endsWith("with-source");
   assert.equal(input.authorized.materials.length,withSource?2:0);
   const excerpt=input.authorized.researchContext?.latestDelivery;
   assert.ok(excerpt&&(withSource?groundedParentText:scientificText).startsWith(excerpt));
   assert.ok(!input.authorized.history.some((entry:{role:string})=>entry.role==="assistant"));
   assert.deepEqual(input.receipts,[]);
  }
  if(input.session.query==="history-then-calculate"){
   const entry=input.authorized.researchArchiveIndex[0];
   assert.ok(entry.version&&entry.paragraphs[0].number===1);
   assert.equal(input.authorized.researchContext.archive,undefined);
   if(input.phase===1){
    assert.equal(input.researchCheck?.status,"completed");
    assert.equal(input.researchCheck.source.version,entry.version);
    assert.equal(input.researchCheck.paragraphs[0].text,scientificText);
   }
   if(input.phase===2){
    assert.equal(input.prior[1].researchCheck.paragraphs[0].text,scientificText);
    assert.equal(input.researchCheck?.scope,"example");
    assert.equal(input.researchCheck?.result?.value,5);
   }
   const result=input.phase===0?{kind:"read_research_history",version:entry.version,paragraphs:[1]}:
    input.phase===1?{kind:"calculate_example",operation:"arithmetic",arguments:JSON.stringify({expression:"(2+4+9)/3"})}:
    {kind:"answer",message:"已回读前轮说明。示例平均值为 5。"};
   res.writeHead(200,{"content-type":"text/event-stream"});
   res.end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text:JSON.stringify(result)})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
   return;
  }
  if(input.session.query==="unknown"){
   // Close the transport before any HTTP response identifies the outcome.
   res.destroy();return;
  }
  const decision=input.session.query==="multi-present"?{kind:"operations",operations:[{query:"不应先受理的公开查找"},{action:{capability:"present_catalogue",targetRef:"one"}},{action:{capability:"present_catalogue",targetRef:"two"}}]}:input.session.query==="clarify-late"&&input.phase===1?{kind:"clarify",message:"回执后选择资料方向",options:["原始方向","另一个方向"]}:input.session.query==="local-rejection"?{kind:"operations",operations:[{action:{capability:"query_catalogue",targetRef:"scope:local"}}]}:input.session.query==="invalid-decision"?{kind:"operations",operations:[{action:{capability:"present_catalogue",target:{unsafe:true}}}]}:input.session.query==="clarify"?(input.phase===0?{kind:"clarify",message:"选择资料方向",options:["原始方向","另一个方向"]}:(assert.equal(input.humanAnswer?.optionId,"option-1"),{kind:"answer",message:"已经读到当前补答"})):input.phase===0?{kind:"operations",operations:[{query:"原问题一",...(input.session.query==="independent"?{completion:"independent",cancelScope:"independent"}:{})},{query:"原问题二",...(input.session.query==="independent"?{completion:"independent",cancelScope:"independent"}:{})}]}:{kind:"answer",message:"已读取原始两份真实回执"};
  if(input.session.query==="clarify-late"&&input.phase===2)assert.equal(input.humanAnswer?.optionId,"option-1");
  if(input.phase===1&&!correcting&&input.session.query!=="clarify"){assert.equal(input.receipts.length,2);assert.ok(input.receipts.every((r:any)=>r.result?.items[0]?.title==="固定资料"));}
  const raw=input.session.query==="markdown-science"?JSON.stringify({kind:"answer",message:scientificText}):
   input.session.query==="bare-markdown"?"Content-Type: text/markdown\r\n\r\n"+scientificText:
   input.session.query==="invalid-json"?"{RAW_PRIVATE_MARKER":input.session.query==="mixed-answer"?
   JSON.stringify({kind:"answer",message:"RAW_PRIVATE_MARKER",limitations:["RAW_PRIVATE_MARKER"]}):input.session.query==="unavailable-capability"?
   JSON.stringify({kind:"operations",operations:[{action:{capability:"RAW_PRIVATE_MARKER"}}]}):input.session.query==="approved-evidence-gap"?
   JSON.stringify({kind:"answer",message:"现有目录缺实际记录。需要原始记录的时间戳和观测值才能继续比对。"}):
   input.session.query.startsWith("read-recording-again")?JSON.stringify({kind:"answer",message:"目录明写这两份资料（甲〔1〕；乙〔2〕）都以 19 小时记录一次。\n\n建议结合原文件做检查。"}):
   input.session.query==="dependent"&&input.phase===1?JSON.stringify({kind:"answer",message:[
    "已读取原始两份真实回执。","", "### 实测采样","", "| 条目 | 采样间隔 |","| --- | --- |",
    "| fixture:32〔1〕 | 6 小时 |","",
    "| 条目 | 说明 | 限制 |","| --- | --- | --- |",
    "| 同组（fixture:31 甲；32 乙） | 各自在 04:45 过境 | 仅能作为辅助线索 |",
    "","可以先把实际时刻整理到同一张表。",
   ].join("\n")}):input.session.query==="dependent"&&input.phase===0?JSON.stringify({kind:"operations",operations:[
    {action:{capability:"find_materials",query:"原问题一"}},{action:{capability:"find_materials",query:"原问题二"}},
   ]}):JSON.stringify(decision);
  res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text:raw})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });server.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const transport=((options:any,callback:any)=>http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port},callback)) as typeof https.request;
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point},summary={selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null};
 const scope={kind:"grid" as const,place:"本次明确附带的范围",selection,coverageScope:{id:randomUUID(),revision:"e".repeat(64),summary}};
 const loop=await runtimeActionLoop(tasks,[queryCatalogueActionDomain()],async(_db,body)=>body.query==="local-rejection"?{catalogueQueryTargets:{"scope:local":{capability:"query_catalogue",scope,expectedResearchRevision:0}}}:{},undefined,transport);
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await Promise.all([tasks.close(),other.close(),db.end(),research.close(),closeRuntimeModelCapacity()]);for(const [k,v] of old)if(v===undefined)delete process.env[k];else process.env[k]=v;});
 await tasks.chat.acquire();
 async function start(query:string,crashAfter?:number,givenKey?:string,runtime=loop,historySource?:{conversationId:string;runId:string;key:string}){const id=randomUUID(),conversationId=historySource?.conversationId??randomUUID(),turnId=randomUUID(),key=givenKey??randomBytes(32).toString("hex"),body:RuntimeTurnInput={query,conversationId,turnId,...(historySource?{previousTaskId:historySource.runId}:{}),history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"window-only"}}};
  const prepared=await runtime.prepare(id,body,key,research,historySource?{discoveryRunReference:{runId:historySource.runId,accessKey:historySource.key}}:undefined);assert.ok("kind" in prepared&&prepared.kind==="foreground");if(!("kind" in prepared)||prepared.kind!=="foreground")throw Error("prepare");
  await tasks.chat.admit(id,body,20,{threadId:conversationId,turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
  const originalCreate=tasks.operations.createInTransaction,originalHandoff=tasks.chat.handoffRuntimeActionInTransaction;let admitted=0;
  if(crashAfter===-1)tasks.chat.handoffRuntimeActionInTransaction=async()=>{throw Error("forced before factor confirmation handoff");};
  if(crashAfter!==undefined&&crashAfter>=0)tasks.operations.createInTransaction=async(...args)=>{if(admitted++===crashAfter)throw Error("forced first/partial admission interruption");return originalCreate(...args);};
  try{if(crashAfter===0||crashAfter===-1)await assert.rejects(modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prepared.run(id,new AbortController().signal,()=>{})));
  else {const outcome=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prepared.run(id,new AbortController().signal,()=>{}));if(outcome.kind==="reply"&&crashAfter!==-2)await tasks.chat.finish(id,outcome.payload.error?"failed":"complete",outcome.payload);}}
  finally{tasks.operations.createInTransaction=originalCreate;tasks.chat.handoffRuntimeActionInTransaction=originalHandoff;}
  return {id,body,key};
 }
 await assert.rejects(start("a".repeat(64),undefined,"a".repeat(64)),/凭据/u);assert.equal(calls,0);
 const run=await start("dependent");assert.equal(calls,1);
 let opCount=0,final:any;
 for(let i=0;i<12&&!final;i++){
  const worker=i%2?other:tasks,task=await worker.claim();if(!task){await new Promise(r=>setTimeout(r,210));continue;}assert.ok(task.lease);
  await runtimeTaskLease.run(task.lease,async()=>{
   if(task.body.type==="workspace-operation"){
    const op=await worker.operations!.read(task.id);assert.ok(op?.currentStepId);const dispatch=await worker.operations!.prepareDispatch(op.operationId,op.currentStepId!);assert.ok(dispatch);
    const first=op.input.query==="原问题一";
    const catalogue={level:"catalogue-metadata",description:first?"Results are available at 6 hour intervals.":"Files contain 15 minutes of data."};
    const result={batchId:op.operationId,query:op.input.query,complete:true,items:[{kind:"dataset",id:first?"fixture:31":"fixture:32",
     title:"固定资料",source:"固定源",url:"https://example.org/catalogue/"+(first?"31":"32"),catalogue}]};
    await worker.operations!.transaction(async tx=>{await worker.operations!.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:op.operationId}},{requireLease:true});await worker.operations!.finishInTransaction(tx,op.operationId,"complete",{result});});opCount++;
   }else{
    const result=await modelExecutionContext.run({role:"background",taskId:task.id,tasks:worker},()=>loop.run(task.id,task.body,Number(task.checkpoint!.phase),new AbortController().signal));
    if(result.constructor.name!=="TaskParked"){final=result;await worker.finish(task.id,"complete",result as import("./task-store").Payload);}
   }
  });
 }
 assert.equal(opCount,2);assert.equal(calls,2);assert.match(final.result.message,/已读取原始两份真实回执/u);
 assert.match(final.result.message,/可以先把实际时刻整理到同一张表/u);
 const deliveredProse=final.result.message.split("### 逐条目录时间依据")[0];
 assert.doesNotMatch(deliveredProse,/实测采样|6 小时|04:45/u);
 assert.match(deliveredProse,/仅能作为辅助线索/u);
 assert.match(final.result.message,/fixture:31）〔1〕/u);
 assert.match(final.result.message,/fixture:32）〔2〕/u);
 assert.match(final.result.message,/文件或场景时长，原句「Files contain 15 minutes of data\.」/u);
 assert.equal(final.result.workspaceDiscoveries.length,2);
 groundedParentText=final.result.message;
 assert.equal((await tasks.terminal(run.id))?.result&&((await tasks.terminal(run.id))?.result as {message:string}).message,final.result.message);
 const savedEvents=await tasks.chat.agUiEvents(run.id);
 assert.match(JSON.stringify(savedEvents),/Files contain 15 minutes of data/u);
 assert.doesNotMatch(JSON.stringify(savedEvents),/\| 6 小时 \||04:45/u);
 const next=await executorAuthorizedSources(tasks.operations,tasks,run.body.conversationId,run.id,{discoveryRunReference:{runId:run.id,accessKey:run.key}});
 assert.ok(next.history.some(item=>item.role==="assistant"&&item.text===final.result.message));
 for(const count of [0,1]){
  const gap=await start("gap-"+count,count);const before:number=calls;
  assert.equal((await tasks.operations.listForRun(gap.id)).length,count);
  tasks.chat.release();
  await waitForReleasedChatOwner(db);
  await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  assert.equal(calls,before);
  if(count===1){
   let claimed=await other.claim();
   while(claimed&&claimed.id!==gap.id){const prior=claimed;await runtimeTaskLease.run(prior.lease,()=>other.park!(prior.id,prior.checkpoint??{},Date.now()+60000));claimed=await other.claim();}
   assert.ok(claimed?.lease);const original=claimed;
   await runtimeTaskLease.run(original.lease,()=>modelExecutionContext.run({role:"background",taskId:original.id,tasks:other},()=>loop.run(original.id,original.body,0,new AbortController().signal)));
  }
  assert.equal((await tasks.operations.listForRun(gap.id)).length,2);
  assert.equal((await db.query("SELECT ready FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[gap.id])).rows[0].ready,true);
  await tasks.finish(gap.id,"cancelled",{error:"test cancelled after recovery",code:"cancelled"});
 }
 const independent=await start("independent");assert.equal(calls,5);
 let task=await tasks.claim();
 while(task&&task.id!==independent.id){const original=task;await runtimeTaskLease.run(original.lease,()=>tasks.park!(original.id,original.checkpoint??{},Date.now()+60000));task=await tasks.claim();}
 assert.equal(task?.id,independent.id);assert.ok(task?.lease);
 const ack=await runtimeTaskLease.run(task!.lease,()=>modelExecutionContext.run({role:"background",taskId:task!.id,tasks},()=>loop.run(task!.id,task!.body,0,new AbortController().signal)));
 assert.match((ack as any).result.message,/已受理2项/u);assert.equal(calls,5);await runtimeTaskLease.run(task!.lease,()=>tasks.finish(task!.id,"complete",ack as any));
 const clarified=await start("clarify");
 const ordinaryCard=await tasks.chat.agUiInterrupt(clarified.id);assert.equal(ordinaryCard?.runtimeAction,true);assert.equal(ordinaryCard?.operation,undefined);
 assert.doesNotMatch(JSON.stringify(ordinaryCard),/binding|accessHash|budgetOwner/u);
 const resume:import("./ag-ui-interrupt").AgUiResume={interruptId:clarified.id,status:"resolved",payload:{optionId:"option-1"}};
 const childBody={...clarified.body,previousTaskId:clarified.id,turnId:randomUUID(),query:"原始方向"};delete childBody.serverRuntimeAction;
 const boundLegacy=await (await import("./ag-ui-interrupt")).bindAgUiResume(tasks,childBody,resume);
 const bound=await tasks.operations.transaction(tx=>(import("./runtime-action-session")).then(m=>m.bindRuntimeActionResume(tx,boundLegacy,resume,clarified.key)));
 assert.ok(bound?.serverRuntimeAction);const childId=randomUUID(),childKey="d".repeat(64),beforeClarify=calls;
 const childPrep=await loop.prepare(childId,bound!,childKey,research);assert.ok("kind" in childPrep&&childPrep.kind==="foreground");
 await tasks.chat.admit(childId,bound!,20,{threadId:bound!.conversationId,turnId:bound!.turnId,fingerprint:childId,resume},undefined,undefined,(childPrep as any).executorAuthority);
 await (childPrep as any).run(childId,new AbortController().signal,()=>{});
 let childTask=await tasks.claim();while(childTask&&childTask.id!==childId){const current=childTask;await runtimeTaskLease.run(current.lease,()=>tasks.park!(current.id,current.checkpoint??{},Date.now()+60000));childTask=await tasks.claim();}
 assert.ok(childTask?.lease);const activeChild=childTask;
 const clarifiedAnswer=await runtimeTaskLease.run(activeChild.lease,()=>modelExecutionContext.run({role:"background",taskId:childId,tasks},()=>loop.run(childId,activeChild.body,1,new AbortController().signal)));
 assert.equal((clarifiedAnswer as any).result.message,"已经读到当前补答");assert.equal(calls,beforeClarify+1);await runtimeTaskLease.run(activeChild.lease,()=>tasks.finish(childId,"complete",clarifiedAnswer as any));
 for(const [query,reason,notice,shapeIssue] of [["invalid-decision","invalid-shape",/字段或内容不符合格式/u,"operation-action"],
  ["mixed-answer","invalid-shape",/字段或内容不符合格式/u,"answer-fields"],
  ["invalid-json","invalid-json",/没有返回可读取的 JSON/u,undefined],
  ["bare-markdown","invalid-json",/没有返回可读取的 JSON/u,undefined],
  ["unavailable-capability","unsupported-capability",/本轮未启用的能力/u,undefined]] as const){
  const before:number=calls,invalid=await start(query);
  assert.equal(calls,before+1);
  const lastPhase=reason==="unsupported-capability"?0:1;
  if(lastPhase===1){
   assert.equal(await tasks.terminal(invalid.id),undefined);
   let claimed=await other.claim();
   while(claimed&&claimed.id!==invalid.id){
    const intervening=claimed;
    await runtimeTaskLease.run(intervening.lease,()=>other.park!(intervening.id,intervening.checkpoint??{},Date.now()+60000));
    claimed=await other.claim();
   }
   assert.ok(claimed?.lease);
   const repair=claimed;
   assert.equal(repair.checkpoint?.phase,1);
   await runtimeTaskLease.run(repair.lease,async()=>{
    const result=await modelExecutionContext.run({role:"background",taskId:repair.id,tasks:other},()=>loop.run(repair.id,repair.body,1,new AbortController().signal));
    assert.ok("error" in result);
    assert.equal(result.code,"EXECUTOR_DECISION_INVALID");
    assert.equal(await other.finish(repair.id,"failed",result),true);
   });
  }
  const diagnostic=(phase:number)=>({stage:"structured-decision",phase,reason});
  const terminal=await tasks.terminal(invalid.id);
  assert.equal(terminal?.code,"EXECUTOR_DECISION_INVALID");
  assert.deepEqual(terminal?.decisionDiagnostic,diagnostic(lastPhase));
  assert.equal((terminal?.result as {message:string}).message,"本轮未受理资料或工作台操作。");
  assert.deepEqual(await tasks.operations.listForRun(invalid.id),[]);
  const {rows:stored}=await db.query("SELECT phase,state,decision,error,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[invalid.id]);
  assert.deepEqual(stored.map(row=>row.phase),lastPhase===1?[0,1]:[0]);
  for(const row of stored){
   assert.equal(row.state,"complete");
   assert.equal(row.decision,null);
   assert.deepEqual(row.error.decisionDiagnostic,diagnostic(row.phase));
   assert.equal(row.metadata?.decisionShapeIssue,shapeIssue);
  }
  assert.deepEqual(stored[0].metadata?.decisionCorrection,lastPhase===1?{previousPhase:0,reason}:undefined);
  if(lastPhase===1)assert.equal(stored[1].metadata?.decisionCorrection,undefined);
  const {rows:ledger}=await db.query(`SELECT execution_task_id,task_id,action_session_id,action_phase,ordinal,http_delivery
   FROM runtime_model_request_receipts WHERE execution_task_id=$1 ORDER BY ordinal`,[invalid.id]);
  assert.deepEqual(ledger,stored.map(({phase})=>({execution_task_id:invalid.id,task_id:invalid.id,action_session_id:invalid.id,action_phase:phase,
   ordinal:phase+1,http_delivery:{state:"http-response",status:200,outcome:"completed"}})));
  assert.equal(calls,before+lastPhase+1);
  const events=await tasks.chat.agUiEvents(invalid.id);
  const endings=events.filter(row=>row.event.type==="RUN_ERROR"||row.event.type==="RUN_FINISHED");
  assert.equal(endings.length,1);
  assert.equal(endings[0].event.type,"RUN_ERROR");
  assert.match(String(endings[0].event.message),notice);
  assert.match(String(endings[0].event.message),/未受理资料或工作台操作/u);
  assert.doesNotMatch(JSON.stringify({terminal,stored,events}),/RAW_PRIVATE_MARKER/u);
 }
 const beforeText=calls;
 const prose=await start("markdown-science");
 assert.equal(calls,beforeText+1);
 const archived=await tasks.chat.terminal(prose.id);
 assert.equal((archived?.result as {message:string}).message,scientificText);
 const proseEvents=(await tasks.chat.agUiEvents(prose.id)).map(row=>row.event);
 const finished=proseEvents.find(event=>event.type==="RUN_FINISHED");
 assert.equal(proseEvents.filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR").length,1);
 assert.match(JSON.stringify(finished),/两个样本的差值/u);
 assert.doesNotMatch(JSON.stringify(proseEvents),/Content-Type: text\/markdown/u);
 assert.ok(proseEvents.every(event=>!String(event.type).startsWith("TOOL_CALL")));
 assert.deepEqual(await tasks.operations.listForRun(prose.id),[]);
 const storedText=await db.query("SELECT decision FROM runtime_action_calls WHERE session_id=$1",[prose.id]);
 assert.deepEqual(storedText.rows,[{decision:{kind:"answer",message:scientificText,retainedFindings:[]}}]);
 const approved=await start("approved-evidence-gap");
 assert.match(String(((await tasks.chat.terminal(approved.id))?.result as {message?:string})?.message),/缺实际记录/u);
 assert.deepEqual(await tasks.operations.listForRun(approved.id),[]);
 const unknown=await start("unknown"),unknownCalls=calls;
 assert.equal((await tasks.operations.listForRun(unknown.id)).length,0);assert.equal((await tasks.chat.get(unknown.id))?.status,"running");
 tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));assert.equal(calls,unknownCalls);
 await tasks.finish(unknown.id,"cancelled",{error:"cancel unknown",code:"cancelled"});
 const beforeLocal=calls,local=await start("local-rejection");let localFailure:any;
 for(let i=0;i<16&&!localFailure;i++){
  const worker=i%2?tasks:other,task=await worker.claim();if(!task){await new Promise(r=>setTimeout(r,210));continue;}
  await runtimeTaskLease.run(task.lease,async()=>{
   if(task.body.type==="workspace-operation"){
    const op=await worker.operations!.read(task.id);assert.ok(op?.currentStepId);const dispatch=await worker.operations!.prepareDispatch(op.operationId,op.currentStepId!);assert.ok(dispatch);
    const catalogue={message:"原权威目录完成",gridCoverage:{status:"ready",revision:scope.coverageScope.revision,scopeId:scope.coverageScope.id,summary,count:0,members:[],sourceIds:[]},hainaCatalog:{endpoint:"http://127.0.0.1:12105"},hainaRecords:[],resultBatch:gridCatalogueBatch({taskId:op.operationId,conversationId:op.conversationId,turnId:String(op.input.sourceTurnId),batchId:String(op.input.sourceBatchId)},"原目录查询",[],scope.coverageScope.revision,true)};
    const result={catalogue};
    await worker.operations!.transaction(async tx=>{await worker.operations!.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:result as any},{requireLease:true});await worker.operations!.finishInTransaction(tx,op.operationId,"complete",result);});
   }else{
    const result=await modelExecutionContext.run({role:"background",taskId:task.id,tasks:worker},()=>loop.run(task.id,task.body,Number(task.checkpoint!.phase),new AbortController().signal));
    if(result.constructor.name!=="TaskParked"){localFailure=result;await worker.finish(task.id,(result as any).error?"failed":"complete",result as any);}
   }
  });
 }
 assert.equal(localFailure.code,"EXECUTOR_REQUEST_NOT_SENT");assert.equal(localFailure.modelDelivery.state,"not-sent");assert.equal(localFailure.result.catalogueResults.length,1);assert.equal(calls,beforeLocal+1,"phase1 local rejection must not enter transport");
 const localCall=(await db.query("SELECT state,error FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[local.id])).rows[0];assert.equal(localCall.state,"complete");assert.equal(localCall.error.modelDelivery.state,"not-sent");
 const cancelled=await start("unknown");await tasks.finish(cancelled.id,"cancelled",{error:"cancelled original",code:"cancelled"});const cancelledBefore=await tasks.terminal(cancelled.id);
 const callsBeforeCancelledResume=calls;
 const cancelledResume=await modelExecutionContext.run({role:"foreground",taskId:cancelled.id,tasks},()=>loop.run(cancelled.id,cancelled.body,1,new AbortController().signal));
 assert.ok("error" in cancelledResume);
 assert.equal(cancelledResume.code,"EXECUTOR_RESUME_BINDING_INVALID");
 assert.equal(calls,callsBeforeCancelledResume,"cancelled original cannot dispatch the next model call");
 assert.deepEqual(await tasks.terminal(cancelled.id),cancelledBefore,"cancelled original ending cannot be overwritten by a later not-sent path");
 const before=calls;tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));assert.equal(calls,before);
 assert.equal((await db.query("SELECT count(*) n FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR')",[run.id])).rows[0].n,"1");
 // Persist a run through the v4 admission path, then drain and resume through
 // the current registry. The original v4 phase 0 receives no extra dispatch.
 const v4=flashRuntimeActionAdapters(transport).find(adapter=>adapter.capabilities.identity.revision==="flash-structured.v4");
 assert.ok(v4);
 const previous=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,
  createRuntimeActionRegistry([{...v4,accepts:()=>true}]));
 const firstV4Call=calls;
 const late=await start("clarify-late",undefined,undefined,previous);
 assert.equal(calls,firstV4Call+1);
 assert.equal(late.body.serverRuntimeAction?.binding.adapter.revision,"flash-structured.v4");
 tasks.chat.release();
 await db.query("SELECT pg_advisory_xact_lock(7142531)");
 await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
 assert.equal(calls,firstV4Call+1);
 let lateFinal:any;
 for(let i=0;i<20&&!lateFinal;i++){
  const task=await tasks.claim();if(!task){await new Promise(r=>setTimeout(r,210));continue;}
  await runtimeTaskLease.run(task.lease,async()=>{
   if(task.id!==late.id&&task.body.runId!==late.id){await tasks.park!(task.id,task.checkpoint??{},Date.now()+60000);return;}
   if(task.body.type==="workspace-operation"){
    const op=(await tasks.operations.read(task.id))!,dispatch=(await tasks.operations.prepareDispatch(op.operationId,op.currentStepId!))!;
    const result={batchId:op.operationId,query:op.input.query,complete:true,items:[{kind:"dataset",id:"fixed",title:"固定资料",source:"固定源"}]};
    await tasks.operations.transaction(async tx=>{await tasks.operations.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:op.operationId}},{requireLease:true});await tasks.operations.finishInTransaction(tx,op.operationId,"complete",{result});});
   }else{
    const result=await modelExecutionContext.run({role:"background",taskId:task.id,tasks},()=>loop.run(task.id,task.body,Number(task.checkpoint!.phase),new AbortController().signal));
    if(result.constructor.name!=="TaskParked"){lateFinal=result;await tasks.finish(task.id,"complete",result as any);}
   }
  });
 }
 assert.equal(lateFinal.result.clarification,true);assert.equal(late.body.serverRuntimeAction!.phase,0);
 const lateCard=await tasks.chat.agUiInterrupt(late.id);assert.equal(lateCard?.runtimeAction,true);assert.equal(lateCard?.operation,undefined);
 const lateResume:import("./ag-ui-interrupt").AgUiResume={interruptId:late.id,status:"resolved",payload:{optionId:"option-1"}};
 const lateChild={...late.body,previousTaskId:late.id,turnId:randomUUID(),query:"原始方向"};delete lateChild.serverRuntimeAction;
 const legacyBound=await(await import("./ag-ui-interrupt")).bindAgUiResume(tasks,lateChild,lateResume);
 const lateBound=await tasks.operations.transaction(tx=>import("./runtime-action-session").then(m=>m.bindRuntimeActionResume(tx,legacyBound,lateResume,late.key)));
 assert.equal(lateBound!.serverRuntimeAction!.phase,2);assert.deepEqual(lateBound!.serverRuntimeAction!.humanAnswer,{optionId:"option-1"});
 assert.equal(lateBound!.serverRuntimeAction!.binding.adapter.revision,"flash-structured.v4");
 const lateChildId=randomUUID(),lateChildKey=randomBytes(32).toString("hex"),latePrep=await loop.prepare(lateChildId,lateBound!,lateChildKey,research);
 await tasks.chat.admit(lateChildId,lateBound!,20,{threadId:lateBound!.conversationId,turnId:lateBound!.turnId,fingerprint:lateChildId,resume:lateResume},undefined,undefined,(latePrep as any).executorAuthority);
 await(latePrep as any).run(lateChildId,new AbortController().signal,()=>{});
 const lateTask=await tasks.claim();assert.equal(lateTask?.id,lateChildId);assert.ok(lateTask?.lease);
 await runtimeTaskLease.run(lateTask!.lease,async()=>{const result=await modelExecutionContext.run({role:"background",taskId:lateChildId,tasks},()=>loop.run(lateChildId,lateTask!.body,2,new AbortController().signal));assert.equal((result as any).result.message,"已读取原始两份真实回执");await tasks.finish(lateChildId,"complete",result as any);});
 assert.equal((await tasks.chat.agUiInterrupt(late.id))?.runtimeAction,true,"consumed card replay preserves only the public source flag");
 assert.equal(calls,firstV4Call+3);
 const v4Budget=(await db.query("SELECT execution_task_id,ordinal,http_delivery FROM runtime_model_request_receipts WHERE task_id=$1 ORDER BY ordinal",[late.id])).rows;
 assert.deepEqual(v4Budget.map(row=>[row.execution_task_id,row.ordinal,row.http_delivery.outcome]),
  [[late.id,1,"completed"],[late.id,2,"completed"],[lateChildId,3,"completed"]]);
 assert.deepEqual((await db.query("SELECT phase,decision->>'kind' AS kind FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[late.id])).rows,
  [{phase:0,kind:"operations"},{phase:1,kind:"clarify"},{phase:2,kind:"answer"}]);

 const unsupported=await start("multi-present");
 assert.equal((await tasks.chat.terminal(unsupported.id))?.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");
 assert.equal((await tasks.operations.listForRun(unsupported.id)).length,0,"whole decision rejects before its first otherwise legal operation");
 const refusedCall=(await db.query("SELECT decision,error FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[unsupported.id])).rows[0];
 assert.equal(refusedCall.decision.operations.length,3);assert.equal(refusedCall.error.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");

 const beforeFollowUps=calls;
 await assert.rejects(executorAuthorizedSources(tasks.operations,tasks,run.body.conversationId,run.id),/读取权限/u);
 for(const withSource of [true,false]){
  const parent=withSource?run:prose;
  const follow=await start("read-recording-again-"+(withSource?"with-source":"without-source"),undefined,undefined,loop,
   {conversationId:parent.body.conversationId,runId:parent.id,key:parent.key});
  const terminal=await tasks.chat.terminal(follow.id);
  const reply=terminal?.result as {message:string;workspaceDiscoveries:unknown[]};
  assert.equal(reply.workspaceDiscoveries.length,withSource?2:0);
  assert.match(reply.message,/建议结合原文件做检查/u);
  assert.doesNotMatch(reply.message,/19 小时/u);
  if(withSource)assert.match(reply.message,/Files contain 15 minutes of data/u);
  else{
   assert.match(reply.message,/缺少能逐条核对的来源绑定，待核/u);
   assert.doesNotMatch(reply.message,/Files contain|Results are available/u);
  }
  const events=JSON.stringify(await tasks.chat.agUiEvents(follow.id));
  assert.match(events,/逐条目录时间依据/u);
  assert.doesNotMatch(events,/19 小时/u);
  assert.deepEqual(await tasks.operations.listForRun(follow.id),[]);
  const originalDecision=(await db.query("SELECT decision FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[follow.id])).rows[0].decision;
  assert.match(originalDecision.message,/19 小时/u);
 }
 assert.equal(calls,beforeFollowUps+2,"each next turn reads saved history and returns one model decision");

 const beforeChecks=calls;
 const checks=await start("history-then-calculate",undefined,undefined,loop,{conversationId:prose.body.conversationId,runId:prose.id,key:prose.key});
 let checkWorker=await tasks.claim();
 while(checkWorker&&checkWorker.id!==checks.id){
  const pending=checkWorker;
  await runtimeTaskLease.run(pending.lease,()=>tasks.park!(pending.id,pending.checkpoint??{},Date.now()+60000));
  checkWorker=await tasks.claim();
 }
 assert.ok(checkWorker?.lease);
 const claimedChecks=checkWorker;
 await runtimeTaskLease.run(claimedChecks.lease,async()=>{
  const answer=await modelExecutionContext.run({role:"background",taskId:checks.id,tasks},
   ()=>loop.run(checks.id,claimedChecks.body,1,new AbortController().signal));
  assert.match((answer as {result:{message:string}}).result.message,/示例平均值为 5/u);
  await tasks.finish(checks.id,"complete",answer as import("./task-store").Payload);
 });
 assert.equal(calls,beforeChecks+3);
 assert.deepEqual(await tasks.operations.listForRun(checks.id),[]);
 const inspected=await db.query("SELECT input->'researchCheck' AS receipt FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[checks.id]);
 assert.deepEqual(inspected.rows.map(row=>row.receipt?.kind),[undefined,"read_research_history","calculate_example"]);

 const v13Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport,undefined,true));
 const v13=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v13Registry);
 for(const query of ["review-good","review-invalid","review-cancel"]){
  const pending=await start(query,undefined,undefined,v13);
  assert.equal(await tasks.terminal(pending.id),undefined);
  assert.doesNotMatch(JSON.stringify(await tasks.chat.agUiEvents(pending.id)),/未核实的判断/u);
  const held=await db.query("SELECT decision FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[pending.id]);
  assert.equal(held.rows[0].decision.kind,"review_research_answer");
  let worker=await tasks.claim();
  while(worker&&worker.id!==pending.id){
   const item=worker;
   await runtimeTaskLease.run(item.lease,()=>tasks.park!(item.id,item.checkpoint??{},Date.now()+60000));
   worker=await tasks.claim();
  }
  assert.ok(worker?.lease);
  const current=worker;
  await runtimeTaskLease.run(current.lease,async()=>{
   if(query==="review-cancel"){
    assert.equal(await tasks.finish(pending.id,"cancelled",{error:"fixture cancelled before review"}),true);
    return;
   }
   const payload=await modelExecutionContext.run({role:"background",taskId:pending.id,tasks},
    ()=>v13.run(pending.id,current.body,1,new AbortController().signal));
   assert.equal(await tasks.finish(pending.id,query==="review-good"?"complete":"failed",payload as import("./task-store").Payload),true);
  });
  const terminal=await tasks.terminal(pending.id);
  const events=await tasks.chat.agUiEvents(pending.id);
  assert.doesNotMatch(JSON.stringify({terminal,events}),/未核实的判断|researchReview|review_research_answer/u);
  if(query==="review-good"){
   assert.match(JSON.stringify(terminal),/已核对适用条件/u);
   assert.equal((await db.query("SELECT decision->'researchReview' AS metadata FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[pending.id])).rows[0].metadata.method,"revised");
  }else assert.ok(terminal?.error);
 }

 const v14Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport,undefined,false,true));
 const v14=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v14Registry);
 const cases=[
  {query:"blind-good",decisions:["review_research_answer","record_research_audit","answer"],status:"complete"},
  {query:"blind-with-check",decisions:["review_research_answer","calculate_example","record_research_audit","answer"],status:"complete"},
  {query:"blind-early-audit",decisions:[null,null],status:"failed"},
  {query:"blind-invalid-audit",decisions:["review_research_answer",null,null],status:"failed"},
  {query:"blind-invalid-final",decisions:["review_research_answer","record_research_audit",null,null],status:"failed"},
  {query:"blind-audit-corrects",decisions:["review_research_answer",null,"record_research_audit","answer"],status:"complete"},
  {query:"blind-final-corrects",decisions:["review_research_answer","record_research_audit",null,"answer"],status:"complete"},
  {query:"blind-check-limit",decisions:["review_research_answer","calculate_example","calculate_example",null,null],status:"failed"},
  {query:"blind-cancel",decisions:["review_research_answer","record_research_audit",null],status:"cancelled"},
 ] as const;
 const internalMarkers=new RegExp([draftMarker,auditMarker,"researchReview","review_research_answer","record_research_audit"].join("|"),"u");
 for(const {query,decisions,status} of cases){
  const before:number=calls;
  const pending=await start(query,undefined,undefined,v14);
  assert.equal(pending.body.serverRuntimeAction?.binding.adapter.revision,researchBlindAuditRevision);
  assert.equal(await tasks.terminal(pending.id),undefined);
  assert.doesNotMatch(JSON.stringify(await tasks.chat.agUiEvents(pending.id)),internalMarkers);
  let lease=await tasks.claim();
  while(lease&&lease.id!==pending.id){
   const item=lease;
   await runtimeTaskLease.run(item.lease,()=>tasks.park!(item.id,item.checkpoint??{},Date.now()+60000));
   lease=await tasks.claim();
  }
  assert.ok(lease?.lease);
  const task=lease;
  await runtimeTaskLease.run(task.lease,async()=>{
   const foreground=modelExecutionContext.run({role:"background",taskId:pending.id,tasks},
    ()=>v14.run(pending.id,task.body,1,new AbortController().signal));
   if(status==="cancelled"){
    const respond=await Promise.race([cancelledReviewReady,foreground.then(()=>{throw Error("fixture terminated before synthesis");})]);
    assert.equal(await tasks.finish(pending.id,"cancelled",{error:"fixture cancelled before review delivery"}),true);
    respond();
    await foreground;
   }else{
    const payload=await foreground;
    assert.equal(await tasks.finish(pending.id,status,payload as import("./task-store").Payload),true);
   }
  });
  const terminal=await tasks.terminal(pending.id);
  const events=await tasks.chat.agUiEvents(pending.id);
  assert.doesNotMatch(JSON.stringify({terminal,events}),internalMarkers);
  if(status==="complete"){
   const message=(terminal?.result as {message:string}).message;
   if(query==="blind-final-corrects"){
    assert.ok(message.startsWith(publicFinal));
    assert.match(message,/\*\*继续条件\*\*　确认单位与粒度相同/u);
   }else assert.equal(message,publicFinal);
  }
  else{
   assert.ok(terminal?.error);
   assert.doesNotMatch(JSON.stringify({terminal,events}),/两种情况都可能得到同一结果/u);
  }
  const {rows:stored}=await db.query("SELECT phase,decision,ready FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[pending.id]);
  assert.deepEqual(stored.map(row=>row.decision?.kind??null),decisions);
  assert.ok(stored.filter(row=>row.decision&&row.decision.kind!=="answer").every(row=>row.ready));
  const {rows:ledger}=await db.query("SELECT action_phase,ordinal FROM runtime_model_request_receipts WHERE action_session_id=$1 ORDER BY ordinal",[pending.id]);
  assert.deepEqual(ledger,decisions.map((_,phase)=>({action_phase:phase,ordinal:phase+1})));
  assert.equal(calls,before+decisions.length);
  assert.deepEqual(await tasks.operations.listForRun(pending.id),[]);
 }

 process.env.ONEEARTH_R2_COMPACT_HANDOFF_ENABLED="true";
 const v15Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_COMPACT_HANDOFF_ENABLED;
 const v15=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v15Registry);
 const compactCases=[
  {query:"compact-good",decisions:["operations","review_research_answer","record_research_audit","answer"],status:"complete"},
  {query:"compact-draft-corrects",decisions:["operations",null,"review_research_answer","record_research_audit","answer"],status:"complete"},
  {query:"compact-final-corrects",decisions:["operations","review_research_answer","record_research_audit",null,"answer"],status:"complete"},
  {query:"compact-unknown",decisions:["operations",null,null],status:"failed"},
  {query:"compact-unverified",decisions:["operations","review_research_answer","record_research_audit",null,null],status:"failed"},
  {query:"compact-answer",decisions:["review_research_answer","record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-limits",decisions:["review_research_answer","record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-read",decisions:["review_research_answer","calculate_example","record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-missing",decisions:["review_research_answer",null,"record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-duplicate",decisions:["review_research_answer",null,"record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-oversize",decisions:["review_research_answer",null,"record_research_audit","answer"],status:"complete"},
  {query:"compact-audit-prose",decisions:["review_research_answer",null,null],status:"failed"},
 ] as const;
 for(const {query,decisions,status} of compactCases){
  const before:number=calls;
  const pending=await start(query,undefined,undefined,v15);
  assert.equal(pending.body.serverRuntimeAction?.binding.adapter.revision,compactResearchHandoffRevision);
  assert.equal(await tasks.terminal(pending.id),undefined);
  for(let attempt=0;attempt<20&&!await tasks.terminal(pending.id);attempt++){
   const task=await tasks.claim();
   if(!task){await new Promise(resolve=>setTimeout(resolve,50));continue;}
   assert.ok(task.lease);
   await runtimeTaskLease.run(task.lease,async()=>{
    if(task.body.type==="workspace-operation"){
     const op=await tasks.operations.read(task.id);
     if(op?.activeRunId===pending.id){
      assert.ok(op.currentStepId);
      const dispatch=await tasks.operations.prepareDispatch(op.operationId,op.currentStepId);
      assert.ok(dispatch);
      const result={batchId:op.operationId,query:op.input.query,complete:true,items:[{kind:"dataset",id:"haina:10",
       title:"已核目录条目",source:"已核发布方",url:compactPortal,catalogue:{level:"catalogue-metadata",version:"1.2"}}]};
      await tasks.operations.transaction(async tx=>{
       await tasks.operations.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",
        requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:op.operationId}},{requireLease:true});
       await tasks.operations.finishInTransaction(tx,op.operationId,"complete",{result});
      });
      return;
     }
    }
    if(task.id!==pending.id){
     await tasks.park!(task.id,task.checkpoint??{},Date.now()+60000);
     return;
    }
    const payload=await modelExecutionContext.run({role:"background",taskId:pending.id,tasks},
     ()=>v15.run(pending.id,task.body,Number(task.checkpoint?.phase),new AbortController().signal));
    if(payload.constructor.name==="TaskParked")return;
    assert.equal(await tasks.finish(pending.id,status,payload as import("./task-store").Payload),true);
   });
  }
  const terminal=await tasks.terminal(pending.id);
  assert.ok(terminal);
  const events=await tasks.chat.agUiEvents(pending.id);
  assert.doesNotMatch(JSON.stringify({terminal,events}),internalMarkers);
  assert.doesNotMatch(JSON.stringify({terminal,events}),/内部核查只见/u);
  const {rows:stored}=await db.query("SELECT phase,decision,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[pending.id]);
  assert.deepEqual(stored.map(row=>row.decision?.kind??null),decisions);
  assert.equal(calls,before+decisions.length);
  const {rows:ledger}=await db.query("SELECT action_phase,ordinal FROM runtime_model_request_receipts WHERE action_session_id=$1 ORDER BY ordinal",[pending.id]);
  assert.deepEqual(ledger,decisions.map((_,phase)=>({action_phase:phase,ordinal:phase+1})));
  if(status==="failed"){
   assert.equal(terminal.code,"EXECUTOR_DECISION_INVALID");
   assert.equal(stored.at(-1)?.metadata?.decisionShapeIssue,query==="compact-audit-prose"?"decision-kind":"answer-fields");
   assert.doesNotMatch(JSON.stringify({terminal,events}),/现有目录可以定位候选文件/u);
  }else{
   const message=(terminal.result as {message:string}).message;
   if(query==="compact-answer"||query.startsWith("compact-audit-"))assert.equal(message,compactMessage);
   else{
    assert.ok(message.startsWith(compactMessage));
    assert.equal([...message.matchAll(/2 批目录记录，2 条次，按来源及条目 ID 去重后核定 1 项/gu)].length,1);
    assert.ok(message.includes(compactPortal));
    assert.match(message,/取件线索[^]*已核目录条目[^]*目录版本 1\.2/u);
    assert.doesNotMatch(message,/已读依据|\[\[来源:|\[\[目录统计/u);
    const {rows:[delivery]}=await db.query("SELECT work_plan FROM runtime_research_deliveries WHERE run_id=$1",[pending.id]);
    assert.equal(delivery?.work_plan?.readyWhen,compactStep.readyWhen);
    assert.equal(delivery?.work_plan?.evidenceUses?.[0]?.level,"locator");
   }
  }
  if(query.startsWith("compact-audit-")){
   assert.deepEqual(await tasks.operations.listForRun(pending.id),[]);
   if(status==="complete"&&decisions.some(decision=>decision===null))
    assert.equal(stored[1]?.metadata?.decisionShapeIssue,"decision-kind");
  }
 }

 process.env.ONEEARTH_R2_AUDITED_METHOD_ENABLED="true";
 const v16Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_AUDITED_METHOD_ENABLED;
 const v16=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v16Registry);
 let scopedParent:{conversationId:string;runId:string;key:string}|undefined;
 const methodQueries=["method-fixed","method-rewrite","method-subset "+methodURL,"method-limits-rewrite",
  "method-limits-unrelated "+methodURL,"method-limits-subset "+methodURL,"method-limits-follow-up"];
 for(const query of methodQueries){
  const before:number=calls;
  const scoped=query.includes(methodURL),limited=query.startsWith("method-limits"),rewrite=query.endsWith("rewrite");
  const pending=await start(query,undefined,undefined,v16,query==="method-limits-follow-up"?scopedParent:undefined);
  assert.equal(pending.body.serverRuntimeAction?.binding.adapter.revision,auditedMethodRevision);
  assert.equal(await tasks.terminal(pending.id),undefined);
  for(let attempt=0;attempt<24&&!await tasks.terminal(pending.id);attempt++){
   const task=await tasks.claim();
   if(!task){await new Promise(resolve=>setTimeout(resolve,50));continue;}
   assert.ok(task.lease);
   await runtimeTaskLease.run(task.lease,async()=>{
    if(task.body.type==="workspace-operation"){
     const op=await tasks.operations.read(task.id);
     if(op?.activeRunId===pending.id){
      assert.equal(op.kind,"research-web");assert.ok(op.currentStepId);
      const dispatch=await tasks.operations.prepareDispatch(op.operationId,op.currentStepId);
      assert.ok(dispatch);
      const webResearch={mode:"read",complete:true,searches:[{engine:"本地原件夹具",query:methodURL,status:"done",hits:[{
       title:"同日配对记录 R1 及附录",url:methodURL,version:"R1",snippet:"本地构造原件",stage:"pdf-excerpt",readBy:"platform",pageExcerpt:[...verifiedRows,unrelatedRow].join("\n"),
      }]}]};
      await tasks.operations.transaction(async tx=>{
       await tasks.operations.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",
        requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{webResearch}},{requireLease:true});
       await tasks.operations.finishInTransaction(tx,op.operationId,"complete",{webResearch});
      });
      return;
     }
    }
    if(task.id!==pending.id){
     await tasks.park!(task.id,task.checkpoint??{},Date.now()+60000);
     return;
    }
    const payload=await modelExecutionContext.run({role:"background",taskId:pending.id,tasks},
     ()=>v16.run(pending.id,task.body,Number(task.checkpoint?.phase),new AbortController().signal));
    if(payload.constructor.name==="TaskParked")return;
    assert.equal(await tasks.finish(pending.id,"complete",payload as import("./task-store").Payload),true);
   });
  }
  const terminal=await tasks.terminal(pending.id);
  assert.ok(terminal?.result);assert.equal(terminal.error,undefined);
  const message=(terminal.result as {message:string}).message;
  const events=await tasks.chat.agUiEvents(pending.id);
  assert.doesNotMatch(JSON.stringify({terminal,events}),/已证实甲有效|整批直接放行|所有尺寸可以放行|ONEEARTH_METHOD_AUDIT/u);
  if(!limited)assert.match(message,/检验推理的示例[^]*实测依据另列/u);
  const {rows:[delivery]}=await db.query("SELECT items,work_plan FROM runtime_research_deliveries WHERE run_id=$1",[pending.id]);
  assert.ok(delivery?.work_plan);assert.deepEqual(delivery.items,[]);
  assert.doesNotMatch(JSON.stringify(delivery),/已证实甲有效|整批直接放行/u);
  const {rows:stored}=await db.query("SELECT phase,decision,error FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[pending.id]);
  const expected=scoped?["operations","record_research_audit","answer"]:rewrite?["record_research_audit",null,"answer"]:
   ["record_research_audit","answer"];
  assert.deepEqual(stored.map(row=>row.decision?.kind??null),expected);
  assert.equal(calls,before+expected.length);
  if(rewrite)assert.equal(stored[1].error?.code,"EXECUTOR_DECISION_INVALID");
  if(scoped){
   assert.match(message,limited?/可以整理下文实际列出的已核记录。其余任务仍须/u:/条件单独不足以放行/u);
   if(query.startsWith("method-limits-unrelated")){
    assert.ok(message.includes(unrelatedRow));
    assert.equal([...message.matchAll(/已读依据/gu)].length,1);
    for(const row of verifiedRows)assert.ok(!message.includes(row));
   }else{
    for(const row of verifiedRows)assert.ok(message.includes(row));
    assert.equal([...message.matchAll(/已读依据/gu)].length,2);
   }
   assert.match(delivery.work_plan.readyWhen,limited?/30 mm 单列补测/u:/30 mm 须单独获得同协议配对记录/u);
   if(query.startsWith("method-limits-subset"))scopedParent={conversationId:pending.body.conversationId,runId:pending.id,key:pending.key};
  }else if(limited){
   assert.match(message,/本轮无可验证的实测/u);
   assert.doesNotMatch(message,/可以整理下文实际列出的已核记录|已读依据/u);
  }else{
   assert.match(message,/不能作为排除其他合格情形的必要门槛/u);
   assert.match(delivery.work_plan.work,/固定乙/u);
   assert.match(message,/本轮无可验证的实测/u);
   assert.doesNotMatch(message,/已读依据/u);
  }
 }

 process.env.ONEEARTH_R2_FACTOR_CHECK_ENABLED="true";
 const v17Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_FACTOR_CHECK_ENABLED;
 const v17=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v17Registry);
 for(const query of ["factor-proof","factor-plan","factor-bypass","factor-mechanism"]){
  const before:number=calls;
  const pending=await start(query,undefined,undefined,v17);
  assert.equal(pending.body.serverRuntimeAction?.binding.adapter.revision,factorCheckRevision);
  assert.equal(await tasks.terminal(pending.id),undefined);
  let task=await tasks.claim();
  while(task&&task.id!==pending.id){
   const item=task;
   await runtimeTaskLease.run(item.lease,()=>tasks.park!(item.id,item.checkpoint??{},Date.now()+60000));
   task=await tasks.claim();
  }
  assert.ok(task?.lease);
  const active=task;
  await runtimeTaskLease.run(active.lease,async()=>{
   const payload=await modelExecutionContext.run({role:"background",taskId:pending.id,tasks},
    ()=>v17.run(pending.id,active.body,Number(active.checkpoint?.phase),new AbortController().signal));
   assert.equal(await tasks.finish(pending.id,"complete",payload as import("./task-store").Payload),true);
  });
  const terminal=await tasks.terminal(pending.id);
  assert.ok(terminal?.result);assert.equal(terminal.error,undefined);
  const message=(terminal.result as {message:string}).message;
  assert.match(message,/本轮无可验证的实测/u);
  assert.doesNotMatch(JSON.stringify({terminal,events:await tasks.chat.agUiEvents(pending.id)}),/ONEEARTH_FACTOR_AUDIT|ONEEARTH_MECHANISM_AUDIT|record_research_audit/u);
  const {rows:stored}=await db.query("SELECT phase,decision,error FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[pending.id]);
  if(query==="factor-mechanism"){
   assert.deepEqual(stored.map(row=>row.decision?.kind),["record_research_audit","answer"]);
   assert.match(message,/条件性机制判断[^]*唯一的有符号净进线[^]*净量只识别并网交换[^]*守恒恢复总耗电[^]*实测精度/u);
  }else{
   const expected=query==="factor-bypass"?["check_factor_transform",null,"record_research_audit","answer"]:
    ["check_factor_transform","record_research_audit","answer"];
   assert.deepEqual(stored.map(row=>row.decision?.kind??null),expected);
   if(query==="factor-bypass")assert.equal(stored[1].error?.code,"EXECUTOR_DECISION_INVALID");
   assert.match(message,/只改「X」[^]*1 → 4[^]*删项检验[^]*统一标准化[^]*其余列的原值、尺度和权重/u);
   if(query==="factor-plan")assert.match(message,/没有原决策函数[^]*不能声称实际分类或排序会变化/u);
   else assert.match(message,/构造示例的运行结果[^]*基线 2 > 1；单因素对照 1 > 2/u);
   const {rows:[delivery]}=await db.query("SELECT work_plan FROM runtime_research_deliveries WHERE run_id=$1",[pending.id]);
   assert.match(delivery?.work_plan?.work,/只将「X」[^]*其余列的原值、尺度和权重/u);
  }
  assert.equal(calls,before+stored.length);
  assert.deepEqual(await tasks.operations.listForRun(pending.id),[]);
 }

 process.env.ONEEARTH_R2_EVIDENCE_BOUNDS_ENABLED="true";
 const v18Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_EVIDENCE_BOUNDS_ENABLED;
 const v18=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v18Registry);
 process.env.ONEEARTH_R2_DOCUMENT_EVIDENCE_ENABLED="true";
 const v20Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_DOCUMENT_EVIDENCE_ENABLED;
 const v20=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v20Registry);
 process.env.ONEEARTH_R2_INTEGRATED_EVIDENCE_ENABLED="true";
 const v22Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_INTEGRATED_EVIDENCE_ENABLED;
 const v22=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v22Registry);
 process.env.ONEEARTH_R2_RECOVERED_EVIDENCE_ENABLED="true";
 const v24Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_RECOVERED_EVIDENCE_ENABLED;
 const v24=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v24Registry);
 process.env.ONEEARTH_R2_FACTOR_RESULT_ENABLED="true";
 const v21Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_FACTOR_RESULT_ENABLED;
 const v21=await runtimeActionLoop(tasks,[workspaceWebResearchDomain()],async()=>({}),undefined,transport,v21Registry);
 const documentQueries=documentCases.map(item=>item+" "+originalURL);
 const v18Queries=["bound-factor","bound-unwitnessed","bound-valid "+productURL,"bound-version-mismatch "+productURL,"bound-mechanism-mismatch "+productURL];
 const v22DocumentQueries=documentQueries.filter(query=>/document-(?:correct|unversioned|unsigned-quote-mismatch)\b/u.test(query));
 async function driveDocumentCase(query:string,runtime:typeof v24,expectedRevision:string,
  historySource?:{conversationId:string;runId:string;key:string}){
  const factorDocument=query===factorDocumentQuestion;
  const documentTest=documentQueries.includes(query)||factorDocument||query===documentFollowupQuery;
  const unversioned=query.startsWith("document-unversioned");
  const legacyDocument=query===legacyDocumentQuery;
  const unsignedDocument=query.startsWith("document-unsigned-");
  const active=await start(query,undefined,undefined,runtime,historySource);
  assert.equal(active.body.serverRuntimeAction?.binding.adapter.revision,expectedRevision);
  for(let attempt=0;attempt<24&&!await tasks.terminal(active.id);attempt++){
   const task=await tasks.claim();
   if(!task){await new Promise(resolve=>setTimeout(resolve,50));continue;}
   assert.ok(task.lease);
   await runtimeTaskLease.run(task.lease,async()=>{
    if(task.body.type==="workspace-operation"){
     const op=await tasks.operations.read(task.id);
     if(op?.activeRunId===active.id){
      assert.equal(op.kind,"research-web");assert.ok(op.currentStepId);
      const dispatch=await tasks.operations.prepareDispatch(op.operationId,op.currentStepId);
      assert.ok(dispatch);
      const webResearch=documentTest||legacyDocument?{mode:"read",complete:true,receiptVersion:1,searches:[{
       engine:unsignedDocument?"DeepSeek Fetch":"原站读取",query:originalURL,requestUrl:actualURL,status:"done",hits:[{
        title:productTitle,url:originalURL,version:"R1",snippet:"本地构造原件",stage:"page-excerpt",readBy:"platform",pageExcerpt:originalQuote,
        ...(unversioned?{sourceDocumentTitle:originalTitle}:{sourceRevision:{title:originalTitle,version:originalRevision,resolvedUrl:actualURL,basis:"original-html-metadata"}}),
       }],
      }]}:{mode:"read",complete:true,searches:[{engine:"本地原件夹具",query:productURL,status:"done",hits:[{
       title:productTitle,url:productURL,version:"R1",snippet:"原件夹具",stage:"pdf-excerpt",readBy:"platform",pageExcerpt:productQuote,
      }]}]};
      await tasks.operations.transaction(async tx=>{
       await tasks.operations.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",
        requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{webResearch}},{requireLease:true});
       await tasks.operations.finishInTransaction(tx,op.operationId,"complete",{webResearch});
      });
      return;
     }
    }
    if(task.id!==active.id){
     await tasks.park!(task.id,task.checkpoint??{},Date.now()+60000);
     return;
    }
    const payload=await modelExecutionContext.run({role:"background",taskId:active.id,tasks},
     ()=>(documentTest||legacyDocument?v24:runtime).run(active.id,task.body,Number(task.checkpoint?.phase),new AbortController().signal));
    if(payload.constructor.name==="TaskParked")return;
    assert.equal(await tasks.finish(active.id,"complete",payload as import("./task-store").Payload),true);
   });
  }
  const terminal=await tasks.terminal(active.id);
  assert.ok(terminal?.result);assert.equal(terminal.error,undefined);
  const message=(terminal.result as {message:string}).message;
  const {rows}=await db.query("SELECT phase,decision,error,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[active.id]);
  const invalid=query.includes("mismatch")||factorDocument&&expectedRevision===recoveredEvidenceRevision;
  if(documentTest){
   assert.deepEqual(rows.map(row=>row.decision?.kind??null),factorDocument?
    ["check_factor_transform","operations","record_research_audit",...(invalid?[null]:[]),"answer"]:
    invalid?["operations","record_research_audit",null,"answer"]:
    ["operations","record_research_audit","answer"]);
   if(invalid)assert.equal(rows[factorDocument?3:2].error?.code,"EXECUTOR_DECISION_INVALID");
   if(unsignedDocument){
    assert.match(message,/本轮无可验证的实测[^]*取件线索/u);
    assert.doesNotMatch(message,/原件摘引|可以整理下文实际列出的已核记录/u);
    assert.ok(!message.includes(originalQuote));
   }else{
    assert.ok(message.includes(`[${originalTitle}](${actualURL})`));
    assert.ok(message.includes(originalQuote));
    assert.ok(message.includes(unversioned?"未保存原件声明的文档修订":"原件声明的文档修订 D7"));
    if(factorDocument){
     assert.match(message,/单因素对照[^]*本轮无可验证的实测/u);
     assert.equal(rows.at(-1).metadata?.factorResultPhase,undefined);
    }else assert.match(message,/待核机制假设[^]*本轮无可验证的实测/u);
   }
   assert.doesNotMatch(message,/版本 R1|文档修订 D6|都能恢复耗电量|Unsupported compound conclusion/u);
  }else if(legacyDocument){
   assert.deepEqual(rows.map(row=>row.decision?.kind),["operations","record_research_audit","answer"]);
   assert.match(message,/已读依据[^]*同名仪器原件说明[^]*版本 R1/u);
   assert.ok(message.includes(originalQuote));
   assert.doesNotMatch(message,/原件摘引|文档修订 D7/u);
  }else if(query==="bound-factor"){
   assert.deepEqual(rows.map(row=>row.decision?.kind),["check_factor_transform","record_research_audit","answer"]);
   assert.match(message,/交叉表[^]*ARI[^]*相对主导/u);
   assert.match(message,/signal phase 和 receiver capabilities/u);
   assert.doesNotMatch(message,/phase 2 输入|receiptSummaries|researchEvidence|materialContexts|plan_only|status=/u);
  }else if(query==="bound-unwitnessed"){
   assert.deepEqual(rows.map(row=>row.decision?.kind),["record_research_audit","answer"]);
   assert.match(message,/待核机制假设[^]*本轮无可验证的实测/u);
   assert.doesNotMatch(message,/已读依据/u);
  }else{
   assert.deepEqual(rows.map(row=>row.decision?.kind??null),invalid?["operations","record_research_audit",null,"answer"]:
    ["operations","record_research_audit","answer"]);
   if(invalid)assert.equal(rows[2].error?.code,"EXECUTOR_DECISION_INVALID");
   assert.match(message,/待核机制假设[^]*同名仪器原件说明[^]*版本 R1/u);
   assert.ok(message.includes(productQuote),"exact quoted field is not scrubbed");
   assert.doesNotMatch(message,/版本 R2|公共算法可复原总耗电/u);
  }
 }
 for(const {query,runtime,revision} of [
  ...v18Queries.map(query=>({query,runtime:v18,revision:evidenceBoundsRevision})),
  ...documentQueries.map(query=>({query,runtime:v20,revision:documentEvidenceRevision})),
  ...v22DocumentQueries.map(query=>({query,runtime:v22,revision:integratedEvidenceRevision})),
  {query:factorDocumentQuestion,runtime:v22,revision:integratedEvidenceRevision},
  {query:factorDocumentQuestion,runtime:v24,revision:recoveredEvidenceRevision},
  {query:"document-version-mismatch "+originalURL,runtime:v24,revision:recoveredEvidenceRevision},
  {query:legacyDocumentQuery,runtime:v21,revision:factorResultRevision},
 ])await driveDocumentCase(query,runtime,revision);

 process.env.ONEEARTH_R2_FACTOR_ROUTE_ENABLED="true";
 const v19Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_FACTOR_ROUTE_ENABLED;
 const v19=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v19Registry);
 async function driveRouted(id:string,runtime=v19,replay=false){
  for(let attempt=0;attempt<24&&!await tasks.terminal(id);attempt++){
   const task=await tasks.claim();
   if(!task){await new Promise(resolve=>setTimeout(resolve,50));continue;}
   assert.ok(task.lease);
   await runtimeTaskLease.run(task.lease,async()=>{
    if(task.body.type==="workspace-operation"){
     const op=await tasks.operations.read(task.id);
     if(op?.activeRunId===id){
      assert.equal(op.kind,"discover-materials");assert.ok(op.currentStepId);
      const dispatch=await tasks.operations.prepareDispatch(op.operationId,op.currentStepId);
      assert.ok(dispatch);
      const items=op.input.query===candidateFreshQuery?[
       {kind:"dataset",id:"haina:1003",title:"现场检验留出资料索引",source:"固定出版方",
        url:"https://cn.zero2x.org/data-hub/portal/dataset?id=1003&lang=zh",
        catalogue:{level:"catalogue-metadata",version:"F1",reportedYears:[2022,2024]}},
      ]:[candidateCatalogueQuery,independentLookup].includes(String(op.input.query))?[
       {kind:"dataset",id:"haina:1001",title:"现场计量点原始记录索引",source:"固定出版方",
        url:"https://cn.zero2x.org/data-hub/portal/dataset?id=1001&lang=zh",
        catalogue:{level:"catalogue-metadata",version:"D3",reportedYears:[2020,2022]}},
       {kind:"dataset",id:"haina:1002",title:"服务网格插值估计",source:"固定出版方",
        url:"https://cn.zero2x.org/data-hub/portal/dataset?id=1002&lang=zh",
        catalogue:{level:"catalogue-metadata",version:"E2",reportedYears:[2021,2023]}},
      ]:[{kind:"dataset",id:"fixture:31",title:"原计分表资料",source:"固定源",url:"https://example.org/catalogue/31"}];
      const result={batchId:op.operationId,query:op.input.query,complete:true,items};
      await tasks.operations.transaction(async tx=>{
       await tasks.operations.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",
        requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:op.operationId}},{requireLease:true});
       await tasks.operations.finishInTransaction(tx,op.operationId,"complete",{result});
      });
      return;
     }
    }
    if(task.id!==id){
     await tasks.park!(task.id,task.checkpoint??{},Date.now()+60000);
     return;
    }
    const payload=await modelExecutionContext.run({role:"background",taskId:id,tasks},
     ()=>runtime.run(id,task.body,Number(task.checkpoint?.phase),new AbortController().signal));
    if(payload.constructor.name==="TaskParked")return;
    const outcome=payload as import("./task-store").Payload;
    if(replay){
     const resumed=await modelExecutionContext.run({role:"background",taskId:id,tasks},
      ()=>runtime.run(id,task.body,Number(task.checkpoint?.phase),new AbortController().signal));
     assert.deepEqual(resumed,payload);
    }
    assert.equal(await tasks.finish(id,outcome.error?"failed":"complete",outcome),true);
   });
  }
  const terminal=await tasks.terminal(id);
  assert.ok(terminal?.result);
  assert.equal(terminal.error,undefined);
  return terminal;
 }
 for(const query of [routedQuestion,routedRetrieval,routedMetadata,routedQuota]){
  const pending=await start(query,undefined,undefined,v19);
  const binding=pending.body.serverRuntimeAction?.binding;
  assert.equal(binding?.adapter.revision,researchWorkflowRevision);
  assert.equal(binding.researchWorkflow,query===routedMetadata?undefined:"factor-transform-required");
  const terminal=await driveRouted(pending.id);
  const message=(terminal.result as {message:string}).message;
  const {rows}=await db.query("SELECT decision,error,input->'binding' AS binding FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[pending.id]);
  const expected=query===routedMetadata?["record_research_audit","answer"]:query===routedRetrieval?
   [null,"operations","check_factor_transform","record_research_audit","answer"]:query===routedQuota?
    ["calculate_example",null,"check_factor_transform","record_research_audit","answer"]:[null,"check_factor_transform","record_research_audit","answer"];
  assert.deepEqual(rows.map(row=>row.decision?.kind??null),expected);
  assert.ok(rows.every(row=>row.binding.researchWorkflow===binding.researchWorkflow));
  if(query===routedMetadata)assert.doesNotMatch(message,/单因素对照/u);
  else{
   assert.match(message,/单因素对照[^]*(?:cycle_time|packing_time|uptime)[^]*名次/u);
   assert.equal(rows[query===routedQuota?1:0].error?.code,"EXECUTOR_DECISION_INVALID");
   assert.equal((await tasks.operations.listForRun(pending.id)).length,query===routedRetrieval?1:0);
  }
 }
 const unresolved=await start(routedUnclear,undefined,undefined,v19);
 const unresolvedTerminal=await tasks.terminal(unresolved.id);
 assert.match((unresolvedTerminal?.result as {message:string}).message,/Which specific factor should be changed on its own/u);
 assert.equal((await tasks.chat.agUiInterrupt(unresolved.id))?.runtimeAction,true);
 const factorResume:import("./ag-ui-interrupt").AgUiResume={interruptId:unresolved.id,status:"resolved",payload:{text:"Use burn_rate to compare supplier ranking."}};
 const factorChild={...unresolved.body,previousTaskId:unresolved.id,turnId:randomUUID(),query:"Use burn_rate to compare supplier ranking."};
 delete factorChild.serverRuntimeAction;
 const factorChildBound=await(await import("./ag-ui-interrupt")).bindAgUiResume(tasks,factorChild,factorResume);
 const claimedFactor=await tasks.operations.transaction(tx=>(import("./runtime-action-session")).then(module=>
  module.bindRuntimeActionResume(tx,factorChildBound,factorResume,unresolved.key)));
 assert.ok(claimedFactor?.serverRuntimeAction);
 assert.equal(claimedFactor.serverRuntimeAction.binding.researchWorkflow,"factor-transform-required");
 const childRun=randomUUID(),childAccess=randomBytes(32).toString("hex");
 const preparedChild=await v19.prepare(childRun,claimedFactor,childAccess,research);
 assert.ok("kind" in preparedChild&&preparedChild.kind==="foreground");
 await tasks.chat.admit(childRun,claimedFactor,20,{threadId:claimedFactor.conversationId,turnId:claimedFactor.turnId,fingerprint:childRun,resume:factorResume},undefined,undefined,preparedChild.executorAuthority);
 await preparedChild.run(childRun,new AbortController().signal,()=>{});
 const resumedOutcome=await driveRouted(childRun);
 assert.match((resumedOutcome.result as {message:string}).message,/单因素对照[^]*burn_rate/u);
 const {rows:afterClarification}=await db.query("SELECT decision,input->'binding' AS binding FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[unresolved.id]);
 assert.deepEqual(afterClarification.map(row=>row.decision?.kind),["clarify","check_factor_transform","record_research_audit","answer"]);
 assert.ok(afterClarification.every(row=>row.binding.researchWorkflow==="factor-transform-required"));

 for(const {query,runtime,revision:expectedRevision} of [
  ...[routedQuestion,partitionQuestion,routedRetrieval,compoundQuestion].map(query=>({query,runtime:v21,revision:factorResultRevision})),
  {query:routedQuestion,runtime:v22,revision:integratedEvidenceRevision},
 ]){
  const previousCalls:number=calls;
  const active=await start(query,undefined,undefined,runtime);
  const binding=active.body.serverRuntimeAction?.binding;
  assert.equal(binding?.adapter.revision,expectedRevision);
  assert.equal(binding.researchWorkflow,"factor-transform-required");
  const terminal=await driveRouted(active.id,v24);
  const message=(terminal.result as {message:string}).message;
  assert.match(message,/单因素对照[^]*相对主导/u);
  const {rows}=await db.query("SELECT phase,decision,error,ready,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[active.id]);
  if(query===routedRetrieval){
   assert.deepEqual(rows.map(row=>row.decision?.kind??null),[null,"operations","check_factor_transform","record_research_audit","answer"]);
   assert.equal(rows.at(-1).metadata?.factorResultPhase,undefined);
   continue;
  }
  if(query===compoundQuestion){
   assert.deepEqual(rows.map(row=>row.decision.kind),["check_factor_transform","operations","record_research_audit","answer"]);
   assert.equal(rows[0].decision.delivery.kind,"method-only");
   assert.equal(rows.at(-1).metadata?.factorResultPhase,undefined);
   assert.equal((await tasks.operations.listForRun(active.id)).filter(operation=>operation.kind==="discover-materials"&&operation.status==="complete").length,1);
   assert.equal(calls-previousCalls,4);
   continue;
  }
  const execution=rows.filter(row=>row.decision);
  assert.deepEqual(execution.map(row=>row.decision.kind),["check_factor_transform","answer"]);
  assert.equal(execution[1].metadata.factorResultPhase,execution[0].phase);
  assert.equal(execution[1].ready,true);
  assert.equal(calls-previousCalls,query===routedQuestion?2:1);
  assert.match(message,query===partitionQuestion?/z 分数[^]*交叉表[^]*ARI/u:/名次、换位对/u);
  const stored=await db.query("SELECT work_plan FROM runtime_research_deliveries WHERE run_id=$1",[active.id]);
  assert.equal(stored.rows[0]?.work_plan?.work,execution[1].decision.researchWorkPlan.work);
  if(query===partitionQuestion){
   const continuation=await start(continuationQuestion,undefined,undefined,v21,
    {conversationId:active.body.conversationId,runId:active.id,key:active.key});
   assert.ok(await driveRouted(continuation.id,v21));
  }
 }
 process.env.ONEEARTH_R2_GROUNDED_FACTOR_ENABLED="true";
 const v23Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_GROUNDED_FACTOR_ENABLED;
 const v23=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v23Registry);
 const recoveryStart:number=calls;
 const interrupted=await start(needsNoClarification,-1,undefined,v23);
 const beforeRecovery=(await db.query("SELECT ready,decision,metadata FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[interrupted.id])).rows[0];
 assert.equal(beforeRecovery.ready,false);
 assert.equal(beforeRecovery.metadata.factorResolution.origin,"requested");
 tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>v24.recoverPlanning(id,body));
 assert.equal((await db.query("SELECT ready FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[interrupted.id])).rows[0].ready,true);
 assert.ok(await driveRouted(interrupted.id,v24,true));
 assert.equal(calls-recoveryStart,1);
 const replayed=await db.query("SELECT input->'binding'->'adapter'->>'revision' AS revision FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[interrupted.id]);
 assert.deepEqual(replayed.rows.map(row=>row.revision),[groundedFactorRevision,groundedFactorRevision]);
 let recoveredParent:{conversationId:string;runId:string;key:string}|undefined;
 for(const {query,runtime,revision} of clarificationCases.flatMap(query=>[
  {query,runtime:v23,revision:groundedFactorRevision},
  {query,runtime:v24,revision:recoveredEvidenceRevision},
 ])){
  const before:number=calls;
  const active=await start(query,undefined,undefined,runtime);
  assert.equal(active.body.serverRuntimeAction?.binding.adapter.revision,revision);
  const hasStandalone=query===needsNoClarification||query===unboundModelSelection;
  const terminal=hasStandalone?await driveRouted(active.id,v24,true):await tasks.terminal(active.id);
  assert.ok(terminal?.result);
  assert.equal(calls-before,1);
  const {rows}=await db.query("SELECT decision,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[active.id]);
  if(hasStandalone){
   assert.deepEqual(rows.map(row=>row.decision.kind),["check_factor_transform","answer"]);
   assert.deepEqual(rows[0].metadata.factorResolution,{schema:"standalone-factor.v1",origin:query===needsNoClarification?"requested":"unbound-factor"});
   assert.equal(rows[0].decision.factor,query===needsNoClarification?"AirTemp_C":"dwell_time");
   assert.equal(rows[1].metadata.factorResultPhase,0);
   assert.match((terminal.result as {message:string}).message,/单因素对照[^]*相对主导/u);
   if(revision===recoveredEvidenceRevision&&query===needsNoClarification)
    recoveredParent={conversationId:active.body.conversationId,runId:active.id,key:active.key};
  }else{
   assert.deepEqual(rows.map(row=>row.decision.kind),["clarify"]);
   assert.equal(rows[0].metadata?.factorResolution,undefined);
   assert.ok((await tasks.chat.agUiInterrupt(active.id))?.runtimeAction);
  }
 }
 assert.ok(recoveredParent);
 await driveDocumentCase(documentFollowupQuery,v24,recoveredEvidenceRevision,recoveredParent);

 const routedV20=await start(routedQuestion,undefined,undefined,v20);
 assert.equal(routedV20.body.serverRuntimeAction?.binding.researchWorkflow,"factor-transform-required");
 const deliveredV20=await driveRouted(routedV20.id,v24);
 assert.match((deliveredV20.result as {message:string}).message,/单因素对照[^]*cycle_time[^]*名次/u);
 const {rows:v20RoutedCalls}=await db.query("SELECT decision,error FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[routedV20.id]);
 assert.deepEqual(v20RoutedCalls.map(row=>row.decision?.kind??null),[null,"check_factor_transform","record_research_audit","answer"]);
 assert.equal(v20RoutedCalls[0].error?.code,"EXECUTOR_DECISION_INVALID");

 process.env.ONEEARTH_R2_CANDIDATE_MATERIAL_ENABLED="true";
 const v25Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_CANDIDATE_MATERIAL_ENABLED;
 const v25=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v25Registry);
 const beforePlan:number=calls;
 const planTurn=await start(materialRequest,undefined,undefined,v25);
 assert.equal(planTurn.body.serverRuntimeAction?.binding.researchWorkflow,"candidate-material-plan");
 const planned=await driveRouted(planTurn.id,v25,true);
 const message=(planned.result as {message:string}).message;
 assert.match(message,/现场计量点原始记录索引[^]*D3/u);
 assert.match(message,/服务网格插值估计[^]*E2/u);
 assert.match(message,/样本 × 变量矩阵[^]*预处理/u);
 assert.doesNotMatch(message,/\bC\d+\b|原分类已可复跑/u);
 const candidateLedger=await db.query("SELECT decision,error,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[planTurn.id]);
 assert.deepEqual(candidateLedger.rows.map(row=>row.decision?.kind??null),["operations",null,"answer"]);
 assert.equal(candidateLedger.rows[1].error.code,"EXECUTOR_DECISION_INVALID");
 assert.equal(candidateLedger.rows[2].metadata.candidateMaterialPlan.kind,"candidate_material_plan");
 assert.equal(calls-beforePlan,3);
 const nextPlan=await start(materialHandoff,undefined,undefined,v25,
  {conversationId:planTurn.body.conversationId,runId:planTurn.id,key:planTurn.key});
 const nextPlanDone=await tasks.terminal(nextPlan.id);
 assert.match((nextPlanDone?.result as {message:string})?.message??"",/现场计量点原始记录索引[^]*服务网格插值估计/u);
 assert.equal(calls-beforePlan,4);
 assert.equal((await tasks.operations.listForRun(nextPlan.id)).length,0);
 const alternativeTurn=await start(materialAlternative,undefined,undefined,v25,
  {conversationId:planTurn.body.conversationId,runId:planTurn.id,key:planTurn.key});
 const alternativePlan=await driveRouted(alternativeTurn.id,v25,true);
 assert.match((alternativePlan.result as {message:string}).message,/留出检验计划[^]*空间块[^]*现场检验留出资料索引/u);
 const alternativeLedger=await db.query("SELECT decision,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[alternativeTurn.id]);
 assert.deepEqual(alternativeLedger.rows.map(row=>row.decision.kind),["operations","answer"]);
 assert.equal(alternativeLedger.rows[1].metadata.candidateMaterialPlan.holdout.ref,undefined);
 assert.equal((await tasks.operations.listForRun(alternativeTurn.id)).length,1);
 assert.equal(calls-beforePlan,6);

 process.env.ONEEARTH_R2_SCIENTIFIC_METHOD_ENABLED="true";
 const v27Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_SCIENTIFIC_METHOD_ENABLED;
 const v27=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v27Registry);
 const beforeMethod:number=calls;
 const readyTurn=await start(readinessQuestion,undefined,undefined,v27);
 assert.equal(readyTurn.body.serverRuntimeAction?.binding.researchWorkflow,"readiness-preparation");
 const readyDone=await driveRouted(readyTurn.id,v27,true);
 assert.match((readyDone.result as {message:string}).message,/实证开工条件仍待逐项核实[^]*实际开始比较或配对/u);
 const storedReadiness=await db.query("SELECT decision,metadata FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[readyTurn.id]);
 assert.deepEqual(storedReadiness.rows.map(row=>row.decision.kind),["answer"]);
 assert.equal(storedReadiness.rows[0].metadata.candidateMaterialPlan.kind,"candidate_material_plan");
 assert.equal((await tasks.operations.listForRun(readyTurn.id)).length,0);

 const absentPlan=await start(readinessQuestion,-2,undefined,v27);
 const alteredAnswer=await start(readinessQuestion,-2,undefined,v27);
 await db.query("UPDATE runtime_action_calls SET metadata=metadata - 'candidateMaterialPlan' WHERE session_id=$1",[absentPlan.id]);
 await db.query("UPDATE runtime_action_calls SET decision=jsonb_set(decision,'{message}',to_jsonb($2::text)) WHERE session_id=$1",
  [alteredAnswer.id,"原材料足够，立即开始实际配对。"]);
 tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>v27.recoverPlanning(id,body));
 for(const interrupted of [absentPlan,alteredAnswer]){
  const blocked=await tasks.terminal(interrupted.id);
  assert.equal((await tasks.chat.get(interrupted.id))?.status,"failed");
  assert.equal(blocked?.code,"EXECUTOR_RESUME_BINDING_INVALID");
 }


 const observableTurn=await start(observableQuestion,undefined,undefined,v27);
 const observable=await driveRouted(observableTurn.id,v27,true);
 const observText=(observable.result as {message:string}).message;
 assert.match(observText,/独立混合采样[^]*未观测部件细分/u);
 assert.doesNotMatch(observText,/无纯样不适用/u);
 const storedMethod=await db.query("SELECT input,decision FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[observableTurn.id]);
 assert.deepEqual(storedMethod.rows.map(row=>row.decision.kind),["check_linear_target","record_research_audit","answer"]);
 assert.deepEqual(storedMethod.rows[1].input.researchCheck.result,{status:"identified",rank:2,value:"1",oneSolution:["1","2"]});
 assert.equal(calls-beforeMethod,6);

 process.env.ONEEARTH_R2_INDEPENDENT_MECHANISM_ENABLED="true";
 const v28Registry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport));
 delete process.env.ONEEARTH_R2_INDEPENDENT_MECHANISM_ENABLED;
 const v28=await runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,v28Registry);
 const independentStart:number=calls;
 const mechanismTurn=await start(observableQuestion,undefined,undefined,v28);
 const independentlyReviewed=await driveRouted(mechanismTurn.id,v28,true);
 const checkedMechanism=(independentlyReviewed.result as {message:string}).message;
 assert.match(checkedMechanism,/两条都是混合观测[^]*必要性的反例[^]*索取两次混合的比例原表/u);
 assert.doesNotMatch(checkedMechanism,/无纯样不适用/u);
 const independentLedger=await db.query("SELECT decision,error FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[mechanismTurn.id]);
 assert.deepEqual(independentLedger.rows.map(row=>row.decision?.kind??null),["operations","record_research_audit",null,"answer"]);
 assert.equal(independentLedger.rows[2].error.code,"EXECUTOR_DECISION_INVALID");
 assert.equal(calls-independentStart,4);




});
