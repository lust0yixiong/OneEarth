import {isDeepStrictEqual} from "node:util";
import {
  questionKeyFor,
  type QuestionBinding,
  type QuestionMembershipEvidence,
  type QuestionMembershipMember,
  type QuestionMembershipPage,
  type QuestionMembershipResult,
  type QuestionMembershipStatus,
  type QuestionPaperListedMaterial,
} from "./discovery-question-membership";
import {
  normalizePaperQuestionScope,
  paperQuestionMembersKind,
  paperQuestionMembersPermission,
  parsePaperQuestionMembersRequest,
  validatePaperQuestionMembersVerifiedContext,
  type PaperQuestionMembersRequest,
  type PaperQuestionMembersVerifiedContext,
} from "./discovery-question-membership-contract";

/** No production trusted binding, authorization or capability is attached here. */
export const recipeMembershipCapability = {
  state: "unproven",
  reason: "trusted_recipe_binding_and_member_mapping_required",
} as const;

const control = /[\x00-\x1f\x7f]/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !control.test(value);
const label = (value: unknown, max = 1000): value is string =>
  typeof value === "string" && value.length <= max && !control.test(value);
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
  return !!keys && required.every((key) => keys.includes(key)) && keys.every((key) => required.includes(key) || optional.includes(key));
};

function cloneSafeJson(value: unknown, limits: {maxDepth?: number; maxNodes?: number; maxChars?: number} = {}): {ok: true; value: unknown} | {ok: false} {
  const maxDepth = limits.maxDepth ?? 8, maxNodes = limits.maxNodes ?? 2000, maxChars = limits.maxChars ?? 16000;
  let nodes = 0, chars = 0;
  const stack = new Set<object>();
  const copy = (current: unknown, depth: number): {ok: true; value: unknown} | {ok: false} => {
    if (++nodes > maxNodes) return {ok: false};
    if (current === null || typeof current === "boolean") return {ok: true, value: current};
    if (typeof current === "string") {
      chars += current.length;
      return current.length <= 4000 && chars <= maxChars ? {ok: true, value: current} : {ok: false};
    }
    if (typeof current === "number") return Number.isFinite(current) ? {ok: true, value: current} : {ok: false};
    if (typeof current !== "object" || current === undefined) return {ok: false};
    if (depth >= maxDepth || stack.has(current)) return {ok: false};
    stack.add(current);
    try {
      if (Array.isArray(current)) {
        if (current.length > 500) return {ok: false};
        const result: unknown[] = [];
        for (let index = 0; index < current.length; index++) {
          const item = copy(current[index], depth + 1);
          if (!item.ok) return item;
          result.push(item.value);
        }
        return {ok: true, value: result};
      }
      if (!record(current)) return {ok: false};
      const keys = keysOf(current);
      if (!keys || keys.length > 200) return {ok: false};
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        if (key.length > 200 || control.test(key) || ["__proto__", "constructor", "prototype"].includes(key)) return {ok: false};
        const read = prop(current, key);
        if (!read.ok || read.value === undefined) return {ok: false};
        const item = copy(read.value, depth + 1);
        if (!item.ok) return item;
        Object.defineProperty(result, key, {value: item.value, enumerable: true, writable: true, configurable: true});
      }
      return {ok: true, value: result};
    } catch {
      return {ok: false};
    } finally {
      stack.delete(current);
    }
  };
  return copy(value, 0);
}

const nonEmptyOpaque = (value: unknown): boolean => {
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (record(value)) return Object.keys(value).length > 0;
  return false;
};

export interface TrustedRecipeBinding {
  questionKey: string;
  questionVersion: string;
  /** revision=null is the e1604-only explicit unknown source revision; strict paths require a string. */
  source: {namespace: string; revision: string | null; paperId: string; rqId: string};
  catalogue: {generation: string; revision: string};
}

export interface TrustedRecipeCallInput {
  paper_id: string;
  rq_id: string;
  offset: number;
}

export interface TrustedSearchRecipesCapability {
  /** Must call existing search_recipes read-only once; no retries/fallback URLs. */
  callSearchRecipes(input: TrustedRecipeCallInput, options?: {signal?: AbortSignal}): Promise<unknown>;
}

export interface ExistingMcpToolClient {
  callTool(params: {name: string; arguments: Record<string, unknown>}, resultSchema?: unknown,
    options?: {signal?: AbortSignal; timeout?: number}): Promise<unknown>;
}

/** Wraps an already constructed existing SDK client; never creates transport/URL/config itself. */
export function createMcpSearchRecipesCapability(client: ExistingMcpToolClient, options: {timeoutMs?: number} = {}): TrustedSearchRecipesCapability {
  const timeoutMs = options.timeoutMs ?? 15000;
  return {
    callSearchRecipes(input: TrustedRecipeCallInput, requestOptions?: {signal?: AbortSignal}): Promise<unknown> {
      return client.callTool(
        {name: "search_recipes", arguments: {paper_id: input.paper_id, rq_id: input.rq_id, offset: input.offset}},
        undefined,
        {...(requestOptions?.signal ? {signal: requestOptions.signal} : {}), timeout: timeoutMs},
      );
    },
  };
}

/**
 * Legacy v2/v3 compatibility export only. The active e1604 product assembly no
 * longer wraps the discovery-owned ECS private SDK operation with this gate.
 */
export function createOneShotSearchRecipesCapability(inner: TrustedSearchRecipesCapability): TrustedSearchRecipesCapability {
  let used = false;
  return {
    async callSearchRecipes(input: TrustedRecipeCallInput, options?: {signal?: AbortSignal}): Promise<unknown> {
      if (used) throw new Error("one_shot_capability_exhausted");
      used = true;
      return inner.callSearchRecipes(input, options);
    },
  };
}

export interface RecipeAuthorizationRequest {
  callerId: string;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  publication: {generation: string; revision: string};
  questionKey: string;
  operation: typeof paperQuestionMembersKind;
  permission: typeof paperQuestionMembersPermission;
  now: number;
}

export interface RecipeActiveAuthorization {
  callerId: string;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  permissions: string[];
  publication: {generation: string; revision: string};
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; paperId: string; rqId: string};
  catalogue: {generation: string; revision: string};
  expiresAt?: number;
}

export type RecipeAuthorizationDecision =
  | {state: "active"; authorization: RecipeActiveAuthorization}
  | {state: "revoked" | "expired" | "unauthorized" | "scope_changed" | "publication_changed" | "version_changed" | "version_expired" | "not_allowed" | "unavailable"};

export interface RecipeAuthorizationAuthority {
  /** Rechecks current account/workspace authorization and its binding/revocation state. */
  recheck(request: RecipeAuthorizationRequest, signal?: AbortSignal): Promise<RecipeAuthorizationDecision>;
}

export interface RecipeBindingRequest {
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; paperId: string; rqId: string};
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  publication: {generation: string; revision: string};
  now: number;
}

export type TrustedPublicationBindingDecision =
  | {state: "active"; binding: TrustedRecipeBinding}
  | {state: "revoked" | "expired" | "unauthorized" | "scope_changed" | "not_allowed" | "version_expired" | "version_changed" | "publication_changed" | "unavailable"};

export interface TrustedPublicationBindingAuthority {
  /** Must be mounted with only the single formally trusted publication binding for this rollout. */
  current(request: RecipeBindingRequest, signal?: AbortSignal): Promise<TrustedPublicationBindingDecision>;
}

export interface RecipeMemberReceiptRow {
  dataset_id: string;
  ds_key: string;
  identity_kind: string;
  display_name?: string;
  n_steps?: number;
}

export interface RecipeMemberMappingRequest {
  binding: TrustedRecipeBinding;
  context: {
    callerId: string;
    accountId: string;
    workspaceId: string;
    authorizationScope: unknown;
    authorizationRevision: string;
    publication: {generation: string; revision: string};
    now: number;
  };
  authorization: RecipeActiveAuthorization;
  row: RecipeMemberReceiptRow;
}

