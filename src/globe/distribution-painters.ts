import {geoPath} from "d3-geo";
import {catalogCellColor} from "../domain/results";
import {atlasCellColor} from "./desktop-atlas-style";
import {cellShape} from "../domain/spatial";
import type {DistributionMode} from "../domain/distribution-modes";
import {createDistributionField,createDistributionRaster,type DistributionPaintRequest} from "./distribution-field";
import {createDistributionHeatPainter} from "./distribution-heat";
import {createDistributionContourPainter} from "./distribution-contours";
export function createDistributionPainters():Record<DistributionMode,(request:DistributionPaintRequest)=>void>&{dispose:()=>void} {
  const raster=createDistributionRaster(),field=createDistributionField(raster),heat=createDistributionHeatPainter(field,raster);
  return {
    dispose:()=>heat.dispose(),
    grid:({ctx,projection,grid,counts,scenes,mesh,atlas})=>{
      const path=geoPath(projection,ctx);
      for(const [id,count] of counts){
        const color=atlas&&!scenes?atlasCellColor(count):catalogCellColor(count,scenes);if(!color)continue;
        ctx.beginPath();path(cellShape(id,grid).geometry);ctx.fillStyle=color;ctx.fill();
        ctx.strokeStyle=mesh?(scenes?"#256781":"#ffffffb8"):color;ctx.lineWidth=.65;ctx.stroke();
      }
    },
    heatmap:heat,
    contours:createDistributionContourPainter(field),
  };
}
