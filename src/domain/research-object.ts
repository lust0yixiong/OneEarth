/** Semantic identities of authorized contents, independent of presentation components. */
export type ResearchObjectRef={
 kind:"answer"|"citation"|"paper"|"dataset"|"comparison-geo";
 objectId:string;
 version:string;
};
export type ResearchObjectOrigin=
 | {runId:string;turnId:string;citationNumber?:number}
 | {operationId:string;batchId:string;itemId:string};
export type ComparisonAction="read"|"expand"|"return";
export type ResearchObject={
 ref:ResearchObjectRef;title:string;source:string;origin:ResearchObjectOrigin;
 actions:ComparisonAction[];
};
export type ComparisonSearch={conversationId:string;cursor?:string};
export type ComparisonPair=[string,string];
export type ComparisonRelation={relationId:string;relationVersion:string;memberIds:ComparisonPair};
export type ComparisonScope={
 scopeId:string;version:string;head:{generation:string;revision:string};coverageRevision:string;
 expiresAt:string;nextCursor?:string;
};
export type ComparisonList=({state:"ready";relations:ComparisonRelation[]}&ComparisonScope)
 | {state:"unsupported"|"unavailable"|"expired"};
export type ComparisonRequest={
 actionId:string;kind:"open"|ComparisonAction;scopeId:string;relationId:string;version:string;
 memberIds?:ComparisonPair;cursor?:string;
};
export type ComparisonEndpoint={
 side:"A"|"B";memberId:string;assetId:string;datasetId:string;sourceRef:string;version:string;
 cell:string;publicationYear?:number;
};
export type ComparisonStudy={memberId:string;title:string;usage:string;variables:string;doi?:string};
export type ComparisonView=ComparisonScope&{
 studies?:[ComparisonStudy,ComparisonStudy];
 state:"ready";mode:"entry"|"expanded";relationId:string;relationVersion:string;
 endpoints:[ComparisonEndpoint,ComparisonEndpoint];groups:{cell:string;members:string[]}[];
 actions:ComparisonAction[];receipt:{actionId:string;revision:number};
};
export type ComparisonErrorCode="COMPARISON_INVALID"|"COMPARISON_FORBIDDEN"|"COMPARISON_NOT_FOUND"|
 "COMPARISON_CHANGED"|"COMPARISON_EXPIRED"|"COMPARISON_UNAVAILABLE";
export const comparisonPath=(conversationId:string)=>"/api/workspaces/"+encodeURIComponent(conversationId)+"/comparisons";
