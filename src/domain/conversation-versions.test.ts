import {test} from "node:test";
import assert from "node:assert/strict";
import {versionIndex} from "./conversation-versions";
import type {Message} from "./types";
const ask=(id:string, revisionOf?:string,continuesFrom?:string)=>({role:"user",id,text:id,revisionOf,continuesFrom} as Message);
const reply=(id:string,replyTo?:string)=>({role:"assistant",id,replyTo} as Message);
const history=[ask("a"),reply("A"),ask("b"),reply("B"),ask("c"),ask("b2","b"),reply("B2"),reply("C","c"),ask("d"),reply("D")];
const ids=(rows:Message[])=>rows.map(m=>m.id).join(" ");
test("switching versions restores independent continuations, including late answers",()=>{
  const index=versionIndex(history);
  assert.equal(ids(index.path(index.end("b"))),"a A b B c C");
  assert.equal(ids(index.path(index.end())),"a A b2 B2 d D");
  assert.equal(ids(index.before("b2")),"a A");
  assert.equal(ids(index.before("a")),"");
});
test("a new turn after a switch survives reload and nested revisions",()=>{
  const index=versionIndex([...history,ask("e",undefined,"c"),reply("E"),ask("b3","b2"),reply("B3")]);
  assert.equal(ids(index.path(index.end("b"))),"a A b B c C e E");
  assert.equal(ids(index.path(index.end("b2"))),"a A b2 B2 d D");
  assert.equal(ids(index.path(index.end())),"a A b3 B3");
  assert.equal(ids(index.families.get("b")!),"b b2 b3");
});
test("legacy records and pruned parents stay readable",()=>{
  const old=[ask("a","removed"),ask("b"),{...reply("A"),context:"原问题 · a · 全球"},reply("B")];
  assert.equal(ids(versionIndex(old).before("b")),"a A");
});
