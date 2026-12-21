const crypto = require('crypto');
const { parseCover } = require('./cover');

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

async function getInstallationToken(permission = 'write') {
  const installationId = requireEnv('GITHUB_APP_INSTALLATION_ID');
  const body = await githubJson(`${GITHUB_API}/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${createGitHubAppJwt()}`
    },
    body: JSON.stringify({
      repositories: [requireEnv('GITHUB_REPO')],
      permissions: {
        contents: permission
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

function createMarkdown(input, cover) {
  const title = String(input.title || '').trim();
  const content = String(input.content || '').replace(/\r\n/g, '\n').trim();
  const description = String(input.description || '').trim();
  const categories = normalizeList(input.categories);
  const tags = normalizeList(input.tags);

  if (title.length < 1 || title.length > 120) {
    const error = new Error('标题需要 1 到 120 个字符。');
    error.statusCode = 400;
    throw error;
  }
  if (content.length < 1 || content.length > 120000) {
    const error = new Error('正文需要 1 到 120000 个字符。');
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
    ...(cover ? [`cover: '${cover.src}'`] : []),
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

  const error = new Error('同名文章过多，请调整标题或文件名后重试。');
  error.statusCode = 409;
  throw error;
}

async function repository(permission = 'write') {
  const owner = requireEnv('GITHUB_OWNER');
  const repo = requireEnv('GITHUB_REPO');
  const branch = process.env.GITHUB_BRANCH || 'source';
  const token = await getInstallationToken(permission);
  return { owner, repo, branch, token };
}

function authorFor(user) {
  return {
    name: user.name || user.login,
    email: process.env.GITHUB_COMMITTER_EMAIL || 'actions@github.com'
  };
}

async function openBranch({ owner, repo, branch, token }) {
  const base = `${GITHUB_API}/repos/${owner}/${repo}`;
  const api = (endpoint, data, method = data ? 'POST' : 'GET') => githubJson(base + endpoint, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  const { commit: head } = await api('/branches/' + encodeURIComponent(branch));
  const baseTree = head.commit.tree.sha;
  if (!head.sha || !baseTree) throw new Error('Missing branch head or base tree.');
  return { api, owner, repo, branch, token, head, baseTree };
}

async function coverFile(git, cover) {
  const path = 'source' + cover.src;
  const [existing, blob] = await Promise.all([
    getContentSha({ ...git, path, branch: git.head.sha }),
    git.api('/git/blobs', { content: cover.base64, encoding: 'base64' })
  ]);
  if (existing && existing !== blob.sha) {
    throw Object.assign(new Error('封面文件与已有文件冲突，请重新选择封面。'), { statusCode: 409 });
  }
  return { path, mode: '100644', type: 'blob', sha: blob.sha };
}

// All paths are checked at the same immutable revision. A concurrent push
// prevents the final fast-forward, leaving the new post and its image invisible.
async function commitFiles({ api, baseTree, head, branch, owner, repo }, files, message, author) {
  const path = files[0].path;
  const tree = await api('/git/trees', { base_tree: baseTree, tree: files });
  const commit = await api('/git/commits', {
    message, tree: tree.sha, parents: [head.sha], author, committer: author
  });
  try {
    await api('/git/refs/heads/' + branch.split('/').map(encodeURIComponent).join('/'),
      { sha: commit.sha, force: false }, 'PATCH');
  } catch (error) {
    if (![409, 422].includes(error.statusCode)) throw error;
    throw Object.assign(new Error('发布分支已有更新或无法写入，图文尚未发布，请稍后重试。'), { statusCode: 409 });
  }
  return {
    path,
    commitSha: commit.sha,
    commitUrl: commit.html_url,
    contentUrl: `https://github.com/${owner}/${repo}/blob/${commit.sha}/${path.split('/').map(encodeURIComponent).join('/')}`
  };
}

async function publishWithImage(repo, post, cover, author) {
  const git = await openBranch(repo);
  const [path, image] = await Promise.all([
    findAvailablePostPath({ ...repo, branch: git.head.sha, datePrefix: post.datePrefix, slug: post.slug }),
    coverFile(git, cover)
  ]);
  return commitFiles(git, [
    { path, mode: '100644', type: 'blob', content: post.markdown },
    image
  ], `Publish post: ${post.title}`, author);
}

async function publishPost(input, user) {
  const cover = parseCover(input.cover);
  const post = createMarkdown(input, cover);
  const source = await repository();
  const author = authorFor(user);
  if (cover?.base64) return publishWithImage(source, post, cover, author);
  const { owner, repo, branch, token } = source;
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
      committer: author,
      author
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
  getInstallationToken,
  repository,
  openBranch,
  authorFor,
  coverFile,
  commitFiles,
  publishPost
};
