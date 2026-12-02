#!/usr/bin/env python3
"""Bundle the multi-episode Study Hub into a single self-contained HTML file."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX_HTML = ROOT / "index.html"
OUT_HTML = ROOT / "dist" / "study-hub.html"


def build() -> Path:
    html = INDEX_HTML.read_text(encoding="utf-8")

    def inline_css(match: re.Match[str]) -> str:
        href = match.group(1)
        css_path = ROOT / href
        if not css_path.exists():
            return match.group(0)
        css_text = css_path.read_text(encoding="utf-8")
        return f"<style>\n{css_text}\n</style>"

    html = re.sub(
        r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*/?>',
        inline_css,
        html,
    )

    single_flag_injected = False

    def inline_script(match: re.Match[str]) -> str:
        nonlocal single_flag_injected
        src = match.group(1)
        js_path = ROOT / src
        if not js_path.exists():
            return match.group(0)
        js_text = js_path.read_text(encoding="utf-8").replace("</script>", "<\\/script>")
        prefix = ""
        if not single_flag_injected:
            single_flag_injected = True
            prefix = "<script>\nwindow.STUDYHUB_SINGLE_FILE = true;\n</script>\n"
        return f"{prefix}<script>\n{js_text}\n</script>"

    html = re.sub(
        r'<script\s+src="([^"]+)"></script>',
        inline_script,
        html,
    )

    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(html, encoding="utf-8")
    return OUT_HTML


if __name__ == "__main__":
    out = build()
    print(f"Built {out} ({out.stat().st_size:,} bytes)")
