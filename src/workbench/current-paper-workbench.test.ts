import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useCurrentPaperDraft } from "./use-current-paper-draft";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { CurrentPaperError } from "../domain/current-paper-client";
import { validCurrentInput, type CurrentPaperInput } from "../domain/current-paper";
import { ChatResponseError } from "../domain/chat-response";
import { submitNativeChat } from "../domain/native-chat-client";
import { readOneEarthAgUiSubmission } from "../domain/native-ag-ui";
import { scopedQuestionContext } from "../domain/question-scope";
import { confirmationSubmission, newTurnSubmission, submitPreparedTurn } from "./chat-submission";
import { submitAfterLocalSave } from "./confirmation-recovery";
import { addPaperDraftAttachment, applyPaperProofs, forgetPaperProofs, sameDraftForSubmission } from "./current-paper-draft";
import { readCurrentPaperView, verifyPaperAttachments } from "./current-paper-workbench";
import { editDraft, removeDraftAttachment, restoreDraft, storeDraft, type ComposerState } from "./composer";
import { readingFailure, requestTicket, resultForTicket, withdrawRead, type RequestTicket } from "./request-intent";

const id = "earthnano:" + "a".repeat(64);
const dsKey = "fixture-dataset";
const head = { generation: "fixture-generation", revision: "fixture-revision" };
const nextHead = { ...head, revision: "fixture-next" };
const locator = { id, dsKey };
const parent = { ...locator, head };
const paper = {
  ...locator, papers: 1, paperTitle: "Fixture paper", studyContext: "", points: [],
  need: { product: "Fixture title", source: "文献资料", datasetId: dsKey, profile: { role: "data", coverage: "" },
    tabs: [{ kind: "table", label: "论文用法（本页）", rows: [[0, "", "", "", "fixture-paper", dsKey]] }] },
};
const signal = () => new AbortController().signal;
const current = (expectedHead?: typeof head): CurrentPaperInput =>
  ({ operation: "current", ids: [id], ...(expectedHead && { expectedHead }) });
const page = (returnedHead = head, record = paper) => Response.json({ head: returnedHead, records: [record] });

function transport(t: TestContext, replies: (() => Response | Promise<Response>)[],
  other?: (path: string, init: RequestInit) => Response) {
  const calls: CurrentPaperInput[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (other && path !== "/api/paper-records/current") return other(path, init);
    assert.equal(path, "/api/paper-records/current");
    assert.equal(init.method, "POST");
    assert.equal(init.cache, "no-store");
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.referrerPolicy, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(typeof init.body, "string");
    if (typeof init.body !== "string") throw Error("missing application body");
    const input: unknown = JSON.parse(init.body);
    if (!validCurrentInput(input)) throw Error("invalid application body");
    calls.push(input);
    const reply = replies.shift();
    if (!reply) throw Error("unexpected request");
    return reply();
  });
  return calls;
}

function ticket(key: string): RequestTicket {
  const issued = requestTicket(key);
  assert.ok(issued);
  return issued;
}

function failure(error: unknown) {
  const result = readingFailure(error);
  if ("aborted" in result) throw result.reason;
  return result;
}

test("same-ID current parent errors suppress older detail and preserve the status supplied by the actual client", async t => {
  const statuses = [401, 403, 404, 409, 410, 503];
  const calls = transport(t, [() => page(), ...statuses.map(status => () => new Response(null, { status })), () => page()]);
  const first = ticket("same-id/overview");
  const old = { ticket: first, state: "ready" as const, data: await readCurrentPaperView(id, "overview", "", signal()) };
  assert.equal(resultForTicket(first, old), old); // Unchanged reading intent across layouts.
  for (const status of statuses) {
    const retry = ticket(first.key);
    assert.equal(resultForTicket(retry, old), undefined);
    await assert.rejects(readCurrentPaperView(id, "overview", "", signal(), parent), (error: unknown) => {
      assert.ok(error instanceof CurrentPaperError);
      const actual = failure(error);
      assert.equal(actual.status, status);
      assert.equal(withdrawRead(actual.status), status !== 503);
      const refused = { ticket: retry, state: "error" as const, ...actual };
      assert.equal(resultForTicket(retry, refused)?.state, "error");
      assert.equal(resultForTicket(first, refused), undefined);
      return true;
    });
  }
  assert.equal((await readCurrentPaperView(id, "overview", "", signal(), parent)).content.kind, "overview");
  assert.deepEqual(calls, [current(), ...Array.from({ length: 7 }, () => current(head))]);
});

