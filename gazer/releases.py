"""Deterministic first pass over Japanese patch notes and event notices."""

import re
from datetime import datetime
from html.parser import HTMLParser

from .release_sources import detail

VERSION = re.compile(r"(?:Ver\.?|バージョン)\s*(\d+\.\d+)", re.I)
NAMED = re.compile(r"「([^」]+)」\s*バージョンアップデート")
PATCH = re.compile("正式リリース|アップデート(?:について|詳細|内容|のお知らせ)|更新内容|バージョンアップデート|大型アップデート")
GACHA = re.compile("星願|祈願|イベント跳躍|変調|限定チャンネル|スカウト|武庫申請|再現申請|ピックアップ|限定Sランク|限定演目|限定モノローグ|星海の呼び舟|ガチャ")
EVENT = re.compile("イベント|期間限定|開催|シーズン|トラベルパス|ナナシの勲功|エリーファンド|開放|新規ストーリー|クエスト|開幕")
SKIP = re.compile("事前ダウンロード|クラウド版|Webイベント|当選者|リポスト|SNS|Discord|確率のご案内|決済システム|コミュニティ|創作|募集|コンテスト|キャンペーン|予告|よくあるご質問|壁紙|Drops|出展|試遊|不具合|βテスト|配信番組", re.I)
PERIOD = re.compile(
    r"^[-·•●■▌▶◇◆⭐▸〓【\s]*(ピックアップ|イベント跳躍|イベント開催|イベント|開催|開放|販売|割引|オープン|祈願|変調|実施|限定)?"
    r"期間(?:\s*[：:】〓⭐]\s*|$)(.*)"
)
HEADING = re.compile(r"^(?:[■●•▌◆▶]|\d+[.、]|[一二三四五六七八九十]+、)\s*(.+)")
DATE = re.compile(r"(\d{4})[/年](\d{1,2})[/月](\d{1,2})日?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?")


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = False

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden = True
        if tag in ("p", "br", "div", "li", "tr", "h1", "h2", "h3", "h4", "img"):
            self.parts.append("\n")
        if tag == "td":
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = False
        if tag not in ("span", "strong", "em", "b", "a", "font", "td", "i", "u"):
            self.parts.append("\n")


def lines(html):
    parser = Text()
    parser.feed(html)
    parser.close()
    return [" ".join(line.split()) for line in "".join(parser.parts).splitlines() if line.strip()]


def classify(title):
    if SKIP.search(title):
        return None
    if PATCH.search(title):
        return "patch"
    if GACHA.search(title) or EVENT.search(title):
        return "event"
    if "メンテナンス" in title:
        return "maintenance"


def timestamp(part, zone):
    if not zone or not (match := DATE.search(part)):
        return None
    try:
        dt = datetime(*map(int, match.groups("0")))
        return dt.isoformat() + zone
    except ValueError:
        return None


def period(raw):
    # A single trailing timezone applies to the whole range. Never infer a server zone.
    parts = re.split(r"\s*[～〜~]\s*|\s+-\s+", raw)
    pattern = r"JST|UTC[+-]\d{1,2}(?::\d+)?|日本時間|サーバー時間"
    zones = set(re.findall(pattern, raw))
    offsets = {"JST": "+09:00", "日本時間": "+09:00", "UTC+9": "+09:00",
               "UTC+8": "+08:00", "UTC-5": "-05:00"}
    zone = offsets.get(next(iter(zones))) if len(zones) == 1 else None
    start = end = None
    if len(parts) == 2:
        def endpoint(part):
            local = re.findall(pattern, part)
            return timestamp(part, offsets.get(local[0]) if local else zone)

        start, end = map(endpoint, parts)
        if start and end and start >= end:
            start = end = None
    return dict(raw=raw, start=start, end=end,
                start_text=parts[0] if len(parts) == 2 else None,
                end_text=parts[1] if len(parts) == 2 else None)


