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
    '<a class="cover" href="#posts"></a><nav id="site-nav"></nav>' +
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

test('指针离开导航时回到键盘焦点，焦点移出后恢复当前页', t => {
  const { win } = page(t, '/');
  const nav = win.document.getElementById('site-nav');
  nav.innerHTML = '<a href="/" aria-current="page"></a><a href="/a/"></a><a href="/b/"><span></span></a>';
  const current = nav.querySelector('[aria-current]');
  win.eval(script('jinghai'));
  const check = over => {
    assert.equal(nav.style.getPropertyValue('--over'), over);
    assert.equal(nav.hasAttribute('data-preview'), !!over);
    assert.deepEqual([...nav.querySelectorAll('[aria-current="page"]')], [current]);
  };
  nav.querySelector('[href="/a/"]').focus();
  check('1');
  const over = new win.Event('pointerover', { bubbles: true });
  nav.querySelector('span').dispatchEvent(Object.assign(over, { pointerType: 'mouse' }));
  check('2');
  nav.dispatchEvent(new win.Event('pointerleave'));
  check('1');
  win.document.querySelector('main').focus();
  check('');
});

test('阅读滚动每帧只采集一次位置，触底和回弹保持进度与导航正确', t => {
  const {win} = page(t, '/journal/');
  const doc = win.document;
  const progress=doc.createElement('div');
  progress.className = 'read-progress';
  doc.body.append(progress);
  const nav = doc.querySelector('nav');
  Object.defineProperty(doc.documentElement,'scrollHeight',{value:win.innerHeight + 1000});
  let y=0, reads=0, frame;
  Object.defineProperty(win,'scrollY',{get(){ reads++; return y; }});
  win.requestAnimationFrame = cb => {frame=cb;return 1;};
  win.eval(script('jinghai'));
  for(const [offset,fraction,tucked] of [[520,.52,true],[1200,1,false],[-20,0,false]]) {
    y=offset;
    reads=0;
    win.dispatchEvent(new win.Event('scroll'));
    frame();
    assert.equal(reads,1);
    assert.equal(nav.hasAttribute('data-tucked'),tucked);
    assert.equal(progress.style.transform,'scaleX('+fraction+')');
  }
});

test('卡片跟光每帧只取最后一次鼠标位置，触摸或减少动效时停用', t => {
  const { win, motion } = page(t, '/');
  const card = win.document.querySelector('main');
  card.className = 'post-item';
  card.getBoundingClientRect = () => ({ left: 12, top: 25 });
  const media = win.matchMedia;
  win.matchMedia = query => query.includes('pointer: fine') ? { matches: true } : media(query);
  const frames = [];
  win.requestAnimationFrame = callback => frames.push(callback);
  win.eval(script('jinghai'));
  const move = (pointerType, clientX, clientY) => card.dispatchEvent(Object.assign(
    new win.MouseEvent('pointermove', { clientX, clientY }), { pointerType }
  ));
  move('touch', 30, 40);
  motion.matches = true;
  move('mouse', 50, 60);
  assert.equal(frames.length, 0);
  motion.matches = false;
  move('mouse', 40, 55);
  move('mouse', 70, 90);
  assert.equal(frames.length, 1);
  assert.equal(card.style.getPropertyValue('--x'), '');
  frames.shift()();
  assert.equal(card.style.getPropertyValue('--x'), '58px');
  assert.equal(card.style.getPropertyValue('--y'), '65px');
  move('mouse', 100, 120);
  motion.matches = true;
  frames.shift()();
  assert.equal(card.style.getPropertyValue('--x'), '58px');
});

test('列表离开和返回只联动对应文章的可见配图，过渡结束后清理', async t => {
  const { win } = page(t, '/#posts');
  const main = win.document.querySelector('main');
  main.innerHTML = ['/other/', '/note/', '/hidden/'].map(path =>
    `<a class="post-link" href="${path}"><img class="post-art"></a>`
  ).join('');
  const pictures = [...main.querySelectorAll('img')];
  for (const art of pictures) {
    const top = art.parentElement.pathname === '/hidden/' ? win.innerHeight : 20;
    art.getBoundingClientRect = () => ({ top, bottom: top + 40 });
  }
  win.CSSViewTransitionRule = class {};
  win.eval(script('jinghai'));
  const active = () => pictures.filter(art => art.style.viewTransitionName).map(art => [
    art.parentElement.pathname, art.style.viewTransitionName
  ]);
  for (const type of ['pageswap', 'pagereveal']) {
    for (const path of ['/missing/', '/hidden/', '/note/']) {
      const other = { url: win.location.origin + path + '?ref=test' };
      const event = new win.Event(type);
      if (type === 'pageswap') event.activation = { navigationType: 'push', entry: other };
      else win.navigation = { activation: { navigationType: 'push', from: other } };
      event.viewTransition = { finished: Promise.resolve() };
      win.dispatchEvent(event);
      assert.deepEqual(active(), path === '/note/' ? [['/note/', 'entry-art']] : [], type + path);
      await event.viewTransition.finished;
      assert.deepEqual(active(), []);
    }
  }
});

