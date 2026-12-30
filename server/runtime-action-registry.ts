import {layoutGuide,separateLayout,rememberLayout} from "./answer-layout";
import {isDeepStrictEqual} from "node:util";
import {candidatePlanAcquisitionCapabilities,candidatePlanCanAcquire,candidatePlanCatalogueFacts,candidatePlanRequestInstructions,isReadinessPreparation,permittedCandidatePlanAcquisition,readinessPlanCatalogueFacts,validateCandidatePlanRequest} from "./research-candidate-route";
import {candidateMaterialPrompt,readCandidateMaterialPlan,readReadinessPreparationPlan} from "./research-candidate-materials";
import {canCheckLinearTarget,blindResearchReviewPrompt,boundFactorCheck,boundMethodAudit,canAcquireAfterFactorCheck,documentEvidenceInstructions,draftReviewInstructions,finalReviewInstructions,independentMechanismReviewPrompt,isResearchAuditRead,ordinaryResearchAuditReadsRemaining,parseResearchReviewOutput,readLabelledResearchAudit,readResearchAnswerReview,readResearchAudit,readUnanchoredMethodAudit,researchReviewStage} from "./research-answer-review";
import {researchCheckInstructions} from "./runtime-research-check";
import {executorAnswer,readProductExecutorDecision} from "./product-executor";
import {verifyClaudeBinary} from "./claude-glm";
import {acceptsRuntimeModel,claudeGlmAdapterId,isClaudeGlmModel,configuredModelFor,loadRuntimeModelCatalog,type ModelRequirements,type RuntimeModel,type RuntimeModelCatalog} from "./runtime-model-catalog";
import {modelCredentialIssue,userModelServiceId} from "../src/domain/user-model-profile";
import {chatExecutorLabels,type ChatExecutorSelection} from "../src/domain/chat-executor-selection";
import {type ChatModel} from "../src/domain/chat-model";
import type {RuntimeExecutorCapabilities,RuntimeExecutorProfile,RuntimeExecutorChoice,RuntimeModelChoice} from "../src/domain/runtime-executor-capabilities";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import {decisionRepairHint} from "./runtime-action-adapter-contract";
import {buildResearchTurn,researchTurnInstructions,type V12Turn} from "./runtime-action-research-turn";
import {checkResearchDecision} from "./runtime-action-research-checks";
import {firstMaterialDecision,catalogueOnly,catalogueAssessment} from "./runtime-action-materials";
import {checkV12Lookup,checkV12Wording,v12CatalogueGuide,v12FinalOnly,v12FinalGuide,v12FocusGuide} from "./runtime-action-v12";
import {compactOrdinaryAnswerEvidenceInstructions} from "./research-handoff-skill";
import type {ExecutorBinding} from "./runtime-action-domain";
import {flashActionCapabilities,runtimeActionFlashExecutor,runtimeActionAdapterRevision,runtimeActionInstructions,runtimeDecisionAuthority,runtimeDecisionCapabilities,RuntimeActionDecisionInvalid,readRuntimeActionDecision} from "./runtime-action-executor";
import {originalResearchEvidenceInstructions,runtimeResearchEvidenceInstructions} from "./runtime-research-evidence-instructions";
import {buildRuntimeActionPublicInput,stringifyIndependentMechanismInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {renderEvidenceHandoff,renderResearchHandoff,researchHandoffInstructions} from "./research-handoff-answer";
import {attachResearchEvidence,compactResearchHandoffSkill,readCompactResearchHandoff,readResearchHandoff,readResearchHandoffV10,researchHandoffSkill,researchHandoffV10Skill,researchHandoffV11Skill,researchHandoffV12Skill,researchHandoffV10Example} from "./research-handoff-skill";
import {auditedMethodRevision,branchResearchRevisions,candidateMaterialRevision,compactResearchHandoffRevision,discoverySourceAuthorityRevision,documentEvidenceRevision,evidenceBoundsRevision,evidenceContinuityRevision,factorCheckRevision,factorResultRevision,groundedFactorRevision,independentMechanismRevision,integratedEvidenceRevision,recoveredEvidenceRevision,researchBlindAuditRevision,researchReviewRevision,researchWorkflowRevision,scientificMethodRevision,supportsAuditedResearchMethod,supportsBlindResearchAudit,supportsBranchResearch,supportsCompactResearchHandoff,supportsDocumentEvidence,supportsEvidenceBounds,supportsEvidenceContinuity,supportsFactorCheck,supportsFactorResult,supportsGroundedFactor,supportsIndependentMechanism,supportsScientificMethodChecks,workPlanResearchRevision} from "./research-summary";
import {readAuditedMethodSources,readMechanismReview,renderAuditedMethod} from "./research-method-audit";
import {readIndependentMechanismCheck,renderIndependentMechanismCheck} from "./research-independent-mechanism";
import {isAdditionalAuditMethod} from "./research-applicability-audit";
import {matchesVersionedProductReading,projectResearchEvidence} from "./research-handoff-evidence";
import {publicResearchLanguage} from "./public-research-language";
import {factorClarificationQuestion,factorRouteCapabilities,groundedFactorName,permittedFactorRouteOperations} from "./research-workflow-route";
import {assertModelContextSafe} from "./model-context-safety";
import {createModelExecutor} from "./executor";
import {authorizedFlashApi} from "./flash-api";
import {runtimeModelCredentialIssue} from "./model-service";
import {TaskConflict} from "./task-store";
import {ModelRequestNotSent} from "./model-request-delivery";
import {AgUiInputError} from "./ag-ui-input";

const inputs:RuntimeExecutorCapabilities["inputs"]=["query","authorized-history","human-answer","selected-scope","case-observation","layer-observation","attachments"];
const flashV4DecisionContract=`
只输出一种决策的 JSON 对象，不能把正文或澄清字段混入 operations。JSON 动作只是交给应用审核的提案，无需调用供应商工具。每项操作放入 operations 数组，每项的 action 必须使用下文所示字段。省略 completion 与 cancelScope 分别默认为 await-result 和 run。仅 find_materials 支持独立完成和取消。目标引用必须逐字取自对应 targets，不能把资料标题、回执 ID 或链接当作 targetRef。
答复区分目录线索、原文节选、实际读据和方法建议。引用历史资料时说明原轮或批次，不能把此前操作算作本轮新取得的证据。材料不足时可用 answer 交付已知事实、缺失字段、可查入口和当前能做的步骤。相同检索已返回无结果或渠道不可用时，不重复相同操作，应说明限制或使用另一个获准来源。公开规范可在获准渠道直接核查，只有缺少不能从授权输入和回执确定且会实质改变任务的条件时才用 clarify。澄清 message 最多 500 字，options 可省略，提供时使用 2 到 4 个各不超过 100 字且不同的字符串。
科学推论要说明证据范围和假设。相关性或聚类结果一致不能单独证明因果或某变量的贡献。方法性的筛选建议不能作为已验证的产品适用门槛。报告实测结论时给出可核的对象、单位、时空范围、版本和缺测情况。`;
const extendedActionGuidance=`
navigate_map 是当前原地球页面的导航提案。仅当用户明确要求移动地图时提出 {capability:"navigate_map",targetRef:"输入targets.navigation中的原身份",place:"用户所指地名或坐标"}。place必须逐字使用该target的place，不得改目标、提供camera或自造经纬度。运行时核对原用户本次明确导航原话作为授权，worker从定位来源解析并等待原页面实际flight回执；读取该回执后再决定交付。导航不采用研究范围，不自动查询或显示目录。若原targets.navigation的arrivalCatalogue存在，只有原到达回执与权威覆盖范围核验保存后，后阶段targets.catalogueQueries才可能出现原到达网格目标；由你另提query_catalogue、读真实目录回执后决定交付或按用户原要求提present_catalogue。收到前不得用旧视野、原选格或假想到达点查询。无法确定目标时clarify。不要把否定、假设、只问解释当作移动许可。
research_web 提议原用户允许的网页取证。仅 targets.webResearch 存在时可用；完成普通公开搜索用 {capability:"research_web",proposal:{mode:"search",query}}，读取指定原网页或PDF用 {capability:"research_web",proposal:{mode:"read",sources:[{url,locators?}]}}，URL 必须取自原目标。等真实原回执并按 stage 区分搜索摘要、网页节选和 PDF 原文；不把线索当已读取。
workspace_collection 在原工作台管理已显示的资料。提案为 {capability:"workspace_collection",proposal:{kind,ids?}}。只用 targets.collections 的 kinds；打开或比较候选时照 candidates 的原顺序按用户编号取 ids；保存（当前资料、勾选、整批）和打开清单、收藏或返回只传原 kind，运行时冻结集合与原版次。等原页面回执再交付。
set_map_control 只接受当前页面的受控图层选项，提案为 {capability:"set_map_control",action:{kind:"set-control",layerId,controlId,valueId,publicationRevision}}。用 targets.mapControls 的原可见控制及发布修订。森林须用确切已发布日期，C40 须用原发布城市 ID；服务端会独立核对发布目录，页面控件状态和实际绘制分别回执。一次只提一项，读实际回执再交付，不宣称只接受配置就已绘制。
read_observation 只读用户附加的原观测文件。action只含capability和targets.observations下发的targetRef；不得自报路径、变量、版本或统计值。附加文件只是读取授权，不是已经读到的数据，必须先提出read_observation并等待原文件真实回执，再决定继续或交付。回执中的netcdf提供原文件变量角色、非缺测UTC时段与掩码计数；未应用QC时不得宣称已通过质量筛选。较早阶段仅保留原引用，需要时可输出read_receipts读取同会话原回执。authorized.selectedContext.observationHistory 是经服务端核对的此前结构化读据，可直接复用并明示此前已保存；不得为复用重读原件。服务端会在读取及模型投递前复核原权限。`;
const originalReceiptExample="若需要原文，输出{\"kind\":\"read_receipts\",\"references\":[{\"phase\":0,\"operationIds\":[\"原operationId\"]}]}。";
const markdownAnswerHeader="Content-Type: text/markdown";
function stripAnswerHeader(message:string){
 const text=message.replace(/^Content-Type: text\/markdown\r?\n\r?\n/u,"").trim();
 if(!text)throw new RuntimeActionDecisionInvalid("执行器未返回正文。","invalid-shape","answer-message");
 return text;
}
const dialogueRevision="flash-structured.v6";
const correctionRevision="flash-structured.v7";
const evidenceRevision="flash-structured.v8";
const handoffRevision="flash-structured.v9";

const decisionFormatRules=`
整份输出使用一个完整 JSON 对象，只选择一种 kind。需要查资料时直接返回获准的 operations，待结果到达再回答。简短追问只写与判断有关的已知和未知；搜集目录后的交接优先列出会改变下一步的数据及入口，需要逐项清单时再列明其余条目。
科学判断要经得起一个反例：同一个现象如果也能由另一种机制产生，写明仍需如何区分。具体算法的工作机制、年份或适用条件要能定位到对应版本的材料。当前证据只支持一般原理时，给出一般判断和下一步可核实的条件。`;
const decisionCorrectionInstructions=`
上一阶段的回复格式未通过校验，该阶段没有受理任何操作。请依据当前问题、有效历史和已有回执重新选择下一步，只输出一个合法 JSON 对象。下面四种格式任选其一；示例文字和引用均应换成当前真实内容。需要实际寻源时提出相应操作，等待真实回执后再下结论。
{"kind":"answer","message":"面向研究者的答复"}
{"kind":"clarify","message":"要比较的是哪两个版本？"}
{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"本轮实际需要的公开材料"}}]}
{"kind":"read_receipts","references":[{"phase":0,"operationIds":["00000000-0000-4000-8000-000000000001"]}]}`;
const handoffCorrectionBase=decisionCorrectionInstructions.replace("下面四种格式任选其一","下面五种格式任选其一");
const handoffCorrectionInstructions=handoffCorrectionBase+
 '\n{"kind":"handoff","message":"按现有证据可开始准备","firstAction":{"sources":[],"work":"向原发布方索取未取得的原表","deliverable":"字段表","readyWhen":"确认所需的单元和年份能对应"}}';
const researchHandoffV10Correction=handoffCorrectionBase+"\n"+researchHandoffV10Example;
const researchDialogueContract=`
请作为持续参与本项研究的同事作答。根据本句要解决的问题选择直接回答、回查资料、比较或交接。用户改了条件时，指出哪项原判断随之改变，沿用仍然成立的约束。用户明确改做另一项研究时，另写新目标的笔记，剔除旧主题的判断；普通插问可以直接作答。authorized.researchMemory 是同分支先前答复的研究笔记，只供理解；给出来源、数字或实测结论仍须核原材料。发现冲突以最新用户更正和实际证据为准。
简短确认先用一两句话直接作答，只补充会改变判断的依据或缺口。比较时围绕用户指定对象和维度；要求交接时归纳可用材料、已排除项及原因、关键缺口和可执行的下一步。把篇幅留给这次的问题。用户可见的正文使用来源名称和可理解的证据，不写执行器协议、内部批次编号或工具名。
普通科研答复输出 JSON {"kind":"answer","message":"面向用户的正文","researchSummary":{"goal":"当前目标","constraints":[],"findings":[],"openQuestions":[]}}。有值得后续沿用或修正的判断时，更新同一研究的完整简短笔记，保留出处名称和证据局限。每一项和目标各不超过 500 UTF-8 字节，每个列表最多 6 项，整份笔记不超过 3600 字节。缺项用空列表。不要把猜测、私人数据、受保护的文件内容、内部标识或权限写成笔记。没有需要继承的研究信息时可省略 researchSummary。message 支持 Markdown，直接写正文，无需 Content-Type 行。JSON 字符串按标准转义。
clarify、operations 和 read_receipts 仍各自使用独立 JSON 对象。clarify 只给 message 和可选的 options。操作只给 operations 数组，内含 action 和可选 completion、cancelScope；仅 find_materials 支持 independent。用获准目标发起动作。回查原回执时将 prior.receiptSummaries.originalReference 中的 phase 与 operationId 配对放入 references 的 phase 和 operationIds。操作或澄清不附研究笔记。`;
const flashActionExamplesAndRules=`
{"kind":"clarify","message":"请问要核对哪一版？","options":["原版","修订版"]}
{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"按用户所限渠道查公开资料"}}]}
{"kind":"read_receipts","references":[{"phase":1,"operationIds":["00000000-0000-4000-8000-000000000001"]}]}
operations 的 action 只取以下字段组合：
- find_materials：{capability,query}。将主题和渠道约束写入 query 字符串，应用按原用户约束核验；不添加 sourcePolicy、sources、targetRef 或其他字段。
- query_catalogue、adopt_research_range、clear_research_range、present_catalogue、read_observation：{capability,targetRef}，不附完整目标对象。
- navigate_map：{capability,targetRef,place}，place 是对应目标中给出的字符串。
- research_web：{capability,proposal}。proposal 只能是 {mode:"search",query} 或 {mode:"read",sources}。sources 是 1 到 3 个来源，元素只能有 url 和可选 locators。locators 是 1 到 4 个 {kind,value}，kind 取 section、table、figure、page、equation，value 为字符串。
- workspace_collection：{capability,proposal}。打开候选用 {kind:"open-candidate",ids}，ids 含一个候选 ID；对比用 {kind:"compare-candidates",ids}，ids 含 2 到 6 个不同 ID；其余目标只用 {kind}。
- set_map_control：{capability,action}。内层 action 为 {kind:"set-control",layerId,controlId,valueId}，目标有发布修订时还须传 publicationRevision。
答复区分目录线索、原文节选、实际读据和方法建议。引用历史资料时说明原轮或批次，不能把此前操作算作本轮新取得的证据。材料不足时可用 answer 交付已知事实、缺失字段、可查入口和当前能做的步骤。相同检索已返回无结果或渠道不可用时，不重复相同操作，应说明限制或使用另一个获准来源。公开规范可在获准渠道直接核查，只有缺少不能从授权输入和回执确定且会实质改变任务的条件时才用 clarify。澄清 message 最多 500 字，options 可省略，提供时使用 2 到 4 个各不超过 100 字且不同的字符串。
科学推论要说明证据范围和假设。相关性或聚类结果一致不能单独证明因果或某变量的贡献。方法性的筛选建议不能作为已验证的产品适用门槛。报告实测结论时给出可核的对象、单位、时空范围、版本和缺测情况。`;
const flashV5DecisionContract=`
交付普通科研答复时，第一行原样输出 Content-Type: text/markdown，接着一个空行，然后直接写 Markdown 正文。正文最长 48000 UTF-8 字节。不要将正文放进代码围栏或 JSON 字符串；公式、引号与换行按 Markdown 原样书写。此形式只展示文字，绝不申请资料、操作或授权。
需要应用实际执行动作、打开澄清卡或读原回执时，整份响应只输出一个 JSON 对象，不能带上面用于正文的标记。合法的既有 JSON answer 也受支持。JSON 字段按 kind 选一组：
- answer：必填 kind 和非空字符串 message。正文、分节、局限、出处和后续建议都写进 message，不添加其他 JSON 字段。message 最多 48000 UTF-8 字节。
- clarify：必填 kind 和非空字符串 message。只有 options 可选，省略时无需占位。不提供原生工具字段或选项 ID。
- operations：必填 kind 和非空 operations 数组。每项只写 action 以及可省略的 completion、cancelScope。action 只用下文所示字段，find_materials 的 query 为最多 1200 字符的非空字符串。省略 completion 与 cancelScope 分别默认为 await-result 和 run。仅 find_materials 支持独立完成和取消。目标引用逐字取自对应 targets。没有该目标时不得提该动作。
- read_receipts：只有 prior 的 receiptSummaries 中有需要读回的 originalReference 时才选。每项只写 phase 和 operationIds，把 originalReference.phase 与同一条引用的 operationId 原样对应。phase 是保存完整回执的输入阶段，不能用 decisionSummary 提议操作的阶段，也不能引用当前或未来阶段。
JSON 动作由应用审核，无需调用供应商工具。提出动作或读回时不附答复或澄清字段。
完整格式示例（示意值按实际输入替换）：
{"kind":"answer","message":"正文、出处与局限。"}`+flashActionExamplesAndRules;
const methodPlanningInstructions=flashActionExamplesAndRules.replace("材料不足时可用 answer 交付已知事实、缺失字段、可查入口和当前能做的步骤。","")+
 extendedActionGuidance+"\n只有当前还需要且已授权的取材或澄清才提交对应 JSON 决定。现有回执足以核对或可界定缺口时，直接提交方法简报。";
function omitNewDocumentMetadata(key:string,value:unknown){
 if(key==="sourceDocumentTitle"||
    key==="sourceRevision"&&value&&typeof value==="object"&&"basis" in value&&value.basis==="original-html-metadata")return;
 return value;
}
export const runtimeActionRegistrySchema="ALTER TABLE runtime_action_calls ADD COLUMN IF NOT EXISTS metadata jsonb;";
export function flashRuntimeActionAdapters(transport?:typeof import("node:https").request,catalog=loadRuntimeModelCatalog(),reviewEnabled=process.env.ONEEARTH_R2_REVIEW_ENABLED==="true",blindAuditEnabled=process.env.ONEEARTH_R2_BLIND_AUDIT_ENABLED==="true",compactHandoffEnabled=process.env.ONEEARTH_R2_COMPACT_HANDOFF_ENABLED==="true",auditedMethodEnabled=process.env.ONEEARTH_R2_AUDITED_METHOD_ENABLED==="true",factorCheckEnabled=process.env.ONEEARTH_R2_FACTOR_CHECK_ENABLED==="true",evidenceBoundsEnabled=process.env.ONEEARTH_R2_EVIDENCE_BOUNDS_ENABLED==="true",factorRouteEnabled=process.env.ONEEARTH_R2_FACTOR_ROUTE_ENABLED==="true",factorResultEnabled=process.env.ONEEARTH_R2_FACTOR_RESULT_ENABLED==="true",groundedFactorEnabled=process.env.ONEEARTH_R2_GROUNDED_FACTOR_ENABLED==="true",documentEvidenceEnabled=process.env.ONEEARTH_R2_DOCUMENT_EVIDENCE_ENABLED==="true",integratedEvidenceEnabled=process.env.ONEEARTH_R2_INTEGRATED_EVIDENCE_ENABLED==="true",recoveredEvidenceEnabled=process.env.ONEEARTH_R2_RECOVERED_EVIDENCE_ENABLED==="true",candidateMaterialEnabled=process.env.ONEEARTH_R2_CANDIDATE_MATERIAL_ENABLED==="true",discoverySourceAuthorityEnabled=process.env.ONEEARTH_R2_DISCOVERY_SOURCE_AUTHORITY_ENABLED==="true",scientificMethodEnabled=process.env.ONEEARTH_R2_SCIENTIFIC_METHOD_ENABLED==="true",independentMechanismEnabled=process.env.ONEEARTH_R2_INDEPENDENT_MECHANISM_ENABLED==="true"):RuntimeActionAdapter[]{
 const currentFlashRevision=independentMechanismEnabled?independentMechanismRevision:scientificMethodEnabled?scientificMethodRevision:discoverySourceAuthorityEnabled?discoverySourceAuthorityRevision:candidateMaterialEnabled?candidateMaterialRevision:recoveredEvidenceEnabled?recoveredEvidenceRevision:groundedFactorEnabled?groundedFactorRevision:
  integratedEvidenceEnabled?integratedEvidenceRevision:factorResultEnabled?factorResultRevision:documentEvidenceEnabled?documentEvidenceRevision:
  factorRouteEnabled?researchWorkflowRevision:evidenceBoundsEnabled?evidenceBoundsRevision:factorCheckEnabled?factorCheckRevision:auditedMethodEnabled?auditedMethodRevision:compactHandoffEnabled?compactResearchHandoffRevision:
  blindAuditEnabled?researchBlindAuditRevision:reviewEnabled?researchReviewRevision:evidenceContinuityRevision;
 const old=runtimeActionFlashExecutor(transport),model=createModelExecutor(undefined,transport);
 const capabilities=(revision:string):RuntimeExecutorCapabilities=>({identity:{id:"flash-structured",revision},executor:"codex",transport:"flash-structured",actions:flashActionCapabilities(["flash-structured.v4","flash-structured.v5",dialogueRevision,correctionRevision,evidenceRevision,handoffRevision,...branchResearchRevisions].includes(revision)),inputs,tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1});
 const available=()=>({available:true});
 // Both transports render and validate the same frozen research protocol.
 // Adapter identity and transport remain separate from its decision revision.
 const structured=(revision:string,glm=false):RuntimeActionAdapter=>{
  const requires:ModelRequirements=glm?{protocol:"messages",capability:"structured-text",claudeGlm:true}:
    {protocol:"responses",capability:"structured-text"};
  const acceptsGlm=(choice:ChatModel)=>choice.adapterId===claudeGlmAdapterId&&choice.modelServiceId==="zhipu"&&
    choice.model==="glm-5.4"&&choice.executor==="claude"&&choice.provider==="native"&&choice.endpoint===undefined;
  const executorId=glm?"claude":"oneearth";
  const lookup=(choice:ChatModel)=>configuredModelFor(catalog,executorId,choice);
  const bindingMetadata=(choice:ChatModel):Record<string,string>=>{
   if(!glm&&!choice.modelServiceId)return {model:"deepseek-flash",providerMode:"structured-responses"};
   const target=lookup(choice);
   if((glm&&!acceptsGlm(choice))||!target||!acceptsRuntimeModel(requires,target))
    throw new AgUiInputError("原模型配置不可用。",409,"EXECUTOR_MODEL_BINDING_CHANGED");
   return {model:target.modelId,modelServiceId:target.modelServiceId,modelRevision:target.revision,
    ...(glm?{providerMode:"claude-code-messages",executorVersion:"2.1.232",effort:"xhigh"}:{providerMode:"structured-responses"})};
  };
  const identity={id:glm?claudeGlmAdapterId:"flash-structured",revision};
  return {capabilities:glm?{...capabilities(revision),identity,executor:"claude",transport:"claude-stream-json",
     stop:"local-process-group",usage:"cli-observed"}:capabilities(revision),
   ...(glm||revision===currentFlashRevision?{selection:{executorId,requires}}:{}),
   accepts:glm?acceptsGlm:(choice:ChatModel)=>revision===currentFlashRevision&&(choice.modelServiceId?
      choice.executor==="codex"&&choice.adapterId==="flash-structured"&&choice.endpoint===undefined:authorizedFlashApi(choice)),
   available:glm?()=>verifyClaudeBinary()?{available:true}:{available:false,reason:"Claude Code 运行环境未就绪。"}:available,
   bindingMetadata,async decide(input:RuntimeActionAdapterInput,signal){
   if(glm&&(input.binding.adapter.kind!=="claude"||input.binding.adapter.id!==identity.id||
     input.binding.adapter.revision!==identity.revision||!isDeepStrictEqual(input.binding.adapter.metadata,bindingMetadata(input.binding.config))))
    throw new TaskConflict("Claude Code 的模型、执行器或版本与原任务不符。");
   const research=supportsBranchResearch(revision),continuity=supportsEvidenceContinuity(revision);
   const compactHandoff=supportsCompactResearchHandoff(revision),auditedMethod=supportsAuditedResearchMethod(revision);
   const documents=supportsDocumentEvidence(revision);
   const workPlan=continuity||revision===workPlanResearchRevision;
   const handoff=research||revision===handoffRevision;
   const grounded=handoff||revision===evidenceRevision;
   const render=handoff?renderEvidenceHandoff:renderResearchHandoff;
   const correctable=grounded||revision===correctionRevision;
   const dialogue=correctable||revision===dialogueRevision;
   const modern=dialogue||revision==="flash-structured.v5";
   const extended=modern||revision==="flash-structured.v4";
   const instructions=modern ? runtimeDecisionAuthority+"\n"+runtimeDecisionCapabilities : runtimeActionInstructions;
   const decisionContract=research?flashActionExamplesAndRules:dialogue ? researchDialogueContract+"\n可用动作的格式示例："+flashActionExamplesAndRules : modern ? flashV5DecisionContract : flashV4DecisionContract;
   const researchInstructions=modern ? runtimeResearchEvidenceInstructions : originalResearchEvidenceInstructions;
   const receiptRequest=modern ? "如需原文，从 prior 中对应 receiptSummaries.originalReference 复制保存阶段和操作编号，输出 read_receipts。" : originalReceiptExample;
   const handoffSkill=compactHandoff?compactResearchHandoffSkill:continuity?researchHandoffV12Skill:workPlan?researchHandoffV11Skill:research?researchHandoffV10Skill:handoff?researchHandoffSkill:"";
   let prompt:string,publicInput:RuntimeActionPublicInput,evidence:ReturnType<typeof projectResearchEvidence>|undefined;
   let researchTurn:V12Turn|undefined;
   let finalOnly=false;
   const reviewStage=researchReviewStage(input);
   const sealed=auditedMethod?boundMethodAudit(input):undefined;
   const independentMethod=reviewStage==="review"&&supportsIndependentMechanism(revision)&&sealed?.brief.method.kind==="mechanism_applicability";
   const readiness=reviewStage==="audit"&&isReadinessPreparation(input);
   const candidateFacts=reviewStage==="audit"?(readiness?readinessPlanCatalogueFacts(input):candidatePlanCatalogueFacts(input)):undefined;
   const candidateDelivery=readiness||!!candidateFacts;
   const candidateOptions={contextualItems:supportsScientificMethodChecks(revision)};
   const candidateCanAcquire=!readiness&&!!candidateFacts&&candidatePlanCanAcquire(input);
   const blindStage=supportsBlindResearchAudit(revision)&&(reviewStage==="audit"||reviewStage==="review")?reviewStage:undefined;
   const methodPlanning=auditedMethod&&blindStage==="audit"&&!boundFactorCheck(input);
   const canAcquireFactorEvidence=canAcquireAfterFactorCheck(input);
   const routedFactor=input.binding.researchWorkflow==="factor-transform-required";
   const originalQuestion=input.context.body?.query??"";
   const factorClarification=()=>{
    const decision=readProductExecutorDecision(JSON.stringify({kind:"clarify",message:factorClarificationQuestion(originalQuestion)}));
    if(decision.kind!=="clarify")throw new TaskConflict("无法建立单因素澄清。");
    return decision;
   };
   const factorAllowed=methodPlanning&&supportsFactorCheck(revision),boundedEvidence=supportsEvidenceBounds(revision);
   const reviewInstructions=reviewStage==="review"?finalReviewInstructions:reviewStage==="draft"?draftReviewInstructions:"";
   try{
    publicInput=buildRuntimeActionPublicInput(input,reviewStage==="audit",independentMethod);
    if(revision===evidenceContinuityRevision){
     researchTurn=buildResearchTurn(publicInput,input.context);
     if(catalogueOnly(publicInput.query??"")){
      publicInput.capabilities=publicInput.capabilities.filter(c=>c!=="research_web");
      delete publicInput.targets.webResearch;
     }
     if(!Object.keys(publicInput.targets.catalogueQueries).length)
      publicInput.capabilities=publicInput.capabilities.filter(c=>c!=="query_catalogue");
    }
    if(candidateDelivery){
     publicInput.capabilities=candidateCanAcquire?publicInput.capabilities.filter(capability=>
      candidatePlanAcquisitionCapabilities.some(allowed=>capability===allowed)):[];
    }else if(blindStage&&!methodPlanning&&!canAcquireFactorEvidence)publicInput.capabilities=[];
    else if(routedFactor)publicInput.capabilities=publicInput.capabilities.filter(capability=>factorRouteCapabilities.includes(capability));
    if(research)evidence=projectResearchEvidence(publicInput,documents);
    finalOnly=!!researchTurn&&v12FinalOnly(input,publicInput,researchTurn);
    const correctionInstructions=compactHandoff?"\n上一阶段的回复格式未通过校验。请依据当前回执和下文对应格式重新提交一个 JSON 对象。\n":
     research?researchHandoffV10Correction:handoff?handoffCorrectionInstructions:decisionCorrectionInstructions;
    const currentRules=correctable?decisionFormatRules+(input.decisionCorrection?correctionInstructions:""):"";
    // When evaluating a bound set, do not mix the archive of every other
    // batch into the writer's source choices. Keep the full, original public
    // input for validation. No rows, receipts or grants are created here.
    const boundedAssessment=finalOnly && researchTurn?.mode==="existing" && !publicInput.humanAnswer;
    const assessCatalogue=finalOnly && researchTurn?.mode==="open" && catalogueAssessment(publicInput.query??"") &&
      !publicInput.humanAnswer && publicInput.receipts.some(r=>r.capability==="find_materials" && r.status==="complete" &&
        r.result?.receiptVersion===1 && r.result.items.length>0);
    const currentRefs=new Set(researchTurn?.candidates.map(row=>row.ref));
    const selectedEntries=(boundedAssessment||assessCatalogue) ? publicInput.catalogueFacts?.entries.filter(row=>currentRefs.has(row.ref)) : undefined;
    const serialized=(boundedAssessment||assessCatalogue)?JSON.stringify({
      query:publicInput.query,session:publicInput.session,phase:publicInput.phase,
      capabilities:[],targets:{},prior:[],receipts:[],
      researchTurn,
      materials:selectedEntries?.map(({ref,title,source,catalogueVersion,resourceType,reportedYears})=>
        ({ref,title,source,catalogueVersion,resourceType,reportedYears}))
    },omitNewDocumentMetadata):finalOnly?JSON.stringify({...publicInput,capabilities:[],targets:{},prior:[],
     researchEvidence:evidence?.prompt,researchTurn},omitNewDocumentMetadata):
     independentMethod?stringifyIndependentMechanismInput(publicInput,evidence?.prompt):
     JSON.stringify(evidence?{...publicInput,researchEvidence:evidence.prompt,...(researchTurn?{researchTurn}:{})}:publicInput,documents?undefined:omitNewDocumentMetadata);
    if(evidence)assertModelContextSafe(serialized);
    const phaseInstructions=candidateDelivery?runtimeDecisionAuthority+
     "\n请直接输出一个完整的 candidate_material_plan JSON 对象。若本轮明确问交接优先项且要复跑旧分析，优先申请原输入或原设置。"+candidateMaterialPrompt(readiness,candidateOptions)+
     (candidateCanAcquire&&publicInput.capabilities.includes("find_materials")?
      '\n已有目录若不足以回应本次明确的新取材要求，可先提出一次须等待回执的操作。{"kind":"operations","operations":[{"action":{"capability":"find_materials","query":"本轮仍未定位的资料"}}]}':"")+candidatePlanRequestInstructions(originalQuestion)+
     (input.decisionCorrection?"\n上一份资料决定未通过格式校验。请按当前可用选项提交一个 JSON 对象。":""):blindStage?runtimeDecisionAuthority+(methodPlanning&&!routedFactor?"\n"+runtimeDecisionCapabilities+methodPlanningInstructions:"")+
     (independentMethod?independentMechanismReviewPrompt(!!input.decisionCorrection):blindResearchReviewPrompt(blindStage,input)):
     instructions+(extended?decisionContract+researchInstructions+extendedActionGuidance:"")+currentRules+(grounded&&!compactHandoff?researchHandoffInstructions:"")+handoffSkill+(continuity?researchCheckInstructions:"")+
     (documents?documentEvidenceInstructions:"")+"\nauthorized.selectedContext是原输入；authorized.researchState是按已核业务回执得到的当前阶段研究状态。较早阶段仅提供服务端核对摘要与原引用。"+receiptRequest+
     "这是同会话内部只读读取，不创建业务操作；读取后下一阶段的requestedReceipts提供原回执。不得编造原引用。"+reviewInstructions;
    const fix=decisionRepairHint(input.decisionCorrection?.repair);
    // The current document protocol does not accept observed web evidence on
    // plain answers. Older adapters still use their original witness grammar.
    const rules=documents?phaseInstructions.replace(compactOrdinaryAnswerEvidenceInstructions.trim(),
     '普通 answer 只需 kind、message。可选 evidence 最多六项。网页仅用 {ref,use,level:"locator"}，不得附原句或 claim。观测实读用 {ref,use,level:"observed",witness:{field,value}}。引用网页原句须按下文的交接规则。'):phaseInstructions;
    const concise=documents&&!blindStage&&!candidateDelivery?rules.split("\n").filter(line=>
     !["navigate_map","workspace_collection","set_map_control","read_observation"].some(name=>
      line.startsWith(name+" ")&&!publicInput.capabilities.some(capability=>capability===name))).join("\n"):rules;
    const classicWeb=revision==="flash-structured.v12"&&!!publicInput.targets.webResearch;
    const webGuide=(classicWeb||documents)&&publicInput.targets.webResearch&&!blindStage&&!candidateDelivery?
     "\n同一检索已有回执时，优先复用。已有原文就回答能核实的部分，指出缺件；只为具体缺口检索新词。无须抄写整段回执。":"";
    const sentenceGuide=documents&&evidence?.prompt.some(entry=>entry.sentences?.length)&&reviewStage==="review"?
     "\n本轮有可核原句。引用网页或 PDF 时优先选 sources 中的 {ref,sentenceId}，两个值取自同一 researchEvidence 条目，不得改写或跨来源拼接。":"";
    const classicGuide=classicWeb?
     "\n已授权的普通网页事实核对优先用一组精准检索词，再合并读取一至两个权威来源。证据已够时立即提交简明 answer，不为补齐超时来源重复调用。仅缺少部分依据时说明具体缺口，不强行生成研究交接计划。"+
     (evidence?.prompt.some(entry=>entry.sentences?.length)?
      '\n本轮网页实读可选原句。answer.evidence 或步骤 evidence 每条格式 {"ref":"同条编号","use":"用途","level":"observed","witness":{"sentenceId":"复制本条 sentences 中的 sentenceId"}}。不填 quote 或 locator，系统按本轮原文还原。不要把不支持结论的原句列为依据。':
      "\n无匹配原句时可仅列入口，限于可核对的事实，说明没有读到的内容。"):"";
    const instructionsForTurn=assessCatalogue?runtimeDecisionAuthority+
     "\n回答研究者的当前问题。只输出一个 JSON 对象，格式为 {\"kind\":\"answer\",\"message\":\"直接回答，说明用途、限制与缺口\"}。不要再发操作、交接步骤或自行绘制表格。有本轮候选时按下方编排约定附加展示建议。"+
     "研究者需要什么数据、能解决什么问题？结合用户原话、区域和纠正，直接判断当前资料可支持的研究与关键缺口。具体产品仅使用 materials 中的登记名称及 literature 中的 reportedProduct。根据需要提到少量具体名称和数据 DOI，指出哪个观测类型匹配当前需求。其他仪器和全球原始观测不得冒充局地速率产品。"+
     "界面会按真实回执另列获取路径、许可、文件状态。你的正文只评价科学适用性，不重复提问、不使用下载状态词、不揣测账户或文件权限。只看目录与论文用法不能声称读取原件或核定有效覆盖。用户问公开获取时，明确指出哪些条目有发布入口，区分仅有论文线索的项目。"+
     "优先五句话内答复，不输出内部编号。不得把未命中推为全球不存在。"+
     (input.decisionCorrection?"上次对资料的表述未通过核验。仅用简短研究建议，不附其他字段，勿再陈述权限结论。":""):
     boundedAssessment?runtimeDecisionAuthority+
     "\n只评价用户当前选定或沿用的这批材料。只输出一个 JSON 对象，格式为 {\"kind\":\"answer\",\"message\":\"简短答复\"}。不可执行操作。"+
     "先直接判断证据是否足够。结合原问题、已确认的区域、用户纠正和当前批次，按可回答的部分、不能判断的部分和缺少的关键条件组织，不超过五句话。"+
     "只讨论 materials 中的登记对象和 literature 中的论文使用线索，不重列产品清单。请用观测类型说明约束和缺口，不输出链接、编号、表格或目录统计。"+
     "不得增加表外产品。不得声称原文件已下载或样本已核实，不给未经验证的科研结论。材料分栏中某类为空，不说明原研究没有候选。若只有论文使用线索，仍要基于线索说明可检验的问题，并说明还缺哪些文件和研究范围证据。不要显示任何字段名、内部编号或断言原研究无资料。"+
     (input.decisionCorrection?"上次答复未通过核验。请去掉所有越界条目和未经证实的断言，保留事实范围。":""):
     finalOnly?runtimeDecisionAuthority+"\n"+
     (input.decisionCorrection?"上一阶段的回复格式未通过校验。":"")+v12FinalGuide(input.decisionCorrection?.repair,
     !!evidence?.prompt.some(entry=>entry.sentences?.length),researchTurn):
     concise+webGuide+sentenceGuide+classicGuide+(researchTurn?researchTurnInstructions+"\n"+v12FocusGuide+"\n"+v12CatalogueGuide(publicInput):"")+
     (fix?"\n本次仅有一次修正。"+fix+" 保持当前阶段要求，删除无依据的结论和无关可选字段，不得自行补写来源或定位。":"");
    prompt=instructionsForTurn+(researchTurn&&(!input.decisionCorrection||input.decisionCorrection.reason==="invalid-json")?layoutGuide:"")+
     "\nONEEARTH_EXECUTOR_INPUT\n"+serialized;
   }
   catch{throw new ModelRequestNotSent("input","runtime-action-public-input");}
   const config=input.binding.config,target=config.modelServiceId?lookup(config):undefined;
   if(config.modelServiceId&&(!target||target.revision!==input.binding.adapter.metadata?.modelRevision||!acceptsRuntimeModel(requires,target)))
    throw new TaskConflict("原模型配置已变更。");
   const {sessionId,budgetOwnerId}=input.binding;
   if(researchTurn){
    signal.throwIfAborted();
    const first=firstMaterialDecision(input,researchTurn);
    if(first)return {decision:first};
   }
   const deliveredText=await model(config,prompt,signal,{...(target?{directModel:target}:{}),outputSchema:{type:"object",description:blindStage?"OneEarth 本阶段科研复核 JSON 决定":"OneEarth动作或原回执读取JSON决策"},...(!glm?{directFlash:true}:{}),singleRequest:true,
    directActionPhase:{sessionId,phase:input.phase,budgetOwnerId}});
   const {raw,layout}=researchTurn?separateLayout(deliveredText):{raw:deliveredText,layout:undefined};
   if(candidateDelivery){
    const candidateMaterialPlan=parseResearchReviewOutput(raw);
    if(candidateMaterialPlan===undefined)throw new RuntimeActionDecisionInvalid("资料清单必须是一个结构化决定。","invalid-json");
    if(candidateCanAcquire&&candidateMaterialPlan&&typeof candidateMaterialPlan==="object"&&
       "kind" in candidateMaterialPlan&&candidateMaterialPlan.kind==="operations"){
     const acquisition=readRuntimeActionDecision(raw,true,extended);
     if(acquisition.kind==="operations"&&permittedCandidatePlanAcquisition(acquisition)&&acquisition.operations.every(operation=>
      publicInput.capabilities.includes(operation.action.capability)))return {decision:acquisition};
     throw new RuntimeActionDecisionInvalid("附加资料须由获准的目录服务读取并等待实际回执。","invalid-shape","operation-entry");
    }
    validateCandidatePlanRequest(originalQuestion,candidateMaterialPlan);
    const decision=readiness?readReadinessPreparationPlan(candidateMaterialPlan,candidateFacts,candidateOptions):readCandidateMaterialPlan(candidateMaterialPlan,candidateFacts,candidateOptions);
    return {decision,candidateMaterialPlan};
   }
   if(modern&&!continuity){
    const separator=raw.startsWith(markdownAnswerHeader+"\r\n\r\n") ? "\r\n\r\n" : "\n\n";
    const prefix=markdownAnswerHeader+separator;
    if(raw.startsWith(prefix)){
     try{
      const answer=executorAnswer(dialogue?stripAnswerHeader(raw.slice(prefix.length)):raw.slice(prefix.length));
      return {decision:grounded?render(answer,publicInput.catalogueFacts):answer};
     }
     catch{throw new RuntimeActionDecisionInvalid("执行器返回的正文为空或超出限制。","invalid-shape","answer-message");}
    }
   }
   const retainedFindingIds=continuity?new Set((publicInput.authorized?.researchContext?.items??[])
    .filter(item=>item.status==="active"&&item.category!=="open-question"&&item.text)
    .map(item=>item.id)):undefined;
   const evidenceRecords=evidence?.records;
   const researchDecision=evidenceRecords?{
    allowResearchUpdate:true,allowAnchorOnlyResearchUpdate:workPlan,retainedFindingIds,
    readAnswerEvidence:(answer:Parameters<typeof attachResearchEvidence>[0],value:unknown)=>attachResearchEvidence(answer,value,evidenceRecords,continuity,documents),
    readHandoff:(value:Record<string,unknown>)=>compactHandoff?
     readCompactResearchHandoff(value,evidenceRecords,retainedFindingIds??new Set(),publicInput.catalogueFacts,documents):
     readResearchHandoffV10(value,evidenceRecords,workPlan,retainedFindingIds),
   }:undefined;
   if(reviewStage==="audit"){
    const framedAudit=auditedMethod?readUnanchoredMethodAudit(raw,input):compactHandoff?readLabelledResearchAudit(raw):undefined;
    if(framedAudit)return {decision:framedAudit};
    const value=parseResearchReviewOutput(raw);
    if(value===undefined&&!compactHandoff)throw new RuntimeActionDecisionInvalid("科研核查结果必须是 JSON。","invalid-json");
    const audit=compactHandoff?undefined:readResearchAudit(value);
    if(audit)return {decision:audit};
    if(routedFactor&&methodPlanning&&value&&typeof value==="object"&&"kind" in value&&value.kind==="clarify_factor_transform"&&Object.keys(value).length===1)
     return {decision:factorClarification(),...(supportsGroundedFactor(revision)?{factorClarification:"requested" as const}:{})};
    if(routedFactor&&methodPlanning&&value&&typeof value==="object"&&"kind" in value&&isResearchAuditRead(value.kind)&&
       value.kind!=="check_factor_transform"&&ordinaryResearchAuditReadsRemaining(input)===0)
     throw new RuntimeActionDecisionInvalid("请保留原核对额度用于当前必需的单因素工具。","invalid-shape","decision-kind");
    if(!value||typeof value!=="object"||!("kind" in value)||
       !isResearchAuditRead(value.kind)&&!((methodPlanning||canAcquireFactorEvidence)&&value.kind==="operations"||methodPlanning&&!routedFactor&&value.kind==="clarify"))
     throw new RuntimeActionDecisionInvalid("科研核查必须提交独立检查记录或提出只读核对。","invalid-shape","decision-kind");
   }
   const reviewed=reviewStage==="review"?readResearchAnswerReview(raw,!!sealed,independentMethod):undefined;
   if(reviewStage==="review"&&!reviewed)throw new RuntimeActionDecisionInvalid("复核结果必须包含本轮复核记录及结构化终稿。","invalid-shape","answer-fields");
   const method=sealed?.brief.method;
   let decision;
   if(independentMethod&&reviewed?.review&&evidenceRecords){
    const {check,...selection}=JSON.parse(reviewed.raw) as Record<string,unknown>;
    const independent=typeof check==="string"?readIndependentMechanismCheck(check):undefined;
    if(!independent)throw new RuntimeActionDecisionInvalid("独立机制核对缺少条件对照或可查的继续步骤。","invalid-shape","answer-fields");
    const sources=readAuditedMethodSources({...selection,kind:"audited_method"},"M1",undefined,false,documents);
    decision=readCompactResearchHandoff({kind:"handoff",message:publicResearchLanguage(renderIndependentMechanismCheck(independent)),
     firstAction:{purpose:"核验目标量可识别的条件及原件适用范围",work:publicResearchLanguage(independent.work),
      deliverable:publicResearchLanguage(independent.deliverable),
      readyWhen:"取得与目标量、对象和版本对应的原件及验证记录，逐项核验条件与适用范围后再使用该实证结论。",sources}},
     evidenceRecords,retainedFindingIds??new Set(),publicInput.catalogueFacts,documents);
   }else if(sealed&&reviewed?.review&&evidenceRecords&&(method?.kind==="intervention"||method?.kind==="limited_delivery"||isAdditionalAuditMethod(method))){
    const matchesProduct=boundedEvidence&&!documents?(ref:string,product:unknown)=>matchesVersionedProductReading(evidenceRecords,ref,product):undefined;
    const parsed=JSON.parse(reviewed.raw);
    const written=supportsScientificMethodChecks(revision)&&method.kind==="mechanism_applicability"?
     readMechanismReview(parsed,method,reviewed.review.method==="revised"):{sourceSelection:parsed,method};
    const sources=readAuditedMethodSources(written.sourceSelection,method.kind==="limited_delivery"?"L1":"M1",matchesProduct,
     boundedEvidence&&!documents&&method.kind==="mechanism_applicability",documents);
    const renderText=boundedEvidence?publicResearchLanguage:(text:string)=>text;
    // Only model-authored text is translated here. Compact assembly adds
    // original receipt witnesses and citations after these replacements.
    const message=renderText(renderAuditedMethod(written.method,sealed.brief.target,sealed.brief.evidence.limits,
     sources.some(source=>Object.hasOwn(source,"witness")&&!Object.hasOwn(source,"document"))));
    decision=readCompactResearchHandoff({kind:"handoff",message,firstAction:{
     purpose:"核验所选资料或条件能否支持当前任务",
     work:renderText(method.plan.work),deliverable:renderText(method.plan.deliverable),readyWhen:renderText(method.plan.readyWhen),sources,
    }},evidenceRecords,retainedFindingIds??new Set(),publicInput.catalogueFacts,documents);
   }else decision=readRuntimeActionDecision(reviewed?.raw??raw,true,extended,{allowResearchChecks:continuity,allowFactorTransform:factorAllowed,
    allowFactorDelivery:routedFactor&&supportsFactorResult(revision),allowLinearTarget:!candidateDelivery&&canCheckLinearTarget(input),allowResearchSummary:dialogue&&!research,
    ...(researchDecision??(handoff?{readHandoff:value=>readResearchHandoff(value,publicInput.catalogueFacts)}:{}))});
   if(routedFactor&&decision.kind==="check_factor_transform"&&!groundedFactorName(decision.factor,originalQuestion,input.humanAnswer))
    return {decision:factorClarification(),...(supportsGroundedFactor(revision)?{factorClarification:"unbound-factor" as const}:{})};
   if(routedFactor&&decision.kind==="operations"&&!permittedFactorRouteOperations(decision))
    throw new RuntimeActionDecisionInvalid("单因素核查仅能等待已获准的资料回执。","invalid-shape","operation-entry");
   if(researchTurn){
    checkV12Lookup(decision,publicInput,researchTurn,finalOnly);
    checkResearchDecision(decision,researchTurn,publicInput,raw);
   }
   if(dialogue&&decision.kind==="answer"){
    decision.message=stripAnswerHeader(decision.message);
    if(grounded){
     const rendered=render(decision,publicInput.catalogueFacts);
     if(researchTurn)checkV12Wording(rendered.message,catalogueOnly(publicInput.query??""));
     if(reviewed?.review)rendered.researchReview=reviewed.review;
     rememberLayout(rendered,layout);
     return {decision:rendered};
    }
   }
   if(decision.kind==="answer")rememberLayout(decision,layout);
   return {decision};
  }};
 };
 return [...(catalog.models.some(isClaudeGlmModel)?[structured(evidenceContinuityRevision,true)]:[]),
  {capabilities:capabilities(runtimeActionAdapterRevision),accepts:()=>false,available,async decide(input,signal){return {decision:await old.decide(input.binding,input.context,input.phase,input.receipts,input.prior,signal,input.humanAnswer)};}},
  ...["flash-structured.v3","flash-structured.v4","flash-structured.v5",dialogueRevision,correctionRevision,evidenceRevision,handoffRevision,...branchResearchRevisions].map(revision=>structured(revision))];
}
export function createRuntimeActionRegistry(adapters:RuntimeActionAdapter[],catalog:RuntimeModelCatalog=loadRuntimeModelCatalog()){
 const keys=new Set<string>();for(const adapter of adapters){const key=adapter.capabilities.identity.id+":"+adapter.capabilities.identity.revision;if(keys.has(key))throw Error("Duplicate runtime adapter revision.");keys.add(key);}
 const resolve=(binding:ExecutorBinding)=>adapters.find(a=>a.capabilities.identity.revision===binding.adapter.revision&&a.capabilities.identity.id===(binding.adapter.id??(binding.adapter.revision===runtimeActionAdapterRevision?"flash-structured":undefined)));
 const selectable=adapters.filter(adapter=>adapter.selection!==undefined);
 function unsupported(){
  return new AgUiInputError("所选执行器与模型的协议或能力不兼容。",422,"EXECUTOR_COMBINATION_UNSUPPORTED");
 }
 function availability(adapter:RuntimeActionAdapter,target?:RuntimeModel,legacyConfig?:ChatModel){
  const executor=adapter.available(target);
  if(!executor.available)return executor;
  if(adapter.selection?.executorId==="oneearth"&&legacyConfig&&authorizedFlashApi(legacyConfig)){
   const reason=runtimeModelCredentialIssue(legacyConfig);
   if(reason)return {available:false,reason};
   return executor;
  }
  const reason=target&&modelCredentialIssue(adapter.selection?.executorId,!!target.token,!!target.anonymous);
  if(reason)return {available:false,reason};
  return executor;
 }
 function requireResume(binding:ExecutorBinding){
  const adapter=resolve(binding),config=binding.config;
  const unavailable=()=>new AgUiInputError("原执行器或模型授权已失效。",409,"EXECUTOR_MODEL_BINDING_CHANGED");
  if(!adapter||adapter.capabilities.executor!==config.executor||
     adapter.capabilities.identity.id===claudeGlmAdapterId&&(!adapter.accepts(config)||binding.adapter.kind!=="claude"))throw unavailable();
  const target=config.modelServiceId?catalog.get(config.modelServiceId,config.model):undefined;
  if(config.modelServiceId&&(!target||target.revision!==binding.adapter.metadata?.modelRevision||
    adapter.selection&&!acceptsRuntimeModel(adapter.selection.requires,target)))throw unavailable();
  if(!availability(adapter,target,!config.modelServiceId?config:undefined).available)throw unavailable();
  if(config.modelServiceId&&adapter.bindingMetadata&&
    !isDeepStrictEqual(adapter.bindingMetadata(config),binding.adapter.metadata))throw unavailable();
 }
 function select(config:ChatModel){
  const matches=adapters.flatMap<{adapter:RuntimeActionAdapter;target?:RuntimeModel}>(adapter=>{
   if(!adapter.accepts(config)||config.adapterId&&adapter.capabilities.identity.id!==config.adapterId)return [];
   const selection=adapter.selection;
   if(!selection||selection.executorId==="oneearth"&&!config.modelServiceId)return [{adapter,target:undefined}];
   const target=configuredModelFor(catalog,selection.executorId,config);
   if(!target||!acceptsRuntimeModel(selection.requires,target))return [];
   return [{adapter,target}];
  });
  if(matches.length!==1)throw unsupported();
  const {adapter,target}=matches[0],state=availability(adapter,target,!config.modelServiceId?config:undefined);
  if(!state.available)throw new AgUiInputError(state.reason??"所选执行器当前不可用。",422,"EXECUTOR_ADAPTER_UNAVAILABLE");
  return adapter;
 }
 function applicationConfig(adapter:RuntimeActionAdapter,model:RuntimeModel):ChatModel{
  // The old executor field stays in archived ChatModel records. Selection and
  // model routing both use the independently resolved identities below.
  const originalDirectRoute=model.modelServiceId==="deepseek"&&model.modelId==="deepseek-flash"&&
   model.endpoint==="https://api.deepseek.com/"&&model.credentialEnv==="DEEPSEEK_API_KEY";
  const provider=adapter.selection!.executorId!=="oneearth"?"native":originalDirectRoute?"deepseek":undefined;
  return {executor:adapter.capabilities.executor,...(provider?{provider}:{}),model:model.modelId,
   modelServiceId:model.modelServiceId,adapterId:adapter.capabilities.identity.id};
 }
 function configForSelection(selection:ChatExecutorSelection,profileOwner?:string):ChatModel {
  if(userModelServiceId(selection.modelServiceId)&&!catalog.authorize?.(selection.modelServiceId,profileOwner))
    throw new AgUiInputError("无法读取该模型服务配置。",404,"MODEL_PROFILE_UNKNOWN");
  const target=catalog.get(selection.modelServiceId,selection.modelId);
  const matches=target?selectable.filter(row=>row.selection!.executorId===selection.executorId&&acceptsRuntimeModel(row.selection!.requires,target)):[];
  if(!target||matches.length!==1)throw unsupported();
  const config=applicationConfig(matches[0],target);
  select(config);
  return config;
 }
 function profiles():RuntimeExecutorProfile[]{return selectable.flatMap(adapter=>{
  const c=adapter.capabilities,{executorId,requires}=adapter.selection!;
  return catalog.models.filter(model=>acceptsRuntimeModel(requires,model)).map((model,index)=>{
   const {modelId,modelServiceId,serviceLabel}=model,state=availability(adapter,model);
   return {id:index===0?c.identity.id:c.identity.id+":"+modelServiceId+":"+modelId,label:chatExecutorLabels[executorId],serviceLabel,
    ...(c.identity.id===claudeGlmAdapterId?{isDefault:true,effort:"xhigh" as const,label:"Claude Code"}:{}),
    config:applicationConfig(adapter,model),selection:{executorId,modelServiceId,modelId},adapter:c.identity,
    availability:{state:state.available?"available":"unavailable",...(state.reason?{reason:state.reason}:{})},capabilities:c.actions,inputKinds:c.inputs,
    recoveryMode:c.recovery,stopMode:c.stop,usageSource:c.usage};
  });
 });}
 function executors():RuntimeExecutorChoice[]{
  const choices=new Map<string,RuntimeExecutorChoice>();
  for(const adapter of selectable){
   const id=adapter.selection!.executorId,{available,reason}=adapter.available();
   if(!choices.has(id)||available)choices.set(id,{id,label:chatExecutorLabels[id],
     availability:{state:available?"available":"unavailable",...(reason?{reason}:{})}});
  }
  return [...choices.values()];
 }
 function models():RuntimeModelChoice[]{return catalog.models.map(({modelId,modelServiceId,serviceLabel})=>({modelId,modelServiceId,serviceLabel}));}
 return {resolve,select,profiles,executors,models,configForSelection,requireResume};
}
export type RuntimeActionRegistry=ReturnType<typeof createRuntimeActionRegistry>;
