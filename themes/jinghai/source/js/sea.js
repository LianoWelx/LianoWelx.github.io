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
    uniform int impactCount;
    uniform vec4 impacts[3]; // plate x, y, advancing radius, remaining energy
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

    // A small depression rebounds into a raised rim with a trailing trough.
    // Keep its profile wide enough for the projected grid even far offshore.
    float impactLift(vec2 p, vec4 hit) {
      vec2 delta = p - hit.xy;
      float aspect = .10 + (hit.y - horizon) * .0005;
      delta.y /= aspect;
      float band = max(30., 5.5 / aspect);
      if (max(abs(delta.x), abs(delta.y)) > hit.z + band) return 0.;
      float distanceToHit = length(delta);
      float phase = (distanceToHit - hit.z) / band;
      float dip = 1. - smoothstep(0., band, distanceToHit);
      float rim = 1. - smoothstep(0., 1., abs(phase));
      float trough = 1. - smoothstep(0., 1., abs(phase + 1.));
      return hit.w * mix(-dip, rim - .55 * trough, smoothstep(0., band, hit.z));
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
      // Let the orbit's returning glint travel on the same moving ridges,
      // rather than drawing graphic rings over the distant water.
      float tide = fract(seconds / 10.8 + .76);
      float distanceFromLight = (p.y-horizon) - tide * 220.;
      light.y *= 1. + .66 * (1. - smoothstep(0., 38., abs(distanceFromLight)));
      uv = p / vec2(1672.,941.);
      // Horizontal orbital motion steepens the advancing faces. Project the
      // displacement with the same perspective as the undisturbed grid.
      orbit *= .62;
      vec2 drift = vec2(orbit.x, -wave.x) - (p - vec2(836.,horizon-20.)) * (orbit.y / f);
      drift.x *= smoothstep(0., 52., min(p.x, 1672. - p.x));
      p += f * invZ * drift * grid.z;
      if (impactCount > 0 && grid.z > 0.) {
        float lift = 0.;
        for (int i = 0; i < impactCount; ++i) lift += impactLift(grid.xy, impacts[i]);
        // Move the textured mesh itself. Limit overlapping impacts and use
        // the same shore fade as the swell, so the rocks stay fixed.
        lift = clamp(lift, -1.15, 1.15) * grid.z;
        p.y -= lift * min(2., .65 + f * invZ * .03);
        light.x += lift * .12;
      }
      vec2 clip = (p - bounds.xy) / bounds.zw;
      gl_Position = vec4(clip.x * 2.0 - 1.0, 1.0 - clip.y * 2.0, 0., 1.);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    precision highp int;
    uniform sampler2D ocean;
    uniform float night, breath;
    uniform int impactCount, mirrorCount;
    uniform vec4 impacts[3], mirrors[3];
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
      // All highlights use the undisturbed texture coordinates interpolated
      // on the displaced mesh. They move with the swell and fade at the bank.
      vec2 p = uv * vec2(1672.,941.);
      vec3 gold = mix(vec3(1.,.64,.26),vec3(1.,.78,.45),night);
      for (int i = 0; i < mirrorCount; ++i) {
        vec4 m = mirrors[i];
        vec2 d = p - m.xy;
        if (abs(d.x) > 104. || abs(d.y) > 158.) continue;
        // Reflected light is split by wave direction and the fine, painted
        // capillaries in the water. Only the faces toward the star catch it.
        float width = 17. + .24 * abs(d.y);
        float side = abs(d.x + 19. * face + 7. * (base.b - base.r)) / width;
        float column = 1. - smoothstep(.0, 1.7, side);
        float gleam = (.06 + .45 * ridge + .65 * base.g) * (1. + face);
        float reflection = column * (1. - smoothstep(0., 138., abs(d.y))) * gleam;
        vec2 spot = d * vec2(.028,.073);
        float core = max(0., 1. - dot(spot,spot)) * m.w;
        lit += m.z * (gold * (1.14*reflection + .26*core) + vec3(.78,.66,.5) * core * ridge);
      }
      for (int i = 0; i < impactCount; ++i) {
        vec4 hit = impacts[i];
        vec2 d = p - hit.xy;
        float aspect = .10 + (hit.y - 639.) * .0005;
        if (abs(d.x) > hit.z+49. || abs(d.y) > hit.z*aspect+12.) continue;
        // The passage of the crest first shades a trough, then catches
        // light in the grain already present on the water. Never ink a line.
        d.x += 8. * face;
        d.y = (d.y + face*4. + (ridge-.5)*2.) / aspect;
        float phase = length(d) - hit.z;
        float slope = 1. - smoothstep(0., 15., abs(phase));
        slope += .52 * (1. - smoothstep(0., 11., abs(phase + 29.)));
        float hollow = 1. - smoothstep(0., 17., abs(phase + 13.));
        float sunward = clamp(.14 + ridge*.63 + face*.8 + base.g*.31, .04, 1.);
        lit *= 1. - hit.w * hollow * .40;
        lit += mix(gold, halo, .72) * hit.w * slope * sunward * (.52 + .28*night);
      }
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
    let v = 0, i = 0;
    for (let row = 0; row <= rows; row++) {
      const y = horizon + (height + 18 - horizon) * row / rows;
      const bank = coast(y);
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
      for (let row = 1; row <= rows; row++) {
        const d = row * (columns + 1) + col, a = d - columns - 2;
        // Shore weights never increase to the right. Two zero left corners
        // mean both triangles are invisible, even during an impact.
        if (vertices[3*a+2] === 0 && vertices[3*(d-1)+2] === 0) continue;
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
    const impactCount = uniform('impactCount');
    const impacts = [0, 1, 2].map(i => uniform('impacts[' + i + ']'));
    const mirrorCount = uniform('mirrorCount');
    const mirrors = [0, 1, 2].map(i => uniform('mirrors[' + i + ']'));
    let activeHits = 0, reflected = 0;
    function updateImpacts(events) {
      let used = 0, lights = 0;
      // The same sky clock and radius curve drive the foam and the mesh.
      for (let i = 0; i < events?.length && used < impacts.length; i++) {
        const { x, y, age, radius, strength, mirrorX, mirrorY, radiance } = events[i];
        if (radiance > .006 && age < 2.3 && mirrorY <= height + 125 && lights < mirrors.length) {
          gl.uniform4f(mirrors[lights++], mirrorX, mirrorY, radiance, Math.max(0, 1-(mirrorY-y)/40));
        }
        if (age < 0 || age >= 2.3 || strength <= 0) continue;
        const remaining = (1 - age / 2.3) ** 2;
        gl.uniform4f(impacts[used++], x, y, radius * (1 - remaining),
          strength * remaining * Math.min(1, age / .05));
      }
      if (used !== activeHits) {
        gl.uniform1i(impactCount, used);
        activeHits = used;
      }
      if (lights !== reflected) {
        gl.uniform1i(mirrorCount, lights);
        reflected = lights;
      }
    }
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
      draw(seconds, events) {
        if (!ready || !count) return;
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(clock, seconds);
        gl.uniform1f(glow, pulse(seconds));
        updateImpacts(events);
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
    function crest(x, y, span, lift, thickness) {
      ctx.beginPath();
      ctx.moveTo(x - span, y);
      ctx.quadraticCurveTo(x, y - lift, x + span, y);
      ctx.quadraticCurveTo(x, y - lift - thickness, x - span, y);
      ctx.fill();
    }

    // Sample the same depression, advancing lip and trough as the mesh.
    // A long crest starts moving when the front reaches its near shoulder.
    const hits = [{}, {}, {}];
    function liftAt(hit, x, y, span = 0) {
      if (!hit.energy) return 0;
      const dx = Math.max(0, Math.abs(x - hit.x) - span * .65);
      const dy = (y - hit.y) / hit.aspect;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const phase = (distance - hit.front) / hit.band;
      const rim = Math.max(0, 1 - Math.abs(phase));
      const trough = Math.max(0, 1 - Math.abs(phase + 1));
      const dip = Math.max(0, 1 - distance / hit.band);
      const rise = Math.min(1, hit.front / hit.band);
      return hit.energy * (rise * (rim * rim - .55 * trough) - (1 - rise) * dip);
    }

    // Light up short facets fixed to the water, not to the falling star.
    // Only visit cells in reach of the reflection or the moving wavefront.
    function glints(hit, seconds) {
      const { mirrorX, mirrorY, radiance } = hit;
      if (!radiance && !hit.energy) return;
      const cx = hit.energy ? hit.x : mirrorX, cy = hit.energy ? hit.y : mirrorY;
      const rx = Math.max(60, hit.front + hit.band + 12);
      const ry = Math.max(22, rx * hit.aspect + 4);
      const top = Math.max(horizon + 3, cy - ry);
      const bottom = Math.min(height, cy + Math.max(64, ry));
      for (let row = Math.ceil(top / 4); row <= bottom / 4; row++) {
        const bank = coast(row * 4);
        const end = Math.min(bank - 18, cx + rx);
        for (let col = Math.ceil((cx - rx) / 16); col <= end / 16; col++) {
          const seed = row * 2.61 + col * 4.13 + row * col * .173;
          const tilt = Math.sin(seed + seconds * 2.6);
          const x = col * 16 + 6 * Math.sin(seed * 3.2) + tilt * 2;
          const y = row * 4 + 1.25 * Math.cos(seed + seconds * 1.3);
          const dy = y - mirrorY;
          const path = Math.max(0, 1 - Math.abs(dy) / (dy > 0 ? 58 : 16));
          const shine = radiance * path * Math.max(0, 1 - Math.abs(x - mirrorX) / (18 + Math.abs(dy) * .55));
          const lift = liftAt(hit, x, y);
          const alpha = (shine + .33 * Math.abs(lift)) * (.56 + .43 * tilt);
          if (alpha < .022) continue;
          ctx.globalAlpha = Math.min(.9, alpha) * Math.min(1, (bank - x - 9) / 46);
          ctx.fillStyle = lift < -.1 && shine < .05 ? '#06202e' : alpha > .31 ? '#fffce3' : '#ffce85';
          crest(x, y - 1.6 * lift, 6 + 4 * tilt + 2 * lift, tilt * 1.3, 1.5 + alpha * 2);
        }
      }
    }

    return {
      resize(view) {
        plate = view.plate;
        const rx = canvas.width / view.w, ry = canvas.height / (view.h - view.top);
        ctx.setTransform(view.scale * rx, 0, 0, view.scale * ry, view.x * rx, (view.y - view.top) * ry);
      },
      draw(seconds, events) {
        ctx.clearRect(0, plate.horizon - 2, width, height - plate.horizon + 4);
        let count = 0;
        for (let i = 0; i < events?.length && count < hits.length; i++) {
          const source = events[i];
          if (source.age >= 2.3) continue;
          const hit = hits[count++];
          hit.x = source.x;
          hit.y = source.y;
          hit.mirrorX = source.mirrorX ?? hit.x;
          hit.mirrorY = source.mirrorY ?? hit.y;
          hit.radiance = source.radiance ?? 0;
          hit.aspect = .10 + (source.y - horizon) * .0005;
          hit.band = Math.max(30, 5.5 / hit.aspect);
          const age = Math.max(0, source.age), remaining = (1 - age / 2.3) ** 2;
          hit.front = source.radius * (1 - remaining);
          hit.energy = source.strength * remaining * Math.min(1, age / .05);
        }
        const breath = pulse(seconds);
        for (let i = 1; i <= 88; i++) {
          const z = 1 - (i * .618034 + seconds * .043) % 1;
          const depth = 1 / (1 + z * 7);
          const x = (i * 317) % width + Math.sin(i + seconds * .69) * 12;
          const y = plate.horizon + depth * 316 - 30 + depth * 6 * Math.sin(i + seconds);
          const fade = Math.min(1, (coast(y) - x) / 90, (1 - z) * 7, z * 20);
          if (fade <= 0) continue;
          let span = (60 + (i % 7) * 15) * depth;
          let lift = depth * (2 + 3 * Math.sin(seconds * 1.6 + i));
          let rise = 0;
          for (let j = 0; j < count; j++) rise += liftAt(hits[j], x, y, span);
          rise = Math.max(-1, Math.min(1, rise)) * fade;
          span *= 1 + .15 * rise;
          lift += 3 * rise;
          const gleam = Math.max(0, 1 - Math.abs(x - plate.reflection) / 120);
          ctx.globalAlpha = fade * (.09 + .07 * Math.sin(i + seconds * 1.7)) * (1 + breath * gleam);
          for (const sign of [-1, 1]) {
            ctx.fillStyle = sign === 1 ? (plate === night ? '#80f6ff' : '#fff1d6') : '#032134';
            crest(x, y - 1.5 * rise, span, lift, sign * depth * 8);
          }
        }
        for (let i = 0; i < count; i++) glints(hits[i], seconds);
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
    const events = window.jinghaiSky?.tick?.(time);
    renderer.draw(time, events);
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
