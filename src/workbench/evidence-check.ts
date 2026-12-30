import {workspaceCollectionRevision as digest} from "../domain/workspace-collection-action";
import {accountSignal} from "../domain/account-runtime";
import { readWorkspaceDiscoveryBatches, readWorkspaceDiscoveryResult, type WorkspaceDiscoveryItem,
  type WorkspaceDiscoveryResult } from "../domain/workspace-discovery";
import { readResearchProgress } from "../domain/native-agui-research-progress";
import { workspaceIdPattern } from "../domain/workspace-research-state";
import type { ResearchRecord } from "../domain/runtime-client";
import { readResearchDelivery } from "../domain/research-delivery";
import { currentDiscoveryReceiptBatches, type RuntimeRunOperationInventory } from "../domain/runtime-operation-client";
import { readAnswerProjection } from "../domain/answer-projection";
import { hasReadWebExcerpt, webUrl } from "../domain/web-preview";
import { webMaterial } from "../domain/web-material";
import { savedDiscoveryCatalogue } from "../domain/answer-discovery-source";
import type { Message } from "../domain/types";
import { paperId } from "../domain/paper-record";
import { sourceHref } from "./materials";
import { savedEvidence, savedSourceDisplay, savedSourceKey, type ReadableSourceRecords } from "./saved-evidence";

// Compare the parsed public records. Matching titles, counts or a URL alone
// cannot establish that a receipt belongs to this version of this batch.
function sameBatch(saved: WorkspaceDiscoveryResult, actual?: WorkspaceDiscoveryResult) {
  return !!actual && actual.batchId === saved.batchId && actual.query === saved.query &&
    actual.complete === saved.complete && actual.truncated === saved.truncated &&
    actual.receiptVersion === saved.receiptVersion && actual.limitation === saved.limitation &&
    (actual.channels === saved.channels || digest(actual.channels ?? null) === digest(saved.channels ?? null)) &&
    (actual.diagnostic === saved.diagnostic || digest(actual.diagnostic ?? null) === digest(saved.diagnostic ?? null)) &&
    actual.items.length === saved.items.length && saved.items.every((item, index) => {
      const row = actual.items[index];
      return item.kind === row.kind && item.id === row.id && item.source === row.source && item.title === row.title &&
        item.url === row.url && item.excerpt === row.excerpt && digest(item.catalogue??null) === digest(row.catalogue??null);
    });
}

export function checkRecordedBatches(record: ResearchRecord, inventory: RuntimeRunOperationInventory) {
  const { batches, receipts } = serviceEvidence(record);
  const live = currentDiscoveryReceiptBatches(inventory, {runId:record.id,turnId:record.turnId,conversationId:record.conversationId});
  const known = live.filter(batch => {
    const saved = batches.find(b => b.current && b.operationId === batch.operationId);
    const action = inventory.runtimeOperations.find(op => op.operationId === batch.operationId);
    const expected = receipts.find(receipt => receipt.operationId === batch.operationId);
    const view = inventory.operations.find(operation => operation.operationId === batch.operationId);
    return !!saved && !!expected && action?.receipt?.stepId === expected.stepId &&
      sameBatch(saved, batch) && sameBatch(saved, view?.result);
  });
  return {matched:known.length, count:known.reduce((sum,b)=>sum+b.items.length,0)};
}

export function serviceEvidence(record: ResearchRecord) {
  const saved = readWorkspaceDiscoveryBatches(record.result);
  const delivery = readResearchDelivery(record.researchDelivery);
  const progress = readResearchProgress(record.researchProgress, record.id);
  const actionReceipts = Array.isArray(record.result.runtimeActionReceipts) ? record.result.runtimeActionReceipts : [];
  const verifiedActions = actionReceipts.flatMap(r => {
    if (r?.capability !== "find_materials" || r.status !== "complete" || r.humanResponse ||
        !workspaceIdPattern.test(r.operationId) || !workspaceIdPattern.test(r.stepId) ||
        actionReceipts.filter(item => item?.operationId === r.operationId).length !== 1) return [];
    const result = readWorkspaceDiscoveryResult(r.result);
    const batch = saved.find(b => b.operationId === r.operationId);
    if (!batch || !sameBatch(batch, result)) return [];
    return [r];
  });
  const operations = delivery?.receipts ?? (record.researchDelivery === undefined ? verifiedActions : []);
  const receipts = operations.filter(r => r.capability === "find_materials");
  // A mismatched saved receipt must not turn a partial match into "all
  // verified". Count each recorded batch once without authorizing a lookup.
  const expected = new Set(receipts.filter(r => r.status === "complete").map(r => r.operationId));
  for (const receipt of actionReceipts) {
    if (receipt?.capability === "find_materials" && receipt.status === "complete" && !receipt.humanResponse &&
        saved.some(batch => batch.operationId === receipt.operationId)) expected.add(receipt.operationId);
  }
  const batches = saved.map(b => {
    const receipt = receipts.find(r => r.status === "complete" && r.operationId === b.operationId);
    const raw = actionReceipts.some(item => item?.operationId === b.operationId);
    const current = !!receipt && (!raw || verifiedActions.some(a => a.operationId === b.operationId && a.stepId === receipt.stepId));
    return { ...b, current };
  });
  const itemCount = batches.reduce((n,b)=>n+b.items.length,0);
  const distinct = new Set(batches.flatMap(b=>b.items.map(item=>JSON.stringify([item.source,item.id])))).size;
  return {batches, itemCount, distinct, receipts, expectedBatches:expected.size, operations, progress, parent:!!delivery?.parent};
}

