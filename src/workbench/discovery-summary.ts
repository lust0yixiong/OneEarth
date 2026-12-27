import { isResearchPrompt } from "./intent";
import type { AccessPage, AccessRow, AccessSection } from "../domain/data-access";
import type { PaperRecord } from "../domain/paper-record";
import { doiIdentifier, paperId } from "../domain/paper-record";
import { type CurrentPaperPage, type PaperHead, samePaperHead } from "../domain/current-paper";
import type { SourceProfile } from "../domain/types";

export function questionForSearch(text: string) {
  const query = text.trim();
  if (!query || query.length > 1000) return "";
  // Preserve questions already phrased by the researcher. Search text alone is not a citation.
  return isResearchPrompt(query)
    ? query
    : `请围绕“${query}”查找可核实的研究资料，说明各自的用途、适用范围和证据缺口。`;
}

export function sectionReady(result: AccessPage, section: AccessSection) {
  if (section === "timely") return !!result.stream?.configured;
  const source = result.catalogues?.[section === "clues" ? "paper" : "haina"];
  return source?.state === "ready" && !!source.revision;
}

export function catalogueYears(profile?: SourceProfile) {
  const period = profile?.catalogYears ?? profile?.years;
  if (!period || !Number.isInteger(period[0])) return;
  const [from, to] = period;
  if (to === null) return `${from} 年起`;
  if (!Number.isInteger(to) || to < from) return;
  return from === to ? String(from) : `${from}–${to}`;
}

export function currentRows(result: AccessPage | undefined, section: AccessSection) {
  if (!result || section !== "clues" || !sectionReady(result, section) || !result.catalogues?.paper.revision) return [];
  return result.rows.filter(({ asset }) => paperId(asset.id));
}

export type QuestionMember = { assetId: string; title: string; usage: string; variables: string; role?: string };
export type QuestionGroup = { title: string; paper: string; members: QuestionMember[] };
export type UsageSummary = {
  groups: QuestionGroup[];
  papers: number;
  usages: number;
  count: number;
  roles?: string[];
};

const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";
const roleName = new Map([
  ["primary_observation_source", "主要观测来源"],
  ["reference_or_benchmark_source", "参照或基准"],
  ["model_simulation_or_scenario_source", "模拟或情景"],
  ["environmental_context_source", "环境背景"],
  ["environmental_forcing_source", "环境强迫"],
  ["classification_or_label_source", "分类或标签"],
  ["spatial_temporal_framework", "时空框架"],
  ["spatiotemporal_framework", "时空框架"],
  ["value_input", "数值输入"],
  ["calibration_reference", "校准参照"],
  ["validation_reference", "验证依据"],
  ["evaluation_subject", "评估对象"],
]);

export function usageText(value: unknown) {
  return clean(value).replace(/^([a-z_]+)\s*·\s*/gmu, (prefix: string, role: string) =>
    roleName.has(role) ? roleName.get(role) + " · " : prefix);
}

export function observationTime(window?: [number, number]) {
  if (!window || window.length !== 2 || window[0] >= window[1]) return;
  const times = window.map(t => new Date(t));
  if (times.some(t => !Number.isFinite(t.valueOf()))) return;
  return times.map(t => t.toISOString().replace("T", " ").replace(/(\.000)?Z$/, "")).join(" 至 ") + "（UTC，终点不含）";
}
const usageRows = (record: PaperRecord) => record.need.tabs
  .find(t => t.kind === "table" && t.label === "论文用法（本页）")?.rows ?? [];

/** Only count paper uses returned for the exact current instances on this page.
 * A paper appearing in two rows is one paper. A question with several datasets
 * is one group, but each original paper/dataset pair remains independently traceable.
 */
export function verifiedSummary(rows: readonly AccessRow[], current: CurrentPaperPage, revision: string, head?: PaperHead): UsageSummary | undefined {
  if (!revision || current.head.revision !== revision || (head && !samePaperHead(current.head, head)) ||
      rows.length !== current.records.length || !rows.length) return;
  const papers = new Set<string>();
  const roles = new Map<string, number>();
  const usages = new Set<string>();
  const groups = new Map<string, QuestionGroup>();
  const ambiguous = new Set<string>();
  for (const [i, record] of current.records.entries()) {
    const { asset } = rows[i];
    if (asset.id !== record.id || asset.datasetId !== record.dsKey) return;
    // Do not join by a title, position or a DOI shared by another edition.
    const entries = new Map<string, Pick<QuestionMember, "usage" | "variables" | "role">>();
    for (const row of usageRows(record)) {
      const paper = clean(row[4]);
      const dataset = clean(row[5]);
      if (!paper || !dataset) continue;
      const key = JSON.stringify([paper, dataset]);
      papers.add(paper);
      usages.add(key);
      const matchedRoles = usageRoles(row[1]);
      for (const role of matchedRoles) roles.set(role, (roles.get(role) ?? 0) + 1);
      entries.set(key, { usage: usageText(row[1]), variables: clean(row[2]),
        ...(matchedRoles.length ? { role: matchedRoles[0] } : {}) });
    }
    for (const q of record.researchQuestions ?? []) {
      const entry = entries.get(JSON.stringify([q.paperId, q.datasetId]));
      if (!entry || !q.rqId.trim() || !q.question.trim()) continue;
      const key = JSON.stringify([q.paperId, q.rqId]);
      if (ambiguous.has(key)) continue;
      const group: QuestionGroup = groups.get(key) ?? { title: q.question.trim(), paper: q.paperTitle.trim(), members: [] };
      if (group.title !== q.question.trim()) {
        ambiguous.add(key);
        groups.delete(key);
        continue;
      }
      if (!group.members.some(member => member.assetId === asset.id))
        group.members.push({ assetId: asset.id, title: asset.title, ...entry });
      groups.set(key, group);
    }
  }
  return { groups: [...groups.values()], papers: papers.size, usages: usages.size, count: rows.length,
    roles: [...roles].sort((a, b) => b[1] - a[1]).map(([role]) => role) };
}

