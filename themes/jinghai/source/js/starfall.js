// A star and its reflection share an impact point in the ocean grid. All
// drawing coordinates below are CSS pixels relative to that point.
(() => {
  const clamp = (v, low = 0, high = 1) => Math.max(low, Math.min(v, high));

  // A fixed-size tile follows the head. Move it by whole CSS pixels, keeping
  // the fractional motion in the drawing, without resizing the backing store.
  function layer(parent, name, left, top, right, bottom) {
    const canvas = document.createElement('canvas');
    canvas.className = name;
    const w = Math.ceil(right - left), h = Math.ceil(bottom - top);
    const ratio = Math.min(devicePixelRatio, 2.5, Math.sqrt(680000 / (w * h)));
    canvas.width = Math.ceil(w * ratio);
    canvas.height = Math.ceil(h * ratio);
    Object.assign(canvas.style, { left:left+'px', top:top+'px', width:w+'px', height:h+'px' });
    parent.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rx = canvas.width/w, ry = canvas.height/h;
    ctx.lineCap = 'round';
    let lastX, lastY;
    function move(x, y) {
      const u = Math.round(x), v = Math.round(y);
      if (u !== lastX || v !== lastY) {
        lastX = u;
        lastY = v;
        canvas.style.transform = 'translate3d('+u+'px,'+v+'px,0)';
        ctx.setTransform(rx, 0, 0, ry, -(left+u)*rx, -(top+v)*ry);
      }
      ctx.clearRect(left+u-1,top+v-1,w+2,h+2);
    }
    return { ctx, canvas, move };
  }

  // Reuse one soft light profile at the nucleus, in the haze and on the spray.
  function palette(ctx, night) {
    const halo = ctx.createRadialGradient(0,0,0,0,0,1);
    halo.addColorStop(0, '#fff');
    halo.addColorStop(.065, '#fff9d9f0');
    halo.addColorStop(.19, night ? '#ffdf9f98' : '#ffbf64c9');
    halo.addColorStop(.43, night ? '#f3af5a40' : '#ff974359');
    halo.addColorStop(1, '#ffc07400');
    return (x, y, w, h, alpha) => {
      if (alpha <= .002) return;
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(w,h);
      ctx.fillStyle = halo;
      ctx.globalAlpha = clamp(alpha);
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    };
  }

  const across = p => 1-p*(.78+.22*p);
  const altitude = p => 1-p*(.19+.81*p);
  function flight(root, dx, dy, unit, night, room, duration) {
    // The accelerating arc has its longest visible tail just before impact.
    const lifetime = .16;
    const start = duration ? clamp(1-lifetime/duration) : 1;
    const tailX = dx*across(start), tailY = dy*altitude(start);
    const margin = 56 * unit;
    const left = Math.min(0,tailX)-margin, top = tailY-margin;
    // Don't let a low splash increase the height of the scrollable cover.
    const tile = layer(root, dy < 0 ? 'spark' : 'spray', left, top, Math.max(0,tailX)+margin, Math.min(room,margin));
    if (!tile) return;
    const { ctx } = tile;
    const glow = palette(ctx, night);
    const trail = (a,b,c,weight,color,alpha) => {
      ctx.beginPath();
      ctx.moveTo(a[0],a[1]);
      ctx.quadraticCurveTo(2*b[0]-(a[0]+c[0])/2, 2*b[1]-(a[1]+c[1])/2, c[0],c[1]);
      ctx.lineWidth = weight;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.stroke();
    };
    // The head accelerates downwards. Reconstruct the exact parabola swept
    // over the last fraction of a second, including after the head submerges.
    const at = p => [dx*across(p), dy*altitude(p)];
    // Droplets have slightly different launch speeds but the same gravity.
    const spray = Array.from({length: 14}, (_, i) => {
      const vx = Math.sin(i * 12.76 + 1.8) * (.33+(i%4)*.2);
      const vy = (.62 + .37 * Math.cos(i * 5.12)) * (1 - .42*Math.abs(vx));
      return { vx: vx * 94, vy: vy * 159, delay: .018*(i%4) };
    });
    function splash(age, power) {
      const flash = power * Math.exp(-age*7.6);
      glow(0,0,44*unit,9*unit,.74*flash);
      glow(0,-2*unit,22*unit,15*unit,.6*flash);
      if (age > .61) return;
      for (const drop of spray) {
        const t = age - drop.delay;
        const h = t * (drop.vy - 294*t);
        if (t <= 0 || h <= 0) continue;
        const x = unit*drop.vx*t, y = -unit*h*power*1.13;
        const a = Math.min(1, t*26, h*.7) * power * (1-t);
        const radius = (.67+drop.vy/190)*unit;
        glow(x,y,radius*3.3,radius*3.3,.48*a);
        ctx.globalAlpha = a;
        ctx.fillStyle = night ? '#fffbd9' : '#fff';
        ctx.fillRect(x-radius*.5,y,radius,radius*(1+Math.abs(drop.vy-588*t)/105));
      }
    }
    return (age, p, power) => {
      if (age >= .72) {
        if (!tile.canvas.hidden) tile.canvas.hidden = true;
        return;
      }
      if (tile.canvas.hidden) tile.canvas.hidden = false;
      const head = at(p);
      const [x,y] = head;
      tile.move(x,y);
      if (age >= 0) splash(age,power);
      if (age >= lifetime || !duration) return;
      const q = clamp(1+(age-lifetime)/duration);
      const end = at(q), mid = at((q+p)/2);
      const intensity = power * clamp(.24+p*5) * (1-clamp(age/lifetime))**2;
      const size = unit * (.64+.36*p);
      if (p > q) {
        const gradient = ctx.createLinearGradient(...end,...head);
        gradient.addColorStop(0,'#ffc57500');
        gradient.addColorStop(.4,night ? '#aaddff54' : '#ffbf7066');
        gradient.addColorStop(.86,'#ffedbfc9');
        gradient.addColorStop(1,'#ffffff');
        trail(end,mid,head,7*size,gradient,intensity*.13);
        trail(end,mid,head,1.5*size,gradient,intensity);
        // Flecks cool independently of the main trail, without random flicker.
        ctx.fillStyle = '#fff1bd';
        for (let i=1; i<=11; i++) {
          const u = (i*.618+p*3) % 1;
          const phase = p-(p-q)*u;
          const a = dx*across(phase), b = dy*altitude(phase);
          ctx.globalAlpha = intensity * Math.sin(Math.PI*u) * .79;
          ctx.fillRect(a + Math.sin(i*8)*u*6*size, b+u*2*size, 1.2*size, 1.2*size);
        }
      }
      if (age > 0) return;
      const flare = 1 + .35*clamp(1+age/.14);
      glow(x,y,32*size*flare,32*size*flare,intensity*(.7+.3*p));
      glow(x,y,21*size,2*size,intensity);
      glow(x,y,1.6*size,14*size,intensity*.8);
      ctx.fillStyle = '#fffef3';
      ctx.globalAlpha = intensity;
      ctx.beginPath();
      ctx.arc(x,y,2.25*size,0,Math.PI*2);
      ctx.fill();
    };
  }

  window.jinghaiStarfall = function({ host, left, top, scale, w, h, horizon, reflection, coast, night, x, y, strength, clock }) {
    const line = top + scale * horizon;
    const depth = Math.min(274, (h - line - 10) / scale);
    if (depth < 19 || !scale) return;
    const airborne = y < line;
    // Aim for open water in front of the headland in portrait crops. If a
    // finger lands on a rock, use the nearest point on the water side.
    const near = w < 700;
    const drop = airborne ? (near ? 166 : 124) + Math.sin(x*.013)*21 : (y-line)/scale;
    const targetY = clamp(drop, Math.min(depth,24), depth);
    const drift = Math.min(w*.245, .49*(line+targetY*scale-y));
    let targetX = x;
    if (airborne) {
      targetX += x < w*.37 ? drift : -drift;
      const beam = left + reflection * scale;
      // Don't lose the fleeting point of contact inside the halo's own glare.
      if (Math.abs(targetX-beam) < 94*scale) {
        targetX = beam + (beam < w*.35 ? 1 : -1)*94*scale;
      }
    }
    targetX = clamp(targetX, airborne ? w*.15 : 6, w-6);
    let best = Infinity, tx, ty;
    function project(z) {
      const bank = left + ((coast?.(horizon+z) ?? 1200) - (airborne ? 83 : 27))*scale;
      if (bank < 6) return;
      const u = Math.min(targetX,bank);
      const distance = (u-targetX)**2 + ((targetY-z)*scale*1.25)**2;
      if (distance < best) {
        best = distance;
        tx = u;
        ty = line+z*scale;
      }
    }
    project(targetY);
    if (best > 0) for (let z=16; z<=depth; z+=3) project(z);
    if (!Number.isFinite(best)) return;

    const dx = airborne ? x-tx : 0, dy = airborne ? y-ty : 0;
    const duration = airborne ? clamp(.49 + Math.sqrt(Math.hypot(dx,dy))*.036,.54,1.57) : 0;
    const unit = clamp(scale*(.87+(ty-line)/scale/640),.72,1.4);
    const node = document.createElement('span');
    node.className = 'star-drop';
    node.setAttribute('aria-hidden','true');
    node.style.left = tx + 'px';
    node.style.top = ty + 'px';
    host.prepend(node);
    const render = flight(node,dx,dy,unit,night,h-ty,duration);
    const hit = {
      x:(tx-left)/scale, y:(ty-top)/scale,
      radius: (airborne ? 166 : 131) * unit / scale,
      strength: strength*(airborne ? 1 : .59),
      age:-duration, mirrorX:0, mirrorY:0, radiance:0
    };
    return {
      hit,
      remove() { node.remove(); },
      paint(now) {
        const age = hit.age = now-clock-duration;
        if (age >= 2.3) return false;
        const p = age < 0 && duration ? clamp(1+age/duration) : 1;
        hit.mirrorX = hit.x + dx*across(p)/scale;
        hit.mirrorY = hit.y - dy*altitude(p)/scale;
        // A grazing reflection advances up the wave faces before contact.
        // Its energy then falls off much faster than the travelling waves.
        hit.radiance = hit.strength * (age < 0 ? clamp(p*2)*Math.exp(age*2.5)
          : .69*Math.exp(-age*7.2) + .41*Math.exp(-age*1.95));
        render?.(age, p, hit.strength);
        return true;
      }
    };
  };
})();
