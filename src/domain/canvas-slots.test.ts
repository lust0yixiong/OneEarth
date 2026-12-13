import {test} from "node:test";
import assert from "node:assert/strict";
import {emptySlots,placeResult} from "./canvas-slots";
test("pair, pin either slot and refuse replacement of two protected results",()=>{
  let s=placeResult(emptySlots,{type:"open",id:"chart"});
  s=placeResult(s,{type:"pair",id:"table"});
  s=placeResult(s,{type:"pin",id:"table"});
  s=placeResult(s,{type:"open",id:"source"});
  assert.deepEqual(s.items,["source","table"]);
  s=placeResult(s,{type:"pin",id:"source"});
  assert.equal(placeResult(s,{type:"pair",id:"other"}),s);
  s=placeResult(s,{type:"focus",id:"table"});
  assert.deepEqual(s.items,["source","table"]);
  s=placeResult(s,{type:"close",id:"table"});
  assert.deepEqual(s,{items:["source"],fixed:["source"],focus:"source"});
  assert.deepEqual(placeResult(s,{type:"open",id:""}),emptySlots);
});
