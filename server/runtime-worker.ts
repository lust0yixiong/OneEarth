import {runtimeStepConcurrency} from "./runtime-task-lease";
import {userModelProfiles} from "./user-model-profiles";
import {loadRuntimeModelCatalog} from "./runtime-model-catalog";
import {createRuntimeActions} from "./runtime-action-factory";
import {productExecutorAdapters} from "./product-executor";
import path from "node:path";
import { mkdirSync } from "node:fs";
import { workTasks } from "./task-store";
import { postgresTaskStore } from "./postgres-task-store";
import {observationExecution} from "./observation-execution";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {runtimeWebToolStore} from "./runtime-web-tool-store";
import { requestPerformance, type ExecutorTiming } from "./request-performance";
import {runtimeServices} from "./runtime-services";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import {projectWorkspaceDiscoveryRun} from "./ag-ui-persistence";

const state = process.env.ONEEARTH_STATE_DIR || path.resolve(".local/state");
mkdirSync(state, {recursive:true, mode:0o700});
const tasks=await postgresTaskStore("runtime");
const webTools=await runtimeWebToolStore();
const services=runtimeServices(state,tasks,webTools);
const engine=process.env.ONEEARTH_SKILL_REGISTRY&&(process.env.ONEEARTH_SKILL_SERVICE_TOKEN?.length??0)>=32?
  await observationExecution({follower:process.env.ONEEARTH_OBSERVATION_COORDINATOR==="false"}):undefined;
const runtimeActions=await createRuntimeActions(tasks,loadRuntimeModelCatalog(process.env,userModelProfiles(state)));
const runner=runtimeWorkerRunner(services,engine,{chatHandoff:id=>tasks.chat.handoff(id),workspaceEffects:tasks.workspaceEffects,operations:tasks.operations,
  runtimeActions,workspaceDiscoveryProjection:projectWorkspaceDiscoveryRun,executorLoopChat:tasks.chat,executorLoopAdapters:await productExecutorAdapters(tasks.operations)});
const stop=await workTasks(services.tasks, (task, signal, emit) => {
  const timings:ExecutorTiming[]=[];
  return requestPerformance.run(timings, () => runner.run(task,signal,emit));
},{maintenance:runner.maintenance, concurrency:Math.min(2,runtimeStepConcurrency())});
let stopping=false;
async function shutdown(){
  if(stopping)return;
  stopping=true;
  const deadline=setTimeout(()=>process.exit(1),15_000);
  try{
    const stopped=await Promise.allSettled([runtimeActions.stopActive(),stop()]);
    if(stopped.some(result=>result.status==="rejected"))console.error("OneEarth worker could not complete shutdown or persist its stop receipt");
    await engine?.close();
    services.push.close();
    await Promise.all([webTools.close(),services.tasks.close(),closeRuntimeModelCapacity()]);
    process.exit(stopped.some(result=>result.status==="rejected")?1:0);
  }catch{process.exit(1);}finally{clearTimeout(deadline);}
}
process.once("SIGTERM",shutdown);process.once("SIGINT",shutdown);
console.log("OneEarth runtime worker started");
