# 脱离办公网访问与公网部署指南

本项目为 **100% 纯静态前端网页**（无后端服务与数据库，所有 5 套课程数据与练习引擎均已打包在静态文件中），可通过以下任意方式在**非办公网（手机、家用电脑、iPad 或离线环境）**访问。

---

## 方式一：单文件离线打包（零服务器、最快上手）

已提供一键打包脚本，将全部样式、脚本与 5 套课程合并为单个自包含网页：

```bash
python3 scripts/build-single-file.py
# 输出：dist/study-hub.html
```

- **如何使用**：将 `dist/study-hub.html` 通过微信文件传输助手、飞书、邮件或 AirDrop 发到家里电脑/手机，用浏览器直接打开即可。
- **离线/无外网看视频技巧**：如果设备所在网络无法打开 YouTube，可先将视频下载为本地 `.mp4`，点击播放器右下角 **`📁 挂载本地视频`** 选择本地文件，章节时间轴、金句跳播、词汇检索、TTS 朗读与生词本全部照常联动。

---

## 方式二：Cloudflare Pages / Netlify Drop（免折腾、全球 CDN HTTPS）

1. **Netlify Drop（零命令行）**：打开 [app.netlify.com/drop](https://app.netlify.com/drop)（或 Cloudflare Pages Dashboard 直接上传），直接把 `dist/study-hub.html` 改名为 `index.html` 放入空文件夹拖入网页，几秒钟即可获得公网 HTTPS 地址。
2. 适合希望拥有真实 HTTPS 域名（支持正常加载 YouTube IFrame 与跨次保存 `localStorage` 生词本）、又不想折腾 Git 命令的用户。

---

## 方式三：GitHub Pages（最稳妥的长期个人站点）

仓库已预置自动发布工作流 `.github/workflows/pages.yml` 与过滤规则 `.gitignore`（自动排除 `.cursor/`、`.DS_Store`、`dist/` 等内部或临时文件）：

1. 在个人 GitHub 新建一个**空仓库**（先不要勾选 Add README / .gitignore）。
2. 在解压后的源码目录中执行以下完整命令（使用 `-b main` 确保默认分支名为 `main`，避免 `src refspec main does not exist` 报错）：
   ```bash
   cd study-hub-github-source
   git init -b main
   git status
   git add .
   git commit -m "init study hub"
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
   > 提示：若使用 HTTPS 推送时提示输入密码，请填写 GitHub **Personal Access Token (classic / fine-grained)**，而非登录密码；若本机已配置 SSH 密钥，也可改用 `git@github.com:<你的用户名>/<仓库名>.git`。
3. 打开 GitHub 仓库页面：**Settings → Pages → Build and deployment → Source**，选择 **`GitHub Actions`**。
4. 等待约 30 秒部署完成（可在 **Actions** 标签页查看绿勾），即可通过 `https://<你的用户名>.github.io/<仓库名>/` 在手机、家里电脑等任意外网设备访问；后续新增课程只需 `git push` 自动更新。

---

## 方式四：国内对象存储静态网站（阿里云 OSS / 腾讯云 COS）

若希望国内手机/电脑秒开网页本体且无需代理：
- 将整个目录（或仅 `dist/study-hub.html` 重命名为 `index.html`）上传至阿里云 OSS 或腾讯云 COS 的「静态网站托管」Bucket。
- **注意**：网页本体可在国内直连秒开，但若课程视频源仍指向 YouTube，播放视频画面仍需设备具备 YouTube 访问能力或配合「📁 挂载本地视频」使用。
