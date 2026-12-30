import { researchCandidates, selectedCandidateDraft } from "./research-candidates";
import {recordedWebEntry} from "./evidence-check";
import {readResearchProgress,researchProgressAreas} from "../domain/native-agui-research-progress";
import { RecoveredSources } from "./recovered-sources";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronRight, FileText, Plus, RefreshCw, Search, Square } from "lucide-react";
import type { AccessPage, AccessSection } from "../domain/data-access";
import type { ScopeItem } from "../domain/question-scope";
import type { Filters } from "../domain/types";
import { doiResolverUrl, paperId, type PaperDatasetEvidence, type PaperRecord } from "../domain/paper-record";
import { samePaperHead } from "../domain/current-paper";
import type { CurrentPaper } from "../domain/current-paper-client";
import type { PaperReadWithdrawal } from "./use-current-paper-draft";
import { readCurrentPaperView, productProfile, type PaperTab } from "./current-paper-workbench";
import MarkdownReading from "../components/MarkdownReading";
import { searchMaterials, sourceHref } from "./materials";
import type { CellMaterials } from "./coverage";
import type { Turn, TurnReply } from "./use-research";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import { readPublicHomeMaterials, sameHomeCatalogue } from "./home-rotation";
import { readOpenedReference, savedSourceDisplay, type ReadableSourceRecords } from "./saved-evidence";
import type { ResearchRecord } from "../domain/runtime-client";
import { defaultDiscoveryPartition, discoveryListSection, type DiscoveryPartition } from "./discovery-query";

import type { CoverageSelection } from "../domain/coverage-attachment";
import { archivedSelection, conflictingGrid, type gridRead } from "./grid-workspace";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import { readWorkspaceDiscoveryBatches } from "../domain/workspace-discovery";
import { comparisonQuery, currentComparison, lookupComparisonList, type ComparisonEntry, type ComparisonOffer } from "./comparison";
import { useComparisonExpiry } from "./ComparisonReading";
import { ProjectedAnswer } from "./ProjectedAnswer";
import { projectedObjects } from "./projected-objects";
import { ArchivedObject } from "./ArchivedObject";
import { archivedEvidenceObject, archivedEvidenceSource, archivedResources, objectsForSavedSource } from "./archived-objects";
import { archivedResearchTable } from "./archived-table";
import { researchObjectKey } from "./objects";
import { readingFailure, resultForTicket, useRequestIntent, type ReadingFailure, type RequestResult } from "./request-intent";
import type { FollowUp } from "./follow-up-draft";
import { useObjectAvailability, type ObjectCanvasSlot } from "./workspace-ui/object-canvas";
import { WorkbenchConfirm } from "./workspace-ui";
import type { CoverageHead } from "./coverage";
import { materialSearchQuery } from "./discovery-query";
import { isCompoundQuery } from "./parallel-variables";
import { readCurrentPapers } from "../domain/current-paper-client";
import { catalogueYears, currentRows, observationTime, researchSynopsis, sectionReady, usageText, verifiedSummary, type UsageSummary } from "./discovery-summary";
import { AskAboutTitle, ComparisonLinks, DiscoveryNumbers, MaterialList, PartitionBar, ResearchAction, ResearchQuestions } from "./discovery-results";
import { ActionReceipts, Activity, FoldMaterials } from "./discovery-conversation";
import "./discovery-results.css";
import { gridPrompt, gridQuestions, gridUsages, pointLabel, type QuestionLink } from "./grid-questions";
import "./grid-questions.css";
import "./conversation-reading.css";
import {answerFlow,type CandidateGroup} from "./answer-flow";

export type Attachment = Extract<ScopeItem, { kind: "dataset" | "reference" }>;
type Load<T> = { data?: T; error?: string; loading?: boolean; status?: number; code?: string };

function useReading<T>(load: (signal: AbortSignal) => Promise<T>, key: string, basis?: object) {
  const [retry, refresh] = useState(0);
  const { ticket, live } = useRequestIntent(key, retry, basis);
  const [state, setState] = useState<RequestResult<T>>();
  useEffect(() => {
    if (!ticket) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    void load(signal).then(data => {
      if (!signal.aborted && live.current === ticket) setState({ ticket, state: "ready", data });
    }).catch(error => {
      if (signal.aborted || live.current !== ticket) return;
      const failed = readingFailure(error);
      if (!("aborted" in failed)) setState({ ticket, state: "error", ...failed });
    });
    return () => controller.abort();
  }, [ticket, live]);
  const current = !accountSignal.aborted && resultForTicket(ticket, state);
  const result: Load<T> = current || { loading: !!ticket && !accountSignal.aborted };
  return { ...result, ticket, isActive: () => !!ticket && live.current === ticket && !accountSignal.aborted, retry: () => { live.current = undefined; setState(undefined); refresh(value => value + 1); } };
}

function Status({ loading, error, retry }: Load<unknown> & { retry?: () => void }) {
  if (loading) return <p role="status" className="v21-muted">正在读取…</p>;
  return error ? <p role="alert" className="v21-muted">{error} {retry && <button type="button" className="v21-link" onClick={retry}>重试</button>}</p> : null;
}

function GridQuestionLinks({ links, onQuestion }: {
  links: QuestionLink[];
  onQuestion: (question: PublishedHomeQuestion) => void;
}) {
  const [limit, show] = useState(3);
  return <>
    {links.slice(0, limit).map(({ question, anchor }) =>
      <button type="button" className="oe-grid-topic" key={question.questionKey}
        onClick={() => { if (!accountSignal.aborted && !hasAccount()) onQuestion(question); }}>
        <span>{question.title}<small className="v21-muted">
          {anchor.kind === "point" ? "研究点" : "研究区代表点"} · {pointLabel(anchor.point)} · 查看论文所列资料
        </small></span><ChevronRight size={16} aria-hidden="true" />
      </button>)}
    {links.length > limit && <button type="button" className="v21-link" onClick={() => show(n => n + 3)}>更多问题</button>}
  </>;
}

