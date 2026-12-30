import assert from "node:assert/strict";
import {accountKey} from "./account-runtime";
// Test adapter only. Exercise the real storage functions with serialized,
// copy-on-commit transactions and asynchronous request/completion callbacks.
// No real browser, network, IndexedDB durability or multi-process guarantees.
type Rows=Map<string,unknown>;
type Range={lower:unknown[];upper:unknown[]};
type RequestStub={result?:unknown;error?:Error;onsuccess?:()=>void;onerror?:()=>void};
const key=(v:unknown)=>JSON.stringify(v);
export function memoryIDB(){
  const databases=new Map<string,Rows>();
  const connections=new Set<{onversionchange?:()=>void}>();
  const queue:(()=>void)[]=[];
  let failWrite=false;
  function transaction(name:string,mode:string){
    const writable=mode==="readwrite",requests:(()=>void)[]=[];
    let copy:Rows,finished=false;
    const tx:{
      error?:Error;oncomplete?:()=>void;onabort?:()=>void;onerror?:()=>void;
      abort:()=>void;objectStore:(name:string)=>unknown;
    }={
      abort(){if(finished)throw Error("closed");tx.error??=Error("aborted");},
      objectStore(store){
        // The messages index is empty in these delivery-only tests.
        if(store==="messages")return {index:()=>({getAll:()=>request(()=>[])})};
        assert.equal(store,"workspaces");
        const keys=(range:Range)=>[...copy.keys()].map(s=>JSON.parse(s) as unknown[]).filter(k=>
          Array.isArray(k)&&range.lower.every((x,i)=>x===k[i])&&range.upper.length===range.lower.length+1);
        const write=(value:unknown,id:unknown,add:boolean)=>{
          const v=structuredClone(value);
          return request(()=>{
            assert(writable);
            if(add&&copy.has(key(id)))throw Error("duplicate");
            copy.set(key(id),v);
          });
        };
        return {
          get:(id:unknown)=>request(()=>copy.get(key(id))),
          getAllKeys:(r:Range)=>request(()=>keys(r)),
          getAll:(r:Range)=>request(()=>keys(r).map(k=>copy.get(key(k)))),
          add:(v:unknown,id:unknown)=>write(v,id,true),
          put:(v:unknown,id:unknown)=>write(v,id,false),
          delete:(id:unknown)=>request(()=>{assert(writable);copy.delete(key(id));}),
        };
      },
    };
    function request(read:()=>unknown){
      assert(!finished);
      const req:RequestStub={};
      requests.push(()=>{
        try{req.result=structuredClone(read());req.onsuccess?.();}
        catch(error){tx.error=error as Error;req.error=tx.error;req.onerror?.();tx.onerror?.();}
      });
      return req;
    }
    function pump(){
      if(!tx.error&&requests.length){
        requests.shift()!();
        setImmediate(pump);
        return;
      }
      if(writable&&failWrite){tx.error=Error("quota at commit");failWrite=false;}
      finished=true;
      if(tx.error)tx.onabort?.();
      else{
        if(writable)databases.set(name,copy);
        tx.oncomplete?.();
      }
      queue.shift();
      if(queue.length)setImmediate(queue[0]);
    }
    queue.push(()=>{copy=new Map(databases.get(name));pump();});
    if(queue.length===1)setImmediate(queue[0]);
    return tx;
  }
  const factory={open(name:string){
    if(!databases.has(name))databases.set(name,new Map());
    const db={name,transaction:(_stores:unknown,mode="readonly")=>transaction(name,mode),
      onversionchange:undefined as (()=>void)|undefined,close():void{connections.delete(db);}};
    connections.add(db);
    const req:RequestStub={result:db};
    setImmediate(()=>req.onsuccess?.());
    return req;
  }};
  return {factory,range:{bound:(lower:unknown[],upper:unknown[])=>({lower,upper})},
    failCommit(){failWrite=true;},
    reopen(){for(const db of connections)db.onversionchange?.();},
    rows(){return databases.get(accountKey("oneearth.sessions.v1"))!;}};
}
