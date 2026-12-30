import type {RuntimeActionAdapterInput,DecisionRepair} from "./runtime-action-adapter-contract";
import {decisionRepairHint} from "./runtime-action-adapter-contract";
import {RuntimeActionDecisionInvalid,type RuntimeActionDecision} from "./runtime-action-executor";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import type {V12Turn} from "./runtime-action-research-turn";
import type {RuntimeActionProposal} from "../src/domain/runtime-action";
import {publicPage} from "./fetch-pages";
import {catalogueOnly,catalogueAssessment} from "./runtime-action-materials";

const abbreviation=/(?:缩写|简称|简写|首字母|abbreviat|acronym)/iu;
const explanation=/(?:是什么|什么是|什么叫|何谓|含义|术语|意思|定义|怎么理解|what (?:is|does)|meaning of)/iu;
const extensive=/(?:逐篇|逐项|分别检索|系统综述|全面调研|交接|研究方案|工作计划|调查报告|多篇|至少.{1,6}篇|逐一|复现|systematic review)/iu;
const plainQuestion=(q:string)=>q.length<=180&&!extensive.test(q)&&(abbreviation.test(q)||explanation.test(q));
type PriorDecision={kind:string;actions?:RuntimeActionProposal[]};
function pastActions(input:RuntimeActionPublicInput){
 // The projection includes only earlier calls matched by binding and phase.
 return input.prior.flatMap(p=>{
  const decision=p.decisionSummary as PriorDecision|undefined;
  return decision?.kind==="operations"&&Array.isArray(decision.actions)?decision.actions:[];
 });
}
const searchAction=(a:RuntimeActionProposal)=>a.capability==="find_materials"||
 a.capability==="research_web"&&a.proposal.mode==="search";
const reading=(a:RuntimeActionProposal)=>a.capability==="research_web"&&a.proposal.mode==="read";
export function v12FinalOnly(input:RuntimeActionAdapterInput,visible:RuntimeActionPublicInput,turn:V12Turn){
 // A correction is a repair of the submitted decision, never a new tool
 // budget. Even invalid JSON can enter this path without a repair label.
 if(input.decisionCorrection)return true;
 if(visible.phase>0 && catalogueAssessment(visible.query??"") && visible.receipts.some(r=>
   r.capability==="find_materials"&&r.status==="complete"&&r.result?.items.length))return true;
 // A feasibility question about already returned data is a request to
 // assess the evidence, not permission to broaden the set.
 if(turn.mode==="existing" && /能否|能不能|可以|可否|够不够|能解决|足以|适用|支持|可行|suffic|suitable|feasib/iu.test(visible.query??"") &&
    !/新增|补查|另找|下载|读取|打开|核对原文|检索|搜索|执行|计算|运行|处理|fetch|read|search|compute/iu.test(visible.query??""))return true;
 if(!plainQuestion(visible.query??""))return false;
 if(turn.web.some(r=>r.kind!=="search"&&(r.state==="read"||r.state==="partial")))return true;
 const actions=pastActions(visible);
 // One initial lookup, one refinement and a bounded reading round. An
 // unsuccessful provider inside a batch is not a separate model round.
 const read=actions.filter(reading).length;
 return read>=2||read>=1&&actions.filter(searchAction).length>=2&&turn.web.some(r=>r.kind!=="search");
}

export function v12CatalogueGuide(input:RuntimeActionPublicInput){
 const restricted=catalogueOnly(input.query??"");
 const hasTarget=input.capabilities.includes("query_catalogue")&&Object.keys(input.targets.catalogueQueries).length>0;
 return [
  "目录和网页是不同渠道。能力已授权时，find_materials 可查已授权的资料目录，无需 targetRef、附件、已选地图范围或网页权限。只填 capability 和 query，保留原渠道限制并等待实际回执。",
  "query_catalogue 仅用于已有的空间范围目标，必须从 targets.catalogueQueries 复制真实 targetRef。没有目标也能用已授权的 find_materials 查资料目录。",
  hasTarget?"空间范围目标只适用于对应范围。":"本次没有可使用的空间目录目标，勿提议 query_catalogue。",
  restricted?"本轮只查指定资料目录。禁止网页搜索或网页读取，不能要求用户放开网络。目录无匹配、部分返回和失败要分别说明。":"",
  "用户可见的正文、追问、选项及引用用途仅说业务结果，不显示任何内部协议名、动作名、字段名或授权句柄。不得声称需要开启网络才能查资料目录。"
 ].join("\n");
}