test("question and evidence 404 recheck exactly the original parent before reporting a child unavailable", async t => {
  const missing = () => new Response(null, { status: 404 });
  const calls = transport(t, [() => page(), missing, () => page(), () => page(), missing, missing,
    () => page(), missing, () => page(nextHead)]);
  const questions = await readCurrentPaperView(id, "questions", "fixture-cursor", signal(), parent);
  assert.equal(questions.content.kind, "unavailable");
  assert.deepEqual(questions.parent, parent);
  await assert.rejects(readCurrentPaperView(id, "evidence", "", signal(), parent), error => failure(error).status === 404);
  await assert.rejects(readCurrentPaperView(id, "evidence", "", signal(), parent), error => failure(error).status === 409);
  assert.deepEqual(calls, [
    current(head), { operation: "questions", id, dsKey, expectedHead: head, cursor: "fixture-cursor" }, current(head),
    current(head), { operation: "evidence", id, dsKey, expectedHead: head }, current(head),
    current(head), { operation: "evidence", id, dsKey, expectedHead: head }, current(head),
  ]);
});

test("current child accepts verified empty data, rejects stale or historical results, and preserves an abort reason", async t => {
  const emptyQuestions = { items: [], nextCursor: null };
  const emptyEvidence = { dataset: null, papers: [] };
  let late: ((value: Response) => void) | undefined;
  let childStarted: (() => void) | undefined;
  const started = new Promise<void>(resolve => { childStarted = resolve; });
  const calls = transport(t, [
    () => page(), () => Response.json({ ...parent, value: emptyQuestions }), () => page(),
    () => page(), () => Response.json({ ...parent, value: emptyEvidence }), () => page(),
    () => page(), () => Response.json({ ...parent, head: nextHead, value: emptyEvidence }),
    () => Response.json([paper]),
    () => page(), () => new Promise(resolve => { late = resolve; childStarted?.(); }),
  ]);
  const questions = await readCurrentPaperView(id, "questions", "", signal());
  assert.deepEqual(questions.content, { kind: "questions", value: emptyQuestions });
  const evidence = await readCurrentPaperView(id, "evidence", "", signal(), parent);
  assert.deepEqual(evidence.content, { kind: "evidence", value: emptyEvidence });
  await assert.rejects(readCurrentPaperView(id, "evidence", "", signal(), parent), error => failure(error).status === 409);
  await assert.rejects(readCurrentPaperView(id, "overview", "", signal()), error => failure(error).status === 503);

  const oldTicket = ticket("same-id/evidence");
  const currentTicket = ticket(oldTicket.key);
  const controller = new AbortController();
  const stale = readCurrentPaperView(id, "evidence", "", controller.signal, parent);
  await started;
  const aborted = new DOMException("superseded", "AbortError");
  controller.abort(aborted);
  assert.ok(late);
  late(Response.json({ ...parent, value: emptyEvidence }));
  await assert.rejects(stale, error => {
    assert.equal(error, aborted);
    assert.deepEqual(readingFailure(error), { aborted: true, reason: aborted });
    return true;
  });
  assert.equal(resultForTicket(currentTicket, { ticket: oldTicket, state: "ready", data: evidence }), undefined);
  assert.equal(calls.length, 11); // No final reread after a cancelled child.
});

