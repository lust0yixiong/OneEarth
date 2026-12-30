import assert from "node:assert/strict";
import test from "node:test";
import type { ResearchRecord } from "../domain/runtime-client";
import type { ChatOperationRunHandle } from "../domain/session-storage";
import type { Turn } from "./use-research";
import { awaitingVerifiedParent, checkContinuation, checkSavedHead, ownsArchive, placeArchive, restorationPlan, sameTurn } from "./research-restoration";

const id = (n: number) => n.toString(16).padStart(8, "0") + "-0000-4000-8000-000000000000";
const a = id(1), b = id(2);
const handle = (n: number, conversationId = a): ChatOperationRunHandle => ({
  runId: id(100+n), turnId: id(200+n), conversationId, created: n, query: "问题" + n, accessKey:"a".repeat(64),
});
const record = (n: number, conversationId = a): ResearchRecord => {
  const { runId, turnId, query } = handle(n);
  return { id: runId, turnId, conversationId, created:n, updated:n+1, question:query, result:{message:"回答"+n} };
};
const answered = (n: number, threadId = a): Turn => {
  const saved = record(n, threadId);
  return {threadId, runId:saved.id, turnId:saved.turnId, question:saved.question, record:saved, answer:saved.result, reading:false};
};

test("same-session restoration reserves chronological slots before concurrent reads, including a linked older answer", () => {
  const index = {handles: [handle(3),handle(2),handle(1)], missingLatest:false};
  let { slots, error } = restorationPlan(a, index, record(2));
  assert.equal(error,"");
  assert.deepEqual(slots.map(turn => turn.question),["问题1","问题2","问题3"]);
  assert.ok(!JSON.stringify(slots).includes(handle(1).accessKey));
  slots = placeArchive(slots, answered(2));
  assert.ok(awaitingVerifiedParent(slots));
  assert.throws(() => checkContinuation(a,slots,answered(2),false));
  slots = placeArchive(slots,answered(3));
  slots = placeArchive(slots,answered(1));
  assert.deepEqual(slots.map(turn => turn.answer?.message),["回答1","回答2","回答3"]);
  assert.equal(awaitingVerifiedParent(slots),false);
  checkContinuation(a,slots,answered(3),false);
  assert.throws(() => checkContinuation(a,slots,answered(2),false));
  assert.throws(() => checkContinuation(a,slots,undefined,false));
});

test("same-millisecond submissions retain index order and a confirmation keeps its original parent", () => {
  const first = handle(1);
  const next = {...handle(2), created:1, resumeParent:{runId:first.runId,turnId:first.turnId}};
  const {slots} = restorationPlan(a,{handles:[first,next],missingLatest:false});
  assert.equal(slots.at(-1)?.runId, next.runId);
  assert.deepEqual(slots.at(-1)?.confirmationRead?.parent, {threadId:a,...next.resumeParent});
});

test("an unverified tail or missing credentials cannot be silently replaced by an earlier successful answer", () => {
  const missing = restorationPlan(a,{handles:[handle(1)],missingLatest:true});
  assert.match(missing.error,/末轮/);
  const latest = {...answered(2),answer:undefined,unverified:true};
  assert.throws(() => checkContinuation(a,[answered(1),latest],answered(1),false));
  assert.ok(awaitingVerifiedParent([answered(1),latest,{...latest,unverified:false}]));
  checkContinuation(a,[answered(1),{...latest,unverified:false}],answered(1),false);
  checkContinuation(a,[latest,answered(3)],answered(3),false);
});

