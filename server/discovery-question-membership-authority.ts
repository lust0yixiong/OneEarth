import {isDeepStrictEqual} from "node:util";
import {
  normalizePaperQuestionScope,
  paperQuestionMembersKind,
  paperQuestionMembersPermission,
} from "./discovery-question-membership-contract";
import {
  parseCatalogue,
  parseRawSource,
  parseTrustedBinding,
  type RecipeActiveAuthorization,
  type RecipeAuthorizationAuthority,
  type RecipeAuthorizationDecision,
  type RecipeAuthorizationRequest,
  type RecipeBindingRequest,
  type TrustedPublicationBindingAuthority,
  type TrustedPublicationBindingDecision,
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

export interface PaperQuestionMembersAuthorizationSnapshot {
  callerId: string;
  accountId: string;
  workspaceId: string;
  accountStatus: "active" | "disabled";
  workspaceStatus: "active" | "archived";
  authorizationState: "active" | "revoked" | "expired" | "unauthorized";
  authorizationScope: unknown;
  authorizationRevision: string;
  permissions: string[];
  publication: {generation: string; revision: string};
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; paperId: string; rqId: string};
  catalogue: {generation: string; revision: string};
  bindingState: "active" | "version_expired" | "version_changed" | "not_allowed";
  expiresAt?: number;
}

export interface PaperQuestionMembersAuthorizationSource {
  /**
   * Server-side authoritative snapshot of the current account/workspace authorization,
   * explicit permission, revision/revocation/expiry and bound question version/publication.
   * Must not be derived from client JSON, loopback, browser reports, forwarded headers,
   * login-only state, observation bearer or web grants.
   */
  current(request: RecipeAuthorizationRequest, signal?: AbortSignal): Promise<unknown>;
}

function parseAuthorizationSnapshot(raw: unknown, allowUnknownRevision = false): PaperQuestionMembersAuthorizationSnapshot | undefined {
  if (!record(raw)) return;
  const required = [
    "callerId", "accountId", "workspaceId", "accountStatus", "workspaceStatus", "authorizationState",
    "authorizationScope", "authorizationRevision", "permissions", "publication", "questionKey",
    "questionVersion", "source", "catalogue", "bindingState",
  ];
  if (!exactKeys(raw, required, ["expiresAt"])) return;
  const callerId = prop(raw, "callerId");
  const accountId = prop(raw, "accountId");
  const workspaceId = prop(raw, "workspaceId");
  const accountStatus = prop(raw, "accountStatus");
  const workspaceStatus = prop(raw, "workspaceStatus");
  const authorizationState = prop(raw, "authorizationState");
  const scopeRead = prop(raw, "authorizationScope");
  const authorizationRevision = prop(raw, "authorizationRevision");
  const permissionsRead = prop(raw, "permissions");
  const publication = parseCatalogue(prop(raw, "publication").value);
  const questionKey = prop(raw, "questionKey");
  const questionVersion = prop(raw, "questionVersion");
  const source = parseRawSource(prop(raw, "source").value, allowUnknownRevision);
  const catalogue = parseCatalogue(prop(raw, "catalogue").value);
  const bindingState = prop(raw, "bindingState");
  const expiresRead = prop(raw, "expiresAt");
  if (!callerId.ok || !accountId.ok || !workspaceId.ok || !accountStatus.ok || !workspaceStatus.ok ||
      !authorizationState.ok || !scopeRead.ok || !authorizationRevision.ok || !permissionsRead.ok ||
      !questionKey.ok || !questionVersion.ok || !bindingState.ok || !expiresRead.ok ||
      !publication || !source || !catalogue) return;
  if (!text(callerId.value, 1000) ||
      typeof accountId.value !== "string" || !uuidPattern.test(accountId.value) ||
      typeof workspaceId.value !== "string" || !uuidPattern.test(workspaceId.value) ||
      !["active", "disabled"].includes(accountStatus.value as string) ||
      !["active", "archived"].includes(workspaceStatus.value as string) ||
      !["active", "revoked", "expired", "unauthorized"].includes(authorizationState.value as string) ||
      !text(authorizationRevision.value, 500) || !text(questionKey.value, 2500) || !text(questionVersion.value, 500) ||
      !["active", "version_expired", "version_changed", "not_allowed"].includes(bindingState.value as string)) return;
  const scope = normalizePaperQuestionScope(scopeRead.value);
  if (!scope.ok) return;
  if (!Array.isArray(permissionsRead.value) || permissionsRead.value.length > 100) return;
  const permissions: string[] = [];
  for (const permission of permissionsRead.value) {
    if (!text(permission, 200)) return;
    if (!permissions.includes(permission)) permissions.push(permission);
  }
  let expiresAt: number | undefined;
  if (expiresRead.value !== undefined) {
    if (typeof expiresRead.value !== "number" || !Number.isSafeInteger(expiresRead.value) || expiresRead.value < 0) return;
    expiresAt = expiresRead.value;
  }
  const questionKeyForSource = parseTrustedBinding({
    questionKey: questionKey.value,
    questionVersion: questionVersion.value,
    source,
    catalogue,
  }, allowUnknownRevision);
  if (!questionKeyForSource) return;
  return {
    callerId: callerId.value,
    accountId: accountId.value,
    workspaceId: workspaceId.value,
    accountStatus: accountStatus.value as "active" | "disabled",
    workspaceStatus: workspaceStatus.value as "active" | "archived",
    authorizationState: authorizationState.value as "active" | "revoked" | "expired" | "unauthorized",
    authorizationScope: scope.value,
    authorizationRevision: authorizationRevision.value,
    permissions,
    publication,
    questionKey: questionKeyForSource.questionKey,
    questionVersion: questionVersion.value,
    source,
    catalogue,
    bindingState: bindingState.value as "active" | "version_expired" | "version_changed" | "not_allowed",
    ...(expiresAt !== undefined ? {expiresAt} : {}),
  };
}

