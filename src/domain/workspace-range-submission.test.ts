import test from "node:test";
import assert from "node:assert/strict";
import { duringRangeSubmission, isRangeSubmitting } from "./workspace-research-client";

test("only delay the current range poll during initial submission, release after success or failure", async () => {
  const id = "initial-save";
  assert.equal(isRangeSubmitting(id), false);
  const submitting = duringRangeSubmission(id, async () => {
    assert.equal(isRangeSubmitting(id), true);
    assert.equal(isRangeSubmitting("another"), false);
    return "applied";
  });
  assert.equal(isRangeSubmitting(id), true);
  assert.equal(await submitting, "applied");
  assert.equal(isRangeSubmitting(id), false);
  await assert.rejects(
    duringRangeSubmission(id, async () => {
      throw Error("offline");
    }),
  );
  assert.equal(isRangeSubmitting(id), false);
});
