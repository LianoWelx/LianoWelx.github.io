'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const crypto = require('node:crypto');
const handler = require('../admin/api/publish');
const { createSession } = require('../admin/api/lib/session');

const article = { title: '海边', content: '潮涨潮落。', slug: 'sea' };
const dataUrl = data => 'data:image/jpeg;base64,' + data.toString('base64');
// A single flat 1×1 baseline JPEG. Each component uses just DC zero and EOB.
const table = [1, ...Array(15).fill(0), 0];
const image = Buffer.from([
  255,216, 255,219,0,67,0,...Array(64).fill(1),
  255,192,0,17,8,0,1,0,1,3,1,17,0,2,17,0,3,17,0,
  255,196,0,38,0,...table,16,...table,
  255,218,0,12,3,1,0,2,0,3,0,0,63,0, 3,255,217
]);
const upload = { jpeg: dataUrl(image) };
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  .export({ format: 'pem', type: 'pkcs8' }).toString();

function setup(t, options = {}) {
  const env = process.env;
  process.env = {
    ...env, ALLOWED_GITHUB_LOGIN: 'writer', AUTH_SECRET: 'x'.repeat(32),
    GITHUB_APP_ID: '1', GITHUB_APP_INSTALLATION_ID: '2', GITHUB_APP_PRIVATE_KEY: key,
    GITHUB_OWNER: 'example', GITHUB_REPO: 'blog', GITHUB_BRANCH: 'source'
  };
  t.after(() => { process.env = env; });

  const calls = [];
  const ok = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/repos/example/blog', '');
    const method = init.method || 'GET';
    calls.push({ path, method, ref: searchParams.get('ref'), body: init.body && JSON.parse(init.body) });
    if (path === '/app/installations/2/access_tokens') return ok({ token: 'test' });
    if (path.startsWith('/contents/') && method === 'GET') {
      if (options.taken && path.endsWith('-sea.md')) return ok({ sha: 'occupied' });
      if (options.existingImage && path.endsWith('.jpg')) return ok({ sha: options.existingImage });
      return ok({ message: 'Not Found' }, 404);
    }
    if (method === 'PUT') return ok({ commit: { sha: 'simple' }, content: {} });
    if (path === '/branches/source') return ok({ commit: { sha: 'head', commit: { tree: { sha: 'base' } } } });
    if (path === '/git/blobs') return ok({ sha: 'photo' });
    if (path === '/git/trees') return ok({ sha: 'tree' });
    if (path === '/git/commits') return ok({ sha: 'new', html_url: 'https://example.test/commit/new' });
    if (path === '/git/refs/heads/source') return ok({}, options.conflict || 200);
    throw new Error('Unexpected API call: ' + path);
  });

  async function publish(input, login = 'writer', prepared) {
    const raw = typeof input === 'string' ? input : JSON.stringify(input);
    const req = Readable.from([Buffer.from(raw)]);
    req.method = 'POST';
    req.headers = { cookie: login ? 'liano_admin_session=' + createSession({ login }) : '' };
    if (prepared) {
      // Vercel's Node helpers consume the original request before invoking the handler.
      await req.toArray();
      assert.ok(req.readableEnded);
      Object.defineProperty(req, 'body', { get: () => prepared(raw) });
      if (options.length) req.headers['content-length'] = String(options.length);
    }
    const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await handler(req, res);
    return { status: res.statusCode, ...res.body };
  }
  return { calls, publish };
}

test('预读完成的请求仍可从对象、JSON 字符串或 Buffer 发布图文', async t => {
  const { publish } = setup(t);
  for (const prepare of [JSON.parse, raw => raw, raw => Buffer.from(raw)]) {
    const result = await publish({ ...article, cover: upload }, 'writer', prepare);
    assert.equal(result.status, 201);
    assert.equal(result.commitSha, 'new');
  }
});

test('预读后保留请求、正文和图片字节上限，并处理无效 JSON', async t => {
  const { publish, calls } = setup(t);
  for (const prepare of [JSON.parse, raw => raw, raw => Buffer.from(raw)]) {
    const large = { ...article, cover: { preset: '海'.repeat(620000) } };
    assert.equal((await publish(large, 'writer', prepare)).status, 413);
    assert.equal((await publish('{', 'writer', prepare)).status, 400);
  }
  const send = body => publish(body, 'writer', JSON.parse);
  assert.equal((await send({ ...article, content: '海'.repeat(90000) })).status, 413);
  const oversized = { jpeg: dataUrl(Buffer.alloc(1024 * 1024 + 1)) };
  assert.equal((await send({ ...article, cover: oversized })).status, 413);
  assert.equal(calls.length, 0);
});

test('预解析前的原始请求超限时，不能通过省略 JSON 空白绕过限制', async t => {
  const { publish, calls } = setup(t, { length: 1792 * 1024 + 1 });
  assert.equal((await publish(article, 'writer', JSON.parse)).status, 413);
  assert.equal(calls.length, 0);
});