export function GridPanel({ selected, reading, canAdopt, adopted, adopting, onAdopt, onTime, onRetry, open,
  head, questionPool, onQuestion, onResearch, researchBusy, explorer }: {
  explorer?: React.ReactNode;
  selected: CoverageSelection;
  reading: ReturnType<typeof gridRead>;
  canAdopt: boolean;
  adopted: boolean;
  adopting: boolean;
  onAdopt: () => void;
  onTime: () => void;
  onRetry: () => void;
  open: (id: string, mapOnly?: boolean) => void;
  head?: CoverageHead;
  questionPool: readonly PublishedHomeQuestion[];
  onQuestion: (question: PublishedHomeQuestion) => void;
  onResearch?: (question: string) => void;
  researchBusy?: boolean;
}) {
  const material = reading.state === "ready" ? reading.data : undefined;
  const changed = reading.state === "changed" || conflictingGrid(material);
  const browsable = !!material && !changed && !hasAccount() && !accountSignal.aborted &&
    material.coverage.summary.candidateCount === null;
  const topics = useMemo(() => browsable ? gridQuestions(selected, questionPool, head) : undefined,
    [browsable, head, questionPool, selected]);
  return <section className="oe-finding oe-grid-reader" aria-label="网格研究">
    <p className="oe-grid-location v21-muted"><b>{selected.grid.label}</b> {pointLabel(selected.point)}</p>
    {changed && <p role="status">覆盖版本有变化，请重取后重新确认。</p>}
    {reading.state === "unknown" && <p role="status">当前覆盖版本未核实。</p>}
    {reading.state === "failure" && <p role="alert">{reading.failure.message}</p>}
    {reading.state === "loading" && <p role="status">正在核对原格覆盖…</p>}
    {(changed || reading.state === "unknown" || reading.state === "failure") &&
      <button type="button" onClick={onRetry}>重取该格覆盖</button>}
    {material && <>
      {!changed && <div className="oe-grid-topics">
        <div className="oe-grid-heading">
          <h3>{explorer ? "研究此处" : browsable ? "按科研问题浏览" : "研究此处"}</h3>
          <ResearchAction topic query={gridPrompt(selected, adopted)} onResearch={onResearch} busy={researchBusy} />
        </div>
        {explorer}
        {!explorer && browsable && <p className="v21-muted">{!topics ? "暂未加载可定位的科研问题。" :
          topics.local.length ? "仅按首页已加载问题的研究位置匹配，未筛选时段。" :
          "首页已加载的问题中，暂无研究点落在此格。"}</p>}
        {!explorer && topics && <GridQuestionLinks links={topics.local} onQuestion={onQuestion} />}
        {!explorer && !!topics?.adjacent.length && <details>
          <summary>相邻网格的研究问题（{topics.adjacent.length}）</summary>
          <GridQuestionLinks links={topics.adjacent} onQuestion={onQuestion} />
        </details>}
      </div>}
      <GridReading material={material} open={open} />
      <div className="v21-summary-row oe-grid-actions"><button type="button" disabled={!canAdopt || adopted} onClick={onAdopt}>
        {adopted ? "已采用" : adopting ? "正在确认…" : "采用此网格与时段"}</button>
        <button type="button" onClick={onTime}>调整时空条件</button></div>
    </>}
  </section>;
}

export function GridReading({ material, open }: { material: CellMaterials; open: (id: string, mapOnly?: boolean) => void }) {
  const [limit, show] = useState(20);
  const bySource = useMemo(() => [...new Set([...(material.references?.values() ?? [])].flat())], [material]);

  const [expanded, setExpanded] = useState<string>();
  // Public-map-only references never grant catalogue access. Ask the current
  // paper service about ordinary product sources, bound to this same edition.
  const ids = bySource.slice(0, limit).filter(paperId);
  const expected = !conflictingGrid(material) && material.doiIssue?.kind !== "denied" && material.doiHead;
  const sources = useReading(signal => readCurrentPapers(ids, signal, expected || undefined),
    ids.length && expected ? JSON.stringify([ids, expected]) : "", material);
  const records = new Map(sources.data?.records.map(record => [record.id, record]));
  return <div className="oe-grid-coverage">
    <div className="oe-finding-stat"><span>格内产品 <b>{material.products?.length ?? "未知"}</b></span>
      <span>公开地图 DOI <b>{material.dois?.size ?? "未知"}</b></span></div>
    {material.productIssue && <p className="v21-muted">产品 · {material.productIssue.message}</p>}
    {material.doiIssue && <p className="v21-muted">DOI · {material.doiIssue.message}</p>}
    {material.dois && material.dois.size > 0 && <details><summary>格内公开数据集 DOI</summary><ul className="v21-basic-list">
      {[...material.dois.entries()].slice(0, limit).map(([doi, ids]) => <li key={doi} data-doi={doi}><strong>{doi}</strong>
        {ids.length > 0 && <span className="v21-muted"> · 公开来源 {ids.length} 条</span>}</li>)}
    </ul></details>}
    {!!bySource.length && <h3>资料与来源</h3>}
    {!bySource.length && material.products && <p className="v21-muted">{!material.products.length
      ? "当前条件下未查到格内产品。研究热度与产品覆盖分开统计。"
      : "此格暂无可显示的产品来源。"}</p>}
    <Status {...sources} />
    <ul className="v21-rows">{bySource.slice(0, limit).map((id, index) => {
      const paper = records.get(id);
      const usages = paper ? gridUsages(paper) : [];
      return <li key={id}>{paperId(id)
        ? <button type="button" disabled={conflictingGrid(material)} onClick={() => open(id)}>
          <FileText /><span>{paper?.need.product || "核对来源 " + (index + 1)}</span><ChevronRight /></button>
        : <span className="v21-muted">一份来源暂不可读</span>}
        {usages.length > 0 && <div className="oe-grid-source">
          <button type="button" className="v21-link" aria-expanded={expanded === id}
            onClick={() => setExpanded(prev => prev === id ? undefined : id)}>
            <BookOpen size={15} aria-hidden="true" />{expanded === id ? "收起" : "查看"}论文用法（{usages.length}）
          </button>
          {expanded === id && <div className="oe-grid-related">
            <p className="v21-muted">这些论文使用了该资料，研究地点可能在网格外。</p>
            <ol>{usages.map(({ title, usage, variables, questions }, i) =>
              <li key={i}>{title}
                {questions.map((text, j) => <p key={j}>{text}</p>)}
                {usage && <small>{usageText(usage)}</small>}
                {variables && <small>变量 · {variables}</small>}
              </li>)}</ol>
          </div>}
        </div>}
      </li>;
    })}</ul>
    {Math.max(bySource.length, material.dois?.size ?? 0) > limit && <button type="button" className="v21-link" onClick={() => show(value => value + 20)}>更多</button>}
  </div>;
}

