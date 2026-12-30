import {browsePermit} from "./study-permit";
import {createHash} from "node:crypto";
import type {Pool} from "pg";
import {validPaperRecord,doiIdentifier,type PaperRecord} from "../src/domain/paper-record";
import {checkedSpatialGrants,GrantHeadMismatch,type SpatialGrantPublication} from "./spatial-grant-publication";
import type {StudyQuery,StudyPage,StudyGroup,StudyUse,PaperCurrentHead} from "./discovery-materials-contract";
import {studyHaina} from "./study-haina";
import type {HainaSnapshot} from "./spatial-grant-publication";
import {studyTopic} from "./study-topic";
import {translatedDirectory,sourceOf,publicCardSources} from "./translation-directory";
import {enqueueTranslations} from "./translation-store";
import {studyTranslationPolicy} from "./translation-policy";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const same=(a:PaperCurrentHead,b:PaperCurrentHead)=>a.generation===b.generation&&a.revision===b.revision;
type ResearchCell={topics:Map<string,number>;keys:Set<string>};
function requireStudy(ok:unknown):asserts ok {if(!ok)throw Error("研究用法与发布依据不一致");}
function questionRows(record:PaperRecord){
 const tab=record.need.tabs.filter(t=>t.kind==="table"&&t.label==="论文用法（本页）");
 if(tab.length!==1||!tab[0].rows?.length)return [];
 const questions=record.need.tabs.filter(t=>t.kind==="table"&&t.label==="论文中的研究问题与步骤");
 const use=tab[0].rows;
 const table=questions.length===1&&questions[0].rows;
 const aligned=record.assertionCatalogKind==="metadata-with-usage"&&table&&
  table.length===use.length&&table.every((r,i)=>r.length===3&&r[0]===use[i][0]&&r.every(v=>typeof v==="string"));
 const metadata=record.need.tabs.find(t=>t.kind==="table"&&t.label==="官方元数据");
 const year=Number(metadata?.rows?.find(r=>r[0]==="publication_year")?.[1]);
 return use.map((row,index)=>{
  const [paper,usage,variables,,paperId,usageId]=row;
  const texts=new Set<string>();
  if(aligned&&table)texts.add(String(table[index][1]).trim());
  for(const q of record.researchQuestions??[])if(q.paperId===paperId&&q.datasetId===usageId)texts.add(q.question.trim());
  for(const path of record.researchPaths??[])if(path.paperId===paperId&&path.members.some(m=>m.dsKey===record.dsKey&&m.datasetId===usageId))texts.add(path.question.trim());
  return {paperId,usageId,year,usage:String(usage||""),variables:String(variables||""),paper:String(paper||""),
   texts:[...texts].filter(t=>t.length>6&&t.length<=3000&&!/(?:…|\.\.\.)$/u.test(t))};
 });
}

