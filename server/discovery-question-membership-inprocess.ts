import {
  handlePaperQuestionMembersRequest,
  paperQuestionMembersKind,
  paperQuestionMembersPermission,
  type PaperQuestionMembersContextVerifier,
  type PaperQuestionMembersServerDependencies,
  type PaperQuestionMembersServerOutcome,
  type PaperQuestionMembersServerService,
  type PaperQuestionMembersTrustedCallerAuthority,
  type PaperQuestionMembersTrustedCallerDecision,
  type PaperQuestionMembersVerifiedContext,
} from "./discovery-question-membership-contract";

const control = /[\x00-\x1f\x7f]/;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !control.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

declare const paperQuestionMembersInProcessCallBrand: unique symbol;

/**
 * Opaque same-process call token created only by a boundary instance. It intentionally
 * carries no serializable claims: client JSON, strings, forwarded headers and browser
 * supplied values can never satisfy this type at runtime.
 */
export interface PaperQuestionMembersInProcessCall {
  readonly [paperQuestionMembersInProcessCallBrand]: "paper.question.members";
}

export interface PaperQuestionMembersInProcessBoundaryOptions {
  callerAuthority?: PaperQuestionMembersTrustedCallerAuthority;
  service?: PaperQuestionMembersServerService;
  /** Only the e1604 product assembly sets this; v2/v3 strict callers keep default false. */
  allowUnknownSourceRevision?: boolean;
  now?: () => number;
}

export interface PaperQuestionMembersInProcessBoundary {
  /**
   * Trusted composition root only: bind an actual server-side session reference.
   * Never pass a value derived from request JSON, loopback, browser reports or forwarded headers.
   */
  createCall(sessionRef: string): PaperQuestionMembersInProcessCall;
  /**
   * Same-process trusted entry for paper.question.members. The v1 request/response shape is
   * preserved by handlePaperQuestionMembersRequest; no public route or cross-service path is added.
   */
  handle(input: unknown, call: PaperQuestionMembersInProcessCall,
    options?: {signal?: AbortSignal}): Promise<PaperQuestionMembersServerOutcome>;
}

const failure = (http: 401 | 503, status: string, reason: string): PaperQuestionMembersServerOutcome =>
  ({ok: false, http, status, reason});

export function createPaperQuestionMembersInProcessBoundary(
  options: PaperQuestionMembersInProcessBoundaryOptions,
): PaperQuestionMembersInProcessBoundary {
  const calls = new WeakMap<object, {sessionRef: string}>();
  const clock = options.now ?? Date.now;

  return {
    createCall(sessionRef: string): PaperQuestionMembersInProcessCall {
      if (!text(sessionRef, 2000)) throw new TypeError("invalid_server_session_reference");
      const token = Object.freeze(Object.create(null)) as PaperQuestionMembersInProcessCall;
      calls.set(token, {sessionRef});
      return token;
    },

    async handle(
      input: unknown,
      call: PaperQuestionMembersInProcessCall,
      handleOptions: {signal?: AbortSignal} = {},
    ): Promise<PaperQuestionMembersServerOutcome> {
      const callState = call && typeof call === "object" ? calls.get(call as object) : undefined;
      if (!callState) return failure(401, "UNAUTHENTICATED", "trusted_in_process_call_required");
      const callerAuthority = options.callerAuthority;
      if (!callerAuthority) return failure(503, "UNAVAILABLE", "trusted_caller_authority_unavailable");

      const verifyTrustedContext: PaperQuestionMembersContextVerifier = {
        async verify(_envelope) {
          // The envelope argument is intentionally ignored: a client-supplied authorization
          // string is never accepted as evidence for the same-process boundary.
          void _envelope;
          let decision: PaperQuestionMembersTrustedCallerDecision;
          try {
            decision = await callerAuthority.resolve({
              sessionRef: callState.sessionRef,
              operation: paperQuestionMembersKind,
              permission: paperQuestionMembersPermission,
              now: clock(),
            }, handleOptions.signal);
          } catch {
            if (handleOptions.signal?.aborted) throw handleOptions.signal.reason ?? new Error("aborted");
            return {state: "unavailable", reason: "trusted_caller_authority_unavailable"};
          }
          if (!record(decision) || typeof decision.state !== "string") {
            return {state: "unavailable", reason: "trusted_caller_authority_unavailable"};
          }
          if (decision.state === "unauthenticated") {
            return {state: "unauthenticated", ...(typeof decision.reason === "string" ? {reason: decision.reason} : {})};
          }
          if (decision.state === "forbidden" || decision.state === "revoked" || decision.state === "expired") {
            return {state: "forbidden", ...(typeof decision.reason === "string" ? {reason: decision.reason} : {})};
          }
          if (decision.state !== "verified") {
            return {state: "unavailable", reason: "trusted_caller_authority_unavailable"};
          }
          return {state: "verified", context: decision.context as PaperQuestionMembersVerifiedContext};
        },
      };

      const dependencies: PaperQuestionMembersServerDependencies = {
        verifyTrustedContext,
        ...(options.service ? {service: options.service} : {}),
        ...(options.allowUnknownSourceRevision === true ? {allowUnknownSourceRevision: true} : {}),
        now: clock,
      };
      return handlePaperQuestionMembersRequest(
        input,
        dependencies,
        handleOptions.signal ? {signal: handleOptions.signal} : {},
      );
    },
  };
}
