import {validChatModel, type ChatModel} from "../src/domain/chat-model";
import type {DeepSeekTools} from "../src/domain/deepseek-tools";
import {authorizedFlashApi} from "./flash-api";

export type DiscoveryConfiguration = {
  kind: "configured";
  model: ChatModel;
  tools: DeepSeekTools;
} | {
  kind: "missing" | "invalid";
  issue: string;
};

export function discoveryConfiguration(env = process.env): DiscoveryConfiguration {
  const name = "ONEEARTH_DISCOVERY_CHAT_MODEL";
  const raw = env[name];
  const glm = env.ONEEARTH_CLAUDE_GLM_DEFAULT === "true";
  if (raw === undefined) return {kind:glm ? "invalid" : "missing", issue:name + " 未配置。"};
  try {
    const model: unknown = JSON.parse(raw);
    const fields = glm ? ["executor","model","provider","modelServiceId"] : ["executor","model","provider"];
    if (!validChatModel(model) || Object.keys(model).some(key => !fields.includes(key)))
      return {kind:"invalid",issue:name + " 模型配置无效。"};
    if (glm) {
      if (model.executor !== "claude" || model.model !== "glm-5.4" || model.provider !== "native" || model.modelServiceId !== "zhipu")
        return {kind:"invalid",issue:"发现服务只接受部署端指定的 Claude Code / GLM-5.4 配置。"};
      if (!env.ZHIPU_API_KEY?.trim() || !env.ONEEARTH_CLAUDE_BINARY?.trim())
        return {kind:"invalid",issue:"发现服务的 GLM 凭据或执行器未配置。"};
    } else {
      if (!authorizedFlashApi(model) || model.provider !== "deepseek")
        return {kind:"invalid",issue:"发现服务未授权此模型。"};
      if (!env.DEEPSEEK_API_KEY?.trim())
        return {kind:"invalid",issue:"发现服务选用了 DeepSeek 模型，但缺少部署凭据。"};
    }
    // Search and fetch are independently granted tools, never model fallbacks.
    return {
      kind:"configured", model,
      tools:{search:env.ONEEARTH_DEEPSEEK_SEARCH === "true",
        fetch:env.ONEEARTH_DEEPSEEK_FETCH === "true"},
    };
  } catch {
    return {kind:"invalid", issue:name + " 不是有效的模型 JSON。"};
  }
}

export function allowedDiscoveryTools(request: DeepSeekTools | undefined, local: DeepSeekTools): DeepSeekTools {
  return {search:request?.search === true && local.search, fetch:request?.fetch === true && local.fetch};
}
