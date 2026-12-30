import test from "node:test";
import assert from "node:assert/strict";
import { readClaimedNativeTurn, submitNativeChat, recoverNativeChat, type ChatRun } from "../domain/native-chat-client";
import { scopedQuestionContext } from "../domain/question-scope";
import { readAgUiInput } from "../../server/ag-ui-input";
import { newTurnSubmission, confirmationSubmission, confirmationMessage } from "./chat-submission";
import { readConfirmationArchive, resolveConfirmedChild, submitAfterLocalSave } from "./confirmation-recovery";
import { confirmationAccess } from "./confirmation-access";
import { activateAccount } from "../domain/account-runtime";
import type { WorkspaceResearchState } from "../domain/workspace-research-state";
import type { OneEarthAgUiInterruptRecord } from "../domain/native-ag-ui";

const id = (n: number) => n.toString(16).padStart(8, "0") + "-0000-4000-8000-000000000000";
const run = (n: number): ChatRun => ({ runId: id(n), turnId: id(n + 20), threadId: id(1) });
const parent = run(2), child = run(3), other = run(4);
const accessKey = "f".repeat(64);
const origin = "http://127.0.0.1:36241";
const context = scopedQuestionContext([], null);
const progress = { onAccepted() {}, onDraft() {}, onSummary() {}, onResearchProgress() {}, onStep() {}, onLifecycle() {} };
const ownChoice: OneEarthAgUiInterruptRecord = { id: parent.runId, kind: "question-check", status: "resolved", resumedBy: child.runId,
  questionCheck: { originalQuestion: "Original user input", proposedQuestion: "Refined question" } };

