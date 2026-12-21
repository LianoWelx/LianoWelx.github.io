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
  win.jinghaiSky = { draw: (_, view) => views.push(view), tick: s => ticks.push(s) };
  win.Image = class { constructor() { images.push(this); } };
  // Capture the commands sent to GL. The real shaders run in browser checks.
  const textures = [];
  const uniforms = {};
  const gl = {
    createProgram() {}, createShader() {}, shaderSource() {}, compileShader() {}, attachShader() {},
    deleteShader() {}, linkProgram() {}, getProgramParameter: () => true, useProgram() {},
    createBuffer() {}, bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {},
    createTexture() {}, bindTexture() {}, texParameteri() {}, bufferData() {}, viewport() {},
    getUniformLocation: (_, name) => name,
    uniform1f: (name, value) => { uniforms[name] = value; },
    uniform4f() {}, clear() {}, isContextLost: () => false,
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
  return { win, doc, dark, images, textures, views, ticks, draws, frame, cover, header };
}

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
