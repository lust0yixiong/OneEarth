import assert from "node:assert/strict";
import test from "node:test";
import type {AnswerReference,DiscoveryResponse} from "../src/domain/types";
import type {WorkspaceDiscoveryItem} from "../src/domain/workspace-discovery";
import {groundCatalogueTimeDelivery,type CatalogueDeliveryIdentity} from "./runtime-catalogue-delivery";

const first="73103637-8527-439f-a10c-db93ee30167d";
const second="a90e53e5-fa12-470f-a891-ae071c39cf75";
const alpha:WorkspaceDiscoveryItem={id:"example:101",kind:"dataset",title:"North inventory",source:"Fixture",url:"https://example.org/catalog/north",
 catalogue:{level:"catalogue-metadata",version:"a1",description:"Results are available at 6 hour intervals. Files contain 15 minutes of data."}};
const beta:WorkspaceDiscoveryItem={id:"example:102",kind:"dataset",title:"South inventory",source:"Fixture",url:"https://example.org/catalog/south",
 catalogue:{level:"catalogue-metadata",version:"b1",description:"A daily composite is published. An orbit lasts 30 minutes and the sensors"}};
const gamma:WorkspaceDiscoveryItem={id:"example:103",kind:"dataset",title:"West inventory",source:"Fixture",url:"https://example.org/catalog/west",
 catalogue:{level:"catalogue-metadata",version:"c1",description:"The receiver uses a 2-second sampling rate. The overpass occurs at 07:00 UTC."}};
const reference=(item:WorkspaceDiscoveryItem):AnswerReference=>({kind:"web",title:item.title,url:item.url!});
const binding=(item:WorkspaceDiscoveryItem,batchId=first):CatalogueDeliveryIdentity=>({operationId:batchId,batchId,itemId:item.id});
function terminal(message:string,batches=[[alpha,beta,gamma]],refs=batches.flat().map(reference)):DiscoveryResponse{
 return {message,workspaceDiscoveries:batches.map((items,index)=>{
  const batchId=index?second:first;
  return {batchId,operationId:batchId,query:"Fixture",items,complete:true};
 }),answerNotes:{sources:[],references:refs,limitation:"",followUp:"",reviewed:0,elapsedMs:0,executor:"fixture"}};
}
const standard=new Map([alpha,beta,gamma].map((item,index)=>[index+1,binding(item)]));

test("retains same-item original statements and removes a model-authored sampling label and table",()=>{
 const given=terminal("## 计算方法\n\n按时戳对齐后取差。\n\n### 实测采样\n\n| 来源 | 采样间隔 |\n| --- | --- |\n| North inventory 〔1〕 | 6 小时 |\n\n区间外不做外推。");
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.match(output,/按时戳对齐后取差。/u);
 assert.match(output,/区间外不做外推。/u);
 assert.doesNotMatch(output,/实测采样|\| 6 小时/u);
 assert.match(output,/North inventory（example:101，版本 a1）〔1〕/u);
 assert.match(output,/产品产出或合成，原句「Results are available at 6 hour intervals\.」/u);
 assert.match(output,/文件或场景时长，原句「Files contain 15 minutes of data\.」/u);
});

test("crossed references, combined rows and incomplete excerpts cannot transfer times",()=>{
 const clipped={...beta,catalogue:{...beta.catalogue!,descriptionExcerpt:true as const}};
 const given=terminal("## 范围说明\n\nSouth inventory（example:102）〔1〕 的采样为 6 小时。\n\n`example:102`–`103` 均在 07:00 过境。",[[alpha,clipped,gamma]]);
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.doesNotMatch(output,/North inventory|均在|6 小时|30 minutes/u);
 assert.match(output,/South inventory（example:102，版本 b1）〔2〕/u);
 assert.match(output,/产品产出或合成，原句「A daily composite is published\.」/u);
 assert.match(output,/West inventory（example:103，版本 c1）〔3〕/u);
 assert.match(output,/原句「The overpass occurs at 07:00 UTC\.」/u);
 assert.match(output,/缺少能逐条核对的来源绑定，待核/u);
});

test("the original number selects a batch despite a repeated title, URL and a changed version",()=>{
 const revision={...alpha,catalogue:{...alpha.catalogue!,version:"a2",description:"Results are available at 9 hour intervals."}};
 const alias={...revision,id:"example:501",catalogue:{...revision.catalogue,version:"other",description:"Results are available at 20 hour intervals."}};
 const given=terminal("North inventory，example:101，按 6 小时采样〔2〕。",[[alpha],[revision,alias]],[reference(alpha),reference(revision)]);
 const output=groundCatalogueTimeDelivery(given,new Map([[1,binding(alpha)],[2,binding(revision,second)]]));
 assert.match(output,/版本 a2）〔2〕/u);
 assert.match(output,/9 hour intervals/u);
 assert.doesNotMatch(output,/6 hour|20 hour|版本 a1|other/u);
 const unknown=groundCatalogueTimeDelivery({...given,message:"North inventory，example:101，按 6 小时采样。"});
 assert.match(unknown,/缺少能逐条核对的来源绑定/u);
 assert.doesNotMatch(unknown,/hour intervals|6 小时/u);
});

