import { randomInt, randomBytes } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import type {
  ChatHomePublicQuestionCards,
  ChatHomePublicQuestionReferences,
  ChatHomePublicQuestionRotation,
} from "./chat-home";
import type { ChatHomeQuestionAnchor, ChatHomeQuestionReferenceView } from "./chat-home-publication";
import { chatHomeE1604CatalogueHeaderSourceFromProjection } from "./chat-home-e1604-sources";
import type { ChatHomeE1604CatalogueHeaderSource } from "./chat-home-e1604-wiring";
import {
  validateProductCatalogueHead,
} from "./discovery-question-membership-policy";
import { discoveryPaperProjection, type ProjectionQuery } from "./spatial-paper-sync";

export const chatHomePublicEnableEnv = "ONEEARTH_CHAT_HOME_PUBLIC_QUESTIONS" as const;
export const chatHomePublicMaterialsRoute = "/api/chat-home/questions/:questionKey/materials";
export const chatHomePublicRotationRoute = "/api/chat-home/rotation";

export type ChatHomePublicQuestionAnchor = ChatHomeQuestionAnchor;

export interface ChatHomePublicQuestionEntry {
  questionKey: string;
  questionVersion: string;
  title: string;
  paperId: string;
  rqId: string;
  /** Optional public geometry for this exact question, supplied by the main same-generation index. */
  anchors?: readonly ChatHomePublicQuestionAnchor[];
}

export interface ChatHomePublicQuestionSelection {
  readonly questionKey: string;
  readonly questionVersion: string;
  readonly title: string;
}

export interface ChatHomePublicQuestionEntriesSnapshot {
  entries: readonly ChatHomePublicQuestionEntry[];
  /** Publication/snapshot revision for this controlled entries generation; distinct from source revision and catalogue head. */
  revision: string;
  /** Exact read-only catalogue head generation/revision this snapshot was produced from. */
  head: { generation: string; revision: string };
}

export type ChatHomePublicQuestionEntriesSource = (
  signal?: AbortSignal,
) => Promise<ChatHomePublicQuestionEntriesSnapshot>;

export interface ChatHomePublicQuestionListedMaterial {
  name: string;
  versionStatus: "unverified";
}

export interface ChatHomePublicQuestionProjection {
  paperListedMaterials: readonly ChatHomePublicQuestionListedMaterial[];
  /** Present only when the provider has independently verified legal rows but the overall count is partial/unknown. */
  partial?: true;
}

export type ChatHomePublicQuestionProvider = (
  selected: ChatHomePublicQuestionSelection,
  options?: { signal?: AbortSignal },
) => Promise<ChatHomePublicQuestionProjection>;

export interface ChatHomePublicOptions {
  /** Main-composition on-demand current-generation entries snapshot source. */
  entriesSource?: ChatHomePublicQuestionEntriesSource;
  /** Same-generation metadata-only entries source (no spatial/anchor loading) for materials detail. */
  entriesSourceWithoutAnchors?: ChatHomePublicQuestionEntriesSource;
  /** Injected discovery public provider; only selected + {signal} are passed. */
  provider?: ChatHomePublicQuestionProvider;
  /** Read-only catalogue head provider; defaults to discoveryPaperProjection() through the existing adapter. */
  catalogueHeaderSource?: ChatHomeE1604CatalogueHeaderSource;
  catalogueProjection?: ProjectionQuery;
}

export interface ChatHomePublic {
  readonly enabled: boolean;
  readonly route: string;
  readonly rotationRoute: string;
  readonly getMaterials: RequestHandler;
  readonly getRotation: RequestHandler;
  /** Present only when explicitly enabled with accounts disabled; safe for workspaceFiles passthrough. */
  readonly questionReferences?: ChatHomePublicQuestionReferences;
}

export function chatHomePublicEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[chatHomePublicEnableEnv] === "1" &&
    env.ONEEARTH_ACCOUNTS_ENABLED !== "1";
}

