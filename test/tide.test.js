'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const origin = 'https://example.test';
function file(pathname) {
  return join(__dirname, '..', 'public', decodeURIComponent(pathname), pathname.endsWith('/') ? 'index.html' : '');
}

function page(t, link) {
  const url = new URL(link, origin);
  assert.equal(url.origin, origin);
  const { window } = new JSDOM(readFileSync(file(url.pathname), 'utf8'), { url: url.href });
  t.after(() => window.close());
  return window.document;
}

test('首页阅读时间与正文、归档一致，装饰时钟不重复播报', t => {
  const card = page(t, '/').querySelector('main article.post-item');
  const link = card.querySelector('a[data-post-link]');
  const post = page(t, link);
  const archive = page(t, '/archives/');
  const entry = [...archive.querySelectorAll('main a[data-post-link]')].find(a => a.href === link.href);
  assert.ok(entry, '最新文章应出现在归档中');
  const text = post.querySelector('.post-body').textContent;
  const units = text.match(/[a-zA-Z0-9]+|[\p{L}\p{N}]/gu);
  assert.ok(units?.length);
  for (const container of [card, post.querySelector('.post-head'), entry.closest('article')]) {
    const estimate = container.querySelector('.read-time');
    assert.equal(estimate.textContent.trim(), '约 ' + Math.ceil(units.length / 300) + ' 分钟');
    assert.equal(estimate.querySelector('svg').getAttribute('aria-hidden'), 'true');
    assert.ok(Number.isFinite(Date.parse(container.querySelector('time').dateTime)));
  }
});

test('按年进入归档后只显示该年文章，可用日历返回全部归档', t => {
  const archive = page(t, '/archives/');
  const years = [...archive.querySelectorAll('main h2.ledger-year a')];
  assert.ok(years.length);
  assert.equal(new Set(years.map(a => a.href)).size, years.length);
  for (const link of years) {
    const year = link.textContent.trim();
    assert.match(year, /^\d{4}$/);
    assert.equal(link.pathname, '/archives/' + year + '/');
    const annual = page(t, link);
    assert.ok(annual.querySelector('main h1').textContent.includes(year));
    assert.equal(annual.querySelector('main a[aria-label="全部归档"]').href, archive.URL);
    const posts = [...annual.querySelectorAll('main a[data-post-link]')];
    assert.ok(posts.length);
    assert.equal(posts[0].href, link.closest('h2').nextElementSibling.querySelector('a[data-post-link]').href);
    for (const post of posts) assert.ok(post.pathname.startsWith('/' + year + '/'), post.href);
  }
});

for (const field of ['categories', 'tags']) {
  test(field + ' 入口展示真实篇数、最新标题与配图，整行可访问并可往返', t => {
    const index = page(t, '/' + field + '/');
    const records = JSON.parse(readFileSync(file('/search.json'), 'utf8'));
    const terms = [...index.querySelectorAll('main a.term[href]')];
    assert.ok(terms.length);
    for (const term of terms) {
      const name = term.querySelector('strong').textContent.trim();
      const posts = records.filter(post => post[field].includes(name));
      assert.ok(name && posts.length);
      assert.equal(term.querySelector('small').textContent.trim(), posts.length + ' 篇');
      assert.ok(term.querySelector('.term-mark[aria-hidden="true"]'));
      assert.equal(term.querySelector('a,button,[tabindex]'), null);
      const listing = page(t, term);
      assert.equal(listing.querySelector('main h1 a').href, index.URL);
      const latest = listing.querySelector('main article.post-item');
      const url = latest.querySelector('a[data-post-link]').pathname;
      const record = posts.find(post => post.url === url);
      assert.ok(record, '首篇文章应属于 ' + name);
      assert.equal(term.querySelector('.term-latest').textContent.trim(), record.title);
      assert.ok([...latest.querySelectorAll('.post-meta a.' + field)].some(a => a.href === term.href));
      const art = latest.querySelector('.post-art img');
      const thumbnail = term.querySelector('img');
      assert.equal(thumbnail?.src, art?.src);
      if (art) {
        assert.equal(thumbnail.getAttribute('alt'), '');
        const src = new URL(thumbnail.src);
        assert.equal(src.origin, origin);
        assert.ok(statSync(file(src.pathname)).size > 0);
      }
    }
  });
}

test('内页沿用首页的晨夜海岸素材，目录和正文均不加载动态海面', t => {
  const home = page(t, '/');
  const art = ['light', 'dark'].map(mode =>
    home.querySelector('link[as="image"][media="(prefers-color-scheme: ' + mode + ')"]').href);
  assert.notEqual(art[0], art[1]);
  const tide = home.querySelector('link[rel="stylesheet"][href*="/css/tide.css"]').href;
  const css = readFileSync(file(new URL(tide).pathname), 'utf8');
  assert.match(css, /\.coastline\s*\{[^}]*var\(--cover-art\)/);
  const base = home.querySelector('link[rel="stylesheet"][href*="/css/jinghai.css"]').href;
  const theme = readFileSync(file(new URL(base).pathname), 'utf8');
  const urls = [...theme.matchAll(/--cover-art:\s*url\(['"]?([^'")]+)/g)].map(match => new URL(match[1], base).href);
  for (const src of art) {
    assert.ok(urls.includes(src), src);
    assert.ok(statSync(file(new URL(src).pathname)).size > 0);
  }
  for (const path of ['/archives/', '/categories/', '/tags/', home.querySelector('main a[data-post-link]').href]) {
    const doc = page(t, path);
    assert.equal(doc.querySelector('script[src*="/js/sea.js"], canvas.sea-light'), null);
    if (doc.querySelector('main .post-body')) {
      assert.equal(doc.querySelector('.coastline'), null);
    } else {
      assert.equal(doc.querySelectorAll('.catalog .coastline[aria-hidden="true"]').length, 1);
      assert.equal(doc.querySelector('link[href*="/css/tide.css"]').href, tide);
      assert.equal(doc.querySelector('link[href*="/css/jinghai.css"]').href, base);
    }
  }
});
