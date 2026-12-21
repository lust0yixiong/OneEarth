import { createHash } from "node:crypto";
import path from "node:path";
import type { RequestHandler, Response } from "express";
import { accountRequest, sameAccount } from "./account-ownership";
import type { AccountPrincipal } from "../src/domain/account-session";
import type { AccountStore } from "./account-store";
import { workspacePrincipal } from "./workspace-key";
import {
  chatHomePublicationStore,
  type ChatHomeAuthorizationScope,
  type ChatHomePublishedItem,
  type ChatHomePublisherAuthority,
  type ChatHomePublisherClaim,
  type ChatHomeQuestionSource,
  type ChatHomeTrustedOperationContext,
} from "./chat-home-publication";
import {
  chatHomeInProcessDiscoveryClient,
  type ChatHomeCallerAuthority,
  type ChatHomeDiscoveryClient,
} from "./chat-home-materials";
import type { ChatHomeWorkspaceProviders } from "./workspace-files";
import {
  paperQuestionMembersKind,
  paperQuestionMembersPermission,
  type PaperQuestionMembersTrustedCallerAuthority,
  type PaperQuestionMembersVerifiedContext,
} from "./discovery-question-membership-contract";
import {
  type PaperQuestionMembersAuthorizationSource,
  type PaperQuestionMembersBindingSource,
} from "./discovery-question-membership-authority";
import {
  type PaperQuestionMembersMappingSource,
} from "./discovery-question-membership-mapping";
import {
  questionMembershipProductPolicy,
  validateProductCatalogueHead,
} from "./discovery-question-membership-policy";
import { questionKeyFor } from "./discovery-question-membership";
import { createProductQuestionMembershipAssembly } from "./discovery-question-membership-product";
import { discoveryPaperProjection, type ProjectionQuery } from "./spatial-paper-sync";
import { chatHomeE1604CatalogueHeaderSourceFromProjection } from "./chat-home-e1604-sources";

/**
 * Server-side product policy for the single e1604 isolated real integration.
 * This policy version is product policy only; it is never an upstream source
 * or catalogue revision, and it never substitutes for a formal binding record.
 */
export const chatHomeE1604Policy = {
  productPolicyVersion: questionMembershipProductPolicy.policyVersion,
  productQuestionVersion: questionMembershipProductPolicy.policyVersion,
  authorizationRevision: questionMembershipProductPolicy.policyVersion,
  /** Server-side canonical product source binding; never client-supplied or title/DOI-derived. */
  sourceNamespace: "earthnano",
  paperId: questionMembershipProductPolicy.question.paperId,
  rqId: questionMembershipProductPolicy.question.rqId,
  /** Exact stable key derived from namespace + paperId + rqId. */
  questionKey: "question.v1:earthnano:6e87e949-a801-4bc6-af3b-6667e9728a71:RQ1",
  title: questionMembershipProductPolicy.question.question,
  publisher: { namespace: "oneearth-workbench", id: "chat-home-e1604", revision: "e1604" } satisfies ChatHomePublisherClaim,
  discoveryPermissions: [paperQuestionMembersPermission],
  runtimeReadOperations: ["chat-home.trusted-card.read", "chat-home.question.materials"] as const,
  /**
   * Display-only product grid default. Static source of the product default H3
   * level 2: src/shell/HomeGrid.tsx:19, src/globe/renderer.ts:216,
   * src/shell/atlas-coverage.ts:7, src/components/AnswerBody.tsx:13 and
   * src/data/evidence/initial-grid.mjs (global overview level 2). This value is
   * never sent to discovery or used as membership/version evidence.
   */
  grid: { scheme: "h3" as const, level: 2 },
} as const;

export interface ChatHomeE1604Owner {
  accountId: string;
  workspaceId: string;
  /** Optional server-side policy end; checked on every decision. */
  expiresAt?: number;
}

/**
 * Formal single-question source binding. Every field must come from the
 * authoritative publication/binding source; title and product policy version
 * are not accepted as substitutes for source or catalogue revisions.
 */
