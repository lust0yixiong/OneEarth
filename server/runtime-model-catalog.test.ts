import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {acceptsRuntimeModel,createRuntimeModelCatalog,loadRuntimeModelCatalog,runtimeModelEndpoint} from "./runtime-model-catalog";
import {userModelProfiles} from "./user-model-profiles";

test("the independent directory reads multiple models and keeps credentials out of revisions",t=>{
 const directory=mkdtempSync(join(tmpdir(),"oe-model-catalog-"));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const file=join(directory,"catalog.json");
 const models=[{id:"one",capabilities:["tool-calling","structured-text"]},{id:"two",capabilities:["tool-calling"]}];
 const service={id:"local-responses",label:"Local Responses",protocol:"responses",endpoint:"http://127.0.0.1:18080/v1",credentialEnv:"TEST_MODEL_TOKEN",models};
 const write=(candidate=service)=>writeFileSync(file,JSON.stringify({version:1,services:[candidate]}));
 const env={ONEEARTH_MODEL_CATALOG_FILE:file,TEST_MODEL_TOKEN:"test-secret"};
 write();
 const registry=loadRuntimeModelCatalog(env);
 assert.equal(registry.models.length,3);
 const first=registry.get(service.id,"one")!;
 assert.equal(first.token,"test-secret");
 assert.equal(runtimeModelEndpoint(first).pathname,"/v1/responses");
 assert.equal(loadRuntimeModelCatalog({...env,TEST_MODEL_TOKEN:"rotated"}).get(service.id,"one")!.revision,first.revision);
 assert.ok(acceptsRuntimeModel({protocol:"responses",capability:"structured-text"},first));
 assert.ok(!acceptsRuntimeModel({protocol:"messages",capability:"tool-calling"},first));
 assert.ok(!acceptsRuntimeModel({protocol:"responses",capability:"structured-text"},registry.get(service.id,"two")!));
 write({...service,endpoint:"http://127.0.0.1:18081/v1"});
 assert.notEqual(loadRuntimeModelCatalog(env).get(service.id,"one")!.revision,first.revision);
 for(const candidate of [{...service,endpoint:"http://10.0.0.1:18080"}, {...service,endpoint:"http://127.0.0.1:18080/v1?key=unsafe"}, {...service,models:[models[0],models[0]]}]){
  write(candidate);
  assert.throws(()=>loadRuntimeModelCatalog(env));
 }
 write({...service,endpoint:"https://api.openai.com/v1"});
 assert.throws(()=>loadRuntimeModelCatalog(env));
 assert.ok(loadRuntimeModelCatalog({...env,ONEEARTH_MODEL_ALLOW_OFFICIAL_HTTPS:"true"}).get(service.id,"one"));
});

test("the earlier pinned CLI model configuration is imported at the catalog boundary",()=>{
 const catalog=loadRuntimeModelCatalog({
  ONEEARTH_NATIVE_CODEX_ENDPOINT:"http://127.0.0.1:18080/v1",
  ONEEARTH_NATIVE_CODEX_TOKEN:"legacy-codex-fixture",
  ONEEARTH_NATIVE_CLAUDE_ENDPOINT:"https://api.anthropic.com",
  ONEEARTH_NATIVE_ENABLE_OFFICIAL_HTTPS:"true",
 });
 assert.equal(catalog.get("openai","gpt-5.4")?.protocol,"responses");
 assert.equal(catalog.get("openai","gpt-5.4")?.token,"legacy-codex-fixture");
 assert.equal(catalog.get("anthropic","claude-sonnet-4-6")?.protocol,"messages");
 assert.equal(catalog.get("anthropic","claude-sonnet-4-6")?.token,undefined);
});
test("saved loopback profiles lose dispatch authority when their exact configured endpoint is removed",t=>{
 const directory=mkdtempSync(join(tmpdir(),"oe-model-revoke-"));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const profiles=userModelProfiles(directory),owner="a".repeat(64);
 const saved=profiles.save({label:"fixture",baseUrl:"http://127.0.0.1:18080/v1",modelId:"one",protocol:"responses",apiKey:"fixture-key"},owner,true);
 const configured=loadRuntimeModelCatalog({ONEEARTH_NATIVE_CODEX_ENDPOINT:"http://127.0.0.1:18080/v1"}).models;
 assert.ok(createRuntimeModelCatalog(configured,profiles).get(saved.id,"one"));
 assert.equal(createRuntimeModelCatalog([],profiles).get(saved.id,"one"),undefined);
 assert.equal(createRuntimeModelCatalog(configured.map(model=>({...model,endpoint:"http://127.0.0.1:18081/v1"})),profiles).get(saved.id,"one"),undefined);
 assert.equal(createRuntimeModelCatalog(configured.map(model=>({...model,protocol:"messages"})),profiles).get(saved.id,"one"),undefined);
 assert.ok(profiles.authorize(saved.id,owner),"the owner can still read/edit its existing profile");
});
