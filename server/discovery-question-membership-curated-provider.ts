import type {QuestionPaperListedMaterial} from "./discovery-question-membership";
import {
  curatedQuestionCatalogEnvName,
  CuratedQuestionMembershipError,
  matchCuratedQuestionReceiptRows,
  matchCuratedQuestionTask,
  parseCuratedQuestionCatalog,
  parseCuratedQuestionSelection,
  type CuratedQuestionCatalog,
  type CuratedQuestionRecord,
  type CuratedQuestionSelection,
} from "./discovery-question-membership-curated";
import {
  createEcsPrivateSearchRecipesCapabilityForQuestion,
  ecsPrivateSearchRecipesTimeoutMs,
  EcsPrivateMcpError,
} from "./discovery-question-membership-ecs-sdk";
import {
  extractPaperListedMaterials,
  parseSearchRecipesReceipt,
} from "./discovery-question-membership-recipes";

export interface CuratedQuestionPaperListedProviderOptions {
  /** Primary injection from the 5474 composition root: schema object or its JSON string. */
  catalog?: unknown;
  /** Optional only when `catalog` is omitted; never required by runtime 66. */
  env?: NodeJS.ProcessEnv;
}

export interface CuratedQuestionPaperListedReadOptions {
  signal?: AbortSignal;
}

export interface CuratedQuestionPaperListedResult {
  paperListedMaterials: QuestionPaperListedMaterial[];
  /** Present only when at least one valid licensed row was kept from an incomplete receipt. */
  partial?: true;
}

export type CuratedQuestionPaperListedProvider = (
  selected: CuratedQuestionSelection,
  options?: CuratedQuestionPaperListedReadOptions,
) => Promise<CuratedQuestionPaperListedResult>;

export type CuratedQuestionPaperListedRead = (
  selected: CuratedQuestionSelection,
  options?: CuratedQuestionPaperListedReadOptions,
) => Promise<CuratedQuestionPaperListedResult>;

export class CuratedQuestionPaperListedError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "CuratedQuestionPaperListedError";
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

interface BoundCuratedCatalog {
  recordsByPair?: Map<string, CuratedQuestionRecord>;
  initializationError?: string;
}

function bindCatalog(options: unknown): BoundCuratedCatalog {
  if (options !== undefined && !record(options)) {
    return {initializationError: "curated_question_catalog_invalid"};
  }
  const object = (options ?? {}) as Record<string, unknown>;
  if (Object.keys(object).some((key) => key !== "catalog" && key !== "env")) {
    return {initializationError: "curated_question_catalog_invalid"};
  }
  let parsed: CuratedQuestionCatalog | undefined;
  if (Object.hasOwn(object, "catalog")) {
    if (object.catalog === undefined) return {initializationError: "curated_question_catalog_invalid"};
    parsed = parseCuratedQuestionCatalog(object.catalog);
  } else {
    const env = object.env === undefined ? process.env : object.env;
    if (!record(env)) return {initializationError: "curated_question_catalog_unavailable"};
    const raw = env[curatedQuestionCatalogEnvName];
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return {initializationError: "curated_question_catalog_unavailable"};
    }
    parsed = parseCuratedQuestionCatalog(raw.trim());
  }
  if (!parsed) return {initializationError: "curated_question_catalog_invalid"};
  const recordsByPair = new Map<string, CuratedQuestionRecord>();
  for (const entry of parsed.records) {
    recordsByPair.set(JSON.stringify([entry.questionKey, entry.questionVersion]), entry);
  }
  return {recordsByPair};
}

function parseReadOptions(value: unknown): {signal?: AbortSignal} {
  if (value === undefined) return {};
  if (!record(value)) throw new CuratedQuestionPaperListedError("curated_question_request_invalid");
  const keys = Object.keys(value);
  if (keys.some((key) => key !== "signal")) {
    throw new CuratedQuestionPaperListedError("curated_question_request_invalid");
  }
  if (!Object.hasOwn(value, "signal")) return {};
  const signal = value.signal;
  if (signal === undefined) return {};
  if (!signal || typeof signal !== "object" ||
      typeof (signal as AbortSignal).aborted !== "boolean" ||
      typeof (signal as AbortSignal).addEventListener !== "function") {
    throw new CuratedQuestionPaperListedError("curated_question_request_invalid");
  }
  return {signal: signal as AbortSignal};
}

