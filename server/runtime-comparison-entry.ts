import {isDeepStrictEqual} from "node:util";
import {paperId} from "../src/domain/paper-record";
import {comparisonHash,comparisonId,comparisonTime,onlyFields} from "../src/domain/comparison-wire";
import {compareEntryItems,comparisonEntryDigest,comparisonEntryMaxBytes,comparisonEntryMaxItems,
 type ComparisonEntryItem,type ComparisonEntryQuery,type ComparisonEntryResult} from "./discovery-materials-contract";

export function validEntryQuery(input:ComparisonEntryQuery){
 if(input.entryPoint==="home")return onlyFields(input,["operation","expectedHead","query","type","source","section","entryPoint"])&&
  input.section==="clues"&&input.source==="paper"&&input.query===""&&input.type==="";
 return onlyFields(input,["operation","expectedHead","query","type","source","section"])&&input.section==="clues"&&
  (input.source===""||input.source==="paper")&&typeof input.query==="string"&&!!input.query&&input.query===input.query.trim()&&
  input.query.length<=1000&&typeof input.type==="string"&&input.type.length<=1000;
}
const text=(s:unknown)=>typeof s==="string"&&s.length>0&&s.length<=1000&&s===s.trim()&&!/[\x00-\x1f\x7f]/u.test(s);
function entry(v:unknown):v is ComparisonEntryItem{
 return onlyFields(v,["assetId","dsKey","paperId","usageId"])&&typeof v.assetId==="string"&&paperId(v.assetId)&&
  text(v.dsKey)&&text(v.paperId)&&text(v.usageId);
}
export function validEntryResult(q:ComparisonEntryQuery,value:unknown):value is ComparisonEntryResult{
 if(!onlyFields(value,["head","purpose","complete","sourceVersion","authorizationRevision","scopeId","expiresAt","entryItems","entryDigest"])||
   !isDeepStrictEqual(q.expectedHead,value.head)||value.purpose!=="comparison-geo"||value.complete!==true||
   !comparisonId(value.sourceVersion)||!comparisonId(value.authorizationRevision)||!comparisonId(value.scopeId)||
   !comparisonTime(value.expiresAt)||!comparisonHash(value.entryDigest)||!Array.isArray(value.entryItems)||
   value.entryItems.length>comparisonEntryMaxItems)return false;
 const rows=value.entryItems;
 for(const [i,row] of rows.entries())if(!entry(row)||i&&compareEntryItems(rows[i-1],row)>=0)return false;
 return comparisonEntryDigest(rows)===value.entryDigest;
}
export const loopback=(origin:string)=>/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u.test(origin)&&new URL(origin).origin===origin;
export const serviceKey=(t:unknown):t is string=>typeof t==="string"&&/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(t);
export async function readComparisonBody(response:Response):Promise<unknown>{
 const reader=response.body?.getReader();
 if(!reader)return;
 const chunks:Buffer[]=[];
 let size=0;
 try{
  if(response.redirected||!response.headers.get("cache-control")?.split(",").some(p=>p.trim()==="no-store")||
    Number(response.headers.get("content-length"))>comparisonEntryMaxBytes)return;
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>comparisonEntryMaxBytes)return;
   chunks.push(Buffer.from(value));
  }
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
 }finally{await reader.cancel().catch(()=>{});}
}
