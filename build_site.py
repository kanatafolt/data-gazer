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
    build_releases(output, endpoint)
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


def build_releases(output, endpoint):
    shelf = output / "release-shelf"
    menu = (ROOT / "shared/menu.html").read_text()
    menu = menu.replace('href="../"', 'href="../../reel-shelf/"').replace(
        'src="../favicon.svg"', 'src="../../reel-shelf/favicon.svg"')
    menu = re.sub(r'<p class="menu-note">.*?</p>',
                  '<p class="menu-note">公式記事の見出しを自動分類しています。画像は各配信元から読み込みます。記事の公開日とゲーム内の開催日は異なります。</p>', menu)
    template = (shelf / "index.html").read_text().replace("<!-- site-menu -->", menu)
    template = template.replace("WORKER_URL", endpoint)
    games = (ROOT / "shared/games.json").read_text()
    common = shelf / "common.js"
    helpers = common.read_text()
    common.unlink()
    for folder, title in (("all", "公式記事"), ("versions", "バージョン情報")):
        versions = folder == "versions"
        app = shelf / ("versions.js" if versions else "app.js")
        model = ""
        if versions:
            records = (ROOT / "shared/versions.json").read_text()
            weeks = (ROOT / "shared/weeks.mjs").read_text().split("export {")[0]
            model = f"const records = {records};\n{weeks}\n"
        app.write_text(f"const games = {games};\n" + helpers + model + app.read_text())
        content = shelf / ("weeks.html" if versions else "articles.html")
        target = shelf / folder
        target.mkdir()
        html = template.replace("PAGE_TITLE", title).replace("PAGE_KEY", folder)
        html = html.replace(f'href="../{folder}/"', f'href="../{folder}/" aria-current="page"')
        html = html.replace("<!-- content -->", content.read_text())
        content.unlink()
        if versions:
            html = (html.replace("../app.js", "../versions.js")
                    .replace("見出し・ゲーム名", "バージョン・ゲーム名")
                    .replace('<script defer src="../versions.js">',
                             '<link rel="stylesheet" href="../versions.css">\n<script defer src="../versions.js">'))
        for asset in (f"../{app.name}", "../versions.css", "../../reel-shelf/style.css", "../style.css", "../../menu.css", "../../menu.js"):
            digest = hashlib.sha256((target / asset).read_bytes()).hexdigest()[:16]
            html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
        (target / "index.html").write_text(html)
    redirect = (output / "index.html").read_text().replace("./reel-shelf/official/", "./all/")
    (shelf / "index.html").write_text(redirect.replace("Reel Shelf", "Release Shelf"))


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
