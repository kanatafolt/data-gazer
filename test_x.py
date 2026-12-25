from datetime import datetime, timezone
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from gazer import x_sync as x
from shared.games import GAMES
from test_releases import Local


class OfficialX(TestCase):
    def test_sources_and_selection(self):
        self.assertEqual(set(x.AUTHORS.values()), set(GAMES))
        self.assertLessEqual(len(x.QUERY), 512)
        for text, expected in [('実装記念イラスト', 'art'), ('誕生日おめでとう！', 'art'),
                               ('Ｖｅｒ．4.1 予告番組', 'program'),
                               ('イベント跳躍', 'gacha'), ('新キャラクター紹介', 'character'),
                               ('アップデートメンテナンス', 'maintenance'), ('イベント開催期間', 'event'),
                               ('リポストでグッズが当たるイベント', None),
                               ('イラストコンテスト', None), ('おはようございます', None)]:
            self.assertEqual(x.classify(text, True), expected)
        self.assertIsNone(x.classify('誕生日', False))

    @patch.object(x, 'search')
    def test_minimal_storage_and_cursor(self, search):
        db = Local()
        db.db.executescript(Path('schema.sql').read_text())
        now = datetime.now(timezone.utc)
        item = dict(id='2135933488113107282', author_id='1', text='描き下ろしイラスト',
                    attachments=dict(media_keys=['media']))
        other = dict(item, id='2136040438624575768', text='また明日')
        search.return_value = dict(data=[item, other], meta=dict(result_count=2),
                                   includes=dict(users=[dict(id='1', username='GENSHIN_7')],
                                                 media=[dict(media_key='media', type='photo')]))
        self.assertEqual(x.collect(db, now), (2, 1))
        x.collect(db, now)
        search.assert_called_with(other['id'], now)
        self.assertEqual([tuple(r) for r in db.query('SELECT * FROM x_posts')],
                         [(item['id'], 'genshin', 'art')])
        search.return_value = dict(errors=[{}])
        with self.assertRaises(ValueError):
            x.collect(db, now)
        self.assertEqual(db.query('SELECT last_id FROM x_cursor').fetchone()[0], other['id'])

    def test_discovery_only_accepts_verified_author_and_does_not_rescan(self):
        from gazer import x_discovery as d
        db = Local()
        db.db.executescript(Path('schema.sql').read_text())
        page = 'https://automaton-media.com/articles/newsjp/123/'
        pid = '2135224561805193649'
        link = 'https://x.com/Genshin_7/status/' + pid
        rss = '<rss><item><title>原神</title><link>' + page + '</link></item></rss>'

        def get(url):
            if url == page:
                return link + ' https://x.com/fan/status/2135224561805193648'
            if url.startswith('https://publish.twitter.com'):
                return x.json.dumps(dict(author_url='https://x.com/Genshin_7', url=link, html='<p>キャラクター紹介</p>'))
            return rss

        with patch.object(d, 'get', side_effect=get) as fetch, patch.object(Path,'read_text',return_value='[]'):
            self.assertFalse(d.discover(db))
            self.assertEqual([tuple(r) for r in db.query('SELECT * FROM x_posts')], [(pid,'genshin','character')])
            fetch.reset_mock()
            d.discover(db)
            self.assertEqual(fetch.call_count, len(d.FEEDS))
            self.assertIsNone(d.verify('star-rail',pid))
