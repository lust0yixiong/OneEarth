import {RuntimeActionDecisionInvalid,type RuntimeActionDecision,type ResearchContinuityAnswer} from "./runtime-action-executor";
import {decisionRepairHint,type DecisionRepair} from "./runtime-action-adapter-contract";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import type {V12Turn} from "./runtime-action-research-turn";
import {projectHandoffReferences} from "./research-handoff-reference";
import {publicPage} from "./fetch-pages";
import {answerBlocks} from "../src/domain/answer-blocks";
import {localMaterialsOnly,catalogueAssessment} from "./runtime-action-materials";

function refuse(reason:DecisionRepair):never{
 throw new RuntimeActionDecisionInvalid(decisionRepairHint(reason),"invalid-shape",
  reason==="repeat-catalogue"?"operation-entry":"answer-fields",reason);
}
const normalize=(value:string)=>value.normalize("NFC").trim().replace(/\s+/gu," ");
const uncertain=/(?:不能|不可|不应|不等于|不意味着|不代表|不足|缺乏|缺少|并非|不是|并不|未必|未能|无法|尚未|未经|不确定|待核|没有证据|还需|需核|是否|有待|假设|推测|可能|暂不|未核实|未验证|未确认|不保证|不一定|not |cannot |unknown|unverified)/iu;
const absolute=/(?:唯一(?:的)?(?:方法|办法|途径|手段|方式|方案|技术|依据|解释|机制|选择)|只有一种(?:方法|办法)|只能(?:通过|利用|用|靠|由)|only (?:way|method|explanation)|(?:由|从|基于).{1,90}(?:派生|衍生|推导而来|生成而来)|(?:派生|衍生|源)自|是.{1,90}的(?:派生|衍生)(?:物|产品|数据|版本)|derived from)/iu;
const publication=/(?:该文|这篇论文|原文|作者|文献|论文|研究报告).{0,16}(?:明确|证实|证明|表明|指出|写道|称为|认为|发现|定义为|采用了|使用了)/u;
const access=/(?:已(?:经)?(?:成功)?(?:完成)?(?:下载|获取文件|取回样本)|(?:可|能够)(?:以)?(?:直接|免费|公开|立即|自由|无需登录){0,3}下载|无需(?:注册|登录|申请|授权)|(?:样本|样例|文件).{0,12}(?:已通过|已验证|已核实|验证通过|读取成功|已读通)|(?:已验证|已成功|成功)(?:读取|获取)(?:样本|样例|文件)|可直接获取原始|freely downloadable|download verified|sample (?:passed|verified))/iu;
const saysRead=/(?:已(?:经)?(?:成功)?(?:读到|读过|读取|阅读|查阅|核读|看过|打开|通读|读完|读)|实读了|(?:原文|全文|文件|网页|PDF).{0,6}(?:已读|读取成功|阅读完毕)|read successfully)/iu;
const saysNone=/(?:不存在.{0,15}(?:数据|产品|资料)|没有(?:任何|相关|可用|符合.{0,8})?(?:数据集|产品|资料|数据)|(?:数据集|产品|数据|资料)(?:均)?不存在|no (?:datasets?|products?) (?:exist|available))/iu;

