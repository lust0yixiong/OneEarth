import {isolatedHaina} from "./haina-unit.fixture";
import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {webDocumentType,referenceCitationType,referenceChannel,citationTypeLabels} from "./citation-types";
import {savedDiscoveryCatalogue,savedDiscoveryCatalogueDocument} from "./answer-discovery-source";
import {citationDetails,messageCitationDetails} from "./answer-sources";
import {assets} from "./datasets";
import {AnswerContent} from "../components/AnswerContent";
import {parseDataCitePage} from "../../server/datacite-search";
import type {AnswerReference,Message,WebHit} from "./types";

test("document metadata identifies publications without turning network papers into assertion-library citations",()=>{
  for(const url of ['https://isprs-archives.copernicus.org/articles/XLVIII-4-W7-2023/11/2023/',
    'https://www.mdpi.com/2072-4292/17/7/1163','https://www.nature.com/articles/s41586-024-01234-5',
    'https://www.frontiersin.org/journals/forests-and-global-change/articles/10.3389/ffgc.2024.1419023/full'])
    {assert.equal(webDocumentType({url}),'paper',url);assert.equal(referenceCitationType({kind:'web',title:'Online paper',url,referenceType:'paper'}),'web');}
  for(const url of ['https://doi.org/10.1234/unknown','https://www.mdpi.com/about','https://www.nature.com/articles/d41586-024-news',
    'https://mdpi.com.evil.example/2072-4292/17/7/1163','https://user:pass@www.mdpi.com/2072-4292/17/7/1163'])
    assert.equal(webDocumentType({url}),'web',url);
  assert.equal(webDocumentType({url:'https://example.org',referenceType:'data'}),'data');
  assert.equal(webDocumentType({url:'https://example.org',referenceType:'constructor' as never}),'web');
  assert.deepEqual(citationTypeLabels,{data:'专区数据',paper:'文献依据',web:'网页来源'});
});

test("assertion datasets are literature evidence, managed Haina entities are local data, and public catalogues are web sources",async t=>{
  const {assets,load}=await isolatedHaina(t);
  const {citationDetails}=await load<typeof import("./answer-sources")>("./answer-sources.ts");
  const ref:AnswerReference={kind:'asset',id:'earthnano:'+'a'.repeat(64),title:'Dataset used in papers',source:'EarthNano'};
  assert.deepEqual(citationDetails({...ref,referenceType:'data'}),{type:'paper',channel:'文献依据',evidence:'文献与数据关联记录'});
  const local=assets.find(a=>a.origins.includes('haina'))!;
  assert.equal(citationDetails({kind:'asset',id:local.id,title:local.title,source:local.source}).type,'data');
  assert.equal(citationDetails({kind:'asset',id:'Q10-4',title:'WRF study',source:'Paper'}).type,'web','an archived paper entry alone is not an assertion-library retrieval');
  assert.equal(citationDetails({kind:'asset',id:'Q10-2',title:'WRF docs',source:'UCAR'}).type,'web');
  assert.equal(citationDetails({kind:'asset',id:'Q05-1',title:'OISST',source:'NOAA'}).type,'web','a catalogue entry is not a local entity');
  assert.equal(citationDetails(ref).nature,undefined,'unknown data nature must not be inferred from a dataset name');
  assert.equal(citationDetails({kind:'asset',id:'constellation:'+'b'.repeat(64),title:'Received observation',source:'Push'}).nature,'观测记录');
});

test("network dataset metadata retains its document kind but groups as web, including legacy saved citations",()=>{
  const hit=parseDataCitePage({data:[{id:'10.1234/record',type:'dois',attributes:{doi:'10.1234/record',titles:[{title:'Recorded dataset'}]}}],meta:{total:1}}).hits[0];
  assert.equal(hit.referenceType,'data');
  const ref:AnswerReference={kind:'web',title:hit.title,url:hit.url};
  assert.deepEqual(citationDetails(ref,{searches:[{engine:'Bing',query:'record',status:'done',hits:[{...hit,referenceType:undefined}]},
    {engine:'DataCite',query:'record',status:'done',hits:[{...hit,referenceType:undefined}]}]}),
    {type:'web',channel:'DataCite',evidence:'数据集 DOI 元数据'});
  assert.equal(citationDetails({...ref,referenceType:'data'},{webSources:JSON.parse(JSON.stringify([hit]))}).type,'web');
  assert.equal(citationDetails(ref).type,'web','a DOI alone cannot identify a dataset');
});

