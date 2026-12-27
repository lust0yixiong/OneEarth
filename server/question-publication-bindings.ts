import {createHash} from "node:crypto";
import type {PaperRecord} from "../src/domain/paper-record";
import {curatedQuestionKeyFor, type CuratedQuestionRecord} from "./discovery-question-membership-curated";
import {publicListedNameDigest, publicListedUsageIdentityDigest} from "./discovery-question-membership-public-listed";

type Grant = Pick<CuratedQuestionRecord["grants"][number], "usageIdentitySha256" | "nameSha256">;
type Member = {dsKey: string; id: string};
type Evidence = Grant & {dsKey: string};
export type QuestionPublication = {
  sourceVersion: string;
  authorizationRevision: string;
  sourceId: string;
  spatial: string[];
};

export function bindingDigest(key: string, version: string, task: string, grant: Grant) {
  return createHash("sha256").update(JSON.stringify(["question-spatial.v1", key, version, task,
    grant.usageIdentitySha256, grant.nameSha256])).digest("hex");
}

function pair(grant: Grant) {
  return grant.usageIdentitySha256 + ":" + grant.nameSha256;
}

/** One instance per validated discovery snapshot. A grant to display a name
 * cannot by itself authorize the attachment of a position. */
export function createQuestionBindingIndex() {
  const ids = new Map<string, string | null>();
  const managed = new Set<string>();
  const relations = new Map<string, Evidence[]>();
  const spatial = new Map<string, string | null>();

  function add(record: PaperRecord) {
    const {dsKey, id} = record;
    ids.set(dsKey, ids.has(dsKey) ? null : id);
    const authority = (record as PaperRecord & {questionPublication?: QuestionPublication}).questionPublication;
    if (authority !== undefined) {
      managed.add(dsKey);
      if (!authority?.sourceVersion || !authority.authorizationRevision || !authority.sourceId ||
          !Array.isArray(authority.spatial) || authority.spatial.some(x=>typeof x!=="string" || !/^[0-9a-f]{64}$/.test(x))) {
        throw Error("Invalid question publication");
      }
      for (const seal of authority.spatial) spatial.set(seal, spatial.has(seal) ? null : dsKey);
    }
    function link(paperId: string, rqId: string, datasetId: string, key: string, name: string) {
      const q = curatedQuestionKeyFor({paperId,rqId});
      if (!q || !datasetId || !key || !name.trim()) return;
      const row = {dsKey:key, usageIdentitySha256:publicListedUsageIdentityDigest(paperId,datasetId,key),
        nameSha256:publicListedNameDigest(name.trim())};
      const rows = relations.get(q);
      if (rows) rows.push(row);
      else relations.set(q,[row]);
    }
    for (const path of record.researchPaths ?? []) {
      for (const m of path.members) link(path.paperId,path.rqId,m.datasetId,m.dsKey,m.name);
    }
    for (const q of record.researchQuestions ?? []) link(q.paperId,q.rqId,q.datasetId,dsKey,record.need.product);
  }

  function resolve(records: readonly CuratedQuestionRecord[]) {
    const questions: {questionKey:string; members:Member[]}[] = [];
    const missing = new Set<string>();
    const referenced = new Set<string>();
    const metrics:Record<string,number> = {records:records.length, currentKeys:ids.size, referencedKeys:0,
      missingKeys:0, missingQuestions:0, noLinks:0, noMembers:0, members:0,
      unverified:0, ambiguous:0, explicitlyBound:0};
    for (const record of records) {
      const {questionKey,questionVersion,taskSha256,grants} = record;
      if (curatedQuestionKeyFor(record)!==questionKey) throw Error("Mismatched question identity");
      const links = relations.get(questionKey) ?? [];
      const accepted = new Set(grants.map(pair));
      const selected = new Map<string,Member>();
      let unresolved = false;
      function include(dsKey:string) {
        referenced.add(dsKey);
        const id = ids.get(dsKey);
        if (!id) {
          if (id===null) metrics.ambiguous++;
          else missing.add(dsKey);
          unresolved=true;
        } else selected.set(dsKey,{dsKey,id});
      }
      for (const row of links) {
        if (!accepted.has(pair(row))) { metrics.unverified++; continue; }
        // Once managed, only the exact active approval below authorizes space.
        // A retained own question or an old cross-record path cannot re-grant it.
        if (managed.has(row.dsKey)) {
          referenced.add(row.dsKey);
          if (spatial.get(bindingDigest(questionKey,questionVersion,taskSha256,row))!==row.dsKey)
            metrics.unverified++;
          continue;
        }
        include(row.dsKey);
      }
      for (const g of grants) {
        const target = spatial.get(bindingDigest(questionKey,questionVersion,taskSha256,g));
        if (target===null) { metrics.ambiguous++; continue; }
        if (target) { include(target); metrics.explicitlyBound++; }
      }
      if (unresolved) metrics.missingQuestions++;
      if (!links.length && !selected.size) metrics.noLinks++;
      if (!selected.size) { metrics.noMembers++; continue; }
      metrics.members+=selected.size;
      questions.push({questionKey,members:[...selected.values()]});
    }
    metrics.referencedKeys=referenced.size;
    metrics.missingKeys=missing.size;
    return {questions,metrics};
  }
  return {add,resolve};
}
