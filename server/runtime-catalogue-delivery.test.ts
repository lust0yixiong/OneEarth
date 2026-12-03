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

test("a wide source table catches named clock facts outside temporal headers and preserves unrelated cells",()=>{
 const original=terminal([
  "| 条目 | 可见资料 | 范围及应用限制 |",
  "| --- | --- | --- |",
  "| `example:101`…`103` | 各自写“每日 07:00 过境”；目录版次仍待原文确认 | 同区域，不能作实测验证 |",
 ].join("\n"));
 const answer=groundCatalogueTimeDelivery(original,standard);
 const [table,quotes]=answer.split("### 逐条目录时间依据");
 assert.match(table,/example:101.*目录版次仍待原文确认/u);
 assert.match(table,/同区域，不能作实测验证/u);
 assert.doesNotMatch(table,/07:00|各自写/u);
 assert.match(quotes,/example:101/u);
 assert.match(quotes,/example:102/u);
 assert.match(quotes,/example:103[\s\S]*The overpass occurs at 07:00 UTC/u);
 assert.equal(quotes.match(/07:00/gu)?.length,1);
});

test("a parenthesized series owns the shared claim even when its source list contains semicolons",()=>{
 const original=terminal("- 三件材料（example:101 左端（甲；校验）；102 中间；103 右端）：均为 07:00 过境（见〔3〕）。不能视作逐站采样。");
 const answer=groundCatalogueTimeDelivery(original,standard);
 const [line,quotes]=answer.split("### 逐条目录时间依据");
 assert.match(line,/101 左端（甲；校验）；102 中间；103 右端/u);
 assert.match(line,/不能视作逐站采样/u);
 assert.doesNotMatch(line,/07:00|均为/u);
 assert.match(quotes,/example:101/u);
 assert.match(quotes,/example:102/u);
 assert.match(quotes,/example:103/u);
 assert.equal(quotes.match(/07:00/gu)?.length,1);
});

test("a shared follow-on sentence uses the preceding list but exchanges no facts between its members",()=>{
 const original=terminal([
  "- 西侧资料〔3〕，用于说明入口。","- 北侧资料〔1〕，无需直接配对。","- 南侧资料〔2〕，用于比例核验。","",
  "These each pass at 07:00.", "",
  "## Operational planning","","For example, run the experiment at 09:00 and use the same input.",
 ].join("\n"));
 const answer=groundCatalogueTimeDelivery(original,standard);
 const [prose,quotes]=answer.split("### 逐条目录时间依据");
 assert.match(prose,/用于说明入口[\s\S]*无需直接配对[\s\S]*用于比例核验/u);
 assert.doesNotMatch(prose,/These each|07:00/u);
 assert.match(prose,/run the experiment at 09:00/u);
 assert.match(quotes,/example:101/u);
 assert.match(quotes,/example:102/u);
 assert.match(quotes,/example:103/u);
 assert.equal(quotes.match(/07:00/gu)?.length,1);
});

test("a source-bound soft continuation and an independently cited original reading can coexist",()=>{
 const web:AnswerReference={kind:"web",title:"Fixed original record",url:"https://example.org/fixed-original"};
 const original=terminal("目录甲（example:101）和目录乙（example:102）\n均在 03:30 过境；原文测得 04:50〔4〕。\n\n可按条件检验误差。",[[alpha,beta,gamma]],[reference(alpha),reference(beta),reference(gamma),web]);
 original.answerReferenceFacts=[{sourceRunId:first,sourceTurnId:second,number:4,citationNumber:4,reference:web,
  savedSource:{title:web.title,url:web.url,snippet:"",stage:"page-excerpt",pageExcerpt:"The original measurement started at 04:50."}}];
 const answer=groundCatalogueTimeDelivery(original,standard);
 assert.match(answer,/原文测得 04:50〔4〕/u);
 assert.match(answer,/可按条件检验误差/u);
 assert.doesNotMatch(answer,/03:30/u);
 assert.match(answer,/北|North inventory/u);
 assert.match(answer,/南|South inventory/u);
});

