export const researchReceiptStages=["planning","scope","authorization","delegation","catalogue","search","source-read","projection"] as const;
export const researchReceiptReasons=[
 "awaiting-input","source-excluded","fallback-not-confirmed","preferred-source-matched","planning-incomplete","scope-unverified",
 "tool-unavailable","grant-unavailable","separate-web-action","prior-web-zero","binding-mismatch","outcome-unknown","egress-denied","timeout","access-denied",
 "rate-limited","upstream-unavailable","request-failed","not-read","locations-incomplete","receipt-limit",
] as const;

export type ResearchReceiptDiagnostic={
 stage:typeof researchReceiptStages[number];
 reason:typeof researchReceiptReasons[number];
 httpStatus?:number;
};
export type ResearchReceiptChannel={
 source:string;
 status:"done"|"partial"|"failed"|"not_requested";
 count:number;
 diagnostic?:ResearchReceiptDiagnostic;
 projectedCount?:number;
 truncated?:true;
};

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;

export function readResearchReceiptDiagnostic(value:unknown):ResearchReceiptDiagnostic|undefined{
 if(!object(value))return;
 const stage=researchReceiptStages.find(item=>item===value.stage);
 const reason=researchReceiptReasons.find(item=>item===value.reason);
 const status=value.httpStatus;
 if(!stage||!reason||status!==undefined&&(!count(status)||status<400||status>599))return;
 return {stage,reason,...(typeof status==="number"?{httpStatus:status}:{})};
}
export function readResearchReceiptChannels(value:unknown):ResearchReceiptChannel[]|undefined{
 if(!Array.isArray(value)||value.length>8)return;
 const channels:ResearchReceiptChannel[]=[],sources=new Set<string>();
 for(const row of value){
  if(!object(row)||typeof row.source!=="string"||!row.source.trim()||row.source.length>100||
   /[\u0000-\u001f\u007f]/u.test(row.source)||sources.has(row.source)||!count(row.count)||
   (row.status!=="done"&&row.status!=="partial"&&row.status!=="failed"&&row.status!=="not_requested"))return;
  const diagnostic=readResearchReceiptDiagnostic(row.diagnostic);
  if(row.diagnostic!==undefined&&!diagnostic||row.projectedCount!==undefined&&(!count(row.projectedCount)||row.projectedCount>row.count)||
   row.truncated!==undefined&&row.truncated!==true)return;
  sources.add(row.source);
  channels.push({source:row.source,status:row.status,count:row.count,...(diagnostic?{diagnostic}:{}),
   ...(typeof row.projectedCount==="number"?{projectedCount:row.projectedCount}:{}),...(row.truncated===true?{truncated:true}:{})});
 }
 return channels;
}
