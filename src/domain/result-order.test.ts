import {test} from "node:test";
import assert from "node:assert/strict";
import {resultOrder} from "./result-order";
test("explicit ordered views, single series and nonnumeric material",()=>{
  assert.deepEqual(resultOrder("先画折线图，再给出表格",true),["line","table"]);
  assert.deepEqual(resultOrder("先列表再绘图",true),["table","chart"]);
  assert.deepEqual(resultOrder("plot a line chart and a table",true),["line","table"]);
  assert.deepEqual(resultOrder("画一张图",false),["table"]);
  assert.deepEqual(resultOrder("画地图，看卫星影像，不要绘图",true),["table"]);
  assert.deepEqual(resultOrder("图表",true),["chart"]);
});
test("only an adjacent heading can suggest an inline view, subject to explicit intent and available data",()=>{
  assert.deepEqual(resultOrder("趋势怎样",true,"折线图 · 年均温"),["line"]);
  assert.deepEqual(resultOrder("只给表格",true,"柱状图 · 降水量"),["table"]);
  assert.deepEqual(resultOrder("不要绘图",true,"折线图 · 水位"),["table"]);
  assert.deepEqual(resultOrder("看看变化",false,"柱状图 · 水位"),["table"]);
  assert.deepEqual(resultOrder("看看变化",true,"打开地图和画布"),["table"]);
});
import {redundantPlot} from "./result-order";
test("fold redundant text plots only, keep code and explicit ASCII requests",()=>{
  const plot="mm\n5 |   ●\n4 | ●\n3 |     ●";
  assert.equal(redundantPlot(plot,"请画图"),true);
  assert.equal(redundantPlot(plot.replaceAll("|","┤"),"请画图"),true);
  assert.equal(redundantPlot(plot,"请给我 ASCII 图"),false);
  assert.equal(redundantPlot("xychart-beta\nline [1,2]","先画折线图"),true);
  assert.equal(redundantPlot("xychart-beta\nline [1,2]","给我 Mermaid 代码"),false);
  assert.equal(redundantPlot("print(1)","请画图"),false);
  assert.equal(redundantPlot(plot+"〔1〕","请画图"),false);
});
