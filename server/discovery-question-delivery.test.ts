import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createPaperQuestionMembersInProcessBoundary} from "./discovery-question-membership-inprocess";
import {paperQuestionMembersPermission,type PaperQuestionMembersVerifiedContext} from "./discovery-question-membership-contract";
import {questionKeyFor,type QuestionMembershipResult} from "./discovery-question-membership";
import {chatHomeInProcessDiscoveryClient,resolveChatHomeMaterials} from "./chat-home-materials";
import {createRecipeMembershipService} from "./discovery-question-membership-recipes";
import {createAuthoritativeRecipeMemberMappingAuthority} from "./discovery-question-membership-mapping";

function fixture() {
  const scope={accountId:randomUUID(),workspaceId:randomUUID()};
  const source={namespace:"unit",paperId:"P1",rqId:"RQ1",revision:"source-a" as string|null};
  const binding={questionKey:questionKeyFor(source)!,questionVersion:"q1",source,catalogue:{generation:"g1",revision:"r1"}};
  const context:PaperQuestionMembersVerifiedContext={...scope,callerId:"unit",authorizationScope:scope,
    permissions:[paperQuestionMembersPermission],authorizationRevision:"grant-a",publication:{...binding.catalogue},issuedAt:10,expiresAt:30};
  const result:QuestionMembershipResult={
    status:"authoritative",binding,authorizationScope:scope,
    authorizationBinding:{...scope,authorizationScope:scope,authorizationRevision:"grant-a",publication:{...binding.catalogue}},
    members:[{datasetId:"data-a",datasetVersion:"edition-1",paperUsageKey:"use-a"},
      {datasetId:"data-a",datasetVersion:"edition-1",paperUsageKey:"use-b"}],
    page:{complete:true,terminalPage:true,emptySetConfirmed:false,authoritativeTotal:1},
    evidence:{pagesRead:1,duplicateRows:0,projectionComplete:true,safeIssues:[]},
  };
  const state={now:15,revoked:false,calls:0,afterRead:()=>{}};
  const boundary=createPaperQuestionMembersInProcessBoundary({now:()=>state.now,allowUnknownSourceRevision:true,
    callerAuthority:{async resolve(){
      return state.revoked?{state:"revoked"}:{state:"verified",context:structuredClone(context)};
    }},
    service:{async readVerified(){
      state.calls++;
      state.afterRead();
      return structuredClone(result);
    }},
  });
  const call=boundary.createCall("unit-session");
  return {binding,scope,context,result,state,boundary,read:(signal?:AbortSignal)=>boundary.handle(
    {binding,authorizationScope:scope},call,{signal})};
}

test("same-question delivery rechecks expiry, revocation, scope and publication after an asynchronous read",async()=>{
  for (const change of ["expired","revoked","revision","workspace","head","stale-receipt"]){
    const f=fixture();
    f.state.afterRead=()=>{
      if(change==="expired")f.state.now=f.context.expiresAt;
      if(change==="revoked")f.state.revoked=true;
      if(change==="revision")f.context.authorizationRevision="grant-b";
      if(change==="workspace")f.context.workspaceId=randomUUID();
      if(change==="head")f.context.publication.revision="r2";
      if(change==="stale-receipt")f.result.authorizationBinding!.authorizationRevision="grant-old";
    };
    const outcome=await f.read();
    assert.equal(outcome.ok,false,change);
    assert.doesNotMatch(JSON.stringify(outcome),/data-a|use-a|edition-1/);
  }
  const wrong=fixture();
  wrong.context.publication.generation="older";
  assert.equal((await wrong.read()).http,409);
  assert.equal(wrong.state.calls,0);
  const f=fixture(),abort=new AbortController();
  f.state.afterRead=()=>abort.abort();
  await assert.rejects(f.read(abort.signal),{name:"AbortError"});
});

test("partial or filtered question receipts cannot claim complete or manufacture an authoritative empty page",async()=>{
  for (const status of ["partial","filtered"] as const){
    const f=fixture();
    f.result.status=status;
    assert.equal((await f.read()).ok,false);
    f.result.page.complete=false;
    f.result.page.emptySetConfirmed=true;
    assert.equal((await f.read()).ok,false);
  }
  const f=fixture();
  f.result.page.nextCursor="unexpected";
  assert.equal((await f.read()).ok,false);
  const empty=fixture();
  empty.result.status="authoritative_zero";
  empty.result.members=[];
  empty.result.page={complete:true,terminalPage:true,emptySetConfirmed:true,authoritativeTotal:0};
  assert.equal((await empty.read()).ok,true);
  empty.result.paperListedMaterials=[{name:"Unverified name",versionStatus:"unverified"}];
  assert.equal((await empty.read()).ok,false);
});

test("unknown source revisions can return licensed names but cannot deliver a verified usage",async()=>{
  const f=fixture();
  f.binding.source.revision=null;
  f.result.status="partial";
  f.result.page={complete:false,terminalPage:false,emptySetConfirmed:false};
  f.result.paperListedMaterials=[{name:"Licensed name",versionStatus:"unverified"}];
  const outcome=await f.read();
  assert.ok(outcome.ok);
  assert.deepEqual(outcome.body.members,[]);
  assert.deepEqual(outcome.body.paperListedMaterials,f.result.paperListedMaterials);
  assert.equal(outcome.body.page.complete,false);
  assert.equal(outcome.body.page.authoritativeTotal,undefined);
});

