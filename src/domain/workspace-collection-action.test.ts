import test from "node:test";
import {spawnSync} from "node:child_process";
import {nativeWorkspaceTool} from "./native-workspace-tool";
import {projectWorkspaceView} from "./workspace-view-projection";
import {browserTurnFrame} from "./browser-turn-frame";
import type {PaperRecord} from "./paper-record";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {workspaceCollectionIdentity,workspaceCollectionRevision,readWorkspaceCollectionTarget,readWorkspaceCollectionProposal,readWorkspaceCollectionSnapshot,resolveWorkspaceCollectionTarget,type WorkspaceCollectionSnapshot} from "./workspace-collection-action";
import {buildWorkspaceCollectionSnapshot,matchesWorkspaceCollectionTarget,saveWorkspaceCollectionTarget,saveChatResearchList,chatCandidateBatch,chatCandidateItems,availableChatOperations,chatCandidateKey} from "./chat-workspace-operations";
import {emptyFilters} from "./spatial";
import {assetById,assetIdentity,registerHaina,registerPapers} from "./datasets";
import {createResearchList,listKey,parseResearchList} from "./research-list";
import type {State} from "./store";
import type {CandidateSet} from "./types";

function fixture(){
 const batch:CandidateSet={title:"PRIVATE_LIST_TITLE_DO_NOT_PUBLISH",caseId:null,ids:["Q01-0","Q01-1","Q02-2"],filters:emptyFilters(),selection:null,layer:"all",gridSystem:"h3",camera:{center:[105,30],zoom:2,reason:"fixture"}};
 const state={view:"discover",citation:null,evidence:null,inspector:null,origin:null,caseId:null,search:{compare:["Q02-2","Q01-0"]},selection:null,filters:emptyFilters(),gridSystem:"h3",layer:"all",camera:batch.camera,researchRange:null} as unknown as State;
 return {batch,state};
}
function storage(){const rows=new Map<string,string>(),writes:string[]=[];return {rows,writes,api:{getItem:(key:string)=>rows.get(key)??null,setItem:(key:string,value:string)=>{writes.push(key);rows.set(key,value);},removeItem:(key:string)=>rows.delete(key),get length(){return rows.size;},key:(i:number)=>[...rows.keys()][i]??null,clear:()=>rows.clear()} as Storage};}
function seal(value:WorkspaceCollectionSnapshot){const {revision:_,...rest}=value;return {...rest,revision:workspaceCollectionRevision(rest)};}

