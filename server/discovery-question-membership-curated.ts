import {createHash} from "node:crypto";
import {questionKeyFor} from "./discovery-question-membership";
import {
  isProductQuestionTask,
  productQuestionTaskSha256,
  questionMembershipProductPolicy,
} from "./discovery-question-membership-policy";
import {
  publicListedDisplayNameCandidates,
  publicListedNameDigest,
  publicListedUsageIdentityDigest,
} from "./discovery-question-membership-public-listed";
import type {RecipeMemberReceiptRow} from "./discovery-question-membership-recipes";

export const curatedQuestionCatalogSchema = "oneearth.question-membership.curated-catalog/1" as const;
/** Optional deployment fallback only; the primary injection is the factory's `catalog` option. */
export const curatedQuestionCatalogEnvName = "ONEEARTH_QUESTION_MEMBERSHIP_CURATED_CATALOG" as const;
export const curatedQuestionTaskPrefixLength = 180 as const;

export type CuratedQuestionIdentityPart = string;

export interface CuratedQuestionGrant {
  usageIdentitySha256: string;
  nameSha256: string;
  /** Verified public directory name fallback; `publicName` and `publishedName` are aliases. */
  publicName?: string;
  publishedName?: string;
}

function grantFallbackName(grant: CuratedQuestionGrant): string | undefined {
  return grant.publicName ?? grant.publishedName;
}

export interface CuratedQuestionRecord {
  questionKey: string;
  questionVersion: string;
  /** Display only: never used for lookup, identity, authorization or digest matching. */
  title?: string;
  paperId: CuratedQuestionIdentityPart;
  rqId: CuratedQuestionIdentityPart;
  taskSha256: string;
  /** Present only as the exact literal 180; selects the raw first-180-code-point task rule. */
  taskPrefixLength?: typeof curatedQuestionTaskPrefixLength;
  grants: CuratedQuestionGrant[];
}

export interface CuratedQuestionCatalog {
  schema: typeof curatedQuestionCatalogSchema;
  records: CuratedQuestionRecord[];
}

export interface CuratedQuestionSelection {
  questionKey: string;
  questionVersion: string;
  /** Display only: ignored for lookup, identity, authorization and digest matching. */
  title?: string;
}

export class CuratedQuestionMembershipError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "CuratedQuestionMembershipError";
  }
}

const control = /[\x00-\x1f\x7f]/;
const lowercaseHex64 = /^[0-9a-f]{64}$/;
const maxQuestionIdentityLength = 2000;
const maxQuestionKeyLength = 50000;
const questionKeyPattern = new RegExp(`^[^\\x00-\\x1f\\x7f/\\s]{1,${maxQuestionKeyLength}}$`, "u");

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function validBoundedText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    value.trim() === value && !control.test(value);
}

function validDisplayTitle(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 1000 && !control.test(value);
}

function validIdentityPart(value: unknown): value is CuratedQuestionIdentityPart {
  return validBoundedText(value, maxQuestionIdentityLength);
}

function validQuestionKey(value: unknown): value is string {
  return typeof value === "string" && questionKeyPattern.test(value);
}

/**
 * Stable key derivation for controlled curated records: all identifiers are
 * preserved verbatim strings and use the existing earthnano v1 scheme
 * question.v1:<enc(namespace)>:<enc(paperId)>:<enc(rqId)>. The old RQ1 key is unchanged.
 */
export function curatedQuestionKeyFor(identity: {
  paperId: CuratedQuestionIdentityPart;
  rqId: CuratedQuestionIdentityPart;
}): string | undefined {
  try {
    if (!record(identity) || !validIdentityPart(identity.paperId) || !validIdentityPart(identity.rqId)) return;
    return questionKeyFor({namespace: "earthnano", paperId: identity.paperId, rqId: identity.rqId});
  } catch {
    return;
  }
}

