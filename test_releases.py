import json
import sqlite3
import unittest
from unittest.mock import patch

from gazer import release_sources as src
from gazer import release_sync as sync
from gazer.releases import classify, extract, lines, parse, period


class Sources(unittest.TestCase):
    @patch.object(src, "get")
    def test_hoyo_full_and_language(self, get):
        post = dict(game_id=6, post_id="21", subject="イベント跳躍", lang="ja-jp",
                    created_at=1, content="ja-jp", structured_content=json.dumps([
                        {"insert": "イベント期間\n"}, {"insert": {"image": "url"}},
                        {"insert": "Ver.1.0期間中"}]))
        get.return_value = json.dumps(dict(data=dict(list=[dict(post=post)], post=dict(post=post))))
        article, = src.articles("star-rail")
        self.assertEqual(lines(src.detail("star-rail", article)), ["イベント期間", "Ver.1.0期間中"])
        self.assertIn("getPostFull?post_id=21", get.call_args.args[0])
        post["lang"] = "en-us"
        get.return_value = json.dumps(dict(data=dict(list=[dict(post=post)])))
        with self.assertRaises(ValueError):
            list(src.articles("star-rail"))

    @patch.object(src, "get")
    def test_endfield(self, get):
        get.return_value = r'{\"cid\":\"0012\",\"tab\":\"notices\",\"sticky\":true,\"title\":\"「空」 バージョンアップデートについて\",\"author\":\"\",\"displayTime\":50}'
        article, = src.articles("endfield")
        self.assertTrue(article.url.endswith("/0012"))
        get.return_value = '<div class="NoticeDetail_content__abc"><p>1. 特別スカウト「星」</p><p>· 開催期間：開始後～終了前</p></div>'
        result = parse("endfield", article, "patch")
        self.assertEqual(result["version"], "空")
        self.assertEqual(result["contents"][0]["category"], "ガチャ")

    @patch.object(src, "get")
    def test_atom_origin(self, get):
        feed = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>{}/12</id><published>2026-01-01</published><title>更新内容</title></entry></feed>'
        get.return_value = feed.format(src.AZUR)
        self.assertEqual(next(src.articles("azur-promilia")).title, "更新内容")
        get.return_value = feed.format("https://example.com")
        with self.assertRaises(ValueError):
            list(src.articles("azur-promilia"))

    def test_stove(self):
        post = dict(channel_seq=11035, user_info=dict(grade_code="user"))
        self.assertFalse(src.official(post))
        post["user_info"]["grade_code"] = "official"
        self.assertTrue(src.official(post))


class Extraction(unittest.TestCase):
    def test_windows(self):
        self.assertEqual(period("Ver.1.1アップデート後 ～ 2027/1/2 04:59（JST）")["end"],
                         "2027-01-02T04:59:00+09:00")
        for raw in ["11月3日 11:00 ～ 12月2日 10:00 (JST)",
                    "2026/2/30 10:00 - 2026/3/1 24:59 JST",
                    "2026/2/1 10:00 ～ 2026/2/10 10:00 (サーバー時間)"]:
            window = period(raw)
            self.assertEqual((window["raw"], window["start"], window["end"]), (raw, None, None))
        mixed = period("2026/1/1 04:00 (サーバー時間) - 2026/1/2 04:59 (JST)")
        self.assertIsNone(mixed["start"])
        self.assertEqual(mixed["end"], "2026-01-02T04:59:00+09:00")

    def test_sections(self):
        body = lines("<p>■ メンテナンス日時</p>2026/1/2 08:00~2026/1/2 12:00 JST<br>"
                     "■ 宝箱<br>箱を探す。<br>イベント期間：Ver.1.0期間中<br>"
                     "● 限定Sランクキャラ「風」<br>開放期間:1月5日開始後 - 2月1日<br>"
                     "イベント説明:再登場<br><script>イベント期間：不正</script>")
        first, second = extract("Ver.1.0正式リリース", "patch", body)
        self.assertEqual(first["name"], "宝箱")
        self.assertEqual(first["overview"], "箱を探す。")
        self.assertEqual(second["overview"], "再登場")
        self.assertTrue(second["needs_review"])
        self.assertIsNone(classify("Ver.1.0事前ダウンロード＆アップデートのお知らせ"))
        self.assertEqual(classify("Ver.1.0「空」正式リリース"), "patch")

    def test_event_without_period(self):
        item, = extract("イベント「幽境の激戦」", "event", ["画像参照"])
        self.assertTrue(item["needs_review"])
        self.assertEqual(item["series"], "幽境の激戦")


class Local:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")

    def query(self, sql, *params):
        return self.db.execute(sql, params)


class Storage(unittest.TestCase):
    @patch.object(sync, "articles")
    @patch("gazer.releases.detail")
    def test_archive(self, detail, articles):
        db = Local()
        a = src.Article("https://example.com/1", "Ver.2.1イベント", "2026-01-01")
        articles.return_value = [a, a]
        detail.return_value = "【開催期間】<br>2026/1/1 10:00 ～ 2026/1/3 11:00 JST"
        for _ in range(2):
            self.assertEqual(sync.collect(db, ["genshin"]), 0)
        self.assertEqual(db.db.total_changes, 1)
        detail.return_value = detail.return_value.replace("1/3", "1/4")
        sync.collect(db, ["genshin"])
        detail.side_effect = [TimeoutError(), "イベント期間：Ver.1.1期間中"]
        self.assertEqual(sync.collect(db, ["genshin", "star-rail"]), 1)
        rows = db.query("SELECT game,version,ends_at FROM release_contents ORDER BY game").fetchall()
        self.assertEqual(rows, [("genshin", "2.1", "2026-01-04T11:00:00+09:00"),
                                ("star-rail", "2.1", None)])
