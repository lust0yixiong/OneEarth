import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from "node:fs";
import path from "node:path";

/**
 * Server-side chat-home question bindings are kept apart from the legacy
 * editable question list. They are written only by a trusted server-side
 * publisher whose capability, ownership and authorization are verified by a
 * real source. No HTTP route accepts this input and no default authority is
 * installed by the runtime.
 */

export interface ChatHomeAuthorizationScope {
  accountId: string | null;
  workspaceId: string | null;
}

export type ChatHomeQuestionVerification = "verified" | "paper_relation_only";

export interface ChatHomeQuestionSource {
  namespace: string;
  /** Product-question upstream source revision; null means genuinely unknown (never a placeholder). */
  revision: string | null;
  paperId?: string;
  rqId?: string;
  key?: string;
}

export interface ChatHomeCatalogue {
  generation: string;
  revision: string;
}

export interface ChatHomeGrid {
  scheme: "h3" | "s2";
  level: number;
}

export interface ChatHomePublishedItem {
  questionKey: string;
  title: string;
  questionVersion: string;
  /** null means upstream question edition is genuinely unknown; never filled with product edition/catalogue. */
  upstreamQuestionVersion: string | null;
  source: ChatHomeQuestionSource;
  catalogue: ChatHomeCatalogue;
  grid: ChatHomeGrid;
  authorizationScope: ChatHomeAuthorizationScope;
  /** Omitted means verified. paper_relation_only is a non-member, unverified-edition reference. */
  verification?: ChatHomeQuestionVerification;
}

export interface ChatHomePublisherClaim {
  namespace: string;
  id: string;
  revision: string;
}

export interface ChatHomePublicationInput {
  publisher: ChatHomePublisherClaim;
  items: ChatHomePublishedItem[];
}

export type ChatHomeTrustedOperation =
  | "chat-home.trusted-card.publish"
  | "chat-home.trusted-card.read"
  | "chat-home.question.materials";

/**
 * Question/operation authorization context. Title and list order are absent by
 * construction: the display name never grants permission or maps a source.
 */
export interface ChatHomeTrustedOperationContext {
  publisher: ChatHomePublisherClaim;
  scope: ChatHomeAuthorizationScope;
  questionKey: string;
  questionVersion: string;
  upstreamQuestionVersion: string | null;
  source: ChatHomeQuestionSource;
  catalogue: ChatHomeCatalogue;
  grid: ChatHomeGrid;
  operation: ChatHomeTrustedOperation;
  signal?: AbortSignal;
}

/**
 * A real server-side authority must verify publisher capability, ownership,
 * current account/workspace access, per-question/operation permission and
 * revocation from existing trusted server state. The runtime supplies no
 * production implementation; plain JSON, browser claims, login alone, loopback
 * or another operation's credential are not valid authority.
 */
export interface ChatHomePublisherAuthority {
  authorize(publisher: ChatHomePublisherClaim, scope: ChatHomeAuthorizationScope, signal?: AbortSignal): boolean | Promise<boolean>;
  authorizeQuestion(context: ChatHomeTrustedOperationContext): boolean | Promise<boolean>;
}

export class ChatHomePublicationError extends Error {
  constructor(readonly code: "UNAVAILABLE" | "INVALID" | "UNAUTHORIZED" | "CONFLICT" | "CORRUPT", message: string) {
    super(message);
  }
}

export interface ChatHomeQuestionItemView {
  questionKey: string;
  title: string;
  questionVersion: string;
  source: {namespace: string; revision: string};
}

export interface ChatHomeQuestionAnchor {
  point: [number, number];
  kind: "point" | "coverage";
  /** Temporary per-question grouping (0..7), originally assigned by the main index; passed through unchanged. */
  group: number;
}

