import {validPaperHead} from "../src/domain/current-paper";
import {parseSourceReadLocators} from "../src/domain/source-read-locator";
import type {PaperRecord} from "../src/domain/paper-record";
import {paperId} from "../src/domain/paper-record";
import {studyRequest,paperResultKind, sourceReadKind, type PaperCurrentHead, type PaperQueryOutput, type SourceReadInput,
  type SourceReadResult, type SourceReadTarget} from "./discovery-materials-contract";
import {publicPage} from "./fetch-pages";
import {PaperCatalogError, type PaperCatalogAccess} from "./paper-catalog-access";
import {readPlannedSources, type TurnSourceReader} from "./turn-reading";
import type {Payload} from "./task-store";
import {webToolGrantPattern} from "./web-tool-contract";
import {GrantHeadMismatch} from "./spatial-grant-publication";
import {EntryTooLarge} from "./comparison-entry";

const only = (value: Record<string,unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
const text = (value: unknown, limit: number): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= limit;
const paperIdentity = (value: unknown): value is string => typeof value === "string" && paperId(value);
const headToken = (value:unknown):value is string=>text(value,1200) && value===value.trim() && !/[\x00-\x1f\x7f]/.test(value);
const object = (value: unknown): value is Record<string,unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export async function queryPaperCatalog(catalog: PaperCatalogAccess, input: Record<string,unknown>, signal: AbortSignal, haina?:import("./spatial-grant-publication").HainaSnapshot) {
  signal.throwIfAborted();
  const {operation} = input;
  const invalid = () => new PaperCatalogError(400,"论文目录操作或参数无效。");
  function parentHead():PaperCurrentHead|undefined {
    const {expectedHead}=input;
    if(expectedHead===undefined)return;
    if(!validPaperHead(expectedHead))throw invalid();
    return {generation:expectedHead.generation,revision:expectedHead.revision};
  }
  function result<K extends keyof PaperQueryOutput>(operation: K, value: PaperQueryOutput[K]) {
    signal.throwIfAborted();
    return {kind:paperResultKind,operation,value};
  }
  switch (operation) {
    case "study-index": {
      if(!studyRequest(input))throw invalid();
      try{
        if(!catalog.studyDirectory)throw new PaperCatalogError(503);
        return result(operation,await catalog.studyDirectory(input,signal,haina));
      }catch(error){
        signal.throwIfAborted();
        if(error instanceof GrantHeadMismatch)throw new PaperCatalogError(409);
        throw new PaperCatalogError(503,"研究目录当前不可核验。");
      }
    }
    case "comparison-entry": {
      const {expectedHead,query,type,source,section}=input;
      const home=input.entryPoint==="home";
      if (!only(input,["operation","expectedHead","query","type","source","section",...(home?["entryPoint"]:[])]) ||
          (home && (query!=="" || type!=="" || source!=="paper")) ||
          !object(expectedHead) || !only(expectedHead,["generation","revision"]) ||
          !headToken(expectedHead.generation) || !headToken(expectedHead.revision) ||
          typeof query!=="string" || (!home && !text(query,1000)) || query.includes("\0") || typeof type!=="string" || type.length>1000 ||
          type.includes("\0") || (source!=="" && source!=="paper") || section!=="clues") throw invalid();
      try {
        if(!catalog.comparisonEntry) throw new PaperCatalogError(503);
        return result(operation,await catalog.comparisonEntry({operation,query:query.trim(),type,source,section,...(home && {entryPoint:"home" as const}),
          expectedHead:{generation:expectedHead.generation,revision:expectedHead.revision}},signal));
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof EntryTooLarge) throw error;
        if (error instanceof GrantHeadMismatch) throw new PaperCatalogError(409,"对照目录版本已变更。");
        throw new PaperCatalogError(503,"当前对照入口无法完整核验。");
      }
    }
    case "current": {
      const {ids,expectedHead}=input;
      if (!only(input,["operation","ids","expectedHead"]) || !Array.isArray(ids) || !ids.every(paperIdentity)) throw invalid();
      let expected:{generation:string;revision:string}|undefined;
      if (expectedHead!==undefined) {
        if (!validPaperHead(expectedHead)) throw invalid();
        expected={generation:expectedHead.generation,revision:expectedHead.revision};
      }
      const value=await catalog.current(ids,expected);
      signal.throwIfAborted();
      return {kind:paperResultKind,operation,value};
    }
    case "records":
      if (!only(input,["operation","ids"])) throw invalid();
      return result(operation,await catalog.batch(input.ids));
    case "list":
      if (!only(input,["operation","cursor","limit","view"]) || typeof input.cursor !== "string" ||
        typeof input.limit !== "number" || !["full","catalog","map","question-index"].includes(input.view as string)) throw invalid();
      const page = await catalog.page(input,input.view==="question-index");
      const value = page.read();
      const list = {...value,catalog:{...value.catalog,revision:page.revision}};
      return result(operation,list);
    case "questions":
      if (!only(input,["operation","id","cursor","expectedHead"]) || !paperIdentity(input.id) || typeof input.cursor !== "string") throw invalid();
      return result(operation,await catalog.questions(input.id,input.cursor,{signal,expectedHead:parentHead()}));
    case "evidence":
      if (!only(input,["operation","id","expectedHead"]) || !paperIdentity(input.id)) throw invalid();
      return result(operation,(await catalog.evidence(input.id,{signal,expectedHead:parentHead()})).data);
    case "search":
      if (!only(input,["operation","query"])) throw invalid();
      return result(operation,await catalog.search(input.query,signal));
    default:
      throw invalid();
  }
}

