import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {queryPapers} from "./discovery-a2a-client";
import type {PaperQueryOutput} from "./discovery-materials-contract";
import {discoveryPaperProjection} from "./spatial-paper-sync";
import {chatHomeE1604CatalogueHeaderSourceFromProjection} from "./chat-home-e1604-sources";
import {
  curatedQuestionCatalogSchema, curatedQuestionKeyFor, parseCuratedQuestionCatalog,
  type CuratedQuestionGrant, type CuratedQuestionRecord,
} from "./discovery-question-membership-curated";
import {publicListedNameDigest, publicListedUsageIdentityDigest} from "./discovery-question-membership-public-listed";
import {createCuratedQuestionPaperListedProvider} from "./discovery-question-membership-curated-provider";
import {questionMembershipProductPolicy} from "./discovery-question-membership-policy";
import type {PaperRecord} from "../src/domain/paper-record";

type Head = {generation: string; revision: string; publishedCount: number};
type Candidate = {
  paperId: string; rqId: string;
  titles: Set<string>;
  grants: Map<string, CuratedQuestionGrant>;
  datasetKeys: Set<string>;
};
type Published = CuratedQuestionRecord & {title: string};
type Supplement = {record: Published; prefix: string};

export const questionAnchorsPath = "/internal/paper/question-anchors" as const;
export const questionAnchorsMaxBatchBytes = 2 * 1024 * 1024;

export interface QuestionAnchorsHead {
  generation: string;
  revision: string;
}

export interface QuestionAnchorsRequestQuestion {
  questionKey: string;
  members: {dsKey: string; id: string}[];
}

export interface QuestionAnchorsRequest {
  head: QuestionAnchorsHead;
  questions: QuestionAnchorsRequestQuestion[];
}

export interface QuestionAnchorsAnchor {
  point: [number, number];
  kind: "point" | "coverage";
  group: number;
}

export interface QuestionAnchorsResponseQuestion {
  questionKey: string;
  anchors: QuestionAnchorsAnchor[];
}

export interface QuestionAnchorsResponse {
  head: QuestionAnchorsHead;
  questions: QuestionAnchorsResponseQuestion[];
}

