import {answerBlocks,splitCatalogueTimeEvidence} from "../src/domain/answer-blocks";
import {materialLinkDisplay} from "../src/domain/web-material";
import {hasReadWebExcerpt} from "../src/domain/web-preview";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {readWorkspaceDiscoveryResult,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import type {RuntimeActionContext} from "./runtime-action-domain";
import {publicPage} from "./fetch-pages";
import {researchThread,threadFocus} from "./runtime-action-thread";

const tableRequest=/(?:原表|上表|这张表|上轮表|上一张表|表[中内里]|表格中|所选行|选中行|selected rows?|original table)/iu;
const existing=/(?:已有|现有|刚才|上[一轮次]|前面|刚查|已找到|这些|原来(?!的?问题)|本批|这批|current|existing|previous)[^，,。；;！？?!\n]{0,12}(?:资料|数据|结果|条目|产品|候选|清单|datasets?|results?)/iu;
const expand=/(?:另找|再找|重新(?:查|搜|检索)|补查|扩[大展]|新增|再搜|刷新|search again|refresh|new candidates)/iu;
const confined=/(?:只|仅|限于|不要新增|不得增加|不引入|不再找|only|solely)/iu;

type WebState={operationId:string;stepId:string;url?:string;kind:"page"|"pdf"|"search";
 state:"read"|"partial"|"failed"|"not-read"|"unverified"|"lead"|"empty";reason?:string};
function webStates(receipts:RuntimeActionReceipt[]){
 const states=new Map<string,WebState>();
 for(const receipt of receipts){
  if(receipt.status==="cancelled")continue;
  const result=receipt.capability==="research_web"?receipt.result:
   receipt.capability==="find_materials"?receipt.result?.webResearch:undefined;
  if(!result)continue;
  const {operationId,stepId}=receipt;
  for(const [index,run] of result.searches.entries()){
   const key=JSON.stringify([operationId,stepId,index]);
   if(states.has(key))continue;
   const reason=run.diagnostic?.reason;
   const failed=run.status==="failed"||run.status==="running";
   if(result.mode!=="read"||run.kind==="search"){
    states.set(key,{operationId,stepId,kind:"search",state:failed?"failed":run.status==="partial"?"partial":
     run.hits.length?"lead":"empty",reason});
    continue;
   }
   const url=publicPage(run.query);
   const hit=url&&!failed?run.hits.find(h=>publicPage(h.url)===url&&h.readBy==="platform"&&!h.previousRead&&
    run.kind==="source-read"&&(run.engine==="PDF 原文"?h.stage==="pdf-excerpt":h.stage==="page-excerpt")&&hasReadWebExcerpt(h)):undefined;
   const partial=run.status==="partial"||run.truncated||hit?.locatorResults?.some(x=>x.status!=="found");
   states.set(key,{operationId,stepId,url,kind:run.engine==="PDF 原文"||hit?.stage==="pdf-excerpt"?"pdf":"page",
    state:failed?"failed":hit?(partial?"partial":"read"):run.hits.some(h=>hasReadWebExcerpt(h))?"unverified":"not-read",reason});
  }
 }
 return [...states.values()];
}

function priorTable(input:RuntimeActionPublicInput){
 const selected=input.authorized?.selectedContext?.selectedAnswer;
 if(selected)return selected.data;
 if(!tableRequest.test(input.query??""))return;
 const text=input.authorized?.researchContext?.latestDelivery;
 if(!text)return;
 const tables=splitCatalogueTimeEvidence(answerBlocks(materialLinkDisplay(text))).prose.filter(b=>b.kind==="table");
 if(tables.length!==1||tables[0].rows.length<2||JSON.stringify(tables[0].rows).length>3200)return;
 return tables[0].rows;
}

export type V12Turn=ReturnType<typeof buildResearchTurn>;
export function buildResearchTurn(input:RuntimeActionPublicInput,context:Pick<RuntimeActionContext,"researchThread"|"selectedDiscovery">){
 const {authorized,session,catalogueFacts}=input;
 const query=input.query??"";
 const thread=context.researchThread??researchThread(query,authorized??{},session.conversationId);
 const focus=threadFocus(thread,query);
 const selected=authorized?.selectedContext;
 const table=focus.newTopic&&!thread.turns.length&&!selected?.selectedAnswer?undefined:priorTable(input);
 const asksTable=tableRequest.test(query)||!!selected?.selectedAnswer;
 const locked=asksTable&&(!expand.test(query)||confined.test(query));
 const reuse=locked||existing.test(query)&&!expand.test(query);
 const receipts=[...input.receipts,...(input.requestedReceipts??[])];
 const web=webStates(receipts);
 const batches=new Map<string,{operationId:string;result:WorkspaceDiscoveryResult;current:boolean}>();
 function add(operationId:string,result:WorkspaceDiscoveryResult,current:boolean){
  batches.set(JSON.stringify([operationId,result.batchId]),{operationId,result,current});
 }
 for(const [i,material] of (authorized?.materials??[]).entries()){
  const link=authorized?.materialContexts?.[i];
  const result=readWorkspaceDiscoveryResult(material);
  if(link&&result&&(!link.batchId||link.batchId===result.batchId)&&link.researchRevision===authorized?.researchState.revision)
   add(link.operationId,result,false);
 }
 for(const r of receipts)if(r.capability==="find_materials"&&r.status!=="cancelled"){
  const result=readWorkspaceDiscoveryResult(r.result);
  if(result)add(r.operationId,result,true);
 }
 const list=[...batches.values()];
 const pin=context.selectedDiscovery;
 const selectedBatch=pin?batches.get(JSON.stringify([pin.operationId,pin.batchId])):undefined;
 const prior=list.filter(b=>!b.current&&!thread.beforeReset?.includes(b.operationId));
 const last=pin?selectedBatch:prior.at(-1);
 const fresh=list.filter(b=>b.current);
 const active=pin||reuse&&last?(last?[last]:[]):fresh.length?fresh:last?[last]:[];
 const rows=table?.slice(1)??[];
 const entries=catalogueFacts?.entries??[];
 const candidates=entries.flatMap(entry=>{
  const origin=entry.sourceReceipt;
  if(!origin)return [];
  const batch=active.find(b=>b.operationId===origin.operationId&&b.result.batchId===origin.batchId);
  if(!batch)return [];
  const row=batch.result.items.findIndex(item=>item.kind==="dataset"&&item.id===entry.entryId);
  if(row<0)return [];
  const item=batch.result.items[row];
  // A displayed name is not identity. Only a complete ID links a prior table
  // to an authorized catalogue occurrence.
  const tableMember=rows.some(cells=>cells.some(cell=>cell===item.id||cell.includes("（"+item.id+"，")));
  if(locked&&(!table||!tableMember))return [];
  const added=batch.current&&prior.length>0&&!prior.some(b=>b.result.items.some(old=>old.kind===item.kind&&old.id===item.id));
  return [{...origin,ref:entry.ref,row:row+1,entryId:item.id,from:batch.current?"current":"previous",added,
   versionStatus:entry.versionStatus,catalogueAccess:item.catalogue?.access??"unknown",
   reportedCoverage:item.catalogue?.reportedCoverage,reportedUtcWindow:entry.reportedUtcWindow,
   reportedLicense:item.catalogue?.license,publisher:item.catalogue?.publisher,reportedYears:entry.reportedYears,
   sample:"unverified" as const,download:"unverified" as const}];
 });
 // Do not let a publication naming a dataset inherit the catalogue access or
 // observation status of that dataset. Every lead retains its own paper row.
 const literature=active.flatMap(({operationId,result})=>result.items.flatMap((item,index)=>{
  if(item.kind!=="paper"&&item.catalogue?.level!=="literature-index")return [];
  if(locked&&!rows.some(row=>row.includes(item.id)))return [];
  return [{operationId,batchId:result.batchId,row:index+1,paperEntry:item.id,reportedProduct:item.catalogue?.datasetTitle,
   reportedDoi:item.catalogue?.datasetDoi,reportedLicense:item.catalogue?.license,download:"unverified" as const}];
 })).slice(0,24);
 const uncertain=input.prior.some(p=>p.receiptSummaries.some(r=>
   (r.capability==="research_web"||r.capability==="find_materials")&&(r.status!=="complete"||r.facts?.complete===false)))||
  list.some(({result})=>!result.complete||result.truncated||result.channels?.some(r=>r.status==="failed"||r.status==="partial"))||
  receipts.some(r=>["find_materials","query_catalogue","research_web"].includes(r.capability)&&r.status!=="complete")||
  web.some(r=>r.state==="failed"||r.state==="partial"||r.state==="not-read"||r.state==="unverified");
 const earlierAttempts=input.prior.flatMap(p=>p.receiptSummaries.filter(r=>r.capability==="research_web"||r.capability==="find_materials")
  .map(r=>({phase:p.phase,operationId:r.operationId,status:r.status,batchId:r.facts?.batchId,complete:r.facts?.complete,results:r.facts?.runs}))).slice(-8);
 const confirmed=selected?.selectedScope?.researchRevision===authorized?.researchState.revision?selected?.selectedScope:undefined;
 return {focus,earlierAttempts,scopeSource:confirmed?.source??"unconfirmed",researchRevision:authorized?.researchState.revision,
  ...(confirmed?{confirmedPlace:confirmed.place,coverageRevision:confirmed.coverageRevision}:{}),
  mode:locked?"table-only":reuse?"existing":"open",table,explicitBatch:pin,literature,
  activeBatches:active.map(b=>({operationId:b.operationId,batchId:b.result.batchId,query:b.result.query,complete:b.result.complete,
   truncated:!!b.result.truncated})),candidates,web,uncertain};
}

export const researchTurnInstructions=String.raw`
researchTurn 由当前会话的用户原话和授权回执投影。原话中的问题、例子与假说均非证实事实。按以下顺序决策：
1. 本轮明确要求优先。回到原任务或短追问时恢复 focus.opening 的区域、研究目标，结合 previous 解释省略语，继承最新 corrections、acquisitionRequest 和已确认条件。后来的更正取代冲突说法，要求区分两个术语不代表指定其一；不要把两者拼接成同一机制。换题后不沿用旧任务。保留用户原话，疑似错字仅作待确认解释。文字区域不自动成为空间选区，当前范围只认 researchState 和 selectedScope。未指定时段保持未定。
2. 有授权且需要寻找数据、下载入口或具体观测指标时，先用 find_materials 取得目录候选，research_web 只补充官网和原文证据。已有目录回执时先用原批次，只有新变量、新时空条件、确切证据缺口或用户要求才新增查询。检索提案写全原区域、用途、当前观测类型和获取限制，不要把整段私有历史外发。新旧观测可对照但不等价。目录查询失败、部分命中和没有该资料分开。不要为超时来源反复发相同操作。只查网页或原表、禁止独立查找、指定来源顺序时，严格遵守该边界。
3. table-only 只讨论 table 原行，按原行名答；缺表、歧义或缺行先澄清。existing 优先沿用原批次，不增加产品。表格只供指代，不是实测。推荐目录产品用 [[来源:N]]，N 取 candidates.ref，逐项说能约束什么、还缺什么。新来源要标注新增和出处。无合格候选直说缺口。
4. web 分条区分检索摘要、实读节选、部分定位、失败。介绍页不能证明其他链接、PDF 或样本读过。混合结果逐项说清。目录公开、可申请、账号下载、许可与样本读取是不同事实，未核信息不得承诺。登记覆盖与真实交集、发布年份与观测窗口分开。
5. literature 里的论文和所用产品是不同对象。产品 DOI 只能定位，reportedLicense 为登记文字，无法据此推断本账号取得文件。earlierAttempts 只表示此前操作；需引用正文时用 read_receipts 回读对应原件，勿重复联网。
6. 派生关系、唯一方法、论文归因需要支持该断言的同一原文见证。无据时只作条件推论或给可核验的替代方法。不要仅凭名称、相同时段或分辨率推断。最终回答简洁，先回答用户本轮问题，不重复整段历史。
`;
