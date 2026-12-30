import assert from "node:assert/strict";
import test from "node:test";
import {runSourceRead} from "./discovery-material-operations";
import {sourceReadKind,type SourceReadResult} from "./discovery-materials-contract";
import {runWebTool} from "./runtime-web-tool-adapter";
import type {SearchRun} from "../src/domain/types";
import type {SourceReadLocator} from "../src/domain/source-read-locator";
import {projectWebSearches} from "./research-receipt-projection";
import {matchesDeclaredDocumentRevision,matchesVersionedProductReading,projectResearchEvidence,readResearchEvidenceSelections} from "./research-handoff-evidence";
import {attachResearchEvidence,readCompactResearchHandoff} from "./research-handoff-skill";
import {readAuditedMethodSources,renderAuditedMethod} from "./research-method-audit";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import type {SourceRequest,SourceResponse} from "./source-fetch";

const url="https://example.org/manual-revision-7", title="Synthetic Meter Method", version="7";
const clause="Meter Finch v2 preserves signed exchange when the calibration timestamp is within the declared reporting interval.";
const wrongClause="Revision six reverses signed exchange for that operating window.";
const versionMeta='<meta name="citation_version" content="7">';
const html=(versionHeader:string,outsideHead:string)=>'<html><head><title>'+title+'</title><meta name="citation_title" content="'+title+'">'+
 versionHeader+'</head><body><aside>'+outsideHead+'</aside><main><h1>'+title+'</h1><p>'+clause+'</p><p>Use the meter at the stated incident voltage under the declared wiring diagram. Record the electrical direction, operating window and device revision separately for each measurement. This text is a local synthetic source fixture.</p><h2>Appendix</h2><p>Read the label independently.</p><table><caption>Table 1</caption><tr><td>Sample cells</td></tr></table></main></body></html>';
const noCatalog=async()=>{throw Error("web read must not call the paper catalogue");};

async function readInstalledSource(versionHeader:string,redirected=false,documentSelection=false,locators?:SourceReadLocator[],outsideHead=""){
 const resolvedUrl=redirected?"https://example.org/archive/manual-revision-7":url;
 const sourceRequest:SourceRequest=async (target):Promise<SourceResponse>=>{
  if(redirected&&target.href===url)return {url,status:302,headers:{location:resolvedUrl},bytes:Buffer.alloc(0),truncated:false};
  assert.equal(target.href,resolvedUrl);
  return {url:resolvedUrl,status:200,headers:{"content-type":"text/html"},bytes:Buffer.from(html(versionHeader,outsideHead)),truncated:false};
 };
 const captured=await runSourceRead({kind:sourceReadKind,input:{
  question:"Read the public manual and resolve its declared revision",targets:[{kind:"web",url,title:url,
   ...(locators?{locators}:{})}],
 }},new AbortController().signal,()=>{}, {detail:noCatalog,evidence:noCatalog},false,async target=>{
  assert.equal(target.url,url);
  const result=await runWebTool({kind:"fetch",provider:"原站读取",url,locators:target.locators,hit:{url,title:url,snippet:"",
    version:"lookup-only",sourceRevision:{title:"caller hint",version:"6",resolvedUrl:url,basis:"original-html-metadata"}}},
   new AbortController().signal,{sourceRequest});
  return {...result,engine:"原站读取",requestUrl:result.requestUrl??url,warning:result.warning??""};
 });
 const sourceRead=captured.sourceReadResult as SourceReadResult|undefined;
 assert.ok(sourceRead);
 const {searches}=projectWebSearches(sourceRead.searches);
 assert.equal(searches.length,1);
 assert.match(searches[0].hits[0].pageExcerpt??"",/preserves signed exchange/);
 const input={session:{originRunId:"fixture-run",originTurnId:"fixture-turn"},targets:{},
  receipts:[{operationId:"original-op",stepId:"read-step",capability:"research_web",status:"complete",
   result:{mode:"read",searches}}]} as RuntimeActionPublicInput;
 return {searches,input,...projectResearchEvidence(input,documentSelection)};
}

