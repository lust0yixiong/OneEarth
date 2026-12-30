import type {PaperRecord} from "../src/domain/paper-record";
import type {PaperPlan} from "./earthnano";
import type {Asset} from "../src/domain/datasets";
import {paperNameIdentity} from "./paper-name-identity";

// Lexical recall only. No term, including a place name, grants a download,
// proves coverage, or changes the published instrument or dataset identity.
const simplify=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const text=(s:string)=>" "+simplify(s)+" ";
const includes=(s:string,t:string)=>/\p{Script=Han}/u.test(t)?s.includes(t):s.includes(" "+t+" ");
const segmenter=new Intl.Segmenter("zh",{granularity:"word"});
const skip=new Set("of a the on with from in to for area region and data dataset datasets products product study field records measurements observations maps map observation derived global worldwide on 数据 数据集 资料 全球 观测 区域 研究 有吗 是否 公开 下载 可以 哪些 一个 分析 需要 相关".split(" "));
const words=(s:string)=>[...new Set([...segmenter.segment(simplify(s))].filter(w=>w.isWordLike&&w.segment.length>1&&!skip.has(w.segment)).map(w=>w.segment))];
const places=[
 ["青藏高原","tibetan plateau","qinghai tibet plateau","tibet plateau","tibet","西藏","藏东南"],
 ["himalaya","himalayas","himalayan","喜马拉雅"],["arctic","北极"],["antarctica","antarctic","南极"],
 ["yangtze","changjiang","长江"],["yellow river","黄河"],["amazon basin","amazon river","亚马孙"],
 ["china","中国"],["sichuan","四川"],["yunnan","云南"],["alaska","阿拉斯加"]
];
const directions=[
 ["southeast","southeastern","south eastern","south east","se","东南","藏东南"],
 ["northeast","northeastern","north eastern","north east","ne","东北"],
 ["northwest","northwestern","north western","north west","nw","西北"],
 ["southwest","southwestern","south western","south west","sw","西南"]
];
const variables=[
 ["insar","dinsar","interferometric synthetic aperture radar","sar interferometry","合成孔径雷达干涉","雷达干涉"],
 ["gnss","gps","global positioning system","global navigation satellite system","全球导航卫星","全球定位系统"],
 ["lidar","激光雷达"],["ndvi","normalized difference vegetation index","归一化植被指数"],
 ["gravimetry","gravity","重力"],["seismic","seismology","earthquake","地震"],
 ["precipitation","rainfall","降水","降雨"],["temperature","气温","温度"],["snow cover","积雪"],
 ["glacier","glaciers","冰川"],["evapotranspiration","蒸散发"],["permafrost","冻土"],
 ["runoff","streamflow","径流"],["soil moisture","土壤水分","土壤湿度"]
];
const phenomena=[
 ["velocity","velocities","rates","rate","速率","速度"],
 ["deformation","displacement","kinematics","geodetic","strain","形变","位移","应变","变形"]
];
const geoWords=new Set([...places,...directions].flat().flatMap(words));
const match=(s:string,group:string[])=>group.some(w=>includes(s,w));
const world=["global","worldwide","全球","全世界"];
const globalTitle=(s:string)=>match(s.replace(/global (?:positioning system|navigation satellite system)|全球(?:导航卫星|定位系统)/gu," "),world);
const instrument=(s:string)=>s.replace(/([a-z0-9])([\p{Script=Han}])/gu,"$1 $2").replace(/([\p{Script=Han}])([a-z0-9])/gu,"$1 $2");
function directionalPhrases(group:string[],area:string[]){
 const phrases:string[]=[];
 for(const place of area)for(const direction of group){
   if(/\p{Script=Han}/u.test(place)&&/\p{Script=Han}/u.test(direction))
     phrases.push(place+direction,direction+place);
   else phrases.push(direction+" "+place,direction+" margin of "+place,direction+" margin of the "+place,
     direction+" part of "+place,direction+" part of the "+place,place+" "+direction);
 }
 if(group.includes("东南")&&area.includes("西藏"))phrases.push("藏东南");
 return phrases;
}
export type SearchDocument={id:string;key:string;product:string;location:string;context:string;global:boolean};
export function paperDocument(row:PaperRecord):SearchDocument|undefined {
 const {need}=row;
 if(row.catalogSummary||need.holding&&need.holding.access!=="public")return;
 // Use only cited usage rows, never unrelated members of paper recipes.
 const usage=need.tabs.find(t=>t.kind==="table"&&t.label==="论文用法（本页）");
 const details=usage?.rows?.filter(r=>typeof r[4]==="string"&&r[4].trim()&&typeof r[5]==="string"&&r[5].trim())
   .slice(0,6).map(r=>r.slice(0,4).filter(v=>typeof v==="string").join(" ")).join(" ")??"";
 const product=instrument(text(need.product));
 const location=text(need.profile?.coverage??"");
 return {id:row.id,key:row.dsKey,product,location,global:need.profile?.extent==="world"||globalTitle(product),
   context:instrument(text((row.paperTitle+" "+row.studyContext+" "+details).slice(0,5000)))};
}

