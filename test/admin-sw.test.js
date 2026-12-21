const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const origin = 'https://admin.example.org';
const script = fs.readFileSync(path.join(__dirname, '../admin/public/sw.js'), 'utf8');

function worker(t) {
  const handlers = {};
  const cachesByName = new Map([['life-of-liano-admin-v1', new Map()], ['other-app', new Map()]]);
  const url = request => new URL(request.url || request, origin).href;
  const network = t.mock.fn(async request => new Response('initial ' + url(request)));
  const caches = {
    keys: async () => [...cachesByName.keys()],
    delete: async name => cachesByName.delete(name),
    async open(name) {
      if (!cachesByName.has(name)) cachesByName.set(name, new Map());
      const entries = cachesByName.get(name);
      return {
        addAll: requests => Promise.all(requests.map(async req => entries.set(url(req), await network(req)))),
        put: async (req, response) => entries.set(url(req), response),
        match: async req => entries.get(url(req))?.clone()
      };
    },
    async match(req, {cacheName} = {}) {
      const name = cacheName || [...cachesByName.keys()].find(key => cachesByName.get(key).has(url(req)));
      return cachesByName.get(name)?.get(url(req))?.clone();
    }
  };
  const self = {
    location: new URL('/sw.js', origin),
    addEventListener(type, handler) { handlers[type] = handler; },
    skipWaiting: t.mock.fn(), clients: {claim: t.mock.fn()}
  };
  vm.runInNewContext(script, { self, caches, fetch: network, URL, Request });
  async function fire(type, request) {
    const pending = [];
    let reply;
    handlers[type]({ request, waitUntil: p => pending.push(p), respondWith: p => { reply = p; } });
    const result = await reply;
    await Promise.all(pending);
    return result;
  }
  const visit = (href, options) => fire('fetch', new Request(url(href), options));
  return { self, caches, network, fire, visit };
}

test('后台更新后接管后续请求，只清理旧后台缓存，离线可打开写作界面', async t => {
  const { self, caches, network, fire, visit } = worker(t);
  await fire('install');
  await fire('activate');
  assert.equal(self.skipWaiting.mock.callCount(), 1);
  assert.equal(self.clients.claim.mock.callCount(), 1);
  assert.ok((await caches.keys()).includes('other-app'));
  assert.ok(!(await caches.keys()).includes('life-of-liano-admin-v1'));
  network.mock.mockImplementation(async () => { throw new Error('offline'); });
  for (const route of ['/', '/admin', '/admin/', '/styles.css', '/app.js', '/markdown.js', '/covers.js', '/cover-picker.js',
    '/vendor/marked.min.js', '/vendor/purify.min.js', '/manifest.webmanifest', '/icon.svg',
    '/library.js', '/library.css', '/compare.js', '/compare.css']) {
    const canonical = route.startsWith('/admin') ? '/' : route;
    assert.equal(await (await visit(route)).text(), 'initial ' + origin + canonical);
  }
});

test('有网络时校验更新，断网时回退最新静态文件，错误响应不能覆盖缓存', async t => {
  const { fire, network, visit } = worker(t);
  await fire('install');
  const routes = ['/', '/styles.css', '/app.js', '/mark.png', '/images/jinghai-day.webp', '/images/jinghai.webp',
    '/images/jinghai-sunrise.webp', '/images/jinghai-aurora.webp', '/icons/orbit.svg', '/icons/pen-line.svg'];
  network.mock.mockImplementation(async () => new Response('updated'));
  for (const route of routes) assert.equal(await (await visit(route)).text(), 'updated');
  for (const call of network.mock.calls) {
    const [req, init] = call.arguments;
    const options = init || req;
    assert.equal(options.credentials, 'omit');
    assert.ok(['reload', 'no-cache', 'no-store'].includes(options.cache));
  }
  network.mock.mockImplementation(async () => new Response('unavailable', { status: 503 }));
  await visit('/app.js');
  network.mock.mockImplementation(async () => new Response('private', {headers: {'Cache-Control': 'private, no-store'}}));
  await visit('/');
  network.mock.mockImplementation(async () => { throw new Error('offline'); });
  for (const route of routes) assert.equal(await (await visit(route)).text(), 'updated');
});

test('后台缓存不处理接口、登录回调、私有请求或外部文件', async t => {
  const { visit, network } = worker(t);
  for (const route of ['/api/me', '/api/posts', '/api/cover?hash=abc', '/api/auth/callback?code=example', '/?error=example', '/admin?state=example',
    '/app.js?code=example', '/draft.md', '/icons/private.json', 'https://images.example.org/icon.svg']) {
    assert.equal(await visit(route), undefined, route);
  }
  assert.equal(await visit('/api/publish', {method: 'POST', body: 'draft'}), undefined);
  assert.equal(await visit('/', {method: 'POST', body: 'draft'}), undefined);
  assert.equal(await visit('/styles.css', {headers: {Authorization: 'example'}}), undefined);
  assert.equal(network.mock.callCount(), 0);
});