test("portable opaque revisions agree with standard SHA-256 for canonical Unicode and multi-block values",()=>{
 for(const value of ["abc","",{b:"雪山😀",a:7},["x".repeat(2000),null,3]]){
  const canonical=typeof value==="object"&&!Array.isArray(value)&&value?{a:7,b:"雪山😀"}:value;
  assert.equal(workspaceCollectionRevision(value),createHash("sha256").update(JSON.stringify(canonical)).digest("hex"));
 }
 assert.equal(workspaceCollectionRevision({z:undefined,a:1}),workspaceCollectionRevision({a:1}));
});
test("snapshot freezes original ordered batch, nullable editions and checked set without legacy title or JSON keys",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch);
 assert.deepEqual(snapshot.batch!.items.map(item=>item.id),batch.ids);assert.deepEqual(snapshot.checkedIds,["Q02-2","Q01-0"]);
 assert.equal(snapshot.batch!.items[0].version,"Collection 6.1");assert.ok(!JSON.stringify(snapshot).includes(batch.title));
 assert.ok(!JSON.stringify(snapshot).includes(chatCandidateKey(batch)!));assert.deepEqual(readWorkspaceCollectionSnapshot(snapshot),snapshot);
 const full=structuredClone(batch);full.ids=["Q02-1"];const nullable=buildWorkspaceCollectionSnapshot({...state,search:{...state.search,compare:[]}},full);
 assert.equal(nullable.batch!.items[0].version,null);
 const drop=structuredClone(nullable);delete (drop.batch!.items[0] as any).version;assert.equal(readWorkspaceCollectionSnapshot(seal(drop)),undefined);
 batch.ids.reverse();state.search.compare=[];assert.deepEqual(snapshot.batch!.items.map(item=>item.id),["Q01-0","Q01-1","Q02-2"]);assert.equal(snapshot.checkedIds.length,2);
});
test("proposal carries only an advertised kind and eligible candidate ids; it cannot write a title or arbitrary list",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch);
 const target=resolveWorkspaceCollectionTarget(snapshot,{kind:"compare-candidates",ids:["Q02-2","Q01-0"]})!;
 assert.deepEqual(target.items.map(item=>item.id),["Q01-0","Q02-2"]);assert.equal(target.revision,resolveWorkspaceCollectionTarget(snapshot,{kind:"compare-candidates",ids:["Q01-0","Q02-2"]})!.revision);
 assert.equal(resolveWorkspaceCollectionTarget(snapshot,{kind:"open-candidate",ids:["forged"]}),undefined);
 for(const proposal of [{kind:"save-batch",title:"overwrite",items:[]},{kind:"open-saved",ids:[]},{kind:"compare-candidates",ids:["Q01-0"]},{kind:"open-candidate",ids:["Q01-0","Q01-1"]},{kind:"adopt-research-range"}])assert.equal(readWorkspaceCollectionProposal(proposal),undefined);
});
test("expanded original-page targets reject invalid counts, hidden fields and non-save references",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch),save=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-batch"})!;
 assert.deepEqual(readWorkspaceCollectionTarget(save),save);
 for(const invalid of [{...save,items:[]},{...save,title:"model write authority"},{...save,snapshotRevision:"not-digest"},{...save,kind:"open-saved"},{...save,kind:"open-candidate"},{...save,kind:"compare-candidates",items:[save.items[0]]}])assert.equal(readWorkspaceCollectionTarget(invalid),undefined);
});
test("forged saved subsets, duplicate or reordered batch identities and missing revisions are rejected",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch);
 const changed=structuredClone(snapshot);changed.targets.find(target=>target.kind==="save-batch")!.ids.reverse();assert.equal(readWorkspaceCollectionSnapshot(seal(changed)),undefined);
 const checked=structuredClone(snapshot);checked.checkedIds.push("not-in-original");assert.equal(readWorkspaceCollectionSnapshot(seal(checked)),undefined);
 const duplicate=structuredClone(snapshot);duplicate.batch!.items[1]=duplicate.batch!.items[0];assert.equal(readWorkspaceCollectionSnapshot(seal(duplicate)),undefined);
 const missing=structuredClone(snapshot);(missing.targets[0] as any).revision=chatCandidateKey(batch);assert.equal(readWorkspaceCollectionSnapshot(seal(missing)),undefined);
});
test("per-target browser checks preserve unrelated selections but reject changed target order, scope or edition",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch);
 const save=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-batch"})!,checked=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-checked"})!;
 assert.ok(matchesWorkspaceCollectionTarget(state,batch,save));
 const other={...state,search:{...state.search,compare:["Q01-1"]}};assert.ok(matchesWorkspaceCollectionTarget(other,batch,save));assert.equal(matchesWorkspaceCollectionTarget(other,batch,checked),false);
 assert.equal(matchesWorkspaceCollectionTarget(state,{...batch,ids:[...batch.ids].reverse()},save),false);
 assert.equal(matchesWorkspaceCollectionTarget(state,{...batch,filters:{...batch.filters,period:[2020,2020]}},save),false);
 const asset=assetById.get(batch.ids[0])!,old=asset.version;try{asset.version="changed";assert.equal(matchesWorkspaceCollectionTarget(state,batch,save),false);}finally{asset.version=old;}
 assert.ok(availableChatOperations(state,batch).get("save-batch")!.key.includes(batch.title),"legacy key remains unchanged and local");
});
for(const kind of ["save-batch","save-checked","save-current"] as const)test("real legacy "+kind+" effect is read back and original operation id is idempotent",()=>{
 const {state,batch}=fixture();if(kind==="save-current")state.inspector={assetId:"Q01-1",filters:batch.filters,selection:null,parent:batch} as any;
 const target=resolveWorkspaceCollectionTarget(buildWorkspaceCollectionSnapshot(state,batch),{kind})!,local=storage(),operationId=randomUUID();
 const first=saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api),saved=parseResearchList(local.api.getItem(listKey(operationId))!);
 assert.equal(first.listId,operationId);assert.deepEqual(saved.items.map(item=>item.id),target.items.map(item=>item.id));assert.deepEqual(saved.items.map(item=>item.version),first.items.map(item=>item.version));
 const count=local.writes.length;
 const again=saveWorkspaceCollectionTarget(operationId,target,{...state,search:{...state.search,compare:[]}},null,local.api);
 assert.deepEqual(again,first);assert.equal(local.writes.length,count,"already applied fact must not write again after refresh");
 const altered={...target,revision:"a".repeat(64)};assert.throws(()=>saveWorkspaceCollectionTarget(operationId,altered,state,batch,local.api),/不同的保存目标/);
});
test("lost receipt after actual list persistence recovers pending journal without repeating the save",()=>{
 const {state,batch}=fixture(),target=resolveWorkspaceCollectionTarget(buildWorkspaceCollectionSnapshot(state,batch),{kind:"save-batch"})!,local=storage(),operationId=randomUUID();
 const baseSet=local.api.setItem.bind(local.api);let broken=true;
 local.api.setItem=(key,value)=>{if(key.startsWith("oneearth.workspace-collection")&&value.includes('"state":"applied"')&&broken){broken=false;throw Error("lost receipt");}baseSet(key,value);};
 assert.throws(()=>saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api),/lost receipt/);assert.ok(local.api.getItem(listKey(operationId)));
 const listWrites=local.writes.filter(key=>key===listKey(operationId)).length;
 const recovered=saveWorkspaceCollectionTarget(operationId,target,{...state,search:{...state.search,compare:[]}},null,local.api);
 assert.equal(recovered.listId,operationId);assert.equal(local.writes.filter(key=>key===listKey(operationId)).length,listWrites);
});
test("readback detects corrupted editions or cached acknowledgement instead of returning success or overwriting",()=>{
 const {state,batch}=fixture(),target=resolveWorkspaceCollectionTarget(buildWorkspaceCollectionSnapshot(state,batch),{kind:"save-batch"})!,local=storage(),operationId=randomUUID();
 saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api);
 const raw=JSON.parse(local.api.getItem(listKey(operationId))!);raw.items[0].version="forged";local.api.setItem(listKey(operationId),JSON.stringify(raw));
 assert.throws(()=>saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api),/实际保存清单/);
});
test("Haina publication changes invalidate a target while legacy nullable saved edition stays explicit",()=>{
 const {state,batch}=fixture(),record={id:987654321,name:"Haina fixture",description:"metadata",source:"source",provider:"provider",version:"v1",access:"Public",license:"Public",labels:[],card:{tags:[]}};
 registerHaina([record],"2026-12-02T00:00:00Z","fixture",false);
 try{
  const hainaBatch={...batch,ids:["haina:"+record.id]},snapshot=buildWorkspaceCollectionSnapshot({...state,search:{...state.search,compare:[]}},hainaBatch);
  const target=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-batch"})!;assert.equal(target.items[0].version,null);assert.equal(target.items[0].publicationVersion,"v1");
  registerHaina([{...record,version:"v2"}],"2026-12-02T00:00:01Z","fixture",false);
  assert.equal(matchesWorkspaceCollectionTarget(state,hainaBatch,target),false);
 }finally{registerHaina([],"","",true);assetById.delete("haina:"+record.id);}
});


