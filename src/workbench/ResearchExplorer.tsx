import { useState } from "react";
import { BookOpen, ChevronRight, ExternalLink, ListTree, MapPin, MessageSquarePlus, RefreshCw } from "lucide-react";
import { cellToLatLng, isValidCell } from "h3-js";
import { doiIdentifier, doiResolverUrl } from "../domain/paper-record";
import { usageText } from "./discovery-summary";

export type StudyUse = {
  id: string;
  title: string;
  doi: string;
  paper: string;
  usage: string;
  titleZh?: string;
  paperZh?: string;
  usageZh?: string;
  variables: string;
  year?: number;
  cell: string;
};
export type StudyGroup = {
  key: string;
  title: string;
  original: string;
  cardPending?: boolean;
  canTranslate?: boolean;
  fullZh?: string;
  translationStatus?: "seed" | "machine" | "reviewed" | "pending" | "unavailable";
  translationRevision?: string;
  topic: string;
  uses: StudyUse[];
  total: number;
};
type Props = {
  groups: StudyGroup[];
  cell?: string;
  loading: boolean;
  failed: boolean;
  more?: () => void;
  onSelect: (group: StudyGroup) => void;
  onPaper: (id: string) => void;
  onAsk: (text: string) => void;
  onTranslate?: () => void;
  onFocus: (cell: string) => void;
  busy: boolean;
  retry: () => void;
  total: number;
  leads?: {name:string;version:string}[];
  onLead?: (name:string)=>void;
};

type Language = "zh" | "original";
type LanguageProps = { language: Language; change: (next: Language) => void };

function LanguageSwitch({ language, change }: LanguageProps) {
  return <div className="oe-study-language" role="group" aria-label="内容语言">
    <button type="button" aria-pressed={language === "zh"} onClick={() => change("zh")}>中文</button>
    <button type="button" aria-pressed={language === "original"} onClick={() => change("original")}>原文</button>
  </div>;
}

const hasChinese = (s: string) => /\p{Script=Han}/u.test(s);
function questionText(group: StudyGroup, language: Language, compact = false) {
  const original = group.original.trim();
  const title = group.title.trim();
  if (language === "original") return original;
  if (compact && hasChinese(title)) return title;
  return group.fullZh?.trim() || (hasChinese(title) ? title : original || title);
}

function translationLabel(group: StudyGroup) {
  const full = !!group.fullZh?.trim();
  const summary = group.title.trim() !== group.original.trim() && hasChinese(group.title);
  if (group.translationStatus === "pending") return "正在翻译";
  if (group.translationStatus === "machine") return full ? "机器翻译 · 待核对" : "机器翻译 · 中文概述";
  if (group.translationStatus === "reviewed" && full) return "译文已审校";
  if (full) return "中文译文";
  if (group.translationStatus === "unavailable") return summary ? "中文概述 · 全文暂未提供" : "译文暂未提供";
  if (summary) return "中文概述 · 全文待翻译";
  return hasChinese(group.original) ? "中文原文" : "译文暂未提供";
}

function materialText(use: StudyUse, language: Language) {
  return language === "original"
    ? { title: use.title, paper: use.paper, usage: use.usage }
    : { title: use.titleZh?.trim() || use.title, paper: use.paperZh?.trim() || use.paper,
      usage: use.usageZh?.trim() || usageText(use.usage) };
}

function shorten(text: string, limit: number) {
  return text.length <= limit ? text : text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, "") + "…";
}

