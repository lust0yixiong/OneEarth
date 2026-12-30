import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  endpointActivation, groupGeoEndpoints, placeEndpointLabel, placeGeoCallout, placeGeoFloatCard,
  pointVisible, validRect, visibleGeoRelations, type GeoPlacement, type VisibleGeoRelation,
} from "./geometry";
import type { GeoFloatCard, GeoOverlayProps, GeoRect, GeoSize } from "./types";
import "./geo-overlay.css";

function useMeasuredBoxes(structure: string) {
  const root = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<ReadonlyMap<string, GeoSize>>(() => new Map());
  useLayoutEffect(() => {
    const elements = [...(root.current?.querySelectorAll<HTMLElement>("[data-geo-measure]") ?? [])];
    function measure() {
      const next = new Map(elements.map(element => [element.dataset.geoMeasure!, {
        width: element.offsetWidth, height: element.offsetHeight,
      }]));
      setBoxes(previous => previous.size === next.size && [...next].every(([key, value]) => {
        const old = previous.get(key);
        return old?.width === value.width && old.height === value.height;
      }) ? previous : next);
    }
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of elements) observer.observe(element, { box: "border-box" });
    return () => observer.disconnect();
  }, [structure]);
  return { root, boxes };
}

function placementStyle(placement: GeoPlacement | undefined) {
  return placement ? { left: placement.x, top: placement.y } : undefined;
}

function relationPath({ runs }: VisibleGeoRelation) {
  return runs.map(run => run.map(({ x, y }, index) => `${index ? "L" : "M"}${x},${y}`).join(" ")).join(" ");
}