function checkTable(text:string,turn:V12Turn,input:RuntimeActionPublicInput,answer:ResearchContinuityAnswer){
 if(turn.mode==="open"&&!turn.explicitBatch&&!turn.focus.newTopic)return;
 const invalid=()=>refuse("table-boundary");
 const allowed=new Set(turn.candidates.map(c=>c.ref));
 const entries=input.catalogueFacts?.entries??[];
 const rows=turn.table?.slice(1)??[];
 const tableText=rows.flat().join("\n");
 const known=entries.filter(e=>allowed.has(e.ref));
 const names=[...known.flatMap(e=>[e.entryId,e.title,e.sourceUrl]),...turn.literature.flatMap(e=>[e.reportedProduct,e.reportedDoi]),...rows.flat()]
  .filter((s):s is string=>!!s).map(normalize);
 // Use the same grammar as the renderer, including alternate bracket forms.
 projectHandoffReferences(text,r=>{
  if(r.kind==="source"&&!allowed.has(r.ref))invalid();
  if(r.kind==="count"&&(turn.mode==="table-only"||allowed.size!==input.catalogueFacts?.counts.distinctEntries))invalid();
  return "";
 },invalid);
 for(const use of answer.researchEvidence??[]){
  if(use.origin.kind==="catalogue"&&!turn.candidates.some(row=>row.entryId===use.origin.materialId&&
    row.operationId===use.origin.operationId&&row.batchId===use.origin.batchId))invalid();
  if(turn.mode==="table-only"&&use.origin.kind==="web"&&!tableText.includes(use.origin.materialId))invalid();
 }
 // Check whole identities, not prefixes (e.g. a shorter catalogue ID or
 // a title embedded in another authorized version of the same series).
 const titles=names.filter(n=>n.length>=4&&text.includes(n)).sort((a,b)=>b.length-a.length);
 const unmatched=titles.reduce((s,title)=>s.replaceAll(title,"\n"),text);
 for(const e of entries){
  if(!allowed.has(e.ref)&&e.title&&e.title.length>=4&&unmatched.includes(e.title))invalid();
 }
 for(const [id] of text.matchAll(/(?:https?:\/\/[^\s）)\]，。]+|(?:earthnano|haina):[\da-f]+|10\.\d{4,9}\/[A-Za-z0-9._/-]+)/giu))
  if(!names.some(name=>name===id||name.includes("("+id+")")||name.includes("（"+id+"，")))invalid();
 if(turn.mode!=="table-only"&&turn.mode!=="existing")return;
 if(!rows.length&&!known.length&&/(?:第.{1,4}行|(?:原表|表中|表内).{0,10}(?:列出|包括|包含|显示|表明|有)|肯定推荐|优先使用)/u.test(text))invalid();
 // A comparison table's first column must resolve to the original row, not a
 // look-alike product. Columns that are comparison criteria aren't identities.
 for(const block of answerBlocks(text)){
  if(block.kind!=="table"||!/^(?:原表)?(?:名称|产品|数据集|资料|候选|条目|dataset|product|name)(?:名称|名|编号| ID| name)?$/iu.test(block.rows[0]?.[0]?.trim()??""))continue;
  for(const [cell] of block.rows.slice(1)){
   if(!cell||!names.includes(normalize(cell))&&!/^\[\[来源:[1-9]\d*\]\]$/u.test(cell))invalid();
  }
 }
 // Also reject newly named product codes in prose; ordinary method and unit
 // names do not by themselves identify a catalogue product.
 for(const match of text.matchAll(/(推荐|新增|首选|选用|采用|使用|对比|比较|下载|换成|加入|产品|数据集)\s*[：:「“*]*\s*([A-Za-z][A-Za-z0-9_.-]{2,})/gu)){
  const token=match[2].replace(/\.+$/u,"");
  const rest=text.slice(match.index!+match[0].length);
  if(!/\d/u.test(token)&&!/^(?:产品|数据集|新增|下载|换成|加入)$/u.test(match[1])&&
    !/^\s*(?:产品|数据集|资料|版本)/u.test(rest))continue;
  if(!names.some(s=>s.toLowerCase().split(/[^a-z0-9_.-]+/u).includes(token.toLowerCase())))invalid();
 }
}

