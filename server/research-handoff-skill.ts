import {workPlanHeading} from "./research-work-plan";
import {executorAnswer} from "./product-executor";
import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import {handoffLiteral} from "./research-handoff-answer";
import {invalidResearchEvidence,readResearchEvidence,readResearchEvidenceSelections,researchDecisionObject,researchDecisionText,webLocatorUse,type projectResearchEvidence} from "./research-handoff-evidence";
import {readResearchSummary,readResearchUpdate} from "./research-summary";
import {projectHandoffReferences} from "./research-handoff-reference";
import type {CatalogueFacts} from "./runtime-catalogue-facts";
import {readRetainedFindings,RuntimeActionDecisionInvalid,type ResearchContinuityAnswer} from "./runtime-action-executor";

/** An optional, read-only decision. The same adapter revision owns the skill
 * instructions, the accepted schema and its translation into an ordinary answer. */
export const researchHandoffSkill=`
按研究任务选择处理方式。核原件时先明确本轮需证实的字段和适用范围，用原出处核该字段。比较方法时，先固定样本、度量和处理，再用一个可手算的小例子复核数值、分母及比较方向。区分总量与组间差异、相关与必要性。写明改动一项后结果变化和不变各自支持什么、还有哪些解释；若两项材料有共同上游，复核其独立性。只把经得起这个核查的判断写给用户。
用户要求收尾、交接或决定如何开工时，使用 handoff 决定：顶层字段为 kind="handoff"、message、firstAction，另可附 researchSummary。message 给当前研究判断、优先材料的用途和缺口，按问题取舍。firstAction 是对象，必须有 sources（本阶段实际首取的 0 至 6 个不同目录 ref 整数）、work（第一步具体操作）、deliverable（应拿到的文件、表或核验记录）、readyWhen（取得什么证据后才可进下一步）。已有原件后再写实证步骤。缺少可用入口时 sources 传空数组，在 work 中说明向哪个机构或角色索取什么原件。正文和 work 直接写人能执行的内容，应用会将所选来源渲染在第一步旁，并从本阶段回执填入目录统计。不要另写目录总数或用裸编号指代来源。平常的简短回答继续用 answer，动作和回查沿用原契约。`;

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const textField=(value:unknown,maxBytes:number):value is string=>typeof value==="string"&&!!value.trim()&&Buffer.byteLength(value)<=maxBytes;
function invalid():never{throw new RuntimeActionDecisionInvalid("开工交接的步骤或证据引用无法核对。","invalid-shape","answer-fields");}

export function readResearchHandoff(value:Record<string,unknown>,facts:CatalogueFacts|undefined){
 const step=value.firstAction;
 if(Object.keys(value).some(key=>!["kind","message","researchSummary","firstAction"].includes(key))||
    !textField(value.message,48_000)||!object(step)||
    Object.keys(step).some(key=>!["sources","work","deliverable","readyWhen"].includes(key))||
    !textField(step.work,2400)||!textField(step.deliverable,1600)||!textField(step.readyWhen,2400))invalid();
 const refs=step.sources;
 if(!Array.isArray(refs)||refs.length>6||new Set(refs).size!==refs.length||
    !refs.every(ref=>Number.isSafeInteger(ref)&&facts?.entries.some(entry=>entry.ref===ref)))invalid();
 const components=[value.message.trim(),"**先做什么**　"+step.work.trim()];
 if(refs.length)components.push("先取材料\n"+refs.map(ref=>"- [[来源:"+ref+"]]").join("\n"));
 components.push("**应交付**　"+step.deliverable.trim(),"**继续条件**　"+step.readyWhen.trim());
 if(facts&&!components.some(part=>part.includes("[[目录统计]]")))components.push("本轮可核目录：[[目录统计]]。");
 let answer;
 try{answer=executorAnswer(components.join("\n\n"));}catch{invalid();}
 const summary=readResearchSummary(value.researchSummary);
 if(summary)answer.researchSummary=summary;
 return answer;
}

export const researchHandoffV10Example=JSON.stringify({kind:"handoff",message:"已明确取件范围，还需核对原件。",firstAction:{
 purpose:"确认原件报告的变量和时段",work:"向发布方索取该版本的数据字典及覆盖说明。",deliverable:"数据字典和版本说明",
 readyWhen:"原件说明中的变量和时间范围覆盖研究条件",gaps:["该版原件尚未取得"],evidence:[]}});

