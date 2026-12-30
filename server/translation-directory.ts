import type {Pool} from "pg";
import {createHash} from "node:crypto";
import {enqueueTranslations, readTranslations,type Source,type Translation} from "./translation-store";
import {buildTranslationSearch} from "./translation-search";
import type {StudyGroup,StudyQuery} from "./discovery-materials-contract";
import {studyTranslationPolicy} from "./translation-policy";

const hash=(s:string)=>createHash("sha256").update(s.trim()).digest('hex');
export function sourceOf(kind:Source['kind'],text:string):Source{
 const original=text.trim();return {kind,original,hash:hash(original)};
}

// Inputs are the public fields of confirmed study members. No excerpts, links,
// raw paper payloads, user prompts or non-public holdings enter the queue.
export function publicCardSources(groups:Iterable<StudyGroup>){
 const result=new Map<string,Source>();
 for(const g of groups)for(const use of g.uses){
  for(const [kind,value] of [['dataset',use.title],['paper',use.paper],['usage',use.usage]] as const){
   const raw=value.trim();
   if(raw.length<3||raw.length>3000||!/[a-zA-Z]/.test(raw)||/https?:\/\/|[\x00-\x08\x0b-\x1f]|\S+@\S+\.\w+/i.test(raw))continue;
   const src=sourceOf(kind,raw);
   result.set(kind+src.hash,src);
  }
 }
 return [...result.values()];
}

export function translatedDirectory(pool:Pick<Pool,"query">,groups:Map<string,StudyGroup>){
 type Cache={at:number;stamp:string;byKey:Map<string,Translation>;lookup:(s:string,n:number)=>string[]};
 let cache:Cache|undefined,flight:Promise<Cache>|undefined;
 async function update(){
  const stamp=(await pool.query("SELECT max(updated_at)::text AS t,count(*)::text AS n FROM content_translations WHERE kind='question' AND lang='zh-CN'")).rows[0];
  const terms=(await pool.query('SELECT source_term AS source,zh_term AS zh,version FROM scientific_terminology ORDER BY source_term')).rows;
  const id=hash(JSON.stringify([stamp,terms]));
  if(cache?.stamp===id)return {...cache,at:Date.now()};
  const available=await readTranslations(pool,"question",[...groups.keys()]);
  const byKey=new Map(available.filter(t=>!!t.original&&groups.get(t.hash)?.original===t.original).map(t=>[t.hash,t]));
  const index=Array.from(groups.values(),g=>{
   const zh=byKey.get(g.key);
   return {key:g.key,original:g.original,title:zh?.shortZh||g.original,fullZh:zh?.fullZh,topic:g.topic};
  });
  return {at:Date.now(),stamp:id,byKey,lookup:buildTranslationSearch(index,terms)};
 }
 async function current(force=false){
  if(!force&&cache&&Date.now()-cache.at<10000)return cache;
  if(!flight)flight=update().then(value=>cache=value).finally(()=>{flight=undefined;});
  return flight;
 }
 async function localize(q:StudyQuery,list:StudyGroup[]){
  if(q.mode==="translate"&&studyTranslationPolicy.onDemand&&list.length===1){
   const g=list[0];
   if(q.key===g.key&&groups.get(q.key)?.original===g.original&&!/^[\p{Script=Han}，。？\s]+$/u.test(g.original))
    await enqueueTranslations(pool,[sourceOf('question',g.original)],1000);
   if(q.key===g.key&&groups.get(q.key)?.original===g.original){
    const selected=publicCardSources(list);
    if(selected.length)await enqueueTranslations(pool,selected,500);
   }
  }
  let rows=await readTranslations(pool,'question',list.map(g=>g.key));
  const labels=new Map(rows.map(t=>[t.hash,t]));
  const single=q.mode==="question"||q.mode==="translate";
  const active=single&&list.length&&!labels.get(list[0].key)?.fullZh?
    (await pool.query("SELECT status,priority FROM translation_jobs WHERE kind='question' AND lang='zh-CN' AND hash=$1",[q.key])).rows[0]:null;
  const pending=active&&(active.status==='leased'||active.status==='queued'&&active.priority>=1000);
  const uses=list.flatMap(g=>g.uses);
  async function names(kind:Source['kind'],values:string[]){
   const unique=new Set(values.map(v=>v.trim()).filter(Boolean));
   const items=q.mode!=="home"&&unique.size?await readTranslations(pool,kind,[...unique].map(hash)):[];
   return new Map(items.filter(v=>unique.has(v.original)).map(v=>[v.original,v.fullZh||v.shortZh]));
  }
  const [titles,papers,usages]=await Promise.all([names('dataset',uses.map(u=>u.title)),names('paper',uses.map(u=>u.paper)),names('usage',uses.map(u=>u.usage))]);
  return list.map((g):StudyGroup=>{
   const cardPending=single&&publicCardSources([g]).some(x=>{
    const table=x.kind==="dataset"?titles:x.kind==="paper"?papers:usages;
    return !table.has(x.original);
   });
   const zh=labels.get(g.key);
   if(zh&&zh.original!==g.original)throw Error("Question edition mismatch");
   return {...g,cardPending,title:zh?.shortZh||g.original,fullZh:single?zh?.fullZh||undefined:undefined,
    translationRevision:zh?.revision,translationStatus:pending?"pending":zh?.status??"unavailable",
    canTranslate:!!(single&&studyTranslationPolicy.onDemand&&!zh?.fullZh&&active?.status!=="failed"),
    uses:g.uses.map(u=>({...u,titleZh:titles.get(u.title.trim()),paperZh:papers.get(u.paper.trim()),usageZh:usages.get(u.usage.trim())}))};
  });
 }
 return {current,localize};
}
