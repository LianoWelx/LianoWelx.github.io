'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const ocean = readFileSync(join(__dirname, '../themes/jinghai/source/js/sea.js'), 'utf8');

function scene(t, phone = false) {
  const { window: win } = new JSDOM(
    '<link as="image" media="(prefers-color-scheme: dark)" href="/night.webp">' +
    '<link as="image" media="(prefers-color-scheme: light)" href="/day.webp">' +
    '<div class="cover-art"><canvas class="sea-light"></canvas></div>' +
    '<div class="seascape"><canvas class="sea-light"></canvas></div><button class="sea-toggle"></button>',
    { url: 'https://example.test/', runScripts: 'outside-only', pretendToBeVisual: true }
  );
  t.after(() => win.close());
  const doc = win.document;
  doc.documentElement.dataset.cover = 'open';
  const cover = doc.querySelector('.cover-art');
  const header = doc.querySelector('.seascape');
  if (phone) {
    win.innerWidth = 390;
    win.devicePixelRatio = 3;
    header.style.setProperty('--sea-x','.82');
  }
  for (const layer of [cover, header]) {
    const [w,h,left] = !phone ? [1672,941,0] : layer === cover ? [908,511,-445] : [390,413,0];
    Object.defineProperties(layer, { clientWidth: { value: w }, clientHeight: { value: h }, offsetLeft: { value:left } });
  }
  const dark = new win.EventTarget();
  dark.matches = false;
  win.matchMedia = query => query.includes('color-scheme') ? dark : new win.EventTarget();
  const frames = new Map();
  win.requestAnimationFrame = fn => { const id = Symbol(); frames.set(id, fn); return id; };
  win.cancelAnimationFrame = id => frames.delete(id);
  win.IntersectionObserver = class {
    constructor(fn) { this.update = fn; }
    observe(target) { this.update([{ target, isIntersecting: true }]); }
  };
  win.ResizeObserver = class { observe() {} };
  const views = [], images = [], ticks = [], draws = [];
  win.jinghaiSky = { draw: (_, view) => views.push(view), tick: s => { ticks.push(s); } };
  win.Image = class { constructor() { images.push(this); } };
  // Capture the commands sent to GL. The real shaders run in browser checks.
  const textures = [], buffers = [];
  const uniforms = {};
  const gl = {
    createProgram() {}, createShader() {}, shaderSource() {}, compileShader() {}, attachShader() {},
    deleteShader() {}, linkProgram() {}, getProgramParameter: () => true, useProgram() {},
    createBuffer() {}, bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {},
    createTexture() {}, bindTexture() {}, texParameteri() {}, bufferData(_, data) { buffers.push(data); }, viewport() {},
    getUniformLocation: (_, name) => name,
    uniform1f: (name, value) => { uniforms[name] = value; },
    uniform1i: (name, value) => { uniforms[name] = value; },
    uniform4f: (name, ...values) => { uniforms[name] = values; },
    clear() {}, isContextLost: () => false,
    texImage2D: (...args) => textures.push(args.at(-1).src),
    drawElements: (_, count, type, offset) => draws.push({ ...uniforms,count,offset })
  };
  win.WebGL2RenderingContext = class {};
  win.HTMLCanvasElement.prototype.getContext = type => type === 'webgl2' ? gl : null;
  win.eval(ocean);
  const frame = now => {
    assert.equal(frames.size, 1);
    const [id, draw] = frames.entries().next().value;
    frames.delete(id);
    draw(now);
  };
  return { win, doc, dark, images, textures, views, ticks, draws, frame, cover, header, buffers };
}

test('手机水面网格只剔除四角全透明的崖壁，保留完整岸线和所有可见浪面', t => {
  const { buffers: [vertices, indices] } = scene(t, true);
  const stride = 113;
  assert.equal(vertices.length, stride * 73 * 3);
  const expected = [];
  for (let col = 0; col < stride - 1; col++) {
    for (let row = 0; row < 72; row++) {
      const a = stride * row + col, b = a + 1, c = a + stride, d = c + 1;
      if ([a, b, c, d].some(i => vertices[i*3+2] > 0)) expected.push(a,b,d,d,c,a);
    }
  }
  assert.ok(expected.length > 0);
  assert.equal(indices.length, expected.length);
  assert.deepEqual(Array.from(indices), expected);
});

