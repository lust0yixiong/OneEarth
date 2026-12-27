import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {skillServiceAuthorized} from "./observation-check-contract";

/** No production authoritative source is wired in this batch. */
export const questionMembershipCapability = {
  state: "unproven",
  reason: "authoritative_question_membership_source_unavailable",
} as const;

export type QuestionSourceIdentity =
  | {namespace: string; revision: string | null; paperId: string; rqId: string}
  | {namespace: string; revision: string | null; key: string};

export interface QuestionBinding {
  questionKey: string;
  questionVersion: string;
  source: QuestionSourceIdentity;
  catalogue: {generation: string; revision: string};
}

export interface QuestionMembershipMember {
  datasetId: string;
  datasetVersion: string;
  projectionId?: string;
  paperUsageKey: string;
  originalLocator?: unknown;
}

export interface QuestionMembershipPage {
  complete: boolean;
  terminalPage: boolean;
  nextCursor?: string;
  emptySetConfirmed: boolean;
  authoritativeTotal?: number;
}

export interface QuestionMembershipEvidence {
  pagesRead: number;
  duplicateRows: number;
  projectionComplete: boolean;
  authorizationFiltered?: boolean;
  safeIssues: string[];
}

export type QuestionMembershipStatus =
  | "authoritative"
  | "authoritative_zero"
  | "filtered"
  | "partial"
  | "unproven_empty"
  | "conflict"
  | "rejected"
  | "unauthorized"
  | "unavailable"
  | "capability_unproven";

export interface QuestionPaperListedMaterial {
  name: string;
  versionStatus: "unverified";
}

export interface QuestionMembershipResult {
  status: QuestionMembershipStatus;
  reason?: string;
  binding?: QuestionBinding;
  authorizationScope?: unknown;
  authorizationBinding?: {
    accountId: string;
    workspaceId: string;
    authorizationScope: unknown;
    authorizationRevision: string;
    publication: {generation: string; revision: string};
  };
  members: QuestionMembershipMember[];
  page: QuestionMembershipPage;
  evidence: QuestionMembershipEvidence;
  /** e1604 exception: listed paper materials are not verified members and carry no counts/totals. */
  paperListedMaterials?: QuestionPaperListedMaterial[];
  /** e1604 exception: explicit upstream source revision state; never filled from policy/catalogue. */
  sourceRevisionState?: "unknown" | "matched";
}

export interface QuestionAuthorizationProjection {
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  status: "active" | "revoked" | "expired";
  expiresAt?: number;
  complete: boolean;
  grants: {datasetId: string; datasetVersion: string}[];
}

export interface AuthoritativeQuestionPage {
  questionKey: string;
  source: QuestionSourceIdentity;
  questionVersion: string;
  displayName?: string;
  expiresAt?: number;
  catalogue: {generation: string; revision: string};
  authorization: QuestionAuthorizationProjection;
  page: {
    authoritativeTotal: number;
    terminal: boolean;
    nextCursor: string | null;
    projectionComplete: boolean;
  };
  members: unknown[];
}

export type SourceMembershipPageResult =
  | {kind: "page"; page: AuthoritativeQuestionPage}
  | {kind: "missing_page"}
  | {kind: "stream_broken"}
  | {kind: "version_expired"}
  | {kind: "not_found"}
  | {kind: "unavailable"};

export interface SourceAuthorizationRequest {
  questionKey: string;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  publication: {generation: string; revision: string};
  now: number;
}

export type SourceAuthorizationRecheck =
  | {
      state: "active";
      expiresAt?: number;
      publication?: {generation: string; revision: string};
      authorizationScope?: unknown;
      authorizationRevision?: string;
    }
  | {
      state: "revoked" | "expired" | "unauthorized" | "scope_changed" | "publication_changed";
      publication?: {generation: string; revision: string};
    };

export interface SourcePageRequest {
  binding: QuestionBinding;
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationRevision: string;
  publication: {generation: string; revision: string};
  cursor: string | null;
  now: number;
}

export class QuestionMembershipSourceError extends Error {
  constructor(readonly code: "stream_broken" | "missing_page" | "version_expired" | "not_found" | "unavailable") {
    super(code);
    this.name = "QuestionMembershipSourceError";
  }
}

export interface QuestionMembershipSource {
  recheckAuthorization(input: SourceAuthorizationRequest, signal?: AbortSignal): Promise<SourceAuthorizationRecheck>;
  readPage(input: SourcePageRequest, signal?: AbortSignal): Promise<SourceMembershipPageResult>;
}

export interface QuestionMembershipReaderOptions {
  /** Existing internal service bearer; never read from the request input. */
  channelToken: string;
  now?: () => number;
  cursorTtlMs?: number;
  maxPages?: number;
}

export interface QuestionMembershipReadOptions {
  maxPages?: number;
  signal?: AbortSignal;
}

export interface QuestionMembershipService {
  read(
    envelope: {authorization?: string; context: unknown},
    input: unknown,
    options?: QuestionMembershipReadOptions,
  ): Promise<QuestionMembershipResult>;
}

const control = /[\x00-\x1f\x7f]/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !control.test(value);
const label = (value: unknown, max = 500): value is string =>
  typeof value === "string" && value.length <= max && !control.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const keysOf = (value: Record<string, unknown>): string[] | undefined => {
  try { return Object.keys(value); } catch { return undefined; }
};
const prop = (value: Record<string, unknown>, key: string): {ok: true; value: unknown} | {ok: false; value?: undefined} => {
  try { return Object.hasOwn(value, key) ? {ok: true, value: value[key]} : {ok: true, value: undefined}; } catch { return {ok: false}; }
};
const nonEmptyOpaque = (value: unknown): boolean => {
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (record(value)) return Object.keys(value).length > 0;
  return false;
};
const exactKeys = (value: Record<string, unknown>, required: string[], optional: string[] = []): boolean => {
  const keys = keysOf(value);
  return !!keys && required.every(key => keys.includes(key)) &&
    keys.every(key => required.includes(key) || optional.includes(key));
};

type JsonCopy = {ok: true; value: unknown} | {ok: false; value?: undefined};

