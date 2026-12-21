'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const Hexo = require('hexo');
const ejs = require('ejs');
const { JSDOM } = require('jsdom');
const gallery = require('../admin/public/covers');

const themeDir = join(__dirname, '../themes/jinghai');
const read = path => readFileSync(join(themeDir, path), 'utf8');
const artwork = ejs.compile(read('layout/_partial/artwork.ejs'));
const terms = ejs.compile(read('layout/page.ejs'));
const upload = '/images/uploads/' + '0123456789abcdef'.repeat(4) + '.jpg';
const morning = '/images/jinghai-sunrise.webp';
const legacy = { artwork: 'images/first-diary.webp', original: 'images/first-diary-full.webp' };
const helpers = { url_for: file => '/blog/' + file, theme: { entries: { diary: legacy } } };

before(async () => {
  // Load just the real theme helpers, without initializing or building the site.
  const hexo = new Hexo(join(__dirname, '..'), { silent: true });
  hexo.theme_dir = themeDir;
  await hexo.loadPlugin(join(themeDir, 'scripts/assets.js'));
  for (const name of ['theme_asset', 'post_cover']) {
    helpers[name] = hexo.extend.helper.get(name).bind(helpers);
  }
});

function render(post, reader = false) {
  return artwork({ ...helpers, post, lazy: !reader, is_post: () => reader });
}

test('在后台改过的旧日记使用保存的标题和摘要，移除封面时不回退旧图', async () => {
  const hexo = new Hexo(join(__dirname, '..'), { silent: true });
  hexo.theme.config.entries = { diary: { title: '旧展示名', description: '旧摘要' } };
  await hexo.loadPlugin(join(themeDir, 'scripts/entries.js'));
  const info = hexo.extend.helper.get('entry_info');
  const post = { slug: 'diary', title: '新标题', description: '', jinghai_managed: true };
  assert.deepEqual(info(post), { title: '新标题', description: '' });
  assert.equal(info({ ...post, jinghai_managed: false }).title, '旧展示名');
  assert.equal(JSDOM.fragment(render(post, true)).querySelector('img'), null);
  const restored = { ...post, cover: '/images/first-diary.webp' };
  assert.equal(JSDOM.fragment(render(restored, true)).querySelector('img').dataset.fullSrc,
    helpers.theme_asset(legacy.original));
});

test('图库里每张图在写作台和正式博客都有同一份文件', () => {
  for (const {src} of Object.values(gallery)) {
    const file = src.slice(1);
    assert.deepEqual(readFileSync(join(__dirname, '../admin/public', file)),
      readFileSync(join(themeDir, 'source', file)), src);
    assert.match(helpers.post_cover(src), /\?v=[a-f0-9]{12}$/);
  }
});

test('仅接受图库条目与站内上传的哈希 JPEG，不将文章输入直接交给主题文件读取器', t => {
  const lookup = t.mock.method(helpers, 'theme_asset', path => '/blog/' + path);
  for (const { src } of Object.values(gallery)) {
    assert.equal(helpers.post_cover(src), '/blog' + src);
  }
  assert.deepEqual(lookup.mock.calls.map(call => call.arguments[0]),
    Object.values(gallery).map(item => item.src.slice(1)));
  lookup.mock.resetCalls();
  assert.equal(helpers.post_cover(upload), '/blog' + upload + '?v=0123456789ab');
  for (const value of [undefined, null, true, [morning], { src: morning },
    'https://example.test' + morning, '//example.test' + upload, 'data:image/svg+xml,abc',
    'images/jinghai-sunrise.webp', '/images/swell.svg', '/images/../../_config.yml',
    upload + '?x=1', upload + '#hash', upload.replace('uploads/', 'uploads/../'),
    upload.replace('0123','012'), upload.replace('abcd','Abcd'), upload.replace('.jpg','.svg')]) {
    assert.equal(helpers.post_cover(value), undefined, String(value));
  }
  assert.equal(lookup.mock.callCount(), 0);
});