export type EvidenceRow = {
  citation?: number;
  kind: "数据" | "文献" | "网页";
  status: "已读摘录" | "仅目录" | "检索条目" | "论文索引" | "待核对";
  title: string;
  source: string;
  inherited?: boolean;
  edition?: string;
  context?: string;
  detail?: string;
  limitation?: string;
  key?: string;
  link?: string;
  paper?: string;
};

export function publicText(value: string | undefined) {
  return value?.replace(/\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/gi,"")
    .replace(/(?:earthnano:)?[a-f\d]{64}/gi,"").trim() || "";
}

function editionOf(item: WorkspaceDiscoveryItem) {
  const years = item.catalogue?.catalogueYears ?? item.catalogue?.reportedYears;
  const version = publicText(item.catalogue?.version);
  return [version && "版本 " + version, years && (years[1] === null ? years[0] + " 年起"
    : years[0] === years[1] ? years[0] + " 年" : years.join("–")),
    item.catalogue?.access === "restricted" && "需申请"].filter(Boolean).join(" · ");
}

// Only a verified inline anchor can attach a sentence to a specific reference.
function anchoredText(message:string, start:number) {
  const end = message.slice(0,start).trimEnd().replace(/[。！？；]+$/u,"");
  const text = end.split(/[。！？；\n]/u).at(-1)?.trim();
  return text && publicText((text.length > 180 ? "…" + text.slice(-180) : text).replace(/\*\*/g,""));
}

function portalItemId(url: string | undefined) {
  if (!url || webMaterial(url)?.label !== "海纳数据目录") return;
  return "haina:" + webUrl(url)?.searchParams.get("id");
}

function catalogueSource(item: WorkspaceDiscoveryItem) {
  const source = publicText(item.source);
  return /^haina:[1-9]\d*$/.test(item.id) && !source.includes("海纳") ? ["海纳数据枢纽",source].filter(Boolean).join(" · ") : source;
}

// A non-unified response can carry a successful read inside a partially
// failed operation. Show that exact archived entry only. It cannot authorize
// a citation anchor, a new attachment, or a claim about a different turn.
export function recordedWebEntry(record:ResearchRecord, n:number) {
  const result=record.result,ref=result.answerNotes?.references?.[n-1];
  if(accountSignal.aborted || record.researchDelivery || record.catalogueRead || result.answerProjectionInvalid ||
    result.answerProjection || result.observationView==="restricted" || ref?.kind!=="web" ||
    ref.catalogueOrigin || ref.sourceChannel!=="web" || !webUrl(ref.url) || !workspaceIdPattern.test(record.id) ||
    !workspaceIdPattern.test(record.turnId) || !workspaceIdPattern.test(record.conversationId))return;
  const facts=result.answerReferenceFacts?.filter(f=>f.citationNumber===n);
  if(facts?.length!==1)return;
  const [fact]=facts, origin=fact.workspaceWebReceipt;
  if(!origin || fact.origin || fact.batch || fact.datasetMetadata || fact.publishedVersion!==undefined ||
    fact.number!==n || fact.sourceRunId!==record.id || fact.sourceTurnId!==record.turnId ||
    !workspaceIdPattern.test(origin.operationId) || !workspaceIdPattern.test(origin.stepId) ||
    digest(fact.reference)!==digest(ref))return;
  const operations=result.runtimeActionReceipts?.filter(op=>op.operationId===origin.operationId);
  if(operations?.length!==1)return;
  const [op]=operations;
  if(op.capability!=="research_web" || op.stepId!==origin.stepId || op.humanResponse ||
    !["complete","failed"].includes(op.status) || op.result?.receiptVersion!==1 || !Array.isArray(op.result.searches))return;
  const matches=op.result.searches.flatMap(row=>row && (row.status==="partial" || row.status==="done") && Array.isArray(row.hits)
    ?row.hits.filter(hit=>hit?.url===ref.url && hit.title===ref.title).map(hit=>({row,hit})):[]);
  if(!matches.length)return;
  if(op.result.mode==="search" && !fact.savedSource &&
    matches.every(({row,hit})=>row.kind==="search" && !hit.pageExcerpt && !hit.previousRead))
      return {url:ref.url,status:"检索条目" as const};
  if(op.result.mode!=="read" || matches.length!==1 || !fact.savedSource)return;
  const [{row,hit}]=matches;
  if(row.kind!=="source-read" || row.query!==ref.url || hit.previousRead || hit.readBy!=="platform" ||
    (hit.stage!=="page-excerpt" && hit.stage!=="pdf-excerpt") || !hasReadWebExcerpt(hit) ||
    digest(hit)!==digest(fact.savedSource))return;
  return {url:ref.url,status:"已读摘录" as const,excerpt:hit.pageExcerpt};
}