export interface ChatHomeE1604Binding {
  questionKey: string;
  questionVersion: string;
  /** null means genuinely unknown until verified in the unique real response; never a placeholder. */
  upstreamQuestionVersion: string | null;
  source: { namespace: string; revision: string | null; paperId: string; rqId: string };
  /** Independently checked current product catalogue header; never the upstream source revision. */
  catalogue: { generation: string; revision: string };
  grid: { scheme: "h3" | "s2"; level: number };
}

export interface ChatHomeE1604CatalogueHeaderSource {
  /** Read-only current product catalogue head supplied by the authorized server context; runtime never queries ECS/DB. */
  current(signal?: AbortSignal): Promise<unknown>;
}

export interface ChatHomeE1604WiringOptions {
  owner?: ChatHomeE1604Owner;
  /** Read-only head provider; preferred over catalogueProjection when both are supplied. */
  catalogueHeaderSource?: ChatHomeE1604CatalogueHeaderSource;
  /** Existing read-only A2A projection query, e.g. discoveryPaperProjection() from ONEEARTH_DISCOVERY_URL. */
  catalogueProjection?: ProjectionQuery;
  authorizationSource?: PaperQuestionMembersAuthorizationSource;
  bindingSource?: PaperQuestionMembersBindingSource;
  mappingSource?: PaperQuestionMembersMappingSource;
  now?: () => number;
}

export interface ChatHomeE1604Wiring {
  providers: ChatHomeWorkspaceProviders;
  /** Server-internal revocation; no public route is added. */
  revoke(): void;
  readonly revoked: () => boolean;
  /** Trusted card production from the formal binding source; false when inputs are missing. */
  ensureTrustedCardPublished(): Promise<boolean>;
}

const controlCharacters = /[\x00-\x1f\x7f]/u;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max &&
  value === value.trim() && !controlCharacters.test(value);
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function isApprovedQuestionIdentity(input: {
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; paperId?: string; rqId?: string};
}): boolean {
  if (input.questionVersion !== chatHomeE1604Policy.productQuestionVersion) return false;
  if (input.source.namespace !== chatHomeE1604Policy.sourceNamespace) return false;
  if (input.source.paperId !== chatHomeE1604Policy.paperId ||
      input.source.rqId !== chatHomeE1604Policy.rqId) return false;
  if (input.questionKey !== chatHomeE1604Policy.questionKey) return false;
  const derived = questionKeyFor({
    namespace: input.source.namespace,
    paperId: input.source.paperId,
    rqId: input.source.rqId,
  });
  return !!derived && derived === input.questionKey;
}

function isE1604ReferenceItem(item: ChatHomePublishedItem): boolean {
  if (item.verification !== "paper_relation_only") return false;
  if (item.source.revision !== null && !text(item.source.revision, 500)) return false;
  return isApprovedQuestionIdentity(item);
}

function configuredOwner(): ChatHomeE1604Owner | undefined {
  const accountId = process.env.ONEEARTH_CHAT_HOME_OWNER_ACCOUNT_ID?.trim();
  const workspaceId = process.env.ONEEARTH_CHAT_HOME_OWNER_WORKSPACE_ID?.trim();
  if (!accountId || !workspaceId || !text(accountId, 500) || !text(workspaceId, 500)) return;
  const expiresRaw = process.env.ONEEARTH_CHAT_HOME_OWNER_EXPIRES_AT?.trim();
  let expiresAt: number | undefined;
  if (expiresRaw) {
    if (!/^\d{1,16}$/u.test(expiresRaw)) return;
    expiresAt = Number(expiresRaw);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) return;
  }
  return { accountId, workspaceId, ...(expiresAt !== undefined ? { expiresAt } : {}) };
}

function sameUpstreamRevision(value: unknown, expected: string | null): boolean {
  if (expected === null) return value === null || value === undefined || value === "";
  return value === expected;
}

function sourceMatches(value: unknown, binding: ChatHomeE1604Binding): boolean {
  const raw = record(value);
  if (!raw) return false;
  return raw.namespace === binding.source.namespace &&
    sameUpstreamRevision(raw.revision, binding.source.revision) &&
    raw.paperId === binding.source.paperId && raw.rqId === binding.source.rqId;
}

function parseOptionalUpstreamRevision(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  return text(value, 500) ? { ok: true, value } : { ok: false };
}

