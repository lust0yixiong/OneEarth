import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import type {Pool} from "pg";

// The previous client's socket closes asynchronously. Observe relinquishment
// of the Chat owner lock in this fixture database before simulating restart.
export async function waitForReleasedChatOwner(db: Pick<Pool, "query">): Promise<void> {
  const deadline = performance.now() + 2000;
  for (;;) {
    const {rows: [{released}]} = await db.query<{released: boolean}>(`
      SELECT NOT EXISTS (
        SELECT 1 FROM pg_locks
        WHERE locktype = 'advisory'
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND classid = 0 AND objid = 7142531 AND objsubid = 1 AND granted
      ) AS released
    `);
    if (released) return;
    assert.ok(performance.now() < deadline, "Previous Chat owner's advisory lock did not release.");
    await delay(25);
  }
}
