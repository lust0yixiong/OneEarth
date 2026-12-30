import {independentMechanismInstructions} from "./research-independent-mechanism";
import {linearTargetCheckInstructions} from "./runtime-research-check";
import {readBoundCataloguePriorInput} from "./runtime-catalogue-facts";
import {modelSafeText} from "./model-context-safety";
import {isDeepStrictEqual} from "node:util";
import {supportsAuditedResearchMethod,supportsBlindResearchAudit,supportsCompactResearchHandoff,supportsDocumentEvidence,supportsEvidenceBounds,supportsFactorCheck,supportsFactorResult,supportsResearchReview,supportsScientificMethodChecks} from "./research-summary";
import {routedFactorEvidenceInstructions,routedFactorInstructions} from "./research-workflow-route";
import {boundedFactorAuditFrameInstructions,factorAuditFrameInstructions,factorCheckInstructions,readFactorTransform,runFactorTransform} from "./research-factor-check";
import {boundedMechanismAuditInstructions,isAdditionalAuditMethod,mechanismAuditInstructions,readAdditionalAuditFrame,type AdditionalAuditMethod} from "./research-applicability-audit";
import {compactOrdinaryAnswerEvidenceInstructions,compactResearchHandoffSchema} from "./research-handoff-skill";
import {isLimitedMethodDelivery,isMethodIntervention,methodAuditInstructions,readMethodAuditFrame,type LimitedMethodDelivery,type MethodIntervention} from "./research-method-audit";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import type {RuntimeActionDecision} from "./runtime-action-executor";

const axes=["method","evidence","context","action"] as const;
const outcomes=["supported","revised","limited","not_applicable"] as const;
const auditTextBytes=1000;
const auditMarker="ONEEARTH_AUDIT";
const auditContrastFields=["TARGET","CRITERION","CASE_1","EXPECTED_1","CASE_2","EXPECTED_2","JUDGMENT","EVIDENCE","LIMITS","ACTION"];
const auditLimitsFields=["TARGET","METHOD_LIMITS","EVIDENCE","LIMITS","ACTION"];
type ReviewAxis=typeof axes[number];
type ReviewOutcome=typeof outcomes[number];
export type ResearchAnswerReview=Record<ReviewAxis,ReviewOutcome>&{check:string};
export type HeldResearchAnswer={kind:"review_research_answer";draft:ExecutorLoopAnswer};
type AuditScenario={explanation:string;expectedOutcome:string};
type AuditMethod={kind:"contrast";criterion:string;scenarios:[AuditScenario,AuditScenario];judgment:string}|{kind:"limits";judgment:string};
export type ResearchAudit={kind:"record_research_audit";brief:{
 target:string;method:AuditMethod|MethodIntervention|LimitedMethodDelivery|AdditionalAuditMethod;evidence:{claims:string;limits:string};action:string
}};
export type ResearchReviewCheckpoint=HeldResearchAnswer|ResearchAudit;

export function isResearchReviewCheckpoint(decision:RuntimeActionDecision|null|undefined):decision is ResearchReviewCheckpoint{
 return decision?.kind==="review_research_answer"||decision?.kind==="record_research_audit";
}

export function researchReviewStage(input:RuntimeActionAdapterInput){
 const revision=input.binding.adapter.revision;
 if(!supportsResearchReview(revision))return;
 if(supportsAuditedResearchMethod(revision))return boundMethodAudit(input)?"review":"audit";
 const blind=supportsBlindResearchAudit(revision);
 const draft=input.prior.find(row=>row.decision?.kind==="review_research_answer"&&(!blind||row.ready===true)&&readBoundCataloguePriorInput(input,row));
 if(!draft)return "draft";
 if(!blind)return "review";
 return input.prior.some(row=>row.phase>draft.phase&&row.ready===true&&readResearchAudit(row.decision)&&readBoundCataloguePriorInput(input,row))
  ?"review":"audit";
}

