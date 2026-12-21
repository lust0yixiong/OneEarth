export const defaultHomeQuestions = [
  "研究西北太平洋2020—2023年的海表温度、叶绿素和海色变化，可以找到哪些卫星与其他资料？说明变量、版本和入口。",
  "想研究长白山地区2010—2023年的活动变化，需要气体、地震、形变与热异常哪些已有记录？请查找数据与论文用法。",
  "研究川西地区2020—2023年的地表形变，想找GNSS位移、InSAR产品和相关误差资料。有哪些已有数据与论文用法？",
  "为青藏高原东北缘做地质填图，需要哪些多光谱或高光谱影像、地质图、DEM和地面样品记录？",
  "研究大兴安岭2020—2023年的森林结构，想找树高、冠层覆盖度、LiDAR与样地资料，请说明变量和证据来源。",
];
export const maxHomeQuestions=20;
export const maxHomeQuestionLength=1000;
export interface PublishedHomeQuestion {
  questionKey:string;
  title:string;
  questionVersion:string;
  source:{namespace:string;revision:string|null};
  catalogue?:{generation:string;revision:string};
}
export interface ChatHomeConfig {questions:string[];revision:string;questionItems?:PublishedHomeQuestion[]}

const acclipRq1Key="question.v1:earthnano:6e87e949-a801-4bc6-af3b-6667e9728a71:RQ1";
export function isAcclipRq1(questionKey:unknown,questionVersion:unknown,namespace:unknown) {
  return questionKey===acclipRq1Key&&questionVersion==="e1604"&&namespace==="earthnano";
}

const token=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.trim()===value;
function publishedQuestion(value:unknown):value is PublishedHomeQuestion {
  if(!value||typeof value!=="object")return false;
  const item=value as Partial<PublishedHomeQuestion>;
  return token(item.questionKey)&&item.questionKey!=="."&&item.questionKey!==".."&&
    token(item.title)&&token(item.questionVersion)&&token(item.source?.namespace)&&token(item.source?.revision);
}
function paperRelationReference(value:unknown):PublishedHomeQuestion|undefined {
  if(!value||typeof value!=="object")return;
  const {questionKey,title,questionVersion,source,catalogue,label,editionLabel,verification}=value as
    Partial<PublishedHomeQuestion>&{source?:{revisionState?:unknown};label?:unknown;editionLabel?:unknown;verification?:unknown};
  if(!token(questionKey)||!token(title)||!token(questionVersion)||!source||
    !isAcclipRq1(questionKey,questionVersion,source.namespace)||source.revision!==null||source.revisionState!=="unknown"||
    !catalogue||!token(catalogue.generation)||!token(catalogue.revision)||
    label!=="论文所列资料"||editionLabel!=="版次未核"||verification!=="paper_relation_only")return;
  return {questionKey,title,questionVersion,source:{namespace:source.namespace,revision:null},
    catalogue:{generation:catalogue.generation,revision:catalogue.revision}};
}
export function samePublication(a:PublishedHomeQuestion,b:PublishedHomeQuestion) {
  return a.questionKey===b.questionKey&&a.questionVersion===b.questionVersion&&
    a.source.namespace===b.source.namespace&&a.source.revision===b.source.revision&&
    a.catalogue?.generation===b.catalogue?.generation&&a.catalogue?.revision===b.catalogue?.revision;
}

export function parseHomeQuestions(value:unknown):string[]{
  if(!Array.isArray(value) || value.length>maxHomeQuestions)throw Error("首页最多配置 "+maxHomeQuestions+" 个问题。");
  const questions=value.map((text,i)=>{
    if(typeof text!=="string" || !text.trim())throw Error("请填写问题 "+(i+1)+"，或删除这一项。");
    if(text.trim().length>maxHomeQuestionLength)throw Error("问题 "+(i+1)+" 不能超过 "+maxHomeQuestionLength+" 字。");
    return text.trim();
  });
  if(new Set(questions).size!==questions.length)throw Error("问题有重复，请修改后再保存。");
  return questions;
}
export function parseChatHomeConfig(value:unknown):ChatHomeConfig{
  const config=value as (Partial<ChatHomeConfig>&{questionReferences?:unknown})|null;
  if(!config || typeof config.revision!=="string" || !/^[a-f0-9]{64}$/.test(config.revision))throw Error("首页问题配置格式无效。");
  const base={questions:parseHomeQuestions(config.questions),revision:config.revision};
  if(!Array.isArray(config.questionItems)&&!Array.isArray(config.questionReferences))return base;
  const rawItems=Array.isArray(config.questionItems)?config.questionItems:[];
  const rawReferences=Array.isArray(config.questionReferences)?config.questionReferences.filter(item=>
    item&&typeof item==="object"&&item.questionKey===acclipRq1Key):[];
  const items:PublishedHomeQuestion[]=rawItems.filter(publishedQuestion).filter(item=>item.questionKey!==acclipRq1Key)
    .map(({questionKey,title,questionVersion,source})=>({questionKey,title,questionVersion,source}));
  const counts=new Map<string,number>();
  for(const item of [...rawItems,...rawReferences]){
    if(item&&typeof item==="object"&&token(item.questionKey))
      counts.set(item.questionKey,(counts.get(item.questionKey)??0)+1);
  }
  for(const reference of rawReferences){
    const item=paperRelationReference(reference);
    if(item)items.push(item);
  }
  return {...base,questionItems:items.filter(item=>counts.get(item.questionKey)===1)};
}