export function SearchReading({ query, filters, fit, open, onAccepted, conversation, head, invalidComparisons, onCompare, canvas,
  onResearch, researchBusy, onPartitionChange, initialSection, initialPage, onResult, onResultPending, onAskAbout, onSummary }: {
  fit?: import("../domain/data-access").AccessQuery["fit"];
  onSummary?: (value: UsageSummary | undefined) => void;
  onResultPending?: () => void;
  onAskAbout?: (title: string) => void;
  onResearch?: (question: string) => void;
  researchBusy?: boolean;
  onPartitionChange?: (section: AccessSection) => void;
  initialSection?: AccessSection;
  initialPage?: number;
  onResult?: (page: AccessPage) => void;
  query: string; filters: Filters; open: (id: string) => void; onAccepted: () => void;
  conversation: string; head?: CoverageHead; invalidComparisons: ReadonlySet<ComparisonOffer>; onCompare: (entry: ComparisonEntry) => void; canvas?: ObjectCanvasSlot;
}) {
  const [partition, setPartition] = useState<DiscoveryPartition>(() => initialSection ? { kind: "selected", section: initialSection } : defaultDiscoveryPartition);
  const section = discoveryListSection(partition);
  const [cursor, setCursor] = useState({ filters, page: initialPage ?? 0 });
  const page = cursor.filters === filters ? cursor.page : 0;
  const setPage = (next: number) => setCursor({ filters, page: next });
  useEffect(() => {
    setCursor(previous => previous.filters === filters ? previous : { filters, page: 0 });
  }, [filters]);
  const publicComparison = !fit && !hasAccount() && section !== "timely" && !isCompoundQuery(query);
  const context = useMemo(() => publicComparison ? comparisonQuery(conversation) : undefined,
    [conversation, filters, partition, publicComparison, query]);
  const [paging, setPaging] = useState<{ context: typeof context; page: number; offer: ComparisonOffer }>();
  const comparisonPage = context && paging?.context === context && paging.page === page ? paging.offer : undefined;
  const results = useReading<AccessPage>(signal => {
    const input = materialSearchQuery(query, section, filters, page);
    return context && input ? lookupComparisonList(input, context, signal, comparisonPage) : searchMaterials(query, section, filters, page, signal, undefined, fit);
  }, JSON.stringify([conversation, query, partition, filters, page, comparisonPage?.nextCursor, fit]));
  useObjectAvailability(canvas, !!results.data?.rows.length);
  const offer = results.data?.comparison?.state === "ready" ? results.data.comparison : undefined;
  const expired = useComparisonExpiry(offer && Date.parse(offer.expiresAt));
  const comparable = context && offer && !invalidComparisons.has(offer) && !expired && currentComparison(offer, head) ? offer : undefined;
  const result = results.data;
  const fallback = result && partition.kind === "default" && !result.total && !filters.source &&
    sectionReady(result, "entities") && result.counts.entities > 0;
  useLayoutEffect(() => {
    if (!result || fallback) onResultPending?.();
  }, [result, fallback, onResultPending]);
  function changeSection(next: AccessSection) {
    setPartition({ kind: "selected", section: next });
    setPage(0);
    onPartitionChange?.(next);
  }
  useEffect(() => {
    if (!result) return;
    if (fallback) { changeSection("entities"); return; }
    onAccepted();
    onResult?.(result);
  }, [result, fallback]);
  const records = currentRows(result, section);
  const revision = result?.catalogues?.paper.revision;
  const expected = head?.current ? head.doiHead : undefined;
  const summary = useReading(async signal => {
    const papers = await readCurrentPapers(records.map(row => row.asset.id), signal, expected);
    return verifiedSummary(records, papers, revision ?? "", expected);
  }, !records.length || !revision || expected && revision !== expected.revision ? "" :
    JSON.stringify([revision, expected, records.map(row => row.asset.id)]), result);
  const verified = summary.data;
  const ready = result && sectionReady(result, section);
  const source = section === "timely" ? undefined : result?.catalogues?.[section === "clues" ? "paper" : "haina"];
  const full = result && !fallback;
  const narrative = results.error ? "本次检索没有完成，暂时无法确定结果数量。" :
    !ready || !result ? source?.warning || "目录完整性尚未核实，暂时无法确定命中数量。" :
    summary.loading ? "正在核对论文中的具体用法…" :
    summary.error || (records.length > 0 && !verified) ? "目录已返回资料，论文与资料的对应关系暂时无法核对。" :
    researchSynopsis(result, section, query, verified);
  return <section className="oe-finding" aria-label="研究与数据检索结果">
    <div className="oe-finding-intro">
      <h3>“{query}”</h3>
      {full && ready && <DiscoveryNumbers page={result} section={section} summary={verified} />}
      <PartitionBar page={result} section={section} select={changeSection} />
    </div>
    <Status {...results} />
    {fallback && <p className="v21-muted" role="status">正在读取匹配的实体数据…</p>}
    {(full || results.error) && <div className="oe-finding-reply">
      <p role="status">{narrative}</p>
      <div className="oe-finding-actions">
        <ResearchAction query={query} onResearch={onResearch} busy={researchBusy} />
        {full && result.rows.length > 0 && verified?.groups.length ? <button type="button" className="oe-finding-skip"
          onClick={event => {
            const list = event.currentTarget.closest(".oe-finding")?.querySelector<HTMLElement>("[data-discovery-sources]");
            list?.focus({preventScroll:true});
            list?.scrollIntoView({block:"start",inline:"nearest"});
          }}>查看资料列表 <ChevronRight size={15} aria-hidden="true" /></button> : null}
      </div>
    </div>}
    {full && <>
      {context && comparable && comparable.relations.length > 0 && <ComparisonLinks count={comparable.relations.length}
        compare={index => {
          const relation = comparable.relations[index];
          if (relation && !invalidComparisons.has(comparable) && currentComparison(comparable, head))
            onCompare({ query: context, offer: comparable, relation, filters });
        }} more={comparable.nextCursor ? () => setPaging({ context, page, offer: comparable }) : undefined} />}
      {verified?.groups.length ? <ResearchQuestions groups={verified.groups} summary={verified} result={result} onSummary={onSummary} open={open} /> : null}
      {result.rows.length > 0 && <MaterialList section={section} fit={fit} query={query} result={result} open={open} onPage={setPage} onAskAbout={onAskAbout} />}
    </>}
  </section>;
}

