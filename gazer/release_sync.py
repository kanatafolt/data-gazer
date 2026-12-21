"""Archive article snapshots independently of YouTube retention and Pages."""

import argparse
import sys

from shared.games import GAMES
from .cloud import Store, database, encode
from .release_sources import articles
from .releases import classify, parse

TABLE = """
CREATE TABLE IF NOT EXISTS release_articles (
  game TEXT NOT NULL,
  url TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(game, url)
)
"""
VIEW = """
CREATE VIEW IF NOT EXISTS release_contents AS
SELECT game, url, json_extract(payload,'$.version') AS version,
       json_extract(payload,'$.published') AS published,
       json_extract(item.value,'$.name') AS name,
       json_extract(item.value,'$.category') AS category,
       json_extract(item.value,'$.series') AS series,
       json_extract(item.value,'$.overview') AS overview,
       json_extract(item.value,'$.period.raw') AS period,
       json_extract(item.value,'$.period.start') AS starts_at,
       json_extract(item.value,'$.period.end') AS ends_at,
       json_extract(item.value,'$.needs_review') AS needs_review
FROM release_articles, json_each(payload,'$.contents') AS item
"""
UPSERT = """
INSERT INTO release_articles(game,url,payload) VALUES (?,?,?)
ON CONFLICT(game,url) DO UPDATE SET payload=excluded.payload, changed_at=CURRENT_TIMESTAMP
WHERE release_articles.payload <> excluded.payload
"""


def collect(db, games):
    errors = 0
    if db:
        db.query(TABLE)
        db.query(VIEW)
    for game in games:
        seen = set()
        saved = count = review = 0
        try:
            for article in articles(game):
                if article.url in seen:
                    continue
                seen.add(article.url)
                kind = classify(article.title)
                if not kind:
                    continue
                try:
                    result = parse(game, article, kind)
                    if db:
                        db.query(UPSERT, game, article.url, encode(result))
                    saved += 1
                    count += len(result["contents"])
                    review += result["needs_review"]
                except Exception as exc:
                    print(game, article.url, type(exc).__name__, file=sys.stderr)
                    errors += 1
            if not seen and game not in ("fareidolia", "chaos-zero-nightmare"):
                raise ValueError("no source entries")
        except Exception as exc:
            print(game, "index", type(exc).__name__, file=sys.stderr)
            errors += 1
        print(game, "index", len(seen), "articles", saved, "contents", count,
              "review", review, flush=True)
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--game", choices=GAMES)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    failures = collect(Store(database()) if args.write else None, [args.game] if args.game else GAMES)
    sys.exit(bool(failures))
