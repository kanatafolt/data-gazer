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

-- Each ordered list belongs to one game. Handles are resolved to stable IDs at sync.
CREATE TABLE IF NOT EXISTS guide_games (
  game TEXT PRIMARY KEY, position INTEGER NOT NULL, name TEXT NOT NULL,
  targets TEXT NOT NULL, rules TEXT NOT NULL, catalog TEXT NOT NULL, revision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guide_sources (
  cid TEXT PRIMARY KEY, meta TEXT NOT NULL, full_check INTEGER NOT NULL, revision TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guide_blocks (
  cid TEXT REFERENCES guide_sources(cid) ON DELETE CASCADE,
  game TEXT REFERENCES guide_games(game) ON DELETE CASCADE,
  kind TEXT NOT NULL, part INTEGER NOT NULL, payload TEXT NOT NULL,
  PRIMARY KEY(cid,game,kind,part)
);
CREATE TRIGGER IF NOT EXISTS detach_guides AFTER UPDATE OF targets ON guide_games
WHEN OLD.targets<>NEW.targets
BEGIN
  DELETE FROM guide_blocks WHERE game=NEW.game AND cid NOT IN (SELECT value FROM json_each(NEW.targets));
  DELETE FROM guide_sources WHERE cid NOT IN (SELECT j.value FROM guide_games g,json_each(g.targets) j);
END;
CREATE TRIGGER IF NOT EXISTS install_guides AFTER UPDATE OF revision ON guide_sources
BEGIN
  DELETE FROM guide_blocks WHERE cid=NEW.cid;
  INSERT INTO guide_blocks
    SELECT NEW.cid, g.game, substr(s.kind,length(g.game)+2), s.part, s.payload
    FROM staging s JOIN guide_games g ON substr(s.kind,1,length(g.game)+1)=g.game||':'
    WHERE s.revision=NEW.revision AND NEW.cid IN (SELECT value FROM json_each(g.targets));
  DELETE FROM staging WHERE revision=NEW.revision;
END;
CREATE VIEW IF NOT EXISTS guide_videos AS
  SELECT game,cid,j.value->>'id' AS video_id,j.value->>'date' AS published,
         j.value->>'type' AS video_type,j.value->>'duration' AS duration_seconds,
         j.value->>'title' AS title,j.value->>'description_preview' AS description_preview,
         j.value->>'thumbnail_url' AS thumbnail_url,j.value AS metadata
  FROM guide_blocks JOIN guide_sources USING(cid),json_each(payload) j
  WHERE full_check>unixepoch()-20*86400;

-- Record each imported pair atomically with its append. Later UI removals must stick.
CREATE TABLE IF NOT EXISTS guide_imports (
  game TEXT REFERENCES guide_games(game) ON DELETE CASCADE,
  cid TEXT NOT NULL,
  PRIMARY KEY(game,cid)
);
CREATE TRIGGER IF NOT EXISTS append_guide_import AFTER INSERT ON guide_imports
BEGIN
  UPDATE guide_games SET targets=json_insert(targets,'$[#]',NEW.cid),
    revision=lower(hex(randomblob(8)))
  WHERE game=NEW.game AND NEW.cid NOT IN (SELECT value FROM json_each(targets));
END;

-- One revision check covers an entire import. Clear the temporary batch on commit.
CREATE TABLE IF NOT EXISTS schedule_state (
  id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL, additions TEXT
);
CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT NOT NULL,
  added INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER IF NOT EXISTS add_schedules AFTER UPDATE OF additions ON schedule_state
WHEN NEW.additions IS NOT NULL
BEGIN
  INSERT INTO schedules(item) SELECT value FROM json_each(NEW.additions);
  UPDATE schedule_state SET additions=NULL WHERE id=1;
END;
INSERT OR IGNORE INTO schedule_state(id,revision) VALUES(1,'initial');
