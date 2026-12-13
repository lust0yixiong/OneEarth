export interface PaperProjectionHead {
  revision: string;
  generation: string;
  publishedCount: number;
  versionCount: number;
}

export const paperProjectionWatermarkSchema = "oneearth.spatial.paper-projection-watermark/1" as const;
export const paperProjectionWatermarkVersion = 1 as const;

export const paperProjectionSyncStates = [
  "uninitialized",
  "unavailable",
  "current",
  "lagging",
  "stale_unknown",
] as const;
export type PaperProjectionSyncState = (typeof paperProjectionSyncStates)[number];

export const paperProjectionLagKinds = [
  "none",
  "published_changed",
  "history_only",
  "unknown",
] as const;
export type PaperProjectionLagKind = (typeof paperProjectionLagKinds)[number];

export const paperProjectionFreshnessValues = [
  "current",
  "lagging_published",
  "lagging_history",
  "unknown",
] as const;
export type PaperProjectionFreshness = (typeof paperProjectionFreshnessValues)[number];

export const paperProjectionSyncErrorCodes = [
  "DISCOVERY_UNREACHABLE",
  "DISCOVERY_UNINITIALIZED",
  "CATALOG_GENERATION_CHANGED",
  "CATALOG_BASE_UNAVAILABLE",
  "PROJECTION_PAGE_FAILED",
  "PROJECTION_VALIDATION_FAILED",
  "GENERATION_HEAD_MISMATCH",
  "STORE_COMMIT_FAILED",
] as const;
export type PaperProjectionSyncErrorCode = (typeof paperProjectionSyncErrorCodes)[number];

export const paperProjectionSyncErrorStages = ["head", "page", "validate", "commit"] as const;
export type PaperProjectionSyncErrorStage = (typeof paperProjectionSyncErrorStages)[number];

export interface PaperProjectionSyncError {
  code: PaperProjectionSyncErrorCode;
  stage: PaperProjectionSyncErrorStage;
  at: string;
}

export interface PaperProjectionLocalWatermark extends PaperProjectionHead {
  committedAt: string | null;
}

export interface PaperProjectionUpstreamWatermark extends PaperProjectionHead {
  observedAt: string;
}

export interface PaperProjectionWatermark {
  schema: typeof paperProjectionWatermarkSchema;
  version: typeof paperProjectionWatermarkVersion;
  syncState: PaperProjectionSyncState;
  lagKind: PaperProjectionLagKind;
  freshness: PaperProjectionFreshness;
  coverageRevision: string | null;
  local: PaperProjectionLocalWatermark | null;
  upstream: PaperProjectionUpstreamWatermark | null;
  upstreamReachable: boolean | null;
  inFlight: boolean;
  lastAttemptAt: string | null;
  lastVerifiedAt: string | null;
  lastSyncedAt: string | null;
  lastError: PaperProjectionSyncError | null;
}

export interface PaperProjectionWatermarkInput {
  local: PaperProjectionLocalWatermark | null;
  upstream: PaperProjectionUpstreamWatermark | null;
  upstreamReachable: boolean | null;
  inFlight: boolean;
  coverageRevision: string | null;
  lastAttemptAt: string | null;
  lastVerifiedAt: string | null;
  lastSyncedAt: string | null;
  lastError: PaperProjectionSyncError | null;
}

export function samePaperProjectionHead(a: PaperProjectionHead, b: PaperProjectionHead): boolean {
  return a.generation === b.generation &&
    a.revision === b.revision &&
    a.publishedCount === b.publishedCount &&
    a.versionCount === b.versionCount;
}

