const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'Lax',
  path: '/'
};

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return header.split(';').reduce((cookies, part) => {
    const index = part.indexOf('=');
    if (index === -1) return cookies;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
    return cookies;
  }, {});
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  const merged = { ...COOKIE_OPTIONS, ...options };

  if (merged.maxAge !== undefined) parts.push(`Max-Age=${merged.maxAge}`);
  if (merged.expires) parts.push(`Expires=${merged.expires.toUTCString()}`);
  if (merged.domain) parts.push(`Domain=${merged.domain}`);
  if (merged.path) parts.push(`Path=${merged.path}`);
  if (merged.httpOnly) parts.push('HttpOnly');
  if (merged.secure) parts.push('Secure');
  if (merged.sameSite) parts.push(`SameSite=${merged.sameSite}`);

  return parts.join('; ');
}

function shouldUseSecureCookie(req) {
  return Boolean(
    process.env.VERCEL ||
    process.env.NODE_ENV === 'production' ||
    req.headers['x-forwarded-proto'] === 'https'
  );
}

function appendSetCookie(res, cookie) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookie]);
  } else {
    res.setHeader('Set-Cookie', [existing, cookie]);
  }
}

function getBaseUrl(req) {
  if (process.env.PUBLIC_ADMIN_URL) {
    return process.env.PUBLIC_ADMIN_URL.replace(/\/$/, '');
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || (process.env.VERCEL ? 'https' : 'http');
  return `${proto}://${host}`;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function sendRedirect(res, location, status = 302) {
  res.statusCode = status;
  res.setHeader('Location', location);
  res.end();
}

function requireMethod(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  sendJson(res, 405, { error: 'method_not_allowed' });
  return false;
}

async function readJsonBody(req, limitBytes = 256 * 1024) {
  function checkSize(bytes) {
    if (bytes > limitBytes) throw Object.assign(new Error('Request body is too large.'), { statusCode: 413 });
  }

  // Vercel may have consumed the stream and exposed a lazy req.body. Check
  // the original length too, since reserializing JSON drops whitespace.
  checkSize(Number(req.headers?.['content-length']));
  try {
    let body = req.body;
    if (body === undefined) {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += Buffer.byteLength(chunk);
        checkSize(total);
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      if (!chunks.length) return {};
      body = Buffer.concat(chunks);
    }
    if (typeof body === 'string' || Buffer.isBuffer(body)) {
      checkSize(Buffer.byteLength(body));
      return JSON.parse(body.toString('utf8'));
    }
    if (!body || ![Object.prototype, null].includes(Object.getPrototypeOf(body))) {
      throw new TypeError('Expected JSON object.');
    }
    checkSize(Buffer.byteLength(JSON.stringify(body)));
    return body;
  } catch (error) {
    if (error.statusCode === 413) throw error;
    error.statusCode = 400;
    error.publicMessage = 'Invalid JSON body.';
    throw error;
  }
}

module.exports = {
  appendSetCookie,
  getBaseUrl,
  parseCookies,
  readJsonBody,
  requireMethod,
  sendJson,
  sendRedirect,
  serializeCookie,
  shouldUseSecureCookie
};
