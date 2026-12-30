import {isDeepStrictEqual} from "node:util";
import {explicitDiscoverySourcePolicy,releasesDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {workspaceDiscoveryQuery} from "../src/domain/workspace-discovery";
import {discoverySourceAuthority} from "./discovery-source-authority";
import {modelSafeText} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import {researchEvidenceAuthority} from "./research-evidence";
import {evidenceContinuityRevision} from "./research-summary";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {RuntimeActionDecision} from "./runtime-action-executor";
import type {V12Turn} from "./runtime-action-research-turn";

// Classify the requested operation, never the discipline or the product.
// A conversational follow-up needs both an availability question and a
// research goal or acquisition request. Quoted material isn't a new request.
const resources=/(?:数据(?:集|源|产品)?|资料|产品|观测记录|时间序列|\b(?:data(?:sets?)?|products?|records?)\b)/iu;
const want=/(?:需要|要用|哪些|哪[几种份类个]|什么(?:样的)?(?:数据|资料|产品)|有无|搜寻|查找|找一下|搜索|检索|推荐|下载|获取|哪里|有没有|有吗|\b(?:need|find|which|what|download|available|where)\b)/iu;
const availability=/(?:有(?:没有|无)|有吗|能否找到|哪里(?:有|找)|能找到吗|可以获取吗|是否有|可用吗|\b(?:is|are) .{1,100} available\b)/iu;
const acquisition=/(?:下载|公开获取|开放获取|\bdownload(?:able)?\b)/iu;
const excluded=/(?:不要|不用|无需|不必|禁止|不允许|别|勿).{0,14}(?:找|搜|查|检索|联网|下载|新增来源)|不(?:再|另)?(?:查|搜|联网|检索)|(?:仅|只)(?:限|参考|根据|用|看|比较|分析|讨论|对比|基于|依据).{0,8}(?:原|上轮|本轮|已|现有|表|附件|提供|所选)|不要外发|保密|仅供内部|私有|内部资料|本地文件|不出网|\b(?:offline|private|confidential|no lookup|do not search)\b/iu;
const unsafe=/(?:https?:\/\/|www\.|@|[a-f0-9]{32,}|\d{10,}|[\x00-\x1f\x7f]|[\u0060{}<>]|\[redacted|(?:密码|密钥|口令|身份证|手机号|联系方式))/iu;
const safe=(s:string)=>!unsafe.test(s)&&s===modelSafeText(s);
// Consume only the shared source policy. "Use the existing catalogue" is
// permission to query its index, not permission to visit a publisher's site.
export function catalogueOnly(q:string){
 const scope=explicitDiscoverySourcePolicy(q);
 return scope?.mode==="restricted"&&!scope.sources.includes("web")&&
  scope.sources.some(source=>source==="paper"||source==="haina");
}
function excludesLookup(q:string){
 if(!catalogueOnly(q))return excluded.test(q);
 // Remove only the catalogue selector when checking for additional limits.
 // Always send and authorize the intact original wording below.
 const remainder=q.replace(/(?:只|仅)(?:使用|用|看|查|检索|从|在)?(?:已有|已发布|当前|现有|平台)?(?:资料|数据)?目录(?!结果|清单|条目)/gu,"");
 return excluded.test(remainder);
}
export const localMaterialsOnly=(q:string)=>/(?:只|仅)(?:限于|在|从|用|基于|依据|根据|参考)?(?:当前|已上传的?|我提供的?|所给的?)?(?:附件|本地文件|原表|上表|所选行)|不出网|不得外发|禁止外发|不要外发|仅供内部/iu.test(q);

function needsCatalogue(q:string,focus:V12Turn["focus"]){
 const request=q.replace(/“[^”]*”|「[^」]*」|"[^"]*"/gu,"");
 if(/(?:什么是|是什么意思|如何定义|怎么理解|为什么|(?:是什么|有何区别)[？?]?$|^what (?:is|does) )/iu.test(request)&&
    !/(?:查找|检索|推荐|哪里|下载|download|find )/iu.test(request))return false;
 if(catalogueOnly(q)&&/目录/u.test(request)&&/(?:查|搜|检索|找|列出|筛选|推荐|有哪些|有无|有没有)/u.test(request))return true;
 if(resources.test(request)&&want.test(request))return true;
 if(acquisition.test(request)&&/(?:哪里|哪些|什么|可否|怎么|如何|where|how)/iu.test(request))return true;
 return !!(focus.goalRequest||focus.acquisitionRequest)&&availability.test(request)&&
  !/(?:区别|关系|意思|定义|概念|说法|缩写|证据|文献|论文|原文|解释|差别|原因)/u.test(request);
}

// A bounded catalogue lookup answers ordinary suitability questions. A
// request for original documents, web verification or additional actions
// keeps the normal tool loop even when the catalogue could name a product.
export function catalogueAssessment(q:string) {
 if(!q.trim() || q.length>500 || /(?:原文|官网|公开网络|网页|联网|在线|逐个验证|实际下载|实测|样本|样例|抽样|文献检索|搜索文章|查论文|打开|地图|执行|计算|框选|核对链接|链接有效|验证下载|URL|https?:|web search|read (?:a |the )?file)/iu.test(q))return false;
 const preference=explicitDiscoverySourcePolicy(q);
 if(preference?.sources.includes("web")||preference?.mode==="restricted"&&preference.fallback)return false;
 return resources.test(q)&&want.test(q)||availability.test(q)||acquisition.test(q);
}

// Keep only short user-authored research clauses. Never send a transcript,
// prior assistant output, table contents, links, credentials or a guessed area.
function catalogueQuery(q:string,turn:V12Turn){
 const {goalRequest,acquisitionRequest,corrections}=turn.focus;
 const parts=[q];
 const goal=goalRequest?.split(/[，,。；;！？?!\n]/u).find(s=>/(?:研究|分析|调查|评估|study|research|investigate)/iu.test(s));
 const condition=acquisitionRequest?.split(/[，,。；;！？?!\n]/u).find(s=>acquisition.test(s));
 const changed=corrections.at(-1);
 const corrected=changed?.match(/(?:我指的是|更正为|改为|改成|I meant)\s*([^，,。；;！？?!\n]{1,64})/iu)?.[1];
 const append=(label:string,value:string|undefined)=>{
  if(!value||value.length>160||q.includes(value)||!safe(value)||excluded.test(value)||
   explicitDiscoverySourcePolicy(value)||releasesDiscoverySourcePolicy(value))return;
  const part=label+value;
  if(workspaceDiscoveryQuery([...parts,part].join("；")))parts.push(part);
 };
 if(!turn.focus.newTopic||turn.focus.priorUserTurns.length){
  if(goalRequest&&goalRequest!==q&&safe(goalRequest)&&!excluded.test(goalRequest)&&
    (!turn.confirmedPlace||goal?.includes(turn.confirmedPlace)))append("研究背景为",goal);
  if(acquisitionRequest&&acquisitionRequest!==q&&safe(acquisitionRequest)&&!excluded.test(acquisitionRequest)&&
    !acquisition.test(q))append("此前获取要求为",condition);
  if(changed&&changed!==q&&safe(changed)&&!excluded.test(changed))append("用户更正为",corrected);
 }
 return workspaceDiscoveryQuery(parts.join("；"));
}

/** A proposal only. The ordinary phase ledger, capability check, frozen range,
 * action admission and discovery worker still own dispatch and the receipt. */
export function firstMaterialDecision(input:RuntimeActionAdapterInput,turn:V12Turn):RuntimeActionDecision|undefined{
 const {context,binding}=input;
 const q=context.body?.query?.trim();
 if(binding.adapter.revision!==evidenceContinuityRevision||!binding.capabilities.includes("find_materials")||
    binding.conversationId!==context.conversationId||context.body?.conversationId!==binding.conversationId||
    context.independentDiscoveryBlocked||context.body?.serverExecutorInput?.selectedContext?.selectedAnswer||
    input.phase!==0||input.prior.length||input.receipts.length||input.requestedReceipts?.length||
    input.catalogueReceipts?.length||input.humanAnswer!==undefined||input.decisionCorrection||
    !q||!safe(q)||!workspaceDiscoveryQuery(q)||excludesLookup(q)||localMaterialsOnly(q)||turn.mode!=="open"||turn.explicitBatch||
    !needsCatalogue(q,turn.focus))return;
 const authority=researchEvidenceAuthority(q,{action:"search",targets:[]});
 if(!authority.allowDiscovery)return;
 const history=turn.focus.priorUserTurns.map(text=>({role:"user",text}));
 if(!releasesDiscoverySourcePolicy(q)&&history.some(t=>localMaterialsOnly(t.text)))return;
 const scope=discoverySourceAuthority(q,history);
 if(!scope||scope.inheritedQuestion||scope.policy&&
    (scope.policy.sources[0]==="web"||!scope.policy.sources.some(s=>s==="paper"||s==="haina")))return;
 if(binding.discoverySourceAuthority&&!isDeepStrictEqual(binding.discoverySourceAuthority,scope))return;
 const query=catalogueQuery(q,turn);
 if(!query||!safe(query)||!isDeepStrictEqual(explicitDiscoverySourcePolicy(query),authority.sourcePolicy))return;
 try{assertPublicAnswerSafe(query);}catch{return;}
 return {kind:"operations",operations:[{action:{capability:"find_materials",query},completion:"await-result",cancelScope:"run"}]};
}