export function boundMethodAudit(input:RuntimeActionAdapterInput){
 const revision=input.binding.adapter.revision;
 if(!supportsAuditedResearchMethod(revision))return;
 for(const row of input.prior){
  if(row.ready!==true||!readBoundCataloguePriorInput(input,row))continue;
  const audit=readResearchAudit(row.decision,true,supportsFactorCheck(revision));
  if(input.binding.researchWorkflow==="factor-transform-required"&&audit?.brief.method.kind!=="factor_attribution")continue;
  if(audit?.brief.method.kind==="factor_attribution"&&!isDeepStrictEqual(audit.brief.method.report,boundFactorCheck(input,row.phase)))continue;
  if(audit)return audit;
 }
}

export function boundFactorCheck(input:RuntimeActionAdapterInput,before=input.phase){
 const source=boundFactorTransform(input,before);
 if(source)return runFactorTransform(source.request);
}

export function boundFactorTransform(input:RuntimeActionAdapterInput,before=input.phase){
 const revision=input.binding.adapter.revision;
 if(!supportsFactorCheck(revision))return;
 for(const row of input.prior){
  if(row.phase>=before||row.ready!==true||!readBoundCataloguePriorInput(input,row))continue;
  const request=readFactorTransform(row.decision,supportsFactorResult(revision));
  if(request)return {phase:row.phase,request};
 }
}

export function canAcquireAfterFactorCheck(input:RuntimeActionAdapterInput){
 if(!supportsFactorResult(input.binding.adapter.revision)||input.binding.researchWorkflow!=="factor-transform-required"||
    researchReviewStage(input)!=="audit")return false;
 const source=boundFactorTransform(input);
 return !!source&&!input.prior.some(row=>row.phase>source.phase&&row.ready===true&&row.decision?.kind==="operations"&&readBoundCataloguePriorInput(input,row));
}