/**
 * Discovery-owned independent verifier for current server-side authorization data.
 * It validates exact caller/account/workspace/scope/revision/permission/expiry,
 * account/workspace status, publication and bound question version before any upstream call.
 */
export interface RecipeAuthorizationAuthorityOptions {
  /** Only the e1604 product assembly sets this; default strict requires string source.revision. */
  e1604SingleQuestionException?: boolean;
}

export function createAuthoritativeRecipeAuthorizationAuthority(
  source?: PaperQuestionMembersAuthorizationSource,
  options: RecipeAuthorizationAuthorityOptions = {},
): RecipeAuthorizationAuthority {
  return {
    async recheck(request: RecipeAuthorizationRequest, signal?: AbortSignal): Promise<RecipeAuthorizationDecision> {
      if (!record(request) ||
          request.operation !== paperQuestionMembersKind ||
          request.permission !== paperQuestionMembersPermission ||
          !text(request.callerId, 1000) ||
          typeof request.accountId !== "string" || !uuidPattern.test(request.accountId) ||
          typeof request.workspaceId !== "string" || !uuidPattern.test(request.workspaceId) ||
          !text(request.authorizationRevision, 500) || !text(request.questionKey, 2500) ||
          typeof request.now !== "number" || !Number.isSafeInteger(request.now) || request.now < 0) {
        return {state: "unauthorized"};
      }
      const scope = normalizePaperQuestionScope(request.authorizationScope);
      if (!scope.ok) return {state: "unauthorized"};
      const publication = parseCatalogue(request.publication);
      if (!publication) return {state: "unauthorized"};
      if (!source) return {state: "unavailable"};

      let raw: unknown;
      try {
        raw = await source.current({
          callerId: request.callerId,
          accountId: request.accountId,
          workspaceId: request.workspaceId,
          authorizationScope: scope.value,
          authorizationRevision: request.authorizationRevision,
          publication: {...publication},
          questionKey: request.questionKey,
          operation: paperQuestionMembersKind,
          permission: paperQuestionMembersPermission,
          now: request.now,
        }, signal);
      } catch {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        return {state: "unavailable"};
      }
      const snapshot = parseAuthorizationSnapshot(raw, options.e1604SingleQuestionException === true);
      if (!snapshot) return {state: "unavailable"};
      if (snapshot.callerId !== request.callerId || snapshot.accountId !== request.accountId ||
          snapshot.workspaceId !== request.workspaceId || snapshot.questionKey !== request.questionKey) {
        return {state: "unauthorized"};
      }
      if (snapshot.accountStatus !== "active" || snapshot.workspaceStatus !== "active") {
        return {state: "unauthorized"};
      }
      if (snapshot.authorizationState === "revoked") return {state: "revoked"};
      if (snapshot.authorizationState === "expired") return {state: "expired"};
      if (snapshot.authorizationState === "unauthorized") return {state: "unauthorized"};
      if (snapshot.expiresAt !== undefined && request.now >= snapshot.expiresAt) return {state: "expired"};
      if (!snapshot.permissions.includes(paperQuestionMembersPermission)) return {state: "unauthorized"};
      if (!isDeepStrictEqual(snapshot.authorizationScope, scope.value)) return {state: "scope_changed"};
      if (snapshot.authorizationRevision !== request.authorizationRevision) return {state: "revoked"};
      if (!isDeepStrictEqual(snapshot.publication, publication) ||
          !isDeepStrictEqual(snapshot.catalogue, snapshot.publication)) {
        return {state: "publication_changed"};
      }
      if (snapshot.bindingState === "version_expired") return {state: "version_expired"};
      if (snapshot.bindingState === "version_changed") return {state: "version_changed"};
      if (snapshot.bindingState === "not_allowed") return {state: "not_allowed"};

      const authorization: RecipeActiveAuthorization = {
        callerId: snapshot.callerId,
        accountId: snapshot.accountId,
        workspaceId: snapshot.workspaceId,
        authorizationScope: snapshot.authorizationScope,
        authorizationRevision: snapshot.authorizationRevision,
        permissions: snapshot.permissions,
        publication: snapshot.publication,
        questionKey: snapshot.questionKey,
        questionVersion: snapshot.questionVersion,
        source: snapshot.source,
        catalogue: snapshot.catalogue,
        ...(snapshot.expiresAt !== undefined ? {expiresAt: snapshot.expiresAt} : {}),
      };
      return {state: "active", authorization};
    },
  };
}

