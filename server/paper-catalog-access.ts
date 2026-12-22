import {literatureDisplay} from "../src/domain/literature-label";
import {randomUUID} from "node:crypto";
import {doiIdentifier, paperCatalogSummary, paperId, paperMapSummary, paperUsageDois, type PaperDatasetEvidence, type PaperRecord} from "../src/domain/paper-record";
import {configuredAssertionReader} from "./assertion-postgres";
import {searchPapers, type paperCache} from "./earthnano";
import {PaperCatalogUninitialized,type PaperCatalogStorage} from "./postgres-paper-catalog";

export class PaperCatalogError extends Error {
  constructor(readonly status: 400|404|503, message = "") { super(message); }
}

type FixtureCache = Pick<ReturnType<typeof paperCache>,"get"|"page"|"dataVersion"|"publicationRevision"|"saveBatch">;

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

function withoutQuestionPublication(record:PaperRecord):PaperRecord {
  if (!("questionPublication" in record)) return record;
  const {questionPublication:_,...plain}=record;
  return plain;
}

export function paperCatalogAccess(source: PaperCatalogStorage | FixtureCache,
  {lookup = searchPapers, assertion = configuredAssertionReader}: {
    lookup?: typeof searchPapers;
    assertion?: () => Pick<NonNullable<ReturnType<typeof configuredAssertionReader>>,"evidence"|"questions"> | undefined;
  } = {}) {
  // Explicit local fixtures retain the old adapter. The discovery process only supplies PostgreSQL.
  const publicationNamespace = randomUUID();
  const store:PaperCatalogStorage = "beginLookup" in source ? source : {
    async getMany(ids) {return ids.flatMap(id=>source.get(id) || []);},
    async page(cursor,limit) {
      const revision=publicationNamespace+":"+source.publicationRevision()+":"+source.dataVersion();
      return {...source.page(cursor,limit),cached:true,revision};
    },
    async beginLookup() {return "";},
    async publishLookup(records) {source.saveBatch(records);},
  };
  const evidenceCache = new Map<string,{time:number;data:PaperDatasetEvidence}>();
  async function fromStore<T>(read:Promise<T>) {
    try {return await read;}
    catch (error) {
      if (error instanceof PaperCatalogUninitialized) throw new PaperCatalogError(503,error.message);
      throw error;
    }
  }
  async function get(id: unknown) {
    if (typeof id === "string" && paperId(id)) return (await fromStore(store.getMany([id]))).map(withoutQuestionPublication)[0];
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
        const visible=internalIndex?page.records:page.records.map(withoutQuestionPublication);
        const records = mode === "full" ? visible : visible.map(mode === "map" ? paperMapSummary : paperCatalogSummary);
        return literatureDisplay({...page,records});
      },
    };
  }
  return {
    page,
    async batch(ids: unknown) {
      if (!Array.isArray(ids) || !ids.length || ids.length > 20 || !ids.every(id => typeof id === "string" && paperId(id)))
        throw new PaperCatalogError(400);
      return literatureDisplay((await fromStore(store.getMany(ids))).map(withoutQuestionPublication));
    },
    async detail(id: unknown) {
      const record = await get(id);
      if (!record) throw new PaperCatalogError(404);
      return record;
    },
    async evidence(id: unknown, {fresh = false, signal}: {fresh?:boolean;signal?:AbortSignal} = {}) {
      signal?.throwIfAborted();
      const record = await get(id);
      if (!record) throw new PaperCatalogError(404);
      const stored=storedDatasetMetadata(record);
      const datasetDoi=record.dsKey.startsWith("doi:")?doiIdentifier(record.dsKey):undefined;
      const identity=datasetDoi?{datasetDoi}:{};
      if(record.assertionCatalogKind==="metadata-only")return {data:{...identity,dataset:stored,papers:[]},cached:true};
      const reader = assertion();
      if (!reader) throw new PaperCatalogError(503,"暂时无法取得新的论文证据，已保留原资料。");
      const cached = evidenceCache.get(record.id);
      if (!fresh && cached && Date.now() - cached.time < 600000) return {data:cached.data,cached:true};
      const identities = (record.need.tabs.find(t => t.label === "论文用法（本页）")?.rows || [])
        .flatMap(row => typeof row[4] === "string" && typeof row[5] === "string" ? [{paperId:row[4],datasetId:row[5]}] : []);
      try {
        const fetched = await reader.evidence(record.dsKey,identities);
        const paperDoi=paperUsageDois(record);
        const data:PaperDatasetEvidence={...identity,dataset:fetched.dataset??stored,papers:fetched.papers.map(paper=>{
          const doi=paperDoi(paper.paperId,paper.datasetId);
          return doi?{...paper,doi}:paper;
        })};
        signal?.throwIfAborted();
        evidenceCache.set(record.id,{time:Date.now(),data});
        if (evidenceCache.size > 128) evidenceCache.delete(evidenceCache.keys().next().value!);
        return {data,cached:false};
      } catch {
        signal?.throwIfAborted();
        throw new PaperCatalogError(503,"论文摘要与原文暂时无法读取");
      }
    },
    async questions(id: unknown, cursor: unknown = "") {
      const record = await get(id);
      if (!record || typeof cursor !== "string" || cursor.length > 3000) throw new PaperCatalogError(400);
      if(record.assertionCatalogKind==="metadata-only")return {items:[],nextCursor:null};
      const reader = assertion();
      if (!reader) throw new PaperCatalogError(503,"按资料实时查询论文研究问题暂不可用。");
      try {return await reader.questions(record.dsKey,cursor);}
      catch {throw new PaperCatalogError(503,"论文研究问题暂时无法读取，请重试。");}
    },
    async search(query: unknown, signal: AbortSignal) {
      if (typeof query !== "string" || !query.trim() || query.trim().length > 240)
        throw new PaperCatalogError(400,"请输入数据集名称或 DOI（不超过 240 字）。");
      try {
        const stamp=await fromStore(store.beginLookup());
        signal.throwIfAborted();
        const hit = await lookup({name:query.trim(),facets:[],region:[]},signal,()=>{});
        signal.throwIfAborted();
        if(!hit.spatialUnavailable)await store.publishLookup(hit.records,stamp);
        return {records:literatureDisplay(hit.records.map(withoutQuestionPublication)),cached:false,
          incomplete:[...hit.incomplete,...(hit.spatialUnavailable?["空间范围暂时未知，原资料仍可查阅。"]:[])]};
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof PaperCatalogError) throw error;
        throw new PaperCatalogError(503,"文献资料查询未完成，请重试。");
      }
    },
  };
}

export type PaperCatalogAccess = ReturnType<typeof paperCatalogAccess>;
