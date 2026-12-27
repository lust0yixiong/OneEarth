import { validAccessSection, type AccessSection } from "../domain/data-access";
import { paperId } from "../domain/paper-record";
import { restoreGridFilters } from "./grid-workspace";
import type { Filters } from "../domain/types";

export type DiscoveryLocation = { query: string; section: AccessSection; filters: Filters; paper?: string; scroll?: number; page?: number };

// Restore locators only. The server must revalidate the material, result and permissions.
export function readDiscoveryLocation(raw: string | null): DiscoveryLocation | undefined {
  if (!raw || raw.length > 12000) return;
  try {
    const loc = JSON.parse(raw);
    if (typeof loc?.query !== "string" || !loc.query.trim() || loc.query.length > 1000 || !validAccessSection(loc.section)) return;
    const filters = restoreGridFilters(loc.filters);
    if (!filters) return;
    return { query:loc.query.trim(), filters, section:loc.section, paper:typeof loc.paper === "string" && paperId(loc.paper) ? loc.paper : undefined,
      scroll: Number.isFinite(loc.scroll) && loc.scroll >= 0 ? Math.min(loc.scroll,1000000) : 0,
      page: Number.isSafeInteger(loc.page) && loc.page >= 0 && loc.page < 10000 ? loc.page : 0 };
  } catch { return; }
}
