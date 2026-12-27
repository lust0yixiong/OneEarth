import {serviceCall} from "./service-access";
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
import {createQuestionBindingIndex} from "./question-publication-bindings";
import type {PaperRecord} from "../src/domain/paper-record";

type Head = {generation: string; revision: string; publishedCount: number};
type Candidate = {
  paperId: string; rqId: string;
  titles: Set<string>;
  grants: Map<string, CuratedQuestionGrant>;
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
  fetch(request: QuestionAnchorsRequest, signal?: AbortSignal, context?: {cacheVariant?: string}): Promise<QuestionAnchorsResponse | undefined>;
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

  async function read(request: QuestionAnchorsRequest, signal?: AbortSignal,
    context?: {cacheVariant?: string}): Promise<QuestionAnchorsResponse | undefined> {
    const origin = loopbackSpatialOrigin(options.origin);
    if (!origin) return undefined;
    let body: string;
    try {
      body = JSON.stringify(request);
    } catch {
      return undefined;
    }
    const byteLength = Buffer.byteLength(body, "utf8");
    const ids=request.questions.flatMap(q=>[q.questionKey,...q.members.flatMap(m=>[m.id,m.dsKey])]);
    let grant:ReturnType<typeof serviceCall>;
    try{grant=serviceCall("question-anchors",origin,ids);}catch{return undefined;}
    const requestKey = grant.revision+"\n"+request.head.generation + "\n" + request.head.revision + "\n" +
      (context?.cacheVariant ?? "") + "\n" +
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
          "content-length": String(byteLength),Authorization:grant.authorization,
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
      grant.check();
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
      entry = {paperId, rqId, titles: new Set(), grants: new Map()};
      questions.set(key, entry);
    }
    entry.titles.add(question.trim());
    const publishedName = name.trim();
    const usageIdentitySha256 = publicListedUsageIdentityDigest(paperId, datasetId, dsKey);
    const nameSha256 = publicListedNameDigest(publishedName);
    entry.grants.set(usageIdentitySha256 + ":" + nameSha256, {usageIdentitySha256, nameSha256, publishedName});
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

type SupplementsSnapshot = {extras: Supplement[]; digest: string};

async function readSupplements(signal?: AbortSignal): Promise<SupplementsSnapshot> {
  signal?.throwIfAborted();
  const file = process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS;
  if (!file) return {extras: [], digest: digest("")};
  if (!isAbsolute(file)) throw Error("Invalid question publication path");
  const raw = await readFile(file, "utf8");
  signal?.throwIfAborted();
  const {catalog, prefixes} = JSON.parse(raw);
  const parsed = parseCuratedQuestionCatalog(catalog);
  if (!parsed) throw Error("Invalid question publication");
  const keys = new Set<string>();
  const extras = parsed.records.map(record => {
    const title = record.title;
    if (!title || !valid(title) || keys.has(record.questionKey) || record.grants.some(grant => grant.publishedName !== undefined)) {
      throw Error("Invalid or duplicate supplementary question");
    }
    keys.add(record.questionKey);
    const prefix = prefixes[record.questionKey];
    if (typeof prefix !== "string" || !/^[a-f0-9]{64}$/.test(prefix)) throw Error("Invalid publication digest");
    return {record: {...record, title}, prefix};
  });
  return {extras, digest: digest(raw)};
}

function indexPermit(){return serviceCall("question-index",process.env.ONEEARTH_DISCOVERY_URL||"http://127.0.0.1:5275");}
async function readPublished(head: Head, signal: AbortSignal) {
  const questions = new Map<string, Candidate>();
  const bindings = createQuestionBindingIndex();
  const visited = new Set<string>();
  const records = new Set<string>();
  const index=indexPermit();
  let cursor: string | null = "";
  do {
    signal.throwIfAborted();
    index.check();
    if (visited.has(cursor)) throw Error("Repeated paper catalogue cursor");
    visited.add(cursor);
    const page: PaperQueryOutput["list"] = await queryPapers({operation: "list", view: "question-index", cursor, limit: 250}, signal);
    if (page.catalog.revision !== head.revision || page.total !== head.publishedCount ||
        (page.nextCursor !== null && !page.records.length)) throw Error("Inconsistent paper catalogue");
    for (const record of page.records) {
      if (records.has(record.id) || records.size >= head.publishedCount) throw Error("Invalid paper publication");
      records.add(record.id);
      bindings.add(record);
      collect(record, questions);
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  if (records.size !== head.publishedCount) throw Error("Incomplete paper catalogue");
  index.check();
  return {questions, bindings};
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

type ReadySnapshot = { revision:string;snapshot: QuestionSnapshot; watermarkKey: string; baseRevision: string};
type BasePublication = {
  start: Head;
  records: Published[];
  bindings: ReturnType<typeof createQuestionBindingIndex>;
  indexRevision: string;
  supplementsDigest: string;
  catalog: NonNullable<ReturnType<typeof parseCuratedQuestionCatalog>>;
  read: ReturnType<typeof createCuratedQuestionPaperListedProvider>;
  fallback: {snapshot: QuestionSnapshot};
  ready?: ReadySnapshot;
  loading?: {watermarkKey: string; baseRevision: string; promise: Promise<QuestionSnapshot | undefined>};
};

function questionAnchorsRequest(base: Pick<BasePublication, "records" | "bindings">):
  {questions: QuestionAnchorsRequest["questions"]; metrics: Record<string, number>} {
  const request = base.bindings.resolve(base.records);
  return {questions: request.questions, metrics: request.metrics};
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (isRecord(value)) {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}

function watermarkHead(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  return {
    generation: value.generation,
    revision: value.revision,
    publishedCount: value.publishedCount,
    versionCount: value.versionCount,
  };
}

/** Stable semantic watermark identity; timestamps, durations and per-check volatile fields are excluded. */
function watermarkIdentity(value: Record<string, unknown>): Record<string, unknown> {
  const error = isRecord(value.lastError)
    ? {code: value.lastError.code, stage: value.lastError.stage}
    : null;
  return {
    schema: value.schema,
    version: value.version,
    syncState: value.syncState,
    lagKind: value.lagKind,
    freshness: value.freshness,
    coverageRevision: value.coverageRevision,
    upstreamReachable: value.upstreamReachable,
    local: watermarkHead(value.local),
    upstream: watermarkHead(value.upstream),
    lastError: error,
  };
}

async function spatialProjectionCurrent(expected: Head, signal?: AbortSignal):
  Promise<{current: true; key: string} | {current: false}> {
  const origin = loopbackSpatialOrigin();
  if (!origin) return {current: false};
  const timeout = AbortSignal.timeout(1200);
  try {
    const response = await fetch(origin + "/api/health", {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store", redirect: "error",
    });
    if (!response.ok || response.headers.get("x-oneearth-service") !== "spatial") {
      await response.body?.cancel();
      return {current: false};
    }
    const status = await response.json();
    if (!isRecord(status) || status.service !== "spatial" || status.status !== "ok" ||
        !isRecord(status.watermark) || status.watermark.freshness !== "current" ||
        status.watermark.upstreamReachable !== true || !isRecord(status.paperProjection) ||
        typeof status.paperProjection.generation !== "string" ||
        typeof status.paperProjection.revision !== "string" ||
        typeof status.paperProjection.publishedCount !== "number" ||
        !sameHead(expected, status.paperProjection as Head)) {
      return {current: false};
    }
    return {current: true, key: digest(canonicalJson(watermarkIdentity(status.watermark)))};
  } catch {
    return {current: false};
  }
}

export function publicQuestionIndex() {
  const source = chatHomeE1604CatalogueHeaderSourceFromProjection(discoveryPaperProjection());
  const head = async (signal?: AbortSignal) => await source.current(signal) as Head;
  const anchorsClient = createQuestionAnchorsClient();

  async function baseStillCurrent(base: BasePublication): Promise<boolean> {
    try {
      const active = await head();
      if (!sameHead(base.start, active)) return false;
      const supplements = await readSupplements();
      return indexPermit().revision===base.indexRevision && supplements.digest === base.supplementsDigest;
    } catch {
      return false;
    }
  }

  async function refresh(start: Head, expectedSupplements: SupplementsSnapshot): Promise<BasePublication> {
    const access=indexPermit();
    const signal = AbortSignal.timeout(20000);
    const initial = await readSupplements(signal);
    if (initial.digest !== expectedSupplements.digest) throw Error("Question publication changed");
    const {questions, bindings} = await readPublished(start, signal);
    const afterRead = await readSupplements(signal);
    if (afterRead.digest !== initial.digest) throw Error("Question publication changed");
    const records = combine(questions, initial.extras);
    const catalog = parseCuratedQuestionCatalog({schema: curatedQuestionCatalogSchema, records});
    if (!catalog || !records.length || !sameHead(start, await head(signal))) throw Error("Unstable question publication");
    const finalSupplements = await readSupplements(signal);
    if (finalSupplements.digest !== initial.digest) throw Error("Question publication changed");
    const entries = records.map(({questionKey, questionVersion, title, paperId, rqId}) =>
      ({questionKey, questionVersion, title, paperId, rqId}));
    const revision = digest(JSON.stringify(["spatial-publication-v1", start, records, initial.digest]));
    return {
      indexRevision:access.revision,start, records, bindings, supplementsDigest: initial.digest, catalog,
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

  async function hydrateAnchors(base: BasePublication, watermarkKey: string): Promise<QuestionSnapshot | undefined> {
    const resolved = questionAnchorsRequest(base);
    console.info("question-publication", {head:base.start, ...resolved.metrics});
    if (!resolved.questions.length) return undefined;
    const request: QuestionAnchorsRequest = {
      head: {generation: base.start.generation, revision: base.start.revision},
      questions: resolved.questions,
    };
    const cacheVariant = digest(JSON.stringify([base.fallback.snapshot.revision, watermarkKey]));
    const response = await anchorsClient.fetch(request, undefined, {cacheVariant});
    if (!response) return undefined;
    if (response.head.generation !== request.head.generation || response.head.revision !== request.head.revision) {
      return undefined;
    }
    const spatial = await spatialProjectionCurrent(base.start);
    if (!spatial.current || spatial.key !== watermarkKey) return undefined;
    if (!await baseStillCurrent(base)) return undefined;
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
      revision: digest(JSON.stringify([
        "spatial-publication-anchors-v1",
        base.fallback.snapshot.revision,
        watermarkKey,
        entries,
      ])),
      entries,
    };
  }

  let current: BasePublication | undefined;
  let pending: {key: string; seq: number; promise: Promise<BasePublication>} | undefined;
  let refreshSeq = 0;
  let committedSeq = 0;

  function publicationKey(start: Head, supplementsDigest: string): string {
    return JSON.stringify([start.generation, start.revision, start.publishedCount, supplementsDigest,indexPermit().revision]);
  }

  async function latestBase(signal?: AbortSignal): Promise<BasePublication> {
    const permit=indexPermit();
    const active = await head(signal);
    signal?.throwIfAborted();
    const supplements = await readSupplements(signal);
    signal?.throwIfAborted();
    permit.check();
    const key = publicationKey(active, supplements.digest);
    if (current && current.indexRevision===permit.revision && sameHead(current.start, active) && current.supplementsDigest === supplements.digest) return current;
    if (!pending || pending.key !== key) {
      const seq = ++refreshSeq;
      const promise = refresh(active, supplements).finally(() => {
        if (pending?.promise === promise) pending = undefined;
      });
      pending = {key, seq, promise};
    }
    const activePending = pending;
    const base = await activePending.promise;
    signal?.throwIfAborted();
    if (!sameHead(active, base.start) || base.supplementsDigest !== supplements.digest) {
      throw Error("Question publication changed");
    }
    const confirmed = await head(signal);
    signal?.throwIfAborted();
    if (!sameHead(active, confirmed)) throw Error("Question publication changed");
    const confirmedSupplements = await readSupplements(signal);
    signal?.throwIfAborted();
    if (confirmedSupplements.digest !== base.supplementsDigest) throw Error("Question publication changed");
    if (activePending.seq < committedSeq) {
      if (current && current.indexRevision===permit.revision && sameHead(current.start, active) && current.supplementsDigest === base.supplementsDigest) return current;
      throw Error("Question publication changed");
    }
    permit.check();
    if(base.indexRevision!==permit.revision)throw Error("题目索引授权已变更。");
    current = base;
    committedSeq = activePending.seq;
    return base;
  }

  async function latestWithAnchors(signal?: AbortSignal, attempt = 0): Promise<{base: BasePublication; snapshot: QuestionSnapshot}> {
    const base = await latestBase(signal);
    let permission:ReturnType<typeof serviceCall>;
    try{
      const ids=questionAnchorsRequest(base).questions.flatMap(q=>[q.questionKey,...q.members.flatMap(m=>[m.id,m.dsKey])]);
      permission=serviceCall("question-anchors",process.env.ONEEARTH_SPATIAL_URL||"http://127.0.0.1:5276",ids);
    }catch{base.ready=undefined;return {base,snapshot:base.fallback.snapshot};}
    const state = await spatialProjectionCurrent(base.start, signal);
    signal?.throwIfAborted();
    if (!state.current) {
      if (base.ready) base.ready = undefined;
      if (!await baseStillCurrent(base)) {
        if (attempt < 1) return latestWithAnchors(signal, attempt + 1);
        throw Error("Question publication changed");
      }
      return {base, snapshot: base.fallback.snapshot};
    }
    permission.check();
    const cached = base.ready;
    if (cached && cached.revision===permission.revision && cached.watermarkKey === state.key && cached.baseRevision === base.fallback.snapshot.revision) {
      if (!await baseStillCurrent(base)) {
        if (attempt < 1) return latestWithAnchors(signal, attempt + 1);
        throw Error("Question publication changed");
      }
      permission.check();
      if (base.ready === cached) return {base, snapshot: cached.snapshot};
    }
    if (base.ready) base.ready = undefined;
    let loading = base.loading;
    if (!loading || loading.watermarkKey !== state.key || loading.baseRevision !== base.fallback.snapshot.revision) {
      const entry: NonNullable<BasePublication["loading"]> = {
        watermarkKey: state.key,
        baseRevision: base.fallback.snapshot.revision,
        promise: Promise.resolve(undefined),
      };
      entry.promise = hydrateAnchors(base, state.key).then(snapshot => {
        if (snapshot && base.loading === entry) {
          permission.check();
          base.ready = {revision:permission.revision,snapshot, watermarkKey: state.key, baseRevision: base.fallback.snapshot.revision};
        }
        return snapshot;
      }).finally(() => {
        if (base.loading === entry) base.loading = undefined;
      });
      base.loading = entry;
      loading = entry;
    }
    const ready = await loading.promise;
    signal?.throwIfAborted();
    const fresh = await latestBase(signal);
    if (fresh !== base) {
      if (attempt < 1) return latestWithAnchors(signal, attempt + 1);
      throw Error("Question publication changed");
    }
    permission.check();
    const accepted = base.ready as ReadySnapshot | undefined;
    if (ready && accepted?.snapshot === ready && accepted.watermarkKey === state.key) {
      return {base, snapshot: ready};
    }
    return {base, snapshot: base.fallback.snapshot};
  }

  return {
    entriesSource: async (signal?: AbortSignal) => (await latestWithAnchors(signal)).snapshot,
    entriesSourceWithoutAnchors: async (signal?: AbortSignal) => (await latestBase(signal)).fallback.snapshot,
    provider: async (selected: {questionKey: string; questionVersion: string; title: string}, options?: {signal?: AbortSignal}) => {
      const base = await latestBase(options?.signal);
      const result = await base.read(selected, options);
      options?.signal?.throwIfAborted();
      if (!await baseStillCurrent(base)) throw Error("Question permission changed");
      return result;
    },
  };
}
