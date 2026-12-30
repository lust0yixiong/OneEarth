import { accountLocal } from "./account-runtime";
import {validModelServiceId, readChatExecutorSelection, type ChatExecutorSelection} from "./chat-executor-selection";

export interface ChatModel {
  executor: "codex" | "claude";
  model: string;
  /** Registered product adapter/profile; omitted by archived pre-registry rounds. */
  adapterId?: string;
  /** Public service identity resolved by the runtime for a registered selection. */
  modelServiceId?: string;
  provider?: "native" | "deepseek" | "custom";
  endpoint?: string;
}
export const defaultChatModel: ChatModel = { executor:"codex", model:"deepseek-flash", provider:"deepseek" };
export function nativeCodexSummaryModel(config: ChatModel): boolean {
  return config.executor === "codex" && (!config.provider || config.provider === "native") && config.model === "gpt-6.1-sol";
}
/** Empty native Codex choices follow the OneEarth deployment default. */
export function resolvedChatModel(config: ChatModel): ChatModel {
  return config.executor === "codex" && (!config.provider || config.provider === "native") && !config.model
    ? {...config, model:"gpt-6-luna"}
    : config;
}
export function validChatModel(value: unknown): value is ChatModel {
  const v = value as Partial<ChatModel> | null;
  if (v?.adapterId!==undefined && (typeof v.adapterId!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/.test(v.adapterId))) return false;
  if (v?.modelServiceId!==undefined && !validModelServiceId(v.modelServiceId)) return false;
  if (v?.provider && !["native","deepseek","custom"].includes(v.provider)) return false;
  if (v?.provider === "custom") {
    try {
      const url=new URL(v.endpoint || "");
      if (url.username || url.password || url.search || url.hash || !(url.protocol==="https:" || (url.protocol==="http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)))) return false;
    } catch { return false; }
  }
  return !!v && (v.executor === "codex" || v.executor === "claude") &&
    typeof v.model === "string" && /^(?:[a-zA-Z0-9][a-zA-Z0-9_./:\[\]-]{0,99})?$/.test(v.model);
}
const key = "oneearth.chat-model.v1";
function readStoredChatConfig(): unknown {
  try { return JSON.parse(accountLocal().getItem(key) || "null"); }
  catch { return null; }
}

/** Distinguish explicit choices from the legacy fallback when a deployment supplies a default. */
export function readExplicitChatModel(): ChatModel | undefined {
  const stored = readStoredChatConfig();
  if (!validChatModel(stored)) return;
  const {executorSelection: _selection, ...legacy} = stored as ChatModel & {executorSelection?: ChatExecutorSelection};
  return resolvedChatModel(legacy);
}

export function readChatModel(): ChatModel {
  return readExplicitChatModel() ?? defaultChatModel;
}

export function readSavedChatExecutorSelection(): ChatExecutorSelection | undefined {
  const stored = readStoredChatConfig();
  if (validChatModel(stored) && "executorSelection" in stored)
    return readChatExecutorSelection(stored.executorSelection);
}

export function chatExecutorSubmission(resume: boolean): {config: ChatModel} | {executorSelection: ChatExecutorSelection} {
  const selection = !resume && readSavedChatExecutorSelection();
  if(selection)return {executorSelection:selection};
  const {modelServiceId: _service, ...config}=readChatModel();
  return {config};
}

export function rememberedModel(executor: ChatModel["executor"]): string {
  try {
    const stored = accountLocal().getItem(key+"."+executor);
    return resolvedChatModel({executor,model:validChatModel({executor,model:stored}) ? stored! : ""}).model;
  } catch { return resolvedChatModel({executor,model:""}).model; }
}
export function saveChatModel(value: ChatModel, models: Record<ChatModel["executor"],string>, selection?: ChatExecutorSelection) {
  if(!value.provider || value.provider==="native")accountLocal().setItem(key+"."+value.executor,models[value.executor]);
  accountLocal().setItem(key+"."+value.executor+"."+(value.provider || "native"),JSON.stringify(value));
  accountLocal().setItem(key, JSON.stringify(selection ? {...value, executorSelection: selection} : value));
}

export function rememberedService(executor:ChatModel["executor"],provider:ChatModel["provider"]):ChatModel {
  try {
    const saved=JSON.parse(accountLocal().getItem(key+"."+executor+"."+provider)||"null");
    if(validChatModel(saved))return resolvedChatModel(saved);
  } catch { /* Use defaults for a new configuration. */ }
  return {executor,provider,model:provider==="deepseek"?"deepseek-flash":provider==="native"?rememberedModel(executor):""};
}