function travelPage(t, { reader = false, record, mode = 'app', narrow = false } = {}) {
  const { win } = page(t, reader ? '/note/' : '/#posts');
  const { document: doc, sessionStorage: storage } = win;
  const root = doc.documentElement;
  if (mode) root.dataset.motion = mode;
  if (narrow) win.innerWidth = 390;
  const main = doc.querySelector('main');
  main.className = reader ? 'reader' : '';
  main.innerHTML = reader
    ? '<a class="return" href="/#posts">返回</a><span class="post-art"><img></span><a class="home" href="/#posts">首页</a>'
    : '<article class="post-item"><a class="post-link" href="/note/"><span class="post-art"><img></span><h2 class="post-title">日记</h2></a></article>';
  const art = main.querySelector('.post-art');
  const link = main.querySelector('a');
  const bounds = () => ({ left: 24, right: 724, width: 700, top: 126, bottom: 460 });
  art.getBoundingClientRect = bounds;
  if (!reader) main.querySelector('article').getBoundingClientRect = bounds;
  win.scrollTo = t.mock.fn();
  link.scrollIntoView = t.mock.fn();
  win.CSSViewTransitionRule = class {};
  if (record) storage.setItem('jinghai-origin', JSON.stringify(record));
  win.eval(script('jinghai'));
  win.addEventListener('click', e => e.preventDefault());
  function reveal() {
    const url = win.location.origin + (reader ? '/#posts' : '/note/');
    win.navigation = { activation: { navigationType: 'push', from: { url } } };
    const viewTransition = { finished: Promise.resolve() };
    win.dispatchEvent(Object.assign(new win.Event('pagereveal'), { viewTransition }));
    return viewTransition.finished;
  }
  return { win, root, link, art, reveal, read: () => JSON.parse(storage.getItem('jinghai-origin')) };
}

test('文章按原卡片位置展开并收回，电影叠映保持整幅画面，结束后清空临时样式', async t => {
  for (const mode of ['app', 'depth', 'cinema']) {
    const initial = travelPage(t, { mode });
    initial.win.scrollY = 312;
    initial.art.dispatchEvent(new initial.win.MouseEvent('click', { ctrlKey: true, cancelable: true, bubbles: true }));
    assert.equal(initial.read(), null);
    initial.art.click();
    const record = initial.read();
    assert.equal(record.kind, 'open');
    assert.equal(record.bounds, 'inset(126px 300px 308px 24px round 22px)');
    const reader = travelPage(t, { reader: true, mode, record });
    const opening = reader.reveal();
    assert.equal(reader.root.dataset.trip, 'open');
    assert.equal(reader.root.style.getPropertyValue('--card-window'), record.bounds);
    assert.equal(reader.art.style.viewTransitionName || '', mode === 'cinema' ? '' : 'entry-art');
    await opening;
    assert.equal(reader.root.dataset.trip, undefined);
    assert.equal(reader.root.style.getPropertyValue('--card-window'), '');
    reader.link.click();
    assert.equal(reader.read().kind, 'close');
    const returned = travelPage(t, { mode, record: reader.read() });
    const closing = returned.reveal();
    assert.equal(returned.root.dataset.trip, 'close');
    assert.equal(returned.win.scrollTo.mock.calls[0].arguments[0].top, 312);
    assert.equal(returned.read(), null);
    await closing;
    assert.equal(returned.root.dataset.trip, undefined);
  }
});

test('连续过渡沿用已加载的配图，不裁切整页，返回后清除动效标记', async t => {
  for (const mode of ['', 'silk']) {
    const list = travelPage(t, { mode });
    list.art.click();
    const reader = travelPage(t, { mode, reader: true, record: list.read() });
    const url = 'https://example.test/images/diary.webp';
    for (const destination of ['open', 'close']) {
      const { art, root, reveal } = destination === 'open' ? reader : travelPage(t, { mode, record: reader.read() });
      Object.defineProperties(art.querySelector('img'), { naturalWidth: { value: 1080 }, currentSrc: { value: url } });
      const finished = reveal();
      assert.equal(root.dataset.trip, destination);
      assert.equal(art.style.viewTransitionName, 'entry-art');
      assert.equal(root.style.getPropertyValue('--card-window'), '');
      assert.equal(root.style.getPropertyValue('--artwork'), 'url("' + url + '")');
      assert.ok(root.hasAttribute('data-artwork'));
      await finished;
      assert.equal(root.dataset.trip, undefined);
      assert.ok(!root.hasAttribute('data-artwork'));
      assert.equal(root.style.getPropertyValue('--artwork'), '');
      assert.equal(art.style.viewTransitionName, '');
      if (destination === 'open') reader.link.click();
    }
  }
});

