import {browsePermit} from "./study-permit";
import {publicMapStatus} from "./coverage-map-access";
import type {spatialMapPublication} from "./coverage-publication";
import {guardService} from "./service-access";
import { Router, type Request, type RequestHandler, type Response } from "express";
import type { PaperAnchorPublicationState } from "./coverage-publication";
import { normalizePaperSpace } from "./spatial-paper-normalize";
import {
  questionSpatialAnchorsForPublished,
  type QuestionAnchorHead,
  type QuestionAnchorMember,
  type QuestionAnchorQuestion,
  type QuestionAnchorRequest,
} from "./question-spatial-anchors";

export const questionAnchorsPath = "/internal/paper/question-anchors";
export const normalizePaperPath = "/internal/paper/normalize";
export const paperInternalBodyLimit = 2 * 1024 * 1024;
export const paperInternalMaxNormalizeItems = 4096;

export interface PaperInternalPublication extends Partial<Pick<ReturnType<typeof spatialMapPublication>,"queryHighlight"|"watermark"|"revision">> {
  anchorPublication(head: QuestionAnchorHead): PaperAnchorPublicationState;
}

type ErrorCode =
  | "bad_request"
  | "forbidden"
  | "method_not_allowed"
  | "head_mismatch"
  | "publication_unavailable"
  | "payload_too_large"
  | "not_found"
  | "internal_error";

const loopbackAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
const proxyHeaders = /^(?:forwarded|via|x-forwarded(?:-.+)?|x-real-ip|x-original-url|x-rewrite-url|true-client-ip|cf-connecting-ip|proxy-.+)$/i;

function sendError(res: Response, status: number, code: ErrorCode, message: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(status).set("Cache-Control", "no-store").json({ error: { code, message } });
}

export function isLoopbackPeer(address: string | undefined): boolean {
  return typeof address === "string" && loopbackAddresses.has(address.toLowerCase());
}

function allowedHost(req: Request): boolean {
  const raw = req.get("host");
  if (!raw) return false;
  const match = /^(\[[^\]]+\]|[^:]+):([0-9]+)$/.exec(raw.trim());
  if (!match || !loopbackHosts.has(match[1].toLowerCase())) return false;
  const port = Number(match[2]);
  return Number.isSafeInteger(port) && port >= 1 && port <= 65535 &&
    typeof req.socket.localPort === "number" && port === req.socket.localPort;
}

function hasProxyHeader(req: Request): boolean {
  return Object.keys(req.headers).some(name => proxyHeaders.test(name));
}

