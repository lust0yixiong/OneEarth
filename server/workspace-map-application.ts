import type {PoolClient} from "pg";
import type {WorkspaceCatalogueApplication,WorkspaceControlApplication} from "../src/domain/workspace-action-effect";
export const workspaceMapApplicationsSchema=`
 CREATE TABLE IF NOT EXISTS runtime_workspace_map_applications (
  operation_id uuid NOT NULL,step_id uuid NOT NULL,page_hash text NOT NULL,target_revision text NOT NULL,application jsonb NOT NULL,
  PRIMARY KEY(operation_id,step_id),
  FOREIGN KEY(operation_id,step_id) REFERENCES runtime_operation_steps(operation_id,step_id)
 );`;
export async function readMapApplicationInTransaction(db:PoolClient,operationId:string,stepId:string):Promise<WorkspaceCatalogueApplication|undefined>{
 if(!(await db.query<{name:string|null}>("SELECT to_regclass('runtime_workspace_map_applications') AS name")).rows[0]?.name)return;
 return (await db.query<{application:WorkspaceCatalogueApplication}>("SELECT application FROM runtime_workspace_map_applications WHERE operation_id=$1 AND step_id=$2 AND NOT (application ? 'kind')",[operationId,stepId])).rows[0]?.application;
}
export async function readControlApplicationInTransaction(db:PoolClient,operationId:string,stepId:string):Promise<WorkspaceControlApplication|undefined>{
 return (await db.query<{application:WorkspaceControlApplication}>(
  "SELECT application FROM runtime_workspace_map_applications WHERE operation_id=$1 AND step_id=$2 AND application->>'kind'='workspace-control'",[operationId,stepId])).rows[0]?.application;
}
