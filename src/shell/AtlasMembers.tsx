import { useMemo } from "react";
import { createPortal } from "react-dom";
import { useGridMembership } from "../components/use-grid-membership";
import { useCatalogRevision } from "../components/use-catalog-revision";
import { assetById } from "../domain/datasets";
import { emptyFilters, gridSpec } from "../domain/spatial";
import type { Coordinate } from "../domain/types";

export type HoverGrid = {
  host: HTMLElement;
  id: string;
  point: Coordinate;
  revision: string;
  count: number;
};
const filters = emptyFilters();
const grid = gridSpec("h3", 2);

// Display only server-confirmed members. Hover never downloads a document,
// requests a model turn, or grants the model access to an asset.
export function AtlasMembers({ target }: { target: HoverGrid }) {
  const { host, id, point, revision, count } = target;
  const selection = useMemo(() => ({ grid, id, point }), [id, point]);
  const membership = useGridMembership(true, selection, filters, null, true, revision);
  useCatalogRevision();
  const members = membership.members;
  if (!members || members.size !== count) return null;
  const haina = new Set<string>();
  const titles = new Map<string, string>();
  for (const [key, ids] of membership.references ?? []) {
    if (!members.has(key)) continue;
    if (ids.some((id) => id.startsWith("haina:"))) haina.add(key);
    const asset = ids.map((id) => assetById.get(id)).find((a) => a?.title);
    if (asset) titles.set(key, asset.title);
    else if (key.startsWith("doi:")) titles.set(key, "DOI " + key.slice(4));
  }
  return createPortal(
    <>
      {haina.size > 0 && <div className="atlas-haina">海纳数据枢纽 {haina.size} 种</div>}
      {[...titles].slice(0, 2).map(([key, title]) => (
        <div key={key} className="atlas-title">
          {title}
        </div>
      ))}
    </>,
    host,
  );
}
