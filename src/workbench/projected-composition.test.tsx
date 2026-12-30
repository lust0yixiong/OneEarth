import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectedAnswer, mergeProjectedCitations, projectedDatasetLink, currentProjectedCitation } from "./ProjectedAnswer";
import type { ProjectedCitation } from "./projected-objects";
import type { ResearchObject } from "./objects/types";

const doi = "https://doi.org/10.5281/zenodo.3749801";
const dataset: ResearchObject<"dataset"> = {
  ref: { kind: "dataset", objectId: "gps", version: "v1" },
  origin: { operationId: "op", batchId: "batch", itemId: "source" },
  title: "GPS velocities in SE Tibet",
  actions: [{ id: "source", label: "打开数据 DOI", kind: "source", target: doi }],
  content: { status: "ready", payload: { summary: "尚待核验文件。" } },
};
const asset = (start: number, end: number): ProjectedCitation => ({ start, end, object: dataset });
function render(body: string, after: number, citations: ProjectedCitation[] = []) {
  const html = renderToStaticMarkup(<ProjectedAnswer model={{ body, citations: [], charts: [] }}
    url="https://example.invalid/" citations={citations} insert={{ after, content: <section>组件</section> }} />);
  assert.equal(html.match(/<section>组件<\/section>/g)?.length, 1);
  return html;
}

test("RC3 inserts once at the end of the selected paragraph, preserving UTF-16 and Markdown emphasis", () => {
  const text = "开头。\n\n🌎 **GPS** 速度场需要核对。\n\n下一段。";
  const start = text.indexOf("GPS");
  const html = render(text, start + 3, [asset(start, start+3)]);
  assert.match(html, /<p>🌎 <strong>.*oe-ro-inline.*>GPS<\/button>.*<\/strong> 速度场需要核对。<\/p><section>组件<\/section>\s*<p>下一段。<\/p>/);
  assert.doesNotMatch(html, /doi\.org|发布入口|尚待核验文件/);
});

test("a placement through closing emphasis stays after the original paragraph", () => {
  const lead="🌏 **核对范围**",body=lead+"。\n\n下一段。";
  assert.match(render(body, lead.length), /<strong>核对范围<\/strong>。<\/p><section>组件<\/section>\s*<p>下一段。/);
  const triple="***重点核验***",list="1. 范围\n   - **_重点核验_**";
  assert.match(render(triple+"。\n\n下一段。",triple.length),/<\/p><section>组件<\/section>\s*<p>下一段。/);
  assert.match(render(list+"\n2. 末项\n\n下一段。",list.length),/末项<\/li>\s*<\/ol><section>组件<\/section>\s*<p>下一段。/);
  for(const skipped of ["***`GPS`***","***[GPS](https://example.invalid)***","***原文 &amp; 实体***"]){
    assert.match(render(skipped+"。\n\n下一段。",skipped.length),/下一段。<\/p><section>组件<\/section><\/article>/);
  }
});

test("RC3 promotes an anchor in a nested list to the end of the outer list", () => {
  const text = "前言。\n\n1. 第一项\n   - GPS\n2. 第二项\n\n结尾。";
  const start = text.indexOf("GPS");
  const html = render(text, start + 3, [asset(start, start+3)]);
  assert.match(html, /oe-ro-inline/);
  assert.match(html, /第二项<\/li>\s*<\/ol><section>组件<\/section>\s*<p>结尾。<\/p>/);
});

test("RC3 insertion zero is the first visible block, unusable positions go to the end", () => {
  const text = "开头。\n\n结尾。";
  assert.match(render(text, 0), /开头。<\/p><section>组件<\/section>\s*<p>结尾。/);
  for (const offset of [-1, NaN, 1.2, 4, text.length + 1]) {
    assert.match(render(text, offset), /结尾。<\/p><section>组件<\/section><\/article>/);
  }
  assert.match(render("", 0), /<section>组件<\/section><\/article>/);
});

test("RC3 code, links, HTML and mismatched source representations never turn into inline objects", () => {
  for (const body of ["[GPS](https://example.org)", "`GPS`", "```\nGPS\n```", "GPS &amp; A", "![GPS](a.png)"]) {
    const text = body + "\n\n尾。";
    const start = text.indexOf("GPS");
    const html = render(text, start + 3, [asset(start, start + 3)]);
    assert.doesNotMatch(html, /oe-ro-inline/);
    assert.match(html, /尾。<\/p><section>组件<\/section><\/article>/);
  }
  assert.doesNotMatch(render("G**PS**", 0, [asset(0,7)]), /oe-ro-inline/);
  assert.doesNotMatch(render("正文<div data-answer-insert='true'>原文</div>", 0), /data-answer-insert/);
});

test("RC3 rejects split surrogates, empty ranges and conflicting additions, archive wins regardless of sort order", () => {
  const body = "🌎 GPS 证据";
  const archive = asset(7, 9), gps = asset(3,6);
  const merged = mergeProjectedCitations(body, [archive],
    [asset(1,3),asset(0,1),asset(-1,3),asset(0,99),asset(3,3),asset(5,4),asset(6,7),asset(3,9),gps,gps]);
  assert.deepEqual(merged, [gps, archive]);
});

test("RC3 only exposes a canonical DOI source from a single available dataset action", () => {
  assert.deepEqual(projectedDatasetLink(dataset), {href:doi, action:{id:"source",label:"打开数据 DOI",kind:"source"}});
  assert.equal(projectedDatasetLink({...dataset, content:{status:"denied"}}), undefined);
  assert.equal(projectedDatasetLink({...dataset, actions:[...dataset.actions!, ...dataset.actions!]}), undefined);
  for (const target of ["javascript:alert(1)", "https://doi.org.example.net/10.1111/sample", "https://x@doi.org/10.1111/sample",
    "https://doi.org/10.1111/abc/../../10.2345/other", "http://doi.org/10.1111/abc","https://doi.org/garbage",doi+"?user=1",doi+"#part"]) {
    assert.equal(projectedDatasetLink({...dataset, actions: [{...dataset.actions![0], target}]}), undefined);
  }
});

test("RC3 a revoked object cannot keep a preview or canvas alive even under the original identity", () => {
  const selected = asset(0,3);
  const denied: ProjectedCitation = { ...selected, object: { ...dataset, content: {status:"denied"} } };
  assert.equal(currentProjectedCitation({body:"GPS", citations:[denied], charts:[]}, selected), undefined);
});
