import { answerBlocks, splitCatalogueTimeEvidence } from "./answer-blocks";
import { materialLinkDisplay } from "./web-material";

// Indices are zero-based and always refer to the original, unsorted answer.
export type AnswerSelection = {
  taskId: string;
  table: number;
  rows: number[];
  column?: number;
};
const index = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100000;
export function validAnswerSelection(value: unknown): value is AnswerSelection {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as AnswerSelection;
  return (
    Object.keys(v).every((k) => ["taskId", "table", "rows", "column"].includes(k)) &&
    typeof v.taskId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v.taskId) &&
    index(v.table) &&
    Array.isArray(v.rows) &&
    v.rows.length > 0 &&
    v.rows.length <= 32 &&
    v.rows.every(index) &&
    new Set(v.rows).size === v.rows.length &&
    (v.column === undefined || (index(v.column) && v.column > 0))
  );
}

export function readAnswerSelection(answer: string, ref: AnswerSelection) {
  if (!validAnswerSelection(ref)) return;
  const { prose } = splitCatalogueTimeEvidence(answerBlocks(materialLinkDisplay(answer)));
  const block = prose.filter((b) => b.kind === "table")[ref.table];
  if (!block || !block.rows.length) return;
  const [head, ...body] = block.rows;
  const indices = ref.column === undefined ? head.map((_, i) => i) : [0, ref.column];
  if (indices.length > 16 || indices.some((i) => i >= head.length)) return;
  const matrix = [head, ...ref.rows.map((i) => body[i])];
  if (matrix.some((row) => !row || row.length !== head.length)) return;
  const data = matrix.map((row) => indices.map((i) => row[i]));
  if (JSON.stringify(data).length > 3200) return;
  return data;
}