function cloneSafeJson(value: unknown, limits: {maxDepth?: number; maxNodes?: number; maxChars?: number} = {}): JsonCopy {
  const maxDepth = limits.maxDepth ?? 8, maxNodes = limits.maxNodes ?? 2000, maxChars = limits.maxChars ?? 16000;
  let nodes = 0, chars = 0;
  const stack = new Set<object>();
  function copy(current: unknown, depth: number): JsonCopy {
    if (++nodes > maxNodes) return {ok: false};
    if (current === null || typeof current === "boolean") return {ok: true, value: current};
    if (typeof current === "string") {
      chars += current.length;
      if (current.length > 4000 || chars > maxChars) return {ok: false};
      return {ok: true, value: current};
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
  }
  return copy(value, 0);
}

function canonicalString(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalString).join(",") + "]";
  const object = value as Record<string, unknown>;
  return "{" + Object.keys(object).sort().map(key => JSON.stringify(key) + ":" + canonicalString(object[key])).join(",") + "}";
}

function normalizeScope(value: unknown): {ok: true; value: unknown; key: string} | {ok: false} {
  if (typeof value === "string") {
    if (!text(value, 2000)) return {ok: false};
    return {ok: true, value, key: JSON.stringify(value)};
  }
  if (!record(value)) return {ok: false};
  const copied = cloneSafeJson(value, {maxDepth: 5, maxNodes: 200, maxChars: 8000});
  if (!copied.ok || !record(copied.value) || !Object.keys(copied.value).length) return {ok: false};
  return {ok: true, value: copied.value, key: canonicalString(copied.value)};
}

export function questionKeyFor(identity: {namespace: string; paperId: string; rqId: string} | {namespace: string; key: string}): string | undefined {
  try {
    if ("key" in identity) {
      if (!text(identity.namespace, 500) || !text(identity.key, 1000)) return;
      return "question.v1e:" + encodeURIComponent(identity.namespace) + ":" + encodeURIComponent(identity.key);
    }
    if (!text(identity.namespace, 500) || !text(identity.paperId, 2000) || !text(identity.rqId, 2000)) return;
    return "question.v1:" + encodeURIComponent(identity.namespace) + ":" + encodeURIComponent(identity.paperId) + ":" + encodeURIComponent(identity.rqId);
  } catch {
    return;
  }
}

function parseSourceIdentity(value: unknown): {ok: true; value: QuestionSourceIdentity} | {ok: false; reason: string} {
  if (!record(value)) return {ok: false, reason: "invalid_source_identity"};
  const keys = keysOf(value);
  if (!keys || keys.some(key => !["namespace", "revision", "paperId", "rqId", "key"].includes(key))) {
    return {ok: false, reason: "invalid_source_identity"};
  }
  const namespace = prop(value, "namespace"), revision = prop(value, "revision");
  const paper = prop(value, "paperId"), rq = prop(value, "rqId"), equivalent = prop(value, "key");
  if ([namespace, revision, paper, rq, equivalent].some(read => !read.ok)) return {ok: false, reason: "invalid_source_identity"};
  if (!text(namespace.value, 500) || !text(revision.value, 500)) return {ok: false, reason: "invalid_source_identity"};
  const hasPaper = paper.value !== undefined, hasRq = rq.value !== undefined, hasKey = equivalent.value !== undefined;
  if (hasPaper !== hasRq || (hasPaper && !text(paper.value, 500)) || (hasRq && !text(rq.value, 500))) {
    return {ok: false, reason: "source_identity_incomplete"};
  }
  if (hasKey && !text(equivalent.value, 1000)) return {ok: false, reason: "invalid_source_identity"};
  if (hasKey && hasPaper) return {ok: false, reason: "source_identity_ambiguous"};
  if (!hasKey && !hasPaper) return {ok: false, reason: "source_identity_missing"};
  if (hasKey) return {ok: true, value: {namespace: namespace.value, revision: revision.value, key: equivalent.value as string}};
  return {ok: true, value: {namespace: namespace.value, revision: revision.value,
    paperId: paper.value as string, rqId: rq.value as string}};
}

function parseCatalogue(value: unknown): {generation: string; revision: string} | undefined {
  if (!record(value) || !exactKeys(value, ["generation", "revision"])) return;
  const generation = prop(value, "generation"), revision = prop(value, "revision");
  if (!generation.ok || !revision.ok || !text(generation.value, 500) || !text(revision.value, 500)) return;
  return {generation: generation.value, revision: revision.value};
}

function parseBinding(value: unknown): {ok: true; value: QuestionBinding} | {ok: false; reason: string} {
  if (typeof value === "string" || Array.isArray(value)) return {ok: false, reason: "legacy_question_unbound"};
  if (!record(value)) return {ok: false, reason: "invalid_binding"};
  const keys = keysOf(value);
  if (!keys) return {ok: false, reason: "invalid_binding"};
  if (keys.some(key => !["questionKey", "questionVersion", "source", "catalogue"].includes(key))) return {ok: false, reason: "untrusted_input"};
  if (!keys.includes("questionKey")) return {ok: false, reason: "missing_question_key"};
  if (!keys.includes("source")) return {ok: false, reason: "source_identity_missing"};
  if (!keys.includes("questionVersion")) return {ok: false, reason: "missing_question_version"};
  if (!keys.includes("catalogue")) return {ok: false, reason: "missing_catalogue_binding"};
  const questionKey = prop(value, "questionKey"), questionVersion = prop(value, "questionVersion");
  const source = prop(value, "source"), catalogue = prop(value, "catalogue");
  if (![questionKey, questionVersion, source, catalogue].every(read => read.ok)) return {ok: false, reason: "invalid_binding"};
  if (questionKey.value === undefined || questionKey.value === "") return {ok: false, reason: "missing_question_key"};
  if (!text(questionKey.value, 2500)) return {ok: false, reason: "invalid_question_key"};
  if (!text(questionVersion.value, 500)) return {ok: false, reason: "invalid_question_version"};
  const parsedSource = parseSourceIdentity(source.value);
  if (!parsedSource.ok) return parsedSource;
  const parsedCatalogue = parseCatalogue(catalogue.value);
  if (!parsedCatalogue) return {ok: false, reason: "invalid_catalogue_binding"};
  const derived = "key" in parsedSource.value
    ? questionKeyFor({namespace: parsedSource.value.namespace, key: parsedSource.value.key})
    : questionKeyFor({namespace: parsedSource.value.namespace, paperId: parsedSource.value.paperId, rqId: parsedSource.value.rqId});
  if (!derived) return {ok: false, reason: "invalid_source_identity"};
  if (questionKey.value !== derived) return {ok: false, reason: "question_key_mismatch"};
  return {ok: true, value: {
    questionKey: derived,
    questionVersion: questionVersion.value,
    source: parsedSource.value,
    catalogue: parsedCatalogue,
  }};
}

