// Keep native links and the search dialog. Pass only the launch slot across
// a navigation so the browser retains control of history and scroll position.
(() => {
  const nav = document.getElementById('site-nav');
  const items = [...nav.querySelectorAll('.dock-item')];
  const canvas = nav.querySelector('.dock-splash');
  const current = nav.querySelector('[aria-current]');
  const search = nav.querySelector('[data-search-open]');
  const dialog = document.getElementById('site-search');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const token = 'jinghai-dock';
  let scheduled, bounce, startAt;
  let layoutWidth, compact;
  const clamp = n => Math.min(1,Math.max(0,n));

  function reset() {
    cancelAnimationFrame(scheduled);
    bounce?.cancel();
    bounce = startAt = undefined;
    canvas.hidden = true;
    nav.removeAttribute('data-flying');
    for (const el of items) {
      el.removeAttribute('data-lit');
      el.removeAttribute('data-off');
    }
  }
  function select(target) {
    if (current) current.toggleAttribute('data-off', target !== current);
    if (search) search.toggleAttribute('data-lit', target === search);
  }

  // Sample the resolved light/dark ink once, before painting the first frame.
  function hop(from, to) {
    reset();
    select(to);
    if (!to || reduce.matches || document.hidden || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const box = nav.getBoundingClientRect();
    if (!box.width) return;
    layoutWidth = innerWidth;
    compact = innerHeight <= 460;
    const center = el => {
      const rect = el.getBoundingClientRect();
      return rect.left + rect.width/2 - box.left;
    };
    const end = center(to);
    const begin = from ? center(from) : box.width/2;
    const span = end - begin;
    const height = 164;
    const y = height - box.height/2;
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    const w = Math.ceil(box.width*dpr), h = Math.ceil(height*dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(w/box.width,0,0,h/height,0,0);
    ctx.fillStyle = getComputedStyle(to,'::before').color;
    const duration = from === to ? 315 : 382 + Math.abs(span)*.39;
    const peak = from ? Math.min(93,44 + Math.abs(span)*.32) : 95;
    const arc = from ? peak : 15;
    const lift = from ? 0 : peak;
    const dots = [];
    // The circles never overlap. Reuse short paths grouped by opacity rather
    // than submitting hundreds of tiny fills per frame on a phone.
    const levels = 32;
    const bands = Array.from({length:levels}, () => []);
    for (let i=-17;i<=17;i++) {
      for (let j=-14;j<=6;j++) {
        const x = i*4.5, v = j*4.5, r = Math.hypot(x,v);
        if (r < 13 || r > 77 || end+x < 2 || end+x > box.width-2) continue;
        // Dots fade out at the polished rim. A little spray breaks the surface.
        const softness = clamp((box.height*.52-Math.abs(v))/9);
        dots.push({ x:end+x, y:y+v, r, size:0, mask:(.29+.71*softness)*clamp((77-r)/28) });
      }
    }
    canvas.hidden = false;
    nav.setAttribute('data-flying','');
    to.setAttribute('data-off','');
    let landed = false;
    function dot(x,y,size,opacity) {
      ctx.globalAlpha = opacity;
      ctx.beginPath();
      ctx.arc(x,y,size,0,Math.PI*2);
      ctx.fill();
    }
    function paint(time) {
      startAt ??= time;
      const elapsed = time-startAt;
      ctx.clearRect(0,0,box.width,height);
      // Plot the trajectory in time, not frame numbers. Vary the distance
      // between beads with velocity, so they fan out on the downward stroke.
      const p = elapsed/duration;
      for (let k=13;k>=0;k--) {
        const f = p-k*.009;
        if (f < 0 || f > 1) continue;
        const t = k/14;
        const px = begin+span*f;
        const py = y - lift*(1-f*f) - 4*arc*f*(1-f);
        const a = clamp((1-f)*19)*clamp(.35+f*8);
        const size = (1-t)**1.45*4.95+.45;
        if (!k) {
          dot(px,py,12,.08*a);
          dot(px,py,8,.16*a);
        }
        dot(px,py,size,a*(1-t*.62));
      }
      const impact = (elapsed-duration)/520;
      if (impact >= 0) {
        if (!landed) {
          landed = true;
          select(to);
          to.removeAttribute('data-off');
          bounce = to.querySelector('svg').animate?.([
            { scale: '1.13 .8', translate: '0 2px' },
            { scale: '.97 1.13', translate: '0 -3px', offset:.3 },
            { scale: '1.02 .97', translate: '0 0', offset:.64 },
            { scale: '1', translate: '0 0' }
          ], { duration: 385, easing:'ease-out' });
        }
        const phase = clamp(impact);
        const radius = 10 + 69*(1-(1-phase)**2);
        const fade = levels * (1-phase*phase);
        for (const point of dots) {
          const wave = 1-Math.abs(point.r-radius)/17;
          if (wave <= .01) continue;
          const level = Math.round(point.mask * wave * fade);
          if (!level) continue;
          point.size = .35 + wave*1.24;
          bands[level-1].push(point);
        }
        for (let i=0;i<levels;i++) {
          const band = bands[i];
          if (!band.length) continue;
          ctx.globalAlpha = (i+1)/levels;
          ctx.beginPath();
          for (const {x,y,size} of band) {
            ctx.moveTo(x+size,y);
            ctx.arc(x,y,size,0,Math.PI*2);
          }
          ctx.fill();
          band.length = 0;
        }
      }
      if (impact < 1) scheduled = requestAnimationFrame(paint);
      else {
        canvas.hidden = true;
        nav.removeAttribute('data-flying');
        startAt = undefined;
      }
    }
    scheduled = requestAnimationFrame(paint);
  }

  // No timer or click delay before following a URL. The receiving document
  // knows the previous slot even on browsers without native view transitions.
  nav.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || link.hasAttribute('download') || reduce.matches) return;
    if (link.pathname === location.pathname && link.hash) {
      hop(current, link);
      return;
    }
    try {
      sessionStorage.setItem(token, JSON.stringify({
        source: items.indexOf(current), path: link.pathname, stamp: Date.now()
      }));
    } catch { /* Native navigation still works in private browsing. */ }
  });
  function arrive(note) {
    if (!current || document.documentElement.hasAttribute('data-cover') || dialog?.open) return;
    hop(note ? items[note.source] : null, current);
  }
  let note;
  try {
    note = JSON.parse(sessionStorage.getItem(token));
    sessionStorage.removeItem(token);
  } catch { /* No cross-document hint. */ }
  if (note && note.path === location.pathname && Number.isInteger(note.source) &&
      note.source >= -1 && note.source < items.length && Date.now()-note.stamp < 4500) {
    arrive(note);
  } else if (!document.referrer && location.hash === '#posts') {
    arrive();
  }
  document.addEventListener('jinghai:entered', () => arrive());
  dialog?.addEventListener('beforetoggle', e => {
    if (e.newState === 'open') {
      nav.removeAttribute('data-tucked');
      hop(current,search);
    }
  });
  dialog?.addEventListener('close', () => hop(search,current));
  function stop() {
    reset();
    select(dialog?.open ? search : current);
  }
  window.addEventListener('pagehide', stop);
  // Browser chrome and the keyboard often resize only the viewport height.
  window.addEventListener('resize', () => {
    if (nav.hasAttribute('data-flying') &&
        (innerWidth !== layoutWidth || compact !== (innerHeight <= 460))) stop();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  reduce.addEventListener?.('change',stop);
})();
