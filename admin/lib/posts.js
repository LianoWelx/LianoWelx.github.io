'use strict';

const yaml = require('js-yaml');
const { isDeepStrictEqual } = require('node:util');
const { repository, openBranch, authorFor, coverFile, commitFiles } = require('../api/lib/github');
const { parseCover } = require('../api/lib/cover');
const presets = require('../public/covers');

const folder = 'source/_posts/';
const uploads = /^\/images\/uploads\/[a-f0-9]{64}\.jpg$/;
const conflict = '文章已有新版本，请保留当前修改并刷新后核对。';

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

function validId(id) {
  return typeof id === 'string' && id !== '.' && id !== '..' && /^[^/\\\x00-\x1f\x7f]+$/u.test(id)
    && Buffer.byteLength(id) <= 252;
}

function parse(text) {
  let result;
  try {
    result = yaml.load(text, { schema: yaml.JSON_SCHEMA, maxAliases: 0, maxDepth: 32 });
  } catch {
    fail(422, '文章或主题的元数据格式不受支持，未修改原文。');
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) fail(422, '无法识别文章信息。');
  return result;
}

// Pin every read (including theme metadata) to the same immutable Git tree.
// Only direct, regular Markdown files can be displayed or written back.
async function snapshot(permission, expectedHead) {
  const git = await openBranch(await repository(permission));
  if (expectedHead && git.head.sha !== expectedHead) fail(409, '文章列表已有更新，请重新刷新。');
  const tree = await git.api('/git/trees/' + git.baseTree + '?recursive=1');
  if (tree.truncated) fail(503, '暂时无法完整获取文章目录，请稍后重试。');
  const files = new Map();
  let config;
  for (const item of tree.tree) {
    if (item.type !== 'blob' || !['100644', '100755'].includes(item.mode)) continue;
    if (item.path === '_config.jinghai.yml') config = item;
    if (!item.path.startsWith(folder) || !item.path.endsWith('.md')) continue;
    const id = item.path.slice(folder.length, -3);
    if (validId(id)) files.set(id, item);
  }
  return { git, files, config };
}

