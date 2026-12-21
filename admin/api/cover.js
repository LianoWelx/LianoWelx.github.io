const { createHash } = require('node:crypto');
const { requireMethod, sendJson } = require('./lib/http');
const { requireSession } = require('./lib/session');
const { getInstallationToken } = require('./lib/github');

// Show a committed upload immediately, even while Pages is still building.
// Neither a URL nor an arbitrary repository path can be supplied by the client.
module.exports = async function cover(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!requireMethod(req, res, ['GET']) || !requireSession(req, res)) return;
  const hash = req.query?.hash;
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
    return sendJson(res, 400, { error: 'invalid_cover' });
  }
  try {
    const { GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH = 'source' } = process.env;
    const token = await getInstallationToken('read');
    const response = await fetch(
      'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO +
      '/contents/source/images/uploads/' + hash + '.jpg?ref=' + encodeURIComponent(GITHUB_BRANCH),
      { headers: {
        Authorization: 'Bearer ' + token, Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'life-of-liano-admin'
      } }
    );
    if (!response.ok) return sendJson(res, response.status === 404 ? 404 : 502, { error: 'cover_unavailable' });
    if (Number(response.headers.get('content-length')) > 1024 * 1024) throw new Error();
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > 1024 * 1024 || data.readUInt16BE(0) !== 0xffd8 ||
        createHash('sha256').update(data).digest('hex') !== hash) throw new Error();
    res.setHeader('Content-Type', 'image/jpeg');
    res.end(data);
  } catch {
    sendJson(res, 502, { error: 'cover_unavailable' });
  }
};