test('导航连续过渡按栏目先后确定方向，中断后清理，减少动效时不启动', async t => {
  const { win, motion } = page(t, '/archives/');
  const root = win.document.documentElement;
  const header = win.document.createElement('header');
  header.className = 'site-header';
  win.document.body.prepend(header);
  header.append(win.document.getElementById('site-nav'));
  win.document.getElementById('site-nav').innerHTML =
    '<a href="/#posts">首页</a><a href="/archives/" aria-current="page">归档</a><a href="/tags/">标签</a>';
  win.CSSViewTransitionRule = class {};
  win.eval(script('jinghai'));
  for (const [path, direction] of [['/#posts', 'next'], ['/tags/', 'previous'], ['/note/', 'page']]) {
    win.navigation = { activation: { navigationType: 'push', from: { url: win.location.origin + path } } };
    const viewTransition = { finished: Promise.reject(new Error('skipped')) };
    win.dispatchEvent(Object.assign(new win.Event('pagereveal'), { viewTransition }));
    assert.equal(root.dataset.trip, direction);
    assert.equal(header.style.viewTransitionName, 'site-bar');
    await viewTransition.finished.catch(() => {});
    assert.equal(root.dataset.trip, undefined);
    assert.equal(header.style.viewTransitionName, '');
  }
  motion.matches = true;
  win.dispatchEvent(Object.assign(new win.Event('pagereveal'), { viewTransition: { finished: Promise.resolve() } }));
  assert.equal(root.dataset.trip, undefined);
  assert.equal(header.style.viewTransitionName, '');
});

test('手机地址栏收起或展开，仅高度变化仍衔接文章配图',async t => {
  const list = travelPage(t, {narrow:true,mode:''});
  list.link.click();
  for (const delta of [-76,64]) {
    const reader = travelPage(t, {narrow:true,mode:'',reader:true,record:list.read()});
    reader.win.innerHeight += delta;
    const done = reader.reveal();
    assert.equal(reader.root.dataset.trip,'open');
    assert.equal(reader.art.style.viewTransitionName,'entry-art');
    await done;
  }
});

test('手机隐藏来源时，正文返回只恢复刚刚打开该文章的站内归档', t => {
  const active = { list: '/archives/2026/12/', kind: 'open', post: '/note/', time: Date.now() };
  for (const [record, expected] of [
    [active, active.list],
    [{ ...active, list: '//other.example/archives/' }, '/#posts'],
    [{ ...active, list: '/archives/../other/' }, '/#posts'],
    [{ ...active, time: Date.now() - 6000 }, '/#posts'],
    [{ ...active, post: '/else/' }, '/#posts']
  ]) {
    const { win } = page(t, '/note/');
    const doc = win.document;
    doc.querySelector('nav').innerHTML = '<a data-icon="archive" href="/archives/">归档</a>';
    doc.querySelector('main').innerHTML = '<a class="return" href="/#posts">返回</a>';
    win.sessionStorage.setItem('jinghai-origin', JSON.stringify(record));
    win.eval(script('jinghai'));
    assert.equal(doc.querySelector('.return').href, win.location.origin + expected);
  }
});

test('点首页不沿用返回位置，改变宽度后返回定位到卡片，旧记录和过期点击不触发回位', async t => {
  const initial = travelPage(t);
  initial.link.click();
  const reader = travelPage(t, { reader: true, record: initial.read() });
  reader.win.document.querySelector('.home').click();
  assert.equal(reader.read(), null);
  const record = { ...initial.read(), kind: 'close' };
  const mobile = travelPage(t, { record, narrow: true });
  await mobile.reveal();
  assert.equal(mobile.win.scrollTo.mock.callCount(), 0);
  assert.equal(mobile.link.scrollIntoView.mock.calls[0].arguments[0].block, 'center');
  for (const invalid of [{ ...record, time: Date.now() - 6000 }, { ...record, post: '/other/' }]) {
    const stale = travelPage(t, { record: invalid });
    await stale.reveal();
    assert.equal(stale.win.scrollTo.mock.callCount(), 0);
    assert.equal(stale.link.scrollIntoView.mock.callCount(), 0);
  }
});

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
  win.document.documentElement.dataset.cover = 'open';
  win.dispatchEvent(Object.assign(new win.Event('pagereveal'), { viewTransition: { skipTransition } }));
  assert.equal(skipTransition.mock.callCount(), 2);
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
