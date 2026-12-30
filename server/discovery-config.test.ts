import assert from "node:assert/strict";
import test from "node:test";
import {requiredDataSearch} from "./data-search";
import {DiscoveryModelFailure} from "./discovery-model-failure";
import {ModelHttpResponseRejected,ModelRequestNotSent} from "./model-request-delivery";
import {executorDiagnostic} from "./executor-failure";
import {discoveryConfiguration} from "./discovery-config";
import {discoveryInput,sameModel} from "./discovery-input";

const model={executor:"claude",model:"glm-5.4",provider:"native",modelServiceId:"zhipu"} as const;
const environment={ONEEARTH_CLAUDE_GLM_DEFAULT:"true",ONEEARTH_DISCOVERY_CHAT_MODEL:JSON.stringify(model),
  ONEEARTH_CLAUDE_BINARY:"fixture-only-path",ZHIPU_API_KEY:"fixture-only-key",ONEEARTH_DEEPSEEK_FETCH:"true"};
const old={executor:"codex",provider:"deepseek",model:"deepseek-flash"} as const;

test("only the pinned Claude GLM service may plan under the GLM deployment flag",()=>{
 const configuration=discoveryConfiguration(environment);
 assert.deepEqual(configuration,{kind:"configured",model,tools:{search:false,fetch:true}});
 for(const override of [{ZHIPU_API_KEY:" "},{ONEEARTH_CLAUDE_BINARY:""},{ONEEARTH_DISCOVERY_CHAT_MODEL:undefined},
   {ONEEARTH_CLAUDE_GLM_DEFAULT:"false"},
   ...[old,{...model,model:"other"},{...model,executor:"codex"},{...model,provider:undefined},
     {...model,modelServiceId:undefined},{...model,modelServiceId:"other"},{...model,adapterId:"custom"},
     {...model,endpoint:"https://fixture-only-path"},{...model,apiKey:"fixture-only-key"}]
     .map(v=>({ONEEARTH_DISCOVERY_CHAT_MODEL:JSON.stringify(v)}))]){
  const invalid=discoveryConfiguration({...environment,DEEPSEEK_API_KEY:"fixture-only-key",...override});
  assert.equal(invalid.kind,"invalid");
  assert.doesNotMatch(JSON.stringify(invalid),/fixture-only/);
 }
 assert.equal(sameModel(model,{...model}),true);
 assert.equal(sameModel(model,{...model,modelServiceId:"other"}),false);
 assert.equal(sameModel(model,{...model,adapterId:"other"}),false);
});

test("A2A discovery retains deployment identity and source tools cannot be enlarged by a caller",async()=>{
 const prepare=discoveryInput({get:async()=>undefined,terminal:async()=>undefined},discoveryConfiguration(environment),
    {hasJob:async()=>false,progress:async()=>undefined});
 const business={query:"青藏高原东南缘 GNSS 形变速率",history:[],references:[],currentDatasets:[],
   scope:{filters:{need:-1,type:"",source:"",place:"",period:null,depth:null,maxDem:null},selection:null,caseId:null,citation:null},
   deepseekTools:{search:true,fetch:true}};
 const request=await prepare.a2a(business);
 assert.deepEqual(request.body?.config,model);
 assert.deepEqual(request.body?.deepseekTools,{search:false,fetch:true});
 assert.doesNotMatch(JSON.stringify(request),/fixture-only/);
 assert.ok((await prepare.a2a({...business,config:old})).issue);
});

test("GLM rate limits are not treated as malformed plans or permission to widen source scope",async()=>{
 const diagnostic=executorDiagnostic({exitCode:null,signal:null,elapsedMs:200,stdout:"",stderr:"fixture-only-key"});
 const failure=new DiscoveryModelFailure(new ModelHttpResponseRejected(429,diagnostic));
 assert.equal(failure.reason,"rate_limit");
 assert.match(failure.message,/HTTP 429/);
 assert.doesNotMatch(failure.message,/fixture-only/);
 const topic="GRACE terrestrial water storage";
 let calls=0,repairs=0,otherChannels=0;
 const result=await requiredDataSearch(topic,new AbortController().signal,{
   searchScope:"web",lockedSourcePolicy:null,stage(){},report(){},
   webKeywords:async()=>{calls++;throw failure;},
   plan:async()=>{repairs++;throw Error("no repair");},
   paper:async()=>{otherChannels++;throw Error("not allowed");},
   haina:async()=>{otherChannels++;throw Error("not allowed");},web:async()=>[]
 });
 assert.equal(calls,1);
 assert.equal(repairs,0);
 assert.equal(otherChannels,0);
 assert.ok(result.issues.includes(failure.message));
 assert.doesNotMatch(JSON.stringify(result),/fixture-only-key/);
});

test("a continuation never fabricates a plan when discovery GLM was not dispatched",async()=>{
 const failure=new DiscoveryModelFailure(new ModelRequestNotSent("configuration","claude-config"));
 assert.match(failure.message,/未发送/);
 assert.doesNotMatch(new DiscoveryModelFailure(new Error("fixture-only-key")).message,/fixture-only/);
 let calls=0;
 await assert.rejects(requiredDataSearch("青藏高原东南缘 GNSS",new AbortController().signal,{
   lockQuestion:true,stage(){},report(){},
   plan:async()=>{calls++;throw failure;},
   paper:async()=>assert.fail(),haina:async()=>assert.fail(),web:async()=>assert.fail()
 }),/GLM-5.4/);
 assert.equal(calls,1);
});