export interface ChatHomeQuestionReferenceView {
  questionKey: string;
  title: string;
  questionVersion: string;
  source: {namespace: string; revision: string | null; revisionState: "unknown" | "provided"};
  catalogue: {generation: string; revision: string};
  label: "论文所列资料";
  editionLabel: "版次未核" | "已核";
  verification: "paper_relation_only";
  /** Optional same-generation public geometry metadata; omitted when absent or all invalid. */
  anchors?: ChatHomeQuestionAnchor[];
}

export type ChatHomePublicationList =
  | {status: "unavailable"}
  | {status: "ok"; items: ChatHomePublishedItem[]};

const controlCharacters = /[\x00-\x1f\x7f]/u;
// Discovery owns key derivation; the runtime treats stable keys as opaque,
// bounded URL-segment values (encoded namespace/paperId/rqId keys can be long).
const questionKeyPattern = /^[^\x00-\x1f\x7f/\s]{1,2500}$/u;
const s2Levels = new Set([5,6,8,9,11,12]);
const maxPublishedItems = 100;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every(key => allowed.includes(key));
}
function boundedText(value: unknown, max = 500): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    value === value.trim() && !controlCharacters.test(value) ? value : undefined;
}
function titleText(value: unknown): string | undefined {
  return boundedText(value, 1000);
}

export function validChatHomeQuestionKey(value: unknown): value is string {
  return typeof value === "string" && questionKeyPattern.test(value);
}
export function validChatHomeQuestionVersion(value: unknown): value is string {
  return validQuestionVersionText(value);
}
function validQuestionVersionText(value: unknown): value is string {
  return typeof value === "string" && boundedText(value, 500) !== undefined;
}

export function parseChatHomeAuthorizationScope(value: unknown): ChatHomeAuthorizationScope | undefined {
  const source = record(value);
  if (!source || !onlyKeys(source, ["accountId","workspaceId"])) return;
  const accountId = source.accountId === null ? null : boundedText(source.accountId, 500);
  const workspaceId = source.workspaceId === null ? null : boundedText(source.workspaceId, 500);
  if (accountId === undefined || workspaceId === undefined) return;
  if ((accountId === null) !== (workspaceId === null)) return;
  return {accountId, workspaceId};
}

export function sameChatHomeAuthorizationScope(a: ChatHomeAuthorizationScope, b: ChatHomeAuthorizationScope) {
  return a.accountId === b.accountId && a.workspaceId === b.workspaceId;
}

export function chatHomeAuthorizationScopeKey(scope: ChatHomeAuthorizationScope) {
  return JSON.stringify([scope.accountId, scope.workspaceId]);
}

export function parseChatHomeQuestionSource(value: unknown, options: {allowUnknownRevision?: boolean} = {}): ChatHomeQuestionSource | undefined {
  const source = record(value);
  if (!source || !onlyKeys(source, ["namespace","revision","paperId","rqId","key"])) return;
  const namespace = boundedText(source.namespace, 500);
  let revision: string | null;
  if (source.revision === null || source.revision === undefined || source.revision === "") {
    if (options.allowUnknownRevision !== true) return;
    revision = null;
  } else {
    const parsedRevision = boundedText(source.revision, 500);
    if (!parsedRevision) return;
    revision = parsedRevision;
  }
  if (!namespace) return;
  const key = source.key === undefined ? undefined : boundedText(source.key, 1000);
  const paperId = source.paperId === undefined ? undefined : boundedText(source.paperId, 500);
  const rqId = source.rqId === undefined ? undefined : boundedText(source.rqId, 500);
  if (source.key !== undefined && !key) return;
  if (source.paperId !== undefined && !paperId) return;
  if (source.rqId !== undefined && !rqId) return;
  const hasKey = key !== undefined;
  const hasPair = paperId !== undefined || rqId !== undefined;
  if (hasKey === hasPair) return;
  if (hasKey) return {namespace, revision, key};
  if (!paperId || !rqId) return;
  return {namespace, revision, paperId, rqId};
}

export function parseChatHomeCatalogue(value: unknown): ChatHomeCatalogue | undefined {
  const catalogue = record(value);
  if (!catalogue || !onlyKeys(catalogue, ["generation","revision"])) return;
  const generation = boundedText(catalogue.generation, 500);
  const revision = boundedText(catalogue.revision, 500);
  return generation && revision ? {generation, revision} : undefined;
}

