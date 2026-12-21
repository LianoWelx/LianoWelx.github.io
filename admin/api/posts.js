const { readJsonBody, requireMethod, sendJson } = require('./lib/http');
const { requireSession } = require('./lib/session');
const { listPosts, updatePost } = require('../lib/posts');

function sameOrigin(req) {
  const { host, origin, 'sec-fetch-site': site } = req.headers;
  if (!host || !origin || (site && site !== 'same-origin')) return false;
  if (origin === 'https://' + host) return true;
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) && origin === 'http://' + host;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!requireMethod(req, res, ['GET', 'PUT'])) return;
  const user = requireSession(req, res);
  if (!user) return;
  try {
    if (req.method === 'GET') {
      const params = new URLSearchParams(req.url?.split('?')[1]).getAll('cursor');
      const cursor = params.length > 1 ? params : params[0] ?? req.query?.cursor;
      return sendJson(res, 200, await listPosts(cursor));
    }
    if (!sameOrigin(req)) {
      return sendJson(res, 403, { error: 'forbidden', message: '请从写作后台提交修改。' });
    }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      return sendJson(res, 415, { error: 'invalid_type', message: '请使用 JSON 提交文章。' });
    }
    const data = await readJsonBody(req, 1792 * 1024);
    return sendJson(res, 200, { ok: true, ...await updatePost(data, user) });
  } catch (error) {
    const upstream = Object.hasOwn(error, 'github');
    const status = upstream ? 502 : error.statusCode || 500;
    let message = error.message;
    if (error.publicMessage) message = '提交的文章格式无效，请重试。';
    if (status === 413 && message === 'Request body is too large.') message = '文章和封面合计不能超过 1.75 MiB。';
    if (status >= 500) message = req.method === 'GET' ? '无法读取文章列表，请稍后重试。'
      : '暂时无法确认保存结果，请保留草稿并刷新列表核对。';
    return sendJson(res, status, { error: status === 409 ? 'conflict' : 'posts_failed', message });
  }
};