export const researchHandoffV10Skill=`
按本轮问题选择技能。方法追问可直接 answer，先给判断，再说明成立条件。只有实证判断需要补证时才使用获准工具；提议时说明要核实的对象、条件和预期材料。先定位发布方、研究对象与产品版本，再核原文字段或已读文件字段。需要比较时明确双方单位、对象和适用的时空尺度，固定可比条件，考虑至少一种能产生同样结果的替代解释。先核指标定义和方向再给判据。每条候选按当前用途核适用性，必要时明确排除理由。相关、聚类稳定或单一对照能推出的结论须限在该对照的范围内。
需要交接或决定如何开工时用 kind="handoff"，顶层含 message、firstAction，可附 researchUpdate。message 先答当前问题，说明可用材料及其边界。firstAction 含 purpose（第一步要验证的事）、work（具体操作）、deliverable（预期产物）、readyWhen（取得什么即可继续）、gaps（关键缺口字符串数组，0 至 6 项）、evidence（0 至 6 项证据用途）。从实际取得的材料出发给出今天可执行的一步。适用材料缺失时 evidence 可以为空，work 明确应向谁、为哪版、取什么原件或核什么字段。已有目录时可用已核目录标记，数量用 [[目录统计]]。
researchEvidence 是本阶段可核证据索引。按其中 ref 选 evidence，每项只写 {ref,use,level}，use 是该证据对判断或操作的具体作用。level="locator" 是定位或取件，目录、搜索摘要和摘要页均可作线索；level="context" 用于背景或目录记录本身；level="observed" 要求实际读取。后两种需要区分原记录和科学推断。凡声称读到具体原文或文件字段，必须在 evidence 加 level="observed" 及 witness：网页和 PDF 用 {quote,locator?}，quote 从指定原件已保留节选逐字复制，locator 仅逐字取自此条索引已读位置的 {kind,value}；用已核观测字段时写 {field,value}，逐字或逐值复制已核回执。没有实际读到则改为清楚说明缺口。搜索索引、目录或历史回答不能证明具体原文。正文答复也可用可选 evidence，以上证据写法相同，通用方法无需附证据。
普通答复用 {"kind":"answer","message":"面向用户的答复"}。有值得沿用、补充或撤回的研究判断时可附 researchUpdate。authorized.researchContext 是已交付分支的记录，用户最新更正和已核原件优先。可提出 {changes:[{kind:"upsert",category:"goal"|"constraint"|"finding"|"exclusion"|"open-question",text,anchor:{from:"answer"|"user",quote},replaces?,dependsOn?}]} 或撤回 {kind:"retract",target,anchor}。target、replaces、dependsOn 来自已给出的记录 ID；quote 是正文或本轮用户原话中唯一、独立、带研究对象的逐字短句，text 与 quote 均复制同一完整句，保留否定、条件、对象和句末标点。只有目标与约束的增补可以用用户原话，其他新增判断须落在可交付正文。记录排除理由与尚缺原件。简单追问可以省略 researchUpdate。勿把私有文件数据、内部编号或权限写入研究记录。
交接格式示例：
`+researchHandoffV10Example;

export const researchHandoffV11Skill=researchHandoffV10Skill.replace(
 'text 与 quote 均复制同一完整句，保留否定、条件、对象和句末标点。',
 '省略 text，只在 anchor.quote 复制唯一完整句，保留否定、条件、对象和句末标点。',
).replace('"open-question",text,anchor:', '"open-question",anchor:')+`
单份网页搜索回执的 searchCounts 只统计该回执已记录的检索尝试。recordedAttempts 是尝试条数，distinctEngines 是不同引擎数；实际取得结果、上游是否收到各自按回执状态说明。

授权的 authorized.researchContext.previousWorkPlan 是原父轮交付的计划。用它判断下一步时先核当前目标和条件是否仍适用，并区分计划、待核缺口与已经得到的实际成果。用户明确改目标或条件时按本轮处理。latestDelivery 是原父轮已交付文字，内容仍需按实际回执核证。已有结构化交接会自动保留计划，不需要另写 researchUpdate 来重复步骤。
authorized.researchContext.branchOpeningQuestion 是本分支起始问题的已核原话，供理解仍相关的目标和限定条件。先用当前请求、最后明确更正和已交付的有效目标判断哪些条件延续。交接时逐一核对仍有效的目标观测量或变量、可开始的具体取件对象和可辨认渠道、以及实际仍缺的材料。渠道没有核定时说明未定位，并给可识别的发布方、文档类型或记录标识及下一步确认方式。
先按本轮目标观测量或变量、分析尺度或粒度、关键比较条件筛选候选。题名、系列标签和目录宣称不能单独确定原件的实际变量、细粒度记录、上游谱系或样本独立性。背景及方法来源可以帮助定义对照或定位原件，用于实证取数时要有适用的原件和可核字段。已有案例能解释方法时交代它与当前研究对象的差别。缺少合适原件，首步优先给能判定可继续与否的具体取件或核报告路径，指出发布方、待确认的版本、文档或字段，以及取到后用于作决定的核验条件。`;

