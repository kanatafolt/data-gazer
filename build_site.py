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
    index = output / "reel-shelf/index.html"
    html = index.read_text().replace("<!-- site-menu -->", (ROOT / "shared/menu.html").read_text())
    html = html.replace("WORKER_URL", endpoint)
    for asset in ("app.js", "editor.js", "style.css", "../menu.css", "../menu.js"):
        digest = hashlib.sha256((index.parent / asset).read_bytes()).hexdigest()[:16]
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    index.write_text(html)


if __name__ == "__main__":
    build(ROOT / "_site", (ROOT / "endpoint.txt").read_text().strip())
