import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {AgUiInputError,readAgUiInput} from "./ag-ui-input";

const runId="10000000-0000-4000-8000-000000000001";
const threadId="20000000-0000-4000-8000-000000000002";
const turnId="30000000-0000-4000-8000-000000000003";
const parent="40000000-0000-4000-8000-000000000004";
const token="a0".repeat(32);
const query="请解释经度";
const context={camera:{reason:"browser"}};
const body={context,conversationId:threadId,history:[],query,turnId};
const proof={version:"0",token};
const pair={identityVersion:2,advanceProof:proof};
function request(fields:Record<string,unknown>={}){
 return {runId,threadId,protocolVersion:"1.0",messages:[{id:turnId,role:"user",content:query}],
  state:{},tools:[],context:[],forwardedProps:{oneearth:{version:1,submission:{context,...fields}}}};
}
const sha=(v:string)=>createHash("sha256").update(v).digest("hex");
function invalid(input:unknown){
 assert.throws(()=>readAgUiInput(input),(error:unknown)=>
  error instanceof AgUiInputError&&error.status===400&&!error.message.includes(token));
}

test("legacy plain, page-bound and resume identities retain their exact canonical bytes",()=>{
 const plain=readAgUiInput(request());
 assert(!Object.hasOwn(plain,"advanceProof"));
 assert.equal(plain.fingerprint,sha(JSON.stringify(body)));
 const page="b".repeat(64);
 assert.equal(readAgUiInput(request({workspacePage:{token:page}})).fingerprint,
  sha(JSON.stringify({body,pageHash:sha(page)})));
 const resume={interruptId:parent,status:"resolved",payload:{text:"继续"}};
 assert.equal(readAgUiInput({...request({previousTaskId:parent}),resume:[resume]}).fingerprint,
  sha(JSON.stringify({body:{context,conversationId:threadId,history:[],previousTaskId:parent,query,turnId},
    resume:{interruptId:parent,payload:{text:"继续"},status:"resolved"}})));
});

test("v2 fingerprint binds the exact proof and old identity, without forwarding proof to the turn",()=>{
 const decoded=readAgUiInput(request(pair));
 assert.deepEqual(decoded.advanceProof,proof);
 assert.deepEqual(decoded.body,body);
 assert.equal(decoded.fingerprint,sha(JSON.stringify({advanceProof:{token,version:"0"},identity:body,identityVersion:2})));
 assert.equal(readAgUiInput(request({advanceProof:{token,version:"0"},identityVersion:2})).fingerprint,decoded.fingerprint);
 assert.notEqual(readAgUiInput(request()).fingerprint,decoded.fingerprint);
 for(const change of [{advanceProof:{...proof,version:"1"}},{advanceProof:{...proof,token:"f".repeat(64)}},
   {previousTaskId:parent},{workspacePage:{token:"b".repeat(64)}}]){
  assert.notEqual(readAgUiInput(request({...pair,...change})).fingerprint,decoded.fingerprint);
 }
 const page="b".repeat(64);
 const bound=readAgUiInput(request({...pair,workspacePage:{token:page}}));
 assert.equal(bound.fingerprint,sha(JSON.stringify({advanceProof:{token,version:"0"},identity:{body,pageHash:sha(page)},identityVersion:2})));
 assert.deepEqual(bound.body,body);
});

test("advance versions are canonical decimal strings and never coerced to numbers",()=>{
 const versions=["0","1","9007199254740992","9007199254740993","9".repeat(19)];
 const fingerprints=new Set(versions.map(version=>{
  const decoded=readAgUiInput(request({identityVersion:2,advanceProof:{version,token}}));
  assert.equal(decoded.advanceProof?.version,version);
  return decoded.fingerprint;
 }));
 assert.equal(fingerprints.size,versions.length);
 for(const version of [0,1,null,undefined,true,{},[],"","00","01","-1","+1","1.0","1e2"," 1","1 ","1\n","１","1".repeat(20)])
  invalid(request({identityVersion:2,advanceProof:{version,token}}));
});

test("proof and version are required together and reject extensions, malformed tokens and wrong layers",()=>{
 for(const fields of [{identityVersion:2},{advanceProof:proof},{identityVersion:undefined},{advanceProof:undefined},
   {...pair,unknown:true},{...pair,advanceProof:{...proof,unknown:true}}])invalid(request(fields));
 for(const identityVersion of [undefined,null,0,1,3,"2",true,[],{}])invalid(request({identityVersion,advanceProof:proof}));
 for(const advanceProof of [undefined,null,{},[],token,{version:"0"},{token}])invalid(request({identityVersion:2,advanceProof}));
 for(const bad of [null,undefined,1,true,{},[],"",token.slice(1),token+"0",token.toUpperCase(),token+"\n","g".repeat(64)])
  invalid(request({identityVersion:2,advanceProof:{version:"0",token:bad}}));
 const wire=request();
 invalid({...wire,...pair});
 invalid({...wire,forwardedProps:{...wire.forwardedProps,...pair}});
 invalid({...wire,forwardedProps:{oneearth:{...wire.forwardedProps.oneearth,...pair}}});
 invalid({...request(pair),identityVersion:1});
});

test("neither cancelled nor resolved resume can carry a fresh advance proof",()=>{
 for(const status of ["cancelled","resolved"]){
  const resume=[{interruptId:parent,status,...(status==="resolved"?{payload:{text:"继续"}}:{})}];
  assert.doesNotThrow(()=>readAgUiInput({...request({previousTaskId:parent}),resume}));
  invalid({...request({previousTaskId:parent,...pair}),resume});
 }
});