test("server sentence IDs bind exact redirected text and section; stale, mixed or invented selectors fail",async()=>{
 const {input,records,prompt}=await readInstalledSource(versionMeta,true,true,[{kind:"section",value:title},{kind:"table",value:"1"}]);
 const [{ref,sentences,documentReading}]=prompt;
 const sentence=sentences?.find(s=>s.text===clause);
 assert.ok(sentence);
 assert.ok(sentences?.every(s=>s.locator?.kind==="section"&&!s.text.includes('"cells"')));
 assert.deepEqual(projectResearchEvidence(input,true).prompt[0].sentences,sentences);
 const selection={ref,sentenceId:sentence.sentenceId,use:"核对声明"};
 const select=(row:unknown,index=records)=>readResearchEvidenceSelections([row],index,"",true)[0].use;
 assert.deepEqual(select(selection).witness,{quote:clause,locator:{kind:"section",value:title}});
 assert.deepEqual(select(selection).document,documentReading);
 const reject={code:"EXECUTOR_DECISION_INVALID"};
 for(const change of [{sentenceId:"S000000000000"},{ref:"W2"},{witness:{quote:clause}},{claim:clause},{document:{title,revision:version}}])
  assert.throws(()=>select({...selection,...change}),reject);
 const moved=projectResearchEvidence({...input,session:{...input.session,sessionId:"other"}},true);
 assert.throws(()=>select(selection,moved.records),reject);
 const newer=await readInstalledSource('<meta name="citation_version" content="8">',true,true,[{kind:"section",value:title}]);
 assert.throws(()=>select(selection,newer.records),reject);
 const proof=records.get(ref)?.evidence;
 assert.ok(proof?.kind==="text");
 proof.located[0].excerpt="Changed after selection.";
 assert.throws(()=>select(selection),reject);
});

test("native PDF sentences are page bound and cannot cite extraction notes or another source",async()=>{
 const {input}=await readInstalledSource(versionMeta);
 const pdf="https://example.org/report.pdf";
 const make=(readBy:"platform"|"user",mode:"read"|"search"="read")=>projectResearchEvidence({...input,receipts:[
  ...input.receipts,{capability:"research_web",operationId:"pdf-op",stepId:"pdf-step",status:"complete",
   result:{mode,complete:true,receiptVersion:1,searches:[{kind:"source-read",engine:"PDF 原文",status:"done",query:pdf,requestUrl:pdf,
    hits:[{title:"Report",url:pdf,snippet:"Not a witness.",stage:"pdf-excerpt",readBy,
     pageExcerpt:"[PDF 第 4 页；文本字符 1–"+clause.length+"；局部片段 1] "+clause+"\n[检查范围] Not a quotation."}]}]}}]},true);
 const {prompt,records}=make("platform");
 const entry=prompt.find(r=>r.url===pdf)!;
 assert.equal(entry.sentences?.length,1);
 const sentenceId=entry.sentences![0].sentenceId;
 const pick=(ref:string)=>readResearchEvidenceSelections([{ref,sentenceId,use:"核对"}],records,"",true)[0].use;
 assert.deepEqual(pick(entry.ref).witness,{quote:clause,locator:{kind:"page",value:"4"}});
 assert.equal(pick(entry.ref).document?.revision,null);
 assert.throws(()=>pick(prompt[0].ref),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>readResearchEvidenceSelections([{ref:entry.ref,use:"核对",document:{title:null,revision:null},
  witness:{quote:clause,locator:{kind:"page",value:"4"}}}],records,"",true),{code:"EXECUTOR_DECISION_INVALID"});
 for(const sample of [make("user"),make("platform","search")])
  assert.equal(sample.prompt.find(r=>r.url===pdf)?.sentences,undefined);
});

