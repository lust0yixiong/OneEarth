import {discoverySourceNames} from "../src/domain/discovery-source-policy";
import {compactManifestIndex} from "../src/domain/read-evidence";
import {readResearchReceiptDiagnostic,type ResearchReceiptChannel,type ResearchReceiptDiagnostic} from "../src/domain/research-receipt";
import {validAvailableSourceLocator,validSourceReadLocatorResult} from "../src/domain/source-read-locator";
import type {SearchRun,WebHit} from "../src/domain/types";
import {publicPage} from "./fetch-pages";
import {modelSafeText,modelUrlLocator} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";

type Stage=ResearchReceiptDiagnostic["stage"];
const readEngines=["DeepSeek Fetch","原站读取","PDF 原文"];
const searchEngines=["Bing","DuckDuckGo","DataCite","Codex Web","DeepSeek Search"];
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;

/** Interpret provider failures into a closed public vocabulary. Provider/CDN
 * diagnostics, transport headers and other arbitrary strings stay private. */
export function researchFailure(stage:Stage,error:unknown):ResearchReceiptDiagnostic{
 const message=typeof error==="string"?error:error instanceof Error?error.message:"";
 const failure=error instanceof Error?error as Error&{status?:unknown;code?:unknown;reason?:unknown}:undefined;
 const status=failure?.status;
 const http=typeof status==="number"&&Number.isInteger(status)&&status>=400&&status<=599
  ?status:Number(/(?:\bHTTP\s+|\bstatus\s*[:=]?\s*)([45]\d\d)\b/iu.exec(message)?.[1])||undefined;
 const reason:ResearchReceiptDiagnostic["reason"]=
  failure?.reason==="SUBMISSION_UNCONFIRMED"||failure?.code==="WEB_TOOL_OUTCOME_UNKNOWN"?"outcome-unknown":
  failure?.reason==="REPLAY_NOT_AUTHORIZED"||failure?.code==="WEB_TOOL_GRANT_ENDED"?"grant-unavailable":
  failure?.code==="WEB_TOOL_RESULT_LIMIT"?"receipt-limit":
  failure?.code==="ISOLATED_EGRESS_DENIED"||/\bISOLATED_EGRESS_DENIED\b/u.test(message)?"egress-denied":
  failure?.code==="WEB_TOOL_TIMEOUT"||failure?.name==="TimeoutError"||/(?:超时|\btimed?\s*out\b|\btimeout\b)/iu.test(message)||http===408||http===504?"timeout":
  http===401||http===403?"access-denied":http===429?"rate-limited":
  /未配置公开网络|工具执行通道暂时不可用|运行时公开网络工具不可用/u.test(message)?"tool-unavailable":
  /(?:未配置|无可用).{0,10}(?:授权|工具)|未提供.{0,12}授权/u.test(message)?"grant-unavailable":
  http!==undefined&&http>=500||/无法连接|域名解析失败|网络重置|连接失败|\bfetch failed\b|\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND)\b/iu.test(message)?"upstream-unavailable":
  "request-failed";
 return {stage,reason,...(http!==undefined?{httpStatus:http}:{})};
}

// An older producer may have counted partial runs as completed searches.
// Only downgrade a contradictory success; never grant a missing channel.
export function reconcileWebChannel(channel:ResearchReceiptChannel,searches:readonly SearchRun[]):ResearchReceiptChannel{
 if(channel.source!==discoverySourceNames.web||channel.status!=="done")return channel;
 const incomplete=searches.filter(run=>run.status!=="done");
 if(!incomplete.length)return channel;
 const diagnostic=incomplete.map(run=>readResearchReceiptDiagnostic(run.diagnostic)).find(Boolean)
  ??channel.diagnostic??researchFailure("search",incomplete[0].error);
 return {...channel,status:channel.count>0?"partial":"failed",diagnostic};
}

