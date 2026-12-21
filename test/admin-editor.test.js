'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setImmediate: tick } = require('node:timers/promises');
const { JSDOM, VirtualConsole } = require('jsdom');

const asset = name => readFileSync(join(__dirname, '../admin/public', name), 'utf8');
const post = {
  title: '海边的早晨', description: '随笔', slug: 'morning', content: '## 天亮了\n\n潮水退去。',
  categories: ' 生活，旅行, 城市 ', tags: '日记, 海边，, 早餐'
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

async function editor(t, { authenticated = true, publish, mobile = false, saved, manage } = {}) {
  const log = new VirtualConsole();
  const errors = [];
  // jsdom cannot reload the document after a successful logout.
  log.on('jsdomError', err => {
    if (!err.message.startsWith('Not implemented: navigation')) errors.push(err.message);
  });
  const { window } = new JSDOM(asset('index.html'), {
    url: 'https://editor.example.org/', runScripts: 'outside-only',
    pretendToBeVisual: true, virtualConsole: log
  });
  t.after(() => {
    window.close();
    assert.deepEqual(errors, []);
  });
  const doc = window.document;
  const get = id => doc.getElementById(id);
  const form = get('postForm');
  const calls = [];
  window.fetch = async (path, options = {}) => {
    calls.push({ path, ...options });
    if (path === '/api/me') return json(authenticated
      ? { authenticated, user: { login: 'author', name: '作者' } }
      : { authenticated });
    if (path === '/api/logout') return json({ ok: true });
    if (path === '/api/publish' && publish) return publish();
    if (manage && (path === '/api/posts' || path.startsWith('/api/posts?cursor='))) return manage(options, path);
    throw new Error('Unexpected request ' + path);
  };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  window.matchMedia = query => ({ matches: mobile && query.includes('max-width'), addEventListener() {} });
  if (mobile) {
    window.innerWidth = 390;
    window.innerHeight = 844;
    window.visualViewport = Object.assign(new window.EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
  }
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.renderMarkdown = text => {
    const fragment = doc.createDocumentFragment();
    fragment.append(text);
    return fragment;
  };
  if (saved) {
    for (const [key, value] of Object.entries(saved)) window.sessionStorage.setItem(key, value);
  }
  for (const script of ['covers.js', 'cover-picker.js', 'compare.js', 'library.js', 'app.js']) window.eval(asset(script));
  await tick();

  function write(fields = post) {
    for (const [name, value] of Object.entries(fields)) {
      const field = form.elements.namedItem(name);
      field.value = value;
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
  }
  const values = () => Object.fromEntries(new window.FormData(form));
  return { doc, get, calls, write, values, submissions: () => calls.filter(c => c.path === '/api/publish') };
}

const sample = {
  id: 'first', sha: 'a'.repeat(40), title: '风与海', date: '2026-04-11', cover: null,
  description: '', categories: ['生活'], tags: ['日记'], content: '傍晚。\n'
};
const diary = { ...sample, id: 'second', title: '晨光', sha: 'b'.repeat(40), cover: { preset: 'first-diary' } };

test('手机从列表给原文配图并保存正文，确认只发一次更新，新文章草稿独立保留', async t => {
  const updates = [];
  let done;
  const { get, write, submissions, doc } = await editor(t, { mobile: true, manage(options) {
    if (!options.method) return json({ posts: [sample, diary] });
    updates.push(options);
    return new Promise(resolve => { done = resolve; });
  } });
  write(post);
  get('openLibrary').click();
  await tick();
  doc.querySelector('.thumb').click();
  assert.ok(get('coverDialog').open);
  get('coverShuffle').click();
  const preset = get('coverGallery').querySelector('[aria-pressed=true]').dataset.id;
  get('coverApply').click();
  const content = '傍晚，海面起风了。\n';
  write({ content });
  get('goBack').click();
  doc.querySelector('[data-filter=changed]').click();
  assert.equal(get('rows').childElementCount, 1);
  doc.querySelector('.edit-post').click();
  assert.equal(get('content').value, content);
  get('publishButton').click();
  assert.deepEqual([...get('review').querySelectorAll('.change-field')].map(n => n.dataset.field), ['cover','content']);
  get('confirmPublish').click();
  get('confirmPublish').click();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].method, 'PUT');
  assert.deepEqual(JSON.parse(updates[0].body), { ...sample, content, cover: { preset } });
  assert.ok(get('publishButton').disabled && get('goBack').disabled);
  const saved = { ...JSON.parse(updates[0].body), sha: 'c'.repeat(40) };
  done(json({ ok: true, post: saved }));
  await tick();
  assert.equal(submissions().length, 0);
  assert.ok(!get('library').hidden);
  assert.ok(doc.querySelector('.restore-post').hidden);
  assert.match(get('status').textContent, /已提交/);
  assert.equal(get('rows').childElementCount, 2);
  get('composePost').click();
  assert.equal(get('title').value, post.title);
  assert.equal(get('content').value, post.content);
  assert.ok(get('titleCover').hidden);
});

test('并发修改保留手机草稿，仅在确认取回后合并改过的字段，重新核对后才提交', async t => {
  const remote = { ...sample, title: '电脑改过的标题', sha: 'd'.repeat(40) };
  const updates = [];
  const { get, doc, write } = await editor(t, { mobile: true, manage(options) {
    if (!options.method) return json({ posts: [updates.length ? remote : sample] });
    updates.push(JSON.parse(options.body));
    if (updates.length === 1) return json({ error: 'conflict' }, 409);
    return json({ ok: true, post: { ...updates[1], sha: 'e'.repeat(40) } });
  } });
  get('openLibrary').click();
  await tick();
  doc.querySelector('.edit-post').click();
  write({ content: '手机上的草稿' });
  get('publishButton').click();
  get('confirmPublish').click();
  await tick();
  assert.match(get('status').textContent, /版本有变化/);
  assert.equal(get('content').value, '手机上的草稿');
  get('goBack').click();
  await tick();
  doc.querySelector('.edit-post').click();
  assert.ok(get('staleDialog').open);
  assert.equal(updates.length, 1);
  get('mergeDraft').click();
  assert.equal(get('title').value, remote.title);
  assert.equal(get('content').value, '手机上的草稿');
  get('publishButton').click();
  assert.equal(updates.length, 1);
  assert.equal(get('review').querySelectorAll('.change-field').length, 1);
  get('confirmPublish').click();
  await tick();
  assert.deepEqual(updates[1], { ...remote, content: '手机上的草稿' });
});

test('搜索已发布文章、预览已有上传图、草稿隔离、取消及确认丢弃、清理登出', async t => {
  const hash = 'f'.repeat(64);
  const photo = { ...sample, cover: { src: '/images/uploads/' + hash + '.jpg' } };
  const { get, doc, write, calls } = await editor(t, { manage: () => json({ posts: [photo, diary] }) });
  const win = doc.defaultView;
  get('openLibrary').click();
  await tick();
  get('query').value = '晨光';
  get('query').dispatchEvent(new win.Event('input'));
  assert.equal(get('rows').childElementCount, 1);
  doc.querySelector('.edit-post').click();
  write({ content: '第二篇临时内容' });
  win.dispatchEvent(new win.Event('pagehide'));
  get('goBack').click();
  get('query').value = '';
  get('query').dispatchEvent(new win.Event('input'));
  doc.querySelector('.read-post').click();
  assert.equal(get('content').value, sample.content);
  assert.equal(get('preview').querySelector('img').getAttribute('src'), '/api/cover?hash=' + hash);
  get('editButton').click();
  write({ content: '第一篇临时内容' });
  get('goBack').click();
  doc.querySelector('.restore-post').click();
  get('restoreDialog').querySelector('[data-dismiss]').click();
  assert.equal(doc.querySelectorAll('.badge:not([hidden])').length, 2);
  doc.querySelector('.restore-post').click();
  get('confirmRestore').click();
  assert.equal(doc.querySelectorAll('.badge:not([hidden])').length, 1);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  get('logoutButton').click();
  assert.ok(get('logoutDialog').open);
  get('confirmLogout').click();
  await tick();
  assert.equal(win.sessionStorage.length, 0);
});

test('手机管理列表分页读完后统一排序，支持从其他页搜索并预览', async t => {
  const { get, doc, calls } = await editor(t, { mobile: true, manage(options, path) {
    return path === '/api/posts' ? json({ posts: [diary], next: 'next+page' })
      : json({ posts: [{ ...sample, date: '2026-12-02' }], next: null });
  } });
  get('openLibrary').click();
  await tick();
  assert.equal(calls.at(-1).path, '/api/posts?cursor=next%2Bpage');
  assert.equal(get('rows').childElementCount, 2);
  assert.equal(doc.querySelector('.post-title').textContent, sample.title);
  get('query').value = sample.title;
  get('query').dispatchEvent(new doc.defaultView.Event('input'));
  doc.querySelector('.read-post').click();
  assert.match(get('preview').textContent, /风与海/);
});

test('窄屏键盘弹出时先处理工具栏点击，再收起正文和键盘', async t => {
  const { doc, get, write } = await editor(t);
  const win = doc.defaultView;
  win.innerHeight = 368;
  write();
  get('content').focus();
  assert.ok(doc.body.classList.contains('typing'));
  const press = new win.MouseEvent('mousedown', { cancelable: true, bubbles: true });
  get('previewButton').dispatchEvent(press);
  assert.ok(press.defaultPrevented, '避免按下时焦点转移、按钮挪动');
  get('previewButton').click();
  assert.equal(get('previewButton').getAttribute('aria-pressed'), 'true');
  assert.ok(!doc.body.classList.contains('typing'));
  assert.match(get('preview').textContent, /潮水退去/);
});

test('手机上避开键盘和视口偏移，完成后释放高度，缩放阅读不折叠', async t => {
  const { doc, get } = await editor(t, { mobile: true });
  const win = doc.defaultView;
  const view = win.visualViewport;
  get('content').focus();
  Object.assign(view, { height: 520, offsetTop: 38 });
  view.dispatchEvent(new win.Event('resize'));
  assert.ok(doc.body.classList.contains('typing'));
  assert.equal(doc.body.style.getPropertyValue('--visible-height'), '520px');
  assert.equal(doc.body.style.getPropertyValue('--viewport-top'), '38px');
  view.scale = 1.5;
  view.dispatchEvent(new win.Event('resize'));
  assert.ok(!doc.body.classList.contains('typing'));
  Object.assign(view, { scale: 1, offsetTop: 0 });
  win.innerHeight = 520;
  win.dispatchEvent(new win.Event('resize'));
  assert.ok(doc.body.classList.contains('typing'));
  get('finishTyping').click();
  assert.notEqual(doc.activeElement, get('content'));
  assert.ok(!doc.body.classList.contains('typing'));
  assert.equal(doc.body.style.getPropertyValue('--visible-height'), '');
});

test('手机键盘连续报告相同尺寸时不重复写样式，偏移变化时只更新位置', async t => {
  const { doc, get } = await editor(t, { mobile: true });
  const win = doc.defaultView;
  const view = win.visualViewport;
  get('content').focus();
  Object.assign(view, { height: 384, offsetTop: 23 });
  view.dispatchEvent(new win.Event('resize'));
  const setter = t.mock.method(doc.body.style, 'setProperty');
  for (let i = 0; i < 4; i++) {
    view.height += .1;
    view.dispatchEvent(new win.Event('scroll'));
    view.dispatchEvent(new win.Event('resize'));
    win.dispatchEvent(new win.Event('resize'));
  }
  assert.equal(setter.mock.callCount(), 0);
  view.offsetTop = 47;
  view.dispatchEvent(new win.Event('scroll'));
  assert.deepEqual(setter.mock.calls.map(c => [...c.arguments]), [['--viewport-top', '47px']]);
});

test('仅修改标题或标签不重新解析长文，正文变化时完整刷新预览', async t => {
  const { doc, get, write } = await editor(t, { mobile: true });
  const render = t.mock.method(doc.defaultView, 'renderMarkdown');
  const article = '海风 🌊\n'.repeat(3000);
  write({ title: '海', content: article });
  get('previewButton').click();
  const preview = get('preview');
  const body = preview.lastChild;
  get('editButton').click();
  write({ title: '清晨', tags: '海边, 旅行' });
  get('previewButton').click();
  doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));
  assert.equal(get('count').textContent, '9,000 字');
  assert.equal(render.mock.callCount(), 1);
  assert.equal(preview.lastChild, body);
  assert.match(preview.firstChild.textContent, /清晨.*海边、旅行/);
  get('editButton').click();
  write({ content: '海 🌊\n风' });
  get('previewButton').click();
  assert.equal(render.mock.callCount(), 2);
  assert.equal(preview.lastChild.textContent, '海 🌊\n风');
  assert.equal(get('count').textContent, '3 字');
});