export interface PaperQuestionMembersBindingSource {
  /**
   * Must return only the single project-approved formal publication binding and its
   * official version state. No title/prototype/synthetic fallback or search is permitted.
   */
  current(request: RecipeBindingRequest, signal?: AbortSignal): Promise<unknown>;
}

const bindingStates = new Set([
  "revoked", "expired", "unauthorized", "scope_changed", "not_allowed",
  "version_expired", "version_changed", "publication_changed", "unavailable",
]);

/**
 * Discovery-owned validator for a single formally approved question binding.
 * Without an injected formal source the authority is closed and never triggers a read.
 */
export interface PublicationBindingAuthorityOptions {
  /** Only the e1604 product assembly sets this; default strict requires string source.revision. */
  e1604SingleQuestionException?: boolean;
}

export function createApprovedSingleQuestionBindingAuthority(
  source?: PaperQuestionMembersBindingSource,
  options: PublicationBindingAuthorityOptions = {},
): TrustedPublicationBindingAuthority {
  return {
    async current(request: RecipeBindingRequest, signal?: AbortSignal): Promise<TrustedPublicationBindingDecision> {
      if (!record(request) || !text(request.questionKey, 2500) || !text(request.questionVersion, 500)) {
        return {state: "unavailable"};
      }
      const allowUnknownRevision = options.e1604SingleQuestionException === true;
      const sourceIdentity = parseRawSource(request.source, allowUnknownRevision);
      const publication = parseCatalogue(request.publication);
      if (!sourceIdentity || !publication) return {state: "unavailable"};
      if (!source) return {state: "unavailable"};
      let raw: unknown;
      try {
        raw = await source.current({
          questionKey: request.questionKey,
          questionVersion: request.questionVersion,
          source: {...sourceIdentity},
          accountId: request.accountId,
          workspaceId: request.workspaceId,
          authorizationScope: request.authorizationScope,
          authorizationRevision: request.authorizationRevision,
          publication: {...publication},
          now: request.now,
        }, signal);
      } catch {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        return {state: "unavailable"};
      }
      if (!record(raw) || typeof raw.state !== "string") return {state: "unavailable"};
      if (raw.state === "active") {
        if (!exactKeys(raw, ["state", "binding"])) return {state: "unavailable"};
        const binding = parseTrustedBinding(prop(raw, "binding").value, allowUnknownRevision);
        if (!binding) return {state: "unavailable"};
        if (binding.questionKey !== request.questionKey) return {state: "not_allowed"};
        if (binding.questionVersion !== request.questionVersion) return {state: "version_expired"};
        if (!isDeepStrictEqual(binding.source, sourceIdentity)) return {state: "version_changed"};
        if (!isDeepStrictEqual(binding.catalogue, publication)) return {state: "publication_changed"};
        return {state: "active", binding};
      }
      if (!bindingStates.has(raw.state)) return {state: "unavailable"};
      return {state: raw.state as Exclude<TrustedPublicationBindingDecision["state"], "active">};
    },
  };
}
