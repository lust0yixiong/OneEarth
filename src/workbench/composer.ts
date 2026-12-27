import type { PaperHead } from "../domain/current-paper";
import type { ScopeItem } from "../domain/question-scope";
import { randomId } from "../domain/id";

export type Attachment = Extract<ScopeItem, { kind: "dataset" | "reference" }>;
export type DraftLocator = { kind: "dataset"; id: string; dsKey?: string } | { kind: "reference"; messageId: string; number: number };
export type DraftAttachment = { instance: string; locator: DraftLocator; item?: Attachment; head?: PaperHead };
export type ComposerState = { conversation: string; text: string; revision: string; attachments: DraftAttachment[] };
export type SubmissionDraft = { conversation: string; operation: string; draftRevision?: string; instances: ReadonlySet<string> };

export function composerControls({ homeGlobe, embedded, hasScope, hasTime, trayOpen }: {
  homeGlobe: boolean; embedded: boolean; hasScope: boolean; hasTime: boolean; trayOpen: boolean;
}) {
  const landing = homeGlobe && !embedded;
  return { landing, menu: !landing, shelf: hasScope || (landing ? hasTime : trayOpen) };
}

export function draftAttachmentKey(item: DraftLocator) {
  return item.kind === "dataset" ? "dataset:" + item.id : "reference:" + JSON.stringify([item.messageId, item.number]);
}

export function editDraft(state: ComposerState, text: string): ComposerState {
  return { ...state, text, revision: randomId() };
}

export function addDraftAttachment(state: ComposerState, item: Attachment, limit: number, instance = randomId()): ComposerState {
  const key = draftAttachmentKey(item);
  if (state.attachments.length >= limit || state.attachments.some(row => draftAttachmentKey(row.locator) === key)) return state;
  const locator: DraftLocator = item.kind === "dataset" ? { kind: "dataset", id: item.id } : { kind: "reference", messageId: item.messageId, number: item.number };
  return { ...state, attachments: [...state.attachments, { instance, locator, item }] };
}

export function removeDraftAttachment(state: ComposerState, instance: string): ComposerState {
  return { ...state, attachments: state.attachments.filter(row => row.instance !== instance) };
}

export function snapshotDraft(state: ComposerState, operation: string, consumeText: boolean, attachments: readonly DraftAttachment[]): SubmissionDraft {
  return { conversation: state.conversation, operation, draftRevision: consumeText ? state.revision : undefined,
    instances: new Set(attachments.map(row => row.instance)) };
}

export function consumeDraft(state: ComposerState, accepted: SubmissionDraft, operation: string): ComposerState {
  if (state.conversation !== accepted.conversation || operation !== accepted.operation) return state;
  const next = accepted.draftRevision === state.revision ? editDraft(state, "") : state;
  return { ...next, attachments: next.attachments.filter(row => !accepted.instances.has(row.instance)) };
}

export { routeInput as composerRoute } from "./intent";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const identity = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
function readLocator(value: unknown): DraftLocator | undefined {
  if (!object(value)) return;
  if (value.kind === "dataset" && typeof value.id === "string" && /^[\x21-\x7e]{1,450}$/.test(value.id)) {
    const dsKey = value.dsKey;
    if (dsKey !== undefined && (typeof dsKey !== "string" || !dsKey || dsKey.length > 1000 ||
        dsKey.trim() !== dsKey || /[\x00-\x1f\x7f]/.test(dsKey))) return;
    return { kind: "dataset", id: value.id, ...(dsKey === undefined ? {} : { dsKey }) };
  }
  if (value.kind === "reference" && identity(value.messageId) && typeof value.number === "number" && Number.isSafeInteger(value.number) && value.number > 0)
    return { kind: "reference", messageId: value.messageId, number: value.number };
}

export function storeDraft(state: ComposerState) {
  return { conversation: state.conversation, question: state.text, revision: state.revision,
    attachments: state.attachments.map(({ instance, locator }) => ({ instance, locator })) };
}

export function restoreDraft(conversation: string, stored: unknown): ComposerState {
  const valid = object(stored);
  const revision = valid && stored.conversation === conversation && identity(stored.revision) ? stored.revision : undefined;
  const seen = new Set<string>();
  const attachments: DraftAttachment[] = [];
  if (valid && (stored.conversation === undefined || stored.conversation === conversation) && Array.isArray(stored.attachments)) {
    for (const row of stored.attachments.slice(0, 10)) {
      if (!object(row)) continue;
      const locator = readLocator(row.locator);
      if (!locator || seen.has(draftAttachmentKey(locator))) continue;
      seen.add(draftAttachmentKey(locator));
      attachments.push({ locator, instance: revision && identity(row.instance) ? row.instance : randomId() });
    }
  }
  const text = valid && (stored.conversation === undefined || stored.conversation === conversation) && typeof stored.question === "string" ? stored.question.slice(0, 4000) : "";
  return { conversation, text, revision: revision ?? randomId(), attachments };
}

export function storeReceipt(receipt: SubmissionDraft) {
  return { conversation: receipt.conversation, operation: receipt.operation, draftRevision: receipt.draftRevision, instances: [...receipt.instances] };
}

export function restoreReceipt(conversation: string, operation: string, value: unknown): SubmissionDraft | undefined {
  if (!object(value) || value.conversation !== conversation || value.operation !== operation || !identity(operation) ||
    (value.draftRevision !== undefined && !identity(value.draftRevision)) || !Array.isArray(value.instances) || value.instances.length > 10 ||
    !value.instances.every(identity)) return;
  return { conversation, operation, draftRevision: value.draftRevision, instances: new Set(value.instances) };
}
