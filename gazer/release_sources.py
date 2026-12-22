"""Japanese first-party news indexes and thumbnails. Only use fixed hosts."""

import json
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree

HOYO = {"genshin": 2, "star-rail": 6, "zenless-zone-zero": 8,
        "nexus-anima": 9, "petit-planet": 10}
LAB = "https://bbs-api-os.hoyolab.com/community/post/wapi/"
END = "https://endfield.gryphline.com/ja-jp/news"
NTE = "https://nte.perfectworld.com"
AZUR_CMS = "https://azurpromilia.jp/official/api/webcms/official?key=news&index=1&size=50"
AZUR = "https://azurpromilia.jp/news"
SILVER = "https://silverpalace.elementagames.com"
SILVER_API = SILVER + "/server/index.php/home/news_"
STOVE = "https://api.onstove.com/cwms/"
NC = "https://api-community.plaync.com/astra/board/"
ANANTA = "https://www.anantagame.com/jp/news/"
ANANTA_SHARE = "https://www.anantagame.com/images/20260826/1787736675477_7ddc592807.jpg"
NEXON = "https://jp.nexon.com/news/"


@dataclass(frozen=True)
class Article:
    url: str
    title: str
    published: str
    thumbnail: str = ""


def get(url):
    req = Request(url, headers={"x-rpc-language": "ja-jp", "Accept-Language": "ja-JP",
                                "User-Agent": "DataGazer/1.0 (+https://github.com/kanatafolt/data-gazer)"})
    for attempt in range(3):
        time.sleep(0.25 if not attempt else 2 ** attempt)
        try:
            with urlopen(req, timeout=20) as res:
                return res.read().decode("utf-8-sig")
        except (URLError, TimeoutError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code < 500 and exc.code != 429:
                raise


def api(url):
    data = json.loads(get(url))
    if data.get("retcode", data.get("code", 0)) != 0:
        raise ValueError("API error")
    return data


def utc(seconds):
    return datetime.fromtimestamp(int(seconds), timezone.utc).isoformat()


def required(rows):
    if not rows:
        raise ValueError("empty news index")
    return rows


def japanese(post, game):
    if post["lang"] != "ja-jp" or int(post["game_id"]) != HOYO[game]:
        raise ValueError("unexpected HoYoLAB locale or game")
    return post


def official(post):
    return (post["channel_seq"] == 11035
            and post["user_info"]["grade_code"] == "official")


class FirstImage(HTMLParser):
    """Read only the first image in CMS content or an article container."""

    def __init__(self, url, container=None):
        super().__init__()
        self.url = url
        self.container = container
        self.tag = "article" if container == "article" else "div"
        self.depth = 0
        self.image = ""

    def handle_starttag(self, tag, attrs):
        if self.image:
            return
        attr = dict(attrs)
        if self.container and tag == self.tag:
            if self.depth or tag == "article" or self.container in (attr.get("class") or "").split():
                self.depth += 1
        if tag != "img" or (self.container and not self.depth):
            return
        src = attr.get("data-src") or attr.get("src")
        if not src or attr.get("width") == "1" or attr.get("height") == "1":
            return
        url = urljoin(self.url, src.strip())
        parsed = urlsplit(url)
        if parsed.scheme == "https" and parsed.hostname and not parsed.username:
            self.image = url

    def handle_endtag(self, tag):
        if tag == self.tag and self.depth:
            self.depth -= 1


def first_image(html, url, container=None):
    parser = FirstImage(url, container)
    parser.feed(html)
    parser.close()
    return parser.image


def article_images(game, urls):
    # An unavailable detail page should not prevent a headline from being indexed.
    images = {}
    if game == "azur-promilia":
        try:
            rows = api(AZUR_CMS)["data"]["rows"]
            for row in rows:
                url = AZUR + "/" + str(int(row["id"]))
                if url in urls:
                    images[url] = first_image(row.get("content") or "", url)
        except (URLError, OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
            print(game, "thumbnail feed", type(exc).__name__)
    elif game in ("nte", "ananta"):
        prefix, container = (NTE + "/jp/article/news/", "articleContent") if game == "nte" else (ANANTA, "article")
        for url in urls:
            if not url.startswith(prefix):
                continue
            try:
                images[url] = first_image(get(url), url, container)
            except (URLError, OSError, ValueError) as exc:
                print(game, "thumbnail", url, type(exc).__name__)
    return images


def articles(game):
    if game in HOYO:
        for kind in ([1, 3] if game == "genshin" else [1]):
            url = LAB + f"getNewsList?gids={HOYO[game]}&type={kind}&page_size=50"
            for row in required(api(url)["data"]["list"]):
                p = japanese(row["post"], game)
                pid = int(p["post_id"])
                images = row.get("cover_list") or row.get("image_list") or []
                image = images[0]["url"] if images else ""
                if image.startswith("https://upload-os-bbs.hoyolab.com/") and "?" not in image:
                    image += "?x-oss-process=image/resize,w_540/quality,q_80/format,webp"
                yield Article(f"https://www.hoyolab.com/article/{pid}", p["subject"],
                              utc(p["created_at"]), image)
    elif game == "endfield":
        # Next.js embeds the notice list in escaped JSON, including leading zeros.
        page = get(END).replace(r'\"', '"')
        pattern = r'"cid":"(\d+)","tab":"\w+","sticky":\w+,"title":"([^"]+)","author":"[^"]*","displayTime":(\d+)(?:,"cover":"([^"]*)")?'
        for cid, title, stamp, cover in required(re.findall(pattern, page)):
            yield Article(END + "/" + cid, title, utc(stamp), cover)
    elif game == "nte":
        for section in ("gamenews", "gamebroad", "gameevent"):
            path = "/jp/article/news/" + section + "/"
            for suffix in ("", "1", "2") if section == "gamenews" else ("",):
                page = get(NTE + path + "index" + suffix + ".html")
                rows = re.findall(r'href="(' + path + r'(\d{8})/\d+\.html)">.*?<h2 class="title">([^<]+)', page)
                for link, date, title in required(rows):
                    yield Article(NTE + link, unescape(title), datetime.strptime(date, "%Y%m%d").date().isoformat(),
                                  NTE + "/public/images/share.jpg")
    elif game == "azur-promilia":
        feed = ElementTree.fromstring(get(AZUR + "/feed.xml"))
        for item in required(feed.findall("{*}entry")):
            url = item.findtext("{*}id")
            if not re.fullmatch(re.escape(AZUR) + r"/\d+", url):
                raise ValueError("unexpected Atom link")
            yield Article(url, item.findtext("{*}title"), item.findtext("{*}published"))
    elif game == "silver-palace":
        for row in required(api(SILVER_API + "list?lang=ja-jp&page=1&size=20")["data"]["list"]):
            pid = int(row["id"])
            yield Article(SILVER + f"/ja-jp/newsDetail?id={pid}", row["title"],
                          row["publish_date"], row.get("cover"))
    elif game == "chaos-zero-nightmare":
        for page in (1, 2):
            url = STOVE + f"v4.0/channel/11035/article/list?page={page}&size=100"
            for row in required(api(url)["value"]["list"]):
                if official(row) and row["article_status_code"] == "PUBLISHED":
                    pid = int(row["article_id"])
                    yield Article(f"https://page.onstove.com/chaoszeronightmare/jp/view/{pid}",
                                  row["title"], utc(row["create_datetime"] // 1000),
                                  row.get("media_thumbnail_url"))
    elif game == "astra-oratio":
        for category in ("news", "notice", "event"):
            base = NC + category + "_ja/article/"
            rows = api(base + "search/moreArticle?isVote=true&moreSize=18&moreDirection=BEFORE&previousArticleId=0")
            for row in rows["contentList"]:
                if row["writer"]["admin"] and re.fullmatch("[a-f0-9]+", row["id"]):
                    yield Article("https://astraeoratio.plaync.com/ja-jp/news?tab=view&articleId=" + row["id"],
                                  row["title"], row["timestamps"]["publishedAt"], row.get("thumbnailUrl"))
    elif game == "ananta":
        pattern = r'href="(https://www\.anantagame\.com/jp/news/\w+/(\d{8})/[\d_]+\.html)"[^>]*class="news-item">.*?class="news-title">([^<]+)'
        for url, date, title in required(re.findall(pattern, get(ANANTA), re.S)):
            yield Article(url, unescape(title), datetime.strptime(date, "%Y%m%d").date().isoformat(), ANANTA_SHARE)
    elif game == "fareidolia":
        pattern = r'href="/news/(\d+)\?[^"]*">([^<]+)</a><time datetime="([\d-]+)"'
        for pid, title, date in required(re.findall(pattern, get(NEXON))):
            if re.search("ファレイドリア|Fareidolia", title, re.I):
                yield Article(NEXON + pid, unescape(title), date)
    else:
        raise ValueError("missing source")