test('手机写作与预览往返保持选区、预览滚动位置和编辑焦点，无改动时不重新排版', async t => {
  const { doc, get, write } = await editor(t, { mobile: true });
  write();
  const content = get('content');
  const preview = get('preview');
  content.focus();
  content.setSelectionRange(3, 6);
  get('previewButton').click();
  assert.ok(content.closest('[inert]'));
  assert.ok(!preview.hasAttribute('inert'));
  const heading = preview.firstChild;
  preview.scrollTop = 127;
  get('editButton').click();
  assert.equal(doc.activeElement, content);
  assert.deepEqual([content.selectionStart, content.selectionEnd], [3, 6]);
  assert.ok(preview.hasAttribute('inert'));
  get('previewButton').click();
  assert.equal(preview.firstChild, heading);
  assert.equal(preview.scrollTop, 127);
  get('editButton').click();
  write({content: '下一段'});
  get('previewButton').click();
  assert.match(preview.textContent, /下一段/);
  assert.equal(preview.scrollTop, 127);
  get('splitButton').click();
  assert.equal(get('postForm').dataset.mode, 'edit');
});

test('中文输入法选词完成后再更新字数和预览，回车选词不会跳到正文', async t => {
  const { doc, get, write } = await editor(t);
  const win = doc.defaultView;
  get('title').focus();
  get('title').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
  assert.equal(doc.activeElement, get('title'));
  const input = get('content');
  input.dispatchEvent(new win.CompositionEvent('compositionstart', { bubbles: true }));
  write({content: 'hai'});
  assert.equal(get('count').textContent, '0 字');
  input.value = '海';
  input.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true }));
  assert.equal(get('count').textContent, '1 字');
  get('previewButton').click();
  assert.match(get('preview').textContent, /海/);
});