test("numbered citation ranges cover the existing middle entries and mark a missing endpoint",()=>{
 const combined=terminal("目录明写各产品 07:00 过境〔1〕–〔3〕。\n\n目录明写各产品 09:00 过境〔2〕–〔5〕。");
 const output=groundCatalogueTimeDelivery(combined,standard);
 assert.match(output,/North inventory（example:101，版本 a1）〔1〕/u);
 assert.match(output,/South inventory（example:102，版本 b1）〔2〕/u);
 assert.match(output,/West inventory（example:103，版本 c1）〔3〕/u);
 assert.match(output,/缺少能逐条核对的来源绑定，待核/u);
 assert.doesNotMatch(output,/各产品|09:00/u);
});

test("unknown origins are marked, and separate verified observations and original documents retain numbers",()=>{
 const raw:AnswerReference={kind:"web",url:"https://example.org/readings",title:"Original document"};
 const obs:AnswerReference={kind:"asset",id:"observation:fixed",source:"Fixture",title:"Original file",evidenceLevel:"observation-file",
  observationEvidence:{artifactId:"fixed",version:"v1",variable:"time",unit:"seconds",count:2,
   first:"2025-01-01",last:"2025-01-02",sha256:"1".repeat(64)}};
 const refs=[reference(alpha),raw,obs];
 const given=terminal(["| 来源 | 观测间隔 |","| --- | --- |","| North inventory 〔1〕 | 6 小时 |",
  "| 未识别条目 | 444 秒 |","| 原文计算〔2〕 | 4 分钟 |","| 原观测文件〔3〕 | 18 秒 |",
  "","一般方法可按 30 秒重采样再比较。"].join("\n"),[[alpha]],refs);
 given.answerReferenceFacts=[{sourceRunId:first,sourceTurnId:second,number:2,citationNumber:2,reference:raw,
  savedSource:{title:raw.title,url:raw.url,snippet:"",pageExcerpt:"We record at 4 minute intervals.",stage:"page-excerpt"}}];
 const output=groundCatalogueTimeDelivery(given,new Map([[1,binding(alpha)]]));
 assert.match(output,/原文计算〔2〕 \| 4 分钟/u);
 assert.match(output,/原观测文件〔3〕 \| 18 秒/u);
 assert.match(output,/一般方法可按 30 秒重采样再比较/u);
 assert.doesNotMatch(output,/444 秒|\| 6 小时/u);
 assert.match(output,/来源绑定，待核/u);
});

test("title-only and literature index entries cannot become original readings",()=>{
 const paper={...alpha,kind:"paper" as const,catalogue:{level:"literature-index" as const,description:"This article gives an example."}};
 const given=terminal("该文原文给出 4 秒采样〔1〕。\n\n目录明写 6 小时。",[[paper]]);
 const output=groundCatalogueTimeDelivery(given,new Map([[1,binding(paper)]]));
 assert.match(output,/文献索引说明/u);
 assert.match(output,/现有说明没有可逐字复核的完整时间原句/u);
 assert.doesNotMatch(output,/原文给出|4 秒|6 小时/u);
});

test("ordinary method prose and Markdown demonstrations remain the original answer",()=>{
 const given=terminal("### 观测频率\n\n一般可用 4 秒间隔检查时序。\n\n```text\nexample:101 4 秒\n```\n\n还可按事件时间分析。");
 assert.equal(groundCatalogueTimeDelivery(given,standard),given.message);
});

test("coverage years, periodic catalogue names, spatial arc-seconds and geography table facts are unchanged",()=>{
 const census={...alpha,title:"Harbor quarterly counts"};const raster={...beta,title:"Land Grids 30-sec"};
 const given=terminal([
  "回执包含 1 km 逐日生态产品及覆盖 2020—2022 年的城市统计。","",
  "| 条目 | 目录版本和入口 | 目录给出的覆盖与用法 |","| --- | --- | --- |",
  "| Harbor quarterly counts 〔1〕 | a1 https://example.org/catalog/north | 2020—2022 年各区人口总量、人口密度及联合条件 |",
  "| Land Grids 30-sec 〔2〕 | b1 https://example.org/catalog/south | 30 弧秒地格上的面积，2025 年 8 月版 |","",
  "只作口径示例，合用之前须核对统计范围。",
 ].join("\n"),[[census,raster]]);
 assert.equal(groundCatalogueTimeDelivery(given,standard),given.message);
});

