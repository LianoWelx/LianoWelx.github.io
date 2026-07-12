const crypto = require('crypto');

const GITHUB_API = 'https://api.github.com';
const API_VERSION = '2022-11-28';

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function normalizePrivateKey(value) {
  return value.replace(/\\n/g, '\n');
}

function createGitHubAppJwt() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iat: now - 60,
      exp: now + 9 * 60,
      iss: requireEnv('GITHUB_APP_ID')
    })
  );
  const unsigned = `${header}.${payload}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsigned)
    .sign(normalizePrivateKey(requireEnv('GITHUB_APP_PRIVATE_KEY')), 'base64url');

  return `${unsigned}.${signature}`;
}

async function githubJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION,
      'User-Agent': 'life-of-liano-admin',
      ...(options.headers || {})
    }
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message = body && body.message ? body.message : `GitHub API failed: ${response.status}`;
    const error = new Error(message);
    error.statusCode = response.status;
    error.github = body;
    throw error;
  }

  return body;
}

async function exchangeOAuthCode(code, redirectUri) {
  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'life-of-liano-admin'
    },
    body: JSON.stringify({
      client_id: requireEnv('GITHUB_CLIENT_ID'),
      client_secret: requireEnv('GITHUB_CLIENT_SECRET'),
      code,
      redirect_uri: redirectUri
    })
  });

  const tokenBody = await tokenResponse.json();
  if (!tokenResponse.ok || tokenBody.error || !tokenBody.access_token) {
    throw new Error(tokenBody.error_description || tokenBody.error || 'GitHub OAuth failed.');
  }

  return githubJson(`${GITHUB_API}/user`, {
    headers: {
      Authorization: `Bearer ${tokenBody.access_token}`
    }
  });
}

async function getInstallationToken() {
  const installationId = requireEnv('GITHUB_APP_INSTALLATION_ID');
  const body = await githubJson(`${GITHUB_API}/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${createGitHubAppJwt()}`
    },
    body: JSON.stringify({
      repositories: [requireEnv('GITHUB_REPO')],
      permissions: {
        contents: 'write'
      }
    })
  });

  return body.token;
}

function chinaDateParts(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return {
    year: shifted.getUTCFullYear(),
    month: pad(shifted.getUTCMonth() + 1),
    day: pad(shifted.getUTCDate()),
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
    second: pad(shifted.getUTCSeconds())
  };
}

function yamlString(value) {
  return JSON.stringify(String(value || '').replace(/\r\n/g, '\n'));
}

function normalizeList(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[,，\n]/);
  return raw
    .map((item) => String(item).trim())
    .filter(Boolean)
    .slice(0, 12);
}

function safeSlug(value) {
  const normalized = String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|#%{}^[\]`]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .replace(/^-+|-+$/g, '');

  return normalized.slice(0, 80) || 'post';
}

function createMarkdown(input) {
  const title = String(input.title || '').trim();
  const content = String(input.content || '').replace(/\r\n/g, '\n').trim();
  const description = String(input.description || '').trim();
  const categories = normalizeList(input.categories);
  const tags = normalizeList(input.tags);

  if (title.length < 1 || title.length > 120) {
    const error = new Error('Title must be 1-120 characters.');
    error.statusCode = 400;
    throw error;
  }
  if (content.length < 1 || content.length > 120000) {
    const error = new Error('Content must be 1-120000 characters.');
    error.statusCode = 400;
    throw error;
  }

  const parts = chinaDateParts();
  const date = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  const frontMatter = [
    '---',
    `title: ${yamlString(title)}`,
    `date: ${date}`,
    `description: ${yamlString(description)}`,
    'categories:',
    ...(categories.length ? categories.map((item) => `  - ${yamlString(item)}`) : ['  - "生活"']),
    'tags:',
    ...(tags.length ? tags.map((item) => `  - ${yamlString(item)}`) : ['  - "生活"']),
    '---',
    ''
  ].join('\n');

  return {
    markdown: `${frontMatter}${content}\n`,
    slug: safeSlug(input.slug || title),
    datePrefix: `${parts.year}-${parts.month}-${parts.day}`,
    title
  };
}

async function getContentSha({ token, owner, repo, path, branch }) {
  try {
    const body = await githubJson(
      `${GITHUB_API}/repos/${owner}/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${encodeURIComponent(branch)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );
    return body.sha || null;
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
}

async function findAvailablePostPath({ token, owner, repo, branch, datePrefix, slug }) {
  for (let index = 0; index < 30; index += 1) {
    const suffix = index === 0 ? '' : `-${index + 1}`;
    const path = `source/_posts/${datePrefix}-${slug}${suffix}.md`;
    const sha = await getContentSha({ token, owner, repo, path, branch });
    if (!sha) return path;
  }

  const error = new Error('Unable to find an available post filename.');
  error.statusCode = 409;
  throw error;
}

async function publishPost(input, user) {
  const owner = requireEnv('GITHUB_OWNER');
  const repo = requireEnv('GITHUB_REPO');
  const branch = process.env.GITHUB_BRANCH || 'source';
  const token = await getInstallationToken();
  const post = createMarkdown(input);
  const path = await findAvailablePostPath({
    token,
    owner,
    repo,
    branch,
    datePrefix: post.datePrefix,
    slug: post.slug
  });

  const body = await githubJson(`${GITHUB_API}/repos/${owner}/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      branch,
      message: `Publish post: ${post.title}`,
      content: Buffer.from(post.markdown, 'utf8').toString('base64'),
      committer: {
        name: user.name || user.login,
        email: process.env.GITHUB_COMMITTER_EMAIL || 'actions@github.com'
      },
      author: {
        name: user.name || user.login,
        email: process.env.GITHUB_COMMITTER_EMAIL || 'actions@github.com'
      }
    })
  });

  return {
    path,
    commitSha: body.commit && body.commit.sha,
    commitUrl: body.commit && body.commit.html_url,
    contentUrl: body.content && body.content.html_url
  };
}

module.exports = {
  exchangeOAuthCode,
  publishPost
};
