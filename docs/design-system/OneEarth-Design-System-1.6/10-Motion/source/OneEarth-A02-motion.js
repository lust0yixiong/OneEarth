/* OneEarth A02. Adapted from the supplied 2026-10-25 startup motion.
   Coordinates and colors are sampled from the approved A02 transparent PNGs.
   No external dependencies. Input points: [x,y,r,g,b], normalized to 96×96. */
window.OneEarthA02Motion = (() => {
  const DURATION = 3200, HOLD = 1200;
  const clamp = n => Math.max(0, Math.min(1, n));
  const smooth = n => { const t = clamp(n); return t*t*(3-2*t); };
  function randomSource(seed) {
    let state = seed >>> 0;
    return () => { state += 0x6d2b79f5; let v = state;
      v = Math.imul(v ^ (v >>> 15), v | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
  }
  function createParticles(points, metrics, seed = 0x5c1e4ce) {
    const rand = randomSource(seed), size = metrics.markSize;
    const centerX = -size / 56;
    return points.map(([x,y,r,g,b]) => {
      const tx = (x/96-.5)*size, ty = (y/96-.5)*size;
      return {tx,ty,angle:Math.atan2(ty,tx-centerX), spread:.65+rand()*.35,
        radius:(.6+rand()*.5)*metrics.dpr,
        delay:rand()*.04+Math.min(1,Math.hypot(tx-centerX,ty)/(size*.44))*.06,
        alpha:.55+rand()*.4,color:`rgb(${r},${g},${b})`};
    });
  }
  function presentation(time, reduced = false) {
    const progress = reduced ? 1 : clamp(time/DURATION);
    return {progress, imageOpacity:smooth((progress-.66)/.22),
      wordmarkOpacity:smooth((progress-.44)/.31)};
  }
  function drawParticles(ctx, particles, metrics, state) {
    if (state.progress >= 1) return;
    const centerX = -metrics.markSize/56;
    ctx.save();
    for (const p of particles) {
      const local = smooth((state.progress-p.delay)/.56);
      const targetRadius = Math.hypot(p.tx-centerX,p.ty);
      const outerRadius = Math.max(targetRadius,Math.min(metrics.width,metrics.height)*.46*p.spread);
      const radius = targetRadius+(outerRadius-targetRadius)*(1-local);
      const angle = p.angle-(1-local)*1.7;
      ctx.globalAlpha = smooth(state.progress/.1)*(1-state.imageOpacity)*p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(metrics.width/2+centerX+Math.cos(angle)*radius,
        metrics.height/2+Math.sin(angle)*radius,
        Math.max(.65*metrics.dpr,p.radius*(1-local)+.85*metrics.dpr*local),0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }
  return {DURATION,HOLD,createParticles,presentation,drawParticles};
})();