function checkStatements(text:string,turn:V12Turn,answer:ResearchContinuityAnswer){
 const reads=turn.web.filter(r=>r.kind!=="search");
 const verified=reads.filter(r=>r.state==="read"||r.state==="partial");
 for(const use of answer.researchEvidence??[]){
  if(use.level!=="observed"||use.origin.kind!=="web")continue;
  const {operationId,stepId,materialId}=use.origin;
  if(reads.some(r=>r.operationId===operationId&&r.stepId===stepId)&&
   !verified.some(r=>r.operationId===operationId&&r.stepId===stepId&&r.url===publicPage(materialId)))refuse("reading-state");
 }
 for(const line of text.split(/[。！？!?\n；;，,]+/u)){
  if(!line.trim()||uncertain.test(line))continue;
  if(access.test(line)&&!/(?:如何|尝试|若|如果|能否|请先|检查|核实是否|要确认)/u.test(line))refuse("access-proof");
  if(turn.uncertain&&saysNone.test(line)&&!/(?:未查到|未返回|尚未发现)/u.test(line))refuse("reading-state");
  if(/(?:全部|所有|均已|都已|都读|均读)/u.test(line)&&saysRead.test(line)&&reads.some(r=>r.state!=="read"))
   refuse("reading-state");
  if(saysRead.test(line)&&/(?:网页|页面|正文|原文|原件|全文|PDF|文档|说明页|链接|来源|论文)/iu.test(line)){
   const relevant=/pdf/iu.test(line)?reads.filter(r=>r.kind==="pdf"):
    /网页|页面|说明页/u.test(line)?reads.filter(r=>r.kind==="page"):reads;
   const named=relevant.filter(r=>r.url&&line.includes(r.url));
   const matches=named.length?named:relevant;
   const success=matches.filter(r=>verified.includes(r));
   const bound=success.some(r=>answer.researchEvidence?.some(e=>e.level==="observed"&&e.origin.kind==="web"&&
    e.origin.operationId===r.operationId&&e.origin.stepId===r.stepId&&e.origin.materialId===r.url));
   if(!success.length||/全文|通读|读完|完整阅读/u.test(line)||
     success.length!==matches.length&&(named.length||!bound||!/(?:一篇|一份|其中|部分|已读的|已读取的|节选)/u.test(line)))
    refuse("reading-state");
  }
  if(absolute.test(line)||publication.test(line)){
   // A locator or a quote attached to a different claim cannot support this
   // statement. The evidence parser already checked both spans literally.
   const backed=answer.researchEvidence?.some(e=>{
    if(e.level!=="observed"||!e.claim?.includes(line.trim())||!e.witness||!("quote" in e.witness))return false;
    if(e.witness.quote.includes(line.trim()))return true;
    // Reporting words aren't part of the original. Only an exact quotation
    // in the already bound claim can stand behind this narrow attribution.
    if(absolute.test(line)||e.origin.kind!=="web")return false;
    const cited=/^(?:该文|这篇论文|原文|作者|文献|论文|研究报告)(?:指出|写道|表明|称为|采用了|使用了)[：:\s]*[“「"](.+)[”」"]$/u.exec(line.trim());
    return !!cited&&e.witness.quote===cited[1];
   });
   if(!backed)refuse("research-claim");
  }
  if(turn.focus.corrections.length&&!/(?:不宜|不同|有别|不等同|不等价|不混用|不可以|不相同|不一致)/u.test(line)){
   const named=turn.focus.distinctions.some(([a,b])=>line.includes(a)&&line.includes(b));
   if((named||turn.focus.distinctions.length&&/(?:两者|二者|这两个概念|两个术语)/u.test(line))&&
     /(?:等同|同义|是同一个|同一概念|可以混用|可互换|就是|完全相同|等价|[=＝])/u.test(line))refuse("research-correction");
  }
 }
}

