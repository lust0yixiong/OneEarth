import {isDeepStrictEqual} from "node:util";
import {
  questionKeyFor,
  type QuestionBinding,
  type QuestionMembershipMember,
  type QuestionMembershipPage,
  type QuestionMembershipResult,
  type QuestionPaperListedMaterial,
} from "./discovery-question-membership";

/** The single internal operation/kind name approved for this rollout. */
export const paperQuestionMembersKind = "paper.question.members" as const;

/** Explicit same-question read-only permission; never borrowed from observation or web grants. */
export const paperQuestionMembersPermission = "paper.question.members:read" as const;

const control = /[\x00-\x1f\x7f]/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !control.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const keysOf = (value: Record<string, unknown>): string[] | undefined => {
  try { return Object.keys(value); } catch { return undefined; }
};
const prop = (value: Record<string, unknown>, key: string): {ok: true; value: unknown} | {ok: false; value?: undefined} => {
  try { return Object.hasOwn(value, key) ? {ok: true, value: value[key]} : {ok: true, value: undefined}; } catch { return {ok: false}; }
};
const exactKeys = (value: Record<string, unknown>, required: string[], optional: string[] = []): boolean => {
  const keys = keysOf(value);
  return !!keys && required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key));
};

function safeClone(value: unknown, depth = 0): {ok: true; value: unknown} | {ok: false} {
  if (depth > 5) return {ok: false};
  if (value === null || typeof value === "boolean") return {ok: true, value};
  if (typeof value === "string") return value.length <= 4000 ? {ok: true, value} : {ok: false};
  if (typeof value === "number") return Number.isFinite(value) ? {ok: true, value} : {ok: false};
  if (Array.isArray(value)) {
    if (value.length > 200) return {ok: false};
    const result: unknown[] = [];
    for (const item of value) {
      const copy = safeClone(item, depth + 1);
      if (!copy.ok) return copy;
      result.push(copy.value);
    }
    return {ok: true, value: result};
  }
  if (!record(value)) return {ok: false};
  const keys = keysOf(value);
  if (!keys || keys.length > 100) return {ok: false};
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    if (key.length > 160 || control.test(key) || ["__proto__", "constructor", "prototype"].includes(key)) return {ok: false};
    const read = prop(value, key);
    if (!read.ok) return {ok: false};
    const copy = safeClone(read.value, depth + 1);
    if (!copy.ok) return copy;
    Object.defineProperty(result, key, {value: copy.value, enumerable: true, writable: true, configurable: true});
  }
  return {ok: true, value: result};
}

export function normalizePaperQuestionScope(value: unknown): {ok: true; value: unknown} | {ok: false} {
  if (typeof value === "string") return text(value, 2000) ? {ok: true, value} : {ok: false};
  if (!record(value)) return {ok: false};
  const copy = safeClone(value);
  if (!copy.ok || !record(copy.value) || Object.keys(copy.value).length === 0) return {ok: false};
  return {ok: true, value: copy.value};
}

export interface PaperQuestionMembersRequest {
  binding: QuestionBinding;
  authorizationScope: unknown;
  cursor?: string;
}

export interface PaperQuestionMembersSuccess {
  binding: QuestionBinding;
  authorizationScope: unknown;
  members: QuestionMembershipMember[];
  page: QuestionMembershipPage;
  /** e1604 exception: public names only; never verified members and never counted/totaled. */
  paperListedMaterials?: QuestionPaperListedMaterial[];
}

export interface ParsePaperQuestionMembersRequestOptions {
  /** Only the e1604 product exception allows source.revision=null (explicit unknown). Default strict. */
  allowUnknownSourceRevision?: boolean;
}