test('同一标签页暂存完整草稿，退出登录前可以取消', async t => {
  const { doc, get, write, values, calls } = await editor(t);
  const win = doc.defaultView;
  write();
  win.dispatchEvent(new win.Event('pagehide'));
  const draft = win.sessionStorage.key(0);
  assert.deepEqual(JSON.parse(win.sessionStorage.getItem(draft)), post);
  get('logoutButton').click();
  assert.equal(get('logoutDialog').open, true);
  get('logoutDialog').querySelector('[data-dismiss]').click();
  assert.deepEqual(values(), post);
  assert.equal(calls.length, 1);
  get('logoutButton').click();
  get('confirmLogout').click();
  await tick();
  assert.equal(win.sessionStorage.getItem(draft), null);
});

test('未登录时只展示登录入口，不展示写作区', async t => {
  const { get, calls } = await editor(t, { authenticated: false });
  assert.equal(get('loginCard').hidden, false);
  assert.ok(get('loginCard').querySelector('a[href="/api/auth/start"]'));
  assert.equal(get('editorShell').hidden, true);
  assert.deepEqual(calls.map(c => c.path), ['/api/me']);
});

test('登录后进入编辑器，退出使用 POST', async t => {
  const { get, calls } = await editor(t);
  assert.equal(get('loginCard').hidden, true);
  assert.equal(get('editorShell').hidden, false);
  get('logoutButton').click();
  await tick();
  assert.equal(calls.at(-1).path, '/api/logout');
  assert.equal(calls.at(-1).method, 'POST');
});