export const researchHandoffV12Skill=researchHandoffV11Skill.replace(
 '每项只写 {ref,use,level}，use 是该证据对判断或操作的具体作用。',
 '每项写 {ref,use,level}，可按下文加 witness 和 claim。use 说明证据对判断或操作的具体用途。',
)+`
answer 和 handoff 均输出单一 JSON 对象，Markdown 写在 message 内。重要的发现或排除理由各自在 message 写成独立、完整的普通文本句子，标明适用对象及版本、关键条件、限定和否定，保留句末标点。发现依赖仪器、处理或比较条件时，在同一句里保留这些条件，或将待核的仪器、配置和验收条件写进 firstAction。
需要沿用新的实证发现或排除判断时，researchUpdate 的 anchor.quote 与支持它的 observed evidence 的 claim 都逐字复制 message 中同一完整句。claim 只允许用于 observed evidence，仍须提供真实原文 quote 或已核回执字段 witness。use 描述证据的科研用途，claim 指明它直接支持的判断。区分取件线索、背景记录、原件实读、方法推论和待核假设。缺少直接已读证据时，将结果写成有明确条件或缺口的判断，研究记录只供复核。
answer 或 handoff 可附 retainedFindings，最多 32 个不同 ID，取自 authorized.researchContext.items 里已公开给本轮且 status="active" 的 goal、constraint、finding 或 exclusion。逐一对照本轮问题、用户更正和新回执，只列经本轮核对仍适用且有依据的项。不符合条件或无法核证的项留待复核；受影响的依赖判断也需复核。用户明确更正时，用 researchUpdate 的 retract 和 {from:"user",quote} 逐字引用本轮明确更正并指向旧项，按新条件重新判断。有替换关系的项用 replaces，有真正依赖的项用 dependsOn，不继承已撤回判断的前提。previousWorkPlan.evidenceRequiresReview 为 true 时，计划有依据需要复核，不应照旧执行。`;

type EvidenceRecords=ReturnType<typeof projectResearchEvidence>["records"];

export const compactResearchHandoffExample=JSON.stringify({kind:"handoff",message:"已明确取件范围，还需核对原件。",
 firstAction:{purpose:"确认报告的变量和时段",work:"从发布方取数据字典并核对原件范围",deliverable:"数据字典与版本说明",
  readyWhen:"原件记录核明所需变量及范围",sources:[{ref:"C1",use:"用此条定位原件"}]}});
export const compactResearchHandoffSchema=`
用户要求交接或决定如何开工时，使用此 handoff 结构 ${compactResearchHandoffExample}。例中的引用和文字换成当前实际输入。
firstAction.sources 必填，可为空，最多 6 项，ref 必须从本轮 researchEvidence 取。每项用 {ref,use} 说明选择及用途，运行时将无见证的来源标为取件线索。要用实际已读内容时增加 witness，网页或 PDF 用 {quote,locator?}，观测用 {field}，运行时绑定原回执的出处和真实字段值。可选 claim 必须逐字引用 message 中得到此已读依据支持的完整一句。从索引、摘要或历史回答不得推出实读。可选 gaps 为最多 6 个具体缺件。
交接正文、首步与来源用途用面向用户的文字，由运行时装配所选入口、出处和目录统计。handoff 字段中省略目录标记、网址编号和自行计算的目录数。从实际材料出发给出今天能做的一步，缺少适合材料时用空 sources，明确应向谁、为哪版、取什么原件或核什么字段。`;

