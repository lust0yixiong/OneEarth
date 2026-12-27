import { geoDistance, type GeoProjection } from "d3-geo";
import { createGeoImagePainter, type GeoImageFrame } from "../globe/geo-image-layer";
import type { EmbeddingFrame } from "./embedding";

// Both published WebPs have north-up, west-to-east lon/lat rasters. The C40
// generator has already inverted the source azimuthal projection when exporting
// its point colours. Applying it again here would move the city.
export function embeddingBounds(frame: Pick<EmbeddingFrame,"bounds"|"kind"|"width"|"height">): GeoImageFrame["bounds"] {
  if (frame.kind === "city") return frame.bounds;
  // Forest bounds are cell edges (370 × 303 at 0.03°); the inverse sampler
  // identifies the first and last pixel centres with the supplied limits.
  const [w,s,e,n] = frame.bounds;
  const dx = (e-w)/(frame.width*2), dy = (n-s)/(frame.height*2);
  return [w+dx,s+dy,e-dx,n-dy];
}

export function embeddingFacesCamera(projection: GeoProjection, bounds: GeoImageFrame["bounds"]) {
  const [w,s,e,n]=bounds;
  const [lon,lat]=projection.rotate();
  const center:[number,number]=[(w+e)/2,(s+n)/2];
  // An angular bound rejects only a rectangle wholly on the back hemisphere.
  return geoDistance([-lon,-lat],center) < Math.PI/2 + (e-w+n-s)*Math.PI/360;
}

export function embeddingPainter() {
  let last: EmbeddingFrame | undefined;
  let pixels: GeoImageFrame | undefined;
  let paint: ReturnType<typeof createGeoImagePainter> | undefined;
  function clear() {
    last=undefined;
    pixels=undefined;
    paint=undefined;
  }
  function draw(ctx: CanvasRenderingContext2D, projection: GeoProjection, frame: EmbeddingFrame,
    width: number, height: number, moving: boolean) {
    if (frame.image.width!==frame.width || frame.image.height!==frame.height || !frame.width || !frame.height) {
      clear(); return false;
    }
    if (!embeddingFacesCamera(projection,frame.bounds)) return false;
    if (frame!==last || !pixels) {
      const src=document.createElement("canvas");
      src.width=frame.width; src.height=frame.height;
      const source=src.getContext("2d",{willReadFrequently:true});
      if (!source) { clear(); return false; }
      source.drawImage(frame.image,0,0);
      pixels={pixels:source.getImageData(0,0,src.width,src.height).data,
        width:src.width,height:src.height,bounds:embeddingBounds(frame),opacity:1};
      last=frame;
      src.width=src.height=0;
    }
    paint??=createGeoImagePainter();
    return paint(ctx,projection,pixels,width,height,moving);
  }
  return {draw,clear};
}