const auditReadKinds=["read_receipts","read_research_history","calculate_example","check_factor_transform","check_linear_target"];
export function isResearchAuditRead(kind:unknown){
 return typeof kind==="string"&&auditReadKinds.includes(kind);
}
export const researchAuditReadLimit=2;
export function researchAuditReadsRemaining(input:RuntimeActionAdapterInput){
 const draft=input.prior.find(row=>row.ready===true&&row.decision?.kind==="review_research_answer"&&readBoundCataloguePriorInput(input,row));
 const firstPhase=supportsAuditedResearchMethod(input.binding.adapter.revision)?-1:draft?.phase;
 return researchAuditReadLimit-(firstPhase===undefined?0:input.prior.filter(row=>row.phase>firstPhase&&row.ready===true&&
  isResearchAuditRead(row.decision?.kind)&&readBoundCataloguePriorInput(input,row)).length);
}
export function ordinaryResearchAuditReadsRemaining(input:RuntimeActionAdapterInput){
 const remaining=researchAuditReadsRemaining(input);
 const mustReserve=input.binding.researchWorkflow==="factor-transform-required"&&!boundFactorCheck(input);
 return Math.max(0,remaining-(mustReserve?1:0));
}
export function canCheckLinearTarget(input:RuntimeActionAdapterInput){
 return supportsScientificMethodChecks(input.binding.adapter.revision)&&researchReviewStage(input)==="audit"&&
  input.binding.researchWorkflow===undefined&&ordinaryResearchAuditReadsRemaining(input)>0&&
  !input.prior.some(row=>row.ready===true&&row.decision?.kind==="check_linear_target"&&readBoundCataloguePriorInput(input,row));
}
function objectWithKeys(value:unknown,keys:string[]):value is Record<string,unknown>{
 return !!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function auditText(text:unknown):text is string{
 return typeof text==="string"&&!!text.trim()&&Buffer.byteLength(text)<=auditTextBytes&&modelSafeText(text)===text;
}
function auditMethod(value:unknown):value is AuditMethod{
 if(objectWithKeys(value,["kind","judgment"]))return value.kind==="limits"&&auditText(value.judgment);
 return objectWithKeys(value,["kind","criterion","scenarios","judgment"])&&value.kind==="contrast"&&
  auditText(value.criterion)&&auditText(value.judgment)&&Array.isArray(value.scenarios)&&value.scenarios.length===2&&
  value.scenarios.every(scenario=>objectWithKeys(scenario,["explanation","expectedOutcome"])&&auditText(scenario.explanation)&&auditText(scenario.expectedOutcome));
}
export function readResearchAudit(value:unknown,methodOnly=false,allowAdditional=false):ResearchAudit|undefined{
 if(!objectWithKeys(value,["kind","brief"])||value.kind!=="record_research_audit")return;
 const {brief}=value;
 if(!objectWithKeys(brief,["target","method","evidence","action"])||!auditText(brief.target)||
  !objectWithKeys(brief.evidence,["claims","limits"])||!auditText(brief.evidence.claims)||!auditText(brief.evidence.limits)||!auditText(brief.action))return;
 let method:ResearchAudit["brief"]["method"];
 if(methodOnly){
  if(!isMethodIntervention(brief.method)&&!isLimitedMethodDelivery(brief.method)&&!(allowAdditional&&isAdditionalAuditMethod(brief.method)))return;
  method=brief.method;
 }else{
  if(!auditMethod(brief.method))return;
  method=brief.method;
 }
 return {kind:"record_research_audit",brief:{target:brief.target,method,
  evidence:{claims:brief.evidence.claims,limits:brief.evidence.limits},action:brief.action}};
}

export function readUnanchoredMethodAudit(raw:string,input:RuntimeActionAdapterInput){
 const extended=supportsFactorCheck(input.binding.adapter.revision);
 const report=boundFactorCheck(input);
 if(input.binding.researchWorkflow==="factor-transform-required"&&!report)return;
 const additional=extended?readAdditionalAuditFrame(raw,report,supportsEvidenceBounds(input.binding.adapter.revision)):undefined;
 return readResearchAudit(additional??(report?undefined:readMethodAuditFrame(raw)),true,extended);
}

export function readLabelledResearchAudit(raw:string):ResearchAudit|undefined{
 if(Buffer.byteLength(raw)>12_000)return;
 const [marker,...lines]=raw.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
 if(marker!==auditMarker)return;
 const limited=lines.length===auditLimitsFields.length;
 const fields=limited?auditLimitsFields:auditContrastFields;
 if(lines.length!==fields.length)return;
 const content:Record<string,string>={};
 for(const [index,field] of fields.entries()){
  const entry=/^([A-Z0-9_]+)[:：][ \t]*(.+)$/u.exec(lines[index]);
  if(!entry||entry[1]!==field)return;
  content[field]=entry[2].trim();
 }
 const {TARGET,CRITERION,CASE_1,EXPECTED_1,CASE_2,EXPECTED_2,JUDGMENT,METHOD_LIMITS,EVIDENCE,LIMITS,ACTION}=content;
 if(!limited&&CASE_1===CASE_2)return;
 const method=limited?{kind:"limits",judgment:METHOD_LIMITS}:{kind:"contrast",criterion:CRITERION,
  scenarios:[{explanation:CASE_1,expectedOutcome:EXPECTED_1},{explanation:CASE_2,expectedOutcome:EXPECTED_2}],judgment:JUDGMENT};
 return readResearchAudit({kind:"record_research_audit",brief:{target:TARGET,method,evidence:{claims:EVIDENCE,limits:LIMITS},action:ACTION}});
}

export function parseResearchReviewOutput(raw:string):unknown{
 try{return JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/giu,""));}
 catch{return;}
}

/** A model audit records which checks ran. Only the public answer and reusable
 * state go through the ordinary answer pipeline. */
export function readResearchAnswerReview(raw:string,checkedMethod=false,independentMethod=false):
 {raw:string;review?:ResearchAnswerReview}|undefined{
 const value=parseResearchReviewOutput(raw) as {kind?:string;review?:ResearchAnswerReview;answer?:{kind:string}}|null|undefined;
 if(value?.kind!=="reviewed_answer"){
  // The reviewer may gather a needed receipt before committing an answer.
  if(["operations","read_receipts","read_research_history","calculate_example","clarify"].includes(value?.kind??""))return {raw};
  return;
 }
 const {review,answer}=value;
 if(Object.keys(value).length!==3||!review||typeof review!=="object"||Array.isArray(review)||
    Object.keys(review).length!==axes.length+1||!axes.every(axis=>outcomes.includes(review[axis]))||
    typeof review.check!=="string"||!review.check.trim()||Buffer.byteLength(review.check)>640||modelSafeText(review.check)!==review.check||
    !answer||!(independentMethod?answer.kind==="independent_mechanism":checkedMethod?answer.kind==="audited_method":["answer","handoff"].includes(answer.kind)))return;
 return {raw:JSON.stringify(answer),review};
}

