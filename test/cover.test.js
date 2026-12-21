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

function page(t, path, referrer) {
  const url = new URL(path, origin);
  const { window } = new JSDOM(read(url.pathname + 'index.html'), {
    url: url.href, referrer, runScripts: 'outside-only'
  });
  t.after(() => window.close());
  return window;
}

async function home(t, path, reduced = false) {
  const win = page(t, path);
  const doc = win.document;
  for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const style = doc.createElement('style');
    style.textContent = read(new URL(link.href).pathname);
    doc.head.append(style);
  }
  win.matchMedia = query => ({ matches: reduced && query.includes('prefers-reduced-motion') });
  win.scrollTo = () => {};
  win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(10, 30, 240, 100);
  const animations = [];
  win.HTMLElement.prototype.animate = () => {
    const animation = { cancel() {}, finish() { this.onfinish?.(); } };
    animations.push(animation);
    return animation;
  };
  win.eval(read('js/cover.js'));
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

test('系统启用减少动态效果时点击即可阅读，无需等待动画', async t => {
  const { enter, animations, checkList } = await home(t, '/', true);
  await enter();
  assert.equal(animations.length, 0);
  checkList();
});

test('海景只有一处在绘制，手动暂停、离开视区和系统减少动态均可停帧', async t => {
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
  win.eval(read('js/sea.js'));
  observe([cover, scene].map(target => ({ target: target.parentElement, isIntersecting: true })));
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