const PUBLIC_SCOPE = "public:accounts-disabled";
const BATCH_SIZE = 12;
const ROTATION_IDLE_TTL_MS = 10 * 60 * 1000;
const MAX_ROUNDS = 64;
const MAX_CURSORS = 64;
const MAX_TOMBSTONES = 256;
const HEAD_TIMEOUT_MS = 12000;
const ENTRIES_TIMEOUT_MS = 15000;
const PROVIDER_TIMEOUT_MS = 15000;
const MAX_KEY_LENGTH = 2000;
const MAX_QUESTION_KEY_LENGTH = 50000;
const MAX_ANCHORS = 8;
const MAX_TITLE_LENGTH = 2000;
const MAX_REVISION_LENGTH = 1000;
const controlCharacters = /[\u0000-\u001f\u007f]/;
const questionVersionPattern = /^[A-Za-z0-9._-]+$/;
const cursorPattern = /^[a-f0-9]{64}$/;

type Catalogue = { generation: string; revision: string };

interface NormalizedEntry extends ChatHomePublicQuestionEntry {
  readonly paperId: string;
  readonly rqId: string;
  readonly anchors?: readonly ChatHomeQuestionAnchor[];
}

interface NormalizedSnapshot {
  entries: readonly NormalizedEntry[];
  revision: string;
  head: Catalogue;
  byKey: ReadonlyMap<string, NormalizedEntry>;
}

interface RotationRound {
  id: string;
  publicationRevision: string;
  head: Catalogue;
  entries: readonly NormalizedEntry[];
  order: readonly number[];
  scope: string;
  createdAt: number;
  expiresAt: number;
}

interface RotationCursor {
  roundId: string;
  position: number;
  publicationRevision: string;
  total: number;
  head: Catalogue;
  scope: string;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validRawText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength && !controlCharacters.test(value);
}

function validTitle(value: unknown): value is string {
  return validRawText(value, MAX_TITLE_LENGTH) && value.trim().length > 0;
}

function validIdValue(value: unknown): value is string {
  return validRawText(value, MAX_KEY_LENGTH);
}

function validQuestionVersion(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_KEY_LENGTH &&
    questionVersionPattern.test(value);
}

function normalizeAnchors(raw: unknown): readonly ChatHomeQuestionAnchor[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const anchors: ChatHomeQuestionAnchor[] = [];
  for (const value of raw) {
    if (anchors.length >= MAX_ANCHORS) break;
    if (!isRecord(value)) continue;
    const keys = Object.keys(value);
    if (keys.length !== 3 || !Object.hasOwn(value, "point") || !Object.hasOwn(value, "kind") ||
        !Object.hasOwn(value, "group")) continue;
    const point = value.point;
    if (!Array.isArray(point) || point.length !== 2) continue;
    const longitude = point[0], latitude = point[1];
    if (typeof longitude !== "number" || !Number.isFinite(longitude) ||
        typeof latitude !== "number" || !Number.isFinite(latitude)) continue;
    const kind = value.kind;
    if (kind !== "point" && kind !== "coverage") continue;
    const group = value.group;
    if (typeof group !== "number" || !Number.isInteger(group) || group < 0 || group > 7) continue;
    const key = JSON.stringify([longitude, latitude, kind, group]);
    if (seen.has(key)) continue;
    seen.add(key);
    anchors.push(Object.freeze({ point: [longitude, latitude] as [number, number], kind, group }));
  }
  return anchors.length ? Object.freeze(anchors) : undefined;
}

function mergeAnchors(
  first?: readonly ChatHomeQuestionAnchor[],
  second?: readonly ChatHomeQuestionAnchor[],
): readonly ChatHomeQuestionAnchor[] | undefined {
  if (!first?.length && !second?.length) return undefined;
  return normalizeAnchors([...(first ?? []), ...(second ?? [])]);
}

