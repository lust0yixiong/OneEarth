import {createHash,randomBytes,randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import express,{type Request,type Response,type Router} from "express";
import type {AccessQuery,AccessCatalogues} from "../src/domain/data-access";
import type {ComparisonList,ComparisonPair,ComparisonRelation,ComparisonRequest,ComparisonView} from "../src/domain/research-object";
import {comparisonHash,comparisonId,comparisonUUID,onlyFields,validComparisonRequest} from "../src/domain/comparison-wire";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {accountsEnabled,accountRequest} from "./account-ownership";
import type {dataAccessIndex} from "./data-access";
import {ComparisonFailure,comparisonSource,type ComparisonStamp,type ComparisonProof,type EntryQuery,type HomeArc} from "./runtime-comparison-source";

type Ticket={public:string;internal:string};
type Entry={
 id:string;owner:string;query:EntryQuery;indexRevision:number;stamp:ComparisonStamp;proof:ComparisonProof;until:number;
};
type Page={type:"list";arcs?:Map<string,HomeArc>;entry:Entry;version:string;relations:ComparisonRelation[];next?:Ticket};
type View={type:"view";homeArc?:HomeArc;entry:Entry;version:string;entryVersion:string;relation:ComparisonRelation;mode:"entry"|"expanded";
 current:ComparisonPair;original:ComparisonPair;expandable:boolean;revision:number;next?:Ticket};
type Receipt={owner:string;from:ComparisonRequest;scopeId:string;version:string;revision:number;until:number};
const token=()=>randomBytes(32).toString("hex");
const ticket=(internal?:string)=>internal?{public:token(),internal}:undefined;
function fail(status:ComparisonFailure["status"]):never{throw new ComparisonFailure(status);}
function operator(req:Request,res:Response,conversationId:string){
 if(accountsEnabled()||accountRequest.getStore()||res.locals.accountPrincipal||req.get("x-oneearth-workspace")!==undefined)fail(403);
 if(["authorization","x-oneearth-map-purpose","x-oneearth-spatial-map-token","x-oneearth-haina-revision",
   "x-oneearth-discovery-projection-token","x-oneearth-discovery-comparison-token"].some(k=>req.get(k)!==undefined))fail(400);
 const key=req.get(workspaceDiscoveryAccessHeader);
 if(!comparisonUUID(conversationId)||!comparisonHash(key))fail(404);
 return createHash("sha256").update(JSON.stringify(["public","comparison-geo",conversationId,key])).digest("hex");
}
function conditions(q:AccessQuery):EntryQuery|undefined{
 const f=q.scope;
 if(!onlyFields(q,["section","query","type","source","page","limit","comparison","scope","capability"])||
  q.section!=="clues"||q.source!==""&&q.source!=="paper"||!q.query.trim()||q.capability!==undefined&&q.capability!=="")return;
 if(f!==undefined&&(!onlyFields(f,["need","type","source","place","period","utcWindow","depth","maxDem"])||
  f.need!==-1||f.type!==q.type||f.source!==q.source||f.place!==""||f.period!==null||f.depth!==null||f.maxDem!==null||f.utcWindow!=null))return;
 return {section:"clues",source:q.source,query:q.query.trim(),type:q.type};
}
function requestLifetime(res:Response){
 const controller=new AbortController(),stop=()=>controller.abort();
 res.once("close",stop);
 return {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),done:()=>res.off("close",stop)};
}
const codes={400:"INVALID",403:"FORBIDDEN",404:"NOT_FOUND",409:"CHANGED",410:"EXPIRED",503:"UNAVAILABLE"};
function failure(error:unknown):ComparisonFailure["status"]{
 if(error instanceof ComparisonFailure)return error.status;
 const status=(error as {status?:unknown})?.status;
 return status===403||status===409||status===410||status===404?status:503;
}

