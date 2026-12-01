import assert from "node:assert/strict";
import {test} from "node:test";
import {hasMapControlGrant,mapControlAllowed,verifyMapControlPublication,workspaceControlActionDomain} from "./workspace-control-action";
import {readWorkspaceEffectReceipt,workspaceControlReceiptMatches,type WorkspaceControlCommand,type WorkspaceControlReceipt} from "../src/domain/workspace-action-effect";
import {mergeWorkspaceEffectReceipt} from "./postgres-workspace-effects";
import type {WorkspaceViewAction,WorkspaceViewContext} from "../src/domain/workspace-view-context";
import type {RuntimeActionContext} from "./runtime-action-domain";
import {resolveRuntimeAction} from "./runtime-action-admission";

const revision="b".repeat(64),action={kind:"set-control",layerId:"forest",controlId:"time",valueId:"2023-07-16",publicationRevision:revision} as const;
const view:WorkspaceViewContext={version:1,surface:"earth",activeLayer:{id:"forest",title:"森林嵌入",status:"ready",controls:[
 {id:"time",label:"森林时相",ordered:true,current:{id:"2023-07-15",label:"2023-07-15"},
  options:[{id:"2023-07-15",label:"2023-07-15"},{id:"2023-07-16",label:"2023-07-16"}],publication:{kind:"forest-frames",revision,total:2}}
]}};
const opId="02cadf0e-43f1-4b10-a51d-918d3904bc81",stepId="a31bc4ab-b188-47ce-98b2-ee0caf401954";
const context={operationId:opId,stepId,actionId:stepId,conversationId:opId,accessHash:revision,pageHash:revision,originRunId:opId,turnId:stepId,
 confirmed:true,frozen:{researchRevision:0},body:{query:"切换到 2023-07-16",context:{workspaceView:view}}} as RuntimeActionContext;
test("map control binds the original page, explicit option and original publication",async()=>{
 assert.ok(hasMapControlGrant("请切换森林日期到 2023-07-16",action,view));
 assert.ok(hasMapControlGrant("下一帧",action,view));
 for(const query of ["切换到 2023-07-15","请打开收藏","不要切换到 2023-07-16","为什么切换到 2023-07-16？"])
  assert.equal(hasMapControlGrant(query,action,view),false);
 assert.equal(mapControlAllowed(view,{...action,publicationRevision:"a".repeat(64)}),false);
 assert.throws(()=>resolveRuntimeAction({capability:"set_map_control",action:{...action,controlId:"other"}},context));
 const target=resolveRuntimeAction({capability:"set_map_control",action},context);
 assert.equal(target.capability,"set_map_control");
 const domain=workspaceControlActionDomain(),prepared=await domain.prepare({} as never,context,target);
 assert.equal(prepared.wait.kind,"service");
 await assert.rejects(domain.prepare({} as never,{...context,pageHash:undefined},target),/原页面/u);
 const windView:WorkspaceViewContext={version:1,surface:"earth",activeLayer:{id:"gfs-wind",title:"风场",status:"ready",controls:[
  {id:"level",label:"高度",ordered:false,current:{id:"10m",label:"十米"},options:[{id:"10m",label:"十米"},{id:"250hPa",label:"250 hPa"}]}]}};
 const wind:WorkspaceViewAction={kind:"set-control",layerId:"gfs-wind",controlId:"level",valueId:"250hPa"};
 assert.equal(await verifyMapControlPublication(windView,wind,AbortSignal.timeout(100)),true);
 assert.equal(await verifyMapControlPublication(windView,{...wind,valueId:"not-published"},AbortSignal.timeout(100)),false);
});
test("map control receipt distinguishes applied control and actual rendering of the exact revision",()=>{
 const targetRevision="d".repeat(64),command:WorkspaceControlCommand={kind:"workspace-control",expectedView:view,action,targetRevision};
 const start=Date.now(),effect={version:1,kind:command.kind,command,runId:opId,actionId:opId,turnId:stepId,conversationId:opId,effectId:stepId,
  expiresAt:start+10000,status:"waiting"} as const;
 const receipt:WorkspaceControlReceipt={kind:command.kind,state:"applied",observedAt:start+40,targetRevision,
  rendering:{datasetId:"haina:1846764",publicationRevision:revision,valueId:action.valueId,state:"rendered",observedAt:start+20}};
 assert.deepEqual(readWorkspaceEffectReceipt(receipt),receipt);
 assert.deepEqual(mergeWorkspaceEffectReceipt(effect,receipt,start,start+50),receipt);
 assert.equal(workspaceControlReceiptMatches(command,{...receipt,rendering:undefined}),false);
 assert.equal(workspaceControlReceiptMatches(command,{...receipt,rendering:{...receipt.rendering!,valueId:"2023-07-15"}}),false);
 assert.equal(mergeWorkspaceEffectReceipt(effect,{...receipt,targetRevision:revision},start,start+50),undefined);
 assert.equal(mergeWorkspaceEffectReceipt({...effect,receipt},{...receipt,rendering:{...receipt.rendering!,state:"superseded"}},start,start+50),undefined);
 assert.deepEqual(mergeWorkspaceEffectReceipt(effect,{kind:command.kind,state:"not-applied",observedAt:start+40,targetRevision},start,start+50),
  {kind:command.kind,state:"not-applied",observedAt:start+40,targetRevision});
});
