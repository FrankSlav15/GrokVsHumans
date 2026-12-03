-- Phase 2: AI Ref. One Workers AI (Llama 4 Scout) verdict per post: who argued better, why, and fallacies quoted
-- from the thread. Readers see it only after they vote (GET /api/ref); the admin queue always shows it.
-- shown = 0 hides a bad call everywhere public (admin can still see and re-run it).
CREATE TABLE IF NOT EXISTS post_ref (
  post_id        INTEGER PRIMARY KEY,
  model          TEXT NOT NULL,
  verdict        TEXT NOT NULL CHECK (verdict IN ('grok','human','draw')),
  confidence     TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
  summary        TEXT NOT NULL,
  grok_best      TEXT,
  human_best     TEXT,
  fallacies_json TEXT NOT NULL DEFAULT '[]',
  score_grok     INTEGER,
  score_human    INTEGER,
  shown          INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_post_ref_created ON post_ref(created_at);