test("a draft can only regain its exact current paper identity after a same-head reread", async t => {
  const calls = transport(t, [() => page(), () => page(), () => new Response(null, { status: 503 }),
    () => page(), () => page(), () => page(), () => page(head, { ...paper, dsKey: "other", need: { ...paper.need, datasetId: "other" } })]);
  const original: ComposerState = { conversation: "fixture-session", revision: "00000000-0000-4000-8000-000000000000", text: "editable", attachments: [] };
  const { entries: verified, paperHead } = await verifyPaperAttachments([locator], signal());
  assert.deepEqual(paperHead, head);
  const added = addPaperDraftAttachment(original, verified[0], 10);
  const [saved] = added.attachments;
  assert.equal(saved.item?.kind, "dataset");
  assert.equal(verified[0].item.version, null);
  assert.deepEqual(saved.locator, { kind: "dataset", ...locator });
  const persisted = storeDraft(added);
  assert.ok(!Object.hasOwn(persisted.attachments[0], "item"));
  assert.ok(!Object.hasOwn(persisted, "head"));
  const restored = restoreDraft(original.conversation, persisted);
  assert.equal(restored.attachments[0].item, undefined);
  await assert.rejects(verifyPaperAttachments([locator], signal()), error => failure(error).status === 503);
  const waiting = forgetPaperProofs(added, new Set([id]));
  assert.equal(waiting.text, original.text);
  assert.equal(waiting.attachments[0].item, undefined);
  const { entries: currentProofs } = await verifyPaperAttachments([locator], signal());
  assert.deepEqual(applyPaperProofs(waiting, original.conversation, restored.attachments, currentProofs), added);
  await assert.rejects(verifyPaperAttachments([locator], signal()), error => failure(error).status === 409);
  assert.deepEqual(calls, [current(), current(head), current(), current(), current(head), current(), current(head)]);
  assert.equal(sameDraftForSubmission(added, restored), true);
  assert.equal(sameDraftForSubmission(editDraft(added, added.text), restored), false);
  const removed = removeDraftAttachment(added, saved.instance);
  const reinserted = addPaperDraftAttachment(removed, verified[0], 10);
  assert.equal(sameDraftForSubmission(reinserted, restored), false);
  assert.deepEqual(applyPaperProofs(removed, original.conversation, restored.attachments, currentProofs), removed);
  const differentWorkspace = { ...waiting, conversation: "fixture-other" };
  assert.equal(applyPaperProofs(differentWorkspace, original.conversation, restored.attachments, currentProofs), differentWorkspace);
  const noSavedKey = { ...restored, attachments: [{ instance: saved.instance, locator: { kind: "dataset" as const, id } }] };
  const rebound = { ...restored, attachments: [{ instance: saved.instance, locator: { kind: "dataset" as const, id, dsKey: "other" } }] };
  assert.equal(sameDraftForSubmission(restored, noSavedKey, currentProofs), true);
  assert.equal(sameDraftForSubmission(rebound, noSavedKey, currentProofs), false);
});

test("current attachment proof spans every SDK batch and does not issue a head if the final batch changes", async t => {
  const records = Array.from({ length: 21 }, (_, i) => {
    const id = "earthnano:" + (i + 1).toString(16).padStart(64, "0");
    const dsKey = `fixture-${i}`;
    return { ...paper, id, dsKey, need: { ...paper.need, datasetId: dsKey } };
  });
  const locators = records.map(({ id, dsKey }) => ({ id, dsKey }));
  const fill = (from: number, until: number, returnedHead = head) => () =>
    Response.json({ head: returnedHead, records: records.slice(from, until) });
  const calls = transport(t, [fill(0, 20), fill(20, 21), fill(0, 20), fill(20, 21),
    fill(0, 20), fill(20, 21), fill(0, 20), fill(20, 21, nextHead)]);
  assert.deepEqual(await verifyPaperAttachments([], signal()), { entries: [] });
  const checked = await verifyPaperAttachments(locators, signal());
  assert.deepEqual(checked.paperHead, head);
  assert.deepEqual(checked.entries.map(({ locator }) => locator.id), records.map(row => row.id));
  assert.ok(checked.entries.every(({ item }) => item.version === null));
  await assert.rejects(verifyPaperAttachments(locators, signal()), error => failure(error).status === 409);
  assert.deepEqual(calls.map(input => input.expectedHead), [undefined, head, head, head, undefined, head, head, head]);
  assert.deepEqual(calls.map(input => input.operation === "current" && input.ids.length), [20, 1, 20, 1, 20, 1, 20, 1]);
});

