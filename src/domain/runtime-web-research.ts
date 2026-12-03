import {parseSourceReadLocators,type SourceReadLocator} from "./source-read-locator";
import type {SearchRun} from "./types";
import type {ResearchReceiptChannel,ResearchReceiptDiagnostic} from "./research-receipt";

export type RuntimeWebResearchProposal={mode:"search";query:string}|{mode:"read";sources:{url:string;locators?:SourceReadLocator[]}[]};
export type RuntimeWebResearchResult={searchCounts?:{recordedAttempts:number;distinctEngines:number;engines:{engine:string;attempts:number}[]};mode:RuntimeWebResearchProposal["mode"];searches:SearchRun[];complete:boolean;
 receiptVersion?:1;channels?:ResearchReceiptChannel[];diagnostic?:ResearchReceiptDiagnostic;truncated?:true};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
export function readRuntimeWebResearchProposal(value:unknown):RuntimeWebResearchProposal|undefined{
 if(!object(value)||Object.keys(value).length!==2)return;
 if(value.mode==="search"&&text(value.query,1200))return {mode:value.mode,query:value.query.trim()};
 if(value.mode!=="read"||!Array.isArray(value.sources)||!value.sources.length||value.sources.length>3)return;
 const sources:Extract<RuntimeWebResearchProposal,{mode:"read"}>["sources"]=[];
 for(const source of value.sources){
  if(!object(source)||Object.keys(source).some(key=>key!=="url"&&key!=="locators")||!text(source.url,2000)||sources.some(item=>item.url===source.url))return;
  const locators=source.locators===undefined?undefined:parseSourceReadLocators(source.locators);
  if(source.locators!==undefined&&!locators)return;
  sources.push({url:source.url,...(locators?{locators}:{})});
 }
 return {mode:value.mode,sources};
}