function parseGrant(value: unknown): CuratedQuestionGrant | undefined {
  if (!record(value)) return;
  const keys = Object.keys(value);
  const allowed = ["usageIdentitySha256", "nameSha256", "publicName", "publishedName"];
  if (!keys.includes("usageIdentitySha256") || !keys.includes("nameSha256") ||
      keys.some((key) => !allowed.includes(key))) return;
  const usage = value.usageIdentitySha256;
  const name = value.nameSha256;
  if (typeof usage !== "string" || typeof name !== "string" ||
      !lowercaseHex64.test(usage) || !lowercaseHex64.test(name)) return;
  const hasPublicName = Object.hasOwn(value, "publicName");
  const hasPublishedName = Object.hasOwn(value, "publishedName");
  if (!hasPublicName && !hasPublishedName) {
    return {usageIdentitySha256: usage, nameSha256: name};
  }
  let publicName: string | undefined;
  let publishedName: string | undefined;
  if (hasPublicName) {
    const candidate = value.publicName;
    if (typeof candidate !== "string" || !validDisplayTitle(candidate)) return;
    try {
      if (publicListedNameDigest(candidate) !== name) return;
    } catch {
      return;
    }
    publicName = candidate;
  }
  if (hasPublishedName) {
    const candidate = value.publishedName;
    if (typeof candidate !== "string" || !validDisplayTitle(candidate)) return;
    try {
      if (publicListedNameDigest(candidate) !== name) return;
    } catch {
      return;
    }
    publishedName = candidate;
  }
  if (hasPublicName && hasPublishedName && publicName !== publishedName) return;
  return {
    usageIdentitySha256: usage,
    nameSha256: name,
    ...(publicName !== undefined ? {publicName} : {}),
    ...(publishedName !== undefined ? {publishedName} : {}),
  };
}

export function parseCuratedQuestionRecord(value: unknown): CuratedQuestionRecord | undefined {
  if (!record(value)) return;
  const keys = Object.keys(value);
  const required = ["questionKey", "questionVersion", "paperId", "rqId", "taskSha256", "grants"];
  const allowed = [...required, "title", "taskPrefixLength"];
  if (required.some((key) => !keys.includes(key)) || keys.some((key) => !allowed.includes(key))) return;
  if (keys.some((key) => value[key] === undefined)) return;
  const questionKey = value.questionKey;
  const questionVersion = value.questionVersion;
  const paperId = value.paperId;
  const rqId = value.rqId;
  const taskSha256 = value.taskSha256;
  if (!validQuestionKey(questionKey)) return;
  if (!validBoundedText(questionVersion, 500)) return;
  if (!validIdentityPart(paperId) || !validIdentityPart(rqId)) return;
  if (typeof taskSha256 !== "string" || !lowercaseHex64.test(taskSha256)) return;
  let taskPrefixLength: typeof curatedQuestionTaskPrefixLength | undefined;
  if (keys.includes("taskPrefixLength")) {
    if (typeof value.taskPrefixLength !== "number" || value.taskPrefixLength !== curatedQuestionTaskPrefixLength) {
      return;
    }
    taskPrefixLength = curatedQuestionTaskPrefixLength;
  }
  let title: string | undefined;
  if (keys.includes("title")) {
    if (!validDisplayTitle(value.title)) return;
    title = value.title;
  }
  if (!Array.isArray(value.grants)) return;
  const grants: CuratedQuestionGrant[] = [];
  const seenPairs = new Set<string>();
  for (const rawGrant of value.grants) {
    const grant = parseGrant(rawGrant);
    if (!grant) return;
    const pairKey = grant.usageIdentitySha256 + ":" + grant.nameSha256;
    if (seenPairs.has(pairKey)) {
      const existing = grants.find((item) =>
        item.usageIdentitySha256 === grant.usageIdentitySha256 && item.nameSha256 === grant.nameSha256);
      if (!existing || grantFallbackName(existing) !== grantFallbackName(grant)) return;
      continue;
    }
    seenPairs.add(pairKey);
    grants.push(grant);
  }
  const derived = curatedQuestionKeyFor({paperId, rqId});
  if (!derived || derived !== questionKey) return;
  return {
    questionKey,
    questionVersion,
    ...(title !== undefined ? {title} : {}),
    paperId,
    rqId,
    taskSha256,
    ...(taskPrefixLength !== undefined ? {taskPrefixLength} : {}),
    grants,
  };
}

