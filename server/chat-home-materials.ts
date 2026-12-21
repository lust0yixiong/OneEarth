import {
  chatHomeAuthorizationScopeKey,
  parseChatHomeAuthorizationScope,
  parseChatHomeCatalogue,
  parseChatHomeQuestionSource,
  validChatHomeQuestionKey,
  validChatHomeQuestionVersion,
  type ChatHomeAuthorizationScope,
  type ChatHomeCatalogue,
  type ChatHomeGrid,
  type ChatHomePublishedItem,
  type ChatHomeQuestionSource,
} from "./chat-home-publication";

export interface ChatHomeMaterialsBinding {
  questionKey: string;
  questionVersion: string;
  source: ChatHomeQuestionSource;
  catalogue: ChatHomeCatalogue;
}

export interface ChatHomeDiscoveryRequest {
  binding: ChatHomeMaterialsBinding;
  authorizationScope: ChatHomeAuthorizationScope;
  cursor?: string;
}

export interface ChatHomeDiscoveryMember {
  datasetId: string;
  datasetVersion: string;
  projectionId?: string;
  paperUsageKey: string;
  /** No verified cross-module shape exists at this baseline; it is not emitted. */
  originalLocator?: unknown;
}

/**
 * The discovery provider must use the existing trusted runtime A2A boundary
 * without adding an upstream route. The response must echo binding and
 * authorizationScope and provide page.authoritativeTotal plus terminal cursor
 * consistency for a complete result.
 */
export interface ChatHomeDiscoveryClient {
  fetchPage(input: ChatHomeDiscoveryRequest, signal: AbortSignal): Promise<unknown>;
}

/**
 * Runtime-side caller authorization. The server must verify current account,
 * workspace, question and operation permission and revocation from existing
 * trusted server state before invoking discovery. The request JSON is never
 * authorization proof. Discovery independently verifies its own trusted context.
 */
export interface ChatHomeCallerAuthority {
  authorize(context: {
    scope: ChatHomeAuthorizationScope;
    questionKey: string;
    questionVersion: string;
    source: ChatHomeQuestionSource;
    catalogue: ChatHomeCatalogue;
    operation: "chat-home.question.materials";
    signal?: AbortSignal;
  }): boolean | Promise<boolean>;
}

/**
 * Same-process boundary shape pinned to discovery v2's frozen interface
 * (createCall(sessionRef) / handle(input, call, {signal})). The real boundary
 * is owned and independently authorized by discovery; this adapter only forwards
 * the binding and a server-provided sessionRef and adds no operation fields.
 * The frozen discovery handler returns a server outcome envelope; successful
 * envelopes are unwrapped for the runtime page validator and rejected outcomes
 * become one generic fail-closed error without status/reason leakage.
 */
export interface ChatHomeDiscoveryInProcessBoundary {
  createCall(sessionRef: unknown): unknown;
  handle(input: unknown, call: unknown, options?: {signal?: AbortSignal}): unknown | Promise<unknown>;
}

export interface ChatHomeDiscoveryInProcessOptions {
  boundary: ChatHomeDiscoveryInProcessBoundary;
  /** Server-only session reference provider; never sourced from browser input. */
  sessionRef: (scope: ChatHomeAuthorizationScope) => unknown | Promise<unknown>;
}

export function chatHomeInProcessDiscoveryClient(options: ChatHomeDiscoveryInProcessOptions): ChatHomeDiscoveryClient {
  return {
    async fetchPage(input, signal) {
      signal.throwIfAborted();
      const scope = {accountId: input.authorizationScope.accountId, workspaceId: input.authorizationScope.workspaceId};
      const sessionRef = await options.sessionRef(scope);
      if (sessionRef === undefined || sessionRef === null) {
        throw new ChatHomeMaterialsError(503, "同题资料调用会话暂不可用。");
      }
      const call = options.boundary.createCall(sessionRef);
      if (call === undefined || call === null) {
        throw new ChatHomeMaterialsError(503, "同题资料调用会话暂不可用。");
      }
      const outcome = await options.boundary.handle({
        binding: copyBinding(input.binding),
        authorizationScope: scope,
        ...(input.cursor !== undefined ? {cursor: input.cursor} : {}),
      }, call, {signal});
      const outcomeRecord = record(outcome);
      if (outcomeRecord?.ok === true && outcomeRecord.http === 200 && record(outcomeRecord.body)) {
        return outcomeRecord.body;
      }
      throw new ChatHomeMaterialsError(503, "同题资料权威来源暂不可用。");
    },
  };
}

