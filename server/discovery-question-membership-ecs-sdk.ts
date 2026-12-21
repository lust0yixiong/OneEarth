import {configuredEarthNanoEndpoint, defaultEarthNanoEndpoint} from "./earthnano";
import {isIP} from "node:net";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {SSEClientTransport} from "@modelcontextprotocol/sdk/client/sse.js";
import {questionMembershipProductPolicy} from "./discovery-question-membership-policy";
import type {TrustedRecipeCallInput, TrustedSearchRecipesCapability} from "./discovery-question-membership-recipes";

/**
 * Name only: the deployment environment/credential configuration keeps the actual
 * value. This operation resolves it lazily inside the discovery server process at
 * call time and never accepts an address from runtime, browser, client or caller.
 */
export const ecsEarthnanoEndpointEnvName = "ONEEARTH_EARTHNANO_URL" as const;

/** Fixed per-call timeout for the discovery-owned private operation (no caller/browser input). */
export const ecsPrivateSearchRecipesTimeoutMs = 15000 as const;

export class EcsPrivateMcpError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "EcsPrivateMcpError";
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function safeFail(code: string): never {
  throw new EcsPrivateMcpError(code);
}

function fixedInput(input: TrustedRecipeCallInput): TrustedRecipeCallInput {
  if (!record(input)) safeFail("earthnano_request_invalid");
  const keys = Object.keys(input);
  if (keys.length !== 3 || !keys.includes("paper_id") || !keys.includes("rq_id") || !keys.includes("offset")) {
    safeFail("earthnano_request_invalid");
  }
  if (input.paper_id !== questionMembershipProductPolicy.question.paperId ||
      input.rq_id !== questionMembershipProductPolicy.question.rqId ||
      input.offset !== 0) {
    safeFail("question_not_allowed");
  }
  return {paper_id: input.paper_id, rq_id: input.rq_id, offset: 0};
}

function resolveFixedEndpoint(): URL {
  const raw = configuredEarthNanoEndpoint();
  if (raw.length > 2048 || raw !== raw.trim() || /[\x00-\x1f\x7f]/.test(raw)) {
    safeFail("earthnano_endpoint_invalid");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return safeFail("earthnano_endpoint_invalid");
  }
  if (url.username || url.password || url.hash || url.search || !url.hostname) {
    safeFail("earthnano_endpoint_invalid");
  }
  if (url.protocol === "https:") return url;
  if (url.protocol !== "http:" || url.href !== defaultEarthNanoEndpoint || isIP(url.hostname) !== 4) {
    safeFail("earthnano_destination_invalid");
  }
  const [first, second] = url.hostname.split(".").map(Number);
  if (first !== 10 && !(first === 172 && second >= 16 && second <= 31) && !(first === 192 && second === 168)) {
    safeFail("earthnano_endpoint_public_http_forbidden");
  }
  return url;
}

interface GuardState {
  failed: boolean;
  closed: boolean;
  sseRequests: number;
  initializeRequests: number;
  initializedNotifications: number;
  toolCalls: number;
  cancelledNotifications: number;
}

function parseJsonRpcBody(body: unknown): Record<string, unknown> {
  if (typeof body !== "string" || body.length === 0 || body.length > 65536) safeFail("earthnano_request_invalid");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return safeFail("earthnano_request_invalid");
  }
  if (!record(parsed)) safeFail("earthnano_request_invalid");
  return parsed;
}

function validatePostMessage(body: unknown, state: GuardState): void {
  const message = parseJsonRpcBody(body);
  const method = message.method;
  if (typeof method !== "string") safeFail("earthnano_method_forbidden");
  if (method === "initialize") {
    if (state.initializeRequests > 0) safeFail("earthnano_retry_forbidden");
    state.initializeRequests++;
    return;
  }
  if (method === "notifications/initialized") {
    if (state.initializedNotifications > 0) safeFail("earthnano_retry_forbidden");
    state.initializedNotifications++;
    return;
  }
  if (method === "notifications/cancelled") {
    // Protocol cancellation is not a retry or a tool call; it only aborts an active request.
    if (state.cancelledNotifications > 1) safeFail("earthnano_method_forbidden");
    state.cancelledNotifications++;
    return;
  }
  if (method === "tools/call") {
    if (state.toolCalls > 0) safeFail("earthnano_multiple_tool_calls_forbidden");
    const params = message.params;
    if (!record(params) || params.name !== "search_recipes" || !record(params.arguments)) {
      safeFail("earthnano_tool_forbidden");
    }
    const keys = Object.keys(params.arguments);
    if (keys.length !== 3 || !keys.includes("paper_id") || !keys.includes("rq_id") || !keys.includes("offset") ||
        params.arguments.paper_id !== questionMembershipProductPolicy.question.paperId ||
        params.arguments.rq_id !== questionMembershipProductPolicy.question.rqId ||
        params.arguments.offset !== 0) {
      safeFail("earthnano_tool_arguments_invalid");
    }
    state.toolCalls++;
    return;
  }
  // Rejects tools/list and every other method/tool/resource/prompt call.
  return safeFail("earthnano_method_forbidden");
}

