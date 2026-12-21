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
} from "./discovery-question-membership-recipes";
import type {QuestionPaperListedMaterial} from "./discovery-question-membership";

/**
 * Safe-code-only failure for the server-side direct paper-listed-materials read.
 * Never carries raw upstream payloads, addresses, credentials, identities or exception text.
 */
export class EcsPaperListedMaterialsReadError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "EcsPaperListedMaterialsReadError";
  }
}

export interface EcsPaperListedMaterialsReadOptions {
  /** Optional caller abort signal; no address/credential/transport/handle is accepted. */
  signal?: AbortSignal;
  /** Optional fixed timeout in ms (default 15000, discovery operation clamps to 1..60000). */
  timeoutMs?: number;
}

export interface EcsPaperListedMaterialsReadResult {
  paperListedMaterials: QuestionPaperListedMaterial[];
}

/**
 * Production-callable server entry for the single approved e1604 question.
 * It self-builds the existing discovery-private ECS fixed operation (no injected
 * capability/client/address/credential), performs at most one search_recipes(RQ1,0),
 * and shares the exact parser/task/dedupe/extract functions used by the user-side
 * discovery handle:
 *   parseSearchRecipesReceipt (input/recipe double-key + n_members + strict rows)
 *   -> isProductQuestionTask (NFKC UTF-8 SHA-256 English or strict Chinese exact)
 *   -> extractPaperListedMaterials (internal paper_id+dataset_id+ds_key dedupe)
 * Returns ONLY {paperListedMaterials:[{name, versionStatus:"unverified"}]}.
 * Failures throw EcsPaperListedMaterialsReadError with a safe code only; no retry,
 * tools/list, other question/tool, HTTP route, user session, identity or DB access.
 */
export async function readEcsPrivatePaperListedMaterials(
  options: EcsPaperListedMaterialsReadOptions = {},
): Promise<EcsPaperListedMaterialsReadResult> {
  const policy = questionMembershipProductPolicy;
  const expected = {paperId: policy.question.paperId, rqId: policy.question.rqId};
  const fail = (code: string): never => {
    throw new EcsPaperListedMaterialsReadError(code);
  };
  let rawReceipt: unknown;
  try {
    const capability = createEcsPrivateSearchRecipesCapability(
      options.timeoutMs !== undefined ? {timeoutMs: options.timeoutMs} : {},
    );
    rawReceipt = await capability.callSearchRecipes(
      {paper_id: expected.paperId, rq_id: expected.rqId, offset: 0},
      options.signal ? {signal: options.signal} : {},
    );
  } catch (error) {
    if (error instanceof EcsPaperListedMaterialsReadError) throw error;
    if (error instanceof EcsPrivateMcpError) fail(error.code);
    if (options.signal?.aborted) fail("earthnano_timeout_or_aborted");
    return fail("paper_listed_materials_read_unavailable");
  }
  const parsed = parseSearchRecipesReceipt(rawReceipt, expected);
  if (!parsed.ok) {
    return fail(parsed.status === "conflict"
      ? "paper_listed_materials_receipt_conflict"
      : "paper_listed_materials_receipt_unavailable");
  }
  const receipt = parsed.receipt;
  if (receipt.sourceRevision.state === "invalid") {
    return fail("paper_listed_materials_receipt_conflict");
  }
  if (!isProductQuestionTask(receipt.recipeTask)) {
    return fail("paper_listed_materials_task_mismatch");
  }
  const listed = extractPaperListedMaterials(expected.paperId, receipt.rows);
  if (listed.length === 0) {
    return fail("paper_listed_materials_empty");
  }
  // Defensive exact public shape: only name + versionStatus, never internal fields.
  const paperListedMaterials: QuestionPaperListedMaterial[] = listed.map(({name, versionStatus}) => ({
    name,
    versionStatus,
  }));
  return {paperListedMaterials};
}

export {ecsPrivateSearchRecipesTimeoutMs};
