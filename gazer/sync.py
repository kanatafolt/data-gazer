"""Install only complete channel snapshots. Failures never renew full_check."""

import json
import os
import secrets
import time

from shared.games import GAMES

from . import youtube
from .catalog import complete_catalog
from .cloud import Store, cf, database, encode
from .discover import discover, pv_name

DAY = 86400


def prune(game, tables, videos):
    by_id = {v["id"]: v for v in videos}
    for table in tables.values():
        table["overrides"] = {k: v for k, v in table["overrides"].items() if k in by_id}
    chars = tables.setdefault("characters", {"lists": [], "overrides": {}})
    sources = chars.get("pvSources", {})
    for vid, name in list(sources.items()):
        if vid in by_id and pv_name(game, by_id[vid]["title"]) == name:
            continue
        del sources[vid]
        # Keep a manually renamed/edited or manually assigned list.
        if (
            [name, name] in chars["lists"]
            and chars.get("conditions", {}).get(name) == {"terms": [name]}
            and not any(name in keys for keys in chars["overrides"].values())
        ):
            chars["lists"].remove([name, name])
            del chars["conditions"][name]
    discover(
        game, (dict(video_id=v["id"], video_type=v["type"], title=v["title"]) for v in videos), chars
    )


def publish(db, row, channel, now, full):
    game = row["game"]
    old = {}
    if row.get("revision"):
        for block in db.query("SELECT payload FROM blocks WHERE game=?", game):
            old.update((v["id"], v) for v in json.loads(block["payload"]))
    videos = youtube.refresh(game, channel, old, full)
    snippet = channel["snippet"]
    meta = dict(
        handle=snippet.get("customUrl", channel["id"]),
        channelId=channel["id"],
        name=GAMES.get(game, snippet["title"]),
        title=snippet["title"],
        icon=youtube.thumbnail(snippet),
    )
    # Classifiers are keyed by game, independent of mutable YouTube handles.
    feed = dict(handle=game, videos=videos)
    tables = json.loads(row["catalog"])
    prune(game, tables, videos)
    complete_catalog([feed], {game: tables})
    meta["rules"] = feed["rules"]
    if (
        row.get("revision")
        and old == {v["id"]: v for v in videos}
        and meta == json.loads(row["meta"])
        and tables == json.loads(row["catalog"])
    ):
        if full:
            db.query(
                "UPDATE channels SET full_check=? WHERE game=? AND revision=?",
                now,
                game,
                row["revision"],
            )
        print(game, len(videos), "verified" if full else "unchanged", flush=True)
        return
    revision = secrets.token_hex(8)
    blocks = []
    for kind in ("feed", "short", "live"):
        items = [v for v in videos if (v["type"] if v["type"] in ("live", "short") else "feed") == kind]
        for part in range(0, len(items), 100):
            blocks.append([kind, part, items[part : part + 100]])
    for i in range(0, len(blocks), 6):
        db.query(
            """INSERT OR REPLACE INTO staging(revision,kind,part,payload)
            SELECT ?,value->>0,value->>1,value->2 FROM json_each(?)""",
            revision,
            encode(blocks[i : i + 6]),
        )
    args = (encode(meta), encode(tables), now, now if full else row["full_check"], revision)
    if row.get("revision"):
        updated = db.query(
            """UPDATE channels SET meta=?,catalog=?,checked=?,full_check=?,revision=?
                           WHERE game=? AND revision=? RETURNING game""",
            *args,
            game,
            row["revision"],
        )
        if not updated:
            db.query("DELETE FROM staging WHERE revision=?", revision)
            raise RuntimeError("Concurrent edit")
    else:
        db.query(
            """INSERT INTO channels(meta,catalog,checked,full_check,revision,game,cid,position)
                    VALUES(?,?,?,?,?,?,?,?)""",
            *args,
            game,
            row["cid"],
            row["position"],
        )
    print(game, len(videos), "full" if full else "recent", flush=True)


def main():
    uuid = database()
    db = Store(uuid)
    now = int(time.time())
    db.query("DELETE FROM staging WHERE created<=unixepoch()-3600")
    db.query("DELETE FROM channels WHERE full_check<=unixepoch()-20*86400")
    db.query("DELETE FROM pending WHERE created<=unixepoch()-7*86400")
    rows = db.query(
        "SELECT game,cid,position,revision,full_check,catalog,meta FROM channels ORDER BY position"
    )
    rows.extend(db.query("SELECT game,target,position,'{}' AS catalog,0 AS full_check FROM pending"))
    if not rows:
        raise RuntimeError("No active channels. Check expiry and pending registrations.")
    failed = 0
    for row in rows:
        try:
            target = row.get("target") or row["cid"]
            selector = {"forHandle": target} if target.startswith("@") else {"id": target}
            items = youtube.api("channels", part="snippet,contentDetails,status", hl="ja", **selector)[
                "items"
            ]
            if not items or items[0]["status"]["privacyStatus"] != "public":
                if "target" in row:
                    db.query("DELETE FROM pending WHERE game=?", row["game"])
                    failed += 1
                else:
                    db.query("DELETE FROM channels WHERE game=?", row["game"])
                print(row["game"], "unavailable")
                continue
            if "target" in row:
                row["cid"] = items[0]["id"]
            if items[0]["id"] != row["cid"]:
                raise ValueError("Mismatched channel")
            full = now - row["full_check"] >= DAY or os.getenv("FULL") == "true"
            publish(db, row, items[0], now, full)
            if "target" in row:
                db.query("DELETE FROM pending WHERE game=?", row["game"])
        except Exception as exc:
            failed += 1
            print("::error::", row["game"], type(exc).__name__, getattr(exc, "code", ""), flush=True)
    print("YouTube requests", youtube.calls)
    size = cf("/d1/database/" + uuid).get("file_size")
    if size:
        print(f"D1 storage {size / 1_000_000:.2f} MB")
        if size >= 400_000_000:
            print("::warning::D1 is approaching the Free database size limit")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
