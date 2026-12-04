#!/usr/bin/env python3
"""Package a clean Study Hub source zip and generate a self-contained download & GitHub Pages kit HTML."""

from __future__ import annotations

import base64
import html
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
ZIP_PATH = DIST_DIR / "study-hub-github-source.zip"
KIT_HTML_PATH = DIST_DIR / "study-hub-github-kit.html"

EXCLUDE_DIRS = {".git", ".cursor", "dist", "__pycache__", ".vscode", ".idea", "node_modules"}
EXCLUDE_FILES = {".DS_Store", "Thumbs.db"}
EXCLUDE_SUFFIXES = {".pyc", ".pyo"}


def collect_clean_files() -> list[Path]:
    files: list[Path] = []
    for p in sorted(ROOT.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(ROOT)
        if any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        if rel.name in EXCLUDE_FILES or p.suffix in EXCLUDE_SUFFIXES:
            continue
        files.append(rel)
    return files


def build_zip(files: list[Path]) -> bytes:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in files:
            arcname = Path("study-hub-github-source") / rel
            zf.write(ROOT / rel, arcname.as_posix())
    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"Zip integrity check failed on {bad}")
    return ZIP_PATH.read_bytes()


def build_kit_html(files: list[Path], zip_bytes: bytes) -> None:
    b64 = base64.b64encode(zip_bytes).decode("ascii")
    file_items_html = "\n".join(
        f'          <li><code>{html.escape(rel.as_posix())}</code></li>'
        for rel in files
    )
    zip_kb = len(zip_bytes) / 1024

    page = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Study Hub · GitHub Pages 干净源码包与一键发布指南</title>
  <style>
    :root {{
      --bg: #0b1120;
      --card: #111827;
      --elevated: #1e293b;
      --border: #334155;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --green: #34d399;
      --amber: #fbbf24;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
      padding: 28px 16px 56px;
    }}
    .wrap {{ max-width: 880px; margin: 0 auto; display: grid; gap: 18px; }}
    .card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 22px 24px;
    }}
    h1 {{ font-size: 22px; margin: 0 0 8px; }}
    h2 {{ font-size: 17px; margin: 0 0 12px; color: var(--accent); }}
    p {{ margin: 0 0 10px; color: var(--muted); font-size: 14px; }}
    .badge {{
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.15);
      color: var(--accent);
      margin-bottom: 10px;
    }}
    .btn-primary {{
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: var(--accent);
      color: #082f49;
      border: 0;
      border-radius: 8px;
      padding: 12px 20px;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }}
    .btn-primary:hover {{ filter: brightness(1.08); }}
    .btn-sm {{
      background: var(--elevated);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 12px;
      font-size: 12px;
      cursor: pointer;
    }}
    .btn-sm:hover {{ border-color: var(--accent); color: var(--accent); }}
    .form-grid {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
      margin: 12px 0 16px;
    }}
    label {{ display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }}
    input[type="text"] {{
      width: 100%;
      background: var(--elevated);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 14px;
      outline: none;
    }}
    input[type="text"]:focus {{ border-color: var(--accent); }}
    pre {{
      background: #020617;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px 16px;
      overflow-x: auto;
      font-size: 13px;
      line-height: 1.6;
      color: #e2e8f0;
      margin: 8px 0 0;
    }}
    .cmd-head {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-top: 8px;
    }}
    .preview-url {{
      background: rgba(52, 211, 153, 0.12);
      border: 1px solid rgba(52, 211, 153, 0.35);
      color: var(--green);
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 14px;
      margin-top: 12px;
      word-break: break-all;
    }}
    .file-list {{
      columns: 2;
      column-gap: 20px;
      padding-left: 18px;
      margin: 8px 0 0;
      font-size: 13px;
      color: var(--muted);
    }}
    @media (max-width: 640px) {{ .file-list {{ columns: 1; }} }}
    .note {{
      border-left: 3px solid var(--amber);
      background: rgba(251, 191, 36, 0.08);
      padding: 10px 14px;
      border-radius: 0 8px 8px 0;
      font-size: 13px;
      color: var(--text);
      margin-top: 12px;
    }}
  </style>
