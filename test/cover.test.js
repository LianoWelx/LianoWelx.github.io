'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const ejs = require('ejs');
const paginator = require('hexo/dist/plugins/helper/paginator');
const { url_for } = require('hexo-util');
const { JSDOM } = require('jsdom');

const origin = 'https://blog.example.org';
const read = path => readFileSync(join(__dirname, '../public', decodeURIComponent(path)), 'utf8');
const source = path => readFileSync(join(__dirname, '../themes/jinghai/source', path), 'utf8');

function page(t, path, referrer) {
  const url = new URL(path, origin);
  const { window } = new JSDOM(read(url.pathname + 'index.html'), {
    url: url.href, referrer, runScripts: 'outside-only'
  });
  t.after(() => window.close());
  return window;
}

async function home(t, path, reduced = false, asset = read) {
  const win = page(t, path);
  const doc = win.document;
  for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const style = doc.createElement('style');
    style.textContent = asset(new URL(link.href).pathname);
    doc.head.append(style);
  }
  win.matchMedia = query => ({ matches: reduced && query.includes('prefers-reduced-motion') });
  win.scrollTo = () => {};
  win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(10, 30, 240, 100);
  const animations = [];
  win.Element.prototype.animate = function (frames, timing) {
    const animation = {
      element: this, frames, timing, reverse() { this.reversed = !this.reversed; },
      cancel() { this.cancelled = true; }, finish() { this.onfinish?.(); }
    };
    animations.push(animation);
    return animation;
  };
  win.eval(asset('js/cover.js'));
  win.eval(asset('js/sky.js'));
  await once(win, 'DOMContentLoaded');
  const cover = doc.querySelector('a.cover');
  const main = doc.querySelector('main');
  const enter = async () => {
    const changed = once(win, 'hashchange');
    cover.click();
    await changed;
    assert.equal(win.location.hash, '#posts');
    assert.equal(doc.activeElement, main);
  };
  const checkList = () => {
    assert.equal(win.getComputedStyle(cover).display, 'none');
    assert.equal(win.getComputedStyle(main).visibility, 'visible');
    assert.ok(main.querySelector('a[data-post-link]'));
  };
  return { win, main, cover, animations, enter, checkList };
}

test('只有首页载入进入博客的封面，文章默认返回列表并保留归档来源', t => {
  const doc = page(t, '/').document;
  assert.ok(doc.querySelector('a[href="#posts"][aria-label="进入博客"]'));
  assert.equal(doc.querySelector('.cover .enter'), null);
  assert.doesNotMatch(doc.querySelector('.cover').textContent, /进入博客/);
  assert.ok(doc.querySelector('button.open-sea[hidden][aria-label="全屏看海"]'));
  const assets = 'script[src^="/js/cover.js"], link[href^="/css/cover.css"], script[src^="/js/sea.js"]';
  assert.equal(doc.querySelectorAll(assets).length, 3);
  for (const asset of doc.querySelectorAll(assets)) {
    assert.match(new URL(asset.href || asset.src).search, /^\?v=[a-f0-9]{12}$/);
  }
  const path = doc.querySelector('main a[data-post-link]').pathname;
  for (const route of [path, '/archives/']) {
    assert.equal(page(t, route).document.querySelector('.cover, ' + assets), null);
  }
  for (const from of [undefined, '/', '/archives/', '/index.html']) {
    const win = page(t, path, from && origin + from);
    win.matchMedia = () => ({ matches: false, addEventListener() {} });
    win.eval(read('js/jinghai.js'));
    const expected = from === '/archives/' ? from : '/#posts';
    assert.equal(win.document.querySelector('.return').href, origin + expected);
  }
});

