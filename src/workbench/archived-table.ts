import type { ResearchRecord } from "../domain/runtime-client";
import type { ResearchObject, TableReference, TableRow } from "./objects";
import { savedEvidence } from "./saved-evidence";

export function archivedResearchTable(record: ResearchRecord | undefined): ResearchObject<"table"> | undefined {
  const original = record?.result.research?.rows;
  const delivery = record?.researchDelivery;
  if (!record || delivery?.schema !== 1 || !/^[a-f0-9]{64}$/.test(delivery.version) || !Array.isArray(original) || !original.length) return;
  const bySource = new Map<string, TableReference[]>();
  for (const [index, reference] of (record.result.answerNotes?.references ?? []).entries()) {
    if (!savedEvidence(record, index + 1)) continue;
    const key = reference.kind === "asset" ? reference.id : reference.url;
    const item = { label: reference.title, citationNumber: index + 1 };
    bySource.set(key, [...(bySource.get(key) ?? []), item]);
  }
  const seen = new Set<number>();
  const rows: TableRow[] = [];
  for (const row of original) {
    if (!row || !Number.isSafeInteger(row.index) || row.index < 0 || seen.has(row.index) ||
        typeof row.name !== "string" || typeof row.detail !== "string" || !Array.isArray(row.ids) ||
        !row.ids.every(id => typeof id === "string") || (row.references !== undefined &&
          (!Array.isArray(row.references) || !row.references.every(ref => typeof ref === "string")))) return;
    seen.add(row.index);
    const sources = [...new Set([...row.ids, ...(row.references ?? [])])];
    const references = sources.flatMap(source => bySource.get(source) ?? []);
    rows.push({ id: String(row.index), number: row.index, cells: { name: row.name, detail: row.detail },
      ...(references.length && { references }) });
  }
  return {
    ref: { kind: "table", objectId: "research-answer-rows", version: delivery.version },
    origin: { runId: record.id, turnId: record.turnId },
    title: "研究结果表",
    content: { status: "ready", payload: { columns: [{ id: "name", label: "名称" }, { id: "detail", label: "说明" }], rows } },
  };
}
