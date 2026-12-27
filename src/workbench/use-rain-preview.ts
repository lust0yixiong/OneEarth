import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { accountSignal } from "../domain/account-runtime";
import { wait } from "./coverage";
import { readRainFrame, verifyLayer, type LayerPreview } from "./layers";
import { activeRainScope, currentRainFrame, rainPlan, type RainFrame, type RainViewport } from "./rain-preview";

export function useRainPreview(preview: LayerPreview | undefined, view: RainViewport | undefined, onInvalid: () => void) {
  const layer = preview?.layer;
  const scope = layer?.displayScope;
  const month = preview?.day.slice(0, 7) ?? "";
  const plan = scope && view && activeRainScope(scope, month) ? rainPlan(scope, view) : undefined;
  const key = plan && scope ? JSON.stringify([scope.revision, scope.expiresAt, month, plan.level, plan.ids]) : "";
  const ticket = useMemo(() => key && plan && layer && preview ? { plan, layer, month, preview } : undefined, [key, preview]);
  const current = useRef(ticket);
  const selected = useRef(preview);
  useLayoutEffect(() => { current.current = ticket; selected.current = preview; }, [ticket, preview]);
  const [reading, setReading] = useState<{ ticket: NonNullable<typeof ticket>; frame: RainFrame }>();

  useEffect(() => {
    setReading(undefined);
    if (!ticket) return;
    const local = new AbortController();
    const signal = AbortSignal.any([local.signal, accountSignal]);
    void wait(120, signal).then(() => readRainFrame(ticket.layer, ticket.month, ticket.plan, signal)).then(frame => {
      if (!signal.aborted && current.current === ticket) setReading({ ticket, frame });
    }).catch(() => { if (!signal.aborted && current.current === ticket) onInvalid(); });
    return () => local.abort();
  }, [ticket, onInvalid]);

  useEffect(() => {
    if (!scope || !layer || !preview) return;
    const local = new AbortController();
    const signal = AbortSignal.any([local.signal, accountSignal]);
    const reject = () => { if (!signal.aborted && selected.current === preview) onInvalid(); };
    const expires = setTimeout(reject, Math.max(0, Date.parse(scope.expiresAt) - Date.now()));
    const recheck = () => { void verifyLayer(layer, signal).catch(reject); };
    const poll = setInterval(recheck, 15000);
    const visible = () => { if (!document.hidden) recheck(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("offline", reject);
    return () => {
      local.abort(); clearTimeout(expires); clearInterval(poll);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("offline", reject);
    };
  }, [layer, scope, preview, onInvalid]);

  return { frame: currentRainFrame(reading, ticket, scope, month, !accountSignal.aborted),
    pending: !!ticket && reading?.ticket !== ticket };
}
