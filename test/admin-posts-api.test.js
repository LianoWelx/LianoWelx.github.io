'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const handler = require('../admin/api/posts');
const { createSession } = require('../admin/api/lib/session');

const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  .export({ format: 'pem', type: 'pkcs8' }).toString();
const first = 'source/_posts/2026年4月11日.md';
const latest = 'source/_posts/2026-12-22-update.md';
// Reproduce the original two layouts even after the author edits either post.
const examples = {
  [latest]: '---\ntitle: "Update"\ndate: 2026-12-22 01:35:35\ndescription: ""\ncategories: [生活]\ntags: [生活]\n---\n更新\n',
  [first]: '---\ntitle: 2026年4月11日\ndate: 2026-04-11T13:55:49.416Z\ntags: [生活]\ndescription: 第一次写日记\ncategories: [大学人生]\n---\n\n## 标题\n\n示例正文。\n',
  '_config.jinghai.yml': 'entries:\n  2026年4月11日:\n    title: 第一次写日记\n    description: 终于简单搭建完了我的博客网站。\n    artwork: images/first-diary.webp\n'
};
const original = path => examples[path];
const existing = '/images/uploads/' + 'b'.repeat(64) + '.jpg';
const sha = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 40);
const head = sha('source');
const table = [1, ...Array(15).fill(0), 0];
const jpeg = Buffer.from([
  255,216, 255,219,0,67,0,...Array(64).fill(1), 255,192,0,17,8,0,1,0,1,3,1,17,0,2,17,0,3,17,0,
  255,196,0,38,0,...table,16,...table, 255,218,0,12,3,1,0,2,0,3,0,0,63,0, 3,255,217
]);

function setup(t, options = {}) {
  const env = process.env;
  process.env = { ...env, ALLOWED_GITHUB_LOGIN: 'writer', AUTH_SECRET: 'x'.repeat(32),
    GITHUB_APP_ID: '1', GITHUB_APP_INSTALLATION_ID: '2', GITHUB_APP_PRIVATE_KEY: key,
    GITHUB_OWNER: 'example', GITHUB_REPO: 'blog', GITHUB_BRANCH: 'source' };
  t.after(() => { process.env = env; });

  const blobs = new Map(), source = new Map(), calls = [];
  for (const [path, text] of Object.entries({ ...examples, ...options.extra })) {
    const raw = options[path] || text;
    const oid = sha(raw);
    blobs.set(oid, Buffer.from(raw));
    source.set(path, oid);
  }
  let files;
  const ok = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.replace('https://api.github.com/repos/example/blog', '').replace('https://api.github.com', '');
    const body = init.body && JSON.parse(init.body);
    calls.push({ path, method: init.method || 'GET', body });
    if (path === '/app/installations/2/access_tokens') return ok({ token: 'test' });
    if (path === '/branches/source') return ok({ commit: { sha: options.head || head, commit: { tree: { sha: 'base' } } } });
    if (path === '/git/trees/base?recursive=1') return ok({
      truncated: options.truncated,
      tree: [...source].map(([path, hash]) => ({ path, type: 'blob', mode: '100644', sha: hash, size: blobs.get(hash).length }))
        .concat([{ type: 'blob', mode: '120000', path: 'source/_posts/symlink.md' },
          { type: 'blob', mode: '100644', path: 'source/_posts/nested/path.md' }])
    });
    if (path.startsWith('/git/blobs/')) {
      const oid = path.split('/').at(-1);
      const content = blobs.get(oid).toString('base64');
      return ok({ sha: oid, encoding: 'base64', content: options.short ? content.slice(0, 12) : content });
    }
    if (path.startsWith('/contents/source/images/uploads/')) return ok({}, 404);
    if (path === '/git/blobs') {
      const data = Buffer.from(body.content, body.encoding);
      blobs.set(sha(data), data);
      return ok({ sha: sha(data) });
    }
    if (path === '/git/trees') { files = body.tree; return ok({ sha: 'tree' }); }
    if (path === '/git/commits') return ok({ sha: 'revision', html_url: 'https://example.test/commit/revision' });
    if (path === '/git/refs/heads/source') {
      if (options.conflict) return ok({}, 422);
      for (const file of files) source.set(file.path, file.sha);
      return ok({});
    }
    throw new Error('Unexpected request: ' + path);
  });

  async function request(method = 'GET', body, headers = {}, login = 'writer') {
    const url = '/api/posts' + (method === 'GET' && typeof body === 'string' ? '?cursor=' + encodeURIComponent(body) : '');
    const req = { url, method, body, headers: {
      host: 'editor.test', origin: 'https://editor.test', 'content-type': 'application/json; charset=utf-8',
      cookie: login ? 'liano_admin_session=' + createSession({ login }) : '', ...headers
    } };
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      end(text) { this.body = JSON.parse(text); }
    };
    await handler(req, res);
    assert.match(res.headers['Cache-Control'], /no-store/);
    return { status: res.statusCode, ...res.body };
  }
  return { request, calls, raw: path => blobs.get(source.get(path)).toString() };
}