test('各页的站名和首页导航均直达文章列表', () => {
  const output = join(__dirname, '../public');
  const pages = readdirSync(output, { recursive: true }).filter(path => path.endsWith('index.html'));
  assert.ok(pages.includes('index.html'));
  for (const file of pages) {
    const doc = JSDOM.fragment(readFileSync(join(output, file), 'utf8'));
    const homeLink = [...doc.querySelectorAll('#site-nav a')].find(a => a.textContent.trim() === '首页');
    assert.equal(homeLink?.getAttribute('href'), '/#posts', file + ' 首页');
    assert.equal(doc.querySelector('.site-header a.brand')?.getAttribute('href'), '/#posts', file + ' 站名');
  }
});

test('首页有唯一的文章列表入口锚点', t => {
  assert.equal(page(t, '/').document.querySelectorAll('#posts').length, 1);
});

test('进入博客后再点击首页，仍停留在文章列表', async t => {
  const { win, enter, animations, checkList } = await home(t, '/');
  await enter();
  for (const animation of animations) animation.finish();
  checkList();
  const count = animations.length;
  win.document.querySelector('#site-nav a[aria-current="page"]').click();
  // Same-fragment links do not fire hashchange. Let native link activation run.
  await new Promise(resolve => win.setTimeout(resolve, 0));
  assert.equal(win.location.href, origin + '/#posts');
  assert.equal(animations.length, count);
  checkList();
});

test('页头海景展开到纯净看海，返回沿原镜头收拢，重复往返不增加历史深度', async t => {
  const { win, cover, enter, animations, checkList } = await home(t, '/', false, source);
  const doc = win.document;
  const root = doc.documentElement;
  const open = doc.querySelector('.open-sea');
  const watch = doc.querySelector('.watch-sea');
  const art = cover.querySelector('.cover-art');
  await enter();
  for (const item of animations.splice(0)) item.finish();
  const count = win.history.length;
  assert.equal(open.hidden, false);
  art.getBoundingClientRect = () => new win.DOMRect(-500, 120, 1672, 941);
  doc.querySelector('.seascape').getBoundingClientRect = () => new win.DOMRect(0, -20, 836, 470.5);
  doc.querySelector('.horizon').getBoundingClientRect = () => new win.DOMRect(0, -40, 836, 470.5);
  for (let pass = 0; pass < 2; pass++) {
    open.click();
    open.click();
    assert.equal(win.history.length, count + 1);
    assert.equal(win.location.hash, '#posts');
    assert.equal(root.dataset.cover, 'watching');
    const flight = animations.find(item => item.element === art);
    assert.equal(flight.frames[0].transform, 'translate(500px,-140px) scale(0.5)');
    assert.equal(flight.frames.at(-1).transform, 'none');
    const clip = animations.find(item => item.element === cover);
    assert.ok(clip.frames[0].clipPath.includes((win.innerHeight - 430.5) + 'px'));
    assert.equal(clip.frames[0].maskPosition, '0px ' + (430.5 - win.innerHeight) + 'px');
    assert.equal(clip.frames.at(-1).maskPosition, '0px 0px');
    assert.equal(clip.frames[0]['--shore-blend'], '1');
    assert.equal(clip.frames.at(-1)['--shore-blend'], '0');
    for (const item of animations.splice(0)) item.finish();
    assert.equal(root.dataset.cover, 'open');
    assert.equal(root.hasAttribute('data-watch'), true);
    assert.equal(watch.getAttribute('aria-label'), '返回文章列表');
    assert.equal(doc.activeElement, watch);
    assert.equal(cover.dispatchEvent(new win.MouseEvent('click', { cancelable: true })), false);
    const back = once(win, 'popstate');
    if (pass === 0) watch.click();
    else win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
    watch.click();
    await back;
    const close = animations.find(item => item.element === art);
    assert.equal(close.frames.at(-1).transform, flight.frames[0].transform);
    for (const item of animations.splice(0)) item.finish();
    assert.equal(root.hasAttribute('data-watch'), false);
    assert.equal(doc.activeElement, open);
    checkList();
  }
});

