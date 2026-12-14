import { useLayoutEffect, useState } from "react";

export const DEFAULT_PLOT_MARGIN = 12;
export const DEFAULT_PLOT_MAX_EXTRA = 430;

export interface PlotHeightInput {
  renderedWidth: number;
  renderedHeight: number;
  viewWidth: number;
  baseHeight: number;
  margin?: number;
  maxExtra?: number;
}

export function computePlotExtraHeight({
  renderedWidth,
  renderedHeight,
  viewWidth,
  baseHeight,
  margin = DEFAULT_PLOT_MARGIN,
  maxExtra = DEFAULT_PLOT_MAX_EXTRA,
}: PlotHeightInput): number {
  if (
    !Number.isFinite(renderedWidth) ||
    !Number.isFinite(renderedHeight) ||
    !Number.isFinite(viewWidth) ||
    !Number.isFinite(baseHeight) ||
    renderedWidth <= 0 ||
    renderedHeight <= 0 ||
    viewWidth <= 0 ||
    baseHeight <= 0
  ) {
    return 0;
  }
  const scaledHeight = Math.floor((viewWidth * renderedHeight) / renderedWidth);
  return Math.max(0, Math.min(maxExtra, scaledHeight - baseHeight - margin));
}

export interface UsePlotHeightOptions {
  viewWidth: number;
  baseHeight: number;
  active?: boolean;
  margin?: number;
  maxExtra?: number;
}

/**
 * Adapts the vertical user-space span of an SVG plot when hosted inside a
 * canvas stage card (`.result-frame.in-stage`), keeping inline cards compact.
 */
export function usePlotHeight({
  viewWidth,
  baseHeight,
  active = true,
  margin = DEFAULT_PLOT_MARGIN,
  maxExtra = DEFAULT_PLOT_MAX_EXTRA,
}: UsePlotHeightOptions) {
  const [graph, attach] = useState<SVGSVGElement | null>(null);
  const [extra, setExtra] = useState(0);

  useLayoutEffect(() => {
    if (!active || !graph || !graph.closest(".result-frame.in-stage")) {
      setExtra(0);
      return;
    }
    const measure = () => {
      const { width, height } = graph.getBoundingClientRect();
      const next = computePlotExtraHeight({
        renderedWidth: width,
        renderedHeight: height,
        viewWidth,
        baseHeight,
        margin,
        maxExtra,
      });
      setExtra((prev) => (prev === next ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(graph);
    const container = graph.closest(".result-chart");
    if (container && container !== graph) observer.observe(container);
    return () => observer.disconnect();
  }, [active, graph, viewWidth, baseHeight, margin, maxExtra]);

  return { graph, attach, extra };
}
