import {getResolution,isValidCell} from "h3-js";
import {paperId as isPaperAsset} from "../src/domain/paper-record";
import type {SpatialComparisonRow} from "./paper-projection-contract";
import type {VerifiedRows} from "./spatial-grant-sync";

export type EntryItem=Pick<SpatialComparisonRow,"assetId"|"dsKey"|"paperId"|"usageId">;
export const entryTuple=(row:EntryItem)=>[row.assetId,row.dsKey,row.paperId,row.usageId] as const;
export const entryKey=(row:EntryItem)=>JSON.stringify(entryTuple(row));
export const opaque=(s:unknown):s is string=>typeof s==="string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/u.test(s);
export const identifier=(s:unknown):s is string=>typeof s==="string" && s.length>0 && s.length<=1000 &&
  s.trim()===s && !/[\x00-\x1f\x7f\p{Cs}]/u.test(s);

export function validEntry(row:unknown):row is EntryItem {
  if (!row || typeof row!=="object" || Array.isArray(row)) return false;
  const item=row as Partial<EntryItem>;
  return typeof item.assetId==="string" && isPaperAsset(item.assetId) &&
    identifier(item.dsKey) && identifier(item.paperId) && identifier(item.usageId);
}

const fields=new Set(["relationId","relationVersion","memberId","assetId","dsKey","paperId",
  "usageId","sourceRef","cell","expandable","publicationYear"]);

export function comparisonKey(value:unknown, published:(assetId:string,dsKey:string)=>boolean) {
  const row=value as SpatialComparisonRow;
  if (!validEntry(value) || !Object.keys(value).every(key=>fields.has(key)) ||
      !opaque(row.relationId) || !opaque(row.relationVersion) || !opaque(row.memberId) || !opaque(row.sourceRef) ||
      typeof row.expandable!=="boolean" || !published(row.assetId,row.dsKey) ||
      typeof row.cell!=="string" || !/^[a-f0-9]{15}$/u.test(row.cell) || !isValidCell(row.cell) || getResolution(row.cell)!==2 ||
      (row.publicationYear!==undefined && (!Number.isInteger(row.publicationYear) || row.publicationYear<2000 || row.publicationYear>2026)))
    throw Error("Invalid comparison grant row");
  return JSON.stringify([row.relationId,row.memberId]);
}

type Member=Readonly<SpatialComparisonRow> & {readonly usageKey:string};
type Group={version:string; expandable:boolean; members:Member[]; usages:Set<string>};

/** A group exists only when explicitly attested by the publisher. Sharing an
 * asset or cell neither creates a pair nor merges two independently bound uses. */
export function comparisonIndex(data:VerifiedRows,coverageRevision:string) {
  if (data.kind!=="comparison") throw Error("Unexpected comparison purpose");
  const {head,sourceVersion,authorizationRevision,scopeId,expiresAt,total,digest}=data.metadata;
  if (![sourceVersion,authorizationRevision,scopeId].every(opaque)) throw Error("Invalid comparison proof");
  const groups=new Map<string,Group>();
  for (const row of data.rows) {
    let group=groups.get(row.relationId);
    if (!group) {
      group={version:row.relationVersion,expandable:row.expandable,members:[],usages:new Set()};
      groups.set(row.relationId,group);
    }
    const usageKey=entryKey(row);
    if (group.version!==row.relationVersion || group.expandable!==row.expandable || group.usages.has(usageKey))
      throw Error("Inconsistent comparison group");
    group.usages.add(usageKey);
    group.members.push(Object.freeze({...row,usageKey}));
  }
  const proof=Object.freeze({purpose:"comparison-geo" as const,sourceVersion,authorizationRevision,scopeId,
    complete:true as const,expiresAt,total,digest});
  return Object.freeze({proof,head,coverageRevision,
    groups:groups as ReadonlyMap<string,Readonly<Omit<Group,"usages">>>,
  });
}

export type ComparisonIndex=ReturnType<typeof comparisonIndex>;
