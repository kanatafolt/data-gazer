CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK(id=1), editor_key TEXT NOT NULL, seeded INTEGER DEFAULT 0
);
INSERT OR IGNORE INTO settings(id, editor_key) VALUES (1, lower(hex(randomblob(32))));
CREATE TABLE IF NOT EXISTS channels (
  game TEXT PRIMARY KEY, position INTEGER NOT NULL, cid TEXT UNIQUE NOT NULL,
  meta TEXT NOT NULL, catalog TEXT NOT NULL, checked INTEGER NOT NULL,
  full_check INTEGER NOT NULL, revision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blocks (
  game TEXT NOT NULL REFERENCES channels(game) ON DELETE CASCADE,
  kind TEXT NOT NULL, part INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY (game,kind,part)
);
CREATE TABLE IF NOT EXISTS staging (
  revision TEXT NOT NULL, kind TEXT NOT NULL, part INTEGER NOT NULL,
  payload TEXT NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(revision,kind,part)
);
-- Install a complete set of blocks in the same transaction as its metadata.
CREATE TRIGGER IF NOT EXISTS publish_blocks AFTER UPDATE OF checked ON channels
BEGIN
  DELETE FROM blocks WHERE game=NEW.game;
  INSERT INTO blocks SELECT NEW.game,kind,part,payload FROM staging WHERE revision=NEW.revision;
  DELETE FROM staging WHERE revision=NEW.revision;
END;
CREATE TRIGGER IF NOT EXISTS initial_blocks AFTER INSERT ON channels
BEGIN
  INSERT INTO blocks SELECT NEW.game,kind,part,payload FROM staging WHERE revision=NEW.revision;
  DELETE FROM staging WHERE revision=NEW.revision;
END;
CREATE TABLE IF NOT EXISTS pending (
  game TEXT PRIMARY KEY, target TEXT UNIQUE NOT NULL, position INTEGER NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE VIEW IF NOT EXISTS official_videos AS
  SELECT game, j.value->>'id' AS video_id, j.value->>'date' AS published,
         j.value->>'type' AS video_type, j.value->>'duration' AS duration_seconds,
         j.value->>'title' AS title, j.value->>'description_preview' AS description_preview,
         j.value->>'thumbnail_url' AS thumbnail_url, j.value AS metadata
  FROM blocks JOIN channels USING(game), json_each(payload) j
  WHERE full_check>unixepoch()-20*86400;
CREATE TABLE IF NOT EXISTS editor_sessions (
  digest TEXT PRIMARY KEY, expires INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS revoke_editor_sessions AFTER UPDATE OF editor_key ON settings
BEGIN
  DELETE FROM editor_sessions;
END;
