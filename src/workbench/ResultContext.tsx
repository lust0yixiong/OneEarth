import type { ResultHint } from "./result-intent";
import { describeChoice, focusChoices, readPosition } from "./result-intent";
import { ArrowUpLeft, Check, BookOpen, FileText, MessageCircle } from "lucide-react";

export function ResultContext({text,items,attached,busy,needChoice,onSelect,onTopic}:{
  text:string;items:ResultHint[]; attached:ReadonlySet<string>; busy:boolean; needChoice:boolean;
  onSelect:(item:ResultHint)=>void;onTopic:()=>void;
}) {
  const position=needChoice && readPosition(text);
  const matches=position ? focusChoices(text,items) : items;
  const rows=position && matches.length ? matches : items;
  const note=position ? matches.length ? "你指的是哪一项？" : "本页没有这个序号。请选择资料或修改问题。" :
    needChoice ? "选择要带入的资料，或只按检索主题提问。" : "资料会在发送前核对。问题与标题只写入草稿。";
  return <div className="oe-result-context" aria-busy={busy}>
    <div className="oe-context-guide">
      <span role="status">{busy ? "正在核对当前资料…" : note}</span>
      {needChoice && <button type="button" onClick={onTopic} disabled={busy}>只按主题问</button>}
    </div>
    {rows.map(c=>{
      const done=c.kind==="paper"&&attached.has(c.id);
      const Icon=c.kind==="question"?MessageCircle:c.kind==="paper"?BookOpen:FileText;
      return <button key={c.kind+"-"+c.index} className="oe-context-entry" type="button" onClick={()=>onSelect(c)}
        disabled={busy || done} title={c.text}>
        <Icon size={15}/><b>{describeChoice(c)}</b><span>{c.text}</span>
        <small>{done ? <><Check size={14}/>已带入</> : c.kind==="paper" ? "带入提问" : <>{c.kind==="question"?"用此问题":"按标题问"}<ArrowUpLeft size={14}/></>}</small>
      </button>
    })}
  </div>;
}
