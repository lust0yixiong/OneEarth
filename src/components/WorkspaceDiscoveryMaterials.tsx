import type {WorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {useWebPreview} from "./use-web-preview";
import {ResearchReceiptFacts} from "./ResearchReceiptFacts";

/** The same saved source entries are used in live operations and delivered answers. */
export function WorkspaceDiscoveryMaterials({result}:{result:WorkspaceDiscoveryResult}){
  const hits=result.items.flatMap(item=>item.url?[{url:item.url,title:item.title,snippet:item.excerpt??""}]:[]);
  const preview=useWebPreview(hits);
  return <div onClick={preview} data-batch-id={result.batchId}>
    {result.limitation&&<p>{result.limitation}</p>}
    <ResearchReceiptFacts channels={result.channels} diagnostic={result.diagnostic} truncated={result.truncated}/>
    {!result.items.length&&<p>没有返回资料条目。</p>}
    {!!result.items.length&&<ul>{result.items.map(item=><li key={item.kind+":"+item.id}>
      {item.url?<a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>:<strong>{item.title}</strong>}
      <small>{item.catalogue?.level==="literature-index"?"论文索引":item.catalogue?.level==="catalogue-metadata"?"目录元数据":item.kind==="paper"?"论文":"数据集"} · {item.source}{item.catalogue?.version? " · "+item.catalogue.version:null}</small>
      {item.excerpt&&<p>{item.excerpt}</p>}
    </li>)}</ul>}
  </div>;
}
