"""Populate missing automatic lists without changing saved order or tombstones."""

import re

from .characters import ROSTER
from .series import SHORTS, VIDEOS


def complete_catalog(feed, catalog):
    for channel in feed:
        handle = channel["handle"]
        channel["rules"] = {k: defaults(handle, k) for k in ("video", "short", "characters")}
        tables = catalog.setdefault(handle, {})
        for kind in ("video", "short", "characters"):
            table = tables.setdefault(kind, {"lists": [], "overrides": {}})
            rows = table["lists"]
            if kind == "characters":
                sources = [entry.split("|")[0] for entry in ROSTER.get(handle, [])]
                sources.extend(n for v in channel["videos"] for n in v["characters"])
            else:
                sources = [v["series"] for v in channel["videos"] if v["type"] == kind]
                sources = [s for s in sources if s != "その他"] + ["その他"]
            sources.extend(channel["rules"][kind])
            known = {key for key, name in rows}
            for source in dict.fromkeys(sources):
                if source not in known:
                    rows.append([source, source])
            keys = [key for key, name in rows]
            names = [name for key, name in rows if name is not None]
            if len(set(keys)) != len(keys) or len(set(names)) != len(names):
                raise ValueError(f"Duplicate list in {handle}/{kind}")
            if kind != "characters" and dict(rows)["その他"] != "その他":
                raise ValueError("Missing default series")
            if kind == "characters" and "未分類" in names:
                raise ValueError("Reserved character name")
            for key, change in table.get("conditions", {}).items():
                if (
                    key not in keys
                    or not isinstance(change.get("terms"), list)
                    or not all(isinstance(term, str) and term.strip() for term in change["terms"])
                ):
                    raise ValueError(f"Invalid conditions in {handle}/{kind}")
            for ids in table["overrides"].values():
                if (
                    not isinstance(ids, list)
                    or not set(ids).issubset(keys)
                    or (kind != "characters" and len(ids) != 1)
                ):
                    raise ValueError("Invalid video assignment")
    return catalog


def defaults(handle, kind):
    """Keep the original match priority independent of the displayed order."""
    if kind == "characters":
        return {entry.split("|")[0]: {"terms": entry.split("|")} for entry in ROSTER.get(handle, [])}
    rules = (VIDEOS if kind == "video" else SHORTS).get(handle, [])
    result = {}
    for rule in rules:
        if isinstance(rule, str):
            result[rule] = {"terms": [rule]}
        else:
            key, pattern = rule
            # Simple alternatives can be edited separately. More complex
            # expressions remain trusted built-ins that can be switched off.
            if re.search(r"[.\\*+?()\[\]{}^$]", pattern):
                result[key] = {"terms": [], "pattern": pattern}
            else:
                result[key] = {"terms": pattern.split("|")}
    return result
