import {test} from "node:test";
import assert from "node:assert/strict";
import {appendDictation} from "./use-dictation";
import {clarifyChoice,focusChoices,needsResult,readPosition,resultChoices, type ResultHint} from "./result-intent";
import {routeInput} from "./intent";
import type {AccessPage} from "../domain/data-access";
import type {UsageSummary} from "./discovery-summary";
const base={adopted:false,references:0,researchActive:false,resultActive:true};
test("short continuations retain the current research context without taking away explicit search",()=>{
  for(const text of ["只看第二个","换成浙江","改成华南","继续","再比较一下","把它们放在地图上","后者","这几篇在杭州能用吗？"]) {
    assert.equal(routeInput({...base,text}),"research",text);
    assert.equal(routeInput({...base,text,mode:"discover"}),"discover");
  }
  for(const text of ["ERA5","杭州 降水","MOD11A1"]) assert.equal(routeInput({...base,text}),"discover");
  assert.equal(routeInput({...base,text:"ERA5",mode:"discover",pending:true}),"research");
});
const second:ResultHint={kind:"paper",index:2,id:"earthnano:"+"2".repeat(64),text:"Wave Monitoring Network"};
const issue:ResultHint={kind:"question",index:2,text:"如何比较？"};
test("question and material numbers stay distinct and ambiguous shorthand waits for a choice",()=>{
  const list=[issue,second];
  assert.deepEqual(focusChoices("第二个",list),list);
  assert.deepEqual(focusChoices("第二个问题",list),[issue]);
  assert.deepEqual(focusChoices("看第2份资料",list),[second]);
  assert.deepEqual(focusChoices("第九条",list),[]);
  assert.equal(readPosition("第二个月"),undefined);
  assert.equal(readPosition("第二十六项")?.index,26);
  assert.equal(needsResult("这几篇能用吗"),true);
  assert.equal(needsResult("浙江"),false);
});
test("a page ordinal is resolved to a visible title and never forwarded as an answer citation",()=>{
  const text=clarifyChoice(second,"只看第二个，用途是什么？");
  assert.match(text,/Wave Monitoring Network/);assert.match(text,/只看这份引用资料/);
  assert.doesNotMatch(text,/第二个|资料 2|earthnano:/);
  assert.match(clarifyChoice(issue,"第二个问题"),/如何比较/);
});
test("stale source, wrong question members and pagination cannot assign a reference by title",()=>{
  const page={page:1,limit:20,rows:[{asset:{title:"A",id:second.id}}],catalogues:{paper:{state:"ready",revision:"r"}}} as AccessPage;
  const summary={groups:[{title:"old",members:[{assetId:"other"}]}]} as UsageSummary;
  assert.deepEqual(resultChoices(page,"clues",summary),[{...second,index:21,text:"A"}]);
  page.catalogues!.paper.state="stale";assert.deepEqual(resultChoices(page,"clues",summary),[]);
});
test("dictation only appends, preserving manual edits and the length bound",()=>{
  assert.equal(appendDictation("杭州"," 降水 "),"杭州降水");
  assert.equal(appendDictation("ERA5","rain"),"ERA5 rain");
  assert.equal(appendDictation("草稿","  "),"草稿");
  assert.equal(appendDictation("x".repeat(4000),"a"),undefined);
});
