import {isDeepStrictEqual} from "node:util";
import {normalizePaperQuestionScope, paperQuestionMembersPermission} from "./discovery-question-membership-contract";
import {
  parseCatalogue,
  parseTrustedBinding,
  type RecipeMemberMappingRequest,
  type RecipeMemberReceiptRow,
  type TrustedRecipeBinding,
  type TrustedRecipeMemberMappingAuthority,
  type TrustedRecipeMemberMappingDecision,
} from "./discovery-question-membership-recipes";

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
  return !!keys && required.every((key) => keys.includes(key)) && keys.every((key) => required.includes(key) || optional.includes(key));
};

export interface PaperQuestionMembersMappingRecipe {
  dataset_id: string;
  ds_key: string;
  identity_kind: string;
}

export interface PaperQuestionMembersMappingQuery {
  recipe: PaperQuestionMembersMappingRecipe;
  binding: TrustedRecipeBinding;
  callerId: string;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  permissions: string[];
  publication: {generation: string; revision: string};
  now: number;
}

export type PaperQuestionMembersMappingSourceResult =
  | {state: "records"; records: unknown[]}
  | {state: "absent" | "unauthorized" | "version_mismatch" | "unavailable"};

export interface PaperQuestionMembersMappingSource {
  /**
   * Returns authoritative same-account/same-workspace/same-question-version mapping
   * candidates for one exact recipe identity. It must not infer mappings from titles,
   * catalogue revisions, counts, prototype parameters or synthetic data.
   */
  lookup(query: PaperQuestionMembersMappingQuery, signal?: AbortSignal): Promise<unknown>;
}

type ParsedRecordResult =
  | {kind: "verified"; decision: TrustedRecipeMemberMappingDecision}
  | {kind: "invalid" | "unauthorized" | "version_mismatch" | "missing_usage" | "conflict"};