export const compactOrdinaryAnswerEvidenceInstructions=`
普通 answer 沿用原格式。仅 answer 顶层可附 evidence，最多六项，每项为 {ref,use,level}，ref 取 researchEvidence，level 为 locator、context 或 observed，分别对应入口、背景和实读。observed 须带原回执 witness，网页用 {quote,locator?}，观测用 {field,value}。可选 claim 逐字取 message 中由该实读依据支持的唯一完整句。普通 answer 可使用 catalogueFacts 的 [[来源:N]] 和 [[目录统计]]。没有可核目录时省略这些标记。目录年份、产品版本和实际观测时段分别核实。`;

export const compactResearchHandoffSkill=researchHandoffV12Skill
 .replace(/^需要交接或决定如何开工时用 kind=.*\n/mu,"")
 .replace(/^researchEvidence 是本阶段可核证据索引。.*\n/mu,compactOrdinaryAnswerEvidenceInstructions+"\n")
 .replace("交接格式示例：\n"+researchHandoffV10Example,compactResearchHandoffSchema)
 .replace("researchUpdate 的 anchor.quote 与支持它的 observed evidence 的 claim 都逐字复制 message 中同一完整句。claim 只允许用于 observed evidence，仍须提供真实原文 quote 或已核回执字段 witness。","researchUpdate 的 anchor.quote 与支持它的实读证据 claim 都逐字复制 message 中同一完整句。claim 仍需该决策格式所要求的真实原件见证。");


