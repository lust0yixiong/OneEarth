import { doiIdentifier, paperId, paperRecords } from "../src/domain/paper-record";
import { regionRecords } from "../src/domain/product-distribution";
import { catalogGrid } from "../src/domain/results";
import type { Filters, GridSpec } from "../src/domain/types";
import { coverageScope } from "./coverage-index";
import { validMapBinding, type MapHead } from "./coverage-map-access";

const fields = new Set(["id", "revision", "grid", "cells", "includeDatasetDois", "doiHead",
  "includeProducts", "includeReferences", "requireSelection"]);

export function validDatasetDoiRequest(body: Record<string, unknown>, head: unknown): head is MapHead {
  return Object.keys(body).every(key => fields.has(key)) && validMapBinding(body, head) &&
    (!body.includeProducts || (body.requireSelection === true && body.includeReferences === true));
}

/** Only current projected dataset keys can contribute. Never parse a title, a paper DOI or a product label. */
export function datasetDoiView(
  ids: ReadonlySet<string>, filters: Filters, permissions: ReadonlyMap<string, string>,
) {
  const byKey = new Map<string, {doi: string; id: string}>();
  const eligible = new Set<string>();
  for (const id of ids) {
    const key = permissions.get(id);
    if (!key) continue;
    const record = paperRecords.get(id);
    if (!paperId(id) || !record || record.dsKey !== key || record.id !== id)
      throw Error("地图投影与目录记录不一致。");
    const profile = record.need.profile;
    if (profile?.role !== "data" || profile.spatial !== "coverage" ||
        profile.extent === "world" || !key.startsWith("doi:")) continue;
    const doi = doiIdentifier(key);
    if (!doi || key.slice(4).toLowerCase() !== doi) continue;
    byKey.set(key, {doi, id});
    eligible.add(id);
  }
  // A non-paper product can share a dataset key. Reuse the indexed intersections,
  // but restrict both point and polygon memberships to the projected paper records.
  const paperFilters = {...filters, source:"paper"};
  const { products } = coverageScope(regionRecords(paperFilters, null, eligible));
  return (head: MapHead, grid: GridSpec, hits: [string, string[]][], details: boolean) => {
    const points = catalogGrid(grid, paperFilters, null, undefined, eligible);
    const cells: [string, number][] = [];
    const members: [string, string[]][] = [];
    const references: [string, [string, string[]][]][] = [];
    for (const [cell, geometries] of hits) {
      const groups = new Map<string, Set<string>>();
      const add = (key: string) => {
        const identity = byKey.get(key);
        if (!identity) throw Error("地图记录身份未核实。");
        const sources = groups.get(identity.doi) ?? new Set<string>();
        sources.add(identity.id);
        groups.set(identity.doi, sources);
      };
      points.get(cell)?.forEach(add);
      for (const geometry of geometries) products.get(geometry)?.forEach(add);
      if (groups.size) cells.push([cell, groups.size]);
      if (details) {
        const names = [...groups.keys()].sort();
        members.push([cell, names]);
        references.push([cell, names.map(doi => [doi, [...groups.get(doi)!].sort()])]);
      }
    }
    return {head: {generation:head.generation, revision:head.revision}, cells,
      ...(details && {members, references})};
  };
}