test("only temporal cells change in a mixed field table, and the prose keeps the scientific qualifier",()=>{
 const given=terminal(["| 来源 | 采样间隔 | 变量说明 |","| --- | --- | --- |","| North inventory 〔1〕 | 6 小时 | 统计口径与版本待核 |",
  "", "North inventory 是地形侧资料。目录明写采样 6 小时，但它不能提供空气湿度。"].join("\n"));
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.match(output,/North inventory 〔1〕 \| 待核，见逐条目录时间依据 \| 统计口径与版本待核/u);
 assert.match(output,/不能提供空气湿度/u);
 assert.doesNotMatch(output,/目录明写采样 6 小时/u);
});

test("a shared family description cannot lend a sibling's original sentence to another item",()=>{
 const description="North inventory is published at 6 hour intervals. Its files contain 15 minutes of data.";
 const north={...alpha,catalogue:{...alpha.catalogue!,description}};
 const south={...beta,catalogue:{...beta.catalogue!,description}};
 const given=terminal("South inventory 的采样间隔是 6 小时〔2〕。",[[north,south]]);
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.match(output,/South inventory（example:102，版本 b1）〔2〕/u);
 assert.match(output,/本条现有说明没有可逐字复核的完整时间原句/u);
 assert.doesNotMatch(output,/6 hour intervals|15 minutes|6 小时/u);
});

test("an archive without an excerpt flag cannot certify an unfinished time statement",()=>{
 const description="Files contain 15 minutes only if";
 const entry={...alpha,catalogue:{...alpha.catalogue!,description}};
 delete entry.catalogue.descriptionExcerpt;
 const given=terminal("North inventory 的采样间隔是 15 分钟〔1〕。",[[entry,beta]]);
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.match(output,/可见节选「Files contain 15 minutes only if」/u);
 assert.match(output,/完整时间定义待核/u);
 assert.doesNotMatch(output,/原句「Files contain 15 minutes only if/u);
});

test("a proposed resampling step can cite a source without changing its observed sampling rate",()=>{
 const proposal="对〔1〕先按 30 秒重采样，再和实测比对。";
 const given=terminal(proposal+"\n该资料的实测采样间隔是 30 秒〔1〕。");
 const output=groundCatalogueTimeDelivery(given,standard);
 assert.ok(output.includes(proposal));
 assert.doesNotMatch(output,/实测采样间隔是 30 秒/u);
});


test("localized overpass times do not acquire catalogue provenance from a citation",()=>{
 for(const time of ["上午 6 点","下午三时","9 am","6 p.m."]){
  const given=terminal("North inventory〔1〕 的过境时刻是"+time+"。");
  const answer=groundCatalogueTimeDelivery(given,standard);
  assert.ok(!answer.includes(given.message));
  assert.match(answer,/待核/u);
 }
});

test("a catalogue-wide temporal interpretation needs a source even without a numbered row",()=>{
 const given=terminal("目录里的 ‘5-minute scene’ 是产品重访间隔，不能换算成记录数。");
 const answer=groundCatalogueTimeDelivery(given,standard);
 assert.doesNotMatch(answer,/是产品重访间隔/u);
 assert.match(answer,/不能换算成记录数/u);
});


test("a temporal header applies to cited rows even when there is no source column",()=>{
 const entry={...alpha,catalogue:{...alpha.catalogue!,description:"潮汐仪每 4 秒采样一次。记录器将连续 8 分钟的样本写入一个文件。"}};
 const given=terminal("| 仪器采样间隔 |\n| --- |\n| 记录器将连续 8 分钟的样本写入一个文件〔1〕。 |",[[entry,beta]]);
 const answer=groundCatalogueTimeDelivery(given,standard);
 assert.doesNotMatch(answer,/\| 仪器采样间隔 \|/u);
 assert.match(answer,/观测采样，原句「潮汐仪每 4 秒采样一次。/u);
 assert.match(answer,/文件或场景时长，原句「记录器将连续 8 分钟/u);
});

test("daily evidence can occur in a full first sentence or in a separately marked fragment",()=>{
 const first:WorkspaceDiscoveryItem={...alpha,catalogue:{...alpha.catalogue!,description:"It provides daily per-pixel water estimates. This other account begins with",descriptionExcerpt:true}};
 const second:WorkspaceDiscoveryItem={...beta,catalogue:{...beta.catalogue!,description:"It provides gridded daily estimates derived from data inputs including",descriptionExcerpt:true}};
 const given=terminal("两份资料的观测采样间隔都是 6 小时〔1〕〔2〕。",[[first,second]]);
 const answer=groundCatalogueTimeDelivery(given,standard);
 assert.match(answer,/原句「It provides daily per-pixel water estimates\./u);
 assert.match(answer,/可见节选「It provides gridded daily estimates/u);
 assert.match(answer,/完整时间定义待核/u);
});