// Keep identifiers whole, then budget the remaining Composer space between
// the two question texts. Switching the display language never changes a draft.
export function studyDraft(group: StudyGroup) {
  const title = questionText(group, "zh");
  if (!title) return "";
  const original = group.original.trim();
  const source = original !== title ? original : "";
  const dois = new Set(group.uses.map(u => doiIdentifier(u.doi)).filter(Boolean));
  const centers = new Set(group.uses.map(u => gridPosition(u.cell)).filter(Boolean));
  const references: string[] = [];
  let available = 3000;
  for (const [label, values] of [["数据集 DOI", dois], ["研究区网格中心（仅供定位）", centers]] as const) {
    if (!values.size) continue;
    let line = label + " ";
    let included = 0;
    for (const value of values) {
      const entry = (included ? "、" : "") + value;
      if (line.length + entry.length > available) break;
      line += entry;
      included++;
    }
    if (included) {
      references.push(line);
      available -= line.length + 1;
    }
    if (included < values.size) references.push(label + " 仅列出部分条目，请核对完整清单。");
  }
  const caption = !source ? "研究问题" : group.translationStatus === "machine" ? "机器译文" :
    group.fullZh?.trim() ? "中文译文" : "中文概述";
  const instruction = "请围绕以下问题检索相关论文与数据，按数据集 DOI 核对用途、研究区、适用时段与限制，并列出可核对的来源。";
  const room = 4000 - instruction.length - references.join("\n").length - 100;
  const sourceLimit = source ? Math.min(source.length, Math.max(Math.floor(room / 2), room - title.length)) : 0;
  const zh = shorten(title, room - sourceLimit);
  const raw = shorten(source, sourceLimit);
  const note = /(?:…|\.\.\.)$/u.test(zh) || /(?:…|\.\.\.)$/u.test(raw) ? "题目含节选，请先核实完整问题。" : "";
  return [instruction + note, caption + "“" + zh + "”", raw && "问题原文“" + raw + "”", ...references].filter(Boolean).join("\n");
}

function gridPosition(cell: string) {
  if (!cell || !isValidCell(cell)) return;
  const [lat, lon] = cellToLatLng(cell);
  return Math.abs(lon).toFixed(2) + "°" + (lon < 0 ? "W" : "E") + " " +
    Math.abs(lat).toFixed(2) + "°" + (lat < 0 ? "S" : "N");
}

function QuestionRow({ group, cell, onSelect, language }: { group: StudyGroup; cell: string; language: Language; onSelect: Props["onSelect"] }) {
  const example = group.uses.find(use => use.cell === cell);
  const preview = example && materialText(example, language);
  const title = questionText(group, language, true);
  const original = group.original.trim();
  const expand = original && (original !== title || title.length > 100);
  return <li>
    <button className="oe-study-open" type="button" onClick={() => onSelect(group)}>
      <span className="oe-study-brief">
        <span className="oe-study-meta">
          {group.topic && group.topic !== "未分类" && <span>{group.topic}</span>}
          <span>同题共 {group.total} 条关联用法</span>
          {language === "zh" && group.translationStatus === "machine" && <span>机器翻译</span>}
        </span>
        <strong>{title || "题目未列出"}</strong>
        {preview?.title && <span className="oe-study-preview">{preview.title}</span>}
        {preview?.usage && <span className="oe-study-usage">{preview.usage}</span>}
      </span>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
    {expand && <details className="oe-study-original">
      <summary>查看问题原文</summary>
      <p>{original}</p>
    </details>}
  </li>;
}

function StudyMaterial({ use, onPaper, onFocus, language }: { use: StudyUse; language: Language } & Pick<Props, "onPaper" | "onFocus">) {
  const doi = doiIdentifier(use.doi), href = doiResolverUrl(doi);
  const position = gridPosition(use.cell);
  const { title, paper, usage } = materialText(use, language);
  const label = title.trim() || doi || "查看资料详情";
  return <li className="oe-study-use">
    <div className="oe-study-line">
      {use.id ? <button className="oe-study-dataset" type="button" onClick={() => onPaper(use.id)}>
        {label}
      </button> : <strong>{label}</strong>}
      {position && <button className="oe-study-locate" type="button" onClick={() => onFocus(use.cell)}
        title={"研究区网格中心 · " + position} aria-label={"定位研究区网格 · " + position}>
        <MapPin size={16} aria-hidden="true" />定位
      </button>}
    </div>
    {usage && <p>{usage}</p>}
    {use.variables && <p><span className="oe-study-field">变量</span>{use.variables}</p>}
    {paper && <div className="oe-study-source"><BookOpen size={15} aria-hidden="true" />
      <span>{paper}</span>
    </div>}
    {use.year !== undefined && Number.isInteger(use.year) && <span className="oe-study-year">数据集发布于 {use.year} 年</span>}
    {doi && href && <a className="oe-study-doi" href={href} rel="noreferrer" target="_blank">
      <span>DOI {doi}</span><ExternalLink size={13} aria-hidden="true" />
    </a>}
  </li>;
}

