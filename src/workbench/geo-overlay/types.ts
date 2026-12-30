export type GeoPoint = Readonly<{ x: number; y: number }>;
export type GeoSize = Readonly<{ width: number; height: number }>;
export type GeoRect = GeoPoint & GeoSize;
/** Coordinates throughout are CSS pixels from the map container's top left. */
export type GeoProjection = Readonly<{ point: GeoPoint; visible: boolean }>;

export type GeoCardContent = Readonly<{
  title: string;
  coordinate?: string;
  rows?: readonly string[];
  note?: string;
  hint?: string;
}>;

export type GeoCallout = Readonly<{
  id: string;
  title: string;
  anchor: GeoProjection;
  nodes?: readonly (GeoProjection & { kind?: "coverage" | "point" })[];
  detail?: GeoCardContent;
}>;

export type GeoEndpoint = Readonly<{
  id: string;
  side: "A" | "B";
  cellKey: string;
  label: string;
  projection: GeoProjection;
}>;

/** Supply only independently authorized relationships and front-visible path runs.
 * Split runs wherever the engine projects a discontinuity or crosses the back of the globe.
 */
export type GeoRelation = Readonly<{
  id: string;
  role: "shared-doi" | "topic";
  label: string;
  segments: readonly (readonly GeoPoint[])[];
  /** Real relation endpoints, when available. Clipped path ends are not endpoint markers. */
  nodes?: readonly GeoProjection[];
  detail?: GeoCardContent;
}>;

export type GeoFloatCard = Readonly<{
  anchor: GeoProjection;
  content: GeoCardContent;
  role?: GeoRelation["role"] | "grid";
}>;

export type GeoEndpointActivation = { kind: "endpoint"; id: string; side: GeoEndpoint["side"] };
export type GeoOverlayActivation =
  | { kind: "callout"; id: string }
  | GeoEndpointActivation
  | { kind: "relation"; id: string };

export type GeoOverlayHit = GeoOverlayActivation | { kind: "endpoints"; endpoints: readonly GeoEndpointActivation[] };

export type GeoOverlayFrame = Readonly<{
  size: GeoSize;
  occluders?: readonly GeoRect[];
  /** A translucent pane can reveal a pin but intercept clicks on its label. */
  labelExclusions?: readonly GeoRect[];
  callout?: GeoCallout;
  /** Visual links to the question label. They never represent additional materials. */
  leaders?: { id: string; lines: readonly (readonly [GeoPoint,GeoPoint])[] };
  endpoints?: readonly GeoEndpoint[];
  relations?: readonly GeoRelation[];
}>;

export type GeoOverlayProps = GeoOverlayFrame & Readonly<{
  card?: GeoFloatCard;
  /** Result of the host's pointer hit, updated or cleared with each projection frame. */
  relationHover?: Readonly<{ id: string; point: GeoPoint }>;
  selectedEndpointId?: string;
  /** Optional already-authorized text for the combined A/B capsule. */
  sameCellLabel?: string;
  onActivate: (event: GeoOverlayActivation) => void;
  onLeadersChange?: (value: GeoOverlayFrame["leaders"]) => void;
  onCalloutEngagedChange?: (engaged: boolean) => void;
}>;

export type GeoMapOperation = "maximize" | "toggle-grid" | "reset" | "zoom-in" | "zoom-out";
