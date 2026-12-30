import { gridDisk } from "h3-js";
import type { PublishedHomeQuestion, PublishedQuestionAnchor } from "../domain/chat-home";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { cellAt } from "../domain/grid-input";
import { coordinate, validSelection } from "../domain/grid-validation";
import type { PaperRecord } from "../domain/paper-record";
import type { CoverageHead } from "./coverage";
import { sameHomeCatalogue } from "./home-rotation";

export type QuestionLink = { question: PublishedHomeQuestion; anchor: PublishedQuestionAnchor };

/** Only the published point is located. It says nothing about the extent of the
 * research, product membership, use rights, dates, or the heat in that cell. */
export function gridQuestions(selection: CoverageSelection, pool: readonly PublishedHomeQuestion[], head?: CoverageHead) {
  const catalogue = head?.current && head.doiHead;
  if (!catalogue || !pool.length || selection.grid.system !== "h3" || !validSelection(selection) ||
      cellAt(selection.point, selection.grid) !== selection.id) return;
  const local: QuestionLink[] = [];
  const adjacent: QuestionLink[] = [];
  const neighbors = new Set(gridDisk(selection.id, 1));
  const keys = new Set<string>();
  for (const question of pool) {
    if (!sameHomeCatalogue(question, catalogue) || question.source.revision !== null || keys.has(question.questionKey)) return;
    keys.add(question.questionKey);
    let nearby: PublishedQuestionAnchor | undefined;
    for (const anchor of question.anchors ?? []) {
      if (!coordinate(anchor.point)) return;
      const cell = cellAt(anchor.point, selection.grid);
      if (cell === selection.id) {
        local.push({ question, anchor });
        nearby = undefined;
        break;
      }
      if (neighbors.has(cell)) nearby ??= anchor;
    }
    if (nearby) adjacent.push({ question, anchor: nearby });
  }
  return { local, adjacent };
}

export function pointLabel([lon, lat]: CoverageSelection["point"]) {
  return Math.abs(lon).toFixed(3) + "°" + (lon < 0 ? "W" : "E") + "  " +
    Math.abs(lat).toFixed(3) + "°" + (lat < 0 ? "S" : "N");
}

export function gridPrompt(selection: CoverageSelection, adopted: boolean) {
  const place = adopted ? "当前已采用的网格与时段" : pointLabel(selection.point) + " 附近";
  return "围绕" + place + "，已有研究关注哪些问题？请检索相关论文和数据，逐项核对空间覆盖、时间范围与来源，标明尚未确认的部分。";
}

/** The current publication can carry usage rows without any question text.
 * Link only explicitly identified paper/dataset entries in the same record. */
export function gridUsages(paper: Pick<PaperRecord, "need" | "researchQuestions">) {
  const tables = paper.need.tabs.filter(tab => tab.kind === "table" && tab.label === "论文用法（本页）");
  const columns = ["论文", "角色与用途", "变量", "研究背景", "论文 ID", "文内数据集 ID", "论文 DOI"];
  if (tables.length !== 1 || JSON.stringify(tables[0].columns) !== JSON.stringify(columns)) return [];
  return (tables[0].rows ?? []).flatMap(row => {
    if (!Array.isArray(row) || row.length !== columns.length || row.some(value=>typeof value !== "string")) return [];
    const [title, usage, variables, , paperId, datasetId] = row.map(value => typeof value === "string" ? value : "");
    if (!title?.trim() || !paperId?.trim() || !datasetId?.trim()) return [];
    const questions = (paper.researchQuestions ?? [])
      .filter(q => q.paperId === paperId && q.datasetId === datasetId && q.rqId.trim() && q.question.trim())
      .map(q => q.question);
    return [{ title, usage, variables, questions }];
  });
}
