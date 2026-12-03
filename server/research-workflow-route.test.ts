import assert from "node:assert/strict";
import test from "node:test";
import {classifyResearchWorkflow,factorClarificationQuestion,groundedFactorName,groundedStandaloneFactorComparison,methodOnlyFactorComparison,permittedFactorRouteOperations,readStandaloneFactorQuestion} from "./research-workflow-route";

test("numeric intervention and effect on the result route together without topic names",()=>{
 for(const question of [
  "若调高配送费用的计分权重，最后的供应商排名会翻转吗？",
  "请测算柴油成本权重提高 10% 会不会影响供应商排序。",
  "只要参数表的原权重，不用分析其它列。另测算柴油成本权重提高 10% 会不会影响排序。",
  "这些候选的变量数值相差好几个数量级，如何知道最后分类被哪个变量主导？",
  "请先查手册。更换延迟的计量单位会影响这一组候选的选择吗？",
  "If I reweight downtime, would the final ranking change?",
  "Does changing the units of cycle_time affect the ordering?",
  "Find the parameter sheet first. Would changing the units of packing_time affect the ranking?",
  "Show the scoring weight table and assess whether changing the cost weight affects the ranking.",
  "¿Si reescalo la latencia, cambia la clasificación?",
  "Le changement d’unité de la durée affecte-t-il le classement ?",
  "体積の単位を変えると、結果の順位に影響しますか？",
 ])assert.equal(classifyResearchWorkflow(question),"factor-transform-required",question);
});

test("unit definitions, physical states, parameter sheets, and literal conversion do not enter the route",()=>{
 for(const question of [
  "延迟列的单位是什么？请列出评分参数表。",
  "解释液相到气相的变化。温度的测量单位是什么？",
  "请提供灵敏度分析的权重表。",
  "只要参数表：哪些权重会影响排序？不要做敏感性分析。",
  "请解释‘这个指标的权重为什么会影响排序’这句话是什么意思，不用分析。",
  "What are the units of the reported score?",
  "Show the feature scale and weight table used for the sensitivity analysis.",
  "Does a phase change from liquid to gas affect this reading?",
  "Convert 4 metres to centimetres.",
  "Does changing the unit price affect the result?",
  "单位成本变化会影响排序吗？",
  "Muestra la tabla de pesos del informe de sensibilidad.",
  "Quelles sont les unités utilisées ?",
  "単位の定義を教えてください。",
  "把‘调整某个权重会影响排名吗？’翻成英语。",
  "Translate ‘Does changing the units of cycle_time affect the ordering?’ into French.",
  "Translate this sentence: If I reweight downtime, would the final ranking change?",
  "Is ‘Does changing the units of cycle_time affect the ordering?’ grammatically correct?",
 ])assert.equal(classifyResearchWorkflow(question),undefined,question);
});

test("a combined translation and genuine analysis request still enters the factor workflow",()=>{
 assert.equal(classifyResearchWorkflow("Translate ‘Does changing the units of cycle_time affect the ordering?’ and answer it."),
  "factor-transform-required");
});

test("unidentified factors get the original-language clarification and are not fabricated from unrelated words",()=>{
 const original="Would changing the units alter the outcome if the factor were recorded?";
 const reply={text:"Use delivery_fee to compare supplier ranking."};
 assert.equal(groundedFactorName("factor",original,reply),false);
 assert.equal(groundedFactorName("unit",original,reply),false);
 assert.equal(groundedFactorName("fee",original,reply),false);
 assert.equal(groundedFactorName("DELIVERY_fee",original,reply),true);
 assert.equal(groundedFactorName("supplier",original,reply),false);
 assert.equal(groundedFactorName("ranking",original,reply),false);
 assert.equal(groundedFactorName("compare",original,reply),false);
 assert.equal(groundedFactorName("X",original,{text:"𝐗."}),true);
 assert.equal(groundedFactorName("延迟",original,{text:"用延迟比较候选次序。"}),true);
 assert.equal(groundedFactorName("候选次序",original,{text:"用延迟比较候选次序。"}),false);
 assert.equal(groundedFactorName("配送费用","配送费用的权重会影响排序吗？",undefined),true);
 assert.equal(groundedFactorName("柴油成本","请测算柴油成本权重提高 10% 会不会影响供应商排序。",undefined),true);
 assert.equal(groundedFactorName("排序","请测算柴油成本权重提高 10% 会不会影响供应商排序。",undefined),false);
 assert.equal(groundedFactorName("outcome","Does changing the units of travel_time affect the outcome?",undefined),false);
 assert.equal(groundedFactorName("travel_time","Does changing the units of travel_time affect the outcome?",undefined),true);
 assert.equal(groundedFactorName("X","只改X的数值尺度，会不会影响结果？",undefined),true);
 assert.match(factorClarificationQuestion(original),/which specific factor.*original data/iu);
 assert.match(factorClarificationQuestion("哪个因素的量纲影响排序？"),/哪个因素[^]*单位、比例或权重/u);
});