test("wire identity hashes the complete legacy identity without changing portable or pre-existing lists",()=>{
 const {state,batch}=fixture(),snapshot=buildWorkspaceCollectionSnapshot(state,batch),target=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-batch"})!;
 for(const item of target.items){
  const legacy=assetIdentity(assetById.get(item.id)!);
  assert.equal(item.identity,createHash("sha256").update(legacy).digest("hex"));
  assert.equal(item.identity,workspaceCollectionIdentity(legacy));
 }
 const raw=structuredClone(snapshot);raw.batch!.items[0].identity=assetIdentity(assetById.get(batch.ids[0])!);
 assert.equal(readWorkspaceCollectionSnapshot(seal(raw)),undefined,"wire permits only fixed-size digests");
 const local=storage(),operationId=randomUUID(),save=availableChatOperations(state,batch).get("save-batch")!.save!;
 saveChatResearchList(operationId,save,local.api); // Unchanged pre-protocol save: no operation journal.
 const original=local.api.getItem(listKey(operationId))!,before=local.writes.filter(key=>key===listKey(operationId)).length;
 const fact=saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api);
 assert.deepEqual(fact.items,target.items);assert.equal(local.api.getItem(listKey(operationId)),original);
 assert.equal(local.writes.filter(key=>key===listKey(operationId)).length,before);
 for(const item of parseResearchList(original).items)assert.equal(item.identity,assetIdentity(assetById.get(item.id)!));
});

