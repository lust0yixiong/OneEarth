import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {browsePermit} from "./study-permit";
import {studyRequest} from "./discovery-materials-contract";
const permit=JSON.parse(readFileSync(new URL("./study-scope.json",import.meta.url),"utf8"));
test("a separately bound browse policy stops cross-version or cross-purpose publication",()=>{
 for(const key of ["digest","scopeId","sourceVersion","authorizationRevision","expiresAt"])
  assert.throws(()=>browsePermit({...permit,[key]:"other"}));
 assert.throws(()=>browsePermit({...permit,head:{...permit.head,revision:"other"}}));
});
test("the public discovery projection cannot request another view, caller-defined members or arbitrary scopes",()=>{
 const q={operation:"study-index",view:"question-index",mode:"home",expectedHead:permit.head,key:"",offset:0};
 assert.equal(studyRequest(q),true);
 for(const change of [{mode:"grid"},{mode:"question"},{members:[]},{view:"full"},{key:"%"},{offset:1},{expectedHead:{}},{mode:"all"}])
  assert.equal(studyRequest({...q,...change}),false);
});
