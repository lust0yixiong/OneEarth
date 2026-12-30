import { parallelSearch, parallelTerms } from "./parallel-variables";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import { sameOriginRequest } from "../domain/same-origin-request";
import { readAccessPage } from "../domain/data-access-client";
import { validFitRequest, type FitRequest } from "../domain/spatial-fit";
import type { AccessSection } from "../domain/data-access";
import type { Filters } from "../domain/types";
import { highlightCatalogueKey, type HighlightReply, type HighlightTicket } from "./search-highlight";
import { ReadingRequestError } from "./request-intent";
import { discoveryText, materialSearchQuery } from "./discovery-query";

export async function workbenchJson(path: string, signal: AbortSignal) {
  const response = await sameOriginRequest(path, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
  if ([401, 403, 404].includes(response.status)) throw new ReadingRequestError("当前工作区无法读取此记录。", response.status);
  if (response.status === 409 || response.status === 410) throw new ReadingRequestError("资料已换版，请重新读取。", response.status);
  if (!response.ok) throw Error(`暂不可读取（HTTP ${response.status}）。`);
  return response.json();
}

export async function searchMaterials(text: string, section: AccessSection, filters: Filters, page: number, signal: AbortSignal, fetcher: typeof fetch = fetch, fit?: FitRequest) {
  const query = materialSearchQuery(text, section, filters, page);
  if (!query) throw Error("查找词须为 1 至 1000 个字符。");
  signal.throwIfAborted();
  if (fit !== undefined) {
    if (!validFitRequest(fit)) throw Error("请重新核对已采用的研究范围。");
    query.fit = fit;
  }
  const terms = parallelTerms(query.query);
  return terms.length ? parallelSearch(query, terms, signal, fetcher) : readAccessPage(query, signal, fetcher);
}

export async function searchMaterialHighlight(ticket: HighlightTicket, fetcher: typeof fetch = fetch): Promise<HighlightReply> {
  const { query } = ticket;
  if (hasAccount() || accountSignal.aborted) return { status: 403 };
  const validated = discoveryText(query.query);
  if (validated.state !== "ready" || validated.text !== query.query) return { status: 400 };
  ticket.signal.throwIfAborted();
  const signal = AbortSignal.any([ticket.signal, accountSignal, AbortSignal.timeout(10000)]);
  let status: number | undefined;
  try {
    const page = await readAccessPage({ ...query, highlight: ticket.request }, signal, async (path, options) => {
      const response = await fetcher(path, options);
      status = response.status;
      return response;
    });
    signal.throwIfAborted();
    if (hasAccount()) return { status: 403 };
    if (status !== 200) return { status: status ?? 503 };
    return { status, catalogueRevision: page.revision, catalogueKey: highlightCatalogueKey(page), highlight: page.highlight };
  } catch (error) {
    signal.throwIfAborted();
    if (status !== undefined && status >= 400) return { status };
    throw error;
  }
}

export function sourceHref(value: string | undefined) {
  if (!value) return;
  try { const url = new URL(value); if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href; }
  catch { /* Reader shows the source title when no public link is supplied. */ }
}