const protocol=/\b(?:targetRef|find_materials|query_catalogue|research_web|read_receipts|read_observation|adopt_research_range|clear_research_range|present_catalogue|workspace_collection|set_map_control|navigate_map|selectedScope|coverageRevision|sourcePolicy|sourceAuthority|searchScope|catalogueQueries|catalogueFacts|researchEvidence|researchTurn|decisionCorrection|researchUpdate|retainedFindings|firstAction|sentenceId|operationId|stepId|batchId|accessHash|accessKey|scopeId|sourceRunId|sourceTurnId|executorBinding|EXECUTOR_[A-Z_]+|flash-structured\.v\d+)\b/iu;
const requiresInternet=/(?:请|必须|需要|需先|建议|能否|只有|先).{0,16}(?:放开|启用|开放|开启|允许|打开|解除|取消).{0,10}(?:网络|联网|网页|外网|扩搜)|(?:网络|联网|网页|外网).{0,15}(?:才[能可]|因此无法|导致无法|所以无法).{0,16}(?:查|检索|搜|目录)|(?:没有|缺少|未提供).{0,10}(?:地图目标|范围目标|目标引用).{0,12}(?:无法|不能).{0,10}目录/u;
export function checkV12Wording(value:unknown,restricted:boolean){
 if(typeof value!=="string")return;
 if(protocol.test(value))reject("internal-wording");
 if((restricted||/目录/u.test(value))&&requiresInternet.test(value.replace(/(?:无需|不需要|不用|不必|不要求)(?:先)?(?:放开|开放|开启|允许|启用|打开)(?:网络|联网|网页|外网)/gu,"")))
  reject("catalogue-route");
}