export function parsePaperQuestionMembersRequest(
  value: unknown,
  options: ParsePaperQuestionMembersRequestOptions = {},
): {ok: true; value: PaperQuestionMembersRequest} | {ok: false; reason: string} {
  if (Array.isArray(value) || typeof value === "string") return {ok: false, reason: "legacy_question_unbound"};
  if (!record(value)) return {ok: false, reason: "invalid_input"};
  const keys = keysOf(value);
  if (!keys) return {ok: false, reason: "invalid_input"};
  if (keys.includes("questions") && !keys.includes("binding")) return {ok: false, reason: "legacy_question_unbound"};
  if (keys.some((key) => !["binding", "authorizationScope", "cursor"].includes(key))) return {ok: false, reason: "untrusted_input"};
  if (!keys.includes("binding")) return {ok: false, reason: "missing_question_key"};
  if (!keys.includes("authorizationScope")) return {ok: false, reason: "missing_authorization_scope"};
  const rawBinding = prop(value, "binding");
  const rawScope = prop(value, "authorizationScope");
  const rawCursor = prop(value, "cursor");
  if (!rawBinding.ok || !rawScope.ok || !rawCursor.ok) return {ok: false, reason: "invalid_input"};
  if (typeof rawScope.value === "boolean") return {ok: false, reason: "invalid_authorization_scope"};
  const scope = normalizePaperQuestionScope(rawScope.value);
  if (!scope.ok) return {ok: false, reason: "invalid_authorization_scope"};
  let cursor: string | undefined;
  if (rawCursor.value !== undefined) {
    if (!text(rawCursor.value, 4000)) return {ok: false, reason: "invalid_cursor"};
    cursor = rawCursor.value;
  }
  if (!record(rawBinding.value)) return {ok: false, reason: "invalid_binding"};
  const bindingKeys = keysOf(rawBinding.value);
  if (!bindingKeys || bindingKeys.some((key) => !["questionKey", "questionVersion", "source", "catalogue"].includes(key))) {
    return {ok: false, reason: "untrusted_input"};
  }
  for (const field of ["questionKey", "questionVersion", "source", "catalogue"]) {
    if (!bindingKeys.includes(field)) {
      return {ok: false, reason: field === "questionKey" ? "missing_question_key" :
        field === "questionVersion" ? "missing_question_version" :
        field === "source" ? "source_identity_missing" : "missing_catalogue_binding"};
    }
  }
  const questionKey = prop(rawBinding.value, "questionKey");
  const questionVersion = prop(rawBinding.value, "questionVersion");
  const sourceRead = prop(rawBinding.value, "source");
  const catalogueRead = prop(rawBinding.value, "catalogue");
  if (!questionKey.ok || !questionVersion.ok || !sourceRead.ok || !catalogueRead.ok) return {ok: false, reason: "invalid_binding"};
  if (questionKey.value === undefined || questionKey.value === "") return {ok: false, reason: "missing_question_key"};
  if (!text(questionKey.value, 2500)) return {ok: false, reason: "invalid_question_key"};
  if (!text(questionVersion.value, 500)) return {ok: false, reason: "invalid_question_version"};
  if (!record(sourceRead.value)) return {ok: false, reason: "invalid_source_identity"};
  const sourceKeys = keysOf(sourceRead.value);
  if (!sourceKeys || sourceKeys.some((key) => !["namespace", "revision", "paperId", "rqId", "key"].includes(key))) {
    return {ok: false, reason: "invalid_source_identity"};
  }
  const namespace = prop(sourceRead.value, "namespace");
  const revision = prop(sourceRead.value, "revision");
  const paperId = prop(sourceRead.value, "paperId");
  const rqId = prop(sourceRead.value, "rqId");
  const equivalentKey = prop(sourceRead.value, "key");
  if (!namespace.ok || !revision.ok || !paperId.ok || !rqId.ok || !equivalentKey.ok) return {ok: false, reason: "invalid_source_identity"};
  const namespaceText = namespace.value;
  const revisionText = revision.value;
  const allowUnknownRevision = options.allowUnknownSourceRevision === true;
  let revisionValue: string | null;
  if (revisionText === null || revisionText === undefined) {
    if (!allowUnknownRevision || (sourceKeys.includes("revision") && revisionText === undefined)) {
      return {ok: false, reason: "invalid_source_identity"};
    }
    revisionValue = null;
  } else {
    if (!text(revisionText, 500)) return {ok: false, reason: "invalid_source_identity"};
    revisionValue = revisionText;
  }
  if (!text(namespaceText, 500)) return {ok: false, reason: "invalid_source_identity"};
  const namespaceValue: string = namespaceText as string;
  const hasPaper = paperId.value !== undefined;
  const hasRq = rqId.value !== undefined;
  const hasKey = equivalentKey.value !== undefined;
  if (hasPaper !== hasRq || (hasPaper && (!text(paperId.value, 500) || !text(rqId.value, 500)))) {
    return {ok: false, reason: "source_identity_incomplete"};
  }
  if (hasKey && !text(equivalentKey.value, 1000)) return {ok: false, reason: "invalid_source_identity"};
  if (hasKey && hasPaper) return {ok: false, reason: "source_identity_ambiguous"};
  if (!hasKey && !hasPaper) return {ok: false, reason: "source_identity_missing"};
  const source: {namespace: string; revision: string | null; key: string} | {namespace: string; revision: string | null; paperId: string; rqId: string} = hasKey
    ? {namespace: namespaceValue, revision: revisionValue, key: equivalentKey.value as string}
    : {namespace: namespaceValue, revision: revisionValue, paperId: paperId.value as string, rqId: rqId.value as string};
  const derived = "key" in source
    ? questionKeyFor({namespace: source.namespace, key: source.key})
    : questionKeyFor({namespace: source.namespace, paperId: source.paperId, rqId: source.rqId});
  if (!derived) return {ok: false, reason: "invalid_source_identity"};
  if (questionKey.value !== derived) return {ok: false, reason: "question_key_mismatch"};
  if (!record(catalogueRead.value) || !exactKeys(catalogueRead.value, ["generation", "revision"])) {
    return {ok: false, reason: "invalid_catalogue_binding"};
  }
  const generation = prop(catalogueRead.value, "generation");
  const catalogueRevision = prop(catalogueRead.value, "revision");
  if (!generation.ok || !catalogueRevision.ok || !text(generation.value, 500) || !text(catalogueRevision.value, 500)) {
    return {ok: false, reason: "invalid_catalogue_binding"};
  }
  return {
    ok: true,
    value: {
      binding: {
        questionKey: derived,
        questionVersion: questionVersion.value,
        source,
        catalogue: {generation: generation.value, revision: catalogueRevision.value},
      },
      authorizationScope: scope.value,
      ...(cursor !== undefined ? {cursor} : {}),
    },
  };
}

