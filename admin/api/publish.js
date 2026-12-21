const { readJsonBody, requireMethod, sendJson } = require('./lib/http');
const { requireSession } = require('./lib/session');
const { publishPost } = require('./lib/github');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;

  const session = requireSession(req, res);
  if (!session) return;

  try {
    const body = await readJsonBody(req, 1792 * 1024);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'publish_failed', message: '文章格式不正确，请刷新后重试。' });
    }
    const { cover, ...article } = body;
    if (Buffer.byteLength(JSON.stringify(article)) > 256 * 1024) {
      return sendJson(res, 413, { error: 'publish_failed', message: '文章内容超过 256 KiB，请精简后再发布。' });
    }
    const result = await publishPost(body, session);
    return sendJson(res, 201, {
      ok: true,
      ...result,
      message: '文章已提交到 source 分支，GitHub Actions 将自动构建发布。'
    });
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error('Publish failed:', error.message);
    let message = error.message;
    if (error.publicMessage) message = '文章格式不正确，请刷新后重试。';
    if (message === 'Request body is too large.') message = '文章和封面合计不能超过 1.75 MiB。';
    if (status >= 500) message = '发布失败，请检查服务端环境变量和 GitHub App 权限。';
    return sendJson(res, status, {
      error: 'publish_failed',
      message
    });
  }
};
