'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const script = readFileSync(join(__dirname, '../themes/jinghai/source/js/pixels.js'), 'utf8');

function scene(t, { archive = true, reader = false, ready = true, reduced = false, intersection = true } = {}) {
  const { window: win } = new JSDOM(
    '<main class="' + (reader ? 'reader' : 'list') + '">' +
    (archive ? '<div class="section-bar archive-bar"></div>' : '') +
    '<article class="' + (reader ? '' : 'post-item') + '"><span class="post-art">' +
    '<img src="/images/first-diary.webp"></span></article></main>',
    { runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => win.close());
  const doc = win.document, img = doc.querySelector('img');
  let hidden = false, top = 120, now = 0;
  Object.defineProperty(doc,'hidden',{ get: () => hidden });
  Object.defineProperties(img, {
    complete: { get: () => ready }, naturalWidth: { value: 320 }, naturalHeight: { value: 180 },
    clientWidth: { value: 160 }, clientHeight: { value: 90 }
  });
  img.getBoundingClientRect = () => ({ top, bottom: top + 90, width: 160, height: 90 });
  const canvas = () => doc.querySelector('.tide-pixels');
  const pixels = (x,y,w,h) => ({ data: new Uint8ClampedArray(w*h*4) });
  const paint = t.mock.fn();
  win.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage() {}, getImageData: pixels, createImageData: (w,h) => pixels(0,0,w,h), putImageData: paint
  });
  const motion = new win.EventTarget();
  motion.matches = reduced;
  win.matchMedia = () => motion;
  const frames = new Map(), observers = new Set();
  win.performance.now = () => now;
  win.requestAnimationFrame = fn => { const id = Symbol(); frames.set(id,fn); return id; };
  win.cancelAnimationFrame = id => frames.delete(id);
  if (intersection) win.IntersectionObserver = class {
    constructor(fn) { this.notify = fn; }
    observe() { observers.add(this); }
    unobserve() { observers.delete(this); }
    disconnect() { observers.delete(this); }
  };
  function frame(ms = 16) {
    now += ms;
    for (const [id, draw] of [...frames]) { frames.delete(id); draw(now); }
    for (const observer of observers) observer.notify([{ target: img, isIntersecting: top < win.innerHeight }]);
  }
  function visibility(value) { hidden = !value; doc.dispatchEvent(new win.Event('visibilitychange')); }
  function event(type, props) { win.dispatchEvent(Object.assign(new win.Event(type), props)); }
  win.eval(script);
  return { frame, visibility, event, canvas, paint, doc, frames, motion,
    load() { ready = true; img.dispatchEvent(new win.Event('load')); },
    position(y) { top = y; event('scroll'); },
    setReduced(value) { motion.matches = value; motion.dispatchEvent(new win.Event('change')); }
  };
}

test('从其他页进入归档，在原生跨页动画结束或跳过后只播放一次', async t => {
  for (const skipped of [false, true]) {
    const s = scene(t);
    const finished = skipped ? Promise.reject(new Error('skipped')) : Promise.resolve();
    s.event('pagereveal', { viewTransition: { finished } });
    s.frame();
    assert.equal(s.canvas(), null);
    await finished.catch(() => {});
    s.frame();
    assert.ok(s.canvas());
    s.frame(1300);
    assert.equal(s.canvas(), null);
    assert.equal(s.frames.size, 0);
  }
});

test('普通切页在淡入时开始生成，配图从正文飞回时等移动完再播放', async t => {
  for (const moving of [true, false]) {
    const s = scene(t);
    if (moving) s.doc.querySelector('.post-art').style.viewTransitionName = 'entry-art';
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    const ready = Promise.resolve();
    s.event('pagereveal', { viewTransition: { ready, finished } });
    await ready;
    s.frame();
    assert.equal(!!s.canvas(), !moving);
    finish();
    await finished;
    s.frame();
    assert.ok(s.canvas());
  }
});

test('归档多次出入历史缓存，合并 pageshow、pagereveal 和重新可见事件', t => {
  const s = scene(t);
  for (let i = 0; i < 3; i++) {
    s.frame();
    assert.ok(s.canvas());
    assert.equal(s.paint.mock.callCount(), i + 1);
    s.event('pageswap');
    s.event('pagehide', { persisted: true });
    s.visibility(false);
    assert.equal(s.canvas(), null);
    assert.equal(s.frames.size, 0);
    s.event('pageshow', { persisted: true });
    s.visibility(true);
    s.event('pagereveal');
  }
});

test('手机滚动时地址栏收起不打断像素动效', t => {
  const s = scene(t);
  s.frame();
  const overlay = s.canvas();
  assert.ok(overlay);
  s.doc.defaultView.innerHeight += 60;
  s.event('resize');
  s.frame();
  assert.equal(s.canvas(), overlay);
  s.frame(1300);
  assert.equal(s.canvas(), null);
});

test('归档仅在切回标签页重播，滚动、输入、尺寸变化和普通 pageshow 不重播', t => {
  const s = scene(t);
  s.frame();
  assert.ok(s.canvas());
  s.frame(1300);
  s.position(1600); s.frame();
  s.position(100); s.frame();
  s.event('input'); s.event('resize'); s.event('pageshow', {persisted: false});
  s.frame();
  assert.equal(s.canvas(),null);
  s.visibility(false);
  s.visibility(true);
  s.frame();
  assert.ok(s.canvas());
  assert.equal(s.paint.mock.callCount(), 2);
});

test('离开的归档不受迟到的过渡回调干扰，恢复时等待懒加载，减少动效立即停止', async t => {
  const s = scene(t, { ready: false });
  const finished = Promise.resolve();
  s.event('pagereveal', { viewTransition: { finished } });
  s.event('pagehide', { persisted: true });
  await finished; s.frame();
  assert.equal(s.canvas(), null);
  s.event('pageshow', { persisted: true });
  s.position(1600); s.frame(); s.load();
  assert.equal(s.canvas(), null);
  s.position(80); s.frame();
  assert.ok(s.canvas());
  s.setReduced(true);
  assert.equal(s.canvas(), null);
  s.visibility(false); s.visibility(true); s.frame();
  assert.equal(s.canvas(),null);
});

test('首页和正文保留共享配图过渡，不叠加像素层或在切回时重播', async t => {
  for (const reader of [false,true]) {
    const s = scene(t, { archive:false, reader });
    s.event('pagereveal', { viewTransition: { finished: Promise.resolve() } });
    await Promise.resolve();
    s.frame();
    s.visibility(false); s.visibility(true); s.frame();
    assert.equal(s.paint.mock.callCount(),0);
  }
});

test('关闭动态效果时不生成像素层，缺少交叉观察器时仍响应归档返回', t => {
  const quiet = scene(t,{ reduced: true });
  quiet.frame(); quiet.visibility(false); quiet.visibility(true); quiet.frame();
  assert.equal(quiet.paint.mock.callCount(),0);
  const simple = scene(t,{ intersection:false });
  simple.frame();
  assert.ok(simple.canvas());
  simple.event('pagehide', { persisted:true });
  simple.event('pageshow', { persisted:true });
  simple.frame();
  assert.ok(simple.canvas());
});
