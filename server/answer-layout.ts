import {readLayout,type AnswerLayout} from "../src/domain/answer-composition";

export const layoutGuide=String.raw`
普通 answer 的正文先给结论与必要限定。短答遵守用户的句数；较长回答按判断分段，小标题用 Markdown 二级标题。产品长名可以用短称搭配完整 DOI。未经类型核验时说“关联 DOI”，不要根据同名、题名或发布入口断定是论文、软件或数据集。实际文件、时段和站点范围须分别核实，不写内部字段或操作名。
若本轮发现服务已返回候选，请在普通 answer 顶层同时给出 composition。这是展示建议，不是操作或额外的工作计划。按用户需求选 view：比较或列产品与 DOI 使用 table；推荐、只看简介或明确不要表格使用 resources；无关或不需组件使用 none。只展示一张卡，正文不再绘表。after 取正文中第一次说明产品的段落内一段唯一的连续原文（8–40 字）。highlights 只列本轮重点推荐且原文出现的产品全名或 DOI，最多六项，忽略反例。不能确定时填 []。不指定链接和操作。
只输出单个合法 JSON，字符串内的段落用转义字符 \n\n，避免未转义双引号和实际换行。结构示意（请替换全部占位文字）：
{"kind":"answer","message":"第一段说明最相关的资料。\n\n第二段说明待核项。","composition":{"view":"resources","after":"第一段说明最相关的资料","highlights":[]}}
`;

const layouts=new WeakMap<object,AnswerLayout|null>();
export const decisionLayout=(decision:object)=>layouts.get(decision)??undefined;
export const invalidSavedLayout=(decision:object)=>layouts.get(decision)===null;

// A producer may omit a suggestion. A persisted field that fails decoding
// must not silently re-enable inference on this or an older reader.
export function restoreLayout(decision:object,metadata?:{answerLayout?:unknown}){
 if(!metadata||!Object.hasOwn(metadata,"answerLayout")){layouts.delete(decision);return;}
 layouts.set(decision,readLayout(metadata.answerLayout)??null);
}
export function rememberLayout(decision:object,value:unknown){
 const valid=readLayout(value);
 if(valid)layouts.set(decision,valid);
}
// Only remove this optional field from an answer. All other grammar, evidence,
// authorization, and correction checks still run on the original decision.
export function separateLayout(raw:string):{raw:string;layout?:AnswerLayout}{
 if(!raw.includes("composition"))return {raw};
 try{
  const value=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/giu,""));
  if(value?.kind!=="answer"||typeof value.message!=="string"||!Object.hasOwn(value,"composition"))return {raw};
  const layout=readLayout(value.composition);
  delete value.composition;
  return {raw:JSON.stringify(value),layout};
 }catch{return {raw};}
}