export function TopicReading({ question, canvas, head, onResearch, researchBusy, onSearch }: {
  question: PublishedHomeQuestion; canvas?: ObjectCanvasSlot; head?: CoverageHead;
  onSearch?: (title: string) => void;
  onResearch?: (question: string) => void; researchBusy?: boolean;
}) {
  const catalogue = head?.doiHead;
  const allowed = !hasAccount() && head?.current && catalogue && sameHomeCatalogue(question, catalogue);
  const result = useReading(signal => readPublicHomeMaterials(question, signal),
    allowed ? JSON.stringify([question.questionKey, question.questionVersion, catalogue]) : "");
  useObjectAvailability(canvas, result.data?.kind === "ready" && result.data.paperListedMaterials.length > 0);
  const partialTitle = /(…|\.\.\.)$/u.test(question.title.trim());
  const prompt = partialTitle
    ? `请根据公开的科研问题片段“${question.title}”查找相关研究和数据。题目未完整显示，请标明尚需核实的信息。`
    : question.title;
  return <section className="oe-finding oe-finding-topic">
    <div className="oe-finding-intro"><h3>{question.title}</h3>
      {allowed && result.data?.kind !== "expired" && result.data?.kind !== "missing" && <div className="oe-finding-actions">
        {partialTitle && <small>发布目录仅提供题目片段</small>}
        <ResearchAction topic query={prompt} onResearch={onResearch} busy={researchBusy} />
      </div>}
    </div>
    {allowed ? <Status {...result} /> : <p role="status">此专题的发布范围已失效或暂不可读取。</p>}
    {result.data?.kind === "ready" ? <><p className="v21-muted">论文所列资料 · 版次未核</p>
      <ul className="oe-finding-topic-list">{result.data.paperListedMaterials.map(({name}, index) => <li key={index}>
        {onSearch && name.trim().length <= 1000
          ? <button type="button" title="按资料名称检索" onClick={() => {
            if (allowed && result.isActive()) onSearch(name.trim());
          }}><span>{name}</span><Search size={16} aria-label="查找" /></button>
          : name}
      </li>)}</ul></> :
      result.data && <p className="v21-muted">{result.data.kind === "expired" ? "原专题版次已变化，请重新选择。" : "此专题的关联资料暂不可核对。"}</p>}
  </section>;
}

