import {literatureDisplay} from "../src/domain/literature-label";
import {withoutQueryHighlight} from "./discovery-catalogue-visibility";
import {randomUUID} from "node:crypto";
import {doiIdentifier, validPaperRecord, paperCatalogSummary, paperId, paperMapSummary, paperUsageDois, type PaperDatasetEvidence, type PaperRecord} from "../src/domain/paper-record";
import type {configuredAssertionReader} from "./assertion-postgres";
import {searchPapers, type paperCache} from "./earthnano";
import {PaperCatalogUninitialized,type PaperCatalogStorage} from "./postgres-paper-catalog";
import type {PaperCurrentHead} from "./discovery-materials-contract";

export class PaperCatalogError extends Error {
  constructor(readonly status: 400|404|409|503, message = "") { super(message); }
}

type FixtureCache = Pick<ReturnType<typeof paperCache>,"get"|"page"|"dataVersion"|"publicationRevision"|"saveBatch"|"publishedIds">;
type ChildRead = {signal?:AbortSignal;expectedHead?:PaperCurrentHead};

function storedDatasetMetadata(record:PaperRecord):PaperDatasetEvidence["dataset"] {
  if(!record.assertionCatalogKind)return null;
  const rows=record.need.tabs.find(tab=>tab.kind==="table"&&tab.label==="数据集时空元数据")?.rows;
  if(!rows?.length)return null;
  const fields=new Map(rows.map(([name,value])=>[name,value]));
  const sources=fields.get("元数据来源")==="ds_meta"?record.need.tabs.find(tab=>tab.label==="断言源元数据（各来源原字段）"):undefined;
  function text(value:unknown){
    return typeof value==="string"&&value.trim()&&value!=="未提供"?value:null;
  }
  const titleColumn=sources?.columns?.indexOf("标题")??-1;
  const representative=sources?.rows?.find(row=>text(row[titleColumn]))??sources?.rows?.[0];
  function sourceField(name:string){
    const index=sources?.columns?.indexOf(name)??-1;
    return text(representative?.[index]);
  }
  return {
    title:record.need.product,
    description:sourceField("数据描述（有界摘录）")??(record.assertionCatalogKind==="metadata-only"?record.need.detail||null:null),
    publisher:text(fields.get("发布方")),version:text(fields.get("数据集版次")),resourceType:sourceField("资源类型"),
    spatialResolution:null,temporalResolution:null,
  };
}

type Question = NonNullable<PaperRecord["researchQuestions"]>[number];
const identifier=(value:unknown):value is string=>typeof value==="string" && !!value && value===value.trim() && !/[\x00-\x1f\x7f]/.test(value);
const usageKey=(paperId:string,datasetId:string)=>JSON.stringify([paperId,datasetId]);
function publishedUsages(record:PaperRecord) {
  const rows=record.need.tabs.find(tab=>tab.kind==="table" && tab.label==="论文用法（本页）")?.rows??[];
  return rows.flatMap(([, , , ,paperId,datasetId])=>identifier(paperId)&&identifier(datasetId)?[{paperId,datasetId}]:[]);
}

/** Decode only the bounded original excerpts persisted by earthnano.ts.
 * The displayed title never identifies a paper. The usage, source locator and
 * evidence index must all identify the same exact block in this edition. */