test("routed evidence may wait but cannot end the turn as an independent job or a workspace mutation",()=>{
 const operation={action:{capability:"find_materials",query:"原资料"},completion:"await-result",cancelScope:"run"} as const;
 assert.equal(permittedFactorRouteOperations({kind:"operations",operations:[operation]}),true);
 assert.equal(permittedFactorRouteOperations({kind:"operations",operations:[{...operation,completion:"independent"}]}),false);
 assert.equal(permittedFactorRouteOperations({kind:"operations",operations:[{...operation,action:{capability:"navigate_map",targetRef:"page",place:"示意"}}]}),false);
});


test("pure method delivery consumes one complete question and fixes the requested treatment and output",()=>{
 assert.equal(methodOnlyFactorComparison("我想按指标给事物分组，如何判断坡度量纲是否主导分类？","坡度","scale"),"partition");
 assert.equal(methodOnlyFactorComparison("我想把样本分成几类，如何判断最后的聚类主要由水温这个量纲很大的变量主导？","水温","scale"),"partition");
 assert.equal(methodOnlyFactorComparison("Does changing the units of depth affect grouping?","depth","scale"),"partition");
 assert.equal(methodOnlyFactorComparison("Does changing the units of duration affect ordering?","duration","scale"),"ranking");
 assert.equal(methodOnlyFactorComparison("Would changing the weight of duration affect ranking?","duration","weight"),"ranking");
 assert.equal(methodOnlyFactorComparison("Would changing the weight of duration affect ranking?","duration","scale"),undefined);
 assert.equal(methodOnlyFactorComparison("Would changing the units of pressure and temperature affect ranking?","pressure and temperature","scale"),undefined);
 assert.equal(methodOnlyFactorComparison("如何判断坡度和高度的量纲是否主导分类？","坡度和高度","scale"),undefined);
 for(const question of [
  "Find the calibration history first. Does changing the units of duration affect ordering?",
  "Does changing the units of duration affect ordering and also show the calibration history?",
  "Does changing the units of duration affect ordering according to yesterday’s trial logs?",
  "Does changing the units of duration from 1 to 100 affect ordering?",
  "Does changing the units of duration affect ordering or grouping?",
  "Does changing the units of duration affect the result?",
 ])assert.equal(methodOnlyFactorComparison(question,"duration","scale"),undefined,question);
 for(const question of [
  "翻阅校准档案，如何判断坡度量纲是否主导分类？",
  "我想用附件里的校准数据做分组，如何判断坡度量纲是否主导分类？",
  "我想给附件里的校准数据分组，如何判断坡度量纲是否主导分类？",
  "如何判断坡度量纲是否主导分类，并给出校准历史？",
  "如何判断坡度量纲是否主导分类？附链接给我原参数表。",
 ])assert.equal(methodOnlyFactorComparison(question,"坡度","scale"),undefined,question);
});


test("standalone slots retain the original named factor, intervention and outcome",()=>{
 assert.deepEqual(readStandaloneFactorQuestion("Would changing the units of AirTemp_C affect grouping?"),
  {factor:"AirTemp_C",transform:"scale",comparison:"partition"});
 assert.deepEqual(readStandaloneFactorQuestion("如何判断水温的计分权重是否主导分类？"),
  {factor:"水温",transform:"weight",comparison:"partition"});
 assert.equal(readStandaloneFactorQuestion("Would changing the units of it affect ranking?"),undefined);
 for(const question of ["如何判断它的单位是否影响分组？","如何判断该指标的单位是否影响分组？",
  "如何判断前者的权重是否影响排序？","如何判断附件中的水温单位是否影响分组？",
  "如何判断某个指标的单位是否影响分组？","如何判断任一因素的单位是否影响分组？",
  "如何判断某列的单位是否影响分组？"])
  assert.equal(readStandaloneFactorQuestion(question),undefined,question);
 const historical="Does changing the units of it affect ranking?";
 assert.equal(methodOnlyFactorComparison(historical,"it","scale"),"ranking");
 assert.equal(groundedStandaloneFactorComparison(historical,"it","scale"),undefined);
 assert.equal(groundedStandaloneFactorComparison("Does changing the units of AirTemp_C affect ranking?","airtemp_c","scale"),undefined);
});