export type SourceReadJob = {kind:typeof sourceReadKind;input:SourceReadInput;paperHead?:{generation:string;revision:string}};

export function prepareSourceRead(input: Record<string,unknown>, fetchAllowed: boolean): {body:SourceReadJob} | {issue:string} {
  const invalid = {issue:"精确读取须指定问题和 1–3 项有效的稳定来源，且只接受读取所需的工具许可。"};
  const grant = input.runtimeWebToolGrant;
  if (!only(input,["question","targets","deepseekFetch","runtimeWebToolGrant"]) || !text(input.question,4000) ||
    !Array.isArray(input.targets) || !input.targets.length || input.targets.length > 3 ||
    (grant !== undefined && (typeof grant !== "string" || !webToolGrantPattern.test(grant))) ||
    (input.deepseekFetch !== undefined && typeof input.deepseekFetch !== "boolean")) return invalid;
  const targets: SourceReadTarget[] = [];
  for (const target of input.targets) {
    if (!object(target)) return invalid;
    if (target.kind === "paper" && only(target,["kind","id"]) && paperIdentity(target.id)) {
      if (!targets.some(t => t.kind === "paper" && t.id === target.id)) targets.push({kind:"paper",id:target.id});
      continue;
    }
    if (target.kind !== "web" || !only(target,["kind","url","title","discoveredBy","locators"]) ||
      !text(target.url,2000) || !publicPage(target.url) || !text(target.title,360) ||
      (target.discoveredBy !== undefined && target.discoveredBy !== "user" && target.discoveredBy !== "assistant")) return invalid;
    const locators=parseSourceReadLocators(target.locators);
    if(target.locators!==undefined&&!locators)return invalid;
    const previous=targets.find(t=>t.kind==="web"&&t.url===target.url);
    if(previous?.kind==="web"&&JSON.stringify(previous.locators)!==JSON.stringify(locators))return invalid;
    // Keep the requested identity in the receipt. The transport independently validates and resolves it.
    if(!previous)targets.push({kind:"web",url:target.url,title:target.title,discoveredBy:target.discoveredBy,...(locators?{locators}:{})});
  }
  return {body:{kind:sourceReadKind,input:{question:input.question,targets,deepseekFetch:input.deepseekFetch === true && fetchAllowed,
    ...(grant !== undefined ? {runtimeWebToolGrant:grant} : {})}}};
}

