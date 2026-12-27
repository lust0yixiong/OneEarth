import test from 'node:test';
import assert from 'node:assert/strict';
import {routeInput} from './intent';
import {frameForScene} from './turn-frame';
import {validBrowserTurnFrame} from '../domain/turn-context';
import {parallelTerms, parallelSearch} from './parallel-variables';
import {readDiscoveryLocation} from './discovery-session';
import {emptyFilters} from '../domain/grid-input';
import {checkRecordedBatches,serviceEvidence} from './evidence-check';
import type {ResearchRecord} from '../domain/runtime-client';
import type {RuntimeRunOperationInventory} from '../domain/runtime-operation-client';

const id=(n:number)=>n.toString().padStart(8,'0')+'-0000-4000-8000-000000000000';
test('first-turn research questions and keyword searches take distinct routes',()=>{
  const state={adopted:false, references:0, researchActive:false};
  for(const text of ['帮我比较杭州的气温和降水数据','为什么这里的温度不同？','Which dataset fits this problem?','解释 ERA5','请核查数据源'])
    assert.equal(routeInput({...state,text}), 'research',text);
  for(const text of ['ERA5','ERA5 Alaska','杭州 气温 降水','陆别站','10.1000/long-doi-example','台风山竹'])
    assert.equal(routeInput({...state,text}), 'discover',text);
  assert.equal(routeInput({...state,text:'ERA5',mode:'research'}),'research');
  assert.equal(routeInput({...state,text:'请查找杭州',mode:'discover'}),'discover');
  for (const flag of [{adopted:true},{pending:true},{references:1}])
    assert.equal(routeInput({...state,text:'继续',mode:'discover',...flag}),'research');
  assert.equal(routeInput({...state,text:'   ',mode:'research'}),'empty');
});
test('a turn snapshot is a placement hint, never a grant or a dataset',()=>{
  const prior={runId:id(1),turnId:id(2)};
  const frame=frameForScene({chat:true,globe:true,prior});
  assert.ok(validBrowserTurnFrame(frame));
  assert.deepEqual(frame?.related?.map(x=>x.taskId),[id(1)]);
  assert.equal(frame?.presentation?.layout,'both');
  assert.equal(frame?.batch,undefined);
  assert.ok(validBrowserTurnFrame(frameForScene({chat:false,globe:true,reading:'ResourceList'})));
  assert.equal(frameForScene({chat:false,globe:false}),undefined);
});
test('restore reuses only verified navigation fields and no stored credentials',()=>{
  const loc={query:'ERA5',section:'clues',filters:emptyFilters(),page:2,scroll:210,paper:'earthnano:'+'a'.repeat(64)};
  assert.deepEqual(readDiscoveryLocation(JSON.stringify({...loc,secret:'fake'})),loc);
  assert.equal(readDiscoveryLocation(JSON.stringify({...loc,paper:'invalid'}))?.paper,undefined);
  for(const x of ['{',null,JSON.stringify({...loc,section:'forged'}),JSON.stringify({...loc,query:' '})])
    assert.equal(readDiscoveryLocation(x),undefined);
});
test('controlled variable union keeps the location and excludes false broadening',()=>{
  assert.deepEqual(parallelTerms('杭州 气温 降水'),['杭州 气温','杭州 降水']);
  assert.deepEqual(parallelTerms('ERA5 火星'),[]);
  assert.deepEqual(parallelTerms('气温 气温 杭州'),[]);
  assert.deepEqual(parallelTerms('杭州 气温 降水 月度'),['杭州 月度 气温','杭州 月度 降水']);
});
const request={query:'杭州 气温 降水',section:'entities' as const,page:0,limit:24,source:'',type:''};
const reply=(drift:boolean):typeof fetch=>async(_,init)=>{
  const {query}=JSON.parse(String(init?.body));
  const ids=query.endsWith('气温')?['air','both']:['rain','both'];
  return Response.json({rows:ids.map(key=>({key,asset:{id:key,title:key},ids:[key],relatedIds:[]})),
    total:2,page:0,pages:1,counts:{clues:0,entities:2,timely:0},revision:drift&&ids.includes('air')?2:1});
};
test('parallel variable queries deduplicate the same identity and reject revision drift',async()=>{
  const terms=parallelTerms(request.query), signal=new AbortController().signal;
  const answer=await parallelSearch(request,terms,signal,reply(false));
  assert.equal(answer.total,3);
  assert.equal(answer.parallelCounts.length,2);
  assert.deepEqual(answer.rows.map(x=>x.key),['air','both','rain']);
  await assert.rejects(parallelSearch(request,terms,signal,reply(true)),/更新/);
});
test('a saved discovery must bind the current operation, service step, batch and exact items',()=>{
  const runId=id(1), turnId=id(2), conversationId=id(3), operationId=id(4), stepId=id(5);
  const result={batchId:operationId,query:'海纳目录',complete:true,items:[{id:'one',kind:'dataset',source:'海纳',title:'数据'}]};
  const receipt={operationId,stepId,capability:'find_materials',status:'complete',result};
  const record={id:runId,turnId,conversationId,result:{workspaceDiscoveries:[{operationId,...result}],runtimeActionReceipts:[receipt]}} as unknown as ResearchRecord;
  const inventory={runId,conversationId,operations:[{operationId,status:'complete',query:result.query,result}],
    runtimeOperations:[{runId,turnId,conversationId,operationId,accessRunId:runId,kind:'discover-materials',capability:'find_materials',status:'complete',receipt,
      steps:[{kind:'service',stepId,state:'received',receipt:{late:false,payload:{batchId:operationId}}}]}]} as unknown as RuntimeRunOperationInventory;
  assert.equal(serviceEvidence(record).batches[0].current,true);
  assert.deepEqual(checkRecordedBatches(record,inventory),{matched:1,count:1});
  assert.equal(checkRecordedBatches({...record,id:id(6)},inventory).matched,0);
  const changed=structuredClone(inventory);
  changed.runtimeOperations[0].steps[0].receipt!.late=true;
  assert.equal(checkRecordedBatches(record,changed).matched,0);
  const old=structuredClone(record);
  old.result.runtimeActionReceipts=[];
  assert.equal(serviceEvidence(old).batches[0].current,false);
  old.result.workspaceDiscoveries![0].items[0].id='different';
  assert.equal(checkRecordedBatches(old,inventory).matched,0);
});
