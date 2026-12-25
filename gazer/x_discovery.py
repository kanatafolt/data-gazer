"""Discover permalinks only. Attribute and classify each post using X oEmbed."""
from hashlib import sha256
from html import unescape
from pathlib import Path
import json
import re
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode
from xml.etree import ElementTree

from shared.games import GAMES
from .cloud import Store, database, encode
from .release_sources import get
from .x_sync import AUTHORS, CONFIG, classify, save

FEEDS = {
    'https://automaton-media.com/feed/': r'https://automaton-media\.com/articles/[\w/-]+/',
    'https://news.denfaminicogamer.jp/feed': r'https://news\.denfaminicogamer\.jp/[\w/-]+',
    'https://www.inside-games.jp/rss/index.rdf': r'https://www\.inside-games\.jp/article/[\d/]+\.html',
    'https://www.4gamer.net/rss/index.xml': r'https://www\.4gamer\.net/games/[\w/-]+/',
}
GAMES_RE = re.compile('|'.join(map(re.escape, [*GAMES.values(), 'スターレイル', 'ゼンレス', 'エンドフィールド',
                                               'アズプロ', 'カオゼロ', 'ネクサスアニマ', 'ANANTA', 'アスオラ'])), re.I)
STATUS = re.compile(r'https://(?:www\.)?(?:x|twitter)\.com/(\w{1,15})/status/(\d{17,20})\b', re.I)


def sources(feed, pattern):
    for item in ElementTree.fromstring(get(feed)).findall('.//{*}item'):
        link = item.findtext('{*}link') or ''
        if re.fullmatch(pattern, link) and GAMES_RE.search(item.findtext('{*}title') or ''):
            yield link


def verify(game, pid):
    handle = CONFIG['accounts'][game]
    url = 'https://twitter.com/' + handle + '/status/' + pid
    try:
        result = json.loads(get('https://publish.twitter.com/oembed?' + urlencode({'url': url})))
    except HTTPError as exc:
        if exc.code in (403, 404, 410):
            return None
        raise
    # A status URL can have a misleading account name. Trust only the X response.
    author = result['author_url'].lower().rstrip('/')
    if author not in ('https://x.com/'+handle.lower(), 'https://twitter.com/'+handle.lower()):
        return None
    match = STATUS.fullmatch(result['url'])
    if not match or match[2] != pid:
        return None
    body = result['html'].split('</p>')[0]
    text = unescape(re.sub('<[^>]*>', '', body))
    return classify(text, 'pic.twitter.com/' in text)


def discover(db):
    state = list(db.query('SELECT seen FROM x_discovery WHERE id=1'))
    seen = json.loads(state[0]['seen']) if state else []
    known = {r['id'] for r in db.query('SELECT id FROM x_posts')}
    pending = {}
    errors = 0
    for feed, pattern in FEEDS.items():
        try:
            for link in sources(feed, pattern):
                key = sha256(link.encode()).hexdigest()[:24]
                if key in seen:
                    continue
                html = get(link)
                for handle, pid in STATUS.findall(html):
                    if handle.lower() in AUTHORS:
                        pending[pid] = AUTHORS[handle.lower()]
                seen.append(key)
        except Exception as exc:
            print('::warning::', feed, type(exc).__name__, getattr(exc, 'code', ''))
            errors += 1
    links = json.loads((Path(__file__).resolve().parents[1] / 'shared/x_links.json').read_text())
    for link in links:
        handle, pid = STATUS.fullmatch(link).groups()
        if pid not in seen:
            pending[pid] = AUTHORS[handle.lower()]
            seen.append(pid)
    kept = []
    failed = False
    for pid, game in pending.items():
        if pid not in known:
            try:
                kind = verify(game, pid)
            except Exception as exc:
                print('::warning::X oEmbed', type(exc).__name__, getattr(exc, 'code', ''))
                failed = True
                if getattr(exc, 'code', None) == 429:
                    break
                continue
            if kind:
                kept.append([pid, game, kind])
    save(db, kept)
    # Only advance discovery after all lookups succeeded. Successful posts deduplicate on retry.
    if failed:
        return True
    if not state or seen != json.loads(state[0]['seen']):
        db.query('INSERT OR REPLACE INTO x_discovery(id,seen) VALUES(1,?)', encode(seen[-1000:]))
    print('official links', len(pending), 'new selections', len(kept))
    return errors == len(FEEDS)


if __name__ == '__main__':
    sys.exit(discover(Store(database())))
