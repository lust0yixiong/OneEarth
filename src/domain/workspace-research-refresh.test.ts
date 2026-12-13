import assert from "node:assert/strict";
import test from "node:test";
import {needsWorkspaceResearchForReply,refreshWorkspaceResearchForReply} from "./workspace-research-refresh";
import {createClarificationPrompt} from "./clarification";
import {availableChatOperations} from "./chat-workspace-operations";
import {projectWorkspaceView} from "./workspace-view-projection";
import {cellAt,emptyFilters,gridSpec} from "./spatial";
import type {State} from "./store";
import type {WorkspaceResearchState} from "./workspace-research-state";

const conversationId="00000000-0000-4000-8000-000000000001";
const actionId="00000000-0000-4000-8000-000000000002";
test("only an exact runtime action approval requires the current range read",()=>{
  const claim={runtimeAction:true as const,prompt:createClarificationPrompt("confirmation","确认原操作？")!};
  const reply={parentTaskId:actionId,optionId:"approve"};
  assert.equal(needsWorkspaceResearchForReply(claim,reply,false),true);
  assert.equal(needsWorkspaceResearchForReply(claim,reply,true),false,"abandon needs no range dependency");
  assert.equal(needsWorkspaceResearchForReply(claim,{...reply,optionId:"decline"},false),false);
  assert.equal(needsWorkspaceResearchForReply(claim,{...reply,text:"调整目标"},false),false,"human review does not approve the original action");
  assert.equal(needsWorkspaceResearchForReply({...claim,runtimeAction:undefined},reply,false),false);
  assert.equal(needsWorkspaceResearchForReply({...claim,prompt:createClarificationPrompt("chat","请补充问题")!},reply,false),false);
});
function fixture(){
  const grid=gridSpec("h3",2),point:[number,number]=[105,25];
  const selection={id:cellAt(point,grid),grid,point},filters=emptyFilters();
  const snapshot:WorkspaceResearchState={conversationId,revision:1,actionId,range:{scope:{kind:"grid",selection,place:"中国",conditionRevision:1,
    coverageScope:{id:"00000000-0000-4000-8000-000000000003",revision:"a".repeat(64),summary:{selection,filters,
      caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}}}}};
  const state={sessionId:conversationId,researchRange:null,researchRangeRevision:0,researchRangeActionId:null,
    view:"earth",overview:"catalog",caseId:null,selection,filters,camera:{center:point,zoom:1,reason:"当前视图"},
    gridSystem:"h3",layer:"all",mesh:true,mapResult:null,inspector:null,evidence:null,origin:null,
    publicLayer:null,fieldLayer:null,visualization:null,dataView:null,citation:null} as State;
  return {snapshot,state};
}

test("a reply waits for the real applied range before projecting current UI capabilities",async()=>{
  const original=globalThis.fetch,{snapshot,state}=fixture();let current=state,finish!:(response:Response)=>void;
  const requests:Array<{url:string;method:string}>=[];
  globalThis.fetch=(url,options)=>{
    requests.push({url:String(url),method:options?.method??"GET"});
    return new Promise(resolve=>{finish=resolve;});
  };
  try{
    let published=false;
    const refresh=refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>true,publish:value=>{
      current={...current,researchRange:value.range,researchRangeRevision:value.revision,researchRangeActionId:value.actionId};published=true;
    }},new AbortController().signal);
    assert.equal(published,false);assert.equal(availableChatOperations(current,null).has("clear-research-range"),false);
    // Navigation while the GET is pending remains the actual posted view.
    current={...current,camera:{center:[10,40],zoom:3,reason:"用户移动"}};
    finish(Response.json(snapshot));assert.equal(await refresh,true);
    assert.equal(current.researchRangeActionId,actionId);
    assert.equal(availableChatOperations(current,null).get("clear-research-range")?.key,actionId);
    assert.deepEqual(projectWorkspaceView(current).map?.camera,{center:[10,40],zoom:3});
    assert.equal(current.selection,state.selection);assert.equal(current.filters,state.filters);
    assert.deepEqual(requests,[{url:"/api/workspaces/"+conversationId+"/research-state",method:"GET"}]);
  }finally{globalThis.fetch=original;}
});

test("external current range and clear state are displayed without inventing an expected target",async()=>{
  const original=globalThis.fetch,{snapshot,state}=fixture();let current=state;
  const external={...snapshot,revision:2,actionId:"00000000-0000-4000-8000-000000000004",range:null};
  globalThis.fetch=async()=>Response.json(external);
  try{
    assert.equal(await refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>true,publish:value=>{
      current={...current,researchRange:value.range,researchRangeRevision:value.revision,researchRangeActionId:value.actionId};
    }},new AbortController().signal),true);
    assert.equal(current.researchRangeRevision,2);assert.equal(current.researchRangeActionId,external.actionId);
    assert.equal(availableChatOperations(current,null).has("clear-research-range"),false);
    assert.deepEqual(projectWorkspaceView(current),projectWorkspaceView(state));
  }finally{globalThis.fetch=original;}
});

test("a session switch, observed claimed/cancelled card or abort during the read stops publication and reply preparation",async()=>{
  const original=globalThis.fetch,{snapshot}=fixture();
  try{
    for(const change of ["switch","claimed","cancelled","abort"]){
      let finish!:(response:Response)=>void,current=true,publishes=0;
      const controller=new AbortController();
      globalThis.fetch=()=>new Promise(resolve=>{finish=resolve;});
      const pending=refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>current,publish:()=>{publishes++;}},controller.signal);
      if(change==="abort")controller.abort();else current=false;
      finish(Response.json(snapshot));assert.equal(await pending,false,change);assert.equal(publishes,0,change);
    }
    let reads=0;
    globalThis.fetch=async()=>{reads++;return Response.json(snapshot);};
    assert.equal(await refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>false,publish:()=>assert.fail()},new AbortController().signal),false);
    assert.equal(reads,0);
  }finally{globalThis.fetch=original;}
});

test("failed or invalid range reads never prepare a reply using stale state",async()=>{
  const original=globalThis.fetch;let publishes=0;
  try{
    for(const response of [Response.json({error:"unknown"},{status:404}),Response.json({error:"unavailable"},{status:503}),Response.json({conversationId,revision:1,range:null,actionId:"invalid"})]){
      globalThis.fetch=async()=>response;
      await assert.rejects(refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>true,publish:()=>{publishes++;}},new AbortController().signal));
    }
    globalThis.fetch=async()=>{throw Error("offline");};
    await assert.rejects(refreshWorkspaceResearchForReply(conversationId,{isCurrent:()=>true,publish:()=>{publishes++;}},new AbortController().signal));
    assert.equal(publishes,0);
  }finally{globalThis.fetch=original;}
});
