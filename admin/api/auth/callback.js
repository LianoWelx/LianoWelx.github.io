const {
  appendSetCookie,
  getBaseUrl,
  parseCookies,
  sendJson,
  sendRedirect,
  serializeCookie,
  shouldUseSecureCookie
} = require('../lib/http');
const { createSession, setSessionCookie } = require('../lib/session');
const { exchangeOAuthCode } = require('../lib/github');

const STATE_COOKIE = 'liano_admin_oauth_state';

function clearStateCookie(req, res) {
  appendSetCookie(
    res,
    serializeCookie(STATE_COOKIE, '', {
      maxAge: 0,
      expires: new Date(0),
      secure: shouldUseSecureCookie(req)
    })
  );
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const baseUrl = getBaseUrl(req);
  const callbackUrl = new URL(req.url, baseUrl);
  const code = callbackUrl.searchParams.get('code');
  const state = callbackUrl.searchParams.get('state');
  const cookies = parseCookies(req);

  clearStateCookie(req, res);

  if (!code || !state || !cookies[STATE_COOKIE] || state !== cookies[STATE_COOKIE]) {
    return sendRedirect(res, '/?error=oauth_state');
  }

  try {
    const user = await exchangeOAuthCode(code, `${baseUrl}/api/auth/callback`);
    const allowed = process.env.ALLOWED_GITHUB_LOGIN || 'LianoWelx';

    if (user.login !== allowed) {
      return sendRedirect(res, '/?error=forbidden');
    }

    setSessionCookie(req, res, createSession(user));
    return sendRedirect(res, '/?login=1');
  } catch (error) {
    console.error('OAuth callback failed:', error.message);
    return sendRedirect(res, '/?error=oauth_failed');
  }
};