export function parseCuratedQuestionCatalog(value: unknown): CuratedQuestionCatalog | undefined {
  let parsed = value;
  if (typeof value === "string") {
    if (value.length === 0 || value.length > 16_000_000) return;
    try { parsed = JSON.parse(value); } catch { return; }
  }
  if (!record(parsed)) return;
  const keys = Object.keys(parsed);
  if (keys.length !== 2 || !keys.includes("schema") || !keys.includes("records")) return;
  if (parsed.schema !== curatedQuestionCatalogSchema) return;
  const rawRecords = parsed.records;
  if (!Array.isArray(rawRecords)) return;
  const records: CuratedQuestionRecord[] = [];
  const seenPairs = new Set<string>();
  const identityByKey = new Map<string, string>();
  const keyByIdentity = new Map<string, string>();
  for (const rawRecord of rawRecords) {
    const parsedRecord = parseCuratedQuestionRecord(rawRecord);
    if (!parsedRecord) return;
    // Uniqueness is per exact (questionKey, questionVersion) pair so parallel current
    // versions of the same stable question key may coexist; duplicate pairs or a
    // stable identity bound to conflicting keys are rejected.
    const pairKey = JSON.stringify([parsedRecord.questionKey, parsedRecord.questionVersion]);
    if (seenPairs.has(pairKey)) return;
    const identityKey = JSON.stringify([
      typeof parsedRecord.paperId,
      parsedRecord.paperId,
      typeof parsedRecord.rqId,
      parsedRecord.rqId,
    ]);
    const knownKey = keyByIdentity.get(identityKey);
    if (knownKey !== undefined && knownKey !== parsedRecord.questionKey) return;
    const knownIdentity = identityByKey.get(parsedRecord.questionKey);
    if (knownIdentity !== undefined && knownIdentity !== identityKey) return;
    seenPairs.add(pairKey);
    identityByKey.set(parsedRecord.questionKey, identityKey);
    keyByIdentity.set(identityKey, parsedRecord.questionKey);
    records.push(parsedRecord);
  }
  return {schema: curatedQuestionCatalogSchema, records};
}

export function parseCuratedQuestionSelection(value: unknown): CuratedQuestionSelection | undefined {
  if (!record(value)) return;
  const keys = Object.keys(value);
  if (!keys.includes("questionKey") || !keys.includes("questionVersion") ||
      keys.some((key) => !["questionKey", "questionVersion", "title"].includes(key))) return;
  const questionKey = value.questionKey;
  const questionVersion = value.questionVersion;
  if (!validQuestionKey(questionKey) || !validBoundedText(questionVersion, 500)) return;
  let title: string | undefined;
  if (keys.includes("title")) {
    if (!validDisplayTitle(value.title)) return;
    title = value.title;
  }
  return {
    questionKey,
    questionVersion,
    ...(title !== undefined ? {title} : {}),
  };
}

export function curatedQuestionCatalogFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CuratedQuestionCatalog | undefined {
  const raw = env[curatedQuestionCatalogEnvName];
  if (typeof raw !== "string" || raw.trim().length === 0) return;
  return parseCuratedQuestionCatalog(raw.trim());
}

export interface CuratedQuestionTaskMatch {
  matched: boolean;
  mode?: "full" | "prefix_180";
}

function oldRq1PolicyRecord(recordValue: CuratedQuestionRecord): boolean {
  const policy = questionMembershipProductPolicy;
  return recordValue.paperId === policy.question.paperId &&
    recordValue.rqId === policy.question.rqId &&
    recordValue.questionKey === policy.question.questionKey &&
    recordValue.questionVersion === policy.question.questionVersion &&
    recordValue.taskSha256 === productQuestionTaskSha256;
}

/**
 * Exact whole-task or exact raw first-180-code-point task verification.
 * In prefix mode the raw task must be strictly longer than 180 code points; no
 * arbitrary prefix, ellipsis, length, name, substring or contains heuristic is accepted.
 */