export interface TrustedRecipeMemberMappingVerified {
  state: "verified";
  recipe: {dataset_id: string; ds_key: string; identity_kind: string};
  datasetId: string;
  datasetVersion: string;
  paperUsageKey: string;
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; paperId: string; rqId: string};
  catalogue: {generation: string; revision: string};
  authorization: {
    callerId: string;
    accountId: string;
    workspaceId: string;
    authorizationScope: unknown;
    authorizationRevision: string;
    permissions: string[];
    publication: {generation: string; revision: string};
    expiresAt?: number;
  };
  projectionId?: string;
  originalLocator?: unknown;
}

export type TrustedRecipeMemberMappingDecision =
  | TrustedRecipeMemberMappingVerified
  | {state: "unmapped" | "unauthorized" | "version_mismatch" | "invalid" | "missing_usage" | "conflict" | "unavailable"};

export interface TrustedRecipeMemberMappingAuthority {
  /** Independent same-permission/same-version mapping from recipe row to authoritative member identity. */
  resolve(request: RecipeMemberMappingRequest, signal?: AbortSignal): Promise<TrustedRecipeMemberMappingDecision>;
}

export interface RecipeObservation {
  readonly nonAuthoritative: true;
  readonly tool: "search_recipes";
  readonly receiptStatus: "ok";
  readonly countsSuppressed?: true;
  readonly reason?: string;
  readonly rawRecipeRowCount?: number;
  readonly uniqueRecipeIdentityCount?: number;
  readonly duplicateRecipeRows?: number;
  readonly fieldPresence?: Record<string, number>;
  readonly verified?: {
    memberCount: number;
    distinctDatasetIdCount: number;
    distinctDatasetVersionCount: number;
    distinctDatasetIdVersionPairCount: number;
    distinctPaperUsageKeyCount: number;
    multiUsageDatasetVersionCount: number;
    duplicateMemberRows: number;
    missingUsageRows: number;
    unmappedRows: number;
  };
  readonly completeness: {
    authoritativeTotal: null;
    terminalPage: false;
    complete: false;
    emptySetConfirmed: false;
  };
  readonly missingFields: string[];
}

export interface RecipeMembershipReadOptions {
  signal?: AbortSignal;
}

export interface RecipeMembershipPolicyHooks {
  /** Product policy hook: validates the trusted formal binding before any authority/upstream call. */
  validateBinding?(binding: TrustedRecipeBinding): {ok: boolean; reason?: string};
  /** Product policy hook: validates that the single receipt's task belongs to the same product question. */
  validateReceipt?(recipe: {task?: unknown; paperTitle?: unknown}, binding: TrustedRecipeBinding): {ok: boolean; reason?: string};
}

export interface RecipeMembershipReaderOptions {
  capability?: TrustedSearchRecipesCapability;
  authorizationAuthority?: RecipeAuthorizationAuthority;
  bindingAuthority?: TrustedPublicationBindingAuthority;
  mappingAuthority?: TrustedRecipeMemberMappingAuthority;
  policyHooks?: RecipeMembershipPolicyHooks;
  /**
   * e1604 single-question exception only: allows source.revision=null (explicit unknown)
   * pre-call, moves upstream revision checking into the single receipt and emits
   * paperListedMaterials. Omitted/false keeps v2/v3 strict source revision preflight.
   */
  e1604SingleQuestionException?: boolean;
  now?: () => number;
}

export interface RecipeMembershipDetailedResult {
  result: QuestionMembershipResult;
  observation?: RecipeObservation;
}

export interface RecipeMembershipService {
  readVerified(context: PaperQuestionMembersVerifiedContext, request: PaperQuestionMembersRequest,
    options?: RecipeMembershipReadOptions): Promise<QuestionMembershipResult>;
  readDetailedVerified(context: PaperQuestionMembersVerifiedContext, request: unknown,
    options?: RecipeMembershipReadOptions): Promise<RecipeMembershipDetailedResult>;
}

const emptyPage = (): QuestionMembershipPage => ({complete: false, terminalPage: false, emptySetConfirmed: false});
const baseEvidence = (): QuestionMembershipEvidence => ({pagesRead: 0, duplicateRows: 0, projectionComplete: false, safeIssues: []});

type Echo = Pick<QuestionMembershipResult, "binding" | "authorizationScope" | "authorizationBinding">;

function failed(status: QuestionMembershipStatus, reason: string, echo?: Echo): QuestionMembershipResult {
  return {status, reason, ...(echo ?? {}), members: [], page: emptyPage(), evidence: baseEvidence()};
}

export function parseCatalogue(value: unknown): {generation: string; revision: string} | undefined {
  if (!record(value) || !exactKeys(value, ["generation", "revision"])) return;
  const generation = prop(value, "generation");
  const revision = prop(value, "revision");
  if (!generation.ok || !revision.ok || !text(generation.value, 500) || !text(revision.value, 500)) return;
  return {generation: generation.value, revision: revision.value};
}

export function parseRawSource(
  value: unknown,
  allowUnknownRevision = false,
): {namespace: string; revision: string | null; paperId: string; rqId: string} | undefined {
  if (!record(value)) return;
  if (!exactKeys(value,
    allowUnknownRevision ? ["namespace", "paperId", "rqId"] : ["namespace", "revision", "paperId", "rqId"],
    allowUnknownRevision ? ["revision"] : [])) return;
  const namespace = prop(value, "namespace");
  const revision = prop(value, "revision");
  const paperId = prop(value, "paperId");
  const rqId = prop(value, "rqId");
  if (!namespace.ok || !revision.ok || !paperId.ok || !rqId.ok) return;
  if (!text(namespace.value, 500) || !text(paperId.value, 500) || !text(rqId.value, 500)) return;
  let revisionValue: string | null;
  if (revision.value === null || revision.value === undefined) {
    if (!allowUnknownRevision) return;
    // Explicit null is the external unknown convention; omission is normalized to null internally.
    revisionValue = null;
  } else if (text(revision.value, 500)) {
    revisionValue = revision.value;
  } else {
    return;
  }
  return {namespace: namespace.value, revision: revisionValue, paperId: paperId.value, rqId: rqId.value};
}

export function parseTrustedBinding(value: unknown, allowUnknownRevision = false): TrustedRecipeBinding | undefined {
  if (!record(value) || !exactKeys(value, ["questionKey", "questionVersion", "source", "catalogue"])) return;
  const questionKey = prop(value, "questionKey");
  const questionVersion = prop(value, "questionVersion");
  const source = parseRawSource(prop(value, "source").value, allowUnknownRevision);
  const catalogue = parseCatalogue(prop(value, "catalogue").value);
  if (!questionKey.ok || !questionVersion.ok || !text(questionKey.value, 2500) || !text(questionVersion.value, 500) ||
      !source || !catalogue) return;
  const derived = questionKeyFor({namespace: source.namespace, paperId: source.paperId, rqId: source.rqId});
  if (!derived || questionKey.value !== derived) return;
  return {questionKey: derived, questionVersion: questionVersion.value, source, catalogue};
}