test("real HttpAgent serialization sends adopted new turn, ordinary continuation and minimal protected confirmation", async () => {
  const beforeFetch = globalThis.fetch;
  const beforeLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(origin) });
  const requests: Array<{ path: string; method: string; body?: Record<string, unknown> }> = [];
  let reply = "refused";
  let responseParent = parent.runId;
  globalThis.fetch = async (url, options) => {
    const path = new URL(String(url), origin).pathname;
    const method = options?.method || "GET";
    requests.push({ path, method, ...(options?.body ? { body: JSON.parse(String(options.body)) } : {}) });
    if (method === "POST") {
      assert.equal(path, "/api/ag-ui");
      assert.equal(new URL(String(url), origin).origin, origin);
      assert.ok(new Headers(options?.headers).get("X-OneEarth-Operation-Key") === accessKey);
      if (reply === "conflict") return Response.json({}, { status: 409, headers: { Location: "/api/tasks/" + other.runId } });
      if (reply === "conflict-without-location") return Response.json({}, { status: 409 });
      if (reply === "denied") return Response.json({}, { status: 403 });
      if (reply === "cross-origin") return Response.json({}, { status: 409, headers: { Location: "https://example.invalid/api/tasks/" + other.runId } });
      if (reply === "drop") throw Error("Transport disconnected");
      return Response.json({}, { status: 422 });
    }
    const stored = { id: child.runId, conversationId: child.threadId, turnId: child.turnId, status: "complete", resumeParentRunId: responseParent };
    if (path === "/api/tasks/" + stored.id) return Response.json(stored);
    if (path === "/api/tasks/" + stored.id + "/record") return Response.json({ ...stored, question: ownChoice.questionCheck.originalQuestion, result: { message: "Archived result" } });
    return Response.json({}, { status: 404 });
  };
  try {
    const grid = { system: "h3" as const, key: "h2", n: 2, label: "H3 R2" };
    const selection = { id: "82754ffffffffff", point: [0, 0] as [number, number], grid };
    const summary = { selection, filters: { ...context.filters, period: [2010, 2020] as [number, number] },
      caseId: null, layer: "all" as const, metric: "products" as const, candidateCount: null, candidateIdentity: null };
    const adopted: WorkspaceResearchState = { conversationId: child.threadId, revision: 3, actionId: id(9), range: { scope: {
      kind: "grid", place: "", conditionRevision: 3, selection, coverageScope: { id: id(8), revision: "d".repeat(64), summary },
    } } };
    const executor = { executorId: "oneearth" as const, modelServiceId: "deepseek", modelId: "unit" };
    const dataset = { kind: "dataset" as const, id: "test:dataset", title: "Unit fixture", source: "Unit", version: null };
    const inputs = [newTurnSubmission(scopedQuestionContext([dataset], null), adopted, executor, undefined, []),
      newTurnSubmission(context, adopted, executor, parent.runId, []),
      newTurnSubmission(context, adopted, executor, parent.runId, [], undefined, {runId:parent.runId,accessKey:"a".repeat(64)})];
    assert.throws(()=>newTurnSubmission(context,adopted,executor,parent.runId,[],undefined,{runId:other.runId,accessKey}));
    for (const [index, input] of inputs.entries()) {
      await assert.rejects(submitNativeChat(run(index + 5), "New user input", input, new AbortController(), progress, accessKey));
      const decoded = readAgUiInput(requests.at(-1)?.body);
      assert.deepEqual(decoded.research, { revision: 3, actionId: id(9) });
      assert.deepEqual(decoded.body.context.selection, selection);
      assert.deepEqual(decoded.body.context.filters.period, [2010, 2020]);
      assert.deepEqual(decoded.body.context.attachedScope, index ? [] : [dataset]);
      assert.equal(decoded.body.previousTaskId, index ? parent.runId : undefined);
      assert.deepEqual(decoded.discoveryRunReference, index===2 ? {runId:parent.runId,accessKey:"a".repeat(64)} : undefined);
    }
    const resume = { interruptId: parent.runId, status: "resolved" as const, payload: { choice: "edited", dataQuestion: "User edit" } };
    const wire = confirmationSubmission(resume, accessKey, { operationId: id(11), stepId: id(12) });
    reply = "conflict";
    const conflict = await submitNativeChat(child, ownChoice.questionCheck.originalQuestion, wire, new AbortController(), progress, accessKey, resume);
    assert.deepEqual(conflict, { conflict: true, locationId: other.runId });
    const sent = requests.at(-1)?.body;
    if (!sent || typeof sent.forwardedProps !== "object" || !sent.forwardedProps) assert.fail("OneEarth envelope is missing");
    assert.deepEqual(Object.keys(wire).sort(), ["clarificationReference", "operationReply", "previousTaskId"]);
    const parsed = readAgUiInput(sent);
    assert.equal(parsed.body.previousTaskId, parent.runId);
    assert.equal(parsed.body.query, ownChoice.questionCheck.originalQuestion);
    assert.deepEqual(parsed.resume?.payload, { choice: "edited", dataQuestion: "User edit" });
    assert.equal(parsed.body.context, undefined);
    assert.equal(parsed.executorSelection, undefined);
    assert.equal(parsed.research, undefined);
    assert.equal(parsed.answerReferenceSources, undefined);
    reply = "conflict-without-location";
    const beforeMissingLocation = requests.length;
    assert.deepEqual(await submitNativeChat(child, ownChoice.questionCheck.originalQuestion, wire, new AbortController(), progress, accessKey, resume),
      { conflict: true, locationId: undefined });
    assert.deepEqual(requests.slice(beforeMissingLocation).map(request => request.method), ["POST"]);
    reply = "denied";
    let accepted = 0;
    const beforeDenial = requests.length;
    await assert.rejects(submitNativeChat(child, ownChoice.questionCheck.originalQuestion, wire, new AbortController(),
      { ...progress, onAccepted: () => { accepted++; } }, accessKey, resume));
    assert.equal(accepted, 0);
    assert.deepEqual(requests.slice(beforeDenial).map(request => request.method), ["POST"]);
    reply = "cross-origin";
    const countBeforeRejection = requests.length;
    await assert.rejects(submitNativeChat(child, ownChoice.questionCheck.originalQuestion, wire, new AbortController(), progress, accessKey, resume),
      (error: unknown) => error instanceof Error && "code" in error && error.code === "RESUME_LOCATION_INVALID");
    assert.equal(requests.length - countBeforeRejection, 1);
    responseParent = id(18);
    assert.equal(await readClaimedNativeTurn(parent, ownChoice, AbortSignal.timeout(1000), child), undefined);
    responseParent = parent.runId;
    reply = "drop";
    const fromSubmission = requests.length;
    const lost = await submitNativeChat(child, ownChoice.questionCheck.originalQuestion, wire, new AbortController(), progress, accessKey, resume);
    assert.equal(lost, undefined);
    const signal = AbortSignal.timeout(1000);
    const claimed = await resolveConfirmedChild(parent, child, undefined, async () => ownChoice,
      (original, claim, attempted, location) => readClaimedNativeTurn(original, claim, signal, attempted, location));
    assert.ok(claimed?.own);
    assert.equal(claimed.claim.id, parent.runId);
    assert.deepEqual(claimed.child, child);
    const completed = await readConfirmationArchive(claimed.child, signal, original => recoverNativeChat(original, signal, progress));
    assert.deepEqual([completed.id, completed.conversationId, completed.turnId], [child.runId, parent.threadId, child.turnId]);
    const childPath = "/api/tasks/" + child.runId;
    const recovered = requests.slice(fromSubmission);
    assert.deepEqual(recovered.map(({ method, path }) => [method, path]), [
      ["POST", "/api/ag-ui"], ["GET", childPath], ["GET", childPath + "/record"],
      ["GET", childPath], ["GET", childPath + "/record"],
    ]);
    assert.equal(recovered[0].body?.runId, child.runId);
    assert.equal(recovered[0].body?.threadId, parent.threadId);
    const submitted = readAgUiInput(recovered[0].body);
    assert.equal(submitted.body.turnId, child.turnId);
    assert.equal(submitted.body.previousTaskId, parent.runId);
  } finally {
    globalThis.fetch = beforeFetch;
    if (beforeLocation) Object.defineProperty(globalThis, "location", beforeLocation);
    else Reflect.deleteProperty(globalThis, "location");
  }
});

