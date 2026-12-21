import type {Coordinate} from "./types";

export const defaultHomeQuestions = [
  "研究西北太平洋2020—2023年的海表温度、叶绿素和海色变化，可以找到哪些卫星与其他资料？说明变量、版本和入口。",
  "想研究长白山地区2010—2023年的活动变化，需要气体、地震、形变与热异常哪些已有记录？请查找数据与论文用法。",
  "研究川西地区2020—2023年的地表形变，想找GNSS位移、InSAR产品和相关误差资料。有哪些已有数据与论文用法？",
  "为青藏高原东北缘做地质填图，需要哪些多光谱或高光谱影像、地质图、DEM和地面样品记录？",
  "研究大兴安岭2020—2023年的森林结构，想找树高、冠层覆盖度、LiDAR与样地资料，请说明变量和证据来源。",
];
export const maxHomeQuestions=20;
export const maxHomeQuestionLength=1000;
export interface PublishedQuestionAnchor {
  point:Coordinate;
  kind:"point"|"coverage";
  group:number;
}
export interface PublishedHomeQuestion {
  questionKey:string;
  title:string;
  questionVersion:string;
  source:{namespace:string;revision:string|null};
  catalogue?:{generation:string;revision:string};
  anchors?:readonly PublishedQuestionAnchor[];
}
export interface QuestionRotationPage {
  items:PublishedHomeQuestion[];
  total:number;
  revision:string;
  nextCursor:string|null;
}
export interface ChatHomeConfig {
  questions:string[];
  revision:string;
  questionItems?:PublishedHomeQuestion[];
  rotation?:QuestionRotationPage;
}

const acclipRq1Key="question.v1:earthnano:6e87e949-a801-4bc6-af3b-6667e9728a71:RQ1";
const token=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.trim()===value;
const publicQuestionVersion=/^[A-Za-z0-9._-]+$/;
const publishedQuestionKey=/^question\.v1:earthnano:(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2})+:(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2})+$/;

export function isPublishedPaperRelation(questionKey:unknown,questionVersion:unknown,namespace:unknown) {
  if(namespace!=="earthnano"||!token(questionKey)||!publishedQuestionKey.test(questionKey)||
    !token(questionVersion)||!publicQuestionVersion.test(questionVersion))return false;
  return questionKey!==acclipRq1Key||questionVersion==="e1604";
}

function publishedQuestion(value:unknown):value is PublishedHomeQuestion {
  if(!value||typeof value!=="object")return false;
  const item=value as Partial<PublishedHomeQuestion>;
  return token(item.questionKey)&&item.questionKey!=="."&&item.questionKey!==".."&&
    token(item.title)&&token(item.questionVersion)&&token(item.source?.namespace)&&token(item.source?.revision);
}
function parseQuestionAnchors(value:unknown):PublishedQuestionAnchor[]|undefined {
  if(!Array.isArray(value)||value.length>8)return;
  const anchors:PublishedQuestionAnchor[]=[];
  const coordinates=new Set<string>();
  for(const entry of value){
    if(!entry||typeof entry!=="object"||Array.isArray(entry))continue;
    const {point,kind,group}=entry as Partial<PublishedQuestionAnchor>;
    if(!Array.isArray(point)||point.length!==2||(kind!=="point"&&kind!=="coverage")||
      typeof group!=="number"||!Number.isInteger(group)||group<0||group>7)continue;
    const [lon,lat]=point;
    if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)continue;
    const coordinate=JSON.stringify([Math.abs(lat)===90?0:lon===180?-180:lon,lat]);
    if(coordinates.has(coordinate))continue;
    coordinates.add(coordinate);
    anchors.push({point:[lon,lat],kind,group});
  }
  return anchors.length?anchors:undefined;
}
function paperRelationReference(value:unknown):PublishedHomeQuestion|undefined {
  if(!value||typeof value!=="object")return;
  const {questionKey,title,questionVersion,source,catalogue,label,editionLabel,verification,anchors}=value as
    Partial<PublishedHomeQuestion>&{source?:{revisionState?:unknown};label?:unknown;editionLabel?:unknown;verification?:unknown};
  if(!token(questionKey)||typeof title!=="string"||!title.trim()||!token(questionVersion)||!source||
    !isPublishedPaperRelation(questionKey,questionVersion,source.namespace)||source.revision!==null||source.revisionState!=="unknown"||
    !catalogue||!token(catalogue.generation)||!token(catalogue.revision)||
    label!=="论文所列资料"||editionLabel!=="版次未核"||verification!=="paper_relation_only")return;
  const points=parseQuestionAnchors(anchors);
  return {questionKey,title,questionVersion,source:{namespace:source.namespace,revision:null},
    catalogue:{generation:catalogue.generation,revision:catalogue.revision},...(points?{anchors:points}:{})};
}
export function sameQuestionCatalogue(a:PublishedHomeQuestion|undefined,b:PublishedHomeQuestion|undefined) {
  return a?.catalogue?.generation===b?.catalogue?.generation&&a?.catalogue?.revision===b?.catalogue?.revision;
}
export function parseQuestionRotation(value:unknown):QuestionRotationPage|undefined {
  if(!value||typeof value!=="object")return;
  const {questionRotation,questionReferences}=value as {questionRotation?:unknown;questionReferences?:unknown};
  if(!questionRotation||typeof questionRotation!=="object")return;
  const {total,revision,nextCursor}=questionRotation as Partial<QuestionRotationPage>;
  if(typeof total!=="number"||!Number.isSafeInteger(total)||total<0||!token(revision)||
    (nextCursor!==null&&!token(nextCursor)))return;
  const references=questionReferences===undefined&&total===0?[]:questionReferences;
  if(!Array.isArray(references)||references.length>12||references.length>total)return;
  if(total>0&&references.length===0)return;
  if((total===0||references.length===total)&&nextCursor!==null)return;
  const items:PublishedHomeQuestion[]=[];
  const keys=new Set<string>();
  for(const reference of references){
    const item=paperRelationReference(reference);
    if(!item||keys.has(item.questionKey)||(items.length>0&&!sameQuestionCatalogue(items[0],item)))return;
    items.push(item);
    keys.add(item.questionKey);
  }
  return {items,total,revision,nextCursor};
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
  const rotation=parseQuestionRotation(value);
  if(rotation){
    // The published pool never merges with the legacy question lists.
    if((rotation.items.length===rotation.total)!==(rotation.nextCursor===null))return base;
    if(Array.isArray(config.questionItems)&&config.questionItems.some(item=>
      item&&rotation.items.some(reference=>reference.questionKey===item.questionKey)))return base;
    return {...base,rotation};
  }
  if(Object.hasOwn(config,"questionRotation"))return base;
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