test('登录和同源 JSON 验证先于任何仓库操作，拒绝越界文件名与大请求', async t => {
  const { request, calls } = setup(t);
  assert.equal((await request('GET', null, {}, '')).status, 401);
  assert.equal((await request('PUT', {}, {}, 'guest')).status, 403);
  assert.equal((await request('POST')).status, 405);
  for (const headers of [{ origin: '' }, { origin: 'https://evil.test' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await request('PUT', {}, headers)).status, 403);
  }
  assert.equal((await request('PUT', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await request('PUT', {}, { 'content-length': '2000000' })).status, 413);
  for (const id of ['../note', '..\\other', 'nested/path', '.', '', 'bad\0name']) {
    assert.equal((await request('PUT', { id, sha: '1'.repeat(40) })).status, 400);
  }
  assert.equal(calls.length, 0);
});

test('按同一快照只读两种文章格式，保留正文空行并使用旧主题展示信息', async t => {
  const { request, calls } = setup(t);
  const { status, posts, next } = await request();
  assert.equal(status, 200);
  assert.equal(next, null);
  assert.equal(calls[0].body.permissions.contents, 'read');
  assert.deepEqual(posts.map(post => post.date), ['2026-12-22', '2026-04-11']);
  assert.equal(posts[0].id, '2026-12-22-update');
  assert.equal(posts[0].cover, null);
  assert.equal(posts[1].title, '第一次写日记');
  assert.equal(posts[1].description, '终于简单搭建完了我的博客网站。');
  assert.deepEqual(posts[1].cover, { preset: 'first-diary' });
  assert.deepEqual(posts[1].categories, ['大学人生']);
  assert.deepEqual(posts[1].tags, ['生活']);
  assert.ok(original(first).endsWith(posts[1].content));
  assert.match(posts[1].content, /^\r?\n## /);
  assert.equal(posts[1].sha, sha(original(first)));
  assert.ok(calls.slice(1).every(c => c.method === 'GET'));
});

test('有效的原文封面优先于旧主题，非法路径则沿用主题配图', async t => {
  const { request } = setup(t, {
    [first]: original(first).replace('title:', 'cover: ' + existing + '\ntitle:'),
    [latest]: original(latest).replace('title:', 'cover: //images/first-diary.webp\ntitle:'),
    '_config.jinghai.yml': original('_config.jinghai.yml') + '  2026-12-22-update:\n    artwork: images/jinghai-sunrise.webp\n'
  });
  const { posts } = await request();
  assert.deepEqual(posts[1].cover, { src: existing });
  assert.deepEqual(posts[0].cover, { preset: 'jinghai-sunrise' });
});

function morePosts(count, size = 12) {
  return Object.fromEntries(Array.from({ length: count }, (_, i) =>
    ['source/_posts/note-' + i + '.md', original(latest) + 'x'.repeat(size)]));
}

test('超过 250 篇可持续翻页，全部返回一次，嵌套文章和符号链接不可见', async t => {
  const { request } = setup(t, { extra: morePosts(255) });
  const ids = [];
  let cursor;
  do {
    const page = await request('GET', cursor);
    assert.equal(page.status, 200);
    assert.ok(page.posts.length > 0 && page.posts.length <= 40);
    if (page.next) assert.ok(page.posts.length >= 20);
    ids.push(...page.posts.map(p => p.id));
    assert.ok(ids.length <= 257);
    cursor = page.next;
  } while (cursor);
  assert.equal(cursor, null);
  assert.equal(ids.length, 257);
  assert.equal(new Set(ids).size, 257);
  assert.ok(ids.every(id => /^note-\d+$/.test(id) || examples['source/_posts/' + id + '.md']));
});

test('超过 3 MiB 的文章按字节分批，跨页不丢正文', async t => {
  const { request } = setup(t, { extra: morePosts(10, 360000) });
  const one = await request();
  assert.ok(one.next);
  const two = await request('GET', one.next);
  assert.equal(two.next, null);
  const all = one.posts.concat(two.posts);
  assert.equal(new Set(all.map(post => post.id)).size, 12);
  assert.equal(all.filter(post => post.content.length > 360000).length, 10);
});

test('无效游标被拒绝，新提交使续页返回 409，游标不能指定其他分支或历史树', async t => {
  const options = { extra: morePosts(39) };
  const { request, calls } = setup(t, options);
  for (const cursor of ['', 'main:1', '../source:1', head + ':-1', head + ':1/api']) {
    assert.equal((await request('GET', cursor)).status, 400);
  }
  assert.equal(calls.length, 0);
  const { next } = await request();
  assert.ok(next);
  options.head = sha('second-revision');
  assert.equal((await request('GET', next)).status, 409);
  assert.equal(calls.at(-1).path, '/branches/source');
  assert.equal((await request('GET', options.head + ':99999')).status, 400);
});

test('编辑旧文后再次读取使用新标题和封面，日期、链接、附加信息及原正文不变', async t => {
  const extra = 'permalink: keep/old/  # preserve\nslug: old-name\nextra:\n  nested: [one, two]';
  const input = original(first).replace('title:', extra + '\ntitle:').replace(/\r?\n/g, '\r\n');
  const { request, raw } = setup(t, { [first]: input });
  const old = (await request()).posts[1];
  const result = await request('PUT', { ...old, date: '1999-01-01', title: '标题：海', description: '',
    permalink: '/malicious', cover: { preset: 'jinghai-sunrise' }, content: old.content.replace(/\r\n/g, '\n') });
  assert.equal(result.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.path, first);
  assert.equal(result.commitUrl, 'https://example.test/commit/revision');
  assert.notEqual(result.post.sha, old.sha);
  const saved = raw(first);
  assert.ok(saved.includes(extra.replace(/\n/g, '\r\n')));
  assert.match(saved, /date: 2026-04-11T13:55:49\.416Z\r\n/);
  assert.match(saved, /jinghai_managed: true/);
  assert.ok(saved.endsWith(old.content));
  const next = (await request()).posts[1];
  assert.deepEqual(next, result.post);
  assert.equal(next.title, '标题：海');
  assert.equal(next.description, '');
  assert.deepEqual(next.cover, { preset: 'jinghai-sunrise' });
  assert.equal((await request('PUT', old)).status, 409);
});

test('仅改正文保留分类层级与分隔线，显式修改可清除标签', async t => {
  const rawPost = '---\ntitle: "海"\ndate: 2026-12-22 01:35:35\ncategories: [[生活, 旅行]]\ntags: [旧]\n---\n  原文\n';
  const { request, raw } = setup(t, { [latest]: rawPost });
  const [post] = (await request()).posts;
  const next = await request('PUT', { ...post, content: '换行\n---\n仍在正文\n' });
  assert.equal(next.status, 200);
  assert.ok(raw(latest).includes('categories: [[生活, 旅行]]'));
  assert.deepEqual(next.post.categories, ['生活', '旅行']);
  assert.equal(next.post.content, '换行\n---\n仍在正文\n');
  const edited = await request('PUT', { ...next.post, tags: [], categories: ['笔记'] });
  assert.deepEqual(edited.post.categories, ['笔记']);
  assert.deepEqual(edited.post.tags, []);
});

test('自定义上传路径不可注入，只能沿用当前封面或明确移除', async t => {
  const withCover = original(latest).replace('title:', 'cover: ' + existing + '\ntitle:');
  const { request, raw } = setup(t, { [latest]: withCover });
  const [post, other] = (await request()).posts;
  assert.deepEqual(post.cover, { src: existing });
  assert.equal((await request('PUT', { ...other, cover: post.cover })).status, 400);
  const content = '    起首保留缩进\n\n---\n\n最后有两个空格  \n\n';
  const saved = await request('PUT', { ...post, content });
  assert.equal(saved.status, 200);
  assert.equal(saved.post.content.replace(/\r\n/g, '\n'), content);
  assert.deepEqual(saved.post.cover, post.cover);
  assert.equal((await request('PUT', { ...saved.post, cover: null })).post.cover, null);
  assert.ok(!raw(latest).includes(existing));
});

test('换照片时 Markdown 与 JPEG 同一提交，分支仅快进一次', async t => {
  const { request, calls } = setup(t);
  const [post] = (await request()).posts;
  const result = await request('PUT', { ...post, cover: { jpeg: 'data:image/jpeg;base64,' + jpeg.toString('base64') } });
  assert.equal(result.status, 200);
  const path = '/images/uploads/' + crypto.createHash('sha256').update(jpeg).digest('hex') + '.jpg';
  assert.deepEqual(result.post.cover, { src: path });
  const tree = calls.find(c => c.path === '/git/trees').body;
  assert.equal(tree.base_tree, 'base');
  assert.deepEqual(tree.tree.map(f => f.path), [latest, 'source' + path]);
  assert.equal(tree.tree[0].sha, result.post.sha);
  assert.deepEqual(calls.find(c => c.path === '/git/commits').body.parents, [head]);
  assert.deepEqual(calls.filter(c => c.method === 'PATCH').map(c => c.body), [{ sha: 'revision', force: false }]);
});

test('拒绝新建、符号链接、过期版本与并发写入，不改动已发布的文章', async t => {
  const { request, calls, raw } = setup(t, { conflict: true });
  const [post] = (await request()).posts;
  for (const id of ['missing', 'symlink']) assert.equal((await request('PUT', { ...post, id })).status, 404);
  assert.equal((await request('PUT', { ...post, sha: 'f'.repeat(40) })).status, 409);
  assert.ok(!calls.some(c => c.path === '/git/blobs'));
  assert.equal((await request('PUT', { ...post, title: '新稿' })).status, 409);
  assert.equal(raw(latest), original(latest));
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 1);
});

test('GitHub 目录或内容返回不完整时不展示残缺文章', async t => {
  for (const options of [{ truncated: true }, { short: true }]) {
    const { request } = setup(t, options);
    const result = await request();
    assert.ok(result.status >= 500);
    assert.equal(result.posts, undefined);
  }
});