export interface PaperQuestionMembersVerifiedContext {
  /** Actual authenticated caller resolved by the server-side trusted caller authority. */
  callerId: string;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  /** Explicit server-side operation permissions; must include paperQuestionMembersPermission. */
  permissions: string[];
  publication: {generation: string; revision: string};
  issuedAt: number;
  expiresAt: number;
}

export function validatePaperQuestionMembersVerifiedContext(value: unknown, now: number):
  {ok: true; value: PaperQuestionMembersVerifiedContext} |
  {ok: false; state: "unauthenticated" | "forbidden" | "unavailable"; reason: string} {
  if (!record(value)) return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  const required = ["callerId", "accountId", "workspaceId", "authorizationScope", "authorizationRevision", "permissions", "publication", "issuedAt", "expiresAt"];
  if (!exactKeys(value, required)) return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  const fields: Record<string, {ok: true; value: unknown} | {ok: false; value?: undefined}> = {};
  for (const key of required) {
    const read = prop(value, key);
    if (!read.ok) return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
    fields[key] = read;
  }
  const callerId = fields.callerId.value;
  const accountId = fields.accountId.value;
  const workspaceId = fields.workspaceId.value;
  const authorizationRevision = fields.authorizationRevision.value;
  const issuedAt = fields.issuedAt.value;
  const expiresAt = fields.expiresAt.value;
  if (!text(callerId, 1000) ||
      typeof accountId !== "string" || !uuidPattern.test(accountId) ||
      typeof workspaceId !== "string" || !uuidPattern.test(workspaceId) ||
      !text(authorizationRevision, 500) ||
      typeof issuedAt !== "number" || !Number.isSafeInteger(issuedAt) || issuedAt < 0 ||
      typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt <= issuedAt) {
    return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  }
  if (!record(fields.publication.value) || !exactKeys(fields.publication.value, ["generation", "revision"])) {
    return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  }
  const generation = prop(fields.publication.value, "generation");
  const revision = prop(fields.publication.value, "revision");
  if (!generation.ok || !revision.ok || !text(generation.value, 500) || !text(revision.value, 500)) {
    return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  }
  const scope = normalizePaperQuestionScope(fields.authorizationScope.value);
  if (!scope.ok) return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  const rawPermissions = fields.permissions.value;
  if (!Array.isArray(rawPermissions) || rawPermissions.length === 0 || rawPermissions.length > 100) {
    return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
  }
  const permissions: string[] = [];
  for (const permission of rawPermissions) {
    if (!text(permission, 200)) return {ok: false, state: "unauthenticated", reason: "invalid_trusted_context"};
    if (!permissions.includes(permission)) permissions.push(permission);
  }
  if (issuedAt > now) return {ok: false, state: "unauthenticated", reason: "trusted_context_not_yet_valid"};
  if (now >= expiresAt) return {ok: false, state: "unauthenticated", reason: "trusted_context_expired"};
  if (!permissions.includes(paperQuestionMembersPermission)) {
    return {ok: false, state: "forbidden", reason: "paper_question_members_permission_missing"};
  }
  return {
    ok: true,
    value: {
      callerId,
      accountId,
      workspaceId,
      authorizationScope: scope.value,
      authorizationRevision,
      permissions,
      publication: {generation: generation.value, revision: revision.value},
      issuedAt,
      expiresAt,
    },
  };
}

