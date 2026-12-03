import {modelSafeText} from "./model-context-safety";

type Algorithm="two_clusters"|"weighted_rank";
type FactorExample={algorithm:Algorithm;factors:string[];rows:number[][];weights:number[]};
export type FactorTransform={kind:"check_factor_transform";factor:string;transform:"scale"|"weight";from:number;to:number;example?:FactorExample;delivery?:FactorDelivery};
type Partition={left:number[];right:number[]}|null;
type ExampleOutcome=Partition|number[];
export const factorComparisonTargets=["partition","ranking","other"] as const;
export type FactorComparisonTarget=typeof factorComparisonTargets[number];
type FactorDelivery={kind:"method-only"|"integrate-evidence";comparison:FactorComparisonTarget};
export type FactorCheckResult=Omit<FactorTransform,"example"|"delivery">&{status:"plan_only"|"example";algorithm?:Algorithm;
 comparison?:"same"|"different"|"ambiguous";baseline?:ExampleOutcome;alternative?:ExampleOutcome};

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const label=(value:unknown):value is string=>typeof value==="string"&&value===value.trim()&&!!value&&
 Buffer.byteLength(value)<=160&&modelSafeText(value)===value&&!/[\x00-\x1f\x7f]/u.test(value);
const coefficient=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=0.000001&&value<=10_000;
const cell=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=10_000;

export function readFactorTransform(value:unknown,allowDelivery=false):FactorTransform|undefined{
 if(!object(value)||value.kind!=="check_factor_transform"||
  Object.keys(value).some(key=>!["kind","factor","transform","from","to","example",...(allowDelivery?["delivery"]:[])].includes(key))||
  !label(value.factor)||value.transform!=="scale"&&value.transform!=="weight"||
  !coefficient(value.from)||!coefficient(value.to)||value.from===value.to)return;
 const delivery=Object.hasOwn(value,"delivery")?readFactorDelivery(value.delivery):undefined;
 if(Object.hasOwn(value,"delivery")&&!delivery)return;
 const request={kind:value.kind,factor:value.factor,transform:value.transform,from:value.from,to:value.to,...(delivery?{delivery}:{})} as const;
 if(!Object.hasOwn(value,"example"))return request;
 const example=value.example;
 if(!object(example)||Object.keys(example).length!==4)return;
 const {algorithm,factors,rows,weights}=example;
 if(algorithm!=="two_clusters"&&algorithm!=="weighted_rank")return;
 if(delivery&&delivery.comparison!==(algorithm==="two_clusters"?"partition":"ranking"))return;
 if(!Array.isArray(factors)||factors.length<2||factors.length>8||!factors.every(label)||
  new Set(factors).size!==factors.length||!factors.includes(request.factor)||
  !Array.isArray(weights)||weights.length!==factors.length||!weights.every(coefficient)||
  !Array.isArray(rows)||rows.length<(algorithm==="weighted_rank"?2:4)||rows.length>10||
  !rows.every(row=>Array.isArray(row)&&row.length===factors.length&&row.every(cell)))return;
 if(request.transform==="weight"&&weights[factors.indexOf(request.factor)]!==request.from)return;
 return {...request,example:{algorithm,factors,rows,weights}};
}

function readFactorDelivery(value:unknown):FactorDelivery|undefined{
 if(!object(value)||Object.keys(value).length!==2||value.kind!=="method-only"&&value.kind!=="integrate-evidence")return;
 const comparison=factorComparisonTargets.find(target=>target===value.comparison);
 if(comparison)return {kind:value.kind,comparison};
}

/** Bounded illustrative solver. By fixing row zero on the left, each distinct
 * unlabeled two-way partition is evaluated once and tied optima stay unknown. */
