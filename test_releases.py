import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from build_site import build
from gazer import release_sources as src
from gazer import release_sync as sync
from gazer.releases import classify, thumbnail


class Sources(unittest.TestCase):
    @patch.object(src, "get")
    def test_hoyo_index_only(self, get):
        post = dict(game_id=6, post_id="21", subject="イベント跳躍", lang="ja-jp", created_at=1)
        row = dict(post=post, cover_list=[dict(url="https://example.org/image")])
        get.return_value = json.dumps(dict(data=dict(list=[row])))
        article, = src.articles("star-rail")
        self.assertEqual(article.thumbnail, "https://example.org/image")
        self.assertEqual(get.call_count, 1)
        post["lang"] = "en-us"
        get.return_value = json.dumps(dict(data=dict(list=[row])))
        with self.assertRaises(ValueError):
            list(src.articles("star-rail"))

    @patch.object(src, "get")
    def test_endfield(self, get):
        get.return_value = r'{\"cid\":\"0012\",\"tab\":\"notices\",\"sticky\":true,\"title\":\"「空」 バージョンアップデートについて\",\"author\":\"\",\"displayTime\":50,\"cover\":\"https://example.org/12.jpg\"}'
        article, = src.articles("endfield")
        self.assertTrue(article.url.endswith("/0012"))
        self.assertEqual(article.thumbnail, "https://example.org/12.jpg")

    @patch.object(src, "get")
    def test_atom_origin(self, get):
        feed = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>{}/12</id><published>2026-01-01</published><title>更新内容</title></entry></feed>'
        get.return_value = feed.format(src.AZUR)
        self.assertEqual(next(src.articles("azur-promilia")).title, "更新内容")
        get.return_value = feed.format("https://example.com")
        with self.assertRaises(ValueError):
            list(src.articles("azur-promilia"))

    def test_first_image(self):
        html = ('<img src="/logo"><div class="articleContent extra"><div>本文</div>'
                '<img src="/pixel" width="1"><img data-src="//cdn.example.org/first.jpg">'
                '<img src="/second"></div><img src="/footer">')
        self.assertEqual(src.first_image(html, src.NTE, "articleContent"),
                         "https://cdn.example.org/first.jpg")
        self.assertEqual(src.first_image('<div class="articleContent"></div><img src="/footer">',
                                         src.NTE, "articleContent"), "")

    @patch.object(src, "api")
    def test_azur_image(self, api):
        api.return_value = {"data": {"rows": [
            {"id": 8, "content": '<p><img src="/cover.png"></p><img src="/more.png">'},
            {"id": 9, "content": "unlisted"}]}}
        url = src.AZUR + "/8"
        self.assertEqual(src.article_images("azur-promilia", {url}),
                         {url: "https://azurpromilia.jp/cover.png"})

    @patch.object(sync, "articles")
    @patch.object(src, "get")
    def test_missing_image_and_detail_failure(self, get, articles):
        url = src.NTE + "/jp/article/news/test.html"
        articles.return_value = [src.Article(url, "イベント", "2026-01-01", src.NTE + "/share.jpg")]
        get.return_value = '<div class="articleContent"><img src="/first.jpg"></div>'
        first = sync.index("nte", [])
        self.assertEqual(first[0]["thumbnail"], src.NTE + "/first.jpg")
        get.side_effect = TimeoutError()
        self.assertEqual(sync.index("nte", first), first)
        get.side_effect = None
        get.return_value = '<div class="articleContent">本文のみ</div>'
        get.assert_called_once_with(url)
        self.assertEqual(sync.index("nte", [])[0]["thumbnail"], src.NTE + "/share.jpg")

    @patch.object(src, "get")
    def test_ananta_image_or_share(self, get):
        url = src.ANANTA + "activity/20261208/41401_1322251.html"
        listing = f'<a href="{url}" class="news-item"><div class="news-title">告知</div></a>'
        get.side_effect = [
            listing, '<img src="/nav"><article id="article"><img src="/first"><img src="/second"></article>',
            listing, '<article id="article">本文</article><img src="/footer">',
        ]
        first, = sync.index("ananta", [])
        self.assertEqual(first["thumbnail"], "https://www.anantagame.com/first")
        second, = sync.index("ananta", [])
        self.assertEqual(second["thumbnail"], src.ANANTA_SHARE)

    @patch.object(sync, "articles")
    @patch.object(sync, "article_images")
    @patch.object(sync, "classify", wraps=classify)
    def test_only_new_urls(self, classify_title, images, articles):
        a, b = src.AZUR + "/1", src.AZUR + "/2"
        articles.return_value = [src.Article(a, "イベント", "2026-01-01")]
        images.return_value = {a: "https://example.org/cover"}
        old = sync.index("azur-promilia", [])
        original = old[0].copy()
        images.reset_mock()
        classify_title.reset_mock()
        articles.return_value = [src.Article(a, "追記", "changed")]
        self.assertEqual(sync.index("azur-promilia", old), [original])
        images.assert_not_called()
        classify_title.assert_not_called()
        articles.return_value.append(src.Article(b, "新着", "2026-01-02"))
        rows = sync.index("azur-promilia", old)
        self.assertEqual(rows[1], original)
        images.assert_called_once_with("azur-promilia", {b})
        classify_title.assert_called_once_with("新着")

    @patch.object(sync, "articles")
    @patch.object(sync, "article_images")
    def test_dry_run_only_fetches_list(self, images, articles):
        articles.return_value = [src.Article(src.AZUR + "/8", "イベント", "2026-01-01")]
        self.assertEqual(sync.collect(None, ["azur-promilia"]), 0)
        images.assert_not_called()

    def test_stove(self):
        post = dict(channel_seq=11035, user_info=dict(grade_code="user"))
        self.assertFalse(src.official(post))
        post["user_info"]["grade_code"] = "official"
        self.assertTrue(src.official(post))
        self.assertEqual(thumbnail("//example.org/a"), "https://example.org/a")
        self.assertEqual(thumbnail("javascript:alert(1)"), "")

    def test_categories(self):
        for title, kind in [
            ("Ver.1.0「空」正式リリース", "patch"),
            ("Ver.1.0アップデート詳細", "patch"),
            ("Ver.1.0事前ダウンロード＆アップデートのお知らせ", "maintenance"),
            ("イベント跳躍・その1", "gacha"), ("イベント「風」開催", "event"),
            ("ショップ更新", "update"), ("不具合の修正について", "other"),
        ]:
            self.assertEqual(classify(title), kind)


