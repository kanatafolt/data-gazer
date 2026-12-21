"""Classify Japanese headlines only. Never infer event dates from publication dates."""

import re
from urllib.parse import urlsplit

RULES = [
    ("patch", r"メンテナンス終了.*更新内容"),
    ("maintenance", r"メンテナンス|事前ダウンロード|アップデート予告"),
    ("other", r"βテスト|不具合|FAQ|よくある質問|よくあるご質問|動作環境|生放送|クラウド版|PV|当選者|違反"),
    ("patch", r"正式リリース$|アップデート(?:について|詳細|内容|のお知らせ)|更新内容|バージョンアップデート|大型アップデート"),
    ("gacha", r"祈願|イベント跳躍|変調|限定チャンネル|スカウト|武庫申請|再現申請|ピックアップ|限定演目|限定モノローグ|星海の呼び舟|ガチャ|星願"),
    ("event", r"イベント|期間限定|開催|シーズン|トラベルパス|ナナシの勲功|エリーファンド|開放|クエスト|開幕|ログインボーナス"),
    ("update", r"アップデート|バージョンアップ|新規|更新|実装|追加|調整|新商品"),
]


def classify(title):
    for category, pattern in RULES:
        if re.search(pattern, title, re.I):
            return category
    return "other"


def thumbnail(url):
    if not url:
        return ""
    if url.startswith("//"):
        url = "https:" + url
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or len(url) > 2048:
        return ""
    return url