</head>
<body>
  <main class="wrap">
    <section class="card">
      <span class="badge">STUDY HUB · GITHUB PAGES 发布套件</span>
      <h1>干净源码包下载与 GitHub Pages 部署引导</h1>
      <p>本压缩包已自动过滤沙箱内部目录（<code>.cursor/</code>、<code>.git/</code>、<code>dist/</code>），包含全部 5 门课程精讲、词库、生词本导出文件、<code>.gitignore</code> 与 <code>.github/workflows/pages.yml</code> 自动发布配置。</p>
      <div style="margin-top: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px;">
        <button id="downloadZipBtn" class="btn-primary" type="button">⬇️ 一键下载干净源码包 (study-hub-github-source.zip · {zip_kb:.1f} KB)</button>
        <span id="downloadStatus" style="font-size: 13px; color: var(--green);"></span>
      </div>
    </section>

    <section class="card">
      <h2>步骤 1：在 GitHub 创建空仓库并生成你的专属推送命令</h2>
      <p>打开 <a href="https://github.com/new" target="_blank" rel="noopener" style="color: var(--accent);">github.com/new</a> 创建一个新的公开仓库（先不要勾选 Add a README file 或 .gitignore）。在下方填入你的 GitHub 用户名和仓库名，命令会自动替换且不含多余空格：</p>
      <div class="form-grid">
        <div>
          <label for="ghUser">GitHub 用户名</label>
          <input id="ghUser" type="text" value="your-username" placeholder="例如：octocat" />
        </div>
        <div>
          <label for="ghRepo">仓库名称</label>
          <input id="ghRepo" type="text" value="english-study-hub" placeholder="例如：english-study-hub" />
        </div>
      </div>

      <div class="cmd-head">
        <span style="font-size: 13px; font-weight: 600;">解压后在本地终端执行（HTTPS 方式）：</span>
        <button class="btn-sm" type="button" onclick="copyCmd('cmdHttps')">复制命令</button>
      </div>
      <pre id="cmdHttps"></pre>

      <div class="cmd-head" style="margin-top: 14px;">
        <span style="font-size: 13px; font-weight: 600;">如果你本地配置了 SSH 密钥（可选）：</span>
        <button class="btn-sm" type="button" onclick="copyCmd('cmdSsh')">复制命令</button>
      </div>
      <pre id="cmdSsh"></pre>

      <div class="note">
        <strong>注意：</strong>已使用 <code>git init -b main</code> 直接建立 <code>main</code> 分支，避免旧版 Git 默认建 <code>master</code> 导致推送失败；使用 HTTPS 推送若提示输入密码，请填写 GitHub <strong>Personal Access Token</strong>，不要填账号密码。
      </div>
    </section>

    <section class="card">
      <h2>步骤 2：启用 GitHub Pages（GitHub Actions）</h2>
      <ol style="margin: 0; padding-left: 20px; font-size: 14px; color: var(--text);">
        <li>推送成功后，进入仓库的 <strong>Settings → Pages → Build and deployment → Source</strong>。</li>
        <li>在下拉菜单中选择 <strong>GitHub Actions</strong>（仓库内的 <code>.github/workflows/pages.yml</code> 会自动触发）。</li>
        <li>等待约 30 秒，即可在手机、平板或家里电脑直接打开下方永久公网地址：</li>
      </ol>
      <div id="pagesUrlPreview" class="preview-url"></div>
    </section>

    <section class="card">
      <h2>压缩包内包含的干净文件清单（共 {len(files)} 个文件）</h2>
      <ul class="file-list">
{file_items_html}
      </ul>
    </section>
  </main>

  <script>
    const ZIP_B64 = {json.dumps(b64)};

    function decodeZipBlob() {{
      const binStr = atob(ZIP_B64);
      const len = binStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
      return new Blob([bytes], {{ type: "application/zip" }});
    }}

    document.getElementById("downloadZipBtn").addEventListener("click", () => {{
      const blob = decodeZipBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "study-hub-github-source.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      document.getElementById("downloadStatus").textContent = "已开始下载 study-hub-github-source.zip（" + (blob.size / 1024).toFixed(1) + " KB）";
    }});

    function updateCommands() {{
      const user = (document.getElementById("ghUser").value || "your-username").trim() || "your-username";
      const repo = (document.getElementById("ghRepo").value || "english-study-hub").trim() || "english-study-hub";

      document.getElementById("cmdHttps").textContent = [
        "cd study-hub-github-source",
        "git init -b main",
        "git status",
        "git add .",
        'git commit -m "init study hub"',
        `git remote add origin https://github.com/${{user}}/${{repo}}.git`,
        "git push -u origin main"
      ].join("\\n");

      document.getElementById("cmdSsh").textContent = [
        "cd study-hub-github-source",
        "git init -b main",
        "git add .",
        'git commit -m "init study hub"',
        `git remote add origin git@github.com:${{user}}/${{repo}}.git`,
        "git push -u origin main"
      ].join("\\n");

      document.getElementById("pagesUrlPreview").innerHTML =
        `预计永久访问地址：<strong>https://${{user}}.github.io/${{repo}}/</strong>`;
    }}

    function copyCmd(id) {{
      const txt = document.getElementById(id).textContent;
      navigator.clipboard?.writeText(txt).then(() => {{
        document.getElementById("downloadStatus").textContent = "已复制推送命令到剪贴板";
      }}).catch(() => {{}});
    }}

    document.getElementById("ghUser").addEventListener("input", updateCommands);
    document.getElementById("ghRepo").addEventListener("input", updateCommands);
    updateCommands();
  </script>
</body>
</html>
"""
    KIT_HTML_PATH.write_text(page, encoding="utf-8")


if __name__ == "__main__":
    clean_files = collect_clean_files()
    zip_bytes = build_zip(clean_files)
    build_kit_html(clean_files, zip_bytes)
    print(f"Packaged {len(clean_files)} clean files -> {ZIP_PATH} ({len(zip_bytes):,} bytes)")
    print(f"Generated interactive download kit -> {KIT_HTML_PATH} ({KIT_HTML_PATH.stat().st_size:,} bytes)")