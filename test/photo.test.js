const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const script = readFileSync(join(__dirname, '../themes/jinghai/source/js/photo.js'), 'utf8');
function page(t, { loaded = true, width = 1200, dialog = true } = {}) {
  const { window: win } = new JSDOM(
    '<main class="reader"><span class="post-art" aria-hidden="true" style="border-top-left-radius:18px">' +
    '<img src="/diary.webp" style="object-position:50% 40%" alt=""></span></main>',
    { url: 'https://example.test/post/', runScripts: 'outside-only' });
  t.after(() => win.close());
  const doc = win.document;
  const source = doc.querySelector('img');
  Object.defineProperties(source, { complete: { value: loaded }, naturalWidth: { value: width } });
  source.getBoundingClientRect = () => ({ left: 200, top: 220, width: 600, height: 240 });
  win.HTMLImageElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 80, width: 1000, height: 600 });
  const motion = new win.EventTarget();
  win.matchMedia = () => motion;
  if (dialog) {
    win.HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector('button').focus(); };
    win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  }
  const effects = [];
  win.HTMLElement.prototype.animate = function (frames) {
    const effect = { frames, cancel: t.mock.fn(), reverse: t.mock.fn() };
    effects.push(effect);
    return effect;
  };
  win.eval(script);
  return { win, doc, source, art: source.parentNode, motion, effects,
    open: doc.querySelector('.photo-open'), viewer: doc.querySelector('dialog') };
}

test('图片加载后才提供看图入口，图片损坏或不支持原生弹窗时保持原样', t => {
  for (const options of [{ loaded: false }, { width: 0 }, { dialog: false }]) {
    const { win, source, art, viewer } = page(t, options);
    assert.equal(art.getAttribute('aria-hidden'), 'true');
    assert.equal(art.querySelector('button'), null);
    assert.equal(viewer, null);
    if (options.loaded === false) {
      source.dispatchEvent(new win.Event('load'));
      assert.equal(art.hasAttribute('aria-hidden'), false);
      const open = art.querySelector('button');
      assert.equal(open.getAttribute('aria-haspopup'), 'dialog');
      assert.match(open.getAttribute('aria-label'), /放大/);
    }
  }
});

test('看图从实际裁切位置等比展开，点图反向收起并恢复键盘焦点', t => {
  const { doc, open, viewer, source, effects } = page(t);
  open.click();
  assert.ok(viewer.open);
  assert.equal(doc.activeElement, viewer.querySelector('button'));
  const photo = viewer.querySelector('img');
  assert.equal(photo.src, source.src);
  assert.equal(effects[0].frames[0].transform, 'translate(200px, 92px) scale(0.6)');
  assert.equal(effects[0].frames[0].clipPath, 'inset(80px 0px 120px 0px round 30px)');
  effects[0].onfinish();
  const closing = effects.length;
  photo.click();
  assert.deepEqual(effects[closing].frames, effects[0].frames.slice().reverse());
  effects[closing].onfinish();
  assert.ok(!viewer.open);
  assert.equal(doc.activeElement, open);
});

test('只在主动放大时加载大图，还原、关图与旋转都清理缩放状态', t => {
  const { win, source, open, viewer, motion } = page(t);
  motion.matches = true;
  source.dataset.fullSrc = '/original.webp';
  open.click();
  const zoom = viewer.querySelector('.photo-zoom');
  const photo = viewer.querySelector('img');
  for (const action of ['restore', 'resize', 'close']) {
    assert.equal(photo.src, source.src);
    zoom.click();
    assert.ok(viewer.open);
    assert.equal(photo.src, 'https://example.test/original.webp');
    assert.equal(photo.style.width, '2000px');
    win.dispatchEvent(new win.Event('resize'));
    assert.equal(photo.style.width, '2000px', '视口未变时不干扰放大');
    if (action === 'restore') photo.click();
    if (action === 'resize') {
      win.innerWidth = 390;
      win.dispatchEvent(new win.Event('resize'));
    }
    if (action === 'close') viewer.querySelector('button').click();
    assert.equal(viewer.open, action !== 'close');
    assert.equal(photo.style.width, '');
    assert.equal(photo.src, source.src);
    assert.equal(zoom.textContent, '2×');
  }
});

test('查看原图时鼠标拖动不会意外收图，触屏保留原生平移', t => {
  const { win, open, viewer, motion } = page(t);
  motion.matches = true;
  open.click();
  const stage = viewer.querySelector('.photo-stage');
  stage.setPointerCapture = t.mock.fn();
  viewer.querySelector('.photo-zoom').click();
  const drag = pointerType => {
    for (const [type, clientX] of [['pointerdown', 100], ['pointermove', 75], ['pointerup', 75]]) {
      const event = new win.MouseEvent(type, { clientX, buttons: 1, bubbles: true });
      stage.dispatchEvent(Object.assign(event, { pointerType, pointerId: 1 }));
    }
  };
  drag('touch');
  assert.equal(stage.setPointerCapture.mock.callCount(), 0);
  drag('mouse');
  assert.equal(stage.scrollLeft, 25);
  assert.equal(stage.setPointerCapture.mock.callCount(), 1);
  stage.click();
  assert.ok(viewer.open);
  win.innerHeight = 500;
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(stage.classList.contains('magnified'));
});

test('展开中按 Escape 只反向播放一次，旋转屏幕与离开网页时不会残留浮层', t => {
  const { win, doc, open, viewer, effects } = page(t);
  open.click();
  const escape = new win.Event('cancel', { cancelable: true });
  assert.equal(viewer.dispatchEvent(escape), false);
  viewer.click();
  for (const effect of effects) assert.equal(effect.reverse.mock.callCount(), 1);
  win.innerWidth = 390;
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(!viewer.open);
  assert.equal(doc.activeElement, open);
  const next = effects.length;
  open.click();
  win.innerWidth = 844;
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(viewer.open);
  assert.equal(effects[next].cancel.mock.callCount(), 1);
  win.dispatchEvent(new win.Event('pagehide'));
  assert.ok(!viewer.open);
});

test('减少动态效果和跨页配图过渡期间不叠加动画，点击背景或按钮可直接关闭', t => {
  const { win, art, open, viewer, motion, effects } = page(t);
  art.style.viewTransitionName = 'entry-art';
  open.click();
  viewer.querySelector('.photo-shade').click();
  assert.ok(!viewer.open);
  assert.equal(art.style.viewTransitionName, 'entry-art');
  art.style.viewTransitionName = '';
  motion.matches = true;
  open.click();
  viewer.querySelector('button').click();
  assert.ok(!viewer.open);
  assert.equal(effects.length, 0);
  motion.matches = false;
  open.click();
  motion.matches = true;
  motion.dispatchEvent(new win.Event('change'));
  assert.ok(viewer.open);
  assert.equal(effects[0].cancel.mock.callCount(), 1);
  viewer.click();
  assert.ok(!viewer.open);
});
