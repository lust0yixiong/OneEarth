import test from "node:test";
import assert from "node:assert/strict";
import { terminology, translationIssues } from "./translation-check";

const check = (en:string, zh:string) => translationIssues(en, "观测结果如何变化？", zh);
test("seed terms are unique and retain important scientific distinctions", () => {
  const terms = new Map(terminology.map(t => [t.source, t.zh]));
  assert.equal(terms.size, terminology.length);
  assert.equal(terms.get("Mw"), "矩震级");
  assert.notEqual(terms.get("SST"), terms.get("LST"));
  assert.ok(terms.get("GRACE-FO"));
});

test("numeric and scientific typography can vary without changing the measurement", () => {
  const cases = [
    ["How did CO2 and CH4 vary from 2010–2019 at 2°C?", "2010—2019年间，2℃下的CO₂和CH₄如何变化？"],
    ["How did the CH4 concentration change?", "甲烷浓度如何变化？"],
    ["Did warming reach 2 °C in 2015?", "2015 年升温是否达到 2 摄氏度？"],
    ["Is surface temperature -2°C?", "地表温度为零下2℃吗？"],
    ["Were velocities 2 m s−1?", "速度为2米/秒吗？"],
    ["Is heat flow 10–15 mW/m2?", "热流为10至15 mW m⁻²吗？"],
    ["How deep are the 410-km and 660-km discontinuities?", "410公里和660公里间断面的深度如何？"],
    ["How does a 3-D model compare with five DEMs?", "三维模型和5套数字高程模型对比如何？"],
    ["How did GNSS observations on 4 July 2019 constrain the Mw 6.4 earthquake?", "2019年7月4日的GNSS观测如何约束Mw6.4地震？"],
    ["Is 30% of the 1,200 m layer below 47°N?", "1200 米厚地层的30%在北纬47°以南吗？"],
    ["How did SST change in the Pacific?", "太平洋海表温度如何变化？"],
    ["Did 0.50 km² of sea ice melt?", "是否融化了0.5平方公里的海冰？"],
    ["What did GRACE/GRACE-FO observe in the Alps from April 2002 to September 2023?", "2002年4月至2023年9月，GRACE和GRACE-FO在阿尔卑斯山观测到了什么？"],
  ];
  for (const [en,zh] of cases) assert.deepEqual(check(en,zh), [], en);
});

test("hard errors include numerical loss, scale, time, place, identifiers and reversed meaning", () => {
  const cases = [
    ["Is subsidence 300 mm?", "沉降为300米吗？", "单位"],
    ["Was the resolution 1.5 km?", "分辨率为1.4公里吗？", "数字"],
    ["When did the Mw 6.4 earthquake occur?", "6.4级地震何时发生？", "术语"],
    ["How did precipitation vary in July 2019?", "2019年9月降水如何变化？", "月份"],
    ["How did ERA5 compare with GNSS?", "ERA5与地面气温对比如何？", "术语"],
    ["What happened in Greenland?", "南极发生了什么？", "专名"],
    ["How did sea surface temperature increase?", "海温如何降低？", "增减"],
    ["Which events were not detected?", "哪些事件是否被检测到？", "否定"],
    ["How strong is the positive feedback?", "负反馈有多强？", "正负"],
    ["Where is the ice shelf?", "陆架在哪里？", "冰架"],
    ["What is the resistivity distribution?", "电导率如何分布？", "电阻率"],
    ["Is the anomaly at 47°N?", "异常位于南纬47°吗？", "经纬方向"],
    ["Can a model predict rainfall?", "模型可以预测降雨。", "提问语气"],
  ];
  for (const [en,zh,kind] of cases) assert.ok(check(en,zh).some(item=>item.includes(kind)),en);
});

test("short questions are allowed to omit detail, while both fields need Chinese", () => {
  assert.deepEqual(translationIssues("Did SST in 2020 change?", "海".repeat(44)+"？", "2020年海表温度是否变化？"), []);
  assert.ok(translationIssues("Is it warmer?", "温".repeat(61), "是否变暖？").length);
  assert.ok(translationIssues("Is it warmer?", "Warm?", "是否变暖？").length);
  assert.ok(check("Is it warmer?", "Warmer?").length);
});
