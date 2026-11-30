import {zoomToRegion} from './region-zoom.mjs';

export function dragRegion(frame, width, from, to) {
  const x = value => Math.max(0, Math.min(width, value));
  if (!(width > 0) || Math.abs(x(to) - x(from)) < 3) return;
  const length = frame.getChromosome().bpLength;
  const start = Math.max(0, Math.floor(frame.start + Math.min(x(from), x(to)) * frame.bpPerPixel));
  const end = Math.min(length, Math.ceil(frame.start + Math.max(x(from), x(to)) * frame.bpPerPixel));
  if (end > start) return {chr:frame.chr, start, end};
}

export function installTrackNavigation(browser, onError = console.error) {
  const container = browser.root;
  const doc = container.ownerDocument, win = doc.defaultView;
  const style = doc.createElement('style');
  style.textContent = `
    .igv-sticky-ruler { position:sticky !important; top:0; z-index:100;
      background-color:white; box-shadow:0 1px 0 #ccc; }
    .igv-track-region-selection { position:absolute; top:0; bottom:0; z-index:90;
      pointer-events:none; background:rgba(0,150,150,.15);
      border-left:1px solid teal; border-right:1px solid teal; }
  `;
  container.appendChild(style);
  let gesture, suppressClickUntil = 0;

  function stickyRuler() {
    const ruler = browser.trackViews.find(view => view.track.id === 'ruler');
    if (!ruler) return;
    const cells = [ruler.axis, ruler.sampleInfoViewport?.viewport, ruler.sampleNameViewport?.viewport,
      ruler.outerScroll, ruler.dragHandle, ruler.gearContainer,
      ...ruler.viewports.map(viewport => viewport.viewportElement)];
    for (const cell of cells) cell?.classList.add('igv-sticky-ruler');
  }

  function cancel() {
    if (gesture) suppressClickUntil = Date.now() + 300;
    gesture?.overlay.remove();
    gesture = undefined;
  }
  function consume(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function down(event) {
    if (!event.shiftKey || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest('.igv-track-label,button,input,select,a')) return;
    const path = event.composedPath();
    const view = browser.trackViews.find(view => !['ruler','ideogram'].includes(view.track.id) &&
      view.viewports.some(viewport => path.includes(viewport.viewportElement)));
    const viewport = view?.viewports.find(viewport => path.includes(viewport.viewportElement));
    const frame = viewport?.referenceFrame;
    if (!frame || frame.chr === 'all' || browser.config?.disableZoom) return;
    const bounds = viewport.viewportElement.getBoundingClientRect();
    if (bounds.width <= 0) return;
    consume(event);
    cancel();
    const overlay = doc.createElement('div');
    overlay.className = 'igv-track-region-selection';
    overlay.setAttribute('aria-hidden', 'true');
    viewport.viewportElement.parentElement.appendChild(overlay);
    gesture = {viewport, frame, start:frame.start, bpPerPixel:frame.bpPerPixel, bounds,
      from:event.clientX - bounds.left, overlay};
    move(event);
  }
  function move(event) {
    if (!gesture) return;
    consume(event);
    const {bounds, from, overlay} = gesture;
    const to = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left));
    overlay.style.left = `${Math.min(from, to)}px`;
    overlay.style.width = `${Math.abs(to - from)}px`;
  }
  function up(event) {
    if (!gesture || event.button !== 0) return;
    consume(event);
    const {frame, start, bpPerPixel, bounds, from} = gesture;
    suppressClickUntil = Date.now() + 300;
    cancel();
    if (!browser.referenceFrameList.includes(frame) || frame.start !== start || frame.bpPerPixel !== bpPerPixel) return;
    const region = dragRegion(frame, bounds.width, from, event.clientX - bounds.left);
    if (region) zoomToRegion(browser, region, frame).catch(onError);
  }
  function click(event) { if (Date.now() < suppressClickUntil) consume(event); }
  function key(event) { if (gesture && event.key === 'Escape') { consume(event); cancel(); } }
  container.addEventListener('mousedown', down, true);
  container.addEventListener('click', click, true);
  doc.addEventListener('mousemove', move, true);
  doc.addEventListener('mouseup', up, true);
  doc.addEventListener('keydown', key, true);
  win.addEventListener('blur', cancel);
  const events = ['trackorderchanged','genomechange'];
  const layout = () => queueMicrotask(stickyRuler);
  browser.on('columnlayoutchange', layout);
  for (const event of events) browser.on(event, stickyRuler);
  browser.on('locuschange', cancel);
  stickyRuler();
  return () => {
    cancel();
    style.remove();
    container.removeEventListener('mousedown', down, true);
    container.removeEventListener('click', click, true);
    doc.removeEventListener('mousemove', move, true);
    doc.removeEventListener('mouseup', up, true);
    doc.removeEventListener('keydown', key, true);
    win.removeEventListener('blur', cancel);
    for (const event of events) browser.off(event, stickyRuler);
    browser.off('locuschange', cancel);
    browser.off('columnlayoutchange', layout);
  };
}