export function PaperReading({ id, canAttach, active, mapOnly, add, onUnavailable, canvas, withdrawal, beginReading, onAskAbout }: {
  onAskAbout?: (title: string) => void;
  id: string; canAttach: boolean; active: boolean; mapOnly?: boolean; canvas?: ObjectCanvasSlot;
  add: (paper: CurrentPaper, stillActive: () => boolean) => void;
  onUnavailable: (id: string, failure: ReadingFailure) => void;
  withdrawal?: PaperReadWithdrawal;
  beginReading?: () => number;
}) {
  const [tab, setTab] = useState<PaperTab>("overview");
  const [history, setHistory] = useState<string[]>([""]);
  const cursor = history.at(-1) ?? "";
  const [acknowledged, setAcknowledged] = useState<PaperReadWithdrawal | undefined>(() => withdrawal?.target ? withdrawal : undefined);
  const pinned = useRef<{ entry?: object; parent: CurrentPaper } | undefined>(undefined);
  const entry = canvas?.entry;
  const mayAttach = useRef(false);
  useLayoutEffect(() => {
    mayAttach.current = active && canAttach && !mapOnly;
    return () => { mayAttach.current = false; };
  }, [active, canAttach, mapOnly]);
  const bound = pinned.current;
  const basis = bound && bound.entry === entry && bound.parent.id === id ? bound.parent : undefined;
  const target = withdrawal?.target;
  const started = useRef(0);
  const newer = withdrawal?.sentSequence !== undefined && started.current > withdrawal.sentSequence;
  // A locator-only draft has no display head. A pre-submit read can still be stale.
  const displayed = withdrawal?.displayed;
  const matches = !target || (!newer && (!basis || (basis.dsKey === target.dsKey &&
    (!displayed || samePaperHead(basis.head, target.head) || samePaperHead(basis.head, displayed)))));
  const blocked = matches && withdrawal !== acknowledged ? withdrawal : undefined;
  const view = useReading(signal => {
    started.current = beginReading?.() ?? 0;
    return readCurrentPaperView(id, tab, cursor, signal, basis);
  }, mapOnly || (blocked && !blocked.checking) ? "" : JSON.stringify([id, tab, cursor]), entry);
  useLayoutEffect(() => {
    if (view.data) pinned.current = { entry, parent: view.data.parent };
    if (view.error) onUnavailable(id, { error: view.error, status: view.status, code: view.code });
  }, [entry, id, onUnavailable, view.code, view.data, view.error, view.status]);
  const item = blocked ? undefined : view.data?.paper;
  const product = item && productProfile(item);
  const content = view.data?.content;
  const relatedUses = tab === "questions" && content?.kind === "unavailable" && item ? gridUsages(item) : [];
  useObjectAvailability(canvas, !!item && content?.kind !== "unavailable");
  if (mapOnly) return <p role="status">此入口仅展示已授权的原地图范围。</p>;
  return <>
    {blocked ? <Status error={blocked.message} retry={blocked.checking ? undefined : () => { setAcknowledged(blocked); view.retry(); }} /> : <Status {...view} />}
    {item && view.data && <>
      <div className="oe-finding-paper">
      <h3>{item.need.product}</h3>
      <div className="oe-finding-paper-head"><p>{item.need.source} · 当前发布
        {item.papers > 0 && <> · 关联 <b>{item.papers}</b> 篇论文</>}</p>
      {canAttach && active && <button className="v21-primary" type="button" onClick={() => {
        const stillActive = () => mayAttach.current && view.isActive();
        if (view.data && stillActive()) add(view.data.parent, stillActive);
      }}><Plus size={16} />带入追问</button>}
      </div>
      <div className="v21-tabs" aria-label="资料视图">{([["overview", "概览"], ["questions", "关联问题"], ["evidence", "来源依据"]] as const).map(([name, label]) =>
        <button type="button" key={name} aria-pressed={tab === name} onClick={() => { setTab(name); setHistory([""]); }}>{label}</button>)}</div>
      {content?.kind === "overview" && <>
        <dl className="oe-finding-facts">
          {product && <><dt>数据 DOI</dt><dd>{product.doi}</dd></>}
          {product?.publisher && <><dt>发布方</dt><dd>{product.publisher}</dd></>}
          {product?.version && <><dt>产品版次</dt><dd>{product.version}</dd></>}
          {item.need.profile?.coverage && <><dt>空间范围</dt><dd>{item.need.profile.coverage}</dd></>}
          {catalogueYears(item.need.profile) && <><dt>目录年份</dt><dd>{catalogueYears(item.need.profile)}</dd></>}
          {observationTime(item.need.profile?.utcWindow) && <><dt>观测时段</dt><dd>{observationTime(item.need.profile?.utcWindow)}</dd></>}
          {product?.terms && <><dt>登记许可</dt><dd>{product.terms}</dd></>}
          {product && !item.need.profile?.utcWindow && !item.need.profile?.years && <><dt>观测时段</dt><dd>未核实</dd></>}
          {item.need.profile?.access && <><dt>获取方式</dt><dd>{item.need.profile.access}</dd></>}
        </dl>
        <p>{item.need.detail}</p>
        <div className="oe-finding-links">
          {sourceHref(item.need.url) && <a href={sourceHref(item.need.url)} target="_blank" rel="noreferrer">{product?"数据发布页":"来源原页"} ↗</a>}
          {active && <AskAboutTitle title={item.need.product} onAskAbout={onAskAbout} />}
        </div>
      </>}
      {content?.kind === "unavailable" && (tab === "questions" ? <>
        <p role="status">当前版本未提供可核验的关联问题。</p>
        {relatedUses.length>0 && <div className="oe-grid-related">
          <h4>论文用法（{relatedUses.length}）</h4>
          <ol>{relatedUses.map(({title,usage,variables},index)=><li key={index}>
            <strong>{title}</strong>
            {usage && <small>{usageText(usage)}</small>}
            {variables && <small>变量 · {variables}</small>}
          </li>)}</ol>
        </div>}
      </> : <p role="status">资料仍可查看，这部分内容暂时无法读取。</p>)}
      {content?.kind === "study-table" && <>
        <p className="v21-muted">当前用法表收录了 {content.rows.length} 篇论文的研究问题与步骤。</p>
        <ol className="oe-finding-paper-list">
          {content.rows.map(([title, question, step], i) => <li key={i}>
            <strong>{question}</strong>
            <small><BookOpen size={15} aria-hidden="true" />{title}</small>
            <small>研究步骤　{step}</small>
          </li>)}
        </ol>
      </>}
      {content?.kind === "usage-table" && <>
        <p className="v21-muted">以下为论文用法记录，未附原文摘录。</p>
        <p><a href={doiResolverUrl(item.dsKey)} target="_blank" rel="noreferrer">数据集 DOI ↗</a></p>
        {content.constraints && <p><strong>使用条件</strong>　{content.constraints}</p>}
        {content.rows.map(([title, use, variables, context, paper, entity, doi], i) =>
          <details className="oe-finding-article" key={JSON.stringify([paper,entity])} open={i === 0}>
            <summary><span>{title}</span><ChevronRight size={16} aria-hidden="true" /></summary>
            <div>
              {doiResolverUrl(doi) && <a href={doiResolverUrl(doi)} target="_blank" rel="noreferrer">论文原页 ↗</a>}
              {use && <p><strong>资料用途</strong>　{usageText(use)}</p>}
              {variables && <p><strong>变量</strong>　{variables}</p>}
              {context && <p><strong>研究背景</strong>　{context}</p>}
            </div>
          </details>)}
      </>}
      {content?.kind === "questions" && <>
        {content.value.items.length ? <ol className="oe-finding-paper-list">
          {content.value.items.map(question => <li key={JSON.stringify([question.paperId, question.rqId, question.datasetId])}>
            <strong>{question.question}</strong>
            <small><BookOpen size={15} aria-hidden="true" />{question.paperTitle}</small>
          </li>)}
        </ol> : <p className="v21-muted">本页没有可核对的关联问题。</p>}
        {(history.length > 1 || content.value.nextCursor) && <nav className="oe-finding-paper-nav" aria-label="关联问题分页">
          <button type="button" disabled={history.length < 2} onClick={() => setHistory(previous => previous.slice(0,-1))}>上一页</button>
          <span>第 {history.length} 页</span>
          <button type="button" disabled={!content.value.nextCursor || history.includes(content.value.nextCursor)}
            onClick={() => {
              const next = content.value.nextCursor;
              if (next && view.isActive()) setHistory(previous => previous.includes(next) ? previous : [...previous,next]);
            }}>下一页</button>
        </nav>}
      </>}
      {content?.kind === "evidence" && <PublishedEvidence evidence={content.value} />}
      </div>
    </>}
  </>;
}

