import type {runtimeComparisons} from "./runtime-comparison";
import {queryHighlight,validHighlight,type HighlightSource} from "./runtime-query-highlight";
import type {HighlightRead,HighlightItem} from "./access-spatial-client";
import {DatabaseSync,type SQLInputValue} from "node:sqlite";
import {accountsEnabled} from "./account-ownership";
import {createHash} from "node:crypto";
import {Router} from "express";
import {accessDatasetKey,accessMembership,validAccessSection,type AccessCatalogues,type AccessPage,type AccessQuery,type AccessRow,type AccessSection} from "../src/domain/data-access";
import {discoverableAsset,assetIdentity,observationAsset,registerObservations,type Asset} from "../src/domain/datasets";
import {observationById,type Observation} from "../src/domain/push-observations";
import {paperRecords,type PaperRecord} from "../src/domain/paper-record";
import {hasLocalMaterial} from "../src/domain/results";
import {sourceLabels} from "../src/domain/catalog";
import type {AccessSpatialMappabilityItem,AccessSpatialMappabilityResolver} from "./access-spatial-client";

interface Entry {asset:AccessRow["asset"];identity:string;observation?:Observation;papers:number;evidenceKinds:string[]}
type AccessMappabilityRow=AccessRow;
type AccessMappabilityPage=AccessPage;
function spatialInput(assetId:string,datasetId:string,title:string,geometry?:unknown):AccessSpatialMappabilityItem{
  return {key:assetId,assetId,datasetId,...(assetId.startsWith("haina:")?{hainaName:title}:{}),
    ...(assetId.startsWith("constellation:")?{footprint:geometry}:{})};
}
const legacyUnknownMappableSql=-1;
export function dataAccessIndex(file:string,publishedPaper?:(id:string)=>PaperRecord|undefined){
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS access_records(id TEXT PRIMARY KEY,dataset_key TEXT NOT NULL,title TEXT NOT NULL,
      entities INTEGER NOT NULL,clues INTEGER NOT NULL,timely INTEGER NOT NULL,types TEXT NOT NULL,origins TEXT NOT NULL,
      local INTEGER NOT NULL,mappable INTEGER NOT NULL,restricted INTEGER NOT NULL,year_start INTEGER,year_end INTEGER,
      observed TEXT,received TEXT,payload TEXT NOT NULL,signature TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS access_dataset_key ON access_records(dataset_key);
    CREATE INDEX IF NOT EXISTS access_section_title ON access_records(entities,clues,timely,title COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS access_received ON access_records(timely,received DESC,id DESC);
    CREATE INDEX IF NOT EXISTS access_identity ON access_records(json_extract(payload,'$.identity'));
    CREATE TABLE IF NOT EXISTS access_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS access_fts USING fts5(id UNINDEXED,body,tokenize='trigram');`);
  if(Number(db.prepare("PRAGMA user_version").get()?.user_version)<2){
    db.exec("DROP TABLE access_fts;CREATE VIRTUAL TABLE access_fts USING fts5(id UNINDEXED,body,tokenize='trigram');UPDATE access_records SET signature='';PRAGMA user_version=2;");
  }
  let revision=Number(db.prepare("SELECT value FROM access_state WHERE key='revision'").get()?.value)||0;
  let snapshot=db.prepare("SELECT value FROM access_state WHERE key='snapshot'").get()?.value;
  let initialized=!!db.prepare("SELECT value FROM access_state WHERE key='revision'").get()||!!db.prepare("SELECT 1 AS present FROM access_records LIMIT 1").get();
  let writing=false,closed=false,writer:DatabaseSync|undefined;
  function* replacement(connection:DatabaseSync,items:Iterable<Asset>,observations?:Iterable<Observation>,publication?:AccessCatalogues,preserveOrigins:readonly string[]=[]){
    const put=connection.prepare("INSERT OR REPLACE INTO access_records VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    const putText=connection.prepare("INSERT INTO access_fts(rowid,id,body) VALUES (?,?,?)"),removeText=connection.prepare("DELETE FROM access_fts WHERE rowid=?");
    const remove=connection.prepare("DELETE FROM access_records WHERE id=?");
    const old=new Map(connection.prepare("SELECT rowid,id,signature,origins FROM access_records").all().map(r=>[String(r.id),{signature:String(r.signature),rowid:r.rowid,origins:JSON.parse(String(r.origins)) as string[]}]));
    let changed=false,count=0;
    connection.exec("BEGIN IMMEDIATE");
    try{
      function write(a:Asset,r=observationById(a.id)){
        const paper=publishedPaper?publishedPaper(a.id):paperRecords.get(a.id);
        if(a.origins.some(origin=>preserveOrigins.includes(origin))||
           (r?r.test:publishedPaper&&a.origins.includes("paper")?!paper||paper.dsKey!==a.datasetId:!discoverableAsset(a)))return;
        const membership=accessMembership(a);
        const {tabs:_tabs,...rest}=a;
        const asset={...rest,description:a.description.slice(0,2400),profile:a.profile?{...a.profile,area:undefined}:undefined};
        const entry:Entry={asset,identity:assetIdentity(a),observation:r,papers:paper?.papers||0,
          evidenceKinds:[...(paper?.assertionCatalogKind?["数据集元数据"]:[]),...((paper?paper.assertionCatalogKind!=="metadata-only"&&paper.papers>0:a.paperSource||a.paperSources?.length)?["论文用法"]:[]),...(a.origins.includes("public")?["发布方目录"]:[])]};
        const datasetKey=accessDatasetKey(a);
        const doi=datasetKey.startsWith("doi:")?datasetKey:undefined;
        const body=[a.title,a.description,a.source,a.datasetId,a.canonicalId,doi,a.version,a.holding?.channelName,a.profile?.coverage,...a.categories,...entry.evidenceKinds,r?.satellite,r?.collection,r?.sourceName].filter(Boolean).join(" ");
        const payload=JSON.stringify(entry),signature=createHash("sha256").update(payload).update("\n"+body).digest("hex");
        const prior=old.get(a.id);old.delete(a.id);if(prior?.signature===signature)return;
        const years=a.profile?.years;
        // The legacy mappable column is retained for schema compatibility only; spatial
        // decisions are resolved by the spatial service per page/batch and never inferred here.
        const inserted=put.run(a.id,datasetKey,a.title,Number(membership.entities),Number(membership.clues),Number(membership.timely),JSON.stringify(a.categories),JSON.stringify(a.origins),
          Number(hasLocalMaterial(a)),legacyUnknownMappableSql,Number(a.holding?.access==="restricted"||a.profile?.spatial==="restricted"||a.profile?.role==="request"),
          years?.[0]??null,years?.[1]??null,r?.observedAt??null,r?.receivedAt??null,payload,signature);
        if(prior)removeText.run(prior.rowid);
        putText.run(inserted.lastInsertRowid,a.id,body);changed=true;
      }
      for(const a of items){if(!observations||!a.origins.includes("constellation"))write(a);if(++count%128===0)yield;}
      for(const r of observations||[]){write(observationAsset(r),r);if(++count%128===0)yield;}
      for(const [id,prior] of old){if(prior.origins.some(origin=>preserveOrigins.includes(origin)))continue;remove.run(id);removeText.run(prior.rowid);changed=true;if(++count%128===0)yield;}
      const next=revision+Number(changed),metadata=publication?JSON.stringify(publication):snapshot;
      connection.prepare("INSERT OR REPLACE INTO access_state VALUES ('revision',?)").run(String(next));
      if(metadata!==undefined)connection.prepare("INSERT OR REPLACE INTO access_state VALUES ('snapshot',?)").run(metadata);
      connection.exec("COMMIT");revision=next;snapshot=metadata;initialized=true;
    }catch(error){connection.exec("ROLLBACK");throw error;}
  }
  function finishClose(){if(closed&&!writing){writer?.close();db.close();}}
  function replace(items:Iterable<Asset>,observations?:Iterable<Observation>,publication?:AccessCatalogues,preserveOrigins:readonly string[]=[]){
    if(closed||writing)throw Error("数据索引正在更新或已关闭。");
    for(const _ of replacement(db,items,observations,publication,preserveOrigins)){ /* synchronous compatibility for small local callers */ }
  }
  async function replaceAsync(items:Iterable<Asset>,observations?:Iterable<Observation>,publication?:AccessCatalogues,preserveOrigins:readonly string[]=[]){
    if(closed||writing)throw Error("数据索引正在更新或已关闭。");
    writing=true;
    try{
      // A separate WAL writer lets readers see only the last committed generation.
      if(file!==":memory:"&&!writer){writer=new DatabaseSync(file);writer.exec("PRAGMA journal_mode=WAL;PRAGMA busy_timeout=3000;");}
      for(const _ of replacement(writer||db,items,observations,publication,preserveOrigins)){
        if(closed)throw Error("数据索引已关闭。");
        if(writer)await new Promise<void>(resolve=>setImmediate(resolve));
      }
    }finally{writing=false;finishClose();}
  }
  function baseConditions(q:AccessQuery){
    const conditions:string[]=[],args:SQLInputValue[]=[];
    const visible=accountsEnabled()?"json_extract(r.payload,'$.observation') IS NULL AND r.id NOT LIKE 'observation:%' AND NOT EXISTS(SELECT 1 FROM json_each(r.origins) WHERE value='constellation')":"1";
    conditions.push(visible);
    const query=q.query.trim();
    if(query){
      const terms=[...new Set(query.split(/\s+/))],long=terms.filter(t=>[...t].length>=3),short=terms.filter(t=>[...t].length<3);
      if(long.length){conditions.push("r.id IN (SELECT id FROM access_fts WHERE body MATCH ?)");args.push(long.map(t=>'"'+t.replace(/"/g,'""')+'"').join(" AND "));}
      for(const term of short){conditions.push("r.id IN (SELECT id FROM access_fts WHERE instr(lower(body),lower(?))>0)");args.push(term);}
    }
    if(q.type){conditions.push("EXISTS (SELECT 1 FROM json_each(r.types) WHERE value=?)");args.push(q.type);}
    if(q.source){conditions.push("EXISTS (SELECT 1 FROM json_each(r.origins) WHERE value=?)");args.push(q.source);}
    for(const ids of [q.ids,q.savedIds])if(ids){conditions.push("r.id IN (SELECT value FROM json_each(?))");args.push(JSON.stringify(ids));}
    if(q.savedIdentities){conditions.push("json_extract(r.payload,'$.identity') IN (SELECT value FROM json_each(?))");args.push(JSON.stringify(q.savedIdentities));}
    if(q.scope?.period){conditions.push("r.year_start IS NOT NULL AND r.year_start<=? AND coalesce(r.year_end,9999)>=?");args.push(q.scope.period[1],q.scope.period[0]);}
    if(q.scope?.utcWindow&&q.section==="timely"){conditions.push("r.observed>=? AND r.observed<?");args.push(new Date(q.scope.utcWindow[0]).toISOString(),new Date(q.scope.utcWindow[1]).toISOString());}
    return {conditions,args,visible};
  }
  function matchingConditions(q:AccessQuery,options?:{mappableIds?:ReadonlySet<string>}){
    const {conditions,args,visible}=baseConditions(q);
    if(q.capability){
      if(q.capability==="map"){
        if(!options?.mappableIds)throw Error("空间可映射状态暂不可用。");
        const ids=[...options.mappableIds];
        if(ids.length){conditions.push("r.id IN (SELECT value FROM json_each(?))");args.push(JSON.stringify(ids));}
        else conditions.push("0");
      }else conditions.push(q.capability==="request"?"r.restricted=1":"r.local=1");
    }
    const where=conditions.length?conditions.join(" AND "):"1";
    return {where,args,visible,sectionWhere:where+` AND r.${q.section}=1`};
  }
  function highlightDomain(q:AccessQuery,source:HighlightSource,options?:{mappableIds?:ReadonlySet<string>}):HighlightItem[]|undefined{
    const section=source==="paper"?"clues":"entities";
    const {sectionWhere,args}=matchingConditions({...q,section,source},options);
    const items:HighlightItem[]=[];
    // The exact same predicate as the list, before grouping, LIMIT or OFFSET.
    // Keep all exact identities of a product. Do not expand through relatedIds.
    const rows=db.prepare(`SELECT r.id,r.origins,json_extract(r.payload,'$.asset.datasetId') AS dataset
      FROM access_records r WHERE ${sectionWhere} ORDER BY r.id COLLATE BINARY`);
    for(const row of rows.iterate(...args)){
      const origins=JSON.parse(String(row.origins));
      if(!Array.isArray(origins)||origins.length!==1||typeof row.id!=="string"||typeof row.dataset!=="string")return;
      if(origins[0]!==source)return;
      items.push({assetId:row.id,datasetId:row.dataset});
    }
    return items;
  }
  function search(q:AccessQuery,options?:{mappableIds?:ReadonlySet<string>}):AccessMappabilityPage{
    const {where,sectionWhere,args,visible}=matchingConditions(q,options);
    const counts={entities:0,clues:0,timely:0};
    for(const section of Object.keys(counts) as AccessSection[])counts[section]=Number(db.prepare(`SELECT count(DISTINCT r.dataset_key) AS n FROM access_records r WHERE ${where} AND r.${section}=1`).get(...args)!.n);
    const pages=Math.max(1,Math.ceil(counts[q.section]/q.limit)),page=Math.min(q.page,pages-1);
    const keys=db.prepare(`SELECT r.dataset_key FROM access_records r WHERE ${sectionWhere} GROUP BY r.dataset_key ORDER BY ${q.section==="timely"?"max(r.received) DESC,r.dataset_key DESC":"min(r.title) COLLATE NOCASE,r.dataset_key"} LIMIT ? OFFSET ?`).all(...args,q.limit,page*q.limit);
    const rows:AccessMappabilityRow[]=keys.map(({dataset_key})=>{
      const matching=db.prepare(`SELECT r.payload FROM access_records r WHERE ${sectionWhere} AND r.dataset_key=? ORDER BY r.title,r.id`).all(...args,String(dataset_key)).map(r=>JSON.parse(String(r.payload)) as Entry);
      const related=db.prepare(`SELECT r.payload FROM access_records r WHERE r.dataset_key=? AND ${visible} ORDER BY r.entities DESC,r.title,r.id`).all(String(dataset_key)).map(r=>JSON.parse(String(r.payload)) as Entry);
      const main=matching[0];
      return {key:String(dataset_key),asset:main.asset,ids:matching.map(r=>r.asset.id),relatedIds:related.map(r=>r.asset.id),evidenceKinds:[...new Set(related.flatMap(r=>r.evidenceKinds))],
        papers:Math.max(...related.map(r=>r.papers)),entityId:related.find(r=>r.asset.holding)?.asset.id,observation:main.observation,mappable:null};
    });
    const types=db.prepare(`SELECT DISTINCT t.value AS value FROM access_records r,json_each(r.types) t WHERE r.${q.section}=1 AND ${visible} ORDER BY t.value`).all().map(r=>String(r.value));
    const sourceIds=db.prepare(`SELECT DISTINCT o.value AS value FROM access_records r,json_each(r.origins) o WHERE r.${q.section}=1 AND ${visible} ORDER BY o.value`).all().map(r=>String(r.value));
    const channels=q.section==="timely"?db.prepare(`SELECT json_extract(r.payload,'$.observation.sourceId') AS source_id,
      json_extract(r.payload,'$.observation.sourceName') AS name,count(*) AS n,max(r.received) AS latest FROM access_records r WHERE ${sectionWhere} GROUP BY source_id,name ORDER BY latest DESC`).all(...args)
      .map(r=>({id:String(r.source_id),name:String(r.name),count:Number(r.n),latest:String(r.latest)})):[];
    return {rows,total:counts[q.section],page,pages,limit:q.limit,counts,types,sources:sourceIds.map(id=>({id,label:sourceLabels[id]||id})),channels,revision,checkedAt:new Date().toISOString()};
  }
  function mappabilityCandidates(q:AccessQuery):AccessSpatialMappabilityItem[]{
    const {conditions,args}=baseConditions(q);
    const where=conditions.length?conditions.join(" AND "):"1";
    const rows=db.prepare(`SELECT r.id AS assetId,r.title,json_extract(r.payload,'$.asset.datasetId') AS datasetId,
      json_extract(r.payload,'$.observation.geometry') AS geometry FROM access_records r WHERE ${where} ORDER BY r.id COLLATE BINARY`).all(...args);
    return rows.map(({assetId,datasetId,title,geometry})=>{
      const id=String(assetId),dataset=typeof datasetId==="string"?datasetId:"";
      return spatialInput(id,dataset,String(title),typeof geometry==="string"?JSON.parse(geometry):undefined);
    });
  }
  return {replace,replaceAsync,search,highlightDomain,mappabilityCandidates,currentRevision:()=>revision,initialized:()=>initialized,snapshot:()=>snapshot?JSON.parse(String(snapshot)) as AccessCatalogues:undefined,close:()=>{closed=true;finishClose();}};
}
function validMappabilityResponse(value:unknown,items:readonly AccessSpatialMappabilityItem[]):value is {head:{generation:string;revision:string};items:{key:string;mappable:boolean|null}[]}{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const record=value as {head?:unknown;items?:unknown};
  const keys=Object.keys(value);
  if(keys.length!==2||!keys.includes("head")||!keys.includes("items")||!record.head||typeof record.head!=="object"||Array.isArray(record.head))return false;
  const head=record.head as Record<string,unknown>;
  if(Object.keys(head).length!==2||!Object.hasOwn(head,"generation")||!Object.hasOwn(head,"revision")||
     typeof head.generation!=="string"||!head.generation||typeof head.revision!=="string"||!head.revision)return false;
  if(!Array.isArray(record.items)||record.items.length!==items.length)return false;
  return record.items.every((raw:unknown,index:number)=>{
    if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
    const item=raw as Record<string,unknown>;
    return Object.keys(item).length===2&&Object.hasOwn(item,"key")&&Object.hasOwn(item,"mappable")&&
      typeof item.key==="string"&&item.key===items[index].key&&
      (item.mappable===true||item.mappable===false||item.mappable===null);
  });
}
export function dataAccessRouter(index:ReturnType<typeof dataAccessIndex>,refresh:()=>void|Promise<void>,streamStatus?:()=>{configured:number;sources:{id:string;name:string}[]},catalogueStatus?:()=>AccessCatalogues,mappability?:AccessSpatialMappabilityResolver,highlightRead?:HighlightRead,comparison?:ReturnType<typeof runtimeComparisons>){
  const router=Router();
  router.post("/search",async(req,res)=>{
    const q=req.body;
    if(q?.highlight!==undefined&&(!validHighlight(q.highlight)||Object.keys(q).some(key=>!["section","query","type","source","scope","capability","page","limit","highlight"].includes(key))||
      ["authorization","x-oneearth-map-purpose","x-oneearth-spatial-map-token","x-oneearth-haina-revision","x-oneearth-discovery-projection-token"].some(name=>req.get(name)!==undefined))){
      res.status(400).set("Cache-Control","no-store").json({error:"检索高亮参数无效。"});return;
    }
    if(!q||!validAccessSection(q.section)||![q.query,q.type,q.source].every(s=>typeof s==="string"&&s.length<=1000)||
      !Number.isSafeInteger(q.page)||q.page<0||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>60||
      ![undefined,"","map","request","local"].includes(q.capability)||
      [q.ids,q.savedIds,q.savedIdentities].some(ids=>ids!==undefined&&(!Array.isArray(ids)||ids.length>50000||ids.some((id:unknown)=>typeof id!=="string"||id.length>500)))||
      q.scope?.period&&(!Array.isArray(q.scope.period)||q.scope.period.length!==2||!q.scope.period.every(Number.isFinite))||
      q.scope?.utcWindow&&(!Array.isArray(q.scope.utcWindow)||q.scope.utcWindow.length!==2||!q.scope.utcWindow.every(Number.isFinite)))
      {res.status(400).json({error:"数据触达查询条件无效。"});return;}
    try{
      await refresh();if(res.destroyed)return;
      const catalogue=catalogueStatus?.();
      if(catalogue){
        const source=q.source||(q.section==="entities"?"haina":q.section==="clues"?"paper":"constellation");
        const served=source==="paper"?catalogue.paper:source==="haina"?catalogue.haina:undefined;
        // Only explicit browsing of a previously complete service projection
        // may show the last revision, visibly stale. No fresh query can use it.
        const historical=q.source===source&&!q.query.trim()&&!q.capability&&!q.scope&&!q.ids&&!q.savedIds&&!q.savedIdentities;
        const available=served?!!served.revision&&(served.state==="ready"||historical&&served.state==="stale"):
          source==="constellation"&&!accountsEnabled()&&!!streamStatus?.().configured;
        if(!available){
          res.status(503).set("Cache-Control","no-store").json({code:"CATALOGUE_UNAVAILABLE",error:"该来源尚无可核对的服务目录。"});return;
        }
      }
      const at=index.currentRevision(),version=index.snapshot()?.paper.revision;
      const resolve=async(items:readonly AccessSpatialMappabilityItem[])=>{
        const controller=new AbortController();
        const close=()=>{if(!res.writableEnded)controller.abort();};
        res.once("close",close);
        try{
          const response=await mappability!(items,controller.signal);
          if(at!==index.currentRevision()||(version&&version!==response.head.revision))throw Error("目录版本已变化。");
          return response;
        }
        finally{res.off("close",close);}
      };
      let page:AccessMappabilityPage;
      let mapped:ReadonlySet<string>|undefined,wrongHead=false;
      if(q.capability==="map"){
        if(!mappability){res.status(503).json({error:"空间可映射状态暂不可用，请稍后重试。"});return;}
        const candidates=index.mappabilityCandidates(q);
        let allowed=new Set<string>();
        if(candidates.length){
          try{
            const response=await resolve(candidates);
            if(res.destroyed)return;
            if(!validMappabilityResponse(response,candidates)||response.items.some(item=>item.mappable===null)){
              res.status(503).json({error:"空间可映射状态暂不可用，请稍后重试。"});return;
            }
            wrongHead=!!q.highlight&&(q.highlight.head.generation!==response.head.generation||q.highlight.head.revision!==response.head.revision);
            allowed=new Set(response.items.filter(item=>item.mappable===true).map(item=>item.key));
          }catch{
            if(res.destroyed)return;
            res.status(503).json({error:"空间可映射状态暂不可用，请稍后重试。"});return;
          }
        }
        mapped=allowed;
        page=index.search(q,{mappableIds:allowed});
        for(const row of page.rows)row.mappable=true;
      }else{
        page=index.search(q);
        if(page.rows.length&&mappability){
          const items:AccessSpatialMappabilityItem[]=page.rows.map(row=>spatialInput(row.asset.id,row.asset.datasetId,row.asset.title,row.observation?.geometry));
          try{
            const response=await resolve(items);
            if(res.destroyed)return;
            if(validMappabilityResponse(response,items)){
              const status=new Map(response.items.map(item=>[item.key,item.mappable]));
              for(const row of page.rows)row.mappable=status.has(row.asset.id)?status.get(row.asset.id)!:null;
            }
          }catch{
            // Non-spatial search stays available; unresolved rows remain unknown (null), never false/0.
            if(res.destroyed)return;
          }
        }
      }
      if(q.highlight){
        const controller=new AbortController(),cancel=()=>controller.abort();
        res.once("close",cancel);
        try{
          page.highlight=!catalogueStatus||req.get("x-oneearth-workspace")||res.locals.accountPrincipal?{state:"unsupported"}:
           wrongHead||at!==index.currentRevision()?{state:"expired"}:
           await queryHighlight(q,highlightRead,source=>index.highlightDomain(q,source,{mappableIds:mapped}),
            ()=>({revision:index.currentRevision(),catalogues:catalogueStatus()}),controller.signal);
        }finally{res.off("close",cancel);}
        if(res.destroyed)return;
      }
      if(q.comparison!==undefined){
        page.comparison=comparison?await comparison.list(req,res,q,at):{state:"unavailable"};
        if(res.destroyed)return;
      }
      registerObservations(page.rows.flatMap(r=>r.observation?[r.observation]:[]));
      res.set("Cache-Control","no-store").json({...page,stream:accountsEnabled()?undefined:streamStatus?.(),catalogues:catalogueStatus?.()});
    }
    catch{if(!res.destroyed)res.status(503).json({error:"数据索引暂时无法读取，请重试。"});}
  });
  return router;
}
