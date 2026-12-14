import {test} from "node:test";
import assert from "node:assert/strict";
import {initialPanel,workbenchPanel,type PanelAction} from "./workbench-panel";

const owner={workspaceId:"a",sessionId:"s",objectId:"table-1"};
const initial=initialPanel(owner);
const confirm:PanelAction={type:"context",owner,available:["clarify","rows"],confirmation:"verified-card-1"};
test("a fresh verified confirmation opens once, collapse survives re-render",()=>{
  const pending=workbenchPanel(initial,confirm);
  assert.equal(pending.open,"clarify");
  const folded=workbenchPanel(pending,{type:"close",owner});
  assert.equal(workbenchPanel(folded,confirm).open,null);
  assert.equal(workbenchPanel(folded,{...confirm,confirmation:"verified-card-2"}).open,"clarify");
  assert.equal(workbenchPanel(pending,{type:"context",owner,available:[]}).open,null);
});
test("one panel, secondary return, plus and mobile input are exclusive",()=>{
  const rows=workbenchPanel(initial,{type:"open",owner,panel:"rows"});
  const detail=workbenchPanel(rows,{type:"open",panel:"references",secondary:true,owner});
  assert.equal(workbenchPanel(detail,{type:"back",owner}).open,"rows");
  const plus=workbenchPanel(rows,{type:"open",panel:"add",owner});
  assert.equal(plus.open,"add");
  assert.equal(workbenchPanel(plus,{type:"mobile-input",owner}).open,null);
});
test("same object retains focus, changed owner resets and ignores late actions",()=>{
  const rows=workbenchPanel(initial,{type:"open",owner,panel:"rows"});
  assert.equal(workbenchPanel(rows,{type:"context",owner:{...owner},available:["rows"]}),rows);
  for(const change of [{workspaceId:"b"},{sessionId:"t"},{objectId:"table-2"}]){
    const next=workbenchPanel(rows,{type:"context",owner:{...owner,...change},available:["rows"]});
    assert.equal(next.open,null);
    assert.equal(workbenchPanel(next,{type:"open",owner,panel:"rows"}),next);
  }
});
test("losing verification closes confirmation and prevents a stale return",()=>{
  const pending=workbenchPanel(initial,confirm);
  const revoked={...confirm,confirmation:undefined};
  assert.equal(workbenchPanel(pending,revoked).open,null);
  const rows=workbenchPanel(pending,{type:"open",owner,panel:"rows",secondary:true});
  const next=workbenchPanel(rows,revoked);
  assert.equal(workbenchPanel(next,{type:"back",owner}).open,null);
  assert.equal(workbenchPanel(next,{type:"open",owner,panel:"clarify"}).open,"rows");
});
test("collapse retains the last tool only while available on the same object",()=>{
  const open=workbenchPanel(initial,{type:"open",owner,panel:"stats"});
  const folded=workbenchPanel(open,{type:"close",owner});
  assert.equal(folded.last,"stats");
  assert.equal(workbenchPanel(folded,{type:"open",owner,panel:"add"}).last,"stats");
  assert.equal(workbenchPanel(folded,{type:"context",owner,available:["time"]}).last,undefined);
  assert.equal(workbenchPanel(folded,{type:"context",owner:{...owner,objectId:"other"},available:["stats"]}).last,undefined);
});
test("responsive defaults follow the viewport until the user chooses a tool or folds",()=>{
  const desktop:PanelAction={type:"context",owner,available:["time","stats"],defaultPanel:"time"};
  const compact={...desktop,defaultPanel:undefined};
  const wide=workbenchPanel(initial,desktop);
  assert.equal(wide.open,"time");
  const narrow=workbenchPanel(wide,compact);
  assert.equal(narrow.open,null);
  assert.equal(workbenchPanel(narrow,desktop).open,"time");
  const folded=workbenchPanel(wide,{type:"close",owner});
  assert.equal(workbenchPanel(workbenchPanel(folded,compact),desktop).open,null);
  const stats=workbenchPanel(wide,{type:"open",panel:"stats",owner});
  assert.equal(workbenchPanel(stats,compact).open,"stats");
  assert.equal(workbenchPanel(folded,{...desktop,owner:{...owner,sessionId:"new"}}).open,"time");
});
