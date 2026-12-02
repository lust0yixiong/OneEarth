import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import test from "node:test";
import express from "express";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader,readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {agUiWorkbench} from "./ag-ui-workbench";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeActionLoop} from "./runtime-action-loop";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import type {RuntimeServices} from "./runtime-turn";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {workTasks} from "./task-store";
import {workspaceResearchStateStore} from "./workspace-research-state";

const database=process.env.ONEEARTH_RESEARCH_EVIDENCE_TEST_DATABASE_URL;
const directoryUrl="https://catalogue.example.test/";
const title="Suspended matter sampler profiles";
const referenceText="Freshwater river grab samples report suspended sediment mass concentration (mg/L), 0–2 m below the water surface, Basin A, 2018–2020.";
const distractorText="Airborne factory dust samples report particle mass concentration (mg/m³), 0–2 m above the dry factory floor, 2018–2020.";
const referenceDescription=referenceText+" More details are in the site handbook. /private/tmp/fixture-locator.";
const queryByScenario={
  documented:"请找一个可核对的公开来源，用于与河流水样的悬浮泥沙浓度比较。给出入口和已知可比范围。",
  noSuitableRecord:"请挑一个公开来源，用于与另一组河流水样的悬浮泥沙浓度比较。给出入口和已知可比范围。",
  unavailable:"请帮忙核对一例公开的河流悬浮泥沙采样资料及入口。",
};
const searchByScenario={
  documented:"公开河流淡水 悬浮泥沙质量浓度 mg/L 0–2 m 水深 采样 数据",
  noSuitableRecord:"另一组淡水河流悬浮泥沙质量浓度采样 公开数据",
  unavailable:"公开河流悬浮泥沙采样记录及说明",
};
type Scenario=keyof typeof queryByScenario;
type SourceCase={items:Array<{id:number;description:string;version:string;reported?:boolean}>;status:"done"|"failed"};

const sources:Record<Scenario,SourceCase>={
  documented:{status:"done",items:[
    {id:31,description:distractorText,version:"A"},
    {id:32,description:"",version:""},
    {id:33,description:referenceDescription,version:"2024.2",reported:true},
  ]},
  noSuitableRecord:{status:"done",items:[
    {id:31,description:distractorText,version:"A"},
    {id:32,description:"",version:""},
  ]},
  unavailable:{status:"failed",items:[]},
};

test("older discovery snapshots remain title-only; catalogue fields cannot become observation receipts",()=>{
  const old={batchId:randomUUID(),query:"原目录",complete:true,items:[{id:"old",kind:"dataset",source:"目录",title}]};
  assert.deepEqual(readWorkspaceDiscoveryResult(old),old);
  assert.equal(readWorkspaceDiscoveryResult({...old,items:[{...old.items[0],catalogue:{level:"observation-file"}}]}),undefined);
  const newItem={...old.items[0],catalogue:{level:"catalogue-metadata",description:referenceText,rawRows:[42]}};
  assert.deepEqual(readWorkspaceDiscoveryResult({...old,items:[newItem]})?.items[0].catalogue,
    {level:"catalogue-metadata",description:referenceText});
});

