import {isolatedHaina} from "./haina-unit.fixture";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {PaperEvidenceCard} from "../components/PaperEvidenceCard";
import test from "node:test";
import assert from "node:assert/strict";
import {answerSourceRows,citationDetails,evidenceGroups,linkedPapers,messageCitationDetails,savedDatasetDocument,sourcesFor} from "./answer-sources";
import {savedDiscoveryCatalogueDocument} from "./answer-discovery-source";
import {assets} from "./datasets";
import {paperRecords} from "./paper-record";
import type {AnswerReference,AnswerReferenceFact,DatasetMetadataFact,Message} from "./types";

test("a URL-less saved literature index enters the drawer without changing citations",()=>{
  const operationId="11111111-1111-4111-8111-111111111111",batchId="22222222-2222-4222-8222-222222222222";
  const item={kind:"paper",id:"earthnano:"+"8".repeat(64),title:"A saved literature index",source:"EarthNano",
    catalogue:{level:"literature-index",studyVariables:"Canopy height"}} as const;
  const changed={...item,catalogue:{...item.catalogue,studyVariables:"Forest cover"}};
  const dataset={...item,kind:"dataset",id:"earthnano:"+"9".repeat(64),
    catalogue:{level:"catalogue-metadata"}} as const;
  const linked={...item,id:"earthnano:"+"7".repeat(64),url:"https://example.org/article"};
  const haina={kind:"web",title:"Numbered data source",url:"https://example.org/data"} as const;
  const message={answerNotes:{references:[haina],sources:[]},workspaceDiscoveries:[
    {operationId,batchId,items:[item],complete:true,query:"Original research"},
    {operationId:batchId,batchId:operationId,items:[changed,dataset,linked],complete:true,query:"Updated search"},
    {operationId,batchId:operationId,items:[item],complete:true,query:"Repeated search"},
  ]} as unknown as Message;
  const rows=answerSourceRows(message,sourcesFor(message).refs);
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0],{reference:haina,number:1});
  assert.equal(rows[1].number,undefined);
  assert.equal(rows[1].catalogue?.batch.operationId,operationId);
  assert.equal(messageCitationDetails(rows[1].reference,message,undefined,rows[1].catalogue).type,"paper");
  const saved=savedDiscoveryCatalogueDocument(rows[1].catalogue!);
  assert.equal(saved.url,undefined);
  assert.ok(saved.tabs[0].rows?.some(row=>row[1]==="Canopy height"));
  assert.equal(rows[2].catalogue?.batch.operationId,batchId);
  assert.equal(rows[2].catalogue?.item.catalogue.studyVariables,"Forest cover");
  assert.deepEqual(message.answerNotes?.references,[haina]);
});

test("source tabs keep publisher catalogues apart from Haina data and paper evidence",async t=>{
  const {assets,load}=await isolatedHaina(t);
  const {evidenceGroups}=await load<typeof import("./answer-sources")>("./answer-sources.ts");
  const local=assets.find(a=>a.origins.includes("haina"))!;
  const refs:AnswerReference[]=[
    {kind:"asset",id:"Q05-1",title:"OISST",source:"NOAA NCEI"},
    {kind:"asset",id:local.id,title:local.title,source:local.source},
    {kind:"asset",id:"earthnano:"+"a".repeat(64),title:"Argo",source:"EarthNano"},
    {kind:"web",title:"Documentation",url:"https://example.org"},
    {kind:"asset",id:"unknown",title:"Older saved source",source:"Catalogue"},
  ];
  const groups=evidenceGroups(refs);
  assert.deepEqual(groups.local,[refs[1]]);
  assert.deepEqual(groups.papers,[refs[2]]);
  assert.deepEqual(groups.network,[refs[0],refs[3],refs[4]]);
});

test("public catalogue entries are not assertion evidence merely because they link to papers",()=>{
  const ids=["Q20-1","Q19-2/pangaea:891368","Q14-4","glacier-2"];
  const refs:AnswerReference[]=ids.map(id=>({
    kind:"asset",id,title:assets.find(a=>a.id===id)!.title,source:"公开发布 / 归档",
  }));
  const grouped=evidenceGroups(refs);
  assert.deepEqual(grouped.papers,[]);
  assert.deepEqual(grouped.local,[]);
  assert.deepEqual(grouped.network,refs);
  assert.match(assets.find(a=>a.id==="Q20-1")!.paperSource!.title,/Frontal ablation/);
});

