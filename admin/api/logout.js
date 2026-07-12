const { requireMethod, sendJson } = require('./lib/http');
const { clearSessionCookie } = require('./lib/session');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ['POST'])) return;
  clearSessionCookie(req, res);
  return sendJson(res, 200, { ok: true });
};
