import {runtimeAudit,runtimeRequestHeaders} from "./runtime-request";
import type {GridCoverageEvidence,GridCoverageScope,GridCoverageSnapshot} from "../src/domain/grid-coverage";
import type {Filters,Selection} from "../src/domain/types";
import {isBoundCoverageSummary,type CoverageAttachment,type CoverageSelection} from "../src/domain/coverage-attachment";
import {coverageResponseWatermark} from "./coverage-freshness";
import type {PaperProjectionWatermark} from "./paper-projection-watermark";

type CoverageQuery = {
  cell: Pick<Selection,"id"|"grid">;
  scope: GridCoverageScope & {summary?:import("../src/domain/coverage").CoverageScopeSummary};
};
type CellResponse = {
  watermark?:unknown;
  revision?: string;
  ready?: string[];
  cells?: [string,number][];
  members?: [string,string[]][];
  sourceIds?: [string,string[]][];
  scope?: Partial<GridCoverageSnapshot>;
};

type CoverageClient = ((query:CoverageQuery,signal:AbortSignal)=>Promise<GridCoverageEvidence>) & {
  registerSelection?:(filters:Filters,selection:CoverageSelection,signal:AbortSignal,revision?:string)=>Promise<(CoverageAttachment&{watermark?:PaperProjectionWatermark|null})|"expired"|"unavailable">;
  rebind?:(scope:CoverageAttachment,signal:AbortSignal)=>Promise<CoverageAttachment|"expired"|"unavailable">;
};

export function spatialCoverageClient(origin = process.env.ONEEARTH_SPATIAL_URL || "http://127.0.0.1:5276"):CoverageClient {
  const read:CoverageClient=async ({cell,scope},signal) => {
    const cellEvidence = {cellId:cell.id,gridKey:cell.grid.key};
    const deadline = AbortSignal.any([signal,AbortSignal.timeout(2500)]);
    const unknown = (reason: "unavailable" | "pending" | "expired",summary?:GridCoverageSnapshot): GridCoverageEvidence =>
      ({...cellEvidence,status:"unknown",reason,revision:scope.revision,...(summary?{summary}:{})});
    try {
      const trace=runtimeRequestHeaders();
      const response = await fetch(new URL("/api/coverage/cells",origin),{
        method:"POST",headers:{...trace,"Content-Type":"application/json"},
        body:JSON.stringify({id:scope.id,revision:scope.revision,grid:cell.grid,cells:[cell.id],
          includeProducts:true,includeReferences:true,requireSelection:true}),
        signal:deadline,redirect:"error",
      });
      runtimeAudit("coverage-check",{requestId:trace["X-OneEarth-Request-Id"],status:response.status});
      if ([404,409,410].includes(response.status)) return unknown("expired");
      if (!response.ok) return unknown("unavailable");
      const result = await response.json() as CellResponse;
      if (result.revision!==scope.revision) return unknown("expired");
      const summary=result.scope;
      if (!isBoundCoverageSummary(summary,cell.id,cell.grid.key) || !Array.isArray(result.ready)) return unknown("unavailable");
      if (scope.summary && (scope.summary.candidateIdentity!==summary.candidateIdentity||
        scope.summary.candidateCount!==summary.candidateCount||scope.summary.metric!==summary.metric||
        !scope.summary.selection||scope.summary.selection.id!==summary.selection.id||scope.summary.selection.grid.key!==summary.selection.grid.key))
        return unknown("expired");
      if (!result.ready.includes(cell.id)) return unknown("pending",summary);
      if (!Array.isArray(result.members) || !Array.isArray(result.cells)) return unknown("unavailable");
      const members = result.members.find(([id])=>id===cell.id)?.[1];
      const sourceIds = result.sourceIds?.find(([id])=>id===cell.id)?.[1] ?? [];
      const count = result.cells.find(([id])=>id===cell.id)?.[1] ?? 0;
      if (!Array.isArray(members) || members.length!==count || new Set(members).size!==count ||
          !members.every(key=>typeof key==="string") || !Array.isArray(sourceIds) || !sourceIds.every(key=>typeof key==="string"))
        return unknown("unavailable");
      if(summary.candidateCount===0&&(count!==0||members.length||sourceIds.length))return unknown("unavailable");
      const watermark=coverageResponseWatermark(result.watermark,result.revision);
      if(result.watermark&&typeof result.watermark==="object"&&
        "coverageRevision" in result.watermark&&result.watermark.coverageRevision!==result.revision)return unknown("unavailable",summary);
      return {...cellEvidence,status:"ready",scopeId:scope.id,revision:scope.revision,count,members,sourceIds,summary,
        ...(result.watermark!==undefined?{watermark}: {})};
    } catch {
      signal.throwIfAborted();
      return unknown("unavailable");
    }
  };
  read.registerSelection=async(filters,selection,signal,revision)=>{
    try{
      const response=await fetch(new URL("/api/coverage/scopes",origin),{
        method:"POST",headers:{...runtimeRequestHeaders(),"Content-Type":"application/json"},redirect:"error",
        body:JSON.stringify({revision,filters,selection,batch:null}),
        signal:AbortSignal.any([signal,AbortSignal.timeout(2500)]),
      });
      if([404,409,410].includes(response.status))return "expired";
      if(!response.ok)return "unavailable";
      const value=await response.json();
      if(revision!==undefined&&value?.revision!==revision)return "expired";
      if(typeof value.id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value.id)||
        typeof value.revision!=="string"||!/^[a-f0-9]{64}$/u.test(value.revision)||
        !isBoundCoverageSummary(value.scope,selection.id,selection.grid.key))return "unavailable";
      const watermark=coverageResponseWatermark(value.watermark,value.revision);
      if(value.watermark&&typeof value.watermark==="object"&&
        "coverageRevision" in value.watermark&&value.watermark.coverageRevision!==value.revision)return "unavailable";
      return {id:value.id,revision:value.revision,summary:value.scope,...(value.watermark!==undefined?{watermark}: {})};
    }catch{
      signal.throwIfAborted();
      return "unavailable";
    }
  };
  read.rebind=async({revision,summary},signal)=>{
    if(summary.candidateCount!==null||summary.candidateIdentity!==null)return "expired";
    return read.registerSelection!(summary.filters,summary.selection,signal,revision);
  };
  return read;
}
