import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup as render } from "react-dom/server";
import type { AccessPage, AccessRow } from "../domain/data-access";
import type { CurrentPaperPage } from "../domain/current-paper";
import type { PaperRecord } from "../domain/paper-record";
import { catalogueYears, currentRows, matchingField, materialNumber, observationTime, questionForSearch, researchSynopsis, usageRoles, verifiedSummary } from "./discovery-summary";
import { ComparisonLinks, DiscoveryNumbers, MaterialList, PartitionBar, ResearchAction, ResearchQuestions } from "./discovery-results";

const head = { generation: "g1", revision: "r1" };
function source(id: string): AccessRow {
  return { asset: { id: "earthnano:" + id.repeat(64), title: "区域降水 " + id, source: "文献资料", datasetId: "doi:10.1000/" + id },
    key: id, papers: 1, mappable: null, ids: [], relatedIds: [] } as unknown as AccessRow;
}
const rows = [source("a"), source("b")];
function page(): AccessPage {
  return {
    rows, counts: { clues: 2, entities: 0, timely: 0 }, channels: [], total: 2, page: 0, pages: 1, limit: 24,
    types: [], sources: [], revision: 1, checkedAt: "",
    catalogues: { paper: { state: "ready", revision: head.revision }, haina: { state: "unavailable" } },
  };
}
function records(): CurrentPaperPage {
  return { head, records: rows.map(({ asset }, i) => ({
    id: asset.id, dsKey: asset.datasetId, papers: 1, paperTitle: "观测比较", studyContext: "", points: [],
    need: { product: asset.title, type: "", name: "", status: "", detail: "", source: asset.source,
      tabs: [{ kind: "table", label: "论文用法（本页）", rows: [["观测比较", "validation_reference · 降水参照", "降水量", "", "paper-one", "dataset-" + i]] }] },
    researchQuestions: [{ paperId: "paper-one", rqId: "rq-1", question: "不同年份降水如何变化？", datasetId: "dataset-" + i, paperTitle: "观测比较" }],
  } satisfies PaperRecord)) };
}

test("discovery groups one research question across exact uses without copying source IDs to text", () => {
  const result = verifiedSummary(rows, records(), head.revision, head);
  assert.ok(result);
  assert.equal(result.papers, 1);
  assert.equal(result.usages, 2);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].members.length, 2);
  const html = render(<ResearchQuestions groups={result.groups} open={() => {}} />);
  assert.match(html, /不同年份降水如何变化/);
  assert.match(html, /验证依据 · 降水参照/);
  assert.doesNotMatch(html, /paper-one|dataset-0|earthnano:/);
});

test("discovery rejects mismatched heads, asset order, dataset identity and incomplete batches", () => {
  assert.equal(verifiedSummary(rows, records(), "r2"), undefined);
  assert.equal(verifiedSummary(rows, records(), "r1", { ...head, generation: "g2" }), undefined);
  assert.equal(verifiedSummary([...rows].reverse(), records(), "r1"), undefined);
  const changed = records();
  changed.records[0].dsKey = "other";
  assert.equal(verifiedSummary(rows, changed, "r1"), undefined);
  assert.equal(verifiedSummary(rows.slice(1), records(), "r1"), undefined);
});

test("only exact paper and dataset usage pairs contribute questions, never unresolved or conflicting text", () => {
  const missing = records();
  missing.records[1].researchQuestions![0].datasetId = "not-this-usage";
  assert.equal(verifiedSummary(rows, missing, "r1")?.groups[0].members.length, 1);
  missing.records[0].researchQuestions![0].paperId = "another-paper";
  assert.equal(verifiedSummary(rows, missing, "r1")?.groups.length, 0);
  const conflict = records();
  conflict.records[1].researchQuestions![0].question = "另一个问题";
  assert.equal(verifiedSummary(rows, conflict, "r1")?.groups.length, 0);
});

test("unavailable sections do not claim zero and stale revisions cannot request associations", () => {
  const result = page();
  const html = render(<PartitionBar page={result} section="clues" select={() => {}} />);
  assert.match(html, /数据线索<span>2/);
  assert.doesNotMatch(html, /实体数据<span>0/);
  assert.equal(currentRows(result, "clues").length, 2);
  assert.equal(currentRows(result, "entities").length, 0);
  result.catalogues!.paper.state = "stale";
  assert.equal(currentRows(result, "clues").length, 0);
});

test("search to model preserves literal questions and requires an explicit enabled action", () => {
  assert.equal(questionForSearch("  "), "");
  assert.equal(questionForSearch("帮我比较这些资料"), "帮我比较这些资料");
  assert.match(questionForSearch("ERA5"), /“ERA5”/);
  assert.equal(render(<ResearchAction query=" " onResearch={() => assert.fail()} />), "");
  assert.match(render(<ResearchAction query="ERA5" busy onResearch={() => assert.fail()} />), /disabled/);
});

test("entity metadata retains the published date range and never surfaces untrusted destinations", () => {
  const result = page();
  result.rows = [source("d")];
  const resource = result.rows[0].asset;
  resource.id = "haina:1";
  resource.holding = { channelId: "haina", channelName: "海纳", access: "restricted" };
  resource.profile = { role: "data", spatial: "coverage", coverage: "", access: "", limitation: "",
    years: [2000, 2018], catalogYears: [2001, 2017] };
  resource.url = "javascript:alert(1)";
  const html = render(<MaterialList section="entities" result={result} onPage={() => {}} open={() => {}} />);
  assert.match(html, /需申请/);
  assert.match(html, /2001–2017/);
  assert.doesNotMatch(html, /javascript:|带入追问|2000–2018/);
  assert.equal(catalogueYears({ ...resource.profile, catalogYears: undefined, years: [2020, 2000] }), undefined);
  assert.equal(observationTime([0, Infinity]), undefined);
  assert.match(observationTime([0, 1000])!, /00:00:01/);
});