test("a literal catalogue name and an explicitly proposed method time remain unchanged",()=>{
 const named={...alpha,title:"Trial archives 05:00 edition"};
 const given=terminal([
  "| 条目 | 选择理由 |","| --- | --- |","| Trial archives 05:00 edition〔1〕 | 可用来检查展示版次 |","",
  "例如，可在 09:00 重跑针对〔1〕的提取实验，再确认复算结果。",
 ].join("\n"),[[named,beta]]);
 assert.equal(groundCatalogueTimeDelivery(given,standard),given.message);
});

test("ordinary Chat source context covers recording durations in all three shared text shapes",()=>{
 const warm={...alpha,catalogue:{...alpha.catalogue!,description:"The catalogue states a nominal recording period of 17 hours."}};
 const cool={...beta,catalogue:{...beta.catalogue!,description:"目录未给出标称记录周期。"}};
 const answer=terminal([
  "| 描述 | 可比较性 |","| --- | --- |",
  "| 第一和第二点〔1〕〔2〕的标称记录周期均为 17 小时 | 可以直接比较 |",
  "",
  "这些资料（暖端〔1〕；冷端〔2〕）都以 17 小时记录一次。",
  "",
  "- 分组 A：暖端〔1〕。",
  "- 分组 B：冷端〔2〕。",
  "- 上一组均以 17 小时记录一次。",
  "",
  "原仪器记录共 4 条，单位 Pa。演练按 3 组，每组重复 7 次。",
 ].join("\n"),[[warm,cool],[warm,cool]]);
 const refs=new Map([...standard,[3,binding(warm,second)],[4,binding(cool,second)]]);
 const output=groundCatalogueTimeDelivery(answer,refs);
 const [prose,quotes]=output.split("### 逐条目录时间依据");
 assert.doesNotMatch(prose,/17 小时|可以直接比较/u);
 assert.match(prose,/待核各条时间口径后再比较/u);
 assert.match(prose,/共 4 条，单位 Pa。演练按 3 组，每组重复 7 次/u);
 assert.match(quotes,/example:101，版本 a1）〔1〕[\s\S]*nominal recording period of 17 hours/u);
 assert.match(quotes,/example:102，版本 b1）〔2〕[\s\S]*目录未给出标称记录周期/u);
 assert.doesNotMatch(quotes,/〔3〕|〔4〕/u);
});

test("a field summary cannot turn output intervals or scene duration into measured sampling",()=>{
 const given=terminal([
  "| 字段 | 现有来源中是否明写 | 附注 |","| --- | --- | --- |",
  "| 实测采样 | 部分已核 | 少量目录写了实测采样率（6 h、15 min）〔1〕 |",
  "| 仪器位置 | 未载 | 3 条没有明说安装位置 |",
 ].join("\n"));
 const [prose,quotes]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.match(prose,/实测采样 \| 待逐条核对/u);
 assert.doesNotMatch(prose,/部分已核|6 h|15 min/u);
 assert.match(prose,/仪器位置 \| 未载 \| 3 条没有明说安装位置/u);
 assert.match(quotes,/产品产出或合成，原句「Results are available at 6 hour intervals/u);
 assert.match(quotes,/文件或场景时长，原句「Files contain 15 minutes of data/u);
});

test("time inheritance is checked across rows, columns and prose while unrelated shorthand stays",()=>{
 const given=terminal([
  "| 来源 | 该数值的物理含义 | 来源原句所述 | 处理 |","| --- | --- | --- | --- |",
  "| 原条目〔3〕 | 这是观测采样时刻 | 07:00 过境 | 不纳入模型训练 |",
  "| 另一条〔2〕 | 同上 | 同上所列时刻 | 同上处理 |",
  "",
  "- 合并条目（北端〔1〕；西端〔3〕）的周期为 07:00。**这是共同过境时刻，不是实地观测。**",
  "",
  "- 日志字段同上，保留原单位。",
 ].join("\n"));
 const [prose,quotes]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.doesNotMatch(prose,/这是观测采样时刻|这是共同过境时刻|同上所列时刻|07:00/u);
 assert.match(prose,/不是实地观测/u);
 assert.match(prose,/同上处理|日志字段同上/u);
 assert.match(quotes,/example:102[\s\S]*A daily composite/u);
 assert.equal(quotes.match(/07:00/gu)?.length,1);
});