export const draftReviewInstructions=`
你的答复会先保存为未交付草稿，随后由同会话的独立复核阶段检查。先直接解决当前用户的问题。方法判断给出可区分的假设。材料建议明确哪份资料实际支持什么，遇到缺件时指出可做的下一步。不要把本轮尚未执行的查找或计算写成事实。`;

const blindAuditInstructions=`
你负责在没有候选答案的情况下独立核查本轮科研问题。以原问题、授权历史和实际回执为依据，写一份用于终审的简短检查记录，不写用户答复，不生成研究状态。target 重建本轮完整目标，包括前轮仍适用的对象、范围、粒度和任一子任务。优先处理会改变结论或首步操作的判断。
method 对涉及必要、充分、因果或诊断判据的判断使用 contrast。明确一个候选判据及两个竞争解释，构造可复核的反例、小演算或对照，并写出同一判据在每种解释下的预期结果。若两种解释都能产生该结果，写明它不能作为判据，并指出能区分时需要控制或改变的量。无法确定预期结果时，列出缺少的前提。仅当本轮无此类判断时用 limits，简述所核定义或限制。
evidence.claims 只写目前核过的原件、记录及字段，它们支持的具体判断、粒度和单位。evidence.limits 写已授权数据和工具能确认的范围、缺少的字段以及实际应从哪里核实或另行计算。目录摘要、入口与实际原件分开。
action 对照完整目标，交代要取得的最小材料、要核的字段、实际第一步和放行条件。逐一判断共同必需、替代、辅助或演练依赖，只有明确共同必需才能合并为门槛，说明哪些合格子集可独立开工。
`;
const jsonBlindAuditFormat=`输出一个 JSON 对象。格式为
{"kind":"record_research_audit","brief":{"target":"完整目标","method":{"kind":"contrast","criterion":"候选判据","scenarios":[{"explanation":"竞争解释一","expectedOutcome":"同一判据下的结果"},{"explanation":"竞争解释二","expectedOutcome":"同一判据下的结果"}],"judgment":"检验结论与适用限度"},"evidence":{"claims":"已核字段及支撑范围","limits":"资料粒度、缺项和核实方式"},"action":"最小开工条件与首步"}}
如适用，method 可使用 {"kind":"limits","judgment":"所核定义或限制"}。简报的每个文本值须非空，各不超过 ${auditTextBytes} UTF-8 字节（约 330 个汉字）。按示例字段输出，无需增加字段。
`;
const labelledBlindAuditFormat=`直接填写以下普通文本。第一行照写标记。之后每个字段一行，顺序照示例，引号和公式按原样写。不要加 JSON、代码围栏或前后说明。
${auditMarker}
TARGET: 完整目标及范围。
CRITERION: 候选判据。
CASE_1: 第一个候选解释。
EXPECTED_1: 这个解释在同一判据下的预期结果。
CASE_2: 另一个候选解释或可检验反例。
EXPECTED_2: 这个解释在同一判据下的预期结果。
JUDGMENT: 判据能否区分、依据和适用限度。
EVIDENCE: 实际核过的原件或记录、字段、单位与粒度。
LIMITS: 现有资料和工具的边界、缺项与核实方式。
ACTION: 最小开工条件与首步。
没有关于必要性、充分性、因果或诊断判据的判断时，仅用 METHOD_LIMITS: 核过的定义或限制 替代 CRITERION 至 JUDGMENT 六行。保留 TARGET、EVIDENCE、LIMITS、ACTION。每项内容须非空，最多 ${auditTextBytes} UTF-8 字节（约 330 个汉字）。
`;
const labelledBlindAuditInstructions=blindAuditInstructions
 .replace("target 重建","TARGET 重建")
 .replace("method 对涉及必要、充分、因果或诊断判据的判断使用 contrast。","涉及必要、充分、因果或诊断判据时填写对照。")
 .replace("仅当本轮无此类判断时用 limits","仅当本轮无此类判断时用 METHOD_LIMITS")
 .replace("evidence.claims 只写","EVIDENCE 只写").replace("evidence.limits 写","LIMITS 写").replace("action 对照","ACTION 对照");