test("confirmation follows only the parent's authorized winning claim, without accepting the losing local draft", async () => {
  const winner: OneEarthAgUiInterruptRecord = { ...ownChoice, resumedBy: other.runId };
  let childReads = 0;
  const read = async () => { childReads++; return other; };
  const competing = await resolveConfirmedChild(parent, child, other.runId, async () => winner, read);
  assert.ok(competing && !competing.own);
  assert.equal(competing.child.runId, other.runId);
  assert.equal(childReads, 1);
  for (const badLocation of ["", child.runId, "https://example.invalid/api/tasks/" + other.runId, "/api/tasks/" + other.runId])
    assert.equal(await resolveConfirmedChild(parent, child, badLocation, async () => winner, read), undefined);
  assert.equal(await resolveConfirmedChild(parent, child, undefined, async () => undefined, read), undefined);
  assert.equal(await resolveConfirmedChild(parent, child, undefined, async () => ({ ...winner, status: "pending", resumedBy: undefined }), read), undefined);
  assert.equal(childReads, 1);
  assert.equal(await resolveConfirmedChild(parent, child, undefined, async () => winner, async () => undefined), undefined);
  assert.equal(await resolveConfirmedChild(parent, child, undefined, async () => winner, async () => ({ ...other, threadId: id(10) })), undefined);
});

test("save rejection and a workspace abort during saving never reach the send callback", async () => {
  let sent = 0;
  const submit = async () => { sent++; };
  const open = new AbortController();
  await assert.rejects(submitAfterLocalSave(async () => { throw Error("storage rejected"); }, open.signal, submit));
  await assert.rejects(submitAfterLocalSave(async () => { open.abort(); }, open.signal, submit), { name: "AbortError" });
  assert.equal(sent, 0);
});

test("restored confirmation and manual archive reads require the exact readable child before yielding evidence", async () => {
  const signal = AbortSignal.timeout(1000);
  const stored = JSON.parse(JSON.stringify({ parent, attempt: child }));
  const winner = await resolveConfirmedChild(stored.parent, stored.attempt, undefined, async () => ownChoice, async () => child);
  assert.ok(winner?.own);
  const archive = { id: child.runId, conversationId: parent.threadId, turnId: child.turnId, question: "Test", created: 1, updated: 1, result: { message: "Test" } };
  await assert.rejects(readConfirmationArchive(winner.child, signal, async () => ({})));
  await assert.rejects(readConfirmationArchive(winner.child, signal, async () => ({ record: { ...archive, turnId: parent.turnId } })));
  assert.equal(await readConfirmationArchive(winner.child, signal, async original => {
    assert.strictEqual(original, winner.child);
    return { record: archive };
  }), archive);
});

test("question-check reads the unchanged original and refuses a missing, empty or stale original", () => {
  const pending: OneEarthAgUiInterruptRecord = { ...ownChoice, status: "pending", resumedBy: undefined };
  assert.equal(confirmationMessage(pending, { choice: "proposed" }), ownChoice.questionCheck.originalQuestion);
  assert.equal(confirmationMessage(pending, { choice: "edited", dataQuestion: "Local edit" }), ownChoice.questionCheck.originalQuestion);
  assert.equal(confirmationMessage(undefined, { choice: "proposed" }), undefined);
  assert.equal(confirmationMessage(ownChoice, { choice: "original" }), undefined);
  assert.equal(confirmationMessage({ ...pending, questionCheck: { ...pending.questionCheck, originalQuestion: "  " } },
    { choice: "edited", dataQuestion: "Do not substitute this edit" }), undefined);
});