type Ranked={doc:SearchDocument;score:number;place:"title"|"context"|"global"|"unknown"};
function ranker(terms:string[],region:string[]){
 const query=instrument(text(terms.join(" "))), geo=instrument(text([...region,...terms].join(" ")));
 const instruments=variables.slice(0,3).filter(group=>match(query,group));
 const requested=instruments.length?instruments:variables.filter(group=>match(query,group));
 const topics=phenomena.filter(group=>match(query,group));
 const directionsWanted=directions.filter(group=>match(geo,group));
 const known=places.filter(group=>match(geo,group));
 const placeTerms=region.map(simplify).filter(t=>t.length>1&&!world.includes(t));
 const regional=known.length>0||placeTerms.length>0;
 // Bind each direction to its own name. "SE Tibet, China" cannot also
 // license "SE China", and "SE Greenland ... NE Tibet" is a different hit.
 const directional=known.flatMap(area=>directionsWanted.flatMap(d=>{
   const options=directionalPhrases(d,area);
   return match(geo,options)?options:[];
 }));
 const specific=directional.length>0;
 const termsWanted=words(query).filter(t=>!geoWords.has(t)&&!placeTerms.includes(t)).slice(0,32);
 const phrases=[...new Set(terms.map(simplify).filter(t=>t.length>2&&!skip.has(t)&&!geoWords.has(t)))];
 const hasPlace=(s:string)=>specific ? match(s,directional) : known.some(group=>match(s,group))||placeTerms.some(t=>includes(s,t));
 const hasVariable=(s:string)=>requested.some(group=>match(s,group));
 const topic=(s:string)=>topics.some(group=>match(s,group))||
   (instruments.length>0&&topics.includes(phenomena[1])&&match(s,phenomena[0]));
 const score=(doc:SearchDocument):Ranked|undefined=>{
   const {product,context,location}=doc;
   const strong=hasVariable(product),secondary=hasVariable(context);
   if(requested.length&&!strong&&!secondary)return;
   if(instruments.length&&!strong&&variables.slice(0,3).some(group=>match(product,group)))return;
   const keyword=termsWanted.reduce((n,t)=>n+(includes(product,t)?3:includes(context,t)?1:0),0);
   const directTopic=topic(product),otherTopic=topic(context);
   if(!strong&&!secondary&&!directTopic&&!otherTopic&&!keyword)return;
   if(topics.length&&!directTopic&&!otherTopic)return;
   if(requested.length&&topics.length&&!strong&&!directTopic)return;
   if(instruments.length===1&&match(query,phenomena[0])&&!match(product,phenomena[0])&&!match(context,phenomena[0]))return;
   const named=regional&&(hasPlace(product)||hasPlace(location));
   const study=regional&&hasPlace(context);
   // A known different region cannot be substituted for the requested one.
   if(regional&&!named&&!study&&!doc.global)return;
   if(regional&&doc.global&&requested.length&&(!strong||topics.length&&!directTopic))return;
   const place=doc.global?"global":named?"title":study?"context":"unknown";
   const phrase=phrases.some(t=>includes(product,t));
   const score=(regional?(place==="title"?125:place==="context"?78:10):0)+
     (specific&&match(product,directional)?31:0)+(strong?35:secondary?13:0)+(directTopic?14:otherTopic?6:0)+
     (phrase?14:0)+Math.min(18,keyword);
   return {doc,place,score};
 };
 return {regional,score,requested,topics};
}