export interface ChatHomeSpatialInput {
  binding: ChatHomeMaterialsBinding;
  authorizationScope: ChatHomeAuthorizationScope;
  catalogue: ChatHomeCatalogue;
  members: {datasetId: string; datasetVersion: string; projectionId?: string}[];
  page: {
    complete: boolean;
    terminalPage: boolean;
    emptySetConfirmed: boolean;
    authoritativeTotal: number;
  };
  grid: ChatHomeGrid;
}

/**
 * Isolated in-process dependency only. The baseline has no authenticated
 * cross-process or same-process spatial assembly that proves service identity
 * and holds the same-version authorized projection mapping; production
 * therefore leaves this unset and reports locatedMaterials/cells as unknown.
 */
export interface ChatHomeSpatialCounter {
  count(input: ChatHomeSpatialInput, signal: AbortSignal): Promise<unknown>;
}

export interface ChatHomePaperListedMaterial {
  name: string;
  versionStatus: "unverified";
}

export interface ChatHomeMaterialsResponse {
  questionKey: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null};
  catalogue: {generation: string; revision: string};
  members: {datasetId: string; datasetVersion: string; paperUsageKey: string}[];
  /** Optional non-member paper relation names; never counted in members/counts. */
  paperListedMaterials?: ChatHomePaperListedMaterial[];
  complete: boolean;
  grid: {scheme: "h3" | "s2"; level: number};
  counts: {materials: number | null; locatedMaterials: number | null; cells: number | null};
}

export class ChatHomeMaterialsError extends Error {
  constructor(readonly status: 503, message: string) {
    super(message);
  }
}

interface VerifiedMember {
  datasetId: string;
  datasetVersion: string;
  projectionId?: string;
  paperUsageKey: string;
}

interface MaterialAggregate {
  datasetId: string;
  datasetVersion: string;
  usages: string[];
  usageSet: Set<string>;
  projections: Set<string>;
  mappingIssue: boolean;
}

interface PageFlags {
  complete: boolean;
  terminalPage: boolean;
  nextCursor?: string;
  emptySetConfirmed: boolean;
  authoritativeTotal: number | null;
}

const controlCharacters = /[\x00-\x1f\x7f]/u;
const maxPages = 1000;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every(key => allowed.includes(key));
}
function boundedText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    value === value.trim() && !controlCharacters.test(value) ? value : undefined;
}

function bindingKey(binding: ChatHomeMaterialsBinding) {
  return JSON.stringify([
    binding.questionKey,
    binding.questionVersion,
    binding.source.namespace,
    binding.source.revision,
    binding.source.key ?? null,
    binding.source.paperId ?? null,
    binding.source.rqId ?? null,
    binding.catalogue.generation,
    binding.catalogue.revision,
  ]);
}

function copyBinding(binding: ChatHomeMaterialsBinding): ChatHomeMaterialsBinding {
  return {
    questionKey: binding.questionKey,
    questionVersion: binding.questionVersion,
    source: {
      namespace: binding.source.namespace,
      revision: binding.source.revision,
      ...(binding.source.key !== undefined ? {key: binding.source.key} : {}),
      ...(binding.source.paperId !== undefined ? {paperId: binding.source.paperId} : {}),
      ...(binding.source.rqId !== undefined ? {rqId: binding.source.rqId} : {}),
    },
    catalogue: {generation: binding.catalogue.generation, revision: binding.catalogue.revision},
  };
}

function parseBindingEcho(value: unknown, allowUnknownRevision = false): ChatHomeMaterialsBinding | undefined {
  const raw = record(value);
  if (!raw || !onlyKeys(raw, ["questionKey","questionVersion","source","catalogue"])) return;
  if (!validChatHomeQuestionKey(raw.questionKey) || !validChatHomeQuestionVersion(raw.questionVersion)) return;
  const source = parseChatHomeQuestionSource(raw.source, {allowUnknownRevision});
  const catalogue = parseChatHomeCatalogue(raw.catalogue);
  if (!source || !catalogue) return;
  return {questionKey: raw.questionKey, questionVersion: raw.questionVersion, source, catalogue};
}

