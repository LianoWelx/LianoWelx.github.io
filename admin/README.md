# Life of Liano 发布后台

这是一个可部署到 Vercel 的私有写作后台。公开博客仍由 GitHub Pages 托管；后台登录后把 Markdown 提交到 `source` 分支，GitHub Actions 会自动构建并发布到 `main`。

## GitHub OAuth App

在 GitHub Developer settings 创建 OAuth App：

- Homepage URL：你的 Vercel 后台地址，例如 `https://life-of-liano-admin.vercel.app`
- Authorization callback URL：`https://life-of-liano-admin.vercel.app/api/auth/callback`

把得到的 Client ID / Client Secret 填到 Vercel 环境变量：

- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`

## GitHub App

创建 GitHub App，并只安装到 `LianoWelx/LianoWelx.github.io`。

最小权限：

- Repository permissions → Contents：Read and write
- Repository permissions → Metadata：Read-only

把这些值填到 Vercel 环境变量：

- `GITHUB_APP_ID`
- `GITHUB_APP_PRIVATE_KEY`
- `GITHUB_APP_INSTALLATION_ID`

## Vercel 部署

导入仓库时，把 Root Directory 设为 `admin`，并设置 `.env.example` 中的环境变量。`AUTH_SECRET` 请用至少 32 位随机字符串。

部署后访问后台地址，使用 GitHub 登录。只有 `ALLOWED_GITHUB_LOGIN` 指定的账号可以发布。

## 发布流程

1. 打开后台。
2. 使用 GitHub 登录。
3. 填写标题、简介、分类、标签和正文。
4. 点击发布。
5. 后端把 Markdown 写入 `source/_posts/`。
6. GitHub Actions 自动构建 Hexo，并把 `public/` 发布到 `main`。

密钥只存在 Vercel 环境变量中，不会进入浏览器或公开页面。
