import type { ResearchRecord } from "../domain/runtime-client";
import { readWorkspaceDiscoveryBatches } from "../domain/workspace-discovery";
import type { EvidenceTab } from "../domain/types";
import type { EvidenceSource, ObjectOrigin, ResearchObject, TableCell } from "./objects";
import { savedEvidence, savedReferenceKey, savedSourceDisplay, type ReadableSourceRecords, type SavedEvidence } from "./saved-evidence";

const hasText = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const contentVersion = (record: ResearchRecord) => record.researchDelivery?.schema === 1 &&
  /^[a-f0-9]{64}$/.test(record.researchDelivery.version) ? record.researchDelivery.version : undefined;
const turn = (record: ResearchRecord): ObjectOrigin => ({ runId: record.id, turnId: record.turnId });

export function archivedResources(record?: ResearchRecord): ResearchObject<"resources"> | undefined {
  if (!record) return;
  const version = contentVersion(record);
  const batch = readWorkspaceDiscoveryBatches(record.result).at(-1);
  if (!version || !batch?.complete || batch.receiptVersion !== 1 || !batch.items.length) return;
  return { ref: { kind: "resources", objectId: batch.batchId, version }, origin: turn(record), title: "本轮资料",
    content: { status: "ready", payload: { items: batch.items.map(item => ({
      id: item.id, title: item.title, type: item.kind === "paper" ? "论文" : "资料", source: item.source,
    })) } } };
}

export function archivedEvidenceObject(record?: ResearchRecord, origins?: ReadableSourceRecords): ResearchObject<"evidence"> | undefined {
  if (!record) return;
  const version = contentVersion(record);
  const { answerNotes } = record.result;
  if (!version || !answerNotes) return;
  const sources: EvidenceSource[] = (answerNotes.references ?? []).flatMap((reference, index) => {
    const saved = savedEvidence(record, index + 1, origins);
    if (!saved || !hasText(reference.title)) return [];
    const kind = saved.source.kind === "paper" ? "paper" : "web";
    const display = savedSourceDisplay(saved);
    const excerpt = [display?.limitation, display?.summary].filter(hasText).join("\n");
    return [{ id: String(index + 1), kind, title: reference.title, citationNumber: index + 1,
      ...(excerpt && { excerpt }) }];
  });
  if (!sources.length && !hasText(answerNotes.basis) && !hasText(answerNotes.limitation)) return;
  return { ref: { kind: "evidence", objectId: "answer-evidence", version }, origin: turn(record), title: "本轮来源与依据",
    content: { status: "ready", payload: { summary: answerNotes.basis, limitation: answerNotes.limitation, sources } },
    actions: sources.map(source => ({ kind: "source", id: "source:" + source.id, target: source.id, label: "查看来源" })) };
}

export function archivedEvidenceSource(record: ResearchRecord, target: string | undefined, actionId: string, origins?: ReadableSourceRecords) {
  const object = archivedEvidenceObject(record, origins);
  const allowed = object?.actions?.find(action => action.kind === "source" && action.id === actionId && action.target === target);
  if (!allowed || object?.content.status !== "ready") return;
  const citation = object.content.payload.sources?.find(source => source.id === allowed.target)?.citationNumber;
  const key = citation === undefined ? undefined : savedReferenceKey(record, citation, origins);
  if (citation !== undefined && key) return { citation, key };
}

function tableFromTab(tab: EvidenceTab, origin: ObjectOrigin, objectId: string, version: string): ResearchObject<"table"> | undefined {
  if (tab.kind !== "table" || !Array.isArray(tab.columns) || !tab.columns.length || !tab.columns.every(hasText) ||
      !Array.isArray(tab.rows) || !tab.rows.length || !tab.rows.every(row => Array.isArray(row) && row.length === tab.columns?.length &&
        row.every(cell => cell === null || typeof cell === "string" || typeof cell === "number" && Number.isFinite(cell)))) return;
  if (tab.rowNumbers && (tab.rowNumbers.length !== tab.rows.length || new Set(tab.rowNumbers).size !== tab.rowNumbers.length ||
      tab.rowNumbers.some(number => !Number.isSafeInteger(number) || number < 0))) return;
  const columns = tab.columns.map((label, index) => ({ id: String(index), label }));
  return { ref: { kind: "table", objectId, version }, origin, title: tab.label,
    content: { status: "ready", payload: { columns, rows: tab.rows.map((row, index) => ({
      id: String(tab.rowNumbers?.[index] ?? index), number: tab.rowNumbers?.[index],
      cells: Object.fromEntries(row.map((value, column) => [String(column), value as TableCell])),
    })) } } };
}

export function archivedSourceObjects(record: ResearchRecord, citation: number, origins?: ReadableSourceRecords): ResearchObject[] {
  const saved = savedEvidence(record, citation, origins);
  return saved ? objectsForSavedSource(record, citation, saved) : [];
}

export function objectsForSavedSource(record: ResearchRecord, citation: number, saved: SavedEvidence): ResearchObject[] {
  const { source } = saved;
  const version = source.sourceVersion;
  const origin = { runId: record.id, turnId: record.turnId, citationNumber: citation };
  const objectId = "citation:" + citation;
  const display = savedSourceDisplay(saved);
  if (source.kind === "web" && display)
    return [{ ref: { kind: "web", objectId, version }, origin, title: source.reference.title,
      content: { status: "ready", payload: display } }];
  if (source.kind !== "paper") return [];
  const paper = source.paper;
  const objects: ResearchObject[] = [];
  if (display && hasText(display.summary)) objects.push({ ref: { kind: "dataset", objectId, version }, origin, title: source.reference.title,
    content: { status: "ready", payload: display } });
  for (const [index, tab] of paper.need.tabs.entries()) {
    if (tab.version !== version || !hasText(tab.label)) continue;
    const id = objectId + "/tab/" + index;
    const table = tableFromTab(tab, origin, id, version);
    if (table) objects.push(table);
    else if (tab.kind === "text" && hasText(tab.body)) objects.push({
      ref: { kind: "document", objectId: id, version }, origin, title: tab.label,
      content: { status: "ready", payload: { format: "markdown", body: tab.body } },
    });
    else if (tab.kind === "pdf" && typeof tab.sourcePage === "number" && Number.isSafeInteger(tab.sourcePage) && tab.sourcePage > 0 && hasText(tab.quote))
      objects.push({ ref: { kind: "document", objectId: id, version }, origin, title: tab.label,
        content: { status: "ready", payload: { format: "pdf", initialPage: tab.sourcePage, pages: [{ number: tab.sourcePage, excerpt: tab.quote }] } } });
  }
  return objects;
}
