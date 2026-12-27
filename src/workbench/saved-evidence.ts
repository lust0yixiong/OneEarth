import { accountSignal } from "../domain/account-runtime";
import { readAnswerSource, type AnswerSource } from "../domain/answer-projection";
import type { ResearchRecord } from "../domain/runtime-client";
import type { AnswerReference } from "../domain/types";
import { hasReadWebExcerpt } from "../domain/web-preview";

export type ReadableSourceRecords = ReadonlyMap<string, ResearchRecord>;
export type SavedEvidence = Readonly<{ source: AnswerSource; inheritedVersion?: string }>;

function sameReference(a: AnswerReference, b: AnswerReference) {
  if (a.kind === "asset" && b.kind === "asset") return a.id === b.id && a.title === b.title && a.source === b.source;
  return a.kind === "web" && b.kind === "web" && a.url === b.url && a.title === b.title &&
    a.sourceChannel === b.sourceChannel && a.referenceType === b.referenceType &&
    a.catalogueOrigin?.operationId === b.catalogueOrigin?.operationId &&
    a.catalogueOrigin?.batchId === b.catalogueOrigin?.batchId && a.catalogueOrigin?.itemId === b.catalogueOrigin?.itemId;
}

export function savedEvidence(record: ResearchRecord, citation: number, origins?: ReadableSourceRecords): SavedEvidence | undefined {
  if (accountSignal.aborted || record.result.answerProjectionInvalid || !Number.isSafeInteger(citation) || citation < 1) return;
  const facts = record.result.answerReferenceFacts?.filter(fact => fact.citationNumber === citation) ?? [];
  const inherited = facts.filter(fact => fact.origin);
  if (!inherited.length || record.catalogueRead !== undefined) {
    const source = readAnswerSource(record, citation);
    return source ? { source } : undefined;
  }

  // Never substitute an operation in the current round for an inherited origin.
  if (facts.length !== 1 || record.result.answerProjection !== undefined) return;
  const fact = inherited[0];
  const origin = fact.origin;
  const reference = record.result.answerNotes?.references?.[citation - 1];
  if (!origin || !reference || fact.sourceRunId !== record.id || fact.sourceTurnId !== record.turnId ||
      !sameReference(reference, fact.reference) || (reference.kind === "web" && reference.catalogueOrigin !== undefined)) return;
  const original = origins?.get(origin.sourceRunId);
  if (!original || original.id !== origin.sourceRunId || original.turnId !== origin.sourceTurnId ||
      original.conversationId !== record.conversationId) return;
  const candidates = original.result.answerReferenceFacts?.filter(item => item.number === origin.number &&
    item.sourceRunId === original.id && item.sourceTurnId === original.turnId) ?? [];
  if (candidates.length !== 1 || candidates[0].origin ||
      (fact.publishedVersion !== undefined && fact.publishedVersion !== candidates[0].publishedVersion)) return;
  const source = readAnswerSource(original, candidates[0].citationNumber);
  if (!source || !sameReference(reference, source.reference) || (fact.workspaceWebReceipt &&
      (fact.workspaceWebReceipt.operationId !== source.operationId || fact.workspaceWebReceipt.stepId !== source.stepId))) return;
  return { source, inheritedVersion: original.researchDelivery?.version };
}

export function savedSourceDisplay({ source }: SavedEvidence) {
  switch (source.kind) {
    case "paper": return { summary: source.paper.need.detail };
    case "catalogue": return {
      summary: source.item.catalogue?.descriptionExcerpt ? undefined : source.item.catalogue?.description,
      limitation: "本轮目录记录",
    };
    case "search": return { limitation: "检索结果（未读取原页）" };
    case "web": return hasReadWebExcerpt(source.savedSource) ? { summary: source.savedSource.pageExcerpt } : undefined;
  }
}

export function savedSourceKey(record: ResearchRecord, citation: number, saved: SavedEvidence) {
  const { source, inheritedVersion } = saved;
  const { target, sourceVersion, operationId, stepId, batchId } = source;
  return JSON.stringify([record.conversationId, record.id, record.turnId, record.researchDelivery?.version, record.updated,
    citation, source.kind, target.kind, target.objectId, target.version, sourceVersion, operationId, stepId, batchId, inheritedVersion]);
}

export function savedReferenceKey(record: ResearchRecord, citation: number, origins?: ReadableSourceRecords) {
  const saved = savedEvidence(record, citation, origins);
  if (saved) return savedSourceKey(record, citation, saved);
}

export function readOpenedReference(record: ResearchRecord | undefined, citation: number, openedKey: string, origins?: ReadableSourceRecords) {
  if (!record) return;
  const saved = savedEvidence(record, citation, origins);
  if (saved && savedSourceKey(record, citation, saved) === openedKey) return saved;
}