export function GeoOverlay({
  size, occluders, labelExclusions, callout, endpoints, relations, card, relationHover,
  selectedEndpointId, sameCellLabel, onActivate, onLeadersChange, onCalloutEngagedChange,
}: GeoOverlayProps) {
  const cardId = useId();
  const maskId = useId();
  const [hoveredCallout, setHoveredCallout] = useState<string>();
  const [focusedCallout, setFocusedCallout] = useState<string>();
  const [focusedRelation, setFocusedRelation] = useState<string>();
  const [dismissedPreview, setDismissedPreview] = useState<string>();
  const visibleRelations = useMemo(() => visibleGeoRelations(size, relations, occluders), [size, relations, occluders]);
  const groups = useMemo(() => groupGeoEndpoints(endpoints ?? [], size, occluders), [size, endpoints, occluders]);
  const notifyEngagement = useRef(onCalloutEngagedChange);
  const reportedEngagement = useRef(false);

  const hoverRelationId = relationHover && pointVisible(size, relationHover.point, occluders) ? relationHover.id : undefined;
  const requestedRelation = visibleRelations.find(({ relation }) => relation.id === (focusedRelation ?? hoverRelationId));
  const groupContents = groups.map(group => [group.key, group.endpoints.map(endpoint => endpoint.label)]);
  // Remeasure text changes synchronously. Projection updates alone do not read DOM layout.
  const calloutEngaged = !!callout && (hoveredCallout === callout.id || focusedCallout === callout.id);
  const calloutCard = calloutEngaged && callout?.detail && dismissedPreview !== "callout"
    ? { content: callout.detail, role: "topic" as const, anchor: callout.anchor } : undefined;
  const relationCard: GeoFloatCard | undefined = requestedRelation?.relation.detail && dismissedPreview !== `relation:${requestedRelation.relation.id}`
    ? {
        content: requestedRelation.relation.detail, role: requestedRelation.relation.role,
        anchor: { visible: true, point: focusedRelation ? requestedRelation.anchor : relationHover?.point ?? requestedRelation.anchor },
      } : undefined;
  const detail = calloutCard ?? relationCard ?? card;
  const { root, boxes } = useMeasuredBoxes(JSON.stringify([callout?.title, groupContents, sameCellLabel, detail?.content, detail?.role]));

  const calloutSize = boxes.get("callout");
  const previous = useRef<{ id:string; direction:GeoPlacement["direction"] } | undefined>(undefined);
  const gold = visibleRelations.filter(item => item.relation.role === "topic");
  // Position the label near an outside branch of a dense network, so
  // central branches remain unobstructed while the geography rotates.
  const first = (gold.length>4 ? gold.reduce((best,item)=>{
    const distance=(r:typeof item)=>{
      const line=r.runs[0],mid=line[Math.floor(line.length/2)];
      return Math.hypot(mid.x-size.width/2,mid.y-size.height/2);
    };
    return distance(item)>distance(best)?item:best;
  }) : gold[0])?.runs[0];
  const anchor = first?.length ? {visible:true,point:first[Math.floor(first.length / 2)]} : callout?.anchor;
  const calloutPlacement = callout && calloutSize && anchor && placeGeoCallout({
    size, box: calloutSize, anchor, occluders, nodes: callout.nodes,
    paths:visibleRelations.flatMap(item => item.runs.flat()),
    previous:previous.current?.id === callout.id ? previous.current.direction : undefined,
  });
  const showCallout = !!calloutPlacement;
  const occupied: GeoRect[] = [...(occluders ?? []), ...(labelExclusions ?? [])];
  if (calloutPlacement) occupied.push(calloutPlacement);

  const annotations = groups.map(group => {
    const box = boxes.get(group.key);
    const placement = box && placeEndpointLabel({
      size, box, anchor: { point: group.point, visible: true }, occluders: occupied,
    });
    if (placement) occupied.push(placement);
    return { ...group, placement };
  });

  const cardSize = boxes.get("card");
  const detailPlacement = detail && cardSize && (!calloutCard || calloutPlacement) && placeGeoFloatCard({
    size, box: cardSize, anchor: detail.anchor, role: detail.role, occluders: occupied,
    calloutBox: calloutCard ? calloutPlacement : undefined,
  });
  const detailVisible = !!detailPlacement;
  const engaged = showCallout && calloutEngaged;

  useLayoutEffect(() => {
    notifyEngagement.current = onCalloutEngagedChange;
    if (engaged !== reportedEngagement.current) {
      reportedEngagement.current = engaged;
      onCalloutEngagedChange?.(engaged);
    }
    if (!showCallout) {
      setHoveredCallout(undefined);
      setFocusedCallout(undefined);
    }
    if (focusedRelation && !visibleRelations.some(({ relation }) => relation.id === focusedRelation)) {
      setFocusedRelation(undefined);
    }
  }, [engaged, showCallout, focusedRelation, visibleRelations, onCalloutEngagedChange]);

  useEffect(() => () => {
    if (reportedEngagement.current) notifyEngagement.current?.(false);
  }, []);

  const topicNodes = callout?.nodes?.filter(node => node.visible && pointVisible(size, node.point, occluders)) ?? [];
  // A label may point to several locations of a single source. Those
  // leaders activate only the question and never enter the DOI relation set.
  const targets = !callout || gold.length ? []
    : topicNodes.filter(({ point }, i) => topicNodes.slice(0, i).every(({ point: other }) =>
      Math.hypot(other.x - point.x, other.y - point.y) >= 12)).slice(0, 5);
  const leaders = !callout || !calloutPlacement ? undefined : {
    id: callout.id,
    lines:targets.map(({point}) => [point, {
      x: Math.max(calloutPlacement.x + 14, Math.min(point.x, calloutPlacement.x + calloutPlacement.width - 14)),
      y: Math.max(calloutPlacement.y + 2, Math.min(point.y, calloutPlacement.y + calloutPlacement.height - 2)),
    }] as const),
  };
  useLayoutEffect(() => {
    previous.current = callout && calloutPlacement ? {id:callout.id,direction:calloutPlacement.direction} : undefined;
    onLeadersChange?.(leaders);
  });
  const drawingOccluders = occluders?.filter(validRect) ?? [];
  const drawRelation = (item: VisibleGeoRelation) => {
    const { relation } = item;
    const d = relationPath(item);
    const hot = relation.id === requestedRelation?.relation.id ||
      ((engaged || card?.role === "topic") && relation.role === "topic");
    return <g className="oe-go-relation" key={relation.id} data-role={relation.role} data-hot={hot}>
      <path className="oe-go-relation-glow" d={d} aria-hidden="true" />
      <path className="oe-go-relation-line" d={d} role="button" tabIndex={0} aria-label={relation.label}
        aria-describedby={detailVisible && detail === relationCard && focusedRelation === relation.id ? cardId : undefined}
        onFocus={() => { setFocusedRelation(relation.id); setDismissedPreview(undefined); }}
        onBlur={() => { setFocusedRelation(undefined); setDismissedPreview(undefined); }}
        onKeyDown={event => {
          if (event.key === "Escape" && detailVisible && detail === relationCard) {
            event.stopPropagation();
            setDismissedPreview(`relation:${relation.id}`);
          }
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Enter" && !event.repeat) onActivate({ kind: "relation", id: relation.id });
          }
        }}
        onKeyUp={event => {
          if (event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onActivate({ kind: "relation", id: relation.id });
        }}
        onClick={() => onActivate({ kind: "relation", id: relation.id })} />
      {relation.nodes?.filter(node => node.visible && pointVisible(size, node.point, occluders))
        .map(({ point }, index) => <circle className="oe-go-relation-dot" key={index} cx={point.x} cy={point.y}
          r={hot ? 4 : 2.6} aria-hidden="true" />)}
    </g>;
  };

  return <div className="oe-go-overlay" data-oe-geo-overlay ref={root}>
    <svg className="oe-go-drawing" width="100%" height="100%">
      {!!drawingOccluders.length && <defs>
        <mask id={maskId} x="0" y="0" width="100%" height="100%" maskUnits="userSpaceOnUse">
          <rect width="100%" height="100%" fill="white" />
          {drawingOccluders.map(({ x, y, width, height }, index) =>
            <rect x={x} y={y} width={width} height={height} fill="black" key={index} />)}
        </mask>
      </defs>}
      <g mask={drawingOccluders.length ? `url(#${maskId})` : undefined}>
        {visibleRelations.filter(({ relation }) => relation.role === "shared-doi").map(drawRelation)}
        {annotations.map(({ key, point, endpoints: members, placement }) => {
          const joined = members.length > 1;
          const selected = members.some(endpoint => endpoint.id === selectedEndpointId);
          const x = placement && placement.x + placement.width / 2;
          const y = placement && placement.y + placement.height / 2;
          return <g key={key} className="oe-go-node" data-side={joined ? "both" : members[0].side} aria-hidden="true">
            {x !== undefined && y !== undefined && Math.hypot(x - point.x, y - point.y) > 22 &&
              <line x1={point.x} y1={point.y} x2={x} y2={y} />}
            <circle cx={point.x} cy={point.y} r={joined ? 8 : 5.5} data-selected={selected} />
          </g>;
        })}
        {visibleRelations.filter(({ relation }) => relation.role === "topic").map(drawRelation)}
        {leaders?.lines.map(([a,b],index) =>
          <g key={leaders.id + "/leader/" + index} aria-hidden="true">
            <line className="oe-go-leader-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <line className="oe-go-leader" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          </g>)}
        {topicNodes.map(({ point, kind }, index) => <g className="oe-go-question-marker" key={callout?.id + "/" + index} aria-hidden="true">
          <circle className="oe-go-topic-halo" cx={point.x} cy={point.y} r={engaged ? 11 : 8} />
          <circle className="oe-go-topic-dot" data-kind={kind} cx={point.x} cy={point.y} r={engaged ? 5.6 : 5} />
        </g>)}
      </g>
    </svg>
    {annotations.map(({ key, endpoints: members, placement }) => {
      const joined = members.length > 1;
      return <div key={key} className="oe-go-capsule" data-side={joined ? "both" : members[0].side}
        data-geo-measure={key} data-placed={!!placement} inert={!placement} style={placementStyle(placement)}
        role={joined ? "group" : undefined} aria-label={joined ? "同格端点 A 与 B" : undefined}>
        {joined && <span aria-hidden="true">{sameCellLabel || "同格"} · </span>}
        {members.map(endpoint => <button type="button" key={endpoint.side + endpoint.id}
          aria-label={`端点 ${endpoint.side} · ${endpoint.label}`} aria-pressed={selectedEndpointId === endpoint.id}
          onClick={event => {
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
            onActivate(endpointActivation(endpoint));
          }}>
          {endpoint.side}{joined ? "" : ` · ${endpoint.label}`}
        </button>)}
      </div>;
    })}
    <button type="button" className="oe-go-callout" data-geo-callout="" data-geo-measure="callout"
      data-placed={showCallout} inert={!showCallout} hidden={!callout} title={detailVisible ? undefined : callout?.title} style={placementStyle(calloutPlacement)}
      aria-describedby={detailVisible && detail === calloutCard ? cardId : undefined}
      onPointerEnter={event => {
        if (!showCallout || event.pointerType === "touch") return;
        setHoveredCallout(callout?.id);
        setDismissedPreview(undefined);
      }}
      onPointerLeave={() => {
        setHoveredCallout(undefined);
        if (focusedCallout !== callout?.id) setDismissedPreview(undefined);
      }}
      onFocus={() => { setFocusedCallout(callout?.id); setDismissedPreview(undefined); }}
      onBlur={() => {
        setFocusedCallout(undefined);
        if (hoveredCallout !== callout?.id) setDismissedPreview(undefined);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && detailVisible && detail === calloutCard) {
          event.stopPropagation();
          setDismissedPreview("callout");
        }
      }}
      onClick={event => {
        if (!callout || !showCallout) return;
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        onActivate({ kind: "callout", id: callout.id });
      }}>
      {callout && <><span className="oe-go-callout-dot" aria-hidden="true" /><span>{callout.title}</span></>}
    </button>
    {detail && <div className="oe-go-card" id={cardId} data-role={detail.role ?? "grid"} data-geo-measure="card"
      data-placed={detailVisible} aria-hidden={!detailVisible} style={placementStyle(detailPlacement)}>
      <b>{detail.content.title}</b>
      {detail.content.coordinate && <div className="oe-go-card-coordinate">{detail.content.coordinate}</div>}
      {detail.content.note && <div className="oe-go-card-note">{detail.content.note}</div>}
      {!!detail.content.rows?.length && <div className="oe-go-card-rows">
        {detail.content.rows.map((row, index) => <span key={index}>{row}</span>)}
      </div>}
      {detail.content.hint && <div className="oe-go-card-hint">{detail.content.hint}</div>}
    </div>}
  </div>;
}