function parseActiveAuthorization(value: unknown, allowUnknownRevision = false): RecipeActiveAuthorization | undefined {
  if (!record(value)) return;
  const required = ["callerId", "accountId", "workspaceId", "authorizationScope", "authorizationRevision", "permissions", "publication",
    "questionKey", "questionVersion", "source", "catalogue"];
  if (!exactKeys(value, required, ["expiresAt"])) return;
  const callerId = prop(value, "callerId");
  const accountId = prop(value, "accountId");
  const workspaceId = prop(value, "workspaceId");
  const authorizationRevision = prop(value, "authorizationRevision");
  const permissionsRead = prop(value, "permissions");
  const publication = parseCatalogue(prop(value, "publication").value);
  const questionKey = prop(value, "questionKey");
  const questionVersion = prop(value, "questionVersion");
  const source = parseRawSource(prop(value, "source").value, allowUnknownRevision);
  const catalogue = parseCatalogue(prop(value, "catalogue").value);
  const scopeRead = prop(value, "authorizationScope");
  if (!callerId.ok || !accountId.ok || !workspaceId.ok || !authorizationRevision.ok || !permissionsRead.ok || !questionKey.ok || !questionVersion.ok ||
      !scopeRead.ok || !publication || !source || !catalogue) return;
  if (!text(callerId.value, 1000) ||
      typeof accountId.value !== "string" || !uuidPattern.test(accountId.value) ||
      typeof workspaceId.value !== "string" || !uuidPattern.test(workspaceId.value) ||
      !text(authorizationRevision.value, 500) || !text(questionKey.value, 2500) ||
      !text(questionVersion.value, 500)) return;
  if (!Array.isArray(permissionsRead.value) || permissionsRead.value.length === 0 || permissionsRead.value.length > 100) return;
  const permissions: string[] = [];
  for (const permission of permissionsRead.value) {
    if (!text(permission, 200)) return;
    if (!permissions.includes(permission)) permissions.push(permission);
  }
  const scope = normalizePaperQuestionScope(scopeRead.value);
  if (!scope.ok) return;
  const derived = questionKeyFor({namespace: source.namespace, paperId: source.paperId, rqId: source.rqId});
  if (!derived || questionKey.value !== derived) return;
  let expiresAt: number | undefined;
  const expiresRead = prop(value, "expiresAt");
  if (!expiresRead.ok) return;
  if (expiresRead.value !== undefined) {
    if (typeof expiresRead.value !== "number" || !Number.isSafeInteger(expiresRead.value) || expiresRead.value < 0) return;
    expiresAt = expiresRead.value;
  }
  return {
    callerId: callerId.value,
    accountId: accountId.value,
    workspaceId: workspaceId.value,
    authorizationScope: scope.value,
    authorizationRevision: authorizationRevision.value,
    permissions,
    publication,
    questionKey: derived,
    questionVersion: questionVersion.value,
    source,
    catalogue,
    ...(expiresAt !== undefined ? {expiresAt} : {}),
  };
}

function rawBindingOf(binding: QuestionBinding, allowUnknownRevision = false): TrustedRecipeBinding | undefined {
  const source = parseRawSource(binding.source, allowUnknownRevision);
  const catalogue = parseCatalogue(binding.catalogue);
  if (!source || !catalogue) return;
  const derived = questionKeyFor({namespace: source.namespace, paperId: source.paperId, rqId: source.rqId});
  if (!derived || binding.questionKey !== derived) return;
  return {questionKey: derived, questionVersion: binding.questionVersion, source, catalogue};
}

export interface ParsedReceipt {
  rows: RecipeMemberReceiptRow[];
  rawRowCount: number;
  fieldPresence: Record<string, number>;
  recipeTask?: unknown;
  recipePaperTitle?: unknown;
  sourceRevision: {state: "missing" | "present" | "invalid"; value?: string};
  /** Present only when the generic caller explicitly allowed partial receipt rows. */
  partial?: {memberCountMismatch: boolean; invalidRowCount: number};
}

export interface ParseSearchRecipesReceiptOptions {
  /**
   * Generic public provider only: tolerate n_members/actual mismatch and skip
   * structurally invalid rows while keeping every strict top-level, identity, task
   * and row validation for rows that are retained. Default/false keeps strict rejection.
   */
  allowPartialRows?: boolean;
}

function receiptSourceRevision(data: Record<string, unknown>, recipe: Record<string, unknown>): ParsedReceipt["sourceRevision"] {
  const found = new Set<string>();
  let invalid = false;
  const consider = (value: unknown, present: boolean) => {
    if (!present || value === null || value === undefined) return;
    if (text(value, 500)) found.add(value);
    else invalid = true;
  };
  const keys = ["source_revision", "sourceRevision"] as const;
  for (const key of keys) {
    const top = prop(data, key);
    if (!top.ok) invalid = true;
    else consider(top.value, top.value !== undefined);
    const nested = prop(recipe, key);
    if (!nested.ok) invalid = true;
    else consider(nested.value, nested.value !== undefined);
  }
  const dataSource = prop(data, "source");
  if (dataSource.ok && record(dataSource.value)) {
    const rev = prop(dataSource.value, "revision");
    if (!rev.ok) invalid = true;
    else consider(rev.value, rev.value !== undefined);
  }
  const recipeSource = prop(recipe, "source");
  if (recipeSource.ok && record(recipeSource.value)) {
    const rev = prop(recipeSource.value, "revision");
    if (!rev.ok) invalid = true;
    else consider(rev.value, rev.value !== undefined);
  }
  if (invalid || found.size > 1) return {state: "invalid"};
  if (found.size === 1) return {state: "present", value: [...found][0]};
  return {state: "missing"};
}

export type ReceiptOutcome =
  | {ok: true; receipt: ParsedReceipt}
  | {ok: false; status: "conflict" | "unavailable"; reason: string};

function sameRecipeIdentityPart(actual: unknown, expected: string): boolean {
  return typeof actual === "string" && actual === expected;
}

const allowedRecipeRowKeys = [
  "dataset_id", "ds_key", "identity_kind", "display_name", "n_steps", "enters_steps", "steps",
] as const;

function parseRecipeRow(
  rawRow: unknown,
  fieldPresence: Record<string, number>,
): RecipeMemberReceiptRow | undefined {
  if (!record(rawRow)) return;
  const keys = keysOf(rawRow);
  if (!keys || keys.some((key) => !(allowedRecipeRowKeys as readonly string[]).includes(key))) return;
  const datasetId = prop(rawRow, "dataset_id");
  const dsKey = prop(rawRow, "ds_key");
  const identityKind = prop(rawRow, "identity_kind");
  if (!datasetId.ok || !dsKey.ok || !identityKind.ok ||
      !text(datasetId.value, 1000) || !text(dsKey.value, 1000) || !text(identityKind.value, 200)) {
    return;
  }
  const row: RecipeMemberReceiptRow = {
    dataset_id: datasetId.value,
    ds_key: dsKey.value,
    identity_kind: identityKind.value,
  };
  let hasDisplayName = false;
  let hasNSteps = false;
  const displayName = prop(rawRow, "display_name");
  if (!displayName.ok) return;
  if (displayName.value !== undefined) {
    if (!label(displayName.value, 1000)) return;
    row.display_name = displayName.value;
    hasDisplayName = true;
  }
  const nSteps = prop(rawRow, "n_steps");
  if (!nSteps.ok) return;
  if (nSteps.value !== undefined) {
    if (typeof nSteps.value !== "number" || !Number.isSafeInteger(nSteps.value) || nSteps.value < 0) {
      return;
    }
    row.n_steps = nSteps.value;
    hasNSteps = true;
  }
  fieldPresence.dataset_id++;
  fieldPresence.ds_key++;
  fieldPresence.identity_kind++;
  if (hasDisplayName) fieldPresence.display_name++;
  if (hasNSteps) fieldPresence.n_steps++;
  return row;
}

