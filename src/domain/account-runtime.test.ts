import assert from "node:assert/strict";
import test from "node:test";
import {accountPrefix, boundFetch, parseSession, scopedStorage} from "./account-runtime";
import {workspaceHeader} from "./account-session";
import {modelProfileAccessHeader} from "./user-model-profile";

const origin = "http://127.0.0.1";
test("only explicit disabled sessions enter legacy mode; incomplete identities fail closed",()=>{
  for(const payload of [null,{}, {enabled:false},{enabled:"false",principal:null},
    {enabled:true,principal:{accountId:"A",workspaceId:""}},{enabled:false,principal:{accountId:"A",workspaceId:"w"}}])
    assert.throws(()=>parseSession(payload));
  assert.equal(parseSession({enabled:false,principal:null}).enabled,false);
  assert.equal(parseSession({enabled:true,principal:null}).principal,null);
});

test("enumeration, removal and clear stay inside the exact account and workspace",()=>{
  const items=new Map([["list","legacy"]]);
  const storage:Storage={
    get length(){return items.size;},key:i=>[...items.keys()][i]??null,
    getItem:k=>items.get(k)??null,setItem:(k,v)=>{items.set(k,v);},removeItem:k=>{items.delete(k);},clear:()=>items.clear(),
  };
  const view=(accountId:string,workspaceId:string)=>scopedStorage(storage,accountPrefix({accountId,workspaceId}));
  const a=view("A","w"),b=view("B","w"),c=view("A","w2");
  a.setItem("list","first"); b.setItem("list","second"); c.setItem("list","third");
  assert.deepEqual([a.length,a.key(0),a.key(1)],[1,"list",null]);
  b.clear(); c.removeItem("list");
  assert.equal(a.getItem("list"),"first");
  assert.equal(b.length+c.length,0);
  assert.equal(scopedStorage(storage,"").getItem("list"),"legacy");
});

test("API binding preserves model ownership, range and original abort; external URLs receive no workspace",async()=>{
  const life=new AbortController(), user=new AbortController();
  const sent:RequestInit[]=[];
  const run=boundFetch(async (_,options)=>{sent.push(options!);return Response.json({});},origin,"A",life.signal,()=>{});
  await run(new Request(origin+"/api/runtime/model-profiles/test",{headers:{[modelProfileAccessHeader]:"synthetic",[workspaceHeader]:"B"}}));
  await run("/api/source-preview/files/demo.pdf",{headers:{Range:"bytes=0-99"},signal:user.signal});
  await run("https://elsewhere.invalid/api/public",{});
  assert.equal(new Headers(sent[0].headers).get(modelProfileAccessHeader),"synthetic");
  assert.equal(new Headers(sent[0].headers).get(workspaceHeader),"A");
  assert.equal(new Headers(sent[1].headers).get("Range"),"bytes=0-99");
  assert.equal(new Headers(sent[1].headers).get(workspaceHeader),"A");
  assert.equal(new Headers(sent[2].headers).has(workspaceHeader),false);
  user.abort();
  assert.equal(sent[1].signal?.aborted,true);
  assert.equal(sent[0].signal?.aborted,false);
  life.abort();
  assert.equal(sent[0].signal?.aborted,true);
});

test("a delayed transport cannot deliver after logout even if it ignores abort",async()=>{
  const life=new AbortController();
  let release!:()=>void;
  const delay=new Promise<void>(resolve=>{release=resolve;});
  const run=boundFetch(async()=>{await delay;return Response.json({from:"A"});},origin,"A",life.signal,()=>{});
  const pending=run("/api/tasks/demo");
  life.abort(); release();
  await assert.rejects(pending,{name:"AbortError"});
  await assert.rejects(run("/api/tasks/demo"),{name:"AbortError"});
});

test("focus refresh waits for session confirmation and sends nothing after revocation",async()=>{
  const life=new AbortController();
  let release!:()=>void,calls=0;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const run=boundFetch(async()=>{calls++;return Response.json({});},origin,"A",life.signal,()=>{},()=>pending);
  const request=run("/api/workspaces/demo/research-state");
  assert.equal(calls,0);
  life.abort();release();
  await assert.rejects(request,{name:"AbortError"});
  assert.equal(calls,0);
});
