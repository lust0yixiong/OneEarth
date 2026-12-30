import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, FileText, ListTree, MessageCircle, MessageSquarePlus, PanelsTopLeft } from "lucide-react";
import { accessSections, type AccessPage, type AccessRow, type AccessSection } from "../domain/data-access";
import { doiIdentifier, doiResolverUrl, paperId } from "../domain/paper-record";
import { assessTimeFit, formatSpaceFit, formatTimeFit, validSpaceFit, type FitRequest } from "../domain/spatial-fit";
import { sourceHref } from "./materials";
import { catalogueYears, materialNumber, matchingField, questionForSearch, sectionReady, type QuestionGroup, type UsageSummary } from "./discovery-summary";

const sections: AccessSection[] = ["clues", "entities", "timely"];
const accessLabels = { public: "标称公开", restricted: "需申请", workspace: "工作区内", unknown: "权限待核" };

export function ResearchAction({ query, onResearch, busy, topic = false }: {
  query: string; onResearch?: (question: string) => void; busy?: boolean; topic?: boolean;
}) {
  const question = topic ? query.trim() : questionForSearch(query);
  if (!onResearch || !question) return null;
  return <button className="oe-finding-ask" type="button" title="把当前问题填入输入框，编辑后再发送" disabled={busy}
    onClick={() => { if (!busy) onResearch(question); }}>
    <MessageSquarePlus size={15} aria-hidden="true" />{topic ? "起草提问" : "起草追问"}
  </button>;
}

export function PartitionBar({ page, section, select }: { page?: AccessPage; section: AccessSection; select: (section: AccessSection) => void }) {
  return <div className="oe-finding-filters" role="group" aria-label="资料类型">
    {sections.map(id => {
      const count = page && sectionReady(page, id) ? page.counts[id] : undefined;
      return <button type="button" key={id} aria-pressed={section === id} onClick={() => select(id)}>
        {accessSections[id]}{count !== undefined && <span>{count.toLocaleString("zh-CN")}</span>}
      </button>;
    })}
  </div>;
}

export function ResearchQuestions({ groups, open, summary, onSummary, result }: {
  groups: QuestionGroup[]; open: (id: string) => void;
  summary?: UsageSummary; onSummary?: (value: UsageSummary | undefined) => void; result?: AccessPage;
}) {
  const [limit, setLimit] = useState(3);
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  const latest = useRef(onSummary);
  useLayoutEffect(() => { latest.current = onSummary; }, [onSummary]);
  useLayoutEffect(() => {
    latest.current?.(expanded && summary ? { ...summary, groups: groups.slice(0, limit) } : undefined);
    return () => latest.current?.(undefined);
  }, [expanded, limit, summary, groups]);
  const numberFor = (assetId: string) => {
    const index = result?.rows.findIndex(row => row.asset.id === assetId) ?? -1;
    return result && index >= 0 ? materialNumber(result, index) : undefined;
  };
  return <section className="oe-finding-card" aria-label="论文中的研究问题">
    <header>
      <ListTree size={17} aria-hidden="true" />
      <h4>研究问题与数据用法</h4><span>{groups.length} 个</span>
      <button type="button" aria-label={expanded ? "收起研究问题" : "展开研究问题"} aria-expanded={expanded}
        aria-controls={id} onClick={() => setExpanded(value => !value)}>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
    </header>
    <div hidden={!expanded} id={id}>
      <div className="oe-finding-columns" aria-hidden="true"><span>论文中的科研问题</span><span>数据与作用</span><span>关键变量</span></div>
      {groups.slice(0, limit).map((group, i) => <details className="oe-finding-group" key={i}>
        <summary>
          <span className="oe-finding-prompt" title={group.title}>
            <b><span className="oe-finding-q-index">问题 {i + 1}</span>{group.title}</b>
            {group.members.length > 1 && <small>涉及 {group.members.length} 份资料</small>}</span>
          <span className="oe-finding-dataset">
            <span className="oe-finding-member" title={group.members[0].title}>{group.members[0].title}</span>
            {group.members[0].role && <small>{group.members[0].role}</small>}
          </span>
          <span className="oe-finding-variable">{group.members[0].variables || "未列明"}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="oe-finding-peek">
          {group.paper && <p className="oe-finding-publication"><BookOpen size={15} aria-hidden="true" />{group.paper}</p>}
          {group.members.map(member => <div key={member.assetId}>
            <button type="button" onClick={() => open(member.assetId)}>
              <span>{numberFor(member.assetId) !== undefined && <>资料 {numberFor(member.assetId)}　</>}{member.title}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {member.usage && <p>{member.usage}</p>}
            {member.variables && <p><strong>变量</strong>　{member.variables}</p>}
          </div>)}
        </div>
      </details>)}
      {groups.length > 3 && <button className="oe-finding-more" type="button"
        onClick={() => setLimit(limit >= groups.length ? 3 : limit + 10)}>
        {limit >= groups.length ? "收起更多问题" : `再看 ${Math.min(10, groups.length - limit)} 个问题`}
      </button>}
    </div>
  </section>;
}