export interface QuestionAnchorsClientOptions {
  origin?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

export interface QuestionAnchorsClient {
  fetch(request: QuestionAnchorsRequest, signal?: AbortSignal): Promise<QuestionAnchorsResponse | undefined>;
}

const QUESTION_ANCHORS_TIMEOUT_MS = 5000;
const NEGATIVE_CACHE_BASE_MS = 15000;
const NEGATIVE_CACHE_MAX_MS = 60000;
const NEGATIVE_CACHE_LIMIT = 64;
const MAX_QUESTION_ANCHORS = 8;
const controlCharacters = /[\x00-\x1f\x7f]/;

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const valid = (text: string, limit = 1000) =>
  !!text && text.length <= limit && !controlCharacters.test(text) && text === text.trim();
const sameHead = (first: Head, last: Head) => first.generation === last.generation &&
  first.revision === last.revision && first.publishedCount === last.publishedCount;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Only a loopback origin (no basePath/credentials/query/hash) is allowed; default local spatial port. */
function loopbackSpatialOrigin(configured?: string): string | undefined {
  try {
    const url = new URL(configured ?? process.env.ONEEARTH_SPATIAL_URL ?? "http://127.0.0.1:5276");
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) return undefined;
    const host = url.hostname.toLowerCase();
    if (!["127.0.0.1", "localhost", "[::1]", "::1", "[::ffff:127.0.0.1]", "::ffff:127.0.0.1"].includes(host)) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

function finitePoint(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value;
  return typeof lon === "number" && typeof lat === "number" &&
    Number.isFinite(lon) && Number.isFinite(lat);
}

function parseResponseAnchor(value: unknown): QuestionAnchorsAnchor | undefined {
  if (!isRecord(value)) return undefined;
  const keys = Object.keys(value);
  if (keys.length !== 3 || !Object.hasOwn(value, "point") || !Object.hasOwn(value, "kind") ||
      !Object.hasOwn(value, "group")) return undefined;
  if (!finitePoint(value.point)) return undefined;
  const kind = value.kind;
  if (kind !== "point" && kind !== "coverage") return undefined;
  const group = value.group;
  if (typeof group !== "number" || !Number.isInteger(group) || group < 0 || group > 7) return undefined;
  return {point: [value.point[0], value.point[1]], kind, group};
}

function validateQuestionAnchorsResponse(raw: unknown, request: QuestionAnchorsRequest): QuestionAnchorsResponse | undefined {
  if (!isRecord(raw)) return undefined;
  const topKeys = Object.keys(raw);
  if (topKeys.length !== 2 || !topKeys.includes("head") || !topKeys.includes("questions")) return undefined;
  const head = raw.head;
  if (!isRecord(head)) return undefined;
  const headKeys = Object.keys(head);
  if (headKeys.length !== 2 || !headKeys.includes("generation") || !headKeys.includes("revision") ||
      typeof head.generation !== "string" || typeof head.revision !== "string" ||
      head.generation !== request.head.generation || head.revision !== request.head.revision) return undefined;
  if (!Array.isArray(raw.questions) || raw.questions.length !== request.questions.length) return undefined;
  const questions: QuestionAnchorsResponseQuestion[] = [];
  for (let index = 0; index < raw.questions.length; index++) {
    const item = raw.questions[index];
    if (!isRecord(item)) return undefined;
    const itemKeys = Object.keys(item);
    if (itemKeys.length !== 2 || !itemKeys.includes("questionKey") || !itemKeys.includes("anchors")) return undefined;
    if (item.questionKey !== request.questions[index].questionKey) return undefined;
    if (!Array.isArray(item.anchors) || item.anchors.length > MAX_QUESTION_ANCHORS) return undefined;
    const seenPoints = new Set<string>();
    const seenAnchors = new Set<string>();
    const anchors: QuestionAnchorsAnchor[] = [];
    for (const rawAnchor of item.anchors) {
      const anchor = parseResponseAnchor(rawAnchor);
      if (!anchor) return undefined;
      const pointKey = JSON.stringify([anchor.point[0], anchor.point[1]]);
      const anchorKey = JSON.stringify([anchor.point[0], anchor.point[1], anchor.kind, anchor.group]);
      if (seenPoints.has(pointKey) || seenAnchors.has(anchorKey)) return undefined;
      seenPoints.add(pointKey);
      seenAnchors.add(anchorKey);
      anchors.push(anchor);
    }
    questions.push({questionKey: item.questionKey, anchors});
  }
  return {
    head: {generation: request.head.generation, revision: request.head.revision},
    questions,
  };
}

async function readLimitedJsonPayload(response: Response, limit: number): Promise<unknown> {
  const media = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (media !== "application/json") {
    await response.body?.cancel().catch(() => {});
    return undefined;
  }
  const cacheControl = response.headers.get("cache-control");
  if (!cacheControl || !cacheControl.split(",").some(part => part.trim().toLowerCase() === "no-store")) {
    await response.body?.cancel().catch(() => {});
    return undefined;
  }
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    await response.body?.cancel().catch(() => {});
    return undefined;
  }
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        return undefined;
      }
      chunks.push(part.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(Buffer.concat(chunks)));
  } catch {
    return undefined;
  }
}

export function createQuestionAnchorsClient(options: QuestionAnchorsClientOptions = {}): QuestionAnchorsClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs : QUESTION_ANCHORS_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  const negative = new Map<string, {failures: number; until: number}>();

  function pruneNegative(at: number): void {
    for (const [key, entry] of [...negative]) {
      if (entry.until <= at) negative.delete(key);
    }
    while (negative.size > NEGATIVE_CACHE_LIMIT) {
      const oldest = negative.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      negative.delete(oldest);
    }
  }

  function markFailure(key: string): void {
    const at = now();
    const failures = Math.min((negative.get(key)?.failures ?? 0) + 1, 8);
    const delay = Math.min(NEGATIVE_CACHE_BASE_MS * 2 ** (failures - 1), NEGATIVE_CACHE_MAX_MS);
    negative.set(key, {failures, until: at + delay});
    pruneNegative(at);
  }

  async function read(request: QuestionAnchorsRequest, signal?: AbortSignal): Promise<QuestionAnchorsResponse | undefined> {
    const origin = loopbackSpatialOrigin(options.origin);
    if (!origin) return undefined;
    let body: string;
    try {
      body = JSON.stringify(request);
    } catch {
      return undefined;
    }
    const byteLength = Buffer.byteLength(body, "utf8");
    const requestKey = request.head.generation + "\n" + request.head.revision + "\n" +
      createHash("sha256").update(body, "utf8").digest("hex");
    const at = now();
    const cached = negative.get(requestKey);
    if (cached && cached.until > at) return undefined;
    if (byteLength > questionAnchorsMaxBatchBytes) {
      markFailure(requestKey);
      return undefined;
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", abort, {once: true});
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    (timer as {unref?: () => void}).unref?.();
    try {
      const endpoint = origin + questionAnchorsPath;
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "accept": "application/json",
          "accept-encoding": "identity",
          "content-length": String(byteLength),
        },
        body,
        signal: controller.signal,
        redirect: "error",
        cache: "no-store",
      });
      if (signal?.aborted) {
        await response.body?.cancel().catch(() => {});
        return undefined;
      }
      if (response.status !== 200 || response.headers.get("x-oneearth-service") !== "spatial") {
        await response.body?.cancel().catch(() => {});
        markFailure(requestKey);
        return undefined;
      }
      const raw = await readLimitedJsonPayload(response, questionAnchorsMaxBatchBytes);
      const validated = validateQuestionAnchorsResponse(raw, request);
      if (!validated) {
        markFailure(requestKey);
        return undefined;
      }
      negative.delete(requestKey);
      return validated;
    } catch {
      if (!signal?.aborted) markFailure(requestKey);
      return undefined;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", abort);
    }
  }

  return {fetch: read};
}