export function projectResearchChannels(input:unknown,searches:readonly SearchRun[]=[]):ResearchReceiptChannel[]{
 if(!Array.isArray(input))return [];
 const rows=new Map<string,ResearchReceiptChannel>(),seen=new Set<string>();
 for(const row of input.slice(0,8)){
  const source=receiptText(row?.source,100);
  if(!source)continue;
  if(seen.has(source)){rows.delete(source);continue;}
  seen.add(source);
  if(!count(row.count)||!["done","partial","failed","not_requested"].includes(row.status))continue;
  const stage=source===discoverySourceNames.web?"search":"catalogue";
  const detail=typeof row.detail==="string"?row.detail:"";
  let diagnostic=readResearchReceiptDiagnostic(row.diagnostic);
  if(!diagnostic&&row.status==="not_requested"&&detail){
   const reason=/超出本轮限定/u.test(detail)?"source-excluded":/先行来源未确认/u.test(detail)?"fallback-not-confirmed":
    /优先来源已返回/u.test(detail)?"preferred-source-matched":/未请求：.*(?:无|规划失败)/u.test(detail)?"planning-incomplete":undefined;
   if(reason)diagnostic={stage:"planning",reason};
  }
  if(!diagnostic&&["failed","partial"].includes(row.status)){
   const failures=searches.flatMap(run=>readResearchReceiptDiagnostic(run.diagnostic)??[]);
   const distinctive=failures.find(fact=>fact.reason==="egress-denied")??failures[0];
   diagnostic=stage==="search"&&distinctive?distinctive:researchFailure(stage,detail);
  }
  rows.set(source,{source,status:row.status,count:row.count,...(diagnostic?{diagnostic}:{}),...(row.truncated===true?{truncated:true}:{})});
 }
 return [...rows.values()].map(channel=>reconcileWebChannel(channel,searches));
}

function receiptText(value:unknown,limit:number){
 if(typeof value!=="string")return;
 const text=modelSafeText(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,"").trim().slice(0,limit);
 try{assertPublicAnswerSafe(text);if(text)return text;}catch{/* An internal locator may not enter a public receipt. */}
}
function receiptUrl(value:unknown){
 if(typeof value==="string"&&value.length<=2500&&value===modelUrlLocator(value))return publicPage(value);
}
function projectHit(hit:WebHit,originalReadUrl:string|undefined):WebHit|undefined{
 const url=receiptUrl(hit?.url),title=receiptText(hit?.title,240);
 if(!url||!title)return;
 const stage=hit.stage;
 const excerpt=stage==="page-excerpt"||stage==="pdf-excerpt"||stage==="abstract"?receiptText(hit.pageExcerpt,8000):undefined;
 const locatorResults=excerpt&&stage!=="abstract"&&Array.isArray(hit.locatorResults)?hit.locatorResults.slice(0,4).flatMap(raw=>{
  if(!raw||!validSourceReadLocatorResult(raw,{kind:raw.kind,value:raw.value},url)||receiptText(raw.value,120)!==raw.value)return [];
  const label=receiptText(raw.label,240),href=receiptUrl(raw.href),text=receiptText(raw.excerpt,4600);
  if(raw.status==="found"&&!text)return [];
  return [{kind:raw.kind,value:raw.value,status:raw.status,...(label?{label}:{}),...(href?{href}:{}),...(text?{excerpt:text}:{})}];
 }):undefined;
 const availableLocators=excerpt&&stage!=="abstract"&&Array.isArray(hit.availableLocators)?hit.availableLocators.slice(0,8).flatMap(raw=>{
  if(!validAvailableSourceLocator(raw,url)||receiptText(raw.value,120)!==raw.value)return [];
  const label=receiptText(raw.label,240),href=receiptUrl(raw.href);
  return [{kind:raw.kind,value:raw.value,...(label?{label}:{}),...(href?{href}:{})}];
 }):undefined;
 const index=excerpt&&stage!=="abstract"?compactManifestIndex(hit.manifestIndex):undefined;
 const names=index?.names.filter(name=>receiptText(name,240)===name);
 const sourceAlternates=Array.isArray(hit.sourceAlternates)?hit.sourceAlternates.slice(0,4).flatMap(item=>{
  const locator=receiptUrl(item?.url);
  if(!locator||item.mediaType!=="application/pdf"&&item.mediaType!=="application/xml"||
   item.relation!=="citation_pdf_url"&&item.relation!=="alternate")return [];
  return [{url:locator,mediaType:item.mediaType,relation:item.relation}];
 }):undefined;
 const version=receiptText(hit.version,120),doi=receiptText(hit.doi,160),publisher=receiptText(hit.publisher,160);
 const revision=originalReadUrl&&stage==="page-excerpt"&&excerpt&&hit.sourceRevision?.basis==="original-html-metadata"?hit.sourceRevision:undefined;
 const revisionTitle=receiptText(revision?.title,360),revisionValue=receiptText(revision?.version,120);
 const resolvedUrl=receiptUrl(revision?.resolvedUrl);
 const sourceRevision=revision&&revisionTitle&&revisionTitle===revision.title&&revisionValue&&revisionValue===revision.version&&
  resolvedUrl&&resolvedUrl===originalReadUrl?
  {title:revisionTitle,version:revisionValue,resolvedUrl,basis:"original-html-metadata" as const}:undefined;
 const declaredTitle=originalReadUrl&&stage==="page-excerpt"&&excerpt&&hit.readBy==="platform"?receiptText(hit.sourceDocumentTitle,360):undefined;
 const sourceDocumentTitle=declaredTitle===hit.sourceDocumentTitle?declaredTitle:undefined;
 const evidenceNotice=receiptText(hit.evidenceNotice,800);
 const readAt=excerpt&&typeof hit.readAt==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(hit.readAt)?hit.readAt:undefined;
 const originalLength=count(hit.previousSourceExcerptLength)?hit.previousSourceExcerptLength:
  typeof hit.pageExcerpt==="string"?hit.pageExcerpt.trim().length:undefined;
 const excerptTruncated=excerpt&&originalLength!==undefined&&originalLength>excerpt.length;
 return {url,title,snippet:receiptText(hit.snippet,800)??"",stage:excerpt?stage:"search-snippet",...(excerpt?{pageExcerpt:excerpt}:{}),
  ...(excerptTruncated?{previousExcerptTruncated:true,previousSourceExcerptLength:originalLength}:{}),
  ...(hit.readBy==="user"||hit.readBy==="platform"?{readBy:hit.readBy}:{}),
  ...(hit.discoveredBy==="user"||hit.discoveredBy==="assistant"?{discoveredBy:hit.discoveredBy}:{}),
  ...(hit.previousRead===true?{previousRead:true}:{}),
  ...(locatorResults&&(locatorResults.length||originalReadUrl&&hit.readBy==="platform")?{locatorResults}:{}),
  ...(availableLocators?.length?{availableLocators}:{}),...(readAt?{readAt}:{}),
  ...(sourceAlternates?.length?{sourceAlternates}:{}),...(evidenceNotice?{evidenceNotice}:{}),
  ...(index&&names?{manifestIndex:{...index,names,namesComplete:index.namesComplete&&names.length===index.names.length}}:{}),
  ...(version?{version}:{}),...(sourceRevision?{sourceRevision}:{}),...(sourceDocumentTitle?{sourceDocumentTitle}:{}),...(doi?{doi}:{}),...(publisher?{publisher}:{}),
  ...(hit.referenceType==="data"||hit.referenceType==="paper"||hit.referenceType==="web"?{referenceType:hit.referenceType}:{})};
}

