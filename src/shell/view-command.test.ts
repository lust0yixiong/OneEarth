import {test} from "node:test";
import assert from "node:assert/strict";
import {currentRowScopes} from "./view-command";

test("only the focused canvas may supply implicit rows, even when it has no selection",()=>{
  const selection={taskId:"original",table:0,rows:[2,3,4]};
  let reads=0;
  const rowScopes=new Map<string,()=>typeof selection|null>([
    ["left",()=>{reads++;return selection;}],["right",()=>null]
  ]);
  assert.deepEqual(currentRowScopes({layout:"both",active:"right",rowScopes}),[null]);
  assert.deepEqual(currentRowScopes({layout:"canvas",active:"other",rowScopes}),[]);
  for(const layout of ["chat","both","canvas"] as const){
    assert.deepEqual(currentRowScopes({layout,active:"left",previewOpen:true,rowScopes}),[]);
  }
  assert.equal(reads,0);
  assert.deepEqual(currentRowScopes({layout:"both",active:"left",rowScopes}),[selection]);
  assert.equal(reads,1);
  assert.deepEqual(currentRowScopes({layout:"chat",active:"right",rowScopes}),[selection,null]);
});