export function parseChatHomeGrid(value: unknown): ChatHomeGrid | undefined {
  const grid = record(value);
  if (!grid || !onlyKeys(grid, ["scheme","level"])) return;
  const scheme = grid.scheme === "h3" || grid.scheme === "s2" ? grid.scheme : undefined;
  const level = grid.level;
  if (!scheme || typeof level !== "number" || !Number.isSafeInteger(level)) return;
  if (scheme === "h3" ? level < 2 || level > 7 : !s2Levels.has(level)) return;
  return {scheme, level};
}

function parsePublisher(value: unknown): ChatHomePublisherClaim | undefined {
  const publisher = record(value);
  if (!publisher || !onlyKeys(publisher, ["namespace","id","revision"])) return;
  const namespace = boundedText(publisher.namespace, 500);
  const id = boundedText(publisher.id, 500);
  const revision = boundedText(publisher.revision, 500);
  return namespace && id && revision ? {namespace, id, revision} : undefined;
}

type ReferenceQuestionPolicy = (item: ChatHomePublishedItem) => boolean;

function parsePublishedItem(value: unknown, referencePolicy?: ReferenceQuestionPolicy): ChatHomePublishedItem | undefined {
  const item = record(value);
  if (!item || !onlyKeys(item, ["questionKey","title","questionVersion","upstreamQuestionVersion","source","catalogue","grid","authorizationScope","verification"])) return;
  const questionKey = validChatHomeQuestionKey(item.questionKey) ? item.questionKey : undefined;
  const title = titleText(item.title);
  const questionVersion = validChatHomeQuestionVersion(item.questionVersion) ? item.questionVersion : undefined;
  const verificationRaw = item.verification;
  if (verificationRaw !== undefined && verificationRaw !== "verified" && verificationRaw !== "paper_relation_only") return;
  const verification: ChatHomeQuestionVerification = verificationRaw === "paper_relation_only" ? "paper_relation_only" : "verified";
  const referenceOnly = verification === "paper_relation_only";
  const source = parseChatHomeQuestionSource(item.source, {allowUnknownRevision: referenceOnly});
  let upstreamQuestionVersion: string | null;
  if (item.upstreamQuestionVersion === null || item.upstreamQuestionVersion === undefined || item.upstreamQuestionVersion === "") {
    if (!referenceOnly) return;
    upstreamQuestionVersion = null;
  } else {
    const parsed = boundedText(item.upstreamQuestionVersion, 500);
    if (!parsed) return;
    upstreamQuestionVersion = parsed;
  }
  if (!referenceOnly && (source?.revision === null || upstreamQuestionVersion === null)) return;
  if (referenceOnly && (!source?.paperId || !source?.rqId)) return;
  const catalogue = parseChatHomeCatalogue(item.catalogue);
  const grid = parseChatHomeGrid(item.grid);
  const authorizationScope = parseChatHomeAuthorizationScope(item.authorizationScope);
  if (!questionKey || !title || !questionVersion || !source || !catalogue || !grid || !authorizationScope) return;
  const parsed: ChatHomePublishedItem = {questionKey, title, questionVersion, upstreamQuestionVersion, source, catalogue, grid, authorizationScope,
    ...(referenceOnly ? {verification} : {})};
  // Only the explicitly approved single-question identity may use the reference-only
  // unknown-revision path; every other question stays on the strict verified path.
  if (referenceOnly && (!referencePolicy || referencePolicy(parsed) !== true)) return;
  return parsed;
}

function normalizedSource(source: ChatHomeQuestionSource) {
  return {
    namespace: source.namespace,
    revision: source.revision,
    ...(source.key !== undefined ? {key: source.key} : {}),
    ...(source.paperId !== undefined ? {paperId: source.paperId} : {}),
    ...(source.rqId !== undefined ? {rqId: source.rqId} : {}),
  };
}

