"""Manual cross-check of public X links in recent official channel descriptions."""
from collections import Counter, defaultdict
import re

from .cloud import Store, database
from .youtube import api


def main():
    db = Store(database())
    rows = db.query("""SELECT game, video_id FROM (
      SELECT game,video_id,row_number() OVER (PARTITION BY game ORDER BY published DESC) AS pos
      FROM official_videos WHERE video_type='video'
    ) WHERE pos<=6""")
    games = {r['video_id']: r['game'] for r in rows}
    handles = defaultdict(Counter)
    for start in range(0, len(games), 50):
        ids = list(games)[start:start+50]
        for item in api('videos', part='snippet', id=','.join(ids), fields='items(id,snippet/description)')['items']:
            urls = re.findall(r'https?://(?:www\.)?(?:x|twitter)\.com/(\w{1,15})\b', item['snippet']['description'], re.I)
            handles[games[item['id']]].update(set(urls))
    for game, choices in sorted(handles.items()):
        print(game, choices.most_common(3))


if __name__ == '__main__':
    main()
