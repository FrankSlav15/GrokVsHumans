-- Phase 3: Arena Night. One queued thread gets a site-wide 48-hour vote each week. Tallies stay hidden while it is
-- live; the result shows when it ends. A pending post is published (approved_at = starts_at) when its night starts.
CREATE TABLE IF NOT EXISTS arena_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id    INTEGER NOT NULL,
  starts_at  INTEGER NOT NULL,
  ends_at    INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_arena_events_time ON arena_events(status, starts_at);