test("opening one archive link never grants recovery of a different identity or a missing local thread", () => {
  assert.throws(() => restorationPlan(b,{handles:[handle(1,a)],missingLatest:false}));
  assert.throws(() => restorationPlan(b,{handles:[handle(2,b)],missingLatest:false},record(1,a)));
  assert.throws(() => restorationPlan(a,{handles:[handle(1),handle(1)],missingLatest:false}));
  for (const linked of [record(2), {...record(1),turnId:id(999)}]) {
    const plan = restorationPlan(a,{handles:[handle(1)],missingLatest:false},linked);
    assert.match(plan.error,/仅可查看/);
    assert.deepEqual(plan.slots,[]);
  }
  assert.equal(ownsArchive(answered(1,b),record(1,a)),false);
  assert.equal(sameTurn(answered(1,a),answered(1,b)),false);
});

test("a new research context cannot use the old answer or resume an old confirmation", () => {
  checkContinuation(b,[],undefined,false);
  assert.throws(() => checkContinuation(b,[],answered(1,a),false));
  assert.throws(() => checkContinuation(b,[answered(1,b)],answered(1,a),false));
  assert.throws(() => checkContinuation(b,[answered(1,a)],answered(1,a),false));
  assert.throws(() => checkContinuation(b,[answered(1,b)],{...answered(1,b),turnId:id(42)},false));
  const pending:Turn = {...answered(2),interrupt:{id:handle(2).runId,status:"pending",kind:"question-check",
    questionCheck:{originalQuestion:"问题2",proposedQuestion:"核对2"}}};
  checkContinuation(a,[answered(1),pending],pending,true);
  assert.throws(() => checkContinuation(a,[pending],pending,false));
  assert.throws(() => checkContinuation(b,[answered(1,b)],pending,true));
  assert.throws(() => checkContinuation(a,[pending,answered(3)],pending,true));
});

test("a late confirmed child replaces only its own attempt without becoming the newest answer", () => {
  const prior=[answered(1),answered(2),answered(4)];
  const replaced = placeArchive(prior,answered(3),answered(2));
  assert.deepEqual(replaced.map(turn=>turn.runId),[1,3,4].map(n=>handle(n).runId));
  assert.deepEqual(placeArchive(replaced,answered(3),answered(2)),replaced);
  assert.equal(placeArchive(prior,answered(1,b)),prior);
  assert.equal(placeArchive(prior,answered(3,b),answered(2)),prior);
  assert.equal(placeArchive(prior,{...answered(1),turnId:id(999)}),prior);
});

test("a stale tab refuses an unseen newer run or a lost capability before preparing the next POST", () => {
  const empty = {handles:[],missingLatest:false};
  checkSavedHead(a, [], empty);
  const first = {handles:[handle(1)],missingLatest:false};
  checkSavedHead(a,[answered(1)],first);
  assert.throws(()=>checkSavedHead(a,[answered(1)],{...first,missingLatest:true}));
  assert.throws(()=>checkSavedHead(a,[answered(1)],empty));
  assert.throws(()=>checkSavedHead(a,[],first));
  assert.throws(()=>checkSavedHead(a,[answered(1)],{...first,handles:[handle(2),handle(1)]}));
  assert.throws(()=>checkSavedHead(a,[answered(1)],{...first,handles:[handle(1,b)]}));
});

test("a delayed pending snapshot cannot reopen a confirmation already resolved by its child", () => {
  const parent=handle(1),child=answered(2);
  const questionCheck={originalQuestion:"问题1",proposedQuestion:"修改"};
  const resolved:Turn={...answered(1),interrupt:{id:parent.runId,kind:"question-check",questionCheck,status:"resolved",resumedBy:child.runId}};
  const pending:Turn={...answered(1),interrupt:{id:parent.runId,kind:"question-check",questionCheck,status:"pending"}};
  const restored=placeArchive([resolved,child],pending);
  assert.equal(restored[0].interrupt?.status,"resolved");
  const attempt={...handle(3),resumeParent:{runId:parent.runId,turnId:parent.turnId}};
  checkSavedHead(a,restored,{handles:[attempt,parent],missingLatest:false});
  assert.throws(()=>checkSavedHead(a,[pending,child],{handles:[attempt,parent],missingLatest:false}));
});