test("protected confirmation uses ephemeral authorized tasks with no local context or archive key", async () => {
  const beforeFetch = globalThis.fetch;
  const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const beforeLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  const beforeIndexedDb = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  const beforeRange = Object.getOwnPropertyDescriptor(globalThis, "IDBKeyRange");
  let reopen: () => void = () => {};
  Object.defineProperty(globalThis,"IDBKeyRange",{configurable:true,value:{bound:()=>({})}});
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(origin) });
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {
    open(name: string) {
      const opened = { result: { name, close() {}, set onversionchange(reset: () => void) { reopen = reset; },
        transaction: () => ({ objectStore: () => ({ getAllKeys: () => {
          const read = { result: [], onsuccess: undefined as (() => void) | undefined };
          queueMicrotask(() => read.onsuccess?.());
          return read;
        }, get: () => {
        const read = { onsuccess: undefined as (() => void) | undefined };
        queueMicrotask(() => read.onsuccess?.());
        return read;
      } }) }) }, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => opened.onsuccess?.());
      return opened;
    },
  } });
  const signal = AbortSignal.timeout(2000);
  const parentGrant = "1".repeat(64), childGrant = "2".repeat(64);
  const calls: string[] = [];
  const claim: OneEarthAgUiInterruptRecord = { ...ownChoice, resumedBy: other.runId };
  let grantAllowed = true;
  globalThis.fetch = async (url, options) => {
    const path = new URL(String(url), origin).pathname;
    const target = path.split("/")[3];
    const task = target === parent.runId ? parent : other;
    const key = task === parent ? parentGrant : childGrant;
    const expected = new Headers(options?.headers);
    assert.ok(expected.get("X-OneEarth-Workspace") === "workspace-test");
    calls.push((options?.method || "GET") + " " + path);
    if (path.endsWith("/access")) return grantAllowed ? Response.json({ runId: target, accessKey: key, expiresAt: Date.now() + 2000 }) : Response.json({}, { status: 404 });
    if (expected.get("X-OneEarth-Operation-Key") !== key) return Response.json({}, { status: 404 });
    const metadata = { id: task.runId, conversationId: task.threadId, turnId: task.turnId, status: "complete",
      ...(task === other ? { resumeParentRunId: parent.runId } : {}) };
    return Response.json(path.endsWith("/record") ? { ...metadata, question: ownChoice.questionCheck.originalQuestion,
      result: { message: "Authorized" }, ...(task === parent ? { interrupt: claim } : {}) } : metadata);
  };
  try {
    await assert.rejects(confirmationAccess(parent, signal), /缺少阅读凭据/);
    assert.equal(calls.length, 0);
    reopen(); // Account activation in production starts a new document.
    activateAccount({ accountId: "test-owner", workspaceId: "workspace-test" }, () => {}, () => undefined);
    grantAllowed = false;
    await assert.rejects(confirmationAccess(parent, signal));
    grantAllowed = true;
    const proof = await confirmationAccess(parent, signal);
    const verified = await proof.read("question-check");
    const winner = await resolveConfirmedChild(parent, child, other.runId, async () => verified,
      (original, parentClaim, attempted, location) => readClaimedNativeTurn(original, parentClaim, signal, attempted, location));
    assert.ok(winner && !winner.own);
    const result = await recoverNativeChat(winner.child, signal, progress);
    assert.equal(result.record?.id, other.runId);
    assert.deepEqual(calls.filter(line => line.startsWith("POST")), ["POST /api/tasks/" + parent.runId + "/access",
      "POST /api/tasks/" + parent.runId + "/access", "POST /api/tasks/" + other.runId + "/access"]);
  } finally {
    globalThis.fetch = beforeFetch;
    if (beforeWindow) Object.defineProperty(globalThis, "window", beforeWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (beforeLocation) Object.defineProperty(globalThis, "location", beforeLocation);
    else Reflect.deleteProperty(globalThis, "location");
    if (beforeRange) Object.defineProperty(globalThis, "IDBKeyRange", beforeRange);
    else Reflect.deleteProperty(globalThis, "IDBKeyRange");
    if (beforeIndexedDb) Object.defineProperty(globalThis, "indexedDB", beforeIndexedDb);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});
