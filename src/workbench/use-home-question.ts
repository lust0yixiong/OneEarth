import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { questionInView, questionPriority } from "./home-question-visibility";
import type { MapCamera } from "./GeoView";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import type { CoverageHead } from "./coverage";
import { wait } from "./coverage";
import { searchMaterials } from "./materials";
import type { Filters } from "../domain/types";
import type { AccessPage, AccessRow } from "../domain/data-access";
import { highlightCatalogueKey } from "./search-highlight";
import { defaultDiscoveryPartition, discoveryListSection, discoveryText } from "./discovery-query";

import { rotatePublishedQuestions } from "./home-rotation";
import { resultForTicket, useRequestIntent, type RequestResult, type RequestTicket } from "./request-intent";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function reducedMotion() { return matchMedia(reducedMotionQuery).matches; }

function subscribeReducedMotion(update: () => void) {
  const media = matchMedia(reducedMotionQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export function useHomeQuestion(head: CoverageHead | undefined, visible: boolean, camera?: { current: MapCamera },
  onPool?: (questions: readonly PublishedHomeQuestion[]) => void) {
  const reduce = useSyncExternalStore(subscribeReducedMotion, reducedMotion, () => false);
  const paused = useRef(reduce);
  useEffect(() => { paused.current = reduce; }, [reduce]);
  const generation = head?.doiHead?.generation;
  const revision = head?.doiHead?.revision;
  const enabled = visible && !hasAccount() && !!head?.current;
  const ticket = useMemo(() => enabled && generation && revision ? { generation, revision } : undefined,
    [enabled, generation, revision]);
  const [current, setCurrent] = useState<{ ticket: NonNullable<typeof ticket>; question?: PublishedHomeQuestion }>();
  useEffect(() => {
    if (!ticket) { setCurrent(undefined); return; }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    let shown: PublishedHomeQuestion | undefined;
    const inView = (item: PublishedHomeQuestion) => questionInView(item, camera?.current);
    const canAdvance = () => !document.hidden &&
      !(paused.current && shown && inView(shown)) &&
      !document.querySelector("[data-geo-callout]:is(:focus,:hover), .oe-go-relation[data-hot=true], .oe-go-card[data-role=topic][data-placed=true]");
    void rotatePublishedQuestions({
      catalogue: ticket, signal, inView,
      onPool: items => { if (!signal.aborted) onPool?.(items); },
      priority: item => questionPriority(item, camera?.current),
      canAdvance,
      async pause(ms, signal) {
        // Count only visible, unengaged reading time. When a location rolls
        // behind the globe, look for a replacement before the next 7.5 s turn.
        while (ms > 0) {
          const step = Math.min(ms, 250);
          await wait(step, signal);
          if (!canAdvance()) continue;
          if (shown && !inView(shown)) return;
          if (!shown || document.querySelector('[data-geo-callout][data-placed="true"]')) ms -= step;
        }
      },
      publish: question => {
        if (signal.aborted) return;
        shown = question;
        setCurrent({ ticket, question });
      },
    });
    return () => controller.abort();
  }, [camera, ticket, onPool]);
  return !accountSignal.aborted && current?.ticket === ticket ? current?.question : undefined;
}

type HomeResults = { catalogues:AccessPage["catalogues"]; counts: AccessPage["counts"]; revision?: number; catalogueKey?: string; rows: AccessRow[] };

export function useHomeSuggestions(query: string, filters: Filters, enabled: boolean, editRevision: string, authority: string) {
  const normalized = discoveryText(query);
  const account = hasAccount();
  const text = enabled && normalized.state === "ready" ? normalized.text : "";
  const key = text ? JSON.stringify([text, filters, editRevision, authority, account]) : "";
  const [result, setResult] = useState<RequestResult<HomeResults>>();
  const [retry, setRetry] = useState(0);
  const { ticket, live } = useRequestIntent(key, retry);
  const rows = useRef(result);
  useLayoutEffect(() => {
    if (!ticket || accountSignal.aborted) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    const current = () => !signal.aborted && !document.hidden && live.current === ticket && hasAccount() === account;
    const visibilityChanged = () => {
      controller.abort();
      live.current = undefined;
      rows.current = undefined;
      setResult(undefined);
      setRetry(value => value + 1);
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    if (current()) {
      // The first callback precedes paint. The next frame allows one visible rendering opportunity.
      const visibleFrame = new Promise<void>((resolve, reject) => {
        let frame = requestAnimationFrame(() => {
          if (!current()) { controller.abort(); return; }
          frame = requestAnimationFrame(() => {
            signal.removeEventListener("abort", cancel);
            resolve();
          });
        });
        function cancel() { cancelAnimationFrame(frame); reject(signal.reason); }
        signal.addEventListener("abort", cancel, { once: true });
      });
      void Promise.all([wait(200, signal), visibleFrame]).then(async () => {
        if (!current()) return;
        const page = await searchMaterials(text, discoveryListSection(defaultDiscoveryPartition), filters, 0, signal);
        if (current()) setResult({ ticket, state: "ready", data: {
          catalogues:page.catalogues, counts: page.counts, revision: page.revision, catalogueKey: highlightCatalogueKey(page), rows: page.rows.slice(0, 5),
        } });
      }).catch(() => { if (current()) setResult({ ticket, state: "error", error: "unavailable" }); });
    }
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      controller.abort();
    };
  }, [ticket, live, text, filters, account]);
  useLayoutEffect(() => { rows.current = result; }, [result]);
  const accepted = !accountSignal.aborted ? resultForTicket(ticket, result) : undefined;
  const current = accepted?.state === "ready" ? accepted.data : undefined;
  return { catalogues:current?.catalogues, counts:current?.counts, error:accepted?.state === "error", ticket: current ? ticket : undefined, rows: current?.rows ?? [], revision: current?.revision, catalogueKey: current?.catalogueKey,
    pick(expected: RequestTicket | undefined, index: number) {
      if (!expected || expected !== live.current || accountSignal.aborted) return;
      const value = resultForTicket(expected, rows.current);
      return value?.state === "ready" ? value.data.rows[index]?.asset : undefined;
    },
    refresh: () => { live.current = undefined; rows.current = undefined; setResult(undefined); setRetry(value => value + 1); } };
}
