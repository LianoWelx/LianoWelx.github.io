'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createSession } = require('../admin/api/lib/session');
const github = require('../admin/api/lib/github');

test('已上传图只返回当前仓库的原 JPEG，账号、文件名和内容不匹配均拒绝', async t => {
  const env = process.env;
  process.env = { ...env, AUTH_SECRET: 'x'.repeat(32), ALLOWED_GITHUB_LOGIN: 'writer',
    GITHUB_OWNER: 'example', GITHUB_REPO: 'blog', GITHUB_BRANCH: 'source' };
  t.after(() => { process.env = env; });
  const token = t.mock.method(github, 'getInstallationToken', async () => 'mock');
  const handler = require('../admin/api/cover');
  const bytes = Buffer.from([255,216,255,217]);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const net = t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  async function get(hash, login = 'writer') {
    const res = {
      statusCode: 200, headers: {},
      setHeader(key, value) { this.headers[key] = value; },
      end(data) { this.data = data; }
    };
    const cookie = login ? 'liano_admin_session=' + createSession({ login }) : '';
    await handler({ method: 'GET', headers: { cookie }, query: { hash } }, res);
    assert.match(res.headers['Cache-Control'], /no-store/);
    return res;
  }
  assert.equal((await get(digest,'')).statusCode, 401);
  assert.equal((await get(digest,'guest')).statusCode, 403);
  for (const hash of ['../x', 'https://example.org', [digest], digest + '.jpg', digest.toUpperCase()]) {
    assert.equal((await get(hash)).statusCode, 400);
  }
  assert.equal(net.mock.callCount(), 0);
  const photo = await get(digest);
  assert.equal(photo.headers['Content-Type'], 'image/jpeg');
  assert.deepEqual(photo.data, bytes);
  assert.equal(token.mock.calls[0].arguments[0], 'read');
  assert.equal(net.mock.calls[0].arguments[0],
    'https://api.github.com/repos/example/blog/contents/source/images/uploads/' + digest + '.jpg?ref=source');
  assert.equal((await get('0'.repeat(64))).statusCode, 502);
});
