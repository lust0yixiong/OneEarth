import {createHash} from "node:crypto";
import {questionKeyFor} from "./discovery-question-membership";
import {paperQuestionMembersKind, paperQuestionMembersPermission, type PaperQuestionMembersVerifiedContext} from "./discovery-question-membership-contract";
import {
  parseTrustedBinding,
  type RecipeMembershipPolicyHooks,
  type TrustedRecipeBinding,
} from "./discovery-question-membership-recipes";

/**
 * Product policy for the single approved rollout question (handoff e1604).
 * policyVersion is product-side only and must never substitute for questionVersion,
 * source.revision or catalogue revision/generation.
 */
export const questionMembershipProductPolicy = Object.freeze({
  policyId: "oneearth.paper.question.members.product-policy",
  policyVersion: "e1604",
  operation: paperQuestionMembersKind,
  permission: paperQuestionMembersPermission,
  audience: "isolated_workspace_self",
  lifetime: "revoked_or_session_invalid_or_joint_test_end",
  question: Object.freeze({
    namespace: "earthnano",
    paperId: "6e87e949-a801-4bc6-af3b-6667e9728a71",
    rqId: "RQ1",
    questionKey: "question.v1:earthnano:6e87e949-a801-4bc6-af3b-6667e9728a71:RQ1",
    questionVersion: "e1604",
    doi: "10.1029/2024jd042771",
    question: "东亚上空的臭氧和一氧化碳如何分布？",
  }),
});

export const productQuestionTaskSha256 = "98dfb5252b00d3125e03f01ea20de9a21f4e977ea4d8412fb617508f58cdaeac" as const;

/** e1604 is the sole approved exception for nullable/unknown upstream source.revision. */
export const productSourceRevisionException = "e1604_nullable_unknown_source_revision" as const;

export type QuestionMembershipProductPolicy = typeof questionMembershipProductPolicy;

export interface ProductPolicyDecision {
  ok: boolean;
  reason?: string;
}

export function validateProductPolicyBinding(
  binding: TrustedRecipeBinding,
  policy: QuestionMembershipProductPolicy = questionMembershipProductPolicy,
): ProductPolicyDecision {
  // Only this e1604 product policy enables source.revision=null (explicit unknown);
  // strict v2/v3 callers never use this policy and keep non-null source.revision.
  const parsed = parseTrustedBinding(binding, true);
  if (!parsed) return {ok: false, reason: "product_policy_binding_invalid"};
  if (parsed.source.namespace !== policy.question.namespace ||
      parsed.source.paperId !== policy.question.paperId || parsed.source.rqId !== policy.question.rqId ||
      parsed.questionVersion !== policy.question.questionVersion) {
    return {ok: false, reason: "question_not_allowed"};
  }
  // Identity is still the stable source-derived question key; title/DOI never derive it.
  const derived = questionKeyFor({
    namespace: parsed.source.namespace,
    paperId: parsed.source.paperId,
    rqId: parsed.source.rqId,
  });
  if (!derived || derived !== parsed.questionKey || derived !== policy.question.questionKey) {
    return {ok: false, reason: "question_not_allowed"};
  }
  // Only the exact approved tenant/namespace + questionKey/questionVersion triple may
  // carry nullable source.revision; other bindings remain strict.
  if (parsed.source.revision !== null && !parsed.source.revision) {
    return {ok: false, reason: "product_policy_binding_invalid"};
  }
  return {ok: true};
}

/**
 * 1) exact English question: SHA-256 of the whole NFKC-normalized task (UTF-8)
 *    equals the approved digest; or
 * 2) strict Chinese same-question: the whole NFKC-normalized task equals the policy
 *    Chinese question exactly (no trimming, punctuation stripping, substring, prefix,
 *    length, sample, member or version-based acceptance).
 */
export function isProductQuestionTask(
  task: unknown,
  policy: QuestionMembershipProductPolicy = questionMembershipProductPolicy,
): boolean {
  if (typeof task !== "string" || task.length === 0 || task.length > 4000 || task.includes("\x00")) return false;
  const normalized = task.normalize("NFKC");
  const digest = createHash("sha256").update(normalized, "utf8").digest("hex");
  if (digest === productQuestionTaskSha256) return true;
  const expectedChinese = policy.question.question.normalize("NFKC");
  return expectedChinese.length > 0 && normalized === expectedChinese;
}

/**
 * Independent read-only product catalogue-head check (static boundary, no connection or request):
 * input is the existing product paper projection head shape {generation, revision}; callers
 * compare only generation/revision with the current publication binding. It never substitutes
 * source.revision, questionVersion or policyVersion and never implies membership version.
 */
export function validateProductCatalogueHead(
  head: unknown,
  publication: {generation: string; revision: string},
): boolean {
  if (!head || typeof head !== "object" || Array.isArray(head)) return false;
  const record = head as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => !["operation", "generation", "revision", "publishedCount", "versionCount"].includes(key))) return false;
  if (record.operation !== undefined && record.operation !== "head") return false;
  return typeof record.generation === "string" && record.generation.length > 0 &&
    typeof record.revision === "string" && record.revision.length > 0 &&
    record.generation === publication.generation && record.revision === publication.revision;
}

export function validateProductPolicyContext(
  context: PaperQuestionMembersVerifiedContext,
  policy: QuestionMembershipProductPolicy = questionMembershipProductPolicy,
): boolean {
  return typeof context.callerId === "string" && context.callerId.length > 0 &&
    typeof context.accountId === "string" && context.accountId.length > 0 &&
    typeof context.workspaceId === "string" && context.workspaceId.length > 0 &&
    Array.isArray(context.permissions) && context.permissions.includes(policy.permission);
}

/**
 * Policy hooks are side-effect free and run inside discovery before authorization/binding
 * calls for binding identity, and immediately after the single receipt is parsed for task
 * same-question verification. They never fill upstream revisions from product policy.
 */
export function createProductPolicyHooks(
  policy: QuestionMembershipProductPolicy = questionMembershipProductPolicy,
): RecipeMembershipPolicyHooks {
  return {
    validateBinding(binding: TrustedRecipeBinding): ProductPolicyDecision {
      return validateProductPolicyBinding(binding, policy);
    },
    validateReceipt(recipe: {task?: unknown; paperTitle?: unknown}): ProductPolicyDecision {
      return isProductQuestionTask(recipe.task, policy)
        ? {ok: true}
        : {ok: false, reason: "question_receipt_mismatch"};
    },
  };
}
