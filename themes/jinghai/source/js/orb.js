(() => {
  'use strict';
  const search = document.getElementById('site-search');
  const icon = search?.querySelector('.search-bar .icon-search');
  const input = search?.querySelector('#search-query');
  const status = search?.querySelector('[role=status]');
  if (!icon || !input || !status) return;
  const feedback = status.parentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const night = matchMedia('(prefers-color-scheme: dark)');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 102;
  canvas.className = 'tide-orb';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(3, 0, 0, 3, 51, 51);
  icon.replaceWith(canvas);

  const drop = document.createElement('span');
  drop.className = 'tide-drop';
  drop.setAttribute('aria-hidden', 'true');
  drop.innerHTML = '<span class="tide-jelly"><i></i></span>';
  const face = drop.querySelector('i');

  // A near-uniform Fibonacci shell with a looser layer of dust inside.
  const stars = Array.from({length: 392}, (_, i) => {
    const h = 1 - 2 * (i + .5) / 392;
    const r = i % 5 ? 1 : .54 + .41 * Math.random();
    const ring = Math.sqrt(1 - h*h) * r;
    return [ring * Math.cos(i * 2.39996), h * r, ring * Math.sin(i * 2.39996), .32 + Math.random() * .36];
  });
  let x = 0, y = 0, yaw = 0, pitch = 0, time = 0, energy = 0, last = 0, raf = 0;
  const awake = () => search.open && !search.hasAttribute('data-closing') && !document.hidden;
  function frame(now) {
    raf = 0;
    if (!awake()) return;
    const dt = reduced.matches || !last ? 0 : Math.min(.05, (now - last) / 1000);
    last = now;
    const lerp = 1 - Math.exp(-dt * 6);
    yaw += (x * .89 - yaw) * lerp;
    pitch += (y * .8 - pitch) * lerp;
    time += dt * (.49 + 2.15 * energy);
    energy *= Math.exp(-dt * 3.7);
    const a = time + yaw, b = pitch + .34 * Math.sin(time * .8);
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const radius = 13.85 + .39 * Math.sin(time * 3) + energy * 1.35;
    ctx.clearRect(-17,-17,34,34);
    const colors = night.matches ? ['#84c7e2','#aedfee','#eafaff'] : ['#096990','#174d84','#022e59'];
    for (let i = 0; i < stars.length; i++) {
      const [u,v,w,size] = stars[i];
      const z = w * ca - u * sa;
      const depth = z * cb + v * sb;
      const scale = radius / (1 - depth * .22);
      const front = (1 + depth) * .5;
      ctx.fillStyle = colors[depth < -.24 ? 0 : depth < .44 ? 1 : 2];
      ctx.globalAlpha = .26 + .73 * front;
      ctx.beginPath();
      ctx.arc((u * ca + w * sa) * scale, (v * cb - z * sb) * scale,
        size * (.65 + front * .78), 0, 2 * Math.PI);
      ctx.fill();
    }
    if (drop.isConnected) face.style.transform = 'translate(' + yaw * 6 + 'px,' + pitch * 4 + 'px)';
    if (!reduced.matches) raf = requestAnimationFrame(frame);
  }
  function sync() {
    const empty = status.textContent.trim() === '没有找到相关文章';
    if (empty && !drop.isConnected) feedback.prepend(drop);
    if (!empty && drop.isConnected) drop.remove();
    feedback.classList.toggle('tide-empty', empty);
    drop.classList.toggle('tide-live', awake() && !reduced.matches);
    if (!awake() || reduced.matches) {
      cancelAnimationFrame(raf);
      raf = last = energy = x = y = yaw = pitch = 0;
      if (awake()) frame(performance.now());
    } else if (!raf) frame(performance.now());
  }
  function pulse() {
    if (awake() && !reduced.matches) energy = 1;
  }
  input.addEventListener('input', pulse);
  search.addEventListener('pointermove', event => {
    if (!awake() || reduced.matches) return;
    const box = search.getBoundingClientRect();
    x = (event.clientX - box.left) * 2 / box.width - 1;
    y = (event.clientY - box.top) * 2 / box.height - 1;
  });
  search.addEventListener('pointerleave', () => { x = y = 0; });
  const observer = new MutationObserver(sync);
  observer.observe(search, {attributes: true, attributeFilter: ['open', 'data-closing']});
  observer.observe(status, {childList: true, characterData: true, subtree: true});
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener?.('change', sync);
  night.addEventListener?.('change', sync);
  sync();
})();