function originalTask(text: string) {
  const prefix = text.replace(/(?:…|\.{3})$/u, "");
  const clipped = prefix !== text && Array.from(prefix).length === 180;
  return {text, clipped, normalized: (clipped ? prefix : text).normalize("NFKC")};
}

function resolveTitle(titles: Set<string>) {
  const forms = Array.from(titles, originalTask);
  const preferred = forms.find(form => !form.clipped) ?? forms[0];
  if (!preferred) return;
  const prefix = Array.from(preferred.text).slice(0, 180).join("").normalize("NFKC");
  if (forms.some(form => form.normalized !== (form.clipped ? prefix : preferred.normalized))) return;
  return preferred;
}

function collect(record: PaperRecord, questions: Map<string, Candidate>) {
  function add(paperId: string, rqId: string, question: string, datasetId: string, dsKey: string, name: string) {
    const key = curatedQuestionKeyFor({paperId, rqId});
    if (!key || !valid(question.trim()) || !valid(datasetId) || !valid(dsKey) || !valid(name.trim())) return;
    let entry = questions.get(key);
    if (!entry) {
      entry = {paperId, rqId, titles: new Set(), grants: new Map(), datasetKeys: new Set()};
      questions.set(key, entry);
    }
    entry.titles.add(question.trim());
    const publishedName = name.trim();
    const usageIdentitySha256 = publicListedUsageIdentityDigest(paperId, datasetId, dsKey);
    const nameSha256 = publicListedNameDigest(publishedName);
    entry.grants.set(usageIdentitySha256 + ":" + nameSha256, {usageIdentitySha256, nameSha256, publishedName});
    entry.datasetKeys.add(dsKey);
  }
  for (const path of record.researchPaths ?? []) {
    for (const member of path.members) {
      add(path.paperId, path.rqId, path.question, member.datasetId, member.dsKey, member.name);
    }
  }
  for (const item of record.researchQuestions ?? []) {
    add(item.paperId, item.rqId, item.question, item.datasetId, record.dsKey, record.need.product);
  }
}

async function additionalPublications(): Promise<Supplement[]> {
  const file = process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS;
  if (!file) return [];
  if (!isAbsolute(file)) throw Error("Invalid question publication path");
  const {catalog, prefixes} = JSON.parse(await readFile(file, "utf8"));
  const parsed = parseCuratedQuestionCatalog(catalog);
  if (!parsed) throw Error("Invalid question publication");
  const keys = new Set<string>();
  return parsed.records.map(record => {
    const title = record.title;
    if (!title || !valid(title) || keys.has(record.questionKey) || record.grants.some(grant => grant.publishedName !== undefined)) {
      throw Error("Invalid or duplicate supplementary question");
    }
    keys.add(record.questionKey);
    const prefix = prefixes[record.questionKey];
    if (typeof prefix !== "string" || !/^[a-f0-9]{64}$/.test(prefix)) throw Error("Invalid publication digest");
    return {record: {...record, title}, prefix};
  });
}

