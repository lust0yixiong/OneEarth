import type {
  PaperQuestionMembersServerOutcome,
  PaperQuestionMembersTrustedCallerAuthority,
} from "./discovery-question-membership-contract";
import {
  createPaperQuestionMembersInProcessBoundary,
  type PaperQuestionMembersInProcessBoundary,
  type PaperQuestionMembersInProcessCall,
} from "./discovery-question-membership-inprocess";
import {
  createApprovedSingleQuestionBindingAuthority,
  createAuthoritativeRecipeAuthorizationAuthority,
  type PaperQuestionMembersAuthorizationSource,
  type PaperQuestionMembersBindingSource,
} from "./discovery-question-membership-authority";
import {
  createAuthoritativeRecipeMemberMappingAuthority,
  type PaperQuestionMembersMappingSource,
} from "./discovery-question-membership-mapping";
import {
  questionMembershipProductPolicy,
  createProductPolicyHooks,
  validateProductPolicyContext,
  type QuestionMembershipProductPolicy,
} from "./discovery-question-membership-policy";
import {
  createMcpSearchRecipesCapability,
  createRecipeMembershipService,
  type ExistingMcpToolClient,
  type TrustedSearchRecipesCapability,
} from "./discovery-question-membership-recipes";
import {
  createEcsPrivateSearchRecipesCapability,
  inspectEcsPrivateSearchRecipesTarget,
} from "./discovery-question-membership-ecs-sdk";

export interface ProductQuestionMembershipOptions {
  /** Server-side session/isolated-workspace/current-policy authority (runtime 66 composition root). */
  callerAuthority: PaperQuestionMembersTrustedCallerAuthority;
  /** Authoritative current authorization snapshot source. */
  authorizationSource: PaperQuestionMembersAuthorizationSource;
  /** Formal single-question publication binding source; no temporary/synthetic production binding. */
  bindingSource: PaperQuestionMembersBindingSource;
  /** Authoritative same-account/workspace/version mapping source. */
  mappingSource: PaperQuestionMembersMappingSource;
  /**
   * Legacy v3 compatibility layer only. New ECS composition omits this option and uses
   * the discovery-owned private fixed SDK operation below; runtime 66 never provides a
   * handle, address, credential or connection management capability.
   */
  existingMcpToolClient?: ExistingMcpToolClient;
  /**
   * Optional timeout for the discovery-owned ECS private fixed operation. No address,
   * credential, transport or handle is accepted here; the endpoint is resolved lazily
   * from deployment configuration inside the discovery operation on the single call.
   */
  ecsPrivateSdk?: {timeoutMs?: number};
  timeoutMs?: number;
  now?: () => number;
}

export type ProductQuestionMembershipCapabilityState =
  | {readonly state: "ready"; readonly source: "ecs_private_sdk" | "existing_client_legacy"; readonly reason?: undefined}
  | {readonly state: "unproven"; readonly source: "unproven"; readonly reason: string};

export interface ProductQuestionMembershipAssembly {
  readonly policy: QuestionMembershipProductPolicy;
  readonly boundary: PaperQuestionMembersInProcessBoundary;
  /** Deprecated compatibility field; active e1604 assembly installs no one-shot gate. */
  readonly singleClickGateOwner?: "createOneShotSearchRecipesCapability";
  /** Active on-demand mode: each authorized request may trigger at most one read, without global 0/1 gate. */
  readonly callMode: "on_demand_per_authorized_call";
  readonly capability: ProductQuestionMembershipCapabilityState;
  /** v2-compatible same-process handle alias; same as boundary.handle. */
  handle(
    input: unknown,
    call: PaperQuestionMembersInProcessCall,
    options?: {signal?: AbortSignal},
  ): Promise<PaperQuestionMembersServerOutcome>;
  /** Compatibility alias for handle. */
  handleClick(
    input: unknown,
    call: PaperQuestionMembersInProcessCall,
    options?: {signal?: AbortSignal},
  ): Promise<PaperQuestionMembersServerOutcome>;
}