// The caller holds opaque handles, never the actual authority or a member list.
// Restart or eviction expires a handle. No archived view can recreate a grant.
export function runtimeComparisons(index:Pick<ReturnType<typeof dataAccessIndex>,"highlightDomain"|"currentRevision">,status:()=>AccessCatalogues,
 refresh:()=>void|Promise<void>,source:ReturnType<typeof comparisonSource>){
 const scopes=new Map<string,Page|View>(),receipts=new Map<string,Receipt>(),pending=new Set<string>();
 function prune(){
  const now=Date.now();
  for(const [id,scope] of scopes)if(scope.entry.until<=now)scopes.delete(id);
  for(const [id,receipt] of receipts)if(receipt.until<=now)receipts.delete(id);
 }
 function issue(scope:Page|View){
  const id=randomUUID();
  if(scopes.size>=512)scopes.delete(scopes.keys().next().value!);
  scopes.set(id,scope);return id;
 }
 function get(id:string,owner:string){
  const found=scopes.get(id);
  if(!found)fail(410);
  if(found.entry.owner!==owner)fail(404);
  if(found.entry.until<=Date.now())fail(410);
  return found;
 }
 function current(revision:number){
  const paper=status().paper;
  if(index.currentRevision()!==revision)fail(409);
  if(paper.state!=="ready"||!paper.revision)fail(503);
  return paper.revision;
 }
 async function bind(query:EntryQuery,revision:number,signal:AbortSignal,entry?:Entry){
  const paper=current(revision);
  function select(ids?:string[]){
   const rows=index.highlightDomain({...query,page:0,limit:1,...(ids&&{ids})},"paper");
   if(!rows)fail(503);
   const assets=new Map(rows.map(row=>[row.assetId,row.datasetId]));
   if(assets.size!==rows.length)fail(503);
   return assets;
  }
  const assets=query.entryPoint==="home"?select:select();
  const snap=await source.resolve(query,entry?.id??randomUUID(),assets,paper,signal,entry?.stamp);
  if(current(revision)!==paper)fail(409);
  return snap;
 }
 function confirmed(entry:Entry,owner:string,signal:AbortSignal){
  signal.throwIfAborted();
  if(entry.owner!==owner)fail(404);
  if(entry.until<=Date.now()||Date.parse(entry.stamp.expiresAt)<=Date.now())fail(410);
  if(current(entry.indexRevision)!==entry.stamp.head.revision)fail(409);
 }
 function fields(scope:Page|View,scopeId:string){
  return {state:"ready" as const,scopeId,version:scope.version,head:scope.entry.stamp.head,coverageRevision:scope.entry.stamp.coverageRevision,
   expiresAt:new Date(scope.entry.until).toISOString(),...(scope.next?{nextCursor:scope.next.public}:{})};
 }
 async function list(req:Request,res:Response,q:AccessQuery,revision:number):Promise<ComparisonList>{
  const life=requestLifetime(res);
  try{
   const c=q.comparison,query=conditions(q);
   if(!query||!onlyFields(c,["conversationId","cursor"])||!comparisonUUID(c.conversationId)||
     c.cursor!==undefined&&!comparisonId(c.cursor)||Object.keys(req.query).length)return {state:"unsupported"};
   const identity=()=>operator(req,res,c.conversationId);
   const owner=identity();
   prune();
   let prior:Page|undefined,priorId:string|undefined;
   if(c.cursor){
    for(const [id,page] of scopes)if(page.type==="list"&&page.next?.public===c.cursor){prior=page;priorId=id;break;}
    if(!prior||prior.entry.owner!==owner||!isDeepStrictEqual(prior.entry.query,query)||prior.entry.indexRevision!==revision)fail(410);
   }
   const snap=await bind(query,revision,life.signal,prior?.entry);
   const {proof,result}=await source.read(snap,{action:"list",cursor:prior?.next?.internal},life.signal,prior?.entry.proof);
   if(!("relations" in result))fail(503);
   const entry=prior?.entry??{id:snap.entryScopeId,owner,query,indexRevision:revision,stamp:snap.stamp,proof,
    until:Math.min(Date.now()+600000,Date.parse(proof.expiresAt))};
   confirmed(entry,identity(),life.signal);
   if(prior&&priorId&&scopes.get(priorId)!==prior)fail(409);
   const relations=[...(prior?.relations??[]),...result.relations];
   if(new Set(relations.map(r=>r.relationId)).size!==relations.length||relations.length*2>proof.total)fail(409);
   const page:Page={type:"list",entry,version:prior?.version??token(),relations,next:ticket(result.nextCursor)};
   const pageId=priorId??issue(page);
   scopes.set(pageId,page);
   return {...fields(page,pageId),relations:result.relations};
  }catch(e){
   const code=failure(e);
   return {state:code===409||code===410?"expired":code===403||code===400?"unsupported":"unavailable"};
  }finally{life.done();}
 }
 async function act(input:ComparisonRequest,identity:()=>string,signal:AbortSignal):Promise<ComparisonView>{
  const owner=identity(),id=input.actionId;
  if(pending.has(id))fail(409);
  const receipt=receipts.get(id);
  if(receipt&&receipt.owner!==owner)fail(404);
  if(receipt){
   const prior=receipt.from;
   if(input.kind!=="read"||input.scopeId!==prior.scopeId||input.version!==prior.version||
     input.relationId!==prior.relationId||input.memberIds||input.cursor)fail(409);
  }
  // A bare read is reconciliation only. Never manufacture a new receipt for
  // a request that was lost before it reached the admission boundary.
  if(!receipt&&input.kind==="read"&&!input.cursor&&!input.memberIds)fail(404);
  const priorId=receipt?.scopeId??input.scopeId,prior=get(priorId,owner),entry=prior.entry;
  if(prior.version!==(receipt?.version??input.version)||receipt&&(prior.type!=="view"||prior.revision!==receipt.revision))fail(409);
  const relation=prior.type==="list"?prior.relations.find(r=>r.relationId===input.relationId):prior.relation;
  if(!relation||relation.relationId!==input.relationId)fail(404);
  if(prior.type==="list"?input.kind!=="open":input.kind==="open")fail(409);
  if(input.kind==="expand"&&(prior.type!=="view"||prior.mode!=="entry"||!prior.expandable))fail(403);
  if(input.kind==="return"&&(prior.type!=="view"||prior.mode!=="expanded"))fail(409);
  if(input.cursor&&input.cursor!==prior.next?.public)fail(410);
  const mode=input.kind==="expand"?"expanded":input.kind==="return"||prior.type==="list"?"entry":prior.mode;
  const pair=prior.type==="list"?relation.memberIds:input.kind==="return"?prior.original:prior.current;
  if(input.memberIds&&!isDeepStrictEqual(pair,input.memberIds))fail(409);
  pending.add(id);
  try{
   await refresh();signal.throwIfAborted();
   confirmed(entry,identity(),signal);
   const snap=await bind(entry.query,entry.indexRevision,signal,entry);
   const {result,studies,positions}=await source.read(snap,{action:input.kind,mode,relationId:relation.relationId,
    relationVersion:relation.relationVersion,...(input.cursor?{cursor:prior.next!.internal}:{memberIds:pair})},signal,entry.proof);
   if(!("endpoints" in result))fail(503);
   const homeArc=prior.type==="list"?prior.arcs?.get(relation.relationId):prior.homeArc;
   if(entry.query.entryPoint==="home"){
    if(!homeArc || result.endpoints.some(ep=>ep.assetId!==homeArc.asset))fail(409);
    if(input.kind==="open"||input.kind==="return"){
     if(!isDeepStrictEqual(homeArc.uses,positions)||result.endpoints.some((ep,i)=>ep.cell!==homeArc.cells[i]))fail(409);
    }
   }
   confirmed(entry,identity(),signal);
   if(scopes.get(priorId)!==prior)fail(409);
   const currentPair:ComparisonPair=[result.endpoints[0].memberId,result.endpoints[1].memberId];
   const entryVersion=prior.type==="view"?prior.entryVersion:token();
   const view:View=receipt&&prior.type==="view"?prior:{
    type:"view",homeArc,entry,relation,mode,current:currentPair,original:relation.memberIds,
    expandable:result.actions.includes("expand"),next:ticket(result.nextCursor),entryVersion,
    version:mode==="entry"?entryVersion:prior.type==="view"&&prior.mode==="expanded"?prior.version:token(),
    revision:prior.type==="view"?prior.revision+1:1};
   if(!receipt){prune();if(receipts.size>=4096)fail(503);}
   const scopeId=prior.type==="view"?priorId:issue(view);
   if(receipt){
    if(prior.next?.internal!==result.nextCursor)fail(409);
   }else{
    scopes.set(scopeId,view);
    receipts.set(id,{owner,from:input,scopeId,version:view.version,revision:view.revision,until:entry.until});
   }
   return {...fields(view,scopeId),mode,relationId:relation.relationId,relationVersion:relation.relationVersion,
    ...(studies&&{studies}),endpoints:result.endpoints,groups:result.groups,actions:result.actions,receipt:{actionId:id,revision:view.revision}};
  }finally{pending.delete(id);}
 }
 function routes(router:Router){
  router.post("/api/workspaces/:conversationId/comparisons/home",express.json({limit:"1kb"}),async(req,res)=>{
   res.set("Cache-Control","no-store");
   const life=requestLifetime(res);
   try{
    if(!req.is("application/json")||!onlyFields(req.body,[])||Object.keys(req.query).length)fail(400);
    const identity=()=>operator(req,res,req.params.conversationId);
    const owner=identity();
    await refresh();life.signal.throwIfAborted();
    const query:EntryQuery={entryPoint:"home",query:"",section:"clues",type:"",source:"paper"};
    const indexRevision=index.currentRevision();
    const snap=await bind(query,indexRevision,life.signal);
    const {proof,result}=await source.read(snap,{action:"home"},life.signal);
    if(!("relations" in result)||!result.arcs||result.nextCursor)fail(503);
    const entry:Entry={id:snap.entryScopeId,owner,query,indexRevision,stamp:snap.stamp,proof,
      until:Math.min(Date.now()+600000,Date.parse(proof.expiresAt))};
    confirmed(entry,identity(),life.signal);
    const page:Page={type:"list",entry,version:token(),relations:result.relations,
      arcs:new Map(result.arcs.map(arc=>[arc.relationId,arc]))};
    const pageId=issue(page);
    if(!res.destroyed)res.json({...fields(page,pageId),relations:page.relations,arcs:result.arcs.map(({relationId,cells})=>({relationId,cells}))});
   }catch(error){
    const code=failure(error);
    if(!res.destroyed)res.status(code).json({code:"COMPARISON_"+codes[code],error:"当前跨地对照无法核验。"});
   }finally{life.done();}
  });
  router.post("/api/workspaces/:conversationId/comparisons",express.json({limit:"8kb"}),async(req,res)=>{
   res.set("Cache-Control","no-store");
   const life=requestLifetime(res);
   try{
    if(!req.is("application/json")||!validComparisonRequest(req.body)||Object.keys(req.query).length)fail(400);
    const view=await act(req.body,()=>operator(req,res,req.params.conversationId),life.signal);
    if(!res.destroyed)res.json(view);
   }catch(error){
    const code=failure(error);
    if(!res.destroyed)res.status(code).json({code:"COMPARISON_"+codes[code],error:"对照范围或授权无法核实。"});
   }finally{life.done();}
  });
 }
 return {list,routes};
}
