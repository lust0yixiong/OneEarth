import {readRuntimeWebResearchProposal,type RuntimeWebResearchProposal,type RuntimeWebResearchResult} from "./runtime-web-research";
import type {ResearchRangeInput} from "./research-range";
import type {WorkspaceDiscoveryResult} from "./workspace-discovery";
import {validWorkspaceViewAction,type WorkspaceViewAction,type WorkspaceViewContext} from "./workspace-view-context";
import {readWorkspaceCollectionProposal,type WorkspaceCollectionProposal,type WorkspaceCollectionTarget,type WorkspaceCollectionItem,type WorkspaceCollectionKind} from "./workspace-collection-action";
import type {WorkspaceCollectionReceipt,WorkspaceControlReceipt} from "./workspace-action-effect";
import type {DiscoveryResponse,Camera} from "./types";
import type {FlightMapReceipt} from "./flight-catalogue";
import type {ObservationSourceBinding} from "./observation-source";
import type {ObservationEvidence} from "./observation-evidence";

/** Proposals carry names of server-authorized targets, never write authority. */
export type RuntimeActionProposal =
 |{capability:"find_materials";query:string}
 |{capability:"navigate_map";targetRef:string;place:string}
 |{capability:"set_map_control";action:WorkspaceViewAction}
 |{capability:"workspace_collection";proposal:WorkspaceCollectionProposal}
 |{capability:"research_web";proposal:RuntimeWebResearchProposal}
 |{capability:"adopt_research_range"|"clear_research_range"|"present_catalogue"|"query_catalogue"|"read_observation";targetRef:string};
export type RuntimeObservationTarget={artifactId:string;version:string;variable:string;title:string;sha256:string;allowedVariables:string[];sourceBinding?:ObservationSourceBinding};
export type RuntimeCatalogueTarget={sourceRunId:string;sourceTurnId:string;sourceBatchId:string;result:DiscoveryResponse};
export type RuntimeCatalogueQueryTarget={capability:"query_catalogue";scope:ResearchRangeInput["scope"];expectedResearchRevision:number;navigationSource?:{operationId:string;stepId:string}};
export type RuntimeMapControlTarget={view:WorkspaceViewContext;action:WorkspaceViewAction};
export type RuntimeNavigationTarget={capability:"navigate_map";query:string;turnId:string;place:string;explicitlyAuthorized:true;arrivalCatalogue?:{present:boolean}};
export type RuntimeNavigationResolution={place:string;camera:Camera;label:string;source:{kind:"user-coordinates"|"place-service";name:string;url?:string};message:string};
export type RuntimeNavigationResult={status:"arrived"|"unavailable"|"cancelled"|"superseded"|"expired";resolution?:RuntimeNavigationResolution;flight?:FlightMapReceipt;arrival?:{coverageRevision:string;ground:Extract<FlightMapReceipt,{state:"arrived"}>["ground"]}};
export type RuntimeAction =
 |{capability:"find_materials";query:string}
 |{capability:"navigate_map";targetRef:string;place:string;target:RuntimeNavigationTarget}
 |{capability:"set_map_control";target:RuntimeMapControlTarget}
 |{capability:"workspace_collection";proposal:WorkspaceCollectionProposal;target:WorkspaceCollectionTarget}
 |{capability:"research_web";proposal:RuntimeWebResearchProposal}
 |{capability:"adopt_research_range";targetRef:string;range:ResearchRangeInput;expectedRevision:number}
 |{capability:"clear_research_range";targetRef:string;expectedRevision:number}
 |{capability:"present_catalogue";targetRef:string;target:RuntimeCatalogueTarget}
 |({capability:"query_catalogue";targetRef:string}&RuntimeCatalogueQueryTarget)
 |{capability:"read_observation";targetRef:string;target:RuntimeObservationTarget};
export type RuntimeActionCapability=RuntimeAction["capability"];
export type RuntimeActionReceipt = {
 operationId:string;stepId:string;humanResponse?:{status:"not-approved";answer:unknown;target:RuntimeAction;reason?:"human-review"|"superseded-by-human-review";reviewOf?:{interruptId:string;operationId:string;stepId:string}};capability:RuntimeActionCapability;status:"complete"|"failed"|"cancelled";
} & (
 |{capability:"find_materials";result?:WorkspaceDiscoveryResult&{webResearch?:RuntimeWebResearchResult}}
 |{capability:"adopt_research_range"|"clear_research_range";result?:{revision:number;range?:ResearchRangeInput;[key:string]:unknown}}
 |{capability:"navigate_map";result?:RuntimeNavigationResult}
 |{capability:"set_map_control";result?:WorkspaceControlReceipt&{action:WorkspaceViewAction}}
 |{capability:"research_web";result?:RuntimeWebResearchResult}
 |{capability:"workspace_collection";result?:WorkspaceCollectionReceipt&{operation:WorkspaceCollectionKind;items:Omit<WorkspaceCollectionItem,"identity">[]}}
 |{capability:"query_catalogue";result?:{catalogue:DiscoveryResponse;targetRef?:string;target?:RuntimeCatalogueTarget}}
 |{capability:"present_catalogue";result?:{status:string;[key:string]:unknown}}
 |{capability:"read_observation";result?:{evidence?:ObservationEvidence;status?:string;reason?:string}}
);
export function readRuntimeActionProposal(value:unknown):RuntimeActionProposal|undefined{
 if(!value||typeof value!=="object"||Array.isArray(value))return;
 const v=value as Record<string,unknown>;
 if(v.capability==="find_materials"&&Object.keys(v).every(k=>["capability","query"].includes(k))&&typeof v.query==="string"&&v.query.trim()&&v.query.length<=1200)return {capability:v.capability,query:v.query.trim()};
 if(v.capability==="research_web"&&Object.keys(v).length===2){
  const proposal=readRuntimeWebResearchProposal(v.proposal);if(proposal)return {capability:v.capability,proposal};
 }
 if(v.capability==="workspace_collection"&&Object.keys(v).length===2){
  const proposal=readWorkspaceCollectionProposal(v.proposal);if(proposal)return {capability:v.capability,proposal};
 }
 if(v.capability==="set_map_control"&&Object.keys(v).length===2&&validWorkspaceViewAction(v.action))return {capability:v.capability,action:v.action};
 if(v.capability==="navigate_map"&&Object.keys(v).every(k=>["capability","targetRef","place"].includes(k))&&typeof v.targetRef==="string"&&/^[\w.:-]{1,256}$/u.test(v.targetRef)&&typeof v.place==="string"&&v.place.trim()&&v.place.length<=200&&!/[\u0000-\u001f\u007f]/u.test(v.place))return {capability:v.capability,targetRef:v.targetRef,place:v.place.trim()};
 if(["adopt_research_range","clear_research_range","present_catalogue","query_catalogue","read_observation"].includes(String(v.capability))&&Object.keys(v).every(k=>["capability","targetRef"].includes(k))&&typeof v.targetRef==="string"&&/^[\w.:-]{1,256}$/u.test(v.targetRef))return {capability:v.capability as "adopt_research_range"|"clear_research_range"|"present_catalogue"|"query_catalogue"|"read_observation",targetRef:v.targetRef};
}