test("authorized current question keeps both usage keys for one exact edition without claiming spatial counts",async()=>{
  const f=fixture();
  const discovery=chatHomeInProcessDiscoveryClient({boundary:f.boundary,sessionRef:()=>"unit-session"});
  const material=await resolveChatHomeMaterials({scope:f.scope,discovery,signal:new AbortController().signal,
    item:{...f.binding,title:"Unit",upstreamQuestionVersion:"bound",grid:{scheme:"h3",level:2},authorizationScope:f.scope}});
  assert.deepEqual(material.members,f.result.members);
  assert.equal(material.complete,true);
  assert.deepEqual(material.counts,{materials:1,locatedMaterials:null,cells:null});
});

test("same-question paging requires consistent versions, scope, totals and terminal cursor",async()=>{
  async function run(mode:"ok"|"repeat"|"scope"|"head"|"total"|"missing"){
    const f=fixture();
    let calls=0;
    const material=await resolveChatHomeMaterials({
      scope:f.scope,signal:new AbortController().signal,
      item:{...f.binding,title:"Unit",upstreamQuestionVersion:"bound",grid:{scheme:"h3",level:2},authorizationScope:f.scope},
      discovery:{async fetchPage({cursor}){
        calls++;
        if(!cursor)return {binding:f.binding,authorizationScope:f.scope,members:f.result.members.slice(0,1),
          page:{complete:false,terminalPage:false,nextCursor:"second",emptySetConfirmed:false,authoritativeTotal:1}};
        assert.equal(cursor,"second");
        if(mode==="missing")throw Error("cut");
        const next=structuredClone(f.binding);
        if(mode==="head")next.catalogue.revision="unexpected";
        return {binding:next,authorizationScope:mode==="scope"?{...f.scope,workspaceId:randomUUID()}:f.scope,
          members:f.result.members.slice(1),page:{complete:mode!=="repeat",terminalPage:mode!=="repeat",
            emptySetConfirmed:false,authoritativeTotal:mode==="total"?2:1,...(mode==="repeat"?{nextCursor:"second"}:{})}};
      }},
    });
    assert.equal(calls,2);
    return material;
  }
  const whole=await run("ok");
  assert.equal(whole.members.length,2);
  assert.equal(whole.counts.materials,1);
  for(const mode of ["repeat","total","missing"] as const){
    const partial=await run(mode);
    assert.equal(partial.complete,false);
    assert.equal(partial.counts.materials,null);
  }
  for(const mode of ["scope","head"] as const)await assert.rejects(run(mode),{status:503});
});

test("a recipe cannot authorize an edition by DOI or stale mapping, and never certifies the full domain",async()=>{
  async function run(mode:"exact"|"absent"|"wrong-head"|"expired"|"late"|"other-source"){
    const {binding,context,scope,state}=fixture();
    const {callerId,accountId,workspaceId,authorizationRevision,publication,permissions}=context;
    const auth={callerId,accountId,workspaceId,authorizationRevision,publication,permissions,authorizationScope:scope};
    const recipe={dataset_id:"D1",ds_key:"doi:10.1234/unit",identity_kind:"doi"};
    let lookups=0;
    const service=createRecipeMembershipService({now:()=>state.now,
      authorizationAuthority:{async recheck(){return {state:"active",authorization:{...auth,...binding,expiresAt:25}};}},
      bindingAuthority:{async current(){if(mode==="late")state.now=26;return {state:"active",binding};}},
      capability:{async callSearchRecipes(){
        state.calls++;
        const input={paper_id:binding.source.paperId,rq_id:binding.source.rqId};
        return {content:[{type:"text",text:JSON.stringify({
          status:"ok",tool:"search_recipes",input,source_revision:mode==="other-source"?"source-b":binding.source.revision,
          recipe:{...input,n_members:1,members:[recipe]},
        })}]};
      }},
      mappingAuthority:createAuthoritativeRecipeMemberMappingAuthority({async lookup(){
        lookups++;
        if(mode==="absent")return {state:"absent"};
        if(mode==="expired")state.now=21;
        return {state:"records",records:[{recipe,
          binding:mode==="wrong-head"?{...binding,catalogue:{...binding.catalogue,revision:"old"}}:binding,
          authorization:{...auth,expiresAt:20},datasetId:"dataset",datasetVersion:"exact-v2",paperUsageKey:"usage-1"}]};
      }}),
    });
    const result=await service.readVerified(context,{binding,authorizationScope:scope});
    assert.equal(result.page.complete,false);
    assert.equal(result.page.authoritativeTotal,undefined);
    return {result,lookups,calls:state.calls};
  }
  const exact=await run("exact");
  assert.equal(exact.result.status,"partial");
  assert.deepEqual(exact.result.members,[{datasetId:"dataset",datasetVersion:"exact-v2",paperUsageKey:"usage-1"}]);
  for(const mode of ["absent","wrong-head","expired","other-source","late"] as const){
    const {result,lookups,calls}=await run(mode);
    assert.deepEqual(result.members,[],mode);
    if(mode==="late")assert.equal(calls,0);
    if(mode==="other-source"||mode==="late")assert.equal(lookups,0);
  }
});
