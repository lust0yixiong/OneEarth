import {createHash} from "node:crypto";
import {
  questionMembershipProductPolicy,
  isProductQuestionTask,
} from "./discovery-question-membership-policy";
import {
  createEcsPrivateSearchRecipesCapability,
  ecsPrivateSearchRecipesTimeoutMs,
  EcsPrivateMcpError,
} from "./discovery-question-membership-ecs-sdk";
import {
  extractPaperListedMaterials,
  parseSearchRecipesReceipt,
  type RecipeMemberReceiptRow,
} from "./discovery-question-membership-recipes";
import type {QuestionPaperListedMaterial} from "./discovery-question-membership";

export const publicListedLedgerSchema = "oneearth.rq1.public-listed-ledger/1" as const;
export const publicListedLedgerEnvName = "ONEEARTH_RQ1_PUBLIC_LEDGER_DIGEST" as const;

const usageDigestDomain = "oneearth.rq1.public-listed.usage.v1";
const nameDigestDomain = "oneearth.rq1.public-listed.name.v1";
const control = /[\x00-\x1f\x7f]/;
const lowercaseHex64 = /^[0-9a-f]{64}$/;

export interface PublicListedLedgerEntry {
  usageIdentitySha256: string;
  nameSha256: string;
}

export interface PublicListedLedger {
  schema: typeof publicListedLedgerSchema;
  entries: PublicListedLedgerEntry[];
}

export interface PublicRq1PaperListedMaterialsReadOptions {
  signal?: AbortSignal;
}

export interface PublicRq1PaperListedMaterialsReadResult {
  paperListedMaterials: QuestionPaperListedMaterial[];
}

export class PublicRq1PaperListedMaterialsError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PublicRq1PaperListedMaterialsError";
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function validPublicListedName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 1000 &&
    value.trim() === value && !control.test(value);
}

export function publicListedDisplayNameCandidates(name: string): string[] {
  if (!validPublicListedName(name)) return [];
  const shortened = name
    .replace(/\s+\([A-Za-z0-9][A-Za-z0-9._-]{0,31}\)$/u, "")
    .replace(/\s+\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s+degrees?(?=(?:\s+(?:Version\s+|V)\d+(?:\.\d+)*)?$)/u, "");
  return shortened !== name && validPublicListedName(shortened) ? [name, shortened] : [name];
}

function validIdentityPart(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2000 && !control.test(value);
}

/**
 * Stable v1 domain-separated digest of the exact string paper_id + in-paper
 * dataset_id + ds_key tuple. Uses the same JSON tuple encoding as
 * recipeUsageIdentityKey; identifiers are preserved verbatim as strings.
 */
export function publicListedUsageIdentityDigest(
  paperId: string,
  inPaperDatasetId: string,
  dsKey: string,
): string {
  if (!validIdentityPart(paperId) || !validIdentityPart(inPaperDatasetId) || !validIdentityPart(dsKey)) {
    throw new TypeError("public_listed_usage_identity_invalid");
  }
  return sha256Hex(usageDigestDomain + "\n" + JSON.stringify([paperId, inPaperDatasetId, dsKey]));
}

export function publicListedNameDigest(name: string): string {
  if (!validPublicListedName(name)) throw new TypeError("public_listed_name_invalid");
  return sha256Hex(nameDigestDomain + "\n" + name);
}

export function parsePublicListedLedger(value: unknown): PublicListedLedger | undefined {
  let parsed = value;
  if (typeof value === "string") {
    if (value.length === 0 || value.length > 1_000_000) return;
    try { parsed = JSON.parse(value); } catch { return; }
  }
  if (!record(parsed)) return;
  const keys = Object.keys(parsed);
  if (keys.length !== 2 || !keys.includes("schema") || !keys.includes("entries")) return;
  if (parsed.schema !== publicListedLedgerSchema) return;
  if (!Array.isArray(parsed.entries) || parsed.entries.length < 1 || parsed.entries.length > 1000) return;
  const entries: PublicListedLedgerEntry[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.entries) {
    if (!record(raw)) return;
    const entryKeys = Object.keys(raw);
    if (entryKeys.length !== 2 || !entryKeys.includes("usageIdentitySha256") || !entryKeys.includes("nameSha256")) return;
    const usage = raw.usageIdentitySha256;
    const name = raw.nameSha256;
    if (typeof usage !== "string" || typeof name !== "string" ||
        !lowercaseHex64.test(usage) || !lowercaseHex64.test(name)) return;
    const pairKey = usage + ":" + name;
    if (seen.has(pairKey)) continue;
    seen.add(pairKey);
    entries.push({usageIdentitySha256: usage, nameSha256: name});
  }
  if (entries.length === 0) return;
  return {schema: publicListedLedgerSchema, entries};
}

