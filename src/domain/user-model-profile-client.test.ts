import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {allowsPersonalModelProfiles,chatModelProfileOwner,modelProfileOwner,submitModelProfile} from "./user-model-profile-client";
import {modelProfileAccessHeader,type ModelProfileDraft} from "./user-model-profile";

const owner="a".repeat(64);
const profileId="user-"+"b".repeat(32);
const draft:ModelProfileDraft={protocol:"responses",baseUrl:"https://models.example/v1",label:"Fixture",modelId:"fixture",apiKey:"fixture-key"};

function browser(t:TestContext,origin:string){
 const previousLocation=Object.getOwnPropertyDescriptor(globalThis,"location");
 const previousStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
 Object.defineProperty(globalThis,"location",{configurable:true,value:new URL(origin)});
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>owner}});
 t.after(()=>{
  if(previousLocation)Object.defineProperty(globalThis,"location",previousLocation);else Reflect.deleteProperty(globalThis,"location");
  if(previousStorage)Object.defineProperty(globalThis,"localStorage",previousStorage);else Reflect.deleteProperty(globalThis,"localStorage");
 });
}

test("personal model transport trusts HTTPS and literal loopback HTTP origins",()=>{
 for(const origin of ["https://workbench.example","http://localhost:5474","http://127.0.0.1:5474","http://[::1]:5474"]){
  assert.equal(allowsPersonalModelProfiles(new URL(origin)),true,origin);
 }
 for(const origin of ["http://192.168.1.20:5474","http://workbench.local:5474","http://localhost.example","file:///workbench"]){
  assert.equal(allowsPersonalModelProfiles(new URL(origin)),false,origin);
 }
});

test("insecure LAN sends no profile request, blocks a personal Chat selection, and permits preset selection",async t=>{
 browser(t,"http://192.168.1.20:5474");
 const sent:Headers[]=[];
 t.mock.method(globalThis,"fetch",async (_url:unknown,options:RequestInit)=>{
  sent.push(new Headers(options.headers));
  return Response.json({}, {status:422});
 });
 assert.equal(modelProfileOwner(),undefined);
 await assert.rejects(submitModelProfile("test",draft,"oneearth"),/HTTPS/);
 await assert.rejects(submitModelProfile("save",draft,"oneearth"),/HTTPS/);
 assert.throws(()=>chatModelProfileOwner(profileId),{code:"MODEL_SETTINGS_SECURE_ACCESS"});
 assert.equal(sent.length,0);
 assert.equal(chatModelProfileOwner("deepseek"),undefined);
 assert.equal(chatModelProfileOwner(undefined),undefined);
});

for(const origin of ["https://workbench.example","http://127.0.0.1:5474"]){
 test("trusted origin uses the existing profile credentials for test and Chat "+origin,async t=>{
  browser(t,origin);
  const sent:Array<{url:string;headers:Headers;body:{profile:ModelProfileDraft}}>=[];
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
   sent.push({url,headers:new Headers(options.headers),body:JSON.parse(options.body as string)});
   return url.endsWith("/test")?Response.json({ok:true}):Response.json({profile:{...draft,id:profileId,hasKey:true}});
  });
  await submitModelProfile("test",draft,"oneearth");
  assert.equal((await submitModelProfile("save",draft,"oneearth"))?.id,profileId);
  assert.equal(chatModelProfileOwner(profileId),owner);
  assert.equal(sent.length,2);
  for(const request of sent){
   assert.equal(request.body.profile.apiKey,draft.apiKey);
   assert.equal(request.headers.get(modelProfileAccessHeader),owner);
  }
 });
}
