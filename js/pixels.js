(() => {
  'use strict';
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const images = [...document.querySelectorAll('.post-item .post-art img, .reader .post-art img')];
  const active = new Map();
  const seen = new Set();
  let observer;
  let entering = false;
  const visible = img => {
    const box = img.getBoundingClientRect();
    return box.width && box.height && box.top < innerHeight && box.bottom > 0;
  };
  const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

  // Sample the same crop as object-fit: cover. A low-resolution raster keeps
  // the work independent of screen density. Only the original draws fine detail.
  function plate(img, canvas) {
    const w = img.clientWidth, h = img.clientHeight;
    const step = Math.max(10, Math.min(w, h) / 22, w / 56);
    const cols = Math.max(1, Math.round(w / step)), rows = Math.max(1, Math.round(h / step));
    const width = canvas.width = 4 * cols, height = canvas.height = 4 * rows;
    const ctx = canvas.getContext('2d');
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const [x, y] = getComputedStyle(img).objectPosition.split(' ').map(v => parseFloat(v) / 100);
    const source = document.createElement('canvas');
    const sample = source.getContext('2d', { willReadFrequently: true });
    function layer(size) {
      source.width = width / size;
      source.height = height / size;
      sample.imageSmoothingQuality = 'high';
      sample.drawImage(img, (img.naturalWidth - w / scale) * x, (img.naturalHeight - h / scale) * y,
        w / scale, h / scale, 0, 0, source.width, source.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    }
    const coarse = layer(4), middle = layer(2), fine = layer(1);
    const frame = ctx.createImageData(width, height), pixels = frame.data;
    const seeds = Float32Array.from({length: cols * rows}, () => Math.random());
    const start = new Float32Array(width * height);
    const glint = new Float32Array(start.length);
    for (let i = 0; i < start.length; i++) {
      const col = (i % width) >> 2, row = Math.floor(i / width) >> 2;
      const seed = seeds[row * cols + col];
      const wave = .62 * col / cols + .38 * row / rows;
      start[i] = wave * .38 + seed * .155 + Math.random() * .025;
      glint[i] = seed < .14 ? .18 + seed * 2.7 : .015 + seed * .045;
    }

    return t => {
      for (let i = 0; i < start.length; i++) {
        const k = 4 * i, local = t - start[i];
        if (local >= .44) { pixels[k + 3] = 0; continue; }
        const appear = ease((t - start[i] * .67) / .16);
        const split = ease((local - .085) / .105);
        const refine = ease((local - .19) / .11);
        const light = 13 * split * (1 - refine);
        const strength = glint[i] + (1 - glint[i]) * appear;
        for (let j = k; j < k + 3; j++) {
          const tone = coarse[j] + (middle[j] - coarse[j]) * split;
          const base = 8 + (j - k) * 8;
          pixels[j] = base + (tone + (fine[j] - tone) * refine - base) * strength + light;
        }
        pixels[k + 3] = 255 * (1 - ease((local - .235) / .205));
      }
      ctx.putImageData(frame, 0, 0);
    };
  }

  function reveal(img) {
    if (!entering || reduced.matches || document.hidden || !img.complete || !img.naturalWidth ||
        seen.has(img) || !visible(img)) return;
    seen.add(img);
    observer?.unobserve(img);
    const canvas = document.createElement('canvas');
    canvas.className = 'tide-pixels';
    canvas.setAttribute('aria-hidden', 'true');
    let paint;
    // A foreign image without CORS or unavailable canvas should stay readable.
    try { paint = plate(img, canvas); } catch { return; }
    const delay = root.dataset.cover === 'entering' ? 345 : 0;
    const start = performance.now() + delay;
    let id;
    function stop() {
      cancelAnimationFrame(id);
      active.delete(img);
      canvas.remove();
    }
    function draw(now) {
      const t = (now - start) / 1210;
      if (t >= 1 || !img.isConnected) return stop();
      if (t >= 0) paint(t);
      id = requestAnimationFrame(draw);
    }
    paint(0);
    img.after(canvas);
    active.set(img, stop);
    id = requestAnimationFrame(draw);
  }

  const stopAll = () => active.forEach(stop => stop());
  if (!images.length) return;
  // Mobile address bars change the viewport height during a scroll. The
  // image crop is still valid unless the layout changes width.
  let width = innerWidth;
  window.addEventListener('resize', () => {
    if (width === innerWidth) return;
    width = innerWidth;
    stopAll();
  });
  for (const img of images) {
    if (!img.complete) img.addEventListener('load', () => reveal(img), { once: true });
  }
  let shared = false;
  function observe() {
    if (entering || shared || reduced.matches) return;
    entering = true;
    if (!('IntersectionObserver' in window)) {
      images.forEach(img => reveal(img));
      return;
    }
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) reveal(entry.target);
      }
    }, { threshold: [0, .08] });
    for (const img of images) observer.observe(img);
  }

  // An archive gets one reveal per image per visit. The same restored page
  // can receive pageshow, visibilitychange and pagereveal in a single frame.
  if (document.querySelector('main .archive-bar')) {
    let pending, transition;
    function suspend() {
      if (pending !== undefined) cancelAnimationFrame(pending);
      pending = undefined;
      entering = false;
      observer?.disconnect();
      stopAll();
      seen.clear();
    }
    function resume() {
      if (entering || pending !== undefined || transition || reduced.matches || document.hidden) return;
      pending = requestAnimationFrame(() => {
        pending = undefined;
        if (!document.hidden) observe();
      });
    }
    function leave() {
      transition = null;
      suspend();
    }
    window.addEventListener('pageswap', leave);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
    window.addEventListener('pagereveal', event => {
      const incoming = event.viewTransition;
      if (!incoming?.finished) return resume();
      // Start under the page fade, before a sharp image can flash. If the
      // photo itself is moving back from the reader, let it settle first.
      suspend();
      transition = incoming;
      const movingPhoto = images.some(img => img.parentElement.style.viewTransitionName === 'entry-art');
      const start = movingPhoto ? incoming.finished : incoming.ready || incoming.finished;
      function settled() {
        if (transition !== incoming) return;
        transition = null;
        resume();
      }
      start.then(settled, settled);
    });
    document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume());
    reduced.addEventListener?.('change', () => reduced.matches ? suspend() : resume());
    resume();
    return;
  }

  // A shared photograph already has an entrance on the home and reader pages.
  for (const name of ['pagehide', 'pageswap']) window.addEventListener(name, stopAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopAll(); });
  reduced.addEventListener?.('change', stopAll);
  window.addEventListener('pagereveal', event => {
    if (event.viewTransition && !root.dataset.cover) shared = true;
  }, { once: true });
  if (root.dataset.cover) {
    const cover = new MutationObserver(() => {
      if (root.dataset.cover === 'entering' || !root.dataset.cover) {
        cover.disconnect();
        observe();
      }
    });
    cover.observe(root, { attributes: true, attributeFilter: ['data-cover'] });
    document.addEventListener('jinghai:entered', observe, {once: true});
  } else {
    requestAnimationFrame(observe);
  }
})();
