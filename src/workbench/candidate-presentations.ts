import { workspaceCollectionRevision as digest } from "../domain/workspace-collection-action";
import type { researchCandidates } from "./research-candidates";
import type { TableColumn } from "./objects/types";

type CandidateGroup = ReturnType<typeof researchCandidates>[number];
const columns: readonly TableColumn[] = [
  {id:"name", label:"产品"},
  {id:"doi", label:"关联 DOI"},
  {id:"scope", label:"范围与时段"},
  {id:"gap", label:"待核实"},
];

// The caller resolves highlights to row IDs. Only this batch supplies the
// values and actions; a missed ID must never silently produce a partial table.
export function focusCandidates(group: CandidateGroup, ids: readonly string[]): CandidateGroup {
  const {table, resources, rows, labels, entries, datasets} = group;
  if (!Array.isArray(ids) || !ids.length || ids.length > rows.length || new Set(ids).size !== ids.length ||
      table.content.status !== "ready" || resources.content.status !== "ready") return group;

  const positions = new Map(rows.map((row, index) => [row.id, index]));
  if (positions.size !== rows.length || table.content.payload.rows.length !== rows.length ||
      resources.content.payload.items.length !== rows.length) return group;
  const selected = [];
  const items = [];
  const comparison = [];
  const retained = new Set(ids);
  for (const id of ids) {
    const index = positions.get(id);
    if (index === undefined) return group;
    const row = rows[index];
    const item = resources.content.payload.items[index];
    const cell = table.content.payload.rows[index];
    const dataset = datasets.get(id);
    if (item?.id !== id || cell?.id !== id || !labels.has(id) || !dataset ||
        dataset.ref.objectId !== id || dataset.ref.version !== table.ref.version || dataset.content.status !== "ready" ||
        !("batchId" in dataset.origin) || dataset.origin.batchId !== row.batchId ||
        row.version !== table.ref.version || row.version !== resources.ref.version ||
        row.batchId !== table.ref.objectId || row.batchId !== resources.ref.objectId) return group;
    selected.push(row);
    items.push(item);
    const scope = [row.region, row.period === "观测时段未核验" ? undefined : row.period].filter(Boolean).join(" · ");
    const order = group.receiptOrder;
    const offset = order?.version === row.version && order.batchId === row.batchId ? order.ids.indexOf(id) : -1;
    comparison.push({
      id, ...(offset >= 0 && order.ids.lastIndexOf(id) === offset ? {number: offset + 1} : {}),
      cells: {
        name: cell.cells.name,
        doi: row.doi ?? "本轮未提供",
        scope: scope || "未核实",
        gap: [row.access?.startsWith("访问受限") ? "申请条件" : "文件", row.gap].filter(Boolean).join("、"),
      },
    });
  }

  // Preserve the receipt version but isolate local sorting and selection for
  // each ordered projection. The original objects remain available unchanged.
  const objectId = table.ref.objectId + "/focus/" + digest(ids);
  const size = ids.length;
  const source = size === rows.length ? "当前批次，文件待核。" : `选自本批 ${rows.length} 项候选，文件待核。`;
  return {
    ...group, rows: selected, count: size,
    labels: new Map(ids.map(id => [id, labels.get(id)!])),
    entries: new Map([...entries].filter(([id]) => retained.has(id))),
    datasets: new Map(ids.map(id => [id, datasets.get(id)!])),
    table: {
      ...table, ref:{...table.ref, objectId}, title:`候选资料对比 · ${size} 项`, source,
      content:{status:"ready", payload:{columns, rows: comparison}},
    },
    resources: {
      ...resources, ref:{...resources.ref, objectId}, title:`候选资料 · ${size} 项`, source,
      content:{status:"ready", payload:{items}},
      actions:resources.actions?.filter(action => action.target && retained.has(action.target)),
    },
  };
}