// Evidence content is copied from receipts. Keep literal brackets out of the
// catalogue marker grammar while retaining their display in Markdown.
const evidenceLiteral=(text:string)=>handoffLiteral(text).replace(/[［］【】()（）]/gu,char=>`&#${char.charCodeAt(0)};`);
const webEvidenceLink=(url:string,title:string)=>`[${title}](${url.replace(/[()|\[\]]/gu,ch=>"%"+ch.charCodeAt(0).toString(16))})`;
const originalLiteral=(text:string)=>text.replace(/[&<>`*_~|\\$!#{}\[\]()（）［］【】〔〕]/gu,char=>`&#${char.charCodeAt(0)};`);

function formatEvidence(rows:ReturnType<typeof readResearchEvidence>){
 return rows.map(({use,entry})=>{
  const {witness,level,document}=use;
  if(document&&witness&&"quote" in witness){
   const title=document.title?originalLiteral(document.title):"未保存原件声明题名";
   const identity=webEvidenceLink(document.actualUrl,title)+(document.revision?
    `（原件声明的文档修订 ${originalLiteral(document.revision)}）`:"（未保存原件声明的文档修订）");
   const location=witness.locator?`（${{page:"页",section:"章节",table:"表",figure:"图",equation:"公式"}[witness.locator.kind]} ${originalLiteral(witness.locator.value)}）`:"";
   const quote=originalLiteral(witness.quote).replace(/\r?\n/gu,"\n  ");
   return `- 原件摘引 · ${identity}${location}“${quote}”。${use.use}`;
  }
  const title=evidenceLiteral(entry.title);
  const named=entry.url&&!entry.citationNumber?webEvidenceLink(entry.url,title):title;
  const source=entry.catalogueRef?`[[来源:${entry.catalogueRef}]]`:named+
   (entry.version&&!entry.documentReading?`（版本 ${evidenceLiteral(entry.version)}）`:"")+
   (entry.citationNumber?`〔${entry.citationNumber}〕`:"");
  const type=level==="observed"?"已读依据":level==="context"?"背景依据":"取件线索";
  const detail=witness&&"quote" in witness?
   (witness.locator?`（${{page:"页",section:"章节",table:"表",figure:"图",equation:"公式"}[witness.locator.kind]} ${evidenceLiteral(witness.locator.value)}）`:"")+
   `“${evidenceLiteral(witness.quote).replace(/\s+/gu," ")}”`:
   witness?`（${evidenceLiteral(witness.field)} = ${evidenceLiteral(String(witness.value))}）`:"";
  return `- ${type} · ${source}${detail}。${use.use.replace(/\s+/gu," ")}`;
 });
}

export function attachResearchEvidence(answer:ResearchContinuityAnswer,evidence:unknown,records:EvidenceRecords,allowClaim=false,allowDocuments=false):ResearchContinuityAnswer{
 const rows=readResearchEvidence(evidence,records,allowClaim?answer.message:undefined);
 if(allowDocuments)for(const {use} of rows){
  if(use.origin.kind!=="web")continue;
  if(use.level!=="locator"||use.witness)invalidResearchEvidence("web-level");
  use.use=webLocatorUse;
 }
 if(!rows.length)return answer;
 const message=checkedResearchMessage([answer.message,"**证据和用途**\n"+formatEvidence(rows).join("\n")]);
 return {...answer,message,researchEvidence:rows.map(row=>row.use)};
}

export function readResearchHandoffV10(value:Record<string,unknown>,records:EvidenceRecords,captureWorkPlan=false,
 retainedFindingIds?:ReadonlySet<string>):ResearchContinuityAnswer{
 return readTypedResearchHandoff(value,records,captureWorkPlan,retainedFindingIds);
}

export function readCompactResearchHandoff(value:Record<string,unknown>,records:EvidenceRecords,retainedFindingIds:ReadonlySet<string>,
 catalogueFacts:CatalogueFacts|undefined,allowDocuments=false):ResearchContinuityAnswer{
 return readTypedResearchHandoff(value,records,true,retainedFindingIds,{catalogueFacts,allowDocuments});
}

function readTypedResearchHandoff(value:Record<string,unknown>,records:EvidenceRecords,captureWorkPlan:boolean,
 retainedFindingIds:ReadonlySet<string>|undefined,compact?:{catalogueFacts:CatalogueFacts|undefined;allowDocuments:boolean}):ResearchContinuityAnswer{
 const step=value.firstAction;
 const fields=["kind","message","researchUpdate","firstAction",...(retainedFindingIds?["retainedFindings"]:[])];
 if(Object.keys(value).some(key=>!fields.includes(key))||
    !researchDecisionText(value.message,48_000)||!researchDecisionObject(step)||
    Object.keys(step).some(key=>!["purpose","work","deliverable","readyWhen","gaps",compact?"sources":"evidence"].includes(key))||
    !researchDecisionText(step.purpose,1200)||!researchDecisionText(step.work,2400)||
    !researchDecisionText(step.deliverable,1600)||!researchDecisionText(step.readyWhen,2400))invalidResearchEvidence("handoff-step");
 const rawGaps=compact&&!Object.hasOwn(step,"gaps")?[]:step.gaps;
 if(!Array.isArray(rawGaps)||rawGaps.length>6||!rawGaps.every(gap=>researchDecisionText(gap,600)))invalidResearchEvidence("handoff-step");
 const invalidMarker=()=>invalidResearchEvidence("handoff-step");
 if(compact){
  for(const text of [value.message,step.purpose,step.work,step.deliverable,step.readyWhen,...rawGaps])
   projectHandoffReferences(text,invalidMarker,invalidMarker);
 }
 const rows=compact?readResearchEvidenceSelections(step.sources,records,value.message,compact.allowDocuments):
  readResearchEvidence(step.evidence,records,retainedFindingIds?value.message:undefined);
 if(compact)for(const {use} of rows)projectHandoffReferences(use.use,invalidMarker,invalidMarker);
 const gaps=rawGaps.map(gap=>gap.trim().replace(/\s+/gu," "));
 const plan={purpose:step.purpose,work:step.work,deliverable:step.deliverable,readyWhen:step.readyWhen,gaps};
 const parts=[value.message];
 if(compact?.catalogueFacts)parts.push("本轮可核目录：[[目录统计]]。");
 parts.push(workPlanHeading.purpose+plan.purpose,workPlanHeading.work+plan.work);
 if(rows.length)parts.push("**证据和用途**\n"+formatEvidence(rows).join("\n"));
 if(gaps.length)parts.push(workPlanHeading.gaps+gaps.map(gap=>"- "+gap).join("\n"));
 parts.push(workPlanHeading.deliverable+plan.deliverable,workPlanHeading.readyWhen+plan.readyWhen);
 const researchUpdate=readResearchUpdate(value.researchUpdate,captureWorkPlan);
 if(retainedFindingIds&&Object.hasOwn(value,"researchUpdate")&&!researchUpdate)invalidResearchEvidence();
 const retainedFindings=retainedFindingIds?readRetainedFindings(value.retainedFindings,retainedFindingIds):undefined;
 return {kind:"answer",message:checkedResearchMessage(parts),...(researchUpdate?{researchUpdate}:{}),
  ...(retainedFindings?{retainedFindings}:{}),...(captureWorkPlan?{researchWorkPlan:plan}:{}),
  ...(rows.length?{researchEvidence:rows.map(row=>row.use)}:{})};
}

function checkedResearchMessage(parts:string[]){
 try{return executorAnswer(parts.join("\n\n")).message;}catch{return invalidResearchEvidence();}
}
