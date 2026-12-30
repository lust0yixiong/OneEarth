import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {readStudyValue,writeStudyValue} from "./study-storage";
import {consumeDraft,restoreDraft,snapshotDraft,storeDraft,type ComposerState} from "./composer";

function storage(){
  const entries=new Map<string,string>();
  return {
    entries,full:false,locked:false,
    getItem:(key:string)=>entries.get(key)??null,
    setItem(key:string,value:string){
      if(this.full)throw new Error("storage full");
      entries.set(key,value);
    },
    removeItem(key:string){
      if(this.locked)throw new Error("cannot remove");
      entries.delete(key);
    },
  };
}

function fixture(t:TestContext){
  const tab=storage(),local=storage();
  for(const [name,value] of [["sessionStorage",tab],["localStorage",local]] as const){
    const before=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{
      if(before)Object.defineProperty(globalThis,name,before);
      else Reflect.deleteProperty(globalThis,name);
    });
  }
  const conversation=randomUUID(),key="v21/draft/"+conversation;
  const draft=(text:string,id:string):ComposerState=>({
    conversation,text,revision:randomUUID(),attachments:[{instance:randomUUID(),locator:{kind:"dataset",id}}],
  });
  const first=draft("初稿","first"),edited=draft("追加新问题","second");
  const stored=(value:ComposerState,year:string)=>JSON.stringify({
    ...storeDraft(value),time:{from:"",until:"",year,source:"manual"},
  });
  const oldValue=stored(first,"2000"),newValue=stored(edited,"2025");
  assert(writeStudyValue(key,oldValue));
  return {tab,local,first,edited,key,conversation,oldValue,newValue};
}

test("a full tab cannot shadow a durable edit after reload or a delayed receipt",t=>{
  const {tab,local,first,edited,key,conversation,newValue}=fixture(t);
  const receipt=snapshotDraft(first,randomUUID(),true,first.attachments);
  tab.entries.set("untouched","other");
  tab.full=true;
  assert(writeStudyValue(key,newValue));
  const saved=JSON.parse(readStudyValue(key)!);
  const restored=restoreDraft(conversation,saved);
  assert.deepEqual(restored,edited);
  assert.equal(saved.time.year,"2025");
  assert.deepEqual(consumeDraft(restored,receipt,receipt.operation),edited);
  assert.equal(local.getItem(key),newValue);
  assert.equal(tab.getItem("untouched"),"other");
});

test("failed saves and tab-only edits keep the last recoverable draft",t=>{
  const {tab,local,key,oldValue,newValue}=fixture(t);
  tab.full=true;
  assert.equal(writeStudyValue(key,newValue,false),false);
  assert.equal(local.getItem(key),oldValue);
  local.full=true;
  assert.equal(writeStudyValue(key,newValue),false);
  assert.equal(readStudyValue(key),oldValue);
  local.full=false;tab.locked=true;
  assert.equal(writeStudyValue(key,newValue),false);
  assert.equal(local.getItem(key),newValue);
  assert.equal(tab.getItem(key),oldValue);
});

test("healthy tab edits remain private when another tab changes the shared copy",t=>{
  const {tab,local,key,oldValue,newValue}=fixture(t);
  local.setItem(key,newValue);
  assert.equal(readStudyValue(key),oldValue);
  local.full=true;
  assert.equal(writeStudyValue(key,newValue),false);
  assert.equal(tab.getItem(key),newValue);
  assert.equal(readStudyValue(key),newValue);
});
