import {Fragment,useEffect,useMemo,type ReactNode} from "react";
import {BookOpen,ChevronDown,ChevronRight} from "lucide-react";
import {answerBlocks,blockText,splitCatalogueTimeEvidence,type AnswerBlock} from "../domain/answer-blocks";
import {answerTokens,renderAnswerMath,revealAnswerText} from "../domain/answer-math";
import {citationLabel,citationDetails,type CitationDetails} from "../domain/answer-sources";
import {CitationLink} from "./CitationLink";
import type {AnswerReference} from "../domain/types";
import {materialLinkDisplay,webMaterial} from "../domain/web-material";

const safeUrl=(s:string)=>{try{const u=new URL(s);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}};
function AnswerMath({tex,display,raw}:{tex:string;display?:boolean;raw:string}) {
  const html=useMemo(()=>renderAnswerMath(tex,display),[tex,display]);
  return html?<span className={display?"answer-math display":"answer-math"} dangerouslySetInnerHTML={{__html:html}}/>:<code className="answer-math-fallback">{raw}</code>;
}
interface Props {
  quote?:(reference:AnswerReference,number:number)=>void;
  selectedReferenceNumbers?:ReadonlySet<number>;
  text:string; references:AnswerReference[]; inspect:(id:string,number?:number)=>void; hover?:(id:string|null)=>void;
  details?:CitationDetails[];
  inCell?:ReadonlySet<string>; focused?:string; limitation?:string; open?:(refs:AnswerReference[])=>void;
  animate?:boolean; onComplete?:()=>void;
  savedActions?: ReadonlyMap<number,()=>void>;
  catalogueActions?: ReadonlyMap<number,()=>void>;
}
export function AnswerContent({quote,selectedReferenceNumbers,text,references,details,inspect,hover,inCell,focused,limitation,open,onComplete,savedActions,catalogueActions}:Props) {
  const {prose,evidence}=useMemo(()=>splitCatalogueTimeEvidence(answerBlocks(materialLinkDisplay(text))),[text]);
  // The server returns a fully validated answer, not model token deltas.
  // Display available text and its source actions in the same paint.
  const limit=Infinity;
  useEffect(()=>{onComplete?.();},[text,onComplete]);
  function inline(line:string):ReactNode[] {
    const tokens=answerTokens(line);
    const emphasis=tokens.filter(t=>t.kind==="text").flatMap(t=>[...t.raw.matchAll(/\*\*/g)].map(m=>t.start+m.index));
    if(emphasis.length>=2){
      const [start,end]=emphasis;
      return [<Fragment key="before">{inline(line.slice(0,start))}</Fragment>,<strong key="strong">{inline(line.slice(start+2,end))}</strong>,<Fragment key="after">{inline(line.slice(end+2))}</Fragment>];
    }
    return tokens.map((token,index)=>{
      if(token.kind==="math"){
        return <AnswerMath key={index} tex={token.tex!} display={token.display} raw={token.raw}/>;
      }
      if(token.kind==="code")return <code key={index}>{token.raw.replace(/^(`+)([\s\S]*)\1$/,"$2")}</code>;
      return <Fragment key={index}>{inlineText(token.raw)}</Fragment>;
    });
  }
  function inlineText(line:string):ReactNode[] {
    return line.split(/(〔\d+〕|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).map((part,i,parts)=>{
      const marker=/^〔(\d+)〕$/.exec(part);
      if(marker){
        const number=Number(marker[1]),ref=references[number-1];if(!ref)return part;
        const id=ref.kind==="asset"?ref.id:undefined;
        const observation=ref.kind==="asset"&&ref.evidenceLevel==="observation-file";
        const label=parts[i-1]?.trimEnd().endsWith(ref.title)?part:citationLabel(ref.title)+part;
        return <CitationLink key={i} reference={ref} number={number} label={label} details={details?.[number-1] || citationDetails(ref)}
          openSaved={ref.kind==="web"?savedActions?.get(number):undefined} openCatalogue={catalogueActions?.get(number)}
          quote={observation?undefined:quote} selected={selectedReferenceNumbers?.has(number)} inspect={id=>inspect(id,number)} hover={observation?undefined:hover} inCell={!!id&&inCell?.has(id)} focused={!!id&&focused===id}/>;
      }
      if(part.startsWith("**")&&part.endsWith("**"))return <strong key={i}>{inline(part.slice(2,-2))}</strong>;
      if(part.startsWith("`")&&part.endsWith("`"))return <code key={i}>{part.slice(1,-1)}</code>;
      const link=/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
      const href=link&&safeUrl(link[2]);
      if(!link||!href)return part;
      const material=webMaterial(href);
      const matches=catalogueActions?.size?references.flatMap((ref,index)=>
        ref.kind==="web"&&ref.title===link[1]&&safeUrl(ref.url)===href?[index+1]:[]):[];
      const openCatalogue=matches.length===1?catalogueActions?.get(matches[0]):undefined;
      return <a key={i} href={href} target="_blank" rel="noreferrer"
        onClick={openCatalogue?event=>{
          if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
          event.preventDefault();
          openCatalogue();
        }:undefined}
        data-web-material={material?.kind}
        title={material?material.label+" · 入口类型不代表已读取数据":undefined}>{link[1]}</a>;
    });
  }
  function sourceButton(raw:string) {
    const prose=answerTokens(raw).filter(t=>t.kind==="text").map(t=>t.raw).join("");
    const group=[...new Set([...prose.matchAll(/〔(\d+)〕/g)].map(m=>references[+m[1]-1]).filter(Boolean))];
    return group.length&&open?<button className="oe-block-sources" onClick={()=>open(group)}><BookOpen size={11}/>本段依据 {group.length}</button>:null;
  }
  function render(b:AnswerBlock,available:number) {
    if(b.kind==="table")return <div className="answer-table"><table data-columns={b.rows[0].length}><thead><tr>{b.rows[0].map((c,i)=><th key={i} scope="col">{inline(c)}</th>)}</tr></thead><tbody>{b.rows.slice(1).map((row,r)=><tr key={r}>{b.rows[0].map((_,i)=><td key={i} style={{textAlign:b.align[i]}}>{inline(row[i]||"")}</td>)}</tr>)}</tbody></table></div>;
    if(b.kind==="list"){const items=b.items.map((s,i)=><li key={i}>{inline(s)}</li>);return b.start===undefined?<ul>{items}</ul>:<ol start={b.start}>{items}</ol>;}
    if(b.kind==="code")return <pre><code>{b.text}</code></pre>;
    if(b.kind==="heading")return <h3>{inline(b.text)}</h3>;
    return <p>{inline(revealAnswerText(b.text,available))}</p>;
  }
  const limitationBlock=limitation&&<details className="oe-limitation">
    <summary><ChevronRight size={14} aria-hidden="true"/>仍需核验</summary>
    <p>{inline(materialLinkDisplay(limitation))}</p>{sourceButton(limitation)}
  </details>;
  const lead=Math.max(0,prose.findIndex(b=>b.kind!=="heading"));
  let offset=0;
  return <div className="answer-prose">{prose.map((b,i)=>{
    const available=limit-offset,raw=blockText(b);offset+=raw.length;
    if(available<=0)return null;
    const factLabel=i>lead&&b.kind==="heading"&&prose[i+1]?.kind==="paragraph"&&raw.length<=24;
    const factValue=i>lead+1&&b.kind==="paragraph"&&prose[i-1]?.kind==="heading"&&blockText(prose[i-1]).length<=24;
    const leadSources=i===lead&&b.kind==="paragraph"&&references.length?/(?:〔\d+〕\s*)+$/.exec(b.text):null;
    const blockClass=i===lead&&b.kind==="paragraph"?"oe-answer-lead":
      "oe-answer-block"+(factLabel?" answer-fact-label":factValue?" answer-fact-value":"");
    return <Fragment key={i}><div data-answer-start={i===0?"":undefined} className={blockClass}>
      {leadSources&&b.kind==="paragraph"?<><p>{inline(b.text.slice(0,leadSources.index))}</p>
        <div className="answer-lead-sources">{inline(leadSources[0])}</div></>:render(b,available)}
      {b.kind!=="code" && available>=raw.length && sourceButton(raw)}
    </div>
      {i===lead && available>=raw.length && limitationBlock}</Fragment>;
  })}
    {evidence && <>
      {!prose.length && <><p data-answer-start="">目录中的时间口径需逐条核对。</p>{limitationBlock}</>}
      <details className="chat-role catalogue-time-evidence">
        <summary>{evidence.title}<ChevronDown size={12} aria-hidden="true"/></summary>
        <div className="chat-role-body">
          {render(evidence.block,limit)}
          {sourceButton(blockText(evidence.block))}
        </div>
      </details>
    </>}
  </div>;
}
