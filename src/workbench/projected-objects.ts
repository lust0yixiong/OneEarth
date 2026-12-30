import { readAnswerProjection, type PaperCountChart } from "../domain/answer-projection";
import { archivedResearchObjects } from "../domain/research-object-archive";
import type { ResearchObjectRef } from "../domain/research-object";
import type { ResearchRecord } from "../domain/runtime-client";
import { savedEvidence, savedSourceDisplay } from "./saved-evidence";
import type { ResearchObject } from "./objects/types";

export type ProjectedCitation<T extends ResearchObject = ResearchObject> = { start: number; end: number; object: T };

function sameTarget(a: ResearchObjectRef, b: ResearchObjectRef) {
  return a.kind === b.kind && a.objectId === b.objectId && a.version === b.version;
}

function origin(record: ResearchRecord, citationNumber: number) {
  return { runId: record.id, turnId: record.turnId, citationNumber };
}

function citedPaperChart(record: ResearchRecord, chart: PaperCountChart, anchors: ReadonlyMap<number, ResearchObjectRef>): ResearchObject<"chart"> | undefined {
  const batch = record.result.resultBatch;
  if (!record.question.trim() || chart.kind !== "cited-paper-counts" || chart.unit !== "篇" ||
      chart.title !== "本轮引用资料各自关联论文数" || !/^[a-f0-9]{64}$/.test(chart.version) ||
      !/^[a-f0-9]{64}$/.test(chart.questionVersion) || batch?.kind !== "research" ||
      batch.status !== "complete" || batch.batchId !== chart.batchId || chart.points.length < 2) return;
  let previous = -1;
  for (const point of chart.points) {
    const target = anchors.get(point.citationNumber);
    const reference = record.result.answerNotes?.references?.[point.citationNumber - 1];
    const paper = record.result.paperRecords?.find(item => item.id === point.sourceVersion);
    const index = batch.itemIds.indexOf(point.sourceVersion);
    if (!target || !sameTarget(target, point.target) || reference?.kind !== "asset" || reference.id !== point.sourceVersion ||
        !paper || paper.papers !== point.value || paper.need.product !== point.label || index <= previous) return;
    previous = index;
  }

  return { ref: { kind: "chart", objectId: chart.batchId + "/cited-paper-counts", version: chart.version },
    origin: { runId: record.id, turnId: record.turnId }, title: chart.title,
    content: { status: "ready", payload: { valueLabel: "关联论文数", unit: chart.unit, categorical: true,
      points: chart.points.map(point => ({ id: String(point.citationNumber), label: point.label, value: point.value })),
    } } };
}

export function projectedObjects(record: ResearchRecord | undefined) {
  if (!record) return;
  const projection = readAnswerProjection(record);
  if (!projection || projection.runId !== record.id || projection.turnId !== record.turnId) return;
  const archive = archivedResearchObjects(record);
  const citations: ProjectedCitation<ResearchObject<"evidence">>[] = [];
  const targets = new Map<number, ResearchObjectRef>();
  for (const anchor of projection.anchors) {
    if (anchor.target.kind !== "citation") continue;
    const entry = archive.find(item => sameTarget(item.ref, anchor.target) && "runId" in item.origin &&
      item.origin.runId === record.id && item.origin.turnId === record.turnId &&
      item.origin.citationNumber === anchor.citationNumber && item.actions.length === 1 && item.actions[0] === "read");
    const saved = savedEvidence(record, anchor.citationNumber);
    if (!entry || !saved || !sameTarget(saved.source.target, anchor.target)) continue;
    const display = savedSourceDisplay(saved);
    if (!display) continue;
    targets.set(anchor.citationNumber, anchor.target);
    citations.push({ start: anchor.start, end: anchor.end, object: {
      ref: { kind: "evidence", objectId: entry.ref.objectId, version: entry.ref.version },
      origin: origin(record, anchor.citationNumber), title: entry.title,
      content: { status: "ready", payload: display },
    } });

  }
  if (!citations.length) return;
  const charts = projection.charts?.flatMap(chart => citedPaperChart(record, chart, targets) ?? []) ?? [];
  return { body: record.result.message, citations, charts };
}
