// Policy and geometry only. Browser event delivery needs a real scrolling panel.
import assert from "node:assert/strict";
import test from "node:test";
import {nextStudyPosition as step, readingKey, verticalTrack} from "./use-study-position";

test("manual reading during preparation belongs to the send, not the previous run",()=>{
  const old=step(undefined,"a","first",false,true).cursor;
  const preparing=step(old,"a","first",true,true);
  assert.equal(preparing.target,undefined);
  const inserted=step({...preparing.cursor,manual:true},"a","second",true,true);
  assert.equal(inserted.target,undefined);
  assert.equal(step(inserted.cursor,"a","second",false,true).target,undefined);
  const waiting=step(inserted.cursor,"a","second",false,false);
  assert.equal(step(waiting.cursor,"a","rebound",false,true).target,undefined);
});

test("one explicit submission can place one reply; completion and rollback do not jump",()=>{
  const old=step(undefined,"a","first",false,true).cursor;
  const preparing=step(old,"a","first",true,true);
  const inserted=step(preparing.cursor,"a","second",true,true);
  assert.equal(inserted.target,"latest");
  assert.equal(step(inserted.cursor,"a","second",false,true,{last:"second",offset:980}).target,undefined);
  assert.equal(step(inserted.cursor,"a","third",true,true).target,undefined);
  assert.equal(step(inserted.cursor,"a","first",false,true).target,undefined);
  assert.equal(step(preparing.cursor,"a","first",false,true).target,undefined);
});

test("fresh mount restores only matching positions; a different conversation never inherits intent",()=>{
  const pending=step(undefined,"a",undefined,false,false).cursor;
  for(const offset of [0,128,Number.MAX_SAFE_INTEGER]){
    const saved={last:"first",offset};
    assert.equal(step(pending,"a","first",false,true,saved).target,offset);
    assert.equal(step({...pending,manual:true},"a","first",false,true,saved).target,undefined);
    assert.equal(step({...pending,manual:true},"b","first",false,true,saved).target,offset);
    assert.equal(step(pending,"a","second",false,true,saved).target,"latest");
  }
});

test("space and navigation keys yield to editing, composition, shortcuts and cancelled defaults",()=>{
  const base={key:" ",altKey:false,metaKey:false,ctrlKey:false,defaultPrevented:false,isComposing:false};
  for(const key of [" ","Spacebar","PageDown","PageUp","ArrowDown","ArrowUp","Home","End"]){
    assert.equal(readingKey({...base,key},false),true);
    assert.equal(readingKey({...base,key},true),false);
  }
  for(const delta of [{key:"Enter"},{defaultPrevented:true},{isComposing:true},{ctrlKey:true},{altKey:true},{metaKey:true}])
    assert.equal(readingKey({...base,...delta},false),false);
});

test("vertical scrollbar hit excludes content, borders, horizontal track and non-overflow",()=>{
  const panel={offsetWidth:202,clientLeft:1,clientTop:1,clientWidth:185,clientHeight:100,scrollHeight:500};
  assert(verticalTrack(panel,186,40,1,1));
  assert(verticalTrack({...panel,clientLeft:16},8,40,1,1));
  assert(!verticalTrack(panel,185,40,1,1));
  assert(!verticalTrack(panel,201,40,1,1));
  assert(!verticalTrack(panel,190,101,1,1));
  assert(!verticalTrack({...panel,scrollHeight:100},190,40,1,1));
  assert(!verticalTrack({...panel,clientWidth:200},195,40,1,1));
});

test("an instant response can finish in the render that introduces its new run",()=>{
  const old=step(undefined,"a","first",false,true).cursor;
  const prep=step(old,"a","first",true,true).cursor;
  assert.equal(step(prep,"a","second",false,true).target,"latest");
  assert.equal(step({...prep,manual:true},"a","second",false,true).target,undefined);
  const refused=step(prep,"a","first",false,true);
  assert.equal(refused.target,undefined);
  assert.equal(step(refused.cursor,"a","unrelated",false,true).target,undefined);
});
