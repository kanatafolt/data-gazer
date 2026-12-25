"""Index game headlines from publisher feeds, independently of official announcements."""
import argparse
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from html.parser import HTMLParser
import json
import re
import sys
import unicodedata
from xml.etree import ElementTree

from shared.games import GAMES
from .cloud import Store, database, encode
from .release_sources import get
from .releases import thumbnail

JST = timezone(timedelta(hours=9))
SOURCES = {
    'automaton': 'https://automaton-media.com/feed/',
    'famitsu': 'https://www.famitsu.com/newsSitemap.xml',
    'dengeki': 'https://dengekionline.com/newsSitemap.xml',
    'gamer4': 'https://www.4gamer.net/rss/index.xml',
}
ALIASES = {
    'star-rail': ('スターレイル', 'スタレ'),
    'zenless-zone-zero': ('ゼンゼロ',),
    'endfield': ('エンドフィールド',),
    'nte': ('ネバエバ', 'Neverness to Everness', 'ネバーネス トゥ エバーネス'),
    'azur-promilia': ('アズプロ',),
    'chaos-zero-nightmare': ('カオゼロ',),
    'nexus-anima': ('ネクサスアニマ',),
    'ananta': ('ANANTA',),
    'astra-oratio': ('アスオラ',),
    'fareidolia': ('Fareidolia',),
}


def normalize(text):
    return re.sub(r'[\s・:]+', '', unicodedata.normalize('NFKC', text)).lower()


def matches(title):
    text = normalize(title)
    found = []
    for game, name in GAMES.items():
        for label in (name, *ALIASES.get(game, ())):
            word = normalize(label)
            if word in ('nte', 'ananta'):
                # Do not turn INTERVIEW, MONTER or Nintendo into NTE.
                if not re.search(r'(?<![a-z])' + word + r'(?![a-z])', unicodedata.normalize('NFKC', title).lower()):
                    continue
            elif word == 'スタレ':
                if not re.search(r'(?<![ァ-ヿー])スタレ(?![ァ-ヿー])', text):
                    continue
            elif word not in text:
                continue
            found.append(game)
            break
    return found


def next_data(html):
    match = re.search(r'<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not match:
        raise ValueError('missing article data')
    return json.loads(match[1])['props']['pageProps']


def archive(source, now):
    base = SOURCES[source].rsplit('/', 1)[0]
    if source == 'famitsu':
        pages = [f'{base}/category/new-article/page/{n}' for n in range(1, 11)]
        key = 'categoryArticleDataForPc'
    else:
        pages = []
        for _ in range(4):
            pages.append(f'{base}/archive/{now:%Y/%m}')
            now = now.replace(day=1) - timedelta(days=1)
        key = 'articleListData'
    for page in pages:
        for row in next_data(get(page))[key]:
            if not row.get('publishedAt') or row.get('redirectUrl') or not str(row['id']).isdigit():
                continue
            date = datetime.fromisoformat(row['publishedAt']).astimezone(JST)
            yield (f"{base}/article/{date:%Y%m}/{row['id']}", row['title'], date, row.get('thumbnailUrl'))


def entries(source):
    url = SOURCES[source]
    root = ElementTree.fromstring(get(url))
    news = source in ('famitsu', 'dengeki')
    nodes = root.findall('{*}url' if news else './/{*}item')
    if not nodes:
        raise ValueError('empty publisher feed')
    prefix = url.rsplit('/', 1)[0] + '/article/' if news else url.rsplit('/', 2)[0] + '/'
    for row in nodes:
        link = row.findtext('{*}loc' if news else '{*}link') or ''
        if not link.startswith(prefix):
            continue
        title = row.findtext('.//{*}title')
        if news:
            date = datetime.fromisoformat(row.findtext('.//{*}publication_date')).replace(tzinfo=JST)
        elif source == 'automaton':
            date = parsedate_to_datetime(row.findtext('pubDate'))
        else:
            date = datetime.fromisoformat(row.findtext('{*}date'))
        yield link, unescape(title), date.astimezone(JST), ''


class Preview(HTMLParser):
    image = ''

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'meta' and values.get('property') == 'og:image' and not self.image:
            self.image = values.get('content', '')


def details(source, link, date):
    page = get(link)
    if source in ('famitsu', 'dengeki'):
        data = next_data(page)['articleDetailData']
        stamp = data.get('publishedAt') or data['publicationTime']
        return datetime.fromisoformat(stamp).astimezone(JST), data.get('thumbnailUrl') or data.get('ogpImageUrl')
    parser = Preview()
    parser.feed(page)
    return date, parser.image


def collect(db, bootstrap=False):
    errors = 0
    for source in SOURCES:
        pending = {}
        if bootstrap and source == 'famitsu':
            # The title reveal predates both current lists and the monthly archive window.
            link = 'https://www.famitsu.com/article/202608/85320'
            if not db or not list(db.query('SELECT url FROM media_articles WHERE url=?', link)):
                try:
                    article = next_data(get(link))['articleDetailData']
                    pending[link] = (link, article['title'], datetime.fromisoformat(article['publishedAt']).astimezone(JST),
                                     article['thumbnailUrl'])
                except Exception as exc:
                    print('::warning::', source, 'title reveal', type(exc).__name__)
        if bootstrap and source in ('famitsu', 'dengeki'):
            try:
                for row in archive(source, datetime.now(JST)):
                    pending[row[0]] = row
            except Exception as exc:
                print('::warning::', source, 'archive', type(exc).__name__)
        try:
            for row in entries(source):
                pending.setdefault(row[0], row)
        except Exception as exc:
            print('::error::', source, 'feed', type(exc).__name__, getattr(exc, 'code', ''))
            errors += 1
        try:
            candidates = [(row, games) for row in pending.values() if (games := matches(row[1]))]
            if not candidates:
                print(source, 'no matches', flush=True)
                continue
            known = set()
            if db:
                urls = encode([row[0] for row, _ in candidates])
                known = {r['url'] for r in db.query('SELECT url FROM media_articles WHERE url IN (SELECT value FROM json_each(?))', urls)}
            additions = []
            for (link, title, date, image), games in candidates:
                if link in known:
                    continue
                if not image:
                    try:
                        date, image = details(source, link, date)
                    except Exception as exc:
                        print('::warning::', source, 'preview', type(exc).__name__)
                additions.append(dict(url=link, title=title.strip(), published=date.isoformat(),
                                      thumbnail=thumbnail(image), kind=source, games=games))
            if db and additions:
                for start in range(0, len(additions), 100):
                    db.query("""INSERT OR IGNORE INTO media_articles(url, published, item)
                                SELECT value->>'url',value->>'published',value FROM json_each(?)""",
                             encode(additions[start:start+100]))
            print(source, 'matched', len(candidates), 'new', len(additions),
                  sorted({g for _, games in candidates for g in games}), flush=True)
        except Exception as exc:
            print('::error::', source, type(exc).__name__)
            errors += 1
    return errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--write', action='store_true')
    parser.add_argument('--bootstrap', action='store_true')
    args = parser.parse_args()
    sys.exit(bool(collect(Store(database()) if args.write else None, args.bootstrap)))
