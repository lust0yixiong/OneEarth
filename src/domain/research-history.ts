import { changeResearchPreference, pendingResearchEntries, researchHistorySources } from "./session-storage";

export type ResearchHistoryItem = {
  id: string;
  title: string;
  updatedAt: number;
  turns: number;
  archived: boolean;
  /** Questions only. Search the current title separately after inline renames. */
  searchText: string;
};

type Source = Awaited<ReturnType<typeof researchHistorySources>>[number];

// A pasted internal operation key should not appear in history labels or search.
function visibleText(value: string) {
  return value.replace(/[a-f0-9]{64}/giu, "〔已隐藏〕").replace(/\s+/gu, " ").trim();
}

export function summarizeResearch(rows: Source[]): ResearchHistoryItem[] {
  const items: ResearchHistoryItem[] = [];
  for (const { id, title, archived, runs } of rows) {
    const sorted = runs.filter(run => Number.isSafeInteger(run.created) && run.created >= 0 && run.created <= 8.64e15)
      .sort((a, b) => a.created - b.created);
    const questions = sorted.map(run => visibleText(run.query)).filter(Boolean);
    if (!questions.length) continue;
    const first = questions[0];
    const label = visibleText(title ?? "") || (first.length <= 80 ? first : first.slice(0, 79).replace(/[\uD800-\uDBFF]$/u, "") + "…");
    items.push({ id, title: label, archived, updatedAt: sorted[sorted.length - 1].created, turns: sorted.length,
      searchText: questions.join("\n") });
  }
  return items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

/** Browser history is a navigation index, not authorization to read an answer. */
export async function listResearchHistory(): Promise<ResearchHistoryItem[]> {
  const [rows,pending] = await Promise.all([researchHistorySources(),pendingResearchEntries()]);
  const items = summarizeResearch(rows);
  for (const entry of pending) {
    const existing = items.find(row=>row.id===entry.id);
    if (existing) {
      existing.title = "待核对 · " + existing.title;
      existing.updatedAt = Math.max(existing.updatedAt, entry.updatedAt);
    } else items.push({...entry,title:"待核对 · 重读原任务",turns:0,archived:false,searchText:""});
  }
  return items.sort((a,b)=>b.updatedAt-a.updatedAt || a.id.localeCompare(b.id));
}

export async function renameResearch(id: string, title: string): Promise<void> {
  const label = title.trim();
  if (/[a-f0-9]{64}/iu.test(label)) throw Error("研究名称不能包含访问凭据。");
  if (!label || label.length > 80) throw Error("请输入 1 至 80 个字符的研究名称。");
  await changeResearchPreference(id, { title: label });
}

export async function archiveResearch(id: string, archived: boolean): Promise<void> {
  await changeResearchPreference(id, { archived });
}
