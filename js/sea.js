(() => {
  const root = document.documentElement;
  const cover = document.querySelector('.cover-art .sea-light');
  const sea = document.querySelector('.seascape .sea-light');
  if (!cover || !sea || !window.IntersectionObserver || !window.ResizeObserver) return;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new Set();
  let active, ctx, request, last, time = 0;

  // The painted rings differ. Sample each at equal arc lengths in image space.
  const rings = new Map();
  function ring(night) {
    if (rings.has(night)) return rings.get(night);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', night
      ? 'M995 638 C936 638 896 608 896 548 896 421 1010 311 1105 241 1177 189 1272 136 1363 136 ' +
        '1430 136 1475 173 1475 239 1475 346 1347 465 1267 524 1199 574 1080 638 995 638'
      : 'M984 619 C933 619 907 594 907 543 907 450 1042 333 1111 281 1182 228 1292 163 1383 163 ' +
        '1427 163 1472 181 1472 232 1472 327 1347 431 1278 482 1217 527 1058 619 984 619');
    const step = path.getTotalLength() / 360;
    const points = Array.from({ length: 361 }, (_, i) => path.getPointAtLength(i * step));
    rings.set(night, points);
    return points;
  }

  // Share one soft, white-centred sprite between the halo, sparks and ripples.
  const light = document.createElement('canvas');
  light.width = light.height = 96;
  const brush = light.getContext('2d');
  if (!brush) return;
  const pause = document.querySelector('.sea-toggle');
  const updateControl = () => {
    const label = root.hasAttribute('data-still') ? '播放海景动效' : '暂停海景动效';
    pause.setAttribute('aria-label', label);
    pause.title = label;
    pause.hidden = reduced.matches;
  };
  try {
    root.toggleAttribute('data-still', localStorage.getItem('jinghai-still') === '1');
  } catch { /* The toggle also works without storage. */ }
  pause.addEventListener('click', () => {
    const still = root.toggleAttribute('data-still');
    try { localStorage.setItem('jinghai-still', still ? '1' : '0'); } catch {}
    updateControl();
  });
  updateControl();
  reduced.addEventListener('change', updateControl);

  const tint = brush.createRadialGradient(48, 48, 0, 48, 48, 48);
  tint.addColorStop(0, '#fff');
  tint.addColorStop(.16, '#fffffbea');
  tint.addColorStop(.45, '#d1fff968');
  tint.addColorStop(1, '#bffff600');
  brush.fillStyle = tint;
  brush.fillRect(0, 0, 96, 96);
  function glow(x, y, w, h, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(light, x - w / 2, y - h / 2, w, h);
  }

  function trail(points, head, strength) {
    for (let i = 0; i < 56; i++) {
      const phase = (head - i * .78 + 360) % 360;
      const j = Math.floor(phase), a = points[j], b = points[j + 1];
      const x = a.x + (b.x - a.x) * (phase - j);
      const y = a.y + (b.y - a.y) * (phase - j);
      const fade = strength * (1 - i / 56) ** 2;
      glow(x, y, 26, 26, fade * .35);
      glow(x, y, 9, 9, fade);
      if (!i) glow(x, y, 82, 76, strength * .85);
      const spread = 5 + i * .73, size = 5 + 3 * Math.cos(i * 7 + time * 4);
      glow(x + spread * Math.sin(i * 4.3 + time), y + spread * Math.cos(i * 11 - time),
        size, size, Math.sqrt(fade));
    }
  }

  function water(night) {
    for (let i = 0; i < 55; i++) {
      const depth = (i * .618) % 1;
      const phase = (time * (.32 + (i % 9) * .041) + i * .373) % 1;
      const shine = Math.sin(phase * Math.PI) ** 5;
      if (shine < .03) continue;
      const east = night && i % 4 === 0;
      const y = (east ? 778 : night ? 647 : 631) + depth ** 2 * (east ? 140 : 209) + phase * 4;
      if (night && y > 720 && y < 751) continue;
      const x = (east ? 1223 : 921) + Math.sin(17 * i) * (21 + depth * 47) + phase * 9;
      glow(x, y, (18 + depth * 47) * shine, 2.5 + depth * 5, shine * .86);
    }
  }

  function frame(now) {
    request = requestAnimationFrame(frame);
    if (last && now - last < 32) return;
    if (last) time += Math.min(now - last, 70) / 1000;
    last = now;
    ctx.clearRect(780, 55, 805, 886);
    const points = ring(dark.matches);
    trail(points, 112 + time * 35, 1);
    trail(points, 295 + time * 35, .46);
    water(dark.matches);
  }

  function sync() {
    cancelAnimationFrame(request);
    last = 0;
    const next = root.hasAttribute('data-cover') ? cover : sea;
    const paused = document.hidden || reduced.matches || root.hasAttribute('data-still');
    if (active && (active !== next || paused || !visible.has(next))) active.width = 0;
    if (paused || !visible.has(next)) return;
    active = next;
    const w = active.clientWidth, h = active.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt(2200000 / (w * h)));
    active.width = Math.round(w * ratio);
    active.height = Math.round(h * ratio);
    ctx = active.getContext('2d');
    if (!ctx) return;
    const style = getComputedStyle(active);
    const scale = Math.max(w / 1672, h / 941);
    const x = (w - 1672 * scale) * Number(style.getPropertyValue('--sea-x') || .5);
    const y = (h - 941 * scale) * Number(style.getPropertyValue('--sea-y') || .5);
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, x * ratio, y * ratio);
    request = requestAnimationFrame(frame);
  }

  const view = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    sync();
  });
  const size = new ResizeObserver(sync);
  for (const canvas of [cover, sea]) {
    view.observe(canvas);
    size.observe(canvas);
  }
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-cover', 'data-still'] });
  for (const query of [dark, reduced]) query.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', sync);
})();
