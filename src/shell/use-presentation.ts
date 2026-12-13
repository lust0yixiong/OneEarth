import { useLayoutEffect } from "react";
import { useWorkspace } from "../domain/store";
import { composeSurface, type Reading } from "../domain/research-surface";
import type { SurfaceState } from "./context";

// Capture at send time, including a still-mounted view underneath a preview.
// Geometry and position come from the same state that lays out the shell.
export function usePresentation(shell: SurfaceState, docked: boolean) {
  const { state: s, registerPresentation } = useWorkspace();
  useLayoutEffect(
    () =>
      registerPresentation(() => {
        const vertical = shell.layout !== "canvas" && matchMedia("(max-width:900px)").matches;
        const paired = shell.paired && docked;
        const conversation = shell.layout !== "canvas" && !paired;
        const views: Reading[] = [];
        const add = (v: Reading) => views.push(v);
        const floating = docked && shell.layout !== "chat";
        const stage = !!shell.active && shell.layout !== "chat" && !floating;
        const geo: Reading = {
          kind: s.view === "earth" ? "GeoView" : "ResourceList",
          placement: paired || (!floating && !stage && shell.layout !== "chat") ? "canvas" : "background",
        };
        const companion: Reading = {
          kind: "Conversation",
          placement: conversation ? "inline" : "background",
        };
        const inspected: Reading | undefined = s.inspector
          ? {
              kind:
                "batch" in s.inspector
                  ? "ResourceList"
                  : "comparison" in s.inspector
                    ? "DataTable"
                    : "DatasetView",
              placement: floating && !s.evidence ? "canvas" : "background",
            }
          : undefined;
        const proof: Reading | undefined = s.evidence
          ? { kind: "EvidenceView", ...shell.reader.current, placement: floating ? "canvas" : "background" }
          : undefined;
        if (vertical) add(geo);
        if (proof) add(proof);
        if (inspected) add(inspected);
        if (!vertical) add(geo);
        add(companion);
        const order = (id: string) => shell.slots.items.indexOf(id);
        const readings = [...shell.readings]
          .reverse()
          .sort(([a], [b]) => (order(a) < 0 ? 2 : order(a)) - (order(b) < 0 ? 2 : order(b)));
        for (const [, read] of readings) {
          const view = read();
          if (view.placement === "canvas" ? !stage : !conversation) view.placement = "background";
          add(view);
        }
        return composeSurface(paired ? "dataset-map" : shell.layout, vertical, views);
      }),
    [shell, docked, s.view, s.inspector, s.evidence, registerPresentation],
  );
}