test('手机后退可反向收回展开中的海景，前进后横竖屏切换仍可退出', async t => {
  const { win, animations, checkList } = await home(t, '/#posts', false, source);
  const doc = win.document;
  const root = doc.documentElement;
  doc.querySelector('.open-sea').click();
  const back = once(win, 'popstate');
  win.history.back();
  await back;
  assert.ok(animations.length > 0 && animations.every(item => item.reversed));
  for (const item of animations.splice(0)) item.finish();
  checkList();
  const forward = once(win, 'popstate');
  win.history.forward();
  await forward;
  win.innerWidth = 390;
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(root.dataset.cover, 'open');
  assert.ok(root.hasAttribute('data-watch'));
  assert.ok(animations.every(item => item.cancelled));
  const leave = once(win, 'popstate');
  doc.querySelector('.watch-sea').click();
  await leave;
  for (const item of animations) item.finish();
  checkList();
});

test('减少动态时看海即时切换，无法使用历史记录时返回按钮仍可直接退出', async t => {
  const { win, animations, checkList } = await home(t, '/#posts', true, source);
  const doc = win.document;
  win.history.pushState = () => { throw new Error('unavailable'); };
  doc.querySelector('.open-sea').click();
  assert.equal(doc.documentElement.dataset.cover, 'open');
  assert.ok(doc.documentElement.hasAttribute('data-watch'));
  doc.querySelector('.watch-sea').click();
  assert.equal(animations.length, 0);
  checkList();
});

test('分页的上一页和页码 1 跳过开屏，归档分页保留自己的路径', () => {
  // Exercise the real paginator even when the blog has only one page of posts.
  const layout = readFileSync(join(__dirname, '../themes/jinghai/layout/_partial/list.ejs'), 'utf8');
  for (const base of ['', 'archives/']) {
    const page = { base, current: 2, total: 3, posts: [] };
    const config = { url: origin, root: '/', pagination_dir: 'page' };
    const html = ejs.render(layout, {
      page, config, is_home: () => !base, url_for: url_for.bind({ page, config }),
      paginator: paginator.bind({ page, config })
    });
    const links = [...JSDOM.fragment(html).querySelectorAll('.pagination a')];
    const href = text => links.find(a => a.textContent.trim() === text)?.getAttribute('href');
    const first = base ? '/archives/' : '/#posts';
    assert.equal(href('上一页'), first);
    assert.equal(href('1'), first);
    assert.equal(href('下一页'), '/' + base + 'page/3/');
  }
});

test('直接访问 /#posts 可阅读文章列表，不重播入场动画', async t => {
  const { animations, checkList } = await home(t, '/#posts');
  assert.equal(animations.length, 0);
  checkList();
});

test('点击进入博客后焦点移到文章区，动画完成时收起封面', async t => {
  const { win, cover, main, enter, animations, checkList } = await home(t, '/');
  assert.notEqual(win.getComputedStyle(cover).display, 'none');
  assert.equal(win.getComputedStyle(main).visibility, 'hidden');
  await enter();
  assert.ok(animations.length > 0);
  assert.notEqual(win.getComputedStyle(cover).display, 'none');
  for (const animation of animations) animation.finish();
  checkList();
});

test('封面按实际海景比例收拢，途中旋转屏幕会清理所有图层并立即显示列表', async t => {
  const { win, cover, enter, animations, checkList } = await home(t, '/');
  const art = cover.querySelector('.cover-art');
  art.getBoundingClientRect = () => new win.DOMRect(-500, 120, 1672, 941);
  win.document.querySelector('.seascape').getBoundingClientRect = () => new win.DOMRect(0, 0, 836, 470.5);
  await enter();
  const movement = animations.find(item => item.element === art);
  assert.equal(movement.frames.at(-1).transform, 'translate(500px,-120px) scale(0.5)');
  assert.equal(animations.filter(item => item.element.matches('.cover-copy > *')).length, 2);
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(win.document.documentElement.dataset.cover, 'entering');
  win.innerWidth = 390;
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(animations.every(item => item.cancelled));
  assert.equal(win.location.hash, '#posts');
  checkList();
});

