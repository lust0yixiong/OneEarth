export const chatExecutorLabels = {
  oneearth: "OneEarth 内置执行器",
  codex: "Codex",
  claude: "Claude Code",
};

export const chatModelServiceLabels = {
  deepseek: "DeepSeek",
  openai: "OpenAI",
  anthropic: "Anthropic",
};

export type ChatExecutorId = keyof typeof chatExecutorLabels;
export type ChatModelServiceId = keyof typeof chatModelServiceLabels;
export type ChatExecutorSelection = {
  executorId: ChatExecutorId;
  modelServiceId: ChatModelServiceId;
  modelId: string;
};

export function readChatExecutorSelection(value: unknown): ChatExecutorSelection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return;
  const {executorId, modelServiceId, modelId} = value as Partial<ChatExecutorSelection>;
  if (typeof executorId !== "string" || !Object.hasOwn(chatExecutorLabels, executorId) ||
      typeof modelServiceId !== "string" || !Object.hasOwn(chatModelServiceLabels, modelServiceId) ||
      typeof modelId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_./:\[\]-]{0,99}$/.test(modelId)) return;
  return {executorId, modelServiceId, modelId};
}

export function chatModelChoiceKey(selection: ChatExecutorSelection): string {
  return selection.modelServiceId + ":" + selection.modelId;
}
