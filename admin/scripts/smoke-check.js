const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const requiredFiles = [
  'api/auth/start.js',
  'api/auth/callback.js',
  'api/me.js',
  'api/logout.js',
  'api/publish.js',
  'api/posts.js',
  'api/cover.js',
  'api/lib/github.js',
  'api/lib/http.js',
  'api/lib/session.js',
  'public/index.html',
  'public/app.js',
  'public/library.js',
  'public/library.css',
  'public/compare.js',
  'public/compare.css',
  'public/styles.css',
  'public/manifest.webmanifest',
  'vercel.json',
  '.env.example'
];

for (const file of requiredFiles) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing required file: ${file}`);
  }
}

const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
const requiredEnv = [
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_APP_INSTALLATION_ID',
  'GITHUB_OWNER',
  'GITHUB_REPO',
  'GITHUB_BRANCH',
  'ALLOWED_GITHUB_LOGIN',
  'AUTH_SECRET'
];

for (const key of requiredEnv) {
  if (!envExample.includes(`${key}=`)) {
    throw new Error(`.env.example is missing ${key}`);
  }
}

console.log('Admin smoke check passed.');