def content(name, overview, raw):
    series = GACHA.search(name)
    category = "ガチャ" if series else "イベント"
    if not series:
        series = re.search("幻想シアター|深境螺旋|幽境の激戦|マネーウォーズ|ナナシの勲功|エリーファンド|トラベルパス|大亀裂", name)
        if re.search("ストーリー|クエスト|依頼", name):
            category = "ストーリー"
        elif "ショップ" in name or "販売" in name:
            category = "販売"
    window = period(raw)
    return dict(name=name[:160], category=category, series=series[0] if series else None,
                overview=overview[:180], period=window, needs_review=not (window["start"] and window["end"]))


def extract(title, kind, body):
    items = []
    for i, line in enumerate(body):
        match = PERIOD.match(line)
        channel = re.search(r"変調期間は「([^」]+)」", line)
        if kind == "patch" and re.fullmatch(r"[一二三四五六七八九十]+、(幻想シアター|深境螺旋)", line):
            name = line.split("、")[1]
            following = body[i+1:i+3]
            raw = following[0] if following and re.search(r"月.*日更新", following[0]) else ""
            items.append(content(name, " ".join(following), raw))
            continue
        if channel:
            raw = channel[1]
        elif match:
            raw = match[2] or (body[i+1] if i+1 < len(body) else "")
        else:
            continue
        if not re.search(r"\d+[/年月]|期間中|開始|終了|恒常|アップデート|永久|オープン|メンテナンス", raw):
            continue
        name, summary = title, ""
        if kind != "event":
            for j in range(i-1, max(-1, i-9), -1):
                if PERIOD.match(body[j]):
                    break
                heading = HEADING.match(body[j])
                if heading and len(heading[1]) < 90 and not heading[1].endswith("。"):
                    name = heading[1]
                    summary = " ".join(body[j+1:i])
                    break
            else:
                continue
            if name == title:
                continue
        if not summary:
            for following in body[i+1:i+5]:
                if HEADING.match(following) or PERIOD.match(following):
                    break
                description = re.match(r"(?:· )?(?:イベント)?説明[：:](.+)", following)
                if description:
                    summary = description[1]
                    break
        if "Webイベント" in summary:
            continue
        if not summary and kind == "event":
            summary = next((s for s in body if len(s) > 20 and not PERIOD.match(s)
                            and not re.search(r"\d{2}:\d{2}", s)), "")
        item = content(name, summary or name, raw[:300])
        if item not in items:
            items.append(item)
    if not items and "イベント跳躍" in title:
        for line in body:
            banner = re.match(r"● (イベント跳躍・.+?」)期間中、(.+)", line)
            if banner:
                items.append(content(banner[1], banner[2], ""))
    if not items and kind == "event":
        items.append(content(title, " ".join(body[:3]), ""))
    return items


def parse(game, article, kind):
    body = lines(detail(game, article))
    if not body or body == ["ja-jp"]:
        raise ValueError("missing article text")
    version = VERSION.search(article.title) or NAMED.search(article.title)
    if not version and kind == "patch":
        version = VERSION.search(" ".join(body[:5]))
    items = extract(article.title, kind, body)
    version_window = next((period(m[1]) for line in body
                           if (m := re.match(r"Ver\.\d+\.\d+の期間[：:](.+)", line))), None)
    sections = []
    if kind == "patch":
        for i, line in enumerate(body):
            heading = re.fullmatch(r"(?:[一二三四五六七八九十]+、|▌|■)(.{2,54})", line)
            if heading and len(sections) < 32:
                sections.append(dict(name=heading[1].strip(), overview=" ".join(body[i+1:i+3])[:150]))
    overview = " ".join(body)[:220]
    if kind == "patch" and sections:
        overview = " / ".join(s["name"] for s in sections)[:220]
    return dict(title=article.title, published=article.published, kind=kind,
                version=version[1] if version else None, overview=overview,
                sections=sections, version_period=version_window, contents=items,
                needs_review=not items or any(i["needs_review"] for i in items))