export function AskAboutTitle({ title, onAskAbout }: { title: string; onAskAbout?: (title: string) => void }) {
  if (!onAskAbout || !title.trim() || title.length > 1000) return null;
  return <button type="button" className="oe-finding-prepare" title="仅将资料标题放入输入框，编辑后再发送"
    onClick={() => onAskAbout(title.trim())}><MessageCircle size={15} aria-hidden="true" />按标题提问</button>;
}

function MaterialRow({ row, number, match, open, onAskAbout, fit }: {
  fit?: FitRequest;
  row: AccessRow; number: number; match?: string; open: (id: string) => void; onAskAbout?: (title: string) => void;
}) {
  const { asset } = row;
  const local = !!asset.holding;
  const doi = doiIdentifier(asset.canonicalId) ?? doiIdentifier(asset.datasetId) ?? doiIdentifier(asset.url);
  const date = catalogueYears(asset.profile);
  const origin = [...new Set([asset.holding?.channelName, asset.source].filter(Boolean))].join(" · ");
  const source = sourceHref(asset.url) ?? doiResolverUrl(doi);
  const assessment = fit && row.fit?.coverageRevision === fit.coverageRevision &&
    row.fit.cellId === fit.selection.id && validSpaceFit(row.fit.space) ? row.fit : undefined;
  const canReadTime = assessment && assessment.space.status !== "expired" && assessment.space.status !== "unavailable";
  const meta = <>
    {match && <span className="oe-finding-matched">匹配{match}</span>}
    {origin && <span className="oe-finding-origin" title={origin}>{origin}</span>}
    {date && <span>{fit && "目录年份 "}{date}</span>}
    {asset.holding && <span>{accessLabels[asset.holding.access]}</span>}
    {asset.card?.size && <span>{asset.card.size}</span>}
    {!!row.papers && <span>关联 {row.papers} 篇论文</span>}
    {row.mappable && <span>可定位</span>}
  </>;
  const label = <span className="oe-finding-label">
    <strong><span className="oe-finding-row-number">资料 {number}</span>{asset.title}</strong>
    <small>{meta}</small>
    {fit && <small>{assessment ? <>
      <span>{formatSpaceFit(assessment.space)}</span>
      <span>{formatTimeFit(assessTimeFit(canReadTime ? asset.profile : undefined, fit.utcWindow))}</span>
    </> : "选区与观测时段暂未核实"}</small>}
  </span>;
  if (paperId(asset.id)) return <li className="oe-finding-row">
    <button className="oe-finding-open" type="button" onClick={() => open(asset.id)}>
      {label}
      <span className="oe-finding-view">查看资料<ChevronRight size={16} aria-hidden="true" /></span>
    </button>
  </li>;
  return <li className="oe-finding-row">
    <details><summary>{label}
      <span className="oe-finding-view"><span>详情</span><ChevronDown size={16} aria-hidden="true" /></span></summary>
      <div className="oe-finding-peek">
        {asset.description && <p>{asset.description}</p>}
        {asset.profile?.coverage && <p><strong>空间范围</strong>　{asset.profile.coverage}</p>}
        {date && <p><strong>{local ? "登记年份" : "目录年份"}</strong>　{date}</p>}
        {asset.profile?.access && <p>{asset.profile.access}</p>}
        {doi && <p>DOI　{doi}</p>}
        <div className="oe-finding-links">
          {source && <a href={source} target="_blank" rel="noreferrer">来源原页 <ArrowUpRight aria-hidden="true" size={15} /></a>}
          <AskAboutTitle title={asset.title} onAskAbout={onAskAbout} />
        </div>
        {!source && !asset.description && !asset.profile?.coverage && !doi && <p>目录暂未提供更多信息。</p>}
      </div>
    </details>
  </li>;
}

