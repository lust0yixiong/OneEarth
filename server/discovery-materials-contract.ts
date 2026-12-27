import {createHash} from "node:crypto";
import type {SourceReadLocator} from "../src/domain/source-read-locator";
export type {SourceReadLocator,SourceReadLocatorResult} from "../src/domain/source-read-locator";
import type { PaperDatasetEvidence, PaperRecord } from "../src/domain/paper-record";
import type { HainaCatalog, HainaRecord } from "../src/domain/haina-record";
import type { SearchRun } from "../src/domain/types";
import type { SceneLookup } from "../src/domain/earth-search";
import type { UtcWindow } from "../src/domain/time-window";

export const paperQueryKind = "oneearth.paper.query.v1";
export const paperResultKind = "oneearth.paper.result.v1";
export const sourceReadKind = "oneearth.source.read.v1";
export const hainaCatalogQueryKind = "oneearth.haina.catalog.query.v1";
export const hainaCatalogResultKind = "oneearth.haina.catalog.result.v1";
export const sceneCatalogQueryKind = "oneearth.scene.catalog.query.v1";
export const sceneCatalogResultKind = "oneearth.scene.catalog.result.v1";

export const sceneCatalogAssets = ["earth-search:landsat-c2-l2", "earth-search:sentinel-2-l2a"] as const;
export type SceneCatalogAsset = typeof sceneCatalogAssets[number];
export interface SceneCatalogQuery {
  assetIds: SceneCatalogAsset[];
  point: [number, number];
  years: [number, number];
  utcWindow?: UtcWindow;
}
export interface SceneCatalogResult {
  lookups: SceneLookup[];
  failures: { assetId: SceneCatalogAsset; url: string }[];
}

export type HainaCatalogPage = Omit<HainaCatalog, "records"> & {
  records: HainaRecord[];
  complete: true;
  nextCursor: number | null;
  warning: string;
  refreshing: boolean;
};

type PaperQuestion = NonNullable<PaperRecord["researchQuestions"]>[number];
export type PaperCurrentHead = {generation:string;revision:string};
export type ComparisonEntryItem = {assetId:string;dsKey:string;paperId:string;usageId:string};
export type ComparisonEntryQuery = {
  operation:"comparison-entry"; expectedHead:PaperCurrentHead; query:string; type:string; source:""|"paper"; section:"clues";
};
export type ComparisonEntryResult = {
  head:PaperCurrentHead; purpose:"comparison-geo"; complete:true; sourceVersion:string;
  authorizationRevision:string; scopeId:string; expiresAt:string; entryItems:ComparisonEntryItem[]; entryDigest:string;
};
export const comparisonEntryMaxItems=10000;
export const comparisonEntryMaxBytes=2*1024*1024;
export function compareEntryItems(a:ComparisonEntryItem,b:ComparisonEntryItem) {
  for(const key of ["assetId","dsKey","paperId","usageId"] as const) {
    if(a[key]!==b[key]) return Buffer.compare(Buffer.from(a[key]),Buffer.from(b[key]));
  }
  return 0;
}
/** Hash the validated order as received. A digest does not authorize the rows. */
export function comparisonEntryDigest(items:readonly ComparisonEntryItem[]) {
  const hash=createHash("sha256");
  for(const {assetId,dsKey,paperId,usageId} of items)
    hash.update(JSON.stringify([assetId,dsKey,paperId,usageId])+"\n","utf8");
  return hash.digest("hex");
}
export interface PaperQueryOutput {
  "comparison-entry": ComparisonEntryResult;
  current: {head:PaperCurrentHead;records:PaperRecord[]};
  records: PaperRecord[];
  list: {
    records: PaperRecord[];
    nextCursor: string | null;
    total: number;
    catalog: {
      complete: boolean;
      source: string;
      sourceTotal: number | null;
      filteredOut: number;
      updatedAt: string | null;
      revision?: string;
    };
    cached: boolean;
  };
  questions: { items: PaperQuestion[]; nextCursor: string | null };
  evidence: PaperDatasetEvidence;
  search: { records: PaperRecord[]; cached: boolean; incomplete?: string[] };
}

export type PaperQuery =
  | ComparisonEntryQuery
  | { operation: "current"; ids: string[]; expectedHead?: PaperCurrentHead }
  | { operation: "records"; ids: string[] }
  | { operation: "list"; view: "full" | "catalog" | "map" | "question-index"; cursor: string; limit: number }
  | { operation: "questions"; id: string; cursor: string; expectedHead?: PaperCurrentHead }
  | { operation: "evidence"; id: string; expectedHead?: PaperCurrentHead }
  | { operation: "search"; query: string };

export type SourceReadTarget =
  | { kind: "web"; url: string; title: string; discoveredBy?: "user" | "assistant"; locators?:SourceReadLocator[] }
  | { kind: "paper"; id: string };

export interface SourceReadInput {
  runtimeWebToolGrant?:string;
  question: string;
  targets: SourceReadTarget[];
  deepseekFetch?: boolean;
}

export interface SourceReadResult {
  searches: SearchRun[];
  papers: PaperRecord[];
  issues: string[];
  paperEvidence?: { id: string; evidence: PaperDatasetEvidence; readAt: string }[];
}
