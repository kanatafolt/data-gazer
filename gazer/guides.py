"""One uploads scan per creator. Only registered, title-matched pairs reach D1."""
import json
import os
import re
import secrets

from shared.games import GAMES

from . import youtube
from .catalog import defaults
from .categories import category_rules
from .characters import characters, normalize
from .cloud import encode

MAGURO = "UCjJmYy279ehSYSwR1A3fXtA"
BOBBY = "UCG60LkIPyPD6_GWeH6GSirg"
SEEDS = {
    "genshin": [MAGURO],
    "star-rail": [MAGURO, BOBBY, "UCleaRq03OPRRrS01i_4oZpg"],
    "zenless-zone-zero": [MAGURO, "UCs-L6Mv85AytGgaNmANTDuQ"],
    "endfield": [MAGURO, "UCMUcG_zjDV565H5BIqpi0wg"],
    "nexus-anima": [BOBBY],
    "nte": ["UC5EaGW4KDQ0JpEFdOeABDgA"],
    "chaos-zero-nightmare": ["UCTzl8DFmaZYcS6upLtIv7-g"],
}
SOMEN = "UC-z9BHSVtBEOJPkGBIfEPSA"
IMPORTS = {
    "silver-palace": ["@yomichi_games", "@sabchbch"],  # ヨミチ、サブチぴょんぴょん
    "azur-promilia": ["@ALE-jl2mr", "@gameplayerzx_jp"],
    "genshin": [SOMEN],
    "zenless-zone-zero": ["UC0TOVRqRVGARXitK8GNqv7A"],  # うおうおちゃんねる
    "endfield": [
        SOMEN,
        "UCXdbEt4ozNLapUeuewmvDMA",  # oyuki
        "UCsU03-l3ZqZVWkxXNYyHa6g",  # しょ同盟
        "UCI8viFiYFS12IH2Yodxm0XA",  # ゲームのサイハテ
        "UC9WMsQHOevJPa7tAIRAri7g",  # 草の人
    ],
}
ALIASES = {
    "genshin": "原神|genshin",
    "star-rail": "スターレイル|スターレール|スタレ|star rail|hsr",
    "zenless-zone-zero": "ゼンレスゾーンゼロ|ゼンゼロ|ゼンレス|zenless zone zero|zzz",
    "endfield": "エンドフィールド|エンフィ|endfield",
    "nte": "異環|neverness to everness|nte",
    "azur-promilia": "アズールプロミリア|アズプロ|azur promilia",
    "silver-palace": "白銀の城|silver palace",
    "petit-planet": "プチプラネット|プチプラネ|petit planet",
    "chaos-zero-nightmare": "カオスゼロナイトメア|カオゼロ|chaos zero nightmare|czn",
    "nexus-anima": "ネクサスアニマ|ネクアニ|ネクサス・アニマ|nexus anima|hna",
    "ananta": "無限大ananta|ananta",
    "astra-oratio": "アストラエ・オラティオ|アストラエオラティオ|アスオラ|astra oratio",
    "fareidolia": "ファレイドリア|fareidolia",
}


def matches(game, title):
    title = normalize(title)
    for term in ALIASES.get(game, GAMES[game]).split("|"):
        if term.isascii():
            if re.search(r"(?<![a-z0-9])" + term.replace(" ", r"[\s:・-]*") + r"(?![a-z0-9])", title):
                return True
        elif normalize(term) in title:
            return True
    return False


def initialize(db):
    saved = {r["game"]: r for r in db.query("SELECT game,catalog,revision FROM guide_games")}
    for pos, (game, name) in enumerate(GAMES.items()):
        rules = {"characters": defaults(game, "characters"), "categories": category_rules(game)}
        previous = saved.get(game)
        catalog = json.loads(previous["catalog"]) if previous else {}
        # Extend existing lists without undoing edits, manual assignments or deleted rows.
        for kind, definitions in rules.items():
            if kind == "characters" and kind in catalog:
                continue
            table = catalog.setdefault(kind, {"lists": [], "overrides": {}})
            known = dict(table["lists"])
            for key in definitions:
                if key not in known and key not in known.values():
                    table["lists"].append([key, key])
            if kind == "categories" and "その他" not in known:
                table["lists"].append(["その他", "その他"])
        db.query(
            """INSERT INTO guide_games VALUES(?,?,?,?,?,?,lower(hex(randomblob(8))))
            ON CONFLICT(game) DO UPDATE SET name=excluded.name,position=excluded.position,
            rules=excluded.rules,catalog=excluded.catalog,revision=excluded.revision
            WHERE revision=? AND (name<>excluded.name OR position<>excluded.position
              OR rules<>excluded.rules OR catalog<>excluded.catalog)""",
            game, pos, name, encode(SEEDS.get(game, [])), encode(rules), encode(catalog),
            previous["revision"] if previous else "",
        )

    pairs = [[game, cid] for game, ids in IMPORTS.items() for cid in ids]
    db.query(
        """INSERT OR IGNORE INTO guide_imports(game,cid)
        SELECT value->>0,value->>1 FROM json_each(?) ORDER BY key""",
        encode(pairs),
    )


