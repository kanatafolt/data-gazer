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
