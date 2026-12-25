import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from gazer import media_sync as m
from test_releases import Local


class Media(TestCase):
    def test_titles(self):
        for game, name in m.GAMES.items():
            self.assertEqual(m.matches(name), [game])
        self.assertEqual(m.matches('『スタレ』『ゼンゼロ』と崩壊スターレイルのコラボ'),
                         ['star-rail', 'zenless-zone-zero'])
        self.assertEqual(m.matches('ＮＴＥと白銀の城'), ['nte', 'silver-palace'])
        self.assertEqual(m.matches('Nintendo WINTER SALE、スペシャルインタビュー'), [])
        self.assertEqual(m.matches('アークナイツの新イベント'), [])

    @patch.object(m, 'get')
    def test_feed_formats(self, get):
        for k in ('famitsu','dengeki'):
            link=m.SOURCES[k].rsplit('/',1)[0]+'/article/202612/1234'
            get.return_value=f'''<urlset xmlns="urn:map" xmlns:n="urn:news"><url>
            <loc>{link}</loc><n:news><n:title>『原神』</n:title>
            <n:publication_date>2026-12-01</n:publication_date></n:news></url></urlset>'''
            self.assertEqual(list(m.entries(k))[0][0],link)
        get.return_value='''<rss><channel><image><url>logo</url></image><item><title>NTE</title>
        <link>https://automaton-media.com/articles/newsjp/1/</link>
        <pubDate>Thu, 24 Dec 2026 16:47:51 +0000</pubDate></item></channel></rss>'''
        self.assertEqual(list(m.entries('automaton'))[0][2].day,25)
        get.return_value='''<rdf:RDF xmlns:rdf="urn:rdf" xmlns="urn:rss" xmlns:dc="urn:dc">
        <item><title>白銀の城</title><link>https://www.4gamer.net/games/123/abc/</link>
        <dc:date>2026-12-25T13:30:00+09:00</dc:date></item></rdf:RDF>'''
        self.assertEqual(list(m.entries('gamer4'))[0][2].hour,13)

    @patch.object(m,'details')
    @patch.object(m,'entries')
    def test_only_new_matching_articles(self, entries, details):
        db=Local()
        db.db.executescript(Path('schema.sql').read_text())
        now=m.datetime.now(m.JST)
        details.return_value=(now,'https://example.org/a.jpg')
        entries.return_value=[('https://example.org/a','スタレと原神',now,''),('https://example.org/b','無関係',now,'')]
        self.assertEqual(m.collect(db),0)
        self.assertEqual(m.collect(db),0)
        details.assert_called_once()
        row,=db.query('SELECT item FROM media_articles')
        self.assertEqual(json.loads(row['item'])['games'],['genshin','star-rail'])

    @patch.object(m,'get')
    def test_archive_skips_ads_and_keeps_original_dates(self, get):
        rows = [dict(id='11', publishedAt=None), dict(id='9', publishedAt='2026-12-02T12:30:00+09:00',
                title='原神', thumbnailUrl='https://example.org/thumbnail')]
        props = {'props': {'pageProps': {'categoryArticleDataForPc': rows}}}
        get.return_value = '<script id="__NEXT_DATA__" type="application/json">'+json.dumps(props)+'</script>'
        link, title, date, image = next(m.archive('famitsu',m.datetime.now(m.JST)))
        self.assertEqual((link,title,date.hour,image),('https://www.famitsu.com/article/202612/9','原神',12,rows[1]['thumbnailUrl']))
