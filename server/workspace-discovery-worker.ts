import {delegationScope} from "./discovery-delegation-owner";
import {workspaceDelegatedResearchProgress,type ResearchProgressFact} from "./research-progress";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {authorizedDiscoveryDelegationQuery} from "./workspace-discovery-action-domain";
import {discoverySourceNames,explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import type {ResearchReceiptDiagnostic} from "../src/domain/research-receipt";
import {isDeepStrictEqual} from "node:util";
import {supportsDiscoverySourceAuthority} from "./research-summary";
import {createHash} from "node:crypto";
import type {PoolClient} from "pg";
import {toolsOff,validDeepSeekTools} from "../src/domain/deepseek-tools";
import {doiIdentifier,paperId,type PaperRecord} from "../src/domain/paper-record";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {readResearchRangeScope} from "../src/domain/research-range";
import {readWorkspaceDiscoveryResult,workspaceDiscoveryQuery,workspaceCatalogueTextLimits,type WorkspaceDiscoveryCatalogue,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {SourceProfile} from "../src/domain/types";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import type {DataSearchPlan,DataSearchResult} from "./data-search";
import {validResearchIntent} from "../src/domain/research-intent";
import {type ResearchFocus} from "../src/domain/research-region";
import {changesTopic,explicitResearchDate,literalRelativeResearchTime,restoredIntent} from "./plan-adaptation";
import {researchAreaInQuestion} from "./research-area-intent";
import {discoverThroughA2A,DiscoveryA2AError,type DiscoveryBinding,type DiscoveryBusinessInput} from "./discovery-a2a-client";
import {publicPage} from "./fetch-pages";
import {modelSafeText,modelUrlLocator} from "./model-context-safety";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import {workspaceDiscoveryStepKind,type WorkspaceDiscoveryStepState} from "./runtime-step";
import type {RuntimeServices} from "./runtime-turn";
import {TaskConflict,TaskParked} from "./task-store";
import {readWorkspaceResearchCoverage} from "./workspace-research-state";
import {projectResearchChannels,projectWebSearches,researchFailure} from "./research-receipt-projection";
import {readDiscoverySourceAuthority} from "./discovery-source-authority";
import {unconfirmedDiscoverySubmission} from "./discovery-delegation-recovery";
import {allowsIndependentResearch,projectManagedDiscoveryWeb,readWebHandoffQuery} from "./workspace-web-research";
import {webGrantInput} from "./runtime-web-tool-authority";
import type {RuntimeWebResearchResult} from "../src/domain/runtime-web-research";

const pollMs=1000, waitMs=5*60*1000;
const completeState="TASK_STATE_COMPLETED";
const inputStates=new Set(["TASK_STATE_INPUT_REQUIRED","TASK_STATE_AUTH_REQUIRED"]);
const interruptedLimitation="发现服务等待补充或授权。此操作保存了已经取得的资料，尚未完成发现。";
const partialLimitation="发现未覆盖全部渠道，以下是本轮已经取得的资料。";
const failedLimitation="发现服务未能完成本次操作。";
const scopeLimitation="原研究范围的覆盖修订无法核实，未向发现服务委托。";
const channelLimitation="无法核对原委托的发现渠道，未继续发送。";
const sizeLimitation="发现材料超出本次操作的恢复记录上限，已保留可展示的部分。";
const timeoutLimitation="在原操作等待期限内未取得完整发现结果。";
const unknownSubmissionLimitation="原发现委托的受理结果尚未确认，已到等待期限。";

type DiscoveryCheckpoint=WorkspaceDiscoveryStepState & {
  phase:"discover";
  stepId:string;
  deadline:number;
  validatedResult?:WorkspaceDiscoveryResult;
  validatedWebResearch?:RuntimeWebResearchResult;
  researchFocus?:ResearchFocus;
};
const discoveryProgressAreas:ReadonlySet<ResearchProgressFact["area"]>=new Set(["literature","haina","web"]);

export type WorkspaceDiscoveryProjection=(db:PoolClient,runId:string,status:"complete"|"failed",result?:WorkspaceDiscoveryResult,operationId?:string)=>Promise<boolean>;

type Item=WorkspaceDiscoveryResult["items"][number];

async function discoveryDelegationQuery(operations:RuntimeOperationsStore,operation:RuntimeOperation,proposal:string){
 const saved=operation.input.delegationQuery;
 if(saved!==undefined){
  if(typeof saved!=="string"||saved.length>4000||modelSafeText(saved)!==saved||!explicitDiscoverySourcePolicy(saved))
   throw new TaskConflict(channelLimitation);
  return saved;
 }
 if(!operation.input.executorSessionId&&!operation.input.executorCallId)return proposal;
 // Old queued calls did not carry an override. Reuse only server-held original
 // authority. A previously started incompatible envelope must never be replayed.
 const original=await operations.transaction(async db=>{
  if(operation.input.executorSessionId)return (await db.query<{question:string|null}>(
   "SELECT context#>>'{body,query}' AS question FROM runtime_action_admissions WHERE operation_id=$1",[operation.operationId])).rows[0]?.question;
  return (await db.query<{question:string|null}>(`SELECT m.body::jsonb->>'query' AS question FROM runtime_chat_messages m
   JOIN runtime_agui_runs a ON a.id=m.id WHERE m.id=$1 AND a.thread_id=$2 AND a.turn_id=$3`,
   [operation.runId,operation.conversationId,operation.turnId])).rows[0]?.question;
 });
 return authorizedDiscoveryDelegationQuery(original,proposal);
}

function text(value:unknown,limit:number){
  return typeof value==="string"?modelSafeText(value).replace(/[\x00-\x1f\x7f]+/gu," ").trim().slice(0,limit):"";
}
function resultItem(kind:Item["kind"],id:unknown,title:unknown,source:unknown,url:unknown):Item|undefined{
  if(typeof id!=="string"||!id.trim()||id.length>240||id!==modelSafeText(id)||/[\x00-\x1f\x7f]/u.test(id))return;
  const titleText=text(title,240),sourceText=text(source,120);
  if(!titleText||!sourceText)return;
  const locator=typeof url==="string"&&url===modelUrlLocator(url)?publicPage(url):undefined;
  return {kind,id,title:titleText,source:sourceText,...(locator&&locator.length<=1200?{url:locator}:{})};
}

/** Preserve a source paragraph naming the specific catalogue item when a shared
 * family description exceeds the receipt budget. Never synthesize a property. */
function catalogueDescription(value:unknown,title:string):Pick<WorkspaceDiscoveryCatalogue,"description"|"descriptionExcerpt">{
  if(typeof value!=="string")return {};
  const limit=workspaceCatalogueTextLimits.description;
  const normalized=modelSafeText(value);
  const cleaned=normalized.replace(/[\x00-\x1f\x7f]+/gu," ").trim();
  if(!cleaned)return {};
  const excerpt=cleaned.length>limit;
  let description=cleaned;
  if(excerpt){
    const label=title.replace(/\s+v\d+(?:\.\d+)*$/iu,"").trim();
    const matches=label.length>=8?normalized.split(/(?:\r?\n[ \t]*){2,}/u)
      .filter(paragraph=>paragraph.includes(label)):[];
    if(matches.length===1)description=matches[0].replace(/[\x00-\x1f\x7f]+/gu," ").trim();
    description=description.slice(0,limit);
  }
  try{assertPublicAnswerSafe(description);}
  catch{return {};}
  return {description,...(excerpt?{descriptionExcerpt:true}:{})};
}

function catalogueFacts(title:string,level:WorkspaceDiscoveryCatalogue["level"],details:Partial<Record<keyof typeof workspaceCatalogueTextLimits,unknown>>,
  profile?:SourceProfile):WorkspaceDiscoveryCatalogue{
  const evidence:WorkspaceDiscoveryCatalogue={level,...catalogueDescription(details.description,title)};
  for(const key of Object.keys(workspaceCatalogueTextLimits) as (keyof typeof workspaceCatalogueTextLimits)[]){
    if(key==="description")continue;
    const value=text(details[key],workspaceCatalogueTextLimits[key]);
    if(!value)continue;
    try {assertPublicAnswerSafe(value); evidence[key]=value;} catch {/* Do not project private locators from a source description. */}
  }
  for(const [key,years] of [["reportedYears",profile?.years],["catalogueYears",profile?.catalogYears]] as const){
    if(Array.isArray(years)&&years.length===2&&Number.isSafeInteger(years[0])&&
      (years[1]===null||Number.isSafeInteger(years[1])&&years[1]>=years[0]))evidence[key]=[years[0],years[1]];
  }
  const window=profile?.utcWindow;
  if(Array.isArray(window)&&window.length===2&&window.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=8.64e15)&&window[0]<window[1])
    evidence.reportedUtcWindow=[window[0],window[1]];
  return evidence;
}

// Preserve the original citation identity. Only project a related product
// when its DOI agrees with the independently bound catalogue key and URL.
export function relatedProduct(paper:Pick<PaperRecord,"dsKey"|"need"|"assertionCatalogKind">){
  if(paper.assertionCatalogKind!=="metadata-with-usage" && paper.assertionCatalogKind!=="metadata-only")return {};
  const doi=doiIdentifier(paper.dsKey);
  const title=paper.need?.product?.trim();
  if(!doi || !title || title.length>240 || doi.length>240 || doiIdentifier(paper.need.url)!==doi ||
    /[?#]/u.test(doi) || modelSafeText(title)!==title || modelSafeText(doi)!==doi)return {};
  try{assertPublicAnswerSafe(title);assertPublicAnswerSafe(doi);}catch{return {};}
  const official=paper.need.tabs?.find(t=>t.kind==="table" && t.label==="官方元数据")?.rows??[];
  const field=(name:string)=>{
    const values=official.filter(row=>Array.isArray(row) && row[0]===name);
    return values.length===1 && typeof values[0][1]==="string"?values[0][1].trim():undefined;
  };
  if(field("doi") && doiIdentifier(field("doi"))!==doi)return {};
  const terms=field("constraints"),publisher=field("publisher");
  return {datasetTitle:title,datasetDoi:doi,license:terms && terms.length<=200?terms:undefined,
    publisher:publisher && publisher.length<=140?publisher:undefined};
}

function resultFor(operation:RuntimeOperation,query:string,material?:DataSearchResult,limited?:string,diagnostic?:ResearchReceiptDiagnostic):WorkspaceDiscoveryResult {
  const items=new Map<string,Item>();
  const projectedCounts=new Map<string,number>();
  let truncated=false,itemsTruncated=false;
  function add(item:Item,channel:string){
    const identity=item.kind+":"+item.id;
    if(items.has(identity))return;
    if(items.size>=24){itemsTruncated=true;return;}
    items.set(identity,item);
    projectedCounts.set(channel,(projectedCounts.get(channel)??0)+1);
  }
  for(const paper of material?.papers??[]){
    if(typeof paper?.id!=="string"||!paperId(paper.id))continue;
    const metadata=paper.assertionCatalogKind==="metadata-only";
    const item=resultItem(metadata?"dataset":"paper",paper.id,metadata?paper.need?.product:paper.paperTitle,
      paper.need?.source,metadata?paper.need?.url:paper.need?.paperSource?.url);
    if(item){
      const profile=paper.need?.profile,tabs=Array.isArray(paper.need?.tabs)?paper.need.tabs:[];
      const metadataRows=tabs.find(tab=>tab?.label==="数据集时空元数据")?.rows;
      const version=Array.isArray(metadataRows)?metadataRows.find(row=>Array.isArray(row)&&row[0]==="数据集版次")?.[1]:undefined;
      const usage=tabs.find(tab=>tab?.label==="论文用法（本页）");
      const variableColumn=Array.isArray(usage?.columns)?usage.columns.indexOf("变量"):-1;
      const variables=variableColumn>=0&&Array.isArray(usage?.rows)
        ?usage.rows.filter(Array.isArray).map(row=>text(row[variableColumn],120)).filter(Boolean).join("；"):undefined;
      const catalogue=catalogueFacts(item.title,metadata?"catalogue-metadata":"literature-index",{
        description:metadata?paper.need?.detail:paper.studyContext||paper.need?.paperSource?.abstract||paper.need?.detail,
        ...relatedProduct(paper),version:version==="未提供"?undefined:version,studyVariables:variables,
        resourceType:paper.need?.type,reportedCoverage:profile?.coverage,
      },profile);
      add({...item,catalogue},discoverySourceNames.paper);
      if(catalogue.descriptionExcerpt)truncated=true;
    }
  }
  const hainaRecords=new Map((Array.isArray(material?.hainaRecords)?material.hainaRecords:[])
    .filter(record=>Number.isSafeInteger(record?.id)).map(record=>["haina:"+record.id,record]));
  for(const dataset of material?.haina??[]){
    if(dataset?.kind!=="dataset")continue;
    const item=resultItem("dataset",dataset.id,dataset.title,dataset.source,dataset.url);
    if(!item)continue;
    const record=hainaRecords.get(dataset.id);
    const catalogue=catalogueFacts(item.title,"catalogue-metadata",{
      description:record?.description||dataset.description,version:record?.version||dataset.version,
      resourceType:dataset.type,reportedCoverage:dataset.profile?.coverage,
      publisher:record?.provider,license:record?.license && record.license.length<=200?record.license:undefined,
      fileSize:record?.card?.size,
    },dataset.profile);
    if(record?.access==="Public"||record?.access==="Limited")catalogue.access=record.access==="Public"?"public":"restricted";
    add({...item,catalogue},discoverySourceNames.haina);
    if(catalogue.descriptionExcerpt)truncated=true;
  }
  const channels=projectResearchChannels(material?.sourceStatus,projectWebSearches(material?.searches).searches).map(channel=>{
    const projectedCount=projectedCounts.get(channel.source)??0;
    if(operation.input.searchScope==="discovery-managed"&&channel.source===discoverySourceNames.web||
       !Object.values(discoverySourceNames).some(source=>source===channel.source)||projectedCount>=channel.count)return channel;
    truncated=true;
    return {...channel,projectedCount,truncated:true as const};
  });
  if(material&&(material.clarification||material.questionCheck)&&!channels.length){
    diagnostic??={stage:"planning",reason:"awaiting-input"};
    for(const source of Object.values(discoverySourceNames))channels.push({source,status:"not_requested",count:0,diagnostic});
  }
  if(diagnostic?.stage==="scope"){
    for(const source of Object.values(discoverySourceNames))if(!channels.some(channel=>channel.source===source))
      channels.push({source,status:"not_requested",count:0,diagnostic});
  }
  const requested=channels.filter(channel=>channel.status!=="not_requested");
  const complete=!limited&&!itemsTruncated&&!!requested.length&&requested.every(channel=>channel.status==="done")&&!material?.issues.length&&
    !material?.clarification&&!material?.questionCheck&&(operation.input.searchScope==="discovery-managed"||!material?.searches.some(search=>!!search?.hits?.length));
  const result=readWorkspaceDiscoveryResult({batchId:operation.operationId,query,items:[...items.values()],complete,receiptVersion:1,
    ...(channels.length?{channels}:{}),...(diagnostic?{diagnostic}:{}),
    ...(truncated||itemsTruncated||channels.some(channel=>channel.truncated)?{truncated:true}:{}),
    ...(!complete?{limitation:limited??(itemsTruncated?"本次记录保留了前 24 项资料。":partialLimitation)}:
      material?.paperNotices?.length?{limitation:"目录、论文使用记录仅为线索。未命中不代表外部没有，已收录也不能证明选区有效或文件可下载。"}:{})});
  if(!result)throw Error("发现资料未通过公共结果校验。");
  return result;
}

/** Under the same operation lease, persist the A2A envelope before submit, body/watermark before polling, and
 * commit its final service receipt with the operation result and any real Chat projection. */
export async function runWorkspaceDiscoveryOperation({tasks,coverage,webTools,researchRegionService}:Pick<RuntimeServices,"tasks"|"coverage"|"webTools">&Partial<Pick<RuntimeServices,"researchRegionService">>,
  operations:RuntimeOperationsStore,operation:RuntimeOperation,signal:AbortSignal,project?:WorkspaceDiscoveryProjection):Promise<TaskParked>{
  if((operation.input.executorSessionId||operation.input.runtimeActionIdentity)&&!await operations.transaction(db=>lockVerifiedActionInTransaction(db,operation)))return new TaskParked();
  const operationId=operation.operationId;
  const checkpoint=operation.checkpoint;
  const recovery=operation.input.discoveryRecovery==="lookup-only"?"lookup-only":undefined;
  const stepId=typeof checkpoint?.stepId==="string"?checkpoint.stepId:undefined;
  const query=workspaceDiscoveryQuery(operation.input.query);
  const finish=(status:"complete"|"failed",result?:WorkspaceDiscoveryResult,dispatch?:{stepId:string;requestId:string;owner?:string},
    binding?:DiscoveryBinding,unconfirmed?:ReturnType<typeof unconfirmedDiscoverySubmission>,webHandoffQuery?:string,
    webResearch?:RuntimeWebResearchResult,researchFocus?:ResearchFocus)=>operations.transaction(async db=>{
    signal.throwIfAborted();
    if(dispatch){
      const receipt=await operations.receiptInTransaction(db,{operationId,stepId:dispatch.stepId,kind:"service",
        ...(dispatch.owner!==undefined?{owner:dispatch.owner}:{}),requestId:dispatch.requestId,receiptId:dispatch.requestId,
        payload:{...(binding?{binding}:{}),...(result?{batchId:result.batchId,channels:result.channels,diagnostic:result.diagnostic,truncated:result.truncated}:{}),
          ...(webResearch?{webResearch}:{})}}, {requireLease:true});
      if(receipt.status!=="accepted"&&receipt.status!=="late")return;
      if(receipt.status==="late"){
        status="failed";
        if(result)result={...result,complete:false,limitation:timeoutLimitation,diagnostic:{stage:"delegation",reason:"timeout"}};
        if(webResearch)webResearch={...webResearch,complete:false,diagnostic:{stage:"delegation",reason:"timeout"}};
      }
    }
    const handoff=status==="complete"&&webHandoffQuery?{webHandoffQuery}:{};
    await operations.finishInTransaction(db,operationId,status,result?{result,...handoff,...(researchFocus?{researchFocus}:{}),...(webResearch?{webResearch}:{}),...(unconfirmed?{unconfirmedDiscoverySubmission:unconfirmed}:{})}:undefined,async(tx,final)=>{
      if(final.activeRunId&&!(await project?.(tx,final.activeRunId,status,result,operationId)))throw Error("原发现答复未能归档。");
    });
  });
  let deadline=Date.now()+waitMs;
  const schedule=()=>stepId?operations.reschedule(operationId,stepId,Math.min(Date.now()+pollMs,deadline)):Promise.resolve(false);
  const park=async():Promise<never>=>{
    signal.throwIfAborted();
    await schedule();
    throw new TaskParked();
  };
  try{
    const scope=operation.input.scope===undefined?undefined:readResearchRangeScope(operation.input.scope);
    if(!query||operation.input.scope!==undefined&&!scope||!stepId||checkpoint?.phase!=="discover"||operation.currentStepId!==stepId){
      await finish("failed",query?resultFor(operation,query,undefined,failedLimitation):undefined);
      return new TaskParked();
    }
    const step=await operations.readStep(operationId,stepId);
    if(step?.kind!=="service"||step.state!=="waiting"){
      await finish("failed",resultFor(operation,query,undefined,failedLimitation));
      return new TaskParked();
    }
    const prior=checkpoint.kind===workspaceDiscoveryStepKind?checkpoint as DiscoveryCheckpoint:undefined;
    const managed=operation.input.searchScope==="discovery-managed";
    const revoke=async(token:string|undefined)=>{if(managed&&token)await webTools?.revoke(token).catch(()=>{});};
    deadline=prior?.deadline??step.expiresAt??deadline;
    if(deadline<=Date.now()){
      const saved=readWorkspaceDiscoveryResult(prior?.validatedResult);
      const unconfirmed=recovery==="lookup-only"?unconfirmedDiscoverySubmission(prior?.delegation):undefined;
      const diagnostic={stage:"delegation",reason:unconfirmed?"outcome-unknown":"timeout"} as const;
      const limitation=unconfirmed?unknownSubmissionLimitation:timeoutLimitation;
      await finish("failed",saved?{...saved,complete:false,limitation,diagnostic}:resultFor(operation,query,undefined,limitation,diagnostic),
        undefined,undefined,unconfirmed,undefined,managed?{...prior?.validatedWebResearch,mode:"search",searches:prior?.validatedWebResearch?.searches??[],receiptVersion:1,complete:false,diagnostic}:undefined,prior?.researchFocus);
      await revoke(prior?.delegation.grant);
      return new TaskParked();
    }
    const dispatch=await operations.prepareDispatch(operationId,stepId);
    if(!dispatch)return new TaskParked();
    // Discovery uses the selected cells and filters for planning. Only the coverage client uses the
    // opaque handle, so a same-publication rebind verifies authority without changing the frozen A2A input.
    const {filters,selection,caseId,citation,attachedScope}=scopedQuestionContext(scope?[scope]:[],null);
    let delegationQuery:string;
    try{delegationQuery=await discoveryDelegationQuery(operations,operation,query);}
    catch(error){
      if(!(error instanceof TaskConflict))throw error;
      await finish("failed",resultFor(operation,query,undefined,channelLimitation,{stage:"authorization",reason:"binding-mismatch"}));
      return new TaskParked();
    }
    const sourceAuthority=readDiscoverySourceAuthority(operation.input.sourceAuthority);
    const researchQuestion=typeof operation.input.researchQuestion==="string"?operation.input.researchQuestion:undefined;
    const previousResearchIntent=validResearchIntent(operation.input.previousResearchIntent)?operation.input.previousResearchIntent:undefined;
    if(managed||operation.input.executorSessionId||operation.input.sourceAuthority!==undefined){
      const authenticated=await operations.transaction(async db=>(await db.query<{
       question:string|null;revision:string|null;authority:unknown;managed:boolean|null;tools:unknown;
      }>(`SELECT context#>>'{body,query}' AS question, context#>>'{executorBinding,adapter,revision}' AS revision,
       context#>'{executorBinding,discoverySourceAuthority}' AS authority,
       (context#>'{executorBinding,discoveryManagedWeb}')='true'::jsonb AS managed,context#>'{body,deepseekTools}' AS tools
       FROM runtime_action_admissions WHERE operation_id=$1`,
       [operation.operationId])).rows[0]);
      const requiresAuthority=managed||supportsDiscoverySourceAuthority(authenticated?.revision);
      const expected=requiresAuthority?readDiscoverySourceAuthority(authenticated?.authority):undefined;
      if((requiresAuthority||operation.input.sourceAuthority!==undefined)&&
         (!sourceAuthority||sourceAuthority.question!==authenticated?.question||!isDeepStrictEqual(sourceAuthority,expected))||
         managed&&(authenticated?.managed!==true||!isDeepStrictEqual(operation.input.managedWebTools,authenticated.tools??toolsOff))){
        await finish("failed",resultFor(operation,query,undefined,channelLimitation,{stage:"authorization",reason:"binding-mismatch"}));
        await revoke(prior?.delegation.grant);
        return new TaskParked();
      }
    }
    const input:DiscoveryBusinessInput={query:modelSafeText(delegationQuery),history:[],references:[],currentDatasets:[],deepseekTools:toolsOff,
      ...(sourceAuthority?{sourceAuthority}:{}),
      ...(researchQuestion&&!sourceAuthority&&researchQuestion.length<=1200?{researchGoal:modelSafeText(researchQuestion)}:{}),
      ...(researchQuestion&&previousResearchIntent?{previousResearchIntent}:{}),
      ...(operation.input.searchScope==="catalogue"||operation.input.searchScope==="catalogue-handoff"?{searchScope:operation.input.searchScope}:{}),
      ...(typeof operation.input.catalogueFallbackAfterWeb==="string"?{catalogueFallbackAfterWeb:operation.input.catalogueFallbackAfterWeb}:{}),
      scope:{filters,selection,caseId,citation,attachedScope}};
    const requestedTools=managed&&validDeepSeekTools(operation.input.managedWebTools)?operation.input.managedWebTools:toolsOff;
    const inputHash=createHash("sha256").update(JSON.stringify(managed?{input,managedWebTools:requestedTools}:input)).digest("hex");
    if(prior&&(prior.delegation?.messageId!==dispatch.requestId||prior.delegation.inputHash!==inputHash)){
      await finish("failed",resultFor(operation,query,undefined,channelLimitation,{stage:"delegation",reason:"binding-mismatch"}));
      await revoke(prior?.delegation.grant);
      return new TaskParked();
    }
    const saved:DiscoveryCheckpoint=prior??{kind:workspaceDiscoveryStepKind,phase:"discover",stepId,deadline,
      delegation:{operation:"discover",messageId:dispatch.requestId,inputHash,events:[]}};
    const entry=saved.delegation;
    let lastAttempts=entry.submissionAttempts??0;
    let tooLarge=false;
    const persist=async(fact?:ResearchProgressFact,focus?:ResearchFocus)=>{
      const event=fact||focus?{...(fact?{researchProgressFact:fact}:{}),...(focus?{researchFocus:focus}:{})}:undefined;
      signal.throwIfAborted();
      if((entry.submissionAttempts??0)>lastAttempts){entry.submittedAt=Date.now();lastAttempts=entry.submissionAttempts!;}
      if(Buffer.byteLength(JSON.stringify(saved))>8*1024*1024){tooLarge=true;throw Error(sizeLimitation);}
      if(!await tasks.saveStep?.(operationId,saved,event))throw Error("原发现操作已结束或失去执行所有权。");
    };
    async function focusFromPlan(plan:DataSearchPlan|undefined):Promise<ResearchFocus|undefined>{
      if(!researchQuestion||!plan||plan.questionMode==="reframe"||!researchRegionService)return;
      const question=modelSafeText(researchQuestion);
      const literal=restoredIntent(question);
      const parsed=validResearchIntent(plan.researchIntent)?plan.researchIntent:undefined;
      const followup=/继续|沿用|同一|前面|刚才|这些|这批|上述|上一轮|\b(?:continue|same|previous|these)\b/iu.test(question);
      const previous=changesTopic(question)?undefined:previousResearchIntent;
      const named=parsed?.region?.trim();
      const area=researchAreaInQuestion(question,named)??literal.region;
      const region=/(?:不限|不限定|取消|不再限定)\s*(?:研究)?(?:地区|区域|研究区)/u.test(question)?null:
        area??(named&&named===previous?.region?named:followup?previous?.region??null:null);
      const detail=explicitResearchDate(question);
      const parsedTime=parsed?.time?.trim();
      const fromQuestion=literalRelativeResearchTime(question,parsedTime);
      const fromPrevious=previous?.time&&(!area||area===previous.region)&&(followup||previous.time===parsedTime);
      const time=/(?:不限|不限定|取消|不再限定)\s*(?:研究)?(?:年份|时段|时间)/u.test(question)?null:
        detail?.time??literal.time??fromQuestion??(fromPrevious?previous.time:null);
      const months=detail&&time===detail.time?detail.months:fromPrevious&&time===previous.time?previous.months:[];
      const researchIntent={...literal,region,time,months};
      try{assertPublicAnswerSafe(JSON.stringify(researchIntent));}catch{return;}
      if(!researchIntent.region&&!researchIntent.time&&!selection&&!changesTopic(question)&&!previousResearchIntent)return;
      const researchRegion=await researchRegionService.locate(researchIntent.region,selection??undefined,signal).catch(()=>null);
      return {researchIntent,researchRegion};
    }
    if(!prior){
      if(scope&&(await readWorkspaceResearchCoverage(scope,coverage,signal,true)).status!=="ready"){
        await finish("failed",resultFor(operation,query,undefined,scopeLimitation,{stage:"scope",reason:"scope-unverified"}));
        return new TaskParked();
      }
      await persist();
    }
    if(managed&&!entry.reserved){
      entry.reserved=true;
      await persist();
      const grant=allowsIndependentResearch(sourceAuthority!.question)?webGrantInput(operationId,dispatch.requestId,undefined,requestedTools,
        {kind:"discovery",question:sourceAuthority!.inheritedQuestion??sourceAuthority!.question}):undefined;
      if(grant&&webTools){
        try{entry.grant=await webTools.reserve(grant);}catch{signal.throwIfAborted();}
        if(entry.grant){try{await persist();}catch(error){await revoke(entry.grant);throw error;}}
      }
    }
    const grant=managed?entry.grant:undefined;
    const delegated=managed?(grant?{...input,searchScope:"discovery-managed" as const,deepseekTools:requestedTools,runtimeWebToolGrant:grant}:
      {...input,searchScope:"catalogue" as const}):input;
    let material:DataSearchResult;
    try{
      material=await discoverThroughA2A(dispatch.requestId,delegated,signal,()=>{}, {
        durable:entry,scope:delegationScope(operation,stepId,deadline),persist,park,recovery:recovery??"legacy",authorizeReplay:async()=>{
          await persist();return grant?await webTools?.canReplay?.(grant,operationId,dispatch.requestId)??false:true;
        },
        onAccepted:async binding=>{if(grant)await webTools!.bind(grant,binding.discoveryId);entry.binding=binding;await persist();},
        onCheckpoint:async binding=>{entry.binding=binding;await persist();},
        onEvent:async event=>{
          if(event.seq!==undefined)entry.lastSeq=Math.max(entry.lastSeq??0,event.seq);
          if(event.result){
            entry.result=event.result;
            saved.validatedResult=resultFor(operation,query,event.result,partialLimitation);
          }
          if(managed&&(event.result||event.searches)){
            const web=projectManagedDiscoveryWeb(
              {sourceStatus:event.result?.sourceStatus??saved.validatedWebResearch?.channels,
                searches:event.result?.searches?.length?event.result.searches:event.searches??saved.validatedWebResearch?.searches},false);
            if(web){
              saved.validatedWebResearch=web;
              saved.validatedResult??=resultFor(operation,query,undefined,partialLimitation);
            }
          }
          const focus=saved.researchFocus?undefined:await focusFromPlan(event.planned??event.result?.plan);
          if(focus)saved.researchFocus=focus;
          await persist(workspaceDelegatedResearchProgress(operationId,dispatch.requestId,event.researchProgressFact,discoveryProgressAreas),focus);
        },
      });
    }catch(error){
      if(!tooLarge&&(!(error instanceof DiscoveryA2AError)||error.reason==="RUNTIME_PERSISTENCE_FAILED"))throw error;
      const savedResult=readWorkspaceDiscoveryResult(saved.validatedResult);
      const limitation=tooLarge?sizeLimitation:failedLimitation;
      const diagnostic=tooLarge?{stage:"projection",reason:"receipt-limit"} as const:researchFailure("delegation",error);
      await finish("failed",savedResult?{...savedResult,complete:false,limitation,diagnostic,...(tooLarge?{truncated:true}:{})}:
        resultFor(operation,query,undefined,limitation,diagnostic),undefined,undefined,undefined,undefined,
        managed?{...saved.validatedWebResearch,mode:"search",searches:saved.validatedWebResearch?.searches??[],receiptVersion:1,complete:false,diagnostic}:undefined,saved.researchFocus);
      await revoke(grant);
      return new TaskParked();
    }
    const binding=entry.binding;
    const wantsInput=!!binding&&inputStates.has(binding.state);
    const status=binding?.state===completeState||wantsInput?"complete":"failed";
    const result=resultFor(operation,query,material,wantsInput?interruptedLimitation:status==="failed"?failedLimitation:undefined);
    const webHandoffQuery=operation.input.searchScope==="catalogue-handoff"&&!wantsInput&&
      result.channels?.some(channel=>channel.source===discoverySourceNames.web&&channel.status==="not_requested"&&
        channel.diagnostic?.reason==="separate-web-action")?readWebHandoffQuery(material.plan?.web?.[0]?.web):undefined;
    const webResearch=managed?projectManagedDiscoveryWeb({...material,searches:material.searches.length?material.searches:saved.validatedWebResearch?.searches},
      binding?.state===completeState):undefined;
    const focus=saved.researchFocus??await focusFromPlan(material.plan);
    await finish(status,result,{stepId,requestId:dispatch.requestId,owner:step.owner},binding,undefined,webHandoffQuery,webResearch,focus);
    await revoke(grant);
    return new TaskParked();
  }catch(error){
    if(error instanceof TaskParked)return error;
    signal.throwIfAborted();
    // A failed DB write or transient transport interruption leaves the same work ready for the next lease.
    // Recovery reads the last durable snapshot, including the original message ID and any receipt watermark.
    await schedule().catch(()=>{});
    return new TaskParked();
  }
}