interface ParsedInput {
  binding: QuestionBinding;
  authorizationScope: unknown;
  authorizationScopeKey: string;
  cursor?: string;
}

function parseInput(value: unknown): {ok: true; value: ParsedInput} | {ok: false; reason: string} {
  if (Array.isArray(value) || typeof value === "string") return {ok: false, reason: "legacy_question_unbound"};
  if (!record(value)) return {ok: false, reason: "invalid_input"};
  const keys = keysOf(value);
  if (!keys) return {ok: false, reason: "invalid_input"};
  if (keys.includes("questions") && !keys.includes("binding")) return {ok: false, reason: "legacy_question_unbound"};
  if (keys.some(key => !["binding", "authorizationScope", "cursor"].includes(key))) return {ok: false, reason: "untrusted_input"};
  if (!keys.includes("binding")) return {ok: false, reason: "missing_question_key"};
  if (!keys.includes("authorizationScope")) return {ok: false, reason: "missing_authorization_scope"};
  const rawBinding = prop(value, "binding"), rawScope = prop(value, "authorizationScope"), rawCursor = prop(value, "cursor");
  if (!rawBinding.ok || !rawScope.ok || !rawCursor.ok) return {ok: false, reason: "invalid_input"};
  const binding = parseBinding(rawBinding.value);
  if (!binding.ok) return binding;
  if (typeof rawScope.value === "boolean") return {ok: false, reason: "invalid_authorization_scope"};
  const scope = normalizeScope(rawScope.value);
  if (!scope.ok) return {ok: false, reason: "invalid_authorization_scope"};
  let cursor: string | undefined;
  if (rawCursor.value !== undefined) {
    if (!text(rawCursor.value, 4000)) return {ok: false, reason: "invalid_cursor"};
    cursor = rawCursor.value;
  }
  return {ok: true, value: {binding: binding.value, authorizationScope: scope.value, authorizationScopeKey: scope.key, cursor}};
}

interface TrustedContextInternal {
  accountId: string;
  workspaceId: string;
  authorizationScope: unknown;
  authorizationScopeKey: string;
  authorizationRevision: string;
  publication: {generation: string; revision: string};
  issuedAt: number;
  expiresAt: number;
}

function parseTrustedContext(value: unknown, now: number): {ok: true; value: TrustedContextInternal} | {ok: false; reason: string} {
  if (!record(value)) return {ok: false, reason: "invalid_context"};
  const required = ["accountId", "workspaceId", "authorizationScope", "authorizationRevision", "publication", "issuedAt", "expiresAt"];
  if (!exactKeys(value, required)) return {ok: false, reason: "invalid_context"};
  const fields: Record<string, {ok: true; value: unknown} | {ok: false; value?: undefined}> = {};
  for (const key of required) {
    fields[key] = prop(value, key);
    if (!fields[key].ok) return {ok: false, reason: "invalid_context"};
  }
  const accountId = fields.accountId.value, workspaceId = fields.workspaceId.value;
  const revision = fields.authorizationRevision.value;
  const publication = parseCatalogue(fields.publication.value);
  const issuedAt = fields.issuedAt.value, expiresAt = fields.expiresAt.value;
  if (typeof accountId !== "string" || !uuidPattern.test(accountId) ||
      typeof workspaceId !== "string" || !uuidPattern.test(workspaceId) ||
      !text(revision, 500) || !publication ||
      typeof issuedAt !== "number" || !Number.isSafeInteger(issuedAt) || issuedAt < 0 ||
      typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt <= issuedAt) {
    return {ok: false, reason: "invalid_context"};
  }
  const scope = normalizeScope(fields.authorizationScope.value);
  if (!scope.ok) return {ok: false, reason: "invalid_context"};
  if (issuedAt > now) return {ok: false, reason: "context_not_yet_valid"};
  if (now >= expiresAt) return {ok: false, reason: "context_expired"};
  return {ok: true, value: {accountId, workspaceId, authorizationScope: scope.value, authorizationScopeKey: scope.key,
    authorizationRevision: revision, publication, issuedAt, expiresAt}};
}

const emptyPage = (): QuestionMembershipPage => ({complete: false, terminalPage: false, emptySetConfirmed: false});
const baseEvidence = (): QuestionMembershipEvidence => ({pagesRead: 0, duplicateRows: 0, projectionComplete: false, safeIssues: []});

function failed(status: QuestionMembershipStatus, reason: string,
  echo?: Pick<QuestionMembershipResult, "binding" | "authorizationScope" | "authorizationBinding">): QuestionMembershipResult {
  return {status, reason, ...(echo ?? {}), members: [], page: emptyPage(), evidence: baseEvidence()};
}

type Echo = Pick<QuestionMembershipResult, "binding" | "authorizationScope" | "authorizationBinding">;

interface InternalMember {
  datasetId: string;
  datasetVersion: string;
  paperUsageKey: string;
  projectionId?: string;
  originalLocator?: unknown;
  issues: Set<string>;
}

interface State {
  members: Map<string, InternalMember>;
  datasetVersions: Map<string, string>;
  usageOwners: Map<string, string>;
  duplicateRows: number;
  pagesRead: number;
  authorizationFiltered: boolean;
  projectionComplete: boolean;
  authoritativeTotal?: number;
  grantsKey?: string;
  requestedCursors: Set<string>;
  issues: Set<string>;
  firstQuestionVersion?: string;
  firstSourceRevision?: string | null;
  firstCatalogueKey?: string;
}