function parseMcpReceipt(
  raw: unknown,
  expectedSource: {paperId: string; rqId: string},
  options: ParseSearchRecipesReceiptOptions = {},
): ReceiptOutcome {
  if (!record(raw)) return {ok: false, status: "unavailable", reason: "recipe_receipt_invalid"};
  if (raw.isError === true) return {ok: false, status: "unavailable", reason: "recipe_call_failed"};
  const content = prop(raw, "content");
  if (!content.ok || !Array.isArray(content.value)) return {ok: false, status: "unavailable", reason: "recipe_receipt_invalid"};
  let textPayload: string | undefined;
  for (const item of content.value) {
    if (!record(item)) continue;
    const type = prop(item, "type");
    const textValue = prop(item, "text");
    if (type.ok && type.value === "text" && textValue.ok && typeof textValue.value === "string") {
      textPayload = textValue.value;
      break;
    }
  }
  if (textPayload === undefined) return {ok: false, status: "unavailable", reason: "recipe_receipt_invalid"};
  let data: unknown;
  try { data = JSON.parse(textPayload); } catch { return {ok: false, status: "unavailable", reason: "recipe_receipt_invalid"}; }
  if (!record(data)) return {ok: false, status: "unavailable", reason: "recipe_receipt_invalid"};
  const tool = prop(data, "tool");
  const status = prop(data, "status");
  if (!status.ok || status.value !== "ok") return {ok: false, status: "conflict", reason: "recipe_status_rejected"};
  if (!tool.ok || tool.value !== "search_recipes") return {ok: false, status: "conflict", reason: "recipe_tool_mismatch"};
  const offset = prop(data, "offset");
  if (!offset.ok) return {ok: false, status: "conflict", reason: "recipe_offset_invalid"};
  if (offset.value !== undefined && (typeof offset.value !== "number" || !Number.isSafeInteger(offset.value) || offset.value !== 0)) {
    return {ok: false, status: "conflict", reason: "recipe_offset_mismatch"};
  }
  const input = prop(data, "input");
  if (!input.ok || !record(input.value)) return {ok: false, status: "conflict", reason: "recipe_input_identity_mismatch"};
  if (!exactKeys(input.value, ["paper_id", "rq_id"])) return {ok: false, status: "conflict", reason: "recipe_input_identity_mismatch"};
  const inputPaper = prop(input.value, "paper_id");
  const inputRq = prop(input.value, "rq_id");
  if (!inputPaper.ok || !inputRq.ok ||
      !sameRecipeIdentityPart(inputPaper.value, expectedSource.paperId) ||
      !sameRecipeIdentityPart(inputRq.value, expectedSource.rqId)) {
    return {ok: false, status: "conflict", reason: "recipe_input_identity_mismatch"};
  }
  const recipe = prop(data, "recipe");
  if (!recipe.ok || !record(recipe.value)) return {ok: false, status: "conflict", reason: "recipe_identity_mismatch"};
  const recipePaper = prop(recipe.value, "paper_id");
  const recipeRq = prop(recipe.value, "rq_id");
  if (!recipePaper.ok || !recipeRq.ok ||
      !sameRecipeIdentityPart(recipePaper.value, expectedSource.paperId) ||
      !sameRecipeIdentityPart(recipeRq.value, expectedSource.rqId)) {
    return {ok: false, status: "conflict", reason: "recipe_identity_mismatch"};
  }
  const recipeTask = prop(recipe.value, "task");
  const recipePaperTitle = prop(recipe.value, "paper_title");
  const membersRead = prop(recipe.value, "members");
  const nMembersRead = prop(recipe.value, "n_members");
  if (!membersRead.ok || !Array.isArray(membersRead.value)) {
    return {ok: false, status: "conflict", reason: "recipe_members_invalid"};
  }
  if (!nMembersRead.ok || typeof nMembersRead.value !== "number" || !Number.isSafeInteger(nMembersRead.value) || nMembersRead.value < 0) {
    return {ok: false, status: "conflict", reason: "recipe_member_count_invalid"};
  }
  const partialAllowed = options.allowPartialRows === true;
  const memberCountMismatch = nMembersRead.value !== membersRead.value.length;
  if (memberCountMismatch && !partialAllowed) {
    return {ok: false, status: "conflict", reason: "recipe_member_count_mismatch"};
  }
  const rows: RecipeMemberReceiptRow[] = [];
  const fieldPresence: Record<string, number> = {dataset_id: 0, ds_key: 0, identity_kind: 0, display_name: 0, n_steps: 0};
  let invalidRowCount = 0;
  for (const rawRow of membersRead.value) {
    const row = parseRecipeRow(rawRow, fieldPresence);
    if (!row) {
      if (partialAllowed) {
        invalidRowCount++;
        continue;
      }
      return {ok: false, status: "conflict", reason: "recipe_member_invalid"};
    }
    rows.push(row);
  }
  return {
    ok: true,
    receipt: {
      rows, rawRowCount: membersRead.value.length, fieldPresence,
      sourceRevision: receiptSourceRevision(data, recipe.value),
      ...(recipeTask.ok ? {recipeTask: recipeTask.value} : {}),
      ...(recipePaperTitle.ok ? {recipePaperTitle: recipePaperTitle.value} : {}),
      ...(partialAllowed ? {partial: {memberCountMismatch, invalidRowCount}} : {}),
    },
  };
}

/** Internal exact usage identity key: paper_id + in-paper dataset_id + ds_key. */
export function recipeUsageIdentityKey(paperId: string, row: RecipeMemberReceiptRow): string {
  return JSON.stringify([paperId, row.dataset_id, row.ds_key]);
}

/**
 * Public paperListedMaterials extraction from real same-question receipt rows.
 * Only public original names + versionStatus:"unverified" are returned; dedupe is by
 * the server-internal exact usage identity (paper_id + in-paper dataset_id + ds_key),
 * never by name. Excluded identities are omitted (e.g. mapping-unauthorized rows).
 * Step fields (including tolerated enters_steps and steps) are never read, copied or passed.
 */
export function extractPaperListedMaterials(
  paperId: string,
  rows: RecipeMemberReceiptRow[],
  excludedUsageIdentities: ReadonlySet<string> = new Set(),
): QuestionPaperListedMaterial[] {
  const seen = new Set<string>();
  const result: QuestionPaperListedMaterial[] = [];
  for (const row of rows) {
    const identity = recipeUsageIdentityKey(paperId, row);
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (excludedUsageIdentities.has(identity)) continue;
    if (typeof row.display_name !== "string" || row.display_name.length === 0 ||
        row.display_name.trim() !== row.display_name || control.test(row.display_name)) continue;
    result.push({name: row.display_name, versionStatus: "unverified"});
  }
  return result;
}

/** Exported actual receipt parser used by real-response verification without fake auth/context. */
export function parseSearchRecipesReceipt(
  raw: unknown,
  expected: {paperId: string; rqId: string},
  options: ParseSearchRecipesReceiptOptions = {},
): ReceiptOutcome {
  return parseMcpReceipt(raw, expected, options);
}

function boundedIssues(issues: Set<string>): string[] {
  return [...issues].sort();
}

const BASE_SAFE_ISSUES = [
  "authoritative_question_enumeration_unavailable",
  "authoritative_total_unavailable",
  "recipe_clues_not_members",
];

type MappingRowResult =
  | {kind: "verified"; datasetId: string; datasetVersion: string; paperUsageKey: string;
      projectionId?: string; originalLocator?: unknown; issues: string[]}
  | {kind: "unmapped" | "unauthorized" | "missing_usage" | "invalid" | "unavailable"}
  | {kind: "conflict"; reason: string};

