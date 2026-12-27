import { readAccessPage } from "../domain/data-access-client";
import type { AccessPage, AccessQuery, AccessRow, AccessSection } from "../domain/data-access";

// Only isolated, known variable names form alternatives. Qualifiers remain conjunctive.
const variables = new Set(["气温","温度","降水","降水量","降雨","降雨量","湿度","风速","风向","气压","海温","盐度","蒸发量","径流","水位","水温","土壤湿度","植被","积雪","辐射","temperature","precipitation","rainfall","humidity","salinity"]);
export function parallelTerms(text: string) {
  const terms = [...new Set(text.trim().split(/[\s、，,]+/u).filter(Boolean))];
  const names = terms.filter(t => variables.has(t.toLowerCase()));
  const rest = terms.filter(t => !variables.has(t.toLowerCase()));
  if (names.length < 2 || names.length > 4 || !rest.length) return [];
  return names.map(v => [...rest, v].join(" "));
}

export const isCompoundQuery = (text: string) => parallelTerms(text).length > 1;

function stamp(p: AccessPage) {
  return JSON.stringify([p.revision, p.catalogues?.paper.revision, p.catalogues?.paper.state,
    p.catalogues?.haina.revision, p.catalogues?.haina.state]);
}

// A union is only meaningful if all sources and pages were read at one revision.
export async function parallelSearch(input: AccessQuery, terms: string[], signal: AbortSignal, fetcher: typeof fetch) {
  const sections: AccessSection[] = ["clues", "entities", "timely"];
  const limit = 60;
  const rows = { clues: new Map<string,AccessRow>(), entities: new Map<string,AccessRow>(), timely: new Map<string,AccessRow>() };
  const read = (query:string, section:AccessSection, page:number) =>
    readAccessPage({ ...input, query, section, page, limit }, signal, fetcher);
  const first = await Promise.all(terms.map(t => read(t, input.section, 0)));
  const base = first[0];
  if (first.reduce((n,p) => n + sections.reduce((sum,s)=>sum+p.counts[s],0),0) > 600)
    throw Error("多变量结果过多，请加上研究区或缩小时间范围后重试。");
  for (const [index, query] of terms.entries()) {
    const initial = first[index];
    for (const section of sections) {
      for (let page = 0; page * limit < initial.counts[section] || (section === input.section && page === 0); page++) {
        const p = page === 0 && section === input.section ? initial : await read(query,section,page);
        signal.throwIfAborted();
        if (stamp(p) !== stamp(base) || p.page !== page || p.total !== initial.counts[section] ||
            p.rows.length !== Math.min(limit, p.total - page * limit))
          throw Error("资料目录正在更新，请重新查找。");
        for (const r of p.rows) if (!rows[section].has(r.key)) rows[section].set(r.key,r);
      }
    }
  }
  const total = rows[input.section].size;
  const pages = Math.max(1,Math.ceil(total/input.limit));
  const page = Math.min(pages-1,input.page);
  const selected = [...rows[input.section].values()].slice(page*input.limit,(page+1)*input.limit);
  const counts = {clues: rows.clues.size, entities: rows.entities.size, timely: rows.timely.size};
  return { ...base, parallelCounts: first.map((p,i)=>({term:terms[i],counts:p.counts})), total, pages, page, counts, rows:selected, limit:input.limit,
    channels:[], sources:[], types:[], comparison:undefined, highlight:undefined };
}