// The key relates identical published questions. It confers no new grant on a dataset.
export function studyIndex(haina?:ReturnType<typeof studyHaina>){
 const related=new Map<string,Set<number>>();
 const groups=new Map<string,StudyGroup>(),cells=new Map<string,ResearchCell>();
 function add(record:PaperRecord,approved:SpatialGrantPublication["rows"][number]){
  requireStudy("centers" in approved.proof&&"datasetId" in approved&&record.id===approved.assetId&&record.dsKey===approved.datasetId&&
   validPaperRecord(record)&&!record.catalogSummary&&(!record.need.holding||record.need.holding.access==="public"));
  const doi=doiIdentifier(record.dsKey);if(!doi)return;
  const rows=questionRows(record);
  for(const center of approved.proof.centers){
   const matches=rows.filter(row=>row.paperId===center.paperId&&row.usageId===center.usageId);
   if(matches.length!==1)continue;
   const {paper,usage,variables,year,texts}=matches[0];
   const cell=center.cell;
   if(haina){
    const matches=related.get(cell)??new Set<number>();
    for(const id of haina([record.need.product,paper,variables,usage,...texts].join(" "),doi))matches.add(id);
    related.set(cell,matches);
   }
   const geo=cells.get(cell)??{topics:new Map<string,number>(),keys:new Set<string>()};cells.set(cell,geo);
   for(const original of texts){
    if(!paper.trim()||!record.need.product.trim())continue;
    const key=hash(original);
    const topic=studyTopic(original,paper,variables);
    const title=original;
    const group:StudyGroup=groups.get(key)??{key,original,title,topic,uses:[],total:0};
    const item:StudyUse={id:record.id,title:record.need.product,doi,paper,usage,variables,cell,
      ...(Number.isInteger(year)&&year>=1800&&year<=2100?{year}:{})};
    if(!group.uses.some(v=>v.id===item.id&&v.cell===cell&&v.paper===paper&&v.usage===usage&&v.variables===variables))group.uses.push(item);
    group.total=group.uses.length;groups.set(key,group);
    if(!geo.keys.has(key)){
     geo.keys.add(key);geo.topics.set(group.topic,(geo.topics.get(group.topic)??0)+1);
    }
   }
  }
 }
 function seal(){
  const translated=(g:StudyGroup)=>g.title!==g.original;
  const sort=(a:StudyGroup,b:StudyGroup)=>Number(translated(b))-Number(translated(a))||b.total-a.total||a.key.localeCompare(b.key);
  const networks=[...groups.values()].filter(g=>new Set(g.uses.map(u=>u.cell)).size>1&&new Set(g.uses.map(u=>u.id)).size>1).sort(sort);
  const locations=[...cells].map(([cell,v])=>({cell,topic:[...v.topics].sort((a,b)=>b[1]-a[1])[0]?.[0]||"研究资料",count:v.keys.size,haina:related.get(cell)?.size}));
  return function page(input:StudyQuery){
    const list=input.mode==="home"?networks.filter(translated).sort(sort).slice(0,60):input.mode==="grid"?
      [...(cells.get(input.key)?.keys??[])].map(k=>groups.get(k)!).sort(sort):
      groups.has(input.key)?[groups.get(input.key)!]:[];
    const limit=input.mode==="home"?60:input.mode==="grid"?10:1;
    const result=list.slice(input.offset,input.offset+limit).map(g=>{
      const selected=input.mode==="grid"?g.uses.filter(u=>u.cell===input.key):g.uses;
      const uses=selected.slice(0,input.mode==="home"?16:input.mode==="grid"?4:100);
      return {...g,uses:input.mode==="home"?uses.map(u=>({...u,paper:"",usage:"",variables:"",title:""})):uses};
    });
    return {groups:result,total:list.length,ids:input.mode==="grid"?[...(related.get(input.key)??[])]:undefined,...(input.mode==="home"&&{locations})};
  };
 }
 return {add,seal,groups};
}

