import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from build_site import build
from gazer import sync, youtube
from gazer.characters import characters

CHANNEL = dict(
    id="source",
    snippet={"title": "Example"},
    contentDetails={"relatedPlaylists": {"uploads": "uploads"}},
)


def item(vid, privacy="public"):
    return dict(
        id=vid,
        status={"privacyStatus": privacy},
        contentDetails={"duration": "PT1M3S"},
        snippet=dict(
            channelId="source",
            title="Example",
            publishedAt="2012-01-01T00:00:00Z",
            localized=dict(title="テスト", description="前半\n\n 後半  " + "例" * 120),
        ),
    )


class DB:
    def __init__(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.executescript(Path("schema.sql").read_text())

    def query(self, sql, *args):
        return [dict(r) for r in self.conn.execute(sql, args)]


class SyncTests(unittest.TestCase):
    def test_formats(self):
        v = youtube.video(item("a"), "example", {})
        self.assertEqual(v["title"], "テスト")
        self.assertEqual(v["description_preview"], "前半 後半 " + "例" * 94)
        self.assertEqual(v["duration"], 63)
        self.assertEqual(youtube.duration("P1DT2H3M4S"), 93784)
        self.assertIsNone(youtube.duration("P0D"))
        self.assertEqual(youtube.video(item("a"), "example", {"label": "short"})["type"], "short")
        self.assertEqual(
            youtube.video(dict(item("b"), liveStreamingDetails={"actualStartTime": "x"}), "example", {})[
                "type"
            ],
            "live",
        )

    def test_shorts_orientation_and_duration(self):
        example = item("example")
        example["player"] = {"embedWidth": "405", "embedHeight": "720"}
        example["snippet"]["publishedAt"] = "2024-10-14T12:00:00Z"
        self.assertTrue(youtube.likely_short(example, 60, "test"))
        self.assertFalse(youtube.likely_short(example, 61, "test"))
        example["snippet"]["publishedAt"] = "2024-10-15T12:00:00Z"
        self.assertTrue(youtube.likely_short(example, 180, "test"))
        self.assertFalse(youtube.likely_short(example, 181, "#shorts"))
        self.assertFalse(youtube.likely_short(example, None, "#shorts"))
        self.assertEqual(youtube.video(example, "example", {})["type"], "short")
        self.assertEqual(youtube.video(example, "example", {"label": "video"})["type"], "video")
        example["player"]["embedWidth"] = "720"
        self.assertTrue(youtube.likely_short(example, 63, "test"))
        example["player"]["embedHeight"] = "405"
        self.assertFalse(youtube.likely_short(example, 63, "#shorts"))
        del example["player"]
        self.assertTrue(youtube.likely_short(example, 63, "#Shorts"))
        self.assertFalse(youtube.likely_short(example, 63, "test"))

    @patch("gazer.youtube.api")
    def test_pages_and_absent_private_foreign(self, api):
        foreign = item("c")
        foreign["snippet"]["channelId"] = "other"
        api.side_effect = [
            {"items": [{"contentDetails": {"videoId": "a"}}], "nextPageToken": "more"},
            {"items": [{"contentDetails": {"videoId": "b"}}]},
            {"items": [item("a"), item("b", "private"), foreign, item("d", "unlisted")]},
        ]
        output = youtube.refresh("example", CHANNEL, {"c": {}, "d": {}, "gone": {}}, True)
        self.assertEqual([v["id"] for v in output], ["a"])
        self.assertIn("player", api.call_args.kwargs["part"].split(","))
        self.assertEqual(api.call_args.kwargs["maxWidth"], 720)
        self.assertEqual(api.call_args.kwargs["id"], "a,b,c,d,gone")

    @patch("gazer.youtube.api")
    def test_failed_request_does_not_remove(self, api):
        old = {"example": {"id": "example"}}
        api.side_effect = [{"items": []}, TimeoutError()]
        with self.assertRaises(TimeoutError):
            youtube.refresh("example", CHANNEL, old, True)
        self.assertIn("example", old)

    @patch("gazer.youtube.refresh")
    def test_publish_prune_expire_and_concurrent_edit(self, refresh):
        db = DB()
        row = dict(game="example", cid="source", catalog="{}", position=0)
        refresh.return_value = [youtube.video(item(str(i)), "example", {}) for i in range(101)]
        sync.publish(db, row, CHANNEL, 1, True)
        self.assertEqual(len(db.query("SELECT * FROM blocks")), 2)
        row = db.query("SELECT * FROM channels")[0]
        sync.publish(db, row, CHANNEL, 2, False)
        self.assertEqual(db.query("SELECT * FROM channels")[0], row)
        sync.publish(db, row, CHANNEL, 3, True)
        self.assertEqual(db.query("SELECT full_check FROM channels")[0]["full_check"], 3)
        refresh.return_value = []
        db.query("UPDATE channels SET revision='edited'")
        with self.assertRaises(RuntimeError):
            sync.publish(db, row, CHANNEL, 4, True)
        self.assertEqual(len(db.query("SELECT * FROM blocks")), 2)
        self.assertFalse(db.query("SELECT * FROM staging"))
        self.assertFalse(db.query("SELECT * FROM official_videos"))
        db.query("DELETE FROM channels")
        self.assertFalse(db.query("SELECT * FROM blocks"))

    def test_discovery_and_removal(self):
        tables = {}
        sync.prune("star-rail", tables, [dict(id="a", type="video", title="仮テスト キャラクターPV")])
        table = tables["characters"]
        self.assertIn("a", table["pvSources"])
        table["overrides"]["gone"] = ["仮テスト"]
        sync.prune("star-rail", tables, [])
        self.assertFalse(table["lists"] or table["overrides"] or table["pvSources"])

    def test_katakana_context(self):
        self.assertEqual(characters("star-rail", "パールビルド"), ["パール"])
        self.assertEqual(characters("star-rail", "爆速アタッカーアグライア"), ["アグライア"])
        self.assertEqual(characters("star-rail", "新キャラカフカビルドガイド"), ["カフカ"])
        self.assertEqual(characters("genshin", "アタッカーバーバラ"), ["バーバラ"])
        self.assertEqual(characters("star-rail", "オリエンタルパールタワー スペースオペラ"), [])
        self.assertEqual(characters("zenless-zone-zero", "イベント ハイライト"), [])

    def test_pages_contain_only_assets(self):
        with tempfile.TemporaryDirectory() as path:
            out = Path(path) / "public"
            build(out, "https://data-gazer-official.example.workers.dev")
            self.assertEqual(
                {f.suffix for f in out.rglob("*") if f.is_file()}, {".html", ".js", ".css", ".svg"}
            )
            for folder in ("official", "guides"):
                page = (out / "reel-shelf" / folder / "index.html").read_text()
                self.assertNotIn("WORKER_URL", page)
                self.assertIn(f'href="../{folder}/" aria-current="page"', page)
                self.assertNotIn('class="source"', page)
                self.assertEqual('カテゴリ別' in page, folder == "guides")
                self.assertEqual(page.count('aria-current="page"'), 1)
                self.assertIn('src="../editor.js?v=', page)