async function readText(git, file) {
  if (file.size > 512 * 1024) fail(413, '单篇源文件过大，请在仓库中核对。');
  const blob = await git.api('/git/blobs/' + file.sha);
  if (blob.encoding !== 'base64' || blob.sha !== file.sha) fail(502, '读取到的文件版本不一致。');
  const bytes = Buffer.from(blob.content, 'base64');
  if (bytes.length !== file.size) fail(502, '源文件未完整读取，请重试。');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

async function themeEntries({ git, config }) {
  return config ? parse(await readText(git, config)).entries || {} : {};
}

function toCover(src) {
  if (typeof src !== 'string') return null;
  if (uploads.test(src)) return { src };
  const preset = Object.keys(presets).find(id => presets[id].src === src);
  return preset ? { preset } : null;
}

function list(value) {
  return [value].flat(2).filter(item => item != null).map(String);
}

function article(id, sha, raw, entries) {
  const parts = /^(\uFEFF?---\r?\n)([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!parts) fail(422, '无法识别文章头部信息，已保留原文。');
  const meta = parse(parts[2]);
  const theme = meta.jinghai_managed !== true && Object.hasOwn(entries, id) ? entries[id] : {};
  const date = String(meta.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(422, '文章缺少有效发布日期。');
  const post = {
    id, sha, title: String(theme.title || meta.title || id), date,
    description: String(theme.description || meta.description || ''),
    categories: list(meta.categories), tags: list(meta.tags),
    content: raw.slice(parts[0].length),
    cover: toCover(meta.cover) || toCover('/' + theme.artwork)
  };
  return { post, meta, prefix: parts[1], header: parts[2] };
}

async function listPosts(cursor) {
  // A cursor can only assert the current head, never choose a Git ref or path.
  const match = typeof cursor === 'string' && /^([0-9a-f]{40}):([1-9]\d{0,8})$/.exec(cursor);
  if (cursor !== undefined && !match) fail(400, '无效的分页位置，请刷新文章列表。');
  const offset = match ? Number(match[2]) : 0;
  const source = await snapshot('read', match && match[1]);
  const files = [...source.files].sort(([a], [b]) => a < b ? 1 : a > b ? -1 : 0);
  if (offset && offset >= files.length) fail(400, '分页位置超出范围，请刷新文章列表。');
  // Bound both input and escaped JSON sizes. Resume at the first unsent file.
  let end = offset, size = 0;
  while (end < files.length && end - offset < 32) {
    size += files[end][1].size;
    if (end > offset && size > 2 * 1024 * 1024) break;
    end++;
  }
  const entries = await themeEntries(source);
  const posts = [];
  let bytes = 0;
  pages: for (let start = offset; start < end; start += 4) {
    const batch = await Promise.all(files.slice(start, Math.min(end, start + 4)).map(async ([id, file]) =>
      article(id, file.sha, await readText(source.git, file), entries).post));
    for (const post of batch) {
      bytes += Buffer.byteLength(JSON.stringify(post)) + 1;
      if (bytes > 4 * 1024 * 1024) {
        if (!posts.length) fail(413, '单篇文章超过响应大小限制。');
        break pages;
      }
      posts.push(post);
    }
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const position = offset + posts.length;
  const next = position < files.length ? source.git.head.sha + ':' + position : null;
  return { posts, next };
}

function validate(input) {
  if (!input || !validId(input.id) || typeof input.sha !== 'string' || !/^[0-9a-f]{40}$/.test(input.sha)) {
    fail(400, '文章标识或版本无效，请刷新列表。');
  }
  const { cover, ...body } = input;
  if (Buffer.byteLength(JSON.stringify(body)) > 256 * 1024) fail(413, '文章内容超过 256 KiB。');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120 ||
      typeof input.description !== 'string' || input.description.length > 220 ||
      typeof input.content !== 'string' || !input.content.trim() || input.content.length > 120000) {
    fail(400, '请检查标题、摘要和正文是否符合长度要求。');
  }
  for (const values of [input.categories, input.tags]) {
    if (!Array.isArray(values) || values.length > 12 || values.some(v => typeof v !== 'string' || !v.trim())) {
      fail(400, '分类和标签各最多 12 个，且不能为空白。');
    }
  }
}

function updateCover(input, current) {
  const cover = input === undefined ? current : input;
  if (cover === null) return null;
  if (typeof cover === 'object' && Object.hasOwn(cover, 'src')) {
    if (Object.keys(cover).length !== 1 || !current?.src || current.src !== cover.src) {
      fail(400, '仅可保留这篇文章原有的上传封面。');
    }
    return { src: cover.src };
  }
  return parseCover(cover);
}

// Leave dates, slugs, permalinks and custom metadata in their original YAML.
// Reparse the result and refuse to write if an unfamiliar layout changed it.
function markdown(original, input, cover) {
  const { prefix, header, post, meta } = original;
  const changed = { title: input.title.trim(), description: input.description, jinghai_managed: true };
  // Hexo can represent category hierarchies as nested arrays. Keep that exact
  // structure when the user only edited the text or image.
  for (const key of ['categories', 'tags']) {
    if (!isDeepStrictEqual(post[key], input[key])) changed[key] = input[key];
  }
  if (cover) changed.cover = cover.src;
  const removeCover = !cover && post.cover !== null;
  const expected = { ...meta, ...changed };
  if (removeCover) delete expected.cover;
  const lines = [];
  let skip = false;
  for (const line of header.split(/\r?\n/)) {
    if (skip && /^(?:[ \t]|-[ \t]|$)/.test(line)) continue;
    const key = /^([a-z_]+):(?=\s|$)/.exec(line)?.[1];
    skip = Object.hasOwn(changed, key) || (removeCover && key === 'cover');
    if (!skip) lines.push(line);
  }
  for (const [key, value] of Object.entries(changed)) lines.push(key + ': ' + JSON.stringify(value));
  const next = lines.join('\n');
  if (!isDeepStrictEqual(parse(next), expected)) fail(422, '元数据结构特殊，已停止保存以保护原文。');
  const eol = prefix.endsWith('\r\n') ? '\r\n' : '\n';
  const content = post.content.replace(/\r\n/g, '\n') === input.content.replace(/\r\n/g, '\n')
    ? post.content : input.content.replace(/\r?\n/g, eol);
  return prefix + lines.join(eol) + eol + '---' + eol + content;
}

async function updatePost(input, user) {
  validate(input);
  const source = await snapshot('write');
  const file = source.files.get(input.id);
  if (!file) fail(404, '这篇文章已不存在，请刷新列表。');
  if (file.sha !== input.sha) fail(409, conflict);
  const { git } = source;
  const [raw, entries] = await Promise.all([readText(git, file), themeEntries(source)]);
  const original = article(input.id, file.sha, raw, entries);
  const cover = updateCover(input.cover, original.post.cover);
  const content = markdown(original, input, cover);
  const blob = await git.api('/git/blobs', { content, encoding: 'utf-8' });
  const post = article(input.id, blob.sha, content, entries).post;
  const files = [{ path: file.path, mode: file.mode, type: 'blob', sha: blob.sha }];
  if (cover?.base64) files.push(await coverFile(git, cover));
  const result = await commitFiles(git, files, 'Update post: ' + post.title, authorFor(user));
  return { post, ...result };
}

module.exports = { listPosts, updatePost };