export function studyDirectory(pool:Pick<Pool,"query">,head:()=>Promise<PaperCurrentHead>,read:(ids:string[])=>Promise<PaperRecord[]>){
 let enrolled="";
 async function build(h:PaperCurrentHead,catalogue:ReturnType<HainaSnapshot>){
  const result=await pool.query("SELECT manifest,checksum,authorization_revision FROM paper_spatial_grants WHERE generation=$1 AND revision=$2 AND purpose='query-highlight' AND source='paper'",[h.generation,h.revision]);
  const stored=result.rows[0];
  requireStudy(result.rows.length===1&&hash(JSON.stringify([h.generation,h.revision])+"\n"+stored.manifest)===stored.checksum);
  const [grant]=checkedSpatialGrants([JSON.parse(stored.manifest)]);
  requireStudy(grant.purpose==="query-highlight"&&grant.source==="paper"&&grant.authorizationRevision===stored.authorization_revision);
  const permit=browsePermit({...grant,head:h});
  const members=grant.rows.flatMap(row=>"datasetId" in row&&"centers" in row.proof?
    row.proof.centers.map(m=>[row.assetId,row.datasetId,m.paperId,m.usageId,m.cell]):[]);
  requireStudy(members.length===permit.members&&hash(JSON.stringify(members))===permit.memberDigest);
  const index=studyIndex(catalogue?studyHaina(catalogue.records):undefined);
  for(let i=0;i<grant.rows.length;i+=250){
   const chunk=grant.rows.slice(i,i+250),records=await read(chunk.map(r=>r.assetId));
   requireStudy(records.length===chunk.length);
   records.forEach((record,j)=>index.add(record,chunk[j]));
  }
  if(!same(h,await head()))throw new GrantHeadMismatch();
  const local=translatedDirectory(pool,index.groups);
  const initial=await local.current();
  if(!same(h,await head()))throw new GrantHeadMismatch();
  const multi:ReturnType<typeof sourceOf>[]=[],ordinary:ReturnType<typeof sourceOf>[]=[];
  for(const g of index.groups.values()){
   const t=initial.byKey.get(g.key);
   g.title=t?.shortZh||g.original;
   if(t?.fullZh||(/[\p{Script=Han}]/u.test(g.original)&&g.original.endsWith("？")))continue;
   const priority=new Set(g.uses.map(u=>u.cell)).size>1&&new Set(g.uses.map(u=>u.id)).size>1;
   (priority?multi:ordinary).push(sourceOf("question",g.original));
  }
  if(studyTranslationPolicy.autoQueue&&enrolled!==grant.authorizationRevision){
   browsePermit({...grant,head:h});
   const front=index.seal()({operation:"study-index",view:"question-index",mode:"home",expectedHead:h,key:"",offset:0});
   const first=publicCardSources(front.groups.map(g=>index.groups.get(g.key)!));
   const articles=publicCardSources(index.groups.values());
   for(const [rows,priority] of [[multi,60],[first,140],[ordinary,5],[articles,1]] as const){
    for(let i=0;i<rows.length;i+=500)await enqueueTranslations(pool,rows.slice(i,i+500),priority);
   }
  }
  enrolled=grant.authorizationRevision;
  return {page:index.seal(),local,groups:index.groups,authority:{head:{generation:h.generation,revision:h.revision},scopeId:grant.scopeId,authorizationRevision:grant.authorizationRevision,
   sourceVersion:grant.sourceVersion,expiresAt:grant.expiresAt}};
 }
 let cache:{head:PaperCurrentHead;hainaRevision?:string;job:ReturnType<typeof build>}|undefined;
 return async (q:StudyQuery,signal:AbortSignal,haina?:HainaSnapshot):Promise<StudyPage>=>{
  signal.throwIfAborted();
  const h=await head();
  if(!same(h,q.expectedHead))throw new GrantHeadMismatch();
  const catalogue=haina?.();
  const hainaRevision=catalogue?hash(JSON.stringify([catalogue.synced,catalogue.endpoint,catalogue.areaId])):undefined;
  if(!cache||!same(cache.head,h)||cache.hainaRevision!==hainaRevision){
   const job=build(h,catalogue);cache={head:h,hainaRevision,job};
   job.catch(()=>{if(cache?.job===job)cache=undefined;});
  }
  const {page,authority,local,groups}=await cache.job;
  signal.throwIfAborted();
  if(!same(h,await head())||!(Date.parse(authority.expiresAt)>Date.now()))throw new GrantHeadMismatch();
  browsePermit(authority);
  const index=await local.current();
  signal.throwIfAborted();
  if(!same(h,await head()))throw new GrantHeadMismatch();
  const {ids,...results}=page(q);
  if(q.mode==="match"){
   const keys=index.lookup(q.key,4);
   results.groups=keys.flatMap(key=>{
    const row=groups.get(key);return row?[{...row,uses:row.uses.slice(0,4)}]:[];
   });
   results.total=results.groups.length;
  }
  results.groups=await local.localize(q,results.groups);
  signal.throwIfAborted();
  if(!same(h,await head()))throw new GrantHeadMismatch();
  browsePermit(authority);
  const current=haina?.();
  const stillCurrent=current&&hainaRevision===hash(JSON.stringify([current.synced,current.endpoint,current.areaId]));
  const leads=stillCurrent&&current&&ids?current.records.filter(row=>ids.includes(row.id)&&row.access==="Public")
    .map(row=>({name:row.name,version:row.version})):undefined;
  return {...authority,hainaRevision:stillCurrent?hainaRevision:undefined,leads,...results};
 };
}
