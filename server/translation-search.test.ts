import test from "node:test";
import assert from "node:assert/strict";
import { buildTranslationSearch, type SearchText } from "./translation-search";

const rows:SearchText[] = [
  {key:"partial",original:"Does ERA5 predict snow on the plateau in 2019?",title:"高原积雪",topic:"积雪"},
  {key:"exact",original:"How does ERA5 estimate precipitation in 2020?",title:"降水估计",
    fullZh:"ERA5 在 2020 年如何估计降水？",topic:"降水"},
  {key:"related",original:"How does ERA50 estimate precipitation in 2020?",title:"高原降水估计",topic:"降水"},
  {key:"translated",original:"Do changes in NDVI affect summer drought in 2020?",title:"植被指数与夏旱",
    fullZh:"2020 年归一化植被指数变化会影响夏季干旱吗？",topic:"干旱"},
  {key:"long",original:"Normalized difference vegetation index in 2018",title:"绿度监测",topic:"遥感"},
  {key:"zh",original:"高原地区夏季干旱期间的归一化植被指数",title:"高原植被",topic:"生态"},
];
const terms = [
  {source:"NDVI",zh:"归一化植被指数"},
  {source:"Normalized difference vegetation index",zh:"归一化植被指数"},
  {source:"drought",zh:"干旱"},
  {source:"precipitation",zh:"降水"},
];

test("an exact source, full translation or short question outranks loose and topic matches",()=>{
  const search = buildTranslationSearch(rows,terms);
  assert.equal(search(" HOW does ＥＲＡ５ estimate precipitation in 2020？！ ",5)[0],"exact");
  assert.equal(search("ERA5在2020年如何估计降水",5)[0],"exact");
  assert.equal(search("降水估计",5)[0],"exact");
  assert.deepEqual(search("ERA-5 2020",10),["exact"]);
  assert.deepEqual(search("ERA5 2021",10),[]);
  assert.deepEqual(search("ERA50 降水",10),["related"]);
});

test("approved acronyms and bilingual terms align in both directions without arbitrary OR matching",()=>{
  const search = buildTranslationSearch(rows,terms);
  assert.deepEqual(search("NDVI",10),["translated","long","zh"]);
  assert.deepEqual(search("归一化植被指数，干旱",10),["translated","zh"]);
  assert.deepEqual(search("高原 干旱 NDVI",10),["zh"]);
  assert.deepEqual(search("高原干旱归一化植被指数",10),["zh"]);
  assert.deepEqual(search("NDVI 2018",10),["long"]);
  assert.deepEqual(search("高原 NDVI 2019",10),[]);
  assert.deepEqual(search("积雪 夏季",10),[]);
  assert.deepEqual(search("ndviX",10),[]);
});

test("only explicitly supported abbreviation senses expand, with literal product numbers and decimal precision retained",()=>{
  const sample = (key:string,original:string) => ({ key,original,title:"",topic:"" });
  const search = buildTranslationSearch([
    sample("a","Measurements of OCO-2 and CO₂ at 1.5 degrees"),sample("b","OCO-3 CO2 at 1.50 degrees"),
    sample("c","地表温度反演"),sample("d","当地太阳时"),sample("e","The role of evapotranspiration"),
  ],[
    {source:"LST",zh:"地表温度"},{source:"LST",zh:"当地太阳时"},
    {source:"Evapotranspiration (ET)",zh:"蒸散发"},
  ]);
  assert.deepEqual(search("OCO2 CO2 1.5",9),["a"]);
  assert.deepEqual(search("1.5",9),["a"]);
  assert.deepEqual(search("CO2 1.51",9),[]);
  assert.deepEqual(search("LST",9),[]);
  assert.deepEqual(search("地表温度",9),["c"]);
  assert.deepEqual(search("ET",9),["e"]);
  assert.deepEqual(search("蒸散发",9),["e"]);
});

test("one result per key, deterministic limits and no cross-revision or source mutation",()=>{
  const copy = structuredClone(rows);
  const search = buildTranslationSearch([...rows,rows[0]],terms);
  for(const value of [""," ，！？","的","and","what"]) assert.deepEqual(search(value,10),[]);
  for(const bad of [0,-1,NaN,Infinity,1.5]) assert.deepEqual(search("高原",bad),[]);
  assert.deepEqual(search("高原",1),["partial"]);
  assert.deepEqual(search("积雪",10),["partial"]);
  assert.deepEqual(buildTranslationSearch([],terms)("积雪",10),[]);
  assert.deepEqual(copy,rows);
});