/**
 * The published questionVersion is bound to the whole trusted binding. Title
 * and list order are display-only and intentionally excluded.
 */
export function chatHomeBindingDigest(publisher: ChatHomePublisherClaim, item: ChatHomePublishedItem) {
  const semantic = {
    publisher: {namespace: publisher.namespace, id: publisher.id, revision: publisher.revision},
    questionKey: item.questionKey,
    questionVersion: item.questionVersion,
    upstreamQuestionVersion: item.upstreamQuestionVersion,
    source: normalizedSource(item.source),
    catalogue: {generation: item.catalogue.generation, revision: item.catalogue.revision},
    grid: {scheme: item.grid.scheme, level: item.grid.level},
    authorizationScope: {accountId: item.authorizationScope.accountId, workspaceId: item.authorizationScope.workspaceId},
    ...(item.verification === "paper_relation_only" ? {verification: item.verification} : {}),
  };
  return createHash("sha256").update(JSON.stringify(semantic)).digest("hex");
}

const bindingSeparator = "\u0000";
function versionBindingKey(questionKey: string, questionVersion: string) {
  return questionKey + bindingSeparator + questionVersion;
}

interface StoredPublication {
  publisher: ChatHomePublisherClaim;
  items: ChatHomePublishedItem[];
  versionBindings: Map<string, string>;
}

function parseStoredFile(value: unknown, referencePolicy?: ReferenceQuestionPolicy): StoredPublication | undefined {
  const file = record(value);
  if (!file || !onlyKeys(file, ["format","publisher","items","versionBindings"]) || file.format !== 1) return;
  const publisher = parsePublisher(file.publisher);
  if (!publisher || !Array.isArray(file.items) || !Array.isArray(file.versionBindings)) return;
  const items = file.items.map(item => parsePublishedItem(item, referencePolicy));
  if (items.some(item => !item)) return;
  const versionBindings = new Map<string, string>();
  for (const raw of file.versionBindings) {
    const entry = record(raw);
    if (!entry || !onlyKeys(entry, ["questionKey","questionVersion","bindingDigest"])) return;
    const questionKey = validChatHomeQuestionKey(entry.questionKey) ? entry.questionKey : undefined;
    const questionVersion = validChatHomeQuestionVersion(entry.questionVersion) ? entry.questionVersion : undefined;
    const bindingDigest = typeof entry.bindingDigest === "string" && /^[a-f0-9]{64}$/u.test(entry.bindingDigest) ? entry.bindingDigest : undefined;
    if (!questionKey || !questionVersion || !bindingDigest) return;
    const key = versionBindingKey(questionKey, questionVersion);
    const existing = versionBindings.get(key);
    if (existing !== undefined && existing !== bindingDigest) return;
    versionBindings.set(key, bindingDigest);
  }
  return {publisher, items: items as ChatHomePublishedItem[], versionBindings};
}