test("parallel terms distinguish an empty hit from an unverified catalogue", () => {
  const result = page();
  result.parallelCounts = [
    {term: "杭州 气温", counts: { entities: 0, clues: 0, timely: 0 }},
    {term: "杭州 降水", counts: { entities: 1, clues: 0, timely: 0 }},
  ];
  assert.equal(render(<DiscoveryNumbers page={result} section="entities" />), "");
  result.catalogues!.haina = { state: "ready", revision: "r3" };
  result.counts.entities = 1;
  const html = render(<DiscoveryNumbers page={result} section="entities" />);
  assert.match(html, /杭州 气温.*本次未检到/);
  assert.match(html, /杭州 降水.*1 份/);
  result.catalogues!.haina = { state: "stale", revision: "r3" };
  assert.equal(render(<DiscoveryNumbers page={result} section="entities" />), "");
});

test("search narrative distinguishes literal titles, metadata and exact research roles", () => {
  const result = page();
  const entries = [source("a"), source("b")];
  entries[0].asset.title = "Regional GRACE observations";
  entries[1].asset.description = "Auxiliary series used for checking GRACE observations";
  result.rows = entries;
  const summary = verifiedSummary(entries, records(), head.revision, head);
  assert.ok(summary);
  assert.deepEqual(summary.roles, ["验证依据"]);
  assert.equal(matchingField(entries[0], "grace"), "标题");
  assert.equal(matchingField(entries[1], "GRACE"), "说明");
  assert.equal(matchingField(entries[1], "https://doi.org/10.1000/b"), "DOI");
  assert.equal(matchingField(entries[1], "GRACE north"), undefined);
  assert.equal(matchingField(entries[1], ""), undefined);
  assert.match(researchSynopsis(result, "clues", "GRACE", summary), /1 份在标题或 DOI 中匹配.*1 份在说明中.*验证依据.*1 个科研问题/);
  assert.deepEqual(usageRoles("unknown_role · no inference\nother_role · data"), []);
  assert.deepEqual(usageRoles("value_input · X\nvalue_input · Y\ncalibration_reference · Z"), ["数值输入","校准参照"]);
});

test("a missing variable cannot be inferred from another hit or from years in a title", () => {
  const result = page();
  result.catalogues!.haina = { state:"ready", revision:"v" };
  result.parallelCounts = [
    {term:"区域 降水",counts:{entities:1,clues:0,timely:0}},
    {term:"区域 气温",counts:{entities:0,clues:0,timely:0}},
  ];
  const item = source("a");
  item.asset.title = "区域降水(1991–2020)";
  item.asset.holding = {access:"restricted",channelId:"hub",channelName:"资料库"};
  result.counts.entities = result.total = 1;
  result.rows = [item];
  assert.equal(matchingField(item,"区域 降水 气温",result.parallelCounts),"标题");
  const message = researchSynopsis(result,"entities","区域 降水 气温");
  assert.match(message,/部分变量/);
  assert.match(message,/需要申请/);
  assert.match(message,/未单独登记年份/);
  assert.doesNotMatch(message,/1991|2020/);
  result.catalogues!.haina.state="unavailable";
  assert.match(researchSynopsis(result,"entities","区域"),/尚未核实/);
});

test("material numbers reflect the complete original page, question numbers only the visible slice", () => {
  const result = page();
  result.page=2; result.limit=24; result.pages=3; result.total=50;
  assert.equal(materialNumber(result,0),49);
  assert.equal(materialNumber(result,1),50);
  const list=render(<MaterialList result={result} query="降水" section="clues" open={() => {}} onPage={() => {}} />);
  assert.match(list,/资料 49.*区域降水 a.*资料 50.*区域降水 b/);
  assert.match(list,/匹配标题/);
  const verified=verifiedSummary(result.rows,records(),head.revision,head)!;
  const questions=Array.from({length:5},(_,index)=>({...verified.groups[0], title:`Study ${index + 1}`}));
  const markup=render(<ResearchQuestions groups={questions} summary={verified} result={result} open={()=>{}} />);
  assert.match(markup,/问题 1.*Study 1.*资料 49/);
  assert.match(markup,/问题 3.*Study 3/);
  assert.doesNotMatch(markup,/Study 4|Study 5|earthnano:/);
});

test("the explicit draft action announces editable text and never sends a question from rendering", () => {
  const prepare = () => assert.fail("render cannot invoke the draft action");
  const search=render(<ResearchAction query="Q" onResearch={prepare}/>);
  const topic=render(<ResearchAction query="Published…" topic onResearch={prepare}/>);
  assert.match(search,/起草追问/);
  assert.match(search,/编辑后再发送/);
  assert.match(topic,/起草提问/);
});

test("multiple approved comparisons have one explicit open action, and no action without a pair", () => {
  const compare = () => assert.fail("render should not submit an operation");
  assert.equal(render(<ComparisonLinks count={0} compare={compare}/>), "");
  const html=render(<ComparisonLinks count={50} compare={compare} />);
  assert.equal(html.match(/<option/g)?.length, 50);
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.match(html, /双端对照与地图联动/);
});
