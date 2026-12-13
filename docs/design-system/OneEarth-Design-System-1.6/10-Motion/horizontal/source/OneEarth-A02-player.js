window.A02Ready = (async () => {
  const canvas = document.querySelector('#stage'), ctx = canvas.getContext('2d');
  const motion = window.OneEarthA02Motion;
  const images = {};
  await Promise.all(Object.entries(window.A02_ASSETS).map(async ([key,src]) => {
    const img = new Image(); img.src = src; await img.decode(); images[key] = img;
  }));
  const metrics = {width:896,height:448,dpr:2,markSize:212.22662210210626};
  const particles = Object.fromEntries(Object.entries(window.A02_POINTS).map(([k,v])=>[k,motion.createParticles(v,metrics)]));
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let theme = 'light', looping = false, start = performance.now(), frameId;
  function render(time, variant = theme, reduced = motionQuery.matches) {
    const state = motion.presentation(time,reduced), symbol = (variant==='white-green'||variant.startsWith('reverse-'))?'white':variant==='dark'?'night':'color';
    ctx.globalAlpha = 1;
    ctx.fillStyle = ({light:'#ffffff',dark:'#133354','white-green':'#133354','reverse-navy':'#101B30','reverse-black':'#090A0C','reverse-charcoal':'#25272B'})[variant];
    ctx.fillRect(0,0,1280,720);
    // Horizontal lockup: the sampled symbol sits left of the original vector wordmark.
    const markX = 258.9968968015017, markY = 360.01591043555686, wordX = 386.167328, wordWidth = 734.4;
    const wordHeight = wordWidth*77.625/573.75;
    ctx.save(); ctx.translate(markX-metrics.width/2,markY-metrics.height/2);
    motion.drawParticles(ctx,particles[symbol],metrics,state); ctx.restore();
    ctx.globalAlpha = state.imageOpacity;
    ctx.drawImage(images[symbol],markX-metrics.markSize/2,markY-metrics.markSize/2,metrics.markSize,metrics.markSize);
    ctx.globalAlpha = state.wordmarkOpacity;
    ctx.drawImage(images[variant],wordX+14*(1-state.wordmarkOpacity),360-wordHeight/2,wordWidth,wordHeight);
    ctx.globalAlpha = 1;
    return state;
  }
  function tick(now) {
    const elapsed = now-start;
    render(looping ? elapsed%(motion.DURATION+motion.HOLD) : elapsed);
    if (!motionQuery.matches && !document.hidden && (looping || elapsed<motion.DURATION))
      frameId = requestAnimationFrame(tick);
  }
  function resume() { cancelAnimationFrame(frameId); tick(performance.now()); }
  function replay() { start=performance.now(); resume(); }
  function setTheme(value) {
    if (!['light','dark','white-green','reverse-navy','reverse-black','reverse-charcoal'].includes(value)) throw new Error('Unknown theme');
    theme = value; document.body.dataset.theme = value;
    document.querySelectorAll('button[data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===theme)));
    replay();
  }
  document.querySelector('#replay').onclick = replay;
  document.querySelectorAll('button[data-theme]').forEach(b=>b.onclick=()=>setTheme(b.dataset.theme));
  document.querySelector('#loop').onclick = event => {
    looping=!looping; event.currentTarget.setAttribute('aria-pressed',String(looping));
    event.currentTarget.textContent='循环：'+(looping?'开':'关'); replay();
  };
  motionQuery.addEventListener('change',resume);
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pagehide',()=>cancelAnimationFrame(frameId));
  window.A02Preview = {render, setTheme, replay, stop:()=>cancelAnimationFrame(frameId),
    particleCounts:Object.fromEntries(Object.entries(particles).map(([k,v])=>[k,v.length]))};
  replay();
  return window.A02Preview;
})();
