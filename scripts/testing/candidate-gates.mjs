import assert from "node:assert/strict";
import {parseArgs} from "node:util";

export function v12Options(args) {
  return parseArgs({args, options:{
    "cleanup-self-test": {type:"boolean"}, output:{type:"string"}, preflight:{type:"boolean"},
    sha:{type:"string"}, tree:{type:"string"}, "test-nested-denial":{type:"boolean"},
  }}).values;
}

// The negative test ends at the first real policy installation. No prefix
// outcome, including successful Git execution, can authorize the continuation.
export async function enterCandidate(values, report, readHead, proceed) {
  const negative = values["test-nested-denial"] === true;
  if (negative) {
    assert.ok(!values.preflight && !values["cleanup-self-test"], "Conflicting test modes");
    report.testOnly = "nested-denial";
  }
  let sha;
  try {
    sha = await readHead();
  } catch (error) {
    if (negative) {
      report.headFailure = {
        status: error.status, signal: error.signal, stderr: error.stderr?.toString().trim(),
      };
    }
    throw error;
  }
  if (negative) throw Error("Unexpected success installing the nested candidate policy");
  return proceed(sha);
}

// Keep the spatial proof tied to its actual browser endpoint. A later stage
// must acquire the same port and repeat the entire proof before using it.
export async function checkSpatialBinding(reservation, checks, signal, previous) {
  signal.throwIfAborted();
  const port = reservation.plan.workbench;
  assert.ok(Number.isSafeInteger(port) && port >= 49152 && port <= 65535 && port !== 56578);
  if (previous) assert.equal(port, previous.port, "Spatial browser port changed");
  const policy = await checks.policy(port);
  signal.throwIfAborted();
  assert.ok(typeof policy === "string" && policy.length > 0);
  if (previous) assert.equal(policy, previous.policy, "Spatial browser policy changed");
  await reservation.release("workbench");
  signal.throwIfAborted();
  assert.equal(await checks.engines(port), policy, "Spatial browser proof mismatch");
  signal.throwIfAborted();
  return {port, policy};
}

// A cleanup failure is fatal, but must not replace an earlier failure.
export async function withCleanup(work, cleanup, cleanupErrors) {
  let failed = false;
  try { return await work(); }
  catch (error) { failed = true; throw error; }
  finally {
    try { await cleanup(); }
    catch (error) {
      cleanupErrors.push(error.message);
      if (!failed) throw error;
    }
  }
}

export async function closeServers(servers) {
  const pending = [];
  for (const server of servers) {
    if (!server.listening) continue;
    pending.push(new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    try { server.closeAllConnections?.(); }
    catch (error) { pending.push(Promise.reject(error)); }
  }
  const outcomes = await Promise.allSettled(pending);
  const errors = outcomes.filter(r => r.status === "rejected").map(r => r.reason);
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new AggregateError(errors, errors.map(e => e.message).join("; "));
  assert.ok(servers.every(s => !s.listening), "Listener still open after close");
}

export function withListeners(servers, receipt, check, save) {
  receipt.cleanupErrors = [];
  return withCleanup(async () => {
    try {
      const result = await withCleanup(check, () => closeServers(servers), receipt.cleanupErrors);
      receipt.passed = true;
      return result;
    } catch (error) {
      receipt.error = error.message;
      throw error;
    }
  }, () => {
    receipt.closed = servers.every(s => !s.listening);
    save();
  }, receipt.cleanupErrors);
}

export async function beforeTask({reserve, spatial, task, taskPolicy, signal, cleanupErrors}) {
  signal.throwIfAborted();
  assert.ok(typeof taskPolicy === "string" && taskPolicy.length > 0);
  const reservation = await reserve(cleanupErrors);
  const result = await withCleanup(async () => {
    const proof = await checkSpatialBinding(reservation, spatial, signal);
    assert.equal(await task(), taskPolicy, "Task browser policy changed");
    signal.throwIfAborted();
    return proof;
  }, () => reservation.release(), cleanupErrors);
  signal.throwIfAborted();
  return result;
}

// The caller may have been interrupted after the proof promise resolved.
export function acceptPreflight(report, proof, signal, preflight) {
  signal.throwIfAborted();
  report.spatialPreflight = proof;
  if (preflight) report.passed = true;
  return preflight;
}