const sourceLocator=(paperId:string,datasetId:string,dsKey:string)=>"论文 "+paperId+" · "+datasetId+" · "+dsKey;
function publishedExcerpts(record:PaperRecord):PaperDatasetEvidence["papers"] {
  const {tabs,holding}=record.need;
  const papers:PaperDatasetEvidence["papers"]=[];
  const includesSeparator=(id:string)=>id.includes(" · ");
  const links=record.evidenceLinks;
  if (!links?.length || record.assertionCatalogKind==="metadata-only" ||
      (holding!==undefined && holding?.access!=="public") || includesSeparator(record.dsKey)) return papers;
  const usages=tabs.filter(tab=>tab.kind==="table" && tab.label==="论文用法（本页）");
  if (usages.length!==1) return papers;
  const rows=usages[0].rows??[];
  const doiFor=paperUsageDois(record);
  const field=(value:unknown)=>typeof value==="string" && value.trim()?value:null;
  for (const link of links) {
    const {paperId,datasetId,blocks}=link;
    if (!identifier(paperId) || !identifier(datasetId) || includesSeparator(paperId) || includesSeparator(datasetId) ||
        !blocks.length || link.totalBlocks<blocks.length || new Set(blocks.map(b=>b.blockId)).size!==blocks.length ||
        links.filter(l=>l.paperId===paperId && l.datasetId===datasetId).length!==1) continue;
    const matched=rows.filter(row=>row[4]===paperId && row[5]===datasetId);
    if (matched.length!==1) continue;
    const [title,usage,variables,context]=matched[0];
    const locator=sourceLocator(paperId,datasetId,record.dsKey);
    const originals=tabs.filter(tab=>tab.kind==="text" && tab.after===locator);
    const original=originals[0];
    if (originals.length!==1 || typeof title!=="string" || !title.trim() || original.before!==title || original.label!=="原文 · "+title ||
        typeof original.quote!=="string") continue;
    const quotes:PaperDatasetEvidence["papers"][number]["quotes"]=[];
    const excerpts=original.quote.split("\n\n");
    if (excerpts.length>16) continue;
    let prior=-1;
    for (const excerpt of excerpts) {
      const end=excerpt.indexOf("\n");
      if (end<1) break;
      const [blockId,...section]=excerpt.slice(0,end).split(" · ");
      const quote=excerpt.slice(end+1);
      const index=blocks.findIndex(block=>block.blockId===blockId);
      if (!identifier(blockId) || index<=prior || !quote.trim() || quote.length>5000) break;
      prior=index;
      const claims=blocks[index].supports.filter(s=>identifier(s.kind) && link.claims.some(c=>
        c.kind===s.kind && c.ref===s.ref && c.blockIds.includes(blockId))).map(s=>s.kind);
      quotes.push({blockId,section:section.join(" · "),quote,claims:[...new Set(claims)]});
    }
    if (quotes.length!==excerpts.length) continue;
    const doi=doiFor(paperId,datasetId);
    papers.push({paperId,datasetId,title,abstract:null,usage:field(usage),
      variables:field(variables),context:field(context),quotes,...(doi?{doi}:{})});
  }
  return papers;
}

/** A paper title, DOI or shared recipe does not establish a usage. Never
 * project other members of a paper's recipe as part of this record's grant. */
function visibleRecord(record:PaperRecord):PaperRecord {
  const plain={...record};
  for (const field of ["questionPublication","sourceId","authorizationRevision","publicMap"])
    Reflect.deleteProperty(plain,field);
  const keys=new Set(publishedUsages(record).map(row=>usageKey(row.paperId,row.datasetId)));
  const matches=(paperId:string,datasetId:string)=>keys.has(usageKey(paperId,datasetId));
  const originals=new Set(publishedExcerpts(record).map(row=>sourceLocator(row.paperId,row.datasetId,record.dsKey)));
  const tabs=plain.need.tabs.filter(tab=>!tab.label.startsWith("数据参与步骤 · ") &&
    (tab.kind!=="text" || !tab.label.startsWith("原文 · ") || originals.has(tab.after??"")) &&
    tab.label!=="论文研究问题与数据组合" && tab.label!=="论文中的数据组合");
  if (tabs.length!==plain.need.tabs.length) plain.need={...plain.need,tabs};
  if (plain.researchQuestions) plain.researchQuestions=plain.researchQuestions.filter(q=>
    matches(q.paperId,q.datasetId) && identifier(q.rqId) && q.question.trim());
  if (plain.evidenceLinks) plain.evidenceLinks=plain.evidenceLinks.filter(link=>matches(link.paperId,link.datasetId));
  if (plain.researchPaths) plain.researchPaths=plain.researchPaths.flatMap(path=>{
    const members=path.members.filter(m=>m.dsKey===record.dsKey && matches(path.paperId,m.datasetId));
    return members.length && identifier(path.rqId) ? [{...path,members,complete:path.complete && members.length===path.members.length}] : [];
  });
  return withoutQueryHighlight(plain);
}

// Compare only values already bound to one published usage and question.
// A clipped value cannot certify another clipped value, even if it is longer.
function publishedField(values:string[]):string {
  if (values.every(value=>value===values[0])) return values[0];
  const ellipsis=/(?:…|\.{3})$/u;
  const full=values.find(value=>!ellipsis.test(value));
  if (full!==undefined && values.every(value=>{
    if (value===full) return true;
    const prefix=value.replace(ellipsis,"");
    return prefix!==value && !!prefix.trim() && prefix.length<full.length && full.startsWith(prefix);
  })) return full;
  throw new PaperCatalogError(503,"当前发布的题目依据不一致。");
}

