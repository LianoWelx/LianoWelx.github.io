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

async function editor(t, { authenticated = true, publish, mobile = false } = {}) {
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
  window.eval(asset('app.js'));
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
