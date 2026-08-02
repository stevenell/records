-- Dust & Stars — records table (shared "dustandstars" D1 database).
-- `genres` is stored as JSON text. fav_emily / fav_steven are 0 | 1.

CREATE TABLE IF NOT EXISTS records (
  id             TEXT PRIMARY KEY,
  artist         TEXT NOT NULL,
  album          TEXT NOT NULL,
  fav_emily      INTEGER NOT NULL DEFAULT 0,
  fav_steven     INTEGER NOT NULL DEFAULT 0,
  genre          TEXT,
  genres         TEXT NOT NULL DEFAULT '[]',
  year           INTEGER,
  release_date   TEXT,
  purchased      TEXT,
  anecdote       TEXT,
  where_bought   TEXT,
  artwork        TEXT,
  artwork_remote TEXT,
  preview_url    TEXT,
  sort_order     INTEGER,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_records_artist ON records(artist);
CREATE INDEX IF NOT EXISTS idx_records_album  ON records(album);
CREATE INDEX IF NOT EXISTS idx_records_year   ON records(year);