function parsePaperListedMaterials(value: unknown): ChatHomePaperListedMaterial[] {
  if (!Array.isArray(value) || value.length > 1000) return [];
  const result: ChatHomePaperListedMaterial[] = [];
  for (const entry of value) {
    const raw = record(entry);
    if (!raw) continue;
    // Public line contains only original name and unverified status. Internal
    // identity/dedupe fields are never accepted or forwarded here.
    if (!onlyKeys(raw, ["name","versionStatus"])) continue;
    const name = boundedText(raw.name, 1000);
    if (!name) continue;
    if (raw.versionStatus !== undefined && raw.versionStatus !== "unverified") continue;
    result.push({name, versionStatus: "unverified"});
  }
  return result;
}

function parseDiscoveryPage(value: unknown, expected: ChatHomeMaterialsBinding, expectedScope: ChatHomeAuthorizationScope) {
  const raw = record(value);
  if (!raw) throw new ChatHomeMaterialsError(503, "同题资料权威响应无效。");
  // Discovery strips enters_steps before the public outcome; runtime never
  // receives, stores or forwards raw step data.
  if (Object.hasOwn(raw, "enters_steps") || Object.hasOwn(raw, "steps"))
    throw new ChatHomeMaterialsError(503, "同题资料权威响应无效。");
  const binding = parseBindingEcho(raw.binding, expected.source.revision === null);
  if (!binding || bindingKey(binding) !== bindingKey(expected))
    throw new ChatHomeMaterialsError(503, "同题资料权威响应与当前题目绑定不一致。");
  const scope = parseChatHomeAuthorizationScope(raw.authorizationScope);
  if (!scope || chatHomeAuthorizationScopeKey(scope) !== chatHomeAuthorizationScopeKey(expectedScope))
    throw new ChatHomeMaterialsError(503, "同题资料权威响应与当前授权范围不一致。");
  if (!Array.isArray(raw.members)) throw new ChatHomeMaterialsError(503, "同题资料权威响应缺少成员列表。");
  const page = record(raw.page);
  let invalidPage = !page ||
    typeof page.complete !== "boolean" ||
    typeof page.terminalPage !== "boolean" ||
    typeof page.emptySetConfirmed !== "boolean";
  let nextCursor: string | undefined;
  if (page && page.nextCursor !== undefined && page.nextCursor !== null) {
    const cursor = boundedText(page.nextCursor, 4000);
    if (cursor) nextCursor = cursor;
    else invalidPage = true;
  }
  let authoritativeTotal: number | null = null;
  if (page && page.authoritativeTotal !== undefined) {
    if (typeof page.authoritativeTotal === "number" && Number.isSafeInteger(page.authoritativeTotal) && page.authoritativeTotal >= 0)
      authoritativeTotal = page.authoritativeTotal;
    else
      invalidPage = true;
  }
  const flags: PageFlags = {
    complete: page?.complete === true,
    terminalPage: page?.terminalPage === true,
    ...(nextCursor !== undefined ? {nextCursor} : {}),
    emptySetConfirmed: page?.emptySetConfirmed === true,
    authoritativeTotal,
  };
  return {members: raw.members, flags, invalidPage, paperListedMaterials: parsePaperListedMaterials(raw.paperListedMaterials)};
}

function parseMember(value: unknown): {member: VerifiedMember; mappingIssue: boolean} | undefined {
  const raw = record(value);
  if (!raw || !onlyKeys(raw, ["datasetId","datasetVersion","projectionId","paperUsageKey","originalLocator"])) return;
  const datasetId = boundedText(raw.datasetId, 1000);
  const datasetVersion = boundedText(raw.datasetVersion, 500);
  const paperUsageKey = boundedText(raw.paperUsageKey, 1000);
  if (!datasetId || !datasetVersion || !paperUsageKey) return;
  if (raw.projectionId !== undefined) {
    const projectionId = boundedText(raw.projectionId, 500);
    // Missing or invalid location/grid evidence must not discard a verified
    // material/usage; it only makes location counts unknown.
    if (!projectionId) return {member: {datasetId, datasetVersion, paperUsageKey}, mappingIssue: true};
    return {member: {datasetId, datasetVersion, projectionId, paperUsageKey}, mappingIssue: false};
  }
  return {member: {datasetId, datasetVersion, paperUsageKey}, mappingIssue: false};
}