function createGuardedFetch(endpoint: URL, state: GuardState, signal: AbortSignal):
(url: string | URL, init?: RequestInit) => Promise<Response> {
  return async (url: string | URL, init: RequestInit = {}): Promise<Response> => {
    if (state.failed || state.closed || signal.aborted) safeFail("earthnano_request_failed_no_retry");
    let requestUrl: URL;
    try {
      requestUrl = new URL(typeof url === "string" ? url : url.href);
    } catch {
      state.failed = true;
      return safeFail("earthnano_destination_invalid");
    }
    if (requestUrl.username || requestUrl.password || requestUrl.hash || requestUrl.protocol !== endpoint.protocol || requestUrl.origin !== endpoint.origin) {
      state.failed = true;
      safeFail("earthnano_destination_invalid");
    }
    const method = (init.method ?? "GET").toUpperCase();
    if (method === "GET") {
      if (state.sseRequests > 0) {
        state.failed = true;
        safeFail("earthnano_reconnect_forbidden");
      }
      if (requestUrl.href !== endpoint.href) {
        state.failed = true;
        safeFail("earthnano_destination_invalid");
      }
      state.sseRequests++;
    } else if (method === "POST") {
      try {
        validatePostMessage(init.body, state);
      } catch (error) {
        state.failed = true;
        throw error;
      }
    } else {
      state.failed = true;
      return safeFail("earthnano_method_forbidden");
    }
    let response: Response;
    try {
      const combined = init.signal ? AbortSignal.any([signal, init.signal]) : signal;
      response = await fetch(requestUrl.href, {
        ...init,
        method,
        redirect: "error",
        signal: combined,
      });
    } catch {
      state.failed = true;
      safeFail(signal.aborted ? "earthnano_timeout_or_aborted" : "earthnano_request_unavailable");
    }
    if (response.status >= 300 && response.status < 400) {
      state.failed = true;
      safeFail("earthnano_redirect_forbidden");
    }
    if (!response.ok) {
      state.failed = true;
      safeFail("earthnano_endpoint_rejected");
    }
    if (response.url) {
      try {
        if (new URL(response.url).origin !== endpoint.origin) {
          state.failed = true;
          safeFail("earthnano_destination_invalid");
        }
      } catch (error) {
        if (error instanceof EcsPrivateMcpError) throw error;
        state.failed = true;
        safeFail("earthnano_destination_invalid");
      }
    }
    if (method === "GET") {
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("text/event-stream")) {
        state.failed = true;
        safeFail("earthnano_sse_invalid");
      }
    }
    return response;
  };
}

export type EcsPrivateSearchRecipesTargetState =
  | {state: "ready"}
  | {state: "unproven"; reason: string};

/**
 * Non-connecting configuration inspection for the discovery-owned ECS operation.
 * It validates ONEEARTH_EARTHNANO_URL when set, or otherwise the existing deployment
 * default read in memory from server/earthnano.ts; HTTPS is preferred without downgrade,
 * and plain HTTP is accepted only for a provably private/internal fixed deployment host
 * with valid port. It never returns, logs or stores the value; no address literal is
 * copied into this module and invalid env values do not fall back.
 */
export function inspectEcsPrivateSearchRecipesTarget(): EcsPrivateSearchRecipesTargetState {
  try {
    resolveFixedEndpoint();
    return {state: "ready"};
  } catch (error) {
    return {
      state: "unproven",
      reason: error instanceof EcsPrivateMcpError ? error.code : "earthnano_endpoint_unavailable",
    };
  }
}

export interface EcsPrivateSearchRecipesOptions {
  timeoutMs?: number;
}

/**
 * Discovery-owned private fixed operation for the approved e1604 RQ1 read.
 * No transport/client is created at construction or import time. The single allowed
 * call resolves the deployment target itself (HTTPS, or existing private/internal
 * fixed HTTP/SSE configuration with server-side boundary validation), opens one
 * same-origin SSE session, performs the MCP initialize handshake and exactly one
 * search_recipes call, then closes the connection. No tools/list, retry, reconnect,
 * redirect, other tool, arbitrary input HTTP/address, downgrade, user identity/session/
 * secret forwarding, credential/address logging or transport reuse exists in this path.
 */
export function createEcsPrivateSearchRecipesCapability(
  options: EcsPrivateSearchRecipesOptions = {},
): TrustedSearchRecipesCapability {
  const configuredTimeout = options.timeoutMs;
  const timeoutMs = typeof configuredTimeout === "number" && Number.isSafeInteger(configuredTimeout) &&
    configuredTimeout > 0 && configuredTimeout <= 60000 ? configuredTimeout : ecsPrivateSearchRecipesTimeoutMs;
  return {
    async callSearchRecipes(input: TrustedRecipeCallInput, requestOptions?: {signal?: AbortSignal}): Promise<unknown> {
      const fixed = fixedInput(input);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const signal = requestOptions?.signal
        ? AbortSignal.any([controller.signal, requestOptions.signal])
        : controller.signal;
      const state: GuardState = {
        failed: false,
        closed: false,
        sseRequests: 0,
        initializeRequests: 0,
        initializedNotifications: 0,
        toolCalls: 0,
        cancelledNotifications: 0,
      };
      let client: Client | undefined;
      try {
        if (signal.aborted) safeFail("earthnano_timeout_or_aborted");
        const endpoint = resolveFixedEndpoint();
        const guardedFetch = createGuardedFetch(endpoint, state, signal);
        client = new Client({name: "oneearth-discovery-question-members", version: "0.1"});
        const transport = new SSEClientTransport(endpoint, {fetch: guardedFetch});
        transport.onerror = () => {
          state.failed = true;
        };
        await client.connect(transport, {signal, timeout: timeoutMs});
        const result = await client.callTool({
          name: "search_recipes",
          arguments: {paper_id: fixed.paper_id, rq_id: fixed.rq_id, offset: 0},
        }, undefined, {signal, timeout: timeoutMs});
        return result;
      } catch (error) {
        if (error instanceof EcsPrivateMcpError) throw error;
        return safeFail("earthnano_private_operation_failed");
      } finally {
        state.closed = true;
        clearTimeout(timer);
        if (client) {
          try {
            await client.close();
          } catch {
            // Closing is best-effort and its error details are never surfaced.
          }
        }
      }
    },
  };
}
