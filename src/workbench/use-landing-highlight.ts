import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import type { AccessSection } from "../domain/data-access";
import type { Filters } from "../domain/types";
import type { CoverageHead } from "./coverage";
import type { MapViewport } from "./GeoView";
import { searchMaterialHighlight } from "./materials";
import { createSearchHighlight, searchVisibleHits, type HighlightScope } from "./search-highlight";
import { defaultDiscoveryPartition, discoveryListSection, discoveryText, materialSearchQuery } from "./discovery-query";
import { mapFrameKey } from "./intensity";
import { useRequestIntent, type RequestTicket } from "./request-intent";

export type LandingHighlight = Readonly<{ viewportKey: string; hits: ReadonlySet<string>; partial?: boolean }>;

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  document.addEventListener("visibilitychange", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
    document.removeEventListener("visibilitychange", callback);
  };
}

const isOnline = () => navigator.onLine && !document.hidden;

export function useLandingHighlight(enabled: boolean, query: string, filters: Filters, catalogueRevision: number | undefined, catalogueKey: string | undefined,
  coverage: CoverageHead | undefined, view: MapViewport | undefined, suggestions: RequestTicket | undefined, refreshHeads: () => void, section?: AccessSection) {
  const [result, setResult] = useState<{ ticket: RequestTicket; highlight?: LandingHighlight; error?: boolean }>();
  const refresh = useRef(refreshHeads);
  const model = useRef(createSearchHighlight());
  useEffect(() => { refresh.current = refreshHeads; }, [refreshHeads]);
  const expired = useRef<string | undefined>(undefined);
  const online = useSyncExternalStore(subscribeOnline, isOnline);
  const normalized = discoveryText(query);
  const text = enabled && online && !hasAccount() && normalized.state === "ready" ? normalized.text : "";
  const viewGrid = view?.grid;
  // The approved source projects study-centre cells at the original R2 precision.
  const viewportKey = viewGrid?.system === "h3" && viewGrid.n === 2 && view?.cells.length
    ? mapFrameKey(viewGrid.key, view.cells) : "";
  const queryIdentity = text ? JSON.stringify([text, filters, section]) : "";
  const intent = viewportKey ? queryIdentity : "";
  useEffect(() => { expired.current = undefined; }, [queryIdentity]);
  useEffect(() => { model.current.invalidate(); }, [queryIdentity, suggestions]);
  useEffect(() => { if (!viewportKey) model.current.invalidate(); }, [!!viewportKey]);
  const head = coverage?.doiHead;
  const coverageRevision = coverage?.revision;
  const scopeKey = suggestions && intent && coverage?.current && head && catalogueRevision !== undefined && catalogueKey && !accountSignal.aborted
    ? JSON.stringify([intent, viewportKey, catalogueRevision, catalogueKey, coverageRevision, head.generation, head.revision]) : "";

  const { ticket, live } = useRequestIntent(scopeKey, 0, suggestions);
  useEffect(() => {
    if (!ticket || live.current !== ticket || accountSignal.aborted || document.hidden || !head || !coverageRevision || !view || !viewGrid || catalogueRevision === undefined || !catalogueKey) return;
    const partition = section ? {kind:"selected" as const,section} : defaultDiscoveryPartition;
    const request = materialSearchQuery(text, discoveryListSection(partition), filters, 0);
    if (!request) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([accountSignal, controller.signal]);
    const cancel = () => { controller.abort(); model.current.invalidate(); };
    document.addEventListener("visibilitychange", cancel, { once: true });
    const clear = () => setResult(previous => previous?.ticket === ticket ? undefined : previous);
    signal.addEventListener("abort", clear, { once: true });
    const scope: HighlightScope = {
      surface: "discovery-landing", partition, subject: "anonymous", workspace: "public", purpose: "public-map", catalogueRevision, catalogueKey, head, coverageRevision,
      grid: { system: "h3", key: viewGrid.key, n: viewGrid.n }, cells: view.cells,
      query: request, allowPartial: true,
    };
    void searchVisibleHits(scope, signal, searchMaterialHighlight, model.current, expired.current === intent).then(value => {
      if (signal.aborted || live.current !== ticket) return;
      if (value.state === "ready") {
        expired.current = undefined;
        setResult({ ticket, highlight: { viewportKey, hits: new Set(value.hits), ...(value.partial && { partial: true }) } });
      } else if (value.state === "expired" && expired.current !== intent) {
        expired.current = intent;
        refresh.current();
      } else {
        setResult({ticket,error:true});
      }
    }).catch(() => {
      if (!signal.aborted && live.current === ticket) setResult({ ticket, error: true });
    });
    return () => {
      document.removeEventListener("visibilitychange", cancel);
      controller.abort();
      signal.removeEventListener("abort", clear);
    };
    // The ticket includes every query, viewport and publication identity.
    // Equal head/view objects from successive map paints must not restart a batch.
  }, [ticket, live]);

  const current=ticket && !accountSignal.aborted && result?.ticket === ticket ? result : undefined;
  return {highlight:current?.highlight,unavailable:!!current?.error};
}