function publishedQuestions(record:PaperRecord,raw:PaperRecord,revision:string,cursor:string,generation?:string) {
  if ((raw.researchQuestions!==undefined && !Array.isArray(raw.researchQuestions)) ||
      (raw.researchPaths!==undefined && !Array.isArray(raw.researchPaths)))
    throw new PaperCatalogError(503,"当前发布的题目依据格式无效。");
  const rows=new Map<string,Question[]>();
  const add=({paperId,rqId,datasetId,paperTitle,question}:Question)=>{
    if (!question.trim() || !paperTitle.trim()) return;
    const key=JSON.stringify([paperId,rqId,datasetId]);
    const group=rows.get(key)??[];
    group.push({paperId,rqId,datasetId,paperTitle,question});
    rows.set(key,group);
  };
  for (const question of record.researchQuestions??[]) add(question);
  for (const path of record.researchPaths??[]) for (const member of path.members)
    add({...path,datasetId:member.datasetId});
  if (!rows.size) {
    if ((raw.researchQuestions?.length??0)>0 || (raw.researchPaths?.length??0)>0)
      throw new PaperCatalogError(503,"当前发布的题目依据与用法不一致。");
    // Missing acquisition support and an omitted snapshot do not prove zero results.
    if (raw.questionSource==="postgres-readonly" && raw.researchQuestions?.length===0) {
      if (cursor) throw new PaperCatalogError(400,"研究问题分页已失效。");
      return {items:[],nextCursor:null};
    }
    return null;
  }
  const items=[...rows.values()].map(group=>group.length===1 ? group[0] : {
    ...group[0],question:publishedField(group.map(q=>q.question)),
    paperTitle:publishedField(group.map(q=>q.paperTitle)),
  });
  const token=(offset:number)=>Buffer.from(JSON.stringify(generation===undefined
    ?[record.id,revision,offset]:[record.id,revision,generation,offset])).toString("base64url");
  let offset=0;
  if (cursor) {
    for (offset=50;offset<items.length && token(offset)!==cursor;offset+=50) { /* version-bound page */ }
    if (offset>=items.length) throw new PaperCatalogError(400,"研究问题分页已失效。");
  }
  return {items:items.slice(offset,offset+50),nextCursor:offset+50<items.length?token(offset+50):null};
}

/** Both explicit and delegated MCP searches return the committed rows only.
 * A successful publish call can have ignored all candidates behind its fence. */
export async function publishPaperMatches(store:Pick<PaperCatalogStorage,"publishLookup"|"getPublished"|"matchPublishedKeys">,
  hit:Awaited<ReturnType<typeof searchPapers>>,stamp:string,signal:AbortSignal) {
  signal.throwIfAborted();
  if (!hit.records.length || hit.spatialUnavailable) return [];
  // The research catalogue and map grants are published together. Interactive
  // discovery identifies keys but may not change the operator-approved head.
  if (process.env.ONEEARTH_DISCOVERY_PUBLISHED_ONLY==="1") {
    if (!store.matchPublishedKeys) throw new PaperCatalogError(503,"当前目录不支持按发布版本核对。");
    const keys=[...new Set(hit.records.filter(validPaperRecord).map(record=>record.dsKey))];
    if (!keys.length) return [];
    const latest=await store.matchPublishedKeys(keys,signal);
    signal.throwIfAborted();
    const admitted=new Set<string>();
    return latest.filter(record=>{
      if (!validPaperRecord(record) || !keys.includes(record.dsKey) || admitted.has(record.dsKey)) return false;
      admitted.add(record.dsKey);
      return true;
    }).map(visibleRecord);
  }
  const admitted=await store.publishLookup(hit.records,stamp,signal);
  signal.throwIfAborted();
  if (!admitted.length) return [];
  const {records}=await store.getPublished(admitted);
  signal.throwIfAborted();
  const keys=new Map(hit.records.map(row=>[row.id,row.dsKey]));
  return records.filter(row=>keys.get(row.id)===row.dsKey).map(visibleRecord);
}

