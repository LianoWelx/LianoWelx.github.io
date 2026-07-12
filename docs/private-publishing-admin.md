# 私有网页发布后台方案

这个博客当前部署在 GitHub Pages 上，公开站点应该继续保持静态、只读。未来如果要实现“在网页里直接发布文章，但只有我能发布”，需要把公开阅读站点和受保护写作后台分成两个安全边界。

## 推荐架构

- 公开博客仍由 Hexo 生成静态页面，并由 GitHub Pages 托管。
- 写作后台单独部署在受保护服务上，例如 Cloudflare Workers、Vercel Serverless、Render 或自建服务。
- `/admin` 可以作为入口，但安全不能依赖隐藏路径；必须有真实登录鉴权。
- 登录后端只允许白名单账号，例如固定 GitHub 用户、邮箱账号，或你自己的单用户密码 + 二次确认。
- 后台编辑器生成带 Front Matter 的 Markdown，支持标题、日期、描述、标签、分类、草稿、封面图和正文。
- 发布时由服务端使用 GitHub App、细粒度短期 token 或部署平台安全密钥，把 Markdown 提交到博客源码仓库，再触发 Hexo 构建发布。

## 安全原则

- GitHub token、App private key、webhook secret 只能放在服务端环境变量中。
- 不能把任何写仓库凭据写进浏览器 JavaScript、HTML、公开仓库或 GitHub Pages 静态文件。
- 普通访客永远只有读取公开页面的能力。
- 发布前保留预览和二次确认；失败时显示可读错误，不把 token、请求头或内部堆栈暴露给前端。
- 建议保存发布日志：发布时间、标题、commit hash、操作者、成功或失败状态。

## 当前实现状态

本仓库已经新增 `admin/` 私有发布后台 MVP：

- 前端是移动端友好的静态页面，可部署到 Vercel。
- 后端是 Vercel Serverless Functions，负责 GitHub OAuth 登录、会话校验和发布 API。
- 仅允许 `ALLOWED_GITHUB_LOGIN` 指定的 GitHub 用户发布。
- 发布时服务端通过 GitHub App 把 Markdown 写入 `source/_posts/`。
- `.github/workflows/deploy-pages.yml` 会在 `source` 分支更新后自动构建 Hexo，并把生成结果发布到 `main`。

## 后续实现分期

1. 最小版：登录、Markdown 编辑、预览、提交到 `source/_posts/`、触发部署。
2. 体验版：图片上传、草稿箱、标签/分类选择、自动生成 permalink、发布前 diff。
3. 稳定版：回滚到上一版本、发布日志、速率限制、备份、二次验证。

本轮已经实现最小版后台骨架。上线前还需要你在 Vercel 和 GitHub 中配置 OAuth App、GitHub App 和服务端环境变量。
