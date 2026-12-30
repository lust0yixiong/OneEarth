import test from "node:test";
import assert from "node:assert/strict";
import {spatialModelProfile} from "./spatial-model";
const cfg={executor:"claude",model:"glm-5.4",provider:"native",modelServiceId:"zhipu"};
const env={ONEEARTH_CLAUDE_GLM_DEFAULT:"true",ZHIPU_API_KEY:"test-only",ONEEARTH_SPATIAL_CHAT_MODEL:JSON.stringify(cfg)};
test("spatial semantics uses the pinned deployment profile only",()=>{
 assert.equal(spatialModelProfile({},()=>true),undefined);
 assert.deepEqual(spatialModelProfile(env,()=>true),{...cfg,effort:"xhigh",configured:true});
 assert.equal(spatialModelProfile(env,()=>false)?.configured,false);
 for(const bad of [{ZHIPU_API_KEY:""},{ONEEARTH_SPATIAL_CHAT_MODEL:JSON.stringify({...cfg,model:"other"})},
  {ONEEARTH_SPATIAL_CHAT_MODEL:"invalid"},{ONEEARTH_SPATIAL_CHAT_MODEL:JSON.stringify({...cfg,endpoint:"other"})}])
   assert.equal(spatialModelProfile({...env,...bad},()=>true)?.configured,false);
});
