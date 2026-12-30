import type {PoolClient} from "pg";
import type {RuntimeTaskLease} from "./runtime-task-lease";
import {taskLeaseNowSql} from "./postgres-task-lease";

export {taskLeaseNowSql};

// All callers hold their original transaction. Keep this lock in its existing
// place and evaluate the time predicate on the materialized, locked row.
export async function lockRunningLease(db:Pick<PoolClient,"query">,id:string,
  lease:RuntimeTaskLease|undefined,kind?:"run") {
  if(!lease||lease.id!==id)return false;
  const result=await db.query(`WITH held AS MATERIALIZED (
    SELECT lease_until FROM runtime_tasks
     WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3
     ${kind==="run"?"AND task_type='run'":""} FOR UPDATE
  ) SELECT 1 FROM held WHERE lease_until>${taskLeaseNowSql}`,[id,lease.owner,lease.fence]);
  return result.rowCount===1;
}

export async function hasRunningLease(db:Pick<PoolClient,"query">,id:string) {
  const result=await db.query(`SELECT 1 FROM runtime_tasks WHERE id=$1 AND status='running'
    AND lease_until>${taskLeaseNowSql}`,[id]);
  return result.rowCount===1;
}
