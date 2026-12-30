import type {ChatExecutorSelection} from "./chat-executor-selection";
import type {ChatModel} from "./chat-model";
import type {RuntimeActionCapability} from "./runtime-action";

export type RuntimeExecutorInputKind="query"|"authorized-history"|"human-answer"|"selected-scope"|"case-observation"|"layer-observation"|"attachments";
export type RuntimeExecutorIdentity={id:string;revision:string};
/** Public facts only. No credentials, local paths or protected capability hashes. */
export type RuntimeExecutorCapabilities={
 identity:RuntimeExecutorIdentity;
 executor:ChatModel["executor"];
 transport:"flash-structured"|"codex-app-server"|"claude-stream-json";

 actions:RuntimeActionCapability[];
 inputs:RuntimeExecutorInputKind[];
 tools:"structured-decision"|"native-mcp";
 continuation:"full-current-receipts";
 recovery:"application-checkpoint-only";
 stop:"abort-http"|"local-process-group";
 usage:"provider-response"|"cli-observed";
 maxOperationsPerPhase:number;
 maxPresentCataloguePerPhase:number;
};
export type RuntimeExecutorAvailability={capabilities:RuntimeExecutorCapabilities;available:boolean;reason?:string};
export type RuntimeExecutorProfile={id:string;label:string;serviceLabel?:string;config:ChatModel;selection:ChatExecutorSelection;adapter:RuntimeExecutorIdentity;
 availability:{state:"available"|"unavailable"|"unsupported";reason?:string};
 capabilities:RuntimeActionCapability[];inputKinds:RuntimeExecutorInputKind[];
 recoveryMode:RuntimeExecutorCapabilities["recovery"];stopMode:RuntimeExecutorCapabilities["stop"];
 usageSource:RuntimeExecutorCapabilities["usage"];testScope?:string;
 /** The deployed runtime owns its default and reasoning policy. They are not client request options. */
 isDefault?:boolean;effort?:"xhigh"};

export type RuntimeExecutorChoice={id:ChatExecutorSelection["executorId"];label:string;availability?:{state:"available"|"unavailable";reason?:string}};
export type RuntimeModelChoice={modelServiceId:string;modelId:string;serviceLabel:string};