test('预览以文本展示标题和正文，切回写作保留所有输入', async t => {
  const { get, write, values, submissions } = await editor(t);
  const fields = { ...post, title: '<b>早晨</b>', content: '正文 <i>示例</i>' };
  write(fields);
  get('previewButton').click();
  await tick();
  assert.ok(get('preview').textContent.includes(fields.content));
  assert.ok(get('editorShell').textContent.includes(fields.title));
  assert.equal(get('preview').querySelector('b, i'), null);
  get('editButton').click();
  assert.deepEqual(values(), fields);
  assert.equal(submissions().length, 0);
});

test('空白标题或正文不能发布，取消确认不会发送请求', async t => {
  const { get, write, values, submissions } = await editor(t);
  const dialog = get('confirmPublish').closest('dialog');
  for (const name of ['title', 'content']) {
    write({ ...post, [name]: '   ' });
    get('publishButton').click();
    assert.equal(dialog.open, false);
  }
  write();
  get('publishButton').click();
  assert.equal(dialog.open, true);
  get('cancelPublish').click();
  assert.equal(dialog.open, false);
  assert.deepEqual(values(), post);
  assert.equal(submissions().length, 0);
});

test('确认后只提交一次，分类和标签按中英文逗号拆分，成功后能查看提交', async t => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const { doc, get, write, submissions } = await editor(t, { publish: () => pending });
  write();
  get('publishButton').click();
  assert.equal(submissions().length, 0);
  get('confirmPublish').click();
  await tick();
  assert.equal(get('publishButton').disabled, true);
  const win = doc.defaultView;
  win.dispatchEvent(new win.Event('pagehide'));
  assert.deepEqual(JSON.parse(win.sessionStorage.getItem('liano-writing:author')), post);
  get('publishButton').click();
  get('confirmPublish').click();
  assert.equal(submissions().length, 1);
  const [request] = submissions();
  assert.equal(request.method, 'POST');
  assert.deepEqual(JSON.parse(request.body), {
    ...post, categories: ['生活', '旅行', '城市'], tags: ['日记', '海边', '早餐']
  });
  const commitUrl = 'https://github.com/example/blog/commit/' + 'a'.repeat(40);
  resolve(json({ ok: true, path: 'source/_posts/morning.md', commitUrl }, 201));
  await tick();
  assert.ok([...doc.links].some(link => link.href === commitUrl));
  assert.equal(win.sessionStorage.getItem('liano-writing:author'), null);
});