/** Count a role at most once within a single recorded use. Ignore unfamiliar
 * labels rather than inferring a role from the title or translating free text. */
export function usageRoles(value: unknown): string[] {
  const names = clean(value).split(/\r?\n/u).flatMap(line => {
    const tag = line.split("·", 1)[0].trim();
    return roleName.get(tag) ?? [];
  });
  return [...new Set(names)];
}

export function materialNumber(page: Pick<AccessPage,"page"|"limit">, index: number) {
  return page.page * page.limit + index + 1;
}

/** A match annotation describes only text present in this returned asset.
 * The service can also index other entries of the same product. Do not
 * attribute those matches to this asset or imply coverage of the query area. */
export function matchingField(row: AccessRow, query: string, alternatives?: AccessPage["parallelCounts"]) {
  const {asset} = row;
  const clauses = (alternatives?.length ? alternatives.map(v => v.term) : [query])
    .map(value => clean(value).toLowerCase().split(/\s+/u).filter(Boolean)).filter(terms => terms.length);
  if (!clauses.length) return;
  const includes = (value: unknown) => {
    const field = clean(value).toLowerCase();
    return field && clauses.some(terms => terms.every(term => field.includes(term)));
  };
  if (includes(asset.title)) return "标题";
  const doi = doiIdentifier(asset.canonicalId) ?? doiIdentifier(asset.datasetId) ?? doiIdentifier(asset.url);
  if (doi && (includes(doi) || doiIdentifier(query) === doi)) return "DOI";
  if (includes(asset.description)) return "说明";
  if (includes(asset.profile?.coverage)) return "范围说明";
  if (includes(asset.source) || includes(asset.holding?.channelName)) return "来源";
  if (asset.categories?.some(includes)) return "分类";
  return;
}

export function researchSynopsis(page: AccessPage, section: AccessSection, query: string, summary?: UsageSummary) {
  if (!sectionReady(page, section)) return "目录完整性尚未核实，暂时无法确定命中数量。";
  if (!page.total) {
    const other = section === "clues" ? "entities" : "clues";
    if (sectionReady(page, other) && page.counts[other] > 0)
      return `当前分类未检到相关资料。可查看${other === "entities" ? "实体数据" : "数据线索"}中的 ${page.counts[other]} 份结果。`;
    return "当前目录没有匹配的资料。可以尝试变量别名、数据集名称或 DOI，或把问题带入对话继续查找。";
  }
  if (!page.rows.length) return "当前页没有可核对的条目，请重新检索。";
  const n = page.rows.length;
  const parts: string[] = [];
  if (section === "entities") {
    const missing = page.parallelCounts?.filter(row => row.counts.entities === 0).length;
    if (missing) parts.push("并列检索只找到了部分变量，现有资料还不足以直接比较。");
    const restricted = page.rows.filter(row => row.asset.holding?.access === "restricted").length;
    if (restricted) parts.push(`本页有 ${restricted} 份资料需要申请。`);
    const dated = page.rows.filter(row => catalogueYears(row.asset.profile)).length;
    if (dated === 0) parts.push("目录未单独登记年份，使用前请核对原文件的观测时段。");
    else if (dated < n) parts.push(`仅 ${dated} 份列出目录年份，观测时段还需核对。`);
    else parts.push("已列出各份资料的登记年份，实际覆盖时段请以原文件为准。");
  } else if (section === "timely") {
    parts.push(`本页共显示 ${n} 份观测资料，接收时间和观测时段需分别核对。`);
  } else {
    const fields = page.rows.map(row => matchingField(row, query, page.parallelCounts));
    const direct = fields.filter(field => field === "标题" || field === "DOI").length;
    const descriptions = fields.filter(field => field === "说明").length;
    if (direct === n) parts.push(n === 1 ? "这份资料的标题或 DOI 匹配了检索词。" : `本页 ${n} 份线索的标题或 DOI 都匹配了检索词。`);
    else if (descriptions === n) parts.push(n === 1
      ? "检索词出现在资料说明中，需核对它在研究中的实际用途。"
      : `本页 ${n} 份线索都在资料说明中提到检索词，需核对它们在研究中的实际用途。`);
    else if (direct || descriptions) {
      const pieces = [direct ? `${direct} 份在标题或 DOI 中匹配` : "",
        descriptions ? `${descriptions} 份在说明中提及检索词` : ""].filter(Boolean);
      parts.push(`本页 ${n} 份线索中，${pieces.join("，")}。`);
    }
    if (summary?.roles?.length) parts.push(`论文中的用途包括${summary.roles.slice(0, 3).join("、")}。`);
    if (summary?.groups.length) parts.push(`下方按 ${summary.groups.length} 个科研问题归组，展开可查看论文题名和用法。`);
    else if (summary?.usages) parts.push("已有论文使用记录，尚未核对到对应的科研问题。");
    else if (!summary?.usages) parts.push("现有条目可供查找，尚无可核实的论文用法。");
  }
  return parts.join("");
}