test("HttpAgent sends the verified paper head only for an explicit new paper attachment and submits once on refusal", async t => {
  const origin = "http://127.0.0.1:36241";
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(origin) });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "location", descriptor);
    else Reflect.deleteProperty(globalThis, "location");
  });
  t.mock.method(console, "error", () => {});
  const uid = (number: number) => `${String(number).padStart(8, "0")}-0000-4000-8000-000000000000`;
  const run = { runId: uid(1), turnId: uid(2), threadId: uid(3) };
  const previous = uid(4);
  const research = { conversationId: run.threadId, revision: 0, actionId: null, range: null };
  const executor = { executorId: "oneearth" as const, modelServiceId: "deepseek", modelId: "fixture" };
  const key = "b".repeat(64);
  const sent: Record<string, unknown>[] = [];
  const calls = transport(t, [() => page(), () => page(), () => page(), () => page(nextHead)], (path, init) => {
    assert.equal(path, origin + "/api/ag-ui");
    assert.equal(init.method, "POST");
    assert.equal(typeof init.body, "string");
    if (typeof init.body !== "string") throw Error("missing AG-UI input");
    const decoded = readOneEarthAgUiSubmission(JSON.parse(init.body).forwardedProps);
    assert.ok(decoded);
    sent.push(decoded);
    if (sent.length === 5) return Response.json({ code: "EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED" }, { status: 422 });
    return sent.length === 1 ? Response.json({ code: "EXECUTOR_DATASET_CHANGED" }, { status: 409 }) : new Response(null, { status: 403 });
  });
  let accepted = 0;
  const progress = { onAccepted() { accepted++; }, onDraft() {}, onSummary() {}, onResearchProgress() {}, onStep() {}, onLifecycle() {} };
  const submit = (input: object, resume?: Parameters<typeof confirmationSubmission>[0], number = 1) =>
    submitNativeChat({ ...run, runId: uid(number) }, "New question", input, new AbortController(), progress, key, resume);
  const { entries, paperHead } = await verifyPaperAttachments([locator], signal());
  const context = scopedQuestionContext(entries.map(row => row.item), null);
  await assert.rejects(submit(newTurnSubmission(context, research, executor, undefined, [], paperHead)),
    error => error instanceof ChatResponseError && error.code === "EXECUTOR_DATASET_CHANGED");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].paperHead, head);
  assert.deepEqual(sent[0].context, context);
  assert.equal(entries[0].item.version, null);

  const ordinary = scopedQuestionContext([], null);
  await assert.rejects(submit(newTurnSubmission(ordinary, research, executor, undefined, []), undefined, 5), ChatResponseError);
  await assert.rejects(submit(newTurnSubmission(ordinary, research, executor, previous, [{ runId: previous, accessKey: key }]),
    undefined, 6), ChatResponseError);
  const resume = { interruptId: previous, status: "resolved" as const, payload: { choice: "proposed" } };
  await assert.rejects(submit(confirmationSubmission(resume, key), resume, 7), ChatResponseError);
  assert.equal(sent.length, 4);
  assert.ok(sent.slice(1).every(submission => !Object.hasOwn(submission, "paperHead")));
  assert.ok(!Object.hasOwn(sent[3], "context"));
  assert.equal(accepted, 0);

  let attempted = false;
  await assert.rejects(submitAfterLocalSave(async () => { await verifyPaperAttachments([locator], signal()); }, signal(), async () => {
    attempted = true;
  }), error => error instanceof CurrentPaperError && error.status === 409);
  assert.equal(attempted, false);
  assert.equal(sent.length, 4);
  assert.deepEqual(calls, [current(), current(head), current(), current(head)]);
  await assert.rejects(submit(newTurnSubmission(context, research, executor, undefined, [], paperHead), undefined, 8),
    error => error instanceof ChatResponseError && error.code === "EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED");
  assert.equal(sent.length, 5);
  assert.equal(accepted, 0);
});