function freshState(): State {
  return {
    members: new Map(), datasetVersions: new Map(), usageOwners: new Map(),
    duplicateRows: 0, pagesRead: 0, authorizationFiltered: false, projectionComplete: true,
    requestedCursors: new Set(), issues: new Set(),
  };
}

interface CursorRecord {
  bindingKey: string;
  sourceCursor: string;
  state: State;
  expiresAt: number;
}

interface StopOptions {
  keepMembers?: boolean;
  terminalPage?: boolean;
  nextCursor?: string;
  authorizationFiltered?: boolean;
  includeTotal?: boolean;
}

class Stop extends Error {
  constructor(readonly status: QuestionMembershipStatus, readonly reason: string, readonly options: StopOptions = {}) {
    super(reason);
    this.name = "Stop";
  }
}

function memberKey(datasetId: string, datasetVersion: string): string {
  return JSON.stringify([datasetId, datasetVersion]);
}

function outputMembers(state: State): QuestionMembershipMember[] {
  return [...state.members.values()]
    .sort((a, b) => a.datasetId < b.datasetId ? -1 : a.datasetId > b.datasetId ? 1 :
      a.datasetVersion < b.datasetVersion ? -1 : a.datasetVersion > b.datasetVersion ? 1 :
      a.paperUsageKey < b.paperUsageKey ? -1 : a.paperUsageKey > b.paperUsageKey ? 1 : 0)
    .map(member => ({
      datasetId: member.datasetId,
      datasetVersion: member.datasetVersion,
      ...(member.projectionId !== undefined ? {projectionId: member.projectionId} : {}),
      paperUsageKey: member.paperUsageKey,
      ...(member.originalLocator !== undefined ? {originalLocator: member.originalLocator} : {}),
    }));
}

function evidenceOf(state: State, projectionComplete = state.projectionComplete): QuestionMembershipEvidence {
  return {
    pagesRead: state.pagesRead,
    duplicateRows: state.duplicateRows,
    projectionComplete,
    ...(state.authorizationFiltered ? {authorizationFiltered: true} : {}),
    safeIssues: [...state.issues].sort(),
  };
}

function safePage(state: State, options: StopOptions): QuestionMembershipPage {
  const page: QuestionMembershipPage = {
    complete: false,
    terminalPage: options.terminalPage === true,
    ...(options.nextCursor ? {nextCursor: options.nextCursor} : {}),
    emptySetConfirmed: false,
  };
  if (options.includeTotal && !state.authorizationFiltered && state.authoritativeTotal !== undefined) {
    page.authoritativeTotal = state.authoritativeTotal;
  }
  return page;
}

function pageComplete(state: State): boolean {
  return state.projectionComplete && !state.authorizationFiltered &&
    state.pagesRead > 0 && state.authoritativeTotal !== undefined && state.members.size === state.authoritativeTotal;
}

function validateAuthorizationProjection(value: unknown, context: TrustedContextInternal, now: number):
  | {ok: true; grants: Set<string>; grantsKey: string}
  | {ok: false; status: QuestionMembershipStatus; reason: string} {
  if (!record(value)) return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  const required = ["accountId", "workspaceId", "authorizationScope", "authorizationRevision", "status", "complete", "grants"];
  const keys = keysOf(value);
  if (!keys || keys.some(key => !required.includes(key) && key !== "expiresAt")) {
    return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  }
  const fields: Record<string, {ok: true; value: unknown} | {ok: false; value?: undefined}> = {};
  for (const key of ["accountId", "workspaceId", "authorizationScope", "authorizationRevision", "status", "complete", "grants"]) {
    fields[key] = prop(value, key);
    if (!fields[key].ok) return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  }
  if (fields.accountId.value !== context.accountId || fields.workspaceId.value !== context.workspaceId ||
      fields.authorizationRevision.value !== context.authorizationRevision) {
    return {ok: false, status: "unauthorized", reason: "authorization_scope_mismatch"};
  }
  const scope = normalizeScope(fields.authorizationScope.value);
  if (!scope.ok || scope.key !== context.authorizationScopeKey) {
    return {ok: false, status: "unauthorized", reason: "authorization_scope_mismatch"};
  }
  if (fields.status.value === "revoked") return {ok: false, status: "unauthorized", reason: "authorization_revoked"};
  if (fields.status.value === "expired") return {ok: false, status: "unauthorized", reason: "authorization_expired"};
  if (fields.status.value !== "active") return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  const expiresRead = prop(value, "expiresAt");
  if (!expiresRead.ok) return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  if (expiresRead.value !== undefined) {
    if (typeof expiresRead.value !== "number" || !Number.isSafeInteger(expiresRead.value) || expiresRead.value < 0) {
      return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
    }
    if (now >= expiresRead.value) return {ok: false, status: "unauthorized", reason: "authorization_expired"};
  }
  if (typeof fields.complete.value !== "boolean") {
    return {ok: false, status: "unauthorized", reason: "authorization_projection_invalid"};
  }
  if (!fields.complete.value) {
    return {ok: false, status: "unavailable", reason: "authorization_projection_incomplete"};
  }
  if (!Array.isArray(fields.grants.value)) {
    return {ok: false, status: "unavailable", reason: "authorization_projection_invalid"};
  }
  const grants = new Set<string>();
  for (const rawGrant of fields.grants.value) {
    if (!record(rawGrant)) return {ok: false, status: "unavailable", reason: "authorization_projection_invalid"};
    const dataset = prop(rawGrant, "datasetId"), version = prop(rawGrant, "datasetVersion");
    if (!dataset.ok || !version.ok || !text(dataset.value, 1000) || !text(version.value, 500)) {
      return {ok: false, status: "unavailable", reason: "authorization_projection_invalid"};
    }
    grants.add(memberKey(dataset.value, version.value));
  }
  return {ok: true, grants, grantsKey: canonicalString([...grants].sort())};
}

