import type {RuntimeTaskLease} from "./runtime-task-lease";

export const taskLeaseNowSql = 'floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint';

type LockedTask = {status: string; lease_owner: string | null; lease_fence: string};
type LeaseClient = {
  query(sql: string, values: (string | number)[]): Promise<{rows: LockedTask[]; rowCount: number | null}>;
};

// The caller owns the transaction. A clock sampled on the locking statement
// could precede a long wait, even with clock_timestamp().
export async function renewTaskLease(
  db: LeaseClient,
  lease: RuntimeTaskLease,
  durationMs: number,
  accountTaskEnabledSql: (alias: "runtime_tasks") => string,
  noteCancellation?: () => void,
): Promise<boolean> {
  const {id, owner, fence} = lease;
  const {rows: [locked]} = await db.query(
    "SELECT status,lease_owner,lease_fence::text FROM runtime_tasks WHERE id=$1 FOR UPDATE", [id]);
  if (!locked || locked.lease_fence !== String(fence)) return false;
  // This is the original locked row, not an inference from renewal failure.
  // Operation cancellation can clear the owner without incrementing the fence.
  if (locked.status === "cancelled" && (locked.lease_owner === owner || locked.lease_owner === null)) {
    noteCancellation?.();
    return false;
  }
  if (locked.status !== "running" || locked.lease_owner !== owner) return false;

  const result = await db.query(`WITH tick AS MATERIALIZED (
      SELECT ${taskLeaseNowSql} AS ms
    )
    UPDATE runtime_tasks SET lease_until=tick.ms+$4::bigint FROM tick
    WHERE id=$1 AND lease_owner=$2 AND lease_fence=$3 AND status='running'
      AND lease_until>tick.ms AND ${accountTaskEnabledSql("runtime_tasks")}`,
    [id, owner, fence, durationMs]);
  return result.rowCount === 1;
}

// A release may finish after this process has claimed a newer generation.
export function forgetTaskLease(owned: Map<string, RuntimeTaskLease>, lease: RuntimeTaskLease): void {
  const current = owned.get(lease.id);
  if (current && current.owner === lease.owner && current.fence === lease.fence) owned.delete(lease.id);
}
