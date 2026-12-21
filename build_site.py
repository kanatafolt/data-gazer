"""Publish static assets only. No D1 or YouTube credentials are needed."""

import hashlib
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def build(output, endpoint):
    if not re.fullmatch(r"https://data-gazer-official\.[a-z0-9-]+\.workers\.dev", endpoint):
        raise ValueError("Unexpected API endpoint")
    shutil.copytree(ROOT / "site", output)
    shutil.copytree(output / "reel-shelf", output / "guides")
    for folder in ("reel-shelf", "guides"):
        render(output / folder / "index.html", endpoint, folder == "guides")


def render(index, endpoint, guides):
    html = index.read_text().replace("<!-- site-menu -->", (ROOT / "shared/menu.html").read_text())
    if guides:
        html = (html.replace("最新動画", "攻略動画").replace("シリーズ", "チャンネル")
                .replace("#series", "#channels").replace("分類と手動指定", "攻略用の変更"))
        endpoint += "/guides"
    html = html.replace("WORKER_URL", endpoint)
    for asset in ("app.js", "editor.js", "style.css", "../menu.css", "../menu.js"):
        digest = hashlib.sha256((index.parent / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    index.write_text(html)


if __name__ == "__main__":
    build(ROOT / "_site", (ROOT / "endpoint.txt").read_text().strip())
