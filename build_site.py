"""Publish static assets only. No D1 or YouTube credentials are needed."""

import hashlib
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def build(output, endpoint):
    if not re.fullmatch(r"https://data-gazer-official\.[a-z0-9-]+\.workers\.dev", endpoint):
        raise ValueError("Unexpected API endpoint")
    shutil.copytree(ROOT / "site", output)
    # Set the return URL as soon as the back link exists, before it can be clicked.
    script = (output / "privacy.js").read_text()
    for notice in (output / "privacy.html", output / "release-shelf/privacy.html", output / "latest/privacy.html"):
        notice.write_text(notice.read_text().replace("<!-- return-page -->", f"<script>\n{script}</script>"))
    build_latest(output, endpoint)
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
    (shelf / "index.html").write_text((output / "index.html").read_text().replace("./latest/", "./official/").replace("Data Gazer", "Reel Shelf"))


def build_latest(output, endpoint):
    page = output / "latest"
    menu = (ROOT / "shared/menu.html").read_text()
    menu = menu.replace('href="../"', 'href="../reel-shelf/"').replace(
        'src="../favicon.svg"', 'src="../reel-shelf/favicon.svg"').replace('../../', '../')
    menu = re.sub(r'<p class="menu-note">.*?</p>',
                  '<p class="menu-note">Reel Shelf の動画と Release Shelf の記事を公開日時順に表示しています。</p>', menu)
    games = (ROOT / "shared/games.json").read_text()
    helpers = (output / "release-shelf/common.js").read_text()
    app = page / "app.js"
    app.write_text(f"const games = {games};\n" + helpers + app.read_text())
    index = page / "index.html"
    html = index.read_text().replace("<!-- site-menu -->", menu).replace("WORKER_URL", endpoint)
    for asset in ("./app.js", "./style.css", "../reel-shelf/style.css", "../menu.css",
                  "../menu.js", "../theme.css", "../theme.js"):
        digest = hashlib.sha256((page / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    index.write_text(html)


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
    profiles = json.loads((ROOT / "shared/profiles.json").read_text())
    names = json.loads(games)
    links = ''.join(f'<a href="https://x.com/{handle}" target="_blank" rel="noopener noreferrer" '
                    f'data-game="{game}">{names[game]}<small>@{handle}</small></a>'
                    for game, handle in profiles.items())
    articles = shelf / "articles.html"
    for folder, title in (("all", "公式記事"), ("media", "メディア記事"), ("versions", "バージョン情報")):
        versions = folder == "versions"
        app = shelf / ("versions.js" if versions else "app.js")
        model = ""
        if versions:
            records = (ROOT / "shared/versions.json").read_text()
            weeks = (ROOT / "shared/weeks.mjs").read_text().split("export {")[0]
            model = f"const records = {records};\n{weeks}\n"
        if folder != "media":
            app.write_text(f"const games = {games};\n" + helpers + model + app.read_text())
        content = shelf / "weeks.html" if versions else articles
        target = shelf / folder
        target.mkdir()
        html = template.replace("PAGE_TITLE", title).replace("PAGE_KEY", folder)
        html = html.replace(f'href="../{folder}/"', f'href="../{folder}/" aria-current="page"')
        html = html.replace("<!-- content -->", content.read_text())
        if folder == "all":
            html = html.replace("<!-- profiles -->", '<details id="profiles"><summary>公式X一覧</summary>'
                                f'<div>{links}</div></details>')
        if folder == "media":
            html = (html.replace("/releases.json", "/media.json").replace("カテゴリ", "メディア")
                    .replace("見出し・ゲーム名", "見出し・ゲーム名・媒体名"))
            html = re.sub(r'<p class="menu-note">.*?</p>',
                          '<p class="menu-note">ゲームメディアの見出しから関連タイトルを判定しています。画像は各配信元から読み込みます。</p>', html)
        if versions:
            html = (html.replace("../app.js", "../versions.js")
                    .replace("見出し・ゲーム名", "バージョン・ゲーム名")
                    .replace('<script defer src="../versions.js">',
                             '<link rel="stylesheet" href="../versions.css">\n<script defer src="../versions.js">'))
        for asset in (f"../{app.name}", "../versions.css", "../../reel-shelf/style.css", "../style.css", "../../menu.css", "../../menu.js", "../../theme.css", "../../theme.js"):
            digest = hashlib.sha256((target / asset).read_bytes()).hexdigest()[:16]
            html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
        (target / "index.html").write_text(html)
    articles.unlink()
    (shelf / "weeks.html").unlink()
    redirect = (output / "index.html").read_text().replace("./latest/", "./all/")
    (shelf / "index.html").write_text(redirect.replace("Data Gazer", "Release Shelf"))


def render(index, html, endpoint, folder):
    html = html.replace(f'href="../{folder}/"', f'href="../{folder}/" aria-current="page"')
    if folder == "guides":
        html = (html.replace("最新動画", "攻略動画").replace("シリーズ", "チャンネル")
                .replace("#series", "#channels").replace("分類と手動指定", "攻略用の変更"))
        html = html.replace("<!-- guide-categories -->", '<button aria-pressed="false">カテゴリ別</button>')
        endpoint += "/guides"
    html = html.replace("WORKER_URL", endpoint)
    for asset in ("../app.js", "../editor.js", "../style.css", "../../menu.css", "../../menu.js", "../../theme.css", "../../theme.js"):
        digest = hashlib.sha256((index.parent / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    index.write_text(html)


if __name__ == "__main__":
    build(ROOT / "_site", (ROOT / "endpoint.txt").read_text().strip())
