'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setImmediate: flush } = require('node:timers/promises');
const { JSDOM } = require('jsdom');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');

function stage(t, reduced = false) {
  const { window: win } = new JSDOM(read('public/index.html'), {
    url: 'https://example.test/#posts', runScripts: 'outside-only', pretendToBeVisual: true
  });
  t.after(() => win.close());
  const doc = win.document;
  const $ = selector => doc.querySelector(selector);
  const media = Object.assign(new win.EventTarget(), { matches: reduced });
  win.matchMedia = () => media;
  const frames = new Map();
  let id = 0;
  win.requestAnimationFrame = fn => { frames.set(++id, fn); return id; };
  win.cancelAnimationFrame = key => frames.delete(key);
  function tick(time) {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const run of callbacks) run(time);
  }
  const load = name => win.eval(read('themes/jinghai/source/js/' + name + '.js'));
  const key = value => doc.activeElement.dispatchEvent(
    new win.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true })
  );
  return { win, doc, $, load, key, frames, tick, media };
}

test('快捷导航沿用分类和写作链接，看海先收起菜单再调用原封面', t => {
  const { win, $, load, tick } = stage(t);
  const category = $('#site-nav [data-icon="grid"]').href;
  const writer = $('.write-link').href;
  const cover = $('.open-sea');
  cover.hidden = false;
  const watch = t.mock.fn();
  cover.addEventListener('click', watch);
  win.scrollTo = t.mock.fn();
  load('goo');
  const trigger = $('.fan-trigger');
  const menu = $('#tide-fan');
  assert.ok(menu.hidden);
  assert.equal(trigger.getAttribute('aria-controls'), menu.id);
  trigger.click();
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(menu.hidden, false);
  const [sea, grid, write] = menu.querySelectorAll('a');
  assert.deepEqual([sea, grid, write].map(a => a.getAttribute('aria-label')), ['看海', '分类', '写文章']);
  assert.equal(sea.href, win.location.origin + '/');
  assert.equal(grid.href, category);
  assert.equal(write.href, writer);
  assert.equal(write.target, '_blank');
  assert.ok(write.relList.contains('noopener'));
  sea.click();
  assert.ok(menu.hidden);
  assert.equal(watch.mock.callCount(), 0);
  tick(16);
  assert.equal(watch.mock.callCount(), 1);
});

test('方向键进入快捷导航，展开途中 Esc 取消并归还焦点，不残留动画', t => {
  const { $, load, doc, key, frames, tick } = stage(t);
  load('goo');
  const trigger = $('.fan-trigger');
  trigger.focus();
  key('ArrowUp');
  assert.equal(doc.activeElement, $('#tide-fan [aria-label="分类"]'));
  key('ArrowRight');
  assert.equal(doc.activeElement, $('#tide-fan [aria-label="写文章"]'));
  tick(0);
  tick(170);
  key('Escape');
  assert.equal(doc.activeElement, trigger);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal($('#tide-fan').getAttribute('aria-hidden'), 'true');
  tick(185);
  tick(1200);
  assert.ok($('#tide-fan').hidden);
  assert.equal(frames.size, 0);
});

test('未配置写作入口时保留标签，减少动态时即开即关，封面打开时不可展开', t => {
  const { $, load, doc, frames } = stage(t, true);
  $('.write-link')?.remove();
  const tags = $('#site-nav [data-icon="tag"]').href;
  load('goo');
  const trigger = $('.fan-trigger');
  trigger.click();
  assert.equal($('#tide-fan [aria-label="标签"]').href, tags);
  assert.equal($('#tide-fan').hidden, false);
  assert.equal(frames.size, 0);
  $('main').click();
  assert.ok($('#tide-fan').hidden);
  doc.documentElement.dataset.cover = 'open';
  trigger.click();
  assert.ok($('#tide-fan').hidden);
  assert.equal(frames.size, 0);
});

test('搜索仅空结果出现水滴，命中时移除，减少动态或关闭搜索均停止绘制', async t => {
  const { $, win, doc, load, frames, media } = stage(t);
  const dialog = $('#site-search');
  const input = $('#search-query');
  const open = $('[data-search-open]');
  const records = JSON.parse(read('public/search.json'));
  win.fetch = async () => ({ ok: true, json: async () => records });
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new win.Event('close')); };
  win.HTMLCanvasElement.prototype.getContext = () => ({
    setTransform() {}, clearRect() {}, beginPath() {}, arc() {}, fill() {}
  });
  load('search');
  load('orb');
  assert.equal(frames.size, 0);
  open.click();
  await flush();
  assert.equal(doc.activeElement, input);
  assert.equal($('.tide-drop'), null);
  async function type(value) {
    input.value = value;
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    await flush();
  }
  await type('prism-no-result-9f630');
  assert.ok($('.tide-drop[aria-hidden="true"]'));
  assert.equal(frames.size, 1);
  media.matches = true;
  media.dispatchEvent(new win.Event('change'));
  assert.equal(frames.size, 0);
  assert.equal($('.tide-live'), null);
  await type(records[0].title);
  assert.ok($('#search-results a'));
  assert.equal($('.tide-drop'), null);
  media.matches = false;
  media.dispatchEvent(new win.Event('change'));
  assert.equal(frames.size, 1);
  $('[data-search-close]').click();
  await flush();
  assert.equal(frames.size, 0);
  assert.equal(doc.activeElement, open);
});