function freezeEntry(
  core: Pick<NormalizedEntry, "questionKey" | "questionVersion" | "title" | "paperId" | "rqId">,
  anchors?: readonly ChatHomeQuestionAnchor[],
): NormalizedEntry {
  return Object.freeze({
    questionKey: core.questionKey,
    questionVersion: core.questionVersion,
    title: core.title,
    paperId: core.paperId,
    rqId: core.rqId,
    ...(anchors?.length ? { anchors } : {}),
  });
}

function parseEntry(value: unknown): NormalizedEntry | undefined {
  if (!isRecord(value)) return undefined;
  const { questionKey, questionVersion, title, paperId, rqId } = value;
  if (!validRawText(questionKey, MAX_QUESTION_KEY_LENGTH) || !validQuestionVersion(questionVersion) ||
      !validTitle(title) || !validIdValue(paperId) || !validIdValue(rqId)) return undefined;
  return freezeEntry({ questionKey, questionVersion, title, paperId, rqId }, normalizeAnchors(value.anchors));
}

function sameEntry(a: NormalizedEntry, b: NormalizedEntry): boolean {
  return a.questionKey === b.questionKey && a.questionVersion === b.questionVersion &&
    a.title === b.title && a.paperId === b.paperId && a.rqId === b.rqId;
}

function stableKey(entry: Pick<NormalizedEntry, "paperId" | "rqId">): string {
  return JSON.stringify([entry.paperId, entry.rqId]);
}

function normalizeSnapshot(raw: unknown): NormalizedSnapshot | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.entries) || !validRawText(raw.revision, MAX_REVISION_LENGTH)) {
    return undefined;
  }
  if (!isRecord(raw.head)) return undefined;
  const headKeys = Object.keys(raw.head);
  if (headKeys.length !== 2 || !Object.hasOwn(raw.head, "generation") || !Object.hasOwn(raw.head, "revision")) {
    return undefined;
  }
  const { generation, revision } = raw.head;
  if (!validRawText(generation, MAX_REVISION_LENGTH) || !validRawText(revision, MAX_REVISION_LENGTH)) {
    return undefined;
  }
  const byStable = new Map<string, NormalizedEntry>();
  const byKey = new Map<string, NormalizedEntry>();
  for (const item of raw.entries) {
    const entry = parseEntry(item);
    if (!entry) return undefined;
    const stable = stableKey(entry);
    const prior = byStable.get(stable);
    if (prior) {
      if (!sameEntry(prior, entry)) return undefined;
      const merged = freezeEntry(prior, mergeAnchors(prior.anchors, entry.anchors));
      byStable.set(stable, merged);
      byKey.set(entry.questionKey, merged);
      continue;
    }
    if (byKey.has(entry.questionKey)) return undefined;
    byStable.set(stable, entry);
    byKey.set(entry.questionKey, entry);
  }
  const entries = Object.freeze([...byStable.values()]);
  return {
    entries,
    revision: raw.revision,
    head: Object.freeze({ generation, revision }),
    byKey,
  };
}

async function runWithSignal<T>(
  work: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("aborted"));
    if (combined.aborted) onAbort();
    else combined.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => work(combined)), aborted]);
  } finally {
    if (onAbort) combined.removeEventListener("abort", onAbort);
  }
}

async function readCatalogueHead(
  source: ChatHomeE1604CatalogueHeaderSource,
  signal?: AbortSignal,
): Promise<Catalogue | undefined> {
  try {
    const raw = await runWithSignal(current => source.current(current), signal, HEAD_TIMEOUT_MS);
    if (!isRecord(raw)) return undefined;
    if (typeof raw.generation !== "string" || raw.generation.length === 0 ||
        typeof raw.revision !== "string" || raw.revision.length === 0) return undefined;
    const catalogue = { generation: raw.generation, revision: raw.revision };
    if (!validateProductCatalogueHead(raw, catalogue)) return undefined;
    return catalogue;
  } catch {
    return undefined;
  }
}

