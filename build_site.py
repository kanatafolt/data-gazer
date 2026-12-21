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
    shelf = output / "reel-shelf"
    template = (shelf / "index.html").read_text()
    template = template.replace("<!-- site-menu -->", (ROOT / "shared/menu.html").read_text())
    context = (ROOT / "shared/character_context.json").read_text().strip()
    editor = shelf / "editor.js"
    editor.write_text(f"const characterContext = {context};\n" + editor.read_text())
    for folder in ("official", "guides"):
        (shelf / folder).mkdir()
        render(shelf / folder / "index.html", template, endpoint, folder)
    (shelf / "index.html").write_text((output / "index.html").read_text().replace("./reel-shelf/official/", "./official/"))


def render(index, html, endpoint, folder):
    html = html.replace(f'href="../{folder}/"', f'href="../{folder}/" aria-current="page"')
    if folder == "guides":
        html = (html.replace("最新動画", "攻略動画").replace("シリーズ", "チャンネル")
                .replace("#series", "#channels").replace("分類と手動指定", "攻略用の変更"))
        html = html.replace("<!-- guide-categories -->", '<button aria-pressed="false">カテゴリ別</button>')
        endpoint += "/guides"
    html = html.replace("WORKER_URL", endpoint)
    for asset in ("../app.js", "../editor.js", "../style.css", "../../menu.css", "../../menu.js"):
        digest = hashlib.sha256((index.parent / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    index.write_text(html)


if __name__ == "__main__":
    build(ROOT / "_site", (ROOT / "endpoint.txt").read_text().strip())
