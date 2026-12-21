// Coordinates below match the two 1672 × 941 background plates.
(() => {
  const root = document.documentElement;
  const cover = document.querySelector('.cover-art .sea-light');
  const sea = document.querySelector('.seascape .sea-light');
  if (!cover || !sea || !window.IntersectionObserver || !window.ResizeObserver) return;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const pause = document.querySelector('.sea-toggle');
  const visible = new Set();
  const width = 1672, height = 941;
  let active, water, renderer, previous, request, time = 0;
  let lastLayout;
  let arriving = false;

  // Both paintings now have the same headland and horizon. Follow the
  // seaward edge of the outcrops; the foam beyond that line stays attached.
  const horizon = 639;
  const shore = [[horizon,1292],[655,1240],[668,1225],[676,1164],[690,1103],[701,1057],
    [710,1000],[727,968],[735,934],[742,952],[748,1060],[758,1097],[770,1235],
    [781,1311],[798,1287],[813,1264],[824,1318],[843,1462],[857,1620],[868,1672],[962,1672]];
  const day = {
    horizon, reflection: 932,
    ring: 'M983 634 C928 634 899 597 899 541 899 418 1045 308 1105 263 1154 227 1283 158 1378 158 ' +
      '1442 158 1477 192 1477 234 1477 356 1301 483 1240 528 1172 579 1030 634 983 634'
  };
  const night = {
    horizon, reflection: 924,
    ring: 'M995 637 C932 637 894 600 894 539 894 421 1007 309 1105 236 1180 180 1298 134 1359 134 ' +
      '1445 134 1474 188 1474 232 1474 346 1356 460 1267 526 1202 575 1083 637 995 637'
  };
  function coast(y) {
    let i = 1;
    while (i < shore.length - 1 && y > shore[i][0]) i++;
    const [a, x] = shore[i - 1], [b, z] = shore[i];
    return x + (z - x) * (y - a) / (b - a);
  }

  // Rasterize once at display density. Only opacity changes during a breath.
  function drawRing(canvas, view) {
    const { w, h, x, y, scale, plate } = view;
    // A small translucent layer avoids recompositing the entire sky and
    // re-blurring the navigation bar on every frame of the light cycle.
    const left = w <= 440 ? 0 : Math.max(0, Math.floor(x + 835 * scale));
    const right = w <= 440 ? w : Math.min(w, Math.ceil(x + 1530 * scale));
    const top = Math.max(0, Math.floor(y + 85 * scale), canvas === sea ? (w > 660 ? 80 : 64) : 0);
    const bottom = Math.min(h, Math.ceil(y + (plate.horizon + 5) * scale));
    const cw = Math.max(1, right - left), ch = Math.max(1, bottom - top);
    const ratio = Math.min(devicePixelRatio, 3, Math.sqrt(1800000 / (cw * ch)));
    Object.assign(canvas.style, { left: left + 'px', top: top + 'px', width: cw + 'px', height: ch + 'px' });
    canvas.width = Math.round(cw * ratio);
    canvas.height = Math.round(ch * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof Path2D === 'undefined') return;
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, (x - left) * ratio, (y - top) * ratio);
    const path = new Path2D(plate.ring);
    const tone = plate === night ? '193,249,255,' : '255,241,216,';
    for (const [size, alpha] of [[72,.02],[52,.035],[34,.055],[23,.072],[15,.11],[9,.16],[5,.26],[1.2,.87]]) {
      ctx.strokeStyle = 'rgba(' + tone + alpha + ')';
      ctx.lineWidth = size;
      ctx.stroke(path);
    }
    const center = plate.reflection;
    const reflection = ctx.createRadialGradient(center, plate.horizon, 1, center, plate.horizon, 108);
    reflection.addColorStop(0, 'rgba(255, 255, 240, .68)');
    reflection.addColorStop(1, 'rgba(169, 248, 235, 0)');
    ctx.fillStyle = reflection;
    ctx.fillRect(center - 108, plate.horizon - 108, 216, 112);
  }

  // Project a grid onto the ocean plane. The bottom of the image is closer
  // to the camera. Attenuate waves smaller than the grid spacing offshore.
  const vertex = `#version 300 es
    layout(location=0) in vec3 grid;
    uniform vec4 bounds;
    uniform float horizon, seconds, reflectionX;
    out vec2 uv;
    out vec4 light;
    const float f = 1100.0;
    const float eye = 4.0;
    vec2 orbit = vec2(0.);

    void swell(vec2 point, float projected, vec2 dir, float lengthM, float amp,
               float phase, inout vec3 water) {
      float k = 6.2831853 / lengthM;
      float angle = k * dot(point, dir) - sqrt(9.81 * k) * seconds * .72 + phase;
      float height = amp * smoothstep(8.0, 24.0, lengthM * projected);
      vec2 drift = dir * (height * cos(angle));
      orbit += drift;
      water += vec3(height * sin(angle), k * drift);
    }
    void main() {
      vec2 p = grid.xy;
      float invZ = (p.y - horizon + 20.0) / (f * eye);
      vec2 point = vec2((p.x - 836.0) / f, 1.0) / invZ;
      float projected = f * eye * invZ * invZ;
      vec3 wave = vec3(0.);
      swell(point, projected, vec2(.245,-.97), 12.6, .052, 0.5, wave);
      swell(point, projected, vec2(-.47,-.883), 7.3, .035, 2.1, wave);
      swell(point, projected, vec2(.65,-.76), 4.4, .024, 4.8, wave);
      swell(point, projected, vec2(-.18,-.984), 2.4, .015, 1.7, wave);
      swell(point, projected, vec2(.79,-.61), 1.3, .008, 2.9, wave);
      swell(point, projected, vec2(-.52,-.854), .87, .004, 4.3, wave);
      vec3 normal = normalize(vec3(-wave.y, 1., -wave.z));
      vec3 view = normalize(vec3(836.-p.x, p.y-horizon+20., -f));
      vec3 ray = reflect(-view, normal);
      float gleam = max(0., 1. - abs(ray.x - (reflectionX - 836.) / f) * 7.);
      light = vec4(clamp(-wave.z * 5., -.48, .48),
                   smoothstep(.016,.098,-wave.z) * gleam * gleam, grid.z,
                   smoothstep(.009,.079,wave.x) * smoothstep(.02,.092,-wave.z));
      uv = p / vec2(1672.,941.);
      // Horizontal orbital motion steepens the advancing faces. Project the
      // displacement with the same perspective as the undisturbed grid.
      orbit *= .62;
      vec2 drift = vec2(orbit.x, -wave.x) - (p - vec2(836.,horizon-20.)) * (orbit.y / f);
      drift.x *= smoothstep(0., 52., min(p.x, 1672. - p.x));
      p += f * invZ * drift * grid.z;
      vec2 clip = (p - bounds.xy) / bounds.zw;
      gl_Position = vec4(clip.x * 2.0 - 1.0, 1.0 - clip.y * 2.0, 0., 1.);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    uniform sampler2D ocean;
    uniform float night, breath;
    in vec2 uv;
    in vec4 light;
    out vec4 color;
    void main() {
      vec3 base = texture(ocean, uv).rgb;
      float daylight = 1. - night;
      float face = light.x;
      vec3 sky = mix(vec3(.78,.97,1.),vec3(.36,.72,.78),night);
      vec3 lit = base * (1. + face * (.41 - daylight * .22));
      lit += sky * max(0., face) * (.195 - daylight * .065);
      // Use the bright ridges of the painted water to break the reflection
      // into fine glints. No extra texture or per-pixel noise pass is needed.
      float ridge = smoothstep(.12 + daylight * .33, .57 + daylight * .28, base.g);
      vec3 halo = mix(vec3(1.,.83,.57),vec3(.84,1.,.97),night);
      lit += halo * light.y * (.14 + .46 * ridge) * (.76 + .45 * breath);
      vec3 foam = mix(vec3(.87,.99,1.),vec3(.06,.94,1.),night);
      lit += foam * light.w * (.035 + ridge * (.085 + .18 * night));
      float alpha = smoothstep(0.,1.,light.z);
      color = vec4(clamp(lit,0.,1.) * alpha, alpha);
    }`;

  // Each vertex has two coordinates in the plate and a weight that fades
  // the motion before the rocks. The same mesh is reused for every frame.
  function mesh() {
    const columns = 112, rows = 72;
    const vertices = new Float32Array((columns + 1) * (rows + 1) * 3);
    const indices = new Uint16Array(columns * rows * 6);
    const offsets = new Uint32Array(columns + 1);
    const shoreline = new Float32Array(rows + 1);
    let v = 0, i = 0;
    for (let row = 0; row <= rows; row++) {
      const y = horizon + (height + 18 - horizon) * row / rows;
      const bank = coast(y);
      shoreline[row] = bank;
      for (let col = 0; col <= columns; col++) {
        const x = width * col / columns;
        vertices[v++] = x;
        vertices[v++] = y;
        vertices[v++] = Math.max(0, Math.min(1, (bank - x - 12) / 60, (y - horizon) / 29));
      }
    }
    // Keep each column contiguous. A portrait view can skip the vertices
    // of invisible waves without rebuilding this grid during the transition.
    for (let col = 1; col <= columns; col++) {
      const x = width * col / columns;
      for (let row = 1; row <= rows; row++) {
        if (x > shoreline[row] + 115) continue;
        const d = row * (columns + 1) + col, a = d - columns - 2;
        indices[i++] = a; indices[i++] = a + 1; indices[i++] = d;
        indices[i++] = d; indices[i++] = d - 1; indices[i++] = a;
      }
      offsets[col] = i;
    }
    return { vertices, indices: indices.subarray(0, i), columns, offsets };
  }

  const pulse = seconds => .5 - .5 * Math.cos(seconds * (2 * Math.PI / 8.4));

  function oceanGL(canvas) {
    if (!window.WebGL2RenderingContext) return;
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('Sea surface unavailable', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }
    gl.useProgram(program);
    const uniform = name => gl.getUniformLocation(program, name);
    const clock = uniform('seconds');
    const glow = uniform('breath');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    const grid = mesh();
    gl.uniform1f(uniform('horizon'), horizon);
    gl.bufferData(gl.ARRAY_BUFFER, grid.vertices, gl.STATIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.indices, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    let current, ready = false, first = 0, count = 0;
    return {
      resize({ plate, x, y, scale, w, h, top }) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform4f(uniform('bounds'), -x / scale, (top - y) / scale, w / scale, (h - top) / scale);
        const step = width * scale / grid.columns;
        first = grid.offsets[Math.max(0, Math.floor(-x / step) - 1)];
        count = grid.offsets[Math.min(grid.columns, Math.ceil((w-x) / step) + 1)] - first;
        if (current === plate) return;
        current = plate;
        ready = false;
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(uniform('reflectionX'), plate.reflection);
        gl.uniform1f(uniform('night'), plate === night ? 1 : 0);
        // Reuse the exact image requested by the matching media preload.
        const mode = plate === night ? 'dark' : 'light';
        const link = document.querySelector('link[as="image"][media="(prefers-color-scheme: ' + mode + ')"]');
        const image = new Image();
        image.onload = () => {
          if (current !== plate || gl.isContextLost()) return;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          ready = true;
        };
        image.src = link.href;
      },
      draw(seconds) {
        if (!ready || !count) return;
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(clock, seconds);
        gl.uniform1f(glow, pulse(seconds));
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, first * grid.indices.BYTES_PER_ELEMENT);
      }
    };
  }

  // On devices without WebGL, project a small set of moving wave crests.
  // Each has a shaded trough and a fine specular ridge facing the light.
  function ocean2D(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let plate;
    return {
      resize(view) {
        plate = view.plate;
        const rx = canvas.width / view.w, ry = canvas.height / (view.h - view.top);
        ctx.setTransform(view.scale * rx, 0, 0, view.scale * ry, view.x * rx, (view.y - view.top) * ry);
      },
      draw(seconds) {
        ctx.clearRect(0, plate.horizon - 2, width, height - plate.horizon + 4);
        const breath = pulse(seconds);
        for (let i = 1; i <= 88; i++) {
          const z = 1 - (i * .618034 + seconds * .043) % 1;
          const depth = 1 / (1 + z * 7);
          const x = (i * 317) % width + Math.sin(i + seconds * .69) * 12;
          const y = plate.horizon + depth * 316 - 30 + depth * 6 * Math.sin(i + seconds);
          const fade = Math.min(1, (coast(y) - x) / 90, (1 - z) * 7, z * 20);
          if (fade <= 0) continue;
          const span = (60 + (i % 7) * 15) * depth;
          const lift = depth * (2 + 3 * Math.sin(seconds * 1.6 + i));
          const gleam = Math.max(0, 1 - Math.abs(x - plate.reflection) / 120);
          ctx.globalAlpha = fade * (.09 + .07 * Math.sin(i + seconds * 1.7)) * (1 + breath * gleam);
          for (const sign of [-1, 1]) {
            ctx.fillStyle = sign === 1 ? (plate === night ? '#80f6ff' : '#fff1d6') : '#032134';
            ctx.beginPath();
            ctx.moveTo(x - span, y);
            ctx.quadraticCurveTo(x, y - lift, x + span, y);
            ctx.quadraticCurveTo(x, y - lift - sign * depth * 8, x - span, y);
            ctx.fill();
          }
        }
      }
    };
  }

  // One renderer follows the active view. Only the visible water gets a
  // per-frame buffer, leaving the sky, cliffs and type at their native scale.
  function makeRenderer() {
    water = document.createElement('canvas');
    renderer = oceanGL(water);
    if (!renderer) {
      water = document.createElement('canvas');
      renderer = ocean2D(water);
    }
    water.className = 'sea-water';
    water.addEventListener('webglcontextlost', () => {
      // Keep the CSS backdrop and fall back without rebuilding the page.
      water.remove();
      water = document.createElement('canvas');
      water.className = 'sea-water';
      renderer = ocean2D(water);
      lastLayout = null;
      sync();
    }, { once: true });
  }

  function frame(now) {
    if (previous !== undefined) time += Math.min(50, now - previous) / 1000;
    previous = now;
    renderer.draw(time);
    window.jinghaiSky?.tick?.(time);
    request = requestAnimationFrame(frame);
  }

  function waterWindow(layer, view) {
    // The portrait cover is wider than the screen. Use the union of the
    // two camera windows, with a margin for rounding and wave displacement.
    const {w,scale,x} = view;
    const target = sea.parentElement;
    if (layer !== cover.parentElement || w <= innerWidth || !target.clientWidth) return view;
    const fit = Math.max(target.clientWidth / width, target.clientHeight / height);
    const anchor = Number(getComputedStyle(target).getPropertyValue('--sea-x') || .5);
    const start = -layer.offsetLeft;
    const end = x + (width - target.clientWidth / fit) * anchor * scale;
    const left = Math.max(0,Math.floor(Math.min(start,end))-14);
    const right = Math.min(w,Math.ceil(Math.max(start+innerWidth,end+target.clientWidth*scale/fit))+14);
    if (right <= left) return view;
    return { ...view, x:x-left, w:right-left, left };
  }

  function sync() {
    const next = root.hasAttribute('data-cover') ? cover : sea;
    const still = reduced.matches || root.hasAttribute('data-still');
    const layer = next.parentElement;
    const running = !arriving && !document.hidden && !still && visible.has(layer);
    const handover = running && active && active !== next;
    if (!running) {
      cancelAnimationFrame(request);
      request = previous = undefined;
      water?.remove();
      window.jinghaiSky?.pause();
    }
    if (active && (!running || handover)) {
      active.width = 0;
      active = lastLayout = null;
    }
    if (!running) return;
    const w = layer.clientWidth, h = layer.clientHeight;
    if (!w || !h) return;
    const plate = dark.matches ? night : day;
    const layout = [w, h, innerWidth, devicePixelRatio, plate === night].join('/');
    if (layout === lastLayout) return;
    lastLayout = layout;
    // Both paintings share one clock, including the glint on the ring.
    if (!active) next.style.animationDelay = -(time % 8.4) + 's';
    active = next;
    const style = getComputedStyle(layer);
    const scale = Math.max(w / width, h / height);
    const x = (w - width * scale) * Number(style.getPropertyValue('--sea-x') || .5);
    const y = (h - height * scale) * Number(style.getPropertyValue('--sea-y') || .5);
    const top = Math.max(0, Math.floor(y + scale * plate.horizon));
    const view = { w, h, plate, scale, x, y, top, coast };
    drawRing(active, view);
    window.jinghaiSky?.draw(active, view, plate === night);
    if (!water) makeRenderer();
    if (!renderer || top >= h) {
      cancelAnimationFrame(request);
      request = previous = undefined;
      water.remove();
      return;
    }
    const area = waterWindow(layer,view);
    const ratio = Math.min(devicePixelRatio, 2.75, Math.sqrt(1600000 / (area.w * (h - top))));
    const pixelsX = Math.round(area.w * ratio), pixelsY = Math.round((h - top) * ratio);
    if (water.width !== pixelsX) water.width = pixelsX;
    if (water.height !== pixelsY) water.height = pixelsY;
    water.style.left = (area.left || 0) + 'px';
    water.style.width = area.w + 'px';
    water.style.height = h - top + 'px';
    if (water.parentNode !== layer) layer.append(water);
    renderer.resize(area);
    // Resizing clears a canvas. Paint the last water phase before the next RAF.
    if (handover) renderer.draw(time);
    if (request === undefined) request = requestAnimationFrame(frame);
  }

  const updateControl = () => {
    const label = root.hasAttribute('data-still') ? '播放海景动效' : '暂停海景动效';
    pause.setAttribute('aria-label', label);
    pause.title = label;
    pause.hidden = reduced.matches;
  };
  try {
    root.toggleAttribute('data-still', localStorage.getItem('jinghai-still') === '1');
  } catch { /* Also works without storage. */ }
  pause.addEventListener('click', () => {
    const still = root.toggleAttribute('data-still');
    try { localStorage.setItem('jinghai-still', still ? '1' : '0'); } catch {}
    updateControl();
  });
  updateControl();
  reduced.addEventListener('change', updateControl);
  const view = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    sync();
  });
  const size = new ResizeObserver(sync);
  for (const layer of [cover.parentElement, sea.parentElement]) {
    view.observe(layer);
    size.observe(layer);
  }
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-cover', 'data-still'] });
  // On return the transition already composites the entire landscape.
  // Start the ocean after it settles, away from the card's first moving frames.
  window.addEventListener('pagereveal', event => {
    const transition = event.viewTransition;
    if (!transition || root.hasAttribute('data-cover') || renderer) return;
    arriving = true;
    function resume() {
      arriving = false;
      sync();
      if (!active || reduced.matches) return;
      for (const layer of active.parentElement.querySelectorAll('.sea-water, .sky-window')) {
        layer.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      }
    }
    transition.finished.then(resume, resume);
  });
  for (const query of [dark, reduced]) query.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', sync);
})();
