// Spatial/reading references are presentation hints, never evidence or grants.
// No titles, links, drafts, client-provided numbers from tables or document text.
const kinds = [
  "Chart",
  "DataTable",
  "ResourceList",
  "DatasetView",
  "DocumentView",
  "WebView",
  "EvidenceView",
  "GeoView",
  "Conversation",
] as const;
export type ViewRef = {
  kind: (typeof kinds)[number];
  answerId?: string;
  table?: number;
  reference?: number;
  page?: number;
  form?: "compact" | "expanded" | "canvas";
  chartStyle?: "bar" | "line";
};
export type Reading = ViewRef & { placement: "inline" | "canvas" | "background" };
export type ResearchSurface = {
  layout: "chat" | "both" | "canvas" | "dataset-map";
  axis: "horizontal" | "vertical";
  views: Reading[];
  truncated?: true;
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const position = (n: unknown, start = 1) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= start && n <= 100000;
export function validReading(r: unknown): r is Reading {
  if (!r || typeof r !== "object" || Array.isArray(r)) return false;
  const v = r as Reading;
  return (
    Object.keys(v).every((k) =>
      ["kind", "answerId", "placement", "table", "reference", "page", "form", "chartStyle"].includes(k),
    ) &&
    kinds.includes(v.kind) &&
    ["inline", "canvas", "background"].includes(v.placement) &&
    (v.answerId === undefined || (typeof v.answerId === "string" && uuid.test(v.answerId))) &&
    (v.table === undefined ||
      (!!v.answerId && ["Chart", "DataTable"].includes(v.kind) && position(v.table))) &&
    (v.reference === undefined ||
      (!!v.answerId &&
        ["DatasetView", "DocumentView", "WebView", "EvidenceView"].includes(v.kind) &&
        position(v.reference))) &&
    (v.form === undefined || ["compact", "expanded", "canvas"].includes(v.form)) &&
    (v.chartStyle === undefined || (v.kind === "Chart" && ["bar", "line"].includes(v.chartStyle))) &&
    (v.page === undefined || (v.kind === "DocumentView" && position(v.page)))
  );
}
export function validResearchSurface(value: unknown): value is ResearchSurface {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as ResearchSurface;
  return (
    Object.keys(v).every((k) => ["layout", "axis", "views", "truncated"].includes(k)) &&
    ["chat", "both", "canvas", "dataset-map"].includes(v.layout) &&
    ["horizontal", "vertical"].includes(v.axis) &&
    (v.truncated === undefined || v.truncated === true) &&
    Array.isArray(v.views) &&
    v.views.length > 0 &&
    v.views.length <= 12 &&
    v.views.every(validReading) &&
    v.views.filter((item) => item.placement === "canvas").length <= 2
  );
}
export function composeSurface(
  layout: ResearchSurface["layout"],
  vertical: boolean,
  views: Reading[],
): ResearchSurface {
  const ordered = ["canvas", "inline", "background"].flatMap((placement) =>
    views.filter((v) => v.placement === placement && validReading(v)),
  );
  return {
    layout,
    axis: vertical ? "vertical" : "horizontal",
    views: ordered.slice(0, 12),
    ...(ordered.length > 12 ? { truncated: true as const } : {}),
  };
}