export const v12FocusGuide="先回答当前这一问。简短释义、缩写、概念辨析直接用 answer，首句给所问内容或明确缺口，不重述研究计划或以数据清单代答。只在用户需要具体交接时组织长步骤。检索到题名不等于读到正文；部分成功时可以逐条引用成功的原句，失败的来源单列。不要换一组近义词反复检索。";
export function v12FinalGuide(repair:DecisionRepair|undefined,hasSentences:boolean,turn?:V12Turn){
 // A failed attribution or access statement cannot be turned into a new
 // claim during repair. Only a bounded, unquoted answer is requested here.
 if (repair==="claim" || repair==="access-proof") return [
  "本轮引文或获取状态未通过核验。只保留可从本轮授权目录直接核对的事实和证据缺口。仅返回一个 JSON 对象，格式为 "+'{"kind":"answer","message":"简短答复"}'+"。不得调用工具，不附加其他字段。",
  "先直接回应本轮询问的研究区、观测量或学术术语。最多三句。区分原始观测、论文用法线索与满足问题的成品数据。不能确认时说明哪个条件还需核对，不能将未查到写成不存在。",
  "本次不引用原文，不作论文归因、读过原文的声明或学术定论。网页检索和登记许可均不证明文件取得。省略下载、账号、许可、样本或获取状态的断言，包括转述别人的承诺。需要实测的部分只说仍须核对文件、覆盖和版本。",
  "不得借用其他研究的内容、其他地点的资料或编造来源，不显示内部编号和字段名。"
 ].join("\n");
 const hint=repair==="source-shape"?"上次 evidence 的字段不符合 v12。":
  repair==="source-witness"||repair==="web-level"||repair==="document-binding"?"引文、定位或观测值未通过核验。":
  repair?decisionRepairHint(repair):"本轮已有检索记录，请就目前依据答复。";
 return [
  hint,v12FocusGuide,
  ...(turn?.activeBatches.length?[
    "直接回答当前研究问题。在资料目录候选里按用途选少数相关项。用户界面会展示原批次、名称与获取入口，无需重抄目录。优先说明适用原因、不能证明的事和下一步验证。保留原地域、术语纠正、获取要求和观测口径。未知就明确，全球数据和其他地点不能充当已核实的区域数据。用户求证方法时不作唯一性断言。",
    "区分论文用法和产品记录。产品发布年不同于观测年。只说明已登记的产品和缺少的证据。发布入口、网页和许可不是实测文件。没有本轮文件回执时，获取状态统一表述为“文件与权限仍待核对”，不承诺下载，不照搬检索结果的宣传语。只读到标题时不得声称已读原文。",
    "只返回简短 JSON 答复，优先五句话内讲清结论。无需额外交接计划、长表格和自制引文。避免在字符串中使用未转义的半角引号和换行。"
  ]:[]),
  ...(turn?.mode==="existing"||turn?.mode==="table-only"?[
    "本轮只评价已给出的资料。以当前批次和原表为界，用短段落说明哪一项可约束什么、什么不能判定、缺哪些必要条件。不列新数据清单，不提交交接计划。用已确认的原名称，引用未核实时不写网址、编号或自拟条目。没有可核对条目时直接说明不能据此判定，可给出条件性判断。保留研究区域和用户提出的术语区别。"
  ]:[]),"资料目录可独立核查，不能要求开放网络才能检索目录。用户可见正文只说业务事实与缺口，不出现内部协议名、字段名或授权句柄。",
  '本阶段只允许一个 JSON 对象。最简格式 {"kind":"answer","message":"直接回答当前问题，明确已核事实和局限。"}。不再调用任何工具。Markdown 写在 message 内。',
  '如需引用，在 answer 顶层加 evidence 数组，最多 6 项。只定位用 {"ref":"本轮编号","use":"具体用途","level":"locator"}。编号只取当前 researchEvidence.ref。',
  hasSentences?'网页或 PDF 优先从当前条目的 sentences 选句，格式 {"ref":"本轮编号","use":"该句能说明什么","level":"observed","witness":{"sentenceId":"同条的原句编号"}}。sentenceId 必须在 witness 内且只填此字段。不要把未读来源、搜索摘要或其他文献当成见证。普通事实定位不用 claim。只有必须逐句归因、且同条原句能支持时，才允许额外填 claim，值必须是正文中唯一出现、包含末尾标点的完整原句。':
   '没有可选原句时，仅定位或陈述证据缺口。不得补造引文或用其他来源的读取状态代替。',
  '观测见证只用原回执的 witness:{field,value}。未核对的推断须限定，不能断言统一缩写、派生关系或唯一方法。遵守研究范围、原表和用户纠正。正文不得照抄内部编号。'
 ].join("\n");
}

function reject(repair:DecisionRepair):never{
 throw new RuntimeActionDecisionInvalid(decisionRepairHint(repair),"invalid-shape","answer-fields",repair);
}

const words=new Intl.Segmenter(undefined,{granularity:"word"});
function keywords(query:string){
 const tokens=new Set<string>();
 for(const {segment,isWordLike} of words.segment(query.normalize("NFKC").toLowerCase())){
  if(isWordLike&&!/^(?:请|查|搜索|查询|检索|查找|相关|找|资料|文献|论文|再|一下|research|papers?|search|the|of|and|for)$/u.test(segment))tokens.add(segment);
 }
 return tokens;
}
function sameSearch(a:string,b:string){
 const x=keywords(a),y=keywords(b);
 if(!x.size||!y.size)return a.trim()===b.trim();
 if(x.size===y.size&&[...x].every(k=>y.has(k)))return true;
 // Retain genuinely different versions, measurements and numeric constraints.
 return x.size>=4&&[...x].every(k=>y.has(k))&&
  [...y].every(k=>x.has(k)||/^(?:相关文章|官方|出处|文档|资料库|指南|official|reference|article|literature)$/u.test(k));
}

