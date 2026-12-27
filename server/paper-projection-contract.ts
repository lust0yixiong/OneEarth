import {createHash} from "node:crypto";
import type { Coordinate, SourceProfile } from "../src/domain/types";
import type { PaperProjectionHead } from "../src/domain/paper-projection-watermark";
export type { PaperProjectionHead } from "../src/domain/paper-projection-watermark";

export const paperProjectionQueryKind = "oneearth.paper.projection.query.v1";
export const paperProjectionResultKind = "oneearth.paper.projection.result.v1";
export const paperProjectionPageLimit = 250;

export type PaperMapProfile = Pick<SourceProfile,
  "area" | "areaBasis" | "coverage" | "extent" | "role" | "spatial" | "utcWindow" | "years">;

export interface PaperMapEntry {
  id: string;
  dsKey: string;
  title: string;
  type: string;
  source: string;
  points: Coordinate[];
  profile: PaperMapProfile;
  published: boolean;
  /** Current public-map display approval only. Absence conveys no permission. */
  publicMap?: true;
}

export type PaperProjectionQuery =
  | { operation: "head" }
  | { operation: "page"; generation: string; cursor: string; limit: number; baseGeneration?: string };

export type PaperProjectionResult =
  | (PaperProjectionHead & { operation: "head" })
  | (PaperProjectionHead & { operation: "page"; entries: PaperMapEntry[]; nextCursor: string | null;
      baseGeneration?: string; deltaTotal?: number });

/** Restricted extension of the same direct Message. Ordinary head/page
 * requests and entries never carry these grants. */
export type SpatialGrantBinding = {
  purpose:"study-center-intensity"|"query-highlight"|"comparison-geo";
  source:"paper"|"haina";
  head:Pick<PaperProjectionHead,"generation"|"revision">;
};
export type SpatialGrantQuery = SpatialGrantBinding & (
  | {operation:"head"}
  | {operation:"page";cursor:string;limit:number}
);
export type SpatialStudyRow = {
  sourceRef:string; assetId:string; dsKey:string;
  publicationYear:number; studyBounds:[number,number,number,number];
};
export type SpatialHighlightRow = {
  assetId:string; datasetId:string; evidenceRef:string;
  basis:"study-center"|"public-catalogue"; cells:string[];
};
/** One independently authorized usage within a comparison group. Neither
 * the asset nor the cell is a member identity. No research right is implied. */
export type SpatialComparisonRow = {
  relationId:string; relationVersion:string; memberId:string; assetId:string; dsKey:string;
  paperId:string; usageId:string; sourceRef:string; cell:string; expandable:boolean;
  publicationYear?:number;
};
export type SpatialGrantRow = SpatialStudyRow | SpatialHighlightRow | SpatialComparisonRow;
export type SpatialGrantMetadata = SpatialGrantBinding & {
  sourceVersion:string; authorizationRevision:string; scopeId:string;
  audience:"public"; precision:"h3-r2"; complete:true; expiresAt:string;
  total:number; digest:string; hainaRevision?:string;
};
export type SpatialGrantResult = SpatialGrantMetadata & (
  | {operation:"head"}
  | {operation:"page";rows:SpatialGrantRow[];nextCursor:string|null}
);

/** Order is part of the signed publication. Never sort, normalize or
 * deduplicate here. Validation is required on both sides of the wire. */
export function spatialGrantDigest(rows:readonly SpatialGrantRow[]):string {
  const hash=createHash("sha256");
  for (const row of rows) {
    const fields="relationId" in row
      ?[row.relationId,row.relationVersion,row.memberId,row.assetId,row.dsKey,row.paperId,row.usageId,
        row.sourceRef,row.cell,row.expandable,row.publicationYear??null]
      :"sourceRef" in row
      ?[row.sourceRef,row.assetId,row.dsKey,row.publicationYear,row.studyBounds]
      :[row.assetId,row.datasetId,row.evidenceRef,row.basis,row.cells];
    hash.update(JSON.stringify(fields)+"\n","utf8");
  }
  return hash.digest("hex");
}
