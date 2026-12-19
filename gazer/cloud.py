"""Cloudflare REST client. Never print response bodies, credentials or SQL values."""

import json
import os
import time
from urllib import error, request

NAME = "data-gazer-official"
BASE = "https://api.cloudflare.com/client/v4/accounts/" + os.getenv("CLOUDFLARE_ACCOUNT_ID", "")


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def cf(path, method="GET", data=None, content_type="application/json"):
    headers = {
        "Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"],
        "Content-Type": content_type,
    }
    if data is not None and not isinstance(data, bytes):
        data = encode(data).encode()
    req = request.Request(BASE + path, data, headers, method=method)
    for attempt in range(4):
        try:
            with request.urlopen(req, timeout=45) as response:
                body = json.load(response)
            if body["success"]:
                return body["result"]
            raise RuntimeError("Cloudflare operation failed")
        except error.HTTPError as exc:
            if exc.code < 500 and exc.code != 429 or attempt == 3:
                try:
                    codes = [e["code"] for e in json.load(exc)["errors"]]
                    print("Cloudflare error codes", codes)
                except (KeyError, ValueError):
                    pass
                raise
            time.sleep(2**attempt)


def database(create=False):
    for db in cf("/d1/database?per_page=100"):
        if db["name"] == NAME:
            return db["uuid"]
    if create:
        return cf("/d1/database", "POST", {"name": NAME})["uuid"]
    raise RuntimeError("Deploy first")


class Store:
    def __init__(self, uuid):
        self.path = f"/d1/database/{uuid}/query"

    def query(self, sql, *params):
        result = cf(self.path, "POST", {"sql": sql, "params": params})[0]
        if not result["success"]:
            raise RuntimeError("D1 query failed")
        return result["results"]