function validateMappingDecision(
  decision: unknown,
  row: RecipeMemberReceiptRow,
  binding: TrustedRecipeBinding,
  context: PaperQuestionMembersVerifiedContext,
  authorization: RecipeActiveAuthorization,
  now: number,
  allowUnknownRevision = false,
): MappingRowResult {
  if (!record(decision) || typeof decision.state !== "string") return {kind: "invalid"};
  if (decision.state === "unmapped") return {kind: "unmapped"};
  if (decision.state === "unauthorized") return {kind: "unauthorized"};
  if (decision.state === "missing_usage") return {kind: "missing_usage"};
  if (decision.state === "invalid") return {kind: "invalid"};
  if (decision.state === "unavailable") return {kind: "unavailable"};
  if (decision.state === "conflict") return {kind: "conflict", reason: "mapping_conflict"};
  if (decision.state === "version_mismatch") return {kind: "conflict", reason: "mapping_version_mismatch"};
  if (decision.state !== "verified") return {kind: "invalid"};
  const recipeRead = prop(decision, "recipe");
  if (!recipeRead.ok || !record(recipeRead.value)) return {kind: "conflict", reason: "mapping_identity_mismatch"};
  if (!exactKeys(recipeRead.value, ["dataset_id", "ds_key", "identity_kind"])) {
    return {kind: "conflict", reason: "mapping_identity_mismatch"};
  }
  const mapDatasetIdInPaper = prop(recipeRead.value, "dataset_id");
  const mapDsKey = prop(recipeRead.value, "ds_key");
  const mapIdentityKind = prop(recipeRead.value, "identity_kind");
  if (!mapDatasetIdInPaper.ok || !mapDsKey.ok || !mapIdentityKind.ok ||
      mapDatasetIdInPaper.value !== row.dataset_id || mapDsKey.value !== row.ds_key || mapIdentityKind.value !== row.identity_kind) {
    return {kind: "conflict", reason: "mapping_identity_mismatch"};
  }
  const questionKey = prop(decision, "questionKey");
  const questionVersion = prop(decision, "questionVersion");
  const source = parseRawSource(prop(decision, "source").value, allowUnknownRevision);
  const catalogue = parseCatalogue(prop(decision, "catalogue").value);
  if (!questionKey.ok || !questionVersion.ok || !text(questionKey.value, 2500) || !text(questionVersion.value, 500) ||
      !source || !catalogue) return {kind: "invalid"};
  const mappingBinding: TrustedRecipeBinding = {
    questionKey: questionKey.value,
    questionVersion: questionVersion.value,
    source,
    catalogue,
  };
  if (!isDeepStrictEqual(mappingBinding, binding)) {
    return {kind: "conflict", reason: "mapping_version_mismatch"};
  }
  const authRead = prop(decision, "authorization");
  if (!authRead.ok || !record(authRead.value) ||
      !exactKeys(authRead.value, ["callerId", "accountId", "workspaceId", "authorizationScope", "authorizationRevision", "permissions", "publication"], ["expiresAt"])) {
    return {kind: "unauthorized"};
  }
  const mapCaller = prop(authRead.value, "callerId");
  const mapAccount = prop(authRead.value, "accountId");
  const mapWorkspace = prop(authRead.value, "workspaceId");
  const mapAuthRevision = prop(authRead.value, "authorizationRevision");
  const mapPermissions = prop(authRead.value, "permissions");
  const mapScope = prop(authRead.value, "authorizationScope");
  const mapPublication = parseCatalogue(prop(authRead.value, "publication").value);
  if (!mapCaller.ok || !mapAccount.ok || !mapWorkspace.ok || !mapAuthRevision.ok || !mapPermissions.ok || !mapScope.ok || !mapPublication) {
    return {kind: "unauthorized"};
  }
  if (!text(mapCaller.value, 1000) || mapCaller.value !== context.callerId ||
      mapAccount.value !== context.accountId || mapWorkspace.value !== context.workspaceId ||
      mapAuthRevision.value !== context.authorizationRevision || !isDeepStrictEqual(mapPublication, context.publication)) {
    return {kind: "unauthorized"};
  }
  if (!Array.isArray(mapPermissions.value) || !mapPermissions.value.includes(paperQuestionMembersPermission)) {
    return {kind: "unauthorized"};
  }
  const normalizedScope = normalizePaperQuestionScope(mapScope.value);
  if (!normalizedScope.ok || !isDeepStrictEqual(normalizedScope.value, context.authorizationScope)) {
    return {kind: "unauthorized"};
  }
  const mappingExpires = prop(authRead.value, "expiresAt");
  if (!mappingExpires.ok) return {kind: "unauthorized"};
  if (mappingExpires.value !== undefined) {
    if (typeof mappingExpires.value !== "number" || !Number.isSafeInteger(mappingExpires.value) || mappingExpires.value < 0) {
      return {kind: "unauthorized"};
    }
    if (now >= mappingExpires.value) return {kind: "unauthorized"};
  }
  const usageRead = prop(decision, "paperUsageKey");
  if (!usageRead.ok) return {kind: "invalid"};
  if (usageRead.value === undefined || usageRead.value === null || usageRead.value === "") return {kind: "missing_usage"};
  if (!text(usageRead.value, 1000)) return {kind: "invalid"};
  const datasetIdRead = prop(decision, "datasetId");
  const datasetVersionRead = prop(decision, "datasetVersion");
  if (!datasetIdRead.ok || !datasetVersionRead.ok) return {kind: "invalid"};
  if (datasetIdRead.value === undefined || datasetIdRead.value === null || datasetIdRead.value === "" ||
      datasetVersionRead.value === undefined || datasetVersionRead.value === null || datasetVersionRead.value === "") {
    return {kind: "invalid"};
  }
  if (!text(datasetIdRead.value, 1000) || !text(datasetVersionRead.value, 500)) return {kind: "invalid"};
  const issues: string[] = [];
  let projectionId: string | undefined;
  const projectionRead = prop(decision, "projectionId");
  if (!projectionRead.ok) issues.push("projection_id_invalid");
  else if (projectionRead.value !== undefined) {
    if (text(projectionRead.value, 500)) projectionId = projectionRead.value;
    else issues.push("projection_id_invalid");
  }
  let originalLocator: unknown;
  const locatorRead = prop(decision, "originalLocator");
  if (!locatorRead.ok) issues.push("original_locator_invalid");
  else if (locatorRead.value !== undefined && locatorRead.value !== null) {
    const copied = cloneSafeJson(locatorRead.value);
    if (copied.ok && nonEmptyOpaque(copied.value)) originalLocator = copied.value;
    else issues.push("original_locator_invalid");
  }
  void authorization;
  return {
    kind: "verified",
    datasetId: datasetIdRead.value,
    datasetVersion: datasetVersionRead.value,
    paperUsageKey: usageRead.value,
    ...(projectionId !== undefined ? {projectionId} : {}),
    ...(originalLocator !== undefined ? {originalLocator} : {}),
    issues,
  };
}

function memberIdentityKey(datasetId: string, datasetVersion: string): string {
  return JSON.stringify([datasetId, datasetVersion]);
}
function memberFullKey(datasetId: string, datasetVersion: string, paperUsageKey: string): string {
  return JSON.stringify([datasetId, datasetVersion, paperUsageKey]);
}

