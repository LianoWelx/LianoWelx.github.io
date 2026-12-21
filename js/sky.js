// Everything is anchored in the coordinates of the original sky, including
// during cover handoff. The sea clock drives the fabric, sparks and aurora.
(() => {
  if (!Element.prototype.animate) return;
  const frame = document.createElement('span');
  const field = document.createElement('span');
  frame.className = 'sky-window';
  field.className = 'sky-field';
  frame.append(field);
  let current;
  const animations = [];
  function add(name) {
    const el = document.createElement('span');
    el.className = name;
    field.append(el);
    return el;
  }
  function loop(el, frames, duration, phase = 0, easing = 'linear') {
    animations.push(el.animate(frames, { duration, easing, delay: -duration * phase, iterations: Infinity }));
  }

  // Sample the arc just once per painting. Tangents are unwrapped so the
  // highlight never flips direction when it crosses the top of the ring.
  function glint(outline) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    if (!path.getTotalLength) return;
    path.setAttribute('d', outline);
    const length = path.getTotalLength();
    const points = [];
    let angle = -Math.PI;
    for (let i = 0; i <= 96; i++) {
      const at = length * i / 96;
      const point = path.getPointAtLength(at);
      const a = path.getPointAtLength(Math.max(0, at - 3));
      const b = path.getPointAtLength(Math.min(length, at + 3));
      const delta = Math.atan2(b.y - a.y, b.x - a.x) - angle;
      angle += Math.atan2(Math.sin(delta), Math.cos(delta));
      const opacity = Math.min(1, i / 6, (96 - i) / 6) * (.77 + .18 * Math.sin(i * .29));
      points.push({ opacity, transform: 'translate(' + point.x + 'px,' + point.y + 'px) rotate(' + angle + 'rad)' });
    }
    const head = add('arc-glint');
    loop(head, points, period, orbitPhase);
    const tail = add('arc-trail');
    loop(tail, points, period, orbitPhase-.038);
  }

  function stars() {
    const points = [[823,76],[969,232],[1589,54],[1370,72],[1094,78],[1157,162],[938,387],[438,153],[547,280],[632,97],[799,231],[1032,142],[1168,96],
      [1225,309],[1279,264],[1156,402],[1528,350],[882,382],[254,214]];
    points.forEach(([x, y], i) => {
      const star = add('sky-star');
      star.style.left = x + 'px';
      star.style.top = y + 'px';
      loop(star, [
        { opacity: .11, transform: 'scale(.54)' },
        { opacity: .86, transform: 'scale(1.05)' },
        { opacity: .11, transform: 'scale(.54)' }
      ], 2350 + i % 5 * 619, i * .618 % 1, 'ease-in-out');
    });
  }

  function gulls() {
    // Wingbeats are interspersed with longer glides. The birds bank and
    // gain a little height independently while the flock crosses the bay.
    [[0,0,.81],[52,-27,.59],[-63,-10,.48]].forEach(([x, y, k], i) => {
      const bird = add('sky-gull');
      bird.innerHTML = '<svg viewBox="0 0 38 24"><path d="M16 14Q18 11 22 13L25 13.8 22 14Q20 17 16 15L13 16Z"/>' +
        '<g class="wing"><path d="M19 15Q11 8 0 7C6 6 14 7 20 13Z"/>' +
        '<path d="M18 14C24 6 32 5 38 6Q26 8 20 15Z"/></g></svg>';
      const route = [[-85,439,0],[364,398,.7],[720,446,.76],[984,426,.82],[1340,356,.72],[1730,314,0]];
      loop(bird, route.map(([u,v,opacity], j) => ({
        transform: 'translate(' + (u+x) + 'px,' + (v+y+Math.sin(j+i)*13) + 'px) rotate(' +
          (Math.cos(i+j)*9) + 'deg) scale(' + k + ')', opacity
      })), 32300, .57);
      const stroke = (offset, scale) => ({ offset, transform: 'scaleY(' + scale + ')', easing: 'ease-in-out' });
      loop(bird.querySelector('.wing'), [
        stroke(0,.53),stroke(.09,1.24),stroke(.18,-.72),stroke(.27,1.13),stroke(.36,-.54),
        stroke(.45,.76),stroke(.56,.45),stroke(.76,.68),stroke(1,.53)
      ], 3720 + i * 273, i * .24);
    });
  }

  // Clouds are independent translucent volumes in the valleys. Keep the
  // peaks sharp, and let a common breeze travel out from the promontory.
  function mountains(night) {
    const clouds = [[-36,516,361,104,31],[198,545,514,94,42],[512,581,326,65,29],[1400,532,319,86,37]];
    clouds.forEach(([x,y,w,h,duration], i) => {
      const fog = add('valley-fog');
      Object.assign(fog.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      const glow = night ? .41 : .69;
      const state = (u,v,k,a) => ({
        transform: 'translate(' + u + 'px,' + v + 'px) scale(' + k + ')', opacity: a * glow
      });
      loop(fog, [state(85,5,.7,0), state(22,-4,.94,.87), state(-32,3,1.12,1), state(-135,-8,1.23,0)],
        duration * 1000, [.37,.55,.23,.65][i]);
    });
    if (night) return;
    for (const [x,y] of [[275,496],[49,481],[590,535]]) {
      const fire = add('peak-light');
      fire.style.left = x + 'px';
      fire.style.top = y + 'px';
      loop(fire, [{opacity:.04,transform:'scale(.5)'},{opacity:.52,transform:'scale(1.1)'},
        {opacity:.04,transform:'scale(.5)'}], 13700, x / 830, 'ease-in-out');
    }
  }

  // The light reaches the horizon in phase with the orbit. The ocean
  // itself carries its reflection on wave crests below that point.
  const period = 10800, orbitPhase = .76;
  function wake(night) {
    const glow = add('orbit-foot');
    glow.style.left = (night ? 928 : 936) + 'px';
    glow.style.top = current.horizon + 'px';
    const pulse = (offset,opacity,k) => ({offset,opacity,transform:'scale('+k+')'});
    loop(glow,[pulse(0,.87,1),pulse(.056,1,1.27),pulse(.23,.08,.91),pulse(.89,.17,.72),pulse(1,.87,1)],
      period, orbitPhase);
  }

  // The lantern catches the wind a beat after the fabric. Small canvas
  // coordinates stay in the source painting's space, even during zoom.
  function surface(name, x, y, width, height, density) {
    if (!window.CanvasRenderingContext2D) return;
    const canvas = document.createElement('canvas');
    canvas.className = name;
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    Object.assign(canvas.style, {left:x+'px', top:y+'px', width:width+'px', height:height+'px'});
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    field.append(canvas);
    ctx.scale(density,density);
    return ctx;
  }

  function traveller(night) {
    const lamp = add('lantern-glow');
    const glimmer = Array.from({ length: 53 }, (_, i) => {
      const t = i / 52 * Math.PI * 2;
      const a = .57 + .19*Math.sin(t*3) + .12*Math.sin(t*7+.48) + .08*Math.sin(11*t);
      return {opacity:night ? a : a*.42,transform:'scale('+(.81+a*.42)+')'};
    });
    loop(lamp,glimmer,5200);
    const ctx = surface('wind-scarf',1292,526,128,90,2);
    if (!ctx) return;
    const silk = ctx.createLinearGradient(12,0,64,0);
    silk.addColorStop(0,'#eb8442');
    silk.addColorStop(.36,'#b6481f');
    silk.addColorStop(.84,'#ffb353');
    silk.addColorStop(1,'#ac5424');
    const lower = new Float32Array(20);
    return t => {
      ctx.clearRect(0,0,128,90);
      const gust = .55 + .26*Math.sin(1.42*t) + .18*Math.cos(t*2.42);
      // A travelling bending wave anchored at the collar, increasing in
      // amplitude toward the tip. The second ribbon lags behind the first.
      for (let side=1; side>=0; side--) {
        ctx.beginPath();
        const length = 38+7*gust-11*side;
        for (let i=0; i<=20; i++) {
          const u = i/20;
          const v = u*7-5.3*t+side*.78;
          const bend = Math.sin(v);
          const y = 29 + u*(7 + 9*side - gust*12 + 6*bend + 1.9*Math.sin(v*2.1));
          const width = (1.9-.65*u)*(1+.24*bend)*(side ? .77 : 1);
          ctx.lineTo(63-u*length,y-width);
          if (i < 20) lower[i] = y+width;
        }
        // The return edge uses exactly the same wave samples.
        for (let i=19; i>=0; i--) ctx.lineTo(63-i/20*length, lower[i]);
        ctx.closePath();
        ctx.fillStyle = side ? '#9f421d' : silk;
        ctx.fill();
      }
      if (!night) return;
      ctx.fillStyle = '#ffce77';
      for (let i=0; i<6; i++) {
        const life = (t*(.32+i*.013) + i*.383)%1;
        const x = 98-life*(13+5*gust)+Math.sin(life*9+i)*2.5;
        const y = 61-life*(24+i*3);
        ctx.globalAlpha = Math.sin(life*Math.PI)*.84;
        ctx.fillRect(x,y,1.45,1.45);
      }
      ctx.globalAlpha = 1;
    };
  }

  // Independently travelling folds of vertical light. The glow is low
  // frequency, so a modest backing surface suffices at high screen densities.
  function polarLights() {
    const density = .5, skew = -.48;
    const ctx = surface('polar-light',755,142,913,452,density);
    if (!ctx) return;
    const silk = ctx.createLinearGradient(0,0,0,-154);
    silk.addColorStop(0,'rgba(69,250,215,0)');
    silk.addColorStop(.09,'rgba(78,249,224,.81)');
    silk.addColorStop(.38,'rgba(31,191,250,.5)');
    silk.addColorStop(1,'rgba(85,100,247,0)');
    ctx.fillStyle = silk;
    const strands = Array.from({length:225}, (_,i) => {
      const x = i*3.55;
      return { x, left:202+.89*x, base:416-.25*x,
        driftSin:Math.sin(.014*x), driftCos:Math.cos(.014*x),
        liftSin:Math.sin(.008*x), liftCos:Math.cos(.008*x),
        gain:Math.sin(Math.PI*i/224)**1.5*(.65+.35*Math.cos(13.57*i)) };
    });
    return t => {
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
      // Separate the fixed spatial phases from time via the angle addition
      // formulas. All 225 rays share the same four samples on each frame.
      const sd = Math.sin(t*.61), cd = Math.cos(t*.61);
      const sl = Math.sin(t*.49), cl = Math.cos(t*.49);
      for (const ray of strands) {
        const {x,left,base,gain} = ray;
        const drift = ray.driftSin*cd + ray.driftCos*sd;
        const fold = Math.sin(.027*x + t*.87 + drift*1.7);
        const y = base + 26*drift + 12*fold + 24*(ray.liftCos*cl - ray.liftSin*sl);
        const h = density*(.76+.2*drift+.14*fold);
        // Density × shear × translation × height in one absolute matrix.
        // Nothing accumulates across rays or frames; no state stack needed.
        ctx.setTransform(density,0,skew*h,h,density*(left+skew*y),density*y);
        ctx.globalAlpha = gain*(.46 + .24*Math.cos(.05*x+fold+1.1*t));
        ctx.fillRect(0,-155,3.45,155);
      }
    };
  }

  // The clock is provided by the sea, including on low-power devices. Only
  // read the camera position on launch, never in the flight or ripple loops.
  const splashes = [];
  const hits = [];
  let clock = 0, nextStar = 1.6, sequence = 0;
  const root = document.documentElement;
  function clearSplashes() {
    for (const effect of splashes) effect.remove();
    hits.length = splashes.length = 0;
  }

  function cast(x, y, automatic = false) {
    if (!current || frame.hidden || !frame.isConnected || !window.jinghaiStarfall) return;
    const cover = frame.closest('.cover');
    const host = cover || frame;
    const view = host.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    const w = view.width || innerWidth, h = view.height || innerHeight;
    const scale = box.width / 1672;
    const left = box.left - view.left, top = box.top - view.top;
    const night = field.classList.contains('night');
    if (!scale || (!cover && view.top < -15)) return;
    if (automatic) {
      // Keep the path clear of the title and the traveller. Vary its origin
      // between passes, but keep the far reflection on visible water.
      const step = (sequence++ * .618) % 1;
      const mobile = w < 700;
      x = w * ((mobile ? .72 : .78) - .24*step);
      y = Math.max(cover ? 52 : 68, (top + current.horizon*scale) * (mobile ? .37 : .22) + step*h*.06);
      if (y >= top + current.horizon*scale - 60) return;
    }
    const effect = window.jinghaiStarfall({
      host, w, h, scale, left, top, clock, night, x, y, coast:coastline, horizon:current.horizon,
      reflection:current.reflection, strength:automatic ? (cover ? .9 : .6) : 1
    });
    if (!effect) return;
    if (splashes.length >= 3) splashes.shift().remove();
    splashes.push(effect);
    if (!automatic) nextStar = clock + 18;
  }

  function advance(time) {
    clock = time;
    const mode = root.dataset.cover;
    if (mode && mode !== 'open') {
      if (splashes.length) clearSplashes();
      return;
    }
    if (time >= nextStar && !splashes.length &&
        (field.classList.contains('night') || root.hasAttribute('data-watch'))) {
      nextStar = time + 18 + sequence % 4;
      cast(0,0,true);
    }
    if (!splashes.length) return;
    hits.length = 0;
    for (let i=0; i<splashes.length;) {
      const effect = splashes[i];
      if (effect.paint(time)) {
        hits.push(effect.hit);
        i++;
      } else {
        effect.remove();
        splashes.splice(i,1);
      }
    }
    return hits;
  }
  const watch = document.querySelector('.watch-sea');
  let watchMode;
  if (watch) {
    const cover = document.querySelector('.cover');
    const label = cover.getAttribute('aria-label');
    const text = watch.querySelector('span');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const hint = document.createElement('span');
    hint.className = 'watch-hint';
    hint.setAttribute('aria-hidden','true');
    hint.textContent = '轻点天空，落星入海';
    cover.append(hint);
    watch.hidden = false;
    let returnToList;
    watchMode = (on, onReturn) => {
      returnToList = onReturn;
      root.toggleAttribute('data-watch',on);
      watch.setAttribute('aria-pressed',String(on));
      watch.title = onReturn ? '返回文章列表' : on ? '返回封面' : '看海';
      watch.setAttribute('aria-label', watch.title);
      text.textContent = on ? '返回' : '看海';
      const enabled = !reduced.matches && !root.hasAttribute('data-still');
      hint.hidden = !enabled;
      cover.setAttribute('aria-label', on ? (enabled ? '轻点天空落星，点海面泛起涟漪，按 Esc 返回' : '看海，按 Esc 返回') : label);
      // Entering watch mode on the same cover keeps an airborne star alive.
      if (!on || onReturn) clearSplashes();
      if (!splashes.length) nextStar = clock + (on ? 1.6 : 14);
    };
    watch.addEventListener('click', () => {
      if (returnToList) return returnToList();
      watchMode(!root.hasAttribute('data-watch'));
    });
    window.addEventListener('keydown',event => {
      if (root.hasAttribute('data-watch') && event.key==='Escape') {
        if (returnToList) return returnToList();
        watchMode(false);
        watch.focus({ preventScroll: true });
      }
    });
    cover.addEventListener('click', event => {
      if (!root.hasAttribute('data-watch')) return;
      event.preventDefault();
      if (reduced.matches || root.hasAttribute('data-still') || root.dataset.cover === 'watching') return;
      hint.hidden = true;
      cast(event.detail ? event.clientX : innerWidth*.74, event.detail ? event.clientY : innerHeight*.4);
    });
    for (const event of ['hashchange','pagehide']) window.addEventListener(event,() => watchMode(false));
    window.addEventListener('resize', clearSplashes);
  }

  let scarf, aurora, coastline;

  window.jinghaiSky = {
    watchMode,
    clearSplashes,
    tick(time) {
      if (!frame.hidden) {
        scarf?.(time);
        aurora?.(time);
        return advance(time);
      }
    },
    draw(canvas, { plate, x, y, scale, coast }, night) {
      coastline = coast;
      clearSplashes();
      if (plate !== current) {
        current = plate;
        nextStar = clock + 1.6;
        for (const effect of animations.splice(0)) effect.cancel();
        field.replaceChildren();
        field.classList.toggle('night',night);
        mountains(night);
        aurora = night ? polarLights() : null;
        glint(plate.ring);
        wake(night);
        scarf = traveller(night);
        if (night) stars();
        else gulls();
      }
      field.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
      if (frame.parentNode !== canvas.parentNode) canvas.parentNode.append(frame);
      frame.hidden = false;
      for (const effect of animations) if (effect.playState === 'paused') effect.play();
    },
    pause() {
      clearSplashes();
      frame.hidden = true;
      for (const effect of animations) effect.pause();
    }
  };
})();