function PublishedEvidence({ evidence }: { evidence: PaperDatasetEvidence }) {
  const link = doiResolverUrl(evidence.datasetDoi);
  return <>
    {link && <p><a href={link} target="_blank" rel="noreferrer">数据集 DOI ↗</a></p>}
    {evidence.dataset?.description && <p>{evidence.dataset.description}</p>}
    {!evidence.dataset && !evidence.papers.length && <p className="v21-muted">该发布记录没有返回来源依据。</p>}
    {evidence.papers.map((paper, index) =>
      <details key={JSON.stringify([paper.paperId,paper.datasetId])} className="oe-finding-article" open={index === 0}>
        <summary><span>{paper.title}</span><ChevronRight size={16} aria-hidden="true" /></summary>
        <div>
          {paper.doi && doiResolverUrl(paper.doi) && <a href={doiResolverUrl(paper.doi)} target="_blank" rel="noreferrer">论文原页 ↗</a>}
          {paper.usage && <p><strong>数据用途</strong>　{usageText(paper.usage)}</p>}
          {typeof paper.variables === "string" && paper.variables.trim() && <p><strong>变量</strong>　{paper.variables}</p>}
          {paper.quotes.length ? paper.quotes.map(quote => <blockquote key={quote.blockId}>{quote.quote}</blockquote>)
            : <p className="v21-muted">仅有目录记录，尚未取得可核对的原文摘录。</p>}
        </div>
      </details>)}
  </>;
}

export function AnswerEvidence({ turn, record: original, onMap, open, canvas, origins }: { turn: Turn; record?: ResearchRecord; onMap: () => void; canvas?: ObjectCanvasSlot;
  open: (source: { citation: number; key: string }) => void; origins?: ReadableSourceRecords; onCurrentPaper?: (id: string) => void }) {
  const answer = original?.result ?? (turn.record ? undefined : turn.answer);
  const evidenceObject = archivedEvidenceObject(original, origins);
  const selection = archivedSelection(original);
  const range = selection ? original?.researchRange : undefined;
  const references = answer?.answerNotes?.references ?? [];
  const [objectModal, setObjectModal] = useState(false);
  useObjectAvailability(canvas, !!original && (!!selection || !!evidenceObject || !!original.researchDelivery?.receipts.length), objectModal);
  if (!answer) return null;
  return <>
    {range && <div className="v21-evidence-entry"><h3>原轮范围</h3><p>{range.selection.grid.label} · {range.selection.point.map(value => value.toFixed(4)).join(", ")}</p>
      <p className="v21-muted">{range.coverageScope?.summary?.filters.period?.join("–") || "原轮未记录观测年份"}</p>
      <button type="button" className="v21-link" onClick={onMap}>在地球查看原轮范围</button></div>}
    {evidenceObject && original ? <ArchivedObject key={researchObjectKey(evidenceObject)} object={evidenceObject} onModalChange={setObjectModal}
      onAction={action => {
        const source = archivedEvidenceSource(original, action.target, action.id, origins);
        return source && (() => open(source));
      }} /> : <>
      {answer.answerNotes?.basis && <p>{answer.answerNotes.basis}</p>}
      {answer.answerNotes?.limitation && <p>{answer.answerNotes.limitation}</p>}
    </>}
    {!original && <>
      {turn.delivery?.receipts.length ? <FoldMaterials label="研究操作" count={turn.delivery.receipts.length}>
        <ActionReceipts items={turn.delivery.receipts} />
      </FoldMaterials> : null}
      <FoldMaterials label="全部引用" count={references.length}>
        <ol className="oe-finding-paper-list">{references.map((reference,index) => <li key={index}>
          <strong>{index + 1}. {reference.title}</strong>
        </li>)}</ol>
      </FoldMaterials>
    </>}
    {!range && !references.length && !turn.delivery?.receipts.length && !original?.researchDelivery?.receipts.length &&
      !answer.runtimeActionReceipts?.length && !readWorkspaceDiscoveryBatches(answer).length &&
      !answer.answerNotes?.basis && !answer.answerNotes?.limitation && !answer.conversationEvidence?.length &&
      <p className="v21-muted">原轮没有返回可展示的来源依据。</p>}
  </>;
}

export function SavedReferenceReading({ record, citation, openedKey, canvas, origins, onCurrentPaper }: {
  record?: ResearchRecord; citation: number; openedKey: string; canvas?: ObjectCanvasSlot;
  origins?: ReadableSourceRecords; onCurrentPaper?: (id: string) => void;
}) {
  const evidence = readOpenedReference(record, citation, openedKey, origins);
  const [objectModal, setObjectModal] = useState(false);
  useObjectAvailability(canvas, !!evidence, objectModal);
  if (!record || !evidence) return <p className="v21-muted">原轮没有可核实的此项依据。</p>;
  const { source } = evidence;
  const link = source.reference.kind === "web" ? sourceHref(source.reference.url) :
    source.kind === "paper" ? sourceHref(source.paper.need.url) : undefined;
  const objects = objectsForSavedSource(record, citation, evidence);
  const display = savedSourceDisplay(evidence);
  return <>
    <h3>{source.reference.title}</h3>
    <p className="v21-muted">原轮归档</p>
    {source.kind === "paper" && onCurrentPaper && paperId(source.paper.id) &&
      <button type="button" className="v21-link" onClick={() => onCurrentPaper(source.paper.id)}>核对当前资料 <ChevronRight size={15} /></button>}
    {objects.map(object => <ArchivedObject key={researchObjectKey(object)} object={object} onModalChange={setObjectModal} />)}
    {link && <p><a href={link} target="_blank" rel="noreferrer">来源原页 ↗</a></p>}
    {!objects.length && display?.limitation && <p className="v21-muted">{display.limitation}</p>}
    {!objects.length && display?.summary && <p>{display.summary}</p>}
    {!objects.length && !display?.summary && !display?.limitation && <p className="v21-muted">原轮未保存该来源的内容摘录。</p>}
  </>;
}