const blindFinalReviewInstructions=`
你现在负责复核和重写科研答复。prior 中的 review_research_answer 是候选草稿，只有终稿交给用户。
同会话 prior 中 record_research_audit 是在没有候选答案的情况下独立形成的检查。结合其中的 target 和原问题逐项交付。先按记录里的两个竞争解释和实际回执核对关键断言。若两种解释都能产生同一结果，正文必须撤回把这项结果单独当作判据的说法，改写为可区分的检验或有边界的判断。若复核并不同意检查记录，要用可复算的推理或实际证据解决矛盾，不能只复述候选答案。用数据粒度和工具的实际回执限定字段判断，行动按共同必需、替代、可选或演练依赖逐项核对。不要扩大所需资料的范围。review.check 写实际解决的最关键冲突及其结果。终稿应直接解决用户当前问题。
输出一个 JSON 对象。
{"kind":"reviewed_answer","review":{"method":"supported","evidence":"not_applicable","context":"supported","action":"limited","check":"实际核过的一个关键点及结果"},"answer":{"kind":"answer","message":"完整正文"}}
review 的四项各取 supported、revised、limited 或 not_applicable。check 用一句可复核的话，不超过 640 UTF-8 字节。answer 顶层只有 kind、message，以及适用时的 evidence、researchUpdate、retainedFindings。
`;

const legacyFinalHandoffInstructions=`需要交接时，嵌套答复改用 {"kind":"handoff","message":"完整正文","firstAction":{"purpose":"首步目的","work":"具体取件或分析","deliverable":"产物","readyWhen":"继续条件","gaps":[],"evidence":[]}}。gaps 是不超过 6 项的缺口字符串。交接的 evidence 放在 firstAction 内，researchUpdate 和 retainedFindings 可附于嵌套答复顶层。
每项 evidence 为 {"ref":"researchEvidence 中的原引用","use":"对本题判断或操作的用途","level":"locator"}，最多 6 项。level 取 locator、context 或 observed，分别对应取件线索、背景记录和已读原件。已读证据须带 witness，网页用 {quote,locator?}，观测用 {field,value}，均取原回执。可选 claim 仅用于已读证据，逐字取 message 中唯一完整的对应句。用授权条目时，在正文可用 [[来源:N]]（取 catalogueFacts 的 ref），目录统计可用 [[目录统计]]。没有目录时省略这些标记。
`;
const compactFinalHandoffInstructions=compactOrdinaryAnswerEvidenceInstructions+
 "\n交接结构必须置于 reviewed_answer.answer 内。"+compactResearchHandoffSchema;
