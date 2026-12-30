export type AdvanceHistoryRow = {
  id: string;
  parent: string | null;
  status: string;
  pending: boolean;
  owned: boolean;
};

/**
 * One row per admitted run, in admission order. The caller supplies the
 * authoritative queue status for a handoff, the verified parent (including
 * research replies), and current ownership and pending-work facts.
 * A blocked result must never be interpreted as an empty conversation.
 */
export function inspectAdvanceHistory(rows: readonly AdvanceHistoryRow[]): {
  blocked: boolean;
  active: boolean;
  pending: boolean;
  effectiveParent: string | null;
} {
  const seen = new Set<string>();
  let effectiveParent: string | null = null;
  let blocked = false;
  let active = false;
  let pending = false;

  for (const row of rows) {
    pending ||= row.pending === true;
    const id = typeof row.id === "string" ? row.id.toLowerCase() : "";
    const parent = typeof row.parent === "string" ? row.parent.toLowerCase() : row.parent;
    if (row.owned !== true || typeof row.pending !== "boolean" ||
        !id || id.trim() !== id || seen.has(id) || parent !== effectiveParent) {
      blocked = true;
    }
    seen.add(id);

    switch (row.status) {
      case "complete":
        // A live sibling could still become a second completed child.
        if (active) blocked = true;
        effectiveParent = id;
        break;
      case "planning":
      case "queued":
      case "running":
        if (active) blocked = true;
        active = true;
        break;
      case "failed":
      case "cancelled":
        // In particular a failed initial attempt leaves the first parent null.
        break;
      default:
        // A raw handed_off row alone cannot identify the queue's outcome.
        blocked = true;
    }
  }
  return {blocked, active, pending, effectiveParent: blocked ? null : effectiveParent};
}