function parseSpatialCounts(value: unknown, input: ChatHomeSpatialInput, materialCount: number) {
  const unknown = {locatedMaterials: null, cells: null};
  const raw = record(value);
  if (!raw) return unknown;
  if ("binding" in raw) {
    const binding = parseBindingEcho(raw.binding, input.binding.source.revision === null);
    if (!binding || bindingKey(binding) !== bindingKey(input.binding)) return unknown;
  }
  if ("authorizationScope" in raw) {
    const scope = parseChatHomeAuthorizationScope(raw.authorizationScope);
    if (!scope || chatHomeAuthorizationScopeKey(scope) !== chatHomeAuthorizationScopeKey(input.authorizationScope)) return unknown;
  }
  if ("catalogue" in raw) {
    const catalogue = parseChatHomeCatalogue(raw.catalogue);
    if (!catalogue || catalogue.generation !== input.catalogue.generation || catalogue.revision !== input.catalogue.revision) return unknown;
  }
  const counts = record(raw.counts);
  if (!counts) return unknown;
  const countValue = (entry: unknown): number | null | undefined => {
    if (entry === null) return null;
    return typeof entry === "number" && Number.isSafeInteger(entry) && entry >= 0 ? entry : undefined;
  };
  const materials = countValue(counts.materials);
  const locatedMaterials = countValue(counts.locatedMaterials);
  const cells = countValue(counts.cells);
  if (materials === undefined || locatedMaterials === undefined || cells === undefined) return unknown;
  if (materials !== null && materials !== materialCount) return unknown;
  return {
    locatedMaterials: locatedMaterials !== null && locatedMaterials <= materialCount ? locatedMaterials : null,
    cells,
  };
}