export async function runSourceRead(job: SourceReadJob, signal: AbortSignal, emit: (event:Payload) => void,
  catalog: Pick<PaperCatalogAccess,"detail"|"evidence"> & Partial<Pick<PaperCatalogAccess,"current">>,
  fetchAllowed: boolean, read:TurnSourceReader): Promise<Payload> {
  signal.throwIfAborted();
  const {question,targets,deepseekFetch} = job.input;
  const papers: PaperRecord[] = [], issues:string[] = [];
  const paperEvidence: NonNullable<SourceReadResult["paperEvidence"]> = [];
  const web = targets.filter(target => target.kind === "web");
  const ids=targets.flatMap(target=>target.kind==="paper"?[target.id]:[]);
  const head=job.paperHead;
  const verify=async()=>{
    signal.throwIfAborted();
    if (!catalog.current || !head) throw new PaperCatalogError(503);
    const result=await catalog.current(ids,head);
    signal.throwIfAborted();
    return result.records;
  };
  let timedOut=false;
  const progress={id:"source-read",area:"reading"} as const;
  emit({researchProgressFact:{...progress,status:"running"}});
  const denied=()=>{
    signal.throwIfAborted();
    emit({researchProgressFact:{...progress,status:"failed"}});
    const error="所选资料当前发布无法核验，请重新选择。";
    return {sourceReadResult:{papers:[],searches:[],issues:[error]},error,code:"source_read_unavailable"};
  };
  const pending:Payload[]=[];
  const readPaper = async (paper:PaperRecord) => {
    signal.throwIfAborted();
    const id=paper.id;
    const call = {id:"read-paper-" + id,kind:"tool",name:"读取指定文献资料",input:id};
    emit({stage:"正在读取指定文献资料",call:{...call,status:"running"}});
    papers.push(paper);
    const metadataOnly=paper.assertionCatalogKind==="metadata-only";
    pending.push({finding:{id:call.id,source:"文献资料",summary:metadataOnly?"已读取指定版本的数据集元数据。":"已读取指定版本的论文记录。",items:[{assetId:paper.id,title:paper.need.product}]},
      sourceReadProgress:{papers:[paper]}});
    if(metadataOnly){
      pending.push({call:{...call,status:"done",output:JSON.stringify({id,stage:"assertion-record",papers:0,assertionCatalogKind:paper.assertionCatalogKind})}});
      return;
    }
    try {
      const {data} = await catalog.evidence(id,{fresh:true,signal,expectedHead:head});
      signal.throwIfAborted();
      if (!data.dataset && !data.papers.length) throw new PaperCatalogError(404,"断言库未返回此记录的内容。");
      const material = {id,evidence:data,readAt:new Date().toISOString()};
      paperEvidence.push(material);
      pending.push({call:{...call,status:"done",output:JSON.stringify({id,stage:"assertion-excerpt",papers:data.papers.length})},
        sourceReadProgress:{paperEvidence:[material]}});
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof PaperCatalogError) || error.status!==503) throw error;
      const issue = id + "：" + error.message + " 已保留指定版本的论文记录。";
      issues.push(issue);
      pending.push({call:{...call,status:"partial",error:issue,output:JSON.stringify({id,stage:"assertion-record"})}});
    }
  };
  // No web callback or partial finding until the entire explicit selection passes.
  if (ids.length) {
    try {
      const selected=await verify();
      for (const paper of selected) await readPaper(paper);
      await verify();
    } catch {return denied();}
    for (const event of pending) {signal.throwIfAborted();emit(event);}
  }
  signal.throwIfAborted();
  const searches=await readPlannedSources({action:"read",targets:web},question,signal,{
      read,configuredFetch:deepseekFetch === true && fetchAllowed,
      stage:(stage,runs) => emit({stage,...(runs ? {searches:runs.map(row=>({...row,hits:[...row.hits]}))} : {})}),
      report:call => emit({call}),
      onTimeout:()=>{timedOut=true;},
    });
  if (web.length && ids.length) {
    try {await verify();} catch {return denied();}
  }
  for (const run of searches) {
    if (run.status === "failed") issues.push(run.query + "：" + (run.error || "指定来源不可用。"));
    else for(const hit of run.hits)if(hit.locatorResults?.some(result=>result.status!=="found"))
      issues.push(run.query + "：" + (run.warning || "未完整取得指定位置的材料。"));
  }
  signal.throwIfAborted();
  const readCount=papers.length+searches.filter(run=>run.status==="done"&&run.hits.some(hit=>!!hit.pageExcerpt)).length;
  const status=readCount===targets.length&&!issues.length?"done":readCount?"partial":timedOut?"timeout":"failed";
  emit({researchProgressFact:{...progress,status,...(status==="done"||status==="partial"?{count:readCount}:{})}});
  const sourceReadResult:SourceReadResult = {searches,papers,issues,...(paperEvidence.length ? {paperEvidence} : {})};
  if (!papers.length && !searches.some(run => run.status === "done" && run.hits.length))
    return {sourceReadResult,error:"没有取得指定来源的材料。",code:"source_read_unavailable"};
  return {sourceReadResult};
}