test('高密度手机只画封面与落位页头能看到的水面，清晰度与浪相保持不变', async t => {
  const { doc, cover, header, images, draws, frame } = scene(t,true);
  const water = cover.querySelector('.sea-water');
  const left = parseFloat(water.style.left);
  assert.ok(left > 300 && left < 350, '画布左沿 ' + left);
  assert.ok(left + water.clientWidth >= 835 || left + parseFloat(water.style.width) >= 835);
  assert.ok(water.width < 1620 && water.width >= 2.74 * parseFloat(water.style.width));
  images[0].onload();
  frame(300);
  assert.ok(draws[0].offset > 0 && draws[0].count > 0);
  delete doc.documentElement.dataset.cover;
  await Promise.resolve();
  assert.equal(header.querySelector('.sea-water'),water);
  assert.equal(water.style.left,'0px');
  assert.equal(water.style.width,'390px');
  assert.equal(draws.at(-1).seconds,draws[0].seconds);
  assert.equal(images.length,1);
});

test('晨夜同一海平线时也更换纹理和光弧，迟到的晨景不会覆盖夜海', t => {
  const { win, dark, images, textures, views, frame, draws } = scene(t);
  const day = views[0];
  dark.matches = true;
  dark.dispatchEvent(new win.Event('change'));
  const night = views[1];
  assert.equal(views.length, 2);
  assert.equal(day.top, night.top);
  assert.notEqual(day.plate.ring, night.plate.ring);
  assert.equal(images.length, 2);
  images[1].onload();
  images[0].onload();
  assert.deepEqual(textures, ['https://example.test/night.webp']);
  frame(100);
  assert.equal(draws[0].night, 1);
  dark.matches = false;
  dark.dispatchEvent(new win.Event('change'));
  images[2].onload();
  frame(116);
  assert.equal(draws.at(-1).night, 0);
  assert.equal(textures.at(-1), 'https://example.test/day.webp');
});

test('水面和天空共享每一帧，封面交接只重绘当前波相且不重复解码', async t => {
  const { doc, images, textures, frame, draws, ticks, cover, header } = scene(t);
  const water = cover.querySelector('.sea-water');
  images[0].onload();
  frame(100);
  frame(116);
  assert.deepEqual(ticks, [0, .016]);
  assert.deepEqual(draws.map(item => item.seconds), ticks);
  delete doc.documentElement.dataset.cover;
  await Promise.resolve();
  assert.equal(header.querySelector('.sea-water'), water);
  assert.equal(images.length, 1);
  assert.equal(textures.length, 1);
  assert.equal(draws.length, 3);
  assert.deepEqual(draws[1], draws[2]);
  frame(132);
  assert.equal(ticks.length, 3);
  assert.equal(draws.at(-1).seconds, ticks.at(-1));
});

test('窄屏落星入水前无扰动，触水后在同帧按原画坐标扩散并衰减', t => {
  const { win, images, frame, draws } = scene(t, true);
  images[0].onload();
  const hit = { x: 958, y: 786, age: -.1, radius: 128, strength: .8 };
  const tick = win.jinghaiSky.tick = t.mock.fn(() => [hit]);
  frame(100);
  assert.equal(draws[0].impactCount, undefined);
  assert.equal(draws[0]['impacts[0]'], undefined);
  hit.age = 0;
  frame(116);
  assert.equal(draws[1].impactCount, 1);
  assert.deepEqual(draws[1]['impacts[0]'], [958, 786, 0, 0]);
  hit.age = .025;
  frame(141);
  const energy = draws[2]['impacts[0]'][3];
  assert.ok(energy > .38 && energy < .4, '触水的前 50 毫秒内逐渐下沉');
  hit.age = 1.15;
  frame(157);
  assert.deepEqual(draws[3]['impacts[0]'], [958, 786, 96, .2]);
  hit.age = 2.3;
  frame(173);
  assert.equal(draws[4].impactCount, 0);
  assert.equal(draws.length, 5);
  assert.deepEqual(tick.mock.calls.map(call => call.arguments[0]), draws.map(draw => draw.seconds));
});

