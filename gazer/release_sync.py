"""Index new official URLs once, preserving each first snapshot."""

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


LIMIT = 300
RETIRED = """
CREATE TABLE IF NOT EXISTS release_retired (
  game TEXT NOT NULL,
  url TEXT NOT NULL,
  PRIMARY KEY(game,url)
)
"""


def index(game, previous, db=None):
    known = {row["url"] for row in previous}
    pending = {}
    found = False
    for article in articles(game):
        found = True
        if article.url not in known:
            pending.setdefault(article.url, article)
    if not found and game not in ("fareidolia", "chaos-zero-nightmare"):
        raise ValueError("empty index")

    if db and pending and len(previous) >= LIMIT:
        for row in db.query(
            "SELECT url FROM release_retired WHERE game=? AND url IN (SELECT value FROM json_each(?))",
            game, encode(list(pending))
        ):
            pending.pop(row["url"], None)
    if not pending:
        return previous

    rows = previous.copy()
    for article in pending.values():
        published = datetime.fromisoformat(article.published)
        if published.tzinfo:
            published = published.astimezone(JST)
        title = article.title.strip()
        if not title or not article.url.startswith("https://"):
            raise ValueError("invalid headline")
        rows.append(dict(url=article.url, title=title, published=published.isoformat(),
                         thumbnail=thumbnail(article.thumbnail)))

    rows.sort(key=lambda row: row["published"], reverse=True)
    kept = rows[:LIMIT]
    new = {row["url"]: row for row in kept if row["url"] in pending}
    images = article_images(game, new.keys()) if new and game in ("nte", "azur-promilia", "ananta") else {}
    for url, row in new.items():
        row["kind"] = classify(row["title"])
        row["thumbnail"] = thumbnail(images.get(url)) or row["thumbnail"]

    if db and len(rows) > LIMIT:
        # Record evictions first. A failed shelf write leaves the old shelf intact.
        db.query("INSERT OR IGNORE INTO release_retired(game,url) SELECT ?,value FROM json_each(?)",
                 game, encode([row["url"] for row in rows[LIMIT:]]))
    return kept if new else previous


def collect(db, games):
    errors = 0
    if db:
        db.query(TABLE)
        db.query(RETIRED)
    for game in games:
        try:
            if not db:
                count = len({article.url for article in articles(game)})
                if not count and game not in ("fareidolia", "chaos-zero-nightmare"):
                    raise ValueError("empty index")
                print(game, "listed", count, flush=True)
                continue
            old = list(db.query("SELECT items FROM release_shelves WHERE game=?", game))
            previous = json.loads(old[0]["items"]) if old else []
            rows = index(game, previous, db)
            known = {r["url"] for r in previous}
            added = sum(r["url"] not in known for r in rows)
            if added or not old:
                db.query(UPSERT, game, encode(rows), datetime.now(timezone.utc).isoformat())
            print(game, "articles", len(rows), "added", added, flush=True)
        except Exception as exc:
            print(game, "index", type(exc).__name__, getattr(exc, "code", ""), file=sys.stderr)
            errors += 1
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--game", choices=GAMES)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    failures = collect(Store(database()) if args.write else None, [args.game] if args.game else GAMES)
    sys.exit(bool(failures))
