import { ModelHttpResponseRejected, ModelRequestNotSent } from "./model-request-delivery";

// The model transport failed before a plan could be checked. This is distinct
// from malformed model output, which can still use the schema-repair step.
export class DiscoveryModelFailure extends Error {
  readonly reason: "not_sent" | "rate_limit" | "access" | "rejected" | "incomplete";
  readonly status?: number;

  constructor(error: unknown) {
    const status = error instanceof ModelHttpResponseRejected ? error.status : undefined;
    const reason = error instanceof ModelRequestNotSent ? "not_sent"
      : status === 429 ? "rate_limit"
      : status === 401 || status === 402 || status === 403 ? "access"
      : status ? "rejected" : "incomplete";
    const detail = error instanceof ModelRequestNotSent ? error.message
      : reason === "rate_limit" ? "请求受到限流，请稍后重试。"
      : reason === "access" ? "请求被拒绝，请核对服务授权与额度。"
      : status ? "服务未接受此次请求。"
      : "未取得可核验的完整响应。";
    super("发现服务 GLM-5.4 " + (status ? "HTTP " + status + " " : "") + detail);
    this.name = "DiscoveryModelFailure";
    this.status = status;
    this.reason = reason;
  }
}