test("paper refusal invalidates only the sent proof, preserving edits, replacements and other attachments", async t => {
  const replies: (() => Response | Promise<Response>)[] = [() => page(), () => page(), ...Array.from({ length: 14 }, () => () => page(nextHead))];
  const calls = transport(t, replies);
  const { entries: [proof] } = await verifyPaperAttachments([locator], signal());
  const base = addPaperDraftAttachment({ conversation: "fixture", revision: "draft", text: "q", attachments: [] }, proof, 10);
  const other = { instance: "other", locator: { kind: "reference" as const, messageId: "other", number: 1 } };
  for (const mode of ["changed", "unavailable", "authority", "reselected", "new-head", "same-head"] as const) {
    let draft = base;
    let api!: ReturnType<typeof useCurrentPaperDraft>;
    function Capture() {
      api = useCurrentPaperDraft(draft, change => { draft = typeof change === "function" ? change(draft) : change; }, 10, () => {});
      return null;
    }
    renderToStaticMarkup(createElement(Capture));
    const checked = await api.verifyForSend(draft, signal());
    checked.recheck();
    assert.deepEqual(checked.paperHead, nextHead);
    const [sent] = draft.attachments;
    assert.deepEqual(sent.head, head);
    if (mode === "new-head") {
      assert.ok(await api.add({ ...locator, head: nextHead }, () => true));
      assert.deepEqual(draft.attachments[0].head, nextHead);
      assert.equal(draft.attachments[0].instance, sent.instance);
    }
    const later = mode === "reselected" ? { ...sent, instance: "replacement" } :
      mode === "same-head" ? { ...sent, item: { ...proof.item } } : draft.attachments[0];
    draft = { ...editDraft(draft, "later"), attachments: [later, other] };
    for (const code of ["cancelled", "submission_rejected", "EXECUTOR_SOURCE_NOT_AUTHORIZED", "EXECUTOR_DATASET_UNKNOWN"])
      checked.onPaperRefusal(new ChatResponseError("irrelevant", code));
    assert.ok(draft.attachments[0].item);
    checked.onPaperRefusal(new ChatResponseError("fixture", mode === "authority" ? "EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED" :
      mode === "unavailable" ? "EXECUTOR_DATASET_UNAVAILABLE" : "EXECUTOR_DATASET_CHANGED"));
    assert.equal(!!draft.attachments[0].item, mode === "reselected" || mode === "new-head" || mode === "same-head");
    assert.equal(draft.attachments[1], other);
    assert.equal(draft.text, "later");
    assert.equal(Object.hasOwn(storeDraft(draft).attachments[0], "head"), false);
  }

  for (const mode of ["send", "add-success", "add-failure", "removed", "denied", "send-success", "send-inactive", "prepare", "send-pending", "post-renewed"] as const) {
    let draft = base;
    let api!: ReturnType<typeof useCurrentPaperDraft>;
    function Capture() {
      api = useCurrentPaperDraft(draft, change => { draft = typeof change === "function" ? change(draft) : change; }, 10, () => {});
      return null;
    }
    renderToStaticMarkup(createElement(Capture));
    let release!: (response: Response) => void;
    const delayed = new Promise<Response>(resolve => { release = resolve; });
    let started!: () => void;
    const waiting = new Promise<void>(resolve => { started = resolve; });
    replies.push(() => page(), mode === "prepare" ? () => page() : () => { started(); return delayed; });
    const sending = mode.startsWith("send") || mode === "post-renewed";
    const response = mode === "send" || mode === "send-inactive" || mode === "send-pending" || mode === "add-failure" ? new Response(null, { status: 409 }) : page();
    if (mode === "prepare") {
      const checked = await api.verifyForSend(draft, signal());
      let discarded = false;
      const pending = submitPreparedTurn(async () => {
        started();
        await delayed;
        return { begin: () => assert.fail("stale begin"), discard: async () => { discarded = true; } };
      }, signal(), checked.recheck, async () => assert.fail("stale POST"));
      await waiting;
      replies.push(() => page(nextHead), () => page(nextHead));
      assert.ok(await api.add({ ...parent, head: nextHead }, () => true));
      release(response);
      await assert.rejects(pending, /重新核准/);
      assert.ok(discarded);
      assert.deepEqual(draft.attachments[0].head, nextHead);
      continue;
    }
    if (mode === "post-renewed") {
      const checking = api.verifyForSend(draft, signal());
      await waiting;
      let finish!: (response: Response) => void;
      replies.push(() => new Promise<Response>(resolve => { finish = resolve; }), () => page(nextHead));
      const adding = api.add({ ...parent, head: nextHead }, () => true);
      release(response);
      const verified = await checking;
      verified.recheck();
      finish(page(nextHead));
      assert.ok(await adding);
      verified.onPaperRefusal(new ChatResponseError("fixture", "EXECUTOR_DATASET_CHANGED"));
      assert.deepEqual(draft.attachments[0].head, nextHead);
      continue;
    }
    const old = sending
      ? assert.rejects(api.verifyForSend(draft, signal()), error => mode === "send-success"
        ? error instanceof Error && /重新核准/.test(error.message) : failure(error).status === 409)
      : api.add(parent, () => true);
    await waiting;
    assert.deepEqual(calls.slice(-2), [current(sending ? undefined : head), current(head)]);
    if (mode === "send-pending") {
      let finish!: (response: Response) => void;
      replies.push(() => new Promise<Response>(resolve => { finish = resolve; }), () => page(nextHead));
      const adding = api.add({ ...parent, head: nextHead }, () => true);
      release(response);
      await old;
      assert.deepEqual({ ...draft.attachments[0] }, { instance: base.attachments[0].instance, locator: proof.locator });
      finish(page(nextHead));
      assert.ok(await adding);
      assert.deepEqual(draft.attachments[0].head, nextHead);
      continue;
    }
    if (mode === "send-inactive") {
      replies.push(() => page(nextHead), () => page(nextHead));
      let active = true;
      const adding = api.add({ ...parent, head: nextHead }, () => active);
      active = false;
      assert.equal(await adding, false);
      release(response);
      await old;
      assert.equal(draft.attachments[0].item, undefined);
      continue;
    }
    if (mode === "removed") draft = removeDraftAttachment(draft, draft.attachments[0].instance);
    else if (mode === "denied") api.onUnavailable(id, { status: 403, error: "denied" });
    else {
      replies.push(() => page(nextHead), () => page(nextHead));
      assert.ok(await api.add({ ...parent, head: nextHead }, () => true));
    }
    release(response);
    await old;
    if (mode === "removed") assert.equal(draft.attachments.length, 0);
    else if (mode === "denied") assert.equal(draft.attachments[0].item, undefined);
    else assert.deepEqual(draft.attachments[0].head, nextHead);
  }
});

