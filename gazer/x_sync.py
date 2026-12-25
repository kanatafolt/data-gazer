"""One bounded X recent search per scheduled run. No raw tweets in logs or storage."""
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .cloud import Store, database, encode

CONFIG = json.loads((Path(__file__).resolve().parents[1] / 'shared/x.json').read_text())
AUTHORS = {name.lower(): game for game, name in CONFIG['accounts'].items()}
# Pre-filter on X to avoid paying for every reply, repost and promotional message.
KEYWORDS = ('アップデート バージョン リリース 予告番組 生放送 特別番組 ガチャ 祈願 跳躍 変調 '
            'ピックアップ 復刻 スカウト イベント 開催期間 コラボ 事前登録 参加者募集 交換コード '
            'メンテナンス 不具合 障害 延期 重要')
QUERY = ('(' + ' OR '.join('from:' + name for name in AUTHORS) +
         ') -is:retweet -is:reply (has:images OR ' + ' OR '.join(KEYWORDS.split()) + ')')


def classify(text, image=False):
    text = unicodedata.normalize('NFKC', text).lower()
    if re.search('ファンアート募集|イラストコンテスト|イラスト募集', text):
        return None
    if re.search('βテスト本日開始|事前登録開始|無料配布|ログインして限定', text):
        return 'event'
    for kind in ('maintenance', 'art', 'program', 'gacha', 'character', 'patch', 'event'):
        if kind == 'art' and not image:
            continue
        if kind == 'art' and re.search('グッズ|抽選|プレゼントキャンペーン', text) and not re.search('記念イラスト|描き下ろし|壁紙', text):
            continue
        if kind == 'event' and re.search('リポスト|フォロー.*抽選|グッズ販売|出展|プレゼントキャンペーン', text):
            continue
        if any(word.lower() in text for word in CONFIG['categories'][kind]):
            return kind
    return None


def search(since, now):
    params = {'query': QUERY, 'max_results': 100, 'sort_order': 'recency',
              'tweet.fields': 'author_id,attachments,note_tweet,referenced_tweets',
              'expansions': 'author_id,attachments.media_keys', 'user.fields': 'username',
              'media.fields': 'type'}
    if since and (int(since) >> 22) + 1288834974657 > (now.timestamp()-6*86400)*1000:
        params['since_id'] = since
    else:
        params['start_time'] = (now-timedelta(days=6 if since else 1)).strftime('%Y-%m-%dT%H:%M:%SZ')
    req = Request('https://api.x.com/2/tweets/search/recent?' + urlencode(params),
                  headers={'Authorization': 'Bearer ' + os.environ['X_BEARER_TOKEN']})
    with urlopen(req, timeout=35) as response:
        return json.load(response)


def collect(db, now):
    cursor = list(db.query('SELECT last_id FROM x_cursor WHERE id=1'))
    since = cursor[0]['last_id'] if cursor else None
    body = search(since, now)
    if body.get('errors') or 'result_count' not in body.get('meta', {}):
        raise ValueError('Incomplete X response')
    posts = body.get('data', [])
    if not posts:
        return 0, 0
    includes = body['includes']
    users = {u['id']: AUTHORS[u['username'].lower()] for u in includes['users']}
    photos = {m['media_key'] for m in includes.get('media', []) if m['type'] == 'photo'}
    kept = []
    for post in posts:
        if not re.fullmatch(r'[0-9]{17,20}', post['id']):
            raise ValueError('Invalid post id')
        if any(r['type'] in ('retweeted', 'replied_to') for r in post.get('referenced_tweets', [])):
            continue
        image = bool(photos.intersection(post.get('attachments', {}).get('media_keys', [])))
        kind = classify(post.get('note_tweet', post)['text'], image)
        if kind:
            kept.append([post['id'], users[post['author_id']], kind])
    save(db, kept)
    if body['meta'].get('next_token'):
        print('::warning::More than 100 matches. Older matches outside the batch were skipped.')
    newest = max((p['id'] for p in posts), key=int)
    db.query('INSERT OR REPLACE INTO x_cursor(id,last_id) VALUES(1,?)', newest)
    return len(posts), len(kept)


def save(db, kept):
    if kept:
        db.query("""INSERT OR IGNORE INTO x_posts(id,game,kind)
                    SELECT value->>0,value->>1,value->>2 FROM json_each(?)""", encode(kept))
        db.query("""DELETE FROM x_posts WHERE id IN (SELECT id FROM (
                    SELECT id,row_number() OVER (PARTITION BY game ORDER BY CAST(id AS INTEGER) DESC) AS pos
                    FROM x_posts) WHERE pos>100)""")


if __name__ == '__main__':
    try:
        count, kept = collect(Store(database()), datetime.now(timezone.utc))
        print('matched', count, 'selected', kept)
    except HTTPError as exc:
        sys.exit(f'API request failed (HTTP {exc.code})')