function paperRanker(plan:PaperPlan) {
 return ranker(plan.facets.flatMap(f=>[...f.queries,f.need]),plan.region);
}

export function regionalScope(plan:PaperPlan){
 return !plan.name.trim()&&paperRanker(plan).regional;
}

export function canSearchPublished(plan:PaperPlan){
 if(plan.name.trim())return paperNameIdentity(plan.name).kind!=="ambiguous";
 return regionalScope(plan);
}

export function regionalPapers(plan:PaperPlan,docs:SearchDocument[],limit:number) {
 const identity=paperNameIdentity(plan.name);
 const hits:Ranked[]=[];
 if(identity.kind==="ambiguous")return {ids:[],truncated:false,notices:[]};
 if(plan.name.trim()){
   const named=identity.kind==="unique"?docs.filter(d=>d.key.toLowerCase()==="doi:"+identity.doi):
     docs.filter(d=>d.product===instrument(text(plan.name)));
   return {ids:named.slice(0,limit).map(d=>d.id),truncated:named.length>limit,notices:[]};
 }
 const rank=paperRanker(plan);
 if(!rank.regional&&!rank.requested.length&&!rank.topics.length)return {ids:[],truncated:false,notices:[]};
 for(const doc of docs){const row=rank.score(doc);if(row)hits.push(row)}
 hits.sort((a,b)=>b.score-a.score||a.doc.key.localeCompare(b.doc.key));
 const selected=hits.slice(0,limit);
 const notices=selected.length?["匹配当前发布目录，标题、研究区和论文用途只提供查找线索，实际覆盖、下载权限和样本仍需核对。"]:
   ["仅在当前授权发布目录中未匹配区域与主题，不代表区域数据不存在。"];
 if(selected.some(x=>x.place==="global")&&rank.regional)notices.push("含全球产品线索，不能据此确认目标区有有效样本。");
 if(hits.length>limit)notices.push("仅展示排序靠前的 "+limit+" 条线索。");
 return {ids:selected.map(row=>row.doc.id),truncated:hits.length>limit,notices};
}

export function regionalHaina(queries:string[],assets:readonly Asset[]):Asset[]|undefined {
 const rank=ranker(queries,[]);
 if(!rank.regional||!rank.requested.length&&!rank.topics.length)return;
 const selected:{asset:Asset;score:number}[]=[];
 for(const asset of assets){
  if(!asset.origins.includes("haina"))continue;
  const product=instrument(text(asset.title)),context=instrument(text(asset.description)),location=text(asset.profile?.coverage??"");
  const row=rank.score({id:asset.id,key:asset.id,product,context,location,global:asset.profile?.extent==="world"||globalTitle(product)});
  if(row)selected.push({asset,score:row.score});
 }
 return selected.sort((a,b)=>b.score-a.score||a.asset.id.localeCompare(b.asset.id)).slice(0,15).map(row=>row.asset);
}