async function readPublished(head: Head, signal: AbortSignal) {
  const questions = new Map<string, Candidate>();
  const byDataset = new Map<string, string | undefined>();
  const visited = new Set<string>();
  const records = new Set<string>();
  let cursor: string | null = "";
  do {
    signal.throwIfAborted();
    if (visited.has(cursor)) throw Error("Repeated paper catalogue cursor");
    visited.add(cursor);
    const page: PaperQueryOutput["list"] = await queryPapers({operation: "list", view: "catalog", cursor, limit: 250}, signal);
    if (page.catalog.revision !== head.revision || page.total !== head.publishedCount ||
        (page.nextCursor !== null && !page.records.length)) throw Error("Inconsistent paper catalogue");
    for (const record of page.records) {
      if (records.has(record.id) || records.size >= head.publishedCount) throw Error("Invalid paper publication");
      records.add(record.id);
      byDataset.set(record.dsKey, byDataset.has(record.dsKey) ? undefined : record.id);
      collect(record, questions);
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  if (records.size !== head.publishedCount) throw Error("Incomplete paper catalogue");
  return {questions, byDataset};
}

function combine(questions: Map<string, Candidate>, extras: Supplement[]) {
  const output = new Map<string, Published>();
  const conflicts = new Set<string>();
  const original = questionMembershipProductPolicy.question;
  for (const [questionKey, entry] of questions) {
    const task = resolveTitle(entry.titles);
    if (!task) {
      conflicts.add(questionKey);
      continue;
    }
    const taskSha256 = digest(task.normalized);
    const grants = [...entry.grants.values()];
    const questionVersion = digest(JSON.stringify([questionKey, taskSha256, grants]));
    output.set(questionKey, {
      questionKey, questionVersion, title: task.text, paperId: entry.paperId, rqId: entry.rqId,
      taskSha256, ...(task.clipped ? {taskPrefixLength: 180 as const} : {}), grants,
    });
  }
  for (const {record: extra, prefix} of extras) {
    if (conflicts.has(extra.questionKey)) continue;
    const local = output.get(extra.questionKey);
    if (local) {
      if (local.taskSha256 !== (local.taskPrefixLength ? prefix : extra.taskSha256)) {
        output.delete(extra.questionKey);
        continue;
      }
      const merged = new Map(local.grants.map(grant => [grant.usageIdentitySha256 + ":" + grant.nameSha256, grant]));
      for (const grant of extra.grants) {
        const key = grant.usageIdentitySha256 + ":" + grant.nameSha256;
        if (!merged.has(key)) merged.set(key, grant);
      }
      output.set(extra.questionKey, {...extra, grants: [...merged.values()]});
    } else {
      output.set(extra.questionKey, extra);
    }
  }
  const approved = output.get(original.questionKey);
  if (approved && approved.questionVersion !== original.questionVersion) throw Error("Unexpected RQ1 publication");
  return [...output.values()];
}

type IndexedQuestionEntry = {
  questionKey: string;
  questionVersion: string;
  title: string;
  paperId: string;
  rqId: string;
  anchors?: QuestionAnchorsAnchor[];
};

type QuestionSnapshot = {
  head: {generation: string; revision: string};
  revision: string;
  entries: IndexedQuestionEntry[];
};

type BasePublication = {
  start: Head;
  records: Published[];
  questions: Map<string, Candidate>;
  byDataset: Map<string, string | undefined>;
  catalog: NonNullable<ReturnType<typeof parseCuratedQuestionCatalog>>;
  read: ReturnType<typeof createCuratedQuestionPaperListedProvider>;
  fallback: {snapshot: QuestionSnapshot};
  ready?: QuestionSnapshot;
  loading?: Promise<QuestionSnapshot | undefined>;
};

function questionAnchorsRequest(base: Pick<BasePublication, "start" | "records" | "questions" | "byDataset">): QuestionAnchorsRequest {
  const questions: QuestionAnchorsRequestQuestion[] = [];
  for (const record of base.records) {
    const members: {dsKey: string; id: string}[] = [];
    for (const dsKey of base.questions.get(record.questionKey)?.datasetKeys ?? []) {
      const id = base.byDataset.get(dsKey);
      if (id && valid(id)) members.push({dsKey, id});
    }
    if (members.length) questions.push({questionKey: record.questionKey, members});
  }
  return {
    head: {generation: base.start.generation, revision: base.start.revision},
    questions,
  };
}

async function spatialProjectionCurrent(expected: Head, signal?: AbortSignal) {
  const origin = loopbackSpatialOrigin();
  if (!origin) return false;
  const timeout = AbortSignal.timeout(1200);
  try {
    const response = await fetch(origin + "/api/health", {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store", redirect: "error",
    });
    if (!response.ok || response.headers.get("x-oneearth-service") !== "spatial") {
      await response.body?.cancel();
      return false;
    }
    const status = await response.json();
    return status.service === "spatial" && status.status === "ok" &&
      status.watermark?.freshness === "current" && status.watermark.upstreamReachable === true &&
      sameHead(expected, status.paperProjection);
  } catch {
    return false;
  }
}

export function publicQuestionIndex() {
  const source = chatHomeE1604CatalogueHeaderSourceFromProjection(discoveryPaperProjection());
  const head = async (signal?: AbortSignal) => await source.current(signal) as Head;
  const anchorsClient = createQuestionAnchorsClient();

  async function refresh(start: Head): Promise<BasePublication> {
    const signal = AbortSignal.timeout(20000);
    const {questions, byDataset} = await readPublished(start, signal);
    const records = combine(questions, await additionalPublications());
    const catalog = parseCuratedQuestionCatalog({schema: curatedQuestionCatalogSchema, records});
    if (!catalog || !records.length || !sameHead(start, await head(signal))) throw Error("Unstable question publication");
    const entries = records.map(({questionKey, questionVersion, title, paperId, rqId}) =>
      ({questionKey, questionVersion, title, paperId, rqId}));
    const revision = digest(JSON.stringify(["spatial-publication-v1", start, records]));
    return {
      start, records, questions, byDataset, catalog,
      read: createCuratedQuestionPaperListedProvider({catalog}),
      fallback: {
        snapshot: {
          head: {generation: start.generation, revision: start.revision},
          revision,
          entries,
        },
      },
    };
  }

  async function hydrateAnchors(base: BasePublication, signal?: AbortSignal): Promise<QuestionSnapshot | undefined> {
    const request = questionAnchorsRequest(base);
    if (!request.questions.length) return undefined;
    const response = await anchorsClient.fetch(request, signal);
    if (!response || signal?.aborted) return undefined;
    const anchorsByKey = new Map(response.questions.map(item => [item.questionKey, item.anchors]));
    const entries: IndexedQuestionEntry[] = base.records.map(record => {
      const anchors = anchorsByKey.get(record.questionKey);
      return {
        questionKey: record.questionKey,
        questionVersion: record.questionVersion,
        title: record.title,
        paperId: record.paperId,
        rqId: record.rqId,
        ...(anchors?.length ? {
          anchors: anchors.map(anchor => ({
            point: [anchor.point[0], anchor.point[1]] as [number, number],
            kind: anchor.kind,
            group: anchor.group,
          })),
        } : {}),
      };
    });
    return {
      head: {generation: base.start.generation, revision: base.start.revision},
      revision: base.fallback.snapshot.revision,
      entries,
    };
  }

  let current: BasePublication | undefined;
  let pending: Promise<BasePublication> | undefined;

  async function latestBase(signal?: AbortSignal): Promise<BasePublication> {
    const active = await head(signal);
    if (current && sameHead(current.start, active)) return current;
    pending ??= refresh(active).finally(() => {pending = undefined;});
    const base = await pending;
    signal?.throwIfAborted();
    if (!sameHead(active, base.start)) throw Error("Question publication changed");
    current = base;
    return base;
  }

  async function latestWithAnchors(signal?: AbortSignal): Promise<{base: BasePublication; snapshot: QuestionSnapshot}> {
    const base = await latestBase(signal);
    const cached = base.ready;
    if (cached) {
      if (await spatialProjectionCurrent(base.start, signal)) return {base, snapshot: cached};
      signal?.throwIfAborted();
      if (base.ready === cached) base.ready = undefined;
      return {base, snapshot: base.fallback.snapshot};
    }
    base.loading ??= hydrateAnchors(base).then(snapshot => {
      base.ready = snapshot;
      return snapshot;
    }).finally(() => {base.loading = undefined;});
    const ready = await base.loading;
    signal?.throwIfAborted();
    return {base, snapshot: ready ?? base.fallback.snapshot};
  }

  return {
    entriesSource: async (signal?: AbortSignal) => (await latestWithAnchors(signal)).snapshot,
    entriesSourceWithoutAnchors: async (signal?: AbortSignal) => (await latestBase(signal)).fallback.snapshot,
    provider: async (selected: {questionKey: string; questionVersion: string; title: string}, options?: {signal?: AbortSignal}) =>
      (await latestBase(options?.signal)).read(selected, options),
  };
}