export const loopbackGuard: RequestHandler = (req, res, next) => {
  if (!isLoopbackPeer(req.socket.remoteAddress) || !allowedHost(req) || hasProxyHeader(req) ||
      req.get("origin") || req.get("sec-fetch-site")) {
    sendError(res, 403, "forbidden", "仅本机回环可访问。");
    return;
  }
  next();
};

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
    if (!/^[0-9]+$/.test(declared.trim())) return Promise.resolve({ ok: false, status: 400 });
    const length = Number(declared);
    if (!Number.isSafeInteger(length)) return Promise.resolve({ ok: false, status: 400 });
    if (length > paperInternalBodyLimit) {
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
      if (bytes > paperInternalBodyLimit) {
        finish({ ok: false, status: 413 });
        req.resume();
        return;
      }
      chunks.push(buffer);
    };
    const onEnd = () => {
      let value: unknown;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const found = Object.keys(value);
  return found.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim().length > 0 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validIdentity(value: unknown): value is string {
  return validText(value) && value === value.trim();
}

function parseAnchorRequest(value: unknown): QuestionAnchorRequest | undefined {
  if (!isRecord(value) || !exactKeys(value, ["head", "questions"])) return;
  const head = value.head;
  if (!isRecord(head) || !exactKeys(head, ["generation", "revision"]) ||
      !validIdentity(head.generation) || !validIdentity(head.revision)) return;
  if (!Array.isArray(value.questions)) return;
  const seen = new Set<string>();
  const questions: QuestionAnchorQuestion[] = [];
  for (const rawQuestion of value.questions) {
    if (!isRecord(rawQuestion) || !exactKeys(rawQuestion, ["questionKey", "members"]) ||
        !validText(rawQuestion.questionKey) || seen.has(rawQuestion.questionKey) ||
        !Array.isArray(rawQuestion.members)) return;
    seen.add(rawQuestion.questionKey);
    const members: QuestionAnchorMember[] = [];
    for (const rawMember of rawQuestion.members) {
      if (!isRecord(rawMember) || !exactKeys(rawMember, ["dsKey", "id"]) ||
          !validText(rawMember.dsKey) || !validText(rawMember.id)) return;
      members.push({ dsKey: rawMember.dsKey, id: rawMember.id });
    }
    questions.push({ questionKey: rawQuestion.questionKey, members });
  }
  return { head: { generation: head.generation, revision: head.revision }, questions };
}

function parseNormalizeRequest(value: unknown): { items: { spatial: unknown }[] } | undefined {
  if (!isRecord(value) || !exactKeys(value, ["items"]) || !Array.isArray(value.items) ||
      value.items.length > paperInternalMaxNormalizeItems) return;
  const items: { spatial: unknown }[] = [];
  for (const rawItem of value.items) {
    if (!isRecord(rawItem) || !exactKeys(rawItem, ["spatial"])) return;
    items.push({ spatial: rawItem.spatial });
  }
  return { items };
}

function exactRoute(req: Request, route: string): boolean {
  return req.originalUrl === route && req.path === route;
}

function handler(work: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res) => {
    void work(req, res).catch(() => sendError(res, 500, "internal_error", "内部处理失败。"));
  };
}

function rejectUnsupportedRoute(req: Request, res: Response, route: string): boolean {
  if (!exactRoute(req, route)) {
    sendError(res, 404, "not_found", "未找到对应接口。");
    return true;
  }
  if (req.method !== "POST") {
    res.set("Allow", "POST");
    sendError(res, 405, "method_not_allowed", "仅支持 POST。");
    return true;
  }
  return false;
}