test("Haina data with a paper link belongs only to the local source group",async t=>{
  const {assets,load}=await isolatedHaina(t);
  const {evidenceGroups}=await load<typeof import("./answer-sources")>("./answer-sources.ts");
  const local=assets.find(a=>a.origins.includes("haina"))!;
  const prior=local.paperSource;
  try{
    local.paperSource={title:"A paper using this local dataset"};
    const ref:AnswerReference={kind:"asset",id:local.id,title:local.title,source:local.source};
    const grouped=evidenceGroups([ref]);
    assert.deepEqual(grouped.local,[ref]);
    assert.deepEqual(grouped.papers,[]);
    assert.deepEqual(grouped.network,[]);
  }finally{local.paperSource=prior;}
});


test("Haina paper links list multiple papers without duplicating a legacy link",async t=>{
  const {assets,load}=await isolatedHaina(t);
  const {evidenceGroups,linkedPapers}=await load<typeof import("./answer-sources")>("./answer-sources.ts");
  const {PaperEvidenceCard}=await load<typeof import("../components/PaperEvidenceCard")>("../components/PaperEvidenceCard.tsx");
  const local=assets.find(a=>a.origins.includes("haina"))!;
  const prior=local.paperSources,legacy=local.paperSource;
  try{
    const first={title:"First paper",url:"https://example.org/paper1"};
    local.paperSource=first;
    local.paperSources=[first,{title:"Second paper",url:"https://example.org/paper2"}];
    assert.equal(linkedPapers(local).length,2);
    const ref:AnswerReference={kind:"asset",id:local.id,title:local.title,source:local.source};
    assert.deepEqual(evidenceGroups([ref]).papers,[]);
    assert.deepEqual(evidenceGroups([ref]).local,[ref]);
    const html=renderToStaticMarkup(createElement(PaperEvidenceCard,{reference:ref}));
    assert.match(html,/<details class="oe-paper"><summary>/);
    assert.match(html,/First paper/);assert.match(html,/Second paper/);
    assert.equal((html.match(/class="oe-paper-study"/g)||[]).length,2);
    assert.ok(!html.includes("海纳目录元数据"),"dataset metadata cannot stand in for paper evidence");

  }finally{local.paperSources=prior;local.paperSource=legacy;}
});


test("current and archived assertion evidence start collapsed",()=>{
  const reference={kind:"asset",id:"earthnano:"+"a".repeat(64),title:"Assertion source",source:"文献资料"} as const;
  for(const deferCurrentEvidence of [false,true]){
    const html=renderToStaticMarkup(createElement(PaperEvidenceCard,{reference,deferCurrentEvidence}));
    assert.match(html,/<details class="oe-paper"><summary>/);
    assert.match(html,/Assertion source/);
  }
});

test("a grid catalogue citation does not advertise excerpts bundled with its exact record",()=>{
  const ref={kind:"asset",id:"earthnano:"+"6".repeat(64),title:"A saved catalogue record",source:"文献资料"} as const;
  paperRecords.set(ref.id,{id:ref.id,dsKey:"fixture:catalogue-only",papers:1,paperTitle:"Paper",studyContext:"",points:[],
    need:{name:"Record",type:"资料",product:ref.title,status:"已保存",source:ref.source,detail:"",
      tabs:[{kind:"text",label:"原文 · 方法",quote:"A quotation from a different reading step."}]}});
  try{
    assert.equal(citationDetails(ref).evidence,"原文摘录");
    const scoped=citationDetails({...ref,evidenceLevel:"catalogue-record"});
    assert.equal(scoped.type,"paper");
    assert.equal(scoped.evidence,"所附网格内可定位的已保存目录条目");
  }finally{paperRecords.delete(ref.id);}
});


test("saved dataset previews keep their published revision, exact citation batch and publisher entry",()=>{
  const dataset:DatasetMetadataFact={id:"D",title:"Archived title",source:"Publisher",publishedVersion:"r2",origin:"published-local",
    evidenceLevel:"catalogue-record",contentDigest:"saved-content",description:"Survey catalogue",
    limitation:"Catalogue only",metadata:{url:"https://example.org/catalogue"},boundBatches:["previous","current"]};
  const quoted:AnswerReferenceFact={sourceRunId:"run2",sourceTurnId:"turn2",number:1,citationNumber:1,
    reference:{kind:"asset",id:"D",title:dataset.title,source:dataset.source},batch:{batchId:"current"}};
  const doc=savedDatasetDocument(dataset,quoted);
  assert.equal(doc.version,"r2");
  assert.equal(doc.url,"https://example.org/catalogue");
  assert.deepEqual(doc.tabs[0].rows?.filter(row=>String(row[0]).includes("批次")),[["资料批次","current"]]);
  assert.equal(doc.tabs[0].rows?.some(row=>row.includes("saved-content")),true);
  assert.equal(savedDatasetDocument({...dataset,metadata:{url:"javascript:alert(1)"}}).url,undefined);
});
