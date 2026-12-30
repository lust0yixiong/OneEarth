export type AdvanceFacts = {
  blocked: boolean;
  active: boolean;
  pending: boolean;
  effectiveParent: string | null;
  scopeRevision: number;
  everAccepted: boolean;
};

/** Ordinary v2 writes only, after identity and replay checks.
 * The caller verifies proof against the current advance state. A failed first
 * run can leave the parent null while invalidating the initial proof.
 */
export function advanceConflict(
  facts: AdvanceFacts,
  request: { previousTaskId?: string; seenScopeRevision?: number; proofMatches: boolean },
): string | undefined {
  if (facts.blocked) return "ADVANCE_READ_ONLY";
  if (facts.active) return "ADVANCE_ACTIVE";
  if (facts.pending) return "ADVANCE_PENDING";
  if (request.proofMatches !== true) return "ADVANCE_STALE";
  if (request.seenScopeRevision !== undefined && request.seenScopeRevision !== facts.scopeRevision) return "WORKSPACE_REVISION_CONFLICT";

  const expectedParent = facts.effectiveParent === null ? undefined : facts.effectiveParent;
  if (request.previousTaskId !== expectedParent) return "ADVANCE_PARENT_CONFLICT";
  return undefined;
}
