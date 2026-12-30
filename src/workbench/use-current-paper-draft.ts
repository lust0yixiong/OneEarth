import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { randomId } from "../domain/id";
import type { ChatResponseError } from "../domain/chat-response";
import { samePaperHead, type PaperHead } from "../domain/current-paper";
import { accountSignal } from "../domain/account-runtime";
import { CurrentPaperError, type CurrentPaper } from "../domain/current-paper-client";
import type { ComposerState, DraftAttachment, DraftLocator } from "./composer";
import { addPaperDraftAttachment, applyPaperProofs, forgetPaperProofs, sameDraftForSubmission } from "./current-paper-draft";
import { verifyPaperAttachments } from "./current-paper-workbench";
import { readingFailure, withdrawRead, type ReadingFailure } from "./request-intent";

const datasets = (attachments: readonly DraftAttachment[]) =>
  attachments.flatMap(row => row.locator.kind === "dataset" ? [row.locator] : []);
export type PaperReadWithdrawal = Readonly<{ message: string; state: "withdrawn" | "unverified"; target?: CurrentPaper; displayed?: PaperHead; sentSequence?: number; checking?: boolean }>;

type ActiveCheck = { ids: ReadonlySet<string>; controller: AbortController };

export function useCurrentPaperDraft(draft: ComposerState, setDraft: (change: SetStateAction<ComposerState>) => void,
  limit: number, notice: (message: string) => void) {
  const active = useRef(new Set<ActiveCheck>());
  const latest = useRef(new Map<string, AbortController>());
  // A completed add can precede React's layout commit. Tie its proof to the exact input row.
  const renewed = useRef(new WeakMap<DraftAttachment, { head: PaperHead; sequence: number }>());
  const suspended = useRef(new Map<string, {
    original: DraftAttachment; placeholder: DraftAttachment; withdrawal: PaperReadWithdrawal;
  }>());
  const proofSequence = useRef(0);
  const beginReading = useCallback(() => ++proofSequence.current, []);
  const verifiedAt = useRef(new WeakMap<object, number>());
  const unavailable = useRef(new Set<string>());
  const epochs = useRef(new Map<string, PaperReadWithdrawal>());
  const [withdrawals, setWithdrawals] = useState<ReadonlyMap<string, PaperReadWithdrawal>>(() => new Map());
  const live = useRef(draft);
  const [refresh, setRefresh] = useState(0);
  useLayoutEffect(() => { live.current = draft; }, [draft]);
  useEffect(() => () => {
    for (const check of active.current) check.controller.abort();
    active.current.clear();
    suspended.current.clear();
  }, [draft.conversation]);

  const check = useCallback((ids: readonly string[], origin?: AbortSignal) => {
    const controller = new AbortController();
    const task = { controller, ids: new Set(ids) };
    active.current.add(task);
    const signal = AbortSignal.any(origin ? [controller.signal, accountSignal, origin] : [controller.signal, accountSignal]);
    // A later check owns only its own IDs. Finishing it never revives an older check.
    for (const id of ids) latest.current.set(id, controller);
    const current = (id: string) => latest.current.get(id) === controller;
    return { controller, signal, current, finish: () => {
      active.current.delete(task);
      for (const id of ids) if (current(id)) {
        latest.current.delete(id);
        const held = suspended.current.get(id);
        if (held) {
          suspended.current.delete(id);
          const withdrawal = { ...held.withdrawal, checking: false };
          epochs.current.set(id, withdrawal);
          setWithdrawals(previous => new Map(previous).set(id, withdrawal));
        }
      }
    } };
  }, []);

  const withdraw = useCallback((id: string, failure: ReadingFailure, target?: DraftAttachment) => {
    suspended.current.delete(id);
    const withdrawal: PaperReadWithdrawal = { message: failure.error, state: withdrawRead(failure.status) ? "withdrawn" : "unverified" };
    epochs.current.set(id, withdrawal);
    setWithdrawals(previous => new Map(previous).set(id, withdrawal));
    unavailable.current.add(id);
    for (const task of active.current) if (task.ids.has(id)) task.controller.abort();
    setDraft(state => target && !state.attachments.includes(target) ? state : forgetPaperProofs(state, new Set([id])));
  }, [setDraft]);

  const conversation = draft.conversation;
  const pending = draft.attachments.filter(row => !row.item && row.locator.kind === "dataset" && !unavailable.current.has(row.locator.id));
  const pendingKey = pending.map(row => row.instance).join("/");
  useEffect(() => {
    if (!pendingKey) return;
    const locators = datasets(pending);
    const task = check(locators.map(row => row.id));
    const sequence = ++proofSequence.current;
    const currentRows = () => pending.filter(row => row.locator.kind === "dataset" && task.current(row.locator.id) &&
      live.current.attachments.includes(row));
    void verifyPaperAttachments(locators, task.signal).then(({ entries }) => {
      if (task.signal.aborted) return;
      for (const proof of entries) verifiedAt.current.set(proof.item, sequence);
      const current = currentRows();
      if (current.length) setDraft(state => applyPaperProofs(state, conversation, current.filter(row => state.attachments.includes(row)), entries));
    }).catch(error => {
      if (task.signal.aborted) return;
      const failure = readingFailure(error);
      if ("aborted" in failure) return;
      const current = currentRows();
      for (const row of current) if (row.locator.kind === "dataset") withdraw(row.locator.id, failure, row);
      if (current.length) notice(failure.error);
    }).finally(task.finish);
    return () => { task.controller.abort(); task.finish(); };
  }, [check, conversation, notice, pendingKey, refresh, setDraft, withdraw]);

  async function add(parent: CurrentPaper, stillActive: () => boolean, intent: "verify" | "follow-up" = "verify") {
    if (!stillActive() || accountSignal.aborted) return false;
    const find = (state: ComposerState) => state.attachments.find(row => row.locator.kind === "dataset" && row.locator.id === parent.id);
    const original = find(live.current);
    const task = check([parent.id]);
    const epoch = epochs.current.get(parent.id);
    const owns = (state: ComposerState, placeholder?: DraftAttachment) => {
      const row = find(state);
      return row === original || (!!placeholder && row === placeholder);
    };
    const placeholder = () => {
      const held = suspended.current.get(parent.id);
      return held && held.original === original ? held.placeholder : undefined;
    };
    const current = () => !task.signal.aborted && task.current(parent.id) && stillActive() &&
      live.current.conversation === conversation && owns(live.current, placeholder()) && epochs.current.get(parent.id) === epoch;
    try {
      const { entries: [confirmed] } = await verifyPaperAttachments([parent], task.signal, parent.head);
      if (!confirmed || !current()) return false;
      // Order an explicit reapproval by acquisition, not by the start of its first read.
      const sequence = ++proofSequence.current;
      if (original?.locator.kind === "dataset") {
        if (original.locator.dsKey !== undefined && original.locator.dsKey !== confirmed.locator.dsKey) return false;
        renewed.current.set(original, { head: confirmed.head, sequence });
      }
      verifiedAt.current.set(confirmed.item, sequence);
      const replacement = placeholder();
      const held = suspended.current.get(parent.id);
      if (held && (held.original === original || held.placeholder === original)) {
        suspended.current.delete(parent.id);
        setWithdrawals(previous => {
          if (previous.get(parent.id) !== held.withdrawal) return previous;
          const next = new Map(previous);
          next.delete(parent.id);
          return next;
        });
      }
      unavailable.current.delete(parent.id);
      // An explicit follow-up owns this selection even when the paper and its
      // publication are unchanged. A background proof refresh keeps the old ID.
      const instance = original && intent === "follow-up" ? randomId() : undefined;
      setDraft(state => {
        if (state.conversation !== conversation || !owns(state, replacement)) return state;
        if (!original) return addPaperDraftAttachment(state, confirmed, limit);
        if (!instance) return applyPaperProofs(state, conversation, [original], [confirmed]);
        return { ...state, attachments: state.attachments.map(row =>
          row === original || row === replacement ? { ...row, ...confirmed, instance } : row) };
      });
      return true;
    } catch (error) {
      if (!current()) return false;
      const failure = readingFailure(error);
      if ("aborted" in failure) return false;
      withdraw(parent.id, failure, find(live.current));
      notice(failure.error);
      return false;
    } finally { task.finish(); }
  }

  async function verifyForSend(submitted: ComposerState, signal: AbortSignal) {
    const locators: Extract<DraftLocator, { kind: "dataset" }>[] = datasets(submitted.attachments);
    if (locators.length !== submitted.attachments.length) throw Error("原轮历史引用尚无当前使用资格，请保留草稿并重新选择可读资料。");
    const ids = locators.map(row => row.id);
    if (ids.some(id => suspended.current.has(id))) throw Error("资料正在重新核对，请稍后再发送。");
    const task = check(ids, signal);
    const expected = ids.map(id => epochs.current.get(id));
    try {
      const { entries, paperHead } = await verifyPaperAttachments(locators, task.signal);
      task.signal.throwIfAborted();
      let sent = submitted.attachments;
      let sentSequence = proofSequence.current;
      const recheck = () => {
        signal.throwIfAborted();
        if (!sameDraftForSubmission(live.current, submitted, entries))
          throw Error("草稿已经修改，未发送原内容。请核对后再次发送。");
        // An unchanged display may lag a routine publication advance. Only a newly
        // acquired proof on this instance can contradict the dual read.
        if (paperHead && submitted.attachments.some((original, index) => {
          const row = live.current.attachments[index];
          const replacement = renewed.current.get(row)?.head ?? (row !== original ? row.head : undefined);
          return replacement && !samePaperHead(replacement, paperHead);
        })) throw Error("引用已重新核准到其他发布版本，请核对后再次发送。");
        if (ids.some((id, index) => epochs.current.get(id) !== expected[index]))
          throw Error("草稿引用的当前授权已经变化，请重新核对后发送。");
        sent = live.current.attachments;
        sentSequence = proofSequence.current;
      };
      recheck();
      const onPaperRefusal = (error: ChatResponseError) => {
        if (signal.aborted || !paperHead || live.current.conversation !== conversation) return;
        const denied = error.code === "EXECUTOR_DATASET_CHANGED" || error.code === "EXECUTOR_DATASET_FORBIDDEN" ||
          error.code === "EXECUTOR_DATASET_NOT_FOUND";
        if (!denied && error.code !== "EXECUTOR_DATASET_UNAVAILABLE" &&
            error.code !== "EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED") return;
        // The response identifies the submitted batch, never an individual culprit.
        for (const [index, { locator }] of entries.entries()) {
          const { id, dsKey } = locator;
          const original = sent[index];
          if ((renewed.current.get(original)?.sequence ?? 0) > sentSequence) continue;
          const matches = (candidate: DraftAttachment) => candidate.locator.kind === "dataset" &&
            candidate.locator.id === id && (candidate.locator.dsKey === undefined || candidate.locator.dsKey === dsKey) &&
            (candidate === original || (candidate.instance === original.instance && !!candidate.item &&
              (verifiedAt.current.get(candidate.item) ?? Infinity) <= sentSequence));
          const row = live.current.attachments.find(matches);
          if (!row || epochs.current.get(id) !== expected[index]) continue;
          // A pending restore started before POST can finish on either side of the refusal.
          // A later proof, even for the same instance and head, belongs to a new check.
          const withdrawal: PaperReadWithdrawal = { message: error.message, target: { id, dsKey, head: paperHead },
            displayed: row.head, sentSequence,
            state: denied && entries.length === 1 ? "withdrawn" : "unverified" };
          epochs.current.set(id, withdrawal);
          unavailable.current.add(id);
          setWithdrawals(previous => new Map(previous).set(id, withdrawal));
          // Replace even a proofless row so a late restore cannot fill it again.
          setDraft(state => state.conversation !== conversation ? state : { ...state,
            attachments: state.attachments.map(candidate => matches(candidate)
              ? { instance: candidate.instance, locator: candidate.locator } : candidate) });
        }
      };
      return { items: entries.map(entry => entry.item), paperHead, recheck, onPaperRefusal };
    } catch (error) {
      signal.throwIfAborted();
      if (!task.signal.aborted && error instanceof CurrentPaperError) {
        const failure = readingFailure(error);
        if (!("aborted" in failure) && live.current.conversation === conversation) {
          for (const [index, row] of submitted.attachments.entries()) {
            const id = ids[index];
            if (accountSignal.aborted || !live.current.attachments.includes(row) ||
                renewed.current.has(row) || epochs.current.get(id) !== expected[index]) continue;
            if (task.current(id) || !latest.current.has(id)) {
              withdraw(id, failure, row);
              continue;
            }
            // Hide immediately. Only the ongoing check may replace this exact placeholder.
            const placeholder = { instance: row.instance, locator: row.locator };
            const withdrawal: PaperReadWithdrawal = { message: failure.error, checking: true,
              state: withdrawRead(failure.status) ? "withdrawn" : "unverified" };
            suspended.current.set(id, { original: row, placeholder, withdrawal });
            unavailable.current.add(id);
            setWithdrawals(previous => new Map(previous).set(id, withdrawal));
            setDraft(state => state.conversation !== conversation ? state : { ...state,
              attachments: state.attachments.map(candidate => candidate === row ? placeholder : candidate) });
          }
        }
      }
      throw error;
    } finally { task.finish(); }
  }

  function retry() {
    for (const id of unavailable.current) if (!suspended.current.has(id)) unavailable.current.delete(id);
    setRefresh(value => value + 1);
  }

  return { add, beginReading, onUnavailable: withdraw, withdrawals, verifyForSend, retry };
}