test('新封面覆盖旧配图，列表、正文、分类和标签缩略图使用同一地址', () => {
  for (const cover of [morning, upload]) {
    const post = { slug: 'diary', cover, title: '日记' };
    const src = helpers.post_cover(cover);
    assert.match(src, /\?v=[a-f0-9]{12}$/);
    for (const reader of [false, true]) {
      const image = JSDOM.fragment(render(post, reader)).querySelector('.post-art img');
      assert.equal(image.getAttribute('src'), src);
      assert.equal(image.getAttribute('loading'), reader ? 'eager' : 'lazy');
      assert.equal(image.hasAttribute('data-full-src'), false);
    }
    for (const type of ['categories', 'tags']) {
      const term = { name: '生活', path: type + '/life/', length: 1,
        posts: { sort: () => ({ first: () => post }) } };
      const html = terms({ ...helpers, entry_info: p => p, page: { type, title: '生活' },
        site: { [type]: { sort: () => [term] } } });
      assert.equal(JSDOM.fragment(html).querySelector('.term img').getAttribute('src'), src);
    }
  }
});

test('没有封面或路径不合法时保留旧配图及放大原图，无图文章不留占位', () => {
  for (const cover of [undefined, '', 'https://example.test/thumbnail.jpg']) {
    const legacyPhoto = JSDOM.fragment(render({ slug: 'diary', cover }, true)).querySelector('img');
    assert.equal(legacyPhoto.getAttribute('src'), helpers.theme_asset(legacy.artwork));
    assert.equal(legacyPhoto.dataset.fullSrc, helpers.theme_asset(legacy.original));
    assert.equal(JSDOM.fragment(render({ slug: 'plain', cover })).querySelector('.post-art'), null);
  }
});

test('首页、归档、分类与标签详情均按文章选择封面，混排时只有第二张延迟加载', () => {
  const posts = [upload, morning, undefined].map((cover, i) => ({
    cover, title: '日记' + i, path: 'notes/' + i + '/', description: '随记', date: '2026-05-01',
    categories: [], tags: []
  }));
  for (const layout of ['index', 'archive', 'category', 'tag']) {
    const data = {
      ...helpers, page: { posts }, config: { archive_dir: 'archives', tag_dir: 'tags', category_dir: 'categories' },
      entry_info: p => p, date: () => '2026', date_xml: s => s, strip_html: s => s,
      is_archive: () => layout === 'archive', is_home_first_page: () => false, is_post: () => false,
      partial: (name, vars) => ejs.render(read('layout/' + name + '.ejs'), { ...data, ...vars })
    };
    const cards = JSDOM.fragment(data.partial(layout)).querySelectorAll('article.post-item');
    assert.equal(cards.length, posts.length);
    for (const i of [0,1]) {
      const image = cards[i].querySelector('.post-link .post-art img');
      assert.equal(image.getAttribute('src'), helpers.post_cover(posts[i].cover));
      assert.equal(image.getAttribute('loading'), i ? 'lazy' : 'eager');
    }
    assert.equal(cards[2].querySelector('.post-art'), null);
  }
});

test('上传封面点开及放大沿用本图，不加载被替换掉的旧原图', t => {
  const markup = render({ slug: 'diary', cover: upload }, true);
  const { window: win } = new JSDOM('<main class="reader">' + markup + '</main>',
    { url: 'https://example.test/blog/', runScripts: 'outside-only' });
  t.after(() => win.close());
  const doc = win.document;
  const image = doc.querySelector('img');
  Object.defineProperties(image, { complete: { value: true }, naturalWidth: { value: 1600 } });
  win.matchMedia = () => ({ matches: true });
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.eval(read('source/js/photo.js'));
  doc.querySelector('.photo-open').click();
  doc.querySelector('.photo-zoom').click();
  assert.equal(doc.querySelector('dialog[open] .magnified img').src, image.src);
});
