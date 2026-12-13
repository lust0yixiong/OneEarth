import type { RequestHandler } from "express";
import type { Pool } from "pg";
import type { AccountHistory } from "../src/domain/account-history";
import { workspacePrincipal } from "./workspace-key";

// Publish only locators. Reading a question, an answer or its sources still
// goes through the original task's record and delivery checks.
export function accountHistory(pool: Pool): RequestHandler {
  return async (_req, res) => {
    res.set("Cache-Control","private, no-store");
    const principal = workspacePrincipal(res);
    if (!principal) { res.sendStatus(401); return; }
    const { rows } = await pool.query<{id:string; updated:string}>(`
      SELECT m.id, coalesce(t.updated, m.updated) AS updated
        FROM account_resource_owners o
        JOIN runtime_chat_messages m ON m.id=o.id
        LEFT JOIN runtime_tasks t ON t.id=m.id AND m.status='handed_off'
       WHERE o.kind='task' AND o.account_id=$1 AND o.workspace_id=$2
         AND (m.status='complete' OR t.status='complete')
       ORDER BY updated DESC, m.id DESC LIMIT 50`,
    [principal.accountId,principal.workspaceId]);
    const history: AccountHistory = {
      records: rows.map(({id,updated}) => ({runId:id,updated:Number(updated)}))
    };
    res.json(history);
  };
}