export function paperInternalRouter(publication: PaperInternalPublication): Router {
  const router = Router({ strict: true, caseSensitive: true });

  router.all(questionAnchorsPath, loopbackGuard, handler(async (req, res) => {
    if (rejectUnsupportedRoute(req, res, questionAnchorsPath)) return;
    if (!isJsonRequest(req)) {
      sendError(res, 400, "bad_request", "请求格式无效。");
      return;
    }
    const body = await readJsonBody(req);
    if (!body.ok) {
      sendError(res, body.status, body.status === 413 ? "payload_too_large" : "bad_request",
        body.status === 413 ? "请求体超过限制。" : "请求格式无效。");
      return;
    }
    const requestBody=body.value as Record<string,unknown>|null;
    if(requestBody?.operation==="study-map"){
      const {generation,revision,coverageRevision,authorizationRevision,scopeId,sourceVersion,expiresAt,items,overview}=requestBody;
      if(Object.keys(requestBody).length!==10||typeof overview!=="boolean"||
         ![generation,revision,coverageRevision,authorizationRevision,scopeId,sourceVersion,expiresAt].every(x=>typeof x==="string"&&x.length&&x.length<400)||
         !Array.isArray(items)||items.length>1200||!items.every(x=>Array.isArray(x)&&x.length===3&&x.every(v=>typeof v==="string"&&v.length>0&&v.length<=1000))){
        sendError(res,400,"bad_request","研究位置请求无效。");return;
      }
      const permit=guardService(req,res,"question-anchors");
      if(!permit)return;
      const layer=publication.queryHighlight?.("paper");
      if(!layer||typeof layer==="string"||!publication.watermark||!publication.revision){
        if(layer==="denied")res.status(403).json({error:"未获位置许可。"});
        else sendError(res,layer==="expired"?409:503,"publication_unavailable","空间授权暂不可用。");
        return;
      }
      if(layer.head.revision!==revision||layer.head.generation!==generation||layer.scopeId!==scopeId||
        layer.authorizationRevision!==authorizationRevision||layer.sourceVersion!==sourceVersion||layer.expiresAt!==expiresAt||
        !(Date.parse(layer.expiresAt)>Date.now())||layer.coverageRevision!==coverageRevision||publication.revision()!==coverageRevision||
        publicMapStatus(layer.head,layer.coverageRevision,publication.watermark())!=="current"){
        sendError(res,409,"head_mismatch","空间发布版本已变化。");return;
      }
      try{browsePermit(layer);}catch{res.status(403).json({error:"当前网格浏览授权不可用。"});return;}
      const cells=new Set<string>();
      for(const [id,key,cell] of items){
        const hit=layer.lookup(id,key);
        if(!hit||hit==="denied"||hit.basis!=="study-center"||!hit.cells.includes(cell)){
          sendError(res,409,"head_mismatch","研究网格未核验。");return;
        }
        cells.add(cell);
      }
      permit.check();
      res.set("Cache-Control","no-store").json({head:layer.head,coverageRevision,scopeId,expiresAt,
        locations:[...layer.studyCounts].filter(([cell])=>overview||cells.has(cell))});
      return;
    }
    const request = parseAnchorRequest(body.value);
    if (!request) {
      sendError(res, 400, "bad_request", "请求格式无效。");
      return;
    }
    const keys=request.questions.flatMap(q=>[q.questionKey,...q.members.flatMap(m=>[m.id,m.dsKey])]);
    if(!guardService(req,res,"question-anchors",keys))return;
    const started = performance.now();
    const state = publication.anchorPublication(request.head);
    if (state.state === "unavailable") {
      sendError(res, 503, "publication_unavailable", "当前发布头不可用。");
      return;
    }
    if (state.state === "mismatch") {
      sendError(res, 409, "head_mismatch", "当前发布代次已变化。");
      return;
    }
    const response = questionSpatialAnchorsForPublished(state.head, state.published, request.questions);
    console.info("spatial.question-anchors", JSON.stringify({
      questions: response.questions.length,
      anchors: response.questions.reduce((sum, row) => sum + row.anchors.length, 0),
      elapsedMs: Math.round(100 * (performance.now() - started)) / 100,
    }));
    res.status(200).set("Cache-Control", "no-store").json(response);
  }));

  router.all(normalizePaperPath, loopbackGuard, handler(async (req, res) => {
    if (rejectUnsupportedRoute(req, res, normalizePaperPath)) return;
    if (!isJsonRequest(req)) {
      sendError(res, 400, "bad_request", "请求格式无效。");
      return;
    }
    const body = await readJsonBody(req);
    if (!body.ok) {
      sendError(res, body.status, body.status === 413 ? "payload_too_large" : "bad_request",
        body.status === 413 ? "请求体超过限制。" : "请求格式无效。");
      return;
    }
    const request = parseNormalizeRequest(body.value);
    if (!request) {
      sendError(res, 400, "bad_request", "请求格式无效。");
      return;
    }
    if(!guardService(req,res,"normalize"))return;
    const items = request.items.map(({ spatial }) => {
      const space = normalizePaperSpace(spatial);
      return {
        points: space.points,
        ...(space.area === undefined ? {} : { area: space.area }),
        coverage: space.coverage,
        world: space.world,
        broad: space.broad,
      };
    });
    res.status(200).set("Cache-Control", "no-store").json({ items });
  }));

  router.use("/internal/paper", loopbackGuard, (_req, res) => {
    sendError(res, 404, "not_found", "未找到对应接口。");
  });
  return router;
}
