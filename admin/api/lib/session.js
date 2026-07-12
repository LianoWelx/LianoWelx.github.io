const crypto = require('crypto');
const {
  appendSetCookie,
  parseCookies,
  sendJson,
  serializeCookie,
  shouldUseSecureCookie
} = require('./http');

const SESSION_COOKIE = 'liano_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

function getAuthSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_SECRET must be at least 32 characters long.');
  }
  return secret;
}

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function hmac(value) {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(value)
    .digest('base64url');
}

function createSession(user) {
  const payload = {
    login: user.login,
    id: user.id,
    name: user.name || user.login,
    avatar_url: user.avatar_url || '',
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const encoded = base64url(JSON.stringify(payload));
  return `${encoded}.${hmac(encoded)}`;
}

function verifySession(req) {
  const cookies = parseCookies(req);
  const value = cookies[SESSION_COOKIE];
  if (!value) return null;

  const [payload, signature] = value.split('.');
  if (!payload || !signature) return null;

  const expected = hmac(payload);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!session.exp || session.exp < Math.floor(Date.now() / 1000)) return null;
    return session;
  } catch {
    return null;
  }
}

function setSessionCookie(req, res, sessionValue) {
  appendSetCookie(
    res,
    serializeCookie(SESSION_COOKIE, sessionValue, {
      maxAge: SESSION_TTL_SECONDS,
      secure: shouldUseSecureCookie(req)
    })
  );
}

function clearSessionCookie(req, res) {
  appendSetCookie(
    res,
    serializeCookie(SESSION_COOKIE, '', {
      maxAge: 0,
      expires: new Date(0),
      secure: shouldUseSecureCookie(req)
    })
  );
}

function requireSession(req, res) {
  const session = verifySession(req);
  if (!session) {
    sendJson(res, 401, { error: 'unauthorized' });
    return null;
  }

  const allowed = process.env.ALLOWED_GITHUB_LOGIN || 'LianoWelx';
  if (session.login !== allowed) {
    sendJson(res, 403, { error: 'forbidden' });
    return null;
  }

  return session;
}

module.exports = {
  clearSessionCookie,
  createSession,
  requireSession,
  setSessionCookie,
  verifySession
};
