"""Refresh one independent article index per game. No access to video tables."""

import argparse
import json
import sys
from datetime import datetime, timezone, timedelta

from shared.games import GAMES
from .cloud import Store, database, encode
from .release_sources import article_images, articles
from .releases import classify, thumbnail

JST = timezone(timedelta(hours=9))
TABLE = """
CREATE TABLE IF NOT EXISTS release_shelves (
  game TEXT PRIMARY KEY,
  items TEXT NOT NULL CHECK(json_valid(items)),
  checked_at TEXT NOT NULL
)
"""
UPSERT = """
INSERT INTO release_shelves(game,items,checked_at) VALUES (?,?,?)
ON CONFLICT(game) DO UPDATE SET items=excluded.items, checked_at=excluded.checked_at
"""


def image_window(stamp):
    # Preserve the original image refreshes at 00:37 and 12:37 JST even if a run is delayed.
    return int((stamp.timestamp() - 3 * 3600) // (12 * 3600))


def index(game, previous, reuse_images=False):
    by_url = {row["url"]: row for row in previous}
    seen = set()
    for article in articles(game):
        if article.url in seen:
            continue
        seen.add(article.url)
        published = datetime.fromisoformat(article.published)
        if published.tzinfo:
            published = published.astimezone(JST)
        title = article.title.strip()
        if not title or not article.url.startswith("https://"):
            raise ValueError("invalid headline")
        by_url[article.url] = dict(url=article.url, title=title, published=published.isoformat(),
                                  thumbnail=thumbnail(article.thumbnail))
    if not seen and game not in ("fareidolia", "chaos-zero-nightmare"):
        raise ValueError("empty index")
    if game in ("nte", "azur-promilia", "ananta"):
        prior = {row["url"]: row for row in previous}
        pending = seen
        if reuse_images:
            pending = {url for url in seen if url not in prior or
                       prior[url]["title"] != by_url[url]["title"]}
        images = article_images(game, pending) if pending else {}
        for url in seen:
            row = by_url[url]
            cached = prior.get(url, {}).get("thumbnail")
            row["thumbnail"] = thumbnail(images.get(url, cached)) or row["thumbnail"]
    for item in by_url.values():
        item["kind"] = classify(item["title"])
    return sorted(by_url.values(), key=lambda row: row["published"], reverse=True)[:300]


def collect(db, games, scheduled=False):
    errors = 0
    if db:
        db.query(TABLE)
    for game in games:
        try:
            old = list(db.query("SELECT items, checked_at FROM release_shelves WHERE game=?", game)) if db else []
            now = datetime.now(timezone.utc)
            reuse = (scheduled and bool(old) and
                     image_window(datetime.fromisoformat(old[0]["checked_at"])) == image_window(now))
            rows = index(game, json.loads(old[0]["items"]) if old else [], reuse_images=reuse)
            if db:
                db.query(UPSERT, game, encode(rows), now.isoformat())
            print(game, "articles", len(rows), "images", sum(bool(x["thumbnail"]) for x in rows),
                  "patches", sum(x["kind"] == "patch" for x in rows), flush=True)
        except Exception as exc:
            print(game, "index", type(exc).__name__, getattr(exc, "code", ""), file=sys.stderr)
            errors += 1
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--game", choices=GAMES)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--scheduled", action="store_true", help="Reuse images within a 12-hour window")
    args = parser.parse_args()
    failures = collect(Store(database()) if args.write else None, [args.game] if args.game else GAMES, args.scheduled)
    sys.exit(bool(failures))
