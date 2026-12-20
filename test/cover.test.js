'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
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
  const assets = 'script[src="/js/cover.js"], link[href="/css/cover.css"]';
  assert.equal(doc.querySelectorAll(assets).length, 2);
  const path = doc.querySelector('main a[data-post-link]').pathname;
  for (const route of [path, '/archives/']) {
    assert.equal(page(t, route).document.querySelector('.cover, ' + assets), null);
  }
  for (const from of [undefined, '/', '/archives/']) {
    const win = page(t, path, from && origin + from);
    win.matchMedia = () => ({ matches: false, addEventListener() {} });
    win.eval(read('js/jinghai.js'));
    const expected = from === '/archives/' ? from : '/#posts';
    assert.equal(win.document.querySelector('.return').href, origin + expected);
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
