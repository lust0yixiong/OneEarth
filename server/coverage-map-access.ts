import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { loopbackGuard } from "./paper-internal";
import { readPaperProjectionWatermark, type PaperProjectionWatermark } from "./paper-projection-watermark";

export type MapHead = { generation: string; revision: string };
/** Service authentication never establishes a record's eligibility for either purpose. */
export function mapServiceCaller(token: string | undefined, path: string, use: "public-map" | "query-highlight" | "study-center-intensity" | "comparison-geo"): RequestHandler {
  return (req, res, next) => {
    loopbackGuard(req, res, () => {
      const headers = req.headersDistinct;
      const auth = headers.authorization;
      const purpose = headers["x-oneearth-map-purpose"];
      if (!token || Buffer.byteLength(token) < 32 || /\s/u.test(token)) {
        res.status(503).json({code:"coverage_unavailable", error:"地图服务身份未核实。"});
        return;
      }
      const expected = Buffer.from("Bearer " + token);
      const supplied = Buffer.from(auth?.[0] ?? "");
      if (req.originalUrl !== path || !req.is("application/json") ||
          Object.keys(headers).some(name => /^(?:cookie|origin|referer|sec-fetch-(?!mode$).*|x-oneearth-(?!(?:map-purpose|request-id)$).*)$/u.test(name)) ||
          // Node fetch adds this single header even for server-to-server requests.
          (headers["sec-fetch-mode"] && headers["sec-fetch-mode"].join(",") !== "cors") ||
          purpose?.length !== 1 || purpose[0] !== use || auth?.length !== 1 ||
          supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        res.status(403).json({error:"仅允许经核验的运行时地图请求。"});
        return;
      }
      next();
    });
  };
}

export function publicMapCaller(token?: string): RequestHandler {
  const authenticate = mapServiceCaller(token, "/api/coverage/cells", "public-map");
  const study = mapServiceCaller(token, "/api/coverage/cells", "study-center-intensity");
  return (req, res, next) => {
    if (req.body?.includeStudyIntensity === true) return study(req,res,next);
    if (req.body?.includeDatasetDois !== true) return next();
    authenticate(req,res,next);
  };
}

export function validMapBinding(body: Record<string, unknown>, head: unknown): head is MapHead {
  if (!head || typeof head !== "object" || Array.isArray(head)) return false;
  const valid = (x: unknown) => typeof x === "string" && x.length > 0 && x.length <= 2000 &&
    x.trim() === x && !/[\u0000-\u001f\u007f]/u.test(x);
  return typeof body.revision === "string" &&
    !!body.grid && typeof body.grid === "object" && Object.keys(body.grid).every(key => ["key","label","n","system"].includes(key)) &&
    Object.keys(head).length === 2 && "generation" in head && valid(head.generation) &&
    "revision" in head && valid(head.revision);
}

export function publicMapStatus(head: MapHead, revision: string, watermark?: PaperProjectionWatermark) {
  const verified = readPaperProjectionWatermark(watermark);
  if (!verified?.local || verified.freshness !== "current" || verified.coverageRevision !== revision)
    return "unavailable";
  return head.generation === verified.local.generation && head.revision === verified.local.revision
    ? "current" : "expired";
}