function parseProductQuestionVersion(value: unknown): { ok: true; value: string } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: chatHomeE1604Policy.productQuestionVersion };
  if (!text(value, 500) || value !== chatHomeE1604Policy.productQuestionVersion) return { ok: false };
  return { ok: true, value };
}

function validBinding(value: unknown): ChatHomeE1604Binding | undefined {
  const raw = record(value);
  if (!raw || !text(raw.questionKey, 2500)) return;
  const rawSource = record(raw.source);
  const rawCatalogue = record(raw.catalogue);
  const rawGrid = record(raw.grid);
  if (!rawSource || !rawCatalogue || !rawGrid) return;
  if (!text(rawSource.namespace, 500) || !text(rawSource.paperId, 500) || !text(rawSource.rqId, 500)) return;
  if (rawSource.namespace !== chatHomeE1604Policy.sourceNamespace) return;
  if (rawSource.paperId !== chatHomeE1604Policy.paperId || rawSource.rqId !== chatHomeE1604Policy.rqId) return;
  const sourceRevision = parseOptionalUpstreamRevision(rawSource.revision);
  if (!sourceRevision.ok) return;
  const questionVersion = parseProductQuestionVersion(raw.questionVersion);
  if (!questionVersion.ok) return;
  const upstreamQuestionVersion = parseOptionalUpstreamRevision(raw.upstreamQuestionVersion);
  if (!upstreamQuestionVersion.ok) return;
  if (!text(rawCatalogue.generation, 500) || !text(rawCatalogue.revision, 500)) return;
  const scheme = rawGrid.scheme === "h3" || rawGrid.scheme === "s2" ? rawGrid.scheme : undefined;
  if (!scheme || typeof rawGrid.level !== "number" || !Number.isSafeInteger(rawGrid.level)) return;
  if (scheme === "h3" ? rawGrid.level < 2 || rawGrid.level > 7 : ![5, 6, 8, 9, 11, 12].includes(rawGrid.level)) return;
  const derived = questionKeyFor({
    namespace: rawSource.namespace,
    paperId: rawSource.paperId,
    rqId: rawSource.rqId,
  });
  if (!derived || derived !== raw.questionKey) return;
  const binding: ChatHomeE1604Binding = {
    questionKey: raw.questionKey,
    questionVersion: questionVersion.value,
    upstreamQuestionVersion: upstreamQuestionVersion.value,
    source: {
      namespace: rawSource.namespace,
      revision: sourceRevision.value,
      paperId: rawSource.paperId,
      rqId: rawSource.rqId,
    },
    catalogue: { generation: rawCatalogue.generation, revision: rawCatalogue.revision },
    grid: { scheme, level: rawGrid.level },
  };
  if (!isApprovedQuestionIdentity(binding)) return;
  return binding;
}

function publisherMatches(candidate: ChatHomePublisherClaim): boolean {
  return candidate.namespace === chatHomeE1604Policy.publisher.namespace &&
    candidate.id === chatHomeE1604Policy.publisher.id &&
    candidate.revision === chatHomeE1604Policy.publisher.revision;
}

function scopeMatchesOwner(owner: ChatHomeE1604Owner | undefined, scope: ChatHomeAuthorizationScope): boolean {
  return !!owner && scope.accountId === owner.accountId && scope.workspaceId === owner.workspaceId;
}

function operationMatchesBinding(
  context: Pick<ChatHomeTrustedOperationContext, "questionKey" | "questionVersion" | "source" | "catalogue">,
  binding: ChatHomeE1604Binding,
): boolean {
  return context.questionKey === binding.questionKey &&
    context.questionVersion === binding.questionVersion &&
    context.source.namespace === binding.source.namespace &&
    sameUpstreamRevision(context.source.revision, binding.source.revision) &&
    context.source.paperId === binding.source.paperId &&
    context.source.rqId === binding.source.rqId &&
    context.catalogue.generation === binding.catalogue.generation &&
    context.catalogue.revision === binding.catalogue.revision;
}