test('落星的镜像先扫过浪峰，在同一帧与形变相遇，消散后重置高光', t => {
  const { win, images, draws, frame } = scene(t);
  images[0].onload();
  const hit = {x:780, y:768, mirrorX:802, mirrorY:830, age:-.07, radius:146, strength:1, radiance:.83};
  win.jinghaiSky.tick = () => [hit];
  frame(0);
  assert.equal(draws[0].mirrorCount,1);
  assert.deepEqual(draws[0]['mirrors[0]'],[802,830,.83,0]);
  assert.equal(draws[0].impactCount,undefined);
  Object.assign(hit,{mirrorX:780, mirrorY:768, age:0, radiance:1.1});
  frame(16);
  assert.deepEqual(draws[1]['mirrors[0]'],[780,768,1.1,1]);
  assert.deepEqual(draws[1]['impacts[0]'],[780,768,0,0]);
  hit.age = 2.31;
  frame(32);
  assert.equal(draws[2].mirrorCount,0);
  assert.equal(draws[2].impactCount,0);
});

test('并发入水最多占三个波源，离开看海即清空，空闲时保持单次绘制', t => {
  const { win, images, frame, draws } = scene(t);
  images[0].onload();
  let events = [-1, .3, 2.4, .1, .5, .8].map((age, i) => ({
    x: 600 + i, y: 770, age, radius: 100, strength: 1
  }));
  win.jinghaiSky.tick = () => events;
  frame(100);
  assert.equal(draws[0].impactCount, 3);
  assert.deepEqual([0, 1, 2].map(i => draws[0]['impacts[' + i + ']'][0]), [601, 603, 604]);
  assert.equal(draws[0]['impacts[3]'], undefined);
  events = undefined;
  frame(116);
  assert.equal(draws[1].impactCount, 0);
  frame(132);
  assert.equal(draws.length, 3);
  assert.equal(draws[2].impactCount, 0);
});

test('无 WebGL 时反光沿细碎浪尖接近，入水改变已有水波，崖壁和远处保持原样', t => {
  const { win, doc, cover, frame } = scene(t, true);
  let strokes, path, events;
  const ctx = {
    setTransform() {},
    clearRect() { strokes = []; },
    beginPath() { path = []; },
    moveTo(...args) { path.push(args); },
    quadraticCurveTo(...args) { path.push(args); },
    fill() { strokes.push({ path, color: this.fillStyle, alpha: this.globalAlpha }); }
  };
  win.HTMLCanvasElement.prototype.getContext = type => type === '2d' ? ctx : null;
  cover.querySelector('.sea-water').dispatchEvent(new win.Event('webglcontextlost'));
  win.jinghaiSky.tick = () => events;
  // Sample the same sea phase so changes come only from starlight.
  frame(100);
  const base = strokes;
  const index = base.findIndex(({ path: [, [x, , , y]] }) => x > 150 && x < 760 && y > 680 && y < 810);
  assert.ok(index >= 0);
  const [x, , , y] = base[index].path[1];
  const event = { x, y, age: -.2, radius: 130, strength: 1, mirrorX: x, mirrorY: y + 53, radiance: 1 };
  events = [event];
  frame(100);
  assert.deepEqual(strokes.slice(0, base.length), base);
  const reflected = strokes.slice(base.length);
  assert.ok(reflected.length > 3);
  assert.ok(reflected.every(({ path, alpha }) => path.length === 3 && path[0][1] > y + 30 &&
    path[1][2] - path[0][0] < 30 && alpha > 0 && alpha <= 1));
  event.mirrorY = y;
  event.age = .05;
  frame(100);
  assert.ok(strokes[index].path[0][1] > y, '触水时原浪下沉');
  assert.ok(strokes.slice(base.length).some(({ path }) => Math.abs(path[0][1] - y) < 8));
  assert.equal(doc.querySelectorAll('.sea-water').length, 1);
  events = [{ ...event, age: -.1, mirrorX: 1530, mirrorY: 660 }];
  frame(100);
  assert.deepEqual(strokes, base);
  events = [{ ...event, age: 2.3 }];
  frame(100);
  assert.deepEqual(strokes, base);
});