test("inline citations display the three type icons without permanently rendering reference details",async t=>{
  const {assets,load}=await isolatedHaina(t);
  const {AnswerContent}=await load<typeof import("../components/AnswerContent")>("../components/AnswerContent.tsx");
  const local=assets.find(a=>a.holding)!;
  const refs:AnswerReference[]=[{kind:'asset',id:local.id,title:local.title,source:local.source},
    {kind:'asset',id:'earthnano:'+'b'.repeat(64),title:'Assertion record',source:'EarthNano'},
    {kind:'web',title:'A study found online',url:'https://www.mdpi.com/2072-4292/17/7/1163',referenceType:'paper'}];
  const html=renderToStaticMarkup(createElement(AnswerContent,{text:'Data〔1〕 Paper〔2〕 Docs〔3〕',references:refs,inspect(){}}));
  for(const type of ['data','paper','web'])assert.match(html,new RegExp('data-reference-type="'+type+'"'));
  for(const icon of ['database','book-open','globe'])assert.match(html,new RegExp('lucide-'+icon));
  assert.doesNotMatch(html,/role="tooltip"|title="/);
  assert.match(html,/href="https:\/\/www.mdpi.com/);assert.ok(html.includes('data-asset-id="'+local.id+'"'));
});

test('only managed holdings or actually received data establish a local entity; remote file URLs and titles do not',()=>{
 const ref:AnswerReference={kind:'asset',id:'remote',title:'Local dataset.tif',source:'Catalogue',referenceType:'data'};
 const remote={origins:['public'],datasetId:'remote:tiff'};
 assert.equal(referenceChannel(ref,remote),'web');
 assert.equal(referenceChannel(ref,{...remote,datasetId:'paper:10.1234/article'}),'web','a paper identifier is document identity, not acquisition provenance');
 assert.equal(referenceCitationType(ref,{...remote,holding:{channelId:'workspace',channelName:'工作区',access:'workspace'}}),'data');
 assert.equal(referenceChannel(ref,remote,{file:null,measurements:[]}),'web');
 assert.equal(referenceChannel(ref,remote,{file:null,measurements:[{variable:'SST',value:20,unit:'°C'}]}),'local');
 assert.equal(referenceCitationType({kind:'web',title:'Remote GeoTIFF',url:'https://example.org/data.tif',sourceChannel:'local',referenceType:'data'}),'web');
});

test('recorded acquisition survives registry eviction without trusting legacy document-type labels',()=>{
 const ref:AnswerReference={kind:'asset',id:'archived-local',title:'Held data',source:'Archive',sourceChannel:'local'};
 assert.equal(citationDetails(ref).type,'data');
 assert.equal(citationDetails({...ref,sourceChannel:undefined,referenceType:'data'}).type,'web');
 assert.equal(citationDetails({...ref,sourceChannel:'assertion',referenceType:'data'}).type,'paper');
});

test("numbered directory citations do not borrow a saved original excerpt from a different citation",()=>{
 const url="https://example.org/record",ref={kind:"web",title:"Dataset record",url} as const;
 const savedSource:WebHit={title:ref.title,url,snippet:"",stage:"pdf-excerpt",pageExcerpt:"Downloaded method excerpt."};
 const message:Message={
  id:"reply",role:"assistant",time:0,text:"目录〔1〕 原文〔2〕",
  workspaceDiscoveries:[{operationId:"operation",batchId:"batch",query:"dataset",complete:true,items:[
   {id:"dataset",kind:"dataset",title:ref.title,source:"Publisher catalogue",url,catalogue:{level:"catalogue-metadata"}},
  ]}],
  answerNotes:{references:[ref,ref],webSources:[savedSource],sources:[],limitation:"",followUp:"",reviewed:2,elapsedMs:0,executor:"fixture"},
  answerReferenceFacts:[
   {sourceRunId:"run",sourceTurnId:"turn",number:1,citationNumber:1,reference:ref},
   {sourceRunId:"run",sourceTurnId:"turn",number:2,citationNumber:2,reference:ref,savedSource},
  ],
 };
 assert.equal(messageCitationDetails(ref,message,1).evidence,"目录元数据 · 未保存原文摘录");
 assert.equal(messageCitationDetails(ref,message,1).level,"catalogue");
 assert.equal(messageCitationDetails(ref,message,2).evidence,"已读 PDF 原文摘录");
 assert.equal(messageCitationDetails(ref,message,2).level,"saved-read");
 message.answerReferenceFacts![1].savedSource={...savedSource,stage:"page-excerpt",
  manifestIndex:{names:["data.csv"],sourceTotal:1,namesComplete:true,contentsRead:false}};
 assert.equal(messageCitationDetails(ref,message,2).evidence,"已读文件清单 · 文件内容未读");
});

test("archived Haina catalogue links retain their purpose without claiming saved catalogue contents",()=>{
 const message:Message={id:"reply",role:"assistant",time:0,text:"旧记录"};
 const url="https://cn.zero2x.org/data-hub/portal/dataset?id=1825076&lang=zh";
 const ref={kind:"web",title:"人口资料",url} as const;
 assert.equal(messageCitationDetails(ref,message).level,"catalogue");
 assert.equal(messageCitationDetails(ref,message).evidence,"海纳数据目录入口 · 未保存原文摘录");
 assert.equal(messageCitationDetails({...ref,url:url.replace("cn.zero2x.org","cn.zero2x.org.example")},message).level,undefined);
});


test("the original Haina directory record opens in zone data even when the same URL was also found on the web",()=>{
  const operationId="11111111-1111-4111-8111-111111111111";
  const batchId="22222222-2222-4222-8222-222222222222";
  const title="海纳海面温度";
  const url="https://cn.zero2x.org/data-hub/portal/dataset?id=1825331&lang=zh";
  const itemId="haina:1825331";
  const local={kind:"web",title,url,catalogueOrigin:{operationId,batchId,itemId}} as const;
  const online={kind:"web",title,url} as const;
  const references=[local,online];
  const notes={references,webSources:[],sources:[],limitation:"",followUp:"",reviewed:2,elapsedMs:0,executor:"fixture"};
  const message:Message={id:"reply",role:"assistant",time:0,text:"目录〔1〕 网页〔2〕",answerNotes:notes,
    workspaceDiscoveries:[{operationId,batchId,query:title,complete:true,items:[
      {id:itemId,kind:"dataset",title,url,source:"海纳",catalogue:{level:"catalogue-metadata",version:"7",access:"restricted"}},
    ]}],
    answerReferenceFacts:[{sourceRunId:"run",sourceTurnId:"turn",number:2,citationNumber:2,
      reference:online,workspaceWebReceipt:{operationId:"web",stepId:"step"}}]};
  assert.equal(messageCitationDetails(local,message,1).type,"data");
  assert.equal(messageCitationDetails(online,message,2).type,"web");
  assert.equal(savedDiscoveryCatalogue(online,message,2),undefined);
  const sameUrlRead={title,url,snippet:"",stage:"page-excerpt",pageExcerpt:"A separate source was read."} as const;
  const explicit:Message={...message,answerReferenceFacts:undefined,answerNotes:{...notes,webSources:[sameUrlRead]}};
  assert.equal(messageCitationDetails(local,explicit,1).type,"data");
  assert.equal(messageCitationDetails(local,explicit,1).level,"catalogue");
  assert.equal(messageCitationDetails(online,explicit,2).level,"saved-read");
  const webOnlyRef={...online,sourceChannel:"web"} as const;
  const separate:Message={...message,answerReferenceFacts:undefined,answerNotes:{...notes,references:[local,webOnlyRef]}};
  assert.equal(savedDiscoveryCatalogue(webOnlyRef,separate),undefined);
  assert.equal(messageCitationDetails(webOnlyRef,separate,2).type,"web");

  const original=savedDiscoveryCatalogue(local,message,1);
  assert.ok(original);
  const view=savedDiscoveryCatalogueDocument(original);
  assert.equal(view.version,"7");
  assert.deepEqual(view.tabs[0].rows?.slice(0,3),[["条目编号",itemId],["发现操作",operationId],["资料批次",batchId]]);
  assert.deepEqual(view.tabs[0].rows?.find(row=>row[0]==="目录访问标记"),["目录访问标记","受限"]);
  assert.equal(view.url,url);

  const bare:Message={...message,workspaceDiscoveries:undefined,answerReferenceFacts:undefined,answerNotes:{...notes,references:[online]}};
  assert.equal(messageCitationDetails(online,bare,1).type,"web");
  const archive:Message={...bare,workspaceDiscoveries:message.workspaceDiscoveries};
  assert.equal(messageCitationDetails(online,archive,1).type,"data");
  assert.equal(messageCitationDetails({...local,catalogueOrigin:{...local.catalogueOrigin,itemId:"haina:1"}},message).type,"web");
  const duplicate={...message.workspaceDiscoveries![0],operationId:batchId};
  const copies={...archive,workspaceDiscoveries:[...archive.workspaceDiscoveries!,duplicate]};
  assert.equal(savedDiscoveryCatalogue(online,copies,1),undefined);
  assert.equal(savedDiscoveryCatalogue(local,{...message,workspaceDiscoveries:copies.workspaceDiscoveries},1)?.batch.operationId,operationId);
  const conflictingBatch={...message.workspaceDiscoveries![0],operationId:batchId,items:[
    {...message.workspaceDiscoveries![0].items[0],catalogue:{level:"catalogue-metadata" as const,version:"8"}},
  ]};
  assert.equal(savedDiscoveryCatalogue(online,{...archive,workspaceDiscoveries:[...archive.workspaceDiscoveries!,conflictingBatch]},1),undefined);
});