class Local:
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row

    def query(self, sql, *params):
        return self.db.execute(sql, params)


class Storage(unittest.TestCase):
    @patch.object(sync, "articles")
    def test_archive(self, articles):
        db = Local()
        a = src.Article("https://example.com/1", "イベント", "2026-01-01T23:00:00Z")
        b = src.Article("https://example.com/2", "特別スカウト", "2026-01-04")
        articles.return_value = [a, a, b]
        self.assertEqual(sync.collect(db, ["genshin"]), 0)
        writes = db.db.total_changes
        articles.return_value = [src.Article(a.url, "追記", a.published)]
        self.assertEqual(sync.collect(db, ["genshin"]), 0)
        self.assertEqual(writes, db.db.total_changes)
        articles.side_effect = [TimeoutError(), [a]]
        self.assertEqual(sync.collect(db, ["genshin", "star-rail"]), 1)
        rows = list(db.query("SELECT items FROM release_shelves ORDER BY game"))
        self.assertEqual(len(rows), 2)
        one, two = json.loads(rows[0]["items"])
        self.assertEqual((one["kind"], two["title"]), ("gacha", "イベント"))
        self.assertTrue(two["published"].startswith("2026-01-02"))
        self.assertEqual(set(two), {"title", "url", "published", "thumbnail", "kind"})

    @patch.object(sync, "LIMIT", 1)
    @patch.object(sync, "articles")
    @patch.object(sync, "article_images", return_value={})
    def test_retired_url_stays_retired(self, images, articles):
        db = Local()
        a = src.Article(src.AZUR + "/1", "旧", "2026-01-01")
        b = src.Article(src.AZUR + "/2", "新", "2026-01-02")
        for article in [a, b]:
            articles.return_value = [article]
            self.assertEqual(sync.collect(db, ["azur-promilia"]), 0)
        images.reset_mock()
        writes = db.db.total_changes
        articles.return_value = [src.Article(a.url, "再掲", "2026-02-01")]
        self.assertEqual(sync.collect(db, ["azur-promilia"]), 0)
        self.assertEqual(writes, db.db.total_changes)
        images.assert_not_called()

    def test_pages(self):
        with tempfile.TemporaryDirectory() as path:
            out = Path(path) / "site"
            build(out, "https://data-gazer-official.example.workers.dev")
            shelf = out / "release-shelf"
            latest = (out / "latest/index.html").read_text()
            self.assertIn("location.replace('./latest/'", (out / "index.html").read_text())
            self.assertIn("location.replace('./official/'", (out / "reel-shelf/index.html").read_text())
            self.assertIn("location.replace('./all/'", (shelf / "index.html").read_text())
            self.assertIn("https://data-gazer-official.example.workers.dev/latest.json", latest)
            self.assertIn('href="../reel-shelf/"', latest)
            self.assertIn('href="../release-shelf/"', latest)
            for source in ["release-shelf/all", "reel-shelf/official", "reel-shelf/guides"]:
                self.assertIn('href="../../latest/"', (out / source / "index.html").read_text())
            for notice in [shelf / "privacy.html", out / "privacy.html", out / "latest/privacy.html"]:
                content = notice.read_text()
                self.assertLess(content.index('id="back"'), content.index('back.href ='))
                self.assertLess(content.index('back.href ='), content.index('<h1>'))
            self.assertIn("Release Shelf に戻る", (shelf / "privacy.html").read_text())
            self.assertIn("kind=patch", (shelf / "updates/index.html").read_text())
            self.assertFalse((shelf / "schedule.js").exists())
            self.assertIn("../versions/", (shelf / "schedule/index.html").read_text())
            for folder in ("all", "media", "versions"):
                html = (out / "release-shelf" / folder / "index.html").read_text()
                self.assertIn("/media.json" if folder == "media" else "/releases.json", html)
                self.assertIn("theme.js", html)
                self.assertIn("メディア記事", html)
                self.assertNotIn("../x/", html)
                self.assertEqual(html.count('href="https://x.com/'), 13 if folder == "all" else 0)
                self.assertNotIn("twitter.com", html)
                self.assertNotIn(chr(0x2197), html)
                self.assertIn('href="../privacy.html"', html)
                self.assertIn('バージョン情報', html)
                self.assertNotIn('href="../updates/"', html)
                self.assertNotIn("WORKER_URL", html)
                self.assertNotIn("editor.js", html)
                self.assertIn(f'href="../{folder}/" aria-current="page"', html)
                self.assertIn('href="../../reel-shelf/"', html)