export function paperCatalogAccess(source: PaperCatalogStorage | FixtureCache,
  {lookup = searchPapers, assertion}: {
    lookup?: typeof searchPapers;
    assertion?: () => Pick<NonNullable<ReturnType<typeof configuredAssertionReader>>,"evidence"|"questions"> | undefined;
  } = {}) {
  // Explicit local fixtures retain the old adapter. The discovery process only supplies PostgreSQL.
  const publicationNamespace = randomUUID();
  const store:PaperCatalogStorage = "beginLookup" in source ? source : {
    async getMany(ids) {return ids.flatMap(id=>source.get(id) || []);},
    async getPublished(ids) {
      const published=new Set(source.publishedIds().map(([,id])=>id));
      return {generation:publicationNamespace,revision:publicationNamespace+":"+source.publicationRevision()+":"+source.dataVersion(),
        records:ids.flatMap(id=>published.has(id)?source.get(id) || []:[])};
    },
    async page(cursor,limit) {
      const revision=publicationNamespace+":"+source.publicationRevision()+":"+source.dataVersion();
      return {...source.page(cursor,limit),cached:true,revision};
    },
    async beginLookup() {return "";},
    async publishLookup(records) {source.saveBatch(records);return records.map(row=>row.id);},
  };
  const evidenceCache = new Map<string,{time:number;data:PaperDatasetEvidence}>();
  async function fromStore<T>(read:Promise<T>) {
    try {return await read;}
    catch (error) {
      if (error instanceof PaperCatalogUninitialized) throw new PaperCatalogError(503,error.message);
      throw new PaperCatalogError(503,"当前发布目录无法核验。");
    }
  }
  async function loadCurrent(ids:string[],expected?:{generation:string;revision:string}) {
    if (!ids.length || ids.length>20 || new Set(ids).size!==ids.length ||
        !ids.every(id=>typeof id==="string" && paperId(id))) throw new PaperCatalogError(400);
    const {records:rawRecords,revision,generation}=await fromStore(store.getPublished(ids));
    if (!generation || !revision) throw new PaperCatalogError(503,"当前发布头无法核验。");
    if (expected && (expected.generation!==generation || expected.revision!==revision))
      throw new PaperCatalogError(409,"发布版本已变化，请重新核验。");
    if (rawRecords.length!==ids.length || rawRecords.some((row,index)=>row.id!==ids[index]))
      throw new PaperCatalogError(404,"指定版本的文献资料不存在或不可用。");
    if (new Set(rawRecords.map(row=>row.dsKey)).size!==ids.length || rawRecords.some(row=>!identifier(row.dsKey) ||
        row.catalogSummary!==undefined || (row.need.datasetId!==undefined && row.need.datasetId!==row.dsKey)))
      throw new PaperCatalogError(503,"资料身份与当前发布不一致。");
    return {head:{generation,revision},rawRecords,records:rawRecords.map(visibleRecord)};
  }
  async function current(ids:string[],expected?:{generation:string;revision:string}) {
    const {head,records}=await loadCurrent(ids,expected);
    return {head,records};
  }
  async function get(id:unknown,expected?:{generation:string;revision:string}) {
    if (typeof id!=="string" || !paperId(id)) throw new PaperCatalogError(404);
    const {records:[record],rawRecords:[raw],head}=await loadCurrent([id],expected);
    return {record,raw,head};
  }
  // Pin even legacy requests for the duration of this read. Never take a
  // cached excerpt or an archived edition as authority for a new delivery.
  async function childRead(id:unknown,{signal,expectedHead}:ChildRead) {
    async function verified(expected?:PaperCurrentHead) {
      signal?.throwIfAborted();
      try {return await get(id,expected);}
      finally {signal?.throwIfAborted();}
    }
    const {record,raw,head}=await verified(expectedHead);
    async function deliver<T>(value:T):Promise<T> {
      const latest=await verified(head);
      if(latest.record.dsKey!==record.dsKey)throw new PaperCatalogError(503,"当前资料身份无法核验。");
      return value;
    }
    return {record,raw,head,deliver};
  }
  async function page({cursor = "", limit = 250, view}: {cursor?:unknown;limit?:unknown;view?:unknown}, internalIndex=false) {
    const size = Number(limit);
    if (typeof cursor !== "string" || cursor.length > 1000 || !Number.isInteger(size) || size < 1 || size > 500)
      throw new PaperCatalogError(400);
    const mode = internalIndex ? "question-index" : view === "map" || view === "catalog" ? view : "full";
    const {revision,...page} = await fromStore(store.page(cursor,size));
    return {
      revision,
      cacheKey:JSON.stringify([revision,cursor,size,mode]),
      read() {
        const visible=internalIndex?page.records:page.records.map(visibleRecord);
        const records = mode === "full" ? visible : visible.map(mode === "map" ? paperMapSummary : paperCatalogSummary);
        return literatureDisplay({...page,records:internalIndex?withoutQueryHighlight(records):records});
      },
    };
  }
  return {
    page,current,
    studyDirectory:store.studyDirectory,
    comparisonEntry:store.comparisonEntry,
    async publicationHead() {
      const {generation,revision}=await fromStore(store.getPublished([]));
      return {generation,revision};
    },
    async batch(ids: unknown) {
      if (!Array.isArray(ids) || !ids.length || ids.length > 20 || !ids.every(id => typeof id === "string" && paperId(id)))
        throw new PaperCatalogError(400);
      // Compatibility read for old archives. This response has no current head.
      return literatureDisplay((await fromStore(store.getMany(ids))).map(visibleRecord));
    },
    async detail(id: unknown) {
      return (await get(id)).record;
    },
    async evidence(id: unknown, options:ChildRead & {fresh?:boolean} = {}) {
      const {fresh=false,signal}=options;
      const {record,head,deliver}=await childRead(id,options);
      const stored=storedDatasetMetadata(record);
      const datasetDoi=record.dsKey.startsWith("doi:")?doiIdentifier(record.dsKey):undefined;
      const identity=datasetDoi?{datasetDoi}:{};
      if(record.assertionCatalogKind==="metadata-only")return deliver({data:{...identity,dataset:stored,papers:[]},cached:true});
      const reader = assertion?.();
      if (!reader) {
        const papers=publishedExcerpts(record);
        if (!papers.length) throw new PaperCatalogError(503,"当前发布未提供可核验的原文证据。");
        return deliver({data:{...identity,dataset:stored,papers},cached:false});
      }
      const cacheKey=JSON.stringify([head.generation,head.revision,record.id,record.dsKey]);
      const cached = evidenceCache.get(cacheKey);
      if (!fresh && cached && Date.now() - cached.time < 600000) return deliver({data:cached.data,cached:true});
      const identities = publishedUsages(record);
      try {
        const fetched = await reader.evidence(record.dsKey,identities);
        await deliver(fetched);
        if (fetched.papers.some(p=>!identities.some(i=>i.paperId===p.paperId && i.datasetId===p.datasetId)))
          throw new PaperCatalogError(503);
        const paperDoi=paperUsageDois(record);
        const data:PaperDatasetEvidence={...identity,dataset:fetched.dataset??stored,papers:fetched.papers.map(paper=>{
          const doi=paperDoi(paper.paperId,paper.datasetId);
          return doi?{...paper,doi}:paper;
        })};
        signal?.throwIfAborted();
        evidenceCache.set(cacheKey,{time:Date.now(),data});
        if (evidenceCache.size > 128) evidenceCache.delete(evidenceCache.keys().next().value!);
        return {data,cached:false};
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof PaperCatalogError && error.status!==503) throw error;
        throw new PaperCatalogError(503,"论文摘要与原文暂时无法读取");
      }
    },
    async questions(id: unknown, cursor: unknown = "", options:ChildRead = {}) {
      if (typeof cursor !== "string" || cursor.length > 3000) throw new PaperCatalogError(400);
      const {record,raw,head,deliver}=await childRead(id,options);
      if(record.assertionCatalogKind==="metadata-only"){
        if(cursor)throw new PaperCatalogError(400,"研究问题分页已失效。");
        return deliver({items:[],nextCursor:null});
      }
      const reader = assertion?.();
      if (!reader) {
        const result=publishedQuestions(record,raw,head.revision,cursor,options.expectedHead && head.generation);
        const confirmed=await deliver(result);
        if (!confirmed) throw new PaperCatalogError(404,"当前发布未收录该资料的关联研究问题。");
        return confirmed;
      }
      try {
        const page=await reader.questions(record.dsKey,cursor);
        await deliver(page);
        const usages=publishedUsages(record);
        if (page.items.some(q=>!usages.some(u=>u.paperId===q.paperId && u.datasetId===q.datasetId))) throw new PaperCatalogError(503);
        return page;
      } catch(error) {
        options.signal?.throwIfAborted();
        if (error instanceof PaperCatalogError && error.status!==503) throw error;
        throw new PaperCatalogError(503,"论文研究问题暂时无法读取，请重试。");
      }
    },
    async search(query: unknown, signal: AbortSignal) {
      if (typeof query !== "string" || !query.trim() || query.trim().length > 240)
        throw new PaperCatalogError(400,"请输入数据集名称或 DOI（不超过 240 字）。");
      try {
        signal.throwIfAborted();
        const stamp=await fromStore(store.beginLookup(query.trim()));
        signal.throwIfAborted();
        const hit = await lookup({name:query.trim(),facets:[],region:[]},signal,()=>{});
        signal.throwIfAborted();
        const records=await publishPaperMatches(store,hit,stamp,signal);
        return {records:literatureDisplay(records),cached:false,
          incomplete:[...hit.incomplete,...(hit.spatialUnavailable?["空间范围暂时未知，原资料仍可查阅。"]:
            records.length!==hit.records.length?["部分检索结果未获当前目录接纳。"]:[])]};
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof PaperCatalogError) throw error;
        throw new PaperCatalogError(503,"文献资料查询未完成，请重试。");
      }
    },
  };
}

export type PaperCatalogAccess = ReturnType<typeof paperCatalogAccess>;
