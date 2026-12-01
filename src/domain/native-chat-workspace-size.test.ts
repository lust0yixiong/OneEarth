import assert from "node:assert/strict";
import test from "node:test";
import {fitNativeChatWorkspaceContext} from "./native-chat-request-size";

const make=(candidateIds:string[],workspaceCollection:unknown)=>JSON.stringify({runId:"original-run",
 forwardedProps:{oneearth:{submission:{context:{candidateIds,workspaceCollection,attachedScope:[{kind:"dataset",id:"origin"}]},
  workspacePage:{token:"original-page"}}}}});
test("ordinary Chat omits oversized passive candidate hints and preserves explicit input",()=>{
 const original=make(["record"],undefined);
 assert.equal(fitNativeChatWorkspaceContext(original).body,original);
 const raw=make(Array.from({length:33000},(_,index)=>"record:"+index),undefined);
 const prepared=fitNativeChatWorkspaceContext(raw),compact=JSON.parse(prepared.body);
 assert.equal(prepared.largeCollection,undefined);
 assert.equal(compact.runId,"original-run");
 assert.deepEqual(compact.forwardedProps.oneearth.submission.context.candidateIds,[]);
 assert.deepEqual(compact.forwardedProps.oneearth.submission.context.attachedScope,[{kind:"dataset",id:"origin"}]);
 assert.equal(compact.forwardedProps.oneearth.submission.workspacePage.token,"original-page");
});
test("any oversized prepared collection is carried by an original snapshot reference",()=>{
 const raw=make(["record"],{revision:"a".repeat(64),items:"大".repeat(100000)});
 const prepared=fitNativeChatWorkspaceContext(raw);
 assert.deepEqual(prepared.largeCollection,JSON.parse(raw).forwardedProps.oneearth.submission.context.workspaceCollection);
 assert.deepEqual(JSON.parse(prepared.body).forwardedProps.oneearth.submission.context.workspaceCollectionReference,{revision:"a".repeat(64)});
 assert.equal(JSON.parse(prepared.body).forwardedProps.oneearth.submission.context.workspaceCollection,undefined);
});
