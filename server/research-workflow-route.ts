import type {FactorComparisonTarget} from "./research-factor-check";
import type {RuntimeActionCapability} from "../src/domain/runtime-action";
import type {RuntimeActionDecision} from "./runtime-action-executor";

export type ResearchWorkflowRoute="factor-transform-required"|"candidate-material-plan"|"readiness-preparation";
type Language="zh"|"en"|"es"|"fr"|"ja";
type RouteVocabulary={intervention:RegExp;effect:RegExp;metadata:RegExp;clarify:string};

const vocabulary:Record<Language,RouteVocabulary>={
 zh:{
  intervention:/量纲|数量级|数值(?:大小|幅度|尺度)|变量尺度|特征尺度|缩放|尺度变换|重标(?:度|定)?|重新标度|拉伸比例|按比例放大|按比例缩小|单位换算|(?:改|换|转换|不同)(?:计量|测量)?单位(?!成本|价格|产量)|单位(?!成本|价格|产量).{0,12}(?:敏感|影响|主导)|(?:计分|评分|特征|模型|变量)权重|(?:改|调|调整|重新分配|提高|降低|更改|更换|改变).{0,10}权重|权重.{0,8}(?:提高|升高|降低|增加|减少|上调|下调|变化|调整|敏感|影响|主导|归因|决定)|标准化前后/u,
  effect:/敏感|归因|主导|支配|决定|影响|带着走|驱动|(?:结果|排序|排名|分组|划分|分类|选择|得分).{0,15}(?:改变|变化|变动|翻转|不变)|(?:改变|变化|翻转).{0,15}(?:结果|排序|排名|分组|划分|分类|选择|得分)/u,
  metadata:/^(?:请)?(?:列出|找出|提供|显示|查阅|查询|解释|确认|告诉我).{0,20}(?:参数表|权重表|单位表|字段说明)|^(?:什么是|如何定义|如何表示|怎么写).{0,12}(?:单位|量纲|权重|标准化)/u,
  clarify:"需要单独比较哪个因素？请给出它在原数据中的名称，以及要比较的单位、比例或权重。",
 },
 en:{
  intervention:/\b(?:re-?scal(?:e|es|ed|ing)|re-?weight(?:s|ed|ing)?|numeric(?:al)?\s+(?:scale|magnitude)|feature\s+(?:scales?|weights?)|scor(?:e|ing)\s+weights?|orders?\s+of\s+magnitude|unit\s+conversion|standardiz(?:e|es|ed|ing|ation)|normali[sz](?:e|es|ed|ing|ation))\b|\b(?:change|changing|changed|switch|switching|convert|converting|express(?:ed)?|adjust\w*|increase\w*|decrease\w*|doubl\w*)\b[^;?!]{0,42}\b(?:units?\b(?!\s+(?:price|cost|count)\b)|scal(?:e|es|ing)|weights?|coefficients?)\b|\bweights?\b[^;?!]{0,18}\b(?:affect|influence|drive|dominat|sensitive|impact)\w*/u,
  effect:/\b(?:affect\w*|influenc\w*|driv(?:e|es|en|ing)|dominat\w*|attribut\w*|impact\w*|sensitive\s+to|sensitivity\b[^;?!]{0,40}\bto|matter\w*)\b|\b(?:results?|rank(?:s|ing|ings)?|outcomes?|scores?|partition|classif\w*|selection|groupings?)\b[^;?!]{0,28}\b(?:chang\w*|revers\w*|differ\w*|shift\w*)\b|\b(?:chang\w*|revers\w*|shift\w*)\b[^;?!]{0,28}\b(?:ranks?|ranking|results?|outcomes?|scores?|partition|grouping|selection)\b/u,
  metadata:/^(?:please\s+)?(?:show|list|document|retrieve|find|where\b[^?]{0,15}find|which\b[^?]{0,12}used)\b[^;?!]{0,36}\b(?:parameter|weight|coefficient|unit|settings?)\s+(?:table|list|sheet|document|definition)|^what\s+(?:is|are)\s+(?:(?:the|a)\s+)?(?:measurement\s+)?(?:units?|a unit|a weight)\b/u,
  clarify:"Which specific factor should be changed on its own? Give its name in the original data and the units, scale or weights you want to compare.",
 },
 es:{
  intervention:/\b(?:reescal\w*|ponderaci[oó]n|peso(?:s)?\s+(?:del|de|en)|escala\s+num[eé]rica|magnitud\s+num[eé]rica|cambi\w*\s+(?:de\s+)?unidad(?:es)?|normaliz\w*)\b/u,
  effect:/\b(?:afect\w*|influy\w*|sensibil\w*|domin\w*|atribu\w*|cambi\w*\s+(?:el|la|los)\s+(?:resultado|clasificaci[oó]n|orden))\b/u,
  metadata:/^(?:muestre|muestra|lista|d[oó]nde|qu[eé])[^;?!]{0,28}(?:tabla de par[aá]metros|tabla de pesos|unidad(?:es)? se us)/u,
  clarify:"¿Qué factor concreto quiere cambiar por separado? Indique su nombre en los datos y las unidades, la escala o los pesos que desea comparar.",
 },
 fr:{
  intervention:/(?:^|[^\p{L}])(?:rééchelonn\p{L}*|pondér\p{L}*|chang\p{L}* d['’]unit[eé]s?|[eé]chelle num[eé]rique|poids\s+(?:de|du|des)|normalis\p{L}*)(?=$|[^\p{L}])/u,
  effect:/\b(?:affect\w*|influenc\w*|sensibil\w*|domi?n\w*|attribu\w*|chang\w*\s+(?:le|la|les)\s+(?:r[eé]sultat|classement|groupes?))\b/u,
  metadata:/^(?:listez|montrez|où|quell?es?)[^;?!]{0,30}(?:tableau des param[eè]tres|tableau des poids|unit[eé]s utilis[eé]es)/u,
  clarify:"Quel facteur précis faut-il modifier seul ? Indiquez son nom dans les données et les unités, l’échelle ou les poids à comparer.",
 },
 ja:{
  intervention:/単位換算|単位を変|数値スケール|数値の桁|数値尺度|重みを(?:変|調整)|重み付け|再スケーリング|標準化/u,
  effect:/影響|敏感|支配|寄与|帰属|(?:結果|分類|順位|得点).{0,15}(?:変わ|変化|逆転)/u,
  metadata:/^(?:一覧|教えて|どの).{0,18}(?:パラメータ表|重みの表|単位の定義)/u,
  clarify:"何を単独で変えて比較しますか。元データでの項目名と、比較したい単位・倍率・重みを指定してください。",
 },
};

function normalized(text:string){
 return text.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
}

function wordingRequestOnly(question:string){
 // Quoted content can be the object of a translation without requesting
 // the quoted work. Keep it for questions that also ask for an answer.
 const instruction=question.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|«[^»]*»|"[^"]*"|'[^']*'/gu," ");
 const wording=/^(?:请\s*)?(?:翻译|转述|改写|润色|释义)|(?:把|将)[^。?!]{0,140}(?:翻成|译成|翻译成|改写成)|只(?:想|需|要)(?:知道|解释)[^。?!]{0,60}(?:意思|含义)|^(?:请\s*)?解释[^。?!]{0,40}(?:这句话|这个表述|这个说法)[^。?!]{0,10}(?:意思|含义)|^(?:please\s+)?(?:translate|paraphrase|reword|rewrite)\b|^explain what\s+.*\bmeans\b|^is\s+.*\bgrammatically correct\b|^(?:traduc\p{L}*|tradui\p{L}*|reformul\p{L}*)\b|を(?:翻訳|言い換え)/u;
 const metadataOnly=/^(?:请\s*)?(?:只要|只列|只给|仅要|仅列|仅提供)\s*(?:原|现有的?)?(?:参数表|权重表|单位表)|^(?:only|just)\s+(?:show|provide|list)\b[^;?!]{0,32}\b(?:parameter|unit|weight)\s+(?:table|sheet|list)/u;
 const skipAnalysis=/(?:不要|不用|不必|无需|请勿)(?:再)?\s*(?:做|进行)?\s*(?:敏感性)?分析|\b(?:do not|don't|no need to)\s+(?:run\s+(?:a\s+)?)?(?:analy[sz]e|(?:a\s+)?sensitivity analysis)\b/u;
 const independent=/[，,。;；]\s*(?:再|另|并|然后|但请)?\s*(?:回答|验证|计算|判断|分析这个问题|测算|复算)|(?:and|then)\s+(?:also\s+)?(?:answer|assess|check|test|evaluate|calculate|determine)\b|(?:et|y)\s+(?:répondez|responde|analysez|analiza)\b/u;
 return (wording.test(instruction)||metadataOnly.test(instruction)||skipAnalysis.test(instruction))&&!independent.test(instruction);
}

function intentLanguage(question:string):Language|undefined{
 // Evaluate the requested intervention and consequence together, so a
 // topic named in another sentence or a quoted table does not set the route.
 const original=normalized(question);
 if(wordingRequestOnly(original))return;
 const clauses=original.split(/[。？！?!；;]+|\.(?=\s|$)|\b(?:and|then)\s+(?=assess|test|evaluate|determine|tell me whether)|[，,]\s*(?:并|然后|再)(?=评估|判断|核对|检查)/u)
  .map(clause=>clause.replace(/^[¿¡\s]+/u,""));
 for(const clause of clauses)for(const language of Object.keys(vocabulary) as Language[]){
  const {intervention,effect,metadata}=vocabulary[language];
  if(intervention.test(clause)&&effect.test(clause)&&!metadata.test(clause))return language;
 }
}

export function classifyResearchWorkflow(question:string):ResearchWorkflowRoute|undefined{
 return intentLanguage(question)?"factor-transform-required":undefined;
}

export type StandaloneFactorQuestion={factor:string;transform:"scale"|"weight";comparison:Exclude<FactorComparisonTarget,"other">};

/** Consume the complete method question before inferring any of its slots.
 * Partial matches always leave the question in the model-and-evidence loop. */
export function readStandaloneFactorQuestion(question:string):StandaloneFactorQuestion|undefined{
 if(/[\r\n]/u.test(question))return;
 const language=intentLanguage(question),text=question.normalize("NFKC").trim().replace(/\s+/gu," ").replace(/[。？！?!]+$/u,"");
 let fields:Record<string,string>|undefined;
 if(language==="zh"){
  const aim="(?<output>分类|聚类|分组|划分|排名|排序|名次|先后次序)";
  const unit="(?:量纲|单位|数值尺度|数量级|计分权重|权重)";
  const term="(?<factor>[\\p{Script=Han}]{1,20}?)(?<intervention>(?:的)?"+unit+
   "|(?:这个|这项|该)"+unit+"(?:相对|特别|较|很|过)?(?:大|小)的(?:变量|指标|特征|因素))";
  const request="(?:请问\\s*)?(?:如何|怎样|怎么)(?:判断|发现|知道|检验|验证|确认)";
  const result="(?:最后|最终|当前|这次|本次)?的?"+aim;
  const clauses=text.split(/[，,]/u).map(clause=>clause.trim());
  if(clauses.length>2)return;
  if(clauses.length===2){
   const subject=/^我(?:想|打算|准备|希望)(?:先)?(?:按指标)?(?:把|给|对)(?:同一批|一批|这些)?([\p{Script=Han}]{1,12}?)(?:分成(?:几|若干|多)类|分组|分类|排序|排个次序)$/u.exec(clauses[0])?.[1];
   if(!subject||/(?:附件|材料|文件|原表|档案|实验|记录|手册|报告|论文)/u.test(subject)||
      [...new Intl.Segmenter("zh",{granularity:"word"}).segment(subject)].filter(word=>word.isWordLike).length!==1)return;
  }
  const core=clauses.at(-1)!;
  fields=new RegExp("^"+request+result+"(?:是否)?(?:主要)?(?:由|受)"+term+"(?:所)?(?:主导|决定|影响)$","u").exec(core)?.groups
   ??new RegExp("^"+request+term+"(?:是否|会不会|能否)(?:主要|显著)?(?:影响|主导|改变|决定)"+result+"(?:结果)?$","u").exec(core)?.groups;
 }else if(language==="en"){
  const unit="(?<intervention>measurement units?|units?|numeric(?:al)? scale|scoring weight|weight)";
  const aim="(?<output>cluster results?|clustering|grouping|partition|classification|ranking|ordering|rank positions)";
  const request="(?:please tell me )?(?:(?:does|would|can|could|will)|how (?:can|could|do) i (?:tell|check|test) whether)";
  fields=new RegExp("^"+request+" changing (?:the )?"+unit+" (?:of|for) (?<factor>[a-z][a-z0-9_-]*)"+
   " (?:affect|change|influence|alter) (?:the )?(?:final |current )?"+aim+"$","iu").exec(text)?.groups;
 }
 if(!fields||!question.includes(fields.factor)||/[和与及或跟同并]/u.test(fields.factor)||
    /^(?:it|this|that|they|these|those|former|latter|feature)$/iu.test(fields.factor)||
    /^(?:其|它|这|那|该|此|前者|后者|上述|原有|所选|相关|某|任一|任意|一个|一种|其中)|(?:中的|里的|附件|来源|原表|记录|手册|报告|论文)/u.test(fields.factor)||
    !groundedFactorName(fields.factor,question,undefined))return;
 return {factor:fields.factor,transform:/权重|\bweight$/iu.test(fields.intervention)?"weight":"scale",
  comparison:/^(?:分类|聚类|分组|划分|cluster|grouping|partition|classification)/iu.test(fields.output)?"partition":"ranking"};
}

export function groundedStandaloneFactorComparison(question:string,factor:string,transform:"scale"|"weight"):FactorComparisonTarget|undefined{
 const matched=readStandaloneFactorQuestion(question);
 if(matched?.factor===factor&&matched.transform===transform)return matched.comparison;
}

// Keep the V21 grammar for replaying existing V21 terminal checkpoints.
export function methodOnlyFactorComparison(question:string,factor:string,transform:"scale"|"weight"):FactorComparisonTarget|undefined{
 if(/[\r\n]/u.test(question))return;
 const language=intentLanguage(question),text=normalized(question).replace(/[。？！?!]+$/u,"");
 const name=normalized(factor);
 if(!/^(?:[a-z][a-z0-9_-]*|[\p{Script=Han}]{1,20})$/u.test(name)||/[和与及或跟同并]/u.test(name))return;
 let output:string|undefined;
 if(language==="zh"){
  const aim="(分类|聚类|分组|划分|排名|排序|名次|先后次序)";
  const unit=transform==="scale"?"(?:量纲|单位|数值尺度|数量级)":"(?:计分权重|权重)";
  const term="(?:"+name+"(?:的)?"+unit+"|"+name+"(?:这个|这项|该)"+unit+"(?:相对|特别|较|很|过)?(?:大|小)的(?:变量|指标|特征|因素))";
  const request="(?:请问\\s*)?(?:如何|怎样|怎么)(?:判断|发现|知道|检验|验证|确认)";
  const result="(?:最后|最终|当前|这次|本次)?的?"+aim;
  const clauses=text.split(/[，,]/u).map(clause=>clause.trim());
  if(clauses.length>2)return;
  if(clauses.length===2){
   const subject=/^我(?:想|打算|准备|希望)(?:先)?(?:按指标)?(?:把|给|对)(?:同一批|一批|这些)?([\p{Script=Han}]{1,12}?)(?:分成(?:几|若干|多)类|分组|分类|排序|排个次序)$/u.exec(clauses[0])?.[1];
   if(!subject||/(?:附件|材料|文件|原表|档案|实验|记录|手册|报告|论文)/u.test(subject)||
      [...new Intl.Segmenter("zh",{granularity:"word"}).segment(subject)].filter(word=>word.isWordLike).length!==1)return;
  }
  const core=clauses.at(-1)!;
  output=new RegExp("^"+request+result+"(?:是否)?(?:主要)?(?:由|受)"+term+"(?:所)?(?:主导|决定|影响)$","u").exec(core)?.[1]
   ??new RegExp("^"+request+term+"(?:是否|会不会|能否)(?:主要|显著)?(?:影响|主导|改变|决定)"+result+"(?:结果)?$","u").exec(core)?.[1];
 }else if(language==="en"){
  const unit=transform==="scale"?"(?:measurement units?|units?|numeric(?:al)? scale)":"(?:scoring weight|weight)";
  const aim="(cluster results?|clustering|grouping|partition|classification|ranking|ordering|rank positions)";
  const request="(?:please tell me )?(?:(?:does|would|can|could|will)|how (?:can|could|do) i (?:tell|check|test) whether)";
  output=new RegExp("^"+request+" changing (?:the )?"+unit+" (?:of|for) "+name+
   " (?:affect|change|influence|alter) (?:the )?(?:final |current )?"+aim+"$","u").exec(text)?.[1];
 }
 if(output)return /^(?:分类|聚类|分组|划分|cluster|grouping|partition|classification)/u.test(output)?"partition":"ranking";
}

export function factorClarificationQuestion(question:string){
 return vocabulary[intentLanguage(question)??"en"].clarify;
}

const genericFactor=/^(?:因素|因子|变量|特征|指标|参数|权重|系数|比例|尺度|量纲|单位|未知|不详|(?:the\s+)?(?:factor|feature|variable|parameter|weight|weights|coefficient|scale|unit|units|unknown)|(?:el\s+)?(?:factor|variable|peso|escala|unidad)|(?:le\s+)?(?:facteur|variable|poids|[eé]chelle|unit[eé])|要因|変数|重み|単位)$/u;

function linkedFactorName(name:string,question:string){
 const escaped=name.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
 const eastAsian=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name);
 const source=eastAsian?escaped:`(?<![\\p{Script=Latin}\\p{N}_])${escaped}(?![\\p{Script=Latin}\\p{N}_])`;
 const named=new RegExp(source,"gu");
 const preceding=/(?:\b(?:units?|scales?|weights?|coefficients?|peso|pesos|escala|unidad|unit[eé]s?|poids|[eé]chelle)\s+(?:for\s+|of\s+|de\s+(?:(?:la|le|el)\s+)?|du\s+|del\s+|des\s+)?|\b(?:re-?scal\p{L}*|re-?weight\p{L}*|normaliz\p{L}*|reescal\p{L}*|pond[eé]r\p{L}*|rééchelonn\p{L}*)\s+(?:(?:the|la|el|le|les)\s+)?|(?:量纲|尺度|单位|权重)\s*(?:属于|针对|对应|用于|为)?\s*)$/u;
 const following=/^(?:\s*['’]s)?\s*(?:(?:measurement|numeric(?:al)?|feature|scoring)\s+)?(?:units?(?!\s+(?:price|cost|count)\b)|scales?|weights?|coefficients?|poids|escala|p[eé]so)\b|^\s*(?:(?:这个|该|这项|这一项|的|の)\s*)?(?:(?:原有|原始|计分|数值|測定)\s*)?(?:量纲|单位(?!成本|价格|产量)|尺度|权重|数量级|単位|重み|数値尺度)/u;
 for(const match of question.matchAll(named)){
  const after=match.index!+match[0].length;
  if(preceding.test(question.slice(Math.max(0,match.index!-60),match.index))||following.test(question.slice(after,after+54)))return true;
 }
 return false;
}

function replyFactorName(name:string,replyText:string){
 const reply=normalized(replyText).replace(/[。．.!?！？]+$/u,"").trim();
 const standAlone=/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*(?: [\p{L}\p{N}_.-]+){0,3}$/u;
 if(standAlone.test(reply)&&reply===name)return true;
 const nomination=/^(?:please\s+)?(?:use|choose|select)\s+(.+?)(?:\s+to\s+(?:compare|test|check|evaluate)\b.*|\s+as\s+(?:the\s+)?factor)?$/u.exec(reply)?.[1]??
  /^(?:请\s*)?(?:使用|选用|采用|用)\s*(.+?)(?:\s*(?:来)?(?:比较|对照|测试|变换|复核).*)?$/u.exec(reply)?.[1];
 return !!nomination&&normalized(nomination)===name||linkedFactorName(name,reply);
}

export function groundedFactorName(candidate:string,originalQuestion:string,humanAnswer:unknown){
 const name=normalized(candidate);
 if(!name||genericFactor.test(name))return false;
 const reply=typeof humanAnswer==="object"&&humanAnswer!==null&&"text" in humanAnswer&&typeof humanAnswer.text==="string"?humanAnswer.text:"";
 return replyFactorName(name,reply)||linkedFactorName(name,normalized(originalQuestion));
}

export const factorRouteCapabilities:readonly RuntimeActionCapability[]=["find_materials","query_catalogue","research_web","read_observation"];
export function permittedFactorRouteOperations(decision:Extract<RuntimeActionDecision,{kind:"operations"}>){
 return decision.operations.every(item=>item.completion==="await-result"&&item.cancelScope==="run"&&factorRouteCapabilities.includes(item.action.capability));
}

export const routedFactorEvidenceInstructions='授权资料读取得到回执后再继续。operations 的 action 可选 find_materials {capability,query}、query_catalogue 或 read_observation {capability,targetRef}，以及当前目标允许的 research_web {capability,proposal}。必须等待回执，省略独立完成和取消字段。';

export function routedFactorInstructions(terminalResult:boolean){
 const toolExample=terminalResult?'{"kind":"check_factor_transform","factor":"原变量名","transform":"scale","from":1,"to":0.1,"delivery":{"kind":"method-only","comparison":"partition"}}':
  '{"kind":"check_factor_transform","factor":"从原问题或用户补答取原因素名","transform":"scale","from":1,"to":0.1}';
 return (terminalResult?"现在只提交一个 JSON 对象，不加标题、简报或正文。\n":"") +`
本轮使用单因素核对契约。先确认具体待变因素及两个设置，成功核对后方可封存。只允许以下决定：
${toolExample}
{"kind":"clarify_factor_transform"}
若无法从原问题或用户补答定位具体因素，使用 clarify_factor_transform。transform 取 scale 或 weight，参数按当前提问设置，上面数字仅示意。可附 example {algorithm,factors,rows,weights} 复算构造示例，algorithm 取 two_clusters 或 weighted_rank；示例不当作原始数据。
${routedFactorEvidenceInstructions}
`+(terminalResult?`
本版的 check_factor_transform 须同次带上 delivery。
本轮只需直接说明如何进行对照和判读时选 method-only，运行时可据此交付。原问题还需结合已有材料、原始实测或其它子任务判断时选 integrate-evidence，后续结合核对结果作答。
comparison 取 partition（原任务比较对象分组），ranking（原任务明确比较真实排名）或 other（其他目标量）。簇号不是排名。只比较原问题要求的输出；示例算法须与所选输出相符。没有原试验的两个数值时说明所提系数只是待验证的候选情景，不补写真实设置。
`:"");
}
