import {discoverySourceNames} from "./discovery-source-policy";

const searchHeadings = [...Object.values(discoverySourceNames), "断言库检索", "论文断言库检索"];
const retrievalNotices = [
  "问题规划未完成，已保留用户确认的问题；",
  "问题理解未完成，已保留研究任务与本轮原话；",
  "网页补充核查规划未完成，保留首轮检索和明确资料标识。",
  "指定来源未能读取：",
  "补充发现未完成，保留前面取得的材料。",
];
const toolFailure = /^(?:(?:DeepSeek (?:Fetch|Search)|PDF 原文|原站读取|Bing|DuckDuckGo|DataCite|Codex Web)\s+)?(?:(?:请求|查询|检索|读取|连接)(?:超时|失败|被拒绝|未完成)|HTTP [45]\d{2}\b|fetch failed|未完成调用|未(?:能)?配置|未启动)/iu;
const sourceFailure = /^(?:原站未取得可用正文|原站回退仅支持|未完整取得指定位置的材料|指定来源不可用|指定版本的文献资料不存在或不可用)/u;
const readTarget = /^(?:https?:\/\/[^\s：]+|earthnano:[a-f0-9]{64})\s*(?:：|:[ \t]+)/iu;

function isRetrievalNotice(line: string): boolean {
  if (retrievalNotices.some(prefix => line.startsWith(prefix))) return true;
  const heading = searchHeadings.find(name => line.startsWith(name + "：") || line.startsWith(name + ": "));
  const prefixLength = heading ? heading.length + 1 : readTarget.exec(line)?.[0].length;
  if (prefixLength === undefined) return false;
  const detail = line.slice(prefixLength).trimStart();
  return toolFailure.test(detail) || sourceFailure.test(detail);
}

// Older records appended search and source-read diagnostics as standalone lines.
export function answerLimitations(text = ""): string {
  const lines = text.split("\n");
  const scope = lines.filter(line => !isRetrievalNotice(line.trim()));
  return scope.length === lines.length ? text : scope.join("\n").trim();
}