test("03 current, questions and evidence bound each head field in UTF-16 code units", () => {
  for (const operation of ["current", "questions", "evidence"]) {
    const input = operation === "current" ? current() : { operation, ...locator, ...(operation === "questions" && { cursor: "" }) };
    const accepts = (expectedHead: unknown) => validCurrentInput({ ...input, expectedHead });
    assert.equal(accepts({ generation: "地".repeat(200), revision: "🌍".repeat(100) }), true);
    assert.equal(accepts({ ...head, extra: true }), false);
    for (const field of ["generation", "revision"] as const) {
      const other = field === "generation" ? "revision" : "generation";
      assert.equal(accepts({ [other]: head[other] }), false);
      for (const value of ["a", "a".repeat(200), "a".repeat(198) + "🌍", "a b"])
        assert.equal(accepts({ ...head, [field]: value }), true);
      for (const value of ["", "a".repeat(201), "a".repeat(1200), "a".repeat(199) + "🌍", " a", "a ", "a\x00b", "a\x7fb", 1, null])
        assert.equal(accepts({ ...head, [field]: value }), false);
    }
  }
});

test("published study tables remain readable without inferring public question or excerpt identities", async t => {
  const key = "doi:10.1234/fixture";
  const source = { ...parent, dsKey: key };
  const studies = { kind: "table", label: "论文中的研究问题与步骤", columns: ["论文", "研究问题", "研究步骤"],
    rows: [["Sample study", "What is measured?", "Combine observations"]] };
  const usage = { kind: "table", label: "论文用法（本页）", columns: ["论文", "角色与用途", "变量", "研究背景", "论文 ID", "文内数据集 ID", "论文 DOI"],
    rows: [["Sample study", "observation", "water", "", "paper_1", "D2", ""]] };
  const metadata = { kind: "table", label: "官方元数据", columns: ["字段", "原始值", "元数据来源"],
    rows: [["constraints", "Restricted Access", "catalogue"]] };
  const record = { ...paper, dsKey:key, assertionCatalogKind:"metadata-with-usage", need: { ...paper.need, datasetId:key,
    profile:{ role:"index", coverage:"" }, tabs:[studies,usage,metadata] } };
  const reply = (recordValue = record, revision = head) => Response.json({head:revision,records:[recordValue]});
  const calls = transport(t, [() => reply(), () => reply(), () => reply(record,nextHead),
    () => new Response(null,{status:403}), () => reply({...record,need:{...record.need,tabs:[studies,{...usage,rows:[]},metadata]}})]);
  const questions = await readCurrentPaperView(id,"questions","",signal(),source);
  assert.deepEqual(questions.content, {kind:"study-table",rows:studies.rows});
  const evidence = await readCurrentPaperView(id,"evidence","",signal(),source);
  assert.deepEqual(evidence.content, {kind:"usage-table",rows:usage.rows,constraints:"Restricted Access"});
  await assert.rejects(readCurrentPaperView(id,"questions","",signal(),source), error => failure(error).status===409);
  await assert.rejects(readCurrentPaperView(id,"evidence","",signal(),source), error => failure(error).status===403);
  await assert.rejects(readCurrentPaperView(id,"questions","",signal(),source), error => failure(error).status===503);
  assert.deepEqual(calls,Array.from({length:5},()=>current(head)));
});

