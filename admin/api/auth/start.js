const crypto = require('crypto');
const {
  appendSetCookie,
  getBaseUrl,
  sendJson,
  sendRedirect,
  serializeCookie,
  shouldUseSecureCookie
} = require('../lib/http');

const STATE_COOKIE = 'liano_admin_oauth_state';

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return sendJson(res, 500, { error: 'missing_github_client_id' });
  }

  const baseUrl = getBaseUrl(req);
  const state = crypto.randomBytes(24).toString('base64url');
  const redirectUri = `${baseUrl}/api/auth/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'read:user',
    state,
    allow_signup: 'false'
  });

  appendSetCookie(
    res,
    serializeCookie(STATE_COOKIE, state, {
      httpOnly: true,
      maxAge: 10 * 60,
      secure: shouldUseSecureCookie(req)
    })
  );

  return sendRedirect(res, `https://github.com/login/oauth/authorize?${params.toString()}`);
};
