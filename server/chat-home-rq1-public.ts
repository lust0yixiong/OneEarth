import type { Request, RequestHandler, Response } from "express";
import type { ChatHomePublicQuestionReferences } from "./chat-home";
import type { ChatHomeQuestionReferenceView } from "./chat-home-publication";
import { chatHomeE1604CatalogueHeaderSourceFromProjection } from "./chat-home-e1604-sources";
import type { ChatHomeE1604CatalogueHeaderSource } from "./chat-home-e1604-wiring";
import {
  questionMembershipProductPolicy,
  validateProductCatalogueHead,
} from "./discovery-question-membership-policy";
import { discoveryPaperProjection, type ProjectionQuery } from "./spatial-paper-sync";

const rq1 = questionMembershipProductPolicy.question;

export const chatHomeRq1PublicQuestionKey = rq1.questionKey;
export const chatHomeRq1PublicQuestionVersion = rq1.questionVersion;
export const chatHomeRq1PublicEnableEnv = "ONEEARTH_CHAT_HOME_RQ1_PUBLIC" as const;
export const chatHomeRq1PublicRoute = "/api/chat-home/questions/:questionKey/materials";

export interface ChatHomeRq1PublicListedMaterial {
  name: string;
  versionStatus: "unverified";
}

export type ChatHomeRq1PublicProjectionProvider = (options?: { signal?: AbortSignal }) => Promise<{
  paperListedMaterials: readonly ChatHomeRq1PublicListedMaterial[];
}>;

export interface ChatHomeRq1PublicOptions {

  provider?: ChatHomeRq1PublicProjectionProvider;

  catalogueHeaderSource?: ChatHomeE1604CatalogueHeaderSource;
  catalogueProjection?: ProjectionQuery;
}

export interface ChatHomeRq1Public {
  readonly enabled: boolean;
  readonly route: string;

  readonly getMaterials: RequestHandler;

  readonly questionReferences?: ChatHomePublicQuestionReferences;
}

export function chatHomeRq1PublicEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[chatHomeRq1PublicEnableEnv] === "1" && env.ONEEARTH_ACCOUNTS_ENABLED !== "1";
}

type Catalogue = { generation: string; revision: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function runWithSignal<T>(
  work: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("aborted"));
    if (combined.aborted) onAbort();
    else combined.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => work(combined)), aborted]);
  } finally {
    if (onAbort) combined.removeEventListener("abort", onAbort);
  }
}

async function readCatalogueHead(
  source: ChatHomeE1604CatalogueHeaderSource,
  signal?: AbortSignal,
): Promise<Catalogue | undefined> {
  try {
    const raw = await runWithSignal(current => source.current(current), signal, 12000);
    if (!isRecord(raw)) return undefined;
    if (typeof raw.generation !== "string" || raw.generation.length === 0 ||
        typeof raw.revision !== "string" || raw.revision.length === 0) return undefined;
    const catalogue = { generation: raw.generation, revision: raw.revision };
    if (!validateProductCatalogueHead(raw, catalogue)) return undefined;
    return catalogue;
  } catch {
    return undefined;
  }
}

function questionReference(catalogue: Catalogue): ChatHomeQuestionReferenceView {
  return {
    questionKey: rq1.questionKey,
    title: rq1.question,
    questionVersion: rq1.questionVersion,
    source: { namespace: rq1.namespace, revision: null, revisionState: "unknown" },
    catalogue: { generation: catalogue.generation, revision: catalogue.revision },
    label: "论文所列资料",
    editionLabel: "版次未核",
    verification: "paper_relation_only",
  };
}

function parsePublicProjection(raw: unknown): ChatHomeRq1PublicListedMaterial[] {
  if (!isRecord(raw)) throw new Error("public_projection_invalid");
  const topKeys = Object.keys(raw);
  if (topKeys.length !== 1 || topKeys[0] !== "paperListedMaterials") {
    throw new Error("public_projection_invalid");
  }
  const entries = raw.paperListedMaterials;
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("public_projection_invalid");
  const listed: ChatHomeRq1PublicListedMaterial[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) throw new Error("public_projection_invalid");
    const keys = Object.keys(entry);
    if (keys.length !== 2 || !Object.hasOwn(entry, "name") || !Object.hasOwn(entry, "versionStatus") ||
        entry.versionStatus !== "unverified" || typeof entry.name !== "string" ||
        entry.name.trim().length === 0 || /[\u0000-\u001f\u007f]/.test(entry.name)) {
      throw new Error("public_projection_invalid");
    }
    listed.push({ name: entry.name, versionStatus: "unverified" });
  }
  return listed;
}