export function createChatHomeE1604Wiring(
  account: { store?: AccountStore },
  stateDir: string,
  options: ChatHomeE1604WiringOptions = {},
): ChatHomeE1604Wiring {
  const now = options.now ?? Date.now;
  const owner = options.owner ?? configuredOwner();
  const policyState = { revoked: false };
  const catalogueHeaderSource = options.catalogueHeaderSource
    ?? chatHomeE1604CatalogueHeaderSourceFromProjection(options.catalogueProjection ?? discoveryPaperProjection());

  function active(): boolean {
    if (policyState.revoked) return false;
    if (owner?.expiresAt !== undefined && now() >= owner.expiresAt) return false;
    return true;
  }

  async function currentBinding(signal?: AbortSignal): Promise<ChatHomeE1604Binding | undefined> {
    if (signal?.aborted) return;
    try {
      const header = await catalogueHeaderSource.current(signal);
      const rawHeader = record(header);
      if (!rawHeader || typeof rawHeader.generation !== "string" || typeof rawHeader.revision !== "string") return;
      const catalogue = { generation: rawHeader.generation, revision: rawHeader.revision };
      // Strict independent head check: allowed head keys only, operation=head
      // when present, non-empty generation/revision. It never substitutes
      // source.revision, questionVersion or policyVersion for the catalogue.
      if (!validateProductCatalogueHead(header, catalogue)) return;
      return validBinding({
        questionKey: chatHomeE1604Policy.questionKey,
        questionVersion: chatHomeE1604Policy.productQuestionVersion,
        upstreamQuestionVersion: null,
        source: {
          namespace: chatHomeE1604Policy.sourceNamespace,
          revision: null,
          paperId: chatHomeE1604Policy.paperId,
          rqId: chatHomeE1604Policy.rqId,
        },
        catalogue,
        grid: {
          scheme: chatHomeE1604Policy.grid.scheme,
          level: chatHomeE1604Policy.grid.level,
        },
      });
    } catch {
      return;
    }
  }

  /** Read-only confirmation of the current account/workspace/session rows. No writes or migration. */
  async function currentAccountState(accountId: string, workspaceId: string, signal?: AbortSignal) {
    if (!account.store || signal?.aborted) return;
    const requestStore = accountRequest.getStore();
    if (!requestStore?.sessionHash) return;
    try {
      const { rows } = await account.store.pool.query<{
        account_enabled: boolean;
        workspace_id: string | null;
        session_present: boolean;
        session_revoked_at: string | number | null;
        session_expires_at: string | number | null;
        session_active_until: string | number | null;
      }>(`SELECT a.enabled AS account_enabled, w.id AS workspace_id,
          (s.hash IS NOT NULL) AS session_present,
          s.revoked_at AS session_revoked_at, s.expires_at AS session_expires_at,
          s.active_until AS session_active_until
        FROM account_accounts a
        LEFT JOIN account_workspaces w ON w.account_id=a.id AND w.id=$3
        LEFT JOIN account_sessions s ON s.hash=$1 AND s.account_id=a.id
        WHERE a.id=$2`, [requestStore.sessionHash, accountId, workspaceId]);
      if (signal?.aborted) return;
      const row = rows[0];
      if (!row) return;
      const expiresAt = row.session_expires_at === null ? undefined : Number(row.session_expires_at);
      const activeUntil = row.session_active_until === null ? undefined : Number(row.session_active_until);
      if ((expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || expiresAt < 0)) ||
          (activeUntil !== undefined && (!Number.isSafeInteger(activeUntil) || activeUntil < 0))) return;
      return {
        accountStatus: row.account_enabled === true ? "active" as const : "disabled" as const,
        workspacePresent: row.workspace_id === workspaceId,
        sessionPresent: row.session_present === true,
        sessionRevoked: row.session_revoked_at !== null,
        ...(expiresAt !== undefined ? { expiresAt } : {}),
        ...(activeUntil !== undefined ? { activeUntil } : {}),
      };
    } catch {
      return;
    }
  }

  async function verifyCurrentSession(scope: ChatHomeAuthorizationScope, signal?: AbortSignal): Promise<AccountPrincipal | undefined> {
    if (!account.store || signal?.aborted) return;
    const store = accountRequest.getStore();
    const session = store?.chatHomeSession;
    if (!store || !session || !session.isActive()) return;
    if (store.principal.accountId !== scope.accountId || store.principal.workspaceId !== scope.workspaceId) return;
    try {
      const current = await session.verifyCurrentSession();
      if (!current || !sameAccount(current, store.principal) || signal?.aborted) return;
      return current;
    } catch {
      return;
    }
  }

  const publisherAuthority: ChatHomePublisherAuthority = {
    authorize(candidate, scope, signal) {
      if (!active() || signal?.aborted) return false;
      if (!publisherMatches(candidate) || !scopeMatchesOwner(owner, scope)) return false;
      return true;
    },
    async authorizeQuestion(context) {
      if (!active() || context.signal?.aborted || !publisherMatches(context.publisher)) return false;
      if (!scopeMatchesOwner(owner, context.scope)) return false;
      if (context.operation === "chat-home.trusted-card.publish") {
        const binding = await currentBinding(context.signal);
        if (!binding || context.upstreamQuestionVersion !== binding.upstreamQuestionVersion) return false;
        return operationMatchesBinding(context, binding);
      }
      if (context.operation === "chat-home.trusted-card.read" || context.operation === "chat-home.question.materials") {
        const current = await verifyCurrentSession(context.scope, context.signal);
        if (!current || !scopeMatchesOwner(owner, { accountId: current.accountId, workspaceId: current.workspaceId })) return false;
        const binding = await currentBinding(context.signal);
        return !!binding && operationMatchesBinding(context, binding);
      }
      return false;
    },
  };

  const callerAuthority: ChatHomeCallerAuthority = {
    async authorize(context) {
      if (!active() || context.signal?.aborted) return false;
      if (context.operation !== "chat-home.question.materials") return false;
      if (!chatHomeE1604Policy.runtimeReadOperations.includes(context.operation)) return false;
      if (!scopeMatchesOwner(owner, context.scope)) return false;
      const current = await verifyCurrentSession(context.scope, context.signal);
      if (!current || !scopeMatchesOwner(owner, { accountId: current.accountId, workspaceId: current.workspaceId })) return false;
      const binding = await currentBinding(context.signal);
      return !!binding && operationMatchesBinding(context, binding);
    },
  };

  const discoveryBindingSource: PaperQuestionMembersBindingSource = {
    async current(request, signal) {
      if (!active() || signal?.aborted) return { state: "unavailable" };
      const binding = await currentBinding(signal);
      if (!binding) return { state: "unavailable" };
      if (request.questionKey !== binding.questionKey) return { state: "not_allowed" };
      if (request.questionVersion !== binding.questionVersion) return { state: "version_expired" };
      if (!sourceMatches(request.source, binding)) return { state: "version_changed" };
      if (request.publication.generation !== binding.catalogue.generation ||
          request.publication.revision !== binding.catalogue.revision) return { state: "publication_changed" };
      return {
        state: "active",
        binding: {
          questionKey: binding.questionKey,
          questionVersion: binding.questionVersion,
          source: { ...binding.source },
          catalogue: { ...binding.catalogue },
        },
      };
    },
  };

  const discoveryCaller: PaperQuestionMembersTrustedCallerAuthority = {
    async resolve(request, signal) {
      if (!request || request.operation !== paperQuestionMembersKind || request.permission !== paperQuestionMembersPermission)
        return { state: "forbidden", reason: "operation_permission_mismatch" };
      if (!active()) return { state: "revoked", reason: "product_policy_inactive" };
      if (!owner) return { state: "unavailable", reason: "owner_binding_unavailable" };
      const store = accountRequest.getStore();
      const session = store?.chatHomeSession;
      if (!store || !session || session.sessionRef !== request.sessionRef || !session.isActive())
        return { state: "unauthenticated", reason: "invalid_request_session" };
      let current: AccountPrincipal | null;
      try {
        current = await session.verifyCurrentSession();
      } catch {
        return { state: "unavailable", reason: "session_recheck_unavailable" };
      }
      if (!current || !sameAccount(current, store.principal) || !sameAccount(current, owner))
        return { state: "revoked", reason: "current_session_invalid" };
      if (signal?.aborted) return { state: "unavailable", reason: "aborted" };
      const binding = await currentBinding(signal);
      if (!binding) return { state: "unavailable", reason: "formal_binding_unavailable" };
      const issuedAt = Number.isSafeInteger(request.now) && request.now >= 0 ? request.now : now();
      const context: PaperQuestionMembersVerifiedContext = {
        // Discovery v2 confirmed callerId may be the server-verified accountId;
        // context, authorization snapshot and mapping must use the same value.
        callerId: current.accountId,
        accountId: current.accountId,
        workspaceId: current.workspaceId,
        authorizationScope: { accountId: current.accountId, workspaceId: current.workspaceId },
        authorizationRevision: chatHomeE1604Policy.authorizationRevision,
        permissions: [...chatHomeE1604Policy.discoveryPermissions],
        // Discovery v2 publication is the catalogue publication generation/revision,
        // identical to the formal binding catalogue, never the product policy version.
        publication: { generation: binding.catalogue.generation, revision: binding.catalogue.revision },
        issuedAt,
        expiresAt: issuedAt + 60_000,
      };
      return { state: "verified", context };
    },
  };

  // Server-side authorization snapshot assembled from the current request's
  // verified session, read-only account/workspace/session state and the single
  // e1604 product binding. No extra fields: discovery validates exact keys.
  const accountAuthorizationSource: PaperQuestionMembersAuthorizationSource = {
    async current(request, signal) {
      if (signal?.aborted) return;
      if (!owner || !account.store) return;
      if (!request || request.operation !== paperQuestionMembersKind ||
          request.permission !== paperQuestionMembersPermission) return;
      const requestStore = accountRequest.getStore();
      const session = requestStore?.chatHomeSession;
      if (!requestStore || !session || !session.isActive() || !requestStore.sessionHash) return;
      const principal = requestStore.principal;
      if (!sameAccount(principal, owner)) return;
      if (request.callerId !== principal.accountId ||
          request.accountId !== principal.accountId || request.workspaceId !== principal.workspaceId) return;
      const accountState = await currentAccountState(principal.accountId, principal.workspaceId, signal);
      if (!accountState || !accountState.workspacePresent) return;
      const binding = await currentBinding(signal);
      if (!binding) return;
      const scope = record(request.authorizationScope);
      let authorizationState: "active" | "revoked" | "expired" | "unauthorized" = "active";
      if (policyState.revoked) authorizationState = "revoked";
      else if (owner.expiresAt !== undefined && now() >= owner.expiresAt) authorizationState = "expired";
      else if (accountState.accountStatus !== "active") authorizationState = "unauthorized";
      else if (!accountState.sessionPresent || accountState.sessionRevoked) authorizationState = "revoked";
      else if (accountState.expiresAt === undefined || accountState.activeUntil === undefined ||
          now() >= accountState.expiresAt || now() >= accountState.activeUntil) authorizationState = "expired";
      else if (!scope || scope.accountId !== principal.accountId || scope.workspaceId !== principal.workspaceId ||
          request.authorizationRevision !== chatHomeE1604Policy.authorizationRevision ||
          request.questionKey !== binding.questionKey ||
          request.publication.generation !== binding.catalogue.generation ||
          request.publication.revision !== binding.catalogue.revision) authorizationState = "unauthorized";
      else {
        const current = await verifyCurrentSession(
          { accountId: principal.accountId, workspaceId: principal.workspaceId }, signal);
        if (!current || !sameAccount(current, principal)) authorizationState = "unauthorized";
      }
      const policyEnd = owner.expiresAt === undefined
        ? accountState.expiresAt : Math.min(accountState.expiresAt ?? owner.expiresAt, owner.expiresAt);
      const expiresAt = accountState.activeUntil === undefined
        ? policyEnd : Math.min(accountState.activeUntil, policyEnd ?? accountState.activeUntil);
      return {
        callerId: principal.accountId,
        accountId: principal.accountId,
        workspaceId: principal.workspaceId,
        accountStatus: accountState.accountStatus,
        workspaceStatus: "active",
        authorizationState,
        authorizationScope: { accountId: principal.accountId, workspaceId: principal.workspaceId },
        authorizationRevision: chatHomeE1604Policy.authorizationRevision,
        permissions: authorizationState === "active" ? [...chatHomeE1604Policy.discoveryPermissions] : [],
        publication: { generation: binding.catalogue.generation, revision: binding.catalogue.revision },
        questionKey: binding.questionKey,
        questionVersion: binding.questionVersion,
        source: {
          namespace: binding.source.namespace,
          revision: binding.source.revision,
          paperId: binding.source.paperId,
          rqId: binding.source.rqId,
        },
        catalogue: { generation: binding.catalogue.generation, revision: binding.catalogue.revision },
        bindingState: "active",
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      };
    },
  };

  const unavailableMappingSource: PaperQuestionMembersMappingSource = {
    async lookup() { return { state: "unavailable" }; },
  };
  const assembly = createProductQuestionMembershipAssembly({
    callerAuthority: discoveryCaller,
    authorizationSource: options.authorizationSource ?? accountAuthorizationSource,
    bindingSource: options.bindingSource ?? discoveryBindingSource,
    mappingSource: options.mappingSource ?? unavailableMappingSource,
    ...(options.now ? { now } : {}),
  });
  const discovery: ChatHomeDiscoveryClient = chatHomeInProcessDiscoveryClient({
    boundary: assembly.boundary,
    sessionRef(scope) {
      const store = accountRequest.getStore();
      const session = store?.chatHomeSession;
      if (!store || !session || !session.isActive()) return undefined;
      if (store.principal.accountId !== scope.accountId || store.principal.workspaceId !== scope.workspaceId) return undefined;
      return session.sessionRef;
    },
  });

  const sessionGuard: RequestHandler = (req, res, next) => {
    void (async () => {
      if (!account.store) {
        res.status(503).json({ error: "账号服务暂时不可用。" });
        return;
      }
      const store = accountRequest.getStore();
      const principal = workspacePrincipal(res as Response);
      const session = store?.chatHomeSession;
      if (!store || !principal || !session || !sameAccount(store.principal, principal) || !session.isActive()) {
        res.status(401).json({ error: "需要有效的账号与工作区会话。" });
        return;
      }
      try {
        const current = await session.verifyCurrentSession();
        if (!current || !sameAccount(current, principal)) {
          res.status(401).json({ error: "需要有效的账号与工作区会话。" });
          return;
        }
      } catch {
        res.status(503).json({ error: "账号服务暂时不可用。" });
        return;
      }
      if (req.get("x-oneearth-workspace") && req.get("x-oneearth-workspace") !== principal.workspaceId) {
        res.status(403).json({ error: "工作区已切换，请刷新后重试。" });
        return;
      }
      next();
    })().catch(() => {
      if (!res.headersSent) res.status(503).json({ error: "账号服务暂时不可用。" });
    });
  };

  async function ensureTrustedCardPublished(): Promise<boolean> {
    if (!active() || !owner) return false;
    const binding = await currentBinding();
    if (!binding) return false;
    const workspace = createHash("sha256").update(JSON.stringify([owner.accountId, owner.workspaceId])).digest("hex");
    const referenceOnly = binding.source.revision === null || binding.upstreamQuestionVersion === null;
    const item: ChatHomePublishedItem = {
      questionKey: binding.questionKey,
      title: chatHomeE1604Policy.title,
      questionVersion: binding.questionVersion,
      upstreamQuestionVersion: binding.upstreamQuestionVersion,
      source: { ...binding.source },
      catalogue: { ...binding.catalogue },
      grid: { ...binding.grid },
      authorizationScope: { accountId: owner.accountId, workspaceId: owner.workspaceId },
      ...(referenceOnly ? { verification: "paper_relation_only" as const } : {}),
    };
    const store = chatHomePublicationStore(
      path.join(stateDir, "workspaces", workspace, "chat-home-publication.json"),
      publisherAuthority,
      { referencePolicy: isE1604ReferenceItem },
    );
    try {
      await store.publish({ accountId: owner.accountId, workspaceId: owner.workspaceId }, {
        publisher: chatHomeE1604Policy.publisher,
        items: [item],
      });
      return true;
    } catch {
      return false;
    }
  }

  return {
    providers: { publisherAuthority, callerAuthority, discovery, sessionGuard, questionReferencePolicy: isE1604ReferenceItem },
    revoke() { policyState.revoked = true; },
    revoked: () => policyState.revoked,
    ensureTrustedCardPublished,
  };
}
