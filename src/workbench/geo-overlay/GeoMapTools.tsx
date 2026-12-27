import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Crosshair, Grid3x3, Layers } from "lucide-react";
import type { GeoMapOperation } from "./types";
import "./geo-overlay.css";

export type GeoMapToolsProps = Readonly<{
  maximized: boolean;
  gridVisible: boolean;
  canZoomIn?: boolean;
  canZoomOut?: boolean;
  canMaximize?: boolean;
  canToggleGrid?: boolean;
  canReset?: boolean;
  onOperation: (operation: GeoMapOperation) => void;
  onShowLayers?: () => void;
  onPickCenter?: () => void;
  onToolsChange?: () => void;
  ref?: Ref<HTMLDivElement>;
}>;

const iconPaths = {
  maximize: "M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6",
  restore: "M14 5v5h5M20 4l-6 6M10 19v-5H5M4 20l6-6",
  grid: "M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5",
  reset: "M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v5m0 10v5M2 12h5m10 0h5",
  plus: "M4 12h16M12 4v16",
  minus: "M4 12h16",
};

/** Five persistent view actions. Layer operations share the layers disclosure;
 * it is positioned inside the map so a modal or compact layout can hide it. */
export function GeoMapTools({
  maximized, gridVisible, canZoomIn = true, canZoomOut = true, canMaximize = true,
  canToggleGrid = true, canReset = true, onOperation, onShowLayers, onPickCenter, onToolsChange, ref,
}: GeoMapToolsProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const gridLabel = gridVisible ? "隐藏网格分布" : "显示网格分布";
  const layerOptions = !!(onShowLayers || onPickCenter);
  const controls: readonly {
    operation: GeoMapOperation; label: string; icon: string; enabled: boolean; pressed?: boolean;
  }[] = [
    { operation: "maximize", label: maximized ? "恢复工作台" : "最大化地图",
      icon: maximized ? iconPaths.restore : iconPaths.maximize, enabled: canMaximize, pressed: maximized },
    { operation: "toggle-grid", label: layerOptions ? "图层与取格" : gridLabel,
      icon: iconPaths.grid, enabled: layerOptions || canToggleGrid, pressed: layerOptions ? undefined : gridVisible },
    { operation: "reset", label: "恢复研究视野", icon: iconPaths.reset, enabled: canReset },
    { operation: "zoom-in", label: "放大地图", icon: iconPaths.plus, enabled: canZoomIn },
    { operation: "zoom-out", label: "缩小地图", icon: iconPaths.minus, enabled: canZoomOut },
  ];
  const notify = useRef(onToolsChange);
  useLayoutEffect(() => { notify.current = onToolsChange; });
  useLayoutEffect(() => {
    notify.current?.();
    if (open) panel.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const node = event.target;
      if (node instanceof Node && !panel.current?.contains(node) && !trigger.current?.contains(node)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function dismiss() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return <>
    <div className="oe-go-tools" data-oe-geo-tools="" role="group" aria-label="研究地图工具" ref={ref}>
      {controls.map(({ operation, label, icon, enabled, pressed }) => {
        const layers = layerOptions && operation === "toggle-grid";
        return <button type="button" key={operation} title={label} aria-label={label} aria-pressed={pressed}
          ref={layers ? trigger : undefined} aria-expanded={layers ? open : undefined}
          aria-controls={layers ? panelId : undefined} data-grid-on={layers && gridVisible || undefined} disabled={!enabled}
          onKeyDown={event => {
            if (layers && event.key === "Escape" && open) {
              event.stopPropagation(); event.preventDefault(); dismiss();
            }
          }}
          onClick={event => {
            event.stopPropagation();
            if (layers) setOpen(value => !value);
            else { setOpen(false); onOperation(operation); }
          }}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
        </button>;
      })}
    </div>
    {layerOptions && <div id={panelId} ref={panel} hidden={!open} role="group" aria-label="地图取数"
      data-map-occluder className="oe-go-layer-options" onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation(); event.preventDefault(); dismiss();
        }
      }}>
      <button type="button" disabled={!canToggleGrid} aria-pressed={gridVisible} onClick={() => {
        onOperation("toggle-grid"); dismiss();
      }}><Grid3x3 aria-hidden="true" size={17} />{gridLabel}</button>
      {onShowLayers && <button type="button" onClick={() => { dismiss(); onShowLayers(); }}>
        <Layers aria-hidden="true" size={17} />图层</button>}
      {onPickCenter && <button type="button" onClick={() => { dismiss(); onPickCenter(); }}>
        <Crosshair aria-hidden="true" size={17} />查看中心网格</button>}
    </div>}
  </>;
}