function checkRecheck(value: unknown, context: TrustedContextInternal, now: number, scopeKey: string):
  | {ok: true}
  | {ok: false; status: QuestionMembershipStatus; reason: string} {
  if (!record(value)) return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
  const state = prop(value, "state");
  if (!state.ok || typeof state.value !== "string") return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
  if (state.value === "revoked") return {ok: false, status: "unauthorized", reason: "authorization_revoked"};
  if (state.value === "expired") return {ok: false, status: "unauthorized", reason: "authorization_expired"};
  if (state.value === "unauthorized") return {ok: false, status: "unauthorized", reason: "authorization_denied"};
  if (state.value === "scope_changed") return {ok: false, status: "unauthorized", reason: "authorization_scope_mismatch"};
  if (state.value === "publication_changed") return {ok: false, status: "conflict", reason: "binding_version_mismatch"};
  if (state.value !== "active") return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
  const expires = prop(value, "expiresAt"), publication = prop(value, "publication");
  const scope = prop(value, "authorizationScope"), revision = prop(value, "authorizationRevision");
  if (![expires, publication, scope, revision].every(read => read.ok)) {
    return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
  }
  if (expires.value !== undefined) {
    if (typeof expires.value !== "number" || !Number.isSafeInteger(expires.value) || expires.value < 0) {
      return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
    }
    if (now >= expires.value) return {ok: false, status: "unauthorized", reason: "authorization_expired"};
  }
  if (publication.value !== undefined) {
    const parsed = parseCatalogue(publication.value);
    if (!parsed) return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
    if (!isDeepStrictEqual(parsed, context.publication)) {
      return {ok: false, status: "conflict", reason: "binding_version_mismatch"};
    }
  }
  if (scope.value !== undefined) {
    const normalized = normalizeScope(scope.value);
    if (!normalized.ok) return {ok: false, status: "unavailable", reason: "authorization_check_invalid"};
    if (normalized.key !== scopeKey) return {ok: false, status: "unauthorized", reason: "authorization_scope_mismatch"};
  }
  if (revision.value !== undefined && revision.value !== context.authorizationRevision) {
    return {ok: false, status: "unauthorized", reason: "authorization_scope_mismatch"};
  }
  return {ok: true};
}

function memberRows(state: State, rawMembers: unknown, pageVersion: string, pageSourceRevision: string | null | undefined,
  pageCatalogue: {generation: string; revision: string}, grants: Set<string>): void {
  if (!Array.isArray(rawMembers)) throw new Stop("conflict", "invalid_member_list");
  for (const rawRow of rawMembers) {
    if (!record(rawRow)) throw new Stop("conflict", "invalid_member_identity");
    // Resolve the exact authorized identity before inspecting optional usage or
    // locator fields. Unauthorized identities never enter errors or output.
    const datasetRead = prop(rawRow, "datasetId"), versionRead = prop(rawRow, "datasetVersion");
    if (!datasetRead.ok || !versionRead.ok || !text(datasetRead.value, 1000) || !text(versionRead.value, 500)) {
      throw new Stop("conflict", "invalid_member_identity");
    }
    const datasetId = datasetRead.value, datasetVersion = versionRead.value;
    const identityKey = memberKey(datasetId, datasetVersion);
    if (!grants.has(identityKey)) {
      state.authorizationFiltered = true;
      continue;
    }
    const usageRead = prop(rawRow, "paperUsageKey");
    const versionReads = {
      questionVersion: prop(rawRow, "questionVersion"),
      sourceRevision: prop(rawRow, "sourceRevision"),
      catalogueGeneration: prop(rawRow, "catalogueGeneration"),
      catalogueRevision: prop(rawRow, "catalogueRevision"),
    };
    if (!usageRead.ok || !text(usageRead.value, 1000) ||
        Object.values(versionReads).some(read => !read.ok)) {
      throw new Stop("conflict", "invalid_member_identity");
    }
    const paperUsageKey = usageRead.value;
    if (versionReads.questionVersion.value !== undefined && versionReads.questionVersion.value !== pageVersion) {
      throw new Stop("conflict", "mixed_version");
    }
    if (versionReads.sourceRevision.value !== undefined && versionReads.sourceRevision.value !== pageSourceRevision) {
      throw new Stop("conflict", "mixed_version");
    }
    if ((versionReads.catalogueGeneration.value !== undefined &&
          versionReads.catalogueGeneration.value !== pageCatalogue.generation) ||
        (versionReads.catalogueRevision.value !== undefined &&
          versionReads.catalogueRevision.value !== pageCatalogue.revision)) {
      throw new Stop("conflict", "projection_changed");
    }
    const priorVersion = state.datasetVersions.get(datasetId);
    if (priorVersion !== undefined && priorVersion !== datasetVersion) {
      throw new Stop("conflict", "dataset_version_conflict");
    }
    state.datasetVersions.set(datasetId, datasetVersion);
    const priorOwner = state.usageOwners.get(paperUsageKey);
    if (priorOwner !== undefined && priorOwner !== identityKey) {
      throw new Stop("conflict", "paper_usage_identity_conflict");
    }
    state.usageOwners.set(paperUsageKey, identityKey);

    const projectionRead = prop(rawRow, "projectionId");
    let projectionId: string | undefined;
    if (!projectionRead.ok) state.issues.add("projection_id_invalid");
    else if (projectionRead.value !== undefined) {
      if (text(projectionRead.value, 500)) projectionId = projectionRead.value;
      else state.issues.add("projection_id_invalid");
    }
    const locatorRead = prop(rawRow, "originalLocator");
    let originalLocator: unknown;
    if (!locatorRead.ok) state.issues.add("original_locator_invalid");
    else if (locatorRead.value !== undefined && locatorRead.value !== null) {
      const copied = cloneSafeJson(locatorRead.value);
      if (copied.ok && nonEmptyOpaque(copied.value)) {
        originalLocator = copied.value;
      } else {
        state.issues.add("original_locator_invalid");
      }
    }
    const existing = state.members.get(identityKey);
    if (existing) {
      state.duplicateRows++;
      if (existing.paperUsageKey !== paperUsageKey) {
        throw new Stop("conflict", "paper_usage_identity_conflict");
      }
      if (projectionId !== undefined) {
        if (existing.projectionId === undefined) existing.projectionId = projectionId;
        else if (existing.projectionId !== projectionId) {
          delete existing.projectionId;
          state.issues.add("projection_id_conflict");
        }
      }
      if (originalLocator !== undefined) {
        if (existing.originalLocator === undefined) existing.originalLocator = originalLocator;
        else if (!isDeepStrictEqual(existing.originalLocator, originalLocator)) {
          delete existing.originalLocator;
          state.issues.add("original_locator_conflict");
        }
      }
      continue;
    }
    state.members.set(identityKey, {
      datasetId, datasetVersion, paperUsageKey,
      ...(projectionId !== undefined ? {projectionId} : {}),
      ...(originalLocator !== undefined ? {originalLocator} : {}),
      issues: new Set(),
    });
  }
}