// The workspace searches only its committed public catalogue. Return a scorer
// for an explicit place + measured quantity, never for a DOI, arbitrary
// identifier, extra filter, or free-form prompt. Plain FTS keeps its semantics.
const searchTerms=[...places,...directions,...variables,...phenomena].flat()
 .concat(["margin","eastern margin","the","and","in","of","on","from","for","field","rates","velocity","observations","measurements","surface","data","dataset","datasets","regional","region","vector","vectors","缘","地区","区域","数据集","资料","数据","地表","边缘","观测","场","矢量","有吗","速率","形变"])
 .sort((a,b)=>b.length-a.length);

export function accessRegionalScorer(query:string){
 if(!query || query.length>160 || !/^[\p{L}\s-]+$/u.test(query))return;
 const candidate=instrument(text(query));
 const rank=ranker([query],[]);
 if(!rank.regional||!rank.requested.length&&!rank.topics.length)return;
 // Do not silently drop an extra search constraint (e.g. producer or version).
 let remainder=candidate;
 for(const word of searchTerms){
   if(!includes(remainder,word))continue;
   remainder=/\p{Script=Han}/u.test(word)?remainder.replaceAll(word," "):remainder.replaceAll(" "+word+" "," ");
 }
 if(remainder.trim())return;
 // An indexed prefilter is safe only when every accepted alias has at
 // least one trigram. The actual acceptance and ranking remain lexical.
 const terms=rank.requested.flat().map(term=>term.split(" ").sort((a,b)=>b.length-a.length)[0]);
 const prefilter=terms.length&&terms.every(term=>term.length>=3)?[...new Set(terms)]:[];
 const score=(title:string,description:string,coverage:string,worldwide:boolean)=>{
   const product=instrument(text(title));
   if(product===candidate)return 1000;
   return rank.score({id:"",key:"",product,context:instrument(text(description)),location:text(coverage),
     global:worldwide||globalTitle(product)})?.score;
 };
 return {score,prefilter};
}

// Bind the effective commissioned topic before individual model facets split.
// Only locally published catalogue branches consume these search terms. Neither
// the original question, web terms nor a source admission is rewritten here.
export function commissionedRegionalTerms(query:string):Pick<PaperPlan,"region"|"facets">|undefined{
 if(!query.trim()||paperNameIdentity(query).kind!=="none"||
    /排除|不要|不含|不需要|不包括|不限|以外|除了|之外|无需|而非|不局限|\b(?:except|without|exclude|excluding|not)\b/iu.test(query))return;
 const normalized=instrument(text(query));
 const methods=variables.slice(0,3).filter(group=>match(normalized,group));
 if(!methods.length)return;
 // Other named observation families may be equal partners in a joint study.
 // Keep the normal multi-branch plan when we cannot name every requested type.
 if(/(?:联合|结合|综合|对比|及|与|和|及其|同时|以及|及其他|、|\band\b|\bor\b|\bjoint\b)/iu.test(query)&&
   /(?:水准|重力|地震波|测震|地震台|磁测|磁电|大地电磁|热流|气象|降水|温度|激光测距|光学|航空影像|\b(?:GRACE|MT|seismic|gravity|levelling|leveling|optical)\b)/iu.test(query))return;
 const areas=places.filter(group=>match(normalized,group));
 if(!areas.length)return;
 const names=areas.map(group=>{
   for(const direction of directions){
     if(!match(normalized,direction))continue;
     const name=directionalPhrases(direction,group).find(term=>includes(normalized,term));
     if(name)return /[东南西北]$/u.test(name)&&includes(normalized,name+"缘")?name+"缘":name;
   }
   return group.filter(term=>includes(normalized,term)).sort((a,b)=>b.length-a.length)[0];
 });
 const velocity=match(normalized,phenomena[0]),deformation=match(normalized,phenomena[1]);
 const qualifiers=[...(velocity?["velocity"]:[]),...(deformation?["deformation"]:[])];
 const terms=methods.map(group=>[group.find(term=>includes(normalized,term))??group[0],...qualifiers].join(" "));
 return {region:names,facets:[{need:terms.join(" / "),queries:terms}]};
}