const finalResearchStateInstructions=`可选的 retainedFindings 仅列授权的 active 判断 ID。只在需要补记或撤回时给 researchUpdate.changes。新增写 {kind:"upsert",category,anchor:{from:"answer",quote}}，category 取 goal、constraint、finding、exclusion 或 open-question。quote 逐字取正文唯一完整句，目标与约束也可使用本轮用户原话。撤回写 {kind:"retract",target,anchor:{from:"user",quote}}，逐字引本轮明确更正。
`;
const checkedMethodFinalInstructions=(ref:"M1"|"L1",documents=false)=>`
你现在负责提交本轮已核记录及证据。当前 record_research_audit 的编号为 ${ref}。运行时按所选记录装配适用范围、结论和首步。终稿只选择实际能支持本轮适用范围的原证据，省略无关条目、正文、放行条件和研究状态更新。
{"kind":"reviewed_answer","review":{"method":"limited","evidence":"not_applicable","context":"supported","action":"supported","check":"原方法项及回执边界已逐一对照"},"answer":{"kind":"audited_method","ref":"${ref}","sources":[]}}
sources 最多 6 项，${documents?"每项提供 ref，并按下述来源规则填写见证。":"字段只有 ref 和可选 witness。"}ref 取当前 researchEvidence。缺 witness 的来源只作定位。网页或 PDF 的实读给原回执存在的 {quote,locator?}，观测给 {field}，运行时绑定实际值。仅选在本题具体对象、版本、介质和日期范围内的记录。有合格子集时逐条选入，缺资料用空数组。review 的字段与原四项相同，check 不超过 640 UTF-8 字节。
`;
const scientificScopeInstructions="\n核对研究对象、观测所代表的量和真正要推断的量。若先汇总、混合、插值或平均，同一观测可能对应多种更细的真实状态。说明能识别哪一部分，以及会区分其余状态的新增观测。做跨来源比较时分别保留两侧身份、版本和回执。源内编号或版本标签可不同，跨源关系用有依据的对象映射、同口径目标量、时空及层位条件核验。有多个候选或缺少依据时交付歧义或缺件；只有版本不同或领域名称不同不能推出不可配。";
const mechanismReviewCorrectionInstructions=`
通用机制需要独立复核。先分别核对观测直接代表的层或对象、用户真正关心的目标量、以及两者之间的附加假设。试构造两种前提，一种只有混合或聚合观测但仍能识别某个目标，另一种给出相同观测但更细目标不同。可以用适用于当前问题的等价反例。不要把只有直测才能识别当作预设，也不要把能恢复一个量当作能恢复所有细分值。
核查发现方法错误时，review.method 用 revised，必须在 answer 中用 mechanismCases 重新提交完整的 2 至 3 个通用条件案例。每项恰为 {object,usableWhen,mechanism,failsWhen}，每项具体对应目标量、可识别条件与失效情形。可引用已核数学示例作条件推理。适用性未决时按条件表达，不能从例设推出具体产品实现、观测能力、阈值或精度。资料和前提仍由原回执限定。
`;
const versionedProductFinalInstructions=`
涉及具体产品或版本自身的算法、阈值、误差方向或精度时，只可选择同一产品名称、同一版本的实际原件见证。sources 中用 {ref,product:{title,version},witness}，title 和 version 精确取自该条 researchEvidence，witness 要确实包含拟展示的原文或实测字段。只有定位线索、同名异版本、其它产品的机制或无确切见证时，省略这个产品项。通用机制仍作为条件性判断交付。运行时只装配原文原值和原版本，不能在字段中补写产品自己没有给出的结论。
`;
export const documentEvidenceInstructions=`
原件引用首选选句。查看当前 researchEvidence 各项的 sentences，按 text 判断相关性，只复制同条 ref 和 sentenceId。audited_method 或 independent_mechanism 的 sources 每项仅填 {ref,sentenceId}，handoff.firstAction.sources 另填 use。不要复写 text、document、witness、level、claim、URL 或页码。运行时从同条回执恢复原句、文档和定位。没有合适原句时只给 {ref}（交接另填 use），不作实读断言。原句只证明该段记载，机制、阈值和偏差须另核对象、条件与目标量。
兼容旧网页引用 document:{title,revision} 与 witness:{quote,locator?}，只能逐字匹配同一原站原件及章节，不能与 sentenceId 混填。PDF 只选已列出的句子。
没有 documentReading 的网页仅作为定位来源，省略 witness。观测记录可通过实际字段见证支持明确的可核事实；记录版本仅描述该记录。sources 不接收 product。
`;