/** Capture the real installed AG-UI serializer, using the same initial user,
 * forwarded props and browser tool as submitNativeChat. No HTTP request escapes. */
async function serializedEnvelope(context:object){
 // A plain-Node child isolates AG-UI's published JS dependencies from the tsx
 // test loader, which otherwise selects fast-json-patch's unshipped TS source.
 const result=spawnSync(process.execPath,["--input-type=module","-e",`
  import {HttpAgent} from "@ag-ui/client";
  import {readFileSync} from "node:fs";
  const {context,tool}=JSON.parse(readFileSync(0,"utf8"));
  const threadId="11111111-1111-4111-8111-111111111111",runId="22222222-2222-4222-8222-222222222222",turnId="33333333-3333-4333-8333-333333333333";
  let captured="";
  const agent=new HttpAgent({url:"http://fixture.invalid/api/ag-ui",threadId,initialMessages:[{id:turnId,role:"user",content:"保存当前整批资料"}],fetch:async(_url,options)=>{
   if(options?.method!=="POST"||typeof options.body!=="string")throw Error("unexpected transport");
   captured=options.body;
   return new Response([{type:"RUN_STARTED",threadId,runId},{type:"RUN_FINISHED",threadId,runId}].map(event=>"data: "+JSON.stringify(event)+"\\n\\n").join(""),{headers:{"Content-Type":"text/event-stream"}});
  }});
  await agent.runAgent({runId,forwardedProps:{oneearth:{version:1,submission:{context,config:{executor:"codex",model:"deepseek-flash",provider:"deepseek"},deepseekTools:{search:false,fetch:false},workspacePage:{token:"fixture-page-token"}}}},abortController:new AbortController(),tools:[tool]});
  if(!captured)throw Error("no POST captured");process.stdout.write(captured);
 `],{input:JSON.stringify({context,tool:nativeWorkspaceTool}),encoding:"utf8",maxBuffer:16*1024*1024});
 assert.equal(result.status,0,result.stderr);assert.ok(result.stdout);
 return {body:JSON.parse(result.stdout),bytes:Buffer.byteLength(result.stdout)};
}
function paperFixtures(count:number):PaperRecord[]{
 return Array.from({length:count},(_,index)=>{
  const key=String(index).padStart(6,"0"),title="Dataset "+key,dsKey="doi:10.9999/workspace-collection-transport-"+key;
  return {id:"earthnano:"+createHash("sha256").update(dsKey).digest("hex"),dsKey,papers:1,paperTitle:"Paper "+key,studyContext:"",points:[],
   need:{name:"Dataset",type:"观测数据",product:title,status:"公开目录",detail:"Controlled catalog metadata",source:"文献资料",url:"https://example.org/dataset/"+key,
    profile:{role:"data",spatial:"nonspatial",coverage:"Catalog only",access:"Public",limitation:"Metadata only"},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Paper "+key,"","","","paper:"+key,dsKey]]}]}};
 });
}
test("real AG-UI envelopes retain every reachable restored item, including more than 1000; oversized saves need explicit non-admission",async()=>{
 const records=paperFixtures(3317);registerPapers(records,false);
 const evidence:Array<Record<string,unknown>>=[];
 for(const count of [30,900,1000,1500,3316,3317]){
  const base=fixture(),ids=records.slice(0,count).map(record=>record.id),batch={...base.batch,title:"Restored original catalog batch",ids};
  // Existing list import has an 8 MiB file boundary, no arbitrary item count.
  const imported=createResearchList(batch),portable=JSON.stringify(imported);
  assert.ok(Buffer.byteLength(portable)<=8*1024*1024);
  const restored=parseResearchList(portable);assert.deepEqual(restored.batch.ids,ids);
  const state={...base.state,inspector:{batch:restored.batch},search:{...base.state.search,compare:[]}} as unknown as State;
  assert.deepEqual(chatCandidateBatch(state)!.ids,ids,"actual inspector batch route keeps all imported items");
  const snapshot=buildWorkspaceCollectionSnapshot(state,chatCandidateBatch(state)),target=resolveWorkspaceCollectionTarget(snapshot,{kind:"save-batch"})!;
  assert.deepEqual(snapshot.batch!.items.map(item=>item.id),ids);assert.deepEqual(target.items.map(item=>item.id),ids);
  const visible=chatCandidateItems(state,batch),workspaceView={...projectWorkspaceView(state),publishedLayerActions:true,operations:[...availableChatOperations(state,batch).keys()],candidateItems:visible};
  const context={caseId:null,filters:batch.filters,gridSystem:batch.gridSystem,layer:batch.layer,selection:null,camera:batch.camera,citation:null,dataView:null,visualization:null,candidateIds:ids,inCandidateScope:true,candidateVersions:{},workspaceView,browserTurnFrame:browserTurnFrame({...state,globeLayers:[],chatOpen:true} as State,undefined,batch,true,"44444444-4444-4444-8444-444444444444")};
  const baseline=await serializedEnvelope(context),wire=await serializedEnvelope({...context,workspaceCollection:snapshot});
  const legacy=structuredClone(snapshot);for(const item of legacy.batch!.items)item.identity=assetIdentity(assetById.get(item.id)!);
  const oldWire=await serializedEnvelope({...context,workspaceCollection:legacy});
  assert.deepEqual(wire.body.forwardedProps.oneearth.submission.context.workspaceCollection.batch.items.map((item:{id:string})=>item.id),ids);
  assert.ok(wire.bytes<oldWire.bytes);if(count<=3316)assert.ok(baseline.bytes<=256*1024,"existing ordinary Chat sample fits its current body boundary");
  if(count===3317)assert.ok(baseline.bytes>256*1024,"the adjacent sample exceeds the original Chat boundary even without collection projection");
  if(count===30)assert.ok(wire.bytes<256*1024);
  if(count===1500)assert.ok(wire.bytes>256*1024,"digesting cannot make an unbounded full batch fit: caller must explicitly withhold collection admission");
  const local=storage(),operationId=randomUUID(),fact=saveWorkspaceCollectionTarget(operationId,target,state,batch,local.api),saved=parseResearchList(local.api.getItem(listKey(operationId))!);
  assert.deepEqual(saved.batch.ids,ids);assert.deepEqual(saved.items.map(item=>item.id),ids);assert.deepEqual(fact.items.map(item=>item.id),ids);
  assert.ok(saved.items.every(item=>item.identity===assetIdentity(assetById.get(item.id)!)),"saved portable list retains full legacy identity");
  // All checked is also legal in the existing UI; no selected member may disappear.
  const checkedState={...state,search:{...state.search,compare:[...ids].reverse()}},checkedSnapshot=buildWorkspaceCollectionSnapshot(checkedState,batch),checkedTarget=resolveWorkspaceCollectionTarget(checkedSnapshot,{kind:"save-checked"})!;
  assert.deepEqual(checkedTarget.items.map(item=>item.id),[...ids].reverse());
  const checkedId=randomUUID(),checkedFact=saveWorkspaceCollectionTarget(checkedId,checkedTarget,checkedState,batch,local.api);
  assert.deepEqual(parseResearchList(local.api.getItem(listKey(checkedId))!).batch.ids,[...ids].reverse());assert.equal(checkedFact.items.length,count);
  const checkedWire=await serializedEnvelope({...context,workspaceCollection:checkedSnapshot});
  evidence.push({count,portableListBytes:Buffer.byteLength(portable),snapshotBytes:Buffer.byteLength(JSON.stringify(snapshot)),legacySnapshotBytes:Buffer.byteLength(JSON.stringify(legacy)),baseEnvelopeBytes:baseline.bytes,hashedEnvelopeBytes:wire.bytes,legacyEnvelopeBytes:oldWire.bytes,allCheckedEnvelopeBytes:checkedWire.bytes,savedItems:saved.items.length,checkedSavedItems:checkedFact.items.length});
 }
 console.info("COLLECTION_TRANSPORT_EVIDENCE="+JSON.stringify(evidence));
});
