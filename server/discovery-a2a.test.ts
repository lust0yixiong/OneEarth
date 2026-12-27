import {tmpdir} from "node:os";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import test from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import express from "express";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import {discoveryA2aStore} from "./discovery-a2a-store";
import {allowedDiscoveryTools,discoveryConfiguration} from "./discovery-config";
import {discoverySourceAuthority} from "./discovery-source-authority";
import {discoveryInput,discoveryLegacyStore} from "./discovery-input";
import {postgresTaskStore} from "./postgres-task-store";
import {productDatabase} from "./product-database";
import {openTaskStore,taskRoutes,workTasks} from "./task-store";
import {executeTurn,type RuntimeServices} from "./runtime-turn";
import {emptyFilters} from "../src/domain/spatial";
import type {DiscoveryResponse} from "../src/domain/types";
import {continuationSourcePolicy,requiredDataSearch} from "./data-search";
import type {DiscoveryInput} from "./discovery-contract";
import {hainaCatalogQueryKind,hainaCatalogResultKind,paperQueryKind,paperResultKind,sourceReadKind,type SourceReadResult} from "./discovery-materials-contract";
import {runSourceRead,type SourceReadJob} from "./discovery-material-operations";
import {paperCatalogAccess} from "./paper-catalog-access";
import {paperCatalogRoutes} from "./paper-catalog";
import {paperCache} from "./earthnano";
import type {PaperDatasetEvidence,PaperRecord} from "../src/domain/paper-record";
import {hainaRecord} from "../src/domain/haina-record";
import {hainaService} from "./haina-search";
import type {DataSearchResult} from "./data-search";

const fixtureModel = {executor:"codex",model:"deepseek-flash",provider:"deepseek"} as const;
const configuration = discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:JSON.stringify(fixtureModel),
  ONEEARTH_DEEPSEEK_SEARCH:"true",ONEEARTH_DEEPSEEK_FETCH:"true",DEEPSEEK_API_KEY:"fixture-not-a-key"});
const business: Omit<DiscoveryInput,"config"> = {
  query:"固定资料缺口",history:[],references:[],currentDatasets:[],
  scope:{filters:{need:-1,type:"",source:"",place:"",period:null,depth:null,maxDem:null},selection:null,caseId:null,citation:null},
  deepseekTools:{search:false,fetch:true},
};
const receiptHeaders = {"A2A-Version":"1.0","Content-Type":"application/a2a+json"};
const result = {plan:{questionMode:"preserve",dataQuestion:business.query},papers:[],haina:[],searches:[],issues:[],
  sourceStatus:[{source:"论文",status:"done",count:1},{source:"公开网络",status:"failed",count:0}]};

test("provider model and optional tools use local authorization without exposing credential values", () => {
  assert.equal(discoveryConfiguration({}).kind,"missing");
  assert.equal(discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:'{"executor":"codex","model":"gpt-6-luna"}'}).kind,"invalid");
  const invalid = discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:'{"apiKey":"fixture-secret"}'});
  assert.equal(invalid.kind,"invalid");
  assert.doesNotMatch(JSON.stringify(invalid),/fixture-secret/);
  assert.equal(discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:'{"executor":"claude","model":"m","provider":"deepseek"}'}).kind,"invalid");
  assert.equal(discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:'{"executor":"codex","model":"m","provider":"custom","endpoint":"https://example.test"}'}).kind,"invalid");
  assert.deepEqual(allowedDiscoveryTools({search:true,fetch:true},{search:false,fetch:true}),{search:false,fetch:true});
  assert.deepEqual(allowedDiscoveryTools(undefined,{search:true,fetch:true}),{search:false,fetch:false});
});