test('发布失败时展示错误，文章内容保留并允许再次提交', async t => {
  const message = '请稍后重试';
  const { get, write, values, submissions } = await editor(t, { publish: () => json({ message }, 409) });
  write();
  get('publishButton').click();
  get('confirmPublish').click();
  await tick();
  assert.equal(submissions().length, 1);
  assert.ok(get('status').textContent.includes(message));
  assert.deepEqual(values(), post);
  assert.equal(get('publishButton').disabled, false);
});

test('手机随机配图不连选同一张，完成、预览、确认发布和草稿恢复使用同一张图', async t => {
  const { doc, get, write, calls } = await editor(t, { mobile: true });
  write();
  get('coverButton').click();
  assert.ok(get('coverDialog').open);
  assert.equal(get('coverGallery').children.length, 6);
  get('coverShuffle').click();
  const first = get('coverSample').src;
  get('coverShuffle').click();
  const next = get('coverSample').src;
  assert.notEqual(first, next);
  const preset = get('coverGallery').querySelector('[aria-pressed=true]').dataset.id;
  get('coverApply').click();
  get('previewButton').click();
  assert.equal(get('preview').querySelector('img').src, next);
  assert.equal(get('titleCover').src, next);
  get('coverButton').click();
  get('coverClear').click();
  get('coverDialog').querySelector('[data-dismiss]').click();
  assert.equal(get('titleCover').src, next);
  assert.equal(calls.length, 1);
  const restored = await editor(t, {
    saved: { ...doc.defaultView.sessionStorage }, publish: () => json({ ok: true }, 201)
  });
  const r = restored.get;
  assert.equal(r('titleCover').src, next);
  r('publishButton').click();
  assert.equal(r('review').querySelector('img').src, next);
  r('confirmPublish').click();
  await tick();
  assert.deepEqual(JSON.parse(restored.submissions()[0].body).cover, { preset });
  assert.equal(restored.doc.defaultView.sessionStorage.length, 0);
  r('newPost').click();
  assert.ok(r('titleCover').hidden);
  assert.ok(!r('titleCover').hasAttribute('src'));
});

