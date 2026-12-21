const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setImmediate: nextTick } = require('node:timers/promises');
const { JSDOM } = require('jsdom');
const ejs = require('ejs');

const theme = file => readFileSync(join(__dirname, '../themes/jinghai', file), 'utf8');
const template = ejs.render(theme('layout/_partial/search.ejs'), {
  config: { search: { path: 'search.json' } },
  url_for: path => '/blog/' + path
});
const script = theme('source/js/search.js');
const post = {
  title: '第一次写日记',
  url: '/blog/2026/04/11/%E6%97%A5%E8%AE%B0/',
  content: '今天终于搭建好了我的博客。',
  description: '新的开始',
  tags: ['生活'],
  categories: ['大学人生']
};
const ok = data => ({ ok: true, json: async () => data });

function page(t, fetch = async () => ok([post]), setup) {
  const { window } = new JSDOM('<button data-search-open>搜索</button>' + template, {
    url: 'https://example.org/blog/archives/',
    pretendToBeVisual: true,
    runScripts: 'outside-only'
  });
  t.after(() => window.close());
  const doc = window.document;
  const select = selector => doc.querySelector(selector);
  const dialog = select('dialog');
  // jsdom exposes HTMLDialogElement but does not implement the native modal methods.
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new window.Event('close'));
  };
  window.fetch = t.mock.fn(fetch);
  setup?.(window);
  window.eval(script);
  const input = select('input');
  function query(value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  const key = (name, options) => doc.activeElement.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, cancelable: true, bubbles: true, ...options })
  );
  return { dialog, input, query, key, select, doc, open: select('[data-search-open]'), fetchMock: window.fetch.mock };
}

function animatedPage(t) {
  const effects = [];
  let media;
  const view = page(t, undefined, window => {
    media = new window.EventTarget();
    window.matchMedia = () => media;
    window.visualViewport = Object.assign(new window.EventTarget(), { height: 780 });
    window.HTMLElement.prototype.animate = function (frames, options) {
      const effect = { frames, options, target: this, reverse: t.mock.fn(), cancel: t.mock.fn() };
      effects.push(effect);
      return effect;
    };
  });
  const win = view.doc.defaultView;
  view.open.getBoundingClientRect = () => new win.DOMRect(320, 20, 44, 44);
  view.dialog.getBoundingClientRect = () => new win.DOMRect(12, 12, 366, 320);
  return { ...view, win, effects, media };
}

test('弹出从搜索图标开始，收回中按快捷键原路展开，结束才还原焦点', t => {
  const { open, dialog, input, doc, key, effects, select, win } = animatedPage(t);
  open.click();
  assert.equal(doc.activeElement, input);
  assert.equal(effects[0].target, select('.search-sheet'));
  assert.equal(effects[0].frames[0].transform, 'translate(-14px, 8px)');
  assert.equal(effects[0].frames[0].scale, `${44 / 366} ${44 / 320}`);
  assert.equal(effects[0].frames.at(-1).opacity, 1, '展开完成保留同一块底板');
  assert.ok(effects[1].frames.every(frame => !frame.transform));
  key('Escape', { isComposing: true });
  assert.equal(effects[0].reverse.mock.callCount(), 0);
  key('Escape');
  key('k', { metaKey: true });
  assert.equal(effects.length, 2);
  assert.ok(effects.every(effect => effect.reverse.mock.callCount() === 2));
  effects[0].onfinish();
  assert.ok(dialog.open);
  win.visualViewport.height = 360;
  win.visualViewport.dispatchEvent(new win.Event('resize'));
  assert.equal(dialog.style.getPropertyValue('--search-height'), '360px');
  select('[data-search-close]').click();
  dialog.click();
  assert.equal(effects[2].options.direction, 'reverse');
  assert.equal(effects.length, 4);
  assert.ok(dialog.open);
  effects[2].onfinish();
  assert.ok(!dialog.open);
  assert.equal(doc.activeElement, open);
  assert.equal(dialog.style.getPropertyValue('--search-height'), '');
});