export interface PaperQuestionMembersTrustedCallerRequest {
  /** Opaque server-side session reference passed by the trusted in-process composition root only. */
  sessionRef: string;
  operation: typeof paperQuestionMembersKind;
  permission: typeof paperQuestionMembersPermission;
  now: number;
}

export type PaperQuestionMembersTrustedCallerDecision =
  | {state: "verified"; context: PaperQuestionMembersVerifiedContext}
  | {state: "unauthenticated" | "forbidden" | "revoked" | "expired" | "unavailable"; reason?: string};

export interface PaperQuestionMembersTrustedCallerAuthority {
  /**
   * Resolves the actual caller, current account/workspace, explicit operation permission,
   * authorization revision/revocation/expiry and publication from server-side authoritative state.
   * Never trusts client JSON, loopback, browser reports, forwarded headers, login-only or
   * observation/web grants as authorization proof.
   */
  resolve(request: PaperQuestionMembersTrustedCallerRequest, signal?: AbortSignal): Promise<PaperQuestionMembersTrustedCallerDecision>;
}

export interface PaperQuestionMembersVerificationEnvelope {
  /** Opaque existing server-side authentication material, never a client JSON claim of identity. */
  authorization?: string;
}

export type PaperQuestionMembersTrustedContextResult =
  | {state: "verified"; context: PaperQuestionMembersVerifiedContext}
  | {state: "unauthenticated" | "forbidden" | "unavailable"; reason?: string};

export interface PaperQuestionMembersContextVerifier {
  /**
   * Must resolve caller identity, account, workspace, authorization scope/revision,
   * valid publication and revocation using an existing server-derived trust source.
   * Loopback, forwarded headers, observation bearer, web grants and request JSON
   * are not valid proof for this operation.
   */
  verify(envelope: PaperQuestionMembersVerificationEnvelope): Promise<PaperQuestionMembersTrustedContextResult>;
}

export interface PaperQuestionMembersServerService {
  readVerified(context: PaperQuestionMembersVerifiedContext, request: PaperQuestionMembersRequest,
    options?: {signal?: AbortSignal}): Promise<QuestionMembershipResult>;
}

export interface PaperQuestionMembersServerDependencies {
  /** No default verifier is provided; without one the operation fails closed. */
  verifyTrustedContext?: PaperQuestionMembersContextVerifier;
  /** Discovery-owned implementation; no default upstream/capability is attached here. */
  service?: PaperQuestionMembersServerService;
  /** Only the e1604 product boundary sets this; all v2/v3 strict paths default to false. */
  allowUnknownSourceRevision?: boolean;
  now?: () => number;
}

export type PaperQuestionMembersServerOutcome =
  | {ok: true; http: 200; body: PaperQuestionMembersSuccess}
  | {ok: false; http: 400 | 401 | 403 | 409 | 503; status: string; reason: string};

const errorOutcome = (http: 400 | 401 | 403 | 409 | 503, status: string, reason: string): Extract<PaperQuestionMembersServerOutcome, {ok:false}> =>
  ({ok: false, http, status, reason});

const sanitizeMembers = (value: unknown): QuestionMembershipMember[] | undefined => {
  if (!Array.isArray(value) || value.length > 10000) return;
  const result: QuestionMembershipMember[] = [];
  for (const raw of value) {
    if (!record(raw)) return;
    if (!text(raw.datasetId, 1000) || !text(raw.datasetVersion, 500) || !text(raw.paperUsageKey, 1000)) return;
    const member: QuestionMembershipMember = {
      datasetId: raw.datasetId,
      datasetVersion: raw.datasetVersion,
      paperUsageKey: raw.paperUsageKey,
    };
    if (raw.projectionId !== undefined) {
      if (!text(raw.projectionId, 500)) return;
      member.projectionId = raw.projectionId;
    }
    if (raw.originalLocator !== undefined) {
      const locator = safeClone(raw.originalLocator);
      if (!locator.ok) return;
      member.originalLocator = locator.value;
    }
    result.push(member);
  }
  return result;
};

