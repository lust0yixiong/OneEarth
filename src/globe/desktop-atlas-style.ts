import { countBands } from "../domain/distribution-heat";

const ramp = ["#a3d2db", "#8ecfc5", "#4ab391", "#188f7e", "#106a71", "#12596a", "#104d67"];
const unit = (value: number) => Math.max(0, Math.min(1, value));

export function atlasCellColor(count: number) {
  for(let index=countBands.length-1;index>=0;index--){
    if(count>=countBands[index].min)return ramp[index];
  }
  return undefined;
}

export function atlasLight(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  const ocean = ctx.createRadialGradient(x+radius*.32, y-radius*.46, 0, x, y, radius);
  ocean.addColorStop(0, "#f9fcfe");
  ocean.addColorStop(.52, "#ecf5fa");
  ocean.addColorStop(.82, "#d7e8f3");
  ocean.addColorStop(.97, "#bfd6e7");
  ocean.addColorStop(1, "#afcee3");
  return ocean;
}

export function atlasSurfaceShade(ctx:CanvasRenderingContext2D,x:number,y:number,radius:number) {
  const shade=ctx.createLinearGradient(x+radius*.50,y-radius,x-radius*.67,y+radius*.95);
  shade.addColorStop(.03,"#ffffff74");
  shade.addColorStop(.54,"#f3f9ff00");
  shade.addColorStop(1,"#1246701e");
  return shade;
}

export function atlasEdgeLight(ctx:CanvasRenderingContext2D,x:number,y:number,radius:number) {
  const light=ctx.createRadialGradient(x,y,radius*.72,x,y,radius);
  light.addColorStop(0,"#a5cce400");
  light.addColorStop(.77,"#9ac2de0f");
  light.addColorStop(1,"#e3f8ff89");
  return light;
}

const front = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, phase: number) => {
  const lightX = x+radius*.60, lightY = y-radius*.80;
  const gradient = ctx.createRadialGradient(lightX, lightY, 0, lightX, lightY, 3.2*radius);
  return [gradient, (offset: number, color: string) =>
    gradient.addColorStop(unit((phase*2.95-.78+offset)/3.2), color)] as const;
};

export function atlasPhotoVeil(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, elapsed: number) {
  const [gradient, stop] = front(ctx, x, y, radius, unit((elapsed-920)/2100));
  stop(0, "#0e426da6");
  stop(.25, "#0754778a");
  stop(.53, "#09567646");
  stop(.77, "#0d355000");
  return gradient;
}

export function atlasOpeningMesh(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, elapsed: number) {
  const [gradient, stop] = front(ctx, x, y, radius, unit((elapsed-920)/2100));
  stop(0, "#b0ebf688");
  stop(.22, "#bbf4fbaa");
  stop(.46, "#f4ffffeb");
  stop(.74, "#dcffff00");
  return gradient;
}

export function atlasReliefMask(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, elapsed: number) {
  const sweep = unit((elapsed-1820)/2530);
  const [gradient, stop] = front(ctx, x, y, radius, sweep+.032*Math.sin(2*Math.PI*sweep));
  stop(0, "#ffffff00");
  stop(.18, "#ffffff20");
  stop(.42, "#ffffff77");
  stop(.73, "#ffffffff");
  return gradient;
}