test('从底部导航进入搜索时位移不随底板缩放，收起时返回原图标', t => {
  const { open, win, effects, select, doc } = animatedPage(t);
  open.getBoundingClientRect = () => new win.DOMRect(286, 768, 58, 60);
  open.click();
  assert.equal(effects[0].frames[0].translate, '-34px 756px');
  assert.equal(effects[0].frames.at(-1).translate, 'none');
  assert.ok(effects[1].frames.every(frame => !frame.translate && !frame.scale));
  effects[0].onfinish();
  select('[data-search-close]').click();
  assert.equal(effects[2].options.direction, 'reverse');
  assert.equal(effects[2].frames[0].translate, '-34px 756px');
  effects[2].onfinish();
  assert.equal(doc.activeElement, open);
});

test('系统取消和减少动态效果不会留下遮罩，也不会在收回期间打开旧结果', async t => {
  const { open, dialog, win, key, select, effects, media, query } = animatedPage(t);
  open.click();
  await nextTick();
  effects[0].onfinish();
  query('日记');
  const link = select('[data-post-link]');
  const onClick = t.mock.fn();
  link.addEventListener('click', onClick);
  key('Enter');
  assert.equal(dialog.dispatchEvent(new win.Event('cancel', { cancelable: true })), false);
  await new Promise(resolve => win.requestAnimationFrame(resolve));
  assert.ok(dialog.open);
  assert.equal(onClick.mock.callCount(), 0);
  assert.equal(link.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })), false);
  assert.ok(dialog.open, '退场期间的链接激活不能提前关闭弹窗');
  media.matches = true;
  media.dispatchEvent(new win.Event('change'));
  assert.ok(!dialog.open);
  open.click();
  dialog.click();
  assert.ok(!dialog.open);
  assert.equal(effects.length, 4);
});

test('首次打开时按需加载，未完成的请求和已加载的索引都可复用', async t => {
  const { open, select, fetchMock, query, dialog } = page(t);
  assert.equal(fetchMock.callCount(), 0);
  open.click();
  assert.match(select('[role=status]').textContent, /正在加载/);
  dialog.close();
  open.click();
  query('博客');
  await nextTick();
  assert.equal(fetchMock.calls[0].arguments[0], '/blog/search.json');
  assert.equal(select('[data-post-link]').pathname, post.url);
  dialog.close();
  open.click();
  assert.equal(fetchMock.callCount(), 1);
});

test('标题、摘要、分类、标签、日期和多个中文关键词能检索到同一篇文章', async t => {
  const { open, select, query } = page(t);
  open.click();
  await nextTick();
  for (const word of ['日记', '开始', '大学人生', '生活', '２０２６-０４-１１', '2026年4月11日', '04.11', '生活  博客']) {
    query(word);
    assert.equal(select('.post-title')?.textContent, post.title, word);
  }
  query('生活 火星');
  assert.equal(select('[data-post-link]'), null);
  assert.match(select('[role=status]').textContent, /没有找到/);
  query('  ');
  assert.doesNotMatch(select('[role=status]').textContent, /没有找到/);
});

test('索引加载失败后可以重试，保留已输入的关键词', async t => {
  let tries = 0;
  const { open, select, query, input, doc } = page(t, async () => ++tries === 1 ? { ok: false } : ok([post]));
  open.click();
  query('博客');
  await nextTick();
  const retry = select('[data-search-retry]');
  assert.equal(retry.hidden, false);
  retry.click();
  await nextTick();
  assert.equal(retry.hidden, true);
  assert.equal(doc.activeElement, input);
  assert.equal(select('.post-title').textContent, post.title);
});

test('快捷键、中文输入法、键盘选取及关闭后焦点恢复', async t => {
  const { doc, key, select, query, input, open, dialog } = page(t);
  open.focus();
  key('k', { ctrlKey: true });
  assert.equal(doc.activeElement, input);
  await nextTick();
  query('日记');
  const link = select('[data-post-link]');
  let clicked = 0;
  link.addEventListener('click', event => { event.preventDefault(); clicked++; });
  key('Enter', { isComposing: true });
  assert.equal(clicked, 0);
  key('ArrowDown');
  assert.equal(doc.activeElement, link);
  key('ArrowUp');
  assert.equal(doc.activeElement, input);
  assert.equal(key('Enter'), false, '回车打开首条结果时阻止输入框的默认操作');
  assert.equal(clicked, 0);
  await new Promise(resolve => doc.defaultView.requestAnimationFrame(resolve));
  assert.equal(clicked, 1);
  assert.ok(!dialog.open);
  open.click();
  key('Escape');
  assert.ok(!dialog.open);
  assert.equal(doc.activeElement, open);
  open.click();
  select('[data-search-close]').click();
  assert.equal(doc.activeElement, open);
  key('k', { metaKey: true });
  assert.ok(dialog.open);
  dialog.click();
  assert.ok(!dialog.open);
});

