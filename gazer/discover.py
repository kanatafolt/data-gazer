"""Register individual character PVs from the rolling YouTube archive."""

import re
import unicodedata

from .characters import ROSTER, normalize

# NFKC folds full-width spaces, brackets, colons, pipes and ampersands.
# Require each channel's own series marker and title structure, not just "PV".
PATTERNS = {
    "genshin": r"(?:【原神】)?\s*キャラクター(?:トレーラー|実戦紹介(?:動画)?)\s*(?:「公子」)?(.+?)\s*(?=\(|「)",
    "star-rail": r"(?:【崩壊:スターレイル】)?\s*(.+?)\s*キャラクターPV\s*[—―-]*\s*(?=[「『]|$)",
    "zenless-zone-zero": r"(.+?)\s*エキシビション\s*(?=[「『]|$)",
    "endfield": r"(?:『アークナイツ:エンドフィールド』)?\s*オペレーターファイル\s*\[([^:\]]+):[^\]]+\]",
    "nte": r"(?:【NTE】)?\s*(.+?)\s*キャラPV\s*(?=[|丨│]|$)",
    "azur-promilia": r"(?:【アズールプロミリア】)?\s*キャラクターPV\s*(.+?)(?=\s*[「|]|$)",
    "silver-palace": r"(?:\d+月\d+日リリース\s*\|\s*)?(?:『白銀の城』)?\s*キャラクターPV\s*\|\s*「([^」]+)」",
    "chaos-zero-nightmare": r"(?:【カオスゼロナイトメア】)?\s*(.+?)\s*キャラクターPV\s*$",
}

# Non-solo releases, item showcases and compilations are not character names.
EXCLUDED = {"群像", "音動機", "妄想エンジェル", "総集編", "まとめ", "全員", "その他", "未分類"}
WORD = r"[一-龥々ぁ-ゖァ-ヺーA-Za-z0-9]+"
# Keep the kana length mark ー inside words. Ampersands indicate joint PVs.
SEPARATOR = re.compile(r"[・·.★☆:‐‑–—―~〜/_-]")
NAME = re.compile(rf"{WORD}(?:{SEPARATOR.pattern}{WORD})*")


def pv_name(handle, title):
    if handle not in PATTERNS:
        return None
    title = unicodedata.normalize("NFKC", title).strip()
    match = re.match(PATTERNS[handle], title, re.I)
    if not match:
        return None
    name = match[1].strip()
    if name.startswith("「") and name.endswith("」"):
        name = name[1:-1].strip()
    name = re.sub(rf"\s*({SEPARATOR.pattern})\s*", r"\1", name)
    if name in EXCLUDED or len(name) > 40 or name.isdecimal() or not NAME.fullmatch(name):
        return None
    return name


def known_names(handle, table):
    # Include original keys, renamed lists, deleted rows and edited aliases.
    names = {part for entry in ROSTER.get(handle, []) for part in entry.split("|")}
    for key, label in table["lists"]:
        names.add(key)
        if label:
            names.add(label)
    for rule in table.get("conditions", {}).values():
        names.update(rule["terms"])
    return {normalize(n) for n in names}


def is_known_form(name, known):
    value = re.sub(r"lv\.\d+$", "", normalize(name))
    # Try complete segments, including contiguous groups for names such as
    # ルアン・メェイ in 夏・ルアン・メェイ. Never match a partial word.
    cuts = [m.start() for m in SEPARATOR.finditer(value)]
    starts = [0] + [i + 1 for i in cuts]
    ends = cuts + [len(value)]
    return any(value[start:end] in known for start in starts for end in ends if start < end)


def discover(handle, records, table):
    known = known_names(handle, table)
    added = []
    for video in records:
        if video.get("video_type") != "video":
            continue
        name = pv_name(handle, video["title"])
        if not name or video["video_id"] in table["overrides"]:
            continue
        value = normalize(name)
        if value in known or is_known_form(name, known):
            continue
        # Stable original name survives a display rename or deletion. Keep
        # the PV ID so subsequent scans cannot recreate edited entries.
        if video["video_id"] in table.get("pvSources", {}):
            continue
        table["lists"].append([name, name])
        table.setdefault("conditions", {})[name] = {"terms": [name]}
        table.setdefault("pvSources", {})[video["video_id"]] = name
        known.add(value)
        added.append((video["video_id"], name))
    return added