test("the native read binds its own title and declared version to the exact source excerpt",async()=>{
 const {searches,prompt,records}=await readInstalledSource(versionMeta);
 const [{ref,sourceRevision}]=prompt;
 assert.deepEqual(sourceRevision,{title,version,resolvedUrl:url,basis:"original-html-metadata"});
 assert.deepEqual(searches[0].hits[0].sourceRevision,sourceRevision);
 assert.equal(matchesDeclaredDocumentRevision(records,ref,{title,version}),true);
 assert.equal(matchesDeclaredDocumentRevision(records,ref,{title,version:"6"}),false);
 assert.equal(matchesDeclaredDocumentRevision(records,ref,{title:"caller hint",version:"6"}),false);
 const entry={ref,use:"Check the source version",witness:{quote:clause}};
 assert.deepEqual(readResearchEvidenceSelections([entry],records,"Review the recorded method.")[0].use.witness,{quote:clause});
 assert.throws(()=>readResearchEvidenceSelections([{...entry,witness:{quote:wrongClause}}],records,"Review the recorded method."));
});

test("missing or conflicting original version declaration never upgrades caller metadata",async()=>{
 for(const header of ["",versionMeta+'<meta name="document-version" content="6">',versionMeta+'<meta name="citation_title" content="Conflicting title">']){
  const {prompt,records}=await readInstalledSource(header);
  const [{ref,sourceRevision}]=prompt;
  assert.equal(sourceRevision,undefined);
  assert.equal(matchesDeclaredDocumentRevision(records,ref,{title:url,version:"lookup-only"}),false);
 }
});

test("the original reading retains both the requested URL and the actual document after redirect",async()=>{
 const {searches,prompt,records}=await readInstalledSource(versionMeta,true);
 assert.equal(searches[0].query,url);
 assert.equal(prompt[0].url,url);
 assert.equal(prompt[0].sourceRevision?.resolvedUrl,"https://example.org/archive/manual-revision-7");
 assert.equal(matchesDeclaredDocumentRevision(records,prompt[0].ref,{title,version}),true);
 const [selected]=readResearchEvidenceSelections([{ref:prompt[0].ref,use:"Identify the actual passage",witness:{quote:clause}}],records,"Review the recorded method.");
 assert.match(selected.use.witness&&"quote" in selected.use.witness?selected.use.witness.quote:"",/Meter Finch v2/u);
 assert.equal(prompt[0].sourceRevision?.version,"7");
});

test("document selection binds native origin, exact identity and exact located passage to one receipt",async()=>{
 const {prompt,records,input}=await readInstalledSource(versionMeta,true,true,[{kind:"section",value:title}]);
 const actualUrl="https://example.org/archive/manual-revision-7";
 const [{ref,documentReading}]=prompt;
 assert.deepEqual(documentReading,{title,revision:version,requestedUrl:url,actualUrl});
 assert.equal(projectResearchEvidence(input).prompt[0].documentReading,undefined);
 const witness={quote:clause,locator:{kind:"section",value:title}};
 const entry={ref,document:{title,revision:version},witness};
 const source=readAuditedMethodSources({kind:"audited_method",ref:"M1",sources:[entry]},"M1",undefined,true,true);
 const [selected]=readResearchEvidenceSelections(source,records,"Check the current method.",true);
 assert.deepEqual(selected.use.document,documentReading);
 assert.deepEqual(selected.use.witness,witness);
 const invalid=(entries:unknown)=>assert.throws(()=>readResearchEvidenceSelections(entries,records,"Check the current method.",true),
  {code:"EXECUTOR_DECISION_INVALID"});
 invalid([{...entry,use:"Proof",document:{title,revision:"6"}}]);
 invalid([{...entry,use:"Proof",document:{title:"Different document",revision:version}}]);
 invalid([{...entry,use:"Proof",witness:{...witness,quote:wrongClause}}]);
 invalid([{...entry,use:"Proof",witness:{...witness,locator:{kind:"section",value:"Nearby heading"}}}]);
 invalid([{...entry,use:"Proof",document:{title,revision:version,url}}]);
 invalid([{ref,use:"Proof",witness}]);
 invalid([{ref,use:"Locator",document:{title,revision:version}}]);
 invalid([{...entry,use:"Proof",claim:"Check the current method."}]);
 assert.throws(()=>readAuditedMethodSources({kind:"audited_method",ref:"M1",sources:[{...entry,product:{title,version}}]},
  "M1",()=>true,true,true),{code:"EXECUTOR_DECISION_INVALID"});
});

