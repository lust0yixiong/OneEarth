import {assessTimeFit,fitEligible,validFitRequest,validSpaceFit} from "./spatial-fit";
import {onlyFields,publicComparisonList} from "./comparison-wire";
import {hasAccount,canShowSource} from "./account-runtime";
import {sameOriginRequest} from "./same-origin-request";
import type {AccessPage,AccessQuery,QueryHighlight,QueryHighlightInput} from "./data-access";
function readHighlight(input:QueryHighlightInput,value:unknown):QueryHighlight{
  const unavailable={state:"unavailable"} as const;
  if(!value||typeof value!=="object"||Array.isArray(value))return unavailable;
  const row=value as QueryHighlight;
  if(row.state==="unsupported"||row.state==="expired"||row.state==="unavailable")return {state:row.state};
  if(row.state!=="ready"||!onlyFields(row,["state","queryId","coverageRevision","head","grid","hits","partial"])||
    !onlyFields(row.head,["generation","revision"])||!onlyFields(row.grid,["system","key","n","label"])||
    row.grid.label!==undefined&&row.grid.label!=="H3 R"+input.grid.n||
    row.partial!==undefined&&(row.partial!==true||input.allowPartial!==true)||
    typeof row.queryId!=="string"||!/^[a-f0-9]{64}$/u.test(row.queryId)||
    input.queryId!==undefined&&input.queryId!==row.queryId||row.coverageRevision!==input.coverageRevision||
    row.head?.generation!==input.head.generation||row.head?.revision!==input.head.revision||
    row.grid?.system!==input.grid.system||row.grid?.key!==input.grid.key||row.grid?.n!==input.grid.n||
    !Array.isArray(row.hits)||new Set(row.hits).size!==row.hits.length||row.hits.some(cell=>!input.cells.includes(cell)))return unavailable;
  return {state:"ready",queryId:row.queryId,head:input.head,coverageRevision:input.coverageRevision,grid:input.grid,hits:row.hits,...(row.partial?{partial:true as const}:{})};
}
export async function readAccessPage(query:AccessQuery,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<AccessPage>{
  const response=await sameOriginRequest("/api/data-access/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(query),signal},fetcher);
  const result=await response.json();
  if(!response.ok)throw Error(result.error||"数据索引暂时无法读取。");
  if(!Array.isArray(result.rows)||result.rows.length>query.limit||!Number.isSafeInteger(result.total)||result.total<0||
    !Number.isSafeInteger(result.page)||!Number.isSafeInteger(result.pages)||!result.counts||
    ![result.counts.entities,result.counts.clues,result.counts.timely].every(n=>Number.isSafeInteger(n)&&n>=0)||
    result.rows.some((r:AccessPage["rows"][number])=>!r.key||!r.asset?.id||typeof r.asset.title!=="string"||!Array.isArray(r.ids)||!Array.isArray(r.relatedIds)))
    throw Error("数据索引返回的分页信息无效。");
  if (hasAccount() && (result.rows as AccessPage["rows"]).some(row=>row.observation ||
    row.asset.id?.startsWith("constellation:") || row.asset.origins?.includes("constellation") ||
    (row.asset.url && !canShowSource(row.asset.url)))) throw Error("当前账号无法读取含未归属观测的列表。");
  if(query.highlight&&result.highlight!==undefined)result.highlight=readHighlight(query.highlight,result.highlight);
  else delete result.highlight;
  if(query.comparison)result.comparison=publicComparisonList(result.comparison);
  else delete result.comparison;
  for(const row of result.rows as AccessPage["rows"]){
    const request=query.fit, fit=row.fit;
    if(!request||!validFitRequest(request)||!fit||fit.cellId!==request.selection.id||
      fit.coverageRevision!==request.coverageRevision||!validSpaceFit(fit.space)){
      delete row.fit;
      continue;
    }
    const asset=row.asset;
    const current=fit.space.status!=="unavailable"&&fit.space.status!=="expired"&&fitEligible(asset);
    const time=assessTimeFit(current?asset.profile:undefined,request.utcWindow);
    row.fit={cellId:fit.cellId,coverageRevision:fit.coverageRevision,time,
      space:current?fit.space:{status:fit.space.status==="expired"?"expired":"unavailable",basis:"unknown"}};
  }
  return result;
}