function SourceSummary({record,open}:{record:ResearchRecord;open:()=>void}){
  const summary=useMemo(()=>{
    const reads=new Map<string,Set<number>>();
    record.result.answerNotes?.references?.forEach((_,i)=>{
      const entry=recordedWebEntry(record,i+1);
      if(!entry?.excerpt)return;
      const host=new URL(entry.url).hostname.replace(/^www\./,"");
      if(!reads.has(host))reads.set(host,new Set());
      reads.get(host)!.add(i+1);
    });
    const failed=new Set<string>();
    for(const op of record.result.runtimeActionReceipts??[]){
      if(op.capability!=="research_web" || op.status==="cancelled" || op.result?.mode!=="read" ||
        op.result.receiptVersion!==1 || !Array.isArray(op.result.searches))continue;
      for(const run of op.result.searches){
        if(run?.kind==="source-read" && run.status==="failed")failed.add(run.engine==="PDF 原文"?"PDF":"网页");
      }
    }
    if(!reads.size || !failed.size)return;
    const sources=Array.from(reads,([host,ids])=>host+"〔"+Array.from(ids).join("、")+"〕");
    return {sources,missing:Array.from(failed).join("、")};
  },[record]);
  if(!summary)return null;
  return <button className="oe-source-summary" onClick={open} type="button">
    <BookOpen size={15} aria-hidden="true"/><span>已读 {summary.sources.join(" · ")}<small>部分{summary.missing}未能读取，查看来源与依据</small></span>
  </button>;
}

function ActiveResearch({turn}:{turn:Turn}) {
  const [start]=useState(()=>Date.now());
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    const timer=window.setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>window.clearInterval(timer);
  },[start]);
  const actions=readResearchProgress(turn.progress,turn.runId)?.actions ?? [];
  const active=actions.slice().reverse().find(a=>a.status==="running");
  const read=actions.some(a=>a.area==="reading" && (a.status==="done"||a.status==="partial") && !!a.count);
  const status=turn.pendingDiscovery ? turn.status : active ? researchProgressAreas[active.area].label+"中…" :
    read && turn.status?.includes("模型答复") ? "已读取部分来源，正在等待模型核对…" : turn.status;
  return <><span className="oe-research-pulse" aria-hidden="true"/>{status}
    {turn.pendingDiscovery && <small>停止本地任务后，远端状态仍需核实。</small>}
    {seconds>=3 && <small aria-hidden="true" style={{fontVariantNumeric:"tabular-nums"}}>已等待 {seconds} 秒</small>}</>;
}

