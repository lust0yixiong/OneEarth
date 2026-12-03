import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {readModelProfileDraft,type ModelProfileDraft} from "../src/domain/user-model-profile";
import {userModelProfiles} from "./user-model-profiles";
import {approvedLanModelBase,configuredProviderRequest,modelConnectionPolicy,modelEndpointFromBase} from "./user-model-transport";
import {acceptsRuntimeModel,loadRuntimeModelCatalog} from "./runtime-model-catalog";

const draft:ModelProfileDraft={label:"独立模型服务",baseUrl:"https://models.example/api/paas/v4",modelId:"glm-user-name",protocol:"chat-completions",apiKey:"fixture-gateway-key"};
test("model service credentials and revisions are bound to the original owner and endpoint",t=>{
 const root=mkdtempSync(join(tmpdir(),"oneearth-model-profile-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const owner="a".repeat(64),other="b".repeat(64),store=userModelProfiles(root);
 const first=store.save(draft,owner,false);
 assert.equal(first.hasKey,true);
 assert.equal(store.authorize(first.id,owner),true);
 assert.equal(store.authorize(first.id,other),false);
 assert.equal(store.authorize(first.id,undefined),false);
 assert.equal(store.credentials({...draft,previousId:first.id,apiKey:undefined},owner),draft.apiKey);
 assert.equal(store.credentials({...draft,baseUrl:"https://another.example/v1",previousId:first.id,apiKey:undefined},owner),undefined);
 assert.throws(()=>store.credentials({...draft,previousId:first.id,apiKey:undefined},other),{code:"MODEL_PROFILE_UNKNOWN"});
 const second=store.save({...draft,modelId:"second-user-model",previousId:first.id,apiKey:undefined},owner,false);
 assert.notEqual(second.id,first.id);
 const catalog=loadRuntimeModelCatalog({},userModelProfiles(root));
 assert.equal(catalog.get(first.id,draft.modelId)?.token,draft.apiKey);
 assert.equal(catalog.get(first.id,second.modelId),undefined);
 const model=catalog.get(second.id,second.modelId)!;
 assert.equal(model.revision,second.id);
 assert.equal(acceptsRuntimeModel({protocol:"responses",capability:"tool-calling"},model),true);
 assert.equal(acceptsRuntimeModel({protocol:"messages",capability:"tool-calling"},model),false);
 const files=join(root,"user-model-profiles");
 for(const name of readdirSync(files))assert.ok(!readFileSync(join(files,name)).includes(draft.apiKey!));
});
test("provider endpoints preserve a custom path and reject unauthorised private connections",()=>{
 const local={...draft,baseUrl:"http://127.0.0.1:8317/v1"};
 assert.equal(modelEndpointFromBase(draft.baseUrl,draft.protocol).href,"https://models.example/api/paas/v4/chat/completions");
 assert.equal(modelEndpointFromBase("https://models.example/anthropic/v1/messages","messages").href,"https://models.example/anthropic/v1/messages");
 assert.equal(modelEndpointFromBase("https://models.example/v1/responses","responses").href,"https://models.example/v1/responses");
 assert.equal(modelConnectionPolicy(draft,draft.apiKey,false),false);
 assert.throws(()=>modelConnectionPolicy(draft,undefined,false),{code:"MODEL_KEY_REQUIRED"});
 assert.throws(()=>modelConnectionPolicy(local,undefined,false),{code:"MODEL_LOCAL_SERVICE_UNAPPROVED"});
 assert.equal(modelConnectionPolicy(local,undefined,true),true);
 for(const baseUrl of ["https://192.168.0.2/v1","https://169.254.169.254/","https://[::ffff:127.0.0.1]/v1"])
  assert.throws(()=>modelConnectionPolicy({...draft,baseUrl},draft.apiKey,false),{code:"MODEL_ADDRESS_BLOCKED"});
 assert.equal(readModelProfileDraft({...draft,baseUrl:"https://key@models.example/v1"}),undefined);
 assert.equal(readModelProfileDraft({...draft,baseUrl:"https://models.example/v1?secret=1"}),undefined);
});

test("personal LAN authorization requires the exact configured base and the selected scheme",t=>{
 const https={...draft,baseUrl:"https://10.15.48.143:8443/v1",lanAccess:"https" as const};
 const http={...draft,baseUrl:"http://10.15.48.143:8080/v1",lanAccess:"http" as const};
 const previous=process.env.ONEEARTH_MODEL_LAN_BASE_URLS;
 t.after(()=>{
  if(previous===undefined)delete process.env.ONEEARTH_MODEL_LAN_BASE_URLS;
  else process.env.ONEEARTH_MODEL_LAN_BASE_URLS=previous;
 });
 process.env.ONEEARTH_MODEL_LAN_BASE_URLS=https.baseUrl+"/,"+http.baseUrl;
 for(const profile of [https,http]){
  assert.equal(readModelProfileDraft(profile)?.lanAccess,profile.lanAccess);
  assert.equal(modelConnectionPolicy(profile,profile.apiKey,false),true);
  assert.throws(()=>modelConnectionPolicy({...profile,baseUrl:profile.baseUrl+"/other"},profile.apiKey,false),{code:"MODEL_LAN_SERVICE_UNAPPROVED"});
 }
 assert.throws(()=>modelConnectionPolicy({...https,lanAccess:undefined},https.apiKey,false),{code:"MODEL_ADDRESS_BLOCKED"});
 assert.throws(()=>modelConnectionPolicy({...http,lanAccess:undefined},http.apiKey,false),{code:"MODEL_URL_SCHEME"});
 assert.throws(()=>modelConnectionPolicy({...https,lanAccess:"http"},https.apiKey,false),{code:"MODEL_LAN_SERVICE_UNAPPROVED"});
 assert.throws(()=>modelConnectionPolicy(https,undefined,false),{code:"MODEL_KEY_REQUIRED"});
 const metadata={baseUrl:"http://169.254.169.254/v1",lanAccess:"http" as const};
 assert.equal(approvedLanModelBase(metadata,metadata.baseUrl),false);
 assert.throws(()=>configuredProviderRequest(new URL(metadata.baseUrl),{},true,true,()=>{}),{code:"MODEL_ADDRESS_BLOCKED"});

 const root=mkdtempSync(join(tmpdir(),"oneearth-lan-model-profile-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const store=userModelProfiles(root),owner="a".repeat(64);
 const profile=store.save(https,owner,true);
 assert.equal(profile.lanAccess,"https");
 assert.equal(userModelProfiles(root).get(profile.id,profile.modelId)?.allowedLocal,true);
 process.env.ONEEARTH_MODEL_LAN_BASE_URLS=http.baseUrl;
 assert.equal(userModelProfiles(root).get(profile.id,profile.modelId),undefined);
});