/** Single derivation point for watermark sync state, lag classification and consumer freshness. */
export function derivePaperProjectionWatermark(input: PaperProjectionWatermarkInput): PaperProjectionWatermark {
  const local = input.local ? { ...input.local } : null;
  const upstream = input.upstream ? { ...input.upstream } : null;
  const lastError = input.lastError ? { ...input.lastError } : null;
  const coverageRevision = local ? input.coverageRevision : null;

  let syncState: PaperProjectionSyncState;
  let lagKind: PaperProjectionLagKind;
  let freshness: PaperProjectionFreshness;

  if (!local) {
    syncState = lastError ? "unavailable" : "uninitialized";
    lagKind = "unknown";
    freshness = "unknown";
  } else if (
    input.upstreamReachable !== true ||
    !upstream ||
    lastError?.code === "GENERATION_HEAD_MISMATCH" ||
    lastError?.code === "CATALOG_GENERATION_CHANGED"
  ) {
    syncState = "stale_unknown";
    lagKind = "unknown";
    freshness = "unknown";
  } else if (samePaperProjectionHead(local, upstream)) {
    syncState = "current";
    lagKind = "none";
    freshness = "current";
  } else if (local.revision !== upstream.revision || local.publishedCount !== upstream.publishedCount) {
    syncState = "lagging";
    lagKind = "published_changed";
    freshness = "lagging_published";
  } else {
    syncState = "lagging";
    lagKind = "history_only";
    freshness = "lagging_history";
  }

  return {
    schema: paperProjectionWatermarkSchema,
    version: paperProjectionWatermarkVersion,
    syncState,
    lagKind,
    freshness,
    coverageRevision,
    local,
    upstream,
    upstreamReachable: input.upstreamReachable,
    inFlight: input.inFlight,
    lastAttemptAt: input.lastAttemptAt,
    lastVerifiedAt: input.lastVerifiedAt,
    lastSyncedAt: input.lastSyncedAt,
    lastError,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const isOpaqueId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isIsoStamp = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
const isOptionalIsoStamp = (value: unknown): value is string | null => value === null || isIsoStamp(value);
const isCoverageRevision = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
/** A fixed vocabulary accepts exactly its own string members: no array, number, object or coercion. */
function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

type HeadFields = Pick<PaperProjectionHead, "generation" | "revision" | "publishedCount" | "versionCount">;
/** Read each field once and keep that same value: what was checked is exactly what is kept. */
function readHeadFields(value: Record<string, unknown>): HeadFields | null {
  const { generation, revision, publishedCount, versionCount } = value;
  if (!isOpaqueId(generation) || !isOpaqueId(revision) || !isNonNegativeInt(publishedCount) ||
      !isNonNegativeInt(versionCount) || publishedCount > versionCount) return null;
  return { generation, revision, publishedCount, versionCount };
}

/** Validate an incoming watermark payload; returns null on missing or incompatible schema. */
export function readPaperProjectionWatermark(value: unknown): PaperProjectionWatermark | null {
  try {
    if (!isObject(value)) return null;
    const {
      schema, version, syncState, lagKind, freshness, coverageRevision, local: localValue, upstream: upstreamValue,
      upstreamReachable, inFlight, lastAttemptAt, lastVerifiedAt, lastSyncedAt, lastError: errorValue,
    } = value;
    if (schema !== paperProjectionWatermarkSchema || version !== paperProjectionWatermarkVersion) return null;
    if (!isOneOf(paperProjectionSyncStates, syncState) || !isOneOf(paperProjectionLagKinds, lagKind) ||
        !isOneOf(paperProjectionFreshnessValues, freshness)) return null;
    if (coverageRevision !== null && !isCoverageRevision(coverageRevision)) return null;
    if (upstreamReachable !== null && typeof upstreamReachable !== "boolean") return null;
    if (typeof inFlight !== "boolean") return null;
    if (!isOptionalIsoStamp(lastAttemptAt) || !isOptionalIsoStamp(lastVerifiedAt) || !isOptionalIsoStamp(lastSyncedAt)) {
      return null;
    }

    let local: PaperProjectionLocalWatermark | null = null;
    if (localValue !== null) {
      if (!isObject(localValue)) return null;
      const head = readHeadFields(localValue);
      const committedAt = localValue.committedAt;
      if (!head || !isOptionalIsoStamp(committedAt)) return null;
      local = { ...head, committedAt };
    }

    let upstream: PaperProjectionUpstreamWatermark | null = null;
    if (upstreamValue !== null) {
      if (!isObject(upstreamValue)) return null;
      const head = readHeadFields(upstreamValue);
      const observedAt = upstreamValue.observedAt;
      if (!head || !isIsoStamp(observedAt)) return null;
      upstream = { ...head, observedAt };
    }

    let lastError: PaperProjectionSyncError | null = null;
    if (errorValue !== null) {
      if (!isObject(errorValue)) return null;
      const { code, stage, at } = errorValue;
      if (!isOneOf(paperProjectionSyncErrorCodes, code) || !isOneOf(paperProjectionSyncErrorStages, stage) || !isIsoStamp(at)) {
        return null;
      }
      lastError = { code, stage, at };
    }

    const derived = derivePaperProjectionWatermark({
      local,
      upstream,
      upstreamReachable,
      inFlight,
      coverageRevision,
      lastAttemptAt,
      lastVerifiedAt,
      lastSyncedAt,
      lastError,
    });
    if (derived.syncState !== syncState || derived.lagKind !== lagKind || derived.freshness !== freshness) {
      return null;
    }
    if ((local === null) !== (coverageRevision === null)) return null;
    return derived;
  } catch {
    // A throwing getter or a revoked proxy is a foreign payload, never an exception for the caller.
    return null;
  }
}
