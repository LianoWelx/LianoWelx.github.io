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
4. 点「封面」可选本地照片、选图库图片或点「随机配图」。点「完成」再预览效果。选择「不使用封面」可恢复纯文字排版。
5. 确认发布后，后台把 Markdown 写入 `source/_posts/`。上传的封面和文章在同一次提交中保存。
6. GitHub Actions 自动构建 Hexo，并把 `public/` 发布到 `main`。

## 管理已发布文章

登录后仍可直接写新文章。点顶部「已发布」或访问 `/#posts` 打开管理列表。可以搜索标题和正文、筛选无封面文章及本标签页的草稿，点缩略图可直接选图。点刷新可从源分支读取最新版本。

点「编辑」修改已有文章。保存前会列出修改过的字段，确认后提交到原 Markdown 文件。文件名、原日期和永久链接不变。后台显示提交结果后，公开博客还需要等待 GitHub Actions 构建。改过的文章使用自身标题、摘要和封面，覆盖早期由主题单独指定的展示内容。

草稿按账号、文章和标签页分别暂存，手机和电脑不会互相同步草稿。关闭标签页或退出登录前，请确认重要修改已经提交。若另一台设备已更新同一篇文章，后台会阻止旧版本覆盖。返回列表刷新后，可以取回草稿中改动的字段，核对新版并再次确认。两边都修改了正文时，需要手动合并正文。

## 封面和草稿

- 支持单张 JPG、PNG 或 WebP，原文件最大 20 MiB。浏览器将照片重新编码为长边不超过 1920 像素、最大 1 MiB 的 JPEG。透明背景会转为白色。
- 封面与文字草稿在同一标签页分开暂存。确认发布前，选择的照片只留在浏览器里。发布后，处理过的图片会随文章公开并留在 Git 仓库历史中。
- 本地上传图保存在 `source/images/uploads/`，以图片内容摘要命名。同一份图片可被重复引用，分支有并发变动时停止提交，不强制覆盖。
- 随机配图从 `admin/public/covers.js` 列出的图库中选取。文章的 `cover` 字段保存选中的站内路径，之后重新构建也不变。新增图库素材时，在 `admin/public/images/` 和 `themes/jinghai/source/images/` 放置相同文件，并更新后台离线缓存清单。

密钥只存在 Vercel 环境变量中，不会进入浏览器或公开页面。