test('无图和内置封面继续使用原发布方式，不将客户端对象写入文章', async t => {
  const { calls, publish } = setup(t);
  assert.equal((await publish(article)).status, 201);
  assert.equal((await publish({ ...article, cover: { preset: 'jinghai-sunrise' } })).status, 201);
  const writes = calls.filter(c => c.method === 'PUT');
  assert.equal(writes.length, 2);
  const markdown = writes.map(c => Buffer.from(c.body.content, 'base64').toString());
  assert.doesNotMatch(markdown[0], /^cover:/m);
  assert.match(markdown[1], /^cover: '\/images\/jinghai-sunrise.webp'$/m);
  assert.ok(writes.every(c => c.body.branch === 'source' && !c.body.sha));
});

test('上传封面和重名文章基于同一版源文件，只快进一次分支', async t => {
  const { calls, publish } = setup(t, { taken: true });
  const result = await publish({ ...article, cover: upload });
  assert.equal(result.status, 201);
  assert.match(result.path, /^source\/_posts\/\d{4}-\d\d-\d\d-sea-2\.md$/);
  assert.equal(result.commitSha, 'new');
  assert.equal(result.commitUrl, 'https://example.test/commit/new');
  assert.equal(result.contentUrl, 'https://github.com/example/blog/blob/new/' + result.path);
  assert.ok(calls.filter(c => c.path.startsWith('/contents/')).every(c => c.ref === 'head'));
  const imagePath = '/images/uploads/' + crypto.createHash('sha256').update(image).digest('hex') + '.jpg';
  const body = path => calls.find(c => c.path === path).body;
  assert.deepEqual(body('/git/blobs'), { content: image.toString('base64'), encoding: 'base64' });
  const tree = body('/git/trees');
  assert.equal(tree.base_tree, 'base');
  assert.equal(tree.tree.length, 2);
  const md = tree.tree.find(file => file.path === result.path).content;
  assert.ok(md.includes("cover: '" + imagePath + "'\n"));
  assert.ok(!md.includes('base64'));
  assert.equal(tree.tree.find(file => file.path === 'source' + imagePath).sha, 'photo');
  assert.deepEqual(body('/git/commits').parents, ['head']);
  assert.equal(body('/git/commits').tree, 'tree');
  assert.deepEqual(calls.filter(c => ['PATCH', 'PUT'].includes(c.method)).map(c => c.body),
    [{ sha: 'new', force: false }]);
});

test('并发提交冲突后不强推、不分开补发文件', async t => {
  const { calls, publish } = setup(t, { conflict: 422 });
  const result = await publish({ ...article, cover: upload });
  assert.equal(result.status, 409);
  assert.match(result.message, /重试/);
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 1);
  assert.equal(calls.at(-1).body.force, false);
  assert.ok(!calls.some(c => c.method === 'PUT'));
});

test('已有同路径但内容不一致的图片不被替换', async t => {
  const { calls, publish } = setup(t, { existingImage: 'different' });
  assert.equal((await publish({ ...article, cover: upload })).status, 409);
  assert.ok(!calls.some(c => c.path === '/git/trees' || c.method === 'PATCH'));
});

test('鉴权早于上传，拒绝自定义路径、继承属性、混用字段、伪造和越界 JPEG', async t => {
  const { calls, publish } = setup(t);
  assert.equal((await publish({ ...article, cover: upload }, '')).status, 401);
  assert.equal((await publish({ ...article, cover: upload }, 'guest')).status, 403);
  const tall = Buffer.from(image);
  tall.writeUInt16BE(2049, tall.indexOf(Buffer.from([255,192])) + 5);
  const broken = Buffer.from(image);
  broken.writeUInt16BE(65535, 4);
  const truncated = Buffer.from(image);
  truncated.writeUInt16BE(2048, truncated.indexOf(Buffer.from([255,192])) + 7);
  for (const cover of [
    null, [], { src: '/images/a.jpg' }, { preset: '__proto__' }, { preset: 'constructor' },
    { preset: 'jinghai-sunrise', ...upload }, { ...upload, path: 'source/other' },
    { jpeg: upload.jpeg + '!' }, { jpeg: upload.jpeg.replace('jpeg', 'png') },
    { jpeg: dataUrl(Buffer.from([255,216,0,0,255,217])) }, { jpeg: dataUrl(tall) },
    { jpeg: dataUrl(broken) }, { jpeg: dataUrl(truncated) }, { jpeg: dataUrl(image.subarray(0, -1)) }
  ]) assert.equal((await publish({ ...article, cover })).status, 400);
  assert.equal(calls.length, 0);
});

test('按字节分别限制正文、JPEG 和总请求，封面不挤占正文配额', async t => {
  const { calls, publish } = setup(t);
  assert.equal((await publish({ ...article, content: '海'.repeat(90000), cover: upload })).status, 413);
  assert.equal((await publish({ ...article, cover: { jpeg: dataUrl(Buffer.alloc(1024 * 1024 + 1)) } })).status, 413);
  assert.equal((await publish(' '.repeat(1792 * 1024 + 1))).status, 413);
  assert.equal(calls.length, 0);
  const full = { ...article, description: '' };
  full.description = 'x'.repeat(256 * 1024 - Buffer.byteLength(JSON.stringify(full)));
  assert.equal((await publish({ ...full, cover: upload })).status, 201);
});