function ledgerFromDeploymentEnv(): PublicListedLedger | PublicRq1PaperListedMaterialsError {
  const raw = process.env[publicListedLedgerEnvName];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return new PublicRq1PaperListedMaterialsError("public_rq1_ledger_unavailable");
  }
  const parsed = parsePublicListedLedger(raw.trim());
  if (!parsed) return new PublicRq1PaperListedMaterialsError("public_rq1_ledger_invalid");
  return parsed;
}

export async function readPublicRq1PaperListedMaterials(
  options: PublicRq1PaperListedMaterialsReadOptions = {},
): Promise<PublicRq1PaperListedMaterialsReadResult> {
  const policy = questionMembershipProductPolicy;
  const expected = {paperId: policy.question.paperId, rqId: policy.question.rqId};
  const fail = (code: string): never => {
    throw new PublicRq1PaperListedMaterialsError(code);
  };
  const ledger = ledgerFromDeploymentEnv();
  if (ledger instanceof PublicRq1PaperListedMaterialsError) throw ledger;
  const allowedPairs = new Set(ledger.entries.map((entry) => entry.usageIdentitySha256 + ":" + entry.nameSha256));

  let rawReceipt: unknown;
  try {
    const capability = createEcsPrivateSearchRecipesCapability({timeoutMs: ecsPrivateSearchRecipesTimeoutMs});
    rawReceipt = await capability.callSearchRecipes(
      {paper_id: expected.paperId, rq_id: expected.rqId, offset: 0},
      options && typeof options === "object" && options.signal ? {signal: options.signal} : {},
    );
  } catch (error) {
    if (error instanceof PublicRq1PaperListedMaterialsError) throw error;
    if (error instanceof EcsPrivateMcpError) fail(error.code);
    if (options && typeof options === "object" && options.signal?.aborted) fail("earthnano_timeout_or_aborted");
    return fail("public_rq1_read_unavailable");
  }
  const parsed = parseSearchRecipesReceipt(rawReceipt, expected);
  if (!parsed.ok) {
    return fail(parsed.status === "conflict" ? "public_rq1_receipt_conflict" : "public_rq1_receipt_unavailable");
  }
  const receipt = parsed.receipt;
  if (receipt.sourceRevision.state === "invalid") return fail("public_rq1_receipt_conflict");
  if (!isProductQuestionTask(receipt.recipeTask)) return fail("public_rq1_task_mismatch");

  const licensedRows: RecipeMemberReceiptRow[] = [];
  for (const row of receipt.rows) {
    if (!validPublicListedName(row.display_name)) continue;
    const usageIdentitySha256 = publicListedUsageIdentityDigest(expected.paperId, row.dataset_id, row.ds_key);
    let chosenName: string | undefined;
    for (const candidate of publicListedDisplayNameCandidates(row.display_name)) {
      const nameSha256 = publicListedNameDigest(candidate);
      if (allowedPairs.has(usageIdentitySha256 + ":" + nameSha256)) {
        chosenName = candidate;
        break;
      }
    }
    if (!chosenName) continue;
    licensedRows.push({...row, display_name: chosenName});
  }
  const listed = extractPaperListedMaterials(expected.paperId, licensedRows);
  if (listed.length === 0) return fail("public_rq1_materials_empty");
  const paperListedMaterials: QuestionPaperListedMaterial[] = listed.map(({name, versionStatus}) => ({
    name,
    versionStatus,
  }));
  return {paperListedMaterials};
}
