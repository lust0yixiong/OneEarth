export type ResearchObjectKind = keyof ObjectPayloads;
export type ObjectMode = "inline" | "compact" | "expanded" | "canvas";

export type ResearchObjectRef<K extends ResearchObjectKind = ResearchObjectKind> = Readonly<{
  kind: K;
  objectId: string;
  version: string;
}>;

export type ObjectOrigin = Readonly<{
  runId: string;
  turnId: string;
  citationNumber?: number;
}> | Readonly<{
  operationId: string;
  batchId: string;
  itemId: string;
}>;

export type ObjectIdentity = Readonly<{ ref: ResearchObjectRef; origin: ObjectOrigin }>;

/** The parent includes only capabilities verified against the original receipt. */
export type ObjectAction = Readonly<{
  id: string;
  label: string;
  kind: "source" | "related" | "copy" | "download" | "open" | "acquire" | "cite" | "plot" | "verify" | "map";
  target?: string;
}>;

export type ObjectContent<T> = Readonly<{ status: "ready"; payload: Readonly<T> }>
  | Readonly<{ status: "missing" | "denied" | "unknown" }>;

/** A view projection supplied by the parent. It is never read from the wire here. */
type ResearchObjects = {
  [P in ResearchObjectKind]: Readonly<{
    ref: ResearchObjectRef<P>;
    origin: ObjectOrigin;
    title: string;
    source?: string;
    content: ObjectContent<ObjectPayloads[P]>;
    actions?: readonly ObjectAction[];
  }>;
};
export type ResearchObject<K extends ResearchObjectKind = ResearchObjectKind> = ResearchObjects[K];

export type ChartPoint = Readonly<{ id: string; label: string; value: number | null }>;
export type ChartPayload = {
  points: readonly ChartPoint[];
  categorical?: boolean;
  valueLabel: string;
  unit?: string;
  mean?: number;
  summary?: string;
};

export type TableCell = string | number | null;
export type TableColumn = Readonly<{ id: string; label: string; unit?: string }>;
export type TableReference = Readonly<{ label: string; citationNumber?: number }>;
export type TableRow = Readonly<{
  id: string;
  number?: number;
  cells: Readonly<Record<string, TableCell>>;
  references?: readonly TableReference[];
}>;
export type DataTablePayload = {
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
  locatedRowId?: string;
  /** Numeric columns for which a minimum filter is meaningful in this view. */
  filterColumnIds?: readonly string[];
};

export type ResourceItem = Readonly<{
  id: string;
  title: string;
  type?: string;
  source?: string;
  summary?: string;
}>;
export type ResourceListPayload = { items: readonly ResourceItem[]; locatedItemId?: string };

export type ObjectField = Readonly<{ label: string; value: string }>;
export type ObjectSection = Readonly<{ id: string; title: string; text?: string; fields?: readonly ObjectField[] }>;
export type DatasetChapter = "overview" | "structure" | "sample" | "research";
export type DatasetPayload = {
  summary?: string;
  metadata?: readonly ObjectField[];
  access?: string;
  chapters?: Readonly<Partial<Record<DatasetChapter, readonly ObjectSection[]>>>;
};

export type EvidenceTab = "check" | "method" | "sources";
export type EvidenceSource = Readonly<{
  id: string;
  kind: "paper" | "web" | "other";
  title: string;
  citationNumber?: number;
  excerpt?: string;
}>;
export type EvidencePayload = {
  summary?: string;
  limitation?: string;
  tabs?: Readonly<Partial<Record<EvidenceTab, readonly ObjectSection[]>>>;
  sources?: readonly EvidenceSource[];
};

export type DocumentPage = Readonly<{
  number: number;
  /** Bytes for an already authorized page raster supplied by the parent. */
  raster?: Blob;
  excerpt?: string;
}>;
export type DocumentPayload = Readonly<{
  format: "pdf";
  pageCount?: number;
  initialPage?: number;
  pages: readonly DocumentPage[];
}> | Readonly<{ format: "markdown"; body: string }>;

export type WebPayload = { site?: string; summary?: string; sections?: readonly ObjectSection[]; limitation?: string };

export type ObjectPayloads = {
  chart: ChartPayload;
  table: DataTablePayload;
  resources: ResourceListPayload;
  dataset: DatasetPayload;
  evidence: EvidencePayload;
  document: DocumentPayload;
  web: WebPayload;
};

export type ChartState = Readonly<{
  kind: "chart";
  style?: "bar" | "line";
  labels?: boolean;
  meanLine?: boolean;
  pointId?: string;
}>;
export type DataTableState = Readonly<{
  kind: "table";
  sort?: Readonly<{ columnId: string; direction: "ascending" | "descending" }>;
  minimum?: Readonly<{ columnId: string; value?: number }>;
  rowIds?: readonly string[];
  columnIds?: readonly string[];
}>;
export type ResourceListState = Readonly<{
  kind: "resources";
  query?: string;
  type?: string;
  order?: "original" | "type";
  page?: number;
  itemIds?: readonly string[];
}>;
export type DatasetState = Readonly<{ kind: "dataset"; chapter?: DatasetChapter }>;
export type EvidenceState = Readonly<{ kind: "evidence"; tab?: EvidenceTab; sourceKind?: "paper" | "web" }>;
export type DocumentState = Readonly<{ kind: "document"; page?: number; zoom?: number; query?: string; source?: boolean }>;
export type WebState = Readonly<{ kind: "web"; sectionId?: string; showLimitation?: boolean }>;
export type ObjectViewState = ChartState | DataTableState | ResourceListState | DatasetState | EvidenceState | DocumentState | WebState;

export type ObjectSelection = Readonly<{
  pointId?: string;
  rowIds?: readonly string[];
  columnIds?: readonly string[];
  itemIds?: readonly string[];
  page?: number;
  sectionId?: string;
  quote?: string;
}>;

export type ObjectIntent =
  | { type: "open"; from: ObjectMode; mode: "expanded" | "canvas"; trigger: HTMLElement }
  | { type: "return"; from: "expanded" | "canvas" }
  | { type: "fullscreen"; active: boolean }
  | { type: "preview"; open: boolean; trigger: HTMLElement }
  | { type: "view-change"; view: ObjectViewState }
  | { type: "action"; actionId: string; target?: string; selection?: ObjectSelection };

export type ObjectEvent = ObjectIdentity & ObjectIntent;

export type ResearchObjectProps<K extends ResearchObjectKind = ResearchObjectKind> = {
  object: ResearchObject<K>;
  mode: ObjectMode;
  view?: ObjectViewState;
  fullscreen?: boolean;
  inline?: { label: string; open: boolean };
  onEvent?: (event: ObjectEvent) => void;
};

export type InlineProps = Pick<ResearchObjectProps, "object" | "view" | "onEvent"> & { label: string; open: boolean };

export function researchObjectKey({ ref, origin }: ObjectIdentity): string {
  return JSON.stringify([
    ref.kind, ref.objectId, ref.version,
    "runId" in origin
      ? ["turn", origin.runId, origin.turnId, origin.citationNumber ?? null]
      : ["batch", origin.operationId, origin.batchId, origin.itemId],
  ]);
}

export function isObjectKind<K extends ResearchObjectKind>(object: ResearchObject, kind: K): object is ResearchObject<K> {
  return object.ref.kind === kind;
}
