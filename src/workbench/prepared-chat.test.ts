import assert from "node:assert/strict";
import test from "node:test";
import { addDraftAttachment, editDraft, removeDraftAttachment, type ComposerState } from "./composer";
import { sameDraftForSubmission } from "./current-paper-draft";
import { submitPreparedTurn } from "./chat-submission";

function blocked() {
  let release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  return { waiting, release };
}

function delivery(events: string[], failBegin = false) {
  let begun = false;
  return {
    begin() {
      events.push("begin");
      if (failBegin) throw Error("begin refused");
      begun = true;
    },
    async discard() { events.push(begun ? "keep" : "discard"); },
  };
}

const originalDraft: ComposerState = { conversation: "fixture", text: "draft", revision: "draft-revision", attachments: [] };
const paper = { kind: "dataset" as const, id: "fixture-id", version: null, title: "fixture title", source: "fixture source" };

test("preparing a new question does not begin or submit when its draft or authorization changes", async t => {
  for (const mode of ["plain edit", "paper edit", "paper removed", "paper re-added", "authority changed", "cancelled"] as const) {
    await t.test(mode, async () => {
      const original = mode === "plain edit" ? originalDraft : addDraftAttachment(originalDraft, paper, 10);
      let current = original, allowed = true;
      const blocker = blocked();
      const controller = new AbortController();
      const events: string[] = [];
      const attempt = submitPreparedTurn(async () => {
        events.push("prepare");
        await blocker.waiting;
        return delivery(events);
      }, controller.signal, () => {
        events.push("check");
        if (!allowed || !sameDraftForSubmission(current, original)) throw Error("precondition changed");
      }, async () => { events.push("post"); });
      assert.deepEqual(events, ["check", "prepare"]);
      if (mode.endsWith("edit")) current = editDraft(current, current.text);
      if (mode === "paper removed" || mode === "paper re-added") current = removeDraftAttachment(current, original.attachments[0].instance);
      if (mode === "paper re-added") current = addDraftAttachment(current, paper, 10);
      if (mode === "authority changed") allowed = false;
      if (mode === "cancelled") controller.abort();
      blocker.release();
      await assert.rejects(attempt);
      assert.deepEqual(events, ["check", "prepare", "check", "discard"]);
      assert.equal(current.text, original.text);
    });
  }
});

test("a begin failure discards its preparation before any submit callback", async () => {
  const events: string[] = [];
  await assert.rejects(submitPreparedTurn(async () => delivery(events, true), new AbortController().signal,
    () => events.push("check"), async () => { events.push("post"); }), /begin refused/);
  assert.deepEqual(events, ["check", "check", "begin", "discard"]);
});

test("the new question begins before its only POST and retains a potentially delivered operation", async t => {
  for (const response of ["accepted", "lost reply", "cancelled after POST"] as const) {
    await t.test(response, async () => {
      const events: string[] = [];
      const blocker = blocked();
      const controller = new AbortController();
      const attempt = submitPreparedTurn(async () => delivery(events), controller.signal, () => events.push("check"), async () => {
        assert.equal(events.at(-1), "begin");
        events.push("post");
        await blocker.waiting;
        controller.signal.throwIfAborted();
        if (response === "lost reply") throw Error("transport uncertainty");
        return "accepted";
      });
      await Promise.resolve();
      assert.deepEqual(events, ["check", "check", "begin", "post"]);
      if (response === "cancelled after POST") controller.abort();
      blocker.release();
      if (response === "accepted") assert.equal(await attempt, "accepted");
      else await assert.rejects(attempt);
      assert.deepEqual(events, ["check", "check", "begin", "post", "keep"]);
    });
  }
});