export function projectWebSearches(input:unknown){
 if(!Array.isArray(input))return {searches:[] as SearchRun[],truncated:false};
 const searches:SearchRun[]=[];
 let remaining=24,truncated=input.length>32;
 for(const run of input.slice(0,32) as SearchRun[]){
  if(!run||![...searchEngines,...readEngines].includes(run.engine)||!Array.isArray(run.hits)||
   !["running","done","failed","partial"].includes(run.status)){truncated=true;continue;}
  const kind=readEngines.includes(run.engine)?"source-read":"search";
  const query=kind==="source-read"?receiptUrl(run.query):receiptText(run.query,1200);
  if(!query){truncated=true;continue;}
  const requestUrl=receiptUrl(run.requestUrl);
  const originalRead=run.engine==="原站读取"&&(run.status==="done"||run.status==="partial");
  const hits=run.hits.slice(0,remaining).flatMap(hit=>{
   const saved=projectHit(hit,originalRead&&publicPage(hit?.url)===query?requestUrl:undefined);
   return saved?[saved]:[];
  });
  remaining-=hits.length;
  const found=kind==="search"?run.hits.length:run.hits.filter(hit=>!!hit?.pageExcerpt&&(hit.stage==="page-excerpt"||hit.stage==="pdf-excerpt")).length;
  const resultCount=count(run.resultCount)?run.resultCount:found;
  const clipped=run.truncated===true||hits.length!==run.hits.length||
   hits.some(hit=>hit.previousExcerptTruncated===true||hit.manifestIndex?.namesComplete===false);
  truncated||=clipped;
  const diagnostic=readResearchReceiptDiagnostic(run.diagnostic)??(run.status==="failed"?researchFailure(kind,run.error)
   :kind==="source-read"&&(run.status==="done"||run.status==="partial")?(hits.some(hit=>hit.locatorResults?.some(location=>location.status!=="found"))
    ?{stage:kind,reason:"locations-incomplete"} as const:(resultCount??found)===0?{stage:kind,reason:"not-read"} as const:undefined):undefined);
  const status=kind==="source-read"&&run.status==="done"&&diagnostic?.reason==="locations-incomplete"&&found>0?"partial":run.status;
  searches.push({engine:run.engine,query,status,hits,...(requestUrl?{requestUrl}:{}),
   kind,resultCount,...(clipped?{truncated:true}:{}),...(diagnostic?{diagnostic}:{}),
   ...(count(run.elapsedMs)?{elapsedMs:run.elapsedMs}:{}),...(count(run.total)?{total:run.total}:{})});
 }
 return {searches,truncated};
}
