const { readJsonBody, requireMethod, sendJson } = require('./lib/http');
const { requireSession } = require('./lib/session');
const { publishPost } = require('./lib/github');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;

  const session = requireSession(req, res);
  if (!session) return;

  try {
    const body = await readJsonBody(req);
    const result = await publishPost(body, session);
    return sendJson(res, 201, {
      ok: true,
      ...result,
      message: '文章已提交到 source 分支，GitHub Actions 将自动构建发布。'
    });
  } catch (error) {
    console.error('Publish failed:', error.message);
    return sendJson(res, error.statusCode || 500, {
      error: 'publish_failed',
      message: error.statusCode && error.statusCode < 500 ? error.message : '发布失败，请检查服务端环境变量和 GitHub App 权限。'
    });
  }
};
