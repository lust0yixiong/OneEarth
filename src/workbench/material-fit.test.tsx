import assert from "node:assert/strict";
import { test } from "node:test";
import { latLngToCell } from "h3-js";
import { renderToStaticMarkup as render } from "react-dom/server";
import type { AccessQuery, AccessPage, AccessRow } from "../domain/data-access";
import { assessTimeFit, type FitRequest, type AccessFit } from "../domain/spatial-fit";
import { emptyFilters } from "../domain/grid-input";
import { searchMaterials } from "./materials";
import { MaterialList } from "./discovery-results";

const fit: FitRequest = {
  selection:{id:latLngToCell(30,95,2),grid:{system:"h3",key:"h2",n:2,label:"H3 R2"},point:[95,30]},
  coverageRevision:"a".repeat(64),
  utcWindow:[Date.UTC(2016,0,1),Date.UTC(2021,0,1)],
};
const profile = {role:"data",spatial:"coverage",coverage:"",access:"",limitation:"",
  years:[2017,2020] as [number,number], catalogYears:[2025,2025] as [number,number]};
const resolved: AccessFit = {cellId:fit.selection.id,coverageRevision:fit.coverageRevision,
  space:{status:"intersects",basis:"bounding-box"},time:assessTimeFit(profile,fit.utcWindow)};
function example(value?: AccessFit): AccessPage {
  const row = {
    key:"input",asset:{origins:["paper"],id:"earthnano:"+"a".repeat(64),title:"山地速度资料",datasetId:"doi:10.1000/demo",source:"论文资料",profile},
    fit:value,papers:1,ids:[],relatedIds:[],evidenceKinds:[],mappable:null,
  } as unknown as AccessRow;
  return {rows:[row],revision:1,channels:[],types:[],sources:[],checkedAt:"",total:1,pages:1,page:0,limit:24,
    counts:{clues:1,entities:0,timely:0},catalogues:{paper:{state:"ready",revision:"test"},haina:{state:"unavailable"}}};
}

function view(page:AccessPage,request?:FitRequest) {
  return render(<MaterialList section="clues" fit={request} result={page} onPage={()=>{}} open={()=>{}} />);
}

test("adopted cells travel in plain access searches and parallel variables, never in comparison or highlight",async()=>{
  const requests:AccessQuery[]=[];
  const transport:typeof fetch = async(url,init)=>{
    assert.equal(url,"/api/data-access/search");
    requests.push(JSON.parse(String(init?.body)));
    return Response.json(example(resolved));
  };
  const signal=AbortSignal.timeout(3000);
  const first=await searchMaterials(" 山地 ", "clues",emptyFilters(),0,signal,transport,fit);
  assert.match(view(first,fit),/登记外包框与选格相交/);
  await searchMaterials("杭州 气温 降水","clues",emptyFilters(),0,signal,transport,fit);
  assert.deepEqual(requests.map(r=>r.query),["山地","杭州 气温","杭州 降水"]);
  for(const r of requests){
    assert.equal(r.comparison,undefined);
    assert.equal(r.highlight,undefined);
    assert.deepEqual(r.fit,fit);
  }
  await searchMaterials("山地","clues",emptyFilters(),0,signal,transport);
  assert.equal(requests.at(-1)?.fit,undefined);
  await assert.rejects(searchMaterials("山地","clues",emptyFilters(),0,signal,transport,{...fit,coverageRevision:"invalid"}));
  assert.equal(requests.length,4);
});

test("no extra material label without an adopted range, even when a stray receipt is returned",()=>{
  assert.equal(view(example(resolved)), view(example()));
  assert.doesNotMatch(view(example()),/选区|选格|观测时段|报告年份/);
});

test("coverage identity is exact, world registration is not local evidence, catalogue year is separate",()=>{
  const html=view(example(resolved),fit);
  assert.match(html,/目录年份 2025/);
  assert.match(html,/报告年份部分重合，未涵盖 2016/);
  assert.match(html,/查看资料/);
  for(const item of [{...resolved,cellId:latLngToCell(0,0,2)},{...resolved,coverageRevision:"b".repeat(64)},undefined]){
    const stale=view(example(item),fit);
    assert.match(stale,/暂未核实/);
    assert.doesNotMatch(stale,/登记外包框|报告年份|与选格相交/);
  }
  for (const status of ["expired","unavailable"] as const) {
    const unavailable=view(example({...resolved,space:{status,basis:"unknown"}}),fit);
    assert.match(unavailable,/观测时段未核验/);
    assert.doesNotMatch(unavailable,/报告年份|未涵盖 2016/);
  }
  const global=example({...resolved,space:{status:"unknown",basis:"world"}});
  assert.match(view(global,fit),/全球登记，选区有效数据待核/);
  const asset=global.rows[0].asset;
  asset.profile={...profile,role:"data",spatial:"coverage",years:undefined};
  assert.match(view(global,fit),/观测时段未核验/);
  assert.doesNotMatch(view(global,fit),/涵盖要求时段|部分重合/);
});

test("a changed time range cannot reuse stale gap claims",()=>{
  const later={...fit,utcWindow:[Date.UTC(2024,0,1),Date.UTC(2025,0,1)]} satisfies FitRequest;
  const html=view(example(resolved),later);
  assert.match(html,/与要求时段不相交/);
  assert.doesNotMatch(html,/未涵盖 2016/);
});
