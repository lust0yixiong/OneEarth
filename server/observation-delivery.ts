import {isDeepStrictEqual} from "node:util";
import {validObservationMaterial} from "../src/domain/observation-material";
import type {RuntimeObservationTarget} from "../src/domain/runtime-action";
import {provenanceForBinding,type ObservationArtifactSource} from "../src/domain/observation-source";
import type {ObservationDeliveryView} from "../src/domain/observation-delivery";
import type {AnswerReference,DiscoveryResponse} from "../src/domain/types";
import {observationArtifactGrants,type PinnedObservationMaterial} from "./observation-artifacts";
import {observationId,observationSha256,validObservationEvidence,type ObservationEvidence,type ObservationReadTarget} from "./observation-check-contract";
import {researchObservationHistory} from "./runtime-research-context";
import type {Payload,Task,TaskStore} from "./task-store";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

type StoredTurn=Partial<RuntimeTurnInput>&{observationCheck?:ObservationReadTarget};
type StoredResponse=DiscoveryResponse&{
 observationCheck?:ObservationReadTarget;
 observationCheckResult?:{status:string;evidence?:unknown};
 observationResearchResult?:{action:string};
};
type Pin=ObservationReadTarget&{sha256:string;source?:ObservationArtifactSource;variables?:string[]};

const observationCheckpoint=(step:Payload|undefined)=>
 step?.kind==="observation-check-step.v1"||step?.kind==="observation-research-step.v1"&&step.ordinaryFallback!==true;

export function protectedObservationDelivery(input:unknown,result?:unknown,step?:Payload){
 return researchObservationHistory(input,result)||observationCheckpoint(step)||
  (result as StoredResponse|undefined)?.observationResearchResult?.action==="answer";
}

function pinFromEvidence(raw:unknown):Pin|undefined{
 if(!validObservationEvidence(raw))return;
 const {artifactId,version,variable,sha256,artifactSource,netcdf}=raw as ObservationEvidence;
 return {artifactId,version,variable,sha256,source:artifactSource,variables:netcdf?.relatedVariables.map(item=>item.name)};
}
function pinFromTarget(target:RuntimeObservationTarget):Pin{
 const {artifactId,version,variable,sha256,sourceBinding,allowedVariables}=target;
 return {artifactId,version,variable,sha256,source:provenanceForBinding(sourceBinding),variables:allowedVariables};
}
function citesProtectedReference(ref:AnswerReference){
 return ref.kind==="asset"&&(ref.evidenceLevel==="observation-file"||!!ref.observationEvidence||ref.id.startsWith("observation:"));
}
function validPin(pin:Pin){
 return observationId(pin.artifactId)&&observationId(pin.version)&&observationId(pin.variable)&&observationSha256(pin.sha256);
}

/** Authenticated readers use the current file/version/variable grant. The
 * modelVisible flag is a separate permission used only at model boundaries. */
export async function observationDeliveryView(input:unknown,result?:unknown,step?:Payload,reader=true):Promise<ObservationDeliveryView|undefined>{
 if(!protectedObservationDelivery(input,result,step))return;
 if(!reader)return "restricted";
 const body=input as StoredTurn,output=result as StoredResponse|undefined,context=body.serverRuntimeAction?.context;
 const targets=[...Object.values(context?.observationTargets??{}),...(context?.observationHistory??[]).map(item=>item.target)];
 const pins=targets.map(pinFromTarget);
 if(observationCheckpoint(step)&&Array.isArray(step?.materials)){
  for(const material of step.materials as PinnedObservationMaterial[]){
   if(!validObservationMaterial(material)||!observationSha256(material.sha256))return "restricted";
   for(const variable of material.variables) pins.push({artifactId:material.artifactId,version:material.version,variable,
    sha256:material.sha256,source:provenanceForBinding(material.sourceBinding)});
  }
 }
 const facts=[
  ...(output?.observationCheckResult?.status==="verified"?[output.observationCheckResult.evidence]:[]),
  ...(context?.observationHistory??[]).map(item=>item.evidence),
  ...(output?.runtimeActionReceipts??[]).flatMap(receipt=>receipt.capability==="read_observation"&&receipt.status==="complete"?
   [receipt.result?.evidence]:[]),
 ];
 const selected=body.serverExecutorInput?.selectedContext;
 const references=[...output?.answerNotes?.references??[],...(output?.answerReferenceFacts??[]).map(fact=>fact.reference),
  ...(selected?.answerReferences??[]).map(fact=>fact.reference)];
 for(const ref of references){
  if(citesProtectedReference(ref)&&ref.kind==="asset")facts.push(ref.observationEvidence);
 }
 for(const fact of facts){
  const pin=pinFromEvidence(fact);
  if(!pin)return "restricted";
  pins.push(pin);
 }
 const check=body.observationCheck??output?.observationCheck;
 if(check&&observationSha256(step?.expectedSha256)&&!pins.some(pin=>pin.artifactId===check.artifactId&&pin.version===check.version&&pin.variable===check.variable)){
  pins.push({...check,sha256:step.expectedSha256});
 }
 // Free prose and older metadata without an original grant cannot be safely
 // split or re-attributed during delivery.
 if(!pins.length||pins.some(pin=>!validPin(pin)))return "restricted";
 try{
  const grants=await observationArtifactGrants(pins);
  return pins.every((pin,index)=>{
   const grant=grants[index];
   return grant?.sha256===pin.sha256&&isDeepStrictEqual(provenanceForBinding(grant.sourceBinding),pin.source)&&
    (pin.variables??[]).every(variable=>grant.variables.includes(variable));
  })?"authorized":"restricted";
 }catch{return "restricted";}
}


export async function taskObservationDeliveryView(tasks:Pick<TaskStore,"terminal"|"step">,task:Task,
 result:unknown,hasRunAuthority:()=>Promise<boolean>){
 const body=JSON.parse(task.body);
 const ending=result??(["complete","failed","cancelled"].includes(task.status)?(await tasks.terminal(task.id))?.result:undefined);
 const step=await tasks.step?.(task.id);
 if(!protectedObservationDelivery(body,ending,step))return;
 // The route already checked any existing credential against the requester.
 return observationDeliveryView(body,ending,step,await hasRunAuthority());
}