function parseRecord(raw: unknown, query: PaperQuestionMembersMappingQuery, allowUnknownRevision = false): ParsedRecordResult {
  if (!record(raw)) return {kind: "invalid"};
  if (!exactKeys(raw, ["recipe", "binding", "authorization", "datasetId", "datasetVersion", "paperUsageKey"],
    ["projectionId", "originalLocator"])) return {kind: "invalid"};

  const recipeRead = prop(raw, "recipe");
  if (!recipeRead.ok || !record(recipeRead.value) ||
      !exactKeys(recipeRead.value, ["dataset_id", "ds_key", "identity_kind"])) return {kind: "invalid"};
  const datasetIdInPaper = prop(recipeRead.value, "dataset_id");
  const dsKey = prop(recipeRead.value, "ds_key");
  const identityKind = prop(recipeRead.value, "identity_kind");
  if (!datasetIdInPaper.ok || !dsKey.ok || !identityKind.ok ||
      datasetIdInPaper.value !== query.recipe.dataset_id ||
      dsKey.value !== query.recipe.ds_key ||
      identityKind.value !== query.recipe.identity_kind) {
    return {kind: "conflict"};
  }

  const binding = parseTrustedBinding(prop(raw, "binding").value, allowUnknownRevision);
  if (!binding) return {kind: "invalid"};
  if (!isDeepStrictEqual(binding, query.binding)) return {kind: "version_mismatch"};

  const authRead = prop(raw, "authorization");
  if (!authRead.ok || !record(authRead.value) ||
      !exactKeys(authRead.value, [
        "callerId", "accountId", "workspaceId", "authorizationScope",
        "authorizationRevision", "permissions", "publication",
      ], ["expiresAt"])) return {kind: "unauthorized"};
  const callerId = prop(authRead.value, "callerId");
  const accountId = prop(authRead.value, "accountId");
  const workspaceId = prop(authRead.value, "workspaceId");
  const scopeRead = prop(authRead.value, "authorizationScope");
  const authRevision = prop(authRead.value, "authorizationRevision");
  const permissionsRead = prop(authRead.value, "permissions");
  const publicationRead = prop(authRead.value, "publication");
  const expiresRead = prop(authRead.value, "expiresAt");
  if (!callerId.ok || !accountId.ok || !workspaceId.ok || !scopeRead.ok || !authRevision.ok ||
      !permissionsRead.ok || !publicationRead.ok || !expiresRead.ok) return {kind: "unauthorized"};
  if (!text(callerId.value, 1000) || typeof accountId.value !== "string" || !uuidPattern.test(accountId.value) ||
      typeof workspaceId.value !== "string" || !uuidPattern.test(workspaceId.value) ||
      !text(authRevision.value, 500)) return {kind: "unauthorized"};
  const scope = normalizePaperQuestionScope(scopeRead.value);
  const publication = parseCatalogue(publicationRead.value);
  if (!scope.ok || !publication) return {kind: "unauthorized"};
  if (callerId.value !== query.callerId || accountId.value !== query.accountId ||
      workspaceId.value !== query.workspaceId || authRevision.value !== query.authorizationRevision) {
    return {kind: "unauthorized"};
  }
  if (!isDeepStrictEqual(scope.value, query.authorizationScope) ||
      !isDeepStrictEqual(publication, query.publication)) {
    return {kind: "version_mismatch"};
  }
  if (!Array.isArray(permissionsRead.value) || permissionsRead.value.length === 0 || permissionsRead.value.length > 100) {
    return {kind: "unauthorized"};
  }
  const permissions: string[] = [];
  for (const permission of permissionsRead.value) {
    if (!text(permission, 200)) return {kind: "unauthorized"};
    if (!permissions.includes(permission)) permissions.push(permission);
  }
  if (!permissions.includes(paperQuestionMembersPermission)) return {kind: "unauthorized"};
  let expiresAt: number | undefined;
  if (expiresRead.value !== undefined) {
    if (typeof expiresRead.value !== "number" || !Number.isSafeInteger(expiresRead.value) || expiresRead.value < 0) {
      return {kind: "unauthorized"};
    }
    if (query.now >= expiresRead.value) return {kind: "unauthorized"};
    expiresAt = expiresRead.value;
  }

  const usageRead = prop(raw, "paperUsageKey");
  if (!usageRead.ok) return {kind: "invalid"};
  if (usageRead.value === undefined || usageRead.value === null || usageRead.value === "") return {kind: "missing_usage"};
  if (!text(usageRead.value, 1000)) return {kind: "invalid"};
  const datasetIdRead = prop(raw, "datasetId");
  const datasetVersionRead = prop(raw, "datasetVersion");
  if (!datasetIdRead.ok || !datasetVersionRead.ok) return {kind: "invalid"};
  if (datasetIdRead.value === undefined || datasetIdRead.value === null || datasetIdRead.value === "" ||
      datasetVersionRead.value === undefined || datasetVersionRead.value === null || datasetVersionRead.value === "") {
    return {kind: "invalid"};
  }
  if (!text(datasetIdRead.value, 1000) || !text(datasetVersionRead.value, 500)) return {kind: "invalid"};

  let projectionId: string | undefined;
  const projectionRead = prop(raw, "projectionId");
  if (projectionRead.ok && text(projectionRead.value, 500)) projectionId = projectionRead.value;
  let originalLocator: unknown;
  const locatorRead = prop(raw, "originalLocator");
  if (locatorRead.ok && locatorRead.value !== undefined && locatorRead.value !== null) {
    originalLocator = locatorRead.value;
  }

  return {
    kind: "verified",
    decision: {
      state: "verified",
      recipe: {
        dataset_id: datasetIdInPaper.value as string,
        ds_key: dsKey.value as string,
        identity_kind: identityKind.value as string,
      },
      datasetId: datasetIdRead.value,
      datasetVersion: datasetVersionRead.value,
      paperUsageKey: usageRead.value,
      questionKey: binding.questionKey,
      questionVersion: binding.questionVersion,
      source: {...binding.source},
      catalogue: {...binding.catalogue},
      authorization: {
        callerId: callerId.value,
        accountId: accountId.value,
        workspaceId: workspaceId.value,
        authorizationScope: scope.value,
        authorizationRevision: authRevision.value,
        permissions,
        publication,
        ...(expiresAt !== undefined ? {expiresAt} : {}),
      },
      ...(projectionId !== undefined ? {projectionId} : {}),
      ...(originalLocator !== undefined ? {originalLocator} : {}),
    },
  };
}

function rowIdentity(row: RecipeMemberReceiptRow): PaperQuestionMembersMappingRecipe {
  return {dataset_id: row.dataset_id, ds_key: row.ds_key, identity_kind: row.identity_kind};
}

/**
 * Discovery-owned authoritative member mapping verifier. It enforces exact same caller,
 * account/workspace, authorization scope/revision/permission, question version, source
 * revision and catalogue generation/revision, and fails closed on malformed or conflicting
 * mapping candidates.
 */
