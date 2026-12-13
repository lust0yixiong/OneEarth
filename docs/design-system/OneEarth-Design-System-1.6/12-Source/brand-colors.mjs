// Vector master paint definitions. The renderer uses the SVG coordinates (0–1024).
export function symbolPaint(tokens,theme='light'){
 const paint=tokens.brand.symbolPaint[theme];
 if(!paint)throw new RangeError(theme);
 return structuredClone(paint);
}
export function lockupMetrics(tokens,canvasWidth){
 const {geometry:[width,height],lockup:g}=tokens.brand;
 const H=canvasWidth*g.height/width;
 return {canvasWidth,canvasHeight:canvasWidth*height/width,H,symbolHeight:H*g.symbolHeightH,gap:H*g.gapH,clearSpace:H*g.minimumClearSpaceH};
}