async function readEntriesSnapshot(
  source: ChatHomePublicQuestionEntriesSource,
  signal?: AbortSignal,
): Promise<NormalizedSnapshot | undefined> {
  try {
    const raw = await runWithSignal(current => source(current), signal, ENTRIES_TIMEOUT_MS);
    return normalizeSnapshot(raw);
  } catch {
    return undefined;
  }
}

function sameCatalogue(a: Catalogue, b: Catalogue): boolean {
  return a.generation === b.generation && a.revision === b.revision;
}

function questionReference(entry: NormalizedEntry, catalogue: Catalogue): ChatHomeQuestionReferenceView {
  return {
    questionKey: entry.questionKey,
    title: entry.title,
    questionVersion: entry.questionVersion,
    source: { namespace: "earthnano", revision: null, revisionState: "unknown" },
    catalogue: { generation: catalogue.generation, revision: catalogue.revision },
    label: "论文所列资料",
    editionLabel: "版次未核",
    verification: "paper_relation_only",
    ...(entry.anchors?.length ? {
      anchors: entry.anchors.map(anchor => ({
        point: [anchor.point[0], anchor.point[1]] as [number, number],
        kind: anchor.kind,
        group: anchor.group,
      })),
    } : {}),
  };
}

function selectionFor(entry: NormalizedEntry): ChatHomePublicQuestionSelection {
  return Object.freeze({
    questionKey: entry.questionKey,
    questionVersion: entry.questionVersion,
    title: entry.title,
  });
}

function parsePublicProjection(raw: unknown): ChatHomePublicQuestionProjection {
  if (!isRecord(raw)) throw new Error("public_projection_invalid");
  const topKeys = Object.keys(raw);
  if (!Object.hasOwn(raw, "paperListedMaterials") ||
      topKeys.some(key => key !== "paperListedMaterials" && key !== "partial") ||
      topKeys.length < 1 || topKeys.length > 2) {
    throw new Error("public_projection_invalid");
  }
  if (Object.hasOwn(raw, "partial") && raw.partial !== true) {
    throw new Error("public_projection_invalid");
  }
  const entries = raw.paperListedMaterials;
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("public_projection_invalid");
  const listed: ChatHomePublicQuestionListedMaterial[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) throw new Error("public_projection_invalid");
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !Object.hasOwn(entry, "name") || !Object.hasOwn(entry, "versionStatus") ||
        entry.versionStatus !== "unverified" || typeof entry.name !== "string" ||
        entry.name.trim().length === 0 || controlCharacters.test(entry.name)) {
      throw new Error("public_projection_invalid");
    }
    listed.push({ name: entry.name, versionStatus: "unverified" });
  }
  return Object.hasOwn(raw, "partial")
    ? { paperListedMaterials: listed, partial: true }
    : { paperListedMaterials: listed };
}

function sendError(res: Response, status: number, error: string): void {
  if (res.destroyed || res.headersSent) return;
  res.set("Cache-Control", "no-store").status(status).json({ error });
}

function parseQuestionVersionQuery(
  req: Request,
  expected: string,
): { ok: true } | { ok: false; status: 400 | 409; error: string } {
  const original = typeof req.originalUrl === "string" ? req.originalUrl : req.url;
  const questionMark = original.indexOf("?");
  if (questionMark < 0) return { ok: false, status: 400, error: "同题资料查询只接受一个有效题版。" };
  const rawQuery = original.slice(questionMark + 1);
  const parts = rawQuery.split("&");
  if (!rawQuery || parts.length !== 1) {
    return { ok: false, status: 400, error: "同题资料查询只接受一个有效题版。" };
  }
  const part = parts[0];
  const equals = part.indexOf("=");
  if (equals <= 0) return { ok: false, status: 400, error: "同题资料查询只接受一个有效题版。" };
  const rawKey = part.slice(0, equals);
  const rawValue = part.slice(equals + 1);
  if (rawKey !== "questionVersion" || !questionVersionPattern.test(rawValue) || rawValue.length > MAX_KEY_LENGTH) {
    return { ok: false, status: 400, error: "同题资料查询只接受一个有效题版。" };
  }
  if (rawValue !== expected) {
    return { ok: false, status: 409, error: "题目版次已更新或失效，请重新读取首页问题。" };
  }
  const keys = Object.keys(req.query ?? {});
  if (keys.length !== 1 || keys[0] !== "questionVersion" ||
      typeof req.query.questionVersion !== "string" || req.query.questionVersion !== expected) {
    return { ok: false, status: 400, error: "同题资料查询只接受一个有效题版。" };
  }
  return { ok: true };
}

