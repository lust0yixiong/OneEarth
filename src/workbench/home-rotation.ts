import { parseChatHomeConfig, parseQuestionRotation, type PublishedHomeQuestion, type QuestionRotationPage } from "../domain/chat-home";
import { sameOriginRequest } from "../domain/same-origin-request";
import { parsePublishedMaterials, type PublishedMaterials } from "../shell/published-question-materials";

export type HomeCatalogue = NonNullable<PublishedHomeQuestion["catalogue"]>;
class RotationChanged extends Error {}

async function read(path: string, signal: AbortSignal, fetcher: typeof fetch) {
  signal.throwIfAborted();
  const response = await sameOriginRequest(path, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) }, fetcher);
  if (response.status === 409) throw new RotationChanged();
  if (!response.ok) throw Error("首页问题暂不可核对。");
  const value: unknown = await response.json();
  signal.throwIfAborted();
  return value;
}

export function sameHomeCatalogue(item: PublishedHomeQuestion, catalogue: HomeCatalogue) {
  return item.catalogue?.generation === catalogue.generation && item.catalogue.revision === catalogue.revision;
}

export async function rotatePublishedQuestions({ catalogue, signal, pause, canAdvance, publish, inView = () => true, fetcher = fetch }: {
  catalogue: HomeCatalogue;
  signal: AbortSignal;
  pause: (ms: number, signal: AbortSignal) => Promise<void>;
  canAdvance: () => boolean;
  /** Restrict rotation to already-published material on the visible hemisphere. */
  inView?: (question: PublishedHomeQuestion) => boolean;
  publish: (question?: PublishedHomeQuestion) => void;
  fetcher?: typeof fetch;
}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const seenCursors = new Set<string>();
    const seenQuestions = new Set<string>();
    const anchored: PublishedHomeQuestion[] = [];
    let index = 0;
    try {
      const initial = parseChatHomeConfig(await read("/api/settings/chat-home", signal, fetcher)).rotation;
      if (!initial?.items.length) { publish(); return; }
      const first = initial;
      function collect(page: QuestionRotationPage, initial: QuestionRotationPage) {
        if (page.revision !== initial.revision || page.total !== initial.total) throw new RotationChanged();
        for (const item of page.items) {
          if (!sameHomeCatalogue(item, catalogue) || seenQuestions.has(item.questionKey)) throw Error("首页问题不属于同一发布版。");
          seenQuestions.add(item.questionKey);
          if (item.anchors?.length) anchored.push(item);
        }
        if (seenQuestions.size > page.total || (seenQuestions.size === page.total) !== (page.nextCursor === null) ||
            (page.nextCursor && seenCursors.has(page.nextCursor))) throw Error("首页问题分页不完整。");
      }
      let page = first;
      collect(page, first);
      async function advancePage(cursor: string) {
        seenCursors.add(cursor);
        const next = parseQuestionRotation(await read("/api/chat-home/rotation?" + new URLSearchParams({ cursor }), signal, fetcher));
        if (!next) throw Error("首页问题分页无效。");
        collect(next, first);
        page = next;
      }
      // Avoid a blank opening (including reduced-motion mode) when the first
      // authorised question is behind the globe. Limit extra startup reads.
      index = anchored.findIndex(inView);
      for (let reads = 0; index < 0 && page.nextCursor && reads < 3; reads++) {
        await advancePage(page.nextCursor);
        index = anchored.findIndex(inView);
      }
      signal.throwIfAborted();
      if (index < 0 && anchored.length) index = 0;
      publish(anchored[index]);

      while (!signal.aborted && (anchored.length > 1 || page.nextCursor)) {
        await pause(7500, signal);
        signal.throwIfAborted();
        if (!canAdvance()) continue;
        const nextInView = () => anchored.findIndex((item, i) => i > index && inView(item));
        if (nextInView() < 0 && page.nextCursor) await advancePage(page.nextCursor);
        signal.throwIfAborted();
        if (!canAdvance()) continue;
        let next = nextInView();
        if (next < 0) next = anchored.findIndex(inView);
        if (next < 0 || next === index) continue;
        index = next;
        publish(anchored[index]);
      }
      return;
    } catch (error) {
      if (signal.aborted) return;
      publish();
      if (!(error instanceof RotationChanged) || attempt > 0) return;
    }
  }
}

export async function readPublicHomeMaterials(question: PublishedHomeQuestion, signal: AbortSignal, fetcher = fetch): Promise<PublishedMaterials> {
  if (question.source.revision !== null || !question.catalogue) return { kind: "unavailable" };
  const path = "/api/chat-home/questions/" + encodeURIComponent(question.questionKey) + "/materials?" +
    new URLSearchParams({ questionVersion: question.questionVersion });
  const response = await sameOriginRequest(path, { cache: "no-store", credentials: "same-origin", signal }, fetcher);
  if (response.status === 404) return { kind: "missing" };
  if (response.status === 409) return { kind: "expired" };
  if (!response.ok) return { kind: "unavailable" };
  const value = await response.json();
  signal.throwIfAborted();
  if (!value || value.complete !== false || !Array.isArray(value.members) || value.members.length !== 0 ||
      value.counts?.materials !== null || value.counts.locatedMaterials !== null || value.counts.cells !== null ||
      !Array.isArray(value.paperListedMaterials) || value.paperListedMaterials.some((item: unknown) =>
        !item || typeof item !== "object" || Object.keys(item).length !== 2 ||
        !("name" in item) || typeof item.name !== "string" || !item.name.trim() ||
        !("versionStatus" in item) || item.versionStatus !== "unverified")) return { kind: "unavailable" };
  return parsePublishedMaterials(value, question);
}
