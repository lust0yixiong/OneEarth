import { createHash } from "node:crypto";
import { latLngToCell } from "h3-js";
import { doiIdentifier } from "../src/domain/paper-record";
import type { Filters, GridSpec } from "../src/domain/types";
import { validMapBinding, type MapHead } from "./coverage-map-access";

const firstYear = 2000, lastYear = 2026;
const fields = new Set(["id","revision","grid","cells","doiHead","includeStudyIntensity","year","singleYear"]);
const validYear = (year: unknown): year is number =>
  typeof year === "number" && Number.isInteger(year) && year >= firstYear && year <= lastYear;

export function validIntensityRequest(body: Record<string, unknown>, grid: GridSpec, filters: Filters) {
  return body.includeStudyIntensity === true && Object.keys(body).every(key => fields.has(key)) &&
    validMapBinding(body, body.doiHead) && validYear(body.year) && typeof body.singleYear === "boolean" &&
    grid.system === "h3" && grid.n === 2 && filters.need === -1 && filters.source === "" &&
    filters.place === "" && filters.type === "" && filters.period === null && filters.utcWindow == null &&
    filters.depth === null && filters.maxDem === null;
}

// Internal input to the pure computation only. The publisher must independently
// verify scope, grants and source references before supplying a complete set.
// Neither the publicMap bit nor a client request is such a source.
type StudyRelation = {
  sourceRef: string;
  dsKey: string;
  publicationYear: number;
  studyBounds: readonly [number, number, number, number];
};
type StudySource = {
  head: MapHead;
  purpose: "study-center-intensity";
  sourceVersion: string;
  authorizationRevision: string;
  complete: true;
  relationCount: number;
  relationDigest: string;
  relations: readonly StudyRelation[];
};

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

const fourPlaces = (n: number) => Math.round(n * 10000) / 10000;
function band(intensity: number) {
  return intensity > 0 ? Math.min(71, Math.round(71 * Math.log1p(1.8 * intensity) / Math.log(65))) : -1;
}

/** Build once per verified full publication, before any year, cell or viewport query. */
export function buildStudyIntensity(source: StudySource) {
  if (source?.complete !== true || source.purpose !== "study-center-intensity" ||
      !validText(source.sourceVersion) || !validText(source.authorizationRevision) ||
      !validText(source.head?.generation) || !validText(source.head?.revision) ||
      !Array.isArray(source.relations) || source.relations.length !== source.relationCount) return null;
  const digest = createHash("sha256");
  const refs = new Set<string>();
  const byDoi = new Map<string, Map<string, Set<number>>>();
  for (const row of source.relations) {
    if (!validText(row?.sourceRef) || refs.has(row.sourceRef) || !validYear(row.publicationYear) ||
        !validText(row.dsKey) || !row.dsKey.startsWith("doi:") ||
        !Array.isArray(row.studyBounds) || row.studyBounds.length !== 4) return null;
    const doi = doiIdentifier(row.dsKey);
    if (!doi || doi !== row.dsKey.slice(4).toLowerCase()) return null;
    const [w,s,e,n] = row.studyBounds;
    if (![w,s,e,n].every(Number.isFinite) || w < -180 || e > 180 || s < -90 || n > 90 ||
        w > e || s > n) return null;
    refs.add(row.sourceRef);
    digest.update(JSON.stringify([row.sourceRef,row.dsKey,row.publicationYear,row.studyBounds]) + "\n");
    const cell = latLngToCell((s+n)/2, (w+e)/2, 2);
    const centers = byDoi.get(doi) ?? new Map<string, Set<number>>();
    const years = centers.get(cell) ?? new Set<number>();
    years.add(row.publicationYear);
    centers.set(cell,years);
    byDoi.set(doi,centers);
  }
  if (digest.digest("hex") !== source.relationDigest) return null;

  const totals = new Map<string, {all: number; slots: Float64Array}>();
  for (const doi of [...byDoi.keys()].sort()) {
    const centers = byDoi.get(doi)!;
    const weight = 0.42 / Math.sqrt(centers.size);
    for (const [cell,years] of centers) {
      const sum = totals.get(cell) ?? {all:0, slots:new Float64Array(lastYear-firstYear+1)};
      sum.all += weight;
      for (const year of years) sum.slots[year-firstYear] += weight;
      totals.set(cell,sum);
    }
  }
  for (const sum of totals.values()) {
    sum.all = fourPlaces(sum.all);
    for (let i=0;i<sum.slots.length;i++) sum.slots[i] = fourPlaces(sum.slots[i]);
  }
  const head = Object.freeze({generation:source.head.generation, revision:source.head.revision});
  return Object.freeze({
    head,
    read(cells: string[], year: number, singleYear: boolean) {
      if (!validYear(year) || typeof singleYear !== "boolean") throw Error("无效的发布年份。");
      return cells.map((cell): [string,number,number] => {
        const sum = totals.get(cell);
        if (!sum) return [cell,0,-1];
        let intensity = 0;
        // The default all-years value is rounded independently. Earlier
        // cumulative views instead add rounded slots in publication order.
        if (singleYear) intensity = sum.slots[year-firstYear];
        else if (year === lastYear) intensity = sum.all;
        else for (let i=0;i<=year-firstYear;i++) intensity += sum.slots[i];
        return [cell,intensity,band(intensity)];
      });
    },
  });
}

export type StudyIntensityIndex = NonNullable<ReturnType<typeof buildStudyIntensity>>;
