import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

ROSTER = json.loads(
    (Path(__file__).resolve().parents[1] / "shared" / "characters.json").read_text(encoding="utf-8")
)


CONTEXT = json.loads(
    (Path(__file__).resolve().parents[1] / "shared" / "character_context.json").read_text(encoding="utf-8")
)
# Keep each lookbehind fixed-width for Python's regex engine.
BEFORE = "|".join(f"(?<={re.escape(word)})" for word in CONTEXT["before"])
AFTER = "|".join(map(re.escape, CONTEXT["after"]))


def normalize(value):
    return unicodedata.normalize("NFKC", value).casefold()


@lru_cache
def matcher(handle):
    aliases = {}
    for entry in ROSTER.get(handle, []):
        name, *variants = entry.split("|")
        for alias in [name, *variants]:
            aliases[normalize(alias)] = name
    return alias_pattern(aliases), aliases


def alias_pattern(aliases):
    patterns = []
    for name in sorted(aliases, key=len, reverse=True):
        pattern = re.escape(name)
        if re.fullmatch("[ァ-ヺー]+", name):
            pattern = (
                rf"(?:(?<![ァ-ヺー])|{BEFORE})"
                + pattern
                + rf"(?=[^ァ-ヺー]|$|{AFTER})"
            )
        if len(name) == 1:
            pattern = r"(?<![一-龥])" + pattern + r"(?=[^一-龥]|$|生誕祭|役)"
        # Common nouns and verb stems also occur in unrelated subtitles.
        if name == "空":
            pattern += r"(?=$|[\s」)・&、]|役|と蛍|生誕祭)"
        if name == "照":
            pattern += r"(?!ら|る|れ)"
        patterns.append(pattern)
    return re.compile("|".join(patterns) or "(?!)")


def characters(handle, title):
    regex, names = matcher(handle)
    return list(dict.fromkeys(names[m[0]] for m in regex.finditer(normalize(title))))
