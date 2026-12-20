'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

function editor(t) {
  const { window } = new JSDOM('<article></article>', { runScripts: 'outside-only' });
  t.after(() => window.close());
  for (const file of ['vendor/marked.min.js', 'vendor/purify.min.js', 'markdown.js']) {
    window.eval(readFileSync(join(__dirname, '../admin/public', file), 'utf8'));
  }
  return window;
}

test('后台预览支持标题、换行、列表、引用、代码和表格', t => {
  const win = editor(t);
  const fragment = win.renderMarkdown([
    '## 海边', '', '一行', '二行', '', '> **清晨**', '', '3. 潮汐', '4. 海风',
    '', '- [x] 散步', '', '```cpp', 'if (a < b) return 1;', '```', '',
    '| 日期 | 天气 |', '| --- | --- |', '| 周五 | 晴 |'
  ].join('\n'));
  assert.ok(fragment instanceof win.DocumentFragment);
  assert.equal(fragment.querySelector('h2').textContent, '海边');
  assert.ok(fragment.querySelector('p br'));
  assert.equal(fragment.querySelector('blockquote strong').textContent, '清晨');
  assert.equal(fragment.querySelector('ol').start, 3);
  assert.equal(fragment.querySelectorAll('ol li').length, 2);
  assert.match(fragment.querySelector('ul li').textContent, /☑ 散步/);
  assert.equal(fragment.querySelector('pre code').textContent.trim(), 'if (a < b) return 1;');
  assert.equal(fragment.querySelector('table tbody td:last-child').textContent, '晴');
});

test('后台预览不载入外部图片或嵌入内容，保留图片说明和代码字面量', t => {
  const win = editor(t);
  const article = win.document.querySelector('article');
  article.replaceChildren(win.renderMarkdown([
    '![清晨](https://example.org/image.jpg)', '![](photo.png)', '',
    '<img src="https://example.org/photo.jpg">', '',
    '<iframe src="https://example.org/"></iframe>', '', '`<button>示例</button>`'
  ].join('\n')));
  assert.equal(article.querySelector('img,iframe,button,[src],[srcset]'), null);
  assert.equal(article.querySelectorAll('.preview-image').length, 2);
  assert.match(article.querySelector('.preview-image').textContent, /清晨/);
  assert.equal(article.querySelector('code').textContent, '<button>示例</button>');
});

test('仅绝对网页地址可从预览打开，其他链接保留可读文字', t => {
  const win = editor(t);
  const fragment = win.renderMarkdown([
    '[笔记](https://example.org/note "查看笔记")', '[相对地址](/draft/)',
    '[不能打开](javascript:void)', '[其他](data:text/plain,sample)'
  ].join(' '));
  assert.equal(fragment.querySelectorAll('a').length, 1);
  const link = fragment.querySelector('a');
  assert.equal(link.href, 'https://example.org/note');
  assert.equal(link.target, '_blank');
  assert.ok(link.relList.contains('noopener') && link.relList.contains('noreferrer'));
  assert.match(fragment.textContent, /笔记 相对地址 不能打开 其他/);
});

test('清理库未加载或解析失败时保留纯文本', t => {
  const win = editor(t);
  const body = '正文 <b>尚未发布</b>';
  const marked = win.marked;
  win.marked = { ...marked, parse() { throw new Error('parse'); } };
  assert.equal(win.renderMarkdown(body).querySelector('pre').textContent, body);
  win.marked = marked;
  win.DOMPurify = undefined;
  const fragment = win.renderMarkdown(body);
  assert.equal(fragment.textContent, body);
  assert.equal(fragment.querySelector('b'), null);
});