function bestPartition(rows:number[][],weights:number[]):Partition{
 const rowCount=rows.length;
 let best:number|undefined,bestMask=0,tie=false;
 for(let mask=1;mask<2**(rowCount-1);mask++){
  const sums=[Array(weights.length).fill(0),Array(weights.length).fill(0)];
  const counts=[0,0];
  const group=(index:number)=>index===0?0:(mask>>(index-1))&1;
  rows.forEach((row,index)=>{
   const side=group(index);counts[side]++;
   row.forEach((value,column)=>{sums[side][column]+=value;});
  });
  let cost=0;
  rows.forEach((row,index)=>row.forEach((value,column)=>{
   const side=group(index);
   cost+=weights[column]*(value-sums[side][column]/counts[side])**2;
  }));
  const tolerance=1e-12*Math.max(best??0,cost);
  if(best===undefined||cost<best-tolerance){best=cost;bestMask=mask;tie=false;}
  else if(Math.abs(cost-best)<=tolerance)tie=true;
 }
 if(tie)return null;
 const left=[1],right:number[]=[];
 for(let index=1;index<rowCount;index++)((bestMask>>(index-1))&1?right:left).push(index+1);
 return {left,right};
}

export function runFactorTransform(check:FactorTransform):FactorCheckResult{
 const {example,delivery:_delivery,...request}=check;
 if(!example)return {...request,status:"plan_only"};
 const index=example.factors.indexOf(request.factor);
 // Common column offsets and one shared scalar preserve both algorithms'
 // comparisons. Subtract before computing scores to avoid offset cancellation.
 const centered=example.rows.map(row=>row.map((value,column)=>value-example.rows[0][column]));
 const sharedMagnitude=Math.max(...centered.flat().map(Math.abs))||1;
 const originalRows=centered.map(row=>row.map(value=>value/sharedMagnitude));
 const evaluate=(replacement:number)=>{
  const rows=request.transform==="scale"?originalRows.map(row=>row.map((value,column)=>column===index?value*replacement:value)):originalRows;
  const weights=request.transform==="weight"?example.weights.map((weight,column)=>column===index?replacement:weight):example.weights;
  return example.algorithm==="weighted_rank"?weightedRank(rows,weights):bestPartition(rows,weights);
 };
 const baseline=evaluate(request.from),alternative=evaluate(request.to);
 const comparison=!baseline||!alternative?"ambiguous":JSON.stringify(baseline)===JSON.stringify(alternative)?"same":"different";
 return {...request,status:"example",algorithm:example.algorithm,comparison,baseline,alternative};
}

function weightedRank(rows:number[][],weights:number[]):number[]|null{
 const scores=rows.map((row,index)=>({index,score:row.reduce((sum,value,column)=>sum+value*weights[column],0)}))
  .sort((a,b)=>b.score-a.score);
 if(scores.some(({score},index)=>index>0&&Math.abs(score-scores[index-1].score)<=1e-12*Math.max(Math.abs(score),Math.abs(scores[index-1].score))))return null;
 return scores.map(row=>row.index+1);
}

export function factorPlan(result:FactorCheckResult,target?:FactorComparisonTarget){
 const name=result.transform==="scale"?"数值比例或单位换算系数":"距离或计分权重";
 const base={work:"复制同一批对象和原始设置，只将「"+result.factor+"」的"+name+"从 "+result.from+" 改为 "+result.to+
  "。锁定其余列的原值、尺度和权重，并固定样本、缺失处理、距离或计分规则、算法及超参数。"+
  (result.transform==="scale"?"保留全部权重，不重新估计任何列的标准化参数。":"保留全部原始列值及尺度，不重新归一化权重。"),
  deliverable:"基线与单因素对照表，逐项记录两次设置、目标输出及差异；聚类比较按对象对齐，排除仅标签编号互换。",
  readyWhen:"逐项确认只有指定因素发生计划内变化，并核对目标输出。缺原矩阵、原决策函数或基线设置时先补齐，尚不能判定实际分类或排序是否改变。"};
 if(!target)return base;
 const measure=target==="partition"?"按对象键配对，做基线与变换后分组的交叉表，并报告调整兰德指数（ARI）或等价相似度；排除单纯改标签。":
  target==="ranking"?"按同一对象键核对两次名次、换位对及关注的前列对象变化，说明并列规则。":
  "先声明原任务的比较量与容差，按同一对象键比较，避免更换结果口径。";
 return {work:base.work+" 预先选定至少两个有依据且可比的改幅和方向，适用时做双向对照；只有一个合理改幅时只报告该点。确定性算法核对复跑一致性；随机过程才用同样本、同种子或配对重采样，另估不改设置时的自然波动。对其它候选因素逐项施加可比的单因素改幅。",
  deliverable:measure+" 交付各改幅、成对重复及其它因素的同口径变化表。",
  readyWhen:base.readyWhen+" 单次变或不变只对应本组对象、算法、该方向与该改幅。只有在所测方向和改幅内，该因素的变化稳定超过基线波动，并持续大于其它候选的可比变化，才可称该范围内相对主导。"};
}