test("unversioned native original keeps its title, precise excerpt and redirected URL without a product inference",async()=>{
 const {prompt,records}=await readInstalledSource("",true,true);
 const [{ref,documentReading}]=prompt;
 assert.deepEqual(documentReading,{title,revision:null,requestedUrl:url,actualUrl:"https://example.org/archive/manual-revision-7"});
 const message="Compare the scope of the signed exchange reading.";
 const firstAction={purpose:"Check the scope",work:"Read the matching test",deliverable:"Scoped evidence",readyWhen:"Same meter",sources:[
  {ref,document:{title,revision:null},witness:{quote:clause},use:"This proves performance across all meters."},
 ]};
 const answer=readCompactResearchHandoff({kind:"handoff",message,firstAction},records,new Set(),undefined,true);
 assert.ok(answer.message.includes(clause));
 assert.match(answer.message,/\[Synthetic Meter Method\]\(https:\/\/example.org\/archive\/manual-revision-7\)（未保存原件声明的文档修订）/u);
 assert.doesNotMatch(answer.message,/跨|all meters|lookup-only|版本 7/u);
 assert.throws(()=>readResearchEvidenceSelections([{...firstAction.sources[0],document:{title,revision:"lookup-only"}}],records,message,true),
  {code:"EXECUTOR_DECISION_INVALID"});
});

test("no selection can upgrade copied metadata from a different URL, engine, or reader to a native document",async()=>{
 const {input,searches}=await readInstalledSource(versionMeta,true,true);
 const [original]=searches;
 for(const search of [
  {...original,query:"https://example.org/other-guide"},
  {...original,engine:"DeepSeek Fetch"},
  {...original,requestUrl:undefined},
  {...original,hits:[{...original.hits[0],readBy:"user"}]},
 ] satisfies SearchRun[]){
  const [receipt]=input.receipts;
  assert.equal(receipt.capability,"research_web");
  if(receipt.capability!=="research_web"||!receipt.result)assert.fail("app read receipt required");
  const {prompt,records}=projectResearchEvidence({...input,receipts:[{...receipt,result:{...receipt.result,searches:[search]}}]},true);
  assert.equal(prompt[0]?.documentReading,undefined);
  assert.throws(()=>readResearchEvidenceSelections([{ref:prompt[0]?.ref,use:"Prove the document",document:{title,revision:version},
   witness:{quote:clause}}],records,"Check the current method.",true),{code:"EXECUTOR_DECISION_INVALID"});
 }
});

test("document-level identity ignores competing titles and revision metadata from embedded body content",async()=>{
 const unrelatedMarkup='<meta name="citation_title" content="Advertisement B"><meta name="citation_version" content="Unrelated D6">';
 const {prompt}=await readInstalledSource("",true,true,undefined,unrelatedMarkup);
 assert.deepEqual(prompt[0].documentReading,{title,revision:null,requestedUrl:url,actualUrl:"https://example.org/archive/manual-revision-7"});
 const current=await readInstalledSource(versionMeta,true,true,undefined,unrelatedMarkup);
 assert.equal(current.prompt[0].documentReading?.revision,version);
});

