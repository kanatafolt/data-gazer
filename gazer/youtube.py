"""Public metadata only. Bound quota even when a playlist loops."""

import json
import os
import re
import time
from datetime import datetime
from urllib import error, parse, request

from .cloud import encode
from .characters import characters
from .series import category

calls = 0
limit = 350


def api(resource, **params):
    global calls
    url = "https://www.googleapis.com/youtube/v3/" + resource + "?" + parse.urlencode(params)
    req = request.Request(url, headers={"X-Goog-Api-Key": os.environ["YOUTUBE_DATA_API_KEY"]})
    for attempt in range(4):
        if calls >= limit:
            raise RuntimeError("Run quota limit")
        calls += 1
        try:
            with request.urlopen(req, timeout=25) as response:
                body = json.load(response)
            if not isinstance(body.get("items"), list):
                raise ValueError("Incomplete API result")
            return body
        except (error.URLError, TimeoutError) as exc:
            if attempt == 3 or (isinstance(exc, error.HTTPError) and exc.code < 500 and exc.code != 429):
                raise
            time.sleep(2**attempt)


def uploads(playlist, known):
    token = ""
    while True:
        page = api(
            "playlistItems",
            part="contentDetails",
            playlistId=playlist,
            maxResults=50,
            pageToken=token,
            fields="nextPageToken,items(contentDetails/videoId)",
        )
        ids = [x["contentDetails"]["videoId"] for x in page["items"]]
        yield from ids
        token = page.get("nextPageToken")
        if not token or known.intersection(ids):
            break


def duration(text):
    match = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", text)
    if match:
        return (
            sum(int(n or 0) * factor for n, factor in zip(match.groups(), (86400, 3600, 60, 1))) or None
        )


def thumbnail(snippet):
    sizes = snippet.get("thumbnails", {})
    return next((sizes[k]["url"] for k in ("high", "medium", "default") if k in sizes), None)


def likely_short(item, seconds, title):
    """Use the documented player dimensions as a proxy for video orientation."""
    snippet = item["snippet"]
    # YouTube uses upload date. Only public release date is available here.
    limit = 180 if snippet["publishedAt"][:10] >= "2024-10-15" else 60
    if not seconds or seconds > limit:
        return False
    player = item.get("player", {})
    width = int(player.get("embedWidth") or 0)
    height = int(player.get("embedHeight") or 0)
    if width > 0 and height > 0:
        return height >= width
    return bool(re.search(r"#shorts?\b", title + " " + snippet.get("description", ""), re.I))


def video(item, game, old):
    s = item["snippet"]
    localized = s.get("localized", {})
    title = localized.get("title") or s["title"]
    preview = " ".join((localized.get("description") or s.get("description", "")).split())[:100]
    seconds = duration(item["contentDetails"].get("duration", ""))
    live = item.get("liveStreamingDetails", {})
    state = s.get("liveBroadcastContent", "none")
    label = old.get("label")
    if label in ("video", "short", "live"):
        kind = label
    elif live or state in ("live", "upcoming"):
        kind = "live"
    elif likely_short(item, seconds, title):
        kind = "short"
    else:
        kind = "video" if seconds else "unknown"
    result = dict(
        id=item["id"],
        title=title,
        type=kind,
        label=label,
        date=s["publishedAt"],
        order=int(datetime.fromisoformat(s["publishedAt"]).timestamp()),
        duration=seconds,
        thumbnail_url=thumbnail(s),
        description_preview=preview or None,
        state=state if state != "none" else None,
        language=s.get("defaultAudioLanguage"),
        categoryId=s.get("categoryId"),
        series=category(game, kind, title),
        characters=characters(game, title),
    )
    for key in ("scheduledStartTime", "actualStartTime", "actualEndTime"):
        result[key] = live.get(key)
    return {k: v for k, v in result.items() if v is not None}


def refresh(game, channel, existing, full, markers=(), head=None):
    playlist = channel["contentDetails"]["relatedPlaylists"]["uploads"]
    ids = list(uploads(playlist, set() if full else set(existing).union(markers)))
    if head is not None:
        head.extend(ids[:3])
    recent = ids if full else [v for i, v in enumerate(ids) if i < 15 or v not in existing]
    if markers and not full:
        # A creator may post many unrelated videos between matching ones.
        boundary = next((i for i, vid in enumerate(ids) if vid in markers), len(ids))
        recent = ids[:max(15, boundary)]
    targets = list(dict.fromkeys(recent + [k for k, v in existing.items() if full or v.get("state")]))
    output = existing.copy()
    for i in range(0, len(targets), 50):
        batch = targets[i : i + 50]
        response = api(
            "videos",
            part="snippet,contentDetails,status,liveStreamingDetails,player",
            maxWidth=720,  # Required for player.embedWidth and player.embedHeight.
            id=",".join(batch),
            hl="ja",
            maxResults=50,
        )
        for vid in batch:
            output.pop(vid, None)
        for item in response["items"]:
            vid = item["id"]
            if (
                vid in batch
                and item["status"]["privacyStatus"] == "public"
                and item["snippet"]["channelId"] == channel["id"]
            ):
                output[vid] = video(item, game, existing.get(vid, {}))
    return sorted(output.values(), key=lambda v: -v["order"])


def block_kind(v):
    return v["type"] if v["type"] in ("live", "short") else "feed"


def stage(db, revision, blocks):
    for i in range(0, len(blocks), 6):
        db.query(
            """INSERT OR REPLACE INTO staging(revision,kind,part,payload)
            SELECT ?,value->>0,value->>1,value->2 FROM json_each(?)""",
            revision,
            encode(blocks[i : i + 6]),
        )
