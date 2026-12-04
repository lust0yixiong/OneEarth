import {isDeepStrictEqual} from "node:util";
import {explicitDiscoverySourcePolicy,parseDiscoverySourcePolicy,releasesDiscoverySourcePolicy,type DiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {modelSafeText} from "./model-context-safety";
import {changesTopic} from "./plan-adaptation";

/** Null records an explicitly open delegation. An omitted field retains
 * the behavior of callers and operation rows created before this contract. */
export type DiscoverySourceAuthority={version:1;question:string;policy:DiscoverySourcePolicy|null;inheritedQuestion?:string};
type HistoryEntry={role:string;text:string};
const safeQuestion=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=4000&&modelSafeText(value)===value;
const releases=(text:string)=>changesTopic(text)||releasesDiscoverySourcePolicy(text);
export const changesDiscoverySourceScope=(text:string)=>!!explicitDiscoverySourcePolicy(text)||releases(text);

export function discoverySourceAuthority(original:unknown,history:HistoryEntry[]=[],parent?:DiscoverySourceAuthority):DiscoverySourceAuthority|undefined{
 if(!safeQuestion(original))return;
 const explicit=explicitDiscoverySourcePolicy(original);
 if(explicit||releases(original))return {version:1,question:original,policy:explicit??null};
 if(parent){
  if(!parent.policy)return {version:1,question:original,policy:null};
  return {version:1,question:original,policy:parent.policy,inheritedQuestion:parent.inheritedQuestion??parent.question};
 }
 const boundary=history.filter(turn=>turn.role==="user").map(turn=>turn.text).reverse()
  .find(text=>safeQuestion(text)&&(explicitDiscoverySourcePolicy(text)||releases(text)));
 const inherited=boundary?explicitDiscoverySourcePolicy(boundary):undefined;
 return {version:1,question:original,policy:inherited??null,...(inherited?{inheritedQuestion:boundary}:{})};
}

export function readDiscoverySourceAuthority(value:unknown):DiscoverySourceAuthority|undefined{
 if(!value||typeof value!=="object"||Object.keys(value).some(key=>!["version","question","policy","inheritedQuestion"].includes(key))||
    !("version" in value)||value.version!==1||!("question" in value)||!("policy" in value))return;
 const inherited="inheritedQuestion" in value?value.inheritedQuestion:undefined;
 if(inherited!==undefined&&!safeQuestion(inherited))return;
 const authority=discoverySourceAuthority(value.question,inherited?[{role:"user",text:inherited}]:[]);
 if(!authority)return;
 const policy=value.policy===null?null:parseDiscoverySourcePolicy(value.policy);
 if(authority.inheritedQuestion===inherited&&isDeepStrictEqual(authority.policy,policy))return authority;
}


/** A refined query cannot establish a zero-hit fallback for the broader
 * user question that granted that fallback. */
export function discoveryFallbackQuestion(authority:DiscoverySourceAuthority|undefined){
 if(authority?.policy?.mode==="restricted"&&authority.policy.fallback==="no_match")
  return authority.inheritedQuestion??authority.question;
}

export function discoveryWebFirstQuestion(authority:DiscoverySourceAuthority|undefined,question:string){
 return authority?.inheritedQuestion??authority?.question??modelSafeText(question).trim();
}
