import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID,randomBytes} from "node:crypto";
import express from "express";
import {advanceSession} from "./advance-session.fixture";
import {request} from "./advance-request.fixture";
import {agUiWorkbench} from "./ag-ui-workbench";
import {researchAdvanceRoutes} from "./research-advance";
import {currentArchiveReader} from "./account-ownership";
import {readAgUiInput} from "./ag-ui-input";
import {createClarificationPrompt} from "../src/domain/clarification";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";

test("opposing answers to one stored confirmation consume its claim once and leave the losing child unused",{timeout:15000},async t=>{
  const {pool,db,chat,operations,newThread,asReader}=await advanceSession(t);
  const threadId=await newThread(),original=randomUUID(),turnId=randomUUID();
  const config={executor:"codex",provider:"deepseek",model:"deepseek-flash"};
  const context={filters:emptyFilters(),selection:null,citation:null,caseId:null,gridSystem:"h3",layer:"all",
    camera:{center:[0,0],zoom:1,reason:"test"},workspaceView:{version:1,surface:"earth",
      activeLayer:{id:"gfs-wind",title:"风场",status:"ready",controls:[{id:"level",label:"高度",ordered:false,
        current:{id:"10m",label:"十米"},options:[{id:"10m",label:"十米"},{id:"250hPa",label:"250 hPa"}]}]}}};
  const wire=(runId:string,turn:string,content:string,optionId?:string)=>({
    runId,threadId,protocolVersion:"1.0",messages:[{id:turn,role:"user",content}],state:{},context:[],tools:[],
    ...(optionId?{resume:[{interruptId:original,status:"resolved",payload:{optionId}}]}:{}),
    forwardedProps:{oneearth:{version:1,submission:{config,context,...(optionId?{previousTaskId:original}:{})}}},
  });
  const input=readAgUiInput(wire(original,turnId,"设置高度"));
  const admitted=await asReader(0,()=>chat.admit(original,input.body,4,{threadId,turnId,fingerprint:input.fingerprint}));
  assert.equal(admitted?.started,true);
  const question="确认切换到 250 hPa？";
  const prompt=createClarificationPrompt("confirmation",question)!;
  assert.equal(await chat.finish(original,"complete",{result:{message:question,clarification:true,clarificationPrompt:prompt,
    workspacePending:{question,proposedAction:{kind:"set-control",layerId:"gfs-wind",controlId:"level",valueId:"250hPa"},
      proposalOrigin:{layerId:"gfs-wind",controlId:"level",valueId:"10m"}}}}),true);
  const before=await chat.terminal(original);
  assert.equal((await chat.agUiPending(threadId))?.id,original);
  const app=express();
  app.use(express.json());
  researchAdvanceRoutes(app,pool,()=>currentArchiveReader());
  const head=()=>asReader(0,()=>request(app,"GET","/api/workspaces/"+threadId+"/advance"));
  const waiting=await head();
  assert.equal(waiting.status,409);
  assert.equal(JSON.parse(waiting.body).code,"ADVANCE_PENDING");
  const tasks={chat,operations,get:chat.get,terminal:chat.terminal} as unknown as Parameters<typeof agUiWorkbench>[1];
  let arrivals=0,release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const executions:string[]=[];
  // The two readers have both validated the original card. No map,
  // provider or worker action is performed by this fixed reply.
  const channel=await agUiWorkbench(app,tasks,async(id)=>{
    if(++arrivals===2)release();
    await gate;
    return {kind:"foreground",async run(){
      executions.push(id);
      return {kind:"reply",payload:{result:{message:"已收到本轮选择。"}}};
    }};
  });
  t.after(()=>channel.close());
  const replies=[wire(randomUUID(),randomUUID(),"确认执行","approve"),wire(randomUUID(),randomUUID(),"不执行","decline")];
  const outcomes=await Promise.all(([0,1] as const).map(index=>asReader(index,()=>request(app,"POST","/api/ag-ui",
    replies[index],{[workspaceDiscoveryAccessHeader]:randomBytes(32).toString("hex")}))));
  assert.equal(arrivals,2);
  assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
  const winning=outcomes.findIndex(r=>r.status===200),winner=replies[winning],loser=replies[1-winning];
  assert.deepEqual(executions,[winner.runId]);
  assert.equal(await chat.get(loser.runId),undefined);
  assert.equal((await chat.get(winner.runId))?.status,"complete");
  assert.deepEqual(await chat.terminal(original),before);
  assert.equal((await chat.agUiInterrupt(original))?.resumedBy,winner.runId);
  assert.equal(await chat.agUiPending(threadId),undefined);
  const result=await db.query("SELECT parent_task_id,answer_id FROM runtime_clarification_answers");
  assert.deepEqual(result.rows,[{parent_task_id:original,answer_id:winner.runId}]);
  const empty=await db.query(`SELECT 1 FROM runtime_advance_acceptances WHERE run_id=$1
    UNION ALL SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1
    UNION ALL SELECT 1 FROM runtime_agui_runs WHERE id=$1
    UNION ALL SELECT 1 FROM runtime_model_budgets WHERE task_id=$1
    UNION ALL SELECT 1 FROM runtime_model_request_receipts WHERE execution_task_id=$1`,[loser.runId]);
  assert.equal(empty.rows.length,0);
  const after=await head();
  assert.equal(after.status,200);
  const state=JSON.parse(after.body);
  assert.equal(state.effectiveParent,winner.runId);
  assert.equal(state.advanceProof.version,"4");
  t.diagnostic(JSON.stringify({preflights:arrivals,status:outcomes.map(row=>row.status),executions:executions.length,
    claims:result.rows.length,loserRows:empty.rows.length,headVersion:state.advanceProof.version}));
});