export function renderFactorResult(result:FactorCheckResult){
 const comparisons="**另两种敏感性检验**　删项检验移除一个信息来源后结果是否稳健；统一标准化等全局预处理同时改变多列尺度。两者应分别报告，不能替代单因素单位或权重对照。"+
  (result.transform==="scale"?"仅改单位并同步按倒数改线性系数时，原来的单项贡献可保持不变；本对照固定权重。":"");
 if(result.status==="plan_only")return "尚未对原始数据运行单因素检验。没有原决策函数、原矩阵或可复跑的设置时，不能声称实际分类或排序会变化。\n\n"+comparisons;
 const describe=(outcome:ExampleOutcome|undefined)=>Array.isArray(outcome)?outcome.join(" > "):
  outcome?outcome.left.join("、")+"｜"+outcome.right.join("、"):"结果有并列";
 const model=result.algorithm==="weighted_rank"?"固定线性加权总分及各列方向。":"固定加权欧氏距离，枚举两个非空组。";
 const finding=result.comparison==="different"?"此改幅使例设输出改变，说明这套设置下对所选因素敏感。":
  result.comparison==="same"?"此改幅下例设输出相同，仍不能排除其他改幅或样本上的影响。":"至少一次出现并列，不能把任意排序或分组选择当作变化。";
 return "**构造示例的运行结果**　"+model+"基线 "+describe(result.baseline)+"；单因素对照 "+
  describe(result.alternative)+"。"+finding+" 示例不代表用户原始数据，也不证明该因素是唯一或主导原因。\n\n"+comparisons;
}

export const factorCheckInstructions=`
若当前判断涉及某一个因素的单位、数值尺度或权重是否影响结果，先提交单因素核算决定，再提交 ONEEARTH_FACTOR_AUDIT。不要用删项或全列重新预处理替代。例：
{"kind":"check_factor_transform","factor":"本题唯一待判因素","transform":"scale","from":1,"to":0.1}
scale 只替换该列换算比例；weight 只替换该列基线权重。from 和 to 是实际要比较的两个正数，选择与本题原条件有意义的替代，示例数字不是默认门槛。可选 example 为 {algorithm,factors,rows,weights}，只能是明确构造的教学数值。algorithm 取 two_clusters（固定加权欧氏两组，4 至 10 行）或 weighted_rank（方向已统一的线性加权排序，2 至 10 行）。都用 2 至 8 列，factor 必须与一列名称相同；weight 的 from 必须等于该列基线权重。没有用户实际算法时不要把示例当作该算法的结论。无可核矩阵时可省略 example，生成可执行的单因素对照计划。原始试验未做时不报告实测。
`;
export const factorAuditFrameInstructions=`单因素核对已记录。根据该记录逐行填写审查简报：
ONEEARTH_FACTOR_AUDIT
TARGET: 完整用户目标及各子任务。
MEASURE: 要比较的目标量或对象划分。
LIMITS: 本轮判读范围、尚缺记录与待独立核查的子任务。
`;
export const boundedFactorAuditFrameInstructions=`单因素核对已记录。按下列固定字段说明核定范围：
ONEEARTH_FACTOR_AUDIT
TARGET: 本轮完整用户目标及各子任务。
MEASURE: 原任务已有的目标量或对象划分。
COMPARE: partition
LIMITS: 尚缺的原始数据、原决策函数或待独立核查的子任务。
COMPARE 只取 partition（对象分组相似度）、ranking（名次及换位）或 other（对照原任务目标和容差）。不在以上字段转述内部工具、状态或字段名。
`;