test('系统启用减少动态效果时点击即可阅读，无需等待动画', async t => {
  const { enter, animations, checkList } = await home(t, '/', true);
  await enter();
  assert.equal(animations.length, 0);
  checkList();
});

test('快速点击保留文字当帧位置和透明度，地址栏收起和轻微滚动不截断转场', async t => {
  const { win, cover, enter, animations, checkList } = await home(t, '/', false, source);
  const title = cover.querySelector('h1');
  const root = win.document.documentElement;
  title.getBoundingClientRect = () => new win.DOMRect(10, root.dataset.cover === 'open' ? 38 : 30, 240, 40);
  title.style.opacity = '.32';
  await enter();
  const outgoing = animations.find(item => item.element === title);
  assert.equal(outgoing.frames[0].opacity, '0.32');
  assert.equal(outgoing.frames[0].transform, 'translate(0px,8px)');
  win.innerHeight += 62;
  win.dispatchEvent(new win.Event('resize'));
  win.scrollY = 4;
  win.dispatchEvent(new win.Event('scroll'));
  assert.equal(root.dataset.cover, 'entering');
  assert.ok(!animations.some(item => item.cancelled));
  for (const item of animations) item.finish();
  assert.equal(cover.style.getPropertyValue('--cover-height'), '');
  checkList();
});

test('默认丝滑与三种对比节奏的海平线几何一致，全程单幅不淡出，导航在交接前显现', async t => {
  const durations = [];
  for (const mode of ['', 'silk', 'app', 'depth', 'cinema']) {
    const { win, cover, enter, animations } = await home(t, '/', false, source);
    const art = cover.querySelector('.cover-art');
    art.getBoundingClientRect = () => new win.DOMRect(-500, 120, 1672, 941);
    win.document.querySelector('.seascape').getBoundingClientRect = () => new win.DOMRect(0, 0, 836, 470.5);
    if (mode) win.document.documentElement.dataset.motion = mode;
    await enter();
    const picture = animations.find(item => item.element === art);
    assert.ok(picture.frames.every(frame => frame.opacity === undefined || frame.opacity === 1));
    assert.equal(picture.frames.at(-1).transform, 'translate(500px,-120px) scale(0.5)');
    if (!mode || mode === 'silk') assert.ok(picture.frames.length > 2);
    const dock = animations.find(item => item.element.id === 'site-nav');
    assert.ok(dock.element.querySelector('.search-button'));
    assert.ok(dock.timing.delay > 0 && dock.timing.delay + dock.timing.duration < picture.timing.duration);
    assert.equal(dock.frames.at(-1).opacity, 1);
    assert.equal(dock.frames.at(-1).scale, '1');
    durations.push(picture.timing.duration);
    for (const item of animations) item.finish();
  }
  assert.equal(durations[0], durations[1]);
  assert.ok(durations[2] < durations[3] && durations[3] < durations[4]);
});