const sanitizePage = (value: unknown): QuestionMembershipPage | undefined => {
  if (!record(value)) return;
  if (typeof value.complete !== "boolean" || typeof value.terminalPage !== "boolean" || typeof value.emptySetConfirmed !== "boolean") return;
  const page: QuestionMembershipPage = {
    complete: value.complete,
    terminalPage: value.terminalPage,
    emptySetConfirmed: value.emptySetConfirmed,
  };
  if (value.nextCursor !== undefined) {
    if (!text(value.nextCursor, 4000)) return;
    page.nextCursor = value.nextCursor;
  }
  if (value.authoritativeTotal !== undefined) {
    if (typeof value.authoritativeTotal !== "number" || !Number.isSafeInteger(value.authoritativeTotal) || value.authoritativeTotal < 0) return;
    page.authoritativeTotal = value.authoritativeTotal;
  }
  return page;
};

const sanitizePaperListedMaterials = (value: unknown): QuestionPaperListedMaterial[] | undefined => {
  if (!Array.isArray(value) || value.length > 1000) return;
  const result: QuestionPaperListedMaterial[] = [];
  for (const raw of value) {
    if (!record(raw) || !exactKeys(raw, ["name", "versionStatus"])) return;
    if (raw.versionStatus !== "unverified") return;
    if (typeof raw.name !== "string" || raw.name.length === 0 || raw.name.length > 1000 ||
        raw.name.trim() !== raw.name || control.test(raw.name)) return;
    result.push({name: raw.name, versionStatus: "unverified"});
  }
  return result;
};

async function verifiedCaller(
  dependencies: PaperQuestionMembersServerDependencies,
  options: {authorization?: string; signal?: AbortSignal},
) {
  const clock = dependencies.now ?? Date.now;
  options.signal?.throwIfAborted();
  if (!dependencies.verifyTrustedContext) {
    return errorOutcome(503, "UNAVAILABLE", "trusted_context_verifier_unavailable");
  }
  let verification: PaperQuestionMembersTrustedContextResult;
  try {
    verification = await dependencies.verifyTrustedContext.verify({...(options.authorization !== undefined ? {authorization: options.authorization} : {})});
  } catch {
    if (options.signal?.aborted) throw options.signal.reason ?? new Error("aborted");
    return errorOutcome(503, "UNAVAILABLE", "trusted_context_verification_unavailable");
  }
  if (!verification || verification.state === "unauthenticated") {
    return errorOutcome(401, "UNAUTHENTICATED", "trusted_service_authentication_required");
  }
  if (verification.state === "forbidden") {
    return errorOutcome(403, "PERMISSION_DENIED", "trusted_service_caller_forbidden");
  }
  if (verification.state !== "verified") {
    return errorOutcome(503, "UNAVAILABLE", "trusted_context_verification_unavailable");
  }
  options.signal?.throwIfAborted();
  const checked = validatePaperQuestionMembersVerifiedContext(verification.context, clock());
  if (!checked.ok) {
    if (checked.state === "unauthenticated") return errorOutcome(401, "UNAUTHENTICATED", "trusted_service_authentication_required");
    if (checked.state === "forbidden") return errorOutcome(403, "PERMISSION_DENIED", "trusted_service_caller_forbidden");
    return errorOutcome(503, "UNAVAILABLE", "trusted_context_verification_unavailable");
  }
  return checked;
}

function authorizationBinding({accountId,workspaceId,authorizationScope,authorizationRevision,publication}:PaperQuestionMembersVerifiedContext) {
  return {accountId,workspaceId,authorizationScope,authorizationRevision,publication};
}