export function createQuestionMembershipService(
  source: QuestionMembershipSource | undefined,
  options: QuestionMembershipReaderOptions,
): QuestionMembershipService {
  const clock = options.now ?? Date.now;
  const cursorTtlMs = options.cursorTtlMs ?? 120_000;
  const defaultMaxPages = options.maxPages ?? 64;
  const cursors = new Map<string, CursorRecord>();

  function deleteCursor(token: string | undefined): void {
    if (token) cursors.delete(token);
  }
  function storeCursor(record: CursorRecord): string {
    const now = clock();
    for (const [token, existing] of cursors) if (existing.expiresAt <= now) cursors.delete(token);
    while (cursors.size >= 64) {
      const first = cursors.keys().next().value;
      if (first === undefined) break;
      cursors.delete(first);
    }
    const token = "qmc.v1:" + randomUUID();
    cursors.set(token, {...record, state: record.state});
    return token;
  }

  function echoOf(binding: QuestionBinding, scope: unknown, context: TrustedContextInternal): Echo {
    return {
      binding,
      authorizationScope: scope,
      authorizationBinding: {
        accountId: context.accountId,
        workspaceId: context.workspaceId,
        authorizationScope: context.authorizationScope,
        authorizationRevision: context.authorizationRevision,
        publication: context.publication,
      },
    };
  }

  async function read(
    envelope: {authorization?: string; context: unknown},
    input: unknown,
    readOptions: QuestionMembershipReadOptions = {},
  ): Promise<QuestionMembershipResult> {
    if (!record(envelope)) return failed("unauthorized", "untrusted_envelope");
    const envelopeKeys = keysOf(envelope);
    if (!envelopeKeys || envelopeKeys.some(key => key !== "authorization" && key !== "context") || !envelopeKeys.includes("context")) {
      return failed("unauthorized", "untrusted_envelope");
    }
    const authorization = prop(envelope, "authorization"), rawContext = prop(envelope, "context");
    if (!authorization.ok || !rawContext.ok) return failed("unauthorized", "untrusted_envelope");
    if (typeof options.channelToken !== "string" || options.channelToken.length < 32) {
      return failed("unauthorized", "channel_not_configured");
    }
    if (authorization.value !== undefined && typeof authorization.value !== "string") {
      return failed("unauthorized", "untrusted_channel");
    }
    if (!skillServiceAuthorized(authorization.value as string | undefined, options.channelToken)) {
      return failed("unauthorized", "untrusted_channel");
    }
    const parsedContext = parseTrustedContext(rawContext.value, clock());
    if (!parsedContext.ok) {
      // An expired/revoked trusted context must not leave an old cursor usable.
      if (record(input)) {
        const presented = prop(input, "cursor");
        if (presented.ok && typeof presented.value === "string" && presented.value.startsWith("qmc.v1:")) {
          cursors.delete(presented.value);
        }
      }
      return failed("unauthorized", parsedContext.reason);
    }
    const context = parsedContext.value;
    const parsedInput = parseInput(input);
    if (!parsedInput.ok) return failed("rejected", parsedInput.reason);
    const {binding, authorizationScope, authorizationScopeKey, cursor} = parsedInput.value;
    const echo = echoOf(binding, authorizationScope, context);
    if (!isDeepStrictEqual(authorizationScope, context.authorizationScope)) {
      return failed("unauthorized", "authorization_scope_mismatch", echo);
    }
    if (!source) return failed("capability_unproven", questionMembershipCapability.reason, echo);

    const bindingKey = canonicalString({
      binding,
      accountId: context.accountId,
      workspaceId: context.workspaceId,
      authorizationScopeKey,
      authorizationRevision: context.authorizationRevision,
      publication: context.publication,
    });
    let activeToken: string | undefined;
    let state: State;
    let sourceCursor: string | null = null;
    if (cursor !== undefined) {
      if (!cursor.startsWith("qmc.v1:")) return failed("rejected", "invalid_cursor", echo);
      const saved = cursors.get(cursor);
      if (!saved) return failed("rejected", "invalid_cursor", echo);
      if (saved.bindingKey !== bindingKey) return failed("rejected", "cursor_binding_mismatch", echo);
      if (clock() >= saved.expiresAt) {
        cursors.delete(cursor);
        return failed("rejected", "cursor_expired", echo);
      }
      activeToken = cursor;
      state = saved.state;
      sourceCursor = saved.sourceCursor;
    } else {
      state = freshState();
    }

    const maxPages = Math.max(1, readOptions.maxPages ?? defaultMaxPages);
    let pagesThisCall = 0;
    let terminalReached = false;
    let bindingCheckDone = false;

    const resultFromStop = (stop: Stop): QuestionMembershipResult => {
      const keep = stop.options.keepMembers === true &&
        (stop.status === "partial" || stop.status === "filtered");
      if (!keep) {
        // Never expose member counts on unauthorized or conflict stops. A
        // non-filtered partial/unproven stop may still report sanitized page
        // progress so the caller can distinguish it from an authoritative empty set.
        const exposeProgress = (stop.status === "partial" || stop.status === "unproven_empty") &&
          !state.authorizationFiltered;
        return {
          status: stop.status,
          reason: stop.reason,
          ...echo,
          members: [],
          page: exposeProgress
            ? safePage(state, {...stop.options, terminalPage: stop.options.terminalPage === true})
            : {complete: false, terminalPage: stop.options.terminalPage === true, emptySetConfirmed: false},
          evidence: exposeProgress ? evidenceOf(state, false) : baseEvidence(),
        };
      }
      return {
        status: stop.status,
        reason: stop.reason,
        ...echo,
        members: outputMembers(state),
        page: safePage(state, {
          ...stop.options,
          includeTotal: stop.options.includeTotal ?? !state.authorizationFiltered,
        }),
        evidence: evidenceOf(state, false),
      };
    };

    try {
      while (true) {
        readOptions.signal?.throwIfAborted();
        const currentNow = clock();
        if (currentNow >= context.expiresAt) throw new Stop("unauthorized", "context_expired");
        if (sourceCursor !== null) {
          if (state.requestedCursors.has(sourceCursor)) throw new Stop("conflict", "pagination_cycle");
          state.requestedCursors.add(sourceCursor);
        }
        let recheckValue: unknown;
        try {
          recheckValue = await source.recheckAuthorization({
            questionKey: binding.questionKey,
            accountId: context.accountId,
            workspaceId: context.workspaceId,
            authorizationScope: context.authorizationScope,
            authorizationRevision: context.authorizationRevision,
            publication: context.publication,
            now: currentNow,
          }, readOptions.signal);
        } catch {
          if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? new Error("aborted");
          throw new Stop("unavailable", "authorization_check_unavailable");
        }
        const recheck = checkRecheck(recheckValue, context, currentNow, authorizationScopeKey);
        if (!recheck.ok) throw new Stop(recheck.status, recheck.reason);
        if (!bindingCheckDone) {
          if (!isDeepStrictEqual(binding.catalogue, context.publication)) {
            throw new Stop("conflict", "binding_version_mismatch");
          }
          bindingCheckDone = true;
        }
        if (currentNow >= context.expiresAt) throw new Stop("unauthorized", "context_expired");

        let pageResult: unknown;
        try {
          pageResult = await source.readPage({
            binding,
            accountId: context.accountId,
            workspaceId: context.workspaceId,
            authorizationScope: context.authorizationScope,
            authorizationRevision: context.authorizationRevision,
            publication: context.publication,
            cursor: sourceCursor,
            now: currentNow,
          }, readOptions.signal);
        } catch (error) {
          if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? error;
          const code = error instanceof QuestionMembershipSourceError ? error.code : "stream_broken";
          if (code === "missing_page") {
            const keep = state.members.size > 0;
            throw new Stop(keep ? "partial" : "unproven_empty", "missing_page", {keepMembers: keep, includeTotal: !state.authorizationFiltered});
          }
          if (code === "version_expired") throw new Stop("conflict", "question_version_expired");
          if (code === "not_found") throw new Stop("unavailable", "question_not_found");
          if (code === "unavailable") throw new Stop("unavailable", "source_unavailable");
          const keep = state.members.size > 0;
          throw new Stop(keep ? "partial" : "unproven_empty", "stream_broken", {keepMembers: keep, includeTotal: !state.authorizationFiltered});
        }
        if (!record(pageResult) || typeof prop(pageResult, "kind").value !== "string") {
          throw new Stop("unavailable", "source_unavailable");
        }
        const kind = prop(pageResult, "kind").value as string;
        if (kind === "missing_page") {
          const keep = state.members.size > 0;
          throw new Stop(keep ? "partial" : "unproven_empty", "missing_page", {keepMembers: keep, includeTotal: !state.authorizationFiltered});
        }
        if (kind === "stream_broken") {
          const keep = state.members.size > 0;
          throw new Stop(keep ? "partial" : "unproven_empty", "stream_broken", {keepMembers: keep, includeTotal: !state.authorizationFiltered});
        }
        if (kind === "version_expired") throw new Stop("conflict", "question_version_expired");
        if (kind === "not_found") throw new Stop("unavailable", "question_not_found");
        if (kind === "unavailable") throw new Stop("unavailable", "source_unavailable");
        if (kind !== "page") throw new Stop("unavailable", "source_unavailable");
        const rawPage = prop(pageResult, "page");
        if (!rawPage.ok || !record(rawPage.value)) throw new Stop("unavailable", "source_unavailable");
        const pageObject = rawPage.value;

        const authorizationRead = prop(pageObject, "authorization");
        if (!authorizationRead.ok) throw new Stop("unauthorized", "authorization_projection_invalid");
        const authorization = validateAuthorizationProjection(authorizationRead.value, context, currentNow);
        if (!authorization.ok) throw new Stop(authorization.status, authorization.reason);
        if (state.grantsKey !== undefined && state.grantsKey !== authorization.grantsKey) {
          throw new Stop("conflict", "authorization_projection_conflict");
        }
        state.grantsKey = authorization.grantsKey;

        const pageKey = prop(pageObject, "questionKey"), pageVersion = prop(pageObject, "questionVersion");
        const pageSourceRead = prop(pageObject, "source"), pageCatalogueRead = prop(pageObject, "catalogue");
        const pagePaginationRead = prop(pageObject, "page"), pageMembers = prop(pageObject, "members");
        const pageExpires = prop(pageObject, "expiresAt");
        if (![pageKey, pageVersion, pageSourceRead, pageCatalogueRead, pagePaginationRead, pageMembers, pageExpires].every(read => read.ok)) {
          throw new Stop("unavailable", "source_unavailable");
        }
        if (pageExpires.value !== undefined) {
          if (typeof pageExpires.value !== "number" || !Number.isSafeInteger(pageExpires.value) || pageExpires.value < 0) {
            throw new Stop("unavailable", "source_unavailable");
          }
          if (currentNow >= pageExpires.value) throw new Stop("conflict", "question_version_expired");
        }
        if (!text(pageKey.value, 2500) || !text(pageVersion.value, 500)) throw new Stop("unavailable", "source_unavailable");
        const pageSource = parseSourceIdentity(pageSourceRead.value);
        const pageCatalogue = parseCatalogue(pageCatalogueRead.value);
        if (!pageSource.ok || !pageCatalogue) throw new Stop("unavailable", "source_unavailable");
        if (pageKey.value !== binding.questionKey) throw new Stop("conflict", "source_identity_mismatch");
        if (state.pagesRead > 0) {
          if (state.firstQuestionVersion !== pageVersion.value || state.firstSourceRevision !== pageSource.value.revision) {
            throw new Stop("conflict", "mixed_version");
          }
          if (state.firstCatalogueKey !== canonicalString(pageCatalogue)) {
            throw new Stop("conflict", "projection_changed");
          }
        }
        if (!isDeepStrictEqual(pageSource.value, binding.source) || pageVersion.value !== binding.questionVersion ||
            !isDeepStrictEqual(pageCatalogue, binding.catalogue) || !isDeepStrictEqual(pageCatalogue, context.publication)) {
          throw new Stop("conflict", "binding_version_mismatch");
        }
        if (state.pagesRead === 0) {
          state.firstQuestionVersion = pageVersion.value;
          state.firstSourceRevision = pageSource.value.revision;
          state.firstCatalogueKey = canonicalString(pageCatalogue);
        }

        if (!record(pagePaginationRead.value)) throw new Stop("unavailable", "source_unavailable");
        const pagination = pagePaginationRead.value;
        const totalRead = prop(pagination, "authoritativeTotal");
        const terminalRead = prop(pagination, "terminal");
        const nextRead = prop(pagination, "nextCursor");
        const projectionRead = prop(pagination, "projectionComplete");
        if (![totalRead, terminalRead, nextRead, projectionRead].every(read => read.ok)) {
          throw new Stop("unavailable", "source_unavailable");
        }
        if (typeof totalRead.value !== "number" || !Number.isSafeInteger(totalRead.value) || totalRead.value < 0) {
          throw new Stop("unavailable", "authoritative_total_unavailable");
        }
        const authoritativeTotal = totalRead.value;
        if (state.authoritativeTotal === undefined) state.authoritativeTotal = authoritativeTotal;
        else if (state.authoritativeTotal !== authoritativeTotal) throw new Stop("conflict", "authoritative_total_conflict");
        if (typeof terminalRead.value !== "boolean" || typeof projectionRead.value !== "boolean" ||
            !(nextRead.value === null || text(nextRead.value, 2000))) {
          throw new Stop("unavailable", "source_unavailable");
        }
        const terminal = terminalRead.value, projectionComplete = projectionRead.value;
        const nextCursor = nextRead.value as string | null;
        state.projectionComplete = state.projectionComplete && projectionComplete;

        memberRows(state, pageMembers.value, pageVersion.value, pageSource.value.revision, pageCatalogue, authorization.grants);
        state.pagesRead++;
        pagesThisCall++;
        if (state.members.size > authoritativeTotal) throw new Stop("conflict", "authoritative_total_mismatch");

        if (terminal && nextCursor !== null) throw new Stop("conflict", "pagination_inconsistent");
        if (!terminal && nextCursor === null) {
          const keep = state.members.size > 0;
          throw new Stop(keep ? "partial" : "unproven_empty", "pagination_incomplete", {keepMembers: keep, includeTotal: !state.authorizationFiltered});
        }
        if (!terminal) {
          if (pagesThisCall >= maxPages) {
            const token = storeCursor({
              bindingKey,
              sourceCursor: nextCursor!,
              state,
              expiresAt: clock() + cursorTtlMs,
            });
            deleteCursor(activeToken);
            activeToken = undefined;
            return {
              status: "partial",
              reason: "page_limit",
              ...echo,
              members: outputMembers(state),
              page: safePage(state, {nextCursor: token, includeTotal: !state.authorizationFiltered}),
              evidence: evidenceOf(state, false),
            };
          }
          sourceCursor = nextCursor;
          continue;
        }
        terminalReached = true;
        deleteCursor(activeToken);
        activeToken = undefined;
        if (state.authorizationFiltered) {
          if (state.members.size > 0) {
            return {
              status: "filtered",
              ...echo,
              members: outputMembers(state),
              page: {complete: false, terminalPage: true, emptySetConfirmed: false},
              evidence: evidenceOf(state, false),
            };
          }
          return {
            status: "unproven_empty",
            reason: "authorization_filtered",
            ...echo,
            members: [],
            page: {complete: false, terminalPage: true, emptySetConfirmed: false},
            evidence: evidenceOf(state, false),
          };
        }
        if (!state.projectionComplete) {
          const keep = state.members.size > 0;
          return {
            status: keep ? "partial" : "unproven_empty",
            reason: "partial_projection",
            ...echo,
            members: keep ? outputMembers(state) : [],
            page: {
              complete: false, terminalPage: true, emptySetConfirmed: false,
              ...(state.authoritativeTotal !== undefined ? {authoritativeTotal: state.authoritativeTotal} : {}),
            },
            evidence: evidenceOf(state, false),
          };
        }
        if (state.members.size !== state.authoritativeTotal) {
          throw new Stop("conflict", "authoritative_total_mismatch");
        }
        deleteCursor(activeToken);
        activeToken = undefined;
        if (state.members.size === 0) {
          return {
            status: "authoritative_zero",
            ...echo,
            members: [],
            page: {
              complete: true, terminalPage: true, emptySetConfirmed: true,
              authoritativeTotal: state.authoritativeTotal!,
            },
            evidence: evidenceOf(state, true),
          };
        }
        return {
          status: "authoritative",
          ...echo,
          members: outputMembers(state),
          page: {
            complete: true, terminalPage: true, emptySetConfirmed: false,
            authoritativeTotal: state.authoritativeTotal!,
          },
          evidence: evidenceOf(state, true),
        };
      }
    } catch (error) {
      if (readOptions.signal?.aborted) throw readOptions.signal.reason ?? error;
      if (error instanceof Stop) {
        deleteCursor(activeToken);
        activeToken = undefined;
        return resultFromStop(error);
      }
      return failed("unavailable", "internal_error", echo);
    } finally {
      void terminalReached;
    }
  }

  return {read};
}
