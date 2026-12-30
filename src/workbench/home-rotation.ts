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

export async function rotatePublishedQuestions({ catalogue, signal, pause, canAdvance, publish, inView = () => true, priority, onPool, fetcher = fetch }: {
  catalogue: HomeCatalogue;
  signal: AbortSignal;
  pause: (ms: number, signal: AbortSignal) => Promise<void>;
  canAdvance: () => boolean;
  /** Restrict rotation to already-published material on the visible hemisphere. */
  inView?: (question: PublishedHomeQuestion) => boolean;
  priority?: (question: PublishedHomeQuestion) => number;
  /** A partial, immutable list of already validated spatial entries, never a cell inventory. */
  onPool?: (questions: readonly PublishedHomeQuestion[]) => void;
  publish: (question?: PublishedHomeQuestion) => void;
  fetcher?: typeof fetch;
}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const seenCursors = new Set<string>();
    const seenQuestions = new Set<string>();
    const anchored: PublishedHomeQuestion[] = [];
    let index = -1;
    const presented = new Set<number>();
    function nextVisible() {
      let best = -1, score = -Infinity;
      for (let i = 0; i < anchored.length; i++) {
        if (i === index || presented.has(i) || !inView(anchored[i])) continue;
        const rank = priority?.(anchored[i]) ?? 0;
        if (rank > score) { score = rank; best = i; }
      }
      return best;
    }
    try {
      const initial = parseChatHomeConfig(await read("/api/settings/chat-home", signal, fetcher)).rotation;
      if (!initial?.items.length) { onPool?.([]); publish(); return; }
      const first = initial;
      function collect(page: QuestionRotationPage, initial: QuestionRotationPage) {
        if (page.revision !== initial.revision || page.total !== initial.total) throw new RotationChanged();
        const previous = anchored.length;
        for (const item of page.items) {
          if (!sameHomeCatalogue(item, catalogue) || seenQuestions.has(item.questionKey)) throw Error("首页问题不属于同一发布版。");
          seenQuestions.add(item.questionKey);
          if (item.anchors?.length) anchored.push(item);
        }
        if (seenQuestions.size > page.total || (seenQuestions.size === page.total) !== (page.nextCursor === null) ||
            (page.nextCursor && seenCursors.has(page.nextCursor))) throw Error("首页问题分页不完整。");
        if (page === initial || previous !== anchored.length) onPool?.(anchored.slice());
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
      // Read a small, bounded window while the globe opens. A signed page
      // can contain no spatial entries at all. Never select a rear-facing fallback.
      for (let reads = 0; page.nextCursor && reads < 7; reads++) {
        if (nextVisible() >= 0 && (!priority || reads >= 3)) break;
        await advancePage(page.nextCursor);
      }
      signal.throwIfAborted();
      index = nextVisible();
      if (index >= 0) presented.add(index);
      publish(anchored[index]);

      while (!signal.aborted && (anchored.length > 1 || page.nextCursor || (index < 0 && anchored.length))) {
        await pause(index < 0 ? 1500 : 7500, signal);
        signal.throwIfAborted();
        if (!canAdvance()) continue;
        // Collect a modest reserve before the next turn. Scrolling or
        // spinning the camera never creates a request per animation frame.
        for (let reads = 0; reads < 3 && page.nextCursor && nextVisible() < 0; reads++) {
          await advancePage(page.nextCursor);
          signal.throwIfAborted();
          if (!canAdvance()) break;
        }
        if (!canAdvance()) continue;
        let next = nextVisible();
        if (next < 0) {
          presented.clear();
          next = nextVisible();
        }
        if (next < 0) {
          // A sparse area may have no matching locations. Return to the
          // slower empty-state retry, even when an old label rolled out.
          if (index >= 0 && !inView(anchored[index])) {
            index = -1;
            publish();
          }
          continue;
        }
        index = next;
        presented.add(index);
        publish(anchored[index]);
      }
      return;
    } catch (error) {
      if (signal.aborted) return;
      onPool?.([]);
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