export function createRecipeMembershipService(options: RecipeMembershipReaderOptions): RecipeMembershipService {
  const clock = options.now ?? Date.now;

  async function readDetailedVerified(
    contextInput: PaperQuestionMembersVerifiedContext,
    requestInput: unknown,
    readOptions: RecipeMembershipReadOptions = {},
  ): Promise<RecipeMembershipDetailedResult> {
    const now = clock();
    const e1604Exception = options.e1604SingleQuestionException === true;
    const checkedContext = validatePaperQuestionMembersVerifiedContext(contextInput, now);
    if (!checkedContext.ok) {
      const reason = checkedContext.reason === "trusted_context_expired" ? "context_expired" :
        checkedContext.reason === "trusted_context_not_yet_valid" ? "context_not_yet_valid" : "invalid_context";
      return {result: failed("unauthorized", reason)};
    }
    const context = checkedContext.value;
    const parsedInput = parsePaperQuestionMembersRequest(requestInput, {
      allowUnknownSourceRevision: e1604Exception,
    });
    if (!parsedInput.ok) return {result: failed("rejected", parsedInput.reason)};
    if (!isDeepStrictEqual(parsedInput.value.authorizationScope, context.authorizationScope)) {
      return {result: failed("unauthorized", "authorization_scope_mismatch")};
    }
    const binding = rawBindingOf(parsedInput.value.binding, e1604Exception);
    if (!binding) return {result: failed("rejected", "recipe_requires_paper_and_rq_ids")};
    if (options.policyHooks?.validateBinding) {
      let policyAllowed: {ok: boolean; reason?: string} | undefined;
      try {
        policyAllowed = options.policyHooks.validateBinding(binding);
      } catch {
        return {result: failed("unavailable", "policy_check_unavailable")};
      }
      if (!policyAllowed?.ok) return {result: failed("unauthorized", "question_not_allowed")};
    }
    const echo: Echo = {
      binding,
      authorizationScope: parsedInput.value.authorizationScope,
      authorizationBinding: {
        accountId: context.accountId,
        workspaceId: context.workspaceId,
        authorizationScope: context.authorizationScope,
        authorizationRevision: context.authorizationRevision,
        publication: context.publication,
      },
    };
    if (!options.capability) return {result: failed("capability_unproven", recipeMembershipCapability.reason, echo)};
    if (!options.authorizationAuthority || !options.bindingAuthority) {
      return {result: failed("capability_unproven", "trusted_publication_authority_not_configured", echo)};
    }
    readOptions.signal?.throwIfAborted();

    let authorizationDecision: RecipeAuthorizationDecision;
    try {
      authorizationDecision = await options.authorizationAuthority.recheck({
        callerId: context.callerId,
        accountId: context.accountId,
        workspaceId: context.workspaceId,
        authorizationScope: context.authorizationScope,
        authorizationRevision: context.authorizationRevision,
        publication: context.publication,
        questionKey: binding.questionKey,
        operation: paperQuestionMembersKind,
        permission: paperQuestionMembersPermission,
        now,
      }, readOptions.signal);
    } catch {
      if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? new Error("aborted");
      return {result: failed("unavailable", "authorization_check_unavailable", echo)};
    }
    if (!record(authorizationDecision) || typeof authorizationDecision.state !== "string") {
      return {result: failed("unavailable", "authorization_check_invalid", echo)};
    }
    if (authorizationDecision.state !== "active") {
      if (authorizationDecision.state === "revoked") return {result: failed("unauthorized", "authorization_revoked", echo)};
      if (authorizationDecision.state === "expired") return {result: failed("unauthorized", "authorization_expired", echo)};
      if (authorizationDecision.state === "unauthorized" || authorizationDecision.state === "not_allowed") {
        return {result: failed("unauthorized", "authorization_denied", echo)};
      }
      if (authorizationDecision.state === "scope_changed") return {result: failed("unauthorized", "authorization_scope_mismatch", echo)};
      if (authorizationDecision.state === "version_expired") return {result: failed("conflict", "question_version_expired", echo)};
      if (authorizationDecision.state === "publication_changed" || authorizationDecision.state === "version_changed") {
        return {result: failed("conflict", "binding_version_mismatch", echo)};
      }
      return {result: failed("unavailable", "authorization_check_unavailable", echo)};
    }
    const authRead = prop(authorizationDecision, "authorization");
    const activeAuthorization = authRead.ok ? parseActiveAuthorization(authRead.value, e1604Exception) : undefined;
    if (!activeAuthorization) return {result: failed("unavailable", "authorization_check_invalid", echo)};
    // The capability and each mapping can have shorter lifetimes than the
    // session. Never reuse the request-start clock after asynchronous work.
    let validUntil = Math.min(context.expiresAt, activeAuthorization.expiresAt ?? context.expiresAt);
    const expired = () => {
      readOptions.signal?.throwIfAborted();
      return clock() >= validUntil;
    };
    if (expired()) {
      return {result: failed("unauthorized", "authorization_expired", echo)};
    }
    if (activeAuthorization.callerId !== context.callerId ||
        activeAuthorization.accountId !== context.accountId || activeAuthorization.workspaceId !== context.workspaceId ||
        activeAuthorization.authorizationRevision !== context.authorizationRevision ||
        !isDeepStrictEqual(activeAuthorization.authorizationScope, context.authorizationScope) ||
        !activeAuthorization.permissions.includes(paperQuestionMembersPermission)) {
      return {result: failed("unauthorized", "authorization_denied", echo)};
    }
    if (!isDeepStrictEqual(activeAuthorization.publication, context.publication)) {
      return {result: failed("conflict", "binding_version_mismatch", echo)};
    }
    if (activeAuthorization.questionKey !== binding.questionKey ||
        activeAuthorization.questionVersion !== binding.questionVersion ||
        !isDeepStrictEqual(activeAuthorization.source, binding.source) ||
        !isDeepStrictEqual(activeAuthorization.catalogue, binding.catalogue)) {
      return {result: failed("conflict", "binding_version_mismatch", echo)};
    }

    let bindingDecision: TrustedPublicationBindingDecision;
    try {
      bindingDecision = await options.bindingAuthority.current({
        questionKey: binding.questionKey,
        questionVersion: binding.questionVersion,
        source: {...binding.source},
        accountId: context.accountId,
        workspaceId: context.workspaceId,
        authorizationScope: context.authorizationScope,
        authorizationRevision: context.authorizationRevision,
        publication: context.publication,
        now: clock(),
      }, readOptions.signal);
    } catch {
      if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? new Error("aborted");
      return {result: failed("unavailable", "binding_lookup_unavailable", echo)};
    }
    if (!record(bindingDecision) || typeof bindingDecision.state !== "string") {
      return {result: failed("unavailable", "binding_lookup_invalid", echo)};
    }
    if (bindingDecision.state !== "active") {
      if (bindingDecision.state === "revoked") return {result: failed("unauthorized", "authorization_revoked", echo)};
      if (bindingDecision.state === "expired") return {result: failed("unauthorized", "authorization_expired", echo)};
      if (bindingDecision.state === "scope_changed") return {result: failed("unauthorized", "authorization_scope_mismatch", echo)};
      if (bindingDecision.state === "unauthorized" || bindingDecision.state === "not_allowed") {
        return {result: failed("unauthorized", "authorization_denied", echo)};
      }
      if (bindingDecision.state === "version_expired") return {result: failed("conflict", "question_version_expired", echo)};
      if (bindingDecision.state === "version_changed" || bindingDecision.state === "publication_changed") {
        return {result: failed("conflict", "binding_version_mismatch", echo)};
      }
      return {result: failed("unavailable", "binding_lookup_unavailable", echo)};
    }
    const trustedBinding = parseTrustedBinding(prop(bindingDecision, "binding").value, e1604Exception);
    if (!trustedBinding) return {result: failed("unavailable", "binding_lookup_invalid", echo)};
    if (!isDeepStrictEqual(trustedBinding, binding) || !isDeepStrictEqual(trustedBinding.catalogue, context.publication)) {
      return {result: failed("conflict", "binding_version_mismatch", echo)};
    }
    if (!isDeepStrictEqual(trustedBinding, {
      questionKey: activeAuthorization.questionKey,
      questionVersion: activeAuthorization.questionVersion,
      source: activeAuthorization.source,
      catalogue: activeAuthorization.catalogue,
    })) {
      return {result: failed("conflict", "binding_version_mismatch", echo)};
    }
    if (parsedInput.value.cursor !== undefined) {
      return {result: failed("rejected", "invalid_cursor", echo)};
    }

    if (expired()) return {result: failed("unauthorized", "authorization_expired", echo)};
    let rawReceipt: unknown;
    try {
      rawReceipt = await options.capability.callSearchRecipes({
        paper_id: trustedBinding.source.paperId,
        rq_id: trustedBinding.source.rqId,
        offset: 0,
      }, readOptions.signal ? {signal: readOptions.signal} : {});
    } catch {
      if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? new Error("aborted");
      return {result: failed("unavailable", "recipe_call_unavailable", echo)};
    }
    if (expired()) return {result: failed("unauthorized", "authorization_expired", echo)};
    const parsedReceipt = parseMcpReceipt(rawReceipt, trustedBinding.source);
    if (!parsedReceipt.ok) {
      return {
        result: failed(parsedReceipt.status, parsedReceipt.reason, echo),
        observation: {
          nonAuthoritative: true,
          tool: "search_recipes",
          receiptStatus: "ok",
          countsSuppressed: true,
          reason: "receipt_rejected",
          completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
          missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
        },
      };
    }
    const {receipt} = parsedReceipt;
    if (options.policyHooks?.validateReceipt) {
      let receiptAllowed: {ok: boolean; reason?: string} | undefined;
      try {
        receiptAllowed = options.policyHooks.validateReceipt({
          task: receipt.recipeTask,
          paperTitle: receipt.recipePaperTitle,
        }, trustedBinding);
      } catch {
        return {result: failed("unavailable", "policy_check_unavailable", echo)};
      }
      if (!receiptAllowed?.ok) {
        return {
          result: failed("conflict", "question_receipt_mismatch", echo),
          observation: {
            nonAuthoritative: true,
            tool: "search_recipes",
            receiptStatus: "ok",
            countsSuppressed: true,
            reason: "receipt_rejected",
            completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
            missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
          },
        };
      }
    }
    if (!e1604Exception && (receipt.sourceRevision.state !== "present" ||
        receipt.sourceRevision.value !== trustedBinding.source.revision)) {
      return {result: failed("conflict", "source_revision_mismatch", echo)};
    }
    let sourceRevisionState: "unknown" | "matched" | undefined;
    if (e1604Exception) {
      if (receipt.sourceRevision.state === "invalid") {
        return {result: failed("conflict", "source_revision_invalid", echo)};
      }
      if (receipt.sourceRevision.state === "present" && trustedBinding.source.revision !== null) {
        if (receipt.sourceRevision.value !== trustedBinding.source.revision) {
          return {result: failed("conflict", "source_revision_mismatch", echo)};
        }
        sourceRevisionState = "matched";
      } else {
        // Missing receipt revision, or an unbound/null binding revision: true unknown.
        // Never filled with questionVersion, catalogue revision or policyVersion; no same-version claim.
        sourceRevisionState = "unknown";
      }
    }
    const uniqueRecipeRows = new Map<string, RecipeMemberReceiptRow>();
    let duplicateRecipeRows = 0;
    for (const row of receipt.rows) {
      const key = JSON.stringify([row.dataset_id, row.ds_key, row.identity_kind]);
      if (uniqueRecipeRows.has(key)) duplicateRecipeRows++;
      else uniqueRecipeRows.set(key, row);
    }

    const emptyObservation = (): RecipeObservation => ({
      nonAuthoritative: true,
      tool: "search_recipes",
      receiptStatus: "ok",
      rawRecipeRowCount: receipt.rawRowCount,
      uniqueRecipeIdentityCount: uniqueRecipeRows.size,
      duplicateRecipeRows,
      fieldPresence: {...receipt.fieldPresence},
      verified: {
        memberCount: 0,
        distinctDatasetIdCount: 0,
        distinctDatasetVersionCount: 0,
        distinctDatasetIdVersionPairCount: 0,
        distinctPaperUsageKeyCount: 0,
        multiUsageDatasetVersionCount: 0,
        duplicateMemberRows: 0,
        missingUsageRows: 0,
        unmappedRows: 0,
      },
      completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
      missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
    });

    if (receipt.rows.length === 0) {
      const observation = emptyObservation();
      return {
        result: {
          status: "unproven_empty",
          reason: "authoritative_question_enumeration_unavailable",
          ...echo,
          members: [],
          page: emptyPage(),
          evidence: {
            pagesRead: 1,
            duplicateRows: 0,
            projectionComplete: false,
            safeIssues: boundedIssues(new Set(BASE_SAFE_ISSUES)),
          },
        },
        observation,
      };
    }

    const members = new Map<string, QuestionMembershipMember>();
    const memberIssues = new Set<string>();
    const datasetVersions = new Map<string, string>();
    const usageOwners = new Map<string, string>();
    const datasetVersionUsages = new Map<string, Set<string>>();
    const datasetIds = new Set<string>();
    const datasetVersionValues = new Set<string>();
    const usageKeys = new Set<string>();
    let duplicateMemberRows = 0;
    let missingUsageRows = 0;
    let unmappedRows = 0;
    let unauthorizedRows = 0;
    const unauthorizedUsageIdentities = new Set<string>();
    const mappingAuthority = options.mappingAuthority;
    if (!mappingAuthority) {
      if (!e1604Exception) {
        const observation = emptyObservation();
        return {
          result: {
            status: "unproven_empty",
            reason: "verified_member_mapping_unavailable",
            ...echo,
            members: [],
            page: emptyPage(),
            evidence: {
              pagesRead: 1,
              duplicateRows: 0,
              projectionComplete: false,
              safeIssues: boundedIssues(new Set([...BASE_SAFE_ISSUES, "verified_member_mapping_unavailable"])),
            },
          },
          observation,
        };
      }
      unmappedRows = uniqueRecipeRows.size;
      memberIssues.add("verified_member_mapping_unavailable");
    }

    if (mappingAuthority) for (const row of uniqueRecipeRows.values()) {
      if (expired()) return {result: failed("unauthorized", "authorization_expired", echo)};
      let decision: TrustedRecipeMemberMappingDecision;
      try {
        decision = await mappingAuthority.resolve({
          binding: trustedBinding,
          context: {
            callerId: context.callerId,
            accountId: context.accountId,
            workspaceId: context.workspaceId,
            authorizationScope: context.authorizationScope,
            authorizationRevision: context.authorizationRevision,
            publication: context.publication,
            now: clock(),
          },
          authorization: activeAuthorization,
          row: {...row},
        }, readOptions.signal);
      } catch {
        if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? new Error("aborted");
        if (e1604Exception) {
          unmappedRows++;
          memberIssues.add("member_mapping_unavailable");
          continue;
        }
        return {result: failed("unavailable", "member_mapping_unavailable", echo)};
      }
      if (expired()) return {result: failed("unauthorized", "authorization_expired", echo)};
      const mapped = validateMappingDecision(decision, row, trustedBinding, context, activeAuthorization, clock(), e1604Exception);
      if (mapped.kind === "conflict") return {result: failed("conflict", mapped.reason, echo)};
      if (mapped.kind === "unavailable") {
        if (e1604Exception) {
          unmappedRows++;
          memberIssues.add("member_mapping_unavailable");
          continue;
        }
        return {result: failed("unavailable", "member_mapping_unavailable", echo)};
      }
      if (mapped.kind === "unauthorized") {
        unauthorizedRows++;
        unauthorizedUsageIdentities.add(recipeUsageIdentityKey(trustedBinding.source.paperId, row));
        continue;
      }
      if (mapped.kind === "missing_usage") {
        missingUsageRows++;
        memberIssues.add("paper_usage_key_missing");
        continue;
      }
      if (mapped.kind === "unmapped" || mapped.kind === "invalid") {
        unmappedRows++;
        continue;
      }
      if (mapped.kind !== "verified") continue;
      if (decision.state === "verified" && decision.authorization.expiresAt !== undefined)
        validUntil = Math.min(validUntil, decision.authorization.expiresAt);
      const priorVersion = datasetVersions.get(mapped.datasetId);
      if (priorVersion !== undefined && priorVersion !== mapped.datasetVersion) {
        return {result: failed("conflict", "dataset_version_conflict", echo)};
      }
      datasetVersions.set(mapped.datasetId, mapped.datasetVersion);
      const identityKey = memberIdentityKey(mapped.datasetId, mapped.datasetVersion);
      const usageOwner = usageOwners.get(mapped.paperUsageKey);
      if (usageOwner !== undefined && usageOwner !== identityKey) {
        return {result: failed("conflict", "paper_usage_identity_conflict", echo)};
      }
      usageOwners.set(mapped.paperUsageKey, identityKey);
      const fullKey = memberFullKey(mapped.datasetId, mapped.datasetVersion, mapped.paperUsageKey);
      const existing = members.get(fullKey);
      if (existing) {
        duplicateMemberRows++;
        if (mapped.projectionId !== undefined) {
          if (existing.projectionId === undefined) existing.projectionId = mapped.projectionId;
          else if (existing.projectionId !== mapped.projectionId) {
            delete existing.projectionId;
            memberIssues.add("projection_id_conflict");
          }
        }
        if (mapped.originalLocator !== undefined) {
          if (existing.originalLocator === undefined) existing.originalLocator = mapped.originalLocator;
          else if (!isDeepStrictEqual(existing.originalLocator, mapped.originalLocator)) {
            delete existing.originalLocator;
            memberIssues.add("original_locator_conflict");
          }
        }
        for (const issue of mapped.issues) memberIssues.add(issue);
        continue;
      }
      const member: QuestionMembershipMember = {
        datasetId: mapped.datasetId,
        datasetVersion: mapped.datasetVersion,
        ...(mapped.projectionId !== undefined ? {projectionId: mapped.projectionId} : {}),
        paperUsageKey: mapped.paperUsageKey,
        ...(mapped.originalLocator !== undefined ? {originalLocator: mapped.originalLocator} : {}),
      };
      members.set(fullKey, member);
      for (const issue of mapped.issues) memberIssues.add(issue);
      datasetIds.add(mapped.datasetId);
      datasetVersionValues.add(mapped.datasetVersion);
      datasetVersionUsages.set(identityKey, new Set());
      usageKeys.add(mapped.paperUsageKey);
    }
    if (expired()) return {result: failed("unauthorized", "authorization_expired", echo)};
    const paperListedMaterials = e1604Exception
      ? extractPaperListedMaterials(trustedBinding.source.paperId, receipt.rows, unauthorizedUsageIdentities)
      : [];
    const hasListedMaterials = paperListedMaterials.length > 0;
    for (const [key, member] of members) {
      const identityKey = memberIdentityKey(member.datasetId, member.datasetVersion);
      const set = datasetVersionUsages.get(identityKey) ?? new Set<string>();
      set.add(member.paperUsageKey);
      datasetVersionUsages.set(identityKey, set);
      void key;
    }
    const multiUsageDatasetVersionCount = [...datasetVersionUsages.values()].filter((set) => set.size > 1).length;
    const sortedMembers = [...members.values()].sort((a, b) =>
      a.datasetId < b.datasetId ? -1 : a.datasetId > b.datasetId ? 1 :
      a.datasetVersion < b.datasetVersion ? -1 : a.datasetVersion > b.datasetVersion ? 1 :
      a.paperUsageKey < b.paperUsageKey ? -1 : a.paperUsageKey > b.paperUsageKey ? 1 : 0);
    const authorizationFiltered = unauthorizedRows > 0;
    const safeIssues = new Set<string>(BASE_SAFE_ISSUES);
    if (!options.mappingAuthority) safeIssues.add("verified_member_mapping_unavailable");
    if (missingUsageRows > 0) safeIssues.add("paper_usage_key_missing");
    if (unmappedRows > 0) safeIssues.add("member_mapping_unmapped");
    for (const issue of memberIssues) safeIssues.add(issue);
    if (sortedMembers.length === 0) {
      const reason = authorizationFiltered ? "authorization_filtered" :
        missingUsageRows > 0 ? "verified_member_mapping_incomplete" :
        unmappedRows > 0 ? "verified_member_mapping_unavailable" :
        "authoritative_question_enumeration_unavailable";
      const status: QuestionMembershipStatus = "unproven_empty";
      const evidence: QuestionMembershipEvidence = {
        pagesRead: 1,
        duplicateRows: 0,
        projectionComplete: false,
        ...(authorizationFiltered ? {authorizationFiltered: true} : {}),
        safeIssues: boundedIssues(safeIssues),
      };
      const observation: RecipeObservation = authorizationFiltered
        ? {
            nonAuthoritative: true,
            tool: "search_recipes",
            receiptStatus: "ok",
            countsSuppressed: true,
            reason: "authorization_filtered",
            completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
            missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
          }
        : {
            ...emptyObservation(),
            verified: {
              memberCount: 0,
              distinctDatasetIdCount: 0,
              distinctDatasetVersionCount: 0,
              distinctDatasetIdVersionPairCount: 0,
              distinctPaperUsageKeyCount: 0,
              multiUsageDatasetVersionCount: 0,
              duplicateMemberRows: 0,
              missingUsageRows,
              unmappedRows,
            },
          };
      if (e1604Exception && hasListedMaterials) {
        const listedStatus: QuestionMembershipStatus = authorizationFiltered ? "filtered" : "partial";
        const listedReason = authorizationFiltered ? "authorization_filtered" : "paper_listed_materials_only";
        const listedObservation: RecipeObservation = {
          nonAuthoritative: true,
          tool: "search_recipes",
          receiptStatus: "ok",
          countsSuppressed: true,
          reason: listedReason,
          completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
          missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
        };
        return {
          result: {
            status: listedStatus,
            reason: listedReason,
            ...echo,
            members: [],
            page: emptyPage(),
            evidence,
            paperListedMaterials,
            ...(sourceRevisionState !== undefined ? {sourceRevisionState} : {}),
          },
          observation: listedObservation,
        };
      }
      return {
        result: {
          status,
          reason,
          ...echo,
          members: [],
          page: emptyPage(),
          evidence,
        },
        observation,
      };
    }
    const evidence: QuestionMembershipEvidence = {
      pagesRead: 1,
      duplicateRows: duplicateMemberRows,
      projectionComplete: false,
      ...(authorizationFiltered ? {authorizationFiltered: true} : {}),
      safeIssues: boundedIssues(safeIssues),
    };
    const observation: RecipeObservation = authorizationFiltered
      ? {
          nonAuthoritative: true,
          tool: "search_recipes",
          receiptStatus: "ok",
          countsSuppressed: true,
          reason: "authorization_filtered",
          completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
          missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
        }
      : {
          nonAuthoritative: true,
          tool: "search_recipes",
          receiptStatus: "ok",
          rawRecipeRowCount: receipt.rawRowCount,
          uniqueRecipeIdentityCount: uniqueRecipeRows.size,
          duplicateRecipeRows,
          fieldPresence: {...receipt.fieldPresence},
          verified: {
            memberCount: sortedMembers.length,
            distinctDatasetIdCount: datasetIds.size,
            distinctDatasetVersionCount: datasetVersionValues.size,
            distinctDatasetIdVersionPairCount: datasetVersions.size,
            distinctPaperUsageKeyCount: usageKeys.size,
            multiUsageDatasetVersionCount,
            duplicateMemberRows,
            missingUsageRows,
            unmappedRows,
          },
          completeness: {authoritativeTotal: null, terminalPage: false, complete: false, emptySetConfirmed: false},
          missingFields: ["authoritative_question_enumeration", "authoritative_total", "same_permission_same_version_terminal_page", "projection_mapping"],
        };
    return {
      result: {
        status: authorizationFiltered ? "filtered" : "partial",
        reason: authorizationFiltered ? "authorization_filtered" : "recipe_verified_subset_only",
        ...echo,
        members: sortedMembers,
        page: emptyPage(),
        evidence,
        ...(e1604Exception ? {
          paperListedMaterials,
          ...(sourceRevisionState !== undefined ? {sourceRevisionState} : {}),
        } : {}),
      },
      observation,
    };
  }

  async function readVerified(
    context: PaperQuestionMembersVerifiedContext,
    request: PaperQuestionMembersRequest,
    readOptions?: RecipeMembershipReadOptions,
  ): Promise<QuestionMembershipResult> {
    return (await readDetailedVerified(context, request, readOptions)).result;
  }

  return {readVerified, readDetailedVerified};
}