export async function resolveChatHomeMaterials(options: {
  item: ChatHomePublishedItem;
  scope: ChatHomeAuthorizationScope;
  discovery: ChatHomeDiscoveryClient;
  spatial?: ChatHomeSpatialCounter;
  signal: AbortSignal;
}): Promise<ChatHomeMaterialsResponse> {
  const {item, scope, discovery, spatial, signal} = options;
  const binding: ChatHomeMaterialsBinding = copyBinding({
    questionKey: item.questionKey,
    questionVersion: item.questionVersion,
    source: item.source,
    catalogue: item.catalogue,
  });
  const authorizationScope: ChatHomeAuthorizationScope = {accountId: scope.accountId, workspaceId: scope.workspaceId};
  const materials = new Map<string, MaterialAggregate>();
  const paperListed: ChatHomePaperListedMaterial[] = [];
  const usageOwners = new Map<string, string>();
  const conflictedUsageKeys = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let receivedPage = false;
  let paginationConsistent = true;
  let invalidMember = false;
  let usageConflict = false;
  let totalMismatch = false;
  let totalSeen: number | null = null;
  let finalPage: PageFlags | undefined;
  let pages = 0;

  const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  while (true) {
    if (++pages > maxPages) { paginationConsistent = false; break; }
    let raw: unknown;
    try {
      raw = await discovery.fetchPage({
        binding: copyBinding(binding),
        authorizationScope: {...authorizationScope},
        ...(cursor !== undefined ? {cursor} : {}),
      }, discoverySignal);
    } catch (error) {
      if (signal.aborted) throw error;
      if (!receivedPage) throw new ChatHomeMaterialsError(503, "同题资料权威来源暂不可用。");
      paginationConsistent = false;
      break;
    }
    receivedPage = true;
    const parsed = parseDiscoveryPage(raw, binding, authorizationScope);
    for (const listed of parsed.paperListedMaterials) {
      // Non-member read-only names are kept separate from verified members and
      // counts. Discovery performs exact-usage-identity dedupe server-side;
      // runtime never dedupes by display name.
      paperListed.push(listed);
    }
    for (const rawMember of parsed.members) {
      const parsedMember = parseMember(rawMember);
      if (!parsedMember) { invalidMember = true; continue; }
      const {member, mappingIssue} = parsedMember;
      const identity = JSON.stringify([member.datasetId, member.datasetVersion]);
      const priorOwner = usageOwners.get(member.paperUsageKey);
      if (priorOwner !== undefined && priorOwner !== identity) {
        // Same paperUsageKey claimed by two different material identities is a
        // true conflict; fail closed on the ambiguous usage without dropping
        // other verified materials.
        conflictedUsageKeys.add(member.paperUsageKey);
        usageConflict = true;
        continue;
      }
      usageOwners.set(member.paperUsageKey, identity);
      let material = materials.get(identity);
      if (!material) {
        material = {datasetId: member.datasetId, datasetVersion: member.datasetVersion, usages: [], usageSet: new Set(), projections: new Set(), mappingIssue: false};
        materials.set(identity, material);
      }
      if (!material.usageSet.has(member.paperUsageKey)) {
        material.usageSet.add(member.paperUsageKey);
        material.usages.push(member.paperUsageKey);
      }
      if (mappingIssue) material.mappingIssue = true;
      if (member.projectionId !== undefined) material.projections.add(member.projectionId);
    }
    if (parsed.invalidPage) { paginationConsistent = false; break; }
    const page = parsed.flags;
    if (page.authoritativeTotal !== null) {
      if (totalSeen !== null && totalSeen !== page.authoritativeTotal) totalMismatch = true;
      totalSeen = page.authoritativeTotal;
    }
    if (page.nextCursor !== undefined) {
      if (page.complete || page.terminalPage || seenCursors.has(page.nextCursor) || page.nextCursor === cursor) {
        paginationConsistent = false;
        break;
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
      continue;
    }
    finalPage = page;
    break;
  }

  if (usageConflict) {
    for (const [identity, material] of [...materials.entries()]) {
      material.usages = material.usages.filter(usage => !conflictedUsageKeys.has(usage));
      material.usageSet = new Set(material.usages);
      if (!material.usages.length) materials.delete(identity);
    }
  }
  const uniqueMaterials = [...materials.values()];
  const dedupedCount = uniqueMaterials.length;
  const projectionConflict = uniqueMaterials.some(material => material.mappingIssue || material.projections.size > 1);
  let complete = false;
  if (receivedPage && paginationConsistent && finalPage && !invalidMember && !usageConflict && !totalMismatch &&
      finalPage.complete && finalPage.terminalPage && finalPage.nextCursor === undefined &&
      finalPage.authoritativeTotal !== null && finalPage.authoritativeTotal === dedupedCount) {
    if (dedupedCount === 0) complete = finalPage.emptySetConfirmed && finalPage.authoritativeTotal === 0;
    else complete = !finalPage.emptySetConfirmed;
  }
  // Readable paper-listed names without verified members must never be reported
  // as a real zero or a complete count.
  if (paperListed.length > 0 && dedupedCount === 0) complete = false;

  let locatedMaterials: number | null = null;
  let cells: number | null = null;
  if (complete && spatial && !projectionConflict && finalPage && finalPage.authoritativeTotal !== null) {
    const spatialInput: ChatHomeSpatialInput = {
      binding: copyBinding(binding),
      authorizationScope: {...authorizationScope},
      catalogue: {generation: item.catalogue.generation, revision: item.catalogue.revision},
      // One entry per unique material (ID+version), with a projection only when
      // the discovered same-version mapping is unambiguous.
      members: uniqueMaterials.map(material => {
        const projection = !material.mappingIssue && material.projections.size === 1 ? [...material.projections][0] : undefined;
        return {
          datasetId: material.datasetId,
          datasetVersion: material.datasetVersion,
          ...(projection !== undefined ? {projectionId: projection} : {}),
        };
      }),
      page: {
        complete: true,
        terminalPage: true,
        emptySetConfirmed: finalPage.emptySetConfirmed,
        authoritativeTotal: finalPage.authoritativeTotal,
      },
      grid: {scheme: item.grid.scheme, level: item.grid.level},
    };
    try {
      const result = await spatial.count(spatialInput, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
      if (!signal.aborted) {
        const counts = parseSpatialCounts(result, spatialInput, dedupedCount);
        locatedMaterials = counts.locatedMaterials;
        cells = counts.cells;
      }
    } catch (error) {
      if (signal.aborted) throw error;
      // Spatial evidence is an independent optional count; keep verified members and materials.
    }
  }

  return {
    questionKey: item.questionKey,
    questionVersion: item.questionVersion,
    source: {namespace: item.source.namespace, revision: item.source.revision},
    catalogue: {generation: item.catalogue.generation, revision: item.catalogue.revision},
    members: uniqueMaterials.flatMap(material => material.usages.map(usage => ({
      datasetId: material.datasetId,
      datasetVersion: material.datasetVersion,
      paperUsageKey: usage,
    }))),
    ...(paperListed.length ? {paperListedMaterials: paperListed} : {}),
    complete,
    grid: {scheme: item.grid.scheme, level: item.grid.level},
    counts: {
      materials: complete ? dedupedCount : null,
      locatedMaterials: complete && !projectionConflict ? locatedMaterials : null,
      cells: complete && !projectionConflict ? cells : null,
    },
  };
}