function parseRotationCursorQuery(req: Request): { ok: true; cursor: string } | { ok: false; status: 400; error: string } {
  const original = typeof req.originalUrl === "string" ? req.originalUrl : req.url;
  const questionMark = original.indexOf("?");
  if (questionMark < 0) return { ok: false, status: 400, error: "轮播游标无效。" };
  const rawQuery = original.slice(questionMark + 1);
  const parts = rawQuery.split("&");
  if (!rawQuery || parts.length !== 1) return { ok: false, status: 400, error: "轮播游标无效。" };
  const part = parts[0];
  const equals = part.indexOf("=");
  if (equals <= 0) return { ok: false, status: 400, error: "轮播游标无效。" };
  const rawKey = part.slice(0, equals);
  const rawValue = part.slice(equals + 1);
  if (rawKey !== "cursor" || !cursorPattern.test(rawValue)) {
    return { ok: false, status: 400, error: "轮播游标无效。" };
  }
  const keys = Object.keys(req.query ?? {});
  if (keys.length !== 1 || keys[0] !== "cursor" ||
      typeof req.query.cursor !== "string" || req.query.cursor !== rawValue) {
    return { ok: false, status: 400, error: "轮播游标无效。" };
  }
  return { ok: true, cursor: rawValue };
}

function shuffledOrder(entries: readonly NormalizedEntry[], tailKey?: string): number[] {
  const order = entries.map((_, index) => index);
  for (let end = order.length - 1; end > 0; end--) {
    const pick = randomInt(end + 1);
    [order[end], order[pick]] = [order[pick], order[end]];
  }
  if (order.length > 1 && tailKey && stableKey(entries[order[0]]) === tailKey) {
    const swap = randomInt(1, order.length);
    [order[0], order[swap]] = [order[swap], order[0]];
  }
  return order;
}