test('封面裁切跟随外层圆角，镜头运动不改变光环中心的轨迹', async t => {
  const { win, cover, enter, animations } = await home(t, '/', false, source);
  const sea = win.document.querySelector('.seascape');
  const art = cover.querySelector('.cover-art');
  art.getBoundingClientRect = () => new win.DOMRect(0, 0, 1672, 941);
  sea.getBoundingClientRect = () => new win.DOMRect(0, 0, 1672, 560);
  sea.style.borderBottomLeftRadius = '0px';
  sea.parentElement.style.borderBottomLeftRadius = '42px';
  win.innerHeight = 941;
  await enter();
  const clip = animations.find(item => item.element === cover);
  assert.equal(clip.frames.at(-1).clipPath, 'inset(0 0 381px 0 round 0 0 42px 42px)');
  assert.equal(clip.frames.at(-1).maskPosition, '0px -381px');
  assert.equal(clip.frames[0]['--shore-blend'], '0');
  assert.equal(clip.frames.at(-1)['--shore-blend'], '1');
  const camera = animations.find(item => item.element === art);
  assert.equal(camera.timing.easing, clip.timing.easing);
  assert.equal(camera.timing.duration, clip.timing.duration);
  const middle = camera.frames.find(item => item.offset === .5);
  const [, dx, dy, scale] = middle.transform.match(/translate\(([-.\d]+)px,([-.\d]+)px\) scale\(([.\d]+)\)/).map(Number);
  assert.ok(scale > 1 && scale < 1.04);
  assert.ok(Math.abs(dx + 1185 * scale - 1185) < 1);
  assert.ok(Math.abs(dy + 390 * scale - (390 - 381 * .46 / 2)) < 1);
});

test('窄屏上封面文案不从光环前穿过，页头文字按自身字号接续入场', async t => {
  const { win, cover, enter, animations, checkList } = await home(t, '/', false, source);
  const title = cover.querySelector('h1');
  const target = win.document.querySelector('.hero h1');
  title.getBoundingClientRect = () => new win.DOMRect(90, 132, 210, 40);
  target.getBoundingClientRect = () => new win.DOMRect(23, 326, 190, 35);
  win.innerWidth = 390;
  await enter();
  const from = animations.find(item => item.element === title);
  const to = animations.find(item => item.element === target.parentElement);
  assert.equal(from.frames.at(-1).opacity, 0);
  assert.ok(from.timing.duration + from.timing.delay <= to.timing.delay);
  assert.equal(to.frames[0].opacity, 0);
  assert.equal(to.frames.at(-1).opacity, 1);
  assert.equal(to.frames.at(-1).transform, 'none');
  for (const item of animations) item.finish();
  checkList();
});

function mockSea(t, asset, transition) {
  const win = page(t, '/');
  const doc = win.document;
  const root = doc.documentElement;
  root.dataset.cover = 'open';
  const cover = doc.querySelector('.cover-art canvas');
  const scene = doc.querySelector('.seascape canvas');
  const pause = doc.querySelector('.sea-toggle');
  const motion = new win.EventTarget();
  motion.matches = false;
  win.matchMedia = query => query.includes('reduced-motion') ? motion : new win.EventTarget();
  Object.defineProperty(doc, 'hidden', { value: false, configurable: true });
  const frames = new Map();
  let observe;
  win.IntersectionObserver = class { constructor(fn) { observe = fn; } observe() {} };
  win.ResizeObserver = class { observe() {} };
  win.requestAnimationFrame = fn => { const id = Symbol(); frames.set(id, fn); return id; };
  win.cancelAnimationFrame = id => frames.delete(id);
  const clear = t.mock.fn();
  const crest = t.mock.fn();
  win.HTMLCanvasElement.prototype.getContext = () => ({
    setTransform() {}, clearRect: clear, beginPath() {}, moveTo() {}, quadraticCurveTo: crest, fill() {}
  });
  for (const layer of [cover.parentElement, scene.parentElement]) {
    Object.defineProperties(layer, { clientWidth: { value: 390 }, clientHeight: { value: 440 } });
  }
  win.eval(asset('js/sea.js'));
  if (transition) {
    root.removeAttribute('data-cover');
    win.dispatchEvent(Object.assign(new win.Event('pagereveal'), { viewTransition: transition }));
  }
  observe([cover, scene].map(target => ({ target: target.parentElement, isIntersecting: true })));
  return { win, doc, root, cover, scene, pause, motion, frames, observe, clear, crest };
}

