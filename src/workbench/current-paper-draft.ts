import { addDraftAttachment, type ComposerState, type DraftAttachment } from "./composer";
import type { CurrentPaperAttachment } from "./current-paper-workbench";

export function applyPaperProofs(state: ComposerState, conversation: string,
  targeted: readonly DraftAttachment[], proofs: readonly CurrentPaperAttachment[]) {
  if (state.conversation !== conversation) return state;
  return { ...state, attachments: state.attachments.map(row => {
    const prior = targeted.find(entry => entry.instance === row.instance);
    const locator = row.locator;
    if (!prior || locator.kind !== "dataset" || prior.locator.kind !== "dataset" ||
        locator.id !== prior.locator.id || locator.dsKey !== prior.locator.dsKey) return row;
    const proof = proofs.find(item => item.locator.id === locator.id);
    if (!proof || (locator.dsKey !== undefined && locator.dsKey !== proof.locator.dsKey)) return row;
    return { ...row, ...proof };
  }) };
}

export function addPaperDraftAttachment(state: ComposerState, proof: CurrentPaperAttachment, limit: number) {
  const added = addDraftAttachment(state, proof.item, limit);
  if (added === state) return state;
  const last = added.attachments.at(-1);
  if (!last) return state;
  return { ...added, attachments: [...added.attachments.slice(0, -1), { ...last, ...proof }] };
}

export function forgetPaperProofs(state: ComposerState, ids: ReadonlySet<string>) {
  if (!state.attachments.some(row => row.item && row.locator.kind === "dataset" && ids.has(row.locator.id))) return state;
  return { ...state, attachments: state.attachments.map(row => {
    if (row.locator.kind !== "dataset" || !ids.has(row.locator.id)) return row;
    return { instance: row.instance, locator: row.locator };
  }) };
}

export function sameDraftForSubmission(current: ComposerState, submitted: ComposerState, proofs?: readonly CurrentPaperAttachment[]) {
  return current.conversation === submitted.conversation && current.revision === submitted.revision &&
    current.attachments.length === submitted.attachments.length && current.attachments.every(({ instance, locator }, i) => {
      const prior = submitted.attachments[i];
      return instance === prior.instance && (locator.kind === "dataset" && prior.locator.kind === "dataset"
        ? locator.id === prior.locator.id && (prior.locator.dsKey === undefined || locator.dsKey === prior.locator.dsKey) &&
          (locator.dsKey === undefined || !proofs || locator.dsKey === proofs.find(proof => proof.locator.id === locator.id)?.locator.dsKey)
        : locator.kind === "reference" && prior.locator.kind === "reference" &&
          locator.messageId === prior.locator.messageId && locator.number === prior.locator.number);
    });
}
