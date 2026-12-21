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
import {questionSpatialAnchors} from "./question-spatial-anchors";

type Head = {generation: string; revision: string; publishedCount: number};
type Candidate = {
  paperId: string; rqId: string;
  titles: Set<string>;
  grants: Map<string, CuratedQuestionGrant>;
  datasetKeys: Set<string>;
};
type Published = CuratedQuestionRecord & {title: string};
type Supplement = {record: Published; prefix: string};

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const valid = (text: string, limit = 1000) =>
  !!text && text.length <= limit && !/[\x00-\x1f\x7f]/.test(text) && text === text.trim();
const sameHead = (first: Head, last: Head) => first.generation === last.generation &&
  first.revision === last.revision && first.publishedCount === last.publishedCount;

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
  const byDataset = new Map<string, PaperRecord | undefined>();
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
      byDataset.set(record.dsKey, byDataset.has(record.dsKey) ? undefined : record);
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

function questionMapMember(member: PaperRecord): PaperRecord {
  if (member.dsKey !== "doi:10.15121/1148779") return member;
  return {...member, points: member.points.filter(([lon, lat]) => lon !== 115 || lat !== 43)};
}

export function publicQuestionIndex() {
  const source = chatHomeE1604CatalogueHeaderSourceFromProjection(discoveryPaperProjection());
  const head = async (signal?: AbortSignal) => await source.current(signal) as Head;
  async function refresh(start: Head) {
    const signal = AbortSignal.timeout(20000);
    const {questions, byDataset} = await readPublished(start, signal);
    const records = combine(questions, await additionalPublications());
    const catalog = parseCuratedQuestionCatalog({schema: curatedQuestionCatalogSchema, records});
    if (!catalog || !records.length || !sameHead(start, await head(signal))) throw Error("Unstable question publication");
    const entries = records.map(({questionKey, questionVersion, title, paperId, rqId}) => {
      const members: PaperRecord[] = [];
      for (const key of questions.get(questionKey)?.datasetKeys ?? []) {
        const member = byDataset.get(key);
        if (member) members.push(questionMapMember(member));
      }
      const anchors = questionSpatialAnchors(members);
      return {questionKey, questionVersion, title, paperId, rqId, ...(anchors.length ? {anchors} : {})};
    });
    const revision = digest(JSON.stringify([start, records, entries.map(entry => entry.anchors)]));
    return {
      start,
      snapshot: {head: {generation: start.generation, revision: start.revision}, revision, entries},
      read: createCuratedQuestionPaperListedProvider({catalog}),
    };
  }
  let current: Awaited<ReturnType<typeof refresh>> | undefined;
  let pending: Promise<Awaited<ReturnType<typeof refresh>>> | undefined;
  async function latest(signal?: AbortSignal) {
    const active = await head(signal);
    if (current && sameHead(current.start, active)) return current;
    pending ??= refresh(active).finally(() => {pending = undefined;});
    const result = await pending;
    signal?.throwIfAborted();
    if (!sameHead(active, result.start)) throw Error("Question publication changed");
    current = result;
    return result;
  }
  return {
    entriesSource: async (signal?: AbortSignal) => (await latest(signal)).snapshot,
    provider: async (selected: {questionKey: string; questionVersion: string; title: string}, options?: {signal?: AbortSignal}) =>
      (await latest(options?.signal)).read(selected, options),
  };
}