test("native document quotations cannot include extractor labels, multi-block joins, or serialized table data",async()=>{
 const locators:SourceReadLocator[]=[{kind:"section",value:title},{kind:"section",value:"Appendix"},{kind:"table",value:"1"}];
 const {records,prompt,searches}=await readInstalledSource(versionMeta,false,true,locators);
 const excerpt=searches[0].hits[0].pageExcerpt!;
 const [header]=excerpt.split("\n");
 assert.match(header,/^\[section /u);
 const entry={ref:prompt[0].ref,document:{title,revision:version},use:"Inspect the scope"};
 const select=(witness:unknown)=>readResearchEvidenceSelections([{...entry,witness}],records,"Compare the original section.",true);
 assert.deepEqual(select({quote:clause})[0].use.witness,{quote:clause});
 assert.throws(()=>select({quote:header}),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>select({quote:clause+"\nUse the meter"}),{code:"EXECUTOR_DECISION_INVALID"});
 assert.match(excerpt,/"kind":"row","cells"/u);
 assert.throws(()=>select({quote:'"kind":"row","cells"'}),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>select({quote:'"kind":"row","cells"',locator:locators[2]}),{code:"EXECUTOR_DECISION_INVALID"});
});

test("V20 historical and non-origin excerpts cannot acquire product identity or become ready evidence",async()=>{
 const {input,searches}=await readInstalledSource("");
 const hit={...searches[0].hits[0],version:"Lookup 6",title:"Legacy meter guide"};
 const [receipt]=input.receipts;
 if(receipt.capability!=="research_web"||!receipt.result)assert.fail("app read receipt required");
 const nonOrigin={...input,receipts:[{...receipt,result:{...receipt.result,searches:[
  {...searches[0],engine:"DeepSeek Fetch" as const,hits:[hit]},
 ]}}]};
 const historical={...input,receipts:[],authorized:{materials:[],researchRevision:0,researchState:{revision:0},selectedContext:{answerReferences:[{
  reference:{kind:"web" as const,title:hit.title,url:hit.url},number:1,citationNumber:1,sourceRunId:"earlier-run",sourceTurnId:"earlier-turn",
  savedSource:hit,workspaceWebReceipt:{operationId:"earlier-op",stepId:"earlier-step"},
 }]}}};
 const product={title:hit.title,version:hit.version},witness={quote:clause};
 const message="Refer readers to the source.";
 const firstAction={purpose:"Check the scope",work:"Read the matching test",deliverable:"Scoped evidence",readyWhen:"Same meter"};
 const limited={kind:"limited_delivery" as const,state:"ready" as const,scope:"Prior worksheet",plan:{work:firstAction.work,
  deliverable:firstAction.deliverable,readyWhen:firstAction.readyWhen}};
 for(const candidate of [historical,nonOrigin]){
  const legacy=projectResearchEvidence(candidate);
  const {prompt,records}=projectResearchEvidence(candidate,true);
  const [{ref,kind,version:promptVersion}]=prompt;
  assert.equal(kind,"web-lead");
  assert.equal(promptVersion,undefined);
  assert.equal(matchesVersionedProductReading(legacy.records,ref,product),true);
  assert.equal(matchesVersionedProductReading(records,ref,product),false);
  const productFinal={kind:"audited_method",ref:"L1",sources:[{ref,product,witness}]};
  assert.equal(readAuditedMethodSources(productFinal,"L1",(id,identity)=>matchesVersionedProductReading(legacy.records,id,identity)).length,1);
  assert.throws(()=>readAuditedMethodSources(productFinal,"L1",undefined,false,true),{code:"EXECUTOR_DECISION_INVALID"});
  const bare=readAuditedMethodSources({...productFinal,sources:[{ref,witness}]},"L1",undefined,false,true);
  assert.throws(()=>readResearchEvidenceSelections(bare,records,message,true),{code:"EXECUTOR_DECISION_INVALID"});
  const explicit={ref,use:"Escalate the guide to product proof",witness};
  assert.throws(()=>readCompactResearchHandoff({kind:"handoff",message,firstAction:{...firstAction,sources:[explicit]}},
   records,new Set(),undefined,true),{code:"EXECUTOR_DECISION_INVALID"});
  assert.throws(()=>attachResearchEvidence({kind:"answer",message},[{...explicit,level:"observed",claim:message}],
   records,true,true),{code:"EXECUTOR_DECISION_INVALID"});
  const [selected]=readResearchEvidenceSelections([{ref,use:"Escalate the guide to product proof"}],records,message,true);
  const delivered=renderAuditedMethod(limited,"Check labels","Current data unavailable",!!selected.use.witness);
  assert.equal(selected.use.level,"locator");
  assert.doesNotMatch(selected.use.use,/product proof/u);
  assert.match(delivered,/本轮无可验证的实测/u);
  assert.doesNotMatch(delivered,/可以整理下文实际列出的已核记录/u);
 }
});
