export const chatExecutorLabels = {
  oneearth: "OneEarth 内置执行器",
  codex: "Codex",
  claude: "Claude Code",
};

export type ChatExecutorId = keyof typeof chatExecutorLabels;
export type ChatModelServiceId = string;
export type ChatModelSelection = {modelServiceId:ChatModelServiceId;modelId:string};
export type ChatExecutorSelection = ChatModelSelection & {executorId:ChatExecutorId};

export const validModelServiceId=(value:unknown):value is string=>typeof value==="string"&&/^[a-z][a-z0-9-]{0,39}$/u.test(value);
export const validModelId=(value:unknown):value is string=>typeof value==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_./:\[\]-]{0,99}$/u.test(value);

export function readChatExecutorSelection(value: unknown): ChatExecutorSelection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return;
  const {executorId, modelServiceId, modelId} = value as Partial<ChatExecutorSelection>;
  if (typeof executorId !== "string" || !Object.hasOwn(chatExecutorLabels, executorId) ||
      !validModelServiceId(modelServiceId) || !validModelId(modelId)) return;
  return {executorId, modelServiceId, modelId};
}

export function chatModelChoiceKey(selection: ChatModelSelection): string {
  return selection.modelServiceId + ":" + selection.modelId;
}