function sendError(res: Response, status: number, error: string): void {
  if (res.destroyed || res.headersSent) return;
  res.set("Cache-Control", "no-store").status(status).json({ error });
}

function parseQuestionVersionQuery(req: Request): {ok: true} | {ok: false; status: 400 | 409; error: string} {
  const query = req.originalUrl.slice(req.originalUrl.indexOf("?") + 1);
  const match = /^questionVersion=([A-Za-z0-9._-]+)$/.exec(query);
  if (!match) return {ok: false, status: 400, error: "同题资料查询只接受一个有效题版。"};
  if (match[1] !== chatHomeRq1PublicQuestionVersion) {
    return {ok: false, status: 409, error: "题目版次已更新或失效，请重新读取首页问题。"};
  }
  return {ok: true};
}

export function createChatHomeRq1Public(options: ChatHomeRq1PublicOptions = {}): ChatHomeRq1Public {
  const enabled = chatHomeRq1PublicEnabled();
  const headerSource = options.catalogueHeaderSource ??
    chatHomeE1604CatalogueHeaderSourceFromProjection(options.catalogueProjection ?? discoveryPaperProjection());
  const provider = options.provider;

  const questionReferences: ChatHomePublicQuestionReferences | undefined = enabled
    ? async (signal?: AbortSignal) => {
        if (!chatHomeRq1PublicEnabled()) return undefined;
        const catalogue = await readCatalogueHead(headerSource, signal);
        return catalogue ? [questionReference(catalogue)] : undefined;
      }
    : undefined;

  async function handleGetMaterials(req: Request, res: Response): Promise<void> {
    if (!enabled || !chatHomeRq1PublicEnabled()) { sendError(res, 404, "未找到对应接口。"); return; }
    if (req.method !== "GET") {
      if (!res.destroyed && !res.headersSent) res.set("Allow", "GET");
      sendError(res, 405, "仅支持只读 GET。");
      return;
    }

    const requestedQuestionKey = req.params.questionKey;
    if (typeof requestedQuestionKey !== "string" || requestedQuestionKey !== chatHomeRq1PublicQuestionKey) {
      sendError(res, 404, "题目不存在或当前不可见。");
      return;
    }
    const version = parseQuestionVersionQuery(req);
    if (!version.ok) { sendError(res, version.status, version.error); return; }
    if (!provider) { sendError(res, 503, "同题资料权威来源暂不可用。"); return; }

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      const first = await readCatalogueHead(headerSource, controller.signal);
      if (!first) { sendError(res, 503, "当前题目来源暂不可用。"); return; }
      if (res.destroyed) return;
      let listed: ChatHomeRq1PublicListedMaterial[];
      try {
        const raw = await runWithSignal(signal => provider({ signal }), controller.signal, 15000);
        listed = parsePublicProjection(raw);
      } catch {
        sendError(res, 503, "同题资料权威来源暂不可用。");
        return;
      }
      if (res.destroyed) return;
      const second = await readCatalogueHead(headerSource, controller.signal);
      if (!second) { sendError(res, 503, "当前题目来源暂不可用。"); return; }
      if (second.generation !== first.generation || second.revision !== first.revision) {
        sendError(res, 409, "题目版次已更新或失效，请重新读取首页问题。");
        return;
      }
      if (res.destroyed || res.headersSent) return;
      res.set("Cache-Control", "no-store").status(200).json({
        questionKey: chatHomeRq1PublicQuestionKey,
        questionVersion: chatHomeRq1PublicQuestionVersion,
        source: { namespace: rq1.namespace, revision: null },
        catalogue: { generation: first.generation, revision: first.revision },
        members: [],
        paperListedMaterials: listed,
        complete: false,
        grid: { scheme: "h3", level: 2 },
        counts: { materials: null, locatedMaterials: null, cells: null },
      });
    } finally {
      res.off("close", abort);
    }
  }

  const getMaterials: RequestHandler = (req, res) => {
    void handleGetMaterials(req, res).catch(() => {
      sendError(res, 503, "同题资料权威来源暂不可用。");
    });
  };

  return {
    enabled,
    route: chatHomeRq1PublicRoute,
    getMaterials,
    ...(questionReferences ? { questionReferences } : {}),
  };
}
