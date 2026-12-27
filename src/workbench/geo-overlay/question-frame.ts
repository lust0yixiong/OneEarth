import type { PublishedQuestionAnchor } from "../../domain/chat-home";
import type { Coordinate } from "../../domain/types";
import { questionAnchorArcs } from "../../globe/desktop-question-anchors";
import type { GeoProjection, GeoRect, GeoRelation, GeoSize } from "./types";
import { pointVisible } from "./geometry";

export type MapQuestion = {
  id: string;
  title: string;
  point: Coordinate;
  anchors?: readonly PublishedQuestionAnchor[];
  open: () => void;
};

const arcCache = new WeakMap<readonly PublishedQuestionAnchor[], ReturnType<typeof questionAnchorArcs>>();

export function projectQuestion(
  question: MapQuestion, project: (coordinate: Coordinate) => GeoProjection, size: GeoSize, occluders: GeoRect[],
) {
  const { id, title, anchors } = question;
  const nodes = anchors?.length
    ? anchors.map(({ point, kind }) => ({ ...project(point), kind }))
    : [project(question.point)];
  const anchor = nodes.find(n => n.visible && pointVisible(size, n.point, occluders));
  if (!anchor) return;

  // A question may have multiple location hints for the same source. Only
  // different, authorised material groups are connected on the visible side.
  const relations: GeoRelation[] = [];
  if (anchors && anchors.length > 1) {
    let arcs = arcCache.get(anchors);
    if (!arcs) { arcs = questionAnchorArcs(anchors); arcCache.set(anchors, arcs); }
    const linked = new Set<string>();
    for (const arc of arcs) {
      const a = nodes[arc.from], b = nodes[arc.to];
      if (!a.visible || !b.visible || Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) < 10) continue;
      const pair = [anchors[arc.from].group, anchors[arc.to].group].sort().join("/");
      if (linked.has(pair)) continue;
      for (const path of arc.curves) {
        const steps = path.map(project);
        if (steps.some(point => !point.visible)) continue;
        linked.add(pair);
        relations.push({ role: "topic", id: id + "-" + pair, label: "同题资料 · " + title,
          segments: [[a.point, ...steps.map(step => step.point), b.point]] });
        break;
      }
      if (relations.length === 5) break;
    }
  }
  return { callout: { id, title, anchor, nodes }, relations };
}