export function MaterialList({ section, query = "", result, onPage, open, onAskAbout, fit }: {
  fit?: FitRequest;
  section: AccessSection; query?: string; result: AccessPage; onPage: (page: number) => void; open: (id: string) => void;
  onAskAbout?: (title: string) => void;
}) {
  return <section data-discovery-sources="" tabIndex={-1} className="oe-finding-card oe-finding-materials" aria-label="检索资料">
    <header><FileText size={17} aria-hidden="true" /><h4>{accessSections[section]}</h4>
      {sectionReady(result, section) && <span>{result.total} 份</span>}</header>
    <ul>{result.rows.map((row, i) => <MaterialRow row={row} key={row.key} open={open} fit={fit}
      number={materialNumber(result, i)} match={matchingField(row, query, result.parallelCounts)} onAskAbout={onAskAbout} />)}</ul>
    {sectionReady(result, section) && result.pages > 1 && <nav aria-label="检索分页">
      <button type="button" aria-label="上一页" disabled={result.page === 0} onClick={() => onPage(result.page - 1)}><ChevronLeft size={16} /></button>
      <span>{result.page + 1} / {result.pages}</span>
      <button type="button" aria-label="下一页" disabled={result.page + 1 >= result.pages} onClick={() => onPage(result.page + 1)}><ChevronRight size={16} /></button>
    </nav>}
  </section>;
}

export function DiscoveryNumbers({ page, summary, section }: { page: AccessPage; section: AccessSection; summary?: UsageSummary }) {
  if (!sectionReady(page, section)) return null;
  const total = page.counts[section];
  return <div className="oe-finding-stat" aria-live="polite">
    <span><b>{total.toLocaleString("zh-CN")}</b> 份{accessSections[section]}</span>
    {page.parallelCounts?.map(({term, counts}) => <span key={term}>
      {term} · {counts[section] === 0 ? "本次未检到" : `${counts[section]} 份`}
    </span>)}
    {summary && summary.papers > 0 && <>
      <span>{page.pages > 1 || summary.count !== total ? "本页" : ""}关联 <b>{summary.papers}</b> 篇论文</span>
      <span><b>{summary.usages}</b> 条用法</span>
    </>}
  </div>;
}

export function ComparisonLinks({ count, more, compare }: { count: number; more?: () => void; compare: (index: number) => void }) {
  const [selection, select] = useState(0);
  const selected = selection < count ? selection : 0;
  if (!count) return null;
  return <div className="oe-finding-comparisons" role="group" aria-label="双端对照">
    {count > 1 && <label>
      <select aria-label="选择本页对照组" value={selected} onChange={event => select(Number(event.currentTarget.value))}>
        {Array.from({length: count}, (_, index) => <option key={index} value={index}>对照组 {index + 1} / {count}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>}
    <button type="button" onClick={() => compare(selected)}>
      <PanelsTopLeft size={16} aria-hidden="true" />双端对照与地图联动
      <ChevronRight size={15} aria-hidden="true" />
    </button>
    {more && <button className="oe-finding-next" type="button" onClick={more}>更多对照</button>}
  </div>;
}
