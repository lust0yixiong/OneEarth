import { useCallback, useLayoutEffect, useState, type SetStateAction } from "react";
import { accountSignal } from "../domain/account-runtime";
import { randomId } from "../domain/id";
import type { ComposerState } from "./composer";
import { activeDraftFeedback, applyFollowUp, type DraftEditor, type FollowUp } from "./follow-up-draft";

export function useWorkspaceDraft(initial: ComposerState) {
  const [editor, setEditor] = useState<DraftEditor>({ draft: initial });
  const updateDraft = useCallback((change: SetStateAction<ComposerState>) => {
    setEditor(previous => {
      const draft = typeof change === "function" ? change(previous.draft) : change;
      return draft === previous.draft ? previous : { draft,
        feedback: draft.revision === previous.draft.revision ? previous.feedback : undefined };
    });
  }, []);
  function apply(requested: FollowUp, current: FollowUp | undefined) {
    if (accountSignal.aborted) return;
    const revision = randomId();
    setEditor(previous => applyFollowUp(previous, requested, current, revision));
  }
  return { editor, updateDraft, apply, clear: useCallback(() => {
    setEditor(previous => previous.feedback ? { draft: previous.draft } : previous);
  }, []) };
}

export function useDraftFeedback(editor: DraftEditor, current: FollowUp | undefined, clear: () => void,
  input: { current: HTMLTextAreaElement | null }) {
  const feedback = activeDraftFeedback(editor, current);
  useLayoutEffect(() => {
    if (editor.feedback && !feedback) clear();
    if (feedback?.kind === "filled") input.current?.focus({ preventScroll: true });
  }, [editor.feedback, feedback, clear, input]);
  return feedback;
}
