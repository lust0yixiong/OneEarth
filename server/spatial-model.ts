import { runClaudeGlm, verifyClaudeBinary } from "./claude-glm";

// Semantics are optional. Grid identity, coverage, geometry and observations
// remain the spatial engine's responsibility even when the model is offline.
export function spatialModelProfile(env:NodeJS.ProcessEnv=process.env, valid=verifyClaudeBinary) {
  if(env.ONEEARTH_CLAUDE_GLM_DEFAULT!=="true")return;
  const selection={executor:"claude",model:"glm-5.4",provider:"native",modelServiceId:"zhipu"} as const;
  let configured=false;
  try {
    const cfg=JSON.parse(env.ONEEARTH_SPATIAL_CHAT_MODEL??"null");
    configured=!!cfg && Object.keys(cfg).length===4 &&
      Object.entries(selection).every(([k,v])=>cfg[k]===v) && !!env.ZHIPU_API_KEY?.trim() && valid();
  } catch { /* The spatial index remains available; never select another model. */ }
  return { ...selection, effort:"xhigh", configured };
}

// Deployment check, invoked explicitly by the operator. There is no public
// model endpoint, automatic replay or transfer of private spatial selections.
export async function checkSpatialLanguageModel() {
  if(!spatialModelProfile()?.configured)throw Error("时空语义模型尚未就绪。");
  const result=await runClaudeGlm(
    '从这句公开示例中提取原文中的区域名称和起止年份，年份为整数。只输出 JSON，字段 region、start、end。问题是“请比较长江流域2001年至2020年的月降水量”。不要推断边界或覆盖。',
    AbortSignal.timeout(90000));
  const parsed=JSON.parse(result.text);
  if(parsed.region!=="长江流域"||parsed.start!==2001||parsed.end!==2020)
    throw Error("未能核对地区及时段。");
  return {region:parsed.region,start:parsed.start,end:parsed.end,usage:result.usage};
}