export async function handlePaperQuestionMembersRequest(
  input: unknown,
  dependencies: PaperQuestionMembersServerDependencies,
  options: {authorization?: string; signal?: AbortSignal} = {},
): Promise<PaperQuestionMembersServerOutcome> {
  const checked = await verifiedCaller(dependencies, options);
  if (!checked.ok) return checked;
  if (!dependencies.service) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  const parsed = parsePaperQuestionMembersRequest(input, {
    allowUnknownSourceRevision: dependencies.allowUnknownSourceRevision === true,
  });
  if (!parsed.ok) return errorOutcome(400, "INVALID_ARGUMENT", parsed.reason);
  if (!isDeepStrictEqual(parsed.value.authorizationScope, checked.value.authorizationScope)) {
    return errorOutcome(403, "PERMISSION_DENIED", "authorization_scope_mismatch");
  }
  if (!isDeepStrictEqual(parsed.value.binding.catalogue, checked.value.publication)) {
    return errorOutcome(409, "FAILED_PRECONDITION", "publication_changed");
  }
  options.signal?.throwIfAborted();
  let result: QuestionMembershipResult;
  try {
    result = await dependencies.service.readVerified(checked.value, parsed.value, options.signal ? {signal: options.signal} : {});
  } catch {
    if (options.signal?.aborted) throw options.signal.reason ?? new Error("aborted");
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  options.signal?.throwIfAborted();
  if (!result || typeof result !== "object" || typeof result.status !== "string") {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  if (result.status === "unauthorized") {
    return errorOutcome(403, "PERMISSION_DENIED", "access_denied");
  }
  if (result.status === "rejected") {
    return errorOutcome(400, "INVALID_ARGUMENT", result.reason && text(result.reason, 200) ? result.reason : "invalid_argument");
  }
  if (result.status === "conflict") {
    return errorOutcome(409, "FAILED_PRECONDITION", result.reason && text(result.reason, 200) ? result.reason : "conflict");
  }
  if (result.status === "unavailable" || result.status === "capability_unproven" || result.status === "unproven_empty") {
    return errorOutcome(503, "UNAVAILABLE", result.reason && text(result.reason, 200) ? result.reason : "unavailable");
  }
  if (result.status !== "partial" && result.status !== "filtered" && result.status !== "authoritative" && result.status !== "authoritative_zero") {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  if (!result.binding || !isDeepStrictEqual(result.binding, parsed.value.binding)) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  const expected = authorizationBinding(checked.value);
  if (!isDeepStrictEqual(result.authorizationScope, checked.value.authorizationScope) ||
      !isDeepStrictEqual(result.authorizationBinding, expected)) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  const members = sanitizeMembers(result.members);
  const page = sanitizePage(result.page);
  if (!members || !page) return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  const listed = result.paperListedMaterials === undefined ? undefined : sanitizePaperListedMaterials(result.paperListedMaterials);
  if (result.paperListedMaterials !== undefined && listed === undefined) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  const authoritative = result.status === "authoritative" || result.status === "authoritative_zero";
  if (page.complete !== authoritative || page.emptySetConfirmed !== (result.status === "authoritative_zero") ||
      (page.terminalPage && page.nextCursor !== undefined) ||
      (result.status === "authoritative" && (!members.length || page.authoritativeTotal === 0)) ||
      (authoritative && (!page.terminalPage || typeof page.authoritativeTotal !== "number" ||
        result.evidence?.projectionComplete !== true || result.evidence.authorizationFiltered)) ||
      (result.status === "filtered" && page.authoritativeTotal !== undefined)) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  if (result.status === "authoritative_zero" && (members.length !== 0 || listed?.length || page.authoritativeTotal !== 0)) {
    return errorOutcome(503, "UNAVAILABLE", "paper_question_members_service_unavailable");
  }
  // The caller may have been revoked or switched publication while the service
  // was resolving rows. A fresh session cannot extend this request's lifetime.
  const current = await verifiedCaller(dependencies, options);
  if (!current.ok) return current;
  options.signal?.throwIfAborted();
  if (!isDeepStrictEqual(current.value.publication, expected.publication)) {
    return errorOutcome(409, "FAILED_PRECONDITION", "publication_changed");
  }
  if ((dependencies.now ?? Date.now)() >= checked.value.expiresAt ||
      current.value.callerId !== checked.value.callerId ||
      !isDeepStrictEqual(authorizationBinding(current.value), expected)) {
    return errorOutcome(403, "PERMISSION_DENIED", "authorization_changed");
  }
  if (parsed.value.binding.source.revision === null || result.sourceRevisionState === "unknown") {
    if (!listed?.length || !dependencies.allowUnknownSourceRevision)
      return errorOutcome(503, "UNAVAILABLE", "unverified_source_revision");
    return {ok:true,http:200,body:{
      binding:parsed.value.binding,authorizationScope:checked.value.authorizationScope,
      members:[],paperListedMaterials:listed,
      page:{complete:false,terminalPage:false,emptySetConfirmed:false},
    }};
  }
  return {
    ok: true,
    http: 200,
    body: {
      binding: result.binding,
      authorizationScope: checked.value.authorizationScope,
      members,
      page,
      ...(listed !== undefined ? {paperListedMaterials: listed} : {}),
    },
  };
}
