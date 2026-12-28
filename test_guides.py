import json
import time
import unittest
from unittest.mock import patch

from gazer import guides
from test_sync import CHANNEL, DB, item


class GuidesTest(unittest.TestCase):
    def test_import_preserves_order_and_respects_later_deletions(self):
        db = DB()
        with patch.object(guides, "IMPORTS", {}):
            guides.initialize(db)
        ids = guides.IMPORTS["endfield"]
        existing = [ids[1], "custom"]
        db.query("UPDATE guide_games SET targets=? WHERE game='endfield'", json.dumps(existing))
        guides.initialize(db)
        sql = "SELECT targets,revision FROM guide_games WHERE game=?"
        self.assertEqual(json.loads(db.query(sql, "endfield")[0]["targets"]),
                         existing + [ids[0]] + ids[2:])
        self.assertEqual(json.loads(db.query(sql, "genshin")[0]["targets"]),
                         [guides.MAGURO, guides.SOMEN])
        db.query("UPDATE guide_games SET targets='[]' WHERE game='endfield'")
        before = db.query(sql, "endfield")
        guides.initialize(db)
        self.assertEqual(before, db.query(sql, "endfield"))
        self.assertEqual(json.loads(db.query(sql, "azur-promilia")[0]["targets"]),
                         ["@ALE-jl2mr", "@gameplayerzx_jp"])
        self.assertEqual(json.loads(db.query(sql, "silver-palace")[0]["targets"]),
                         ["@yomichi_games", "@sabchbch"])
        self.assertEqual(len(db.query("SELECT * FROM guide_imports")),
                         sum(map(len, guides.IMPORTS.values())))

    def test_category_upgrade_keeps_saved_lists(self):
        db = DB()
        guides.initialize(db)
        chars = {"lists": [["custom", "独自"]], "overrides": {"v": ["custom"]}}
        db.query("UPDATE guide_games SET catalog=? WHERE game='genshin'", json.dumps({"characters": chars}))
        guides.initialize(db)
        sql = "SELECT catalog FROM guide_games WHERE game='genshin'"
        catalog = json.loads(db.query(sql)[0]["catalog"])
        self.assertEqual(catalog["characters"]["overrides"], chars["overrides"])
        table = catalog["categories"]
        self.assertIn(["深境螺旋", "深境螺旋"], table["lists"])
        table["lists"][0][1] = None
        table["lists"].reverse()
        table["overrides"]["v"] = ["深境螺旋"]
        db.query("UPDATE guide_games SET catalog=? WHERE game='genshin'", json.dumps(catalog))
        guides.initialize(db)
        self.assertEqual(json.loads(db.query(sql)[0]["catalog"]), catalog)

    def test_titles(self):
        for game, title in [
            ("genshin", "【原神/スタレ】"),
            ("star-rail", "原神・スタレ"),
            ("star-rail", "Honkai: Star Rail"),
            ("zenless-zone-zero", "ゼンゼロ攻略"),
            ("endfield", "【エンフィ】"),
            ("nte", "#ＮＴＥ配信"),
            ("nexus-anima", "【ネクアニ】"),
            ("chaos-zero-nightmare", "カオゼロ"),
        ]:
            self.assertTrue(guides.matches(game, title))
        self.assertFalse(guides.matches("nte", "HUNTER"))
        self.assertFalse(guides.matches("star-rail", "崩壊：ネクサスアニマ"))

    @patch("gazer.youtube.api")
    def test_shared_source(self, api):
        db = DB()
        guides.initialize(db)
        db.query("UPDATE guide_games SET targets='[]'")
        db.query("""UPDATE guide_games SET targets='["source"]' WHERE game IN ('genshin','star-rail')""")
        guides.initialize(db)
        now = int(time.time())
        channel = dict(CHANNEL, status={"privacyStatus": "public"}, statistics={"videoCount": 3})

        def pages(titles):
            videos = [item(str(i)) for i in range(len(titles))]
            for video, title in zip(videos, titles):
                video["snippet"]["localized"]["title"] = title
            return [{"items": [channel]}, {"items": [{"contentDetails": {"videoId": v["id"]}}
                                                      for v in videos]}, {"items": videos}]

        api.side_effect = pages(["【原神・スタレ・ゼンゼロ】", "ゼンゼロ", "原神"])
        self.assertEqual(guides.collect(db, now), 0)
        self.assertEqual(api.call_count, 3)
        query = "SELECT game,video_id FROM guide_videos ORDER BY game,video_id"
        self.assertEqual(db.query(query), [{"game": "genshin", "video_id": "0"},
                                           {"game": "genshin", "video_id": "2"},
                                           {"game": "star-rail", "video_id": "0"}])
        self.assertFalse(db.query("SELECT * FROM official_videos"))
        db.query("UPDATE guide_games SET targets='[]' WHERE game='genshin'")
        self.assertEqual(db.query(query), [{"game": "star-rail", "video_id": "0"}])
        api.side_effect = pages(["原神", "スターレイル", "ゼンゼロ"])
        self.assertEqual(guides.collect(db, now+60), 0)
        self.assertEqual(db.query(query), [{"game": "star-rail", "video_id": "1"}])
        db.query("UPDATE guide_games SET targets='[]'")
        self.assertFalse(db.query("SELECT * FROM guide_sources"))

    @patch("gazer.youtube.api")
    @patch.object(guides, "IMPORTS", {})
    def test_handle_merge(self, api):
        db = DB()
        guides.initialize(db)
        db.query("UPDATE guide_games SET targets=? WHERE game='nte'", json.dumps(["@test","source"]))
        api.return_value = {"items": [CHANNEL]}
        mapping, failures = guides.resolve(db, db.query("SELECT * FROM guide_games"))
        self.assertEqual(failures, 0)
        self.assertEqual(mapping["source"], ["nte"])
        self.assertEqual(db.query("SELECT targets FROM guide_games WHERE game='nte'")[0]["targets"], '["source"]')

    @patch("gazer.youtube.api", side_effect=TimeoutError)
    @patch("builtins.print")
    @patch.object(guides, "IMPORTS", {})
    def test_lookup_failure_keeps_other_creators(self, log, api):
        db = DB()
        guides.initialize(db)
        db.query("UPDATE guide_games SET targets=? WHERE game='nte'", json.dumps(["@test","source"]))
        mapping, failures = guides.resolve(db, db.query("SELECT * FROM guide_games"))
        self.assertEqual(failures, 1)
        self.assertEqual(mapping["source"], ["nte"])
        self.assertEqual(len(mapping[guides.MAGURO]), 4)
