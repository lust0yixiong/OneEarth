import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {assertAgUiConfirmationPublication} from "./ag-ui-confirmation-publication";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {DiscoveryResponse} from "../src/domain/types";
import {bindAgUiResume,type AgUiResumeStore} from "./ag-ui-interrupt";
import {createClarificationPrompt} from "../src/domain/clarification";
import {AgUiInputError} from "./ag-ui-input";

for(const kind of ["forest","c40"] as const)test("confirmation reads actual "+kind+" publication before claiming an unchanged browser card",async t=>{
 let changed=false,unavailable=false;const reads:Array<{condition:string|undefined;status:number}>=[];
 const manifest=()=>kind==="forest"?{version:1,datasetId:"haina:1846764",frames:[{date:"2020-01-01"},{date:"2020-02-01"}],...(changed?{updated:true}:{})}:
  {version:1,datasetId:"haina:1846639",cities:[{id:"city-a",name:"甲城"},{id:"city-b",name:"乙城"}],...(changed?{updated:true}:{})};
 const bytes=()=>Buffer.from(JSON.stringify(manifest()));const revision=()=>createHash("sha256").update(bytes()).digest("hex");
 const oldRevision=revision();
 const server=http.createServer((req,res)=>{
  assert.equal(req.url,kind==="forest"?"/visualizations/haina/1846764/manifest.json":"/visualizations/haina/1846639/manifest.json");
  const tag='"'+revision()+'"',condition=req.headers["if-none-match"] as string|undefined;
  const status=unavailable?503:condition===tag?304:200;reads.push({condition,status});res.statusCode=status;res.setHeader("etag",tag);res.end(status===200?bytes():undefined);
 });server.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const before=process.env.ONEEARTH_SPATIAL_URL;process.env.ONEEARTH_SPATIAL_URL="http://127.0.0.1:"+address.port;
 t.after(async()=>{if(before===undefined)delete process.env.ONEEARTH_SPATIAL_URL;else process.env.ONEEARTH_SPATIAL_URL=before;await new Promise<void>(resolve=>server.close(()=>resolve()));});
 const controlId=kind==="forest"?"time":"city",current=kind==="forest"?"2020-01-01":"city-a",target=kind==="forest"?"2020-02-01":"city-b";
 const body:RuntimeTurnInput={query:"先确认再选择",conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",model:"fixture"},context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"},workspaceView:{version:1,surface:"earth",activeLayer:{id:kind,title:"原发布",status:"ready",controls:[{id:controlId,label:"原控件",current:{id:current,label:current},options:[{id:current,label:current},{id:target,label:target}],ordered:true,publication:{kind:kind==="forest"?"forest-frames":"c40-cities",revision:oldRevision,total:2}}]}}}};
 const result:DiscoveryResponse={message:"确认原目标",workspacePending:{question:"确认？",proposedAction:{kind:"set-control",layerId:kind,controlId,valueId:target,publicationRevision:oldRevision},proposalOrigin:{layerId:kind,controlId,valueId:current}}};
 const untouched=structuredClone(body);
 const parentId=randomUUID(),prompt=createClarificationPrompt("confirmation","确认原目标？")!;
 const card={id:parentId,status:"pending" as const,prompt};
 const tasks={get:async()=>({id:parentId,body:JSON.stringify(body),status:"complete"}),terminal:async()=>({result}),chat:{agUiInterrupt:async()=>card,agUiPending:async()=>card}} as unknown as AgUiResumeStore;
 const child={...body,previousTaskId:parentId,turnId:randomUUID(),query:"确认执行"};
 await bindAgUiResume(tasks,child,{interruptId:parentId,status:"resolved",payload:{optionId:"approve"}});
 reads.length=0;
 await assertAgUiConfirmationPublication(body,result,AbortSignal.timeout(5000));
 await assertAgUiConfirmationPublication(body,result,AbortSignal.timeout(5000));assert.deepEqual(reads.map(read=>read.status),[304,304]);
 changed=true;
 await assert.rejects(assertAgUiConfirmationPublication(body,result,AbortSignal.timeout(5000)),error=>error instanceof AgUiInputError&&error.status===409&&error.code==="WORKSPACE_CONFIRMATION_TARGET_CONFLICT");
 await assert.rejects(bindAgUiResume(tasks,child,{interruptId:parentId,status:"resolved",payload:{optionId:"approve"}}),error=>error instanceof AgUiInputError&&error.status===409);
 await assert.rejects(bindAgUiResume(tasks,{...child,query:"按原方案执行"},{interruptId:parentId,status:"resolved",payload:{text:"按原方案执行"}}),error=>error instanceof AgUiInputError&&error.status===409&&error.code==="WORKSPACE_CONFIRMATION_TARGET_CONFLICT");
 const afterStale=reads.length;
 await bindAgUiResume(tasks,{...child,query:"不执行"},{interruptId:parentId,status:"resolved",payload:{optionId:"decline"}});
 await bindAgUiResume(tasks,child,{interruptId:parentId,status:"cancelled"});
 assert.equal(reads.length,afterStale,"decline and explicit abandonment never read or invoke the business service");
 assert.equal(reads.at(-1)?.status,200);assert.notEqual(revision(),oldRevision);assert.deepEqual(body,untouched,"browser view remains identical while authority changes");
 unavailable=true;await assert.rejects(assertAgUiConfirmationPublication(body,result,AbortSignal.timeout(5000)),AgUiInputError);
});