export function TurnReading({ turn, original, evidence, stop, onRestoreQuestion, canRestore, lookup, reply, sending, confirmationError, onTableExpanded, followUp, onFollowUp }: { turn: Turn; original?: ResearchRecord; sending: boolean; confirmationError?: string; evidence: () => void; stop: () => void; onRestoreQuestion?: (text:string) => void; canRestore?: boolean; lookup: () => void;
  reply: (reply: TurnReply, label: string) => void; onTableExpanded?: (runId: string, expanded: boolean) => void;
  followUp?: FollowUp; onFollowUp?: (proposal: FollowUp) => void }) {
  const answer = original?.result ?? (turn.record ? undefined : turn.answer);
  const reading = answer?.conversationEvidence;
  const batches = useMemo(() => readWorkspaceDiscoveryBatches(answer), [answer]);
  const materials = batches.at(-1)?.items;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirmTrigger = useRef<HTMLButtonElement>(null);
  const table = archivedResearchTable(original);
  const candidates = useMemo(()=>researchCandidates(original),[original]);
  const projection = useMemo(() => projectedObjects(original), [original]);
  const tableExpanded = useCallback((expanded: boolean) => onTableExpanded?.(turn.runId, expanded), [onTableExpanded, turn.runId]);
  const resources = archivedResources(original);
  const flow = useMemo(()=>answerFlow(original,candidates,projection?.citations),[original,candidates,projection]);
  const layoutIssue = "layoutIssue" in flow ? flow.layoutIssue : undefined;
  useEffect(() => {
    if (layoutIssue) console.warn("OneEarth", layoutIssue);
  }, [layoutIssue]);
  const placement = "insert" in flow ? flow.insert : undefined;
  const questionCheck = turn.interrupt?.status === "pending" && turn.interrupt.kind === "question-check" ? turn.interrupt.questionCheck : undefined;
  const pending = turn.interrupt?.status === "pending" ? turn.interrupt : undefined;
  useEffect(() => { if (!pending) setConfirmOpen(false); }, [pending]);
  const prompt = pending && pending.kind !== "question-check" ? pending.prompt : undefined;
  const actions = pending && (questionCheck ? [
    { id: "proposed", label: "使用建议问题", primary: true },
    { id: "original", label: "使用原问题" },
  ] : prompt?.options?.map(option => ({ id: option.id, label: option.label })) ?? []);
  const receipts = original?.researchDelivery?.receipts.length || turn.delivery?.receipts.length || answer?.runtimeActionReceipts?.length || 0;
  const hasEvidence = !!(answer?.answerNotes || reading?.length || original?.researchRange || batches.length || receipts);
  const references = answer?.answerNotes?.references?.length ?? 0;
  const evidenceLabels = [batches.length && `${batches.length} 批资料`, references && `${references} 条引用`,
    receipts && `${receipts} 项操作`].filter(Boolean).join(" · ");
  const activity = <Activity run={turn.runId} snapshot={original?.researchProgress ?? turn.progress} active={!!turn.reading} />;
  function candidateCard(group:CandidateGroup, display:"table"|"resources", primary=false) {
    if(display==="resources")return <ArchivedObject object={group.resources} onAction={action=>{
      const url=action.target && group.entries.get(action.target);
      return url && action.kind==="source" ? ()=>{window.open(url,"_blank","noopener,noreferrer");}:undefined;
    }}/>;
    return <ArchivedObject object={canRestore && onRestoreQuestion && !sending && !pending ?
      {...group.table,actions:[{id:"draft-selection",kind:"cite",label:"用勾选资料起草"}]} : group.table}
      initialExpanded={primary && group.count<=4 && typeof window!=="undefined" && window.innerWidth>780}
      onExpandedChange={tableExpanded} onAction={(action,selection)=>{
        if(action.id!=="draft-selection" || !onRestoreQuestion || !canRestore || sending || pending)return;
        const draft=selectedCandidateDraft(group.labels,selection?.rowIds);
        if(draft)return ()=>onRestoreQuestion(draft);
      }}/>;
  }
  const insert=placement?{after:placement.after,content:
    <section className="oe-answer-insert" aria-label="研究候选" data-answer-composition={flow.source} data-answer-view={placement.display}>
      {candidateCard(placement.primary,placement.display,true)}
      {placement.primary.limitation&&<p className="v21-muted">{placement.primary.limitation}</p>}
    </section>}:undefined;
  return <article className="v21-turn oe-research-turn" data-answer-composition={flow.source}>

    <div className="v21-question">{turn.question}</div>
    {turn.status && (turn.reading || !answer) && <div role="status" className="oe-research-progress">
      {turn.reading ? <ActiveResearch turn={turn}/> : turn.status}
      {turn.reading && <button type="button" onClick={stop}><Square size={13} aria-hidden="true" />停止任务</button>}
    </div>}
    {!answer && activity}
    {turn.problem && <div role="alert" className="oe-research-progress">
      <span>{turn.problem.includes("执行器返回的决策字段") ? "答复未通过格式或证据核验，未作为研究结论保存。" : turn.problem}</span>
      <button type="button" title="读取已保存的进度，不会重新运行" onClick={lookup}><RefreshCw size={14} aria-hidden="true" />重读原任务</button>
      {!pending && !answer && <RecoveredSources turn={turn} prepare={canRestore && !sending ? onRestoreQuestion : undefined}/>}
      {onRestoreQuestion && !pending && !answer && <button type="button" disabled={sending || !canRestore}
        title={canRestore ? "只将原问题放回输入框，请核对资料和范围后再发送" : "请先保留或清空当前草稿并完成待处理操作"}
        onClick={()=>onRestoreQuestion(turn.question)}>重新编辑问题</button>}
    </div>}
    {answer?.answerDelivery && <p role="status" className="oe-research-partial">
      {answer.answerDelivery.status === "partial" ? "目前只收到部分结果" : "本轮暂无可核实的结果"}
      {answer.answerDelivery.reason === "timeout" ? "，回答整理超时。" : "，回答整理未完成。"}
    </p>}
    {answer && original && <SourceSummary record={original} open={evidence}/>}
    {answer ? <>{answer.message.trim() && (projection || flow.citations.length || insert
      ? <ProjectedAnswer model={projection??{body:answer.message,citations:[],charts:[]}} url={location.origin} citations={flow.citations} insert={insert}/>
      : <MarkdownReading body={answer.message} url={location.origin} />)}
      {table && <ArchivedObject key={researchObjectKey(table)} object={table} onExpandedChange={tableExpanded} />}
      {candidates.some(group=>group.count>1||group!==placement?.full||placement.primary.count<group.count) && <details className="oe-turn-fold oe-answer-more">
        <summary>{placement?"全部资料与其他视图":"查看本轮资料"}<span>{batches.length} 批</span><ChevronDown size={15} aria-hidden="true"/></summary>
        {candidates.map(group=><section key={researchObjectKey(group.table)}>
          {candidates.length>1 && <p className="v21-muted">{group.query}</p>}
          {(placement?.full!==group||placement.display!=="resources"||placement.primary.count!==group.count) && candidateCard(group,"resources")}
          {group.count>1 && candidateCard(group,"table")}
          {group.limitation && <p className="v21-muted">{group.limitation}</p>}
        </section>)}
      </details>}
      {!candidates.length && <FoldMaterials label="本批资料" count={materials?.length ?? 0}>
        {resources ? <ArchivedObject key={researchObjectKey(resources)} object={resources} /> :
          <ul className="v21-basic-list v21-evidence-entry">{materials?.map(item =>
            <li key={item.id}><strong>{item.title}</strong><small>{item.source}</small></li>)}</ul>}
      </FoldMaterials>}
      {!answer.message.trim() && reading?.length ? <FoldMaterials label="阅读记录" count={reading.length}>
        <section className="v21-evidence-entry"><h3>阅读记录</h3>{reading.map(item =>
          <article key={item.url + "/" + item.readAt}><h4>{item.title}</h4><blockquote>{item.excerpt}</blockquote></article>)}</section>
      </FoldMaterials> : null}
      {activity}
      {hasEvidence && <button type="button" aria-label="本轮来源与依据" className="oe-research-evidence" onClick={evidence}>
        <BookOpen size={15} aria-hidden="true" /><span>本轮来源与依据</span>{evidenceLabels && <small>{evidenceLabels}</small>}
        <ChevronRight size={15} aria-hidden="true" />
      </button>}
      {followUp && !sending && onFollowUp && <button type="button" className="oe-research-follow"
        title="带入输入框，编辑后再发送" onClick={() => onFollowUp(followUp)}>{followUp.text}<ArrowUpRight size={16} aria-hidden="true" /></button>}</>
      : turn.draft && <p className="v21-stream" aria-busy={turn.reading}>{turn.draft}</p>}
    {pending && <section className="v21-evidence-entry">
      <h3>{questionCheck ? "确认研究问题" : prompt?.question}</h3>
      {questionCheck && <p>{questionCheck.proposedQuestion}</p>}
      {actions?.length ? <button ref={confirmTrigger} type="button" disabled={sending} onClick={() => setConfirmOpen(true)}>
        {questionCheck ? "核对研究问题" : "选择确认项"}</button> : null}
      {questionCheck ? <p className="v21-muted">也可在输入框编辑后发送。</p> :
        !actions?.length && <p className="v21-muted">在输入框回答此追问。</p>}
    </section>}
    <WorkbenchConfirm open={confirmOpen && !!pending && !!actions?.length} title={questionCheck ? "确认研究问题" : prompt?.question ?? "确认"}
      actions={actions ?? []} pending={sending} error={confirmationError} returnFocusRef={confirmTrigger}
      onCancel={() => setConfirmOpen(false)} onConfirm={id => {
        if (!pending || sending) return;
        if (questionCheck) {
          if (id === "original" && questionCheck.originalQuestion) reply({ choice: "original" }, questionCheck.originalQuestion);
          if (id === "proposed" && questionCheck.proposedQuestion) reply({ choice: "proposed" }, questionCheck.proposedQuestion);
        } else {
          const option = prompt?.options?.find(option => option.id === id);
          if (option) reply({ optionId: option.id }, option.label);
        }
      }}>{questionCheck?.proposedQuestion}</WorkbenchConfirm>
  </article>;
}
