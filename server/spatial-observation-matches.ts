import {guardService,denyService} from "./service-access";
import { Router, type Request, type RequestHandler, type Response } from "express";
import * as contract from "./spatial-observation-contract";
import {
  matchObservationCandidates as computeMatches,
  ObservationSpatialInputError,
} from "./spatial-observation-geometry";

export {
  observationMatchesMaxBytes,
  observationMatchesMaxItems,
  observationMatchesPath,
  observationMatchesTimeoutMs,
} from "./spatial-observation-contract";
export type {
  ObservationFootprint,
  ObservationGridSpec,
  ObservationMatchCandidate,
  ObservationMatchRequest,
  ObservationMatchResponse,
  ObservationMatchResult,
  ObservationSpatialQuery,
  ObservationSpatialSelection,
} from "./spatial-observation-contract";
export { matchObservationCandidates } from "./spatial-observation-geometry";

export interface ObservationMatchesDependencies {
  /**
   * Optional authoritative snapshot version. The pure geometry path has no DB authority;
   * when provided it may be a literal or a synchronous/asynchronous provider. A missing or
   * failed provider fails closed with 503, and a mismatch fails the whole batch with 409.
   */
  version?: string | (() => string | Promise<string>);
}

type ErrorCode =
  | "bad_request"
  | "method_not_allowed"
  | "version_mismatch"
  | "version_unavailable"
  | "payload_too_large"
  | "internal_error";

function sendError(res: Response, status: number, code: ErrorCode, message: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(status).set("Cache-Control", "no-store").json({ error: { code, message } });
}

function isJsonRequest(req: Request): boolean {
  const type = req.get("content-type");
  return !!type && type.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

type BodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413 };

function readJsonBody(req: Request): Promise<BodyResult> {
  const declared = req.get("content-length");
  if (declared !== undefined) {
    if (!/^[0-9]+$/u.test(declared.trim())) return Promise.resolve({ ok: false, status: 400 });
    const length = Number(declared);
    if (!Number.isSafeInteger(length)) return Promise.resolve({ ok: false, status: 400 });
    if (length > contract.observationMatchesMaxBytes) {
      req.resume();
      return Promise.resolve({ ok: false, status: 413 });
    }
  }
  return new Promise(resolve => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (result: BodyResult) => {
      if (settled) return;
      settled = true;
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("aborted", onAborted);
      resolve(result);
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > contract.observationMatchesMaxBytes) {
        finish({ ok: false, status: 413 });
        req.resume();
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => {
      let text: string;
      let value: unknown;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        value = JSON.parse(text);
      } catch {
        finish({ ok: false, status: 400 });
        return;
      }
      finish({ ok: true, value });
    };
    const onError = () => finish({ ok: false, status: 400 });
    const onAborted = () => finish({ ok: false, status: 400 });
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

async function handle(
  req: Request,
  res: Response,
  deps: ObservationMatchesDependencies,
): Promise<void> {
  if (req.method !== "POST") {
    res.set("Allow", "POST");
    sendError(res, 405, "method_not_allowed", "仅支持 POST。");
    return;
  }
  if (!isJsonRequest(req)) {
    sendError(res, 400, "bad_request", "请求格式无效。");
    return;
  }
  const body = await readJsonBody(req);
  if (!body.ok) {
    sendError(
      res,
      body.status,
      body.status === 413 ? "payload_too_large" : "bad_request",
      body.status === 413 ? "请求体超过限制。" : "请求格式无效。",
    );
    return;
  }
  const parsed = contract.readObservationMatchRequest(body.value);
  if (!parsed.ok) {
    const tooLarge = parsed.code === "payload_too_large";
    sendError(res, tooLarge ? 413 : 400, parsed.code, tooLarge ? "候选观测数量超过上限。" : "请求格式无效。");
    return;
  }
  const permit=guardService(req,res,"observation-matches",parsed.request.candidates.map(c=>c.id));
  if(!permit)return;
  if (deps.version !== undefined) {
    let expected: string | undefined;
    try {
      expected = typeof deps.version === "function" ? await deps.version() : deps.version;
    } catch {
      sendError(res, 503, "version_unavailable", "当前快照版本不可用。");
      return;
    }
    if (typeof expected !== "string" || !expected.trim()) {
      sendError(res, 503, "version_unavailable", "当前快照版本不可用。");
      return;
    }
    if (expected !== parsed.request.version) {
      sendError(res, 409, "version_mismatch", "当前快照版本不一致。");
      return;
    }
  }
  if(req.aborted||res.destroyed)return;
  try{permit.check();}catch(e){denyService(res,e);return;}
  let response: contract.ObservationMatchResponse;
  try {
    response = computeMatches(parsed.request);
  } catch (error) {
    if (error instanceof ObservationSpatialInputError) {
      sendError(res, 400, "bad_request", "空间查询条件无效。");
      return;
    }
    throw error;
  }
  if (!contract.validateObservationMatchResponse(response, parsed.request)) {
    sendError(res, 500, "internal_error", "内部处理失败。");
    return;
  }
  res.status(200).set("Cache-Control", "no-store").json(response);
}

/** Strict handler without a loopback guard; the host mounts it behind the shared /internal/spatial guard. */
export function observationMatchesHandler(deps: ObservationMatchesDependencies = {}): RequestHandler {
  return (req, res) => {
    void handle(req, res, deps).catch(() => sendError(res, 500, "internal_error", "内部处理失败。"));
  };
}

/** Full-path router; mount after the host's shared `app.use("/internal/spatial", loopbackGuard)`. */
export function observationMatchesRouter(deps: ObservationMatchesDependencies = {}): Router {
  const router = Router({ strict: true, caseSensitive: true });
  router.all(contract.observationMatchesPath, observationMatchesHandler(deps));
  return router;
}
