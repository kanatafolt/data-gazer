import sqlite3
from pathlib import Path
from urllib.error import HTTPError

from .guides import initialize
from .cloud import NAME, Store, cf, database, encode


def main():
    uuid = database(create=True)
    db = Store(uuid)
    sql = ""
    for line in Path("schema.sql").read_text().splitlines(True):
        sql += line
        if sqlite3.complete_statement(sql):
            db.query(sql)
            sql = ""
    assert not sql.strip()
    db.query("""UPDATE schedule_state SET revision=lower(hex(randomblob(16))), additions=?
                WHERE id=1 AND revision='initial'""", Path("shared/schedule-initial.json").read_text())
    initialize(db)
    print("D1 ready")
    try:
        sub = cf("/workers/subdomain")["subdomain"]
    except HTTPError as exc:
        if exc.code != 404:
            raise
        sub = cf("/workers/subdomain", "PUT", {"subdomain": "kanatafolt-data-gazer"})["subdomain"]
    script = "/workers/scripts/" + NAME
    meta = {
        "main_module": "worker.mjs",
        "compatibility_date": "2025-09-01",
        "bindings": [{"name": "DB", "type": "d1", "id": uuid}],
    }
    boundary = "DataGazerBoundary"
    body = ""
    for field, mime, data in [
        ('name="metadata"', "application/json", encode(meta)),
        (
            'name="worker.mjs"; filename="worker.mjs"',
            "application/javascript+module",
            Path("worker.mjs").read_text().replace(
                "import games from './shared/games.json' with {type:'json'}",
                "const games = " + Path("shared/games.json").read_text() + ";",
            ),
        ),
        (
            'name="shared/schedule.mjs"; filename="shared/schedule.mjs"',
            "application/javascript+module",
            Path("shared/schedule.mjs").read_text(),
        ),
    ]:
        body += f"--{boundary}\r\nContent-Disposition: form-data; {field}\r\nContent-Type: {mime}\r\n\r\n{data}\r\n"
    cf(
        script,
        "PUT",
        (body + f"--{boundary}--\r\n").encode(),
        "multipart/form-data; boundary=" + boundary,
    )
    cf(script + "/subdomain", "POST", {"enabled": True, "previews_enabled": False})
    cf(script + "/schedules", "PUT", [{"cron": "41 * * * *"}])
    Path("endpoint.txt").write_text(f"https://{NAME}.{sub}.workers.dev")


if __name__ == "__main__":
    main()