def resolve(db, games):
    aliases = {}
    failures = 0
    for row in games:
        targets = json.loads(row["targets"])
        for target in targets:
            if target.startswith("@") and target not in aliases:
                try:
                    items = youtube.api("channels", part="id", forHandle=target)["items"]
                except Exception as exc:
                    failures += 1
                    print("::error::Guide handle lookup", row["game"], type(exc).__name__)
                    aliases[target] = target
                    continue
                aliases[target] = items[0]["id"] if items else target
                if not items:
                    print("::warning::Unresolved guide handle for", row["game"])
        ids = list(dict.fromkeys(aliases.get(t, t) for t in targets))
        if ids != targets:
            if not db.query("""UPDATE guide_games SET targets=?,revision=lower(hex(randomblob(8)))
                WHERE game=? AND revision=? RETURNING game""", encode(ids), row["game"], row["revision"]):
                raise RuntimeError("Concurrent guide edit")
        row["ids"] = ids
    mapping = {}
    for row in games:
        for cid in row["ids"]:
            if not cid.startswith("@"):
                mapping.setdefault(cid, []).append(row["game"])
    return mapping, failures


def publish(db, cid, games, row, now, reserved=0):
    items = youtube.api("channels", part="snippet,contentDetails,status,statistics", id=cid, hl="ja")["items"]
    if not items or items[0]["status"]["privacyStatus"] != "public":
        db.query("DELETE FROM guide_sources WHERE cid=?", cid)
        print("::warning::Unavailable guide channel", cid)
        return
    channel = items[0]
    if channel["id"] != cid:
        raise ValueError("Mismatched guide channel")
    previous = json.loads(row["meta"]) if row else {}
    full = (not row or previous.get("games") != games or now-row["full_check"] >= 86400
            or os.getenv("FULL") == "true")
    pages = (int(channel["statistics"]["videoCount"]) + 49) // 50
    if full and youtube.calls + 2*pages + reserved > youtube.limit:
        print("::warning::Deferring full guide scan", cid)
        if not row:
            return
        full = False
        games = [g for g in games if g in previous["games"]]
    old = {game: {} for game in games}
    for block in db.query("SELECT game,payload FROM guide_blocks WHERE cid=?", cid):
        if block["game"] in old:
            old[block["game"]].update((v["id"], v) for v in json.loads(block["payload"]))
    existing = {k: v for videos in old.values() for k, v in videos.items()}
    head = []
    videos = youtube.refresh("", channel, existing, full, previous.get("head", []), head)
    meta = dict(name=channel["snippet"]["title"], handle=channel["snippet"].get("customUrl"),
                games=games, head=head)
    grouped = {g: {} for g in games}
    for v in videos:
        for game in games:
            if matches(game, v["title"]):
                grouped[game][v["id"]] = dict(v, cid=cid, characters=characters(game, v["title"]))
    print("guide", cid, {g: len(v) for g, v in grouped.items()}, "full" if full else "recent", flush=True)
    if row and grouped == old and meta == previous:
        if full:
            db.query("UPDATE guide_sources SET full_check=? WHERE cid=? AND revision=?", now,cid,row["revision"])
        return
    revision = secrets.token_hex(8)
    blocks = []
    for game, group in grouped.items():
        for kind in ("feed", "short", "live"):
            subset = [v for v in group.values() if youtube.block_kind(v) == kind]
            for i in range(0, len(subset), 100):
                blocks.append([game+":"+kind, i, subset[i:i+100]])
    youtube.stage(db, revision, blocks)
    if not row:
        db.query("INSERT OR IGNORE INTO guide_sources VALUES(?,'{}',0,'')", cid)
    updated = db.query("""UPDATE guide_sources SET meta=?,full_check=?,revision=?
        WHERE cid=? AND revision=? AND cid IN (SELECT j.value FROM guide_games g,json_each(g.targets) j)
        RETURNING cid""", encode(meta), now if full else row["full_check"], revision, cid,
        row["revision"] if row else "")
    if not updated:
        db.query("DELETE FROM staging WHERE revision=?", revision)
        raise RuntimeError("Concurrent guide edit")


def collect(db, now):
    db.query("DELETE FROM guide_sources WHERE full_check<=unixepoch()-20*86400")
    games = db.query("SELECT * FROM guide_games ORDER BY position")
    mapping, failures = resolve(db, games)
    rows = {r["cid"]: r for r in db.query("SELECT * FROM guide_sources")}
    # Bootstrap and explicit rebuilds may include every channel on the same run.
    if not rows or os.getenv("FULL") == "true":
        youtube.limit = 800
    ordered = sorted(mapping, key=lambda k: rows.get(k, {}).get("full_check", 0))
    for index, cid in enumerate(ordered):
        try:
            # Leave room for the normal channel, playlist and video requests of later creators.
            publish(db, cid, mapping[cid], rows.get(cid), now, 3 * (len(ordered) - index - 1))
        except Exception as exc:
            failures += 1
            print("::error::guide", cid, type(exc).__name__, getattr(exc, "code", ""), flush=True)
    return failures
