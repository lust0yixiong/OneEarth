import type { AccessQuery, AccessSection, QueryHighlightInput } from "../domain/data-access";
import type { Filters } from "../domain/types";

// data-access.ts matches a trimmed query and limits the submitted string using JS length.
export function discoveryText(raw: string) {
  const text = raw.trim();
  if (!text) return { state: "empty" } as const;
  if (text.length > 1000) return { state: "too-long" } as const;
  return { state: "ready", text } as const;
}

export function materialSearchQuery(raw: string, section: AccessSection, filters: Filters, page: number): AccessQuery | undefined {
  const query = discoveryText(raw);
  if (query.state !== "ready") return;
  return { query: query.text, section, scope: filters, source: filters.source, type: filters.type, page, limit: 24 };
}

export type DiscoveryPartition = { kind: "default" } | { kind: "selected"; section: AccessSection };

export const defaultDiscoveryPartition = { kind: "default" } as const;

export function discoveryListSection(partition: DiscoveryPartition): AccessSection {
  return partition.kind === "selected" ? partition.section : "clues";
}

export function highlightQueryIntent(query: Omit<AccessQuery, "highlight">, partition: DiscoveryPartition)
  : { query: Omit<AccessQuery, "highlight">; domain: NonNullable<QueryHighlightInput["domain"]> } | undefined {
  if (query.section !== discoveryListSection(partition) || query.section === "timely") return;
  const source = query.source;
  if (source && source !== "paper" && source !== "haina") return;
  if (query.scope && (query.scope.source !== source || query.scope.type !== query.type)) return;

  const sourceSection = source === "haina" ? "entities" : source === "paper" ? "clues" : undefined;
  if (sourceSection && partition.kind === "selected" && partition.section !== sourceSection) return;

  const { scope } = query;
  const filtered = !!(source || query.type || query.capability || query.ids || query.savedIds || query.savedIdentities ||
    scope && (scope.need !== -1 || scope.type || scope.source || scope.place || scope.period || scope.utcWindow || scope.depth || scope.maxDem !== null));
  if (partition.kind === "default" && !filtered) return { query, domain: "paper-haina" };
  return { query: sourceSection && sourceSection !== query.section ? { ...query, section: sourceSection } : query, domain: "section" };
}