test('从文章回到列表，海面在收拢后启动，期间点击暂停则保持静止', async t => {
  for (const paused of [false, true]) {
    let complete;
    const finished = new Promise(resolve => { complete = resolve; });
    const { scene, frames, pause } = mockSea(t, source, { finished });
    await Promise.resolve();
    assert.equal(frames.size, 0);
    assert.equal(scene.parentElement.querySelector('.sea-water'), null);
    if (paused) pause.click();
    complete();
    await finished;
    assert.equal(frames.size, paused ? 0 : 1);
    assert.equal(Boolean(scene.parentElement.querySelector('.sea-water')), !paused);
  }
});

test('海面交接沿用相同画布、呼吸进度和绘制循环，交接当帧就补画海浪', async t => {
  const { root, cover, scene, frames, clear, crest } = mockSea(t, source);
  const water = cover.parentElement.querySelector('.sea-water');
  for (const time of [100, 125]) {
    const [id, draw] = frames.entries().next().value;
    frames.delete(id);
    crest.mock.resetCalls();
    draw(time);
  }
  const previous = crest.mock.calls[0].arguments[1];
  const [pending] = frames.keys();
  root.dataset.cover = 'entering';
  await Promise.resolve();
  assert.equal(cover.parentElement.querySelector('.sea-water'), water);
  crest.mock.resetCalls();
  root.removeAttribute('data-cover');
  await Promise.resolve();
  assert.equal(scene.parentElement.querySelector('.sea-water'), water);
  assert.equal(cover.width, 0);
  assert.equal(scene.style.animationDelay, '-0.025s');
  assert.equal(clear.mock.callCount(), 3);
  assert.equal(crest.mock.calls[0].arguments[1], previous);
  assert.deepEqual([...frames.keys()], [pending]);
});

test('海景只有一处在绘制，手动暂停、离开视区和系统减少动态均可停帧', async t => {
  const { win, doc, root, cover, scene, pause, motion, frames, observe, clear, crest } = mockSea(t, read);
  assert.equal(frames.size, 1);
  assert.equal(cover.width, 390);
  // Use the no-WebGL fallback at 120 Hz. Adjacent frames must actually render
  // different wave heights, not just queue a callback that skips the frame.
  const water = cover.parentElement.querySelector('canvas.sea-water');
  assert.ok(water && water.height > 0 && water.height < 440);
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const [id, draw] = frames.entries().next().value;
    frames.delete(id);
    crest.mock.resetCalls();
    draw(100 + i * 1000 / 120);
    assert.equal(frames.size, 1);
    assert.equal(clear.mock.callCount(), i + 1);
    samples.push(crest.mock.calls[0].arguments[1]);
  }
  assert.equal(new Set(samples).size, samples.length);
  pause.click();
  await Promise.resolve();
  assert.equal(frames.size, 0);
  assert.equal(win.localStorage.getItem('jinghai-still'), '1');
  assert.equal(pause.getAttribute('aria-label'), '播放海景动效');
  root.removeAttribute('data-cover');
  await Promise.resolve();
  assert.equal(frames.size, 0);
  pause.click();
  await Promise.resolve();
  assert.equal(frames.size, 1);
  assert.equal(scene.width, 390);
  assert.equal(cover.width, 0);
  assert.equal(scene.parentElement.querySelector('.sea-water'), water);
  assert.equal(doc.querySelectorAll('.sea-water').length, 1);
  Object.defineProperty(doc, 'hidden', { value: true, configurable: true });
  doc.dispatchEvent(new win.Event('visibilitychange'));
  assert.equal(frames.size, 0);
  Object.defineProperty(doc, 'hidden', { value: false, configurable: true });
  doc.dispatchEvent(new win.Event('visibilitychange'));
  assert.equal(frames.size, 1);
  observe([{ target: scene.parentElement, isIntersecting: false }]);
  assert.equal(frames.size, 0);
  observe([{ target: scene.parentElement, isIntersecting: true }]);
  assert.equal(frames.size, 1);
  motion.matches = true;
  motion.dispatchEvent(new win.Event('change'));
  assert.equal(frames.size, 0);
  assert.equal(pause.hidden, true);
});