function readStored(filename: string, referencePolicy?: ReferenceQuestionPolicy): StoredPublication | "missing" | "corrupt" {
  let text: string;
  try { text = readFileSync(filename, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    return "corrupt";
  }
  try {
    const parsed = parseStoredFile(JSON.parse(text), referencePolicy);
    return parsed ?? "corrupt";
  } catch {
    return "corrupt";
  }
}

export function publicChatHomeQuestionItems(items: ChatHomePublishedItem[]): ChatHomeQuestionItemView[] {
  return items.flatMap(item => item.verification === "paper_relation_only" || item.source.revision === null ? [] : [{
    questionKey: item.questionKey,
    title: item.title,
    questionVersion: item.questionVersion,
    source: {namespace: item.source.namespace, revision: item.source.revision},
  }]);
}

export function publicChatHomeQuestionReferences(items: ChatHomePublishedItem[]): ChatHomeQuestionReferenceView[] {
  return items.filter(item => item.verification === "paper_relation_only").map(item => ({
    questionKey: item.questionKey,
    title: item.title,
    questionVersion: item.questionVersion,
    source: {
      namespace: item.source.namespace,
      revision: item.source.revision,
      revisionState: item.source.revision === null ? "unknown" : "provided",
    },
    catalogue: {generation: item.catalogue.generation, revision: item.catalogue.revision},
    label: "论文所列资料",
    editionLabel: item.source.revision === null || item.upstreamQuestionVersion === null ? "版次未核" : "已核",
    verification: "paper_relation_only",
  }));
}

export interface ChatHomePublicationStore {
  readonly available: boolean;
  list(scope: ChatHomeAuthorizationScope, signal?: AbortSignal, operation?: ChatHomeTrustedOperation): Promise<ChatHomePublicationList>;
  publish(scope: ChatHomeAuthorizationScope, input: unknown, signal?: AbortSignal): Promise<void>;
}

export function chatHomePublicationStore(filename: string, authority?: ChatHomePublisherAuthority,
  options: {referencePolicy?: ReferenceQuestionPolicy} = {}): ChatHomePublicationStore {
  const referencePolicy = options.referencePolicy;
  async function authorize(publisher: ChatHomePublisherClaim, scope: ChatHomeAuthorizationScope, signal?: AbortSignal) {
    if (!authority) throw new ChatHomePublicationError("UNAVAILABLE", "当前未配置可信题目发布来源。");
    try {
      return await authority.authorize(publisher, scope, signal) === true;
    } catch {
      throw new ChatHomePublicationError("UNAVAILABLE", "可信题目发布授权暂时无法核验。");
    }
  }
  async function authorizeQuestion(publisher: ChatHomePublisherClaim, scope: ChatHomeAuthorizationScope,
    item: ChatHomePublishedItem, operation: ChatHomeTrustedOperation, signal?: AbortSignal) {
    if (!authority || typeof authority.authorizeQuestion !== "function")
      throw new ChatHomePublicationError("UNAVAILABLE", "当前未配置可信题目操作授权来源。");
    try {
      return await authority.authorizeQuestion({
        publisher: {namespace: publisher.namespace, id: publisher.id, revision: publisher.revision},
        scope: {accountId: scope.accountId, workspaceId: scope.workspaceId},
        questionKey: item.questionKey,
        questionVersion: item.questionVersion,
        upstreamQuestionVersion: item.upstreamQuestionVersion,
        source: normalizedSource(item.source),
        catalogue: {generation: item.catalogue.generation, revision: item.catalogue.revision},
        grid: {scheme: item.grid.scheme, level: item.grid.level},
        operation,
        ...(signal !== undefined ? {signal} : {}),
      }) === true;
    } catch {
      throw new ChatHomePublicationError("UNAVAILABLE", "可信题目操作授权暂时无法核验。");
    }
  }
  const listOperations = new Set<ChatHomeTrustedOperation>(["chat-home.trusted-card.read", "chat-home.question.materials"]);

  return {
    available: !!authority,
    async list(scope, signal, operation = "chat-home.trusted-card.read") {
      if (!authority) return {status: "unavailable"};
      if (!listOperations.has(operation)) return {status: "unavailable"};
      const currentScope = parseChatHomeAuthorizationScope(scope);
      if (!currentScope) return {status: "unavailable"};
      const stored = readStored(filename, referencePolicy);
      if (stored === "corrupt") return {status: "unavailable"};
      if (stored === "missing") return {status: "ok", items: []};
      const allowed = await authorize(stored.publisher, currentScope, signal);
      if (!allowed) return {status: "ok", items: []};
      const keyCounts = new Map<string, number>();
      for (const item of stored.items) keyCounts.set(item.questionKey, (keyCounts.get(item.questionKey) ?? 0) + 1);
      const items: ChatHomePublishedItem[] = [];
      for (const item of stored.items) {
        if (keyCounts.get(item.questionKey) !== 1) continue;
        if (!sameChatHomeAuthorizationScope(item.authorizationScope, currentScope)) continue;
        const digest = chatHomeBindingDigest(stored.publisher, item);
        if (stored.versionBindings.get(versionBindingKey(item.questionKey, item.questionVersion)) !== digest) continue;
        try {
          if (!await authorizeQuestion(stored.publisher, currentScope, item, operation, signal)) continue;
        } catch {
          return {status: "unavailable"};
        }
        items.push(item);
      }
      return {status: "ok", items};
    },
    async publish(scope, input, signal) {
      if (!authority) throw new ChatHomePublicationError("UNAVAILABLE", "当前未配置可信题目发布来源。");
      const currentScope = parseChatHomeAuthorizationScope(scope);
      if (!currentScope) throw new ChatHomePublicationError("INVALID", "题目发布的授权范围无效。");
      const raw = record(input);
      if (!raw || !onlyKeys(raw, ["publisher","items"])) throw new ChatHomePublicationError("INVALID", "可信题目发布输入无效。");
      const publisher = parsePublisher(raw.publisher);
      if (!publisher) throw new ChatHomePublicationError("INVALID", "题目发布者身份或依据无效。");
      if (!await authorize(publisher, currentScope, signal)) throw new ChatHomePublicationError("UNAUTHORIZED", "当前发布者无权为这个账号或工作区发布题目。");
      if (!Array.isArray(raw.items) || raw.items.length > maxPublishedItems) throw new ChatHomePublicationError("INVALID", "题目发布条目数量无效。");
      const items = raw.items.map(item => parsePublishedItem(item, referencePolicy));
      if (items.some(item => !item)) throw new ChatHomePublicationError("INVALID", "题目绑定缺少来源、目录代次、网格口径或版本。");
      const seenKeys = new Set<string>();
      for (const item of items as ChatHomePublishedItem[]) {
        if (seenKeys.has(item.questionKey)) throw new ChatHomePublicationError("INVALID", "同一题目键不能重复发布。");
        seenKeys.add(item.questionKey);
        if (!sameChatHomeAuthorizationScope(item.authorizationScope, currentScope))
          throw new ChatHomePublicationError("UNAUTHORIZED", "题目绑定的授权范围与当前发布范围不一致。");
        if (!await authorizeQuestion(publisher, currentScope, item, "chat-home.trusted-card.publish", signal))
          throw new ChatHomePublicationError("UNAUTHORIZED", "当前账号或工作区无权发布该题目。");
      }
      const existing = readStored(filename, referencePolicy);
      if (existing === "corrupt") throw new ChatHomePublicationError("CORRUPT", "已保存的可信题目绑定无法读取，未覆盖。");
      const versionBindings = new Map(existing === "missing" ? [] : existing.versionBindings);
      for (const item of items as ChatHomePublishedItem[]) {
        const digest = chatHomeBindingDigest(publisher, item);
        const key = versionBindingKey(item.questionKey, item.questionVersion);
        const previous = versionBindings.get(key);
        if (previous !== undefined && previous !== digest)
          throw new ChatHomePublicationError("CONFLICT", "同一题目发布版次不能绑定到变化后的来源、题版、目录或授权范围，请更换版次或撤销。");
        versionBindings.set(key, digest);
      }
      const file = {
        format: 1,
        publisher,
        items,
        versionBindings: [...versionBindings.entries()].map(([key, bindingDigest]) => {
          const separator = key.indexOf(bindingSeparator);
          return {questionKey: key.slice(0, separator), questionVersion: key.slice(separator + 1), bindingDigest};
        }).sort((a, b) => a.questionKey.localeCompare(b.questionKey) || a.questionVersion.localeCompare(b.questionVersion)),
      };
      mkdirSync(path.dirname(filename), {recursive: true});
      const temporary = filename + "." + randomUUID();
      try {
        writeFileSync(temporary, JSON.stringify(file, null, 2) + "\n", {mode: 0o600});
        renameSync(temporary, filename);
      } finally {
        rmSync(temporary, {force: true});
      }
    },
  };
}