test("a missing-field column keeps a separately cited primary reading and stays free of an empty appendix",()=>{
 const web:AnswerReference={kind:"web",title:"Actual reference",url:"https://example.org/raw-log"};
 const given=terminal("| 来源 | 还需补充 |\n| --- | --- |\n| North inventory〔1〕 | 欠缺次日原件，绝对时间已核 09:23 UTC〔2〕。 |",
  [[alpha]],[reference(alpha),web]);
 given.answerReferenceFacts=[{sourceRunId:first,sourceTurnId:second,number:2,citationNumber:2,reference:web,
  savedSource:{title:web.title,url:web.url,snippet:"",stage:"page-excerpt",pageExcerpt:"The primary log records 09:23 UTC."}}];
 assert.equal(groundCatalogueTimeDelivery(given,new Map([[1,binding(alpha)]])),given.message);
});

test("a turn with no bound receipt may state an evidence gap but cannot supply an attributed time",()=>{
 const given={message:"目录明写仪器每 11 小时记录一次〔1〕。\n\n建议每 5 小时运行复核。"};
 const [prose,quotes]=groundCatalogueTimeDelivery(given).split("### 逐条目录时间依据");
 assert.match(prose,/建议每 5 小时运行复核/u);
 assert.doesNotMatch(prose,/11 小时/u);
 assert.match(quotes,/缺少能逐条核对的来源绑定，待核/u);
 assert.equal(groundCatalogueTimeDelivery({message:"建议每 5 小时运行复核。"}),"建议每 5 小时运行复核。");
});

test("removes a source's complete clause instead of attaching its remainder to the previous source",()=>{
 const passage="- **记录解释：保留原登记单位。** [North inventory](https://example.org/catalog/north)〔1〕用于位置核验；"+
  "[South inventory](https://example.org/catalog/south)〔2〕列有 08:40 过境，但原句并未解释该时刻的时区。";
 const [body,appendix]=groundCatalogueTimeDelivery(terminal(passage),standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"- **记录解释：保留原登记单位。** [North inventory](https://example.org/catalog/north)〔1〕用于位置核验。");
 assert.doesNotMatch(body,/South inventory|〔2〕|08:40|时区/u);
 assert.match(appendix,/South inventory（example:102，版本 b1）〔2〕/u);
 assert.doesNotMatch(appendix,/North inventory/u);
});

test("leaves the bold lead and independent primary reading but never orphans the deleted subject's negation",()=>{
 const raw:AnswerReference={kind:"web",url:"https://example.org/raw",title:"Field log"};
 const given=terminal("- __说明：只比较同站点。__ North inventory〔1〕每 12 秒采样，"+
  "并非适用于当前实验的现场仪；实测日志记录 04:50 UTC〔4〕。",[[alpha,beta,gamma]],[reference(alpha),reference(beta),reference(gamma),raw]);
 given.answerReferenceFacts=[{sourceRunId:first,sourceTurnId:second,number:4,citationNumber:4,reference:raw,
  savedSource:{title:raw.title,url:raw.url,snippet:"",pageExcerpt:"The field log starts at 04:50 UTC.",stage:"page-excerpt"}}];
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"- __说明：只比较同站点。__ 实测日志记录 04:50 UTC〔4〕。");
 assert.doesNotMatch(body,/North inventory|12 秒|并非适用于/u);
 assert.match(appendix,/North inventory（example:101，版本 a1）〔1〕/u);
});

test("a multi-source temporal interpretation is withdrawn from its cell without changing the next table row",()=>{
 const unrelated="| 区域档案 | 行政区界与版本待核 | 面积与合用限制 |";
 const given=terminal([
  "| 字段 | 目录核对 | 应用限制 |","| --- | --- | --- |",
  "| 时间录入 | North inventory〔1〕与 South inventory〔2〕都在 09:30 过境，然而其原句的时间表示另有所指。 | 样本必须属于同一区域 |",
  unrelated,
 ].join("\n"));
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.match(body,/\| 时间录入 \| 待核，见逐条目录时间依据 \| 样本必须属于同一区域 \|/u);
 assert.ok(body.includes(unrelated));
 assert.doesNotMatch(body,/09:30|另有所指|North inventory|South inventory/u);
 assert.match(appendix,/North inventory[\s\S]*South inventory/u);
});

