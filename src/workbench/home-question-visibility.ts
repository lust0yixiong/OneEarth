import { geoDistance } from "d3-geo";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import type { MapCamera } from "./GeoView";

function frontAnchors(item: PublishedHomeQuestion, camera?: MapCamera) {
  return (item.anchors ?? []).filter(anchor => {
    if (!camera) return true;
    const angle = geoDistance(camera.center, anchor.point);
    // V2.1 avoids selecting labels in the last few degrees of the limb.
    return Math.cos(angle) > .14 && Math.sin(angle) * camera.zoom < 1;
  });
}

export function questionInView(item: PublishedHomeQuestion, camera?: MapCamera) {
  return frontAnchors(item, camera).length > 0;
}

export function questionPriority(item: PublishedHomeQuestion, camera?: MapCamera) {
  const visible = frontAnchors(item, camera);
  const linked = visible.some(a => visible.some(b => a.group !== b.group && geoDistance(a.point, b.point) > .04));
  const separated = visible.some(a => visible.some(b => geoDistance(a.point, b.point) > .12));
  const complete = !/(?:…|\.{3})\s*$/u.test(item.title);
  const facing = camera ? Math.max(0, ...visible.map(a => Math.cos(geoDistance(camera.center, a.point)))) : 0;
  return Number(linked) * 8 + Number(complete) * 4 + Number(separated) * 2 + Number(item.title.length <= 105) + facing;
}
