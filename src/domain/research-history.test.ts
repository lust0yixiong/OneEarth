import test from "node:test";
import assert from "node:assert/strict";
import { renameResearch, summarizeResearch } from "./research-history";
import { observationRestrictedQuestion } from "./observation-delivery";

test("research history uses the first question as a title, most recent activity for ordering and every question for search", () => {
  const runs = [{ created: 16, query: "可否联合 InSAR？" }, { created: 4, query: "  GNSS\n形变   速率" }];
  const snapshot = structuredClone(runs);
  const rows = summarizeResearch([
    { id: "b", archived: true, title: "长江流域", runs: [{ created: 9, query: "降水量" }] },
    { id: "a", archived: false, runs },
  ]);
  assert.deepEqual(rows, [
    { id: "a", archived: false, title: "GNSS 形变 速率", updatedAt: 16, turns: 2, searchText: "GNSS 形变 速率\n可否联合 InSAR？" },
    { id: "b", archived: true, title: "长江流域", updatedAt: 9, turns: 1, searchText: "降水量" },
  ]);
  assert.deepEqual(runs, snapshot);
});

test("blank, confirmation-only and invalid histories do not produce phantom studies", () => {
  const rows = summarizeResearch([
    { id: "empty", archived: false, title: "已改名", runs: [] },
    { id: "blank", archived: true, runs: [{ created: 5, query: "\n" }] },
    { id: "malformed", archived: false, runs: [{ created: Infinity, query: "invalid" }] },
    { id: "confirmed", archived: false, runs: [{ created: 12, query: "" }, { created: 1, query: "降水" }] },
  ]);
  assert.deepEqual(rows, [{ id: "confirmed", title: "降水", archived: false, updatedAt: 12, turns: 2, searchText: "降水" }]);
});

test("history summaries preserve redaction and never expose storage metadata or pasted capabilities", () => {
  const accessKey = "da".repeat(32);
  const row = { id: "c", archived: false, accessKey, runs: [
    { created: 1, query: observationRestrictedQuestion, protectedDetail: "excluded" },
    { created: 2, query: "doi=10.5281/zenodo.3749801&accessKey=" + accessKey },
  ] };
  const [item] = summarizeResearch([row]);
  assert.equal(item.title, observationRestrictedQuestion);
  assert.match(item.searchText, /10.5281\/zenodo.3749801/);
  assert.ok(!JSON.stringify(item).includes(accessKey));
  assert.ok(!JSON.stringify(item).includes("excluded"));
});

test("a generated title fits a rename input without cutting a surrogate pair or losing the question", () => {
  const query = "测".repeat(78) + "🌏 中文研究";
  const [row] = summarizeResearch([{ id: "earth", archived: false, runs: [{ created: 1, query }] }]);
  assert.equal(row.title, "测".repeat(78) + "…");
  assert.equal(row.searchText, query);
});

test("invalid titles and stale identifiers fail before opening storage", async () => {
  for (const title of [" ", "字".repeat(81), "d".repeat(64)])
    await assert.rejects(renameResearch("invalid", title), /研究名称/);
  await assert.rejects(renameResearch("invalid", "研究"), /研究编号/);
});