// Notes are produced from receipts only and added before the existing
// reference renderer and delivery seal. Never trust a provider error string.
function appendSourceNotes(answer:ResearchContinuityAnswer,turn:V12Turn){
 const reads=turn.web.filter(r=>r.kind!=="search");
 const notes:string[]=[];
 if(reads.some(r=>r.state==="read"||r.state==="partial")&&reads.some(r=>r.state!=="read")){
  const states=reads.slice(0,8).map(r=>{
   const state=r.state==="read"?"已读节选":r.state==="partial"?"仅取得部分内容":
    r.reason==="timeout"?"读取超时":r.state==="failed"?"读取失败":"未核实正文";
   return (r.kind==="pdf"?"PDF":"网页")+" · "+state;
  });
  notes.push((reads.length>8?"本轮前 8 条读取记录，":"本轮按来源读取顺序，")+states.join("，")+"。");
 }
 const added=new Set(turn.candidates.filter(c=>c.added).map(c=>c.ref));
 if(added.size){
  const cited=new Set<number>();
  projectHandoffReferences(answer.message,r=>{
   if(r.kind==="source"&&added.has(r.ref))cited.add(r.ref);
   return "";
  },()=>refuse("table-boundary"));
  if(cited.size)notes.push("本轮检索新增的目录来源为 "+[...cited].map(n=>"[[来源:"+n+"]]").join("、")+"。");
 }
 if(notes.length)answer.message+="\n\n"+notes.join("\n\n");
}

export function checkResearchDecision(decision:RuntimeActionDecision,turn:V12Turn,input:RuntimeActionPublicInput,raw:string){
 if(decision.kind==="operations"){
  const sent=new Set<string>();
  for(const {action} of decision.operations){
   if((turn.mode==="table-only"||localMaterialsOnly(input.query??""))&&(action.capability==="find_materials"||action.capability==="query_catalogue"||
     action.capability==="research_web"))refuse("table-boundary");
   if(action.capability!=="find_materials")continue;
   const key=normalize(action.query);
   if(sent.has(key)||turn.activeBatches.some(b=>b.complete&&
     (normalize(b.query)===key||input.phase>0&&key===normalize(input.query??"")&&normalize(b.query).startsWith(key+"；"))&&
     (turn.mode==="existing"||turn.candidates.some(c=>c.operationId===b.operationId&&c.from==="current"))))
    refuse("repeat-catalogue");
   sent.add(key);
  }
  return;
 }
 if(decision.kind!=="answer")return;
 // Validate authored prose before rendering labels or appending actual
 // quotations. The raw JSON has already passed the v12 decision parser.
 const original=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/giu,""));
 const plan=decision.researchWorkPlan;
 const text=[original.message,...(plan?[plan.purpose,plan.work,plan.deliverable,plan.readyWhen,...plan.gaps]:[]),
  ...(decision.researchEvidence??[]).map(r=>r.use)].join("\n");
 checkTable(text,turn,input,decision);
 // A verbatim quotation of the current question in a labelled preamble
 // isn't an assertion that a file is downloadable. Keep the reply checked.
 const preamble=input.query&&["关于","你问","您问"].map(label=>label+"“"+input.query+"”").find(s=>text.startsWith(s));
 checkStatements(preamble?text.slice(preamble.length):text,turn,decision);
 // Describe only the current, successful lookup rows. This note is
 // independent of the model's answer and cannot advance access rights.
 if(turn.mode==="open" && catalogueAssessment(input.query??"")){
  const current=input.receipts.flatMap(r=>r.capability==="find_materials"&&r.status==="complete"&&
    r.result?.receiptVersion===1&&r.result.batchId===r.operationId&&
    turn.activeBatches.some(b=>b.operationId===r.operationId&&b.batchId===r.result?.batchId)?r.result.items:[]);
  const records=new Map(current.map(item=>[item.kind+":"+item.id,item]));
  if(records.size){
   const products=new Set([...records.values()].flatMap(item=>item.catalogue?.datasetDoi?[item.catalogue.datasetDoi]:[]));
   const reported=[...records.values()].filter(item=>item.catalogue?.access==="public").length;
   const terms=[products.size&&products.size+" 个关联 DOI 入口",reported&&reported+" 条目录标称公开"].filter(Boolean);
   decision.message+="\n\n**本轮获取核对**　"+(terms.length?terms.join("，")+"。":"仅找到目录或文献线索。")+
    "本批目录未核实文件下载、账号权限或样本质量。"+(turn.uncertain?"部分来源未完成，清单可能不全。":"");
  }
 }
 appendSourceNotes(decision,turn);
}