test('手机随机配图每轮看完图库再重复，跨轮不连续显示同一张', async t => {
  const { get, doc } = await editor(t, { mobile: true });
  doc.defaultView.Math.random = () => 0;
  get('coverButton').click();
  const n = get('coverGallery').childElementCount;
  let previous;
  for (let batch = 0; batch < 2; batch++) {
    const seen = new Set();
    for (let k = 0; k < n; k++) {
      get('coverShuffle').click();
      const current = get('coverSample').src;
      assert.notEqual(current, previous);
      seen.add(current);
      previous = current;
      if (k === 2) {
        get('coverApply').click();
        get('coverButton').click();
      }
    }
    assert.equal(seen.size, n);
  }
});

test('移除图库配图后不提交 cover，也不残留封面暂存', async t => {
  const { doc, get, write, submissions } = await editor(t, { publish: () => json({ ok: true }, 201) });
  write();
  get('coverButton').click();
  get('coverGallery').firstChild.click();
  get('coverApply').click();
  get('coverButton').click();
  get('coverClear').click();
  get('coverApply').click();
  assert.equal(doc.defaultView.sessionStorage.getItem('liano-writing:author:cover'), null);
  get('publishButton').click();
  assert.equal(get('review').querySelector('img'), null);
  get('confirmPublish').click();
  await tick();
  assert.equal('cover' in JSON.parse(submissions()[0].body), false);
});

test('手机相册解码失败时使用图片元素，以正确的竖屏比例压缩，确认前不上传', async t => {
  const { doc, get, calls, write, submissions } = await editor(t, { mobile: true, publish: () => json({ok:true}, 201) });
  const win = doc.defaultView;
  write();
  get('coverButton').click();
  win.createImageBitmap = async () => { throw new Error('Unsupported bitmap'); };
  const decode = t.mock.fn(async function () { this.width = 3024; this.height = 4032; });
  win.HTMLImageElement.prototype.decode = decode;
  const draw = t.mock.fn();
  win.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage: draw });
  win.HTMLCanvasElement.prototype.toBlob = function (resolve, type) {
    resolve(new win.Blob([Uint8Array.from([255,216,255,217])], {type}));
  };
  const input = get('coverFile');
  const photo = new win.File(['mock'], 'photo.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [photo] });
  input.dispatchEvent(new win.Event('change'));
  assert.ok(get('coverApply').disabled);
  for (let i = 0; i < 20 && get('coverApply').disabled; i++) await tick();
  assert.equal(decode.mock.callCount(), 1);
  assert.deepEqual(Array.from(draw.mock.calls[0].arguments).slice(1), [0, 0, 1440, 1920]);
  assert.ok(!get('coverApply').disabled);
  get('coverApply').click();
  assert.equal(calls.length, 1);
  const thumb = get('titleCover').src;
  assert.match(thumb, /^data:image\/jpeg;base64,/);
  get('publishButton').click();
  assert.equal(submissions().length, 0);
  get('confirmPublish').click();
  await tick();
  assert.deepEqual(JSON.parse(submissions()[0].body).cover, {jpeg: thumb});
});

test('拒绝非图片和过大的文件，不修改已选封面；过期的图片处理结果不覆盖新选择', async t => {
  const { doc, get, calls } = await editor(t);
  const win = doc.defaultView;
  const drop = async file => {
    const event = new win.Event('drop', { cancelable: true });
    event.dataTransfer = {files: [file]};
    get('coverStage').dispatchEvent(event);
    assert.ok(event.defaultPrevented);
    await tick();
  };
  get('coverButton').click();
  get('coverGallery').lastChild.click();
  const old = get('coverSample').src;
  await drop({ type: 'image/svg+xml', size: 42 });
  assert.match(get('coverNote').textContent, /请选择/);
  await drop({ type: 'image/jpeg', size: 21 * 1024 * 1024 });
  assert.match(get('coverNote').textContent, /20 MB/);
  assert.equal(get('coverSample').src, old);
  let fail;
  win.createImageBitmap = () => new Promise((resolve, reject) => { fail = reject; });
  await drop({ type: 'image/jpeg', size: 20000 });
  assert.ok(get('coverApply').disabled);
  get('coverShuffle').click();
  fail(new Error('cancelled'));
  await tick();
  assert.ok(!get('coverApply').disabled);
  assert.ok(!get('coverNote').classList.contains('error'));
  assert.notEqual(get('coverSample').src, old);
  assert.equal(calls.length, 1);
});
