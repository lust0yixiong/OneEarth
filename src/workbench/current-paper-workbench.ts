import {
  CurrentPaperError, readCurrentEvidence, readCurrentPapers, readCurrentQuestions,
  type CurrentPaper, type CurrentQuestions, type PaperHead,
} from "../domain/current-paper-client";
import { literatureText } from "../domain/literature-label";
import { doiIdentifier, type PaperDatasetEvidence, type PaperRecord } from "../domain/paper-record";
import type { Attachment } from "./composer";

export type PaperLocator = { id: string; dsKey?: string };
export type PaperTab = "overview" | "questions" | "evidence";
type CurrentRecord = { paper: PaperRecord; parent: CurrentPaper };
type PaperContent = { kind: "overview" | "unavailable" } |
  { kind: "study-table"; rows: string[][] } |
  { kind: "usage-table"; rows: string[][]; constraints?: string } |
  { kind: "questions"; value: CurrentQuestions } | { kind: "evidence"; value: PaperDatasetEvidence };

// These tables are part of the current publication, with no standalone question
// identities or original excerpts. Never infer either by joining paper titles.
function studyTable(paper: PaperRecord, tab: PaperTab): PaperContent | undefined {
  if (paper.assertionCatalogKind !== "metadata-with-usage" || paper.need.profile?.role !== "index" ||
      paper.need.datasetId !== paper.dsKey || !doiIdentifier(paper.dsKey) ||
      paper.researchQuestions?.length || paper.researchPaths?.length || paper.evidenceLinks?.length) return;
  function table(label: string, columns: string[]) {
    const matches = paper.need.tabs.filter(t => t.kind === "table" && t.label === label);
    const rows = matches[0]?.rows;
    if (matches.length !== 1 || JSON.stringify(matches[0].columns) !== JSON.stringify(columns) ||
        !Array.isArray(rows) || !rows.length || !rows.every(row => Array.isArray(row) &&
          row.length === columns.length && row.every(v => typeof v === "string"))) return;
    return rows as string[][];
  }
  const questions = table("论文中的研究问题与步骤", ["论文", "研究问题", "研究步骤"]);
  if (!questions) return;
  const sources = table("论文用法（本页）", ["论文", "角色与用途", "变量", "研究背景", "论文 ID", "文内数据集 ID", "论文 DOI"]);
  if (!sources || sources.length !== paper.papers || questions.length !== sources.length ||
      questions.some(row => row.some(v => !v.trim())) || sources.some(row => !row[0].trim() || !row[4].trim() || !row[5].trim()) ||
      new Set(sources.map(row => row[4])).size !== sources.length) return { kind: "unavailable" };
  if (tab === "questions") return { kind: "study-table", rows: questions };
  const metadata = table("官方元数据", ["字段", "原始值", "元数据来源"]);
  const constraints = metadata?.find(([key]) => key === "constraints")?.[1];
  return { kind: "usage-table", rows: sources, constraints };
}

function boundRecords(selected: readonly PaperLocator[], records: readonly PaperRecord[], head: PaperHead): CurrentRecord[] {
  return selected.map((wanted, i) => {
    const paper = records[i];
    if (!paper || paper.id !== wanted.id || (wanted.dsKey !== undefined && paper.dsKey !== wanted.dsKey))
      throw new CurrentPaperError(409);
    return { paper, parent: { id: paper.id, dsKey: paper.dsKey, head } };
  });
}

async function currentRecords(selected: readonly PaperLocator[], signal: AbortSignal, expectedHead?: PaperHead) {
  const result = await readCurrentPapers(selected.map(item => item.id), signal, expectedHead);
  signal.throwIfAborted();
  return boundRecords(selected, result.records, result.head);
}

export async function readCurrentPaperView(
  id: string, tab: PaperTab, cursor: string, signal: AbortSignal, basis?: CurrentPaper,
): Promise<CurrentRecord & { content: PaperContent }> {
  const [overview] = await currentRecords([basis ?? { id }], signal, basis?.head);
  if (tab === "overview") return { ...overview, content: { kind: "overview" } };
  const table = !cursor && studyTable(overview.paper, tab);
  if (table) return { ...overview, content: table };

  let content: PaperContent;
  try {
    content = tab === "questions"
      ? { kind: "questions", value: (await readCurrentQuestions(overview.parent, cursor, signal)).value }
      : { kind: "evidence", value: (await readCurrentEvidence(overview.parent, signal)).value };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof CurrentPaperError && error.status === 404)) throw error;
    // A missing child attests nothing about its parent; recheck that exact parent before exposing it again.
    content = { kind: "unavailable" };
  }
  const [verified] = await currentRecords([overview.parent], signal, overview.parent.head);
  return { ...verified, content };
}

export type CurrentPaperAttachment = {
  head: PaperHead;
  locator: { kind: "dataset"; id: string; dsKey: string };
  item: Extract<Attachment, { kind: "dataset" }>;
};

export async function verifyPaperAttachments(selected: readonly PaperLocator[], signal: AbortSignal, expectedHead?: PaperHead):
  Promise<{ entries: CurrentPaperAttachment[]; paperHead?: PaperHead }> {
  if (!selected.length) return { entries: [] };
  const first = await currentRecords(selected, signal, expectedHead);
  const final = await currentRecords(first.map(row => row.parent), signal, first[0].parent.head);
  const entries: CurrentPaperAttachment[] = final.map(({ paper, parent }) => ({
    head: parent.head,
    locator: { kind: "dataset", id: parent.id, dsKey: parent.dsKey },
    item: { kind: "dataset", id: parent.id, version: null,
      title: literatureText(paper.need.product), source: literatureText(paper.need.source) },
  }));
  return { entries, paperHead: final[0].parent.head };
}

// These are published catalogue facts. They confer no access to a file.
export function productProfile(paper:PaperRecord){
  const doi=doiIdentifier(paper.dsKey);
  if(!doi || paper.need.datasetId!==paper.dsKey || doiIdentifier(paper.need.url)!==doi)return;
  const tabs=paper.need.tabs.filter(t=>t.kind==="table" && t.label==="官方元数据");
  const rows=tabs.length===1 && JSON.stringify(tabs[0].columns)===JSON.stringify(["字段","原始值","元数据来源"])?tabs[0].rows:undefined;
  function value(key:string,limit=200){
    const match=rows?.filter(row=>Array.isArray(row) && row.length===3 && row[0]===key);
    if(match?.length!==1)return;
    const raw=match[0][1];
    return typeof raw==="string" && raw.trim().length<=limit && !/[\u0000-\u001f\u007f]/u.test(raw) ? raw.trim() : undefined;
  }
  if(rows?.some(row=>row[0]==="doi") && doiIdentifier(value("doi",500))!==doi)return;
  return {doi,publisher:value("publisher"),version:value("version"),terms:value("constraints")};
}