function Topic({ group, busy, onAsk, onPaper, onFocus, onTranslate, language, change }: { group: StudyGroup } &
  LanguageProps & Pick<Props, "busy" | "onAsk" | "onPaper" | "onFocus" | "onTranslate">) {
  const title = questionText(group, language);
  const original = group.original.trim();
  const draft = studyDraft(group);
  const canTranslate = onTranslate && original && !group.fullZh?.trim() &&
    group.translationStatus !== "pending" && !(hasChinese(original) && group.title.trim() === original);
  return <>
    <header className="oe-study-intro">
      <div className="oe-study-line">
        <div className="oe-study-meta">
          {group.topic && group.topic !== "未分类" && <span>{group.topic}</span>}
          <span>{group.total} 条关联用法</span>
        </div>
        {draft && <button className="oe-study-ask" type="button" disabled={busy || draft.length > 4000}
          onClick={() => onAsk(draft)} title="将这个问题填入输入框，编辑后再发送">
          <MessageSquarePlus size={16} aria-hidden="true" />起草提问
        </button>}
      </div>
      {original && <div className="oe-study-languages">
        <LanguageSwitch language={language} change={change} />
        <span role="status" className="oe-study-translation-state">{translationLabel(group)}</span>
        {canTranslate && <button type="button" className="oe-study-translate" disabled={busy}
          onClick={onTranslate}>翻译全文</button>}
      </div>}
      <h3>{title || "题目未列出"}</h3>
      {language==="zh" && group.cardPending && <p className="oe-study-note">部分资料暂显示原文，译文就绪后可查看。</p>}
      <p className="oe-study-note">地图标出论文的研究区网格，资料的实际覆盖范围需另行核对。</p>
    </header>
    <ol className="oe-study-items" aria-label="研究资料与论文用法">
      {group.uses.map((use, index) =>
        <StudyMaterial key={JSON.stringify([use.id, use.cell, index])} use={use} language={language} onFocus={onFocus} onPaper={onPaper} />)}
    </ol>
  </>;
}

export function ResearchExplorer({ groups, cell, loading, failed, more, onSelect, onPaper, onAsk, onFocus, busy, retry, total, leads, onLead, onTranslate }: Props) {
  const [language, change] = useState<Language>("zh");
  const grid = cell !== undefined;
  const group = groups[0];
  const empty = grid ? !groups.length : !group?.uses.length;
  const heading = grid ? "按科研问题浏览" : "科研问题与资料";
  return <section className="oe-study" aria-label={heading} aria-busy={loading}>
    {grid ? <>
      <header className="oe-study-list-head">
        <h3><ListTree size={17} aria-hidden="true" />{heading}</h3>
        {(!empty || (!failed && !loading)) && <span>本研究区网格 · {total} 个问题</span>}
        {!empty && <LanguageSwitch language={language} change={change} />}
      </header>
      {!!leads?.length && <details className="oe-study-leads">
        <summary>海纳线索（{leads.length}）</summary>
        <p className="oe-study-note">按 DOI 或产品编号匹配。点击起草核对问题，覆盖范围待确认。</p>
        {leads.map((item,i)=><button key={i} type="button" disabled={busy||!onLead} onClick={()=>onLead?.(item.name)}>
          <span>{item.name}</span><small>目录版本 {item.version}</small>
        </button>)}
      </details>}
      <ol className="oe-study-items">
        {groups.map(item => <QuestionRow key={item.key} group={item} language={language} cell={cell} onSelect={onSelect} />)}
      </ol>
    </> : group && <Topic key={group.key} group={group} language={language} change={change} onTranslate={failed || loading ? undefined : onTranslate} onAsk={onAsk} busy={busy} onPaper={onPaper} onFocus={onFocus} />}
    {loading ? <p className="oe-study-status" role="status">{grid ? "正在查找研究区内的问题…" : "正在核对关联资料…"}</p> :
      failed ? <div className="oe-study-status" role="alert">
        {grid ? "暂时无法读取网格内的问题。" : "暂时无法核对关联资料。"}
        <button type="button" onClick={retry}><RefreshCw size={14} aria-hidden="true" />重试</button>
      </div> :
      more ? <button type="button" className="oe-study-more" onClick={more}>
        {grid ? "查看更多问题" : "查看更多资料"}
      </button> :
      empty && <p className="oe-study-status" role="status">
        {grid ? "当前条件下，这个研究区网格暂无已发布的问题。" : "暂未列出可核对的关联资料。"}
      </p>}
  </section>;
}
