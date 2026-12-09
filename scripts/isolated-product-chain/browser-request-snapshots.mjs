import {isDeepStrictEqual} from "node:util";

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const uuid = value => typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(value)
  ? value : null;
const attemptIds = row => ({
  requestId: uuid(row?.requestId), operationId: uuid(row?.operationId), runId: uuid(row?.runId),
});

// Never serialize the control response, request headers, or an unmapped value.
export function rawRequestSnapshot(state) {
  return {
    at: Date.now(),
    modelCount: count(state.modelCount),
    discoveryAttemptCount: count(state.discoveryAttemptCount),
    discoveryAttempts: Array.isArray(state.discoveryAttempts) ? state.discoveryAttempts.map(row => ({
      ordinal: count(row?.ordinal), ...attemptIds(row),
    })) : null,
  };
}

export function compareRawRequests({beforeSubmit, beforeReload, afterReload}, discoveries, runId, expectedCount) {
  const issues = [];
  for (const [name, snapshot] of Object.entries({beforeSubmit, beforeReload, afterReload})) {
    if (snapshot.modelCount === null || !snapshot.discoveryAttempts ||
        snapshot.discoveryAttemptCount !== snapshot.discoveryAttempts.length) {
      issues.push(name + ": missing or inconsistent raw request counters");
    }
  }
  const delta = (start, end) => Object.fromEntries(["modelCount", "discoveryAttemptCount"].map(key =>
    [key, start[key] === null || end[key] === null ? null : end[key] - start[key]]));
  const submissionDelta = delta(beforeSubmit, beforeReload);
  const reloadDelta = delta(beforeReload, afterReload);
  if (!isDeepStrictEqual(submissionDelta, {modelCount: 2, discoveryAttemptCount: expectedCount})) {
    issues.push("Unexpected raw request counts before reload");
  }
  if (!isDeepStrictEqual(reloadDelta, {modelCount: 0, discoveryAttemptCount: 0})) {
    issues.push("Cold reload issued new raw requests or counters went backwards");
  }
  const initial = beforeSubmit.discoveryAttempts ?? [];
  const submitted = beforeReload.discoveryAttempts ?? [];
  const reloaded = afterReload.discoveryAttempts ?? [];
  if (!isDeepStrictEqual(initial, submitted.slice(0, initial.length)) || !isDeepStrictEqual(submitted, reloaded)) {
    issues.push("Raw discovery history changed outside the expected append window");
  }
  const observed = submitted.slice(initial.length);
  const afterReloadAttempts = reloaded.slice(submitted.length);
  const expected = discoveries.map(row => attemptIds({...row, runId}));
  const unknownAttempts = [...observed, ...afterReloadAttempts].filter(row =>
    !row.requestId || !row.operationId || !row.runId || row.ordinal === null);
  if (unknownAttempts.length) issues.push("Unknown raw discovery attempt");
  const identityList = rows => rows.map(row => JSON.stringify(attemptIds(row))).sort();
  if (!isDeepStrictEqual(identityList(observed), identityList(expected))) {
    issues.push("Raw discovery identities differ from the accepted original operations");
  }
  return {submissionDelta, reloadDelta, expected, observed, afterReloadAttempts, unknownAttempts, issues};
}
