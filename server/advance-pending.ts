/** Compare canonical tool run IDs only. Card resumes have a separate admission path. */
export function pendingConflict(
  pendingRuns: readonly string[],
  suppliedRuns: readonly string[],
  allowedRuns: ReadonlySet<string>,
): "ADVANCE_PENDING" | "ADVANCE_READ_ONLY" | undefined {
  // Check both sides before reporting any difference in the pending set.
  for (const runs of [pendingRuns, suppliedRuns]) {
    for (const id of runs) {
      if (!allowedRuns.has(id)) return "ADVANCE_READ_ONLY";
    }
  }

  const remaining = new Set(pendingRuns);
  if (remaining.size !== pendingRuns.length || remaining.size !== suppliedRuns.length) {
    return "ADVANCE_PENDING";
  }
  // Each pending run can be matched only once, even if the lengths agree.
  for (const id of suppliedRuns) {
    if (!remaining.delete(id)) return "ADVANCE_PENDING";
  }
  return undefined;
}