export function createPublicQuestions(options: ChatHomePublicOptions = {}): ChatHomePublic {
  const entriesSource = typeof options.entriesSource === "function" ? options.entriesSource : undefined;
  const metadataEntriesSource = typeof options.entriesSourceWithoutAnchors === "function"
    ? options.entriesSourceWithoutAnchors : entriesSource;
  const enabled = chatHomePublicEnabled() && entriesSource !== undefined;
  const headerSource = options.catalogueHeaderSource ??
    chatHomeE1604CatalogueHeaderSourceFromProjection(options.catalogueProjection ?? discoveryPaperProjection());
  const provider = options.provider;

  const rounds = new Map<string, RotationRound>();
  const cursors = new Map<string, RotationCursor>();
  const tombstones = new Map<string, number>();
  let latestRevision: string | undefined;
  let lastServedTailKey: string | undefined;

  function rememberTombstone(token: string, now: number): void {
    tombstones.set(token, now + ROTATION_IDLE_TTL_MS);
    prune(now);
  }

  function invalidateRound(roundId: string, now: number): void {
    for (const [token, cursor] of [...cursors]) {
      if (cursor.roundId === roundId) {
        tombstones.set(token, now + ROTATION_IDLE_TTL_MS);
        cursors.delete(token);
      }
    }
    rounds.delete(roundId);
  }

  function prune(now: number): void {
    for (const [id, round] of [...rounds]) {
      if (round.expiresAt <= now) {
        invalidateRound(id, now);
      }
    }
    for (const [token, cursor] of [...cursors]) {
      if (cursor.expiresAt <= now) {
        tombstones.set(token, now + ROTATION_IDLE_TTL_MS);
        cursors.delete(token);
      }
    }
    for (const [token, expiresAt] of [...tombstones]) {
      if (expiresAt <= now) tombstones.delete(token);
    }
    while (rounds.size > MAX_ROUNDS) {
      const oldest = rounds.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      invalidateRound(oldest, now);
    }
    while (cursors.size > MAX_CURSORS) {
      const oldest = cursors.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      tombstones.set(oldest, now + ROTATION_IDLE_TTL_MS);
      cursors.delete(oldest);
    }
    while (tombstones.size > MAX_TOMBSTONES) {
      const oldest = tombstones.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      tombstones.delete(oldest);
    }
  }

  function createCursor(round: RotationRound, position: number, now: number): string {
    const token = randomBytes(32).toString("hex");
    cursors.set(token, {
      roundId: round.id,
      position,
      publicationRevision: round.publicationRevision,
      total: round.entries.length,
      head: { generation: round.head.generation, revision: round.head.revision },
      scope: PUBLIC_SCOPE,
      expiresAt: round.expiresAt,
    });
    prune(now);
    return token;
  }

  function createRound(snapshot: NormalizedSnapshot, now: number): RotationRound {
    const round: RotationRound = {
      id: randomBytes(16).toString("hex"),
      publicationRevision: snapshot.revision,
      head: { generation: snapshot.head.generation, revision: snapshot.head.revision },
      entries: snapshot.entries,
      order: shuffledOrder(snapshot.entries, lastServedTailKey),
      scope: PUBLIC_SCOPE,
      createdAt: now,
      expiresAt: now + ROTATION_IDLE_TTL_MS,
    };
    rounds.set(round.id, round);
    prune(now);
    return round;
  }

  function issueBatch(round: RotationRound, position: number, now: number): ChatHomePublicQuestionCards | undefined {
    if (!Number.isSafeInteger(position) || position < 0 || position >= round.order.length) return undefined;
    const end = Math.min(position + BATCH_SIZE, round.order.length);
    const questionReferences: ChatHomeQuestionReferenceView[] = [];
    for (let index = position; index < end; index++) {
      const entry = round.entries[round.order[index]];
      questionReferences.push(questionReference(entry, round.head));
    }
    const nextPosition = end;
    const final = nextPosition >= round.order.length;
    // Sliding idle TTL: every successfully served page refreshes the round and its next cursor.
    round.expiresAt = now + ROTATION_IDLE_TTL_MS;
    let nextCursor: string | null = null;
    if (!final) nextCursor = createCursor(round, nextPosition, now);
    if (final) lastServedTailKey = stableKey(round.entries[round.order[end - 1]]);
    if (final) rounds.delete(round.id);
    const questionRotation: ChatHomePublicQuestionRotation = {
      total: round.entries.length,
      revision: round.publicationRevision,
      nextCursor,
    };
    return { questionReferences, questionRotation };
  }

  async function readValidatedSnapshot(
    signal: AbortSignal | undefined,
  ): Promise<{ snapshot: NormalizedSnapshot; head: Catalogue } | "head_unavailable" | "mismatch" | undefined> {
    if (!entriesSource) return undefined;
    const snapshot = await readEntriesSnapshot(entriesSource, signal);
    if (!snapshot) return undefined;
    const head = await readCatalogueHead(headerSource, signal);
    if (!head) return "head_unavailable";
    if (!sameCatalogue(head, snapshot.head)) return "mismatch";
    return { snapshot, head };
  }

  const questionReferences: ChatHomePublicQuestionReferences | undefined = enabled
    ? async (signal?: AbortSignal): Promise<ChatHomePublicQuestionCards | undefined> => {
        if (!chatHomePublicEnabled()) return undefined;
        const loaded = await readValidatedSnapshot(signal);
        if (!loaded || typeof loaded === "string") return undefined;
        latestRevision = loaded.snapshot.revision;
        if (loaded.snapshot.entries.length === 0) return undefined;
        const now = Date.now();
        prune(now);
        const round = createRound(loaded.snapshot, now);
        return issueBatch(round, 0, now);
      }
    : undefined;

  async function handleGetRotation(req: Request, res: Response): Promise<void> {
    if (!enabled || !chatHomePublicEnabled()) { sendError(res, 404, "未找到对应接口。"); return; }
    if (req.method !== "GET") {
      if (!res.destroyed && !res.headersSent) res.set("Allow", "GET");
      sendError(res, 405, "仅支持只读 GET。");
      return;
    }
    const parsed = parseRotationCursorQuery(req);
    if (!parsed.ok) { sendError(res, parsed.status, parsed.error); return; }

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      const now = Date.now();
      prune(now);
      const token = parsed.cursor;
      const cursor = cursors.get(token);
      if (!cursor) {
        if (tombstones.has(token)) { sendError(res, 409, "轮播已过期或失效，请重新读取首页问题。"); return; }
        sendError(res, 400, "轮播游标无效。");
        return;
      }
      if (cursor.expiresAt <= now || cursor.scope !== PUBLIC_SCOPE) {
        cursors.delete(token);
        rememberTombstone(token, now);
        sendError(res, 409, "轮播已过期或失效，请重新读取首页问题。");
        return;
      }
      const round = rounds.get(cursor.roundId);
      if (!round || round.expiresAt <= now || round.scope !== PUBLIC_SCOPE ||
          round.publicationRevision !== cursor.publicationRevision ||
          round.entries.length !== cursor.total ||
          !sameCatalogue(round.head, cursor.head) ||
          (latestRevision !== undefined && round.publicationRevision !== latestRevision) ||
          cursor.position <= 0 || cursor.position >= round.order.length) {
        if (round) invalidateRound(round.id, now);
        else { cursors.delete(token); rememberTombstone(token, now); }
        sendError(res, 409, "轮播已过期或失效，请重新读取首页问题。");
        return;
      }
      // Consume before awaiting the head check so a concurrent replay cannot receive the same page.
      cursors.delete(token);
      try {
        const loaded = await readValidatedSnapshot(controller.signal);
        if (res.destroyed) return;
        if (!loaded || loaded === "head_unavailable") {
          const stillNow = Date.now();
          const stillRound = rounds.get(round.id);
          if (stillRound && cursor.expiresAt > stillNow) cursors.set(token, cursor);
          sendError(res, 503, "当前题目来源暂不可用。");
          return;
        }
        if (loaded === "mismatch" || !sameCatalogue(loaded.head, round.head) ||
            loaded.snapshot.revision !== round.publicationRevision ||
            loaded.snapshot.entries.length !== round.entries.length ||
            loaded.snapshot.entries.some((item, index) => !sameEntry(item, round.entries[index])) ||
            (latestRevision !== undefined && round.publicationRevision !== latestRevision)) {
          rememberTombstone(token, now);
          invalidateRound(round.id, now);
          sendError(res, 409, "轮播已过期或失效，请重新读取首页问题。");
          return;
        }
        round.entries = loaded.snapshot.entries;
        const snapshot = issueBatch(round, cursor.position, Date.now());
        if (!snapshot) {
          rememberTombstone(token, now);
          invalidateRound(round.id, now);
          sendError(res, 409, "轮播已过期或失效，请重新读取首页问题。");
          return;
        }
        rememberTombstone(token, Date.now());
        if (!res.destroyed && !res.headersSent) {
          res.set("Cache-Control", "no-store").status(200).json(snapshot);
        }
      } catch {
        sendError(res, 503, "当前题目来源暂不可用。");
      }
    } finally {
      res.off("close", abort);
    }
  }

  async function invokeProvider(entry: NormalizedEntry, signal: AbortSignal): Promise<unknown> {
    if (!provider) throw new Error("provider_missing");
    const selected = selectionFor(entry);
    return await runWithSignal(current => provider(selected, { signal: current }),
      signal, PROVIDER_TIMEOUT_MS);
  }

  async function handleGetMaterials(req: Request, res: Response): Promise<void> {
    if (!enabled || !chatHomePublicEnabled()) { sendError(res, 404, "未找到对应接口。"); return; }
    if (req.method !== "GET") {
      if (!res.destroyed && !res.headersSent) res.set("Allow", "GET");
      sendError(res, 405, "仅支持只读 GET。");
      return;
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      const first = await readCatalogueHead(headerSource, controller.signal);
      if (!first) { sendError(res, 503, "当前题目来源暂不可用。"); return; }
      if (res.destroyed) return;
      if (!metadataEntriesSource) { sendError(res, 404, "未找到对应接口。"); return; }
      const snapshot = await readEntriesSnapshot(metadataEntriesSource, controller.signal);
      if (!snapshot) { sendError(res, 503, "题目来源暂不可用。"); return; }
      if (!sameCatalogue(snapshot.head, first)) {
        sendError(res, 409, "题目版次已更新或失效，请重新读取首页问题。");
        return;
      }
      latestRevision = snapshot.revision;
      if (res.destroyed) return;
      const requestedQuestionKey = req.params.questionKey;
      if (typeof requestedQuestionKey !== "string") {
        sendError(res, 404, "题目不存在或当前不可见。");
        return;
      }
      const entry = snapshot.byKey.get(requestedQuestionKey);
      if (!entry) {
        sendError(res, 404, "题目不存在或当前不可见。");
        return;
      }
      const version = parseQuestionVersionQuery(req, entry.questionVersion);
      if (!version.ok) { sendError(res, version.status, version.error); return; }
      if (!provider) { sendError(res, 503, "同题资料权威来源暂不可用。"); return; }

      let projection: ChatHomePublicQuestionProjection;
      try {
        const raw = await invokeProvider(entry, controller.signal);
        projection = parsePublicProjection(raw);
      } catch {
        sendError(res, 503, "同题资料权威来源暂不可用。");
        return;
      }
      if (res.destroyed) return;
      const second = await readCatalogueHead(headerSource, controller.signal);
      if (!second) { sendError(res, 503, "当前题目来源暂不可用。"); return; }
      if (!sameCatalogue(second, first) || !sameCatalogue(second, snapshot.head)) {
        sendError(res, 409, "题目版次已更新或失效，请重新读取首页问题。");
        return;
      }
      if (res.destroyed || res.headersSent) return;
      res.set("Cache-Control", "no-store").status(200).json({
        questionKey: entry.questionKey,
        questionVersion: entry.questionVersion,
        source: { namespace: "earthnano", revision: null },
        catalogue: { generation: second.generation, revision: second.revision },
        members: [],
        paperListedMaterials: projection.paperListedMaterials,
        ...(projection.partial ? { partial: true } : {}),
        complete: false,
        grid: { scheme: "h3", level: 2 },
        counts: { materials: null, locatedMaterials: null, cells: null },
      });
    } finally {
      res.off("close", abort);
    }
  }

  const getMaterials: RequestHandler = (req, res) => {
    void handleGetMaterials(req, res).catch(() => {
      sendError(res, 503, "同题资料权威来源暂不可用。");
    });
  };

  const getRotation: RequestHandler = (req, res) => {
    void handleGetRotation(req, res).catch(() => {
      sendError(res, 503, "当前题目来源暂不可用。");
    });
  };

  return {
    enabled,
    route: chatHomePublicMaterialsRoute,
    rotationRoute: chatHomePublicRotationRoute,
    getMaterials,
    getRotation,
    ...(questionReferences ? { questionReferences } : {}),
  };
}
