import test from "node:test";
import assert from "node:assert/strict";
import {discoverConversation} from "../../server/conversation-discovery";
import {cellAt,emptyFilters,gridSpec} from "./spatial";
import type {DiscoveryContext} from "./types";
const grid=gridSpec("s2",2),point:[number,number]=[103.4,36.7];
const context=():DiscoveryContext=>({caseId:null,filters:emptyFilters(),selection:{grid,id:cellAt(point,grid),point},
  camera:{center:point,zoom:17.4,reason:"定位网格"},gridSystem:"s2",layer:"all",citation:null});
test("a stored S2 level and old navigation text cannot zoom out, change view, or clear a selected research grid",()=>{
  const ctx=context();
  for(const summary of ["用户正在核对S2 L5网格内的资料，保留范围。","用户此前放大查看资料，仍以当前网格为范围。","打开数据目录"]){
    const r=discoverConversation("在当前网格内，哪些资料有空间依据？保持范围。",ctx,summary);
    assert.equal(r.camera,undefined);assert.equal(r.gridSystem,undefined);assert.equal(r.view,undefined);
    assert.equal(r.clearSelection,false);assert.doesNotMatch(r.message,/已按指定网格|已调整球面|已打开/);
  }
  assert.equal(ctx.camera.zoom,17.4);
});
test("an actual grid-level command still acts on the user's requested level rather than the summary",()=>{
  const r=discoverConversation("切换S2 L6",context(),"此前用H3 R2，后改用S2 L5。");
  assert.equal(r.gridSystem,"s2");assert.match(r.camera!.reason,/L6/);
});
test("a time adjustment needs an active task, a summary alone cannot provide it",()=>{
  const r=discoverConversation("只把时间改为2000—2010年",context(),"用户研究北极海冰与PDO同月份关系，当前S2 L5。");
  assert.equal(r.research,undefined);assert.equal(r.caseId,undefined);
  const bound=discoverConversation("只把时间改为2000—2010年",{...context(),caseId:"Q08"},"此前在看 Q05。");
  assert.deepEqual(bound.filters?.period,[2000,2010]);
  assert.equal(bound.camera,undefined);assert.equal(bound.clearSelection,false);
  assert.equal(r.camera,undefined);assert.equal(r.clearSelection,false);
});

test("free questions, negated cases and calendar quarters do not select a study",()=>{
  for(const q of ["加拿大湖泊叶绿素数据","2023 Q4 降水","Q3 土壤水分","澳大利亚珊瑚白化","南极臭氧柱总量",
    "不要珊瑚，只查水温","刚才那个覆盖率不对，别再套Q05了","只查瑞典河流","研究青海湖微波亮温","海冰与PDO资料","加勒比珊瑚幼体存量","2023 Q1 酒庄气候"]){
    const r=discoverConversation(q,context(),"上轮研究加勒比珊瑚幼体密度，Q05。");
    assert.equal(r.caseId,undefined,q);
    assert.equal(r.research,undefined,q);
    assert.equal(r.clearSelection,false,q);
  }
});

test("an explicit change of study replaces both the prior study and its rows",()=>{
  for(const [q,id] of [["Q05","Q05"],["改看Q04的季风臭氧","Q04"],["改看Q08的北极海冰覆盖率与PDO","Q08"],["只看Q20冰川","Q20"]]){
    const r=discoverConversation(q,{...context(),caseId:"Q05"},"先前在看 Q02 冰川物质平衡。");
    assert.equal(r.caseId,id,q);
    assert.equal(r.research?.caseId,id,q);
    assert.ok(r.research.rows.length,q);
  }
});

test("a shared metric does not entitle a different subject to a canned interpretation",()=>{
  const ctx={...context(),caseId:"Q05"};
  for(const q of ["降水雷达覆盖率能否代表站点完整率？","森林覆盖率可以代表碳储量吗？","帮我新开一个研究：2024年厦门湾的珊瑚幼体密度与覆盖率"]){
    const r=discoverConversation(q,ctx,"此前讨论了北极海冰与 PDO。");
    assert.equal(r.caseId,undefined,q);
    assert.equal(r.research,undefined,q);
    assert.doesNotMatch(r.message,/幼体数|样带计数|海冰范围/);
    assert.equal(r.filters,undefined);
  }
  const same=discoverConversation("成体覆盖率能代替珊瑚幼体密度吗？",ctx,"改看Q08北极海冰与PDO");
  assert.equal(same.research?.caseId,"Q05");
  assert.match(same.message,/样带计数/);
});

test("only one affirmative inventory location can supply a scene list",()=>{
  for(const q of ["查1998年珠江口 Landsat 影像，排除长江口","查1998年长江口和杭州湾的Landsat影像","找1998年Landsat影像，长江口除外","查1998年长江口珊瑚 Landsat 影像"]){
    const r=discoverConversation(q,context());
    assert.deepEqual(r.catalogMatch?.ids,["earth-search:landsat-c2-l2"],q);
    assert.equal(r.catalogMatch.sampleWindow,false);
    assert.equal(r.research,undefined);
  }
  assert.equal(discoverConversation("找1998年长江口的Landsat影像",context()).catalogMatch?.sampleWindow,true);
});


test("an unconfirmed region cannot inherit a study with overlapping variables",()=>{
  for(const caseId of [null,"Q05"]) for(const q of ["厦门湾珊瑚幼体","只看厦门湾珊瑚幼体","厦门湾珊瑚幼体覆盖如何？","厦门湾珊瑚幼体密度需要哪些资料？","厦门湾珊瑚幼体覆盖率能替代密度吗？","大堡礁珊瑚幼体密度从哪里获取？"]){
    const r=discoverConversation(q,{...context(),caseId},"研究加勒比珊瑚幼体密度");
    assert.equal(r.caseId,undefined,q);assert.equal(r.research,undefined,q);
    assert.doesNotMatch(r.message,/加勒比|样带计数|密度及其|当前任务为/);
  }
});

test("colloquial date changes and same-study interpretation survive without importing a summary",()=>{
  const ctx={...context(),selection:null,caseId:"Q05"};
  for(const q of ["改看 2020 年","同样的问题只看2019年","查 2019 年的","麻烦帮我把时段换成2018至2021年"]){
    const years=q.match(/\d{4}/g)!.map(Number);
    const summary="之前研究北极海冰和 PDO 的年代际关系。";
    assert.deepEqual(discoverConversation(q,ctx,summary).filters?.period,[years[0],years.at(-1)],q);
    assert.equal(discoverConversation(q,{...ctx,caseId:null},summary).research,undefined,q);
  }
  for(const q of ["请问成体覆盖率能代替珊瑚幼体密度吗？","成体覆盖率可以代替幼体密度吗？","请帮我看看，成体覆盖率能否代表幼体密度呢？"]){
    const r=discoverConversation(q,ctx);
    assert.equal(r.research?.caseId,"Q05",q);
    assert.match(r.message,/样带计数/);
  }
  const other=discoverConversation("2020 年近海浮标覆盖率",ctx);
  assert.equal(other.filters,undefined);
  assert.equal(other.research,undefined);
});