const pgBin = process.env.ONEEARTH_A2A_TEST_PG_BIN;
test("isolated PostgreSQL and loopback exercise the A2A provider and legacy compatibility",
  {skip:!pgBin && "set ONEEARTH_A2A_TEST_PG_BIN to local PostgreSQL binaries",timeout:30000}, async t => {
  assert.ok(pgBin);
  const dir = mkdtempSync(tmpdir()+"/oe-a2a-");
  const data = path.join(dir,"data");
  const pg = (name:string,args:string[]) => execFileSync(path.join(pgBin,name),args,{encoding:"utf8",stdio:"pipe"});
  let started = false;
  const previous = process.env.ONEEARTH_DISCOVERY_DATABASE_URL;
  let close = async () => {};
  let closeCatalogue = () => {};
  t.after(async () => {
    try {await close();}
    finally {
      if (previous === undefined) delete process.env.ONEEARTH_DISCOVERY_DATABASE_URL;
      else process.env.ONEEARTH_DISCOVERY_DATABASE_URL = previous;
      closeCatalogue();
      if (started) pg("pg_ctl",["-D",data,"-m","fast","-w","stop"]);
      rmSync(dir,{recursive:true,force:true});
    }
  });
  pg("initdb",["-D",data,"-U","oneearth_fixture","-A","trust","--no-locale","--encoding=UTF8"]);
  pg("pg_ctl",["-D",data,"-l",path.join(dir,"postgres.log"),"-o",'-c listen_addresses= -k "'+dir+'"',"-w","start"]);
  started = true;
  process.env.ONEEARTH_DISCOVERY_DATABASE_URL = "postgresql://oneearth_fixture@localhost/postgres?host="+encodeURIComponent(dir);

  let activeConfig = configuration;
  let origin = "";
  const seen: DiscoveryInput[] = [];
  let channelCalls = 0;
  const scopedCalls: string[] = [];
  const scopedQuestion = "海纳内部有哪些这类数据？";
  const conditionalQuestion = "优先海纳查找 ERA5 数据，找不到再看论文。";
  const priorUrl = "https://example.test/prior-paper";
  let scopedHaina: "match"|"empty"|"unavailable" = "match";
  let initialReleased = false;
  const paper: PaperRecord = {
    id:"earthnano:"+"a".repeat(64),dsKey:"fixture:paper",papers:1,paperTitle:"Archived paper",studyContext:"",points:[],
    need:{name:"Fixture need",product:"Archived dataset",type:"Fixture",detail:"",status:"",source:"文献资料",
      profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
      tabs:[{kind:"table",label:"论文用法（本页）",columns:[],rows:[["Archived usage","","","","paper-1","dataset-1","10.1000/EarthNano#fixture"]]}]},
  };
  const nextPaper = {...paper,id:"earthnano:"+"b".repeat(64),paperTitle:"Current paper"};
  const absentPaper = "earthnano:"+"c".repeat(64);
  const assertion: PaperDatasetEvidence = {dataset:null,papers:[{paperId:"paper-1",datasetId:"dataset-1",
    title:"Archived paper",abstract:null,usage:null,variables:null,context:null,
    quotes:[{blockId:"B0001",section:"Methods",quote:"Exact assertion excerpt",claims:["method"]}]}]};
  const cacheFile = path.join(dir,"fixture-catalog.sqlite");
  const cache = paperCache(cacheFile);
  closeCatalogue = () => cache.close();
  cache.save(paper);
  cache.save(nextPaper);
  let assertionReads = 0, paperSearchCalls = 0;
  const webReads: {url:string;fetch:boolean}[] = [];
  let fetchAllowed = false, releaseSources = false;
  const catalog = paperCatalogAccess(cache,{
    assertion:()=>({
      evidence:async (key,ids) => {
        assertionReads++;
        assert.equal(key,paper.dsKey);
        assert.deepEqual(ids,[{paperId:"paper-1",datasetId:"dataset-1"}]);
        return assertion;
      },
      questions:async (key,cursor) => {
        assert.equal(key,paper.dsKey);
        assert.equal(cursor,"fixture-cursor");
        return {items:[],nextCursor:null};
      },
    }),
    lookup:async plan => {
      paperSearchCalls++;
      assert.equal(plan.name,"exact fixture name");
      return {records:[],tools:[],incomplete:[]};
    },
  });
  const hainaConfig = {endpoint:"https://haina.example.test/api/catalog",areaId:"2",ak:"",sk:""};
  const hainaRecords = JSON.parse(JSON.stringify([
    hainaRecord({id:810001,name:"ERA5 fixture",description:"Atmospheric data"}),
    hainaRecord({id:810002,name:"Argo fixture",description:"Ocean data"}),
  ])) as ReturnType<typeof hainaRecord>[];
  const catalogFile = path.join(dir,"haina-catalog.json");
  const synced = "2020-01-02T03:04:05.000Z";
  // A previous publisher may have stored records out of order, but the id cursor is ordered.
  writeFileSync(catalogFile,JSON.stringify({records:[...hainaRecords].reverse(),total:2,synced,
    endpoint:hainaConfig.endpoint,areaId:hainaConfig.areaId}));
  let hainaUpstreamCalls = 0, usePublishedHaina = true, hainaNow = Date.now();
  const fetcher = (async () => {hainaUpstreamCalls++;throw Error("read started a Haina sync");}) as typeof fetch;
  const haina = hainaService(catalogFile,{config:hainaConfig,fetcher,now:()=>hainaNow});
  const missingHaina = hainaService(path.join(dir,"unpublished-haina.json"),{config:hainaConfig,fetcher});
  const hainaQuery:Pick<typeof haina,"page"> = {page:(cursor,limit,signal) =>
    (usePublishedHaina ? haina : missingHaina).page(cursor,limit,signal)};
  async function startService() {
    const pool = productDatabase("DISCOVERY"), store = await postgresTaskStore("discovery");
    const delegations = await discoveryA2aStore(pool);
    const app = express();
    const prepare = discoveryInput(store,configuration,delegations);
    app.use(discoveryA2aRouter(delegations,(input,resume) => discoveryInput(store,activeConfig,delegations).a2a(input,resume),{catalog,fetchAllowed:()=>fetchAllowed,haina:hainaQuery}));
    app.use(express.json());
    app.use("/api/paper-records",paperCatalogRoutes(catalog));
    taskRoutes(app,"/v1/discoveries",discoveryLegacyStore(store,delegations,configuration,prepare),prepare.legacy);
    const server = app.listen(0,"127.0.0.1");
    await once(server,"listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    origin = "http://127.0.0.1:" + address.port;
    const stop = await workTasks(store, async ({id,body}: {id:string;body:DiscoveryInput},signal,emit) => {
      const sourceRead = body as unknown as SourceReadJob;
      if (sourceRead.kind === sourceReadKind && await delegations.hasJob(id)) {
        return runSourceRead(sourceRead,signal,emit,catalog,fetchAllowed,async (target,_question,readSignal,tool) => {
          const url = target.url!;
          webReads.push({url,fetch:!!tool});
          while (!releaseSources || url.endsWith("/slow")) await delay(20,undefined,{signal:readSignal});
          if (url.endsWith("/missing")) throw Error("fixture source unavailable");
          const pdf = new URL(url).pathname.endsWith(".pdf");
          return {engine:pdf ? "PDF 原文" : "原站读取",requestUrl:pdf ? "https://example.test/publisher.pdf" : url,warning:"Fixture excerpt",
            hits:[{url,title:target.title,snippet:"",pageExcerpt:"Fixed excerpt"}]};
        });
      }
      seen.push(body);
      if (body.query === "确认前不可检索" && !body.decision) return {result:{...result,
        questionCheck:{originalQuestion:body.query,proposedQuestion:"经确认的研究问题"},sourceStatus:[]}};
      const scoped = body.query === scopedQuestion || body.query === conditionalQuestion;
      if (body.query === "需澄清" || body.query === "固定海纳检索" || scoped) {
        const hainaOpen = body.query === "固定海纳检索" || scoped;
        const reply = body.clarificationReply?.text;
        if (!hainaOpen) {
          if (!reply) return {result:{...result,clarification:"请补充目标资料类型。",sourceStatus:[]}};
          const original = (await store.terminal(body.continuedFrom!))?.result as {clarification?:string};
          assert.ok(original.clarification);
        }
        const plan = {
          questionMode:"preserve",dataQuestion:body.query,dataNeed:null,hainaQueries:[hainaOpen ? "ERA5" : "研究覆盖范围"],
          paper:{name:"",facets:[{need:"资料覆盖",queries:["coverage data"]}],region:[],scenario:[]},
          web:[{web:"coverage data",dataset:"coverage data"}],
        };
        const prior=body.continuation?(await store.terminal(body.continuation.previousId))?.result as DataSearchResult|undefined:undefined;
        return {result:await requiredDataSearch(body.query,signal,{
          lockQuestion:!!body.continuation,
          lockedSourcePolicy:prior?continuationSourcePolicy(prior,body.query,body.sourceAuthority?.policy):body.sourceAuthority?.policy,
          resumingClarification:!hainaOpen,
          plan:async () => JSON.stringify(reply === "先核对资料" ? {...plan,clarification:"请补充想核对的字段。"}
            : reply === "改查另一个研究对象" ? {questionMode:"reframe",dataQuestion:"比较火星地层的多光谱数据"}
            : reply === "返回错误的 preserve" ? {...plan,dataQuestion:"比较火星地层的多光谱数据"} : plan),
          stage:stage=>emit({stage}),report:call=>emit({call}),finding:finding=>emit({finding}),planned:planned=>emit({planned}),
          paper:async () => {channelCalls++;if(scoped)scopedCalls.push("paper");return {records:[],incomplete:[],tools:[]};},
          haina:async (queries) => {
            channelCalls++;
            if(scoped){
              scopedCalls.push("haina");
              if(scopedHaina==="unavailable")throw Error("Haina temporarily unavailable");
              if(scopedHaina==="empty")return haina.search(["absent-dataset-050ca227"],signal);
            }
            return hainaOpen ? haina.search(queries,signal) : {assets:[],total:0,synced:"",endpoint:"fixture",warning:""};
          },
          web:async () => {channelCalls++;if(scoped)scopedCalls.push("web");return [{engine:"DataCite",query:"coverage data",status:"done",
            hits:[{title:"已取得的固定资料",url:"https://example.test/clarified",snippet:"覆盖范围"}]}];},
        },body.decision)};
      }
      channelCalls++;
      while (body.query === business.query && !body.continuation && !initialReleased) await delay(20,undefined,{signal});
      emit({finding:{title:"已取得的论文材料",source:"https://example.test/material"}});
      if (body.query === "保持运行") await delay(8000,undefined,{signal});
      else await delay(400,undefined,{signal});
      return {result};
    });
    close = async () => {
      stop();
      server.closeAllConnections();
      await new Promise<void>(done => server.close(() => done()));
      await delay(250);
      await store.close();
      await pool.end();
    };
    return {pool,store,delegations};
  }
  let service = await startService();
  function request(url:string,method = "GET",body?:object) {
    return fetch(origin+url,{method,headers:receiptHeaders,body:body && JSON.stringify(body),signal:AbortSignal.timeout(5000)});
  }
  function submit(messageId:string,input:object,immediate:boolean|undefined=true, task?:{id:string;contextId:string},kind="oneearth.discovery.request.v1") {
    return request("/message:send","POST",{
      message:{role:"ROLE_USER",messageId,parts:[{data:{kind,input}}],
        ...(task ? {taskId:task.id,contextId:task.contextId} : {})},
      ...(immediate === undefined ? {} : {configuration:{returnImmediately:immediate}}),
    });
  }
  type Receipt = Awaited<ReturnType<typeof task>>;
  async function task(response:Response, wrapped = false) {
    assert.equal(response.status,200,await response.clone().text());
    const body = await response.json();
    return (wrapped ? body.task : body) as {id:string;contextId:string;status:{state:string};
      artifacts:{artifactId:string;parts:[{data:{event:{seq:number;[key:string]:unknown}}}]}[]};
  }
  const events = (value:Receipt) => value.artifacts.map(a => a.parts[0].data.event);
  async function waitState(id:string,state:string) {
    for (let i=0; i<120; i++) {
      const current = await task(await request("/tasks/"+id));
      if (current.status.state === state) return current;
      await delay(25);
    }
    assert.fail("missing state " + state);
  }

  const card = await (await fetch(origin+"/.well-known/agent-card.json")).json();
  assert.equal(card.supportedInterfaces[0].url,origin);
  assert.equal(card.supportedInterfaces[0].protocolBinding,"HTTP+JSON");
  const versionError = await fetch(origin+"/tasks/"+randomUUID());
  assert.equal(versionError.status,400);
  assert.equal((await versionError.json()).error.details[0].reason,"VERSION_NOT_SUPPORTED");

  activeConfig = discoveryConfiguration({});
  assert.equal((await submit(randomUUID(),business)).status,503);
  activeConfig = discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:"broken-json"});
  assert.equal((await submit(randomUUID(),business)).status,503);
  for (const skill of ["oneearth.paper.query","oneearth.source.read","oneearth.haina.catalog"]) assert.ok(card.skills.some((value:{id:string})=>value.id===skill));
  const query = (input:object) => submit(randomUUID(),input,undefined,undefined,paperQueryKind);
  const queryValue = async (input:object,operation:string) => {
    const response = await query(input);
    assert.equal(response.status,200,await response.clone().text());
    const receipt = await response.json();
    assert.equal(receipt.task,undefined);
    assert.equal(receipt.message.role,"ROLE_AGENT");
    assert.match(receipt.message.contextId,/^[0-9a-f-]{36}$/);
    assert.equal(receipt.message.taskId,undefined);
    assert.notEqual(receipt.message.messageId,"");
    const {kind,value,operation:observed} = receipt.message.parts[0].data;
    assert.equal(kind,paperResultKind);
    assert.equal(observed,operation);
    return value;
  };
  const records = {operation:"records",ids:[paper.id,absentPaper]};
  assert.deepEqual(await queryValue(records,"records"),
    await (await request("/api/paper-records?ids="+records.ids.join(","))).json());
  assert.equal((await queryValue(records,"records"))[0].id,paper.id);
  let publication: string|undefined;
  for (const view of ["full","catalog","map"]) {
    const list = await queryValue({operation:"list",view,cursor:"",limit:1},"list");
    const {revision,...status} = list.catalog;
    assert.equal(typeof revision,"string");
    assert.equal(revision,publication ?? revision);
    publication = revision;
    assert.deepEqual({...list,catalog:status},await (await request("/api/paper-records?view="+view+"&limit=1")).json());
    assert.equal(list.records[0].id,nextPaper.id);
  }
  cache.save(nextPaper);
  assert.equal((await queryValue({operation:"list",view:"catalog",cursor:"",limit:1},"list")).catalog.revision,publication);
  cache.save(paper);
  const changed = await queryValue({operation:"list",view:"catalog",cursor:"",limit:1},"list");
  assert.notEqual(changed.catalog.revision,publication);
  assert.equal(changed.records[0].id,paper.id);
  const writer = paperCache(cacheFile);
  try {
    writer.replaceCatalog([nextPaper],{source:"fixture import",sourceTotal:1,filteredOut:0,updatedAt:"2026-11-22T00:00:00Z"});
  } finally {writer.close();}
  const imported = await queryValue({operation:"list",view:"catalog",cursor:"",limit:1},"list");
  assert.notEqual(imported.catalog.revision,changed.catalog.revision);
  assert.equal(imported.records[0].id,nextPaper.id);
  assert.equal((await query({operation:"current",ids:[paper.id]})).status,404);
  cache.save(paper); // The following fresh evidence and source reads require a current record.
  assert.deepEqual(await queryValue({operation:"questions",id:paper.id,cursor:"fixture-cursor"},"questions"),
    await (await request("/api/paper-records/"+paper.id+"/questions?cursor=fixture-cursor")).json());
  const evidence=await queryValue({operation:"evidence",id:paper.id},"evidence");
  assert.equal(evidence.papers[0].doi,"10.1000/earthnano#fixture");
  assert.deepEqual(evidence,await (await request("/api/paper-records/"+paper.id+"/evidence")).json());
  assert.equal((await query({operation:"evidence",id:absentPaper})).status,404);
  assert.equal((await query({operation:"list",view:"map",cursor:"",limit:0})).status,400);
  assert.equal((await query({...records,config:{model:"caller"}})).status,400);
  assert.equal(paperSearchCalls,0,"opening a paper must not call catalog search");
  assert.deepEqual(await queryValue({operation:"search",query:"exact fixture name"},"search"),
    {records:[],cached:false,incomplete:[]});
  assert.equal(paperSearchCalls,1);
  assert.equal(seen.length,0);
  assert.equal(Number((await service.pool.query("SELECT count(*) FROM discovery_tasks")).rows[0].count),0);

  const queryHaina = (cursor:number,limit:number) => submit(randomUUID(),{cursor,limit},undefined,undefined,hainaCatalogQueryKind);
  const firstPage = await queryHaina(0,1);
  assert.equal(firstPage.status,200);
  const hainaReceipt = await firstPage.json();
  assert.equal(hainaReceipt.task,undefined);
  assert.equal(hainaReceipt.message.role,"ROLE_AGENT");
  assert.match(hainaReceipt.message.contextId,/^[0-9a-f-]{36}$/);
  assert.equal(hainaReceipt.message.taskId,undefined);
  assert.ok(hainaReceipt.message.messageId);
  const firstHaina = hainaReceipt.message.parts[0].data;
  assert.equal(firstHaina.kind,hainaCatalogResultKind);
  assert.deepEqual(firstHaina.value.records,[hainaRecords[0]]);
  assert.equal(firstHaina.value.total,2);
  assert.equal(firstHaina.value.complete,true);
  assert.equal(firstHaina.value.synced,synced);
  assert.equal(firstHaina.value.nextCursor,hainaRecords[0].id);
  const secondHaina = (await (await queryHaina(firstHaina.value.nextCursor,1)).json()).message.parts[0].data;
  assert.equal(secondHaina.kind,hainaCatalogResultKind);
  assert.deepEqual(secondHaina.value.records,[hainaRecords[1]]);
  assert.equal(secondHaina.value.nextCursor,null);
  assert.equal(secondHaina.value.synced,synced);
  assert.equal((await queryHaina(0,251)).status,400);
  usePublishedHaina = false;
  assert.equal((await queryHaina(0,10)).status,503);
  usePublishedHaina = true;
  assert.equal(hainaUpstreamCalls,0,"published and unavailable reads never start an upstream sync");
  assert.equal(seen.length,0);
  assert.equal(Number((await service.pool.query("SELECT count(*) FROM discovery_tasks")).rows[0].count),0);

  const pdfUrl = "https://example.test/selected.pdf#page=2", failedUrl = "https://example.test/missing";
  const exactInput = {question:"核对原文",targets:[{kind:"paper",id:paper.id},
    {kind:"web",url:pdfUrl,title:"Selected PDF",discoveredBy:"user"},{kind:"web",url:failedUrl,title:"Unavailable page"}],deepseekFetch:true};
  const exact = (messageId:string,input:object,immediate=true) => submit(messageId,input,immediate,undefined,sourceReadKind);
  assert.equal((await exact(randomUUID(),{...exactInput,config:{model:"runtime"}})).status,400);
  assert.equal((await exact(randomUUID(),{...exactInput,targets:[{kind:"web",url:"http://127.0.0.1/private",title:"Denied"}]})).status,400);
  assert.equal((await exact(randomUUID(),{...exactInput,targets:[...exactInput.targets,...exactInput.targets]})).status,400);
  const exactId = randomUUID();
  const reading = await task(await exact(exactId,exactInput),true);
  assert.notEqual(reading.id,exactId);
  assert.equal((await task(await exact(exactId,exactInput),true)).id,reading.id);
  assert.equal((await exact(exactId,{...exactInput,question:"changed"})).status,409);
  const exactStream = await request("/tasks/"+reading.id+":subscribe","POST");
  fetchAllowed = true;
  releaseSources = true;
  assert.equal(exactStream.status,200);
  const exactFrames = (await exactStream.text()).trim().split("\n\n").map(line => JSON.parse(line.slice(6)));
  assert.equal(exactFrames[0].task.id,reading.id);
  assert.ok(exactFrames.some(frame=>frame.artifactUpdate?.artifact.parts[0].data.event.sourceReadResult));
  const readDone = await waitState(reading.id,"TASK_STATE_COMPLETED");
  const actual = events(readDone).at(-1)!.sourceReadResult as SourceReadResult;
  assert.deepEqual(actual.papers,[paper]);
  assert.equal(actual.paperEvidence?.[0].id,paper.id);
  assert.deepEqual(actual.paperEvidence?.[0].evidence,evidence);
  assert.ok(Date.parse(actual.paperEvidence![0].readAt));
  const pdf = actual.searches.find(row=>row.query===pdfUrl);
  assert.equal(pdf?.hits[0].stage,"pdf-excerpt");
  assert.equal(pdf?.requestUrl,"https://example.test/publisher.pdf");
  assert.equal(actual.searches.find(row=>row.query===failedUrl)?.status,"failed");
  assert.ok(actual.issues.some(issue=>issue.includes(failedUrl)));
  assert.deepEqual(webReads,[{url:pdfUrl,fetch:false},{url:failedUrl,fetch:false}]);
  assert.equal(assertionReads,2,"exact reading actually reacquires assertion evidence behind the detail cache");
  assert.equal(seen.length,0,"precise reading works while the open discovery model is invalid");

  fetchAllowed = true;
  const slow = await task(await exact(randomUUID(),{...exactInput,targets:[exactInput.targets[0],
    {kind:"web",url:"https://example.test/slow",title:"Slow page"}]}),true);
  for (let i=0; i<100 && !events(await task(await request("/tasks/"+slow.id))).some(e=>
    (e.sourceReadProgress as {paperEvidence?:unknown[]}|undefined)?.paperEvidence?.length); i++) await delay(20);
  const stopRead = await task(await request("/tasks/"+slow.id+":cancel","POST"));
  assert.equal(stopRead.status.state,"TASK_STATE_CANCELED");
  assert.ok(events(stopRead).some(e=>(e.sourceReadProgress as {paperEvidence?:unknown[]}|undefined)?.paperEvidence?.length));
  assert.equal(events(stopRead).at(-1)?.code,"cancelled");
  assert.ok(webReads.some(read=>read.url==="https://example.test/slow" && read.fetch));
  const misses = await task(await exact(randomUUID(),{question:"missing",targets:[{kind:"paper",id:absentPaper}]},false),true);
  assert.equal(misses.status.state,"TASK_STATE_FAILED");
  assert.ok(events(misses).at(-1)?.sourceReadResult);
  activeConfig = configuration;
  assert.equal((await submit(randomUUID(),{...business,config:{executor:"claude",model:"foreign"}})).status,400);
  assert.equal((await submit(randomUUID(),{...business,deepseekTools:{search:false,fetch:true,key:"fixture"}})).status,400);

  hainaNow = Date.parse(synced)+1000; // Keep the open-discovery fixture inside the publication TTL.
  const opened = await task(await submit(randomUUID(),{...business,query:"固定海纳检索"},false),true);
  const openResult = events(opened).at(-1)!.result as DataSearchResult;
  assert.deepEqual(openResult.haina.map(asset=>asset.id),["haina:"+hainaRecords[0].id]);
  assert.deepEqual(openResult.hainaRecords,[hainaRecords[0]]);
  assert.deepEqual(openResult.hainaCatalog,{
    synced,total:2,endpoint:hainaConfig.endpoint,areaId:hainaConfig.areaId,warning:"",refreshing:false,
  });
  assert.ok(openResult.plan && Array.isArray(openResult.sourceStatus) && Array.isArray(openResult.papers) &&
    Array.isArray(openResult.searches) && Array.isArray(openResult.issues));
  assert.equal(hainaUpstreamCalls,0);

  // Production runtime planning/review/client -> actual provider router and worker -> PostgreSQL.
  // The models are fixed and only the Haina adapter reads the published test catalogue.
  const oldPath=process.env.PATH,oldOrigin=process.env.ONEEARTH_DISCOVERY_URL;
  const runtime = openTaskStore(":memory:");
  const runtimeModelLog=path.join(dir,"runtime-model.jsonl");
  const intent={purpose:scopedQuestion,task:scopedQuestion,region:null,time:null,months:[]};
  writeFileSync(path.join(dir,"codex"),String.raw`#!/usr/bin/env node
import fs from 'node:fs';
let prompt='';for await(const chunk of process.stdin)prompt+=chunk;
const initial=prompt.startsWith('先决定本轮'),review=prompt.startsWith('你负责决定同一轮');
const input=JSON.parse(prompt.slice(prompt.lastIndexOf('\n{')+1));
fs.appendFileSync(${JSON.stringify(runtimeModelLog)},JSON.stringify({initial,review,input})+'\n');
const stage=initial?${JSON.stringify({action:"search",goal:scopedQuestion,evidenceNeed:"discover",
  targets:["web:"+priorUrl],reason:"明确的海纳目录问题",clarification:null,researchIntent:intent,
  conversationContext:"海纳目录检索",evidenceGap:"海纳目录中有哪些对应资料"})}:review?
  input.previousFailure
    ? {action:'answer',reason:'The checked catalogue supports a limited answer.',gap:null,targets:[],clarification:null}
    : {action:'read',reason:'mistaken attempt to read a prior web citation',gap:'metadata',targets:['W1'],clarification:null}:
  {message:'海纳目录返回 ERA5 候选 [S1]。',sections:[],limitation:'目录候选需按适用条件核对。',followUp:'',researchNotes:[],calculationRequests:[]};
process.stdout.write(JSON.stringify(stage));
`,{mode:0o700});
  process.env.PATH=dir+path.delimiter+oldPath;
  process.env.ONEEARTH_DISCOVERY_URL=origin;
  try{
    const services:RuntimeServices={tasks:runtime,
      push:{latest:()=>assert.fail("must not query the constellation catalogue")} as unknown as RuntimeServices["push"],
      coverage:async()=>assert.fail("no grid attachment"),researchRegionService:{locate:async()=>null},
      adminBoundaryDir:dir,canonicalCache:new Map()};
    for(const scenario of ["match","empty","unavailable"] as const){
      scopedHaina=scenario;
      const context={filters:emptyFilters(),gridSystem:"h3" as const,layer:"all" as const,caseId:null,citation:null,selection:null,
        camera:{center:[105,25] as [number,number],zoom:1,reason:"test"}};
      const body={query:scopedQuestion,conversationId:randomUUID(),turnId:randomUUID(),context,
        history:[{role:"assistant" as const,text:"Unrelated past source",
          conversationReferences:[{kind:"web" as const,url:priorUrl,title:"Unrelated past paper"}]}],
        config:{executor:"codex" as const,model:""}};
      const id=randomUUID();
      runtime.submit(id,body);runtime.claim();
      const before=scopedCalls.length,readBefore=webReads.length;
      const response=await executeTurn(services,id,body,AbortSignal.timeout(5500),event=>runtime.append(id,event));
      assert.equal(response.error,undefined,JSON.stringify(response.error));
      runtime.finish(id,"complete",response);
      assert.deepEqual(scopedCalls.slice(before),["haina"]);
      assert.equal(webReads.length,readBefore);
      const reply=response.result as DiscoveryResponse;
      const binding=runtime.events(id,0).find(row=>row.discoveryBinding)!.discoveryBinding as {discoveryId:string};
      const terminal=await task(await request("/tasks/"+binding.discoveryId));
      const acquired=events(terminal).at(-1)!.result as DataSearchResult;
      assert.deepEqual(acquired.plan.sourcePolicy,{mode:"restricted",sources:["haina"]});
      const actualCalls=events(terminal).flatMap(event=>{
        const call=event.call as {id?:string;status?:string}|undefined;
        return call?.status==="running"&&call.id?.startsWith("source-")?[call.id]:[];
      });
      assert.deepEqual(actualCalls,["source-haina"]);
      t.diagnostic("Scoped runtime "+scenario+": "+JSON.stringify(acquired.sourceStatus.map(({source,status,count})=>({source,status,count}))));
      if(scenario==="match"){
        assert.deepEqual(reply.answerNotes?.references?.map(ref=>ref.kind==="asset"?ref.id:ref.url),["haina:"+hainaRecords[0].id]);
        assert.ok(!reply.answerNotes?.webSources?.length);
      }else{
        assert.match(reply.message,scenario==="empty"?/未返回符合条件/:/无法确认有无匹配/);
        assert.match(reply.message,/其他来源/);
        assert.ok(!reply.answerNotes?.references?.length);
      }
    }
    const prompts=readFileSync(runtimeModelLog,"utf8").trim().split("\n").map(line=>JSON.parse(line));
    assert.equal(prompts.filter(call=>call.initial).length,3);
    const reviews=prompts.filter(call=>call.review).map(call=>call.input);
    assert.equal(reviews.length,2);
    assert.deepEqual(reviews[0].materials.exactReadTargets,[]);
    assert.deepEqual(reviews[1].materials.exactReadTargets,[]);
    assert.equal(reviews[1].previousFailure.category,"invalid-decision");
    assert.equal(reviews[1].previousFailure.diagnostic.code,"action-not-allowed");
    assert.equal(reviews[1].previousFailure.toolAttempted,false);
    const final=prompts.find(call=>!call.initial&&!call.review).input;
    assert.deepEqual(final.sourceConstraint.sources,["haina"]);
    assert.deepEqual(final.webResults,[]);
    assert.ok(final.catalogue.every((row:{id:string})=>row.id.startsWith("haina:")));
  }finally{
    if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
    if(oldOrigin===undefined)delete process.env.ONEEARTH_DISCOVERY_URL;else process.env.ONEEARTH_DISCOVERY_URL=oldOrigin;
    runtime.close();
  }

  const conditional={...business,query:conditionalQuestion};
  scopedHaina="match";
  const conditionalBefore=scopedCalls.length;
  const parentScope=await task(await submit(randomUUID(),conditional,false),true);
  const parentResult=events(parentScope).at(-1)!.result as DataSearchResult;
  assert.equal(parentResult.plan.sourcePolicy?.mode,"restricted");
  assert.equal(parentResult.plan.sourcePolicy.fallback,"no_match");
  assert.deepEqual(parentResult.haina.map(asset=>asset.id),["haina:"+hainaRecords[0].id]);
  assert.deepEqual(scopedCalls.slice(conditionalBefore),["haina"]);
  scopedHaina="empty";
  const childScope=await task(await submit(randomUUID(),{...conditional,
    continuation:{previousId:parentScope.id,focus:"补查同一记录的目录字段"}},false),true);
  assert.notEqual(childScope.id,parentScope.id);
  const childResult=events(childScope).at(-1)!.result as DataSearchResult;
  assert.deepEqual(childResult.plan.sourcePolicy,{mode:"restricted",sources:["haina"]});
  assert.deepEqual(scopedCalls.slice(conditionalBefore),["haina","haina"]);
  assert.equal(childResult.sourceStatus.find(row=>row.source==="文献资料检索")?.status,"not_requested");
  t.diagnostic("Conditional fallback scope: parent hit -> supplemental zero, Haina only in both");

  const openAuthority=discoverySourceAuthority("请在可用目录和观测资料中查找可比数据。");
  const scopedLookingProposal={...business,query:scopedQuestion};
  const openScopeStart=scopedCalls.length;
  scopedHaina="match";
  const frozenOpen=await task(await submit(randomUUID(),{...scopedLookingProposal,sourceAuthority:openAuthority},false),true);
  assert.equal((events(frozenOpen).at(-1)?.result as DataSearchResult).plan.sourcePolicy,undefined);
  const openChild=await task(await submit(randomUUID(),{...scopedLookingProposal,
   continuation:{previousId:frozenOpen.id,focus:"补原记录的字段定义"}},false),true);
  const openGrandchild=await task(await submit(randomUUID(),{...scopedLookingProposal,
   continuation:{previousId:openChild.id,focus:"再补原记录的覆盖范围"}},false),true);
  assert.equal((events(openGrandchild).at(-1)?.result as DataSearchResult).plan.sourcePolicy,undefined);
  const openCalls=scopedCalls.slice(openScopeStart);
  for(const channel of ["haina","paper","web"])assert.equal(openCalls.filter(call=>call===channel).length,3);
  assert.deepEqual(seen.slice(-3).map(input=>input.sourceAuthority),[openAuthority,openAuthority,openAuthority]);
  assert.equal((await submit(randomUUID(),{...scopedLookingProposal,sourceAuthority:openAuthority,
   continuation:{previousId:openChild.id,focus:"客户端不可替换原渠道授权"}},false)).status,400);

  const frozenConditional=discoverySourceAuthority(conditionalQuestion);
  const closedScopeStart=scopedCalls.length;
  const conditionalV26=await task(await submit(randomUUID(),{...conditional,sourceAuthority:frozenConditional},false),true);
  scopedHaina="empty";
  const conditionalChild=await task(await submit(randomUUID(),{...conditional,
   continuation:{previousId:conditionalV26.id,focus:"只补原实体缺少的字段"}},false),true);
  assert.deepEqual((events(conditionalChild).at(-1)?.result as DataSearchResult).plan.sourcePolicy,
   {mode:"restricted",sources:["haina"]});
  assert.deepEqual(scopedCalls.slice(closedScopeStart),["haina","haina"]);
  assert.deepEqual(seen.at(-1)?.sourceAuthority,frozenConditional);

  scopedHaina="match";
  const dedicatedCatalogue=await task(await submit(randomUUID(),{...scopedLookingProposal,searchScope:"catalogue-handoff"},false),true);
  const beforeScopedSupplement=seen.length;
  const supplement={...scopedLookingProposal,continuation:{previousId:dedicatedCatalogue.id,focus:"补原记录的字段定义"}};
  assert.equal((await submit(randomUUID(),supplement,false)).status,400);
  assert.equal((await submit(randomUUID(),{...supplement,searchScope:"catalogue-handoff"},false)).status,400);
  assert.equal((await submit(randomUUID(),{...scopedLookingProposal,sourceAuthority:openAuthority,searchScope:"discovery-managed"},false)).status,400);
  assert.equal((await submit(randomUUID(),{...scopedLookingProposal,searchScope:"discovery-managed",runtimeWebToolGrant:"a".repeat(43)},false)).status,400);
  assert.equal(seen.length,beforeScopedSupplement);

  const messageId = randomUUID();
  const receipts = await Promise.all(Array.from({length:8},() => submit(messageId,business).then(r=>task(r,true))));
  const id = receipts[0].id;
  assert.notEqual(id,messageId);
  assert.ok(receipts.every(r=>r.id === id));
  assert.equal((await submit(messageId,{...business,query:"different input"})).status,409);
  const reordered = {...business,scope:{...business.scope,filters:{...business.scope.filters,need:-1}}};
  assert.equal((await task(await submit(messageId,Object.fromEntries(Object.entries(reordered).reverse())),true)).id,id);
  assert.equal((await request("/tasks/"+messageId+":cancel","POST",{})).status,404);

  const stream = await request("/tasks/"+id+":subscribe","POST",{id});
  initialReleased = true;
  assert.equal(stream.status,200,await stream.clone().text());
  assert.match(stream.headers.get("Content-Type") ?? "",/^text\/event-stream/);
  const frames = (await stream.text()).trim().split("\n\n").map(line => JSON.parse(line.slice(6)));
  assert.equal(frames[0].task.id,id);
  assert.ok(frames.some(frame => frame.artifactUpdate?.artifact.parts[0].data.event.result));
  assert.equal(frames.at(-1).statusUpdate.status.state,"TASK_STATE_COMPLETED");
  const completed = await task(await request("/tasks/"+id));
  assert.ok(events(completed).some(event=>event.finding));
  assert.deepEqual(events(completed).at(-1)?.result,result);
  assert.equal((await request("/tasks/"+id+":subscribe","POST")).status,400);
  assert.equal((await request("/tasks/"+id+":cancel","POST",{})).status,400);
  assert.equal(seen.filter(b=>b.query===business.query).length,1);
  assert.deepEqual(seen[0].config,fixtureModel);

  const running = await task(await submit(randomUUID(),{...business,query:"保持运行"}),true);
  await waitState(running.id,"TASK_STATE_WORKING");
  for (let i=0; i<40 && !events(await task(await request("/tasks/"+running.id))).some(e=>e.finding); i++)
    await delay(25);
  const live = await request("/tasks/"+running.id+":subscribe","POST");
  assert.equal(live.status,200);
  await live.body!.getReader().cancel();
  assert.equal((await task(await request("/tasks/"+running.id))).status.state,"TASK_STATE_WORKING");
  const cancelled = await task(await request("/tasks/"+running.id+":cancel","POST",{id:running.id}));
  assert.equal(cancelled.status.state,"TASK_STATE_CANCELED");
  assert.ok(events(cancelled).some(event=>event.finding));
  assert.equal((await task(await request("/tasks/"+running.id+":cancel","POST"))).status.state,"TASK_STATE_CANCELED");
  assert.equal(events(await task(await request("/tasks/"+running.id))).filter(e=>e.code==="cancelled").length,1);

  const channelsBeforeConfirmation = channelCalls;
  const pending = {...business,query:"确认前不可检索"};
  const waitResponse = await request("/message:send","POST",{
    message:{role:"ROLE_USER",messageId:randomUUID(),parts:[{data:{kind:"oneearth.discovery.request.v1",input:pending}}]},
  });
  const paused = await task(waitResponse,true);
  assert.equal(paused.status.state,"TASK_STATE_INPUT_REQUIRED");
  assert.equal(channelCalls,channelsBeforeConfirmation);
  const before = events(paused).at(-1)!.seq;
  assert.match((await (await request("/tasks/"+paused.id+":subscribe","POST")).text()),/TASK_STATE_INPUT_REQUIRED/);

  const input = {...pending,continuedFrom:paused.id,decision:{
    choice:"proposed",originalQuestion:pending.query,dataQuestion:"经确认的研究问题",checkMessageId:randomUUID(),
  }};
  assert.equal((await submit(randomUUID(),input,true,{...paused,contextId:randomUUID()})).status,400);
  assert.equal((await submit(randomUUID(),input)).status,400);
  assert.equal((await submit(randomUUID(),{...input,scope:{...input.scope,filters:{...input.scope.filters,place:"越界"} }},true,paused)).status,400);
  assert.equal((await submit(randomUUID(),{...input,decision:{...input.decision,dataQuestion:"未确认提议"}},true,paused)).status,400);
  assert.equal(channelCalls,channelsBeforeConfirmation);
  const confirmId = randomUUID();
  const restarted = await Promise.all(Array.from({length:8},()=>submit(confirmId,input,true,paused).then(r=>task(r,true))));
  assert.ok(restarted.every(r=>r.id===paused.id && r.contextId===paused.contextId));
  const continued = await waitState(paused.id,"TASK_STATE_COMPLETED");
  assert.deepEqual(events(continued).filter(e=>e.seq<=before),events(paused));
  assert.ok(events(continued).some(e=>e.seq>before && e.finding));
  assert.equal(new Set(continued.artifacts.map(a=>a.artifactId)).size,continued.artifacts.length);
  assert.equal(channelCalls,channelsBeforeConfirmation+1);
  assert.equal((await task(await submit(confirmId,input,true,paused),true)).id,paused.id);
  assert.equal((await submit(randomUUID(),input,true,paused)).status,400);

  const supplemental = {...input,continuedFrom:undefined,decision:undefined,continuation:{previousId:id,focus:"另一证据缺口"},
    evidenceGap:"另一证据缺口",query:business.query};
  const newTask = await task(await submit(randomUUID(),supplemental,false),true);
  assert.notEqual(newTask.id,id);
  assert.equal(newTask.status.state,"TASK_STATE_COMPLETED");
  assert.equal((await submit(randomUUID(),{...supplemental,deepseekTools:{search:true,fetch:true}})).status,400);
  assert.equal((await submit(randomUUID(),{...supplemental,query:"另一个研究目标"})).status,400);

  const confirmedSupplement = {...input,continuation:{previousId:paused.id,focus:"确认后的新证据缺口"}};
  assert.equal((await task(await submit(randomUUID(),confirmedSupplement,false),true)).status.state,"TASK_STATE_COMPLETED");

  const raceParent = await task(await submit(randomUUID(),pending,false),true);
  const competing = {...input,continuedFrom:raceParent.id};
  const confirmations = [randomUUID(),randomUUID()];
  const race = await Promise.all(confirmations.map(key=>submit(key,competing,true,raceParent)));
  assert.equal(race.filter(response=>response.status===200).length,1);
  assert.ok(race.some(response=>response.status===409 || response.status===400));
  await Promise.all(race.map(response=>response.text()));
  await waitState(raceParent.id,"TASK_STATE_COMPLETED");
  const jobs = await service.pool.query("SELECT count(*) FROM discovery_a2a_delegations WHERE task_id=$1",[raceParent.id]);
  assert.equal(Number(jobs.rows[0].count),2,"initial planning plus exactly one admitted confirmation job");

  const clarificationInput = {...business,query:"需澄清",researchGoal:"核对原资料的覆盖范围",
    scope:{...business.scope,filters:{...business.scope.filters,place:"科切拉谷"}}};
  const clarification = await task(await submit(randomUUID(),clarificationInput,false),true);
  assert.equal(clarification.status.state,"TASK_STATE_INPUT_REQUIRED");
  const firstWait = events(clarification).at(-1)!.seq;
  const firstReply = {continuedFrom:clarification.id,clarificationReply:{text:"先核对资料",afterSeq:firstWait}};
  const beforeClarification = channelCalls;
  assert.equal((await submit(randomUUID(),firstReply)).status,400);
  assert.equal((await submit(randomUUID(),{...firstReply,query:"新问题"},true,clarification)).status,400);
  assert.equal((await submit(randomUUID(),{...firstReply,researchGoal:"新目标"},true,clarification)).status,400);
  assert.equal((await submit(randomUUID(),{...firstReply,scope:business.scope},true,clarification)).status,400);
  assert.equal((await submit(randomUUID(),{...firstReply,deepseekTools:{search:true,fetch:true}},true,clarification)).status,400);
  assert.equal((await submit(randomUUID(),{...firstReply,clarificationReply:{text:"   ",afterSeq:firstWait}},true,clarification)).status,400);
  const forged = {...clarificationInput,continuedFrom:clarification.id,decision:{
    choice:"edited",originalQuestion:clarificationInput.query,dataQuestion:"未经确认的新目标",checkMessageId:randomUUID(),
  }};
  assert.equal((await submit(randomUUID(),forged,true,clarification)).status,400);
  const firstReplyId = randomUUID();
  const secondWaitTask = await task(await submit(firstReplyId,firstReply,false,clarification),true);
  assert.equal(secondWaitTask.id,clarification.id);
  assert.equal(secondWaitTask.status.state,"TASK_STATE_INPUT_REQUIRED");
  const secondWait = events(secondWaitTask).at(-1)!.seq;
  assert.ok(secondWait > firstWait);
  assert.equal(channelCalls,beforeClarification);
  assert.deepEqual(events(secondWaitTask).filter(e=>e.seq<=firstWait),events(clarification));
  assert.equal((await submit(randomUUID(),firstReply,true,clarification)).status,400);
  assert.equal((await task(await submit(firstReplyId,firstReply,true,clarification),true)).id,clarification.id);
  assert.equal((await submit(firstReplyId,{...firstReply,clarificationReply:{...firstReply.clarificationReply,text:"改了文本"}},true,clarification)).status,409);

  const finalReply = {continuedFrom:clarification.id,clarificationReply:{text:"时间覆盖范围",afterSeq:secondWait}};
  const clarifyRace = await Promise.all([randomUUID(),randomUUID()].map(key=>submit(key,finalReply,true,clarification)));
  assert.equal(clarifyRace.filter(response=>response.status===200).length,1);
  assert.ok(clarifyRace.some(response=>response.status===409 || response.status===400));
  await Promise.all(clarifyRace.map(response=>response.text()));
  const clarified = await waitState(clarification.id,"TASK_STATE_COMPLETED");
  assert.equal(channelCalls,beforeClarification+3);
  assert.ok(events(clarified).some(e=>e.seq>secondWait && e.finding));
  const workerReplies = seen.filter(body=>body.query===clarificationInput.query && body.clarificationReply);
  assert.deepEqual(workerReplies.map(body=>body.clarificationReply),[firstReply.clarificationReply,finalReply.clarificationReply]);
  assert.ok(workerReplies.every(body=>body.researchGoal===clarificationInput.researchGoal &&
    body.scope.filters.place===clarificationInput.scope.filters.place && !body.deepseekTools?.search && body.deepseekTools?.fetch));
  assert.equal((await submit(randomUUID(),finalReply,true,clarification)).status,400);

  const change = await task(await submit(randomUUID(),clarificationInput,false),true);
  const changeReply = {continuedFrom:change.id,clarificationReply:{text:"改查另一个研究对象",afterSeq:events(change).at(-1)!.seq}};
  const proposal = await task(await submit(randomUUID(),changeReply,false,change),true);
  assert.equal(proposal.status.state,"TASK_STATE_INPUT_REQUIRED");
  assert.equal(channelCalls,beforeClarification+3);
  assert.deepEqual((events(proposal).at(-1)!.result as {questionCheck:unknown}).questionCheck,{
    originalQuestion:clarificationInput.query,proposedQuestion:"比较火星地层的多光谱数据"});
  const replyToProposal = {...changeReply,clarificationReply:{...changeReply.clarificationReply,afterSeq:events(proposal).at(-1)!.seq}};
  assert.equal((await submit(randomUUID(),replyToProposal,true,change)).status,400);
  const ended = await task(await request("/tasks/"+change.id+":cancel","POST"));
  assert.equal(ended.status.state,"TASK_STATE_CANCELED");
  assert.ok(events(ended).some(e=>e.result));
  assert.equal((await submit(randomUUID(),replyToProposal,true,change)).status,400);

  const malformed = await task(await submit(randomUUID(),clarificationInput,false),true);
  const badPlan = await task(await submit(randomUUID(),{continuedFrom:malformed.id,
    clarificationReply:{text:"返回错误的 preserve",afterSeq:events(malformed).at(-1)!.seq}},false,malformed),true);
  assert.equal(badPlan.status.state,"TASK_STATE_FAILED");
  assert.equal(channelCalls,beforeClarification+3);

  const legacyId = randomUUID();
  const legacyInput = {...business,config:{executor:"claude",model:"caller-model"}};
  const legacy = (input:object) => fetch(origin+"/v1/discoveries",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({id:legacyId,input})});
  assert.equal((await legacy(legacyInput)).status,202);
  assert.equal((await legacy(legacyInput)).status,202);
  assert.equal((await legacy({...legacyInput,query:"different"})).status,409);
  assert.equal((await request("/tasks/"+legacyId)).status,404);
  assert.equal((await fetch(origin+"/v1/discoveries/"+legacyId)).status,200);
  const jobId = (await service.delegations.progress(id))!.jobId;
  for (const suffix of ["","/events"])
    assert.equal((await fetch(origin+"/v1/discoveries/"+jobId+suffix)).status,404);
  assert.equal((await fetch(origin+"/v1/discoveries/"+jobId,{method:"DELETE"})).status,404);
  assert.deepEqual(JSON.parse((await service.store.get(legacyId))!.body).config,fixtureModel);

  // Reopen only after the intentionally queued legacy work has settled.
  for (let i=0; i<120 && (await service.store.get(legacyId))?.status !== "complete"; i++) await delay(25);
  assert.equal((await service.store.get(legacyId))?.status,"complete");
  const legacyResult = (await service.store.terminal(legacyId))?.result as DataSearchResult;
  assert.deepEqual(legacyResult.haina,[]);
  assert.equal(legacyResult.hainaCatalog,undefined);
  assert.equal(legacyResult.hainaRecords,undefined);
  await close();
  close = async () => {};
  service = await startService();
  const callsBeforeReplay = channelCalls;
  const webBeforeReplay = webReads.length;
  assert.equal((await task(await exact(exactId,exactInput),true)).id,reading.id);
  assert.deepEqual(events(await task(await request("/tasks/"+reading.id))),events(readDone));
  assert.equal((await task(await request("/tasks/"+paused.id))).id,paused.id);
  assert.equal((await task(await submit(confirmId,input,true,paused),true)).id,paused.id);
  assert.equal((await task(await submit(messageId,business),true)).id,id);
  assert.equal((await task(await submit(firstReplyId,firstReply,true,clarification),true)).id,clarification.id);
  assert.deepEqual(events(await task(await request("/tasks/"+clarification.id))),events(clarified));
  assert.equal((await submit(confirmId,{...input,evidenceGap:"different"},true,paused)).status,409);
  assert.deepEqual(events(await task(await request("/tasks/"+paused.id))),events(continued));
  await delay(200);
  assert.equal(channelCalls,callsBeforeReplay);
  assert.equal(webReads.length,webBeforeReplay);
  t.diagnostic("HTTP and worker reopened on the same isolated PostgreSQL storage without replaying work");
});