/**
 * Builds the discovery-side product assembly for the single approved question.
 * Active e1604 mode installs NO createOneShotSearchRecipesCapability one-shot/global 0/1
 * gate: each authorized on-demand request may invoke search_recipes(RQ1, offset=0)
 * at most once through the discovery-owned ECS private fixed operation (or the legacy
 * injected handle when explicitly supplied). Construction performs no connection; the
 * private operation lazily opens and closes one session only on the actual call.
 * The old one-shot export remains only as a compatibility API in recipes.ts and is not
 * used by this assembly. Caller/authorization/binding/mapping injection slots are unchanged.
 */
export function createProductQuestionMembershipAssembly(
  options: ProductQuestionMembershipOptions,
): ProductQuestionMembershipAssembly {
  const policy = questionMembershipProductPolicy;
  const legacyHandle = options.existingMcpToolClient;
  const legacyClientAvailable = !!legacyHandle && typeof legacyHandle.callTool === "function";
  const ambiguousSources = legacyClientAvailable && options.ecsPrivateSdk !== undefined;
  let capability: TrustedSearchRecipesCapability | undefined;
  let capabilityState: ProductQuestionMembershipCapabilityState;
  if (ambiguousSources) {
    capabilityState = {
      state: "unproven",
      source: "unproven",
      reason: "multiple_mcp_capability_sources",
    };
  } else if (legacyClientAvailable) {
    const inner = createMcpSearchRecipesCapability(
      legacyHandle!,
      options.timeoutMs !== undefined ? {timeoutMs: options.timeoutMs} : {},
    );
    capability = inner;
    capabilityState = {state: "ready", source: "existing_client_legacy"};
  } else {
    // Missing/insecure target configuration keeps the ECS capability disabled
    // (unproven -> adapter 503) without reading an actual address or attempting a
    // connection. Internal HTTP/default targets are never accepted or fallen back to.
    const targetState = inspectEcsPrivateSearchRecipesTarget();
    if (targetState.state !== "ready") {
      capabilityState = {state: "unproven", source: "unproven", reason: targetState.reason};
    } else {
      const privateTimeout = options.ecsPrivateSdk?.timeoutMs ?? options.timeoutMs;
      const inner = createEcsPrivateSearchRecipesCapability(
        privateTimeout !== undefined ? {timeoutMs: privateTimeout} : {},
      );
      capability = inner;
      capabilityState = {state: "ready", source: "ecs_private_sdk"};
    }
  }

  const callerAuthority: PaperQuestionMembersTrustedCallerAuthority = {
    async resolve(request, signal) {
      const decision = await options.callerAuthority.resolve(request, signal);
      if (decision && typeof decision === "object" && decision.state === "verified" &&
          !validateProductPolicyContext(decision.context, policy)) {
        return {state: "forbidden", reason: "product_policy_context_rejected"};
      }
      return decision;
    },
  };

  const e1604ExceptionOptions = {e1604SingleQuestionException: true} as const;
  const authorizationAuthority = createAuthoritativeRecipeAuthorizationAuthority({
    current(request, signal) {
      return options.authorizationSource.current(request, signal);
    },
  }, e1604ExceptionOptions);
  const bindingAuthority = createApprovedSingleQuestionBindingAuthority({
    current(request, signal) {
      return options.bindingSource.current(request, signal);
    },
  }, e1604ExceptionOptions);
  const mappingAuthority = createAuthoritativeRecipeMemberMappingAuthority({
    lookup(query, signal) {
      return options.mappingSource.lookup(query, signal);
    },
  }, e1604ExceptionOptions);
  const service = createRecipeMembershipService({
    ...(capability ? {capability} : {}),
    authorizationAuthority,
    bindingAuthority,
    mappingAuthority,
    policyHooks: createProductPolicyHooks(policy),
    ...e1604ExceptionOptions,
    ...(options.now ? {now: options.now} : {}),
  });
  const boundary = createPaperQuestionMembersInProcessBoundary({
    callerAuthority,
    service,
    allowUnknownSourceRevision: true,
    ...(options.now ? {now: options.now} : {}),
  });
  return {
    policy,
    boundary,
    callMode: "on_demand_per_authorized_call",
    capability: capabilityState,
    handle(input, call, handleOptions) {
      return boundary.handle(input, call, handleOptions);
    },
    handleClick(input, call, handleOptions) {
      return boundary.handle(input, call, handleOptions);
    },
  };
}