export function independentMechanismReviewPrompt(correcting=false){
 const correction=correcting?"上一份核对格式或内容未达要求。检查 JSON 字符串的换行和所有字段后完整重交。\n":"";
 return correction+`
本阶段从用户原问题、授权上下文和实际回执独立核对。当前轮之前的模型分析不提供给你。先区分读到的量与研究要推断的量，再明确一个会改变取材、适用性或放行的条件。请构造可以检验其必要性或充分性的具体反例，分别说明由观测能确定什么和仍不能确定什么。
返回单个 JSON 对象，其余字段一律省略。
{"kind":"reviewed_answer","review":{"method":"limited","evidence":"not_applicable","context":"supported","action":"limited","check":"一句可重现的核对结论"},"answer":{"kind":"independent_mechanism","ref":"M1","sources":[],"check":"把下述完整核查记录作为 JSON 字符串，逐行填写"}}
sources 用原 researchEvidence 的 ref。没有实读原件或观测就省略见证。不要把构造例、现有目录或缓存历史写成真实的观测。保留用户提出的不同对象、方法、目标量或检验条件，能独立说明的部分条件性交付。在固定其余相关假设时，自行寻找会推翻该条件必要性或充分性的例子，并说明例子成立所依赖的假设。
`+independentMechanismInstructions+documentEvidenceInstructions;
}

export function blindResearchReviewPrompt(stage:"audit"|"review",input:RuntimeActionAdapterInput){
 const remaining=researchAuditReadsRemaining(input);
 const ordinaryRemaining=ordinaryResearchAuditReadsRemaining(input);
 const auditedMethod=supportsAuditedResearchMethod(input.binding.adapter.revision);
 const revision=input.binding.adapter.revision;
 const extended=supportsFactorCheck(revision),bounded=supportsEvidenceBounds(revision);
 const documents=supportsDocumentEvidence(revision);
 const compact=supportsCompactResearchHandoff(input.binding.adapter.revision);
 const factorResult=supportsFactorResult(revision);
 const resultProposal=factorResult&&stage==="audit"&&
  input.binding.researchWorkflow==="factor-transform-required"&&!boundFactorCheck(input);
 const correction=input.decisionCorrection?
  compact&&stage==="audit"&&!resultProposal?"\n上一阶段的回复格式未通过校验。按下文顺序提交完整简报，逐行填写，勿增减字段。\n":
   "\n上一阶段的回复格式未通过校验。只按当前阶段的格式重新提交一个 JSON 对象。\n":"";
 const handoffInstructions=compact?compactFinalHandoffInstructions:legacyFinalHandoffInstructions;
 const sealed=boundMethodAudit(input);
 let stageInstructions;
 if(stage==="review")stageInstructions=(sealed?checkedMethodFinalInstructions(sealed.brief.method.kind==="limited_delivery"?"L1":"M1",documents)+
  (bounded&&!documents?versionedProductFinalInstructions:"")+(supportsScientificMethodChecks(revision)&&sealed.brief.method.kind==="mechanism_applicability"?mechanismReviewCorrectionInstructions:""):
  blindFinalReviewInstructions+handoffInstructions+finalResearchStateInstructions)+(documents?documentEvidenceInstructions:"");
 else if(auditedMethod){
  if(boundFactorCheck(input)){
   stageInstructions=(bounded?boundedFactorAuditFrameInstructions:factorAuditFrameInstructions)+(canAcquireAfterFactorCheck(input)?
    "\n若原问题还有明确的取证子任务，现可先提交一次获准且等待回执的 operations，收到回执后再填简报。"+routedFactorEvidenceInstructions:"");
  }
  else if(input.binding.researchWorkflow==="factor-transform-required"){
   stageInstructions=routedFactorInstructions(factorResult);
  }
  else stageInstructions=(extended?factorCheckInstructions+(bounded?boundedMechanismAuditInstructions:mechanismAuditInstructions):"")+methodAuditInstructions;
 }else stageInstructions=compact?labelledBlindAuditInstructions+labelledBlindAuditFormat:blindAuditInstructions+jsonBlindAuditFormat;
 const reads=ordinaryRemaining>0?`
仅当原输入不足以核关键判断时，可提交以下一种只读决定。回执、版本与段落编号取服务端已给出的原引用。
{"kind":"read_receipts","references":[{"phase":0,"operationIds":["对应原回执的操作编号"]}]}
{"kind":"read_research_history","version":"获准历史版本","paragraphs":[1]}
{"kind":"calculate_example","operation":"arithmetic","arguments":"{\\"expression\\":\\"(2+4+9)/3\\"}"}
回读原回执用 prior.receiptSummaries.originalReference，结果见 requestedReceipts。回读历史用 authorized.researchArchiveIndex，限两段。示例核算另支持 normalizeCompare、classify 和 rankReversalExample。历史和核算结果见 researchCheck；核算只说明示例。工具结果返回后继续当前阶段。
`:"";
 const quota=stage==="audit"&&input.binding.researchWorkflow==="factor-transform-required"&&!boundFactorCheck(input)?
  `当前普通核对额度为 ${ordinaryRemaining} 次；另保留 1 次给本轮必需的单因素核对。\n`:
  `当前共余 ${remaining} 次核对读取或核算。\n`;
 const scope=stage==="audit"&&supportsScientificMethodChecks(revision)?scientificScopeInstructions:"";
 // The method was already sealed. A source-format repair should not restart
 // planning or introduce another unrelated calculation.
 if(stage==="review"&&sealed&&documents&&input.decisionCorrection?.repair)
  return correction+stageInstructions+
   "\n保留 reviewed_answer 和已核方法编号。只选本阶段能核对的来源。只能定位时，sources 每项仅写 ref；没有对应来源用空数组并标明局限。check 一句写清限制。";
 return correction+stageInstructions+scope+quota+reads+(canCheckLinearTarget(input)?linearTargetCheckInstructions:"");
}