export function matchCuratedQuestionTask(
  task: unknown,
  recordValue: CuratedQuestionRecord,
): CuratedQuestionTaskMatch {
  if (typeof task !== "string" || task.length === 0 || task.includes("\x00")) return {matched: false};
  if (recordValue.taskPrefixLength === curatedQuestionTaskPrefixLength) {
    const codePoints = Array.from(task);
    if (codePoints.length <= curatedQuestionTaskPrefixLength) return {matched: false};
    const prefix = codePoints.slice(0, curatedQuestionTaskPrefixLength).join("");
    return sha256Hex(prefix.normalize("NFKC")) === recordValue.taskSha256
      ? {matched: true, mode: "prefix_180"}
      : {matched: false};
  }
  if (sha256Hex(task.normalize("NFKC")) === recordValue.taskSha256) {
    return {matched: true, mode: "full"};
  }
  // Old approved RQ1 e1604 path keeps its strict Chinese whole-task exception; only the
  // exact old policy identity/version/digest qualifies, and no other question is widened.
  if (oldRq1PolicyRecord(recordValue) && isProductQuestionTask(task)) {
    return {matched: true, mode: "full"};
  }
  return {matched: false};
}

export interface CuratedQuestionRowMatchResult {
  licensedRows: RecipeMemberReceiptRow[];
  matchedUsageIdentityCount: number;
  matchedRowCount: number;
  publishedNameGrantCount: number;
}

/**
 * Applies the curated grant allowlist to strict receipt rows. Exact usage identity is
 * always required. Real receipt display_name/D11 candidates are tried first; only if
 * none hits the same usage+nameSha256 pair do we fall back to the first matching
 * publishedName grant in controlled declaration order. No unverified/guessed name passes.
 */
export function matchCuratedQuestionReceiptRows(
  recordValue: CuratedQuestionRecord,
  rows: readonly RecipeMemberReceiptRow[],
): CuratedQuestionRowMatchResult {
  const allowedPairs = new Set<string>();
  const publishedByUsage = new Map<string, {name: string; nameSha256: string}[]>();
  for (const grant of recordValue.grants) {
    allowedPairs.add(grant.usageIdentitySha256 + ":" + grant.nameSha256);
    const fallbackName = grantFallbackName(grant);
    if (fallbackName !== undefined) {
      const list = publishedByUsage.get(grant.usageIdentitySha256) ?? [];
      list.push({name: fallbackName, nameSha256: grant.nameSha256});
      publishedByUsage.set(grant.usageIdentitySha256, list);
    }
  }
  const licensedRows: RecipeMemberReceiptRow[] = [];
  const matchedUsages = new Set<string>();
  let matchedRowCount = 0;
  for (const row of rows) {
    const candidates = typeof row.display_name === "string"
      ? publicListedDisplayNameCandidates(row.display_name)
      : [];
    if (candidates.length === 0) continue;
    let usageIdentitySha256: string;
    try {
      usageIdentitySha256 = publicListedUsageIdentityDigest(recordValue.paperId, row.dataset_id, row.ds_key);
    } catch {
      continue;
    }
    let chosenName: string | undefined;
    for (const candidate of candidates) {
      let nameSha256: string;
      try {
        nameSha256 = publicListedNameDigest(candidate);
      } catch {
        continue;
      }
      if (allowedPairs.has(usageIdentitySha256 + ":" + nameSha256)) {
        chosenName = candidate;
        break;
      }
    }
    if (chosenName === undefined) {
      for (const entry of publishedByUsage.get(usageIdentitySha256) ?? []) {
        try {
          if (publicListedNameDigest(entry.name) === entry.nameSha256 &&
              allowedPairs.has(usageIdentitySha256 + ":" + entry.nameSha256)) {
            chosenName = entry.name;
            break;
          }
        } catch {
          // A malformed fallback name never falls through to an unverified name.
        }
      }
    }
    if (chosenName === undefined) continue;
    matchedUsages.add(usageIdentitySha256);
    matchedRowCount++;
    licensedRows.push({...row, display_name: chosenName});
  }
  return {
    licensedRows,
    matchedUsageIdentityCount: matchedUsages.size,
    matchedRowCount,
    publishedNameGrantCount: recordValue.grants.filter((grant) => grantFallbackName(grant) !== undefined).length,
  };
}
