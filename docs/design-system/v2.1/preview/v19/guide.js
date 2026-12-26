'use strict'
// Native scrolling serves mouse/touch. Add equivalent keyboard movement where
// an engine doesn't scroll a focused table viewport; never handle keys in its children.
for (const area of document.querySelectorAll('.guide-table')) {
  area.addEventListener('keydown', event => {
    if (event.target !== area || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const max=Math.max(0,area.scrollWidth-area.clientWidth);
    const step=Math.max(40,Math.floor(area.clientWidth*.64));
    const before=area.scrollLeft;
    const after=Math.max(0,Math.min(max,before+(event.key==='ArrowRight'?step:-step)));
    if (after===before) return;
    event.preventDefault();
    area.scrollLeft=after;
  });
}
