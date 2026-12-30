import { getResolution, isValidCell } from "h3-js";
import { useEffect, useState } from "react";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import { comparisonUUID, onlyFields, publicComparisonList, validPair } from "../domain/comparison-wire";
import { comparisonPath } from "../domain/research-object";
import { sameOriginRequest } from "../domain/same-origin-request";
import type { Filters } from "../domain/types";
import { workspaceDiscoveryAccessHeader } from "../domain/workspace-discovery";
import { comparisonQuery, currentComparison, type ComparisonEntry, type ComparisonQuery } from "./comparison";
import type { CoverageHead } from "./coverage";
import { useRequestIntent, type RequestTicket } from "./request-intent";

export type HomeComparison = { entry: ComparisonEntry; cells: [string, string] };
const empty: readonly HomeComparison[] = [];

function eligible(conversation: string, head: CoverageHead | undefined, filters: Filters): head is CoverageHead {
  return comparisonUUID(conversation) && !hasAccount() && !accountSignal.aborted && !!head?.current && !!head.doiHead &&
    filters.need === -1 && filters.source === "" && filters.type === "" && filters.place === "" &&
    filters.period === null && filters.utcWindow == null && filters.depth === null && filters.maxDem === null;
}

function decode(value: unknown, query: ComparisonQuery, head: CoverageHead, filters: Filters): readonly HomeComparison[] {
  if (!onlyFields(value, ["state", "scopeId", "version", "head", "coverageRevision", "expiresAt", "relations", "arcs"])) return empty;
  const { arcs, ...list } = value;
  const offer = publicComparisonList(list);
  if (offer.state !== "ready" || !currentComparison(offer, head) ||
      !Array.isArray(arcs) || arcs.length !== offer.relations.length) return empty;

  // The path and both members must come from the same ordered, signed offer.
  // Never repair a mismatched page by sorting, dropping rows or joining by cell.
  const result: HomeComparison[] = [];
  for (const [index, relation] of offer.relations.entries()) {
    const arc: unknown = arcs[index];
    if (!onlyFields(arc, ["relationId", "cells"]) || arc.relationId !== relation.relationId ||
        !validPair(arc.cells) || !arc.cells.every(cell =>
          /^[a-f0-9]{15}$/.test(cell) && isValidCell(cell) && getResolution(cell) === 2)) return empty;
    result.push({ entry: { query, offer, relation, filters }, cells: arc.cells });
  }
  return result;
}

export async function readHomeComparisons(conversation: string, head: CoverageHead | undefined, filters: Filters,
  signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<readonly HomeComparison[]> {
  if (signal.aborted || !eligible(conversation, head, filters)) return empty;
  try {
    const query = comparisonQuery(conversation);
    const lifetime = AbortSignal.any([signal, accountSignal, AbortSignal.timeout(30000)]);
    const response = await sameOriginRequest(comparisonPath(conversation) + "/home", {
      method: "POST", cache: "no-store", signal: lifetime, body: "{}",
      headers: { "Content-Type": "application/json", [workspaceDiscoveryAccessHeader]: query.key },
    }, fetcher);
    if (response.status !== 200 || lifetime.aborted) return empty;
    const value: unknown = await response.json();
    if (lifetime.aborted || !eligible(conversation, head, filters)) return empty;
    return decode(value, query, head, filters);
  } catch {
    // An unavailable comparison layer must leave the rest of the globe usable.
    return empty;
  }
}

export function useHomeComparisons(conversation: string, enabled: boolean, head: CoverageHead | undefined,
  filters: Filters): readonly HomeComparison[] {
  // The camera and the viewport can change on every frame. Only the public
  // conversation and its two publication revisions identify this request.
  const key = enabled && eligible(conversation, head, filters)
    ? JSON.stringify([conversation, head.revision, head.doiHead?.generation, head.doiHead?.revision]) : "";
  const { ticket, live } = useRequestIntent(key);
  const [result, setResult] = useState<{ ticket: RequestTicket; rows: readonly HomeComparison[] }>();
  useEffect(() => {
    if (!ticket) { setResult(undefined); return; }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const withdraw = () => {
      if (live.current === ticket) setResult(undefined);
      clearTimeout(timer);
    };
    accountSignal.addEventListener("abort", withdraw, { once: true });
    async function load(active: RequestTicket) {
      // Allow cleanup of a superseded render before issuing a new scope.
      await Promise.resolve();
      if (live.current !== active || controller.signal.aborted) return;
      const rows = await readHomeComparisons(conversation, head, filters, controller.signal);
      if (controller.signal.aborted || live.current !== active || !rows.length) return;
      const expires = Date.parse(rows[0].entry.offer.expiresAt);
      function untilExpiry() {
        const remaining = expires - Date.now();
        if (remaining <= 0) { withdraw(); return; }
        timer = setTimeout(untilExpiry, Math.min(remaining, 2147483647));
      }
      setResult({ ticket: active, rows });
      untilExpiry();
    }
    void load(ticket);
    return () => {
      controller.abort();
      clearTimeout(timer);
      accountSignal.removeEventListener("abort", withdraw);
    };
  }, [ticket, live]);
  return ticket && result?.ticket === ticket && currentComparison(result.rows[0].entry.offer, head) ? result.rows : empty;
}