test("a verified follow-up selection survives both live and recovered receipts for the previous question",async t=>{
  const {observeAdvance,prepareAdvance,recoveredAdvanceGuard}=await import("./advance-binding");
  const {snapshotDraft,consumeDraft}=await import("./composer");
  const {randomUUID}=await import("node:crypto");
  const calls=transport(t,Array.from({length:6},()=>()=>page()));
  const {entries:[proof]}=await verifyPaperAttachments([locator],signal());
  const threadId=randomUUID();
  const submitted=addPaperDraftAttachment({conversation:threadId,revision:randomUUID(),text:"第一问",attachments:[]},proof,10);
  const run={threadId,runId:randomUUID(),turnId:randomUUID()};
  const receipt=snapshotDraft(submitted,run.runId,true,submitted.attachments);
  let draft=submitted;
  const read=()=>({view:{accountId:"synthetic",workspaceId:"workspace",conversationId:threadId,viewId:"current"},
    draft,now:1,effectiveParent:null,scopeRevision:0,pendingWorkspaceToolCallIds:[]});
  const seen=observeAdvance(read(),{identityVersion:2,advanceProof:{version:"0",token:"1".repeat(64)},
    effectiveParent:null,scopeRevision:0,pendingWorkspaceToolCallIds:[]},200);
  assert.ok(seen);
  const attempt=prepareAdvance(seen,read,run);
  attempt.dispatch([]);
  const oldGuard=recoveredAdvanceGuard(attempt.record,run,read(),read);
  let api!:ReturnType<typeof useCurrentPaperDraft>;
  function Capture(){
    api=useCurrentPaperDraft(draft,fn=>{draft=typeof fn==="function"?fn(draft):fn;},1,()=>{});
    return null;
  }
  renderToStaticMarkup(createElement(Capture));
  // Rechecking a publication is not an explicit user selection.
  assert(await api.add(parent,()=>true));
  assert.equal(draft.attachments[0].instance,submitted.attachments[0].instance);
  assert.equal(oldGuard(draft),true);
  renderToStaticMarkup(createElement(Capture));
  assert(await api.add(parent,()=>true,"follow-up"));
  assert.equal(calls.length,6);
  assert.equal(draft.attachments.length,1);
  const [selected]=draft.attachments;
  assert.deepEqual(selected.locator,submitted.attachments[0].locator);
  assert.notEqual(selected.instance,submitted.attachments[0].instance);
  assert.equal(attempt.accepted("run-started")(draft),false);
  assert.equal(oldGuard(draft),false);
  assert.equal(recoveredAdvanceGuard(attempt.record,run,read(),read)(draft),false);
  assert.equal(consumeDraft(draft,receipt,run.runId).attachments[0].instance,selected.instance);
  const reopened=restoreDraft(threadId,JSON.parse(JSON.stringify(storeDraft(draft))));
  assert.equal(reopened.attachments[0].instance,selected.instance);
  const next=snapshotDraft(draft,randomUUID(),true,draft.attachments);
  assert.deepEqual(consumeDraft(draft,next,next.operation).attachments,[]);
});

test("a dismissed follow-up selection leaves the submitted attachment unchanged",async t=>{
  transport(t,Array.from({length:4},()=>()=>page()));
  const {entries:[proof]}=await verifyPaperAttachments([locator],signal());
  const draft=addPaperDraftAttachment({conversation:"unchanged",revision:"stable",text:"q",attachments:[]},proof,1);
  let live=true,updates=0;
  let api!:ReturnType<typeof useCurrentPaperDraft>;
  function Capture(){
    api=useCurrentPaperDraft(draft,()=>{updates++;},1,()=>{});
    return null;
  }
  renderToStaticMarkup(createElement(Capture));
  const pending=api.add(parent,()=>live,"follow-up");
  live=false;
  assert.equal(await pending,false);
  assert.equal(updates,0);
});
