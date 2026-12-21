"""Japanese first-party news indexes and article bodies. Only use fixed hosts."""

import json
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from html import escape, unescape
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree

HOYO = {"genshin": 2, "star-rail": 6, "zenless-zone-zero": 8,
        "nexus-anima": 9, "petit-planet": 10}
LAB = "https://bbs-api-os.hoyolab.com/community/post/wapi/"
END = "https://endfield.gryphline.com/ja-jp/news"
NTE = "https://nte.perfectworld.com"
AZUR = "https://azurpromilia.jp/news"
SILVER = "https://silverpalace.elementagames.com"
SILVER_API = SILVER + "/server/index.php/home/news_"
STOVE = "https://api.onstove.com/cwms/"
NC = "https://api-community.plaync.com/astra/board/"
ANANTA = "https://www.anantagame.com/jp/news/"
NEXON = "https://jp.nexon.com/news/"


@dataclass(frozen=True)
class Article:
    url: str
    title: str
    published: str
    api: str = ""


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


def articles(game):
    if game in HOYO:
        for kind in ([1, 3] if game == "genshin" else [1]):
            url = LAB + f"getNewsList?gids={HOYO[game]}&type={kind}&page_size=50"
            for row in required(api(url)["data"]["list"]):
                p = japanese(row["post"], game)
                pid = int(p["post_id"])
                yield Article(f"https://www.hoyolab.com/article/{pid}", p["subject"],
                              utc(p["created_at"]), LAB + f"getPostFull?post_id={pid}")
    elif game == "endfield":
        # Next.js embeds the notice list in escaped JSON, including leading zeros.
        page = get(END).replace(r'\"', '"')
        pattern = r'"cid":"(\d+)","tab":"\w+","sticky":\w+,"title":"([^"]+)","author":"[^"]*","displayTime":(\d+)'
        for cid, title, stamp in required(re.findall(pattern, page)):
            yield Article(END + "/" + cid, title, utc(stamp))
    elif game == "nte":
        for section in ("gamenews", "gamebroad", "gameevent"):
            path = "/jp/article/news/" + section + "/"
            for suffix in ("", "1", "2") if section == "gamenews" else ("",):
                page = get(NTE + path + "index" + suffix + ".html")
                rows = re.findall(r'href="(' + path + r'(\d{8})/\d+\.html)">.*?<h2 class="title">([^<]+)', page)
                for link, date, title in required(rows):
                    yield Article(NTE + link, unescape(title), datetime.strptime(date, "%Y%m%d").date().isoformat())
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
                          row["publish_date"], SILVER_API + f"detail?id={pid}")
    elif game == "chaos-zero-nightmare":
        for page in (1, 2):
            url = STOVE + f"v4.0/channel/11035/article/list?page={page}&size=100"
            for row in required(api(url)["value"]["list"]):
                if official(row) and row["article_status_code"] == "PUBLISHED":
                    pid = int(row["article_id"])
                    yield Article(f"https://page.onstove.com/chaoszeronightmare/jp/view/{pid}",
                                  row["title"], utc(row["create_datetime"] // 1000),
                                  STOVE + f"v3.0/article?article_id={pid}")
    elif game == "astra-oratio":
        for category in ("news", "notice", "event"):
            base = NC + category + "_ja/article/"
            rows = api(base + "search/moreArticle?isVote=true&moreSize=18&moreDirection=BEFORE&previousArticleId=0")
            for row in rows["contentList"]:
                if row["writer"]["admin"] and re.fullmatch("[a-f0-9]+", row["id"]):
                    yield Article("https://astraeoratio.plaync.com/ja-jp/news?tab=view&articleId=" + row["id"],
                                  row["title"], row["timestamps"]["publishedAt"], base + row["id"])
    elif game == "ananta":
        pattern = r'href="(https://www\.anantagame\.com/jp/news/\w+/(\d{8})/[\d_]+\.html)"[^>]*class="news-item">.*?class="news-title">([^<]+)'
        for url, date, title in required(re.findall(pattern, get(ANANTA), re.S)):
            yield Article(url, unescape(title), datetime.strptime(date, "%Y%m%d").date().isoformat())
    elif game == "fareidolia":
        pattern = r'href="/news/(\d+)\?[^"]*">([^<]+)</a><time datetime="([\d-]+)"'
        for pid, title, date in required(re.findall(pattern, get(NEXON))):
            if re.search("ファレイドリア|Fareidolia", title, re.I):
                yield Article(NEXON + pid, unescape(title), date)
    else:
        raise ValueError("missing source")


def detail(game, article):
    if game in HOYO:
        post = japanese(api(article.api)["data"]["post"]["post"], game)
        if str(post["post_id"]) != article.url.split("/")[-1]:
            raise ValueError("wrong post")
        if post["structured_content"] and post["content"] in ("", "ja-jp"):
            parts = json.loads(post["structured_content"])
            return "".join(escape(i["insert"]) if isinstance(i["insert"], str) else "<br>"
                           for i in parts).replace("\n", "<br>")
        return post["content"]
    if game == "silver-palace":
        return api(article.api)["data"]["content"]
    if game == "astra-oratio":
        return api(article.api)["article"]["content"]["content"]
    if game == "chaos-zero-nightmare":
        post = api(article.api)["value"]
        if not official(post):
            raise ValueError("unverified author")
        return post["content"]
    page = get(article.url)
    if game == "endfield":
        return page.split("NoticeDetail_content__", 1)[1].split(">", 1)[1].split("</div>", 1)[0]
    if game == "nte":
        return page.split('class="articleContent">', 1)[1].split('class="rel articleBottom"', 1)[0]
    return page.split("<article", 1)[1].split(">", 1)[1].split("</article>", 1)[0]
