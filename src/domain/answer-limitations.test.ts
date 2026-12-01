import assert from "node:assert/strict";
import test from "node:test";
import {answerLimitations} from "./answer-limitations";

const diagnostics = [
  "网页补充核查规划未完成，保留首轮检索和明确资料标识。",
  "网络检索：DeepSeek Fetch 请求超时；PDF 原文 请求超时",
  "https://example.test/original.pdf：原站未取得可用正文，可能只有登录、验证或导航内容。；原站未取得可用正文。",
  "http://example.test/archive?year=2025&part=3：原站回退仅支持公开 HTML 或纯文本正文。",
  "文献资料检索：未完成调用：主题「地面样品」在本轮总时限内未启动",
  "指定来源未能读取：请求超时；指定来源未能读取：尚未取得正文",
];

test("older notes keep the evidence boundary and omit standalone retrieval failures", () => {
  const coverage = "所获材料仅覆盖 2021 年，无法核实 2022 至 2023 年。";
  const source = "https://example.test/original.pdf：现有片段只覆盖北部流域。";
  const channel = "文献资料检索：现有结果只适用于原报告的研究区。";
  assert.equal(answerLimitations([coverage, ...diagnostics, source, channel].join("\n")),
    [coverage, source, channel].join("\n"));
  assert.equal(answerLimitations(diagnostics.join("\n")), "");
});

test("scope notes keep references and legitimate statements about unavailable evidence", () => {
  const caveat = "仅依据报告的表 2〔1〕。\n\n原文未提供北部流域以外的实测值，也未取得可用于外推的数据。";
  assert.equal(answerLimitations(caveat), caveat);
  assert.equal(answerLimitations(), "");
});
