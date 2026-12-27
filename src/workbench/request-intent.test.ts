import assert from "node:assert/strict";
import test from "node:test";
import { requestTicket, resultForTicket, withdrawRead, type RequestTicket } from "./request-intent";
import { suggestionIndex, suggestionKeyAction } from "./suggestion-keys";

const ticketFor = (key: string): RequestTicket => {
  const ticket = requestTicket(key);
  if (!ticket) throw Error("test requires an enabled query");
  return ticket;
};

test("no stale suggestions or directory metadata during debounce, in flight or under repeated text", () => {
  const first = ticketFor("subject/publication/editA/termA");
  const accepted = { ticket: first, state: "ready" as const, data: { rows: ["A"], catalogueKey: "prior", revision: 1 } };
  const shortcut = { key: first, index: 0 };
  const firstResult = resultForTicket(first, accepted);
  assert.equal(firstResult?.state === "ready" && firstResult.data.catalogueKey, "prior");
  assert.equal(suggestionIndex(shortcut, first, 1), 0);
  for (const next of [
    ticketFor("subject/publication/editB/termB"),
    ticketFor(first.key), // A → B → A, or an explicit refresh of unchanged text.
    requestTicket(""), // Clear, leave, or disable.
    ticketFor("subject/new-publication/editA/termA"),
    ticketFor("other-subject/publication/editA/termA"),
  ]) {
    assert.equal(resultForTicket(next, accepted), undefined);
    assert.equal(suggestionIndex(shortcut, next, 0), -1);
    assert.equal(suggestionKeyAction("Enter", 0, -1, false, false), undefined);
  }
  const restarted = ticketFor(first.key);
  const fresh = { ticket: restarted, state: "ready" as const, data: { rows: ["A-current"], catalogueKey: "current", revision: 2 } };
  const nextResult = resultForTicket(restarted, fresh);
  assert.equal(nextResult?.state === "ready" && nextResult.data.catalogueKey, "current");
  assert.equal(resultForTicket(restarted, accepted), undefined);
});

test("reading keeps the same active result across layout, but retry settles explicit null and denial cannot restore the old body", () => {
  const before = ticketFor("paper/sources");
  const previous = { ticket: before, state: "ready" as const, data: { source: "visible before" } };
  assert.equal(resultForTicket(before, previous), previous);
  assert.equal(resultForTicket(requestTicket(""), previous), undefined);
  const retry = ticketFor(before.key);
  assert.equal(resultForTicket(retry, previous), undefined);
  const empty = resultForTicket(retry, { ticket: retry, state: "ready", data: null });
  assert.equal(empty?.state === "ready" && empty.data, null);
  const refused = { ticket: retry, state: "error" as const, error: "denied" };
  assert.equal(resultForTicket(retry, refused)?.state, "error");
  assert.equal(resultForTicket(ticketFor(retry.key), refused), undefined);
});


test("first-render suggestion selection requires two live matching identities and an in-range integer", () => {
  const live = ticketFor("restored or newly typed query");
  const prior = ticketFor(live.key);
  const selected = { key: live, index: 0 };
  assert.equal(suggestionIndex(undefined, undefined, 0), -1);
  assert.equal(suggestionIndex(undefined, live, 1), -1);
  assert.equal(suggestionIndex(selected, undefined, 1), -1);
  assert.equal(suggestionIndex(selected, prior, 1), -1);
  assert.equal(suggestionIndex(selected, live, 0), -1);
  for (const index of [-1, 1, 0.5, Number.NaN, Infinity]) {
    assert.equal(suggestionIndex({ key: live, index }, live, 1), -1);
  }
  assert.equal(suggestionIndex(selected, live, 1), 0);
});


test("fresh access and version rejection withdraw the same-ID detail instead of leaving the old content active", () => {
  const first = ticketFor("publication record");
  const old = { ticket: first, state: "ready" as const, data: "previous text and links" };
  assert.equal(resultForTicket(first, old), old); // Layout-only changes preserve the reading ticket.
  for (const status of [401, 403, 404, 409, 410]) {
    assert.equal(withdrawRead(status), true);
    const retry = ticketFor(first.key);
    assert.equal(resultForTicket(retry, old), undefined);
    assert.equal(resultForTicket(retry, { ticket: retry, state: "error", status, error: "refused" })?.state, "error");
    assert.equal(resultForTicket(retry, { ticket: retry, state: "ready", data: null })?.state, "ready");
  }
  for (const status of [503, undefined]) assert.equal(withdrawRead(status), false);
});
