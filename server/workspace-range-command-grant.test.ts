import assert from "node:assert/strict";
import test from "node:test";
import {grantsWorkspaceRangeAdoption,grantsWorkspaceRangeClear} from "./workspace-range-command-grant";
test("range write grants require a complete canonical command, never explanatory or conditional free text",()=>{
 for(const text of ["采用当前选格作为研究范围这句话是什么意思","采用当前选格作为研究范围，先讨论，暂缓执行","采用当前选格；之后是否执行再说","采用当前选格，请确认后执行"])
  assert.equal(grantsWorkspaceRangeAdoption(text),false,text);
 for(const text of ["清除当前研究范围。先讨论，暂缓执行","清除当前研究范围的含义是什么","清除当前研究范围，只是举例"])
  assert.equal(grantsWorkspaceRangeClear(text),false,text);
 for(const text of ["采用当前选格","采用当前选格作为研究范围。","请把当前选中的这一格作为接下来研究的范围。"])
  assert.equal(grantsWorkspaceRangeAdoption(text),true,text);
 assert.equal(grantsWorkspaceRangeClear("清除当前研究范围。"),true);assert.equal(grantsWorkspaceRangeAdoption("清除当前研究范围。"),false);
});

import {parseTurnPlan,type TurnInput} from "./turn-planning";
import {emptyFilters} from "../src/domain/spatial";
test("legacy planning uses the same exact grant after model workspace proposals",()=>{
 const context:TurnInput["context"]={filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixed"},workspaceView:{version:1,surface:"earth",operations:["adopt-research-range","clear-research-range"]}};
 const proposal=(question:string,operation:string)=>JSON.stringify({action:"workspace",goal:question,evidenceNeed:"none",targets:[],reason:"fixed model proposal",clarification:null,researchIntent:{purpose:question,task:question,region:null,time:null,months:[]},conversationContext:question,evidenceGap:null,workspaceAction:{kind:"workspace-operation",operation}});
 for(const [question,operation] of [["采用当前选格作为研究范围这句话是什么意思","adopt-research-range"],["采用当前选格作为研究范围，先讨论，暂缓执行","adopt-research-range"],["清除当前研究范围。先讨论，暂缓执行","clear-research-range"]])
  assert.throws(()=>parseTurnPlan(proposal(question,operation),{question,context,history:[],semanticDecision:true}),/没有明确要求/u);
 for(const [question,operation] of [["请把地图上刚选的这一格作为接下来研究的范围。","adopt-research-range"],["请清除当前会话的研究范围。","clear-research-range"]])
  assert.equal(parseTurnPlan(proposal(question,operation),{question,context,history:[],semanticDecision:true}).workspaceOperation,operation);
});