test('长按回车、取消搜索或输入发生变化时，不跳转到旧结果', async t => {
  const { doc, key, select, query, open } = page(t);
  let clicks = 0;
  select('#search-results').addEventListener('click', event => { event.preventDefault(); clicks++; });
  open.click();
  await nextTick();
  const frame = () => new Promise(resolve => doc.defaultView.requestAnimationFrame(resolve));
  query('日记');
  key('Enter', { repeat: true });
  await frame();
  key('Enter');
  query('火星');
  await frame();
  query('日记');
  key('Enter');
  key('Escape');
  await frame();
  assert.equal(clicks, 0);
});

test('按纯文本渲染检索结果，只允许站内链接', async t => {
  const item = { ...post, title: '<b>日记</b>', content: '<img src="x">日记' };
  const { open, select, query, doc } = page(t, async () => ok([
    item, { ...post, url: '//example.net/' }, { ...post, url: 'javascript:alert(1)' }, { ...post, url: '//' }
  ]));
  open.click();
  await nextTick();
  query('日记');
  assert.equal(doc.querySelectorAll('[data-post-link]').length, 1);
  assert.equal(select('.post-title').textContent, item.title);
  assert.equal(select('#search-results img'), null);
});

test('空查询只推荐最近四篇站内文章，实际检索仍保持索引顺序', async t => {
  const posts = [2, 5, 3, 4, 1].map(day => ({
    ...post, title: '日记 ' + day, url: '/blog/2026/04/0' + day + '/post/'
  }));
  const { open, select, query, doc } = page(t, async () => ok([
    ...posts, { ...post, url: '//example.net/2026/12/01/post/' }
  ]));
  open.click();
  await nextTick();
  assert.equal(select('[role=status]').textContent, '最近发布');
  assert.deepEqual([...doc.querySelectorAll('#search-recent time')].map(date => date.dateTime),
    ['2026-04-05', '2026-04-04', '2026-04-03', '2026-04-02']);
  assert.equal(select('#search-results a'), null);
  query('日记');
  assert.equal(select('#search-recent a'), null);
  assert.equal(select('#search-results a').pathname, posts[0].url);
  query('火星');
  assert.equal(select('.search-list a'), null);
  query('  ');
  assert.equal(select('#search-recent a').pathname, posts[1].url);
  assert.equal(select('#search-results a'), null);
});

test('空查询回车和输入法不会打开推荐，方向键可选择，另开标签保留弹窗', async t => {
  const { doc, open, select, input, key, dialog } = page(t);
  open.click();
  await nextTick();
  const link = select('#search-recent a');
  let clicks = 0;
  link.addEventListener('click', event => { event.preventDefault(); clicks++; });
  key('Enter');
  await new Promise(resolve => doc.defaultView.requestAnimationFrame(resolve));
  assert.equal(clicks, 0);
  key('ArrowDown', { isComposing: true });
  assert.equal(doc.activeElement, input);
  key('ArrowDown');
  assert.equal(doc.activeElement, link);
  key('ArrowUp');
  assert.equal(doc.activeElement, input);
  link.dispatchEvent(new doc.defaultView.MouseEvent('click', {
    ctrlKey: true, bubbles: true, cancelable: true
  }));
  assert.ok(dialog.open);
  link.click();
  assert.ok(!dialog.open);
  assert.equal(doc.activeElement, open);
});

test('索引为空时打开、输入和清空都不显示推荐', async t => {
  const { open, select, query } = page(t, async () => ok([]));
  open.click();
  await nextTick();
  for (const value of ['', '生活', ' ']) {
    query(value);
    assert.equal(select('.search-list a'), null);
    assert.equal(select('[role=status]').textContent, '还没有文章');
  }
});
