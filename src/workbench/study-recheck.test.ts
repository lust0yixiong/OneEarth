import assert from "node:assert/strict";
import test from "node:test";
import {nextStudyPosition as step} from "./use-study-position";

function captured(offset:number) {
  const cursor=step(undefined,"conversation","original",false,true).cursor;
  return {...cursor,recheck:{last:"original",offset}};
}

test("a history recheck holds the current reading position through empty and partial panels exactly once",()=>{
  for(const offset of [0,910,Number.MAX_SAFE_INTEGER]){
    const pending=step(captured(offset),"conversation",undefined,false,false);
    assert.equal(pending.target,undefined);
    const waiting=step(pending.cursor,"conversation","original",false,false);
    assert.equal(waiting.target,undefined);
    const restored=step(waiting.cursor,"conversation","original",false,true);
    assert.equal(restored.target,offset);
    assert.equal(restored.cursor.recheck,undefined);
    assert.equal(step(restored.cursor,"conversation","original",false,true).target,undefined);
  }
});

test("the reader regains control during a recheck, including when the panel has no answers yet",()=>{
  const empty=step(captured(720),"conversation",undefined,false,false).cursor;
  const manual=step({...empty,manual:true},"conversation","original",false,false);
  assert.equal(manual.cursor.recheck,undefined);
  assert.equal(step(manual.cursor,"conversation","original",false,true).target,undefined);
});

test("a recheck never transfers its saved offset across a different tail, a send or a workspace switch",()=>{
  for (const [key,last,sending] of [["conversation","other",false],["conversation","original",true],["elsewhere","original",false]] as const){
    const empty=step(captured(920),"conversation",undefined,false,false).cursor;
    const changed=step(empty,key,last,sending,false);
    assert.equal(changed.cursor.recheck,undefined);
    const ready=step(changed.cursor,key,last,sending,true,{last:"original",offset:125});
    assert.notEqual(ready.target,920);
    if(key==="elsewhere")assert.equal(ready.target,125);
    assert.notEqual(step(ready.cursor,"conversation","original",false,true).target,920);
  }
});