test("unscoped public sourcing uses one actual A2A result or reports the recorded evidence gap",
  {skip:!database,timeout:35_000},async t=>{
  assert.ok(database);
  const uri=new URL(database);
  assert.equal(uri.hostname,"127.0.0.1");
  assert.match(uri.pathname,/^\/oneearth_research_evidence_test_[a-f0-9]+$/);
  const env=new Map<string,string|undefined>();
  const set=(key:string,value:string)=>{env.set(key,process.env[key]);process.env[key]=value;};
  set("ONEEARTH_RUNTIME_DATABASE_URL",database);
  set("ONEEARTH_EXECUTOR_LOOP_ENABLED","true");
  set("DEEPSEEK_API_KEY","FIXTURE_ONLY");
  t.after(()=>{for(const [key,value] of env){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  const requests=new Map<string,number>(),providerInputs=new Map<string,RuntimeActionPublicInput[]>();
  const tasks=await postgresTaskStore("runtime"),research=await workspaceResearchStateStore();
  const app=express();
  app.use(express.json({type:["application/a2a+json","application/json"]}));
  app.post("/message:send",(req,res)=>{
    const message=req.body.message;
    const {kind,input}=message.parts[0].data;
    assert.equal(kind,"oneearth.discovery.request.v1");
    assert.equal(input.scope.selection,null);
    assert.equal(input.runtimeWebToolGrant,undefined);
    assert.equal(input.deepseekTools.search,false);
    assert.equal(input.deepseekTools.fetch,false);
    const query=input.query;
    requests.set(query,(requests.get(query)??0)+1);
    const scenario=(Object.keys(searchByScenario) as Scenario[]).find(key=>searchByScenario[key]===query);
    assert.ok(scenario);
    const selected=sources[scenario],taskId=randomUUID();
    const result={
      plan:{},papers:[],searches:[],issues:selected.status==="failed"?["固定目录暂不可用。"]:[],
      sourceStatus:[{source:"固定目录",status:selected.status,count:selected.items.length,detail:""}],
      haina:selected.items.map(r=>({kind:"dataset",id:"haina:"+r.id,source:"固定目录",title,url:directoryUrl+r.id,
        description:"Generic sampler catalogue projection",type:"水文资料",
        ...(r.reported?{profile:{coverage:"Basin A",catalogYears:[2018,2020]}}:{})})),
      hainaRecords:selected.items.map(r=>({id:r.id,version:r.version,description:r.description,dataAddress:"/private/tmp/forbidden-data"})),
    };
    // Empty source descriptions remain unknown rather than being filled from a local fixture.
    for(const row of result.haina){if(row.id==="haina:32")row.description="";}
    const artifacts=[{artifactId:taskId+":1",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result}}}]}];
    res.type("application/a2a+json").json({task:{id:taskId,contextId:taskId,
      status:{state:selected.status==="failed"?"TASK_STATE_FAILED":"TASK_STATE_COMPLETED"},artifacts}});
  });
  app.post("/responses",(req,res)=>{
    const [instructions,visible]=req.body.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n");
    const input=JSON.parse(visible) as RuntimeActionPublicInput;
    const scenario=(Object.keys(queryByScenario) as Scenario[]).find(key=>queryByScenario[key]===input.query);
    assert.ok(scenario);
    const logged=providerInputs.get(scenario)??[];
    logged.push(input);providerInputs.set(scenario,logged);
    assert.match(instructions,/用户的寻源请求可用于提议本轮获准的公开只读发现/u);
    assert.match(instructions,/不需要附件、地图选择或 targetRef/u);
    assert.match(instructions,/相似标题、字段、空间覆盖或同名平台号不能证明可比/u);
    assert.equal(input.capabilities.includes("find_materials"),true);
    assert.deepEqual(input.targets.ranges,{});
    assert.deepEqual(input.targets.catalogueQueries,{});
    const receipt=input.receipts[0];
    let decision:unknown;
    if(!receipt){
      assert.equal(input.phase,0);
      decision={kind:"operations",operations:[{action:{capability:"find_materials",query:searchByScenario[scenario]}}]};
    }else{
      assert.equal(input.phase,1);
      assert.equal(receipt.capability,"find_materials");
      if(receipt.capability!=="find_materials")throw Error("Expected actual discovery receipt");
      const returned=receipt.result;
      assert.ok(returned);
      const selected=returned.items.find(row=>row.catalogue?.description?.includes(referenceText));
      const unrelated=returned.items.find(row=>row.catalogue?.description===distractorText);
      const titleOnly=returned.items.find(row=>row.id==="haina:32");
      assert.ok(returned.items.every(row=>row.catalogue?.level==="catalogue-metadata"));
      if(returned.items.length){
        assert.ok(unrelated);
        assert.equal(titleOnly?.title,unrelated.title);
        assert.equal(titleOnly?.catalogue?.description,undefined);
      }
      assert.doesNotMatch(visible,/forbidden-data|fixture-locator/u);
      const message=selected
        ? "目录可核的候选入口 "+selected.url+"，登记版次 "+selected.catalogue?.version+"。目录声明 Basin A、2018–2020 年、距水面 0–2 m 的河流水样悬浮泥沙质量浓度（mg/L）；实际样本时空重叠和质控仍待核。"
        :returned.channels?.some(channel=>channel.status==="failed")
          ?"固定目录查询失败，本轮没有核到可用入口。"
          :"固定目录已返回线索，但目前没有能核实对应介质、变量及层次的对照来源。";
      decision={kind:"answer",message};
    }
    const text=JSON.stringify(decision);
    res.writeHead(200,{"Content-Type":"text/event-stream"}).end(
      "data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text})+
      "\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
  });
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  set("ONEEARTH_DISCOVERY_URL",origin);
  const fixtureTransport=((options: http.RequestOptions,reply:(r:http.IncomingMessage)=>void)=>
    http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port,path:"/responses"},reply)) as typeof https.request;
  const loop=await runtimeActionLoop(tasks,[],async()=>({}),undefined,fixtureTransport);
  const chat=await agUiWorkbench(app,tasks,(id,body,_case,_layer,key,sources)=>
    loop.prepare(id,body as RuntimeTurnInput,key!,research,sources));
  const services={tasks,coverage:()=>assert.fail("An unscoped find_materials must not read grid coverage")} as unknown as RuntimeServices;
  const runner=runtimeWorkerRunner(services,undefined,{operations:tasks.operations,runtimeActions:loop});
  const stop=await workTasks(tasks,runner.run,{maintenance:runner.maintenance});
  t.after(async()=>{
    await stop();await chat.close();
    server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
    await Promise.all([tasks.close(),research.close(),closeRuntimeModelCapacity()]);
  });

  for(const scenario of Object.keys(queryByScenario) as Scenario[]){
    const runId=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
    const response=await fetch(origin+"/api/ag-ui",{method:"POST",headers:{
      "Content-Type":"application/json","Accept":"text/event-stream",[workspaceDiscoveryAccessHeader]:randomBytes(32).toString("hex"),
    },body:JSON.stringify({runId,threadId,messages:[{id:turnId,role:"user",content:queryByScenario[scenario]}],
      tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission:{
        config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
        context:{caseId:null,gridSystem:"h3",layer:"all",filters:emptyFilters(),camera:{center:[0,0],zoom:1,reason:"无地理范围"},selection:null,citation:null},
      }}}}),signal:AbortSignal.timeout(12_000)});
    assert.equal(response.status,200,response.status===200?"":await response.text());
    const frames=(await response.text()).split("\n").filter(line=>line.startsWith("data: ")).map(line=>JSON.parse(line.slice(6)));
    assert.equal(frames.filter(frame=>frame.type==="RUN_FINISHED").length,1);
    assert.equal(frames.some(frame=>frame.type==="RUN_ERROR"),false);
    const persisted=await tasks.terminal(runId);
    const final=persisted?.result as {message:string;workspaceDiscoveries:Array<{items:unknown[]}>;answerNotes:{references:Array<{url:string}>}};
    const operations=await tasks.operations.listForRun(runId);
    assert.equal(operations.length,1);
    assert.equal(operations[0].kind,"discover-materials");
    assert.equal(requests.get(searchByScenario[scenario]),1);
    assert.equal(providerInputs.get(scenario)?.length,2);
    assert.equal(operations[0].status,scenario==="unavailable"?"failed":"complete");
    if(scenario==="documented"){
      assert.match(final.message,/catalogue\.example\.test\/33.*2024\.2.*仍待核/u);
      assert.ok(final.answerNotes.references.some(ref=>ref.url===directoryUrl+33));
      const original=providerInputs.get(scenario)?.[1].receipts[0];
      assert.equal(original?.capability,"find_materials");
      if(original?.capability==="find_materials"){
        const evidence=original.result?.items.find(item=>item.id==="haina:33")?.catalogue;
        assert.deepEqual(evidence?.catalogueYears,[2018,2020]);
        assert.equal(evidence?.reportedCoverage,"Basin A");
      }
    } else {
      assert.match(final.message,scenario==="unavailable"?/查询失败/u:/目前没有能核实/u);
      assert.doesNotMatch(final.message,/catalogue\.example\.test/u);
    }
  }
});
