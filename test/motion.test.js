'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const script = name => readFileSync(join(__dirname, '../themes/jinghai/source/js', name + '.js'), 'utf8');

function page(t, path) {
  const { window: win } = new JSDOM(
    '<a class="cover" href="#posts"></a><button class="menu-toggle"></button><nav id="site-nav"></nav>' +
    '<main tabindex="-1"></main><a class="back-top"></a>',
    { url: 'https://example.test' + path, runScripts: 'outside-only', pretendToBeVisual: true }
  );
  t.after(() => win.close());
  win.scrollTo = () => {};
  const motion = new win.EventTarget();
  motion.matches = false;
  win.matchMedia = () => motion;
  const cancel = t.mock.fn();
  const animate = win.HTMLElement.prototype.animate = t.mock.fn(() => ({ cancel }));
  return { win, animate, cancel, motion };
}

test('切换页面只播放一次过渡，前进后退不叠加动画', t => {
  const { win, animate } = page(t, '/archives/');
  win.CSSViewTransitionRule = class {};
  win.eval(script('jinghai'));
  assert.equal(animate.mock.callCount(), 0);
  const skipTransition = t.mock.fn();
  for (const navigationType of ['push', 'traverse']) {
    win.dispatchEvent(Object.assign(new win.Event('pageswap'), {
      activation: { navigationType }, viewTransition: { skipTransition }
    }));
    assert.equal(skipTransition.mock.callCount(), Number(navigationType === 'traverse'));
  }
});

test('旧浏览器从历史记录、锚点进入或开启减少动效时跳过入场动画', t => {
  for (const mode of ['navigate', 'back_forward', 'reload', 'anchor', 'reduced']) {
    const { win, animate, cancel, motion } = page(t, mode === 'anchor' ? '/#posts' : '/archives/');
    motion.matches = mode === 'reduced';
    win.performance.getEntriesByType = () => [{ type: ['anchor', 'reduced'].includes(mode) ? 'navigate' : mode }];
    win.eval(script('jinghai'));
    assert.equal(animate.mock.callCount(), Number(mode === 'navigate'), mode);
    win.dispatchEvent(new win.Event('pagehide'));
    assert.equal(cancel.mock.callCount(), animate.mock.callCount());
  }
});

test('封面淡出过程中离开，浏览器恢复时直接显示文章列表', async t => {
  const { win, animate, cancel } = page(t, '/');
  win.eval(script('cover'));
  await once(win, 'DOMContentLoaded');
  const change = once(win, 'hashchange');
  win.document.querySelector('.cover').click();
  await change;
  const root = win.document.documentElement;
  assert.equal(root.dataset.cover, 'entering');
  win.dispatchEvent(new win.PageTransitionEvent('pagehide', { persisted: true }));
  assert.equal(cancel.mock.callCount(), 1);
  win.dispatchEvent(new win.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(root.hasAttribute('data-cover'), false);
  assert.equal(win.location.hash, '#posts');
  assert.equal(animate.mock.callCount(), 1);
});