function safeEcsFailure(error: unknown, signal?: AbortSignal): CuratedQuestionPaperListedError {
  if (error instanceof CuratedQuestionPaperListedError) return error;
  if (error instanceof EcsPrivateMcpError) return new CuratedQuestionPaperListedError(error.code);
  if (signal?.aborted) return new CuratedQuestionPaperListedError("earthnano_timeout_or_aborted");
  return new CuratedQuestionPaperListedError("curated_question_read_unavailable");
}

async function readBound(
  binding: BoundCuratedCatalog,
  selectedInput: unknown,
  optionsInput: unknown,
): Promise<CuratedQuestionPaperListedResult> {
  const selected = parseCuratedQuestionSelection(selectedInput);
  if (!selected) throw new CuratedQuestionPaperListedError("curated_question_request_invalid");
  const readOptions = parseReadOptions(optionsInput);
  if (binding.initializationError) {
    throw new CuratedQuestionPaperListedError(binding.initializationError);
  }
  const recordValue = binding.recordsByPair?.get(
    JSON.stringify([selected.questionKey, selected.questionVersion]),
  );
  if (!recordValue) throw new CuratedQuestionPaperListedError("curated_question_not_found");
  if (recordValue.grants.length === 0) throw new CuratedQuestionPaperListedError("curated_question_no_grant");

  let rawReceipt: unknown;
  try {
    const capability = createEcsPrivateSearchRecipesCapabilityForQuestion(
      {paperId: recordValue.paperId, rqId: recordValue.rqId},
      {timeoutMs: ecsPrivateSearchRecipesTimeoutMs},
    );
    rawReceipt = await capability.callSearchRecipes(
      readOptions.signal ? {signal: readOptions.signal} : {},
    );
  } catch (error) {
    throw safeEcsFailure(error, readOptions.signal);
  }

  const parsed = parseSearchRecipesReceipt(rawReceipt, {
    paperId: recordValue.paperId,
    rqId: recordValue.rqId,
  }, {allowPartialRows: true});
  if (!parsed.ok) {
    throw new CuratedQuestionPaperListedError(parsed.status === "conflict"
      ? "curated_question_receipt_conflict"
      : "curated_question_receipt_unavailable");
  }
  const receipt = parsed.receipt;
  if (receipt.sourceRevision.state === "invalid") {
    throw new CuratedQuestionPaperListedError("curated_question_receipt_conflict");
  }
  if (!matchCuratedQuestionTask(receipt.recipeTask, recordValue).matched) {
    throw new CuratedQuestionPaperListedError("curated_question_task_mismatch");
  }
  const matched = matchCuratedQuestionReceiptRows(recordValue, receipt.rows);
  if (matched.matchedRowCount === 0 || matched.licensedRows.length === 0) {
    throw new CuratedQuestionPaperListedError("curated_question_materials_empty");
  }
  const listed = extractPaperListedMaterials(recordValue.paperId, matched.licensedRows);
  if (listed.length === 0) {
    throw new CuratedQuestionPaperListedError("curated_question_materials_empty");
  }
  const paperListedMaterials: QuestionPaperListedMaterial[] = listed.map(({name, versionStatus}) => ({
    name,
    versionStatus,
  }));
  const parserPartial = receipt.partial;
  const partial = parserPartial?.memberCountMismatch === true ||
    (parserPartial?.invalidRowCount ?? 0) > 0 ||
    matched.matchedRowCount < receipt.rows.length ||
    listed.length < matched.matchedRowCount;
  return {
    paperListedMaterials,
    ...(partial ? {partial: true as const} : {}),
  };
}

/** Direct bound read factory for main command paths; catalog is fixed at construction. */
export function createCuratedQuestionPaperListedRead(
  options: CuratedQuestionPaperListedProviderOptions = {},
): CuratedQuestionPaperListedRead {
  const binding = bindCatalog(options);
  return (selected, readOptions) => readBound(binding, selected, readOptions);
}

/** Runtime-66 primary shape: provider(selected{questionKey,questionVersion,title?}, {signal?}). */
export function createCuratedQuestionPaperListedProvider(
  options: CuratedQuestionPaperListedProviderOptions = {},
): CuratedQuestionPaperListedProvider {
  const read = createCuratedQuestionPaperListedRead(options);
  return (selected, readOptions) => read(selected, readOptions);
}

export {CuratedQuestionMembershipError};
