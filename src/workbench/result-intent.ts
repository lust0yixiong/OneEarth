import type { AccessPage, AccessSection } from "../domain/data-access";
import { sectionReady, type UsageSummary } from "./discovery-summary";
import { paperId } from "../domain/paper-record";

type RowHint = { kind: "paper" | "title"; index: number; id: string; text: string };
type QuestionHint = { kind: "question"; index: number; text: string };
export type ResultHint = RowHint | QuestionHint;
const clean = (text: string) => text.replace(/[\u0000-\u001F\u007F]/gu, " ").replace(/\s+/gu, " ").trim();
const digit = (s: string) => "零一二三四五六七八九".indexOf(s.replace("两","二"));
function numberOf(value: string) {
  if (/^\d+$/.test(value)) return Number(value);
  if (value.length === 1 && value !== "十") return digit(value);
  const [a,b] = value.split("十");
  return (a ? digit(a) : 1) * 10 + (b ? digit(b) : 0);
}
export function readPosition(text: string) {
  const match = /第\s*([0-9]{1,5}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*(个问题|个科研问题|条问题|问|个数据集|个资料|项资料|条线索|份|篇|条|项|个|行|款|种)(?!月|世纪|年|季度|小时|周期|国家|城市|省)/u.exec(text);
  if (!match) return;
  const index = numberOf(match[1]);
  return { index, phrase:match[0], kind: /问/u.test(match[2]) ? "question" : /^(?:个|条|项|行|种)$/u.test(match[2]) ? "both" : "row" } as const;
}

export function resultChoices(page: AccessPage | undefined, section: AccessSection, summary?: UsageSummary) {
  if (!page || !sectionReady(page,section)) return [];
  const choices: ResultHint[] = [];
  if (section === "clues" && summary) {
    for (const [i,group] of summary.groups.entries()) {
      if (group.members.length && group.members.every(m => page.rows.some(row => row.asset.id === m.assetId)))
        choices.push({kind:"question",index:i + 1,text:clean(group.title)});
    }
  }
  for (const [i,row] of page.rows.entries()) {
    const { id, title } = row.asset;
    if (!title?.trim()) continue;
    choices.push({kind:section === "clues" && paperId(id) ? "paper" : "title",index:page.page * page.limit + i + 1,id,text:clean(title)});
  }
  return choices;
}

export function focusChoices(text: string, choices: ResultHint[]) {
  const at = readPosition(text);
  if (!at) return choices;
  return choices.filter(c => c.index === at.index && (at.kind === "both" || (at.kind === "question") === (c.kind === "question")));
}
export function needsResult(text:string) {
  return !!readPosition(text) || /这(?:些|几|两|三|批|组|份|篇|条|一批|组资料)|它们|上述|上面(?:的|那)|前者|后者|刚才的|这两者|哪(?:一|几)(?:个|篇|份|条)/u.test(text);
}
export function describeChoice(c:ResultHint) {
  return c.kind === "question" ? "问题 " + c.index : "资料 " + c.index;
}
export function clarifyChoice(c:ResultHint, original:string) {
  const ask=original.trim();
  const position=readPosition(ask);
  const title="《"+c.text+"》";
  // A result index is local to the search page. It is never a citation number.
  // Resolve it *in the editable draft* before sending it as a one-item scope.
  const target=c.kind==="question" ? "这个研究问题" : c.kind==="paper" ? "这份引用资料" : "这份资料";
  const clarified=position && position.index===c.index ? ask.replace(position.phrase,target) : ask;
  const label=c.kind==="question" ? "研究问题" : c.kind==="paper" ? "当前资料" : "资料标题";
  if (clarified) return label+" "+title+"\n"+clarified;
  return c.kind==="question" ? c.text : "请核查"+title+"的适用范围、时间分辨率和获取条件。";
}
