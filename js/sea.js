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

  const day = {
    horizon: 622,
    ring: 'M984 619 C933 619 907 594 907 543 907 450 1042 333 1111 281 1182 228 1292 163 1383 163 ' +
      '1427 163 1472 181 1472 232 1472 327 1347 431 1278 482 1217 527 1058 619 984 619',
    shore: [[622,1318],[645,1225],[671,1090],[696,992],[705,1196],[730,1320],[754,1245],
      [775,1560],[799,1463],[825,1280],[848,1180],[860,960],[883,822],[915,746],[952,675]]
  };
  const night = {
    horizon: 639,
    ring: 'M995 638 C936 638 896 608 896 548 896 421 1010 311 1105 241 1177 189 1272 136 1363 136 ' +
      '1430 136 1475 173 1475 239 1475 346 1347 465 1267 524 1199 574 1080 638 995 638',
    shore: [[639,1292],[662,1220],[679,1155],[701,1030],[713,959],[728,885],[735,824],
      [746,784],[764,1160],[780,1310],[818,1260],[847,1660],[952,1672]]
  };
  function coast(plate, y) {
    const edge = plate.shore;
    let i = 1;
    while (i < edge.length - 1 && y > edge[i][0]) i++;
    const [a, x] = edge[i - 1], [b, z] = edge[i];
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
    canvas.style.cssText = 'left:' + left + 'px;top:' + top + 'px;width:' + cw + 'px;height:' + ch + 'px';
    canvas.width = Math.round(cw * ratio);
    canvas.height = Math.round(ch * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof Path2D === 'undefined') return;
    ctx.setTransform(scale * ratio, 0, 0, scale * ratio, (x - left) * ratio, (y - top) * ratio);
    const path = new Path2D(plate.ring);
    for (const [size, alpha] of [[72,.02],[52,.035],[34,.055],[23,.072],[15,.11],[9,.16],[5,.26],[1.2,.87]]) {
      ctx.strokeStyle = 'rgba(200, 255, 247,' + alpha + ')';
      ctx.lineWidth = size;
      ctx.stroke(path);
    }
    const reflection = ctx.createRadialGradient(952, plate.horizon, 1, 952, plate.horizon, 108);
    reflection.addColorStop(0, 'rgba(255, 255, 240, .68)');
    reflection.addColorStop(1, 'rgba(169, 248, 235, 0)');
    ctx.fillStyle = reflection;
    ctx.fillRect(844, plate.horizon - 108, 216, 112);
  }

  // Project a grid onto the ocean plane. The bottom of the image is closer
  // to the camera. Attenuate waves smaller than the grid spacing offshore.
  const vertex = `#version 300 es
    layout(location=0) in vec3 grid;
    uniform vec4 bounds;
    uniform float horizon, seconds;
    out vec2 uv;
    out vec3 light;
    const float f = 1100.0;
    const float eye = 4.0;

    void swell(vec2 point, float projected, vec2 dir, float lengthM, float amp,
               float phase, inout vec3 water) {
      float k = 6.2831853 / lengthM;
      float angle = k * dot(point, dir) - sqrt(9.81 * k) * seconds * .72 + phase;
      float height = amp * smoothstep(8.0, 24.0, lengthM * projected);
      water += height * vec3(sin(angle), dir * k * cos(angle));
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
      vec3 normal = normalize(vec3(-wave.y, 1., -wave.z));
      vec3 view = normalize(vec3(836.-p.x, p.y-horizon+20., -f));
      vec3 ray = reflect(-view, normal);
      float gleam = max(0., 1. - abs(ray.x - .078) * 7.);
      light = vec3(clamp(-wave.z * 5., -.48, .48),
                   smoothstep(.032,.105,-wave.z) * gleam * gleam, grid.z);
      uv = p / vec2(1672.,941.);
      p.y -= f * invZ * wave.x * grid.z;
      vec2 clip = (p - bounds.xy) / bounds.zw;
      gl_Position = vec4(clip.x * 2.0 - 1.0, 1.0 - clip.y * 2.0, 0., 1.);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    uniform sampler2D ocean;
    uniform float night;
    in vec2 uv;
    in vec3 light;
    out vec4 color;
    void main() {
      vec3 base = texture(ocean, uv).rgb;
      float daylight = 1. - night;
      float face = light.x;
      vec3 sky = mix(vec3(.78,.97,1.),vec3(.36,.72,.78),night);
      vec3 lit = base * (1. + face * (.41 - daylight * .22));
      lit += sky * max(0., face) * (.195 - daylight * .065);
      lit += vec3(.91,1.,.95) * light.y * .44;
      float alpha = smoothstep(0.,1.,light.z);
      color = vec4(clamp(lit,0.,1.) * alpha, alpha);
    }`;

  // Each vertex has two coordinates in the plate and a weight that fades
  // the motion before the rocks. The same mesh is reused for every frame.
  function mesh(plate) {
    const columns = 100, rows = 58;
    const vertices = new Float32Array((columns + 1) * (rows + 1) * 3);
    const indices = new Uint16Array(columns * rows * 6);
    let v = 0, i = 0;
    for (let row = 0; row <= rows; row++) {
      const y = plate.horizon + (height + 10 - plate.horizon) * row / rows;
      const bank = coast(plate, y);
      for (let col = 0; col <= columns; col++) {
        const x = width * col / columns;
        vertices[v++] = x;
        vertices[v++] = y;
        vertices[v++] = Math.max(0, Math.min(1, (bank - x - 12) / 60, (y - plate.horizon) / 29));
        if (!row || !col || x > bank + 115) continue;
        const d = row * (columns + 1) + col, a = d - columns - 2;
        indices[i++] = a; indices[i++] = a + 1; indices[i++] = d;
        indices[i++] = d; indices[i++] = d - 1; indices[i++] = a;
      }
    }
    return { vertices, indices: indices.subarray(0, i) };
  }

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
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    let current, count = 0;
    return {
      resize({ plate, x, y, scale, w, h, top }) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform4f(uniform('bounds'), -x / scale, (top - y) / scale, w / scale, (h - top) / scale);
        if (current === plate) return;
        current = plate;
        count = 0;
        const grid = mesh(plate);
        gl.uniform1f(uniform('horizon'), plate.horizon);
        gl.uniform1f(uniform('night'), plate === night ? 1 : 0);
        gl.bufferData(gl.ARRAY_BUFFER, grid.vertices, gl.STATIC_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.indices, gl.STATIC_DRAW);
        // Reuse the exact image requested by the matching media preload.
        const mode = plate === night ? 'dark' : 'light';
        const link = document.querySelector('link[as="image"][media="(prefers-color-scheme: ' + mode + ')"]');
        const image = new Image();
        image.onload = () => {
          if (current !== plate || gl.isContextLost()) return;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          count = grid.indices.length;
        };
        image.src = link.href;
      },
      draw(seconds) {
        if (!count) return;
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(clock, seconds);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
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
        for (let i = 1; i <= 88; i++) {
          const z = 1 - (i * .618034 + seconds * .043) % 1;
          const depth = 1 / (1 + z * 7);
          const x = (i * 317) % width + Math.sin(i + seconds * .69) * 12;
          const y = plate.horizon + depth * 316 - 30 + depth * 6 * Math.sin(i + seconds);
          const fade = Math.min(1, (coast(plate, y) - x) / 90, (1 - z) * 7, z * 20);
          if (fade <= 0) continue;
          const span = (60 + (i % 7) * 15) * depth;
          const lift = depth * (2 + 3 * Math.sin(seconds * 1.6 + i));
          ctx.globalAlpha = fade * (.09 + .07 * Math.sin(i + seconds * 1.7));
          for (const sign of [-1, 1]) {
            ctx.fillStyle = sign === 1 ? '#b6f6fb' : '#032134';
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
    request = requestAnimationFrame(frame);
  }

  function sync() {
    const next = root.hasAttribute('data-cover') ? cover : sea;
    const still = reduced.matches || root.hasAttribute('data-still');
    const layer = next.parentElement;
    const running = !document.hidden && !still && visible.has(layer);
    if (!running || active !== next) {
      cancelAnimationFrame(request);
      request = previous = undefined;
      if (active) {
        active.width = 0;
        water?.remove();
        active = lastLayout = null;
      }
    }
    if (!running) return;
    const w = layer.clientWidth, h = layer.clientHeight;
    if (!w || !h) return;
    const plate = dark.matches ? night : day;
    const layout = [w, h, devicePixelRatio, plate.horizon].join('/');
    if (layout === lastLayout) return;
    lastLayout = layout;
    active = next;
    const style = getComputedStyle(layer);
    const scale = Math.max(w / width, h / height);
    const x = (w - width * scale) * Number(style.getPropertyValue('--sea-x') || .5);
    const y = (h - height * scale) * Number(style.getPropertyValue('--sea-y') || .5);
    const top = Math.max(0, Math.floor(y + scale * plate.horizon));
    const view = { w, h, plate, scale, x, y, top };
    drawRing(active, view);
    if (!water) makeRenderer();
    if (!renderer || top >= h) {
      cancelAnimationFrame(request);
      request = previous = undefined;
      water.remove();
      return;
    }
    const ratio = Math.min(devicePixelRatio, 2.75, Math.sqrt(1600000 / (w * (h - top))));
    water.width = Math.round(w * ratio);
    water.height = Math.round((h - top) * ratio);
    water.style.height = h - top + 'px';
    if (water.parentNode !== layer) layer.append(water);
    renderer.resize(view);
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
  for (const query of [dark, reduced]) query.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', sync);
})();