export function checkV12Lookup(decision:RuntimeActionDecision,input:RuntimeActionPublicInput,turn:V12Turn,finalOnly:boolean){
 if(finalOnly&&decision.kind!=="answer"){
  if(decision.kind==="operations")for(const {action} of decision.operations){
   if(action.capability==="find_materials"&&turn.activeBatches.some(b=>b.complete&&(sameSearch(b.query,action.query)||b.query.startsWith(action.query+"；"))))reject("repeat-catalogue");
  }
  reject("answer-focus");
 }
 const q=input.query??"";
 const restricted=catalogueOnly(q);
 if(decision.kind==="operations")for(const {action} of decision.operations){
  if(action.capability==="research_web"&&restricted)reject("catalogue-route");
  if(action.capability==="query_catalogue"&&(!input.capabilities.includes("query_catalogue")||
    !Object.hasOwn(input.targets.catalogueQueries,action.targetRef)))reject("catalogue-route");
 }
 if(decision.kind==="answer"||decision.kind==="clarify"){
  checkV12Wording(decision.message,restricted);
  if(decision.kind==="clarify")checkV12Wording(JSON.stringify(decision.prompt),restricted);
 }
 if(!plainQuestion(q))return;
 if(decision.kind==="answer"){
  const lead=decision.message.split("\n\n**证据和用途**")[0].slice(0,260);
  if(decision.researchWorkPlan||/^(?:我将|接下来我会|正在)(?:继续|进一步)?(?:搜索|查找|检索)/u.test(lead))reject("answer-focus");
  if(abbreviation.test(q)){
   if(!abbreviation.test(lead)&&!/(?:^|\s|[（(])(?:[A-Z][A-Za-z0-9-]{1,18})(?:[)）:：，。]|$)/u.test(lead))reject("answer-focus");
   // The selected receipt must actually contain an attributed spelling.
   const stated=/(?:缩写|简称|简写)(?:通常|一般|可|写)?(?:是|为|作|[:：])\s*[*「“"]*([A-Za-z][A-Za-z0-9-]{1,24})/u.exec(lead)||
    /^\s*[*「“"]*([A-Z][A-Za-z0-9-]{1,18})(?:[。:：，]|$)/u.exec(lead);
   if(stated&&!decision.researchEvidence?.some(e=>e.level==="observed"&&e.origin.kind==="web"&&
     e.witness&&"quote" in e.witness&&e.witness.quote.split(/[^A-Za-z0-9-]+/u).includes(stated[1])))reject("research-claim");
  }
  return;
 }
 if(decision.kind!=="operations")return;
 const prior=pastActions(input);
 const seen=new Set<string>();
 const scans=prior.filter(searchAction);
 const successful=turn.web.some(r=>["lead","read","partial"].includes(r.state))||
  turn.earlierAttempts.some(r=>r.complete===true)||turn.candidates.length>0;
 // Several parallel keyword variants in the first decision are not a
 // replay. Retain a bounded set of distinct read-only proposals; each still
 // goes through the normal authority, budget, admission and receipt checks.
 if(!scans.length && decision.operations.length>1 && decision.operations.every(op=>
   op.completion==="await-result" && op.cancelScope==="run" && searchAction(op.action))){
  const chosen:{capability:string;query:string}[]=[];
  decision.operations=decision.operations.filter(({action})=>{
   const query=action.capability==="research_web"&&action.proposal.mode==="search"?action.proposal.query:
    action.capability==="find_materials"?action.query:undefined;
   if(!query || chosen.some(old=>old.capability===action.capability && sameSearch(old.query,query)))return false;
   chosen.push({capability:action.capability,query});
   return true;
  }).slice(0,2);
  if(!decision.operations.length)reject("duplicate-search");
 }
 let searches=0;
 for(const {action} of decision.operations){
  if(action.capability==="research_web"&&action.proposal.mode==="read"){
   for(const target of action.proposal.sources){
    const url=publicPage(target.url);
    if(!url)continue;
    const key=JSON.stringify([url,target.locators??[]]);
    if(seen.has(key)||!target.locators?.length&&turn.web.some(row=>row.url===url&&row.state==="read"))reject("duplicate-search");
    seen.add(key);
   }
  }
  const query=action.capability==="research_web"&&action.proposal.mode==="search"?action.proposal.query:
   action.capability==="find_materials"?action.query:undefined;
  if(!query)continue;
  if(++searches>(scans.length?1:2)||scans.length>=2||scans.length>=1&&turn.web.some(r=>r.state==="read"&&r.kind!=="search")||
    successful&&scans.some(old=>{
     const previous=old.capability==="find_materials"?old.query:
      old.capability==="research_web"&&old.proposal.mode==="search"?old.proposal.query:undefined;
     return old.capability===action.capability&&previous&&sameSearch(previous,query);
    }))reject("duplicate-search");
 }
}