test("an English source boundary preserves the previous complete sentence",()=>{
 const valid="North inventory〔1〕 identifies the site layout.";
 const given=terminal(valid+" South inventory〔2〕 specifies an overpass at 09:30, but its records cannot identify the instruments.");
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),valid);
 assert.match(appendix,/South inventory（example:102，版本 b1）〔2〕/u);
});

test("a wrapped dependent clause cannot inherit a different surviving source after content removal",()=>{
 const given=terminal([
  "North inventory〔1〕用于核对书目。",
  "South inventory〔2〕的过境时刻为 09:30。",
  "其原句〔99〕没有说明使用的时区。",
  "建议沿用事先约定的方法。",
 ].join("\n"));
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"North inventory〔1〕用于核对书目。\n建议沿用事先约定的方法。");
 assert.match(appendix,/South inventory（example:102，版本 b1）〔2〕/u);
});

test("a general-method prefix cannot save an attached dependent claim",()=>{
 const given=terminal("North inventory〔1〕用于核对书目；South inventory〔2〕的 09:30 是过境时刻，"+
  "不能直接换算，其原句不说明必须使用的时区。");
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"North inventory〔1〕用于核对书目。");
 assert.match(appendix,/South inventory（example:102，版本 b1）〔2〕/u);
});

test("a retained independent source does not restore a removed multi-source aggregate",()=>{
 const given=terminal("North inventory〔1〕每 5 秒采样，South inventory〔2〕每 7 秒采样。"+
  "West inventory〔3〕提供潜在样区边线。合计三项适用，足以覆盖试验。\n\n建议另外做缺测核验。");
 const [body,appendix]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"West inventory〔3〕提供潜在样区边线。\n\n建议另外做缺测核验。");
 assert.match(appendix,/North inventory[\s\S]*South inventory/u);
});

test("a newly bound single source supports its own continuation without reviving the discarded source",()=>{
 const map={...beta,catalogue:{...beta.catalogue!,description:"A regional map depicts the survey sites. Its legend lists all station symbols."}};
 const given=terminal("North inventory〔1〕的过境时刻为 09:30。South inventory〔2〕以地图列出所在地区。\n其图例列有站点符号。",[[alpha,map,gamma]]);
 const [body]=groundCatalogueTimeDelivery(given,standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),"South inventory〔2〕以地图列出所在地区。\n其图例列有站点符号。");
});

test("complete independent experimental instructions survive an earlier claim withdrawal",()=>{
 const method="独立实验先绘制缺测图。再以同一站号核验两份标志。";
 const [body]=groundCatalogueTimeDelivery(terminal("North inventory〔1〕的过境时刻为 09:30。"+method),standard).split("### 逐条目录时间依据");
 assert.equal(body.trim(),method);
});

test("a timed product title cannot certify a temporal step or reinterpret the displayed duration",()=>{
 const scene={...beta,title:"Harbor Atlas 20-second Scenes",catalogue:{...beta.catalogue!,
  description:"The scenes show changes in the shoreline. Each image has 8 km coverage."}};
 const validName="Harbor Atlas 20-second Scenes〔2〕提供可比区域清单。";
 const method="建议按 9 秒步长开展敏感性实验。";
 const original=terminal([validName,"","Harbor Atlas 20-second Scenes〔2〕的 20 秒/8 km 是产品的步长。",
  "","场景步长 Harbor Atlas 20-second Scenes〔2〕。","",method].join("\n"),[[alpha,scene,gamma]]);
 const [body,appendix]=groundCatalogueTimeDelivery(original,standard).split("### 逐条目录时间依据");
 assert.ok(body.includes(validName)&&body.includes(method));
 assert.doesNotMatch(body,/20 秒\/8 km|场景步长 Harbor/u);
 assert.match(appendix,/Harbor Atlas 20-second Scenes（example:102，版本 b1）〔2〕/u);
 assert.doesNotMatch(appendix,/时间步长，原句|20-second sampling/u);
 const withOriginal={...scene,catalogue:{...scene.catalogue,description:"The model uses a 12-second time step."}};
 const proved=groundCatalogueTimeDelivery(terminal("场景步长为 20 秒〔2〕。",[[alpha,withOriginal,gamma]]),standard);
 assert.match(proved,/时间步长，原句「The model uses a 12-second time step\.」/u);
 assert.doesNotMatch(proved,/场景步长为 20 秒/u);
});
