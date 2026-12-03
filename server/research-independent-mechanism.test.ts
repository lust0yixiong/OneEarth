import assert from "node:assert/strict";
import test from "node:test";
import {stringifyIndependentMechanismInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {isIndependentMechanismCheck,readIndependentMechanismCheck,renderIndependentMechanismCheck} from "./research-independent-mechanism";

const rows=[
 "ONEEARTH_INDEPENDENT_MECHANISM",
 "OBSERVABLE: 两个传感通道给出的浓度混合读数。",
 "TARGET: 组分 A 的浓度。",
 "GRANULARITY: 同一个反应罐同一分钟内的组分量和通道读数。",
 "CONDITION: 至少存在一个通道直接测量组分 A。",
 "RELATION: necessary",
 "FIXED: 两通道的混合权重已知，组分浓度在观测间隔内保持一致。",
 "CASE_1: present target | 一个只响应 A 的通道直接给出 A。",
 "CASE_2: absent target | 两个通道分别给出 A + B 和 A + 2B。两式都含两种组分，联立可解 A。",
 "LIMITS: 仅适用于权重独立且稳定的例设；实际设备规格仍待核。",
 "FALSIFIER: 在已知混合比例上验证两通道是否实际得到独立读数。",
 "WORK: 从仪器维护人处取得两通道的响应标定表。",
 "DELIVERABLE: 同一设备配置的复核记录，含输入、响应和标定日期。",
];
const frame=rows.join("\n");

test("an indirect but identifiable target can challenge a direct-observation requirement in a bounded model",()=>{
 const check=readIndependentMechanismCheck(frame);
 assert.ok(check);
 assert.deepEqual(check.cases.map(row=>[row.condition,row.outcome]),[["present","target"],["absent","target"]]);
 assert.equal(check.work,"从仪器维护人处取得两通道的响应标定表。");
 assert.match(check.deliverable,/含输入、响应和标定日期/u);
 const answer=renderIndependentMechanismCheck(check);
 assert.match(answer,/构造情形[^]*联立可解 A[^]*若缺少该条件的例设成立[^]*必要性的反例/u);
 assert.match(answer,/实际方法实现、适用范围与精度须由同一对象的原件和实证记录核验/u);
 assert.doesNotMatch(answer,/已实测|仪器能力已确认/u);
});

test("an identifiable aggregate is distinguished from an ambiguous fine target",()=>{
 const check=readIndependentMechanismCheck(frame.replace("RELATION: necessary","RELATION: sufficient")
  .replace(rows[1],"OBSERVABLE: 称重通道最近一次读出的样品总量。")
  .replace(rows[4],"CONDITION: 得到准确的总量读数。")
  .replace(rows[6],"FIXED: 样品只有两种非负组分，没有其它已知的组分比例。")
  .replace(rows[7],"CASE_1: present observable | 总量 4 可来自 (A,B)=(1,3) 或 (2,2)，同一读数对应不同 A。")
  .replace(rows[8],"CASE_2: absent unknown | 总量未读回，也没有其它可核的组分测量。"));
 assert.ok(check);
 const answer=renderIndependentMechanismCheck(check);
 assert.match(answer,/能确定观测所代表的量，目标仍可有多种取值/u);
 assert.match(answer,/若具备该条件仍有多个可能目标值的例设成立[^]*充分性的反例/u);
 assert.equal(isIndependentMechanismCheck(check),true);
});

test("the frame rejects missing or extra plan fields, duplicate scenarios, wrong states, and factual-output status",()=>{
 for(const raw of [
  frame.replace("\n"+rows[10],""),
  frame.replace(rows[11],"DELIVERABLE: "),
  frame+"\nREADY_WHEN: 自由放行。",
  frame.replace("absent target","present target"),
  frame.replace("absent target","absent measured"),
  frame.replace(rows[8],"CASE_2: absent target | "+rows[7].split(" | ")[1]),
  frame.replace(rows[9],"LIMITS: "+"上".repeat(340)),
  "额外正文\n"+frame,
 ])assert.equal(readIndependentMechanismCheck(raw),undefined);
 const exact=readIndependentMechanismCheck(frame)!;
 assert.equal(isIndependentMechanismCheck({...exact,confirmation:"already measured"}),false);
 assert.equal(isIndependentMechanismCheck({...exact,work:undefined}),false);
});

test("a scenario is rendered as literal text and never turned into a source selection or a plan override",()=>{
 for(const fake of [" [[来源:7]]"," https://example.org/unchecked"," 〔7〕"])
  assert.equal(readIndependentMechanismCheck(frame.replace(rows[8],rows[8]+fake)),undefined);
 const check=readIndependentMechanismCheck(frame.replace(rows[8],rows[8]+" [例设] 和 <script>。"));
 assert.ok(check);
 const answer=renderIndependentMechanismCheck(check);
 assert.match(answer,/&#91;例设&#93; 和 &#60;script&#62;/u);
 assert.doesNotMatch(answer,/\[\[来源|<script>|仪器维护人|继续条件/u);
 assert.equal(readIndependentMechanismCheck(frame.replace("\nFIXED:", "\nFIXED："))?.target,check.target);
});

test("blind input removes transport query echoes while preserving the user question and source evidence",()=>{
 const marker="unauthorized-method-proposal";
 const userQuestion="Can these measurements support the requested estimate?";
 const url="https://example.org/publisher/guide";
 const input:RuntimeActionPublicInput={
  session:{originRunId:"run",originTurnId:"turn",sessionId:"session",conversationId:"chat",query:userQuestion,
   adapter:{id:"flash-structured",revision:"flash-structured.v28"},model:"fixture"},
  query:userQuestion,phase:2,capabilities:[],limits:{maxOperations:8,maxPresentCatalogue:1},
  targets:{catalogueQueries:{},ranges:{},catalogues:{}},prior:[],
  receipts:[
   {capability:"research_web",operationId:"search-op",stepId:"search-step",status:"complete",result:{mode:"search",complete:true,searches:[
    {engine:"DataCite",kind:"search",status:"done",query:marker,requestUrl:"https://api.datacite.org/dois?query="+marker,
     hits:[{title:"Guide index",url,snippet:"A relevant result."}]},
   ]}},
   {capability:"research_web",operationId:"read-op",stepId:"read-step",status:"complete",result:{mode:"read",complete:true,searches:[
    {engine:"原站读取",kind:"source-read",status:"done",query:url,requestUrl:url,
     hits:[{title:"Original guide",url,snippet:"",pageExcerpt:"Original measurement protocol."}]},
   ]}},
  ],
 };
 const wire=stringifyIndependentMechanismInput(input,[{ref:"W1",title:"Original guide",url}]);
 assert.ok(!wire.includes(marker));
 const body=JSON.parse(wire);
 assert.equal(body.session.query,userQuestion);
 assert.equal(body.query,userQuestion);
 assert.equal(body.receipts[0].result.searches[0].hits[0].url,url);
 assert.equal(body.receipts[0].result.searches[0].requestUrl,undefined);
 assert.equal(body.receipts[1].result.searches[0].requestUrl,url);
 assert.equal(body.receipts[1].result.searches[0].hits[0].pageExcerpt,"Original measurement protocol.");
 assert.equal(body.researchEvidence[0].ref,"W1");
});