export function evidenceRows(record: ResearchRecord, origins?: ReadableSourceRecords): EvidenceRow[] {
  const { batches } = serviceEvidence(record);
  const anchors = readAnswerProjection(record)?.anchors ?? [];
  const message:Message = { role:"assistant", id:record.id, replyTo:record.turnId, time:record.updated,
    text:record.result.message, answerNotes:record.result.answerNotes, answerReferenceFacts:record.result.answerReferenceFacts,
    workspaceDiscoveries:batches };
  const seen = new Set<string>();
  const identity = (item:WorkspaceDiscoveryItem) => JSON.stringify([item.kind,item.source,item.id,item.catalogue?.version ?? null]);
  const rows: EvidenceRow[] = (record.result.answerNotes?.references ?? []).map((reference,index) => {
    const citation = index + 1;
    const saved = savedEvidence(record, citation, origins);
    const source = saved?.source;
    const entry = source ? undefined : recordedWebEntry(record,citation);
    // A web envelope also transports signed catalogue references and older
    // listings. Resolve the display role separately from the right to open.
    const portal = reference.kind === "web" ? portalItemId(reference.url) : undefined;
    const original = source?.kind === "catalogue" ? source.item : undefined;
    const catalogue = !source && reference.kind === "web"
      ? savedDiscoveryCatalogue(reference,message,citation)?.item : undefined;
    // Older executor results may include the same portal entry as both a
    // search hit and a data reference. Require the exact portal record id,
    // title and original URL. This branch only describes the saved listing.
    const matches = batches.flatMap(batch => batch.items.filter(i => {
      if (i.title !== reference.title) return false;
      if (reference.kind === "asset") return i.id === reference.id && i.source === reference.source;
      return !source && portal && !reference.catalogueOrigin && reference.sourceChannel !== "web" &&
        !record.result.answerReferenceFacts?.some(f=>f.citationNumber===citation &&
          (f.savedSource || f.workspaceWebReceipt || f.origin)) &&
        i.kind === "dataset" && i.id === portal && i.url === reference.url;
    }));
    const candidate = original ?? catalogue ?? (matches.length === 1 ? matches[0] : undefined);
    const item = candidate && (!portal || candidate.id === portal) ? candidate : undefined;
    if (item) seen.add(identity(item));
    const kind = item ? (item.kind === "paper" ? "文献" : "数据") :
      source?.kind === "paper" || reference.referenceType === "paper" ? "文献" :
      portal || reference.kind === "asset" || reference.referenceType === "data" ? "数据" : "网页";
    const link = source?.reference.kind === "web" ? sourceHref(source.reference.url)
      : source?.kind === "paper" ? sourceHref(source.paper.need.url) : sourceHref(entry?.url);
    const title = publicText(reference.title) || "未命名来源";
    const display = saved && savedSourceDisplay(saved);
    const anchor = anchors.find(a => a.citationNumber === citation);
    return {
      citation, title, kind,
      source: item ? catalogueSource(item) : portal ? "海纳数据目录" :
        publicText(reference.kind === "asset" ? reference.source : link ? new URL(link).hostname : undefined),
      status: entry ? entry.status : source?.kind === "web" && hasReadWebExcerpt(source.savedSource) ? "已读摘录" :
        source?.kind === "paper" || item?.kind === "paper" ? "论文索引" : source?.kind === "search" ? "检索条目" : item ? "仅目录" : "待核对",
      key: saved && savedSourceKey(record,citation,saved), link,
      inherited: !!saved?.inheritedVersion,
      edition: item ? editionOf(item) : undefined,
      paper: source?.kind === "paper" && paperId(source.paper.id) ? source.paper.id : undefined,
      context: saved && anchor ? anchoredText(record.result.message,anchor.start) : undefined,
      detail: publicText(display?.summary ?? entry?.excerpt ?? item?.catalogue?.description ?? item?.excerpt),
      limitation: publicText(display?.limitation),
    };
  });
  // Preserve order and citation numbers. A search result is not a new citation.
  for (const batch of batches) for (const item of batch.items) {
    const key = identity(item);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      title: publicText(item.title) || "未命名资料", kind: item.kind === "paper" ? "文献" : "数据",
      source: catalogueSource(item), edition: editionOf(item), inherited: !batch.current,
      status: item.kind === "paper" ? "论文索引" : "仅目录",
      detail: publicText(item.catalogue?.description ?? item.excerpt),
      limitation: !batch.complete || batch.truncated ? "该批资料未完整返回。" : undefined,
    });
  }
  return rows;
}