export interface RecipeMemberMappingAuthorityOptions {
  /** Only the e1604 product assembly sets this; default strict requires string source.revision. */
  e1604SingleQuestionException?: boolean;
}

export function createAuthoritativeRecipeMemberMappingAuthority(
  source?: PaperQuestionMembersMappingSource,
  options: RecipeMemberMappingAuthorityOptions = {},
): TrustedRecipeMemberMappingAuthority {
  return {
    async resolve(request: RecipeMemberMappingRequest, signal?: AbortSignal): Promise<TrustedRecipeMemberMappingDecision> {
      if (!record(request) || !record(request.context) || !record(request.authorization) || !record(request.row)) {
        return {state: "invalid"};
      }
      const context = request.context;
      const authorization = request.authorization;
      const row = request.row;
      if (!text(context.callerId, 1000) ||
          typeof context.accountId !== "string" || !uuidPattern.test(context.accountId) ||
          typeof context.workspaceId !== "string" || !uuidPattern.test(context.workspaceId) ||
          !text(context.authorizationRevision, 500) ||
          typeof context.now !== "number" || !Number.isSafeInteger(context.now) || context.now < 0) {
        return {state: "invalid"};
      }
      const scope = normalizePaperQuestionScope(context.authorizationScope);
      const publication = parseCatalogue(context.publication);
      if (!scope.ok || !publication) return {state: "invalid"};
      if (!text(authorization.callerId, 1000) || authorization.callerId !== context.callerId ||
          authorization.accountId !== context.accountId || authorization.workspaceId !== context.workspaceId ||
          authorization.authorizationRevision !== context.authorizationRevision ||
          !Array.isArray(authorization.permissions) || !authorization.permissions.includes(paperQuestionMembersPermission) ||
          !isDeepStrictEqual(authorization.authorizationScope, scope.value) ||
          !isDeepStrictEqual(authorization.publication, publication)) {
        return {state: "unauthorized"};
      }
      if (authorization.expiresAt !== undefined && context.now >= authorization.expiresAt) return {state: "unauthorized"};
      if (!text(row.dataset_id, 1000) || !text(row.ds_key, 1000) || !text(row.identity_kind, 200)) {
        return {state: "invalid"};
      }
      const allowUnknownRevision = options.e1604SingleQuestionException === true;
      const binding = parseTrustedBinding(request.binding, allowUnknownRevision);
      if (!binding) return {state: "version_mismatch"};
      if (!source) return {state: "unavailable"};

      const query: PaperQuestionMembersMappingQuery = {
        recipe: rowIdentity(row),
        binding,
        callerId: context.callerId,
        accountId: context.accountId,
        workspaceId: context.workspaceId,
        authorizationScope: scope.value,
        authorizationRevision: context.authorizationRevision,
        permissions: [...authorization.permissions],
        publication: {...publication},
        now: context.now,
      };
      let raw: unknown;
      try {
        raw = await source.lookup(query, signal);
      } catch {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        return {state: "unavailable"};
      }
      if (!record(raw) || typeof raw.state !== "string") return {state: "unavailable"};
      if (raw.state === "absent") return {state: "unmapped"};
      if (raw.state === "unauthorized") return {state: "unauthorized"};
      if (raw.state === "version_mismatch") return {state: "version_mismatch"};
      if (raw.state === "unavailable") return {state: "unavailable"};
      if (raw.state !== "records" || !exactKeys(raw, ["state", "records"])) return {state: "unavailable"};
      const recordsRead = prop(raw, "records");
      if (!recordsRead.ok || !Array.isArray(recordsRead.value) || recordsRead.value.length > 1000) {
        return {state: "unavailable"};
      }
      let resolved: TrustedRecipeMemberMappingDecision | undefined;
      for (const rawRecord of recordsRead.value) {
        const parsed = parseRecord(rawRecord, query, allowUnknownRevision);
        if (parsed.kind === "conflict") return {state: "conflict"};
        if (parsed.kind === "version_mismatch") return {state: "version_mismatch"};
        if (parsed.kind === "unauthorized") return {state: "unauthorized"};
        if (parsed.kind === "missing_usage") return {state: "missing_usage"};
        if (parsed.kind === "invalid") return {state: "invalid"};
        if (parsed.kind !== "verified") continue;
        if (resolved) {
          if (!isDeepStrictEqual(resolved, parsed.decision)) return {state: "conflict"};
        } else {
          resolved = parsed.decision;
        }
      }
      if (!resolved) return {state: "unmapped"};
      return resolved;
    },
  };
}
