import { workspaceIdPattern } from "../domain/workspace-research-state";
import type { ObjectAction, ResearchObject, TableColumn } from "./objects/types";

/**
 * A view of a batch already verified by the caller. Its version identifies
 * the original receipt and scope, not a product release or a permission.
 * period is an observation interval, never a DOI/catalogue publication year.
 */
export type CandidateRow = Readonly<{
  id: string;
  batchId: string;
  version: string;
  name: string;
  source: string;
  /** Only the product identifier recorded in discovery, never a paper DOI. */
  doi?: string;
  citationNumber?: number;
  type?: string;
  region?: string;
  period?: string;
  access?: string;
  reason?: string;
  gap?: string;
}>;

export type CandidateBatch = Readonly<{
  runId: string;
  turnId: string;
  batchId: string;
  version: string;
  rows: readonly CandidateRow[];
}>;

const columns: readonly TableColumn[] = [
  { id: "name", label: "名称" },
  { id: "type", label: "类型" },
  { id: "region", label: "区域" },
  { id: "period", label: "观测时段" },
  { id: "access", label: "获取状态" },
  { id: "reason", label: "适用依据" },
  { id: "gap", label: "待核实项" },
];

function text(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

// Internal identifiers belong in object identity and action targets only.
function display(value: unknown) {
  if (!text(value)) return;
  return value.replace(/\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b|[a-f\d]{64}/giu, "").trim() || undefined;
}

function identifier(value: unknown): value is string {
  return text(value) && value === value.trim() && !/[\r\n\t]/u.test(value);
}

// Reject the entire projection on mixed identity. Dropping a bad row would
// silently change the comparison set between the list and the table.
function project(batch?: CandidateBatch) {
  if (!batch || !identifier(batch.runId) || !workspaceIdPattern.test(batch.runId) ||
      !identifier(batch.turnId) || !workspaceIdPattern.test(batch.turnId) ||
      !identifier(batch.batchId) || !identifier(batch.version) || !/^[a-f0-9]{64}$/u.test(batch.version) ||
      !Array.isArray(batch.rows) || !batch.rows.length) return;
  const ids = new Set<string>();
  const rows = [];
  for (const row of batch.rows as readonly CandidateRow[]) {
    if (!row || row.batchId !== batch.batchId || row.version !== batch.version ||
        !identifier(row.id) || ids.has(row.id)) return;
    const name = display(row.name);
    const source = display(row.source);
    const citationNumber = row.citationNumber;
    if (!name || !source || (citationNumber !== undefined &&
        (!Number.isSafeInteger(citationNumber) || citationNumber < 1))) return;
    ids.add(row.id);
    rows.push({
      id: row.id,
      cells: {
        name,
        type: display(row.type) ?? "未标明",
        region: display(row.region) ?? "未核实",
        period: display(row.period) ?? "未核实",
        access: display(row.access) ?? "未核实",
        reason: display(row.reason) ?? "证据不足",
        gap: display(row.gap) ?? "未说明",
      },
      reference: { label: source, ...(citationNumber === undefined ? {} : { citationNumber }) },
    });
  }
  return {
    origin: { runId: batch.runId, turnId: batch.turnId },
    ref: { objectId: batch.batchId, version: batch.version },
    rows,
  };
}

export function candidateTable(batch?: CandidateBatch): ResearchObject<"table"> | undefined {
  const result = project(batch);
  if (!result) return;
  const rows = result.rows.map(({ id, cells, reference }) => ({ id, cells, references: [reference] }));
  return {
    origin: result.origin,
    ref: { kind: "table", ...result.ref },
    title: "候选资料对比",
    content: { status: "ready", payload: { columns, rows } },
  };
}

export function candidateResources(batch?: CandidateBatch, actions: readonly ObjectAction[] = []): ResearchObject<"resources"> | undefined {
  const result = project(batch);
  if (!result) return;
  const items = result.rows.map(({ id, cells, reference }) => ({
    id,
    title: cells.name,
    type: cells.type,
    source: reference.citationNumber ? "[" + reference.citationNumber + "] " + reference.label : reference.label,
    summary: [
      "区域 " + cells.region, "观测时段 " + cells.period, "获取状态 " + cells.access,
      "适用依据 " + cells.reason, "待核实项 " + cells.gap,
    ].join(" · "),
  }));
  // Opening a verified item is explicit. No implicit download, citation,
  // range adoption or action against the whole batch is introduced here.
  const targets = new Set(items.map(item => item.id));
  const allowed = actions.filter(a => (a.kind === "open" || a.kind === "source") &&
    a.target !== undefined && targets.has(a.target) && identifier(a.id) && display(a.label) === a.label);
  return {
    origin: result.origin,
    ref: { kind: "resources", ...result.ref },
    title: "候选资料",
    content: { status: "ready", payload: { items } },
    ...(allowed.length ? { actions: allowed } : {}),
  };
}