export const finalReviewInstructions=`
你现在负责复核和重写科研答复。prior 里 kind="review_research_answer" 的 draft 仅是候选答案，它没有交给用户。先根据原问题与实际回执形成自己的判断，再对照草稿。输出一份完整答复，用户只会收到这个最终答复，无需看你的内部复核记录。
逐项检查以下四部分。method：任何将改变判断的规则，必须在逻辑上区分候选解释。尝试一个能够推翻规则的反例或可核对的小演算。如果结果无法区分，收回结论并给可实施的对照。统计量、变量贡献、样本选择、相关与因果分别说明。具体产品或算法的工作条件依据当前版本的材料；无法核定时给条件式判断。
evidence：把真实回执、目录描述、背景和已读内容分清。不要用组织名或相似词替代适用资料。核查能改变操作的每个字段含义及单位。某个目录是否提供计数、时间、版本等，不能凭经验补写。保留相关且实际已有的材料。不能确认文件含有某字段时，指出该字段要从哪类字典或原始记录核对，以及哪些量须从记录另行计算。
context：回看同组目标、用户更正和相关前轮结论。比较是否已经换了变量、介质、时空粒度或研究对象。若旧答复与当前证据矛盾，纠正旧判断并保住仍成立的限制。
action：按原目标核末轮第一步。回答指出真正的资料、要核的字段与继续条件。对于只提供辅助材料的来源，说明它实际能帮助的步骤。把需用户决定的条件、取件条件与分析条件讲清楚。逐项检查放行条件。区分共同必需、可替代和只供演练的依赖，缺一项时说明哪些合格子集可以先做。材料充足时给出明确判断。
仍需取证或需小样本核算时可按原工具协议调用，并在拿到结果后回到复核。遇到已经失败的相同请求，改用现有信息给有边界的答复。普通解释可直接完成。终稿固定为一个 JSON 对象，格式如下。
{"kind":"reviewed_answer","review":{"method":"supported","evidence":"not_applicable","context":"supported","action":"limited","check":"一个决定性检查及其结果"},"answer":{"kind":"answer","message":"交给用户的完整正文"}}
review 四个类别取 supported、revised、limited 或 not_applicable。check 用一句话写出你实际核过的一个关键点和结果，写清用了反例、回执、定义还是缺件。简短概念回答写明所核概念定义。只记可复查的检查结果。指出局限、改正内容和实际依据的位置应在用户本来需要的正文里。内部状态不在正文自述。answer 内允许正常 answer 或 handoff 的原字段，包含仍适用的依据、更新和计划。
`;
