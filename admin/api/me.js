const { requireMethod, sendJson } = require('./lib/http');
const { verifySession } = require('./lib/session');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['GET'])) return;

  const session = verifySession(req);
  if (!session) {
    return sendJson(res, 200, { authenticated: false });
  }

  const allowed = process.env.ALLOWED_GITHUB_LOGIN || 'LianoWelx';
  return sendJson(res, 200, {
    authenticated: session.login === allowed,
    user: {
      login: session.login,
      name: session.name,
      avatar_url: session.avatar_url
    }
  });
};
