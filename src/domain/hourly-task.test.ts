import {test} from "node:test";
import assert from "node:assert/strict";
import {emptyHourlyTask,hourlyTask} from "./hourly-task";
import {initialSelection,shanghai,validHourlySelection,type HourlySelection} from "./hourly-selection";
import {hourlyResult,frames} from "./hourly-rain";

const manual:HourlySelection={...initialSelection,method:"manual",hour:15,hours:[3,15,21]};
const start=hourlyTask(emptyHourlyTask,{type:"set",selection:manual});
const choose=hourlyTask(start,{type:"choose",location:shanghai});
const pending=choose.pending!;
test("cancel preserves original selection, old decisions do not apply to a different request",()=>{
  assert.ok(pending);
  assert.equal(choose.selection,manual);
  const cancelled=hourlyTask(choose,{type:"decide",pending,choice:null});
  assert.equal(cancelled.selection,manual);
  const later=hourlyTask(cancelled,{type:"choose",location:shanghai});
  assert.equal(hourlyTask(later,{type:"decide",pending,choice:"keep"}),later);
  assert.equal(hourlyTask(choose,{type:"play"}),choose);
});
test("keep exact manual hours or rerank the new ERA5 cell using unrounded rainfall",()=>{
  for(const choice of ["keep","rank"] as const){
    const selection=hourlyTask(choose,{type:"decide",pending,choice}).selection!;
    assert.ok(validHourlySelection(selection));
    const expected=choice==="keep"?manual.hours:
      frames.map((_,i)=>i).sort((a,b)=>frames[b][shanghai]-frames[a][shanghai]).slice(0,3).sort((a,b)=>a-b);
    const result=hourlyResult(selection);
    assert.equal(selection.cell,shanghai);
    assert.deepEqual(result.selected,expected);
    assert.equal(result.sum,expected.reduce((sum,i)=>sum+frames[i][shanghai],0).toFixed(2));
  }
});
test("clock does not change selected hours, stale ticks after pause or switching table are ignored",()=>{
  const playing=hourlyTask(start,{type:"play"});
  const advanced=hourlyTask(playing,{type:"tick"});
  assert.equal(advanced.selection?.hour,16);
  assert.deepEqual(advanced.selection?.hours,[3,15,21]);
  for(const stopped of [
    hourlyTask(advanced,{type:"table",visible:true}),hourlyTask(advanced,{type:"pause"}),
    hourlyTask(advanced,{type:"set",selection:null}),hourlyTask(advanced,{type:"choose",location:shanghai})
  ]){
    assert.equal(stopped.playing,false);
    assert.equal(hourlyTask(stopped,{type:"tick"}),stopped);
  }
});
test("top, threshold, day and empty manual switch directly, invalid cells rejected",()=>{
  for(const method of ["top","threshold","day","manual"] as const){
    const state=hourlyTask(emptyHourlyTask,{type:"set",selection:{...initialSelection,method}});
    const next=hourlyTask(state,{type:"choose",location:shanghai});
    assert.equal(next.pending,undefined);
    assert.equal(next.selection?.method,method);
    assert.equal(next.selection?.cell,shanghai);
    assert.equal(hourlyTask(next,{type:"choose",location:2205}),next);
  }
});
