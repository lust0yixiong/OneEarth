import { createHash } from "node:crypto";
import type { Response } from "express";
import type { AccountPrincipal } from "../src/domain/account-session";

// Only the authenticated principal selects storage. A browser's workspace
// header can be stale after a tab switch and is never proof of ownership.
export function workspacePrincipal(res: Response) {
  const principal: AccountPrincipal | undefined = res.locals.accountPrincipal;
  if (!principal?.workspaceId || !principal.accountId) return;
  return principal;
}

export function workspaceKey(res: Response) {
  const principal = workspacePrincipal(res);
  if (!principal) return;
  return createHash("sha256").update(JSON.stringify([principal.accountId, principal.workspaceId])).digest("hex");
}
