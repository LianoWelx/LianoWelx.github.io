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
    const streak = (x, y, size, opacity, offset) => ({
      transform: 'translate(' + x + 'px,' + y + 'px) rotate(-32deg) scaleX(' + size + ')', opacity, offset
    });
    loop(add('sky-meteor'), [
      streak(1290,112,.1,0,0), streak(1180,181,.76,.72,.019),
      streak(976,309,1,.87,.046), streak(755,447,.35,0,.089), streak(755,447,.35,0,1)
    ], 21200, .92);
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

  // Project a light wake onto the foreshortened water. The bright part of
  // the orbit reaches the water just as the first ring forms.
  const period = 10800, orbitPhase = .76;
  function wake(night) {
    const glow = add('orbit-foot');
    glow.style.left = (night ? 928 : 936) + 'px';
    glow.style.top = current.horizon + 'px';
    const pulse = (offset,opacity,k) => ({offset,opacity,transform:'scale('+k+')'});
    loop(glow,[pulse(0,.87,1),pulse(.056,1,1.27),pulse(.23,.08,.91),pulse(.89,.17,.72),pulse(1,.87,1)],
      period, orbitPhase);
    for (let i=0; i<3; i++) {
      const ripple = add('tidal-ring');
      ripple.style.left = glow.style.left;
      ripple.style.top = (current.horizon + 9) + 'px';
      const ring = (offset, opacity, k, dy) => ({
        offset, opacity, transform: 'translateY('+dy+'px) scale('+k+')'
      });
      loop(ripple, [ring(0,0,.07,0),ring(.068,.72,.27,2),ring(.22,.34,.68,9),
        ring(.435,0,1.2,21),ring(1,0,1.2,21)],period,orbitPhase - i*.041);
    }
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
          const y = 29 + u*(7 + 9*side - gust*12 + 6*Math.sin(v) + 1.9*Math.sin(v*2.1));
          const width = (1.9-.65*u)*(1+.24*Math.sin(v))*(side ? .77 : 1);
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
        gain:Math.sin(Math.PI*i/224)**1.5*(.65+.35*Math.cos(13.57*i)) };
    });
    return t => {
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
      for (const {x,left,base,gain} of strands) {
        const drift = Math.sin(.014*x + t*.61);
        const fold = Math.sin(.027*x + t*.87 + drift*1.7);
        const y = base + 26*drift + 12*fold + 24*Math.cos(.008*x+t*.49);
        const h = density*(.76+.2*drift+.14*fold);
        // Density × shear × translation × height in one absolute matrix.
        // Nothing accumulates across rays or frames; no state stack needed.
        ctx.setTransform(density,0,skew*h,h,density*(left+skew*y),density*y);
        ctx.globalAlpha = gain*(.46 + .24*Math.cos(.05*x+fold+1.1*t));
        ctx.fillRect(0,-155,3.45,155);
      }
    };
  }

  // In the optional viewing mode a tap casts a single star. Compute its
  // trajectory once; playback uses transforms and needs no additional loop.
  const splashes = new Set();
  function clearSplashes() {
    for (const remove of splashes) remove();
  }
  function cast(x,y) {
    if (!current || frame.hidden || !frame.isConnected) return;
    const box = field.getBoundingClientRect();
    const scale = box.width / 1672;
    if (!scale) return;
    const sx = (x - box.left) / scale;
    const sy = (y - box.top) / scale;
    const water = current.horizon;
    const airborne = sy < water;
    const depth = airborne ? 85 : Math.min(278,Math.max(12,sy-water));
    const bank = (coastline?.(water+depth) ?? 1220) - 23;
    const tx = Math.max(26,box.left + scale*Math.min(bank, sx-(airborne ? 172 : 0)));
    const ty = Math.min(innerHeight-14,box.top + scale*(water + depth));
    const flight = airborne ? Math.min(1150,480+Math.hypot(tx-x,ty-y)*.88) : 0;
    if (splashes.size >= 3) splashes.values().next().value();
    const burst = document.createElement('span');
    burst.className = 'star-drop';
    burst.setAttribute('aria-hidden','true');
    document.body.append(burst);
    const effects = [];
    const remove = () => {
      splashes.delete(remove);
      for (const fx of effects) fx.cancel();
      burst.remove();
    };
    splashes.add(remove);
    const animate = (name, keys, duration, delay, easing='linear') => {
      const el = document.createElement('i');
      el.className = name;
      burst.append(el);
      const fx = el.animate(keys, { duration, delay, easing, fill:'both' });
      effects.push(fx);
      return fx;
    };
    const pose = (x,y,opacity,k=1,angle=0) => ({
      opacity, transform: 'translate('+x+'px,'+y+'px) rotate('+angle+'rad) scale('+k+')'
    });
    if (airborne) {
      const dx = tx-x, dy = ty-y;
      const keys = Array.from({length:25}, (_,i) => {
        const p = i/24;
        return pose(x+p*dx, y+dy*p*(.16+.84*p),Math.min(1,p*9),
          .12+.87*p,Math.atan2((.16+1.68*p)*dy,dx));
      });
      keys.push(pose(tx,ty,0,.04));
      animate('spark',keys,flight,0);
    }
    const size = Math.max(.55,Math.min(1.3,scale*(.7+depth/170)));
    for (let i=0; i<12; i++) {
      const v = 14+Math.sin(7.3*i)*9;
      const dx = Math.cos(i*2.4)*(17+2*i)*size;
      const keys = Array.from({length:15}, (_,n) => {
        const p = n/14;
        return pose(tx+p*dx,ty-4*v*size*p*(1-p),n===0 ? 0 : 1-p*p);
      });
      animate('drop',keys,335+v*11,flight);
    }
    for (let i=0; i<3; i++) {
      const fx = animate('ripple', [pose(tx,ty,0,.018),pose(tx,ty,.87,.19*size),
        pose(tx,ty+1,.39,.59*size),pose(tx,ty+3,0,size)],1480,flight+155*i,'cubic-bezier(.21,.58,.18,1)');
      if (i===2) fx.onfinish = remove;
    }
  }
  const watch = document.querySelector('.watch-sea');
  if (watch) {
    const cover = document.querySelector('.cover');
    const label = cover.getAttribute('aria-label');
    const root = document.documentElement;
    const text = watch.querySelector('span');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const hint = document.createElement('span');
    hint.className = 'watch-hint';
    hint.setAttribute('aria-hidden','true');
    hint.textContent = '轻点天空，落星入海';
    cover.append(hint);
    watch.hidden = false;
    function mode(on) {
      root.toggleAttribute('data-watch',on);
      watch.setAttribute('aria-pressed',String(on));
      text.textContent = on ? '返回' : '看海';
      const enabled = !reduced.matches && !root.hasAttribute('data-still');
      hint.hidden = !enabled;
      cover.setAttribute('aria-label', on ? (enabled ? '轻点天空落星，点海面泛起涟漪，按 Esc 返回' : '看海，按 Esc 返回') : label);
      if (!on) clearSplashes();
    }
    watch.addEventListener('click', () => mode(!root.hasAttribute('data-watch')));
    window.addEventListener('keydown',event => {
      if (root.hasAttribute('data-watch') && event.key==='Escape') {
        mode(false);
        watch.focus();
      }
    });
    cover.addEventListener('click', event => {
      if (!root.hasAttribute('data-watch')) return;
      event.preventDefault();
      if (reduced.matches || root.hasAttribute('data-still')) return;
      hint.hidden = true;
      cast(event.detail ? event.clientX : innerWidth*.74, event.detail ? event.clientY : innerHeight*.4);
    });
    for (const event of ['hashchange','pagehide']) window.addEventListener(event,() => mode(false));
    window.addEventListener('resize', clearSplashes);
  }

  let scarf, aurora, coastline;

  window.jinghaiSky = {
    tick(time) {
      if (!frame.hidden) {
        scarf?.(time);
        aurora?.(time);
      }
    },
    draw(canvas, { plate, x, y, scale, coast }, night) {
      coastline = coast;
      if (plate !== current) {
        current = plate;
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
