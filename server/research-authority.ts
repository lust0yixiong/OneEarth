import {modelExecutionContext} from "./model-execution-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import {ServiceDenied} from "./service-access";
import {validSelection} from "../src/domain/grid-validation";
import {cellAt} from "../src/domain/spatial";
import type {Selection} from "../src/domain/types";

export type ResearchOperation="place"|"navigation"|"coordinates"|"region"|"samples";
export type SampleScope=Pick<Selection,"grid"|"point"|"id">;

export function sameSelectedCell(selected:SampleScope,attached:SampleScope|undefined){
  return !!attached&&validSelection(selected)&&validSelection(attached)&&
    !("simulated" in selected&&selected.simulated)&&!("simulated" in attached&&attached.simulated)&&
    selected.grid.key===attached.grid.key&&selected.id===attached.id&&
    selected.point.every((v,i)=>v===attached.point[i])&&cellAt(selected.point,selected.grid)===selected.id;
}

// Capture the issuing execution, not just a role string. A reclaimed lease or
// replacement foreground admission cannot inherit an outstanding batch.
export async function researchAuthority(operation:ResearchOperation,signal?:AbortSignal,selection?:SampleScope){
  signal?.throwIfAborted();
  const scope=modelExecutionContext.getStore();
  const worker=process.env.ONEEARTH_ROLE==="worker";
  if(!scope?.taskId){
    if(process.env.ONEEARTH_ROLE!=="workbench"||!["place","coordinates"].includes(operation))throw new ServiceDenied(403);
    return async()=>{signal?.throwIfAborted();};
  }
  const {taskId,tasks}=scope;
  const lease=runtimeTaskLease.getStore();
  if((scope.role==="background")!==worker||worker&&(!lease||lease.id!==taskId)||
    !worker&&["navigation","region"].includes(operation))throw new ServiceDenied(403);
  const fence=lease&&{...lease};
  let incarnation:string|undefined;
  async function check(){
    signal?.throwIfAborted();
    if(modelExecutionContext.getStore()!==scope||runtimeTaskLease.getStore()!==lease)throw new ServiceDenied(403);
    const active=await tasks.spatialExecution?.(taskId,worker?fence:undefined,operation==="samples"?selection:undefined);
    signal?.throwIfAborted();
    if(!active||incarnation!==undefined&&active!==incarnation)throw new ServiceDenied(403);
    incarnation=active;
  }
  if(operation==="samples"&&!selection)throw new ServiceDenied(403);
  await check();
  return check;
}
