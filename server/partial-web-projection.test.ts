import assert from "node:assert/strict";
import test from "node:test";
import {discoverySourceNames} from "../src/domain/discovery-source-policy";
import type {SearchRun} from "../src/domain/types";
import {requiredDataSearch} from "./data-search";
import {discoveryResultBatch} from "./runtime-result-batch";
import type {RuntimeOperation} from "./runtime-operations";
import {projectManagedDiscoveryWeb,readManagedDiscoveryWeb,workspaceWebResearchDomain} from "./workspace-web-research";

const question="请检索官方资料，说明湿度廓线能分辨多厚的湿层。";
const query={web:"microwave radiometer humidity profile vertical resolution",dataset:"humidity profile"};
const source=discoverySourceNames.web;
const hit={title:"Manual",url:"https://public.example/manual",snippet:"Candidate only"};
const owner={batchId:"batch",taskId:"task",turnId:"turn",conversationId:"thread"};
const run=(found:boolean):SearchRun=>({engine:"Bing",query:query.web,status:"partial",hits:found?[hit]:[],
 diagnostic:{stage:"search",reason:"timeout"}});

for(const found of [true,false])test("incomplete search "+(found?"retains a hit as partial":"cannot certify zero"),async()=>{
 const expected=found?"partial":"failed";
 const result=await requiredDataSearch(question,AbortSignal.timeout(2000),{
  initialPlan:JSON.stringify({questionMode:"preserve",dataQuestion:question,web:[query]}),
  lockedSourcePolicy:{mode:"restricted",sources:["web"]},searchScope:"web",
  plan:async()=>assert.fail("unexpected replan"),stage(){},report(){},web:async()=>[run(found)],
  paper:async()=>assert.fail("paper"),haina:async()=>assert.fail("haina"),
 });
 assert.equal(result.sourceStatus.find(row=>row.source===source)?.status,expected);
 const web=projectManagedDiscoveryWeb(result,true)!;
 assert.equal(web.complete,false);
 assert.equal(web.channels?.[0].status,expected);
 assert.equal(web.searches[0].status,"partial");
 assert.equal(web.searches[0].hits.length,Number(found));
 assert.equal(web.searches[0].diagnostic?.reason,"timeout");
 // Older producers may have recorded success at both levels.
 const stale={...result,issues:[],sourceStatus:[{source,status:"done" as const,count:Number(found),detail:""}]};
 const projected=projectManagedDiscoveryWeb(stale,true)!;
 assert.equal(projected.complete,false);
 assert.equal(projected.channels?.[0].status,expected);
 const batch=discoveryResultBatch(owner,question,stale);
 assert.equal(batch.status,expected);
 assert.deepEqual(batch.itemIds,found?["web:"+hit.url]:[]);
 const saved={...web,complete:true,channels:stale.sourceStatus};
 const op={operationId:"operation",status:"complete",kind:"discover-materials",input:{searchScope:"discovery-managed"},
  result:{webResearch:saved}} as unknown as RuntimeOperation;
 const restored=readManagedDiscoveryWeb(op)!;
 assert.equal(restored.complete,false);
 assert.equal(restored.channels?.[0].status,expected);
 const direct=workspaceWebResearchDomain().receipt({...op,kind:"research-web",input:{webResearch:{proposal:{mode:"search",query:query.web}}}});
 assert.ok(direct?.capability==="research_web");
 assert.equal(direct.result?.complete,false);
 assert.equal(direct.result?.channels?.[0].status,expected);
});

test("only a completed empty web search permits a no-match fallback",async()=>{
 for(const status of ["partial","failed","done"] as const){
  let calls=0;
  await requiredDataSearch(question,AbortSignal.timeout(2000),{
   initialPlan:JSON.stringify({questionMode:"preserve",dataQuestion:question,web:[query],
    paper:{name:"radiometer",facets:[{need:"湿度",queries:["humidity"]}],region:[],scenario:[]}}),
   lockedSourcePolicy:{mode:"restricted",sources:["web","paper"],fallback:"no_match"},
   plan:async()=>assert.fail("unexpected replan"),stage(){},report(){},web:async()=>[{engine:"Bing",query:query.web,status,hits:[]}],
   paper:async()=>{calls++;return {records:[],incomplete:[],tools:[]};},haina:async()=>assert.fail("haina"),
  });
  assert.equal(calls,status==="done"?1:0,status);
 }
});
